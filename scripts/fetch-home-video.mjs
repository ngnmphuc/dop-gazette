#!/usr/bin/env node
// Torrent tab (#torrent): enriches candidate films via TMDB + OMDb (cached in data/home-video-cache.json
// and persisted inside data/home-video.json._cache), filters notable films, and writes data/home-video.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectCandidates, enrichDue, enrichFilm, buildFilms, sortFilms, metaOf, availDate } from "./lib/home-video-status.mjs";

const ROOT = process.env.HV_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (f) => path.join(ROOT, f);
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(P(f), "utf8")); } catch { return d; } };
const today = process.env.HV_TODAY || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

const releases = read("data/releases.json", null);
if (!releases || !Array.isArray(releases.vod) || !Array.isArray(releases.disc)) { console.error("data/releases.json missing or unreadable: previous file kept"); process.exit(1); }
const fest = read("data/festivals.json", { festivals: [], filmInfo: {} });
const wl = read("data/watchlist.json", { names: [] });
const trending = read("data/films.json", { films: [] });
const prev = read("data/home-video.json", null);
const cacheFile = read("data/home-video-cache.json", null);
const cache = {
  ...((prev && typeof prev._cache === "object" && prev._cache) || {}),
  ...((cacheFile && typeof cacheFile.items === "object" && cacheFile.items) || {}),
};

// Accept either standard 32-char TMDB API Key OR long JWT Read Access Token placed in TMDB_API_KEY / TMDB_TOKEN
const rawKey = (process.env.TMDB_API_KEY || "").trim();
const rawToken = (process.env.TMDB_TOKEN || "").trim();
const tmdbToken = rawToken || (/^eyJ/.test(rawKey) || rawKey.length > 60 ? rawKey : "");
const tmdbKey = tmdbToken === rawKey ? "" : rawKey;
const omdbKey = (process.env.OMDB_API_KEY || "").trim();
const hasTmdb = !!(tmdbKey || tmdbToken), hasOmdb = !!omdbKey;

const fetchJSON = async (url, opts = {}) => {
  for (let i = 0; i < 3; i++) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 10000);
    try {
      const r = await fetch(url, {
        ...opts,
        signal: ac.signal,
        headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)", ...(opts.headers || {}) },
      });
      if (r.status === 429) { await new Promise((res) => setTimeout(res, 1500 * (i + 1))); continue; }
      if (!r.ok) return null;
      return await r.json();
    } catch { if (i === 2) return null; } finally { clearTimeout(t); }
  }
  return null;
};

// Enrich candidates BEFORE filtering so Box Office, Acclaimed & Arthouse have real TMDB/OMDb data
const enrichMax = +(process.env.HV_ENRICH_MAX ?? 250);
const stats = { due: 0, used: 0, tmdbOk: 0, omdbOk: 0, tmdbOn: hasTmdb, omdbOn: hasOmdb };
if ((hasTmdb || hasOmdb) && enrichMax > 0) {
  const { films: cands } = collectCandidates({ releases, fest, wl, today });
  const due = cands.filter((c) => enrichDue(c, cache[c.k], today, { hasTmdb, hasOmdb }));
  stats.due = due.length;
  // Prioritize uncached & recently released films first
  due.sort((a, b) => {
    const ca = cache[a.k] ? 1 : 0, cb = cache[b.k] ? 1 : 0;
    if (ca !== cb) return ca - cb;
    const da = availDate(a, today), db = availDate(b, today);
    if (da || db) return da && db ? (da < db ? 1 : -1) : (da ? -1 : 1);
    return (cache[a.k]?.at || "").localeCompare(cache[b.k]?.at || "");
  });
  for (const c of due.slice(0, enrichMax)) {
    stats.used++;
    try {
      const res = await enrichFilm(c, cache[c.k], fetchJSON, { tmdbKey, tmdbToken, omdbKey, today });
      cache[c.k] = res.entry;
      if (res.tmdbOk) stats.tmdbOk++;
      if (res.omdbOk) stats.omdbOk++;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  // Prune stale cache entries older than ~18 months
  const cutoff = new Date(Date.parse(today + "T00:00:00Z") - 540 * 864e5).toISOString().slice(0, 10);
  for (const k of Object.keys(cache)) if (cache[k] && cache[k].at && cache[k].at < cutoff) delete cache[k];
  fs.mkdirSync(P("data"), { recursive: true });
  fs.writeFileSync(P("data/home-video-cache.json"), JSON.stringify({ v: 1, updatedAt: new Date().toISOString(), items: cache }));
}

let films = sortFilms(buildFilms({ releases, fest, wl, trending, cache, prev, today }), today);
const meta = metaOf(films, today);
if (prev && Array.isArray(prev.films) && prev.films.length >= 10 && films.length < prev.films.length / 2) {
  console.error(`torrent: ${films.length} films against ${prev.films.length} before: previous file kept`); process.exit(1);
}
const out = { v: 1, updatedAt: new Date().toISOString(), today, src: { releases: releases.updatedAt || null, festivals: fest.updatedAt || null, enrich: stats }, meta, films, ...(Object.keys(cache).length ? { _cache: cache } : {}) };
fs.mkdirSync(P("data"), { recursive: true });
fs.writeFileSync(P("data/home-video.json"), JSON.stringify(out));
console.log(`Torrent: ${meta.total} films (${meta.available} available: ${meta.vodReady} VOD, ${meta.discReady} disc; ${meta.upcoming} upcoming) · categories ${JSON.stringify(meta.byCat)} · enrich ${stats.used}/${stats.due} [TMDB ${hasTmdb ? stats.tmdbOk : "off"}, OMDb ${hasOmdb ? stats.omdbOk : "off"}] · cache ${Object.keys(cache).length}`);
