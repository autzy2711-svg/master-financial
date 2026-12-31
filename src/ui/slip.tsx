import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { State } from '../engine/types';
import type { Moment } from '../engine/dates';
import { findDuplicate } from '../engine/commands';
import { formatBaht, type Satang } from '../engine/money';
import type { Slip } from '../slip/read';
import { C, Icon, momentText, nameOf } from './parts';

/** สลิปที่กำลังตรวจ รูปอยู่ในหน่วยความจำเท่านั้น ทิ้งทันทีเมื่อบันทึกหรือยกเลิก */
export interface Checking { url: string; read: Slip | null; /** ผู้ใช้ยืนยันว่าเป็นคนละรายการ */ other: boolean }

/** small = เหลือแค่ไอคอน วางข้างข้อความหลังบันทึก ให้ลงสลิปใบถัดไปได้ทันที */
export function PickSlip({ pick, small }: { pick: (f: File) => void; small?: boolean }) {
  return <label class={'tool' + (small ? ' only' : '')}><Icon name="camera" size={20} color={small ? C.teal : C.muted} />{!small && <span>เลือกสลิป</span>}
    <input type="file" accept="image/*" aria-label="เลือกสลิป" ref={(el) => { if (el) el.oncancel = () => { void import('../slip/read').then((m) => m.coolDown()); }; }}
      onClick={() => { void import('../slip/read').then((m) => m.warmUp()).catch(() => {}); }}
      onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) pick(f); }} /></label>;
}

/** ข้อความเหนือยอด บอกว่ายอดมาจากไหน */
export function slipNote(s: Checking, amount: Satang, timed: boolean): { text: string; warn: boolean } {
  if (!s.read) return { text: 'กำลังอ่านสลิป', warn: false };
  if (!s.read.amount) return amount ? { text: 'พิมพ์เอง', warn: false } : { text: 'อ่านยอดไม่ได้ พิมพ์เองได้เลย', warn: true };
  if (amount !== s.read.amount) return { text: `สลิปอ่านได้ ${formatBaht(s.read.amount)}`, warn: false };
  return timed ? { text: 'ยอดจากสลิป', warn: false } : { text: 'ยอดจากสลิป แต่อ่านวันเวลาไม่ได้', warn: true };
}

export function SlipBand({ slip, shown, zero, note, zoom, children }: { slip: Checking; shown: string; zero: boolean; note: { text: string; warn: boolean }; zoom: () => void; children: ComponentChildren }) {
  return <div class="band slip-band">
    <button type="button" class="thumb" aria-label="ดูสลิปเต็มจอ" onClick={zoom}><img src={slip.url} alt="" /><small>แตะเพื่อขยาย</small></button>
    <div class="slip-side"><div class={'slip-note ' + (note.warn ? 'amber' : 'muted')} role="status">{note.text}</div>
      <div class="slip-amount"><span class={'num' + (zero ? ' zero' : '')} data-amount style={{ fontSize: `${Math.min(108, Math.floor(430 / shown.length))}px` }}>{shown}</span><span class="muted">บาท</span></div>
      {children}</div>
  </div>;
}

export function SlipZoom({ slip, close }: { slip: Checking; close: () => void }) {
  const ref = slip.read?.ref;
  return <div class="screen zoom"><section class="main"><div class="row head"><button type="button" class="square" aria-label="กลับ" onClick={close}><Icon name="arrow" size={26} /></button>
    <span class="sec">{ref ? `เลขอ้างอิง …${ref.slice(-4)}` : slip.read ? 'ไม่มีเลขอ้างอิง' : 'กำลังอ่านสลิป'}</span></div>
    <div class="zoom-image"><img src={slip.url} alt="สลิปที่เลือก" /></div></section></div>;
}

export function duplicateOf(state: State, s: Checking, amount: Satang, at: Moment) {
  const hit = s.read && findDuplicate(state, { ref: s.read.ref, amount, at });
  return hit && (hit.sure || !s.other) ? hit : null;
}

export function Clash({ state, hit, today, leave, other }: { state: State; hit: NonNullable<ReturnType<typeof duplicateOf>>; today: string; leave: () => void; other: () => void }) {
  const e = hit.entry;
  return <div class="clash" role="alert"><div class="row"><Icon name="warn" size={24} color={C.amber} /><span class="grow"><b>{hit.sure ? 'บันทึกสลิปนี้ไปแล้ว' : 'อาจซ้ำกับรายการนี้'}</b><small>{nameOf(state, e)}  {momentText(e.at, today)}</small></span><span class="num">{formatBaht(e.amount)}</span></div>
    <div class="row"><button type="button" class="btn grow" onClick={leave}>ไม่บันทึกซ้ำ</button>{!hit.sure && <button type="button" class="btn grow" onClick={other}>คนละรายการ</button>}</div></div>;
}

/** เลือกรูป → อ่าน QR → อ่านตัวหนังสือ ผลของรูปที่ยกเลิกไปแล้วไม่ถูกใช้ */
export function useSlip(now: () => Moment, found: (s: Slip) => void) {
  const [slip, setSlip] = useState<Checking | null>(null);
  const url = useRef(''), stop = useRef<AbortController | null>(null);
  function drop() {
    if (!url.current) return;
    stop.current?.abort(); URL.revokeObjectURL(url.current); url.current = '';
    setSlip(null);
    void import('../slip/read').then((m) => { if (!url.current) m.coolDown(); });
  }
  async function pick(file: File) {
    drop();
    const mine = url.current = URL.createObjectURL(file);
    const { signal } = stop.current = new AbortController();
    setSlip({ url: mine, read: null, other: false });
    const read = await import('../slip/read').then((m) => m.readSlip(file, now(), signal)).catch((e): Slip => { console.error(e); return {}; });
    if (url.current !== mine) return;
    setSlip((s) => s && { ...s, read });
    found(read);
  }
  return { slip, pick, drop, other: () => setSlip((s) => s && { ...s, other: true }) };
}
