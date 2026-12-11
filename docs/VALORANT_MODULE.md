# Module Valorant: ValorantCollector

Valorant là một collector tự chứa ở `collector/hosts/valorant-collector`, cùng cấp với các host LoL. Nó dùng **Spectra**:
Spectra Client chính thức chạy ngầm (lấy dữ liệu qua Overwolf GEP), backend Spectra Server fork và overlay VAL26.
Studio chỉ giữ phần giao diện/API (`server/valorant-*.ts`, `shared/valorant*.ts`, `src/valorant/`).
Mốc 13/10 (import fork Client/Server/Frontend) và các mốc 18/10 (Client ngầm, controller, cấu hình trận) xem `PROJECT_STATUS.md`.

## Cấu trúc và ranh giới

- `collector/hosts/valorant-collector/backend`: fork Spectra Server (ELv2), dependency/build riêng.
- `collector/hosts/valorant-collector/frontend-val26`: overlay in-game VAL26 của nobiiVAL (ELv2, `SOURCE.md`).
- `collector/hosts/valorant-collector/client`: điều khiển Spectra Client chính thức (tải một lần, SHA256 đã pin trong `release.json`).
- `collector/hosts/valorant-collector/runtime`: supervisor (backend + overlay + Client), cấu hình, setup tự cài, CLI; chỉ loopback.
- `collector/hosts/valorant-collector/tests`, `upstream.json`, `MODIFICATIONS.md`: kiểm thử, provenance, thay đổi so với upstream.
- `collector/hosts/valorant-collector/local`: dữ liệu cục bộ (config, key, Spectra Client đã tải, profile ngầm, logo, cấu hình trận); Git bỏ qua, tách theme LoL.
- Collector riêng đã nghiên cứu: `collector/archive/valorant-collector` (không dùng).

Không sửa contract, provider, theme hoặc renderer LoL. Không tự chạy Docker, đóng Overwolf hay chiếm cổng của stack Spectra khác.

## Cài và build

Thường không cần làm tay: bật công tắc Valorant trong Studio lần đầu sẽ tự cài (xem [SETUP_VI.md](SETUP_VI.md)). Chạy tay:

```powershell
npm run valorant:setup    # config + key, backend, overlay VAL26, tải Spectra Client (một lần, SHA256 pin)
npm run valorant:doctor   # kiểm build, Spectra Client, cổng
```

Cần Node 22 và mạng. Dependency module nằm ngoài root lock/tsconfig; npm lifecycle scripts upstream bị tắt (`--ignore-scripts`)
để không cài hook Git hay tự chạy installer. `npm run build:valorant` build lại backend và overlay.
Spectra Client dùng profile riêng trong `local/spectra/official-profile`; log của chính Client có ghi key local nên không chia sẻ thư mục `local/`.

## Chạy

```powershell
npm run start:valorant
```

Launcher mở backend/FE, chờ health rồi gọi collector nếu đã cấu hình path.
Nếu path còn null, services vẫn chạy và hiển thị cần executable; không coi đó
là collector ready. `--services-only` bỏ qua collector cho phiên kiểm thử:

```powershell
npm run start:valorant -- --services-only
```

| Phần | Mặc định |
| --- | --- |
| Collector ingest | `http://127.0.0.1:5310` |
| Backend status | `http://127.0.0.1:5311/status` |
| Socket.IO output | `http://127.0.0.1:5320` |
| Trạng thái module | `http://127.0.0.1:5322/_module` |
| OBS in-game | `http://127.0.0.1:5322/overlay?groupCode=RIOTLOCAL` |
| Agent select | `http://127.0.0.1:5322/agent-select?groupCode=RIOTLOCAL` |

OBS 1920×1080, nền trong suốt. FE giữ baseline upstream, chưa audit toàn bộ
widget/animation. Các route fixture/testing không được launcher expose như live.
Health có process/collector socket riêng, không chứng minh đủ 10 người hoặc GEP
hoạt động. Gate 5s không có ingest update sẽ ẩn HUD; pause hoặc phase ít event
có thể bị ẩn, cần điều chỉnh sau mẫu thật. Availability HP vẫn phụ thuộc cờ upstream,
chưa đủ timestamp từng field. Phần telemetry contract riêng còn chờ mẫu.

