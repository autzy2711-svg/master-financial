import { isMoment, type Moment } from '../engine/dates';
import { MAX_AMOUNT, type Satang } from '../engine/money';

/** สลิปที่คำสั่งลัดอ่านยอดมาให้ รอผู้ใช้เลือกหมวด ยังไม่นับเป็นรายจ่าย */
export interface Waiting { id: string; amount: Satang; at: Moment; /** ยอดรูดบัตรจากแจ้งเตือน ลงให้เองโดยไม่ต้องเลือก */ kind?: 'card' }
interface Saved { link: { url: string; key: string } | null; items: Waiting[]; /** รหัสที่เคยรับแล้ว กันรับซ้ำเมื่อแจ้งตู้ไม่สำเร็จ */ seen: string[]; checked: Moment | null }

const NAME = 'slip-inbox', SEEN = 1000;
const NONE: Saved = { link: null, items: [], seen: [], checked: null };
const fine = (x: Waiting) => typeof x?.id === 'string' && !!x.id && Number.isSafeInteger(x.amount) && x.amount > 0 && x.amount <= MAX_AMOUNT && isMoment(x.at);

/** รหัสเชื่อมต่อ = ที่อยู่ตู้ + # + กุญแจ รับเฉพาะ https ยกเว้นตอนทดสอบในเครื่อง */
export function parseLink(text: string): Saved['link'] {
  const m = /^(https:\/\/[a-z0-9.-]+|http:\/\/localhost:\d+)\/?#([\w-]{8,})$/i.exec(text.trim());
  return m && { url: m[1]!, key: m[2]! };
}

/** ตู้รับสลิป เก็บในเครื่องก่อนแล้วจึงบอกตู้ให้ล้าง ข้อมูลจึงไม่หายถ้าเน็ตหลุดกลางทาง */
export class Inbox {
  private saved: Saved;
  private listeners = new Set<() => void>();
  private working: Promise<boolean> | null = null;

  constructor(private readonly box: Pick<Storage, 'getItem' | 'setItem'>, private readonly now: () => Moment, private readonly call: typeof fetch = (...a) => fetch(...a)) {
    let old: Partial<Saved> = {};
    try { old = JSON.parse(box.getItem(NAME) ?? '{}') as Partial<Saved>; } catch { /* เสียหาย เริ่มใหม่ */ }
    this.saved = { ...NONE, ...old };
  }

  /** สลิปที่รอผู้ใช้เลือก ไม่รวมยอดรูดบัตร */
  get items(): readonly Waiting[] { return this.saved.items.filter((x) => x.kind !== 'card'); }
  /** ยอดรูดบัตรที่ยังไม่ได้ลงบัญชี */
  get swipes(): readonly Waiting[] { return this.saved.items.filter((x) => x.kind === 'card'); }
  get linked(): boolean { return !!this.saved.link; }
  get checked(): Moment | null { return this.saved.checked; }
  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  private keep(o: Partial<Saved>): void {
    const next = { ...this.saved, ...o };
    this.box.setItem(NAME, JSON.stringify(next)); // เก็บไม่ได้ให้ล้มตรงนี้ ก่อนบอกตู้ให้ล้าง
    this.saved = next;
    for (const fn of this.listeners) fn();
  }

  private async ask(link: NonNullable<Saved['link']>, path: string, body?: unknown): Promise<unknown> {
    const r = await this.call(link.url + path, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${link.key}` }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10_000), cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  }

  /** คืนข้อความเมื่อเชื่อมไม่ได้ */
  async connect(text: string): Promise<string | null> {
    const link = parseLink(text);
    if (!link) return 'รหัสไม่ถูกต้อง คัดลอกใหม่อีกครั้ง';
    try { await this.ask(link, '/out'); }
    catch (e) { return e instanceof Error && e.message === '403' ? 'รหัสนี้ใช้ไม่ได้แล้ว คัดลอกใหม่อีกครั้ง' : 'ติดต่อตู้ไม่ได้ เช็กเน็ตแล้วลองใหม่'; }
    this.keep({ link });
    await this.sync();
    return null;
  }
  disconnect(): void { this.keep({ link: null, checked: null }); }

  /** รับของจากตู้ เงียบเมื่อไม่มีเน็ต คืน true เมื่อติดต่อได้ */
  sync(): Promise<boolean> {
    return this.working ??= this.pull().catch(() => false).finally(() => { this.working = null; });
  }
  private async pull(): Promise<boolean> {
    const { link } = this.saved;
    if (!link) return false;
    const got = ((await this.ask(link, '/out')) as { items?: Waiting[] }).items ?? [];
    if (this.saved.link !== link) return false;
    const seen = new Set(this.saved.seen), fresh = got.filter((x) => fine(x) && !seen.has(x.id)).map(({ id, amount, at, kind }): Waiting => (kind === 'card' ? { id, amount, at, kind } : { id, amount, at }));
    this.keep({ items: [...this.saved.items, ...fresh].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)), seen: [...this.saved.seen, ...fresh.map((x) => x.id)].slice(-SEEN), checked: this.now() });
    if (got.length) await this.ask(link, '/done', { ids: got.map((x) => x.id) });
    return true;
  }

  remove(id: string): void { this.keep({ items: this.saved.items.filter((x) => x.id !== id) }); }
  restore(item: Waiting): void { if (!this.saved.items.some((x) => x.id === item.id)) this.keep({ items: [item, ...this.saved.items] }); }
}
