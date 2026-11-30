# The DoP Gazette

Báo điện tử gom tự động tin về các đạo diễn hình ảnh trên khắp thế giới: phỏng vấn, masterclass, podcast, BTS, video, dự án phim, và danh sách phim tranh giải ở các liên hoan phim lớn. Giao diện bằng tiếng Anh. Bấm tiêu đề là đọc/xem/nghe ngay trên trang (xem mục **Đọc ngay trên trang**).

**Trang:** https://ngnmphuc.github.io/dop-gazette/

## Trang tự cập nhật thế nào

Trang chạy hoàn toàn bằng script trên GitHub Actions, **không dùng Claude**, miễn phí với repo Public. Lịch đặt 15 phút/lần; GitHub hay chạy trễ hoặc bỏ lượt khi đông nên thực tế thưa hơn.

Mỗi lượt, `scripts/gather.mjs` đọc:

- Bing News và Google News bằng nhiều thứ tiếng (Anh, Việt, Pháp, Tây Ban Nha, Bồ Đào Nha, Ý, Đức, Ba Lan, Nga, Hàn, Nhật, Trung, Thổ Nhĩ Kỳ, Thái, Indonesia, Ả Rập), xoay vòng theo chủ đề và theo từng tên trong watchlist (tên mới thêm được tìm trước);
- RSS của báo, blog và hiệp hội (British Cinematographer, Cinematography World, Normal Exposure của Richard Crudo ASC, Filmmaker IQ, Filmmaker, No Film School, Noam Kroll, StudioBinder, FilmDaft, High On Films, IndieWire, Variety, Deadline, The Hollywood Reporter, MUBI Notebook, RogerEbert.com, Canadian Society of Cinematographers, Filmmakers Academy…) và 5 mục diễn đàn Cinematography.com (Cinematography News, Cinematographers and Their Films, Lighting/Gaffing & Gear, On Screen, General Discussion), cộng RSS script tự tìm thấy trên trang chủ các nguồn trong `data/sources.json` và các báo hay xuất hiện trong kết quả tìm (RSS tự tìm mà hỏng liên tục thì tự bỏ). VnExpress và Dân trí đã bỏ hẳn (`blockDomains` trong `config/gather.json`: không lấy cả qua tìm kiếm);
- báo không có RSS đọc được từ máy chủ GitHub thì đọc qua Google News (`site:…`, mỗi lượt 4 trang, xoay vòng): **American Cinematographer (theasc.com**, chặn GitHub bằng lỗi 520), Screen Daily (403), Little White Lies, Definition Magazine và Camerimage (RSS cũ đã mất), AFC (403), Magnum Photos, British Journal of Photography, Asian Movie Pulse; kênh YouTube @AmericanCinematographer;
- podcast (Team Deakins lần nào cũng đọc, và podcast về quay phim tự tìm thêm trên Apple Podcasts mỗi ngày); file âm thanh của từng tập được lưu để nghe ngay trên trang;
- 67 kênh YouTube, đọc theo channel id (không phụ thuộc @handle): kênh nghề (Team Deakins, In Depth Cine, Frame & Reference, BSC, Gaffer & Gear, Meet The Gaffer, Cullen Kelly…), kênh talk/roundtable/hậu trường (The Hollywood Reporter roundtables, Deadline Contenders, Vanity Fair Notes on a Scene, DGA The Director's Cut, American Cinematheque, Film Independent, TIFF, DVDFilmBonus…; bộ lọc `talks` giữ cả video trò chuyện, Q&A, hậu trường dù không có chữ "cinematography"); **ASC Clubhouse Conversations** lấy từ kênh YouTube American Cinematographer và kênh Vimeo của ASC. Podcast Frame & Reference, Go Creative Show, và tìm tập podcast trên Apple Podcasts.
- Mục **Photography & art**: nhiếp ảnh, hội hoạ, thiết kế sân khấu (Aperture, The Eye of Photography, The Art Newspaper, Live Design, Magnum Photos và British Journal of Photography qua Google News, các kênh YouTube về sách ảnh và hội hoạ). Tin từ các nguồn này không lọc theo từ khoá quay phim và chỉ nằm ở mục riêng.

Tin chỉ được lấy khi có từ khoá về quay phim hoặc tên người trong watchlist (trừ nguồn nghề và nguồn Photography & art), rồi được xếp loại (Interview, Podcast, Video, BTS, Masterclass, Analysis, Film project, Awards, Industry news, Photography & art) theo từ khoá. **Dịch sang tiếng Anh:** tin không phải tiếng Anh được dịch tiêu đề và đoạn trích sang tiếng Anh ngay lúc gom (endpoint dịch miễn phí của Google, không cần khoá; tối đa 40 tin mới và 40 tin cũ mỗi lượt). Tiêu đề gốc hiện nhỏ bên dưới; link **Full article in English** mở cả bài qua Google Dịch. Endpoint này không chính thức: nếu bị chặn thì tin giữ nguyên tiếng gốc và được dịch lại ở lượt sau. Tắt bằng `"translate": false` trong `config/gather.json`.

**Link Google News** (`news.google.com/rss/articles/…`) được đổi sang link gốc của báo ngay lúc gom (30 tin mới và 25 tin cũ mỗi lượt), nhờ đó tin có ảnh và đọc được trên trang; kết quả hoá ra là trang chuyên mục, trang tag hay trùng với tin đã có thì bị bỏ. Tắt bằng `"resolveGoogle": false`.

**Ảnh** là ảnh đại diện do chính nguồn cung cấp (ảnh trong RSS, og:image, ảnh YouTube, ảnh bìa podcast). Tin không có ảnh hiện dạng chữ.

Mọi tin đã gom được lưu theo ngày trong `data/feed/days/`. Trang **Archive** cho đọc lại theo ngày. Nút **☆ Save** đánh dấu tin để đọc sau trên máy của bạn. Mục **Editor's picks** giữ 9 bài tóm tắt đã xác minh từ trước (đã dịch sang tiếng Anh).

## Tech, Reels, Podcasts

- **Tech**: tin về kỹ thuật, tự gắn nhãn theo từ khoá: New gear (thiết bị mới ra mắt, review, test), DoPs on technique (phỏng vấn, BTS, masterclass, podcast có nói về kỹ thuật, hoặc nhắc tên DoP trong watchlist), Cameras, Lenses, Lighting, Color & post, Film & formats, Movement & grip, Virtual production. Nguồn chuyên thiết bị: Film and Digital Times, Newsshooter, Y.M.Cinema, ProVideo Coalition, Red Shark News, Lensrentals Blog, postPerspective, CineD; kênh YouTube CineD, Tom Antos, Colour Training Channel, Lens Addiction, Lux Lighting, Epic Light Media, Potato Jet, Full Time Filmmaker (lấy từ danh sách bạn subscribe); thêm tìm tin thiết bị mới trên Google News (`techQueries`, 2 truy vấn mỗi lượt). Tin rao giảm giá, quà tặng, bài quảng cáo (advertorial, sponsored) bị bỏ.
- **Reels**: video YouTube và Vimeo lấy từ các nguồn, mỗi màn hình một video, lướt lên/xuống (máy tính: cuộn chuột, phím ↑ ↓, nút ▲ ▼). Video đang xem tự phát, mặc định tắt tiếng; bấm **Sound off/on** để bật tiếng (iPhone có thể cần bấm play trong khung video). Lọc All, Shorts (video dọc), Watchlist, Tech. Esc hoặc ✕ để thoát. Mở Reels thì podcast đang phát tạm dừng. Instagram, TikTok, Facebook không lấy được: các nền tảng này không có nguồn mở và điều khoản cấm thu thập tự động.
- **Podcasts**: danh sách tập, lọc theo chương trình, tìm tập. Nút ▶ phát ngay; player ở cuối trang **phát tiếp khi chuyển tab**, tua −15/+30 giây, đổi tốc độ (1×, 1.25×, 1.5×, 2×, 0.75×), nhớ chỗ nghe dở trên máy (mục Continue listening), điều khiển được từ màn hình khoá điện thoại. Tập chưa có file âm thanh thì mở trong trang đọc (khung Apple Podcasts) hoặc nút Listen ↗ sang nguồn; tập cũ có file âm thanh dần sau vài lượt gom.

## Đọc ngay trên trang

Bấm tiêu đề (hoặc ảnh) là mở trang đọc của site (`#read-<id>`), không sang trang gốc nữa. Tên nguồn cạnh mỗi tin (có dấu ↗) vẫn mở trang gốc.

- **Video YouTube, Vimeo** phát ngay trong trang (YouTube dùng chế độ youtube-nocookie).
- **Podcast** có trình nghe; tập tìm qua Apple Podcasts mà chưa có file âm thanh thì dùng khung nghe của Apple. Tập có trang riêng thì kèm ghi chú tập.
- **Bài báo**: lúc bấm mở, trình duyệt lấy toàn văn từ trang gốc. Báo chạy WordPress (IndieWire, Deadline, Variety, The Hollywood Reporter, CSC, Film and Digital Times, CineD…) lấy thẳng qua API của chính báo; báo khác lấy qua Jina Reader (r.jina.ai) rồi tách phần bài bằng Mozilla Readability (`vendor/readability-0.5.0.js`, giấy phép Apache 2.0). Nội dung được lọc lại (chỉ giữ chữ, ảnh, link, video YouTube/Vimeo).
- **Bài tiếng khác** được dịch sang tiếng Anh từng đoạn bằng Google Dịch; nút **Show original** để xem bản gốc.
- **Không lưu bài lên site**: toàn văn chỉ tải về máy người đọc khi mở bài (25 bài đọc gần nhất được giữ trong trình duyệt để mở lại nhanh). Repo và trang không chứa nội dung bài của báo.

Giới hạn: Screen Daily, AFC, diễn đàn Cinematography.com và bài có paywall chặn trình đọc tự động, nên chỉ hiện đoạn trích và nút mở trang gốc. Jina Reader miễn phí cho khoảng 20 bài/phút mỗi người đọc. Trang đọc gửi link bài cho Jina Reader và đoạn văn cho Google Dịch.

## Festivals (liên hoan phim)

`scripts/festivals.mjs` chạy 6 giờ/lần (và mỗi lần bấm Run workflow), đọc trang Wikipedia của kỳ mới nhất ở 15 liên hoan (Camerimage, Cannes, Venice, Berlinale, Sundance, Rotterdam, Karlovy Vary, Locarno, TIFF, San Sebastián, Busan, Tokyo, Golden Horse, Red Sea, IFFI Goa) và 3 giải điện ảnh châu Á có hạng mục quay phim (Asia Pacific Screen Awards, Asian Film Awards, Blue Dragon). Với mỗi phim tranh giải: tên phim (và tên gốc), đạo diễn, quốc gia, **đạo diễn hình ảnh** (lấy từ infobox trang Wikipedia của phim; Camerimage ghi sẵn trong bảng), giải đã đoạt; hộp **Camera prizes** gom các giải quay phim (Golden Frog, Best Cinematography…).

Giới hạn: dữ liệu theo Wikipedia, chưa đối chiếu với trang chính thức của liên hoan; phim chưa có trang Wikipedia hoặc trang chưa ghi người quay thì hiện "not listed". Khi trang Wikipedia của kỳ mới có danh sách tranh giải, mục này tự chuyển sang kỳ mới. Thêm liên hoan: thêm một dòng vào `config/festivals.json`.

## Thêm hoặc bỏ tên trong watchlist

Trên trang **Watchlist** của site: gõ tên vào ô **Add a cinematographer** rồi bấm **Add to watchlist**. Trang mở một issue GitHub đã điền sẵn; bấm **Create** (đang đăng nhập tài khoản ngnmphuc). Trong khoảng một phút, workflow `Watchlist from issues` thêm tên vào `data/watchlist.json`, trả lời và đóng issue, rồi chạy một lượt gom tin tìm tên đó trước. Ô "Other spellings" nhận tên khác; tiền tố mã ngôn ngữ (vd `ko:홍경표`, `ja:宮川一夫`, `zh-TW:李屏賓`, `th:…`, `vi:Nguyễn Văn A`, `en:Nguyen Van A` cho tên Việt viết không dấu trên báo nước ngoài) để tìm báo bằng tiếng đó. Nút **Remove** trong bảng tên (hoặc trên trang của từng DoP) bỏ tên theo cách tương tự.

Chỉ issue do chủ repo mở mới được áp dụng; issue của người khác bị bỏ qua. Vẫn có thể sửa tay `data/watchlist.json`.

Watchlist hiện có 258 tên: 115 tên gốc (từ các list DoP trên Letterboxd), 141 DoP bạn follow trên Instagram/Facebook (trường `src`, ghi chú `Instagram @…`), cùng Chananun Chotrungroj và Nguyễn Phan Linh Đan (thêm ngày 30/11/2026). 15 tên đánh dấu `fav` (DoP có phim bạn chấm điểm cao nhất trên Letterboxd) được xếp đầu bảng tên và được ưu tiên trên trang chủ. Mỗi lượt gom tin tìm 10 tên, tên mới thêm được tìm trước.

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
- `siteSearches`: báo đọc qua Google News vì trang chặn GitHub hoặc không có RSS (mỗi lượt `sitesPerRun` trang, xoay vòng);
- `blockDomains`: báo không bao giờ lấy (vnexpress.net, dantri.com.vn);
- `type: "art"` (feeds) hoặc `"section": "art"` (youtube): nguồn của mục Photography & art;
- `podcasts`: tên podcast để tìm feed trên Apple Podcasts (hoặc ghi thẳng `feedUrl`); `youtube`: kênh theo `channelId` (kèm `name`) hoặc `handle`; `filter`: `all` lấy mọi video, `kw` chỉ video có từ khoá quay phim, `talks` thêm video trò chuyện/hậu trường, `tech` video về thiết bị và kỹ thuật;
- `type: "tech"` (feeds): nguồn thiết bị, chỉ lấy tin có nhãn kỹ thuật; `techQueries`: truy vấn Google News về thiết bị mới.

## Lưu ý

Repo đang để **Public**: ai có link đều xem được trang và dữ liệu (watchlist, danh sách nguồn). Không có thông tin cá nhân nào khác trong repo.
