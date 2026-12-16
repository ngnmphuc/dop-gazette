#!/usr/bin/env node
// Home Video (#home-video, 12 Dec 2026): data/home-video.json from data/releases.json, data/festivals.json,
// data/watchlist.json, and config/home-video-watchlist.json, plus automated verification of clean torrent releases
// (pre-VOD & post-VOD/Blu-ray) and English/Vietnamese subtitles before public display.
// Env: HV_ROOT (tests), HV_TODAY (tests), HV_TMDB_MAX (default 40), HV_VERIFY_MAX (default 100), HV_VERIFY.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildFilms, sortFilms, metaOf, tmdbProviders, isDueVerify, verifyFilm } from "./lib/home-video-status.mjs";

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

const key = process.env.TMDB_API_KEY || "", token = process.env.TMDB_TOKEN || "";
const fetchJSON = async (url, opts = {}) => {
  for (let i = 0; i < 2; i++) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
    try {
      const r = await fetch(url, {
        ...opts,
        signal: ac.signal,
        headers: {
          accept: "application/json",
          "user-agent": "Mozilla/5.0 (compatible; DoPGazetteHomeVideo/1.0; +https://github.com/ngnmphuc/dop-gazette)",
          ...(token && url.includes("themoviedb.org") ? { authorization: "Bearer " + token } : {}),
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

// TMDB watch providers (optional)
let tmdb = { used: 0, ok: 0, err: 0, enabled: !!(key || token) };
if (key || token) {
  const max = +(process.env.HV_TMDB_MAX || 40);
  const due = films.filter((f) => !f.provAt || Date.parse(f.provAt) < Date.parse(today) - 7 * 864e5).slice(0, max);
  for (const f of due) {
    tmdb.used++;
    try { const p = await tmdbProviders(f, fetchJSON, { key }); if (p) { f.prov = p; tmdb.ok++; } f.provAt = today; } catch { tmdb.err++; }
    await new Promise((r) => setTimeout(r, 250));
  }
}

// Sort before verification so available and nearest-release films are checked first
films = sortFilms(films, today);

// Automated clean-torrent & EN/VI subtitle verification (skip external network calls in HV_ROOT unit tests unless HV_VERIFY=1)
const runVerify = process.env.HV_VERIFY === "1" || (!process.env.HV_ROOT && process.env.HV_SKIP_VERIFY !== "1");
let verifyStats = { enabled: runVerify, checked: 0, verified: 0 };
if (runVerify) {
  const maxVerify = +(process.env.HV_VERIFY_MAX || 100);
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
}
verifyStats.verified = films.filter((f) => f.verified === true).length;

const meta = metaOf(films, today);
if (prev && Array.isArray(prev.films) && prev.films.length >= 10 && films.length < prev.films.length / 2) {
  console.error(`home video: ${films.length} films against ${prev.films.length} before: previous file kept`); process.exit(1);
}
const out = { v: 1, updatedAt: new Date().toISOString(), today, src: { releases: releases.updatedAt || null, festivals: fest.updatedAt || null, tmdb, verify: verifyStats }, meta, films };
fs.mkdirSync(P("data"), { recursive: true });
fs.writeFileSync(P("data/home-video.json"), JSON.stringify(out));
console.log(`Home video: ${meta.total} films (${verifyStats.verified} verified with torrent + EN/VI sub; ${meta.available} available: ${meta.vodReady} on VOD, ${meta.discReady} on disc; ${meta.upcoming} upcoming) · checked ${verifyStats.checked} · from releases ${meta.fromReleases}, festivals ${meta.fromFestivals}, pinned ${meta.manual}, kept ${meta.kept}${tmdb.enabled ? ` · TMDB ${tmdb.ok}/${tmdb.used}` : ""}`);
