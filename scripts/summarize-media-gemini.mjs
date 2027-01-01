#!/usr/bin/env node
// Podcast & Video Transcript + Craft Summary Pipeline:
//   Podcasts (.mp3/.m4a):
//     - Tier 1 (0 API cost): <podcast:transcript> from RSS.
//     - Tier 2 (Deepgram Nova-3, when DEEPGRAM_API_KEY is set, capped at --transcribe-limit 4/run):
//       Direct RSS audio URL JSON { url } -> diarized transcript saved to data/media-transcripts/<id>.json.
//     - Tier 3: Strip sponsor/ad boilerplate from RSS show notes; if >= 400 chars remain -> summarySource: "show_notes".
//   YouTube Videos & YouTube-hosted Podcasts:
//     - Cloud-safe primary (CI): Apify batched YouTube transcript provider (APIFY_API_TOKEN, default farovin~youtube-transcripts),
//       cached permanently in data/media-transcripts/<id>.json + ai-cache (including no_captions). No yt-dlp on Actions.
//     - Local dev fallback (!GITHUB_ACTIONS && !APIFY_API_TOKEN): direct YouTube watch-page captionTracks.
//     - Description fallback: maker's description (>= 300 chars) -> summarySource: "description".
// Never summarizes from a title alone. Keeps Wave 1's tier: "lite" (5s pacing, 18K/60K guard) & ai-cache dedup.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey, capText } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheHas, cacheSet, dopWordsArchivePath } from "./lib/ai-cache.mjs";
import { hasDeepgramKey, transcribeUrlWithDeepgram } from "./lib/deepgram.mjs";
import { hasApifyToken, fetchYouTubeTranscriptsViaApify } from "./lib/apify.mjs";

const ROOT = process.env.MEDIA_ROOT ? path.resolve(process.env.MEDIA_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.MEDIA_DATA_DIR ? path.resolve(process.env.MEDIA_DATA_DIR) : path.join(ROOT, "data");
export const MAX_TRANSCRIPT_CHARS = 18000;
export const MIN_TRANSCRIPT_CHARS = 120;
export const MIN_SHOW_NOTES_CHARS = 400;
export const MIN_DESCRIPTION_CHARS = 300;
export const DEFAULT_TRANSCRIBE_LIMIT = 4;
export const MAX_VIDEO_LIMIT = 25; // a catch-up run started by hand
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
export async function fetchYouTubeTranscript(url, { fetchImpl = fetch, timeoutMs = 15000, env = process.env } = {}) {
  if (onActions(env)) return "";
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

/** YouTube turns GitHub's servers away; that is its decision, so on Actions it is not asked for captions at all */
export const onActions = (env = process.env) => env.GITHUB_ACTIONS === "true";

const SYSTEM_PROMPT = [
  "You are a senior cinematography editor for The DoP Gazette.",
  "Summarize the actual spoken/transcribed content (or substantial show notes) in English with strict technical craft focus.",
  "- `tldr`: 1-2 crisp sentences (max 220 characters) explaining the core visual/cinematography takeaway.",
  "- `keyPoints`: 3-5 concrete craft bullets covering lighting, lenses, camera movement, exposure/film stock, director collaboration, or DI/color workflow.",
  "- `gearMentioned`: ONLY cameras, lenses, lights, film stocks, or tools explicitly named in the source text. Return [] if none are named.",
  "- Prioritize scene-specific technique breakdowns: visual intent, practical method and resulting image, only where the speaker explains them.",
  "- Never fabricate details not present in the source text.",
].join("\n");

export async function summarizeText(kind, item, text, geminiFn, summarySource = "transcript") {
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
 * Video funnel:
 *   1) Cloud-safe Apify transcript (when pre-fetched via APIFY_API_TOKEN)
 *   2) Direct YouTube captions (local dev fallback only, skipped when GITHUB_ACTIONS=true)
 *   3) Substantial maker description (>= 300 chars)
 * Never summarizes from a title alone.
 */
