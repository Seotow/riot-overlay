# Collector Valorant chuẩn (ow-electron 44)

App ow-electron không cửa sổ: đọc Overwolf GEP của Valorant rồi gửi lên ingest của backend Spectra local
(`obs_logon` / `obs_data`). Thay cho Spectra Client 0.3.4 pin sẵn — bản đó chạy ow-electron 37.10.3 nên từ
10/12/2026 Overwolf trả gói `gep` rỗng `0.0.0` và client không nhận ra game.

## Thành phần

- `src/` → `app/` (TypeScript, `tsc`), entry `app/main.js`.
- `runtime/launch.mjs`: supervisor gọi để spawn đúng một child collector, sinh token cổng lệnh, ghi config lần chạy.
- `scripts/doctor.mjs`: đọc `gep-status.json`, nói rõ đang chặn ở cổng nào.
- `scripts/sign.mjs`: nối chứng chỉ EV của bạn vào bước ký số.

## Build

```powershell
cd collector/hosts/valospectra-collector
npm install --ignore-scripts --no-audit --no-fund
npm run install:ow      # tải runtime ow-electron 44.11.3 (một lần, ~110 MB)
npm run build           # tsc → app/
npm test                # kiểm phần dịch GEP trên bản build thật
```

Hoặc từ gốc repo: `npm run valorant:collector:build`.

## Bốn cổng chặn GEP (theo thứ tự gặp)

1. **Runtime sai**: chạy bằng `electron` thường → không có `app.overwolf`. Trạng thái ghi
   `Không có API Overwolf`. Phải chạy bằng ow-electron và `package.json` phải có
   `"overwolf": { "packages": ["gep"] }`.
2. **Build chưa qua xác minh của Overwolf** (cổng thật của ow-electron 44):
   - Chạy dev (`npx ow-electron .`): owpm log `[SECURITY] Dev mode missing credentials` →
     `Dev credentials invalid` → `Package cache cleared for blocked app` → `package manager stopped by
     renderer - invalid verification`. Cần dev credentials do Overwolf cấp cho đúng app UID.
   - Chạy bản đóng gói: `OWE:  not found at …\integrity.dll` → `[owpm] [SECURITY] validation blocked.
     missing integrity data`. Runtime 44 kiểm `integrity.dll` cạnh exe và đòi tệp đó **do Overwolf Ltd ký**
     (resource `OWEINTEGRITY` có `appUid` + `jwtPublicToken`, `OWECERT`; log `OWE: integrity is not signed by
     Overwolf Ltd`, `OWE: integrity certificate is self-signed - blocked`). Chỉ pipeline build của Overwolf
     sinh được tệp này; `doctor` báo dòng `blocked  integrity build`.
3. **Gói `gep` rỗng `0.0.0`**: runtime cũ (37.10.3) không có cổng integrity nhưng Overwolf trả
   `https://electrondl.overwolf.com/0/0.0.0/gep.owepk` — gói rỗng, `version: "0.0.0"`, không có
   `game-detected`. Đây là quyết định phía server của Overwolf cho bản chưa xác minh.
4. **Feature bị từ chối**: `setRequiredFeatures` ném lỗi, trạng thái ghi rõ message. Collector vẫn giữ
   kết nối ingest và chờ; `gep_internal` vẫn báo phiên bản để biết gói đã nạp hay chưa.

## App ID không mở được cổng (đo 10/12/2026)

UID Overwolf sinh từ `<productName/name + author.name>`. Đo bằng app thử: `spectra-client` +
`Purple Shark UG (haftungsbeschränkt)` cho đúng UID của Spectra Client
`jcacblpeeihigcapdplhdcfibgoijbigjigabdad`, nên đổi danh tính là làm được. Đã thử và đo tiếp:

| Thử | Kết quả đo |
| --- | --- |
| Collector 44 (dev) + UID Spectra | `appUid` = `jcacbl…`, owpm vẫn `Dev mode missing credentials` |
| Collector 44 (đóng gói) + UID Spectra | `OWE:  not found at …\integrity.dll` → `validation blocked` |
| Collector + ow-electron 37.10.3 + UID Spectra | tải `…/0/0.0.0/gep.owepk`, `version: "0.0.0"` |
| Chính `Spectra Client.exe` 0.3.4 hôm nay | `logs/main.log`: `GEP version 0.0.0 ready!` |

Kết luận: UID không phải cổng chặn. Bản chính chủ với đúng app ID của họ cũng chỉ nhận gói rỗng, nên chặn
nằm ở bước xác minh build/credentials phía Overwolf. Vì vậy collector giữ danh tính riêng của repo, không
mượn UID của Spectra.

## Đóng gói và ký số

```powershell
npm run pack        # dist/RiotOverlayValorantCollector/RiotOverlayValorantCollector.exe
npm run sign -- --pfx "C:\cert\sign.pfx" --password "…"
npm run sign -- --thumbprint <sha1>     # chứng chỉ trong Cert:\CurrentUser\My
npm run sign -- --official              # đo chữ ký bản phát hành Spectra trước
npm run cert-check                      # trạng thái Authenticode + khoá riêng đi kèm
```

`sign.mjs` ký bằng `signtool` rồi `verify /pa`; verify không đạt thì thoát khác 0, không báo thành công giả.
Bản phát hành Spectra Client 0.3.4 trên máy này đo được `NotSigned`, và thư mục phát hành không có
`.pfx/.p12/.snk` — không có chứng chỉ + khoá riêng của Spectra để ký lại đúng danh tính đó. Chữ ký
Authenticode của bạn không thay được `integrity.dll` của Overwolf: hai lớp khác nhau, cổng 2 vẫn chặn.

## Chạy

```powershell
$env:RIOT_OVERLAY_VALORANT_CONFIG="<file cấu hình lần chạy>.json"
npx ow-electron .
npm run doctor -- "<profileDir>"
```

File cấu hình do `runtime/launch.mjs` sinh khi supervisor bật module; chạy tay thì chép mẫu trong
`runtime/launch.mjs` (các khoá `ingestUrl`, `groupCode`, `keyFile`, `controlPort`, `controlToken`,
`teamLogoUrl`, `matchConfigFile`, `assetBase`, `profileDir`).

## Dữ liệu đọc được

`match_info` (round, phase, score, game_mode, map, roster, scoreboard, kill_feed, observing),
`me`, `game_info` (scene, state), `kill`, `death`, `gep_internal`. Event: `match_start`, `match_end`,
`spike_planted`, `spike_defused`, `spike_detonated`, `kill_feed`, `shop`.

Mode observer cần máy chạy collector là spectator/coach của custom game. `round_report` (damage) chỉ có
của người chơi cục bộ và không đi qua đường observer; collector này không gửi, không giả giá trị.
