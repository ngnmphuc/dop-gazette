#!/usr/bin/env node
// DoP profiles (12 Dec 2026): plain-text filmography, awards won and nominations of every Watchlist cinematographer,
// for the profile panel of the Watchlist (data/dop-profiles.json, loaded only when a profile opens). Weekly
// (.github/workflows/update-dop-profiles.yml); a rotating batch of cinematographers per run (DOP_PROFILES_LIMIT,
// default 50, the least recently checked first), the rest kept as they are.
//
// Sources, in order of trust for titles:
//   1. IMDb non-commercial datasets (datasets.imdbws.com, personal and non-commercial use, credited on the site):
//      title.principals (category cinematographer), title.episode (episodes rolled up to their series) and
//      title.basics (movie, tvMovie, tvMiniSeries, tvSeries, short). Streamed through gunzip line by line: no raw
//      dataset file is ever written to disk. The IMDb id (nm…) comes from Wikidata P345, else from name.basics (one
//      person of that exact name listing cinematographer as a profession).
//   2. Wikidata: works with the person as director of photography (P344); awards received (P166) and nominations
//      (P1411) with the work (P1686) and the date (P585).
//   3. English Wikipedia: the article (the one Wikidata links to the person) — filmography tables and lists, awards
//      tables — and "List of awards and nominations received by …" when it exists.
//   4. TMDB combined credits, only when TMDB_API_KEY (v3 key) or TMDB_TOKEN (v4 read token) is set: crew jobs
//      Director of Photography / Cinematography / Cinematographer. The TMDB person id comes from Wikidata P4985.
// Nothing is invented: a film, year, win or nomination enters only as a source states it. A source that fails for
// a cinematographer this run keeps that cinematographer's previous data (union), never an emptier profile.
//
// Writes data/dop-profiles.json {v, meta:{generatedAt, totalProfiles, completedCount, sources}, profiles:{slug:{n,
// f:[[title, year|null]], w:[[award – category, film|null, year|null]], m:[…], s:{i,d,p,t}, c}}} and
// data/dop-profiles-state.json (ids and last check per cinematographer). Test hooks: DOPP_BASE_IMDB,
// DOPP_BASE_WIKIDATA, DOPP_BASE_WIKIPEDIA, DOPP_BASE_TMDB, DOPP_NOW, DOPP_DIR, DOPP_WATCHLIST.
import { tmdbAuth } from "./lib/tmdb.mjs";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import readline from "node:readline";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { wikiPoster } from "./lib/util.mjs";
import { resolveQuery, resolveRows, SPARQL } from "./lib/wikidata.mjs";
import { createFilmIdentityIndex, canonicalizeFilmRow, resolveFilmIdentity } from "./lib/film-identity.mjs";
// Version of the awards reading (12 Dec 2026: 2 = three Wikipedia formats, list sub-pages, native wikis, reverse
// Wikidata statements); a profile read by an older version does not keep its earlier awards on a smaller result
const AWARDS_V = 2;
import { posterQuery, posterRows, posterPath, matchFilm, UA, principalsHit, episodeHit, basicsHit, nameHit, personKey, imdbFilms, infoQuery, infoRows, filmsQuery, filmsRows, awardsQuery, awardsReverseQuery, awardsRows, awardsSubpages, sitelinksQuery, sitelinksRows, NATIVE_WIKIS, wikiFilmography, wikiAwards, awardsListTitle, tmdbFilms, mergeFilms, rekey, mergeAwards, unionProfile, dropStrayWorks } from "./lib/dop-profile.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.env.DOPP_DIR || path.join(ROOT, "data");
const OUT = path.join(DIR, "dop-profiles.json"), STATE = path.join(DIR, "dop-profiles-state.json");
const NOW = process.env.DOPP_NOW ? Date.parse(process.env.DOPP_NOW) : Date.now();
const LIMIT = Math.max(1, +process.env.DOP_PROFILES_LIMIT || 50);
const IMDB = process.env.DOPP_BASE_IMDB || "https://datasets.imdbws.com";
const WD = process.env.DOPP_BASE_WIKIDATA ? process.env.DOPP_BASE_WIKIDATA + "/sparql" : SPARQL;
const WP = (process.env.DOPP_BASE_WIKIPEDIA || "https://en.wikipedia.org") + "/w/api.php";
const TMDB = process.env.DOPP_BASE_TMDB || "https://api.themoviedb.org";
const { key: TMDB_KEY, token: TMDB_TOKEN } = tmdbAuth();
const DAY = 864e5;
const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (s) => String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };

async function get(url, { json = true, timeout = 30000, headers = {} } = {}) {
  let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: json ? "application/json" : "*/*", ...headers }, signal: AbortSignal.timeout(timeout) });
      if (r.status === 429 || r.status >= 500) { last = new Error("HTTP " + r.status); if (i === 0) { const ra = +r.headers.get("retry-after"); await sleep(ra > 0 && ra <= 30 ? ra * 1000 : 5000); continue; } throw last; }
      if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
      return json ? await r.json() : await r.text();
    } catch (e) { last = e; if (e.status && e.status < 500) throw e; if (i === 0) await sleep(2000); }
  }
  throw last;
}
const sparql = async (q) => { await sleep(+process.env.DOPP_SPARQL_GAP || 1200); return get(`${WD}?format=json&query=${encodeURIComponent(q)}`, { timeout: 60000 }); };
const wiki = async (params, lang) => { await sleep(+process.env.DOPP_WIKI_GAP || 300); return get(`${lang ? wpLang(lang) : WP}?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`); };
// A Wikipedia in another language (native-language fallback); test hook DOPP_BASE_WIKIPEDIA_NATIVE/<lang>/w/api.php
const wpLang = (lang) => (process.env.DOPP_BASE_WIKIPEDIA_NATIVE ? `${process.env.DOPP_BASE_WIKIPEDIA_NATIVE}/${lang}` : `https://${lang}.wikipedia.org`) + "/w/api.php";

