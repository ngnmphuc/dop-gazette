#!/usr/bin/env node
// Permanent Craft Profiles Enrichment -> data/craft-profiles.json
// Uses tier: "craft" (gemini-helium, 15s pacing, default --limit 4 batches/run).
// Permanently cached in data/craft-profiles.json + data/ai-cache-craft-profiles.json so each item is enriched once.
import fs from "node:fs";
import path from "node:path";
import { loadCraftCatalog, allCatalogItems } from "./lib/craft-catalog.mjs";
import { callGeminiJSON, hasGeminiKey, outOfQuota } from "./lib/gemini.mjs";
import { loadAiCache, cacheHas, cacheSet, saveAiCache } from "./lib/ai-cache.mjs";

const BATCH_SIZE = 5;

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

const PROFILE_BATCH_SCHEMA = {
  type: "object",
  properties: {
    profiles: {
      type: "array",
      items: {
        type: "object",
        properties: {
          key: { type: "string" },
          summary: { type: "string" },
          character: { type: "string" },
          useCases: { type: "array", items: { type: "string" } },
          setNotes: { type: "string" },
        },
        required: ["key", "summary", "character", "useCases", "setNotes"],
      },
    },
  },
  required: ["profiles"],
};

function pillarGuidance(pillar) {
  if (pillar === "cameras") {
    return "Focus on sensor/gate behavior, highlight roll-off, color science, ergonomic workflow, and why DoPs choose this camera.";
  }
  if (pillar === "lenses" || pillar === "lensFilters") {
    return "Focus on optical character: sharpness vs micro-contrast, highlight roll-off, skin tones, flare/breathing, diffusion behavior, and typical pairings.";
  }
  if (pillar === "aspectRatios") {
    return "Focus on framing & composition psychology, spatial tension, historical/format lineage, and typical camera/lens pairings.";
  }
  if (pillar === "negatives") {
    return "Focus on grain structure, exposure latitude, shadow/highlight response, color rendition, skin tones, and push/pull behavior.";
  }
  return "Focus on beam quality, color/output character, practical rigging/power/DMX/CRMX or grip workflow, and typical set prep applications.";
}

export function sanitizeProfile(raw) {
  if (!raw || typeof raw !== "object") return null;
  const key = String(raw.key || "").trim();
  const summary = String(raw.summary || "").replace(/\s+/g, " ").trim();
  const character = String(raw.character || "").replace(/\s+/g, " ").trim();
  const setNotes = String(raw.setNotes || "").replace(/\s+/g, " ").trim();
  const useCases = (Array.isArray(raw.useCases) ? raw.useCases : [])
    .map((u) => String(u || "").replace(/\s+/g, " ").trim())
    .filter((u) => u.length >= 4 && u.length <= 140)
    .slice(0, 5);

  if (!key || summary.length < 25 || character.length < 15) return null;
  return {
    summary: summary.slice(0, 420),
    character: character.slice(0, 360),
    useCases,
    setNotes: setNotes.slice(0, 320),
  };
}

