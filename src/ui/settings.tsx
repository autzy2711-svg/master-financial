import { useState } from 'preact/hooks';
import type { Inbox } from '../data/inbox';
import type { Store } from '../data/store';
import { applyChanges, plan } from '../engine/commands';
import { addDays, cycleStarts, dayOf } from '../engine/dates';
import { formatBaht, parseBaht } from '../engine/money';
import { lastMatch } from '../engine/summary';
import type { State } from '../engine/types';
import { Amount, C, Chip, dayText, focusOnce, FormHead, Heading, Icon, Keypad, Message, momentText, newId, pressKey, typed, useForm, useLive, useRun } from './parts';

type CatKind = 'pay' | 'in';
type View = { of: 'inbox' } | { of: 'day' } | { of: 'bank' } | { of: 'card' } | { of: 'cat'; id: string | null; kind: CatKind };
interface Sub { store: Store; form: (open: boolean) => void; run: ReturnType<typeof useRun>['run']; close: () => void }

/** วันสุดท้ายของรอบนี้และวันแรกของรอบใหม่ คิดจากกฎเดียวกับที่ใช้คำนวณเงิน */
function turnOf(s: State, now: string) {
  const next = cycleStarts(s.settings.rules, dayOf(now)).at(-1)!;
  return { end: dayText(addDays(next, -1)), next: dayText(next) };
}

export function SettingsPage({ store, inbox, form, back }: { store: Store; inbox: Inbox; form: (open: boolean) => void; back: () => void }) {
  useLive(store);
  const [view, setView] = useState<View | null>(null);
  const [kind, setKind] = useState<CatKind>('pay');
  const { run, toast, clear } = useRun(store);
  const s = store.state, sub = { store, form, run, close: () => setView(null) };

  if (view?.of === 'inbox') return <InboxForm inbox={inbox} today={dayOf(store.now)} form={form} close={sub.close} />;
  if (view?.of === 'day') return <DayForm {...sub} />;
  if (view?.of === 'cat') return <CatForm {...sub} id={view.id} kind={view.kind} />;
  if (view) return <OpeningForm {...sub} of={view.of} />;

  const open = (v: View) => () => { clear(); setView(v); };
  const row = (v: View, name: string, val: string | number) => <button type="button" class="link option" onClick={open(v)}><span class="grow">{name}</span><span class="num">{val}</span><Icon name="chevron" size={16} color={C.muted} /></button>;
  const cats = [...s.cats.values()].filter((c) => c.kind === kind).sort((a, b) => a.seq - b.seq);
  const tile = (c: (typeof cats)[number]) => <button type="button" key={c.id} class={'tile' + (c.name.length > 8 ? ' small' : '') + (c.off ? ' off' : ' live')} onClick={open({ of: 'cat', id: c.id, kind })}><span>{c.name}</span></button>;
  const off = cats.filter((c) => c.off);

  return <div class="screen">
    <div class="top back"><button type="button" class="square" aria-label="กลับ" onClick={back}><Icon name="arrow" size={26} /></button><h1 class="grow">ตั้งค่า</h1></div>
    <main class="scroll">
      <section class="band card cats"><div class="row"><h2 class="heading grow">หมวด</h2><Chip on={kind === 'pay'} tap={() => setKind('pay')}>รายจ่าย</Chip><Chip on={kind === 'in'} tap={() => setKind('in')}>รายรับ</Chip></div>
        <div class="grid">{cats.filter((c) => !c.off).map(tile)}<button type="button" class="tile new" aria-label="หมวดใหม่" onClick={open({ of: 'cat', id: null, kind })}><Icon name="add" size={22} color={C.teal} /></button></div>
        {off.length > 0 && <div class="gone"><div class="muted">เลิกใช้แล้ว</div><div class="grid">{off.map(tile)}</div></div>}</section>
      <section class="links">{row({ of: 'day' }, 'เริ่มรอบทุกวันที่', s.settings.rules.at(-1)!.day)}{row({ of: 'bank' }, 'ยอดบัญชีตอนเริ่มใช้', formatBaht(s.settings.openingBank))}{row({ of: 'card' }, 'ยอดบัตรค้างตอนเริ่มใช้', formatBaht(s.settings.openingCard))}{row({ of: 'inbox' }, 'รับสลิปอัตโนมัติ', inbox.linked ? 'เปิด' : 'ปิด')}</section>
    </main>
    {toast}
  </div>;
}

