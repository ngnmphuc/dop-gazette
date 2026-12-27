#!/usr/bin/env node
// Smart News & Interviews Curation, 4-Lane Classification, and 48h Semantic Story Clustering via Gemini API.
// - 4-Lane Classification: classifies articles in batches into exact lanes:
//     "main_craft" | "gear_minor" | "film_press" | "rejected"
//   filtering out festival distribution deals and box-office fluff with contextual understanding.
// - 48h Semantic Story Clustering: groups overlapping coverage of the same story within 48h
//   (even with completely different headlines) and picks the strongest craft source as the lead.
// - Automatic Fallback: if GEMINI_API_KEY is unset, rate-limited, or errors, falls back cleanly
//   to existing regex rules (scripts/lib/classify.mjs) and deterministic clustering (scripts/lib/cluster.mjs)
//   without corrupting or emptying existing JSON files.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheGet, cacheSet, dopWordsArchivePath } from "./lib/ai-cache.mjs";
import { screenStored, filmGate } from "./lib/classify.mjs";
import { clusterStories } from "./lib/cluster.mjs";
import { majorFeed, judgePress, verdictOf, clusterPress, groupByKey, nearKeys, mergeGroups, cleanKeywords } from "./lib/press-ai.mjs";
import { filmNewsTabOf, tvNewsTabOf } from "../js/filmpillars.js";

const ROOT = process.env.CURATE_ROOT ? path.resolve(process.env.CURATE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

export const VALID_LANES = ["main_craft", "gear_minor", "film_press", "rejected"];
const VALID_LANE_SET = new Set(VALID_LANES);

export const CURATION_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          key: { type: "STRING", description: "Exact item key passed in the input batch." },
          lane: {
            type: "STRING",
            enum: VALID_LANES,
            description: "Exact lane: main_craft (core cinematography craft, DoP interviews, lighting/lens/camera breakdowns), gear_minor (minor firmware/accessory/product blurbs), film_press (serious cinema/festival/director news relevant to visual craft), rejected (generic festival distribution deals, box-office fluff, casting gossip, PR promos, off-topic).",
          },
          craft: { type: "BOOLEAN", description: "True if genuine cinematography craft, lighting/lens/camera/color breakdown, or DoP interview; false for generic distribution deals, box-office fluff, casting gossip, or PR promos." },
          summary: { type: "STRING", description: "Concise 1-2 sentence cinematography-focused summary (under 240 chars). Empty string if rejected." },
          dops: { type: "ARRAY", items: { type: "STRING" }, description: "Cinematographers named or featured." },
          films: { type: "ARRAY", items: { type: "STRING" }, description: "Films or TV series discussed." },
          searchKeywords: { type: "ARRAY", items: { type: "STRING" }, description: "3 to 5 short lowercase craft search words (lighting, lens, format, technique) that are not in the title." },
          topics: { type: "ARRAY", items: { type: "STRING" }, description: "Up to 3 craft topics (e.g. Lighting, Lens, Exposure, Negative, Color, Format, Camera, Movement, Night, DI)." },
        },
        required: ["key", "lane", "craft", "summary", "dops", "films", "topics", "searchKeywords"],
      },
    },
  },
  required: ["items"],
};

export const CLUSTER_48H_SCHEMA = {
  type: "OBJECT",
  properties: {
    clusters: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          topic: { type: "STRING", description: "Short 3-8 word label for the shared underlying event or announcement." },
          leadId: { type: "STRING", description: "ID of the strongest cinematography craft / primary reporting source in this cluster." },
          memberIds: {
            type: "ARRAY",
            items: { type: "STRING" },
            description: "All story IDs (including leadId) covering the exact same event/story within 48 hours.",
          },
        },
        required: ["topic", "leadId", "memberIds"],
      },
    },
  },
  required: ["clusters"],
};

