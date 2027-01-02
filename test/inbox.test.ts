import { describe, expect, it } from 'vitest';
import { Inbox, parseLink, type Waiting } from '../src/data/inbox';
import { takeSwipes } from '../src/data/swipes';
import { findDuplicate } from '../src/engine/commands';
import { B, Bench } from './helpers';

const NOW = '2027-01-02T09:00', LINK = 'https://box.example.workers.dev/#abcdefgh12345678';
const slip = (id: string, amount = 24000, at = '2027-01-02T08:30'): Waiting => ({ id, amount, at });
function setup(items: Waiting[]) {
  const disk = new Map<string, string>(), calls: string[] = [];
  const box = { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v) };
  const srv = { items, offline: false, failDone: false };
  const call = (async (url: string, o: RequestInit) => {
    calls.push(url.slice(url.lastIndexOf('/')));
    if (srv.offline || (srv.failDone && url.endsWith('/done'))) throw new TypeError('offline');
    if (url.endsWith('/done')) { const { ids } = JSON.parse(String(o.body)) as { ids: string[] }; srv.items = srv.items.filter((x) => !ids.includes(x.id)); }
    return new Response(JSON.stringify({ items: srv.items }));
  }) as unknown as typeof fetch;
  const open = () => new Inbox(box, () => NOW, call);
  return { srv, calls, open, box };
}

describe('ตู้รับสลิป', () => {
  it('รหัสเชื่อมต่อรับเฉพาะ https', () => {
    expect(parseLink(` ${LINK} `)).toEqual({ url: 'https://box.example.workers.dev', key: 'abcdefgh12345678' });
    for (const bad of ['', 'http://box.example.dev/#abcdefgh12', 'https://box.example.dev/', 'https://a.dev/in/abc#', 'javascript:alert(1)#abcdefgh']) expect(parseLink(bad), bad).toBeNull();
  });
  it('ยังไม่เชื่อม ไม่ติดต่อใคร', async () => {
    const t = setup([slip('a')]), b = t.open();
    expect([await b.sync(), t.calls]).toEqual([false, []]);
  });
  it('รับแล้วเก็บในเครื่อง ตู้ถูกล้าง เปิดแอปใหม่ยังอยู่', async () => {
    const t = setup([slip('b', 8500, '2027-01-02T08:40'), slip('a')]), b = t.open();
    expect(await b.connect(LINK)).toBeNull();
    expect(b.items.map((x) => x.id)).toEqual(['a', 'b']);
    expect([t.srv.items, t.open().items.length, t.open().checked]).toEqual([[], 2, NOW]);
  });
  it('แจ้งตู้ไม่สำเร็จ รอบหน้าไม่รับซ้ำ แม้เลือกหมวดไปแล้ว', async () => {
    const t = setup([slip('a')]), b = t.open();
    t.srv.failDone = true; await b.connect(LINK);
    b.remove('a'); t.srv.failDone = false; await b.sync();
    expect([b.items, t.srv.items]).toEqual([[], []]);
  });
  it('เก็บในเครื่องไม่ได้ ไม่สั่งล้างตู้', async () => {
    const t = setup([slip('a')]), b = t.open();
    await b.connect(LINK); t.srv.items = [slip('c')]; t.calls.length = 0;
    t.box.setItem = () => { throw new Error('quota'); };
    expect([await b.sync(), t.calls, t.srv.items.length]).toEqual([false, ['/out'], 1]);
  });
  it('ไม่มีเน็ตไม่ล้ม ข้อมูลผิดรูปแบบไม่รับ เลิกทำคืนได้ครั้งเดียว', async () => {
    const t = setup([slip('x', -5), slip('y', 100, 'เมื่อวาน'), slip('a')]), b = t.open();
    await b.connect(LINK); expect(b.items.map((x) => x.id)).toEqual(['a']);
    t.srv.offline = true; expect(await b.sync()).toBe(false);
    b.remove('a'); b.restore(slip('a')); b.restore(slip('a')); expect(b.items.length).toBe(1);
    b.disconnect(); expect([b.linked, b.items.length]).toEqual([false, 1]);
  });
  it('รูดบัตรลงให้เองครั้งเดียว ไม่ขึ้นเป็นสลิปรอ ปิดแอปกลางทางไม่ลงซ้ำ', async () => {
    const t = setup([{ ...slip('card:1', 12300), kind: 'card' }, slip('a', 12300), { ...slip('card:2', 5000, '2027-01-02T09:01'), kind: 'card' }]), b = t.open(), k = await Bench.start('2027-01-02T08:00');
    await k.add({ kind: 'match', of: 'card', start: true, amount: B(1000) }); k.go(NOW);
    await b.connect(LINK); expect([b.items.map((x) => x.id), b.swipes.length]).toEqual([['a'], 2]);
    const crashed = t.open(); await Promise.all([takeSwipes(k.store, b)]); await takeSwipes(k.store, crashed);
    expect([b.items.length, b.swipes.length, k.sum.cardDebt, k.sum.card.fresh, k.sum.spentToday, k.sum.spent]).toEqual([1, 0, B(1173), B(173), B(173), B(173)]);
    expect(findDuplicate(k.store.state, { amount: 12300, at: '2027-01-02T08:30' })).toBeNull(); // สลิปยอดเท่ากันไม่ถือว่าซ้ำกับการรูด
    k.go('2027-01-02T10:00'); await k.add({ kind: 'match', of: 'card', amount: B(1200) }); await k.add({ kind: 'swipe', amount: B(16), at: '2027-01-02T09:30' });
    expect(k.sum.cardDebt).toBe(B(1200)); // มาช้ากว่าการอัปเดตยอด รวมอยู่ในยอดจริงแล้ว
  });
});
