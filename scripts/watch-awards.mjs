#!/usr/bin/env node
// Official Press-Room & Awards/Festivals Watcher → config/festival-nominations.json.
// - Reads unified registry from config/awards-sources.json (Oscars, ASC, BAFTA, BSC, Camerimage, César, EFA, Spirit,
//   Gotham, BIFA, Asian Film Awards, Golden Horse, Critics Choice, Emmys + tracked major film/TV festivals).
// - Step A (0 API): Discovers new announcement links from official press rooms, tracked in persistent `seenPressUrls`.
// - Step B (2-Layer Extraction): Layer 1 deterministic HTML/text parser (0 API, e.g. press.oscars.org) ->
//   Layer 2 Gemini Structured Outputs fallback with strict verbatim anti-hallucination verification.
// - Step C (Enrichment): Matches extracted films against Gazette film metadata & TMDB (filtered by filmYear) for DoP,
//   IMDb/TMDB IDs, and poster; leaves unverified DoPs unset (never guesses).
// - Step D (3-Stage Merge): shortlist/longlist -> nominated/nominees -> winners, preserving prior shortlists underneath.
// - Step E (Telegram): Sends concise alert via @DoPGazetteBot when new announcements are committed (if secrets exist).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey, outOfQuota } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheHas, cacheSet } from "./lib/ai-cache.mjs";
import { fetchReadableArticle } from "./lib/techniques-candidates.mjs";

const ROOT = process.env.AWARDS_ROOT ? path.resolve(process.env.AWARDS_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.AWARDS_DATA_DIR ? path.resolve(process.env.AWARDS_DATA_DIR) : path.join(ROOT, "data");
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

const UA = "Mozilla/5.0 (compatible; DoPGazetteAwardsWatcher/2.0; +https://ngnmphuc.github.io/dop-gazette/)";

function formatEdition(src, year) {
  const pat = src.editionPattern || `${src.name} {year}`;
  const ord = src.ordBase ? year - src.ordBase : year;
  return pat.replace(/\{ord\}/g, String(ord)).replace(/\{year\}/g, String(year));
}

export function loadAwardsSources(root = ROOT) {
  const cfg = readJson(path.join(root, "config", "awards-sources.json"), null);
  const raw = Array.isArray(cfg?.sources) ? cfg.sources : [];
  return raw.map((s) => ({
    ...s,
    urls: Array.isArray(s.officialUrls) ? s.officialUrls : [],
    editionFmt: (y) => formatEdition(s, y),
  }));
}

export const WATCHED_AWARDS = loadAwardsSources(ROOT);

export const AWARDS_PARSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    hasAnnouncement: { type: "BOOLEAN", description: "True ONLY if the text contains an official shortlist, longlist, nominations list, or winners list for the target award and ceremony year." },
    stage: { type: "STRING", enum: ["shortlist", "longlist", "nominated", "winners"], description: "Use 'shortlist' for shortlists, 'longlist' for longlists, 'nominated' for official final nominations, 'winners' when final winners are announced." },
    ceremonyYear: { type: "INTEGER", description: "4-digit year of the award ceremony or festival edition." },
    filmYear: { type: "INTEGER", description: "4-digit release year of eligible films (e.g. 2026 for 2027 Oscars/BAFTA/ASC)." },
    announcedAt: { type: "STRING", description: "Announcement date in YYYY-MM-DD format if stated, else empty string." },
    categories: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "Category name, e.g. 'Best Cinematography', 'Best Picture', 'Best Film'." },
          camera: { type: "BOOLEAN", description: "True ONLY for cinematography / camera categories." },
          nominees: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                film: { type: "STRING", description: "Film or series title verbatim from the announcement text (without year suffix)." },
                cinematographer: { type: "STRING", description: "Cinematographer name ONLY if explicitly printed in the text, else empty string." },
                winner: { type: "BOOLEAN", description: "True ONLY if explicitly announced as winner." },
                country: { type: "STRING", description: "Country if explicitly stated, else empty string." },
                notes: { type: "STRING", description: "Brief official note if stated, else empty string." },
              },
              required: ["film"],
            },
          },
        },
        required: ["name", "camera", "nominees"],
      },
    },
  },
  required: ["hasAnnouncement", "stage", "ceremonyYear", "announcedAt", "categories"],
};

