// Đọc Overwolf GEP của Valorant và chuyển lên ingest. Dịch từ Spectra Client (services/gepService.ts,
// GPL-3.0-only), chỉ nhánh observer, không UI. Xem NOTICE.md.
//
// Khác bản lưu trữ: chạy trên ow-electron 44 (GEP hiện hành), xin thêm feature `kill`/`death`/`gep_internal`,
// báo rõ cổng chặn khi không có dữ liệu (API thiếu / build chưa qua xác minh = gói 0.0.0 / feature bị từ chối),
// và ghi trạng thái ra `gep-status.json` để `npm run doctor` đọc.
import { writeFileSync } from "fs";
import { log } from "./log";
import {
  DataTypes,
  formatKillfeedData,
  formatRosterData,
  formatRoundData,
  formatScoreboardData,
  GepVersionInfo,
  parseVersionInfo,
} from "./protocol";
import { Ingest } from "./ingest";

// electron chỉ nạp khi chạy thật, để các hàm xử lý sự kiện kiểm thử được ngoài Electron.
const overwolfApp = () => (require("electron").app as OverwolfAppLike).overwolf;
const VALORANT_ID = 21640;
// Feature mà GEP Valorant hiện hành cung cấp và collector này dùng. Thiếu `gep_internal` thì không đọc
// được phiên bản gói, nên vẫn xin để chẩn đoán.
const FEATURES = ["match_info", "me", "game_info", "kill", "death", "gep_internal"];
const MAX_KEYS = 512;

interface OverwolfAppLike {
  overwolf?: {
    packages: PackagesApi;
  };
}
interface PackagesApi {
  gep?: GepPackage;
  on(event: string, listener: (...args: any[]) => void): void;
  removeAllListeners?(event?: string): void;
}
interface GepPackage {
  setRequiredFeatures(gameId: number, features: string[]): Promise<void>;
  on(event: string, listener: (...args: any[]) => void): void;
  removeAllListeners?(event?: string): void;
}

export interface GepStatus {
  /** GEP đã nhận feature và đang nghe event của Valorant. */
  ready: boolean;
  /** Phiên bản gói do Overwolf báo. "0.0.0" = gói rỗng. */
  version: string | null;
  localVersion: string | null;
  publicVersion: string | null;
  /** Gói rỗng: Overwolf chỉ cấp GEP thật cho build đã qua xác minh của họ. */
  stub: boolean;
  error: string | null;
  updating: boolean;
  /** UID Overwolf của app (đọc từ `overwolf.uid` hoặc biến môi trường). */
  appUid: string | null;
  scene: string;
  roundNumber: number;
  phase: string;
  map: string;
  infoUpdates: number;
  gameEvents: number;
  lastInfoAt: number | null;
  lastEventAt: number | null;
  /** Các key GEP đã thấy trong phiên này (chẩn đoán phủ field). */
  keys: string[];
}

interface StatusFile {
  updatedAt: number;
  pid: number;
  overwolf: boolean;
  status: GepStatus;
}

