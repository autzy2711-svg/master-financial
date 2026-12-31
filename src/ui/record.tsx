import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Receipt, Store } from '../data/store';
import { dayOf, type Moment } from '../engine/dates';
import { formatBaht, parseBaht } from '../engine/money';
import { summarize } from '../engine/summary';
import type { EntryInput, Via } from '../engine/types';
import { Clash, duplicateOf, PickSlip, SlipBand, slipNote, SlipZoom, useSlip } from './slip';
import { Amount, C, Chip, errorText, focusOnce, grouped, Icon, Keypad, Message, newId, NoteField, NoteTool, pressKey, tilesHeight, typed, useLive, WhenTool } from './parts';

type Mode = 'pay' | 'in' | 'due';
interface Draft { amt: string; mode: Mode; via: Via; at: Moment | null; note: string }
const FRESH: Draft = { amt: '0', mode: 'pay', via: 'bank', at: null, note: '' };
type Msg = { text: string; receipt?: Receipt; draft?: Draft } | null;

export function Record({ store, hidden, form }: { store: Store | null; hidden: boolean; form: (open: boolean) => void }) {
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
  const start = (f: File) => { setDraft((d) => ({ ...FRESH, mode: d.mode })); setMsg(null); setNaming(null); setNoting(false); void pick(f); };
  const leave = () => { drop(); setDraft(FRESH); setMsg(null); setNaming(null); setNoting(false); };

  /** แตะหมวดแล้วลงบัญชีทันที ยอดบนจอล้างก่อน แตะซ้ำจึงไม่ลงซ้ำ ถ้าลงไม่สำเร็จยอดที่พิมพ์กลับมาครบ */
  async function save(make: (base: { id: string; at: Moment; amount: number; note?: string }) => EntryInput, needAmount = 'พิมพ์ยอดก่อนแตะหมวด') {
    if (!store || busy.current) return;
    if (slip && !slip.read) return setMsg({ text: 'กำลังอ่านสลิป รอสักครู่' });
    if (slip && duplicateOf(store.state, slip, amount, draft.at ?? store.now)) return;
    if (amount === 0) { if (!msg?.receipt) setMsg({ text: needAmount }); return; }
    busy.current = true;
    const was = draft;
    setDraft(FRESH); setNoting(false);
    try {
      const receipt = await store.run({ do: 'addEntry', entry: { ...make({ id: newId(), at: was.at ?? store.now, amount, note: was.note }), ...(slip?.read?.ref ? { ref: slip.read.ref } : {}) } });
      setMsg({ text: `${was.mode === 'in' ? 'รับ' : 'บันทึก'} ${formatBaht(amount)} บาทแล้ว`, receipt: receipt ?? undefined, draft: slip ? FRESH : was });
      drop();
      void navigator.storage?.persist?.();
    } catch (e) {
      setDraft(was); setMsg({ text: errorText(e) });
    } finally { busy.current = false; }
  }

  async function undo() {
    if (!store || !msg?.receipt || busy.current) return;
    busy.current = true;
    try { await store.undo(msg.receipt); setDraft(msg.draft!); setMsg(null); }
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

  const count = cats.length + 1;
  const tall = draft.mode !== 'due' && !open && count > 8;

  const hit = slip && state ? duplicateOf(state, slip, amount, draft.at ?? store!.now) : null;
  const vias = <div class="row" style={{ visibility: draft.mode === 'in' ? 'hidden' : 'visible' }}>{!slip && <span class="grow muted" style={{ fontSize: '15px' }}>จ่ายด้วย</span>}
    <Chip on={draft.via === 'bank'} tap={() => change({ via: 'bank' })}>ธนาคาร</Chip><Chip on={draft.via === 'card'} tap={() => change({ via: 'card' })}>บัตร</Chip></div>;

  if (slip && zoom) return <SlipZoom slip={slip} close={() => setZoom(false)} />;
  return <div class="screen" hidden={hidden}>
    <section class="main">
      <div class={'row modes' + (slip ? ' slipping' : '')}>{slip && <button type="button" class="square" aria-label="ยกเลิกสลิป" onClick={leave}><Icon name="close" size={24} /></button>}{([['pay', 'จ่าย'], ['in', 'รับ'], ['due', 'บิล บัตร ออม']] as const).map(([id, t]) =>
        <Chip key={id} on={draft.mode === id} tap={() => { change({ mode: id }); setNaming(null); }}>{t}</Chip>)}</div>
      {slip ? <SlipBand slip={slip} shown={grouped(draft.amt)} zero={!amount} note={slipNote(slip, amount, !!draft.at)} zoom={() => setZoom(true)}>{vias}</SlipBand>
        : <Amount text={draft.amt} tight={tall}>{vias}</Amount>}
      <div class="slot">
        {msg ? <><Message text={msg.text} warn={!msg.receipt} undo={msg.receipt && undo} />{msg.receipt && <PickSlip small pick={start} />}</>
          : noting ? <NoteField note={draft.note} set={(note) => setDraft((d) => ({ ...d, note }))} close={() => setNoting(false)} />
            : store && <><WhenTool value={draft.at ?? store.now} manual={!!draft.at} store={store} set={(at) => change({ at })} /><NoteTool note={draft.note} open={() => setNoting(true)} />{!slip && <PickSlip pick={start} />}</>}
      </div>
      {!store ? <div class="tiles" /> : hit ? <Clash state={store.state} hit={hit} today={dayOf(store.now)} leave={leave} other={other} /> : open
        ? <form style={{ flex: 'none', height: '132px', display: 'flex', flexDirection: 'column', gap: '8px' }} onSubmit={(e) => { e.preventDefault(); void makeCategory(); }}>
          <input class="field" style={{ height: '62px' }} aria-label="ชื่อหมวด" placeholder={kind === 'in' ? 'ชื่อหมวด เช่น ค่าสอน' : 'ชื่อหมวด เช่น กาแฟ'} maxLength={30} enterkeyhint="done" autocomplete="off" value={name} ref={first ? undefined : focusOnce} onInput={(e) => setNaming(e.currentTarget.value)} />
          <div class="row">{!first && <button type="button" class="btn" style={{ flex: 1, height: '62px' }} onClick={() => setNaming(null)}>ยกเลิก</button>}
            <button type="submit" class="btn main-action" style={{ flex: 2, height: '62px' }} disabled={!name.trim() || taken}>{taken ? 'มีหมวดนี้แล้ว' : first ? 'สร้างหมวดแรก' : 'สร้างหมวด'}</button></div></form>
        : draft.mode === 'due' ? <DueTiles store={store} via={draft.via} amount={amount} fill={(v) => change({ amt: typed(v) })} warn={(text) => setMsg({ text })} save={save} settled={!!msg?.receipt} />
          : <div class="tiles" style={{ height: tilesHeight(count) }}>
            {cats.map((c) => <button type="button" key={c.id} class={'tile' + (c.name.length > 8 ? ' small' : '') + (amount ? '' : ' dim')}
              onClick={() => save((b) => kind === 'in' ? { ...b, kind: 'income', cat: c.id } : { ...b, kind: 'expense', cat: c.id, via: draft.via })}><span>{c.name}</span></button>)}
            <button type="button" class="tile new" onClick={() => { setNaming(''); setMsg(null); }}><Icon name="add" size={20} color={C.sec} />หมวดใหม่</button></div>}
    </section>
    <Keypad last={!!slip} press={(k) => { setDraft((d) => ({ ...d, amt: pressKey(d.amt, k) })); setMsg(null); }} />
  </div>;
}

/** บิลที่กันไว้ ชำระบัตร และโอนออม แตะตอนยังไม่พิมพ์ยอด = เติมยอดที่เหลือให้ตรวจก่อน */
function DueTiles({ store, via, amount, fill, warn, save, settled }: { store: Store; via: Via; amount: number; settled: boolean; fill: (v: number) => void; warn: (t: string) => void; save: (m: (b: { id: string; at: Moment; amount: number; note?: string }) => EntryInput) => void }) {
  const s = summarize(store.state, store.now);
  const tap = (left: number, none: string, make: Parameters<typeof save>[0]) => () => {
    if (amount) return save(make);
    if (settled) return;
    if (left) fill(left); else warn(none);
  };
  // ยอดยาวตัดคำนำหน้าออก ให้ตัวเลขอยู่บรรทัดเดียวครบทุกหลัก
  const sub = (word: string, v: number) => (formatBaht(v).length > 7 ? '' : word + ' ') + formatBaht(v);
  const bankOnly = (what: string, go: () => void) => () => (via === 'card' ? warn(`${what}ได้จากธนาคารเท่านั้น`) : go());
  const tiles = [
    ...s.bills.map((b) => ({ id: b.id, name: b.name, sub: b.waiting && !b.held ? 'รอรายได้' : sub('เหลือ', b.held), dim: !b.held, go: tap(b.held, 'บิลนี้ไม่มียอดค้าง พิมพ์ยอดเองได้', (e) => ({ ...e, kind: 'bill', plan: b.id, via })) })),
    { id: 'card', name: 'ชำระบัตร', sub: sub('เหลือ', s.cardDebt), dim: !s.cardDebt, go: bankOnly('ชำระบัตร', () => { if (amount > s.cardDebt) return warn(s.cardDebt ? `เกินยอดบัตรที่ค้าง ${formatBaht(s.cardDebt)} บาท` : 'ไม่มียอดบัตรค้าง'); tap(s.cardDebt, 'ไม่มียอดบัตรค้าง', (e) => ({ ...e, kind: 'cardpay' }))(); }) },
    { id: 'save', name: 'โอนออม', sub: s.goal ? sub('ขาด', s.missing) : '', dim: !s.missing, go: bankOnly('โอนออม', tap(s.missing, 'พิมพ์ยอดที่โอนออมก่อน', (e) => ({ ...e, kind: 'save' }))) },
  ];
  return <div class="tiles" style={{ height: tilesHeight(tiles.length) }}>{tiles.map((t) =>
    <button type="button" key={t.id} class={'tile' + (t.name.length > 8 ? ' small' : '') + (t.dim && !amount ? ' dim' : '')} onClick={t.go}><span>{t.name}</span>{t.sub && <small>{t.sub}</small>}</button>)}</div>;
}
