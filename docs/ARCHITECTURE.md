# Kiến trúc và vận hành The DoP Gazette

## Tổng quan

Trang tĩnh trên GitHub Pages (nhánh `gh-pages`), không có máy chủ riêng, không dịch vụ trả phí. Mọi việc gom tin chạy trên GitHub Actions.

| Nhánh | Nội dung |
|---|---|
| `main` | Code (`index.html`, `css/app.css`, `js/*.js`, `sw.js`, `scripts/`, `tests/`), cấu hình (`config/`), dữ liệu sửa tay (`data/watchlist.json`, `data/sources.json`: danh sách nguồn gốc để tự tìm RSS) |
| `data` | Dữ liệu gom tự động: `data/feed/**`, `data/film/**`, `data/festivals.json`, `data/festivals-cache.json`. Orphan, luôn 1 commit |
| `gh-pages` | Trang đã dựng: `main` + dữ liệu từ `data` |

## Mã nguồn trang

Không bundler, không dependency khi chạy: `index.html` (khung HTML, view nào cũng có `hidden` + `inert` sẵn; một script inline nhỏ giữ các view vô hình tới khi định tuyến xong, tối đa 4 giây) → `css/app.css` → `js/main.js` (ES module) import 10 module còn lại:

| Module | Việc |
|---|---|
| `state.js` | Hằng số, trạng thái `D` (dữ liệu), `ui`, `G` (biến nhiều module gán lại), hàm tiện ích, Saved, toast, tải dữ liệu và poll |
| `router.js` | Khung trang, thanh điều hướng, định tuyến hash, ẩn/`inert` view; HTML tĩnh chỉ có 1 `<h1>` (tiêu đề các view khác là `h2[data-h1]`, `promoteH1` đổi thành `h1` cho view đang hiện) |
| `feed.js` | Thẻ tin, trang chủ 6 khối (Lead/Trending theo cụm `cl`, "Also covered by (N)"; Craft & technique; Latest news All/Cinematography/Film news; DoP spotlight; Watch & listen + Festivals), các sub tab, `isLowQ` (tin chất lượng thấp không lên đầu) |
| `watchlist.js` | Bảng Watchlist, trang từng DoP (`dop-stats.json`) |
| `archive.js` | Archive theo năm/tháng/ngày (mở từ tab Browse by date của Search) |
| `search.js` | Search: tải chỉ mục tháng (mới trước, 2 request cùng lúc), gợi ý, lịch sử, chip nhanh, Advanced filters, trạng thái trên địa chỉ `#search?…`, tô sáng, hub `#topic-…`, độ phủ, Retry |
| `festivals.js` | Festivals & Awards |
| `reader.js` | Trang đọc: WordPress API / Jina Reader chạy đua, giới hạn cứng 16 s, lọc 2 lớp + DOMPurify (cả lúc hiển thị), cache IndexedDB, thẻ dự phòng có Editorial brief, A−/A+, Light/Sepia/Dark, thanh tiến độ, J/K/S/Esc, Related coverage |
| `media.js` | Videos: lưới 16:9 + Theater (một iframe), Podcasts và player (link "Listen on the source" khi lỗi) |
| `sources.js` | Sources, Pipeline health (`#sources-health`; Gather log đầy đủ ở chế độ owner; `#log`, `#gather-log` chuyển về đây), Saved (tìm, ghi chú, tag, Markdown, backup) |
| `main.js` | Gắn sự kiện, cài app, định tuyến lần đầu, tải dữ liệu |

`scripts/publish.sh` gắn `?v=<commit>` (smoke test kiểm tra mọi import trong `js/*.js` đã gắn, và danh sách precache của `sw.js` khớp file đã dựng) vào `css/app.css`, `js/main.js` và mọi `import` khi deploy; `sw.js` lấy `js/`, `css/` từ mạng trước (bản cache khi offline), nên một trang không bao giờ chạy module của hai lần deploy khác nhau.

## Trạng thái từng công đoạn (gather-run.sh)

Mỗi lượt ghi bảng **ok / partial / failed / skipped** kèm thời lượng (giây) cho từng công đoạn vào Summary của job. Các công đoạn tới "data tests" còn được ghi vào mục của lượt đó trong `data/feed/runs.json` (`stages: [{n, st, at, s, note}]`, chỉ khi `gather.mjs` vừa ghi mục mới) để Pipeline health đọc; kết quả publish nằm ở `build.json` trên `gh-pages`. `runs.json` còn có `rej` (số mục bị loại theo lý do: `blocked`, `junk`, `seen` = trùng, `old`, `deal`, `notCine`) và `imgSkip` (tin không thử ảnh vì trang đang bị tạm nghỉ).

| Công đoạn | Bắt buộc? | Khi lỗi |
|---|---|---|
| Lấy nhánh `data` | Có | Nhánh có mà không fetch được (3 lần) → **failed**, dừng, không ghi gì (tránh ghi đè Archive). Chưa có nhánh → tạo mới |
| Gom tin (`gather.mjs`) | Có | Script lỗi → **failed**, không lưu. ≥ 50 % request lỗi → **partial** |
| Festivals | Không | Lỗi → **partial**, giữ nguyên `festivals.json` cũ |
| Chỉ mục, kiểm tra JSON, Archive không giảm, `test-data.mjs` | Có | **failed**, không lưu |
| Data audit (`scripts/audit-data.mjs`, 11/12/2026) | Có | Ngay sau chỉ mục: Archive (`days/`), `feed/index.json` (số tin từng ngày, `total`), `search/` (không thiếu, không tham chiếu tin không còn), `id-map`, `latest.json` phải khớp nhau. Lệch → tự sửa một lần (`--repair-feed-index` tính lại `days`/`total` của `feed/index.json` từ `days/`, ghi file tạm rồi đổi tên; `build-indexes.mjs --full`) → **partial**; vẫn lệch → **failed**, không lưu, lỗi ghi lớp + file + mong đợi/thực tế |
| Lưu nhánh `data` | Có | Lease bị từ chối vì nhánh vừa đổi → **failed** ngay. Lỗi phía máy chủ (10/12: `remote rejected … commit_refs_rules`) → thử lại tối đa 3 lần (10/20 s), mỗi lần kiểm nhánh chưa đổi |
| Publish | Có khi cần | So dấu vân tay (`site-data.txt` trên `gh-pages` = `<băm dữ liệu> code:<băm code>`, `scripts/site-paths.sh`) với bản hiện tại: khác (dữ liệu mới, publish trước lỗi, hoặc code trên `main` chưa lên site) thì check JS + smoke test rồi publish; lỗi → **failed** (dữ liệu đã lưu, lượt sau thử lại), annotation ghi tối đa 3 kiểm tra smoke bị đỏ (từ 11/12/2026). Thử lại riêng publish, không gom: Actions → Gather → Run workflow → `mode: publish` |

