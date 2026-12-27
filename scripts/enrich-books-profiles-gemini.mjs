#!/usr/bin/env node
// Batched, cached Gemini enrichment for Books (config/books-discovered.json) and DoP Profiles (data/dop-profiles.json).
// Only processes entries missing descriptions or craft tags; never overwrites existing descriptions or drops records.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheGet, cacheSet } from "./lib/ai-cache.mjs";

const ROOT = process.env.ENRICH_ROOT ? path.resolve(process.env.ENRICH_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.ENRICH_DATA_DIR ? path.resolve(process.env.ENRICH_DATA_DIR) : path.join(ROOT, "data");
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

export const CRAFT_TAGS = [
  "lighting", "color-theory", "framing", "lens-history", "camera-movement",
  "film-stock", "exposure", "visual-storytelling", "directing-camera", "production-craft",
];

export const ENRICH_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          key: { type: "STRING", description: "Exact item key from input batch." },
          description: { type: "STRING", description: "Concise 1-2 sentence cinematography-focused description (max 240 chars)." },
          craftTags: {
            type: "ARRAY",
            items: { type: "STRING", enum: CRAFT_TAGS },
            description: "1 to 3 relevant craft tags.",
          },
        },
        required: ["key", "description", "craftTags"],
      },
    },
  },
  required: ["items"],
};

export async function enrichBatch(kind, batch, { geminiFn = callGeminiJSON } = {}) {
  if (!batch.length) return { ok: true, results: new Map() };
  const systemInstruction = [
    `You are a cinematography bibliographer and archivist enriching ${kind} entries for The DoP Gazette.`,
    "For each item, write a concise, factual 1-2 sentence cinematography-focused description (under 240 chars) and pick 1-3 craft tags.",
    "Never invent awards, ISBNs, or unverifiable claims; stay grounded in the title, author/credits, and known craft scope.",
  ].join("\n");

  const res = await geminiFn({

    tier: "lite",
    prompt: `Items (${batch.length}):\n${batch.map((x) => JSON.stringify(x.input)).join("\n")}`,
    systemInstruction,
    responseSchema: ENRICH_SCHEMA,
    temperature: 0.15,
    maxOutputTokens: 4096,
  });
  if (!res.ok) return { ok: false, reason: res.reason, error: res.error, results: new Map() };

  const validSet = new Set(CRAFT_TAGS);
  const results = new Map();
  for (const row of Array.isArray(res.data?.items) ? res.data.items : []) {
    if (!row || typeof row.key !== "string") continue;
    const description = String(row.description || "").replace(/\s+/g, " ").trim().slice(0, 260);
    const craftTags = [...new Set((Array.isArray(row.craftTags) ? row.craftTags : []).filter((t) => validSet.has(t)))].slice(0, 3);
    if (!description && !craftTags.length) continue;
    results.set(row.key, { description, craftTags });
  }
  return { ok: true, results };
}

