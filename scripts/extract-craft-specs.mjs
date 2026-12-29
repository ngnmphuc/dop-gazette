#!/usr/bin/env node
// Evidence-Based Craft Specs Extraction & New Lighting Auto-Discovery
//   Layer 1 (Deterministic, 0 Gemini calls): scans repo data using canonical catalog aliases.
//   Layer 2 (Gemini Flash-Lite, tier "lite", 5s pacing, 18K char cap, 429 circuit breaker):
//     - Task A: Film Specs & Why-Chosen Quotes from unprocessed craft interviews & media transcripts.
//     - Task B: Latest Lighting & Control Tech Auto-Discovery -> data/lighting-discovered.json.
// Strict rules:
//   - Lighting is strictly standalone: NEVER link films or interviews to lighting items.
//   - Every extracted film spec, lighting discovery, and whyChosen quote MUST have a verified sourceUrl.
//   - Never invent specs, stop-loss numbers, credits, URLs, or quotes.
import fs from "node:fs";
import path from "node:path";
import {
  loadCraftCatalog,
  matchCameras,
  matchLenses,
  matchLensFilters,
  normalizeAspectRatio,
  matchNegatives,
  normCraftText,
  allLightingItems,
  buildCatalogIndex,
} from "./lib/craft-catalog.mjs";
import { callGeminiJSON, hasGeminiKey, outOfQuota, capText } from "./lib/gemini.mjs";
import { loadAiCache, cacheHas, cacheSet, saveAiCache, contentHash } from "./lib/ai-cache.mjs";

const MAX_INPUT_CHARS = 18000;
const VALID_FILM_PILLARS = new Set(["cameras", "lenses", "lensFilters", "aspectRatios", "negatives"]);
const GEAR_OUTLETS_RE = /cined|newsshooter|no film school|ymcinema|y\.m\.cinema|american cinematographer|british cinematographer|fd times|film and digital times|lighting|cinematography/i;
const LIGHTING_GEAR_RE = /\b(led|cob|fresnel|panel|tube|softbox|reflector|crls|dmx|crmx|wireless dmx|console|dimmer|aputure|nanlux|nanlite|godox|knowled|arri\s+skypanel|arri\s+orbiter|creamsource|litegear|astera|quasar|lightbridge|lumenradio|ratpac|fiilex|kino\s+flo|mole-richardson|dedolight|hmi|tungsten)\b/i;

function readJsonSafe(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, filePath);
}

function isValidHttpUrl(u) {
  return typeof u === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(u.trim());
}

function slugifyId(brand, name) {
  const base = normCraftText(`${brand || ""} ${name || ""}`)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || "lighting-item";
}

function uniq(arr) {
  return [...new Set((arr || []).filter(Boolean))];
}

function filmKeyOf(imdbId, title, year) {
  const id = String(imdbId || "").trim().toLowerCase();
  if (/^tt\d{6,}$/.test(id)) return id;
  const t = normCraftText(title || "").replace(/[^a-z0-9]+/g, "");
  const y = Number(year) || 0;
  return t ? `${t}|${y}` : "";
}

/**
 * Sanitize & verify a single Gemini-extracted film spec record against canonical catalog & sourceUrl.
 * Rejects any quote or spec without verified sourceUrl or valid canonical itemId.
 */
