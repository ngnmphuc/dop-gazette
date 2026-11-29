# The DoP Gazette

Báo điện tử gom tự động tin về các đạo diễn hình ảnh trên khắp thế giới: phỏng vấn, masterclass, podcast, BTS, video và dự án phim.

**Trang:** https://ngnmphuc.github.io/dop-gazette/

## Trang tự cập nhật thế nào

Trang chạy hoàn toàn bằng script gom tin trên GitHub Actions, **không dùng Claude**, miễn phí với repo Public. Lịch đặt 15 phút/lần; GitHub hay chạy trễ hoặc bỏ lượt khi đông nên thực tế thưa hơn.

Mỗi lượt, `scripts/gather.mjs` đọc:

- Bing News và Google News bằng nhiều thứ tiếng (Anh, Việt, Pháp, Tây Ban Nha, Bồ Đào Nha, Ý, Đức, Ba Lan, Nga, Hàn, Nhật, Trung, Thổ Nhĩ Kỳ, Thái, Indonesia, Ả Rập), xoay vòng theo chủ đề và theo từng tên trong watchlist;
- RSS của báo và hiệp hội (British Cinematographer, Filmmaker, IndieWire, Variety, Deadline, VnExpress, Dân trí…), cộng RSS script tự tìm thấy trên trang chủ của 62 nguồn trong `data/sources.json` và của các báo hay xuất hiện trong kết quả tìm;
- podcast (Team Deakins lần nào cũng đọc, và podcast về quay phim tự tìm thêm trên Apple Podcasts mỗi ngày);
- kênh YouTube và tìm tập podcast trên Apple Podcasts.

Tin chỉ được lấy khi có từ khoá về quay phim hoặc tên người trong watchlist, rồi được xếp loại (Phỏng vấn, Podcast, Video, BTS, Masterclass, Phân tích, Dự án phim, Giải thưởng, Tin ngành) theo từ khoá. Không có bước đọc hiểu hay dịch: tiêu đề và đoạn trích giữ nguyên tiếng gốc; tin không phải tiếng Anh có link **Dịch** mở Google Dịch.

**Ảnh** là ảnh đại diện do chính nguồn cung cấp: ảnh trong RSS, ảnh og:image của trang bài, ảnh thu nhỏ của YouTube, ảnh bìa podcast. Tin không có ảnh (thường là tin qua Google News) hiện dạng chữ; ảnh nào nguồn chặn thì trang tự ẩn.

Mọi tin đã gom được lưu theo ngày trong `data/feed/days/`. Trang **Lưu trữ** cho đọc lại theo ngày. Nút **☆ Lưu** đánh dấu tin để đọc sau trên máy của bạn. Mục **Tuyển chọn** giữ 9 bài tóm tắt tiếng Việt đã xác minh từ trước.

Lần chạy bản tin của Claude (xác minh, tóm tắt tiếng Việt) đã tắt từ 30/11/2026. Muốn bật lại: nhắn Claude, hoặc bật scheduled task "The DoP Gazette – bản tin nghiên cứu" trong claude.ai. Hướng dẫn cho lần chạy đó nằm ở `CLAUDE.md`.

## Cài lên điện thoại Android

1. Mở trang bằng Chrome.
2. Bấm nút **Cài ứng dụng** trên thanh trên cùng, hoặc vào menu ⋮ rồi chọn **Cài đặt ứng dụng** (có máy ghi **Thêm vào màn hình chính**).
3. Ứng dụng có biểu tượng riêng, mở toàn màn hình và đọc lại được tin đã tải khi mất mạng (ảnh cần có mạng).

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
