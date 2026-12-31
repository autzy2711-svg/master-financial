import type { Word, Worker } from 'tesseract.js';
import { parseSlipQr } from './qr';
import { parseSlipText, type OcrLine, type SlipText } from './text';
import type { Day, Moment } from '../engine/dates';

/** อ่านสลิปในเครื่องทั้งหมด ตัวอ่านมาจากไฟล์ของแอปเอง รูปไม่ถูกส่งออกและไม่ถูกเก็บ */
export interface Slip extends SlipText { /** วันจาก QR (มีเฉพาะบางแอป) */ day?: Day }

const LIMIT_MS = 25_000;
let engine: Promise<Worker> | null = null;

/** โหลดตัวอ่านเก็บไว้ตอนแอปว่าง ครั้งแรกครั้งเดียว ให้อ่านสลิปได้แม้ไม่มีเน็ต */
export async function keepReader(): Promise<void> {
  if (!navigator.serviceWorker?.controller || !navigator.onLine) return;
  for (const f of ['worker.min.js', 'core.wasm.js', 'tha.traineddata.gz', 'eng.traineddata.gz']) await (await fetch('./ocr/' + f)).arrayBuffer();
}

/** เตรียมตัวอ่านไว้ก่อนระหว่างผู้ใช้เลือกรูป */
export function warmUp(): Promise<Worker> {
  return (engine ??= import('tesseract.js').then(async ({ createWorker, PSM }) => {
    const dir = new URL('ocr/', document.baseURI).href;
    const w = await createWorker(['tha', 'eng'], 1, { workerPath: dir + 'worker.min.js', corePath: dir + 'core.wasm.js', langPath: dir.slice(0, -1), workerBlobURL: false, cacheMethod: 'none', gzip: true });
    await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, preserve_interword_spaces: '1' });
    return w;
  }).catch((e) => { engine = null; throw e; }));
}

/** คืนหน่วยความจำเมื่อเลิกใช้ */
export function coolDown(): void {
  void engine?.then((w) => w.terminate()).catch(() => {});
  engine = null;
}

function draw(img: ImageBitmap, long: number): HTMLCanvasElement {
  const k = long / Math.max(img.width, img.height), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

async function readQr(img: ImageBitmap): Promise<Slip> {
  const { default: jsQR } = await import('jsqr');
  const own = Math.max(img.width, img.height);
  for (const long of new Set([Math.min(own, 1200), Math.min(own, 2000), 800])) {
    const c = draw(img, long), d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    const hit = jsQR(d.data, d.width, d.height, { inversionAttempts: 'dontInvert' });
    c.width = 0;
    const slip = hit && parseSlipQr(hit.data);
    if (slip) return slip;
  }
  return {};
}

/** ฿ หน้ายอดมักถูกอ่านเป็นเลข 8 ขีดของมันสูงเกินตัวเลขข้าง ๆ เจอแบบนี้ถือว่าอ่านไม่ได้ */
function sureOf(w: Word): number {
  const d = w.symbols.filter((s) => /\d/.test(s.text)).map((s) => s.bbox.y1 - s.bbox.y0);
  if (d.length > 2 && /\d/.test(w.symbols[0]!.text) && d[0]! > 1.06 * [...d].sort((a, b) => a - b)[d.length >> 1]!) return 0;
  return w.confidence;
}

async function readText(img: ImageBitmap, now: Moment, w: Worker): Promise<SlipText> {
  const c = draw(img, Math.min(2000, Math.max(1500, Math.max(img.width, img.height))));
  const { data } = await w.recognize(c, {}, { blocks: true, text: false });
  c.width = 0;
  const lines: (OcrLine & { x: number; y: number; h: number })[] = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
    const digits = l.words.filter((x) => /\d/.test(x.text));
    lines.push({ text: l.text.trim(), sure: Math.min(100, ...digits.map(sureOf)), x: l.bbox.x0, y: (l.bbox.y0 + l.bbox.y1) / 2, h: l.bbox.y1 - l.bbox.y0 });
  }
  lines.sort((a, b) => (Math.abs(a.y - b.y) < Math.min(a.h, b.h) / 2 ? a.x - b.x : a.y - b.y));
  if (import.meta.env.DEV) (globalThis as { slipLines?: unknown }).slipLines = lines;
  return parseSlipText(lines, now);
}

/** ช่องที่อ่านไม่ได้จะไม่มีค่า ยกเลิกแล้วไม่เริ่มตัวอ่านใหม่ */
export async function readSlip(file: Blob, now: Moment, stop?: AbortSignal): Promise<Slip> {
  const img = await createImageBitmap(file);
  try {
    const qr = await readQr(img).catch((e): Slip => { console.error(e); return {}; });
    if (stop?.aborted) return {};
    // ปิดเฉพาะตัวอ่านที่ใบนี้ใช้ ใบที่ยกเลิกไปแล้วต้องไม่ไปหยุดใบถัดไป
    let timer = 0;
    const used = warmUp();
    const late = new Promise<SlipText>((r) => { timer = window.setTimeout(() => { if (engine === used) coolDown(); r({}); }, LIMIT_MS); });
    const text = await Promise.race([used.then((w): SlipText | Promise<SlipText> => (stop?.aborted ? {} : readText(img, now, w))), late]).catch((e): SlipText => { if (!stop?.aborted) console.error(e); return {}; });
    clearTimeout(timer);
    // เลขที่อ่านจากตัวหนังสืออาจเพี้ยนได้ ทำเครื่องหมายไว้ให้การตรวจซ้ำยังเทียบยอดและเวลาด้วย
    const ref = qr.ref ?? (text.ref && 'text:' + text.ref);
    const { ref: _, ...rest } = text;
    return { ...rest, ...(ref ? { ref } : {}), ...(qr.day ? { day: qr.day } : {}) };
  } finally { img.close(); }
}
