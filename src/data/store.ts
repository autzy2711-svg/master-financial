import { applyChanges, checkState, initialState, invert, plan, type Change, type Command } from '../engine/commands';
import { thaiMoment, type Moment } from '../engine/dates';
import { RuleError, type Category, type Entry, type Plan, type Settings, type State } from '../engine/types';

const STORES = ['entries', 'cats', 'plans', 'settings', 'meta'] as const;
const VERSION = 1;

const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const finished = (tx: IDBTransaction) => new Promise<void>((ok, no) => {
  tx.oncomplete = () => ok();
  tx.onabort = () => no(tx.error ?? new Error('ยกเลิกการบันทึก'));
});

function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(name, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      // เลขอ้างอิงซ้ำถูกกันที่ฐานข้อมูลอีกชั้น นอกจากที่ส่วนคำนวณตรวจแล้ว
      db.createObjectStore('entries', { keyPath: 'id' }).createIndex('ref', 'ref', { unique: true });
      for (const s of ['cats', 'plans', 'settings'] as const) db.createObjectStore(s, { keyPath: 'id' });
      db.createObjectStore('meta');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error('ปิดแอปที่เปิดค้างอยู่อีกหน้าต่างก่อน'));
  });
}

async function readAll(tx: IDBTransaction): Promise<State | null> {
  const all = <T>(s: string) => done(tx.objectStore(s).getAll() as IDBRequest<T[]>);
  const [entries, cats, plans, settings] = await Promise.all([all<Entry>('entries'), all<Category>('cats'), all<Plan>('plans'), all<Settings>('settings')]);
  const map = <T extends { id: string }>(l: T[]) => new Map(l.map((x) => [x.id, x]));
  return settings[0] ? { settings: settings[0], entries: map(entries), cats: map(cats), plans: map(plans) } : null;
}

function writeChanges(tx: IDBTransaction, changes: readonly Change[]): void {
  // ลบก่อนเขียน เพื่อให้ย้ายเลขอ้างอิงระหว่างรายการในคำสั่งเดียวได้โดยไม่ชนดัชนี
  for (const c of changes) if (!c.after) tx.objectStore(c.store).delete(c.id);
  for (const c of changes) if (c.after) tx.objectStore(c.store).put(c.after);
}

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const x = Object.entries(a).filter(([, v]) => v !== undefined), y = b as Record<string, unknown>;
  return x.length === Object.values(y).filter((v) => v !== undefined).length && x.every(([k, v]) => same(v, y[k]));
};

/** ใช้เลิกทำคำสั่งนั้น */
export type Receipt = readonly Change[];

/**
 * ที่เก็บข้อมูลเดียวของแอป ทุกคำสั่งอยู่ใน transaction เดียว: ลงครบทุกส่วนหรือไม่ลงเลย
 * state ในหน่วยความจำเปลี่ยนหลังฐานข้อมูลยืนยันว่าลงถาวรแล้วเท่านั้น
 */
export class Store {
  private db: IDBDatabase | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  private rev = 0;
  private current!: State;

  private constructor(private readonly name: string, private readonly clock: () => number) {}

  static async open(name = 'master-financial', clock: () => number = Date.now): Promise<Store> {
    const s = new Store(name, clock);
    await s.inTx(async (tx) => {
      const found = await s.refresh(tx, true);
      if (found) return found;
      const fresh = initialState(s.now);
      tx.objectStore('settings').put(fresh.settings);
      return s.bump(tx, fresh);
    });
    return s;
  }

  get state(): State { return this.current; }
  get now(): Moment { return thaiMoment(this.clock()); }

  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** ทำคำสั่ง คืนใบสำหรับเลิกทำ หรือ null เมื่อไม่มีอะไรเปลี่ยน */
  run(cmd: Command): Promise<Receipt | null> {
    return this.enqueue(async () => {
      let receipt: Receipt | null = null;
      await this.inTx(async (tx) => {
        const base = (await this.refresh(tx))!;
        const changes = plan(base, cmd, this.now);
        receipt = changes.length ? changes : null;
        return this.write(tx, base, changes);
      });
      return receipt;
    });
  }

