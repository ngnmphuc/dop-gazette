// Books tab (#books): weekly catalogue of cinematography, filmmaking and cinema books (.github/workflows/update-books.yml).
//   node scripts/fetch-books.mjs [--root dir] [--now ISO] [--out file] [--debug] [--force]
// Layers: 1A Shopify collection JSON (ASC Store, MACK; A24 Shop dropped on 11 Dec 2026: nearly all screenplay books; Damiani's whole catalogue behind a cinema / DoP gate); 1B publisher catalogues (Routledge / Focal Press,
// Bloomsbury, Faber, Michael Wiese, Taschen: product links, then each product page's JSON-LD Book); 2 Google Books
// (key from GOOGLE_BOOKS_KEY or GOOGLE_BOOKS_API_KEY; discovery limited to whitelisted publishers, enrichment by
// ISBN or strict title + author) and Open Library (ISBN batch lookup, canon search); 3 Essential Canon
// (config/books-canon.json); 2b Google Books author sweep over the cinematographer roster (Watchlist +
// config/dop-authors.json; cursor data/books-state.json); 2c config/books-upcoming.json (manual safety net);
// 4 In the press (the news archive), de-duplication, screenplay editions out, shelves, topics, matchedDops.
// Every source is isolated: timeouts, a retry for network errors / 5xx / 429, polite delays, and a status line in
// meta.sources. Output: data/books.json, written only when scripts/validate-books.mjs accepts it (all canon entries
// present, not under half the previous count unless --force); otherwise the previous file is kept and exit is 1.
// Test hooks: BOOKS_BASE_<ID>=<url> replaces a source's origin (tests/test-books.mjs runs a mock server).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyExact, foldRepeats, leftOut, visualBook, discoveryReject, discoveryBare, sameWork, otherEdition, volKey, mixedLinks, normalizeListings, fromShopify, fromProductPage, productLinks, rssItems, fromGoogle, sameBook, dedupe, mergeInto, pressFor, finalize, whitelisted, PUBLISHER_WHITELIST, isbn13, parseDate, titleKey, surname, https, slugify, damianiDetails, stripTags, isScreenplay, lowContent, reputable, filmRelevant, authorWorkRelevant, PUBLISHED, fromCrossref, trusted, printFirst, stripDiacritics, relevantBook, sameTitle, collectionTest } from "./lib/book-utils.mjs";
import { buildRoster, dopOfAuthor, dopsInText, textWords, byDop } from "./lib/dop-names.mjs";
import { biblioSections, parseBiblioHtml, bookRadar, fromArchive } from "./lib/biblio.mjs";
import { SPARQL, resolveQuery, resolveRows, worksQuery, worksRows, WORK_RELS } from "./lib/wikidata.mjs";
import { validateBooks } from "./validate-books.mjs";
import { norm } from "./lib/util.mjs";
import { screenBooks } from "./lib/book-screen.mjs";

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

// One request: timeout; retries (default one) for network errors, 5xx and 429 with exponential backoff (Retry-After
// when it is ≤ 20 s, else 4 s, 8 s, 16 s…; BOOKS_BACKOFF_MS scales it down in tests)
const BACKOFF = +(process.env.BOOKS_BACKOFF_MS || 4000);
async function get(url, { json = false, timeout = 20000, head = false, tries = 2, ua = UA } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    const more = i < tries - 1;
    try {
      const r = await fetch(url, { method: head ? "HEAD" : "GET", headers: { "User-Agent": ua, Accept: json ? "application/json" : "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "Accept-Language": "en-GB,en;q=0.9" }, redirect: "follow", signal: AbortSignal.timeout(timeout) });
      if (r.status === 429 || r.status >= 500) { last = new Error("HTTP " + r.status); last.status = r.status; const ra = +r.headers.get("retry-after"); if (more) { await sleep(ra > 0 && ra <= 20 ? ra * 1000 : BACKOFF * 2 ** i); continue; } try { const m = /"message":\s*"([^"]{0,200})/.exec(await r.text()); if (m) last.message += ": " + m[1]; } catch {} throw last; }
      if (!r.ok) { let why = ""; if (r.status === 400) { try { why = ": " + (await r.text()).replace(/\s+/g, " ").slice(0, 160); } catch {} } const e = new Error("HTTP " + r.status + why); e.status = r.status; throw e; }
      if (head) return true;
      return json ? await r.json() : await r.text();
    } catch (e) { last = e; if (e.status && e.status < 500 && e.status !== 429) throw e; if (e.status === 429 || e.status >= 500) { if (!more) throw e; continue; } if (more) await sleep(BACKOFF / 2); }
  }
  throw last;
}
const SOURCES = [];
function status(id, name, s, count, note) { SOURCES.push({ id, name, status: s, count, note: note || "" }); log(`  ${s.padEnd(8)} ${name}: ${count} books${note ? " — " + note : ""}`); }

// ---------- Layer 1A: Shopify ----------
const SHOPIFY = [
  { id: "asc-store", name: "The ASC Store", base: "https://store.ascmag.com", coll: "books-videos", label: "ASC Store", publisher: null, opts: { noMagazines: true, noBundles: true }, topics: [] },
  { id: "mack", name: "MACK Books (Cinema)", base: "https://mackbooks.co.uk", coll: "cinema", label: "MACK", publisher: "MACK", opts: {}, topics: [] },
  // Duclos Lenses sells cinematography books beside lenses: its "books" collection, books only (requireBookish)
  { id: "duclos", name: "Duclos Lenses (books)", base: "https://www.ducloslenses.com", coll: "books", label: "Duclos Lenses", publisher: null, opts: { noBundles: true, requireBookish: true }, topics: ["cinematography"], timeout: 15000 },
];
// Damiani publishes art, fashion and photography books: a product enters only when it names a cinematographer of the
// roster (title, tags, description) or speaks of cinema; its product page then gives ISBN, pages and season
// Without a roster name: a cinema word in the title or tags, or an explicit film-set phrase in the description (a
// passing "filmmaker" or "cinema" in the description of a fashion or travel book is not enough: 11 Dec 2026 run)
// ("film" alone counts in a title, not in tags: Damiani tags analogue photography "film")
const CINEMA_TITLE = /\bcinema\b|\bcinematograph|\bfilm stills\b|\bmovies?\b|\bfilms?\b|\bhollywood\b|\bon set\b/i;
const CINEMA_TAG = /\bcinema\b|\bcinematograph|\bfilm stills\b|\bmovies?\b|\bhollywood\b|\bfilmmak/i;
const CINEMA_BODY = /\bcinematographer\b|director of photography|\bfilm stills\b|\bstills photographer\b|\bon (the )?set of\b|behind the scenes of (the )?film/i;
const DAMIANI = { id: "damiani", name: "Damiani Books (cinema & DoP gate)", base: "https://www.damianibooks.com", label: "Damiani", publisher: "Damiani" };
async function damiani(roster) {
  const s = DAMIANI, out = []; let n = 0, fail = 0;
  try {
    for (let page = 1; page <= 12; page++) {
      const j = await get(base(s.id, `${s.base}/products.json?limit=250&page=${page}`), { json: true });
      const P = (j && j.products) || []; n += P.length;
      for (const p of P) {
        const b = fromShopify(p, { source: s.id, label: s.label, base: s.base, publisher: s.publisher, noBundles: false });
        if (!b) continue;
        const body = stripTags(p.body_html || ""), text = [p.title, b.tags.join(" "), body].join(" ");
        const dops = dopsInText(roster, text);
        const why = dops.length ? "DoP " + dops.map((d) => d.name).join(", ") : CINEMA_TITLE.test(p.title) ? "title" : CINEMA_TAG.test(b.tags.join(" ")) ? "tags " + b.tags.join("/") : CINEMA_BODY.test(body) ? "description: " + CINEMA_BODY.exec(body)[0] : "";
        if (!why) continue;
        dbg(s.id, "gate:", p.title, "←", why);
        b.edition = /\|\s*(collector|copia firmata|signed|limited|edizione)/i.test(p.title);
        b.matchedDops = dops.map((d) => d.name);
        // The cinematographer is the author when the title names them or the text says the book is by them
        b.authors = dops.filter((d) => d.re.test(textWords(p.title)) || byDop(d, text)).map((d) => d.name);
        out.push(b);
      }
      if (P.length < 250) break;
      await sleep(1500);
    }
    // A collector's / signed edition of a book also listed on its own is the same book: the main listing is kept (its
    // ISBN is the book's)
    const mains = new Set(out.filter((b) => !b.edition).map((b) => titleKey(b.title)));
    for (let i = out.length - 1; i >= 0; i--) if (out[i].edition && mains.has(titleKey(out[i].title))) out.splice(i, 1);
    // The product page: ISBN, pages, season (only for the few books that passed the gate)
    for (const b of out) {
      await sleep(900);
      try { const d = damianiDetails(await get(base(s.id, b.links[0].url))); for (const f of ["isbn13", "pageCount", "publishDate"]) if (d[f] != null && b[f] == null) b[f] = d[f]; dbg(s.id, b.title, JSON.stringify(d), b.matchedDops.join(", ")); }
      catch (e) { fail++; dbg(s.id, b.links[0].url, e.message); }
    }
    status(s.id, s.name, fail && !out.length ? "error" : fail ? "degraded" : "ok", out.length, `${n} products read, ${out.length} name a cinematographer or cinema${fail ? `, ${fail} product pages failed` : ""}`);
  } catch (e) { status(s.id, s.name, "error", 0, e.status === 403 ? "blocked (HTTP 403, bot protection)" : e.message); }
  return out;
}
async function shopify(s) {
  const out = []; let page = 1, n = 0;
  try {
    for (; page <= 6; page++) {
      const j = await get(base(s.id, `${s.base}/collections/${s.coll}/products.json?limit=250&page=${page}`), { json: true, timeout: s.timeout || 20000 });
      const P = (j && j.products) || [];
      n += P.length;
      for (const p of P) { const b = fromShopify(p, { ...s.opts, source: s.id, label: s.label, base: s.base, publisher: s.publisher, topics: s.topics }); if (b) out.push(b); else dbg(s.id, "not a book:", p.title); }
      if (P.length < 250) break;
      await sleep(1500);
    }
    status(s.id, s.name, out.length ? "ok" : "degraded", out.length, `${n} products read, ${n - out.length} merchandise left out`);
  } catch (e) { status(s.id, s.name, "error", 0, e.status === 403 ? "blocked (HTTP 403, bot protection)" : e.message); }
  return out;
}

