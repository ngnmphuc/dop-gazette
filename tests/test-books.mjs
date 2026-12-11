// Books tab (11 Dec 2026): date parsing, scope (film / cinematography, no notebooks), merge, and scripts/books.mjs
// against a mock Google Books / Open Library server (both sources, one failing, both failing).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { parseDate, parseLooseDate, inWindow, topicOf, fromGoogle, fromOpenLibrary, mergeBooks } from "../scripts/lib/books.mjs";

let failed = 0;
const ok = (c, m) => { console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) failed++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const T = "2026-12-11", F = "2026-10-12", U = "2027-12-11";

ok(eq(parseDate("2027-03-15"), { date: "2027-03-15", prec: "day" }) && eq(parseDate("2027-03"), { date: "2027-03", prec: "month" }) && eq(parseDate("2027"), { date: "2027", prec: "year" }) && parseDate("soon") === null, "Google dates: day, month, year, junk");
ok(eq(parseLooseDate("Mar 15, 2027"), { date: "2027-03-15", prec: "day" }) && eq(parseLooseDate("15 March 2027"), { date: "2027-03-15", prec: "day" }) && eq(parseLooseDate("March 2027"), { date: "2027-03", prec: "month" }) && parseLooseDate("c1999?") === null, "Open Library free-text dates");
ok(inWindow(parseDate("2027"), T, F, U) && !inWindow(parseDate("2026"), T, F, U) && inWindow(parseDate("2026-11"), T, F, U) && !inWindow(parseDate("2026-01-05"), T, F, U) && !inWindow(parseDate("2028-06-01"), T, F, U), "window: year-only only when after this year; 60 days back, a year ahead");
ok(topicOf("Cinematography: Theory and Practice", [], "film") === "cine" && topicOf("Lighting for Film and Television", [], "film") === "cine" && topicOf("The Cinema of Wong Kar-wai", [], "film") === "film", "topic: cinematography vs film");
ok(topicOf("Cinematography Notebook: 120 lined pages", [], "cine") === "" && topicOf("Film Lover's Journal", [], "film") === "" && topicOf("A Murder on Set", ["Fiction / Mystery"], "film") === "" && topicOf("Kitchen Lighting Ideas", ["House & Home"], "film") === "", "out of scope: notebooks, journals, fiction, other lighting");
const gItem = (vi) => ({ volumeInfo: { printType: "BOOK", authors: ["A. Writer"], ...vi } });
const g1 = fromGoogle(gItem({ title: "Shooting the Night", subtitle: "A Cinematographer's Guide", publishedDate: "2027-02-10", publisher: "Routledge", industryIdentifiers: [{ type: "ISBN_13", identifier: "9781032000001" }], infoLink: "http://books.google.com/x", imageLinks: { thumbnail: "http://books.google.com/i" } }), "cine", T, F, U);
ok(g1 && g1.topic === "cine" && g1.u.startsWith("https://") && g1.img.startsWith("https://") && g1.isbn === "9781032000001" && g1.prec === "day", "Google volume → record (https links, ISBN, day precision)");
ok(fromGoogle(gItem({ title: "Shooting the Night", publishedDate: "2024-01-01" }), "cine", T, F, U) === null && fromGoogle({ volumeInfo: { title: "Cinematography", publishedDate: "2027-01" } }, "cine", T, F, U) === null, "Google: old books and books without authors are dropped");
const o1 = fromOpenLibrary({ key: "/works/OL1W", title: "Shooting the Night", author_name: ["A. Writer"], publish_date: ["2019", "Feb 2027"], isbn: ["9781032000001"], cover_i: 5 }, "cine", T, F, U);
ok(o1 && o1.date === "2027-02" && o1.u === "https://openlibrary.org/works/OL1W" && /covers\.openlibrary\.org/.test(o1.img), "Open Library doc → record (newest dated edition in the window)");
const m = mergeBooks([g1, o1, { ...g1, isbn: "", t: "Other Book", date: "2027-01-05" }]);
ok(m.length === 2 && m[1].t === "Shooting the Night" && m[1].prec === "day" && m[0].t === "Other Book", "merge: same ISBN once, more precise date kept, sorted by date");

