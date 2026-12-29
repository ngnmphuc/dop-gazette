// Canonical Craft Catalog loader, alias normalizer, and cohort classifier (zero dependencies).
import fs from "node:fs";
import path from "node:path";

const DEFAULT_CATALOG_PATH = path.resolve(process.cwd(), "config", "craft-catalog.json");

const MAJOR_FESTIVALS = [
  { key: "cannes", label: "Cannes", re: /\bcannes\b/i },
  { key: "venice", label: "Venice", re: /\bvenice\b|\bmostra\b/i },
  { key: "sundance", label: "Sundance", re: /\bsundance\b/i },
  { key: "berlinale", label: "Berlinale", re: /\bberlinale\b|\bberlin\b/i },
  { key: "tiff", label: "TIFF", re: /\btiff\b|\btoronto\b/i },
];

const MAJOR_AWARDS = [
  { key: "oscars", label: "Oscars", re: /\boscar|\bacademy award/i },
  { key: "asc", label: "ASC", re: /\basc\b|\bamerican society of cinematographers\b/i },
  { key: "bafta", label: "BAFTA", re: /\bbafta\b/i },
  { key: "bsc", label: "BSC", re: /\bbsc\b|\bbritish society of cinematographers\b/i },
];

export { MAJOR_FESTIVALS, MAJOR_AWARDS };

