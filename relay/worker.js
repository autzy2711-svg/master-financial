import { DurableObject } from 'cloudflare:workers';

/**
 * ตู้รับข้อมูลส่วนตัว: คำสั่งลัดบน iPhone ส่งเฉพาะยอด วันเวลา และคำว่า card เมื่อเป็นการรูดบัตร แอปมารับแล้วตู้ล้างค่าทิ้งทันที
 * เหลือแค่รหัสกันซ้ำที่ย้อนกลับเป็นยอดไม่ได้ ไม่รับรูป ชื่อ ชื่อร้าน เลขบัญชี เลขบัตร หรือข้อความจากสลิปและแจ้งเตือน
 */
const DAY = 86_400_000, KEEP = 30 * DAY, FULL = 300;
const APP = 'https://autzy2711-svg.github.io';
const MAX = 999_999_999;
/** รูดบัตรบอกด้วยคำนำหน้ารหัส ตารางเดิมจึงใช้ต่อได้เลย */
const CARD = 'card:';

export class Inbox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS slip (id TEXT PRIMARY KEY, amount INTEGER, at TEXT, got INTEGER NOT NULL)');
  }
  put(id, amount, at) {
    const now = Date.now();
    this.sql.exec('DELETE FROM slip WHERE got < ?', now - KEEP);
    if (this.sql.exec('SELECT 1 FROM slip WHERE id = ?', id).toArray().length) return 'seen';
    if (this.sql.exec('SELECT COUNT(*) AS n FROM slip WHERE amount IS NOT NULL').one().n >= FULL) return 'full';
    this.sql.exec('INSERT INTO slip (id, amount, at, got) VALUES (?, ?, ?, ?)', id, amount, at, now);
    return 'new';
  }
  list() { return this.sql.exec('SELECT id, amount, at FROM slip WHERE amount IS NOT NULL ORDER BY at, got').toArray().map((x) => (x.id.startsWith(CARD) ? { ...x, kind: 'card' } : x)); }
  done(ids) { for (const id of ids) this.sql.exec('UPDATE slip SET amount = NULL, at = NULL WHERE id = ?', id); }
}

const enc = new TextEncoder();
async function sign(key, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}
/** เทียบผ่านลายเซ็น เวลาที่ใช้จึงไม่บอกใบ้ว่ารหัสถูกไปกี่ตัว */
const same = async (key, a, b) => (await sign(key, a)) === (await sign(key, b));

/** ยอดเป็นสตางค์ รับเฉพาะรูปแบบที่ถูกต้อง ไม่เดา */
export function amountOf(v) {
  const t = String(v ?? '').trim();
  if (!/^(\d{1,3}(,\d{3})+|\d{1,7})(\.\d{1,2})?$/.test(t)) return 0;
  const [whole, dec = ''] = t.replace(/,/g, '').split('.');
  const n = Number(whole) * 100 + Number(dec.padEnd(2, '0'));
  return n > 0 && n <= MAX ? n : 0;
}

const thai = (ms) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 16);
/** วันเวลาของรูปแบบ ISO ปี พ.ศ. ก็ได้ อ่านไม่ออก อยู่ในอนาคต หรือเก่าเกินสองวัน = ใช้เวลาที่ได้รับ */
export function momentOf(v, now) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/.exec(String(v ?? '').trim());
  if (!m) return thai(now);
  const year = Number(m[1]) > 2400 ? Number(m[1]) - 543 : Number(m[1]);
  const zone = !m[7] ? '+07:00' : m[7] === 'Z' ? 'Z' : m[7].replace(/^(...)(\d\d)$/, '$1:$2');
  const ms = Date.parse(`${year}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}${zone}`);
  return ms <= now + 60_000 && ms > now - 2 * DAY ? thai(Math.min(ms, now)) : thai(now);
}

