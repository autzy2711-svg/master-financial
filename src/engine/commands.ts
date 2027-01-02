import { cycleOf, cycleStarts, dayOf, isDay, isMoment, lastStart, minutesBetween, nextStart, type Day, type Moment } from './dates';
import { formatBaht, MAX_AMOUNT, type Satang } from './money';
import { byTime, cardDebtOf, cardStart } from './summary';
import { RuleError, type Category, type Entry, type EntryInput, type Plan, type PlanValue, type Settings, type State } from './types';

export type Command =
  | { do: 'addEntry'; entry: EntryInput }
  | { do: 'editEntry'; entry: EntryInput }
  | { do: 'removeEntry'; id: string }
  | { do: 'addCategory'; id: string; kind: 'pay' | 'in'; name: string }
  | { do: 'renameCategory'; id: string; name: string }
  | { do: 'setCategoryOff'; id: string; off: boolean }
  | ({ do: 'addPlan'; id: string; kind: 'bill' | 'goal'; name: string } & PlanValue)
  | ({ do: 'editPlan'; id: string; name: string } & PlanValue)
  | { do: 'removePlan'; id: string }
  | { do: 'closeBill'; id: string }
  | { do: 'setCycleDay'; day: number }
  | { do: 'setOpening'; bank: Satang; card: Satang }
  /** รอบนี้จะจ่ายบัตรรวมเท่าไร 0 = รอบนี้ไม่จ่าย */
  | { do: 'setCardPlan'; amount: Satang };

export type Change =
  | { store: 'entries'; id: string; before?: Entry; after?: Entry }
  | { store: 'cats'; id: string; before?: Category; after?: Category }
  | { store: 'plans'; id: string; before?: Plan; after?: Plan }
  | { store: 'settings'; id: 'settings'; before: Settings; after: Settings };

const fail = (code: string, message: string): never => { throw new RuleError(code, message); };

export function initialState(now: Moment): State {
  const openedOn = dayOf(now);
  return { settings: { id: 'settings', openedOn, openingBank: 0, openingCard: 0, rules: [{ from: lastStart(openedOn, 1), day: 1, after: null }] }, entries: new Map(), cats: new Map(), plans: new Map() };
}

export const currentCycle = (s: State, now: Moment): Day => cycleOf(cycleStarts(s.settings.rules, dayOf(now)), dayOf(now));

/** ใส่ผลการเปลี่ยนแปลงลงในสำเนา ไม่แตะของเดิม */
export function applyChanges(s: State, changes: readonly Change[]): State {
  let settings = s.settings;
  const maps = { entries: new Map(s.entries), cats: new Map(s.cats), plans: new Map(s.plans) };
  for (const c of changes) {
    if (c.store === 'settings') settings = c.after;
    else if (c.after) (maps[c.store] as Map<string, unknown>).set(c.id, c.after);
    else maps[c.store].delete(c.id);
  }
  return { settings, ...maps };
}

export const invert = (changes: readonly Change[]): Change[] => changes.map((c) => ({ ...c, before: c.after, after: c.before }) as Change).reverse();

const amountOk = (v: number) => Number.isSafeInteger(v) && v >= 0;

/** เงื่อนไขที่ต้องจริงเสมอไม่ว่าจะเปลี่ยนอะไร ตรวจก่อนลงฐานข้อมูลทุกครั้งรวมถึงตอนเลิกทำ */
export function checkState(s: State): void {
  const debt = cardDebtOf(s);
  if (debt < 0) {
    const pay = [...s.entries.values()].filter((e) => e.kind === 'cardpay').sort(byTime).at(-1);
    fail('card-negative', pay
      ? `ทำไม่ได้ เพราะชำระบัตรไว้เกินยอดค้าง ${formatBaht(-debt)} บาท แก้รายการชำระบัตร ${formatBaht(pay.amount)} วันที่ ${+pay.at.slice(8, 10)}/${+pay.at.slice(5, 7)} ก่อน`
      : 'ยอดบัตรค้างติดลบไม่ได้');
  }
  const refs = new Set<string>();
  for (const e of s.entries.values()) {
    if (e.ref) { if (refs.has(e.ref)) fail('duplicate-ref', 'บันทึกสลิปนี้ไปแล้ว'); refs.add(e.ref); }
    if (e.kind === 'income' || e.kind === 'expense') { if (s.cats.get(e.cat)?.kind !== (e.kind === 'income' ? 'in' : 'pay')) fail('missing-category', 'หมวดนี้มีรายการใช้อยู่'); }
    else if (e.kind === 'bill' && s.plans.get(e.plan)?.kind !== 'bill') fail('missing-plan', 'รายจ่ายรายเดือนนี้มีรายการจ่ายอยู่');
  }
}

