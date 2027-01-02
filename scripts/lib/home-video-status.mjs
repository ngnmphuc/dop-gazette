// Torrent & Home Video (#torrent): all 2026+ VOD (digital), Blu-ray / 4K, and notable recent theatrical releases
// from Releases, TMDB + OMDb + Wikidata metadata/poster enrichment, full category tagging (Box Office, Arthouse,
// Acclaimed, Awards, Festival, Watchlist DoP, Pinned), clean-release (no CAM/TS) verification across JSON APIs +
// web trackers, and EN/VI subtitle verification by IMDb ID.

import { toUSD } from "../../js/money.js";
import { decodeEntities, wikiPoster } from "./util.mjs";

export const RETAIN_DAYS = 365;
export const PRE_RELEASE_DAYS = 30;
export const THEATER_LOOKBACK_DAYS = 60;
export const THEATER_LEAK_DAYS = 45;
export const SVOD_EXCLUSIVE_WINDOW_DAYS = 30;
export const HOT_WINDOW_PAST_DAYS = 7;
export const HOT_WINDOW_FUTURE_DAYS = 2;
export const HOT_VERIFY_INTERVAL_MS = 3 * 3600 * 1000;
export const VERIFY_REV = 13;
export const QUALIFY_REV = 7;
export const MIN_YEAR = 2026;
export const BUDGET_MIN = 40e6, GROSS_MIN = 20e6;
export const QUALITY_FLOOR_IMDB = 6.5;
export const QUALITY_FLOOR_RT = 65;
export const QUALITY_FLOOR_MC = 61;
export const QUALITY_FLOOR_TMDB = 6.5;
export const EXEMPT_CATS = new Set(["watchlist_dop", "awards", "festival", "pinned"]);
export const MAJOR_STUDIO = /\b(warner|wb\b|universal|focus features|disney|buena vista|20th century|searchlight|marvel|pixar|lucasfilm|sony|columbia|tristar|paramount|lionsgate|lions gate|amazon mgm|mgm|apple|netflix|neon|a24)\b/i;
export const TENTPOLE_STUDIO = /\b(warner|wb\b|universal|disney|buena vista|20th century|marvel|pixar|lucasfilm|sony|columbia|paramount|lionsgate|lions gate|amazon mgm|mgm)\b/i;
export const ARTHOUSE_COMPANY = /\b(a24|neon|mubi|ifc films|janus films|sideshow|bleecker street|magnolia|oscilloscope|strand releasing|kino lorber|cohen media|curzon|altitude|picturehouse|studiocanal|pathe|gaumont|mk2|losange|wild bunch|haut et court|pyramide|arte|film4|bbc film|bfi|hanway|protagonist|match factory|goodfellas|charades|celluloid dreams|coproduction office|el deseo|lucky red|rai cinema|beta cinema|komplizen|zentropa|nordisk|cj enm|showbox|lotte|gaga|bitters end)\b/i;
export const ARTHOUSE_SERVICE = /\b(mubi|criterion channel|shudder|sundancenow|sundance now|ifc films unlimited|metrograph|ovid)\b/i;
export const AWARDS_EDITION_RE = /\b(awards?|oscars?|academy|bafta|golden globes?|gotham|spirit|asc|bsc|cesar|césar|goya|critics choice|sag|dga|pga|wga|bifa|ida|cinema eye)\b/i;
export const TORRENT_SITES = ["The Pirate Bay", "TheRARBG", "Knaben", "Torrents-CSV", "SolidTorrents", "EXT.to", "UIndex", "BT4G", "BitSearch", "1337x"];

const REJECT_RELEASE = new RegExp(
  [
    // CAM / Telesync / Telecine / PreDVD / Screener / Workprint (including compound tags like CAMRip, HDCAMRip, HQ-CAM, HDTS, TSRip, HDTC)
    "\\b(?:(?:hd|hq|new|pro|real|web|clean|hand)[-._ ]?)?(?:cam|ts|tc)(?:rip)?\\b",
    "\\b(?:telesync|telesynch|tele-?sync|telecine|tele-?cine|predvd|pre-?dvd|predvdrip|pdvd|dvdscr|bdscr|webscr|scr|screener|workprint|wp|r5|r6|bootleg|theatre|theater|in[\\s._-]?theaters?)\\b",
    // Bootleg audio, betting-ad CAM releases, SD/TV rips, non-English dub-only uploads
    "\\b(?:line[\\s._-]?audio|clean[\\s._-]?audio|hq[\\s._-]?audio|hq[\\s._-]?line|hq[\\s._-]?v[23]|new[\\s._-]?source|mic[\\s._-]?audio|mic[\\s._-]?dub|1xbet|melbet|mostbet|linebet|betwinner|bet365|slotlights|c1nem4|collecti?ve|hdrip|hdtv|pdtv|tvrip|satrip|dvdrip|vcd|svcd|480p|360p|dublado)\\b",
    "\\b(?:pt[-._ ]?br|french|german|spanish|italian|hindi|tamil|telugu|russian)[-._ ]?dub\\b|\\[[^\\]]*\\bdub\\b[^\\]]*\\]",
    // Trailers, samples, soundtracks, daily shows
    "\\b(?:sample|trailer|teaser|ost|soundtrack|(?:19|20)\\d{2}[\\s._-](?:0[1-9]|1[0-2])[\\s._-](?:0[1-9]|[12]\\d|3[01])|(?:0[1-9]|1[0-2])[\\s._-](?:0[1-9]|[12]\\d|3[01])[\\s._-](?:19|20)\\d{2})\\b",
  ].join("|"),
  "i"
);
const REJECT_MOVIE_TV_EP = /\b(?:s\d{1,2}e\d{1,2}|season\s*\d+|episode\s*\d+|\d{1,2}x\d{2})\b/i;
const DCP_SOURCE = /\bdcp\b/i;
const CLEAN_SOURCE = /\b(web[\s._-]?dl|web[\s._-]?rip|blu[\s._-]?ray|bdrip|brrip|remux)\b/i;
const SCENE_WEB = /\b(?:amzn|nf|dsnp|atvp|hmax|max|pcok|pmtp|ma|it|hulu|stan|crav|mubi|criterion|bcore|vudu|fandango|itunes|apple|netflix)[\s._-]+web\b|\b(?:2160p|4k|1080p|720p)[\s._-]+web\b|\bweb[\s._-]+(?:h\.?264|x264|264|avc|h\.?265|x265|265|hevc|av1|ddp|dd5|dd2|ac3|eac3|aac|flac|opus|10bit|dv|hdr)\b/i;
const RESOLUTION = /\b(2160p|4k|1080p|720p)\b/i;
const BLURAY_SRC = /\b(blu[\s._-]?ray|bd[\s._-]?rip|br[\s._-]?rip|bdremux|remux|4k[\s._-]?uhd|uhd[\s._-]?blu[\s._-]?ray)\b/i;
const TPB_TV_CATS = new Set(["205", "208", "212"]);
const NON_MOVIE_CAT = /\b(tv\s*shows?|tv\s*series|television|episodes?|anime|xxx|porn|adult|erotic|music|flac|mp3|audiobooks?|ebooks?|books?|games?|software|apps?|pc\s*games?)\b/i;
const MOVIE_CAT = /\b(movies?|films?|cinema|uhd|4k\s*movies?)\b/i;
const MIN_CLEAN_BYTES = 300e6; // reject tiny fake/trailer/sample files (< 300 MB)

const LATIN_FOLD = { ł: "l", ø: "o", đ: "d", ð: "d", ß: "ss", æ: "ae", œ: "oe", þ: "th", ı: "i" };
export const cleanFilmTitle = (t) =>
  String(t || "")
    .replace(/\s*\(\s*(?:19|20)\d{2}\s*\)\s*$/g, "")
    .replace(/\s*\[\s*(?:19|20)\d{2}\s*\]\s*$/g, "")
    .replace(/\s*\(\s*(?:secret screening|work[- ]in[- ]progress|special screening|sneak preview)\s*\)\s*$/gi, "")
    .replace(/\s+/g, " ")
    .trim();
export const norm = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[łøđðßæœþı]/g, (c) => LATIN_FOLD[c] || c)
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
export const slug = (s) => norm(s).replace(/\s+/g, "-");
export const keyOf = (t, y) => norm(cleanFilmTitle(t)) + "|" + (y || "");
const day = (s) => Date.parse(String(s).slice(0, 10) + "T00:00:00Z");
const addDays = (iso, n) => new Date(day(iso) + n * 864e5).toISOString().slice(0, 10);
export const dayDiff = (a, b) => Math.round((day(a) - day(b)) / 864e5);

function decodeHtml(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const n = parseInt(h, 16);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
    })
    .replace(/&#(\d+);/gi, (_, d) => {
      const n = parseInt(d, 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function extractTitleFromAnchor(attrs, inner) {
  const tm = /\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(String(attrs || ""));
  const attrTitle = tm ? decodeHtml(tm[1] ?? tm[2] ?? "") : "";
  const text = decodeHtml(inner);
  if (!text) return attrTitle;
  if (attrTitle && (text.endsWith("...") || text.endsWith("…") || attrTitle.length > text.length)) return attrTitle;
  return text;
}

function parseSizeBytes(str) {
  const m = String(str || "").replace(/<[^>]+>/g, " ").replace(/,/g, "").match(/\b(\d{1,5}(?:\.\d{1,2})?)\s*(GiB|MiB|KiB|GB|MB|KB)\b/i);
  if (!m) return 0;
  const val = parseFloat(m[1]);
  const u = m[2].toUpperCase();
  if (!Number.isFinite(val) || val <= 0) return 0;
  if (u === "GIB") return val * 1024 * 1024 * 1024;
  if (u === "GB") return val * 1e9;
  if (u === "MIB") return val * 1024 * 1024;
  if (u === "MB") return val * 1e6;
  if (u === "KIB") return val * 1024;
  return val * 1e3;
}

function toInt(s) {
  const n = parseInt(String(s || "").replace(/,/g, "").trim(), 10);
  return Number.isFinite(n) ? n : 0;
}

function isNonMovieCategory(catText) {
  const c = decodeHtml(catText);
  if (!c) return false;
  return NON_MOVIE_CAT.test(c) && !MOVIE_CAT.test(c);
}

export function isCfOrBlockHtml(html) {
  const s = String(html || "").slice(0, 6000);
  return /just a moment\.\.\.|cf-browser-verification|challenges\.cloudflare\.com|attention required!\s*\|\s*cloudflare|checking your browser before accessing|ddos-guard/i.test(s);
}

export function createSiteState() {
  const stats = {};
  for (const name of TORRENT_SITES) {
    stats[name] = { ok: 0, empty: 0, blocked: 0, err: 0, hits: 0, streakBlock: 0, streakErr: 0, tripped: false };
  }
  return stats;
}

function recordSite(siteState, name, outcome, hitCount = 0) {
  const s = siteState && siteState[name];
  if (!s) return;
  if (outcome === "ok") {
    s.ok++;
    s.streakBlock = 0;
    s.streakErr = 0;
    if (hitCount > 0) s.hits += hitCount;
    else s.empty++;
  } else if (outcome === "blocked") {
    s.blocked++;
    s.streakBlock++;
    if (s.streakBlock >= 2) s.tripped = true;
  } else if (outcome === "err") {
    s.err++;
    s.streakErr++;
    if (s.streakErr >= 4) s.tripped = true;
  }
}

function cleanReleasePrefix(releaseName) {
  return String(releaseName || "")
    .trim()
    .replace(/^(?:\s*[\[\(][^\]\)]{1,40}[\]\)]\s*)+/, "")
    .replace(/^(?:\s*(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+\.[a-z]{2,6}\s*[-–|:]+\s*)+/i, "")
    .trim();
}

function stripFilmTitle(releaseName, title) {
  const raw = cleanReleasePrefix(releaseName);
  if (!title) return raw;
  const parts = norm(title).split(" ").filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!parts.length) return raw;
  return raw.replace(new RegExp("^\\s*" + parts.join("[\\s._:'’\\-]*") + "(?=[\\s._\\-(]|$)", "i"), "").trim() || raw;
}

/** "$40–50 million", "$1.2 billion", "$307,714", "US$85 million" → a number of dollars (the lower bound), or 0 */
export function money(s) {
  if (typeof s === "number") return Number.isFinite(s) && s > 0 ? s : 0;
  // a figure in another currency counts in US dollars (js/money.js), as the page shows it
  const usd = toUSD(s); if (usd) return usd.usd;
  const t = String(s || "").replace(/,/g, "");
  const m = t.match(/(\d+(?:\.\d+)?)\s*(?:[–-]\s*\d+(?:\.\d+)?\s*)?(million|billion|m\b|bn\b)?/i);
  if (!m) return 0;
  const n = parseFloat(m[1]), u = (m[2] || "").toLowerCase();
  return u.startsWith("b") ? n * 1e9 : u.startsWith("m") ? n * 1e6 : n;
}

/** Watchlist names (and hints) → {norm name: display name} */
export function watchIndex(wl) {
  const m = {};
  for (const w of (wl && wl.names) || []) for (const h of [w.name, ...(w.hints || [])]) { const k = norm(String(h).replace(/^[a-z]{2}(-[A-Za-z]{2})?:/, "")); if (k && !m[k]) m[k] = w.name; }
  return m;
}

/** Sync existing f.dop slugs against the Watchlist index and add watchlist_dop tag when matched */
export function syncWatchlistDops(f, wi) {
  if (!f || !Array.isArray(f.dop)) return false;
  let trackedAny = false;
  f.dop = f.dop
    .map((d) => {
      const name = typeof d === "string" ? d : d && d.n;
      if (!name) return null;
      const existingSlug = typeof d === "object" && d && d.s ? d.s : "";
      const tracked = wi[norm(name)];
      const s = tracked ? slug(tracked) : existingSlug;
      if (s) trackedAny = true;
      return { n: String(name), s };
    })
    .filter(Boolean);
  if (trackedAny) {
    f.cats = f.cats || [];
    if (!f.cats.includes("watchlist_dop")) f.cats.push("watchlist_dop");
  }
  return trackedAny;
}

/** Festival and award films across both fest.festivals and fest.announced (including e.films AND e.cats[].n nominees/winners), indexed by normalized title and IMDb ID */
export function festIndex(fest) {
  const m = {};
  const byImdb = new Map();
  const filmInfo = (fest && fest.filmInfo) || {};
  const editions = [...((fest && fest.festivals) || []), ...((fest && fest.announced) || [])];

  const addHit = (k, hit) => {
    const arr = (m[k] = m[k] || []);
    const existing = arr.find((x) => x.id === hit.id && x.year === hit.year);
    if (existing) {
      if (hit.won) existing.won = true;
      if (hit.nom) existing.nom = true;
      if (!existing.imdb && hit.imdb) existing.imdb = hit.imdb;
      if (!existing.dir.length && hit.dir.length) existing.dir = hit.dir;
      existing.info = { ...hit.info, ...existing.info };
      if (existing.imdb) {
        const list = byImdb.get(existing.imdb) || [];
        if (!list.includes(existing)) { list.push(existing); byImdb.set(existing.imdb, list); }
      }
      return;
    }
    arr.push(hit);
    if (hit.imdb) {
      const list = byImdb.get(hit.imdb) || [];
      list.push(hit);
      byImdb.set(hit.imdb, list);
    }
  };

  for (const e of editions) {
    if (!e || !(+e.year >= MIN_YEAR - 1)) continue;
    const isAwards = e.tier === "awards" || AWARDS_EDITION_RE.test(String(e.name || e.id || ""));
    const tier = isAwards ? "awards" : (e.tier || "");
    const base = { id: e.id, name: e.name, short: e.short || e.name, year: +e.year, tier };

    for (const f of e.films || []) {
      const k = norm(f.t); if (!k) continue;
      const info = filmInfo[f.wp] || filmInfo[f.t] || {};
      const imdb = String(f.imdb || f.im || info.im || "");
      addHit(k, { ...base, won: (f.won || []).length > 0, nom: (f.nom || []).length > 0, info, wp: f.wp || "", t: f.t, dir: f.dir || [], imdb });
    }
    for (const c of e.cats || []) {
      for (const item of c.n || []) {
        const k = norm(item.t); if (!k) continue;
        const baseInfo = filmInfo[item.wp] || filmInfo[item.t] || {};
        const mergedInfo = {
          ...baseInfo,
          ...(item.imdb || item.im ? { im: item.imdb || item.im } : {}),
          ...(item.img ? { img: item.img } : {}),
          ...(item.ir != null ? { ir: item.ir } : {}),
          ...(item.iv != null ? { iv: item.iv } : {}),
          ...(item.rt != null ? { rt: item.rt } : {}),
          ...(item.mc != null ? { mc: item.mc } : {}),
          ...(Array.isArray(item.dir) && item.dir.length ? { dir: item.dir } : {}),
          ...(Array.isArray(item.dop) && item.dop.length ? { dop: item.dop } : {}),
        };
        const imdb = String(mergedInfo.im || "");
        addHit(k, { ...base, won: Boolean(item.w), nom: true, info: mergedInfo, wp: item.wp || "", t: item.t, dir: item.dir || [], imdb });
      }
    }
  }
  Object.defineProperty(m, "_byImdb", { value: byImdb, enumerable: false });
  return m;
}
const yearOfInfo = (info, fallback) => { const r = String(info.rel || "").slice(0, 4); return /^\d{4}$/.test(r) ? +r : fallback; };

/** Pedigree of one film: festival / award badges and categories (matches by IMDb ID, title, or original title; year within ±1 of edition) */
export function pedigree(t, y, fi, { ot = "", imdb = "" } = {}) {
  const pool = [];
  const seen = new Set();
  const pushAll = (arr) => {
    for (const x of arr || []) {
      const idKey = `${x.id}|${x.year}`;
      if (seen.has(idKey)) continue;
      seen.add(idKey);
      pool.push(x);
    }
  };
  if (imdb && fi && fi._byImdb && fi._byImdb.has(imdb)) pushAll(fi._byImdb.get(imdb));
  pushAll(fi && fi[norm(t)]);
  if (ot && norm(ot) !== norm(t)) pushAll(fi && fi[norm(ot)]);

  const L = pool.filter((x) => !y || (imdb && x.imdb && x.imdb === imdb) || Math.abs(x.year - y) <= 1 || Math.abs(yearOfInfo(x.info, x.year) - y) <= 1);
  const cats = new Set(), badges = [], fest = [];
  for (const x of L) {
    cats.add(x.tier === "awards" ? "awards" : "festival");
    const b = x.short + " " + x.year + (x.won ? " · Winner" : x.nom && x.tier === "awards" ? " · Nominee" : "");
    if (!badges.includes(b)) badges.push(b);
    if (!fest.some((f) => f.id === x.id)) fest.push({ id: x.id, n: x.short });
  }
  return { cats: [...cats], badges, fest, hits: L };
}

