import { afterEach, describe, expect, it, vi } from 'vitest';
import { cycleStarts, lastStart, nextStart, thaiMoment } from '../src/engine/dates';
import { formatBaht, parseBaht, percentOf } from '../src/engine/money';
import { findDuplicate } from '../src/engine/commands';
import { cycleReport, summarize } from '../src/engine/summary';
import { Store } from '../src/data/store';
import { B, Bench, uid } from './helpers';

describe('ยอดเงินและวันที่', () => {
  it('แปลงยอดโดยไม่คลาดเคลื่อน', () => {
    expect([parseBaht('85'), parseBaht('0.1'), parseBaht('1,234.56'), parseBaht('9999999.99'), parseBaht('1.')]).toEqual([8500, 10, 123456, 999999999, 100]);
    for (const bad of ['', '.', '-5', '1.234', '1e3', 'abc', '1.2.3']) expect(parseBaht(bad)).toBeNull();
    expect([formatBaht(123450), formatBaht(8500), formatBaht(5), formatBaht(-20050)]).toEqual(['1,234.50', '85', '0.05', '−200.50']);
    expect([percentOf(B(47000), 1255), percentOf(1, 9999), percentOf(1e14, 10000)]).toEqual([B(5898.5), 0, 1e14]);
  });
  it('ใช้เวลาไทย ไม่ขึ้นกับเขตเวลาของเครื่อง', () => {
    expect(thaiMoment(Date.parse('2026-12-31T17:00:00Z'))).toBe('2027-01-01T00:00');
    expect(thaiMoment(Date.parse('2026-12-31T16:59:59Z'))).toBe('2026-12-31T23:59');
  });
  it('วันที่ 31 ใช้วันสุดท้ายของเดือนสั้น แล้วกลับไปวันที่ 31', () => {
    expect(cycleStarts([{ from: '2027-12-31', day: 31, after: null }], '2028-04-10')).toEqual(['2027-12-31', '2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30']);
    expect([lastStart('2027-03-01', 31), nextStart('2027-02-28', 30)]).toEqual(['2027-02-28', '2027-03-30']);
  });
});