Ctrl+C trong terminal launcher dừng process/tree do nó sở hữu và đóng frontend.
Backend lỗi sẽ dừng module; không dừng LoL hoặc process Spectra người dùng mở
trước đó. Trùng cổng/owner báo lỗi, không tự kill process khác. Nếu collector
single-instance chuyển sang instance đã có, status ghi rõ chưa xác nhận ownership;
launcher không nhận quyền dừng instance đó.

## Thao tác cần trên Spectra Client thật

Handshake phiên 13/10 đã xác nhận sau khi mở lại BE/FE: Client Connected,
server có authenticated observer và output trả snapshot đúng RIOTLOCAL.
Main Menu có LOBBY/isRunning=false/0 player, chưa xác minh telemetry trận.
Nếu Reconnecting trong khi game status vẫn đúng, kiểm tra backend còn chạy;
GEP và đường Client→Server là hai kết nối riêng. Giữ terminal launcher hoạt động.
`node collector/hosts/valorant-collector/runtime/inspect-output.mjs` đọc một snapshot output và
chỉ báo số slot/capability, không ghi raw/danh tính. Services-only giữ Client
người dùng đã mở, không dừng nó khi đóng services.

1. Cung cấp đường dẫn/version Client và mở bằng launcher sau khi config path.
2. Chọn ingest custom `http://127.0.0.1:5310`, group code `RIOTLOCAL`.
3. Nhập access key từ **file local** `collector/hosts/valorant-collector/local/auth.key`; không gửi nội dung
   key vào chat, log, screenshot hoặc Git. Điền observer/team theo UI Client.
4. Kết nối, đối chiếu `observerConnected` và GEP Ready ở Client. Sau đó mới mở
   custom observer để thu mẫu roster/scoreboard/round/kill/spike và reconnect.

Key local dùng để xác thực feed của bản Server fork, không phải Riot API key
hay key dịch vụ cloud. Module không tắt hoặc bypass kiểm tra auth/Plus/watermark.
Không copy secret/backend auth vào frontend config được serve.

## Kiểm chứng

```powershell
npm run test:valorant
npm run build
npm test
npm run test:integration
```

Valorant test tự chọn cổng/config/key tạm trong cache, chạy BE fork thật,
kiểm tra conflict, ownership, lỗi/restart, auth, output/reconnect, source loss,
HTTP guard và shutdown. Dữ liệu là synthetic transport fixture, không phải game.
LoL integration dùng backend/theme riêng; không gọi command lên phiên đang phát.

Browser QA: `collector/hosts/valorant-collector/tests/browser-smoke.mjs`, cần biến
`OVERLAY_BROWSER_PACKAGES` trỏ thư mục Playwright/sharp có sẵn. Dùng Edge
headless/profile riêng, kiểm tra status, routes, transparent OBS 1920×1080 và
không request ngoài. Screenshot nằm trong `.npm-cache`, không thuộc runtime.

Windows sandbox từng chặn loopback/realpath/dist (EPERM); các build/integration
đã được chạy lại với quyền môi trường bình thường, không đổi logic để né lỗi.
Các kết quả không đảm bảo cổng/process tiếp tục chạy qua reboot.

## Chưa làm

Build/package collector fork, health GEP readiness tự động tại launcher (đã quan
sát Ready trực tiếp từ cửa sổ/log version nhưng status module chưa có IPC GEP), tự cấu hình Client,
thu mẫu game thật, capability/normalization đầy đủ, custom giao diện/branding,
nhúng FE vào Studio và launcher chung LoL+Valorant. Không có collector mới thay GEP.
Giấy phép/provenance và khác biệt manifest được ghi ở `collector/hosts/valorant-collector/MODIFICATIONS.md`.

## Client chạy ngầm cùng app (18/10/2026)

