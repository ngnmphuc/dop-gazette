#!/usr/bin/env node
// Podcast & Video Transcript + Summarization pipeline via Gemini API.
// Source priority (NEVER summarizes from title alone):
//   Videos (YouTube):
//     1) Fetch captions/transcript if available -> summarySource: "transcript"
//     2) Fall back to Gemini native YouTube URL input (fileData.fileUri) -> summarySource: "youtube"
//     3) Skip cleanly if neither works.
//   Podcasts:
//     1) Use existing <podcast:transcript> URL if present -> summarySource: "transcript"
//     2) Download MP3 (strict cap <= 80 MB), upload via Gemini File API, generate transcript + summary,
//        and ALWAYS delete remote file in finally -> summarySource: "audio"
//     3) Skip cleanly if unavailable or too large.
// Stores compact summaries in data/media-summaries.json and full transcripts in data/media-transcripts/<id>.json.
// Exits cleanly (code 0) if GEMINI_API_KEY is unset or nothing new needs processing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey, withGeminiUploadedFile } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheHas, cacheSet, dopWordsArchivePath } from "./lib/ai-cache.mjs";

const ROOT = process.env.MEDIA_ROOT ? path.resolve(process.env.MEDIA_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.MEDIA_DATA_DIR ? path.resolve(process.env.MEDIA_DATA_DIR) : path.join(ROOT, "data");
export const MAX_AUDIO_BYTES = 80 * 1024 * 1024; // 80 MB strict cap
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
      description: "3-6 concrete cinematography craft bullets (lighting, lenses, camera movement, director collaboration, DI/workflow).",
    },
    gearMentioned: {
      type: "ARRAY",
      items: { type: "STRING" },
      description: "Explicitly named cameras, lenses, lights, film stocks, or grip/workflow tools. Empty array if none mentioned.",
    },
    transcript: {
      type: "STRING",
      description: "Cleaned, readable segmented transcript with speaker labels and timestamps (e.g. [00:00] Host: ...) when generated from audio or video; empty string if summarizing an existing transcript.",
    },
  },
  required: ["tldr", "keyPoints", "gearMentioned", "transcript"],
};

export function normalizeMediaSummary(raw, summarySource, existingTranscript = "") {
  if (!raw || typeof raw !== "object") return null;
  const tldr = String(raw.tldr || "").replace(/\s+/g, " ").trim().slice(0, 220);
  const keyPoints = [...new Set(
    (Array.isArray(raw.keyPoints) ? raw.keyPoints : [])
      .map((s) => String(s || "").replace(/\s+/g, " ").trim())
      .filter((s) => s.length >= 12)
  )].slice(0, 6);
  const gearMentioned = [...new Set(
    (Array.isArray(raw.gearMentioned) ? raw.gearMentioned : [])
      .map((s) => String(s || "").replace(/\s+/g, " ").trim())
      .filter((s) => s.length >= 2 && s.length <= 80)
  )].slice(0, 12);
  if (!tldr || keyPoints.length < 1) return null;
  const generatedTranscript = String(raw.transcript || "").trim();
  const transcript = generatedTranscript.length >= MIN_TRANSCRIPT_CHARS
    ? generatedTranscript.slice(0, 120000)
    : (existingTranscript && existingTranscript.length >= MIN_TRANSCRIPT_CHARS ? existingTranscript.slice(0, 120000) : "");
  return {
    tldr,
    keyPoints,
    gearMentioned,
    summarySource,
    transcript,
  };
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

/**
 * Download podcast audio up to MAX_AUDIO_BYTES (80 MB). Skips cleanly if larger or non-audio.
 */
export async function downloadAudioBounded(audioUrl, { fetchImpl = fetch, maxBytes = MAX_AUDIO_BYTES, timeoutMs = 60000 } = {}) {
  if (!/^https?:\/\//i.test(String(audioUrl || ""))) return { ok: false, reason: "invalid_url" };
  try {
    const res = await fetchImpl(audioUrl, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    const lenHeader = Number(res.headers?.get?.("content-length") || 0);
    if (Number.isFinite(lenHeader) && lenHeader > maxBytes) {
      try { await res.body?.cancel?.(); } catch {}
      return { ok: false, reason: "too_large", bytes: lenHeader };
    }
    const contentType = String(res.headers?.get?.("content-type") || "audio/mpeg").split(";")[0].trim() || "audio/mpeg";
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            return { ok: false, reason: "too_large", bytes: total };
          }
          chunks.push(value);
        }
      }
      if (!total) return { ok: false, reason: "empty_audio" };
      const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      return { ok: true, buffer, mimeType: contentType, bytes: total };
    }
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) return { ok: false, reason: "too_large", bytes: ab.byteLength };
    if (!ab.byteLength) return { ok: false, reason: "empty_audio" };
    return { ok: true, buffer: Buffer.from(ab), mimeType: contentType, bytes: ab.byteLength };
  } catch (err) {
    return { ok: false, reason: "network_error", error: String(err?.message || err).slice(0, 160) };
  }
}

