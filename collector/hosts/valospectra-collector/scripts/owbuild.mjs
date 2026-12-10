// Build bản có "integrity" của Overwolf — đường duy nhất để ow-electron 44 nạp gói `gep` thật.
//
//   node scripts/owbuild.mjs
//
// Trước khi chạy, đặt 3 biến môi trường lấy từ Overwolf developer console
// (https://console.overwolf.com — app của bạn > CLI / build keys):
//
//   OW_CLI_EMAIL    email tài khoản developer
//   OW_CLI_API_KEY  API key của CLI
//   OW_BUILD_KEY    public key của app (dùng để kiểm chữ ký lúc chạy)
//
// Vì sao phải có: `@overwolf/ow-electron-builder` gọi API ký của Overwolf
// (`POST https://console-be.overwolf.com/sign/electron` và `/sign/asar`) để lấy về
// `package.json` đã ký, token asar-integrity (nhúng thành resource `OWEINTEGRITY`) và `integrity.dll`.
// Lúc chạy, ow-electron 44 kiểm `integrity.dll` phải do Overwolf Ltd ký rồi mới phát gói `gep`.
// Không có 3 biến này thì builder chỉ log "application will NOT be signed" và bản build vẫn bị chặn.
//
// Script này chạy builder với `--require-ow-signing`: thiếu chứng nhận là dừng và thoát khác 0,
// không tạo ra bản build "trông như xong" mà thực chất không nạp được gói.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hostRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(hostRoot, 'dist-ow');
const unpacked = resolve(outDir, 'win-unpacked');
const exeName = 'Riot Overlay Valorant Collector.exe';

const required = ['OW_CLI_EMAIL', 'OW_CLI_API_KEY', 'OW_BUILD_KEY'];
const missing = required.filter(name => !process.env[name]);

if (missing.length) {
  console.error(`Thiếu biến môi trường: ${missing.join(', ')}`);
  console.error('');
  console.error('Cần tài khoản Overwolf developer (miễn phí) để lấy 3 giá trị này:');
  console.error('  1. Vào https://console.overwolf.com, tạo app cho collector này.');
  console.error('  2. Lấy CLI API key + app build public key.');
  console.error('  3. Đặt biến môi trường rồi chạy lại:');
  console.error('');
  console.error('     $env:OW_CLI_EMAIL="you@example.com"');
  console.error('     $env:OW_CLI_API_KEY="..."');
  console.error('     $env:OW_BUILD_KEY="..."');
  console.error('     npm run owbuild');
  console.error('');
  console.error('Không có 3 giá trị này thì Overwolf không cấp `integrity.dll`, ow-electron 44');
  console.error('dừng ở "validation blocked. missing integrity data" và không có gói `gep`.');
  process.exit(2);
}

const build = spawnSync(process.execPath, [resolve(hostRoot, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json'], {
  cwd: hostRoot,
  stdio: 'inherit',
  windowsHide: true,
});
if (build.status !== 0) {
  console.error('tsc thất bại: sửa lỗi TypeScript trước khi build.');
  process.exit(build.status ?? 4);
}

const builderCli = resolve(hostRoot, 'node_modules/@overwolf/ow-electron-builder/cli.js');
if (!existsSync(builderCli)) {
  console.error('Thiếu @overwolf/ow-electron-builder: chạy npm install trước.');
  process.exit(3);
}

console.log('Gọi Overwolf signing API qua ow-electron-builder (--require-ow-signing)…');
const run = spawnSync(
  process.execPath,
  [
    builderCli,
    '--dir',
    '--publish=never',
    '--config',
    resolve(hostRoot, 'electron-builder.json'),
    '--require-ow-signing',
  ],
  { cwd: hostRoot, stdio: 'inherit', windowsHide: true, env: process.env },
);
if (run.status !== 0) {
  console.error('');
  console.error('Build/ký thất bại. Đọc log phía trên: lỗi thường gặp là API key sai,');
  console.error('app chưa được duyệt trong console, hoặc OW_BUILD_KEY không khớp app.');
  process.exit(run.status ?? 5);
}

const dll = join(unpacked, 'integrity.dll');
const exe = join(unpacked, exeName);
if (!existsSync(dll)) {
  console.error(`Build xong nhưng không thấy ${dll}: Overwolf không trả integrity.dll, GEP sẽ không nạp.`);
  process.exit(6);
}

const sig = spawnSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-Command',
    `$s = Get-AuthenticodeSignature -LiteralPath '${dll}'; $c = $s.SignerCertificate; ` +
      `"$($s.Status)|$($c.Subject)|$($c.Thumbprint)"`,
  ],
  { encoding: 'utf8', windowsHide: true },
);
const [dllStatus, dllSubject] = String(sig.stdout ?? '').trim().split('|');

console.log('');
console.log(`integrity.dll  ${dll}`);
console.log(`chữ ký        ${dllStatus || '—'}`);
console.log(`nhà ký        ${dllSubject || '—'}`);
console.log(`exe           ${exe}`);
console.log('');
console.log('Bước kiểm: chạy exe đó rồi `npm run doctor -- <profileDir>`; dòng `gói GEP` phải chuyển từ');
console.log('`blocked` sang `ok` kèm số phiên bản thật (không phải 0.0.0). Chưa thấy số đó thì chưa có dữ liệu.');

// Đọc UID đã ký để đối chiếu với UID lúc chạy.
try {
  const asar = readFileSync(join(unpacked, 'resources/app.asar'));
  const headerSize = asar.readUInt32LE(12);
  const header = JSON.parse(asar.subarray(16, 16 + headerSize).toString('utf8'));
  const entry = header.files?.['package.json'];
  if (entry) {
    const offset = Number(entry.offset) + 16 + headerSize;
    const raw = asar.subarray(offset, offset + Number(entry.size)).toString('utf8');
    const uid = raw.match(/"uid"\s*:\s*"([a-p]{40})"/)?.[1];
    if (uid) console.log(`UID trong package.json đã ký: ${uid}`);
  }
} catch {
  // Không đọc được asar thì bỏ qua: chỉ là thông tin phụ.
}
