import type { PSM, Word, Worker } from 'tesseract.js';
import { parseSlipQr } from './qr';
import { parseSlipText, worthZoom, type OcrLine, type SlipText } from './text';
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
  return (engine ??= import('tesseract.js').then(async ({ createWorker }) => {
    const dir = new URL('ocr/', document.baseURI).href;
    const w = await createWorker(['tha', 'eng'], 1, { workerPath: dir + 'worker.min.js', corePath: dir + 'core.wasm.js', langPath: dir.slice(0, -1), workerBlobURL: false, cacheMethod: 'none', gzip: true });
    await w.setParameters({ preserve_interword_spaces: '1' });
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

/**
 * ลบพื้นหลังสีและลายการ์ตูน เหลือตัวหนังสือดำบนขาว
 * พื้นสว่าง: ใช้ช่องสีที่สว่างสุด พื้นเหลืองหรือเขียวจึงขาว ตัวหนังสือเข้มยังเข้ม / พื้นมืด: กลับกัน
 */
function clean(c: HTMLCanvasElement, slope: number): void {
  const g = c.getContext('2d')!, d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  let light = 0, seen = 0;
  for (let i = 0; i < p.length; i += 4 * 97) { seen++; if (p[i]! * 0.3 + p[i + 1]! * 0.59 + p[i + 2]! * 0.11 > 128) light++; }
  const day = light * 2 > seen;
  for (let i = 0; i < p.length; i += 4) {
    const v = day ? Math.max(p[i]!, p[i + 1]!, p[i + 2]!) : 255 - Math.min(p[i]!, p[i + 1]!, p[i + 2]!);
    p[i] = p[i + 1] = p[i + 2] = (v - 90) * slope; // ขอบตัวหนังสือยังไล่ระดับ จุดเล็ก ๆ จึงไม่หาย
  }
  g.putImageData(d, 0, 0);
}

/** อ่านภาพที่ลบพื้นหลังก่อน ช่องไหนยังขาดค่อยอ่านจากภาพเดิม (ตัวหนังสือสีสดหายไปตอนลบพื้น) สองภาพได้ไม่ตรงกันถือว่าอ่านไม่ได้ */
async function readText(img: ImageBitmap, now: Moment, w: Worker, qr?: string): Promise<SlipText> {
  const a = await pass(img, now, w, true, qr);
  if (a.amount && a.at) return a;
  const b = await pass(img, now, w, false, qr), both = { ...b, ...a };
  if (a.amount && b.amount && a.amount !== b.amount) delete both.amount;
  if (a.at && b.at && a.at !== b.at) delete both.at;
  return both;
}

type Box = { x0: number; y0: number; x1: number; y1: number };
const SPARSE = '11' as PSM, ONE_LINE = '7' as PSM;

async function linesOf(w: Worker, c: HTMLCanvasElement, mode: PSM): Promise<(OcrLine & { box: Box; digits: Box | null })[]> {
  await w.setParameters({ tessedit_pageseg_mode: mode });
  const { data } = await w.recognize(c, {}, { blocks: true, text: false });
  c.width = 0;
  return (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)).map((l) =>
    ({ text: l.text.trim(), sure: Math.min(100, ...l.words.filter((x) => /\d/.test(x.text)).map(sureOf)), box: l.bbox, digits: digitsBox(l.words) }));
}

/** กรอบชิดตัวเลขในบรรทัด บนล่างใช้ค่ากลาง ลายที่ติดเข้ามาจึงไม่ดันกรอบ */
function digitsBox(words: readonly Word[]): Box | null {
  const w = words.filter((x) => /\d/.test(x.text)), d = w.flatMap((x) => x.symbols).filter((x) => /\d/.test(x.text)).map((x) => x.bbox);
  const mid = (n: number[]) => n.sort((a, b) => a - b)[n.length >> 1]!;
  return d.length ? { x0: Math.min(...w.map((x) => x.bbox.x0)), x1: Math.max(...w.map((x) => x.bbox.x1)), y0: mid(d.map((x) => x.y0)), y1: mid(d.map((x) => x.y1)) } : null;
}

/**
 * ตัดเฉพาะตัวเลขมาขยายแล้วอ่านใหม่
 * ขยับขอบออกไปจนเจอช่องว่างจริง หลักที่รอบแรกมองไม่เห็นจึงไม่ถูกตัดขาด / gap = ช่องว่างด้านขวาที่ถือว่าจบ เทียบกับความสูงตัวเลข
 */
async function zoom(img: ImageBitmap, w: Worker, b: Box, month: boolean, high: number, gap: number, wash: boolean): Promise<OcrLine> {
  const h = b.y1 - b.y0, k = high / h, up = h * (month ? 0.6 : 0.2), x = Math.max(0, b.x0 - 8 * h), y = Math.max(0, b.y0 - up);
  const wide = Math.min(img.width, b.x1 + 8 * h) - x, tall = Math.min(img.height, b.y1 + h * 0.3) - y;
  const c = document.createElement('canvas');
  c.width = Math.round(wide * k); c.height = Math.round(tall * k);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, x, y, wide, tall, 0, 0, c.width, c.height);
  if (wash) clean(c, month ? 2.2 : 3.2);
  const { data: p } = g.getImageData(0, 0, c.width, c.height), light = (i: number) => p[i]! * 0.3 + p[i + 1]! * 0.59 + p[i + 2]! * 0.11;
  const all: number[] = [];
  for (let i = 0; i < p.length; i += 4 * 31) all.push(light(i));
  const back = all.sort((m, n) => m - n)[all.length >> 1]!;
  const inked = (col: number) => { for (let row = 0, n = 0; row < c.height; row++) if (Math.abs(light((row * c.width + col) * 4) - back) > 60 && ++n > 2) return true; return false; };
  const edge = (from: number, step: 1 | -1, room: number) => {
    let at = Math.round(Math.min(c.width - 1, Math.max(0, from))), empty = 0;
    for (; at >= 0 && at < c.width && empty < room; at += step) empty = inked(at) ? 0 : empty + 1;
    return at - step * empty;
  };
  const left = edge((b.x0 - x) * k, -1, high * 0.6), right = edge((b.x1 - x) * k, 1, high * gap);
  // ขอบว่างรอบบรรทัด ถ้าตัวหนังสือชิดขอบภาพตัวอ่านจะเพี้ยน
  const page = document.createElement('canvas'), pad = 24;
  page.width = right - left + 2 * pad; page.height = c.height + 2 * pad;
  const q = page.getContext('2d', { willReadFrequently: true })!;
  q.fillStyle = `rgb(${back},${back},${back})`; q.fillRect(0, 0, page.width, page.height);
  q.drawImage(c, left, 0, right - left, c.height, pad, pad, right - left, c.height); c.width = 0;
  const got = await linesOf(w, page, ONE_LINE);
  return { text: got.map((l) => l.text).join(' '), sure: Math.min(100, ...got.map((l) => l.sure)) };
}

async function pass(img: ImageBitmap, now: Moment, w: Worker, wash: boolean, qr?: string): Promise<SlipText> {
  const c = draw(img, Math.min(2000, Math.max(1500, Math.max(img.width, img.height)))), k = img.width / c.width;
  if (wash) clean(c, 2.2);
  const mid = (b: Box) => (b.y0 + b.y1) / 2, high = (b: Box) => b.y1 - b.y0;
  const lines = (await linesOf(w, c, SPARSE)).sort(({ box: a }, { box: b }) => (Math.abs(mid(a) - mid(b)) < Math.min(high(a), high(b)) / 2 ? a.x0 - b.x0 : a.y0 - b.y0));
  for (const l of lines.filter((l) => worthZoom(l.text)).slice(0, 10)) {
    const d = l.digits!, b = { x0: d.x0 * k, y0: d.y0 * k, x1: d.x1 * k, y1: d.y1 * k };
    const month = l.text.includes(':') || /\d[^\d]*[ก-ฮA-Za-z][^\d]*\d/.test(l.text); // วันที่มีสระบน (มี.ค.) ต้องเผื่อด้านบนมากกว่ายอด
    l.zoom = [await zoom(img, w, b, month, month ? 38 : 44, 0.28, wash), await zoom(img, w, b, month, month ? 53 : 60, 0.6, wash)];
  }
  if (import.meta.env.DEV) ((globalThis as { slipPasses?: unknown[] }).slipPasses ??= []).push(lines);
  return parseSlipText(lines, now, qr);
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
    const text = await Promise.race([used.then((w): SlipText | Promise<SlipText> => (stop?.aborted ? {} : readText(img, now, w, qr.ref))), late]).catch((e): SlipText => { if (!stop?.aborted) console.error(e); return {}; });
    clearTimeout(timer);
    // เลขที่อ่านจากตัวหนังสืออาจเพี้ยนได้ ทำเครื่องหมายไว้ให้การตรวจซ้ำยังเทียบยอดและเวลาด้วย
    const ref = qr.ref ?? (text.ref && 'text:' + text.ref);
    const { ref: _, ...rest } = text;
    return { ...rest, ...(ref ? { ref } : {}), ...(qr.day ? { day: qr.day } : {}) };
  } finally { img.close(); }
}
