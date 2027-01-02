import { useEffect, useRef, useState } from 'preact/hooks';
import type { Inbox, Waiting } from '../data/inbox';
import type { Receipt, Store } from '../data/store';
import { dayOf, type Moment } from '../engine/dates';
import { formatBaht, parseBaht } from '../engine/money';
import type { Via } from '../engine/types';
import { Amount, C, Chip, errorText, Heading, Icon, Keypad, Message, momentText, newId, NoteField, NoteTool, pressKey, typed, useLive, Vias, WhenTool } from './parts';
import { catsOf, CatTiles, Clash, clashOf, DueTiles, type Make, NewCategory, slipRef } from './tiles';
import { working } from './update';
import { WaitList } from './waiting';

type Mode = 'pay' | 'in' | 'due';
interface Draft { amt: string; mode: Mode; via: Via; at: Moment | null; note: string }
const FRESH: Draft = { amt: '0', mode: 'pay', via: 'bank', at: null, note: '' };
const HEADING: Record<Mode, string> = { pay: 'บันทึกรายจ่าย', in: 'บันทึกรายรับ', due: 'บันทึกบิล บัตร ออม' };
/** ช่องหมวดชวนกด เริ่มครึ่งวินาทีหลังพิมพ์ตัวสุดท้าย สลับชื่อสองชุดเพื่อเริ่มนับใหม่ทุกครั้งที่พิมพ์ */
const invite = (amt: string, amount: number) => (amount ? (amt.length % 2 ? ' invite-a' : ' invite-b') : '');
type Msg = { text: string; receipt?: Receipt; draft?: Draft; /** สลิปที่เพิ่งลงหรือทิ้ง ใช้คืนเมื่อเลิกทำ */ item?: Waiting } | null;
/** กันนิ้วที่แตะซ้ำไปโดนสลิปใบถัดไปที่เพิ่งขึ้นมา */
const SETTLE_MS = 700;