function checkEntry(s: State, e: EntryInput, now: Moment, old?: Entry): void {
  if (!Number.isSafeInteger(e.amount) || e.amount < 0 || (e.amount === 0 && e.kind !== 'match')) fail('amount', 'ใส่ยอดมากกว่า 0');
  if (e.amount > MAX_AMOUNT) fail('amount', 'ยอดมากเกินไป');
  if (!isMoment(e.at)) fail('time', 'วันเวลาไม่ถูกต้อง');
  if (e.at > now && e.at !== old?.at) fail('future', 'ลงรายการล่วงหน้าไม่ได้');
  if (dayOf(e.at) < s.settings.openedOn) fail('before-open', 'ลงก่อนวันเริ่มใช้แอปไม่ได้ เพราะรวมอยู่ในยอดตอนเริ่มใช้แล้ว');
  if (e.kind === 'income' || e.kind === 'expense') {
    const c = s.cats.get(e.cat);
    if (!c || c.kind !== (e.kind === 'income' ? 'in' : 'pay')) return fail('category', 'เลือกหมวดก่อน');
    if (c.off && !(old && 'cat' in old && old.cat === c.id)) fail('category-off', 'หมวดนี้เลิกใช้แล้ว');
  }
  if (e.kind === 'bill') {
    const p = s.plans.get(e.plan);
    if (!p || p.kind !== 'bill') return fail('plan', 'เลือกรายจ่ายรายเดือนก่อน');
    if (p.deletedFrom && !(old?.kind === 'bill' && old.plan === p.id)) fail('plan-deleted', 'รายจ่ายรายเดือนนี้ลบไปแล้ว');
  }
}

/** เก็บเฉพาะช่องที่รู้จัก และไม่เก็บช่องว่าง */
function cleanEntry(e: EntryInput, seq: number): Entry {
  const base = { id: e.id, at: e.at, amount: e.amount, seq, ...(e.note?.trim() ? { note: e.note.trim() } : {}), ...(e.ref ? { ref: e.ref } : {}) };
  switch (e.kind) {
    case 'income': return { ...base, kind: e.kind, cat: e.cat };
    case 'expense': return { ...base, kind: e.kind, cat: e.cat, via: e.via };
    case 'bill': return { ...base, kind: e.kind, plan: e.plan, via: e.via };
    case 'match': return { ...base, kind: e.kind, of: e.of, ...(e.start && e.of === 'card' ? { start: true as const } : {}) };
    default: return { ...base, kind: e.kind };
  }
}

const PLAN_WORD = { bill: 'รายจ่ายรายเดือน', goal: 'เป้าออม' } as const;

const nextSeq = (m: ReadonlyMap<string, { seq: number }>) => { let n = 0; for (const x of m.values()) if (x.seq > n) n = x.seq; return n + 1; };

function nameFor(raw: string, taken: Iterable<{ id: string; name: string }>, id: string, what: string): string {
  const name = raw.trim();
  if (!name) fail('name', `ใส่ชื่อ${what}ก่อน`);
  for (const x of taken) if (x.id !== id && x.name === name) fail('name-taken', `มี${what}นี้แล้ว`);
  return name;
}

