// Shared Gemini API client (Node.js 22+ native fetch, zero dependencies).
// Supports Structured Outputs (responseMimeType: "application/json" + responseSchema),
// Google Search Grounding (searchGrounding: true -> tools: [{ google_search: {} }] with automatic
// HTTP 400 fallback when combined with responseSchema), exponential backoff on 429/5xx,
// strict timeouts, and graceful fallback when GEMINI_API_KEY is absent.
// Never log or expose GEMINI_API_KEY; always pass it via x-goog-api-key header.

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
// 27 Dec 2026: Google answers 404 for gemini-2.5-flash on new accounts ("no longer available to new users … use
// models/gemini-3.5-flash-lite"). A model that answers 404 is not asked again in the same process; the fallback is.
export const FALLBACK_GEMINI_MODEL = "gemini-3.5-flash-lite";
const RETIRED = new Set();
export const usableModel = (m) => (RETIRED.has(m) ? String(process.env.GEMINI_FALLBACK_MODEL || FALLBACK_GEMINI_MODEL).trim() : m);
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_FILES_BASE = "https://generativelanguage.googleapis.com/v1beta";
const GEMINI_UPLOAD_BASE = "https://generativelanguage.googleapis.com/upload/v1beta/files";

export function getGeminiKey(override) {
  return String(override ?? process.env.GEMINI_API_KEY ?? "").trim();
}

export function hasGeminiKey(override) {
  return getGeminiKey(override).length > 0;
}

