import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Inbox, Waiting } from '../data/inbox';
import type { Receipt, Store } from '../data/store';
import { dayOf, type Moment } from '../engine/dates';
import { formatBaht, parseBaht } from '../engine/money';
import { summarize } from '../engine/summary';
import { type Ask, AskGuide, askFill, CardAsk, CardFace, CardSteps, SaveActs, SaveFace } from './owed';
import { Amount, C, Chip, errorText, Heading, Icon, Keypad, Message, momentText, newId, NoteField, NoteTool, pressKey, typed, useLive, WhenTool } from './parts';
import { catsOf, CatTiles, Clash, clashOf, dueOf, type Make, NewCategory, slipRef } from './tiles';
import { AWAY_MS, working } from './update';
import { WaitList } from './waiting';

type Mode = 'pay' | 'in' | 'card' | 'save';
const TABS: [Mode, string][] = [['pay', 'จ่าย'], ['in', 'รับ'], ['card', 'บัตร'], ['save', 'ออม']];
interface Draft { amt: string; /** พิมพ์เลข 0 เอง = ยอดจริงเป็นศูนย์ */ zero?: boolean; /** ยอดที่แอปเติมให้ เลขแรกที่พิมพ์จะแทนที่ */ fill?: boolean; /** ขั้นของบัตรที่กำลังพิมพ์ยอด */ ask?: Ask; mode: Mode; at: Moment | null; note: string }
const FRESH: Draft = { amt: '0', mode: 'pay', at: null, note: '' };
/** ช่องหมวดชวนกด เริ่มครึ่งวินาทีหลังพิมพ์ตัวสุดท้าย สลับชื่อสองชุดเพื่อเริ่มนับใหม่ทุกครั้งที่พิมพ์ */
const invite = (amt: string, amount: number) => (amount ? (amt.length % 2 ? ' invite-a' : ' invite-b') : '');
type Msg = { text: string; receipt?: Receipt; draft?: Draft; /** สลิปที่เพิ่งลงหรือทิ้ง ใช้คืนเมื่อเลิกทำ */ item?: Waiting } | null;
/** กันนิ้วที่แตะซ้ำไปโดนสลิปใบถัดไปหรือปุ่มที่เพิ่งขึ้นมาแทน พิมพ์หรือเลิกทำแล้วถือว่าตั้งใจแตะใหม่ */
const SETTLE_MS = 700;

