import { addDays, cycleOf, cycleStarts, dayOf, daysBetween, type Day, type Moment } from './dates';
import { percentOf, type Satang } from './money';
import type { Entry, Plan, State, Via } from './types';

export interface PlanLine { id: string; name: string; pct: boolean; value: number; /** ยอดตามแผนของรอบนี้ */ amount: Satang; /** รายการ % ที่ยังไม่มีรายได้ให้คิด */ waiting: boolean }
export interface BillLine extends PlanLine { /** ยังกันอยู่ รวมที่ค้างจากรอบก่อน */ held: Satang; carried: Satang; closed: boolean }
export interface CategoryTotal { key: string; name: string; kind: 'cat' | 'bill'; amount: Satang; count: number }

export interface Summary {
  today: Day; cycle: { start: Day; end: Day; daysLeft: number; length: number };
  bank: Satang; billsHeld: Satang; cardDebt: Satang; afterHeld: Satang;
  goal: Satang; saved: Satang; missing: Satang;
  /** ใช้ได้ตามแผน อาจติดลบ */ available: Satang; shortfall: Satang;
  budgetToday: Satang; spentToday: Satang; leftToday: Satang; overToday: Satang;
  income: Satang; spent: Satang; byCategory: CategoryTotal[];
  bills: BillLine[]; goals: PlanLine[];
}

export const isSpending = (e: Entry): boolean => e.kind === 'expense' || e.kind === 'bill';
export const byTime = (a: Entry, b: Entry): number => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.seq - b.seq);

/** ครั้งล่าสุดที่ผู้ใช้บอกยอดจริงของบัญชีหรือบัตร */
export function lastMatch(s: State, of: Via): Entry | undefined {
  let last: Entry | undefined;
  for (const e of s.entries.values()) if (e.kind === 'match' && e.of === of && (!last || byTime(last, e) < 0)) last = e;
  return last;
}

function balance(s: State, of: Via, opening: Satang, move: (e: Entry) => Satang): Satang {
  const last = lastMatch(s, of);
  let v = last ? last.amount : opening;
  for (const e of s.entries.values()) if (!last || byTime(e, last) > 0) v += move(e);
  return v;
}

export const bankOf = (s: State): Satang => balance(s, 'bank', s.settings.openingBank, (e) =>
  e.kind === 'income' ? e.amount : e.kind === 'cardpay' || e.kind === 'save' || ('via' in e && e.via === 'bank') ? -e.amount : 0);

export const cardDebtOf = (s: State): Satang => balance(s, 'card', s.settings.openingCard, (e) =>
  e.kind === 'cardpay' ? -e.amount : 'via' in e && e.via === 'card' ? e.amount : 0);

const versionAt = (p: Plan, cycle: Day) => p.versions.findLast((v) => v.from <= cycle);
const alive = (p: Plan, cycle: Day) => (!p.deletedFrom || cycle < p.deletedFrom) && !!versionAt(p, cycle);

function planned(p: Plan, cycle: Day, income: Satang): Satang {
  const v = versionAt(p, cycle);
  return !v ? 0 : v.pct ? percentOf(income, v.value) : v.value;
}

/**
 * เงินที่ยังกันอยู่ของรายจ่ายรายเดือนหนึ่งรายการ คำนวณจากการจ่ายจริงทุกครั้ง
 * การจ่ายตัดรอบที่ค้างเก่าสุดก่อน และไม่ตัดล่วงหน้าไปรอบที่ยังไม่ถึง ส่วนที่จ่ายเกินแผนไม่ทำให้เงินกันติดลบ
 */
function heldOf(p: Plan, starts: readonly Day[], current: Day, incomeOf: (c: Day) => Satang, payments: readonly Entry[]) {
  if (p.deletedFrom) return { held: 0, carried: 0 };
  const closed = p.closedThrough ?? '';
  const open = starts.filter((c) => c <= current && c > closed && alive(p, c)).map((c) => ({ c, rest: planned(p, c, incomeOf(c)) }));
  for (const e of payments) {
    const c = cycleOf(starts, dayOf(e.at));
    let left = e.amount;
    for (const o of open) {
      if (o.c > c || left === 0) break;
      const cut = Math.min(o.rest, left);
      o.rest -= cut; left -= cut;
    }
  }
  const held = open.reduce((a, o) => a + o.rest, 0);
  const now = open.at(-1);
  return { held, carried: held - (now?.c === current ? now.rest : 0) };
}

