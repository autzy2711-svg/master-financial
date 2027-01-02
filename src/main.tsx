import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Inbox } from './data/inbox';
import { Store } from './data/store';
import { thaiMoment } from './engine/dates';
import { History } from './ui/history';
import { C, Icon } from './ui/parts';
import { PlanPage } from './ui/plan';
import { Record } from './ui/record';
import { SettingsPage } from './ui/settings';
import { SummaryPage } from './ui/summary';
import { fitViewport } from './ui/viewport';
import './ui/styles.css';

const AWAY_MS = 2 * 60_000;
const inbox = new Inbox(localStorage, () => thaiMoment(Date.now()));
/** คำสั่งลัดใช้เวลาอ่านสลิปสักครู่ เปิดแอปต่อจากธนาคารทันทีจึงต้องเช็กซ้ำ */
const CHECK_AT = [0, 4_000, 10_000, 25_000, 60_000];

function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [broken, setBroken] = useState(false);
  const [tab, setTab] = useState<'record' | 'history' | 'plan' | 'summary' | 'settings'>('record');
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const nav = !form && !(tab === 'history' && editing);
  const open = useRef(false); open.current = !nav;

  useEffect(() => {
    Store.open().then(setStore, (e) => { console.error(e); setBroken(true); });
    // iOS เก็บแอปค้างไว้ในหน้าเดิม กลับมาหลังออกไปนานให้เริ่มที่หน้าบันทึกเสมอ เว้นแต่กำลังแก้รายการค้างอยู่
    let left = 0;
    const seen = () => { if (document.hidden) left = Date.now(); else if (left && Date.now() - left > AWAY_MS && !open.current) setTab('record'); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);

  const [, draw] = useState(0);
  useEffect(() => {
    let timers: number[] = [];
    const look = () => { timers.forEach(clearTimeout); timers = document.hidden || !inbox.linked ? [] : CHECK_AT.map((ms) => window.setTimeout(() => void inbox.sync(), ms)); };
    const off = inbox.subscribe(() => draw((n) => n + 1));
    look(); document.addEventListener('visibilitychange', look); addEventListener('online', look);
    return () => { timers.forEach(clearTimeout); off(); document.removeEventListener('visibilitychange', look); removeEventListener('online', look); };
  }, []);

  if (broken) return <div class="screen"><div class="empty" style={{ padding: '0 32px', textAlign: 'center' }}><Icon name="warn" size={64} color={C.amber} />เปิดที่เก็บข้อมูลในเครื่องไม่ได้ ปิดแอปแล้วเปิดใหม่ ถ้าใช้โหมดส่วนตัวให้เปลี่ยนเป็นโหมดปกติ</div></div>;

  const item = (id: typeof tab, name: string, icon: 'add' | 'checklist' | 'target' | 'assessment') => {
    const on = tab === id || (id === 'summary' && tab === 'settings'); // ตั้งค่าอยู่ใต้หน้าสรุป
    return <button type="button" aria-current={on ? 'page' : undefined} onClick={() => setTab(id)}><Icon name={icon} size={24} color={on ? C.teal : C.muted} />{name}</button>;
  };
  return <div class={'screen' + (nav ? ' with-nav' : '')}>
    <div class="edge" />
    <div style={{ flex: 1, minHeight: 0 }}><Record store={store} inbox={inbox} hidden={tab !== 'record'} form={setForm} />{tab === 'history' && store && <History store={store} editing={editing} setEditing={setEditing} />}
      {tab === 'plan' && store && <PlanPage store={store} form={setForm} />}{tab === 'summary' && store && <SummaryPage store={store} go={setTab} />}
      {tab === 'settings' && store && <SettingsPage store={store} inbox={inbox} form={setForm} back={() => setTab('summary')} />}</div>
    {nav && <nav class={'nav' + (tab === 'record' ? ' over-keys' : '')}>{item('record', 'บันทึก', 'add')}{item('history', 'ประวัติ', 'checklist')}{item('plan', 'วางแผน', 'target')}{item('summary', 'สรุป', 'assessment')}</nav>}
  </div>;
}

fitViewport();
render(<App />, document.getElementById('app')!);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // มีรุ่นใหม่และยังไม่ได้แตะอะไร = เปลี่ยนไปใช้เลย ถ้าเริ่มพิมพ์แล้วรอเปิดครั้งหน้า ยอดที่พิมพ์จะไม่หาย
  let touched = false;
  const had = !!navigator.serviceWorker.controller;
  addEventListener('pointerdown', () => { touched = true; }, { once: true, capture: true });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !touched) location.reload(); });
  void navigator.serviceWorker.register('./sw.js').catch(console.error);
}
// ตัวอ่านสลิปราว 8 MB โหลดเก็บไว้ครั้งเดียวหลังแอปพร้อมใช้
if (import.meta.env.PROD) setTimeout(() => { void import('./slip/read').then((m) => m.keepReader()).catch(() => {}); }, 4000);
// แป้นพิมพ์ของ iPhone เลื่อนหน้าขึ้น ปิดแล้วให้กลับที่เดิม
addEventListener('focusout', () => setTimeout(() => { if (!(document.activeElement instanceof HTMLInputElement)) scrollTo(0, 0); }, 50));