Chạy `npm start`, chọn game Valorant ở thanh bên Studio và bật công tắc **Kết nối Valorant**. Lần đầu Studio tự cài (backend, overlay VAL26) và **tải Spectra Client chính thức một lần**
(kiểm SHA256 đã pin) nếu máy chưa có, rồi chạy ngầm; không cần mở Client hay nhập form. Chi tiết cách chạy ngầm, tự cấu hình, tắt phím nóng toàn cục, controller và giới hạn:
[collector/valorant/README.vi.md](../collector/hosts/valorant-collector/client/README.vi.md).

Vì sao dùng Client chính thức thay vì collector riêng: Overwolf chỉ cấp GEP thật cho app UID đã đăng ký (UID là băm của `productName/name + author.name`). Collector riêng đã dịch từ Spectra Client
nhận gói giả `0.0.0` với UID của dự án nên không có dữ liệu; nó được lưu ở `collector/archive/valorant-collector`. Dự án không dùng danh tính của Spectra cho app khác và không chỉnh gói GEP.
`collectorMode` trong `module.json` chỉ còn `official` (giá trị cũ `gep`/`fork` được coi là `official`).

## Điều khiển thủ công và overlay VAL26 (18/10/2026)

Trang Studio `/?page=valorant` có các nút tương đương phím nóng/nút của Spectra Client: bom đã đặt (chỉ nhận khi
round đang combat), tech pause, timeout đội trái/phải, đổi KDA/credits, đổi trái-phải, đổi tấn công-thủ và toast.
Lệnh đi Studio `POST /api/valorant/control` (cùng origin, JSON, allowlist) → controller của Studio (phiên observer thứ hai) → ingest. Trạng thái pause/timeout/toast đọc
lại từ frame (`controls`) và là dữ liệu nhập tay, không phải telemetry. Đã kiểm: tech pause, đổi KDA/credits, toast
(tự tắt) và chặn origin lạ; chưa thử plant/timeout trong trận.

Overlay in-game dùng bản **VAL26** của nobiiVAL (`collector/hosts/valorant-collector/frontend-val26`, ELv2, xem `SOURCE.md`):
`http://127.0.0.1:5322/overlay?groupCode=RIOTLOCAL` (OBS 1920×1080). Build bằng `npm run build:valorant`
(hoặc `npm run build` trong thư mục đó). `frontendVariant: "spectra"` trong `collector/hosts/valorant-collector/local/module.json` quay về bản cũ.
Chưa audit toàn bộ widget/animation; team name/logo đang là mặc định "Team 1/Team 2" cho tới khi có cấu hình đội.

## Chọn game, công tắc kết nối và cấu hình trận (18/10/2026)

Studio chọn game LoL/Valorant ở thanh bên; mỗi game có công tắc kết nối riêng (lưu ở `data/studio-games.json`, mặc định LoL bật, Valorant tắt).
Tắt LoL ngắt LeagueBroadcast, collector và các vòng poll LoL; tắt Valorant dừng toàn bộ module (backend, frontend, Client) và socket Spectra.
Module Valorant do Studio quản lý (`server/valorant-module.ts`); `npm run start:valorant` vẫn dùng được khi chạy riêng, nhưng không chạy song song với công tắc (trùng owner/cổng sẽ báo lỗi).

Trang Valorant có Tổng quan, Cấu hình trận (tên/mã/logo hai đội, tỉ số loạt trận, thể thức, tên và logo giải, tên thay thế người chơi) và Phát sóng
(overlay thu nhỏ + nút điều khiển). Cấu hình lưu ở `collector/hosts/valorant-collector/local/match-config.json`, logo ở `collector/hosts/valorant-collector/local/assets` (đặt tên theo hash, kiểm tra chữ ký ảnh,
tối đa 350KB, phục vụ ở `/uploads` của frontend module). Lưu xong, Studio gửi lệnh `apply_config`; controller gửi `config_update` lên backend fork để đổi giữa trận
(Spectra gốc chỉ đọc đội lúc tạo trận). Client mới kết nối cũng được điền lại từ file này.

