import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * สร้าง sw.js จากไฟล์ที่ build ได้จริง แอปจึงเปิดออฟไลน์ได้ทั้งแอปหลังเปิดครั้งแรก
 * ต้องมี ignoreVary: เซิร์ฟเวอร์ที่ส่ง Vary: Origin ทำให้ไฟล์ที่เก็บไว้จับคู่กับคำขอ script/font ไม่ได้ หน้าจะว่างตอนออฟไลน์
 */
function offline(): Plugin {
  let dir = '';
  return {
    name: 'offline', apply: 'build',
    configResolved(c) { dir = join(c.root, c.build.outDir); },
    closeBundle() {
      const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== 'sw.js').map((f) => join(f.parentPath, f.name)).sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(readFileSync(f));
      const list = ['./', ...files.map((f) => './' + relative(dir, f).split(sep).join('/')).filter((f) => f !== './index.html')];
      writeFileSync(join(dir, 'sw.js'), `const CACHE = 'mf-${hash.digest('hex').slice(0, 12)}';
const FILES = ${JSON.stringify(list)};
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('mf-') && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreVary: true })).then((hit) => hit || fetch(e.request)));
});
`);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [offline()],
  build: { target: 'safari16.4', assetsInlineLimit: 0 },
});
