# 🚗 HT Parking — Hệ thống Quản lý Bãi đỗ xe Thông minh tích hợp AI Nhận diện Biển số

**HT Parking** là hệ thống ứng dụng web full-stack quản lý bãi đỗ xe dài hạn (Ô tô & Xe máy) theo mô hình **1 Xe = 1 Ô đỗ cố định**, tích hợp **AI nhận diện biển số tự động (Roboflow YOLOv8 + OCR)**, thanh toán **VietQR**, xác thực **Email OTP**, phân quyền **3 vai trò (Khách hàng · Nhân viên · Quản trị viên)** và báo cáo thống kê doanh thu thời gian thực.

---

## 🌐 Triển khai Trực tuyến (Live Deployment)

| Thành phần | Nền tảng | Địa chỉ |
| :--- | :--- | :--- |
| **Frontend (SPA)** | Vercel | https://project-ht-nine.vercel.app |
| **Backend (REST API)** | Render | https://projectht.onrender.com |
| **Health & AI Warmup** | Render | https://projectht.onrender.com/api/health |
| **Database & Auth** | Supabase | PostgreSQL 16 + Supabase Auth |
| **AI Plate OCR** | Roboflow Serverless | YOLOv8 + OCR Workflow |

---

## ✨ Tính năng nổi bật theo 3 vai trò (RBAC)

### 1. 👤 Khách hàng (`user`)
- **Đăng ký & Xác thực Email OTP 6 số**: Chống email ảo, xác thực qua Gmail SMTP / Google Apps Script Web App; hỗ trợ đổi mật khẩu và lưu bền vững phiên đăng nhập khi tải lại trang (`F5`).
- **Khai báo phương tiện bằng AI OCR**: Chụp trực tiếp qua Webcam (WebRTC) hoặc tải ảnh xe → nén ảnh tự động phía client (`800px JPEG`) → Roboflow AI trích xuất biển số chính xác (hỗ trợ cả biển 1 dòng & 2 dòng Việt Nam), có chế độ dự phòng khi ảnh mờ.
- **Thuê chỗ cố định (`1 Xe = 1 Ô đỗ`)**: Xem trước sơ đồ bãi theo từng khu Ô tô / Xe máy, chọn và đổi ô đỗ nguyên tử (không đặt trùng).
- **Thanh toán VietQR & Gia hạn gói cước**: Cổng kích hoạt gói (`ActivationPricing`) lọc gói theo loại xe (tháng / quý / năm), tạo mã VietQR động đúng số tiền, tải biên lai để Nhân viên/Admin đối soát duyệt thủ công.
- **Lịch sử & Hỗ trợ**: Tra cứu lịch sử xe ra/vào chi tiết, chuông thông báo real-time, gửi ý kiến phản hồi/báo sự cố gắn cố định với xe & ô đỗ, quản lý hồ sơ cá nhân (SĐT chuẩn 10 chữ số) và quyền xóa dữ liệu cá nhân.

### 2. 🛂 Nhân viên vận hành (`staff`)
- **Xác thực Email OTP nhân viên**: Kích hoạt tài khoản nhân viên do Quản trị viên cấp.
- **Check-in / Check-out cổng Barie đa chế độ**:
  - **Camera trực tiếp (WebRTC)** (`StaffCamera` & `StaffCheckin`) hỗ trợ quét tay hoặc Auto-Scan định kỳ.
  - **Tải ảnh từ máy** để AI trích xuất biển số (`~3–4 giây`, ảnh quét lặp `< 50 ms` qua SHA-256 cache).
  - **Nhập biển số thủ công** dự phòng tại cổng.