/** call = จำนวนครั้งที่หน้าอื่นขอเปิดสลิปรอ */
export function Record({ store, inbox, hidden, call }: { store: Store | null; inbox: Inbox; hidden: boolean; call: number }) {
  useLive(store);
  const [draft, setDraft] = useState(FRESH);
  const [msg, setMsg] = useState<Msg>(null);
  const [naming, setNaming] = useState(false);
  const [noting, setNoting] = useState(false);
  const busy = useRef(false);
  const change = (o: Partial<Draft>) => { setDraft((d) => ({ ...d, ...o })); setMsg(null); };

  const amount = parseBaht(draft.amt) ?? 0;

  // ---- สลิปที่คำสั่งลัดส่งมา ขึ้นเองเมื่อเปิดแอปแล้วยังไม่ได้แตะอะไร ใบเดียวใช้หน้าบันทึกเดิม หลายใบเป็นรายการ ----
  const [item, setItem] = useState<Waiting | null>(null);
  const [apart, setApart] = useState(false);
  const [listing, setListing] = useState(false);
  const since = useRef(-SETTLE_MS), touched = useRef(false);
  const load = (w: Waiting | undefined) => { setItem(w ?? null); setApart(false); setDraft(w ? { ...FRESH, amt: typed(w.amount), at: w.at } : FRESH); setNaming(false); setNoting(false); };
  useEffect(() => {
    const touch = () => { touched.current = true; }, back = () => { if (document.hidden) { touched.current = false; if (!inbox.items.length) setListing(false); } };
    for (const t of ['pointerdown', 'click'] as const) document.addEventListener(t, touch, true); document.addEventListener('visibilitychange', back);
    return () => { for (const t of ['pointerdown', 'click'] as const) document.removeEventListener(t, touch, true); document.removeEventListener('visibilitychange', back); };
  }, []);
  const waiting = inbox.items.length;
  /** ยอดที่พิมพ์ค้างไว้ไม่หาย เพราะหน้ารายการไม่แตะยอดบนแป้น */
  const openWaiting = () => { if (!inbox.items.length) return; setMsg(null); if (inbox.items.length > 1 || draft !== FRESH) { if (item) load(undefined); setListing(true); } else load(inbox.items[0]); };
  useEffect(() => { if (store && waiting && !listing && !touched.current && !naming && !noting && (item ? waiting > 1 && draft.amt === typed(item.amount) && !draft.note : draft === FRESH)) openWaiting(); });
  useEffect(() => { if (call && !listing && !item) openWaiting(); }, [call]);
  useEffect(() => { if (hidden && !inbox.items.length) setListing(false); }, [hidden]);
  /** จบใบนี้แล้วขึ้นใบถัดไป */
  const finish = (w: Waiting) => { inbox.remove(w.id); load(inbox.items[0]); since.current = performance.now(); };
  const toss = () => { if (!item) return; finish(item); setMsg({ text: `ไม่บันทึก ${formatBaht(item.amount)} บาท`, item }); };

  const leave = () => { load(undefined); setMsg(null); };
  /** สลิปที่ยังไม่ได้แก้อะไรไม่นับเป็นงานค้าง เปิดใหม่ก็ขึ้นมาเอง */
  useEffect(() => working('draft', naming || (item ? draft.amt !== typed(item.amount) || draft.at !== item.at || !!draft.note : draft !== FRESH && (amount > 0 || !!draft.note))));

  /** แตะหมวดแล้วลงบัญชีทันที ยอดบนจอล้างก่อน แตะซ้ำจึงไม่ลงซ้ำ ถ้าลงไม่สำเร็จยอดที่พิมพ์กลับมาครบ */
  async function save(make: Make) {
    if (!store || busy.current) return;
    if (item && performance.now() - since.current < SETTLE_MS) return;
    if (hit) return;
    if (amount === 0) { if (!msg?.receipt) setMsg({ text: 'พิมพ์ยอดก่อนแตะหมวด' }); return; }
    busy.current = true;
    const was = draft;
    setDraft(FRESH); setNoting(false);
    try {
      const receipt = await store.run({ do: 'addEntry', entry: { ...make({ id: newId(), at: was.at ?? store.now, amount, note: was.note }), ...(item ? { ref: slipRef(item.id) } : {}) } });
      setMsg({ text: `${was.mode === 'in' ? 'รับ' : 'บันทึก'} ${formatBaht(amount)} บาทแล้ว`, receipt: receipt ?? undefined, draft: was, ...(item ? { item } : {}) });
      if (item) finish(item);
      void navigator.storage?.persist?.();
    } catch (e) {
      setDraft(was); setMsg({ text: errorText(e) });
    } finally { busy.current = false; }
  }

  async function undo() {
    if (!store || !msg || busy.current) return;
    busy.current = true;
    try {
      if (msg.receipt) await store.undo(msg.receipt);
      if (msg.item) { inbox.restore(msg.item); load(msg.item); } else setItem(null);
      if (msg.draft) setDraft(msg.draft);
      setMsg(null);
    }
    catch (e) { setMsg({ text: errorText(e) }); }
    finally { busy.current = false; }
  }

  const state = store?.state;
  const kind = draft.mode === 'in' ? 'in' : 'pay';
  const first = !!state && draft.mode !== 'due' && !catsOf(state, kind).length;
  const hit = item && store ? clashOf(store.state, { id: item.id, amount, at: draft.at ?? store.now }, apart) : null;
  const wave = invite(draft.amt, amount);

  if (listing && store) return <WaitList store={store} inbox={inbox} hidden={hidden} close={() => setListing(false)} />;
  return <div class="screen" hidden={hidden}>
    <section class="main">
      <div class="row modes">{item && <button type="button" class="square" aria-label="ไว้ทีหลัง" onClick={leave}><Icon name="close" size={24} /></button>}{([['pay', 'จ่าย'], ['in', 'รับ'], ['due', 'บิล บัตร ออม']] as const).map(([id, t]) =>
        <Chip key={id} on={draft.mode === id} tap={() => { change({ mode: id }); setNaming(false); }}>{t}</Chip>)}</div>
      <section class="band card">
        <Heading text={item ? `สลิปรอเลือกหมวด${waiting > 1 ? ` ${waiting} ใบ` : ''}` : HEADING[draft.mode]} action={!item && waiting > 0 && !draft.at && !amount ? { text: `สลิปรอ ${waiting} ใบ`, tap: openWaiting } : undefined} side={store && draft.at ? momentText(draft.at, dayOf(store.now)) : ''} />
        <Amount text={draft.amt} gold={draft.mode === 'in'} />
        <div class="foot">
          {msg ? <Message text={msg.text} warn={!msg.receipt && !msg.item} undo={msg.receipt || msg.item ? undo : undefined} />
            : noting ? <NoteField note={draft.note} set={(note) => setDraft((d) => ({ ...d, note }))} close={() => setNoting(false)} />
              : store && <>{draft.mode !== 'in' && <Vias via={draft.via} set={(via) => change({ via })} />}<span class="grow" />
                <WhenTool value={draft.at ?? store.now} manual={!!draft.at} store={store} set={(at) => change({ at })} /><NoteTool note={draft.note} open={() => setNoting(true)} />{item ? <button type="button" class="square" aria-label="ไม่บันทึกสลิปนี้" onClick={toss}><Icon name="trash" size={22} color={C.red} /></button> : null}</>}
        </div>
      </section>
      {!store ? <div class="tiles" /> : hit ? <Clash state={store.state} hit={hit} today={dayOf(store.now)} leave={toss} other={() => setApart(true)} />
        : draft.mode === 'due' ? <DueTiles store={store} via={draft.via} amount={amount} wave={wave} fill={(v) => change({ amt: typed(v) })} warn={(text) => setMsg({ text })} save={save} settled={!!msg?.receipt && !item} />
          : first || naming ? <NewCategory key={kind} store={store} kind={kind} first={first} close={() => setNaming(false)} warn={(text) => setMsg({ text })} />
            : <CatTiles state={store.state} kind={kind} via={draft.via} wave={wave} save={save} add={() => { setNaming(true); setMsg(null); }} />}
    </section>
    <Keypad press={(k) => { setDraft((d) => ({ ...d, amt: pressKey(item && k !== 'del' && d.amt === typed(item.amount) ? '0' : d.amt, k) })); setMsg(null); }} />
  </div>;
}
