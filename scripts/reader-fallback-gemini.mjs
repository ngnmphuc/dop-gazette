#!/usr/bin/env node
// Reader (#read-<id>) Extraction Fallback & Craft-Accurate Translation via Gemini API.
// 1. Tries Jina Reader first; if Jina fails or returns empty/low-quality/blocked content,
//    fetches raw HTML and uses Gemini Structured Outputs to strip ads/nav/boilerplate and
//    preserve clean article paragraphs & image captions.
// 2. Provides craft-accurate Vietnamese (and English) translation/summary prompts that preserve
//    technical cinematography terminology (neg fill, key light, push 1 stop, anamorphic squeeze, T-stop, EI, HMI, DI).
// 3. Stores compact fallback records in data/reader-cache.json (loaded by js/reader.js when live fetch fails).
// Exits cleanly (code 0) if GEMINI_API_KEY is unset or nothing needs processing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheHas, cacheSet } from "./lib/ai-cache.mjs";

const ROOT = process.env.READER_ROOT ? path.resolve(process.env.READER_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.READER_DATA_DIR ? path.resolve(process.env.READER_DATA_DIR) : path.join(ROOT, "data");
const JINA_BASE = "https://r.jina.ai/";
const MIN_ARTICLE_CHARS = 400;
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

export const CRAFT_TERMS_TO_PRESERVE = [
  "neg fill", "key light", "fill light", "backlight", "push 1 stop", "pull 1 stop",
  "anamorphic squeeze", "T-stop", "f-stop", "EI", "ISO", "HMI", "LED", "tungsten",
  "DI", "LUT", "negative", "35mm", "65mm", "IMAX", "aspect ratio", "unbleached muslin",
  "softbox", "diffusion", "bounce", "shutter angle", "halation",
];

export const READER_EXTRACT_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING", description: "Clean article headline without site suffix." },
    lang: { type: "STRING", description: "2-letter ISO language code of the article (e.g. en, fr, ko, ja, vi)." },
    paragraphs: {
      type: "ARRAY",
      items: { type: "STRING" },
      description: "Clean body paragraphs in reading order, stripped of ads, nav menus, cookie banners, newsletter prompts, and related-link clutter.",
    },
    captions: {
      type: "ARRAY",
      items: { type: "STRING" },
      description: "Relevant photo/still captions preserved from the article body.",
    },
    craftViSummary: {
      type: "STRING",
      description: "Concise 2-3 sentence Vietnamese craft summary preserving technical cinematography terms (neg fill, key light, push 1 stop, anamorphic squeeze, T-stop, EI, HMI, DI) accurately.",
    },
  },
  required: ["title", "lang", "paragraphs", "captions", "craftViSummary"],
};

export const CRAFT_TRANSLATION_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING", description: "Concise 2-3 sentence cinematography craft summary in the target language." },
    translatedParagraphs: {
      type: "ARRAY",
      items: { type: "STRING" },
      description: "Translated paragraphs preserving technical cinematography terminology.",
    },
    preservedTerms: {
      type: "ARRAY",
      items: { type: "STRING" },
      description: "Technical cinematography terms preserved accurately in the translation.",
    },
  },
  required: ["summary", "translatedParagraphs", "preservedTerms"],
};

export function buildCraftTranslationPrompt(targetLang = "vi") {
  const langName = targetLang === "vi" ? "Vietnamese" : targetLang === "en" ? "English" : targetLang;
  return [
    `You are a senior cinematography translator for The DoP Gazette translating into ${langName}.`,
    "CRITICAL TERMINOLOGY RULES — never mistranslate cinematography craft jargon literally:",
    "- Keep or accurately contextualize technical terms such as: neg fill, key light, push 1 stop, pull 1 stop, anamorphic squeeze, T-stop, EI, HMI, tungsten, DI, LUT, shutter angle, unbleached muslin, bounce, diffusion, negative format, aspect ratio.",
    "- Example (Vietnamese): write 'neg fill (cắt sáng tối)', 'đẩy phim thêm 1 stop (push 1 stop)', 'ống kính anamorphic (anamorphic squeeze 2x)', 'T-stop T2.8', 'EI 800' rather than awkward literal translations.",
    "- Preserve all camera/lens/lighting model numbers, focal lengths, and DoP names verbatim.",
  ].join("\n");
}

function stripNonContentHtml(html) {
  return String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<(?:nav|footer|aside|header|form)\b[^>]*>[\s\S]*?<\/(?:nav|footer|aside|header|form)>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isLowQualityJina(text, title = "") {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length < MIN_ARTICLE_CHARS) return true;
  if (/^(just a moment|human verification|access denied|attention required|403 forbidden|security check)/i.test(title)) return true;
  if (clean.length < 1800 && /enable javascript and cookies|cf-chl|captcha|verify you are human/i.test(clean)) return true;
  return false;
}

