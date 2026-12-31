import { useState } from 'preact/hooks';
import type { Store } from '../data/store';
import { formatBaht, parseBaht, percentOf } from '../engine/money';
import { summarize, type BillLine, type PlanLine } from '../engine/summary';
import { Amount, Bar, C, Chip, dayText, focusOnce, Icon, Keypad, Message, newId, pressKey, typed, useForm, useLive, useRun } from './parts';

type Kind = 'bill' | 'goal';
type Line = PlanLine & Partial<Pick<BillLine, 'held' | 'carried' | 'closed'>>;
const WORD = { bill: 'รายจ่ายประจำ', goal: 'เป้าออม' } as const;

const percent = (v: number) => v / 100 + '% ของรายได้';
/** บอกว่าทำไมยอดที่กันเป็นเท่านี้ เริ่มจากเรื่องที่สำคัญกว่า */
function billNote(b: BillLine): string {
  if (b.closed) return 'ปิดแล้วรอบนี้';
  if (b.carried) return `รวมค้างรอบก่อน ${formatBaht(b.carried)}`;
  if (b.waiting) return percent(b.value);
  if (!b.held) return 'จ่ายครบแล้ว';
  return b.held < b.amount ? `เหลือจาก ${formatBaht(b.amount)}` : b.pct ? percent(b.value) : 'ยังไม่จ่าย';
}

export function PlanPage({ store, form }: { store: Store; form: (open: boolean) => void }) {
  useLive(store);
  const [edit, setEdit] = useState<{ kind: Kind; id: string | null } | null>(null);
  const { run, toast, clear } = useRun(store);
  const s = summarize(store.state, store.now);

  if (edit) {
    const line = (edit.kind === 'bill' ? s.bills : s.goals).find((x) => x.id === edit.id);
    return <PlanForm kind={edit.kind} line={line} income={s.income} form={form} run={run} close={() => setEdit(null)} />;
  }
  const open = (kind: Kind, id: string | null) => () => { clear(); setEdit({ kind, id }); };
  const head = (kind: Kind, total: number) => <div class="group"><h2 class="grow">{WORD[kind]}</h2><span class="num">{formatBaht(total)}</span>
    <button type="button" class="square plus" aria-label={'เพิ่ม' + WORD[kind]} onClick={open(kind, null)}><Icon name="add" size={22} color={C.teal} /></button></div>;
  const row = (kind: Kind, l: PlanLine, note: string, v: number, off: boolean) => <button type="button" class="entry tall" key={l.id} onClick={open(kind, l.id)}>
    <b>{l.name}</b><span class="meta">{note}</span><span class={'num' + (off ? ' muted' : '')}>{l.waiting && !v ? 'รอรายได้' : formatBaht(v)}</span><Icon name="chevron" size={18} color={C.muted} /></button>;
  const full = s.goal > 0 && s.missing === 0;

  return <div class="screen">
    <main class="main" style={{ paddingBottom: 0 }}>
      <div class="row title"><h1 class="grow">วางแผน</h1><span class="muted">รอบ {dayText(s.cycle.start)} – {dayText(s.cycle.end)}</span></div>
      <div class="list">
        <section class="band day">{head('bill', s.billsHeld)}
          {s.bills.map((b) => row('bill', b, billNote(b), b.held, !b.held))}
          {!s.bills.length && <div class="none">ยังไม่มีรายจ่ายประจำ</div>}</section>
        <section class="band day">{head('goal', s.goal)}
          {s.goal > 0 && <div class="saving"><Bar part={s.saved} of={s.goal} gold={full} /><div class="ends"><span>ออมแล้ว {formatBaht(s.saved)}</span><span class={full ? 'gold' : ''}>{full ? 'ครบเป้าแล้ว' : `ยังขาด ${formatBaht(s.missing)}`}</span></div></div>}
          {s.goals.map((g) => row('goal', g, g.pct ? percent(g.value) : 'ต่อรอบ', g.amount, g.waiting))}
          {!s.goals.length && <div class="none">ยังไม่มีเป้าออม</div>}</section>
      </div>
    </main>
    {toast}
  </div>;
}