const STAGE_RANK = { shortlist: 1, longlist: 1, nominees: 2, nominated: 2, winner: 3, winners: 3 };

function normKey(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeStage(stage) {
  const s = String(stage || "").trim().toLowerCase();
  if (s === "longlist") return "longlist";
  if (s === "shortlist") return "shortlist";
  if (s === "winner" || s === "winners") return "winners";
  if (s === "nominee" || s === "nominees" || s === "nominated") return "nominated";
  return "shortlist";
}

function inferFilmYear(award, ceremonyYear) {
  const y = Number(ceremonyYear) || 0;
  if (!y) return 0;
  // Early-year ceremonies (Jan–May) honor the previous year's films
  const win = Array.isArray(award?.typicalWindow) ? award.typicalWindow : [];
  if (award?.type === "award" && win.length && win.every((m) => m <= 5 || m === 12)) {
    return y - 1;
  }
  return y;
}

/**
 * HTML-to-structured-lines converter preserving line boundaries across headings, paragraphs, and list items.
 */
export function htmlToStructuredLines(htmlOrText) {
  const raw = String(htmlOrText || "");
  if (!/<[a-z][\s\S]*>/i.test(raw)) {
    return raw.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  }
  const text = raw
    .replace(/<script[\s\S]*?<\/script>/gi, "\n")
    .replace(/<style[\s\S]*?<\/style>/gi, "\n")
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article|\/blockquote)\b[^>]*>/gi, "\n")
    .replace(/<(?:p|div|li|tr|h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&mdash;|&ndash;/gi, "—")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  return text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
}

