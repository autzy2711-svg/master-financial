import { useState } from 'preact/hooks';
import type { Store } from '../data/store';
import type { Moment } from '../engine/dates';
import { findDuplicate } from '../engine/commands';
import { formatBaht, type Satang } from '../engine/money';
import type { BillLine } from '../engine/summary';
import type { Entry, EntryInput, State, Via } from '../engine/types';
import { C, errorText, focusOnce, Icon, momentText, nameOf, newId, tilesHeight } from './parts';

/** ช่องหมวดและช่องรายจ่ายรายเดือน ใช้ร่วมกันระหว่างหน้าบันทึกกับหน้าสลิปรอ */
export type Make = (base: { id: string; at: Moment; amount: Satang; note?: string }) => EntryInput;
type Kind = 'in' | 'pay';
const step = (i: number) => ({ '--i': Math.min(i, 11) });

export const catsOf = (state: State, kind: Kind) => [...state.cats.values()].filter((c) => c.kind === kind && !c.off).sort((a, b) => a.seq - b.seq);

/** รายจ่ายรายเดือนที่ยังกันเงินอยู่ จ่ายครบแล้วหายไป รอบหน้ากลับมาเอง */
export const dueOf = (bills: readonly BillLine[]) => bills.filter((b) => b.held > 0);

/** wave = คลาสชวนกด ว่าง = ยังแตะไม่ได้ผล, due ต่อท้ายหมวดเสมอ หมวดที่จำตำแหน่งได้แล้วจึงไม่ขยับ, fill = แตะตอนยังไม่พิมพ์ เติมยอดที่กันไว้ให้ */
export function CatTiles({ state, kind, via, wave, save, add, due = [], fill }: { state: State; kind: Kind; via: Via; wave: string; save: (m: Make) => void; add: () => void; due?: readonly BillLine[]; fill?: ((v: Satang) => void) | undefined }) {
  const cats = catsOf(state, kind);
  return <div class="tiles" style={{ height: tilesHeight(cats.length + due.length + 1) }}>
    {cats.map((c, i) => <button type="button" key={c.id} style={step(i)} class={'tile' + (c.name.length > 8 ? ' small' : '') + (wave ? ' live' + wave : '')}
      onClick={() => save((b) => kind === 'in' ? { ...b, kind: 'income', cat: c.id } : { ...b, kind: 'expense', cat: c.id, via })}><span>{c.name}</span></button>)}
    {due.map((b, i) => <button type="button" key={b.id} style={step(cats.length + i)} class={'tile' + (b.name.length > 8 ? ' small' : '') + (wave ? ' live' + wave : '')}
      onClick={() => fill ? fill(b.held) : save((e) => ({ ...e, kind: 'bill', plan: b.id, via }))}><span>{b.name}</span><small>{formatBaht(b.held)}</small></button>)}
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
