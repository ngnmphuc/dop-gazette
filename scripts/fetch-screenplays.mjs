#!/usr/bin/env node
// Phase 1 Screenplays & Teleplays Direct-PDF Extraction, Verification & Citation Pipeline.
// - Pure Node.js 22+ ESM, zero extra dependencies, 0 Gemini API calls, 0 TMDB calls.
// - Extracts ONLY explicit direct .pdf links from config/screenplay-sources.json (and read-only
//   Gazette news feed roundup discovery); never invents or guesses .pdf URLs.
// - Strictly rejects excludedDomains (imsdb.com, thescriptlab.com) and non-PDF links.
// - Verifies each PDF via HEAD -> ranged GET (Range: bytes=0-4) with immediate stream abort,
//   confirming Content-Type: application/pdf OR leading "%PDF-" magic bytes.
// - CLI flags: --source <id> | --limit <n> | --skip-verify | --out <path>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  createScreenplayIndex,
  AWARD_PRESTIGE_RANK,
  getAwardPrestigeRank,
  compareAwardsByPrestige,
  resolveReadUrl,
} from "./lib/screenplay-enrich.mjs";
import { archiveScreenplaysToR2, probeR2Connection, isFycScreenplay } from "./lib/r2-archive.mjs";

export { AWARD_PRESTIGE_RANK, getAwardPrestigeRank, compareAwardsByPrestige, resolveReadUrl, isFycScreenplay };

const ROOT = process.env.SCREENPLAYS_ROOT ? path.resolve(process.env.SCREENPLAYS_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.SCREENPLAYS_DATA_DIR ? path.resolve(process.env.SCREENPLAYS_DATA_DIR) : path.join(ROOT, "data");
const UA = "Mozilla/5.0 (compatible; DoPGazetteScreenplays/1.0; +https://ngnmphuc.github.io/dop-gazette/)";
const DEFAULT_TIMEOUT_MS = 10000;
const CONCURRENCY = 4;

const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

export function normKey(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function slugify(s) {
  return normKey(s).replace(/\s+/g, "-").replace(/^-+|-+$/g, "");
}

function cleanText(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&mdash;|&ndash;/gi, "—")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

export function hostOf(u) {
  try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}

export function isExcludedDomain(url, excludedDomains = ["imsdb.com", "thescriptlab.com"]) {
  const h = hostOf(url);
  if (!h) return true;
  return excludedDomains.some((d) => {
    const clean = String(d || "").toLowerCase().replace(/^www\./, "");
    return clean && (h === clean || h.endsWith("." + clean));
  });
}

const TRACKING_PARAMS = /^(?:utm_[a-z0-9_]+|fbclid|gclid|mc_cid|mc_eid|igshid|ref|ref_src|yclid)$/i;

/**
 * Strips tracking query parameters (utm_*, fbclid, etc.) while preserving meaningful query params.
 */
export function sanitizePdfUrl(rawUrl, baseUrl = "") {
  try {
    const u = baseUrl ? new URL(rawUrl, baseUrl) : new URL(rawUrl);
    if (!/^https?:$/i.test(u.protocol)) return "";
    u.hash = "";
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(key)) u.searchParams.delete(key);
    }
    return normalizeScriptSlugUrl(u.href);
  } catch {
    return "";
  }
}

