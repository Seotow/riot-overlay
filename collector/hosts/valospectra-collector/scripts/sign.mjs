// Ký số bản đóng gói. Nhận chứng chỉ bạn thật sự có khoá riêng:
//
//   node scripts/sign.mjs --pfx "C:\cert\riotsign.pfx" --password "…"
//   node scripts/sign.mjs --thumbprint <sha1>            # chứng chỉ trong Cert:\CurrentUser\My
//   node scripts/sign.mjs --official                     # đo bản phát hành Spectra trước
//
// Ký xong thì verify bằng signtool /pa. Không tự tạo chứng chỉ, không giả trạng thái ký.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hostRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(hostRoot, 'dist/RiotOverlayValorantCollector/RiotOverlayValorantCollector.exe');
const signtool =
  process.env.RIOT_OW_SIGNTOOL ??
  (() => {
    for (const kit of ['10.0.26100.0', '10.0.22621.0', '10.0.19041.0']) {
      for (const arch of ['x64', 'x86']) {
        const candidate = `C:/Program Files (x86)/Windows Kits/10/bin/${kit}/${arch}/signtool.exe`;
        if (existsSync(candidate)) return candidate;
      }
    }
    return 'signtool.exe';
  })();

const args = process.argv.slice(2);
const value = flag => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

if (args.includes('--official')) {
  const check = spawnSync(process.execPath, [resolve(hostRoot, 'scripts/cert-check.mjs')], { stdio: 'inherit' });
  console.log('');
  console.log('Đo xong: chứng chỉ của Spectra không nằm trong bản phát hành (không có khoá riêng).');
  console.log('Cần chứng chỉ code signing + khoá riêng của chính bạn để ký bản đóng gói này.');
  process.exit(check.status ?? 2);
}

const pfx = value('--pfx');
const password = value('--password');
const thumbprint = value('--thumbprint');

if (!pfx && !thumbprint) {
  console.error('Cần --pfx + --password hoặc --thumbprint. Không có khoá riêng thì không ký được.');
  process.exit(2);
}
await access(target).catch(() => {
  console.error(`Thiếu ${target}: chạy npm run pack và npm run build trước.`);
  process.exit(3);
});

const certArgs = pfx
  ? [`/f`, pfx, ...(password ? ['/p', password] : [])]
  : ['/sha1', thumbprint];

const sign = spawnSync(
  signtool,
  ['sign', ...certArgs, '/fd', 'sha256', '/tr', 'http://timestamp.digicert.com', '/td', 'sha256', target],
  { stdio: 'inherit', windowsHide: true },
);
if (sign.status !== 0) {
  console.error('Ký thất bại. Kiểm lại đường dẫn chứng chỉ, mật khẩu, và quyền khoá riêng.');
  process.exit(sign.status ?? 4);
}

const verify = spawnSync(signtool, ['verify', '/pa', '/v', target], { stdio: 'inherit', windowsHide: true });
if (verify.status !== 0) {
  console.error('Đã ký nhưng verify /pa không đạt: chứng chỉ chưa được tin cậy trên máy này.');
  process.exit(verify.status ?? 5);
}
console.log(`Ký + verify đạt: ${target}`);
