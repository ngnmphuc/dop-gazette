#!/usr/bin/env node
// Home Video (#home-video, 12 Dec 2026): data/home-video.json from data/releases.json (official US streaming / digital
// and Blu-ray / 4K dates: When To Stream, Blu-ray.com, read by scripts/releases.mjs; nothing is scraped again here),
// data/festivals.json (pedigree, budget / gross, line-up films with a streaming date) and data/watchlist.json, plus
// manual pins (config/home-video-watchlist.json). With TMDB_API_KEY or TMDB_TOKEN, the US watch providers of each
// film (TMDB, at most HV_TMDB_MAX lookups per run, each film again after 7 days). Safe write: a result that loses more
// than half of the previous films, or an unreadable calendar, keeps the previous file (exit 1).
// Env: HV_ROOT (tests), HV_TODAY (tests), HV_TMDB_MAX (default 40).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildFilms, sortFilms, metaOf, tmdbProviders } from "./lib/home-video-status.mjs";

const ROOT = process.env.HV_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (f) => path.join(ROOT, f);
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(P(f), "utf8")); } catch { return d; } };
const today = process.env.HV_TODAY || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

const releases = read("data/releases.json", null);
if (!releases || !Array.isArray(releases.vod) || !Array.isArray(releases.disc)) { console.error("data/releases.json missing or unreadable: previous file kept"); process.exit(1); }
const fest = read("data/festivals.json", { festivals: [], filmInfo: {} });
const wl = read("data/watchlist.json", { names: [] });
const pins = (read("config/home-video-watchlist.json", { pins: [] }).pins || []).filter((p) => p && (p.title || p.imdb));
const prev = read("data/home-video.json", null);

let films = buildFilms({ releases, fest, wl, pins, prev, today });

// TMDB watch providers (optional)
const key = process.env.TMDB_API_KEY || "", token = process.env.TMDB_TOKEN || "";
let tmdb = { used: 0, ok: 0, err: 0, enabled: !!(key || token) };
if (key || token) {
  const max = +(process.env.HV_TMDB_MAX || 40);
  const fetchJSON = async (url) => {
    for (let i = 0; i < 3; i++) {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 10000);
      try {
        const r = await fetch(url, { signal: ac.signal, headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; DoPGazetteHomeVideo/1.0; +https://github.com/ngnmphuc/dop-gazette)", ...(token ? { authorization: "Bearer " + token } : {}) } });
        if (r.status === 429) { await new Promise((res) => setTimeout(res, 1500 * (i + 1))); continue; }
        if (!r.ok) return null;
        return await r.json();
      } catch { if (i === 2) return null; } finally { clearTimeout(t); }
    }
    return null;
  };
  const due = films.filter((f) => !f.provAt || Date.parse(f.provAt) < Date.parse(today) - 7 * 864e5).slice(0, max);
  for (const f of due) {
    tmdb.used++;
    try { const p = await tmdbProviders(f, fetchJSON, { key }); if (p) { f.prov = p; tmdb.ok++; } f.provAt = today; } catch { tmdb.err++; }
    await new Promise((r) => setTimeout(r, 250));
  }
}

films = sortFilms(films, today);
const meta = metaOf(films, today);
if (prev && Array.isArray(prev.films) && prev.films.length >= 10 && films.length < prev.films.length / 2) {
  console.error(`home video: ${films.length} films against ${prev.films.length} before: previous file kept`); process.exit(1);
}
const out = { v: 1, updatedAt: new Date().toISOString(), today, src: { releases: releases.updatedAt || null, festivals: fest.updatedAt || null, tmdb }, meta, films };
fs.mkdirSync(P("data"), { recursive: true });
fs.writeFileSync(P("data/home-video.json"), JSON.stringify(out));
console.log(`Home video: ${meta.total} films (${meta.available} available: ${meta.vodReady} on VOD, ${meta.discReady} on disc; ${meta.upcoming} upcoming) · from releases ${meta.fromReleases}, festivals ${meta.fromFestivals}, pinned ${meta.manual}, kept ${meta.kept} · categories ${JSON.stringify(meta.byCat)}${tmdb.enabled ? ` · TMDB ${tmdb.ok}/${tmdb.used}` : " · TMDB off (no key)"}`);
