import { useState } from 'preact/hooks';
import type { Receipt, Store } from '../data/store';
import { addDays, cycleOf, cycleStarts, dayOf } from '../engine/dates';
import { formatBaht, parseBaht } from '../engine/money';
import { cycleReport, isSpending } from '../engine/summary';
import type { Entry, EntryInput, State } from '../engine/types';
import { Amount, C, Chip, dayName, dayText, errorText, Icon, Keypad, Message, NoteField, NoteTool, pressKey, tilesHeight, typed, useLive, WhenTool } from './parts';

type Msg = { text: string; receipt?: Receipt } | null;

const nameOf = (s: State, e: Entry) => e.kind === 'income' || e.kind === 'expense' ? s.cats.get(e.cat)!.name : e.kind === 'bill' ? s.plans.get(e.plan)!.name : e.kind === 'cardpay' ? 'ชำระบัตร' : 'โอนออม';
const keyOf = (e: Entry) => (e.kind === 'expense' ? 'cat:' + e.cat : e.kind === 'bill' ? 'bill:' + e.plan : '');

export function History({ store, editing, setEditing }: { store: Store; editing: string | null; setEditing: (id: string | null) => void }) {
  useLive(store);
  const [back, setBack] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const s = store.state, today = dayOf(store.now);

  const target = editing ? s.entries.get(editing) : undefined;
  if (target) return <Edit key={target.id} store={store} entry={target} close={(m) => { setEditing(null); if (m) setMsg(m); }} />;

  const starts = cycleStarts(s.settings.rules, today), now = starts.indexOf(cycleOf(starts, today));
  // รอบแรกที่ดูได้คือรอบที่เริ่มใช้แอป
  const at = Math.max(0, now - back), start = starts[at]!, end = addDays(starts[at + 1]!, -1);
  const r = cycleReport(s, start, end);
  const filter = r.byCategory.some((c) => c.key === picked) ? picked : null;
  const days = new Map<string, Entry[]>();
  for (const e of r.entries) if (!filter || keyOf(e) === filter) { const d = dayOf(e.at), l = days.get(d); if (l) l.push(e); else days.set(d, [e]); }
  const go = (n: number) => { setBack(n); setPicked(null); setMsg(null); };

  async function undo() {
    if (!msg?.receipt) return;
    try { await store.undo(msg.receipt); setMsg(null); } catch (e) { setMsg({ text: errorText(e) }); }
  }

  return <div class="screen">
    <main class="main" style={{ paddingBottom: 0 }}>
      <div class="row rounds">
        <button type="button" class="square" aria-label="รอบก่อนหน้า" disabled={at === 0} onClick={() => go(now - at + 1)}><span class="flip"><Icon name="chevron" size={26} /></span></button>
        <div><h1>{dayText(start)} – {dayText(end)}</h1><span class="muted">{at === now ? 'รอบนี้' : at === now - 1 ? 'รอบก่อน' : `ย้อนหลัง ${now - at} รอบ`}</span></div>
        <button type="button" class="square" aria-label="รอบถัดไป" disabled={at === now} onClick={() => go(now - at - 1)}><Icon name="chevron" size={26} /></button>
      </div>
      <section class="band facts">{([['ใช้ไป', r.spent], ['รับ', r.income], ['ออม', r.saved]] as const).map(([t, v]) => <div key={t}><div class="muted">{t}</div><div class="num">{formatBaht(v)}</div></div>)}</section>
      {r.byCategory.length > 0 && <div class="filters"><Chip on={!filter} tap={() => { setPicked(null); setMsg(null); }}>ทั้งหมด</Chip>
        {r.byCategory.map((c) => <Chip key={c.key} on={filter === c.key} tap={() => { setPicked(filter === c.key ? null : c.key); setMsg(null); }}>{c.name}<span class="num">{formatBaht(c.amount)}</span></Chip>)}</div>}
      {r.entries.length === 0 ? <div class="empty"><Icon name="checklist" size={78} color={C.faint} />ยังไม่มีรายการในรอบนี้</div>
        : <div class="list">{[...days].map(([d, l]) => <section class="band day" key={d}>
          <h2><span>{[dayName(d, today), dayText(d)].filter(Boolean).join('  ')}</span><span class="num">ใช้ {formatBaht(l.reduce((a, e) => a + (isSpending(e) ? e.amount : 0), 0))}</span></h2>
          {l.map((e) => <button type="button" class="entry" key={e.id} onClick={() => { setMsg(null); setEditing(e.id); }}>
            <b>{nameOf(s, e)}</b><span class="meta">{[e.at.slice(11), 'via' in e && e.via === 'card' ? 'บัตร' : '', e.note].filter(Boolean).join(' · ')}</span>
            <span class="num">{e.kind === 'income' ? '+' : ''}{formatBaht(e.amount)}</span><Icon name="chevron" size={18} color={C.muted} /></button>)}
        </section>)}</div>}
    </main>
    {msg && <div class="toast"><Message text={msg.text} warn={!msg.receipt} undo={msg.receipt && undo} /></div>}
  </div>;
}

