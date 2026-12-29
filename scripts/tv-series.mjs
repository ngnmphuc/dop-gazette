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
import { key, seriesIndex, seriesOf } from "../js/tvcore.js";
import { tmdbClient, pickTrailer, seasonCrew, sameTitle } from "./lib/tmdb.mjs";
import { productionCompanies } from "./lib/wikitext.mjs";
import { wikiFacts, ascSpecs } from "./lib/tv-facts.mjs";
import { lookupShow } from "./lib/justwatch.mjs";
import { traktClient } from "./lib/trakt.mjs";
import { samePerson, nominated, reported, pickShow, toSeries, worthy, followed, sane, evaluateTvLifecycle, matchWatchlistDopsFromAggregateCredits } from "./lib/tv-series.mjs";

const ROOT = process.env.TV_ROOT ? path.resolve(process.env.TV_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (...a) => path.join(ROOT, ...a), DRY = process.argv.includes("--dry-run"), NOW = Date.now();
const MAZE = process.env.TV_MAZE || "https://api.tvmaze.com", IMDB = process.env.TV_IMDB || "https://datasets.imdbws.com/title.ratings.tsv.gz", WD = process.env.TV_WD || "https://query.wikidata.org/sparql";
const GAP = Number(process.env.TV_GAP ?? 560), UA = "DoPGazette/1.0 (+https://github.com/ngnmphuc/dop-gazette)";
const conf = await readJSON(P("config", "tv-series.json"), null), prev = await readJSON(P("data", "tv.json"), null), fest = await readJSON(P("data", "festivals.json"), {});
const watchlistDoc = await readJSON(P("data", "watchlist.json"), { names: [] });
const watchlistNames = (watchlistDoc?.names || []).map((w) => (typeof w === "string" ? w : w?.name || "")).filter(Boolean);
if (!conf) { console.error("config/tv-series.json cannot be read"); process.exit(1); }
const src = { tvmaze: { ok: true, n: 0, failed: 0 }, imdb: { ok: false }, wikidata: { ok: false }, trakt: { ok: true, n: 0, failed: 0, skipped: true } };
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

// 1. Candidates (owner list, awards, anticipated Trakt shows, press buzz)
const noms = nominated(fest, NOW), pool = new Map(), put = (t, o) => { const k = key(t); pool.set(k, { t, ...(pool.get(k) || {}), ...o }); };
for (const s of conf.series) put(s.t, { seed: true, y: s.y, conf: s });
for (const [, r] of noms) put(r.t, { n: r.n, cam: r.cam, dop: r.dop, ev: [...r.ev], ...(pool.get(key(r.t))?.seed ? { t: pool.get(key(r.t)).t } : {}) });
for (const t of conf.candidates || []) if (!pool.has(key(t))) put(t, { cand: true });
for (const s of prev?.series || []) if (!pool.has(key(s.t))) put(s.t, { y: s.y, had: true, outlets: s.why === "press" || s.why === "new" ? conf.gate.press.outlets : 0 });
const stories = []; for (const f of ["data/film/latest.json", "data/feed/latest.json"]) { const d = await readJSON(P(f), []); stories.push(...(Array.isArray(d) ? d : [])); }
for (const r of reported(stories, followed(conf, prev), Math.min(2, conf.gate.press.outlets), NOW)) put(r.t, { outlets: r.outlets });

const trakt = traktClient();
const anticipatedMap = trakt.on ? await trakt.anticipatedShows(100) : new Map();
if (trakt.on && anticipatedMap.size) {
  for (const [, a] of anticipatedMap) {
    if (a.anticipatedCount >= 5000 && a.title && !pool.has(key(a.title))) {
      put(a.title, { y: a.year, anticipatedCount: a.anticipatedCount });
    }
  }
}
console.log(`TV: ${pool.size} candidates (${conf.series.length} followed, ${noms.size} nominated, ${anticipatedMap.size} Trakt anticipated)`);

// 2. TVmaze
const found = [], missing = [];
for (const c of pool.values()) {
  const was = old.get(key(c.t)); let id = was?.tvm, show;
  if (!id) { const r = await maze("/search/shows?q=" + encodeURIComponent(c.t)); if (r === undefined) { if (was) found.push([was, c]); continue; } id = pickShow(r, c.t, c.y)?.id || (c.conf?.aka || []).map((a) => pickShow(r, a, c.y)?.id).find(Boolean); }
  if (!id) { missing.push(c.t); continue; }
  show = await maze(`/shows/${id}?embed[]=seasons&embed[]=nextepisode`);
  if (!show) { if (was) found.push([was, c]); continue; }
  const s = toSeries(show, { y: c.y }); if (c.seed) s.t = c.conf.t;
  s.type = show.type || "";
  c.animation = /^animation$/i.test(show.type || "");
  const ant = s.im && anticipatedMap.get(s.im.toLowerCase());
  const anticipatedCount = ant?.anticipatedCount || c.anticipatedCount || was?.anticipatedCount || 0;
  found.push([{
    ...s,
    dop: was?.dop || [],
    by: was?.by || [],
    ir: was?.ir || 0,
    iv: was?.iv || 0,
    totalPlays: was?.totalPlays || 0,
    watchers: was?.watchers || 0,
    anticipatedCount,
  }, c]);
}
if (src.tvmaze.failed > pool.size / 4) src.tvmaze.ok = false;

// 3. IMDb ratings: read line by line, only the series wanted
try {
  const want = new Map(found.map(([s]) => [s.im, s]).filter(([i]) => i)), r = await fetch(IMDB, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  let n = 0; for await (const line of readline.createInterface({ input: Readable.fromWeb(r.body).pipe(zlib.createGunzip()) })) { const [id, a, v] = line.split("\t"), s = want.get(id); if (s) { s.ir = Number(a); s.iv = Number(v); n++; } }
  src.imdb = { ok: true, n };
} catch (e) { src.imdb = { ok: false, err: e.message }; }

// 3b. Trakt cumulative totalPlays & watchers (anchored strictly by imdb_id; graceful fallback when TRAKT_CLIENT_ID unset)
if (trakt.on) {
  for (const [s] of found) {
    if (!s.im || !trakt.stat.ok) continue;
    const st = await trakt.showStats(s.im);
    if (st) {
      if (st.totalPlays > 0) s.totalPlays = st.totalPlays;
      if (st.watchers > 0) s.watchers = st.watchers;
    }
  }
}
src.trakt = { ...trakt.stat };

// 4. The gate (2-Stage Lifecycle Gating + legacy worthy labels for backwards compatibility)
const kept = [], out = [], keys = new Set();
for (const [s, c] of found) {
  const hasWl = (s.dop || []).some((d) => watchlistNames.some((w) => samePerson(w, d))) || (c.dop || []).some((d) => watchlistNames.some((w) => samePerson(w, d)));
  const lc = evaluateTvLifecycle(s, { ...c, watchlistDop: hasWl }, NOW);
  const legacyWhy = worthy(s, c, conf.gate, conf.networks, NOW);
  const lowRated = !c.seed && s.ir > 0 && s.ir < 6.5 && (s.iv || 0) > 1500 && !hasWl && !(c.cam > 0) && !lc.gates.includes("festivals");
  const why = (lc.pruned || lowRated) ? "" : (legacyWhy || (lc.pass ? lc.reason : ""));
  if (!why) { out.push(`${s.t} (${s.ir || "no rating"}, ${s.iv || 0}, ${lowRated ? "low_rated" : lc.reason})`); continue; }
  if (keys.has(s.tvm)) continue; keys.add(s.tvm);
  s.why = why;
  s.stage = lc.stage;
  s.gates = lc.gates;
  delete s.type;
  for (const d of c.dop || []) if (!s.dop.some((x) => samePerson(x, d))) s.dop.push(d);
  if (c.conf) for (const f of ["own", "film", "aka"]) if (c.conf[f]) s[f] = c.conf[f];
  kept.push(s);
}
// What the festivals index already knows of the series, by its IMDb id: cinematographers, Rotten Tomatoes
{ const by = new Map(kept.map((s) => [s.im, s])); for (const f of Object.values(fest.filmInfo || {})) { const s = f.im && by.get(f.im); if (!s) continue; for (const d of f.dop || []) if (!s.dop.some((x) => samePerson(x, d))) s.dop.push(d); if (f.rt) s.rt = f.rt; } }
// A film of the last three years with the same title: a headline must say which one it means
const films = new Set(Object.entries(fest.filmInfo || {}).filter(([p, f]) => !/series\)|miniseries\)/i.test(p) && (Number(String(f.rel || "").slice(0, 4)) || 0) >= new Date(NOW).getUTCFullYear() - 2 && (f.bud || f.gro || f.th)).map(([p]) => key(p.replace(/\s*\([^)]*\)$/, ""))));
for (const s of kept) if (!s.own && films.has(key(s.t))) s.film = true;