export function regexFallbackLane(item) {
  const story = {
    t: item.title || item.t || "",
    te: item.te || "",
    x: item.snippet || item.x || "",
    s: item.source || item.s || "",
    d: item.d || "",
    u: item.u || "",
    k: item.k || "News",
    n: Array.isArray(item.n) ? item.n : [],
  };
  const screenRes = screenStored(story);
  if (screenRes.ok) {
    return {
      lane: item.lane && VALID_LANE_SET.has(item.lane) ? item.lane : "main_craft",
      craft: true,
      newsTab: filmNewsTabOf(story, "craft"),
      tvTab: tvNewsTabOf(story, "craft"),
      summary: "",
      dops: [],
      films: [],
      topics: [],
      fallback: true,
    };
  }
  const fg = filmGate(story);
  if (fg.ok) {
    return {
      lane: "film_press",
      craft: false,
      newsTab: filmNewsTabOf(story, fg.code),
      tvTab: tvNewsTabOf(story, fg.code),
      summary: "",
      dops: [],
      films: [],
      topics: [],
      fallback: true,
    };
  }
  return {
    lane: "rejected",
    craft: false,
    newsTab: "",
    tvTab: "",
    summary: "",
    dops: [],
    films: [],
    topics: [],
    fallback: true,
  };
}

export async function curateBatch(batch, { geminiFn = callGeminiJSON, allowFallback = false } = {}) {
  if (!batch.length) return { ok: true, usedFallback: false, results: new Map() };
  const lines = batch.map((it) => JSON.stringify({
    key: it.key,
    title: it.title,
    source: it.source,
    snippet: String(it.snippet || "").slice(0, 260),
  }));
  const systemInstruction = [
    "You are the chief cinematography editor for The DoP Gazette.",
    "Classify each article in the batch into one of 4 exact lanes:",
    "- `main_craft`: genuine cinematography craft, DoP interviews, lighting/lens/camera/film-stock/DI breakdowns, camera-prize news.",
    "- `gear_minor`: minor camera/lens firmware updates, routine accessory drops, or commercial gear blurbs.",
    "- `film_press`: substantive film/TV/festival/director news with visual craft relevance (not generic PR).",
    "- `rejected`: generic festival distribution acquisitions/sales deals, box-office gross fluff, casting rumors, release-date promos, celebrity gossip, or off-topic noise.",
    "- Set `craft: true` for genuine cinematography craft (`main_craft` or substantive craft interviews); `craft: false` for `rejected` and non-craft noise.",
    "- For non-rejected items, write a sharp 1-2 sentence cinematography-focused `summary` (max 240 chars) and tag relevant `dops`, `films`, and up to 3 craft `topics`.",
    "- Return one object per input `key` using the exact `key` string.",
  ].join("\n");

  const res = await geminiFn({

    tier: "lite",
    prompt: `Items to classify and curate (${batch.length}):\n${lines.join("\n")}`,
    systemInstruction,
    responseSchema: CURATION_SCHEMA,
    temperature: 0.1,
    maxOutputTokens: 16384, // a reasoning model spends part of this before the answer: 4096 cut the JSON short
  });

  if (!res.ok) {
    if (allowFallback) {
      const results = new Map();
      for (const it of batch) results.set(it.key, regexFallbackLane(it));
      return { ok: true, usedFallback: true, reason: res.reason, error: res.error, results };
    }
    return { ok: false, usedFallback: false, reason: res.reason, error: res.error, results: new Map() };
  }

  const results = new Map();
  for (const row of Array.isArray(res.data?.items) ? res.data.items : []) {
    if (!row || typeof row.key !== "string") continue;
    const rawLane = String(row.lane || "").trim();
    const craft = Boolean(row.craft);
    const lane = VALID_LANE_SET.has(rawLane) ? rawLane : (craft ? "main_craft" : "rejected");
    results.set(row.key, {
      lane,
      craft: lane === "rejected" ? false : craft,
      summary: lane === "rejected" ? "" : String(row.summary || "").replace(/\s+/g, " ").trim().slice(0, 260),
      dops: [...new Set((Array.isArray(row.dops) ? row.dops : []).map((s) => String(s || "").trim()).filter(Boolean))].slice(0, 4),
      films: [...new Set((Array.isArray(row.films) ? row.films : []).map((s) => String(s || "").trim()).filter(Boolean))].slice(0, 4),
      topics: [...new Set((Array.isArray(row.topics) ? row.topics : []).map((s) => String(s || "").trim()).filter(Boolean))].slice(0, 3),
      ...(lane !== "rejected" && cleanKeywords(row.searchKeywords).length ? { kw: cleanKeywords(row.searchKeywords) } : {}),
    });
  }
  return { ok: true, usedFallback: false, results };
}

