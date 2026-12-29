#!/usr/bin/env node
// Deterministic Craft Index & Stats Builder (0 Gemini calls, zero runtime dependencies).
// Emits 4 compact JSON artifacts into <target>/data/:
//   1. data/craft-links.json      — bi-directional film <-> camera/lens/filter/aspect/negative links
//   2. data/craft-stats.json      — segmented rankings + Digital/Film, Anamorphic/Spherical, LF/S35 splits
//   3. data/dop-craft-stats.json  — Watchlist DoP signature kit stats (isSignature when filmCount >= 3)
//   4. data/lighting-library.json — standalone 9-subcategory Lighting Library (0 film links)
import fs from "node:fs";
import path from "node:path";
import {
  loadCraftCatalog,
  buildCatalogIndex,
  buildWatchlistLookup,
  matchWatchlistDop,
  classifyFilmCohort,
  MAJOR_FESTIVALS,
  MAJOR_AWARDS,
  allLightingItems,
} from "./lib/craft-catalog.mjs";
import { runDeterministicExtraction } from "./extract-craft-specs.mjs";
import { buildFallbackVisual } from "./fetch-craft-images.mjs";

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

function uniq(arr) {
  return [...new Set((arr || []).filter(Boolean))];
}

function hasAnyCraftSpec(f) {
  return Boolean(
    (f.cameras && f.cameras.length) ||
    (f.lenses && f.lenses.length) ||
    (f.lensFilters && f.lensFilters.length) ||
    f.aspectRatio ||
    (f.negatives && f.negatives.length)
  );
}

function rankCounts(countMap, lookupMap, limit = 15) {
  return [...countMap.entries()]
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([id, count]) => ({
      id,
      name: lookupMap.get(id)?.name || id,
      count,
    }));
}

function computeSliceStats(films, catalogIndex) {
  const totalFilmsInSlice = films.length;
  const withData = films.filter(hasAnyCraftSpec);
  const filmsWithData = withData.length;

  const camCounts = new Map();
  const lensCounts = new Map();
  const filterCounts = new Map();
  const arCounts = new Map();
  const negCounts = new Map();

  let digitalFilms = 0;
  let filmStockFilms = 0;
  let anamorphicFilms = 0;
  let sphericalFilms = 0;
  let largeFormatFilms = 0;
  let s35Films = 0;

  for (const f of withData) {
    let isDigital = false;
    let isFilmStock = false;
    let isLF = false;
    let isS35 = false;

    for (const cid of f.cameras || []) {
      camCounts.set(cid, (camCounts.get(cid) || 0) + 1);
      const cam = catalogIndex.cameras.get(cid);
      if (cam) {
        if (cam.format === "Digital") isDigital = true;
        else if (cam.format && /Film/i.test(cam.format)) isFilmStock = true;
        if (cam.sensorClass === "Large Format" || cam.sensorClass === "65mm") isLF = true;
        else if (cam.sensorClass === "Super 35") isS35 = true;
      }
    }
    if ((f.negatives || []).length > 0) isFilmStock = true;
    if (isDigital) digitalFilms++;
    if (isFilmStock) filmStockFilms++;
    if (isLF) largeFormatFilms++;
    if (isS35) s35Films++;

    let isAnam = false;
    let isSpher = false;
    for (const lid of f.lenses || []) {
      lensCounts.set(lid, (lensCounts.get(lid) || 0) + 1);
      const lens = catalogIndex.lenses.get(lid);
      if (lens) {
        if (lens.optics === "Anamorphic") isAnam = true;
        else if (lens.optics === "Spherical") isSpher = true;
      }
    }
    if (isAnam) anamorphicFilms++;
    if (isSpher) sphericalFilms++;

    for (const fid of f.lensFilters || []) {
      filterCounts.set(fid, (filterCounts.get(fid) || 0) + 1);
    }
    if (f.aspectRatio) {
      arCounts.set(f.aspectRatio, (arCounts.get(f.aspectRatio) || 0) + 1);
    }
    for (const nid of f.negatives || []) {
      negCounts.set(nid, (negCounts.get(nid) || 0) + 1);
    }
  }

  const pct = (a, b) => (a + b > 0 ? Math.round((a / (a + b)) * 100) : 0);

  return {
    sampleSize: { filmsWithData, totalFilmsInSlice },
    rankings: {
      cameras: rankCounts(camCounts, catalogIndex.cameras),
      lenses: rankCounts(lensCounts, catalogIndex.lenses),
      lensFilters: rankCounts(filterCounts, catalogIndex.lensFilters),
      aspectRatios: rankCounts(arCounts, catalogIndex.aspectRatios),
      negatives: rankCounts(negCounts, catalogIndex.negatives),
    },
    splits: {
      digitalVsFilm: {
        digital: digitalFilms,
        film: filmStockFilms,
        pctDigital: pct(digitalFilms, filmStockFilms),
        pctFilm: pct(filmStockFilms, digitalFilms),
      },
      anamorphicVsSpherical: {
        anamorphic: anamorphicFilms,
        spherical: sphericalFilms,
        pctAnamorphic: pct(anamorphicFilms, sphericalFilms),
        pctSpherical: pct(sphericalFilms, anamorphicFilms),
      },
      largeFormatVsS35: {
        largeFormat: largeFormatFilms,
        super35: s35Films,
        pctLargeFormat: pct(largeFormatFilms, s35Films),
        pctSuper35: pct(s35Films, largeFormatFilms),
      },
    },
  };
}