export function sanitizeExtractedFilm(raw, { catalog, sourceUrl, sourceName = "" }) {
  if (!raw || typeof raw !== "object") return null;
  if (!isValidHttpUrl(sourceUrl)) return null;

  const title = String(raw.filmTitle || raw.title || "").trim();
  if (!title || title.length < 2) return null;

  const year = Number(raw.year) || null;
  const imdbId = /^tt\d{6,}$/i.test(String(raw.imdbId || "").trim()) ? String(raw.imdbId).trim() : null;
  const dop = String(raw.dop || "").trim() || null;

  const byId = buildCatalogIndex(catalog);

  // Normalize cameras, lenses, filters, negatives via ID or alias match
  const normList = (arr, pillar, matcher) => {
    const out = [];
    for (const v of Array.isArray(arr) ? arr : []) {
      const s = String(v || "").trim();
      if (!s) continue;
      if (byId[pillar].has(s)) out.push(s);
      else out.push(...matcher(s, catalog));
    }
    return uniq(out);
  };

  const cameras = normList(raw.cameras, "cameras", matchCameras);
  const lenses = normList(raw.lenses, "lenses", matchLenses);
  const lensFilters = normList(raw.lensFilters, "lensFilters", matchLensFilters);
  const negatives = normList(raw.negatives, "negatives", matchNegatives);
  const aspectRatio = raw.aspectRatio
    ? (byId.aspectRatios.has(String(raw.aspectRatio).trim())
      ? String(raw.aspectRatio).trim()
      : normalizeAspectRatio(String(raw.aspectRatio), catalog))
    : null;

  const whyChosen = [];
  for (const q of Array.isArray(raw.whyChosen) ? raw.whyChosen : []) {
    if (!q || typeof q !== "object") continue;
    const pillar = String(q.pillar || "").trim();
    if (!VALID_FILM_PILLARS.has(pillar)) continue; // Strictly excludes "lighting"
    let itemId = String(q.itemId || "").trim();
    if (!byId[pillar].has(itemId)) {
      if (pillar === "cameras") itemId = matchCameras(itemId, catalog)[0] || "";
      else if (pillar === "lenses") itemId = matchLenses(itemId, catalog)[0] || "";
      else if (pillar === "lensFilters") itemId = matchLensFilters(itemId, catalog)[0] || "";
      else if (pillar === "aspectRatios") itemId = normalizeAspectRatio(itemId, catalog) || "";
      else if (pillar === "negatives") itemId = matchNegatives(itemId, catalog)[0] || "";
    }
    if (!itemId || !byId[pillar].has(itemId)) continue;

    const quote = String(q.quote || "").replace(/\s+/g, " ").trim();
    if (quote.length < 20 || quote.length > 360) continue;

    // Enforce verified sourceUrl: always bind to the actual fetched document URL
    const qUrl = isValidHttpUrl(q.sourceUrl) && q.sourceUrl.trim() === sourceUrl.trim() ? q.sourceUrl.trim() : sourceUrl.trim();
    if (!isValidHttpUrl(qUrl)) continue;

    whyChosen.push({
      pillar,
      itemId,
      dop: String(q.dop || dop || "").trim() || null,
      quote,
      sourceName: String(q.sourceName || sourceName || "").trim(),
      sourceUrl: qUrl,
    });
  }

  if (!cameras.length && !lenses.length && !lensFilters.length && !aspectRatio && !negatives.length && !whyChosen.length) {
    return null;
  }

  return {
    key: filmKeyOf(imdbId, title, year),
    title,
    year,
    imdbId,
    dop,
    cameras,
    lenses,
    lensFilters,
    aspectRatio,
    negatives,
    whyChosen,
    sourceUrl: sourceUrl.trim(),
    sourceName: sourceName || "",
  };
}

/**
 * Sanitize a Gemini-discovered lighting gear entry against canonical subcategories & sourceUrl.
 */
export function sanitizeLightingDiscovery(raw, { catalog, sourceUrl, sourceName = "", fallbackImageUrl = null }) {
  if (!raw || typeof raw !== "object") return null;
  if (!isValidHttpUrl(sourceUrl)) return null;

  const validSubcats = new Set((catalog?.lightingSubcategories || []).map((s) => s.id));
  const name = String(raw.name || "").trim();
  const brand = String(raw.brand || "").trim();
  const subcategory = String(raw.subcategory || "").trim();
  if (!name || name.length < 3 || !brand || !validSubcats.has(subcategory)) return null;

  // Reject if already in canonical lighting catalog
  const existingNames = new Set(allLightingItems(catalog).map((x) => normCraftText(x.name)));
  if (existingNames.has(normCraftText(name)) || existingNames.has(normCraftText(`${brand} ${name}`))) {
    return null;
  }

  const releaseYear = Number(raw.releaseYear);
  const specs = {};
  if (raw.specs && typeof raw.specs === "object") {
    for (const [k, v] of Object.entries(raw.specs)) {
      if (v === null || v === undefined || v === "") continue;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        specs[k] = v;
      }
    }
  }

  const highlights = (Array.isArray(raw.highlights) ? raw.highlights : [])
    .map((h) => String(h || "").trim())
    .filter((h) => h.length >= 10 && h.length <= 240)
    .slice(0, 5);

  const imageUrl = isValidHttpUrl(fallbackImageUrl) ? fallbackImageUrl.trim() : null;

  return {
    id: slugifyId(brand, name),
    name,
    brand,
    subcategory,
    releaseYear: Number.isFinite(releaseYear) && releaseYear >= 2020 && releaseYear <= 2035 ? releaseYear : null,
    specs,
    highlights,
    imageUrl,
    sourceUrl: sourceUrl.trim(),
    sourceName: sourceName || "",
    autoDiscovered: true,
    isNew: true,
  };
}