export async function classifyLaneBatch(batch, opts = {}) {
  return curateBatch(batch, { allowFallback: true, ...opts });
}

function storyTimestampMs(x) {
  const p = Date.parse(x?.p || "");
  const a = Date.parse(x?.at || "");
  if (Number.isFinite(p) && Number.isFinite(a)) return Math.min(p, a);
  if (Number.isFinite(p)) return p;
  if (Number.isFinite(a)) return a;
  return 0;
}

/**
 * Semantic 48h Story Clustering via Gemini Structured Outputs.
 * Groups duplicate/overlapping coverage of the same story within 48h (even with different headlines)
 * and picks the strongest craft source as the lead (`cr: true`).
 * Automatically falls back to deterministic `clusterStories()` when GEMINI_API_KEY is unset or errors.
 */
export async function semanticCluster48h(stories, {
  now = Date.now(),
  windowHours = 48,
  geminiFn = callGeminiJSON,
  fallbackClusterFn = clusterStories,
  maxItems = 80,
} = {}) {
  if (!Array.isArray(stories) || stories.length < 2) {
    return { ok: true, usedFallback: false, clusters: 0 };
  }
  const windowMs = windowHours * 3600 * 1000;
  const recent = stories
    .filter((x) => x && typeof x.id === "string" && !x.hid && x.aiLane !== "rejected" && x.lane !== "rejected")
    .filter((x) => {
      const ts = storyTimestampMs(x);
      return !ts || Math.abs(now - ts) <= windowMs;
    })
    .slice(0, maxItems);

  if (recent.length < 2) return { ok: true, usedFallback: false, clusters: 0 };

  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    const n = fallbackClusterFn(recent, now, windowHours);
    return { ok: true, usedFallback: true, reason: "missing_key", clusters: n };
  }

  const byId = new Map(recent.map((x) => [x.id, x]));
  const lines = recent.map((x) => JSON.stringify({
    id: x.id,
    title: x.te || x.t || "",
    source: x.s || x.d || "",
    snippet: String(x.xe || x.x || "").slice(0, 180),
  }));

  const systemInstruction = [
    "You are a cinematography news desk editor deduplicating stories published within 48 hours.",
    "Group stories ONLY when they cover the EXACT SAME underlying news event, announcement, award list, or interview drop — even if the headlines are worded completely differently.",
    "Do NOT group two different reviews, two different interviews about the same film, or unrelated stories mentioning the same DoP.",
    "For each cluster of 2 or more stories, pick `leadId` as the strongest cinematography craft or primary reporting source (e.g., ASC, BSC, American Cinematographer, IndieWire craft piece, Variety/THR primary scoop over aggregators).",
    "Return an empty `clusters` array if no stories cover the same event.",
  ].join("\n");

  const res = await geminiFn({

    tier: "lite",
    prompt: `Recent stories within ${windowHours}h (${recent.length}):\n${lines.join("\n")}`,
    systemInstruction,
    responseSchema: CLUSTER_48H_SCHEMA,
    temperature: 0.1,
    maxOutputTokens: 16384, // a reasoning model spends part of this before the answer: 4096 cut the JSON short
  });

  if (!res.ok) {
    const n = fallbackClusterFn(recent, now, windowHours);
    return { ok: true, usedFallback: true, reason: res.reason, error: res.error, clusters: n };
  }

  const assigned = new Set();
  let clusterCount = 0;
  for (const c of Array.isArray(res.data?.clusters) ? res.data.clusters : []) {
    const rawMembers = [...new Set((Array.isArray(c?.memberIds) ? c.memberIds : []).map(String))];
    const members = rawMembers.filter((id) => byId.has(id) && !assigned.has(id));
    if (members.length < 2) continue;
    const leadId = byId.has(String(c?.leadId || "")) && members.includes(String(c.leadId))
      ? String(c.leadId)
      : members[0];
    const clId = `ai-cl-${contentHash([...members].sort().join("|")).slice(0, 10)}`;
    for (const id of members) {
      assigned.add(id);
      const item = byId.get(id);
      item.cl = clId;
      item.clv = 2;
      if (id === leadId) item.cr = true;
      else delete item.cr;
    }
    clusterCount++;
  }
  return { ok: true, usedFallback: false, clusters: clusterCount };
}

