#!/usr/bin/env node
// Deterministic Screenplays & Teleplays Pipeline (0 Gemini API calls) → data/screenplays.json.
// - Extracts verified script entries from config/screenplay-sources.json (seasonal FYC roundups,
//   long-term film archives, TV series/teleplay archives, and Gazette's own news feed).
// - NEVER guesses or fabricates .pdf URLs. Marks The Script Lab as login-required/page only.
// - Cached HEAD status check marks live / expired / login-required / unknown so expired studio
//   FYC PDFs automatically fall back to live archive links (ScriptSlug / 8FLiX / IMSDb / source page).
// - Cross-matches against Gazette datasets (film-metadata, festivals, releases, tv, watchlist) & TMDB.
// - Strict 5-criterion qualification gate: screenplay-award, festival, awards, watchlist-dop, box-office.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = process.env.SCREENPLAYS_ROOT ? path.resolve(process.env.SCREENPLAYS_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.SCREENPLAYS_DATA_DIR ? path.resolve(process.env.SCREENPLAYS_DATA_DIR) : path.join(ROOT, "data");
const UA = "Mozilla/5.0 (compatible; DoPGazetteScreenplays/1.0; +https://ngnmphuc.github.io/dop-gazette/)";

const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

export function normKey(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cleanText(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&mdash;|&ndash;/gi, "—")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

function hostOf(u) {
  try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}

export function inferLinkType(url, source = {}) {
  const h = hostOf(url);
  if (h.includes("thescriptlab.com") || source.accessType === "login-required") return "page";
  if (source.linkType === "page") return "page";
  const p = String(url || "").split("?")[0].toLowerCase();
  if (p.endsWith(".pdf")) return "pdf";
  if (h.includes("imsdb.com") && p.includes("/scripts/") && p.endsWith(".html")) return "html";
  if (h.includes("dailyscript.com") && /\.(?:html?|txt)$/.test(p)) return "html";
  return "page";
}

export function inferAccessType(url, source = {}) {
  const h = hostOf(url);
  if (h.includes("thescriptlab.com") || source.accessType === "login-required") return "login-required";
  return "public";
}

export function parseEpisodeAndMedia(rawTitle, url = "", defaultMedia = "film") {
  const text = `${rawTitle || ""} ${url || ""}`;
  let mediaType = defaultMedia;
  let episodeLabel = null;
  let scriptType = null;

  if (/\bseries\s+bible\b|\bshow\s+bible\b|\bbible\b/i.test(text) && /bible/i.test(rawTitle || url)) {
    mediaType = "series";
    episodeLabel = "Series Bible";
    scriptType = "Series Bible";
  } else {
    const epM = /\b(S\d{1,2}E\d{1,2})\b/i.exec(text) || /\b(\d)x(\d{2})\b/i.exec(text);
    const hasPilot = /\bpilot\b/i.test(text);
    if (epM) {
      mediaType = "series";
      const code = epM[2] ? `S${String(epM[1]).padStart(2, "0")}E${epM[2]}` : epM[1].toUpperCase();
      episodeLabel = hasPilot ? `${code} · Pilot` : code;
      scriptType = hasPilot ? "Pilot" : "Episode";
    } else if (hasPilot || /\/tv-show|\/television\/|\/medium\/series|tvwriting|bbc\.co\.uk\/writers\/scripts\/tv/i.test(url)) {
      mediaType = "series";
      episodeLabel = hasPilot ? "Pilot" : "Episode";
      scriptType = hasPilot ? "Pilot" : "Episode";
    }
  }
  return { mediaType, episodeLabel, scriptType };
}

function cleanScriptTitle(raw) {
  let t = cleanText(raw);
  t = t
    .replace(/^[“"']+|[”"']+$/g, "")
    .replace(/\b(?:read|download)\s+(?:the\s+)?(?:full\s+)?(?:screenplay|teleplay|script|pdf)\b.*$/i, "")
    .replace(/\s*[-–—|:]\s*(?:read|download|fyc|pdf|script|screenplay|teleplay|pilot|series bible).*$/i, "")
    .replace(/\s*\((?:pdf|fyc|script|screenplay|pilot|series bible|shooting script)\)\s*$/i, "")
    .replace(/\s+(?:fyc\s+)?(?:screenplay|teleplay|script|series bible|pilot)\s*$/i, "")
    .replace(/\s+fyc\s*$/i, "")
    .replace(/\s*\((?:19|20)\d{2}\)\s*$/i, "")
    .trim();
  return t;
}

function extractYearFrom(text, fallback = null) {
  const m = /\b(19[3-9]\d|20[0-2]\d)\b/.exec(String(text || ""));
  return m ? Number(m[1]) : fallback;
}

function extractDraftInfo(text) {
  const s = String(text || "");
  if (/\bfyc\b|for your consideration/i.test(s)) return "FYC";
  if (/\bshooting script\b/i.test(s)) return "Shooting Script";
  if (/\bseries bible\b|\bshow bible\b/i.test(s)) return "Series Bible";
  if (/\bpilot\b/i.test(s)) return "Pilot Script";
  if (/\bfinal draft\b/i.test(s)) return "Final Draft";
  return null;
}

function extractWritersNear(text) {
  const m = /\b(?:written\s+by|screenplay\s+by|teleplay\s+by|by)\s+([A-Z][\p{L}'’.\-]+(?:\s+[A-Z][\p{L}'’.\-]+){1,3}(?:\s*(?:,|&|and)\s*[A-Z][\p{L}'’.\-]+(?:\s+[A-Z][\p{L}'’.\-]+){1,3})*)/u.exec(String(text || ""));
  if (!m) return [];
  return m[1].split(/\s*(?:,|&|\band\b)\s*/i).map((w) => w.trim()).filter((w) => w.length >= 4 && w.length <= 50).slice(0, 4);
}

const SKIP_ANCHOR_RE = /^(?:home|about|contact|privacy|terms|login|sign in|register|subscribe|menu|search|next|previous|back|read more|click here|download|pdf|here|scripts?|movies?|tv|film|series|all scripts|top|share|facebook|twitter|instagram|youtube)$/i;

/**
 * Step A — Deterministic extraction from FYC roundup pages & script archives (0 Gemini calls).
 * Strictly extracts ONLY links explicitly present in the HTML; NEVER fabricates .pdf URLs.
 */
export function extractScriptLinksFromHtml(html, source, pageUrl) {
  const raw = String(html || "");
  if (!raw) return [];
  const entries = [];
  const seen = new Set();
  const defaultMedia = (source.mediaTypes || []).length === 1 && source.mediaTypes[0] === "series" ? "series" : "film";
  const pageYear = extractYearFrom(pageUrl, null);
  const accessType = inferAccessType(pageUrl, source);

  for (const m of raw.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let abs = "";
    try { abs = new URL(m[1], pageUrl).href; } catch { continue; }
    if (!/^https?:\/\//i.test(abs)) continue;
    const anchorText = cleanText(m[2]);
    if (!anchorText || anchorText.length < 2 || anchorText.length > 140) continue;
    if (SKIP_ANCHOR_RE.test(anchorText)) continue;

    const urlLower = abs.toLowerCase();
    const isPdf = urlLower.split("?")[0].endsWith(".pdf");
    const isKnownScriptHost = /(?:scriptslug\.com\/script\/|8flix\.com\/(?:assets\/teleplays|assets\/screenplays|scripts\/)|imsdb\.com\/scripts\/|thescriptlab\.com\/screenplay|dailyscript\.com\/scripts\/|bbc\.co\.uk\/writers\/scripts\/|drive\.google\.com\/file\/|fyc|screenplay|teleplay|script)/i.test(abs);

    // On roundup pages, require either a direct PDF or a known script host/path
    if (source.parser === "roundup-links" && !isPdf && !isKnownScriptHost) continue;
    if (source.parser === "imsdb" && !/imsdb\.com\/scripts\/[^/]+\.html$/i.test(abs)) continue;
    if (source.parser === "scriptslug" && !/scriptslug\.com\/script\/[^/]+/i.test(abs)) continue;
    if (source.parser === "scriptlab" && !/thescriptlab\.com\/screenplay/i.test(abs)) continue;
    if (source.parser === "bbc-writers" && !/bbc\.co\.uk\/writers\/scripts\//i.test(abs)) continue;

    const title = cleanScriptTitle(anchorText);
    if (!title || title.length < 2 || SKIP_ANCHOR_RE.test(title)) continue;

    // Context window around the anchor for writers / draft / year
    const ctxStart = Math.max(0, m.index - 120);
    const ctxEnd = Math.min(raw.length, m.index + m[0].length + 180);
    const ctx = cleanText(raw.slice(ctxStart, ctxEnd));

    const { mediaType, episodeLabel, scriptType } = parseEpisodeAndMedia(anchorText, abs, defaultMedia);
    const year = extractYearFrom(anchorText, extractYearFrom(abs, pageYear));
    const linkType = inferLinkType(abs, source);
    const entryAccess = inferAccessType(abs, source);
    const key = `${mediaType}|${normKey(title)}|${episodeLabel || ""}|${abs}`;
    if (seen.has(key)) continue;
    seen.add(key);

    entries.push({
      title,
      mediaType,
      year: year || null,
      episodeLabel,
      scriptType,
      draftInfo: extractDraftInfo(ctx) || (source.role === "seasonal-fyc" ? "FYC" : null),
      primaryUrl: abs,
      linkType,
      accessType: entryAccess || accessType,
      status: entryAccess === "login-required" ? "login-required" : "unknown",
      sourceName: source.name,
      sourceUrl: pageUrl,
      linkPriority: source.linkPriority || 5,
      writersFromSource: extractWritersNear(ctx),
    });
  }
  return entries;
}

/**
 * Discovers screenplay announcements from Gazette's own gathered news feeds (0 external requests).
 */
export function discoverFromGazetteFeed(feedItems = [], source = { name: "Gazette News Discovery", linkPriority: 2 }) {
  const matchRe = new RegExp(source.matchPattern || "(?:screenplay|teleplay|script).*(?:read|download|fyc|pdf)|(?:read|download|fyc|pdf).*(?:screenplay|teleplay|script)", "i");
  const out = [];
  for (const x of feedItems || []) {
    if (!x || !x.u) continue;
    const titleRaw = x.te || x.t || "";
    const text = `${titleRaw} ${x.xe || x.x || ""}`;
    if (!matchRe.test(text)) continue;
    const qm = /[‘'“"]([^‘’'“”"]{2,70})[’'”"]/.exec(titleRaw);
    const title = cleanScriptTitle(qm ? qm[1] : titleRaw);
    if (!title || title.length < 2) continue;
    const { mediaType, episodeLabel, scriptType } = parseEpisodeAndMedia(titleRaw, x.u, "film");
    out.push({
      title,
      mediaType,
      year: extractYearFrom(titleRaw, extractYearFrom(x.p || x.at || "", null)),
      episodeLabel,
      scriptType,
      draftInfo: extractDraftInfo(text) || "FYC",
      primaryUrl: x.u,
      linkType: inferLinkType(x.u, source),
      accessType: inferAccessType(x.u, source),
      status: inferAccessType(x.u, source) === "login-required" ? "login-required" : "live",
      sourceName: x.s || source.name,
      sourceUrl: x.u,
      linkPriority: source.linkPriority || 2,
      writersFromSource: extractWritersNear(text),
    });
  }
  return out;
}

/**
 * Lightweight cached HEAD/status check: marks live | expired | login-required | unknown.
 */
export async function checkLinkStatus(url, { fetchImpl = fetch, cache = {}, now = Date.now(), accessType = "public", timeoutMs = 8000 } = {}) {
  if (!url) return "unknown";
  if (accessType === "login-required" || hostOf(url).includes("thescriptlab.com")) {
    return "login-required";
  }
  const hit = cache[url];
  if (hit && hit.at && now - hit.at < 7 * 86400000 && hit.status) {
    return hit.status;
  }
  let status = "unknown";
  try {
    let r = await fetchImpl(url, {
      method: "HEAD",
      headers: { "User-Agent": UA },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (r && r.status === 405) {
      r = await fetchImpl(url, {
        method: "GET",
        headers: { "User-Agent": UA, Range: "bytes=0-64" },
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
    }
    if (!r) status = "unknown";
    else if (r.status >= 200 && r.status < 400) status = "live";
    else if (r.status === 404 || r.status === 410) status = "expired";
    else if (r.status === 401 || r.status === 403) status = "unknown";
  } catch {
    status = "unknown";
  }
  cache[url] = { status, at: now };
  return status;
}

const SCREENPLAY_CAT_RE = /\b(screenplay|writing|teleplay|script|scenario)\b/i;
const MAJOR_FEST_RE = /\b(cannes|venice|berlin|sundance|locarno|toronto|tiff|rotterdam|san sebastian|telluride|nyff|camerimage|series mania|canneseries)\b/i;
const MAJOR_AWARD_RE = /\b(oscars?|academy awards?|bafta|asc|bsc|emmy|emmys|wga|spirit|gotham|efa|cesar|bifa|golden globe|critics choice|golden horse|asian film)\b/i;

/**
 * Builds cross-match lookup indexes from Gazette's existing datasets (0 network calls).
 */
export function buildGazetteLookup({ filmMeta = null, festivals = null, nominations = null, releases = null, tv = null, watchlist = null } = {}) {
  const wlByNorm = new Map();
  for (const w of watchlist?.names || []) {
    const name = typeof w === "string" ? w : w?.name;
    if (name) wlByNorm.set(normKey(name), name);
  }

  const filmsByKey = new Map();
  const addFilm = (key, patch) => {
    if (!key) return;
    const cur = filmsByKey.get(key) || { tags: new Set(), screenplayAwards: [], festivals: [], awards: [] };
    if (patch.tmdbId && !cur.tmdbId) cur.tmdbId = patch.tmdbId;
    if (patch.imdbId && !cur.imdbId) cur.imdbId = patch.imdbId;
    if (patch.posterPath && !cur.posterPath) cur.posterPath = patch.posterPath;
    if (patch.year && !cur.year) cur.year = patch.year;
    if (patch.director && !cur.director) cur.director = patch.director;
    if (patch.dop && !cur.dop) cur.dop = patch.dop;
    if (patch.writers?.length && !cur.writers?.length) cur.writers = patch.writers;
    for (const t of patch.tags || []) cur.tags.add(t);
    for (const sa of patch.screenplayAwards || []) cur.screenplayAwards.push(sa);
    filmsByKey.set(key, cur);
  };

  // 1. film-metadata.json
  const fmList = Array.isArray(filmMeta?.films) ? filmMeta.films : Object.values(filmMeta?.byId || filmMeta || {});
  for (const f of fmList) {
    if (!f || typeof f !== "object" || !(f.t || f.title)) continue;
    const k = normKey(f.t || f.title);
    const dop = Array.isArray(f.dop) ? f.dop[0] : (f.dop || "");
    const dir = Array.isArray(f.dir) ? f.dir.join(", ") : (f.dir || "");
    const tags = [];
    if (dop && wlByNorm.has(normKey(dop))) tags.push("watchlist-dop");
    if (f.gro && /\$[5-9]\d|\$\d{3,}m/i.test(String(f.gro))) tags.push("box-office");
    if (Number(f.ir || 0) >= 7.6 && Number(f.iv || 0) >= 50000) tags.push("box-office");
    addFilm(k, {
      tmdbId: f.tmdbId || null,
      imdbId: f.im || f.imdb || null,
      posterPath: f.img || null,
      year: Number(f.y || f.year || f.releaseYear || 0) || null,
      director: dir || null,
      dop: (dop && wlByNorm.get(normKey(dop))) || dop || null,
      tags,
    });
  }

  // 2. festivals.json & config/festival-nominations.json
  const allEvents = [
    ...(Array.isArray(festivals?.events) ? festivals.events : []),
    ...(Array.isArray(festivals?.upcoming) ? festivals.upcoming : []),
  ];
  for (const ev of allEvents) {
    const isAward = ev.tier === "awards" || MAJOR_AWARD_RE.test(`${ev.id} ${ev.name}`);
    const isFest = !isAward || MAJOR_FEST_RE.test(`${ev.id} ${ev.name}`);
    for (const f of ev.films || []) {
      const k = normKey(f.t || f.title);
      if (!k) continue;
      addFilm(k, {
        posterPath: f.img || null,
        director: Array.isArray(f.dir) ? f.dir.join(", ") : null,
        dop: Array.isArray(f.dop) ? f.dop[0] : null,
        tags: [isFest ? "festival" : "awards"],
      });
    }
    for (const c of ev.cats || []) {
      const isSpCat = SCREENPLAY_CAT_RE.test(c.a || c.name || "");
      for (const n of c.n || c.nominees || []) {
        const k = normKey(n.t || n.film);
        if (!k) continue;
        const tags = [isAward ? "awards" : "festival"];
        const screenplayAwards = [];
        if (isSpCat) {
          tags.push("screenplay-award");
          screenplayAwards.push({
            award: ev.name || ev.short || ev.id,
            category: c.a || c.name,
            year: Number(ev.year) || null,
            won: Boolean(n.w || n.winner),
          });
        }
        addFilm(k, { tags, screenplayAwards });
      }
    }
  }
  for (const ann of nominations?.announcements || []) {
    for (const c of ann.categories || []) {
      const isSpCat = SCREENPLAY_CAT_RE.test(c.name || "");
      for (const n of c.nominees || []) {
        const k = normKey(n.film);
        if (!k) continue;
        const tags = ["awards"];
        const screenplayAwards = [];
        if (isSpCat) {
          tags.push("screenplay-award");
          screenplayAwards.push({ award: ann.edition || ann.id, category: c.name, year: Number(ann.year) || null, won: Boolean(n.winner) });
        }
        if (n.cinematographer && wlByNorm.has(normKey(n.cinematographer))) tags.push("watchlist-dop");
        addFilm(k, { dop: n.cinematographer || null, imdbId: n.imdb || null, tags, screenplayAwards });
      }
    }
  }

  // 3. releases.json (box office / awards / festival / watchlist-dop)
  for (const bucket of [releases?.theaters, releases?.vod, releases?.disc]) {
    for (const f of bucket || []) {
      const k = normKey(f.t || f.title);
      if (!k) continue;
      const tags = [];
      const cats = Array.isArray(f.cats) ? f.cats : [];
      if (cats.includes("boxoffice") || cats.includes("box-office")) tags.push("box-office");
      if (cats.includes("festival")) tags.push("festival");
      if (cats.includes("awards")) tags.push("awards");
      if (cats.includes("watchlist") || cats.includes("dop")) tags.push("watchlist-dop");
      addFilm(k, {
        imdbId: f.im || f.imdb || null,
        posterPath: f.img || null,
        year: Number(f.y || 0) || null,
        director: Array.isArray(f.dir) ? f.dir.join(", ") : null,
        dop: Array.isArray(f.dop) ? f.dop[0] : null,
        tags,
      });
    }
  }

  // 4. tv.json (series)
  const seriesByKey = new Map();
  for (const s of tv?.series || []) {
    const k = normKey(s.t || s.title);
    if (!k) continue;
    const tags = [];
    const gates = Array.isArray(s.gates) ? s.gates : [];
    if (gates.includes("awards")) tags.push("awards");
    if (gates.includes("festivals")) tags.push("festival");
    if (gates.includes("watchlist_dop")) tags.push("watchlist-dop");
    if (gates.includes("most_watched") || gates.includes("acclaimed") || Number(s.ir || 0) >= 8.0) tags.push("box-office");
    const dop = Array.isArray(s.dop) ? s.dop[0] : null;
    if (dop && wlByNorm.has(normKey(dop)) && !tags.includes("watchlist-dop")) tags.push("watchlist-dop");
    seriesByKey.set(k, {
      tmdbId: s.tmdbId || null,
      imdbId: s.im || null,
      posterPath: s.img || null,
      year: Number(s.y || 0) || null,
      director: Array.isArray(s.by) && s.by.length ? s.by.join(", ") : (Array.isArray(s.dir) ? s.dir.join(", ") : null),
      dop: (dop && wlByNorm.get(normKey(dop))) || dop || null,
      tags: new Set(tags),
      screenplayAwards: [],
    });
  }

  return { wlByNorm, filmsByKey, seriesByKey };
}

/**
 * Step B — Cross-match against Gazette datasets + optional TMDB API & enforce 5-criterion qualification gate.
 */
export async function qualifyAndEnrichEntry(entry, lookup, { tmdbToken = process.env.TMDB_API_KEY || "", fetchImpl = fetch } = {}) {
  const k = normKey(entry.title);
  if (!k) return null;
  const mediaType = entry.mediaType === "series" ? "series" : "film";
  const local = mediaType === "series" ? lookup.seriesByKey.get(k) : lookup.filmsByKey.get(k);

  const tags = new Set(Array.isArray(entry.tags) ? entry.tags : []);
  const screenplayAwards = [...(Array.isArray(entry.screenplayAwards) ? entry.screenplayAwards : [])];

  let tmdbId = entry.tmdbId || local?.tmdbId || null;
  let imdbId = entry.imdbId || local?.imdbId || null;
  let posterPath = entry.posterPath || local?.posterPath || null;
  let year = entry.year || local?.year || null;
  let director = entry.director || local?.director || null;
  let dop = entry.dop || local?.dop || null;
  let writers = [...new Set([...(entry.writers || []), ...(entry.writersFromSource || []), ...(local?.writers || [])].filter(Boolean))];

  if (local) {
    for (const t of local.tags || []) tags.add(t);
    for (const sa of local.screenplayAwards || []) {
      if (!screenplayAwards.some((x) => x.award === sa.award && x.category === sa.category && x.year === sa.year)) {
        screenplayAwards.push(sa);
      }
    }
  }

  // Optional TMDB enrichment (/search/movie for films, /search/tv for series)
  if (tmdbToken && (!posterPath || !writers.length || !dop || !imdbId)) {
    try {
      const headers = tmdbToken.length > 40 ? { Authorization: `Bearer ${tmdbToken}`, Accept: "application/json" } : { Accept: "application/json" };
      const tmdbUrl = (p) => tmdbToken.length > 40
        ? `https://api.themoviedb.org/3${p}`
        : `https://api.themoviedb.org/3${p}${p.includes("?") ? "&" : "?"}api_key=${encodeURIComponent(tmdbToken)}`;
      const kind = mediaType === "series" ? "tv" : "movie";
      const yrParam = year ? (mediaType === "series" ? `&first_air_date_year=${year}` : `&year=${year}`) : "";
      const sr = await fetchImpl(tmdbUrl(`/search/${kind}?query=${encodeURIComponent(entry.title)}${yrParam}`), {
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (sr && sr.ok) {
        const sd = await sr.json();
        const hit = (sd?.results || []).find((m) => {
          const mt = normKey(m.title || m.name || "");
          const mo = normKey(m.original_title || m.original_name || "");
          return mt === k || mo === k;
        }) || (sd?.results || [])[0];
        if (hit?.id) {
          if (!tmdbId) tmdbId = hit.id;
          if (!posterPath && hit.poster_path) posterPath = `https://image.tmdb.org/t/p/w342${hit.poster_path}`;
          if (!year) year = Number(String(hit.release_date || hit.first_air_date || "").slice(0, 4)) || null;
          if (Number(hit.vote_average || 0) >= 7.8 && Number(hit.vote_count || 0) >= 500) tags.add("box-office");

          const detailEndpoint = mediaType === "series"
            ? `/tv/${hit.id}?append_to_response=aggregate_credits,external_ids`
            : `/movie/${hit.id}?append_to_response=credits,external_ids`;
          const dr = await fetchImpl(tmdbUrl(detailEndpoint), { headers, signal: AbortSignal.timeout(8000) });
          if (dr && dr.ok) {
            const dd = await dr.json();
            if (!imdbId && dd?.external_ids?.imdb_id) imdbId = dd.external_ids.imdb_id;
            if (mediaType === "film" && Number(dd?.revenue || 0) >= 50_000_000) tags.add("box-office");
            const crew = mediaType === "series"
              ? (dd?.aggregate_credits?.crew || []).flatMap((p) => (p.jobs || []).map((j) => ({ name: p.name, job: j.job })))
              : (dd?.credits?.crew || []);
            if (!writers.length) {
              const wr = [
                ...(mediaType === "series" ? (dd?.created_by || []).map((c) => c.name) : []),
                ...crew.filter((c) => /^(?:Screenplay|Writer|Teleplay|Story)$/i.test(c.job || "")).map((c) => c.name),
              ].filter(Boolean);
              writers = [...new Set(wr)].slice(0, 4);
            }
            if (!director) {
              const dirs = mediaType === "series"
                ? (dd?.created_by || []).map((c) => c.name)
                : crew.filter((c) => c.job === "Director").map((c) => c.name);
              if (dirs.length) director = [...new Set(dirs)].slice(0, 2).join(", ");
            }
            if (!dop) {
              const dops = crew.filter((c) => c.job === "Director of Photography").map((c) => c.name).filter(Boolean);
              if (dops.length) dop = [...new Set(dops)][0];
            }
          }
        }
      }
    } catch {
      // Fault-tolerant: continue with local metadata
    }
  }

  // Canonicalize Watchlist DoP & tag watchlist-dop
  if (dop && lookup.wlByNorm.has(normKey(dop))) {
    dop = lookup.wlByNorm.get(normKey(dop));
    tags.add("watchlist-dop");
  }
  if (screenplayAwards.length) tags.add("screenplay-award");

  const validTags = ["screenplay-award", "festival", "awards", "watchlist-dop", "box-office"].filter((t) => tags.has(t));
  // Strict Qualification Gate: reject low-value filler matching 0 criteria
  if (!validTags.length) return null;

  return {
    title: entry.title,
    mediaType,
    year: year || null,
    episodeLabel: mediaType === "series" ? (entry.episodeLabel || "Pilot") : null,
    scriptType: entry.scriptType || (mediaType === "series" ? "Pilot" : null),
    draftInfo: entry.draftInfo || null,
    tmdbId,
    imdbId,
    posterPath,
    writers,
    director,
    dop,
    tags: validTags,
    screenplayAwards,
    primaryUrl: entry.primaryUrl,
    linkType: entry.linkType || inferLinkType(entry.primaryUrl),
    accessType: entry.accessType || inferAccessType(entry.primaryUrl),
    status: entry.status || "unknown",
    sourceName: entry.sourceName || "Archive",
    sourceUrl: entry.sourceUrl || entry.primaryUrl,
    linkPriority: entry.linkPriority || 5,
    alternateLinks: Array.isArray(entry.alternateLinks) ? entry.alternateLinks : [],
  };
}

function linkRank(link) {
  let sc = 0;
  // Status dominates: live > unknown > login-required > expired
  if (link.status === "live") sc += 1000;
  else if (link.status === "unknown") sc += 500;
  else if (link.status === "login-required") sc += 100;
  else if (link.status === "expired") sc -= 1000;
  // Direct PDF > HTML > landing page
  if (link.linkType === "pdf") sc += 200;
  else if (link.linkType === "html") sc += 120;
  else sc += 60;
  // Source priority (lower number = higher priority: FYC 1, ScriptSlug 2, 8FLiX 3, IMSDb 4)
  sc += Math.max(0, 20 - (Number(link.linkPriority || 5) * 3));
  return sc;
}

function rankScore(item) {
  let sc = (Number(item.year) || 1990) * 10;
  if ((item.screenplayAwards || []).some((a) => a.won)) sc += 35;
  else if ((item.tags || []).includes("screenplay-award")) sc += 24;
  if ((item.tags || []).includes("watchlist-dop")) sc += 18;
  if ((item.tags || []).includes("awards")) sc += 12;
  if ((item.tags || []).includes("festival")) sc += 12;
  if ((item.tags || []).includes("box-office")) sc += 6;
  if (item.linkType === "pdf" && item.status === "live") sc += 8;
  return sc;
}

/**
 * Step C — Deduplicate films (imdbId/tmdbId/title+year) & TV series (tmdbId/title+episodeLabel),
 * merge multiple sources into primaryUrl (best live link) + alternateLinks[], and rank.
 */
export function dedupeAndMergeScreenplays(entries) {
  const byKey = new Map();
  const keyOf = (e) => {
    const ep = e.mediaType === "series" ? `|${normKey(e.episodeLabel || "pilot")}` : "";
    if (e.imdbId) return `${e.mediaType}|im:${e.imdbId}${ep}`;
    if (e.tmdbId) return `${e.mediaType}|tm:${e.tmdbId}${ep}`;
    return `${e.mediaType}|t:${normKey(e.title)}|${e.year || ""}${ep}`;
  };

  for (const e of entries || []) {
    if (!e || !e.title || !e.primaryUrl) continue;
    const k = keyOf(e);
    const linkCandidates = [
      {
        label: e.sourceName || hostOf(e.primaryUrl) || "Source",
        url: e.primaryUrl,
        linkType: e.linkType || inferLinkType(e.primaryUrl),
        accessType: e.accessType || inferAccessType(e.primaryUrl),
        status: e.status || "unknown",
        linkPriority: e.linkPriority || 5,
      },
      ...(e.alternateLinks || []).map((a) => ({
        label: a.label || hostOf(a.url) || "Mirror",
        url: a.url,
        linkType: a.linkType || inferLinkType(a.url),
        accessType: a.accessType || inferAccessType(a.url),
        status: a.status || "unknown",
        linkPriority: a.linkPriority || 6,
      })),
    ].filter((l) => l.url);

    const cur = byKey.get(k);
    if (!cur) {
      byKey.set(k, {
        ...e,
        tags: [...new Set(e.tags || [])],
        writers: [...new Set(e.writers || [])],
        screenplayAwards: [...(e.screenplayAwards || [])],
        _links: linkCandidates,
      });
    } else {
      if (!cur.tmdbId && e.tmdbId) cur.tmdbId = e.tmdbId;
      if (!cur.imdbId && e.imdbId) cur.imdbId = e.imdbId;
      if (!cur.posterPath && e.posterPath) cur.posterPath = e.posterPath;
      if (!cur.year && e.year) cur.year = e.year;
      if (!cur.director && e.director) cur.director = e.director;
      if (!cur.dop && e.dop) cur.dop = e.dop;
      if (!cur.scriptType && e.scriptType) cur.scriptType = e.scriptType;
      if (!cur.draftInfo && e.draftInfo) cur.draftInfo = e.draftInfo;
      cur.tags = [...new Set([...cur.tags, ...(e.tags || [])])];
      cur.writers = [...new Set([...cur.writers, ...(e.writers || [])])];
      for (const sa of e.screenplayAwards || []) {
        if (!cur.screenplayAwards.some((x) => x.award === sa.award && x.category === sa.category && x.year === sa.year)) {
          cur.screenplayAwards.push(sa);
        }
      }
      cur._links.push(...linkCandidates);
    }
  }

  const out = [];
  for (const item of byKey.values()) {
    // Deduplicate links by URL and sort best-first (live PDF -> live archive -> HTML -> page -> login-required -> expired)
    const linkMap = new Map();
    for (const l of item._links) {
      const prev = linkMap.get(l.url);
      if (!prev || linkRank(l) > linkRank(prev)) linkMap.set(l.url, l);
    }
    const sortedLinks = [...linkMap.values()].sort((a, b) => linkRank(b) - linkRank(a));
    const best = sortedLinks[0];
    if (!best) continue;
    const alternates = sortedLinks.slice(1).filter((l) => l.status !== "expired").map((l) => ({
      label: l.label,
      url: l.url,
      linkType: l.linkType,
      ...(l.accessType === "login-required" ? { accessType: "login-required" } : {}),
      status: l.status,
    }));
    const id = `${item.mediaType === "series" ? "tv" : "fm"}-${normKey(item.title).replace(/\s+/g, "-")}${item.year ? "-" + item.year : ""}${item.episodeLabel ? "-" + normKey(item.episodeLabel).replace(/\s+/g, "-") : ""}`;
    out.push({
      id,
      title: item.title,
      mediaType: item.mediaType,
      year: item.year,
      episodeLabel: item.episodeLabel,
      scriptType: item.scriptType,
      draftInfo: item.draftInfo,
      tmdbId: item.tmdbId,
      imdbId: item.imdbId,
      posterPath: item.posterPath,
      writers: item.writers,
      director: item.director,
      dop: item.dop,
      tags: item.tags,
      screenplayAwards: item.screenplayAwards,
      primaryUrl: best.url,
      linkType: best.linkType,
      accessType: best.accessType,
      status: best.status,
      sourceName: best.label,
      sourceUrl: item.sourceUrl,
      alternateLinks: alternates,
    });
  }

  out.sort((a, b) => rankScore(b) - rankScore(a) || a.title.localeCompare(b.title, "en"));
  return out;
}

export async function runFetchScreenplays({
  root = ROOT,
  dataDir = DATA_DIR,
  fetchImpl = fetch,
  tmdbToken = process.env.TMDB_API_KEY || "",
  checkUrls = !process.argv.includes("--no-head"),
  dryRun = process.argv.includes("--dry-run"),
  now = Date.now(),
} = {}) {
  const cfg = readJson(path.join(root, "config", "screenplay-sources.json"), null);
  if (!cfg || !Array.isArray(cfg.sources)) throw new Error("config/screenplay-sources.json missing or invalid");

  const cachePath = path.join(dataDir, "screenplays-cache.json");
  const urlCache = readJson(cachePath, {});
  const outPath = path.join(dataDir, "screenplays.json");
  const prevData = readJson(outPath, null);

  const lookup = buildGazetteLookup({
    filmMeta: readJson(path.join(dataDir, "film-metadata.json"), null),
    festivals: readJson(path.join(dataDir, "festivals.json"), null),
    nominations: readJson(path.join(root, "config", "festival-nominations.json"), null),
    releases: readJson(path.join(dataDir, "releases.json"), null),
    tv: readJson(path.join(dataDir, "tv.json"), null),
    watchlist: readJson(path.join(root, "data", "watchlist.json"), null) || readJson(path.join(dataDir, "watchlist.json"), null),
  });

  const rawEntries = [];
  const sourceStats = [];

  // 1. Curated verified archive seeds (always available, enriched with live repo/TMDB metadata)
  for (const seed of cfg.curatedArchiveSeeds || []) {
    rawEntries.push({ ...seed, status: seed.status || "live", linkPriority: 2 });
  }

  // 2. Fetch configured live sources with per-source fault isolation
  for (const src of cfg.sources) {
    let found = 0;
    let ok = true;
    if (src.parser === "gazette-feed") {
      const feed = [
        ...(readJson(path.join(dataDir, "feed", "latest.json"), []) || []),
        ...(readJson(path.join(dataDir, "film", "latest.json"), []) || []),
      ];
      const disc = discoverFromGazetteFeed(feed, src);
      rawEntries.push(...disc);
      found = disc.length;
    } else {
      for (const u of src.urls || []) {
        try {
          const r = await fetchImpl(u, {
            headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,application/xml" },
            signal: AbortSignal.timeout(12000),
          });
          if (!r || !r.ok) { ok = false; continue; }
          const html = await r.text();
          const got = extractScriptLinksFromHtml(html, src, r.url || u);
          rawEntries.push(...got);
          found += got.length;
        } catch {
          ok = false;
        }
      }
    }
    sourceStats.push({ id: src.id, name: src.name, role: src.role, ok, found });
  }

  // 3. Preserve previously verified live items so a temporary outage never wipes the archive
  for (const prev of prevData?.items || []) {
    if (prev && prev.title && prev.primaryUrl && prev.status !== "expired") {
      rawEntries.push(prev);
    }
  }

  // 4. Qualify & enrich every candidate
  const qualified = [];
  for (const e of rawEntries) {
    const q = await qualifyAndEnrichEntry(e, lookup, { tmdbToken, fetchImpl });
    if (!q) continue;
    if (checkUrls && q.status === "unknown") {
      q.status = await checkLinkStatus(q.primaryUrl, { fetchImpl, cache: urlCache, now, accessType: q.accessType });
    }
    qualified.push(q);
  }

  const items = dedupeAndMergeScreenplays(qualified);
  const filmsCount = items.filter((i) => i.mediaType === "film").length;
  const seriesCount = items.filter((i) => i.mediaType === "series").length;
  const output = {
    v: 1,
    meta: {
      generatedAt: new Date(now).toISOString(),
      total: items.length,
      films: filmsCount,
      series: seriesCount,
      sources: sourceStats,
    },
    items,
  };

  if (!dryRun) {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + "\n", "utf8");
    fs.writeFileSync(cachePath, JSON.stringify(urlCache) + "\n", "utf8");
  }
  console.log(`[screenplays] Done: total=${items.length} (films=${filmsCount}, series=${seriesCount})${dryRun ? " (dry-run)" : ""}`);
  return output;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runFetchScreenplays();
}
