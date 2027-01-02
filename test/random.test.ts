import { expect, it } from 'vitest';
import { applyChanges, checkState, initialState, invert, plan, type Change, type Command } from '../src/engine/commands';
import { summarize } from '../src/engine/summary';
import { RuleError, type EntryInput, type State } from '../src/engine/types';

/**
 * ตัวคิดเงินอีกตัวที่เขียนคนละวิธี: เดินทีละวัน เปิดรอบเมื่อถึงวัน จดยอดแผนของแต่ละรอบไว้ แล้วไล่รายการตามตารางเหตุการณ์ในข้อกำหนด
 * ไม่เรียกใช้ฟังก์ชันของแอปเลย เพื่อจับข้อผิดพลาดที่ตัวหลักมองไม่เห็น
 */
class Oracle {
  day = 0; // จำนวนวันนับจากวันเริ่มใช้
  cycles: number[]; next: number; startDay = 1;
  plans: { id: string; kind: string; pct: boolean; value: number; live: boolean }[] = [];
  due: { plan: string; kind: string; cycle: number; pct: boolean; value: number; shut: boolean; openedAt: number }[] = [];
  entries: any[] = []; bank = 0; card = 0;
  constructor(readonly t0: number) { this.cycles = [this.back(0, 1)]; this.next = this.find(0, 1); }
  date(n: number) { return new Date(this.t0 + n * 864e5); }
  isStart(n: number, day: number) { const d = this.date(n), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); return d.getUTCDate() === Math.min(day, last); }
  find(n: number, day: number) { do n++; while (!this.isStart(n, day)); return n; }
  back(n: number, day: number) { while (!this.isStart(n, day)) n--; return n; }
  get cycle() { return this.cycles.at(-1)!; }
  tick() {
    this.day++;
    if (this.day !== this.next) return;
    this.cycles.push(this.day); this.next = this.find(this.day, this.startDay);
    for (const p of this.plans) if (p.live) this.due.push({ plan: p.id, kind: p.kind, cycle: this.day, pct: p.pct, value: p.value, shut: false, openedAt: this.day });
  }
  cycleAt(d: number) { return this.cycles.findLast((c) => c <= d)!; }
  figures() {
    const inc = (c: number) => this.entries.filter((e) => e.kind === 'income' && this.cycleAt(e.d) === c).reduce((a, e) => a + e.amount, 0);
    let bank = this.bank, card = this.card, spent = 0, saved = 0, today = 0;
    const lastShut = new Map<string, number>();
    for (const u of this.due) if (u.shut) lastShut.set(u.plan, Math.max(u.cycle, lastShut.get(u.plan) ?? -1e9));
    const owe = this.due.filter((u) => u.kind === 'bill' && !u.shut).map((u) => ({ ...u, rest: u.pct ? Math.floor((inc(u.cycle) * u.value) / 10000) : u.value }));
    for (const e of [...this.entries].sort((a, b) => a.d - b.d || a.m - b.m || a.n - b.n)) {
      const now = this.cycleAt(e.d) === this.cycle;
      switch (e.kind) {
        case 'income': bank += e.amount; break;
        case 'match': if (e.via === 'bank') bank = e.amount; else card = e.amount; break;
        case 'cardpay': bank -= e.amount; card -= e.amount; break;
        case 'save': bank -= e.amount; if (now) saved += e.amount; break;
        case 'expense': if (e.via === 'bank') bank -= e.amount; else card += e.amount; if (now) spent += e.amount; if (e.d === this.day) today += e.amount; break;
        case 'bill': {
          if (e.via === 'bank') bank -= e.amount; else card += e.amount;
          if (now) spent += e.amount;
          const c = this.cycleAt(e.d); let left = e.amount;
          if (c > (lastShut.get(e.plan) ?? -1e9)) for (const o of owe) if (o.plan === e.plan && o.cycle <= c) { const x = Math.min(left, o.rest); o.rest -= x; left -= x; }
        }
      }
    }
    const held = owe.reduce((a, o) => a + o.rest, 0);
    const goal = this.due.filter((u) => u.kind === 'goal' && u.cycle === this.cycle && !u.shut).reduce((a, u) => a + (u.pct ? Math.floor((inc(u.cycle) * u.value) / 10000) : u.value), 0);
    const available = bank - held - card - Math.max(0, goal - saved), daysLeft = this.next - this.day;
    const budget = Math.max(0, Math.floor((available + today) / daysLeft));
    return { bank, held, card, spent, saved, goal, available, daysLeft, budget, today, income: inc(this.cycle) };
  }
}