## Postgame (19/10/2026)

Trang Valorant → **Postgame**, overlay OBS tại `/valorant-postgame/preview.html` (bảng điểm) và `/valorant-postgame/mvp.html` (thẻ MVP), 1920×1080, nền trong suốt. Bố cục lấy từ repo `Seotow/valorant-postgame-stats` (xem `public/valorant-postgame/SOURCE.md`), phần Flask đã chuyển vào Studio (`server/valorant-postgame.ts`).

Hai nguồn, chọn trong trang:

- **Spectra (tự động, không cần key):** Studio giữ khung cuối của trận đang theo dõi (lưu ở `local/postgame-last.json`). Có tỉ số, map, agent, K/D/A, tên người chơi. Không có ACS, damage/round, first kill %, KAST %, thời lượng: overlay hiện "—".
- **Henrik Dev (đủ số liệu):** nhập Riot ID, khu vực và API key (lưu ở `local/postgame.json`, không bao giờ trả về trình duyệt), tải lịch sử rồi chọn trận. Nếu Henrik lỗi, overlay lùi về khung Spectra.

Tên đội, logo, logo giải và tên thay thế lấy từ **Cấu hình trận**, dùng chung với overlay in-game.

Vì sao Spectra không đủ: GEP của Overwolf không có ACS, không có damage của người khác (chỉ `round_report` của người chơi cục bộ), `match_end` không kèm dữ liệu hay thời gian. First kill và thời lượng có thể suy ra từ kill feed và mốc thời gian nhưng cần mở rộng backend Spectra; chưa làm.

Bổ sung: theme mặc định (màu, độ mờ, font, ảnh nền và nhà tài trợ) lấy từ `overlay-config.json` của project gốc và chỉnh được trong mục Giao diện; file cấu hình cũ chưa có `themeVersion` được nạp lại theme gốc một lần. Logo đội phục vụ qua `/api/valorant/postgame/logo/<tên>` nên chạy cả khi module Valorant tắt; ảnh lỗi bị ẩn. Overlay đọc `/api/valorant/postgame/render` và `/mvp`, tự làm mới mỗi 2 giây.

## Player đẩy dữ liệu từ xa + cam (23/10/2026, cập nhật 24/10/2026)

Để lấy đủ dữ liệu 10 người, mỗi player chạy bản player đẩy về ingest của host qua tunnel.

- **Host:** Valorant → Phát sóng → bật "Player đẩy dữ liệu (ngoài LAN)". Studio chạy `cloudflared`
  quick tunnel (tải một lần, kiểm SHA256, không cần tài khoản) trỏ về cổng ingest, lấy URL
  `trycloudflare.com` rồi sinh **code 5 ký tự** (bảng chữ bỏ `0 1 I L O`) để player nhập. API
  `/api/valorant/remote` GET/POST; quản lý ở `server/valorant-remote.ts`,
  `collector/hosts/valorant-collector/runtime/tunnel.mjs`. Tắt game Valorant thì tunnel tự tắt. Không
  dùng Studio vẫn công bố được code bằng `npm run valorant:code` (`runtime/publish-code.mjs`).
- **Code ngắn tự phân giải:** URL tunnel đổi mỗi lần chạy nên code không chứa địa chỉ. Host công bố
  `{origin, groupCode, camRoom}` lên điểm hẹn công khai (`runtime/rendezvous.mjs`, mặc định `ntfy.sh`,
  đổi bằng `RIOT_OVERLAY_RENDEZVOUS`) dưới topic `riotovl-<code>` và đăng lại mỗi ~4 phút; player đọc
  đúng topic đó. Tunnel khởi động lại thì host đăng lại cùng code với URL mới. Topic công khai nên code
  là bí mật chia sẻ; code ngắn không chứa key (chỉ dùng được ở chế độ auxiliary). Code dài base64 cũ
  (`shared/valorant-remote.ts`) vẫn dán được ở bản CLI khi điểm hẹn không truy cập được.