export async function summarizeVideoItem(
  item,
  {
    fetchImpl = fetch,
    geminiFn = callGeminiJSON,
    transcriptFetcher = fetchYouTubeTranscript,
    description = "",
    apifyTranscript = "",
    env = process.env,
  } = {}
) {
  const ytUrl = canonicalYouTubeUrl(item?.vidUrl || item?.u || "");
  if (!ytUrl) return { ok: false, skipped: true, reason: "not_youtube" };

  // Priority 1: Cloud-safe Apify YouTube transcript
  if (apifyTranscript && apifyTranscript.length >= MIN_TRANSCRIPT_CHARS) {
    const res = await summarizeText("Video", item, apifyTranscript, geminiFn, "transcript");
    if (res.ok) return { ...res, transcriptText: apifyTranscript, transcriptSource: "apify-youtube-transcripts" };
    return res;
  }

  // Priority 2: Direct YouTube captions (local dev fallback only; real scraper is strictly blocked on GitHub Actions)
  if (!onActions(env) || transcriptFetcher !== fetchYouTubeTranscript) {
    const cap = await transcriptFetcher(ytUrl, { fetchImpl, env });
    if (cap && cap.length >= MIN_TRANSCRIPT_CHARS) {
      return { ...await summarizeText("Video", item, cap, geminiFn, "transcript"), transcriptText: cap, transcriptSource: "youtube-captions" };
    }
  }

  // Priority 3: The maker's description, when it says enough
  const desc = stripSponsorBoilerplate(description);
  if (desc.length >= MIN_DESCRIPTION_CHARS) return summarizeText("Video", item, desc, geminiFn, "description");

  return { ok: false, skipped: true, reason: "no_transcript" };
}

