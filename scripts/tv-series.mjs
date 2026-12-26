#!/usr/bin/env node
// Television series the Gazette follows → data/tv.json (.github/workflows/update-tv.yml, twice a day).
//   node scripts/tv-series.mjs [--dry-run]
// Which: the owner's list (config/tv-series.json), and series found in the awards (festivals.json) and in the headlines
// of three outlets or more, when they pass the quality gate in the same file.
// From: TVmaze's public API (seasons, dates, network, poster; CC BY-SA, 20 calls per 10 seconds), IMDb's
// non-commercial ratings file, Wikidata (cinematographers, creators). A source that fails keeps the previous values.
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import readline from "node:readline";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { readJSON, sleep } from "./lib/util.mjs";
import { key } from "../js/tvcore.js";
import { nominated, reported, pickShow, toSeries, worthy, followed, sane } from "./lib/tv-series.mjs";

const ROOT = process.env.TV_ROOT ? path.resolve(process.env.TV_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (...a) => path.join(ROOT, ...a), DRY = process.argv.includes("--dry-run"), NOW = Date.now();
const MAZE = process.env.TV_MAZE || "https://api.tvmaze.com", IMDB = process.env.TV_IMDB || "https://datasets.imdbws.com/title.ratings.tsv.gz", WD = process.env.TV_WD || "https://query.wikidata.org/sparql";
const GAP = Number(process.env.TV_GAP ?? 560), UA = "DoPGazette/1.0 (+https://github.com/ngnmphuc/dop-gazette)";
const conf = await readJSON(P("config", "tv-series.json"), null), prev = await readJSON(P("data", "tv.json"), null), fest = await readJSON(P("data", "festivals.json"), {});
if (!conf) { console.error("config/tv-series.json cannot be read"); process.exit(1); }
const src = { tvmaze: { ok: true, n: 0, failed: 0 }, imdb: { ok: false }, wikidata: { ok: false } };
const old = new Map((prev?.series || []).map((s) => [key(s.t), s]));

let last = 0;
async function maze(p) {
  for (let i = 0; i < 3; i++) {
    const wait = last + GAP - Date.now(); if (wait > 0) await sleep(wait); last = Date.now();
    try {
      const r = await fetch(MAZE + p, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429) { await sleep(GAP * 18); continue; }
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      src.tvmaze.n++; return await r.json();
    } catch (e) { if (i === 2) { src.tvmaze.failed++; console.log("  TVmaze " + p + ": " + e.message); return undefined; } await sleep(GAP * 3); }
  }
}

// 1. Candidates
const noms = nominated(fest, NOW), pool = new Map(), put = (t, o) => { const k = key(t); pool.set(k, { t, ...(pool.get(k) || {}), ...o }); };
for (const s of conf.series) put(s.t, { seed: true, y: s.y, conf: s });
for (const [, r] of noms) put(r.t, { n: r.n, cam: r.cam, dop: r.dop, ev: [...r.ev], ...(pool.get(key(r.t))?.seed ? { t: pool.get(key(r.t)).t } : {}) });
for (const t of conf.candidates || []) if (!pool.has(key(t))) put(t, { cand: true });
for (const s of prev?.series || []) if (!pool.has(key(s.t))) put(s.t, { y: s.y, had: true, outlets: s.why === "press" || s.why === "new" ? conf.gate.press.outlets : 0 });
const stories = []; for (const f of ["data/film/latest.json", "data/feed/latest.json"]) { const d = await readJSON(P(f), []); stories.push(...(Array.isArray(d) ? d : [])); }
for (const r of reported(stories, followed(conf, prev), conf.gate.press.outlets, NOW)) put(r.t, { outlets: r.outlets });
console.log(`TV: ${pool.size} candidates (${conf.series.length} followed, ${noms.size} nominated)`);

// 2. TVmaze
const found = [], missing = [];
for (const c of pool.values()) {
  const was = old.get(key(c.t)); let id = was?.tvm, show;
  if (!id) { const r = await maze("/search/shows?q=" + encodeURIComponent(c.t)); if (r === undefined) { if (was) found.push([was, c]); continue; } id = pickShow(r, c.t, c.y)?.id || (c.conf?.aka || []).map((a) => pickShow(r, a, c.y)?.id).find(Boolean); }
  if (!id) { missing.push(c.t); continue; }
  show = await maze(`/shows/${id}?embed[]=seasons&embed[]=nextepisode`);
  if (!show) { if (was) found.push([was, c]); continue; }
  const s = toSeries(show, { y: c.y }); if (c.seed) s.t = c.conf.t;
  found.push([{ ...s, dop: was?.dop || [], by: was?.by || [], ir: was?.ir || 0, iv: was?.iv || 0 }, c]);
}
if (src.tvmaze.failed > pool.size / 4) src.tvmaze.ok = false;

// 3. IMDb ratings: read line by line, only the series wanted
try {
  const want = new Map(found.map(([s]) => [s.im, s]).filter(([i]) => i)), r = await fetch(IMDB, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  let n = 0; for await (const line of readline.createInterface({ input: Readable.fromWeb(r.body).pipe(zlib.createGunzip()) })) { const [id, a, v] = line.split("\t"), s = want.get(id); if (s) { s.ir = Number(a); s.iv = Number(v); n++; } }
  src.imdb = { ok: true, n };
} catch (e) { src.imdb = { ok: false, err: e.message }; }

// 4. The gate, before asking more
const kept = [], out = [], keys = new Set();
for (const [s, c] of found) {
  const why = worthy(s, c, conf.gate, conf.networks, NOW);
  if (!why) { out.push(`${s.t} (${s.ir || "no rating"}, ${s.iv || 0})`); continue; }
  if (keys.has(s.tvm)) continue; keys.add(s.tvm);
  s.why = why; for (const d of c.dop || []) if (!s.dop.some((x) => key(x) === key(d))) s.dop.push(d);
  if (c.conf) for (const f of ["own", "film", "aka"]) if (c.conf[f]) s[f] = c.conf[f];
  kept.push(s);
}
{ const n = {}; for (const s of kept) n[s.k] = (n[s.k] || 0) + 1; for (const s of kept) if (n[s.k] > 1) s.k += "-" + s.y; }
// A film of the last three years with the same title: a headline must say which one it means
const films = new Set(Object.entries(fest.filmInfo || {}).filter(([p, f]) => !/series\)|miniseries\)/i.test(p) && (Number(String(f.rel || "").slice(0, 4)) || 0) >= new Date(NOW).getUTCFullYear() - 2 && (f.bud || f.gro || f.th)).map(([p]) => key(p.replace(/\s*\([^)]*\)$/, ""))));
for (const s of kept) if (!s.own && films.has(key(s.t))) s.film = true;