- **Giám sát Sơ đồ bãi đỗ Real-time (`StaffSlotMap`)**: Phân loại trực quan 4 trạng thái (`Trống`, `Đã thuê`, `Đang đỗ`, `Bảo trì`), nhấn vào từng ô xem ngay ảnh thật phương tiện, biển số, thông tin chủ xe và phiên gửi hiện tại.
- **Xử lý lỗi & Ngoại lệ (`StaffExceptions`)**: Mở barie dự phòng, đóng phiên khẩn cấp và ghi nhận nhật ký sự cố.
- **Hỗ trợ & Đối soát thanh toán (`StaffSupport`)**: Xem biên lai VietQR, xác nhận kích hoạt gói, hoàn tiền và phản hồi phiếu hỗ trợ khách hàng.

### 3. 🛡️ Quản trị viên (`admin`)
- **Quản lý Khu & Ô đỗ (`AdminZones`)**: Tạo/cập nhật/xóa khu đỗ Ô tô & Xe máy, sinh hàng loạt hoặc chỉnh sửa từng ô đỗ, theo dõi hạ tầng kỹ thuật (thoát nước, cảm biến, CCTV, chiếu sáng).
- **Thiết lập Bảng giá (`AdminPricing`)**: Quản lý linh hoạt gói cước tháng / quý / năm riêng cho Ô tô và Xe máy.
- **Quản lý Người dùng 360° (`AdminUsers`)**: Danh sách phân trang server-side, tạo tài khoản nhân viên kèm OTP kích hoạt, phân quyền, xem chi tiết xe/ô đỗ/giao dịch từng tài khoản.
- **Kiểm tra Thanh toán (`AdminPayments`)**: Đối soát, phê duyệt, từ chối hoặc hoàn tiền các giao dịch VietQR.
- **Báo cáo & Thống kê chuyên sâu (`AdminReports`)**:
  - Phân tách **Doanh thu Ô tô · Xe máy · Tổng thể** cùng tỷ trọng đóng góp (%).
  - Lọc theo **Từ tháng 11 đến nay**, **Theo tháng**, **Theo tuần (7 ngày)** và **Theo ngày** (theo khung 3 giờ).
  - Biểu đồ cột chồng (Recharts), bảng tổng hợp theo tháng, đối soát giao dịch duyệt/chờ/từ chối và công suất lấp đầy từng khu real-time.

---

## 🏗️ Kiến trúc hệ thống & Công nghệ

```text
┌──────────────────────────────────┐
│  Frontend (React 18 + Vite 5)    │  Hosted on Vercel
│  • 3 Lazy-loaded Dashboards      │  • WebRTC Camera + Client Resize (800px)
│  • Recharts + VietQR             │  • Auto JWT Refresh + Retry + F5 Persist
└────────────────┬─────────────────┘
                 │ HTTPS / REST API (Bearer JWT)
                 ▼
┌──────────────────────────────────┐
│  Backend (Node.js + Express 5)   │  Hosted on Render
│  • RBAC & Ownership Guard (IDOR) │  • Roboflow SHA-256 Cache & Warmup
│  • Native SQL / PL/pgSQL RPC     │  • Gmail SMTP / Apps Script OTP Mailer
└────────┬────────────────┬────────┘
         │                │
         ▼                ▼
┌────────────────┐  ┌─────────────────────────────┐
│ Supabase Cloud │  │ Roboflow Serverless AI      │
│ PostgreSQL 16  │  │ YOLOv8 Plate Detection + OCR│
│ + Auth + ACID  │  │ (custom-workflow-2)         │
└────────────────┘  └─────────────────────────────┘
```

### Công nghệ chính
- **Frontend**: React `18.2`, Vite `5.0`, React Router `7`, Recharts `3`, CSS3 hiện đại, WebRTC `MediaDevices`, Canvas Image Compression.
- **Backend**: Node.js (`>= 22`), Express `5.2`, `@supabase/supabase-js`, `nodemailer`, `cors`, `dotenv`.
- **Cơ sở dữ liệu**: PostgreSQL 16 (Supabase) với Stored Procedures nguyên tử (`reserve_parking_slot`, `transition_parking_session`, `edit_parking_vehicle`, `parking_report`).
- **AI Thị giác máy tính**: Roboflow Serverless Workflow (YOLOv8 + OCR), kết hợp nén ảnh client (`max 800px`, JPEG `0.78`), bộ nhớ đệm SHA-256 (`30 phút TTL`), gộp request trùng lặp và tự động làm nóng container (`/api/health?warm=ai`).

