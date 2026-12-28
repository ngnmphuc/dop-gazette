#!/usr/bin/env node
// 3-Tier Podcast & Video Transcript + Craft Summary Pipeline (Wave 2):
//   Tier 1 (0 API cost): <podcast:transcript> from RSS or YouTube captions.
//   Tier 2 (Deepgram Nova-3, when DEEPGRAM_API_KEY is set, capped at --transcribe-limit 4/run):
//     - Podcasts with direct .mp3/.m4a URL: JSON { url } straight to Deepgram (no download/ffmpeg).
//     - Captionless YouTube videos: yt-dlp audio-only extraction streamed to Deepgram, temp file cleaned in finally.
//     - Saves clean diarized transcript (Speaker 0/1 + timestamps) to data/media-transcripts/<id>.json.
//   Tier 3 (Videos): the maker's own description of the video, from the channel's public feed or, with YOUTUBE_API_KEY,
//     from the YouTube Data API. YouTube asks GitHub's servers to prove they are no robot, for captions and audio alike
//     (0 of 252 videos on 27 Dec 2026); that check is not worked around. summarySource: "description".
//   Tier 3 (Podcasts): strip sponsor/ad boilerplate from RSS show notes; if >= 400 chars remain,
//     summarize via Gemini tier "lite" (gemini-3.5-flash-lite) and tag summarySource: "show_notes".
// Never summarizes from a title alone. Keeps Wave 1's tier: "lite" (5s pacing, 60K guard) & ai-cache dedup.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey, capText } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheHas, cacheSet, dopWordsArchivePath } from "./lib/ai-cache.mjs";
import { hasDeepgramKey, transcribeUrlWithDeepgram, transcribeBufferWithDeepgram } from "./lib/deepgram.mjs";

