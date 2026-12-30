# 9S FB Studio Poster v2.0.0

Ứng dụng Desktop Windows (**Electron + React + TypeScript + SQLite + Playwright-core/CDP**) giao diện tối **Warm Obsidian + Copper/Terracotta**, bố cục **2 cột** xoay quanh từng **VIA Facebook** (`Danh sách VIA` dọc + bảng **`Báo Cáo`** toàn chiều rộng).

## Tính năng chính
1. **Logo & Icon 9S FB Studio Poster** — giữ nguyên bảng màu xanh dương → cyan & cam → vàng của **9S-Group**, gắn trực tiếp trên header app, cửa sổ, System Tray và bộ cài `.exe`.
2. **Trao đổi dữ liệu với Reel Studio** — nạp `content-pack.json`, nạp file `JSON/CSV`, xuất báo cáo về thư mục trao đổi (`reel-exchange`), tải JSON, theo dõi **Lịch sử đã đăng**, mở **Thư mục Poster / Trao đổi**, **Test Proxy**, **Cập nhật** (kiểm tra GitHub Releases).
3. **Quản lý đa VIA Facebook**
   - Mỗi VIA có riêng: **Link Google Sheet**, **Proxy** (`HTTP/HTTPS/SOCKS5`, có `user:pass` qua local relay không popup auth + **Xóa proxy hiện tại**), **Nghỉ giữa bài (giây)**, **Cách tối thiểu (giờ)**, **Tiền tố bình luận Link Chap**, và thư mục **Chrome Extension (`Ext`)**.
   - **Login Chrome thủ công** hoặc **Login Cookie** (dán JSON Cookie-Editor hoặc chuỗi `c_user=...; xs=...;`).
   - Nút batch: **`Check VIA tích`**, **`Chạy Sheet tích`**, **`Dừng tất cả`**, **`Tải lại`**.
   - Báo cáo & nhật ký chi tiết per-VIA (kèm ảnh chụp lỗi và nút thử lại bình luận `Chờ xác minh cmt`).
4. **Bảng `Báo Cáo` (đã tối giản, không có cột phải Video & không có cột `TB`)**
   - **Nạp Page từ Sheet** / **Nạp Page từ VIA** / **Dán list Page** / **+ Tạo Page nhanh** (Tên + Hạng mục) / **Xóa Mất/0v** / **Xóa đã tích**.
   - **Chặn Page (Blocklist)** theo cả `page_id` lẫn URL chuẩn hóa: tự bỏ qua khi quét từ VIA/Sheet và khóa không cho đăng bài đang chờ.
   - Cột: **Page** · **Follow** · **3 bài gần** · **Max view / Tăng mạnh** (lịch sử snapshot) · **Cuối** · **TT** (`Còn` / `Reach` / `Mất` / `Lỗi`) · **Video / Chặn** (`Reels` đã quét + `Chặn`).
5. **An toàn bình luận & đa ngôn ngữ**
   - Selector độc lập ngôn ngữ (`/api/graphql/` + DOM cấu trúc + `<html lang>` + từ điển fallback), tự chuyển quyền sang Fanpage (Auto-Switch).
   - **Chống bình luận nhầm bài cũ:** baseline ID trước khi đăng + khớp ID mới / thời gian / caption; không đoán mò bài đầu trang.
   - Tự dừng & báo xử lý tay nếu gặp Login / 2FA / Checkpoint / CAPTCHA.

## Phát triển & Kiểm thử
```bash
npm install
npm run typecheck
npm test
npm run build
```

## Build & Phát hành Windows EXE
Đẩy tag `v*` (VD: `v2.0.0`) lên GitHub để `.github/workflows/build-and-release.yml` tự build và phát hành **`9S-FB-Autopost-<version>-Setup.exe`** lên **GitHub Releases**.
