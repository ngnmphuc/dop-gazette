// Books tab pipeline (11 Dec 2026): helpers of scripts/lib/book-utils.mjs, and scripts/fetch-books.mjs against a mock
// server standing in for every source (Shopify stores, Damiani, publisher pages, Google Books, Open Library), including
// a blocked publisher, the cinematographer author sweep (namesakes, spam, the cursor), a run where everything fails
// (the previous file is kept) and validation.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as U from "../scripts/lib/book-utils.mjs";
import { validateBooks } from "../scripts/validate-books.mjs";
import * as N from "../scripts/lib/dop-names.mjs";
import { parseBiblioHtml } from "../scripts/lib/biblio.mjs";

let failed = 0;
const ok = (c, m) => { console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) failed++; };
const T = "2026-12-11";

// ---------- helpers ----------
ok(U.relevantBook({ title: "Ciak di luce", sources: ["supplement"] }) && U.discoveryReject({ title: "Ciak di luce", authors: ["Vittorio Storaro"], sources: ["supplement"] }) === "" && !U.relevantBook({ title: "Ciak di luce", sources: ["crossref"] }), "a title of the curated bibliography needs no film word");
for (const [title, subtitle] of [["The Primordial Mind in the Work of Wilfred Bion", "Between Light and Shadow"], ["Design in Public Health Crises", "The Power of Empathy in Visual Storytelling"], ["Capitalism and the World Economy", "The Light and Shadow of Globalization"], ["Data Visualization", "A Guide to Visual Storytelling for Libraries"], ["Towards Embodied Performance", "Directing and the Art of Composition"], ["Tacitean Visual Narrative", null]])
  ok(!U.visualBook({ title, subtitle }) && !!U.discoveryReject({ title, subtitle, authors: ["A B"], sources: ["crossref"] }), "a figure of speech in a subtitle is not a book on light: " + title);
ok(["Light Science & Magic", "Framed Ink, Volume 1", "Mastering Composition", "Interaction of Color", "Perspective Made Easy", "Light for Visual Artists", "The Filmmaker's Eye"].every((title) => U.visualBook({ title })), "the owner's own books on light, composition and color qualify");
{ const f = (t, o = {}) => U.finalize({ title: t, authors: ["A B"], links: [], sources: ["x"], publishDate: "2026-10-01", ...o }, "2026-12-11");
  ok(f("Mastering Composition").topics.includes("visual") && f("Set Lighting Technician's Handbook").topics.includes("visual") && !f("Directing Actors").topics.includes("visual"), "topic: light, color and composition");
  ok(f("Light Science & Magic", { subtitle: "Seventh Edition" }).newEdition === true && !f("Mastering Composition").newEdition && !f("Light Science & Magic, 5th Edition", { publishDate: "2015" }).newEdition, "a new edition out this year is marked; an old one is not"); }
ok(U.isbn13("978-3-7544-0157-6") === "9783754401576" && U.isbn13("9783754401577") === null && U.isbn13("0240812093") !== null, "ISBN-13: hyphens removed, check digit verified, ISBN-10 converted");
ok(U.parseDate("12 March 2027") === "2027-03-12" && U.parseDate("March 2027") === "2027-03" && U.parseDate("2027") === "2027" && U.parseDate("2026-08-31T00:00:00Z") === "2026-08-31" && U.parseDate("soon") === null, "dates: day, month, year precision; junk → null");
ok(U.dateFromText("Hardback. Publication date: 5 May 2027. 240 pages") === "2027-05-05" && U.dateFromText("A great book") === null, "a publication date stated in a description is read; none is invented");
ok(U.shelfOf({ publishDate: "2027-02" }, T) === "upcoming" && U.shelfOf({ publishDate: "2026-12" }, T) === "new_release" && U.shelfOf({ publishDate: "2024-01-01" }, T) === "backlist" && U.shelfOf({ publishDate: "2024", isCanon: true }, T) === "canon" && U.shelfOf({ publishDate: "2027-03", isCanon: true }, T) === "upcoming" && U.isNewRelease({ publishDate: "2026-06-01" }, T) && !U.isNewRelease({ publishDate: "2025" }, T), "shelves: upcoming (after today, a canon book too) / new_release (12 months) / canon / backlist");
ok(U.shelfOf({ preorder: true, publishDate: "2015-05-15" }, T) === "backlist" && U.shelfOf({ preorder: true, publishDate: null }, T) === "upcoming" && U.shelfOf({ forthcoming: true, publishDate: null }, T) === "announced" && U.shelfOf({ forthcoming: true, publishDate: null, isbn13: "9780000000002" }, T) === "upcoming", "a pre-order without a date is upcoming; a forthcoming work without date or ISBN is announced; a stale pre-order flag is not");
{ const f = U.finalize({ title: "X", links: [], sources: ["x"], publishDate: "2003-06" }, T), g = U.finalize({ title: "Y", links: [], sources: ["x"], publishDate: null, forthcoming: true }, T);
  ok(f.sortDate === "2003-06-00" && f.publishYear === 2003 && g.sortDate === "9999-99-99" && g.publishYear === null && g.shelf === "announced", "sortDate (YYYY-MM-DD, 00 for an unknown month or day, undated last) and publishYear"); }
{ // Records kept exactly as written (24 Dec 2026): the volumes of one series that catalogues mix up
  const T = "2026-12-24", cfg = JSON.parse(fs.readFileSync(path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "config/books-biblio-supplements.json"), "utf8"));
  const mixed = [
    { id: "a", title: "Writing with Light: Volume 1", subtitle: "The Muses", authors: ["Vittorio Storaro"], isbn13: "9788891820181", isbns: ["9788891820181"], links: [], isCanon: true, whyItMatters: "why" },
    { id: "b", title: "Storaro WRITING WITH LIGHT - Vol.4", authors: ["Vittorio Storaro"], isbn13: "9788837075668", isbns: [], links: [] },
    { id: "c", title: "Writing with Light", authors: ["Somebody Else"], isbn13: "9780000000002", isbns: [], links: [] },
    { id: "d", title: "Masters of Light", authors: ["Dennis Schaefer"], isbn13: "9780520053366", isbns: [], links: [] }];
  const O = U.applyExact(mixed, cfg.books, cfg.exactSeries, T), S = O.filter((b) => /^Writing with Light, Vol\. \d/.test(b.title));
  ok(S.length === 4 && S.map((b) => b.publishDate.slice(0, 4)).join() === "2001,2002,2003,2019" && new Set(S.map((b) => b.isbn13)).size === 4 && new Set(S.map((b) => b.coverUrl)).size === 4 && S.every((b) => b.coverUrl && b.links.length), "Storaro's Writing with Light: four volumes, each with its own date, ISBN and cover");
  ok(!O.some((b) => b.id === "a" || b.id === "b") && O.some((b) => b.id === "c") && O.some((b) => b.id === "d") && O.filter((b) => b.isCanon).length === 1 && S[0].whyItMatters === "why", "exact records replace the mixed-up listings; another author's book of that name and other books stay; one stands for the canon title");
  ok(new Set(O.map((b) => b.id)).size === O.length && U.applyExact(O, cfg.books, cfg.exactSeries, T).length === O.length, "exact records: no repeated id, and a second run changes nothing");
  const R = U.finalize(U.dedupe([{ title: "Film Lighting", authors: ["Kris Malkiewicz"], isbn13: "9781439169063", publishDate: "2012-02-07", links: [], sources: ["x"] }, { title: "Film Lighting", authors: ["Kris Malkiewicz"], isbn13: "9781668000007", publishDate: "2027-05-04", links: [], sources: ["y"] }])[0], T);
  ok(R.shelf === "upcoming" && R.newEdition === true && R.isbn13 === "9781668000007", "a coming edition of a published book is in Coming Soon, marked as a reissue");
}
{ const D = U.dedupe(["Writing with Light: Vol. 1 The Light", "Writing with Light: Vol. 2 Colors", "Writing with Light, Volume II: Colors", "Writing with Light"].map((t) => ({ title: t, authors: ["Vittorio Storaro"], sources: ["x"], links: [] })));
  ok(D.length === 3, "volumes kept apart: Vol. 1, Vol. 2 (= Volume II) and the omnibus (" + D.map((b) => b.title).join(" | ") + ")"); }
