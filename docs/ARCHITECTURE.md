# Kiến trúc và vận hành The DoP Gazette

## Tổng quan

Trang tĩnh trên GitHub Pages (nhánh `gh-pages`), không có máy chủ riêng, không dịch vụ trả phí. Mọi việc gom tin chạy trên GitHub Actions.

| Nhánh | Nội dung |
|---|---|
| `main` | Code (`index.html`, `sw.js`, `scripts/`, `tests/`), cấu hình (`config/`), dữ liệu sửa tay (`data/watchlist.json`, `data/articles.json` = Editor's Picks…) |
| `data` | Dữ liệu gom tự động: `data/feed/**`, `data/film/**`, `data/festivals.json`, `data/festivals-cache.json`. Orphan, luôn 1 commit |
| `gh-pages` | Trang đã dựng: `main` + dữ liệu từ `data` |

## Pipeline gom tin (`.github/workflows/update.yml`, job `gather`)

Lịch: phút 7 và 37 mỗi giờ (GitHub có thể trễ hoặc bỏ lượt). Một hàng đợi `gazette`, không huỷ lượt đang chạy. Mỗi lượt (`scripts/gather-run.sh`):

1. Lấy dữ liệu mới nhất từ nhánh `data`.
2. `scripts/gather.mjs`: đọc RSS, podcast, YouTube, Google News/Bing News (16 ngôn ngữ, xoay vòng chủ đề và tên trong watchlist; Team Deakins mọi lượt), đổi link Google News sang link gốc, dịch tiêu đề/đoạn trích, gắn loại tin (`k`) và nhãn thiết bị (`tg`), lọc chỉ giữ tin quay phim (`scripts/lib/classify.mjs`), tin điện ảnh chung vào `data/film/`. Chống trùng theo URL chuẩn hoá và mã tin `f` + 10 chữ số hex (băm URL). Mỗi tin giữ ngày đăng `p` và ngày gom `at`; tin đăng lâu trước khi gom được đánh dấu `old`. Sức khoẻ từng nguồn (lần thử, lần thành công, số lần lỗi liên tiếp, lỗi cuối) ở `data/feed/state.json`; nguồn lỗi nhiều lần tạm nghỉ.
3. `scripts/festivals.mjs --if-stale` (6 giờ/lần): line-up, đề cử, giải từ Wikipedia/Wikidata, qua `scripts/lib/validate-festivals.mjs` (giữ bản cũ nếu dữ liệu mới hỏng/sụt).
4. `scripts/build-indexes.mjs`: chỉ mục `id-map` và `search` (dưới).
5. `scripts/test-data.mjs`: kiểm tra dữ liệu. **Lỗi nghiêm trọng thì dừng, không lưu, không publish.**
6. Lưu nhánh `data` (1 commit, `--force-with-lease`; dừng nếu số file `data/feed/days` giảm).
7. Chỉ chạy `scripts/publish.sh` khi nội dung đọc được đổi (ngày, latest, chỉ mục, film, festivals).

## Deploy khi đẩy lên `main` (job `deploy`)

Lấy dữ liệu nhánh `data` → `scripts/test-data.mjs` → dựng trang (`BUILD_ONLY=1 scripts/publish.sh`) → `tests/smoke.cjs` (Playwright: các trang chính, 1 `<h1>`, bộ lọc, Archive, Search, mở tin theo mã, Festivals, không cuộn ngang trên điện thoại, không lỗi JavaScript) → publish `gh-pages` → kiểm tra GitHub Pages phục vụ đúng phiên bản (`version.txt`). Bước nào lỗi thì job dừng và báo đỏ.

## Phân loại (`scripts/lib/taxonomy.mjs`, tất cả tự động, ghi "auto" trên trang)

- **Loại tin** (`k`): Interview, Podcast, Video, BTS, Masterclass, Analysis, Project, Awards, News (Industry News).
- **Mức liên quan** (`rl`): `core` Core Cinematography, `craft` Craft-related, `industry` Film Industry, `gear` Gear & Commercial.
- **Chủ đề kỹ thuật** (`rt`, 16 thẻ): Camera, Lens, Film Stock, Digital Format, Lighting, Exposure, Composition, Framing, Blocking, Camera Movement, Color, Filtration, Grip, Production Design, Post-production, Workflow (từ khoá nguyên từ trong tiêu đề + đoạn trích).
- **Hạng nguồn** (`tr`): 1 tổ chức/ấn phẩm quay phim chuyên nghiệp, nguồn trực tiếp; 2 chuyên ngành; 3 báo điện ảnh chung và kết quả tìm kiếm; 4 thương mại/hãng.
- Một tin có thể mang cùng lúc loại, nhiều thẻ kỹ thuật, nhiều nhãn thiết bị và nhiều DoP.

## Search và Archive

- `data/feed/days/YYYY-MM-DD.json`: bản ghi theo ngày gom (nguồn gốc của mọi thứ, chỉ tăng).
- `data/feed/id-map/<x>.json` (16 file): mã tin → ngày, theo chữ số hex thứ 2 của mã. Mở `#read-<id>` cũ bằng 2 request.
- `data/feed/search/YYYY-MM.json`: tiêu đề gốc và tiếng Anh, đoạn trích (≤ 240 ký tự), nguồn, DoP, loại, ngôn ngữ, ngày đăng/ngày gom, `tg`, `rt`, `rl`, `tr`. `search/index.json`: danh sách tháng, tổng số, ngày đầu/cuối, các ngày thiếu.
- Trang Search tải index + 3 tháng mới nhất khi mở, tháng cũ hơn 2 file một lượt; tháng nào lỗi được ghi rõ ("results are incomplete") kèm Retry. Lọc theo loại, mức liên quan, chủ đề, ngôn ngữ, nguồn, thời gian; sắp theo độ khớp, ngày đăng, ngày gom; hiện 50 kết quả/lần.
- Archive: theo năm/tháng/ngày, ngày sớm nhất, các ngày không có bản ghi, số tin thật của mỗi ngày.

## Sao lưu và khôi phục

- Nhánh `data` chỉ giữ 1 commit, nên **sao lưu dữ liệu** bằng cách tải về định kỳ: `bash scripts/pull-data.sh` rồi nén thư mục `data/`. Bản trên `gh-pages` cũng chứa đủ dữ liệu (`git archive origin/gh-pages data`).
- Khôi phục: chép `data/feed`, `data/film`, `data/festivals*.json` vào một checkout, chạy `node scripts/build-indexes.mjs` và `node scripts/test-data.mjs`, rồi tạo commit orphan và đẩy lên `data` (xem các bước trong `scripts/gather-run.sh`).
- Người đọc: trang Saved có Export/Import backup (tin đã lưu + vị trí nghe podcast).

## Xử lý sự cố

| Hiện tượng | Xem ở đâu / làm gì |
|---|---|
| Không có tin mới | Tab Actions → "Gather news and update site": lượt cuối có lỗi đỏ? Lỗi "Data tests failed" → đọc dòng `::error::` |
| Deploy đỏ ở smoke test | Log bước "Browser smoke test": dòng `FAIL` cho biết trang/chức năng hỏng |
| "GitHub Pages still serves another version" | Settings → Pages: Deploy from a branch → `gh-pages` → `/ (root)`; hoặc Pages đang chậm, chạy lại job |
| Festivals mất line-up | `data/festivals.json` → `warnings`; Gather log trên trang (chế độ `?admin=1`) |
| Một nguồn không có tin | Trang Sources & Methodology: cột Status, Last worked, lỗi cuối |
| Chạy thử dưới máy | `bash scripts/pull-data.sh`, `node scripts/test-data.mjs`, `BUILD_ONLY=1 RUNNER_TEMP=/tmp bash scripts/publish.sh`, `node tests/smoke.cjs /tmp/gazette-site` (cần `npm i playwright`) |