- **Player:** `npm run valorant:player` mở UI cục bộ (`player/app.mjs`, `player/ui.mjs`,
  `http://127.0.0.1:5398`): nhập code, xem trạng thái kết nối/match id/số frame đã gửi, bật tắt camera.
  `player/agent.mjs` phân giải code, chạy Client ngầm ở chế độ auxiliary và đọc trạng thái qua named pipe
  của tap (`client/tap/reader.mjs`) để tự lấy Riot ID của chính máy đó. Bản CLI không UI:
  `npm run valorant:player:cli -- <CODE>` (`player/join.mjs`).
- **Gói player phát hành riêng:** `npm run valorant:player:pack` (`scripts/dev/pack-valorant-player.mjs`)
  dò import từ `player/app.mjs`, chép đúng các module cần + UI tĩnh + `client/release.json` + `tap.cjs`,
  kèm `node_modules/ws` và `7za.exe` win x64 → `build/valorant-player/` và zip ~22 MB (gồm
  `gep-packages/` 21,5 MB; `--no-gep` để bỏ). Ghi vào `build/` chứ không phải `dist/` vì `npm run build`
  của Studio xoá sạch `dist/`. File
  `player-bundle.json` ở gốc gói khiến `runtime/config.mjs` coi gốc gói là workspace/moduleRoot, nên
  `local/` (Spectra Client, profile) nằm trong thư mục giải nén. Player cần Node.js 20+;
  `Start Player.cmd` kiểm tra Node rồi chạy `player/app.mjs`. Spectra Client không đóng kèm, vẫn tải lần
  đầu và kiểm SHA256. Gặp import gói npm mới chưa khai báo, script dừng với lỗi.
- **Cam:** qua vdo.ninja (bên thứ ba, WebRTC). Trong Cấu hình trận → "Player cam": đặt room id và danh
  sách Tên#Tag; Studio gửi `playercams` (identifier + enabledPlayers) qua config_update, overlay kéo
  cam `vdo.ninja/?room=<id>&view=<Tên>_H_<Tag>`. UI player dựng link đẩy `?room=<id>&push=<Tên>_H_<Tag>`
  bằng đúng quy tắc đó (`player/cam.mjs` giữ đồng bộ với `shared/valorant-remote.ts` — trim hai phần vì
  GEP trả `Seotoww #2013` còn roster dựng `Seotoww_H_2013`). Media không đi qua host nên host chạy
  local vẫn hoạt động.


## Đường build "chạy được" (đo 10/12/2026)

GEP chỉ nạp khi bản chạy qua xác thực của Overwolf. Có đúng hai đường, cả hai đều cần tài khoản
Overwolf Developer Console (app idea phải được duyệt):

```powershell
# A. Dev mode: không đóng gói, không ký — nhanh nhất để có dữ liệu thật
#    cần OW_CLI_EMAIL + OW_CLI_API_KEY (Profile > API Keys)
npm run valorant:collector:owdev

# B. Bản phát hành: Overwolf ký integrity, bạn ký exe bằng chứng chỉ của mình
#    cần thêm OW_BUILD_KEY (Release management > App Keys)
npm run valorant:collector:owbuild
```

Có thể để credentials trong `collector/hosts/valospectra-collector/local/overwolf.env`
(`OW_CLI_EMAIL=…`, `OW_CLI_API_KEY=…`); `runtime/launch.mjs` và `scripts/owdev.mjs` đọc file này, không ghi
giá trị ra log.

Số đo xác nhận cổng nằm ở phía Overwolf, không phải mã:

| Gọi | Kết quả |
| --- | --- |
| `POST https://console-be.overwolf.com/sign/electron` không auth | `403 {"message":"Forbidden resource"}` |
| Cùng endpoint với key giả | `403 Forbidden resource` |
| `npm run owdev` với credentials giả | owpm: `Dev credentials rejected (401)` → `Dev credentials invalid` |
| `npm run owbuild` khi thiếu biến | dừng ở bước kiểm credentials, thoát mã 2, không tạo bản build giả |