---

## 📁 Cấu trúc mã nguồn

```text
ProjectHT/
├── backend/
│   ├── app.js                         # Khởi tạo Express, CORS, RBAC gates & mount routes
│   ├── index.js                       # Entrypoint server, keep-alive & warmup SMTP/AI
│   ├── config/
│   │   └── supabase.js                # Service-role DB client (auto-retry) & per-request Auth client
│   ├── src/
│   │   ├── auth.js                    # Xác thực JWT Supabase & phân quyền vai trò
│   │   ├── http.js                    # HttpError, validate đầu vào, phân trang, socket guard
│   │   ├── nativeSql.js               # Bộ chuyển đổi truy vấn & RPC sang Supabase client
│   │   ├── roboflow.js                # Tích hợp Roboflow AI OCR, SHA-256 cache & warmup
│   │   ├── subscription.js            # Kiểm tra hiệu lực gói cước khách hàng
│   │   ├── emailVerification.js       # Gửi/xác thực Email OTP (Apps Script HTTPS & SMTP)
│   │   ├── notifications.js           # Gửi thông báo khách hàng & cảnh báo nhân viên
│   │   ├── aiErrorHandler.js          # Middleware phân tích và chuẩn hóa lỗi API
│   │   ├── paymentAi.js               # Hỗ trợ kiểm tra ảnh biên lai chuyển khoản
│   │   ├── privacyEngine.js           # Xử lý yêu cầu quyền riêng tư / xóa dữ liệu
│   │   ├── supportStore.js            # Quản lý phiếu phản hồi & nhật ký sự cố
│   │   └── components/
│   │       ├── Login.js               # Đăng nhập, refresh token, đổi mật khẩu
│   │       ├── Register.js            # Gửi/xác thực OTP đăng ký & xác nhận email nhân viên
│   │       ├── admin/                 # AdminPricing, AdminReports, AdminUsers, AdminZones
│   │       ├── staff/                 # StaffCheckin, StaffExceptions, StaffSlotMap, StaffSupport
│   │       ├── user/                  # Dashboard, UserPayment, UserSlotPicker, VehicleDialog
│   │       └── shared/                # SlotInfoDialog (chi tiết ô đỗ & chủ xe)
│   ├── .env.example                   # Mẫu biến môi trường Backend
│   └── package.json
├── frontend/
│   ├── index.html
│   ├── vercel.json                    # SPA rewrite rules cho Vercel
│   ├── vite.config.js                 # Cấu hình Vite & proxy chịu lỗi /api -> :5000
│   ├── .env.example                   # Mẫu biến môi trường Frontend
│   └── src/
│       ├── App.jsx                    # Điều hướng, kiểm tra phiên & giữ view khi F5
│       ├── style.css                  # Hệ thống giao diện HT Parking
│       ├── lib/
│       │   ├── api.js                 # apiFetch (JWT, auto-refresh, retry, custom timeout)
│       │   ├── imageOptimize.js       # Nén & resize ảnh biển số phía trình duyệt (800px)
│       │   ├── pagination.js          # Xử lý dữ liệu phân trang
│       │   ├── slots.js               # Nhóm & sắp xếp ô đỗ theo khu
│       │   └── tabNotifications.js    # Tính badge thông báo chưa đọc theo tab
│       └── components/
│           ├── Landing.jsx            # Trang chủ công khai & xem trước sơ đồ bãi
│           ├── Login.jsx / Register.jsx / ChangePasswordModal.jsx
│           ├── admin/                 # AdminDashboard, AdminZones, AdminUsers, AdminPricing, AdminPayments, AdminReports
│           ├── staff/                 # StaffDashboard, StaffCheckin, StaffCamera, StaffSlotMap, StaffExceptions, StaffSupport
│           ├── user/                  # Dashboard, ActivationPricing, VehicleCard, VehicleDialog, UserSlotPicker, UserPayment, ParkingHistoryDialog, UserSupportCenter, UserProfileDialog, NotificationMenu, SlotPreviewModal
│           └── shared/                # CameraCapture, SlotInfoDialog, Pagination, ApiNotice
└── README.md
```

