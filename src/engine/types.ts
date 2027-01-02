import type { CycleRule, Day, Moment } from './dates';
import type { Satang } from './money';

export type Via = 'bank' | 'card';

interface EntryBase { id: string; at: Moment; amount: Satang; note?: string; /** เลขอ้างอิงจากสลิป */ ref?: string; /** ลำดับที่บันทึก ใช้เรียงเมื่อเวลาเท่ากัน */ seq: number }
export type Entry =
  | (EntryBase & { kind: 'income'; cat: string })
  | (EntryBase & { kind: 'expense'; cat: string; via: Via })
  | (EntryBase & { kind: 'bill'; plan: string; via: Via })
  | (EntryBase & { kind: 'cardpay' })
  /** รูดบัตรที่อ่านจากแจ้งเตือน ไม่มีหมวด */
  | (EntryBase & { kind: 'swipe' })
  | (EntryBase & { kind: 'save' })
  /** ยอดจริงจากธนาคาร ณ เวลานั้น ยอดของบัญชีหรือบัตรนับต่อจากตรงนี้ รายการที่เก่ากว่าจึงไม่ถูกหักซ้ำ */
  /** start = ตั้งยอดบัตรครั้งแรก ทั้งก้อนเป็นหนี้เดิม ไม่ใช่ยอดที่เพิ่งรูด */
  | (EntryBase & { kind: 'match'; of: Via; start?: true });

export interface Category { id: string; kind: 'pay' | 'in'; name: string; off: boolean; seq: number }

/** ยอดของแผน: บาท = สตางค์, เปอร์เซ็นต์ = ส่วนในหมื่นของรายได้ในรอบ */
export interface PlanValue { pct: boolean; value: number }
export interface Plan {
  id: string; kind: 'bill' | 'goal'; name: string; seq: number;
  /** ค่าที่ใช้ตั้งแต่รอบ from เป็นต้นไป รอบก่อนหน้านั้นไม่เปลี่ยน */
  versions: (PlanValue & { from: Day })[];
  /** เลิกกันเงินทุกรอบจนถึงรอบนี้แล้ว */
  closedThrough?: Day;
  /** ลบแล้ว ไม่กันเงินตั้งแต่รอบนี้ */
  deletedFrom?: Day;
}

export interface Settings { id: 'settings'; openedOn: Day; openingBank: Satang; openingCard: Satang; rules: CycleRule[]; /** รอบนั้นตั้งใจจ่ายบัตรรวมเท่าไร รอบใหม่ต้องตอบใหม่ */ cardPlan?: { cycle: Day; amount: Satang } }

export interface State {
  settings: Settings;
  entries: ReadonlyMap<string, Entry>;
  cats: ReadonlyMap<string, Category>;
  plans: ReadonlyMap<string, Plan>;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type EntryInput = DistributiveOmit<Entry, 'seq'>;

/** ผิดกติกาการเงิน ข้อความเป็นภาษาไทยพร้อมแสดงให้ผู้ใช้ */
export class RuleError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'RuleError'; }
}