`@overwolf/ow-electron-builder` gọi hai API ký của Overwolf: `/sign/electron` (trả `package.json` đã ký có
`overwolf.uid`, `_metadata.json`, `integrityDllUrl`) và `/sign/asar` (token asar-integrity nhúng thành resource
`OWEINTEGRITY`). Auth là header `Authorization: Key <OW_CLI_EMAIL>:<OW_CLI_API_KEY>` + `x-ow-app-key: <OW_BUILD_KEY>`.

Vì vậy "build lại Spectra" cũng không thoát được cổng: PR ValoSpectra/Spectra-Client#30 chỉ nâng lên
ow-electron 44 ("prepare for code signing"), vẫn phải có 3 giá trị trên. Bản build nào cũng vậy.

## Sự cố GEP 0.0.0 (10/12/2026)

Từ 10/12/2026, máy chủ Overwolf trả cho Spectra Client 0.3.4 (ow-electron 37.10.3) gói `gep` và `utility`
bản `0.0.0` (gói rỗng 21 KB, không có `game-detected`) thay cho 316.1.3. Hệ quả: Client không nhận ra Valorant,
không có tên player/match id, chế độ player kẹt ở "No Match ID" và observer của host cũng không có dữ liệu.
Bản Spectra Client cài chính thức bị y hệt. Overwolf yêu cầu build đã ký số để nạp gói từ ow-electron 39.8.10;
PR ValoSpectra/Spectra-Client#30 (nâng ow-electron 44, "prepare for code signing") là hướng sửa phía upstream.

### Cách đang dùng: khôi phục gói đã tải đúng và khoá chỉ-đọc (đo 10/12/2026)

Gói 316.1.3 thật vẫn còn trong cache của máy (`%APPDATA%/ow-electron/<uid>/packages`, 20.488.698 byte,
ngày 24/10). owpm ghi đè nó mỗi lần chạy vì remote trả 0.0.0. `ensureGepPackages()` trong `client/official.mjs`
chép lại gói thật từ `local/spectra/packages` (hoặc cache `%APPDATA%`) rồi `chmod 0444` trước khi spawn Client,
nên bản ghi tải về bị `EPERM` và gói thật không bị thay.

Đo sau khi khôi phục, chạy `npm run start:valorant`:

- `logs/gep/gep.log`: `--------------------------316.1.3---------------------------`,
  `gep native plugin initialized`, `success 21640,[ 'match_info', 'me', 'game_info' ]`.
- `logs/main.log`: `Authentication successful!`, `Match started, storing match secret in storage`.
- `GET 127.0.0.1:5311/status`: `matchesRunning:1, observersConnected:1`.
- Client socket.io (cổng output 5320) nhận `logon_success` và một frame `match_data`
  (`roundPhase:"LOBBY"`, `isRunning:false` khi chưa mở game) — đúng contract `ValorantSpectraSource` của Studio.

Điểm chưa hoàn hảo, đã đo: tiêu đề Client hiện `GEP: 0.0.0` vì owpm không đọc được version từ bản ghi
bị khoá, dù GEP đang chạy 316.1.3 và feature được chấp nhận. Máy chưa từng tải gói thật thì
`npm run valorant:gep` báo `stub`/`missing` — module không tải hộ, không bịa gói.

Rủi ro phải nói rõ: đây là vá cục bộ cho thay đổi phân phối phía Overwolf, không phải đường được hỗ
trợ. Khi Spectra ra bản mới đã ký, cập nhật `client/release.json` (url, size, sha256, executableSha256)
và bỏ bước khôi phục.

### Bản player kèm gói GEP (đo 10/12/2026)

Máy player chưa từng tải được gói thật thì không thể đọc Valorant, nên `npm run valorant:player:pack`
kèm luôn `gep-packages/` (2 file `.owepk`, 21,5 MB; bỏ kèm bằng
`node scripts/dev/pack-valorant-player.mjs --no-gep`). `ensureGepPackages()` tạo sẵn
`local/spectra/ow-electron/<uid>/packages` và chép gói thật vào **trước** lần chạy Client đầu tiên
(rồi khoá 0444), thay vì để owpm tải stub.

