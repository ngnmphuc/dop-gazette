# The DoP Gazette: hướng dẫn cho Claude

Trang báo điện tử tổng hợp tài liệu học nghề cinematography (phỏng vấn, masterclass, podcast, BTS…) và dự án phim của các đạo diễn hình ảnh. Trang tĩnh trên GitHub Pages: https://ngnmphuc.github.io/dop-gazette/

Mọi chữ hiển thị trên trang viết **tiếng Anh** (từ 30/11/2026), ngắn gọn, thực tế; giữ nguyên tên riêng và tiêu đề gốc. Tài liệu cho người dùng (README) viết tiếng Việt.

**Chế độ hiện tại (từ 30/11/2026): chỉ gom tin tự động, không dùng Claude.** Scheduled task bản tin của Claude đã tắt; trang lấy tin gom tự động làm nội dung chính, 9 bài đã xác minh nằm ở mục Tuyển chọn. Phần "Lần chạy bản tin" bên dưới chỉ dùng khi người dùng bật lại.

## Kiến trúc (sau đợt nâng cấp 4 Phase, 30/11/2026)

- **Dữ liệu:** code, cấu hình, watchlist, Editor's Picks trên `main`; dữ liệu gom tự động trên nhánh orphan `data` (1 commit, ghi đè bằng force-with-lease, dừng nếu `data/feed/days` giảm). Lấy về máy: `bash scripts/pull-data.sh`. Workflow 2 lượt/giờ (phút 00 và 30; GitHub hay bỏ lượt nên `.github/workflows/keepalive.yml` chạy một job canh khoảng 5,5 giờ, tới mỗi mốc mà chưa có lượt nào thì tự kích hoạt; được khởi động lại bởi lượt theo lịch, lượt deploy và lịch riêng `17 */3`. Lượt do token của repo kích hoạt không tự kích hoạt workflow khác, nên không dùng chuỗi), hàng đợi `gazette` không huỷ; chỉ publish `gh-pages` khi nội dung đọc được đổi.
- **Chỉ mục:** `data/feed/id-map/<hex>.json` (mã tin → ngày, theo ký tự thứ 2 của mã `f…`) và `data/feed/search/YYYY-MM.json` + `index.json` (schema ở README), `data/feed/dop-stats.json` (thống kê DoP trên toàn Archive), do `scripts/build-indexes.mjs` tạo; job deploy dựng lại các chỉ mục này từ `days/` trước khi test. Trang dùng id-map để mở `#read-<id>` cũ; Search tải `index.json` + 3 tháng mới nhất khi mở, các tháng cũ hơn 2 file một lượt (tối đa 2 request cùng lúc) khi bắt đầu gõ (hoặc sau 4 giây); tháng lỗi được ghi "Searched X/Y months — N index failed to load" kèm nút Retry failed months.
- **Festivals:** `scripts/lib/validate-festivals.mjs` giữ bản cũ khi dữ liệu mới hỏng hoặc sụt bất thường, cảnh báo vào Gather log.
- **RSS mới:** chỉ vào `state.auto.pending`; duyệt qua `approvedFeeds`, chặn qua `autoBlock` (`config/gather.json`).
- **Trang đọc:** 2 lớp lọc (danh sách thẻ an toàn + DOMPurify); API WordPress (8 s) và Jina Reader (14 s, khởi động sau 1,5 s hoặc ngay khi WordPress hỏng) chạy song song, kết quả hợp lệ đầu tiên thắng và huỷ request còn lại; mã 401/403/429/451 hỏng ngay; thẻ thay thế khi lỗi; cache IndexedDB (LRU 80 bài). OpenGraph cho Cloudflare: `docs/cloudflare-og-migration.md`.
- **Trợ năng/PWA:** 1 `<h1>` mỗi màn hình, view ẩn có `hidden` + `inert`, nhãn Winner, `aria-label`; banner lỗi có Retry (các khối trống ở trang chủ ẩn theo); service worker network-first cho dữ liệu, báo "New stories available — Refresh"; SW chỉ đăng ký trên https, hoặc `localhost?sw=1`.
- **Chế độ Owner:** `?admin=1` bật (lưu localStorage, tham số bị xoá khỏi URL), `?admin=0` hoặc nút "Admin mode · Exit" tắt. Phần chỉ cho owner (form thêm DoP, bảng New domains, link Gather Log, thanh Admin mode) nằm trong `<template class="admin-tpl">` (phần tử bên trong có class `admin-el`): HTML tĩnh không có chữ hay nút quản trị; `applyAdmin()` chèn bản sao khi bật, gỡ khi tắt; sự kiện gắn kiểu uỷ quyền (`document`). Không phải cơ chế bảo mật. Banner lỗi `#errWrap` để trống, chỉ có chữ khi lỗi thật. Ảnh bìa player `#plArt` chỉ được tạo khi có ảnh hợp lệ. Thanh "Admin mode · Exit" nằm trên player nhờ `--player-offset`.
- **Saved / Follow:** Export/Import backup JSON `{app, version: 1, exportedAt, saved, followedDops, podcastProgress}` (`followedDops` = `[{id: slug, name, at}]`, không bắt buộc: backup cũ vẫn nhập được); import kiểm tra rồi gộp không trùng. Nút Follow / Following (bảng Watchlist, trang DoP) lưu localStorage `dopGazette.follow.v1`; bộ lọc "My followed DoPs" (`#wFol`) chỉ hiện khi đã follow ≥1 người. Thanh nhắc Export backup khi Saved + followed ≥ 10 và chưa export lần nào (`dopGazette.exportedAt`), Dismiss thì ẩn hẳn (`dopGazette.backupReminder`).
- **RSS:** `scripts/build-rss.mjs` (gọi trong `publish.sh`) ghi `feed.xml` (RSS 2.0, 100 tin mới nhất của `latest.json`, bỏ link Google News) cạnh `index.html`; `<link rel="alternate">` ở head, link RSS ở footer. SW không cache `.xml`/`.txt`.
- **Footer:** 1 đoạn credits (gom tự động từ báo, podcast, YouTube; chữ và ảnh thuộc nơi đăng gốc; dữ liệu và poster liên hoan từ Wikipedia/Wikidata) + link repo.
- **Cuộn trang:** `router.js` nhớ vị trí (tin ở đầu màn hình + độ lệch, số tin đã mở) theo hash trong sessionStorage `dgScroll`; quay lại từ `#read-<id>` thì cuộn về đúng chỗ (`history.scrollRestoration = "manual"`).
- **Độ tin cậy (4/12/2026):** nguyên nhân sự cố 2/12: smoke test không nhận thẻ `.pod` của podcast ở trang đọc → 38 lượt liền đỏ, không publish 05:38–22:32 UTC mà không ai biết. Đã sửa selector, thêm kiểm tra một bài chữ cố định, và: `scripts/alert.sh` mở/comment issue "[Alert] Pipeline failure" khi ≥2 lượt liền lỗi, tự đóng khi xanh lại; `timeout-minutes: 15` cho job; `timeout` cho từng công đoạn gom tin; `scripts/check-days.mjs` chặn lưu khi một ngày mất ≥10 tin hoặc >20 %; cảnh báo Gather Log khi dữ liệu > 500 MB; `.github/workflows/backup.yml` sao lưu nhánh `data` vào Releases mỗi Chủ nhật, giữ 4 bản. SW (`dg-shell-v26`) cache module theo đúng `?v=`, tải trước bản hiện tại từ `index.html`, mạng trước rồi mới tới cache cùng phiên bản (không còn 404 hay trộn phiên bản sau deploy); `getJSON` thử lại 1 lần rồi dùng bản cache (`STALE`), `index.json` lỗi thì vẫn hiện tin, header ghi "Archive index delayed"; dữ liệu cũ hơn 4 giờ thì header ghi "Updates delayed". Smoke test có kịch bản deploy dưới SW cũ, index.json lỗi, trang không JS, tin cũ ngoài 400 với 6 bộ lọc, RSS, Follow, backup, thanh nhắc, cuộn lại.
- **Editor's Picks:** không còn mục riêng; là bộ lọc "Editor's Picks (Archived)" trong Archive (`#archive-picks`; `#picks` cũ tự chuyển).

