// Shared Deepgram Nova-3 pre-recorded transcription helper (Node.js 22+ native fetch, zero dependencies).
// Supports direct audio URL transcription (Podcasts) and binary buffer upload (yt-dlp YouTube audio),
// with speaker diarization, paragraphs, punctuation, and cinematography domain keyterms.

export const DEEPGRAM_KEYTERMS = [
  "ARRI",
  "Alexa",
  "Cooke",
  "Panavision",
  "Anamorphic",
  "Kodak",
  "Deakins",
  "Lubezki",
  "Hoytema",
  "Chivo",
  "HMI",
  "DI",
  "LUT",
  "T-stop",
];

export function hasDeepgramKey() {
  return Boolean(String(process.env.DEEPGRAM_API_KEY || "").trim());
}

export function buildDeepgramUrl({
  endpoint = "https://api.deepgram.com/v1/listen",
  model = "nova-3",
  keyterms = DEEPGRAM_KEYTERMS,
} = {}) {
  const u = new URL(endpoint);
  u.searchParams.set("model", model);
  u.searchParams.set("smart_format", "true");
  u.searchParams.set("diarize", "true");
  u.searchParams.set("paragraphs", "true");
  u.searchParams.set("punctuate", "true");
  for (const term of Array.isArray(keyterms) ? keyterms : []) {
    const clean = String(term || "").trim();
    if (clean) u.searchParams.append("keyterm", clean);
  }
  return u.toString();
}

export function formatTimestamp(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const p2 = (n) => (n < 10 ? "0" + n : String(n));
  return h > 0 ? `${h}:${p2(m)}:${p2(r)}` : `${p2(m)}:${p2(r)}`;
}

/**
 * Format Deepgram Nova-3 response into clean speaker-diarized transcript with timestamps.
 * Output lines look like: `[00:12] Speaker 0: We shot on ARRI Alexa 35 with Cooke Anamorphics.`
 */
export function formatDiarizedTranscript(payload) {
  const alt = payload?.results?.channels?.[0]?.alternatives?.[0];
  if (!alt) return { text: "", turns: [], speakerCount: 0 };

  const turns = [];
  const speakers = new Set();
  const paragraphs = alt?.paragraphs?.paragraphs;

  if (Array.isArray(paragraphs) && paragraphs.length) {
    for (const p of paragraphs) {
      const spk = Number.isInteger(p?.speaker) ? p.speaker : 0;
      speakers.add(spk);
      const start = Number(p?.start ?? p?.sentences?.[0]?.start ?? 0);
      const body = Array.isArray(p?.sentences)
        ? p.sentences.map((x) => String(x?.text || "").trim()).filter(Boolean).join(" ")
        : String(p?.text || "").trim();
      if (!body) continue;
      turns.push({ speaker: spk, start, text: body });
    }
  } else if (Array.isArray(payload?.results?.utterances) && payload.results.utterances.length) {
    for (const u of payload.results.utterances) {
      const spk = Number.isInteger(u?.speaker) ? u.speaker : 0;
      speakers.add(spk);
      const body = String(u?.transcript || "").trim();
      if (!body) continue;
      turns.push({ speaker: spk, start: Number(u?.start || 0), text: body });
    }
  } else if (typeof alt.transcript === "string" && alt.transcript.trim()) {
    turns.push({ speaker: 0, start: 0, text: alt.transcript.trim() });
    speakers.add(0);
  }

  const lines = turns.map((t) => `[${formatTimestamp(t.start)}] Speaker ${t.speaker}: ${t.text}`);
  return { text: lines.join("\n"), turns, speakerCount: speakers.size };
}

async function callDeepgram({ body, contentType, apiKey, fetchImpl = fetch, timeoutMs = 150000, keyterms = DEEPGRAM_KEYTERMS }) {
  const key = String(apiKey ?? process.env.DEEPGRAM_API_KEY ?? "").trim();
  if (!key) return { ok: false, skipped: true, reason: "missing_deepgram_key", status: 0, stopRun: false };

  const url = buildDeepgramUrl({ keyterms });
  const ac = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Token ${key}`,
        "Content-Type": contentType,
      },
      body,
      ...(ac ? { signal: ac.signal } : {}),
    });

    if (res.status === 402) {
      return { ok: false, skipped: true, reason: "deepgram_credit_exhausted", status: 402, stopRun: true };
    }
    if (res.status === 429) {
      return { ok: false, skipped: true, reason: "deepgram_rate_limited", status: 429, stopRun: true };
    }
    if (!res.ok) {
      return { ok: false, skipped: true, reason: `deepgram_http_${res.status}`, status: res.status, stopRun: false };
    }
    const payload = await res.json();
    const formatted = formatDiarizedTranscript(payload);
    if (!formatted.text || formatted.text.length < 120) {
      return { ok: false, skipped: true, reason: "deepgram_empty_transcript", status: res.status, stopRun: false };
    }
    return {
      ok: true,
      skipped: false,
      status: res.status,
      text: formatted.text,
      turns: formatted.turns,
      speakerCount: formatted.speakerCount,
    };
  } catch (e) {
    const isAbort = e && (e.name === "AbortError" || e.name === "TimeoutError");
    return {
      ok: false,
      skipped: true,
      reason: isAbort ? "deepgram_timeout" : "deepgram_network_error",
      status: 0,
      stopRun: false,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Transcribe a direct podcast audio URL (.mp3 / .m4a) via Deepgram Nova-3 without local downloading */
export async function transcribeUrlWithDeepgram(audioUrl, opts = {}) {
  const u = String(audioUrl || "").trim();
  if (!/^https?:\/\//i.test(u)) {
    return { ok: false, skipped: true, reason: "invalid_audio_url", status: 0, stopRun: false };
  }
  return callDeepgram({
    body: JSON.stringify({ url: u }),
    contentType: "application/json",
    ...opts,
  });
}

/** Transcribe a raw audio buffer (e.g. extracted via yt-dlp for captionless YouTube videos) via Deepgram Nova-3 */
export async function transcribeBufferWithDeepgram(buffer, contentType = "audio/mpeg", opts = {}) {
  if (!buffer || !buffer.length) {
    return { ok: false, skipped: true, reason: "empty_audio_buffer", status: 0, stopRun: false };
  }
  return callDeepgram({
    body: buffer,
    contentType: contentType || "audio/mpeg",
    ...opts,
  });
}
