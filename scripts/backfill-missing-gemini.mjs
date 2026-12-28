#!/usr/bin/env node
// Metadata backfill with the Gemini API ("lite" model, batched, --limit 10 a target). It asks only for fields the site
// shows, filters or searches by, and only for what a language model can answer from the record itself:
//   Books (description, topics), Films (genres "g"), News (cinematographers named in the headline, into "n").
// Credits, camera and lens data, ISBNs and dates never come from here: they come from IMDb, Wikidata, publishers and
// library catalogues. (The Google Search lookup was taken out on 28 Dec 2026 at the owner's request.)
// A record that lacks none of these is passed over before any request.
// Non-destructive: Only fills null, "", or []. Never touches tor/sub/leak/vod/disc/img/coverUrl.
// Graceful exit (code 0, no edits) if GEMINI_API_KEY is unset or nothing needs backfilling.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey, outOfQuota } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheGet, cacheSet } from "./lib/ai-cache.mjs";
import { TOPICS } from "./lib/book-utils.mjs";

const ROOT = process.env.BACKFILL_ROOT ? path.resolve(process.env.BACKFILL_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.BACKFILL_DATA_DIR ? path.resolve(process.env.BACKFILL_DATA_DIR) : path.join(ROOT, "data");
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

const NEVER_OVERWRITE_KEYS = new Set(["tor", "sub", "leak", "vod", "disc", "img", "coverUrl", "poster", "yt", "u", "url", "links", "id"]);

function argNum(flag, envKey, fallback) {
  const idx = process.argv.indexOf(flag);
  const raw = idx > 0 ? process.argv[idx + 1] : (process.argv.find((a) => a.startsWith(flag + "=")) || "").split("=")[1] || process.env[envKey];
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export function isEmptyValue(v) {
  if (v === null || v === undefined) return true;
  if (typeof v === "string") return v.trim() === "";
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

export function fillScalar(obj, key, value) {
  if (!obj || NEVER_OVERWRITE_KEYS.has(key) || !isEmptyValue(obj[key])) return false;
  if (value === null || value === undefined) return false;
  if (typeof value === "string") {
    const clean = value.replace(/\s+/g, " ").trim();
    if (!clean || /^(null|undefined|n\/a|unknown|tba)$/i.test(clean)) return false;
    obj[key] = clean;
    return true;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    obj[key] = value;
    return true;
  }
  return false;
}

export function fillArray(obj, key, values, { max = 6, filterFn = null } = {}) {
  if (!obj || NEVER_OVERWRITE_KEYS.has(key) || !isEmptyValue(obj[key])) return false;
  if (!Array.isArray(values) || !values.length) return false;
  const out = [];
  const seen = new Set();
  for (const raw of values) {
    const s = String(raw || "").replace(/\s+/g, " ").trim();
    if (!s || /^(null|undefined|n\/a|unknown|tba)$/i.test(s)) continue;
    if (filterFn && !filterFn(s)) continue;
    const lk = s.toLowerCase();
    if (seen.has(lk)) continue;
    seen.add(lk);
    out.push(s);
    if (out.length >= max) break;
  }
  if (!out.length) return false;
  obj[key] = out;
  return true;
}

/* ---------- Schemas (Descriptive & Classification) ---------- */

const itemsOf = (properties) => ({ type: "OBJECT", properties: { items: { type: "ARRAY", items: { type: "OBJECT", properties: { key: { type: "STRING" }, ...properties }, required: ["key"] } } }, required: ["items"] });
const TIER1_BOOKS_SCHEMA = itemsOf({ description: { type: "STRING", nullable: true }, topics: { type: "ARRAY", items: { type: "STRING", enum: TOPICS } } });
const TIER1_FILMS_SCHEMA = itemsOf({ genres: { type: "ARRAY", items: { type: "STRING" } } });
const TIER1_NEWS_SCHEMA = itemsOf({ dops: { type: "ARRAY", items: { type: "STRING" } } });

/* ---------- What is missing: only fields the site uses ---------- */

export const bookNeeds = (b) => ["description", "topics"].filter((k) => isEmptyValue(b[k]));
/** The index also holds people, songs and podcasts named by an award: a bare title with no year, crew or IMDb id cannot be answered */
export const filmNeedsGenres = (f) => isEmptyValue(f.g) && !(isEmptyValue(f.im) && isEmptyValue(f.y) && isEmptyValue(f.dir) && isEmptyValue(f.dop));
/** A story no one is named on yet, and that the news desk (curate-news-gemini.mjs) has not read for names already */
export const newsNeedsDops = (x) => isEmptyValue(x.n) && isEmptyValue(x.aiSummary) && !x.filterTrace?.aiClassified;

const flatName = (s) => " " + String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
/** Full names that stand in the headline itself; anything else is a guess */
export function dopsInHeadline(names, headline) {
  const h = flatName(headline);
  return [...new Set((Array.isArray(names) ? names : []).map((d) => String(d || "").replace(/\s+/g, " ").trim()).filter((d) => d.includes(" ") && h.includes(flatName(d))))];
}

/* ---------- Main Orchestrator ---------- */

export async function runBackfillMissing({
  root = ROOT,
  dataDir = DATA_DIR,
  limit = argNum("--limit", "BACKFILL_LIMIT", 10),
  batchSize = 15,
  dryRun = process.argv.includes("--dry-run"),
  geminiFn = callGeminiJSON,
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[backfill-missing] GEMINI_API_KEY is not set; exiting cleanly without modifying any files.");
    return { skipped: true, reason: "missing_key", changedFiles: [], stats: {} };
  }

  const cachePath = path.join(dataDir, "ai-cache-backfill.json");
  const cache = loadAiCache(cachePath);
  const changedFiles = new Set();
  const stats = {
    t1Books: 0, t1Films: 0, t1News: 0,
  };

  const booksPath = path.join(dataDir, "books.json");
  const filmMetaPath = path.join(dataDir, "film-metadata.json");
  const latestPath = path.join(dataDir, "feed", "latest.json");

  const booksDoc = readJson(booksPath, null);
  const filmMetaDoc = readJson(filmMetaPath, null);
  const latestDoc = readJson(latestPath, null);

  let stop = false; // out of quota: nothing more is asked, everything done so far is saved

  const STRICT_RULE = "If you are not 100% certain of a field, return null (or empty array). Never guess or invent URLs, ISBNs, IDs, or specs.";

  // One Tier 1 target: choose the records that lack a field in use, reuse an answer already in the cache, ask for the
  // rest. An answer is kept with its values ({ v: 2, … }). An entry of an earlier version says only that the record was
  // asked about, so a record that still lacks a field is asked about once more; the others are not touched.
  const tier1 = async ({ list, needs, keyOf, hashOf, inputOf, file, stat, prompt, system, schema, temperature, keep, fill }) => {
    if (limit <= 0 || stop) return;
    const pending = [], targets = new Map(), use = (x, a) => { if (fill(x, a)) { stats[stat]++; changedFiles.add(file); } };
    for (const x of list) {
      if (!x || !needs(x)) continue;
      const key = keyOf(x), hash = hashOf(x);
      if (targets.has(key)) continue;
      const old = cacheGet(cache, key, hash, { ttlDays: 60, now });
      if (old?.v === 2) { use(x, old); continue; }
      if (pending.length < limit) { targets.set(key, x); pending.push({ key, hash, input: { key, ...inputOf(x) } }); }
    }
    for (let i = 0; i < pending.length; i += batchSize) {
      const chunk = pending.slice(i, i + batchSize);
      const res = await geminiFn({
        tier: "lite",
        prompt: `${prompt} (${chunk.length}):\n${chunk.map((c) => JSON.stringify(c.input)).join("\n")}`,
        systemInstruction: `${system} ${STRICT_RULE}`,
        responseSchema: schema,
        temperature,
        maxOutputTokens: 4096,
      });
      if (outOfQuota(res)) stop = true;
      if (!res.ok) { console.warn(`[backfill-missing] ${stat}: request failed (${res.reason}); nothing changed`); break; }
      for (const c of chunk) {
        const row = (res.data?.items || []).find((r) => r && r.key === c.key);
        const answer = { v: 2, ok: Boolean(row), ...(row ? keep(row) : {}) };
        cacheSet(cache, c.key, answer, c.hash, now);
        use(targets.get(c.key), answer);
      }
    }
  };

  // ===== Books (description, topics) =====
  await tier1({
    list: Array.isArray(booksDoc?.books) ? booksDoc.books : [], file: booksPath, stat: "t1Books",
    needs: (b) => b.title && bookNeeds(b).length,
    keyOf: (b) => `t1:book:${b.id || b.isbn13 || b.title.toLowerCase()}`,
    hashOf: (b) => contentHash({ title: b.title, authors: b.authors, publisher: b.publisher }),
    inputOf: (b) => ({ title: b.title, subtitle: b.subtitle || "", authors: b.authors || [], publisher: b.publisher || "", need: bookNeeds(b) }),
    prompt: "Backfill missing cinematography book metadata",
    system: `You complete book records of a cinematography library. Return only the fields listed in "need". description: a concise 1-2 sentence description of the book (max 240 chars). topics: cinematography or filmmaking, plus visual for light, color or composition.`,
    schema: TIER1_BOOKS_SCHEMA, temperature: 0.15,
    keep: (r) => ({ description: r.description || "", topics: r.topics || [] }),
    fill: (b, a) => { const d = fillScalar(b, "description", a.description), t = fillArray(b, "topics", a.topics, { max: 3, filterFn: (x) => TOPICS.includes(x) }); return d || t; },
  });

  // ===== Films (genres). scripts/build-film-metadata.mjs carries them over when it rebuilds the file =====
  await tier1({
    list: Array.isArray(filmMetaDoc?.films) ? filmMetaDoc.films : [], file: filmMetaPath, stat: "t1Films",
    needs: (f) => f.t && filmNeedsGenres(f),
    keyOf: (f) => `t1:film:${f.im || `${f.t.toLowerCase()}|${f.y || ""}`}`,
    hashOf: (f) => contentHash({ t: f.t, y: f.y, dir: f.dir, dop: f.dop }),
    inputOf: (f) => ({ title: f.t, year: f.y || null, dir: f.dir || [], dop: f.dop || [] }),
    prompt: "Backfill missing film genres",
    system: "Give up to 3 genres ONLY for films you are 100% certain about.",
    schema: TIER1_FILMS_SCHEMA, temperature: 0.1,
    keep: (r) => ({ g: r.genres || [] }),
    fill: (f, a) => fillArray(f, "g", a.g, { max: 3 }),
  });

  // ===== News (cinematographers named in the headline) =====
  await tier1({
    list: Array.isArray(latestDoc) ? latestDoc : [], file: latestPath, stat: "t1News",
    needs: (x) => x.t && newsNeedsDops(x),
    keyOf: (x) => `t1:feed:${x.id || x.u}`,
    hashOf: (x) => contentHash(x.te || x.t),
    inputOf: (x) => ({ title: x.te || x.t, source: x.s || x.d || "" }),
    prompt: "Find the cinematographers named in these headlines",
    system: "List the full names of cinematographers (directors of photography) that stand in the headline itself. Directors, actors and other crew are not cinematographers.",
    schema: TIER1_NEWS_SCHEMA, temperature: 0.1,
    keep: (r) => ({ dops: r.dops || [] }),
    fill: (x, a) => fillArray(x, "n", dopsInHeadline(a.dops, `${x.te || ""} ${x.t}`), { max: 3 }),
  });

  if (!dryRun) {
    try { saveAiCache(cachePath, cache, { maxEntries: 10000, ttlDays: 180, now }); } catch {}
    if (changedFiles.has(booksPath) && booksDoc) fs.writeFileSync(booksPath, JSON.stringify(booksDoc), "utf8");
    if (changedFiles.has(filmMetaPath) && filmMetaDoc) fs.writeFileSync(filmMetaPath, JSON.stringify(filmMetaDoc), "utf8");
    if (changedFiles.has(latestPath) && Array.isArray(latestDoc)) fs.writeFileSync(latestPath, JSON.stringify(latestDoc), "utf8");
  }

  const changedList = [...changedFiles].map((f) => path.relative(root, f));
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changedList.length > 0}\nfiles=${changedList.join(" ")}\n`);
  }
  console.log(`[backfill-missing] Done: ${JSON.stringify(stats)} · changed=${changedList.length}${dryRun ? " (dry-run)" : ""}`);
  return { skipped: false, changedFiles: changedList, stats };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runBackfillMissing();
}
