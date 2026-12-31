import 'fake-indexeddb/auto';
import { Store } from '../src/data/store';
import { summarize } from '../src/engine/summary';
import type { Command } from '../src/engine/commands';
import type { EntryInput } from '../src/engine/types';

export const B = (baht: number) => Math.round(baht * 100);
export const at = (m: string) => Date.parse(m + ':00+07:00');
let n = 0;
export const uid = () => 'id' + ++n;

export class Bench {
  time: number;
  private constructor(readonly name: string, time: string) { this.time = at(time); }
  store!: Store;
  static async start(time: string, day = 1) {
    const b = new Bench('db' + uid(), time);
    b.store = await Store.open(b.name, () => b.time);
    if (day !== 1) await b.run({ do: 'setCycleDay', day });
    await b.run({ do: 'addCategory', id: 'food', kind: 'pay', name: 'อาหาร' });
    await b.run({ do: 'addCategory', id: 'work', kind: 'in', name: 'ค่าสอน' });
    return b;
  }
  go(time: string) { this.time = at(time); }
  run(c: Command) { return this.store.run(c); }
  get sum() { return summarize(this.store.state, this.store.now); }
  add(e: Partial<EntryInput> & { kind: EntryInput['kind']; amount: number }) {
    const base = { id: uid(), at: this.store.now, ...e };
    return this.run({ do: 'addEntry', entry: (e.kind === 'income' ? { cat: 'work', ...base } : e.kind === 'expense' ? { cat: 'food', via: 'bank', ...base } : e.kind === 'bill' ? { via: 'bank', ...base } : base) as EntryInput });
  }
  bill(name: string, value: number, pct = false) { const id = uid(); return this.run({ do: 'addPlan', id, kind: 'bill', name, value, pct }).then(() => id); }
  goal(name: string, value: number, pct = false) { const id = uid(); return this.run({ do: 'addPlan', id, kind: 'goal', name, value, pct }).then(() => id); }
  async reopen() { this.store.close(); this.store = await Store.open(this.name, () => this.time); }
}