const MONTH_MAP = {
  january: "01", february: "02", march: "03", april: "04", may: "05", june: "06",
  july: "07", august: "08", september: "09", october: "10", november: "11", december: "12",
  jan: "01", feb: "02", mar: "03", apr: "04", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

export function extractDateFromText(text) {
  const s = String(text || "");
  const iso = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(s);
  if (iso) return iso[1];
  const mdy = /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(20\d{2})\b/i.exec(s);
  if (mdy) {
    const mm = MONTH_MAP[mdy[1].toLowerCase()];
    if (mm) return `${mdy[3]}-${mm}-${String(mdy[2]).padStart(2, "0")}`;
  }
  const dmy = /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b/i.exec(s);
  if (dmy) {
    const mm = MONTH_MAP[dmy[2].toLowerCase()];
    if (mm) return `${dmy[3]}-${mm}-${String(dmy[1]).padStart(2, "0")}`;
  }
  return "";
}

const OSCARS_NEXT_HEADING_RE = /^(?:ANIMATED SHORT FILM|CASTING|COSTUME DESIGN|DIRECTING|DOCUMENTARY FEATURE FILM|DOCUMENTARY SHORT FILM|FILM EDITING|INTERNATIONAL FEATURE FILM|LIVE ACTION SHORT FILM|MAKEUP AND HAIRSTYLING|MUSIC \(ORIGINAL SCORE\)|MUSIC \(ORIGINAL SONG\)|ORIGINAL SCORE|ORIGINAL SONG|PRODUCTION DESIGN|SOUND|VISUAL EFFECTS|WRITING|BEST PICTURE|ACTOR IN A|ACTRESS IN A|FOLLOW THE ACADEMY|ABOUT THE ACADEMY|PRESS CONTACTS?|SHARE THIS|RELATED NEWS|MORE NEWS|FOR IMMEDIATE RELEASE)$/i;

const OSCARS_BOILERPLATE_RE = /\b(will advance|advance in the|branch members|preliminary round|voting|nominations will be announced|ceremony will be held|eligible films|alphabetical order|members of the|academy of motion picture|press release|for immediate release|los angeles|beverly hills|oscars\.org|abc|hulu|share|print|copyright|all rights reserved)\b/i;

/**
 * Layer 1 Deterministic Parser for press.oscars.org announcements (0 Gemini API calls).
 * Extracts exact CINEMATOGRAPHY shortlist/nominees/winners list verbatim.
 */
export function parseOscarsPressRelease(htmlOrText, sourceUrl = "") {
  const lines = htmlToStructuredLines(htmlOrText);
  if (!lines.length) return null;
  const joined = lines.join("\n");

  const ordMatch = /\b(\d{2,3})(?:st|nd|rd|th)\s+Oscars?\b/i.exec(joined)
    || /\b(\d{2,3})(?:st|nd|rd|th)\s+Academy\s+Awards?\b/i.exec(joined)
    || /(\d{2,3})(?:st|nd|rd|th)-oscars/i.exec(sourceUrl);
  const ord = ordMatch ? Number(ordMatch[1]) : 0;
  const ceremonyYear = ord ? ord + 1928 : (Number(/\b(202[6-9]|203\d)\b/.exec(joined)?.[1]) || 0);
  if (!ceremonyYear) return null;
  const filmYear = ceremonyYear - 1;

  const isShortlist = /\bshortlists?\b/i.test(sourceUrl + " " + lines.slice(0, 12).join(" "));
  const isWinners = /\bwinners?\b/i.test(sourceUrl + " " + lines.slice(0, 12).join(" ")) && !isShortlist;
  const isNominees = /\bnominations?\b|\bnominees?\b/i.test(sourceUrl + " " + lines.slice(0, 12).join(" ")) && !isShortlist && !isWinners;
  const stage = isShortlist ? "shortlist" : isWinners ? "winners" : isNominees ? "nominated" : "";
  if (!stage) return null;

  const headingIdx = lines.findIndex((l) => /^(?:best\s+)?cinematography$/i.test(l.replace(/[:\s]+$/g, "")));
  if (headingIdx < 0) return null;

  const nominees = [];
  const seen = new Set();
  for (let i = headingIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    const cleanHeading = line.replace(/[:\s]+$/g, "");
    if (OSCARS_NEXT_HEADING_RE.test(cleanHeading)) break;
    // Stop on another ALL-CAPS category heading after we already collected titles
    if (nominees.length > 0 && /^[A-Z][A-Z\s()&-]{4,}$/.test(cleanHeading) && !/^[A-Z]{2,5}$/.test(cleanHeading)) break;
    if (OSCARS_BOILERPLATE_RE.test(line)) continue;
    if (line.length > 120 || line.length < 2) continue;
    if (/^\d+\s+films?\b/i.test(line)) continue;

    // Handle "Title" or "Title – Cinematographer" or "Title (Winner)"
    let winner = false;
    let cleaned = line.replace(/^[•·\-–—*]\s*/, "").trim();
    if (/\b(?:winner|\(winner\))\b/i.test(cleaned)) {
      winner = true;
      cleaned = cleaned.replace(/\s*(?:\(winner\)|[-–—]\s*winner|\bwinner\b)\s*/gi, "").trim();
    }
    cleaned = cleaned.replace(/^[“"']+|[”"']+$/g, "").trim();
    if (!cleaned || cleaned.length > 90) continue;

    let film = cleaned;
    let dop = "";
    const splitMatch = /^(.+?)\s+[–—-]\s+([A-Z][\p{L}'’.\-\s]{2,50})$/u.exec(cleaned);
    if (splitMatch && !/\b(?:part|chapter|vol|episode)\b/i.test(splitMatch[2])) {
      film = splitMatch[1].replace(/^[“"']+|[”"']+$/g, "").trim();
      dop = splitMatch[2].trim();
    }
    const k = normKey(film);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    nominees.push({
      film,
      ...(dop ? { cinematographer: dop } : {}),
      ...(winner ? { winner: true } : {}),
    });
  }

  if (nominees.length < 3) return null;
  const announcedAt = extractDateFromText(lines.slice(0, 20).join(" "));
  return {
    hasAnnouncement: true,
    stage,
    ceremonyYear,
    filmYear,
    announcedAt,
    categories: [
      {
        name: "Best Cinematography",
        camera: true,
        nominees,
      },
    ],
  };
}

/**
 * Layer 1 Deterministic Press-Release Parser dispatcher (0 Gemini API calls).
 */
export function parseDeterministicPressRelease(award, htmlOrText, sourceUrl = "") {
  if (!award) return null;
  if (award.id === "oscars" || /press\.oscars\.org/i.test(sourceUrl)) {
    return parseOscarsPressRelease(htmlOrText, sourceUrl);
  }
  return null;
}

/**
 * Strict anti-hallucination verification gate: every extracted film/recipient MUST appear verbatim
 * (normalized substring) in the fetched official announcement text.
 */
export function verifyEntriesAgainstText(categories, pageText) {
  const hay = normKey(pageText);
  if (!hay) return [];
  const verified = [];
  for (const c of Array.isArray(categories) ? categories : []) {
    const kept = (c.nominees || []).filter((n) => {
      const fKey = normKey(n.film);
      const dKey = normKey(n.cinematographer);
      if (fKey && !hay.includes(fKey)) return false;
      if (dKey && !hay.includes(dKey)) {
        // Drop unverified cinematographer credit rather than keeping a hallucinated name
        delete n.cinematographer;
      }
      return Boolean(fKey || dKey);
    });
    if (kept.length) verified.push({ ...c, nominees: kept });
  }
  return verified;
}

export function normalizeAnnouncement(award, parsed, sourceUrl, today, pageText = "") {
  if (!parsed || !parsed.hasAnnouncement) return null;
  const stage = normalizeStage(parsed.stage);
  const year = Number(parsed.ceremonyYear) || 0;
  if (year < 2025 || year > 2035) return null;
  const filmYear = Number(parsed.filmYear) || inferFilmYear(award, year);

  const categories = [];
  for (const c of Array.isArray(parsed.categories) ? parsed.categories : []) {
    const name = String(c?.name || "").trim();
    if (!name) continue;
    const isCam = Boolean(c.camera) || /cinematograph|golden frog|camerimage|photography|meilleure photo|dirección de fotografía|autore della fotografia/i.test(name);
    const seen = new Set();
    const nominees = [];
    for (const n of Array.isArray(c.nominees) ? c.nominees : []) {
      const film = String(n?.film || n?.title || "").replace(/\s*\(\d{4}\)\s*$/, "").trim();
      const dop = String(n?.cinematographer || n?.dopFromPressRelease || "").trim();
      if (!film && !dop) continue;
      const key = `${film.toLowerCase()}|${dop.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      nominees.push({
        ...(film ? { film } : {}),
        ...(dop ? { cinematographer: dop } : {}),
        ...(n?.winner === true ? { winner: true } : {}),
        ...(n?.country ? { country: String(n.country).trim() } : {}),
        ...(n?.notes ? { notes: String(n.notes).trim() } : {}),
      });
    }
    if (!nominees.length) continue;
    categories.push({
      name,
      ...(isCam ? { camera: true } : {}),
      nominees,
    });
  }

  const checkedCategories = pageText ? verifyEntriesAgainstText(categories, pageText) : categories;
  // Put Cinematography categories first
  checkedCategories.sort((a, b) => Number(Boolean(b.camera)) - Number(Boolean(a.camera)));
  if (!checkedCategories.length || !checkedCategories.some((c) => c.camera)) return null;

  const announcedAt = /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.announcedAt || "")) ? parsed.announcedAt : today;
  const edition = typeof award.editionFmt === "function" ? award.editionFmt(year) : formatEdition(award, year);
  return {
    id: award.id,
    year,
    filmYear,
    ceremonyYear: year,
    edition,
    stage,
    announcedAt,
    source: sourceUrl,
    categories: checkedCategories,
  };
}

/**
 * 3-Stage merge: shortlist/longlist (1) -> nominated/nominees (2) -> winners (3).
 * Never downgrades. When nominees/winners replace a shortlist/longlist, preserves the prior shortlist in `shortlists`.
 */
export function mergeWatchedAnnouncement(conf, candidate) {
  if (!conf || !Array.isArray(conf.announcements) || !candidate) return false;
  const idx = conf.announcements.findIndex((a) => a.id === candidate.id && Number(a.year) === Number(candidate.year));
  if (idx < 0) {
    conf.announcements.push(candidate);
    return true;
  }
  const existing = conf.announcements[idx];
  const oldRank = STAGE_RANK[existing.stage] || 0;
  const newRank = STAGE_RANK[candidate.stage] || 0;
  // Never downgrade nominated -> shortlist, or winners -> nominated
  if (newRank < oldRank) return false;
  if (newRank === oldRank && (existing.categories?.length || 0) >= candidate.categories.length) {
    // Allow enriching filmYear/ceremonyYear or filling missing DoP credits without overwriting valid data
    let enriched = false;
    if (!existing.filmYear && candidate.filmYear) { existing.filmYear = candidate.filmYear; enriched = true; }
    if (!existing.ceremonyYear && candidate.ceremonyYear) { existing.ceremonyYear = candidate.ceremonyYear; enriched = true; }
    return enriched;
  }
  // Preserve prior shortlist/longlist underneath when promoting to nominated/winners
  let preserved = {};
  if (oldRank === 1 && newRank >= 2 && Array.isArray(existing.categories) && existing.categories.length) {
    preserved = {
      shortlists: existing.categories.map((c) => ({
        ...c,
        stage: existing.stage || "shortlist",
        source: existing.source || undefined,
        announcedAt: existing.announcedAt || undefined,
      })),
      shortlistSource: existing.source || undefined,
      shortlistAnnouncedAt: existing.announcedAt || undefined,
    };
  } else if (Array.isArray(existing.shortlists) && existing.shortlists.length) {
    preserved = {
      shortlists: existing.shortlists,
      ...(existing.shortlistSource ? { shortlistSource: existing.shortlistSource } : {}),
      ...(existing.shortlistAnnouncedAt ? { shortlistAnnouncedAt: existing.shortlistAnnouncedAt } : {}),
    };
  }
  conf.announcements[idx] = { ...existing, ...candidate, ...preserved };
  return true;
}

/**
 * Step A — Zero-API Official Press-Room URL Discovery.
 * Fetches official listing URLs, extracts links matching `urlMatchPatterns`, and filters out `seenPressUrls`.
 */
export async function discoverOfficialAnnouncementUrls(award, { fetchImpl = fetch, seenPressUrls = new Set(), timeoutMs = 12000 } = {}) {
  const patterns = (award.urlMatchPatterns || []).map((p) => {
    try { return new RegExp(p, "i"); } catch { return null; }
  }).filter(Boolean);
  const discovered = [];
  const seenLocal = new Set();

  for (const listUrl of award.urls || award.officialUrls || []) {
    try {
      const r = await fetchImpl(listUrl, {
        headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r || !r.ok) continue;
      const html = await r.text();
      const base = r.url || listUrl;
      for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
        let abs = "";
        try { abs = new URL(m[1], base).href; } catch { continue; }
        if (!/^https?:\/\//i.test(abs)) continue;
        if (seenLocal.has(abs) || seenPressUrls.has(abs)) continue;
        if (patterns.length && !patterns.some((re) => re.test(abs))) continue;
        seenLocal.add(abs);
        discovered.push(abs);
      }
    } catch {
      // Polite per-site fault isolation: never crash the run
    }
  }
  return discovered.slice(0, 6);
}

/**
 * Step C — Automatic DoP & Film Enrichment via existing Gazette metadata & optional TMDB API.
 * Leaves unverified DoP credits unset (never guesses).
 */
export async function enrichAwardEntries(announcement, {
  filmMeta = null,
  existingAnnouncements = [],
  tmdbToken = process.env.TMDB_API_KEY || "",
  fetchImpl = fetch,
} = {}) {
  if (!announcement || !Array.isArray(announcement.categories)) return announcement;
  const filmYear = Number(announcement.filmYear) || inferFilmYear(announcement, announcement.year);

  // Build local lookup by normalized film title from film-metadata.json + existing announcements
  const localByTitle = new Map();
  const filmsList = Array.isArray(filmMeta?.films) ? filmMeta.films : (Array.isArray(filmMeta) ? filmMeta : Object.values(filmMeta?.byId || filmMeta || {}));
  for (const f of filmsList) {
    if (!f || typeof f !== "object") continue;
    const t = f.t || f.title || "";
    const k = normKey(t);
    if (!k) continue;
    const fy = Number(f.y || f.year || f.releaseYear || 0);
    if (fy && filmYear && Math.abs(fy - filmYear) > 1) continue;
    if (!localByTitle.has(k)) localByTitle.set(k, f);
  }
  for (const ann of existingAnnouncements || []) {
    for (const c of ann?.categories || []) {
      for (const n of c?.nominees || []) {
        const k = normKey(n?.film);
        if (!k || !n?.cinematographer) continue;
        if (!localByTitle.has(k)) localByTitle.set(k, { dop: [n.cinematographer], imdb: n.imdb, tmdbId: n.tmdbId });
      }
    }
  }

  const tmdbHeaders = tmdbToken
    ? (tmdbToken.length > 40 ? { Authorization: `Bearer ${tmdbToken}`, Accept: "application/json" } : { Accept: "application/json" })
    : null;
  const tmdbUrl = (p) => {
    if (!tmdbToken) return "";
    const sep = p.includes("?") ? "&" : "?";
    return tmdbToken.length > 40 ? `https://api.themoviedb.org/3${p}` : `https://api.themoviedb.org/3${p}${sep}api_key=${encodeURIComponent(tmdbToken)}`;
  };

  for (const cat of announcement.categories) {
    for (const entry of cat.nominees || []) {
      if (!entry.film) continue;
      const k = normKey(entry.film);
      const local = localByTitle.get(k);
      if (local) {
        if (!entry.cinematographer) {
          const dop = Array.isArray(local.dop) ? local.dop[0] : (local.dop || "");
          if (dop) entry.cinematographer = String(dop).trim();
        }
        if (!entry.imdb && (local.imdb || local.im)) entry.imdb = String(local.imdb || local.im);
        if (!entry.tmdbId && local.tmdbId) entry.tmdbId = Number(local.tmdbId);
        if (!entry.img && local.img) entry.img = String(local.img);
      }

      // Optional TMDB fallback strictly filtered by filmYear ± 1
      if ((!entry.cinematographer || !entry.imdb) && tmdbToken) {
        try {
          const sr = await fetchImpl(tmdbUrl(`/search/movie?query=${encodeURIComponent(entry.film)}&year=${filmYear}`), {
            headers: tmdbHeaders,
            signal: AbortSignal.timeout(8000),
          });
          if (!sr || !sr.ok) continue;
          const sd = await sr.json();
          const match = (sd?.results || []).find((m) => {
            const my = Number(String(m.release_date || "").slice(0, 4)) || 0;
            const titleHit = normKey(m.title) === k || normKey(m.original_title) === k;
            return titleHit && (!my || Math.abs(my - filmYear) <= 1);
          });
          if (!match?.id) continue;
          if (!entry.tmdbId) entry.tmdbId = match.id;
          if (!entry.img && match.poster_path) entry.img = `https://image.tmdb.org/t/p/w342${match.poster_path}`;

          const cr = await fetchImpl(tmdbUrl(`/movie/${match.id}?append_to_response=credits,external_ids`), {
            headers: tmdbHeaders,
            signal: AbortSignal.timeout(8000),
          });
          if (!cr || !cr.ok) continue;
          const cd = await cr.json();
          if (!entry.imdb && cd?.external_ids?.imdb_id) entry.imdb = cd.external_ids.imdb_id;
          if (!entry.cinematographer) {
            const dops = (cd?.credits?.crew || [])
              .filter((p) => p?.job === "Director of Photography" && p?.name)
              .map((p) => p.name.trim());
            if (dops.length) entry.cinematographer = [...new Set(dops)].join(", ");
          }
        } catch {
          // Leave unverified DoP unset; never guess
        }
      }
    }
  }
  return announcement;
}

/**
 * Step E — Concise Telegram Alert for newly discovered awards announcements.
 */
export async function sendAwardsTelegramAlert(updates, {
  token = process.env.TG_BOT_TOKEN || "",
  chatId = process.env.TG_CHAT_ID || "",
  fetchImpl = fetch,
} = {}) {
  if (!token || !chatId || !Array.isArray(updates) || !updates.length) {
    return { sent: false, reason: !updates?.length ? "no_updates" : "missing_secrets" };
  }
  const escHtml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = updates.map((u) => {
    const stageLabel = u.stage === "shortlist" ? "Shortlist" : u.stage === "longlist" ? "Longlist" : u.stage === "winners" ? "Winners" : "Nominees";
    const camCat = (u.categories || []).find((c) => c.camera) || (u.categories || [])[0];
    const count = camCat?.nominees?.length || 0;
    return `• <b>${escHtml(u.edition || u.id)}</b> — <b>${escHtml(stageLabel)}</b> (${count} films)\n  <a href="${escHtml(u.source)}">Official announcement</a>`;
  });
  const text = `🏆 <b>Awards &amp; Festivals Update</b>\n\n${lines.join("\n\n")}`;
  try {
    const r = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10000),
    });
    return { sent: Boolean(r && r.ok), status: r?.status || 0 };
  } catch (err) {
    return { sent: false, error: err?.message || String(err) };
  }
}

export async function runWatchAwards({
  root = ROOT,
  dataDir = DATA_DIR,
  dryRun = process.argv.includes("--dry-run"),
  targetUrl = (() => { const i = process.argv.indexOf("--url"); return i > -1 ? process.argv[i + 1] : ""; })(),
  fetchImpl = fetch,
  geminiFn = callGeminiJSON,
  tmdbToken = process.env.TMDB_API_KEY || "",
  now = Date.now(),
} = {}) {
  const confPath = path.join(root, "config", "festival-nominations.json");
  const conf = readJson(confPath, null);
  if (!conf || !Array.isArray(conf.announcements)) {
    throw new Error("config/festival-nominations.json is missing or invalid");
  }

  const sources = loadAwardsSources(root);
  const awardsToCheck = sources.length ? sources : WATCHED_AWARDS;
  const cachePath = path.join(dataDir, "ai-cache-awards.json");
  const cache = loadAiCache(cachePath);
  if (!Array.isArray(cache.seenPressUrls)) cache.seenPressUrls = [];
  const seenPressUrls = new Set(cache.seenPressUrls);

  const filmMeta = readJson(path.join(dataDir, "film-metadata.json"), null)
    || readJson(path.join(root, "data", "film-metadata.json"), null);

  const today = new Date(now).toISOString().slice(0, 10);
  const curYear = new Date(now).getUTCFullYear();
  const curMonth = new Date(now).getUTCMonth() + 1;
  const targetYears = [curYear, curYear + 1];
  const hasKey = geminiFn !== callGeminiJSON || hasGeminiKey();

  const added = [];
  const mergedObjects = [];
  let stop = false;

  for (const award of awardsToCheck) {
    if (stop) break;

    // If --url is given, only run for the matching award
    if (targetUrl) {
      const hostMatch = (award.urls || []).some((u) => {
        try { return new URL(u).hostname === new URL(targetUrl).hostname; } catch { return false; }
      });
      if (!hostMatch) continue;
    } else {
      // Skip if already have final winners for target ceremony years
      const alreadyWinners = conf.announcements.some((a) => a.id === award.id && targetYears.includes(Number(a.year)) && (a.stage === "winners" || a.stage === "winner"));
      if (alreadyWinners) continue;
      // Outside typical window, only check top 5 core craft awards unless dry-run/manual
      const win = Array.isArray(award.typicalWindow) ? award.typicalWindow : [];
      const inWindow = !win.length || win.includes(curMonth);
      const isCore = ["oscars", "bafta", "asc", "bsc", "camerimage"].includes(award.id);
      if (!inWindow && !isCore) continue;
    }

    // Step A: Zero-API press-room link discovery + direct URLs
    const discovered = targetUrl
      ? [targetUrl]
      : await discoverOfficialAnnouncementUrls(award, { fetchImpl, seenPressUrls });
    const urlsToInspect = discovered.length ? discovered : (award.urls || []);

    for (const url of urlsToInspect) {
      if (stop) break;
      if (!targetUrl && seenPressUrls.has(url)) continue;

      let rawHtml = "";
      let pageText = "";
      let finalUrl = url;
      let status = 0;
      try {
        const r = await fetchImpl(url, {
          headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,text/plain" },
          signal: AbortSignal.timeout(15000),
        });
        status = r?.status || 0;
        if (!r || !r.ok) {
          console.log(`[watch-awards] ${award.id} (${url}): HTTP ${status}, skipping.`);
          continue;
        }
        finalUrl = r.url || url;
        rawHtml = await r.text();
        pageText = htmlToStructuredLines(rawHtml).join("\n").slice(0, 24000);
      } catch {
        const fallback = await fetchReadableArticle(url, fetchImpl, { maxChars: 24000 });
        if (!fallback.ok) {
          console.log(`[watch-awards] ${award.id} (${url}): HTTP ${fallback.status}, skipping.`);
          continue;
        }
        finalUrl = fallback.finalUrl || url;
        pageText = fallback.text;
      }
      if (!pageText || pageText.length < 40) continue;
      const h = contentHash(pageText);
      if (!targetUrl && cacheHas(cache, `${award.id}:${finalUrl}`, h, { ttlDays: 30, now })) {
        continue;
      }

      // Step B Layer 1: Deterministic parser (0 Gemini API calls)
      let parsed = parseDeterministicPressRelease(award, rawHtml || pageText, finalUrl);
      let usedDeterministic = Boolean(parsed?.hasAnnouncement);

      // Step B Layer 2: Gemini Structured Extraction fallback (only when Layer 1 didn't parse & key is available)
      if (!parsed && hasKey) {
        const systemInstruction = [
          "You monitor official film & cinematography award announcements for The DoP Gazette.",
          "Extract ONLY verified official shortlists, longlists, nominations, or winners from the page text.",
          "Rules:",
          "- Set `hasAnnouncement: false` if the page is only a general landing page, call for entries, predictions, or an older year.",
          "- Prioritize Cinematography (`camera: true`), then Best Film/Picture and major craft categories.",
          "- STRICT ANTI-HALLUCINATION: Every film title and cinematographer MUST appear verbatim in the fetched text. Leave cinematographer empty if not stated.",
        ].join("\n");

        const res = await geminiFn({
          tier: "craft",
          prompt: `Target Award: ${award.name} (ceremony years ${targetYears.join(" or ")})\nURL: ${finalUrl}\n\nPage Text:\n${pageText}`,
          systemInstruction,
          responseSchema: AWARDS_PARSE_SCHEMA,
          temperature: 0.1,
          maxOutputTokens: 4096,
        });
        if (!res.ok) {
          console.warn(`[watch-awards] Gemini error for ${award.id}: ${res.reason} (${res.error})`);
          if (outOfQuota(res)) { stop = true; break; }
          continue;
        }
        parsed = res.data;
      } else if (!parsed && !hasKey) {
        continue;
      }

      cacheSet(cache, `${award.id}:${finalUrl}`, { has: Boolean(parsed?.hasAnnouncement), deterministic: usedDeterministic }, h, now);
      if (discovered.includes(url)) {
        seenPressUrls.add(url);
        seenPressUrls.add(finalUrl);
      }

      const normalized = normalizeAnnouncement(award, parsed, finalUrl, today, usedDeterministic ? "" : pageText);
      if (!normalized) continue;

      // Step C: Enrich with existing metadata / TMDB (never guesses missing DoP)
      await enrichAwardEntries(normalized, { filmMeta, existingAnnouncements: conf.announcements, tmdbToken, fetchImpl });

      if (mergeWatchedAnnouncement(conf, normalized)) {
        added.push(`${normalized.id} ${normalized.year} (${normalized.stage}, ${normalized.categories.length} cats)`);
        mergedObjects.push(normalized);
        console.log(`[watch-awards] Detected & merged: ${added[added.length - 1]}`);
      }
    }
  }

  cache.seenPressUrls = [...seenPressUrls].slice(-2000);
  const changed = added.length > 0;
  if (!dryRun) {
    try { saveAiCache(cachePath, cache, { maxEntries: 500, ttlDays: 60, now }); } catch {}
    if (changed) {
      fs.writeFileSync(confPath, JSON.stringify(conf, null, 2) + "\n", "utf8");
      await sendAwardsTelegramAlert(mergedObjects, { fetchImpl });
    }
  }
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\nsummary=${added.join("; ")}\n`);
  }
  console.log(`[watch-awards] Done: changed=${changed}, updates=${added.length}${dryRun ? " (dry-run)" : ""}`);
  return { changed, skipped: !hasKey && !changed, added, merged: mergedObjects };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runWatchAwards();
}
