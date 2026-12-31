/**
 * ความสูงแอปบน iPhone ที่ติดตั้งแล้ว
 * iOS รายงานความสูงขาดไปเท่าแถบสถานะเมื่อหน้าเว็บอยู่ใต้แถบนั้น แอปจึงไม่ถึงขอบล่าง
 * ขอความสูงเต็มจอก่อน ถ้าหน้าต่างไม่ขยายตามจริงให้ถอยกลับ ปุ่มล่างต้องไม่หลุดจอไม่ว่ากรณีใด
 */
const KEY = 'mf-full-height';
const GROW_MS = 1500;

export function fitViewport(): void {
  const root = document.documentElement;
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  if (!installed) return;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;width:0;height:env(safe-area-inset-top)';
  document.body.append(probe);
  let refused = localStorage.getItem(KEY) === 'no', grown = false, timer = 0;
  const full = () => innerHeight >= screen.height - 2;
  const typing = () => document.activeElement instanceof HTMLInputElement;
  const fit = () => {
    if (typing()) return; // แป้นพิมพ์ทำให้ความสูงลดชั่วคราว ไม่ใช่ขนาดแอป
    const under = probe.offsetHeight > 0 && innerHeight > innerWidth;
    if (!under || refused) { root.style.removeProperty('--app-height'); return; }
    root.style.setProperty('--app-height', screen.height + 'px');
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (full()) { grown = true; return; }
      if (grown || typing()) return;
      refused = true; localStorage.setItem(KEY, 'no');
      root.style.removeProperty('--app-height');
    }, GROW_MS);
  };
  fit();
  addEventListener('resize', fit);
}