export function getGeminiModel(override) {
  const m = String(override || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
  return m || DEFAULT_GEMINI_MODEL;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripJsonFence(text) {
  const s = String(text || "").trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(s);
  if (fenced) return fenced[1].trim();
  // Fallback: extract first top-level JSON object or array when model adds prose around JSON
  const objStart = s.indexOf("{");
  const arrStart = s.indexOf("[");
  const start = objStart >= 0 && (arrStart < 0 || objStart < arrStart) ? objStart : arrStart;
  if (start > 0) {
    const endChar = s[start] === "{" ? "}" : "]";
    const end = s.lastIndexOf(endChar);
    if (end > start) return s.slice(start, end + 1).trim();
  }
  return s;
}

function retryDelayMs(attempt, retryAfterHeader) {
  const ra = Number(retryAfterHeader);
  if (Number.isFinite(ra) && ra > 0 && ra <= 30) return Math.round(ra * 1000);
  const base = Math.min(16000, 1000 * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * 400);
  return base + jitter;
}

export function extractGroundingSources(payload) {
  const chunks = payload?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set();
  const out = [];
  for (const ch of chunks) {
    const u = String(ch?.web?.uri || ch?.retrievedContext?.uri || "").trim();
    const title = String(ch?.web?.title || ch?.retrievedContext?.title || "").trim();
    if (!/^https?:\/\//i.test(u) || seen.has(u)) continue;
    seen.add(u);
    out.push({ uri: u, title });
  }
  return out;
}

export function buildUserParts({ prompt, youtubeUrl = "", fileData = null, extraParts = [] } = {}) {
  const parts = [];
  if (youtubeUrl && /^https?:\/\//i.test(String(youtubeUrl).trim())) {
    parts.push({ fileData: { fileUri: String(youtubeUrl).trim() } });
  }
  if (fileData && fileData.fileUri) {
    parts.push({
      fileData: {
        fileUri: String(fileData.fileUri),
        ...(fileData.mimeType ? { mimeType: String(fileData.mimeType) } : {}),
      },
    });
  }
  if (Array.isArray(extraParts)) {
    for (const p of extraParts) if (p && typeof p === "object") parts.push(p);
  }
  parts.push({ text: String(prompt || "") });
  return parts;
}

async function requestGemini({
  prompt,
  youtubeUrl = "",
  fileData = null,
  extraParts = [],
  systemInstruction = "",
  responseMimeType = "application/json",
  responseSchema = null,
  searchGrounding = false,
  model = getGeminiModel(),
  temperature = 0.2,
  maxOutputTokens = 4096,
  timeoutMs = 45000,
  maxRetries = 3,
  fetchImpl = fetch,
  apiKey,
  quiet = false,
}) {
  const key = getGeminiKey(apiKey);
  if (!key) {
    return {
      ok: false, skipped: true, reason: "missing_key", status: 0,
      error: "GEMINI_API_KEY is not set", data: null, text: "",
      groundingSources: [], usage: null, model,
    };
  }

  model = usableModel(model);
  let endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
  const userParts = buildUserParts({ prompt, youtubeUrl, fileData, extraParts });
  const buildBody = (useSchema) => {
    const sysText = !useSchema && searchGrounding && responseMimeType === "application/json"
      ? [systemInstruction, "CRITICAL: Return ONLY a valid JSON object matching the requested schema. Do not include markdown commentary."].filter(Boolean).join("\n")
      : String(systemInstruction || "");
    return {
      contents: [{ role: "user", parts: userParts }],
      generationConfig: {
        temperature,
        maxOutputTokens,
        ...(useSchema && responseMimeType ? { responseMimeType } : (!searchGrounding && responseMimeType ? { responseMimeType } : {})),
        ...(useSchema && responseSchema ? { responseSchema } : {}),
      },
      ...(searchGrounding ? { tools: [{ google_search: {} }] } : {}),
      ...(sysText ? { systemInstruction: { parts: [{ text: sysText }] } } : {}),
    };
  };

  let useSchema = Boolean(responseSchema);
  let fellBackFromSchema = false;
  const started = Date.now();
  let lastErr = {
    ok: false, skipped: false, reason: "network_error", status: 0,
    error: "unknown error", data: null, text: "", groundingSources: [], usage: null, model,
  };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": key,
        },
        body: JSON.stringify(buildBody(useSchema)),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const isTimeout = err && (err.name === "TimeoutError" || err.name === "AbortError");
      lastErr = {
        ok: false, skipped: false, reason: isTimeout ? "timeout" : "network_error",
        status: 0, error: String(err?.message || err).slice(0, 200),
        data: null, text: "", groundingSources: [], usage: null, model,
      };
      if (attempt < maxRetries) {
        await sleep(retryDelayMs(attempt, null));
        continue;
      }
      return lastErr;
    }

    const rawText = await res.text().catch(() => "");

    // Automatic fallback: some Gemini models/endpoints reject google_search + responseSchema with HTTP 400.
    // Retry immediately with google_search + strict JSON instructions (no responseSchema) + local JS validation.
    if (res.status === 400 && searchGrounding && useSchema && !fellBackFromSchema) {
      useSchema = false;
      fellBackFromSchema = true;
      attempt--; // do not consume a retry slot for schema fallback
      continue;
    }

    // The model is gone for this account: once with the fallback model, without using up a retry
    if (res.status === 404 && !RETIRED.has(model) && /no longer available|not found|not supported/i.test(rawText)) {
      RETIRED.add(model);
      const next = usableModel(model);
      if (next && next !== model) {
        if (!quiet) console.warn(`[gemini] ${model} is not available to this account; using ${next}`);
        model = next;
        endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
        attempt--;
        continue;
      }
    }

    if (res.status === 429 || (res.status >= 500 && res.status <= 599)) {
      lastErr = {
        ok: false, skipped: false, reason: res.status === 429 ? "rate_limited" : "server_error",
        status: res.status, error: `HTTP ${res.status}`,
        data: null, text: "", groundingSources: [], usage: null, model,
      };
      if (attempt < maxRetries) {
        await sleep(retryDelayMs(attempt, res.headers?.get?.("retry-after")));
        continue;
      }
      return lastErr;
    }

    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const parsedErr = JSON.parse(rawText);
        if (parsedErr?.error?.message) msg = `HTTP ${res.status}: ${String(parsedErr.error.message).slice(0, 180)}`;
      } catch {}
      return {
        ok: false, skipped: false, reason: "api_error", status: res.status,
        error: msg, data: null, text: "", groundingSources: [], usage: null, model,
      };
    }

    let payload;
    try {
      payload = JSON.parse(rawText);
    } catch {
      return {
        ok: false, skipped: false, reason: "invalid_envelope", status: res.status,
        error: "Gemini returned non-JSON response envelope", data: null, text: "",
        groundingSources: [], usage: null, model,
      };
    }

    const parts = payload?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p) => (typeof p?.text === "string" ? p.text : "")).join("").trim();
    const groundingSources = extractGroundingSources(payload);
    const usage = payload?.usageMetadata
      ? {
          promptTokens: Number(payload.usageMetadata.promptTokenCount || 0),
          outputTokens: Number(payload.usageMetadata.candidatesTokenCount || 0),
          totalTokens: Number(payload.usageMetadata.totalTokenCount || 0),
        }
      : null;
    const ms = Date.now() - started;

    if (!text) {
      const finish = payload?.candidates?.[0]?.finishReason || payload?.promptFeedback?.blockReason || "empty";
      return {
        ok: false, skipped: false, reason: "empty_output", status: res.status,
        error: `Empty Gemini output (${finish})`, data: null, text: "",
        groundingSources, usage, model, ms,
      };
    }

    if (!quiet) {
      const tok = usage ? `in=${usage.promptTokens} out=${usage.outputTokens}` : "tokens=n/a";
      const gInfo = searchGrounding ? ` sources=${groundingSources.length}` : "";
      console.log(`[gemini] model=${model} ${tok}${gInfo} ms=${ms}`);
    }

    if (responseMimeType === "application/json") {
      try {
        const data = JSON.parse(stripJsonFence(text));
        return {
          ok: true, skipped: false, reason: "ok", status: res.status, error: "",
          data, text, groundingSources, fellBackFromSchema, usage, model, ms,
        };
      } catch (err) {
        return {
          ok: false, skipped: false, reason: "invalid_json", status: res.status,
          error: "Gemini JSON parse failed: " + String(err?.message || err).slice(0, 120),
          data: null, text, groundingSources, fellBackFromSchema, usage, model, ms,
        };
      }
    }

    return {
      ok: true, skipped: false, reason: "ok", status: res.status, error: "",
      data: null, text, groundingSources, fellBackFromSchema, usage, model, ms,
    };
  }

  return lastErr;
}

