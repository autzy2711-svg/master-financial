// เปิดตู้สลิปส่วนตัวบนบัญชี Cloudflare ของเจ้าของ: node setup.mjs
// กุญแจสร้างในเครื่องนี้ แสดงเป็น QR ครั้งเดียว ไม่เก็บลงไฟล์ รันซ้ำ = เปลี่ยนกุญแจ ต้องเชื่อมแอปและคำสั่งลัดใหม่
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import qr from 'qrcode-terminal';

const here = import.meta.dirname, bin = join(here, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const env = { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' };
const wrangler = (args, more = {}) => spawnSync(process.execPath, [bin, ...args], { cwd: here, stdio: 'inherit', env: { ...env, ...more } }).status === 0;
const stop = (t) => { console.error('\n' + t); process.exitCode = 1; };

const dir = mkdtempSync(join(tmpdir(), 'slip-'));
try {
  console.log('1/3 เข้าสู่ระบบ Cloudflare ในเบราว์เซอร์ที่เปิดขึ้นมา แล้วกดอนุญาต\n');
  // ขอสิทธิ์เท่าที่ใช้: ดูบัญชี และสร้างตู้
  if (!wrangler(['login', '--scopes', 'account:read', 'user:read', 'workers_scripts:write'])) stop('เข้าสู่ระบบไม่สำเร็จ ลองรันใหม่');
  else {
    console.log('\n2/3 สร้างตู้ ถ้าถามชื่อ workers.dev ให้ตั้งชื่อที่ไม่มีชื่อจริงหรืออีเมล\n');
    const key = randomBytes(32).toString('base64url'), secrets = join(dir, 's.json'), out = join(dir, 'out.ndjson');
    writeFileSync(secrets, JSON.stringify({ KEY: key }), { mode: 0o600 });
    const ok = wrangler(['deploy', '--secrets-file', secrets], { WRANGLER_OUTPUT_FILE_PATH: out });
    const made = ok && readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((x) => x.type === 'deploy');
    const host = made?.targets?.map((t) => /[\w.-]+\.workers\.dev/.exec(t)?.[0]).find(Boolean);
    if (!host) stop('สร้างตู้ไม่สำเร็จ อ่านข้อความด้านบน');
    else {
      console.log('\n3/3 เสร็จแล้ว เปิดกล้อง iPhone สแกน QR นี้ (อย่าถ่ายส่งให้ใคร)\n');
      qr.generate(`https://${host}/#${key}`, { small: true });
      console.log('ถ้าหน้าเว็บยังไม่ขึ้น รอ 1–2 นาทีแล้วลองใหม่ เชื่อมครบแล้วพิมพ์ cls เพื่อล้างจอ');
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
  wrangler(['logout']);
}
