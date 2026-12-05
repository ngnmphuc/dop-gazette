# The DoP Gazette

Báo điện tử gom tự động tin về các đạo diễn hình ảnh trên khắp thế giới: phỏng vấn, masterclass, podcast, BTS, video, dự án phim, và danh sách phim tranh giải ở các liên hoan phim lớn (kèm poster, thể loại). Tin điện ảnh nói chung nằm riêng ở các khối **Film news**. Giao diện bằng tiếng Anh. Bấm tiêu đề là đọc/xem/nghe ngay trên trang (xem mục **Đọc ngay trên trang**).

**Trang:** https://ngnmphuc.github.io/dop-gazette/

**Kiến trúc, pipeline, phân loại, Search/Archive, deploy, sao lưu, xử lý sự cố:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Cách site gom và lọc tin cũng được giải thích công khai trên trang **Sources & Methodology** (`#sources`).

## Trang tự cập nhật thế nào

Trang chạy hoàn toàn bằng script trên GitHub Actions, **không dùng Claude**, miễn phí với repo Public.

**Tin mới khoảng 30 phút/lần, refresh trang là thấy:** lịch chạy 2 lần/giờ (phút 00 và 30; GitHub có thể chạy trễ hoặc bỏ lượt). Mỗi lượt (`scripts/gather-run.sh`) gom **một lần** rồi kết thúc: lưu dữ liệu lên nhánh `data` và chỉ đưa trang lên `gh-pages` khi có tin mới, tin được sửa, tin điện ảnh hay festivals thay đổi (thay đổi chỉ ở sổ ghi như `state.json`, `runs.json` thì lưu nhưng không đưa trang lên). Nhờ vậy trang không vượt giới hạn khoảng 10 lần build/giờ của GitHub Pages. Mỗi lúc chỉ một lượt chạy (lượt sau chờ, không huỷ lượt đang chạy). Trang luôn tải dữ liệu mới nhất khi mở hay refresh. Trang đang mở tự kiểm tra 5 phút/lần; có dữ liệu mới thì hiện nút **New stories available — Refresh** (bấm mới cập nhật, nội dung không tự nhảy khi đang đọc). Service worker (`sw.js`, network-first cho `data/*.json`) cũng báo cho mọi tab đang mở khi thấy `feed/index.json` mới hơn bản đã lưu. Lúc mở trang hiện thanh tải ngắn rồi "Updated … ago"; không tải được dữ liệu thì có thông báo lỗi kèm nút **Retry**.

**Dữ liệu gom tự động nằm ở nhánh `data`, không nằm trên `main`:** `data/feed/**`, `data/film/**`, `data/festivals.json`, `data/festivals-cache.json` được lưu trên nhánh orphan `data`, luôn chỉ có **một commit** (mỗi lượt thay commit cũ), nên lịch sử Git không phình. Lịch sử tin không mất vì các file ngày trong `data/feed/days/` tích luỹ dần. `main` chỉ giữ code, cấu hình, watchlist và Editor's Picks; các đường dẫn trên bị bỏ qua (`.gitignore`). Bảo vệ khi ghi: lượt chạy kiểm tra mọi file JSON đọc được, **dừng và báo lỗi nếu số file trong `data/feed/days/` ít hơn bản trên nhánh `data`**, và đẩy bằng `--force-with-lease` (bị từ chối nếu nhánh đã đổi trong lúc chạy). **Lấy dữ liệu về máy để chạy thử:** `bash scripts/pull-data.sh` (hoặc `git fetch origin data && git archive FETCH_HEAD | tar -x`).

**Chỉ mục toàn bộ Archive** (tạo lại sau mỗi lượt bởi `scripts/build-indexes.mjs`): `data/feed/id-map/0.json` … `f.json` (mã tin → ngày, chia theo chữ số hex đầu tiên sau chữ `f` của mã tin, nên mở một tin cũ chỉ cần 1 request) và `data/feed/search/YYYY-MM.json` và `data/feed/dop-stats.json`.

`search/YYYY-MM.json` là mảng, mỗi phần tử: `id`, `t` (tiêu đề gốc), `te` (tiêu đề tiếng Anh nếu khác), `d` (ngày gom = ngày Archive), `p` (ngày đăng, nếu có), `s` (nguồn), `k` (loại), `n` (DoP), `x` (đoạn trích ≤ 240 ký tự), `l` (ngôn ngữ, bỏ khi là `en`), `m` (`a`/`v` khi là audio/video), `tg` (nhãn thiết bị), `rt` (chủ đề kỹ thuật), `rl` (mức liên quan), `tr` (hạng nguồn), `old`. `search/index.json`: `{v: 2, months: [["YYYY-MM", số tin]…] (mới nhất trước), total, first, last, days, missing}`.

