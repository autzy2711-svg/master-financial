import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Inbox, Waiting } from '../data/inbox';
import type { Receipt, Store } from '../data/store';
import { dayOf, type Moment } from '../engine/dates';
import { formatBaht, parseBaht } from '../engine/money';
import { summarize } from '../engine/summary';
import type { EntryInput, Via } from '../engine/types';
import { type Checking, Clash, duplicateOf, PickSlip, SlipBand, slipNote, SlipZoom, useSlip } from './slip';
import { Amount, C, Chip, errorText, focusOnce, grouped, Heading, Icon, Keypad, Message, momentText, newId, NoteField, NoteTool, pressKey, tilesHeight, typed, useLive, Vias, WhenTool } from './parts';

type Mode = 'pay' | 'in' | 'due';
interface Draft { amt: string; mode: Mode; via: Via; at: Moment | null; note: string }
const FRESH: Draft = { amt: '0', mode: 'pay', via: 'bank', at: null, note: '' };
const HEADING: Record<Mode, string> = { pay: 'บันทึกรายจ่าย', in: 'บันทึกรายรับ', due: 'บันทึกบิล บัตร ออม' };
/** ช่องหมวดชวนกด เริ่มครึ่งวินาทีหลังพิมพ์ตัวสุดท้าย สลับชื่อสองชุดเพื่อเริ่มนับใหม่ทุกครั้งที่พิมพ์ */
const invite = (amt: string, amount: number) => (amount ? (amt.length % 2 ? ' invite-a' : ' invite-b') : '');
const step = (i: number) => ({ '--i': Math.min(i, 11) });
type Msg = { text: string; receipt?: Receipt; draft?: Draft; /** สลิปที่เพิ่งลงหรือทิ้ง ใช้คืนเมื่อเลิกทำ */ item?: Waiting } | null;
/** กันนิ้วที่แตะซ้ำไปโดนสลิปใบถัดไปที่เพิ่งขึ้นมา */
const SETTLE_MS = 700;

