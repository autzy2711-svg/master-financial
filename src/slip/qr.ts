import type { Day } from '../engine/dates';
import { isDay } from '../engine/dates';

/** ข้อมูลใน QR ของสลิป มีเลขอ้างอิงเสมอ แต่ไม่มียอดเงิน */
export interface SlipQr { ref: string; day?: Day }

function crc16(text: string): number {
  let c = 0xffff;
  for (let i = 0; i < text.length; i++) {
    c ^= text.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff;
  }
  return c;
}

/** รหัส 2 หลัก + ความยาว 2 หลัก + ค่า ต่อกันไป คืน null ถ้าความยาวไม่ลงตัว */
function fields(s: string): Map<string, string> | null {
  const out = new Map<string, string>();
  for (let i = 0; i < s.length;) {
    const len = Number(s.slice(i + 2, i + 4)), end = i + 4 + len;
    if (!/^\d{4}$/.test(s.slice(i, i + 4)) || end > s.length) return null;
    out.set(s.slice(i, i + 2), s.slice(i + 4, end));
    i = end;
  }
  return out;
}

/** อ่าน QR ของสลิปธนาคารไทยและทรูมันนี่ คืน null เมื่อเป็น QR อื่นหรือเลขตรวจสอบไม่ตรง */
export function parseSlipQr(raw: string): SlipQr | null {
  // บางแอปตัดเลข 0 นำหน้าของเลขตรวจสอบทิ้ง
  const m = /^(.*9104)([0-9a-f]{3,4})$/i.exec(raw.trim());
  if (!m || crc16(m[1]!) !== parseInt(m[2]!, 16)) return null;
  const root = fields(m[1]!.slice(0, -4)), slip = fields(root?.get('00') ?? '');
  if (!slip) return null;
  if (slip.get('00') === '000001') {
    const bank = slip.get('01'), ref = slip.get('02');
    return bank && ref ? { ref: `${bank}:${ref}` } : null;
  }
  if (slip.get('00') === '01' && slip.get('01') === '01' && slip.get('03')) {
    const d = slip.get('04') ?? '', day = `${d.slice(4)}-${d.slice(2, 4)}-${d.slice(0, 2)}`;
    return { ref: `tmn:${slip.get('03')}`, ...(isDay(day) ? { day } : {}) };
  }
  return null;
}