Job báo đỏ khi có công đoạn **failed**; **partial** vẫn xanh nhưng có cảnh báo. Lưu ý GitHub thường chạy lịch trễ hoặc bỏ lượt khi tải cao, và trong cùng hàng đợi `gazette` chỉ giữ một lượt chờ: lượt chờ cũ bị thay bằng lượt mới (lượt đang chạy không bao giờ bị huỷ).

## Kết quả trao giải live

`scripts/live.mjs` chạy trong mọi lượt gom tin. Một lễ vào khung live từ 12 giờ trước ngày đầu tới 36 giờ sau ngày cuối (chỉ ngày đã xác nhận, không dùng ngày ước tính). Trong khung đó:

1. Đọc trang kết quả chính thức (`pages` trong `config/live.json`, trang chủ của lễ và các link kết quả trên đó; trang chặn máy chủ GitHub hoặc dựng bằng JavaScript thì đọc qua Jina Reader) và bài "winners list" của báo ngành tìm qua Bing News.
2. `scripts/lib/live-match.mjs` khớp với đề cử đã biết: ghi người thắng chỉ khi đúng một đề cử được đánh dấu thắng ("winner", ★…) hoặc là đề cử duy nhất dưới tên hạng mục; trang chỉ liệt kê đề cử thì không ra gì.
3. Nguồn: trang chính thức là đủ; báo cần 2 tờ cùng kết quả, hoặc 1 bài winners list của báo ngành lớn có đánh dấu rõ. Nguồn mâu thuẫn thì bỏ hạng mục đó.
4. Ghi `data/live.json`; khi có lễ đang live, `keepalive.yml` chạy lượt `mode=live` mỗi 5 phút (không gom tin, smoke test rút gọn), trang tự tải lại mỗi phút. Độ trễ thực tế khoảng 5–10 phút sau khi nguồn công bố.

`node scripts/live.mjs --eval` (cần mạng, chạy trên GitHub) chạy lại trên kỳ gần nhất đã có kết quả của từng lễ và so với kết quả đã biết; kết quả ghi ở `config/live.json` → `verified`.

## Dựng trang (`scripts/publish.sh`)

- `scripts/build-rss.mjs`: `feed.xml` và `rss.xml` (100 tin quay phim), `rss-interviews.xml`, `rss-podcasts.xml`, `rss-gear.xml` (50 tin); xếp theo thời gian hiệu lực, bỏ bản republisher và tin ẩn. Link ở `<head>` (footer không có danh sách link).
- `scripts/build-static.mjs`: trang chia sẻ `s/<id>.html` (tin 30 ngày, NewsArticle), `dop/<slug>.html` (Person), `film/<slug>.html` (Movie), mỗi trang có canonical, Open Graph, Twitter card, JSON-LD và chuyển ngay sang `#hash` (meta refresh + `location.replace`); `sitemap.xml` liệt kê chúng; `index.html` nhận 15 tin mới nhất của cả hai luồng (bỏ podcast, Shorts, republisher, tin chất lượng thấp, tin quá 7 ngày) dạng vạch ngày + hàng tin như trang thật, kèm JSON-LD CollectionPage/NewsMediaOrganization.
- **Thời gian hiệu lực** (dùng ở trang, chỉ mục, snapshot, RSS): ngày đăng `p` nhưng không quá giờ gom `at`; không có `p` thì dùng `at`.

## Ảnh đại diện

Ảnh trong RSS, og:image ở trang gốc, ảnh YouTube, ảnh bìa podcast. Trang chặn máy chủ GitHub (theasc.com, afcinema.com…) được đọc lại qua Jina Reader (HTML đã dựng: og:image, không có thì ảnh đầu tiên trong bài), tối đa `ogReaderPerRun` (8) lượt mỗi lần gom, cách nhau 3,5 s. `ni` đếm số lần thất bại; tin được thử tối đa 6 lần (cuối cùng là tìm đúng tiêu đề trên Bing News, lấy ảnh của mục cùng URL, tối đa `ogBingPerRun` (16) request, truy vấn có `site:` trước) qua các lượt sau. Trang hiện ảnh vẽ (`genPic`) khi tin không có ảnh hoặc ảnh tải lỗi. **Tạm nghỉ theo trang** (5/12/2026): trang nào hỏng cả chuỗi (trang gốc, Jina, Bing) 3 lượt liền thì không thử ảnh 1 ngày, tăng gấp đôi tới tối đa 7 ngày (`state.imgHosts`), một lần lấy được ảnh là xoá; tin vẫn được gom bình thường. Test: `scripts/test-gather.mjs`.

## Kho film press (`data/film/days`)

`data/film/latest.json` giữ `limits.filmLatest` (1000) tin mới nhất cho trang; mọi tin film press còn được ghi vào `data/film/days/<ngày gom, giờ VN>.json` (`writeFilmDays` trong `gather.mjs`): tin còn trong latest được ghi lại (ảnh, bản dịch, link gốc mới nhất), tin đã rời latest giữ nguyên. Ngày cũ hơn `limits.filmKeepDays` (365) bị xoá; backup hằng tuần giữ thêm 4 tuần. `data/film/index.json` = `{v: 1, updatedAt, keepDays, total, days: [[ngày, số tin], …]}` (mới nhất trước). Dung lượng: khoảng 0,5 KB/tin, vài trăm tin mỗi ngày thường → 4 MB/tháng, 45–50 MB/năm; trình duyệt chỉ tải ngày cũ khi bấm. `check-days.mjs`: một ngày film press trong hạn giữ không được mất tin nào.

## Award season (`scripts/award-watch.mjs`)

Đầu mỗi lượt gom tin (sau khi lấy nhánh `data`): đọc `data/festivals.json` (`cine` của từng kỳ; ngày của kỳ, không có thì của `upcoming`) và `data/watchlist.json` mới nhất của `main`. Kỳ "đang diễn ra" = từ 60 ngày trước ngày đầu tới 30 ngày sau ngày cuối. Tên trong `who` được tách (bỏ tên tập trong ngoặc kép, đài trong ngoặc, ", : …"; tách theo `,`/`and`/`&`/`;`; quá 4 người thì bỏ: đó là cả đội quay). Tên mới: `{hints: [], id, name, note: "Nominated|Won: <kỳ> · <giải> (<phim>)", src: "award", added, aw: [...]}`; tên đã có (khớp đúng `name` hoặc `hints`, bỏ dấu/hoa thường): chỉ thêm `aw`. Có thay đổi thì commit một file `data/watchlist.json` lên `main` (cha = `origin/main` mới nhất, push thường) và lượt này publish kèm (dấu vân tay code đổi). Lỗi → partial, lượt vẫn chạy. `gather.mjs` tìm trước 6 tên/lượt trong mùa giải: `"Tên" (cinematographer OR cinematography OR "Phim")`, Bing rồi Google News 7–14 ngày, cộng tên bản địa (hints) nếu có.