- **Kết quả trao giải live (1/12/2026):** `scripts/live.mjs` (chạy trong mọi lượt gom tin; `--eval` chạy thử trên kỳ gần nhất đã có kết quả) đọc trang chính thức (trang chủ, link kết quả, `pages` trong `config/live.json`; trang chặn 403 hoặc dựng bằng JS thì đọc lại qua Jina Reader) và bài "winners list" của báo ngành (Bing News), khớp với đề cử đã biết bằng `scripts/lib/live-match.mjs`: chỉ ghi khi đúng một đề cử được đánh dấu thắng hoặc là đề cử duy nhất dưới tên hạng mục; trang chính thức đủ, báo cần 2 tờ trùng nhau hoặc 1 bài winners list của Variety/Deadline/THR/IndieWire/Screen có chữ winner rõ; liên hoan phim bỏ giải diễn xuất. Ghi `data/live.json` (nhánh `data`), khung live từ 12 giờ trước ngày đầu tới 36 giờ sau ngày cuối, chỉ với ngày đã xác nhận. Khi `live: true`, `keepalive.yml` kích hoạt lượt `mode=live` mỗi 5 phút (chỉ đọc kết quả, smoke test rút gọn `SMOKE_QUICK`); trang tải lại `live.json` mỗi phút, banner LIVE ở Festivals & Awards và trang lễ, người thắng hiện "Winner · live" kèm nguồn. Wikipedia không dùng cho live. `config/live.json` `verified` ghi kết quả chạy thử. Test: `tests/test-live.mjs`, kịch bản live trong smoke và test pipeline.
- **Bài đầu trang (1/12/2026):** hero trang chủ là tin nổi bật mới nhất trong 3 ngày (`newestNotable` trong `js/feed.js`: có ảnh, không phải audio, không phải khuyến mãi, và có DoP được nêu tên hoặc thuộc Interview/BTS/Masterclass/Analysis/Project hoặc `sc` ≥ 3); có tin như vậy mới hơn là thay ngay.
- **Ổn định hoá (1/12/2026):** `gather-run.sh` ghi ok/partial/failed từng công đoạn vào job Summary, dừng khi nhánh `data` có mà không fetch được, publish theo dấu vân tay dữ liệu trên `gh-pages` (`site-data.txt`, `scripts/site-paths.sh`) nên publish lỗi được thử lại; frontend ghi trạng thái tải từng file (`LS`), lỗi hiện "could not be loaded" + Retry thay vì danh sách rỗng, header "Offline copy" khi service worker trả bản lưu (`x-dg-cache`); SW chỉ lưu JSON hợp lệ, HTTP lỗi thì trả bản lưu; Search không phân biệt dấu/gạch nối, query ≥3 từ không có kết quả thì hiện bài thiếu 1 từ; chỉ mục có `cf` (độ tin cậy nhãn 0–100) và `rv` (cần kiểm tra); `tests/test-pipeline.sh` chạy trong job deploy.
- **Gọn hoá (1/12/2026):** bỏ các đoạn giải thích dài trên trang (footer, Methodology, ghi chú Watchlist/Reader/Podcasts); trang Sources chỉ còn bảng nguồn. Festivals & Awards chia Feature film / Television / Independent (`G.festTier` = `film`/`tv`/`indie`, theo `media: "TV"` và `indie: true` trong `config/festivals.json`: Sundance, SXSW, Tribeca, Telluride, Rotterdam, Locarno, Spirit, Gotham, BIFA), không còn tag hạng; trang từng liên hoan hiện mọi hạng mục như Best Film (poster, thể loại, đạo diễn, DoP, người được đề cử): `festivals.mjs` gắn `wp` cho đề cử của mọi hạng mục và ghi `filmInfo` (`{<bài Wikipedia>: {dop, dir, g, img}}`) ở gốc `festivals.json`; tối đa 1.500 lượt tra infobox mỗi lần.
- **Đợt 4 pha (1/12/2026):** `dop-stats.json` cho Watchlist; 16 chủ đề kỹ thuật chuyển sang `scripts/lib/classify.mjs` (từ "chắc" + từ "yếu" chỉ tính khi có ngữ cảnh quay phim); ngày không múi giờ đọc là UTC, tin không ngày lấy ngày trong URL (`pd: "url"`) hoặc đánh dấu `nd`; tách ES module; Sources thêm Region / Language, Notes / Limitations; reader có badge Full article / Summary · Original source và giới hạn cứng 16 s; `tests/check-js.mjs` + smoke test mở rộng chặn deploy và chặn publish ở các lượt gom tin.
- **Đợt nâng cấp nghiên cứu (30/11/2026):** `scripts/lib/taxonomy.mjs` (mức liên quan `rl`, 16 chủ đề kỹ thuật `rt`, hạng nguồn `tr`, đều tự động) đưa vào chỉ mục search cùng đoạn trích, ngôn ngữ, ngày đăng; Search có bộ lọc/sắp xếp/phân trang và báo độ phủ; Archive theo năm/tháng, ngày thiếu; trang Sources & Methodology công khai; `scripts/test-data.mjs` (chặn lưu/deploy khi lỗi) và `tests/smoke.cjs` (Playwright, chặn deploy). Chi tiết: `docs/ARCHITECTURE.md`.

