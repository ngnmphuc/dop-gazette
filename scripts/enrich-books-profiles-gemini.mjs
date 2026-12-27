#!/usr/bin/env node
// Batched, cached Gemini descriptions for the books of config/books-discovered.json that have none; never overwrites a
// description or drops a record. (28 Dec 2026: the blurbs and craft tags it also wrote, for books and for the
// cinematographers' profiles, were read by nothing and are no longer asked for. The file keeps its name for the workflow.)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheGet, cacheSet } from "./lib/ai-cache.mjs";

const ROOT = process.env.ENRICH_ROOT ? path.resolve(process.env.ENRICH_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.ENRICH_DATA_DIR ? path.resolve(process.env.ENRICH_DATA_DIR) : path.join(ROOT, "data");
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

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
        },
        required: ["key", "description"],
      },
    },
  },
  required: ["items"],
};

export async function enrichBatch(batch, { geminiFn = callGeminiJSON } = {}) {
  if (!batch.length) return { ok: true, results: new Map() };
  const systemInstruction = [
    `You are a cinematography bibliographer and archivist describing cinematography books for The DoP Gazette.`,
    "For each item, write a concise, factual 1-2 sentence cinematography-focused description (under 240 chars).",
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

  const results = new Map();
  for (const row of Array.isArray(res.data?.items) ? res.data.items : []) {
    if (!row || typeof row.key !== "string") continue;
    const description = String(row.description || "").replace(/\s+/g, " ").trim().slice(0, 260);
    if (!description) continue;
    results.set(row.key, { description });
  }
  return { ok: true, results };
}

export async function runEnrichBooks({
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
    return { changedBooks: false, skipped: true, reason: "missing_key", enrichedBooks: 0 };
  }

  const cachePath = path.join(dataDir, "ai-cache-enrich.json");
  const cache = loadAiCache(cachePath);

  const booksPath = path.join(root, "config", "books-discovered.json");
  const booksDoc = readJson(booksPath, null);
  let enrichedBooks = 0;
  let changedBooks = false;

  if (booksDoc && Array.isArray(booksDoc.books)) {
    const pending = [];
    const targetByKey = new Map();
    for (const b of booksDoc.books) {
      if (!b || !b.title) continue;
      if (String(b.description || "").trim()) continue;
      const key = `book:${b.isbn13 || b.title.toLowerCase()}`;
      const h = contentHash({ title: b.title, authors: b.authors, publisher: b.publisher });
      const cached = cacheGet(cache, key, h, { ttlDays: 365, now });
      // an older entry may hold tags alone: it does not stand for a description. An empty answer of this version does.
      if (cached?.description) { b.description = cached.description; changedBooks = true; continue; }
      if (cached?.v === 2) continue;
      if (pending.length < maxItems && !targetByKey.has(key)) {
        pending.push({ key, hash: h, input: { key, title: b.title, subtitle: b.subtitle || "", authors: b.authors || [], publisher: b.publisher || "" } });
        targetByKey.set(key, b);
      }
    }

    for (let i = 0; i < pending.length; i += batchSize) {
      const chunk = pending.slice(i, i + batchSize);
      const res = await enrichBatch(chunk, { geminiFn });
      if (!res.ok) {
        console.warn(`[enrich-gemini] Book batch failed (${res.reason}): keeping prior data intact.`);
        break;
      }
      for (const item of chunk) {
        const out = res.results.get(item.key);
        cacheSet(cache, item.key, { v: 2, description: out?.description || "" }, item.hash, now);
        if (!out) continue;
        targetByKey.get(item.key).description = out.description; changedBooks = true;
        enrichedBooks++;
      }
    }
  }

  if (!dryRun) {
    try { saveAiCache(cachePath, cache, { maxEntries: 6000, ttlDays: 365, now }); } catch {}
    if (changedBooks && booksDoc) fs.writeFileSync(booksPath, JSON.stringify(booksDoc, null, 2) + "\n", "utf8");
  }
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed_books=${changedBooks}\nenriched_books=${enrichedBooks}\n`);
  }
  console.log(`[enrich-gemini] Done: books=+${enrichedBooks} (changed=${changedBooks})${dryRun ? " (dry-run)" : ""}`);
  return { changedBooks, skipped: false, enrichedBooks };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runEnrichBooks();
}
