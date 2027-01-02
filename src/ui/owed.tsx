import type { ComponentChildren } from 'preact';
import type { Satang } from '../engine/money';
import { formatBaht } from '../engine/money';
import { dayOf, daysBetween } from '../engine/dates';
import { byTime, type Summary } from '../engine/summary';
import type { Entry, State } from '../engine/types';
import { ChipArt, Dust, WaveArt } from './cardart';
import { Amount, Bar, C, fitNum, grouped, Icon, momentText, typed } from './parts';
import type { Make } from './tiles';

/** พิมพ์ยอดแล้วแตะครั้งเดียวจบ ปุ่มบอกผลล่วงหน้าเสมอ */
const payCard: Make = (b) => ({ ...b, kind: 'cardpay' });
const putAside: Make = (b) => ({ ...b, kind: 'save' });
const matchCard: Make = (b) => ({ ...b, kind: 'match', of: 'card' });
const startCard: Make = (b) => ({ ...b, kind: 'match', of: 'card', start: true });

/** wave = ปุ่มหลักที่ชวนกด ไม่มี tap = ใช้ตอนนี้ไม่ได้ ข้อความขวาบอกเหตุผล */
const Act = ({ name, sub, tap, wave }: { name: string; sub: string; tap?: (() => void) | false; wave?: string }) =>
  <button type="button" class={'act' + (wave !== undefined && tap ? ' live' + wave : '')} disabled={!tap} onClick={tap || undefined}><b>{name}</b><span class="num">{sub}</span></button>;

interface Acting { s: Summary; /** null = ยังไม่พิมพ์ยอด */ amount: Satang | null; wave: string; save: (make: Make, amount: Satang) => void }

/** ชำระบัตรจากสลิป เงินออกไปแล้วแน่ ยอดในแอปน้อยกว่าจึงแปลว่ายังไม่ได้อัปเดต */
export function CardActs({ s, amount, wave, save }: Acting) {
  const debt = s.cardDebt, v = amount ?? 0, over = v > debt;
  return <div class="acts"><Act name="จ่ายบัตร" sub={over ? 'เกินยอดในแอป' : `เหลือหนี้ ${formatBaht(debt - v)}`} wave={wave} tap={!over && (() => save(payCard, v))} />
    {over && <p class="hint">ไปอัปเดตยอดในแท็บบัตรก่อน</p>}</div>;
}

export function SaveActs({ s, amount, wave, save }: Acting) {
  const { missing, goal } = s;
  return <div class="acts">{amount === null
    ? missing > 0 ? <Act name="ออมให้ครบ" sub={formatBaht(missing)} wave={wave} tap={() => save(putAside, missing)} /> : <p class="hint">{goal ? 'ออมเพิ่มได้ พิมพ์ยอดเลย' : 'พิมพ์ยอดที่จะออมได้เลย'}</p>
    : amount > 0 && <Act name="ออมเท่านี้" sub={!goal ? '' : !missing ? 'เกินเป้า' : amount >= missing ? 'ครบเป้า' : `จะขาดอีก ${formatBaht(missing - amount)}`} wave={wave} tap={() => save(putAside, amount)} />}</div>;
}

// ---- แท็บบัตร: เห็นครบ 5 ขั้น แอปชี้ขั้นที่ต้องทำตอนนี้ แป้นขึ้นเมื่อแตะขั้นที่ต้องพิมพ์ยอด ----
export type Ask = 'set' | 'plan' | 'fix' | 'pay';
const ASKS: Record<Ask, { n: number; head: string; guide: string }> = {
  set: { n: 1, head: 'ยอดค้างใน K PLUS', guide: 'พิมพ์ยอดค้างทั้งหมด' }, plan: { n: 2, head: 'เดือนนี้จะจ่าย', guide: 'พิมพ์ยอดที่ตั้งใจจ่าย' },
  fix: { n: 4, head: 'ยอดล่าสุด', guide: 'พิมพ์ให้เท่ากับใน K PLUS' }, pay: { n: 5, head: 'ยอดที่จ่ายไป', guide: 'ใส่ยอดที่โอนไป' },
};
/** เกินนี้แล้วชวนให้เช็กยอดกับธนาคาร */
const STALE_DAYS = 6;
/** ขั้นที่ต้องถามยอดล่วงหน้าเติมให้ เลขแรกที่พิมพ์จะแทนที่ */
export const askFill = (s: Summary, ask: Ask): Satang => (ask === 'set' ? s.cardDebt : ask === 'plan' ? s.card.plan ?? 0 : ask === 'pay' ? s.card.due : 0);

