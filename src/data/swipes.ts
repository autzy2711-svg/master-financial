import type { Inbox } from './inbox';
import type { Store } from './store';

/** ลงยอดรูดบัตรที่ตู้ส่งมา รหัสรายการมาจากรหัสในตู้ ทำซ้ำหรือปิดแอปกลางทางจึงไม่ลงสองครั้ง */
export async function takeSwipes(store: Store, inbox: Inbox): Promise<void> {
  for (const w of inbox.swipes) {
    // นาฬิกาตู้อาจเร็วกว่าเครื่องเล็กน้อย
    const at = w.at > store.now ? store.now : w.at;
    try { await store.run({ do: 'addEntry', entry: { id: 'swipe:' + w.id, kind: 'swipe', at, amount: w.amount } }); }
    catch (e) { console.error(e); continue; } // ยังอยู่ในเครื่อง ลองใหม่รอบหน้า
    inbox.remove(w.id);
  }
}