export function stripDiacritics(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .replace(/ø/g, "o")
    .replace(/Ø/g, "O")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

export function normCraftText(s) {
  return stripDiacritics(String(s || ""))
    .toLowerCase()
    .replace(/[’'`]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function normPersonKey(name) {
  return normCraftText(name).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

export function loadCraftCatalog(root = process.cwd()) {
  const filePath = root.endsWith(".json") ? root : path.join(root, "config", "craft-catalog.json");
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  return raw;
}

export function allLightingItems(catalog) {
  const out = [];
  const subcats = Array.isArray(catalog?.lightingSubcategories) ? catalog.lightingSubcategories : [];
  const bySub = catalog?.lighting || {};
  for (const sc of subcats) {
    const items = Array.isArray(bySub[sc.id]) ? bySub[sc.id] : [];
    for (const item of items) {
      out.push({ ...item, subcategory: item.subcategory || sc.id, subcategoryName: sc.name });
    }
  }
  return out;
}

export function allCatalogItems(catalog) {
  const out = [];
  for (const c of catalog?.cameras || []) out.push({ pillar: "cameras", ...c });
  for (const l of catalog?.lenses || []) out.push({ pillar: "lenses", ...l });
  for (const f of catalog?.lensFilters || []) out.push({ pillar: "lensFilters", ...f });
  for (const a of catalog?.aspectRatios || []) out.push({ pillar: "aspectRatios", ...a });
  for (const n of catalog?.negatives || []) out.push({ pillar: "negatives", ...n });
  for (const lt of allLightingItems(catalog)) out.push({ pillar: "lighting", ...lt });
  return out;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildAliasRules(items) {
  const rules = [];
  for (const item of items || []) {
    const phrases = new Set([item.name, ...(item.aliases || [])].map(normCraftText).filter(Boolean));
    for (const phrase of phrases) {
      if (phrase.length < 2) continue;
      rules.push({
        id: item.id,
        phrase,
        len: phrase.length,
        re: new RegExp(`(?<![a-z0-9])${escapeRe(phrase)}(?![a-z0-9])`, "g"),
      });
    }
  }
  // Longest phrases first so specific models (e.g. "arri alexa mini lf", "cooke anamorphic/i")
  // match and mask out shorter substrings (e.g. "arri alexa mini", "cooke s4")
  rules.sort((a, b) => b.len - a.len || a.id.localeCompare(b.id));
  return rules;
}

const RULE_CACHE = new WeakMap();
function getRules(catalog, key) {
  let map = RULE_CACHE.get(catalog);
  if (!map) {
    map = new Map();
    RULE_CACHE.set(catalog, map);
  }
  if (!map.has(key)) {
    map.set(key, buildAliasRules(catalog?.[key] || []));
  }
  return map.get(key);
}

function matchByRules(text, rules) {
  const norm = normCraftText(text);
  if (!norm) return [];
  let working = norm;
  const matched = [];
  const seen = new Set();

  for (const rule of rules) {
    rule.re.lastIndex = 0;
    let found = false;
    working = working.replace(rule.re, (m) => {
      found = true;
      return " ".repeat(m.length);
    });
    if (found && !seen.has(rule.id)) {
      seen.add(rule.id);
      matched.push(rule.id);
    }
  }
  return matched;
}

export function matchCameras(text, catalog) {
  return matchByRules(text, getRules(catalog, "cameras"));
}

export function matchLenses(text, catalog) {
  return matchByRules(text, getRules(catalog, "lenses"));
}

export function matchLensFilters(text, catalog) {
  return matchByRules(text, getRules(catalog, "lensFilters"));
}

export function matchNegatives(text, catalog) {
  return matchByRules(text, getRules(catalog, "negatives"));
}

/**
 * Normalize raw aspect ratio text (e.g. "2.35 : 1", "2.40:1", "1.85:1", "1.43:1 / 2.20:1")
 * into canonical aspectRatio IDs from craft-catalog.json.
 * Normalizes 2.35:1 and 2.40:1 -> "2-39" (2.39:1).
 */
export function normalizeAspectRatio(raw, catalog) {
  const s = normCraftText(raw);
  if (!s) return null;

  // Explicit variable/mixed keywords
  if (/\b(variable|mixed|shifting|multiple aspect)\b/.test(s)) return "variable";

  // Extract all numeric X.XX : 1 or X:Y ratios in the string
  const foundIds = new Set();
  const ratioMatches = [...s.matchAll(/(\d(?:\.\d{1,3})?)\s*:\s*(\d(?:\.\d{1,2})?)/g)];
  for (const m of ratioMatches) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) continue;
    const val = a / b;
    if (val < 1.1 || val > 3.2) continue;
    const id = mapNumericRatioToId(val);
    if (id) foundIds.add(id);
  }

  if (foundIds.size > 1) return "variable";
  if (foundIds.size === 1) return [...foundIds][0];

  // Fallback to catalog alias rules (e.g. "Academy", "Univisium", "Scope", "Flat")
  const aliasMatches = matchByRules(s, getRules(catalog, "aspectRatios"));
  if (aliasMatches.length > 1) return "variable";
  if (aliasMatches.length === 1) return aliasMatches[0];
  return null;
}

function mapNumericRatioToId(val) {
  if (val >= 1.30 && val <= 1.35) return "1-33";
  if (val > 1.35 && val <= 1.40) return "1-37";
  if (val > 1.40 && val <= 1.46) return "variable"; // 1.43:1 IMAX usually mixed
  if (val > 1.46 && val <= 1.56) return "1-50";
  if (val > 1.56 && val <= 1.71) return "1-66";
  if (val > 1.71 && val <= 1.81) return "1-78";
  if (val > 1.81 && val <= 1.88) return "1-85";
  if (val > 1.88 && val <= 1.93) return "variable"; // 1.90:1 IMAX digital
  if (val > 1.93 && val <= 2.08) return "2-00";
  if (val > 2.08 && val <= 2.27) return "2-20";
  if (val > 2.27 && val <= 2.48) return "2-39"; // 2.35:1, 2.38:1, 2.39:1, 2.40:1 -> 2.39:1
  if (val >= 2.65 && val <= 2.85) return "2-76";
  return null;
}

export function matchAllFilmSpecs(text, catalog) {
  return {
    cameras: matchCameras(text, catalog),
    lenses: matchLenses(text, catalog),
    lensFilters: matchLensFilters(text, catalog),
    aspectRatio: normalizeAspectRatio(text, catalog),
    negatives: matchNegatives(text, catalog),
  };
}

/**
 * Resolve canonical DoP name from watchlist.json (preserving diacritics).
 */
export function buildWatchlistLookup(watchlistItems) {
  const map = new Map();
  for (const item of watchlistItems || []) {
    const name = typeof item === "string" ? item : item?.name || item?.n || "";
    const key = normPersonKey(name);
    if (key) map.set(key, name.trim());
  }
  return map;
}

export function matchWatchlistDop(dopRaw, watchlistLookup) {
  if (!dopRaw || !watchlistLookup?.size) return null;
  const parts = String(dopRaw)
    .split(/[,;&/]+|\band\b/i)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const p of parts) {
    const key = normPersonKey(p);
    if (watchlistLookup.has(key)) return watchlistLookup.get(key);
  }
  const fullKey = normPersonKey(dopRaw);
  if (watchlistLookup.has(fullKey)) return watchlistLookup.get(fullKey);
  return null;
}

export function extractFestivalKeys(festivals = []) {
  const text = Array.isArray(festivals) ? festivals.join(" | ") : String(festivals || "");
  const out = [];
  for (const f of MAJOR_FESTIVALS) {
    if (f.re.test(text)) out.push(f.key);
  }
  return out;
}

export function extractAwardKeys(awards = []) {
  const text = Array.isArray(awards) ? awards.join(" | ") : String(awards || "");
  const out = [];
  for (const a of MAJOR_AWARDS) {
    if (a.re.test(text)) out.push(a.key);
  }
  return out;
}

/**
 * Tag a film's cohort:
 * - "current_season": current year, or current-season major festival/award film.
 * - "watchlist_acclaimed": Watchlist DoP, past cinematography nominees/winners, or acclaimed titles.
 */
export function classifyFilmCohort(film, { currentYear = new Date().getUTCFullYear(), watchlistLookup = new Map() } = {}) {
  const y = Number(film?.year || film?.y || 0);
  const fests = extractFestivalKeys(film?.festivals || []);
  const awards = extractAwardKeys(film?.awards || []);
  const isWatchlistDop = Boolean(matchWatchlistDop(film?.dop || "", watchlistLookup));

  const isCurrentSeason =
    (y >= currentYear) ||
    (y >= currentYear - 1 && (fests.length > 0 || awards.length > 0));

  const isWatchlistAcclaimed =
    isWatchlistDop ||
    awards.length > 0 ||
    fests.length > 0 ||
    Number(film?.imdbRating || film?.rt || 0) >= 7.5 ||
    Boolean(film?.acclaimed);

  const cohorts = [];
  if (isCurrentSeason) cohorts.push("current_season");
  if (isWatchlistAcclaimed || cohorts.length === 0) cohorts.push("watchlist_acclaimed");

  return {
    cohort: isCurrentSeason ? "current_season" : "watchlist_acclaimed",
    cohorts,
    festivalKeys: fests,
    awardKeys: awards,
    watchlistDop: isWatchlistDop ? matchWatchlistDop(film?.dop || "", watchlistLookup) : null,
  };
}

export function buildCatalogIndex(catalog) {
  const byId = {
    cameras: new Map((catalog?.cameras || []).map((x) => [x.id, x])),
    lenses: new Map((catalog?.lenses || []).map((x) => [x.id, x])),
    lensFilters: new Map((catalog?.lensFilters || []).map((x) => [x.id, x])),
    aspectRatios: new Map((catalog?.aspectRatios || []).map((x) => [x.id, x])),
    negatives: new Map((catalog?.negatives || []).map((x) => [x.id, x])),
    lighting: new Map(allLightingItems(catalog).map((x) => [x.id, x])),
  };
  return byId;
}

export { DEFAULT_CATALOG_PATH };
