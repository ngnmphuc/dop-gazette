#!/usr/bin/env node
// Two-tier metadata backfill with the Gemini API. It asks only for fields the site shows, filters or searches by
// (28 Dec 2026: no biographies, synopses, craft tags, page counts or news summaries; nothing read them).
// - Tier 1 (batched, default --limit 10/target, "lite" model):
//     Books (description, topics), Films (genres "g"), News (cinematographers named in the headline, into "n").
// - Tier 2 (Google Search Grounding, at most --grounded-limit 3 requests a day in all, films first):
//     Films (dir, dop, y, camera, lens, negative, aspectRatio, companies, im), Books (publisher, publishYear, isbn13).
// A record that lacks none of these is passed over before any request.
// Verification Gate: Tier 2 fields are ONLY saved when groundingSources is non-empty.
// URL Safety: Never invent URLs or image links; any URL must appear verbatim in groundingSources AND return HTTP 200.
// Non-destructive: Only fills null, "", or []. Never touches tor/sub/leak/vod/disc/img/coverUrl.
// Graceful exit (code 0, no edits) if GEMINI_API_KEY is unset or nothing needs backfilling.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey, outOfQuota } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheGet, cacheHas, cacheSet } from "./lib/ai-cache.mjs";
import { TOPICS, PUBLISHED, isbn13 } from "./lib/book-utils.mjs";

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
/** The year counts only for a book that is out: a coming one gets its date from the publishers */
export const bookFactsMissing = (b) => ["publisher", "isbn13"].some((k) => isEmptyValue(b[k])) || (isEmptyValue(b.publishYear) && isEmptyValue(b.publishDate) && (!b.shelf || PUBLISHED.has(b.shelf)));

const flatName = (s) => " " + String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
/** Full names that stand in the headline itself; anything else is a guess */
export function dopsInHeadline(names, headline) {
  const h = flatName(headline);
  return [...new Set((Array.isArray(names) ? names : []).map((d) => String(d || "").replace(/\s+/g, " ").trim()).filter((d) => d.includes(" ") && h.includes(flatName(d))))];
}

/* ---------- Tier 2 Schemas (Factual & Technical — Grounded Only) ---------- */

const TIER2_FILM_SCHEMA = {
  type: "OBJECT",
  properties: {
    dir: { type: "ARRAY", items: { type: "STRING" } },
    dop: { type: "ARRAY", items: { type: "STRING" } },
    y: { type: "INTEGER", nullable: true },
    camera: { type: "ARRAY", items: { type: "STRING" } },
    lens: { type: "ARRAY", items: { type: "STRING" } },
    negative: { type: "ARRAY", items: { type: "STRING" } },
    aspectRatio: { type: "ARRAY", items: { type: "STRING" } },
    companies: { type: "ARRAY", items: { type: "STRING" } },
    im: { type: "STRING", nullable: true },
  },
};

const TIER2_BOOK_SCHEMA = {
  type: "OBJECT",
  properties: {
    publisher: { type: "STRING", nullable: true },
    publishYear: { type: "INTEGER", nullable: true },
    isbn13: { type: "STRING", nullable: true },
  },
};

/* ---------- Tier 2 Safe Appliers (Require non-empty groundingSources) ---------- */

export function applyGroundedFilmFields(film, data, groundingSources) {
  if (!film || !data || !Array.isArray(groundingSources) || !groundingSources.length) return false;
  let changed = false;
  if (fillArray(film, "dir", data.dir, { max: 4 })) changed = true;
  if (fillArray(film, "dop", data.dop, { max: 4 })) changed = true;
  if (Number.isInteger(data.y) && data.y >= 1900 && data.y <= 2035 && fillScalar(film, "y", data.y)) changed = true;
  if (fillArray(film, "camera", data.camera, { max: 6 })) changed = true;
  if (fillArray(film, "lens", data.lens, { max: 6 })) changed = true;
  if (fillArray(film, "negative", data.negative, { max: 4 })) changed = true;
  if (fillArray(film, "aspectRatio", data.aspectRatio, { max: 3, filterFn: (s) => /\d/.test(s) && s.includes(":") && s.length <= 40 })) changed = true;
  if (fillArray(film, "companies", data.companies, { max: 5 })) changed = true;
  const imdb = String(data.im || "").trim();
  if (/^tt\d{6,10}$/.test(imdb) && fillScalar(film, "im", imdb)) changed = true;
  return changed;
}