// ---------- Layer 1B: publisher catalogues ----------
// Routledge / Focal Press and Bloomsbury pages sit behind bot protection (WAF): never scraped since 12 Dec 2026;
// their books come from Crossref (Layer 2d) by DOI prefix and keyword
const PUBLISHERS = [
  { id: "faber", name: "Faber & Faber (Film)", url: "https://www.faber.co.uk/product-category/non-fiction/film/", re: /faber\.co\.uk\/product\/97[89]\d{10}-[^/]+\/?$/, publisher: "Faber & Faber", topics: [], max: 30, pages: true, mustHave: /product_cat-film\b|product-category\/non-fiction\/film\/["'][^>]*rel=["']tag/ },
  { id: "mwp", name: "Michael Wiese Productions", url: "https://mwp.com/shop/", feed: "https://mwp.com/shop/feed/", re: /mwp\.com\/product\/[^/]+\/?$/, publisher: "Michael Wiese Productions", topics: [], max: 30, pages: true },
  { id: "taschen", name: "Taschen (Film)", url: "https://www.taschen.com/en/books/film/", re: /taschen\.com\/en\/books\/film\/\d+\/[^/]+\/?$/, publisher: "Taschen", topics: [], max: 30, pages: true },
];
const LITERARY = /\b(novels?|poems?|poetry|short stories|writer['’]s work|collected (poems|writings|works)|members edition|modern classic|signed and numbered)\b/i;
const SCREEN_WORD = /\b(films?|cinema|cinematic|movies?|hollywood|directors?|filmmak\w*|screen\w*|television|tv|series|documentar\w*|editing|oscars?)\b/i;
function literary(b) { const t = [b.title, b.subtitle, b.description].filter(Boolean).join(" "); return LITERARY.test(t) && !SCREEN_WORD.test(t); }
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
        // a publisher's film shelf also holds novels and poetry tied to a film or a film person (Faber, 12 Dec 2026:
        // "The Collected Harauld Hughes", "Normal People (Members Edition)"): left out unless a screen word says otherwise
        if (b && literary(b)) { skipped++; dbg(s.id, "literary, not a film book:", b.title); continue; }
        if (b) out.push(b);
      } catch (e) { fail++; dbg(s.id, u, e.message); if (fail >= 4 && fail > out.length) break; }
    }
    status(s.id, s.name, fail && !out.length ? "error" : fail ? "degraded" : "ok", out.length, `${links.length} product links${fail ? `, ${fail} pages failed` : ""}${skipped ? `, ${skipped} outside the film category` : ""}`);
  } catch (e) { status(s.id, s.name, "error", 0, e.status === 403 ? "blocked (HTTP 403, bot protection)" : e.message); }
  return out;
}

// ---------- Layer 2: Google Books ----------
let gCalls = 0, gFail = 0, gLast = "";
const GB_GAP = +(process.env.BOOKS_GB_GAP_MS || 350); // polite pacing between Google Books requests
async function google(q, max = 20) {
  if (!KEY) return null;
  if (gFail >= 3) return null; // quota or key problem: stop asking for this run
  await sleep(GB_GAP); gCalls++;
  try {
    const j = await get(`${base("google-books", "https://www.googleapis.com")}/books/v1/volumes?q=${encodeURIComponent(q)}&orderBy=newest&showPreorders=true&printType=books&maxResults=${max}&key=${encodeURIComponent(KEY)}`, { json: true, timeout: 15000, tries: 3 });
    return (j.items || []).map(fromGoogle).filter(Boolean);
  } catch (e) { gFail++; gLast = e.message; return null; }
}
async function googleOne(q, max = 10) {
  if (!KEY || gFail >= 3) return null;
  await sleep(GB_GAP); gCalls++;
  try { const j = await get(`${base("google-books", "https://www.googleapis.com")}/books/v1/volumes?q=${encodeURIComponent(q)}&printType=books&maxResults=${max}&key=${encodeURIComponent(KEY)}`, { json: true, timeout: 15000, tries: 3 }); return (j.items || []).map(fromGoogle).filter(Boolean); }
  catch (e) { gFail++; gLast = e.message; return null; }
}
// First call on the day's quota (12 Dec 2026): forthcoming and new craft editions (pre-orders included), from the
// trusted publishers, before discovery and the author sweeps spend it
const GB_FORTHCOMING = ["intitle:cinematography", "intitle:cinematographer", "intitle:filmmaking", "subject:cinematography", "intitle:lighting film", "intitle:cinematography edition", "intitle:film history", "intitle:film theory", "intitle:production design film", "intitle:photographic lighting",
  // light, composition, color, perspective, visual storytelling: the visual craft, whether or not the book says film
  "intitle:\"director of photography\"", "intitle:lighting subject:photography", "intitle:composition subject:photography", "intitle:light subject:photography", "intitle:\"visual storytelling\"", "intitle:\"color theory\"", "intitle:\"color and light\"", "intitle:storyboarding", "intitle:perspective subject:art", "intitle:\"light and shadow\"", "intitle:\"revised edition\" cinematography", "intitle:\"new edition\" filmmaking"];
// Art, photography and design presses whose books on light, composition and color belong here
const normT = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const VISUAL_PRESS = /design studio press|rocky nook|watson-?guptill|3d ?total|andrews mcmeel|laurence king|amphoto|ilex|quarto|rockport|dover|peachpit|new riders|silman-james|yale university|thames|phaidon|prestel|rizzoli|abrams|chronicle|aperture|tarcher|penguin|ten speed|bloomsbury|octopus|david (?:&|and) charles|north light|monacelli|crowood|gestalten|hatje|steidl|princeton/i;
const goodPress = (b) => trusted(b.publisher) || whitelisted(b.publisher) || visualBook(b) && VISUAL_PRESS.test(b.publisher || "");
async function googleForthcoming() {
  if (!KEY) return [];
  const out = []; const before = gCalls;
  for (const q of GB_FORTHCOMING) {
    const L = await google(q, 40);
    if (!L) continue;
    for (const b of L) {
      if (!(b.authors || []).length || !goodPress(b) || !filmRelevant(b) || lowContent(b) || isScreenplay(b)) continue;
      // forthcoming, or out within the last twelve months
      if (!b.publishDate || b.publishDate.slice(0, 7) < String(+today.slice(0, 4) - 1) + today.slice(4, 7)) continue;
      b.sources = ["google-books"]; out.push(b);
    }
  }
  status("google-books-forthcoming", "Google Books (forthcoming and new craft editions)", gFail && !out.length ? "error" : gFail ? "degraded" : "ok", out.length, `${gCalls - before} requests${gFail ? `, failed: ${gLast}` : ""}`);
  return out;
}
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
      if (!filmRelevant(b) || lowContent(b) || isScreenplay(b)) continue;
      b.sources = ["google-books"]; out.push(b);
    }
  }
  // the standing books of the visual craft, by relevance rather than date
  for (const s of ["photographic lighting techniques", "lighting for photography book", "composition in photography", "pictorial composition", "color theory for artists", "color and light painting", "perspective drawing", "visual storytelling", "storyboarding film", "light and shadow photography"]) {
    for (const b of (await googleOne(s, 30)) || []) {
      if (!(b.authors || []).length || !visualBook(b) || !goodPress(b) || lowContent(b)) continue;
      b.sources = ["google-books"]; out.push(b);
    }
  }
  status("google-books", "Google Books (discovery)", gFail && !out.length ? "error" : gFail ? "degraded" : "ok", out.length, `${gCalls} requests${gFail ? `, ${gFail} failed (${gLast})` : ""}`);
  return out;
}

// ---------- Layer 2c: the visual craft in Open Library (24 Dec 2026) ----------
// Lighting, composition, color and perspective: the books cinematographers learn from that never say "film". No key and
// no daily quota, unlike Google Books. Kept: a title of the visual craft from an art, photography or film press.
async function visualLayer() {
  const out = []; let fail = 0, seen = new Set();
  for (const q of ["photographic lighting", "portrait lighting photography", "composition photography", "pictorial composition", "color theory artists", "interaction of color", "color and light painter", "perspective drawing artists", "visual storytelling", "storyboarding", "photographer's eye", "light and shadow drawing"]) {
    await sleep(+(process.env.BOOKS_OL_GAP_MS || 1000));
    try {
      const j = await get(`${base("open-library", "https://openlibrary.org")}/search.json?title=${encodeURIComponent(q)}&language=eng&limit=60&sort=editions&fields=key,title,subtitle,author_name,first_publish_year,publisher,subject,cover_i,number_of_pages_median,edition_count`, { json: true, timeout: 25000 });
      for (const w of j.docs || []) {
        const press = (w.publisher || []).find((p) => VISUAL_PRESS.test(p) || trusted(p) || whitelisted(p));
        const b = { title: w.title, subtitle: w.subtitle || null, authors: (w.author_name || []).slice(0, 4), publisher: press || null, publishDate: w.first_publish_year ? String(w.first_publish_year) : null, preorder: false, isbn13: null, description: null, pageCount: w.number_of_pages_median || null, coverUrl: w.cover_i ? `https://covers.openlibrary.org/b/id/${w.cover_i}-L.jpg` : null, categories: (w.subject || []).slice(0, 12), links: [{ label: "Open Library", url: `https://openlibrary.org${w.key}` }], sources: ["open-library"], matchedDops: [] };
        if (!press || !b.coverUrl || !b.authors.length || (w.edition_count || 1) < 2 || seen.has(w.key) || !visualBook(b) || lowContent(b) || isScreenplay(b)) continue;
        seen.add(w.key); out.push(b);
      }
    } catch (e) { fail++; dbg("visual craft:", q, e.message); if (fail >= 3) break; }
  }
  status("open-library-visual", "Open Library (lighting, composition, color)", fail && !out.length ? "error" : fail ? "degraded" : "ok", out.length, fail ? `${fail} searches failed` : "");
  return out;
}

