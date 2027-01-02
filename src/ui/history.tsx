import { useState } from 'preact/hooks';
import type { Receipt, Store } from '../data/store';
import { addDays, cycleOf, cycleStarts, dayOf } from '../engine/dates';
import { formatBaht, parseBaht } from '../engine/money';
import { cycleReport, isSpending } from '../engine/summary';
import type { Entry, EntryInput } from '../engine/types';
import { Amount, C, dayName, dayText, errorText, fitNum, FormHead, Heading, Icon, Keypad, Message, momentText, nameOf, NoteField, NoteTool, pressKey, tilesHeight, typed, useForm, useLive, Vias, WhenTool } from './parts';

type Msg = { text: string; receipt?: Receipt } | null;

const keyOf = (e: Entry) => (e.kind === 'expense' ? 'cat:' + e.cat : e.kind === 'bill' ? 'bill:' + e.plan : '');

export function History({ store, form }: { store: Store; form: (open: boolean) => void }) {
  useLive(store);
  const [editing, setEditing] = useState<string | null>(null);
  const [back, setBack] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const s = store.state, today = dayOf(store.now);

  const target = editing ? s.entries.get(editing) : undefined;
  if (target) return <Edit key={target.id} store={store} form={form} entry={target} close={(m) => { setEditing(null); if (m) setMsg(m); }} />;

  const starts = cycleStarts(s.settings.rules, today), now = starts.indexOf(cycleOf(starts, today));
  // รอบแรกที่ดูได้คือรอบที่เริ่มใช้แอป
  const at = Math.max(0, now - back), start = starts[at]!, end = addDays(starts[at + 1]!, -1);
  const r = cycleReport(s, start, end);
  const filter = r.byCategory.some((c) => c.key === picked) ? picked : null;
  const days = new Map<string, Entry[]>();
  for (const e of r.entries) if (!filter || keyOf(e) === filter) { const d = dayOf(e.at), l = days.get(d); if (l) l.push(e); else days.set(d, [e]); }
  const go = (n: number) => { setBack(n); setPicked(null); setAll(false); setMsg(null); };

  async function undo() {
    if (!msg?.receipt) return;
    try { await store.undo(msg.receipt); setMsg(null); } catch (e) { setMsg({ text: errorText(e) }); }
  }

  const cats = all || r.byCategory.length <= 6 ? r.byCategory : r.byCategory.slice(0, 5), more = r.byCategory.length - cats.length;
  const spent = formatBaht(r.spent);
  const choose = (key: string | null) => { setPicked(key); setMsg(null); };

  return <div class="screen">
    <div class="top rounds">
      <button type="button" class="square" aria-label="รอบก่อนหน้า" disabled={at === 0} onClick={() => go(now - at + 1)}><span class="flip"><Icon name="chevron" size={22} color={C.sec} /></span></button>
      <h1>{dayText(start)} – {dayText(end)}</h1>
      <button type="button" class="square" aria-label="รอบถัดไป" disabled={at === now} onClick={() => go(now - at - 1)}><Icon name="chevron" size={22} color={C.sec} /></button>
    </div>
    <main class="scroll" key={start}>
      <section class="band card total">
        <Heading text={at === now ? 'รายจ่ายรอบนี้' : at === now - 1 ? 'รายจ่ายรอบก่อน' : `รายจ่ายย้อนหลัง ${now - at} รอบ`} />
        <div class="num big" style={{ fontSize: fitNum(spent, 100, 700) }}>{spent}</div>
        {cats.length > 0 && <div class="cells">{cats.map((c) => <button type="button" key={c.key} class={'cell' + (filter && filter !== c.key ? ' dim' : '')} aria-pressed={filter === c.key} onClick={() => choose(filter === c.key ? null : c.key)}>
          <small>{c.name}</small><span class="num" style={{ fontSize: `${Math.min(24, Math.floor(180 / formatBaht(c.amount).length))}px` }}>{formatBaht(c.amount)}</span></button>)}
          {more > 0 && <button type="button" class="cell more" onClick={() => setAll(true)}>อีก {more} หมวด</button>}</div>}
        <div class="flows"><span>รับ<span class="num gold">{formatBaht(r.income)}</span></span><span>ออม<span class="num gold">{formatBaht(r.saved)}</span></span></div>
      </section>
      {filter && <div class="only"><span>เฉพาะ{r.byCategory.find((c) => c.key === filter)!.name}</span><button type="button" onClick={() => choose(null)}>ดูทั้งหมด</button></div>}
      {r.entries.length === 0 && <div class="empty">ยังไม่มีรายการในรอบนี้</div>}
      {days.size > 0 && <div class="dates">{[...days].map(([d, l]) => { const used = l.reduce((a, e) => a + (isSpending(e) ? e.amount : 0), 0); return <section class="day" key={d}>
        <h2><span>{[dayName(d, today), dayText(d)].filter(Boolean).join(' ')}</span>{used > 0 && <span class="num">{formatBaht(used)}</span>}</h2>
        {l.map((e) => <button type="button" class="entry" key={e.id} onClick={() => { setMsg(null); setEditing(e.id); }}>
          <b>{nameOf(s, e)}</b><span class="meta">{[e.at.slice(11), 'via' in e && e.via === 'card' ? 'บัตร' : '', e.note].filter(Boolean).join(' · ')}</span>
          <span class={'num' + (e.kind === 'income' || e.kind === 'save' ? ' gold' : '')}>{e.kind === 'income' ? '+' : e.kind === 'match' ? '= ' : ''}{formatBaht(e.amount)}</span></button>)}
      </section>; })}</div>}
    </main>
    {msg && <div class="toast"><Message text={msg.text} warn={!msg.receipt} undo={msg.receipt && undo} /></div>}
  </div>;
}

