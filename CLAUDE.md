# The DoP Gazette: hướng dẫn cho Claude

Trang báo điện tử tổng hợp tài liệu học nghề cinematography (phỏng vấn, masterclass, podcast, BTS…) và dự án phim của các đạo diễn hình ảnh. Trang tĩnh trên GitHub Pages: https://ngnmphuc.github.io/dop-gazette/

Mọi chữ hiển thị viết tiếng Việt, ngắn gọn, thực tế; giữ nguyên tên riêng và tiêu đề gốc.

**Chế độ hiện tại (từ 30/11/2026): chỉ gom tin tự động, không dùng Claude.** Scheduled task bản tin của Claude đã tắt; trang lấy tin gom tự động làm nội dung chính, 9 bài đã xác minh nằm ở mục Tuyển chọn. Phần "Lần chạy bản tin" bên dưới chỉ dùng khi người dùng bật lại.

## Cấu trúc

- `index.html`: toàn bộ trang (HTML, CSS, JS trong một file), đọc dữ liệu từ `data/`. `sw.js`, `manifest.webmanifest`, `icons/`: bản cài như ứng dụng (PWA).
- `scripts/gather.mjs`: script gom tin tự động, chạy trên GitHub Actions 15 phút/lần (`.github/workflows/update.yml`). Cấu hình nguồn, truy vấn, kênh ở `config/gather.json`. Script lấy ảnh đại diện từ nguồn (RSS, og:image, YouTube, Apple Podcasts; trường `i`) và tự tìm RSS trên trang chủ các nguồn (`state.auto` trong `data/feed/state.json`).
- `scripts/bulletin.mjs`: công cụ cho lần chạy bản tin của Claude (`plan`, `apply`, `check`).
- `scripts/clean-feed.mjs`: dọn lại `data/feed/` sau khi sửa bộ lọc. `scripts/test-gather.mjs`: thử script gom tin không cần mạng.
- Workflow đưa trang lên nhánh `gh-pages` sau mỗi lần gom tin có tin mới và sau mỗi lần đẩy lên `main`.

## Ai ghi file nào

- `data/feed/**`: chỉ script gom tin ghi. Không sửa tay. Tin ở đây **chưa xác minh**.
- `data/articles.json` (phần A), `data/projects.json` (phần B), `data/runs.json`, `data/watch.json`, `data/watchlist.json` (con trỏ), `data/sources.json`, `data/meta.json`, `data/status.json`: chỉ ghi qua `node scripts/bulletin.mjs apply`.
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
    "title": "Tiêu đề gốc", "dek": "Một câu", "points": ["2–5 ý cụ thể"], "gear": "", "topics": ["Ánh sáng"],
    "format": "Phỏng vấn", "kind": "Trực tiếp", "status": "new", "statusNote": "",
    "source": "Tên nguồn", "date": "dd/mm/yyyy", "dateISO": "YYYY-MM-DD", "duration": "", "url": "https://...", "lang": "Anh",
    "verify": "Đã kiểm tra tới đâu"
  } ],
  "projects": [ {
    "title": "", "kind": "Phim điện ảnh", "dop": "", "dops": [""], "director": "", "studio": "", "country": "", "genre": "",
    "status": "Đang quay", "statusNote": "", "confirmed": "Chính thức", "milestone": "", "releaseDate": "", "newsDate": "", "source": "", "url": "https://..."
  } ],
  "watch": { "<id trong watchlist>": { "name": "", "group": "watchlist", "academy": "", "lastFound": "một câu" } },
  "sources": { "add": [ { "name": "", "url": "https://...", "domain": "", "type": "", "region": "", "lang": "", "note": "vì sao đáng theo dõi" } ],
               "checked": ["id nguồn đã rà"] },
  "cursors": { "watchlist": 20, "sources": 10 },
  "academy": { "nextYear": 2023 }
}
```

- `format`: Phỏng vấn, Masterclass, Podcast, BTS, Bài giảng, Hội thảo, Oral history, Commentary, Production notes, Video, Phân tích.
- `status` của dự án: Mới công bố, Tiền kỳ, Đã lên lịch quay, Đang quay, Đã đóng máy, Hậu kỳ, Sắp phát hành, Đang chiếu.
- `status` của bài: `new` (đăng trong 12 tháng), `archive` (cũ hơn), `revisit` (giới thiệu lại, giải thích ở `statusNote`).
- Người Academy chưa có trong watchlist: thêm vào `watch` với id là slug của tên và `"group": "academy"`.
- Con trỏ mới = (con trỏ cũ + số mục đã rà) chia lấy dư cho độ dài danh sách; `plan` in sẵn giá trị này.

## Quy tắc nội dung

- Mở trang nguồn và kiểm tra nội dung từ chính trang. Không suy diễn từ snippet, tiêu đề hay mô tả ngắn. Không bịa giải thưởng, trích dẫn, nội dung hoặc URL.
- Tin trong `data/feed` chỉ là manh mối: link Google News (`gn: 1`) phải tìm ra link gốc trước khi đưa vào bài.
- Không liên hệ, đăng ký, mua hay làm hành động bên ngoài nào.