## Cấu trúc

- `index.html` (khung HTML) + `css/app.css` + 11 ES module trong `js/` (`state`, `router`, `feed`, `watchlist`, `archive`, `search`, `festivals`, `reader`, `media`, `sources`, `main`; không build, `<script type="module" src="js/main.js">`), đọc dữ liệu từ `data/`. Module chỉ export một danh sách `export { … };` và import dạng `import { … } from "./x.js";` (`tests/check-js.mjs` kiểm tra). Biến bị nhiều module gán lại nằm trong object `G` ở `state.js` (module không gán được biến của module khác). Thêm module mới thì thêm vào danh sách trong `sw.js`. Thanh chính 7 trang (biến `NAV`): Latest (trang chủ), Watchlist, Tech, Festivals & Awards, Reels, Podcasts | Film News; Search và Saved ở góc phải; 6 nút lọc đầu Latest (`PILLS`: `#latest-<loại>`, gồm Industry News); footer: credits + link repo, Archive, Editor's Picks (`#archive-picks`), Sources, RSS (owner thêm Gather Log); Search và Saved chỉ ở header. Bộ lọc Latest có thêm Industry News (`#latest-industry`). Hash cũ (`#section-…`, `#awards`, `#video`, `#podcast`, `#industry`) được `parseHash` chuyển về trang tương ứng. Bấm tiêu đề mở trang đọc `#read-<id>`: video YouTube/Vimeo, trình nghe podcast (`au`), toàn văn bài lấy lúc mở (API WordPress của báo, nếu không thì Jina Reader + `vendor/readability-0.5.0.js`), lọc qua danh sách thẻ an toàn rồi DOMPurify (`vendor/purify-3.1.6.min.js`), mỗi request tối đa 8 giây, lỗi thì hiện thẻ thay thế (`showFail`), bài đã đọc cache trong IndexedDB (`dopGazette`/`reader`, LRU 80 bài), dịch sang tiếng Anh bằng Google Dịch. Tin cũ ngoài 400 tin mới nhất: `huntStory` đọc `data/feed/id-map/<ký tự thứ 2 của id>.json` (khớp `shardOf` trong `scripts/build-indexes.mjs`) rồi file ngày. Tài liệu OpenGraph cho Cloudflare: `docs/cloudflare-og-migration.md`. Tab Tech (`#tech`, theo nhãn `tg`), Reels (`#reels`, video YouTube/Vimeo, `sh` = Shorts), Podcasts (`#podcasts`, player chung ở cuối trang, nhớ vị trí nghe trong localStorage). `sw.js`, `manifest.webmanifest`, `icons/`: bản cài như ứng dụng (PWA).
- `scripts/gather.mjs`: script gom tin tự động, chạy trên GitHub Actions (`.github/workflows/update.yml`): 2 lượt/giờ, mỗi lượt `scripts/gather-run.sh` gom một lần, chạy `festivals.mjs --if-stale` và `build-indexes.mjs` (chỉ mục `data/feed/id-map/<hex>.json`, `data/feed/search/YYYY-MM.json`), kiểm tra an toàn (JSON hợp lệ, `data/feed/days` không giảm), lưu dữ liệu thành **một commit duy nhất trên nhánh orphan `data`** (force-with-lease) và chỉ chạy `scripts/publish.sh` khi nội dung đọc được đổi; workflow một hàng đợi `gazette`, không huỷ lượt đang chạy. Cấu hình nguồn, truy vấn, kênh ở `config/gather.json`. Script lấy ảnh đại diện từ nguồn (RSS, og:image, YouTube, Apple Podcasts; trường `i`), file âm thanh podcast (`au`), đổi link Google News sang link gốc (bỏ `gn`; `gnf` đếm lần thất bại, tối đa 2), dịch tiêu đề và đoạn trích (`te`, `xe`, `tr`), gắn nhãn kỹ thuật (`tg`: gear, cam, lens, light, color, film, grip, vp; từ điển ở `scripts/lib/classify.mjs`), giữ riêng tin điện ảnh nói chung (không về quay phim) từ các nguồn điện ảnh đã cấu hình vào `data/film/latest.json` (khối Film news trên trang), đánh dấu YouTube Shorts (`sh`), bỏ tin rao giảm giá và bài quảng cáo, và tự tìm RSS trên trang chủ các nguồn nhưng chỉ đưa vào `state.auto.pending` (chờ duyệt qua `approvedFeeds`; `autoBlock` chặn trang tổng hợp) trong `data/feed/state.json`.
- `scripts/festivals.mjs`: danh sách phim tranh giải ở các liên hoan lớn (đạo diễn, DoP, giải, thể loại `g`, poster `img`) từ Wikipedia/Wikidata, và danh sách kỳ sắp tới (`upcoming`: ngày chính thức hoặc ước tính "expected", hạng `tier`: A = A-list FIAPF, major = có ảnh hưởng, awards = lễ trao giải; ngày và nguồn đã kiểm ở `dates`/`datesSrc`, kỳ hoãn ở `notes` trong `config/festivals.json`; giải có trang Wikipedia từng lễ nằm trong `festivals` với `grid` (mọi hạng mục và đề cử vào `cats`, `allCine` cho ASC, `{prev}` cho trang đặt tên theo năm phim), `media: "TV"` cho truyền hình; mục `ceremonies` chỉ theo dõi lịch (BSC, CSC, ACS, Monte-Carlo), ngày kèm nguồn, `tba` khi chưa có ngày), chạy 6 giờ/lần trong workflow gom tin, ghi `data/festivals.json` và `data/festivals-cache.json`. Cấu hình ở `config/festivals.json`; bộ đọc wikitext ở `scripts/lib/wikitext.mjs`.
- `scripts/watchlist-issue.mjs` + `.github/workflows/watchlist.yml` + `.github/ISSUE_TEMPLATE/`: thêm/bỏ tên watchlist từ issue "Add DoP: …" / "Remove DoP: …" do chủ repo mở (trang Watchlist mở sẵn issue này).
- `scripts/bulletin.mjs`: công cụ cho lần chạy bản tin của Claude (`plan`, `apply`, `check`).
- `scripts/clean-feed.mjs`: dọn lại `data/feed/` sau khi sửa bộ lọc. `scripts/test-gather.mjs`: thử script gom tin không cần mạng.
- Workflow đưa trang lên nhánh `gh-pages` sau mỗi lần gom tin có tin mới và sau mỗi lần đẩy lên `main`.

