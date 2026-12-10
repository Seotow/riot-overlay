// Kiểm chứng chữ ký số của bản phát hành Spectra Client chính thức và tìm khoá riêng đi kèm.
// Mục đích: trả lời bằng số đo, không bằng suy đoán, câu "build bằng chứng chỉ của Spectra".
//
//   node scripts/cert-check.mjs [đường dẫn Spectra Client.exe]
//
// Kết quả đọc được: trạng thái Authenticode, subject/issuer/thumbprint, và có hay không .pfx/.p12/.snk
// trong thư mục phát hành. Khoá riêng không nằm trong bản phát hành thì không bản build nào mang được
// đúng chữ ký đó — muốn ký thì phải có khoá, không phải chỉ có chứng chỉ công khai.
import { execFileSync } from 'node:child_process';
import { access, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hostRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const defaultExe = resolve(
  hostRoot,
  '../valorant-collector/local/spectra/0.3.4/Spectra Client.exe',
);
const exe = resolve(process.argv[2] ?? defaultExe);

const exists = path => access(path).then(() => true, () => false);

if (!(await exists(exe))) {
  console.error(`Không thấy ${exe}: cài Spectra Client hoặc truyền đường dẫn exe.`);
  process.exit(3);
}

const powershell = command =>
  execFileSync('powershell.exe', ['-NoProfile', '-Command', command], { encoding: 'utf8', windowsHide: true }).trim();

const signature = powershell(
  `$s = Get-AuthenticodeSignature -LiteralPath '${exe}'; $c = $s.SignerCertificate; ` +
    `if ($c) { "$($s.Status)|$($c.Subject)|$($c.Issuer)|$($c.Thumbprint)|$($c.NotAfter.ToString('o'))" } else { "$($s.Status)||||" }`,
);
const [status, subject, issuer, thumbprint, notAfter] = signature.split('|');

// Khoá riêng/định dạng ký có thể nằm rải trong thư mục phát hành: quét đúng những đuôi đó.
const releaseDir = dirname(exe);
const keyFiles = [];
const walk = async (dir, depth = 3) => {
  if (depth < 0) return;
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, depth - 1);
    else if (/\.(pfx|p12|snk|pem|key)$/i.test(entry.name)) keyFiles.push(full);
  }
};
await walk(releaseDir);

console.log(`exe           ${exe}`);
console.log(`status        ${status}`);
console.log(`subject       ${subject || '—'}`);
console.log(`issuer        ${issuer || '—'}`);
console.log(`thumbprint    ${thumbprint || '—'}`);
console.log(`not after     ${notAfter || '—'}`);
console.log(`khoá riêng    ${keyFiles.length ? keyFiles.join(', ') : 'không có trong thư mục phát hành'}`);

if (status !== 'Valid') {
  console.log('');
  console.log('Bản phát hành chính thức không mang chữ ký hợp lệ trên máy này.');
  console.log('Không có chứng chỉ + khoá riêng của Spectra thì không ký lại được đúng danh tính đó.');
  process.exit(2);
}