describe('รอบและภาระ', () => {
  it('เปลี่ยนวันเริ่มรอบ: รอบนี้จบก่อนวันใหม่ครั้งถัดไป ไม่กันบิลซ้ำ', async () => {
    const b = await Bench.start('2026-12-20T08:00', 20);
    await b.bill('ห้อง', B(1000)); await b.add({ kind: 'income', amount: B(5000) });
    b.go('2027-01-05T08:00');
    await b.run({ do: 'setCycleDay', day: 25 });
    expect(b.sum.cycle).toMatchObject({ start: '2026-12-20', end: '2027-01-24' });
    b.go('2027-01-22T08:00'); // เลยวันที่ 20 ตามกฎเก่าแล้ว ยังเป็นรอบเดิม
    expect([b.sum.cycle.start, b.sum.billsHeld]).toEqual(['2026-12-20', B(1000)]);
    await b.run({ do: 'setCycleDay', day: 20 }); // เปลี่ยนกลับ ต้องไม่เกิดรอบย้อนหลัง
    expect(b.sum.cycle).toMatchObject({ start: '2026-12-20', end: '2027-02-19' });
    b.go('2027-02-20T08:00');
    expect([b.sum.cycle.start, b.sum.billsHeld]).toEqual(['2027-02-20', B(2000)]);
  });
  it('บิลค้างยกไปรอบหน้าครั้งเดียว จ่ายตัดของเก่าก่อน ปิดบิลปลดเงินกันทั้งหมด', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    const plan = await b.bill('ไฟ', B(1200));
    await b.add({ kind: 'bill', plan, amount: B(500) });
    expect(b.sum.billsHeld).toBe(B(700));
    b.go('2027-02-03T08:00');
    expect(b.sum.bills[0]).toMatchObject({ held: B(1900), carried: B(700) });
    await b.add({ kind: 'bill', plan, amount: B(1000) });
    expect(b.sum.bills[0]).toMatchObject({ held: B(900), carried: 0 });
    const r = await b.run({ do: 'closeBill', id: plan });
    expect([b.sum.billsHeld, b.sum.bills[0]!.closed]).toEqual([0, true]);
    await b.store.undo(r!);
    expect(b.sum.billsHeld).toBe(B(900));
    await b.run({ do: 'closeBill', id: plan });
    b.go('2027-03-01T08:00');
    expect([b.sum.billsHeld, b.sum.bills[0]!.closed]).toEqual([B(1200), false]);
    await b.add({ kind: 'bill', plan, amount: B(1000) });
    expect(b.sum.billsHeld).toBe(B(200)); // ไม่ไหลไปตัดบิลที่ปิดแล้ว
  });
  it('จ่ายบิลเกินแผน เงินกันไม่ติดลบ และรอบหน้ายังกันเต็ม', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    const plan = await b.bill('ไฟ', B(1000));
    await b.add({ kind: 'bill', plan, amount: B(1300) });
    expect([b.sum.billsHeld, b.sum.spent, b.sum.bank]).toEqual([0, B(1300), B(-1300)]);
    b.go('2027-02-01T08:00');
    expect(b.sum.billsHeld).toBe(B(1000));
  });
  it('เปอร์เซ็นต์รอรายได้ และแก้แผนไม่เปลี่ยนรอบเก่า', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    const plan = await b.bill('ภาษี', 1000, true);
    expect(b.sum.bills[0]).toMatchObject({ waiting: true, held: 0 });
    await b.add({ kind: 'income', amount: B(20000) });
    expect(b.sum.bills[0]).toMatchObject({ waiting: false, held: B(2000) });
    b.go('2027-02-10T08:00');
    await b.run({ do: 'editPlan', id: plan, name: 'ภาษี', pct: false, value: B(300) });
    expect(b.sum.bills[0]).toMatchObject({ held: B(2300), carried: B(2000), amount: B(300) });
  });
  it('เงินขาดแสดงยอดขาดจริงและแนะนำ 0 วันสุดท้ายหารด้วย 1', async () => {
    const b = await Bench.start('2027-01-31T08:00');
    await b.bill('ห้อง', B(9500));
    expect([b.sum.shortfall, b.sum.budgetToday, b.sum.cycle.daysLeft]).toEqual([B(9500), 0, 1]);
    await b.add({ kind: 'income', amount: B(9600) });
    expect([b.sum.shortfall, b.sum.budgetToday]).toEqual([0, B(100)]);
  });
  it('แก้รายการข้ามรอบ ยอดทั้งสองรอบเปลี่ยนตาม', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    const id = uid();
    await b.add({ kind: 'income', amount: B(1000), id, at: '2027-01-10T08:00' });
    await b.goal('ออม', 5000, true);
    b.go('2027-02-02T08:00');
    expect([b.sum.income, b.sum.goal]).toEqual([0, 0]);
    await b.run({ do: 'editEntry', entry: { id, kind: 'income', cat: 'work', amount: B(1000), at: '2027-02-01T09:00' } });
    expect([b.sum.income, b.sum.goal, cycleReport(b.store.state, '2027-01-01', '2027-01-31').income]).toEqual([B(1000), B(500), 0]);
  });
});