---

## 🔒 Mô hình Cơ sở dữ liệu & Bảo mật

- **Toàn vẹn dữ liệu PostgreSQL (ACID)**:
  - Các bảng cốt lõi: `profiles`, `vehicles`, `parking_zones`, `parking_slots`, `parking_sessions`, `pricing_configs`, `transactions`, `notifications`, `support_feedbacks`, `incident_logs`.
  - Ràng buộc duy nhất (`UNIQUE INDEX`): mỗi phương tiện chỉ gắn tối đa **1 ô đỗ**, mỗi phương tiện chỉ có tối đa **1 phiên `active`**, biển số chuẩn hóa không trùng lặp, số điện thoại đúng 10 chữ số (`^[0-9]{10}$`).
  - Các thao tác nhạy cảm (đặt/đổi ô, check-in/check-out, xóa xe) thực thi nguyên tử với khóa dòng `FOR UPDATE`.
- **Bảo mật API**:
  - Toàn bộ quyền truy cập trực tiếp từ `anon` / `authenticated` vào bảng CSDL được thu hồi; mọi thao tác đi qua Express API sử dụng `service_role`.
  - Xác thực JWT trên mọi endpoint bảo vệ, kiểm tra vai trò (`allowRoles`) trước khi truy vấn DB và chặn truy cập chéo tài khoản (IDOR).
  - Giao dịch thanh toán luôn lấy giá gói trực tiếp từ CSDL phía server (không tin giá từ client) và yêu cầu Nhân viên/Admin kiểm tra biên lai xác nhận trước khi kích hoạt chu kỳ sử dụng.

---

## 🔌 Nhóm API chính

| Nhóm | Tiền tố Endpoint | Quyền truy cập | Chức năng |
| :--- | :--- | :--- | :--- |
| **Health & Warmup** | `GET /api/health` (`?warm=ai`) | Công khai | Kiểm tra server & làm nóng Roboflow AI |
| **Xác thực** | `/api/components/Login`, `/Register` | Công khai | Đăng nhập, refresh token, OTP Email, đổi mật khẩu |
| **Phiên hiện tại** | `GET /api/components/AppAuth` | Đã đăng nhập | Trả về thông tin user & vai trò hiện tại |
| **Khách hàng** | `/api/components/user/*` | `user` / `staff` / `admin` | Xe, AI OCR biển số, chọn ô, lịch sử, thanh toán, phản hồi |
| **Nhân viên** | `/api/components/staff/*`, `/shared/*` | `staff`, `admin` | AI Check-in/out, sơ đồ bãi, chi tiết ô, xử lý lỗi, duyệt thanh toán |
| **Quản trị viên** | `/api/components/admin/*` | `admin` | Quản lý khu/ô đỗ, bảng giá, người dùng 360°, báo cáo thống kê |

---

## 🚀 Hướng dẫn Triển khai Production

- **Frontend (Vercel)**: Trỏ Root Directory tới `frontend`, cấu hình biến `VITE_API_BASE_URL=https://<backend-render-url>` (và `VITE_PAYMENT_BANK`, `VITE_PAYMENT_ACCOUNT` nếu dùng VietQR). File `frontend/vercel.json` đã cấu hình sẵn SPA rewrite.
- **Backend (Render)**: Trỏ Root Directory tới `backend`, Build Command `npm install`, Start Command `npm start`. Cấu hình đầy đủ biến môi trường từ `backend/.env.example` (đặt `FRONTEND_ORIGIN` đúng domain Vercel và `ROBOFLOW_API_KEY` bằng Private Key hợp lệ).