export function normalizeScriptSlugUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return rawUrl || "";
  try {
    const u = new URL(rawUrl);
    if ((u.hostname === "scriptslug.com" || u.hostname === "www.scriptslug.com") && u.pathname.startsWith("/script/")) {
      if (!u.searchParams.has("page")) u.searchParams.set("page", "1");
      return u.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

export function looksLikeDirectPdfUrl(url) {
  try {
    const u = new URL(url);
    const p = decodeURIComponent(u.pathname || "").toLowerCase();
    if (p.endsWith(".pdf")) return true;
    // Direct PDF viewer / download links with explicit .pdf filename in query param
    for (const v of u.searchParams.values()) {
      if (String(v || "").toLowerCase().endsWith(".pdf")) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isCloudflareChallenge(status, headers, bodySnippet = "") {
  const cfMit = headers && typeof headers.get === "function" ? headers.get("cf-mitigated") : "";
  if (cfMit && /challenge/i.test(cfMit)) return true;
  if ((status === 403 || status === 503) && /just a moment|attention required! \| cloudflare|cf-browser-verification/i.test(bodySnippet)) {
    return true;
  }
  return false;
}

/**
 * Polite fetch with 10s timeout and at most 1 retry on transient 5xx / network errors.
 */
export async function fetchWithRetry(url, opts = {}, { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        redirect: "follow",
        ...opts,
        headers: { "User-Agent": UA, ...(opts.headers || {}) },
        signal: opts.signal || ctrl.signal,
      });
      clearTimeout(timer);
      if (res && res.status >= 500 && attempt === 0) continue;
      return { ok: true, res };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt === 0) continue;
    }
  }
  return { ok: false, error: lastErr?.message || String(lastErr || "fetch_failed") };
}

export function parseEpisodeAndMedia(rawTitle, url = "", defaultMedia = "film") {
  const text = `${rawTitle || ""} ${url || ""}`;
  let mediaType = defaultMedia;
  let episodeLabel = null;

  if (/\b(?:series|show)\s+bible\b/i.test(text) || /tv-show-bibles|bible\.pdf/i.test(url)) {
    mediaType = "series";
    episodeLabel = "Series Bible";
  } else {
    const epM = /\b(S\d{1,2}E\d{1,2})\b/i.exec(text) || /\b(\d{1,2})x(\d{2})\b/i.exec(text);
    const hasPilot = /\bpilot\b/i.test(text);
    if (epM) {
      mediaType = "series";
      const code = epM[2] ? `S${String(epM[1]).padStart(2, "0")}E${epM[2]}` : epM[1].toUpperCase();
      episodeLabel = hasPilot ? `${code} · Pilot` : code;
    } else if (hasPilot || /\/teleplays\/|\/television\/|\/medium\/series|tvwriting|bbc\.co\.uk\/writers\/scripts\/tv/i.test(url)) {
      mediaType = "series";
      episodeLabel = hasPilot ? "Pilot" : "Episode";
    }
  }
  return { mediaType, episodeLabel };
}

export function cleanScriptTitle(raw, pdfUrl = "") {
  let t = cleanText(raw);
  const genericAnchor = /^(?:download|read|pdf|script|screenplay|teleplay|read pdf|read script|download pdf|download script|click here|here|full script|fyc|fyc script|view pdf)$/i;
  if (!t || genericAnchor.test(t)) {
    // Derive clean title from PDF filename only when anchor text is generic ("Read PDF")
    try {
      const base = decodeURIComponent(new URL(pdfUrl).pathname.split("/").pop() || "");
      t = base.replace(/\.pdf$/i, "").replace(/[_+]+/g, " ").replace(/-/g, " ");
    } catch {
      t = "";
    }
  }
  t = t
    .replace(/^[“"']+|[”"']+$/g, "")
    .replace(/\b(?:read|download)\s+(?:the\s+)?(?:full\s+)?(?:screenplay|teleplay|script|pdf)\b.*$/i, "")
    .replace(/\s*[-–—|:]\s*(?:read|download|fyc|pdf|script|screenplay|teleplay|pilot|series bible|shooting script|final draft).*$/i, "")
    .replace(/\s*\((?:pdf|fyc|script|screenplay|teleplay|pilot|series bible|shooting script)\)\s*$/i, "")
    .replace(/\s+(?:fyc\s+)?(?:screenplay|teleplay|script|series bible|pilot|final\s+draft|shooting\s+script)\s*$/i, "")
    .replace(/\s+fyc\s*$/i, "")
    .replace(/\s*\((?:19|20)\d{2}\)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return t;
}

function extractYearFrom(text, fallback = null) {
  const m = /\b(19[3-9]\d|20[0-2]\d)\b/.exec(String(text || ""));
  return m ? Number(m[1]) : fallback;
}

function extractDraftInfo(text) {
  const s = String(text || "");
  if (/\bfyc\b|for your consideration/i.test(s)) return "FYC";
  if (/\bshooting script\b/i.test(s)) return "Shooting Script";
  if (/\bseries bible\b|\bshow bible\b/i.test(s)) return "Series Bible";
  if (/\bpilot\b/i.test(s)) return "Pilot";
  if (/\bfinal draft\b/i.test(s)) return "Final Draft";
  return null;
}

function extractWritersNear(text) {
  const m = /\b(?:written\s+by|screenplay\s+by|teleplay\s+by|by)\s+([A-Z][\p{L}'’\-]+(?:\s+[A-Z]\.|\s+[A-Z][\p{L}'’\-]+){1,2}(?:\s*(?:,|&|\band\b)\s*[A-Z][\p{L}'’\-]+(?:\s+[A-Z]\.|\s+[A-Z][\p{L}'’\-]+){1,2})*)/u.exec(String(text || ""));
  if (!m) return [];
  return m[1].split(/\s*(?:,|&|\band\b)\s*/i).map((w) => w.replace(/[.,;:]+$/g, "").trim()).filter((w) => w.length >= 4 && w.length <= 50).slice(0, 4);
}

/**
 * Extracts ONLY explicit direct .pdf links from HTML (<a href>, <iframe src>, <embed src>, <object data>, data-* attrs).
 * Rejects excludedDomains and non-PDF links (e.g., .html/.txt transcripts).
 */
export function extractPdfCandidatesFromHtml(html, source, pageUrl, excludedDomains = ["imsdb.com", "thescriptlab.com"]) {
  const raw = String(html || "");
  if (!raw) return [];
  const candidates = [];
  const seenUrls = new Set();
  const defaultMedia = (source.mediaTypes || []).length === 1 && source.mediaTypes[0] === "series" ? "series" : "film";
  const pageYear = extractYearFrom(pageUrl, null);

  const pushCandidate = (rawHref, anchorText, matchIndex, matchLen) => {
    const cleanUrl = sanitizePdfUrl(rawHref, pageUrl);
    if (!cleanUrl) return;
    if (isExcludedDomain(cleanUrl, excludedDomains)) return;
    if (!looksLikeDirectPdfUrl(cleanUrl)) return;
    if (seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);

    const ctxStart = Math.max(0, matchIndex - 140);
    const ctxEnd = Math.min(raw.length, matchIndex + matchLen + 180);
    const ctx = cleanText(raw.slice(ctxStart, ctxEnd));
    const title = cleanScriptTitle(anchorText, cleanUrl);
    if (!title || title.length < 2) return;

    const { mediaType, episodeLabel } = parseEpisodeAndMedia(`${anchorText} ${title}`, cleanUrl, defaultMedia);
    // Daily Script puts the release year after the byline. The filename and the
    // second line often contain an earlier draft date, even for a different decade.
    const row = source.id === "dailyscript" && /\/movie\.html(?:[?#]|$)/i.test(pageUrl)
      ? raw.slice(matchIndex + matchLen, matchIndex + matchLen + 900).split(/<\/?p\b|<a\b[^>]*href=["'][^"']*\.pdf/i)[0] : "";
    const byline = cleanText(row.split(/<br\b/i)[0]);
    const release = /^by\b.*\b((?:19|20)\d{2})$/i.exec(byline);
    const imdb = release && /href=["']https?:\/\/(?:www\.|us\.)?imdb\.com\/(?:title\/tt|title\?)(\d{7,9})\b/i.exec(row);
    const year = release ? Number(release[1]) : extractYearFrom(anchorText, extractYearFrom(cleanUrl, pageYear));
    candidates.push({
      title,
      mediaType,
      year: year || null,
      ...(imdb ? { imdbId: "tt" + imdb[1] } : {}),
      episodeLabel,
      draftInfo: extractDraftInfo(`${anchorText} ${ctx}`) || (source.role === "seasonal-fyc" ? "FYC" : null),
      writersFromSource: extractWritersNear(ctx),
      originalPdfUrl: cleanUrl,
      sourceId: source.id,
      sourceName: source.name,
      sourceUrl: pageUrl,
      priority: source.priority || 5,
    });
  };

  // 1. Anchor tags <a href="...pdf">text</a>
  for (const m of raw.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    pushCandidate(m[1], m[2], m.index, m[0].length);
  }
  // 2. Embedded PDF viewers / iframes / data attributes (<iframe src>, <embed src>, <object data>, data-pdf-url / data-href / data-url)
  for (const m of raw.matchAll(/<(?:iframe|embed|object|a|button|div)\b[^>]*(?:src|data|data-pdf-url|data-href|data-url)\s*=\s*["']([^"'#]+\.pdf(?:\?[^"']*)?)["'][^>]*>/gi)) {
    pushCandidate(m[1], "", m.index, m[0].length);
  }

  return candidates;
}

/**
 * Discovers FYC / screenplay roundup article URLs from Gazette's own read-only news feeds.
 */
export function discoverRoundupUrlsFromGazetteFeed(feedItems = [], matchPattern = "(?:screenplay|teleplay|script).*(?:read|download|fyc|pdf)|(?:read|download|fyc|pdf).*(?:screenplay|teleplay|script)", excludedDomains = ["imsdb.com", "thescriptlab.com"]) {
  const re = new RegExp(matchPattern, "i");
  const urls = [];
  const seen = new Set();
  for (const x of feedItems || []) {
    if (!x || !x.u) continue;
    const text = `${x.te || x.t || ""} ${x.xe || x.x || ""}`;
    if (!re.test(text)) continue;
    const clean = sanitizePdfUrl(x.u);
    if (!clean || seen.has(clean) || isExcludedDomain(clean, excludedDomains)) continue;
    seen.add(clean);
    urls.push(clean);
  }
  return urls.slice(0, 10);
}

async function readLeadingBytes(res, maxBytes = 5) {
  if (!res) return new Uint8Array(0);
  // Prefer streaming reader so we cancel immediately after reading 5 bytes (never download full PDF!)
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const out = [];
    let total = 0;
    try {
      while (total < maxBytes) {
        const { value, done } = await reader.read();
        if (done || !value) break;
        for (let i = 0; i < value.length && total < maxBytes; i++) {
          out.push(value[i]);
          total++;
        }
      }
    } finally {
      try { await reader.cancel(); } catch {}
    }
    return new Uint8Array(out);
  }
  if (typeof res.arrayBuffer === "function") {
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf.slice(0, maxBytes));
  }
  if (typeof res.text === "function") {
    const txt = await res.text();
    return new TextEncoder().encode(txt.slice(0, maxBytes));
  }
  return new Uint8Array(0);
}

function hasPdfMagicBytes(bytes) {
  // "%PDF-" = [0x25, 0x50, 0x44, 0x46, 0x2D]
  return bytes && bytes.length >= 5
    && bytes[0] === 0x25
    && bytes[1] === 0x50
    && bytes[2] === 0x44
    && bytes[3] === 0x46
    && bytes[4] === 0x2D;
}

function parseContentLength(headers) {
  if (!headers || typeof headers.get !== "function") return null;
  const cr = headers.get("content-range");
  if (cr) {
    const m = /\/(\d+)$/.exec(cr);
    if (m) return Number(m[1]);
  }
  const cl = headers.get("content-length");
  const n = Number(cl);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Strict Direct-PDF Verification:
 * 1. HEAD request first.
 * 2. If HEAD returns 403/405 or lacks clear application/pdf Content-Type, falls back to ranged GET (Range: bytes=0-4)
 *    and aborts/cancels the body stream immediately after reading 5 bytes.
 * 3. Accepts pdfStatus: "live" ONLY when Content-Type includes application/pdf OR leading bytes match "%PDF-".
 */
export async function verifyPdfUrl(url, { fetchImpl = fetch, excludedDomains = ["imsdb.com", "thescriptlab.com"], timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const sanitized = sanitizePdfUrl(url);
  if (!sanitized || isExcludedDomain(sanitized, excludedDomains)) {
    return { pdfStatus: "non-pdf", resolvedUrl: sanitized || url, httpStatus: 0, contentType: null, contentLengthBytes: null };
  }

  // Step 1: HEAD
  const headTry = await fetchWithRetry(sanitized, { method: "HEAD" }, { fetchImpl, timeoutMs });
  let resolvedUrl = sanitized;
  let httpStatus = 0;
  let contentType = null;
  let contentLengthBytes = null;

  if (headTry.ok && headTry.res) {
    const r = headTry.res;
    httpStatus = r.status || 0;
    resolvedUrl = sanitizePdfUrl(r.url || sanitized) || sanitized;
    if (isExcludedDomain(resolvedUrl, excludedDomains)) {
      return { pdfStatus: "non-pdf", resolvedUrl, httpStatus, contentType: null, contentLengthBytes: null };
    }
    const ctRaw = r.headers && typeof r.headers.get === "function" ? (r.headers.get("content-type") || "") : "";
    contentType = ctRaw ? ctRaw.split(";")[0].trim().toLowerCase() : null;
    contentLengthBytes = parseContentLength(r.headers);

    if (httpStatus >= 200 && httpStatus < 300 && contentType && contentType.includes("application/pdf")) {
      return { pdfStatus: "live", resolvedUrl, httpStatus, contentType, contentLengthBytes };
    }
    if (httpStatus === 404 || httpStatus === 410) {
      return { pdfStatus: "expired", resolvedUrl, httpStatus, contentType, contentLengthBytes };
    }
  }

  // Step 2: Ranged GET (Range: bytes=0-4) fallback when HEAD returned 403/405, lacked application/pdf, or failed
  const needRangeGet = !headTry.ok
    || httpStatus === 403
    || httpStatus === 405
    || httpStatus === 400
    || (httpStatus >= 200 && httpStatus < 300 && (!contentType || !contentType.includes("application/pdf")));

  if (needRangeGet) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetchImpl(resolvedUrl, {
        method: "GET",
        redirect: "follow",
        headers: { "User-Agent": UA, Range: "bytes=0-4" },
        signal: ctrl.signal,
      });
      if (r) {
        httpStatus = r.status || httpStatus;
        resolvedUrl = sanitizePdfUrl(r.url || resolvedUrl) || resolvedUrl;
        if (isExcludedDomain(resolvedUrl, excludedDomains)) {
          ctrl.abort();
          clearTimeout(timer);
          return { pdfStatus: "non-pdf", resolvedUrl, httpStatus, contentType: null, contentLengthBytes: null };
        }
        const ctRaw = r.headers && typeof r.headers.get === "function" ? (r.headers.get("content-type") || "") : "";
        contentType = ctRaw ? ctRaw.split(";")[0].trim().toLowerCase() : contentType;
        contentLengthBytes = parseContentLength(r.headers) || contentLengthBytes;

        if (httpStatus === 404 || httpStatus === 410) {
          ctrl.abort();
          clearTimeout(timer);
          return { pdfStatus: "expired", resolvedUrl, httpStatus, contentType, contentLengthBytes };
        }
        if (httpStatus === 401 || httpStatus === 403 || isCloudflareChallenge(httpStatus, r.headers)) {
          ctrl.abort();
          clearTimeout(timer);
          return { pdfStatus: "blocked", resolvedUrl, httpStatus, contentType, contentLengthBytes };
        }
        if (httpStatus >= 200 && httpStatus < 300) {
          const bytes = await readLeadingBytes(r, 5);
          ctrl.abort(); // abort immediately after reading 5 bytes
          clearTimeout(timer);
          if ((contentType && contentType.includes("application/pdf")) || hasPdfMagicBytes(bytes)) {
            return {
              pdfStatus: "live",
              resolvedUrl,
              httpStatus,
              contentType: contentType || "application/pdf",
              contentLengthBytes,
            };
          }
          return { pdfStatus: "non-pdf", resolvedUrl, httpStatus, contentType, contentLengthBytes };
        }
      }
      clearTimeout(timer);
    } catch {
      clearTimeout(timer);
      if (httpStatus === 401 || httpStatus === 403) {
        return { pdfStatus: "blocked", resolvedUrl, httpStatus, contentType, contentLengthBytes };
      }
      return { pdfStatus: "unknown", resolvedUrl, httpStatus, contentType, contentLengthBytes };
    }
  }

  if (httpStatus === 401 || httpStatus === 403) {
    return { pdfStatus: "blocked", resolvedUrl, httpStatus, contentType, contentLengthBytes };
  }
  return { pdfStatus: "unknown", resolvedUrl, httpStatus, contentType, contentLengthBytes };
}

/**
 * Concurrency-capped async mapper.
 */
async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const worker = async () => {
    while (nextIdx < items.length) {
      const i = nextIdx++;
      results[i] = await fn(items[i], i);
    }
  };
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

function pdfStatusRank(status) {
  if (status === "live") return 3;
  if (status === "unknown") return 2;
  if (status === "blocked") return 1;
  return 0;
}

/**
 * Deduplicates verified PDF items by (mediaType, normalized title, year, episodeLabel),
 * selecting the highest-priority live PDF as `originalPdfUrl` and keeping extra PDFs in `alternatePdfUrls[]`.
 */
export function dedupePdfItems(items) {
  const byKey = new Map();
  for (const it of items || []) {
    if (!it || !it.title || !it.originalPdfUrl) continue;
    if (it.pdfStatus === "non-pdf") continue;
    const epKey = it.mediaType === "series" ? `|${normKey(it.episodeLabel || "pilot")}` : "";
    const k = `${it.mediaType}|${normKey(it.title)}|${it.year || ""}${epKey}`;
    const existing = byKey.get(k);
    if (!existing) {
      byKey.set(k, {
        ...it,
        writersFromSource: [...new Set(it.writersFromSource || [])],
        alternatePdfUrls: [...(it.alternatePdfUrls || [])],
      });
    } else {
      const curRank = pdfStatusRank(existing.pdfStatus) * 10 - (existing.priority || 5);
      const newRank = pdfStatusRank(it.pdfStatus) * 10 - (it.priority || 5);
      existing.writersFromSource = [...new Set([...existing.writersFromSource, ...(it.writersFromSource || [])])];
      if (!existing.draftInfo && it.draftInfo) existing.draftInfo = it.draftInfo;
      if (!existing.year && it.year) existing.year = it.year;
      if (!existing.imdbId && it.imdbId) existing.imdbId = it.imdbId;
      if (newRank > curRank && it.originalPdfUrl !== existing.originalPdfUrl) {
        const oldPrimary = {
          url: existing.originalPdfUrl,
          pdfStatus: existing.pdfStatus,
          sourceId: existing.sourceId,
          sourceName: existing.sourceName,
          sourceUrl: existing.sourceUrl,
        };
        if (!existing.alternatePdfUrls.some((a) => a.url === oldPrimary.url)) {
          existing.alternatePdfUrls.push(oldPrimary);
        }
        existing.originalPdfUrl = it.originalPdfUrl;
        existing.pdfStatus = it.pdfStatus;
        existing.httpStatus = it.httpStatus;
        existing.contentType = it.contentType;
        existing.contentLengthBytes = it.contentLengthBytes;
        existing.sourceId = it.sourceId;
        existing.sourceName = it.sourceName;
        existing.sourceUrl = it.sourceUrl;
        existing.priority = it.priority;
        existing.lastCheckedAt = it.lastCheckedAt;
      } else if (it.originalPdfUrl !== existing.originalPdfUrl && !existing.alternatePdfUrls.some((a) => a.url === it.originalPdfUrl)) {
        existing.alternatePdfUrls.push({
          url: it.originalPdfUrl,
          pdfStatus: it.pdfStatus,
          sourceId: it.sourceId,
          sourceName: it.sourceName,
          sourceUrl: it.sourceUrl,
        });
      }
    }
  }

  return [...byKey.values()]
    .map((x) => {
      const prefix = x.mediaType === "series" ? "series" : "film";
      const yr = x.year ? `${x.year}-` : "";
      const ep = x.episodeLabel ? `-${slugify(x.episodeLabel)}` : "";
      return {
        id: `${prefix}-${yr}${slugify(x.title)}${ep}`,
        title: x.title,
        mediaType: x.mediaType,
        year: x.year,
        ...(x.imdbId ? { imdbId: x.imdbId } : {}),
        episodeLabel: x.episodeLabel,
        draftInfo: x.draftInfo,
        writersFromSource: x.writersFromSource,
        originalPdfUrl: x.originalPdfUrl,
        pdfStatus: x.pdfStatus,
        httpStatus: x.httpStatus,
        contentType: x.contentType,
        contentLengthBytes: x.contentLengthBytes,
        sourceId: x.sourceId,
        sourceName: x.sourceName,
        sourceUrl: x.sourceUrl,
        extractedAt: x.extractedAt,
        lastCheckedAt: x.lastCheckedAt,
        alternatePdfUrls: x.alternatePdfUrls,
      };
    })
    .sort((a, b) => (b.year || 0) - (a.year || 0) || pdfStatusRank(b.pdfStatus) - pdfStatusRank(a.pdfStatus) || a.title.localeCompare(b.title, "en"));
}

export function parseCliArgs(argv = process.argv.slice(2)) {
  const args = { source: "", limit: 0, archiveLimit: null, fycOnly: false, skipVerify: false, out: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--source" && argv[i + 1]) args.source = argv[++i];
    else if (a === "--limit" && argv[i + 1]) args.limit = Math.max(0, Number(argv[++i]) || 0);
    else if (a === "--archive-limit" && argv[i + 1]) args.archiveLimit = Math.max(0, Number(argv[++i]) || 0);
    else if (a === "--fyc-only") args.fycOnly = true;
    else if (a === "--skip-verify") args.skipVerify = true;
    else if (a === "--out" && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

export async function runFetchScreenplays({
  root = ROOT,
  dataDir = DATA_DIR,
  sourceFilter = "",
  limit = 0,
  archiveLimit = null,
  fycOnly = false,
  skipVerify = false,
  outPath = "",
  fetchImpl = fetch,
  env = process.env,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  now = Date.now(),
} = {}) {
  const cfg = readJson(path.join(root, "config", "screenplay-sources.json"), null);
  if (!cfg || !Array.isArray(cfg.sources)) throw new Error("config/screenplay-sources.json missing or invalid");

  const excludedDomains = Array.isArray(cfg.excludedDomains) ? cfg.excludedDomains : ["imsdb.com", "thescriptlab.com"];
  const isoNow = new Date(now).toISOString();
  const sourcesReport = [];
  const verifiedItems = [];
  let remaining = limit > 0 ? limit : Infinity;

  const targetSources = sourceFilter
    ? cfg.sources.filter((s) => s.id === sourceFilter)
    : cfg.sources;

  for (const src of targetSources) {
    let urls = Array.isArray(src.urls) ? [...src.urls] : [];
    if (src.parser === "gazette-feed") {
      const feed = [
        ...(readJson(path.join(dataDir, "feed", "latest.json"), []) || []),
        ...(readJson(path.join(dataDir, "film", "latest.json"), []) || []),
      ];
      urls = discoverRoundupUrlsFromGazetteFeed(feed, src.matchPattern, excludedDomains);
      if (!urls.length) {
        sourcesReport.push({
          sourceId: src.id,
          sourceName: src.name,
          sourceUrl: "data/feed/latest.json",
          status: "skipped",
          candidatesFound: 0,
          verifiedLivePdfs: 0,
          rejectedNonPdf: 0,
          failedOrBlocked: 0,
          notes: "No matching screenplay roundup articles found in local feed",
        });
        continue;
      }
    }

    for (const pageUrl of urls) {
      if (remaining <= 0) break;
      const rep = {
        sourceId: src.id,
        sourceName: src.name,
        sourceUrl: pageUrl,
        status: "ok",
        candidatesFound: 0,
        verifiedLivePdfs: 0,
        rejectedNonPdf: 0,
        failedOrBlocked: 0,
        notes: "",
      };

      const fetched = await fetchWithRetry(pageUrl, {
        headers: { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
      }, { fetchImpl, timeoutMs });

      if (!fetched.ok || !fetched.res) {
        rep.status = "error";
        rep.notes = fetched.error || "Network error or timeout";
        sourcesReport.push(rep);
        continue;
      }

      const r = fetched.res;
      let html = "";
      try { html = await r.text(); } catch {}

      if (r.status === 401 || r.status === 403 || isCloudflareChallenge(r.status, r.headers, html.slice(0, 1500))) {
        rep.status = "blocked";
        rep.notes = `HTTP ${r.status} (blocked or Cloudflare challenge)`;
        sourcesReport.push(rep);
        continue;
      }
      if (!r.ok) {
        rep.status = "error";
        rep.notes = `HTTP ${r.status}`;
        sourcesReport.push(rep);
        continue;
      }

      const finalPageUrl = sanitizePdfUrl(r.url || pageUrl) || pageUrl;
      const rawCandidates = extractPdfCandidatesFromHtml(html, src, finalPageUrl, excludedDomains);
      const slice = Number.isFinite(remaining) ? rawCandidates.slice(0, remaining) : rawCandidates;
      rep.candidatesFound = slice.length;
      if (Number.isFinite(remaining)) remaining -= slice.length;

      if (!slice.length) {
        rep.notes = "Page loaded but contained 0 direct .pdf links";
        sourcesReport.push(rep);
        continue;
      }

      const checked = await mapWithConcurrency(slice, CONCURRENCY, async (cand) => {
        if (skipVerify) {
          return {
            ...cand,
            pdfStatus: "unknown",
            httpStatus: null,
            contentType: null,
            contentLengthBytes: null,
            extractedAt: isoNow,
            lastCheckedAt: null,
            alternatePdfUrls: [],
          };
        }
        const v = await verifyPdfUrl(cand.originalPdfUrl, { fetchImpl, excludedDomains, timeoutMs });
        return {
          ...cand,
          originalPdfUrl: v.resolvedUrl || cand.originalPdfUrl,
          pdfStatus: v.pdfStatus,
          httpStatus: v.httpStatus || null,
          contentType: v.contentType || null,
          contentLengthBytes: v.contentLengthBytes,
          extractedAt: isoNow,
          lastCheckedAt: isoNow,
          alternatePdfUrls: [],
        };
      });

      for (const item of checked) {
        if (item.pdfStatus === "live") {
          rep.verifiedLivePdfs++;
          verifiedItems.push(item);
        } else if (item.pdfStatus === "non-pdf") {
          rep.rejectedNonPdf++;
        } else {
          if (!skipVerify) rep.failedOrBlocked++;
          // In --skip-verify mode keep unverified candidates; in normal mode keep non-rejected expired/blocked/unknown only if skipVerify
          if (skipVerify) verifiedItems.push(item);
        }
      }

      sourcesReport.push(rep);
    }
  }

  const targetOut = outPath ? path.resolve(outPath) : path.join(dataDir, "screenplays.json");
  const priorOut = readJson(targetOut, { items: [] });
  const priorById = new Map((priorOut.items || []).map((p) => [p.id, p]));

  const enricher = createScreenplayIndex({ rootDir: root, dataDir });
  const items = dedupePdfItems(verifiedItems).map((item) => {
    const prev = priorById.get(item.id) || null;
    const enr = enricher.enrichItem(item, prev, true);
    const merged = {
      ...item,
      year: enr.year || item.year,
      tags: enr.tags,
      festivals: enr.festivals,
      screenplayAwards: enr.screenplayAwards,
      bestPictureAwards: enr.bestPictureAwards,
      bestSeriesAwards: enr.bestSeriesAwards,
      cinematographyAwards: enr.cinematographyAwards,
      writers: enr.writers,
      creators: enr.creators,
      director: enr.director,
      dop: enr.dop,
      tmdbId: enr.tmdbId,
      imdbId: enr.imdbId,
      posterPath: enr.posterPath,
    };
    merged.isFyc = isFycScreenplay(merged);
    if (prev?.r2Key && prev?.r2Url) {
      merged.r2Key = prev.r2Key;
      merged.r2Url = prev.r2Url;
      merged.r2ArchivedAt = prev.r2ArchivedAt || null;
      merged.r2Bytes = prev.r2Bytes || null;
      merged.r2Sha256 = prev.r2Sha256 || null;
    }
    return merged;
  });

  // The workflow rebuilds this staging file even on dry runs. Only the final
  // catalogue has the retained R2 keys and owns the per-run upload budget.
  if (!skipVerify && path.basename(targetOut) !== "screenplays-pdf.json") {
    await archiveScreenplaysToR2(items, { env, archiveLimit, fycOnly, fetchImpl, nowDate: new Date(now) });
  }

  const output = {
    generatedAt: isoNow,
    sourcesReport,
    items,
  };

  fs.mkdirSync(path.dirname(targetOut), { recursive: true });
  fs.writeFileSync(targetOut, JSON.stringify(output, null, 2) + "\n", "utf8");

  // Print concise per-source extraction report
  console.log(`[screenplays-p1] Generated ${targetOut}: ${items.length} unique PDFs (${items.filter((i) => i.mediaType === "film").length} films, ${items.filter((i) => i.mediaType === "series").length} series)`);
  for (const r of sourcesReport) {
    console.log(`  - ${r.sourceId} [${r.status}] candidates=${r.candidatesFound} live=${r.verifiedLivePdfs} nonPdf=${r.rejectedNonPdf} failed=${r.failedOrBlocked}${r.notes ? " · " + r.notes : ""}`);
  }
  return output;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.includes("--test-r2")) {
    const res = await probeR2Connection();
    process.exit(res.ok ? 0 : 1);
  }
  const cli = parseCliArgs(process.argv.slice(2));
  await runFetchScreenplays({
    sourceFilter: cli.source,
    limit: cli.limit,
    archiveLimit: cli.archiveLimit,
    fycOnly: cli.fycOnly,
    skipVerify: cli.skipVerify,
    outPath: cli.out,
  });
}
