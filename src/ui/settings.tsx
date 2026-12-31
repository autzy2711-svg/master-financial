import { useState } from 'preact/hooks';
import type { Store } from '../data/store';
import { applyChanges, plan } from '../engine/commands';
import { addDays, cycleOf, cycleStarts, dayOf } from '../engine/dates';
import { formatBaht, parseBaht } from '../engine/money';
import type { State } from '../engine/types';
import { Amount, C, Chip, dayText, focusOnce, Icon, Keypad, Message, newId, pressKey, typed, useForm, useLive, useRun } from './parts';

type CatKind = 'pay' | 'in';
type View = { of: 'day' } | { of: 'bank' } | { of: 'card' } | { of: 'cat'; id: string | null; kind: CatKind };
interface Sub { store: Store; form: (open: boolean) => void; run: ReturnType<typeof useRun>['run']; close: () => void }

/** ช่วงของรอบนี้และรอบถัดไป คิดจากกฎเดียวกับที่ใช้คำนวณเงิน */
function rounds(s: State, now: string) {
  const today = dayOf(now), next = cycleStarts(s.settings.rules, today).at(-1)!, starts = cycleStarts(s.settings.rules, next);
  const span = (a: string, b: string) => `${dayText(a)} – ${dayText(addDays(b, -1))}`;
  return { now: span(cycleOf(starts, today), next), next: span(next, starts.at(-1)!), from: dayText(next) };
}

export function SettingsPage({ store, form, back }: { store: Store; form: (open: boolean) => void; back: () => void }) {
  useLive(store);
  const [view, setView] = useState<View | null>(null);
  const [kind, setKind] = useState<CatKind>('pay');
  const { run, toast, clear } = useRun(store);
  const s = store.state, sub = { store, form, run, close: () => setView(null) };

  if (view?.of === 'day') return <DayForm {...sub} />;
  if (view?.of === 'cat') return <CatForm {...sub} id={view.id} kind={view.kind} />;
  if (view) return <OpeningForm {...sub} of={view.of} />;

  const open = (v: View) => () => { clear(); setView(v); };
  const row = (v: View, name: string, note: string, val: string | number) => <button type="button" class="option" onClick={open(v)}><b class="grow">{name}<small>{note}</small></b><span class="num">{val}</span><Icon name="chevron" size={18} color={C.muted} /></button>;
  const cats = [...s.cats.values()].filter((c) => c.kind === kind).sort((a, b) => a.seq - b.seq);
  const tile = (c: (typeof cats)[number]) => <button type="button" key={c.id} class={'tile plain' + (c.name.length > 8 ? ' small' : '') + (c.off ? ' off' : '')} onClick={open({ of: 'cat', id: c.id, kind })}><span>{c.name}</span></button>;
  const off = cats.filter((c) => c.off);

  return <div class="screen">
    <main class="main" style={{ paddingBottom: 0 }}>
      <div class="row title back"><button type="button" class="square" aria-label="กลับไปหน้าสรุป" onClick={back}><Icon name="arrow" size={26} /></button><h1>ตั้งค่า</h1></div>
      <div class="list">
        <section class="band day">{row({ of: 'day' }, 'เริ่มรอบทุกวันที่', 'รอบนี้ ' + rounds(s, store.now).now, s.settings.rules.at(-1)!.day)}</section>
        <section class="band day">{row({ of: 'bank' }, 'ยอดบัญชีตอนเริ่มใช้', 'ไม่นับเป็นรายรับ', formatBaht(s.settings.openingBank))}{row({ of: 'card' }, 'ยอดบัตรค้างตอนเริ่มใช้', 'ไม่นับเป็นรายจ่าย', formatBaht(s.settings.openingCard))}</section>
        <section class="band cats"><div class="group"><h2 class="grow">หมวด</h2><Chip on={kind === 'pay'} tap={() => setKind('pay')}>รายจ่าย</Chip><Chip on={kind === 'in'} tap={() => setKind('in')}>รายรับ</Chip></div>
          <div class="grid">{cats.filter((c) => !c.off).map(tile)}<button type="button" class="tile new" onClick={open({ of: 'cat', id: null, kind })}><Icon name="add" size={20} color={C.sec} />หมวดใหม่</button></div>
          {off.length > 0 && <><div class="muted caption">เลิกใช้แล้ว ประวัติยังอยู่</div><div class="grid">{off.map(tile)}</div></>}</section>
      </div>
    </main>
    {toast}
  </div>;
}

const Head = ({ title, close, ok, save }: { title: string; close: () => void; ok: boolean; save: () => void }) =>
  <div class="row head"><button type="button" class="square" aria-label="กลับ" onClick={close}><Icon name="arrow" size={26} /></button><h1 class="grow">{title}</h1>
    <button type="button" class="btn main-action" disabled={!ok} onClick={save}><Icon name="tick" size={20} color={C.ink} />บันทึก</button></div>;

