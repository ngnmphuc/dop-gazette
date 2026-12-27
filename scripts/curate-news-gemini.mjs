#!/usr/bin/env node
// Smart News & Interviews Curation (latest.json & DoP interview archive) via batched, cached Gemini pass.
// Filters non-craft noise (distribution deals, box-office fluff), writes 1-2 sentence craft-focused summaries,
// and auto-tags DoPs, films, and cinematography topics.
// Exits cleanly (code 0) without modifying files if GEMINI_API_KEY is missing or rate-limited.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheGet, cacheSet, dopWordsArchivePath } from "./lib/ai-cache.mjs";

const ROOT = process.env.CURATE_ROOT ? path.resolve(process.env.CURATE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

export const CURATION_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          key: { type: "STRING", description: "Exact item key passed in the input batch." },
          craft: { type: "BOOLEAN", description: "True if genuine cinematography craft, lighting/lens/camera/color breakdown, or DoP interview; false for generic distribution deals, box-office fluff, casting gossip, or PR promos." },
          summary: { type: "STRING", description: "Concise 1-2 sentence cinematography-focused summary (under 240 chars). Empty string if craft is false." },
          dops: { type: "ARRAY", items: { type: "STRING" }, description: "Cinematographers named or featured." },
          films: { type: "ARRAY", items: { type: "STRING" }, description: "Films or TV series discussed." },
          topics: { type: "ARRAY", items: { type: "STRING" }, description: "Up to 3 craft topics (e.g. Lighting, Lens, Exposure, Negative, Color, Format, Camera, Movement, Night, DI)." },
        },
        required: ["key", "craft", "summary", "dops", "films", "topics"],
      },
    },
  },
  required: ["items"],
};

export async function curateBatch(batch, { geminiFn = callGeminiJSON } = {}) {
  if (!batch.length) return { ok: true, results: new Map() };
  const lines = batch.map((it) => JSON.stringify({ key: it.key, title: it.title, source: it.source, snippet: String(it.snippet || "").slice(0, 260) }));
  const systemInstruction = [
    "You are a cinematography news curator for The DoP Gazette.",
    "Evaluate each headline/snippet in the batch:",
    "- Set `craft: true` ONLY for cinematography craft, camera/lens/lighting/color/format breakdowns, behind-the-scenes visual craft, or DoP interviews.",
    "- Set `craft: false` for generic festival distribution acquisitions, box-office numbers, casting rumors, release-date promos, or non-cinematography news.",
    "- For `craft: true` items, write a sharp 1-2 sentence cinematography-focused `summary` (max 240 chars) and tag relevant `dops`, `films`, and up to 3 craft `topics`.",
    "- Return one object per input `key` using the exact `key` string.",
  ].join("\n");

  const res = await geminiFn({
    prompt: `Items to curate (${batch.length}):\n${lines.join("\n")}`,
    systemInstruction,
    responseSchema: CURATION_SCHEMA,
    temperature: 0.1,
    maxOutputTokens: 4096,
  });
  if (!res.ok) return { ok: false, reason: res.reason, error: res.error, results: new Map() };

  const results = new Map();
  for (const row of Array.isArray(res.data?.items) ? res.data.items : []) {
    if (!row || typeof row.key !== "string") continue;
    results.set(row.key, {
      craft: Boolean(row.craft),
      summary: String(row.summary || "").replace(/\s+/g, " ").trim().slice(0, 260),
      dops: [...new Set((Array.isArray(row.dops) ? row.dops : []).map((s) => String(s || "").trim()).filter(Boolean))].slice(0, 4),
      films: [...new Set((Array.isArray(row.films) ? row.films : []).map((s) => String(s || "").trim()).filter(Boolean))].slice(0, 4),
      topics: [...new Set((Array.isArray(row.topics) ? row.topics : []).map((s) => String(s || "").trim()).filter(Boolean))].slice(0, 3),
    });
  }
  return { ok: true, results };
}