export async function enrichCraftProfiles({
  root = process.cwd(),
  dataDir = path.join(root, "data"),
  limit = 4,
  batchSize = BATCH_SIZE,
  dryRun = false,
  apiKey = process.env.GEMINI_API_KEY,
  fetchImpl = globalThis.fetch,
  paceMs,
  quiet = false,
  now = Date.now(),
} = {}) {
  const catalog = loadCraftCatalog(root);
  const discovered = readJsonSafe(path.join(dataDir, "lighting-discovered.json"), { items: [] }) || { items: [] };
  const profilesPath = path.join(dataDir, "craft-profiles.json");
  const existing = readJsonSafe(profilesPath, { version: 1, items: {} }) || { version: 1, items: {} };
  const cachePath = path.join(dataDir, "ai-cache-craft-profiles.json");
  const cache = loadAiCache(cachePath);

  const itemsMap = { ...(existing.items || {}) };
  const allItems = [
    ...allCatalogItems(catalog),
    ...(Array.isArray(discovered.items) ? discovered.items.map((d) => ({ pillar: "lighting", ...d })) : []),
  ];

  // Filter to unenriched items (never overwrite existing valid profiles)
  const pendingByPillar = new Map();
  for (const item of allItems) {
    const key = `${item.pillar}:${item.id}`;
    if (itemsMap[key]?.summary && itemsMap[key]?.character) continue;
    if (cacheHas(cache, key, "", { ttlDays: 365, now })) continue;
    if (!pendingByPillar.has(item.pillar)) pendingByPillar.set(item.pillar, []);
    pendingByPillar.get(item.pillar).push({ key, item });
  }

  // Build batches grouped by pillar
  const batches = [];
  for (const [pillar, list] of pendingByPillar.entries()) {
    for (let i = 0; i < list.length; i += batchSize) {
      batches.push({ pillar, entries: list.slice(i, i + batchSize) });
    }
  }

  let geminiCalls = 0;
  let enrichedCount = 0;
  let stoppedEarly = false;

  if (hasGeminiKey(apiKey) && limit > 0) {
    for (const batch of batches.slice(0, limit)) {
      const payloadList = batch.entries.map(({ key, item }) => ({
        key,
        name: item.name,
        brand: item.brand || null,
        subcategory: item.subcategory || item.format || item.optics || item.category || null,
        knownSpecs: item.specs || item.visual || null,
      }));

      const prompt = [
        `Write concise, practical cinematographer reference profiles for each item below.`,
        `Guidance: ${pillarGuidance(batch.pillar)}`,
        `STRICT RULES:`,
        `- Return the exact "key" for each item.`,
        `- Do NOT invent specific unverified numeric specs (no made-up stop-loss, lumen, or weight numbers).`,
        `- Keep summary 1-2 sentences, character 1-2 sentences, useCases 2-4 crisp phrases, setNotes 1-2 practical sentences.`,
        ``,
        `Items:\n${JSON.stringify(payloadList, null, 2)}`,
      ].join("\n");

      geminiCalls++;
      const res = await callGeminiJSON({
        tier: "craft",
        prompt,
        responseSchema: PROFILE_BATCH_SCHEMA,
        maxOutputTokens: 2500,
        temperature: 0.2,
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

      const validKeys = new Set(batch.entries.map((e) => e.key));
      const profiles = Array.isArray(res.data.profiles) ? res.data.profiles : [];
      for (const raw of profiles) {
        const clean = sanitizeProfile(raw);
        if (!clean || !validKeys.has(raw.key)) continue;
        if (!itemsMap[raw.key]) {
          itemsMap[raw.key] = { ...clean, enrichedAt: new Date(now).toISOString() };
          cacheSet(cache, raw.key, { ok: true }, "", now);
          enrichedCount++;
        }
      }
    }
  }

  const output = {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    stats: {
      totalEnriched: Object.keys(itemsMap).length,
      totalCatalog: allItems.length,
      newlyEnriched: enrichedCount,
      geminiCalls,
      stoppedEarly,
    },
    items: itemsMap,
  };

  if (!dryRun && (enrichedCount > 0 || !fs.existsSync(profilesPath))) {
    writeJsonAtomic(profilesPath, output);
    saveAiCache(cachePath, cache, { maxEntries: 3000, ttlDays: 3650, now });
  }

  return output;
}

function parseArgs(argv) {
  const opts = { limit: 4, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--limit" && argv[i + 1]) opts.limit = Math.min(20, Math.max(0, Number(argv[++i]) || 0));
    else if (argv[i] === "--dry-run") opts.dryRun = true;
  }
  return opts;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opts = parseArgs(process.argv.slice(2));
  const res = await enrichCraftProfiles(opts);
  console.log(
    `[enrich-craft-profiles] enriched=${res.stats.totalEnriched}/${res.stats.totalCatalog} new=${res.stats.newlyEnriched} calls=${res.stats.geminiCalls} stoppedEarly=${res.stats.stoppedEarly}`
  );
}
