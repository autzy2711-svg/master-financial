import { render } from 'preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Inbox } from './data/inbox';
import { Store } from './data/store';
import { takeSwipes } from './data/swipes';
import { thaiMoment } from './engine/dates';
import { History } from './ui/history';
import { C, Icon } from './ui/parts';
import { PlanPage } from './ui/plan';
import { Record } from './ui/record';
import { SettingsPage } from './ui/settings';
import { SummaryPage } from './ui/summary';
import { AWAY_MS, keepFresh, working } from './ui/update';
import { fitViewport } from './ui/viewport';
import './ui/styles.css';

const inbox = new Inbox(localStorage, () => thaiMoment(Date.now()));
/** คำสั่งลัดใช้เวลาอ่านสลิปสักครู่ เปิดแอปต่อจากธนาคารทันทีจึงต้องเช็กซ้ำ */
const CHECK_AT = [0, 4_000, 10_000, 25_000, 60_000];

type Tab = 'record' | 'history' | 'plan' | 'summary' | 'settings';

function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [broken, setBroken] = useState(false);
  const [tab, setTab] = useState<Tab>('record');
  const [forms, setForms] = useState<{ [T in Tab]?: boolean }>({});
  const [turns, setTurns] = useState<{ [T in Tab]?: number }>({});
  const from = useRef<Tab>('summary');
  const [call, setCall] = useState(0), [card, setCard] = useState(0);
  const open = useRef(false); open.current = !!forms[tab];
  useEffect(() => working('form', Object.values(forms).some(Boolean)), [forms]);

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

  const taking = useRef(false);
  useEffect(() => { if (store && inbox.swipes.length && !taking.current) { taking.current = true; void takeSwipes(store, inbox).finally(() => { taking.current = false; }); } });

  if (broken) return <div class="screen"><div class="empty" style={{ padding: '0 32px', textAlign: 'center' }}><Icon name="warn" size={64} color={C.amber} />เปิดที่เก็บข้อมูลในเครื่องไม่ได้ ปิดแอปแล้วเปิดใหม่ ถ้าใช้โหมดส่วนตัวให้เปลี่ยนเป็นโหมดปกติ</div></div>;

  /** แตะเมนูของหน้าที่อยู่ = ออกจากฟอร์มกลับหน้าหลักของเมนูนั้น */
  const go = (id: Tab) => {
    if (id === tab) { if (forms[id]) setTurns((t) => ({ ...t, [id]: (t[id] ?? 0) + 1 })); return; }
    if (id === 'settings') from.current = tab;
    setTab(id);
  };
  /** ฟอร์มที่เปิดค้างยังอยู่เมื่อสลับไปหน้าอื่น แตะเมนูพลาดจึงไม่เสียสิ่งที่พิมพ์ไว้ */
  const page = (id: Tab, body: (form: (open: boolean) => void) => ComponentChildren) => store && (tab === id || forms[id]) &&
    <div class="page" key={id + (turns[id] ?? 0)} hidden={tab !== id}>{body((on) => setForms((f) => ({ ...f, [id]: on })))}</div>;
  const item = (id: Tab, name: string, icon: 'add' | 'checklist' | 'target' | 'assessment') => {
    const on = tab === id;
    return <button type="button" aria-current={on ? 'page' : undefined} onClick={() => go(id)}><Icon name={icon} size={24} color={on ? C.teal : C.muted} />{name}</button>;
  };
  return <div class="screen with-nav">
    <div class="edge" />
    <div style={{ flex: 1, minHeight: 0 }}><Record store={store} inbox={inbox} hidden={tab !== 'record'} call={call} card={card} />
      {page('history', (form) => <History store={store!} form={form} />)}
      {page('plan', (form) => <PlanPage store={store!} form={form} />)}
      {page('summary', (form) => <SummaryPage store={store!} form={form} slips={inbox.items} go={go} pick={() => { setTab('record'); setCall((n) => n + 1); }} card={() => { setTab('record'); setCard((n) => n + 1); }} />)}
      {page('settings', (form) => <SettingsPage store={store!} inbox={inbox} form={form} back={() => setTab(from.current)} />)}</div>
    <button type="button" class="square gear" aria-label="ตั้งค่า" aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => go('settings')}><Icon name="gear" size={26} color={tab === 'settings' ? C.teal : C.sec} /></button>
    <nav class={'nav' + (tab === 'record' || forms[tab] ? ' over-keys' : '')}>{item('record', 'บันทึก', 'add')}{item('history', 'ประวัติ', 'checklist')}{item('plan', 'วางแผน', 'target')}{item('summary', 'สรุป', 'assessment')}</nav>
  </div>;
}

fitViewport();
render(<App />, document.getElementById('app')!);

if (import.meta.env.PROD && 'serviceWorker' in navigator) keepFresh();
// แป้นพิมพ์ของ iPhone เลื่อนหน้าขึ้น ปิดแล้วให้กลับที่เดิม
addEventListener('focusout', () => setTimeout(() => { if (!(document.activeElement instanceof HTMLInputElement)) scrollTo(0, 0); }, 50));
