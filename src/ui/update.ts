/**
 * เปลี่ยนเป็นรุ่นใหม่เองโดยไม่ทิ้งสิ่งที่พิมพ์ค้าง
 * iPhone เก็บแอปค้างไว้ในหน่วยความจำ จึงต้องเช็กทุกครั้งที่กลับเข้าแอป ไม่ใช่เฉพาะตอนเปิดใหม่
 */
const busy = new Set<string>();
/** บอกว่ามีงานค้างที่ยังไม่บันทึก ระหว่างนี้จะไม่เปลี่ยนรุ่น */
export const working = (key: string, on: boolean): void => { if (on) busy.add(key); else busy.delete(key); };

export function keepFresh(): void {
  const sw = navigator.serviceWorker;
  let touched = false, ready = false, had = !!sw.controller, reg: ServiceWorkerRegistration | undefined;
  addEventListener('pointerdown', () => { touched = true; }, { capture: true });
  sw.addEventListener('controllerchange', () => {
    if (!had) { had = true; return; } // ติดตั้งครั้งแรก หน้านี้เป็นรุ่นเดียวกันอยู่แล้ว
    if (touched || busy.size) ready = true; else location.reload();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { touched = false; return; }
    if (ready && !busy.size) location.reload(); else reg?.update().catch(() => { /* ไม่มีเน็ต รอบหน้าเช็กใหม่ */ });
  });
  sw.register('./sw.js').then((r) => { reg = r; }, console.error);
}

/** ออกจากแอปนานเท่านี้ถือว่าเริ่มใหม่ กลับมาที่แท็บจ่ายของหน้าบันทึก */
export const AWAY_MS = 2 * 60_000;
