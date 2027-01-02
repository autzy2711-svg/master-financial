/** ลายบนบัตร วาดเองเป็นพิกเซล ไม่มีโลโก้ธนาคาร จางพอให้ตัวเลขเด่น */
const W = 67, H = 42;
const noise = (x: number, y: number, s = 0) => { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
function dust(): [string, string][] {
  const out = new Map<string, string>();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = noise(x, y), k = (x / W) * 1.25 - (y / H) * 1.5 + 0.1 * Math.sin(x * 0.35 + y * 0.2), q = (1 - x / W) * 1.1 - (1 - y / H) * 1.5;
    const c = k > 0.85 && v < 0.75 ? (noise(x, y, 3) < 0.6 ? '#17443F' : '#1A4B45') : k > 0.6 && v < (k - 0.6) * 2 ? '#153E39' : q > 0.7 && v < (q - 0.7) * 1.3 ? '#133733' : '';
    if (c) out.set(c, (out.get(c) ?? '') + `M${x} ${y}h1v1h-1z`);
  }
  return [...out];
}
const DUST = dust();
export const Dust = () => <svg class="dust" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true">{DUST.map(([c, d]) => <path key={c} fill={c} d={d} />)}</svg>;

const draw = (rows: readonly string[], ink: string) => rows.map((r, y) => [...r.matchAll(new RegExp(ink + '+', 'g'))].map((m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`).join('')).join('');
const CHIP = ['.OOOOOOOO.', 'OYYLYYLYYO', 'OYYLYYLYYO', 'OLLLYYLLLO', 'OYYLYYLYYO', 'OYYLYYLYYO', 'OYYLLLLYYO', '.OOOOOOOO.'];
export const ChipArt = () => <svg class="chip-art" viewBox="0 0 10 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="#8F7543" d={draw(CHIP, 'O')} /><path fill="#E3C077" d={draw(CHIP, 'Y')} /><path fill="#A98A4C" d={draw(CHIP, 'L')} /></svg>;
const WAVE = ['.......OO..', '....OO..OO.', '.OO..OO..OO', '..OO..OO.OO', '..OO..OO.OO', '..OO..OO.OO', '.OO..OO..OO', '....OO..OO.', '.......OO..'];
export const WaveArt = () => <svg width="27" height="22" viewBox="0 0 11 9" shape-rendering="crispEdges" aria-hidden="true"><path fill="#C9DEDA" d={draw(WAVE, 'O')} /></svg>;
