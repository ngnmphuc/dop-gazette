// Đọc RSS 2.0 và Atom bằng biểu thức chính quy (đủ cho RSS báo, podcast, YouTube, Google News, Bing News).
import { decodeEntities, stripHtml, isoOrNull } from "./util.mjs";

function unwrap(s) {
  return String(s ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

function esc(tag) {
  return tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function inner(block, tag) {
  const m = block.match(new RegExp("<" + esc(tag) + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + esc(tag) + ">", "i"));
  return m ? unwrap(m[1]).trim() : "";
}

function attr(block, tag, name) {
  const m = block.match(new RegExp("<" + esc(tag) + "\\s[^>]*?" + esc(name) + "\\s*=\\s*[\"']([^\"']*)[\"'][^>]*>", "i"));
  return m ? decodeEntities(m[1]) : "";
}

function atomLink(block) {
  const links = block.match(/<link\b[^>]*>/gi) || [];
  let first = "";
  for (const l of links) {
    const href = (l.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!href) continue;
    const rel = (l.match(/rel\s*=\s*["']([^"']+)["']/i) || [])[1] || "alternate";
    if (rel === "alternate") return decodeEntities(href);
    if (!first) first = decodeEntities(href);
  }
  return first;
}

export function looksLikeFeed(text) {
  const head = String(text).slice(0, 3000);
  return /<rss[\s>]|<feed[\s>]|<rdf:RDF[\s>]/i.test(head);
}

/**
 * Trả về { title, items: [{ title, link, guid, pub, desc, source, sourceUrl, duration, enclosure, videoId }] }.
 */
export function parseFeed(xml) {
  const text = String(xml ?? "");
  const head = text.slice(0, 3000);
  const atom = /<feed[\s>]/i.test(head) && !/<rss[\s>]/i.test(head);
  const firstItem = text.search(atom ? /<entry[\s>]/i : /<item[\s>]/i);
  const chanPart = firstItem > 0 ? text.slice(0, firstItem) : text.slice(0, 4000);
  const feedTitle = stripHtml(inner(chanPart, "title"));
  const blocks = text.match(atom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi) || [];
  const items = [];
  for (const b of blocks) {
    const title = stripHtml(inner(b, "title"));
    let link = "";
    if (atom) link = atomLink(b);
    else {
      link = decodeEntities(inner(b, "link"));
      if (!/^https?:/i.test(link)) link = atomLink(b);
    }
    const guid = decodeEntities(inner(b, "guid") || inner(b, "id"));
    if (!/^https?:/i.test(link) && /^https?:/i.test(guid)) link = guid;
    const pub = isoOrNull(inner(b, "pubDate") || inner(b, "published") || inner(b, "dc:date") || inner(b, "updated"));
    const desc = stripHtml(
      inner(b, "media:description") || inner(b, "description") || inner(b, "summary") || inner(b, "itunes:summary") || inner(b, "content:encoded") || inner(b, "content")
    );
    const source = stripHtml(inner(b, "source") || inner(b, "News:Source") || inner(b, "news:source"));
    const sourceUrl = attr(b, "source", "url");
    const duration = stripHtml(inner(b, "itunes:duration"));
    const enclosure = attr(b, "enclosure", "url");
    const videoId = stripHtml(inner(b, "yt:videoId"));
    const author = stripHtml(inner(b, "author") ? inner(inner(b, "author"), "name") || inner(b, "author") : inner(b, "dc:creator"));
    if (!title && !link) continue;
    items.push({ title, link, guid, pub, desc, source, sourceUrl, duration, enclosure, videoId, author });
  }
  return { title: feedTitle, items };
}

/** Link Bing News dạng apiclick.aspx?...&url=<link gốc> → link gốc. */
export function bingTarget(link) {
  try {
    const u = new URL(link);
    if (/bing\.com$/i.test(u.hostname)) {
      const t = u.searchParams.get("url");
      if (t && /^https?:\/\//i.test(t)) return t;
    }
  } catch {}
  return link;
}

/**
 * Link Google News: thử giải mã dạng cũ (link gốc nằm thẳng trong mã base64).
 * Dạng mới cần gọi máy chủ Google nên giữ nguyên link news.google.com (vẫn mở được, chuyển tiếp sang bài gốc).
 */
export function googleTarget(link) {
  try {
    const u = new URL(link);
    if (!/news\.google\.com$/i.test(u.hostname)) return { url: link, direct: true };
    const m = u.pathname.match(/\/articles\/([^/?]+)/);
    if (m) {
      const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
      const raw = Buffer.from(b64 + "===".slice((b64.length + 3) % 4), "base64").toString("latin1");
      const hit = raw.match(/https?:\/\/[\x21-\x7e]+/);
      if (hit && !/AU_yqL/.test(m[1])) {
        let url = hit[0];
        // Cắt phần đuôi nhị phân nếu có (độ dài trường protobuf nằm sau URL).
        url = url.replace(/[\x00-\x20\x7f-\xff].*$/, "");
        if (/^https?:\/\/[^/]+\.[a-z]{2,}/i.test(url) && !/news\.google\.com/.test(url)) return { url, direct: true };
      }
    }
    u.search = "";
    return { url: u.toString(), direct: false };
  } catch {
    return { url: link, direct: false };
  }
}

/** "Tiêu đề - Tên báo" → "Tiêu đề" khi đuôi trùng tên nguồn. */
export function stripSourceSuffix(title, source) {
  if (!source) return title;
  const suffixes = [" - " + source, " – " + source, " | " + source, " — " + source];
  for (const s of suffixes) if (title.endsWith(s)) return title.slice(0, -s.length).trim();
  return title;
}

/** "3725" | "1:02:05" | "62:05" → "1:02:05" */
export function fmtDuration(d) {
  const s = String(d ?? "").trim();
  if (!s) return "";
  let sec = 0;
  if (/^\d+$/.test(s)) sec = parseInt(s, 10);
  else if (/^\d+(:\d{1,2}){1,2}$/.test(s)) sec = s.split(":").reduce((a, x) => a * 60 + parseInt(x, 10), 0);
  else return "";
  if (!sec) return "";
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), ss = sec % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(ss).padStart(2, "0");
}
