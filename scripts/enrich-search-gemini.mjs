#!/usr/bin/env node
// Semantic Search Index Enrichment via cached, batched Gemini pass.
// Generates concise cinematography craft synonyms & conceptual `searchKeywords` for newly indexed
// articles and techniques (e.g. "bouncing M18 into unbleached muslin" -> ["soft light", "HMI", "daylight", "diffusion"]).
// Writes data/feed/search/keywords.json which scripts/build-indexes.mjs merges into monthly search indexes
// and js/search.js / js/techniques.js match against conceptual queries.
// Exits cleanly (code 0) if GEMINI_API_KEY is unset or nothing new needs processing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheGet, cacheSet } from "./lib/ai-cache.mjs";

const ROOT = process.env.SEARCH_ENRICH_ROOT ? path.resolve(process.env.SEARCH_ENRICH_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.SEARCH_ENRICH_DATA_DIR ? path.resolve(process.env.SEARCH_ENRICH_DATA_DIR) : path.join(ROOT, "data");
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

export const SEARCH_KEYWORDS_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          key: { type: "STRING", description: "Exact item key from the input batch." },
          searchKeywords: {
            type: "ARRAY",
            items: { type: "STRING" },
            description: "3-8 concise cinematography craft synonyms, lighting/lens/camera concepts, and searchable terms not already verbatim in the title.",
          },
        },
        required: ["key", "searchKeywords"],
      },
    },
  },
  required: ["items"],
};

export function normalizeKeywords(arr) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(arr) ? arr : []) {
    if (typeof raw !== "string") continue;
    const s = raw.replace(/\s+/g, " ").trim().toLowerCase();
    if (!s || s.length < 2 || s.length > 48 || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= 8) break;
  }
  return out;
}

export async function generateSearchKeywordsBatch(batch, { geminiFn = callGeminiJSON } = {}) {
  if (!batch.length) return { ok: true, results: new Map() };
  const lines = batch.map((it) => JSON.stringify({ key: it.key, text: String(it.text || "").slice(0, 320) }));
  const systemInstruction = [
    "You are a cinematography search-index specialist for The DoP Gazette.",
    "For each input item (article or cinematography technique), output 3-8 concise `searchKeywords` representing craft synonyms, lighting styles, optical/format concepts, and technical families that a cinematographer might search for.",
    'Example: "bouncing M18 into unbleached muslin" -> ["soft light", "HMI", "daylight", "diffusion", "bounce lighting"].',
    'Example: "Kodak Vision3 500T pushed 1 stop on Panavision C-Series" -> ["35mm film", "anamorphic", "push processing", "tungsten stock", "grain", "low light"].',
    "Keep keywords short (1-3 words), lowercase, strictly cinematography-relevant. Return one object per input `key`.",
  ].join("\n");

  const res = await geminiFn({

    tier: "lite",
    prompt: `Items to enrich with semantic searchKeywords (${batch.length}):\n${lines.join("\n")}`,
    systemInstruction,
    responseSchema: SEARCH_KEYWORDS_SCHEMA,
    temperature: 0.15,
    maxOutputTokens: 4096,
  });
  if (!res.ok) return { ok: false, reason: res.reason, error: res.error, results: new Map() };

  const results = new Map();
  for (const row of Array.isArray(res.data?.items) ? res.data.items : []) {
    if (!row || typeof row.key !== "string") continue;
    const kw = normalizeKeywords(row.searchKeywords);
    if (kw.length) results.set(row.key, kw);
  }
  return { ok: true, results };
}

export function techniqueKey(film, tech) {
  return contentHash(`${film?.t || ""}|${film?.y || ""}|${tech?.n || ""}|${String(tech?.x || "").slice(0, 120)}`);
}

