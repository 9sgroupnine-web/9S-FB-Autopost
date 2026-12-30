# 9S FB Autopost

Ứng dụng Desktop Windows (**Electron + React + TypeScript + SQLite + Playwright-core/CDP**) hỗ trợ tự động đăng video/Reels lên Facebook bằng **Google Chrome thật**, quản lý nhiều Chrome Profile kèm Proxy, quản lý & theo dõi chỉ số Fanpage, và **bình luận đầu tiên chống nhầm bài cũ**.

## Tính năng chính

1. **Chrome Profiles & Proxy**
   - Hỗ trợ **Profile riêng do app quản lý** (`user-data-dir`, tự đăng nhập 1 lần) và **attach Chrome đang mở qua CDP port**.
   - Gán **1 Proxy riêng / 1 Profile** (`HTTP/HTTPS/SOCKS5`, hỗ trợ `user:pass` thông qua relay cục bộ — không vướng popup xác thực của Chrome), kèm nút **Test IP / độ trễ**.
   - Tạm dừng hàng đợi & cảnh báo ngay khi gặp Login / 2FA / Checkpoint / CAPTCHA (tuyệt đối không bypass).

2. **Quản lý Fanpages & Blocklist**
   - **Quét Page từ via (Chrome Profile)** và **Quét Page từ Trang tính / CSV / Excel**.
   - **Tạo Page nhanh** (Tên Page + Hạng mục), tự thêm vào danh sách quản lý sau khi tạo.
   - **Blocklist Page**: chặn theo cả `page_id` lẫn URL chuẩn hóa. Tự bỏ qua Page đã chặn khi quét lại via/Sheet; các bài đang có sẵn trong hàng đợi **giữ nguyên trạng thái** nhưng **bị khóa không cho đăng** tới khi bỏ chặn.
   - **Check chỉ số & lịch sử snapshot (`post_view_snapshots`)**:
     - Số **Follow** của Page.
     - **Thời gian bài viết/video gần nhất**.
     - Lượt xem của **3 bài/Reels gần nhất**.
     - **Bài tăng view mạnh nhất gần nhất** (`views_mới - views_cũ`; tạm hiển thị bài cao view nhất ở lần quét đầu tiên).
   - **Xem & quét kho Reels đã đăng** của từng Fanpage (thumbnail, tiêu đề, lượt xem, thời gian đăng, mở link).

3. **Nạp dữ liệu chuẩn 4 cột & Lập lịch trong app**
   - Hỗ trợ **Thêm tay**, **Google Sheets CSV (read-only)**, và file **CSV / Excel / TXT**.
   - Bộ cột chuẩn cố định:
     | Cột | Ý nghĩa |
     |---|---|
     | `target_url` | Link Page / Group / Profile / Meta Business Suite |
     | `video_path` | Đường dẫn file video trên máy |
     | `caption` | Caption + hashtag |
     | `comment` | Bình luận đầu tiên (dự phòng từ thư mục `<ten-video>.txt` hoặc file CSV/XLSX nối vào app) |
   - Chống đăng trùng tự động bằng hash `sha256(normalized(target_url) | normalized(video_path) | normalized(caption))`.
   - Điều khiển lập lịch trực tiếp trong giao diện (**Đăng ngay**, **Lịch nội bộ System Tray**, **Hẹn giờ trực tiếp trên MBS**, rải lịch hàng loạt).

4. **Plugin đăng bài đa ngôn ngữ & Bình luận chống nhầm bài cũ**
   - Plugin tách rời: **Meta Business Suite (`mbs`)**, **Fanpage (`fanpage`)**, **Group (`group`)**, **Profile (`profile`)**.
   - Tự nhận diện loại đích từ URL/DOM và **tự chuyển quyền sang Fanpage (Auto-Switch)** kèm xác minh `actor_id = page_id`.
   - Selector **độc lập ngôn ngữ** (ưu tiên DOM cấu trúc + `/api/graphql/` + `<html lang>` + từ điển fallback đa ngôn ngữ).
   - **Dòng đầu mặc định cho bình luận** (`defaultCommentPrefix`, sửa trong Cài đặt, chống ghép trùng, bỏ qua nếu comment rỗng, có xem trước).
   - **Chống bình luận nhầm bài cũ:** snapshot baseline ID trước khi đăng → ưu tiên URL/ID từ `/api/graphql/` / redirect → fallback bắt buộc khớp `(ID ngoài baseline & chưa gắn DB) + (thời gian mới) + (khớp caption)`. Không đủ độ tin cậy → **không đoán bài đầu trang**, gắn cờ **`Chờ xác minh cmt`** kèm screenshot.

## Phát triển & Kiểm thử

```bash
npm install
npm run typecheck
npm test
npm run build
```

## Build & Phát hành Windows EXE (CI/CD)

Đẩy tag phiên bản `v*` (VD: `v1.0.0`) lên GitHub để workflow `.github/workflows/build-and-release.yml` tự động chạy `typecheck`, `vitest`, `electron-vite build`, đóng gói **`9S-FB-Autopost-<version>-Setup.exe`** và phát hành lên **GitHub Releases**.
