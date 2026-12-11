// Đóng gói bản PLAYER Valorant thành một thư mục/zip nhỏ để gửi cho player, không cần clone repo hay npm install.
//
//   npm run valorant:player:pack
//
// Kết quả: build/valorant-player/ và build/riot-overlay-valorant-player-<commit>.zip
// (không dùng dist/ vì `npm run build` của Studio xoá sạch thư mục đó)
// Danh sách file được lấy bằng cách dò import từ player/app.mjs, nên thêm module mới không phải sửa script này.
// Player chỉ cần Windows x64 + Node.js 20+. Spectra Client chính thức vẫn được tải lúc chạy lần đầu (kiểm SHA256),
// không đóng kèm vào gói. Riêng gói GEP thật (~22 MB) được kèm ở gep-packages/ khi máy build đã có bản pin,
// vì máy chủ Overwolf hiện trả bản rỗng 0.0.0; bỏ kèm bằng --no-gep.
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const host = resolve(root, "collector/hosts/valorant-collector");
const outDir = resolve(root, "build/valorant-player");
const entries = ["player/app.mjs"];
// File được đọc lúc chạy (không qua import): UI tĩnh, thông tin bản Client đã pin, tap nạp vào main process của Client.
const assets = [
  "player/ui/index.html",
  "player/ui/app.js",
  "player/ui/style.css",
  "client/release.json",
  "client/tap/tap.cjs",
];
const allowedPackages = new Set(["ws"]);

const toPosix = (path) => path.split("\\").join("/");

async function collect() {
  const files = new Set();
  const packages = new Set();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.shift();
    if (files.has(file)) continue;
    const absolute = resolve(host, file);
    if (!existsSync(absolute)) throw new Error(`Thiếu file ${file}`);
    files.add(file);
    const source = await readFile(absolute, "utf8");
    const specifiers = [
      ...source.matchAll(/(?:^|\n)\s*import\s[^;]*?from\s*["']([^"']+)["']/g),
      ...source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
    ].map((match) => match[1]);
    for (const spec of specifiers) {
      if (spec.startsWith(".")) {
        queue.push(posix.normalize(posix.join(posix.dirname(file), spec)));
      } else if (!spec.startsWith("node:") && !builtinModules.includes(spec)) {
        packages.add(spec.split("/")[0]);
      }
    }
  }
  for (const pkg of packages) {
    if (!allowedPackages.has(pkg))
      throw new Error(`Gói npm ${pkg} chưa được khai báo trong pack-valorant-player.mjs`);
  }
  return [...files, ...assets];
}

function gitCommit() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
  } catch {
    return "local";
  }
}

const startCmd = `@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Chưa cài Node.js. Trình duyệt sẽ mở trang tải, cài bản LTS rồi chạy lại file này.
  start "" https://nodejs.org/
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)"
if errorlevel 1 (
  echo Node.js quá cũ, cần bản 20 trở lên. Tải bản LTS tại https://nodejs.org/
  pause
  exit /b 1
)
node player\\app.mjs %*
if errorlevel 1 pause
`;

const guide = (commit) => `RIOT OVERLAY - BẢN PLAYER VALORANT (${commit})
=============================================

Gói này đẩy dữ liệu trận (máu, kỹ năng, tiền) và camera của bạn về máy host.
Không cần cùng mạng LAN, không cần tải cả repo.

YÊU CẦU
- Windows 10/11 64-bit.
- Node.js 20 trở lên (https://nodejs.org, chọn bản LTS).
- Valorant đã cài. Lần chạy đầu sẽ tải Spectra Client chính thức (~90 MB, có kiểm SHA256).
- Gói này có kèm gói GEP thật của Overwolf trong gep-packages/ (máy chủ Overwolf hiện trả bản rỗng
  0.0.0 nên máy chưa từng tải đúng sẽ không đọc được trận). Chỉ gửi gói này cho người chơi trong đội,
  đừng đăng lên mạng công khai.

CÁCH DÙNG
1. Giải nén cả thư mục ra một chỗ cố định (ví dụ D:\\valorant-player). Đừng chạy trong file zip.
2. Nháy đúp "Start Player.cmd". Trình duyệt mở http://127.0.0.1:5398/
3. Nhập code 5 ký tự host gửi cho bạn. Đủ 5 ký tự là tự kết nối.
4. Vào trận bình thường. Spectra Client chạy ngầm, camera tự kết nối khi đọc được tên bạn trong trận.

Có thể truyền sẵn code: Start Player.cmd ABCDE

DỪNG
- Bấm "Dừng kết nối" trong trang, hoặc đóng cửa sổ dòng lệnh.

LỖI THƯỜNG GẶP
- "Cổng 5398 đang bị chiếm": đã có một bản player đang chạy, đóng cửa sổ cũ.
- Không vào được trang: kiểm tra cửa sổ dòng lệnh còn mở không.
- Code không đúng / hết hạn: xin host code mới.
- Trang báo "GEP 0.0.0": gói GEP thật chưa được đặt vào local\\spectra\\ow-electron\\. Kiểm tra thư mục
  gep-packages/ còn 2 file .owepk không, rồi chạy lại; nếu vẫn lỗi, xin host bản player mới.

Dữ liệu cục bộ (Spectra Client, profile) nằm trong thư mục local\\ của gói. Xoá cả thư mục là gỡ sạch.
`;

