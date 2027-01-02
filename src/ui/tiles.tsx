import { useState } from 'preact/hooks';
import type { Store } from '../data/store';
import type { Moment } from '../engine/dates';
import { findDuplicate } from '../engine/commands';
import { formatBaht, type Satang } from '../engine/money';
import { summarize } from '../engine/summary';
import type { Entry, EntryInput, State, Via } from '../engine/types';
import { C, errorText, focusOnce, Icon, momentText, nameOf, newId, tilesHeight } from './parts';

/** ช่องหมวดและช่องบิล ใช้ร่วมกันระหว่างหน้าบันทึกกับหน้าสลิปรอ */
export type Make = (base: { id: string; at: Moment; amount: Satang; note?: string }) => EntryInput;
type Kind = 'in' | 'pay';
const step = (i: number) => ({ '--i': Math.min(i, 11) });

export const catsOf = (state: State, kind: Kind) => [...state.cats.values()].filter((c) => c.kind === kind && !c.off).sort((a, b) => a.seq - b.seq);

/** wave = คลาสชวนกด ว่าง = ยังแตะไม่ได้ผล */
export function CatTiles({ state, kind, via, wave, save, add }: { state: State; kind: Kind; via: Via; wave: string; save: (m: Make) => void; add: () => void }) {
  const cats = catsOf(state, kind);
  return <div class="tiles" style={{ height: tilesHeight(cats.length + 1) }}>
    {cats.map((c, i) => <button type="button" key={c.id} style={step(i)} class={'tile' + (c.name.length > 8 ? ' small' : '') + (wave ? ' live' + wave : '')}
      onClick={() => save((b) => kind === 'in' ? { ...b, kind: 'income', cat: c.id } : { ...b, kind: 'expense', cat: c.id, via })}><span>{c.name}</span></button>)}
    <button type="button" class="tile new" aria-label="หมวดใหม่" onClick={add}><Icon name="add" size={22} color={C.muted} /></button></div>;
}

/** ตั้งหมวดใหม่ตรงที่เดียวกับช่องหมวด first = ยังไม่มีหมวดเลย จึงไม่มีปุ่มยกเลิก */
export function NewCategory({ store, kind, first, close, warn }: { store: Store; kind: Kind; first: boolean; close: () => void; warn: (t: string) => void }) {
  const [name, setName] = useState('');
  const taken = [...store.state.cats.values()].some((c) => c.kind === kind && c.name === name.trim());
  async function make() {
    if (!name.trim() || taken) return;
    try { await store.run({ do: 'addCategory', id: newId(), kind, name }); close(); (document.activeElement as HTMLElement | null)?.blur(); }
    catch (e) { warn(errorText(e)); }
  }
  return <form class="naming" onSubmit={(e) => { e.preventDefault(); void make(); }}>
    <input class="field" aria-label="ชื่อหมวด" placeholder={kind === 'in' ? 'ชื่อหมวด เช่น ค่าสอน' : 'ชื่อหมวด เช่น กาแฟ'} maxLength={30} enterkeyhint="done" autocomplete="off" value={name} ref={first ? undefined : focusOnce} onInput={(e) => setName(e.currentTarget.value)} />
    <div class="row">{!first && <button type="button" class="btn quiet" onClick={close}>ยกเลิก</button>}
      <button type="submit" class="btn go" disabled={!name.trim() || taken}>{taken ? 'มีหมวดนี้แล้ว' : first ? 'สร้างหมวดแรก' : 'สร้างหมวด'}</button></div></form>;
}

/** บิลที่กันไว้ ชำระบัตร และโอนออม แตะตอนยังไม่พิมพ์ยอด = เติมยอดที่เหลือให้ตรวจก่อน */
export function DueTiles({ store, via, amount, wave, fill, warn, save, settled }: { store: Store; via: Via; amount: Satang; wave: string; settled: boolean; fill: (v: Satang) => void; warn: (t: string) => void; save: (m: Make) => void }) {
  const s = summarize(store.state, store.now);
  const tap = (left: number, none: string, make: Make) => () => {
    if (amount) return save(make);
    if (settled) return;
    if (left) fill(left); else warn(none);
  };
  const bankOnly = (what: string, go: () => void) => () => (via === 'card' ? warn(`${what}ได้จากธนาคารเท่านั้น`) : go());
  const tiles = [
    ...s.bills.map((b) => ({ id: b.id, name: b.name, sub: b.waiting && !b.held ? 'รอรายได้' : formatBaht(b.held), dim: !b.held, go: tap(b.held, 'บิลนี้ไม่มียอดค้าง พิมพ์ยอดเองได้', (e) => ({ ...e, kind: 'bill', plan: b.id, via })) })),
    { id: 'card', name: 'ชำระบัตร', sub: formatBaht(s.cardDebt), dim: !s.cardDebt, go: bankOnly('ชำระบัตร', () => { if (amount > s.cardDebt) return warn(s.cardDebt ? `เกินยอดบัตรที่ค้าง ${formatBaht(s.cardDebt)} บาท` : 'ไม่มียอดบัตรค้าง'); tap(s.cardDebt, 'ไม่มียอดบัตรค้าง', (e) => ({ ...e, kind: 'cardpay' }))(); }) },
    { id: 'save', name: 'โอนออม', sub: s.goal ? formatBaht(s.missing) : '', dim: !s.missing, go: bankOnly('โอนออม', tap(s.missing, 'พิมพ์ยอดที่โอนออมก่อน', (e) => ({ ...e, kind: 'save' }))) },
  ];
  return <div class="tiles" style={{ height: tilesHeight(tiles.length) }}>{tiles.map((t, i) =>
    <button type="button" key={t.id} style={step(i)} class={'tile live' + wave + (t.name.length > 8 ? ' small' : '') + (t.dim && !amount ? ' dim' : '')} onClick={t.go}><span>{t.name}</span>{t.sub && <small>{t.sub}</small>}</button>)}</div>;
}

// ---- สลิปซ้ำ ----
/** text: = ยังเทียบยอดและเวลากับรายการอื่นด้วย รายการที่พิมพ์เองไปแล้วจึงถูกเตือน */
export const slipRef = (id: string) => 'text:inbox:' + id;
/** apart = ผู้ใช้ยืนยันแล้วว่าเป็นคนละรายการ */
export function clashOf(state: State, slip: { id: string; amount: Satang; at: Moment }, apart: boolean) {
  const hit = findDuplicate(state, { ref: slipRef(slip.id), amount: slip.amount, at: slip.at });
  return hit && (hit.sure || !apart) ? hit : null;
}
export function Clash({ state, hit, today, leave, other }: { state: State; hit: { sure: boolean; entry: Entry }; today: string; leave: () => void; other: () => void }) {
  const e = hit.entry;
  return <div class="clash" role="alert"><div class="row"><Icon name="warn" size={24} color={C.amber} /><span class="grow"><b>{hit.sure ? 'บันทึกสลิปนี้ไปแล้ว' : 'อาจซ้ำกับรายการนี้'}</b><small>{nameOf(state, e)}  {momentText(e.at, today)}</small></span><span class="num">{formatBaht(e.amount)}</span></div>
    <div class="row"><button type="button" class="btn" onClick={leave}>ไม่บันทึกซ้ำ</button>{!hit.sure && <button type="button" class="btn" onClick={other}>คนละรายการ</button>}</div></div>;
}
