// อัปเดตตู้เป็นรุ่นล่าสุด กุญแจเดิม ลิงก์เดิม ไม่ต้องเชื่อมใหม่: node update.mjs
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const here = import.meta.dirname, bin = join(here, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const wrangler = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, stdio: 'inherit', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' } }).status === 0;
try {
  console.log('1/2 กดอนุญาตในเบราว์เซอร์ที่เปิดขึ้นมา\n');
  const ok = wrangler(['login', '--scopes', 'account:read', 'user:read', 'workers_scripts:write']) && (console.log('\n2/2 อัปเดตตู้\n'), wrangler(['deploy']));
  console.log(ok ? '\nอัปเดตตู้แล้ว ใช้ลิงก์เดิมได้เลย' : '\nอัปเดตไม่สำเร็จ ตู้เดิมยังทำงานอยู่ ลองรันใหม่');
  process.exitCode = ok ? 0 : 1;
} finally { wrangler(['logout']); }