const SYSTEM_PROMPT = [
  "You are a senior cinematography editor for The DoP Gazette.",
  "Summarize the actual spoken/transcribed content in English with strict technical craft focus.",
  "- `tldr`: 1-2 crisp sentences (max 220 characters) explaining the core visual/cinematography takeaway.",
  "- `keyPoints`: 3-6 concrete craft bullets covering lighting, lenses, camera movement, exposure/film stock, director collaboration, or DI/color workflow.",
  "- `gearMentioned`: ONLY cameras, lenses, lights, film stocks, or tools explicitly named in the audio/video/transcript. Return [] if none are named.",
  "- `transcript`: When working directly from audio or video (not a text transcript), produce a clean, readable segmented transcript with timestamps and speaker labels (e.g., [00:00] Host: ...). When summarizing an already-supplied text transcript, return \"\".",
  "- Never fabricate details not present in the source media or transcript.",
].join("\n");

/**
 * Summarize a single Video item following strict source priority.
 * Never summarizes from title alone.
 */
export async function summarizeVideoItem(item, {
  fetchImpl = fetch,
  geminiFn = callGeminiJSON,
  transcriptFetcher = fetchYouTubeTranscript,
} = {}) {
  const ytUrl = canonicalYouTubeUrl(item?.u || "");
  if (!ytUrl) return { ok: false, skipped: true, reason: "not_youtube" };

  // 1) Try captions/transcript first
  const captionText = await transcriptFetcher(ytUrl, { fetchImpl });
  if (captionText && captionText.length >= MIN_TRANSCRIPT_CHARS) {
    const res = await geminiFn({
      prompt: `Video title: ${item.t || ""}\nChannel: ${item.s || ""}\n\nTranscript:\n${captionText.slice(0, 28000)}`,
      systemInstruction: SYSTEM_PROMPT,
      responseSchema: MEDIA_SUMMARY_SCHEMA,
      temperature: 0.15,
      maxOutputTokens: 2048,
    });
    if (res.ok) {
      const norm = normalizeMediaSummary(res.data, "transcript", captionText);
      if (norm) return { ok: true, skipped: false, summary: norm };
    }
  }

  // 2) Fall back to Gemini native YouTube URL input (fileData.fileUri)
  const ytRes = await geminiFn({
    youtubeUrl: ytUrl,
    prompt: `Analyze this cinematography video ("${item.t || ""}" from ${item.s || "YouTube"}) and produce the JSON summary and cleaned segmented transcript.`,
    systemInstruction: SYSTEM_PROMPT,
    responseSchema: MEDIA_SUMMARY_SCHEMA,
    temperature: 0.15,
    maxOutputTokens: 8192,
    timeoutMs: 90000,
  });
  if (ytRes.ok) {
    const norm = normalizeMediaSummary(ytRes.data, "youtube");
    if (norm) return { ok: true, skipped: false, summary: norm };
  }

  // 3) Neither worked -> skip cleanly (NEVER summarize from title alone)
  return { ok: false, skipped: true, reason: ytRes.reason || "no_video_source" };
}

/**
 * Summarize a single Podcast item following strict source priority.
 * Never summarizes from title alone.
 */
export async function summarizePodcastItem(item, {
  fetchImpl = fetch,
  geminiFn = callGeminiJSON,
  transcriptFetcher = fetchPodcastTranscript,
  audioDownloader = downloadAudioBounded,
  withUploadedFileFn = withGeminiUploadedFile,
  apiKey,
} = {}) {
  // 1) Existing <podcast:transcript> if present
  if (item?.transcriptUrl) {
    const trText = await transcriptFetcher(item.transcriptUrl, { fetchImpl });
    if (trText && trText.length >= MIN_TRANSCRIPT_CHARS) {
      const res = await geminiFn({
        prompt: `Podcast episode: ${item.t || ""}\nShow: ${item.s || ""}\n\nTranscript:\n${trText.slice(0, 32000)}`,
        systemInstruction: SYSTEM_PROMPT,
        responseSchema: MEDIA_SUMMARY_SCHEMA,
        temperature: 0.15,
        maxOutputTokens: 2048,
      });
      if (res.ok) {
        const norm = normalizeMediaSummary(res.data, "transcript", trText);
        if (norm) return { ok: true, skipped: false, summary: norm };
      }
    }
  }

  // 2) Download MP3 (cap <= 80 MB), upload via Gemini File API, generate transcript + summary, ALWAYS delete in finally
  if (!item?.au || !/^https?:\/\//i.test(String(item.au))) {
    return { ok: false, skipped: true, reason: "no_audio_or_transcript" };
  }
  const dl = await audioDownloader(item.au, { fetchImpl, maxBytes: MAX_AUDIO_BYTES });
  if (!dl.ok || !dl.buffer) {
    return { ok: false, skipped: true, reason: dl.reason || "audio_download_failed" };
  }

  const uploaded = await withUploadedFileFn(
    dl.buffer,
    { mimeType: dl.mimeType || "audio/mpeg", displayName: `${safeFileId(item.id)}.mp3`, fetchImpl, apiKey },
    async (file) => geminiFn({
      fileData: { fileUri: file.uri, mimeType: file.mimeType || dl.mimeType || "audio/mpeg" },
      prompt: `Listen to this cinematography podcast episode ("${item.t || ""}" on ${item.s || "Podcast"}) and produce the JSON summary (tldr, keyPoints, gearMentioned) and a clean segmented transcript with speaker labels and timestamps.`,
      systemInstruction: SYSTEM_PROMPT,
      responseSchema: MEDIA_SUMMARY_SCHEMA,
      temperature: 0.15,
      maxOutputTokens: 8192,
      timeoutMs: 120000,
    }),
  );

  if (uploaded.ok && uploaded.result?.ok) {
    const norm = normalizeMediaSummary(uploaded.result.data, "audio");
    if (norm) return { ok: true, skipped: false, summary: norm };
  }

  // 3) Neither worked -> skip cleanly (NEVER summarize from title alone)
  return { ok: false, skipped: true, reason: uploaded.result?.reason || uploaded.reason || "audio_summarize_failed" };
}

