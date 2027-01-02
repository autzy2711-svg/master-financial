import { useState } from 'preact/hooks';
import type { Waiting } from '../data/inbox';
import type { Store } from '../data/store';
import { formatBaht } from '../engine/money';
import { summarize } from '../engine/summary';
import { Bar, C, fitNum, Heading, Icon, useLive } from './parts';

/** เลขที่มีเครื่องหมายลบนำหน้าเท่านั้นที่เป็นสีแดง */
const minus = (v: number) => (v < 0 ? ' red' : '');

export function SummaryPage({ store, slips, go, pick }: { store: Store; slips: readonly Waiting[]; go: (tab: 'plan' | 'history' | 'settings') => void; pick: () => void }) {
  useLive(store);
  const [why, setWhy] = useState(false);
  const s = summarize(store.state, store.now), { daysLeft } = s.cycle;
  const { openingBank, openingCard } = store.state.settings;
  const blank = store.state.entries.size === 0 && !openingBank && !openingCard;
  const big = formatBaht(s.leftToday);
  const waits = (l: readonly { waiting: boolean }[]) => l.some((x) => x.waiting), wait = (l: readonly { waiting: boolean }[]) => (waits(l) ? ' · มีรายการรอรายได้' : '');
  const rows: [string, number, boolean?][] = [
    ['ยอดบัญชี', s.bank], ...(s.billsHeld || waits(s.bills) ? [['รายจ่ายรายเดือนที่รอจ่าย' + wait(s.bills), -s.billsHeld] as [string, number]] : []), ...(s.cardDebt ? [['บัตรที่ยังไม่ชำระ', -s.cardDebt] as [string, number]] : []),
    ['เงินหลังหักภาระ', s.afterHeld, true], ...(s.missing || waits(s.goals) ? [['เป้าออมที่ยังขาด' + wait(s.goals), -s.missing] as [string, number]] : []), ['ใช้ได้ตามแผน', s.available, true]];
  const chevron = <Icon name="chevron" size={16} color={C.muted} />;

  return <div class="screen">
    <div class="top"><h1>สรุป</h1><button type="button" class="square gear" aria-label="ตั้งค่า" onClick={() => go('settings')}><Icon name="gear" size={26} color={C.sec} /></button></div>
    <main class="scroll">
      <section class="band card hero">
        <Heading text="วันนี้ใช้ได้อีก" />
        <div class={'num big' + (s.leftToday ? '' : ' zero')} style={{ fontSize: fitNum(big, 150, 690) }}>{big}</div>
        <Bar part={s.spentToday} of={s.budgetToday} tone={s.overToday ? 'amber' : ''} />
        <div class="ends"><b role="status">{s.overToday ? `เกินงบวันนี้ ${formatBaht(s.overToday)}` : `ใช้ไป ${formatBaht(s.spentToday)} จาก ${formatBaht(s.budgetToday)}`}</b><span>{daysLeft === 1 ? 'วันสุดท้ายของรอบ' : `อีก ${daysLeft} วัน`}</span></div>
        {s.shortfall > 0 && <div class="short amber">เงินไม่พอตามแผน ขาด {formatBaht(s.shortfall)}</div>}
        {slips.length > 0 && <button type="button" class="unsorted" onClick={pick}><span class="grow">ยังไม่หักสลิปรอ {slips.length} ใบ</span><span class="num">{formatBaht(slips.reduce((a, x) => a + x.amount, 0))}</span>{chevron}</button>}
        {why && <div class="sums">{rows.map(([t, v, strong]) => <div key={t} class={strong ? 'strong' : ''}><span>{t}</span><span class={'num' + minus(v)}>{formatBaht(v)}</span></div>)}</div>}
        {blank ? <button type="button" class="why start" onClick={() => go('settings')}>ใส่ยอดบัญชีตอนเริ่มใช้ก่อน</button>
          : <button type="button" class="why" aria-expanded={why} onClick={() => setWhy(!why)}>{why ? 'ซ่อนที่มา' : 'ยอดนี้มาจากไหน'}</button>}
      </section>
      <section class="links">
        <button type="button" class="link" onClick={() => go('plan')}><span class="grow">ออมแล้ว</span><span><span class={'num' + (s.saved ? ' gold' : '')}>{formatBaht(s.saved)}</span>{s.goal > 0 && <small class="num"> / {formatBaht(s.goal)}</small>}</span>{chevron}</button>
        <button type="button" class="link" onClick={() => go('history')}><span class="grow">ใช้ไปรอบนี้</span><span class="num">{formatBaht(s.spent)}</span>{chevron}</button>
        <button type="button" class="link" onClick={() => go('plan')}><span class="grow">รอจ่าย</span><span class="num">{formatBaht(s.billsHeld + s.cardDebt)}</span>{chevron}</button>
        <div class="link"><span class="grow">ยอดบัญชี</span><span class={'num' + minus(s.bank)}>{formatBaht(s.bank)}</span></div>
      </section>
    </main>
  </div>;
}
