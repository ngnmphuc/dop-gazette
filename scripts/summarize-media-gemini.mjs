#!/usr/bin/env node
// Key takeaways of videos and podcast episodes, from their published text only (27 Dec 2026): YouTube captions, or the
// transcript a podcast links in its feed (<podcast:transcript>). An item without one is left alone: no audio is uploaded,
// no video address is sent, nothing is written from a title. At most 18,000 characters go into one call of the "lite"
// model. Stores { tldr, keyPoints, gearMentioned } in data/media-summaries.json. Transcripts written by earlier versions
// (data/media-transcripts/) stay and still open on the page; no new ones are made.
// Exits cleanly (code 0) if GEMINI_API_KEY is unset or nothing new needs processing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey, capText } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheHas, cacheSet, dopWordsArchivePath } from "./lib/ai-cache.mjs";

const ROOT = process.env.MEDIA_ROOT ? path.resolve(process.env.MEDIA_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.MEDIA_DATA_DIR ? path.resolve(process.env.MEDIA_DATA_DIR) : path.join(ROOT, "data");
export const MAX_TRANSCRIPT_CHARS = 18000;
const MIN_TRANSCRIPT_CHARS = 120;
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

function argNum(flag, envKey, fallback) {
  const idx = process.argv.indexOf(flag);
  const raw = idx > 0 ? process.argv[idx + 1] : (process.argv.find((a) => a.startsWith(flag + "=")) || "").split("=")[1] || process.env[envKey];
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export function extractYouTubeId(url) {
  const s = String(url || "");
  if (!/(?:youtube\.com|youtu\.be)/i.test(s)) return "";
  const m = /(?:[?&]v=|youtu\.be\/|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/.exec(s);
  return m ? m[1] : "";
}

export function canonicalYouTubeUrl(url) {
  const id = extractYouTubeId(url);
  return id ? `https://www.youtube.com/watch?v=${id}` : "";
}

export function safeFileId(id) {
  const clean = String(id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  return clean || contentHash(String(id || Math.random()));
}

export function cleanCaptionText(raw) {
  return String(raw || "")
    .replace(/^WEBVTT[^\n]*\n?/i, "")
    .replace(/\r/g, "")
    .replace(/^\d+\s*$/gm, "")
    .replace(/\d{1,2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[.,]\d{3}[^\n]*/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export const MEDIA_SUMMARY_SCHEMA = {
  type: "OBJECT",
  properties: {
    tldr: { type: "STRING", description: "1-2 sentences, max 220 chars, cinematography craft focus." },
    keyPoints: {
      type: "ARRAY",
      items: { type: "STRING" },
      description: "3-5 concrete cinematography craft bullets (lighting, lenses, camera movement, director collaboration, DI/workflow).",
    },
    gearMentioned: {
      type: "ARRAY",
      items: { type: "STRING" },
      description: "Explicitly named cameras, lenses, lights, film stocks, or grip/workflow tools. Empty array if none mentioned.",
    },
  },
  required: ["tldr", "keyPoints", "gearMentioned"],
};

export function normalizeMediaSummary(raw, summarySource) {
  if (!raw || typeof raw !== "object") return null;
  const tldr = String(raw.tldr || "").replace(/\s+/g, " ").trim().slice(0, 220);
  const keyPoints = [...new Set(
    (Array.isArray(raw.keyPoints) ? raw.keyPoints : [])
      .map((s) => String(s || "").replace(/\s+/g, " ").trim())
      .filter((s) => s.length >= 12)
  )].slice(0, 5);
  const gearMentioned = [...new Set(
    (Array.isArray(raw.gearMentioned) ? raw.gearMentioned : [])
      .map((s) => String(s || "").replace(/\s+/g, " ").trim())
      .filter((s) => s.length >= 2 && s.length <= 80)
  )].slice(0, 12);
  if (!tldr || keyPoints.length < 1) return null;
  return { tldr, keyPoints, gearMentioned, summarySource };
}

/**
 * Attempt to fetch YouTube English captions directly from watch page captionTracks.
 */
export async function fetchYouTubeTranscript(url, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const ytUrl = canonicalYouTubeUrl(url);
  if (!ytUrl) return "";
  try {
    const res = await fetchImpl(ytUrl, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)", "accept-language": "en-US,en;q=0.9" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return "";
    const html = await res.text();
    const m = /"captionTracks":(\[[\s\S]*?\])/.exec(html);
    if (!m) return "";
    const tracks = JSON.parse(m[1]);
    if (!Array.isArray(tracks) || !tracks.length) return "";
    const pick = tracks.find((t) => /^en\b/i.test(t?.languageCode || "") && t?.kind !== "asr")
      || tracks.find((t) => /^en\b/i.test(t?.languageCode || ""))
      || tracks[0];
    const baseUrl = String(pick?.baseUrl || "").replace(/\\u0026/g, "&");
    if (!/^https?:\/\//i.test(baseUrl)) return "";
    const capRes = await fetchImpl(baseUrl, { signal: AbortSignal.timeout(timeoutMs) });
    if (!capRes.ok) return "";
    const xml = await capRes.text();
    const text = cleanCaptionText(xml);
    return text.length >= MIN_TRANSCRIPT_CHARS ? text : "";
  } catch {
    return "";
  }
}

/**
 * Fetch an existing <podcast:transcript> URL (VTT/SRT/TXT/JSON).
 */
export async function fetchPodcastTranscript(transcriptUrl, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  if (!/^https?:\/\//i.test(String(transcriptUrl || ""))) return "";
  try {
    const res = await fetchImpl(transcriptUrl, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return "";
    const raw = await res.text();
    const text = cleanCaptionText(raw);
    return text.length >= MIN_TRANSCRIPT_CHARS ? text : "";
  } catch {
    return "";
  }
}

const SYSTEM_PROMPT = [
  "You are a senior cinematography editor for The DoP Gazette.",
  "Summarize the actual spoken/transcribed content in English with strict technical craft focus.",
  "- `tldr`: 1-2 crisp sentences (max 220 characters) explaining the core visual/cinematography takeaway.",
  "- `keyPoints`: 3-5 concrete craft bullets covering lighting, lenses, camera movement, exposure/film stock, director collaboration, or DI/color workflow.",
  "- `gearMentioned`: ONLY cameras, lenses, lights, film stocks, or tools explicitly named in the transcript. Return [] if none are named.",
  "- Never fabricate details not present in the transcript.",
].join("\n");

async function summarizeText(kind, item, text, geminiFn) {
  if (!text || text.length < MIN_TRANSCRIPT_CHARS) return { ok: false, skipped: true, reason: "no_transcript" };
  const res = await geminiFn({
    tier: "lite",
    prompt: `${kind}: ${item.t || ""}\nFrom: ${item.s || ""}\n\nTranscript:\n${capText(text, MAX_TRANSCRIPT_CHARS)}`,
    systemInstruction: SYSTEM_PROMPT, responseSchema: MEDIA_SUMMARY_SCHEMA, temperature: 0.15, maxOutputTokens: 2048,
  });
  if (!res.ok) return { ok: false, skipped: true, reason: res.reason || "failed" };
  const summary = normalizeMediaSummary(res.data, "transcript");
  return summary ? { ok: true, skipped: false, summary } : { ok: false, skipped: true, reason: "empty_summary" };
}

/** A video, from its captions; without captions it is skipped (never from the title alone) */
export async function summarizeVideoItem(item, { fetchImpl = fetch, geminiFn = callGeminiJSON, transcriptFetcher = fetchYouTubeTranscript } = {}) {
  const ytUrl = canonicalYouTubeUrl(item?.u || "");
  if (!ytUrl) return { ok: false, skipped: true, reason: "not_youtube" };
  return summarizeText("Video", item, await transcriptFetcher(ytUrl, { fetchImpl }), geminiFn);
}

/** A podcast episode, from the transcript its feed links to; without one it is skipped */
export async function summarizePodcastItem(item, { fetchImpl = fetch, geminiFn = callGeminiJSON, transcriptFetcher = fetchPodcastTranscript } = {}) {
  if (!item?.transcriptUrl) return { ok: false, skipped: true, reason: "no_transcript" };
  return summarizeText("Podcast episode", item, await transcriptFetcher(item.transcriptUrl, { fetchImpl }), geminiFn);
}

export async function runMediaSummarization({
  root = ROOT,
  dataDir = DATA_DIR,
  videoLimit = argNum("--video-limit", "MEDIA_VIDEO_LIMIT", 3),
  podcastLimit = argNum("--podcast-limit", "MEDIA_PODCAST_LIMIT", 2),
  dryRun = process.argv.includes("--dry-run") || process.env.MEDIA_DRY_RUN === "true",
  fetchImpl = fetch,
  geminiFn = callGeminiJSON,
  transcriptFetcher = fetchYouTubeTranscript,
  podTranscriptFetcher = fetchPodcastTranscript,
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[summarize-media] GEMINI_API_KEY is not set; skipping media summarization cleanly.");
    return { skipped: true, reason: "missing_key", videosDone: 0, podcastsDone: 0 };
  }

  const summariesPath = path.join(dataDir, "media-summaries.json");
  const cachePath = path.join(dataDir, "ai-cache-media.json");
  const cache = loadAiCache(cachePath);

  const existing = readJson(summariesPath, null);
  const store = existing && typeof existing === "object" && existing.items && typeof existing.items === "object"
    ? existing
    : { v: 1, updatedAt: null, items: {} };

  // Collect candidate videos & podcasts from latest.json + film/latest.json + DoP archive
  const latest = readJson(path.join(dataDir, "feed", "latest.json"), []);
  const filmLatest = readJson(path.join(dataDir, "film", "latest.json"), []);
  const words = readJson(dopWordsArchivePath(dataDir), null);

  const videos = [];
  const podcasts = [];
  const seenKey = new Set();

  const pushCandidate = (item) => {
    if (!item || !item.u) return;
    const id = String(item.id || safeFileId(item.u));
    const urlKey = String(item.u).trim();
    if (seenKey.has(id) || seenKey.has(urlKey)) return;
    seenKey.add(id);
    seenKey.add(urlKey);
    const isYt = Boolean(extractYouTubeId(urlKey));
    const isPod = item.m === "a" || Boolean(item.au) || Boolean(item.transcriptUrl);
    if (isPod) podcasts.push({ ...item, id });
    else if (isYt && (item.m === "v" || !item.m)) videos.push({ ...item, id });
  };

  for (const x of [...(Array.isArray(latest) ? latest : []), ...(Array.isArray(filmLatest) ? filmLatest : [])]) {
    if (x && !x.hid) pushCandidate(x);
  }
  if (words && words.people && typeof words.people === "object") {
    for (const person of Object.values(words.people)) {
      for (const w of person?.w || []) {
        if (w && w.u) pushCandidate(w);
      }
    }
  }

  let videosDone = 0;
  let podcastsDone = 0;
  let skippedNoSource = 0;
  let videoAttempts = 0;
  let podcastAttempts = 0;
  const maxVideoAttempts = videoLimit * 8; // looking for captions costs no Gemini call
  const maxPodcastAttempts = podcastLimit * 8;
  const HARD_STOP_REASONS = new Set(["rate_limited", "quota_exhausted", "server_error", "timeout", "network_error", "missing_key", "api_error"]);

  const saveSummary = (item, summary) => {
    store.items[item.id] = { tldr: summary.tldr, keyPoints: summary.keyPoints, gearMentioned: summary.gearMentioned, summarySource: summary.summarySource, hasTranscript: false, transcriptId: "", u: item.u, at: new Date(now).toISOString() };
  };

  for (const v of videos) {
    if (videosDone >= videoLimit || videoAttempts >= maxVideoAttempts) break;
    if (store.items[v.id]?.keyPoints?.length) continue;
    const h = contentHash({ u: v.u, t: v.t });
    if (cacheHas(cache, `vid:${v.id}`, h, { ttlDays: 60, now })) continue;

    videoAttempts++;
    const r = await summarizeVideoItem(v, { fetchImpl, geminiFn, transcriptFetcher });
    if (r.ok && r.summary) {
      saveSummary(v, r.summary);
      cacheSet(cache, `vid:${v.id}`, { ok: true, src: r.summary.summarySource }, h, now);
      videosDone++;
    } else {
      skippedNoSource++;
      if (HARD_STOP_REASONS.has(r.reason)) {
        console.warn(`[summarize-media] Stopping video pass early (${r.reason}) after ${videoAttempts} attempts.`);
        break;
      }
      cacheSet(cache, `vid:${v.id}`, { ok: false, reason: r.reason }, h, now);
    }
  }

  for (const p of podcasts) {
    if (!p.transcriptUrl) continue; // looked at again when its feed links a transcript
    if (podcastsDone >= podcastLimit || podcastAttempts >= maxPodcastAttempts) break;
    if (store.items[p.id]?.keyPoints?.length) continue;
    const h = contentHash({ u: p.u, au: p.au || "", tr: p.transcriptUrl || "" });
    if (cacheHas(cache, `pod:${p.id}`, h, { ttlDays: 60, now })) continue;

    podcastAttempts++;
    const r = await summarizePodcastItem(p, {
      fetchImpl,
      geminiFn,
      transcriptFetcher: podTranscriptFetcher,
    });
    if (r.ok && r.summary) {
      saveSummary(p, r.summary);
      cacheSet(cache, `pod:${p.id}`, { ok: true, src: r.summary.summarySource }, h, now);
      podcastsDone++;
    } else {
      skippedNoSource++;
      if (HARD_STOP_REASONS.has(r.reason)) {
        console.warn(`[summarize-media] Stopping podcast pass early (${r.reason}) after ${podcastAttempts} attempts.`);
        break;
      }
      cacheSet(cache, `pod:${p.id}`, { ok: false, reason: r.reason }, h, now);
    }
  }

  if (!dryRun && (videosDone > 0 || podcastsDone > 0 || Object.keys(cache.entries || {}).length > 0)) {
    store.updatedAt = new Date(now).toISOString();
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(summariesPath, JSON.stringify(store, null, 2) + "\n", "utf8");
    saveAiCache(cachePath, cache, { maxEntries: 6000, ttlDays: 180, now });
  }

  console.log(`[summarize-media] Done: videos=${videosDone}/${videoLimit}, podcasts=${podcastsDone}/${podcastLimit}, skipped=${skippedNoSource}${dryRun ? " (dry-run)" : ""}`);
  return { skipped: false, videosDone, podcastsDone, skippedNoSource };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runMediaSummarization();
}