describe('กติกาที่ต้องปฏิเสธ', () => {
  it('ยอดศูนย์ ติดลบ เศษสตางค์ ล่วงหน้า ก่อนเริ่มใช้ หมวดผิด', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    const before = b.store.state;
    for (const [patch, code] of [[{ amount: 0 }, 'amount'], [{ amount: -5 }, 'amount'], [{ amount: 1.5 }, 'amount'], [{ amount: NaN }, 'amount'], [{ amount: 1e9 }, 'amount'],
      [{ at: '2027-01-10T08:01' }, 'future'], [{ at: '2027-01-09T23:59' }, 'before-open'], [{ at: '2027-02-30T08:00' }, 'time'], [{ cat: 'work' }, 'category'], [{ cat: 'ไม่มี' }, 'category']] as const)
      await expect(b.add({ kind: 'expense', amount: 100, ...patch } as never), JSON.stringify(patch)).rejects.toMatchObject({ code });
    expect(b.store.state).toBe(before);
  });
  it('ลบรายการรูดบัตรที่ชำระไปแล้วไม่ได้ และบอกว่าต้องแก้รายการไหน', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    const id = uid();
    await b.add({ kind: 'expense', via: 'card', amount: B(3000), id });
    const pay = await b.add({ kind: 'cardpay', amount: B(2000) });
    await expect(b.run({ do: 'removeEntry', id })).rejects.toThrow('แก้รายการชำระบัตร 2,000 วันที่ 10/1 ก่อน');
    await b.store.undo(pay!);
    await b.run({ do: 'removeEntry', id });
    expect(b.sum.cardDebt).toBe(0);
  });
  it('หมวด: ชื่อซ้ำไม่ได้ เลิกใช้แล้วประวัติยังอยู่ เลิกทำการสร้างหมวดที่ใช้แล้วไม่ได้', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    await expect(b.run({ do: 'addCategory', id: 'x', kind: 'pay', name: ' อาหาร ' })).rejects.toMatchObject({ code: 'name-taken' });
    const made = await b.run({ do: 'addCategory', id: 'gym', kind: 'pay', name: 'ยิม' });
    await b.add({ kind: 'expense', cat: 'gym', amount: B(900) });
    await expect(b.store.undo(made!)).rejects.toMatchObject({ code: 'missing-category' });
    await b.run({ do: 'setCategoryOff', id: 'gym', off: true });
    await expect(b.add({ kind: 'expense', cat: 'gym', amount: B(1) })).rejects.toMatchObject({ code: 'category-off' });
    expect(b.sum.byCategory).toMatchObject([{ name: 'ยิม', amount: B(900) }]);
  });
  it('ปรับให้ตรง: นับต่อจากยอดจริง ลงรายการเก่าที่ลืมแล้วยอดไม่ถูกหักซ้ำ', async () => {
    const b = await Bench.start('2027-01-05T09:00'); await b.run({ do: 'setOpening', bank: B(10000), card: 0 });
    await b.add({ kind: 'expense', amount: B(3000), via: 'card' });
    b.go('2027-01-05T12:00'); const receipt = (await b.add({ kind: 'match', of: 'card', amount: B(3250) }))!;
    expect([b.sum.cardDebt, b.sum.bank, b.sum.spent, b.sum.available]).toEqual([B(3250), B(10000), B(3000), B(6750)]);
    await b.add({ kind: 'expense', amount: B(250), via: 'card', at: '2027-01-05T10:00' }); // ที่ลืมไว้ รวมอยู่ในยอดจริงแล้ว
    expect([b.sum.cardDebt, b.sum.spent]).toEqual([B(3250), B(3250)]);
    await b.add({ kind: 'expense', amount: B(50), via: 'card' }); // นาทีเดียวกันแต่ลงทีหลัง = ใหม่กว่า
    expect(b.sum.cardDebt).toBe(B(3300));
    await b.add({ kind: 'cardpay', amount: B(3300) }); expect([b.sum.cardDebt, b.sum.bank]).toEqual([0, B(6700)]);
    await expect(b.store.undo(receipt)).resolves.toBeUndefined(); expect(b.sum.cardDebt).toBe(0);
    await b.add({ kind: 'match', of: 'bank', amount: 0 }); expect([b.sum.bank, b.sum.cardDebt]).toEqual([0, 0]);
    await expect(b.add({ kind: 'match', of: 'bank', amount: -1 })).rejects.toThrow();
    await b.reopen(); expect(b.sum.bank).toBe(0);
  });
  it('สลิปรอหักทันที ยกเว้นที่เก่ากว่ายอดจริงที่บอกไว้ เลือกหมวดแล้วยอดเท่าเดิม', async () => {
    const b = await Bench.start('2027-01-05T09:00'); await b.run({ do: 'setOpening', bank: B(27000), card: 0 });
    const slip = { at: '2027-01-05T08:30', amount: B(270) }, now = () => summarize(b.store.state, b.store.now, [slip]);
    const before = now(); expect([before.bank, before.spentToday, before.leftToday]).toEqual([B(26730), B(270), B(730)]);
    await b.add({ kind: 'expense', ...slip }); const after = b.sum; expect([after.bank, after.spentToday, after.leftToday]).toEqual([B(26730), B(270), B(730)]);
    await b.add({ kind: 'match', of: 'bank', amount: B(26000) }); expect(now().bank).toBe(B(26000));
  });
  it('หาสลิปซ้ำ', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    await b.add({ kind: 'expense', amount: B(60) });
    await b.add({ kind: 'expense', amount: B(285), ref: 'R1' });
    const find = (x: object) => findDuplicate(b.store.state, { amount: B(60), at: '2027-01-10T08:05', ...x })?.sure;
    expect([find({}), find({ ref: 'R9' }), find({ at: '2027-01-10T08:30' }), find({ amount: B(61) }), find({ ref: 'R1' }), find({ ref: 'R2', amount: B(285) })]).toEqual([false, false, undefined, undefined, true, undefined]);
  });
});