/** call, card = จำนวนครั้งที่หน้าอื่นขอเปิดสลิปรอหรือแท็บบัตร */
export function Record({ store, inbox, hidden, call, card }: { store: Store | null; inbox: Inbox; hidden: boolean; call: number; card: number }) {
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
  const since = useRef(-SETTLE_MS), touched = useRef(false), left = useRef(Date.now());
  const load = (w: Waiting | undefined, mode: Mode = 'pay') => { setItem(w ?? null); setApart(false); setDraft(w ? { ...FRESH, mode, amt: typed(w.amount), at: w.at } : mode === 'pay' ? FRESH : { ...FRESH, mode }); setNaming(false); setNoting(false); };
  useEffect(() => {
    const touch = () => { touched.current = true; }, back = () => {
      if (document.hidden) { left.current = Date.now(); touched.current = false; if (!inbox.items.length) setListing(false); }
      // ไปดูยอดในแอปธนาคารแล้วกลับมายังอยู่แท็บเดิม หายไปนานจึงเริ่มใหม่ที่แท็บจ่าย
      else if (Date.now() - left.current > AWAY_MS) setDraft((d) => ((d.amt === '0' || d.fill) && !d.note && !d.at ? FRESH : d));
    };
    for (const t of ['pointerdown', 'click'] as const) document.addEventListener(t, touch, true); document.addEventListener('visibilitychange', back);
    return () => { for (const t of ['pointerdown', 'click'] as const) document.removeEventListener(t, touch, true); document.removeEventListener('visibilitychange', back); };
  }, []);
  const waiting = inbox.items.length;
  const state = store?.state;
  const s = useMemo(() => state && summarize(state, store.now), [state, store?.now]);
  /** ยอดตรงกับที่กันไว้จ่ายบัตร = น่าจะเป็นสลิปจ่ายบัตร เปิดให้ที่แท็บบัตรเลย ผู้ใช้ยังต้องแตะยืนยัน */
  const forCard = (w: Waiting) => !!s?.card.ready && w.amount === s.card.due;
  const bring = (w: Waiting) => load(w, forCard(w) ? 'card' : 'pay');
  /** ยอดที่พิมพ์ค้างไว้ไม่หาย เพราะหน้ารายการไม่แตะยอดบนแป้น */
  const openWaiting = () => { if (!inbox.items.length) return; setMsg(null); if (inbox.items.length > 1 || draft !== FRESH) { if (item) load(undefined); setListing(true); } else bring(inbox.items[0]!); };
  useEffect(() => { if (store && waiting && !listing && !touched.current && !naming && !noting && (item ? waiting > 1 && draft.amt === typed(item.amount) && !draft.note : draft === FRESH)) openWaiting(); });
  useEffect(() => { if (call && !listing && !item) openWaiting(); }, [call]);
  useEffect(() => { if (card && !item && !listing) { setMsg(null); setNaming(false); setNoting(false); setDraft((d) => ({ ...d, mode: 'card' })); } }, [card]);
  // อยู่แท็บบัตรแล้วสลิปที่ยอดตรงเพิ่งเข้ามา ขึ้นให้ที่ขั้นจ่ายบัตรเลย
  useEffect(() => { if (draft.mode !== 'card' || draft.ask || draft.amt !== '0' || draft.note || item || msg || listing) return; const w = inbox.items.find(forCard); if (w) load(w, 'card'); });
  useEffect(() => { if (hidden && !inbox.items.length) setListing(false); }, [hidden]);
  /** จบใบนี้แล้วขึ้นใบถัดไป */
  const finish = (w: Waiting) => { inbox.remove(w.id); if (inbox.items[0]) bring(inbox.items[0]); else load(undefined, draft.mode === 'card' ? 'card' : 'pay'); since.current = performance.now(); };
  const toss = () => { if (!item) return; finish(item); setMsg({ text: `ไม่บันทึก ${formatBaht(item.amount)} บาท`, item }); };

  const leave = () => { load(undefined); setMsg(null); };
  /** สลิปที่ยังไม่ได้แก้อะไรไม่นับเป็นงานค้าง เปิดใหม่ก็ขึ้นมาเอง */
  useEffect(() => working('draft', naming || (item ? draft.amt !== typed(item.amount) || draft.at !== item.at || !!draft.note : draft !== FRESH && ((amount > 0 && !draft.fill) || !!draft.note))));

  /** แตะหมวดแล้วลงบัญชีทันที ยอดบนจอล้างก่อน แตะซ้ำจึงไม่ลงซ้ำ ถ้าลงไม่สำเร็จยอดที่พิมพ์กลับมาครบ */
  async function save(make: Make, value = amount, sure = false) {
    if (!store || busy.current) return;
    const stay = draft.mode === 'card' || draft.mode === 'save';
    if ((item || stay) && performance.now() - since.current < SETTLE_MS) return;
    if (hit) return;
    if (!value && !draft.zero && !sure) { if (!msg?.receipt) setMsg({ text: 'พิมพ์ยอดก่อนแตะหมวด' }); return; }
    busy.current = true;
    const was = draft;
    setDraft(stay ? { ...FRESH, mode: was.mode } : FRESH); setNoting(false);
    try {
      const entry = make({ id: newId(), at: was.at ?? store.now, amount: value, note: was.note });
      const receipt = await store.run({ do: 'addEntry', entry: { ...entry, ...(item ? { ref: slipRef(item.id) } : {}) } });
      if (stay) since.current = performance.now();
      setMsg({ text: entry.kind === 'match' ? `ยอดบัตรเป็น ${formatBaht(value)} แล้ว` : `${{ pay: 'บันทึก', in: 'รับ', card: 'จ่ายบัตร', save: 'ออม' }[was.mode]} ${formatBaht(value)} บาทแล้ว`, receipt: receipt ?? undefined, draft: was, ...(item ? { item } : {}) });
      if (item) finish(item);
      void navigator.storage?.persist?.();
    } catch (e) {
      setDraft(was); setMsg({ text: errorText(e) });
    } finally { busy.current = false; }
  }

  async function setPlan(value: number) {
    if (!store || busy.current || performance.now() - since.current < SETTLE_MS) return;
    busy.current = true;
    const was = draft;
    setDraft({ ...FRESH, mode: 'card' });
    try {
      const receipt = await store.run({ do: 'setCardPlan', amount: value });
      since.current = performance.now();
      setMsg(receipt && { text: value ? `กันไว้จ่ายบัตร ${formatBaht(value)} แล้ว` : 'เดือนนี้ไม่จ่ายบัตร', receipt, draft: was });
    } catch (e) { setDraft(was); setMsg({ text: errorText(e) }); } finally { busy.current = false; }
  }
  const ask = (a: Ask) => { if (!s) return; if (item) load(undefined); const v = askFill(s, a); setMsg(null); since.current = -SETTLE_MS; setDraft({ ...FRESH, mode: 'card', ask: a, amt: typed(v), fill: v > 0 }); };
  const shut = () => setDraft({ ...FRESH, mode: 'card' });

  async function undo() {
    if (!store || !msg || busy.current) return;
    busy.current = true;
    try {
      if (msg.receipt) await store.undo(msg.receipt);
      if (msg.item) { inbox.restore(msg.item); load(msg.item); } else setItem(null);
      if (msg.draft) setDraft(msg.draft);
      if (!msg.item) since.current = -SETTLE_MS;
      setMsg(null);
    }
    catch (e) { setMsg({ text: errorText(e) }); }
    finally { busy.current = false; }
  }

  const kind = draft.mode === 'in' ? 'in' : 'pay';
  const due = s && draft.mode === 'pay' ? dueOf(s.bills) : [];
  const first = !!state && !catsOf(state, kind).length && !due.length;
  const hit = item && store ? clashOf(store.state, { id: item.id, amount, at: draft.at ?? store.now }, apart) : null;
  const wave = invite(draft.amt, amount);
  // แท็บออม: ยังไม่พิมพ์ = โชว์ยอดที่ขาด, แท็บบัตร: แป้นขึ้นเฉพาะตอนถามยอดของขั้นนั้น
  const steps = draft.mode === 'card' && !draft.ask;
  const typing = draft.amt !== '0' || !!draft.zero, text = typing ? draft.amt : null, press = msg ? '' : draft.amt.length % 2 ? ' invite-a' : ' invite-b';
  const slips = `สลิปรอ${waiting > 1 ? ` ${waiting} ใบ` : ''}`, stamp = store && draft.at ? momentText(draft.at, dayOf(store.now)) : '';
  const acting = s && { s, amount: typing ? amount : null, wave: press, save: (m: Make, v: number) => void save(m, v) };
  const message = msg && <Message text={msg.text} warn={!msg.receipt && !msg.item} undo={msg.receipt || msg.item ? undo : undefined} />;
  const note = noting && <NoteField note={draft.note} set={(t) => setDraft((d) => ({ ...d, note: t }))} close={() => setNoting(false)} />;
  const tools = store && <><WhenTool value={draft.at ?? store.now} manual={!!draft.at} store={store} set={(at) => change({ at })} /><NoteTool note={draft.note} open={() => setNoting(true)} />
    {item && <button type="button" class="square" aria-label="ไม่บันทึกสลิปนี้" onClick={toss}><Icon name="trash" size={22} color={C.red} /></button>}</>;

  if (listing && store) return <WaitList store={store} inbox={inbox} hidden={hidden} close={() => setListing(false)} />;
  return <div class="screen" hidden={hidden}>
    <section class="main">
      <div class="row modes">{item && <button type="button" class="square" aria-label="ไว้ทีหลัง" onClick={leave}><Icon name="close" size={24} /></button>}{TABS.map(([id, t]) =>
        <Chip key={id} on={draft.mode === id} tap={() => { change({ mode: id, zero: false, ...(draft.ask ? { ask: undefined, fill: false, amt: '0', at: null } : {}) }); setNaming(false); }}>{t}</Chip>)}</div>
      {draft.mode === 'card' && state && s ? <>
        <CardFace s={s} ask={draft.ask ?? null} text={draft.amt} stamp={draft.ask ? stamp : ''} />
        {draft.ask && <div class="foot under">{message || <AskGuide ask={draft.ask} close={shut}>{draft.ask === 'pay' && <WhenTool value={draft.at ?? store.now} manual={!!draft.at} store={store} set={(at) => change({ at })} />}</AskGuide>}</div>}</>
        : <section class="band card">
          {draft.mode === 'save' && s ? <><Heading text={item ? slips : typing ? 'ยอดที่จะออม' : s.missing ? 'ขาดอีกถึงเป้า' : s.goal ? 'ออมครบเป้าแล้ว' : 'ออมแล้วรอบนี้'} side={stamp || (typing && s.goal ? `ขาดอีก ${formatBaht(s.missing)}` : '')} /><SaveFace s={s} text={text} amount={typing ? amount : 0} /></>
            : <><Heading text={item ? slips.replace('รอ', 'รอเลือกหมวด') : draft.mode === 'in' ? 'บันทึกรายรับ' : 'บันทึกรายจ่าย'} action={!item && waiting > 0 && !draft.at && !amount ? { text: `สลิปรอ ${waiting} ใบ`, tap: openWaiting } : undefined} side={stamp} />
              <Amount text={draft.amt} gold={draft.mode === 'in'} /></>}
          <div class="foot">{message || note || (store && <>{draft.mode !== 'in' && <span class="with">{draft.mode === 'pay' ? 'จ่ายจากธนาคาร' : 'โอนจากธนาคาร'}</span>}<span class="grow" />{tools}</>)}</div>
        </section>}
      {!store || !acting ? <div class="tiles" /> : hit ? <Clash state={store.state} hit={hit} today={dayOf(store.now)} leave={toss} other={() => setApart(true)} />
        : draft.mode === 'card' ? draft.ask ? <CardAsk {...acting} ask={draft.ask} save={(m, v) => void save(m, v, true)} plan={(v) => void setPlan(v)} />
          : <CardSteps state={store.state} s={acting.s} slip={item && amount ? amount : null} waiting={waiting} ask={ask} pay={() => void save((b) => ({ ...b, kind: 'cardpay' }))} pick={() => { if (waiting === 1) load(inbox.items[0], 'card'); else openWaiting(); }} />
          : draft.mode === 'save' ? <SaveActs {...acting} />
          : first || naming ? <NewCategory key={kind} store={store} kind={kind} first={first} close={() => setNaming(false)} warn={(text) => setMsg({ text })} />
            : <CatTiles state={store.state} kind={kind} via="bank" wave={wave} save={save} add={() => { setNaming(true); setMsg(null); }} due={due} fill={amount ? undefined : (v) => { if (!msg?.receipt) change({ amt: typed(v) }); }} />}
      {steps && <div class="said">{message}</div>}
    </section>
    {!steps && <Keypad press={(k) => { if (!item) since.current = -SETTLE_MS; setDraft((d) => { const blank = d.fill || (!!item && k !== 'del' && d.amt === typed(item.amount)); return { ...d, fill: false, zero: !!d.ask && k === '0' && (blank || d.amt === '0'), amt: pressKey(blank ? '0' : d.amt, k) }; }); setMsg(null); }} />}
  </div>;
}
