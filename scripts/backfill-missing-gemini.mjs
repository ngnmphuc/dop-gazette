#!/usr/bin/env node
// Comprehensive Two-Tier Full Metadata Backfill Pipeline using Gemini API + Google Search Grounding.
// - Tier 1 (Batched Structured Outputs, default --limit 10/target, "lite" model):
//     Books (description, craftTags, topics), DoP Profiles (bio, visualStyle, craftTags),
//     News & Interviews (aiSummary, aiTopics, aiFilms, matched DoPs), Films (synopsis, genres, craftTags).
// - Tier 2 (Google Search Grounding, at most --grounded-limit 3 requests a day in all, films first):
//     Films (dir, dop, y, country, language, runtime, camera, lens, negative, aspectRatio, color, soundMix, companies, im),
//     Books (publisher, publishYear, pageCount, isbn13),
//     DoP Profiles (birthYear, nationality, society, notableAwards, keyFilms).
// Verification Gate: Tier 2 fields are ONLY saved when groundingSources is non-empty.
// URL Safety: Never invent URLs or image links; any URL must appear verbatim in groundingSources AND return HTTP 200.
// Non-destructive: Only fills null, "", or []. Never touches tor/sub/leak/vod/disc/img/coverUrl.
// Graceful exit (code 0, no edits) if GEMINI_API_KEY is unset or nothing needs backfilling.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey, outOfQuota } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheHas, cacheSet, dopWordsArchivePath } from "./lib/ai-cache.mjs";

const ROOT = process.env.BACKFILL_ROOT ? path.resolve(process.env.BACKFILL_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.BACKFILL_DATA_DIR ? path.resolve(process.env.BACKFILL_DATA_DIR) : path.join(ROOT, "data");
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

export const CRAFT_TAGS = [
  "lighting", "color-theory", "framing", "lens-history", "camera-movement",
  "film-stock", "exposure", "visual-storytelling", "directing-camera", "production-craft",
];

const CRAFT_TAG_SET = new Set(CRAFT_TAGS);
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

export async function verifyGroundedUrl(url, groundingSources, fetchImpl = fetch) {
  const u = String(url || "").trim();
  if (!/^https:\/\//i.test(u)) return null;
  const inSources = (Array.isArray(groundingSources) ? groundingSources : []).some((s) => s && s.uri === u);
  if (!inSources) return null;
  try {
    const r = await fetchImpl(u, {
      method: "HEAD",
      headers: { "user-agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)" },
      signal: AbortSignal.timeout(10000),
    });
    if (r.status === 200) return u;
    if (r.status === 405) {
      const r2 = await fetchImpl(u, { method: "GET", headers: { "user-agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)" }, signal: AbortSignal.timeout(10000) });
      return r2.status === 200 ? u : null;
    }
    return null;
  } catch {
    return null;
  }
}

/* ---------- Tier 1 Schemas (Descriptive & Classification) ---------- */

const TIER1_BOOKS_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          key: { type: "STRING" },
          description: { type: "STRING", nullable: true },
          craftTags: { type: "ARRAY", items: { type: "STRING", enum: CRAFT_TAGS } },
          topics: { type: "ARRAY", items: { type: "STRING" } },
        },
        required: ["key", "craftTags"],
      },
    },
  },
  required: ["items"],
};

const TIER1_PROFILES_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          key: { type: "STRING" },
          bio: { type: "STRING", nullable: true },
          visualStyle: { type: "STRING", nullable: true },
          craftTags: { type: "ARRAY", items: { type: "STRING", enum: CRAFT_TAGS } },
        },
        required: ["key", "craftTags"],
      },
    },
  },
  required: ["items"],
};

const TIER1_FILMS_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          key: { type: "STRING" },
          synopsis: { type: "STRING", nullable: true },
          genres: { type: "ARRAY", items: { type: "STRING" } },
          craftTags: { type: "ARRAY", items: { type: "STRING", enum: CRAFT_TAGS } },
        },
        required: ["key"],
      },
    },
  },
  required: ["items"],
};