export async function runEnrichBooksAndProfiles({
  root = ROOT,
  dataDir = DATA_DIR,
  batchSize = 15,
  maxItems = Number(process.env.ENRICH_MAX_ITEMS || 45),
  dryRun = process.argv.includes("--dry-run"),
  geminiFn = callGeminiJSON,
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[enrich-gemini] GEMINI_API_KEY is not set; exiting cleanly without modifying files.");
    return { changedBooks: false, changedProfiles: false, skipped: true, reason: "missing_key", enrichedBooks: 0, enrichedProfiles: 0 };
  }

  const cachePath = path.join(dataDir, "ai-cache-enrich.json");
  const cache = loadAiCache(cachePath);

  // 1. Books (config/books-discovered.json)
  const booksPath = path.join(root, "config", "books-discovered.json");
  const booksDoc = readJson(booksPath, null);
  let enrichedBooks = 0;
  let changedBooks = false;

  if (booksDoc && Array.isArray(booksDoc.books)) {
    const pending = [];
    const targetByKey = new Map();
    for (const b of booksDoc.books) {
      if (!b || !b.title) continue;
      const needsDesc = !String(b.description || "").trim();
      const needsTags = !Array.isArray(b.craftTags) || !b.craftTags.length;
      if (!needsDesc && !needsTags) continue;
      const key = `book:${b.isbn13 || b.title.toLowerCase()}`;
      const h = contentHash({ title: b.title, authors: b.authors, publisher: b.publisher });
      const cached = cacheGet(cache, key, h, { ttlDays: 365, now });
      if (cached) {
        if (needsDesc && cached.description) { b.description = cached.description; changedBooks = true; }
        if (needsTags && cached.craftTags?.length) { b.craftTags = cached.craftTags; changedBooks = true; }
        continue;
      }
      if (pending.length < maxItems && !targetByKey.has(key)) {
        pending.push({ key, hash: h, input: { key, title: b.title, subtitle: b.subtitle || "", authors: b.authors || [], publisher: b.publisher || "" } });
        targetByKey.set(key, b);
      }
    }

    for (let i = 0; i < pending.length; i += batchSize) {
      const chunk = pending.slice(i, i + batchSize);
      const res = await enrichBatch("cinematography book", chunk, { geminiFn });
      if (!res.ok) {
        console.warn(`[enrich-gemini] Book batch failed (${res.reason}): keeping prior data intact.`);
        break;
      }
      for (const item of chunk) {
        const out = res.results.get(item.key);
        if (!out) continue;
        cacheSet(cache, item.key, out, item.hash, now);
        const b = targetByKey.get(item.key);
        if (!String(b.description || "").trim() && out.description) { b.description = out.description; changedBooks = true; }
        if ((!Array.isArray(b.craftTags) || !b.craftTags.length) && out.craftTags.length) { b.craftTags = out.craftTags; changedBooks = true; }
        enrichedBooks++;
      }
    }
  }

  // 2. DoP Profiles (data/dop-profiles.json, when present in dataDir)
  const profPath = path.join(dataDir, "dop-profiles.json");
  const profDoc = readJson(profPath, null);
  let enrichedProfiles = 0;
  let changedProfiles = false;

  if (profDoc && profDoc.profiles && typeof profDoc.profiles === "object") {
    const pending = [];
    const targetByKey = new Map();
    for (const [id, p] of Object.entries(profDoc.profiles)) {
      if (!p || typeof p !== "object") continue;
      const needsBlurb = !String(p.aiBlurb || "").trim();
      const needsTags = !Array.isArray(p.craftTags) || !p.craftTags.length;
      if (!needsBlurb && !needsTags) continue;
      const films = (Array.isArray(p.f) ? p.f : []).slice(0, 8).map((x) => `${x[0]} (${x[1] || ""})`);
      if (!films.length) continue;
      const key = `dop:${id}`;
      const h = contentHash({ id, films });
      const cached = cacheGet(cache, key, h, { ttlDays: 365, now });
      if (cached) {
        if (needsBlurb && cached.description) { p.aiBlurb = cached.description; changedProfiles = true; }
        if (needsTags && cached.craftTags?.length) { p.craftTags = cached.craftTags; changedProfiles = true; }
        continue;
      }
      if (pending.length < maxItems && !targetByKey.has(key)) {
        pending.push({ key, hash: h, input: { key, name: p.n || id, films } });
        targetByKey.set(key, p);
      }
    }

    for (let i = 0; i < pending.length; i += batchSize) {
      const chunk = pending.slice(i, i + batchSize);
      const res = await enrichBatch("cinematographer profile", chunk, { geminiFn });
      if (!res.ok) {
        console.warn(`[enrich-gemini] Profile batch failed (${res.reason}): keeping prior data intact.`);
        break;
      }
      for (const item of chunk) {
        const out = res.results.get(item.key);
        if (!out) continue;
        cacheSet(cache, item.key, out, item.hash, now);
        const p = targetByKey.get(item.key);
        if (!String(p.aiBlurb || "").trim() && out.description) { p.aiBlurb = out.description; changedProfiles = true; }
        if ((!Array.isArray(p.craftTags) || !p.craftTags.length) && out.craftTags.length) { p.craftTags = out.craftTags; changedProfiles = true; }
        enrichedProfiles++;
      }
    }
  }

  if (!dryRun) {
    try { saveAiCache(cachePath, cache, { maxEntries: 6000, ttlDays: 365, now }); } catch {}
    if (changedBooks && booksDoc) fs.writeFileSync(booksPath, JSON.stringify(booksDoc, null, 2) + "\n", "utf8");
    if (changedProfiles && profDoc) fs.writeFileSync(profPath, JSON.stringify(profDoc), "utf8");
  }
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed_books=${changedBooks}\nenriched_books=${enrichedBooks}\nenriched_profiles=${enrichedProfiles}\n`);
  }
  console.log(`[enrich-gemini] Done: books=+${enrichedBooks} (changed=${changedBooks}), profiles=+${enrichedProfiles} (changed=${changedProfiles})${dryRun ? " (dry-run)" : ""}`);
  return { changedBooks, changedProfiles, skipped: false, enrichedBooks, enrichedProfiles };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runEnrichBooksAndProfiles();
}