## Pipeline health (`#sources-health`)

Khối **Checks** (`healthChecks` trong `js/sources.js`) chỉ báo khi vượt ngưỡng: không có lượt chạy > 4 giờ (Problem); khoảng cách giữa hai lượt > 90 phút; công đoạn failed/partial của lượt cuối; > 1/4 số lượt 24 giờ có ≥ 50 % request lỗi; tin quay phim mới 24 giờ < 30 % ngày thường (trung vị các ngày đủ của Archive, bỏ ngày đầu, cần ≥ 10); tỉ lệ trùng (`rej.seen/raw`) 6 lượt gần nhất tăng > 15 điểm; ngày Archive không có file (30 ngày, Problem); nguồn quay phim (`core`/`craft`) không đọc được > 2 ngày; > 40 % tin trong tuần không có ảnh; lỗi hệ thống của gatherer (dung lượng, overrides, dịch). Dòng cuối: build đang chạy trên site (`build.json`: commit, băm code, băm dữ liệu, giờ publish). Smoke test giả lập lượt cũ 6 giờ, công đoạn partial, ngày thiếu.

## Sửa tay và luật lọc

- `config/filter-rules.json`: `tier1` (từ coi như thuật ngữ quay phim), `tier2` (từ ngữ cảnh cộng điểm), `penalties` (mẫu tiêu đề trừ điểm; tổng ≤ `dropAt` thì bỏ; có mẫu cho câu hỏi kiểu social prompt), `version`.
- `config/overrides.json`: sửa `k`, `tg`, `n` hoặc ẩn (`hidden`) một tin theo `id`/`url`; gather và build-indexes đều áp.
- `config/gather.json` `syndication`: tên miền và mẫu tên nguồn của republisher (msn.com, yahoo.com, aol.com, flipboard.com, newsbreak.com, "… on MSN", "… via Yahoo"): không gom, và ẩn bản cũ trên trang, trong Search, snapshot, RSS và cụm tin. `js/state.js` giữ bản sao (`SYND`), `tests/test-cluster.mjs` kiểm tra hai bản khớp.
- Cụm tin (`scripts/lib/cluster.mjs`, 72 giờ): trùng tên phim trong ngoặc, ≥3 từ hiếm, cùng tên người + cùng sự kiện (dead/dies/obituary, wins/named/awarded) hoặc thêm 1 từ hiếm, hay độ trùng từ (Jaccard) ≥ 0,5; bài đại diện (`cr: 1`) là nguồn hạng cao nhất (`tierOf`), rồi bài đọc trực tiếp từ báo, rồi bài nối nhiều nhất.

## Pipeline gom tin (`.github/workflows/update.yml`, job `gather`)

Lịch: phút 00 và 30 mỗi giờ; GitHub thường bỏ hoặc trễ lượt theo lịch, nên `keepalive.yml` chạy một job canh khoảng 5,5 giờ: tới mỗi mốc :00/:30 (5 phút khi có lễ đang live) mà chưa có lượt nào thì tự kích hoạt. Nó được khởi động lại sau mỗi lượt theo lịch hoặc deploy, và có lịch riêng mỗi 3 giờ để tự hồi phục (GitHub có thể trễ hoặc bỏ lượt). Một hàng đợi `gazette`, không huỷ lượt đang chạy. Mỗi lượt (`scripts/gather-run.sh`):

1. Lấy dữ liệu mới nhất từ nhánh `data`.
2. `scripts/gather.mjs`: đọc RSS, podcast, YouTube, Google News/Bing News (16 ngôn ngữ, xoay vòng chủ đề và tên trong watchlist; Team Deakins mọi lượt), đổi link Google News sang link gốc, dịch tiêu đề/đoạn trích, gắn loại tin (`k`) và nhãn thiết bị (`tg`), lọc chỉ giữ tin quay phim (`scripts/lib/classify.mjs`), tin điện ảnh chung vào `data/film/`. Chống trùng theo URL chuẩn hoá và mã tin `f` + 10 chữ số hex (băm URL). Mỗi tin giữ ngày đăng `p` và ngày gom `at`; tin đăng lâu trước khi gom được đánh dấu `old`. Sức khoẻ từng nguồn ở `data/feed/state.json` (`lastSuccessAt`, `lastAttemptAt`, `lastError`, `errorType`, `consecutiveFailures`, `recentStories`, `status`, `cooldownUntil`); lỗi có loại (network, timeout, http_429/403/404/5xx, invalid_feed, parse_error), thử lại 1 lần, tôn trọng Retry-After, nghỉ theo cấp số nhân (tối đa 24 giờ). Trang hiện ở Sources › Pipeline health.
3. `scripts/festivals.mjs --if-stale` (6 giờ/lần): line-up, đề cử, giải từ Wikipedia/Wikidata, qua `scripts/lib/validate-festivals.mjs` (giữ bản cũ nếu dữ liệu mới hỏng/sụt).
4. `scripts/build-indexes.mjs`: chỉ mục `id-map` và `search` (dưới); mặc định chỉ dựng lại tháng có file ngày đổi (`data/feed/index-cache.json`), `--full` dựng lại hết, `tests/test-indexes.mjs` kiểm tra hai cách cho cùng kết quả.
5. `scripts/test-data.mjs`: kiểm tra dữ liệu (JSON hợp lệ, mã tin, ngày, trùng mã, `id-map` khớp `days/` hai chiều, `search/index.json` không liệt kê tháng không tồn tại và số tin khớp từng tháng, schema `search/*.json`, `dop-stats.json`, `festivals.json`). **Lỗi nghiêm trọng thì dừng, không lưu, không publish.**
6. Lưu nhánh `data` (1 commit, `--force-with-lease`; dừng nếu số file `data/feed/days` giảm).
7. Chỉ publish khi nội dung đọc được đổi (ngày, latest, chỉ mục, `dop-stats.json`, film, festivals), và chỉ sau khi `tests/check-js.mjs` và smoke test trên trang vừa dựng đều qua; lỗi thì dữ liệu vẫn được lưu nhưng trang không đổi.

## Deploy khi đẩy lên `main` (job `deploy`)

Lấy dữ liệu nhánh `data` → dựng lại chỉ mục (`scripts/build-indexes.mjs`) → `scripts/test-data.mjs` → `tests/check-js.mjs` (cú pháp từng module, mọi tên import đều được export, module nào cũng nối tới `main.js`, danh sách cache của `sw.js` khớp `js/`) → dựng trang (`BUILD_ONLY=1 scripts/publish.sh`) → các test đơn vị (`tests/test-live.mjs`, `test-overrides.mjs`, `test-indexes.mjs`, `test-cluster.mjs`) → `tests/smoke.cjs` (Playwright: HTML tĩnh 1 `<h1>`, snapshot đúng thứ tự, không bản republisher, `?v=` và precache, các trang chính, 1 `<h1>` mỗi route, không tin chất lượng thấp ở đầu Home, không tràn ngang ở 360/390/768/1280 px, Tab có viền focus, bộ lọc, Archive, Search, mở tin theo mã, Festivals, không cuộn ngang trên điện thoại, không lỗi JavaScript) → publish `gh-pages` → kiểm tra GitHub Pages phục vụ đúng phiên bản (`version.txt`). Bước nào lỗi thì job dừng và báo đỏ.

