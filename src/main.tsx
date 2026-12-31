import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Store } from './data/store';
import { History } from './ui/history';
import { C, Icon } from './ui/parts';
import { Record } from './ui/record';
import './ui/styles.css';

const AWAY_MS = 2 * 60_000;

function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [broken, setBroken] = useState(false);
  const [tab, setTab] = useState<'record' | 'history'>('record');
  const [editing, setEditing] = useState<string | null>(null);
  const open = useRef(editing); open.current = editing;

  useEffect(() => {
    Store.open().then(setStore, (e) => { console.error(e); setBroken(true); });
    // iOS เก็บแอปค้างไว้ในหน้าเดิม กลับมาหลังออกไปนานให้เริ่มที่หน้าบันทึกเสมอ เว้นแต่กำลังแก้รายการค้างอยู่
    let left = 0;
    const seen = () => { if (document.hidden) left = Date.now(); else if (left && Date.now() - left > AWAY_MS && !open.current) setTab('record'); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);

  if (broken) return <div class="screen"><div class="empty" style={{ padding: '0 32px', textAlign: 'center' }}><Icon name="warn" size={64} color={C.amber} />เปิดที่เก็บข้อมูลในเครื่องไม่ได้ ปิดแอปแล้วเปิดใหม่ ถ้าใช้โหมดส่วนตัวให้เปลี่ยนเป็นโหมดปกติ</div></div>;

  const item = (id: typeof tab, name: string, icon: 'add' | 'checklist') =>
    <button type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}><Icon name={icon} size={26} color={tab === id ? C.teal : C.muted} />{name}</button>;
  return <div class="screen">
    <div style={{ flex: 1, minHeight: 0 }}><Record store={store} hidden={tab !== 'record'} />{tab === 'history' && store && <History store={store} editing={editing} setEditing={setEditing} />}</div>
    {!(tab === 'history' && editing) && <nav class="nav">{item('record', 'บันทึก', 'add')}{item('history', 'ประวัติ', 'checklist')}</nav>}
  </div>;
}

render(<App />, document.getElementById('app')!);

if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js').catch(console.error);
