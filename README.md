<p>
  <img src="docs/assets/vcraft-logo.svg" alt="vCraft Đông Hồ" width="331" />
</p>

<h1>vCraft - Triển lãm số làng tranh Đông Hồ</h1>

<p>
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&amp;logoColor=111827" alt="React 19" />
  <img src="https://img.shields.io/badge/Vite-6-646CFF?logo=vite&amp;logoColor=white" alt="Vite 6" />
  <img src="https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&amp;logoColor=white" alt="NestJS 11" />
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript 5" />
  <img src="https://img.shields.io/badge/MongoDB-47A248?logo=mongodb&amp;logoColor=white" alt="MongoDB" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A522-339933?logo=nodedotjs&amp;logoColor=white" alt="Node.js 22 trở lên" />
</p>

<p>
  <a href="#giới-thiệu">Giới thiệu</a> ·
  <a href="#tính-năng-chính">Tính năng</a> ·
  <a href="#chạy-local">Chạy local</a> ·
  <a href="HUONG_DAN_SETUP.md">Hướng dẫn cài đặt</a>
</p>

## Giới thiệu

**vCraft** là nền tảng web giới thiệu và kết nối làng tranh Đông Hồ với những người yêu văn hóa truyền thống. Website tạo một không gian triển lãm số để người xem khám phá tranh dân gian, tìm hiểu câu chuyện của nghệ nhân và tìm các xưởng đang đón khách tham quan.

Bên cạnh việc trưng bày, vCraft hỗ trợ khách hàng đặt in tranh theo lô, kết nối với các xưởng qua yêu cầu báo giá và theo dõi quá trình chế tác bằng nhật ký sản xuất, mã QR truy xuất nguồn gốc. Ban quản lý làng nghề có thể kiểm duyệt xưởng, chia sẻ tin tức và hỗ trợ phân bổ đơn hàng lớn cho nhiều hộ cùng thực hiện. Dự án hướng đến việc đưa câu chuyện làng nghề đến gần công chúng và hỗ trợ hoạt động sản xuất của nghệ nhân.

## Tính năng chính

- **Triển lãm tranh:** khám phá bộ sưu tập, xem chi tiết tác phẩm, chất liệu và câu chuyện phía sau nét tranh.
- **Nghệ nhân & xưởng:** hồ sơ riêng cho từng xưởng với câu chuyện làm nghề, thư viện ảnh, sản phẩm và lịch đón khách.
- **Bản đồ làng nghề:** tìm xưởng trên bản đồ, xem ảnh, xác định xưởng gần vị trí hiện tại và mở chỉ đường trên Google Maps.
- **Đặt in & báo giá:** tạo yêu cầu theo số lượng, nhận chào giá, lựa chọn và phân bổ đơn cho các xưởng; theo dõi sản xuất đến giao hàng.
- **Nhật ký & QR:** lưu các mốc chế tác kèm hình ảnh và tạo mã QR cho trang truy xuất từng lô tranh.
- **Quản trị & cộng đồng:** quản lý tài khoản, duyệt xưởng, đăng tin tức và theo dõi hoạt động qua dashboard.
- **Tài khoản & phân quyền:** đăng ký, đăng nhập và không gian làm việc riêng cho khách hàng, nghệ nhân và ban quản lý.

| Vai trò | Chức năng tiêu biểu |
| --- | --- |
| Khách hàng / Khách tham quan | Khám phá tranh và xưởng, xem bản đồ, gửi yêu cầu báo giá, theo dõi đơn và truy xuất lô tranh. |
| Nghệ nhân | Quản lý hồ sơ xưởng, đăng sản phẩm, chào giá, cập nhật tiến độ và nhật ký sản xuất. |
| Ban quản lý | Quản lý tài khoản, duyệt xưởng, quản lý tin tức và đề xuất phân bổ đơn hàng. |

### Bản đồ làng nghề

Bản đồ dùng Leaflet/OpenStreetMap, giới hạn zoom quanh làng và tự thử nguồn OSM France khi nền chính tải lỗi. Mỗi ghim xưởng có thông tin và thư viện ảnh; ảnh do chủ xưởng tải lên được hiển thị công khai sau khi lưu và khi xưởng đã được duyệt. Ảnh tư liệu, ảnh minh họa được phân biệt với ảnh do chủ xưởng đăng.