describe('ฐานข้อมูลลงครบหรือไม่ลงเลย', () => {
  afterEach(() => vi.restoreAllMocks());
  it('แตะซ้ำพร้อมกันได้รายการเดียว', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    const id = uid();
    await Promise.all([1, 2, 3].map(() => b.add({ kind: 'expense', amount: B(85), id })));
    expect(b.sum.spentToday).toBe(B(85));
  });
  it('ล้มตรงจุดไหนก็ได้ระหว่างเขียน ยอดในหน้าจอและในเครื่องไม่เปลี่ยน แล้วทำต่อได้', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    await b.add({ kind: 'expense', amount: B(100) });
    const put = IDBObjectStore.prototype.put;
    for (const nth of [1, 2]) { // 1 = ตัวรายการ, 2 = เลขรุ่น
      const before = b.sum; let i = 0;
      const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...a) {
        if (++i === nth) throw new DOMException('เต็ม', 'QuotaExceededError');
        return put.apply(this, a as never);
      });
      await expect(b.add({ kind: 'expense', amount: B(50) })).rejects.toThrow('เต็ม');
      spy.mockRestore();
      expect(b.sum).toEqual(before);
      await b.reopen();
      expect(b.sum).toEqual(before);
    }
    await b.add({ kind: 'expense', amount: B(50) });
    expect(b.sum.spentToday).toBe(B(150));
  });
  it('ถูกตัดตอนกำลังยืนยันลงเครื่อง ยอดไม่เปลี่ยน', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    const before = b.sum, put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...a) {
      const r = put.apply(this, a as never);
      if (this.name === 'meta') r.addEventListener('success', () => this.transaction.abort());
      return r;
    });
    await expect(b.add({ kind: 'expense', amount: B(50) })).rejects.toThrow();
    vi.restoreAllMocks();
    expect(b.sum).toEqual(before);
    await b.reopen();
    expect(b.sum).toEqual(before);
  });
  it('เปิดสองหน้าต่าง ไม่เขียนทับกัน', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    const other = await Store.open(b.name, () => b.time);
    await other.run({ do: 'addEntry', entry: { id: uid(), kind: 'expense', cat: 'food', via: 'bank', amount: B(10), at: other.now } });
    let told = 0; b.store.subscribe(() => told++);
    await b.add({ kind: 'expense', amount: B(5) });
    expect([b.sum.spentToday, told]).toEqual([B(15), 1]);
    other.close();
  });
  it('เลิกทำไม่ได้ถ้ารายการถูกแก้ต่อไปแล้ว', async () => {
    const b = await Bench.start('2027-01-10T08:00');
    const id = uid();
    const r = await b.add({ kind: 'expense', amount: B(10), id });
    await b.run({ do: 'editEntry', entry: { id, kind: 'expense', cat: 'food', via: 'bank', amount: B(20), at: b.store.now } });
    await expect(b.store.undo(r!)).rejects.toMatchObject({ code: 'undo-stale' });
    expect(b.sum.spentToday).toBe(B(20));
  });
});