// The filmographies of the Watchlist's cinematographers (data/dop-profiles.json) name series too
{
  const by = new Map(); for (const s of kept) for (const t of [s.t, ...(s.aka || [])]) by.set(key(t), s);
  for (const p of Object.values((await readJSON(P("data", "dop-profiles.json"), {})).profiles || {})) for (const [t, y] of p.f || []) {
    const s = by.get(key(String(t).replace(/\s*\([^)]*\)$/, ""))); if (!s || !p.n || !s.y || !(y >= s.y - 1 && y <= (s.end || new Date(NOW).getUTCFullYear()) + 1)) continue;
    if (s.film && !/series\)/i.test(t) && films.has(key(s.t))) continue;
    if (!s.dop.some((x) => samePerson(x, p.n))) s.dop.push(p.n);
  }
}
{ const n = {}; for (const s of kept) n[s.k] = (n[s.k] || 0) + 1; for (const s of kept) if (n[s.k] > 1) s.k += "-" + s.y; }
// 5. Wikidata: directors of photography and creators, 30 series a query; a query that fails costs only its own series
{
  const by = new Map(kept.filter((s) => s.im).map((s) => [s.im, s])), ids = [...by.keys()]; let ok = 0, bad = "";
  for (let i = 0; i < ids.length && ids.length; i += 30) {
    const q = `SELECT ?im ?p ?n WHERE { VALUES ?im { ${ids.slice(i, i + 30).map((x) => `"${x}"`).join(" ")} } ?s wdt:P345 ?im. VALUES (?w ?p) { (wdt:P344 "dop") (wdt:P170 "by") } ?s ?w ?o. ?o rdfs:label ?n. FILTER(LANG(?n)="en") }`;
    try {
      const r = await fetch(WD + "?format=json&query=" + encodeURIComponent(q), { headers: { "user-agent": UA, accept: "application/sparql-results+json" }, signal: AbortSignal.timeout(40000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      for (const b of (await r.json()).results.bindings) { const s = by.get(b.im.value), L = s?.[b.p.value]; if (L && !L.some((x) => samePerson(x, b.n.value))) L.push(b.n.value); }
      ok++;
    } catch (e) { bad = e.message; if (!ok && i >= 60) break; }
    await sleep(GAP * 2);
  }
  src.wikidata = { ok: ok > 0 && !bad, n: ok, ...(bad ? { err: bad } : {}) };
}
// 6. The same facts a film card has (27 Dec 2026). Each source fills what it states; one that does not answer keeps the
// values of the run before, and nothing is worked out from another season or series.
const J = async (u, o = {}) => {
  for (let i = 0; ; i++) {
    const r = await fetch(u, { ...o, headers: { "user-agent": UA, ...(o.headers || {}) }, signal: AbortSignal.timeout(20000) });
    if ((r.status === 429 || r.status === 503) && i < 3) { await sleep(Math.min(30, Number(r.headers.get("retry-after")) || 5 * (i + 1)) * 1000); continue; }
    if (!r.ok) throw new Error("HTTP " + r.status); return r.json();
  }
};
const uniq = (L) => [...new Set(L.filter(Boolean))], day0 = new Date(NOW).toISOString().slice(0, 10), FACTS = process.env.TV_FACTS !== "0";
if (FACTS) {
  const tm = tmdbClient(), n = { tmdb: 0, jw: 0, wiki: 0, asc: 0 }, bad = { jw: 0, wiki: 0 };
  // American Cinematographer articles on these series, among the stories and readings already found
  const words = await readJSON(P("data", "dop-words.json"), {}), asc = new Map();
  for (const x of [...stories, ...Object.values(words.people || {}).flatMap((p) => p.w || [])]) if (/^https:\/\/(?:www\.)?theasc\.com\//.test(x.u || "")) asc.set(x.u, x.te || x.t);
  for (const u of conf.articles || []) asc.set(u, "");
  const pages = new Map(Object.entries(fest.filmInfo || {}).filter(([, f]) => f.im).map(([p, f]) => [f.im, p]));
  for (const s of kept) {
    const was = old.get(key(s.t)) || {}, cur = s.seasons.filter((x) => x.s && x.s <= day0).at(-1) || s.seasons[0];
    for (const f of ["tmdb", "companies", "dir", "rt", "links", "bud", "views", "ar", "kit", "yt", "wp", "totalPlays", "watchers", "anticipatedCount"]) if (was[f] && !s[f]) s[f] = was[f];
    for (const x of s.seasons) { const w = (was.seasons || []).find((y) => y.n === x.n); for (const f of ["dop", "dir", "yt", "spec"]) if (w?.[f]) x[f] = w[f]; }
    if (tm.on && tm.stat.failed < 12) {
      if (!s.tmdb && s.im) s.tmdb = (await tm.get(`/find/${s.im}?external_source=imdb_id`))?.tv_results?.[0]?.id;
      if (!s.tmdb) { const r = (await tm.get(`/search/tv?query=${encodeURIComponent(s.t)}`))?.results?.filter((x) => sameTitle(x, s.t, s.y)) || []; if (r.length === 1) s.tmdb = r[0].id; }
      if (s.tmdb) {
        // Series-level /tv/{id}/aggregate_credits catches pilot and multi-episode Watchlist DoPs
        const agg = await tm.get(`/tv/${s.tmdb}/aggregate_credits`);
        if (agg) {
          for (const d of matchWatchlistDopsFromAggregateCredits(agg, watchlistNames)) {
            if (!s.dop.some((z) => samePerson(z, d))) s.dop.push(d);
            if (!Array.isArray(s.gates)) s.gates = [];
            if (!s.gates.includes("watchlist_dop")) s.gates.push("watchlist_dop");
          }
        }
        // A season over for good is read once; the last one and the next one every time
        for (const x of s.seasons) if (!x.dir || x === s.seasons.at(-1) || x === cur) {
          const r = await tm.get(`/tv/${s.tmdb}/season/${x.n}?append_to_response=aggregate_credits,videos&include_video_language=en,null`); if (!r) continue;
          const c = seasonCrew(r); x.dir = c.dir.slice(0, 6); if (c.dop.length) x.dop = c.dop.slice(0, 6); const y = pickTrailer(r.videos, { released: x.s }); if (y) x.yt = y; n.tmdb++;
        }
        const detail = await tm.get(`/tv/${s.tmdb}?append_to_response=videos&language=en-US&include_video_language=en,null`);
        if (detail?.id === s.tmdb && detail.production_companies?.length) s.companies = detail.production_companies.map(c => c.name).filter(Boolean);
        const y = detail?.videos && pickTrailer(detail.videos); if (y) s.yt = y;
      }
    }
    for (const x of s.seasons) for (const d of x.dop || []) if (!s.dop.some((z) => samePerson(z, d))) s.dop.push(d);
    if (bad.jw < 5) { const r = await lookupShow(s, J); if (r === undefined) bad.jw++; else if (r) { n.jw++; if (r.rt) s.rt = r.rt; if (r.links.length) s.links = r.links; if (!(cur?.dir || []).length && r.dir.length) s.dir = r.dir.slice(0, 6); } await sleep(120); }
    if (bad.wiki < 5) try {
      const read = async (t) => (await J("https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&formatversion=2&redirects=1&titles=" + encodeURIComponent(t))).query?.pages?.[0];
      const is = (p) => { const w = p?.revisions?.[0]?.slots?.main?.content || ""; return /\{\{\s*infobox television/i.test(w) ? w : ""; };
      let page = s.wp || pages.get(s.im) || "", wt = "";
      for (const t of uniq([page, `${s.t} (TV series)`, `${s.t} (${s.y} TV series)`, `${s.t} (American TV series)`, `${s.t} (miniseries)`, s.t])) {
        const p = await read(t), w = is(p); await sleep(250);
        // The right article: its first episode is of the year of this series
        if (w && (t === page || new RegExp("first_aired\\s*=[^\\n]*" + (s.y || "x")).test(w))) { page = p.title; wt = w; break; }
      }
      if (wt) {
        s.wp = page; n.wiki++;
        if (!s.companies?.length) s.companies = productionCompanies(wt);
        const sea = s.fmt !== "limited" && cur ? is(await read(`${page.replace(/\s*\([^)]*\)$/, "")} season ${cur.n}`)) : "";
        const f = wikiFacts(wt, sea); for (const k of ["bud", "views"]) if (f[k]) s[k] = f[k]; for (const k of ["ar", "kit"]) if (f[k].length) s[k] = f[k];
        if (!(cur?.dir || []).length && !(s.dir || []).length && f.dir.length) s.dir = f.dir.slice(0, 6);
      }
    } catch (e) { bad.wiki++; bad.why = e.message; }
    for (const [u, t] of asc) if (t ? seriesOf(t, [...seriesIndex([{ ...s, own: true }])]) : u.includes(s.k)) try {
      const html = await (await fetch(u, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) })).text(), sp = ascSpecs(html), of = (h) => Number((/season[ -]?(\d+)/i.exec(h) || [])[1]) || 0;
      // Each block belongs to one season: the one it names, else the one the article is on; a series of one season needs no name
      for (const b of sp) { const num = of(b.h) || (b.h ? 0 : of(u + " " + t)) || (!b.h && s.seasons.filter((x) => x.s && x.s <= day0).length === 1 ? 1 : 0), x = s.seasons.find((y) => y.n === num); if (x) { x.spec = { ar: b.ar, camera: b.camera, lens: b.lens, negative: b.negative }; n.asc++; } }
    } catch { /* the article is read again next time */ }
  }
  src.facts = { ok: bad.jw < 5 && bad.wiki < 5 && tm.stat.failed < 12, ...n, ...(bad.why ? { wikiErr: bad.why } : {}), ...(tm.stat.err ? { tmdbErr: tm.stat.err } : {}), ...(tm.on ? {} : { tmdbKey: false }) };
}
// Refresh Watchlist DoP gate after Wikidata/TMDb credits are populated
for (const s of kept) {
  s.dop = s.dop.slice(0, 8);
  s.by = s.by.slice(0, 4);
  if ((s.dop || []).some((d) => watchlistNames.some((w) => samePerson(w, d)))) {
    if (!Array.isArray(s.gates)) s.gates = [];
    if (!s.gates.includes("watchlist_dop")) s.gates.push("watchlist_dop");
  }
}

kept.sort((a, b) => a.t.localeCompare(b.t));
const data = { v: 1, updatedAt: new Date(NOW).toISOString(), src, series: kept };
const bad = sane(data, prev, conf.series.length);
console.log(`TV: ${kept.length} series kept (${Object.entries(kept.reduce((n, s) => ((n[s.why] = (n[s.why] || 0) + 1), n), {})).map((x) => x.join(" ")).join(", ")}); sources ${JSON.stringify(src)}`);
console.log("not on TVmaze: " + (missing.join("; ") || "none"));
console.log("below the gate: " + (out.join("; ") || "none"));
if (DRY || process.env.TV_PRINT) for (const s of kept) console.log(`  ${s.t} (${s.y || "?"}) ${s.net} · ${s.st} · ${s.ir}/${s.iv} · plays=${s.totalPlays || 0} ant=${s.anticipatedCount || 0} · ${s.why} [${(s.gates || []).join(",")}] · ${s.fmt} · DoP ${s.dop.join(", ") || "-"} · by ${s.by.join(", ") || "-"} · ${s.seasons.slice(-1).map((x) => `S${x.n} ${x.s}→${x.e} ${x.ep}ep`)}${s.next ? " next " + s.next.d : ""}`);
if (bad) { console.error("Not saved, the previous file stays: " + bad); process.exit(1); }
if (!DRY) await fs.writeFile(P("data", "tv.json"), JSON.stringify(data) + "\n");