/** กี่วันแล้วที่ไม่ได้เทียบยอดกับธนาคาร การจ่ายบัตรไม่นับ เพราะไม่ได้ยืนยันยอดที่เหลือ */
function checkedAgo(state: State, today: string): number {
  let last = '';
  for (const e of state.entries.values()) if (e.kind === 'match' && e.of === 'card' && e.at > last) last = e.at;
  return last ? daysBetween(dayOf(last), today) : 0;
}

/** ยอดรูดล่าสุดที่เข้ามาเอง ใช้ดูว่าแจ้งเตือนยังส่งมาครบไหม */
function lastSwipe(state: State, today: string): string {
  let last: Entry | undefined;
  for (const e of state.entries.values()) if (e.kind === 'swipe' && (!last || byTime(last, e) < 0)) last = e;
  return last ? `รูดล่าสุด ${formatBaht(last.amount)} ${momentText(last.at, today)}` : 'ไม่ต้องบันทึก';
}

const Node = ({ n, on, ok }: { n: number; on?: boolean; ok?: boolean }) => <span class={'node num' + (on ? ' on' : '')}>{ok ? <Icon name="tick" size={20} color={C.teal} /> : n}</span>;

/** slip = สลิปที่กำลังจะลงเป็นการจ่ายบัตร, waiting = จำนวนสลิปที่ยังไม่ได้เลือก */
export function CardSteps({ state, s, slip, waiting, ask, pay, pick }: { state: State; s: Summary; slip: Satang | null; waiting: number; ask: (a: Ask) => void; pay: () => void; pick: () => void }) {
  const { ready, old, plan, due } = s.card, ago = checkedAgo(state, s.today), over = slip !== null && slip > s.cardDebt;
  const now = !ready ? 1 : slip !== null ? (over ? 4 : 5) : plan === null && old > 0 ? 2 : ago > STALE_DAYS ? 4 : 3;
  const list: [string, string, (() => void) | false, boolean?][] = [
    ['ตั้งยอดบัตร', ready ? 'ตั้งแล้ว' : 'ครั้งเดียว ดูจาก K PLUS', !ready && (() => ask('set')), ready],
    ['เดือนนี้จะจ่ายเท่าไร', plan === null ? (ready && !old ? 'ยังไม่มีหนี้เดิม' : 'กันเงินไว้ให้ก่อน') : due ? `กันไว้ ${formatBaht(due)}` : plan ? 'จ่ายครบแล้ว' : 'เดือนนี้ไม่จ่าย', ready && (old > 0 || plan !== null) && (() => ask('plan')), plan !== null],
    ['รูดใช้ตามปกติ', lastSwipe(state, s.today), false],
    ['อัปเดตยอด', over && ready ? 'สลิปมากกว่ายอดในแอป อัปเดตก่อน' : !ready ? 'ดูยอดล่าสุดจาก K PLUS' : ago > STALE_DAYS ? `ไม่ได้เช็ก ${ago} วัน` : ago > 1 ? `เช็กเมื่อ ${ago} วันก่อน` : ago ? 'เช็กเมื่อวาน' : 'เช็กแล้ววันนี้', ready && (() => ask('fix'))],
    slip !== null ? [`จ่ายบัตร ${formatBaht(slip)}`, over || !ready ? 'เจอสลิปแล้ว' : 'เจอสลิปแล้ว แตะเพื่อบันทึก', ready && !over && pay] : ['จ่ายบัตร', waiting ? `มีสลิปรอ ${waiting} ใบ แตะเพื่อเลือก` : 'โอนแล้วสลิปขึ้นตรงนี้', ready && (waiting ? pick : s.cardDebt > 0 && (() => ask('pay')))],
  ];
  return <div class="steps">{list.map(([name, sub, tap, ok], i) => { const on = i + 1 === now;
    return <button type="button" key={i} class={'step' + (on ? ' on' + (tap ? ' invite-a' : '') : '')} style={{ '--i': 0 }} aria-current={on ? 'step' : undefined} disabled={!tap} onClick={tap || undefined}>
      <Node n={i + 1} on={on} ok={!!ok} /><span class="grow"><b>{name}</b><small>{sub}</small></span>{tap && !on && <Icon name="chevron" size={16} color={C.muted} />}</button>; })}</div>;
}

