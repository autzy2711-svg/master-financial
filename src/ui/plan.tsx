import { useState } from 'preact/hooks';
import type { Store } from '../data/store';
import { formatBaht, parseBaht, percentOf } from '../engine/money';
import { cycleReport, summarize, type BillLine, type PlanLine } from '../engine/summary';
import { Amount, Bar, C, Chip, dayText, fitNum, focusOnce, FormHead, Heading, Icon, Keypad, Message, newId, pressKey, typed, useForm, useLive, useRun } from './parts';

type Kind = 'bill' | 'goal';
type Line = PlanLine & Partial<Pick<BillLine, 'held' | 'carried' | 'closed'>>;
const WORD = { bill: 'รายจ่ายรายเดือน', goal: 'เป้าออม' } as const;

const percent = (v: number) => v / 100 + '% ของรายได้';
/** สั้นที่สุดที่บอกว่ารายการนี้อยู่ตรงไหน เริ่มจากเรื่องที่สำคัญกว่า */
function billNote(b: BillLine, paid: number): string {
  if (b.closed) return 'เลิกกันเงินแล้ว';
  if (b.carried) return `ค้างรอบก่อน ${formatBaht(b.carried)}`;
  if (b.waiting) return percent(b.value);
  if (!b.held) return 'จ่ายแล้ว';
  return paid ? `เหลือ ${formatBaht(b.held)}` : b.pct ? percent(b.value) : '';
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
  // ยอดของแต่ละแถว = ที่จ่ายไปแล้วในรอบนี้ + ที่ยังกันไว้ ผลรวมจึงเท่ากับยอดใหญ่เสมอ
  const paidOf = new Map(cycleReport(store.state, s.cycle.start, s.cycle.end).byCategory.map((c) => [c.key, c.amount]));
  const bills = s.bills.map((b) => ({ b, paid: paidOf.get('bill:' + b.id) ?? 0 }));
  const paid = bills.reduce((a, x) => a + x.paid, 0), need = formatBaht(paid + s.billsHeld);
  const full = s.goal > 0 && s.missing === 0;

  return <div class="screen">
    <div class="top"><h1>วางแผน</h1><span class="muted">{dayText(s.cycle.start)} – {dayText(s.cycle.end)}</span></div>
    <main class="scroll">
      <section class="band card total">
        <Heading text={WORD.bill} />
        <div class="num big" style={{ fontSize: fitNum(need, 100, 700) }}>{need}</div>
        <div>
          {paid > 0 && <div class="flows"><span>จ่ายแล้ว {formatBaht(paid)}</span><b>{s.billsHeld ? 'เหลือ ' + formatBaht(s.billsHeld) : 'จ่ายครบแล้ว'}</b></div>}
          <div class="bills">{bills.map(({ b, paid }) => { const done = !b.held && !b.waiting; return <button type="button" class={'entry' + (done ? ' done' : '')} key={b.id} onClick={open('bill', b.id)}>
            <Icon name={done ? 'disc' : 'ring'} size={20} color={C.muted} /><b>{b.name}</b><span class="meta">{billNote(b, paid)}</span><span class="num">{b.waiting && !b.held && !paid ? 'รอรายได้' : formatBaht(b.held + paid)}</span></button>; })}
            {!bills.length && <div class="none">ยังไม่มีรายจ่ายรายเดือน</div>}</div>
          <button type="button" class="more-row" onClick={open('bill', null)}><Icon name="add" size={20} color={C.teal} />เพิ่มรายจ่ายรายเดือน</button>
        </div>
      </section>
      {s.goals.length > 0 && <section class="goals">
        <h2><span class="grow">เป้าออม</span><span class="num">{formatBaht(s.goal)}</span></h2>
        {s.goal > 0 && <div class="saving"><Bar part={s.saved} of={s.goal} tone="gold" /><span>ออมแล้ว <b class="gold">{formatBaht(s.saved)}</b>  {full ? 'ครบเป้าแล้ว' : `ขาดอีก ${formatBaht(s.missing)}`}</span></div>}
        {s.goals.map((g) => <button type="button" class="entry" key={g.id} onClick={open('goal', g.id)}><b>{g.name}</b><span class="meta">{g.pct ? percent(g.value) : ''}</span><span class="num">{g.waiting ? 'รอรายได้' : formatBaht(g.amount)}</span></button>)}
      </section>}
      <button type="button" class={'ghost' + (s.goals.length ? ' next' : '')} onClick={open('goal', null)}><Icon name="add" size={20} color={C.muted} />{s.goals.length ? 'เพิ่มเป้าออม' : 'ตั้งเป้าออม'}</button>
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
  const note = over ? 'เกิน 100% ไม่ได้' : !d.pct ? 'ทุกรอบ' : !income ? 'รอรายได้ของรอบนี้' : `= ${formatBaht(percentOf(income, value))} บาท`;

  return <div class="screen">
    <section class="main">
      <FormHead title={(line ? '' : 'เพิ่ม') + WORD[kind]} close={close} ok={ok} save={save} remove={line && { label: 'ลบแผนนี้', act: () => void act({ do: 'removePlan', id }, `ลบ ${line.name} แล้ว`) }} />
      <section class="band card">
        <input class="card-name" aria-label="ชื่อ" placeholder={kind === 'bill' ? 'ชื่อ เช่น ค่าห้อง' : 'ชื่อ เช่น เงินฉุกเฉิน'} maxLength={30} enterkeyhint="done" autocomplete="off" value={d.name} ref={line ? undefined : focusOnce}
          onInput={(e) => change({ name: e.currentTarget.value })} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        <Amount text={d.amt} unit={d.pct ? '%' : 'บาท'} />
        <div class="foot">{warn ? <Message text={warn} warn /> : <><Chip on={!d.pct} tap={() => change({ pct: false })}>บาท</Chip><Chip on={d.pct} tap={() => change({ pct: true })}>% ของรายได้</Chip><span class={'grow note' + (over ? ' amber' : '')}>{note}</span></>}</div>
      </section>
      {line && kind === 'bill' && !line.closed && (!!line.held || line.pct) && <div class="closing"><span class="grow">ยังกันเงินไว้ {formatBaht(line.held ?? 0)}</span>
        <button type="button" onClick={() => act({ do: 'closeBill', id }, `เลิกกันเงิน ${line.name} แล้ว`)}>ไม่ต้องกันแล้ว</button></div>}
    </section>
    <Keypad press={(k) => { setD((x) => ({ ...x, amt: pressKey(x.amt, k) })); setWarn(null); }} />
  </div>;
}