// ---------- Layer 2d: Crossref (12 Dec 2026) ----------
// Routledge, Focal Press (DOI prefix 10.4324, publisher "Informa UK Limited") and Bloomsbury (10.5040) register every
// monograph with Crossref, forthcoming ones included, long before Google Books lists them; their own sites sit behind
// bot protection and are never scraped. Two passes: keywords (books, monographs, edited books of any publisher, kept
// only from a trusted publisher with a craft title) and a publisher prefix radar (the two prefixes since 2024).
// Polite pool: mailto from CROSSREF_MAILTO when it is set (never written in the repo); about one request a second.
const CR = "https://api.crossref.org/works";
const CR_TYPES = "type:book,type:monograph,type:edited-book";
const CR_MAILTO = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(process.env.CROSSREF_MAILTO || "") ? process.env.CROSSREF_MAILTO : "";
const CR_UA = CR_MAILTO ? UA.replace(/\)$/, `; mailto:${CR_MAILTO})`) : UA;
const CR_KEYWORDS = [
  // cinematography
  "cinematography", "cinematographer", "director of photography", "film lighting", "lighting for film and television", "camera movement film",
  "lenses cinematography", "visual storytelling film", "color grading film", "colour grading", "aspect ratio cinema", "shot composition film",
  "photographic lighting", "photographic composition", "colour theory", "film composition", "cinematic composition", "production design film", "art direction film", "film aesthetics",
  "film history", "film theory", "film criticism", "world cinema", "film noir",
  // filmmaking
  "filmmaking", "film directing", "film production", "film editing", "documentary filmmaking", "virtual production", "independent film production",
  "screenwriting", "sound design film",
];
const CR_PREFIXES = ["10.4324", "10.5040"];
// Crossref matches whole words: "cinematographer" does not find "The Cinematographer’s Canvas" (curly apostrophe), so
// the radar also reads the newest film titles of each prefix page by page ("film": 4 pages of 100)
const CR_RADAR = [["film", 4], ["cinematography", 1], ["cinematographer", 1], ["filmmaking", 1], ["lighting", 1], ["camera", 1], ["framing", 1], ["aspect ratios", 1], ["directing", 1], ["editing", 1]];
const CR_MAX = +(process.env.BOOKS_CROSSREF_MAX || 70);
async function crossrefLayer() {
  const out = [], seenDoi = new Set(); let calls = 0, fail = 0, last = "", items = 0, offTopic = 0, untrusted = 0;
  const q = (params) => `${base("crossref", CR)}?${new URLSearchParams({ ...params, rows: "100", ...(CR_MAILTO ? { mailto: CR_MAILTO } : {}) })}`;
  const queries = [
    // keywords: books since 2010 (older classics come from the canon and the bibliographies)
    ...CR_KEYWORDS.map((k) => ({ label: k, url: q({ "query.bibliographic": k, filter: `${CR_TYPES},from-pub-date:2010-01-01` }) })),
    // the radar: newest first, words a title uses ("cinematographer's", "lighting", "camera") as well as the subjects
    ...CR_PREFIXES.flatMap((p) => CR_RADAR.flatMap(([k, pages]) => Array.from({ length: pages }, (_, i) => ({ label: `prefix ${p} ${k}${i ? " p" + (i + 1) : ""}`, url: q({ "query.bibliographic": k, filter: `prefix:${p},${CR_TYPES},from-pub-date:2024-01-01`, sort: "published", order: "desc", ...(i ? { offset: String(i * 100) } : {}) }) })))),
  ].slice(0, CR_MAX);
  for (const x of queries) {
    if (fail >= 4 && fail > calls / 2) break; // the API is down for this run
    await sleep(+(process.env.BOOKS_CROSSREF_GAP_MS || 1000)); calls++;
    let j; try { j = await get(x.url, { json: true, timeout: 30000, tries: 4, ua: CR_UA }); } catch (e) { fail++; last = e.message; dbg("crossref", x.label, e.message); continue; }
    const L = (j && j.message && j.message.items) || [];
    items += L.length;
    for (const it of L) {
      if (!/^(book|monograph|edited-book)$/.test(it.type || "book")) continue;
      const b = fromCrossref(it); if (!b || !b.doi || seenDoi.has(b.doi.toLowerCase())) continue;
      if (!trusted(b.publisher)) { untrusted++; continue; }
      if (!filmRelevant(b) || lowContent(b) || isScreenplay(b)) { offTopic++; dbg("crossref off topic:", b.title, "|", b.publisher); continue; }
      seenDoi.add(b.doi.toLowerCase());
      dbg("crossref", x.label, "→", b.title, "|", b.authors.join(", "), "|", b.publisher, b.publishDate, b.isbns.join(" "));
      out.push(b);
    }
  }
  status("crossref", "Crossref (Routledge, Focal Press, Bloomsbury… monographs)", fail && !out.length ? "error" : fail ? "degraded" : "ok", out.length,
    `${calls} queries, ${items} records; kept trusted publishers with a craft title (${untrusted} other publishers, ${offTopic} off topic left out)${CR_MAILTO ? "" : "; no CROSSREF_MAILTO (public pool)"}${fail ? `, ${fail} failed (${last})` : ""}`);
  return out;
}