ok(U.seasonDate("Spring 2027") === "2027-03" && U.seasonDate("Summer 2027") === "2027-06" && U.seasonDate("Fall/Autumn 2027") === "2027-09" && U.seasonDate("Winter 2027") === "2027-01" && U.seasonDate("Primavera 2027") === "2027-03" && U.dateFromText("Publication: Spring 2027. 160 pages") === "2027-03", "publisher seasons → months (spring 03, summer 06, fall 09, winter 01; Italian too)");
ok(!U.filmRelevant({ title: "The Street Photographer's Manual" }) && !U.filmRelevant({ title: "The Minimalist Photographer" }) && !U.filmRelevant({ title: "The Street Photographer's Manual" }), "photography-only how-to books are excluded from discovery");
ok(!U.filmRelevant({ title: "Art That Changed the World" }) && !U.filmRelevant({ title: "Gardner's Art Through the Ages" }) && !U.filmRelevant({ title: "Art & Fear" }), "general art-history and artist-career books without visual-form focus are excluded");
ok(U.filmRelevant({ title: "Lighting for Cinematography" }) && U.filmRelevant({ title: "Stage Lighting for Film and Television" }) && U.filmRelevant({ title: "The Cinematographer's Canvas", description: "A cinematography guide to painting with light and shadow." }) && !U.filmRelevant({ title: "Stage Lighting Design" }) && U.filmRelevant({ title: "Composition and Design" }) && U.filmRelevant({ title: "Perspective Drawing" }) && U.filmRelevant({ title: "The Photographer's Eye: A Graphic Guide to Composition and Design" }) && !U.filmRelevant({ title: "Elements of Musical Composition" }) && !U.filmRelevant({ title: "English Composition" }) && !U.filmRelevant({ title: "Lighting for Interior Design" }), "light, composition, color and perspective belong even when the title never says film (24 Dec 2026); stage, music, writing and interiors stay out");
ok(JSON.stringify(U.topicsOf("The Cine Lens Manual")) === '["cinematography"]' && JSON.stringify(U.topicsOf("Film Directing Shot by Shot")) === '["filmmaking"]' && JSON.stringify(U.topicsOf("Impressions", [], ["Roger Deakins"])) === '["cinematography"]', "two topics: cinematography (and every book by or about a cinematographer) / filmmaking");
ok(U.isScreenplay({ title: "Moonlight Screenplay Book" }) && U.isScreenplay({ title: "The Odyssey (Screenplay)" }) && U.isScreenplay({ title: "Betrayal (Playscript)" }) && U.isScreenplay({ title: "Untitled", description: "The screenplay of Martin McDonagh's new film." }) && !U.isScreenplay({ title: "Psychology for Screenwriters: Building Conflict in Your Script" }) && !U.isScreenplay({ title: "The Hollywood Standard: The Complete and Authoritative Guide to Script Format and Style" }) && !U.isScreenplay({ title: "Do the Right Thing: Five Screenplays that Embrace Diversity" }), "screenplay editions out; books about screenwriting kept");
ok(U.lowContent({ title: "Roger Deakins Coloring Book" }) && U.lowContent({ title: "Notebook", subtitle: "Blank Lined Journal 6x9" }) && !U.lowContent({ title: "A Cinematographer's Notebook" }) && U.lowContent({ title: "Summary of Byways" }), "low-content records (colouring, blank journals, summaries) refused; a real notebook title kept");
{ // roster: Watchlist + master, normalisation, matching
  const R = N.buildRoster({ names: [{ name: "Roger Deakins" }, { name: "Ben Davis" }, { name: "Edward Lachman", hints: ["Ed Lachman", "ja:x"] }] }, { commonSurnames: ["davis"], dops: [{ name: "Roger Deakins", aka: ["Roger A. Deakins"] }, { name: "John Alton" }] });
  const d = R.find((x) => x.name === "Roger Deakins");
  ok(R.length === 4 && d.watch && N.dopOfAuthor(R, "Sir Roger A. Deakins, ASC, BSC") === d && N.dopOfAuthor(R, "Roger A Deakins") === d && N.dopOfAuthor(R, "Roger Moore") === null && N.dopOfAuthor(R, "Ed Lachman").name === "Edward Lachman", "names: honorifics, society letters and middle initials ignored; Watchlist aka used; no partial match");
  ok(R.find((x) => x.name === "Ben Davis").common && !d.common && N.dopsInText(R, "the second photo monograph by Sir Roger A Deakins").length === 1 && !N.dopsInText(R, "Deakins and Davis").length && N.byDop(d, "Impressions is the second photo monograph by award-winning cinematographer Sir Roger A Deakins"), "common names flagged; a full name found in text; 'by … name' read");
}
ok(JSON.stringify(U.cleanAuthors(["Jeffrey A. Okun, VES", "Jeffrey A. Okun", "Roger Deakins ASC"])) === '["Jeffrey A. Okun","Roger Deakins"]', "authors once each, without post-nominal letters");
const shop = (title, extra = {}) => ({ title, handle: U.slugify(title), body_html: "<p>About the book.</p>", tags: [], product_type: "", variants: [{ sku: "", available: true }], images: [{ src: "//cdn.shopify.com/a.jpg" }], ...extra });
const so = { source: "asc-store", label: "ASC Store", base: "https://store.ascmag.com", noMagazines: true, noBundles: true };
ok(U.fromShopify(shop("Painting with Light"), so) && !U.fromShopify(shop("AC Manual + Reflections + Cap"), so) && !U.fromShopify(shop("ASC Logo Cap"), so) && !U.fromShopify(shop("The Revenant Blu-ray"), so) && !U.fromShopify(shop("American Cinematographer Magazine Back Issue"), so) && !U.fromShopify(shop("FD Times Digital Subscription"), so), "Shopify: books kept; bundles, caps, discs, magazines and subscriptions left out");
const pre = U.fromShopify(shop("VISCIN", { tags: ["Pre-order"], variants: [{ sku: "9783754401576" }] }), { source: "mack", label: "MACK", base: "https://mackbooks.co.uk" });
ok(pre && pre.preorder && pre.isbn13 === "9783754401576" && pre.coverUrl === "https://cdn.shopify.com/a.jpg" && pre.publishDate === null && pre.links[0].url === "https://mackbooks.co.uk/products/viscin", "Shopify: pre-order tag, ISBN from the SKU, https cover, no date invented");
ok(U.relevantBook({ title: "Shooting the Future", preorder: true, sources: ["asc-store"] }), "specialist-store forthcoming books pass the final relevance gate without relying on title keywords");
const grammarEdition = U.dedupe([
  { title: "Grammar of the Shot  Fifth Edition", authors: [], coverUrl: "https://cdn.shopify.com/grammar.jpg", sources: ["asc-store"], links: [{ label: "ASC Store", url: "https://store.ascmag.com/products/grammar" }] },
  { title: "Grammar of the Shot", authors: ["Roy Thompson", "Christopher Bowen"], isCanon: true, isCanonSeed: true, sources: ["canon"], links: [] },
]);
ok(grammarEdition.length === 1 && grammarEdition[0].title === "Grammar of the Shot" && grammarEdition[0].isCanon && grammarEdition[0].coverUrl === "https://cdn.shopify.com/grammar.jpg" && grammarEdition[0].links.some((l) => /grammar/.test(l.url)), "store Fifth Edition listing merges into the canon title and contributes its cover and link");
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
// The cinematographer's part when no source stated it (Update Books 11 Dec 2026: every store / sweep book had none)
{ // One work, one card; photobooks; what the owner left out; the reading by Gemini (28 Dec 2026)
  const T = [["Works 1998-2023 (Signed Edition)", "Works 1998-2023"], ["[SIGNED] Byways", "Byways"], ["Byways | Copia firmata", "Byways"], ["Night Pages – Collector's Edition with print", "Night Pages"], ["FOSS (signed and numbered edition)", "FOSS"], ["The James Bond Archives. “No Time To Die” Edition", "The James Bond Archives. “No Time To Die” Edition"], ["Signs and Meaning in the Cinema", "Signs and Meaning in the Cinema"]];
  ok(T.every(([a, b]) => U.plainTitle(a) === b), "a signed, numbered or used copy has the book's own title");
  const bk = (title, authors, publishYear, o = {}) => ({ title, authors, publishYear, publishDate: publishYear ? String(publishYear) : null, links: [{ url: "https://x.example/" + title.length + (o.id || "") }], sources: ["crossref"], isbns: [], matchedDops: [], ...o });
  const L = [bk("Shot Craft", ["Jay Holben"], 2023), bk("American Cinematographer's Shot Craft: Lessons, Tips & Techniques", ["Jay Holben"], 2023, { isbn13: "9798350928365" }), bk("Conversations with Jack Cardiff", ["Justin Bowyer"], 2014, { subtitle: "Art, Light and Direction in Cinema" }), bk("Conversations with Jack Cardiff: Art, Light and Direction in Cinema", ["Jack Cardiff"], 2003),
    bk("Directing", ["Michael Rabiger"], 2020), bk("Directing the Documentary", ["Michael Rabiger"], 2020), bk("What Is Cinema? Volume II", ["André Bazin"], 2004), bk("What Is Cinema? Volume I", ["André Bazin"], 2004), bk("100 Movies of the 1930s", ["Jürgen Müller"], 2026), bk("100 Movies of the 1950s", ["Jürgen Müller"], 2026), bk("Film Theory", ["Kevin McDonald"], 2022, { subtitle: "The Basics" }), bk("Film Theory", ["Thomas Elsaesser"], 2015, { subtitle: "An Introduction Through the Senses" }), bk("Master Shots Vol. 1", ["C. K."], null), bk("Master Shots", ["C. K."], 2011)];
  const r = U.foldRepeats(L, { same: [["Master Shots Vol. 1", "Master Shots"]] }), t = r.books.map((b) => b.title);
  ok(r.books.length === 11 && !t.includes("Shot Craft") && t.filter((x) => /Cardiff/.test(x)).length === 1 && t.includes("Directing") && t.includes("100 Movies of the 1950s") && t.filter((x) => x === "Film Theory").length === 2 && r.books.every((b) => b.links.length >= 1), "one work on two cards becomes one; volumes, decades and namesake titles stay apart");
  const S = JSON.parse(fs.readFileSync(fileURLToPath(new URL("../config/books-biblio-supplements.json", import.meta.url)), "utf8")), out = U.leftOut(S.leaveOut);
  const E = U.applyExact([bk("Buenos Aires", ["Jorge Borges"], 1990), bk("Buenos Aires", ["Christopher Doyle"], 1997)], S.books, S.exactSeries, "2026-12-28"), of = (n) => E.filter((b) => b.authors.includes(n));
  ok(of("Christopher Doyle").length === 9 && of("Mikiya Takimoto").length === 7 && of("Vittorio Storaro").length === 6 && of("Jorge Borges").length === 1 && S.books.every((b) => !b.isbn13 || U.isbn13(b.isbn13) === b.isbn13), "Doyle's and Takimoto's photobooks each once, with real ISBNs; another author's book of the same name is left alone");
  ok(out({ title: "Ciak di luce", authors: ["Federico Fellini", "Vittorio Storaro"] }) && out({ title: "Storaro, Covili", authors: [], matchedDops: ["Vittorio Storaro"] }) && !out({ title: "The Art of Cinematography", authors: ["Vittorio Storaro"] }), "books the owner left out stay out, whatever source lists them");
  ok(U.discoveryReject({ title: "Tokyo Nights", authors: ["Christopher Doyle"], matchedDops: ["Christopher Doyle"], description: "A photobook of the city.", sources: ["google-books"] }) === "" && U.discoveryReject({ title: "Fashion Now", authors: ["A. Critic"], matchedDops: ["Christopher Doyle"], description: "A photobook of fashion.", sources: ["google-books"] }) !== "", "a cinematographer's own photobook is kept; one that only mentions a cinematographer is not");
  ok(!U.discoveryBare({ authors: ["A"], publishDate: "2027-05", shelf: "upcoming", publisher: "Routledge", title: "Lighting for Cinematography" }) && U.discoveryBare({ authors: ["A"], publishDate: "2012", shelf: "backlist", publisher: "Routledge", title: "Lighting for Cinematography" }), "a coming craft book of a trusted publisher needs no cover yet");
  const { screenBooks } = await import("../scripts/lib/book-screen.mjs"), B = [bk("Lighting the Scene", ["Ann Lee"], 2020), bk("Fish of the North Sea", ["Bo Ek"], 2020), bk("Color Grading Craft", ["Cy Oz"], 2019), bk("Color Grading Craft Handbook", ["Cy Oz"], 2021), bk("Owned Fish", ["Me"], 2000), bk("Editing", ["Di Fo"], 2001), bk("Framing", ["Ed Go"], 2002)], st = {};
  let n = 0; const g = async () => { n++; return { ok: true, data: { items: [{ n: 0, keep: true, reason: "ok", sameAs: 5 }, { n: 1, keep: false, reason: "not_film_or_visual_craft" }, { n: 2, keep: true, reason: "ok", sameAs: 3 }, { n: 3, keep: true, reason: "ok" }, { n: 4, keep: true, reason: "ok" }, { n: 5, keep: true, reason: "ok" }] } }; };
  const o = { fixed: (b) => b.title === "Owned Fish", log: () => {} }, s1 = await screenBooks(B, st, { ...o, geminiFn: g }), s2 = await screenBooks(B, st, { ...o, geminiFn: g });
  const s3 = await screenBooks(B, {}, { ...o, geminiFn: async () => ({ ok: true, data: { items: B.map((_, i) => ({ n: i, keep: false, reason: "script_or_novel" })) } }) }), s4 = await screenBooks(B, {}, { ...o, geminiFn: async () => ({ ok: false, reason: "quota_exhausted" }) });
  ok(n === 1 && s1.drop.size === 1 && [...s1.drop.keys()][0].title === "Fish of the North Sea" && s1.same.length === 1 && s1.same[0][0].title === "Color Grading Craft" && s2.drop.size === 1 && !s3.drop.size && !s4.drop.size, "Gemini takes out one off-topic find and joins a likely repeat, once per book; a wild answer or no quota changes nothing, and owned books are never asked about");
}
ok(fin({ title: "Byways", authors: ["Roger A. Deakins"], matchedDops: ["Roger Deakins"] }).contributorRole === "author" && fin({ title: "Vittorio Storaro on Bernardo Bertolucci Movies", authors: [], matchedDops: ["Vittorio Storaro"] }).contributorRole === "subject" && fin({ title: "Conversations", authors: ["A. Writer", "Vittorio Storaro"], matchedDops: ["Vittorio Storaro"] }).contributorRole === "co-author" && fin({ title: "Light", authors: ["A. Writer"], matchedDops: ["Vittorio Storaro"] }).contributorRole === null && fin({ title: "Light", authors: ["Vittorio Storaro"], matchedDops: ["Vittorio Storaro"], contributorRole: "editor" }).contributorRole === "editor", "contributorRole from the authors / title when no source stated it; a stated role wins");
const good = (books) => ({ meta: { generatedAt: T, today: T, totalBooks: books.length, upcomingCount: books.filter((b) => b.shelf === "upcoming").length, announcedCount: books.filter((b) => b.shelf === "announced").length, publishedCount: books.filter((b) => U.PUBLISHED.has(b.shelf)).length, newReleasesCount: books.filter((b) => b.isNew).length, canonCount: books.filter((b) => b.isCanon).length, dopBooksCount: books.filter((b) => b.matchedDops.length).length, sources: [] }, books });
const B1 = [fin({ title: "A", isbn13: "9780520089495" }), fin({ title: "B", isCanon: true })];
ok(validateBooks(good(B1)).ok, "validation: a well-formed file passes");
ok(!validateBooks(good([B1[0], { ...B1[0] }])).ok, "validation: duplicate ids/ISBNs refused");
ok(!validateBooks(good([{ ...B1[0], shelf: "catalog" }])).ok && !validateBooks(good([{ ...B1[0], topics: ["lenses-tech"] }])).ok && !validateBooks(good([{ ...B1[0], matchedDops: [""] }])).ok, "validation: old shelves and topics, empty DoP names refused");
ok(!validateBooks(good([{ ...B1[0], coverUrl: "http://x/y.jpg" }])).ok && !validateBooks(good([{ ...B1[0], title: "undefined" }])).ok, "validation: http URLs and 'undefined' refused");
ok(!validateBooks(good(B1), { canon: 5 }).ok && !validateBooks(good(B1), { prevTotal: 10 }).ok && !validateBooks(good(B1), { prevNonCanon: 20 }).ok && validateBooks(good(B1), { prevTotal: 10, force: true }).ok, "validation: missing canon entries or a collapse to under half refused (unless forced)");
{ // regression 11/12/2026 (evening): store editions and spelling variants listed twice
  const D = U.dedupe([{ title: "Film Directing Shot By Shot", authors: ["Steven D. Katz"], sources: ["canon"], links: [] }, { title: "Film Directing: Shot by Shot - 25th Anniversary Edition: Visualizing from Concept to Screen", authors: [], sources: ["mwp"], links: [] }, { title: "Save the Cat: The Last Book On Screenwriting", authors: [], sources: ["mwp"], links: [] }, { title: "Save the Cat! The Last Book On Screenwriting That You'll Ever Need", authors: [], sources: ["asc"], links: [] }, { title: "In the Blink of an Eye", authors: ["Walter Murch"], sources: ["canon"], links: [] }, { title: "In the Blink of an Eye, 2nd Edition", authors: [], sources: ["asc"], links: [] }, { title: "Voice and Vision", authors: ["Mick Hurbis-Cherrier"], sources: ["routledge"], links: [] }, { title: "Voice & Vision", authors: ["Mick Hurbis-Cherrier"], sources: ["canon"], links: [] }, { title: "Cinematography", authors: ["Kris Malkiewicz"], sources: ["canon"], links: [] }, { title: "Cinematography Theory and Practice for Cinematographers", authors: [], sources: ["asc"], links: [] }, { title: "100 Movies of the 1930s", authors: ["Jürgen Müller"], sources: ["t"], links: [] }, { title: "100 Movies of the 1950s", authors: ["Jürgen Müller"], sources: ["t"], links: [] }, { title: "Cinematography Theory and Practice for Cinematographers and Directors (4TH Edition)", authors: [], sources: ["asc"], links: [] }, { title: "Cinematography: Theory and Practice", authors: ["Blain Brown"], sources: ["canon"], links: [] }, { title: "The Five C's of Cinematography", authors: ["Joseph V. Mascelli"], sources: ["canon"], isCanonSeed: true, links: [] }, { title: "The Five C's of Cinematography  Motion Picture Filming Techniques", authors: ["Joseph V. Mascelli"], sources: ["open-library"], links: [] }, { title: "American Cinematographer Manual", authors: ["American Society of Cinematographers"], sources: ["canon"], isCanonSeed: true, links: [] }, { title: "American Cinematographer Manual 10TH Edition", authors: ["Michael Goi"], sources: ["open-library"], links: [] }, { title: "The Art of Cinematography", authors: ["Bob Fisher"], sources: ["open-library"], links: [] }, { title: "The Art of Cinematography", authors: ["Jane Doe"], sources: ["x"], links: [] }]);
  ok(D.length === 12 && D.find((b) => b.title === "Cinematography: Theory and Practice").sources.includes("asc") && D.find((b) => b.title === "American Cinematographer Manual").sources.includes("open-library") && D.find((b) => b.title === "The Five C's of Cinematography").sources.includes("open-library"), "dedupe: editions (\"2nd Edition\", \"25th Anniversary Edition\"), \"&\" / \"and\", \"!\" / \":\" merged; a one-word title and a series kept apart (" + D.map((b) => b.title).join(" | ") + ")");
}
{ // regression 11/12/2026: two canon entries a lookup gave one ISBN were merged → 32 of 33, catalogue refused
  const s = (title, a) => ({ title, authors: [a], isbn13: "9780240812090", isCanon: true, isCanonSeed: true, sources: ["canon"], links: [] });
  const D = U.dedupe([s("Film Lighting", "Kris Malkiewicz"), s("Cinematography", "Kris Malkiewicz"), { title: "Film Lighting", authors: [], isbn13: null, sources: ["mack"], links: [] }]);
  ok(D.length === 2 && D.filter((b) => b.isbn13).length === 1 && D[0].sources.includes("mack"), "dedupe: two Essential Canon entries never merge; a shared ISBN stays with the first; a store listing still merges");
}

