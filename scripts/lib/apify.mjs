// Apify YouTube Transcript client for cloud-safe YouTube caption extraction on GitHub Actions.
// Zero external dependencies (Node 22+ native fetch). Sends all pending YouTube URLs in a single
// batched POST to /v2/acts/{actorId}/run-sync-get-dataset-items using Authorization: Bearer header
// (never in the URL query string). Handles 401/402/429/timeouts gracefully without failing runs.

export const DEFAULT_APIFY_YT_ACTOR = "farovin~youtube-transcripts";
export const APIFY_MIN_TRANSCRIPT_CHARS = 120;

export function getApifyToken(env = process.env) {
  return String(env?.APIFY_API_TOKEN || "").trim();
}

export function hasApifyToken(env = process.env) {
  return Boolean(getApifyToken(env));
}

export function getApifyActor(env = process.env) {
  return String(env?.APIFY_YT_TRANSCRIPT_ACTOR || DEFAULT_APIFY_YT_ACTOR).trim() || DEFAULT_APIFY_YT_ACTOR;
}

export function buildApifyEndpoint(actorId = getApifyActor()) {
  const clean = String(actorId || DEFAULT_APIFY_YT_ACTOR).trim() || DEFAULT_APIFY_YT_ACTOR;
  return `https://api.apify.com/v2/acts/${encodeURIComponent(clean)}/run-sync-get-dataset-items`;
}

export function extractApifyVideoId(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = /(?:[?&]v=|youtu\.be\/|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/.exec(s);
  return m ? m[1] : "";
}

function fmtSec(sec) {
  const n = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const s = n % 60;
  const pad = (x) => (x < 10 ? `0${x}` : String(x));
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function cleanText(raw) {
  return String(raw || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Defensively extract clean transcript text from an Apify dataset item.
 * Supports plain text/transcript strings and timestamped segment/caption arrays.
 */
export function extractApifyTranscriptText(item) {
  if (!item || typeof item !== "object") return "";
  if (item.error && !item.text && !item.transcript && !item.segments && !item.captions) return "";

  // 1. Plain string fields
  for (const key of ["text", "transcript", "fullText", "captionText", "captions"]) {
    if (typeof item[key] === "string" && item[key].trim()) {
      return cleanText(item[key]);
    }
  }

  // 2. Segment / caption arrays: [{ text, start/offset/startMs }]
  const arr = [item.transcript, item.segments, item.captions, item.subtitles, item.lines]
    .find((v) => Array.isArray(v) && v.length > 0);
  if (!arr) return "";

  const blocks = [];
  let curStart = null;
  let curParts = [];
  const flush = () => {
    const joined = cleanText(curParts.join(" "));
    if (!joined) return;
    blocks.push(curStart != null ? `[${fmtSec(curStart)}] ${joined}` : joined);
    curParts = [];
  };

  for (const seg of arr) {
    if (typeof seg === "string") {
      const t = cleanText(seg);
      if (t) curParts.push(t);
      continue;
    }
    if (!seg || typeof seg !== "object") continue;
    const t = cleanText(seg.text ?? seg.content ?? seg.caption ?? "");
    if (!t) continue;
    const rawStart = seg.start ?? seg.offset ?? (seg.startMs != null ? Number(seg.startMs) / 1000 : null);
    const sec = rawStart != null && Number.isFinite(Number(rawStart)) ? Number(rawStart) : null;
    if (curStart === null) curStart = sec;
    // Group segments into ~45-second readable paragraphs
    if (sec != null && curStart != null && sec - curStart >= 45 && curParts.length > 0) {
      flush();
      curStart = sec;
    }
    curParts.push(t);
  }
  flush();
  return blocks.join("\n\n").trim();
}

/**
 * Fetch transcripts for a batch of YouTube URLs via a single synchronous Apify actor run.
 * Returns { ok, stopRun, reason, status, transcripts: Map<ytId, text>, noCaptions: Set<ytId> }.
 */
export async function fetchYouTubeTranscriptsViaApify(
  urls,
  {
    apiToken = getApifyToken(),
    actorId = getApifyActor(),
    fetchImpl = fetch,
    timeoutMs = 180000,
  } = {}
) {
  const transcripts = new Map();
  const noCaptions = new Set();
  const token = String(apiToken || "").trim();
  if (!token) {
    return { ok: false, stopRun: false, skipped: true, reason: "missing_token", status: 0, transcripts, noCaptions };
  }

  const reqById = new Map();
  for (const u of Array.isArray(urls) ? urls : []) {
    const ytId = extractApifyVideoId(u);
    if (ytId && !reqById.has(ytId)) {
      reqById.set(ytId, `https://www.youtube.com/watch?v=${ytId}`);
    }
  }
  const uniqueUrls = [...reqById.values()];
  if (!uniqueUrls.length) {
    return { ok: true, stopRun: false, skipped: true, reason: "empty_batch", status: 200, transcripts, noCaptions };
  }

  const endpoint = buildApifyEndpoint(actorId);
  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        videos: uniqueUrls,
        outputFormats: ["text"],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 401 || res.status === 403) {
      return { ok: false, stopRun: true, reason: "unauthorized", status: res.status, transcripts, noCaptions };
    }
    if (res.status === 402) {
      return { ok: false, stopRun: true, reason: "credit_exhausted", status: 402, transcripts, noCaptions };
    }
    if (res.status === 429) {
      return { ok: false, stopRun: true, reason: "rate_limited", status: 429, transcripts, noCaptions };
    }
    if (!res.ok) {
      return { ok: false, stopRun: true, reason: `http_${res.status}`, status: res.status, transcripts, noCaptions };
    }

    const payload = await res.json();
    const items = Array.isArray(payload) ? payload : (Array.isArray(payload?.items) ? payload.items : []);

    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      let ytId = extractApifyVideoId(
        item.videoId || item.video_id || item.url || item.videoUrl || item.sourceUrl || item.inputUrl || item.id || ""
      );
      if (!ytId && uniqueUrls.length === 1 && items.length === 1) {
        ytId = [...reqById.keys()][0];
      }
      if (!ytId || !reqById.has(ytId)) continue;
      const text = extractApifyTranscriptText(item);
      if (text.length >= APIFY_MIN_TRANSCRIPT_CHARS) {
        transcripts.set(ytId, text);
      } else {
        noCaptions.add(ytId);
      }
    }

    // Any requested video omitted from a successful dataset response has no captions available
    for (const ytId of reqById.keys()) {
      if (!transcripts.has(ytId)) noCaptions.add(ytId);
    }

    return { ok: true, stopRun: false, reason: "ok", status: res.status, transcripts, noCaptions };
  } catch (err) {
    const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError" || /timeout|aborted/i.test(String(err?.message || ""));
    return {
      ok: false,
      stopRun: true,
      reason: isTimeout ? "timeout" : "network_error",
      status: 0,
      transcripts,
      noCaptions,
    };
  }
}
