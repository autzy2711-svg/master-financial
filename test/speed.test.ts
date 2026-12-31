import { expect, it } from 'vitest';
import { applyChanges, type Change } from '../src/engine/commands';
import { summarize } from '../src/engine/summary';
import { B, Bench, uid } from './helpers';

it('มี 20,000 รายการ (ราว 5 ปี) บันทึกหนึ่งครั้งพร้อมคิดยอดใหม่ยังเร็ว', async () => {
  const b = await Bench.start('2027-01-01T08:00');
  for (let i = 0; i < 8; i++) await b.bill('บิล' + i, B(500));
  b.go('2032-01-01T08:00');
  const many: Change[] = Array.from({ length: 20_000 }, (_, i) => ({ store: 'entries', id: 'x' + i, after: { id: 'x' + i, kind: 'expense', cat: 'food', via: 'bank', amount: 100, seq: i, at: `${2027 + (i % 5)}-0${1 + (i % 9)}-1${i % 9}T08:00` } }));
  const big = applyChanges(b.store.state, many);
  const t = performance.now();
  for (let i = 0; i < 10; i++) summarize(applyChanges(big, [{ store: 'entries', id: uid(), after: many[0]!.after } as Change]), b.store.now);
  const ms = (performance.now() - t) / 10;
  console.log('ต่อครั้ง', ms.toFixed(1), 'ms');
  expect(ms).toBeLessThan(200);
}, 60_000);
