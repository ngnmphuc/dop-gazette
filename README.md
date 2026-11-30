# The DoP Gazette

Báo điện tử gom tự động tin về các đạo diễn hình ảnh trên khắp thế giới: phỏng vấn, masterclass, podcast, BTS, video, dự án phim, và danh sách phim tranh giải ở các liên hoan phim lớn. Giao diện bằng tiếng Anh.

**Trang:** https://ngnmphuc.github.io/dop-gazette/

## Trang tự cập nhật thế nào

Trang chạy hoàn toàn bằng script trên GitHub Actions, **không dùng Claude**, miễn phí với repo Public. Lịch đặt 15 phút/lần; GitHub hay chạy trễ hoặc bỏ lượt khi đông nên thực tế thưa hơn.

Mỗi lượt, `scripts/gather.mjs` đọc:

- Bing News và Google News bằng nhiều thứ tiếng (Anh, Việt, Pháp, Tây Ban Nha, Bồ Đào Nha, Ý, Đức, Ba Lan, Nga, Hàn, Nhật, Trung, Thổ Nhĩ Kỳ, Thái, Indonesia, Ả Rập), xoay vòng theo chủ đề và theo từng tên trong watchlist (tên mới thêm được tìm trước);
- RSS của báo và hiệp hội (British Cinematographer, Filmmaker, IndieWire, Variety, Deadline, MUBI Notebook, RogerEbert.com, Canadian Society of Cinematographers, Filmmakers Academy…), cộng RSS script tự tìm thấy trên trang chủ các nguồn trong `data/sources.json` và các báo hay xuất hiện trong kết quả tìm. VnExpress và Dân trí đã bỏ hẳn (`blockDomains` trong `config/gather.json`: không lấy cả qua tìm kiếm);
- **American Cinematographer (ASC)** qua Google News (`site:theasc.com`), vì theasc.com chặn máy chủ của GitHub (lỗi 520) nên không đọc RSS trực tiếp được; kênh YouTube @AmericanCinematographer;
- podcast (Team Deakins lần nào cũng đọc, và podcast về quay phim tự tìm thêm trên Apple Podcasts mỗi ngày);
- 68 kênh YouTube, đọc theo channel id (không phụ thuộc @handle): kênh nghề (Team Deakins, In Depth Cine, Frame & Reference, BSC, Gaffer & Gear, Meet The Gaffer, Cullen Kelly…), kênh talk/roundtable/hậu trường (The Hollywood Reporter roundtables, Deadline Contenders, Vanity Fair Notes on a Scene, DGA The Director's Cut, American Cinematheque, Film Independent, TIFF, DVDFilmBonus…; bộ lọc `talks` giữ cả video trò chuyện, Q&A, hậu trường dù không có chữ "cinematography"); **ASC Clubhouse Conversations** lấy từ kênh YouTube American Cinematographer và kênh Vimeo của ASC. Podcast Frame & Reference, Go Creative Show, và tìm tập podcast trên Apple Podcasts.
- Mục **Photography & art**: nhiếp ảnh, hội hoạ, thiết kế sân khấu (Aperture, The Eye of Photography, The Art Newspaper, Live Design, Magnum Photos và British Journal of Photography qua Google News, các kênh YouTube về sách ảnh và hội hoạ). Tin từ các nguồn này không lọc theo từ khoá quay phim và chỉ nằm ở mục riêng.

Tin chỉ được lấy khi có từ khoá về quay phim hoặc tên người trong watchlist (trừ nguồn nghề và nguồn Photography & art), rồi được xếp loại (Interview, Podcast, Video, BTS, Masterclass, Analysis, Film project, Awards, Industry news, Photography & art) theo từ khoá. **Dịch sang tiếng Anh:** tin không phải tiếng Anh được dịch tiêu đề và đoạn trích sang tiếng Anh ngay lúc gom (endpoint dịch miễn phí của Google, không cần khoá; tối đa 40 tin mới và 40 tin cũ mỗi lượt). Tiêu đề gốc hiện nhỏ bên dưới; link **Full article in English** mở cả bài qua Google Dịch. Endpoint này không chính thức: nếu bị chặn thì tin giữ nguyên tiếng gốc và được dịch lại ở lượt sau. Tắt bằng `"translate": false` trong `config/gather.json`.

**Ảnh** là ảnh đại diện do chính nguồn cung cấp (ảnh trong RSS, og:image, ảnh YouTube, ảnh bìa podcast). Tin không có ảnh (thường là tin qua Google News) hiện dạng chữ.

Mọi tin đã gom được lưu theo ngày trong `data/feed/days/`. Trang **Archive** cho đọc lại theo ngày. Nút **☆ Save** đánh dấu tin để đọc sau trên máy của bạn. Mục **Editor's picks** giữ 9 bài tóm tắt đã xác minh từ trước (đã dịch sang tiếng Anh).

## Festivals (liên hoan phim)

`scripts/festivals.mjs` chạy 6 giờ/lần (và mỗi lần bấm Run workflow), đọc trang Wikipedia của kỳ mới nhất ở 15 liên hoan (Camerimage, Cannes, Venice, Berlinale, Sundance, Rotterdam, Karlovy Vary, Locarno, TIFF, San Sebastián, Busan, Tokyo, Golden Horse, Red Sea, IFFI Goa) và 3 giải điện ảnh châu Á có hạng mục quay phim (Asia Pacific Screen Awards, Asian Film Awards, Blue Dragon). Với mỗi phim tranh giải: tên phim (và tên gốc), đạo diễn, quốc gia, **đạo diễn hình ảnh** (lấy từ infobox trang Wikipedia của phim; Camerimage ghi sẵn trong bảng), giải đã đoạt; hộp **Camera prizes** gom các giải quay phim (Golden Frog, Best Cinematography…).

Giới hạn: dữ liệu theo Wikipedia, chưa đối chiếu với trang chính thức của liên hoan; phim chưa có trang Wikipedia hoặc trang chưa ghi người quay thì hiện "not listed". Khi trang Wikipedia của kỳ mới có danh sách tranh giải, mục này tự chuyển sang kỳ mới. Thêm liên hoan: thêm một dòng vào `config/festivals.json`.

## Thêm hoặc bỏ tên trong watchlist

Trên trang **Watchlist** của site: gõ tên vào ô **Add a cinematographer** rồi bấm **Add to watchlist**. Trang mở một issue GitHub đã điền sẵn; bấm **Create** (đang đăng nhập tài khoản ngnmphuc). Trong khoảng một phút, workflow `Watchlist from issues` thêm tên vào `data/watchlist.json`, trả lời và đóng issue, rồi chạy một lượt gom tin tìm tên đó trước. Ô "Other spellings" nhận tên khác; tiền tố mã ngôn ngữ (vd `ko:홍경표`, `ja:宮川一夫`, `zh-TW:李屏賓`, `vi:Nguyễn Văn A`) để tìm báo bằng tiếng đó. Nút **Remove** trong bảng tên (hoặc trên trang của từng DoP) bỏ tên theo cách tương tự.

Chỉ issue do chủ repo mở mới được áp dụng; issue của người khác bị bỏ qua. Vẫn có thể sửa tay `data/watchlist.json`.

Watchlist hiện có 256 tên: 115 tên gốc (từ các list DoP trên Letterboxd) và 141 DoP bạn follow trên Instagram/Facebook (trường `src`, ghi chú `Instagram @…`). 15 tên đánh dấu `fav` (DoP có phim bạn chấm điểm cao nhất trên Letterboxd) được xếp đầu bảng tên và được ưu tiên trên trang chủ. Mỗi lượt gom tin tìm 10 tên, tên mới thêm được tìm trước.

## Cài lên điện thoại Android

1. Mở trang bằng Chrome.
2. Bấm nút **Install app** trên thanh trên cùng, hoặc vào menu ⋮ rồi chọn **Cài đặt ứng dụng** (có máy ghi **Thêm vào màn hình chính**).
3. Ứng dụng có biểu tượng riêng, mở toàn màn hình và đọc lại được tin đã tải khi mất mạng (ảnh cần có mạng).

Muốn có file APK (không bắt buộc): vào https://www.pwabuilder.com, dán link trang, chọn Android để tạo gói.

## Gom tin ngay

Tab **Actions** → **Gather news and update site** → **Run workflow** (cũng làm mới danh sách liên hoan phim).

## Thêm nguồn, từ khoá, kênh

Sửa `config/gather.json`:

- `general`: truy vấn tiếng Anh; `native`: truy vấn tiếng bản địa (`lang` là mã ngôn ngữ);
- `feeds`: RSS (`type`: `craft` lấy mọi tin, `film` và `local` chỉ lấy tin có từ khoá quay phim hoặc tên trong watchlist);
- `siteSearches`: báo đọc qua Google News vì trang chặn GitHub (theasc.com, magnumphotos.com, 1854.photography, asianmoviepulse.com);
- `blockDomains`: báo không bao giờ lấy (vnexpress.net, dantri.com.vn);
- `type: "art"` (feeds) hoặc `"section": "art"` (youtube): nguồn của mục Photography & art;
- `podcasts`: tên podcast để tìm feed trên Apple Podcasts (hoặc ghi thẳng `feedUrl`); `youtube`: kênh theo `channelId` (kèm `name`) hoặc `handle`.

## Lưu ý

Repo đang để **Public**: ai có link đều xem được trang và dữ liệu (watchlist, danh sách nguồn). Không có thông tin cá nhân nào khác trong repo.
