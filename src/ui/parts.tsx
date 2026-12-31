import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Receipt, Store } from '../data/store';
import { addDays, dayOf, type Day, type Moment } from '../engine/dates';
import { RuleError, type Entry, type State } from '../engine/types';
import glyphs from './glyphs.json';

const SHADE: Record<string, string> = { '#EAF0EF': '#B8C5C2', '#22C4B5': '#178A80', '#8FA09C': '#4E5C59', '#D6AE62': '#8F7543', '#B8C5C2': '#7A8985', '#33413E': '#25302D' };
export const C = { text: '#EAF0EF', sec: '#B8C5C2', muted: '#8FA09C', teal: '#22C4B5', amber: '#D6AE62', ink: '#07110F', faint: '#33413E' };

const paths = new Map<string, [string, string, number, number]>();
function pathOf(name: keyof typeof glyphs) {
  const hit = paths.get(name);
  if (hit) return hit;
  const rows = glyphs[name], out = { H: '', M: '' };
  rows.forEach((r, y) => { for (const m of r.matchAll(/H+|M+/g)) out[m[0][0] as 'H' | 'M'] += `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`; });
  const made: [string, string, number, number] = [out.H, out.M, rows[0]!.length, rows.length];
  paths.set(name, made);
  return made;
}

export function Icon({ name, size, color = C.text }: { name: keyof typeof glyphs; size: number; color?: string }) {
  const [h, m, w, t] = pathOf(name);
  return <svg width={size} height={size} viewBox={`0 0 ${w} ${t}`} shape-rendering="crispEdges" aria-hidden="true"><path fill={color} d={h} />{m && <path fill={SHADE[color] ?? color} d={m} />}</svg>;
}

export const Chip = ({ on, tap, children }: { on: boolean; tap: () => void; children: ComponentChildren }) => <button type="button" class="chip" aria-pressed={on} onClick={tap}>{children}</button>;

// ---- ยอดเงินบนแป้น เก็บเป็นข้อความ แปลงเป็นสตางค์ตอนบันทึก ----
export function pressKey(a: string, k: string): string {
  if (k === 'del') return a.length > 1 ? a.slice(0, -1) : '0';
  if (k === '.') return a.includes('.') ? a : a + '.';
  const [whole, dec] = a.split('.') as [string, string | undefined];
  if (dec !== undefined ? dec.length >= 2 : whole.length >= 7) return a;
  return a === '0' ? k : a + k;
}
export const typed = (satang: number): string => String(Math.floor(satang / 100)) + (satang % 100 ? '.' + String(satang % 100).padStart(2, '0') : '');

/** 1234.5 → 1,234.5 คงจุดที่เพิ่งพิมพ์ไว้ */
export const grouped = (text: string): string => { const [whole, dec] = text.split('.') as [string, string | undefined]; return Number(whole).toLocaleString('en-US') + (dec === undefined ? '' : '.' + dec); };

const SIZES = [132, 132, 132, 132, 132, 124, 108, 90, 82, 74, 66, 60, 56];
export function Amount({ text, tight, unit = 'บาท', head, children }: { text: string; tight?: boolean; unit?: string; head?: ComponentChildren; children?: ComponentChildren }) {
  const shown = grouped(text);
  const size = Math.min(SIZES[Math.min(shown.length, 12)]!, tight ? 96 : 132);
  return <div class={'band amount' + (head ? ' headed' : '')}>
    {head}
    <div class="amount-value" aria-live="off"><span class={'num' + (/[1-9]/.test(text) ? '' : ' zero')} data-amount style={{ fontSize: `min(${size}px, ${(size / 4.3).toFixed(1)}vw, 98cqh)` }}>{shown}</span><span class="unit">{unit}</span></div>
    {children}
  </div>;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'];
/** ลงเลขตั้งแต่นิ้วแตะ ไม่รอยกนิ้ว พิมพ์เร็วหรือใช้สองนิ้วจึงไม่ตกหล่น */
export function Keypad({ press, last }: { press: (k: string) => void; last?: boolean }) {
  return <section class={'keypad' + (last ? ' last' : '')}>{KEYS.map((k) =>
    <button type="button" key={k} class={'key' + (k === '.' ? ' point' : '')} aria-label={k === 'del' ? 'ลบตัวเลข' : k === '.' ? 'จุดทศนิยม' : k}
      onPointerDown={(e) => { if (e.button === 0) press(k); }} onClick={(e) => { if (e.detail === 0) press(k); }}>{k === 'del' ? <Icon name="backspace" size={26} /> : k}</button>)}</section>;
}

/** ช่องหมวดสูงสองแถว ถ้ามากกว่านั้นเป็นสามแถว และเผยแถวที่สี่ให้รู้ว่าเลื่อนได้ */
export const tilesHeight = (count: number): string => (count <= 8 ? '132px' : count <= 12 ? '202px' : '224px');

export const nameOf = (s: State, e: Entry) => e.kind === 'income' || e.kind === 'expense' ? s.cats.get(e.cat)!.name : e.kind === 'bill' ? s.plans.get(e.plan)!.name : e.kind === 'cardpay' ? 'ชำระบัตร' : 'โอนออม';

// ---- วันเวลา ----
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const dayText = (d: Day) => `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]}`;
export const dayName = (d: Day, today: Day) => (d === today ? 'วันนี้' : d === addDays(today, -1) ? 'เมื่อวาน' : '');
export const momentText = (m: Moment, today: Day) => (dayName(dayOf(m), today) || dayText(dayOf(m))) + ' ' + m.slice(11);

export function WhenTool({ value, manual, store, set }: { value: Moment; manual: boolean; store: Store; set: (m: Moment | null) => void }) {
  return <label class={'tool' + (manual ? ' set' : '')}><Icon name="calendar" size={20} color={C.muted} /><span>{momentText(value, dayOf(store.now))}</span>
    <input type="datetime-local" aria-label="วันเวลา" value={value} min={store.state.settings.openedOn + 'T00:00'} max={store.now}
      onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* iOS เปิดเองอยู่แล้ว */ } }} onChange={(e) => set(e.currentTarget.value.slice(0, 16) || null)} /></label>;
}

