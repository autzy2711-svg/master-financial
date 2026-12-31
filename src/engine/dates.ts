/** วันที่เป็นข้อความ YYYY-MM-DD และเวลาเป็น YYYY-MM-DDTHH:mm ตามเวลาไทยเสมอ เทียบก่อนหลังด้วยข้อความได้ตรง */
export type Day = string;
export type Moment = string;

const DAY_MS = 86_400_000;

const toUtc = (d: Day) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const fromUtc = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);

/** เวลาไทยไม่มีการปรับเวลาตามฤดูกาล จึงบวก 7 ชั่วโมงได้ตรงทุกวัน */
export const thaiMoment = (epochMs: number): Moment => new Date(epochMs + 7 * 3_600_000).toISOString().slice(0, 16);
export const dayOf = (m: Moment): Day => m.slice(0, 10);
export const addDays = (d: Day, n: number): Day => fromUtc(toUtc(d) + n * DAY_MS);
export const daysBetween = (a: Day, b: Day): number => Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
export const minutesBetween = (a: Moment, b: Moment): number => Math.abs(Date.parse(a + 'Z') - Date.parse(b + 'Z')) / 60_000;

export const isDay = (d: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(toUtc(d)) && fromUtc(toUtc(d)) === d;
export const isMoment = (m: string): boolean => /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(m) && isDay(m.slice(0, 10));

/** วันที่ตั้งไว้ของเดือนนั้น ถ้าเดือนนั้นไม่มีให้ใช้วันสุดท้าย (month นับจาก 0 เกิน 11 ได้) */
function occurrence(year: number, month: number, day: number): Day {
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return fromUtc(Date.UTC(year, month, Math.min(day, last)));
}

/** วันเริ่มรอบครั้งแรกที่อยู่หลัง after */
export function nextStart(after: Day, day: number): Day {
  const y = +after.slice(0, 4), m = +after.slice(5, 7) - 1;
  const same = occurrence(y, m, day);
  return same > after ? same : occurrence(y, m + 1, day);
}

/** วันเริ่มรอบล่าสุดที่ไม่เกิน on */
export function lastStart(on: Day, day: number): Day {
  const y = +on.slice(0, 4), m = +on.slice(5, 7) - 1;
  const same = occurrence(y, m, day);
  return same <= on ? same : occurrence(y, m - 1, day);
}

/**
 * กฎวันเริ่มรอบ เรียงตามเวลา กฎใหม่เริ่มใช้ที่ from
 * after = วันเริ่มของรอบที่กำลังใช้อยู่ตอนเปลี่ยน กฎเดิมจะไม่เปิดรอบใหม่หลังจากนั้น รอบนั้นจึงยาวต่อไปถึงก่อน from
 */
export interface CycleRule { from: Day; day: number; after: Day | null }

/** วันเริ่มของทุกรอบตั้งแต่รอบแรก จนถึงรอบถัดจากรอบที่มี through อยู่ (ตัวสุดท้ายอยู่หลัง through เสมอ) */
export function cycleStarts(rules: readonly CycleRule[], through: Day): Day[] {
  const out: Day[] = [];
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i]!, next = rules[i + 1];
    for (let s = rule.from; !next || s <= next.after!; s = nextStart(s, rule.day)) {
      out.push(s);
      if (s > through) return out;
    }
  }
  return out;
}

/** วันเริ่มของรอบที่มีวันนั้นอยู่ */
export function cycleOf(starts: readonly Day[], d: Day): Day {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= d) lo = mid; else hi = mid - 1;
  }
  return starts[lo]!;
}