export async function callGeminiJSON(opts) {
  return requestGemini({ ...opts, responseMimeType: "application/json" });
}

export async function callGeminiText(opts) {
  return requestGemini({ ...opts, responseMimeType: "text/plain", responseSchema: null });
}

/**
 * Upload a binary buffer (e.g., podcast MP3) via the Gemini File API resumable upload protocol.
 * Never logs GEMINI_API_KEY; authenticates strictly via x-goog-api-key header.
 */
export async function uploadGeminiFile(buffer, {
  mimeType = "audio/mpeg",
  displayName = "media.mp3",
  apiKey,
  fetchImpl = fetch,
  timeoutMs = 120000,
} = {}) {
  const key = getGeminiKey(apiKey);
  if (!key) return { ok: false, skipped: true, reason: "missing_key", error: "GEMINI_API_KEY is not set", file: null };
  const bytes = buffer instanceof Uint8Array ? buffer : Buffer.from(buffer || []);
  if (!bytes.byteLength) return { ok: false, skipped: false, reason: "empty_buffer", error: "Empty file buffer", file: null };

  // Step 1: initiate resumable upload
  let initRes;
  try {
    initRes = await fetchImpl(GEMINI_UPLOAD_BASE, {
      method: "POST",
      headers: {
        "x-goog-api-key": key,
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength),
        "X-Goog-Upload-Header-Content-Type": mimeType,
        "content-type": "application/json",
      },
      body: JSON.stringify({ file: { display_name: String(displayName || "media").slice(0, 120) } }),
      signal: AbortSignal.timeout(Math.min(30000, timeoutMs)),
    });
  } catch (err) {
    return { ok: false, skipped: false, reason: "network_error", error: String(err?.message || err).slice(0, 200), file: null };
  }
  if (!initRes.ok) {
    return { ok: false, skipped: false, reason: "upload_init_failed", status: initRes.status, error: `HTTP ${initRes.status}`, file: null };
  }
  const uploadUrl = initRes.headers?.get?.("x-goog-upload-url") || initRes.headers?.get?.("X-Goog-Upload-URL") || "";
  if (!uploadUrl) {
    return { ok: false, skipped: false, reason: "missing_upload_url", error: "Missing x-goog-upload-url header", file: null };
  }

  // Step 2: upload bytes and finalize
  let upRes;
  try {
    upRes = await fetchImpl(uploadUrl, {
      method: "POST",
      headers: {
        "Content-Length": String(bytes.byteLength),
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize",
      },
      body: bytes,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    return { ok: false, skipped: false, reason: "network_error", error: String(err?.message || err).slice(0, 200), file: null };
  }
  const rawText = await upRes.text().catch(() => "");
  if (!upRes.ok) {
    return { ok: false, skipped: false, reason: "upload_failed", status: upRes.status, error: `HTTP ${upRes.status}`, file: null };
  }
  let parsed;
  try { parsed = JSON.parse(rawText); } catch { parsed = null; }
  const file = parsed?.file || parsed;
  if (!file?.name || !file?.uri) {
    return { ok: false, skipped: false, reason: "invalid_upload_response", error: "Missing file name/uri", file: null };
  }
  return {
    ok: true,
    skipped: false,
    reason: "ok",
    file: {
      name: String(file.name),
      uri: String(file.uri),
      mimeType: String(file.mimeType || mimeType),
      state: String(file.state || "PROCESSING"),
    },
  };
}

/**
 * Poll GET /v1beta/{fileName} until state === "ACTIVE" (or fails on "FAILED"/timeout).
 */
export async function waitForGeminiFileActive(fileName, {
  apiKey,
  fetchImpl = fetch,
  pollMs = 2000,
  maxWaitMs = 120000,
  timeoutMs = 15000,
} = {}) {
  const key = getGeminiKey(apiKey);
  if (!key) return { ok: false, skipped: true, reason: "missing_key", error: "GEMINI_API_KEY is not set", file: null };
  const cleanName = String(fileName || "").replace(/^\/+/, "");
  if (!cleanName) return { ok: false, skipped: false, reason: "invalid_name", error: "Missing file name", file: null };
  const endpoint = `${GEMINI_FILES_BASE}/${cleanName}`;
  const deadline = Date.now() + maxWaitMs;

  while (true) {
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: "GET",
        headers: { "x-goog-api-key": key },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      return { ok: false, skipped: false, reason: "network_error", error: String(err?.message || err).slice(0, 200), file: null };
    }
    if (!res.ok) {
      return { ok: false, skipped: false, reason: "poll_failed", status: res.status, error: `HTTP ${res.status}`, file: null };
    }
    const raw = await res.text().catch(() => "");
    let info;
    try { info = JSON.parse(raw); } catch { info = null; }
    const file = info?.file || info;
    const state = String(file?.state || "").toUpperCase();
    if (state === "ACTIVE") {
      return {
        ok: true,
        reason: "ok",
        file: {
          name: String(file.name || cleanName),
          uri: String(file.uri || ""),
          mimeType: String(file.mimeType || ""),
          state: "ACTIVE",
        },
      };
    }
    if (state === "FAILED") {
      return { ok: false, reason: "processing_failed", error: String(file?.error?.message || "File processing failed"), file };
    }
    if (Date.now() >= deadline) {
      return { ok: false, reason: "poll_timeout", error: `File remained ${state || "PROCESSING"} after ${maxWaitMs}ms`, file };
    }
    if (pollMs > 0) await sleep(pollMs);
  }
}

