// Books tab pipeline (11 Dec 2026): helpers of scripts/lib/book-utils.mjs, and scripts/fetch-books.mjs against a mock
// server standing in for every source (Shopify stores, publisher pages, Google Books, Open Library), including a
// blocked publisher, a run where everything fails (the previous file is kept) and validation.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import * as U from "../scripts/lib/book-utils.mjs";
import { validateBooks } from "../scripts/validate-books.mjs";

let failed = 0;
const ok = (c, m) => { console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) failed++; };
const T = "2026-12-11";

// ---------- helpers ----------
ok(U.isbn13("978-3-7544-0157-6") === "9783754401576" && U.isbn13("9783754401577") === null && U.isbn13("0240812093") !== null, "ISBN-13: hyphens removed, check digit verified, ISBN-10 converted");
ok(U.parseDate("12 March 2027") === "2027-03-12" && U.parseDate("March 2027") === "2027-03" && U.parseDate("2027") === "2027" && U.parseDate("2026-08-31T00:00:00Z") === "2026-08-31" && U.parseDate("soon") === null, "dates: day, month, year precision; junk → null");
ok(U.dateFromText("Hardback. Publication date: 5 May 2027. 240 pages") === "2027-05-05" && U.dateFromText("A great book") === null, "a publication date stated in a description is read; none is invented");
ok(U.shelfOf({ publishDate: "2027-02" }, T) === "upcoming" && U.shelfOf({ publishDate: "2026-12" }, T) === "new_release" && U.shelfOf({ publishDate: "2026-06-01" }, T) === "new_release" && U.shelfOf({ publishDate: "2024-01-01" }, T) === "catalog" && U.shelfOf({ publishDate: "2026" }, T) === "new_release" && U.shelfOf({ publishDate: "2025" }, T) === "catalog", "shelves by date (a month counts as upcoming only when after this month)");
ok(U.shelfOf({ preorder: true, publishDate: "2015-05-15" }, T) === "catalog" && U.shelfOf({ preorder: true, publishDate: null }, T) === "upcoming" && U.shelfOf({ isCanon: true, publishDate: "2026" }, T) === "canon", "pre-order without a date is upcoming; a stale pre-order flag is not; canon stays canon");
ok(JSON.stringify(U.topicsOf("The Cine Lens Manual")) === '["lenses-tech"]' && U.topicsOf("Masters of Light: Conversations with Contemporary Cinematographers").includes("interviews-monographs") && U.topicsOf("Film Directing Shot by Shot").includes("directing-craft"), "topics by deterministic keyword rules");
ok(JSON.stringify(U.cleanAuthors(["Jeffrey A. Okun, VES", "Jeffrey A. Okun", "Roger Deakins ASC"])) === '["Jeffrey A. Okun","Roger Deakins"]', "authors once each, without post-nominal letters");
const shop = (title, extra = {}) => ({ title, handle: U.slugify(title), body_html: "<p>About the book.</p>", tags: [], product_type: "", variants: [{ sku: "", available: true }], images: [{ src: "//cdn.shopify.com/a.jpg" }], ...extra });
const so = { source: "asc-store", label: "ASC Store", base: "https://store.ascmag.com", noMagazines: true, noBundles: true };
ok(U.fromShopify(shop("Painting with Light"), so) && !U.fromShopify(shop("AC Manual + Reflections + Cap"), so) && !U.fromShopify(shop("ASC Logo Cap"), so) && !U.fromShopify(shop("The Revenant Blu-ray"), so) && !U.fromShopify(shop("American Cinematographer Magazine Back Issue"), so) && !U.fromShopify(shop("FD Times Digital Subscription"), so), "Shopify: books kept; bundles, caps, discs, magazines and subscriptions left out");
const pre = U.fromShopify(shop("VISCIN", { tags: ["Pre-order"], variants: [{ sku: "9783754401576" }] }), { source: "mack", label: "MACK", base: "https://mackbooks.co.uk" });
ok(pre && pre.preorder && pre.isbn13 === "9783754401576" && pre.coverUrl === "https://cdn.shopify.com/a.jpg" && pre.publishDate === null && pre.links[0].url === "https://mackbooks.co.uk/products/viscin", "Shopify: pre-order tag, ISBN from the SKU, https cover, no date invented");
const ld = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","mainEntity":{"@type":"Book","name":"Suddenly Something Clicked","author":{"@type":"Person","name":"Walter Murch"},"datePublished":"2027-01-14","image":"https://www.faber.co.uk/c.jpg","isbn":"9780571397099","publisher":{"@type":"Organization","name":"Faber & Faber"},"offers":{"@type":"Offer","availability":"https://schema.org/PreOrder"}}}</script>`;
const pp = U.fromProductPage(ld, "https://www.faber.co.uk/product/9780571397099-x/", { source: "faber", publisher: "Faber & Faber" });
ok(pp && pp.title === "Suddenly Something Clicked" && pp.authors[0] === "Walter Murch" && pp.publishDate === "2027-01-14" && pp.isbn13 === "9780571397099" && pp.preorder, "publisher page: JSON-LD Book (author, date, ISBN, pre-order)");
const merged = U.dedupe([{ title: "Painting with Light", authors: ["John Alton"], links: [{ label: "ASC Store", url: "https://store.ascmag.com/p" }], sources: ["asc-store"], coverUrl: "https://books.google.com/t.jpg" }, { title: "Painting With Light", authors: ["John Alton"], isbn13: "9780520089495", publishDate: "1995-09", links: [{ label: "Open Library", url: "https://openlibrary.org/b" }], sources: ["open-library"], coverUrl: "https://covers.openlibrary.org/b/id/1-L.jpg" }]);
ok(merged.length === 1 && merged[0].isbn13 === "9780520089495" && merged[0].links.length === 2 && /openlibrary/.test(merged[0].coverUrl) && merged[0].sources.length === 2, "dedupe by title + author: ISBN, links, sources combined; larger cover kept");
const press = U.pressFor({ title: "Painting with Light", authors: ["John Alton"] }, [{ t: "A new book on John Alton: Painting with Light reissued", s: "ASC", u: "https://theasc.com/a" }, { t: "Painting with light: how Deakins lit Blade Runner", s: "X", u: "https://x.com/b" }, { t: "Reflections on the festival", s: "Y", u: "https://y.com/c" }]);
ok(press.length === 1 && press[0].url === "https://theasc.com/a", "in the press: title AND author surname in a book story; a generic phrase does not match");
ok(U.pressFor({ title: "Reflections", authors: ["Benjamin Bergery"] }, [{ t: "Reflections on the festival: a new book season", s: "Y", u: "https://y.com/c" }]).length === 0, "in the press: a short common title needs the author too");

