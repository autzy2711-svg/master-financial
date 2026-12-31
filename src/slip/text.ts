import { isMoment, type Moment } from '../engine/dates';
import { MAX_AMOUNT, parseBaht, type Satang } from '../engine/money';

export interface OcrLine { text: string; /** ความมั่นใจของคำที่แย่ที่สุดที่มีตัวเลข 0–100 */ sure: number }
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

function findAmount(lines: readonly OcrLine[]): Satang | undefined {
  const near = new Set<Satang>(), any = new Set<Satang>();
  let label = -9, skip = -9;
  lines.forEach((l, i) => {
    const fee = has(l.text, NOT_AMOUNT), named = !fee && has(l.text, AMOUNT);
    if (fee) skip = i; else if (named) label = i;
    const found = amountsIn(l.text);
    if (!found.length) return;
    // ค่าธรรมเนียมที่ตัวเลขอยู่บรรทัดถัดจากป้าย ไม่ใช่ยอดโอน
    if (fee || (skip === i - 1 && label < skip)) { skip = -9; return; }
    // ยอดที่ไม่มั่นใจยังนับเป็นคู่แข่ง จะได้ไม่หยิบยอดอื่นในสลิปมาแทน
    const v = found.length > 1 || l.sure < SURE || (EIGHT.test(l.text) && !UNIT.test(l.text)) ? NaN : found[0]!;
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
  const w = raw.replace(/[. ]/g, '').toLowerCase(), hit = MONTH_OF.get(w);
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
export function parseSlipText(lines: readonly OcrLine[], now: Moment): SlipText {
  const amount = findAmount(lines), at = findMoment(lines, now), ref = findRef(lines);
  return { ...(amount ? { amount } : {}), ...(at ? { at } : {}), ...(ref ? { ref } : {}) };
}