export class GepSession {
  private gep?: GepPackage;
  private enabled = false;
  private ready = false;
  private version: string | null = null;
  private versionInfo: GepVersionInfo = { local: null, public: null, updated: null };
  private error: string | null = null;
  private updating = false;
  private scene = "";
  private roundNumber = 0;
  private roundPhase = "";
  private matchId = "";
  private map = "";
  private gameMode = "";
  private isCustomGame = false;
  private infoUpdates = 0;
  private gameEvents = 0;
  private lastInfoAt: number | null = null;
  private lastEventAt: number | null = null;
  private keys = new Set<string>();
  private statusTimer: NodeJS.Timeout | null = null;
  private attachTimer: NodeJS.Timeout | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private waitTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly ingest: Ingest,
    /** Yêu cầu collector mở/nối lại ingest (vào chọn agent, bắt đầu trận). */
    private readonly requestConnect: () => void,
    /** Đường dẫn `gep-status.json` trong profile; rỗng thì không ghi. */
    private readonly statusFile = "",
  ) {}

  status(): GepStatus {
    return {
      ready: this.ready,
      version: this.version,
      localVersion: this.versionInfo.local,
      publicVersion: this.versionInfo.public,
      stub: this.version === "0.0.0" || this.versionInfo.public === "0.0.0",
      error: this.error,
      updating: this.updating,
      appUid: process.env.OVERWOLF_APP_UID ?? null,
      scene: this.scene,
      roundNumber: this.roundNumber,
      phase: this.roundPhase,
      map: this.map,
      infoUpdates: this.infoUpdates,
      gameEvents: this.gameEvents,
      lastInfoAt: this.lastInfoAt,
      lastEventAt: this.lastEventAt,
      keys: [...this.keys].sort(),
    };
  }
  phase() {
    return this.roundPhase;
  }

  start() {
    const api = overwolfApp();
    if (!api?.packages) {
      this.error =
        "Không có API Overwolf: tiến trình không chạy bằng ow-electron (thiếu GEP trong package.json)";
      log.error(this.error);
      this.flush();
      return;
    }
    api.packages.on("failed-to-initialize", (_e: unknown, info: unknown) => {
      this.error = `GEP không khởi tạo được: ${String(info)}`;
      log.error(this.error);
      this.flush();
    });
    api.packages.on("package-update-pending", (_e: unknown, info: unknown) => {
      if (!Array.isArray(info)) return;
      for (const pkg of info as { name?: string; version?: string }[]) {
        if (pkg?.name !== "gep") continue;
        this.updating = true;
        log.info(`GEP đang cập nhật lên ${String(pkg.version)}`);
      }
      this.flush();
    });
    api.packages.on("ready", (_e: unknown, packageName: string, version: string) => {
      if (packageName !== "gep") return;
      this.version = version;
      this.updating = false;
      log.info(`GEP ${version} sẵn sàng`);
      void this.onReady();
    });
    // Một số bản ow-electron bắn `ready` trước khi listener gắn: tự kiểm tra lại sau 3 giây.
    this.attachTimer = setTimeout(() => {
      if (this.ready) return;
      const gep = api.packages.gep;
      if (gep && !this.gep) {
        log.warn("GEP đã có sẵn nhưng chưa nhận sự kiện ready: gắn trực tiếp");
        void this.onReady();
      }
    }, 3000);
    // Nhịp trạng thái: doctor và Studio cần thấy trạng thái kể cả khi GEP chưa bắn sự kiện nào.
    this.heartbeat = setInterval(() => this.flush(true), 5000);
    this.heartbeat.unref?.();
    // Cổng xác minh build: owpm chỉ phát gói `gep` khi chạy build đã qua xác minh của Overwolf (ow-electron 44
    // đòi `integrity.dll` do Overwolf Ltd ký; chế độ dev đòi dev credentials). Không thấy gói sau 20 giây thì
    // nói rõ việc phải làm, thay vì im lặng chờ. UID app không mở được cổng này (đã đo 10/12/2026).
    this.waitTimer = setTimeout(() => {
      if (this.version || this.error) return;
      const uid = process.env.OVERWOLF_APP_UID ?? "?";
      this.error = `Overwolf không cấp gói gep cho UID ${uid}: build chưa qua xác minh (thiếu integrity.dll do Overwolf Ltd ký hoặc dev credentials)`;
      log.warn(this.error);
      this.flush(true);
    }, 20000);
    this.waitTimer.unref?.();
    this.flush(true);
  }

  private async onReady() {
    const api = overwolfApp();
    const gep = api?.packages.gep;
    if (!gep) {
      this.error = "Overwolf báo GEP sẵn sàng nhưng API packages.gep không có";
      log.error(this.error);
      this.flush();
      return;
    }
    this.gep = gep;
    gep.removeAllListeners?.();
    try {
      // https://overwolf.github.io/api/live-game-data/supported-games/valorant
      await gep.setRequiredFeatures(VALORANT_ID, FEATURES);
      this.ready = true;
      this.error = null;
    } catch (e) {
      this.ready = false;
      this.error = `GEP ${this.version ?? "?"} không nhận feature Valorant: ${
        e instanceof Error ? e.message : String(e)
      }`;
      log.error(this.error);
    }
    gep.on("game-detected", (e: { enable?: () => void }, gameId: number, name: string) => {
      log.info(`Phát hiện game ${String(gameId)} ${String(name)}`);
      if (gameId !== VALORANT_ID) return;
      try {
        e.enable?.();
        this.enabled = true;
      } catch (error) {
        this.error = `Không bật được GEP cho Valorant: ${String(error)}`;
        log.error(this.error);
      }
      this.flush();
    });
    gep.on("new-info-update", (_e: unknown, _gameId: number, ...args: unknown[]) => {
      if (!this.enabled) return;
      for (const data of flattenInfo(args)) {
        try {
          this.processInfoUpdate(data);
        } catch (error) {
          log.error("Lỗi info update", error as Error);
        }
      }
    });
    gep.on("new-game-event", (_e: unknown, _gameId: number, ...args: unknown[]) => {
      if (!this.enabled) return;
      for (const data of flattenEvents(args)) {
        try {
          this.processGameEvent(data);
        } catch (error) {
          log.error("Lỗi game event", error as Error);
        }
      }
    });
    gep.on("error", (_e: unknown, _gameId: number, error: unknown) => {
      this.error = `GEP lỗi: ${String(error)}`;
      log.error(this.error);
      this.enabled = false;
      this.flush();
    });
    this.flush();
  }

  private note(key: string) {
    if (this.keys.size < MAX_KEYS) this.keys.add(key);
  }

  private flush(immediate = false) {
    if (!this.statusFile) return;
    if (this.statusTimer && !immediate) return;
    if (!immediate) {
      this.statusTimer = setTimeout(() => {
        this.statusTimer = null;
        this.flush(true);
      }, 500);
      return;
    }
    this.statusTimer = null;
    const body: StatusFile = {
      updatedAt: Date.now(),
      pid: process.pid,
      overwolf: Boolean(overwolfApp()?.packages),
      status: this.status(),
    };
    try {
      writeFileSync(this.statusFile, JSON.stringify(body, null, 2));
    } catch (error) {
      log.error("Không ghi được gep-status.json", error as Error);
    }
  }

  // Map và game mode đến sớm hơn lúc kết nối ingest xong, nên chờ rồi gửi lại.
  private sendWhenConnected(payload: { type: string; data: unknown }) {
    if (this.ingest.isConnected()) this.ingest.send(payload);
    else setTimeout(() => this.ingest.send(payload), 5000).unref?.();
  }

  private processInfoUpdate(input: any) {
    if (!input || (input.gameId !== undefined && input.gameId !== VALORANT_ID)) return;
    const data = { ...input, value: input.value ?? input.data };
    const key: string = String(data.key ?? "");
    if (!key) return;
    this.infoUpdates++;
    this.lastInfoAt = Date.now();
    this.note(key);
    if (key === "gep_internal" || data.feature === "gep_internal") {
      this.versionInfo = parseVersionInfo(data.value);
      if (this.versionInfo.public === "0.0.0") {
        this.error =
          "Overwolf trả gói GEP rỗng 0.0.0: UID app chưa được đăng ký hoặc build chưa ký số";
        log.warn(this.error);
      }
      this.flush();
      return;
    }
    if (key.includes("scoreboard")) {
      if (data.value == null || ["open", "closed", "close"].includes(data.value)) return;
      const value = JSON.parse(data.value);
      if (value.name === undefined || value.name === "") return;
      this.ingest.send(formatScoreboardData(value));
      return;
    }
    if (key.includes("roster")) {
      const value = JSON.parse(data.value);
      if (value.name === undefined || value.name === "") return;
      this.ingest.send(formatRosterData(value, key));
      return;
    }
    switch (key) {
      case "kill_feed":
        if (data.value == null) return;
        this.ingest.send(formatKillfeedData(JSON.parse(data.value)));
        break;
      case "observing":
        if (data.value == null) return;
        this.ingest.send({ type: DataTypes.OBSERVING, data: data.value });
        break;
      case "round_number":
        if (data.value) this.roundNumber = +data.value;
        break;
      case "round_phase": {
        if (data.value == null) return;
        const formatted = formatRoundData(data.value, this.roundNumber);
        this.ingest.send(formatted);
        this.roundPhase = data.value;
        if ((formatted.data as { roundPhase: string }).roundPhase === "game_end") this.ingest.endMatch();
        break;
      }
      case "match_score":
        if (data.value == null) return;
        this.ingest.send({ type: DataTypes.SCORE, data: JSON.parse(data.value) });
        break;
      case "scene":
        if (data.value == null) return;
        this.scene = data.value;
        // Vào chọn agent là lúc nối ingest cho trận mới.
        if (this.scene === "CharacterSelectPersistentLevel") this.requestConnect();
        break;
      case "game_mode": {
        if (data.value == null) return;
        const mode = JSON.parse(data.value);
        if (!mode || !mode.mode) return;
        this.gameMode = mode.mode;
        this.isCustomGame = mode.custom;
        this.sendWhenConnected({ type: DataTypes.GAME_MODE, data: mode.mode });
        break;
      }
      case "map": {
        if (data.value == null) return;
        // Enum phía server không nhận "Infinity" vì là tên số.
        const map = data.value === "Infinity" ? "Infinityy" : data.value;
        this.map = map;
        this.sendWhenConnected({ type: DataTypes.MAP, data: map });
        break;
      }
      case "match_id":
        if (data.value == null) return;
        this.matchId = data.value;
        break;
      default:
        // health/abilities (chỉ Auxiliary), player_id, state, score, agent, ...: collector này không dùng.
        break;
    }
    this.flush();
  }

  private processGameEvent(data: any) {
    if (!data || (data.gameId !== undefined && data.gameId !== VALORANT_ID)) return;
    const key: string = String(data.key ?? "");
    if (!key) return;
    this.gameEvents++;
    this.lastEventAt = Date.now();
    this.note(key);
    switch (key) {
      case "match_start":
        this.requestConnect();
        this.ingest.send({ type: DataTypes.MATCH_START, data: this.matchId });
        // `enabled` có thể chưa bật nếu game-detected đến sau event đầu tiên.
        break;
      case "spike_planted":
        this.ingest.send({ type: DataTypes.SPIKE_PLANTED, data: true });
        break;
      case "spike_detonated":
        this.ingest.send({ type: DataTypes.SPIKE_DETONATED, data: true });
        break;
      case "spike_defused":
        this.ingest.send({ type: DataTypes.SPIKE_DEFUSED, data: true });
        break;
      case "match_end":
        this.ingest.endMatch();
        break;
      default:
        // scoreboard_screen, kill_feed (trùng), shop, planted_location: bỏ qua như upstream.
        break;
    }
    this.flush();
  }

  stop() {
    if (this.attachTimer) clearTimeout(this.attachTimer);
    if (this.statusTimer) clearTimeout(this.statusTimer);
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.waitTimer) clearTimeout(this.waitTimer);
    this.gep?.removeAllListeners?.();
    this.gep = undefined;
    this.enabled = false;
    this.ready = false;
    this.flush(true);
  }
}