/** Re-apply festival & award pedigree after IMDb IDs or original titles are resolved in later steps */
export function applyFestivalPedigree(films, fest, wl = { names: [] }) {
  const fi = festIndex(fest), wi = watchIndex(wl);
  for (const f of films || []) {
    const ped = pedigree(f.t, f.y, fi, { ot: f.ot || "", imdb: f.imdb || "" });
    if (!ped.hits.length) continue;
    f.cats = f.cats || [];
    for (const c of ped.cats) if (!f.cats.includes(c)) f.cats.push(c);
    f.badges = f.badges || [];
    for (const b of ped.badges) if (!f.badges.includes(b) && f.badges.length < 6) f.badges.push(b);
    f.fest = f.fest || [];
    for (const fe of ped.fest) if (!f.fest.some((x) => x.id === fe.id)) f.fest.push(fe);
    const info = (ped.hits.find((h) => h.info && (h.info.im || h.info.img || h.info.ir || h.info.rt || h.info.mc || (h.info.dop || []).length)) || {}).info || {};
    if (!f.imdb && info.im) f.imdb = info.im;
    if (!f.img && info.img) f.img = info.img;
    const mergedSig = buildSig(f.sig || {}, info);
    if (mergedSig) f.sig = mergedSig;
    const haveDop = new Set((f.dop || []).map((d) => norm(typeof d === "string" ? d : d && d.n)));
    for (const name of Array.isArray(info.dop) ? info.dop : []) {
      if (!name || haveDop.has(norm(name))) continue;
      const tracked = wi[norm(name)];
      f.dop = f.dop || [];
      f.dop.push({ n: String(name), s: tracked ? slug(tracked) : "" });
      haveDop.add(norm(name));
    }
    syncWatchlistDops(f, wi);
  }
}

/** Calibrated quality floor for Box Office and Arthouse badges:
 *  - Passes if IMDb >= 6.5 (reads both imdbRating and ir) OR RT >= 65% OR MC >= 61.
 *  - Falls back to TMDB >= 6.5 (with >= 50 votes) when IMDb/RT/MC are all absent.
 *  - Passes when no ratings are recorded yet. */
export function passesQualityFloor({ info = {}, extra = {} } = {}) {
  const rt = parseInt(String(extra.rt ?? info.rt ?? ""), 10);
  const mc = parseInt(String(extra.mc ?? info.mc ?? ""), 10);
  const imdb = parseFloat(String(extra.imdbRating ?? extra.ir ?? info.imdbRating ?? info.ir ?? ""));
  const tmdbAvg = parseFloat(String(extra.voteAvg ?? info.voteAvg ?? ""));
  const tmdbCnt = extra.voteCount ?? info.voteCount;

  const hasRt = !Number.isNaN(rt) && rt > 0;
  const hasMc = !Number.isNaN(mc) && mc > 0;
  const hasImdb = !Number.isNaN(imdb) && imdb > 0;
  const hasTmdb = !Number.isNaN(tmdbAvg) && tmdbAvg > 0 && tmdbCnt != null && tmdbCnt >= 50;

  if (hasRt || hasMc || hasImdb) {
    return (hasImdb && imdb >= QUALITY_FLOOR_IMDB)
      || (hasRt && rt >= QUALITY_FLOOR_RT)
      || (hasMc && mc >= QUALITY_FLOOR_MC);
  }
  if (hasTmdb) return tmdbAvg >= QUALITY_FLOOR_TMDB;
  return true;
}

/** Box office / blockbuster: requires real gross >= $20M or budget >= $40M (no studio-name bypass) AND passes quality floor */
export function blockbuster({ info = {}, extra = {} } = {}) {
  if (!passesQualityFloor({ info, extra })) return false;
  const bud = Math.max(money(info.bud), money(extra.bud), money(extra.budget));
  const gro = Math.max(money(info.gro), money(extra.gro), money(extra.revenue), money(extra.boxOffice));
  return gro >= GROSS_MIN || bud >= BUDGET_MIN;
}

/** Critical & audience acclaim (reads both imdbRating/imdbVotes and ir/iv, with low-vote noise guard) */
export function acclaimed({ info = {}, extra = {} } = {}) {
  const rt = parseInt(String(extra.rt ?? info.rt ?? ""), 10);
  const mc = parseInt(String(extra.mc ?? info.mc ?? ""), 10);
  const imdb = parseFloat(String(extra.imdbRating ?? extra.ir ?? info.imdbRating ?? info.ir ?? ""));
  const votesRaw = extra.imdbVotes ?? extra.iv ?? info.imdbVotes ?? info.iv;
  const votes = votesRaw != null ? parseInt(String(votesRaw).replace(/,/g, ""), 10) : null;
  const tmdbAvg = parseFloat(String(extra.voteAvg ?? info.voteAvg ?? ""));
  const tmdbCnt = extra.voteCount ?? info.voteCount;

  if (!Number.isNaN(rt) && rt >= 80) return true;
  if (!Number.isNaN(mc) && mc >= 72) return true;
  if (!Number.isNaN(imdb) && imdb >= 7.5 && (votes === null || Number.isNaN(votes) || votes >= 1000)) return true;
  if (!Number.isNaN(tmdbAvg) && tmdbAvg >= 7.5 && tmdbCnt != null && tmdbCnt >= 300) return true;
  return false;
}

/** Arthouse distributor / streamer / production company matching (excludes major studio co-productions) AND passes quality floor */
export function arthouse({ studio = "", on = "", info = {}, extra = {} } = {}) {
  if (!passesQualityFloor({ info, extra })) return false;
  const companies = Array.isArray(extra.companies) ? extra.companies : [];
  if (studio && TENTPOLE_STUDIO.test(studio)) return false;
  if (companies.some((c) => TENTPOLE_STUDIO.test(c))) return false;
  if (on && ARTHOUSE_SERVICE.test(on)) return true;
  if (studio && ARTHOUSE_COMPANY.test(studio)) return true;
  if (companies.some((c) => ARTHOUSE_COMPANY.test(c))) return true;
  return false;
}

function buildSig(info = {}, extra = {}) {
  const sig = {};
  const imdbR = parseFloat(String(extra.imdbRating ?? extra.ir ?? info.imdbRating ?? info.ir ?? ""));
  const rtV = parseInt(String(extra.rt ?? info.rt ?? ""), 10);
  const mcV = parseInt(String(extra.mc ?? info.mc ?? ""), 10);
  const groV = Math.max(money(info.gro), money(extra.gro), money(extra.revenue), money(extra.boxOffice));
  if (!Number.isNaN(imdbR) && imdbR > 0) sig.imdbRating = imdbR;
  if (!Number.isNaN(rtV) && rtV > 0) sig.rt = rtV;
  if (!Number.isNaN(mcV) && mcV > 0) sig.mc = mcV;
  if (groV >= 1e6) sig.gro = groV;
  return Object.keys(sig).length ? sig : null;
}

/** True when a film has any VOD, PVOD, or Blu-ray / Disc release date */
export function hasHomeRelease(f) {
  return Boolean(f && (f.pvod || (f.vod && f.vod.date) || (f.disc && f.disc.date)));
}

/** Merge a late TMDB/OMDb enrichment entry onto a film record (poster, IMDb, ot, credits, release dates, watchlist_dop) */
export function applyEnrichEntry(f, entry, wl = { names: [] }, today = "") {
  if (!f || !entry) return f;
  const wi = watchIndex(wl);
  if (entry.img && !f.img) f.img = entry.img;
  if (entry.imdb && !f.imdb) f.imdb = entry.imdb;
  if (entry.ot && !f.ot) f.ot = entry.ot;
  if (entry.firstRel && (!f.firstRel || entry.firstRel < f.firstRel)) f.firstRel = entry.firstRel;
  if (entry.vodDate && (entry.vodDate <= today || !f.vod || f.vod.type !== "SVOD")) {
    if (!f.pvod || entry.vodDate < f.pvod) f.pvod = entry.vodDate;
    if (!f.vod) f.vod = { date: entry.vodDate, type: "PVOD", on: "", u: "" };
  }
  const haveDir = new Set((f.dir || []).map(norm));
  for (const name of Array.isArray(entry.dir) ? entry.dir : []) {
    if (name && !haveDir.has(norm(name))) {
      f.dir = f.dir || [];
      f.dir.push(String(name));
      haveDir.add(norm(name));
    }
  }
  const haveDop = new Set((f.dop || []).map((d) => norm(typeof d === "string" ? d : d && d.n)));
  for (const raw of Array.isArray(entry.dop) ? entry.dop : []) {
    const name = typeof raw === "string" ? raw : raw && raw.n;
    if (!name || haveDop.has(norm(name))) continue;
    const display = String(name), tracked = wi[norm(display)];
    f.dop = f.dop || [];
    f.dop.push({ n: display, s: tracked ? slug(tracked) : "" });
    haveDop.add(norm(display));
  }
  syncWatchlistDops(f, wi);
  return f;
}

/** Re-check ALL category tags after late TMDB/OMDb enrichment; films with a VOD/Blu-ray date from Releases are always kept */
export function recheckFilmQualification(f, extra = {}) {
  const info = f.sig || {};
  const sig = buildSig(info, extra);
  if (sig) f.sig = sig;

  const cats = new Set(f.cats || []);
  if (acclaimed({ info: f.sig || {}, extra })) cats.add("acclaimed");
  if ((f.dop || []).some((d) => d && d.s)) cats.add("watchlist_dop");

  const floorOk = passesQualityFloor({ info: f.sig || {}, extra });
  if (!floorOk) {
    cats.delete("blockbuster");
    cats.delete("arthouse");
  } else {
    const studio = (f.disc && f.disc.studio) || extra.studio || "";
    const on = (f.vod && f.vod.on) || extra.on || "";
    if (blockbuster({ info: f.sig || {}, extra })) cats.add("blockbuster");
    if (arthouse({ studio, on, info: f.sig || {}, extra })) cats.add("arthouse");
    const hasEvidence = Boolean(f.sig || (extra && extra.at) || studio);
    if (cats.has("blockbuster") && hasEvidence && !blockbuster({ info: f.sig || {}, extra })) {
      cats.delete("blockbuster");
    }
  }
  f.cats = [...cats];
  f.qualRev = QUALIFY_REV;
  return f.cats.length > 0;
}

/** Earliest explicit PVOD (digital purchase/rental) date — never returns an SVOD date */
export function pvodDateOf(f) {
  if (!f) return "";
  const dates = [];
  if (f.pvod) dates.push(f.pvod);
  if (f.vod && f.vod.date && f.vod.type === "PVOD") dates.push(f.vod.date);
  return dates.sort()[0] || "";
}

/** Positively confirms an upcoming SVOD release is a fresh debut rather than a direct-to-VOD or older film arriving on SVOD later. */
export function computeSvodExcl(f, extra = {}) {
  if (!f || !f.vod || f.vod.type !== "SVOD" || !f.vod.date) return false;
  if (pvodDateOf(f)) return false;
  const discDates = [f.disc && f.disc.date, extra.discDate].filter(Boolean).sort();
  if (discDates.length && dayDiff(f.vod.date, discDates[0]) > 7) return false;
  if (extra.vodDate && dayDiff(f.vod.date, extra.vodDate) > 7) return false;
  const firstRel = f.firstRel || extra.firstRel || "";
  const ref = firstRel || f.th || "";
  if (!ref) return false;
  if (firstRel && dayDiff(f.vod.date, firstRel) > SVOD_EXCLUSIVE_WINDOW_DAYS) return false;
  if (f.th && dayDiff(f.vod.date, f.th) > SVOD_EXCLUSIVE_WINDOW_DAYS) return false;
  return dayDiff(f.vod.date, ref) <= SVOD_EXCLUSIVE_WINDOW_DAYS;
}

/** Status of one format on a day: "available" (date reached), "upcoming", or null (no date) */
export const fmtStatus = (rel, today) => (rel && rel.date ? (rel.date <= today ? "available" : "upcoming") : null);
/** The date a film first became available at home: prefers PVOD milestone when reached, else VOD/disc */
export function availDate(f, today) {
  const pv = pvodDateOf(f);
  if (pv && pv <= today) return pv;
  return [f.vod && f.vod.date, f.disc && f.disc.date].filter((d) => d && d <= today).sort()[0] || "";
}
export function filmStatus(f, today) {
  const v = fmtStatus(f.vod, today), d = fmtStatus(f.disc, today);
  const pv = pvodDateOf(f);
  const p = pv && pv <= today ? "available" : null;
  return { vod: p || v, disc: d, state: v === "available" || d === "available" || p === "available" ? "available" : v || d ? "upcoming" : "undated" };
}

/** Earliest global theatrical release date of a film (across all countries, not US-only) */
export function earliestTheatricalDate(film) {
  if (!film) return "";
  const dates = [film.rel, film.firstRel, film.th].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || "")));
  return dates.sort()[0] || "";
}

// Keep current theatrical titles in scope across monthly calendar rollovers.
export function inTheaters(f, today) {
  if (!f?.th || f.media === "tv" || f.th > today) return false;
  const age = dayDiff(today, earliestTheatricalDate(f));
  return age >= 0 && age <= THEATER_LEAK_DAYS &&
    ![pvodDateOf(f), f.vod?.date, f.disc?.date].some(d => d && d <= today);
}

/** Strict Leak check:
 *  1) Clean HD+ torrent strictly before earliest VOD/PVOD date; OR
 *  2) Clean HD+ torrent strictly before physical Disc date (when no VOD date); OR
 *  3) Clean HD+ torrent for a film with no VOD/Disc date yet, before premiere or a confirmed DCP during the theatrical window. */
export function isFilmLeak(film, today) {
  if (!film || !film.tor || !film.tor.ok) return false;
  const pv = pvodDateOf(film);
  if (pv && pv <= today) return false;
  if (film.vod && film.vod.date && film.vod.date <= today) return false;
  if (film.disc && film.disc.date && film.disc.date <= today) return false;

  if (
    (pv && today < pv) ||
    (film.vod && film.vod.date && today < film.vod.date) ||
    (film.disc && film.disc.date && today < film.disc.date)
  ) {
    return true;
  }

  const earliestTh = earliestTheatricalDate(film);
  if (inTheaters(film, today) && film.tor.tier === "dcp") return true;
  if (!film.vod && !film.disc && earliestTh && today < earliestTh) {
    return true;
  }
  return false;
}