function applyCuration(target, cur) {
  if (!cur) return false;
  let changed = false;
  if (cur.lane && VALID_LANE_SET.has(cur.lane) && target.aiLane !== cur.lane) {
    target.aiLane = cur.lane;
    if (!cur.fallback) {
      target.lane = cur.lane;
      target.filterTrace = {
        ...(target.filterTrace || {}),
        lane: cur.lane,
        action: cur.lane === "rejected" ? "reject" : "accept",
        aiClassified: true,
      };
    }
    changed = true;
  }
  if (target.aiCraft !== cur.craft) { target.aiCraft = cur.craft; changed = true; }
  if (cur.craft && cur.summary && target.aiSummary !== cur.summary) { target.aiSummary = cur.summary; changed = true; }
  if (cur.topics.length && JSON.stringify(target.aiTopics || []) !== JSON.stringify(cur.topics)) { target.aiTopics = cur.topics; changed = true; }
  if (cur.kw && cur.kw.length && JSON.stringify(target.kw || []) !== JSON.stringify(cur.kw)) { target.kw = cur.kw; changed = true; }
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
  cluster = true, // off in the gather: the headline rules and the story keys group the copies without a request
  dryRun = process.argv.includes("--dry-run"),
  geminiFn = callGeminiJSON,
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[curate-news] GEMINI_API_KEY is not set; keeping regex classification & clustering fallback.");
    return { skipped: true, reason: "missing_key", processed: 0, updated: 0, clusters: 0 };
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
    const h = contentHash({ v: 2, title, snippet: String(snippet || "").slice(0, 260) });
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
    const res = await curateBatch(chunk, { geminiFn, allowFallback: false });
    if (!res.ok) {
      console.warn(`[curate-news] Batch failed (${res.reason}: ${res.error}); keeping regex fallback & prior data intact.`);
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

  // Run 48h semantic story clustering over latest.json (cached by 48h story ID set so unchanged runs make 0 Gemini calls)
  let clusters = 0;
  let clusteredFresh = false;
  if (cluster && Array.isArray(latest) && latest.length >= 2) {
    const clusterIds = latest.filter((x) => x && x.id && !x.hid).slice(0, 80).map((x) => x.id);
    const clHash = contentHash(clusterIds.join("|"));
    if (!cacheGet(cache, "cluster48h", clHash, { ttlDays: 3, now })) {
      const clRes = await semanticCluster48h(latest, { now, geminiFn });
      clusters = clRes.clusters || 0;
      if (clRes.ok && !clRes.usedFallback) {
        cacheSet(cache, "cluster48h", { clusters }, clHash, now);
        clusteredFresh = true;
      }
    }
  }

  if (!dryRun && (processed > 0 || clusteredFresh)) {
    saveAiCache(cachePath, cache, { maxEntries: 8000, ttlDays: 90, now });
    if (Array.isArray(latest)) fs.writeFileSync(latestPath, JSON.stringify(latest), "utf8");
    if (words && words.people) fs.writeFileSync(wordsPath, JSON.stringify(words), "utf8");
  }
  console.log(`[curate-news] Done: processed=${processed}, updated=${updated}, clusters48h=${clusters}, pendingTotal=${pending.length}${dryRun ? " (dry-run)" : ""}`);
  return { skipped: false, processed, updated, clusters };
}

/**
 * The film press desk (27 Dec 2026), after every gather:
 *  1. stories of the 11 major outlets that came in while Gemini was away are judged now (each address once);
 *  2. shown film stories of the last 72 hours with one story key are one event (data/feed/press-clusters.json);
 *     build-indexes.mjs hides the copies and lists them under the lead. Only stories whose keys nearly agree are sent
 *     to the model once more, in one small request, and each only once.
 * Nothing is deleted. On any failure the stored verdicts and groups stay as they are.
 */
export async function runPressDesk({ root = ROOT, geminiFn = callGeminiJSON, now = Date.now(), dryRun = process.argv.includes("--dry-run"), hours = 72 } = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) { console.log("[press-desk] GEMINI_API_KEY is not set; the rules decide alone."); return { skipped: true, reason: "missing_key" }; }
  const feed = (...p) => path.join(root, "data", "feed", ...p);
  const latestPath = path.join(root, "data", "film", "latest.json"), latest = readJson(latestPath, null);
  if (!Array.isArray(latest) || !latest.length) return { skipped: true, reason: "no_stories" };
  const save = (f, v) => { const tmp = f + ".tmp"; fs.writeFileSync(tmp, v, "utf8"); fs.renameSync(tmp, f); };
  const cache = loadAiCache(feed("press-ai.json"));
  const recent = latest.filter((x) => x && x.id && !x.hid && now - storyTimestampMs(x) <= hours * 3600e3);
  // 1. unjudged stories already in the list
  const open = recent.filter((x) => majorFeed(x) && (!x.ai || (x.ai.k && x.ai.s === undefined)));
  const ai = open.length ? await judgePress(open.map((x) => ({ url: x.u, title: x.te || x.t, desc: x.xe || x.x || "", outlet: x.s, section: majorFeed(x).section || "" })), { cache, geminiFn, now, maxItems: 60, budgetMs: 60000, upgrade: true, known: recent.filter((x) => x.ai && x.ai.s).map((x) => x.ai.s) }) : { judged: 0, kept: 0, rejected: 0, cached: 0, failed: "" };
  let marked = 0;
  for (const x of open) { const c = verdictOf(cache, x.u, now); if (c) { const { w, ...v } = c; x.ai = v; if (w) x.kw = w; if (v.tv) x.sec = "tv"; marked++; } }
  if (marked && !dryRun) { save(latestPath, "[\n" + latest.map((x) => JSON.stringify(x)).join(",\n") + "\n]\n"); saveAiCache(feed("press-ai.json"), cache, { maxEntries: 12000, ttlDays: 120, now }); }
  // 2. one event, several outlets
  const shown = recent.filter((x) => { const g = filmGate(x); return g.ok && !g.pending; });
  const store = readJson(feed("press-clusters.json"), { v: 1, groups: [] });
  let events = { ok: true, added: 0, reason: "", checked: 0 };
  if (shown.length > 1) {
    const groups = groupByKey(shown, { now, hours }), done = new Set(store.seen || []), fresh = new Set(shown.filter((x) => !done.has(x.id)).map((x) => x.id));
    const near = nearKeys(shown, fresh, { now, hours });
    if (near.length > 1) {
      const r = await clusterPress(near, { geminiFn, now, hours });
      events.checked = near.length;
      if (r.ok) groups.push(...r.groups); else { events.ok = false; events.reason = r.reason; for (const x of near) fresh.delete(x.id); }
    }
    const m = mergeGroups(store.groups, groups, new Map(latest.map((x) => [x.id, x])), { now });
    events.added = m.added;
    if (!dryRun && (m.added || fresh.size || JSON.stringify(m.groups) !== JSON.stringify(store.groups || []))) save(feed("press-clusters.json"), JSON.stringify({ v: 1, seen: shown.filter((x) => done.has(x.id) || fresh.has(x.id)).map((x) => x.id), groups: m.groups }) + "\n");
  }
  const report = readJson(feed("press-report.json"), null);
  if (report && !dryRun) { report.events = events; report.late = ai.judged; save(feed("press-report.json"), JSON.stringify(report) + "\n"); }
  console.log(`[press-desk] late judged=${ai.judged} (noise ${ai.rejected})${ai.failed ? " stopped: " + ai.failed : ""}; shown 72h=${shown.length}; new copies grouped=${events.added}, near keys checked=${events.checked}${events.ok ? "" : " failed: " + events.reason}`);
  return { skipped: false, judged: ai.judged, rejected: ai.rejected, events };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runPressDesk(); // first: the slower curation must not use up its time
  await runNewsCuration({ batchSize: 30, maxNewItems: Number(process.env.CURATE_MAX_ITEMS || 30), cluster: false }); // one request at most
}