/**
 * Layer 1 (Deterministic — 0 Gemini calls):
 * Scans existing repo JSON files and extracts canonical craft specs for every film.
 */
export function runDeterministicExtraction({ root = process.cwd(), dataDir = path.join(root, "data") } = {}) {
  const catalog = loadCraftCatalog(root);
  const filmsMap = new Map();

  const upsert = (rec) => {
    const key = filmKeyOf(rec.imdbId, rec.title, rec.year);
    if (!key) return;
    const prev = filmsMap.get(key) || {
      key,
      title: rec.title || "",
      year: rec.year || null,
      imdbId: rec.imdbId || null,
      dop: rec.dop || null,
      backdropPath: rec.backdropPath || null,
      cameras: [],
      lenses: [],
      lensFilters: [],
      aspectRatio: null,
      negatives: [],
      festivals: [],
      awards: [],
      imdbRating: null,
      acclaimed: false,
      whyChosen: [],
      sources: [],
    };
    if (!prev.title && rec.title) prev.title = rec.title;
    if (!prev.year && rec.year) prev.year = Number(rec.year) || null;
    if (!prev.imdbId && rec.imdbId) prev.imdbId = rec.imdbId;
    if (!prev.dop && rec.dop) prev.dop = rec.dop;
    if (!prev.backdropPath && rec.backdropPath) prev.backdropPath = rec.backdropPath;
    if (rec.imdbRating && (!prev.imdbRating || rec.imdbRating > prev.imdbRating)) prev.imdbRating = rec.imdbRating;
    if (rec.acclaimed) prev.acclaimed = true;

    prev.cameras = uniq([...prev.cameras, ...(rec.cameras || [])]);
    prev.lenses = uniq([...prev.lenses, ...(rec.lenses || [])]);
    prev.lensFilters = uniq([...prev.lensFilters, ...(rec.lensFilters || [])]);
    prev.negatives = uniq([...prev.negatives, ...(rec.negatives || [])]);
    if (!prev.aspectRatio && rec.aspectRatio) prev.aspectRatio = rec.aspectRatio;
    prev.festivals = uniq([...prev.festivals, ...(rec.festivals || [])]);
    prev.awards = uniq([...prev.awards, ...(rec.awards || [])]);
    if (rec.source) prev.sources = uniq([...prev.sources, rec.source]);
    filmsMap.set(key, prev);
  };

  // 1. data/techniques.json
  const techniques = readJsonSafe(path.join(dataDir, "techniques.json"), null);
  const techFilms = Array.isArray(techniques?.films) ? techniques.films : Array.isArray(techniques) ? techniques : [];
  for (const f of techFilms) {
    const title = f.t || f.title || "";
    const year = Number(f.y || f.year) || null;
    const imdbId = f.imdb || f.imdbId || null;
    const dop = f.dop || null;
    const blob = [
      f.kit,
      f.cam,
      f.lens,
      f.neg,
      ...(Array.isArray(f.techs) ? f.techs.map((x) => `${x.n || ""} ${x.x || ""}`) : []),
    ].filter(Boolean).join(" | ");
    upsert({
      title,
      year,
      imdbId,
      dop,
      backdropPath: f.backdropPath || f.backdrop || null,
      cameras: matchCameras(blob, catalog),
      lenses: matchLenses(blob, catalog),
      lensFilters: matchLensFilters(blob, catalog),
      aspectRatio: normalizeAspectRatio(f.ar || blob, catalog),
      negatives: matchNegatives(blob, catalog),
      source: "techniques",
    });
  }

  // 2. data/film-metadata.json
  const filmMeta = readJsonSafe(path.join(dataDir, "film-metadata.json"), null);
  const metaEntries = filmMeta && typeof filmMeta === "object"
    ? (Array.isArray(filmMeta.films) ? filmMeta.films : Object.values(filmMeta.byId || filmMeta.items || filmMeta))
    : [];
  for (const m of metaEntries) {
    if (!m || typeof m !== "object") continue;
    const title = m.t || m.title || "";
    const year = Number(m.y || m.year) || null;
    const imdbId = m.imdb || m.imdbId || m.id || null;
    if (!title && !imdbId) continue;
    const kitText = [m.kit, m.cam, m.camera, m.lens, m.lenses, m.neg, m.negativeFormat, m.format].filter(Boolean).join(" | ");
    const arText = [m.ar, m.aspectRatio].filter(Boolean).join(" ");
    upsert({
      title,
      year,
      imdbId: /^tt\d{6,}$/i.test(String(imdbId || "")) ? String(imdbId) : null,
      dop: m.dop || m.cinematographer || null,
      backdropPath: m.backdropPath || m.backdrop_path || m.backdrop || null,
      cameras: matchCameras(kitText, catalog),
      lenses: matchLenses(kitText, catalog),
      lensFilters: matchLensFilters(kitText, catalog),
      aspectRatio: normalizeAspectRatio(arText || kitText, catalog),
      negatives: matchNegatives(kitText, catalog),
      festivals: Array.isArray(m.festivals) ? m.festivals : Array.isArray(m.fests) ? m.fests : [],
      awards: Array.isArray(m.awards) ? m.awards : [],
      imdbRating: Number(m.imdbRating || m.rating || 0) || null,
      source: "film-metadata",
    });
  }

  // 3. data/festivals.json
  const fests = readJsonSafe(path.join(dataDir, "festivals.json"), null);
  const festFilms = Array.isArray(fests?.films) ? fests.films : Array.isArray(fests) ? fests : [];
  for (const f of festFilms) {
    const kitText = [f.kit, f.cam, f.lens, f.neg].filter(Boolean).join(" | ");
    const festNames = [
      ...(Array.isArray(f.festivals) ? f.festivals : []),
      ...(Array.isArray(f.fests) ? f.fests.map((x) => (typeof x === "string" ? x : x?.n || x?.name || "")) : []),
      f.fest || "",
    ].filter(Boolean);
    const awardNames = [
      ...(Array.isArray(f.awards) ? f.awards.map((x) => (typeof x === "string" ? x : x?.n || x?.name || "")) : []),
    ].filter(Boolean);
    upsert({
      title: f.t || f.title || "",
      year: Number(f.y || f.year) || null,
      imdbId: f.imdb || f.imdbId || null,
      dop: f.dop || null,
      backdropPath: f.backdropPath || f.backdrop_path || f.backdrop || null,
      cameras: matchCameras(kitText, catalog),
      lenses: matchLenses(kitText, catalog),
      lensFilters: matchLensFilters(kitText, catalog),
      aspectRatio: normalizeAspectRatio(f.ar || kitText, catalog),
      negatives: matchNegatives(kitText, catalog),
      festivals: festNames,
      awards: awardNames,
      imdbRating: Number(f.imdbRating || f.rt || 0) || null,
      acclaimed: true,
      source: "festivals",
    });
  }

  // 4. data/releases.json
  const releases = readJsonSafe(path.join(dataDir, "releases.json"), null);
  const relFilms = Array.isArray(releases?.films) ? releases.films : Array.isArray(releases?.items) ? releases.items : [];
  for (const f of relFilms) {
    const kitText = [f.kit, f.cam, f.lens, f.neg].filter(Boolean).join(" | ");
    upsert({
      title: f.t || f.title || "",
      year: Number(f.y || f.year) || null,
      imdbId: f.imdb || f.imdbId || null,
      dop: f.dop || null,
      backdropPath: f.backdropPath || f.backdrop_path || f.backdrop || null,
      cameras: matchCameras(kitText, catalog),
      lenses: matchLenses(kitText, catalog),
      lensFilters: matchLensFilters(kitText, catalog),
      aspectRatio: normalizeAspectRatio(f.ar || kitText, catalog),
      negatives: matchNegatives(kitText, catalog),
      festivals: Array.isArray(f.fests) ? f.fests : Array.isArray(f.festivals) ? f.festivals : [],
      awards: Array.isArray(f.awards) ? f.awards : [],
      imdbRating: Number(f.imdbRating || 0) || null,
      acclaimed: Array.isArray(f.tags) ? f.tags.includes("acclaimed") : false,
      source: "releases",
    });
  }

  // 5. config/festival-nominations.json (awards metadata enrichment)
  const noms = readJsonSafe(path.join(root, "config", "festival-nominations.json"), null);
  if (noms && typeof noms === "object") {
    const seasons = Array.isArray(noms.seasons) ? noms.seasons : Object.values(noms);
    for (const s of seasons) {
      if (!s || typeof s !== "object") continue;
      const bodyName = s.name || s.award || s.id || "";
      const lists = [s.nominated, s.shortlist, s.winners, s.films].filter(Array.isArray);
      for (const list of lists) {
        for (const item of list) {
          if (!item || typeof item !== "object") continue;
          const t = item.t || item.title || item.film || "";
          if (!t) continue;
          upsert({
            title: t,
            year: Number(item.y || item.year || s.year) || null,
            imdbId: item.imdb || item.imdbId || null,
            dop: item.dop || null,
            awards: [bodyName || item.award || "Awards"].filter(Boolean),
            acclaimed: true,
            source: "festival-nominations",
          });
        }
      }
    }
  }

  return { films: [...filmsMap.values()] };
}