export function Record({ store, inbox, hidden, form }: { store: Store | null; inbox: Inbox; hidden: boolean; form: (open: boolean) => void }) {
  useLive(store);
  const [draft, setDraft] = useState(FRESH);
  const [msg, setMsg] = useState<Msg>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [noting, setNoting] = useState(false);
  const busy = useRef(false);
  const change = (o: Partial<Draft>) => { setDraft((d) => ({ ...d, ...o })); setMsg(null); };

  const amount = parseBaht(draft.amt) ?? 0;

  // ---- สลิป ใส่เฉพาะช่องที่ผู้ใช้ยังไม่ได้แก้เองระหว่างรออ่าน ----
  const [zoom, setZoom] = useState(false);
  const { slip, pick, drop, other } = useSlip(() => store!.now, (r) => setDraft((d) => ({ ...d, amt: d.amt === '0' && r.amount ? typed(r.amount) : d.amt, at: d.at ?? r.at ?? null })));
  useLayoutEffect(() => { form(!!slip); if (!slip) setZoom(false); }, [!slip]);
  // ---- สลิปที่คำสั่งลัดส่งมา ขึ้นเองเมื่อเปิดแอปแล้วยังไม่ได้แตะอะไร ใช้หน้าบันทึกเดิม เหลือแค่แตะหมวด ----
  const [item, setItem] = useState<Waiting | null>(null);
  const [apart, setApart] = useState(false);
  const since = useRef(-SETTLE_MS), touched = useRef(false);
  const load = (w: Waiting | undefined) => { setItem(w ?? null); setApart(false); setDraft(w ? { ...FRESH, amt: typed(w.amount), at: w.at } : FRESH); setNaming(null); setNoting(false); };
  useEffect(() => {
    const touch = () => { touched.current = true; }, back = () => { if (document.hidden) touched.current = false; };
    for (const t of ['pointerdown', 'click'] as const) document.addEventListener(t, touch, true); document.addEventListener('visibilitychange', back);
    return () => { for (const t of ['pointerdown', 'click'] as const) document.removeEventListener(t, touch, true); document.removeEventListener('visibilitychange', back); };
  }, []);
  const waiting = inbox.items.length;
  useEffect(() => { if (store && waiting && !item && !slip && !touched.current && draft === FRESH && naming === null && !noting) { setMsg(null); load(inbox.items[0]); } });
  // text: = ยังเทียบยอดและเวลากับรายการอื่นด้วย สลิปใบเดียวกันที่เคยเลือกเองผ่าน QR จึงถูกเตือน
  const from: Checking | null = slip ?? (item && { url: '', read: { ref: 'text:inbox:' + item.id, amount: item.amount, at: item.at }, other: apart });
  /** จบใบนี้แล้วขึ้นใบถัดไป */
  const finish = (w: Waiting) => { inbox.remove(w.id); load(inbox.items[0]); since.current = performance.now(); };
  const toss = () => { if (!item) return; finish(item); setMsg({ text: `ไม่บันทึก ${formatBaht(item.amount)} บาท`, item }); };

  const start = (f: File) => { setItem(null); setDraft((d) => ({ ...FRESH, mode: d.mode })); setMsg(null); setNaming(null); setNoting(false); void pick(f); };
  const leave = () => { drop(); setItem(null); setDraft(FRESH); setMsg(null); setNaming(null); setNoting(false); };

  /** แตะหมวดแล้วลงบัญชีทันที ยอดบนจอล้างก่อน แตะซ้ำจึงไม่ลงซ้ำ ถ้าลงไม่สำเร็จยอดที่พิมพ์กลับมาครบ */
  async function save(make: (base: { id: string; at: Moment; amount: number; note?: string }) => EntryInput, needAmount = 'พิมพ์ยอดก่อนแตะหมวด') {
    if (!store || busy.current) return;
    if (slip && !slip.read) return setMsg({ text: 'กำลังอ่านสลิป รอสักครู่' });
    if (item && performance.now() - since.current < SETTLE_MS) return;
    if (from && duplicateOf(store.state, from, amount, draft.at ?? store.now)) return;
    if (amount === 0) { if (!msg?.receipt) setMsg({ text: needAmount }); return; }
    busy.current = true;
    const was = draft;
    setDraft(FRESH); setNoting(false);
    try {
      const receipt = await store.run({ do: 'addEntry', entry: { ...make({ id: newId(), at: was.at ?? store.now, amount, note: was.note }), ...(from?.read?.ref ? { ref: from.read.ref } : {}) } });
      setMsg({ text: `${was.mode === 'in' ? 'รับ' : 'บันทึก'} ${formatBaht(amount)} บาทแล้ว`, receipt: receipt ?? undefined, draft: slip ? FRESH : was, ...(item ? { item } : {}) });
      if (item) finish(item);
      drop();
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
  const cats = state ? [...state.cats.values()].filter((c) => c.kind === kind && !c.off).sort((a, b) => a.seq - b.seq) : [];
  const first = !!state && draft.mode !== 'due' && cats.length === 0;
  const open = draft.mode !== 'due' && (first || naming !== null);
  const name = naming ?? '';
  const taken = !!state && [...state.cats.values()].some((c) => c.kind === kind && c.name === name.trim());

  async function makeCategory() {
    if (!store || !name.trim() || taken) return;
    try { await store.run({ do: 'addCategory', id: newId(), kind, name }); setNaming(null); (document.activeElement as HTMLElement | null)?.blur(); }
    catch (e) { setMsg({ text: errorText(e) }); }
  }

  const hit = from && state ? duplicateOf(state, from, amount, draft.at ?? store!.now) : null;
  const wave = invite(draft.amt, amount);

  if (slip && zoom) return <SlipZoom slip={slip} close={() => setZoom(false)} />;
  return <div class="screen" hidden={hidden}>
    <section class="main">
      <div class={'row modes' + (from ? ' slipping' : '')}>{from && <button type="button" class="square" aria-label={slip ? 'ยกเลิกสลิป' : 'ไว้ทีหลัง'} onClick={leave}><Icon name="close" size={24} /></button>}{([['pay', 'จ่าย'], ['in', 'รับ'], ['due', 'บิล บัตร ออม']] as const).map(([id, t]) =>
        <Chip key={id} on={draft.mode === id} tap={() => { change({ mode: id }); setNaming(null); }}>{t}</Chip>)}</div>
      <section class="band card">
        <Heading text={item ? `สลิปรอเลือกหมวด${waiting > 1 ? ` ${waiting} ใบ` : ''}` : HEADING[draft.mode]} action={!from && waiting > 0 && !draft.at && !amount ? { text: `สลิปรอ ${waiting} ใบ`, tap: () => { setMsg(null); load(inbox.items[0]); } } : undefined} side={store && draft.at ? momentText(draft.at, dayOf(store.now)) : ''} />
        {slip ? <SlipBand slip={slip} shown={grouped(draft.amt)} tone={!amount ? ' zero' : draft.mode === 'in' ? ' gold' : ''} note={slipNote(slip, amount, !!draft.at)} zoom={() => setZoom(true)} />
          : <Amount text={draft.amt} gold={draft.mode === 'in'} />}
        <div class="foot">
          {msg ? <><Message text={msg.text} warn={!msg.receipt && !msg.item} undo={msg.receipt || msg.item ? undo : undefined} />{msg.receipt && !item && <PickSlip pick={start} />}</>
            : noting ? <NoteField note={draft.note} set={(note) => setDraft((d) => ({ ...d, note }))} close={() => setNoting(false)} />
              : store && <>{draft.mode !== 'in' && <Vias via={draft.via} set={(via) => change({ via })} />}<span class="grow" />
                <WhenTool value={draft.at ?? store.now} manual={!!draft.at} store={store} set={(at) => change({ at })} /><NoteTool note={draft.note} open={() => setNoting(true)} />{item ? <button type="button" class="square" aria-label="ไม่บันทึกสลิปนี้" onClick={toss}><Icon name="trash" size={22} color={C.muted} /></button> : !slip && <PickSlip pick={start} />}</>}
        </div>
      </section>
      {!store ? <div class="tiles" /> : hit ? <Clash state={store.state} hit={hit} today={dayOf(store.now)} leave={item ? toss : leave} other={item ? () => setApart(true) : other} /> : open
        ? <form class="naming" onSubmit={(e) => { e.preventDefault(); void makeCategory(); }}>
          <input class="field" aria-label="ชื่อหมวด" placeholder={kind === 'in' ? 'ชื่อหมวด เช่น ค่าสอน' : 'ชื่อหมวด เช่น กาแฟ'} maxLength={30} enterkeyhint="done" autocomplete="off" value={name} ref={first ? undefined : focusOnce} onInput={(e) => setNaming(e.currentTarget.value)} />
          <div class="row">{!first && <button type="button" class="btn quiet" onClick={() => setNaming(null)}>ยกเลิก</button>}
            <button type="submit" class="btn go" disabled={!name.trim() || taken}>{taken ? 'มีหมวดนี้แล้ว' : first ? 'สร้างหมวดแรก' : 'สร้างหมวด'}</button></div></form>
        : draft.mode === 'due' ? <DueTiles store={store} via={draft.via} amount={amount} wave={wave} fill={(v) => change({ amt: typed(v) })} warn={(text) => setMsg({ text })} save={save} settled={!!msg?.receipt && !item} />
          : <div class="tiles" style={{ height: tilesHeight(cats.length + 1) }}>
            {cats.map((c, i) => <button type="button" key={c.id} style={step(i)} class={'tile' + (c.name.length > 8 ? ' small' : '') + (amount ? ' live' + wave : '')}
              onClick={() => save((b) => kind === 'in' ? { ...b, kind: 'income', cat: c.id } : { ...b, kind: 'expense', cat: c.id, via: draft.via })}><span>{c.name}</span></button>)}
            <button type="button" class="tile new" aria-label="หมวดใหม่" onClick={() => { setNaming(''); setMsg(null); }}><Icon name="add" size={22} color={C.muted} /></button></div>}
    </section>
    <Keypad last={!!slip} press={(k) => { setDraft((d) => ({ ...d, amt: pressKey(item && k !== 'del' && d.amt === typed(item.amount) ? '0' : d.amt, k) })); setMsg(null); }} />
  </div>;
}

/** บิลที่กันไว้ ชำระบัตร และโอนออม แตะตอนยังไม่พิมพ์ยอด = เติมยอดที่เหลือให้ตรวจก่อน */
function DueTiles({ store, via, amount, wave, fill, warn, save, settled }: { store: Store; via: Via; amount: number; wave: string; settled: boolean; fill: (v: number) => void; warn: (t: string) => void; save: (m: (b: { id: string; at: Moment; amount: number; note?: string }) => EntryInput) => void }) {
  const s = summarize(store.state, store.now);
  const tap = (left: number, none: string, make: Parameters<typeof save>[0]) => () => {
    if (amount) return save(make);
    if (settled) return;
    if (left) fill(left); else warn(none);
  };
  const bankOnly = (what: string, go: () => void) => () => (via === 'card' ? warn(`${what}ได้จากธนาคารเท่านั้น`) : go());
  const tiles = [
    ...s.bills.map((b) => ({ id: b.id, name: b.name, sub: b.waiting && !b.held ? 'รอรายได้' : formatBaht(b.held), dim: !b.held, go: tap(b.held, 'บิลนี้ไม่มียอดค้าง พิมพ์ยอดเองได้', (e) => ({ ...e, kind: 'bill', plan: b.id, via })) })),
    { id: 'card', name: 'ชำระบัตร', sub: formatBaht(s.cardDebt), dim: !s.cardDebt, go: bankOnly('ชำระบัตร', () => { if (amount > s.cardDebt) return warn(s.cardDebt ? `เกินยอดบัตรที่ค้าง ${formatBaht(s.cardDebt)} บาท` : 'ไม่มียอดบัตรค้าง'); tap(s.cardDebt, 'ไม่มียอดบัตรค้าง', (e) => ({ ...e, kind: 'cardpay' }))(); }) },
    { id: 'save', name: 'โอนออม', sub: s.goal ? formatBaht(s.missing) : '', dim: !s.missing, go: bankOnly('โอนออม', tap(s.missing, 'พิมพ์ยอดที่โอนออมก่อน', (e) => ({ ...e, kind: 'save' }))) },
  ];
  return <div class="tiles" style={{ height: tilesHeight(tiles.length) }}>{tiles.map((t, i) =>
    <button type="button" key={t.id} style={step(i)} class={'tile live' + wave + (t.name.length > 8 ? ' small' : '') + (t.dim && !amount ? ' dim' : '')} onClick={t.go}><span>{t.name}</span>{t.sub && <small>{t.sub}</small>}</button>)}</div>;
}
