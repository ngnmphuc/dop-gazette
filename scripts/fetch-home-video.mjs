#!/usr/bin/env node
// Torrent tracker (#torrent): builds data/home-video.json from data/releases.json and data/festivals.json,
// checks >= 1080p VOD/Blu-ray torrents starting D-2 before release date, and preserves 12-month sticky retention.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildFilms, sortFilms, metaOf, torrentDue, fetchTorrents, tmdbProviders } from "./lib/home-video-status.mjs";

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

const fetchJSON = async (url, opts = {}) => {
  for (let i = 0; i < 2; i++) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 10000);
    try {
      const r = await fetch(url, {
        ...opts,
        signal: ac.signal,
        headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; DoPGazetteTracker/1.0)", ...(opts.headers || {}) },
      });
      if (r.status === 429) { await new Promise((res) => setTimeout(res, 1500 * (i + 1))); continue; }
      if (!r.ok) return null;
      return await r.json();
    } catch { if (i === 1) return null; } finally { clearTimeout(t); }
  }
  return null;
};

// Torrent availability check (>= 1080p VOD & Blu-ray starting D-2)
const torMax = +(process.env.HV_TOR_MAX ?? 45);
let torStats = { checked: 0, matched: 0 };
if (torMax > 0) {
  const dueTor = films
    .filter((f) => torrentDue(f, today))
    .sort((a, b) => (a.torAt || "").localeCompare(b.torAt || ""))
    .slice(0, torMax);
  const nowIso = new Date().toISOString();
  for (const f of dueTor) {
    torStats.checked++;
    try {
      const res = await fetchTorrents(f, fetchJSON, nowIso);
      f.tor = res;
      f.torAt = today;
      if (res.vod.length || res.disc.length) torStats.matched++;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
}

// Optional TMDB providers
const key = process.env.TMDB_API_KEY || "", token = process.env.TMDB_TOKEN || "";
let tmdb = { used: 0, ok: 0, err: 0, enabled: !!(key || token) };
if (key || token) {
  const max = +(process.env.HV_TMDB_MAX || 40);
  const tmdbFetch = (u) => fetchJSON(u, token ? { headers: { authorization: "Bearer " + token } } : {});
  const due = films.filter((f) => !f.provAt || Date.parse(f.provAt) < Date.parse(today) - 7 * 864e5).slice(0, max);
  for (const f of due) {
    tmdb.used++;
    try { const p = await tmdbProviders(f, tmdbFetch, { key }); if (p) { f.prov = p; tmdb.ok++; } f.provAt = today; } catch { tmdb.err++; }
    await new Promise((r) => setTimeout(r, 250));
  }
}

films = sortFilms(films, today);
const meta = metaOf(films, today);
if (prev && Array.isArray(prev.films) && prev.films.length >= 10 && films.length < prev.films.length / 2) {
  console.error(`torrent: ${films.length} films against ${prev.films.length} before: previous file kept`); process.exit(1);
}
const out = { v: 1, updatedAt: new Date().toISOString(), today, src: { releases: releases.updatedAt || null, festivals: fest.updatedAt || null, tmdb, tor: torStats }, meta, films };
fs.mkdirSync(P("data"), { recursive: true });
fs.writeFileSync(P("data/home-video.json"), JSON.stringify(out));
console.log(`Torrent: ${meta.total} films (${meta.torReady} torrent ready, ${meta.available} available: ${meta.vodReady} VOD, ${meta.discReady} Blu-ray; ${meta.upcoming} upcoming) · checked ${torStats.checked} · from releases ${meta.fromReleases}, festivals ${meta.fromFestivals}, pinned ${meta.manual}, kept ${meta.kept}`);
