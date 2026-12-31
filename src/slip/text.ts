import { isMoment, type Moment } from '../engine/dates';
import { MAX_AMOUNT, parseBaht, type Satang } from '../engine/money';

export interface OcrLine { text: string; /** ความมั่นใจของคำที่แย่ที่สุดที่มีตัวเลข 0–100 */ sure: number; /** ซูมอ่านบรรทัดเดิมซ้ำสองขนาด */ zoom?: readonly OcrLine[] }
export interface SlipText { amount?: Satang; at?: Moment; ref?: string }

/** ต่ำกว่านี้ถือว่าอ่านไม่ได้ ให้พิมพ์เอง ดีกว่าแสดงยอดที่อาจผิด */
const SURE = 80;
/** ฿1,500 ถูกอ่านเป็น 81,500 ได้ ยอดที่ขึ้นต้นด้วย 8 จึงต้องมีหน่วยเงินในบรรทัดเดียวกัน */
const EIGHT = /(?<![\d.,])8[\d,]*\.\d\d/, UNIT = /บาท|THB|[฿B]\s*\d/i;

const squash = (s: string) => s.replace(/[\s​]/g, '').normalize('NFC');
/** ตัวอ่านทำสระและวรรณยุกต์หล่นบ่อย เทียบคำด้วยพยัญชนะอย่างเดียว */
const bare = (s: string) => squash(s).toLowerCase().replace(/[ัิ-ฺ็-๎ะาๅเแโใไำ.:]/g, '');
const has = (line: string, words: readonly string[]) => { const b = bare(line); return words.some((w) => b.includes(bare(w))); };

const AMOUNT = ['จำนวน', 'ยอดเงิน', 'ยอดโอน', 'ยอดชำระ', 'amount', 'total'];
const NOT_AMOUNT = ['ค่าธรรมเนียม', 'ธรรมเนียม', 'fee', 'คงเหลือ', 'balance', 'ส่วนลด', 'discount'];
const REF = ['อ้างอิง', 'เลขที่รายการ', 'หมายเลขรายการ', 'reference', 'transactionid', 'refno', 'refid', 'refcode'];

/** ยอดต้องมีทศนิยมสองตำแหน่งและคั่นหลักถูกต้อง รูปแบบอื่นไม่นับ ไม่เดา */
function amountsIn(text: string): Satang[] {
  const out: Satang[] = [];
  for (const m of text.replace(/(\d) ?([.,]) ?(?=\d)/g, '$1$2').matchAll(/(?<![\d.,/:])(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?![\d.,/:])/g)) {
    const v = parseBaht(m[0]);
    if (v && v <= MAX_AMOUNT) out.push(v);
  }
  return out;
}

/** ยอดของบรรทัด: undefined = ไม่มียอด, NaN = มีแต่ไม่แน่ใจ / บรรทัดที่ซูมซ้ำต้องอ่านตรงกันอย่างน้อย 2 ครั้ง และไม่มีครั้งไหนค้าน */
function amountOf(l: OcrLine): Satang | undefined {
  const reads = [l, ...(l.zoom ?? [])].map((r) => ({ text: r.text, sure: r.sure >= SURE, found: amountsIn(r.text) })).filter((r) => r.found.length);
  if (!reads.length) return undefined;
  const good = reads.filter((r) => r.sure), v = good[0]?.found[0];
  if (v === undefined || good.length < (l.zoom ? 2 : 1) || good.some((r) => r.found.length > 1 || r.found[0] !== v)) return NaN;
  if (good.some((r) => EIGHT.test(r.text)) && !reads.some((r) => UNIT.test(r.text))) return NaN;
  return v;
}

