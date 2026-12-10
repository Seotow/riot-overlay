// Khởi chạy collector native (ow-electron) cho supervisor. Ghi file cấu hình riêng của lần chạy, sinh
// token cổng lệnh, spawn đúng một child và chỉ dừng đúng child đó.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hostRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const exists = path => access(path).then(() => true, () => false);

/** Đường dẫn các mảnh của collector native sau khi `npm install` + `npm run build`. */
export async function nativePaths() {
  const owRoot = resolve(hostRoot, 'node_modules/@overwolf/ow-electron');
  let exe = null;
  try {
    const requireHost = createRequire(resolve(hostRoot, 'package.json'));
    const resolved = requireHost('@overwolf/ow-electron');
    if (typeof resolved === 'string' && (await exists(resolved))) exe = resolved;
  } catch {}
  const candidates = [
    resolve(owRoot, 'dist/electron.exe'),
    resolve(owRoot, 'dist/ow-electron.exe'),
  ];
  for (const candidate of candidates) if (!exe && (await exists(candidate))) exe = candidate;
  return {
    hostRoot,
    appEntry: resolve(hostRoot, 'app/main.js'),
    exe,
    cli: resolve(owRoot, 'cli.js'),
    configFile: resolve(hostRoot, 'native-config.json'),
    installed: Boolean(exe) && (await exists(resolve(hostRoot, 'app/main.js'))),
  };
}

async function taskkill(pid) {
  if (process.platform !== 'win32') return;
  const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', shell: false });
  await new Promise(ok => { killer.once('exit', ok); killer.once('error', ok); });
}

/**
 * @param {{ config: {ports: Record<string, number>, groupCode: string}, authKey: string, matchConfigFile?: string,
 *   profileDir: string, teamLogoUrl?: string, assetBase?: string, observerName?: string }} options
 */
export async function launchNativeCollector(options) {
  const paths = await nativePaths();
  if (!paths.installed) {
    const error = 'Collector native chưa build: chạy npm run valorant:collector:build';
    return { state: 'not-installed', error, status: () => ({ state: 'not-installed', error }), stop: async () => {}, pid: null };
  }
  const controlPort = await freePort();
  const controlToken = randomBytes(16).toString('hex');
  const keyFile = resolve(dirname(options.profileDir), 'native-auth.key');
  await mkdir(dirname(keyFile), { recursive: true });
  await writeFile(keyFile, options.authKey, { mode: 0o600 });
  await mkdir(options.profileDir, { recursive: true });
  await writeFile(
    paths.configFile,
    JSON.stringify(
      {
        ingestUrl: `http://127.0.0.1:${options.config.ports.ingest}`,
        groupCode: options.config.groupCode,
        keyFile,
        observerName: options.observerName ?? 'Riot Overlay',
        controlPort,
        controlToken,
        teamLogoUrl: options.teamLogoUrl ?? '',
        matchConfigFile: options.matchConfigFile ?? '',
        assetBase: options.assetBase ?? '',
        profileDir: options.profileDir,
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );

  // Dev mode của owpm xác thực bằng tài khoản Overwolf Developer Console. Cho phép để 2 giá trị đó trong
  // `local/overwolf.env` (đã gitignore) thay vì biến môi trường hệ thống; không ghi giá trị ra log.
  const owEnv = await readOwEnv(resolve(paths.hostRoot, 'local/overwolf.env'));
  const env = {
    ...owEnv,
    ...process.env,
    RIOT_OVERLAY_VALORANT_CONFIG: paths.configFile,
    ELECTRON_ENABLE_LOGGING: '0',
  };
  const credentialWarning =
    env.OW_CLI_EMAIL && env.OW_CLI_API_KEY
      ? null
      : 'Thiếu OW_CLI_EMAIL / OW_CLI_API_KEY: owpm sẽ không nạp gói gep (xem docs/VALORANT_MODULE.md, mục dev mode)';
  const child = paths.exe
    ? spawn(paths.exe, [paths.hostRoot], { cwd: paths.hostRoot, windowsHide: true, stdio: 'ignore', shell: false, env })
    : spawn(process.execPath, [paths.cli, paths.hostRoot], { cwd: paths.hostRoot, windowsHide: true, stdio: 'ignore', shell: false, env });

  let state = 'starting';
  let detail = null;
  child.on('error', error => { state = 'failed'; detail = error.message; });
  child.on('exit', code => { if (state !== 'stopping') { state = 'exited'; detail = `exit ${code}`; } });

  const status = async () => {
    if (state !== 'running' && state !== 'starting') return { state, detail };
    try {
      const res = await fetch(`http://127.0.0.1:${controlPort}/status`, {
        headers: { authorization: `Bearer ${controlToken}`, host: `127.0.0.1:${controlPort}` },
        signal: AbortSignal.timeout(900),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      state = 'running';
      return { state, controlPort, ...body };
    } catch (error) {
      detail = error instanceof Error ? error.message : String(error);
      return { state, detail };
    }
  };

  const stop = async () => {
    if (state === 'stopping' || state === 'exited') return;
    state = 'stopping';
    if (child.pid && child.exitCode === null) await taskkill(child.pid);
    await rm(paths.configFile, { force: true });
  };

  return { state, pid: child.pid, controlPort, controlToken, credentialWarning, status, stop };
}

/** Đọc `KEY=VALUE` trong file env cục bộ; không có file thì trả về rỗng. */
async function readOwEnv(file) {
  if (!(await exists(file))) return {};
  const text = await readFile(file, 'utf8');
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

async function freePort() {
  const { createServer } = await import('node:net');
  return new Promise((ok, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => ok(port));
    });
  });
}
