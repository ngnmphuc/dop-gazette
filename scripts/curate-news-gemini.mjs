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
import { AI_REASONS, NEWS_BRIEF } from "./lib/news-policy.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheGet, cacheSet, dopWordsArchivePath } from "./lib/ai-cache.mjs";
import { screenStored, filmGate } from "./lib/classify.mjs";
import { clusterStories } from "./lib/cluster.mjs";
import { majorFeed, judgePress, verdictOf, clusterPress, groupByKey, nearKeys, mergeGroups, cleanKeywords } from "./lib/press-ai.mjs";
import { filmNewsTabOf, tvNewsTabOf } from "../js/filmpillars.js";
import { evaluateEditorialGate, cleanHeadlineClutter, isBorderlineOutlet, isTier1CraftJournal } from "./lib/editorial-gate.mjs";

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
          exclusion: { type: "STRING", enum: AI_REASONS, description: "Use a specific reason only for a clear rejection supported in the supplied text; otherwise none." },
          lane: {
            type: "STRING",
            enum: VALID_LANES,
            description: "Exact lane: main_craft (core cinematography craft, DoP interviews, lighting/lens/camera breakdowns), gear_minor (minor firmware/accessory/product blurbs), film_press (serious cinema/TV/festival/director news meeting the 6-signal quality gate), rejected (tabloid gossip, celebrity rumors, commercial Bollywood/regional PR, generic distribution deals, box-office fluff, PR promos, off-topic).",
          },
          craft: { type: "BOOLEAN", description: "True if genuine cinematography craft, lighting/lens/camera/color breakdown, or DoP interview; false for tabloid gossip, commercial PR, generic distribution deals, box-office fluff, or off-topic noise." },
          dops: { type: "ARRAY", items: { type: "STRING" }, description: "Cinematographers named or featured." },
          searchKeywords: { type: "ARRAY", items: { type: "STRING" }, description: "3 to 5 short lowercase craft search words (lighting, lens, format, technique) that are not in the title." },
          editorialScore: { type: "INTEGER", description: "Editorial priority score from 1 to 100 combining craft depth, regional tier, notability (festivals/awards/acclaim/watchlist DoP), and source credibility (0 if rejected)." },
          regionTier: { type: "INTEGER", description: "Cinema region priority tier: 1 (Europe, Hollywood/North America, East Asia), 2 (Latin America, MENA, Southeast Asia), 3 (Sub-Saharan Africa, South Asia indie/festival only, Oceania)." },
        },
        required: ["key", "lane", "craft", "dops", "searchKeywords", "exclusion"],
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
          topic: { type: "STRING", description: "Short 3-8 word label for the shared underlying event or interview." },
          leadId: { type: "STRING", description: "ID of the strongest cinematography craft / primary reporting or video interview source in this cluster." },
          memberIds: {
            type: "ARRAY",
            items: { type: "STRING" },
            description: "All story IDs (including leadId) covering the exact same event, announcement, or interview within 48 hours (including cross-format article + YouTube video of the same interview).",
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
  const gate = evaluateEditorialGate(story);
  if (!gate.pass) {
    return {
      lane: "rejected",
      craft: false,
      newsTab: "",
      tvTab: "",
      dops: [],
      editorialScore: 0,
      regionTier: 3,
      fallback: true,
    };
  }
  const screenRes = screenStored(story);
  if (screenRes.ok) {
    return {
      lane: item.lane && VALID_LANE_SET.has(item.lane) ? item.lane : "main_craft",
      craft: true,
      newsTab: filmNewsTabOf(story, "craft"),
      tvTab: tvNewsTabOf(story, "craft"),
      dops: [],
      editorialScore: gate.editorialScore,
      regionTier: gate.regionTier,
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
      dops: [],
      editorialScore: gate.editorialScore,
      regionTier: gate.regionTier,
      fallback: true,
    };
  }
  return {
    lane: "rejected",
    craft: false,
    newsTab: "",
    tvTab: "",
    dops: [],
    editorialScore: 0,
    regionTier: gate.regionTier,
    fallback: true,
  };
}

