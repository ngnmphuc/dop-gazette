// Books tab (#books): weekly catalogue of cinematography, filmmaking and cinema books (.github/workflows/update-books.yml).
//   node scripts/fetch-books.mjs [--root dir] [--now ISO] [--out file] [--debug] [--force]
// Layers: 1A Shopify collection JSON (ASC Store, MACK, A24 Shop); 1B publisher catalogues (Routledge / Focal Press,
// Bloomsbury, Faber, Michael Wiese, Taschen: product links, then each product page's JSON-LD Book); 2 Google Books
// (key from GOOGLE_BOOKS_KEY or GOOGLE_BOOKS_API_KEY; discovery limited to whitelisted publishers, enrichment by
// ISBN or strict title + author) and Open Library (ISBN batch lookup, canon search); 3 Essential Canon
// (config/books-canon.json); 4 In the press (the news archive), de-duplication, shelves and topics.
// Every source is isolated: timeouts, a retry for network errors / 5xx / 429, polite delays, and a status line in
// meta.sources. Output: data/books.json, written only when scripts/validate-books.mjs accepts it (all canon entries
// present, not under half the previous count unless --force); otherwise the previous file is kept and exit is 1.
// Test hooks: BOOKS_BASE_<ID>=<url> replaces a source's origin (tests/test-books.mjs runs a mock server).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fromShopify, fromProductPage, productLinks, rssItems, fromGoogle, sameBook, dedupe, mergeInto, pressFor, finalize, whitelisted, PUBLISHER_WHITELIST, isbn13, parseDate, titleKey, surname, https, slugify } from "./lib/book-utils.mjs";
import { validateBooks } from "./validate-books.mjs";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const ROOT = path.resolve(opt("--root") || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const NOW = opt("--now") ? Date.parse(opt("--now")) : Date.now();
const OUT = path.resolve(ROOT, opt("--out") || "data/books.json");
const DEBUG = argv.includes("--debug"), FORCE = argv.includes("--force");
const today = new Date(NOW + 7 * 3600e3).toISOString().slice(0, 10); // Vietnam date, like the rest of the site
// The usual bot form (like feed-check.mjs): it names this site and links to it; no browser is imitated
const UA = "Mozilla/5.0 (compatible; DoPGazetteBooks/1.0; +https://github.com/ngnmphuc/dop-gazette)";
const KEY = process.env.GOOGLE_BOOKS_KEY || process.env.GOOGLE_BOOKS_API_KEY || "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);
const dbg = (...a) => { if (DEBUG) console.log("   ·", ...a); };
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const base = (id, url) => { const o = process.env["BOOKS_BASE_" + id.toUpperCase().replace(/-/g, "_")]; return o ? url.replace(/^https?:\/\/[^/]+/, o) : url; };

// One request: timeout, one retry for network errors, 5xx and 429 (after Retry-After ≤ 20 s or 4 s)
async function get(url, { json = false, timeout = 20000, head = false } = {}) {
  let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { method: head ? "HEAD" : "GET", headers: { "User-Agent": UA, Accept: json ? "application/json" : "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "Accept-Language": "en-GB,en;q=0.9" }, redirect: "follow", signal: AbortSignal.timeout(timeout) });
      if (r.status === 429 || r.status >= 500) { last = new Error("HTTP " + r.status); const ra = +r.headers.get("retry-after"); if (i === 0) { await sleep(ra > 0 && ra <= 20 ? ra * 1000 : 4000); continue; } throw last; }
      if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
      if (head) return true;
      return json ? await r.json() : await r.text();
    } catch (e) { last = e; if (e.status && e.status < 500) throw e; if (i === 0) await sleep(2000); }
  }
  throw last;
}
const SOURCES = [];
function status(id, name, s, count, note) { SOURCES.push({ id, name, status: s, count, note: note || "" }); log(`  ${s.padEnd(8)} ${name}: ${count} books${note ? " — " + note : ""}`); }

// ---------- Layer 1A: Shopify ----------
const SHOPIFY = [
  { id: "asc-store", name: "The ASC Store", base: "https://store.ascmag.com", coll: "books-videos", label: "ASC Store", publisher: null, opts: { noMagazines: true, noBundles: true }, topics: [] },
  { id: "mack", name: "MACK Books (Cinema)", base: "https://mackbooks.co.uk", coll: "cinema", label: "MACK", publisher: "MACK", opts: {}, topics: ["film-history-photobooks"] },
  { id: "a24-shop", name: "A24 Shop (Books)", base: "https://shop.a24films.com", coll: "books", label: "A24 Shop", publisher: "A24", opts: {}, topics: ["film-history-photobooks"] },
];
async function shopify(s) {
  const out = []; let page = 1, n = 0;
  try {
    for (; page <= 6; page++) {
      const j = await get(base(s.id, `${s.base}/collections/${s.coll}/products.json?limit=250&page=${page}`), { json: true });
      const P = (j && j.products) || [];
      n += P.length;
      for (const p of P) { const b = fromShopify(p, { ...s.opts, source: s.id, label: s.label, base: s.base, publisher: s.publisher, topics: s.topics }); if (b) out.push(b); else dbg(s.id, "not a book:", p.title); }
      if (P.length < 250) break;
      await sleep(1500);
    }
    status(s.id, s.name, out.length ? "ok" : "degraded", out.length, `${n} products read, ${n - out.length} merchandise left out`);
  } catch (e) { status(s.id, s.name, "error", 0, e.message); }
  return out;
}

// ---------- Layer 1B: publisher catalogues ----------
const PUBLISHERS = [
  { id: "routledge", name: "Routledge / Focal Press", url: "https://www.routledge.com/arts/filmmaking-and-postproduction/cinematography", re: /routledge\.com\/[^/]+\/[^/]+\/p\/book\/97[89]\d{10}$/, publisher: "Routledge", topics: ["cinematography-lighting"], max: 40, pages: false },
  { id: "bloomsbury", name: "Bloomsbury / BFI Publishing", url: "https://www.bloomsbury.com/uk/academic/film-media/", re: /bloomsbury\.com\/uk\/[^/]+-97[89]\d{10}\/?$/, publisher: "Bloomsbury", topics: [], max: 30, pages: true },
  { id: "faber", name: "Faber & Faber (Film)", url: "https://www.faber.co.uk/product-category/non-fiction/film/", re: /faber\.co\.uk\/product\/97[89]\d{10}-[^/]+\/?$/, publisher: "Faber & Faber", topics: [], max: 30, pages: true, mustHave: /product_cat-film\b|product-category\/non-fiction\/film\/["'][^>]*rel=["']tag/ },
  { id: "mwp", name: "Michael Wiese Productions", url: "https://mwp.com/shop/", feed: "https://mwp.com/shop/feed/", re: /mwp\.com\/product\/[^/]+\/?$/, publisher: "Michael Wiese Productions", topics: ["directing-craft"], max: 30, pages: true },
  { id: "taschen", name: "Taschen (Film)", url: "https://www.taschen.com/en/books/film/", re: /taschen\.com\/en\/books\/film\/\d+\/[^/]+\/?$/, publisher: "Taschen", topics: ["film-history-photobooks"], max: 30, pages: true },
];
async function publisher(s) {
  const out = [];
  try {
    const html = await get(base(s.id, s.url));
    let links = productLinks(html, s.url, s.re);
    if (s.feed) { try { const xml = await get(base(s.id, s.feed)); links = [...new Set([...rssItems(xml).map((x) => x.link.replace(/[?#].*$/, "")).filter((u) => s.re.test(u)), ...links])]; } catch (e) { dbg(s.id, "feed:", e.message); } }
    links = links.slice(0, s.max);
    dbg(s.id, links.length, "product links", links.slice(0, 3).join(" "));
    if (!links.length) { status(s.id, s.name, "degraded", 0, "no product links found on the catalogue page (markup changed?)"); return out; }
    let fail = 0, skipped = 0;
    for (const u of links) {
      if (!s.pages) { const isbn = isbn13((/97[89]\d{10}/.exec(u) || [])[0]); out.push({ title: null, isbn13: isbn, publisher: s.publisher, links: [{ label: "Publisher", url: u }], sources: [s.id], hint: s.topics, needsTitle: true }); continue; }
      await sleep(900);
      try {
        const page = await get(base(s.id, u));
        if (s.mustHave && !s.mustHave.test(page)) { skipped++; dbg(s.id, "not in the film category:", u); continue; }
        const b = fromProductPage(page, u, { source: s.id, publisher: s.publisher, topics: s.topics });
        if (b) out.push(b);
      } catch (e) { fail++; dbg(s.id, u, e.message); if (fail >= 4 && fail > out.length) break; }
    }
    status(s.id, s.name, fail && !out.length ? "error" : fail ? "degraded" : "ok", out.length, `${links.length} product links${fail ? `, ${fail} pages failed` : ""}${skipped ? `, ${skipped} outside the film category` : ""}`);
  } catch (e) { status(s.id, s.name, "error", 0, e.status === 403 ? "blocked (HTTP 403, bot protection)" : e.message); }
  return out;
}

// ---------- Layer 2: Google Books ----------
let gCalls = 0, gFail = 0, gLast = "";
async function google(q, max = 20) {
  if (!KEY) return null;
  if (gFail >= 3) return null; // quota or key problem: stop asking for this run
  await sleep(220); gCalls++;
  try {
    const j = await get(`${base("google-books", "https://www.googleapis.com")}/books/v1/volumes?q=${encodeURIComponent(q)}&orderBy=newest&showPreorders=true&printType=books&maxResults=${max}&key=${encodeURIComponent(KEY)}`, { json: true, timeout: 15000 });
    return (j.items || []).map(fromGoogle).filter(Boolean);
  } catch (e) { gFail++; gLast = e.message; return null; }
}
async function googleOne(q, max = 10) {
  if (!KEY || gFail >= 3) return null;
  await sleep(220); gCalls++;
  try { const j = await get(`${base("google-books", "https://www.googleapis.com")}/books/v1/volumes?q=${encodeURIComponent(q)}&printType=books&maxResults=${max}&key=${encodeURIComponent(KEY)}`, { json: true, timeout: 15000 }); return (j.items || []).map(fromGoogle).filter(Boolean); }
  catch (e) { gFail++; gLast = e.message; return null; }
}
const FILMISH = /cinematograph|film|cinema|movie|director|screen|camera|lighting|lens|hollywood|documentar/i;
async function googleDiscovery() {
  if (!KEY) { status("google-books", "Google Books (discovery)", "error", 0, "no API key (secret GOOGLE_BOOKS_KEY)"); return []; }
  const out = [];
  // Keyword + publisher: Google's subject labels ("Performing Arts / Film / …") rarely match subject:cinematography
  for (const p of PUBLISHER_WHITELIST) for (const subj of ["cinematography", "filmmaking"]) {
    const L = await google(`${subj} inpublisher:"${p}"`, 20);
    dbg("google discovery", subj, p, L ? L.length + " results" : "failed", L && L[0] ? `first: ${L[0].title} (${L[0].publisher}, ${L[0].publishDate})` : "");
    if (!L) continue;
    for (const b of L) {
      if (!whitelisted(b.publisher) || !(b.authors || []).length) continue;
      if (!FILMISH.test([b.title, b.subtitle, (b.categories || []).join(" ")].join(" "))) continue;
      b.sources = ["google-books"]; out.push(b);
    }
  }
  status("google-books", "Google Books (discovery)", gFail && !out.length ? "error" : gFail ? "degraded" : "ok", out.length, `${gCalls} requests${gFail ? `, ${gFail} failed (${gLast})` : ""}`);
  return out;
}

// ---------- Layer 2: Open Library ----------
async function openLibraryIsbn(isbns) {
  const res = {}; let fail = 0;
  for (let i = 0; i < isbns.length; i += 40) {
    const keys = isbns.slice(i, i + 40).map((x) => "ISBN:" + x).join(",");
    try { Object.assign(res, await get(`${base("open-library", "https://openlibrary.org")}/api/books?bibkeys=${keys}&format=json&jscmd=data`, { json: true })); }
    catch (e) { fail++; dbg("open library", e.message); }
    await sleep(1200);
  }
  return { res, fail };
}
async function openLibrarySearch(b) {
  const q = `title=${encodeURIComponent(b.title)}${b.authors && b.authors[0] ? "&author=" + encodeURIComponent(b.authors[0]) : ""}&limit=5&fields=key,title,author_name,isbn,cover_i,first_publish_year,number_of_pages_median`;
  await sleep(1200);
  const j = await get(`${base("open-library", "https://openlibrary.org")}/search.json?${q}`, { json: true });
  return (j.docs || []).find((d) => sameBook(b, { title: d.title, authors: d.author_name || [] })) || null;
}

// ---------- run ----------
log(`Books ${new Date(NOW).toISOString()} (today ${today}, Google Books ${KEY ? "with key" : "without key"})`);
const prev = rd(OUT, null);
const prevBooks = new Map(((prev && Array.isArray(prev.books) && prev.meta) ? prev.books : []).map((b) => [b.id, b]));
const canonCfg = rd(path.join(ROOT, "config/books-canon.json"), { books: [] }).books || [];

let raw = [];
for (const s of SHOPIFY) raw.push(...(await shopify(s)));
for (const s of PUBLISHERS) raw.push(...(await publisher(s)));
raw.push(...(await googleDiscovery()));
for (const c of canonCfg) raw.push({ title: c.title, subtitle: null, authors: c.authors || [], publisher: null, publishDate: null, isbn13: null, isCanon: true, isCanonSeed: true, whyItMatters: c.whyItMatters || null, description: null, coverUrl: null, links: [], sources: ["canon"], hint: c.topics || [] });

// Reuse what an earlier run verified (ISBN, cover, pages, description) for books still listed: saves the quota
const cacheKey = (b) => b.isbn13 || titleKey(b.title || "") + "|" + surname((b.authors || [])[0] || "");
const prevByKey = new Map([...prevBooks.values()].map((b) => [cacheKey(b), b]));
for (const b of raw) {
  const p = (b.isbn13 && prevBooks.get(b.isbn13)) || prevByKey.get(cacheKey(b));
  if (p && p.enrichedAt && Date.parse(p.enrichedAt) > NOW - 60 * 864e5) {
    for (const f of ["isbn13", "pageCount", "coverUrl", "description", "subtitle", "publishDate"]) if (b[f] == null && p[f] != null) b[f] = p[f];
    if (!(b.authors || []).length && (p.authors || []).length) b.authors = p.authors;
    if (!b.title && p.title) { b.title = p.title; b.needsTitle = false; }
    b.enrichedAt = p.enrichedAt; b.cached = true;
  }
}

// Enrichment: ISBN first (Google, then Open Library batch), else strict title + author (Google, then Open Library)
let enriched = 0, olHits = 0;
for (const b of raw) {
  if (b.cached && b.title && b.isbn13 && b.coverUrl) continue;
  let g = null;
  if (b.isbn13) g = ((await googleOne(`isbn:${b.isbn13}`, 3)) || [])[0] || null;
  else if (b.title && KEY) { const L = (await googleOne(`intitle:"${b.title.replace(/:.*$/, "")}"${b.authors && b.authors[0] ? ` inauthor:"${surname(b.authors[0])}"` : ""}`, 10)) || []; g = L.find((x) => sameBook(b, x) && x.isbn13) || null; }
  if (g) { if (!b.title) b.title = g.title; mergeInto(b, { ...g, links: g.links, sources: ["google-books"] }); b.needsTitle = false; b.enrichedAt = new Date(NOW).toISOString(); enriched++; }
}
const isbns = [...new Set(raw.map((b) => b.isbn13).filter(Boolean))];
const ol = await openLibraryIsbn(isbns);
for (const b of raw) {
  const d = b.isbn13 && ol.res["ISBN:" + b.isbn13];
  if (!d) continue;
  olHits++;
  if (!b.title && d.title) { b.title = d.title; b.needsTitle = false; }
  mergeInto(b, {
    subtitle: d.subtitle || null, authors: (d.authors || []).map((a) => a.name).filter(Boolean), publisher: (d.publishers || [])[0] && d.publishers[0].name || null,
    publishDate: parseDate(d.publish_date), pageCount: d.number_of_pages || null, isbn13: b.isbn13, description: null,
    coverUrl: d.cover && https(d.cover.large || d.cover.medium) || null, links: [{ label: "Open Library", url: https(d.url) }].filter((l) => l.url), sources: ["open-library"],
  });
  b.enrichedAt = b.enrichedAt || new Date(NOW).toISOString();
}
// Canon books still without an ISBN: Open Library search (strict title + author match)
let olSearch = 0, olSearchFail = 0;
for (const b of raw.filter((x) => x.isCanon && !x.isbn13)) {
  try {
    const d = await openLibrarySearch(b); olSearch++;
    if (!d) continue;
    const isbn = (d.isbn || []).map(isbn13).find(Boolean) || null;
    mergeInto(b, { isbn13: isbn, pageCount: d.number_of_pages_median || null, coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null, links: [{ label: "Open Library", url: `https://openlibrary.org${d.key}` }], sources: ["open-library"] });
    b.enrichedAt = new Date(NOW).toISOString();
  } catch (e) { olSearchFail++; dbg("open library search", b.title, e.message); }
}
status("open-library", "Open Library", ol.fail && !olHits ? "error" : ol.fail || olSearchFail ? "degraded" : "ok", olHits + olSearch, `${isbns.length} ISBNs looked up, ${olHits} found; ${olSearch} canon searches${olSearchFail ? `, ${olSearchFail} failed` : ""}`);
if (KEY) status("google-books-enrich", "Google Books (enrichment)", gFail >= 3 ? "degraded" : "ok", enriched, `${gCalls} requests in all${gFail ? `, ${gFail} failed (${gLast})` : ""}`);

// Catalogue entries with no title left (Routledge links never confirmed by an API) are dropped: nothing to show
const dropped = raw.filter((b) => !b.title).length;
raw = raw.filter((b) => b.title);
if (dropped) log(`  ${dropped} catalogue links without a confirmed title left out`);

// Layer 4: in the press (the news archive: cinematography and film press day files)
const stories = [];
for (const dir of ["data/feed/days", "data/film/days"]) {
  let files = []; try { files = fs.readdirSync(path.join(ROOT, dir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)); } catch {}
  for (const f of files) for (const x of rd(path.join(ROOT, dir, f), [])) if (x && x.t && x.u) stories.push({ t: x.te || x.t, x: x.xe || x.x || "", s: x.s, u: x.u, p: x.p || x.at });
}
let books = dedupe(raw).map((b) => { b.pressLinks = pressFor(b, stories); return finalize(b, today); });
// Two books with the same id (two editions merged under one title): keep the first
// (an Essential Canon book is never dropped this way: it takes a title-based id instead)
const seen = new Set();
books = books.filter((b) => {
  if (!seen.has(b.id)) return seen.add(b.id);
  if (!b.isCanon) return false;
  b.id = slugify(b.title + " " + (b.authors[0] || "")); b.isbn13 = null;
  return !seen.has(b.id) && seen.add(b.id);
});
const missing = canonCfg.filter((c) => !books.some((b) => b.isCanon && titleKey(b.title) === titleKey(c.title)));
if (missing.length) log("  Essential Canon missing: " + missing.map((c) => c.title).join("; "));
const order = { upcoming: 0, new_release: 1, canon: 2, catalog: 3 };
books.sort((a, b) => order[a.shelf] - order[b.shelf] || String(a.publishDate || "9999").localeCompare(String(b.publishDate || "9999")) || a.title.localeCompare(b.title));

const out = {
  meta: {
    generatedAt: new Date(NOW).toISOString().replace(/\.\d+Z$/, "Z"), today,
    totalBooks: books.length, upcomingCount: books.filter((b) => b.shelf === "upcoming").length,
    newReleasesCount: books.filter((b) => b.shelf === "new_release").length, canonCount: books.filter((b) => b.isCanon).length,
    pressCount: books.reduce((n, b) => n + b.pressLinks.length, 0), sources: SOURCES,
  },
  books,
};
const v = validateBooks(out, { canon: canonCfg.length, prevTotal: prev && prev.meta ? prev.meta.totalBooks : 0, prevNonCanon: prev && prev.meta && Array.isArray(prev.books) ? prev.books.filter((b) => !b.isCanon).length : 0, force: FORCE });
if (DEBUG) for (const b of books.filter((x) => x.shelf === "upcoming" || x.shelf === "new_release").slice(0, 45)) dbg("book", b.shelf, b.publishDate, "|", b.title, "|", b.authors.join(", "), "|", b.publisher, "|", b.sources.join("+"), b.coverUrl ? "cover" : "no cover");
log(`Books: ${out.meta.totalBooks} (${out.meta.upcomingCount} coming soon, ${out.meta.newReleasesCount} new releases, ${out.meta.canonCount} canon, ${out.meta.pressCount} press links)`);
if (!v.ok) { log("Not written: " + v.errors.join("; ")); process.exit(1); }
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT + ".tmp", JSON.stringify(out));
fs.renameSync(OUT + ".tmp", OUT);
log("Written " + path.relative(ROOT, OUT));