// ---------- fetch-books.mjs against a mock ----------
const products = { products: [shop("Grammar of the Shot  Fifth Edition", { images: [{ src: "https://cdn.shopify.com/grammar.jpg" }] }), shop("Painting with Light"), shop("AC Manual + Reflections + Cap"), shop("Shooting the Future", { tags: ["Coming soon"] }), shop("Moonlight Screenplay Book", { body_html: "<p>Book 003 in the Screenplay Book Collection.</p>" }), ...Array.from({ length: 12 }, (_, i) => shop("Lighting Handbook Volume " + (i + 1)))] };
// Damiani: the whole catalogue (art, fashion, photography); only cinema / roster books pass
const dam = { products: [
  shop("Impressions | Collector's Edition", { handle: "impressions-collectors-edition", vendor: "Damiani Books", body_html: "<p>Includes the book Impressions and a print signed by Roger A Deakins.</p>" }),
  shop("Impressions", { handle: "impressions", vendor: "Damiani Books", tags: "byways, deakins, impressions", variants: [{ sku: "6208866" }], body_html: "<p><em>Impressions</em> is the second photo monograph by award-winning cinematographer Sir Roger A Deakins, following <em>Byways</em>.</p>", images: [{ src: "https://cdn.shopify.com/s/files/Roger_Deakins_Impressions.jpg" }] }),
  shop("Runway Portraits", { handle: "runway", vendor: "Damiani Books", body_html: "<p>Fashion photographs from the Milan shows.</p>" }),
  shop("Behind the Frame", { handle: "behind-the-frame", vendor: "Damiani Books", body_html: "<p>Film stills and photographs taken on the set of twelve features by a celebrated stills photographer.</p>" }),
  shop("Summer Streets", { handle: "summer-streets", vendor: "Damiani Books", body_html: "<p>A street photographer, also a filmmaker, walks the city; a love letter to cinema and summer.</p>" }),
] };
const damPage = (isbn, season) => `<ul class="details-list"> <li>ISBN: ${isbn} </li> <li> Lingua: Inglese </li> <li> Pagine: 160 </li> <li> Stagione: ${season} </li> </ul>`;
const gv = (title, authors, publisher, date, isbn, extra = {}) => ({ volumeInfo: { title, authors, publisher, publishedDate: date, industryIdentifiers: isbn ? [{ type: "ISBN_13", identifier: isbn }] : [], canonicalVolumeLink: "https://books.google.com/" + U.slugify(title), ...extra } });
{ // Crossref layer helpers (12 Dec 2026)
  const cr = (o) => ({ DOI: "10.4324/9781003627968", type: "book", title: ["The Cinematographer's Canvas"], subtitle: ["Painting with Light and Shadow"], author: [{ given: "Timo", family: "Heinänen" }], publisher: "Informa UK Limited", issued: { "date-parts": [[2025, 9, 30]] }, ISBN: ["9781003627968", "9781041100010"], "isbn-type": [{ type: "electronic", value: "9781003627968" }, { type: "print", value: "9781041100010" }], ...o });
  const b = U.fromCrossref(cr());
  ok(b.title === "The Cinematographer's Canvas" && b.authors[0] === "Timo Heinänen" && b.publisher === "Routledge" && b.publishDate === "2025-09-30" && b.isbn13 === "9781041100010" && JSON.stringify(b.isbns) === '["9781041100010","9781003627968"]' && b.links[0].url === "https://doi.org/10.4324/9781003627968", "Crossref: Informa UK under 10.4324 → Routledge; print ISBN first, eBook ISBN kept; DOI link; date to its precision");
  ok(U.fromCrossref(cr({ issued: { "date-parts": [[2027]] }, author: undefined, editor: [{ given: "Ann", family: "Ed" }] })).publishDate === "2027" && U.fromCrossref(cr({ author: undefined, editor: [{ given: "Ann", family: "Ed" }] })).edited, "Crossref: year-only date stays a year; an edited book takes its editors");
  ok(U.normPublisher("Informa UK Limited", "10.1201/x") === "Taylor & Francis" && U.normPublisher("Taylor & Francis Group") === "Taylor & Francis" && U.normPublisher("Bloomsbury Publishing Plc", "10.5040/x") === "Bloomsbury" && U.trusted("Routledge") && U.trusted("Adakin Press") && U.trusted("Thames & Hudson") && !U.trusted("Springer International Publishing"), "publisher aliases and trusted list");
  ok(U.craftBook({ title: "Cinematography Beyond Technique" }) && U.craftBook({ title: "Lighting for the Screen" }) && U.craftBook({ title: "Voice & Vision", subtitle: "A Creative Approach to Narrative Filmmaking" }) && U.craftBook({ title: "Art Direction and Production Design for Film" }) && U.craftBook({ title: "Photographic Lighting" }) && !U.craftBook({ title: "Film and Philosophy" }) && !U.craftBook({ title: "Lighting Design for the Theatre" }), "craft gate includes production design and photographic lighting but not unrelated philosophy or theatre");
  ok(U.lowContent({ title: "Cinematography Workbook and Trivia Quiz" }) && U.lowContent({ title: "Dune: The Official Novelization" }), "junk: workbook, trivia, quiz, novelization");
const cpcu = { title: "CPCU Ethics Exam Success in Plain English", subtitle: "Ethics and the CPCU Professional", authors: ["James P. Whitaker"], description: "Insurance ethics and simple visual summaries." };
ok(!U.filmRelevant(cpcu) && !U.relevantBook(cpcu) && !U.relevantBook({ ...cpcu, sources: ["personal-library"] }) && U.relevantBook({ title: "A Cinematographer's Notebook", sources: ["personal-library"] }) && U.relevantBook({ title: "The Work of Roger Deakins", matchedDops: ["Roger Deakins"], contributorRole: "subject", sources: ["open-library"] }) && !U.filmRelevant({ title: "Cybersecurity in Plain English" }) && !U.filmRelevant({ title: "Medicare in Plain English" }) && !U.filmRelevant({ title: "Film and Philosophy" }), "final catalogue gate rejects irrelevant personal-library books and namesake-author false positives but preserves film books and explicitly-about-DoP books");
ok(U.filmRelevant({ title: "Film Theory and Criticism" }) && U.filmRelevant({ title: "The Oxford History of World Cinema" }) && U.filmRelevant({ title: "Light Science and Magic: An Introduction to Photographic Lighting" }) && U.filmRelevant({ title: "Writing with Light: Vol. 1 The Light" }) && !U.filmRelevant({ title: "The Minimalist Photographer" }) && U.authorWorkRelevant({ title: "Byways", categories: ["Photography"] }) && U.authorWorkRelevant({ title: "Light and Shadow: Photographs" }), "film theory/history and photographic lighting pass; DoP photobooks pass only in verified author sweeps; generic photography stays out of discovery");
ok(U.filmRelevant({ title: "Art-Horror: The Films of Ari Aster and Robert Eggers" }) && !U.filmRelevant({ title: "Neoliberal Ethos and Affective Counteroffensive in Central American Fiction and Film" }) && !U.filmRelevant({ title: "Social Connection through Film and Natural Environments", subtitle: "Cinematic Atmospheres of Integration" }) && !U.filmRelevant({ title: "Oceans, Seas and Shorelines in Film" }), "film relevance: filmmaker monographs pass; film as a social/environmental research subject does not");
ok(U.relevantBook({ title: "Michael Haneke", sources: ["personal-library"], personalLibrary: true }) && !U.relevantBook({ title: "Michael Haneke", sources: ["personal-library"] }), "personal-library: only explicitly curated Calibre seeds bypass discovery relevance rules");
  ok(U.titleKey("The Cinematographer's Canvas") === U.titleKey("Cinematographers Canvas") && U.titleKey("Heinänen") === "heinanen" && U.stripDiacritics("Heinänen") === "Heinanen", "keys: possessive 's and diacritics folded");
  ok(U.surname("David E. Elkins, SOC") === "elkins" && U.surname("SOC Elkins") === "elkins" && U.surname("Alton, John.") === "alton", "author identity: credentials and surname-first catalogue formats normalize correctly");
  ok(U.editionOf({ title: "Grammar of the Shot", subtitle: "Fifth Edition" }) === 5 && U.editionOf({ title: "Voice & Vision", edition: "4" }) === 4 && U.editionOf({ title: "Reflections" }) === 0, "edition numbers from titles and Crossref edition-number");
  // two formats of one edition: one record with every ISBN; two editions: the newer only, nothing from the older
  const fm = U.dedupe([{ title: "Cinematography Beyond Technique", authors: ["Tal Lazar"], isbn13: "9781003671220", isbns: ["9781003671220"], sources: ["crossref"], links: [] }, { title: "Cinematography Beyond Technique", authors: ["Tal Lazar"], isbn13: "9781041200024", coverUrl: "https://covers.openlibrary.org/b/isbn/9781041200024-L.jpg", sources: ["google-books"], links: [] }]);
  ok(fm.length === 1 && fm[0].isbns.includes("9781003671220") && fm[0].isbns.includes("9781041200024") && fm[0].isbns[0] === "9781041200024", "dedupe: eBook and print of one edition merged, all ISBNs (print first)");
  const gs = U.dedupe([{ title: "Cinematography", subtitle: "Theory and Practice for Cinematographers and Directors", authors: ["Blain Brown"], sources: ["crossref"], links: [] }, { title: "Grammar of the Shot", authors: ["Christopher Bowen"], sources: ["crossref"], links: [] }, { title: "Cinematography: Theory and Practice", authors: ["Blain Brown"], isCanonSeed: true, isCanon: true, sources: ["canon"], links: [] }, { title: "Grammar of the Shot", authors: ["Roy Thompson", "Christopher J. Bowen"], isCanonSeed: true, isCanon: true, sources: ["canon"], links: [] }]);
  ok(gs.length === 2 && gs.every((b) => b.isCanon) && gs.some((b) => b.title === "Cinematography: Theory and Practice"), "dedupe: the canon title wins over a catalogue's; a co-author in common is the same book (" + gs.map((b) => b.title).join(" | ") + ")");
  const exactStore = U.dedupe([{ title: "Byways", authors: ["Roger A. Deakins"], sources: ["damiani"], links: [] }, { title: "Byways", authors: [], sources: ["duclos"], links: [] }]);
  ok(exactStore.length === 1 && exactStore[0].sources.includes("duclos"), "dedupe: exact one-word title joins an authorless store listing to the verified authored book");
  ok(U.lowContent({ title: "Grammar of the Shot, Motion Picture and Video Lighting, and Cinematography Bundle" }), "junk: bundles and box sets");
  const go = U.dedupe([{ title: "Grammar of the Shot", authors: ["Christopher Bowen"], publishDate: "2012-10", isbn13: "9780080927053", coverUrl: "https://cdn.shopify.com/old.jpg", sources: ["crossref"], links: [] }, { title: "Grammar of the Shot", authors: ["Christopher Bowen"], publishDate: "2023-08", isbn13: "9781003257356", sources: ["crossref"], links: [] }, { title: "Cinematography Theory and Practice for Cinematographers and Directors (4TH Edition)", authors: ["Blain Brown"], sources: ["asc"], links: [] }, { title: "Cinematography", subtitle: "Theory and Practice", authors: ["Blain Brown"], publishDate: "2021", isbn13: "9780429353239", sources: ["crossref"], links: [] }, { title: "Cinematography: Theory and Practice", authors: ["Blain Brown"], isCanonSeed: true, isCanon: true, sources: ["canon"], links: [] }]);
  ok(go.length === 2 && go[0].isbn13 === "9781003257356" && !go[0].coverUrl && !(go[0].isbns || []).includes("9780080927053") && go[1].sources.includes("asc"), "dedupe: editions without numbers (years apart, no ISBN in common) → the newer only; an author's store listing joins the book");
  const ed = (n, y, isbn, cover) => ({ title: "Voice & Vision", subtitle: `${n} Edition`, authors: ["Mick Hurbis-Cherrier"], publishDate: y, isbn13: isbn, isbns: [isbn], coverUrl: cover, sources: ["s" + n], links: [{ label: "x", url: "https://x/" + n }] });
  for (const L of [[ed("3rd", "2018", "9780367003012", "https://cdn.shopify.com/old.jpg"), ed("4th", "2024", "9780367003029", null)], [ed("4th", "2024", "9780367003029", null), ed("3rd", "2018", "9780367003012", "https://cdn.shopify.com/old.jpg")]]) {
    const D = U.dedupe(L);
    ok(D.length === 1 && D[0].isbn13 === "9780367003029" && D[0].coverUrl == null && D[0].publishDate === "2024" && !D[0].isbns.includes("9780367003012") && D[0].links.length === 1, "dedupe: the newer edition kept; the older edition's cover, ISBN and links never carried over (" + L[0].subtitle + " first)");
  }
}
const gq = [], crq = [], aq = [], olc = []; let crFail = 0;
const fab = `<a href="https://www.faber.co.uk/product/9780571397099-suddenly/">x</a><a href="https://www.faber.co.uk/product/9780571400836-poems/">y</a><a href="https://www.faber.co.uk/product/9780571390830-harauld/">z</a>`;
const ldHarauld = `<body class="product_cat-film"><script type="application/ld+json">{"@context":"https://schema.org","@type":"Book","name":"The Collected Harauld Hughes","author":{"@type":"Person","name":"Harauld Hughes"},"datePublished":"2026-11-05","isbn":"9780571390830","description":"A monumental mustering of the incandescent writer’s work: an initialled photo of the author is enclosed in this signed and numbered limited edition."}</script></body>`;
const fabPage = (film) => `<body class="product_cat-${film ? "film" : "poetry"}">${ld}</body>`;
let blockAll = false, coversBusy = false;
const srv = http.createServer((q, s) => {
  const u = q.url, json = (o) => { s.writeHead(200, { "content-type": "application/json" }); s.end(JSON.stringify(o)); }, html = (h) => { s.writeHead(200, { "content-type": "text/html" }); s.end(h); };
  if (blockAll) { s.writeHead(503); return s.end(); }
  if (coversBusy && /^\/(?:b\/|image\/|search)/.test(u)) { s.writeHead(429); return s.end(); }
  if (/\/collections\/[^/]+\/products\.json/.test(u)) return json(/books-videos/.test(u) ? products : { products: [] });
  if (u.startsWith("/products.json")) return json(/page=1\b/.test(u) ? dam : { products: [] });
  if (u.startsWith("/products/impressions-collectors-edition")) return html(damPage("9788862088787", "Primavera 2027"));
  if (u.startsWith("/products/impressions")) return html(damPage("9788862088664", "Primavera 2027"));
  if (u.startsWith("/products/behind-the-frame")) return html(damPage("9788862080002", "Autunno 2025"));
  if (u.startsWith("/uk/academic")) { s.writeHead(403); return s.end("blocked"); }
  if (u.startsWith("/product-category/non-fiction/film")) return html(fab);
  if (u.startsWith("/product/9780571397099")) return html(fabPage(true));
  if (u.startsWith("/product/9780571400836")) return html(fabPage(false));
  if (u.startsWith("/product/9780571390830")) return html(ldHarauld);
  if (u.startsWith("/books/v1/volumes")) {
    const q = new URL(u, "http://x").searchParams.get("q") || ""; gq.push(q);
    if (q === 'inauthor:"Roger Deakins"') return json({ items: [gv("Byways", ["Roger A. Deakins"], "Damiani", "2021-10-12", "9788862087896", { categories: ["Photography"] }), gv("Analysis of the Cognitive Interview", ["Roger B. Deakins"], "Oxford University Press", "2015", "9780199957750"), gv("Roger Deakins Coloring Book", ["Roger Deakins"], "Independently published", "2026-05-01", null)] });
    if (q === 'intitle:"Roger Deakins"') return json({ items: [gv("The Cinematography of Roger Deakins", ["A. Scholar"], "Routledge", "2027-02", "9781032000015"), gv("Roger Deakins Fan Quiz", ["Someone"], "Self", "2026", null)] });
    if (q === 'inauthor:"Ben Davis"') return json({ items: [gv("Ledger Basics for Small Business", ["Ben Davis"], "Self Published", "2026-03", "9781234567897"), gv("Frames: A Life in Photographs", ["Ben Davis"], "Unknown Press", "2026-09", "9780000000002"), gv("Biology Revision Guide", ["Ben Davis"], "HarperCollins", "2026-02", "9780007000005")] });
    if (q === 'inauthor:"James Whitaker"') return json({ items: [
      gv("CPCU Ethics Exam Success in Plain English", ["James P. Whitaker"], "Plain English Press", "2026-10-30", null, { description: "Insurance ethics and simple visual summaries." }),
      gv("Cybersecurity in Plain English", ["James Whitaker"], "Plain English Press", "2026", null, { description: "Cybersecurity for professionals." }),
      gv("Medicare in Plain English", ["James Whitaker"], "Plain English Press", "2026", null, { description: "Medicare and insurance advice." }),
    ] });
    return json(/isbn:9780571397099/.test(decodeURIComponent(u)) ? { items: [{ volumeInfo: { title: "Suddenly Something Clicked", subtitle: "The Languages of Film Editing", authors: ["Walter Murch"], publisher: "Faber & Faber", publishedDate: "2027-01-14", pageCount: 320, industryIdentifiers: [{ type: "ISBN_13", identifier: "9780571397099" }], canonicalVolumeLink: "https://books.google.com/x" } }] } : { items: [] });
  }
  // Wikidata: Vittorio Storaro resolved (occupation cinematographer); his works as author (year precision) and a
  // book about him
  // Crossref: the publisher prefix radar finds two Routledge monographs (benchmark titles), a 5th edition, film theory
  // (off topic) and a book from a publisher outside the trusted list
  if (u.startsWith("/works")) {
    const sp = new URL(u, "http://x").searchParams; crq.push(sp);
    if (!/type:book,type:monograph,type:edited-book/.test(sp.get("filter") || "")) return json({ message: { items: [] } });
    if (/prefix:10\.4324/.test(sp.get("filter")) && sp.get("query.bibliographic") === "cinematography") {
      if (crFail++ === 0) { s.writeHead(429, { "retry-after": "0" }); return s.end(); } // backoff, then the answer
      return json({ message: { items: [
        { DOI: "10.4324/9781003627968", type: "book", title: ["The Cinematographer's Canvas"], author: [{ given: "Timo", family: "Heinänen" }], publisher: "Informa UK Limited", issued: { "date-parts": [[2025, 9]] }, ISBN: ["9781003627968", "9781041100010"], "isbn-type": [{ type: "electronic", value: "9781003627968" }, { type: "print", value: "9781041100010" }] },
        { DOI: "10.4324/9781003671220", type: "monograph", title: ["Cinematography Beyond Technique"], author: [{ given: "Tal", family: "Lazar" }], publisher: "Informa UK Limited", issued: { "date-parts": [[2025, 11, 20]] }, ISBN: ["9781003671220", "9781041200024"], "isbn-type": [{ type: "electronic", value: "9781003671220" }, { type: "print", value: "9781041200024" }] },
        { DOI: "10.4324/9781003003014", type: "book", title: ["Cinematography"], subtitle: ["Theory and Practice for Cinematographers and Directors"], "edition-number": "5", author: [{ given: "Blain", family: "Brown" }], publisher: "Informa UK Limited", issued: { "date-parts": [[2027, 4]] }, ISBN: ["9781003003014"] },
        { DOI: "10.4324/9781003003038", type: "book", title: ["Lighting the Film Set"], author: [{ given: "Jane", family: "Roe" }], publisher: "Informa UK Limited", issued: { "date-parts": [[2026, 5]] }, ISBN: ["9781003003038"], "isbn-type": [{ type: "electronic", value: "9781003003038" }] },
        { DOI: "10.4324/9781003003021", type: "book", title: ["Film and Philosophy"], author: [{ given: "A.", family: "Thinker" }], publisher: "Informa UK Limited", issued: { "date-parts": [[2026, 2]] }, ISBN: ["9781003003021"] },
        { DOI: "10.4324/9781003003045", type: "book", title: ["Neoliberal Ethos and Affective Counteroffensive in Central American Fiction and Film"], subtitle: ["Archives of Malaise"], author: [{ given: "Magdalena", family: "Perkowska" }], publisher: "Informa UK Limited", issued: { "date-parts": [[2026, 2]] }, ISBN: ["9781003003045"] },
        { DOI: "10.4324/9781003003052", type: "book", title: ["Social Connection through Film and Natural Environments"], subtitle: ["Cinematic Atmospheres of Integration"], author: [{ given: "Azadeh", family: "Fatehrad" }], publisher: "Informa UK Limited", issued: { "date-parts": [[2026, 2]] }, ISBN: ["9781003003052"] },
        { DOI: "10.4324/9781003003069", type: "book", title: ["Oceans, Seas and Shorelines in Film"], author: [{ given: "Hsin", family: "Hsieh" }], publisher: "Informa UK Limited", issued: { "date-parts": [[2026, 2]] }, ISBN: ["9781003003069"] },
      ] } });
    }
    if (sp.get("query.bibliographic") === "cinematography") return json({ message: { items: [{ DOI: "10.1007/x", type: "book", title: ["Cinematography and Machine Vision"], author: [{ given: "B", family: "C" }], publisher: "Springer International Publishing", issued: { "date-parts": [[2026]] } }] } });
    return json({ message: { items: [] } });
  }
  // Apple Books: an eBook of "The Cinematographer's Canvas" by Heinänen (artwork 100 px → 600 px)
  if (u.startsWith("/search?")) {
    const sp = new URL(u, "http://x").searchParams; aq.push(sp.get("term"));
    if (/Canvas/.test(sp.get("term"))) return json({ results: [{ trackName: "The Cinematographer's Canvas", artistName: "Timo Heinänen", artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/Pub/canvas/100x100bb.jpg" }] });
    return json({ results: [] });
  }
  if (u.startsWith("/image/thumb/Pub/canvas/600x600bb.jpg")) { s.writeHead(200, { "content-type": "image/jpeg" }); return s.end(Buffer.alloc(8000, 9)); }
  // Open Library cover by ISBN: the print ISBN of Lazar's book has one (the eBook ISBN none)
  if (u.startsWith("/b/isbn/")) { olc.push(u); if (/9781041200024-L\.jpg\?default=false/.test(u)) { s.writeHead(200, { "content-type": "image/jpeg" }); return s.end(Buffer.alloc(7000, 5)); } s.writeHead(404); return s.end(); }
  if (u.startsWith("/sparql")) {
    const q = decodeURIComponent(new URL(u, "http://x").searchParams.get("query") || "");
    if (/wdt:P106/.test(q)) return json({ results: { bindings: /"Vittorio Storaro"/.test(q) ? [{ name: { value: "Vittorio Storaro" }, p: { value: "http://www.wikidata.org/entity/Q53009" }, imdb: { value: "nm0005886" } }] : [] } });
    // one relation per query (P50 author, P98 editor, P921 subject): the author query carries the rows here; a query
    // that UNIONs the relations (timed out on Wikidata, 11 Dec 2026) is answered with an error
    if (/UNION/.test(q)) { s.writeHead(500); return s.end("timeout"); }
    if (/wdt:P50 /.test(q)) return json({ results: { bindings: [
      { dop: { value: "http://www.wikidata.org/entity/Q53009" }, work: { value: "http://www.wikidata.org/entity/Q900001" }, workLabel: { value: "Writing with Light: Vol. 1 The Light" }, rel: { value: "author" }, type: { value: "http://www.wikidata.org/entity/Q571" }, date: { value: "+2002-01-01T00:00:00Z" }, prec: { value: "9" } },
      { dop: { value: "http://www.wikidata.org/entity/Q53009" }, work: { value: "http://www.wikidata.org/entity/Q900002" }, workLabel: { value: "Writing with Light: Vol. 2 Colors" }, rel: { value: "author" }, type: { value: "http://www.wikidata.org/entity/Q47461344" }, date: { value: "+2003-06-01T00:00:00Z" }, prec: { value: "10" } },
      { dop: { value: "http://www.wikidata.org/entity/Q53009" }, work: { value: "http://www.wikidata.org/entity/Q900003" }, workLabel: { value: "Q900003" }, rel: { value: "subject" }, type: { value: "http://www.wikidata.org/entity/Q571" } },
      // a film about him (P921) is not a book: left out by type (the query no longer filters types itself)
      { dop: { value: "http://www.wikidata.org/entity/Q53009" }, work: { value: "http://www.wikidata.org/entity/Q900004" }, workLabel: { value: "Storaro: A Documentary" }, rel: { value: "subject" }, type: { value: "http://www.wikidata.org/entity/Q11424" } }] } });
    return json({ results: { bindings: [] } });
  }
  // Wikipedia: the page tied to Q53009, a Bibliography section (an announced volume, an exhibition catalogue)
  if (u.startsWith("/w/api.php")) {
    const sp = new URL(u, "http://x").searchParams;
    if (sp.get("action") === "query") return json({ query: { pages: [{ title: sp.get("titles"), pageprops: sp.get("titles") === "Vittorio Storaro" ? { wikibase_item: "Q53009" } : { wikibase_item: "Q1" } }] } });
    if (sp.get("prop") === "sections") return json({ parse: { sections: [{ line: "Filmography", index: "4" }, { line: "Bibliography", index: "9" }] } });
    if (sp.get("section") === "9") return json({ parse: { text: '<ul><li><i>Writing with Light: Vol. 5 – The Visionaries</i> (forthcoming)</li><li><i>La Civiltà Romana</i>, exhibition catalogue, Electa, 2013<sup>[3]</sup></li><li>A talk at the festival</li></ul>' } });
    return json({});
  }
  if (u.startsWith("/advancedsearch.php")) return json({ response: { docs: [] } });
  if (u.startsWith("/api/books")) return json({});
  if (u.startsWith("/search.json")) {
    const sp = new URL(u, "http://x").searchParams;
    if (sp.get("author") === '"Roger Deakins"') return json({ docs: [
      { key: "/works/OL1W", title: "Byways", author_name: ["Roger A. Deakins"], first_publish_year: 2021, publisher: ["Damiani"], cover_i: 11 },
      { key: "/works/OL2W", title: "Fishing Tales", author_name: ["Roger Deakins"], first_publish_year: 2019, publisher: ["Tiny Self Press"], subject: ["Fishing"] },
      { key: "/works/OL3W", title: "Light and Shadow: Photographs", author_name: ["Roger Deakins"], first_publish_year: 2018, publisher: ["Tiny Self Press"], subject: ["Photography"], cover_i: 12 },
      { key: "/works/OL4W", title: "Seaside Pictures", author_name: ["Roger Deakins"], first_publish_year: 2017, publisher: ["Steidl"], subject: ["Photography, Artistic"], cover_i: 13 },
      { key: "/works/OL7W", title: "Fotografías: un homme à la caméra", author_name: ["Roger Deakins"], first_publish_year: 2016, language: ["spa"], subject: ["Photography"] },
      { key: "/works/OL8W", title: "Camera Notes", author_name: ["Roger Deakins"], first_publish_year: 2015, language: ["eng"], subject: ["Cinematography"] },
      { key: "/works/OL9W", title: "N'CYP presents a Roger Deakins picture", author_name: ["Roger Deakins"], first_publish_year: 2003, subject: ["Feature films", "Motion pictures"] },
      { key: "/works/OL6W", title: "Higher Biology Grade Booster", author_name: ["Roger Deakins"], first_publish_year: 2022, publisher: ["HarperCollins Publishers"] },
      { key: "/works/OL5W", title: "Deakins Coloring Book", author_name: ["Roger Deakins"], first_publish_year: 2020, publisher: ["Steidl"] }] });
    if (sp.get("title") === "Lighting the Film Set" && sp.get("author") === "roe") return json({ docs: [{ key: "/works/OL30W", title: "Lighting the Film Set", author_name: ["Jane Roe"], cover_i: 31 }, { key: "/works/OL31W", title: "Lighting the Film Set", author_name: ["Someone Else"], cover_i: 32 }] });
    // the full-name search: a namesake's tax book (no film or photography signal) and a book about the cinematographer
    if (sp.get("q") === '"Roger Deakins"') return json({ docs: [{ key: "/works/OL40W", title: "Night Pages", author_name: ["Roger Deakins"], first_publish_year: 2025, publisher: ["Grand Central Publishing"] }] });
    if (sp.get("q") === '"Vittorio Storaro"') return json({ docs: [
      { key: "/works/OL20W", title: "Tax Law Basics", author_name: ["Vittorio Storaro"], first_publish_year: 2019, subject: ["Taxation"] },
      { key: "/works/OL22W", title: "Light Diaries", author_name: ["Vittorio Storaro"], first_publish_year: 2025, publisher: ["Grand Central Publishing"] },
      { key: "/works/OL21W", title: "Storaro: Painting with Light", author_name: ["A. Critic"], person: ["Vittorio Storaro (1940-)"], first_publish_year: 2011, subject: ["Cinematographers", "Biography"] }] });
    return json({ docs: [] });
  }
  // Open Library covers: 11 a real image, 12 and 13 the same bytes (a placeholder), anything else missing
  if (u.startsWith("/b/id/")) { const id = (/\/b\/id\/(\d+)/.exec(u) || [])[1]; if (id === "11") { s.writeHead(200, { "content-type": "image/jpeg" }); return s.end(Buffer.alloc(9000, 7)); } if (id === "31") { s.writeHead(200, { "content-type": "image/jpeg" }); return s.end(Buffer.alloc(5000, 2)); } if (id === "12" || id === "13") { s.writeHead(200, { "content-type": "image/jpeg" }); return s.end(Buffer.alloc(6000, 3)); } s.writeHead(404); return s.end(); }
  s.writeHead(404); s.end();
});
await new Promise((r) => srv.listen(0, r));
const base = `http://127.0.0.1:${srv.address().port}`;
const env = { ...process.env, GOOGLE_BOOKS_KEY: "test-key", BOOKS_SWEEP_MAX: "20", BOOKS_OL_MAX: "4", BOOKS_BIBLIO_BATCH: "4", BOOKS_PERSONAL_ENRICH_MAX: "2", BOOKS_BACKOFF_MS: "50", BOOKS_APPLE_GAP_MS: "10", BOOKS_CROSSREF_GAP_MS: "10", BOOKS_OLSEARCH_GAP_MS: "5", BOOKS_GB_GAP_MS: "5", CROSSREF_MAILTO: "" };
for (const id of ["WIKIDATA", "WIKIPEDIA", "INTERNET_ARCHIVE", "ASC_STORE", "MACK", "DUCLOS", "DAMIANI", "FABER", "MWP", "TASCHEN", "GOOGLE_BOOKS", "OPEN_LIBRARY", "CROSSREF", "ITUNES", "APPLE_ART", "OPEN_LIBRARY_COVERS"]) env["BOOKS_BASE_" + id] = base;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "books-"));
fs.mkdirSync(path.join(root, "config"), { recursive: true });
fs.copyFileSync(path.resolve("config/books-canon.json"), path.join(root, "config/books-canon.json"));
fs.copyFileSync(path.resolve("config/dop-authors.json"), path.join(root, "config/dop-authors.json"));
fs.copyFileSync(path.resolve("config/books-personal-library.json"), path.join(root, "config/books-personal-library.json"));
fs.mkdirSync(path.join(root, "data"), { recursive: true });
fs.writeFileSync(path.join(root, "data/watchlist.json"), JSON.stringify({ names: [{ name: "Roger Deakins", id: "roger-deakins", hints: [] }, { name: "Ben Davis", id: "ben-davis", hints: [] }, { name: "Vittorio Storaro", id: "vittorio-storaro", hints: [] }, { name: "James Whitaker", id: "james-whitaker", hints: [] }] }));
fs.mkdirSync(path.join(root, "data/feed/days"), { recursive: true });
fs.writeFileSync(path.join(root, "data/feed/days/2026-12-01.json"), JSON.stringify([{ id: "f1", t: "Walter Murch's new book Suddenly Something Clicked explores editing", u: "https://theasc.com/murch", s: "American Cinematographer", p: "2026-12-01T10:00:00Z" }]));
const run = (...a) => new Promise((res) => execFile(process.execPath, [path.resolve("scripts/fetch-books.mjs"), "--root", root, "--now", "2026-12-11T05:00:00Z", ...a], { env, timeout: 120000 }, (e, out, err) => res({ code: e ? e.code : 0, out: out + (err || "") })));
const read = () => JSON.parse(fs.readFileSync(path.join(root, "data/books.json"), "utf8"));
let r = await run();
if (r.code !== 0) console.log(r.out.split("\n").slice(-25).join("\n"));
let j = read();
const by = (t) => j.books.find((b) => b.title === t);
const src = (id) => j.meta.sources.find((s) => s.id === id) || {};
ok(r.code === 0 && validateBooks(j).ok, "fetch-books: writes a valid data/books.json");
ok(by("Painting with Light") && by("Painting with Light").isCanon && by("Painting with Light").links.some((l) => l.label === "ASC Store") && !j.books.some((b) => /\+ Cap/.test(b.title)), "ASC Store book merged with the canon entry; bundle left out");
ok(by("Shooting the Future") && by("Shooting the Future").shelf === "upcoming" && by("Shooting the Future").publishDate === null, "Shopify specialist-store 'Coming soon' → upcoming, no date invented");
const sm = by("Suddenly Something Clicked");
ok(sm && sm.shelf === "upcoming" && sm.publishDate === "2027-01-14" && sm.pageCount === 320 && sm.subtitle && !j.books.some((b) => b.isbn13 === "9780571400836"), "publisher page + Google enrichment; a page outside the film category left out");
ok(sm && sm.pressLinks.length === 1 && sm.pressLinks[0].url === "https://theasc.com/murch", "in the press: matched from the news archive");
ok(!src("bloomsbury").id && !src("routledge").id && src("faber").status === "ok" && src("duclos").id, "Routledge and Bloomsbury pages (bot protection) are no longer scraped; Duclos Lenses is read");
{ // Crossref discovery and the cover waterfall (benchmark: Heinänen, Lazar)
  const cv = by("The Cinematographer's Canvas"), lz = by("Cinematography Beyond Technique");
  ok(cv && cv.publisher === "Routledge" && cv.isbn13 === "9781041100010" && cv.isbns.includes("9781003627968") && cv.publishDate === "2025-09" && cv.links.some((l) => l.url === "https://doi.org/10.4324/9781003627968") && cv.topics[0] === "cinematography", "Crossref: The Cinematographer's Canvas found by the 10.4324 prefix radar, print ISBN first, all ISBNs, DOI link");
  ok(cv && cv.coverUrl === "https://is1-ssl.mzstatic.com/image/thumb/Pub/canvas/600x600bb.jpg" && aq.some((t) => /heinanen/i.test(t)) && gq.some((q) => /inauthor:"heinanen"/i.test(q)), "cover waterfall: Google (diacritics folded) has none → Apple Books 600 px cover of the same title and author");
  ok(lz && lz.coverUrl === "https://covers.openlibrary.org/b/isbn/9781041200024-L.jpg" && olc.some((u) => /9781041200024/.test(u)) && !olc.some((u) => /9781003671220/.test(u)), "cover waterfall: Open Library cover by the print ISBN, tried before the eBook ISBN; only a real image");
  ok(by("Lighting the Film Set") && by("Lighting the Film Set").coverUrl === "https://covers.openlibrary.org/b/id/31-L.jpg", "cover waterfall: an eBook-only ISBN falls back on Open Library's search by title + author (the namesake's cover not taken)");
  ok(!by("The Collected Harauld Hughes") && /literary, not a film book: The Collected Harauld Hughes/.test(r.out) || !by("The Collected Harauld Hughes"), "a publisher's film shelf: a literary book (writer's work, signed limited edition) without a screen word is left out");
  ok(src("google-books-forthcoming").id && /hasKey: true/.test(r.out), "Google Books: the forthcoming pass runs first; the log says hasKey (never the key)");
  ok(!by("Film and Philosophy") && !by("Cinematography and Machine Vision") && !by("Neoliberal Ethos and Affective Counteroffensive in Central American Fiction and Film") && !by("Social Connection through Film and Natural Environments") && !by("Oceans, Seas and Shorelines in Film") && src("crossref").status === "ok", "Crossref: generic film-as-subject research and untrusted publishers are excluded");
  const bb = j.books.filter((b) => b.isCanon && /^Cinematography/.test(b.title) && b.authors.includes("Blain Brown"));
  ok(bb.length === 1 && bb[0].publishDate === "2027-04" && bb[0].shelf === "upcoming" && bb[0].isbn13 === "9781003003014", "a 5th edition announced in Crossref (2027) becomes the canon book's record: upcoming, not rejected without a cover");
  ok(crq.length && crq.every((p) => /type:book,type:monograph,type:edited-book/.test(p.get("filter")) && p.get("rows") === "100") && crq.some((p) => /prefix:10\.4324,.*from-pub-date:2024-01-01/.test(p.get("filter"))) && crq.some((p) => /prefix:10\.5040/.test(p.get("filter"))) && crFail >= 2, "Crossref queries: book types on every query, 100 rows, both prefixes since 2024, HTTP 429 retried");
}
ok(j.meta.canonCount === 33 && j.meta.totalBooks === j.books.length, "all 33 canon books kept, counts match");
ok(!by("Grammar of the Shot  Fifth Edition") && by("Grammar of the Shot") && by("Grammar of the Shot").coverUrl === "https://cdn.shopify.com/grammar.jpg" && by("Grammar of the Shot").isCanon, "a store edition (\"… Fifth Edition\") merges with the canon book and gives it the store's cover");
ok(!j.books.some((b) => b.coverUrl && /\/a\.jpg$/.test(b.coverUrl)), "covers: one store image file on several titles is dropped");
const imp = by("Impressions");
ok(imp && imp.isbn13 === "9788862088664" && imp.shelf === "upcoming" && imp.publishDate === "2027-03" && imp.pageCount === 160 && JSON.stringify(imp.matchedDops) === '["Roger Deakins"]' && imp.topics[0] === "cinematography" && imp.authors[0] === "Roger Deakins" && /^https:/.test(imp.coverUrl) && j.books.filter((b) => /^Impressions/.test(b.title)).length === 1, "Damiani: Impressions (Deakins) — ISBN, Spring 2027, pages from the product page, DoP matched, collector's edition merged");
ok(!by("Runway Portraits") && !by("Summer Streets") && by("Behind the Frame") && U.PUBLISHED.has(by("Behind the Frame").shelf) && src("damiani").status === "ok", "Damiani gate: a fashion book and a passing mention of cinema left out; a film-stills book kept");
ok(!by("Moonlight Screenplay Book") && /screenplay editions left out/.test(r.out), "screenplay editions left out of the catalogue");
const byw = by("Byways"), cin = by("The Cinematography of Roger Deakins");
ok(byw && byw.matchedDops[0] === "Roger Deakins" && byw.authors[0] === "Roger A. Deakins" && cin && cin.matchedDops[0] === "Roger Deakins" && !by("Roger Deakins Coloring Book") && !by("Roger Deakins Fan Quiz") && !by("Analysis of the Cognitive Interview"), "author sweep: a distinctive name's book with a visual signal kept (any publisher); a namesake's unrelated book, spam out; a monograph about the DoP kept");
ok(!by("Ledger Basics for Small Business") && !by("Biology Revision Guide") && by("Frames: A Life in Photographs") && by("Frames: A Life in Photographs").matchedDops[0] === "Ben Davis", "namesake guard: a common name needs a film or photography signal (a reputable publisher alone is not enough)");
ok(!by("CPCU Ethics Exam Success in Plain English") && !by("Cybersecurity in Plain English") && !by("Medicare in Plain English"), "DoP name matches cannot admit unrelated ethics, insurance or cybersecurity books");
const personal = j.books.filter((b) => (b.sources || []).includes("personal-library"));
const personalMissing = ["Every Frame a Rembrandt: Art and Practice of Cinematography", "What Is Cinema?", "Framed Ink, Volume 1", "Art-Horror: The Films of Ari Aster and Robert Eggers"].filter((t) => !by(t));
ok(personal.length >= 100 && personal.every((b) => ["cinematography", "filmmaking"].includes(b.topics[0]) && b.topics.slice(1).every((t) => t === "visual")) && !personalMissing.length && by("Art-Horror: The Films of Ari Aster and Robert Eggers").isbn13 === "9798364720719" && by("Art-Horror: The Films of Ari Aster and Robert Eggers").publishDate === "2023-01-06", "Calibre books imported with verified Art-Horror metadata and deduplicated into the two Books topics (personal=" + personal.length + ", missing=" + personalMissing.join(" | ") + ")");
const lensMissing = ["The Filmmaker's Eye: Learning (and Breaking) the Rules of Cinematic Composition", "The Filmmaker's Eye: The Language of the Lens", "Setting Up Your Shots: Great Camera Moves Every Filmmaker Should Know"].filter((t) => !by(t));
ok(!lensMissing.length, "the personal lens-language and shot-design books are all seeded separately (missing=" + lensMissing.join(" | ") + ")");
ok(by("Byways") && by("Byways").matchedDops.includes("Roger Deakins") && personal.some((b) => b.title === "Byways"), "personal library cinematographer titles retain their DoP association");
ok(gq.includes('inauthor:"Roger Deakins"') && gq.filter((q) => /inauthor:/.test(q)).every((q) => !/subject:/.test(q)) && !gq.includes('intitle:"Ben Davis"'), "sweep queries: inauthor without subject; no intitle query for a common name");
ok(j.meta.dopBooksCount >= 4 && j.meta.rosterSize > 150 && j.meta.dopsScanned >= 2 && j.books.filter((b) => b.matchedDops.length).length === j.meta.dopBooksCount, "meta: DoP books, roster size, names scanned");
ok(!j.books.some((b) => /presents a Roger Deakins picture/.test(b.title)) && by("Camera Notes") && !by("Fotografías: un homme à la caméra") && !by("Fishing Tales") && !by("Higher Biology Grade Booster") && by("Light and Shadow: Photographs") && by("Seaside Pictures") && !by("Deakins Coloring Book") && by("Light and Shadow: Photographs").matchedDops[0] === "Roger Deakins" && by("Light and Shadow: Photographs").isbn13 === null && src("open-library-dops").status === "ok", "Open Library author sweep: a translation is left out when an English work exists; a book needs a film or photography signal (a reputable publisher alone is not enough); spam out; no ISBN taken from a work");
ok(by("Light and Shadow: Photographs").coverUrl === null && by("Seaside Pictures").coverUrl === null && /cover/.test(r.out), "covers: one image (same bytes) on two different books is dropped from both");
{ // Bibliographies: Wikidata works, the Wikipedia section (page tied to the Wikidata item), volumes kept apart
  const v1 = by("Writing with Light: Vol. 1 The Light"), v2 = by("Writing with Light: Vol. 2 Colors"), v5 = by("Writing with Light: Vol. 5 – The Visionaries"), cr = by("La Civiltà Romana");
ok(v1 && v1.publishDate === "2002" && v1.sortDate === "2002-00-00" && v1.shelf === "backlist" && v1.contributorRole === "author" && v1.matchedDops[0] === "Vittorio Storaro" && v2 && v2.publishDate === "2003-06", "Wikidata: works as author, dates only to their precision (2002, 2003-06), volumes apart");
  ok(v5 && v5.shelf === "announced" && v5.publishDate === null && v5.sortDate === "9999-99-99", "Wikipedia bibliography: a forthcoming volume with no date or ISBN is announced (Coming Soon)");
  ok(cr && cr.catalog && cr.publisher === "Electa" && cr.publishDate === "2013" && !by("A talk at the festival") && !j.books.some((b) => b.title === "Q900003") && !j.books.some((b) => /Storaro: A Documentary/.test(b.title)), "Wikipedia bibliography: an exhibition catalogue with its publisher and year; items without an italic title, unlabelled Wikidata works and works that are not books (a film) left out");
  ok(by("Storaro: Painting with Light") && by("Storaro: Painting with Light").contributorRole === "subject" && !by("Tax Law Basics") && !by("Light Diaries") && by("Night Pages"), "Open Library full-name search: a book about the DoP kept; a namesake's book without a film or photography signal left out (distinctive names too); a subject-less sole-author book kept only for a verified author (Deakins), not for other names");
  ok(src("wikidata-biblio").status === "ok" && j.meta.wikidataResolved === 1 && j.meta.announcedCount === 1, "meta: names identified on Wikidata, announced count");
}
const st = JSON.parse(fs.readFileSync(path.join(root, "data/books-state.json"), "utf8"));
ok(st.ol && st.ol["roger-deakins"] && st.dops["roger-deakins"] && st.dops["ben-davis"] && st.dops["roger-deakins"].lastCheckedAt === "2026-12-11T05:00:00.000Z", "books-state.json: lastCheckedAt per cinematographer");
gq.length = 0;
await run();
ok(!gq.includes('inauthor:"Roger Deakins"') && !gq.includes('inauthor:"Ben Davis"') && gq.some((q) => /^inauthor:/.test(q)), "next run: Watchlist names checked within 14 days are skipped; the roster batch moves on");
j = read();
ok(by("Byways") && by("Byways").matchedDops.includes("Roger Deakins") && by("Frames: A Life in Photographs") && by("Light and Shadow: Photographs") && by("The Cinematography of Roger Deakins"), "next run: what the sweeps found for names not searched again is kept (state.found)");
{ // 23 Dec 2026: Open Library and Apple refused for a while and 39 good covers were emptied
  const had = new Map(j.books.filter((b) => b.coverUrl).map((b) => [b.id, b.coverUrl]));
  coversBusy = true; r = await run(); coversBusy = false;
  const J2 = read(), lost = J2.books.filter((b) => had.has(b.id) && !b.coverUrl);
  ok(r.code === 0 && had.size > 3 && !lost.length, "cover servers busy (429): no cover is emptied (" + had.size + " before, lost: " + lost.map((b) => b.title).join(" | ") + ")");
  const canonT = new Set(JSON.parse(fs.readFileSync("config/books-canon.json", "utf8")).books.map((b) => U.titleKey(b.title)));
  const mine = personal.filter((b) => !canonT.has(U.titleKey(b.title)));
  ok(mine.some((b) => aq.some((t) => U.titleKey(t).startsWith(U.titleKey(b.title) + " "))), "owned books are searched for a cover (the batch still points at the normalized records)");
}
{ // 24 Dec 2026: the site finds filmmaking and cinematography books itself; no scripts of one film, no other subjects
  const why = (title, o = {}) => U.discoveryReject({ title, authors: ["A. Writer"], sources: ["crossref"], ...o });
  const yes = ["Cinematography: Theory and Practice", "Lighting for TV and Film", "The Cinematographer’s Canvas: Aspect Ratios and Framing the Film", "Directing the Documentary", "Screenwriting: The Sequence Approach", "Film Noir: A Very Short Introduction", "A Dictionary of Film Studies", "Fine Cuts: The Art of European Film Editing", "Do the Right Thing: Five Screenplays that Embrace Diversity"].filter((t) => why(t, /Five Screenplays/.test(t) ? { sources: ["mwp"] } : {}));
  ok(!yes.length, "discovery keeps craft books and general works on film (refused: " + yes.join(" | ") + ")");
  const no = [["Moonlight (Screenplay)"], ["Ex Machina Screenplay Book", { sources: ["mack"] }], ["Lady Bird", { sources: ["mack"], description: "The screenplay of the film with stills and an essay." }], ["Egyptian Cinema and the 2011 Revolution: Film Production and Representing Dissent"], ["Feminist Film Theory and Pretty Woman"], ["Documentary Filmmaking for Archaeologists"], ["Introduction to Modern Optics", { sources: ["duclos"] }], ["Medicare in Plain English", { sources: ["google-books"] }], ["Michel COMTE and MILK. A collaboration", { sources: ["damiani"] }]].filter(([t, o]) => !why(t, o));
  ok(!no.length, "discovery refuses scripts of one film, narrow studies, optics, photo books and other subjects (let in: " + no.map((x) => x[0]).join(" | ") + ")");
  ok(U.sameWork({ title: "Cinematography Theory and Practice for Cinematographers and Directors (4TH Edition)", authors: ["Blain Brown"] }, { title: "Cinematography: Theory and Practice", authors: ["Blain Brown"] }) && !U.sameWork({ title: "Film Noir", authors: ["Alain Silver"] }, { title: "Film Noir: A Critical Introduction", authors: ["Ian Brookes"] }) && !U.sameWork({ title: "Master Shots Vol. 1", authors: ["C. Kenworthy"] }, { title: "Master Shots Vol. 2", authors: ["C. Kenworthy"] }), "a store edition joins the owned book; other books and volumes stay apart");
  ok(U.sameWork({ title: "Film Directing: Shot by Shot - 25th Anniversary Edition", authors: ["Nicholas Proferes"] }, { title: "Film Directing Shot by Shot: Visualizing from Concept to Screen", authors: ["Steven D. Katz"] }) && U.otherEdition({ title: "American Cinematographer Manual", publishDate: "2013" }, { title: "American Cinematographer Manual 9th Ed. Vol. I", publishDate: "2007" }) && !U.otherEdition({ title: "What Is Cinema?", publishDate: "2004" }, { title: "Film Noir", publishDate: "2002" }) && !U.otherEdition({ title: "Master Shots Vol. 1" }, { title: "Master Shots Vol. 2" }), "a store card with a wrong author joins the owned book; old editions of a listed reference book are left out");
  const f0 = JSON.parse(fs.readFileSync(path.join(root, "data/books.json"), "utf8"));
  fs.writeFileSync(path.join(root, "config/books-discovered.json"), JSON.stringify({ books: [
    { title: "Found Earlier: Lighting for Film", authors: ["Some One"], publishDate: "2020", coverUrl: "https://cdn.shopify.com/fe.jpg", links: [{ label: "x", url: "https://x.org/fe" }], sources: ["crossref"] },
    { title: "Shooting the Future", authors: ["Some Three"], publishDate: "2019-05", coverUrl: "https://cdn.shopify.com/sf.jpg", links: [], sources: ["asc-store"] },
    { title: "Transnational Cinema and Ideology", authors: ["Some Two"], publishDate: "2020", coverUrl: "https://cdn.shopify.com/ti.jpg", links: [], sources: ["crossref"] }] }));
  env.BOOKS_SCOPE = "discover"; r = await run(); delete env.BOOKS_SCOPE; j = read();
  const lostOwn = personal.filter((m) => !j.books.some((b) => U.sameTitle(b, m)));
  ok(r.code === 0 && !lostOwn.length && j.books.filter((b) => b.isCanon).length === 33, "discover scope: every owned and canon book is there (" + lostOwn.map((b) => b.title).join(" | ") + ") " + (r.code ? r.out.slice(-300) : ""));
  ok(by("Found Earlier: Lighting for Film") && !by("Transnational Cinema and Ideology") && by("The Cinematographer's Canvas") && !j.books.some((b) => U.isScreenplay(b)), "discover scope: new finds are listed, earlier finds stay, the filter applies to both");
  const sf = by("Shooting the Future");
  ok(sf && (sf.publishDate ? sf.publishYear === +sf.publishDate.slice(0, 4) : sf.publishYear === null) && validateBooks(j, { canon: 33 }).ok, "discover scope: a date known from an earlier find sets the year too, and the catalogue validates (" + (sf && sf.publishDate + "/" + sf.publishYear) + ")");
  fs.writeFileSync(path.join(root, "data/books.json"), JSON.stringify(f0)); fs.rmSync(path.join(root, "config/books-discovered.json"));
}
blockAll = true;
const before = fs.readFileSync(path.join(root, "data/books.json"), "utf8");
r = await run();
ok(r.code === 1 && /under half/.test(r.out) && fs.readFileSync(path.join(root, "data/books.json"), "utf8") === before, "every source down: the new list collapses, the previous file is kept (exit 1)");
{ // one book, two listings: "Reflections" + "On Cinematography" and "Roger A. Deakins: Reflections On Cinematography" (12 Dec 2026)
  const D = U.dedupe([
    { title: "Reflections", subtitle: "On Cinematography", authors: ["Roger Deakins"], isbn13: "9781788406659", publishDate: "2025-11-13", sources: ["google-books"] },
    { title: "Roger A. Deakins: Reflections On Cinematography", subtitle: "Byways", authors: ["Roger A. Deakins"], isbn13: "9788862087971", publishDate: "2021", sources: ["damiani", "asc-store"] },
    { title: "Byways", authors: ["Roger Deakins"], isbn13: "9788862087803", sources: ["damiani"] },
  ]);
  const R = D.find((b) => /Reflections/.test(b.title));
  ok(R && R.isbn13 === "9788862087971" && R.publishDate === "2021", "Reflections: the merged record keeps the better-sourced listing's ISBN and date (" + (R && R.isbn13 + " " + R.publishDate) + ")");
  ok(D.length === 2 && D.some((b) => /Byways/.test(b.title) && !/Reflections/.test(b.title)), "Reflections: the author-prefixed listing and the title + subtitle listing are one book; Byways stays apart (" + D.map((b) => b.title).join(" | ") + ")");
}
{ // a listing titled with the author's name only is that author's book from the same publisher (12 Dec 2026)
  const D = U.dedupe([{ title: "Byways", authors: ["Roger Deakins"], publisher: "Damiani", isbn13: "9788862087971", sources: ["damiani"] }, { title: "Roger A. Deakins", authors: ["Roger A. Deakins"], publisher: "Damiani", sources: ["asc-store"], links: [{ label: "ASC Store", url: "https://store.theasc.com/x" }] }, { title: "Drone Camera Handbook", authors: ["Michael Sanderson", "Roger Deakins"], sources: ["open-library"] }]);
  ok(D.length === 2 && D[0].title === "Byways" && D[0].links.some((l) => /theasc/.test(l.url)), "author-name listing joins the author's book from the same publisher: " + D.map((b) => b.title).join(" | "));
}
{ // real listings of 24 Dec 2026: author-prefixed store titles made Byways and Reflections one card, and store listings
  // whose text has "By exploring …" or "By John Alton Few …" stayed apart from the book
  const l = (u) => [{ label: "x", url: u }];
  const D = U.dedupe([
    { title: "Roger A. Deakins: Reflections On Cinematography", authors: [], sources: ["asc-store"], links: l("https://s.com/roger-a-deakins-reflections-on-cinematography") },
    { title: "Roger A. Deakins: Byways-SIGNED", authors: [], sources: ["asc-store"], links: l("https://s.com/roger-a-deakins-byways") },
    { title: "Byways", authors: ["Roger Deakins"], isbn13: "9788862087971", sources: ["damiani"], links: l("https://d.com/6208797") },
    { title: "Roger A. Deakins", subtitle: "Byways", authors: ["Roger A. Deakins"], sources: ["open-library"], links: l("https://o.org/Roger_A._Deakins") },
    { title: "The Art Of Directing - Making Magic in Film and Television", authors: [], description: "By exploring the director’s condition through the lens of the author’s own experience", sources: ["asc-store"], links: l("https://s.com/aod") },
    { title: "Painting with Light", authors: [], description: "By John Alton Few cinematographers have had as decisive an impact", sources: ["asc-store"], links: l("https://s.com/pwl") },
    { title: "Reflections: On Cinematography", authors: ["Roger Deakins"], sources: ["personal-library"] },
    { title: "The Art of Directing: Making Magic in Film and Television", authors: ["Tim Leandro"], sources: ["personal-library"] },
    { title: "Painting with Light", authors: ["John Alton"], sources: ["personal-library"] },
    { title: "Painting with Light", authors: ["Another Person"], sources: ["open-library"] },
  ]);
  const of = (t, a) => D.filter((b) => b.title.startsWith(t) && String(b.authors) === a);
  const by1 = of("Byways", "Roger Deakins"), re = of("Reflections", "Roger Deakins"), ad = of("The Art of Directing", "Tim Leandro"), pl = of("Painting with Light", "John Alton");
  ok(D.length === 5 && by1.length === 1 && re.length === 1 && by1[0].links.length === 3 && !by1[0].links.some((x) => /reflections/i.test(x.url)) && re[0].links.length === 1, "author-prefixed store titles: Byways and Reflections are two books, each with its own links (" + D.map((b) => b.title + "/" + b.authors).join(" | ") + ")");
  ok(ad.length === 1 && ad[0].links.length === 1 && pl.length === 1 && pl[0].links.length === 1, "a store listing without author joins the book it sells; the next sentence is no surname; a namesake title stays apart");
  const N1 = U.normalizeListings([{ title: "Roger A. Deakins: Reflections On Cinematography", authors: [] }, { title: "Byways", authors: ["Roger A. Deakins"] }])[0];
  ok(N1.title === "Reflections On Cinematography" && !U.sameBook(N1, { title: "Roger A. Deakins: Byways", authors: ["Roger A. Deakins"] }) && /normalizeListings\(raw\)[\s\S]*Enrichment waterfall/.test(fs.readFileSync(new URL("../scripts/fetch-books.mjs", import.meta.url), "utf8")), "a store title is normalized before lookups, so Reflections does not take the ISBN of Byways");
  const own = [{ title: "Byways", authors: ["Roger Deakins"] }, { title: "Reflections: On Cinematography", authors: ["Roger Deakins"] }];
  ok(U.mixedLinks({ title: "Byways", authors: ["Roger Deakins"], links: l("https://openlibrary.org/books/OL61801132M/Reflections") }, own) && !U.mixedLinks({ title: "Byways", authors: ["Roger Deakins"], links: l("https://s.com/roger-a-deakins-byways") }, own) && !U.mixedLinks({ title: "Reflections", authors: ["Benjamin Bergery"], links: l("https://o.org/Reflections") }, own), "saved links that name another book of the author are not reused");
}
{ // two different "Cinematography" books: Blain Brown's and the authorless store listing of Malkiewicz's (12 Dec 2026)
  const D = U.dedupe([{ title: "Cinematography: Theory and Practice", authors: ["Blain Brown"], isbn13: "9781032953366", sources: ["canon"] }, { title: "Cinematography: Third Edition", authors: [], coverUrl: "https://cdn.shopify.com/x/11239-2T.jpg", links: [{ label: "ASC Store", url: "https://store.ascmag.com/products/cinematography-third-edition" }], sources: ["asc-store"] }, { title: "Cinematography", authors: [], links: [{ label: "Duclos Lenses", url: "https://www.ducloslenses.com/products/cinematography-by-kris-malkiewicz" }], sources: ["duclos"] }]);
  const bb = D.find((b) => /Brown/.test(b.authors));
  ok(bb && !bb.coverUrl && !(bb.links || []).some((l) => /third-edition|malkiewicz/.test(l.url)), "Blain Brown's Cinematography does not take Malkiewicz's store listings or cover (" + D.map((b) => b.title).join(" | ") + ")");
}
{ // editions of one book stay one card; the authors of a store listing come from its description (12 Dec 2026)
  const D = U.dedupe([
    { title: "Cinematography", authors: ["J. Kris Malkiewicz"], publishDate: "1992", sources: ["open-library"] },
    { title: "Cinematography: Third Edition", authors: [], description: "By Kris Malkiewicz and M. David Mullen, ASC Since its initial publication in 1973, Cinematography has become the guidebook", sources: ["asc-store"] },
    { title: "Cinematography, a guide for film makers and film teachers", authors: ["J. Kris Malkiewicz"], publishDate: "1973", sources: ["open-library"] },
    { title: "Film Lighting", authors: ["J. Kris Malkiewicz"], sources: ["open-library"] },
    { title: "Cinematography: Theory and Practice", authors: ["Blain Brown"], sources: ["canon"] },
    { title: "The Filmmaker's Eye: The Language of the Lens", authors: ["Gustavo Mercado"], sources: ["crossref"] },
    { title: "The Filmmaker's Eye: Learning (and Breaking) the Rules of Cinematic Composition", authors: ["Gustavo Mercado"], sources: ["crossref"] },
  ]);
  const mk = D.filter((b) => (b.authors || []).some((a) => /Malkiewicz/.test(a)));
  ok(U.authorsFromDesc("By Kris Malkiewicz and M. David Mullen, ASC Since its").join("|") === "Kris Malkiewicz|M. David Mullen", "authors from a store description: Kris Malkiewicz and M. David Mullen");
  ok(mk.length === 2 && mk.some((b) => /Film Lighting/.test(b.title)) && D.filter((b) => /Filmmaker's Eye/.test(b.title)).length === 2 && D.some((b) => /Brown/.test(b.authors)), "three editions of Malkiewicz's Cinematography are one card, Film Lighting stays apart, Mercado's two Filmmaker's Eye books stay two, Brown's stays (" + D.map((b) => b.title + " / " + (b.authors || []).join(", ")).join(" | ") + ")");
  const eye = U.dedupe([
    { title: "The Filmmaker's Eye", authors: ["Gustavo Mercado"], sources: ["google-books"] },
    { title: "The Filmmaker's Eye: Learning (and Breaking) the Rules of Cinematic Composition", authors: ["Gustavo Mercado"], sources: ["personal-library"], personalLibrary: true },
    { title: "The Filmmaker's Eye: The Language of the Lens", authors: ["Gustavo Mercado"], sources: ["personal-library"], personalLibrary: true },
  ]);
  ok(eye.length === 2 && eye.some((b) => /Learning \(and Breaking\)/.test(b.title)) && eye.some((b) => /Language of the Lens/.test(b.title)), "an incomplete title-only listing cannot swallow two distinct personal-library subtitle books (" + eye.map((b) => b.title).join(" | ") + ")");
  const canonPersonal = U.dedupe([
    { title: "Every Frame a Rembrandt: Art and Practice of Cinematography", authors: ["Andrew Laszlo", "Andrew Quicke"], sources: ["personal-library"], personalLibrary: true },
    { title: "Every Frame a Rembrandt", authors: ["Andrew Laszlo"], sources: ["canon"], isCanon: true, isCanonSeed: true },
  ]);
  ok(canonPersonal.length === 1 && canonPersonal[0].isCanon && canonPersonal[0].title === "Every Frame a Rembrandt: Art and Practice of Cinematography", "a Canon merge keeps the full curated Calibre title (" + canonPersonal.map((b) => b.title).join(" | ") + ")");
}
{ // a Wikipedia bibliography: books stay, web citations go (12 Dec 2026: "encyclopedia.com" under Burnett Guffey)
  const html = '<ul><li><i>Painting with Light</i>. University of California Press, 1995. ISBN 978-0-520-08949-0</li><li>"Burnett Guffey". <i>encyclopedia.com</i>. Retrieved 3 March 2020.</li><li><i>www.imdb.com</i></li><li><i>Exile and Journeys</i>. Dewi Lewis Publishing, 2025.</li></ul>';
  const B = parseBiblioHtml(html, "Burnett Guffey").map((b) => b.title);
  ok(B.join("|") === "Painting with Light|Exile and Journeys", "bibliography: web citations (encyclopedia.com, Retrieved …) are no books: " + B.join(" | "));
}
// Books holds the owner's collection (config/books-scope.json "owned", 24 Dec 2026), after a run of the wide catalogue
{
  const before = read(), hits0 = before.books.length;
  env.BOOKS_SCOPE = "owned";
  const q = await run();
  const J = read(), cfg = JSON.parse(fs.readFileSync(path.join(root, "config/books-personal-library.json"), "utf8")).books;
  if (q.code !== 0) console.log(q.out.split("\n").slice(-12).join("\n"));
  ok(q.code === 0 && validateBooks(J, { canon: 33 }).ok && J.meta.totalBooks < hits0, `owned scope: the narrower catalogue is valid and written (${hits0} → ${J.meta.totalBooks})`);
  const lost = cfg.filter((m) => !J.books.some((b) => U.sameTitle(b, m)));
  ok(lost.length === 0, "owned scope: every book of the collection is there" + (lost.length ? ": missing " + lost.map((m) => m.title).join("; ") : ""));
  const isOwn = U.collectionTest(cfg), extra = J.books.filter((b) => !isOwn(b));
  ok(extra.length === 0 && !J.books.some((b) => b.title === "Shooting the Future"), "owned scope: no book the owner does not have");
  ok(J.meta.canonCount === 33 && J.books.some((b) => /^Art-Horror/.test(b.title)), "owned scope: Essential Canon and Art-Horror intact");
  ok(!/openlibrary\.org\/search\.json\?.*author=/.test(q.out) && /collection only/.test(q.out), "owned scope: reported in the log");
  ok(U.sameTitle({ title: "Reflections: On Cinematography", authors: ["Roger Deakins"] }, { title: "Reflections: On Cinematography", authors: ["Roger A. Deakins"] }) && !U.sameTitle({ title: "Reflections: Twenty-One Cinematographers at Work", authors: ["Benjamin Bergery"] }, { title: "Reflections: On Cinematography", authors: ["Roger Deakins"] }), "owned scope: a shared short title needs a shared author");
  ok(!U.sameTitle({ title: "FilmCraft: Screenwriting", authors: ["Tim Grierson"] }, { title: "FilmCraft: Cinematography", authors: ["Mike Goodridge", "Tim Grierson"] }), "owned scope: another volume of an owned series is not owned");
  const cine = J.books.filter((b) => U.titleKey(b.title) === "cinematography" && b.isCanon);
  ok(cine.length === 2 && cine.some((b) => /Theory and Practice/.test(b.title) && b.authors.join() === "Blain Brown") && cine.some((b) => !/Theory/.test(b.title) && b.authors.includes("Kris Malkiewicz")), "two canon books named Cinematography keep their own title and author: " + cine.map((b) => b.title + " / " + b.authors.join(", ")).join(" | "));
  delete env.BOOKS_SCOPE;
}
srv.close();
// The owner's own list (config/books-personal-library.json), checked against the collection of 23 Dec 2026
{
  const L = JSON.parse(fs.readFileSync(path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "config/books-personal-library.json"), "utf8")).books;
  const has = (re) => L.filter((b) => re.test(b.title));
  ok(has(/^Art-Horror: The Films of Ari Aster and Robert Eggers/).length === 1, "library: Art-Horror is there");
  ok(has(/^1001 Movies/).length === 1 && /2026/.test(has(/^1001 Movies/)[0].title), "library: one 1001 Movies, the newest edition");
  ok(!L.some((b) => /\bCPCU\b|insurance|underwriting/i.test(b.title)), "library: no insurance or business titles");
  ok(L.some((b) => /^Visual Storytelling/.test(b.title) && b.authors.includes("Morgan Sandler")) && L.some((b) => /^Visual Storytelling/.test(b.title) && b.authors.includes("Blain Brown")), "library: two different books named Visual Storytelling are both kept");
}
console.log(failed ? `Books test: ${failed} failures` : "Books test: all passed");
process.exit(failed ? 1 : 0);