/**
 * Fetch article text via Jina Reader first; if Jina fails or returns low-quality/empty content,
 * fall back to raw HTML fetch + Gemini content extraction.
 */
export async function extractArticleWithGemini(url, {
  fetchImpl = fetch,
  geminiFn = callGeminiJSON,
  timeoutMs = 15000,
} = {}) {
  const cleanUrl = String(url || "").trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return { ok: false, reason: "invalid_url", via: "" };

  // 1) Try Jina Reader first
  try {
    const jRes = await fetchImpl(JINA_BASE + cleanUrl, {
      headers: { Accept: "application/json", "X-Return-Format": "text" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (jRes.ok) {
      const raw = await jRes.text();
      let jData = null;
      try { jData = JSON.parse(raw); } catch {}
      const content = String(jData?.data?.content || jData?.data?.text || (!jData ? raw : "")).trim();
      const title = String(jData?.data?.title || "").trim();
      if (!isLowQualityJina(content, title)) {
        const paragraphs = content.split(/\n{2,}/).map((p) => p.replace(/\s+/g, " ").trim()).filter((p) => p.length >= 25).slice(0, 60);
        if (paragraphs.join(" ").length >= MIN_ARTICLE_CHARS) {
          return { ok: true, via: "jina", title, lang: "en", paragraphs, captions: [], craftViSummary: "" };
        }
      }
    }
  } catch {}

  // 2) Fallback: fetch raw HTML directly and extract with Gemini
  let rawHtml = "";
  try {
    const hRes = await fetchImpl(cleanUrl, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)", Accept: "text/html,application/xhtml+xml" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!hRes.ok) return { ok: false, reason: `html_http_${hRes.status}`, via: "raw_html" };
    rawHtml = await hRes.text();
  } catch (err) {
    return { ok: false, reason: "html_network_error", error: String(err?.message || err).slice(0, 160), via: "raw_html" };
  }

  const trimmedHtml = stripNonContentHtml(rawHtml).slice(0, 32000);
  if (trimmedHtml.length < 300) return { ok: false, reason: "empty_html", via: "raw_html" };

  const systemInstruction = [
    "You are an article extraction engine for The DoP Gazette.",
    "Extract ONLY the main article body paragraphs and relevant image captions from the raw HTML.",
    "Strip all advertisements, navigation bars, cookie notices, subscription walls, author-bio boxes, and related-article widgets.",
    "Never invent or paraphrase quotes — preserve the author's original sentences verbatim.",
    buildCraftTranslationPrompt("vi"),
  ].join("\n");

  const gRes = await geminiFn({
    prompt: `URL: ${cleanUrl}\n\nRaw HTML excerpt:\n${trimmedHtml}`,
    systemInstruction,
    responseSchema: READER_EXTRACT_SCHEMA,
    temperature: 0.1,
    maxOutputTokens: 4096,
  });

  if (!gRes.ok || !gRes.data) {
    return { ok: false, reason: gRes.reason || "gemini_failed", error: gRes.error, via: "gemini" };
  }

  const paragraphs = (Array.isArray(gRes.data.paragraphs) ? gRes.data.paragraphs : [])
    .map((p) => String(p || "").replace(/\s+/g, " ").trim())
    .filter((p) => p.length >= 20)
    .slice(0, 60);
  const captions = (Array.isArray(gRes.data.captions) ? gRes.data.captions : [])
    .map((c) => String(c || "").replace(/\s+/g, " ").trim())
    .filter((c) => c.length >= 8)
    .slice(0, 20);

  if (paragraphs.join(" ").length < MIN_ARTICLE_CHARS) {
    return { ok: false, reason: "insufficient_extracted_text", via: "gemini" };
  }

  return {
    ok: true,
    via: "gemini",
    title: String(gRes.data.title || "").trim(),
    lang: String(gRes.data.lang || "en").slice(0, 2).toLowerCase() || "en",
    paragraphs,
    captions,
    craftViSummary: String(gRes.data.craftViSummary || "").replace(/\s+/g, " ").trim().slice(0, 480),
  };
}

/**
 * Craft-accurate translation/summary preserving technical cinematography terms.
 */
export async function translateCraftText(paragraphs, {
  targetLang = "vi",
  geminiFn = callGeminiJSON,
} = {}) {
  const list = (Array.isArray(paragraphs) ? paragraphs : [paragraphs])
    .map((p) => String(p || "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 30);
  if (!list.length) return { ok: false, reason: "empty_input" };

  const res = await geminiFn({
    prompt: `Translate the following cinematography text paragraphs into ${targetLang} and provide a 2-3 sentence craft summary:\n\n${list.map((p, i) => `[${i + 1}] ${p}`).join("\n\n")}`,
    systemInstruction: buildCraftTranslationPrompt(targetLang),
    responseSchema: CRAFT_TRANSLATION_SCHEMA,
    temperature: 0.15,
    maxOutputTokens: 4096,
  });
  if (!res.ok || !res.data) return { ok: false, reason: res.reason || "gemini_failed", error: res.error };
  return {
    ok: true,
    summary: String(res.data.summary || "").replace(/\s+/g, " ").trim().slice(0, 500),
    translatedParagraphs: (Array.isArray(res.data.translatedParagraphs) ? res.data.translatedParagraphs : []).map((s) => String(s || "").trim()).filter(Boolean),
    preservedTerms: (Array.isArray(res.data.preservedTerms) ? res.data.preservedTerms : []).map((s) => String(s || "").trim()).filter(Boolean),
  };
}

const KNOWN_TRICKY_HOSTS = /(?:screendaily\.com|afcinema\.com|cinematography\.com|britishcinematographer\.co\.uk|theasc\.com|nofilmschool\.com|icgmagazine\.com|fdtimes\.com)/i;

export async function runReaderFallback({
  root = ROOT,
  dataDir = DATA_DIR,
  limit = Number(process.env.READER_FALLBACK_LIMIT || 10),
  dryRun = process.argv.includes("--dry-run"),
  fetchImpl = fetch,
  geminiFn = callGeminiJSON,
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[reader-fallback] GEMINI_API_KEY is not set; skipping reader fallback pass cleanly.");
    return { skipped: true, reason: "missing_key", extracted: 0 };
  }

  const latest = readJson(path.join(dataDir, "feed", "latest.json"), []);
  const outPath = path.join(dataDir, "reader-cache.json");
  const cachePath = path.join(dataDir, "ai-cache-reader.json");
  const aiCache = loadAiCache(cachePath);
  const existing = readJson(outPath, null);
  const store = existing && typeof existing === "object" && existing.items && typeof existing.items === "object"
    ? existing
    : { v: 1, updatedAt: null, items: {} };

  const candidates = (Array.isArray(latest) ? latest : [])
    .filter((x) => x && x.id && x.u && !x.hid && !x.gn && (!x.m || x.m === "t"))
    .sort((a, b) => (KNOWN_TRICKY_HOSTS.test(b.u) ? 1 : 0) - (KNOWN_TRICKY_HOSTS.test(a.u) ? 1 : 0));

  let extracted = 0;
  for (const x of candidates) {
    if (extracted >= limit) break;
    if (store.items[x.id]?.paragraphs?.length) continue;
    const h = contentHash(x.u);
    if (cacheHas(aiCache, `rd:${x.id}`, h, { ttlDays: 30, now })) continue;

    const r = await extractArticleWithGemini(x.u, { fetchImpl, geminiFn });
    if (r.ok && r.paragraphs?.length) {
      store.items[x.id] = {
        via: r.via,
        title: r.title || x.te || x.t || "",
        lang: r.lang || x.l || "en",
        paragraphs: r.paragraphs,
        captions: r.captions || [],
        craftViSummary: r.craftViSummary || "",
        at: new Date(now).toISOString(),
      };
      cacheSet(aiCache, `rd:${x.id}`, { ok: true, via: r.via }, h, now);
      extracted++;
    } else {
      cacheSet(aiCache, `rd:${x.id}`, { ok: false, reason: r.reason }, h, now);
    }
  }

  // Cap stored items to newest 120 so reader-cache.json stays compact
  const sortedEntries = Object.entries(store.items)
    .sort((a, b) => Date.parse(b[1]?.at || 0) - Date.parse(a[1]?.at || 0))
    .slice(0, 120);
  store.items = Object.fromEntries(sortedEntries);

  if (!dryRun && (extracted > 0 || Object.keys(aiCache.entries || {}).length > 0)) {
    store.updatedAt = new Date(now).toISOString();
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(store) + "\n", "utf8");
    saveAiCache(cachePath, aiCache, { maxEntries: 3000, ttlDays: 60, now });
  }
  console.log(`[reader-fallback] Done: extracted=${extracted}/${limit}, totalCached=${Object.keys(store.items).length}${dryRun ? " (dry-run)" : ""}`);
  return { skipped: false, extracted };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runReaderFallback();
}