const FILM_EXTRACT_SCHEMA = {
  type: "object",
  properties: {
    films: {
      type: "array",
      items: {
        type: "object",
        properties: {
          filmTitle: { type: "string" },
          year: { type: "integer", nullable: true },
          imdbId: { type: "string", nullable: true },
          dop: { type: "string", nullable: true },
          cameras: { type: "array", items: { type: "string" } },
          lenses: { type: "array", items: { type: "string" } },
          lensFilters: { type: "array", items: { type: "string" } },
          aspectRatio: { type: "string", nullable: true },
          negatives: { type: "array", items: { type: "string" } },
          whyChosen: {
            type: "array",
            items: {
              type: "object",
              properties: {
                pillar: { type: "string" },
                itemId: { type: "string" },
                dop: { type: "string", nullable: true },
                quote: { type: "string" },
                sourceName: { type: "string" },
                sourceUrl: { type: "string" },
              },
              required: ["pillar", "itemId", "quote"],
            },
          },
        },
        required: ["filmTitle"],
      },
    },
  },
  required: ["films"],
};

const LIGHTING_DISCOVER_SCHEMA = {
  type: "object",
  properties: {
    isNewLightingGear: { type: "boolean" },
    name: { type: "string", nullable: true },
    brand: { type: "string", nullable: true },
    subcategory: { type: "string", nullable: true },
    releaseYear: { type: "integer", nullable: true },
    specs: {
      type: "object",
      properties: {
        engine: { type: "string", nullable: true },
        powerW: { type: "string", nullable: true },
        cct: { type: "string", nullable: true },
        mount: { type: "string", nullable: true },
        weatherRating: { type: "string", nullable: true },
        control: { type: "string", nullable: true },
      },
    },
    highlights: { type: "array", items: { type: "string" } },
  },
  required: ["isNewLightingGear"],
};