function DayForm({ store, form, run, close }: Sub) {
  useForm(form);
  const was = store.state.settings.rules.at(-1)!.day;
  const [day, setDay] = useState(was);
  const [warn, setWarn] = useState<string | null>(null);
  // ลองใส่กฎใหม่ในสำเนาแล้วอ่านผล ตัวอย่างจึงตรงกับที่จะเกิดจริงเสมอ
  const cmd = { do: 'setCycleDay', day } as const, r = rounds(applyChanges(store.state, plan(store.state, cmd, store.now)), store.now);
  const save = async () => { const bad = await run(cmd, `เริ่มรอบทุกวันที่ ${day} แล้ว`); if (bad) setWarn(bad); else close(); };
  return <div class="screen"><section class="main">
    <Head title="วันเริ่มรอบ" close={close} ok={day !== was} save={save} />
    <div class="month">{Array.from({ length: 31 }, (_, i) => i + 1).map((n) => <button type="button" key={n} class="date" aria-pressed={n === day} onClick={() => { setDay(n); setWarn(null); }}>{n}</button>)}</div>
    <div class="band preview">{([['รอบนี้', r.now], ['รอบถัดไป', r.next], ['กันบิลรอบใหม่', r.from]] as const).map(([t, v]) => <div key={t}><span class="muted">{t}</span><b>{v}</b></div>)}</div>
    {warn ? <div class="slot"><Message text={warn} warn /></div> : day > 28 && <p class="muted hint">เดือนที่ไม่มีวันนี้ จะเริ่มรอบในวันสุดท้ายของเดือน</p>}
  </section></div>;
}

function OpeningForm({ store, form, run, close, of }: Sub & { of: 'bank' | 'card' }) {
  useForm(form);
  const { openingBank, openingCard } = store.state.settings, was = of === 'bank' ? openingBank : openingCard;
  const [amt, setAmt] = useState(typed(was));
  const [warn, setWarn] = useState<string | null>(null);
  const value = parseBaht(amt) ?? 0;
  const save = async () => {
    const bad = await run({ do: 'setOpening', bank: of === 'bank' ? value : openingBank, card: of === 'card' ? value : openingCard }, 'แก้ยอดตั้งต้นแล้ว');
    if (bad) setWarn(bad); else close();
  };
  return <div class="screen"><section class="main">
    <Head title={of === 'bank' ? 'ยอดบัญชีตอนเริ่มใช้' : 'ยอดบัตรค้างตอนเริ่มใช้'} close={close} ok={value !== was} save={save} />
    <Amount text={amt}><div class="note muted">ยอดก่อนเริ่มลงรายการในแอป ({dayText(store.state.settings.openedOn)})</div></Amount>
    {warn && <div class="slot"><Message text={warn} warn /></div>}
  </section><Keypad last press={(k) => { setAmt((a) => pressKey(a, k)); setWarn(null); }} /></div>;
}

function CatForm({ store, form, run, close, id, kind }: Sub & { id: string | null; kind: CatKind }) {
  useForm(form);
  const c = id ? store.state.cats.get(id) : undefined;
  const [text, setText] = useState(c?.name ?? '');
  const [warn, setWarn] = useState<string | null>(null);
  const [fresh] = useState(newId);
  const name = text.trim(), taken = [...store.state.cats.values()].some((x) => x.kind === kind && x.id !== id && x.name === name);
  const ok = !!name && !taken && name !== c?.name;
  const act = async (cmd: Parameters<typeof run>[0], done: string) => { const bad = await run(cmd, done); if (bad) setWarn(bad); else close(); };
  const save = () => { if (ok) void (c ? act({ do: 'renameCategory', id: c.id, name }, `เปลี่ยนชื่อเป็น ${name} แล้ว`) : act({ do: 'addCategory', id: fresh, kind, name }, `เพิ่มหมวด ${name} แล้ว`)); };
  return <div class="screen"><section class="main">
    <Head title={c ? 'แก้ไขหมวด' : kind === 'in' ? 'เพิ่มหมวดรายรับ' : 'เพิ่มหมวดรายจ่าย'} close={close} ok={ok} save={save} />
    <form onSubmit={(e) => { e.preventDefault(); save(); }}><input class="field calm" aria-label="ชื่อหมวด" placeholder="ชื่อหมวด" maxLength={30} enterkeyhint="done" autocomplete="off" value={text} ref={c ? undefined : focusOnce} onInput={(e) => { setText(e.currentTarget.value); setWarn(null); }} /></form>
    {(taken || warn) && <p class="amber hint" role="status">{taken ? 'มีหมวดนี้แล้ว' : warn}</p>}
    {c && <button type="button" class="btn wide" onClick={() => act({ do: 'setCategoryOff', id: c.id, off: !c.off }, c.off ? `ใช้ ${c.name} อีกครั้งแล้ว` : `เลิกใช้ ${c.name} แล้ว`)}>{c.off ? 'ใช้หมวดนี้อีกครั้ง' : 'เลิกใช้หมวดนี้'}</button>}
    {c && !c.off && <p class="muted hint">จะไม่ขึ้นในหน้าบันทึก แต่ประวัติเดิมยังอยู่ครบ</p>}
  </section></div>;
}