// ---------- validation ----------
const fin = (o) => U.finalize({ links: [], sources: ["x"], ...o }, T);
const good = (books) => ({ meta: { generatedAt: T, totalBooks: books.length, upcomingCount: books.filter((b) => b.shelf === "upcoming").length, newReleasesCount: books.filter((b) => b.shelf === "new_release").length, canonCount: books.filter((b) => b.isCanon).length, sources: [] }, books });
const B1 = [fin({ title: "A", isbn13: "9780520089495" }), fin({ title: "B", isCanon: true })];
ok(validateBooks(good(B1)).ok, "validation: a well-formed file passes");
ok(!validateBooks(good([B1[0], { ...B1[0] }])).ok, "validation: duplicate ids/ISBNs refused");
ok(!validateBooks(good([{ ...B1[0], coverUrl: "http://x/y.jpg" }])).ok && !validateBooks(good([{ ...B1[0], title: "undefined" }])).ok, "validation: http URLs and 'undefined' refused");
ok(!validateBooks(good(B1), { canon: 5 }).ok && !validateBooks(good(B1), { prevTotal: 10 }).ok && !validateBooks(good(B1), { prevNonCanon: 20 }).ok && validateBooks(good(B1), { prevTotal: 10, force: true }).ok, "validation: missing canon entries or a collapse to under half refused (unless forced)");
{ // regression 11/12/2026: two canon entries a lookup gave one ISBN were merged → 32 of 33, catalogue refused
  const s = (title, a) => ({ title, authors: [a], isbn13: "9780240812090", isCanon: true, isCanonSeed: true, sources: ["canon"], links: [] });
  const D = U.dedupe([s("Film Lighting", "Kris Malkiewicz"), s("Cinematography", "Kris Malkiewicz"), { title: "Film Lighting", authors: [], isbn13: null, sources: ["mack"], links: [] }]);
  ok(D.length === 2 && D.filter((b) => b.isbn13).length === 1 && D[0].sources.includes("mack"), "dedupe: two Essential Canon entries never merge; a shared ISBN stays with the first; a store listing still merges");
}

