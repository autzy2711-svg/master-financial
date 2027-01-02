import { useRef, useState } from 'preact/hooks';
import type { Inbox, Waiting } from '../data/inbox';
import type { Receipt, Store } from '../data/store';
import { dayOf } from '../engine/dates';
import { formatBaht } from '../engine/money';
import { summarize } from '../engine/summary';
import { CardActs, SaveActs } from './owed';
import { C, Chip, dayName, dayText, errorText, Icon, Message, nameOf, newId } from './parts';
import { catsOf, CatTiles, Clash, clashOf, dueOf, type Make, NewCategory, slipRef } from './tiles';

/** กันนิ้วที่แตะซ้ำไปโดนสลิปใบถัดไปที่เพิ่งขึ้นมา สั้นพอให้แตะรัวทีละใบได้ */
const SETTLE_MS = 400;
/** ติ๊กแบบ Hard set ของ MY PATH: วงใน + วงแหวนรอบนอก */
const GRID = ['.............', '....OOOOO....', '..OO.....OO..', '..O.IIIII.O..', '.O.IDDDDDI.O.', '.O.IDDDDDI.O.', '.O.IDDDDDI.O.', '.O.IDDDDDI.O.', '.O.IDDDDDI.O.', '..O.IIIII.O..', '..OO.....OO..', '....OOOOO....', '.............'];
const draw = (part: RegExp) => GRID.map((r, y) => [...r.matchAll(part)].map((m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`).join('')).join('');
const RING = draw(/O+/g), OPEN = draw(/I+/g), FULL = draw(/[ID]+/g);
/** 104/3 = พิกเซลละ 8 จุดพอดีบนจอ iPhone เส้นจึงคม */
const Mark = ({ on }: { on: boolean }) => <svg width={104 / 3} height={104 / 3} viewBox="0 0 13 13" shape-rendering="crispEdges" aria-hidden="true"><path fill={on ? C.teal : '#26322F'} d={RING} /><path fill={on ? C.teal : C.faint} d={on ? FULL : OPEN} /></svg>;

type Msg = { text: string; done?: { item: Waiting; receipt: Receipt | null }[] } | null;
const sum = (l: readonly Waiting[]) => l.reduce((a, x) => a + x.amount, 0);

/** สลิปที่ค้างหลายใบ ใบบนสุดถูกเลือกไว้แล้ว แตะหมวด = ลงแล้วเลื่อนไปใบถัดไป แตะหลายใบก่อน = ลงหมวดเดียวกันทีเดียว */
export function WaitList({ store, inbox, hidden, close }: { store: Store; inbox: Inbox; hidden: boolean; close: () => void }) {
  const list = [...inbox.items].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  /** จำเป็นรหัส ไม่ใช่ตำแหน่ง สลิปที่เพิ่งเข้ามาระหว่างเลือกจึงไม่แย่งใบที่กำลังจะแตะ */
  const [sel, setSel] = useState<readonly string[]>([]);
  const [manual, setManual] = useState(false);
  const [kind, setKind] = useState<'pay' | 'card' | 'save'>('pay');
  const [naming, setNaming] = useState(false);
  const [apart, setApart] = useState<readonly string[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [beat, setBeat] = useState(0);
  const busy = useRef(false), since = useRef(-SETTLE_MS);

  let picked = list.filter((x) => sel.includes(x.id));
  if (!picked.length && list[0]) { picked = [list[0]]; setSel([list[0].id]); if (manual) setManual(false); }
  const on = new Set(picked.map((x) => x.id)), total = sum(picked);
  const { state } = store, today = dayOf(store.now);
  const dup = picked.map((item) => ({ item, hit: clashOf(state, item, apart.includes(item.id)) })).find((x) => x.hit);

  const choose = (ids: readonly string[], byHand: boolean) => { setSel(ids); setManual(byHand && ids.length > 0); setBeat((n) => n + 1); };
  const toggle = (id: string) => { setMsg(null); choose(!manual ? [id] : on.has(id) ? sel.filter((x) => x !== id) : [...sel, id], true); };
  const after = (m: Msg) => { setMsg(m); choose([], false); setKind('pay'); setNaming(false); since.current = performance.now(); };

  async function save(make: Make) {
    if (busy.current || dup || !picked.length || performance.now() - since.current < SETTLE_MS) return;
    busy.current = true;
    const done: NonNullable<NonNullable<Msg>['done']> = [];
    let name = '', wrong = '';
    try {
      for (const item of picked) {
        const id = newId();
        done.push({ item, receipt: await store.run({ do: 'addEntry', entry: { ...make({ id, at: item.at, amount: item.amount }), ref: slipRef(item.id) } }) });
        name = nameOf(store.state, store.state.entries.get(id)!);
        inbox.remove(item.id);
      }
      void navigator.storage?.persist?.();
    } catch (e) { wrong = errorText(e); } finally { busy.current = false; }
    // ล้มกลางทาง: ใบที่ลงแล้วเลิกทำได้ ใบที่เหลือยังอยู่ในรายการ
    if (!done.length) return setMsg({ text: wrong });
    after({ text: wrong ? `ลงได้ ${done.length} ใบ ${wrong}` : `${name} ${formatBaht(sum(done.map((x) => x.item)))} บาทแล้ว`, done });
  }
  /** ใบอื่นที่เลือกไว้ยังเลือกอยู่ */
  const toss = (items: readonly Waiting[]) => { const rest = picked.filter((x) => !items.includes(x)).map((x) => x.id); for (const x of items) inbox.remove(x.id); after({ text: `ไม่บันทึก ${formatBaht(sum(items))} บาท`, done: items.map((item) => ({ item, receipt: null })) }); if (rest.length) choose(rest, true); };

  async function undo() {
    if (!msg?.done || busy.current) return;
    busy.current = true;
    const left = [...msg.done];
    try {
      for (let x = left.at(-1); x; x = left.at(-1)) { if (x.receipt) await store.undo(x.receipt); inbox.restore(x.item); left.pop(); }
      setMsg(null); choose(msg.done.map((x) => x.item.id), msg.done.length > 1);
    } catch (e) { setMsg({ text: errorText(e), ...(left.length < msg.done.length && left.length ? { done: left } : {}) }); }
    finally { busy.current = false; }
  }

  const said = msg && <Message text={msg.text} warn={!msg.done} undo={msg.done && undo} />;
  const warn = (text: string) => setMsg({ text }), wave = beat % 2 ? ' invite-a' : ' invite-b';
  const s = summarize(state, store.now), due = dueOf(s.bills), acting = { s, amount: total, wave, save: (m: Make) => void save(m) };
  const first = !catsOf(state, 'pay').length && !due.length, days = [...new Set(list.map((x) => dayOf(x.at)))];
  return <div class="screen" hidden={hidden}><section class="main waiting">
    <div class="wait-head"><h1>สลิปรอ{list.length > 0 && <><span class="num">{list.length}</span>ใบ</>}</h1>
      {list.length > 0 && <span class="sum"><small>รวม</small><span class="num" style={{ fontSize: `${Math.min(23, Math.floor(150 / formatBaht(sum(list)).length))}px` }}>{formatBaht(sum(list))}</span></span>}
      <button type="button" class="square" aria-label={list.length ? 'ไว้ทีหลัง' : 'ปิด'} onClick={close}><Icon name="close" size={24} color={C.sec} /></button></div>
    {list.length === 0 ? <><div class="empty finished"><Icon name="tick" size={44} color={C.teal} />เลือกครบทุกใบแล้ว</div>{said}</> : <>
      <main class="slips">{days.map((d) => <section key={d}><h2>{dayName(d, today) || dayText(d)}</h2>
        {list.filter((x) => dayOf(x.at) === d).map((x) => <button type="button" key={x.id} class="slip" aria-pressed={on.has(x.id)} onClick={() => toggle(x.id)}><Mark on={on.has(x.id)} /><span class="num time">{x.at.slice(11)}</span><span class="num">{formatBaht(x.amount)}</span></button>)}</section>)}</main>
      <section class="band pick">
        <div class="row picked">{said || <><b class="grow">{picked.length > 1 ? `เลือกไว้ ${picked.length} ใบ` : 'ใบที่เลือก'}</b><span class="num" data-picked>{formatBaht(total)}</span>
          <button type="button" class="square" aria-label="ไม่บันทึกใบที่เลือก" onClick={() => toss(picked)}><Icon name="trash" size={22} color={C.red} /></button></>}</div>
        <div class="row kinds">{([['pay', 'จ่าย'], ['card', 'ชำระบัตร'], ['save', 'ออม']] as const).map(([id, t]) => <Chip key={id} on={kind === id} tap={() => { setKind(id); setNaming(false); setBeat((n) => n + 1); }}>{t}</Chip>)}</div>
        {dup?.hit ? <Clash state={state} hit={dup.hit} today={today} leave={() => toss([dup.item])} other={() => setApart([...apart, dup.item.id])} />
          : kind === 'card' ? <CardActs {...acting} slip /> : kind === 'save' ? <SaveActs {...acting} />
            : naming || first ? <NewCategory store={store} kind="pay" first={first} close={() => setNaming(false)} warn={warn} />
              : <CatTiles state={state} kind="pay" via="bank" wave={wave} save={save} add={() => { setMsg(null); setNaming(true); }} due={due} />}
      </section></>}
  </section></div>;
}