/**
 * ทุกยอดในแอปมาจากฟังก์ชันนี้ที่เดียว ไม่มีการเก็บยอดสะสมไว้ที่อื่น
 * waiting = สลิปที่ยังไม่เลือกหมวด เงินออกไปแล้วจึงหักเลย เว้นแต่เก่ากว่ายอดจริงที่ผู้ใช้บอกไว้
 */
export function summarize(s: State, now: Moment, waiting: readonly { at: Moment; amount: Satang }[] = []): Summary {
  const first = s.settings.rules[0]!.from;
  const today = dayOf(now) < first ? first : dayOf(now);
  const starts = cycleStarts(s.settings.rules, today);
  const start = cycleOf(starts, today), end = addDays(starts.at(-1)!, -1);

  const income = new Map<Day, Satang>(), pays = new Map<string, Entry[]>();
  let saved = 0, spentToday = 0;
  for (const e of s.entries.values()) {
    const d = dayOf(e.at);
    if (e.kind === 'income') { const c = cycleOf(starts, d); income.set(c, (income.get(c) ?? 0) + e.amount); }
    else if (e.kind === 'bill') { const l = pays.get(e.plan); if (l) l.push(e); else pays.set(e.plan, [e]); }
    else if (e.kind === 'save' && d >= start) saved += e.amount;
    else if (e.kind === 'expense' && d === today) spentToday += e.amount;
  }
  const incomeOf = (c: Day) => income.get(c) ?? 0;

  const bills: BillLine[] = [], goals: PlanLine[] = [];
  for (const p of [...s.plans.values()].sort((a, b) => a.seq - b.seq)) {
    if (p.deletedFrom || !alive(p, start)) continue;
    const v = versionAt(p, start)!;
    const line: PlanLine = { id: p.id, name: p.name, pct: v.pct, value: v.value, amount: planned(p, start, incomeOf(start)), waiting: v.pct && incomeOf(start) === 0 };
    if (p.kind === 'goal') goals.push(line);
    else bills.push({ ...line, ...heldOf(p, starts, start, incomeOf, (pays.get(p.id) ?? []).sort(byTime)), closed: p.closedThrough === start });
  }

  let bank = bankOf(s);
  const cardDebt = cardDebtOf(s), known = waiting.length ? lastMatch(s, 'bank')?.at ?? '' : '';
  for (const w of waiting) {
    if (w.at > known) bank -= w.amount;
    if (dayOf(w.at) === today) spentToday += w.amount;
  }
  const billsHeld = bills.reduce((a, b) => a + b.held, 0), goal = goals.reduce((a, g) => a + g.amount, 0);
  const afterHeld = bank - billsHeld - cardDebt, missing = Math.max(0, goal - saved), available = afterHeld - missing;
  const daysLeft = daysBetween(today, end) + 1;
  const budgetToday = Math.max(0, Math.floor((available + spentToday) / daysLeft));
  const left = budgetToday - spentToday;
  const report = cycleReport(s, start, end);
  return {
    today, cycle: { start, end, daysLeft, length: daysBetween(start, end) + 1 },
    bank, billsHeld, cardDebt, afterHeld, goal, saved, missing, available, shortfall: Math.max(0, -available),
    budgetToday, spentToday, leftToday: Math.max(0, left), overToday: Math.max(0, -left),
    income: report.income, spent: report.spent, byCategory: report.byCategory, bills, goals,
  };
}

export interface CycleReport { income: Satang; spent: Satang; saved: Satang; entries: Entry[]; byCategory: CategoryTotal[] }

/** รายการและยอดแยกหมวดของช่วงวันหนึ่ง ใหม่สุดก่อน */
export function cycleReport(s: State, start: Day, end: Day): CycleReport {
  const entries = [...s.entries.values()].filter((e) => dayOf(e.at) >= start && dayOf(e.at) <= end).sort((a, b) => byTime(b, a));
  const groups = new Map<string, CategoryTotal>();
  let income = 0, spent = 0, saved = 0;
  for (const e of entries) {
    if (e.kind === 'income') income += e.amount;
    else if (e.kind === 'save') saved += e.amount;
    else if (e.kind === 'expense' || e.kind === 'bill') {
      spent += e.amount;
      const key = e.kind === 'bill' ? 'bill:' + e.plan : 'cat:' + e.cat;
      const g = groups.get(key) ?? { key, kind: e.kind === 'bill' ? 'bill' : 'cat', name: (e.kind === 'bill' ? s.plans.get(e.plan) : s.cats.get(e.cat))!.name, amount: 0, count: 0 };
      g.amount += e.amount; g.count++;
      groups.set(key, g);
    }
  }
  return { income, spent, saved, entries, byCategory: [...groups.values()].sort((a, b) => b.amount - a.amount || (a.key < b.key ? -1 : 1)) };
}
