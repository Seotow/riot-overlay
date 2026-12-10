# Hướng dẫn setup Valorant

Tài liệu này hướng dẫn hai vai trò của module Valorant:

- **Host**: máy chạy Riot Overlay Studio, Spectra backend và tunnel nhận dữ liệu.
- **Player**: máy của tuyển thủ, chạy Spectra Client ở chế độ auxiliary để gửi dữ liệu
  và camera về host.

Module dùng Spectra Client chính thức chạy ngầm, backend fork và overlay VAL26. Chưa
coi đây là bằng chứng telemetry game đầy đủ; cần kiểm tra lại trong trận thật trước
buổi phát.

## Chuẩn bị chung

Trên mỗi máy cần Windows, Node.js và mạng Internet. Tại thư mục gốc repository:

```powershell
npm ci
```

Không gửi `auth.key`, mã tunnel hoặc dữ liệu trong `collector/hosts/valorant-collector/local`
vào chat, screenshot hay Git. Thư mục `local/` là dữ liệu riêng của từng máy và đã
được Git bỏ qua.

## Setup host

### 1. Cài module

Có thể để Studio tự cài lần đầu, hoặc chạy trực tiếp:

```powershell
npm run valorant:setup
npm run valorant:doctor
```

Lệnh setup tạo cấu hình và key trong `collector/hosts/valorant-collector/local`,
build backend/overlay và tải Spectra Client chính thức một lần với kiểm tra SHA256.
Cần Node.js 22 trở lên cho các dependency của module.

### 2. Chạy Studio và kết nối Valorant

```powershell
npm run build
npm start
```

Mở Studio tại `http://127.0.0.1:4310/?page=studio`, chọn **Valorant**, rồi bật
**Kết nối Valorant**. Không cần tự mở Spectra Client; Studio quản lý tiến trình do
nó khởi động.

Khi Client đã kết nối, kiểm tra trang Valorant nhận được trạng thái module và frame.
Đây chỉ xác nhận đường truyền hoạt động, không xác nhận đủ 10 player hoặc đủ HP/ability.

### 3. Cho player kết nối ngoài LAN

Trong Studio mở **Valorant → Phát sóng**, bật **Player đẩy dữ liệu (ngoài LAN)**.
Studio sẽ mở cloudflared quick tunnel và sinh code 5 ký tự. Gửi code riêng cho từng
player:

```text
Ví dụ: K7M2P
```

Không cần nhập room camera hoặc danh sách player. Mã camera vdo.ninja được sinh tự
động theo mã tunnel. Khi player auxiliary kết nối, backend tự nhận tên từ roster và
Studio hiển thị tên camera cùng nút **Preview cam**.

Nếu không dùng Studio để mở tunnel:

```powershell
npm run valorant:code
```

Giữ terminal host chạy trong suốt phiên. Code là thông tin riêng; người biết code có
thể tra địa chỉ tunnel và mã camera.

## Setup player

Player cần được host gửi code 5 ký tự.

**Cách nhẹ nhất (không cần repo):** host chạy `npm run valorant:player:pack`, gửi file
`dist/riot-overlay-valorant-player-<commit>.zip` (~0,6 MB) cho player. Player chỉ cần Windows x64 +
Node.js 20+, giải nén rồi nháy đúp `Start Player.cmd` (hướng dẫn kèm trong `HUONG-DAN.txt`).

Hoặc trên máy player có repository:

```powershell
npm ci
npm run valorant:player
```

Trình duyệt mở `http://127.0.0.1:5398/`. Nhập code; đủ 5 ký tự sẽ tự kết nối.
Spectra Client được tải và chạy ngầm nếu máy chưa có. Player không cần mở Spectra
Client thủ công, không cần nhập Riot ID và không cần nhập room.

Trang player chỉ hiển thị:

- tình trạng kết nối tới host;
- tên player tự đọc từ trận;
- nút **Mở camera**;
- nút **Preview camera** để thử webcam;
- nút dừng kết nối.

Camera chỉ truyền hình, microphone và âm thanh hai chiều bị tắt. Khi vào trận, Client
mới có `match_id` và mới gửi auxiliary; hãy giữ trang mở cho tới khi trạng thái chuyển
sang đã kết nối. Cho phép quyền camera khi trình duyệt hỏi.

Để chạy bản dòng lệnh không mở UI:

```powershell
npm run valorant:player:cli -- K7M2P
```

Bản CLI dùng cho kiểm tra kết nối; UI player là cách dùng camera được hỗ trợ.

## Gói GEP 0.0.0 (đo 10/12/2026)

Từ cuối tháng 10/2026, máy chủ Overwolf trả `0.0.0` cho cả Spectra Client chính thức
0.3.4: owpm tải stub ~21 KB và ghi đè gói GEP 316.1.3 thật đã nằm trong cache, nên
Client báo `GEP version 0.0.0 ready!` và không nhận trận. Đo được cùng lúc:

- Client cài sẵn (13/10) vẫn nhận `316.1.3` ngày 24/10, hôm nay nhận `0.0.0`;
- owpm log: `resolving package [gep] remotely [0.0.0] [0.0.0] https://electrondl.overwolf.com/0/0.0.0/gep.owepk`;
- nạp lại đúng gói 316.1.3 đã tải trước đó thì GEP chạy `gep native plugin initialized`,
  `success 21640,[ 'match_info', 'me', 'game_info' ]` và Client `Authentication successful!`.

Module tự khôi phục gói thật trước mỗi lần chạy Client và khoá chỉ-đọc để owpm không
ghi đè. Gói nguồn nằm ở `local/spectra/packages` (chép từ máy đã tải đúng); máy khác
không có gói thật thì lệnh `gep` báo `stub` chứ không tự bịa gói.

```powershell
npm run valorant:gep      # trạng thái gói + khôi phục từ bản pin
npm run valorant:doctor   # gepPackage: real|stub|missing, gepVersionInLog
```

Tiêu đề Client vẫn hiện `GEP: 0.0.0` vì owpm không đọc được version từ bản ghi bị
khoá, nhưng log GEP và danh sách feature là 316.1.3. Đây là khác biệt đã đo, không
phải suy đoán.

## Kiểm tra và dừng

Host có thể chạy bộ kiểm tra module:

```powershell
npm run test:valorant
npm run build
npm run format:check
```

Tắt kết nối player bằng nút **Dừng kết nối** hoặc đóng terminal player. Tắt tunnel
bằng công tắc trong Studio hoặc Ctrl+C ở terminal chạy `valorant:code`. Không tự kill
process lạ đang giữ cổng.

## Giới hạn hiện tại

- Chưa kiểm chứng đủ 10 player và hình camera trong overlay bằng một trận thật.
- Code ngắn không chứa key và chỉ dùng cho chế độ auxiliary.
- Tunnel quick có URL thay đổi khi khởi động lại; code rendezvous được đăng lại để
  player tra địa chỉ hiện tại.
- Không sửa binary hoặc `app.asar` của Spectra Client.

Chi tiết kiến trúc và giới hạn: [docs/VALORANT_MODULE.md](../../../docs/VALORANT_MODULE.md).