export async function runSearchEnrichment({
  root = ROOT,
  dataDir = DATA_DIR,
  batchSize = 25,
  maxNewItems = Number(process.env.SEARCH_ENRICH_MAX || 80),
  dryRun = process.argv.includes("--dry-run"),
  geminiFn = callGeminiJSON,
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[enrich-search] GEMINI_API_KEY is not set; skipping semantic search enrichment cleanly.");
    return { skipped: true, reason: "missing_key", articlesEnriched: 0, techniquesEnriched: 0 };
  }

  const kwPath = path.join(dataDir, "feed", "search", "keywords.json");
  const cachePath = path.join(dataDir, "ai-cache-search.json");
  const cache = loadAiCache(cachePath);
  const existing = readJson(kwPath, null);
  const store = existing && typeof existing === "object"
    ? { v: 1, updatedAt: existing.updatedAt || null, articles: { ...(existing.articles || {}) }, techniques: { ...(existing.techniques || {}) } }
    : { v: 1, updatedAt: null, articles: {}, techniques: {} };

  const pending = [];
  const queued = new Set();
  const register = (kind, id, text) => {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!id || clean.length < 15) return;
    const key = `${kind}:${id}`;
    const h = contentHash(clean.slice(0, 320));
    const bucket = kind === "art" ? store.articles : store.techniques;
    if (queued.has(key) || normalizeKeywords(bucket[id]).length) return;
    const cached = normalizeKeywords(cacheGet(cache, key, h, { ttlDays: 180, now }));
    if (cached.length) {
      bucket[id] = cached;
      return;
    }
    if (pending.length < maxNewItems) {
      queued.add(key);
      pending.push({ key, kind, id, text: clean.slice(0, 320), hash: h });
    }
  };

  // 1) Recent articles from latest.json
  const latest = readJson(path.join(dataDir, "feed", "latest.json"), []);
  if (Array.isArray(latest)) {
    // Collect existing keywords first, even if an earlier copy of the ID lacks them.
    for (const x of latest) {
      if (!x?.id || x.hid || normalizeKeywords(store.articles[x.id]).length) continue;
      const kw = normalizeKeywords(x.kw);
      if (kw.length) store.articles[x.id] = kw;
    }
    for (const x of latest) {
      if (!x || !x.id || x.hid) continue;
      register("art", x.id, [x.te || x.t || "", x.xe || x.x || "", (x.tg || []).join(" ")].filter(Boolean).join(" — "));
    }
  }

  // 2) Techniques from data/techniques.json (main branch)
  const techDoc = readJson(path.join(root, "data", "techniques.json"), null);
  if (techDoc && Array.isArray(techDoc.films)) {
    for (const f of techDoc.films) {
      for (const k of Array.isArray(f.k) ? f.k : []) {
        const tk = techniqueKey(f, k);
        register("tech", tk, [f.t, f.dop, k.n || "", k.x || "", (k.tp || []).join(" ")].filter(Boolean).join(" — "));
      }
    }
  }

  let articlesEnriched = 0;
  let techniquesEnriched = 0;

  for (let i = 0; i < pending.length; i += batchSize) {
    const chunk = pending.slice(i, i + batchSize);
    const res = await generateSearchKeywordsBatch(chunk, { geminiFn });
    if (!res.ok) {
      console.warn(`[enrich-search] Batch failed (${res.reason}: ${res.error}); keeping prior keywords intact.`);
      break;
    }
    for (const it of chunk) {
      const kw = res.results.get(it.key);
      if (!kw || !kw.length) continue;
      cacheSet(cache, it.key, kw, it.hash, now);
      if (it.kind === "art") {
        store.articles[it.id] = kw;
        articlesEnriched++;
      } else {
        store.techniques[it.id] = kw;
        techniquesEnriched++;
      }
    }
  }

  if (!dryRun && (articlesEnriched > 0 || techniquesEnriched > 0 || Object.keys(store.articles).length > 0 || Object.keys(store.techniques).length > 0)) {
    store.updatedAt = new Date(now).toISOString();
    fs.mkdirSync(path.dirname(kwPath), { recursive: true });
    fs.writeFileSync(kwPath, JSON.stringify(store) + "\n", "utf8");
    saveAiCache(cachePath, cache, { maxEntries: 12000, ttlDays: 180, now });
  }

  console.log(`[enrich-search] Done: articles=${articlesEnriched}, techniques=${techniquesEnriched}, totalArt=${Object.keys(store.articles).length}, totalTech=${Object.keys(store.techniques).length}${dryRun ? " (dry-run)" : ""}`);
  return { skipped: false, articlesEnriched, techniquesEnriched };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runSearchEnrichment();
}
