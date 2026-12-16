#!/usr/bin/env node
// Torrent & Home Video (#torrent): builds data/home-video.json from data/releases.json, data/festivals.json,
// data/watchlist.json, and config/home-video-watchlist.json, enriches with TMDB + OMDb, and verifies clean torrent
// availability (pre-VOD & post-VOD/Blu-ray) plus EN/VI subtitles before public display.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  keyOf,
  enrichFilm,
  buildFilms,
  sortFilms,
  metaOf,
  isDueVerify,
  verifyFilm,
} from "./lib/home-video-status.mjs";

const ROOT = process.env.HV_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (f) => path.join(ROOT, f);
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(P(f), "utf8")); } catch { return d; } };
const today = process.env.HV_TODAY || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

const releases = read("data/releases.json", null);
if (!releases || !Array.isArray(releases.vod) || !Array.isArray(releases.disc)) {
  console.error("data/releases.json missing or unreadable: previous file kept");
  process.exit(1);
}
const fest = read("data/festivals.json", { festivals: [], filmInfo: {} });
const wl = read("data/watchlist.json", { names: [] });
const pins = (read("config/home-video-watchlist.json", { pins: [] }).pins || []).filter((p) => p && (p.title || p.imdb));
const prev = read("data/home-video.json", null);

const tmdbKey = process.env.TMDB_API_KEY || "";
const tmdbToken = process.env.TMDB_TOKEN || "";
const omdbKey = process.env.OMDB_API_KEY || "";

const fetchJSON = async (url, opts = {}) => {
  for (let i = 0; i < 2; i++) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
    try {
      const r = await fetch(url, {
        ...opts,
        signal: ac.signal,
        headers: {
          accept: "application/json",
          "user-agent": "Mozilla/5.0 (compatible; DoPGazetteTorrent/1.0; +https://github.com/ngnmphuc/dop-gazette)",
          ...(tmdbToken && url.includes("themoviedb.org") ? { authorization: "Bearer " + tmdbToken } : {}),
          ...(opts.headers || {}),
        },
      });
      if (r.status === 429) { await new Promise((res) => setTimeout(res, 1200 * (i + 1))); continue; }
      if (!r.ok) return null;
      return await r.json();
    } catch { if (i === 1) return null; } finally { clearTimeout(t); }
  }
  return null;
};

// 1. Optional TMDB + OMDb enrichment cache (refreshed every 7 days)
const cache = { ...((prev && prev.cache) || {}) };
let enrichStats = { enabled: !!(tmdbKey || tmdbToken || omdbKey), used: 0, ok: 0 };
if (enrichStats.enabled) {
  const maxEnrich = +(process.env.HV_TMDB_MAX || 40);
  const candidates = new Map();
  for (const x of [...(releases.vod || []), ...(releases.disc || [])]) {
    if (!x.t || !(x.y >= 2024)) continue;
    const k = keyOf(x.t, x.y);
    if (!candidates.has(k)) candidates.set(k, { t: x.t, y: x.y });
  }
  const due = [...candidates.entries()]
    .filter(([k]) => !cache[k] || !cache[k].at || Date.parse(cache[k].at) < Date.parse(today) - 7 * 864e5)
    .slice(0, maxEnrich);

  for (const [k, c] of due) {
    enrichStats.used++;
    try {
      const res = await enrichFilm(c, cache[k] || null, fetchJSON, { tmdbKey, tmdbToken, omdbKey, today });
      cache[k] = res.entry;
      if (res.tmdbOk || res.omdbOk) enrichStats.ok++;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
}

let films = buildFilms({ releases, fest, wl, pins, cache, prev, today });
films = sortFilms(films, today);

// 2. Automated clean-torrent & EN/VI subtitle verification (skip external network calls in offline HV_ROOT tests unless HV_VERIFY=1)
const runVerify = process.env.HV_VERIFY === "1" || (!process.env.HV_ROOT && process.env.HV_SKIP_VERIFY !== "1");
let verifyStats = { enabled: runVerify, checked: 0, withImdb: 0, torOk: 0, subOk: 0, verified: 0 };
if (runVerify) {
  const maxVerify = +(process.env.HV_VERIFY_MAX || 120);
  const osKey = process.env.OPENSUBTITLES_API_KEY || "";
  const subdlKey = process.env.SUBDL_API_KEY || "";
  const dueVerify = films.filter((f) => isDueVerify(f, today)).slice(0, maxVerify);

  let idx = 0;
  const workers = Array.from({ length: Math.min(4, dueVerify.length) }, async () => {
    while (idx < dueVerify.length) {
      const f = dueVerify[idx++];
      verifyStats.checked++;
      try { await verifyFilm(f, fetchJSON, { today, osKey, subdlKey }); } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
  });
  await Promise.all(workers);
}

for (const f of films) {
  if (typeof f.verified !== "boolean") f.verified = false;
  if (f.imdb) verifyStats.withImdb++;
  if (f.tor && f.tor.ok) verifyStats.torOk++;
  if (f.sub && (f.sub.en || f.sub.vi)) verifyStats.subOk++;
}
verifyStats.verified = films.filter((f) => f.verified === true).length;

const meta = metaOf(films, today);
if (prev && Array.isArray(prev.films) && prev.films.length >= 10 && films.length < prev.films.length / 2) {
  console.error(`home video: ${films.length} films against ${prev.films.length} before: previous file kept`);
  process.exit(1);
}

const out = {
  v: 1,
  updatedAt: new Date().toISOString(),
  today,
  src: { releases: releases.updatedAt || null, festivals: fest.updatedAt || null, enrich: enrichStats, verify: verifyStats },
  cache,
  meta,
  films,
};
fs.mkdirSync(P("data"), { recursive: true });
fs.writeFileSync(P("data/home-video.json"), JSON.stringify(out));
console.log(`Torrent: ${meta.total} films (${verifyStats.verified} verified with clean release + EN/VI sub; imdb=${verifyStats.withImdb}, torOk=${verifyStats.torOk}, subOk=${verifyStats.subOk}; ${meta.available} available; ${meta.upcoming} upcoming) · checked ${verifyStats.checked}`);
