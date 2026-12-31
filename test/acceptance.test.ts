import { describe, expect, it } from 'vitest';
import { B, Bench } from './helpers';

// กรณีตรวจรับข้อ 1–6 จากข้อกำหนด ผ่านฐานข้อมูลจริงของแอป (จำลองในเครื่อง) ไม่ใช่เรียกสูตรตรง ๆ
async function base() {
  const b = await Bench.start('2026-12-20T08:00', 20); // รอบ 20 ธ.ค. – 19 ม.ค.
  await b.add({ kind: 'income', amount: B(50000) });
  await b.bill('บิล', B(15000));
  await b.goal('ออม', B(10000));
  await b.add({ kind: 'expense', amount: B(5000) });
  b.go('2026-12-31T09:00'); // เหลือ 20 วันรวมวันนี้
  return b;
}

describe('กรณีตรวจรับ', () => {
  it('ข้อ 1: หลังภาระ 30,000 ตามแผน 20,000 วันนี้ 1,000', async () => {
    const { sum } = await base();
    expect(sum.cycle).toMatchObject({ start: '2026-12-20', end: '2027-01-19', daysLeft: 20 });
    expect([sum.afterHeld, sum.available, sum.budgetToday, sum.leftToday]).toEqual([B(30000), B(20000), B(1000), B(1000)]);
  });

  it('ข้อ 2: ใช้ 200 เหลือ 800 พรุ่งนี้ 1,042.10 / ใช้ 1,200 เกิน 200 พรุ่งนี้ 989.47', async () => {
    const a = await base();
    await a.add({ kind: 'expense', amount: B(200) });
    expect([a.sum.budgetToday, a.sum.leftToday, a.sum.overToday]).toEqual([B(1000), B(800), 0]);
    a.go('2027-01-01T00:00');
    expect([a.sum.available, a.sum.cycle.daysLeft, a.sum.budgetToday]).toEqual([B(19800), 19, B(1042.1)]);

    const b = await base();
    await b.add({ kind: 'expense', amount: B(1200) });
    expect([b.sum.budgetToday, b.sum.leftToday, b.sum.overToday]).toEqual([B(1000), 0, B(200)]);
    b.go('2027-01-01T00:00');
    expect(b.sum.budgetToday).toBe(B(989.47));
  });

  it('ข้อ 3: รูด 3,000 ชำระ 1,000 แล้ว 2,000 หลังภาระ 7,000 ทุกขั้น', async () => {
    const b = await Bench.start('2026-12-31T09:00');
    await b.run({ do: 'setOpening', bank: B(10000), card: 0 });
    await b.add({ kind: 'expense', via: 'card', amount: B(3000) });
    expect([b.sum.bank, b.sum.cardDebt, b.sum.afterHeld]).toEqual([B(10000), B(3000), B(7000)]);
    await b.add({ kind: 'cardpay', amount: B(1000) });
    expect([b.sum.bank, b.sum.cardDebt, b.sum.afterHeld]).toEqual([B(9000), B(2000), B(7000)]);
    await b.add({ kind: 'cardpay', amount: B(2000) });
    expect([b.sum.bank, b.sum.cardDebt, b.sum.afterHeld, b.sum.spent]).toEqual([B(7000), 0, B(7000), B(3000)]);
    await expect(b.add({ kind: 'cardpay', amount: 1 })).rejects.toMatchObject({ code: 'card-negative' });
  });

  it('ข้อ 4: จ่ายบิลด้วยบัตรแล้วชำระเต็ม เหลือ 8,000 ทุกขั้น รายจ่ายรวม 2,000', async () => {
    const b = await Bench.start('2026-12-31T09:00');
    await b.run({ do: 'setOpening', bank: B(10000), card: 0 });
    const plan = await b.bill('บิล', B(2000));
    expect([b.sum.afterHeld, b.sum.spent]).toEqual([B(8000), 0]);
    await b.add({ kind: 'bill', plan, via: 'card', amount: B(2000) });
    expect([b.sum.billsHeld, b.sum.cardDebt, b.sum.afterHeld, b.sum.spent]).toEqual([0, B(2000), B(8000), B(2000)]);
    await b.add({ kind: 'cardpay', amount: B(2000) });
    expect([b.sum.bank, b.sum.cardDebt, b.sum.afterHeld, b.sum.spent]).toEqual([B(8000), 0, B(8000), B(2000)]);
  });

  it('ข้อ 5: โอนออม 2,000 บัญชี 18,000 เป้าขาด 3,000 ตามแผนยัง 15,000', async () => {
    const b = await Bench.start('2026-12-31T09:00');
    await b.run({ do: 'setOpening', bank: B(20000), card: 0 });
    await b.goal('ออม', B(5000));
    expect(b.sum.available).toBe(B(15000));
    await b.add({ kind: 'save', amount: B(2000) });
    expect([b.sum.bank, b.sum.missing, b.sum.available, b.sum.spent]).toEqual([B(18000), B(3000), B(15000), 0]);
  });

  it('ข้อ 6 (ส่วนข้อมูล): สลิปเดียวกันสองครั้งได้รายการเดียว เลิกทำคืนครบ เปิดใหม่ยอดตรง', async () => {
    const b = await base();
    const before = b.sum;
    const receipt = await b.add({ kind: 'expense', amount: B(240), ref: 'SLIP-1' });
    await expect(b.add({ kind: 'expense', amount: B(240), ref: 'SLIP-1' })).rejects.toMatchObject({ code: 'duplicate-ref' });
    expect(b.sum.leftToday).toBe(B(760));
    await b.reopen();
    expect(b.sum.leftToday).toBe(B(760));
    await b.store.undo(receipt!);
    expect(b.sum).toEqual(before);
    await b.reopen();
    expect(b.sum).toEqual(before);
  });
});
