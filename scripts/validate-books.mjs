// Checks data/books.json before it is written or committed (scripts/fetch-books.mjs, update-books.yml):
//   node scripts/validate-books.mjs [file]       (default data/books.json; exit 1 with the reasons)
// Valid JSON with meta + books; unique ids and ISBN-13s; valid ISBN-13 check digits; dates YYYY[-MM[-DD]];
// shelves (upcoming / published) and topics (cinematography / filmmaking) from the known lists; matchedDops a list of names; https URLs only; no "undefined" / "NaN" strings; counts in meta match;
// every Essential Canon entry present; and, unless forced, not under half the previous file's books.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TOPICS, SHELVES, PUBLISHED, ROLES, isbn13, isFuture } from "./lib/book-utils.mjs";

export function validateBooks(d, { canon = 0, prevTotal = 0, prevNonCanon = 0, force = false } = {}) {
  const errors = [];
  const err = (m) => { if (errors.length < 25) errors.push(m); };
  if (!d || typeof d !== "object" || !d.meta || !Array.isArray(d.books)) return { ok: false, errors: ["not {meta, books[]}"] };
  const txt = JSON.stringify(d);
  if (/"undefined"|"NaN"|\bNaN\b|: ?undefined/.test(txt)) err('an "undefined" or "NaN" value');
  const ids = new Set(), isbns = new Set();
  for (const b of d.books) {
    const at = `book ${b && b.id}`;
    if (!b || typeof b.id !== "string" || !b.id) { err("a book without an id"); continue; }
    if (ids.has(b.id)) err(`${at}: duplicate id`); ids.add(b.id);
    if (!b.title || typeof b.title !== "string") err(`${at}: no title`);
    if (b.isbn13 != null) { if (isbn13(b.isbn13) !== b.isbn13) err(`${at}: invalid ISBN-13 ${b.isbn13}`); if (isbns.has(b.isbn13)) err(`${at}: duplicate ISBN ${b.isbn13}`); isbns.add(b.isbn13); }
    // every ISBN of the edition (optional: files before 12 Dec 2026 have none); each valid, the main one among them
    if (b.isbns != null) { if (!Array.isArray(b.isbns)) err(`${at}: isbns is not a list`); else { for (const x of b.isbns) if (isbn13(x) !== x) err(`${at}: invalid ISBN-13 ${x} in isbns`); if (b.isbn13 && !b.isbns.includes(b.isbn13)) err(`${at}: isbn13 missing from isbns`); } }
    if (b.publishDate != null && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(b.publishDate)) err(`${at}: date ${b.publishDate}`);
    if (!SHELVES.includes(b.shelf)) err(`${at}: shelf ${b.shelf}`);
    if (!Array.isArray(b.topics) || !b.topics.length || b.topics.some((t) => !TOPICS.includes(t))) err(`${at}: topics ${JSON.stringify(b.topics)}`);
    if (!Array.isArray(b.matchedDops) || b.matchedDops.some((n) => typeof n !== "string" || !n)) err(`${at}: matchedDops`);
    if (typeof b.isNew !== "boolean" || (b.isNew && !PUBLISHED.has(b.shelf))) err(`${at}: isNew`);
    if (b.contributorRole != null && !ROLES.includes(b.contributorRole)) err(`${at}: contributorRole ${b.contributorRole}`);
    if (!/^\d{4}-\d{2}-\d{2}$|^9999-99-99$/.test(b.sortDate || "")) err(`${at}: sortDate ${b.sortDate}`);
    if ((b.publishYear ?? null) !== (b.publishDate ? +b.publishDate.slice(0, 4) : null)) err(`${at}: publishYear`);
    // Published never holds a book dated after today; Coming Soon never holds one dated today or before
    if (d.meta && d.meta.today && b.publishDate && PUBLISHED.has(b.shelf) && isFuture(b.publishDate, d.meta.today)) err(`${at}: a future date on a Published shelf`);
    if (d.meta && d.meta.today && b.publishDate && !PUBLISHED.has(b.shelf) && !isFuture(b.publishDate, d.meta.today)) err(`${at}: a past date on Coming Soon`);
    if (!Array.isArray(b.authors) || !Array.isArray(b.links) || !Array.isArray(b.pressLinks) || !Array.isArray(b.sources)) err(`${at}: a list field is missing`);
    for (const u of [b.coverUrl, ...(b.links || []).map((l) => l && l.url), ...(b.pressLinks || []).map((l) => l && l.url)]) if (u != null && !/^https:\/\/[^\s"'<>]+$/.test(u)) err(`${at}: URL not https: ${String(u).slice(0, 80)}`);
    if (b.pageCount != null && !(Number.isInteger(b.pageCount) && b.pageCount > 0)) err(`${at}: pageCount ${b.pageCount}`);
  }
  const m = d.meta;
  if (m.totalBooks !== d.books.length) err(`meta.totalBooks ${m.totalBooks} ≠ ${d.books.length}`);
  if (m.upcomingCount !== d.books.filter((b) => b.shelf === "upcoming").length) err("meta.upcomingCount does not match");
  if (m.publishedCount !== d.books.filter((b) => PUBLISHED.has(b.shelf)).length) err("meta.publishedCount does not match");
  if ((m.announcedCount || 0) !== d.books.filter((b) => b.shelf === "announced").length) err("meta.announcedCount does not match");
  if (m.newReleasesCount !== d.books.filter((b) => b.isNew).length) err("meta.newReleasesCount does not match");
  if (m.dopBooksCount !== d.books.filter((b) => b.matchedDops && b.matchedDops.length).length) err("meta.dopBooksCount does not match");
  if (m.canonCount !== d.books.filter((b) => b.isCanon).length) err("meta.canonCount does not match");
  if (!Array.isArray(m.sources)) err("meta.sources missing");
  if (canon && m.canonCount < canon) err(`only ${m.canonCount} of the ${canon} Essential Canon books`);
  if (!force && prevTotal && d.books.length < prevTotal / 2) err(`${d.books.length} books, under half of the previous ${prevTotal} (a source broke? --force to accept)`);
  // Curated local Calibre seeds survive a source outage, but must not disguise a collapse in external catalogue data.
  const sourceBooks = d.books.filter((b) => !b.isCanon && (b.sources || []).some((s) => s !== "personal-library")).length;
  if (!force && prevNonCanon >= 10 && sourceBooks < prevNonCanon / 2) err(`${sourceBooks} source-backed books, under half of the previous ${prevNonCanon} (sources down? --force to accept)`);
  return { ok: !errors.length, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const f = process.argv[2] || "data/books.json";
  let d; try { d = JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { console.log(`Books validation: ${f} is not valid JSON (${e.message})`); process.exit(1); }
  let canon = 0; try { canon = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../config/books-canon.json"), "utf8")).books.length; } catch {}
  const v = validateBooks(d, { canon });
  console.log(v.ok ? `Books validation: ${d.books.length} books, ok` : "Books validation failed:\n  " + v.errors.join("\n  "));
  process.exit(v.ok ? 0 : 1);
}