/** ow-electron bắn mỗi update thành một arg; một số bản gói gửi cả khối `info` lồng nhau. */
function flattenInfo(args: unknown[]): any[] {
  const out: any[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, any>;
    if (record.info && typeof record.info === "object") {
      for (const [feature, entries] of Object.entries(record.info as Record<string, any>)) {
        if (!entries || typeof entries !== "object") continue;
        for (const [key, contents] of Object.entries(entries as Record<string, any>)) {
          // GEP gói dữ liệu trong khối `key: { value }` hoặc trả thẳng giá trị.
          const inner =
            contents && typeof contents === "object" && "value" in (contents as object)
              ? (contents as Record<string, any>).value
              : contents;
          out.push({ feature, key, value: inner });
        }
      }
      return;
    }
    if (typeof record.key === "string") return out.push(record);
    if (record.events) return flattenEvents([record]);
  };
  args.forEach(visit);
  return out;
}

/** Event có thể là `{ key, value }`, `{ name, data }` hoặc khối `{ events: [...] }`. */
function flattenEvents(args: unknown[]): any[] {
  const out: any[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, any>;
    if (Array.isArray(record.events)) return record.events.forEach(visit);
    if (typeof record.key === "string") return out.push(record);
    if (typeof record.name === "string") {
      return out.push({ key: record.name, value: record.data ?? record.value });
    }
  };
  args.forEach(visit);
  return out;
}