/** Extract earliest Digital (type 4), Physical (type 5), global Theatrical (types 2–3 across all countries), and commercial (types 2–5) release dates from TMDB release_dates payload */
function parseTmdbHomeDates(relResults, fallbackRel = "") {
  let vodDate = "", discDate = "", firstRel = "", firstTheatrical = "", firstTheatricalCountry = "";
  for (const country of (relResults && relResults.results) || []) {
    const cc = String(country.iso_3166_1 || "").trim();
    for (const rel of country.release_dates || []) {
      const d = String(rel.release_date || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      if (rel.type === 4 && (!vodDate || d < vodDate)) vodDate = d;
      if (rel.type === 5 && (!discDate || d < discDate)) discDate = d;
      if ((rel.type === 2 || rel.type === 3) && (!firstTheatrical || d < firstTheatrical)) {
        firstTheatrical = d;
        firstTheatricalCountry = cc;
      }
      if (rel.type >= 2 && rel.type <= 5 && (!firstRel || d < firstRel)) firstRel = d;
    }
  }
  if (!firstRel && /^\d{4}-\d{2}-\d{2}$/.test(String(fallbackRel || "").slice(0, 10))) {
    firstRel = String(fallbackRel).slice(0, 10);
  }
  if (!firstTheatrical && firstRel) firstTheatrical = firstRel;
  return { vodDate, discDate, firstRel, firstTheatrical, firstTheatricalCountry };
}

/** TMDB + OMDb enrichment for a single candidate film */
export async function enrichFilm(film, prevEntry, fetchJSON, { tmdbKey = "", tmdbToken = "", omdbKey = "", today = "" } = {}) {
  const title = String(film.t || "").trim();
  const year = Number(film.y) || 0;
  const imdbInput = String(film.imdb || "").trim();
  const oldIdentity = prevEntry && prevEntry.identity;
  const sameIdentity = !!oldIdentity && norm(oldIdentity.title) === norm(title) &&
    Number(oldIdentity.year || 0) === year && (!imdbInput || oldIdentity.imdb === imdbInput);
  // Legacy cache entries without an identity may belong to a different remake with the same title.
  const entry = sameIdentity ? { ...prevEntry, at: today } : { at: today };
  let tmdbOk = false, omdbOk = false;
  let imdb = imdbInput || String(entry.imdb || "");
  let id = sameIdentity ? Number(entry.tmdbId) || null : null;

  if (tmdbKey || tmdbToken) {
    const q = (p) => "https://api.themoviedb.org/3" + p + (tmdbKey ? (p.includes("?") ? "&" : "?") + "api_key=" + encodeURIComponent(tmdbKey) : "");
    if (!id && imdb) {
      const found = await fetchJSON(q(`/find/${encodeURIComponent(imdb)}?external_source=imdb_id`));
      const hit = ((found && found.movie_results) || []).find((m) => m.id &&
        (!year || !m.release_date || Math.abs(Number(String(m.release_date).slice(0, 4)) - year) <= 1));
      id = hit && hit.id || null;
    }
    // No IMDb ID: title search is permitted only with a known film release year and one unique exact match.
    if (!id && !imdb && year) {
      const sr = await fetchJSON(q(`/search/movie?query=${encodeURIComponent(title)}&year=${year}`));
      const exact = ((sr && sr.results) || []).filter((m) =>
        (norm(m.title) === norm(title) || norm(m.original_title) === norm(title)) &&
        m.release_date && Math.abs(Number(String(m.release_date).slice(0, 4)) - year) <= 1
      );
      if (exact.length === 1) id = exact[0].id || null;
    }
    if (id) {
      const det = await fetchJSON(q(`/movie/${id}?append_to_response=credits,external_ids,release_dates`));
      if (det && det.id === id) {
        const detailImdb = String(det.imdb_id || (det.external_ids && det.external_ids.imdb_id) || "");
        const detailYear = Number(String(det.release_date || "").slice(0, 4));
        const titleMatch = norm(det.title) === norm(title) || norm(det.original_title) === norm(title);
        const imdbMatch = imdb ? detailImdb === imdb : true;
        const yearMatch = !year || !detailYear || Math.abs(detailYear - year) <= 1;
        const searchMatch = imdb || (year && detailYear && Math.abs(detailYear - year) <= 1);
        if (titleMatch && imdbMatch && yearMatch && searchMatch) {
          tmdbOk = true;
          entry.tmdbId = det.id;
          entry.imdb = detailImdb || imdb || "";
          imdb = entry.imdb;
          if (det.original_title) entry.ot = det.original_title;
          if (det.budget) entry.bud = det.budget;
          if (det.revenue) entry.gro = det.revenue;
          if (det.vote_average != null) entry.voteAvg = det.vote_average;
          if (det.vote_count != null) entry.voteCount = det.vote_count;
          if (det.poster_path) entry.img = "https://image.tmdb.org/t/p/w342" + det.poster_path;
          if (Array.isArray(det.production_companies)) entry.companies = det.production_companies.map((c) => c.name).filter(Boolean);
          const crew = (det.credits && det.credits.crew) || [];
          const dirs = crew.filter((c) => c.job === "Director").map((c) => c.name).filter(Boolean);
          const dops = crew.filter((c) => c.job === "Director of Photography" || c.job === "Cinematography").map((c) => c.name).filter(Boolean);
          if (dirs.length) entry.dir = dirs;
          if (dops.length) entry.dop = dops;
          const { vodDate, discDate, firstRel, firstTheatrical, firstTheatricalCountry } = parseTmdbHomeDates(det.release_dates, det.release_date || "");
          if (vodDate) entry.vodDate = vodDate;
          if (discDate) entry.discDate = discDate;
          if (firstRel) entry.firstRel = firstRel;
          if (firstTheatrical) entry.rel = firstTheatrical;
          if (firstTheatricalCountry) entry.relCountry = firstTheatricalCountry;
        }
      }
    }
  }

  if (omdbKey && (imdb || year)) {
    const url = imdb
      ? `https://www.omdbapi.com/?i=${encodeURIComponent(imdb)}&apikey=${encodeURIComponent(omdbKey)}`
      : `https://www.omdbapi.com/?t=${encodeURIComponent(title)}&y=${year}&apikey=${encodeURIComponent(omdbKey)}`;
    const om = await fetchJSON(url);
    const omYear = Number(String(om && om.Year || "").slice(0, 4));
    const identityOK = om && om.Response === "True" &&
      (imdb ? om.imdbID === imdb && (!year || !omYear || Math.abs(omYear - year) <= 1)
        : norm(om.Title) === norm(title) && !!omYear && Math.abs(omYear - year) <= 1);
    if (identityOK) {
      omdbOk = true;
      if (om.imdbID && !entry.imdb) entry.imdb = om.imdbID;
      const rtObj = (om.Ratings || []).find((r) => r.Source === "Rotten Tomatoes");
      if (rtObj && rtObj.Value) { const rv = parseInt(rtObj.Value, 10); if (!Number.isNaN(rv)) entry.rt = rv; }
      if (om.Metascore && om.Metascore !== "N/A") { const mv = parseInt(om.Metascore, 10); if (!Number.isNaN(mv)) entry.mc = mv; }
      if (om.imdbRating && om.imdbRating !== "N/A") entry.imdbRating = parseFloat(om.imdbRating);
      if (om.imdbVotes && om.imdbVotes !== "N/A") entry.imdbVotes = parseInt(String(om.imdbVotes).replace(/,/g, ""), 10);
      if (om.BoxOffice && om.BoxOffice !== "N/A") entry.boxOffice = om.BoxOffice;
    }
  }
  entry.identity = { title, year, imdb: entry.imdb || imdbInput || "", tmdbId: entry.tmdbId || null };
  return { entry, tmdbOk, omdbOk };
}

/** Batch-fetch missing posters from Wikidata (P3383 / P18) and English Wikipedia infoboxes (pageimages) by IMDb ID */
export async function fillWikidataPosters(films, fetchJSON) {
  const need = films.filter((f) => !f.img && f.imdb && /^tt\d+$/.test(f.imdb));
  if (!need.length) return 0;

  let found = 0;
  const byImdb = new Map();
  for (const f of need) {
    if (!byImdb.has(f.imdb)) byImdb.set(f.imdb, []);
    byImdb.get(f.imdb).push(f);
  }
  const ids = [...byImdb.keys()];
  const toCommonsUrl = (raw) => {
    const u = String(raw || "").replace(/^http:\/\//i, "https://");
    if (!u) return "";
    return u.includes("?") ? u : u + "?width=342";
  };

  for (let i = 0; i < ids.length; i += 40) {
    const batch = ids.slice(i, i + 40);
    const values = batch.map((id) => `"${id}"`).join(" ");
    const query = `SELECT ?imdb ?poster ?img ?enTitle WHERE { VALUES ?imdb { ${values} } ?item wdt:P345 ?imdb . OPTIONAL { ?item wdt:P3383 ?poster . } OPTIONAL { ?item wdt:P18 ?img . } OPTIONAL { ?art schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?enTitle . } }`;
    const wd = await fetchJSON("https://query.wikidata.org/sparql?" + new URLSearchParams({ query, format: "json" }), {
      headers: { accept: "application/sparql-results+json" },
    });

    const wpTitleToImdb = new Map();
    for (const row of (wd && wd.results && wd.results.bindings) || []) {
      const imdb = row.imdb && row.imdb.value;
      if (!imdb || !byImdb.has(imdb)) continue;
      const pic = (row.poster && row.poster.value) || (row.img && row.img.value) || "";
      if (pic) {
        const url = toCommonsUrl(pic);
        for (const f of byImdb.get(imdb)) {
          if (!f.img) { f.img = url; found++; }
        }
      } else if (row.enTitle && row.enTitle.value) {
        wpTitleToImdb.set(row.enTitle.value, imdb);
      }
    }

    const wpTitles = [...wpTitleToImdb.keys()].filter((t) => byImdb.get(wpTitleToImdb.get(t)).some((f) => !f.img));
    if (wpTitles.length) {
      const wp = await fetchJSON(
        "https://en.wikipedia.org/w/api.php?" +
          new URLSearchParams({
            action: "query",
            prop: "pageimages",
            piprop: "thumbnail|original",
            pithumbsize: "342",
            redirects: "1",
            format: "json",
            titles: wpTitles.join("|"),
          })
      );
      const q = (wp && wp.query) || {};
      const normMap = new Map();
      for (const n of q.normalized || []) normMap.set(n.to, n.from);
      for (const r of q.redirects || []) normMap.set(r.to, normMap.get(r.from) || r.from);

      for (const pg of Object.values(q.pages || {})) {
        const src = wikiPoster(pg);
        if (!src) continue;
        const origTitle = normMap.get(pg.title) || pg.title;
        const imdb = wpTitleToImdb.get(origTitle) || wpTitleToImdb.get(pg.title);
        if (!imdb || !byImdb.has(imdb)) continue;
        for (const f of byImdb.get(imdb)) {
          if (!f.img) { f.img = src; found++; }
        }
      }
    }
  }
  return found;
}

/** Merge canonical shared film metadata into Home Video records (IMDb ID first, then exact title+year, then unique title+(year±1) for festival-year offset) and update ALL category tags. */
export function applySharedMetadata(films, metadata, wl = { names: [] }) {
  const rows = (metadata && Array.isArray(metadata.films) ? metadata.films : []);
  const byImdb = new Map(), byTitleYear = new Map(), byTitle = new Map(), wi = watchIndex(wl);
  for (const x of rows) {
    const imdb = String(x.im || x.imdb || "");
    const title = norm(x.t || x.title || "");
    const year = Number(x.y || x.year || 0);
    if (imdb && !byImdb.has(imdb)) byImdb.set(imdb, x);
    if (title && year) {
      const key = title + "|" + year;
      if (!byTitleYear.has(key)) byTitleYear.set(key, x);
      else if (byTitleYear.get(key) !== x) byTitleYear.set(key, false);
    }
    if (title) {
      if (!byTitle.has(title)) byTitle.set(title, []);
      byTitle.get(title).push(x);
    }
  }
  const stats = { matched: 0, posters: 0, directors: 0, cinematographers: 0 };
  for (const f of films || []) {
    // Re-match existing DoP entries (fixes diacritic names like Łukasz Żal on retained records)
    syncWatchlistDops(f, wi);

    const filmImdb = String(f.imdb || "");
    const idMatch = filmImdb ? byImdb.get(filmImdb) : null;
    const nt = norm(f.t);
    const fy = Number(f.y || 0);
    const exactMatch = byTitleYear.get(nt + "|" + fy);
    let meta = idMatch || null;
    if (!meta && exactMatch && exactMatch !== false) {
      const candidateImdb = String(exactMatch.im || exactMatch.imdb || "");
      if (!filmImdb || !candidateImdb || candidateImdb === filmImdb) meta = exactMatch;
    }
    // Festival-year offset fallback (e.g. 2025 premiere releasing on VOD in 2026) — only when exact year wasn't ambiguous and ±1 yields one unique record
    if (!meta && exactMatch !== false && fy) {
      const near = (byTitle.get(nt) || []).filter((x) => {
        const xy = Number(x.y || x.year || 0);
        const cim = String(x.im || x.imdb || "");
        return xy && Math.abs(xy - fy) <= 1 && (!filmImdb || !cim || cim === filmImdb);
      });
      if (near.length === 1) meta = near[0];
    }
    if (!meta || meta === false) continue;
    stats.matched++;
    if (!f.imdb && /^tt\d+$/.test(String(meta.im || meta.imdb || ""))) {
      f.imdb = String(meta.im || meta.imdb);
    }
    const metaOt = String(meta.ot || meta.o || "").trim();
    if (!f.ot && metaOt && norm(metaOt) !== norm(f.t)) {
      f.ot = metaOt;
    }
    if (!f.img && /^https?:\/\//i.test(String(meta.img || ""))) {
      f.img = String(meta.img).replace(/^http:\/\//i, "https://");
      stats.posters++;
    }
    const dirs = Array.isArray(meta.dir) ? meta.dir : [];
    const dirByNorm = new Map();
    const putDir = (name) => {
      const s = String(name || "").trim();
      const k = norm(s);
      if (!k) return false;
      const prevN = dirByNorm.get(k);
      if (!prevN) { dirByNorm.set(k, s); return true; }
      if (/[^\x00-\x7F]/.test(s) && !/[^\x00-\x7F]/.test(prevN)) dirByNorm.set(k, s);
      return false;
    };
    for (const name of f.dir || []) putDir(name);
    for (const name of dirs) if (putDir(name)) stats.directors++;
    if (dirByNorm.size) f.dir = [...dirByNorm.values()];
    const dops = Array.isArray(meta.dop) ? meta.dop : [];
    const haveDops = new Set((f.dop || []).map((d) => norm(typeof d === "string" ? d : d && d.n)));
    for (const raw of dops) {
      const name = typeof raw === "string" ? raw : raw && raw.n;
      if (!name || haveDops.has(norm(name))) continue;
      const display = String(name), tracked = wi[norm(display)];
      f.dop = f.dop || [];
      f.dop.push({ n: display, s: tracked ? slug(tracked) : "" });
      haveDops.add(norm(display)); stats.cinematographers++;
    }
    syncWatchlistDops(f, wi);

    // Merge ratings and box office from shared film-metadata.json and update Acclaimed, Box Office & Arthouse tags
    const mergedSig = buildSig(f.sig || {}, meta);
    if (mergedSig) f.sig = mergedSig;
    f.cats = f.cats || [];
    if (acclaimed({ info: f.sig || {}, extra: meta }) && !f.cats.includes("acclaimed")) {
      f.cats.push("acclaimed");
    }
    if (blockbuster({ info: f.sig || {}, extra: meta }) && !f.cats.includes("blockbuster")) {
      f.cats.push("blockbuster");
    }
    const studio = (f.disc && f.disc.studio) || meta.studio || "";
    const on = (f.vod && f.vod.on) || meta.on || "";
    if (arthouse({ studio, on, info: f.sig || {}, extra: meta }) && !f.cats.includes("arthouse")) {
      f.cats.push("arthouse");
    }
  }
  return stats;
}

// Wikidata falls back to the entity ID when a person has no label in the requested language.
export function isUnresolvedCredit(value) {
  return /^Q\d+$/.test(String(typeof value === "string" ? value : value?.n || "").trim());
}

/** Fill missing director and director-of-photography credits from Wikidata, matched by IMDb ID. */
export async function fillWikidataCredits(films, fetchJSON, wl = { names: [] }) {
  const need = (films || []).filter((f) => f.imdb && /^tt\d+$/.test(f.imdb) && (!(f.dir || []).length || !(f.dop || []).length));
  if (!need.length) return { directors: 0, cinematographers: 0 };
  const byImdb = new Map(), wi = watchIndex(wl);
  for (const f of need) {
    if (!byImdb.has(f.imdb)) byImdb.set(f.imdb, []);
    byImdb.get(f.imdb).push(f);
  }
  const ids = [...byImdb.keys()];
  const stats = { directors: 0, cinematographers: 0 };
  for (let i = 0; i < ids.length; i += 35) {
    const values = ids.slice(i, i + 35).map((id) => '"' + id + '"').join(" ");
    const query = `SELECT ?imdb ?directorLabel ?dopLabel WHERE {
      VALUES ?imdb { ${values} }
      ?item wdt:P345 ?imdb .
      OPTIONAL { ?item wdt:P57 ?director . }
      OPTIONAL { ?item wdt:P344 ?dop . }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    }`;
    const wd = await fetchJSON("https://query.wikidata.org/sparql?" + new URLSearchParams({ query, format: "json" }), {
      headers: { accept: "application/sparql-results+json" },
    });
    const dirs = new Map(), dops = new Map();
    for (const row of (wd && wd.results && wd.results.bindings) || []) {
      const imdb = row.imdb && row.imdb.value;
      if (!imdb || !byImdb.has(imdb)) continue;
      const dir = row.directorLabel && row.directorLabel.value;
      const dop = row.dopLabel && row.dopLabel.value;
      if (dir && !isUnresolvedCredit(dir)) { if (!dirs.has(imdb)) dirs.set(imdb, new Set()); dirs.get(imdb).add(dir); }
      if (dop && !isUnresolvedCredit(dop)) { if (!dops.has(imdb)) dops.set(imdb, new Set()); dops.get(imdb).add(dop); }
    }
    for (const imdb of byImdb.keys()) for (const f of byImdb.get(imdb)) {
      const haveDir = new Set((f.dir || []).map(norm));
      for (const name of dirs.get(imdb) || []) if (!haveDir.has(norm(name))) {
        f.dir = f.dir || []; f.dir.push(name); haveDir.add(norm(name)); stats.directors++;
      }
      const haveDop = new Set((f.dop || []).map((d) => norm(typeof d === "string" ? d : d && d.n)));
      for (const name of dops.get(imdb) || []) if (!haveDop.has(norm(name))) {
        const tracked = wi[norm(name)];
        f.dop = f.dop || []; f.dop.push({ n: name, s: tracked ? slug(tracked) : "" });
        haveDop.add(norm(name)); stats.cinematographers++;
      }
      syncWatchlistDops(f, wi);
    }
  }
  return stats;
}

/** Build the catalog from Releases (all 2026+ VOD & Blu-ray titles + notable recent theatrical for Leak tracking) */
export function buildFilms({ releases, fest, wl, pins = [], cache = {}, prev = null, today }) {
  const fi = festIndex(fest), wi = watchIndex(wl), year = +today.slice(0, 4);
  const films = new Map();
  const get = (rawT, y) => { const t = cleanFilmTitle(rawT); const k = keyOf(t, y); if (!films.has(k)) films.set(k, { k, t, y: y || null, dop: [], src: "releases", _raw: {} }); return films.get(k); };
  const dopsOf = (names) => (names || []).map((n) => ({ n, s: wi[norm(n)] ? slug(wi[norm(n)]) : "" }));
  const addDops = (f, names) => { for (const d of dopsOf(names)) if (!f.dop.some((x) => norm(x.n) === norm(d.n))) f.dop.push(d); };

  // 1. #releases: streaming / digital, Blu-ray / 4K, and recent theatrical films (films from MIN_YEAR; older titles out)
  for (const x of (releases && releases.vod) || []) {
    if (!x.t || !(x.y >= MIN_YEAR)) continue;
    const f = get(x.t, x.y);
    if (x.pvod && (!f.pvod || x.pvod < f.pvod)) f.pvod = x.pvod;
    if (x.type === "PVOD" && x.date && (!f.pvod || x.date < f.pvod)) f.pvod = x.date;
    if (!f.vod || x.date < f.vod.date) f.vod = { date: x.date, type: x.type || "", on: x.on || "", u: x.u || "" };
    if (x.th && (!f.th || x.th < f.th)) f.th = x.th;
    if (x.img && !f.img) f.img = x.img;
    if (x.imdb && !f.imdb) f.imdb = x.imdb;
    if (x.bud) f._raw.bud = x.bud;
    if (x.gro) f._raw.gro = x.gro;
    if (x.rt) f._raw.rt = x.rt;
    if (x.mc) f._raw.mc = x.mc;
    if (x.imdbRating || x.ir) f._raw.imdbRating = x.imdbRating || x.ir;
    if (x.imdbVotes || x.iv) f._raw.imdbVotes = x.imdbVotes || x.iv;
    if (x.studio) f._raw.studio = x.studio;
    addDops(f, x.dop);
  }
  for (const x of (releases && releases.disc) || []) {
    if (!x.t || !(x.y >= MIN_YEAR)) continue;
    const f = get(x.t, x.y);
    if (!f.disc || x.date < f.disc.date) f.disc = { date: x.date, fmt: x.fmt || [], ed: x.ed || [], studio: x.studio || "", u: x.u || "" };
    if (x.img && !f.img) f.img = x.img;
    if (x.imdb && !f.imdb) f.imdb = x.imdb;
    if (x.bud && !f._raw.bud) f._raw.bud = x.bud;
    if (x.gro && !f._raw.gro) f._raw.gro = x.gro;
    if (x.rt && !f._raw.rt) f._raw.rt = x.rt;
    if (x.mc && !f._raw.mc) f._raw.mc = x.mc;
    if ((x.imdbRating || x.ir) && !f._raw.imdbRating) f._raw.imdbRating = x.imdbRating || x.ir;
    if ((x.imdbVotes || x.iv) && !f._raw.imdbVotes) f._raw.imdbVotes = x.imdbVotes || x.iv;
    addDops(f, x.dop);
  }
  const thMin = addDays(today, -THEATER_LOOKBACK_DAYS);
  const thMax = addDays(today, PRE_RELEASE_DAYS);
  for (const x of (releases && releases.thr) || []) {
    if (!x.t || !(x.y >= MIN_YEAR)) continue;
    let f = films.get(keyOf(x.t, x.y)) || films.get(keyOf(x.t, x.y - 1)) || films.get(keyOf(x.t, x.y + 1));
    if (!f) {
      if (!x.date || x.date < thMin || x.date > thMax) continue;
      f = get(x.t, x.y);
    }
    if (x.date && (!f.th || x.date < f.th)) f.th = x.date;
    if (x.img && !f.img) f.img = x.img;
    if (x.imdb && !f.imdb) f.imdb = x.imdb;
    addDops(f, x.dop);
  }

  // 2. Festival supplement: line-up films (from MIN_YEAR) with a streaming date not in the calendar
  for (const L of Object.values(fi)) for (const x of L) {
    const info = x.info, y = yearOfInfo(info, x.year);
    if (!(y >= MIN_YEAR) || !(info.svod || info.pvod)) continue;
    if (films.has(keyOf(x.t, y)) || films.has(keyOf(x.t, y - 1)) || films.has(keyOf(x.t, y + 1))) continue;
    const svod = info.svod && (!info.pvod || info.svod <= info.pvod), vd = svod ? info.svod : info.pvod;
    if (!vd || addDays(vd, RETAIN_DAYS) < today) continue;
    const f = get(x.t, y); f.src = "festivals";
    if (info.pvod) f.pvod = info.pvod;
    f.vod = { date: svod ? info.svod : info.pvod, type: svod ? "SVOD" : "PVOD", on: svod ? info.on || "" : "", u: info.wts ? "https://whentostream.com/" + String(info.wts).replace(/^\/+/, "") : "" };
    if (info.th) f.th = info.th;
  }

  // 3. Enrich and tag categories (always include every 2026+ film that has a VOD / Blu-ray date from Releases)
  const pinKeys = new Set(pins.map((p) => (p.imdb ? "imdb:" + p.imdb : keyOf(p.title, p.year))));
  const out = [];
  const rejected = new Set();
  for (const f of films.values()) {
    const extra = (cache && cache[f.k]) || {};
    const ped = pedigree(f.t, f.y, fi, { ot: extra.ot || f.ot || "", imdb: f.imdb || extra.imdb || "" });
    const info = { ...f._raw, ...((ped.hits.find((h) => h.info && (h.info.im || h.info.img || h.info.ir || h.info.rt || h.info.pvod || h.info.svod)) || {}).info || {}) };

    if (extra.imdb) f.imdb = extra.imdb;
    else if (info.im) f.imdb = info.im;

    if (extra.ot) f.ot = extra.ot;
    if (!f.img && (extra.img || info.img)) f.img = extra.img || info.img;
    if (extra.firstRel && (!f.firstRel || extra.firstRel < f.firstRel)) f.firstRel = extra.firstRel;

    if (info.pvod && (!f.pvod || info.pvod < f.pvod)) f.pvod = info.pvod;
    if (extra.vodDate && (extra.vodDate <= today || !f.vod || f.vod.type !== "SVOD")) {
      if (!f.pvod || extra.vodDate < f.pvod) f.pvod = extra.vodDate;
      if (!f.vod) f.vod = { date: extra.vodDate, type: "PVOD", on: "", u: "" };
    }
    f.svodExcl = computeSvodExcl(f, extra);

    const baseDir = (ped.hits.find((h) => (h.info.dir || h.dir || []).length) || {}).info?.dir || (ped.hits[0] && ped.hits[0].dir) || [];
    f.dir = extra.dir && extra.dir.length ? extra.dir : baseDir;
    addDops(f, info.dop);
    addDops(f, extra.dop);
    syncWatchlistDops(f, wi);

    const studio = (f.disc && f.disc.studio) || f._raw.studio || "";
    const on = (f.vod && f.vod.on) || "";
    const cats = new Set(ped.cats);
    if (blockbuster({ info, extra, studio, y: f.y || year, today })) cats.add("blockbuster");
    if (acclaimed({ info, extra })) cats.add("acclaimed");
    if (arthouse({ studio, on, info, extra })) cats.add("arthouse");
    if (f.dop.some((d) => d.s)) cats.add("watchlist_dop");
    if (pinKeys.has(f.k) || (f.imdb && pinKeys.has("imdb:" + f.imdb))) cats.add("pinned");

    const sig = buildSig(info, extra);
    if (sig) f.sig = sig;

    delete f._raw;
    if (!cats.size) {
      rejected.add(f.k);
      continue;
    }
    f.cats = [...cats];
    f.badges = ped.badges.slice(0, 6);
    f.fest = ped.fest;
    f.qualRev = QUALIFY_REV;
    out.push(f);
  }

  // 4. Pins not found in the inputs: listed without dates
  for (const p of pins) {
    const k = keyOf(p.title, p.year);
    if (!p.title || out.some((f) => f.k === k || (p.imdb && f.imdb === p.imdb))) continue;
    out.push({ k, t: p.title, y: p.year || null, imdb: p.imdb || "", dop: [], dir: [], cats: ["pinned"], badges: [], fest: [], src: "manual", qualRev: QUALIFY_REV });
  }
  return retain(out, prev, today, { rejected, cache, enforceQuality: true });
}

/** 12-month sticky retention: resets old verification cache cleanly when VERIFY_REV bumps, drops pre-MIN_YEAR entries, and preserves 2026+ home-release entries */
export function retain(list, prev, today, { rejected = null, cache = null, enforceQuality = false } = {}) {
  const prevBy = new Map();
  for (const p of (prev && prev.films) || []) {
    if (!p) continue;
    const ct = cleanFilmTitle(p.t);
    const ck = keyOf(ct, p.y);
    if (ck && !prevBy.has(ck)) prevBy.set(ck, { ...p, t: ct, k: ck });
  }
  const prevCache = (prev && prev.cache) || {};
  const hasVerifiedIdentity = (film) => {
    const entry = prevCache[film.k] || {}, identity = entry.identity;
    return !!identity && norm(identity.title) === norm(film.t) &&
      Number(identity.year || 0) === Number(film.y || 0) &&
      (!film.imdb || identity.imdb === film.imdb);
  };
  const out = list.map((f) => {
    const p = prevBy.get(f.k);
    const sameRev = Boolean(p && p.verRev === VERIFY_REV);
    const keepVer = Boolean(sameRev || (p && p.tor && p.tor.ok && hasHomeRelease(p)));
    const identityOK = Boolean(p && hasVerifiedIdentity(p));
    const earliestPvod = [f.pvod, p && p.pvod].filter(Boolean).sort()[0] || "";
    const earliestFirstRel = [f.firstRel, p && p.firstRel].filter(Boolean).sort()[0] || "";
    return {
      ...f,
      addedAt: (p && p.addedAt) || today,
      ...(earliestPvod ? { pvod: earliestPvod } : {}),
      ...(earliestFirstRel ? { firstRel: earliestFirstRel } : {}),
      ...(p && p.th && !f.th ? { th: p.th } : {}),
      ...(p && p.rel && !f.rel ? { rel: p.rel } : {}),
      ...(p && p.relCountry && !f.relCountry ? { relCountry: p.relCountry } : {}),
      ...(p && p.jw && !f.jw ? { jw: p.jw } : {}),
      ...(p && p.media && !f.media ? { media: p.media } : {}),
      ...(p && p.season && !f.season ? { season: p.season } : {}),
      ...(identityOK && keepVer && p && p.imdb && !f.imdb ? { imdb: p.imdb } : {}),
      ...(identityOK && p && p.img && !f.img ? { img: p.img } : {}),
      ...(identityOK && p && p.sig && !f.sig ? { sig: p.sig } : {}),
      ...(keepVer && p && p.tor && !f.tor ? { tor: p.tor } : {}),
      ...(keepVer && p && p.sub && !f.sub ? { sub: p.sub } : {}),
      ...(keepVer && p && typeof p.verified === "boolean" && typeof f.verified !== "boolean" ? { verified: p.verified } : {}),
      ...(keepVer && p && p.verAt && !f.verAt ? { verAt: p.verAt } : {}),
      ...(keepVer && p && p.verTs && !f.verTs ? { verTs: p.verTs } : {}),
      ...(keepVer && p && typeof p.verVod === "string" && typeof f.verVod !== "string" ? { verVod: p.verVod } : {}),
      ...(keepVer && p && typeof p.verDisc === "string" && typeof f.verDisc !== "string" ? { verDisc: p.verDisc } : {}),
      ...(keepVer && !f.verRev ? { verRev: VERIFY_REV } : {}),
    };
  });
  const have = new Set(out.map((f) => f.k));
  const haveImdb = new Set(out.map((f) => String(f.imdb || "").toLowerCase()).filter((im) => /^tt\d+$/.test(im)));
  const isCatalogPrev = Boolean(prev && prev.src);
  for (const p of prevBy.values()) {
    if (have.has(p.k)) continue;
    const pim = String(p.imdb || "").toLowerCase();
    if (/^tt\d+$/.test(pim) && haveImdb.has(pim)) continue;
    if (rejected && rejected.has(p.k)) continue;
    if (!(Number(p.y) >= MIN_YEAR) && !(p.cats && p.cats.includes("pinned"))) continue;

    let item = { ...p, kept: 1 };
    if (!hasVerifiedIdentity(p)) {
      // Keep the release/torrent record, but do not retain unverified poster, ratings or credits.
      for (const key of ["img","imdb","sig","dir","dop","ot","bud","gro","rt","mc","imdbRating","imdbVotes","voteAvg","voteCount"]) delete item[key];
    }
    if (enforceQuality) {
      const extra = (cache && cache[p.k]) || {};
      const cats = new Set(item.cats || []);
      const isExempt = [...cats].some((c) => EXEMPT_CATS.has(c));
      if (!isExempt) {
        const floorOk = passesQualityFloor({ info: item.sig || {}, extra });
        if (!floorOk) {
          cats.delete("blockbuster");
          cats.delete("arthouse");
        }
        const checkBoxOffice = isCatalogPrev || Boolean(item.sig || extra.at || (item.disc && item.disc.studio));
        if (cats.has("blockbuster") && checkBoxOffice && !blockbuster({ info: item.sig || {}, extra })) {
          cats.delete("blockbuster");
        }
        item.cats = [...cats];
        if (!item.cats.length) continue;
      }
      item.qualRev = QUALIFY_REV;
    }

    if (item.cats && item.cats.includes("pinned")) { out.push(item); continue; }
    const homeLast = [item.pvod, item.vod && item.vod.date, item.disc && item.disc.date].filter(Boolean).sort().pop();
    if (homeLast) {
      if (addDays(homeLast, RETAIN_DAYS) >= today) out.push(item);
    } else if (item.th && item.tor && item.tor.ok) {
      if (addDays(item.th, RETAIN_DAYS) >= today) out.push(item);
    } else if (item.th) {
      if (addDays(item.th, THEATER_LOOKBACK_DAYS) >= today) out.push(item);
    } else if (item.addedAt && addDays(item.addedAt, RETAIN_DAYS) >= today) {
      out.push(item);
    }
  }
  return out;
}

/** Sort: available films by the date they arrived (newest first), then upcoming by nearest date, then undated */
export function sortFilms(list, today) {
  const nextDate = (f) => [f.pvod, f.vod && f.vod.date, f.disc && f.disc.date].filter((d) => d && d > today).sort()[0] || "";
  return list.slice().sort((a, b) => {
    const A = availDate(a, today), B = availDate(b, today);
    if (A || B) return A && B ? (A < B ? 1 : A > B ? -1 : 0) : A ? -1 : 1;
    const a2 = nextDate(a), b2 = nextDate(b);
    if (a2 || b2) return a2 && b2 ? (a2 < b2 ? -1 : a2 > b2 ? 1 : 0) : a2 ? -1 : 1;
    return a.t.localeCompare(b.t);
  });
}

export function metaOf(list, today) {
  const c = { total: list.length, available: 0, vodReady: 0, discReady: 0, upcoming: 0, byCat: {}, fromReleases: 0, fromFestivals: 0, manual: 0, kept: 0, latestDrop: "" };
  for (const f of list) {
    const s = filmStatus(f, today);
    if (s.state === "available") c.available++; else if (s.state === "upcoming") c.upcoming++;
    if (s.vod === "available") c.vodReady++;
    if (s.disc === "available") c.discReady++;
    for (const k of f.cats || []) c.byCat[k] = (c.byCat[k] || 0) + 1;
    if (f.kept) c.kept++; else if (f.src === "festivals") c.fromFestivals++; else if (f.src === "manual") c.manual++; else c.fromReleases++;
    const a = availDate(f, today); if (a > c.latestDrop) c.latestDrop = a;
  }
  return c;
}

/* ---------- Strict Clean-Torrent (JSON APIs + Web Trackers, No CAM/TS) & EN/VI Subtitle Verification ---------- */

const NEXT_TOKEN_NO_YEAR = /^(?:2160p|4k|1080p|720p|web|webdl|webrip|bluray|bdrip|brrip|remux)$/;

/** Strict Title + Year match: strips leading bracket/site tags, supports AKA dual titles, and requires valid year immediately after title (prevents "Jimmy Kimmel 2026" matching "Jimmy 2026"). */
export function matchesTitleYear(releaseName, title, year, altTitle = "") {
  const nr = norm(cleanReleasePrefix(releaseName));
  if (!nr) return false;
  const titles = [norm(cleanFilmTitle(title)), norm(cleanFilmTitle(altTitle))].filter(Boolean);
  const tokens = nr.split(" ");
  const y = +year;
  const validYears = y ? [String(y - 1), String(y), String(y + 1)] : [];

  for (const nt of titles) {
    if (nr === nt || nr.startsWith(nt + " ")) {
      const titleLen = nt.split(" ").length;
      if (!y) {
        if (!tokens[titleLen] || NEXT_TOKEN_NO_YEAR.test(tokens[titleLen])) return true;
        continue;
      }
      if (validYears.includes(tokens[titleLen])) return true;
    }
    if (y && nr.includes(" aka ")) {
      const escNt = nt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      for (const yr of validYears) {
        const re = new RegExp(`^(?:${escNt} aka [a-z0-9 ]{1,50}|[a-z0-9 ]{1,50} aka ${escNt}) ${yr}\\b`);
        if (re.test(nr)) return true;
      }
    }
  }
  return false;
}

/** Strictly accepts only HD+ clean movie sources (DCP, WEB-DL, WEBRip, BluRay, REMUX); rejects CAM/TS/TC/SCR/PreDVD/bootlegs */
export function evalReleaseQuality(releaseName, filmTitle = "", { imdbMatched = false, isTv = false } = {}) {
  if (!releaseName) return null;
  const tail = stripFilmTitle(releaseName, filmTitle);
  if (REJECT_RELEASE.test(tail)) return null;
  if (!isTv && REJECT_MOVIE_TV_EP.test(tail)) return null;
  const hasSrc = (!isTv && DCP_SOURCE.test(tail)) || CLEAN_SOURCE.test(tail) || SCENE_WEB.test(tail);
  const resM = tail.match(RESOLUTION);
  const isRemux = /\bremux\b/i.test(tail);
  if ((!hasSrc && !imdbMatched) || (!resM && !isRemux)) return null;

  const rawRes = resM ? resM[1].toUpperCase() : "1080P";
  const res = rawRes === "4K" ? "2160p" : rawRes.toLowerCase();
  let tier = "vod", label = hasSrc ? "WEB-DL" : "HD", score = res === "2160p" ? 40 : res === "1080p" ? 30 : 20;
  if (!isTv && DCP_SOURCE.test(tail)) { tier = "dcp"; label = "DCP"; score += 2; }
  else if (isRemux) { tier = "bluray"; label = "REMUX"; score += 110; }
  else if (BLURAY_SRC.test(tail)) { tier = "bluray"; label = "BluRay"; score += 107; }
  else if (/\bweb[\s._-]?rip\b/i.test(tail)) { label = "WEBRip"; score += 3; }
  else if (hasSrc) { score += 5; }
  else { score += 1; }
  const isHc = /\b(?:hc|hardcoded|korsub)\b/i.test(tail);
  if (isHc) score -= 2;
  return { quality: `${res} ${label}${isHc ? " (HC)" : ""}`, tier, score };
}

function explainReleaseReject(releaseName, filmTitle = "", { imdbMatched = false, isTv = false } = {}) {
  if (!releaseName) return "empty_title";
  const tail = stripFilmTitle(releaseName, filmTitle);
  if (REJECT_RELEASE.test(tail) || (!isTv && REJECT_MOVIE_TV_EP.test(tail))) return "reject_release_tag";
  const hasSrc = (!isTv && DCP_SOURCE.test(tail)) || CLEAN_SOURCE.test(tail) || SCENE_WEB.test(tail);
  const resM = tail.match(RESOLUTION);
  const isRemux = /\bremux\b/i.test(tail);
  if (!hasSrc && !imdbMatched) return "no_clean_source";
  if (!resM && !isRemux) return "no_hd_resolution";
  return "quality_rejected";
}

function extractHtmlHint(html) {
  const s = String(html || "");
  const titleM = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(s);
  const magnets = (s.match(/href=["']magnet:\?/gi) || []).length;
  const sampleLinks = [];
  for (const m of s.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1], text = decodeHtml(m[2]).slice(0, 80);
    if (!text || /^\/(?:|search|login|register|about|privacy|terms|dmca|contact|top|trending|recent)/i.test(href)) continue;
    if (/^javascript:/i.test(href)) continue;
    sampleLinks.push({ href: href.slice(0, 100), text });
    if (sampleLinks.length >= 6) break;
  }
  return { pageTitle: titleM ? decodeHtml(titleM[1]).slice(0, 100) : "", magnets, sampleLinks };
}

/* ---------- HTML parsers for the 6 web-search torrent sites ---------- */

function pushHtmlHit(hits, src, title, seeds, sizeBytes, film, { imdbMatched = false, diag = null } = {}) {
  const rec = (reason) => {
    if (diag && diag.length < 15) {
      diag.push({ title, seeds, sizeMB: sizeBytes ? Math.round(sizeBytes / 1e6) : 0, reason });
    }
  };
  if (!title) return;
  if (seeds < 1) { rec("seeds<1"); return; }
  if (sizeBytes > 0 && sizeBytes < MIN_CLEAN_BYTES) { rec("size<300MB"); return; }
  if (!imdbMatched && !matchesTitleYear(title, film.t, film.y, film.ot)) { rec("title_year_mismatch"); return; }
  const q = evalReleaseQuality(title, film.t, { imdbMatched });
  if (q) hits.push({ src, seeds, ...q });
  else rec(explainReleaseReject(title, film.t, { imdbMatched }));
}

export function parseTheRarbg(html, film, { imdbMatched = false, diag = null } = {}) {
  const hits = [];
  const rows = String(html || "").split(/<tr\b/i).slice(1);
  for (const rawRow of rows) {
    const row = rawRow.slice(0, 8000);
    const catM = /<a\b[^>]*href=["'][^"']*\/category:[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(row);
    if (catM && isNonMovieCategory(catM[1])) continue;

    const aM = /<a\b([^>]*href=["'](?:https?:\/\/therarbg\.com)?\/post-detail\/[^"']+["'][^>]*)>([\s\S]*?)<\/a>/i.exec(row);
    if (!aM) continue;
    const title = extractTitleFromAnchor(aM[1], aM[2]);
    if (!title) continue;

    let seeds = 0;
    const seedM = /<td\b[^>]*style=["'][^"']*color\s*:\s*(?:green|#0|#16a34a)[^"']*["'][^>]*>\s*([\d,]+)/i.exec(row);
    if (seedM) {
      seeds = toInt(seedM[1]);
    } else {
      const tds = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => decodeHtml(m[1]));
      const numTds = tds.filter((t) => /^\d[\d,]*$/.test(t));
      if (numTds.length >= 2) seeds = toInt(numTds[numTds.length - 2]);
      else if (numTds.length === 1) seeds = toInt(numTds[0]);
    }
    const sizeBytes = parseSizeBytes(row);
    pushHtmlHit(hits, "TheRARBG", title, seeds, sizeBytes, film, { imdbMatched, diag });
  }
  return hits;
}

export function parseExtTo(html, film, { diag = null } = {}) {
  const hits = [];
  const rows = String(html || "").split(/<tr\b/i).slice(1);
  for (const rawRow of rows) {
    const row = rawRow.slice(0, 8000);
    const catM = /<(?:a|td|span)\b[^>]*class=["'][^"']*(?:cat|category)[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|td|span)>/i.exec(row)
      || /<a\b[^>]*href=["'][^"']*\/(?:category|browse)\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(row);
    if (catM && isNonMovieCategory(catM[1])) continue;

    const aM = /<a\b([^>]*href=["'](?:https?:\/\/ext\.to)?\/[^"'#?]*-\d+\/?["'][^>]*)>([\s\S]*?)<\/a>/i.exec(row)
      || /<a\b([^>]*class=["'][^"']*(?:torrent-title|torrent-name|title)[^"']*["'][^>]*)>([\s\S]*?)<\/a>/i.exec(row);
    if (!aM) continue;
    const title = extractTitleFromAnchor(aM[1], aM[2]);
    if (!title) continue;

    const seedM = /title=["']Seeders["'][^>]*>[\s\S]{0,80}?([\d,]+)/i.exec(row)
      || /<td\b[^>]*class=["'][^"']*seed[^"']*["'][^>]*>\s*(?:<[^>]+>\s*)*([\d,]+)/i.exec(row)
      || /<span\b[^>]*class=["'][^"']*(?:text-success|seed)[^"']*["'][^>]*>\s*([\d,]+)/i.exec(row);
    const seeds = seedM ? toInt(seedM[1]) : 0;
    const sizeBytes = parseSizeBytes(row);
    pushHtmlHit(hits, "EXT.to", title, seeds, sizeBytes, film, { diag });
  }
  return hits;
}

export function parseUindex(html, film, { diag = null } = {}) {
  const hits = [];
  const rows = String(html || "").split(/<tr\b/i).slice(1);
  for (const rawRow of rows) {
    const row = rawRow.slice(0, 8000);
    const catM = /<a\b[^>]*href=["'][^"']*[?&]c=\d+[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(row);
    if (catM && isNonMovieCategory(catM[1])) continue;

    const aM = /<a\b([^>]*href=["'](?:https?:\/\/uindex\.org)?\/?details\.php\?id=\d+[^"']*["'][^>]*)>([\s\S]*?)<\/a>/i.exec(row);
    if (!aM) continue;
    const title = extractTitleFromAnchor(aM[1], aM[2]);
    if (!title) continue;

    let seeds = 0;
    const seedM = /<td\b[^>]*class=["'][^"']*(?:seed|\bg\b)[^"']*["'][^>]*>\s*(?:<[^>]+>\s*)*([\d,]+)/i.exec(row)
      || /<span\b[^>]*class=["'][^"']*(?:seed|\bg\b)[^"']*["'][^>]*>\s*([\d,]+)/i.exec(row);
    if (seedM) {
      seeds = toInt(seedM[1]);
    } else {
      const tds = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => decodeHtml(m[1]));
      const numTds = tds.filter((t) => /^\d[\d,]*$/.test(t));
      if (numTds.length >= 2) seeds = toInt(numTds[numTds.length - 2]);
      else if (numTds.length === 1) seeds = toInt(numTds[0]);
    }
    const sizeBytes = parseSizeBytes(row);
    pushHtmlHit(hits, "UIndex", title, seeds, sizeBytes, film, { diag });
  }
  return hits;
}

export function parseBt4g(html, film, { diag = null } = {}) {
  const s = String(html || "");
  const hits = [];
  let blocks = s.split(/<div\b[^>]*class=["'][^"']*result-item[^"']*["'][^>]*>/i).slice(1);
  if (!blocks.length) {
    blocks = [...s.matchAll(/href=["'][^"']*\/magnet\/[a-z0-9]+/gi)].map((m) => s.slice(Math.max(0, m.index - 120), m.index + 2500));
  }
  for (const rawBlock of blocks) {
    const block = rawBlock.slice(0, 4000);
    const aM = /<a\b([^>]*href=["'][^"']*\/magnet\/[a-z0-9]+[^"']*["'][^>]*)>([\s\S]*?)<\/a>/i.exec(block);
    if (!aM) continue;
    const title = extractTitleFromAnchor(aM[1], aM[2]);
    if (!title) continue;

    const seedM = /\bid=["']seeders["'][^>]*>\s*([\d,]+)/i.exec(block)
      || /\bseed(?:er)?s?[:\s]+(?:<[^>]+>\s*)*([\d,]+)/i.exec(block)
      || /<b\b[^>]*class=["'][^"']*cpill[^"']*["'][^>]*>\s*([\d,]+)/i.exec(block);
    const seeds = seedM ? toInt(seedM[1]) : 0;
    const sizeM = /\b(?:file\s*)?size[:\s]+(?:<[^>]+>\s*)*([\d.,]+\s*(?:GiB|MiB|KiB|GB|MB|KB))/i.exec(block);
    const sizeBytes = parseSizeBytes(sizeM ? sizeM[1] : block);
    pushHtmlHit(hits, "BT4G", title, seeds, sizeBytes, film, { diag });
  }
  return hits;
}

function extractBitsearchSeeders(block) {
  const seedM = /data-swarm-field=["']seeders["'][^>]*>\s*([\d,]+)/i.exec(block)
    || /alt=["']Seeders["'][^>]*>[\s\S]{0,140}?([\d,]+)/i.exec(block)
    || /title=["']Seeders["'][^>]*>[\s\S]{0,140}?([\d,]+)/i.exec(block)
    || /aria-label=["'][^"']*seeders?[^"']*["'][^>]*>[\s\S]{0,80}?([\d,]+)/i.exec(block)
    || /\bseed(?:er)?s?[:\s]+(?:<[^>]+>\s*)*([\d,]+)/i.exec(block)
    || /(?:text-green-\d+|text-emerald-\d+|color\s*:\s*#?(?:0f0|16a34a|22c55e|4ade80))[^>]*>(?:[\s\S]{0,200}?>)?\s*([\d,]+)\s*</i.exec(block);
  return seedM ? toInt(seedM[1]) : 0;
}

export function parseBitsearch(html, film, { diag = null } = {}) {
  const s = String(html || "");
  const hits = [];
  const seen = new Set();
  const detailRe = /<a\b([^>]*href=["'](?:https?:\/\/(?:www\.)?bitsearch\.eu)?\/(?:torrents?|info)\/[^"'#?]+["'][^>]*)>([\s\S]*?)<\/a>/i;

  let blocks = s.split(/<li\b[^>]*class=["'][^"']*search-result[^"']*["'][^>]*>/i).slice(1);
  if (!blocks.length) {
    blocks = [...s.matchAll(/<a\b[^>]*href=["'](?:https?:\/\/(?:www\.)?bitsearch\.eu)?\/(?:torrents?|info)\/[^"'#?]+["']/gi)]
      .map((m) => s.slice(Math.max(0, m.index - 200), m.index + 3200));
  }
  for (const rawBlock of blocks) {
    const block = rawBlock.slice(0, 4200);
    const catM = /<a\b[^>]*class=["'][^"']*category[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(block)
      || /<span\b[^>]*class=["'][^"']*category[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(block);
    if (catM && isNonMovieCategory(catM[1])) continue;

    const aM = detailRe.exec(block);
    if (!aM) continue;
    const title = extractTitleFromAnchor(aM[1], aM[2]);
    if (!title || seen.has(title)) continue;
    seen.add(title);

    const seeds = extractBitsearchSeeders(block);
    const sizeBytes = parseSizeBytes(block);
    pushHtmlHit(hits, "BitSearch", title, seeds, sizeBytes, film, { diag });
  }

  // Fallback for redesigned BitSearch pages where titles live in magnet:?xt=urn:btih:...&dn=... links
  if (!hits.length && !seen.size) {
    for (const m of s.matchAll(/href=["'](magnet:\?[^"']+)["']/gi)) {
      const mag = decodeHtml(m[1]);
      const dnM = /(?:^|[?&])dn=([^&]+)/i.exec(mag);
      if (!dnM) continue;
      let title = "";
      try { title = decodeURIComponent(dnM[1].replace(/\+/g, " ")).trim(); } catch { title = dnM[1].replace(/\+/g, " ").trim(); }
      if (!title || seen.has(title)) continue;
      seen.add(title);

      const block = s.slice(Math.max(0, m.index - 2200), m.index + 1200);
      const seeds = extractBitsearchSeeders(block);
      const sizeBytes = parseSizeBytes(block);
      pushHtmlHit(hits, "BitSearch", title, seeds, sizeBytes, film, { diag });
    }
  }
  return hits;
}

export function parse1337x(html, film, { diag = null } = {}) {
  const hits = [];
  const rows = String(html || "").split(/<tr\b/i).slice(1);
  for (const rawRow of rows) {
    const row = rawRow.slice(0, 8000);
    const aM = /<a\b([^>]*href=["'](?:https?:\/\/1337x\.to)?\/torrent\/\d+\/[^"']+["'][^>]*)>([\s\S]*?)<\/a>/i.exec(row);
    if (!aM) continue;
    const title = extractTitleFromAnchor(aM[1], aM[2]);
    if (!title) continue;

    const seedM = /<td\b[^>]*class=["'][^"']*seeds[^"']*["'][^>]*>\s*([\d,]+)/i.exec(row);
    const seeds = seedM ? toInt(seedM[1]) : 0;
    const sizeM = /<td\b[^>]*class=["'][^"']*size[^"']*["'][^>]*>([\s\S]*?)<\/td>/i.exec(row);
    const sizeBytes = parseSizeBytes(sizeM ? decodeHtml(sizeM[1]) : row);
    pushHtmlHit(hits, "1337x", title, seeds, sizeBytes, film, { diag });
  }
  return hits;
}

/** Resolve exact movie IMDb tt-ID (zero API key) via IMDb Suggest JSON, with Wikidata P345 fallback */
export async function resolveImdbId(film, fetchJSON) {
  if (film.imdb && /^tt\d+$/.test(film.imdb)) return film.imdb;
  const y = +film.y;
  const isMovie = (item) => item && (item.qid === "movie" || item.qid === "tvMovie" || item.q === "feature");
  const titles = [norm(film.t), norm(film.ot)].filter(Boolean);
  const baseSlug = norm(film.t).replace(/\s+/g, "_");
  if (!baseSlug) return "";

  const queries = y ? [`${baseSlug}_${y}`, baseSlug] : [baseSlug];
  for (const qSlug of queries) {
    const first = /^[a-z0-9]/.test(qSlug) ? qSlug[0] : "x";
    const data = await fetchJSON(`https://v3.sg.media-imdb.com/suggestion/${first}/${encodeURIComponent(qSlug)}.json`);
    const list = (data && data.d) || [];
    const exact = list.find(
      (it) =>
        /^tt\d+$/.test(it.id || "") &&
        isMovie(it) &&
        titles.includes(norm(it.l)) &&
        (!y || (it.y && Math.abs(+it.y - y) <= 1))
    );
    if (exact) return exact.id;
  }

  // Fallback: Wikidata exact film entity (Q11424 / Q506240) → IMDb ID (P345)
  const lit = '"' + String(film.t || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"@en';
  const sparql = `SELECT ?imdb ?y WHERE { VALUES ?type { wd:Q11424 wd:Q506240 } ?f wdt:P31 ?type ; rdfs:label ${lit} ; wdt:P345 ?imdb . FILTER(STRSTARTS(?imdb, "tt")) OPTIONAL { ?f wdt:P577 ?d . BIND(YEAR(?d) AS ?y) } } LIMIT 5`;
  const wd = await fetchJSON("https://query.wikidata.org/sparql?" + new URLSearchParams({ query: sparql, format: "json" }), {
    headers: { accept: "application/sparql-results+json" },
  });
  for (const row of (wd && wd.results && wd.results.bindings) || []) {
    const id = row.imdb && row.imdb.value;
    const ry = row.y ? +row.y.value : 0;
    if (id && /^tt\d+$/.test(id) && (!y || !ry || Math.abs(ry - y) <= 1)) return id;
  }
  return "";
}

// Normalize public Atom entries to the same minimal fields as Reddit JSON.
export function sceneAtom(xml) {
  if (typeof xml !== "string" || !/<feed\b/i.test(xml)) return null;
  const children = [];
  for (const [, entry] of xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
    const title = entry.match(/<title\b[^>]*>([^<]+)<\/title>/i)?.[1];
    const published = entry.match(/<published>([^<]+)<\/published>/i)?.[1] ||
      entry.match(/<updated>([^<]+)<\/updated>/i)?.[1];
    if (title && Number.isFinite(Date.parse(published))) {
      children.push({ data: { title: decodeEntities(title.trim()), created_utc: Date.parse(published) / 1000 } });
    }
    if (children.length >= 100) break;
  }
  return children.length ? { data: { children } } : null;
}

// The public listing also exposes titles and timestamps on individual post elements.
export function sceneListing(html) {
  if (typeof html !== "string") return null;
  const children = [];
  for (const [tag] of html.matchAll(/<shreddit-post\b[^>]*>/gi)) {
    const title = tag.match(/\spost-title="([^"]+)"/i)?.[1];
    const created = tag.match(/\screated-timestamp="([^"]+)"/i)?.[1];
    if (!/\s(?:subreddit-prefixed-name="r\/SceneReleases"|permalink="\/r\/SceneReleases\/comments\/)/i.test(tag)) continue;
    if (title && Number.isFinite(Date.parse(created))) {
      children.push({ data: { title: decodeEntities(title.trim()), created_utc: Date.parse(created) / 1000 } });
    }
    if (children.length >= 100) break;
  }
  return children.length ? { data: { children } } : null;
}

// Reddit is a discovery signal only. Never trust a post as a tracker hit.
export function sceneSignals(feed, films, nowMs = Date.now()) {
  const signals = new Set();
  const posts = feed?.data?.children;
  if (!Array.isArray(posts)) return signals;
  for (const row of posts.slice(0, 100)) {
    const post = row?.data;
    const ts = Number(post?.created_utc) * 1000;
    if (!Number.isFinite(ts) || ts > nowMs || nowMs - ts > 7 * 864e5 ||
        typeof post.title !== "string" || post.title.length > 300 || post.link_flair_text === "TV") continue;
    const name = norm(cleanReleasePrefix(post.title));
    for (const f of films) {
      if (f.media === "tv" || f.tor?.ok || !f.y || ts <= (Date.parse(f.verTs) || 0)) continue;
      const title = [f.t, f.ot].find(t => t && name.startsWith(norm(cleanFilmTitle(t)) + " " + f.y + " "));
      if (title && evalReleaseQuality(post.title, title)) signals.add(f);
    }
  }
  return signals;
}

/** True during theatrical tracking or when any home release date (PVOD, VOD, or Disc) falls within [today - 7d, today + 2d] */
export function isInHotWindow(f, today) {
  if (!f || !today) return false;
  if (inTheaters(f, today)) return true;
  const dates = [pvodDateOf(f), f.vod && f.vod.date, f.disc && f.disc.date]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || "")));
  return dates.some((d) => {
    const diff = dayDiff(d, today);
    return diff >= -HOT_WINDOW_PAST_DAYS && diff <= HOT_WINDOW_FUTURE_DAYS;
  });
}

/** Verification priority (0 = highest): hot-window unverified -> released unverified -> upcoming unverified -> verified upgrade */
export function verifyPriority(f, today) {
  if (f && f.tor && f.tor.ok) return 3;
  if (isInHotWindow(f, today)) return 0;
  if (availDate(f, today)) return 1;
  return 2;
}

/** Check EVERY film in the Torrent catalog:
 *  - Unverified films in the hot release window ([today - 7d, today + 2d]) re-check every 3 hours (or immediately on release-date change).
 *  - Unverified films outside the hot window re-check once daily (or immediately if a recorded vod/disc date changes).
 *  - Verified films re-check every 3d until BluRay + EN + VI, then every 14d. */
export function isDueVerify(f, today, force = false, nowMs = Date.now()) {
  if (force || !f.verAt || f.verRev !== VERIFY_REV) return true;
  if (!f.tor || !f.tor.ok) {
    const curVod = (f.vod && f.vod.date) || "";
    const curDisc = (f.disc && f.disc.date) || "";
    const vodChanged = typeof f.verVod === "string" && f.verVod !== curVod;
    const discChanged = typeof f.verDisc === "string" && f.verDisc !== curDisc;
    if (vodChanged || discChanged) return true;
    if (isInHotWindow(f, today)) {
      const ts = f.verTs ? Date.parse(f.verTs) : NaN;
      if (!Number.isFinite(ts)) return true;
      // A delayed Actions start must not skip the following three-hour slot.
      if (inTheaters(f, today)) return Math.floor(nowMs / HOT_VERIFY_INTERVAL_MS) > Math.floor(ts / HOT_VERIFY_INTERVAL_MS);
      return nowMs - ts >= HOT_VERIFY_INTERVAL_MS;
    }
    return f.verAt < today;
  }
  const upgradeNeeded = f.tor.tier !== "bluray" || !(f.sub && f.sub.en && f.sub.vi);
  const intervalDays = upgradeNeeded ? 3 : 14;
  return Date.parse(f.verAt) <= Date.parse(today) - intervalDays * 864e5;
}

/** Verify clean HD+ torrent availability across JSON APIs + web trackers (IMDb-first with strict Title+Year / original-title fallbacks) */
export async function verifyTorrent(film, fetchJSON, { fetchText = null, siteState = null, dcpOnly = false } = {}) {
  const imdb = film && film.imdb && /^tt\d+$/.test(film.imdb) ? film.imdb : "";
  const titleOnly = cleanFilmTitle(film && film.t);
  const query = `${titleOnly}${film.y ? " " + film.y : ""}`.trim();
  const multiWord = norm(titleOnly).split(/\s+/).filter(Boolean).length >= 2;
  const prevYearQuery = film && film.y && multiWord ? `${titleOnly} ${film.y - 1}`.trim() : "";
  const altTitle = cleanFilmTitle(film && film.ot);
  const altQuery = altTitle && norm(altTitle) !== norm(titleOnly) ? `${altTitle}${film.y ? " " + film.y : ""}`.trim() : "";
  const altMultiWord = norm(altTitle).split(/\s+/).filter(Boolean).length >= 2;
  const altPrevYearQuery = altTitle && film && film.y && altMultiWord && norm(altTitle) !== norm(titleOnly) ? `${altTitle} ${film.y - 1}`.trim() : "";
  const encImdb = encodeURIComponent(imdb);
  const encQ = encodeURIComponent(query);

  const collectTpbItems = (data, { byImdb }) => {
    const found = [];
    for (const item of data) {
      if (!item || item.id === "0") continue;
      if (byImdb) {
        if (item.imdb !== imdb) continue;
      } else {
        if (imdb && item.imdb && item.imdb !== imdb) continue;
        if (!matchesTitleYear(item.name, film.t, film.y, film.ot)) continue;
      }
      if (TPB_TV_CATS.has(String(item.category || ""))) continue;
      const sizeBytes = +item.size || 0;
      if (sizeBytes > 0 && sizeBytes < MIN_CLEAN_BYTES) continue;
      const seeds = +item.seeders || 0;
      if (seeds < 1) continue;
      const q = evalReleaseQuality(item.name, film.t, { imdbMatched: byImdb });
      if (q) found.push({ src: "The Pirate Bay", seeds, ...q });
    }
    return found;
  };

  const runTpb = async () => {
    if ((!imdb && !query) || (siteState && siteState["The Pirate Bay"] && siteState["The Pirate Bay"].tripped)) return [];
    let anyOk = false;
    const found = [];
    if (imdb) {
      const data = await fetchJSON(`https://apibay.org/q.php?q=${encImdb}`);
      if (Array.isArray(data)) {
        anyOk = true;
        found.push(...collectTpbItems(data, { byImdb: true }));
      }
    }
    if (!found.length && query) {
      const data = await fetchJSON(`https://apibay.org/q.php?q=${encQ}&cat=200`);
      if (Array.isArray(data)) {
        anyOk = true;
        found.push(...collectTpbItems(data, { byImdb: false }));
      }
    }
    if (!found.length && altQuery) {
      const data = await fetchJSON(`https://apibay.org/q.php?q=${encodeURIComponent(altQuery)}&cat=200`);
      if (Array.isArray(data)) {
        anyOk = true;
        found.push(...collectTpbItems(data, { byImdb: false }));
      }
    }
    recordSite(siteState, "The Pirate Bay", anyOk ? "ok" : "err", found.length);
    return found;
  };

  const isTv = Boolean(film && film.media === "tv");
  const queryKnabenOnce = async (qStr) => {
    const data = await fetchJSON("https://api.knaben.org/v1", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: qStr, search_field: "title", categories: [isTv ? 2000000 : 3000000], size: 50, order_by: "seeders", order_direction: "desc", hide_unsafe: false, hide_xxx: true }),
    });
    if (!data || !Array.isArray(data.hits)) return null;
    const found = [];
    for (const h of data.hits) {
      const cats = Array.isArray(h && h.category) ? h.category.join(" ") : String((h && h.category) || "");
      if (!isTv && cats && isNonMovieCategory(cats)) continue;
      const sizeBytes = +((h && h.bytes) || 0);
      if (sizeBytes > 0 && sizeBytes < MIN_CLEAN_BYTES) continue;
      const seeds = Math.max(+(h && h.seeders) || 0, +(h && h.liveSeeders) || 0);
      if (seeds < 1 || !matchesTitleYear(h.title, film.t, film.y, film.ot)) continue;
      const q = evalReleaseQuality(h.title, film.t, { isTv });
      if (q) found.push({ src: "Knaben", seeds, ...q });
    }
    return found;
  };

  const runKnaben = async () => {
    if (!query || (siteState && siteState["Knaben"] && siteState["Knaben"].tripped)) return [];
    let anyOk = false;
    const found = [];
    const queries = [...new Set([query, prevYearQuery, altQuery, altPrevYearQuery, titleOnly && titleOnly !== query ? titleOnly : ""].filter(Boolean))];
    for (const qStr of queries) {
      const res = await queryKnabenOnce(qStr);
      if (res !== null) { anyOk = true; found.push(...res); }
      if (found.length) break;
    }
    recordSite(siteState, "Knaben", anyOk ? "ok" : "err", found.length);
    return found;
  };

  const runTorrentsCsv = async () => {
    if (!query || (siteState && siteState["Torrents-CSV"] && siteState["Torrents-CSV"].tripped)) return [];
    let anyOk = false;
    const found = [];
    const queries = [...new Set([query, prevYearQuery, altQuery, altPrevYearQuery].filter(Boolean))];
    for (const qStr of queries) {
      const data = await fetchJSON(`https://torrents-csv.com/service/search?q=${encodeURIComponent(qStr)}&size=30`);
      const list = Array.isArray(data) ? data : (data && Array.isArray(data.torrents) ? data.torrents : null);
      if (!list) continue;
      anyOk = true;
      for (const t of list) {
        const name = (t && (t.name || t.title)) || "";
        const sizeBytes = +((t && (t.size_bytes ?? t.size)) || 0);
        const seeds = +((t && t.seeders) || 0);
        if (seeds < 1 || (sizeBytes > 0 && sizeBytes < MIN_CLEAN_BYTES)) continue;
        if (!matchesTitleYear(name, film.t, film.y, film.ot)) continue;
        const q = evalReleaseQuality(name, film.t);
        if (q) found.push({ src: "Torrents-CSV", seeds, ...q });
      }
      if (found.length) break;
    }
    recordSite(siteState, "Torrents-CSV", anyOk ? "ok" : "err", found.length);
    return found;
  };

  const runSolidTorrents = async () => {
    if (!query || (siteState && siteState["SolidTorrents"] && siteState["SolidTorrents"].tripped)) return [];
    let anyOk = false;
    const found = [];
    const queries = [...new Set([query, prevYearQuery, altQuery, altPrevYearQuery].filter(Boolean))];
    for (const qStr of queries) {
      const data = await fetchJSON(`https://solidtorrents.to/api/v1/search?q=${encodeURIComponent(qStr)}&category=Video&sort=seeders`);
      const list = data && Array.isArray(data.results) ? data.results : null;
      if (!list) continue;
      anyOk = true;
      for (const t of list) {
        const name = (t && t.title) || "";
        const cat = String((t && t.category) || "");
        if (cat && isNonMovieCategory(cat)) continue;
        const sizeBytes = +((t && t.size) || 0);
        const seeds = +((t && ((t.swarm && t.swarm.seeders) ?? t.seeders)) || 0);
        if (seeds < 1 || (sizeBytes > 0 && sizeBytes < MIN_CLEAN_BYTES)) continue;
        if (!matchesTitleYear(name, film.t, film.y, film.ot)) continue;
        const q = evalReleaseQuality(name, film.t);
        if (q) found.push({ src: "SolidTorrents", seeds, ...q });
      }
      if (found.length) break;
    }
    recordSite(siteState, "SolidTorrents", anyOk ? "ok" : "err", found.length);
    return found;
  };

  const fetchHtmlOnce = async (url) => {
    let res = null;
    try { res = await fetchText(url); } catch { res = { ok: false, status: 0, text: "", blocked: false, err: true }; }
    if (typeof res === "string") res = { ok: true, status: 200, text: res, blocked: isCfOrBlockHtml(res), err: false };
    const blocked = Boolean(!res || res.blocked || isCfOrBlockHtml(res.text));
    return { res, blocked };
  };

  const runHtml = async (siteName, url, parser, fallback = null) => {
    if (!fetchText || (!query && !imdb) || (siteState && siteState[siteName] && siteState[siteName].tripped)) return [];
    const { res, blocked } = await fetchHtmlOnce(url);
    if (blocked) { recordSite(siteState, siteName, "blocked"); return []; }
    let anyOk = Boolean(res && res.ok && res.text);
    let found = anyOk ? parser(res.text, film) : [];
    if (!found.length && fallback && fallback.url && fallback.url !== url) {
      const fb = await fetchHtmlOnce(fallback.url);
      if (fb.blocked) {
        if (!anyOk) recordSite(siteState, siteName, "blocked");
        else recordSite(siteState, siteName, "ok", 0);
        return [];
      }
      if (fb.res && fb.res.ok && fb.res.text) {
        anyOk = true;
        found = fallback.parser(fb.res.text, film);
      }
    }
    recordSite(siteState, siteName, anyOk ? "ok" : "err", found.length);
    return found;
  };

  const extUrl = imdb ? `https://ext.to/browse/?imdb_id=${encImdb}` : `https://ext.to/browse/?q=${encQ}`;
  const extFallback = imdb && query ? { url: `https://ext.to/browse/?q=${encQ}`, parser: parseExtTo } : null;
  const trbUrl = imdb ? `https://therarbg.com/get-posts/keywords:${encImdb}/` : `https://therarbg.com/get-posts/keywords:${encQ}/`;
  const trbFallback = imdb && query ? { url: `https://therarbg.com/get-posts/keywords:${encQ}/`, parser: (html, f) => parseTheRarbg(html, f, { imdbMatched: false }) } : null;

  const groups = await Promise.all([
    runTpb(),
    runHtml("TheRARBG", trbUrl, (html, f) => parseTheRarbg(html, f, { imdbMatched: Boolean(imdb) }), trbFallback),
    runKnaben(),
    runTorrentsCsv(),
    runSolidTorrents(),
    runHtml("EXT.to", extUrl, parseExtTo, extFallback),
    runHtml("UIndex", `https://uindex.org/search.php?search=${encQ}&c=0`, parseUindex),
    runHtml("BT4G", `https://bt4gprx.com/search?q=${encQ}&category=movie`, parseBt4g),
    runHtml("BitSearch", `https://bitsearch.eu/search?q=${encQ}&sort=seeders`, parseBitsearch, prevYearQuery ? `https://bitsearch.eu/search?q=${encodeURIComponent(prevYearQuery)}&sort=seeders` : null),
    runHtml("1337x", `https://1337x.to/category-search/${encQ}/Movies/1/`, parse1337x),
  ]);

  const hits = groups.flat().filter(hit => !dcpOnly || hit.tier === "dcp");
  if (!hits.length) return { ok: false, best: "", tier: "", seeds: 0, src: [] };
  hits.sort((a, b) => (b.tier === "bluray" ? 1 : 0) - (a.tier === "bluray" ? 1 : 0) || b.score - a.score || b.seeds - a.seeds);
  return {
    ok: true,
    best: hits[0].quality,
    tier: hits[0].tier,
    seeds: Math.max(...hits.map((h) => h.seeds)),
    src: [...new Set(hits.map((h) => h.src))],
  };
}

/** Diagnostic probe across all 10 backend verifiers (including fallbacks and HTML hints) for a single film */
export async function diagnoseTorrent(film, fetchJSON, { fetchText = null, fetchJSONRaw = null } = {}) {
  const imdb = film && film.imdb && /^tt\d+$/.test(film.imdb) ? film.imdb : "";
  const titleOnly = cleanFilmTitle(film && film.t);
  const query = `${titleOnly}${film.y ? " " + film.y : ""}`.trim();
  const multiWord = norm(titleOnly).split(/\s+/).filter(Boolean).length >= 2;
  const prevYearQuery = film && film.y && multiWord ? `${titleOnly} ${film.y - 1}`.trim() : "";
  const altTitle = cleanFilmTitle(film && film.ot);
  const altQuery = altTitle && norm(altTitle) !== norm(titleOnly) ? `${altTitle}${film.y ? " " + film.y : ""}`.trim() : "";
  const altMultiWord = norm(altTitle).split(/\s+/).filter(Boolean).length >= 2;
  const altPrevYearQuery = altTitle && film && film.y && altMultiWord && norm(altTitle) !== norm(titleOnly) ? `${altTitle} ${film.y - 1}`.trim() : "";
  const encImdb = encodeURIComponent(imdb);
  const encQ = encodeURIComponent(query);

  const getJson = async (url, opts) => {
    if (fetchJSONRaw) return await fetchJSONRaw(url, opts);
    try {
      const data = await fetchJSON(url, opts);
      return { ok: data != null, status: data != null ? 200 : 0, blocked: false, err: data == null, data };
    } catch (e) {
      return { ok: false, status: 0, blocked: false, err: true, data: null, error: String(e && e.message || e) };
    }
  };

  const inspectTpb = (data, { byImdb }, hits, rejected) => {
    for (const item of data) {
      if (!item || item.id === "0") continue;
      const sizeBytes = +item.size || 0;
      const seeds = +item.seeders || 0;
      const pushRej = (reason) => { if (rejected.length < 15) rejected.push({ title: item.name || "", seeds, sizeMB: Math.round(sizeBytes / 1e6), reason }); };
      if (byImdb) {
        if (item.imdb !== imdb) { pushRej("imdb_mismatch"); continue; }
      } else {
        if (imdb && item.imdb && item.imdb !== imdb) { pushRej("imdb_mismatch"); continue; }
        if (!matchesTitleYear(item.name, film.t, film.y, film.ot)) { pushRej("title_year_mismatch"); continue; }
      }
      if (TPB_TV_CATS.has(String(item.category || ""))) { pushRej("tv_category"); continue; }
      if (sizeBytes > 0 && sizeBytes < MIN_CLEAN_BYTES) { pushRej("size<300MB"); continue; }
      if (seeds < 1) { pushRej("seeds<1"); continue; }
      const q = evalReleaseQuality(item.name, film.t, { imdbMatched: byImdb });
      if (q) hits.push({ src: "The Pirate Bay", title: item.name, seeds, ...q });
      else pushRej(explainReleaseReject(item.name, film.t, { imdbMatched: byImdb }));
    }
  };

  const diagTpb = async () => {
    if (!imdb && !query) return { site: "The Pirate Bay", skipped: "no_imdb_or_query", hits: [], rejected: [] };
    const hits = [], rejected = [], urls = [];
    let status = 0, blocked = false, rawCount = 0, anyOk = false;
    if (imdb) {
      const u = `https://apibay.org/q.php?q=${encImdb}`;
      urls.push(u);
      const res = await getJson(u);
      status = res.status; blocked = Boolean(res.blocked);
      if (res.ok && Array.isArray(res.data)) {
        anyOk = true;
        rawCount += res.data.filter((x) => x && x.id !== "0").length;
        inspectTpb(res.data, { byImdb: true }, hits, rejected);
      }
    }
    if (!hits.length && query) {
      const u = `https://apibay.org/q.php?q=${encQ}&cat=200`;
      urls.push(u);
      const res = await getJson(u);
      status = res.status; blocked = blocked || Boolean(res.blocked);
      if (res.ok && Array.isArray(res.data)) {
        anyOk = true;
        rawCount += res.data.filter((x) => x && x.id !== "0").length;
        inspectTpb(res.data, { byImdb: false }, hits, rejected);
      }
    }
    return { site: "The Pirate Bay", url: urls.join(" | "), status, blocked, err: !anyOk, rawCount, hits, rejected };
  };

  const diagKnaben = async () => {
    const url = "https://api.knaben.org/v1";
    if (!query) return { site: "Knaben", url, skipped: "no_query", hits: [], rejected: [] };
    const hits = [], rejected = [];
    let status = 0, blocked = false, rawCount = 0, anyOk = false;
    const queries = [...new Set([query, prevYearQuery, altQuery, altPrevYearQuery, titleOnly && titleOnly !== query ? titleOnly : ""].filter(Boolean))];
    for (const qStr of queries) {
      const res = await getJson(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: qStr, search_field: "title", categories: [3000000], size: 50, order_by: "seeders", order_direction: "desc", hide_unsafe: false, hide_xxx: true }),
      });
      status = res.status; blocked = blocked || Boolean(res.blocked);
      if (res.ok && res.data && Array.isArray(res.data.hits)) {
        anyOk = true;
        rawCount += res.data.hits.length;
        for (const h of res.data.hits) {
          const cats = Array.isArray(h && h.category) ? h.category.join(" ") : String((h && h.category) || "");
          const sizeBytes = +((h && h.bytes) || 0);
          const seeds = Math.max(+(h && h.seeders) || 0, +(h && h.liveSeeders) || 0);
          const pushRej = (reason) => { if (rejected.length < 15) rejected.push({ title: (h && h.title) || "", seeds, sizeMB: Math.round(sizeBytes / 1e6), reason }); };
          if (cats && isNonMovieCategory(cats)) { pushRej("non_movie_cat"); continue; }
          if (sizeBytes > 0 && sizeBytes < MIN_CLEAN_BYTES) { pushRej("size<300MB"); continue; }
          if (seeds < 1) { pushRej("seeds<1"); continue; }
          if (!matchesTitleYear(h.title, film.t, film.y, film.ot)) { pushRej("title_year_mismatch"); continue; }
          const q = evalReleaseQuality(h.title, film.t);
          if (q) hits.push({ src: "Knaben", title: h.title, seeds, ...q });
          else pushRej(explainReleaseReject(h.title, film.t));
        }
      }
      if (hits.length) break;
    }
    return { site: "Knaben", url, status, blocked, err: !anyOk, rawCount, hits, rejected };
  };

  const diagTorrentsCsv = async () => {
    const url = `https://torrents-csv.com/service/search?q=${encQ}&size=30`;
    if (!query) return { site: "Torrents-CSV", url, skipped: "no_query", hits: [], rejected: [] };
    const res = await getJson(url);
    const list = Array.isArray(res.data) ? res.data : (res.data && Array.isArray(res.data.torrents) ? res.data.torrents : null);
    if (!res.ok || !list) {
      return { site: "Torrents-CSV", url, status: res.status, blocked: Boolean(res.blocked), err: true, rawCount: 0, hits: [], rejected: [] };
    }
    const hits = [], rejected = [];
    for (const t of list) {
      const name = (t && (t.name || t.title)) || "";
      const sizeBytes = +((t && (t.size_bytes ?? t.size)) || 0);
      const seeds = +((t && t.seeders) || 0);
      const pushRej = (reason) => { if (rejected.length < 15) rejected.push({ title: name, seeds, sizeMB: Math.round(sizeBytes / 1e6), reason }); };
      if (sizeBytes > 0 && sizeBytes < MIN_CLEAN_BYTES) { pushRej("size<300MB"); continue; }
      if (seeds < 1) { pushRej("seeds<1"); continue; }
      if (!matchesTitleYear(name, film.t, film.y, film.ot)) { pushRej("title_year_mismatch"); continue; }
      const q = evalReleaseQuality(name, film.t);
      if (q) hits.push({ src: "Torrents-CSV", title: name, seeds, ...q });
      else pushRej(explainReleaseReject(name, film.t));
    }
    return { site: "Torrents-CSV", url, status: res.status, blocked: false, err: false, rawCount: list.length, hits, rejected };
  };

  const diagSolidTorrents = async () => {
    const url = `https://solidtorrents.to/api/v1/search?q=${encQ}&category=Video&sort=seeders`;
    if (!query) return { site: "SolidTorrents", url, skipped: "no_query", hits: [], rejected: [] };
    const res = await getJson(url);
    const list = res.data && Array.isArray(res.data.results) ? res.data.results : null;
    if (!res.ok || !list) {
      return { site: "SolidTorrents", url, status: res.status, blocked: Boolean(res.blocked), err: true, rawCount: 0, hits: [], rejected: [] };
    }
    const hits = [], rejected = [];
    for (const t of list) {
      const name = (t && t.title) || "";
      const cat = String((t && t.category) || "");
      const sizeBytes = +((t && t.size) || 0);
      const seeds = +((t && ((t.swarm && t.swarm.seeders) ?? t.seeders)) || 0);
      const pushRej = (reason) => { if (rejected.length < 15) rejected.push({ title: name, seeds, sizeMB: Math.round(sizeBytes / 1e6), reason }); };
      if (cat && isNonMovieCategory(cat)) { pushRej("non_movie_cat"); continue; }
      if (sizeBytes > 0 && sizeBytes < MIN_CLEAN_BYTES) { pushRej("size<300MB"); continue; }
      if (seeds < 1) { pushRej("seeds<1"); continue; }
      if (!matchesTitleYear(name, film.t, film.y, film.ot)) { pushRej("title_year_mismatch"); continue; }
      const q = evalReleaseQuality(name, film.t);
      if (q) hits.push({ src: "SolidTorrents", title: name, seeds, ...q });
      else pushRej(explainReleaseReject(name, film.t));
    }
    return { site: "SolidTorrents", url, status: res.status, blocked: false, err: false, rawCount: list.length, hits, rejected };
  };

  const diagHtml = async (site, url, parser, fallback = null) => {
    if (!fetchText || (!query && !imdb)) return { site, url, skipped: !fetchText ? "no_fetchText" : "no_query", hits: [], rejected: [] };
    const probe = async (u, parseFn) => {
      let res = null;
      try { res = await fetchText(u); } catch { res = { ok: false, status: 0, text: "", blocked: false, err: true }; }
      if (typeof res === "string") res = { ok: true, status: 200, text: res, blocked: isCfOrBlockHtml(res), err: false };
      const blocked = Boolean(!res || res.blocked || isCfOrBlockHtml(res.text));
      if (!res || blocked || !res.ok || !res.text) {
        return { url: u, status: (res && res.status) || 0, blocked, err: Boolean(!res || res.err || !res.ok), htmlLen: (res && res.text && res.text.length) || 0, hits: [], rejected: [] };
      }
      const rejected = [];
      const hits = parseFn(res.text, film, rejected);
      const out = { url: u, status: res.status, blocked: false, err: false, htmlLen: res.text.length, hits, rejected };
      if (!hits.length && !rejected.length) out.htmlHint = extractHtmlHint(res.text);
      return out;
    };
    const first = await probe(url, parser);
    if (!first.hits.length && !first.blocked && fallback && fallback.url && fallback.url !== url) {
      const second = await probe(fallback.url, fallback.parser);
      return {
        site,
        url: `${first.url} | ${second.url}`,
        status: second.status || first.status,
        blocked: second.blocked,
        err: first.err && second.err,
        htmlLen: second.htmlLen || first.htmlLen,
        hits: second.hits,
        rejected: first.rejected.concat(second.rejected).slice(0, 15),
        ...(second.htmlHint ? { htmlHint: second.htmlHint } : first.htmlHint ? { htmlHint: first.htmlHint } : {}),
      };
    }
    return { site, ...first };
  };

  const extUrl = imdb ? `https://ext.to/browse/?imdb_id=${encImdb}` : `https://ext.to/browse/?q=${encQ}`;
  const extFallback = imdb && query ? { url: `https://ext.to/browse/?q=${encQ}`, parser: (html, f, diag) => parseExtTo(html, f, { diag }) } : null;
  const trbUrl = imdb ? `https://therarbg.com/get-posts/keywords:${encImdb}/` : `https://therarbg.com/get-posts/keywords:${encQ}/`;
  const trbFallback = imdb && query ? { url: `https://therarbg.com/get-posts/keywords:${encQ}/`, parser: (html, f, diag) => parseTheRarbg(html, f, { imdbMatched: false, diag }) } : null;

  return await Promise.all([
    diagTpb(),
    diagHtml("TheRARBG", trbUrl, (html, f, diag) => parseTheRarbg(html, f, { imdbMatched: Boolean(imdb), diag }), trbFallback),
    diagKnaben(),
    diagTorrentsCsv(),
    diagSolidTorrents(),
    diagHtml("EXT.to", extUrl, (html, f, diag) => parseExtTo(html, f, { diag }), extFallback),
    diagHtml("UIndex", `https://uindex.org/search.php?search=${encQ}&c=0`, (html, f, diag) => parseUindex(html, f, { diag })),
    diagHtml("BT4G", `https://bt4gprx.com/search?q=${encQ}&category=movie`, (html, f, diag) => parseBt4g(html, f, { diag })),
    diagHtml("BitSearch", `https://bitsearch.eu/search?q=${encQ}&sort=seeders`, (html, f, diag) => parseBitsearch(html, f, { diag })),
    diagHtml("1337x", `https://1337x.to/category-search/${encQ}/Movies/1/`, (html, f, diag) => parse1337x(html, f, { diag })),
  ]);
}

/** Verify English (en) and Vietnamese (vi) subtitle availability strictly by IMDb ID (tt...) */
export async function verifySubtitles(film, fetchJSON, auth = {}) {
  const imdb = film && film.imdb && /^tt\d+$/.test(film.imdb) ? film.imdb : "";
  if (!imdb) return { en: false, vi: false, src: [] };

  const osKey = auth.osKey || "";
  const subdlKey = auth.subdlKey || "";
  const wyzieKey = auth.wyzieKey || "";
  const numImdb = imdb.replace(/^tt/, "");

  const [stremio, osLegacy, osRest, subdl, wyzie] = await Promise.all([
    fetchJSON(`https://opensubtitles-v3.strem.io/subtitles/movie/${encodeURIComponent(imdb)}.json`),
    fetchJSON(`https://rest.opensubtitles.org/search/imdbid-${encodeURIComponent(numImdb)}/sublanguageid-eng,vie`, {
      headers: { "User-Agent": "TemporaryUserAgent" },
    }),
    osKey
      ? fetchJSON(
          `https://api.opensubtitles.com/api/v1/subtitles?${new URLSearchParams({ imdb_id: numImdb, languages: "en,vi" })}`,
          { headers: { "Api-Key": osKey } }
        )
      : null,
    subdlKey
      ? fetchJSON(
          `https://api.subdl.com/api/v1/subtitles?${new URLSearchParams({ api_key: subdlKey, imdb_id: imdb, languages: "EN,VI", type: "movie" })}`
        )
      : null,
    wyzieKey
      ? fetchJSON(`https://sub.wyzie.io/search?id=${encodeURIComponent(imdb)}&language=en,vi&key=${encodeURIComponent(wyzieKey)}`)
      : null,
  ]);

  let en = false, vi = false;
  const src = new Set();
  for (const s of (stremio && stremio.subtitles) || []) {
    const l = String(s.lang || "").toLowerCase();
    if (l === "eng" || l === "en") { en = true; src.add("OpenSubtitles"); }
    if (l === "vie" || l === "vi") { vi = true; src.add("OpenSubtitles"); }
  }
  if (Array.isArray(osLegacy)) {
    for (const s of osLegacy) {
      const l = String((s && (s.ISO639 || s.SubLanguageID)) || "").toLowerCase();
      if (l === "en" || l === "eng") { en = true; src.add("OpenSubtitles"); }
      if (l === "vi" || l === "vie") { vi = true; src.add("OpenSubtitles"); }
    }
  }
  for (const it of (osRest && osRest.data) || []) {
    const l = String((it.attributes && it.attributes.language) || "").toLowerCase();
    if (l === "en") { en = true; src.add("OpenSubtitles"); }
    if (l === "vi") { vi = true; src.add("OpenSubtitles"); }
  }
  for (const s of (subdl && subdl.subtitles) || []) {
    const l = String(s.lang || s.language || "").toLowerCase();
    if (l === "en" || l === "english") { en = true; src.add("Subdl"); }
    if (l === "vi" || l === "vietnamese") { vi = true; src.add("Subdl"); }
  }
  if (Array.isArray(wyzie)) {
    for (const s of wyzie) {
      const l = String((s && s.language) || "").toLowerCase();
      if (l === "en" || l === "eng") { en = true; src.add("Wyzie"); }
      if (l === "vi" || l === "vie") { vi = true; src.add("Wyzie"); }
    }
  }
  return { en, vi, src: [...src] };
}

/** Merge previous and newly verified torrent states with strict 4K UHD / Blu-ray > WEB-DL / WEB priority */
export function mergeTorrentUpgrade(prevTor, torRes, { eligible = true } = {}) {
  const prev = eligible && prevTor && prevTor.ok ? prevTor : { ok: false, best: "", tier: "", seeds: 0, src: [] };
  const cur = eligible && torRes && torRes.ok ? torRes : { ok: false, best: "", tier: "", seeds: 0, src: [] };
  const ok = Boolean(eligible && (cur.ok || prev.ok));
  if (!ok) return { ok: false, best: "", tier: "", seeds: 0, src: [], leak: false };

  const curIsBluray = cur.ok && cur.tier === "bluray";
  const prevIsBluray = prev.ok && prev.tier === "bluray";
  let best = "";
  let tier = "";
  if (curIsBluray) {
    best = cur.best || prev.best || "";
    tier = "bluray";
  } else if (prevIsBluray) {
    best = prev.best || cur.best || "";
    tier = "bluray";
  } else {
    best = cur.best || prev.best || "";
    tier = cur.tier || prev.tier || "";
  }
  return {
    ok: true,
    best,
    tier,
    seeds: Math.max(cur.seeds || 0, prev.seeds || 0),
    src: [...new Set([...(prev.src || []), ...(cur.src || [])])],
    leak: false,
  };
}

/** Resolve exact movie IMDb ID if missing, verify clean HD+ torrent across backend verifiers and EN/VI subtitle badges */
export async function verifyFilm(film, fetchJSON, { today, nowIso = "", osKey = "", subdlKey = "", wyzieKey = "", fetchText = null, siteState = null }) {
  if (!film.imdb || !/^tt\d+$/.test(film.imdb)) {
    const resolved = await resolveImdbId(film, fetchJSON);
    if (resolved) film.imdb = resolved;
  }

  // TV Series: enforce Air-Date Gate + Strict Season-Number Matching (never attach S01 torrents to un-aired S02)
  if (film.media === "tv") {
    const targetSeason = parseSeasonNumber(film.season);
    const premiereDate = String((film.vod && film.vod.date) || film.premiereDate || "").slice(0, 10);
    if (!isTvSeasonAired(premiereDate, today)) {
      film.tor = { ok: false, best: "", tier: "", seeds: 0, src: [], leak: false, upcoming: true };
      film.sub = { en: false, vi: false, src: [] };
      film.verified = false;
      film.verAt = today;
      film.verTs = nowIso || new Date().toISOString();
      film.verVod = premiereDate;
      film.verDisc = "";
      film.verRev = VERIFY_REV;
      return film;
    }
    const [tvRes, subRes] = await Promise.all([
      verifyTvSeriesRelease({ t: film.t, im: film.imdb }, fetchJSON, { season: targetSeason, premiereDate, today }),
      verifySubtitles(film, fetchJSON, { osKey, subdlKey, wyzieKey }),
    ]);
    const torOk = Boolean(tvRes && tvRes.ok);
    film.tor = {
      ok: torOk,
      best: torOk ? tvRes.best : "",
      tier: torOk ? (BLURAY_SRC.test(tvRes.best || "") ? "bluray" : "vod") : "",
      seeds: 0,
      src: torOk && tvRes.source ? [tvRes.source] : [],
      leak: false,
    };
    film.sub = { en: Boolean(subRes.en), vi: Boolean(subRes.vi), src: [...new Set(subRes.src || [])] };
    film.verified = torOk;
    film.verAt = today;
    film.verTs = nowIso || new Date().toISOString();
    film.verVod = premiereDate;
    film.verDisc = "";
    film.verRev = VERIFY_REV;
    return film;
  }

  const earliestTh = earliestTheatricalDate(film);
  const dcpOnly = !hasHomeRelease(film) && inTheaters(film, today);
  const eligibleForTor = dcpOnly || hasHomeRelease(film) || Boolean(earliestTh && today < earliestTh);
  const [torRes, subRes] = await Promise.all([
    eligibleForTor ? verifyTorrent(film, fetchJSON, { fetchText, siteState, dcpOnly }) : Promise.resolve({ ok: false, best: "", tier: "", seeds: 0, src: [] }),
    verifySubtitles(film, fetchJSON, { osKey, subdlKey, wyzieKey }),
  ]);

  const sameRev = film.verRev === VERIFY_REV;
  const prevTor = sameRev && eligibleForTor && film.tor && (!dcpOnly || film.tor.tier === "dcp") ? film.tor : {};
  const prevSub = sameRev && film.sub ? film.sub : {};
  const mergedTor = mergeTorrentUpgrade(prevTor, torRes, { eligible: eligibleForTor });
  const torOk = mergedTor.ok;
  const enOk = Boolean(subRes.en || prevSub.en);
  const viOk = Boolean(subRes.vi || prevSub.vi);

  film.tor = mergedTor;
  film.tor.leak = torOk && isFilmLeak(film, today);

  // If a verified Blu-ray/4K UHD release is confirmed, surface it on the Blu-ray tab even if disc calendar lagged
  if (torOk && film.tor.tier === "bluray" && (!film.disc || !film.disc.date)) {
    film.disc = { date: today, fmt: ["Blu-ray"], src: "torrent" };
  }

  film.sub = {
    en: enOk,
    vi: viOk,
    src: [...new Set([...(prevSub.src || []), ...(subRes.src || [])])],
  };
  film.verified = torOk;
  film.verAt = today;
  film.verTs = nowIso || new Date().toISOString();
  film.verVod = (film.vod && film.vod.date) || "";
  film.verDisc = (film.disc && film.disc.date) || "";
  film.verRev = VERIFY_REV;
  return film;
}

const ALERT_ORDER = { leak: 0, release: 1, tv_ep: 2, upgrade: 3 };
const ALERT_TAG = { leak: "LEAK", release: "NEW 1080p+", tv_ep: "TV EP", upgrade: "BLURAY" };
const TELEGRAM_ALERT_TYPES = new Set(["leak", "release", "upgrade", "tv_ep"]);
const FILM_ALERT_CATS = new Set(["acclaimed", "arthouse", "awards", "festival", "watchlist_dop"]);
const TV_ALERT_GATES = new Set(["anticipated", "most_watched", "acclaimed", "awards", "watchlist_dop"]);
const QUALITY_1080P_PLUS_RE = /\b(?:2160p|4k|uhd|1080p|remux)\b/i;
const VOD_LEAK_MAX_EARLY_DAYS = 14;
const VOD_ALERT_AFTER_MAX_DAYS = 2; // On VOD day (0) and up to 2 days after (+2); never >= 3 days after VOD
const TV_EP_WINDOW_DAYS = 1; // 1 day before, on air day, or 1 day after episode release
const ALERT_MAX_ITEMS = 50;
const ALERT_MAX_DAYS = 30;
const escHtml = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const hasVodDate = (f) => Boolean(f && (f.pvod || (f.vod && f.vod.date)));

export const is1080pPlus = (best) => QUALITY_1080P_PLUS_RE.test(String(best || ""));
export const isFilmAlertQualified = (f) => Array.isArray(f && f.cats) && f.cats.some((c) => FILM_ALERT_CATS.has(c));
export const isTvAlertQualified = (s) => {
  if (!s) return false;
  if (Array.isArray(s.gates) && s.gates.some((g) => TV_ALERT_GATES.has(g))) return true;
  if (Number(s.anticipatedCount || 0) >= 5000) return true;
  if (Number(s.ir || 0) >= 8.0 && Number(s.iv || 0) >= 5000) return true;
  if (s.why === "nominated") return true;
  return false;
};

// Anchor searches to the published calendars. Discovery alone cannot authorize a notification.
export function releaseScope(releases, series, today) {
  const rows = [...releases.thr || [], ...releases.vod || [], ...releases.disc || []]
    .filter(r => r?.media !== "tv" && r?.date && dayDiff(today, r.date) <= 365);
  const id = r => String(r.imdb || r.im || "").toLowerCase();
  const shows = new Map(series.filter(s => s?.im).map(s => [id(s), s]));
  const season = (s, n) => {
    const cur = (s?.seasons || []).filter(x => x.s && x.s <= today).at(-1);
    if (!cur || +cur.n !== +n) return false;
    const span = cur.e ? 0 : Math.max(1, cur.ep || 10) * 7;
    return dayDiff(today, cur.e || cur.s) <= 120 + span;
  };
  function includes(f) {
    if (f.media === "tv") return season(shows.get(id(f)), String(f.season || "").replace(/^S/i, ""));
    if (shows.has(id(f)) || !f.t || !f.y) return false;
    const matches = rows.filter(r => keyOf(r.t, r.y) === keyOf(f.t, f.y));
    if (id(f) && rows.some(r => id(r) === id(f))) return true;
    if (!matches.length && f.kept && f.src === "releases" && /^tt\d+$/.test(id(f)) && inTheaters(f, today)) return true;
    return matches.length > 0 && matches.every(r => !id(r) || !id(f))
      && new Set(matches.map(id).filter(Boolean)).size <= 1;
  }
  function accepts(a, films) {
    if (a.type === "tv_ep") {
      const s = shows.get(id(a));
      const ep = /^S(\d+)E(\d+)$/i.exec(a.ep || "");
      return !!(ep && +ep[2] && s && isTvAlertQualified(s) && season(s, ep[1]) && norm(s.t) === norm(a.t));
    }
    return ["release", "leak", "upgrade"].includes(a.type) && a.media !== "tv" &&
      films.some(f => f.media !== "tv" && isFilmAlertQualified(f) && f.tor?.ok && is1080pPlus(f.tor.best)
        && (id(a) ? id(a) === id(f) : keyOf(a.t,a.y) === keyOf(f.t,f.y)) && includes(f));
  }
  return { includes, season, accepts };
}

// A leak and its digital release are one drop. Keep a real disc upgrade and distinct episodes.
export function uniqueDrops(previous, fresh, nowIso) {
  const kept = [];
  for (const a of mergeAlerts(previous, fresh, nowIso, { maxItems: Infinity })) {
    const match = kept.find(b => (a.ep || "") === (b.ep || "") &&
      (a.type === "upgrade") === (b.type === "upgrade") &&
      (a.imdb && b.imdb ? a.imdb.toLowerCase() === b.imdb.toLowerCase() : keyOf(a.t,a.y) === keyOf(b.t,b.y)));
    if (!match) kept.push(a);
    else if (a.sent || previous.includes(a)) match.sent = true;
  }
  return kept.slice(0, ALERT_MAX_ITEMS);
}

/** Detect new 2026+ curated Feature Film drop / upgrade events (1080p+ clean, before VOD / VOD day / <= 2d after VOD) */
export function diffAlerts(prev, films, today, nowIso = new Date().toISOString()) {
  if (!prev || !Array.isArray(prev.films) || !Array.isArray(films)) return [];
  const prevByKey = new Map();
  const prevByImdb = new Map();
  for (const p of prev.films) {
    if (!p) continue;
    if (p.k) prevByKey.set(p.k, p);
    if (p.imdb) prevByImdb.set(String(p.imdb).toLowerCase(), p);
  }
  const seenIds = new Set(((prev && prev.alerts) || []).map((a) => a && a.id).filter(Boolean));
  const out = [];

  for (const f of films) {
    if (!f || !(Number(f.y) >= MIN_YEAR)) continue;
    // Strict curated filter gate: only Acclaimed, Arthouse, Awards, Festival, Watchlist DoP (never unfiltered/junk/Box Office-only)
    if (f.media === "tv" || !isFilmAlertQualified(f)) continue;
    const earliestTh = earliestTheatricalDate(f);
    const isPreTheatrical = !hasVodDate(f) && !(f.disc && f.disc.date) && Boolean(earliestTh && today < earliestTh);
    if (!hasVodDate(f) && !isPreTheatrical) continue;

    const p = (f.k && prevByKey.get(f.k)) || (f.imdb && prevByImdb.get(String(f.imdb).toLowerCase())) || null;
    const prevTorOk = Boolean(p && p.tor && p.tor.ok && is1080pPlus(p.tor.best));
    const curTorOk = Boolean(f.tor && f.tor.ok && is1080pPlus(f.tor.best));
    const prevLeak = Boolean(prevTorOk && p.tor.leak);
    const vodDate = f.pvod || (f.vod && f.vod.date) || "";
    // Time window: before VOD (leak), on VOD day (0), or up to 2 days after VOD (+2). Never alert if > 2 days past VOD (>= 3d).
    const daysAfterVod = vodDate ? dayDiff(today, vodDate) : 0;
    const withinVodWindow = !vodDate || daysAfterVod <= VOD_ALERT_AFTER_MAX_DAYS;
    const plausibleLeak = isPreTheatrical || !vodDate || vodDate <= today || dayDiff(vodDate, today) <= VOD_LEAK_MAX_EARLY_DAYS;
    const curLeak = Boolean(curTorOk && plausibleLeak && (typeof f.tor.leak === "boolean" ? f.tor.leak : isFilmLeak(f, today)));
    const prevTier = String((p && p.tor && p.tor.tier) || "").toLowerCase();
    const curTier = String((f.tor && f.tor.tier) || "").toLowerCase();
    const curSubVi = Boolean(f.sub && f.sub.vi);
    const curSubEn = Boolean(f.sub && f.sub.en);
    const keyPart = String(f.imdb || f.k || `${norm(f.t)}|${f.y}`).toLowerCase();
    const platform = (f.vod && f.vod.on) || (f.disc && f.disc.studio) || "";

    const push = (type) => {
      const id = `${type}:${keyPart}`;
      if (seenIds.has(id)) return;
      seenIds.add(id);
      out.push({
        id,
        at: nowIso,
        type,
        media: "film",
        t: f.t,
        y: Number(f.y) || 0,
        imdb: f.imdb || "",
        best: (f.tor && f.tor.best) || "",
        sub: { en: curSubEn, vi: curSubVi },
        on: platform,
        sent: false,
      });
    };

    if (withinVodWindow) {
      if (!prevLeak && curLeak) push("leak");
      else if (!prevTorOk && curTorOk && (!vodDate || vodDate <= today)) push("release");
      if (prevTorOk && curTorOk && prevTier !== "bluray" && curTier === "bluray") push("upgrade");
    }
  }

  return out.sort((a, b) => (ALERT_ORDER[a.type] ?? 9) - (ALERT_ORDER[b.type] ?? 9) || a.t.localeCompare(b.t));
}

/** Detect new TV Series episode drops (clean 1080p+, within [-1d, +1d] of episode air date, Anticipated/Acclaimed/Awards/Watchlist DoP) */
export function diffTvAlerts(prevAlerts, tvChecks, today, nowIso = new Date().toISOString()) {
  if (!Array.isArray(tvChecks) || !tvChecks.length) return [];
  const seenIds = new Set((prevAlerts || []).map((a) => a && a.id).filter(Boolean));
  const out = [];
  const pad2 = (n) => (n < 10 ? `0${n}` : String(n));

  for (const item of tvChecks) {
    if (!item || !item.show || !isTvAlertQualified(item.show)) continue;
    const s = item.show;
    const season = Number(item.season || 0);
    const episode = Number(item.episode || 0);
    const airDate = String(item.airDate || "").slice(0, 10);
    if (!season || !episode || !/^\d{4}-\d{2}-\d{2}$/.test(airDate)) continue;
    if (Math.abs(dayDiff(today, airDate)) > TV_EP_WINDOW_DAYS) continue;

    const epCode = `S${pad2(season)}E${pad2(episode)}`;
    const imdb = String(s.im || s.imdb || "").trim();
    const keyPart = `${String(imdb || norm(s.t)).toLowerCase()}:${epCode.toLowerCase()}`;
    const best = String(item.best || "");
    const clean1080 = Boolean(item.ok && is1080pPlus(best));

    if (clean1080) {
      const id = `tv_ep:${keyPart}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        out.push({
          id,
          at: nowIso,
          type: "tv_ep",
          media: "tv",
          t: s.t,
          ep: epCode,
          y: Number(String(airDate).slice(0, 4)) || Number(s.y) || 0,
          imdb,
          best,
          sub: { en: Boolean(item.sub && item.sub.en), vi: Boolean(item.sub && item.sub.vi) },
          on: s.net || "",
          sent: false,
        });
      }
    }
  }
  return out.sort((a, b) => (ALERT_ORDER[a.type] ?? 9) - (ALERT_ORDER[b.type] ?? 9) || a.t.localeCompare(b.t));
}

/** Merge newly detected alerts with previous ones, keeping the newest 50 items within 30 days */
export function mergeAlerts(prevAlerts, newAlerts, nowIso = new Date().toISOString(), { maxItems = ALERT_MAX_ITEMS, maxDays = ALERT_MAX_DAYS } = {}) {
  const nowMs = Date.parse(nowIso) || Date.now();
  const minMs = nowMs - maxDays * 864e5;
  const byId = new Map();
  for (const a of [...(newAlerts || []), ...(prevAlerts || [])]) {
    if (!a || !TELEGRAM_ALERT_TYPES.has(a.type) || !a.id || byId.has(a.id)) continue;
    const ms = Date.parse(a.at || "");
    if (!Number.isFinite(ms) || ms < minMs || ms > nowMs) continue;
    byId.set(a.id, a);
  }
  return [...byId.values()]
    .sort((a, b) => (Date.parse(b.at || "") || 0) - (Date.parse(a.at || "") || 0) || (ALERT_ORDER[a.type] ?? 9) - (ALERT_ORDER[b.type] ?? 9))
    .slice(0, maxItems);
}

/** Format unsent alerts into a single clean HTML Telegram message (<= 3500 chars) */
export function formatTelegramMessage(alerts, { siteUrl = "https://ngnmphuc.github.io/dop-gazette/#releases", maxLen = 3500 } = {}) {
  const list = [...(alerts || [])]
    .filter((a) => a && TELEGRAM_ALERT_TYPES.has(a.type))
    .sort((a, b) => (ALERT_ORDER[a.type] ?? 9) - (ALERT_ORDER[b.type] ?? 9) || String(a.t || "").localeCompare(String(b.t || "")));
  if (!list.length) return "";
  const header = "<b>The DoP Gazette · Recent Drops &amp; Alerts</b>\n\n";
  const footer = `\n\n<a href="${escHtml(siteUrl)}">Open Releases →</a>`;
  const lines = [];
  let len = header.length + footer.length;
  let omitted = 0;

  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    const tag = ALERT_TAG[a.type] || String(a.type || "UPDATE").toUpperCase();
    const label = a.ep ? `${escHtml(a.t)} ${escHtml(a.ep)}` : `${escHtml(a.t)}${a.y ? ` (${a.y})` : ""}`;
    const parts = [`<b>[${escHtml(tag)}]</b> ${label}`];
    if (a.best) parts.push(escHtml(a.best));
    if (a.on) parts.push(escHtml(a.on));
    const line = `• ${parts.join(" · ")}`;
    const reserve = i < list.length - 1 ? 28 : 0;
    if (len + line.length + 1 + reserve > maxLen) {
      omitted = list.length - i;
      break;
    }
    lines.push(line);
    len += line.length + 1;
  }
  if (omitted > 0) lines.push(`<i>…and ${omitted} more</i>`);
  return header + lines.join("\n") + footer;
}

/** Send unsent curated drop / TV episode alerts via Telegram Bot API using plain fetch(); never throws and marks alerts sent on success */
export async function sendTelegramAlerts(alerts, fetchFn = globalThis.fetch, { token = "", chatId = "", siteUrl = "https://ngnmphuc.github.io/dop-gazette/#releases" } = {}) {
  const unsent = (alerts || []).filter((a) => a && !a.sent && TELEGRAM_ALERT_TYPES.has(a.type));
  if (!token || !chatId || !unsent.length || typeof fetchFn !== "function") {
    return { ok: false, skipped: true, count: 0 };
  }
  const text = formatTelegramMessage(unsent, { siteUrl });
  if (!text) return { ok: false, skipped: true, count: 0 };
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const ac = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), 9000) : null;
  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      ...(ac ? { signal: ac.signal } : {}),
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
    if (res && res.ok) {
      for (const a of unsent) a.sent = true;
      return { ok: true, skipped: false, count: unsent.length, status: res.status || 200 };
    }
    return { ok: false, skipped: false, count: 0, status: (res && res.status) || 0, error: `HTTP ${(res && res.status) || 0}` };
  } catch (e) {
    return { ok: false, skipped: false, count: 0, status: 0, error: String((e && e.message) || e) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* ---------- Wave 2: TV-Native Torrent & Subtitle Matching (Zero Regression to Feature Films) ---------- */
const TV_REJECT_CAM = /\b(?:(?:hd|hq|new|pro|real|web|clean|hand)[-._ ]?)?(?:cam|ts|tc)(?:rip)?\b|\b(?:telesync|tele-?sync|telecine|predvd|dvdscr|bdscr|webscr|screener|workprint|bootleg|480p|360p|240p|sample|trailer)\b/i;
const TV_SEASON_EP_RE = /\bS0?(\d{1,2})E(\d{1,2})\b/i;
const TV_SEASON_PACK_RE = /\b(?:S0?(\d{1,2})(?:[\s._-]*(?:complete|full|pack))?|Season[\s._-]*0?(\d{1,2})(?:[\s._-]*(?:complete|full|pack))?)\b/i;
const TV_MULTI_SEASON_RE = /\b(?:S0?\d{1,2}\s*[-–]\s*S?0?\d{1,2}|Seasons?\s*0?\d{1,2}\s*(?:-|to|&)\s*0?\d{1,2}|Complete\s+Series)\b/i;
const TV_HD_RES_RE = /\b(2160p|4k|1080p|720p)\b/i;
const TV_CLEAN_SRC_RE = /\b(web[\s._-]?dl|web[\s._-]?rip|blu[\s._-]?ray|bdrip|brrip|remux|hdtv)\b/i;

/** Parse a season label ("S2", "S02", "Season 2", 2) into a positive integer season number (0 if missing) */
export function parseSeasonNumber(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  const m = /(?:^|\b)(?:S|Season\s*)0?(\d{1,2})\b/i.exec(String(raw || "").trim());
  return m ? Number(m[1]) : 0;
}

/** Guard 1 — Air-Date Gate: returns true ONLY when premiereDate is a confirmed YYYY-MM-DD date <= today */
export function isTvSeasonAired(premiereDate, today) {
  const pd = String(premiereDate || "").slice(0, 10);
  const td = String(today || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pd) || !/^\d{4}-\d{2}-\d{2}$/.test(td)) return false;
  return pd <= td;
}

/** Parse TV release naming (S01E01, S01 Complete, Season 1, S\d{2}) and quality/clean status */
export function parseTvReleaseTag(releaseTitle) {
  const raw = String(releaseTitle || "").trim();
  if (!raw || TV_REJECT_CAM.test(raw) || TV_MULTI_SEASON_RE.test(raw)) {
    return { valid: false, season: 0, episode: 0, complete: false, quality: "", clean: false };
  }
  const epM = TV_SEASON_EP_RE.exec(raw);
  const packM = !epM ? TV_SEASON_PACK_RE.exec(raw) : null;
  if (!epM && !packM) {
    return { valid: false, season: 0, episode: 0, complete: false, quality: "", clean: false };
  }
  const season = Number(epM ? epM[1] : (packM[1] || packM[2])) || 0;
  const episode = epM ? (Number(epM[2]) || 0) : 0;
  const complete = Boolean(!epM && (/\b(?:complete|full|pack)\b/i.test(raw) || (packM && !epM)));
  const resM = TV_HD_RES_RE.exec(raw);
  const srcM = TV_CLEAN_SRC_RE.exec(raw);
  const res = resM ? resM[1].toUpperCase().replace("2160P", "2160p").replace("1080P", "1080p").replace("720P", "720p") : "";
  const src = srcM ? srcM[1].replace(/[\s._-]+/g, "-").toUpperCase().replace("BLURAY", "BluRay").replace("BLU-RAY", "BluRay").replace("WEBRIP", "WEBRip") : "";
  const clean = Boolean(res && (src || SCENE_WEB.test(raw)));
  const quality = [res, src || (clean ? "WEB" : "")].filter(Boolean).join(" ");
  return { valid: season > 0, season, episode, complete, quality, clean };
}

/** Guard 2 — Strict Season-Number Matching: requires explicit season N markers and rejects mismatched/missing seasons */
export function isTvReleaseMatch(releaseTitle, showTitle, { season = 0 } = {}) {
  const tag = parseTvReleaseTag(releaseTitle);
  if (!tag.valid || !tag.clean) return { match: false, tag };
  const targetSeason = parseSeasonNumber(season);
  if (targetSeason > 0 && tag.season !== targetSeason) return { match: false, tag };
  const nt = norm(showTitle);
  const nr = norm(releaseTitle);
  if (!nt || !nr) return { match: false, tag };
  const words = nt.split(" ").filter(Boolean);
  const prefixOk = nr.startsWith(nt + " ") || nr === nt || words.every((w) => nr.includes(w));
  if (!prefixOk) return { match: false, tag };
  return { match: true, tag };
}

/** Query EZTV JSON API (eztvx.to) strictly by numeric imdb_id (without "tt" prefix) and strict season match */
export async function fetchEztvTorrents(imdbId, fetchJSON, { showTitle = "", season = 0, limit = 100 } = {}) {
  const m = /^tt0*(\d+)$/i.exec(String(imdbId || "").trim());
  if (!m || typeof fetchJSON !== "function") return [];
  const targetSeason = parseSeasonNumber(season);
  const imdbNum = m[1];
  const url = `https://eztvx.to/api/get-torrents?imdb_id=${encodeURIComponent(imdbNum)}&limit=${limit}`;
  const data = await fetchJSON(url).catch(() => null);
  const list = Array.isArray(data?.torrents) ? data.torrents : [];
  const out = [];
  for (const item of list) {
    const title = String(item?.title || item?.filename || "").trim();
    if (!title) continue;
    const tag = parseTvReleaseTag(title);
    if (!tag.valid || !tag.clean) continue;
    const apiSeason = Number(item?.season) || 0;
    if (targetSeason > 0 && (tag.season !== targetSeason || (apiSeason > 0 && apiSeason !== targetSeason))) continue;
    if (showTitle) {
      const check = isTvReleaseMatch(title, showTitle, { season: targetSeason });
      if (!check.match) continue;
    }
    const seeds = Number(item?.seeds || 0);
    const sizeBytes = Number(item?.size_bytes || 0);
    out.push({
      title,
      season: tag.season,
      episode: Number(item?.episode) || tag.episode,
      complete: tag.complete,
      quality: tag.quality,
      seeds,
      sizeBytes,
      magnet: String(item?.magnet_url || ""),
      source: "EZTV",
    });
  }
  return out.sort((a, b) => (b.complete ? 1 : 0) - (a.complete ? 1 : 0) || b.season - a.season || b.episode - a.episode || b.seeds - a.seeds);
}

/** Verify a TV Series season against EZTV with mandatory Air-Date Gate + Strict Season-Number Matching */
export async function verifyTvSeriesRelease(show, fetchJSON, { season = 0, premiereDate = "", today = "" } = {}) {
  const targetSeason = parseSeasonNumber(season || show?.season);
  const airDate = String(premiereDate || show?.premiereDate || (show?.vod && show.vod.date) || "").slice(0, 10);
  if (airDate || today) {
    const refToday = today || new Date().toISOString().slice(0, 10);
    if (!isTvSeasonAired(airDate, refToday)) {
      return { ok: false, upcoming: true, source: "", best: "", season: targetSeason, episode: 0, complete: false, hits: 0 };
    }
  }
  const imdb = String(show?.im || show?.imdb || "").trim();
  const title = String(show?.t || "").trim();
  const hits = imdb ? await fetchEztvTorrents(imdb, fetchJSON, { showTitle: title, season: targetSeason }) : [];
  const best = hits[0] || null;
  return {
    ok: Boolean(best),
    upcoming: false,
    source: best ? best.source : "",
    best: best ? best.quality : "",
    season: best ? best.season : targetSeason,
    episode: best ? best.episode : 0,
    complete: Boolean(best && best.complete),
    hits: hits.length,
  };
}