## Ai ghi file nào

- **Dữ liệu gom tự động không nằm trên `main`:** `data/feed/**`, `data/film/**`, `data/festivals.json`, `data/festivals-cache.json` ở nhánh orphan `data` (bị `.gitignore` trên `main`). Muốn đọc hay chạy thử script dưới máy: `bash scripts/pull-data.sh`. Không commit các đường dẫn này lên `main`.

- `data/feed/**`, `data/film/**`: chỉ script gom tin ghi. Không sửa tay. Tin ở đây **chưa xác minh**.
- `data/festivals.json`, `data/festivals-cache.json`: chỉ `scripts/festivals.mjs` ghi, sau khi qua `scripts/lib/validate-festivals.mjs`.
- `data/watchlist.json`: workflow watchlist (từ issue) hoặc `bulletin.mjs apply`.
- `data/articles.json` (phần A), `data/projects.json` (phần B), `data/runs.json`, `data/watch.json`, `data/sources.json`, `data/meta.json`, `data/status.json`: chỉ ghi qua `node scripts/bulletin.mjs apply`. Nội dung viết tiếng Anh.
- Hai bên không ghi chung file nên `git pull --rebase` không xung đột.

## Lần chạy bản tin

1. `node scripts/bulletin.mjs plan` in ra: runId gợi ý, ngân sách, người trong watchlist và nguồn đến lượt rà, các lễ Oscar cần đối chiếu, tên miền mới mà script gom tin hay gặp, và **danh sách ứng viên** từ điểm tin 36 giờ qua (chưa có trong bài, xếp theo độ ưu tiên; Team Deakins đứng đầu). Dùng ứng viên để tiết kiệm lượt tìm, nhưng vẫn phải mở trang nguồn để xác minh.
2. Nghiên cứu và xác minh theo yêu cầu của lần chạy.
3. Viết kết quả vào một file JSON ngoài repo (vd `/tmp/gz/run.json`) theo mẫu dưới đây, rồi `node scripts/bulletin.mjs apply /tmp/gz/run.json`. Script kiểm tra trường bắt buộc, chống trùng theo URL, tự gán id, addedAt, runId, lịch sử trạng thái dự án, cập nhật con trỏ và `status.json` (trang dùng file này để biết có bài mới).
4. `node scripts/bulletin.mjs check`, rồi commit và đẩy:
   ```
   git add data && git commit -m "Bản tin <runId>: A <n>, B <m>"
   git pull --rebase origin main && git push origin HEAD:main
   ```
   Bị từ chối thì pull --rebase rồi đẩy lại (tối đa 3 lần).