function findAmount(lines: readonly OcrLine[]): Satang | undefined {
  const near = new Set<Satang>(), any = new Set<Satang>();
  let label = -9, skip = -9;
  lines.forEach((l, i) => {
    const fee = has(l.text, NOT_AMOUNT), named = !fee && has(l.text, AMOUNT);
    if (fee) skip = i; else if (named) label = i;
    const v = amountOf(l);
    if (v === undefined) return;
    // ค่าธรรมเนียมที่ตัวเลขอยู่บรรทัดถัดจากป้าย ไม่ใช่ยอดโอน
    if (fee || (skip === i - 1 && label < skip)) { skip = -9; return; }
    // ยอดที่ไม่มั่นใจยังนับเป็นคู่แข่ง จะได้ไม่หยิบยอดอื่นในสลิปมาแทน
    any.add(v);
    if (i - label <= 1) near.add(v);
  });
  const pool = near.size ? near : any;
  return pool.size === 1 ? [...pool][0] || undefined : undefined;
}

const MONTHS: readonly (readonly string[])[] = [
  ['มกราคม', 'มค', 'january', 'jan'], ['กุมภาพันธ์', 'กพ', 'february', 'feb'], ['มีนาคม', 'มีค', 'march', 'mar'], ['เมษายน', 'เมย', 'april', 'apr'],
  ['พฤษภาคม', 'พค', 'may'], ['มิถุนายน', 'มิย', 'june', 'jun'], ['กรกฎาคม', 'กค', 'july', 'jul'], ['สิงหาคม', 'สค', 'august', 'aug'],
  ['กันยายน', 'กย', 'september', 'sep'], ['ตุลาคม', 'ตค', 'october', 'oct'], ['พฤศจิกายน', 'พย', 'november', 'nov'], ['ธันวาคม', 'ธค', 'december', 'dec']];
const MONTH_OF = new Map(MONTHS.flatMap((l, i) => l.map((w) => [w, i + 1] as const)));
/** ตรงตัวก่อน ถ้าสระเพี้ยนเทียบด้วยพยัญชนะ แต่รับเฉพาะเมื่อเหลือเดือนเดียว (ม.ค./มี.ค. และ เม.ย./มิ.ย. จึงไม่เดา) */
function monthOf(raw: string): number | undefined {
  const w = raw.replace(/[. ]/g, '').toLowerCase(), hit = MONTH_OF.get(w) ?? MONTH_OF.get(w.replace(/[ุู]/g, '')); // ตัวย่อเดือนไม่มีสระล่าง ที่เห็นคือรอยเปื้อน
  if (hit) return hit;
  const near = new Set(bare(w) ? [...MONTH_OF].filter(([k]) => bare(k) === bare(w)).map(([, n]) => n) : []);
  return near.size === 1 ? [...near][0] : undefined;
}

/** 2569, 69 = พ.ศ. / 2026, 26 = ค.ศ. */
function yearOf(t: string): number {
  const n = Number(t);
  return t.length === 4 ? (n > 2400 ? n - 543 : n) : n >= 60 ? n + 2500 - 543 : n + 2000;
}

function findMoment(lines: readonly OcrLine[], now: Moment): Moment | undefined {
  const text = lines.map((l) => l.text.normalize('NFC').replace(/[\s​]+/g, ' ').trim()).join('\n');
  const two = (n: number | string) => String(n).padStart(2, '0');
  const days: { day: string; end: number }[] = [];
  for (const m of text.matchAll(/(?<!\d)(\d{1,2}) ?([ก-๎. ]{2,16}|[a-z. ]{3,12}),? ?(\d{4}|\d{2})(?!\d)/gi)) {
    const month = monthOf(m[2]!);
    if (month) days.push({ day: `${yearOf(m[3]!)}-${two(month)}-${two(m[1]!)}`, end: m.index + m[0].length });
  }
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})(?!\d)/g)) days.push({ day: `${yearOf(m[3]!)}-${two(m[2]!)}-${two(m[1]!)}`, end: m.index + m[0].length });
  const found = new Set<Moment>();
  for (const d of days) {
    // เวลาอยู่หลังวันที่ในบรรทัดเดียวกันหรือบรรทัดถัดไป
    const t = /^[^\d]{0,14}([01]?\d|2[0-3]) ?[:.] ?([0-5]\d)(?!\d)/.exec(text.slice(d.end));
    const at = t && `${d.day}T${two(t[1]!)}:${t[2]!}`;
    if (at && isMoment(at) && at <= now) found.add(at);
  }
  return found.size === 1 ? [...found][0] : undefined;
}