## Phân loại (`scripts/lib/taxonomy.mjs`, tất cả tự động, ghi "auto" trên trang)

- **Loại tin** (`k`): Interview, Podcast, Video, BTS, Masterclass, Analysis, Project, Awards, News (Industry News).
- **Mức liên quan** (`rl`): `core` Core Cinematography, `craft` Craft-related, `industry` Film Industry, `gear` Gear & Commercial.
- **Chủ đề kỹ thuật** (`rt`, 16 thẻ): Camera, Lens, Film Stock, Digital Format, Lighting, Exposure, Composition, Framing, Blocking, Camera Movement, Color, Filtration, Grip, Production Design, Post-production, Workflow (từ khoá nguyên từ trong tiêu đề + đoạn trích).
- **Hạng nguồn** (`tr`): 1 tổ chức/ấn phẩm quay phim chuyên nghiệp, nguồn trực tiếp; 2 chuyên ngành; 3 báo điện ảnh chung và kết quả tìm kiếm; 4 thương mại/hãng.
- Một tin có thể mang cùng lúc loại, nhiều thẻ kỹ thuật, nhiều nhãn thiết bị và nhiều DoP.

## Search và Archive

- `data/feed/days/YYYY-MM-DD.json`: bản ghi theo ngày gom (nguồn gốc của mọi thứ, chỉ tăng).
- `data/feed/id-map/<x>.json` (16 file): mã tin → ngày, theo chữ số hex thứ 2 của mã. Mở `#read-<id>` cũ bằng 2 request.
- `data/feed/dop-stats.json`: `{v: 1, days, first, last, dops: {<slug tên>: {name, totalStories, latestPublishedAt, latestStoryId, latestTitle, watch?}}}`. Tính trên toàn bộ Archive cho mọi DoP được nhắc tên và mọi tên trong watchlist (kể cả khi chưa có tin); `latestPublishedAt` là ngày đăng, hoặc giờ gom khi nguồn không ghi ngày hay ghi ngày sau lúc gom. Trang Watchlist (cột Latest story, Stories) và trang từng DoP đọc file này.
- `data/feed/search/YYYY-MM.json`: mảng, mỗi phần tử `id`, `t` (tiêu đề gốc), `te` (tiêu đề tiếng Anh nếu khác), `d` (ngày gom), `p` (ngày đăng), `s` (nguồn), `k` (loại), `n` (DoP), `x` (đoạn trích ≤ 240 ký tự), `l` (ngôn ngữ, bỏ khi `en`), `m` (`a`/`v`), `tg`, `rt`, `rl`, `tr`, `cf`, `rv`, `old`. `search/index.json`: `{v: 2, months: [["YYYY-MM", số tin]…] (mới trước), total, first, last, days, missing}`.
- Trang Search tải index + 3 tháng mới nhất khi mở, tháng cũ hơn 2 file một lượt; tháng nào lỗi được ghi rõ ("results are incomplete") kèm Retry. Lọc theo loại, mức liên quan, chủ đề, ngôn ngữ, nguồn, thời gian; sắp theo độ khớp, ngày đăng, ngày gom; hiện 50 kết quả/lần.
- Archive: theo năm/tháng/ngày, ngày sớm nhất, các ngày không có bản ghi, số tin thật của mỗi ngày.

## Sao lưu và khôi phục

- **Tự động:** `.github/workflows/backup.yml` mỗi Chủ nhật 03:41 UTC chạy `scripts/backup-data.sh`: nén cả nhánh `data` cùng các file sửa tay của `main` (`main/data/watchlist.json`, `sources.json`, `event-times.json`, `main/config/`) thành `data-YYYY-MM-DD.tar.gz` trong Release `data-backup-YYYY-MM-DD`, giữ 4 bản mới nhất. Script kiểm tra archive có `data/feed/days/*.json`, `data/feed/state.json`, watchlist, `config/gather.json`; thiếu thì workflow đỏ. (Lỗi trước 5/12/2026: `tar -tzf | grep -q` dưới `pipefail` làm bước kiểm tra luôn lỗi, nên chưa từng có bản backup nào.) Chạy tay: Actions → "Weekly data backup" → Run workflow.
- **Khôi phục** (`scripts/restore-data.mjs`, không bao giờ xoá dữ liệu đang có): `node scripts/restore-data.mjs data-YYYY-MM-DD.tar.gz --full` (mọi ngày: tin thiếu được thêm lại, tin đang có giữ nguyên; film press gộp tương tự; festivals, state, latest/index chỉ chép khi thiếu, `--replace` để ghi đè), `--month YYYY-MM`, `--day YYYY-MM-DD`, `--story <id>` (tìm qua id-map của bản backup), `--config` (ghi bản watchlist/config lúc backup vào `restored-main/` để so, không ghi đè `main`), `--dry-run`, `--to <thư mục>`. Sau đó `node scripts/build-indexes.mjs --full && node scripts/test-data.mjs`, rồi lưu nhánh `data` như bước 4 của `scripts/gather-run.sh` (commit orphan, push `--force-with-lease`).
- **Test:** `tests/test-backup.sh` (CI, job deploy) dựng backup từ một repo tạm chứa bản sao dữ liệu, khôi phục toàn bộ vào thư mục rỗng (đủ ngày, đủ tin, chỉ mục dựng lại, test dữ liệu qua), khôi phục tháng/ngày/tin bị mất, kiểm tra tin đang có không bị ghi đè, `--dry-run` không ghi, backup thiếu `days/` bị từ chối. Không đụng dữ liệu thật.
- Nhánh `data` chỉ giữ 1 commit, nên có thể **sao lưu tay** bằng cách tải về: `bash scripts/pull-data.sh` rồi nén thư mục `data/`, hoặc `bash scripts/backup-data.sh origin/data HEAD backup.tar.gz`. Bản trên `gh-pages` cũng chứa dữ liệu đọc được (`git archive origin/gh-pages data`), trừ `state.json`/`seen.txt`.
- **Publish dở dang:** `gh-pages` mang `site-data.txt` = `<băm dữ liệu> code:<băm code>`; lượt gom tin sau publish lại khi một trong hai khác (publish lỗi, hoặc lượt deploy từ `main` bị lượt khác thay chỗ trong hàng đợi `gazette`). Dữ liệu đã lưu không bị gom lại.
- Người đọc: trang Saved và Export/Import backup đã bỏ (11/12/2026); tin đã đọc và vị trí nghe podcast vẫn lưu trong trình duyệt.

## Xử lý sự cố