const TIER1_NEWS_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          key: { type: "STRING" },
          aiSummary: { type: "STRING", nullable: true },
          aiTopics: { type: "ARRAY", items: { type: "STRING" } },
          aiFilms: { type: "ARRAY", items: { type: "STRING" } },
          dops: { type: "ARRAY", items: { type: "STRING" } },
        },
        required: ["key"],
      },
    },
  },
  required: ["items"],
};

/* ---------- Tier 2 Schemas (Factual & Technical — Grounded Only) ---------- */

const TIER2_FILM_SCHEMA = {
  type: "OBJECT",
  properties: {
    dir: { type: "ARRAY", items: { type: "STRING" } },
    dop: { type: "ARRAY", items: { type: "STRING" } },
    y: { type: "INTEGER", nullable: true },
    country: { type: "STRING", nullable: true },
    language: { type: "STRING", nullable: true },
    runtime: { type: "INTEGER", nullable: true },
    camera: { type: "ARRAY", items: { type: "STRING" } },
    lens: { type: "ARRAY", items: { type: "STRING" } },
    negative: { type: "ARRAY", items: { type: "STRING" } },
    aspectRatio: { type: "ARRAY", items: { type: "STRING" } },
    color: { type: "STRING", nullable: true },
    soundMix: { type: "ARRAY", items: { type: "STRING" } },
    companies: { type: "ARRAY", items: { type: "STRING" } },
    im: { type: "STRING", nullable: true },
  },
};

const TIER2_BOOK_SCHEMA = {
  type: "OBJECT",
  properties: {
    publisher: { type: "STRING", nullable: true },
    publishYear: { type: "INTEGER", nullable: true },
    pageCount: { type: "INTEGER", nullable: true },
    isbn13: { type: "STRING", nullable: true },
  },
};

const TIER2_PROFILE_SCHEMA = {
  type: "OBJECT",
  properties: {
    birthYear: { type: "INTEGER", nullable: true },
    nationality: { type: "STRING", nullable: true },
    society: { type: "STRING", nullable: true },
    notableAwards: { type: "ARRAY", items: { type: "STRING" } },
    keyFilms: { type: "ARRAY", items: { type: "STRING" } },
  },
};

/* ---------- Tier 2 Safe Appliers (Require non-empty groundingSources) ---------- */

export function applyGroundedFilmFields(film, data, groundingSources) {
  if (!film || !data || !Array.isArray(groundingSources) || !groundingSources.length) return false;
  let changed = false;
  if (fillArray(film, "dir", data.dir, { max: 4 })) changed = true;
  if (fillArray(film, "dop", data.dop, { max: 4 })) changed = true;
  if (Number.isInteger(data.y) && data.y >= 1900 && data.y <= 2035 && fillScalar(film, "y", data.y)) changed = true;
  if (fillScalar(film, "country", data.country)) changed = true;
  if (fillScalar(film, "language", data.language)) changed = true;
  if (Number.isInteger(data.runtime) && data.runtime >= 10 && data.runtime <= 600 && fillScalar(film, "runtime", data.runtime)) changed = true;
  if (fillArray(film, "camera", data.camera, { max: 6 })) changed = true;
  if (fillArray(film, "lens", data.lens, { max: 6 })) changed = true;
  if (fillArray(film, "negative", data.negative, { max: 4 })) changed = true;
  if (fillArray(film, "aspectRatio", data.aspectRatio, { max: 3, filterFn: (s) => /\d/.test(s) && s.includes(":") && s.length <= 40 })) changed = true;
  if (fillScalar(film, "color", data.color)) changed = true;
  if (fillArray(film, "soundMix", data.soundMix, { max: 4 })) changed = true;
  if (fillArray(film, "companies", data.companies, { max: 5 })) changed = true;
  const imdb = String(data.im || "").trim();
  if (/^tt\d{6,10}$/.test(imdb) && fillScalar(film, "im", imdb)) changed = true;
  return changed;
}