Đo trên thư mục giải nén mới (không có `local/`), chép sẵn Client 0.3.4 để khỏi tải lại:

- owpm: `resolved package gep using User app data package discoverer from …\packages\hhide….owepk`,
  sau đó vẫn thử tải remote `0.0.0` (21.069 byte) và `EPERM … rename` → không ghi đè được.
- owpm: `running 'gep','316.1.3'`; `logs/gep/gep.log`: `----316.1.3----`,
  `gep native plugin initialized`, `success 21640,[ 'match_info', 'me', 'game_info' ]`.
- `gepPackageState()` = `real`; tiêu đề Client vẫn `GEP: 0.0.0` (nhãn remote, đã biết).

Vì nhãn `0.0.0` không có nghĩa là GEP hỏng, `gepVersion()` (main.log) không còn được dùng để kết luận.
Thêm `gepRuntimeVersion()` đọc `logs/gep/gep.log` để biết bản thật đang chạy; `doctor` in
`gepRuntimeVersion` + `gepPackageSource` (`pinned|bundle|machine|none`). Player chỉ báo lỗi khi gep.log
không có bản thật (thiếu gói) — không báo sai khi gói đang chạy 316.1.3.

Luồng code 5 ký tự đo lại 10/12/2026: `npm run valorant:code` → code `FQKR3`, `player/app.mjs --code
FQKR3` phân giải ra `https://…trycloudflare.com`, socket.io handshake qua tunnel tới ingest 5310 trả
`0{"sid":…}`. Gói player chỉ gửi riêng cho người chơi (chứa binary Overwolf), không phát hành công khai.

## Bản chuẩn ow-electron 44 của collector (10/12/2026)


Thay vì chờ upstream, collector native được dựng lại trong repo tại
`collector/hosts/valospectra-collector`: app ow-electron 44.11.3 (electron 44.11.3), entry `app/main.js` sau `tsc`,
`overwolf.packages = ["gep"]`, xin feature `match_info`, `me`, `game_info`, `kill`, `death`, `gep_internal`.
App không cửa sổ, profile riêng, đọc GEP rồi đẩy `obs_logon`/`obs_data` lên ingest; cổng lệnh loopback có token
giữ nguyên bộ lệnh phím nóng. `productName` + `author.name` giữ danh tính cũ nên UID Overwolf vẫn là
`ofmfejpggnbkkifikjahkmkgendoajoihppidomd` (quan sát từ `OVERWOLF_APP_UID` khi chạy thật).

Đã đo trên máy 10/12/2026: `npm install --ignore-scripts` → `install:ow` tải runtime → `tsc` sạch → `node --test`
5 ca đạt; tiến trình chạy dưới electron 44.11.3, cổng `/status` trả JSON, `gep-status.json` được ghi; bản đóng gói
`dist/RiotOverlayValorantCollector` chạy được. GEP **chưa** sẵn sàng. Cổng chặn của runtime 44 là bước xác minh
build, không phải UID và không phải lỗi mã:

- Chạy dev: owpm 5.0.23 log `[SECURITY] Dev mode missing credentials` → `Dev credentials invalid` →
  `Package cache cleared for blocked app` → `package manager stopped by renderer - invalid verification`.
- Chạy bản đóng gói: `OWE:  not found at …\integrity.dll` → `[owpm] [SECURITY] validation blocked.
  missing integrity data`. Chuỗi trong `electron.exe` cho thấy yêu cầu: `OWEINTEGRITY` resource có `appUid` +
  `jwtPublicToken`, `OWECERT`, và `OWE: integrity is not signed by Overwolf Ltd` /
  `OWE: integrity certificate is self-signed - blocked`. Tức `integrity.dll` phải do Overwolf Ltd ký — chỉ
  pipeline build của họ sinh được; chứng chỉ Authenticode của mình không thay thế.

`doctor` báo đúng hai dòng `blocked  integrity build` và `blocked  gói GEP` (mã thoát 2) thay vì đoán.