| Hiện tượng | Xem ở đâu / làm gì |
|---|---|
| Issue "[Alert] Pipeline failure" | ≥2 lượt liền lỗi; mở link lượt chạy trong issue, đọc bảng công đoạn trong Summary. Issue chỉ tự đóng sau 2 lượt xanh liền (từ 11/12/2026; trước đó một lượt xanh lẻ đã đóng issue, nên đợt lỗi 06–11/12 bị chia thành 15 issue) |
| Issue "[Alert] Site probe failure" | Workflow "Site probe" (`site-probe.yml`, 2 giờ/lần, `scripts/probe-site.cjs`) đỏ 2 lần liền; Summary và artifact `probe-report.json` ghi lớp lỗi: HTTP, DATA, STALE (dữ liệu > 6 giờ), JS, ROUTE (`#read-<id>`, refresh, back/forward), RENDER, SW |
| Kiểm tra nhất quán dữ liệu | `node scripts/audit-data.mjs --out audit-report.json` (chỉ đọc; `--root` thư mục chứa `feed/`) |
| Không có tin mới | Tab Actions → "Gather news and update site": lượt cuối có lỗi đỏ? Lỗi "Data tests failed" → đọc dòng `::error::` |
| Deploy đỏ ở smoke test | Log bước "Browser smoke test": dòng `FAIL` cho biết trang/chức năng hỏng |
| "GitHub Pages still serves another version" | Settings → Pages: Deploy from a branch → `gh-pages` → `/ (root)`; hoặc Pages đang chậm, chạy lại job |
| Festivals mất line-up | `data/festivals.json` → `warnings`; Gather log trên trang (chế độ `?admin=1`) |
| Một nguồn không có tin | Trang Sources: cột Status, Last worked, lỗi cuối |
| Deploy đỏ ở "JavaScript checks" | Dòng `::error::` chỉ ra file và tên import/export bị lệch |
| Trang báo "could not be loaded" ở một khu vực | File đó lỗi khi tải; bấm Retry. Header ghi "Offline copy" khi đang dùng bản service worker lưu |
| Chạy thử dưới máy | `bash scripts/pull-data.sh`, `node scripts/build-indexes.mjs`, `node scripts/test-data.mjs`, `node tests/check-js.mjs`, `BUILD_ONLY=1 RUNNER_TEMP=/tmp bash scripts/publish.sh`, `node tests/smoke.cjs /tmp/gazette-site` (cần `npm i --no-save playwright` và `npx playwright install chromium`) |

## Bộ lọc quay phim (5/12/2026)

`screen({title, desc, trust, names, tags})` trong `scripts/lib/classify.mjs` trả `{ok, why}`. `why`: politics, mainstream entertainment, another craft, corporate PR, promotion, social prompt, not cine gear, no cinematography signal. Gather gọi sau luật giữ tin cũ (không đạt thì tin chỉ có thể vào luồng báo điện ảnh). `build-indexes.mjs` chấm lại mọi tin của Archive: mục Search có `off: <why>`; `data/feed/offfront.json` `{v:1, ids:{<id>: <why>}}` (tin 30 ngày của luồng quay phim + video/podcast của `data/film/latest.json`); `data/feed/topics.json` `{v:1, total, tg:{}, rt:{}}`. Test: `tests/test-classify.mjs`.

Film press (`data/film`) dùng luật `filmNews` như trước đợt nâng cấp 4 pha (5/12); `offfront.json` `film` chỉ ghi bản đăng lại. Không còn giới hạn số tin theo nguồn/ngày khi hiển thị.

## Chuỗi video và đa ngôn ngữ (5/12/2026)

- `js/feed.js` `seriesOf(x)`: khoá chuỗi `s-<nguồn>|<tên chuỗi>` (đuôi "| Tên N", không nhận năm 19xx/20xx) hoặc `t-<nguồn>|<tiêu đề>` (tiêu đề lặp lại); `groupSeries(list)` gộp khoá có ≥3 video vào video mới nhất (bản sao nông có `_ser {key, label, items}`), không xoá gì. Dùng ở Latest (Home), `renderList`, lưới Videos (`rlBuild`, `rl.ser`).
- `scripts/lib/classify.mjs` `screenStored(x, trust)`: `screen()` trên tiêu đề gốc; nếu chỉ thiếu tín hiệu ("no cinematography signal") và có `te`, chấm lại trên bản dịch. Lý do loại khác (chính trị, social prompt, another craft…) giữ nguyên.
- `scripts/gather.mjs` `translateItems`: `badTranslation` (không có chữ, hoặc "en" cho tiêu đề không Latin / không đổi chữ) → `trn` +1, thử lại lượt sau; lần thứ 3 thì `tr` = ngôn ngữ gốc, không dịch nữa. `trn` được vá vào file ngày.
- `scripts/lib/cluster.mjs`: tiêu đề CJK liên kết khi mỗi bên ≥6 cặp ký tự và Jaccard cặp ký tự ≥0,6.

## Releases (`scripts/releases.mjs`, 6/12/2026)

- Công đoạn "releases" trong `gather-run.sh` (sau festivals, không chạy ở lượt live): `node scripts/releases.mjs --if-stale` (12 giờ), timeout 120 s, lỗi thì khôi phục `data/releases.json` + `data/releases-cache.json` cũ.
- `scripts/lib/releases.mjs`: `parseWtsMonth` (tiêu đề ngày `<h2>` + ảnh link tới trang phim), `parseBluray` (object `movies[i] = {…}`), `groupDiscs`, `titleFromSlug`. Test: `tests/test-releases.mjs` (server giả, cả hai nguồn, nguồn lỗi giữ danh sách cũ, `--if-stale`).
- `publish.sh` ghi `releases.json` rỗng khi chưa có, không đưa `releases-cache.json` lên site.

## Sự cố 06–11/12/2026 (điều tra 11/12)