function valueFor(v: PlanValue): PlanValue {
  if (!Number.isSafeInteger(v.value) || v.value <= 0) fail('amount', 'ใส่ยอดมากกว่า 0');
  if (v.pct ? v.value > 10_000 : v.value > MAX_AMOUNT) fail('amount', v.pct ? 'เกิน 100% ไม่ได้' : 'ยอดมากเกินไป');
  return { pct: v.pct, value: v.value };
}

/** แปลงคำสั่งเป็นรายการเปลี่ยนแปลง ไม่แตะข้อมูลจริง คืนรายการว่างเมื่อไม่มีอะไรเปลี่ยน */
export function plan(s: State, cmd: Command, now: Moment): Change[] {
  const livePlans = (kind: Plan['kind']) => [...s.plans.values()].filter((p) => p.kind === kind && !p.deletedFrom);
  const kindCats = (kind: Category['kind']) => [...s.cats.values()].filter((c) => c.kind === kind);
  const needPlan = (id: string) => { const p = s.plans.get(id); return !p || p.deletedFrom ? fail('missing', 'ไม่พบรายการนี้แล้ว') : p; };
  const needCat = (id: string) => s.cats.get(id) ?? fail('missing', 'ไม่พบหมวดนี้แล้ว');

  switch (cmd.do) {
    case 'addEntry': {
      if (s.entries.has(cmd.entry.id)) return []; // แตะซ้ำด้วยคำสั่งเดิม ไม่ลงซ้ำ
      checkEntry(s, cmd.entry, now);
      return [{ store: 'entries', id: cmd.entry.id, after: cleanEntry(cmd.entry, nextSeq(s.entries)) }];
    }
    case 'editEntry': {
      const before = s.entries.get(cmd.entry.id) ?? fail('missing', 'ไม่พบรายการนี้แล้ว');
      checkEntry(s, cmd.entry, now, before);
      return [{ store: 'entries', id: before.id, before, after: cleanEntry({ ...cmd.entry, ref: before.ref }, before.seq) }];
    }
    case 'removeEntry': {
      const before = s.entries.get(cmd.id) ?? fail('missing', 'ไม่พบรายการนี้แล้ว');
      return [{ store: 'entries', id: before.id, before }];
    }
    case 'addCategory': {
      if (s.cats.has(cmd.id)) return [];
      return [{ store: 'cats', id: cmd.id, after: { id: cmd.id, kind: cmd.kind, name: nameFor(cmd.name, kindCats(cmd.kind), cmd.id, 'หมวด'), off: false, seq: nextSeq(s.cats) } }];
    }
    case 'renameCategory': {
      const before = needCat(cmd.id);
      return [{ store: 'cats', id: before.id, before, after: { ...before, name: nameFor(cmd.name, kindCats(before.kind), before.id, 'หมวด') } }];
    }
    case 'setCategoryOff': {
      const before = needCat(cmd.id);
      return before.off === cmd.off ? [] : [{ store: 'cats', id: before.id, before, after: { ...before, off: cmd.off } }];
    }
    case 'addPlan': {
      if (s.plans.has(cmd.id)) return [];
      const name = nameFor(cmd.name, livePlans(cmd.kind), cmd.id, PLAN_WORD[cmd.kind]);
      return [{ store: 'plans', id: cmd.id, after: { id: cmd.id, kind: cmd.kind, name, seq: nextSeq(s.plans), versions: [{ ...valueFor(cmd), from: currentCycle(s, now) }] } }];
    }
    case 'editPlan': {
      const before = needPlan(cmd.id), from = currentCycle(s, now), v = valueFor(cmd), last = before.versions.at(-1)!;
      const name = nameFor(cmd.name, livePlans(before.kind), before.id, PLAN_WORD[before.kind]);
      const versions = last.pct === v.pct && last.value === v.value ? before.versions : [...before.versions.filter((x) => x.from < from), { ...v, from }];
      return [{ store: 'plans', id: before.id, before, after: { ...before, name, versions } }];
    }
    case 'removePlan': {
      const before = needPlan(cmd.id);
      return [{ store: 'plans', id: before.id, before, after: { ...before, deletedFrom: currentCycle(s, now) } }];
    }
    case 'closeBill': {
      const before = needPlan(cmd.id), cycle = currentCycle(s, now);
      if (before.kind !== 'bill') fail('plan', 'เลิกกันเงินได้เฉพาะรายจ่ายรายเดือน');
      return before.closedThrough === cycle ? [] : [{ store: 'plans', id: before.id, before, after: { ...before, closedThrough: cycle } }];
    }
    case 'setCardPlan': {
      if (!amountOk(cmd.amount) || cmd.amount > MAX_AMOUNT) fail('amount', 'ยอดไม่ถูกต้อง');
      if (!cardStart(s)) fail('card-start', 'ตั้งยอดบัตรก่อน');
      const before = s.settings, cycle = currentCycle(s, now);
      return before.cardPlan?.cycle === cycle && before.cardPlan.amount === cmd.amount ? [] : [{ store: 'settings', id: 'settings', before, after: { ...before, cardPlan: { cycle, amount: cmd.amount } } }];
    }
    case 'setCycleDay': return changeCycleDay(s, cmd.day, now);
    case 'setOpening': {
      if (!Number.isSafeInteger(cmd.bank) || !amountOk(cmd.card) || Math.abs(cmd.bank) > MAX_AMOUNT || cmd.card > MAX_AMOUNT) fail('amount', 'ยอดไม่ถูกต้อง');
      const before = s.settings;
      return before.openingBank === cmd.bank && before.openingCard === cmd.card ? [] : [{ store: 'settings', id: 'settings', before, after: { ...before, openingBank: cmd.bank, openingCard: cmd.card } }];
    }
  }
}

