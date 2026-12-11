// Books tab (#books, 11 Dec 2026): pure helpers for scripts/fetch-books.mjs and scripts/validate-books.mjs, tested in
// tests/test-books.mjs. Nothing here touches the network. Every field comes from a source response; a missing field
// stays null (no invented ISBN, date, description or cover).
import { norm } from "./util.mjs";

export const TOPICS = ["cinematography-lighting", "lenses-tech", "directing-craft", "interviews-monographs", "film-history-photobooks"];
export const SHELVES = ["upcoming", "new_release", "canon", "catalog"];

// Google Books discovery is limited to these publishers (anti-spam whitelist) …
export const PUBLISHER_WHITELIST = ["Focal Press", "Routledge", "CRC Press", "Taylor & Francis", "Bloomsbury", "BFI", "Faber", "Michael Wiese", "Taschen", "MACK", "University of California Press", "Columbia University Press", "Edinburgh University Press", "American Society of Cinematographers"];
export function whitelisted(publisher) {
  const p = norm(publisher || "");
  return !!p && PUBLISHER_WHITELIST.some((w) => p.includes(norm(w)));
}

// ---------- text ----------
export function decode(s) {
  return String(s == null ? "" : s)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
}
export function stripTags(html) { return decode(String(html || "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>|<\/li>/gi, "\n").replace(/<[^>]+>/g, " ")).replace(/[ \t\r\f\v]+/g, " ").replace(/\s*\n\s*/g, "\n").trim(); }
export function clip(s, n = 600) { s = String(s || "").replace(/\s+/g, " ").trim(); if (s.length <= n) return s; const cut = s.slice(0, n); const i = cut.lastIndexOf(". "); return (i > n * 0.5 ? cut.slice(0, i + 1) : cut.replace(/\s+\S*$/, "") + "…"); }
export const https = (u) => { if (!u) return null; let s = String(u).trim(); if (s.startsWith("//")) s = "https:" + s; s = s.replace(/^http:\/\//, "https://"); return /^https:\/\/[^\s"'<>]+$/.test(s) ? s : null; };
export function slugify(s) { return norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80); }
export const surname = (name) => { const parts = norm(String(name || "").replace(/\(.*?\)/g, "")).split(/\s+/).filter((w) => w && !/^(asc|bsc|jr|sr|ii|iii|phd)$/.test(w)); return parts.length ? parts[parts.length - 1] : ""; };
export const titleKey = (t) => norm(String(t || "").replace(/^(the|a|an)\s+/i, "").replace(/[:(–—-].*$/, "")).trim();

// ---------- ISBN ----------
export function isbn13(s) {
  const d = String(s || "").replace(/[^0-9Xx]/g, "");
  if (/^97[89]\d{10}$/.test(d)) { let sum = 0; for (let i = 0; i < 12; i++) sum += +d[i] * (i % 2 ? 3 : 1); return (10 - (sum % 10)) % 10 === +d[12] ? d : null; }
  if (/^\d{9}[\dXx]$/.test(d)) { // ISBN-10 → 13 (check digit verified first)
    let s10 = 0; for (let i = 0; i < 10; i++) s10 += (d[i].toUpperCase() === "X" ? 10 : +d[i]) * (10 - i);
    if (s10 % 11) return null;
    const b = "978" + d.slice(0, 9); let sum = 0; for (let i = 0; i < 12; i++) sum += +b[i] * (i % 2 ? 3 : 1);
    return b + ((10 - (sum % 10)) % 10);
  }
  return null;
}

// ---------- dates ----------
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const p2 = (n) => String(n).padStart(2, "0");
// → "YYYY-MM-DD" | "YYYY-MM" | "YYYY" | null
export function parseDate(s) {
  s = String(s || "").trim().replace(/(\d)(st|nd|rd|th)\b/gi, "$1");
  if (!s) return null;
  let m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?:[T ].*)?$/.exec(s);
  if (m) { const y = +m[1]; if (y < 1850 || y > 2100) return null; if (m[3]) return `${m[1]}-${m[2]}-${m[3]}`; if (m[2]) return `${m[1]}-${m[2]}`; return m[1]; }
  const mon = (w) => MON[String(w).slice(0, 3).toLowerCase()];
  m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s); if (m && mon(m[2])) return `${m[3]}-${p2(mon(m[2]))}-${p2(+m[1])}`;
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s); if (m && mon(m[1])) return `${m[3]}-${p2(mon(m[1]))}-${p2(+m[2])}`;
  m = /^([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s); if (m && mon(m[1])) return `${m[2]}-${p2(mon(m[1]))}`;
  return null;
}
const PREC = (d) => (!d ? 0 : d.length === 10 ? 3 : d.length === 7 ? 2 : 1);
export const morePrecise = (a, b) => (PREC(b) > PREC(a) ? b : a);
// A date stated in a product description ("Publication date: 12 March 2027", "Available from May 2027")
export function dateFromText(text) {
  const m = /(?:publication date|publishing date|published|release date|released|available from|available on|ships (?:from|in|on)|out on|on sale)\s*[:\-–]?\s*((?:\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4})|(?:[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})|(?:[A-Za-z]{3,9}\.?\s+\d{4}))/i.exec(String(text || ""));
  return m ? parseDate(m[1]) : null;
}
// Is the date after today? (a month counts when it is after this month; a year when after this year)
export function isFuture(d, today) { if (!d) return false; return d.length === 10 ? d > today : d.length === 7 ? d > today.slice(0, 7) : d > today.slice(0, 4); }
export function withinMonths(d, today, months) {
  if (!d || isFuture(d, today)) return false;
  // A year alone counts only for this year ("2025" may be January 2025, nearly two years ago)
  if (d.length === 4) return d === today.slice(0, 4);
  const t = Date.parse(today + "T00:00:00Z"), lim = t - months * 30.44 * 864e5;
  const x = Date.parse(d.length === 10 ? d + "T00:00:00Z" : d.length === 7 ? d + "-28T00:00:00Z" : d + "-12-31T00:00:00Z");
  return x >= lim;
}

// ---------- classification ----------
const T_RULES = [
  ["cinematography-lighting", /cinematograph|director of photography|\bdops?\b|lighting|\blight\b|painting with light|writing with light|exposure|camerawork|visual style|colou?r (in|for) film|the image/i],
  ["lenses-tech", /\blens(es)?\b|optics|camera assistant|\bcameras?\b.*(manual|guide|handbook)|manual|handbook|technical|digital cinematography|colou?r (correction|grading)|workflow|virtual production|sensor|science of/i],
  ["directing-craft", /direct(ing|or'?s?)\b|shot by shot|master shots|filmmak|film-?making|screenwrit|screenplay|storytelling|\bediting\b|blink of an eye|grammar of|visual story|production|cinematic language|the craft|film school|scripts?\b/i],
  ["interviews-monographs", /conversations?|interviews?|talks? with|masters of|at work|in (his|her|their) own words|reflections|monograph|memoir|on (filmmaking|film)|truffaut|archives?\b/i],
  ["film-history-photobooks", /history|photograph|photo ?book|stills|the art of|the making of|complete|definitive|the cinema of|hollywood|classic|centur(y|ies)|film art|archive/i],
];
export function topicsOf(text, hint = []) {
  const s = String(text || ""), out = new Set(hint.filter((t) => TOPICS.includes(t)));
  for (const [t, re] of T_RULES) if (re.test(s)) out.add(t);
  return TOPICS.filter((t) => out.has(t));
}
// A pre-order flag counts only without a date: publishers leave "PreOrder" on offers of other regions or editions of
// books already out (Taschen, 11 Dec 2026). A canon book stays on the canon shelf even with a recent edition.
export function shelfOf(b, today) {
  if (isFuture(b.publishDate, today) || (b.preorder && !b.publishDate)) return "upcoming";
  if (b.isCanon) return "canon";
  if (withinMonths(b.publishDate, today, 12)) return "new_release";
  return "catalog";
}

// ---------- Shopify ----------
const NOT_BOOK = /\b(dvd|blu-?ray|4k uhd|vhs|digital (download|video)|download|streaming|video|t-?shirt|tee|shirt|hoodie|sweat(shirt)?|hat|cap|beanie|socks?|pin|enamel|mug|tote|bag|poster|print|lithograph|sticker|patch|vinyl|\blp\b|soundtrack|cassette|candle|gift ?card|subscription|keychain|magnet|toy|figure|blanket|towel|puzzle|jacket|apparel|bundle)\b/i;
const MAGAZINE = /\bmagazine\b|back issue|\bissues?\b\s*(#|no\.?|\d)|single issue|subscription/i;
const BOOKISH = /\b(book|hardcover|hardback|paperback|softcover|manual|handbook|pages|isbn|screenplay|zine|monograph|edition|volume|guide)\b/i;
export const PREORDER = /pre-?order|preorder|coming soon|forthcoming|not yet published|publishes (in|on)|available (from|on) \w+ \d|ships (in|from|on)/i;
// One Shopify product → a raw book, or null for merchandise. opts: {source, label, base, magazines: false}
export function fromShopify(p, opts) {
  if (!p || !p.title) return null;
  const tags = (Array.isArray(p.tags) ? p.tags : String(p.tags || "").split(",")).map((t) => String(t).trim()).filter(Boolean);
  const body = stripTags(p.body_html || "");
  const head = [p.title, p.product_type, tags.join(" ")].join(" ");
  if (NOT_BOOK.test(p.product_type || "") || NOT_BOOK.test(p.title)) return null;
  if (opts.noMagazines && (MAGAZINE.test(p.title) || /magazine/i.test(p.product_type || ""))) return null;
  if (opts.requireBookish && !BOOKISH.test(head + " " + body.slice(0, 600))) return null;
  // Store bundles and subscriptions ("Khondji + Reflections + Fix It In Prep", "AC Manual + Reflections + Cap",
  // "Print 1 Year plus Student Handbook", "Deakins Bundle")
  if (opts.noBundles && (/\s\+\s|\bbundle\b|\(pack\)|\bpack\b|\b\d+ years?\b|subscription/i.test(p.title))) return null;
  const sku = (p.variants || []).map((v) => isbn13(v && v.sku)).find(Boolean) || null;
  const preorder = PREORDER.test(head) || PREORDER.test(body.slice(0, 800));
  const img = (p.images || [])[0];
  return {
    title: decode(p.title).replace(/\s+[–—-]\s+(hardbound|hardcover|paperback|softcover)\b.*$/i, "").trim(),
    subtitle: null, authors: [], publisher: opts.publisher || null,
    publishDate: dateFromText(body), preorder,
    isbn13: sku, description: clip(body, 700) || null, pageCount: null,
    coverUrl: img ? https(img.src) : null,
    links: [{ label: opts.label, url: `${opts.base}/products/${p.handle}` }],
    sources: [opts.source], hint: opts.topics || [],
  };
}

// ---------- JSON-LD (publisher product pages) ----------
export function jsonLdNodes(html) {
  const out = [];
  for (const m of String(html || "").matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const walk = (n) => { if (!n || typeof n !== "object") return; if (Array.isArray(n)) return n.forEach(walk); out.push(n); if (n["@graph"]) walk(n["@graph"]); if (n.mainEntity) walk(n.mainEntity); };
    walk(j);
  }
  return out;
}
const typeHas = (n, t) => [].concat(n["@type"] || []).some((x) => String(x).toLowerCase() === t);
const names = (v) => [].concat(v || []).map((a) => (typeof a === "string" ? a : a && a.name)).filter(Boolean).map((s) => decode(s).trim());
export function meta(html, prop) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop.replace(/[.:]/g, "\\$&")}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop.replace(/[.:]/g, "\\$&")}["']`, "i");
  const m = re.exec(String(html || ""));
  return m ? decode(m[1] || m[2] || "").trim() : "";
}
// A publisher's product page → a raw book (JSON-LD Book first, then Product, then Open Graph), or null
export function fromProductPage(html, url, opts) {
  const nodes = jsonLdNodes(html);
  const book = nodes.find((n) => typeHas(n, "book")) || nodes.find((n) => typeHas(n, "product"));
  const title = decode((book && book.name) || meta(html, "og:title").replace(/\s*[|–-]\s*[^|–-]+$/, "")).trim();
  if (!title) return null;
  const offers = [].concat((book && book.offers) || []);
  const avail = offers.map((o) => String(o.availability || "")).join(" ");
  const isbnLd = book ? [].concat(book.isbn || [], book.gtin13 || [], book.gtin || [], book.sku || []).map(isbn13).find(Boolean) : null;
  const isbnUrl = (/97[89]\d{10}/.exec(url) || [])[0];
  const dateLd = book && (book.datePublished || offers.map((o) => o.availabilityStarts).find(Boolean));
  const img = book && (typeof book.image === "string" ? book.image : book.image && (book.image.url || (Array.isArray(book.image) && (typeof book.image[0] === "string" ? book.image[0] : book.image[0] && book.image[0].url))));
  const desc = (book && book.description) || meta(html, "og:description") || meta(html, "description");
  return {
    title, subtitle: null,
    authors: book ? (names(book.author).length ? names(book.author) : names(book.editor)) : [],
    publisher: (book && names(book.publisher)[0]) || opts.publisher || null,
    publishDate: parseDate(dateLd) || null,
    preorder: /preorder|pre-order|presale/i.test(avail),
    isbn13: isbnLd || isbn13(isbnUrl) || null,
    description: desc ? clip(stripTags(desc), 700) : null,
    pageCount: book && +book.numberOfPages > 0 ? +book.numberOfPages : null,
    coverUrl: https(img ? new URL(img, url).href : meta(html, "og:image")) || null,
    links: [{ label: "Publisher", url }],
    sources: [opts.source], hint: opts.topics || [],
  };
}
// Product links of a catalogue page, absolute, de-duplicated, in page order
export function productLinks(html, base, re) {
  const seen = new Set(), out = [];
  for (const m of String(html || "").matchAll(/href=["']([^"'#]+)["']/gi)) {
    let u; try { u = new URL(decode(m[1]), base).href.replace(/[?#].*$/, ""); } catch { continue; }
    if (!re.test(u) || seen.has(u)) continue;
    seen.add(u); out.push(u);
  }
  return out;
}
// RSS <item> links (Michael Wiese Productions' product feed)
export function rssItems(xml) {
  return [...String(xml || "").matchAll(/<item>([\s\S]*?)<\/item>/gi)].map((m) => ({ title: decode((/<title>([\s\S]*?)<\/title>/i.exec(m[1]) || [])[1] || "").replace(/^<!\[CDATA\[|\]\]>$/g, "").trim(), link: decode((/<link>([\s\S]*?)<\/link>/i.exec(m[1]) || [])[1] || "").trim() })).filter((x) => x.link);
}

// ---------- Google Books / Open Library ----------
export function fromGoogle(v) {
  const i = v && v.volumeInfo; if (!i || !i.title) return null;
  const ids = i.industryIdentifiers || [];
  const isbn = ids.map((x) => (/ISBN_13|ISBN_10/.test(x.type) ? isbn13(x.identifier) : null)).find(Boolean) || null;
  const img = i.imageLinks && (i.imageLinks.extraLarge || i.imageLinks.large || i.imageLinks.medium || i.imageLinks.thumbnail || i.imageLinks.smallThumbnail);
  return {
    title: i.title, subtitle: i.subtitle || null, authors: (i.authors || []).slice(0, 6), publisher: i.publisher || null,
    publishDate: parseDate(i.publishedDate), preorder: !!(v.saleInfo && /PREORDER/i.test(v.saleInfo.saleability || "")),
    isbn13: isbn, description: i.description ? clip(stripTags(i.description), 700) : null, pageCount: i.pageCount > 0 ? i.pageCount : null,
    coverUrl: img ? https(img.replace(/&edge=curl/, "")) : null, categories: i.categories || [],
    links: [{ label: "Google Books", url: https(i.canonicalVolumeLink || i.infoLink) }].filter((l) => l.url),
    sources: ["google-books"], hint: [],
  };
}
// Is a Google Books result really the book we looked for? (title key equal or prefix, and the author's surname)
export function sameBook(want, got) {
  const a = titleKey(want.title), b = titleKey(got.title);
  if (!a || !b || !(a === b || b.startsWith(a + " ") || a.startsWith(b + " "))) return false;
  if (!want.authors || !want.authors.length) return true;
  const s = surname(want.authors[0]);
  return !s || (got.authors || []).some((x) => norm(x).includes(s));
}

// ---------- merge ----------
const keyOf = (b) => b.isbn13 || titleKey(b.title) + "|" + surname((b.authors || [])[0] || "");
const richer = (a, b) => (String(b || "").length > String(a || "").length ? b : a);
// Covers: Google's are small thumbnails; prefer a publisher's or Open Library's large image
const coverRank = (u) => (!u ? 0 : /books\.google|googleusercontent/.test(u) ? 1 : /covers\.openlibrary/.test(u) ? 2 : 3);
export function mergeInto(a, b) {
  for (const f of ["subtitle", "publisher", "isbn13", "pageCount"]) if (a[f] == null && b[f] != null) a[f] = b[f];
  a.description = richer(a.description, b.description) || null;
  if (!(a.authors || []).length && (b.authors || []).length) a.authors = b.authors;
  a.publishDate = morePrecise(a.publishDate || null, b.publishDate || null);
  a.preorder = !!(a.preorder || b.preorder);
  if (coverRank(b.coverUrl) > coverRank(a.coverUrl)) a.coverUrl = b.coverUrl;
  a.isCanon = !!(a.isCanon || b.isCanon); a.isCanonSeed = !!(a.isCanonSeed || b.isCanonSeed);
  if (!a.whyItMatters && b.whyItMatters) a.whyItMatters = b.whyItMatters;
  a.hint = [...new Set([...(a.hint || []), ...(b.hint || [])])];
  a.sources = [...new Set([...(a.sources || []), ...(b.sources || [])])];
  const seen = new Set(a.links.map((l) => l.url));
  for (const l of b.links || []) if (l.url && !seen.has(l.url)) { a.links.push(l); seen.add(l.url); }
  return a;
}
export function dedupe(list) {
  const byIsbn = new Map(), byTitle = new Map(), out = [];
  for (const b0 of list) {
    const b = { links: [], sources: [], ...b0 };
    const tk = titleKey(b.title) + "|" + surname((b.authors || [])[0] || "");
    // same ISBN; same title + author; or the same title where one side has no author (a store listing)
    const have = (b.isbn13 && byIsbn.get(b.isbn13)) || byTitle.get(tk) || ((b.authors || []).length ? byTitle.get(titleKey(b.title) + "|") : [...byTitle.entries()].find(([k]) => k.startsWith(titleKey(b.title) + "|"))?.[1]);
    // Two Essential Canon entries are two different books by definition (config/books-canon.json): never merge
    // them; an ISBN a lookup gave both stays with the first
    if (have && have.isCanonSeed && b.isCanonSeed) { const c = { ...b }; if (c.isbn13 && byIsbn.get(c.isbn13)) { c.isbn13 = null; c.coverUrl = null; } out.push(c); if (c.isbn13) byIsbn.set(c.isbn13, c); byTitle.set(tk, c); continue; }
    if (have) { mergeInto(have, b); if (have.isbn13) byIsbn.set(have.isbn13, have); byTitle.set(titleKey(have.title) + "|" + surname((have.authors || [])[0] || ""), have); continue; }
    out.push(b); if (b.isbn13) byIsbn.set(b.isbn13, b); byTitle.set(tk, b);
  }
  return out;
}

// ---------- In the press ----------
const BOOK_CONTEXT = /book review|new book|\bbook\b|monograph|memoir|hardcover|hardback|paperback|published by|publishes|\bmanual\b|handbook/i;
// stories: [{t, s, u, p|at, x}] → press links for a book (title AND author surname, or the exact quoted title, in a
// story that speaks of a book)
export function pressFor(book, stories) {
  const tk = norm(book.title), s = surname((book.authors || [])[0] || "");
  if (!tk || tk.split(" ").length < 2 && !s) return [];
  const out = [];
  for (const x of stories) {
    const text = `${x.t || ""} ${x.x || ""}`;
    if (!BOOK_CONTEXT.test(text)) continue;
    const n = norm(text), quoted = new RegExp(`[“"'‘]${book.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[”"'’]`, "i").test(text);
    const hit = (n.includes(tk) && s && n.includes(s)) || (quoted && tk.split(" ").length >= 2);
    if (hit && https(x.u)) out.push({ title: x.t, source: x.s || null, url: https(x.u), publishedAt: x.p || x.at || null });
    if (out.length >= 5) break;
  }
  return out;
}

// ---------- output ----------
// Author names: once each, without post-nominal letters ("Jeffrey A. Okun, VES" → "Jeffrey A. Okun")
export function cleanAuthors(list) {
  const seen = new Set(), out = [];
  for (const a0 of list || []) {
    const a = String(a0 || "").replace(/,?\s+\b(ASC|BSC|CSC|ACS|VES|ACE|AFC|AIC|NZCS|ISC|SASC|MBE|OBE|CBE|PhD)\b\.?/g, "").replace(/\s+/g, " ").trim();
    if (!a || /^(ASC|BSC|CSC|ACS|VES|ACE|AFC|AIC)$/i.test(a)) continue;
    const k = norm(a); if (seen.has(k)) continue; seen.add(k); out.push(a);
  }
  return out.slice(0, 6);
}
export function finalize(b, today) {
  const id = b.isbn13 || slugify(b.title + "-" + ((b.authors || [])[0] || b.publisher || ""));
  const text = [b.title, b.subtitle, (b.categories || []).join(" "), (b.description || "").slice(0, 300)].join(" ");
  const out = {
    id, isbn13: b.isbn13 || null, title: b.title, subtitle: b.subtitle || null, authors: cleanAuthors(b.authors), publisher: b.publisher || null,
    publishDate: b.publishDate || null, shelf: null, isCanon: !!b.isCanon, preorder: !!b.preorder,
    topics: topicsOf(text, b.hint || []), description: b.description || null, whyItMatters: b.whyItMatters || null,
    pageCount: b.pageCount || null, coverUrl: https(b.coverUrl), links: (b.links || []).filter((l) => https(l.url)).map((l) => ({ label: l.label, url: https(l.url) })),
    pressLinks: b.pressLinks || [], sources: b.sources || [], enrichedAt: b.enrichedAt || null,
  };
  if (!out.topics.length) out.topics = ["film-history-photobooks"];
  out.shelf = shelfOf(out, today);
  return out;
}
