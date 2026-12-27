// Shared Gemini API client (Node.js 22+ native fetch, zero dependencies). Text in, JSON or text out.
// Two models (27 Dec 2026, free-tier limits read in AI Studio):
//   tier "lite"  (default) gemini-3.5-flash-lite, 15 requests a minute, 500 a day: news, summaries, backfill, diagnostics
//   tier "craft"           gemini-helium, 5 a minute, 20 a day: techniques and the awards watcher only
// GEMINI_MODEL_LITE / GEMINI_MODEL_CRAFT name other models; GEMINI_MODEL is a one-run override of both.
// Every request waits its turn (PACE_MS per model), a call is tried three times at most, and after two calls in a row
// that end in 429/503 the model is left alone for the rest of the process. A refused "craft" call is finished by "lite"; "lite" answers
// quota_exhausted and the caller keeps what it has. No prompt is longer than MAX_PROMPT_CHARS. Only text is ever sent:
// no file upload, no video address, no raw HTML.
// Structured Outputs (responseSchema), Google Search Grounding (with the HTTP 400 schema fallback), strict timeouts.
// Never log or expose GEMINI_API_KEY; always pass it via x-goog-api-key header.

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_CRAFT_MODEL = "gemini-helium";
export const FALLBACK_GEMINI_MODEL = "gemini-3.5-flash-lite"; // for a model that answers 404 (closed to the account)
export const MAX_PROMPT_CHARS = 60000; // about 18K tokens, far under the 250K tokens a minute
export const PACE_MS = { lite: 5000, craft: 15000 };
export const MAX_RETRIES = 2;
const RETIRED = new Set();
export const usableModel = (m) => (RETIRED.has(m) ? String(process.env.GEMINI_FALLBACK_MODEL || FALLBACK_GEMINI_MODEL).trim() : m);
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export function getGeminiKey(override) {
  return String(override ?? process.env.GEMINI_API_KEY ?? "").trim();
}

export function hasGeminiKey(override) {
  return getGeminiKey(override).length > 0;
}

export function getGeminiModel(override, tier = "lite") {
  const named = tier === "craft" ? process.env.GEMINI_MODEL_CRAFT || DEFAULT_CRAFT_MODEL : process.env.GEMINI_MODEL_LITE || DEFAULT_GEMINI_MODEL;
  return String(override || process.env.GEMINI_MODEL || named).trim() || DEFAULT_GEMINI_MODEL;
}

// ---------- turns and the circuit breaker, per model ----------
export const STOP_REASONS = new Set(["rate_limited", "quota_exhausted", "missing_key"]);
/** True when nothing more should be asked in this run: keep what is done, save it, and end normally */
export const outOfQuota = (r) => Boolean(r && !r.ok && (r.quotaExhausted || STOP_REASONS.has(r.reason)));
const TURN = new Map(), FAILS = new Map(), OPEN = new Set();
export const quotaExhausted = (model) => OPEN.has(model);
/** Tests only: forget the pauses, the failures and the retired models */
export function resetGeminiState() { TURN.clear(); FAILS.clear(); OPEN.clear(); RETIRED.clear(); }
function paceOf(model, tier, override) {
  const env = Number.parseInt(process.env[tier === "craft" ? "GEMINI_PACE_CRAFT_MS" : "GEMINI_PACE_LITE_MS"] ?? "", 10);
  if (Number.isFinite(override)) return override;
  if (Number.isFinite(env)) return env;
  return /flash-lite/.test(model) ? PACE_MS.lite : PACE_MS[tier] || PACE_MS.lite;
}
async function takeTurn(model, gap) {
  const now = Date.now(), at = Math.max(now, (TURN.get(model) ?? -Infinity) + gap);
  TURN.set(model, at); // booked before waiting, so parallel callers queue up
  if (at > now) await sleep(at - now);
}
function countResult(model, limited, quiet) {
  if (!limited) { FAILS.set(model, 0); return; }
  const n = (FAILS.get(model) || 0) + 1;
  FAILS.set(model, n);
  if (n >= 2 && !OPEN.has(model)) { OPEN.add(model); if (!quiet) console.warn(`[gemini] ${model}: two calls in a row refused for quota or load; not asked again in this run`); }
}

/** Cut a text at the last line (or space) before the limit */
export function capText(text, max = MAX_PROMPT_CHARS) {
  const s = String(text || "");
  if (s.length <= max) return s;
  const cut = s.slice(0, Math.max(0, max)), nl = cut.lastIndexOf("\n"), sp = cut.lastIndexOf(" ");
  return nl > max * 0.8 ? cut.slice(0, nl) : sp > max * 0.8 ? cut.slice(0, sp) : cut;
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

/** The user's turn: text only. Whatever else is passed (a file, a video address) is not sent. */
export function buildUserParts({ prompt, maxChars = MAX_PROMPT_CHARS } = {}) {
  return [{ text: capText(prompt, maxChars) }];
}

/** One call: the model of the tier. A craft call that is refused for quota or load is finished by "lite"; after two of
 * them in a row the craft model is not asked again. */
async function requestGemini(opts = {}) {
  const tier = opts.tier === "craft" ? "craft" : "lite", model = usableModel(getGeminiModel(opts.model, tier));
  const refused = (m) => ({ ok: false, skipped: true, reason: "quota_exhausted", quotaExhausted: true, status: 429, error: m + " is out of quota for this run", data: null, text: "", groundingSources: [], usage: null, model: m });
  if (!OPEN.has(model)) {
    const res = await callModel({ ...opts, tier, model });
    if (res.ok || tier !== "craft" || !(res.status === 429 || res.status === 503)) return OPEN.has(res.model) && !res.ok ? { ...res, quotaExhausted: true } : res;
  }
  const lite = usableModel(process.env.GEMINI_MODEL_LITE || DEFAULT_GEMINI_MODEL);
  if (tier !== "craft" || lite === model || OPEN.has(lite)) return refused(model);
  return callModel({ ...opts, tier: "lite", model: lite });
}

async function callModel({
  tier = "lite",
  prompt,
  systemInstruction = "",
  responseMimeType = "application/json",
  responseSchema = null,
  searchGrounding = false,
  model,
  paceMs,
  temperature = 0.2,
  maxOutputTokens = 4096,
  timeoutMs = 45000,
  maxRetries = MAX_RETRIES,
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

  // A reasoning model spends part of the answer's allowance before it answers: room and time for both
  if (!/flash-lite/.test(model)) { maxOutputTokens = Math.max(maxOutputTokens, 16384); timeoutMs = Math.max(timeoutMs, 120000); }
  maxRetries = Math.min(maxRetries, MAX_RETRIES);
  systemInstruction = capText(systemInstruction, 12000);
  let endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
  const userParts = buildUserParts({ prompt, maxChars: MAX_PROMPT_CHARS - systemInstruction.length });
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
    await takeTurn(model, paceOf(model, tier, paceMs));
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
      countResult(model, res.status === 429 || res.status === 503, quiet);
      return lastErr;
    }

    countResult(model, false, quiet);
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
