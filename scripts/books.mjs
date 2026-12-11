// Upcoming film and cinematography books for the Releases page (Books tab): the Google Books API (public volumes
// search, no key) and the Open Library search API (identified by a User-Agent, a few queries a day: its rules ask
// for no bulk downloads). Writes data/books.json on the data branch: books published in the last 60 days and up to a
// year ahead. Runs in every gather run with --if-stale (every 24 hours); a source that fails keeps its earlier list,
// and if both fail the script exits 1 so the previous file is kept by gather-run.sh.
//   node scripts/books.mjs [--if-stale] [--root dir] [--now ISO]
// Test hooks: BOOKS_GOOGLE, BOOKS_OL (base URLs of a mock server).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GOOGLE_QUERIES, OL_QUERIES, fromGoogle, fromOpenLibrary, mergeBooks } from "./lib/books.mjs";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const ROOT = path.resolve(opt("--root") || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const NOW = opt("--now") ? Date.parse(opt("--now")) : Date.now();
const OUT = path.join(ROOT, "data/books.json");
const UA = "DoPGazette/1.0 (https://github.com/ngnmphuc/dop-gazette; upcoming books)";
const GB = process.env.BOOKS_GOOGLE || "https://www.googleapis.com";
const OL = process.env.BOOKS_OL || "https://openlibrary.org";
const DAY = 86400000, STALE_H = 24, V = 1;
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const prev = rd(OUT, null);
if (argv.includes("--if-stale") && prev && prev.v === V && NOW - Date.parse(prev.updatedAt || 0) < STALE_H * 3600000) {
  console.log("Books: fresh (" + prev.updatedAt + "), skipped");
  process.exit(0);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJSON(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
const vn = new Date(NOW + 7 * 3600000);
const today = vn.toISOString().slice(0, 10);
const from = new Date(NOW - 60 * DAY).toISOString().slice(0, 10), until = new Date(NOW + 365 * DAY).toISOString().slice(0, 10);

// Google gives no quota at all without a key (11 Dec 2026, from GitHub's servers: "Queries per day" limit 0), so the
// key comes from the repository secret GOOGLE_BOOKS_KEY (a free Google Cloud API key with the Books API enabled);
// without it Google is skipped (src.google.ok = null), not counted as a failure. The key is never logged.
const KEY = process.env.GOOGLE_BOOKS_KEY || "";
async function google() {
  const out = []; let ok = 0, fail = 0;
  if (!KEY && !process.env.BOOKS_GOOGLE) { console.log("  Google Books: no API key (secret GOOGLE_BOOKS_KEY), skipped"); return { ok: null, q: 0, fail: 0, books: [] }; }
  for (const [q, origin] of GOOGLE_QUERIES) {
    try {
      const j = await getJSON(`${GB}/books/v1/volumes?q=${encodeURIComponent(q)}&orderBy=newest&printType=books&maxResults=40${KEY ? "&key=" + encodeURIComponent(KEY) : ""}`);
      for (const it of j.items || []) { const b = fromGoogle(it, origin, today, from, until); if (b) out.push(b); }
      ok++;
    } catch (e) { fail++; console.log(`  Google Books "${q}": ${e.message}`); if (/HTTP (400|403|429)/.test(e.message) && fail >= 2 && !ok) break; }
    await sleep(700);
  }
  return { ok: ok > 0, q: ok, fail, books: out };
}
async function openLibrary() {
  const out = []; let ok = 0, fail = 0;
  const fields = "key,title,subtitle,author_name,publish_date,publisher,isbn,subject,cover_i";
  const y = +today.slice(0, 4);
  for (const [q0, origin] of OL_QUERIES) {
    const q = q0.replace("{Y0}", String(y - 1)).replace("{Y1}", String(y));
    try {
      const j = await getJSON(`${OL}/search.json?q=${encodeURIComponent(q)}&sort=new&limit=50&fields=${fields}`);
      for (const d of j.docs || []) { const b = fromOpenLibrary(d, origin, today, from, until); if (b) out.push(b); }
      ok++;
    } catch (e) { fail++; console.log(`  Open Library "${q}": ${e.message}`); }
    await sleep(1500); // its rules: about one request a second without an e-mail address
  }
  return { ok: ok > 0, q: ok, fail, books: out };
}

const [g, o] = [await google(), await openLibrary()];
const keepOld = (src) => ((prev && prev.books) || []).filter((b) => b.src === src);
if (g.ok === false && !o.ok || g.ok === null && !o.ok) { console.log("Books: both sources failed, previous file kept"); process.exit(1); }
const books = mergeBooks([...(g.ok ? g.books : g.ok === null ? [] : keepOld("google")), ...(o.ok ? o.books : keepOld("openlibrary"))]);
const at = new Date(NOW).toISOString().replace(/\.\d+Z$/, "Z");
const out = {
  v: V, updatedAt: at, today, from, until,
  src: { google: { ok: g.ok, queries: g.q, failed: g.fail, n: g.books.length, at: g.ok ? at : prev?.src?.google?.at || null }, openlibrary: { ok: o.ok, queries: o.q, failed: o.fail, n: o.books.length, at: o.ok ? at : prev?.src?.openlibrary?.at || null } },
  books,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT + ".tmp", JSON.stringify(out));
fs.renameSync(OUT + ".tmp", OUT);
const up = books.filter((b) => b.date > today.slice(0, b.date.length) || (b.prec !== "day" && b.date >= today.slice(0, b.date.length)));
console.log(`Books: ${books.length} (${up.length} upcoming, ${books.filter((b) => b.topic === "cine").length} cinematography); Google ${g.ok ? g.books.length : g.ok === null ? "skipped (no key)" : "failed"}, Open Library ${o.ok ? o.books.length : "failed"}`);