// 5. Wikidata: directors of photography and creators
try {
  const ids = kept.map((s) => s.im).filter(Boolean), by = new Map(kept.map((s) => [s.im, s]));
  for (let i = 0; i < ids.length; i += 80) {
    const q = `SELECT ?im ?p ?n WHERE { VALUES ?im { ${ids.slice(i, i + 80).map((x) => `"${x}"`).join(" ")} } ?s wdt:P345 ?im. { ?s wdt:P344 ?o. BIND("dop" AS ?p) } UNION { ?s wdt:P170 ?o. BIND("by" AS ?p) } ?o rdfs:label ?n. FILTER(LANG(?n)="en") }`;
    const r = await fetch(WD + "?format=json&query=" + encodeURIComponent(q), { headers: { "user-agent": UA, accept: "application/sparql-results+json" }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    for (const b of (await r.json()).results.bindings) { const s = by.get(b.im.value), L = s?.[b.p.value]; if (L && !L.some((x) => key(x) === key(b.n.value))) L.push(b.n.value); }
    await sleep(GAP);
  }
  src.wikidata = { ok: true };
} catch (e) { src.wikidata = { ok: false, err: e.message }; }
for (const s of kept) { s.dop = s.dop.slice(0, 8); s.by = s.by.slice(0, 4); }

kept.sort((a, b) => a.t.localeCompare(b.t));
const data = { v: 1, updatedAt: new Date(NOW).toISOString(), src, series: kept };
const bad = sane(data, prev, conf.series.length);
console.log(`TV: ${kept.length} series kept (${Object.entries(kept.reduce((n, s) => ((n[s.why] = (n[s.why] || 0) + 1), n), {})).map((x) => x.join(" ")).join(", ")}); sources ${JSON.stringify(src)}`);
console.log("not on TVmaze: " + (missing.join("; ") || "none"));
console.log("below the gate: " + (out.join("; ") || "none"));
if (DRY || process.env.TV_PRINT) for (const s of kept) console.log(`  ${s.t} (${s.y || "?"}) ${s.net} · ${s.st} · ${s.ir}/${s.iv} · ${s.why} · ${s.fmt} · DoP ${s.dop.join(", ") || "-"} · by ${s.by.join(", ") || "-"} · ${s.seasons.slice(-1).map((x) => `S${x.n} ${x.s}→${x.e} ${x.ep}ep`)}${s.next ? " next " + s.next.d : ""}`);
if (bad) { console.error("Not saved, the previous file stays: " + bad); process.exit(1); }
if (!DRY) await fs.writeFile(P("data", "tv.json"), JSON.stringify(data) + "\n");