`data/feed/dop-stats.json`: `{v: 1, days, first, last, dops: {<slug tên>: {name, totalStories, latestPublishedAt, latestStoryId, latestTitle, watch?}}}`. Tính trên toàn bộ Archive cho mọi DoP được nhắc tên và mọi tên trong watchlist (kể cả khi chưa có tin); `latestPublishedAt` là ngày đăng, hoặc giờ gom khi nguồn không ghi ngày hay ghi ngày sau lúc gom. Trang Watchlist (cột Latest story, Stories) và trang từng DoP đọc file này.

**Mã nguồn trang (không cần build):** `index.html` (khung HTML), `css/app.css`, và 11 ES module trong `js/`: `state.js` (hằng số, trạng thái `D`/`ui`/`G`, hàm tiện ích, Saved, tải dữ liệu), `router.js` (khung trang, định tuyến hash, `inert`, một `<h1>`), `feed.js` (Home, sub tab, thẻ tin), `watchlist.js`, `archive.js` (Archive, Editor's Picks), `search.js`, `festivals.js`, `reader.js` (trang đọc, DOMPurify), `media.js` (Videos, Podcasts, player), `sources.js` (Sources & Methodology, Gather log, Saved), `main.js` (sự kiện, khởi động). Khi deploy, `scripts/publish.sh` gắn `?v=<commit>` vào đường dẫn module để trình duyệt không trộn file của hai lần deploy.

**Kiểm thử (chạy trước mỗi lần publish, lỗi thì dừng):**

```
bash scripts/pull-data.sh                 # lấy dữ liệu nhánh data về máy
node scripts/build-indexes.mjs            # dựng lại id-map, search, dop-stats
node scripts/test-data.mjs                # JSON, schema, trùng mã, id-map ↔ days, search, dop-stats, festivals
node tests/check-js.mjs                   # cú pháp, import/export giữa module, danh sách cache của sw.js
BUILD_ONLY=1 RUNNER_TEMP=/tmp bash scripts/publish.sh
npm i --no-save playwright && npx playwright install chromium
node tests/smoke.cjs /tmp/gazette-site    # trình duyệt: mọi trang, reader, lỗi JS/console.error, request lỗi, từng file lỗi 500 + Retry, service worker offline/file hỏng, Search khi 1 tháng lỗi, tràn ngang 390px
bash tests/test-pipeline.sh               # gather-run.sh trên bản sao: lỗi gom tin, không fetch được nhánh data, Archive giảm, festivals lỗi (partial), smoke lỗi, publish bù
```

Mỗi lượt, `scripts/gather.mjs` đọc:

- Bing News và Google News bằng nhiều thứ tiếng (Anh, Việt, Pháp, Tây Ban Nha, Bồ Đào Nha, Ý, Đức, Ba Lan, Nga, Hàn, Nhật, Trung, Thổ Nhĩ Kỳ, Thái, Indonesia, Ả Rập), xoay vòng theo chủ đề và theo từng tên trong watchlist (tên mới thêm được tìm trước);
- RSS của báo, blog và hiệp hội (British Cinematographer, Cinematography World, Normal Exposure của Richard Crudo ASC, Filmmaker IQ, Filmmaker, No Film School, Noam Kroll, StudioBinder, FilmDaft, High On Films, IndieWire, Variety, Deadline, The Hollywood Reporter, MUBI Notebook, RogerEbert.com, Canadian Society of Cinematographers, Filmmakers Academy…) và 4 mục diễn đàn Cinematography.com (Cinematography News, Cinematographers and Their Films, Lighting/Gaffing & Gear, On Screen), cộng RSS tự tìm đã được duyệt. **RSS mới không tự đọc nữa:** script vẫn tìm RSS trên trang chủ các nguồn trong `data/sources.json` và các báo hay xuất hiện trong kết quả tìm, nhưng chỉ đưa vào danh sách chờ (`state.auto.pending` trong `data/feed/state.json`, trang Sources ghi "Pending approval"). Duyệt bằng cách thêm tên miền vào `approvedFeeds` trong `config/gather.json`; tên miền khớp `autoBlock` (tên miền hoặc biểu thức chính quy: trang tổng hợp, content farm…) không bao giờ được đề xuất, và RSS tự động đang đọc mà khớp `autoBlock` sẽ ngừng đọc. VnExpress và Dân trí đã bỏ hẳn (`blockDomains` trong `config/gather.json`: không lấy cả qua tìm kiếm);
- báo không có RSS đọc được từ máy chủ GitHub thì đọc qua Google News (`site:…`, mỗi lượt 4 trang, xoay vòng): **American Cinematographer (theasc.com**, chặn GitHub bằng lỗi 520), Screen Daily (403), Little White Lies, Definition Magazine và Camerimage (RSS cũ đã mất), AFC (403), Asian Movie Pulse; kênh YouTube @AmericanCinematographer;
- podcast (Team Deakins lần nào cũng đọc, và podcast về quay phim tự tìm thêm trên Apple Podcasts mỗi ngày); file âm thanh của từng tập được lưu để nghe ngay trên trang;
- 67 kênh YouTube, đọc theo channel id (không phụ thuộc @handle): kênh nghề (Team Deakins, In Depth Cine, Frame & Reference, BSC, Gaffer & Gear, Meet The Gaffer, Cullen Kelly…), kênh hãng thiết bị (ARRI, Panavision, RED, Kodak, Aputure…), kênh talk/roundtable/hậu trường (The Hollywood Reporter roundtables, Deadline Contenders, Vanity Fair, DGA, American Cinematheque, Film Independent, TIFF, DVDFilmBonus…: chỉ lấy video có thuật ngữ quay phim hoặc tên DoP trong watchlist ở tiêu đề); **ASC Clubhouse Conversations** lấy từ kênh YouTube American Cinematographer và kênh Vimeo của ASC. Podcast Frame & Reference, Go Creative Show, và tìm tập podcast trên Apple Podcasts.

**Chỉ giữ tin về quay phim** (từ 30/11/2026; mục Photography & art và các nguồn nhiếp ảnh, hội hoạ đã bỏ):

- nguồn chỉ nói về quay phim (`"core": true`: ASC, CSC, AFC, Normal Exposure, Film and Digital Times, diễn đàn Cinematography.com, Team Deakins, In Depth Cine, Wandering DP, Frame & Reference, The Cinematography Podcast, Gaffer & Gear, Cullen Kelly…) giữ mọi tin;
- nguồn nghề khác (`craft`: British Cinematographer, Cinematography World, Filmmakers Academy, Camerimage, kênh ARRI, Panavision, Aputure…) chỉ giữ tin nói về hình ảnh (máy quay, ánh sáng, ống kính, khuôn hình, màu, hậu trường) hoặc có tên DoP (kể cả dạng "Tên BSC");
- nguồn thiết bị (`tech`) giữ tin về thiết bị và kỹ thuật quay phim;
- còn lại (báo điện ảnh, kênh talk, kết quả tìm kiếm) phải có thuật ngữ quay phim, thiết bị quay phim, hoặc tên DoP trong watchlist kèm ngữ cảnh phim (so nguyên từ). Tập podcast tìm theo tên trên Apple Podcasts phải có thuật ngữ quay phim (người dẫn chương trình hay trùng tên DoP). Podcast tự tìm được tính là nguồn nghề nếu tên chương trình nói về cinematography (chương trình có cả nhiếp ảnh thì không).

Tin giữ lại được xếp loại (Interview, Podcast, Video, BTS, Masterclass, Analysis, Film project, Awards, Industry news) theo từ khoá.

**Film news (tin điện ảnh nói chung):** tin từ các báo, kênh YouTube, podcast điện ảnh và báo nghề đã cấu hình (IndieWire, Variety, Deadline, The Hollywood Reporter, The Film Stage, MUBI Notebook, RogerEbert.com, Screen Daily, kênh talk, British Cinematographer…) mà **không** nói về quay phim (đạo diễn, phim mới, liên hoan, giải thưởng, ngành) được giữ riêng ở `data/film/latest.json` (400 tin mới nhất, đăng trong 14 ngày, cần có ngữ cảnh phim). Kết quả tìm kiếm, báo thiết bị, tập podcast tìm theo tên và RSS tự tìm không vào đây; nguồn có `"film": false` cũng không (FilmIsNow: video cắt từ phim truyền hình). Trên trang: khối **Film news** ở trang chủ, trong Latest và mỗi mục (sau tin thứ 8, cùng loại với mục: Interviews → phỏng vấn đạo diễn, diễn viên…), trong Podcasts (sau tập thứ 6), bộ lọc **Film news** trong Reels, hộp **Festival news** ở trang Festivals (tin nhắc tên các liên hoan), nhóm riêng trong Search, và trang riêng **Film news** (`#film`, lọc theo loại). Tech, Watchlist và trang từng DoP chỉ có tin quay phim. Tin được xét trên tiêu đề và phần đầu mô tả (khoảng 400 ký tự, gần với đoạn trích hiện trên trang), không xét cả bài: báo nghề như British Cinematographer đưa cả bài vào RSS, một chữ "camera" ở giữa bài không làm tin đó thành tin quay phim. Mỗi tin ghi số phiên bản luật lúc được xét (`cv`); sửa bộ lọc xong thì tăng `RULES` trong `scripts/lib/classify.mjs` rồi chạy `node scripts/clean-feed.mjs` để xét lại tin cũ (từ tiêu đề và đoạn trích đã lưu); tin không còn đạt mà đến từ báo điện ảnh thì chuyển sang Film news. Tin rao giảm giá (Black Friday, Cyber Monday…) luôn bị bỏ. **Dịch sang tiếng Anh:** tin không phải tiếng Anh được dịch tiêu đề và đoạn trích sang tiếng Anh ngay lúc gom (endpoint dịch miễn phí của Google, không cần khoá; tối đa 40 tin mới và 40 tin cũ mỗi lượt). Tiêu đề gốc hiện nhỏ bên dưới; link **Full article in English** mở cả bài qua Google Dịch. Endpoint này không chính thức: nếu bị chặn thì tin giữ nguyên tiếng gốc và được dịch lại ở lượt sau. Tắt bằng `"translate": false` trong `config/gather.json`.

**Link Google News** (`news.google.com/rss/articles/…`) được đổi sang link gốc của báo ngay lúc gom (30 tin mới và 25 tin cũ mỗi lượt), nhờ đó tin có ảnh và đọc được trên trang; kết quả hoá ra là trang chuyên mục, trang tag hay trùng với tin đã có thì bị bỏ. Tắt bằng `"resolveGoogle": false`.

**Ảnh** là ảnh đại diện do chính nguồn cung cấp (ảnh trong RSS, og:image, ảnh YouTube, ảnh bìa podcast). Tin không có ảnh hiện dạng chữ.

Mọi tin đã gom được lưu theo ngày trong `data/feed/days/`. Trang **Archive** cho đọc lại theo ngày. Nút **☆ Save** đánh dấu tin để đọc sau trên máy của bạn. Bộ lọc **Editor's Picks (Archived)** trong Archive giữ 9 bài tóm tắt đã xác minh từ trước (đã dịch sang tiếng Anh).

## Chế độ chủ trang (Admin)

Mở trang với `?admin=1` (vd `https://ngnmphuc.github.io/dop-gazette/?admin=1`): trình duyệt nhớ chế độ này, tham số tự biến mất khỏi thanh địa chỉ. Khi bật: hiện form **Add a cinematographer**, nút **Remove** (tạo GitHub Issue), link **Sources** và **Gather Log** ở chân trang, và nút nhỏ **Admin mode · Exit** ở góc dưới. Tắt bằng nút Exit hoặc `?admin=0`. Người đọc thường không thấy các công cụ này; Watchlist hiện là danh sách DoP được theo dõi ("tracked"). Trang `#sources`, `#log` vẫn mở được nếu gõ trực tiếp.

## Search, Saved, Editor's Picks

- **Search** là công cụ tra cứu: lọc theo loại, mức liên quan (Core Cinematography, Craft-related, Film Industry, Gear & Commercial), chủ đề kỹ thuật (16 thẻ), ngôn ngữ, nguồn, thời gian; sắp theo độ khớp, ngày đăng hoặc ngày gom; cụm từ trong ngoặc kép; báo rõ phần Archive đã tải và tháng nào lỗi (kèm Retry). Tìm trong toàn bộ Archive (chỉ mục `data/feed/search/`, tải khi mở Search), khớp tiêu đề gốc (Việt, Hàn, Nhật, Trung…) và tiêu đề tiếng Anh, tên DoP, nguồn, loại tin; cộng line-up Festivals & Awards và Film News. Bấm tin cũ mở thẳng trang đọc.
- **Follow:** nút Follow / Following ở bảng Watchlist và trang từng DoP (lưu trên máy này); khi đã follow ít nhất 1 người, trang Watchlist có bộ lọc **My followed DoPs**.
- **RSS:** `rss.xml` (cũng là `feed.xml`, 100 tin quay phim mới nhất), `rss-interviews.xml` (phỏng vấn, masterclass), `rss-podcasts.xml`, `rss-gear.xml` (thiết bị, kỹ thuật); cả bốn link ở footer và `<head>`.
- **Thứ tự tin:** theo ngày đăng, nhưng không quá giờ gom (tránh lệch múi giờ); không có ngày đăng thì theo giờ gom. Trang chủ, bản HTML tĩnh và RSS dùng chung quy tắc này.
- **Bản đăng lại (MSN, Yahoo, AOL, Flipboard, NewsBreak):** không gom và không hiện; mỗi sự kiện hiện bài từ nguồn gốc hạng cao nhất, các báo khác ghi ở "Also covered by (N)". Câu hỏi kiểu mạng xã hội ("What's your north star film?") và tin địa phương dịch máy không lên đầu trang chủ.
- **Link chia sẻ:** mỗi tin 30 ngày gần nhất có trang `s/<mã tin>.html`, mỗi DoP trong watchlist có `dop/<slug>.html`, mỗi phim trong dữ liệu liên hoan có `film/<slug>.html`: Facebook, Zalo, X hiện đúng tiêu đề và ảnh, người mở được chuyển ngay vào trang tương ứng. `sitemap.xml` liệt kê các trang này.
- **Cấu trúc mới (5/12/2026, nhánh `redesign`):** thanh chính Discover · People · Films · Techniques · Equipment · Watch & Listen · Festivals · My Research, Search ở góc phải, nút Light/Dark/Auto. Link cũ (`#home`, `#watchlist`, `#videos`, `#saved`…) vẫn mở đúng trang.
- **Discover:** Today's highlights (ghi rõ chọn tự động), Latest stories, Deep dive, Behind the frame, Trending cinematographers (kèm số tin, số báo, ngày), Films & projects, Watch & listen, Festivals & awards (sắp diễn ra, giải quay phim gần nhất), Editor's picks (ghi rõ do biên tập chọn).
- **Techniques / Equipment / Films:** thư viện 20 chủ đề kỹ thuật (`data/techniques.json`, định nghĩa ngắn do trang viết), danh mục 48 thiết bị (`data/equipment.json`: hãng, tên, loại; không ghi thông số), danh sách mọi phim trong dữ liệu liên hoan và trang từng phim. Thiết bị của một phim chỉ lấy từ dữ liệu có nguồn (Wikipedia, Wikidata, tiêu đề bài báo về phim), luôn ghi nguồn; bài chỉ nhắc tên thiết bị không được coi là đã dùng.
- **People:** trang DoP có filmography trong dữ liệu liên hoan (ghi rõ không đầy đủ), đạo diễn từng hợp tác, thiết bị có nguồn. Không có tiểu sử hay ảnh chân dung vì chưa có nguồn xác minh.
- **My Research:** collection (gợi ý sẵn), tài liệu tham khảo tự thêm, highlight đoạn văn trong trang đọc, lịch sử đọc/xem/nghe, Continue listening; backup phiên bản 2 (vẫn nhập được bản 1). Mọi thứ chỉ nằm trong trình duyệt này, không đồng bộ.
- **Sửa tin (owner):** ở chế độ owner, trang đọc có link "Correct this story" mở issue `Fix story: <id>`; workflow `overrides.yml` ghi vào `config/overrides.json`.
- **Home:** 6 khối không lặp tin: tin chính và Trending (nhiều báo cùng đưa trong 48 giờ), Craft & technique, Latest news (lọc All / Cinematography / Film news), DoP spotlight, Watch & listen kèm lịch liên hoan sắp tới.
- **Search:** gợi ý khi gõ, lịch sử tìm, chip nhanh, Advanced filters, link chia sẻ giữ nguyên từ khoá và bộ lọc (`#search?q=…`), tô sáng từ khoá; mỗi nhãn kỹ thuật mở trang tổng hợp chủ đề (`#topic-…`). Phím `/` mở Search.
- **Saved:** tìm trong mục đã lưu, ghi chú và tag cho từng tin, Export as Markdown; backup JSON mang theo ghi chú.
- **Trang đọc:** chỉnh cỡ chữ (A−/A+), nền Light / Sepia / Dark, thanh tiến độ, phím J/K (tin sau/trước), S (lưu), Esc (quay lại); bài cùng chủ đề từ báo khác ở mục "Related coverage"; bài không đọc được toàn văn có "Editorial brief".
- **Sửa tay:** `config/overrides.json` sửa loại tin, nhãn, DoP hoặc ẩn một tin (theo mã tin hoặc URL); `config/filter-rules.json` thêm từ khoá lọc và mẫu tiêu đề bị loại.
- **Sources › Pipeline health:** trạng thái cập nhật của trang và các nguồn đang lỗi; chế độ owner có thêm Gather log đầy đủ (link cũ `#log`, `#gather-log` mở trang này).
- **Videos:** lưới 16:9; bấm một video thì mở chế độ Theater (một player, Previous/Next, danh sách bên dưới); lọc theo Interviews & Talks, Lighting & Gaffing, Camera & Lenses, Color & Post, Festivals & Roundtables, Shorts.
- **Saved** có **Export backup** (file JSON gồm tin đã lưu, DoP đang follow và vị trí nghe podcast; có thanh nhắc khi đã có từ 10 mục mà chưa export lần nào) và **Import backup** (kiểm tra file, gộp không trùng, không xoá gì). Nên giữ một bản sao lưu vì Safari có thể xoá dữ liệu trang sau vài tuần không mở.
- **Editor's Picks** (ngừng cập nhật) nằm trong **Archive**, bộ lọc *Editor's Picks (Archived)*; link `#picks` cũ tự chuyển tới đó.

## Trợ năng (accessibility)

Mỗi màn hình có đúng một `<h1>`; các màn hình ẩn có cả `hidden` và `inert` (phím Tab và trình đọc màn hình không lọt vào). Người thắng giải ở Festivals & Awards có nhãn chữ **Winner** (và biểu tượng cúp), không chỉ màu đỏ. Các nút ký hiệu (▲ ▼ −15 +30 1× ✕ ☆) có `aria-label`; nút bật/tắt có `aria-pressed`. Player podcast chỉ hiện ảnh bìa khi tập có ảnh. Reels chỉ có một khung video tại một thời điểm và chỉ giữ ảnh của 3 video gần nhất mỗi phía.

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
- **Không lưu bài lên site**: toàn văn chỉ tải về máy người đọc khi mở bài. Bài đã đọc được giữ trong IndexedDB của trình duyệt (80 bài hoặc khoảng 8 MB, bài lâu không mở bị bỏ trước) để mở lại tức thì và đọc offline trong bản cài như ứng dụng. Repo và trang không chứa nội dung bài của báo.
- **Bảo mật:** HTML lấy từ trang gốc đi qua 2 lớp lọc: dựng lại từ danh sách thẻ an toàn (link và ảnh tương đối thành tuyệt đối theo URL bài gốc, ảnh `loading="lazy"`, `referrerpolicy="no-referrer"`), rồi **DOMPurify** (`vendor/purify-3.1.6.min.js`, giấy phép Apache 2.0/MPL 2.0) với allowlist chặt: không script, style, form, thuộc tính `on*`, URL `javascript:`/`data:`, không khung nhúng nào ngoài YouTube (nocookie) và Vimeo.
- **Thời gian chờ:** 8 giây cho API WordPress và Google Dịch, 14 giây cho Jina Reader; sau 4,5 giây vẫn đang tải thì hiện link "Taking a while? Open original ↗". Quá giờ, lỗi proxy, trang chặn bot, paywall, link Google News chưa đổi được hay đang offline thì hiện **thẻ thay thế** gọn: lý do, đoạn trích (nếu chưa hiện ở trên) và nút Try again; nút mở bài gốc nằm ngay dưới thẻ. Mọi link mở tab mới có `rel="noopener noreferrer"`.
- **Link bài cũ `#read-<id>`:** tin không nằm trong khoảng 400 tin mới nhất thì trang đọc `data/feed/id-map/<chữ số thứ 2 của mã>.json` để biết ngày, rồi tải đúng file ngày trong Archive (2 request). Mã sai định dạng hoặc không có trong Archive: trang "Story not found" với nút về trang chủ và Search. Tiêu đề tab đổi theo bài đang đọc.
- **Link preview (OpenGraph):** GitHub Pages không làm được vì phần `#…` không gửi lên máy chủ; cách bật khi chuyển sang Cloudflare Pages ở `docs/cloudflare-og-migration.md` (kèm mẫu Function `docs/cloudflare/functions/s/[id].js`).

Giới hạn: Screen Daily, AFC, diễn đàn Cinematography.com và bài có paywall chặn trình đọc tự động, nên chỉ hiện đoạn trích và nút mở trang gốc. Jina Reader miễn phí cho khoảng 20 bài/phút mỗi người đọc. Trang đọc gửi link bài cho Jina Reader và đoạn văn cho Google Dịch.

## Menu

- **Thanh chính (6 trang):** Home • Trending Films • Festivals & Awards • Watchlist • Videos • Podcasts. **Trending Films** xếp hạng các phim đang được báo chí nhắc nhiều (14 ngày qua) và có hành trình ở liên hoan, giải thưởng; mỗi phim có poster, đạo diễn, DoP, điểm IMDb/Rotten Tomatoes, tiền, ngày phát hành, các liên hoan đã qua và tin mới nhất. Home là trang chủ (logo cũng về đây), tổng hợp cả tin quay phim (`data/feed`) lẫn tin điện ảnh nói chung (`data/film`). Videos gom mọi video YouTube/Vimeo của cả hai luồng (lọc Interviews, BTS, Masterclass, Breakdowns, New tech, News, Watchlist, Shorts).
- **Góc phải thanh menu:** Search và Saved (có số bài đã lưu). Trên điện thoại thanh chính cuộn ngang, hai nút này luôn ở góc phải.
- **Home:** mọi tin tức của cả tin quay phim lẫn báo điện ảnh (không gồm tập podcast). Trên cùng là **Trending now** (tin nhiều báo cùng đưa trong 48 giờ, ghi số báo), dưới là **Latest news** theo thời gian. **Film Projects** là các dự án sắp tới của đạo diễn, DoP nổi tiếng, chia theo giai đoạn: Announced, Pre-production, Shooting, Post-production. **Sub tab:** Cinematography (chỉ tin quay phim) • Interviews • BTS • Masterclass • Analysis • Film Projects • Tech • Crafts (dựng phim, âm thanh, VFX, thiết kế sản xuất) • Reviews • Box Office (`#home-cinematography`… `#home-boxoffice`). Bấm lại tab đang chọn để về Home.
- **Footer:** credits (nguồn tin, Wikipedia/Wikidata) + link repo; Archive • Editor's Picks • Sources • RSS (chế độ Admin thêm Gather Log). Search và Saved nằm cố định ở header nên không lặp lại ở footer.

Không còn mục riêng cho Podcast (đã có trang Podcasts), Video (Reels), Industry news (nằm sẵn trong Latest) và Awards (gộp vào Festivals & Awards: khối **Awards news** gồm tin quay phim có nhãn Awards). Link cũ vẫn mở đúng chỗ: `#section-…`, `#interviews` → bộ lọc trong Latest; `#awards` → Festivals & Awards (cuộn tới Awards news); `#video`, `#reels` → Videos; `#podcast` → Podcasts; `#industry`, `#film`, `#latest-industry` → News; `#tech` → `#home-tech`; `#latest-<loại>` → `#home-<loại>`; `#latest` → `#home-all`. Nhãn loại trên mỗi tin cũng dẫn tới các trang này.

## Festivals & Awards (liên hoan phim và giải thưởng)

**Hạng liên hoan:** tập trung vào 17 LHP hạng A theo FIAPF (danh sách A-list trong lịch 2026 của FIAPF, 11/3/2026: Berlinale, Cannes, Venice, Locarno, San Sebastián, Karlovy Vary, Toronto, Busan, Tokyo, Shanghai, Warsaw, Mar del Plata, Tallinn Black Nights, Cairo, IFFI Goa, Annecy (hoạt hình), Clermont-Ferrand (phim ngắn)) và các LHP có ảnh hưởng nhưng không nằm trong A-list (Sundance, Rotterdam, Telluride, New York, Camerimage, Red Sea). **Giải thưởng:** Oscars, Golden Globes, Critics Choice, BAFTA, European Film Awards, César, Goya, Spirit Awards, David di Donatello, Hong Kong Film Awards, Japan Academy, Golden Rooster, AACTA, Canadian Screen Awards, Ariel, Platino, Satellite, Golden Horse, Blue Dragon, APSA, Asian Film Awards. **Giải của hiệp hội quay phim:** ASC Awards (có danh sách đề cử), BSC, CSC, ACS (chỉ theo dõi lịch). **Truyền hình** (nhãn TV): Primetime Emmys, Creative Arts Emmys (các hạng mục quay phim), BAFTA TV, BAFTA TV Craft (Photography & Lighting); LHP Series Mania, Canneseries, Monte-Carlo Television Festival. Không có tổ chức nào xếp hạng giải thưởng như FIAPF xếp liên hoan, nên danh sách giải là danh sách chọn theo tầm ảnh hưởng. Trang lọc được: All, FIAPF A-list, Influential, Tier 1 awards, Cinematography (LHP/giải có hạng mục quay phim), Television.

**Upcoming festivals & awards:** danh sách các kỳ liên hoan và lễ trao giải sắp tới, xếp theo tháng, có ngày, số ngày còn lại, hạng, link trang chính thức, Wikipedia và nút thêm vào Google Calendar. Ngày lấy theo thứ tự: thông báo chính thức và lịch FIAPF (ghi trong `config/festivals.json`, trường `dates` kèm nguồn `datesSrc`), trang Wikipedia hoặc Wikidata của kỳ đó; kỳ chưa công bố ngày thì **ước tính** từ kỳ trước (lùi đúng 52 tuần để giữ thứ trong tuần) và ghi rõ "Expected". Kỳ hoãn hoặc huỷ ghi ở trường `notes` kèm nguồn (vd Red Sea 2026 hoãn sang cuối 2027). Khi trang Wikipedia của kỳ mới có danh sách tranh giải thì hiện "Line-up" và link sang trang kỳ đó. Lễ trao giải chỉ lấy ngày ghi trong config kèm nguồn (Wikipedia/Wikidata của các giải chỉ ghi giai đoạn xét giải, không phải ngày lễ); lễ chưa công bố ngày thì ước tính từ lễ năm trước, còn lễ không có ngày nào (BSC 2027) ghi "Not announced" với ghi chú ở trường `tba`. Ngày đã xác minh (30/11/2026): Critics Choice 3/1/2027, Golden Globes 10/1, European Film Awards 16/1 (Athens), Goya 6/2 (Pamplona), BAFTA 21/2, César 25/2, Spirit Awards 6/3, ASC Awards 7/3, Oscars 14/3/2027. Trang chủ có hộp "Coming up" với 5 kỳ gần nhất. Mỗi năm nên cập nhật `dates` theo lịch FIAPF mới và thông báo của các viện hàn lâm.

**Thứ tự trên trang:** Line-ups trước, rồi Upcoming festivals & awards, rồi Awards news. **Trang từng giải/LHP:** Best Film trước (mọi phim được đề cử hoặc tranh giải, phim thắng tô đỏ), ngay sau là hạng mục quay phim (khung đỏ nổi bật), rồi các hạng mục khác (đề cử, người thắng tô đỏ; với LHP là người thắng từng giải). Đề cử và người thắng đọc từ trang Wikipedia của từng lễ (trường `cats` trong `data/festivals.json`; giải nào chưa trao thì ghi "Winner not announced yet").

**Awards news:** tin quay phim có nhãn Awards (ASC, BSC, Camerimage, Oscars, BAFTA…) hiện ngay dưới danh sách sắp tới, thay cho mục Awards riêng trước đây.

**Kiểm tra trước khi ghi** (`scripts/lib/validate-festivals.mjs`): dữ liệu sai kiểu, số kỳ giảm hơn 25% hay số phim giảm hơn 40% so với bản trước thì giữ nguyên file cũ; một kỳ bị mất hơn nửa phim/đề cử (cùng năm) hoặc không đọc được lần này thì giữ bản cũ của kỳ đó. Cảnh báo ghi vào `warnings` trong `festivals.json` và vào mục Errors của Gather Log.

`scripts/festivals.mjs` chạy 6 giờ/lần (và mỗi lần bấm Run workflow), đọc trang Wikipedia của kỳ mới nhất ở 23 liên hoan và 4 lễ trao giải có hạng mục quay phim (Golden Horse, Asia Pacific Screen Awards, Asian Film Awards, Blue Dragon). Liên hoan chưa có trang Wikipedia cho từng kỳ (Warsaw, Mar del Plata, Tallinn, Annecy, Clermont-Ferrand, Telluride, New York…) chỉ hiện trong danh sách sắp tới, chưa có danh sách phim. Với mỗi phim tranh giải: **poster**, tên phim (và tên gốc), **thể loại**, đạo diễn, quốc gia, **đạo diễn hình ảnh** (lấy từ infobox trang Wikipedia của phim; Camerimage ghi sẵn trong bảng), giải đã đoạt. Thể loại lấy từ câu đầu bài Wikipedia của phim ("… is a 2026 South Korean science fiction action film"), bài không ghi thì lấy từ Wikidata (P136); poster là ảnh chính của bài (ảnh nhỏ, thuộc hãng phim, chỉ để nhận diện phim; phim chưa có poster hiện chữ cái đầu); hộp **Camera prizes** gom các giải quay phim (Golden Frog, Best Cinematography…).

Giới hạn: dữ liệu theo Wikipedia, chưa đối chiếu với trang chính thức của liên hoan; phim chưa có trang Wikipedia hoặc trang chưa ghi người quay thì hiện "not listed", không có thể loại, không có poster. Khi trang Wikipedia của kỳ mới có danh sách tranh giải, mục này tự chuyển sang kỳ mới. Thêm liên hoan: thêm một dòng vào `config/festivals.json`.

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

Tab **Actions** → **Gather news and update site** → **Run workflow** (cũng làm mới danh sách liên hoan phim). Lượt mới thay lượt đang chạy và gom ngay.

## Thêm nguồn, từ khoá, kênh

Sửa `config/gather.json`:

- `general`: truy vấn tiếng Anh; `native`: truy vấn tiếng bản địa (`lang` là mã ngôn ngữ);
- `feeds`: RSS (`type`: `craft` nguồn nghề, chỉ lấy tin nói về hình ảnh; `film` và `local` chỉ lấy tin có thuật ngữ quay phim, tên trong watchlist hoặc thiết bị quay phim). Thêm `"core": true` cho nguồn chỉ nói về quay phim để lấy mọi tin (dùng được cho cả `siteSearches`, `podcasts`, `youtube`);
- `siteSearches`: báo đọc qua Google News vì trang chặn GitHub hoặc không có RSS (mỗi lượt `sitesPerRun` trang, xoay vòng);
- `blockDomains`: báo không bao giờ lấy (vnexpress.net, dantri.com.vn);
- `podcasts`: tên podcast để tìm feed trên Apple Podcasts (hoặc ghi thẳng `feedUrl`); `youtube`: kênh theo `channelId` (kèm `name`) hoặc `handle`; `filter`: `all` video nói về hình ảnh (thêm `core: true` thì lấy mọi video), `kw` chỉ video có thuật ngữ quay phim hoặc tên DoP trong watchlist ở tiêu đề, `tech` video về thiết bị và kỹ thuật;
- `type: "tech"` (feeds): nguồn thiết bị, chỉ lấy tin có nhãn kỹ thuật; `techQueries`: truy vấn Google News về thiết bị mới.

## Lưu ý

Repo đang để **Public**: ai có link đều xem được trang và dữ liệu (watchlist, danh sách nguồn). Không có thông tin cá nhân nào khác trong repo.
