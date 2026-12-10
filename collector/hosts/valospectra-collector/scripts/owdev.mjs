// Chạy collector ở **dev mode** của ow-electron: GEP nạp được mà không cần đóng gói hay ký.
//
//   node scripts/owdev.mjs
//
// Dev mode (owpm) xác thực bằng tài khoản Overwolf Developer Console, nên cần:
//   OW_CLI_EMAIL     email đăng nhập console
//   OW_CLI_API_KEY   Profile > API Keys trong console
// Đặt trong biến môi trường, hoặc ghi vào file `local/overwolf.env` (mỗi dòng KEY=VALUE, đã gitignore):
//
//   OW_CLI_EMAIL=you@example.com
//   OW_CLI_API_KEY=...
//
// Thiếu hai giá trị này thì owpm log `Dev mode missing credentials` rồi `Dev credentials invalid`:
// app vẫn chạy nhưng không có gói `gep`. Script này đo tới khi GEP ready rồi in kết quả thật.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const hostRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = resolve(hostRoot, process.env.RIOT_OVERLAY_OWENV ?? 'local/overwolf.env');

// File env cục bộ: không bao giờ ghi giá trị ra log.
const fileEnv = {};
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) fileEnv[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
const env = { ...fileEnv, ...process.env };
const missing = ['OW_CLI_EMAIL', 'OW_CLI_API_KEY'].filter(name => !env[name]);
if (missing.length) {
  console.error(`Thiếu ${missing.join(', ')}.`);
  console.error('');
  console.error('Dev mode cần tài khoản Overwolf Developer Console (app idea của bạn phải được duyệt):');
  console.error('  1. https://console.overwolf.com — đăng ký/đăng nhập, gửi app idea cho collector này.');
  console.error('  2. Profile > API Keys → tạo key; lấy email đăng nhập làm OW_CLI_EMAIL.');
  console.error('  3. Ghi 2 giá trị vào collector/hosts/valospectra-collector/local/overwolf.env');
  console.error('');
  console.error('Thiếu 2 giá trị này thì owpm báo `Dev mode missing credentials` và không nạp gói `gep`.');
  process.exit(2);
}

const profileDir = resolve(hostRoot, 'local/owdev');
mkdirSync(profileDir, { recursive: true });
const keyFile = join(profileDir, 'native-auth.key');
const configFile = join(profileDir, 'run-config.json');
if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('hex'));
writeFileSync(
  configFile,
  JSON.stringify(
    {
      observerName: 'Riot Overlay (dev mode)',
      matchConfigFile: '',
      keyFile,
      teamLogoUrl: '',
      groupCode: 'RIOTLOCAL',
      controlPort: 5396,
      profileDir,
      ingestUrl: 'http://127.0.0.1:5313',
      controlToken: randomBytes(16).toString('hex'),
      assetBase: '',
    },
    null,
    2,
  ),
);

const statusFile = join(profileDir, 'gep-status.json');

const tsc = await run(process.execPath, [resolve(hostRoot, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json']);
if (tsc !== 0) {
  console.error('tsc thất bại: sửa lỗi TypeScript trước.');
  process.exit(4);
}

console.log('Chạy dev mode (ow-electron 44) — chờ GEP tối đa 45 giây…');
const child = spawn(resolve(hostRoot, 'node_modules/@overwolf/ow-electron/dist/electron.exe'), [hostRoot], {
  cwd: hostRoot,
  env: {
    ...env,
    RIOT_OVERLAY_VALORANT_CONFIG: configFile,
    ELECTRON_ENABLE_LOGGING: env.ELECTRON_ENABLE_LOGGING ?? '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});

let stderr = '';
child.stderr.on('data', chunk => {
  stderr += String(chunk);
});

const readStatus = () => {
  try {
    return JSON.parse(readFileSync(statusFile, 'utf8')).status;
  } catch {
    return null;
  }
};

const deadline = Date.now() + 45_000;
let status = null;
while (Date.now() < deadline) {
  status = readStatus();
  if (status?.ready) break;
  await sleep(1000);
}
child.kill();
await sleep(500);

if (status?.ready) {
  console.log('');
  console.log(`GEP sẵn sàng: phiên bản ${status.version}`);
  console.log(`UID app        ${status.appUid ?? '—'}`);
  console.log(`scene/round    ${status.scene || '—'} / ${status.roundNumber || '—'}`);
  console.log(`info / event   ${status.infoUpdates} / ${status.gameEvents}`);
  console.log('Dev mode đã qua xác thực. Vào trận (hoặc spectator) rồi chạy `npm run doctor` để xem field thật.');
  process.exit(0);
}

const lines = stderr
  .split(/\r?\n/)
  .filter(line => /owpm|SECURITY|verification|credential|GEP/i.test(line))
  .slice(-6);
console.error('');
console.error(`GEP chưa sẵn sàng sau 45 giây. Trạng thái: ${status ? JSON.stringify(status) : 'chưa ghi'}`);
if (lines.length) {
  console.error('Log owpm:');
  for (const line of lines) console.error(`  ${line.replace(/^\[[^\]]+\]\s*/, '')}`);
}
process.exit(2);

function run(file, args) {
  return new Promise(done => {
    const p = spawn(file, args, { cwd: hostRoot, stdio: 'inherit', windowsHide: true });
    p.on('exit', code => done(code ?? 1));
  });
}
function sleep(ms) {
  return new Promise(done => setTimeout(done, ms));
}