export function applyGroundedBookFields(book, data, groundingSources) {
  if (!book || !data || !Array.isArray(groundingSources) || !groundingSources.length) return false;
  let changed = false;
  if (fillScalar(book, "publisher", data.publisher)) changed = true;
  if (Number.isInteger(data.publishYear) && data.publishYear >= 1900 && data.publishYear <= 2035 && fillScalar(book, "publishYear", data.publishYear)) changed = true;
  if (Number.isInteger(data.pageCount) && data.pageCount >= 16 && data.pageCount <= 3000 && fillScalar(book, "pageCount", data.pageCount)) changed = true;
  const isbn = String(data.isbn13 || "").replace(/[-\s]/g, "").trim();
  if (/^97[89]\d{10}$/.test(isbn) && fillScalar(book, "isbn13", isbn)) changed = true;
  return changed;
}

export function applyGroundedProfileFields(profile, data, groundingSources) {
  if (!profile || !data || !Array.isArray(groundingSources) || !groundingSources.length) return false;
  let changed = false;
  if (Number.isInteger(data.birthYear) && data.birthYear >= 1870 && data.birthYear <= 2010 && fillScalar(profile, "birthYear", data.birthYear)) changed = true;
  if (fillScalar(profile, "nationality", data.nationality)) changed = true;
  if (fillScalar(profile, "society", data.society)) changed = true;
  if (fillArray(profile, "notableAwards", data.notableAwards, { max: 6 })) changed = true;
  if (fillArray(profile, "keyFilms", data.keyFilms, { max: 6 })) changed = true;
  return changed;
}

/* ---------- Main Orchestrator ---------- */