/** พิมพ์ยอดของขั้นเดียว ปุ่มเดียว บอกผลก่อนแตะ */
export function CardAsk({ s, ask, amount, wave, save, plan }: Acting & { ask: Ask; plan: (v: Satang) => void }) {
  const debt = s.cardDebt, { paid } = s.card, none = amount === null, v = amount ?? 0;
  const left = (out: Satang) => `เหลือหนี้ ${formatBaht(Math.max(0, debt - out))}`;
  return <div class="acts">{ask === 'set' ? <Act name={v ? 'ตั้งยอดบัตร' : 'ไม่มียอดค้าง'} sub={v ? formatBaht(v) : 'เริ่มที่ 0'} wave={wave} tap={() => save(startCard, v)} />
    : ask === 'plan' ? none ? <><Act name="จ่ายทั้งหมด" sub={formatBaht(debt)} tap={() => plan(paid + debt)} /><Act name="เดือนนี้ไม่จ่าย" sub="" tap={() => plan(0)} /></>
      : <Act name={v ? 'กันเงินไว้จ่าย' : 'เดือนนี้ไม่จ่าย'} sub={v - paid > debt ? 'เกินยอดที่ค้าง' : left(Math.max(0, v - paid))} wave={wave} tap={v - paid <= debt && (() => plan(v))} />
      : ask === 'fix' ? none ? <Act name="ยังเท่าเดิม" sub={formatBaht(debt)} tap={() => save(matchCard, debt)} />
        : <Act name="อัปเดตยอด" sub={v === debt ? 'ตรงกันแล้ว' : `${v > debt ? 'เพิ่มขึ้น' : 'ลดลง'} ${formatBaht(Math.abs(v - debt))}`} wave={wave} tap={() => save(matchCard, v)} />
        : none ? <Act name="จ่ายเต็ม" sub={formatBaht(debt)} tap={() => save(payCard, debt)} />
          : v > 0 && <Act name="บันทึกว่าจ่ายแล้ว" sub={v > debt ? 'เกินยอดที่ค้าง' : left(v)} wave={wave} tap={v <= debt && (() => save(payCard, v))} />}</div>;
}

export const AskGuide = ({ ask, close, children }: { ask: Ask; close: () => void; children?: ComponentChildren }) =>
  <><Node n={ASKS[ask].n} on /><b class="grow">{ASKS[ask].guide}</b>{children}<button type="button" class="quit" onClick={close}>ยกเลิก</button></>;

/** หนี้ทั้งหมดบนหน้าบัตร text = ยอดที่กำลังพิมพ์ในขั้นนั้น */
export function CardFace({ s, ask, text, stamp }: { s: Summary; ask: Ask | null; text: string; stamp: string }) {
  const { ready, old, fresh, paid } = s.card, shown = ask ? grouped(text) : formatBaht(s.cardDebt);
  const side = stamp || (ask === 'plan' && paid ? `จ่ายแล้ว ${formatBaht(paid)}` : ask && ask !== 'set' ? `หนี้ทั้งหมด ${formatBaht(s.cardDebt)}` : '');
  return <section class="face"><Dust /><h2><span class="grow">{ask ? ASKS[ask].head : 'หนี้บัตรทั้งหมด'}</span>{side && <small>{side}</small>}<WaveArt /></h2>
    <div class="face-value"><ChipArt /><span class={'num' + (/[1-9]/.test(shown) ? '' : ' zero')} data-amount style={{ fontSize: `min(${fitNum(shown, 116, 590)}, 92cqh)` }}>{shown}</span></div>
    <div class="face-foot">{ready && <><span>หนี้เดิม {formatBaht(old)}</span><span>เพิ่มรอบนี้ {formatBaht(fresh)}</span></>}</div></section>;
}

/** ยอดที่ขาดถึงเป้า พิมพ์ยอดแล้วแถบขยับให้เห็นก่อนบันทึก */
export function SaveFace({ s, text, amount }: { s: Summary; text: string | null; amount: Satang }) {
  const { goal, saved, missing } = s;
  return <><Amount text={text ?? typed(missing || saved)} gold={text !== null || !missing} />
    {goal > 0 && <div class="aim"><Bar part={saved + amount} of={goal} tone="gold" /><div><span>ออมแล้ว {formatBaht(saved)}</span><span>เป้า {formatBaht(goal)}</span></div></div>}</>;
}
