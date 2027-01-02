#!/usr/bin/env node
// Torrent & Home Video (#torrent): builds data/home-video.json from all 2026+ VOD & Blu-ray titles in data/releases.json
// plus notable recent theatrical releases, data/festivals.json, data/watchlist.json, and config/home-video-watchlist.json,
// enriches with TMDB + OMDb + Wikidata posters, tags Box Office / Arthouse / Acclaimed / Awards / Festival / Watchlist DoP,
// and auto-verifies clean HD+ torrent availability across JSON APIs + web trackers plus EN/VI subtitle badges.
import { releaseDirectors } from "../js/people.js";
import { tmdbAuth } from "./lib/tmdb.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MIN_YEAR,
  THEATER_LOOKBACK_DAYS,
  PRE_RELEASE_DAYS,
  QUALIFY_REV,
  keyOf,
  watchIndex,
  syncWatchlistDops,
  applyFestivalPedigree,
  enrichFilm,
  applyEnrichEntry,
  applySharedMetadata,
  fillWikidataCredits,
  isUnresolvedCredit,
  fillWikidataPosters,
  buildFilms,
  recheckFilmQualification,
  sortFilms,
  metaOf,
  computeSvodExcl,
  isInHotWindow,
  verifyPriority,
  sceneSignals,
  sceneAtom,
  sceneListing,
  isDueVerify,
  isFilmLeak,
  isCfOrBlockHtml,
  createSiteState,
  diagnoseTorrent,
  verifySubtitles,
  verifyFilm,
  diffAlerts,
  diffTvAlerts,
  uniqueDrops, releaseScope,
  sendTelegramAlerts,
  fetchEztvTorrents,
  is1080pPlus,
  isTvAlertQualified,
  isTvSeasonAired,
  dayDiff,
} from "./lib/home-video-status.mjs";

const ROOT = process.env.HV_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (f) => path.join(ROOT, f);
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(P(f), "utf8")); } catch { return d; } };
const today = process.env.HV_TODAY || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

const releases = read("data/releases.json", null);
if (!releases || !Array.isArray(releases.vod) || !Array.isArray(releases.disc)) {
  console.error("data/releases.json missing or unreadable: previous file kept");
  process.exit(1);
}
const fest = read("data/festivals.json", { festivals: [], filmInfo: {} });
const wl = read("data/watchlist.json", { names: [] });
const pins = (read("config/home-video-watchlist.json", { pins: [] }).pins || []).filter((p) => p && (p.title || p.imdb));
const prev = read("data/home-video.json", null);

const { key: tmdbKey, token: tmdbToken } = tmdbAuth();
const omdbKey = process.env.OMDB_API_KEY || "";
const diagImdb = String(process.env.HV_DIAG_IMDB || "").trim();

const BOT_UA = "Mozilla/5.0 (compatible; DoPGazetteTorrent/1.0; +https://github.com/ngnmphuc/dop-gazette)";
const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36";
const TORRENT_API_HOST = /(?:apibay\.org|knaben\.org|torrents-csv\.com|solidtorrents\.to)/i;
const uaFor = (url) => (TORRENT_API_HOST.test(url) ? BROWSER_UA : BOT_UA);