export async function curateBatch(batch, { geminiFn = callGeminiJSON, allowFallback = false } = {}) {
  if (!batch.length) return { ok: true, usedFallback: false, results: new Map() };

  // Layer 1 deterministic pre-filter: reject tabloid/clickbait/commercial South Asian PR at 0 API cost
  const results = new Map();
  const toQuery = [];
  const byKey = new Map();
  for (const it of batch) {
    byKey.set(it.key, it);
    const gate = evaluateEditorialGate(it);
    if (!gate.pass) {
      results.set(it.key, {
        lane: "rejected",
        craft: false,
        dops: [],
        editorialScore: 0,
        regionTier: 3,
        deterministicReject: true,
      });
    } else {
      toQuery.push(it);
    }
  }
  if (!toQuery.length) return { ok: true, usedFallback: false, results };

  const lines = toQuery.map((it) => JSON.stringify({
    key: it.key,
    title: it.title,
    source: it.source,
    domain: it.d || "",
    snippet: String(it.snippet || "").slice(0, 260),
    hasKeywords: it.hasKeywords || undefined,
    borderline: isBorderlineOutlet(it.u || it.d, it.source) ? true : undefined,
  }));
  const systemInstruction = [
    NEWS_BRIEF,
    "For a rejection, mark exclusion only with direct evidence: unrelated namesake, social_clip with no instruction, unrelated_bts outside filmmaking, or advertorial. Use none otherwise. A real on-set breakdown stays even if tagged #shorts.",
    "Enforce our 3-Tier Cinema Region Priority & 6-Signal Quality/Notability Gate across Cinematography, Film News, and TV Series:",
    "- Region Tier 1 (Core): Europe, Hollywood & North America, East Asia (Japan, South Korea, Taiwan, Hong Kong, China).",
    "- Region Tier 2 (Auteur & High-Growth): Latin America, MENA, Southeast Asia.",
    "- Region Tier 3 (Selective): Sub-Saharan Africa, South Asia (INDEPENDENT & FESTIVAL BRANCH ONLY — accept Cannes/Locarno/Venice/Sundance/arthouse South Asian cinema; STRICTLY REJECT commercial Bollywood/regional PR, celebrity sequel/cameo rumors, and mass-market fluff), Oceania.",
    "- Quality & Notability Gate (accept only if tied to >=1 signal): (1) Recognized Film/TV Festivals, (2) Awards & Craft Prizes (Oscars, ASC, BAFTA, BSC, Camerimage, Emmys, Spirit, Gotham, BIFA, EFA, Asian Film Awards), (3) substantial reporting about a specific work or filmmaker, (4) High Ratings/Critical Acclaim, (5) Major Box Office Breakout, (6) Tracked/Watchlist DoPs or Deep Technical Craft.",
    "Classify each article into one of 4 exact lanes:",
    "- `main_craft`: genuine cinematography craft, DoP interviews, lighting/lens/camera/film-stock/DI breakdowns, camera-prize news.",
    "- `gear_minor`: minor camera/lens firmware updates, routine accessory updates with a concrete on-set use.",
    "- `film_press`: substantive film/TV/festival/director news meeting the Quality Gate.",
    "- `rejected`: tabloid gossip, celebrity rumors ('Will [Actor] Return...'), commercial Bollywood/regional PR, generic distribution deals, box-office fluff, PR promos, clickbait, or filler without notability.",
    "- Set `craft: true` ONLY for genuine cinematography craft (`main_craft` or substantive craft interviews); `craft: false` for `rejected` and non-craft noise.",
    "- Score `editorialScore` (1-100; 0 if rejected) combining craft depth, regional tier, notability, and source credibility, and set `regionTier` (1, 2, or 3).",
    "- Only tag cinematographers explicitly named in the input. Return empty searchKeywords for rejected items and those flagged hasKeywords. Never invent summary fields.",
    "- Return one object per input `key` using the exact `key` string.",
  ].join("\n");

  const res = await geminiFn({
    tier: "lite",
    prompt: `Items to classify and curate (${toQuery.length}):\n${lines.join("\n")}`,
    systemInstruction,
    responseSchema: CURATION_SCHEMA,
    temperature: 0.1,
    maxOutputTokens: 16384, // a reasoning model spends part of this before the answer: 4096 cut the JSON short
  });

  if (!res.ok) {
    if (allowFallback) {
      for (const it of toQuery) results.set(it.key, regexFallbackLane(it));
      return { ok: true, usedFallback: true, reason: res.reason, error: res.error, results };
    }
    return { ok: false, usedFallback: false, reason: res.reason, error: res.error, results };
  }

  for (const row of Array.isArray(res.data?.items) ? res.data.items : []) {
    if (!row || typeof row.key !== "string") continue;
    if (!byKey.has(row.key) || results.has(row.key) || typeof row.craft !== "boolean") continue;
    if (row.lane != null && !VALID_LANE_SET.has(row.lane)) continue;
    const inputItem = byKey.get(row.key);
    const gate = evaluateEditorialGate(inputItem);
    const rawLane = row.lane;
    const craft = row.craft;
    const lane = rawLane ?? (craft ? "main_craft" : "rejected");
    const rawScore = Number(row.editorialScore);
    const editorialScore = lane === "rejected"
      ? 0
      : (Number.isFinite(rawScore) && rawScore > 0 ? Math.max(1, Math.min(100, Math.round(rawScore))) : gate.editorialScore);
    const rawTier = Number(row.regionTier);
    const regionTier = [1, 2, 3].includes(rawTier) ? rawTier : gate.regionTier;
    results.set(row.key, {
      lane,
      craft: lane === "rejected" ? false : craft,
      ...(lane === "rejected" && AI_REASONS.includes(row.exclusion) && row.exclusion !== "none" ? { exclusion: row.exclusion } : {}),
      dops: [...new Set((Array.isArray(row.dops) ? row.dops : []).map((s) => String(s || "").trim()).filter(Boolean))].slice(0, 4),
      editorialScore,
      regionTier,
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

const CLUSTER_STOP = new Set([
  "the", "and", "for", "with", "from", "that", "this", "into", "about", "over", "after", "before",
  "how", "why", "what", "when", "where", "who", "new", "film", "movie", "series", "season", "episode",
  "cinematographer", "cinematography", "director", "photography", "interview", "talks", "discusses",
  "reveals", "shares", "breaks", "down", "inside", "behind", "scenes", "video", "watch", "exclusive",
  "shooting", "shot", "lens", "lenses", "camera", "lighting", "look", "visual", "language", "craft",
]);

function clusterTokens(x) {
  const txt = `${x?.te || x?.t || ""} ${(x?.n || []).join(" ")}`.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const toks = txt.split(/\s+/).filter((w) => w.length >= 4 && !CLUSTER_STOP.has(w));
  return new Set(toks);
}

function leadRankScore(x) {
  let sc = Number(x?.editorialScore || 50);
  if (isTier1CraftJournal(x?.u || x?.d, x?.s)) sc += 20;
  if (x?.m === "v") sc += 4;
  if (x?.k === "Interview" || x?.k === "Masterclass") sc += 6;
  return sc;
}

function attachRelatedToCluster(items, leadId, clId) {
  const lead = items.find((x) => x.id === leadId) || items[0];
  const related = [];
  const seenU = new Set([lead.u || lead.id]);
  for (const item of items) {
    item.cl = clId;
    item.clv = 2;
    if (item.id === lead.id) {
      item.cr = true;
    } else {
      delete item.cr;
      delete item.relatedSources;
      const key = item.u || item.id;
      if (!seenU.has(key)) {
        seenU.add(key);
        related.push({
          id: item.id,
          t: item.te || item.t || "",
          s: item.s || item.d || "",
          d: item.d || "",
          u: item.u || "",
          m: item.m || "t",
        });
      }
    }
  }
  if (related.length) lead.relatedSources = related;
  else delete lead.relatedSources;
}

/**
 * Deterministic fallback clustering when Gemini is unavailable or hits 429:
 * 1) Runs existing `clusterStories()` for lexical duplicates.
 * 2) Groups cross-format same-event duplicates (e.g. article + YouTube video sharing >= 3 distinctive entity tokens within 48h).
 * 3) Picks the strongest canonical lead and populates `lead.relatedSources[]`.
 */
export function deterministicClusterRelated(recent, { now = Date.now(), windowHours = 48, fallbackClusterFn = clusterStories } = {}) {
  if (!Array.isArray(recent) || recent.length < 2) return 0;
  fallbackClusterFn(recent, now, windowHours);

  // Collect groups already formed by fallbackClusterFn
  const byCl = new Map();
  for (const x of recent) {
    if (x.cl) {
      if (!byCl.has(x.cl)) byCl.set(x.cl, []);
      byCl.get(x.cl).push(x);
    }
  }

  // Also detect cross-format / paraphrased same-event pairs sharing >= 3 strong entity tokens (e.g. "jarin", "blaschke", "werwulf")
  const ungrouped = recent.filter((x) => !x.cl);
  const tokMap = new Map(ungrouped.map((x) => [x.id, clusterTokens(x)]));
  const used = new Set();
  for (let i = 0; i < ungrouped.length; i++) {
    const a = ungrouped[i];
    if (used.has(a.id)) continue;
    const ta = tokMap.get(a.id);
    if (ta.size < 2) continue;
    const group = [a];
    for (let j = i + 1; j < ungrouped.length; j++) {
      const b = ungrouped[j];
      if (used.has(b.id)) continue;
      if ((a.s || a.d) && (a.s || a.d) === (b.s || b.d) && (a.m || "t") === (b.m || "t")) continue;
      const tb = tokMap.get(b.id);
      let shared = 0;
      for (const w of ta) if (tb.has(w)) shared++;
      const minSz = Math.min(ta.size, tb.size);
      if (shared >= 3 || (shared >= 2 && minSz <= 3 && (a.m !== b.m))) {
        group.push(b);
        used.add(b.id);
      }
    }
    if (group.length >= 2) {
      used.add(a.id);
      const clId = `det-cl-${contentHash(group.map((x) => x.id).sort().join("|")).slice(0, 10)}`;
      byCl.set(clId, group);
    }
  }

  let clusterCount = 0;
  for (const [clId, members] of byCl.entries()) {
    if (members.length < 2) continue;
    const sorted = [...members].sort((a, b) => leadRankScore(b) - leadRankScore(a) || storyTimestampMs(b) - storyTimestampMs(a));
    attachRelatedToCluster(sorted, sorted[0].id, clId);
    clusterCount++;
  }
  return clusterCount;
}

/**
 * Semantic 48h Story Clustering via Gemini Structured Outputs.
 * Groups duplicate/overlapping coverage of the same story/interview within 48h across outlets & formats
 * (e.g., an article and a YouTube video of the exact same interview), picks the strongest craft source as lead (`cr: true`),
 * and attaches secondary items onto `lead.relatedSources[]`.
 * Automatically falls back to `deterministicClusterRelated()` when GEMINI_API_KEY is unset or errors.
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
    const n = deterministicClusterRelated(recent, { now, windowHours, fallbackClusterFn });
    return { ok: true, usedFallback: true, reason: "missing_key", clusters: n };
  }

  const byId = new Map(recent.map((x) => [x.id, x]));
  const lines = recent.map((x) => JSON.stringify({
    id: x.id,
    title: x.te || x.t || "",
    source: x.s || x.d || "",
    media: x.m === "v" ? "video" : x.m === "a" ? "podcast" : "article",
    snippet: String(x.xe || x.x || "").slice(0, 180),
  }));

  const systemInstruction = [
    "You are a cinematography news desk editor deduplicating stories published within 48 hours.",
    "Group stories ONLY when they cover the EXACT SAME underlying news event, announcement, award list, or interview drop — including across formats (e.g., an Awards Watch article and a YouTube video of the exact same DoP interview).",
    "Do NOT group two different reviews, two separate interviews with different outlets about the same film, or unrelated stories mentioning the same DoP.",
    "For each cluster of 2 or more stories, pick `leadId` as the strongest cinematography craft or primary reporting/interview source (e.g., ASC, BSC, American Cinematographer, IndieWire craft piece, primary YouTube interview, Variety/THR scoop over aggregators).",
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
    const n = deterministicClusterRelated(recent, { now, windowHours, fallbackClusterFn });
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
    const memberObjs = members.map((id) => {
      assigned.add(id);
      return byId.get(id);
    });
    attachRelatedToCluster(memberObjs, leadId, clId);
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
        aiClassified: !cur.deterministicReject,
      };
    }
    // Preserve explicit blocklist behaviour. Other exclusions are reversible.
    if (cur.blockedSource) target.hid = 1;
    changed = true;
  }
  if (!cur.fallback && !cur.deterministicReject && target.aiExclusion !== cur.exclusion) {
    if (cur.exclusion) target.aiExclusion = cur.exclusion;
    else delete target.aiExclusion;
    changed = true;
  }
  if (target.aiCraft !== cur.craft) { target.aiCraft = cur.craft; changed = true; }
  if (typeof cur.editorialScore === "number" && target.editorialScore !== cur.editorialScore) {
    target.editorialScore = cur.editorialScore;
    changed = true;
  }
  if (typeof cur.regionTier === "number" && target.regionTier !== cur.regionTier) {
    target.regionTier = cur.regionTier;
    changed = true;
  }
  if (cur.kw && cur.kw.length && !target.kw?.length) { target.kw = cur.kw; changed = true; }
  if (cur.lane !== "rejected" && Array.isArray(cur.dops) && cur.dops.length && Array.isArray(target.n)) {
    for (const d of cur.dops) if (!target.n.includes(d) && [target.t, target.te, target.x, target.xe, target.contentSignals?.leadText].join(" ").toLowerCase().includes(d.toLowerCase())) { target.n.push(d); changed = true; }
  }
  // Deterministically clean redundant trailing site names / [EXCLUSIVE] clutter on display title
  if (target.t && typeof target.t === "string") {
    const cleaned = cleanHeadlineClutter(target.t, target.s || target.d || "");
    if (cleaned && cleaned !== target.t) { target.t = cleaned; changed = true; }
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
  let deterministicUpdated = 0;

  const register = (item, key, title, source, snippet) => {
    if (!key || !title) return;
    // Layer 1 deterministic pre-filter runs even before cache/Gemini
    const gate = evaluateEditorialGate({ ...item, aiExclusion: undefined, title, source, snippet });
    if (!gate.pass) {
      const rej = { lane: "rejected", craft: false, dops: [], editorialScore: 0, regionTier: 3, deterministicReject: true, blockedSource: gate.reason === "blocked_tabloid_domain" };
      if (applyCuration(item, rej)) deterministicUpdated++;
      return;
    }
    const cleanTitle = cleanHeadlineClutter(title, source) || title;
    const h = contentHash({ v: 4, title: cleanTitle, snippet: String(snippet || "").slice(0, 260) });
    const cached = cacheGet(cache, key, h, { ttlDays: 90, now });
    if (cached) {
      if (applyCuration(item, cached)) deterministicUpdated++;
      return;
    }
    if (!targetsByKey.has(key)) {
      pending.push({ key, title: cleanTitle, source, snippet, hasKeywords: !!item.kw?.length, d: item.d || "", u: item.u || "", n: item.n || [], hash: h, priority: isBorderlineOutlet(item.u || item.d, source) ? 1 : 0 });
      targetsByKey.set(key, item);
    }
  };

  if (Array.isArray(latest)) {
    for (const x of latest) {
      if (!x || !x.u) continue;
      register(x, `feed:${x.id || x.u}`, x.te || x.t || "", x.s || x.d || "", x.xe || x.contentSignals?.leadText || x.x || "");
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

  // Prioritize borderline outlets for Gemini inspection first
  pending.sort((a, b) => b.priority - a.priority);
  pending.splice(Math.max(0, maxNewItems));

  let processed = 0;
  let updated = deterministicUpdated;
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
    const clusterIds = latest.filter((x) => x && x.id && !x.hid && x.aiLane !== "rejected" && x.lane !== "rejected").slice(0, 80).map((x) => x.id);
    const clHash = contentHash(clusterIds.join("|"));
    if (!cacheGet(cache, "cluster48h", clHash, { ttlDays: 3, now })) {
      const clRes = await semanticCluster48h(latest, { now, geminiFn });
      clusters = clRes.clusters || 0;
      if (clRes.ok && !clRes.usedFallback) {
        cacheSet(cache, "cluster48h", { clusters }, clHash, now);
        clusteredFresh = true;
      } else if (clRes.ok && clusters > 0) {
        clusteredFresh = true;
      }
    }
  }

  if (!dryRun && (processed > 0 || clusteredFresh || deterministicUpdated > 0)) {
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
  const ai = open.length ? await judgePress(open.map((x) => ({ url: x.u, title: x.te || x.t, desc: x.xe || x.x || "", contentSignals: x.contentSignals, hasKeywords: !!x.kw?.length, outlet: x.s, section: majorFeed(x).section || "" })), { cache, geminiFn, now, maxItems: 60, budgetMs: 60000, upgrade: true, known: recent.filter((x) => x.ai && x.ai.s).map((x) => x.ai.s) }) : { judged: 0, kept: 0, rejected: 0, cached: 0, failed: "" };
  let marked = 0;
  for (const x of open) { const c = verdictOf(cache, x.u, now); if (c) { const { w, ...v } = c; x.ai = v; if (w && !x.kw?.length) x.kw = w; if (v.tv) x.sec = "tv"; marked++; } }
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
  await runNewsCuration({ batchSize: 30, maxNewItems: Number(process.env.CURATE_MAX_ITEMS || 60), cluster: true });
}