const json = (body, status = 200, more = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...more } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url), box = env.INBOX.getByName('me');
    const from = req.headers.get('origin') ?? '';
    const cors = from === APP || (env.LOCAL && /^http:\/\/localhost:\d+$/.test(from)) ? { 'access-control-allow-origin': from, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST', 'access-control-max-age': '86400', vary: 'origin' } : {};
    if (!env.KEY) return json({ error: 'setup' }, 503, cors);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method === 'GET' && url.pathname === '/') return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" } });

    // คำสั่งลัด: ลิงก์นี้ใส่ของเข้าตู้ได้อย่างเดียว อ่านของในตู้ไม่ได้
    const put = /^\/in\/([0-9a-f]{40})$/.exec(url.pathname);
    if (put && req.method === 'POST') {
      if (!await same(env.KEY, put[1], await sign(env.KEY, 'write'))) return json({ error: 'key' }, 403);
      const text = await req.text();
      let body = null;
      try { if (text.length < 1000) body = JSON.parse(text); } catch { /* ไม่ใช่ JSON */ }
      const amount = amountOf(body?.amount);
      if (!amount) return json({ error: 'amount' }, 422);
      const kind = String(body.kind ?? '').trim().toLowerCase();
      if (kind === 'card') {
        // ส่งทันทีที่รูด จึงใช้เวลาที่ได้รับ คำสั่งลัดทำงานซ้ำในไม่กี่วินาทีนับเป็นครั้งเดียว
        const now = Date.now(), result = await box.put(CARD + await sign(env.KEY, `card|${amount}|${Math.floor(now / 10_000)}`), amount, thai(now));
        return json({ result }, result === 'full' ? 507 : 200);
      }
      if (kind) return json({ error: 'kind' }, 422);
      const at = momentOf(body.at, Date.now());
      const result = await box.put(await sign(env.KEY, `slip|${amount}|${String(body.at ?? '').trim() || at}`), amount, at);
      return json({ result }, result === 'full' ? 507 : 200);
    }

    if (url.pathname === '/out' || url.pathname === '/done') {
      if (!await same(env.KEY, (req.headers.get('authorization') ?? '').replace(/^Bearer /, ''), env.KEY)) return json({ error: 'key' }, 403, cors);
      if (url.pathname === '/out' && req.method === 'GET') return json({ items: await box.list() }, 200, cors);
      if (url.pathname === '/done' && req.method === 'POST') {
        const ids = (await req.json().catch(() => null))?.ids;
        if (!Array.isArray(ids) || ids.length > FULL || ids.some((x) => typeof x !== 'string')) return json({ error: 'ids' }, 422, cors);
        await box.done(ids);
        return json({ ok: true }, 200, cors);
      }
    }
    return json({ error: 'not found' }, 404, cors);
  },
};

/** หน้าคัดลอกรหัส กุญแจอยู่หลัง # จึงไม่ถูกส่งมาที่ตู้ คำนวณในเครื่องล้วน */
const PAGE = `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ตู้สลิปส่วนตัว</title>
<style>body{margin:0;min-height:100vh;background:#0C1312;color:#EAF0EF;font:17px/1.5 system-ui;display:flex;flex-direction:column;justify-content:center;gap:14px;padding:24px;box-sizing:border-box;max-width:480px;margin:auto}h1{font-size:22px;margin:0 0 8px}button{height:62px;border:0;border-radius:10px;background:#1A443D;color:#EAF0EF;font:600 17px system-ui}p{color:#8FA09C;margin:0 0 12px}</style>
<h1>ตู้สลิปส่วนตัว</h1><button id="a">1. คัดลอกรหัสสำหรับแอป</button><p>วางในแอป MASTER FINANCIAL: สรุป → เฟือง → รับสลิปอัตโนมัติ</p><button id="b">2. คัดลอกลิงก์สำหรับคำสั่งลัด</button><p>วางในช่อง URL ของ Get Contents of URL</p><p id="m">อย่าส่งสองอย่างนี้ให้ใคร</p>
<script>const k=location.hash.slice(1),m=document.getElementById('m');if(!k)m.textContent='ลิงก์ไม่ครบ สแกน QR จากคอมอีกครั้ง';
const copy=async(b,t)=>{try{await navigator.clipboard.writeText(t);b.textContent='คัดลอกแล้ว'}catch{prompt('คัดลอกข้อความนี้',t)}};
let w='';(async()=>{if(!k)return;const e=new TextEncoder(),h=await crypto.subtle.importKey('raw',e.encode(k),{name:'HMAC',hash:'SHA-256'},false,['sign']);w=[...new Uint8Array(await crypto.subtle.sign('HMAC',h,e.encode('write')))].map(x=>x.toString(16).padStart(2,'0')).join('').slice(0,40)})();
a.onclick=()=>k&&copy(a,location.origin+'/#'+k);b.onclick=()=>w&&copy(b,location.origin+'/in/'+w)</script>`;