  /** คืนค่าก่อนคำสั่งนั้นทั้งหมด ไม่ทำถ้าข้อมูลถูกแก้ต่อไปแล้ว */
  undo(receipt: Receipt): Promise<void> {
    return this.enqueue(() => this.inTx(async (tx) => {
      const base = (await this.refresh(tx))!;
      for (const c of receipt) {
        const cur = c.store === 'settings' ? base.settings : base[c.store].get(c.id);
        if (!same(cur, c.after)) throw new RuleError('undo-stale', 'เลิกทำไม่ได้ เพราะรายการนี้ถูกแก้ไปแล้ว');
      }
      return this.write(tx, base, invert(receipt));
    }));
  }

  close(): void { this.db?.close(); this.db = null; }

  /** ทำทีละคำสั่งตามลำดับ คำสั่งที่ล้มไม่ขวางคำสั่งถัดไป */
  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const p = this.queue.then(job);
    this.queue = p.catch(() => {});
    return p;
  }

  private write(tx: IDBTransaction, base: State, changes: readonly Change[]) {
    if (!changes.length) return { state: base, rev: this.rev };
    const state = applyChanges(base, changes);
    checkState(state);
    writeChanges(tx, changes);
    return this.bump(tx, state);
  }

  private pendingRev = 0;
  private bump(tx: IDBTransaction, state: State) {
    tx.objectStore('meta').put(++this.pendingRev, 'rev');
    return { state, rev: this.pendingRev };
  }

  /** อ่านใหม่เฉพาะเมื่ออีกหน้าต่างเขียนไปก่อน */
  private async refresh(tx: IDBTransaction): Promise<State>;
  private async refresh(tx: IDBTransaction, first: true): Promise<{ state: State; rev: number } | null>;
  private async refresh(tx: IDBTransaction, first?: true) {
    const rev = ((await done(tx.objectStore('meta').get('rev'))) as number | undefined) ?? 0;
    this.pendingRev = rev;
    if (!first && rev === this.rev) return this.current;
    const state = await readAll(tx);
    if (first) return state && { state, rev };
    if (!state) throw new Error('ไม่พบข้อมูลในเครื่อง');
    this.rev = rev; this.current = state;
    return state;
  }

  private async begin(): Promise<IDBTransaction> {
    for (let again = false; ; again = true) {
      if (!this.db) {
        const db = await openDb(this.name);
        db.onversionchange = () => { db.close(); this.db = null; };
        db.onclose = () => { this.db = null; };
        this.db = db;
      }
      try {
        return this.db.transaction(STORES, 'readwrite', { durability: 'strict' });
      } catch (e) {
        // iOS อาจตัดการเชื่อมต่อฐานข้อมูลตอนแอปอยู่เบื้องหลัง เปิดใหม่หนึ่งครั้ง
        this.db = null;
        if (again) throw e;
      }
    }
  }

  private async inTx(body: (tx: IDBTransaction) => Promise<{ state: State; rev: number }>): Promise<void> {
    const shown = this.current;
    try {
      const tx = await this.begin();
      const end = finished(tx);
      end.catch(() => {});
      let next: { state: State; rev: number };
      try {
        next = await body(tx);
      } catch (e) {
        try { tx.abort(); } catch { /* จบไปแล้ว */ }
        await end.catch(() => {});
        throw e;
      }
      await end;
      this.rev = next.rev;
      this.current = next.state;
    } finally {
      // แจ้งหน้าจอเมื่อข้อมูลเปลี่ยนจริง รวมถึงที่อ่านมาจากอีกหน้าต่าง
      if (this.current !== shown) for (const fn of this.listeners) fn();
    }
  }
}