function InboxForm({ inbox, today, form, close }: { inbox: Inbox; today: string; form: (open: boolean) => void; close: () => void }) {
  useForm(form);
  const [text, setText] = useState(''), [warn, setWarn] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const save = async () => {
    if (!text.trim() || busy) return;
    setBusy(true); const bad = await inbox.connect(text); setBusy(false);
    setWarn(bad); if (!bad) setText('');
  };
  return <div class="screen"><section class="main">
    <FormHead title="รับสลิปอัตโนมัติ" close={close} ok={!!text.trim() && !busy} save={save} />
    <form class="band card slim" onSubmit={(e) => { e.preventDefault(); void save(); }}><Heading text={inbox.linked ? 'เชื่อมแล้ว' : 'รหัสเชื่อมต่อ'} side={inbox.linked && inbox.checked ? `เช็กล่าสุด ${momentText(inbox.checked, today)}` : ''} />
      {inbox.linked ? <div class="foot plain">สลิปใหม่จะขึ้นในหน้าบันทึก ให้แตะหมวด</div>
        : <input class="cat-name code" type="password" aria-label="รหัสเชื่อมต่อ" placeholder="แตะค้างแล้ววาง" autocomplete="off" enterkeyhint="done" value={text} onInput={(e) => { setText(e.currentTarget.value); setWarn(null); }} />}</form>
    <div class="preview">{(warn || busy) && <p class={warn ? 'amber' : 'hint'} role="status">{warn ?? 'กำลังเชื่อม'}</p>}
      {inbox.linked && <button type="button" class="retire" onClick={() => inbox.disconnect()}>เลิกเชื่อมต่อ</button>}
      <p class="hint">รับเฉพาะยอดกับวันเวลาผ่านตู้ส่วนตัวของคุณ รูป ชื่อ และเลขบัญชีไม่ออกจากเครื่อง</p></div>
  </section></div>;
}

function DayForm({ store, form, run, close }: Sub) {
  useForm(form);
  const was = store.state.settings.rules.at(-1)!.day;
  const [day, setDay] = useState(was);
  const [warn, setWarn] = useState<string | null>(null);
  // ลองใส่กฎใหม่ในสำเนาแล้วอ่านผล ตัวอย่างจึงตรงกับที่จะเกิดจริงเสมอ
  const cmd = { do: 'setCycleDay', day } as const, r = turnOf(applyChanges(store.state, plan(store.state, cmd, store.now)), store.now);
  const save = async () => { const bad = await run(cmd, `เริ่มรอบทุกวันที่ ${day} แล้ว`); if (bad) setWarn(bad); else close(); };
  return <div class="screen"><section class="main">
    <FormHead title="วันเริ่มรอบ" close={close} ok={day !== was} save={save} />
    <section class="band card total"><Heading text="เริ่มรอบทุกวันที่" /><div class="num big" style={{ fontSize: '100px' }}>{day}</div>
      <div class="month">{Array.from({ length: 31 }, (_, i) => i + 1).map((n) => <button type="button" key={n} class="date" aria-pressed={n === day} onClick={() => { setDay(n); setWarn(null); }}>{n}</button>)}</div></section>
    <div class="preview"><div><span>รอบนี้ถึง {r.end}</span><span>รอบใหม่เริ่ม {r.next}</span></div>{warn ? <p class="amber" role="status">{warn}</p> : day > 28 && <p class="hint">เดือนที่ไม่มีวันนี้ จะเริ่มในวันสุดท้ายของเดือน</p>}</div>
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
    <FormHead title="ยอดตอนเริ่มใช้" close={close} ok={value !== was} save={save} />
    <section class="band card"><Heading text={of === 'bank' ? 'ยอดบัญชีตอนเริ่มใช้' : 'ยอดบัตรค้างตอนเริ่มใช้'} /><Amount text={amt} />
      <div class="foot plain">{warn ? <Message text={warn} warn /> : lastMatch(store.state, of) ? 'ปรับยอดให้ตรงไปแล้ว ค่านี้ไม่เปลี่ยนยอดตอนนี้' : `ยอดก่อนเริ่มลงรายการในแอป (${dayText(store.state.settings.openedOn)})`}</div></section>
  </section><Keypad press={(k) => { setAmt((a) => pressKey(a, k)); setWarn(null); }} /></div>;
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
    <FormHead title={c ? 'แก้ไขหมวด' : kind === 'in' ? 'เพิ่มหมวดรายรับ' : 'เพิ่มหมวดรายจ่าย'} close={close} ok={ok} save={save} />
    <form class="band card slim" onSubmit={(e) => { e.preventDefault(); save(); }}><Heading text="ชื่อหมวด" /><input class="cat-name" aria-label="ชื่อหมวด" placeholder="เช่น กาแฟ" maxLength={30} enterkeyhint="done" autocomplete="off" value={text} ref={c ? undefined : focusOnce} onInput={(e) => { setText(e.currentTarget.value); setWarn(null); }} /></form>
    <div class="preview">{(taken || warn) && <p class="amber" role="status">{taken ? 'มีหมวดนี้แล้ว' : warn}</p>}
      {c && <button type="button" class="retire" onClick={() => act({ do: 'setCategoryOff', id: c.id, off: !c.off }, c.off ? `ใช้ ${c.name} อีกครั้งแล้ว` : `เลิกใช้ ${c.name} แล้ว`)}>{c.off ? 'กลับมาใช้หมวดนี้' : 'เลิกใช้หมวดนี้'}</button>}
      {c && <p class="hint">{c.off ? 'หมวดจะกลับไปขึ้นในหน้าบันทึก' : 'จะไม่ขึ้นในหน้าบันทึก แต่ประวัติเดิมยังอยู่ครบ'}</p>}</div>
  </section></div>;
}