const fetchJSON = async (url, opts = {}) => {
  for (let i = 0; i < 2; i++) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 9000);
    try {
      const r = await fetch(url, {
        ...opts,
        signal: ac.signal,
        headers: {
          accept: "application/json",
          "user-agent": uaFor(url),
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

const fetchJSONRaw = async (url, opts = {}) => {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 9000);
  try {
    const r = await fetch(url, {
      ...opts,
      signal: ac.signal,
      headers: {
        accept: "application/json",
        "user-agent": uaFor(url),
        ...(tmdbToken && url.includes("themoviedb.org") ? { authorization: "Bearer " + tmdbToken } : {}),
        ...(opts.headers || {}),
      },
    });
    const text = await r.text();
    const blocked = r.status === 403 || r.status === 429 || r.status === 503 || isCfOrBlockHtml(text);
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { ok: r.ok && !blocked && data !== null, status: r.status, blocked, err: !r.ok || data === null, data, rawLen: text.length };
  } catch (e) {
    return { ok: false, status: 0, blocked: false, err: true, data: null, error: String((e && e.message) || e) };
  } finally {
    clearTimeout(t);
  }
};

const fetchText = async (url) => {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
  try {
    const r = await fetch(url, {
      redirect: "follow",
      signal: ac.signal,
      headers: {
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
        "user-agent": BROWSER_UA,
      },
    });
    const text = await r.text();
    const blocked = r.status === 403 || r.status === 429 || r.status === 503 || isCfOrBlockHtml(text);
    return { ok: r.ok && !blocked, status: r.status, text, blocked, err: !r.ok && !blocked };
  } catch {
    return { ok: false, status: 0, text: "", blocked: false, err: true };
  } finally {
    clearTimeout(t);
  }
};

const cache = { ...((prev && prev.cache) || {}) };
const sharedMeta = read("data/film-metadata.json", { films: [] });
// Clean all three inputs before merging. A cached ID can otherwise block a missing-credit lookup.
for (const record of [...Object.values(cache), ...(prev?.films || []), ...(sharedMeta?.films || [])]) {
  for (const key of ["dir", "dop"]) {
    if (Array.isArray(record?.[key])) record[key] = record[key].filter(name => !isUnresolvedCredit(name));
  }
}

// 0. Optional single-film 10-verifier diagnostic mode (exits cleanly without modifying data/home-video.json)
if (diagImdb) {
  const diagFilms = buildFilms({ releases, fest, wl, pins, cache, prev, today });
  applySharedMetadata(diagFilms, sharedMeta, wl);
  applyFestivalPedigree(diagFilms, fest, wl);
  const want = diagImdb.toLowerCase();
  const target = diagFilms.find((f) => String(f.imdb || "").toLowerCase() === want)
    || ((prev && prev.films) || []).find((f) => String(f.imdb || "").toLowerCase() === want)
    || { t: process.env.HV_DIAG_TITLE || "", y: +(process.env.HV_DIAG_YEAR || 0), imdb: diagImdb };
  const osKey = process.env.OPENSUBTITLES_API_KEY || "";
  const subdlKey = process.env.SUBDL_API_KEY || "";
  const wyzieKey = process.env.WYZIE_API_KEY || "";
  const [sites, subtitles] = await Promise.all([
    diagnoseTorrent(target, fetchJSON, { fetchText, fetchJSONRaw }),
    verifySubtitles(target, fetchJSON, { osKey, subdlKey, wyzieKey }),
  ]);
  console.log(JSON.stringify({
    mode: "diag",
    today,
    now: new Date().toISOString(),
    film: {
      t: target.t || "",
      ot: target.ot || "",
      y: target.y || 0,
      imdb: target.imdb || diagImdb,
      pvod: target.pvod || "",
      vod: target.vod || null,
      disc: target.disc || null,
      cats: target.cats || [],
      badges: target.badges || [],
      dop: target.dop || [],
      sig: target.sig || null,
      verAt: target.verAt || "",
      verTs: target.verTs || "",
      verVod: target.verVod,
      verDisc: target.verDisc,
      verRev: target.verRev || 0,
      isInHotWindow: isInHotWindow(target, today),
      isDueVerifyNow: isDueVerify(target, today, false),
    },
    subtitles,
    sites,
  }, null, 2));
  process.exit(0);
}

// 1. Optional TMDB + OMDb enrichment cache (includes recent theatrical releases & tracks ratings + firstRel)
let enrichStats = { enabled: !!(tmdbKey || tmdbToken || omdbKey), used: 0, ok: 0 };
if (enrichStats.enabled) {
  const maxEnrich = +(process.env.HV_TMDB_MAX || 80);
  const thMin = addDays(today, -THEATER_LOOKBACK_DAYS);
  const thMax = addDays(today, PRE_RELEASE_DAYS);
  const recentThr = (releases.thr || []).filter((x) => x && x.date && x.date >= thMin && x.date <= thMax);
  const candidates = new Map();
  for (const x of [...(releases.vod || []), ...(releases.disc || []), ...recentThr]) {
    if (!x.t || !(x.y >= MIN_YEAR)) continue;
    const k = keyOf(x.t, x.y);
    if (!candidates.has(k)) candidates.set(k, { t: x.t, y: x.y, imdb: x.imdb || "" });
  }
  const due = [...candidates.entries()]
    .filter(([k]) => !cache[k] || !cache[k].at || Date.parse(cache[k].at) < Date.parse(today) - 7 * 864e5 || (!cache[k].img && !cache[k].vodDate) || !cache[k].firstRel || !cache[k].dir?.length || !cache[k].dop?.length)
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
const sharedStats = applySharedMetadata(films, sharedMeta, wl);
films = sortFilms(films, today);

// 1b. JustWatch streaming/digital availability check + US New & Upcoming discovery (Movies & Prestige TV Series)
const tvSeries = read("data/tv.json", null)?.series || [];
const scope = releaseScope(releases, tvSeries, today);
const runVerify = process.env.HV_VERIFY === "1" || (!process.env.HV_ROOT && process.env.HV_SKIP_VERIFY !== "1");
const runJustWatch = process.env.HV_JUSTWATCH === "1" || (runVerify && process.env.HV_SKIP_JUSTWATCH !== "1");
let jwStats = { checked: 0, found: 0, promoted: 0, discoveredMovies: 0, discoveredSeries: 0 };
if (runJustWatch) {
  const { lookupJustWatch, applyJustWatch, fetchJustWatchDiscovery } = await import("./lib/justwatch.mjs");

  // Discover curated 2026+ VOD Movies & Prestige TV Series from JustWatch US New & Upcoming
  try {
    const disc = await fetchJustWatchDiscovery(fetchJSON, { today });
    const byImdb = new Map(films.filter((f) => f.imdb).map((f) => [String(f.imdb).toLowerCase(), f]));
    const byKey = new Map(films.map((f) => [f.k, f]));
    for (const item of [...(disc.movies || []), ...(disc.series || [])]) {
      const k = keyOf(item.t, item.y);
      const im = String(item.imdb || "").toLowerCase();
      const existing = (im && byImdb.get(im)) || byKey.get(k) || null;
      if (existing) {
        if (item.jw && item.jw.providers && item.jw.providers.length) applyJustWatch(existing, item.jw, today);
        if (item.media === "tv" && !existing.media) existing.media = "tv";
        if (item.season && !existing.season) existing.season = item.season;
        if (!existing.img && item.img) existing.img = item.img;
        continue;
      }
      const rec = {
        k,
        t: item.t,
        y: item.y,
        ...(item.media ? { media: item.media } : {}),
        ...(item.season ? { season: item.season } : {}),
        dop: [],
        dir: [],
        src: item.src || "justwatch-new",
        vod: item.vod,
        jw: item.jw,
        img: item.img || "",
        imdb: item.imdb || "",
        g: item.g || [],
        sig: item.sig || {},
        cats: item.cats || ["acclaimed"],
        badges: [],
        fest: [],
        qualRev: 7,
        addedAt: today,
      };
      films.push(rec);
      byKey.set(k, rec);
      if (im) byImdb.set(im, rec);
      if (item.media === "tv") jwStats.discoveredSeries++;
      else jwStats.discoveredMovies++;
    }
  } catch {}

  // Also include followed TV Series from data/tv.json (with a 2026+ season) so #releases-tv gets auto-verified torrents & EN/VI subs
  {
    const byImdb = new Map(films.filter((f) => f.imdb).map((f) => [String(f.imdb).toLowerCase(), f]));
    const byKey = new Map(films.map((f) => [f.k, f]));
    for (const s of tvSeries) {
      if (!s || !s.t) continue;
      const latest = (s.seasons || []).filter((x) => x && x.s).slice(-1)[0];
      const y = Number(String((latest && latest.s) || "").slice(0, 4)) || Number(s.y) || 0;
      if (y < 2026) continue;
      const k = keyOf(s.t, y);
      const im = String(s.im || "").toLowerCase();
      const existing = (im && byImdb.get(im)) || byKey.get(k) || null;
      if (existing) {
        if (!existing.media) existing.media = "tv";
        if (latest && latest.n && !existing.season) existing.season = `S${latest.n}`;
        if (!existing.img && s.img) existing.img = s.img;
        continue;
      }
      const rec = {
        k,
        t: s.t,
        y,
        media: "tv",
        ...(latest && latest.n ? { season: `S${latest.n}` } : {}),
        dop: [],
        dir: [],
        src: "tv-series",
        vod: { date: (latest && latest.s) || today, type: "SVOD", on: s.net || "", src: "tv-series" },
        ...(s.links && s.links.length ? { jw: { providers: s.links.map((l) => l.n), links: s.links, checkedAt: today } } : {}),
        img: s.img || "",
        imdb: s.im || "",
        g: s.g || [],
        sig: { ...(s.ir ? { imdbRating: s.ir } : {}), ...(s.iv ? { imdbVotes: s.iv } : {}) },
        cats: ["acclaimed"],
        badges: [],
        fest: [],
        qualRev: 7,
        addedAt: today,
      };
      films.push(rec);
      byKey.set(k, rec);
      if (im) byImdb.set(im, rec);
    }
    // Clean any cached TV Series entries whose target season has not aired yet (Air-Date Gate)
    for (const f of films) {
      if (!f || f.media !== "tv") continue;
      const airDate = String((f.vod && f.vod.date) || f.premiereDate || "").slice(0, 10);
      if (!isTvSeasonAired(airDate, today)) {
        if (f.tor && f.tor.ok) {
          f.tor = { ok: false, best: "", tier: "", seeds: 0, src: [], leak: false, upcoming: true };
          f.verified = false;
        }
      }
    }
  }

  const jwCutoff = Date.parse(today) - 2 * 864e5;
  const dueJw = films
    .filter((f) => {
      const c = cache[f.k];
      const existing = f.jw || (c && c.jw);
      if (existing && !f.jw) applyJustWatch(f, existing, today);
      const hasLinks = existing && Array.isArray(existing.links) && existing.links.some((l) => l && l.u);
      if (existing && existing.providers && existing.providers.length && !hasLinks) return true; // backfill direct URLs
      if (f.media !== "tv" && f.vod && f.vod.src === "justwatch" && !(existing && existing.date)) return true; // a day that was only the day we looked (before 27 Dec 2026)
      const checkedMs = existing && existing.checkedAt ? Date.parse(existing.checkedAt) : 0;
      return !checkedMs || checkedMs < jwCutoff;
    })
    .sort((a, b) => {
      const aNoVod = !(a.pvod || (a.vod && a.vod.date)) ? 0 : 1;
      const bNoVod = !(b.pvod || (b.vod && b.vod.date)) ? 0 : 1;
      return aNoVod - bNoVod;
    })
    .slice(0, +(process.env.HV_JW_MAX || 160));

  let jwFails = 0;
  for (const f of dueJw) {
    if (jwFails >= 5) break;
    jwStats.checked++;
    const jw = await lookupJustWatch(f, fetchJSON, { today });
    if (jw.error) { jwFails++; continue; }
    jwFails = 0;
    if (jw.providers.length) jwStats.found++;
    // JustWatch's own date is asked again every time: a film it no longer offers, or only on pre-order, has none
    if (f.media !== "tv" && f.vod && f.vod.src === "justwatch") delete f.vod;
    const promoted = applyJustWatch(f, jw, today);
    if (promoted) jwStats.promoted++;
    if (cache[f.k]) cache[f.k].jw = f.jw;
    await new Promise((r) => setTimeout(r, 100));
  }
  console.log(`JustWatch: ${jwStats.checked} checked, ${jwStats.found} streaming, ${jwStats.promoted} promoted to VOD, +${jwStats.discoveredMovies} movies / +${jwStats.discoveredSeries} TV series from New/Upcoming`);
}

// 2. Automated clean-torrent verification across JSON APIs + web trackers + EN/VI subtitles
// Bleach: Thousand-Year Blood War is not the SRS Cinema disc Blood.
const wrongDisc = f => f.k === "blood|2026" && f.disc?.studio === "SRS Cinema" &&
  (f.imdb === "tt43383343" || cache[f.k]?.imdb === "tt43383343");
films = films.filter(f => {
  if (!wrongDisc(f)) return true;
  delete cache[f.k];
  return false;
});
const forceVerify = process.env.HV_FORCE_VERIFY === "1";
const siteState = createSiteState();
let verifyStats = { enabled: runVerify, checked: 0, withImdb: 0, withImg: 0, wdPosters: 0, pruned: 0, torOk: 0, leak: 0, subEn: 0, subVi: 0, subOk: 0, verified: 0, bySrc: {}, sites: {} };
if (runVerify) {
  const maxVerify = +(process.env.HV_VERIFY_MAX || 300);
  const osKey = process.env.OPENSUBTITLES_API_KEY || "";
  const subdlKey = process.env.SUBDL_API_KEY || "";
  const wyzieKey = process.env.WYZIE_API_KEY || "";
  const candidates = films.filter(scope.includes);
  let feed = process.env.HV_ROOT ? null : await fetchJSON("https://www.reddit.com/r/SceneReleases/new.json?limit=100&raw_json=1");
  let source = "json";
  if (!process.env.HV_ROOT && !Array.isArray(feed?.data?.children)) {
    const rss = await fetchText("https://www.reddit.com/r/SceneReleases/new/.rss?limit=100");
    source = "atom";
    feed = rss.ok ? sceneAtom(rss.text) : null;
    if (!feed) console.log("SceneReleases Atom unavailable", rss.status);
  }
  if (!process.env.HV_ROOT && !feed) {
    const page = await fetchText("https://www.reddit.com/r/SceneReleases/new/");
    source = "listing";
    feed = page.ok ? sceneListing(page.text) : null;
    if (!feed) console.log("SceneReleases listing unavailable", page.status);
  }
  const signals = sceneSignals(feed, candidates);
  verifyStats.sceneReleases = { source, ok: Array.isArray(feed?.data?.children), matched: signals.size };
  console.log("SceneReleases", verifyStats.sceneReleases);
  const priority = f => signals.has(f) ? -1 : verifyPriority(f, today);
  const dueVerify = candidates
    .filter((f) => signals.has(f) || isDueVerify(f, today, forceVerify))
    .sort((a, b) => priority(a) - priority(b))
    .slice(0, maxVerify);

  let idx = 0;
  const workers = Array.from({ length: Math.min(3, dueVerify.length) }, async () => {
    while (idx < dueVerify.length) {
      const f = dueVerify[idx++];
      verifyStats.checked++;
      try { await verifyFilm(f, fetchJSON, { today, osKey, subdlKey, wyzieKey, fetchText, siteState }); } catch {}
      await new Promise((r) => setTimeout(r, 350));
    }
  });
  await Promise.all(workers);

  for (const [name, s] of Object.entries(siteState)) {
    verifyStats.sites[name] = { ok: s.ok, hits: s.hits, blocked: s.blocked, err: s.err, ...(s.tripped ? { tripped: true } : {}) };
  }

  // Re-apply shared metadata now that Step 2 may have resolved new IMDb IDs
  applySharedMetadata(films, sharedMeta, wl);

  // 3. Fill missing posters, credits (dir/dop), ratings (OMDb + TMDB), and earliest digital/commercial release dates
  if (tmdbKey || tmdbToken || omdbKey) {
    const needsRating = (f) => {
      const c = cache[f.k] || {};
      const s = f.sig || {};
      return !s.imdbRating && !s.rt && !s.mc && !(c.voteAvg && c.voteCount >= 50);
    };
    const enrichedToday = (f) => {
      const c = cache[f.k];
      if (!c || c.at !== today) return false;
      if (f.imdb && !c.imdb) return false; // re-enrich once IMDb ID was newly resolved in step 2
      if (f.imdb && !c.tmdbId && !f.ot && (tmdbKey || tmdbToken)) return false; // fetch TMDB original_title for foreign-language titles
      return true;
    };
    const needEnrich = films
      .filter((f) => {
        if (enrichedToday(f)) return false;
        return !f.img || !f.firstRel || !(f.dir || []).length || !(f.dop || []).length || !f.ot || needsRating(f) || isFilmLeak(f, today) || (f.tor && f.tor.ok && !f.pvod && (!f.vod || f.vod.date > today));
      })
      .slice(0, 80);

    for (const f of needEnrich) {
      try {
        const res = await enrichFilm(f, cache[f.k] || null, fetchJSON, { tmdbKey, tmdbToken, omdbKey, today });
        cache[f.k] = res.entry;
        applyEnrichEntry(f, res.entry, wl, today);
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
  }
}

// Fill credits and posters from public Wikidata/Wikipedia even when optional TMDB/OMDb keys are not configured.
const metadataLookup = { ...sharedStats, wikidataDirectors: 0, wikidataDoPs: 0, wikidataPosters: 0 };
if (!process.env.HV_ROOT && process.env.HV_SKIP_METADATA_LOOKUP !== "1") {
  try {
    const credits = await fillWikidataCredits(films, fetchJSON, wl);
    metadataLookup.wikidataDirectors = credits.directors;
    metadataLookup.wikidataDoPs = credits.cinematographers;
  } catch {}
  try {
    metadataLookup.wikidataPosters = await fillWikidataPosters(films, fetchJSON);
    verifyStats.wdPosters = metadataLookup.wikidataPosters;
  } catch {}
}

// Final tag synchronization pass across every film (Box Office, Acclaimed, Arthouse, Awards, Festival, Watchlist DoP, Pinned)
applySharedMetadata(films, sharedMeta, wl);
applyFestivalPedigree(films, fest, wl);
const wiFinal = watchIndex(wl);
const beforePrune = films.length;
films = films.filter((f) => {
  if (wrongDisc(f)) {
    delete cache[f.k];
    return false;
  }
  syncWatchlistDops(f, wiFinal);
  return recheckFilmQualification(f, cache[f.k] || {});
});
verifyStats.pruned = beforePrune - films.length;

// Keep verified credits in the enrichment cache so a later run does not depend on a second lookup.
verifyStats.withImg = films.filter((f) => Boolean(f.img)).length;
verifyStats.withImdb = films.filter((f) => Boolean(f.imdb)).length;
for (const f of films) {
  const cached = cache[f.k] || {};
  const oldId = cached.identity;
  const sameIdentity = !!oldId && String(oldId.title || "").trim().toLowerCase() === String(f.t || "").trim().toLowerCase() &&
    Number(oldId.year || 0) === Number(f.y || 0) && (!f.imdb || oldId.imdb === f.imdb);
  if (!sameIdentity) {
    // Legacy cache metadata has no verifiable identity and may belong to a same-title remake.
    for (const key of ["img","imdb","dir","dop","ot","bud","gro","rt","mc","imdbRating","imdbVotes","voteAvg","voteCount","companies","firstRel","discDate","vodDate","tmdbId","boxOffice"]) delete cached[key];
  }
  if (f.dir?.length) {
    f.dir = releaseDirectors(f.dir);
    cached.dir = f.dir.slice();
  }
  if ((f.dop || []).length) cached.dop = f.dop.map((d) => typeof d === "string" ? d : d.n).filter(Boolean);
  if (f.img) cached.img = f.img;
  cached.identity = { title: f.t, year: Number(f.y) || 0, imdb: f.imdb || (sameIdentity ? oldId.imdb : "") || "", tmdbId: sameIdentity ? (oldId.tmdbId || cached.tmdbId || null) : (cached.tmdbId || null) };
  if (Object.keys(cached).length) cache[f.k] = cached;
}

// Files reported as malware, or tied to the film by one common word only, are never listed before the home release
const hidden = new Set();
{
  const { unsafeFile, NO_FILE } = await import("./lib/unsafe-files.mjs"), reported = read("config/unsafe-files.json", { films: [] }).films;
  for (const f of films) { const why = unsafeFile(f, reported, today); if (!why) continue; f.tor = { ...NO_FILE }; f.verified = false; hidden.add(f.imdb || f.t + "|" + f.y); console.log(`hidden: ${f.t} (${f.y}): ${why}`); }
}
// Recompute verified status, svodExcl, and strict Leak status for every film (including kept entries)
for (const f of films) {
  if (runVerify) {
    f.verified = Boolean(f.tor && f.tor.ok);
  } else if (typeof f.verified !== "boolean") {
    f.verified = false;
  }
  f.svodExcl = computeSvodExcl(f, cache[f.k] || {});
  if (f.tor) {
    delete f.tor.preVod;
    f.tor.leak = isFilmLeak(f, today);
  }
  if (f.tor && f.tor.ok) {
    verifyStats.torOk++;
    if (f.tor.leak) verifyStats.leak++;
    for (const s of f.tor.src || []) verifyStats.bySrc[s] = (verifyStats.bySrc[s] || 0) + 1;
  }
  if (f.sub && (f.sub.en || f.sub.vi)) {
    verifyStats.subOk++;
    if (f.sub.en) verifyStats.subEn++;
    if (f.sub.vi) verifyStats.subVi++;
    for (const s of f.sub.src || []) verifyStats.bySrc[s] = (verifyStats.bySrc[s] || 0) + 1;
  }
}
verifyStats.verified = films.filter((f) => f.verified === true).length;

const meta = metaOf(films, today);
const sameQualRev = Boolean(prev && prev.qualRev === QUALIFY_REV);
if (prev && Array.isArray(prev.films) && prev.films.length >= 10 && (films.length === 0 || (sameQualRev && films.length < prev.films.length / 2))) {
  console.error(`home video: ${films.length} films against ${prev.films.length} before: previous file kept`);
  process.exit(1);
}

const nowIso = new Date().toISOString();
const newFilmAlerts = diffAlerts(prev, films.filter(scope.includes), today, nowIso);

// TV Series new-episode alerts: only Anticipated / Acclaimed / Awards / Watchlist DoP series within [-1d, +1d] of episode air date, 1080p+ clean
const tvChecks = [];
if (!process.env.HV_ROOT && !diagImdb) {
  for (const s of tvSeries) {
    if (!s || !s.im || !isTvAlertQualified(s)) continue;
    const epCandidates = [];
    if (s.next && s.next.s && s.next.e && s.next.d) {
      epCandidates.push({ season: Number(s.next.s), episode: Number(s.next.e), airDate: String(s.next.d).slice(0, 10) });
    }
    for (const se of (s.seasons || [])) {
      if (se && se.n && se.s && !epCandidates.some((c) => c.season === Number(se.n) && c.episode === 1)) {
        epCandidates.push({ season: Number(se.n), episode: 1, airDate: String(se.s).slice(0, 10) });
      }
    }
    for (const ep of epCandidates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ep.airDate)) continue;
      if (!scope.season(s, ep.season) || !isTvSeasonAired(ep.airDate, today)) continue;
      if (Math.abs(dayDiff(today, ep.airDate)) > 1) continue;
      const hits = await fetchEztvTorrents(s.im, fetchJSON, { showTitle: s.t, season: ep.season }).catch(() => []);
      const epHit = hits.find((h) => h.episode === ep.episode && is1080pPlus(h.quality))
        || null;
      if (epHit) {
        // A movie or series-wide subtitle result cannot confirm this specific episode.
        const subs = await fetchJSON(`https://opensubtitles-v3.strem.io/subtitles/series/${s.im}:${ep.season}:${ep.episode}.json`);
        const langs = new Set(Array.isArray(subs?.subtitles) ? subs.subtitles.map(row => String(row?.lang || "").toLowerCase()) : []);
        tvChecks.push({
          show: s,
          season: ep.season,
          episode: ep.episode,
          airDate: ep.airDate,
          ok: true,
          best: epHit.quality,
          sub: { en: langs.has("eng") || langs.has("en"), vi: langs.has("vie") || langs.has("vi") },
        });
      }
    }
  }
}
const newTvAlerts = diffTvAlerts((prev && prev.alerts) || [], tvChecks, today, nowIso);
const newAlerts = [...newFilmAlerts, ...newTvAlerts];
const allowed = a => a && !hidden.has(a.imdb || a.t + "|" + a.y) && scope.accepts(a, films);
const alerts = uniqueDrops((prev?.alerts || []).filter(allowed), newAlerts.filter(allowed), nowIso);
const isDryRun = String(process.env.HV_DRY_RUN || "").toLowerCase() === "true" || process.env.HV_DRY_RUN === "1";
const tgToken = process.env.TG_BOT_TOKEN || "";
const tgChatId = process.env.TG_CHAT_ID || "";
let tgInfo = "skipped";
if (!process.env.HV_ROOT && !diagImdb && !isDryRun && tgToken && tgChatId) {
  const tgRes = await sendTelegramAlerts(alerts.filter(a => newAlerts.includes(a)), fetch, { token: tgToken, chatId: tgChatId });
  if (tgRes.ok) {
    tgInfo = `sent=${tgRes.count}`;
  } else if (!tgRes.skipped) {
    tgInfo = `err=${tgRes.error || tgRes.status}`;
    console.warn(`Telegram notification warning: ${tgRes.error || ("HTTP " + tgRes.status)}`);
  }
}

const out = {
  v: 1,
  qualRev: QUALIFY_REV,
  updatedAt: nowIso,
  today,
  src: { releases: releases.updatedAt || null, festivals: fest.updatedAt || null, enrich: enrichStats, metadata: metadataLookup, verify: verifyStats },
  cache,
  meta,
  alerts,
  films,
};
fs.mkdirSync(P("data"), { recursive: true });
fs.writeFileSync(P("data/home-video.json"), JSON.stringify(out));
console.log(`Torrent: ${meta.total} films (${verifyStats.verified} auto-verified clean releases; pruned=${verifyStats.pruned}, imdb=${verifyStats.withImdb}, img=${verifyStats.withImg} (+${verifyStats.wdPosters} wd), leak=${verifyStats.leak}, subEn=${verifyStats.subEn}, subVi=${verifyStats.subVi}, alerts=+${newAlerts.length}/${alerts.length} tg=${tgInfo}, bySrc=${JSON.stringify(verifyStats.bySrc)}, sites=${JSON.stringify(verifyStats.sites)}; ${meta.available} available; ${meta.upcoming} upcoming) · checked ${verifyStats.checked}`);
