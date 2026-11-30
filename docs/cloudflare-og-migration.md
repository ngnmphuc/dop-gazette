# Link preview (OpenGraph) khi chuyển sang Cloudflare Pages

## Vì sao GitHub Pages không làm được

Link mở bài trên trang có dạng `https://ngnmphuc.github.io/dop-gazette/#read-f3a1b2c4d5e`. Phần sau dấu `#` không bao giờ được gửi lên máy chủ, và Facebook, Zalo, Slack, X… đọc thẻ `og:*` từ HTML trả về chứ không chạy JavaScript. GitHub Pages chỉ phục vụ file tĩnh, nên mọi link bài đều hiện preview chung của trang. Trên trình duyệt, tiêu đề tab đã đổi theo bài (`document.title`) khi mở Reader.

## Cách làm trên Cloudflare Pages (không phải sửa app)

1. Tạo project Cloudflare Pages, nguồn là nhánh `gh-pages` của repo (nhánh đã có đủ trang và dữ liệu, kể cả `data/feed/id-map/` và `data/feed/days/`). Build command: để trống; output: `/`.
2. Thêm thư mục `functions/` vào gốc nhánh đó: chép `docs/cloudflare/functions/s/[id].js` thành `functions/s/[id].js`. Cách gọn nhất: thêm một dòng vào `scripts/publish.sh`, sau dòng `cp -r index.html …`:
   ```bash
   mkdir -p "$SITE/functions/s" && cp "docs/cloudflare/functions/s/[id].js" "$SITE/functions/s/"
   ```
   (GitHub Pages bỏ qua thư mục này, không ảnh hưởng gì.)
3. Link chia sẻ dùng dạng `https://<tên-miền>/s/<id>`. Function đọc `data/feed/id-map/<chữ số thứ 2 của id>.json` → ngày → `data/feed/days/<ngày>.json` (giống hệt cách app mở bài cũ), trả HTML có `og:title`, `og:description`, `og:image` từ chính tin đó, rồi chuyển người đọc sang `/#read-<id>` trong app. Bot đọc thẻ OG, người đọc vào thẳng bài.
4. (Tuỳ chọn) Trong `index.html`, thêm nút "Copy link" ở trang đọc tạo link `/s/<id>` khi trang chạy trên tên miền Cloudflare.

## Kiểm tra

- `curl -s https://<tên-miền>/s/<id> | grep og:` phải thấy tiêu đề và ảnh của bài.
- Facebook Sharing Debugger / X Card Validator: dán link `/s/<id>`.
- Mã không hợp lệ chuyển về trang chủ; mã không có trong archive vẫn trả preview chung của site.

Ảnh preview là ảnh đại diện do chính nguồn cung cấp (trường `i`); nguồn không có ảnh thì dùng icon của site.