**Vị trí của tôi** hỗ trợ sắp xếp xưởng theo khoảng cách đường thẳng và gợi ý xưởng gần nhất trong danh sách đang lọc. **Chỉ đường** và **Xem ảnh vệ tinh trên Google Maps** mở Google Maps ở tab mới; vị trí chỉ dùng trong phiên trang đang mở. Không cần Google API key. Xem [hướng dẫn xem vệ tinh](HUONG_DAN_GOOGLE_MAPS.md) và [chi tiết ảnh xưởng](docs/MAP.md#ảnh-xưởng-do-chủ-tài-khoản-tải-lên).

## Công nghệ sử dụng

- **Frontend:** React 19, Vite 6, React Router và Leaflet (`frontend/`).
- **Backend:** NestJS 11, TypeScript, REST API và Swagger/OpenAPI (`src/`).
- **Cơ sở dữ liệu:** MongoDB, truy cập qua Mongoose.
- **Xác thực & media:** JWT, phân quyền theo vai trò, tối ưu ảnh WebP và sinh mã QR.

## Chạy local

Yêu cầu **Node.js 22 trở lên** và npm. Các lệnh dưới đây dùng **PowerShell trên Windows**, chạy tại thư mục gốc repo. Trên macOS/Linux, dùng `npm` thay cho `npm.cmd`.

Hướng dẫn chi tiết về cấu hình môi trường, MongoDB, dữ liệu mẫu và xử lý lỗi nằm trong [HUONG_DAN_SETUP.md](HUONG_DAN_SETUP.md).

Lần đầu, chạy tại thư mục gốc repo:

```powershell
npm.cmd ci
npm.cmd run setup
```

Terminal 1 — khởi động MongoDB và giữ terminal mở:

```powershell
npm.cmd run db:dev
```

Đợi `MongoDB ready`, sau đó tại terminal 2:

```powershell
npm.cmd run seed
npm.cmd run dev
```

Mở [website](http://localhost:5173), [Swagger](http://localhost:3000/docs) hoặc [health](http://localhost:3000/api/v1/health). `dev` chạy NestJS và Vite cùng lúc; `Ctrl+C` dừng cả hai. Các lần sau chỉ cần chạy MongoDB và `dev`.

`setup` tạo `.env` với JWT secret ngẫu nhiên, giữ nguyên `.env` đã có. Nếu dùng `.env` cũ, đặt `PUBLIC_URL=http://localhost:5173` để QR mở đúng web phát triển. Muốn xem bản build tại cổng 3000, đặt lại `PUBLIC_URL=http://localhost:3000`, chạy `npm.cmd run build` rồi `npm.cmd start`.

MongoDB dev lưu dữ liệu tại `.local/mongodb-data`; dữ liệu giữ lại sau khi dừng. Không chạy hai instance trên cổng 27017. Có thể dùng MongoDB riêng qua `MONGODB_URI` và bỏ qua `db:dev`. Không commit `.env`.

### Dữ liệu và tài khoản demo

Trên database mới, `seed` tự build backend trước khi nạp 5 tài khoản, 3 xưởng, 6 tranh, 2 lô, 3 tin và 1 yêu cầu báo giá. Script giữ bản ghi hiện có và từ chối chạy trong production. Đây là dữ liệu minh họa để trải nghiệm các luồng của hệ thống.

Mật khẩu chung của tài khoản mới do seed tạo: **`DongHo@2026!`**.

| Email | Vai trò |
| --- | --- |
| `admin@vcraft.local` | Ban quản lý |
| `buyer@vcraft.local` | Khách hàng |
| `artisan@vcraft.local` | Nghệ nhân — Xưởng Nét Mộc |
| `artisan2@vcraft.local` | Nghệ nhân — Xưởng Sắc Điệp |
| `artisan3@vcraft.local` | Nghệ nhân — Xưởng Hồn Quê |

## Cấu trúc dự án

- [src/app.module.ts](src/app.module.ts): ghép các feature module.
- [src/config/](src/config/): kiểm tra biến môi trường.
- [src/database/](src/database/): kết nối MongoDB, đăng ký và export Mongoose model.
- [src/common/](src/common/): validation dùng chung, kiểm tra quyền và decorator người dùng hiện tại.
- [src/modules/](src/modules/): mỗi chức năng có module, controller, service; DTO và schema nằm cạnh chức năng sử dụng.
- [frontend/](frontend/): ứng dụng React, tách khỏi backend.
- [test/](test/): kiểm thử cấu hình và nghiệp vụ E2E.

Xem [kiến trúc backend](docs/ARCHITECTURE.md) để hiểu cách tổ chức module và luồng xử lý.

## Kiểm thử và build

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run test:e2e
npm.cmd run build
```

`test:e2e` tự build backend, cần MongoDB local tại cổng 27017, tạo database `vcraft_test_<timestamp>` riêng và xóa database test sau khi hoàn tất. Không sử dụng database ứng dụng.

## Tài liệu chi tiết

- [Cài đặt, dữ liệu mẫu và xử lý lỗi](HUONG_DAN_SETUP.md).
- [Kiến trúc backend](docs/ARCHITECTURE.md).
- [Bản đồ làng nghề](docs/MAP.md).
- [Lô tranh, nhật ký sản xuất và QR truy xuất](HUONG_DAN_LO_TRANH.md).
