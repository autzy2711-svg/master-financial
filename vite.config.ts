import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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
      const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== 'sw.js' && !f.parentPath.endsWith('ocr')).map((f) => join(f.parentPath, f.name)).sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(readFileSync(f));
      const reader = createHash('sha256');
      for (const f of Object.keys(OCR)) reader.update(readFileSync(join(dir, 'ocr', f)));
      const list = ['./', ...files.map((f) => './' + relative(dir, f).split(sep).join('/')).filter((f) => f !== './index.html')];
      writeFileSync(join(dir, 'sw.js'), `const CACHE = 'mf-${hash.digest('hex').slice(0, 12)}';
const READER = 'mf-ocr-${reader.digest('hex').slice(0, 12)}';
const FILES = ${JSON.stringify(list)};
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('mf-') && x !== CACHE && x !== READER).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (e.request.url.includes('/ocr/')) return e.respondWith(caches.open(READER).then(async (c) => {
    const hit = await c.match(e.request, { ignoreVary: true });
    if (hit) return hit;
    const got = await fetch(e.request);
    if (got.ok) await c.put(e.request, got.clone());
    return got;
  }));
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreVary: true })).then((hit) => hit || fetch(e.request)));
});
`);
    },
  };
}

const OCR = {
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'core.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'tha.traineddata.gz': '@tesseract.js-data/tha/4.0.0_best_int/tha.traineddata.gz',
  'eng.traineddata.gz': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
} as const;

/** ตัวอ่านสลิปเสิร์ฟจากแอปเอง ไม่ดึงจากเว็บอื่น รูปและข้อมูลจึงไม่ออกจากเครื่อง */
function ocr(): Plugin {
  const from = (f: string) => readFileSync(join(import.meta.dirname, 'node_modules', OCR[f as keyof typeof OCR]));
  let dir = '';
  return {
    name: 'ocr',
    configResolved(c) { dir = join(c.root, c.build.outDir, 'ocr'); },
    configureServer(s) { s.middlewares.use('/ocr/', (q, r, next) => { const f = q.url!.slice(1).split('?')[0]!; if (!(f in OCR)) return next(); r.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); r.end(from(f)); }); },
    writeBundle() { mkdirSync(dir, { recursive: true }); for (const f of Object.keys(OCR)) writeFileSync(join(dir, f), from(f)); },
  };
}

export default defineConfig({
  base: './',
  plugins: [ocr(), offline()],
  build: { target: 'safari16.4', assetsInlineLimit: 0 },
});