function PlanForm({ kind, line, income, form, run, close }: { kind: Kind; line: Line | undefined; income: number; form: (open: boolean) => void; run: ReturnType<typeof useRun>['run']; close: () => void }) {
  useForm(form);
  const [d, setD] = useState({ name: line?.name ?? '', amt: line ? typed(line.value) : '0', pct: line?.pct ?? false });
  const [warn, setWarn] = useState<string | null>(null);
  const [id] = useState(() => line?.id ?? newId());
  const change = (o: Partial<typeof d>) => { setD((x) => ({ ...x, ...o })); setWarn(null); };
  // เปอร์เซ็นต์พิมพ์ทศนิยมได้สองตำแหน่งเหมือนเงิน 10.5 จึงเป็น 1050 ส่วนในหมื่นพอดี
  const value = parseBaht(d.amt) ?? 0, name = d.name.trim(), over = d.pct && value > 10_000;
  const ok = !!name && value > 0 && !over && (!line || name !== line.name || value !== line.value || d.pct !== line.pct);
  const act = async (cmd: Parameters<typeof run>[0], text: string) => { const bad = await run(cmd, text); if (bad) setWarn(bad); else close(); };
  const save = () => { if (ok) void (line ? act({ do: 'editPlan', id, name, pct: d.pct, value }, `แก้ ${name} แล้ว`) : act({ do: 'addPlan', id, kind, name, pct: d.pct, value }, `เพิ่ม ${name} แล้ว`)); };
  const note = over ? 'เกิน 100% ไม่ได้' : !d.pct ? (kind === 'bill' ? 'กันเงินไว้ทุกรอบ' : 'เป้าทุกรอบ') : !income ? 'รอรายได้ของรอบนี้ก่อน' : `= ${formatBaht(percentOf(income, value))} จากรายได้ ${formatBaht(income)}`;

  return <div class="screen">
    <section class="main">
      <div class="row head"><button type="button" class="square" aria-label="กลับ" onClick={close}><Icon name="arrow" size={26} /></button><h1 class="grow">{line ? 'แก้ไข' : 'เพิ่ม'}<small>{WORD[kind]}</small></h1>
        {line && <button type="button" class="btn" onClick={() => act({ do: 'removePlan', id }, `ลบ ${line.name} แล้ว`)}><Icon name="trash" size={20} />ลบ</button>}
        <button type="button" class="btn main-action" disabled={!ok} onClick={save}><Icon name="tick" size={20} color={C.ink} />บันทึก</button></div>
      <input class="field calm" aria-label="ชื่อ" placeholder={kind === 'bill' ? 'ชื่อ เช่น ค่าห้อง' : 'ชื่อ เช่น เงินฉุกเฉิน'} maxLength={30} enterkeyhint="done" autocomplete="off" value={d.name} ref={line ? undefined : focusOnce}
        onInput={(e) => change({ name: e.currentTarget.value })} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      <Amount text={d.amt} unit={d.pct ? '%' : 'บาท'} head={<div class="row"><Chip on={!d.pct} tap={() => change({ pct: false })}>บาท</Chip><Chip on={d.pct} tap={() => change({ pct: true })}>% ของรายได้</Chip></div>}>
        <div class={'note ' + (over ? 'amber' : 'muted')}>{note}</div></Amount>
      {warn ? <div class="slot"><Message text={warn} warn /></div>
        : line && kind === 'bill' && !line.closed && (!!line.held || line.pct) && <div class="band closing"><span class="grow">กันไว้รอบนี้ <span class="num">{formatBaht(line.held ?? 0)}</span></span>
          <button type="button" class="btn" onClick={() => act({ do: 'closeBill', id }, `ปิดบิล ${line.name} แล้ว`)}>ปิดบิลรอบนี้</button></div>}
    </section>
    <Keypad last press={(k) => { setD((x) => ({ ...x, amt: pressKey(x.amt, k) })); setWarn(null); }} />
  </div>;
}
