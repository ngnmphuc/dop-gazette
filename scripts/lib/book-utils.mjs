// Books tab (#books, 11 Dec 2026): pure helpers for scripts/fetch-books.mjs and scripts/validate-books.mjs, tested in
// tests/test-books.mjs. Nothing here touches the network. Every field comes from a source response; a missing field
// stays null (no invented ISBN, date, description or cover).
import { norm } from "./util.mjs";
import { nameKey } from "./dop-names.mjs";

// Two topics (11 Dec 2026): Cinematography / Filmmaking. Shelves (12 Dec 2026): the page shows two sections,
// Coming Soon (upcoming: a release date after today or a confirmed pre-order; announced: a planned work with no date
// and no ISBN yet) and Published (new_release: the last 12 months; canon: the Essential Canon; backlist: older).
export const TOPICS = ["cinematography", "filmmaking"];
export const SHELVES = ["upcoming", "announced", "new_release", "canon", "backlist"];
export const PUBLISHED = new Set(["new_release", "canon", "backlist"]);
export const ROLES = ["author", "co-author", "editor", "photographer", "subject"];

// Google Books discovery is limited to these publishers (anti-spam whitelist) …
export const PUBLISHER_WHITELIST = ["Focal Press", "Routledge", "CRC Press", "Taylor & Francis", "Bloomsbury", "BFI", "Faber", "Michael Wiese", "Taschen", "MACK", "University of California Press", "Columbia University Press", "Edinburgh University Press", "American Society of Cinematographers"];
// … and a book by a cinematographer with a name other authors share needs one of these (trade, academic, art and
// photobook presses) or a photography / cinema / memoir signal (namesake guard of the author sweep)
export const REPUTABLE = [...PUBLISHER_WHITELIST, "Damiani", "Aperture", "Steidl", "Phaidon", "Thames", "Grand Central", "Octopus", "Prestel", "Rizzoli", "Abrams", "Chronicle", "Hatje Cantz", "Kehrer", "Kerber", "Gost", "Dewi Lewis", "Schirmer", "Lars Müller", "Thames & Hudson", "Penguin", "Random House", "Knopf", "Doubleday", "HarperCollins", "Harper", "Simon & Schuster", "Hachette", "Little, Brown", "Macmillan", "St. Martin", "Farrar", "W. W. Norton", "Norton", "Scribner", "Viking", "Bantam", "Ballantine", "Crown", "Hyperion", "Pantheon", "Vintage", "Anchor", "Picador", "Granta", "Verso", "Yale University Press", "Princeton University Press", "Oxford University Press", "Cambridge University Press", "University Press", "MIT Press", "Wesleyan", "Rutgers", "Indiana University Press", "Wayne State", "McFarland", "Applause", "Limelight", "Titan", "Insight Editions", "Weldon Owen", "Running Press", "Silman-James", "Lone Eagle", "Pallas Athene", "Schirmer/Mosel", "Fondazione", "Contrasto", "Silvana", "Electa", "Skira", "Mondadori", "Feltrinelli", "Gallimard", "Cahiers du cinéma", "Actes Sud", "Flammarion", "Seuil", "Taschen"];
export function reputable(publisher) { const p = norm(publisher || ""); return !!p && REPUTABLE.some((w) => p.includes(norm(w))); }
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
// Title key: no leading article, nothing after ":", "(", a dash or " | ", no edition words ("5TH Ed.", "Fifth
// Edition", "2nd Edition", "25th Anniversary Edition"), "&" = "and", punctuation as spaces ("Save the Cat!" = "Save
// the Cat")
const EDITION = /,?\s*\b(?:\d+(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|new|revised|updated|expanded|anniversary|\d+(?:st|nd|rd|th) anniversary)\s+(?:ed\.?|edition)\b.*$/i;
// The whole title in the same form (subtitle kept): "Film Directing: Shot by Shot - 25th Anniversary Edition" →
// "film directing shot by shot"
export const fullKey = (t) => norm(String(t || "").replace(/^(the|a|an)\s+/i, "").replace(/\s+[|]\s.*$/, "").replace(EDITION, "").replace(/&/g, " and ")).replace(/[^a-z0-9]+/g, " ").trim();
export const titleKey = (t) => norm(String(t || "").replace(/^(the|a|an)\s+/i, "").replace(/\s+[|–—]\s.*$|\s+-\s.*$/, "").replace(/[:(].*$/, "").replace(EDITION, "").replace(/&/g, " and ")).replace(/[^a-z0-9]+/g, " ").trim();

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
// Publisher seasons ("Spring 2027", Damiani's Italian "Stagione: Primavera 2027") → a month: spring 03, summer 06,
// fall / autumn 09, winter 01
const SEASON = { spring: "03", primavera: "03", summer: "06", estate: "06", fall: "09", autumn: "09", autunno: "09", winter: "01", inverno: "01" };
export function seasonDate(s) {
  const m = /\b(spring|summer|fall|autumn|winter|primavera|estate|autunno|inverno)\b[\s/–-]*(?:(?:fall|autumn|autunno)\s+)?(\d{4})\b/i.exec(String(s || ""));
  if (!m) return null; const y = +m[2]; if (y < 1990 || y > 2100) return null;
  return `${m[2]}-${SEASON[m[1].toLowerCase()]}`;
}
const PREC = (d) => (!d ? 0 : d.length === 10 ? 3 : d.length === 7 ? 2 : 1);
export const morePrecise = (a, b) => (PREC(b) > PREC(a) ? b : a);
// A date stated in a product description ("Publication date: 12 March 2027", "Available from May 2027")
export function dateFromText(text) {
  const m = /(?:publication date|publishing date|published|release date|released|available from|available on|ships (?:from|in|on)|out on|on sale)\s*[:\-–]?\s*((?:\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4})|(?:[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})|(?:[A-Za-z]{3,9}\.?\s+\d{4}))/i.exec(String(text || ""));
  if (m) return parseDate(m[1]);
  // "Publication: Spring 2027", "Available Fall/Autumn 2027", "Season: Spring 2027"
  const s = /(?:publication|published|publishing|release|season|stagione|available|coming|out)[^.\n]{0,24}?((?:spring|summer|fall|autumn|winter|primavera|estate|autunno|inverno)\b[\s/–-]*(?:(?:fall|autumn)\s+)?\d{4})/i.exec(String(text || ""));
  return s ? seasonDate(s[1]) : null;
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
// Cinematography: the image, light, cameras and lenses, and every book by or about a cinematographer (matchedDops);
// everything else is Filmmaking (directing, writing, editing, producing, film history and criticism)
const CINE_RE = /cinematograph|director of photography|\bdops?\b|lighting|\blight\b|exposure|\bcameras?\b|camerawork|\blens(es)?\b|optics|\bgrip\b|gaffer|colou?r (correction|grading|science)|digital imaging|visual style|the image|\bstills?\b|photograph|photo ?book|framing|composition/i;
export function topicsOf(text, hint = [], dops = []) {
  if (dops.length || hint.includes("cinematography") || CINE_RE.test(String(text || ""))) return ["cinematography"];
  return ["filmmaking"];
}
// A pre-order flag counts only without a date: publishers leave "PreOrder" on offers of other regions or editions of
// books already out (Taschen, 11 Dec 2026).
export function shelfOf(b, today) {
  if (b.publishDate && isFuture(b.publishDate, today)) return "upcoming";
  // a store pre-order is a scheduled release; a work a bibliography calls forthcoming, with no date and no ISBN, is
  // only announced
  if (!b.publishDate && b.preorder) return "upcoming";
  if (!b.publishDate && b.forthcoming) return b.isbn13 ? "upcoming" : "announced";
  if (b.isCanon) return "canon";
  return withinMonths(b.publishDate, today, 12) ? "new_release" : "backlist";
}
// Published in the last 12 months ("New" badge on the Published shelf)
export const isNewRelease = (b, today) => withinMonths(b.publishDate, today, 12);

// Screenplay editions (the full script of one film: A24's "Screenplay Book" series, Faber's "(Screenplay)", playscripts)
// are left out; books about screenwriting stay ("Psychology for Screenwriters", "The Hollywood Standard")
const SCRIPT_TITLE = /screenplay book\b|\((?:the )?(?:screenplay|shooting script|playscript|script)\)|\bplayscript\b|\bshooting script\b|:\s*the (?:complete |original )?(?:screenplay|script)\b|\bthe screenplay$|\bscreenplays? (?:&|and) (?:notes|essays)\b/i;
const SCRIPT_BODY = /screenplay book collection|^the (?:screenplay|shooting script) (?:of|for)\b|^the complete screenplay\b|^the original screenplay\b/i;
const WRITING_CRAFT = /screenwrit|how to write|writing (?:the|your|a|for)|guide|handbook|format|structure|craft|lessons?|workshop|story(?:telling)?\b|psychology|embrace|five screenplays|the art of/i;
export function isScreenplay(b) {
  const head = [b.title, b.subtitle].filter(Boolean).join(": ");
  if (WRITING_CRAFT.test(head)) return false;
  return SCRIPT_TITLE.test(head) || SCRIPT_BODY.test(String(b.description || "").trim());
}
// Low-content and spam records of a name search (Google Books author sweep)
const LOW_CONTENT = /colou?ring book|activity book|sketch ?book|composition book|study guide|exam (?:prep|guide|practice)|test prep|practice (?:tests?|questions)|\bsummary (?:of|and analysis)\b|^summary\b|quick ?read|cliff'?s ?notes|sparknotes|\bword ?search\b|puzzle book|\bgift (?:book|idea)s?\b/i;
// A notebook, journal, planner or diary is spam only when it is blank (lined, ruled, dot grid…): "A Cinematographer's
// Notebook" stays
const BLANK = /\b(?:notebook|journal|planner|diary|log ?book)\b/i, BLANK_SIGNAL = /blank|lined|ruled|dot ?grid|graph paper|\d+\s*(?:x|×)\s*\d+|\bwide ruled\b|undated|120 pages|110 pages|100 pages/i;
export function lowContent(b) {
  const head = [b.title, b.subtitle].filter(Boolean).join(" ");
  if (LOW_CONTENT.test(head)) return true;
  if (BLANK.test(head) && BLANK_SIGNAL.test(head + " " + String(b.description || "").slice(0, 300))) return true;
  if (b.pageCount && b.pageCount < 24) return true;
  return false;
}
// A film or photography signal (stricter): what a book by a name other authors share must show (11 Dec 2026: a
// reputable publisher alone let in biology revision guides, political philosophy and art criticism by namesakes)
export const FILM_SIGNAL = /cinema|cinemat|kinemat|\bfilms?\b|filmmak|movies?\b|motion pictures?|camera|kamera|c[aá]mara|cam[eé]ra|kyamera|\blens(es)?\b|photograph|photo ?book|fotograf|hollywood|director of photography|cameraman|kameramann|screen ?play|documentar|\bstills?\b/i;
// A cinema, photography, visual or memoir signal (the namesake guard for names other authors share)
export const VISUAL_SIGNAL = /cinema|cinematograph|film|movie|camera|photograph|photo|pictures?\b|images?\b|light|visual|memoir|autobiograph|my life|a life\b|director|hollywood|screen|still|documentar|performing arts|art\b/i;

// ---------- Shopify ----------
const NOT_BOOK = /\b(dvd|blu-?ray|4k uhd|vhs|digital (download|video)|download|streaming|video|t-?shirt|tee|shirt|hoodie|sweat(shirt)?|hat|cap|beanie|socks?|pin|enamel|mug|tote|bag|poster|print|lithograph|sticker|patch|vinyl|\blp\b|soundtrack|cassette|candle|calendar|gift ?card|subscription|keychain|magnet|toy|figure|blanket|towel|puzzle|jacket|apparel|bundle)\b/i;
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
    // " | Collector's Edition", " | Copia firmata" (signed): the same book, merged with it by title
    title: decode(p.title).replace(/\s+[–—-]\s+(hardbound|hardcover|paperback|softcover)\b.*$/i, "").replace(/\s*\|\s*(collector'?s edition|copia firmata|signed( copy| edition)?|limited edition|edizione (limitata|firmata))\s*$/i, "").trim(),
    subtitle: null, authors: [], publisher: opts.publisher || null,
    publishDate: dateFromText(body), preorder,
    isbn13: sku, description: clip(body, 700) || null, pageCount: null,
    coverUrl: img ? https(img.src) : null,
    links: [{ label: opts.label, url: `${opts.base}/products/${p.handle}` }],
    sources: [opts.source], hint: opts.topics || [],
    handle: p.handle, tags, vendor: p.vendor || null,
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
// Damiani product page: the details list ("ISBN: 9788862088664", "Pagine: 160", "Stagione: Primavera 2027", or the
// English labels) → {isbn13, pageCount, publishDate}
export function damianiDetails(html) {
  const li = [...String(html || "").matchAll(/<li[^>]*>([\s\S]{1,200}?)<\/li>/gi)].map((m) => stripTags(m[1]));
  const get = (re) => { for (const t of li) { const m = re.exec(t); if (m) return m[1].trim(); } return null; };
  const pages = +get(/^(?:pagine|pages)\s*:\s*(\d{1,4})\b/i) || null;
  return {
    isbn13: isbn13(get(/^isbn\s*:\s*([0-9Xx-]{10,17})/i)),
    pageCount: pages > 0 ? pages : null,
    publishDate: seasonDate(get(/^(?:stagione|season)\s*:\s*(.+)$/i)) || parseDate(get(/^(?:data di pubblicazione|publication date)\s*:\s*(.+)$/i)),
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
  // contributor role: the closest one any source states (author before editor, co-author, photographer, subject)
  const RANK = { author: 0, editor: 1, "co-author": 2, photographer: 3, subject: 4 };
  if (b.contributorRole && (a.contributorRole == null || RANK[b.contributorRole] < RANK[a.contributorRole])) a.contributorRole = b.contributorRole;
  a.catalog = !!(a.catalog || b.catalog); a.forthcoming = !!(a.forthcoming || b.forthcoming);
  if (!a.whyItMatters && b.whyItMatters) a.whyItMatters = b.whyItMatters;
  a.hint = [...new Set([...(a.hint || []), ...(b.hint || [])])];
  a.sources = [...new Set([...(a.sources || []), ...(b.sources || [])])];
  const seen = new Set(a.links.map((l) => l.url));
  for (const l of b.links || []) if (l.url && !seen.has(l.url)) { a.links.push(l); seen.add(l.url); }
  return a;
}
// The volume number of a title as a number string ("Vol. 2" = "Volume II" = "2"; none: "")
const ROMAN_N = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
export function volKey(t) { const m = /\bvol(?:ume)?\.?\s*(\d{1,2}|[ivx]{1,4})\b/i.exec(String(t || "")); if (!m) return ""; const v = m[1].toLowerCase(); return String(/^\d+$/.test(v) ? +v : ROMAN_N[v] || v); }
export function dedupe(list) {
  const byIsbn = new Map(), byTitle = new Map(), out = [], seen = [];
  // one key a word-prefix of the other (at least 3 words and 10 letters): an edition or a longer store title
  const pre = (a, c) => !!a && !!c && (a === c || ((c.startsWith(a + " ") || a.startsWith(c + " ")) && Math.min(a.length, c.length) >= 10 && Math.min(a.split(" ").length, c.split(" ").length) >= 3));
  // a different volume number is a different book ("Writing with Light, Vol. 1" ≠ "Vol. 2"); so is a numbered omnibus
  const vol = volKey;
  const near = (e, b) => { if (vol(e.b.title) !== vol(b.title)) return false; const k = titleKey(b.title), f = fullKey(b.title); return pre(e.tk, k) || pre(e.fk, f) || pre(e.tk, f) || pre(e.fk, k); };
  for (const b0 of list) {
    const b = { links: [], sources: [], ...b0 };
    const vk = volKey(b.title);
    const tk = titleKey(b.title) + (vk ? "#v" + vk : "") + "|" + surname((b.authors || [])[0] || "");
    // same ISBN; same title + author; or a store listing without author whose title is the same book's (an edition
    // or a longer store title: "Grammar of the Shot Fifth Edition", "Save the Cat! The Last Book…")
    const noAu = !(b.authors || []).length;
    // … or the same author with a title that starts the other's ("The Five C's of Cinematography" and "The Five C's of
    // Cinematography Motion Picture Filming Techniques"), or the same full title as a canon book ("American
    // Cinematographer Manual 10TH Edition", edited by Michael Goi)
    const sur = surname((b.authors || [])[0] || "");
    const have = (b.isbn13 && byIsbn.get(b.isbn13)) || byTitle.get(tk) || seen.find((e) => (noAu || e.noAu) && near(e, b))?.b
      || seen.find((e) => !noAu && !e.noAu && sur && (e.b.authors || []).some((a) => surname(a) === sur) && near(e, b))?.b
      || seen.find((e) => (e.b.isCanonSeed || b.isCanonSeed) && !(e.b.isCanonSeed && b.isCanonSeed) && e.fk.split(" ").length >= 3 && e.fk === fullKey(b.title))?.b;
    // Two Essential Canon entries are two different books by definition (config/books-canon.json): never merge
    // them; an ISBN a lookup gave both stays with the first
    if (have && have.isCanonSeed && b.isCanonSeed) { const c = { ...b }; if (c.isbn13 && byIsbn.get(c.isbn13)) { c.isbn13 = null; c.coverUrl = null; } out.push(c); if (c.isbn13) byIsbn.set(c.isbn13, c); byTitle.set(tk, c); seen.push({ b: c, tk: titleKey(c.title), fk: fullKey(c.title), noAu: !(c.authors || []).length }); continue; }
    if (have) {
      // the book's own title (canon, publisher, an author's listing) wins over a store listing's ("… Fifth Edition")
      if (!(have.authors || []).length && (b.authors || []).length && b.title) { have.title = b.title; if (b.subtitle) have.subtitle = b.subtitle; }
      mergeInto(have, b); if (have.isbn13) byIsbn.set(have.isbn13, have); byTitle.set(titleKey(have.title) + (volKey(have.title) ? "#v" + volKey(have.title) : "") + "|" + surname((have.authors || [])[0] || ""), have);
      const e = seen.find((x) => x.b === have); if (e) e.noAu = !(have.authors || []).length;
      continue;
    }
    out.push(b); if (b.isbn13) byIsbn.set(b.isbn13, b); byTitle.set(tk, b); seen.push({ b, tk: titleKey(b.title), fk: fullKey(b.title), noAu });
  }
  // A book with authors also takes every other store listing of it (two store editions: "Cinematography: Third
  // Edition" and "Cinematography Theory and Practice … (4TH Edition)" both belong to Blain Brown's book)
  const gone = new Set();
  for (const e of seen) {
    if (e.noAu || gone.has(e.b)) continue;
    for (const o of seen) {
      if (o === e || !o.noAu || gone.has(o.b) || !near(e, o.b) || (o.b.isbn13 && e.b.isbn13 && o.b.isbn13 !== e.b.isbn13)) continue;
      mergeInto(e.b, o.b); gone.add(o.b);
    }
  }
  return out.filter((b) => !gone.has(b));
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
// The cinematographer's part when no source stated it (store listings, author sweeps): author or co-author when a
// matched name is among the authors, subject when the title names them; otherwise unknown (null)
function roleOf(b, dops) {
  if (!dops.length) return null;
  const keys = new Set(dops.map(nameKey)), au = (b.authors || []).map(nameKey);
  if (au.some((k) => keys.has(k))) return au.length > 1 ? "co-author" : "author";
  const t = " " + nameKey(b.title + " " + (b.subtitle || "")) + " ";
  return [...keys].some((k) => t.includes(" " + k + " ")) ? "subject" : null;
}
export function finalize(b, today) {
  const id = b.isbn13 || slugify(b.title + "-" + ((b.authors || [])[0] || b.publisher || ""));
  const text = [b.title, b.subtitle, (b.categories || []).join(" "), (b.description || "").slice(0, 300)].join(" ");
  const matchedDops = [...new Set(b.matchedDops || [])];
  const out = {
    id, isbn13: b.isbn13 || null, title: b.title, subtitle: b.subtitle || null, authors: cleanAuthors(b.authors), publisher: b.publisher || null,
    publishDate: b.publishDate || null, publishYear: null, sortDate: null, shelf: null, isNew: false, isCanon: !!b.isCanon, preorder: !!b.preorder,
    contributorRole: ROLES.includes(b.contributorRole) ? b.contributorRole : roleOf(b, matchedDops), catalog: !!b.catalog,
    topics: topicsOf(text, b.hint || [], matchedDops), matchedDops, description: b.description || null, whyItMatters: b.whyItMatters || null,
    pageCount: b.pageCount || null, coverUrl: https(b.coverUrl), links: (b.links || []).filter((l) => https(l.url)).map((l) => ({ label: l.label, url: https(l.url) })),
    pressLinks: b.pressLinks || [], sources: b.sources || [], enrichedAt: b.enrichedAt || null,
  };
  out.shelf = shelfOf({ ...out, forthcoming: !!b.forthcoming }, today);
  out.isNew = PUBLISHED.has(out.shelf) && isNewRelease(out, today);
  out.publishYear = out.publishDate ? +out.publishDate.slice(0, 4) : null;
  out.sortDate = !out.publishDate ? "9999-99-99" : (out.publishDate + "-00-00").slice(0, 10).replace(/^(\d{4})-(\d{2})-?$/, "$1-$2-00");
  return out;
}