// A dataset file streamed line by line through gunzip (never written to disk); fn(line) for each data line
async function stream(name, fn) {
  const r = await fetch(`${IMDB}/${name}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(25 * 60000) });
  if (!r.ok || !r.body) throw new Error(`${name}: HTTP ${r.status}`);
  const rl = readline.createInterface({ input: Readable.fromWeb(r.body).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  let n = 0, first = true;
  for await (const line of rl) { if (first) { first = false; continue; } n++; fn(line); }
  return n;
}

// ---------- roster, state ----------
const wl = readJSON(process.env.DOPP_WATCHLIST || path.join(ROOT, "data", "watchlist.json"), { names: [] });
const roster = (wl.names || []).filter((x) => x && x.name).map((x) => ({ id: x.id || slug(x.name), name: x.name }));
const prev = readJSON(OUT, null);
const prevProfiles = (prev && prev.profiles) || {};
const filmMetadata = readJSON(path.join(DIR, "film-metadata.json"), { films: [] });
const filmIdentity = createFilmIdentityIndex(filmMetadata.films || []);
const canonicalFilmRows = (list) => (list || []).map((row) => canonicalizeFilmRow(row, filmIdentity));
const canonicalAwardRows = (list) => (list || []).map((row) => {
  if (!row || !row.f) return row;
  const match = resolveFilmIdentity({ t: row.f }, filmIdentity, { ignoreYear: true });
  return match ? { ...row, f: match.t || row.f } : row;
});
function normalizeExistingProfile(profile) {
  if (!profile) return profile;
  const films = mergeFilms(canonicalFilmRows((profile.f || []).map(([t, y]) => ({ t, y, src: "p" })))).films;
  const T = (L, won, hon) => (L || []).map(([a, f, y]) => ({ a, f, y, won, hon, src: "p" }));
  const awards = mergeAwards(canonicalAwardRows([
    ...T(profile.w, true, false), ...T(profile.m, false, false), ...T(profile.h, true, true),
  ]));
  const out = { ...profile, f: films, w: awards.w, m: awards.m };
  if (awards.h.length) out.h = awards.h; else delete out.h;
  return dropStrayWorks(out);
}
const state = readJSON(STATE, { v: 1, dops: {} });
state.dops = state.dops || {};
const S = (d) => (state.dops[d.id] = state.dops[d.id] || { name: d.name, imdbId: null, wikidataId: null, tmdbId: null, wpTitle: null, lastCheckedAt: null, status: null });
const SOURCES = {};
const due = (t, days) => !t || NOW - Date.parse(t) > days * DAY;
log(`DoP profiles: ${roster.length} cinematographers on the Watchlist, batch ${LIMIT}`);

// ---------- 1. Wikidata items (180 days when found, 30 when not; a name matching several items is skipped) ----------
try {
  const todo = roster.filter((d) => { const s = S(d); return s.wikidataId ? due(s.qidAt, 180) : due(s.qidAt, 30); });
  for (let i = 0; i < todo.length; i += 40) {
    const part = todo.slice(i, i + 40), res = resolveRows(await sparql(resolveQuery(part.map((d) => d.name))));
    for (const d of part) {
      const s = S(d), L = res[d.name] || [];
      s.qidAt = new Date(NOW).toISOString();
      if (L.length === 1) { s.wikidataId = L[0].q; if (L[0].imdb) s.imdbId = L[0].imdb; }
      else if (!L.length) s.wikidataId = s.wikidataId || null;
    }
  }
  SOURCES.wikidataIds = `ok (${roster.filter((d) => S(d).wikidataId).length} matched)`;
} catch (e) { SOURCES.wikidataIds = "error: " + e.message; log("  Wikidata ids: " + e.message); }

// ---------- 2. the batch: never checked first, then the oldest check ----------
const batch = roster.slice().sort((a, b) => (S(a).lastCheckedAt || "").localeCompare(S(b).lastCheckedAt || "") || a.name.localeCompare(b.name)).slice(0, LIMIT);
const inBatch = new Set(batch.map((d) => d.id));
const failed = {}; // id → set of sources that failed for this cinematographer this run
const fail = (id, src) => (failed[id] = failed[id] || new Set()).add(src);

// Article, IMDb and TMDB ids of the batch
const bq = batch.map((d) => S(d).wikidataId).filter(Boolean);
try {
  for (let i = 0; i < bq.length; i += 40) {
    const info = infoRows(await sparql(infoQuery(bq.slice(i, i + 40))));
    for (const d of batch) { const s = S(d), o = info[s.wikidataId]; if (!o) continue; s.wpTitle = o.wp; if (o.imdb) s.imdbId = o.imdb; if (o.tmdb) s.tmdbId = o.tmdb; }
  }
} catch (e) { log("  Wikidata links: " + e.message); for (const d of batch) fail(d.id, "p"); }

// ---------- 3. IMDb datasets ----------
const imdbOf = {}; // id → film rows
let imdbOk = false;
try {
  // IMDb ids for names Wikidata did not give: one person of that exact name with the profession (checked monthly)
  const miss = roster.filter((d) => !S(d).imdbId && due(S(d).nameAt, 30));
  if (miss.length) {
    const keys = new Map(miss.map((d) => [personKey(d.name), d])), hits = new Map();
    const n = await stream("name.basics.tsv.gz", (line) => { const h = nameHit(line, keys); if (h) hits.set(h.key, (hits.get(h.key) || []).concat(h.nconst)); });
    for (const [k, d] of keys) { const L = hits.get(k) || []; const s = S(d); s.nameAt = new Date(NOW).toISOString(); if (L.length === 1) s.imdbId = L[0]; }
    log(`  name.basics: ${n} people read, ${miss.filter((d) => S(d).imdbId).length} of ${miss.length} names matched`);
  }
  const byN = new Map(roster.filter((d) => S(d).imdbId).map((d) => [S(d).imdbId, d.id]));
  const credits = new Map(); // id → tconsts
  const pn = await stream("title.principals.tsv.gz", (line) => { const h = principalsHit(line, byN); if (h) { const id = byN.get(h[1]); (credits.get(id) || credits.set(id, new Set()).get(id)).add(h[0]); } });
  const all = new Set(); for (const L of credits.values()) for (const t of L) all.add(t);
  const parentOf = new Map();
  await stream("title.episode.tsv.gz", (line) => { const h = episodeHit(line, all); if (h) parentOf.set(h[0], h[1]); });
  const want = new Set([...all].map((t) => parentOf.get(t) || t)), basics = new Map();
  await stream("title.basics.tsv.gz", (line) => { const h = basicsHit(line, want); if (h) basics.set(h.tconst, h); });
  for (const [id, L] of credits) imdbOf[id] = imdbFilms(L, parentOf, basics);
  imdbOk = true;
  SOURCES.imdb = `ok (${pn} credits read, ${byN.size} cinematographers with an IMDb id, ${credits.size} with credits)`;
  log("  IMDb: " + SOURCES.imdb);
} catch (e) { SOURCES.imdb = "error: " + e.message; log("  IMDb datasets: " + e.message); }

// ---------- 4. Wikidata works and awards of the batch ----------
const wdFilms = {}, wdAwards = {}, sitelinks = {};
let wdRev = 0;
let wdOk = true;
try {
  for (let i = 0; i < bq.length; i += 20) {
    const part = bq.slice(i, i + 20);
    Object.assign(wdFilms, filmsRows(await sparql(filmsQuery(part))));
    Object.assign(wdAwards, awardsRows(await sparql(awardsQuery(part))));
    // awards stored on film and ceremony items, the cinematographer as winner / nominee qualifier
    try { for (const [q, L] of Object.entries(awardsRows(await sparql(awardsReverseQuery(part))))) wdAwards[q] = (wdAwards[q] || []).concat(L); wdRev += part.length; }
    catch (e) { log("  Wikidata reverse awards: " + e.message); }
    try { Object.assign(sitelinks, sitelinksRows(await sparql(sitelinksQuery(part)))); } catch (e) { log("  Wikidata sitelinks: " + e.message); }
  }
  SOURCES.wikidata = `ok (${bq.length} cinematographers; reverse statements on film / ceremony items for ${wdRev})`;
} catch (e) { wdOk = false; SOURCES.wikidata = "error: " + e.message; log("  Wikidata works/awards: " + e.message); }

// ---------- 5. Wikipedia ----------
const wpFilms = {}, wpAwards = {};
let wpRead = 0, wpErr = 0, wpSub = 0, nativeN = 0;
const nativeLangs = {};
// Which "List of awards and nominations received by …" pages exist (50 titles per request)
const listExists = new Set();
try {
  const names = batch.filter((d) => S(d).wpTitle).map((d) => awardsListTitle(S(d).wpTitle.replace(/\s*\(.*\)$/, "")));
  for (let i = 0; i < names.length; i += 50) {
    const r = await wiki({ action: "query", titles: names.slice(i, i + 50).join("|"), redirects: "1" });
    for (const p of (r.query && r.query.pages) || []) if (!p.missing && p.title) listExists.add(p.title);
    for (const rd of (r.query && r.query.redirects) || []) if (listExists.has(rd.to)) listExists.add(rd.from);
  }
} catch (e) { log("  Wikipedia list pages: " + e.message); }
const wikitext = async (title) => {
  const r = await wiki({ action: "query", prop: "revisions|pageprops", rvprop: "content", rvslots: "main", titles: title, redirects: "1" });
  const p = ((r.query && r.query.pages) || [])[0];
  if (!p || p.missing) return null;
  return { text: p.revisions && p.revisions[0] && p.revisions[0].slots && p.revisions[0].slots.main.content || "", item: p.pageprops && p.pageprops.wikibase_item };
};
for (const d of batch) {
  const s = S(d);
  if (!s.wpTitle) continue;
  try {
    const page = await wikitext(s.wpTitle);
    if (!page || (s.wikidataId && page.item && page.item !== s.wikidataId)) continue; // the article must be this person's
    wpRead++;
    wpFilms[d.id] = wikiFilmography(page.text);
    wpAwards[d.id] = wikiAwards(page.text, d.name, false);
    const lt = awardsListTitle(s.wpTitle.replace(/\s*\(.*\)$/, ""));
    // the awards list page, and any sub-page the awards section points to ({{Main|…}}), at most three
    const subs = [...new Set([...(listExists.has(lt) ? [lt] : []), ...awardsSubpages(page.text)])].slice(0, 3);
    for (const t of subs) { const lp = await wikitext(t); if (lp) { wpAwards[d.id] = wpAwards[d.id].concat(wikiAwards(lp.text, d.name, true)); wpSub++; } }
  } catch (e) { wpErr++; fail(d.id, "p"); }
}
// Native-language award coverage: always inspect available sitelinks, even when English Wikipedia
// already lists three or more awards. A profile may have a complete English page but omit regional awards.
// Read up to three distinct language editions per person (configurable), with identity checks before parsing.
const nativeLimit = Math.max(1, Math.min(10, +(process.env.DOPP_NATIVE_WIKI_LIMIT || 3)));
for (const d of batch) {
  const s = S(d), links = sitelinks[s.wikidataId];
  if (!links) continue;
  const langs = NATIVE_WIKIS.filter((l) => links[l]).slice(0, nativeLimit);
  for (const lang of langs) {
    try {
      const r = await wiki({ action: "query", prop: "revisions|pageprops", rvprop: "content", rvslots: "main", titles: links[lang], redirects: "1" }, lang);
      const p = ((r.query && r.query.pages) || [])[0];
      if (!p || p.missing || (p.pageprops && p.pageprops.wikibase_item && p.pageprops.wikibase_item !== s.wikidataId)) continue;
      const text = p.revisions && p.revisions[0] && p.revisions[0].slots && p.revisions[0].slots.main.content || "";
      const L = wikiAwards(text, d.name, false);
      if (L.length) { wpAwards[d.id] = (wpAwards[d.id] || []).concat(L); nativeN++; nativeLangs[lang] = (nativeLangs[lang] || 0) + 1; }
    } catch (e) { log(`  ${lang} Wikipedia (${d.name}): ${e.message}`); }
  }
}
SOURCES.wikipedia = `${wpErr ? "degraded" : "ok"} (${wpRead} articles read, ${wpSub} awards pages, native-language awards for ${nativeN}${nativeN ? " " + JSON.stringify(nativeLangs) : ""}${wpErr ? ", " + wpErr + " failed" : ""})`;

// ---------- 6. TMDB (only with a key) ----------
const tmFilms = {};
if (TMDB_KEY || TMDB_TOKEN) {
  let n = 0, err = 0;
  for (const d of batch) {
    const id = S(d).tmdbId; if (!id) continue;
    try {
      await sleep(+process.env.DOPP_TMDB_GAP || 260);
      tmFilms[d.id] = tmdbFilms(await get(`${TMDB}/3/person/${id}/combined_credits?language=en-US${TMDB_KEY ? "&api_key=" + encodeURIComponent(TMDB_KEY) : ""}`, { headers: TMDB_TOKEN ? { Authorization: "Bearer " + TMDB_TOKEN } : {} }));
      n++;
    } catch (e) { err++; fail(d.id, "t"); }
  }
  SOURCES.tmdb = `${err ? "degraded" : "ok"} (${n} cinematographers${err ? ", " + err + " failed" : ""})`;
} else SOURCES.tmdb = "not configured (no TMDB_API_KEY / TMDB_TOKEN secret)";

// ---------- 7. profiles ----------
const today = new Date(NOW).toISOString().slice(0, 10);
const profiles = {};
let shrunk = 0;
for (const d of roster) {
  const s = S(d), old = normalizeExistingProfile(prevProfiles[d.id]);
  if (!inBatch.has(d.id)) {
    // Outside the batch: the previous profile, with any new IMDb credit added (never removed)
    if (imdbOk && imdbOf[d.id] && imdbOf[d.id].length) {
      const base = old || { n: d.name, f: [], w: [], m: [], s: {}, c: null };
      const u = unionProfile(base, { ...base, f: mergeFilms(canonicalFilmRows(imdbOf[d.id])).films });
      profiles[d.id] = { ...u, n: d.name, s: { ...(base.s || {}), i: imdbOf[d.id].length } };
    } else if (old) profiles[d.id] = old;
    continue;
  }
  const fm = mergeFilms(canonicalFilmRows([...(imdbOf[d.id] || []), ...(wdFilms[s.wikidataId] || []), ...(wpFilms[d.id] || []), ...(tmFilms[d.id] || [])]));
  const aw = mergeAwards(canonicalAwardRows([...(wdAwards[s.wikidataId] || []), ...(wpAwards[d.id] || [])]));
  let p = { n: d.name, f: fm.films, w: aw.w, m: aw.m, s: fm.counts, c: today };
  if (aw.h.length) p.h = aw.h;
  const bad = (s.imdbId && !imdbOk) || (s.wikidataId && !wdOk) || (failed[d.id] && failed[d.id].size);
  // Never an emptier profile: a failed source, or far fewer films or awards than before, keeps the earlier entries
  if (old && (bad || p.f.length < old.f.length * 0.5 || p.w.length + p.m.length + (p.h || []).length < (old.w.length + old.m.length + (old.h || []).length) * 0.5)) {
    if (!bad) shrunk++;
    const u = unionProfile(old, p);
    // Awards read by an older parser are not carried over (they may be wrong, not just fewer): films only
    if (s.awv !== AWARDS_V && !bad) { u.w = p.w; u.m = p.m; if (p.h) u.h = p.h; else delete u.h; }
    p = u;
  }
  s.awv = AWARDS_V;
  s.lastCheckedAt = new Date(NOW).toISOString();
  s.status = !s.wikidataId && !s.imdbId ? "not-found" : bad ? "partial" : "ok";
  p = dropStrayWorks(p);
  if (p.f.length || p.w.length || p.m.length || (p.h || []).length) profiles[d.id] = p;
}
// ---------- 8. posters: the picture of each film's English Wikipedia article ----------
// Wikidata names the article of every film of the person; the article's picture is its poster. Kept from the last run;
// a person of the batch, or one never read, is read now. Stored as {"title|year": path under upload.wikimedia.org/wikipedia/}
let posterN = 0, posterErr = 0, dirN = 0;
{
  const todo = roster.filter((d) => profiles[d.id] && S(d).wikidataId && (inBatch.has(d.id) || S(d).posterV !== 5));
  for (const d of roster) if (profiles[d.id] && prevProfiles[d.id] && prevProfiles[d.id].i) profiles[d.id].i = prevProfiles[d.id].i;
  // Directors of the same films, from the same answer ({"title|year": [names]}): the page counts who they worked with most
  for (const d of roster) if (profiles[d.id] && prevProfiles[d.id] && prevProfiles[d.id].d) profiles[d.id].d = prevProfiles[d.id].d;
  const dirs = {};
  const byArticle = new Map(), done = new Set(), noHost = new Set();
  for (let i = 0; i < todo.length; i += 15) {
    const part = todo.slice(i, i + 15), idOf = new Map(part.map((d) => [S(d).wikidataId, d.id]));
    try {
      for (const r of posterRows(await sparql(posterQuery([...idOf.keys()])))) {
        const id = idOf.get(r.dop), f = id && matchFilm(profiles[id].f, r);
        if (f && r.dirs.length) (dirs[id] = dirs[id] || {})[f[0] + "|" + (f[1] || "")] = r.dirs;
        if (f) (byArticle.get(r.article) || byArticle.set(r.article, []).get(r.article)).push([id, f[0] + "|" + (f[1] || "")]);
      }
      part.forEach((d) => done.add(d.id));
    } catch (e) { posterErr++; log("  posters (Wikidata): " + e.message); if (posterErr > 3) break; }
  }
  const titles = [...byArticle.keys()], fresh = {};
  for (let i = 0; i < titles.length; i += 50) {
    try {
      const r = await wiki({ action: "query", prop: "pageimages", piprop: "thumbnail|original", pithumbsize: "250", pilicense: "any", pilimit: "50", redirects: "1", titles: titles.slice(i, i + 50).join("|") });
      const q = r.query || {}, back = new Map();
      for (const m of [...(q.normalized || []), ...(q.redirects || [])]) back.set(m.to, [...(back.get(m.to) || []), m.from]);
      const from = (t, n = 0) => [t, ...(n < 3 ? (back.get(t) || []).flatMap((x) => from(x, n + 1)) : [])];
      for (const pg of q.pages || []) {
        const src = posterPath(wikiPoster(pg)); if (!src) { if (pg.thumbnail) noHost.add(String(pg.thumbnail.source).split("/").slice(0, 5).join("/")); continue; }
        for (const t of from(pg.title)) for (const [id, key] of byArticle.get(t) || []) { (fresh[id] = fresh[id] || {})[key] = src; }
      }
    } catch (e) { posterErr++; log("  posters (Wikipedia): " + e.message); if (posterErr > 5) break; }
  }
  for (const d of todo) {
    if (!done.has(d.id)) continue;
    const p = profiles[d.id], keys = new Set(p.f.map((f) => f[0] + "|" + (f[1] || "")));
    // merged with what was known: a failed request never removes a poster; a film no longer listed takes its poster along
    const all = Object.fromEntries(Object.entries({ ...(p.i || {}), ...(fresh[d.id] || {}) }).filter(([k]) => keys.has(k)));
    if (Object.keys(all).length) { p.i = all; posterN += Object.keys(all).length; }
    const who = Object.fromEntries(Object.entries({ ...(p.d || {}), ...(dirs[d.id] || {}) }).filter(([k]) => keys.has(k)));
    if (Object.keys(who).length) { p.d = who; dirN += Object.keys(who).length; }
    if (!posterErr) { S(d).postersAt = new Date(NOW).toISOString(); S(d).posterV = 5; }
  }
  if (noHost.size) log("  posters left out, address: " + [...noHost].slice(0, 5).join(" "));
  log(`  posters: ${byArticle.size} film articles`);
  SOURCES.posters = `${posterErr ? "degraded" : "ok"} (${posterN} posters, directors of ${dirN} films for ${todo.length} cinematographers read now)`;
}
// Every picture and director list belongs to a film of the list as it is now
for (const p of Object.values(profiles)) for (const k of ["i", "d"]) if (p[k]) { const m = rekey(p.f, p[k]); if (Object.keys(m).length) p[k] = m; else delete p[k]; }
// Cinematographers taken off the Watchlist drop out of the file (their state stays for a return)
const completed = roster.filter((d) => S(d).lastCheckedAt).length;
const out = { v: 1, meta: { generatedAt: new Date(NOW).toISOString(), totalProfiles: Object.keys(profiles).length, completedCount: completed, rosterSize: roster.length, batch: batch.length, sources: SOURCES }, profiles };
fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(OUT + ".tmp", JSON.stringify(out)); fs.renameSync(OUT + ".tmp", OUT);
state.v = 1; state.updatedAt = out.meta.generatedAt;
fs.writeFileSync(STATE + ".tmp", JSON.stringify(state)); fs.renameSync(STATE + ".tmp", STATE);
const raw = fs.statSync(OUT).size, gz = zlib.gzipSync(fs.readFileSync(OUT)).length;
log(`Wrote ${path.relative(ROOT, OUT)}: ${out.meta.totalProfiles} profiles, ${completed}/${roster.length} checked at least once, ${(raw / 1024).toFixed(1)} KB (${(gz / 1024).toFixed(1)} KB gzipped)${shrunk ? `, ${shrunk} kept earlier entries (much smaller result)` : ""}`);
for (const [k, v] of Object.entries(SOURCES)) log(`  ${k}: ${v}`);
// A few profiles in the log, to check by eye (counts, sources, the newest entries)
for (const n of (process.env.DOPP_REPORT || "roger-deakins,vittorio-storaro,ping-bin-lee,christopher-doyle,robbie-ryan,lukasz-zal").split(",")) {
  const p = profiles[n]; if (!p) continue;
  log(`  ${p.n}: ${p.f.length} films · ${p.w.length} wins · ${p.m.length} nominations · ${(p.h || []).length} honorary · sources ${JSON.stringify(p.s)}`);
  log(`     films: ${p.f.slice(0, 4).map((x) => x[0] + " (" + (x[1] || "—") + ")").join("; ")}`);
  if (p.w.length) log(`     wins: ${p.w.slice(0, 3).map((x) => x.filter((v) => v != null).join(" · ")).join("; ")}`);
  if (p.m.length) log(`     nominations: ${p.m.slice(0, 3).map((x) => x.filter((v) => v != null).join(" · ")).join("; ")}`);
}