async function zip(folder, target) {
  await rm(target, { force: true });
  const tar = resolve(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
  if (process.platform === "win32" && existsSync(tar)) {
    execFileSync(tar, [
      "-a",
      "-c",
      "-f",
      target,
      "-C",
      dirname(folder),
      relative(dirname(folder), folder),
    ]);
    return;
  }
  execFileSync("zip", ["-qr", target, relative(dirname(folder), folder)], { cwd: dirname(folder) });
}

async function sizeOf(path) {
  return (await stat(path)).size;
}

const files = await collect();
const commit = gitCommit();
await rm(outDir, { recursive: true, force: true });
for (const file of files) {
  await mkdir(dirname(resolve(outDir, file)), { recursive: true });
  await cp(resolve(host, file), resolve(outDir, file));
}

// ws: thuần JS, chép nguyên gói. 7zip-bin: chỉ cần 7za.exe bản win x64 để giải nén Spectra Client (cũng chỉ có x64).
await cp(resolve(root, "node_modules/ws"), resolve(outDir, "node_modules/ws"), { recursive: true });
const sevenZip = resolve(root, "node_modules/7zip-bin");
for (const file of ["index.js", "package.json", "LICENSE.txt", "win/x64/7za.exe"]) {
  await mkdir(dirname(resolve(outDir, "node_modules/7zip-bin", file)), { recursive: true });
  await cp(resolve(sevenZip, file), resolve(outDir, "node_modules/7zip-bin", file));
}

// Gói GEP thật đã pin: từ 12/2026 máy chủ Overwolf trả bản rỗng 0.0.0 nên máy player chưa từng tải
// đúng sẽ không đọc được Valorant. Kèm luôn gói thật để client/ensureGepPackages() đặt vào trước lần chạy đầu.
// Bỏ kèm bằng --no-gep (gói nhẹ, nhưng chỉ dùng được trên máy đã có gói thật).
const gepSourceDir = resolve(host, "local/spectra/packages");
const gepMinBytes = {
  "hhideknibngookbhmhalphpipjeogcfefhobblkk.owepk": 5 * 1024 * 1024,
  "jopghajpapbfooofklncedoalpgiaglgjaokpkon.owepk": 1536 * 1024,
};
let gepBytes = 0;
if (!process.argv.includes("--no-gep") && existsSync(gepSourceDir)) {
  for (const [name, minBytes] of Object.entries(gepMinBytes)) {
    const source = resolve(gepSourceDir, name);
    if (!existsSync(source) || (await stat(source)).size < minBytes) continue;
    await cp(source, resolve(outDir, "gep-packages", name));
    gepBytes += (await stat(source)).size;
  }
}
if (gepBytes) console.log(`[pack] kèm gói GEP thật (${(gepBytes / 1048576).toFixed(1)} MB)`);
else
  console.warn(
    "[pack] KHÔNG kèm gói GEP thật: máy player cần tự có gói 316.x trong %APPDATA% hoặc Client sẽ báo GEP 0.0.0",
  );

const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
await writeFile(
  resolve(outDir, "player-bundle.json"),
  `${JSON.stringify({ name: "riot-overlay-valorant-player", version: pkg.version, commit, builtAt: new Date().toISOString() }, null, 2)}\n`,
);
await writeFile(resolve(outDir, "Start Player.cmd"), startCmd.replace(/\r?\n/g, "\r\n"));
await writeFile(
  resolve(outDir, "HUONG-DAN.txt"),
  `\ufeff${guide(commit)}`.replace(/\r?\n/g, "\r\n"),
);

const zipPath = resolve(root, `build/riot-overlay-valorant-player-${commit}.zip`);
await zip(outDir, zipPath);
console.log(`[pack] ${files.length} file nguồn → ${toPosix(relative(root, outDir))}/`);
console.log(
  `[pack] ${toPosix(relative(root, zipPath))} (${((await sizeOf(zipPath)) / 1048576).toFixed(2)} MB)`,
);