describe('บัตรที่มีหนี้เดิม', () => {
  const card = (b: Bench) => { const c = b.sum.card; return [c.old, c.fresh, c.due, c.held].map((v) => v / 100); };
  it('ตั้งยอด บอกยอดที่จะจ่าย อัปเดต แล้วจ่าย กันเงินเฉพาะส่วนที่ต้องใช้', async () => {
    const b = await Bench.start('2027-01-05T09:00'); await b.run({ do: 'setOpening', bank: B(20000), card: B(3000) });
    expect([b.sum.card.ready, b.sum.available]).toEqual([false, B(17000)]); // ยังไม่ตั้งยอด คิดแบบเดิม
    await expect(b.run({ do: 'setCardPlan', amount: B(5000) })).rejects.toMatchObject({ code: 'card-start' });
    await b.add({ kind: 'match', of: 'card', start: true, amount: B(45000) });
    expect([...card(b), b.sum.card.plan, b.sum.available]).toEqual([45000, 0, 0, 0, null, B(20000)]);
    await b.run({ do: 'setCardPlan', amount: B(5000) }); expect([...card(b), b.sum.available]).toEqual([45000, 0, 5000, 5000, B(15000)]);
    b.go('2027-01-12T09:00'); await b.add({ kind: 'match', of: 'card', amount: B(45740) });
    expect([...card(b), b.sum.available]).toEqual([45000, 740, 5000, 5740, B(14260)]);
    b.go('2027-01-20T09:00'); const r = (await b.add({ kind: 'cardpay', amount: B(5000) }))!;
    expect([...card(b), b.sum.available, b.sum.bank]).toEqual([40000, 740, 0, 740, B(14260), B(15000)]); // จ่ายตามที่กันไว้ ยอดใช้ได้ไม่เปลี่ยน
    await b.add({ kind: 'cardpay', amount: B(1000) }); expect([...card(b), b.sum.available]).toEqual([39740, 0, 0, 0, B(14000)]);
    b.go('2027-02-01T09:00'); expect([...card(b), b.sum.card.plan, b.sum.card.paid]).toEqual([39740, 0, 0, 0, null, 0]); // รอบใหม่ถามใหม่
    await expect(b.store.undo(r)).resolves.toBeUndefined(); expect(b.sum.cardDebt).toBe(B(44740));
  });
  it('รูดที่ยังไม่จ่ายกลายเป็นหนี้เดิมเมื่อขึ้นรอบใหม่', async () => {
    const b = await Bench.start('2027-01-05T09:00'); await b.add({ kind: 'match', of: 'card', start: true, amount: 0 });
    b.go('2027-01-28T09:00'); await b.add({ kind: 'match', of: 'card', amount: B(900) }); expect(card(b)).toEqual([0, 900, 0, 900]);
    b.go('2027-02-02T09:00'); expect(card(b)).toEqual([900, 0, 0, 0]);
  });
  it('อัปเดตยอดหลังโอนแล้วค่อยลงสลิป ไม่หักซ้ำ และตั้งใจจ่ายเกินหนี้ไม่กันเกิน', async () => {
    const b = await Bench.start('2027-01-05T09:00'); await b.run({ do: 'setOpening', bank: B(20000), card: 0 });
    await b.add({ kind: 'match', of: 'card', start: true, amount: B(8000) }); await b.run({ do: 'setCardPlan', amount: B(5000) });
    b.go('2027-01-10T12:00'); await b.add({ kind: 'match', of: 'card', amount: B(3000) });
    await b.add({ kind: 'cardpay', amount: B(5000), at: '2027-01-10T11:00' });
    expect([...card(b), b.sum.cardDebt, b.sum.available]).toEqual([3000, 0, 0, 0, B(3000), B(15000)]);
    await b.run({ do: 'setCardPlan', amount: B(50000) }); expect(card(b)).toEqual([3000, 0, 3000, 3000]);
  });
  it('แก้ยอดที่ตั้งไว้ในประวัติยังเป็นการตั้งยอด และเปิดใหม่ข้อมูลครบ', async () => {
    const b = await Bench.start('2027-01-05T09:00'); await b.add({ kind: 'match', of: 'card', start: true, amount: B(4500), id: 'm' });
    await b.run({ do: 'editEntry', entry: { id: 'm', kind: 'match', of: 'card', start: true, at: b.store.now, amount: B(45000) } }); await b.run({ do: 'setCardPlan', amount: 0 });
    await b.reopen(); expect([...card(b), b.sum.card.plan]).toEqual([45000, 0, 0, 0, 0]);
  });
});
