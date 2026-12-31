import type { Store } from '../data/store';
import { daysBetween } from '../engine/dates';
import { formatBaht } from '../engine/money';
import { summarize } from '../engine/summary';
import { Bar, dayText, Icon, useLive } from './parts';

export function SummaryPage({ store, settings }: { store: Store; settings: () => void }) {
  useLive(store);
  const s = summarize(store.state, store.now), { start, end, daysLeft, length } = s.cycle;
  const { openingBank, openingCard } = store.state.settings;
  const blank = store.state.entries.size === 0 && !openingBank && !openingCard;
  const passed = daysBetween(start, s.today);
  const big = formatBaht(s.leftToday);
  const warn = [s.overToday && `เกินงบวันนี้ ${formatBaht(s.overToday)}`, s.shortfall && `แผนขาด ${formatBaht(s.shortfall)}`].filter(Boolean).join('  ·  ');
  const wait = (l: readonly { waiting: boolean }[]) => (l.some((x) => x.waiting) ? ' · มีรายการรอรายได้' : '');
  const rows: [string, number, boolean?][] = [
    ['ยอดบัญชี', s.bank], ['บิลที่กันไว้' + wait(s.bills), -s.billsHeld], ['บัตรที่ยังไม่ชำระ', -s.cardDebt], ['เงินหลังหักภาระ', s.afterHeld, true],
    ['เป้าออมที่ยังขาด' + wait(s.goals), -s.missing], ['ใช้ได้ตามแผน', s.available, true]];
  const full = s.goal > 0 && s.missing === 0, top = s.byCategory[0]?.amount ?? 1;

  return <div class="screen"><main class="main page">
    <section class="band hero">
      <div class="row"><h1 class="grow">วันนี้เหลือใช้ตามแผน</h1><button type="button" class="square" aria-label="ตั้งค่า" onClick={settings}><Icon name="more" size={24} /></button></div>
      <div class="hero-value"><span class={'num' + (s.leftToday ? '' : ' zero')} style={{ fontSize: `min(${big.length <= 5 ? 132 : big.length <= 6 ? 116 : big.length <= 8 ? 88 : 66}px, ${big.length <= 5 ? 30 : big.length <= 6 ? 26 : big.length <= 8 ? 20 : 15}vw)` }}>{big}</span><span class="unit">บาท</span></div>
      {blank ? <button type="button" class="btn start" onClick={settings}>ใส่ยอดบัญชีตอนเริ่มใช้ก่อน</button> : warn && <div class="amber" role="status">{warn}</div>}
      <div class="days" style={{ gap: length > 40 ? '1px' : '3px' }} role="img" aria-label={`วันที่ ${passed + 1} จาก ${length} วันของรอบ`}>{Array.from({ length }, (_, i) => <span key={i} class={i < passed ? 'past' : i === passed ? 'now' : ''} />)}</div>
      <div class="ends"><span>ใช้แล้ว {formatBaht(s.spentToday)} จาก {formatBaht(s.budgetToday)}</span><span>{daysLeft === 1 ? 'วันสุดท้ายของรอบ' : `อีก ${daysLeft} วัน ถึง ${dayText(end)}`}</span></div>
    </section>
    <section class="band sums">{rows.map(([t, v, strong]) => <div key={t} class={strong ? 'strong' : ''}><span>{t}</span><span class={'num' + (strong && v < 0 ? ' amber' : '')}>{formatBaht(v)}</span></div>)}</section>
    <section class="band part"><h2><span>ออมแล้วรอบนี้</span><span class={'num' + (full ? ' gold' : '')}>{formatBaht(s.saved)}{s.goal > 0 && <small> / {formatBaht(s.goal)}</small>}</span></h2>
      {s.goal > 0 && <Bar part={s.saved} of={s.goal} gold={full} />}</section>
    <section class="band part"><h2><span>ใช้ไปรอบนี้</span><span class="num">{formatBaht(s.spent)}</span></h2>
      {s.byCategory.length > 0 && <div class="cat-rows">{s.byCategory.map((c) => <div class="cat" key={c.key}><span>{c.name}</span><Bar part={c.amount} of={top} /><span class="num">{formatBaht(c.amount)}</span></div>)}</div>}</section>
  </main></div>;
}