const execFileAsync = promisify(execFile);
const ROOT = process.env.MEDIA_ROOT ? path.resolve(process.env.MEDIA_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.MEDIA_DATA_DIR ? path.resolve(process.env.MEDIA_DATA_DIR) : path.join(ROOT, "data");
export const MAX_TRANSCRIPT_CHARS = 18000;
export const MIN_TRANSCRIPT_CHARS = 120;
export const MIN_SHOW_NOTES_CHARS = 400;
export const MIN_DESCRIPTION_CHARS = 300;
export const DEFAULT_TRANSCRIBE_LIMIT = 4;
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

const SPONSOR_LINE_RE = /\b(?:sponsored\s+by|brought\s+to\s+you\s+by|promo\s+code|use\s+code\s+[A-Z0-9]{3,}|discount\s+code|patreon\.com|apple\.co|spotify\.com|subscribe\s+on\s+apple|rate\s+and\s+review|follow\s+us\s+on|support\s+this\s+podcast|learn\s+more\s+about\s+your\s+ad\s+choices|megaphone\.fm\/adchoices|acast\.com\/privacy|squarespace\.com|betterhelp\.com|athleticgreens|ag1)\b/i;

/** Strip HTML and podcast sponsor/ad/promo boilerplate from RSS <content:encoded> or <description> */
export function stripSponsorBoilerplate(raw) {
  const plain = String(raw || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\r/g, "");

  const kept = plain
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 20 && !SPONSOR_LINE_RE.test(line));

  return kept.join("\n").trim();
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

/** Attempt to fetch YouTube English captions directly from watch page captionTracks. */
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
 * Whole descriptions of YouTube videos, by video id. The feed keeps only the first 240 characters.
 * channels: config/gather.json youtube; a video of one of them is looked up in that channel's own feed (its last 15).
 * The others need the Data API (key: YOUTUBE_API_KEY; one unit of the free 10,000 a day for 50 videos).
 */
export async function fetchVideoDescriptions(videos, { channels = [], apiKey = "", fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  const out = new Map(), idOf = (v) => extractYouTubeId(v.vidUrl || v.u), byFeed = new Map(channels.filter((c) => c.channelId).map((c) => [c.id, c.channelId]));
  const get = async (u) => { try { const r = await fetchImpl(u, { signal: AbortSignal.timeout(timeoutMs) }); return r.ok ? await r.text() : ""; } catch { return ""; } };
  for (const ch of new Set(videos.map((v) => byFeed.get(v.f)).filter(Boolean))) {
    const xml = await get("https://www.youtube.com/feeds/videos.xml?channel_id=" + ch);
    for (const e of xml.split("<entry>").slice(1)) {
      const id = /<yt:videoId>([\w-]{11})</.exec(e)?.[1], d = /<media:description[^>]*>([\s\S]*?)<\/media:description>/.exec(e)?.[1];
      if (id && d) out.set(id, d);
    }
  }
  if (apiKey) {
    const ids = [...new Set(videos.map(idOf).filter((id) => id && !out.has(id)))];
    for (let i = 0; i < ids.length; i += 50) {
      const txt = await get(`https://www.googleapis.com/youtube/v3/videos?part=snippet&fields=items(id,snippet/description)&id=${ids.slice(i, i + 50).join(",")}&key=${encodeURIComponent(apiKey)}`);
      if (!txt) break;
      try { for (const it of JSON.parse(txt).items || []) if (it.snippet?.description) out.set(it.id, it.snippet.description); } catch { break; }
    }
  }
  return out;
}

/** Fetch an existing <podcast:transcript> URL (VTT/SRT/TXT/JSON). */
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

/** Extract audio-only binary from a YouTube URL via yt-dlp on the Actions runner; temp files are deleted before returning */
export async function extractYouTubeAudio(ytUrl, { maxBytes = 45 * 1024 * 1024 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dg-yt-"));
  const tpl = path.join(dir, "audio.%(ext)s");
  try {
    await execFileAsync(
      "yt-dlp",
      ["-f", "bestaudio[ext=m4a]/bestaudio", "--no-playlist", "--max-filesize", "45M", "-o", tpl, ytUrl],
      { timeout: 120000, maxBuffer: 4 * 1024 * 1024 }
    );
    const files = fs.readdirSync(dir).filter((f) => f.startsWith("audio."));
    if (!files.length) return null;
    const fp = path.join(dir, files[0]);
    const st = fs.statSync(fp);
    if (!st.size || st.size > maxBytes) return null;
    const ext = path.extname(fp).toLowerCase();
    const contentType = ext === ".m4a" || ext === ".mp4" ? "audio/mp4" : ext === ".webm" ? "audio/webm" : ext === ".opus" ? "audio/opus" : "audio/mpeg";
    return { buffer: fs.readFileSync(fp), contentType };
  } catch {
    return null;
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

const SYSTEM_PROMPT = [
  "You are a senior cinematography editor for The DoP Gazette.",
  "Summarize the actual spoken/transcribed content (or substantial show notes) in English with strict technical craft focus.",
  "- `tldr`: 1-2 crisp sentences (max 220 characters) explaining the core visual/cinematography takeaway.",
  "- `keyPoints`: 3-5 concrete craft bullets covering lighting, lenses, camera movement, exposure/film stock, director collaboration, or DI/color workflow.",
  "- `gearMentioned`: ONLY cameras, lenses, lights, film stocks, or tools explicitly named in the source text. Return [] if none are named.",
  "- Never fabricate details not present in the source text.",
].join("\n");

async function summarizeText(kind, item, text, geminiFn, summarySource = "transcript") {
  if (!text || text.length < MIN_TRANSCRIPT_CHARS) return { ok: false, skipped: true, reason: "no_transcript" };
  const label = { show_notes: "Show notes", description: "The maker's description of the video (not a transcript: say only what it says)" }[summarySource] || "Transcript";
  const res = await geminiFn({
    tier: "lite",
    prompt: `${kind}: ${item.t || ""}\nFrom: ${item.s || ""}\n\n${label}:\n${capText(text, MAX_TRANSCRIPT_CHARS)}`,
    systemInstruction: SYSTEM_PROMPT,
    responseSchema: MEDIA_SUMMARY_SCHEMA,
    temperature: 0.15,
    maxOutputTokens: 2048,
  });
  if (!res.ok) return { ok: false, skipped: true, reason: res.reason || "failed" };
  const summary = normalizeMediaSummary(res.data, summarySource);
  return summary ? { ok: true, skipped: false, summary } : { ok: false, skipped: true, reason: "empty_summary" };
}

/**
 * Video funnel (Tier 1: YouTube captions → Tier 2: yt-dlp + Deepgram Nova-3 → Tier 3: the description).
 * Never summarizes from a title alone.
 */
export async function summarizeVideoItem(
  item,
  {
    fetchImpl = fetch,
    geminiFn = callGeminiJSON,
    transcriptFetcher = fetchYouTubeTranscript,
    canTranscribe = false,
    deepgramBufferFn = transcribeBufferWithDeepgram,
    audioExtractor = extractYouTubeAudio,
    description = "",
  } = {}
) {
  const ytUrl = canonicalYouTubeUrl(item?.vidUrl || item?.u || "");
  if (!ytUrl) return { ok: false, skipped: true, reason: "not_youtube" };

  // Tier 1: YouTube captions (0 API cost)
  const cap = await transcriptFetcher(ytUrl, { fetchImpl });
  if (cap && cap.length >= MIN_TRANSCRIPT_CHARS) {
    return summarizeText("Video", item, cap, geminiFn, "transcript");
  }

  // Tier 2: Deepgram Nova-3 via yt-dlp audio-only stream
  if (canTranscribe) {
    const audio = await audioExtractor(ytUrl);
    if (audio && audio.buffer && audio.buffer.length) {
      const dg = await deepgramBufferFn(audio.buffer, audio.contentType, { fetchImpl });
      if (dg.stopRun) return { ok: false, skipped: true, reason: dg.reason, deepgramStop: true };
      if (dg.ok && dg.text) {
        const res = await summarizeText("Video", item, dg.text, geminiFn, "transcript");
        if (res.ok) return { ...res, transcriptText: dg.text, transcribed: true };
        return { ...res, transcribed: true };
      }
    }
  }

  // Tier 3: the maker's description, when it says enough
  const desc = stripSponsorBoilerplate(description);
  if (desc.length >= MIN_DESCRIPTION_CHARS) return summarizeText("Video", item, desc, geminiFn, "description");

  return { ok: false, skipped: true, reason: "no_transcript" };
}

/**
 * Podcast 3-tier funnel:
 *   Tier 1: <podcast:transcript> (or YouTube captions for video podcasts)
 *   Tier 2: Deepgram Nova-3 (direct audio URL JSON { url } or yt-dlp for YouTube-hosted podcasts)
 *   Tier 3: Substantial show notes (>= 400 chars after sponsor stripping) -> summarySource: "show_notes"
 */
export async function summarizePodcastItem(
  item,
  {
    fetchImpl = fetch,
    geminiFn = callGeminiJSON,
    transcriptFetcher = fetchPodcastTranscript,
    ytTranscriptFetcher = fetchYouTubeTranscript,
    canTranscribe = false,
    deepgramUrlFn = transcribeUrlWithDeepgram,
    deepgramBufferFn = transcribeBufferWithDeepgram,
    audioExtractor = extractYouTubeAudio,
  } = {}
) {
  // Tier 1: Published <podcast:transcript>
  if (item?.transcriptUrl) {
    const tr = await transcriptFetcher(item.transcriptUrl, { fetchImpl });
    if (tr && tr.length >= MIN_TRANSCRIPT_CHARS) {
      return summarizeText("Podcast episode", item, tr, geminiFn, "transcript");
    }
  }

  // Tier 1b: YouTube captions if podcast episode is hosted on YouTube
  const ytUrl = canonicalYouTubeUrl(item?.vidUrl || item?.u || "");
  if (ytUrl) {
    const cap = await ytTranscriptFetcher(ytUrl, { fetchImpl });
    if (cap && cap.length >= MIN_TRANSCRIPT_CHARS) {
      return summarizeText("Podcast episode", item, cap, geminiFn, "transcript");
    }
  }

  // Tier 2: Deepgram Nova-3 (direct audio URL preferred — zero downloading)
  if (canTranscribe) {
    const audioUrl = String(item?.au || "").trim();
    if (/^https?:\/\//i.test(audioUrl)) {
      const dg = await deepgramUrlFn(audioUrl, { fetchImpl });
      if (dg.stopRun) return { ok: false, skipped: true, reason: dg.reason, deepgramStop: true };
      if (dg.ok && dg.text) {
        const res = await summarizeText("Podcast episode", item, dg.text, geminiFn, "transcript");
        if (res.ok) return { ...res, transcriptText: dg.text, transcribed: true };
        return { ...res, transcribed: true };
      }
    } else if (ytUrl) {
      const audio = await audioExtractor(ytUrl);
      if (audio && audio.buffer && audio.buffer.length) {
        const dg = await deepgramBufferFn(audio.buffer, audio.contentType, { fetchImpl });
        if (dg.stopRun) return { ok: false, skipped: true, reason: dg.reason, deepgramStop: true };
        if (dg.ok && dg.text) {
          const res = await summarizeText("Podcast episode", item, dg.text, geminiFn, "transcript");
          if (res.ok) return { ...res, transcriptText: dg.text, transcribed: true };
          return { ...res, transcribed: true };
        }
      }
    }
  }

  // Tier 3: Substantial show notes fallback (Podcasts only, >= 400 chars after sponsor stripping)
  let rawNotes = item?.contentEncoded || item?.notes || item?.description || item?.x || "";
  if (rawNotes.length >= 120 && rawNotes.length < MIN_SHOW_NOTES_CHARS && /^https?:\/\//i.test(String(item?.u || ""))) {
    try {
      const res = await fetchImpl(item.u, {
        headers: { "user-agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)", accept: "text/html,application/xhtml+xml" },
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const html = await res.text();
        const body = (html.match(/<(?:article|main)\b[^>]*>([\s\S]*?)<\/(?:article|main)>/i)?.[1] || html)
          .replace(/<(?:script|style|nav|header|footer|aside|noscript)\b[^>]*>[\s\S]*?<\/(?:script|style|nav|header|footer|aside|noscript)>/gi, " ");
        const extracted = body.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
        if (extracted.length > rawNotes.length) rawNotes = extracted;
      }
    } catch { /* keep truncated rawNotes */ }
  }
  const cleanNotes = stripSponsorBoilerplate(rawNotes);
  if (cleanNotes.length >= MIN_SHOW_NOTES_CHARS) {
    return summarizeText("Podcast episode", item, cleanNotes, geminiFn, "show_notes");
  }

  return { ok: false, skipped: true, reason: "no_transcript" };
}

function normPersonName(s) {
  return String(s || "")
    .replace(/^[a-z]{2}(?:-[A-Za-z]{2})?:/, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function buildWatchlistMatcher(watchlistData) {
  const allNames = new Set();
  const favNames = new Set();
  const fullPatterns = [];
  const entries = Array.isArray(watchlistData?.names) ? watchlistData.names : [];
  for (const w of entries) {
    if (!w || !w.name) continue;
    const isFav = Boolean(w.fav);
    const variants = [w.name, ...(Array.isArray(w.hints) ? w.hints : [])];
    for (const v of variants) {
      const k = normPersonName(v);
      if (!k) continue;
      allNames.add(k);
      if (isFav) favNames.add(k);
      if (k.includes(" ") && k.length >= 6) {
        fullPatterns.push({ k, isFav });
      }
    }
  }
  return { allNames, favNames, fullPatterns };
}

export function watchlistPriorityOf(item, matcher) {
  if (!item || !matcher || !matcher.allNames.size) return 0;
  const tagged = [
    ...(Array.isArray(item.n) ? item.n : []),
    item.canonicalDoP || "",
    item._dopName || "",
  ];
  let best = 0;
  for (const name of tagged) {
    const k = normPersonName(name);
    if (!k) continue;
    if (matcher.favNames.has(k)) return 2;
    if (matcher.allNames.has(k)) best = Math.max(best, 1);
  }
  if (best > 0) return best;
  const hay = ` ${normPersonName(`${item.t || ""} ${item.x || ""}`)} `;
  if (hay.length > 2) {
    for (const p of matcher.fullPatterns) {
      if (hay.includes(` ${p.k} `)) {
        if (p.isFav) return 2;
        best = Math.max(best, 1);
      }
    }
  }
  return best;
}

export function prioritizeWatchlistCandidates(list, matcher) {
  if (!Array.isArray(list) || !list.length || !matcher || !matcher.allNames.size) return list;
  return list
    .map((item, idx) => ({ item, idx, prio: watchlistPriorityOf(item, matcher) }))
    .sort((a, b) => b.prio - a.prio || a.idx - b.idx)
    .map((x) => x.item);
}

export async function runMediaSummarization({
  root = ROOT,
  dataDir = DATA_DIR,
  videoLimit = argNum("--video-limit", "MEDIA_VIDEO_LIMIT", 8),
  podcastLimit = argNum("--podcast-limit", "MEDIA_PODCAST_LIMIT", 4),
  transcribeLimit = argNum("--transcribe-limit", "MEDIA_TRANSCRIBE_LIMIT", DEFAULT_TRANSCRIBE_LIMIT),
  dryRun = process.argv.includes("--dry-run") || process.env.MEDIA_DRY_RUN === "true",
  fetchImpl = fetch,
  geminiFn = callGeminiJSON,
  transcriptFetcher = fetchYouTubeTranscript,
  podTranscriptFetcher = fetchPodcastTranscript,
  deepgramUrlFn = transcribeUrlWithDeepgram,
  deepgramBufferFn = transcribeBufferWithDeepgram,
  audioExtractor = extractYouTubeAudio,
  deepgramEnabled = hasDeepgramKey(),
  descriptionsFn = fetchVideoDescriptions,
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[summarize-media] GEMINI_API_KEY is not set; skipping media summarization cleanly.");
    return { skipped: true, reason: "missing_key", videosDone: 0, podcastsDone: 0, transcribedCount: 0 };
  }

  const summariesPath = path.join(dataDir, "media-summaries.json");
  const transcriptsDir = path.join(dataDir, "media-transcripts");
  const cachePath = path.join(dataDir, "ai-cache-media.json");
  const cache = loadAiCache(cachePath);

  const existing = readJson(summariesPath, null);
  const store = existing && typeof existing === "object" && existing.items && typeof existing.items === "object"
    ? existing
    : { v: 1, updatedAt: null, items: {} };

  const latest = readJson(path.join(dataDir, "feed", "latest.json"), []);
  const filmLatest = readJson(path.join(dataDir, "film", "latest.json"), []);
  const words = readJson(dopWordsArchivePath(dataDir), null);
  const watchlistData = readJson(path.join(dataDir, "watchlist.json"), null)
    || readJson(path.join(root, "data", "watchlist.json"), null);
  const wlMatcher = buildWatchlistMatcher(watchlistData);

  let pruned = 0;
  const videos = [];
  const podcasts = [];
  const seenKey = new Set();

  const pushCandidate = (item, dopName = "") => {
    if (!item || !item.u) return;
    const id = String(item.id || safeFileId(item.u));
    const urlKey = String(item.u).trim();
    if (seenKey.has(id) || seenKey.has(urlKey)) return;
    seenKey.add(id);
    seenKey.add(urlKey);
    const isYt = Boolean(extractYouTubeId(item.vidUrl || urlKey));
    const isPod = item.m === "a" || Boolean(item.au) || Boolean(item.transcriptUrl) || item.k === "Podcast";
    const entry = dopName ? { ...item, id, _dopName: dopName } : { ...item, id };
    if (isPod) podcasts.push(entry);
    else if (isYt && (item.m === "v" || !item.m)) videos.push(entry);
  };

  for (const x of [...(Array.isArray(latest) ? latest : []), ...(Array.isArray(filmLatest) ? filmLatest : [])]) {
    if (!x) continue;
    // A story the news desk turned down (an antiques podcast whose guest shares a cinematographer's name) gets no
    // takeaways, and loses those it had
    if (x.lane === "rejected" || x.aiLane === "rejected") { if (store.items[x.id]) { delete store.items[x.id]; pruned++; } continue; }
    if (!x.hid) pushCandidate(x);
  }
  if (words && words.people && typeof words.people === "object") {
    for (const [personName, person] of Object.entries(words.people)) {
      for (const w of person?.w || []) {
        if (w && w.u) pushCandidate(w, person?.name || personName);
      }
    }
  }

  // Strictly prioritize Watchlist DoP videos & podcasts (favourites first, then other Watchlist DoPs, then everyone else)
  const orderedVideos = prioritizeWatchlistCandidates(videos, wlMatcher);
  const orderedPodcasts = prioritizeWatchlistCandidates(podcasts, wlMatcher);

  const descriptions = await descriptionsFn(videos.filter((v) => !store.items[v.id]?.keyPoints?.length), {
    channels: readJson(path.join(root, "config", "gather.json"), {}).youtube || [], apiKey: process.env.YOUTUBE_API_KEY || "", fetchImpl,
  });
  const descOf = (v) => descriptions.get(extractYouTubeId(v.vidUrl || v.u)) || "";
  console.log(`[summarize-media] ${videos.length} videos, ${descriptions.size} descriptions read, ${videos.filter((v) => stripSponsorBoilerplate(descOf(v)).length >= MIN_DESCRIPTION_CHARS).length} long enough to summarize`);
  // Audio refused three times in a row is refused for the whole run: no more minutes are spent on it
  let audioMisses = 0;
  const extractor = async (u) => { if (audioMisses >= 3) return null; const a = await audioExtractor(u); audioMisses = a ? 0 : audioMisses + 1; if (audioMisses === 3) console.warn("[summarize-media] YouTube gives no audio to this server; not asked again in this run"); return a; };

  let videosDone = 0;
  let podcastsDone = 0;
  let transcribedCount = 0;
  let deepgramHalted = !deepgramEnabled;
  let skippedNoSource = 0;
  let videoAttempts = 0;
  let podcastAttempts = 0;
  const maxVideoAttempts = Math.max(videoLimit * 8, 16);
  const maxPodcastAttempts = Math.max(podcastLimit * 8, 16);
  const HARD_STOP_REASONS = new Set(["rate_limited", "quota_exhausted", "server_error", "timeout", "network_error", "missing_key", "api_error"]);

  const saveSummary = (item, summary, transcriptText = "") => {
    let transcriptId = "";
    let hasTranscript = false;
    if (transcriptText && !dryRun) {
      transcriptId = safeFileId(item.id);
      fs.mkdirSync(transcriptsDir, { recursive: true });
      fs.writeFileSync(
        path.join(transcriptsDir, `${transcriptId}.json`),
        JSON.stringify({
          id: item.id,
          u: item.u,
          t: item.t || "",
          s: item.s || "",
          source: "deepgram-nova-3",
          text: transcriptText,
          at: new Date(now).toISOString(),
        }, null, 2) + "\n",
        "utf8"
      );
      hasTranscript = true;
    } else if (transcriptText && dryRun) {
      transcriptId = safeFileId(item.id);
      hasTranscript = true;
    }
    store.items[item.id] = {
      tldr: summary.tldr,
      keyPoints: summary.keyPoints,
      gearMentioned: summary.gearMentioned,
      summarySource: summary.summarySource,
      hasTranscript,
      transcriptId,
      u: item.u,
      at: new Date(now).toISOString(),
    };
  };

  const processVideoList = async (list) => {
    for (const v of list) {
      if (videosDone >= videoLimit || videoAttempts >= maxVideoAttempts) break;
      if (store.items[v.id]?.keyPoints?.length) continue;
      const description = descOf(v);
      const h = contentHash({ u: v.vidUrl || v.u, t: v.t, ...(description ? { d: description.slice(0, 200) } : {}) });
      if (cacheHas(cache, `vid:${v.id}`, h, { ttlDays: 60, now })) continue;

      videoAttempts++;
      const canTranscribe = !deepgramHalted && transcribedCount < transcribeLimit;
      const r = await summarizeVideoItem(v, {
        fetchImpl,
        geminiFn,
        transcriptFetcher,
        canTranscribe,
        deepgramBufferFn,
        audioExtractor: extractor,
        description,
      });
      if (r.deepgramStop) {
        deepgramHalted = true;
        console.warn(`[summarize-media] Deepgram halted (${r.reason}); continuing with Tier 1/3 only.`);
      }
      if (r.transcribed) transcribedCount++;
      if (r.ok && r.summary) {
        saveSummary(v, r.summary, r.transcriptText || "");
        cacheSet(cache, `vid:${v.id}`, { ok: true, src: r.summary.summarySource, dg: Boolean(r.transcribed) }, h, now);
        videosDone++;
      } else {
        skippedNoSource++;
        if (HARD_STOP_REASONS.has(r.reason)) {
          console.warn(`[summarize-media] Stopping video pass early (${r.reason}) after ${videoAttempts} attempts.`);
          return false;
        }
        if (!r.deepgramStop) cacheSet(cache, `vid:${v.id}`, { ok: false, reason: r.reason }, h, now);
      }
    }
    return true;
  };

  const processPodcastList = async (list) => {
    for (const p of list) {
      if (podcastsDone >= podcastLimit || podcastAttempts >= maxPodcastAttempts) break;
      if (store.items[p.id]?.keyPoints?.length) continue;
      const h = contentHash({ u: p.u, au: p.au || "", tr: p.transcriptUrl || "", notes: (p.contentEncoded || p.x || "").slice(0, 200) });
      if (cacheHas(cache, `pod:${p.id}`, h, { ttlDays: 60, now })) continue;

      podcastAttempts++;
      const canTranscribe = !deepgramHalted && transcribedCount < transcribeLimit;
      const r = await summarizePodcastItem(p, {
        fetchImpl,
        geminiFn,
        transcriptFetcher: podTranscriptFetcher,
        ytTranscriptFetcher: transcriptFetcher,
        canTranscribe,
        deepgramUrlFn,
        deepgramBufferFn,
        audioExtractor: extractor,
      });
      if (r.deepgramStop) {
        deepgramHalted = true;
        console.warn(`[summarize-media] Deepgram halted (${r.reason}); continuing with Tier 1/3 only.`);
      }
      if (r.transcribed) transcribedCount++;
      if (r.ok && r.summary) {
        saveSummary(p, r.summary, r.transcriptText || "");
        cacheSet(cache, `pod:${p.id}`, { ok: true, src: r.summary.summarySource, dg: Boolean(r.transcribed) }, h, now);
        podcastsDone++;
      } else {
        skippedNoSource++;
        if (HARD_STOP_REASONS.has(r.reason)) {
          console.warn(`[summarize-media] Stopping podcast pass early (${r.reason}) after ${podcastAttempts} attempts.`);
          return false;
        }
        if (!r.deepgramStop) cacheSet(cache, `pod:${p.id}`, { ok: false, reason: r.reason }, h, now);
      }
    }
    return true;
  };

  // Pass 1: Watchlist DoP videos & podcasts (favourites first, then all Watchlist DoPs)
  // Pass 2: Non-Watchlist videos & podcasts only after Watchlist candidates are processed
  const wlVideos = orderedVideos.filter((v) => watchlistPriorityOf(v, wlMatcher) > 0);
  const otherVideos = orderedVideos.filter((v) => watchlistPriorityOf(v, wlMatcher) === 0);
  const wlPodcasts = orderedPodcasts.filter((p) => watchlistPriorityOf(p, wlMatcher) > 0);
  const otherPodcasts = orderedPodcasts.filter((p) => watchlistPriorityOf(p, wlMatcher) === 0);

  // Within each group the videos that can be summarized come first, so the tries are not spent on those that cannot
  const canDo = (list) => [...list].sort((a, b) => (stripSponsorBoilerplate(descOf(b)).length >= MIN_DESCRIPTION_CHARS) - (stripSponsorBoilerplate(descOf(a)).length >= MIN_DESCRIPTION_CHARS));
  const vidOk = await processVideoList(canDo(wlVideos));
  const podOk = await processPodcastList(wlPodcasts);
  if (vidOk) await processVideoList(canDo(otherVideos));
  if (podOk) await processPodcastList(otherPodcasts);

  if (!dryRun && (videosDone > 0 || podcastsDone > 0 || pruned > 0 || Object.keys(cache.entries || {}).length > 0)) {
    store.updatedAt = new Date(now).toISOString();
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(summariesPath, JSON.stringify(store, null, 2) + "\n", "utf8");
    saveAiCache(cachePath, cache, { maxEntries: 6000, ttlDays: 180, now });
  }

  console.log(`[summarize-media] Done: videos=${videosDone}/${videoLimit}, podcasts=${podcastsDone}/${podcastLimit}, deepgram=${transcribedCount}/${transcribeLimit}, skipped=${skippedNoSource}${dryRun ? " (dry-run)" : ""}`);
  return { skipped: false, videosDone, podcastsDone, transcribedCount, skippedNoSource };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runMediaSummarization();
}