## Mẫu file cho `apply`

```json
{
  "run": { "id": "r20261130T2347Z", "kind": "scheduled", "note": "Thêm 2 tài liệu, 1 cập nhật dự án: Ari Wegner, Robbie Ryan",
           "scope": { "names": ["..."], "sources": ["..."], "discovery": ["truy vấn tìm nguồn mới"], "academy": ["2026", "2025"] } },
  "articles": [ {
    "dop": "Roger Deakins, ASC, BSC", "dops": ["Roger Deakins"], "voice": "", "country": "", "award": "", "work": "1917 (Sam Mendes)",
    "title": "Original title", "dek": "One sentence", "points": ["2–5 specific points"], "gear": "", "topics": ["Lighting"],
    "format": "Interview", "kind": "Direct", "status": "new", "statusNote": "",
    "source": "Source name", "date": "28 Oct 2026", "dateISO": "YYYY-MM-DD", "duration": "", "url": "https://...", "lang": "English",
    "verify": "What was checked"
  } ],
  "projects": [ {
    "title": "", "kind": "Feature film", "dop": "", "dops": [""], "director": "", "studio": "", "country": "", "genre": "",
    "status": "Shooting", "statusNote": "", "confirmed": "Official", "milestone": "", "releaseDate": "", "newsDate": "", "source": "", "url": "https://..."
  } ],
  "watch": { "<id trong watchlist>": { "name": "", "group": "watchlist", "academy": "", "lastFound": "một câu" } },
  "sources": { "add": [ { "name": "", "url": "https://...", "domain": "", "type": "", "region": "", "lang": "", "note": "vì sao đáng theo dõi" } ],
               "checked": ["id nguồn đã rà"] },
  "cursors": { "watchlist": 20, "sources": 10 },
  "academy": { "nextYear": 2023 }
}
```

