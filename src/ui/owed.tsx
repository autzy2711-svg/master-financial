import type { Satang } from '../engine/money';
import { formatBaht } from '../engine/money';
import { byTime, type Summary } from '../engine/summary';
import type { Entry, State } from '../engine/types';
import { ChipArt, Dust, WaveArt } from './cardart';
import { Amount, Bar, fitNum, grouped, momentText, typed } from './parts';
import type { Make } from './tiles';

/** แท็บบัตรและออม: เห็นตัวเลขก่อน พิมพ์ยอดแล้วแตะครั้งเดียวจบ ปุ่มบอกผลล่วงหน้าเสมอ */
const payCard: Make = (b) => ({ ...b, kind: 'cardpay' });
const putAside: Make = (b) => ({ ...b, kind: 'save' });
const matchCard: Make = (b) => ({ ...b, kind: 'match', of: 'card' });

/** wave = ปุ่มหลักที่ชวนกด ไม่มี tap = ใช้ตอนนี้ไม่ได้ ข้อความขวาบอกเหตุผล */
const Act = ({ name, sub, tap, wave }: { name: string; sub: string; tap?: (() => void) | false; wave?: string }) =>
  <button type="button" class={'act' + (wave !== undefined && tap ? ' live' + wave : '')} disabled={!tap} onClick={tap || undefined}><b>{name}</b><span class="num">{sub}</span></button>;

interface Acting { s: Summary; /** null = ยังไม่พิมพ์ยอด */ amount: Satang | null; wave: string; save: (make: Make, amount: Satang) => void }

/** slip = ยอดมาจากสลิป เป็นเงินที่จ่ายไปแล้วแน่ จึงไม่มีปุ่มปรับยอด, past = เลือกวันย้อนหลัง ปรับยอดได้เฉพาะยอดตอนนี้ */
export function CardActs({ s, amount, wave, save, slip, past }: Acting & { slip?: boolean; past?: boolean }) {
  const debt = s.cardDebt, over = amount !== null && amount > debt;
  return <div class="acts">{amount === null
    ? <>{debt > 0 && <Act name="จ่ายเต็ม" sub={formatBaht(debt)} wave={wave} tap={() => save(payCard, debt)} />}<p class="hint">ยอดไม่ตรงกับธนาคาร พิมพ์ยอดจริงได้เลย</p></>
    : <>{amount > 0 && <Act name="ชำระเท่านี้" sub={over ? (debt ? 'เกินยอดที่ค้าง' : 'ไม่มียอดค้าง') : amount === debt ? 'จ่ายครบ' : `เหลือค้าง ${formatBaht(debt - amount)}`} wave={wave} tap={!over && (() => save(payCard, amount))} />}
      {slip ? over && <p class="hint">ยอดบัตรในแอปน้อยกว่าจริง ไปปรับให้ตรงก่อน</p>
        : !past && <Act name="ปรับให้ตรง" sub={amount === debt ? 'ตรงกันแล้ว' : `ค้างจริง ${formatBaht(amount)}`} tap={amount !== debt && (() => save(matchCard, amount))} />}</>}</div>;
}

export function SaveActs({ s, amount, wave, save }: Acting) {
  const { missing, goal } = s;
  return <div class="acts">{amount === null
    ? missing > 0 ? <Act name="ออมให้ครบ" sub={formatBaht(missing)} wave={wave} tap={() => save(putAside, missing)} /> : <p class="hint">{goal ? 'ออมเพิ่มได้ พิมพ์ยอดเลย' : 'พิมพ์ยอดที่จะออมได้เลย'}</p>
    : amount > 0 && <Act name="ออมเท่านี้" sub={!goal ? '' : !missing ? 'เกินเป้า' : amount >= missing ? 'ครบเป้า' : `จะขาดอีก ${formatBaht(missing - amount)}`} wave={wave} tap={() => save(putAside, amount)} />}</div>;
}

/** รายการล่าสุดที่ทำให้ยอดบัตรเปลี่ยน ใช้เทียบกับแอปธนาคารว่าตัวเลขสดแค่ไหน */
function lastOnCard(state: State) {
  let any: Entry | undefined, swipe: Entry | undefined;
  for (const e of state.entries.values()) {
    const card = 'via' in e && e.via === 'card';
    if (card && (!swipe || byTime(swipe, e) < 0)) swipe = e;
    if ((card || e.kind === 'cardpay' || (e.kind === 'match' && e.of === 'card')) && (!any || byTime(any, e) < 0)) any = e;
  }
  return { any, swipe };
}

/** ยอดค้างบนหน้าบัตร text = ยอดที่กำลังพิมพ์ */
export function CardFace({ state, s, heading, side, text }: { state: State; s: Summary; heading: string; side: string; text: string | null }) {
  const shown = text === null ? formatBaht(s.cardDebt) : grouped(text), { any, swipe } = lastOnCard(state);
  return <section class="face"><Dust /><h2><span class="grow">{heading}</span>{side && <small>{side}</small>}<WaveArt /></h2>
    <div class="face-value"><ChipArt /><span class={'num' + (text === null && !s.cardDebt ? ' zero' : '')} data-amount style={{ fontSize: `min(${fitNum(shown, 116, 590)}, 92cqh)` }}>{shown}</span></div>
    <div class="face-foot"><span>{any ? `อัปเดตแล้ว ${momentText(any.at, s.today)}` : ''}</span><span>{swipe ? `รูดล่าสุด ${formatBaht(swipe.amount)}` : ''}</span></div></section>;
}

/** ยอดที่ขาดถึงเป้า พิมพ์ยอดแล้วแถบขยับให้เห็นก่อนบันทึก */
export function SaveFace({ s, text, amount }: { s: Summary; text: string | null; amount: Satang }) {
  const { goal, saved, missing } = s;
  return <><Amount text={text ?? typed(missing || saved)} gold={text !== null || !missing} />
    {goal > 0 && <div class="aim"><Bar part={saved + amount} of={goal} tone="gold" /><div><span>ออมแล้ว {formatBaht(saved)}</span><span>เป้า {formatBaht(goal)}</span></div></div>}</>;
}
