// Chẩn đoán collector native: các cổng chặn GEP (API thiếu, build thiếu integrity, gói rỗng 0.0.0,
// feature bị từ chối) và trạng thái ingest. Đọc file trạng thái do collector ghi, không mở process.
//
//   node scripts/doctor.mjs [profileDir]
//
// Mã thoát: 0 sẵn sàng · 2 bị Overwolf chặn (thiếu integrity.dll / gói rỗng 0.0.0) · 3 chưa có trạng thái
// hoặc chờ dữ liệu · 4 lỗi khác
import { access, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hostRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profileDir = process.argv[2] ? resolve(process.argv[2]) : resolve(hostRoot, 'local/collector-native');
const statusFile = resolve(profileDir, 'gep-status.json');

const exists = path => access(path).then(() => true, () => false);

const checks = [];
const add = (name, state, detail) => checks.push({ name, state, detail });

add('app build (app/main.js)', (await exists(resolve(hostRoot, 'app/main.js'))) ? 'ok' : 'fail', 'npm run build');
add(
  'ow-electron 44 runtime',
  (await exists(resolve(hostRoot, 'node_modules/@overwolf/ow-electron/dist/electron.exe'))) ? 'ok' : 'fail',
  'npm install --ignore-scripts && npm run install:ow',
);
const manifest = JSON.parse(await readFile(resolve(hostRoot, 'package.json'), 'utf8'));
add(
  'manifest khai báo GEP',
  (manifest.overwolf?.packages ?? []).includes('gep') ? 'ok' : 'fail',
  'overwolf.packages phải chứa "gep"',
);

// Cổng xác minh build của ow-electron 44: owpm đòi `integrity.dll` nằm cạnh exe và tệp đó phải được
// Overwolf Ltd ký (OWEINTEGRITY + OWECERT). Không có thì owpm log `validation blocked. missing integrity data`.
const packagedExe = resolve(hostRoot, 'dist/RiotOverlayValorantCollector/RiotOverlayValorantCollector.exe');
if (await exists(packagedExe)) {
  add(
    'integrity build',
    (await exists(resolve(dirname(packagedExe), 'integrity.dll'))) ? 'ok' : 'blocked',
    'owpm 44 đòi integrity.dll do Overwolf Ltd ký: chỉ pipeline build của Overwolf tạo được',
  );
}

let report = null;
try {
  report = JSON.parse(await readFile(statusFile, 'utf8'));
} catch {}

if (!report) {
  add('trạng thái GEP', 'missing', `chưa có ${statusFile} (collector chưa chạy lần nào)`);
} else {
  const { status, pid, updatedAt } = report;
  const ageSec = Math.round((Date.now() - updatedAt) / 1000);
  add('collector sống', 'info', `pid ${pid}, cập nhật ${ageSec}s trước`);
  add('API Overwolf', status.error?.startsWith('Không có API Overwolf') ? 'fail' : 'ok', status.error ?? 'có');
  add(
    'gói GEP',
    status.stub || (!status.version && status.error) ? 'blocked' : status.version ? 'ok' : 'pending',
    status.stub
      ? `${status.version}: Overwolf trả gói rỗng — bản chạy này chưa qua xác minh build của Overwolf`
      : status.version ?? status.error ?? 'chưa nạp',
  );
  add('feature Valorant', status.ready ? 'ok' : 'pending', status.error ?? 'match_info/me/game_info/kill/death/gep_internal');
  add('info update', status.infoUpdates > 0 ? 'ok' : 'pending', `${status.infoUpdates} update, key: ${status.keys.slice(0, 12).join(', ') || '—'}`);
  add('game event', status.gameEvents > 0 ? 'ok' : 'pending', `${status.gameEvents} event`);
  add('scene / round / map', 'info', `${status.scene || '—'} / ${status.roundNumber || '—'} / ${status.map || '—'}`);
}

for (const check of checks) console.log(`${check.state.padEnd(8)} ${check.name.padEnd(26)} ${check.detail}`);

const failing = checks.filter(c => c.state === 'fail');
const blocked = checks.filter(c => c.state === 'blocked');
const waiting = checks.filter(c => c.state === 'missing' || c.state === 'pending');
if (failing.length) process.exit(4);
if (blocked.length) process.exit(2);
if (waiting.length) process.exit(3);
process.exit(0);