// scripts/books.mjs against a mock server
const vols = { items: [gItem({ title: "The Moving Image", subtitle: "Cinematography Now", publishedDate: "2027-04-02", industryIdentifiers: [{ type: "ISBN_13", identifier: "9780000000002" }] }), gItem({ title: "Movie Night Planner", publishedDate: "2027-01-01" })] };
const docs = { docs: [{ key: "/works/OL2W", title: "Film History Today", author_name: ["B. Author"], publish_date: ["May 2027"], subject: ["Motion pictures"] }] };
let gFail = false, oFail = false;
const srv = http.createServer((q, s) => {
  if (q.url.startsWith("/books/v1/")) { if (gFail) { s.writeHead(503); return s.end(); } s.writeHead(200, { "content-type": "application/json" }); return s.end(JSON.stringify(vols)); }
  if (q.url.startsWith("/search.json")) { if (oFail) { s.writeHead(503); return s.end(); } s.writeHead(200, { "content-type": "application/json" }); return s.end(JSON.stringify(docs)); }
  s.writeHead(404); s.end();
});
await new Promise((r) => srv.listen(0, r));
const base = `http://127.0.0.1:${srv.address().port}`;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "books-"));
const run = (...a) => new Promise((res) => { import("node:child_process").then(({ execFile }) => execFile(process.execPath, [path.resolve("scripts/books.mjs"), "--root", root, "--now", "2026-12-11T05:00:00Z", ...a], { env: { ...process.env, BOOKS_GOOGLE: base, BOOKS_OL: base }, timeout: 60000 }, (e, out) => res({ code: e ? e.code : 0, out }))); });
const read = () => JSON.parse(fs.readFileSync(path.join(root, "data/books.json"), "utf8"));
let r = await run();
let j = read();
ok(r.code === 0 && j.v === 1 && j.books.length === 2 && j.books.some((b) => b.t === "The Moving Image" && b.topic === "cine") && j.books.some((b) => b.t === "Film History Today" && b.src === "openlibrary") && !j.books.some((b) => /Planner/.test(b.t)), `both sources: books saved, planner dropped (${j.books.map((b) => b.t).join(", ")})`);
r = await run("--if-stale");
ok(r.code === 0 && /fresh/.test(r.out), "--if-stale skips within 24 hours");
gFail = true; r = await run(); j = read();
ok(r.code === 0 && j.src.google.ok === false && j.books.some((b) => b.t === "The Moving Image"), "Google failing: its earlier books kept, marked failed");
oFail = true; const before = fs.readFileSync(path.join(root, "data/books.json"), "utf8"); r = await run();
ok(r.code === 1 && fs.readFileSync(path.join(root, "data/books.json"), "utf8") === before, "both failing: exit 1, file untouched");
// No key and no mock for Google: Google skipped (ok null, not a failure), Open Library still used
gFail = false; oFail = false;
const noKey = await new Promise((res) => { import("node:child_process").then(({ execFile }) => { const env = { ...process.env, BOOKS_OL: base }; delete env.BOOKS_GOOGLE; delete env.GOOGLE_BOOKS_KEY; execFile(process.execPath, [path.resolve("scripts/books.mjs"), "--root", root, "--now", "2026-12-12T05:00:00Z"], { env, timeout: 60000 }, (e, out) => res({ code: e ? e.code : 0, out })); }); });
j = read();
ok(noKey.code === 0 && j.src.google.ok === null && /no API key/.test(noKey.out) && j.books.some((b) => b.src === "openlibrary") && !j.books.some((b) => b.src === "google"), "no Google key: Google skipped (not a failure), Open Library kept");
srv.close();
console.log(failed ? `Books test: ${failed} failures` : "Books test: all passed");
process.exit(failed ? 1 : 0);
