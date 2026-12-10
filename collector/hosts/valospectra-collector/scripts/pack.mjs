// Đóng gói collector thành thư mục chạy được: runtime ow-electron 44 + app đã build + dependency runtime.
// Kết quả: dist/RiotOverlayValorantCollector/RiotOverlayValorantCollector.exe (chưa ký: xem scripts/sign.mjs).
import { cp, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hostRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = resolve(hostRoot, 'dist/RiotOverlayValorantCollector');
const runtimeDir = resolve(hostRoot, 'node_modules/@overwolf/ow-electron/dist');
const appDir = resolve(outRoot, 'resources/app');
const exeName = 'RiotOverlayValorantCollector.exe';

const exists = path => stat(path).then(() => true, () => false);

if (!(await exists(resolve(hostRoot, 'app/main.js')))) {
  console.error('Thiếu app/main.js: chạy npm run build trước.');
  process.exit(2);
}
if (!(await exists(resolve(runtimeDir, 'electron.exe')))) {
  console.error('Thiếu runtime ow-electron: chạy npm run install:ow trước.');
  process.exit(2);
}

await rm(outRoot, { recursive: true, force: true });
await mkdir(outRoot, { recursive: true });
await cp(runtimeDir, outRoot, { recursive: true });
await rename(resolve(outRoot, 'electron.exe'), resolve(outRoot, exeName));

// Chỉ chép dependency runtime (kèm dependency của chúng), không chép devDependency như builder/typescript.
const sourceModules = resolve(hostRoot, 'node_modules');
const manifest = JSON.parse(await readFile(resolve(hostRoot, 'package.json'), 'utf8'));
const wanted = new Set();
const walk = async (names, fromRoot) => {
  for (const name of names ?? []) {
    if (wanted.has(name)) continue;
    if (name.startsWith('@overwolf/')) continue; // runtime ow-electron đã nằm trong bản đóng gói
    wanted.add(name);
    try {
      const pkg = JSON.parse(await readFile(resolve(fromRoot, name, 'package.json'), 'utf8'));
      await walk([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.optionalDependencies ?? {})], fromRoot);
    } catch {
      // Gói không có trên đĩa (optional/native): bỏ qua, runtime sẽ báo nếu thật sự cần.
    }
  }
};
await walk(Object.keys(manifest.dependencies ?? {}), sourceModules);
await mkdir(resolve(appDir, 'node_modules'), { recursive: true });
for (const name of wanted) {
  const from = resolve(sourceModules, name);
  if (!(await exists(from))) continue;
  await mkdir(dirname(resolve(appDir, 'node_modules', name)), { recursive: true });
  await cp(from, resolve(appDir, 'node_modules', name), { recursive: true });
}
await cp(resolve(hostRoot, 'app'), resolve(appDir, 'app'), { recursive: true });
for (const file of ['package.json', 'NOTICE.md', 'LICENSE']) {
  await cp(resolve(hostRoot, file), resolve(appDir, file));
}
await writeFile(
  resolve(appDir, 'package.json'),
  JSON.stringify(
    {
      ...JSON.parse(await readFile(resolve(hostRoot, 'package.json'), 'utf8')),
      main: './app/main.js',
      scripts: {},
      devDependencies: {},
    },
    null,
    2,
  ),
);

console.log(`Đóng gói xong: ${resolve(outRoot, exeName)}`);
console.log('Bước tiếp: npm run sign (cần chứng chỉ code signing của bạn) rồi npm run doctor.');