/** วันเวลาจากการอ่านสามรอบ ต้องตรงกันอย่างน้อยสองรอบ และไม่มีรอบไหนค้าน */
function agreeMoment(lines: readonly OcrLine[], now: Moment): Moment | undefined {
  if (!lines.some((l) => l.zoom)) return findMoment(lines, now);
  const seen = [lines, ...[0, 1].map((k) => lines.map((l) => l.zoom?.[k] ?? l))].map((r) => findMoment(r, now)).filter((x) => x !== undefined);
  return seen.length > 1 && seen.every((x) => x === seen[0]) ? seen[0] : undefined;
}

/**
 * เลขที่รายการของ K+ ใน QR มีเลขท้ายปี ลำดับวันของปี และเวลา เช่น 01 6 339 0807 12 = 5 ธ.ค. 2026 08:07
 * ใช้เฉพาะเมื่อเลขวันและเวลาเดียวกันปรากฏบนสลิปด้วย จึงไม่ใช่การเดา
 */
function momentFromRef(ref: string | undefined, lines: readonly OcrLine[], now: Moment): Moment | undefined {
  const m = /^004:01(\d)(\d{3})([01]\d|2[0-3])([0-5]\d)[0-5]\d[A-Z]{3}\d{5}$/.exec(ref ?? '');
  if (!m) return undefined;
  const thisYear = Number(now.slice(0, 4)), year = thisYear - ((thisYear - Number(m[1])) % 10 + 10) % 10;
  const day = new Date(Date.UTC(year, 0, Number(m[2]))).toISOString().slice(0, 10), at = `${day}T${m[3]}:${m[4]}`;
  const onSlip = new RegExp(`(?<!\\d)0?${Number(day.slice(8))}(?!\\d)[^]{1,24}?(?<!\\d)0?${Number(m[3])} ?[:.] ?${m[4]}(?!\\d)`);
  return day.startsWith(String(year)) && at <= now && [lines, ...lines.map((l) => l.zoom ?? [])].some((r) => onSlip.test(r.map((l) => l.text).join('\n'))) ? at : undefined;
}

/** บรรทัดที่อาจมียอดหรือวันเวลา ไม่รวมเลขบัญชีและเลขอ้างอิงที่ไม่ต้องซูมอ่านซ้ำ */
export const worthZoom = (text: string): boolean => (text.match(/\d/g)?.length ?? 0) > 2 && !/\d{9}|[x*%]{2}|\d{3}-/i.test(text);

function findRef(lines: readonly OcrLine[]): string | undefined {
  for (let i = 0; i < lines.length; i++) {
    if (!has(lines[i]!.text, REF)) continue;
    for (const l of [lines[i]!, lines[i + 1]]) {
      const m = l && /[A-Za-z0-9]{10,}/.exec(l.text.replace(/[\s-]/g, '').replace(/^.*[ก-๎:]/, ''));
      if (m && /\d{4}/.test(m[0])) return m[0].toUpperCase();
    }
  }
  return undefined;
}

/** ดึงเฉพาะที่อ่านได้ชัด ช่องไหนไม่ชัดไม่ใส่ */
export function parseSlipText(lines: readonly OcrLine[], now: Moment, qr?: string): SlipText {
  const amount = findAmount(lines), at = momentFromRef(qr, lines, now) ?? agreeMoment(lines, now), ref = findRef(lines);
  return { ...(amount ? { amount } : {}), ...(at ? { at } : {}), ...(ref ? { ref } : {}) };
}