function rng(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const plain = (s: State) => JSON.stringify([s.settings, ...[s.entries, s.cats, s.plans].map((m) => [...(m as Map<string, unknown>)].sort(([a], [b]) => (a < b ? -1 : 1)))]);

it('สุ่มเพิ่ม แก้ ลบ ปิดบิล เปลี่ยนรอบ และเลิกทำ ยอดตรงกับตัวคิดเงินอีกตัวทุกขั้น', () => {
  const tally: Record<string, number> = {};
  for (let seed = 1; seed <= 200; seed++) {
    const r = rng(seed), int = (n: number) => Math.floor(r() * n), pick = <T>(l: readonly T[]) => l[int(l.length)]!;
    const t0 = Date.UTC(2027, int(24), 1 + int(28));
    let o = new Oracle(t0), id = 0;
    const iso = (d: number, m: number) => new Date(t0 + d * 864e5 + m * 6e4).toISOString().slice(0, 16);
    let s = initialState(iso(0, 0)), minute = 0;
    const now = () => iso(o.day, minute);
    const attempt = (cmd: Command): Change[] | null => {
      try { const c = plan(s, cmd, now()); const next = applyChanges(s, c); checkState(next); s = next; return c; }
      catch (e) { if (e instanceof RuleError) { tally['ปฏิเสธ ' + e.code] = (tally['ปฏิเสธ ' + e.code] ?? 0) + 1; return null; } throw e; }
    };
    attempt({ do: 'addCategory', id: 'p', kind: 'pay', name: 'จ่าย' }); attempt({ do: 'addCategory', id: 'i', kind: 'in', name: 'รับ' });
    const entry = (eid: string) => {
      const bills = o.plans.filter((p) => p.kind === 'bill' && p.live);
      const kind = pick(['income', 'expense', 'expense', 'expense', 'cardpay', 'save', 'match', ...(bills.length ? ['bill', 'bill'] : [])]);
      const d = r() < 0.7 ? o.day : int(o.day + 1), m = d === o.day ? int(minute + 1) : int(1440);
      const via = pick(['bank', 'card']), amount = kind === 'match' ? int(300_000) : 1 + int(kind === 'income' ? 5_000_000 : 300_000);
      return { id: eid, kind, d, m, amount, at: iso(d, m), via, of: via, cat: kind === 'income' ? 'i' : 'p', plan: bills.length ? pick(bills).id : '' };
    };
    for (let step = 0; step < 150; step++) {
      if (r() < 0.35) { const k = 1 + int(r() < 0.15 ? 40 : 4); for (let i = 0; i < k; i++) o.tick(); minute = 0; } else minute = Math.min(1439, minute + int(200));
      const saved = structuredClone(o), before = s, keep = Object.setPrototypeOf(saved, Oracle.prototype) as Oracle;
      const dice = r(); let done: Change[] | null = null, what = '';
      const live = o.plans.filter((p) => p.live);
      if (dice < 0.5) {
        what = 'เพิ่มรายการ'; const e = entry('e' + ++id);
        done = attempt({ do: 'addEntry', entry: e as unknown as EntryInput });
        if (done) o.entries.push({ ...e, n: id });
      } else if (dice < 0.62 && o.entries.length) {
        what = 'แก้รายการ'; const old = pick(o.entries), e = entry(old.id);
        done = attempt({ do: 'editEntry', entry: e as unknown as EntryInput });
        if (done) o.entries[o.entries.indexOf(old)] = { ...e, n: old.n };
      } else if (dice < 0.72 && o.entries.length) {
        what = 'ลบรายการ'; const old = pick(o.entries);
        done = attempt({ do: 'removeEntry', id: old.id });
        if (done) o.entries.splice(o.entries.indexOf(old), 1);
      } else if (dice < 0.8) {
        what = 'เพิ่มแผน'; const pct = r() < 0.4, p = { id: 'l' + ++id, kind: pick(['bill', 'bill', 'goal']), pct, value: 1 + int(pct ? 4000 : 900_000), live: true };
        done = attempt({ do: 'addPlan', name: p.id, ...p } as Command);
        if (done) { o.plans.push(p); o.due.push({ plan: p.id, kind: p.kind, cycle: o.cycle, pct, value: p.value, shut: false, openedAt: o.day }); }
      } else if (dice < 0.86 && live.length) {
        what = 'แก้แผน'; const p = pick(live), pct = r() < 0.4, value = 1 + int(pct ? 4000 : 900_000);
        done = attempt({ do: 'editPlan', id: p.id, name: p.id, pct, value });
        if (done) { Object.assign(p, { pct, value }); Object.assign(o.due.find((u) => u.plan === p.id && u.cycle === o.cycle)!, { pct, value }); }
      } else if (dice < 0.9 && live.length) {
        const p = pick(live);
        if (p.kind === 'bill' && r() < 0.6) { what = 'ปิดบิล'; done = attempt({ do: 'closeBill', id: p.id }); }
        else { what = 'ลบแผน'; done = attempt({ do: 'removePlan', id: p.id }); if (done) p.live = false; }
        if (done) for (const u of o.due) if (u.plan === p.id) u.shut = true;
      } else if (dice < 0.93) {
        what = 'เปลี่ยนวันเริ่มรอบ'; const day = 1 + int(31);
        if (o.entries.length) { // กรณีตั้งค่าครั้งแรกทดสอบแยกใน rules.test.ts
          done = attempt({ do: 'setCycleDay', day });
          if (done?.length) { o.startDay = day; o.next = o.find(o.day, day); }
        }
      } else if (dice < 0.95) {
        what = 'ยอดตั้งต้น'; const bank = int(9_000_000), card = int(500_000);
        done = attempt({ do: 'setOpening', bank, card });
        if (done) { o.bank = bank; o.card = card; }
      }
      if (done?.length) {
        tally[what] = (tally[what] ?? 0) + 1;
        if (r() < 0.3) { // เลิกทำแล้วต้องกลับมาเหมือนเดิมทุกตัวอักษร
          s = applyChanges(s, invert(done)); checkState(s);
          expect(plain(s)).toBe(plain(before)); o = keep; tally['เลิกทำ'] = (tally['เลิกทำ'] ?? 0) + 1;
        }
      } else if (!done) expect(s).toBe(before);

      const x = summarize(s, now()), y = o.figures();
      const got = { bank: x.bank, held: x.billsHeld, card: x.cardDebt, spent: x.spent, saved: x.saved, goal: x.goal, available: x.available, daysLeft: x.cycle.daysLeft, budget: x.budgetToday, today: x.spentToday, income: x.income };
      expect(got, `seed ${seed} step ${step} ${what}`).toEqual(y);
      expect(x.leftToday - x.overToday).toBe(x.budgetToday - x.spentToday);
      expect(x.byCategory.reduce((a, c) => a + c.amount, 0)).toBe(x.spent);
      expect(x.cardDebt).toBeGreaterThanOrEqual(0);
      for (const b of x.bills) expect(b.held).toBeGreaterThanOrEqual(b.carried);
      tally['เทียบยอด'] = (tally['เทียบยอด'] ?? 0) + 1;
    }
  }
  console.log(tally);
}, 120_000);