/**
 * Extract og:image from an article HTML page (best-effort, 0 AI calls).
 */
async function fetchOgImage(url, { fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  if (!isValidHttpUrl(url) || typeof fetchImpl !== "function") return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: { "User-Agent": "TheDoPGazette/1.0", Accept: "text/html" },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 60000);
    const m =
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(html) ||
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i.exec(html);
    if (m && isValidHttpUrl(m[1])) return m[1].trim();
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Layer 2 (Gemini Flash-Lite, tier: "lite") + Layer 1 merge.
 */
export async function extractCraftSpecs({
  root = process.cwd(),
  dataDir = path.join(root, "data"),
  limit = 25,
  dryRun = false,
  apiKey = process.env.GEMINI_API_KEY,
  fetchImpl = globalThis.fetch,
  paceMs,
  quiet = false,
  now = Date.now(),
} = {}) {
  const catalog = loadCraftCatalog(root);
  const cachePath = path.join(dataDir, "ai-cache-craft-extract.json");
  const cache = loadAiCache(cachePath);

  // Layer 1: Deterministic extraction (always runs, 0 Gemini calls)
  const det = runDeterministicExtraction({ root, dataDir });
  const existingExtracted = readJsonSafe(path.join(dataDir, "craft-extracted.json"), { version: 1, films: [] }) || { version: 1, films: [] };
  const existingLighting = readJsonSafe(path.join(dataDir, "lighting-discovered.json"), { version: 1, items: [] }) || { version: 1, items: [] };

  const aiFilmsMap = new Map();
  for (const f of Array.isArray(existingExtracted.aiFilms) ? existingExtracted.aiFilms : []) {
    if (f?.key) aiFilmsMap.set(f.key, f);
  }
  const lightingMap = new Map();
  for (const item of Array.isArray(existingLighting.items) ? existingLighting.items : []) {
    if (item?.id) lightingMap.set(item.id, item);
  }

  let geminiCalls = 0;
  let newFilmExtractions = 0;
  let newLightingDiscoveries = 0;
  let stoppedEarly = false;

  if (hasGeminiKey(apiKey) && limit > 0) {
    const latest = readJsonSafe(path.join(dataDir, "feed", "latest.json"), null);
    const feedItems = Array.isArray(latest?.items) ? latest.items : Array.isArray(latest) ? latest : [];
    const readerCache = readJsonSafe(path.join(dataDir, "reader-cache.json"), {}) || {};
    const mediaSummaries = readJsonSafe(path.join(dataDir, "media-summaries.json"), {}) || {};

    // Gather Task A candidates: craft interviews & media transcripts
    const taskACandidates = [];
    for (const item of feedItems) {
      const url = item?.u || item?.url || item?.link || "";
      if (!isValidHttpUrl(url)) continue;
      const lane = item?.lane || "";
      if (lane === "rejected" || lane === "gear_minor") continue;
      const text = readerCache[url]?.text || item?.text || item?.summary || "";
      if (String(text).length < 300) continue;
      const cacheKey = `film:${url}`;
      const h = contentHash(text.slice(0, 2000));
      if (cacheHas(cache, cacheKey, h, { ttlDays: 365, now })) continue;
      taskACandidates.push({
        cacheKey,
        hash: h,
        sourceUrl: url,
        sourceName: item?.s || item?.source || "",
        title: item?.t || item?.title || "",
        text: capText(text, MAX_INPUT_CHARS),
      });
    }

    // Add media transcripts from data/media-transcripts/*.json
    const transcriptDir = path.join(dataDir, "media-transcripts");
    if (fs.existsSync(transcriptDir)) {
      for (const fname of fs.readdirSync(transcriptDir).filter((f) => f.endsWith(".json"))) {
        const tr = readJsonSafe(path.join(transcriptDir, fname), null);
        const text = tr?.transcript || tr?.text || "";
        const sourceUrl = tr?.url || mediaSummaries?.items?.[fname.replace(/\.json$/, "")]?.url || "";
        if (!isValidHttpUrl(sourceUrl) || String(text).length < 300) continue;
        const cacheKey = `transcript:${fname}`;
        const h = contentHash(text.slice(0, 2000));
        if (cacheHas(cache, cacheKey, h, { ttlDays: 365, now })) continue;
        taskACandidates.push({
          cacheKey,
          hash: h,
          sourceUrl,
          sourceName: tr?.source || "Media Transcript",
          title: tr?.title || fname,
          text: capText(text, MAX_INPUT_CHARS),
        });
      }
    }

    // Gather Task B candidates: recent Gear / Lighting news
    const taskBCandidates = [];
    for (const item of feedItems) {
      const url = item?.u || item?.url || item?.link || "";
      if (!isValidHttpUrl(url)) continue;
      const title = item?.t || item?.title || "";
      const source = item?.s || item?.source || "";
      const body = readerCache[url]?.text || item?.summary || item?.d || "";
      const combined = `${title} ${source} ${body.slice(0, 800)}`;
      if (!LIGHTING_GEAR_RE.test(combined)) continue;
      if (!GEAR_OUTLETS_RE.test(source) && !/\b(announces|unveils|launches|introduces|review|hands-on|first look)\b/i.test(title)) {
        continue;
      }
      const cacheKey = `lighting:${url}`;
      const h = contentHash(`${title}|${body.slice(0, 1000)}`);
      if (cacheHas(cache, cacheKey, h, { ttlDays: 365, now })) continue;
      taskBCandidates.push({
        cacheKey,
        hash: h,
        sourceUrl: url,
        sourceName: source,
        title,
        img: item?.img || null,
        text: capText(`${title}\n\n${body}`, MAX_INPUT_CHARS),
      });
    }

    const subcatList = (catalog.lightingSubcategories || []).map((s) => `${s.id} (${s.name})`).join(", ");

    // Run Task A (up to 75% of limit, leaving room for Task B)
    const taskALimit = Math.max(1, Math.floor(limit * 0.75));
    for (const cand of taskACandidates.slice(0, taskALimit)) {
      if (geminiCalls >= limit) break;
      const prompt = [
        `Extract cinematography technical specs and why-chosen quotes ONLY from the provided source text.`,
        `STRICT RULES:`,
        `- Never invent specs, credits, URLs, or quotes. Only extract items explicitly mentioned in the text.`,
        `- Do NOT extract lighting fixtures or lighting gear here (lighting is standalone).`,
        `- Valid whyChosen pillars: cameras, lenses, lensFilters, aspectRatios, negatives.`,
        `- Set sourceUrl to "${cand.sourceUrl}" and sourceName to "${cand.sourceName}".`,
        ``,
        `Title: ${cand.title}`,
        `Source: ${cand.sourceName} (${cand.sourceUrl})`,
        `Text:\n${cand.text}`,
      ].join("\n");

      geminiCalls++;
      const res = await callGeminiJSON({
        tier: "lite",
        prompt,
        responseSchema: FILM_EXTRACT_SCHEMA,
        maxOutputTokens: 2048,
        temperature: 0.1,
        apiKey,
        fetchImpl,
        paceMs,
        quiet,
      });

      if (outOfQuota(res)) {
        stoppedEarly = true;
        break;
      }
      if (!res.ok || !res.data) continue;

      const extractedFilms = Array.isArray(res.data.films) ? res.data.films : [];
      for (const rf of extractedFilms) {
        const clean = sanitizeExtractedFilm(rf, {
          catalog,
          sourceUrl: cand.sourceUrl,
          sourceName: cand.sourceName,
        });
        if (!clean || !clean.key) continue;
        const prev = aiFilmsMap.get(clean.key);
        if (prev) {
          prev.cameras = uniq([...prev.cameras, ...clean.cameras]);
          prev.lenses = uniq([...prev.lenses, ...clean.lenses]);
          prev.lensFilters = uniq([...prev.lensFilters, ...clean.lensFilters]);
          prev.negatives = uniq([...prev.negatives, ...clean.negatives]);
          if (!prev.aspectRatio && clean.aspectRatio) prev.aspectRatio = clean.aspectRatio;
          if (!prev.dop && clean.dop) prev.dop = clean.dop;
          const existingQuotes = new Set((prev.whyChosen || []).map((q) => `${q.pillar}|${q.itemId}|${q.quote}`));
          for (const q of clean.whyChosen) {
            const qk = `${q.pillar}|${q.itemId}|${q.quote}`;
            if (!existingQuotes.has(qk)) {
              prev.whyChosen.push(q);
              existingQuotes.add(qk);
            }
          }
        } else {
          aiFilmsMap.set(clean.key, clean);
        }
        newFilmExtractions++;
      }
      cacheSet(cache, cand.cacheKey, { ok: true, count: extractedFilms.length }, cand.hash, now);
    }

    // Run Task B (Lighting & Control Tech Auto-Discovery)
    if (!stoppedEarly) {
      for (const cand of taskBCandidates) {
        if (geminiCalls >= limit) break;
        const prompt = [
          `Determine if this article announces or reviews a NEW cinema lighting fixture, LED engine, reflector/modifier, or DMX/CRMX lighting control product.`,
          `STRICT RULES:`,
          `- Only set isNewLightingGear=true for a real, named cinema lighting/control product.`,
          `- Extract ONLY specs explicitly stated in the text; set unstated fields to null. Never guess.`,
          `- Subcategory MUST be one of: ${subcatList}.`,
          ``,
          `Title: ${cand.title}`,
          `Source: ${cand.sourceName} (${cand.sourceUrl})`,
          `Text:\n${cand.text}`,
        ].join("\n");

        geminiCalls++;
        const res = await callGeminiJSON({
          tier: "lite",
          prompt,
          responseSchema: LIGHTING_DISCOVER_SCHEMA,
          maxOutputTokens: 1024,
          temperature: 0.1,
          apiKey,
          fetchImpl,
          paceMs,
          quiet,
        });

        if (outOfQuota(res)) {
          stoppedEarly = true;
          break;
        }
        if (!res.ok || !res.data) continue;

        if (res.data.isNewLightingGear) {
          const ogImg = isValidHttpUrl(cand.img) ? cand.img : await fetchOgImage(cand.sourceUrl, { fetchImpl });
          const clean = sanitizeLightingDiscovery(res.data, {
            catalog,
            sourceUrl: cand.sourceUrl,
            sourceName: cand.sourceName,
            fallbackImageUrl: ogImg,
          });
          if (clean && !lightingMap.has(clean.id)) {
            lightingMap.set(clean.id, { ...clean, discoveredAt: new Date(now).toISOString() });
            newLightingDiscoveries++;
          }
        }
        cacheSet(cache, cand.cacheKey, { ok: true, isNew: Boolean(res.data.isNewLightingGear) }, cand.hash, now);
      }
    }
  }

  const extractedOut = {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    deterministicCount: det.films.length,
    aiFilmCount: aiFilmsMap.size,
    films: det.films,
    aiFilms: [...aiFilmsMap.values()],
  };

  const lightingOut = {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    items: [...lightingMap.values()],
  };

  if (!dryRun) {
    writeJsonAtomic(path.join(dataDir, "craft-extracted.json"), extractedOut);
    writeJsonAtomic(path.join(dataDir, "lighting-discovered.json"), lightingOut);
    saveAiCache(cachePath, cache, { maxEntries: 5000, ttlDays: 365, now });
  }

  return {
    deterministicCount: det.films.length,
    aiFilmCount: aiFilmsMap.size,
    lightingDiscoveredCount: lightingMap.size,
    geminiCalls,
    newFilmExtractions,
    newLightingDiscoveries,
    stoppedEarly,
    extractedOut,
    lightingOut,
  };
}

function parseArgs(argv) {
  const opts = { limit: 25, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--limit" && argv[i + 1]) opts.limit = Math.min(150, Math.max(0, Number(argv[++i]) || 0));
    else if (argv[i] === "--dry-run") opts.dryRun = true;
  }
  return opts;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opts = parseArgs(process.argv.slice(2));
  const res = await extractCraftSpecs(opts);
  console.log(
    `[extract-craft-specs] det=${res.deterministicCount} aiFilms=${res.aiFilmCount} lightingNew=${res.lightingDiscoveredCount} calls=${res.geminiCalls} stoppedEarly=${res.stoppedEarly}`
  );
}