// ---------- enrichment helpers: Apple Books, Open Library covers ----------
// Apple's iTunes Search API (no key): an eBook record of the same title and author gives a 600 px cover
const APPLE_MAX = +(process.env.BOOKS_APPLE_MAX || 240);
let aCalls = 0, aFail = 0, aHits = 0;
const shortTitle = (t) => stripDiacritics(String(t || "").replace(/[:(].*$|\s+[–—-]\s.*$/, "")).trim();
async function appleCover(b) {
  if (aCalls >= APPLE_MAX || aFail >= 4 || !b.title) return null;
  const sur = surname((b.authors || [])[0] || "");
  if (!sur) return null;
  await sleep(+(process.env.BOOKS_APPLE_GAP_MS || 3000)); aCalls++;
  try {
    const j = await get(`${base("itunes", "https://itunes.apple.com")}/search?${new URLSearchParams({ term: `${shortTitle(b.title)} ${stripDiacritics(sur)}`, media: "ebook", entity: "ebook", limit: "5" })}`, { json: true, timeout: 15000, tries: 3 });
    const hit = (j.results || []).find((r) => r.trackName && r.artworkUrl100 && sameBook(b, { title: r.trackName, authors: [r.artistName || ""] }));
    if (!hit) return null;
    aHits++;
    return https(hit.artworkUrl100.replace(/\/\d+x\d+bb\./, "/600x600bb."));
  } catch (e) { aFail++; dbg("apple", b.title, e.message); return null; }
}
// Open Library's cover by ISBN: real only when the server answers 200 with an image (default=false: no blank)
let olcCalls = 0, olcHits = 0;
const OLC_MAX = +(process.env.BOOKS_OLCOVER_MAX || 150);
async function olCoverByIsbn(isbns) {
  for (const x of printFirst(isbns).slice(0, 3)) {
    if (olcCalls >= OLC_MAX) return null;
    await sleep(300); olcCalls++;
    const u = `https://covers.openlibrary.org/b/isbn/${x}-L.jpg`;
    try {
      const r = await fetch(base("open-library-covers", u) + "?default=false", { headers: { "User-Agent": UA }, redirect: "follow", signal: AbortSignal.timeout(15000) });
      const buf = Buffer.from(await r.arrayBuffer());
      if (r.ok && /^image\//.test(r.headers.get("content-type") || "") && buf.length >= 2500) { olcHits++; return u; }
    } catch (e) { dbg("ol cover", x, e.message); }
  }
  return null;
}

let olsCalls = 0, olsHits = 0, olsFail = 0;
const OLS_MAX = +(process.env.BOOKS_OLSEARCH_MAX || 200);
async function olCoverBySearch(b) {
  const sur = surname((b.authors || [])[0] || "");
  if (!b.title || !sur || olsCalls >= OLS_MAX || olsFail >= 5) return null;
  await sleep(+(process.env.BOOKS_OLSEARCH_GAP_MS || 1000)); olsCalls++;
  try {
    const j = await get(`${base("open-library", "https://openlibrary.org")}/search.json?${new URLSearchParams({ title: shortTitle(b.title), author: stripDiacritics(sur), limit: "5", fields: "key,title,author_name,cover_i" })}`, { json: true, timeout: 20000 });
    const d = (j.docs || []).find((x) => x.cover_i && sameBook(b, { title: x.title, authors: x.author_name || [] }));
    if (!d) return null;
    olsHits++;
    return `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg`;
  } catch (e) { olsFail++; dbg("ol cover search", b.title, e.message); return null; }
}

// ---------- Layer 2b: Google Books author sweep (cinematographer roster) ----------
// Per run: Watchlist names not checked for 14 days (oldest first), then a rotating batch of the master roster; one
// inauthor: query each (publisher and category free), plus an intitle: query for names other authors do not share
// (monographs and interview books about a cinematographer). data/books-state.json keeps lastCheckedAt per name; a
// name whose query failed (quota) is not marked and comes back first next time.
const ABOUT = /conversations? with|cinematography of|the films of|master of light|visual style|cinematographer|interviews?|photographs|the art of|the work of|the camera|a life|in (his|her|their) own words|monograph|light/i;
// What a sweep found for a name is kept in the state (state.found[source][slug], the fields a book needs) and comes
// back in the runs that do not search that name again; the accept rules run again on it each time
const keepFound = (b) => ({ title: b.title, subtitle: b.subtitle || null, authors: b.authors || [], publisher: b.publisher || null, publishDate: b.publishDate || null, preorder: !!b.preorder, isbn13: b.isbn13 || null, description: b.description ? String(b.description).slice(0, 700) : null, pageCount: b.pageCount || null, coverUrl: b.coverUrl || null, categories: (b.categories || []).slice(0, 12), links: b.links || [], sources: b.sources || [], matchedDops: b.matchedDops || [], about: !!b.about, contributorRole: b.contributorRole || null, forthcoming: !!b.forthcoming, catalog: !!b.catalog, personalLibrary: !!b.personalLibrary });
function carryFound(state, src, roster, checked, accept) {
  const out = [], F = ((state.found = state.found || {})[src] = state.found[src] || {});
  for (const d of roster) if (!checked.has(d.id)) {
    const valid = (F[d.id] || []).filter((b) => accept(d, b));
    F[d.id] = valid; // purge stale false positives from earlier versions, not merely hide them
    for (const b of valid) out.push({ ...b, hint: [] });
  }
  for (const k of Object.keys(F)) if (!roster.some((d) => d.id === k)) delete F[k];
  return out;
}
const SWEEP_MAX = +(opt("--sweep") || process.env.BOOKS_SWEEP_MAX || 260), BATCH = 50, DUE_MS = 14 * 864e5;
// Namesake guard (11 Dec 2026, after the first Open Library sweep let in namesakes' biology guides and philosophy):
// a distinctive name needs a visual / cinema / photography / memoir signal somewhere in the record; a name other
// authors share needs a film or photography signal (a reputable publisher alone is not enough)
function aboutAccept(d, b) { return !!dopsInText([d], [b.title, b.subtitle].join(" ")).length && ABOUT.test([b.title, b.subtitle, (b.categories || []).join(" ")].join(" ")) && !lowContent(b) && !isScreenplay(b); }
// What a cinematographer is to a book found by the surname or full-name vectors: an author (listed), an editor /
// photographer / catalogue contributor (the description says so with the full name), the subject (full name in the
// title or subtitle with a monograph word), or nothing
function contributorOf(d, b) {
  if (!b || !b.title || lowContent(b) || isScreenplay(b)) return null;
  const relevant = filmRelevant(b);
  if ((b.authors || []).some((a) => dopOfAuthor([d], a))) return relevant ? ((b.authors || []).length > 1 ? "co-author" : "author") : null;
  const desc = String(b.description || ""), tw = textWords(desc);
  if (relevant && d.re.test(tw) && /\bedited by\b|\beditor\b/i.test(desc)) return "editor";
  if (relevant && d.re.test(tw) && /\bphotograph(?:s|y|ed) by\b/i.test(desc)) return "photographer";
  if (aboutAccept(d, b)) return "subject";
  return null;
}
function sweepAccept(dop, b) {
  // Called only after the returned author has been matched to this exact cinematographer identity.
  return !!b && !!b.title && !lowContent(b) && !isScreenplay(b) && authorWorkRelevant(b);
}
const NATIVE_SIGNAL = /写真|映画|撮影|カメラ|作品集|摄影|攝影|电影|電影|사진|촬영|영화/;
async function authorSweep(roster, state) {
  const out = [];
  if (!KEY) { status("google-books-dops", "Google Books (cinematographer authors)", "error", 0, "no API key (secret GOOGLE_BOOKS_KEY)"); return { out, scanned: 0 }; }
  const seen = (d) => Date.parse((state.dops[d.id] || {}).lastCheckedAt || 0) || 0;
  const due = roster.filter((d) => d.watch && NOW - seen(d) > DUE_MS).sort((a, b) => seen(a) - seen(b));
  const master = roster.filter((d) => !d.watch);
  const start = (state.cursor || 0) % Math.max(1, master.length);
  const batch = [...master.slice(start), ...master.slice(0, start)].slice(0, BATCH);
  let req = 0, scanned = 0, found = 0, failedAt = null; const checked = new Set(), F = ((state.found = state.found || {}).gb = state.found.gb || {});
  for (const d of [...due, ...batch]) {
    const need = (d.common ? 1 : 4) + (d.native ? 1 : 0);
    if (req + need > SWEEP_MAX || gFail >= 3) { failedAt = failedAt || (gFail >= 3 ? "quota" : "budget"); break; }
    const before = gFail;
    const byL = await google(`inauthor:"${d.name}"`, 20); req++;
    let aboutL = [];
    let vecB = [], vecC = [];
    if (!d.common && byL) {
      aboutL = (await google(`intitle:"${d.name}"`, 10)) || []; req++;
      // Vector B: the surname in a title, with cinema / photography context ("Storaro-Covili", "Storaro on
      // Bertolucci's Films"); Vector C: the full name anywhere (editor, photographer, exhibition catalogue)
      const sur = d.name.split(/\s+/).pop();
      vecB = (await google(`intitle:"${sur}" (cinema OR film OR cinematography OR photography)`, 20)) || []; req++;
      vecC = (await google(`"${d.name}"`, 20)) || []; req++;
    }
    if (!byL || gFail > before) { dbg("sweep", d.name, "failed"); continue; }
    // The name as Japanese, Korean and Chinese catalogues write it: photobooks above all. No namesake risk worth a guard
    // beyond a word of photography or film in the record
    for (const nat of (d.native || []).slice(0, 1)) {
      const L = (await google(`inauthor:"${nat}"`, 20)) || []; req++;
      const bare = (x) => String(x || "").replace(/\s+/g, "");
      for (const b of L) if ((b.authors || []).some((x) => bare(x) === bare(nat)) && (authorWorkRelevant(b) || NATIVE_SIGNAL.test([b.title, b.subtitle, b.description, (b.categories || []).join(" ")].join(" ")))) byL.push({ ...b, authors: b.authors.map((x) => (bare(x) === bare(nat) ? d.name : x)), categories: [...(b.categories || []), "Photography"] });
    }
    scanned++; checked.add(d.id); F[d.id] = [];
    for (const b of byL) {
      if (!(b.authors || []).some((a) => dopOfAuthor([d], a))) continue; // a namesake spelled differently, or an editor
      if (!sweepAccept(d, b)) { dbg("sweep", d.name, "left out:", b.title, "|", b.publisher); continue; }
      b.matchedDops = [d.name]; b.sources = authorWorkRelevant(b) ? ["google-books", "verified-dop-bibliography"] : ["google-books"]; out.push(b); F[d.id].push(keepFound(b)); found++;
    }
    for (const b of [...vecB, ...vecC]) {
      const role = contributorOf(d, b);
      if (!role || lowContent(b) || isScreenplay(b)) continue;
      b.matchedDops = [d.name]; b.sources = ["google-books"]; b.contributorRole = role; out.push(b); F[d.id].push(keepFound(b)); found++;
    }
    for (const b of aboutL) {
      if (!aboutAccept(d, b)) continue;
      b.matchedDops = [d.name]; b.sources = ["google-books"]; b.about = true; out.push(b); F[d.id].push(keepFound(b)); found++;
    }
    state.dops[d.id] = { lastCheckedAt: new Date(NOW).toISOString(), found: byL.length + aboutL.length };
    if (!d.watch) state.cursor = (master.indexOf(d) + 1) % Math.max(1, master.length);
  }
  const kept = carryFound(state, "gb", roster, checked, (d, b) => (b.about ? aboutAccept(d, b) : sweepAccept(d, b)));
  out.push(...kept);
  status("google-books-dops", "Google Books (cinematographer authors)", gFail && !scanned ? "error" : failedAt === "quota" ? "degraded" : "ok", found,
    `${scanned} of ${roster.length} cinematographers checked this run (${due.length} Watchlist names due, ${batch.length} of the roster's batch; ${kept.length} books kept from earlier runs), ${req} requests${failedAt === "quota" ? `, stopped: ${gLast}` : failedAt === "budget" ? ", the rest next run (request budget)" : ""}`);
  return { out, scanned };
}

// ---------- Layer 2c: Open Library author sweep (no quota) ----------
// Every cinematographer of the roster, oldest check first, at most OL_MAX requests a run (about 1 a second), each
// name again after 14 days (state.ol). Open Library matches author names loosely and has no descriptions, so every
// book needs a film or photography signal in its title or subjects (FILM_SIGNAL; the first run, which also took a
// reputable publisher, let in namesakes' textbooks); no ISBN is taken from a work (its editions' ISBNs differ),
// only the title, the first year, the work's cover and its page.
const OL_MAX = +(process.env.BOOKS_OL_MAX || 220);
async function olAuthorSweep(roster, state) {
  const out = []; state.ol = state.ol || {};
  // Version 2 of the Open Library rules (film / photography signal for every book): names checked under the first
  // rules are searched again, since what they found was not kept
  if (state.olV !== 3) { state.ol = {}; state.olV = 3; } // 3: translations left out when an English work exists
  const checked = new Set(), F = ((state.found = state.found || {}).ol = state.found.ol || {});
  // Open Library also catalogues films and videos ("N'CYP presents a Santosh Sivan picture Malli", subjects "Feature
  // films"): those are not books
  const FILM_RECORD = /^(feature films|television films|fiction films|video recordings|documentary films|short films)$/i;
  const olAccept = (d, b) => !!b.title && !lowContent(b) && !isScreenplay(b) && !/\bpresents\b/i.test(b.title) && !(b.categories || []).some((c) => FILM_RECORD.test(c)) && authorWorkRelevant(b);
  const seen = (d) => Date.parse(state.ol[d.id] || 0) || 0;
  const due = roster.filter((d) => NOW - seen(d) > DUE_MS).sort((a, b) => (b.watch - a.watch) || seen(a) - seen(b)).slice(0, OL_MAX);
  let scanned = 0, fail = 0, found = 0;
  for (const d of due) {
    if (fail >= 5) break;
    await sleep(1000);
    let j;
    try { j = await get(`${base("open-library", "https://openlibrary.org")}/search.json?author=${encodeURIComponent('"' + d.name + '"')}&sort=new&limit=25&fields=key,title,subtitle,author_name,first_publish_year,publisher,subject,cover_i,number_of_pages_median,language`, { json: true, timeout: 25000 }); }
    catch (e) { fail++; dbg("ol sweep", d.name, e.message); continue; }
    scanned++; state.ol[d.id] = new Date(NOW).toISOString(); checked.add(d.id); F[d.id] = []; const mine = [];
    for (const w of j.docs || []) {
      if (!(w.author_name || []).some((a) => dopOfAuthor([d], a))) continue;
      const b = { title: w.title, subtitle: w.subtitle || null, authors: w.author_name.slice(0, 6), publisher: (w.publisher || []).find(reputable) || null, publishDate: w.first_publish_year ? String(w.first_publish_year) : null, preorder: false, isbn13: null, description: null, pageCount: w.number_of_pages_median || null, coverUrl: w.cover_i ? `https://covers.openlibrary.org/b/id/${w.cover_i}-L.jpg` : null, categories: (w.subject || []).slice(0, 12), links: [{ label: "Open Library", url: `https://openlibrary.org${w.key}` }], sources: ["open-library"], hint: [] };
      if (!olAccept(d, b)) { dbg("ol sweep", d.name, "left out:", b.title); continue; }
      b.matchedDops = [d.name]; if (!filmRelevant(b)) b.sources = ["open-library", "verified-dop-bibliography"]; b.lang = w.language || []; mine.push(b);
    }
    // Translations are separate works on Open Library ("A Man with a Camera", "Días de una cámara", "Un homme à la
    // caméra"…): when the name has an English work, works in other languages only are left out
    const en = mine.some((b) => b.lang.includes("eng"));
    for (const b of mine) { if (en && b.lang.length && !b.lang.includes("eng")) { dbg("ol sweep", d.name, "translation left out:", b.title); continue; } delete b.lang; out.push(b); F[d.id].push(keepFound(b)); found++; }
  }
  const kept = carryFound(state, "ol", roster, checked, olAccept);
  out.push(...kept);
  status("open-library-dops", "Open Library (cinematographer authors)", fail && !scanned ? "error" : fail ? "degraded" : "ok", found, `${scanned} of ${roster.length} cinematographers searched this run (${due.length} due; ${kept.length} books kept from earlier runs)${fail ? `, ${fail} failed` : ""}`);
  return { out, scanned };
}

// ---------- Layer 3: bibliographies (12 Dec 2026) ----------
// A cinematographer's whole bibliography, not only what stores sell: Wikidata (works whose author P50, editor P98 or
// main subject P921 is the person; the person found by name AND occupation cinematographer), the English Wikipedia
// page's Bibliography / Publications / Books / Monographs section (the page must belong to that Wikidata item),
// Open Library's general search for the full name (author, co-author, or a person the book is about) and the
// Internet Archive's texts by that creator. Wikidata runs for every resolved name; the others for a rotating batch
// (BIBLIO_BATCH names, oldest first; state.bib). Finds are kept per name (state.found) like the sweeps'.
const BIBLIO_BATCH = +(process.env.BOOKS_BIBLIO_BATCH || 60);
const WIKI = "https://en.wikipedia.org/w/api.php";
async function sparql(q) { await sleep(1200); return get(`${base("wikidata", SPARQL)}?format=json&query=${encodeURIComponent(q)}`, { json: true, timeout: 45000 }); }
// Time budget of the bibliography layer: what is not done in time waits for the next run (state.bib)
const BIBLIO_MS = +(process.env.BOOKS_BIBLIO_MS || 9 * 60000);
async function wiki(params) { await sleep(400); return get(`${base("wikipedia", WIKI)}?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`, { json: true, timeout: 20000 }); }
// Sole-author books without any subject are kept only for cinematographers whose own book of that kind was checked
// (Roger Deakins, "Reflections", Grand Central 2025: https://openlibrary.org/works/OL44582298W). A wider rule ("any
// distinctive name, reputable publisher") kept novels of namesakes (a Faber novelist Sean O'Reilly, 12 Dec 2026).
const VERIFIED_SOLE_AUTHORS = new Set(["roger deakins"]);
function olcOk(d, b) {
  if (filmRelevant(b) || authorWorkRelevant(b)) return true;
  return VERIFIED_SOLE_AUTHORS.has(norm(d.name)) && !(b.categories || []).length && !!b.publisher && reputable(b.publisher) && (b.authors || []).length === 1 && !!dopOfAuthor([d], b.authors[0]);
}
async function biblioLayer(roster, state) {
  const out = [], t0 = Date.now(), late = () => Date.now() - t0 > BIBLIO_MS; state.qid = state.qid || {}; state.bib = state.bib || {};
  const F = (state.found = state.found || {});
  for (const k of ["wd", "wp", "olc", "ia"]) F[k] = F[k] || {};
  // 1. Wikidata items of the roster names (cached; a name with two cinematographer items is skipped as ambiguous)
  let wdFail = 0, resolved = 0;
  const todo = roster.filter((d) => { const c = state.qid[d.id]; return !c || NOW - Date.parse(c.at || 0) > (c.q ? 180 : 30) * 864e5; });
  for (let i = 0; i < todo.length; i += 40) {
    if (late() || wdFail >= 3) break;
    const part = todo.slice(i, i + 40);
    try {
      const rows = resolveRows(await sparql(resolveQuery(part.map((d) => d.name))));
      for (const d of part) { const L = rows[d.name] || []; state.qid[d.id] = { q: L.length === 1 ? L[0].q : null, imdb: L.length === 1 ? L[0].imdb : null, at: new Date(NOW).toISOString(), n: L.length }; }
    } catch (e) { wdFail++; dbg("wikidata resolve", e.message); }
  }
  const withQ = roster.filter((d) => state.qid[d.id] && state.qid[d.id].q);
  resolved = withQ.length;
  // 2. Wikidata works of every resolved name
  let wdBooks = 0;
  const byQ = new Map(withQ.map((d) => [state.qid[d.id].q, d]));
  const wdOk = new Set();
  let wdErr = "";
  for (let i = 0; i < withQ.length; i += 20) {
    if (late() || wdFail >= 3) break; // three failed queries: the service is struggling, the rest waits
    const part = withQ.slice(i, i + 20);
    try {
      const rows = [];
      for (const rel of Object.keys(WORK_RELS)) rows.push(...worksRows(await sparql(worksQuery(part.map((d) => state.qid[d.id].q), rel)), rel));
      for (const d of part) { F.wd[d.id] = []; wdOk.add(d.id); }
      for (const r of rows) {
        const d = byQ.get(r.q); if (!d) continue;
        const b = { title: r.title, subtitle: null, authors: r.rel === "subject" ? [] : [d.name], publisher: r.publisher, publishDate: r.date, preorder: false, isbn13: isbn13(r.isbn13), description: null, pageCount: null, coverUrl: null, categories: [], links: [{ label: "Wikidata", url: `https://www.wikidata.org/wiki/${r.work}` }], sources: ["wikidata"], matchedDops: [d.name], contributorRole: r.rel };
        if (lowContent(b) || isScreenplay(b) || (!filmRelevant(b) && !aboutAccept(d, b))) continue;
         F.wd[d.id].push(keepFound(b)); wdBooks++;
      }
    } catch (e) { wdFail++; wdErr = wdErr || e.message; dbg("wikidata works", e.message); }
  }
  status("wikidata-biblio", "Wikidata (bibliographies)", wdFail && !resolved ? "error" : wdFail ? "degraded" : "ok", wdBooks, `${resolved} of ${roster.length} cinematographers identified (occupation cinematographer); works as author, editor or subject${wdFail ? `, ${wdFail} queries failed (${wdErr || "resolve"})` : ""}`);
  // 3. The rotating batch: Wikipedia bibliography section, Open Library full-name search, Internet Archive creator
  const seen = (d) => Date.parse(state.bib[d.id] || 0) || 0;
  const batch = roster.filter((d) => NOW - seen(d) > DUE_MS).sort((a, b) => (b.watch - a.watch) || seen(a) - seen(b)).slice(0, BIBLIO_BATCH);
  let wpN = 0, olN = 0, iaN = 0, fails = 0; const done = new Set();
  for (const d of batch) {
    if (fails >= 8 || late()) break;
    const q = state.qid[d.id] && state.qid[d.id].q;
    try {
      // Wikipedia: the page whose Wikidata item is the cinematographer's (no item: no page, no namesake risk)
      F.wp[d.id] = [];
      if (q) {
        const pg = await wiki({ action: "query", titles: d.name, redirects: "1", prop: "pageprops", ppprop: "wikibase_item" });
        const page = ((pg.query || {}).pages || [])[0];
        if (page && page.pageprops && page.pageprops.wikibase_item === q) {
          const secs = await wiki({ action: "parse", page: page.title, prop: "sections" });
          for (const idx of biblioSections((secs.parse || {}).sections)) {
            const sec = await wiki({ action: "parse", page: page.title, section: String(idx), prop: "text" });
            for (const e of parseBiblioHtml((sec.parse || {}).text || "", d.name)) {
              const b = { ...e, description: null, pageCount: null, coverUrl: null, categories: [], links: [{ label: "Wikipedia", url: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}` }], sources: ["wikipedia"], matchedDops: [d.name] };
              if (lowContent(b) || isScreenplay(b) || (!filmRelevant(b) && !aboutAccept(d, b) && !e.catalog)) continue;
               F.wp[d.id].push({ ...keepFound(b), forthcoming: !!e.forthcoming, catalog: !!e.catalog, contributorRole: e.contributorRole }); wpN++;
            }
          }
        }
      }
      // Open Library: the full name anywhere (author, co-author, or a person the book is about)
      await sleep(1000);
      const ol = await get(`${base("open-library", "https://openlibrary.org")}/search.json?q=${encodeURIComponent('"' + d.name + '"')}&limit=40&fields=key,title,subtitle,author_name,person,first_publish_year,publisher,subject,cover_i,number_of_pages_median,language`, { json: true, timeout: 25000 });
      F.olc[d.id] = [];
      for (const w of ol.docs || []) {
        const isAuthor = (w.author_name || []).some((a) => dopOfAuthor([d], a));
        const isSubject = (w.person || []).some((p) => dopOfAuthor([d], p.replace(/\s*\(.*?\)\s*$/, "")));
        if (!isAuthor && !isSubject) continue;
        const b = { title: w.title, subtitle: w.subtitle || null, authors: (w.author_name || []).slice(0, 6), publisher: (w.publisher || []).find(reputable) || null, publishDate: w.first_publish_year ? String(w.first_publish_year) : null, preorder: false, isbn13: null, description: null, pageCount: w.number_of_pages_median || null, coverUrl: w.cover_i ? `https://covers.openlibrary.org/b/id/${w.cover_i}-L.jpg` : null, categories: (w.subject || []).slice(0, 12), links: [{ label: "Open Library", url: `https://openlibrary.org${w.key}` }], sources: ["open-library"], matchedDops: [d.name], contributorRole: isAuthor ? ((w.author_name || []).length > 1 ? "co-author" : "author") : "subject" };
        if (lowContent(b) || isScreenplay(b) || /\bpresents\b/i.test(b.title)) continue;
        // a film / photography signal in the title or subjects, for every name (12 Dec 2026: an Open Library name search
        // matches namesakes of distinctive names too: insurance, biology and church histories by "James Whitaker",
        // "Billy Dickson", "Gavin Struthers"; 189 of 741 kept finds had a signal)
        // One exception: the cinematographer's own book with no subjects at all from a reputable publisher, for a name
        // nobody else shares ("Reflections", Roger Deakins, Grand Central Publishing 2025)
        if (!olcOk(d, b)) continue;
        // Preserve a sole-author title without film keywords only when olcOk has verified the exact
        // cinematographer identity and a trusted publisher. The final catalogue gate needs this provenance.
        if (!filmRelevant(b) && VERIFIED_SOLE_AUTHORS.has(norm(d.name)) && isAuthor) b.sources = ["open-library", "verified-dop-bibliography"];
        F.olc[d.id].push(keepFound(b)); olN++;
      }
      // Internet Archive: texts whose creator is the cinematographer
      await sleep(800);
      const ia = await get(`${base("internet-archive", "https://archive.org")}/advancedsearch.php?q=${encodeURIComponent(`creator:("${d.name}") AND mediatype:texts`)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=date&fl[]=publisher&fl[]=subject&rows=50&output=json`, { json: true, timeout: 25000 });
      F.ia[d.id] = [];
      for (const doc of (ia.response || {}).docs || []) {
        const b = fromArchive(doc); if (!b || !(b.authors || []).some((a) => dopOfAuthor([d], a))) continue;
        if (lowContent(b) || isScreenplay(b) || !filmRelevant(b)) continue;
        b.matchedDops = [d.name]; b.contributorRole = "author"; F.ia[d.id].push(keepFound(b)); iaN++;
      }
      state.bib[d.id] = new Date(NOW).toISOString(); done.add(d.id);
    } catch (e) { fails++; dbg("biblio", d.name, e.message); }
  }
  // Every name's kept finds (this run's and earlier runs'), the accept rules again
  const keepOk = (d, b) => !!b.title && !lowContent(b) && !isScreenplay(b) && (filmRelevant(b) || aboutAccept(d, b) || (!!b.catalog && (b.sources || []).includes("wikipedia")));
  for (const k of ["wd", "wp", "olc", "ia"]) for (const d of roster) {
    const valid = (F[k][d.id] || []).filter((b) => k === "olc"
      ? !!b.title && !lowContent(b) && !isScreenplay(b) && olcOk(d, b)
      : keepOk(d, b));
    F[k][d.id] = valid; // remove stale unrelated books held by an earlier bibliography pass
    for (const b of valid) out.push({ ...b, hint: [] });
  }
  status("wikipedia-biblio", "Wikipedia (bibliography sections)", fails && !done.size ? "error" : fails ? "degraded" : "ok", wpN, `${done.size} of ${roster.length} cinematographers this run (page tied to their Wikidata item)`);
  status("open-library-names", "Open Library (full-name search: co-authored, edited, about)", fails && !done.size ? "error" : "ok", olN, `${done.size} names searched this run`);
  status("internet-archive", "Internet Archive (texts by creator)", fails && !done.size ? "error" : "ok", iaN, `${done.size} names searched this run`);
  return { out, scanned: done.size, resolved };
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
  const q = `title=${encodeURIComponent(b.title)}${b.authors && b.authors[0] ? "&author=" + encodeURIComponent(b.authors[0]) : ""}&limit=5&fields=key,title,author_name,isbn,cover_i,first_publish_year,publisher,number_of_pages_median,language`;
  await sleep(1200);
  const j = await get(`${base("open-library", "https://openlibrary.org")}/search.json?${q}`, { json: true });
  return (j.docs || []).find((d) => sameBook(b, { title: d.title, authors: d.author_name || [] }) && !(d.language || []).includes("vie")) || null;
}

// ---------- covers ----------
async function checkCovers(books) {
  const crypto = await import("node:crypto");
  const why = {}, drop = (b, r) => { b.coverUrl = null; why[r] = (why[r] || 0) + 1; };
  const byHash = new Map(), byFile = new Map();
  const toCheck = books.filter((b) => b.coverUrl && /books\.google|googleusercontent|covers\.openlibrary|mzstatic\.com/.test(b.coverUrl));
  let i = 0;
  const worker = async () => {
    while (i < toCheck.length) {
      const b = toCheck[i++];
      const u = /covers\.openlibrary/.test(b.coverUrl) ? b.coverUrl + (b.coverUrl.includes("?") ? "&" : "?") + "default=false" : b.coverUrl;
      try {
        const r = await fetch(base(/covers\.openlibrary/.test(u) ? "open-library-covers" : /mzstatic/.test(u) ? "apple-art" : "google-books", u), { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
        const buf = Buffer.from(await r.arrayBuffer());
        // only a definite answer drops a cover; a server that is busy or refuses for now (403, 429, 5xx) says nothing about it
        if (!r.ok && ![404, 410].includes(r.status)) { why.unconfirmed = (why.unconfirmed || 0) + 1; continue; }
        if (!r.ok || !/^image\//.test(r.headers.get("content-type") || "")) { drop(b, "no image"); continue; }
        if (buf.length < 2500) { drop(b, "too small"); continue; }
        const h = crypto.createHash("sha1").update(buf).digest("hex");
        (byHash.get(h) || byHash.set(h, []).get(h)).push(b);
      } catch (e) { dbg("cover", b.title, e.message); } // a network error keeps the cover (the page falls back on error)
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  for (const L of byHash.values()) if (new Set(L.map((b) => titleKey(b.title))).size > 1) L.forEach((b) => drop(b, "same image as another book"));
  for (const b of books) if (b.coverUrl && /cdn\.shopify\.com/.test(b.coverUrl)) { const f = b.coverUrl.split("?")[0].split("/").pop(); (byFile.get(f) || byFile.set(f, []).get(f)).push(b); }
  for (const L of byFile.values()) if (new Set(L.map((b) => titleKey(b.title))).size > 1) L.forEach((b) => drop(b, "store image shared by two titles"));
  return { checked: toCheck.length, dropped: Object.entries(why).reduce((a, [k, v]) => a + (k === "unconfirmed" ? 0 : v), 0), why: Object.entries(why).map(([k, v]) => `${v} ${k}`) };
}

// ---------- run ----------
log(`Books ${new Date(NOW).toISOString()} (today ${today}; Google Books hasKey: ${!!KEY})`);
const prev = rd(OUT, null);
// Verified fields of an earlier run are reused only from a file of this cache version (2: no ISBN from an Open
// Library work search, covers checked)
const CACHE_V = 2;
const prevBooks = new Map(((prev && Array.isArray(prev.books) && prev.meta && prev.meta.cacheV === CACHE_V) ? prev.books : []).map((b) => [b.id, b]));
const canonCfg = rd(path.join(ROOT, "config/books-canon.json"), { books: [] }).books || [];
const roster = buildRoster(rd(path.join(ROOT, "data/watchlist.json"), { names: [] }), rd(path.join(ROOT, "config/dop-authors.json"), { dops: [] }));
const STATE_F = path.join(path.dirname(OUT), "books-state.json");
const state = rd(STATE_F, null) || { v: 1, cursor: 0, dops: {} }; state.dops = state.dops || {};
state.personalCursor = Number.isFinite(+state.personalCursor) ? Math.max(0, Math.floor(+state.personalCursor)) : 0;
log(`  roster: ${roster.length} cinematographers (${roster.filter((d) => d.watch).length} from the Watchlist, ${roster.filter((d) => d.common).length} with a name other authors share)`);

// Books is the owner's collection, not a discovery feed (24 Dec 2026). The searches that only find new titles are not
// made at all; shops and publishers are still read, because they hold details of owned books.
const SCOPE = process.env.BOOKS_SCOPE || rd(path.join(ROOT, "config/books-scope.json"), {}).scope || "all";
const OWNED = SCOPE === "owned", DISCOVER = SCOPE === "discover";
let raw = [];
for (const s of SHOPIFY) raw.push(...(await shopify(s)));
raw.push(...(await damiani(roster)));
for (const s of PUBLISHERS) raw.push(...(await publisher(s)));
if (!OWNED) {
  raw.push(...(await googleForthcoming()));
  raw.push(...(await googleDiscovery()));
  raw.push(...(await crossrefLayer()));
  raw.push(...(await visualLayer()));
}
const sweep = OWNED ? { out: [], scanned: 0 } : await authorSweep(roster, state);
raw.push(...sweep.out);
const olSweep = OWNED ? { out: [], scanned: 0 } : await olAuthorSweep(roster, state);
raw.push(...olSweep.out);
const biblio = OWNED ? { out: [], resolved: 0, scanned: 0 } : await biblioLayer(roster, state);
raw.push(...biblio.out);
// Curated personal-library seed (Calibre). New books appear immediately; metadata/cover lookups rotate through a
// bounded batch and only accept exact title + author editions so similarly named works cannot contaminate records.
const personalCfg = rd(path.join(ROOT, "config/books-personal-library.json"), { books: [] }).books || [];
const personalRaw = [];
for (const m of personalCfg) {
  if (!m || !m.title || !Array.isArray(m.authors) || !["cinematography", "filmmaking"].includes(m.topic)) continue;
  const seedIsbn = isbn13(m.isbn13);
  const seedUrl = https(m.url);
  const seedPages = Number.isFinite(+m.pageCount) && +m.pageCount > 0 ? Math.floor(+m.pageCount) : null;
  const b = {
    title: String(m.title).trim(), subtitle: m.subtitle || null, authors: m.authors,
    publisher: m.publisher || null, publishDate: parseDate(m.publishDate) || null, edition: m.edition || null, preorder: false, isbn13: seedIsbn,
    isbns: seedIsbn ? [seedIsbn] : [],
    description: m.description ? String(m.description).slice(0, 700) : null, pageCount: seedPages, coverUrl: https(m.coverUrl),
    links: seedUrl ? [{ label: m.label || "Source", url: seedUrl }] : [], sources: ["personal-library"],
    matchedDops: Array.isArray(m.matchedDops) ? m.matchedDops : [],
    hint: m.topic === "cinematography" ? ["cinematography"] : [], personalLibrary: true,
  };
  raw.push(b); personalRaw.push(b);
}
const personalLimit = Math.max(0, Math.min(personalRaw.length, +(process.env.BOOKS_PERSONAL_ENRICH_MAX || personalRaw.length)));
const personalStart = personalRaw.length ? state.personalCursor % personalRaw.length : 0;
const personalBatch = personalRaw.length
  ? Array.from({ length: Math.min(personalLimit, personalRaw.length) }, (_, i) => personalRaw[(personalStart + i) % personalRaw.length])
  : [];
const personalBatchSet = new Set(personalBatch);
state.personalCursor = personalRaw.length ? (personalStart + personalBatch.length) % personalRaw.length : 0;
status("personal-library", "Personal Calibre library", "ok", personalRaw.length,
  `${personalBatch.length} new titles queued for metadata and cover enrichment this run; remaining titles rotate through subsequent updates`);
// Curated supplement (config/books-biblio-supplements.json): rare catalogues or announced volumes no source indexes
// yet; each entry needs the page that states it (source) and only what that page says
const suppCfg = rd(path.join(ROOT, "config/books-biblio-supplements.json"), { books: [] });
const supp = (suppCfg.books || []).filter((m) => m && m.title && https(m.source));
for (const m of supp) raw.push({ title: m.title, subtitle: m.subtitle || null, authors: m.authors || [], publisher: m.publisher || null, publishDate: parseDate(m.publishDate) || null, preorder: false, forthcoming: !!m.announced, isbn13: isbn13(m.isbn13) || null, description: m.description || null, coverUrl: null, catalog: !!m.catalog, contributorRole: m.contributorRole || null, links: [{ label: m.label || "Source", url: https(m.source) }], sources: ["supplement"], hint: [], matchedDops: m.dop ? [m.dop] : [] });
if (supp.length) log(`  bibliography supplement: ${supp.length} titles`);
// Manual safety net (config/books-upcoming.json): forthcoming titles announced before any catalogue lists them; each
// with the page that announced it. A title the catalogues already have adds nothing (merged by ISBN or title).
const manual = (rd(path.join(ROOT, "config/books-upcoming.json"), { books: [] }).books || []).filter((m) => m && m.title && https(m.url));
for (const m of manual) raw.push({ title: m.title, subtitle: m.subtitle || null, authors: m.authors || [], publisher: m.publisher || null, publishDate: parseDate(m.publishDate) || null, preorder: true, isbn13: isbn13(m.isbn13) || null, description: m.description || null, coverUrl: null, links: [{ label: m.label || "Announcement", url: https(m.url) }], sources: ["manual"], hint: [], matchedDops: [] });
if (manual.length) log(`  manual list: ${manual.length} titles`);
for (const c of canonCfg) raw.push({ title: c.title, subtitle: null, authors: c.authors || [], publisher: null, publishDate: null, isbn13: null, isCanon: true, isCanonSeed: true, whyItMatters: c.whyItMatters || null, description: null, coverUrl: null, links: [], sources: ["canon"], hint: c.topics || [] });

// The author is taken off store titles before any lookup: a search for "Roger A. Deakins: Reflections …" found the ISBN
// of "Roger A. Deakins: Byways" (24 Dec 2026)
normalizeListings(raw).forEach((n, i) => Object.assign(raw[i], n)); // the same objects: the enrichment batches point at them
// Reuse verified metadata from the previous catalogue for up to 60 days. Personal-library records retain publisher
// and source links too; a later batch can then focus on fields that are still genuinely missing.
const cacheKey = (b) => b.isbn13 || titleKey(b.title || "") + "|" + surname((b.authors || [])[0] || "");
const prevByKey = new Map([...prevBooks.values()].map((b) => [cacheKey(b), b]));
for (const b of raw) {
  const p = (b.isbn13 && prevBooks.get(b.isbn13)) || prevByKey.get(cacheKey(b));
  // a saved card that mixes two books, or an ISBN now on a card of another title, is not reused
  if (p && (mixedLinks(p, personalCfg) || (b.title && !sameBook({ title: b.title }, p)))) continue;
  if (p && p.enrichedAt && Date.parse(p.enrichedAt) > NOW - 60 * 864e5) {
    for (const f of ["isbn13", "pageCount", "coverUrl", "description", "subtitle", "publishDate", "publisher", "edition"]) if (b[f] == null && p[f] != null) b[f] = p[f];
    if (!(b.authors || []).length && (p.authors || []).length) b.authors = p.authors;
    const linkUrls = new Set((b.links || []).map((x) => x.url));
    for (const l of p.links || []) if (l.url && !linkUrls.has(l.url)) { b.links.push(l); linkUrls.add(l.url); }
    if (!b.title && p.title) { b.title = p.title; b.needsTitle = false; }
    b.enrichedAt = p.enrichedAt; b.cached = true;
  }
}

// Enrichment waterfall (12 Dec 2026): every ISBN of the book, print editions before eBooks (Taylor & Francis eBook
// ISBNs 9781003… are rarely indexed); Google by ISBN, then strict title + author surname (diacritics folded: "Heinänen"
// = "Heinanen"); Open Library ISBN batch; then, for a book still without a cover, Apple Books (same title and author)
// and Open Library's cover by ISBN (only a real image). Nothing is taken from a record that is not the same book.
const isbnsOf = (b) => printFirst([b.isbn13, ...(b.isbns || [])].filter(Boolean));
let enriched = 0, olHits = 0;
for (const b of raw) {
  const isPersonal = (b.sources || []).includes("personal-library");
  if (isPersonal && !personalBatchSet.has(b)) continue;
  // Do not treat ISBN + cover as "complete": that previously left publisher, date, pages and source links blank
  // forever after the first successful lookup. A selected personal record is skipped only once the core fields exist.
  const personalComplete = !!(b.title && b.isbn13 && b.publisher && b.publishDate && b.pageCount && b.coverUrl && b.description && (b.links || []).length);
  if (b.cached && personalComplete) continue;
  if (!isPersonal && b.cached && b.title && b.isbn13 && b.coverUrl) continue;
  let g = null;
  for (const x of isbnsOf(b).slice(0, 3)) {
    const L = (await googleOne(`isbn:${x}`, 3)) || [];
    g = L.find((r) => !b.title || sameBook(b, r)) || null;
    if (g) break;
  }
  if (!g && b.title && KEY) {
    const sur = b.authors && b.authors[0] ? surname(b.authors[0]) : "";
    const L = (await googleOne(`intitle:"${shortTitle(b.title)}"${sur ? ` inauthor:"${stripDiacritics(sur)}"` : ""}`, 10)) || [];
    // a store title without an author matched books of other subjects ("Transitions", a mathematics book)
    g = L.find((x) => sameBook(b, x) && x.isbn13 && (sur || !discoveryReject({ ...x, sources: [] }))) || null;
  }
  if (g) { if (!b.title) b.title = g.title; mergeInto(b, { ...g, links: g.links, sources: ["google-books"] }); b.needsTitle = false; b.enrichedAt = new Date(NOW).toISOString(); enriched++; }
}
const isbns = [...new Set(raw.flatMap(isbnsOf))];
const ol = await openLibraryIsbn(isbns);
for (const b of raw) {
  const k = isbnsOf(b).find((x) => ol.res["ISBN:" + x]);
  const d = k && ol.res["ISBN:" + k];
  if (!d) continue;
  olHits++;
  if (!b.title && d.title) { b.title = d.title; b.needsTitle = false; }
  mergeInto(b, {
    subtitle: d.subtitle || null, authors: (d.authors || []).map((a) => a.name).filter(Boolean), publisher: (d.publishers || [])[0] && d.publishers[0].name || null,
    publishDate: parseDate(d.publish_date), pageCount: d.number_of_pages || null, isbn13: b.isbn13 || k, description: null,
    coverUrl: d.cover && https(d.cover.large || d.cover.medium) || null, links: [{ label: "Open Library", url: https(d.url) }].filter((l) => l.url), sources: ["open-library"],
  });
  b.enrichedAt = b.enrichedAt || new Date(NOW).toISOString();
}
// Canon books still without an ISBN: Open Library search (strict title + author match)
let olSearch = 0, olSearchFail = 0;
const olSearchQueue = [
  ...raw.filter((x) => x.isCanon && !x.isbn13),
  // Strict title + author lookups also repair incomplete personal entries that already have an ISBN or cover.
  ...personalBatch.filter((x) => !x.isbn13 || !x.publisher || !x.publishDate || !x.pageCount || !x.coverUrl || !x.description || !(x.links || []).length),
];
for (const b of olSearchQueue) {
  try {
    const d = await openLibrarySearch(b); olSearch++;
    if (!d) continue;
    // A work search lists every edition's ISBN (translations, reprints): none of them is taken as the book's ISBN
    // (11 Dec 2026: "Hitchcock" got a Spanish edition's); the work's cover and page count are
    mergeInto(b, { isbn13: null, publisher: (d.publisher || []).find(reputable) || null, publishDate: d.first_publish_year ? String(d.first_publish_year) : null, pageCount: d.number_of_pages_median || null, coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null, links: [{ label: "Open Library", url: `https://openlibrary.org${d.key}` }], sources: ["open-library"] });
    b.enrichedAt = new Date(NOW).toISOString();
  } catch (e) { olSearchFail++; dbg("open library search", b.title, e.message); }
}
// Covers still missing: Apple Books, then Open Library by ISBN (books with a title and an author or ISBN)
// newest first (forthcoming and recent books before the backlist), within the request caps
let coverWant = 0;
const yr = (b) => String(b.publishDate || "0000");
for (const b of raw.filter((x) => !x.coverUrl && x.title &&
  (!(x.sources || []).includes("personal-library") || (personalBatchSet.has(x) && (SCOPE !== "all" || !x.cached))))
  .sort((x, y) => yr(y).localeCompare(yr(x)))) {
  coverWant++;
  if (b.coverUrl) continue;
  const a = await appleCover(b);
  if (a) { b.coverUrl = a; b.sources = [...new Set([...(b.sources || []), "apple-books"])]; continue; }
  const o = isbnsOf(b).length ? await olCoverByIsbn(isbnsOf(b)) : null;
  if (o) { b.coverUrl = o; continue; }
  // an eBook-only ISBN has no cover anywhere: Open Library's search by title and author (strict match, its cover_i)
  const s2 = await olCoverBySearch(b);
  if (s2) b.coverUrl = s2;
}
status("open-library-cover-search", "Open Library (covers by title + author)", olsFail && !olsHits ? "error" : "ok", olsHits, `${olsCalls} searches${olsFail ? `, ${olsFail} failed` : ""}`);
status("apple-books", "Apple Books (covers)", aFail && !aHits ? "error" : aFail ? "degraded" : "ok", aHits, `${coverWant} books without a cover; ${aCalls} searches${aFail ? `, ${aFail} failed` : ""}`);
status("open-library-covers", "Open Library (covers by ISBN)", "ok", olcHits, `${olcCalls} ISBNs tried`);
status("open-library", "Open Library", ol.fail && !olHits ? "error" : ol.fail || olSearchFail ? "degraded" : "ok", olHits + olSearch, `${isbns.length} ISBNs looked up, ${olHits} found; ${olSearch} canon searches${olSearchFail ? `, ${olSearchFail} failed` : ""}`);
if (KEY) status("google-books-enrich", "Google Books (enrichment)", gFail >= 3 ? "degraded" : "ok", enriched, `${gCalls} requests in all${gFail ? `, ${gFail} failed (${gLast})` : ""}`);

// Catalogue entries with no title left (Routledge links never confirmed by an API) are dropped: nothing to show
const dropped = raw.filter((b) => !b.title).length;
raw = raw.filter((b) => b.title);
if (dropped) log(`  ${dropped} catalogue links without a confirmed title left out`);
const offTopic = raw.filter((b) => !relevantBook(b)).length;
raw = raw.filter(relevantBook);
if (offTopic) log(`  ${offTopic} off-topic / namesake false positives left out by final catalogue gate`);

// Layer 4: in the press (the news archive: cinematography and film press day files)
const stories = [];
for (const dir of ["data/feed/days", "data/film/days"]) {
  let files = []; try { files = fs.readdirSync(path.join(ROOT, dir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)); } catch {}
  for (const f of files) for (const x of rd(path.join(ROOT, dir, f), [])) if (x && x.t && x.u) stories.push({ t: x.te || x.t, x: x.xe || x.x || "", s: x.s, u: x.u, p: x.p || x.at });
}
// No day files here (a run outside the workflow, or the data branch could not be read): the live site's latest
// stories of both streams instead
let pressFrom = stories.length ? "archive" : "";
if (!stories.length) {
  for (const f of ["data/feed/latest.json", "data/film/latest.json"]) {
    try { const L = await get(base("site", "https://ngnmphuc.github.io/dop-gazette/") + f, { json: true, timeout: 20000 }); for (const x of Array.isArray(L) ? L : []) if (x && x.t && x.u) stories.push({ t: x.te || x.t, x: x.xe || x.x || "", s: x.s, u: x.u, p: x.p || x.at }); pressFrom = "live site"; } catch (e) { dbg("press fallback", f, e.message); }
  }
}
log(`  in the press: ${stories.length} stories read (${pressFrom || "none"})`);
// News radar: stories naming a cinematographer of the roster with a book announcement (for the owner to look at;
// nothing becomes a book from a headline alone)
const radar = bookRadar(stories.filter((x) => Date.parse(x.p || 0) > NOW - 60 * 864e5), roster).slice(0, 40);
if (radar.length) log(`  news radar: ${radar.length} stories name a cinematographer with a book`);
// Screenplay editions (the full script of one film) are not part of the catalogue
const scripts = raw.filter(isScreenplay);
raw = raw.filter((b) => !isScreenplay(b));
if (scripts.length) log(`  ${scripts.length} screenplay editions left out`);
let books = dedupe(raw).map((b) => {
  b.pressLinks = pressFor(b, stories);
  // matchedDops: the source's own match, every author who is on the roster, and a cinematographer named in the title
  // A Calibre author-name collision is not proof that the work is by a cinematographer.
  // Only film-relevant records and verified DoP bibliography/catalogue records receive roster associations.
  const allowDoPAssociation = filmRelevant(b) || b.personalLibrary === true || (b.sources || []).includes("supplement") || (b.sources || []).includes("verified-dop-bibliography") || (!!b.catalog && (b.sources || []).includes("wikipedia"));
  const m = new Set(allowDoPAssociation ? (b.matchedDops || []) : []);
  if (allowDoPAssociation) {
    for (const a of b.authors || []) { const d = dopOfAuthor(roster, a); if (d) m.add(d.name); }
    for (const d of dopsInText(roster, [b.title, b.subtitle].join(" "))) m.add(d.name);
  }
  // A description may credit a cinematographer with a specific contribution, not merely mention their name.
  if (allowDoPAssociation && b.description) for (const d of dopsInText(roster, b.description)) {
    const nm = d.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(foreword|introduction|afterword|preface|photograph(s|y|ed)?|stills|edited|interviews?|conversations?|in dialogue|text|essay|contributions?) (by|with|from) ${nm}|${nm}(?:'s)? (foreword|introduction|photographs|images|stills|work as (a |the )?cinematographer)`, "i").test(b.description)) m.add(d.name);
  }
  b.matchedDops = [...m];
  return finalize(b, today);
});
// Two books with the same id (two editions merged under one title): keep the first
// (an Essential Canon book is never dropped this way: it takes a title-based id instead)
const seen = new Set();
books = books.filter((b) => {
  if (!seen.has(b.id)) return seen.add(b.id);
  if (!b.isCanon) return false;
  b.id = slugify(b.title + " " + (b.authors[0] || "")); b.isbn13 = null; b.isbns = [];
  return !seen.has(b.id) && seen.add(b.id);
});
const inCollection = collectionTest(personalCfg);
if (OWNED) {
  const n = books.length;
  books = books.filter(inCollection);
  log(`  collection only: ${books.length} owned or Essential Canon books kept, ${n - books.length} others left out`);
  const lost = personalCfg.filter((m) => !books.some((b) => sameTitle(b, m)));
  if (lost.length) log("  owned books missing: " + lost.map((m) => m.title).join("; "));
}
if (DISCOVER) {
  // Books found by the site itself: what earlier runs found stays (a source that is down removes nothing), the
  // filter is applied again to all of them, and another card of a book already here joins it.
  const have = new Set(books.map((b) => b.id)), same = (b) => books.find((o) => o.id === b.id || sameWork(o, b));
  const fill = (o, b) => { for (const f of ["coverUrl", "description", "publisher", "publishDate", "pageCount"]) if (o[f] == null && b[f] != null) o[f] = b[f]; if (!o.authors.length) o.authors = b.authors; const u = new Set(o.links.map((l) => l.url)); o.links.push(...(b.links || []).filter((l) => !u.has(l.url))); o.sources = [...new Set([...o.sources, ...b.sources])]; };
  let carried = 0;
  for (const p of [...((prev && prev.books) || []), ...(rd(path.join(ROOT, "config/books-discovered.json"), { books: [] }).books || [])]) {
    if (!p || !p.title || inCollection(p)) continue;
    const o = same(p);
    if (o) { if (!inCollection(o)) for (const f of ["coverUrl", "description", "publishDate"]) if (o[f] == null && p[f] != null) o[f] = p[f]; if (!o.authors.length) o.authors = p.authors || []; continue; }
    const b = finalize({ ...p, authors: p.authors || [], links: p.links || [], hint: p.topics || [], enrichedAt: p.enrichedAt || null }, today);
    if (have.has(b.id)) continue;
    have.add(b.id); books.push(b); carried++;
  }
  const out = {}, own = books.filter(inCollection), found = [];
  // listings that a curated entry replaces
  const absorbed = supp.flatMap((m) => m.absorbs || []).map(normT);
  books = books.filter((b) => !(absorbed.some((t) => normT(b.title).startsWith(t)) && !inCollection(b) && !(b.sources || []).includes("supplement")));
  for (const b of books) {
    if (inCollection(b)) continue;
    const why = discoveryReject(b) || (discoveryBare(b) ? "too little known (author, year, cover or description)" : "");
    if (why) { (out[why] ||= []).push(b.title); continue; }
    // a coming edition of an owned book stands on its own in Coming Soon, marked as a reissue
    const older = b.shelf === "upcoming" && b.publishDate && b.isbn13 && own.find((x) => PUBLISHED.has(x.shelf) && x.isbn13 !== b.isbn13 && volKey(x.title) === volKey(b.title) && (otherEdition(x, b) || sameWork(x, b)));
    if (older) { b.newEdition = true; found.push(b); continue; }
    if (own.some((x) => otherEdition(x, b))) { (out["older edition or volume of a listed book"] ||= []).push(b.title); continue; }
    const o = own.find((x) => sameWork(x, b)) || found.find((x) => sameWork(x, b));
    if (o) { fill(o, b); (out["another card of a book already listed"] ||= []).push(b.title); continue; }
    found.push(b);
  }
  // the owned copy and the Essential Canon entry of one reference book, in two editions: the newer one, marked canon
  for (const c of own.filter((b) => b.isCanon)) {
    const o = own.find((x) => x !== c && !x.isCanon && otherEdition(x, c) && !volKey(c.title));
    if (!o) continue;
    o.isCanon = true; o.whyItMatters = o.whyItMatters || c.whyItMatters; o.sources = [...new Set([...o.sources, "canon"])]; own.splice(own.indexOf(c), 1);
  }
  books = [...own, ...found];
  // a date taken over from another card moves the book: year, order and shelf follow it
  for (const b of books) { const d = finalize({ ...b, hint: b.topics, forthcoming: b.shelf === "announced" || (b.shelf === "upcoming" && !b.publishDate) }, today); for (const f of ["publishYear", "sortDate", "shelf", "isNew", "topics"]) b[f] = d[f]; if (d.newEdition) b.newEdition = true; else delete b.newEdition; }
  log(`  collection and Essential Canon: ${own.length}; found by the site: ${found.length} (${carried} from earlier runs)`);
  for (const [k, v] of Object.entries(out)) { log(`  left out, ${k}: ${v.length}`); for (const t of v) dbg("left out:", k, "|", t); }
}
// One work, one card; then the reading by Gemini of what the site found itself (new books only, answers kept)
{ const r = foldRepeats(books, { same: suppCfg.same, owned: inCollection }); if (r.folded.length) log(`  one work on two cards: ${r.folded.map(([a, b]) => `${a} → ${b}`).join("; ")}`); books = r.books; }
if (DISCOVER) {
  const fixed = (b) => inCollection(b) || (b.sources || []).some((x) => x === "supplement" || x === "manual"), r = await screenBooks(books, state, { fixed, log });
  if (r.asked || r.drop.size || r.same.length) log(`  Gemini screen: ${r.asked} requests, ${r.drop.size} left out${r.drop.size ? " (" + [...r.drop].map(([b, w]) => `${b.title}: ${w}`).join("; ") + ")" : ""}, ${r.same.length} joined`);
  books = foldRepeats(books.filter((b) => !r.drop.has(b)), { extra: r.same, owned: inCollection }).books;
}
const missing = canonCfg.filter((c) => !books.some((b) => b.isCanon && titleKey(b.title) === titleKey(c.title)));
if (missing.length) log("  Essential Canon missing: " + missing.map((c) => c.title).join("; "));
// Covers (11 Dec 2026: wrong and repeated covers): a cover from Google Books or Open Library is downloaded and kept
// only when it is an image of a real size; one image (same bytes) on two different books is a placeholder or a
// mix-up and is dropped from both; the same store image file on two different titles too. A dropped cover shows
// the typographic jacket.
// A cover or description this run did not find again keeps its last value (a source that is down never empties a field)
let kept = 0;
for (const b of books) {
  const p = prevBooks.get(b.id) || prevByKey.get(cacheKey(b));
  if (!p || mixedLinks(p, personalCfg) || !sameBook({ title: b.title }, p)) continue;
  for (const f of ["coverUrl", "description"]) if (!b[f] && p[f]) { b[f] = p[f]; kept++; }
}
if (kept) log(`  ${kept} covers and descriptions kept from the previous catalogue`);
// Curated records that are kept exactly as written take the place of every other listing of the same books
{ const n = books.length; books = applyExact(books, supp, suppCfg.exactSeries, today); if (books.length !== n) log(`  exact records: ${n} → ${books.length} books`); }
{ const out = leftOut(suppCfg.leaveOut), n = books.length; books = books.filter((b) => !out(b)); if (books.length !== n) log(`  left out at the owner's request: ${n - books.length}`); }
const coverStats = await checkCovers(books);
log(`  covers: ${coverStats.checked} checked, ${coverStats.dropped} dropped (${coverStats.why.join(", ") || "none"})`);
// Coming soon: nearest date first; Published: newest first
const soon = (b) => !PUBLISHED.has(b.shelf);
books.sort((a, b) => (soon(a) === soon(b) ? 0 : soon(a) ? -1 : 1)
  || (soon(a) ? a.sortDate.localeCompare(b.sortDate) : (b.sortDate === "9999-99-99" ? "" : b.sortDate).localeCompare(a.sortDate === "9999-99-99" ? "" : a.sortDate))
  || a.title.localeCompare(b.title));

const out = {
  meta: {
    generatedAt: new Date(NOW).toISOString().replace(/\.\d+Z$/, "Z"), today,
    totalBooks: books.length, upcomingCount: books.filter((b) => b.shelf === "upcoming").length, announcedCount: books.filter((b) => b.shelf === "announced").length,
    publishedCount: books.filter((b) => PUBLISHED.has(b.shelf)).length, wikidataResolved: biblio.resolved, biblioScanned: biblio.scanned, radar, cacheV: CACHE_V, olScanned: olSweep.scanned,
    newReleasesCount: books.filter((b) => b.isNew).length, canonCount: books.filter((b) => b.isCanon).length,
    dopBooksCount: books.filter((b) => b.matchedDops.length).length, rosterSize: roster.length, dopsScanned: sweep.scanned,
    pressCount: books.reduce((n, b) => n + b.pressLinks.length, 0), pressStories: stories.length, sources: SOURCES,
  },
  books,
};
// Personal Calibre seeds are curated local records, not evidence that external catalogues are healthy.
// A narrower scope is a decision, not a collapse: the previous file is measured by the same rule
const prevInScope = prev && Array.isArray(prev.books) ? prev.books.filter((b) => (OWNED ? inCollection(b) : !DISCOVER || inCollection(b) || !(discoveryReject(b) || discoveryBare(b)))) : [];
const prevSourceBooks = prevInScope.length
  ? prevInScope.filter((b) => !b.isCanon && (b.sources || []).some((s) => s !== "personal-library")).length
  : 0;
const v = validateBooks(out, { canon: canonCfg.length, prevTotal: prev && prev.meta ? (SCOPE === "all" ? prev.meta.totalBooks : prevInScope.length) : 0, prevNonCanon: prevSourceBooks, force: FORCE });
if (DEBUG) for (const b of books.filter((x) => x.shelf === "upcoming" || x.isNew || x.matchedDops.length).slice(0, 80)) dbg("book", b.shelf, b.publishDate, "|", b.title, "|", b.authors.join(", "), "|", b.publisher, "|", b.sources.join("+"), b.coverUrl ? "cover" : "no cover", b.matchedDops.length ? "| DoP: " + b.matchedDops.join(", ") : "");
log(`Books: ${out.meta.totalBooks} (${out.meta.upcomingCount} coming soon, ${out.meta.announcedCount} announced, ${out.meta.publishedCount} published of which ${out.meta.newReleasesCount} in the last 12 months, ${out.meta.canonCount} canon, ${out.meta.dopBooksCount} by or about a cinematographer, ${out.meta.pressCount} press links)`);
if (!v.ok) { log("Not written: " + v.errors.join("; ")); process.exit(1); }
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT + ".tmp", JSON.stringify(out));
fs.renameSync(OUT + ".tmp", OUT);
// The author cursor is saved only with a catalogue that was written
fs.writeFileSync(STATE_F + ".tmp", JSON.stringify({ ...state, v: 1, updatedAt: new Date(NOW).toISOString() }));
fs.renameSync(STATE_F + ".tmp", STATE_F);
log("Written " + path.relative(ROOT, OUT));