/** เปิดมาต้องเห็นหมวดเดิมของรายการ แม้อยู่แถวล่าง */
const showOnce = (el: HTMLElement | null) => { if (el && !el.dataset.met) { el.dataset.met = '1'; el.parentElement!.scrollTop = el.offsetTop - el.parentElement!.offsetTop - 70; } };

function Edit({ store, entry: e, form, close }: { store: Store; entry: Entry; form: (open: boolean) => void; close: (m?: Msg) => void }) {
  useForm(form);
  const s = store.state;
  const choice = e.kind === 'bill' ? e.plan : 'cat' in e ? e.cat : '';
  const [d, setD] = useState({ amt: typed(e.amount), choice, via: 'via' in e ? e.via : 'bank' as const, at: e.at, note: e.note ?? '' });
  const [noting, setNoting] = useState(false);
  const [warn, setWarn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const change = (o: Partial<typeof d>) => { setD((x) => ({ ...x, ...o })); setWarn(null); };
  const amount = parseBaht(d.amt) ?? 0;
  const changed = (amount > 0 || e.kind === 'match') && (amount !== e.amount || d.choice !== choice || d.at !== e.at || d.note.trim() !== (e.note ?? '') || ('via' in e && d.via !== e.via));

  // หมวดที่เลิกใช้หรือรายจ่ายรายเดือนที่ลบไปแล้วยังเห็นได้เฉพาะรายการเดิมของมัน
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
      : e.kind === 'bill' ? { ...base, kind: 'bill', plan: d.choice, via: d.via } : e.kind === 'match' ? { ...base, kind: e.kind, of: e.of, ...(e.start ? { start: e.start } : {}) } : { ...base, kind: e.kind };
    const name = options.find((o) => o.id === d.choice)?.name ?? nameOf(s, e);
    void act({ do: 'editEntry', entry }, `แก้ ${name} ${formatBaht(amount)} แล้ว`);
  }

  return <div class="screen">
    <section class="main">
      <FormHead title={options.length ? 'แก้ไขรายการ' : nameOf(s, e)} close={() => close()} ok={changed && !busy} save={save}
        remove={{ label: 'ลบรายการนี้', act: () => void act({ do: 'removeEntry', id: e.id }, `ลบ ${nameOf(s, e)} ${formatBaht(e.amount)} แล้ว`) }} />
      <section class="band card">
        <Heading text={e.kind === 'income' ? 'รายรับ' : e.kind === 'save' ? 'เงินออม' : e.kind === 'cardpay' ? 'จ่ายบัตร' : e.kind === 'match' ? (e.of === 'card' ? 'ยอดบัตรที่ค้างจริง' : 'ยอดจริงในบัญชี') : 'รายจ่าย'} side={momentText(d.at, dayOf(store.now))} />
        <Amount text={d.amt} gold={e.kind === 'income' || e.kind === 'save'} />
        <div class="foot">{warn ? <Message text={warn} warn /> : noting ? <NoteField note={d.note} set={(note) => change({ note })} close={() => setNoting(false)} />
          : <>{'via' in e && e.via === 'card' && <Vias via={d.via} set={(via) => change({ via })} />}<span class="grow" /><WhenTool value={d.at} manual={d.at !== e.at} store={store} set={(at) => change({ at: at ?? e.at })} /><NoteTool note={d.note} open={() => setNoting(true)} /></>}</div>
      </section>
      {options.length > 0 && <div class="tiles" style={{ height: tilesHeight(options.length) }}>{options.sort((a, b) => a.seq - b.seq).map((o) =>
        <button type="button" key={o.id} class={'tile' + (o.name.length > 8 ? ' small' : '')} aria-pressed={d.choice === o.id} ref={o.id === choice ? showOnce : undefined} onClick={() => change({ choice: o.id })}><span>{o.name}</span></button>)}</div>}
    </section>
    <Keypad press={(k) => { setD((x) => ({ ...x, amt: pressKey(x.amt, k) })); setWarn(null); }} />
  </div>;
}