function applyCuration(target, cur) {
  if (!cur) return false;
  let changed = false;
  if (target.aiCraft !== cur.craft) { target.aiCraft = cur.craft; changed = true; }
  if (cur.craft && cur.summary && target.aiSummary !== cur.summary) { target.aiSummary = cur.summary; changed = true; }
  if (cur.topics.length && JSON.stringify(target.aiTopics || []) !== JSON.stringify(cur.topics)) { target.aiTopics = cur.topics; changed = true; }
  if (cur.films.length && JSON.stringify(target.aiFilms || []) !== JSON.stringify(cur.films)) { target.aiFilms = cur.films; changed = true; }
  if (cur.dops.length && Array.isArray(target.n)) {
    for (const d of cur.dops) if (!target.n.includes(d)) { target.n.push(d); changed = true; }
  }
  return changed;
}

export async function runNewsCuration({
  root = ROOT,
  batchSize = 20,
  maxNewItems = Number(process.env.CURATE_MAX_ITEMS || 60),
  dryRun = process.argv.includes("--dry-run"),
  geminiFn = callGeminiJSON,
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[curate-news] GEMINI_API_KEY is not set; skipping Gemini curation pass cleanly.");
    return { skipped: true, reason: "missing_key", processed: 0, updated: 0 };
  }

  const latestPath = path.join(root, "data", "feed", "latest.json");
  const wordsPath = dopWordsArchivePath(path.join(root, "data"));
  const cachePath = path.join(root, "data", "ai-cache-curation.json");
  const cache = loadAiCache(cachePath);

  const latest = readJson(latestPath, null);
  const words = readJson(wordsPath, null);
  const pending = [];
  const targetsByKey = new Map();

  const register = (item, key, title, source, snippet) => {
    if (!key || !title) return;
    const h = contentHash({ title, snippet: String(snippet || "").slice(0, 260) });
    const cached = cacheGet(cache, key, h, { ttlDays: 90, now });
    if (cached) {
      applyCuration(item, cached);
      return;
    }
    if (pending.length < maxNewItems && !targetsByKey.has(key)) {
      pending.push({ key, title, source, snippet, hash: h });
      targetsByKey.set(key, item);
    }
  };

  if (Array.isArray(latest)) {
    for (const x of latest) {
      if (!x || !x.u) continue;
      register(x, `feed:${x.id || x.u}`, x.te || x.t || "", x.s || x.d || "", x.xe || x.x || "");
    }
  }
  if (words && words.people && typeof words.people === "object") {
    for (const [pid, person] of Object.entries(words.people)) {
      for (const w of person?.w || []) {
        if (!w || !w.u || !w.t) continue;
        register(w, `word:${pid}:${w.u}`, w.t, w.s || "", w.f || "");
      }
    }
  }

  let processed = 0;
  let updated = 0;
  for (let i = 0; i < pending.length; i += batchSize) {
    const chunk = pending.slice(i, i + batchSize);
    const res = await curateBatch(chunk, { geminiFn });
    if (!res.ok) {
      console.warn(`[curate-news] Batch failed (${res.reason}: ${res.error}); keeping prior data intact.`);
      break;
    }
    for (const it of chunk) {
      const cur = res.results.get(it.key);
      if (!cur) continue;
      processed++;
      cacheSet(cache, it.key, cur, it.hash, now);
      if (applyCuration(targetsByKey.get(it.key), cur)) updated++;
    }
  }

  if (!dryRun && processed > 0) {
    saveAiCache(cachePath, cache, { maxEntries: 8000, ttlDays: 90, now });
    if (Array.isArray(latest)) fs.writeFileSync(latestPath, JSON.stringify(latest), "utf8");
    if (words && words.people) fs.writeFileSync(wordsPath, JSON.stringify(words), "utf8");
  }
  console.log(`[curate-news] Done: processed=${processed}, updated=${updated}, pendingTotal=${pending.length}${dryRun ? " (dry-run)" : ""}`);
  return { skipped: false, processed, updated };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runNewsCuration();
}