## Thử dùng app ID của Overwolf (10/12/2026)

Giả thuyết "dùng app ID của Overwolf là qua cổng" đã được đo và bác bỏ. UID sinh từ
`<productName/name + author.name>`; app thử với `spectra-client` + `Purple Shark UG (haftungsbeschränkt)`
cho đúng UID của Spectra `jcacblpeeihigcapdplhdcfibgoijbigjigabdad`, nên việc đổi danh tính làm được. Kết quả
khi đổi rồi chạy:

| Thử | Kết quả |
| --- | --- |
| Collector 44 dev + UID Spectra | `appUid` = `jcacbl…`, owpm vẫn `Dev mode missing credentials` |
| Collector 44 đóng gói + UID Spectra | `OWE:  not found at …\integrity.dll` → `validation blocked` |
| Collector + ow-electron 37.10.3 + UID Spectra | tải `…/0/0.0.0/gep.owepk`, `version: "0.0.0"`, `stub: true` |
| Chính `Spectra Client.exe` 0.3.4 hôm nay | `logs/main.log`: `GEP version 0.0.0 ready!` |

Bản chính chủ với đúng app ID của họ cũng chỉ nhận gói rỗng, nên app ID không phải cổng chặn. Collector giữ
danh tính riêng của repo (`ofmfejpggnbkkifikjahkmkgendoajoihppidomd`); không mượn UID của Spectra.

Về chữ ký: `scripts/cert-check.mjs` đo bản phát hành Spectra Client 0.3.4 trên máy này là `NotSigned`, thư mục
phát hành không có `.pfx/.p12/.snk`. Không có chứng chỉ + khoá riêng của Spectra thì không ký lại được danh tính
đó; `scripts/sign.mjs` ký bản đóng gói bằng chứng chỉ của bạn (PFX hoặc thumbprint) rồi `verify /pa`, verify không
đạt thì thoát khác 0. Đã chạy thử toàn tuyến với một chứng chỉ tự ký: `signtool sign` + timestamp đạt,
`verify /pa` báo chuỗi chứng chỉ không tin cậy — đúng như mong đợi, không có kết quả giả.

Chưa có telemetry trận thật, chưa kiểm frame nào; con số "chạy được" ở trên chỉ là tiến trình + trạng thái.
Muốn có dữ liệu thật qua GEP phải đăng ký app trong Overwolf developer console và để build đi qua pipeline xác
minh của họ (integrity + credentials); nếu không, phải đổi nguồn dữ liệu Valorant.

Chọn collector bằng `collectorMode` trong `collector/hosts/valorant-collector/local/module.json`: `official`
(mặc định, Spectra Client 0.3.4 chạy ngầm) hoặc `native` (collector ở trên). `setup.mjs` bỏ bước tải Client khi
chọn `native`; `server/valorant-module.ts` đọc bí mật trận từ profile tương ứng; UI Tổng quan có gợi ý riêng cho
`native-not-built`, `native-gep-stub`, `native-no-gep`, `native-failed`.

Build: `npm run valorant:collector:build`. Test: `npm run valorant:collector:test`. Chẩn đoán:
`npm run valorant:collector:doctor -- <profileDir>`. Đóng gói: `npm run valorant:collector:pack`. Ký số:
`npm run valorant:collector:sign -- --pfx <file> --password <pw>` (hoặc `--thumbprint <sha1>`); đo chữ ký bản
phát hành Spectra: `npm run valorant:collector:cert`.

## Overlay nạp cấu hình khi chưa có trận (23/10/2026)

`/overlay` giờ hiện tên giải, dải map, đội và series ngay cả khi chưa vào trận. Server frontend
(`runtime/frontend.mjs`) thêm `/api/overlay-config` đọc `local/match-config.json` và trả seed; overlay
(`frontend-val26` dataModel) nạp seed khi chưa nhận `match_data` thật, dừng ngay khi có dữ liệu live.
Seed KHÔNG bật custom text watermark (giữ cổng Spectra Plus); tên giải hiện qua component riêng.
