#!/usr/bin/env node
// Techniques without anyone writing them → data/techniques-auto.json (.github/workflows/update-tv.yml, twice a day).
// GitHub picks the films and series the tab does not have: those in the running for a cinematography prize, those the
// press talks about, those in the festivals, and the earlier work of the Watchlist's cinematographers. For each it
// reads the interviews the site has already found and keeps the cinematographer's own words (scripts/lib/quotes.mjs).
// A film with a card written by hand (data/techniques.json) is left alone. No AI is called.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJSON, norm, sleep } from "./lib/util.mjs";
import { filmOf, bareTitle } from "../js/wordfilm.js";
import { isNoise } from "../js/techcore.js";
import { splitPeople } from "../js/people.js";
import { seriesIndex, seriesOf } from "../js/tvcore.js";
import { quotesOf, isSeriesPage } from "./lib/quotes.mjs";
const ROOT = process.env.TQ_ROOT ? path.resolve(process.env.TQ_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), J = (f, d) => readJSON(path.join(ROOT, f), d);
const [tech, wl, fest, words, prof, feed, film, tv, meta, prev] = await Promise.all([J("data/techniques.json", null), J("data/watchlist.json", null), J("data/festivals.json", {}), J("data/dop-words.json", {}), J("data/dop-profiles.json", {}), J("data/feed/latest.json", []), J("data/film/latest.json", []), J("data/tv.json", {}), J("data/film-metadata.json", {}), J("data/techniques-auto.json", { v: 1, films: [], seen: {} })]);
if (!tech || !wl) { console.error("techniques.json or watchlist.json is missing"); process.exit(1); }
const NOW = Date.now(), YEAR = new Date().getUTCFullYear(), MAX_PAGES = Number(process.env.TQ_PAGES || 140), GAP = Number(process.env.TQ_GAP ?? 900);
// Sites that answer an ordinary reader and carry interviews; one that refuses is skipped for the run, never worked around
const READ = /^https:\/\/(?:www\.)?(?:theasc\.com\/|kodak\.com\/|motionpictures\.org\/|ymcinema\.com\/|cined\.com\/|nofilmschool\.com\/|indiewire\.com\/|postperspective\.com\/|awardsdaily\.com\/|goldderby\.com\/|moveablefest\.com\/|cinematography\.world\/|panavision\.com\/|afcinema\.com\/|thefilmstage\.com\/|awardsradar\.com\/|variety\.com\/|hollywoodreporter\.com\/|deadline\.com\/|slashfilm\.com\/|collider\.com\/|provideocoalition\.com\/|filmmakermagazine\.com\/|britishcinematographer\.co\.uk\/)/i;
const TEST = process.env.TQ_ALLOW ? new RegExp(process.env.TQ_ALLOW) : null, readable = (u) => READ.test(u || "") || !!(TEST && TEST.test(u || ""));
const have = new Set(tech.films.map((f) => norm(bareTitle(f.t)))), dops = new Map();
for (const w of wl.names) for (const n of [w.name, ...(w.hints || [])]) dops.set(norm(String(n).replace(/^[a-z]{2}:/, "")), w);
const stories = [...(Array.isArray(feed) ? feed : []), ...(Array.isArray(film) ? film : [])], text = (x) => x.te || x.t || "";
const pool = new Map(), put = (t0, o) => {
  const t = bareTitle(String(t0 || "").replace(/\s*\(\s*\d{4}\s*\)$/, "")).trim(), w = o.w; if (!t || !w || have.has(norm(t))) return;
  const k = (o.tv ? "tv:" : "") + norm(t) + "|" + w.id, p = pool.get(k) || { t, w, y: o.y || 0, tv: !!o.tv, img: o.img || "", s: 0, why: new Set() };
  p.s += o.s; p.why.add(o.why); if (!p.y && o.y) p.y = o.y; if (!p.img && o.img) p.img = o.img; pool.set(k, p);
};
const byTitle = new Map(); for (const f of meta.films || []) if (f.t && f.y >= YEAR - 1) byTitle.set(norm(bareTitle(f.t)), f);
// The film's own year: the metadata, then the cinematographer's filmography; a prize is given the year after
const yearOf = (t, w, y) => byTitle.get(norm(bareTitle(t)))?.y || (prof.profiles?.[w.id]?.f || []).find((f) => f[1] && f[1] <= y && y - f[1] <= 2 && norm(bareTitle(f[0])) === norm(bareTitle(t)))?.[1] || y;
// 1. Cinematography prizes, 2. festival line-ups and awards
for (const e of [...(fest.festivals || []), ...(fest.announced || [])]) {
  if (NOW - Date.parse(e.end || e.start || "") > 400 * 864e5) continue;
  const tvE = e.media === "TV";
  for (const c of e.cine || []) if (!/reality|nonfiction|factual|documentar|commercial|music video/i.test(c.a || "")) for (const n of splitPeople(c.who)) { const w = dops.get(norm(n)); if (w) put(c.film, { w, s: 6, tv: tvE || /series|television|episode/i.test(c.a || ""), y: tvE ? e.year : yearOf(c.film, w, e.year), why: "nominated" }); }
  if (!tvE) for (const f of e.films || []) for (const n of [].concat(fest.filmInfo?.[f.wp]?.dop || f.dop || [])) { const w = dops.get(norm(n)); if (w) put(f.t, { w, s: 2, y: yearOf(f.t, w, e.year), why: "festival" }); }
}
// 3. Series followed, on air in the last two years or by a cinematographer of the Watchlist
for (const s of tv.series || []) for (const n of s.dop || []) { const w = dops.get(norm(n)); if (w) put(s.t, { w, tv: true, y: s.y, s: (s.seasons || []).some((x) => x.s && NOW - Date.parse(x.s) < 700 * 864e5) ? 4 : 1, img: s.img, why: "series" }); }
// 4. Earlier work of the Watchlist
const series = new Set((tv.series || []).map((s) => norm(s.t)));
for (const w of wl.names) for (const [t, y] of prof.profiles?.[w.id]?.f || []) if (!series.has(norm(bareTitle(t)))) put(t, { w, y, s: 0.5, why: "watchlist" });
// 5. Talked about: a headline of the last two weeks names it
{
  const T = [...pool.values()].map((p) => [p.t, p.y]), hot = new Map();
  for (const x of stories) if (NOW - Date.parse(x.p || x.at || "") < 14 * 864e5) { const t = filmOf(text(x), T); if (t) hot.set(norm(t), (hot.get(norm(t)) || 0) + 1); }
  for (const p of pool.values()) { const n = hot.get(norm(p.t)); if (n && p.y >= YEAR - 1) { p.s += Math.min(n, 6); p.why.add("trending"); } }
}
// What there is to read: the archive of the cinematographer, and the newest stories that name both
const reading = (p) => {
  const L = new Map(), F = [[p.t, p.y]], ix = p.tv ? seriesIndex([{ k: "x", t: p.t, own: true }]) : null, about = (t) => (ix ? seriesOf(t, ix) : filmOf(t, F));
  for (const x of words.people?.[p.w.id]?.w || []) if (readable(x.u) && !isNoise(x.t) && (about(x.t) || norm(x.f || "") === norm(p.t))) L.set(x.u, { u: x.u, t: x.t, s: x.s });
  for (const x of stories) if (readable(x.u) && !isNoise(text(x)) && about(text(x)) && ((x.n || []).includes(p.w.name) || norm(text(x)).includes(norm(p.w.name)) || /cinematograph|director of photography|\bdp\b/i.test(text(x)))) L.set(x.u, { u: x.u, t: text(x), s: x.s });
  return [...L.values()].slice(0, 5);
};
// Entries of version 1 taken from a filmography alone are read again: a series among them was filed as a film
const redo = (f) => (prev.v || 1) < 2 && !f.tv && (f.why || []).join() === "watchlist";
const seen = { ...(prev.seen || {}) }, kept = new Map((prev.films || []).filter((f) => !have.has(norm(bareTitle(f.t))) && !redo(f)).map((f) => [f.id, f])), blocked = new Set(); let pages = 0, fresh = 0;
for (const f of prev.films || []) if (redo(f)) for (const k of f.k) for (const [, u] of k.src) delete seen[u];
for (const [id, f] of kept) { const p = pool.get(id); if (p && p.y && !f.tv) f.y = p.y; }
const queue = [...pool.entries()].map(([id, p]) => ({ id, p, read: reading(p).filter((x) => !seen[x.u]) })).filter((q) => q.read.length).sort((a, b) => b.p.s - a.p.s || b.p.y - a.p.y);
console.log(`Techniques: ${pool.size} films and series without a card, ${queue.length} with something new to read`);
for (const { id, p, read } of queue) {
  if (pages >= MAX_PAGES) break;
  const f = kept.get(id) || { id, t: p.t, y: p.y, ...(p.tv ? { tv: "Series" } : {}), dop: p.w.name, ...(p.img ? { img: p.img } : {}), k: [] };
  for (const r of read) {
    const host = new URL(r.u).hostname; if (blocked.has(host) || pages >= MAX_PAGES) continue; pages++;
    let html = "";
    try { const x = await fetch(r.u, { headers: { "user-agent": "DoPGazette/1.0 (+https://github.com/ngnmphuc/dop-gazette)", accept: "text/html" }, signal: AbortSignal.timeout(20000) }); if ([401, 403, 429, 451].includes(x.status)) { blocked.add(host); continue; } if (x.ok) html = await x.text(); else if (x.status >= 500) continue; } catch { continue; }
    seen[r.u] = new Date(NOW).toISOString().slice(0, 10);
    if (!p.tv && isSeriesPage(r.t + " " + r.u, html)) f.tv = "Series";
    const season = (p.tv || f.tv) && /season[ -](\d+)/i.exec(r.t + " " + r.u.replace(/-/g, " "))?.[1];
    // A sentence on another film of the same cinematographer is not about this one
    const other = (prof.profiles?.[p.w.id]?.f || []).map((x) => bareTitle(x[0])).filter((x) => x.length > 6 && !norm(p.t).includes(norm(x)) && !norm(x).includes(norm(p.t)));
    for (const q of quotesOf(html, p.w.name)) if (!f.k.some((k) => k.x === q.x) && !other.some((x) => q.x.includes(x))) f.k.push({ ...q, ...(season ? { sn: +season } : {}), src: [[r.s || host, r.u]] });
    await sleep(GAP);
  }
  if (f.k.length) { f.k = f.k.slice(0, 6); f.why = [...p.why]; f.at = f.at || new Date(NOW).toISOString().slice(0, 10); if (!kept.has(id)) fresh++; kept.set(id, f); }
}
const films = [...kept.values()].sort((a, b) => b.y - a.y || a.t.localeCompare(b.t));
console.log(`read ${pages} pages, ${fresh} new; ${films.length} films and series, ${films.filter((f) => f.k.length > 1).length} with two quotations or more, ${films.reduce((n, f) => n + f.k.length, 0)} quotations${blocked.size ? "; refused: " + [...blocked].join(", ") : ""}`);
if (process.env.TQ_PRINT) for (const f of films.slice(0, 60)) { console.log(`\n${f.t} (${f.y}) ${f.dop} [${f.why}]`); for (const k of f.k) console.log(`  ${k.tp.join("/")}: ${k.x} — ${k.src[0][0]}`); }
await fs.writeFile(path.join(ROOT, "data/techniques-auto.json"), JSON.stringify({ v: 2, updatedAt: new Date(NOW).toISOString(), films, seen }) + "\n");