export function buildCraftIndex({
  root = process.cwd(),
  dataDir = path.join(root, "data"),
  currentYear = new Date().getUTCFullYear(),
  now = Date.now(),
} = {}) {
  const catalog = loadCraftCatalog(root);
  const catalogIndex = buildCatalogIndex(catalog);

  // Load Watchlist DoPs (preserving diacritics)
  const watchlistRaw = readJsonSafe(path.join(dataDir, "watchlist.json"), null)
    || readJsonSafe(path.join(root, "data", "watchlist.json"), []);
  const watchlistArr = Array.isArray(watchlistRaw?.names)
    ? watchlistRaw.names
    : Array.isArray(watchlistRaw?.dops)
      ? watchlistRaw.dops
      : Array.isArray(watchlistRaw)
        ? watchlistRaw
        : [];
  const watchlistLookup = buildWatchlistLookup(watchlistArr);

  // Merge deterministic Layer 1 + AI-extracted Layer 2 films
  const det = runDeterministicExtraction({ root, dataDir });
  const extractedFile = readJsonSafe(path.join(dataDir, "craft-extracted.json"), null);
  const aiFilms = Array.isArray(extractedFile?.aiFilms) ? extractedFile.aiFilms : [];

  const mergedMap = new Map();
  for (const f of det.films) {
    mergedMap.set(f.key, { ...f });
  }
  for (const af of aiFilms) {
    if (!af?.key) continue;
    const prev = mergedMap.get(af.key);
    if (prev) {
      prev.cameras = uniq([...(prev.cameras || []), ...(af.cameras || [])]);
      prev.lenses = uniq([...(prev.lenses || []), ...(af.lenses || [])]);
      prev.lensFilters = uniq([...(prev.lensFilters || []), ...(af.lensFilters || [])]);
      prev.negatives = uniq([...(prev.negatives || []), ...(af.negatives || [])]);
      if (!prev.aspectRatio && af.aspectRatio) prev.aspectRatio = af.aspectRatio;
      if (!prev.dop && af.dop) prev.dop = af.dop;
      if (!prev.imdbId && af.imdbId) prev.imdbId = af.imdbId;
      const seenQ = new Set((prev.whyChosen || []).map((q) => `${q.pillar}|${q.itemId}|${q.quote}`));
      for (const q of af.whyChosen || []) {
        if (!q?.sourceUrl || q.pillar === "lighting") continue;
        const qk = `${q.pillar}|${q.itemId}|${q.quote}`;
        if (!seenQ.has(qk)) {
          prev.whyChosen.push(q);
          seenQ.add(qk);
        }
      }
    } else {
      mergedMap.set(af.key, {
        key: af.key,
        title: af.title || "",
        year: af.year || null,
        imdbId: af.imdbId || null,
        dop: af.dop || null,
        backdropPath: null,
        cameras: af.cameras || [],
        lenses: af.lenses || [],
        lensFilters: af.lensFilters || [],
        aspectRatio: af.aspectRatio || null,
        negatives: af.negatives || [],
        festivals: [],
        awards: [],
        imdbRating: null,
        acclaimed: false,
        whyChosen: (af.whyChosen || []).filter((q) => q?.sourceUrl && q.pillar !== "lighting"),
        sources: ["gemini-extract"],
      });
    }
  }

  // Classify cohorts & canonicalize Watchlist DoP names
  const films = [];
  const byItem = {};
  const addItemLink = (pillar, itemId, filmKey) => {
    const k = `${pillar}:${itemId}`;
    if (!byItem[k]) byItem[k] = { filmKeys: [], filmCount: 0, whyChosen: [] };
    if (!byItem[k].filmKeys.includes(filmKey)) {
      byItem[k].filmKeys.push(filmKey);
      byItem[k].filmCount = byItem[k].filmKeys.length;
    }
  };

  for (const f of mergedMap.values()) {
    const cls = classifyFilmCohort(f, { currentYear, watchlistLookup });
    const canonicalDop = cls.watchlistDop || f.dop || null;
    const filmRec = {
      key: f.key,
      title: f.title,
      year: f.year || null,
      imdbId: f.imdbId || null,
      dop: canonicalDop,
      watchlistDop: cls.watchlistDop,
      cohort: cls.cohort,
      cohorts: cls.cohorts,
      festivals: f.festivals || [],
      festivalKeys: cls.festivalKeys,
      awards: f.awards || [],
      awardKeys: cls.awardKeys,
      backdropPath: f.backdropPath || null,
      cameras: f.cameras || [],
      lenses: f.lenses || [],
      lensFilters: f.lensFilters || [],
      aspectRatio: f.aspectRatio || null,
      negatives: f.negatives || [],
      whyChosen: (f.whyChosen || []).filter((q) => q?.sourceUrl && q.pillar !== "lighting"),
    };
    films.push(filmRec);

    for (const cid of filmRec.cameras) addItemLink("cameras", cid, filmRec.key);
    for (const lid of filmRec.lenses) addItemLink("lenses", lid, filmRec.key);
    for (const fid of filmRec.lensFilters) addItemLink("lensFilters", fid, filmRec.key);
    if (filmRec.aspectRatio) addItemLink("aspectRatios", filmRec.aspectRatio, filmRec.key);
    for (const nid of filmRec.negatives) addItemLink("negatives", nid, filmRec.key);

    for (const q of filmRec.whyChosen) {
      const k = `${q.pillar}:${q.itemId}`;
      if (!byItem[k]) byItem[k] = { filmKeys: [], filmCount: 0, whyChosen: [] };
      byItem[k].whyChosen.push({
        filmKey: filmRec.key,
        filmTitle: filmRec.title,
        year: filmRec.year,
        dop: q.dop || canonicalDop,
        quote: q.quote,
        sourceName: q.sourceName || "",
        sourceUrl: q.sourceUrl,
      });
    }
  }

  films.sort((a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title));

  const updatedAt = new Date(now).toISOString();

  // 1. data/craft-links.json
  const craftLinksOut = {
    version: 1,
    updatedAt,
    filmCount: films.length,
    filmsWithData: films.filter(hasAnyCraftSpec).length,
    films,
    byItem,
  };

  // 2. data/craft-stats.json (cohort-isolated seasonal stats)
  const currentYearFilms = films.filter((f) => f.cohort === "current_season" && f.year === currentYear);
  const previousYearsFilms = films.filter((f) => f.year && f.year < currentYear);

  const awardsSlices = {};
  for (const a of MAJOR_AWARDS) {
    awardsSlices[a.key] = computeSliceStats(
      films.filter((f) => (f.awardKeys || []).includes(a.key)),
      catalogIndex
    );
  }

  const festivalSlices = {};
  for (const fe of MAJOR_FESTIVALS) {
    festivalSlices[fe.key] = computeSliceStats(
      films.filter((f) => (f.festivalKeys || []).includes(fe.key)),
      catalogIndex
    );
  }

  const craftStatsOut = {
    version: 1,
    updatedAt,
    currentYear,
    slices: {
      currentYear: computeSliceStats(currentYearFilms, catalogIndex),
      previousYears: computeSliceStats(previousYearsFilms, catalogIndex),
      allTime: computeSliceStats(films, catalogIndex),
      awards: awardsSlices,
      festivals: festivalSlices,
    },
  };

  // 3. data/dop-craft-stats.json (Watchlist DoPs preserving canonical diacritics)
  const dopFilmsMap = new Map();
  for (const canonicalName of watchlistLookup.values()) {
    dopFilmsMap.set(canonicalName, []);
  }
  for (const f of films) {
    const matched = f.watchlistDop || matchWatchlistDop(f.dop, watchlistLookup);
    if (!matched) continue;
    if (!dopFilmsMap.has(matched)) dopFilmsMap.set(matched, []);
    dopFilmsMap.get(matched).push(f);
  }

  const dopStats = {};
  for (const [name, dFilms] of dopFilmsMap.entries()) {
    const withData = dFilms.filter(hasAnyCraftSpec);
    const slice = computeSliceStats(dFilms, catalogIndex);
    const quotes = [];
    for (const f of dFilms) {
      for (const q of f.whyChosen || []) {
        quotes.push({
          filmTitle: f.title,
          year: f.year,
          pillar: q.pillar,
          itemId: q.itemId,
          quote: q.quote,
          sourceName: q.sourceName || "",
          sourceUrl: q.sourceUrl,
        });
      }
    }
    dopStats[name] = {
      name,
      filmCount: withData.length,
      totalTrackedFilms: dFilms.length,
      isSignature: withData.length >= 3,
      topCameras: slice.rankings.cameras.slice(0, 5),
      topLenses: slice.rankings.lenses.slice(0, 5),
      topAspectRatios: slice.rankings.aspectRatios.slice(0, 5),
      topNegatives: slice.rankings.negatives.slice(0, 5),
      digitalVsFilm: slice.splits.digitalVsFilm,
      whyChosen: quotes.slice(0, 12),
      films: withData.map((f) => ({
        key: f.key,
        title: f.title,
        year: f.year,
        imdbId: f.imdbId,
        cameras: f.cameras,
        lenses: f.lenses,
        aspectRatio: f.aspectRatio,
        negatives: f.negatives,
      })),
    };
  }

  const dopCraftStatsOut = {
    version: 1,
    updatedAt,
    dopCount: Object.keys(dopStats).length,
    signatureCount: Object.values(dopStats).filter((d) => d.isSignature).length,
    dops: dopStats,
  };

  // 4. data/lighting-library.json (standalone 9 subcategories, ZERO film links)
  const discovered = readJsonSafe(path.join(dataDir, "lighting-discovered.json"), { items: [] }) || { items: [] };
  const profiles = readJsonSafe(path.join(dataDir, "craft-profiles.json"), { items: {} }) || { items: {} };
  const images = readJsonSafe(path.join(dataDir, "craft-images.json"), { items: {} }) || { items: {} };

  const subcats = (catalog.lightingSubcategories || []).map((sc) => ({ ...sc, items: [] }));
  const subcatMap = new Map(subcats.map((sc) => [sc.id, sc]));

  for (const item of allLightingItems(catalog)) {
    const key = `lighting:${item.id}`;
    const sc = subcatMap.get(item.subcategory);
    if (!sc) continue;
    sc.items.push({
      id: item.id,
      name: item.name,
      brand: item.brand,
      subcategory: item.subcategory,
      family: item.family || null,
      specs: item.specs || {},
      visual: item.visual || null,
      profile: profiles.items?.[key] || null,
      image: images.items?.[key] || buildFallbackVisual({ pillar: "lighting", ...item }),
      isNew: false,
      autoDiscovered: false,
    });
  }

  for (const d of Array.isArray(discovered.items) ? discovered.items : []) {
    if (!d?.id || !subcatMap.has(d.subcategory)) continue;
    const sc = subcatMap.get(d.subcategory);
    if (sc.items.some((x) => x.id === d.id)) continue;
    const key = `lighting:${d.id}`;
    sc.items.push({
      id: d.id,
      name: d.name,
      brand: d.brand,
      subcategory: d.subcategory,
      releaseYear: d.releaseYear || null,
      specs: d.specs || {},
      highlights: d.highlights || [],
      sourceUrl: d.sourceUrl || null,
      sourceName: d.sourceName || "",
      profile: profiles.items?.[key] || null,
      image: images.items?.[key] || buildFallbackVisual({ pillar: "lighting", subcategory: d.subcategory }),
      isNew: true,
      autoDiscovered: true,
    });
  }

  const lightingLibraryOut = {
    version: 1,
    updatedAt,
    standalone: true,
    totalItems: subcats.reduce((acc, sc) => acc + sc.items.length, 0),
    newCount: subcats.reduce((acc, sc) => acc + sc.items.filter((i) => i.isNew).length, 0),
    subcategories: subcats,
  };

  writeJsonAtomic(path.join(dataDir, "craft-catalog.json"), catalog);
  writeJsonAtomic(path.join(dataDir, "craft-links.json"), craftLinksOut);
  writeJsonAtomic(path.join(dataDir, "craft-stats.json"), craftStatsOut);
  writeJsonAtomic(path.join(dataDir, "dop-craft-stats.json"), dopCraftStatsOut);
  writeJsonAtomic(path.join(dataDir, "lighting-library.json"), lightingLibraryOut);

  return {
    craftLinksOut,
    craftStatsOut,
    dopCraftStatsOut,
    lightingLibraryOut,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const targetArg = process.argv[2];
  const root = process.cwd();
  const dataDir = targetArg ? path.resolve(targetArg, "data") : path.join(root, "data");
  const res = buildCraftIndex({ root, dataDir });
  console.log(
    `[build-craft-index] films=${res.craftLinksOut.filmCount} withData=${res.craftLinksOut.filmsWithData} dops=${res.dopCraftStatsOut.dopCount} sigDops=${res.dopCraftStatsOut.signatureCount} lighting=${res.lightingLibraryOut.totalItems}`
  );
}
