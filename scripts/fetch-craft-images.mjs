#!/usr/bin/env node
// Verified Image Resolution Pipeline for Specs (#specs) -> data/craft-images.json
// Zero runtime dependencies. 3-tier verified lookup + deterministic visual fallback metadata:
//   1. Manual override file config/craft-image-overrides.json
//   2. Aspect Ratios: verified TMDB backdropPath stills from existing repo film data
//   3. Wikimedia Commons API (thumbnail URL + license + attribution)
//   4. og:image from source articles for auto-discovered lighting gear (data/lighting-discovered.json)
//   5. Deterministic visual fallback metadata (swatchHex, stopLoss, diffGrade, diagramType)
import fs from "node:fs";
import path from "node:path";
import { loadCraftCatalog, allCatalogItems } from "./lib/craft-catalog.mjs";
import { loadAiCache, cacheGet, cacheSet, saveAiCache } from "./lib/ai-cache.mjs";

const UA = "TheDoPGazette/1.0 (https://ngnmphuc.github.io/dop-gazette/; cinematography craft reference)";
const WIKIMEDIA_API = "https://commons.wikimedia.org/w/api.php";
const TMDB_BACKDROP_BASE = "https://image.tmdb.org/t/p/w780";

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

function stripHtml(s) {
  return String(s || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

function isSafeHttpUrl(u) {
  return typeof u === "string" && /^https:\/\/[^\s"'<>]+$/i.test(u.trim());
}

/**
 * Query Wikimedia Commons API for a real equipment photograph.
 * Returns { url, thumbUrl, license, attribution, title } or null.
 */
export async function fetchWikimediaImage(query, { fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  const q = String(query || "").trim();
  if (!q || typeof fetchImpl !== "function") return null;

  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrnamespace: "6",
    gsrlimit: "5",
    gsrsearch: q,
    prop: "imageinfo",
    iiprop: "url|extmetadata|mime|size",
    iiurlwidth: "640",
    format: "json",
    origin: "*",
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${WIKIMEDIA_API}?${params.toString()}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {});
    if (!pages.length) return null;

    // Sort by search index if available
    pages.sort((a, b) => (a.index || 99) - (b.index || 99));

    for (const p of pages) {
      const info = p?.imageinfo?.[0];
      if (!info) continue;
      const mime = String(info.mime || "").toLowerCase();
      if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) continue;
      const w = Number(info.width || 0);
      const h = Number(info.height || 0);
      if (w > 0 && h > 0 && (w < 200 || h < 120)) continue;
      const titleLower = String(p.title || "").toLowerCase();
      if (/\b(logo|icon|wordmark|flag|map|diagram|coat_of_arms)\b/.test(titleLower)) continue;

      const thumbUrl = isSafeHttpUrl(info.thumburl) ? info.thumburl : isSafeHttpUrl(info.url) ? info.url : null;
      const url = isSafeHttpUrl(info.descriptionurl) ? info.descriptionurl : thumbUrl;
      if (!thumbUrl) continue;

      const meta = info.extmetadata || {};
      const license = stripHtml(meta.LicenseShortName?.value || meta.License?.value || "Wikimedia Commons");
      const artist = stripHtml(meta.Artist?.value || meta.Credit?.value || "");
      const attribution = artist ? `${artist} (${license})` : `Wikimedia Commons (${license})`;

      return {
        url,
        thumbUrl,
        license,
        attribution: attribution.slice(0, 200),
        source: "wikimedia",
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Build deterministic visual fallback metadata for gels, rags, CRLS reflectors, filters, and unpictured items.
 */
export function buildFallbackVisual(item) {
  const visual = item?.visual && typeof item.visual === "object" ? { ...item.visual } : {};
  const out = {
    source: "fallback",
    diagramType: visual.diagramType || defaultDiagramType(item),
  };
  if (visual.swatchHex) out.swatchHex = visual.swatchHex;
  if (visual.stopLoss !== undefined) out.stopLoss = visual.stopLoss;
  if (visual.diffGrade) out.diffGrade = visual.diffGrade;
  if (visual.miredShift !== undefined) out.miredShift = visual.miredShift;
  if (item?.pillar === "aspectRatios" && item.numeric) {
    out.diagramType = "aspect-frame";
    out.numericRatio = item.numeric;
  }
  return out;
}

function defaultDiagramType(item) {
  if (!item) return "generic-spec";
  if (item.pillar === "cameras") return item.format === "Digital" ? "camera-digital" : "camera-film";
  if (item.pillar === "lenses") return item.optics === "Anamorphic" ? "lens-anamorphic" : "lens-spherical";
  if (item.pillar === "lensFilters") return "filter-optical";
  if (item.pillar === "aspectRatios") return "aspect-frame";
  if (item.pillar === "negatives") return "film-stock";
  if (item.pillar === "lighting") {
    if (item.subcategory === "gels") return "gel-swatch";
    if (item.subcategory === "frames-rags") return "rag-diffusion";
    if (item.subcategory === "light-control") return "light-modifier";
    if (item.subcategory === "dimming-control") return "dmx-control";
    if (item.subcategory === "grip-rigging") return "grip-hardware";
    return "lighting-fixture";
  }
  return "generic-spec";
}

/**
 * Gather verified TMDB backdrop stills per aspectRatio from craft-links.json and film-metadata.json.
 */
function collectAspectBackdrops(dataDir) {
  const byRatio = new Map();
  const craftLinks = readJsonSafe(path.join(dataDir, "craft-links.json"), null);
  const films = Array.isArray(craftLinks?.films) ? craftLinks.films : [];
  for (const f of films) {
    const ar = f?.aspectRatio;
    const bp = String(f?.backdropPath || "").trim();
    if (!ar || !bp || !bp.startsWith("/")) continue;
    if (!byRatio.has(ar)) {
      byRatio.set(ar, {
        thumbUrl: `${TMDB_BACKDROP_BASE}${bp}`,
        url: `${TMDB_BACKDROP_BASE}${bp}`,
        source: "tmdb_backdrop",
        filmTitle: f.title || "",
        filmYear: f.year || null,
        attribution: `TMDB still — ${f.title || ""}${f.year ? ` (${f.year})` : ""}`.trim(),
        license: "TMDB",
      });
    }
  }
  return byRatio;
}

/**
 * Main resolver: resolves images for all catalog items + auto-discovered lighting gear.
 */
export async function resolveCraftImages({
  root = process.cwd(),
  dataDir = path.join(root, "data"),
  fetchImpl = globalThis.fetch,
  limit = 60,
  dryRun = false,
  skipNetwork = false,
  now = Date.now(),
} = {}) {
  const catalog = loadCraftCatalog(root);
  const overrides = readJsonSafe(path.join(root, "config", "craft-image-overrides.json"), {}) || {};
  const existing = readJsonSafe(path.join(dataDir, "craft-images.json"), { version: 1, items: {} }) || { version: 1, items: {} };
  const discovered = readJsonSafe(path.join(dataDir, "lighting-discovered.json"), { items: [] }) || { items: [] };
  const cachePath = path.join(dataDir, "ai-cache-craft-images.json");
  const cache = loadAiCache(cachePath);

  const aspectBackdrops = collectAspectBackdrops(dataDir);
  const allItems = allCatalogItems(catalog);
  const discoveredItems = Array.isArray(discovered.items) ? discovered.items : [];

  const outItems = { ...(existing.items || {}) };
  let networkCalls = 0;
  let resolvedCount = 0;
  let fallbackCount = 0;

  for (const item of allItems) {
    const key = `${item.pillar}:${item.id}`;

    // Tier 1: Manual override (always wins)
    const ov = overrides[key] || overrides[item.id];
    if (ov && (isSafeHttpUrl(ov) || (typeof ov === "object" && isSafeHttpUrl(ov.thumbUrl || ov.url)))) {
      const ovUrl = typeof ov === "string" ? ov.trim() : (ov.thumbUrl || ov.url).trim();
      outItems[key] = {
        url: typeof ov === "object" && isSafeHttpUrl(ov.url) ? ov.url.trim() : ovUrl,
        thumbUrl: ovUrl,
        license: (typeof ov === "object" && ov.license) || "Manual Override",
        attribution: (typeof ov === "object" && ov.attribution) || "Curated override",
        source: "override",
        fallback: buildFallbackVisual(item),
      };
      resolvedCount++;
      continue;
    }

    // Aspect Ratios: TMDB backdrop still + aspect-frame fallback
    if (item.pillar === "aspectRatios") {
      const bp = aspectBackdrops.get(item.id);
      if (bp) {
        outItems[key] = { ...bp, fallback: buildFallbackVisual(item) };
        resolvedCount++;
      } else {
        outItems[key] = buildFallbackVisual(item);
        fallbackCount++;
      }
      continue;
    }

    // Deterministic visual-only items (gels, rags, CRLS reflectors without wikiQuery)
    if (!item.wikiQuery) {
      outItems[key] = buildFallbackVisual(item);
      fallbackCount++;
      continue;
    }

    // Already permanently resolved via Wikimedia
    if (outItems[key]?.source === "wikimedia" && isSafeHttpUrl(outItems[key].thumbUrl)) {
      resolvedCount++;
      continue;
    }

    // Check negative cache (avoid hammering Wikimedia for items already checked within 90 days)
    const cached = cacheGet(cache, key, item.wikiQuery, { ttlDays: 90, now });
    if (cached) {
      if (cached.source === "wikimedia" && isSafeHttpUrl(cached.thumbUrl)) {
        outItems[key] = { ...cached, fallback: buildFallbackVisual(item) };
        resolvedCount++;
      } else {
        outItems[key] = buildFallbackVisual(item);
        fallbackCount++;
      }
      continue;
    }

    // Tier 2: Wikimedia Commons API lookup (respecting per-run limit)
    if (!skipNetwork && networkCalls < limit) {
      networkCalls++;
      const img = await fetchWikimediaImage(item.wikiQuery, { fetchImpl });
      if (img) {
        const entry = { ...img, fallback: buildFallbackVisual(item) };
        outItems[key] = entry;
        cacheSet(cache, key, img, item.wikiQuery, now);
        resolvedCount++;
      } else {
        const fb = buildFallbackVisual(item);
        outItems[key] = fb;
        cacheSet(cache, key, { source: "fallback" }, item.wikiQuery, now);
        fallbackCount++;
      }
    } else if (!outItems[key]) {
      outItems[key] = buildFallbackVisual(item);
      fallbackCount++;
    }
  }

  // Tier 3: og:image for auto-discovered lighting gear
  for (const d of discoveredItems) {
    if (!d?.id) continue;
    const key = `lighting:${d.id}`;
    const ov = overrides[key] || overrides[d.id];
    if (ov && isSafeHttpUrl(typeof ov === "string" ? ov : ov.thumbUrl || ov.url)) {
      const ovUrl = typeof ov === "string" ? ov.trim() : (ov.thumbUrl || ov.url).trim();
      outItems[key] = {
        url: ovUrl,
        thumbUrl: ovUrl,
        license: "Manual Override",
        attribution: "Curated override",
        source: "override",
        fallback: buildFallbackVisual({ pillar: "lighting", subcategory: d.subcategory }),
      };
      resolvedCount++;
      continue;
    }
    if (isSafeHttpUrl(d.imageUrl)) {
      outItems[key] = {
        url: isSafeHttpUrl(d.sourceUrl) ? d.sourceUrl : d.imageUrl,
        thumbUrl: d.imageUrl,
        license: "Source article og:image",
        attribution: d.sourceName || "Source article",
        source: "og_image",
        fallback: buildFallbackVisual({ pillar: "lighting", subcategory: d.subcategory }),
      };
      resolvedCount++;
    } else if (!outItems[key]) {
      outItems[key] = buildFallbackVisual({ pillar: "lighting", subcategory: d.subcategory });
      fallbackCount++;
    }
  }

  const output = {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    stats: {
      total: Object.keys(outItems).length,
      resolved: resolvedCount,
      fallback: fallbackCount,
      networkCalls,
    },
    items: outItems,
  };

  if (!dryRun) {
    writeJsonAtomic(path.join(dataDir, "craft-images.json"), output);
    saveAiCache(cachePath, cache, { maxEntries: 3000, ttlDays: 365, now });
  }

  return output;
}

function parseArgs(argv) {
  const opts = { limit: 60, dryRun: false, skipNetwork: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--limit" && argv[i + 1]) opts.limit = Math.max(0, Number(argv[++i]) || 0);
    else if (argv[i] === "--dry-run") opts.dryRun = true;
    else if (argv[i] === "--skip-network") opts.skipNetwork = true;
  }
  return opts;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opts = parseArgs(process.argv.slice(2));
  const res = await resolveCraftImages(opts);
  console.log(
    `[fetch-craft-images] total=${res.stats.total} resolved=${res.stats.resolved} fallback=${res.stats.fallback} wikimedia_calls=${res.stats.networkCalls}`
  );
}