/**
 * Podcast 3-tier funnel:
 *   Tier 1: <podcast:transcript> (or Apify / local YouTube captions for YouTube-hosted podcasts)
 *   Tier 2: Deepgram Nova-3 strictly for direct RSS podcast audio URLs (.mp3/.m4a)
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
    apifyTranscript = "",
    env = process.env,
  } = {}
) {
  // Tier 1: Published <podcast:transcript>
  if (item?.transcriptUrl) {
    const tr = await transcriptFetcher(item.transcriptUrl, { fetchImpl });
    if (tr && tr.length >= MIN_TRANSCRIPT_CHARS) {
      return { ...await summarizeText("Podcast episode", item, tr, geminiFn, "transcript"), transcriptText: tr, transcriptSource: "rss" };
    }
  }

  // Tier 1b: YouTube transcript if podcast episode is hosted on YouTube (Apify in CI, direct captions locally)
  const ytUrl = canonicalYouTubeUrl(item?.vidUrl || item?.u || "");
  if (ytUrl) {
    if (apifyTranscript && apifyTranscript.length >= MIN_TRANSCRIPT_CHARS) {
      const res = await summarizeText("Podcast episode", item, apifyTranscript, geminiFn, "transcript");
      if (res.ok) return { ...res, transcriptText: apifyTranscript, transcriptSource: "apify-youtube-transcripts" };
      return res;
    }
    if (!onActions(env) || ytTranscriptFetcher !== fetchYouTubeTranscript) {
      const cap = await ytTranscriptFetcher(ytUrl, { fetchImpl, env });
      if (cap && cap.length >= MIN_TRANSCRIPT_CHARS) {
        return { ...await summarizeText("Podcast episode", item, cap, geminiFn, "transcript"), transcriptText: cap, transcriptSource: "youtube-captions" };
      }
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

export function buildWatchlistMatcher(watchlistData, awards = {}) {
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
  const nominees = new Set();
  for (const event of awards?.festivals || []) {
    if (event.media === "TV") continue;
    for (const c of event.cats || []) {
      if (!/^(nominees|nominated)$/i.test(c.stage)) continue;
      if (!c.cine && !/cinematography|director of photography/i.test(c.a)) continue;
      if (/short|student|series|television|\btv\b|music video/i.test(c.a)) continue;
      for (const row of c.n || []) {
        const title = normPersonName(row.t);
        if (title) nominees.add(title);
      }
    }
  }
  return { allNames, favNames, fullPatterns, nominees };
}

export function watchlistPriorityOf(item, matcher) {
  if (!item || !matcher || !matcher.allNames.size) return 0;
  const tagged = [
    ...(Array.isArray(item.n) ? item.n : []),
    item.canonicalDoP || "",
    item._dopName || "",
    ...(matcher.byUrl?.get(item.u) || []),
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

// Keep the archive's DoP link even when the same URL appears first in the feed.
export function linkArchivePeople(matcher, people) {
  matcher.byUrl = new Map();
  for (const [slug, person] of Object.entries(people || {})) {
    for (const x of person.w || []) {
      if (!x.u) continue;
      if (!matcher.byUrl.has(x.u)) matcher.byUrl.set(x.u, []);
      matcher.byUrl.get(x.u).push(person.name || slug);
    }
  }
  return matcher;
}

export function mediaExclusion(feed) {
  const rejected = new Set();
  const key = x => extractYouTubeId(x.vidUrl || x.u) || x.u;
  for (const x of feed) {
    if (x && (x.lane === "rejected" || x.aiLane === "rejected")) rejected.add(key(x));
  }
  return x => !x || x.hid || x.lane === "rejected" || x.aiLane === "rejected" ||
    rejected.has(key(x)) || /\b(showreel|demo reel|cinematography reel|official trailer|official teaser)\b/i.test(x.t || "") ||
    (/\b(now playing|get tickets|in theaters now)\b/i.test(x.t || "") &&
     !/\b(cinematograph\w*|lighting|lens|camera|breakdown)\b/i.test(x.t || ""));
}

export function mediaPriority(x, matcher) {
  const wl = watchlistPriorityOf(x, matcher);
  const title = " " + normPersonName(x.t) + " ";
  const text = title + normPersonName(x.x);
  const craft = /\b(lighting|lenses|lens|optics|camera movement|camera placement|blocking|framing|composition|exposure|film stock|color grading|colour grading|cinematography|negative fill|handheld|anamorphic|shot design|long take|day for night)\b/.test(text);
  const breakdown = /\b(lighting breakdown|shot breakdown|scene lighting|shooting in black and white|shooting stop motion|filming in black and white|lighting for night|camera movement breakdown|how (?:we|they|i) (?:shot|lit|filmed)|cinematography breakdown|shot by shot)\b/.test(title) || craft && /\b(breakdown|breaks? down|explained|explains|analysis|techniques?|setup|case study|how|why|behind the scenes|masterclass|shot by shot|lighting diagram)\b/.test(text);
  const nominated = [...(matcher?.nominees || [])].some(film =>
    normPersonName(x.mk) === film || normPersonName(x.filmTitle) === film || normPersonName(x.film) === film ||
    (title.includes(" " + film + " ") && (film.includes(" ") ||
      (film.length >= 5 && craft) || String(x.t).split(/['"‘’“”]/).some(part => normPersonName(part) === film))));
  // Each additional match outranks any single criterion. Favourites break Watchlist ties.
  return (wl ? 8 : 0) + (wl === 2 ? 1 : 0) + (nominated ? 6 : 0) + (breakdown ? 4 : 0);
}

export function prioritizeWatchlistCandidates(list, matcher) {
  if (!Array.isArray(list) || !list.length) return list;
  return list.map(item => ({item, score:mediaPriority(item, matcher), date:Date.parse(item.p) || 0}))
    .sort((a,b) => b.score-a.score || b.date-a.date)
    .map(row => row.item);
}

export async function runMediaSummarization({
  root = ROOT,
  dataDir = DATA_DIR,
  videoLimit = Math.min(MAX_VIDEO_LIMIT, argNum("--video-limit", "MEDIA_VIDEO_LIMIT", 8)),
  podcastLimit = argNum("--podcast-limit", "MEDIA_PODCAST_LIMIT", 4),
  transcribeLimit = argNum("--transcribe-limit", "MEDIA_TRANSCRIBE_LIMIT", DEFAULT_TRANSCRIBE_LIMIT),
  dryRun = process.argv.includes("--dry-run") || process.env.MEDIA_DRY_RUN === "true",
  fetchImpl = fetch,
  geminiFn = callGeminiJSON,
  transcriptFetcher = fetchYouTubeTranscript,
  podTranscriptFetcher = fetchPodcastTranscript,
  deepgramUrlFn = transcribeUrlWithDeepgram,
  deepgramEnabled = hasDeepgramKey(),
  apifyBatchFn = fetchYouTubeTranscriptsViaApify,
  env = process.env,
  apifyEnabled = hasApifyToken(env),
  descriptionsFn = fetchVideoDescriptions,
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[summarize-media] GEMINI_API_KEY is not set; skipping media summarization cleanly.");
    return { skipped: true, reason: "missing_key", videosDone: 0, podcastsDone: 0, transcribedCount: 0, apifyFetched: 0 };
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
  const wlMatcher = linkArchivePeople(buildWatchlistMatcher(watchlistData, readJson(path.join(dataDir, "festivals.json"), {})), words?.people);

  let pruned = 0;
  const videos = [];
  const podcasts = [];
  const seenKey = new Set();

  const excluded = mediaExclusion([].concat(latest || [], filmLatest || []));
  const pushCandidate = (item, dopName = "") => {
    if (excluded(item) || !item.u) return;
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

  // Rank both queues before allocating any provider slots.
  const orderedVideos = prioritizeWatchlistCandidates(videos, wlMatcher);
  const orderedPodcasts = prioritizeWatchlistCandidates(podcasts, wlMatcher);

  const descriptions = await descriptionsFn(videos.filter((v) => !store.items[v.id]?.keyPoints?.length), {
    channels: readJson(path.join(root, "config", "gather.json"), {}).youtube || [], apiKey: env.YOUTUBE_API_KEY || "", fetchImpl,
  });
  const descOf = (v) => descriptions.get(extractYouTubeId(v.vidUrl || v.u)) || "";

  // Single batched Apify YouTube transcript request for pending Watchlist-prioritized videos & YT-hosted podcasts
  const apifyTranscripts = new Map();
  const apifyNoCaptions = new Set();
  let apifyHaltedReason = "";
  if (apifyEnabled && (videoLimit > 0 || podcastLimit > 0)) {
    const batchUrls = [];
    const seenYt = new Set();
    const queueYt = (item, cap) => {
      if (batchUrls.length >= cap) return;
      if (store.items[item.id]?.keyPoints?.length) return;
      const ytUrl = canonicalYouTubeUrl(item.vidUrl || item.u);
      const ytId = extractYouTubeId(ytUrl);
      if (!ytId || seenYt.has(ytId)) return;
      // Permanent zero-rebill cache for captionless videos
      if (cacheHas(cache, `apify:${ytId}`, ytId, { ttlDays: 3650, now })) return;
      seenYt.add(ytId);
      batchUrls.push(ytUrl);
    };
    const vidCap = Math.max(0, videoLimit);
    for (const v of orderedVideos) {
      const description = descOf(v);
      const h = contentHash({ u: v.vidUrl || v.u, t: v.t, ...(description ? { d: description.slice(0, 200) } : {}) });
      if (cacheHas(cache, `vid:${v.id}`, h, { ttlDays: 60, now })) continue;
      queueYt(v, vidCap);
    }
    const totalCap = batchUrls.length + Math.max(0, podcastLimit);
    for (const p of orderedPodcasts) {
      if (p.transcriptUrl || p.au) continue;
      const h = contentHash({ u: p.u, au: p.au || "", tr: p.transcriptUrl || "", notes: (p.contentEncoded || p.x || "").slice(0, 200) });
      if (cacheHas(cache, `pod:${p.id}`, h, { ttlDays: 60, now })) continue;
      queueYt(p, totalCap);
    }

    if (batchUrls.length) {
      const apRes = await apifyBatchFn(batchUrls, { fetchImpl });
      if (apRes?.ok) {
        for (const [ytId, text] of apRes.transcripts || []) apifyTranscripts.set(ytId, text);
        for (const ytId of apRes.noCaptions || []) {
          apifyNoCaptions.add(ytId);
          cacheSet(cache, `apify:${ytId}`, { ok: false, reason: "no_captions" }, ytId, now);
        }
        console.log(`[summarize-media] Apify batch: requested=${batchUrls.length}, fetched=${apifyTranscripts.size}, no_captions=${apifyNoCaptions.size}`);
      } else if (apRes?.stopRun) {
        apifyHaltedReason = apRes.reason || "error";
        console.warn(`[summarize-media] Apify halted (${apifyHaltedReason}, status=${apRes.status || 0}); continuing with remaining sources & podcasts.`);
      }
    }
  }

  console.log(`[summarize-media] ${videos.length} videos, ${apifyTranscripts.size} Apify transcripts, ${descriptions.size} descriptions read`);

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

  const saveSummary = (item, summary, transcriptText = "", transcriptSource = "deepgram-nova-3") => {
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
          source: transcriptSource,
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
      const ytId = extractYouTubeId(v.vidUrl || v.u);
      const apifyText = ytId ? (apifyTranscripts.get(ytId) || "") : "";
      const description = descOf(v);
      const h = contentHash({ u: v.vidUrl || v.u, t: v.t, ...(description ? { d: description.slice(0, 200) } : {}) });
      if (!apifyText && cacheHas(cache, `vid:${v.id}`, h, { ttlDays: 60, now })) continue;

      videoAttempts++;
      const r = await summarizeVideoItem(v, {
        fetchImpl,
        geminiFn,
        transcriptFetcher,
        description,
        apifyTranscript: apifyText,
        env,
      });
      if (r.ok && r.summary) {
        saveSummary(v, r.summary, r.transcriptText || "", r.transcriptSource || "apify-youtube-transcripts");
        cacheSet(cache, `vid:${v.id}`, { ok: true, src: r.summary.summarySource, apify: Boolean(r.transcriptText) }, h, now);
        videosDone++;
      } else {
        skippedNoSource++;
        if (HARD_STOP_REASONS.has(r.reason)) {
          console.warn(`[summarize-media] Stopping video pass early (${r.reason}) after ${videoAttempts} attempts.`);
          return false;
        }
        const reason = apifyNoCaptions.has(ytId) ? "no_captions" : r.reason;
        cacheSet(cache, `vid:${v.id}`, { ok: false, reason }, h, now);
      }
    }
    return true;
  };

  const processPodcastList = async (list) => {
    for (const p of list) {
      if (podcastsDone >= podcastLimit || podcastAttempts >= maxPodcastAttempts) break;
      if (store.items[p.id]?.keyPoints?.length) continue;
      const ytId = extractYouTubeId(p.vidUrl || p.u);
      const apifyText = ytId ? (apifyTranscripts.get(ytId) || "") : "";
      const h = contentHash({ u: p.u, au: p.au || "", tr: p.transcriptUrl || "", notes: (p.contentEncoded || p.x || "").slice(0, 200) });
      if (!apifyText && cacheHas(cache, `pod:${p.id}`, h, { ttlDays: 60, now })) continue;

      podcastAttempts++;
      const canTranscribe = !deepgramHalted && transcribedCount < transcribeLimit;
      const r = await summarizePodcastItem(p, {
        fetchImpl,
        geminiFn,
        transcriptFetcher: podTranscriptFetcher,
        ytTranscriptFetcher: transcriptFetcher,
        canTranscribe,
        deepgramUrlFn,
        apifyTranscript: apifyText,
        env,
      });
      if (r.deepgramStop) {
        deepgramHalted = true;
        console.warn(`[summarize-media] Deepgram halted (${r.reason}); continuing with Tier 1/3 only.`);
      }
      if (r.transcribed) transcribedCount++;
      if (r.ok && r.summary) {
        saveSummary(p, r.summary, r.transcriptText || "", r.transcriptSource || "deepgram-nova-3");
        cacheSet(cache, `pod:${p.id}`, { ok: true, src: r.summary.summarySource, dg: Boolean(r.transcribed), apify: r.transcriptSource === "apify-youtube-transcripts" }, h, now);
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

  // Preserve the same order for transcription and Gemini, including when quotas run out.
  await processVideoList(orderedVideos);
  await processPodcastList(orderedPodcasts);

  if (!dryRun && (videosDone > 0 || podcastsDone > 0 || pruned > 0 || apifyNoCaptions.size > 0 || Object.keys(cache.entries || {}).length > 0)) {
    store.updatedAt = new Date(now).toISOString();
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(summariesPath, JSON.stringify(store, null, 2) + "\n", "utf8");
    saveAiCache(cachePath, cache, { maxEntries: 6000, ttlDays: 180, now });
  }

  console.log(`[summarize-media] Done: videos=${videosDone}/${videoLimit}, podcasts=${podcastsDone}/${podcastLimit}, apify=${apifyTranscripts.size}, deepgram=${transcribedCount}/${transcribeLimit}, skipped=${skippedNoSource}${dryRun ? " (dry-run)" : ""}`);
  return { skipped: false, videosDone, podcastsDone, transcribedCount, apifyFetched: apifyTranscripts.size, apifyHaltedReason, skippedNoSource };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runMediaSummarization();
}