function changeCycleDay(s: State, day: number, now: Moment): Change[] {
  if (!Number.isInteger(day) || day < 1 || day > 31) fail('day', 'เลือกวันที่ 1–31');
  const before = s.settings, today = dayOf(now);
  if (before.rules.at(-1)!.day === day) return [];

  // ยังไม่เคยลงรายการ = กำลังตั้งค่าครั้งแรก ให้รอบแรกเป็นรอบของวันที่เลือกเลย
  if (s.entries.size === 0 && before.rules.length === 1 && currentCycle(s, now) === before.rules[0]!.from) {
    const from = lastStart(before.openedOn, day);
    if (nextStart(from, day) > today) {
      const changes: Change[] = [{ store: 'settings', id: 'settings', before, after: { ...before, rules: [{ from, day, after: null }] } }];
      for (const p of s.plans.values()) {
        changes.push({ store: 'plans', id: p.id, before: p, after: { ...p, versions: p.versions.map((v) => ({ ...v, from })), ...(p.closedThrough ? { closedThrough: from } : {}), ...(p.deletedFrom ? { deletedFrom: from } : {}) } });
      }
      return changes;
    }
  }
  const after = currentCycle(s, now);
  const rules = [...before.rules.filter((r) => r.from <= today), { from: nextStart(today, day), day, after }];
  return [{ store: 'settings', id: 'settings', before, after: { ...before, rules } }];
}

/** สลิปซ้ำ: เลขอ้างอิงตรงกัน = ซ้ำแน่ ไม่มีเลขให้เทียบแต่ยอดเท่ากันและเวลาห่างไม่เกิน 10 นาที = ให้ผู้ใช้ดู */
const exact = (ref?: string) => !!ref && !ref.startsWith('text:'); // text: = อ่านจากตัวหนังสือ อาจเพี้ยน ไม่ใช้ยืนยันว่าคนละใบ
export function findDuplicate(s: State, slip: { ref?: string; amount: Satang; at: Moment }): { sure: boolean; entry: Entry } | null {
  let near: Entry | null = null;
  for (const e of s.entries.values()) {
    if (e.kind === 'match' || e.kind === 'swipe') continue; // รูดบัตรไม่มีสลิป
    if (slip.ref && e.ref === slip.ref) return { sure: true, entry: e };
    if (!(exact(slip.ref) && exact(e.ref)) && e.amount === slip.amount && isDay(dayOf(slip.at)) && minutesBetween(e.at, slip.at) <= 10) near ??= e;
  }
  return near && { sure: false, entry: near };
}