export const NoteTool = ({ note, open }: { note: string; open: () => void }) =>
  <button type="button" class={'tool' + (note ? ' set' : '')} onClick={open}><Icon name="note" size={20} color={C.muted} /><span>{note || 'หมายเหตุ'}</span></button>;

export function NoteField({ note, set, close }: { note: string; set: (t: string) => void; close: () => void }) {
  return <form class="slot grow" onSubmit={(e) => { e.preventDefault(); close(); }}>
    <input class="field" style={{ fontSize: '17px' }} aria-label="หมายเหตุ" placeholder="หมายเหตุ" maxLength={120} enterkeyhint="done" autocomplete="off" value={note} autofocus ref={focusOnce} onInput={(e) => set(e.currentTarget.value)} />
    <button type="submit" class="btn">เสร็จ</button></form>;
}
export const focusOnce = (el: HTMLInputElement | null) => { if (el && !el.dataset.met) { el.dataset.met = '1'; el.focus(); } };

// ---- ข้อความผลลัพธ์ ----
export function Message({ text, warn, undo }: { text: string; warn?: boolean; undo?: () => void }) {
  return <div class={'message' + (text.length > 38 ? ' long' : '')} role="status"><Icon name={warn ? 'warn' : 'tick'} size={22} color={warn ? C.amber : C.teal} /><span class="grow">{text}</span>
    {undo && <button type="button" onClick={undo}><Icon name="undo" size={20} color={C.teal} />เลิกทำ</button>}</div>;
}
export const errorText = (e: unknown): string => {
  if (e instanceof RuleError) return e.message;
  console.error(e);
  return 'บันทึกไม่สำเร็จ ยอดยังไม่เปลี่ยน ลองอีกครั้ง';
};

/** crypto.randomUUID ใช้ได้เฉพาะ https จึงมีทางสำรองไว้ตอนทดสอบในวงแลน */
export const newId = (): string => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** วาดใหม่เมื่อข้อมูลเปลี่ยน เมื่อขึ้นนาทีใหม่ และเมื่อกลับมาเปิดแอป */
export function useLive(store: Store | null): void {
  const [, draw] = useState(0);
  useEffect(() => {
    const again = () => draw((n) => n + 1);
    const off = store?.subscribe(again);
    let timer = 0;
    const tick = () => { clearTimeout(timer); timer = window.setTimeout(() => { again(); tick(); }, 60_050 - (Date.now() % 60_000)); };
    const back = () => { if (!document.hidden) { again(); tick(); } };
    tick(); document.addEventListener('visibilitychange', back);
    return () => { off?.(); clearTimeout(timer); document.removeEventListener('visibilitychange', back); };
  }, [store]);
}

export const Bar = ({ part, of, gold }: { part: number; of: number; gold?: boolean }) => <div class={'bar' + (gold ? ' full' : '')}><div style={{ width: `${Math.min(100, (part / of) * 100)}%` }} /></div>;

/** ทำคำสั่งแล้วแสดงผลพร้อมเลิกทำที่หน้ารายการ คืนข้อความผิดพลาดให้หน้าฟอร์มแสดงเอง */
export function useRun(store: Store) {
  const [msg, setMsg] = useState<{ text: string; receipt?: Receipt } | null>(null);
  const busy = useRef(false);
  async function run(cmd: Parameters<Store['run']>[0], text: string): Promise<string | null> {
    if (busy.current) return null;
    busy.current = true;
    try { const receipt = await store.run(cmd); setMsg(receipt && { text, receipt }); return null; }
    catch (e) { return errorText(e); }
    finally { busy.current = false; }
  }
  async function undo() {
    if (!msg?.receipt || busy.current) return;
    busy.current = true;
    try { await store.undo(msg.receipt); setMsg(null); } catch (e) { setMsg({ text: errorText(e) }); }
    finally { busy.current = false; }
  }
  const toast = msg && <div class="toast"><Message text={msg.text} warn={!msg.receipt} undo={msg.receipt && undo} /></div>;
  return { run, toast, clear: () => setMsg(null) };
}

/** หน้าฟอร์มเต็มจอ ซ่อนแถบล่างระหว่างเปิดอยู่ */
export function useForm(form: (open: boolean) => void): void {
  useLayoutEffect(() => { form(true); return () => form(false); }, []);
}