/** เปิดมาต้องเห็นหมวดเดิมของรายการ แม้อยู่แถวล่าง */
const showOnce = (el: HTMLElement | null) => { if (el && !el.dataset.met) { el.dataset.met = '1'; el.parentElement!.scrollTop = el.offsetTop - el.parentElement!.offsetTop - 70; } };

function Edit({ store, entry: e, close }: { store: Store; entry: Entry; close: (m?: Msg) => void }) {
  const s = store.state;
  const choice = e.kind === 'bill' ? e.plan : 'cat' in e ? e.cat : '';
  const [d, setD] = useState({ amt: typed(e.amount), choice, via: 'via' in e ? e.via : 'bank' as const, at: e.at, note: e.note ?? '' });
  const [noting, setNoting] = useState(false);
  const [warn, setWarn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const change = (o: Partial<typeof d>) => { setD((x) => ({ ...x, ...o })); setWarn(null); };
  const amount = parseBaht(d.amt) ?? 0;
  const changed = amount > 0 && (amount !== e.amount || d.choice !== choice || d.at !== e.at || d.note.trim() !== (e.note ?? '') || ('via' in e && d.via !== e.via));

  // หมวดที่เลิกใช้หรือบิลที่ลบไปแล้วยังเห็นได้เฉพาะรายการเดิมของมัน
  const options = e.kind === 'bill' ? [...s.plans.values()].filter((p) => p.kind === 'bill' && (!p.deletedFrom || p.id === choice))
    : 'cat' in e ? [...s.cats.values()].filter((c) => c.kind === (e.kind === 'income' ? 'in' : 'pay') && (!c.off || c.id === choice)) : [];

  async function act(cmd: Parameters<Store['run']>[0], text: string) {
    if (busy) return;
    setBusy(true);
    try { const receipt = await store.run(cmd); close(receipt ? { text, receipt } : null); }
    catch (x) { setWarn(errorText(x)); setBusy(false); }
  }
  function save() {
    if (!changed) return;
    const base = { id: e.id, at: d.at, amount, note: d.note };
    const entry: EntryInput = e.kind === 'income' ? { ...base, kind: 'income', cat: d.choice } : e.kind === 'expense' ? { ...base, kind: 'expense', cat: d.choice, via: d.via }
      : e.kind === 'bill' ? { ...base, kind: 'bill', plan: d.choice, via: d.via } : { ...base, kind: e.kind };
    const name = options.find((o) => o.id === d.choice)?.name ?? nameOf(s, e);
    void act({ do: 'editEntry', entry }, `แก้ ${name} ${formatBaht(amount)} แล้ว`);
  }

  return <div class="screen">
    <section class="main">
      <div class="row head"><button type="button" class="square" aria-label="กลับ" onClick={() => close()}><Icon name="arrow" size={26} /></button><h1 class="grow">{options.length ? 'แก้ไขรายการ' : nameOf(s, e)}</h1>
        <button type="button" class="btn" disabled={busy} onClick={() => act({ do: 'removeEntry', id: e.id }, `ลบ ${nameOf(s, e)} ${formatBaht(e.amount)} แล้ว`)}><Icon name="trash" size={20} />ลบ</button>
        <button type="button" class="btn main-action" disabled={!changed || busy} onClick={save}><Icon name="tick" size={20} color={C.ink} />บันทึก</button></div>
      <Amount text={d.amt} tight={options.length > 8}>{'via' in e && <div class="row"><span class="grow muted" style={{ fontSize: '15px' }}>จ่ายด้วย</span>
        <Chip on={d.via === 'bank'} tap={() => change({ via: 'bank' })}>ธนาคาร</Chip><Chip on={d.via === 'card'} tap={() => change({ via: 'card' })}>บัตร</Chip></div>}</Amount>
      <div class="slot">{warn ? <Message text={warn} warn /> : noting ? <NoteField note={d.note} set={(note) => change({ note })} close={() => setNoting(false)} />
        : <><WhenTool value={d.at} manual={d.at !== e.at} store={store} set={(at) => change({ at: at ?? e.at })} /><NoteTool note={d.note} open={() => setNoting(true)} /></>}</div>
      {options.length > 0 && <div class="tiles" style={{ height: tilesHeight(options.length) }}>{options.sort((a, b) => a.seq - b.seq).map((o) =>
        <button type="button" key={o.id} class={'tile pick' + (o.name.length > 8 ? ' small' : '')} aria-pressed={d.choice === o.id} ref={o.id === choice ? showOnce : undefined} onClick={() => change({ choice: o.id })}><span>{o.name}</span></button>)}</div>}
    </section>
    <Keypad last press={(k) => { setD((x) => ({ ...x, amt: pressKey(x.amt, k) })); setWarn(null); }} />
  </div>;
}