/** taken: ISBNs other books of the catalogue have. What is written always passes scripts/validate-books.mjs. */
export function applyGroundedBookFields(book, data, groundingSources, { taken = new Set(), year = new Date().getFullYear() } = {}) {
  if (!book || !data || !Array.isArray(groundingSources) || !groundingSources.length) return false;
  let changed = false;
  if (fillScalar(book, "publisher", data.publisher)) changed = true;
  const y = data.publishYear;
  if (Number.isInteger(y) && y >= 1900 && y <= year && isEmptyValue(book.publishDate) && (!book.shelf || PUBLISHED.has(book.shelf)) && fillScalar(book, "publishYear", y)) {
    book.publishDate = String(y); book.sortDate = `${y}-00-00`; // the catalogue derives the year from the date
    changed = true;
  }
  const isbn = isbn13(data.isbn13);
  if (isbn && !taken.has(isbn) && fillScalar(book, "isbn13", isbn)) {
    if (Array.isArray(book.isbns) && !book.isbns.includes(isbn)) book.isbns.unshift(isbn);
    changed = true;
  }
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
    t1Books: 0, t1Films: 0, t1News: 0, t2Films: 0, t2Books: 0,
  };

  const booksPath = path.join(dataDir, "books.json");
  const filmMetaPath = path.join(dataDir, "film-metadata.json");
  const latestPath = path.join(dataDir, "feed", "latest.json");

  const booksDoc = readJson(booksPath, null);
  const filmMetaDoc = readJson(filmMetaPath, null);
  const latestDoc = readJson(latestPath, null);

  // Search grounding has a small daily allowance: the requests of a day are counted in the cache, over all runs
  const dayKey = "t2:day:" + new Date(now).toISOString().slice(0, 10);
  const spent = () => Number(cache.entries?.[dayKey]?.value?.n || 0);
  const spend = () => cacheSet(cache, dayKey, { n: spent() + 1 }, "", now);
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

  // ===== TIER 1: Books (description, topics) =====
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

  // ===== TIER 1: Films (genres). scripts/build-film-metadata.mjs carries them over when it rebuilds the file =====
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

  // ===== TIER 1: News (cinematographers named in the headline) =====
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
        prompt: `Find verified factual and technical cinematography metadata for the film "${f.t}"${f.y ? ` (${f.y})` : ""}${f.im ? ` [IMDb: ${f.im}]` : ""}. Return JSON with fields: dir, dop, y, camera, lens, negative, aspectRatio, companies, im.`,
        systemInstruction: `Use Google Search to verify every factual and technical specification. ${STRICT_RULE} Only return im (tt...) if directly verified in search results. Never invent specs.`,
        responseSchema: TIER2_FILM_SCHEMA,
        searchGrounding: true,
        temperature: 0.05,
        maxOutputTokens: 2048,
      });
      if (!res.ok) {
        console.warn(`[backfill-missing] Search request failed: ${res.reason}${res.error ? " · " + String(res.error).slice(0, 200) : ""}`);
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

  // ===== TIER 2 (Grounded): Books factual metadata (publisher, publishYear, isbn13) =====
  if (booksDoc && Array.isArray(booksDoc.books) && !stop && spent() < groundedLimit) {
    for (const b of booksDoc.books) {
      if (spent() >= groundedLimit) break;
      if (!b?.title) continue;
      if (!bookFactsMissing(b)) continue;
      const key = `t2:book:${b.id || b.title.toLowerCase()}`;
      const h = contentHash({ title: b.title, authors: b.authors });
      if (cacheHas(cache, key, h, { ttlDays: 30, now })) continue;
      spend();
      const res = await geminiFn({
        tier: "lite",
        prompt: `Find verified bibliographic metadata for the book "${b.title}" by ${(b.authors || []).join(", ") || "unknown author"}. Return JSON with fields: publisher, publishYear, isbn13.`,
        systemInstruction: `Use Google Search to verify publisher, publication year, and 13-digit ISBN. ${STRICT_RULE}`,
        responseSchema: TIER2_BOOK_SCHEMA,
        searchGrounding: true,
        temperature: 0.05,
        maxOutputTokens: 1024,
      });
      if (!res.ok) {
        console.warn(`[backfill-missing] Search request failed: ${res.reason}${res.error ? " · " + String(res.error).slice(0, 200) : ""}`);
        if (outOfQuota(res)) { stop = true; break; }
        continue;
      }
      const grounded = Array.isArray(res.groundingSources) && res.groundingSources.length > 0;
      cacheSet(cache, key, { grounded, sources: (res.groundingSources || []).length }, h, now);
      if (grounded && applyGroundedBookFields(b, res.data, res.groundingSources, { taken: new Set(booksDoc.books.flatMap((x) => (x === b ? [] : [x.isbn13, ...(x.isbns || [])]))), year: new Date(now).getFullYear() })) {
        stats.t2Books++;
        changedFiles.add(booksPath);
      }
    }
  }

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