export async function runMediaSummarization({
  root = ROOT,
  dataDir = DATA_DIR,
  videoLimit = argNum("--video-limit", "MEDIA_VIDEO_LIMIT", 8),
  podcastLimit = argNum("--podcast-limit", "MEDIA_PODCAST_LIMIT", 4),
  dryRun = process.argv.includes("--dry-run") || process.env.MEDIA_DRY_RUN === "true",
  fetchImpl = fetch,
  geminiFn = callGeminiJSON,
  transcriptFetcher = fetchYouTubeTranscript,
  podTranscriptFetcher = fetchPodcastTranscript,
  audioDownloader = downloadAudioBounded,
  withUploadedFileFn = withGeminiUploadedFile,
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[summarize-media] GEMINI_API_KEY is not set; skipping media summarization cleanly.");
    return { skipped: true, reason: "missing_key", videosDone: 0, podcastsDone: 0, transcriptsWritten: 0 };
  }

  const summariesPath = path.join(dataDir, "media-summaries.json");
  const transcriptsDir = path.join(dataDir, "media-transcripts");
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
  let transcriptsWritten = 0;
  let skippedNoSource = 0;
  let videoAttempts = 0;
  let podcastAttempts = 0;
  const maxVideoAttempts = Math.max(videoLimit * 3, videoLimit > 0 ? 4 : 0);
  const maxPodcastAttempts = Math.max(podcastLimit * 3, podcastLimit > 0 ? 4 : 0);
  const HARD_STOP_REASONS = new Set(["rate_limited", "missing_key", "api_error"]);

  const saveSummary = (item, summary) => {
    const fid = safeFileId(item.id);
    const hasTranscript = Boolean(summary.transcript && summary.transcript.length >= MIN_TRANSCRIPT_CHARS);
    store.items[item.id] = {
      tldr: summary.tldr,
      keyPoints: summary.keyPoints,
      gearMentioned: summary.gearMentioned,
      summarySource: summary.summarySource,
      hasTranscript,
      transcriptId: hasTranscript ? fid : "",
      u: item.u,
      at: new Date(now).toISOString(),
    };
    if (hasTranscript && !dryRun) {
      fs.mkdirSync(transcriptsDir, { recursive: true });
      fs.writeFileSync(
        path.join(transcriptsDir, `${fid}.json`),
        JSON.stringify({
          v: 1,
          id: item.id,
          t: item.t || "",
          s: item.s || "",
          summarySource: summary.summarySource,
          text: summary.transcript,
          at: new Date(now).toISOString(),
        }) + "\n",
        "utf8",
      );
      transcriptsWritten++;
    }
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
    if (podcastsDone >= podcastLimit || podcastAttempts >= maxPodcastAttempts) break;
    if (store.items[p.id]?.keyPoints?.length) continue;
    const h = contentHash({ u: p.u, au: p.au || "", tr: p.transcriptUrl || "" });
    if (cacheHas(cache, `pod:${p.id}`, h, { ttlDays: 60, now })) continue;

    podcastAttempts++;
    const r = await summarizePodcastItem(p, {
      fetchImpl,
      geminiFn,
      transcriptFetcher: podTranscriptFetcher,
      audioDownloader,
      withUploadedFileFn,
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

  console.log(`[summarize-media] Done: videos=${videosDone}/${videoLimit}, podcasts=${podcastsDone}/${podcastLimit}, transcripts=${transcriptsWritten}, skipped=${skippedNoSource}${dryRun ? " (dry-run)" : ""}`);
  return { skipped: false, videosDone, podcastsDone, transcriptsWritten, skippedNoSource };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runMediaSummarization();
}