/**
 * Delete an uploaded remote file (DELETE /v1beta/{fileName}).
 */
export async function deleteGeminiFile(fileName, {
  apiKey,
  fetchImpl = fetch,
  timeoutMs = 15000,
} = {}) {
  const key = getGeminiKey(apiKey);
  const cleanName = String(fileName || "").replace(/^\/+/, "");
  if (!key || !cleanName) return { ok: false, reason: "missing_args" };
  try {
    const res = await fetchImpl(`${GEMINI_FILES_BASE}/${cleanName}`, {
      method: "DELETE",
      headers: { "x-goog-api-key": key },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { ok: res.ok, status: res.status, reason: res.ok ? "ok" : "delete_failed" };
  } catch (err) {
    return { ok: false, reason: "network_error", error: String(err?.message || err).slice(0, 200) };
  }
}

/**
 * Upload a file, wait until ACTIVE, execute `fn(file)`, and ALWAYS delete the remote file in `finally`.
 */
export async function withGeminiUploadedFile(buffer, opts, fn) {
  const up = await uploadGeminiFile(buffer, opts);
  if (!up.ok || !up.file) return { ok: false, stage: "upload", error: up.error, reason: up.reason, result: null };
  const fileName = up.file.name;
  try {
    let activeFile = up.file;
    if (String(up.file.state || "").toUpperCase() !== "ACTIVE") {
      const waited = await waitForGeminiFileActive(fileName, opts);
      if (!waited.ok) return { ok: false, stage: "poll", error: waited.error, reason: waited.reason, result: null };
      activeFile = { ...up.file, ...waited.file };
    }
    const result = await fn(activeFile);
    return { ok: true, stage: "done", result, file: activeFile };
  } finally {
    await deleteGeminiFile(fileName, opts).catch(() => {});
  }
}
