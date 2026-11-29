# The DoP Gazette

Báo điện tử tổng hợp tài liệu học nghề của các đạo diễn hình ảnh: phỏng vấn, masterclass, podcast, BTS, bài giảng và dự án phim.

**Trang:** https://ngnmphuc.github.io/dop-gazette/

## Trang tự cập nhật thế nào

| Phần | Ai làm | Bao lâu một lần | Chi phí |
|---|---|---|---|
| **Điểm tin** (tin gom tự động, chưa xác minh) | GitHub Actions chạy `scripts/gather.mjs` | Lịch đặt 30 phút/lần; GitHub hay chạy trễ, thực tế khoảng 1 giờ/lần | Miễn phí (repo Public) |
| **Bài đã xác minh** và **dự án phim** | Claude mở trang nguồn, kiểm tra, viết tóm tắt | 6:47 và 18:47 giờ Hà Nội | Usage Claude, 2 lần/ngày |

Script gom tin đọc:

- Bing News và Google News bằng nhiều thứ tiếng (Anh, Việt, Pháp, Tây Ban Nha, Bồ Đào Nha, Ý, Đức, Ba Lan, Nga, Hàn, Nhật, Trung, Thổ Nhĩ Kỳ, Thái, Indonesia, Ả Rập), xoay vòng theo chủ đề và theo từng tên trong watchlist;
- RSS của báo và hiệp hội (British Cinematographer, Filmmaker, IndieWire, Variety, Deadline, VnExpress, Dân trí…);
- podcast (Team Deakins lần nào cũng đọc, và podcast về quay phim tự tìm thêm trên Apple Podcasts mỗi ngày);
- kênh YouTube và tìm tập podcast trên Apple Podcasts.

Nguồn mới bắt gặp trong kết quả tìm được ghi lại ở trang **Phạm vi** để Claude xem xét đưa vào danh sách chính. Nguồn lỗi nhiều lần sẽ tự tạm dừng và thử lại mỗi ngày.

Mọi tin đã gom được lưu theo ngày trong `data/feed/days/`. Trang **Lưu trữ** cho đọc lại theo ngày, chuyên mục, chủ đề, DoP hoặc nguồn. Nút **☆ Lưu** đánh dấu bài để đọc sau trên máy của bạn.

## Cài lên điện thoại Android

1. Mở trang bằng Chrome.
2. Bấm nút **Cài ứng dụng** trên thanh trên cùng, hoặc vào menu ⋮ rồi chọn **Cài đặt ứng dụng** (có máy ghi **Thêm vào màn hình chính**).
3. Ứng dụng có biểu tượng riêng, mở toàn màn hình và đọc lại được tin đã tải khi mất mạng.

Muốn có file APK (không bắt buộc): vào https://www.pwabuilder.com, dán link trang, chọn Android để tạo gói.

## Gom tin ngay

Tab **Actions** → **Gom tin và cập nhật trang** → **Run workflow**.

## Thêm nguồn, từ khoá, kênh

Sửa `config/gather.json`:

- `general`: truy vấn tiếng Anh; `native`: truy vấn tiếng bản địa (`lang` là mã ngôn ngữ);
- `feeds`: RSS (`type`: `craft` lấy mọi tin, `film` và `local` chỉ lấy tin có từ khoá quay phim hoặc tên trong watchlist);
- `podcasts`: tên podcast để tìm feed trên Apple Podcasts; `youtube`: tên kênh (@handle).

Watchlist nằm ở `data/watchlist.json`. Trường `hints` là tên khác; tiền tố mã ngôn ngữ (vd `ko:홍경표`, `ja:宮川一夫`) để tìm bằng tiếng bản địa.

## Lưu ý

Repo đang để **Public**: ai có link đều xem được trang và dữ liệu (watchlist, danh sách nguồn). Không có thông tin cá nhân nào khác trong repo.
