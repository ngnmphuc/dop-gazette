# Kiến trúc và vận hành The DoP Gazette

## Tổng quan

Trang tĩnh trên GitHub Pages (nhánh `gh-pages`), không có máy chủ riêng, không dịch vụ trả phí. Mọi việc gom tin chạy trên GitHub Actions.

| Nhánh | Nội dung |
|---|---|
| `main` | Code (`index.html`, `css/app.css`, `js/*.js`, `sw.js`, `scripts/`, `tests/`), cấu hình (`config/`), dữ liệu sửa tay (`data/watchlist.json`, `data/articles.json` = Editor's Picks…) |
| `data` | Dữ liệu gom tự động: `data/feed/**`, `data/film/**`, `data/festivals.json`, `data/festivals-cache.json`. Orphan, luôn 1 commit |
| `gh-pages` | Trang đã dựng: `main` + dữ liệu từ `data` |

## Mã nguồn trang

Không bundler, không dependency khi chạy: `index.html` (khung HTML, view nào cũng có `hidden` + `inert` sẵn; một script inline nhỏ giữ các view vô hình tới khi định tuyến xong, tối đa 4 giây) → `css/app.css` → `js/main.js` (ES module) import 10 module còn lại:

| Module | Việc |
|---|---|
| `state.js` | Hằng số, trạng thái `D` (dữ liệu), `ui`, `G` (biến nhiều module gán lại), hàm tiện ích, Saved, toast, tải dữ liệu và poll |
| `router.js` | Khung trang, thanh điều hướng, định tuyến hash, ẩn/`inert` view, một `<h1>` |
| `feed.js` | Thẻ tin, trang chủ, Latest và bộ lọc, Tech, Film News |
| `watchlist.js` | Bảng Watchlist, trang từng DoP (`dop-stats.json`) |
| `archive.js` | Archive theo năm/tháng/ngày, Editor's Picks (Archived) |
| `search.js` | Search: tải chỉ mục tháng (mới trước, 2 request cùng lúc), bộ lọc, sắp xếp, phân trang, độ phủ, Retry |
| `festivals.js` | Festivals & Awards |
| `reader.js` | Trang đọc: WordPress API / Jina Reader chạy đua, giới hạn cứng 16 s, lọc 2 lớp + DOMPurify (cả lúc hiển thị), cache IndexedDB, thẻ dự phòng |
| `media.js` | Reels (một iframe), Podcasts và player |
| `sources.js` | Sources, Gather log, Saved (backup) |
| `main.js` | Gắn sự kiện, cài app, định tuyến lần đầu, tải dữ liệu |

`scripts/publish.sh` gắn `?v=<commit>` vào `css/app.css`, `js/main.js` và mọi `import` khi deploy; `sw.js` lấy `js/`, `css/` từ mạng trước (bản cache khi offline), nên một trang không bao giờ chạy module của hai lần deploy khác nhau.

## Trạng thái từng công đoạn (gather-run.sh)

Mỗi lượt ghi bảng **ok / partial / failed / skipped** cho từng công đoạn vào Summary của job:

| Công đoạn | Bắt buộc? | Khi lỗi |
|---|---|---|
| Lấy nhánh `data` | Có | Nhánh có mà không fetch được (3 lần) → **failed**, dừng, không ghi gì (tránh ghi đè Archive). Chưa có nhánh → tạo mới |
| Gom tin (`gather.mjs`) | Có | Script lỗi → **failed**, không lưu. ≥ 50 % request lỗi → **partial** |
| Festivals | Không | Lỗi → **partial**, giữ nguyên `festivals.json` cũ |
| Chỉ mục, kiểm tra JSON, Archive không giảm, `test-data.mjs` | Có | **failed**, không lưu |
| Lưu nhánh `data` | Có | Push bị từ chối (nhánh vừa đổi) → **failed** |
| Publish | Có khi cần | So dấu vân tay dữ liệu (`site-data.txt` trên `gh-pages`, `scripts/site-paths.sh`) với dữ liệu hiện tại: khác thì check JS + smoke test rồi publish; lỗi → **failed** (dữ liệu đã lưu, lượt sau thử lại) |

Job báo đỏ khi có công đoạn **failed**; **partial** vẫn xanh nhưng có cảnh báo. Lưu ý GitHub thường chạy lịch trễ hoặc bỏ lượt khi tải cao, và trong cùng hàng đợi `gazette` chỉ giữ một lượt chờ: lượt chờ cũ bị thay bằng lượt mới (lượt đang chạy không bao giờ bị huỷ).

## Kết quả trao giải live

`scripts/live.mjs` chạy trong mọi lượt gom tin. Một lễ vào khung live từ 12 giờ trước ngày đầu tới 36 giờ sau ngày cuối (chỉ ngày đã xác nhận, không dùng ngày ước tính). Trong khung đó:

1. Đọc trang kết quả chính thức (`pages` trong `config/live.json`, trang chủ của lễ và các link kết quả trên đó; trang chặn máy chủ GitHub hoặc dựng bằng JavaScript thì đọc qua Jina Reader) và bài "winners list" của báo ngành tìm qua Bing News.
2. `scripts/lib/live-match.mjs` khớp với đề cử đã biết: ghi người thắng chỉ khi đúng một đề cử được đánh dấu thắng ("winner", ★…) hoặc là đề cử duy nhất dưới tên hạng mục; trang chỉ liệt kê đề cử thì không ra gì.
3. Nguồn: trang chính thức là đủ; báo cần 2 tờ cùng kết quả, hoặc 1 bài winners list của báo ngành lớn có đánh dấu rõ. Nguồn mâu thuẫn thì bỏ hạng mục đó.
4. Ghi `data/live.json`; khi có lễ đang live, `keepalive.yml` chạy lượt `mode=live` mỗi 5 phút (không gom tin, smoke test rút gọn), trang tự tải lại mỗi phút. Độ trễ thực tế khoảng 5–10 phút sau khi nguồn công bố.

`node scripts/live.mjs --eval` (cần mạng, chạy trên GitHub) chạy lại trên kỳ gần nhất đã có kết quả của từng lễ và so với kết quả đã biết; kết quả ghi ở `config/live.json` → `verified`.

## Pipeline gom tin (`.github/workflows/update.yml`, job `gather`)

Lịch: phút 00 và 30 mỗi giờ; GitHub thường bỏ hoặc trễ lượt theo lịch, nên `keepalive.yml` chạy một job canh khoảng 5,5 giờ: tới mỗi mốc :00/:30 (5 phút khi có lễ đang live) mà chưa có lượt nào thì tự kích hoạt. Nó được khởi động lại sau mỗi lượt theo lịch hoặc deploy, và có lịch riêng mỗi 3 giờ để tự hồi phục (GitHub có thể trễ hoặc bỏ lượt). Một hàng đợi `gazette`, không huỷ lượt đang chạy. Mỗi lượt (`scripts/gather-run.sh`):

1. Lấy dữ liệu mới nhất từ nhánh `data`.
2. `scripts/gather.mjs`: đọc RSS, podcast, YouTube, Google News/Bing News (16 ngôn ngữ, xoay vòng chủ đề và tên trong watchlist; Team Deakins mọi lượt), đổi link Google News sang link gốc, dịch tiêu đề/đoạn trích, gắn loại tin (`k`) và nhãn thiết bị (`tg`), lọc chỉ giữ tin quay phim (`scripts/lib/classify.mjs`), tin điện ảnh chung vào `data/film/`. Chống trùng theo URL chuẩn hoá và mã tin `f` + 10 chữ số hex (băm URL). Mỗi tin giữ ngày đăng `p` và ngày gom `at`; tin đăng lâu trước khi gom được đánh dấu `old`. Sức khoẻ từng nguồn (lần thử, lần thành công, số lần lỗi liên tiếp, lỗi cuối) ở `data/feed/state.json`; nguồn lỗi nhiều lần tạm nghỉ.
3. `scripts/festivals.mjs --if-stale` (6 giờ/lần): line-up, đề cử, giải từ Wikipedia/Wikidata, qua `scripts/lib/validate-festivals.mjs` (giữ bản cũ nếu dữ liệu mới hỏng/sụt).
4. `scripts/build-indexes.mjs`: chỉ mục `id-map` và `search` (dưới).
5. `scripts/test-data.mjs`: kiểm tra dữ liệu (JSON hợp lệ, mã tin, ngày, trùng mã, `id-map` khớp `days/` hai chiều, `search/index.json` không liệt kê tháng không tồn tại và số tin khớp từng tháng, schema `search/*.json`, `dop-stats.json`, `festivals.json`). **Lỗi nghiêm trọng thì dừng, không lưu, không publish.**
6. Lưu nhánh `data` (1 commit, `--force-with-lease`; dừng nếu số file `data/feed/days` giảm).
7. Chỉ publish khi nội dung đọc được đổi (ngày, latest, chỉ mục, `dop-stats.json`, film, festivals), và chỉ sau khi `tests/check-js.mjs` và smoke test trên trang vừa dựng đều qua; lỗi thì dữ liệu vẫn được lưu nhưng trang không đổi.

## Deploy khi đẩy lên `main` (job `deploy`)

Lấy dữ liệu nhánh `data` → dựng lại chỉ mục (`scripts/build-indexes.mjs`) → `scripts/test-data.mjs` → `tests/check-js.mjs` (cú pháp từng module, mọi tên import đều được export, module nào cũng nối tới `main.js`, danh sách cache của `sw.js` khớp `js/`) → dựng trang (`BUILD_ONLY=1 scripts/publish.sh`) → `tests/smoke.cjs` (Playwright: các trang chính, 1 `<h1>`, bộ lọc, Archive, Search, mở tin theo mã, Festivals, không cuộn ngang trên điện thoại, không lỗi JavaScript) → publish `gh-pages` → kiểm tra GitHub Pages phục vụ đúng phiên bản (`version.txt`). Bước nào lỗi thì job dừng và báo đỏ.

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
- `data/feed/search/YYYY-MM.json`: tiêu đề gốc và tiếng Anh, đoạn trích (≤ 240 ký tự), nguồn, DoP, loại, ngôn ngữ, ngày đăng/ngày gom, `tg`, `rt`, `rl`, `tr`. `search/index.json`: danh sách tháng, tổng số, ngày đầu/cuối, các ngày thiếu.
- Trang Search tải index + 3 tháng mới nhất khi mở, tháng cũ hơn 2 file một lượt; tháng nào lỗi được ghi rõ ("results are incomplete") kèm Retry. Lọc theo loại, mức liên quan, chủ đề, ngôn ngữ, nguồn, thời gian; sắp theo độ khớp, ngày đăng, ngày gom; hiện 50 kết quả/lần.
- Archive: theo năm/tháng/ngày, ngày sớm nhất, các ngày không có bản ghi, số tin thật của mỗi ngày.

## Sao lưu và khôi phục

- **Tự động:** `.github/workflows/backup.yml` mỗi Chủ nhật 03:41 UTC nén nhánh `data` thành `data-YYYY-MM-DD.tar.gz` trong Release `data-backup-YYYY-MM-DD`, giữ 4 bản mới nhất. Khôi phục: tải file, giải nén vào một checkout, làm theo bước dưới.
- Nhánh `data` chỉ giữ 1 commit, nên có thể **sao lưu tay** bằng cách tải về: `bash scripts/pull-data.sh` rồi nén thư mục `data/`. Bản trên `gh-pages` cũng chứa đủ dữ liệu (`git archive origin/gh-pages data`).
- Khôi phục: chép `data/feed`, `data/film`, `data/festivals*.json` vào một checkout, chạy `node scripts/build-indexes.mjs` và `node scripts/test-data.mjs`, rồi tạo commit orphan và đẩy lên `data` (xem các bước trong `scripts/gather-run.sh`).
- Người đọc: trang Saved có Export/Import backup (tin đã lưu, DoP đang follow, vị trí nghe podcast); thanh nhắc khi có ≥10 mục mà chưa export.

## Xử lý sự cố

| Hiện tượng | Xem ở đâu / làm gì |
|---|---|
| Issue "[Alert] Pipeline failure" | ≥2 lượt liền lỗi; mở link lượt chạy trong issue, đọc bảng công đoạn trong Summary. Issue tự đóng khi lượt sau xanh |
| Không có tin mới | Tab Actions → "Gather news and update site": lượt cuối có lỗi đỏ? Lỗi "Data tests failed" → đọc dòng `::error::` |
| Deploy đỏ ở smoke test | Log bước "Browser smoke test": dòng `FAIL` cho biết trang/chức năng hỏng |
| "GitHub Pages still serves another version" | Settings → Pages: Deploy from a branch → `gh-pages` → `/ (root)`; hoặc Pages đang chậm, chạy lại job |
| Festivals mất line-up | `data/festivals.json` → `warnings`; Gather log trên trang (chế độ `?admin=1`) |
| Một nguồn không có tin | Trang Sources: cột Status, Last worked, lỗi cuối |
| Deploy đỏ ở "JavaScript checks" | Dòng `::error::` chỉ ra file và tên import/export bị lệch |
| Trang báo "could not be loaded" ở một khu vực | File đó lỗi khi tải; bấm Retry. Header ghi "Offline copy" khi đang dùng bản service worker lưu |
| Chạy thử dưới máy | `bash scripts/pull-data.sh`, `node scripts/build-indexes.mjs`, `node scripts/test-data.mjs`, `node tests/check-js.mjs`, `BUILD_ONLY=1 RUNNER_TEMP=/tmp bash scripts/publish.sh`, `node tests/smoke.cjs /tmp/gazette-site` (cần `npm i --no-save playwright` và `npx playwright install chromium`) |
