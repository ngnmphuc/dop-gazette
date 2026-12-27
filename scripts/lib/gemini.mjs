// Shared Gemini API client (Node.js 22+ native fetch, zero dependencies).
// Supports Structured Outputs (responseMimeType: "application/json" + responseSchema),
// Google Search Grounding (searchGrounding: true -> tools: [{ google_search: {} }] with automatic
// HTTP 400 fallback when combined with responseSchema), exponential backoff on 429/5xx,
// strict timeouts, and graceful fallback when GEMINI_API_KEY is absent.
// Never log or expose GEMINI_API_KEY; always pass it via x-goog-api-key header.

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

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

async function requestGemini({
  prompt,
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

  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
  const buildBody = (useSchema) => {
    const sysText = !useSchema && searchGrounding && responseMimeType === "application/json"
      ? [systemInstruction, "CRITICAL: Return ONLY a valid JSON object matching the requested schema. Do not include markdown commentary."].filter(Boolean).join("\n")
      : String(systemInstruction || "");
    return {
      contents: [{ role: "user", parts: [{ text: String(prompt || "") }] }],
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