export async function runBackfillMissing({
  root = ROOT,
  dataDir = DATA_DIR,
  limit = argNum("--limit", "BACKFILL_LIMIT", 10),
  groundedLimit = argNum("--grounded-limit", "BACKFILL_GROUNDED_LIMIT", 3),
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
    t1Books: 0, t1Profiles: 0, t1Films: 0, t1News: 0,
    t2Films: 0, t2Books: 0, t2Profiles: 0,
  };

  const booksPath = path.join(dataDir, "books.json");
  const profilesPath = path.join(dataDir, "dop-profiles.json");
  const filmMetaPath = path.join(dataDir, "film-metadata.json");
  const latestPath = path.join(dataDir, "feed", "latest.json");
  const wordsPath = dopWordsArchivePath(dataDir);

  const booksDoc = readJson(booksPath, null);
  const profilesDoc = readJson(profilesPath, null);
  const filmMetaDoc = readJson(filmMetaPath, null);
  const latestDoc = readJson(latestPath, null);
  const wordsDoc = readJson(wordsPath, null);

  // Search grounding has a small daily allowance: the requests of a day are counted in the cache, over all runs
  const dayKey = "t2:day:" + new Date(now).toISOString().slice(0, 10);
  const spent = () => Number(cache.entries?.[dayKey]?.value?.n || 0);
  const spend = () => cacheSet(cache, dayKey, { n: spent() + 1 }, "", now);
  let stop = false; // out of quota: nothing more is asked, everything done so far is saved

  const STRICT_RULE = "If you are not 100% certain of a field, return null (or empty array). Never guess or invent URLs, ISBNs, IDs, or specs.";

  // ===== TIER 1: Books (description, craftTags, topics) =====
  if (booksDoc && Array.isArray(booksDoc.books) && limit > 0 && !stop) {
    const pending = [];
    const byKey = new Map();
    for (const b of booksDoc.books) {
      if (!b?.title) continue;
      if (!isEmptyValue(b.description) && !isEmptyValue(b.craftTags)) continue;
      const key = `t1:book:${b.id || b.isbn13 || b.title.toLowerCase()}`;
      const h = contentHash({ title: b.title, authors: b.authors, publisher: b.publisher });
      if (cacheHas(cache, key, h, { ttlDays: 60, now })) continue;
      if (pending.length < limit && !byKey.has(key)) {
        pending.push({ key, hash: h, input: { key, title: b.title, subtitle: b.subtitle || "", authors: b.authors || [], publisher: b.publisher || "" } });
        byKey.set(key, b);
      }
    }
    for (let i = 0; i < pending.length; i += batchSize) {
      const chunk = pending.slice(i, i + batchSize);
      const res = await geminiFn({
        tier: "lite",
        prompt: `Backfill missing cinematography book metadata (${chunk.length}):\n${chunk.map((c) => JSON.stringify(c.input)).join("\n")}`,
        systemInstruction: `You enrich cinematography book records. Write a concise 1-2 sentence cinematography-focused description (max 240 chars) and pick 1-3 craftTags. ${STRICT_RULE}`,
        responseSchema: TIER1_BOOKS_SCHEMA,
        temperature: 0.15,
        maxOutputTokens: 4096,
      });
      if (outOfQuota(res)) stop = true;
      if (!res.ok) break;
      for (const c of chunk) {
        const row = (res.data?.items || []).find((x) => x && x.key === c.key);
        cacheSet(cache, c.key, { ok: Boolean(row) }, c.hash, now);
        if (!row) continue;
        const target = byKey.get(c.key);
        let hit = false;
        if (fillScalar(target, "description", row.description)) hit = true;
        if (fillArray(target, "craftTags", row.craftTags, { max: 3, filterFn: (t) => CRAFT_TAG_SET.has(t) })) hit = true;
        if (fillArray(target, "topics", row.topics, { max: 4 })) hit = true;
        if (hit) { stats.t1Books++; changedFiles.add(booksPath); }
      }
    }
  }

  // ===== TIER 1: DoP Profiles (bio, visualStyle, craftTags) =====
  if (profilesDoc && profilesDoc.profiles && limit > 0 && !stop) {
    const pending = [];
    const byKey = new Map();
    for (const [id, p] of Object.entries(profilesDoc.profiles)) {
      if (!p?.n || (!isEmptyValue(p.bio) && !isEmptyValue(p.craftTags))) continue;
      const films = (Array.isArray(p.f) ? p.f : []).slice(0, 8).map((x) => `${x[0]} (${x[1] || ""})`);
      if (!films.length) continue;
      const key = `t1:dop:${id}`;
      const h = contentHash({ n: p.n, films });
      if (cacheHas(cache, key, h, { ttlDays: 60, now })) continue;
      if (pending.length < limit && !byKey.has(key)) {
        pending.push({ key, hash: h, input: { key, name: p.n, films } });
        byKey.set(key, p);
      }
    }
    for (let i = 0; i < pending.length; i += batchSize) {
      const chunk = pending.slice(i, i + batchSize);
      const res = await geminiFn({
        tier: "lite",
        prompt: `Backfill missing cinematographer bios & craft tags (${chunk.length}):\n${chunk.map((c) => JSON.stringify(c.input)).join("\n")}`,
        systemInstruction: `You write factual 1-2 sentence cinematographer bios (max 240 chars), brief visual style notes (max 180 chars), and 1-3 craftTags. ${STRICT_RULE}`,
        responseSchema: TIER1_PROFILES_SCHEMA,
        temperature: 0.15,
        maxOutputTokens: 4096,
      });
      if (outOfQuota(res)) stop = true;
      if (!res.ok) break;
      for (const c of chunk) {
        const row = (res.data?.items || []).find((x) => x && x.key === c.key);
        cacheSet(cache, c.key, { ok: Boolean(row) }, c.hash, now);
        if (!row) continue;
        const target = byKey.get(c.key);
        let hit = false;
        if (fillScalar(target, "bio", row.bio)) hit = true;
        if (fillScalar(target, "visualStyle", row.visualStyle)) hit = true;
        if (fillArray(target, "craftTags", row.craftTags, { max: 3, filterFn: (t) => CRAFT_TAG_SET.has(t) })) hit = true;
        if (hit) { stats.t1Profiles++; changedFiles.add(profilesPath); }
      }
    }
  }

  // ===== TIER 1: Films (synopsis, genres, craftTags in film-metadata.json) =====
  if (filmMetaDoc && Array.isArray(filmMetaDoc.films) && limit > 0 && !stop) {
    const pending = [];
    const byKey = new Map();
    for (const f of filmMetaDoc.films) {
      if (!f?.t || (!isEmptyValue(f.synopsis) && !isEmptyValue(f.g))) continue;
      const key = `t1:film:${f.im || `${f.t.toLowerCase()}|${f.y || ""}`}`;
      const h = contentHash({ t: f.t, y: f.y, dir: f.dir, dop: f.dop });
      if (cacheHas(cache, key, h, { ttlDays: 60, now })) continue;
      if (pending.length < limit && !byKey.has(key)) {
        pending.push({ key, hash: h, input: { key, title: f.t, year: f.y || null, dir: f.dir || [], dop: f.dop || [] } });
        byKey.set(key, f);
      }
    }
    for (let i = 0; i < pending.length; i += batchSize) {
      const chunk = pending.slice(i, i + batchSize);
      const res = await geminiFn({
        tier: "lite",
        prompt: `Backfill missing brief film synopses & genres (${chunk.length}):\n${chunk.map((c) => JSON.stringify(c.input)).join("\n")}`,
        systemInstruction: `Write a brief 1-sentence factual synopsis (max 200 chars), up to 3 genres, and 1-3 cinematography craftTags ONLY for films you are 100% certain about. ${STRICT_RULE}`,
        responseSchema: TIER1_FILMS_SCHEMA,
        temperature: 0.1,
        maxOutputTokens: 4096,
      });
      if (outOfQuota(res)) stop = true;
      if (!res.ok) break;
      for (const c of chunk) {
        const row = (res.data?.items || []).find((x) => x && x.key === c.key);
        cacheSet(cache, c.key, { ok: Boolean(row) }, c.hash, now);
        if (!row) continue;
        const target = byKey.get(c.key);
        let hit = false;
        if (fillScalar(target, "synopsis", row.synopsis)) hit = true;
        if (fillArray(target, "g", row.genres, { max: 3 })) hit = true;
        if (fillArray(target, "craftTags", row.craftTags, { max: 3, filterFn: (t) => CRAFT_TAG_SET.has(t) })) hit = true;
        if (hit) { stats.t1Films++; changedFiles.add(filmMetaPath); }
      }
    }
  }

  // ===== TIER 1: News & Interviews (aiSummary, aiTopics, aiFilms, dops) =====
  if ((Array.isArray(latestDoc) || wordsDoc?.people) && limit > 0 && !stop) {
    const pending = [];
    const byKey = new Map();
    if (Array.isArray(latestDoc)) {
      for (const x of latestDoc) {
        if (!x?.t || !isEmptyValue(x.aiSummary)) continue;
        const key = `t1:feed:${x.id || x.u}`;
        const h = contentHash(x.te || x.t);
        if (cacheHas(cache, key, h, { ttlDays: 60, now })) continue;
        if (pending.length < limit && !byKey.has(key)) {
          pending.push({ key, hash: h, file: latestPath, input: { key, title: x.te || x.t, source: x.s || x.d || "" } });
          byKey.set(key, x);
        }
      }
    }
    if (wordsDoc?.people) {
      for (const [pid, person] of Object.entries(wordsDoc.people)) {
        for (const w of person?.w || []) {
          if (pending.length >= limit) break;
          if (!w?.t || !isEmptyValue(w.aiSummary)) continue;
          const key = `t1:word:${pid}:${w.u}`;
          const h = contentHash(w.t);
          if (cacheHas(cache, key, h, { ttlDays: 60, now })) continue;
          if (!byKey.has(key)) {
            pending.push({ key, hash: h, file: wordsPath, input: { key, title: w.t, source: w.s || "" } });
            byKey.set(key, w);
          }
        }
      }
    }
    for (let i = 0; i < pending.length; i += batchSize) {
      const chunk = pending.slice(i, i + batchSize);
      const res = await geminiFn({
        tier: "lite",
        prompt: `Summarize and tag cinematography news/interviews (${chunk.length}):\n${chunk.map((c) => JSON.stringify(c.input)).join("\n")}`,
        systemInstruction: `Write a crisp 1-2 sentence craft-focused summary (max 220 chars) and extract up to 3 topics, films, and cinematographers explicitly named in each headline. ${STRICT_RULE}`,
        responseSchema: TIER1_NEWS_SCHEMA,
        temperature: 0.1,
        maxOutputTokens: 4096,
      });
      if (outOfQuota(res)) stop = true;
      if (!res.ok) break;
      for (const c of chunk) {
        const row = (res.data?.items || []).find((x) => x && x.key === c.key);
        cacheSet(cache, c.key, { ok: Boolean(row) }, c.hash, now);
        if (!row) continue;
        const target = byKey.get(c.key);
        let hit = false;
        if (fillScalar(target, "aiSummary", row.aiSummary)) hit = true;
        if (fillArray(target, "aiTopics", row.aiTopics, { max: 3 })) hit = true;
        if (fillArray(target, "aiFilms", row.aiFilms, { max: 3 })) hit = true;
        if (Array.isArray(target.n) && Array.isArray(row.dops)) {
          for (const d of row.dops) {
            const dn = String(d || "").trim();
            if (dn && !target.n.includes(dn)) { target.n.push(dn); hit = true; }
          }
        }
        if (hit) { stats.t1News++; changedFiles.add(c.file); }
      }
    }
  }

  // ===== TIER 2 (Grounded): Films factual & technical specs =====
  if (filmMetaDoc && Array.isArray(filmMetaDoc.films) && !stop && spent() < groundedLimit) {
    for (const f of filmMetaDoc.films) {
      if (spent() >= groundedLimit) break;
      if (!f?.t) continue;
      const missingCore = isEmptyValue(f.dir) || isEmptyValue(f.dop) || isEmptyValue(f.camera) || isEmptyValue(f.lens) || (isEmptyValue(f.aspectRatio) && isEmptyValue(f.ar)) || isEmptyValue(f.im);
      if (!missingCore) continue;
      const key = `t2:film:${f.im || `${f.t.toLowerCase()}|${f.y || ""}`}`;
      const h = contentHash({ t: f.t, y: f.y });
      if (cacheHas(cache, key, h, { ttlDays: 30, now })) continue;
      spend();
      const res = await geminiFn({
        tier: "lite",
        prompt: `Find verified factual and technical cinematography metadata for the film "${f.t}"${f.y ? ` (${f.y})` : ""}${f.im ? ` [IMDb: ${f.im}]` : ""}. Return JSON with fields: dir, dop, y, country, language, runtime, camera, lens, negative, aspectRatio, color, soundMix, companies, im.`,
        systemInstruction: `Use Google Search to verify every factual and technical specification. ${STRICT_RULE} Only return im (tt...) if directly verified in search results. Never invent specs.`,
        responseSchema: TIER2_FILM_SCHEMA,
        searchGrounding: true,
        temperature: 0.05,
        maxOutputTokens: 2048,
      });
      if (!res.ok) {
        if (outOfQuota(res)) { stop = true; break; }
        continue;
      }
      const grounded = Array.isArray(res.groundingSources) && res.groundingSources.length > 0;
      const entryMeta = { grounded, sources: (res.groundingSources || []).length };
      cacheSet(cache, key, entryMeta, h, now);
      if (grounded && applyGroundedFilmFields(f, res.data, res.groundingSources)) {
        if (f.im) cacheSet(cache, `t2:film:${f.im}`, entryMeta, h, now);
        stats.t2Films++;
        changedFiles.add(filmMetaPath);
      }
    }
  }

  // ===== TIER 2 (Grounded): Books factual metadata (publisher, publishYear, pageCount, isbn13) =====
  if (booksDoc && Array.isArray(booksDoc.books) && !stop && spent() < groundedLimit) {
    for (const b of booksDoc.books) {
      if (spent() >= groundedLimit) break;
      if (!b?.title) continue;
      const missingFact = isEmptyValue(b.publisher) || isEmptyValue(b.publishYear) || isEmptyValue(b.pageCount) || isEmptyValue(b.isbn13);
      if (!missingFact) continue;
      const key = `t2:book:${b.id || b.title.toLowerCase()}`;
      const h = contentHash({ title: b.title, authors: b.authors });
      if (cacheHas(cache, key, h, { ttlDays: 30, now })) continue;
      spend();
      const res = await geminiFn({
        tier: "lite",
        prompt: `Find verified bibliographic metadata for the book "${b.title}" by ${(b.authors || []).join(", ") || "unknown author"}. Return JSON with fields: publisher, publishYear, pageCount, isbn13.`,
        systemInstruction: `Use Google Search to verify publisher, publication year, page count, and 13-digit ISBN. ${STRICT_RULE}`,
        responseSchema: TIER2_BOOK_SCHEMA,
        searchGrounding: true,
        temperature: 0.05,
        maxOutputTokens: 1024,
      });
      if (!res.ok) {
        if (outOfQuota(res)) { stop = true; break; }
        continue;
      }
      const grounded = Array.isArray(res.groundingSources) && res.groundingSources.length > 0;
      cacheSet(cache, key, { grounded, sources: (res.groundingSources || []).length }, h, now);
      if (grounded && applyGroundedBookFields(b, res.data, res.groundingSources)) {
        stats.t2Books++;
        changedFiles.add(booksPath);
      }
    }
  }

  // ===== TIER 2 (Grounded): DoP Profiles factual metadata (birthYear, nationality, society, notableAwards, keyFilms) =====
  if (profilesDoc && profilesDoc.profiles && !stop && spent() < groundedLimit) {
    for (const [id, p] of Object.entries(profilesDoc.profiles)) {
      if (spent() >= groundedLimit) break;
      if (!p?.n) continue;
      const missingFact = isEmptyValue(p.birthYear) || isEmptyValue(p.nationality) || isEmptyValue(p.society);
      if (!missingFact) continue;
      const key = `t2:dop:${id}`;
      const h = contentHash({ id, n: p.n });
      if (cacheHas(cache, key, h, { ttlDays: 30, now })) continue;
      spend();
      const res = await geminiFn({
        tier: "lite",
        prompt: `Find verified factual biographical details for cinematographer "${p.n}". Return JSON with fields: birthYear, nationality, society (e.g. ASC, BSC, AFC, AIC, CSC), notableAwards, keyFilms.`,
        systemInstruction: `Use Google Search to verify cinematographer biography and society membership. ${STRICT_RULE}`,
        responseSchema: TIER2_PROFILE_SCHEMA,
        searchGrounding: true,
        temperature: 0.05,
        maxOutputTokens: 1024,
      });
      if (!res.ok) {
        if (outOfQuota(res)) { stop = true; break; }
        continue;
      }
      const grounded = Array.isArray(res.groundingSources) && res.groundingSources.length > 0;
      cacheSet(cache, key, { grounded, sources: (res.groundingSources || []).length }, h, now);
      if (grounded && applyGroundedProfileFields(p, res.data, res.groundingSources)) {
        stats.t2Profiles++;
        changedFiles.add(profilesPath);
      }
    }
  }

  if (!dryRun) {
    try { saveAiCache(cachePath, cache, { maxEntries: 10000, ttlDays: 180, now }); } catch {}
    if (changedFiles.has(booksPath) && booksDoc) fs.writeFileSync(booksPath, JSON.stringify(booksDoc), "utf8");
    if (changedFiles.has(profilesPath) && profilesDoc) fs.writeFileSync(profilesPath, JSON.stringify(profilesDoc), "utf8");
    if (changedFiles.has(filmMetaPath) && filmMetaDoc) fs.writeFileSync(filmMetaPath, JSON.stringify(filmMetaDoc), "utf8");
    if (changedFiles.has(latestPath) && Array.isArray(latestDoc)) fs.writeFileSync(latestPath, JSON.stringify(latestDoc), "utf8");
    if (changedFiles.has(wordsPath) && wordsDoc) fs.writeFileSync(wordsPath, JSON.stringify(wordsDoc), "utf8");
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