- **Triệu chứng:** 142 lượt Gather đỏ từ 06/12 14:00 UTC tới 11/12 06:29 UTC ("publish: smoke test failed: data saved, site not published"), site đứng yên tới 11,5 giờ (07/12 22:32 → 08/12 10:02 UTC). Dữ liệu vẫn được lưu đều trên nhánh `data`.
- **Nguyên nhân (log từng lượt):** 141/142 lượt đỏ ở cùng một kiểm tra `390px Home: layout shift while loading` (0,102–0,187 > 0,1); 1 lượt (#983) ở kiểm tra Jina breaker. Hàng tiện ích đầu trang ở điện thoại chỉ giữ chỗ 59 px (2 dòng); khi dữ liệu về, "Updated N min ago (hh:mm)" + "Live" cạnh nút Alerts xuống dòng thứ 3 (76–134 px), đẩy cả header. Độ dài chữ đổi theo độ cũ dữ liệu lúc smoke chạy nên lỗi lúc có lúc không. Sửa: dưới 700 px `.u-l` là lưới 2 hàng cố định (ngày / trạng thái), chữ dài cắt bằng "…"; smoke thêm kiểm tra tất định ép chuỗi dài nhất ở 320/360/390/430 px.
- **Archive và Feed index "lệch":** không tái hiện được trên dữ liệu đã lưu. `test-data.mjs` chặn lưu khi một ngày có file mà thiếu trong `feed/index.json`, và `index.json`, `days/`, `search/` nằm trong cùng một commit; nhánh `data` và `gh-pages` chỉ giữ 1 commit nên không dựng lại được ảnh chụp cũ. Các số trong báo cáo (900, 944, 985) nhiều khả năng là đọc từng file ở các thời điểm khác nhau (suy luận). Thêm audit chặn lưu như bảng trên.
- **Lỗi riêng:** 10/12 22:32 UTC push nhánh `data` bị GitHub từ chối (`commit_refs_rules`) → thêm thử lại.
- **Probe:** "Probe" và "probe-live" trong danh sách Actions là workflow dò nguồn ASC tạm thời, file đã xoá từ 30/11; trước 11/12 không có gì giám sát site thật. Thêm "Site probe".
- **Keepalive cancelled:** đúng thiết kế (`cancel-in-progress: true`, bản mới thay bản đang chạy). Phần lớn lượt Gather là `workflow_dispatch` do keepalive kích hoạt vì GitHub bỏ lượt lịch.

## Books (`#books`, `scripts/fetch-books.mjs`, 11/12/2026)

Workflow riêng `update-books.yml` (thứ Hai 04:30 UTC + lượt dự phòng, `workflow_dispatch` có `dry_run`/`debug`), không nằm trong lượt gom tin. Bốn lớp: (1A) JSON Shopify của ASC Store, MACK, A24 Shop; (1B) trang danh mục Routledge / Focal Press, Bloomsbury (403, bỏ qua), Faber, Michael Wiese, Taschen → trang từng sách → JSON-LD; (2) Google Books (`GOOGLE_BOOKS_KEY`, `showPreorders=true`, chỉ nhà xuất bản trong danh sách cho phép) và Open Library (ISBN, tìm canon); (3) `config/books-canon.json`; (4) "In the press" từ kho tin, gộp trùng, kệ, chủ đề. Mỗi nguồn có timeout, thử lại cho lỗi mạng/5xx/429, nghỉ giữa các request và một dòng trạng thái trong `meta.sources`. Không bịa: trường thiếu là `null`, ngày chỉ lấy từ nguồn (JSON-LD, Google, Open Library, câu "Publication date: …" trong mô tả). `validate-books.mjs` chặn ghi khi file không hợp lệ, thiếu canon hoặc số sách ngoài canon sụt dưới một nửa. File bị từ chối thì giữ file cũ và lượt chạy đỏ (exit code của `fetch-books` không bị `| tee` che). Hai mục canon không bao giờ gộp với nhau trong `dedupe` (cờ `isCanonSeed`); ISBN trùng ở lại mục đầu (sự cố 11/12: Google 429, 32/33 canon). `save-books.sh` ghi `data/books.json` vào nhánh `data` (lease, chung hàng đợi `gazette`), rồi kích hoạt lượt `mode=publish`. Trang: `js/books.js`; Saved `kind: "b"`; Pipeline health "Book catalog sources".

**Cập nhật tối 11/12/2026.** Hai kệ `published`/`upcoming` (`isNew` cho sách 12 tháng), hai chủ đề `cinematography`/`filmmaking`, bỏ sách kịch bản (`isScreenplay`). Danh sách DoP = Watchlist + `config/dop-authors.json` (`scripts/lib/dop-names.mjs`: `buildRoster`, `nameKey`, `dopOfAuthor`, `dopsInText`, `byDop`). Damiani: `products.json` (tối đa 12 trang) → cổng DoP/điện ảnh → trang sản phẩm (`damianiDetails`: ISBN, Pagine, Stagione). Quét tác giả Google Books (`authorSweep`): Watchlist chưa kiểm 14 ngày + 50 tên xoay vòng, `inauthor:` (+ `intitle:` cho tên không phổ biến), `lowContent`, `REPUTABLE`/`VISUAL_SIGNAL` cho tên phổ biến; con trỏ `data/books-state.json` (`{v, updatedAt, cursor, dops: {slug: {lastCheckedAt, found}}}`) chỉ ghi khi catalogue được ghi; `save-books.sh` thêm cả file này vào nhánh `data`, `gather-run.sh` giữ nó qua các lượt. `config/books-upcoming.json`: danh sách thủ công tuỳ chọn. Trường mới: `matchedDops`, `isNew`; `meta`: `publishedCount`, `dopBooksCount`, `rosterSize`, `dopsScanned`. Trang: `dopBooks`, `dopBooksHTML`, `dopBookCount`, `booksForQuery` trong `js/books.js` (Watchlist, trang DoP, Search), route `#books-dop-<slug>`.

**Sửa tối 11/12/2026.** Bỏ A24 Shop. `dedupe`: `titleKey`/`fullKey` (bỏ chữ ấn bản, & = and), bản cửa hàng không tác giả gộp theo tiền tố từ; tên sách có tác giả thắng. `checkCovers`: tải bìa Google/Open Library (6 luồng, `?default=false` với Open Library), bỏ ảnh lỗi/nhỏ, ảnh trùng byte trên hai sách, file ảnh Shopify dùng cho hai tên. `olAuthorSweep`: `search.json?author="Tên"&sort=new`, ≤220 request, `state.ol`, cần tín hiệu hoặc NXB uy tín, không ISBN. `meta.cacheV` 2 (file cũ không được dùng làm bộ nhớ đệm), `meta.olScanned`.

**Thư mục sách (12/12/2026).** Lượt Update Books đầu tiên có lớp này (11/12, 18:39 UTC) bị huỷ sau 25 phút: truy vấn sách Wikidata đặt danh sách kiểu sách (`VALUES ?type`) trong mẫu chính nên dịch vụ duyệt mọi cuốn sách trên Wikidata, cả 9 truy vấn hết giờ (18 phút). Sửa: mỗi quan hệ một truy vấn đơn giản (P50, P98, P921; `WORK_RELS`) cùng dạng với các truy vấn của DoP profiles vốn chạy tốt (bản UNION, cả khi đặt trong truy vấn con, vẫn hết giờ ở lượt 19:19), kiểm kiểu ở `worksRows` (`BOOK_TYPES`), lỗi đầu tiên ghi vào ghi chú nguồn, 20 item/truy vấn, timeout 45 s, dừng sau 3 truy vấn lỗi, ngân sách thời gian `BOOKS_BIBLIO_MS` (9 phút; phần còn lại chờ lượt sau); job 40 phút. Lớp thư mục `biblioLayer` trong `fetch-books.mjs`: (1) Wikidata (`scripts/lib/wikidata.mjs`): tên → item có nghề cinematographer Q222344 (`resolveQuery`, 40 tên/truy vấn, `state.qid` 180 ngày khi có, 30 khi không, tên trùng nhiều item thì bỏ), sách P50 tác giả / P98 biên tập / P921 chủ đề với kiểu sách, ấn bản, catalogue (`worksQuery`; ngày theo đúng độ chính xác 9/10/11); (2) mỗi lượt `BOOKS_BIBLIO_BATCH` (60) tên xoay vòng, 14 ngày/lần (`state.bib`): bài Wikipedia tiếng Anh (pageprops `wikibase_item` phải đúng item của DoP) → mục Bibliography/Books/Publications (`scripts/lib/biblio.mjs` `parseBiblioHtml`: tên in nghiêng, năm/ngày, NXB, ISBN, vai trò, "forthcoming", catalogue, tập), Open Library `q="Tên"` (tên phổ biến cần `FILM_SIGNAL`), Internet Archive (`advancedsearch`, creator); (3) Google Books thêm vector B `intitle:"Họ" (cinema OR film OR cinematography OR photography)` và C `"Tên đầy đủ"` cho tên không phổ biến (`contributorOf`). Radar tin: `bookRadar` (tin 60 ngày nêu tên DoP + từ công bố sách, ≤40) vào `meta.radar`, hiện ở Pipeline health. `config/books-biblio-supplements.json`: mục bổ sung thủ công, bắt buộc có `source`. Trường mới: `publishYear`, `sortDate` ("YYYY-MM-DD", 00 cho phần không rõ, "9999-99-99" khi không có ngày), `contributorRole` (author/editor/co-author/photographer/subject), `catalog`; `shelf` 5 giá trị (`SHELVES` trong `book-utils.mjs`: `upcoming` ngày ở tương lai hoặc pre-order không ngày, `announced` sắp ra không ngày không ISBN, `new_release` 12 tháng, `canon`, `backlist`), mốc "hôm nay" tính lúc chạy (`meta.today`). Gộp tập: `volKey` (La Mã = số). `validate-books.mjs`: không ngày tương lai ở kệ đã xuất bản, không ngày quá khứ ở Coming Soon, `sortDate`/`publishYear` khớp. Trang giữ 2 mục theo yêu cầu (Published = new_release + canon + backlist, Coming Soon = upcoming + announced): Published nhóm theo năm `<h3>` mới nhất trước, Coming Soon theo năm gần nhất trước rồi khối "Announced · date TBA"; lọc theo DoP hiện cả hai mục, dòng "bibliography: N books" và nút Newest/Oldest first; ngày đầy đủ trên thẻ (`<time>`), badge Announced/Backlist/Edited by/Co-authored/Photographs by/Exhibition catalogue, link WorldCat + AbeBooks (link tìm kiếm) cho sách backlist không có link mua. File `books.json` cũ (kệ `published`) vẫn đọc được.

## Film News v5 (`scripts/lib/film-news.mjs`, 12/12/2026)

Luồng: gom (`gather.mjs` `filmNews` → `filmGate`, tin mới; tin bị loại không được lưu) → lưu `data/film/latest.json` + `days/` → `build-indexes.mjs` chấm lại toàn bộ (latest + mọi ngày còn giữ) bằng `filmGate` → `offfront.json` `film: {id: mã lý do}` → trang (`filmAll`, tab Film News, Trending) ẩn các id này. Hai nơi chấm có thể khác nhau vì lúc gom có `trust` (nguồn), lúc dựng chỉ mục thì không; trang hiện theo lần chấm của `build-indexes`.

Nguyên nhân gốc (v4, `classify.mjs` `filmGate`): (1) `if (!v4.shieldApplied && …)` trước mọi loại trừ trừ thảm đỏ/danh sách: `shieldApplied` = nguồn craft thuần, từ craft trong tiêu đề hoặc đoạn trích, tên DoP, ≥3 tín hiệu ở thân bài; (2) `FILM_STRONG` gồm tên hãng (Universal, Paramount, Marvel, Neon), liên hoan và giải nên tin âm nhạc của Universal Music, chương trình Paramount+ đi qua các luật `!strong`; (3) `filmNewsV4` trả `ok:false` cho luật ngữ cảnh nhưng `filmGate` chỉ xem `hardReject`; (4) `FILM_SIG` có "screen", "feature", "series", "spin-off"…; (5) thiếu hẳn nhóm tin sản xuất/ngành/phê bình không chứa chữ "film" nên 20–35 % tin thật bị loại.

v5: `filmGate` giữ các bước chung (V4 `hardExclusions`, `FG_LIST`, `PROMO`, tên miền thể thao, `gameNews`), rồi `filmNewsCheck({title, original, desc, dom, outlet})` trả `{ok, code, why, field, uncertain}`. Thứ tự: loại trừ cứng (mỗi luật `[code, regex, ngoại lệ hẹp, full]`; tiêu đề bỏ tên phim trong ngoặc để "Kiss of the Spider Woman" không bị coi là đời tư; tên show thực tế và game thử trên cả tiêu đề) → trang cơ sở dữ liệu → cáo phó (người dẫn chương trình, ca sĩ, diễn viên sân khấu: bỏ) → TV có kịch bản (`tvOnly`: có từ TV, không có từ phim/liên hoan/hãng) chỉ giữ craft, ngành, sản xuất/phát triển → liên hoan/giải → craft quay phim → ngành → sản xuất → casting (cần phim được nêu) → phim → người làm phim → phê bình/phỏng vấn (cần tên phim hoặc từ phim) → văn hoá điện ảnh/phục chế → `film_general` → đoạn mô tả hỗ trợ. `filmGate` thêm: tín hiệu craft V4 (`craftSignal`) chỉ biến tin "chưa rõ" thành `cinematographer_news`; cáo phó từ báo điện ảnh chuyên không có dấu hiệu nghề khác được giữ. `filterTrace` có `matchedRules[0]` = mã, `reason`, `uncertain`.

Kiểm chứng: `node scripts/film-news-audit.mjs [--dir data/film] [--before <bản cũ>/scripts/lib/classify.mjs] [--json out.json]` đếm theo mã trên dữ liệu đã lưu, không gọi mạng. Kết quả 12/12/2026 trên 3.320 tin (latest + 9 ngày): trước giữ 2.097 / bỏ 1.223; sau giữ 2.186 / bỏ 1.134 (357 "uncertain"); trong số tin bản cũ giữ, bản mới bỏ 116 TV giải trí, 82 hướng dẫn xem/quảng bá/dự đoán, 41 đời tư/chuyện phiếm, 6 âm nhạc, 8 game, 6 trang cơ sở dữ liệu, 3 chính trị, 37 không đủ ngữ cảnh. Mẫu gắn nhãn tay trước khi luật xong: tập phát triển 170 tin (152 đã quyết): precision 0,781 → 0,949, recall 0,789 → 0,989; tập giữ riêng 160 tin (134 đã quyết, gắn nhãn trước khi đo; sau lần đo đầu 0,883/0,938 có sửa thêm các lỗi chung tìm thấy ở tập này): precision 0,828 → 0,959, recall 0,845 → 0,969.

## DoP profiles (Watchlist, `scripts/fetch-dop-profiles.mjs`, 12/12/2026)

Workflow `update-dop-profiles.yml` (Chủ nhật 05:00 UTC, `workflow_dispatch` có `limit`, `dry_run`; Node 20). Cả hai job ngoài hàng đợi `gazette` (hàng đợi `dop-profiles`): GitHub chỉ giữ một job chờ trong mỗi nhóm concurrency và huỷ job chờ cũ hơn, nên lượt đầu (11/12/2026) job `save` đang chờ trong `gazette` bị lượt gom tin theo lịch huỷ. Job `save` chờ tới khi không còn lượt gom tin hay Update Books nào đang chạy/xếp hàng (tối đa 40 phút), rồi ghi trong vài giây: `scripts/save-data-files.sh dop-profiles data/dop-profiles.json data/dop-profiles-state.json` (bản chung của `save-books.sh`, lease, thử lại 5 lần) rồi kích hoạt lượt `mode=publish`. Có bước kiểm tra không có file `.tsv`/`.tsv.gz` nào trong cây làm việc.

Nguồn (`scripts/lib/dop-profile.mjs`, hàm thuần): (1) bộ dữ liệu IMDb phi thương mại đọc theo luồng (fetch → gunzip → readline, không ghi đĩa): `name.basics` (chỉ khi có tên chưa có mã IMDb, 30 ngày/lần: đúng tên + nghề cinematographer, đúng một người), `title.principals` (category `cinematographer`), `title.episode` (tập → series), `title.basics` (movie, tvMovie, tvMiniSeries, tvSeries, short; bỏ adult); mã nm lấy từ Wikidata P345 trước. Bộ dữ liệu IMDb được dùng cho mọi DoP có mã mỗi lượt (DoP ngoài lô chỉ được thêm phim mới, không bớt). (2) Wikidata: `resolveQuery` (item có nghề Q222344), `infoQuery` (bài Wikipedia tiếng Anh, P345, P4985 TMDB), `filmsQuery` (P344; tập P179 → series; bỏ video âm nhạc, quảng cáo, game), `awardsQuery` (P166 thắng, P1411 đề cử, P1686 tác phẩm, P585 ngày; bỏ huân chương, tước hiệu, học vị). (3) Wikipedia: bài phải có `wikibase_item` đúng item; mục Filmography (bảng có rowspan/colspan qua `tableGrid`, cột cờ Director/Cinematographer chỉ lấy dòng đánh dấu DoP, bỏ mục con vai trò khác, danh sách gạch đầu dòng), mục Awards (bảng có cột Result: `{{won}}`/`{{nom}}`, dòng pending bị bỏ) và trang "List of awards and nominations received by …" nếu có (kiểm 50 tên/request). (4) TMDB `combined_credits` chỉ khi có secret `TMDB_API_KEY` hoặc `TMDB_TOKEN` (repo chưa có secret TMDB nào: nguồn này đang tắt), job Director of Photography / Cinematography / Cinematographer.

Gộp: phim theo tconst rồi tên chuẩn hoá (bỏ dấu, mạo từ đầu) + năm ±1 (khớp theo thứ tự IMDb > Wikidata > Wikipedia > TMDB), tiêu đề hiện là tên tiếng Anh nếu có (nhãn Wikidata, rồi Wikipedia, rồi IMDb primaryTitle vốn hay là tên gốc: "Gei wo 1 tian" = "Just 1 Day"); hai tựa cùng tên cùng năm phân biệt bằng loại IMDb ("(TV series)"…), không phân biệt được thì gộp; ô "tác phẩm" là chính giải thưởng ("Lifetime Achievement Award") thì phim để null; mới nhất trước, không năm ở cuối; giải: tên chuẩn hoá (`normAward`: Oscar → Academy Awards, BAFTA, ASC, BSC, Camerimage…; nhãn Wikidata "X Award for Y" → "X Awards – Y"), trùng khi cùng tổ chức + ≥60 % từ hạng mục + cùng phim + năm ±1; một giải đã thắng không còn ở đề cử; bỏ chú thích (`tidy`). Lô xoay vòng `DOP_PROFILES_LIMIT` (50), chưa kiểm trước rồi cũ nhất. Bảo vệ: nguồn lỗi với một DoP (hoặc kết quả mới ít hơn một nửa) thì hợp với hồ sơ cũ (`unionProfile`), không bao giờ xoá. `data/dop-profiles.json` `{v, meta:{generatedAt, totalProfiles, completedCount, rosterSize, batch, sources}, profiles:{slug:{n, f:[[tên, năm|null]], w:[[giải – hạng mục, phim|null, năm|null]], m, s:{i,d,p,t}, c}}}`; `data/dop-profiles-state.json` `{v, updatedAt, dops:{slug:{name, imdbId, wikidataId, tmdbId, wpTitle, lastCheckedAt, status, qidAt, nameAt}}}` (không publish). `validate-dop-profiles.mjs`: dạng bộ, năm hợp lệ, không chữ null/undefined/NaN, không trùng, giải thắng không ở đề cử, thứ tự mới nhất trước, `meta.totalProfiles`. Trang (`js/watchlist.js`): nút Profile ở mỗi dòng Watchlist (cả bấm vào dòng) và nút "Filmography & awards" ở trang DoP mở `<dialog id="dopProf">` (showModal, Esc/✕/bấm nền để đóng, focus về nút), file chỉ tải khi mở hồ sơ đầu tiên; dòng "N films · N wins · N nominations", 3 tab (Filmography / Awards won / Nominations; phím ←/→/Home/End), 20 phim đầu + "Show all N films", không ảnh, không link trên dòng; chưa có hồ sơ: "Filmography and awards data pending next weekly update."; ghi công "Information courtesy of IMDb (imdb.com). Used with permission." SW `dg-shell-v45`. Test: `tests/test-dop-profiles.mjs` (CI), smoke (lazy load, modal, tab, Show all, Esc, 375/1440 px), a11y (`watchlist+profile`).

## Line-ups và Live now (11/12/2026)

Kỳ không có ngày (BIFA 2026: infobox Wikipedia trống) từng rơi xuống cuối Line-ups. Giờ `festivals.mjs` lấy `dates[năm]` trong cấu hình khi Wikipedia không có ngày, và trang lấy `upcoming[].from` khi dữ liệu cũ còn thiếu. Hàng Live now ở trên Line-ups gồm kỳ đang diễn ra và lễ đang có kết quả live; smoke kiểm tra mọi thẻ Line-ups có ngày và các kỳ đã xong xếp mới nhất trước.