- `format`: Interview, Masterclass, Podcast, BTS, Lecture, Panel, Oral history, Commentary, Production notes, Video, Analysis.
- `status` của dự án: Announced, Pre-production, Shooting scheduled, Shooting, Wrapped, Post-production, Releasing soon, In release.
- Loại tin gom tự động (`k` trong `data/feed`): Interview, Podcast, Video, Masterclass, BTS, Project, Awards, Analysis, News.
- Trang chỉ giữ tin về quay phim (từ 30/11/2026, đã bỏ mục Photography & art): nguồn `"core": true` giữ mọi tin, nguồn `craft` cần từ ngữ về hình ảnh, nguồn `tech` cần thiết bị/kỹ thuật quay phim, còn lại cần thuật ngữ quay phim, tên DoP trong watchlist hoặc thiết bị quay phim (`scripts/lib/classify.mjs`). Mỗi tin ghi phiên bản luật `cv`; đổi luật thì tăng `RULES` trong `classify.mjs`, `scripts/clean-feed.mjs` chỉ xét lại tin có `cv` cũ. Bài ở phần A và dự án ở phần B cũng chỉ về quay phim. Tin điện ảnh nói chung chỉ nằm ở `data/film` (khối Film news), không trộn vào danh sách tin quay phim.
- Không lấy tin từ `blockDomains` trong `config/gather.json` (vnexpress.net, dantri.com.vn), kể cả khi tìm hay viết bài.
- `status` của bài: `new` (đăng trong 12 tháng), `archive` (cũ hơn), `revisit` (giới thiệu lại, giải thích ở `statusNote`).
- Người Academy chưa có trong watchlist: thêm vào `watch` với id là slug của tên và `"group": "academy"`.
- Con trỏ mới = (con trỏ cũ + số mục đã rà) chia lấy dư cho độ dài danh sách; `plan` in sẵn giá trị này.

## Quy tắc nội dung

- Mở trang nguồn và kiểm tra nội dung từ chính trang. Không suy diễn từ snippet, tiêu đề hay mô tả ngắn. Không bịa giải thưởng, trích dẫn, nội dung hoặc URL.
- Tin trong `data/feed` chỉ là manh mối: link Google News (`gn: 1`) phải tìm ra link gốc trước khi đưa vào bài.
- Không liên hệ, đăng ký, mua hay làm hành động bên ngoài nào.
- Repo công khai: không lưu toàn văn bài báo vào repo; trang đọc chỉ tải bài về trình duyệt của người đọc khi mở.
