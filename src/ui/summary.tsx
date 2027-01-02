import { useState } from 'preact/hooks';
import type { Waiting } from '../data/inbox';
import type { Store } from '../data/store';
import { formatBaht, parseBaht } from '../engine/money';
import { summarize } from '../engine/summary';
import { Amount, Bar, C, fitNum, FormHead, Heading, Icon, Keypad, Message, newId, pressKey, typed, useForm, useLive, useRun } from './parts';

/** เลขที่มีเครื่องหมายลบนำหน้าเท่านั้นที่เป็นสีแดง */
const minus = (v: number) => (v < 0 ? ' red' : '');

export function SummaryPage({ store, form, slips, go, pick, card }: { store: Store; form: (open: boolean) => void; slips: readonly Waiting[]; go: (tab: 'plan' | 'history' | 'settings') => void; pick: () => void; card: () => void }) {
  useLive(store);
  const [why, setWhy] = useState(false);
  const [fixing, setFixing] = useState(false), { run, toast, clear } = useRun(store);
  const s = summarize(store.state, store.now, slips), { daysLeft } = s.cycle;
  const { openingBank, openingCard } = store.state.settings;
  const blank = store.state.entries.size === 0 && !openingBank && !openingCard;
  const big = formatBaht(s.leftToday);
  const waits = (l: readonly { waiting: boolean }[]) => l.some((x) => x.waiting), wait = (l: readonly { waiting: boolean }[]) => (waits(l) ? ' · มีรายการรอรายได้' : '');
  const rows: [string, number, boolean?][] = [
    ['ยอดบัญชี', s.bank], ...(s.billsHeld || waits(s.bills) ? [['รายจ่ายรายเดือนที่รอจ่าย' + wait(s.bills), -s.billsHeld] as [string, number]] : []), ...(s.card.held ? [[s.card.ready ? 'กันไว้จ่ายบัตร' : 'บัตรที่ยังไม่ชำระ', -s.card.held] as [string, number]] : []),
    ['เงินหลังหักภาระ', s.afterHeld, true], ...(s.missing || waits(s.goals) ? [['เป้าออมที่ยังขาด' + wait(s.goals), -s.missing] as [string, number]] : []), ['ใช้ได้ตามแผน', s.available, true]];
  if (fixing) return <BankForm store={store} bank={s.bank} form={form} run={run} close={() => setFixing(false)} />;
  const chevron = <Icon name="chevron" size={16} color={C.muted} />;

  return <div class="screen">
    <div class="top"><h1>สรุป</h1></div>
    <main class="scroll">
      <section class="band card hero">
        <Heading text="วันนี้ใช้ได้อีก" />
        <div class={'num big' + (s.leftToday ? '' : ' zero')} style={{ fontSize: fitNum(big, 150, 690) }}>{big}</div>
        <Bar part={s.spentToday} of={s.budgetToday} tone={s.overToday ? 'amber' : ''} />
        <div class="ends"><b role="status">{s.overToday ? `เกินงบวันนี้ ${formatBaht(s.overToday)}` : `ใช้ไป ${formatBaht(s.spentToday)} จาก ${formatBaht(s.budgetToday)}`}</b><span>{daysLeft === 1 ? 'วันสุดท้ายของรอบ' : `อีก ${daysLeft} วัน`}</span></div>
        {s.shortfall > 0 && <div class="short amber">เงินไม่พอตามแผน ขาด {formatBaht(s.shortfall)}</div>}
        {slips.length > 0 && <button type="button" class="unsorted" onClick={pick}><span class="grow">หักสลิปรอ {slips.length} ใบแล้ว</span><span class="num">{formatBaht(slips.reduce((a, x) => a + x.amount, 0))}</span>{chevron}</button>}
        {s.card.ready && s.card.plan === null && s.card.old > 0 && <button type="button" class="unsorted" onClick={card}><span class="grow">ยังไม่ได้กันเงินจ่ายบัตร</span>{chevron}</button>}
        {why && <div class="sums">{rows.map(([t, v, strong]) => <div key={t} class={strong ? 'strong' : ''}><span>{t}</span><span class={'num' + minus(v)}>{formatBaht(v)}</span></div>)}</div>}
        {blank ? <button type="button" class="why start" onClick={() => go('settings')}>ใส่ยอดบัญชีตอนเริ่มใช้ก่อน</button>
          : <button type="button" class="why" aria-expanded={why} onClick={() => setWhy(!why)}>{why ? 'ซ่อนที่มา' : 'ยอดนี้มาจากไหน'}</button>}
      </section>
      <section class="links">
        <button type="button" class="link" onClick={() => go('plan')}><span class="grow">ออมแล้ว</span><span><span class={'num' + (s.saved ? ' gold' : '')}>{formatBaht(s.saved)}</span>{s.goal > 0 && <small class="num"> / {formatBaht(s.goal)}</small>}</span>{chevron}</button>
        <button type="button" class="link" onClick={() => go('history')}><span class="grow">ใช้ไปรอบนี้</span><span class="num">{formatBaht(s.spent)}</span>{chevron}</button>
        <button type="button" class="link" onClick={() => go('plan')}><span class="grow">รอจ่าย</span><span class="num">{formatBaht(s.billsHeld + s.card.held)}</span>{chevron}</button>
        <button type="button" class="link" onClick={() => { clear(); setFixing(true); }}><span class="grow">ยอดบัญชี</span><span class={'num' + minus(s.bank)}>{formatBaht(s.bank)}</span>{chevron}</button>
      </section>
    </main>
    {toast}
  </div>;
}

/** พิมพ์ยอดจากแอปธนาคาร ยอดในแอปนับต่อจากตรงนี้ */
function BankForm({ store, bank, form, run, close }: { store: Store; bank: number; form: (open: boolean) => void; run: ReturnType<typeof useRun>['run']; close: () => void }) {
  useForm(form);
  const [amt, setAmt] = useState<string | null>(null), [warn, setWarn] = useState<string | null>(null);
  const value = parseBaht(amt ?? '0') ?? 0, ok = amt !== null && value !== bank;
  const save = async () => { const bad = await run({ do: 'addEntry', entry: { id: newId(), kind: 'match', of: 'bank', at: store.now, amount: value } }, `ยอดบัญชีเป็น ${formatBaht(value)} แล้ว`); if (bad) setWarn(bad); else close(); };
  return <div class="screen"><section class="main">
    <FormHead title="ปรับยอดบัญชี" close={close} ok={ok} save={save} />
    <section class="band card"><Heading text="ยอดจริงในธนาคาร" side={`ในแอป ${formatBaht(bank)}`} /><Amount text={amt ?? typed(Math.max(0, bank))} />
      <div class="foot plain">{warn ? <Message text={warn} warn /> : amt === null ? 'พิมพ์ยอดที่เห็นในแอปธนาคาร' : ok ? `ต่างกัน ${formatBaht(Math.abs(value - bank))} บาท` : 'ตรงกันแล้ว'}</div></section>
  </section><Keypad press={(k) => { setAmt((a) => pressKey(a ?? '0', k)); setWarn(null); }} /></div>;
}
