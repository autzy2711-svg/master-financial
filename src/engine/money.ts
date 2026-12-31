/** เงินทุกยอดเป็นสตางค์จำนวนเต็ม ห้ามใช้บาทแบบทศนิยมในการคำนวณ */
export type Satang = number;

export const MAX_AMOUNT: Satang = 999_999_999; // 9,999,999.99 บาทต่อรายการ

/** แปลงข้อความจากแป้นตัวเลขเป็นสตางค์ คืน null เมื่อไม่ใช่ยอดที่ถูกต้อง (ไม่ผ่านเลขทศนิยมลอยตัว) */
export function parseBaht(text: string): Satang | null {
  const m = /^(\d{1,12})(?:\.(\d{0,2}))?$/.exec(text.replaceAll(',', '').trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/** 123450 → "1,234.50", 85_00 → "85" */
export function formatBaht(v: Satang): string {
  const abs = Math.abs(v);
  const baht = Math.floor(abs / 100).toLocaleString('en-US');
  const rest = abs % 100;
  return (v < 0 ? '−' : '') + baht + (rest ? '.' + String(rest).padStart(2, '0') : '');
}

/** เปอร์เซ็นต์เก็บเป็นส่วนในหมื่น (12.55% = 1255) ปัดลงเป็นสตางค์ */
export function percentOf(base: Satang, bp: number): Satang {
  return Number((BigInt(base) * BigInt(bp)) / 10000n);
}
