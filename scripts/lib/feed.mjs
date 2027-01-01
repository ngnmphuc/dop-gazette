import { genericArt } from "../../js/thumbnails.js";
import { extractContentSignals } from "./content-signals.mjs";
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

/** Ảnh https hợp lệ (http được nâng lên https; ảnh lỗi sẽ bị trang ẩn đi). */
export function httpsImage(u, base) {
  if (!u) return "";
  try {
    const url = new URL(decodeEntities(String(u).trim()), base || undefined);
    if (url.protocol === "http:") url.protocol = "https:";
    if (url.protocol !== "https:") return "";
    if (/\.(svg|gif)(\?|$)/i.test(url.pathname) || /pixel|spacer|blank|1x1|feedburner|gravatar|emoji/i.test(url.href)) return "";
    return url.toString();
  } catch {
    return "";
  }
}

/** Ảnh đầu tiên của một mục RSS/Atom: media:thumbnail, media:content, enclosure ảnh, itunes:image, News:Image, <img> trong mô tả. */
function itemImage(b, base) {
  const tryAttr = (re) => {
    const m = b.match(re);
    return m ? m[1] : "";
  };
  const cands = [
    tryAttr(/<media:content\b(?=[^>]*\b(?:medium\s*=\s*["']image["']|type\s*=\s*["']image\/))[^>]*\burl\s*=\s*["']([^"']+)["']/i),
    tryAttr(/<media:content\b[^>]*\burl\s*=\s*["']([^"']+\.(?:jpe?g|png|webp)(?:\?[^"']*)?)["']/i),
    tryAttr(/<enclosure\b(?=[^>]*\btype\s*=\s*["']image\/)[^>]*\burl\s*=\s*["']([^"']+)["']/i),
    tryAttr(/<media:thumbnail\b[^>]*\burl\s*=\s*["']([^"']+)["']/i),
    tryAttr(/<itunes:image\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i),
    unwrap((b.match(/<News:Image>([\s\S]*?)<\/News:Image>/i) || [])[1] || ""),
  ];
  for (const c of cands) {
    const u = httpsImage(c, base);
    if (u && !genericArt(u)) return u;
  }
  const html = decodeEntities(unwrap(inner(b, "content:encoded") || inner(b, "description") || inner(b, "content") || inner(b, "summary")));
  for (const m of html.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    if (/\bwidth\s*=\s*["']?1["'\s>]/i.test(m[0])) continue;
    const u = httpsImage(m[1], base);
    if (u && !genericArt(u)) return u;
  }
  return "";
}

export function looksLikeFeed(text) {
  const head = String(text).slice(0, 3000);
  return /<rss[\s>]|<feed[\s>]|<rdf:RDF[\s>]/i.test(head);
}

/**
 * Trả về { title, image, items: [{ title, link, guid, pub, desc, source, sourceUrl, duration, enclosure, transcript, videoId, author, img }] }.
 */
export function parseFeed(xml) {
  const text = String(xml ?? "");
  const head = text.slice(0, 3000);
  const atom = /<feed[\s>]/i.test(head) && !/<rss[\s>]/i.test(head);
  const firstItem = text.search(atom ? /<entry[\s>]/i : /<item[\s>]/i);
  const chanPart = firstItem > 0 ? text.slice(0, firstItem) : text.slice(0, 4000);
  const feedTitle = stripHtml(inner(chanPart, "title"));
  const feedImage = httpsImage((chanPart.match(/<itunes:image\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i) || [])[1] || inner(inner(chanPart, "image"), "url") || inner(chanPart, "logo") || inner(chanPart, "icon"));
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
    // Capture raw RSS/Atom HTML before stripping it; no additional network request.
    const rawContent = decodeEntities(unwrap(inner(b, "content:encoded") || inner(b, "description") || inner(b, "summary") || inner(b, "content") || inner(b, "media:description") || inner(b, "itunes:summary")));
    const contentSignals = extractContentSignals(rawContent, link);
    const desc = stripHtml(inner(b, "media:description") || inner(b, "description") || inner(b, "summary") || inner(b, "itunes:summary") || inner(b, "content:encoded") || inner(b, "content"));
    const source = stripHtml(inner(b, "source") || inner(b, "News:Source") || inner(b, "news:source"));
    const sourceUrl = attr(b, "source", "url");
    const duration = stripHtml(inner(b, "itunes:duration"));
    const enclosure = attr(b, "enclosure", "url");
    // <podcast:transcript url="…" type="text/vtt">: plain formats before HTML and JSON
    const transcript = (b.match(/<podcast:transcript\b[^>]*>/gi) || []).map((t) => [(/\burl\s*=\s*["']([^"']+)["']/i.exec(t) || [])[1] || "", t]).filter(([u]) => /^https?:/i.test(u)).sort((x, y) => (/vtt|srt|subrip|plain/i.test(y[1]) ? 1 : 0) - (/vtt|srt|subrip|plain/i.test(x[1]) ? 1 : 0)).map(([u]) => u.replace(/&amp;/g, "&"))[0] || "";
    const videoId = stripHtml(inner(b, "yt:videoId"));
    const author = stripHtml(inner(b, "author") ? inner(inner(b, "author"), "name") || inner(b, "author") : inner(b, "dc:creator"));
    if (!title && !link) continue;
    const img = itemImage(b, link);
    items.push({ title, link, guid, pub, desc, rawContent, contentSignals, source, sourceUrl, duration, enclosure, transcript, videoId, author, img });
  }
  return { title: feedTitle, image: feedImage, items };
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

/** Ảnh đại diện của trang (og:image, twitter:image) từ phần <head>. */
export function metaImage(html, base) {
  let fallback = "";
  for (const t of String(html).match(/<meta\b[^>]*>/gi) || []) {
    const key = ((t.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i) || [])[1] || "").toLowerCase();
    if (!["og:image", "og:image:secure_url", "og:image:url", "twitter:image", "twitter:image:src", "image", "thumbnailurl"].includes(key)) continue;
    const c = (t.match(/\bcontent\s*=\s*["']([^"']+)["']/i) || [])[1];
    const u = httpsImage(c, base);
    if (!u || genericArt(u)) continue;
    if (key.startsWith("og:")) return u;
    fallback ||= u;
  }
  if (fallback) return fallback;
  // Only use article-level structured data, never a publisher or author portrait.
  for (const m of String(html).matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(m[1]); } catch { continue; }
    for (const item of [].concat(data?.["@graph"] || data)) {
      if (![].concat(item?.["@type"]).some(t => /^(?:NewsArticle|Article|BlogPosting|Review|ReportageNewsArticle)$/i.test(t))) continue;
      for (const image of [].concat(item.image || item.thumbnailUrl || [])) {
        const u = httpsImage(typeof image === "string" ? image : image?.url || image?.contentUrl, base);
        if (u && !genericArt(u)) return u;
      }
    }
  }
  return "";
}

/** First article picture in a page body, for pages with no og:image (skips logos, icons, avatars, tracking pixels). */
export function bodyImage(html, base) {
  const h = String(html);
  const from = Math.max(0, h.search(/<(article|main)\b/i), h.search(/<body\b/i));
  for (const t of h.slice(from).match(/<img\b[^>]*>/gi) || []) {
    if (/logo|icon|avatar|sprite|pixel|badge|emoji|gravatar|spinner|placeholder|blank\.gif/i.test(t)) continue;
    const w = +((t.match(/\bwidth\s*=\s*["']?(\d+)/i) || [])[1] || 0);
    if (w && w < 200) continue;
    const src = (t.match(/\b(?:data-src|data-lazy-src)\s*=\s*["']([^"']+)["']/i) || [])[1] ||
      (t.match(/\bsrc\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!src || /^data:|\.svg(\?|$)/i.test(src)) continue;
    const u = httpsImage(src, base);
    if (u && !genericArt(u)) return u;
  }
  return "";
}

/** Link RSS/Atom khai báo trong <head> của trang chủ. */
export function feedLinks(html, base) {
  const out = [];
  for (const t of String(html).match(/<link\b[^>]*>/gi) || []) {
    if (!/\brel\s*=\s*["'][^"']*alternate/i.test(t)) continue;
    if (!/\btype\s*=\s*["']application\/(rss|atom)\+xml["']/i.test(t)) continue;
    const h = (t.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!h) continue;
    try {
      const u = new URL(decodeEntities(h), base).toString();
      if (!/comment/i.test(u) && !out.includes(u)) out.push(u);
    } catch {}
  }
  return out;
}

/** Mã ngôn ngữ khai báo ở thẻ <html lang="…">. */
export function htmlLang(html) {
  const m = String(html).match(/<html\b[^>]*\blang\s*=\s*["']([a-zA-Z]{2})/i);
  return m ? m[1].toLowerCase() : "";
}