// ---------- fetch-books.mjs against a mock ----------
const products = { products: [shop("Painting with Light"), shop("AC Manual + Reflections + Cap"), shop("Shooting the Future", { tags: ["Coming soon"] }), ...Array.from({ length: 12 }, (_, i) => shop("Lighting Handbook Volume " + (i + 1)))] };
const fab = `<a href="https://www.faber.co.uk/product/9780571397099-suddenly/">x</a><a href="https://www.faber.co.uk/product/9780571400836-poems/">y</a>`;
const fabPage = (film) => `<body class="product_cat-${film ? "film" : "poetry"}">${ld}</body>`;
let blockAll = false;
const srv = http.createServer((q, s) => {
  const u = q.url, json = (o) => { s.writeHead(200, { "content-type": "application/json" }); s.end(JSON.stringify(o)); }, html = (h) => { s.writeHead(200, { "content-type": "text/html" }); s.end(h); };
  if (blockAll && !u.startsWith("/books/v1") && !u.startsWith("/api/books") && !u.startsWith("/search.json")) { s.writeHead(503); return s.end(); }
  if (/\/collections\/[^/]+\/products\.json/.test(u)) return json(/books-videos/.test(u) ? products : { products: [] });
  if (u.startsWith("/uk/academic")) { s.writeHead(403); return s.end("blocked"); }
  if (u.startsWith("/product-category/non-fiction/film")) return html(fab);
  if (u.startsWith("/product/9780571397099")) return html(fabPage(true));
  if (u.startsWith("/product/9780571400836")) return html(fabPage(false));
  if (u.startsWith("/books/v1/volumes")) return json(/isbn:9780571397099/.test(decodeURIComponent(u)) ? { items: [{ volumeInfo: { title: "Suddenly Something Clicked", subtitle: "The Languages of Film Editing", authors: ["Walter Murch"], publisher: "Faber & Faber", publishedDate: "2027-01-14", pageCount: 320, industryIdentifiers: [{ type: "ISBN_13", identifier: "9780571397099" }], canonicalVolumeLink: "https://books.google.com/x" } }] } : { items: [] });
  if (u.startsWith("/api/books")) return json({});
  if (u.startsWith("/search.json")) return json({ docs: [] });
  s.writeHead(404); s.end();
});
await new Promise((r) => srv.listen(0, r));
const base = `http://127.0.0.1:${srv.address().port}`;
const env = { ...process.env, GOOGLE_BOOKS_KEY: "test-key" };
for (const id of ["ASC_STORE", "MACK", "A24_SHOP", "ROUTLEDGE", "BLOOMSBURY", "FABER", "MWP", "TASCHEN", "GOOGLE_BOOKS", "OPEN_LIBRARY"]) env["BOOKS_BASE_" + id] = base;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "books-"));
fs.mkdirSync(path.join(root, "config"), { recursive: true });
fs.copyFileSync(path.resolve("config/books-canon.json"), path.join(root, "config/books-canon.json"));
fs.mkdirSync(path.join(root, "data/feed/days"), { recursive: true });
fs.writeFileSync(path.join(root, "data/feed/days/2026-12-01.json"), JSON.stringify([{ id: "f1", t: "Walter Murch's new book Suddenly Something Clicked explores editing", u: "https://theasc.com/murch", s: "American Cinematographer", p: "2026-12-01T10:00:00Z" }]));
const run = (...a) => new Promise((res) => execFile(process.execPath, [path.resolve("scripts/fetch-books.mjs"), "--root", root, "--now", "2026-12-11T05:00:00Z", ...a], { env, timeout: 120000 }, (e, out) => res({ code: e ? e.code : 0, out })));
const read = () => JSON.parse(fs.readFileSync(path.join(root, "data/books.json"), "utf8"));
let r = await run();
let j = read();
const by = (t) => j.books.find((b) => b.title === t);
const src = (id) => j.meta.sources.find((s) => s.id === id) || {};
ok(r.code === 0 && validateBooks(j).ok, "fetch-books: writes a valid data/books.json");
ok(by("Painting with Light") && by("Painting with Light").isCanon && by("Painting with Light").links.some((l) => l.label === "ASC Store") && !j.books.some((b) => /\+ Cap/.test(b.title)), "ASC Store book merged with the canon entry; bundle left out");
ok(by("Shooting the Future") && by("Shooting the Future").shelf === "upcoming" && by("Shooting the Future").publishDate === null, "Shopify 'Coming soon' → upcoming, no date invented");
const sm = by("Suddenly Something Clicked");
ok(sm && sm.shelf === "upcoming" && sm.publishDate === "2027-01-14" && sm.pageCount === 320 && sm.subtitle && !j.books.some((b) => b.isbn13 === "9780571400836"), "publisher page + Google enrichment; a page outside the film category left out");
ok(sm && sm.pressLinks.length === 1 && sm.pressLinks[0].url === "https://theasc.com/murch", "in the press: matched from the news archive");
ok(src("bloomsbury").status === "error" && /403/.test(src("bloomsbury").note) && src("faber").status === "ok", "a blocked publisher is logged as error and the others go on");
ok(j.meta.canonCount === 33 && j.meta.totalBooks === j.books.length, "all 33 canon books kept, counts match");
blockAll = true;
const before = fs.readFileSync(path.join(root, "data/books.json"), "utf8");
r = await run();
ok(r.code === 1 && /under half/.test(r.out) && fs.readFileSync(path.join(root, "data/books.json"), "utf8") === before, "every source down: the new list collapses, the previous file is kept (exit 1)");
srv.close();
console.log(failed ? `Books test: ${failed} failures` : "Books test: all passed");
process.exit(failed ? 1 : 0);
