#!/usr/bin/env node
// Gom tin tự động cho The DoP Gazette. Chạy trên GitHub Actions 15 phút/lần, không cần thư viện ngoài (Node 18+).
//
// Nguồn: Bing News RSS và Google News RSS (tìm theo từ khoá nhiều ngôn ngữ + tên trong watchlist),
// RSS của báo và hiệp hội (kèm RSS tự tìm thấy trên trang chủ các nguồn), podcast (tìm feed qua Apple Podcasts),
// kênh YouTube (RSS của kênh), tìm tập podcast qua iTunes Search API. Mỗi tin có tiêu đề, nguồn, ngày,
// đoạn trích ngắn, link và ảnh đại diện do chính nguồn cung cấp (RSS hoặc og:image). Không cần Claude.
//
// Tuỳ chọn: --dry (không ghi file). Biến môi trường GATHER_REWRITE=http://127.0.0.1:port/ chuyển mọi
// request sang máy chủ thử nghiệm (xem scripts/test-gather.mjs).

import { genericArt } from "../js/thumbnails.js";
import { videoInScope, cineVerdict, gateContext, excludedPromo } from "../js/cinegate.js";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { norm, hash, clip, canonUrl, cleanUrl, hostOf, titleKey, readJSON, writeLines, writePretty, vnDay, isoOrNull, urlDate, pool, rotate, sleep } from "./lib/util.mjs";
import { cineEpisode, feedHead } from "./lib/podfeed.mjs";
import { parseFeed, looksLikeFeed, bingTarget, googleTarget, stripSourceSuffix, fmtDuration, httpsImage, metaImage, bodyImage, feedLinks, htmlLang } from "./lib/feed.mjs";
import { makingFilms, makingOf } from "./lib/making.mjs";
import { majorFeed, judgePress, verdictOf, newReport } from "./lib/press-ai.mjs";
import { loadAiCache, saveAiCache } from "./lib/ai-cache.mjs";
import { KIND_V, hasStrong, hasFilm, kindOf, isPromo, isCinePodcast, nameMatcher, langOf, hintLocale, localeFor, hasSociety, junkTitle, junkUrl, FILM_DOMAINS, techTags, techStrong, isDeal, craftWords, isCineShow, RULES, FR, ruleAdjust, screen, screenStored, NAME_CONTEXT, filmGate } from "./lib/classify.mjs";
import { loadOverrides, overrideOf, applyOverride } from "./lib/overrides.mjs";
import { clusterStories, compactSignals, clearCluster } from "./lib/cluster.mjs";
import { selectiveLeadFetch } from "./lib/lead-fetch.mjs";
import { extractCanonicalEntities, DIRECTOR_ALIASES } from "./lib/filter-v4.mjs";
import { sourceIndex, tierOf } from "./lib/taxonomy.mjs";
import { bodiesOf, alertQueries, aliasOf } from "./lib/alerts.mjs";
import { resolveGatheredMedia } from "./lib/media-resolve.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (...a) => path.join(ROOT, ...a);
const FEED_DIR = P("data", "feed");
const DAYS_DIR = P("data", "feed", "days");
const DRY = process.argv.includes("--dry");
const REWRITE = process.env.GATHER_REWRITE || "";
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 DoPGazette/1.0 (+https://github.com/ngnmphuc/dop-gazette)";
const DAY = 86400000;

const NOW = new Date();
const NOW_MS = NOW.getTime();
const NOW_ISO = NOW.toISOString().replace(/\.\d{3}Z$/, "Z");
const stats = { req: 0, ok: 0, fail: 0, raw: 0, errs: [], byVia: {} };
const awardRun = { active: 0, names: [] }; // award-season names searched this run (runs.json "award")
// Raw items left out this run, by reason (runs.json "rej"; Pipeline health turns these into a duplicate rate and a
// rejection breakdown). "seen" = already gathered (duplicates), "blocked" = blocked domain or republisher.
const rej = { blocked: 0, junk: 0, seen: 0, old: 0, deal: 0, notCine: 0 };
const filterTraceLog = [];

const CFG = await readJSON(P("config", "gather.json"), null);
if (!CFG) throw new Error("Cannot read config/gather.json");
const L = CFG.limits;
const WATCH = (await readJSON(P("data", "watchlist.json"), { names: [] })).names || [];
const SOURCES = (await readJSON(P("data", "sources.json"), { items: [] })).items || [];
await fs.mkdir(DAYS_DIR, { recursive: true });

const state = await readJSON(P("data", "feed", "state.json"), {});
// Awards alerts: the festivals and awards bodies followed, their closing days, dated announcements (scripts/lib/alerts.mjs)
const AW_SEASON = await readJSON(P("data", "award-season.json"), {});
const FEST_DATA = await readJSON(P("data", "festivals.json"), {});
// Films of the current festival and awards season with a known cinematographer (film deep-dive searches): the more
// line-ups and races a film is in, and the more recent, the earlier it comes
const DEEP_FILMS = (() => {
  const F = FEST_DATA || {}, info = F.filmInfo || {}, score = new Map();
  for (const e of F.festivals || []) {
    const end = Date.parse(e.end || e.start || "") || 0;
    if (!end || NOW_MS - end > 200 * DAY || end - NOW_MS > 120 * DAY) continue;
    for (const fm of e.films || []) {
      const fi = info[fm.wp] || {};
      if (!fm.t || !(fi.dop || []).length || /\b(series|season)\b/i.test(fm.t)) continue;
      const k = fm.t, cur = score.get(k) || { t: fm.t, dop: fi.dop.slice(0, 2), n: 0, last: 0 };
      cur.n += (e.tier === "awards" ? 2 : 1) + (fm.won || []).length; cur.last = Math.max(cur.last, end);
      score.set(k, cur);
    }
  }
  return [...score.values()].sort((a, b) => b.n - a.n || b.last - a.last).slice(0, 150);
})();
// Films whose making-of videos are recognised by title (scripts/lib/making.mjs), and searched for in turn
const TQ_FILMS = (await readJSON(P("data", "techniques.json"), {})).films || [];
// Followed series on air, just ended or coming back, with a known cinematographer (data/tv.json): searched like the films
const DEEP_TV = ((await readJSON(P("data", "tv.json"), {})).series || []).filter((s) => (s.dop || []).length && (s.next || (s.seasons || []).some((n) => { const a = Date.parse(n.e || n.s || ""); return a && Math.abs(NOW_MS - a) < 200 * DAY; }))).map((s) => ({ t: s.t, dop: s.dop.slice(0, 2) }));
const MAKING_FILMS = makingFilms(TQ_FILMS, DEEP_FILMS, DEEP_TV);
const AW_BODIES = bodiesOf(await readJSON(P("config", "festivals.json"), {}), FEST_DATA, AW_SEASON);
const AW_LABEL = new Map(AW_BODIES.map((b) => ["Awards: " + b.short, b]));
state.cur ||= {};
state.feeds ||= {};
state.eng ||= {};
state.discovered ||= { podcasts: [] };
state.daily ||= {};
state.discovered.podcasts = state.discovered.podcasts.filter((p) => isCinePodcast(p.name));
state.auto ||= { feeds: [], tried: {} };
state.auto.pending ||= [];
// New RSS feeds are never read until the owner approves them (config approvedFeeds); aggregators and content farms
// (config autoBlock: domain or regular expression) are never proposed, and an existing automatic feed that matches
// autoBlock stops being read.
const AUTO_BLOCK = (CFG.autoBlock || []).map((p) => { try { return /[\\^$*+?()[\]|]/.test(p) ? new RegExp(p, "i") : null; } catch { return null; } });
function autoBlocked(host) {
  const h = String(host || "").toLowerCase().replace(/^www\./, "");
  return (CFG.autoBlock || []).some((p, i) => (AUTO_BLOCK[i] ? AUTO_BLOCK[i].test(h) : h === String(p).toLowerCase().replace(/^www\./, "") || h.endsWith("." + String(p).toLowerCase().replace(/^www\./, ""))));
}
const APPROVED = new Set((CFG.approvedFeeds || []).map((d) => String(d).toLowerCase().replace(/^www\./, "")));
// Older runs stored Vietnamese labels and errors; show them in English from now on
{
  const EN = { "Danh sách gốc": "Source list", "Tự bắt gặp": "Seen in search results", "hết thời gian chờ": "timed out", "không phải HTML": "not HTML", "không trả về RSS": "no RSS returned", "không phải RSS": "not an RSS feed", "không tìm thấy feed trên Apple Podcasts": "feed not found on Apple Podcasts", "không thấy RSS": "no RSS found" };
  const tr = (v) => (typeof v === "string" ? EN[v] || v.replace(/^không tìm thấy kênh @(.+)$/, "channel @$1 not found") : v);
  for (const f of state.auto.feeds || []) f.from = tr(f.from);
  for (const t of Object.values(state.auto.tried || {})) if (t.err) t.err = tr(t.err);
  for (const h of Object.values(state.feeds || {})) if (h && h.lastErr) h.lastErr = tr(h.lastErr);
  for (const e of Object.values(state.eng || {})) if (e && e.lastErr) e.lastErr = tr(e.lastErr);
}

const matchNames = nameMatcher(WATCH);

// ---------- mạng ----------
// Errors carry a type the health table and Pipeline Health show: network, timeout, http_429, http_403, http_404,
// http_5xx, http (other status), invalid_feed, parse_error.
class FetchError extends Error {
  constructor(message, type, status = 0, retryAfter = 0) { super(message); this.type = type; this.status = status; this.retryAfter = retryAfter; }
}
function errTypeOf(e) {
  if (e && e.type) return e.type;
  const m = String(e?.message || e || "");
  return /timed out/.test(m) ? "timeout" : /HTTP 429/.test(m) ? "http_429" : /HTTP 403/.test(m) ? "http_403" : /HTTP 404/.test(m) ? "http_404" : /HTTP 5\d\d/.test(m) ? "http_5xx" : /HTTP/.test(m) ? "http" : /RSS|feed/i.test(m) ? "invalid_feed" : /parse|XML|JSON/i.test(m) ? "parse_error" : "network";
}
const statusType = (st) => (st === 429 ? "http_429" : st === 403 ? "http_403" : st === 404 ? "http_404" : st >= 500 ? "http_5xx" : "http");
// Retry-After: seconds or an HTTP date → milliseconds (0 when absent or unreadable)
function retryAfterMs(v) { if (!v) return 0; const n = Number(v); if (Number.isFinite(n)) return Math.max(0, n * 1000); const t = Date.parse(v); return Number.isFinite(t) ? Math.max(0, t - Date.now()) : 0; }
// Per-domain politeness: at most one request to a host every DOMAIN_GAP ms; a host that answered 429 (or 503 with
// Retry-After) is left alone until its Retry-After has passed, for the rest of this run.
const DOMAIN_GAP = 300;
const domNext = new Map(), domCool = new Map();
async function domainTurn(host) {
  if (!host) return;
  const cool = domCool.get(host) || 0;
  if (cool > Date.now()) throw new FetchError("HTTP 429 (cooling down)", "http_429", 429);
  const at = Math.max(Date.now(), domNext.get(host) || 0);
  domNext.set(host, at + DOMAIN_GAP);
  if (at > Date.now()) await sleep(at - Date.now());
}
async function get(url, { accept = "*/*", headers = {}, cond = null, timeout = L.timeoutMs, method = "GET", body: payload, retries = 1, items = 0 } = {}) {
  const host = hostOf(url);
  for (let attempt = 0; ; attempt++) {
    stats.req++;
    const target = REWRITE ? REWRITE + encodeURIComponent(url) : url;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      await domainTurn(host);
      const h = { "User-Agent": UA, Accept: accept, "Accept-Language": "en-US,en;q=0.8", ...headers };
      if (cond?.etag) h["If-None-Match"] = cond.etag;
      if (cond?.lastMod) h["If-Modified-Since"] = cond.lastMod;
      let r;
      try { r = await fetch(target, { method, body: payload, headers: h, signal: ctl.signal, redirect: "follow" }); }
      catch (e) { throw new FetchError(e.name === "AbortError" ? "timed out" : e.message || String(e), e.name === "AbortError" ? "timeout" : "network"); }
      if (r.status === 304) {
        stats.ok++;
        return { status: 304, body: "", etag: cond?.etag, lastMod: cond?.lastMod };
      }
      if (!r.ok) {
        const ra = retryAfterMs(r.headers.get("retry-after"));
        if (r.status === 429 || (r.status === 503 && ra)) domCool.set(host, Date.now() + Math.max(ra, 60000));
        throw new FetchError("HTTP " + r.status, statusType(r.status), r.status, ra);
      }
      let body;
      try { body = items && r.body ? (await feedHead(r.body, items)).text : await r.text(); } catch (e) { throw new FetchError(e.name === "AbortError" ? "timed out" : "body: " + (e.message || e), e.name === "AbortError" ? "timeout" : "network"); }
      stats.ok++;
      return { status: r.status, body, etag: r.headers.get("etag") || "", lastMod: r.headers.get("last-modified") || "" };
    } catch (e0) {
      const e = e0 instanceof FetchError ? e0 : new FetchError(e0.message || String(e0), errTypeOf(e0));
      stats.fail++;
      // Retry once with backoff (1 s, then 2 s…) for timeouts, network errors and 5xx; a 429/503 only when its
      // Retry-After is short (≤ 8 s). 403/404 and the rest are not retried.
      const wait = e.type === "http_429" || (e.status === 503 && e.retryAfter) ? (e.retryAfter && e.retryAfter <= 8000 && !/cooling/.test(e.message) ? e.retryAfter : -1) : ["timeout", "network", "http_5xx"].includes(e.type) ? 1000 * 2 ** attempt : -1;
      if (attempt < retries && wait >= 0) { if (wait) await sleep(wait); if (wait && e.type === "http_429") domCool.delete(host); continue; }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Đọc phần đầu một trang HTML (tới </head> hoặc tối đa ~300 KB) để lấy og:image hay link RSS. */
async function getHead(url, max = 300000, article = false) {
  stats.req++;
  const target = REWRITE ? REWRITE + encodeURIComponent(url) : url;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(target, { headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Language": "en-US,en;q=0.8" }, signal: ctl.signal, redirect: "follow" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    if (!/html|xml/i.test(r.headers.get("content-type") || "")) throw new Error("not HTML");
    const reader = r.body.getReader();
    const dec = new TextDecoder("utf-8");
    let html = "", n = 0, checkedHead = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      html += dec.decode(value, { stream: true });
      if (n > max || /<\/article>/i.test(html)) break;
      if (!checkedHead && /<\/head>/i.test(html)) {
        checkedHead = true;
        if (!article || metaImage(html, url)) break;
      }
    }
    try {
      await reader.cancel();
    } catch {}
    stats.ok++;
    return { html, url: REWRITE ? url : r.url || url };
  } catch (e) {
    stats.fail++;
    throw new Error(e.name === "AbortError" ? "timed out" : e.message || String(e));
  } finally {
    clearTimeout(timer);
  }
}

function ytThumb(u) {
  const m = String(u || "").match(/[?&]v=([\w-]{6,})/) || String(u || "").match(/(?:youtu\.be|youtube\.com\/shorts)\/([\w-]{6,})/);
  return m ? "https://i.ytimg.com/vi/" + m[1] + "/hqdefault.jpg" : "";
}

function note(id, err) {
  if (stats.errs.length < 12) stats.errs.push(id + ": " + (err?.message || err));
}

function health(id, meta) {
  const h = (state.feeds[id] ||= {});
  if (meta) Object.assign(h, meta);
  return h;
}
// Source health: lastSuccessAt, lastAttemptAt, lastError, errorType, consecutiveFailures, recentStories, status
// ("ok" | "failing" | "cooldown"), cooldownUntil. The older fields (ok, fails, lastOk, lastTry, lastErr) are kept so
// earlier pages and tools still read them. Circuit breaker: from the 2nd failure in a row the source rests for
// 30 min × 2^(failures-2), at most 24 h; a 429 rests at least its Retry-After (and 1 h).
function markOk(h, items) {
  h.ok = true;
  h.fails = 0;
  h.lastOk = NOW_ISO;
  h.lastTry = NOW_ISO;
  h.lastErr = "";
  h.lastSuccessAt = NOW_ISO;
  h.lastAttemptAt = NOW_ISO;
  h.lastError = "";
  h.errorType = "";
  h.consecutiveFailures = 0;
  h.status = "ok";
  delete h.cooldownUntil;
  // items read from the source on this attempt (h.n counts the stories kept, see keep())
  if (typeof items === "number") h.recentStories = items;
}
function markFail(h, err) {
  h.ok = false;
  h.fails = (h.fails || 0) + 1;
  h.lastTry = NOW_ISO;
  h.lastErr = String(err?.message || err).slice(0, 120);
  h.lastAttemptAt = NOW_ISO;
  h.lastError = h.lastErr;
  h.errorType = errTypeOf(err);
  h.consecutiveFailures = h.fails;
  let rest = h.fails >= 2 ? Math.min(DAY, 30 * 60000 * 2 ** (h.fails - 2)) : 0;
  if (h.errorType === "http_429") rest = Math.max(rest, err?.retryAfter || 0, 3600000);
  if (rest) { h.cooldownUntil = new Date(NOW_MS + rest).toISOString().replace(/\.\d{3}Z$/, "Z"); h.status = "cooldown"; }
  else { delete h.cooldownUntil; h.status = "failing"; }
}
function resting(h) {
  if (h.cooldownUntil) return Date.parse(h.cooldownUntil) > NOW_MS;
  return (h.fails || 0) >= 4 && h.lastTry && NOW_MS - Date.parse(h.lastTry) < DAY;
}

const T = (label, fn) => Object.assign(fn, { label });

// ---------- tin thô ----------
// raw: { url, direct, title, desc, pub, src, dom, lang, media, via, feed, trust, priority, dur, qname }
const raws = [];
// Story id from its link (same rule as the items built below), and the episode audio files seen this run
const idOf = (u) => "f" + hash(canonUrl(u) || u).slice(0, 10);
const audioById = new Map();
// Outlets the reader asked to leave out (config blockDomains), matched on domain or source name
const BLOCK = (CFG.blockDomains || []).map((d) => String(d).toLowerCase().replace(/^www\./, ""));
const BLOCK_NAMES = BLOCK.map((d) => d.split(".")[0]);
// Republishers (MSN, Yahoo, AOL, Flipboard, NewsBreak): copies of other outlets' stories, never gathered
const SYND_DOMS = (CFG.syndication?.domains || []).map((d) => String(d).toLowerCase());
const SYND_SRC = CFG.syndication?.sourcePattern ? new RegExp(CFG.syndication.sourcePattern) : null;
function syndicated(dom, src) {
  const d = String(dom || "").toLowerCase().replace(/^www\./, "");
  return SYND_DOMS.some((b) => d === b || d.endsWith("." + b)) || !!(SYND_SRC && SYND_SRC.test(String(src || "").trim()));
}
function blocked(dom, src) {
  if (syndicated(dom, src)) return true;
  const d = String(dom || "").toLowerCase().replace(/^www\./, "");
  const s = norm(String(src || "")).replace(/[^a-z0-9]/g, "");
  return BLOCK.some((b) => d === b || d.endsWith("." + b)) || (s && BLOCK_NAMES.some((b) => s.startsWith(b)));
}
function push(r) {
  if (blocked(r.dom, r.src)) { rej.blocked++; return; }
  stats.raw++;
  stats.byVia[r.via] = (stats.byVia[r.via] || 0) + 0; // tạo khoá; đếm tin mới ở cuối
  raws.push(r);
}

// ---------- tìm tin: Bing News, Google News ----------
function engineOk(name) {
  const e = (state.eng[name] ||= { fails: 0 });
  return !((e.fails || 0) >= 3 && e.lastTry && NOW_MS - Date.parse(e.lastTry) < DAY / 2);
}
function engineResult(name, ok, err) {
  const e = (state.eng[name] ||= { fails: 0 });
  e.lastTry = NOW_ISO;
  if (ok) {
    e.fails = 0;
    e.lastOk = NOW_ISO;
    e.lastErr = "";
    e.n = (e.n || 0) + 1;
  } else {
    e.fails = (e.fails || 0) + 1;
    e.lastErr = String(err?.message || err).slice(0, 120);
  }
}

async function bing(q, ctx) {
  const url = "https://www.bing.com/news/search?q=" + encodeURIComponent(q) + "&format=rss&setlang=en-US&cc=US";
  try {
    const r = await get(url, { accept: "application/rss+xml,text/xml;q=0.9,*/*;q=0.5" });
    if (!looksLikeFeed(r.body)) throw new Error("no RSS returned");
    const f = parseFeed(r.body);
    engineResult("bing", true);
    for (const it of f.items) {
      const target = bingTarget(it.link);
      push({ url: target, direct: true, title: it.title, desc: it.desc, contentSignals: it.contentSignals, pub: it.pub, src: it.source, dom: hostOf(target), lang: ctx.lang || langOf(it.title, "en"), via: "bing", feed: ctx.label, qname: ctx.qname, maxAge: L.searchMaxAgeDays, img: it.img });
    }
    return f.items.length;
  } catch (e) {
    engineResult("bing", false, e);
    throw e;
  }
}

async function gnews(q, ctx) {
  const loc = ctx.loc || localeFor("en");
  const url = "https://news.google.com/rss/search?q=" + encodeURIComponent(q) + "&hl=" + loc.hl + "&gl=" + loc.gl + "&ceid=" + encodeURIComponent(loc.ceid);
  try {
    const r = await get(url, { accept: "application/rss+xml,text/xml;q=0.9,*/*;q=0.5" });
    if (!looksLikeFeed(r.body)) throw new Error("no RSS returned");
    const f = parseFeed(r.body);
    engineResult("gnews", true);
    for (const it of f.items) {
      const t = googleTarget(it.link);
      const title = stripSourceSuffix(it.title, it.source);
      const dom = t.direct ? hostOf(t.url) : hostOf(it.sourceUrl);
      // Mô tả của Google News chỉ lặp lại tiêu đề và tên báo: bỏ.
      const desc = norm(it.desc).startsWith(norm(title).slice(0, 30)) ? "" : it.desc;
      push({ url: t.url, direct: t.direct, title, desc, pub: it.pub, src: it.source, dom, lang: ctx.lang || langOf(title, "en"), via: "gnews", feed: ctx.label, qname: ctx.qname, trust: ctx.trust, maxAge: ctx.maxAge || L.searchMaxAgeDays });
    }
    return f.items.length;
  } catch (e) {
    engineResult("gnews", false, e);
    throw e;
  }
}

function searchTasks() {
  const tasks = [];
  // Tiếng Anh, chủ đề chung
  const en = rotate(CFG.general, state.cur.en || 0, L.enPerRun);
  state.cur.en = en.next;
  for (const q of en.pick) {
    const label = "Search: " + q;
    tasks.push(T(label, async () => (engineOk("bing") ? bing(q, { label }).catch(() => gnews(q + " when:14d", { label })) : gnews(q + " when:14d", { label }))));
  }
  // Ngôn ngữ bản địa
  const nat = rotate(CFG.native, state.cur.native || 0, L.nativePerRun);
  state.cur.native = nat.next;
  for (const n of nat.pick) {
    const base = n.lang.split("-")[0];
    const loc = n.lang === "en-IN" ? { hl: "en-IN", gl: "IN", ceid: "IN:en" } : n.lang === "en-GB" ? { hl: "en-GB", gl: "GB", ceid: "GB:en" } : localeFor(n.lang);
    const lb = "Search (" + n.lang + "): " + n.q;
    tasks.push(T(lb, () => gnews(n.q + " when:14d", { label: lb, loc, lang: base })));
  }
  // New equipment and technique (Tech tab): kept when the result names gear or a specialised technique
  const tq = rotate(CFG.techQueries || [], state.cur.tech || 0, L.techPerRun ?? 2);
  state.cur.tech = tq.next;
  for (const q of tq.pick) {
    const label = "Tech: " + q;
    tasks.push(T(label, () => gnews(q + " when:14d", { label, trust: "tech", maxAge: 30 })));
  }
  // Film projects (Home → Film Projects): production news of the trade press (announced, prep, shooting, post).
  // Results go to the film stream; the page keeps those naming notable directors and cinematographers.
  const pq = rotate(CFG.projectQueries || [], state.cur.projects || 0, L.projectsPerRun ?? 3);
  state.cur.projects = pq.next;
  for (const q of pq.pick) {
    const label = "Projects: " + q.replace(/\s*\(site:.*$/, "");
    tasks.push(T(label, () => gnews(q + " when:14d", { label, trust: "film", maxAge: 30 })));
  }
  // Awards alerts (scripts/lib/alerts.mjs): festivals and awards bodies whose ceremony or closing day is near (or a
  // dated announcement of data/award-season.json is today) are searched for nominations, line-ups and winners, so the
  // announcement reaches the top of Home within a run or two. Results go to the film press stream.
  {
    const AQ = alertQueries(AW_BODIES, AW_SEASON, NOW_MS);
    const firstQ = AQ.filter((q) => q.first), restQ = AQ.filter((q) => !q.first);
    const aq = rotate(restQ, state.cur.alerts || 0, Math.max(0, (L.alertsPerRun ?? 3) - firstQ.length));
    state.cur.alerts = aq.next;
    for (const q of [...firstQ, ...aq.pick]) tasks.push(T(q.label, () => gnews(q.q + " when:2d", { label: q.label, trust: "film", maxAge: 4 })));
  }
  // Film deep dives (13 Dec 2026): the cinematography press about this season's films (festival line-ups and award
  // races with a known cinematographer): "<title>" + cinematographer/cinematography/DP on Google News, a few films a
  // run in turn. Results go through the cinematography screen like any search result.
  {
    const fq = rotate(DEEP_FILMS, state.cur.deep || 0, L.filmDeepPerRun ?? 6);
    state.cur.deep = fq.next;
    for (const film of fq.pick) {
      const label = "Film: " + film.t;
      const q = '"' + film.t + '" (cinematographer OR cinematography OR "director of photography"' + film.dop.map((d) => ' OR "' + d + '"').join("") + ")";
      tasks.push(T(label, () => gnews(q + " when:30d", { label, maxAge: 30 })));
    }
  }
  {
    const sq = rotate(DEEP_TV, state.cur.deepTv || 0, L.tvDeepPerRun ?? 3);
    state.cur.deepTv = sq.next;
    for (const show of sq.pick) {
      const label = "Series: " + show.t;
      const q = '"' + show.t + '" series (cinematographer OR cinematography OR "director of photography"' + show.dop.map((d) => ' OR "' + d + '"').join("") + ")";
      tasks.push(T(label, () => gnews(q + " when:30d", { label, maxAge: 30 })));
    }
  }
  // Techniques (25 Dec 2026), in every run: articles on how pictures are made (config techniqueQueries), and videos on
  // the making of the season's films and of the films of the Techniques page. What is found goes through the same
  // screens as everything else and reaches the Watchlist, Videos, Podcasts and Techniques, In the Press.
  {
    const kq = rotate(CFG.techniqueQueries || [], state.cur.technique || 0, L.techniquesPerRun ?? 3);
    state.cur.technique = kq.next;
    for (const q of kq.pick) { const label = "Technique: " + q; tasks.push(T(label, () => gnews(q + " when:21d", { label, maxAge: 30 }))); }
    const mv = rotate(MAKING_FILMS, state.cur.making || 0, L.makingPerRun ?? 3);
    state.cur.making = mv.next;
    for (const film of mv.pick) {
      const label = "Making: " + film.t;
      tasks.push(T(label, () => gnews('"' + film.t + '" ("behind the scenes" OR "production diary" OR "making of" OR featurette OR cinematography) site:youtube.com when:60d', { label, trust: "film", maxAge: 60 })));
    }
  }
  // Outlets whose own site blocks GitHub's servers (theasc.com answers 520) or has no RSS: read them through Google News
  const sites = rotate(CFG.siteSearches || [], state.cur.sites || 0, L.sitesPerRun ?? 4);
  state.cur.sites = sites.next;
  for (const s of sites.pick) {
    const label = "Site: " + s.name;
    tasks.push(T(label, () => gnews("site:" + s.site + " when:" + (s.days || 30) + "d", { label, trust: s.core ? "core" : s.type || "craft", maxAge: s.days || 30 })));
  }
  // Watchlist names: names never searched yet (just added) go first, then the rotation
  state.nameChecked ||= {};
  const never = WATCH.filter((w) => !state.nameChecked[w.id]).slice(0, Math.min(3, L.namesPerRun));
  const nm = rotate(WATCH.filter((w) => !never.includes(w)), state.cur.names || 0, L.namesPerRun - never.length);
  nm.pick = [...never, ...nm.pick];
  state.cur.names = nm.next;
  state.cur.cycle = (state.cur.cycle || 0) + (nm.next < (state.cur.names_prev ?? -1) ? 1 : 0);
  state.cur.names_prev = nm.next;
  for (const w of nm.pick) {
    state.nameChecked[w.id] = NOW_ISO;
    const label = "Name: " + w.name;
    const isVi = langOf(w.name, "") === "vi";
    // Every second round asks for how they work: behind the scenes, the making of, interviews, masterclasses
    const craft = (state.cur.cycle || 0) % 2 === 1;
    const q = craft ? '"' + w.name + '" cinematographer ("behind the scenes" OR "making of" OR interview OR masterclass OR "how we shot" OR breakdown)' : '"' + w.name + '" cinematographer OR cinematography OR film';
    if (isVi) tasks.push(T(label, () => gnews('"' + w.name + '" when:60d', { label, loc: localeFor("vi"), lang: "vi", qname: w.name })));
    else tasks.push(T(label, async () => (engineOk("bing") ? bing(q, { label, qname: w.name }).catch(() => gnews(q + " when:30d", { label, qname: w.name })) : gnews(q + " when:30d", { label, qname: w.name }))));
    const local = (w.hints || []).map(hintLocale).filter(Boolean);
    if (local.length) {
      const h = local[(state.cur.cycle || 0) % local.length];
      tasks.push(T(label + " (" + h.lang + ")", () => gnews('"' + h.q + '" when:60d', { label: label + " (" + h.lang + ")", loc: h, lang: h.lang, qname: w.name })));
    }
  }
  // Award season (scripts/award-watch.mjs): nominees and winners of a cinematography prize whose festival or awards
  // is under way are searched first, L.awardPerRun names a run in turn (on top of the rotation above), with the
  // film's title so the press about the nominated work is found too; newest week only, then 14 days.
  const inWindow = (w) => (w.aw || []).filter((r) => Date.parse(r.from) <= NOW_MS && NOW_MS <= Date.parse(r.to + "T23:59:59Z"));
  const awardNames = WATCH.filter((w) => inWindow(w).length && !nm.pick.includes(w));
  const aw = rotate(awardNames, state.cur.award || 0, L.awardPerRun ?? 6);
  state.cur.award = aw.next;
  awardRun.active = awardNames.length;
  for (const w of aw.pick) {
    state.nameChecked[w.id] = NOW_ISO;
    const films = [...new Set(inWindow(w).map((r) => r.film).filter(Boolean))].slice(0, 2);
    const label = "Award: " + w.name;
    const q = '"' + w.name + '" (' + ['cinematographer', 'cinematography', ...films.map((f) => '"' + f + '"')].join(" OR ") + ")";
    awardRun.names.push(w.name);
    tasks.push(T(label, async () => (engineOk("bing") ? bing(q, { label, qname: w.name }).catch(() => gnews(q + " when:14d", { label, qname: w.name })) : gnews(q + " when:7d", { label, qname: w.name }))));
    // How the nominated film was made, in the cinematographer's words or on set
    const made = '("behind the scenes" OR "making of" OR interview OR masterclass OR breakdown OR "how we shot" OR lenses OR lighting)';
    const mq = films.length ? "(" + ['"' + w.name + '"', ...films.map((f) => '"' + f + '" cinematography')].join(" OR ") + ") " + made : '"' + w.name + '" ' + made;
    tasks.push(T("Making of: " + w.name, () => gnews(mq + " when:45d", { label: "Making of: " + w.name, maxAge: 45 })));
    const local = (w.hints || []).map(hintLocale).filter(Boolean);
    if (local.length) {
      const h = local[(state.cur.cycle || 0) % local.length];
      tasks.push(T(label + " (" + h.lang + ")", () => gnews('"' + h.q + '" when:14d', { label: label + " (" + h.lang + ")", loc: h, lang: h.lang, qname: w.name })));
    }
  }
  return tasks;
}

// ---------- RSS báo / hiệp hội ----------
function rssTasks() {
  const live = [...CFG.feeds, ...state.auto.feeds.filter((f) => !autoBlocked(hostOf(f.home || f.url)))].filter((f) => !resting(health(f.id)));
  // Trade-press section feeds (Film / TV / Awards) publish all day and their RSS holds only 10–12 items: they are read
  // every run, page 1 and page 2 (WordPress ?paged=2), instead of waiting their turn in the rotation (13 Dec 2026:
  // Film News carried a fraction of what Variety, Deadline and THR post)
  const every = live.filter((f) => f.section || f.every);
  const pick = rotate(live.filter((f) => !every.includes(f)), state.cur.feeds || 0, L.feedsPerRun);
  state.cur.feeds = pick.next;
  return [...every, ...pick.pick].map((f) => T(f.id, async () => {
    const h = health(f.id, { name: f.name, kind: "rss", type: f.type, home: f.home || f.url });
    const urls = [h.url, f.url, ...(f.alt || [])].filter((u, i, a) => u && a.indexOf(u) === i);
    // Film news started on 30 Nov 2026: film and cinematography outlets are read in full once (fb) so the
    // film stream starts with their recent stories, not only the ones published after that day.
    const fb = !h.fb && !f.core && (f.type === "film" || f.type === "craft");
    let lastErr = null;
    for (const u of urls) {
      try {
        const r = await get(u, { accept: "application/rss+xml,application/atom+xml,text/xml;q=0.9,*/*;q=0.5", cond: u === h.url && !fb ? { etag: h.etag, lastMod: h.lastMod } : null });
        if (r.status !== 304 && !looksLikeFeed(r.body)) throw new FetchError("not an RSS feed", "invalid_feed");
        h.url = u;
        h.etag = r.etag || "";
        h.lastMod = r.lastMod || "";
        let n = 0;
        if (r.status !== 304) {
          const feed = parseFeed(r.body);
          const first = !h.first;
          const maxAge = f.type === "craft" || f.type === "art" ? 60 : f.type === "tech" ? 30 : 21;
          const water = h.newest && !fb ? Date.parse(h.newest) - 2 * DAY : 0;
          let newest = h.newest ? Date.parse(h.newest) : 0;
          feed.items.slice(0, first ? 25 : 60).forEach((it) => {
            const pt = it.pub ? Date.parse(it.pub) : 0;
            if (pt && pt > newest) newest = pt;
            if (pt && water && pt < water) return;
            push({ url: it.link, direct: true, title: it.title, desc: it.desc, contentSignals: it.contentSignals, pub: it.pub, src: f.outlet || f.name, dom: hostOf(it.link) || hostOf(u), lang: f.lang || langOf(it.title, "en"), via: "rss", feed: f.id, trust: f.core ? "core" : f.type, sec: f.section ? (f.section === "tv" ? "tv" : 1) : 0, maxAge, img: it.img, media: f.media });
            n++;
          });
          // older pages of a busy section feed (items already gathered are dropped as seen)
          for (let pg = 2; pg <= (f.pages || (f.section ? 2 : 1)); pg++) {
            try {
              const r2 = await get(u + (u.includes("?") ? "&" : "?") + "paged=" + pg, { accept: "application/rss+xml,application/atom+xml,text/xml;q=0.9,*/*;q=0.5" });
              if (!looksLikeFeed(r2.body)) break;
              for (const it of parseFeed(r2.body).items.slice(0, 60)) {
                const pt = it.pub ? Date.parse(it.pub) : 0;
                if (pt && water && pt < water) continue;
                push({ url: it.link, direct: true, title: it.title, desc: it.desc, contentSignals: it.contentSignals, pub: it.pub, src: f.outlet || f.name, dom: hostOf(it.link) || hostOf(u), lang: f.lang || langOf(it.title, "en"), via: "rss", feed: f.id, trust: f.core ? "core" : f.type, sec: f.section ? (f.section === "tv" ? "tv" : 1) : 0, maxAge, img: it.img, media: f.media });
                n++;
              }
            } catch { break; }
          }
          if (newest) h.newest = new Date(newest).toISOString().replace(/\.\d{3}Z$/, "Z");
          h.first = true;
          if (fb) h.fb = 1;
        }
        markOk(h, n);
        return n;
      } catch (e) {
        lastErr = e;
      }
    }
    markFail(h, lastErr);
    note(f.id, lastErr);
    throw lastErr;
  }));
}

// ---------- Apple Podcasts / iTunes ----------
let resolveBudget = L.resolvePerRun;

async function itunesSearch(term, entity, limit) {
  const url = "https://itunes.apple.com/search?media=podcast&entity=" + entity + "&limit=" + limit + "&country=us&term=" + encodeURIComponent(term);
  const r = await get(url, { accept: "application/json" });
  const j = JSON.parse(r.body);
  return Array.isArray(j.results) ? j.results : [];
}

async function resolvePodcast(p, h) {
  if (h.url && h.resolvedAt && NOW_MS - Date.parse(h.resolvedAt) < 30 * DAY && (h.fails || 0) < 3) return h.url;
  if (p.feedUrl) {
    h.resolvedAt = NOW_ISO;
    return (h.url = p.feedUrl);
  }
  if (resolveBudget-- <= 0) return h.url || "";
  const res = await itunesSearch(p.find || p.name, "podcast", 10);
  const want = norm(p.match || p.name);
  const hit = res.find((x) => norm(x.collectionName).includes(want) && x.feedUrl);
  if (!hit) throw new Error("feed not found on Apple Podcasts");
  h.url = hit.feedUrl;
  h.page = hit.collectionViewUrl ? canonUrl(hit.collectionViewUrl) : "";
  h.resolvedAt = NOW_ISO;
  return h.url;
}

function podcastTasks() {
  const all = [...CFG.podcasts, ...state.discovered.podcasts.map((d) => ({ ...d, discovered: true }))];
  const pri = all.filter((p) => p.priority && !resting(health(p.id)));
  const rest = all.filter((p) => !p.priority && !resting(health(p.id)));
  const pick = rotate(rest, state.cur.pods || 0, Math.max(0, L.podsPerRun - pri.length));
  state.cur.pods = pick.next;
  return [...pri, ...pick.pick].map((p) => T(p.id, async () => {
    const h = health(p.id, { name: p.name, kind: "podcast", type: "craft" });
    try {
      const url = await resolvePodcast(p, h);
      if (!url) return 0;
      // h.au: the feed has been read once in full to give older episodes their audio file (in-site player)
      const fb = !h.fb && !p.core; // read in full once for film news (see rssTasks)
      const r = await get(url, { accept: "application/rss+xml,text/xml;q=0.9,*/*;q=0.5", cond: h.au && !fb ? { etag: h.etag, lastMod: h.lastMod } : null, items: p.newest || 0 });
      h.etag = r.etag || "";
      h.lastMod = r.lastMod || "";
      let n = 0;
      if (r.status !== 304) {
        if (!looksLikeFeed(r.body)) throw new Error("not an RSS feed");
        const feed = parseFeed(r.body);
        const first = !h.first;
        const water = h.newest && !fb ? Date.parse(h.newest) : 0;
        let newest = h.newest ? Date.parse(h.newest) : 0;
        const linkOf = (it) => (/^https?:/i.test(it.link) ? it.link : h.page || it.enclosure);
        for (const it of feed.items.slice(0, 60)) {
          const link = linkOf(it);
          if (link && /^https?:\/\//i.test(it.enclosure || "")) audioById.set(idOf(link), it.enclosure);
        }
        h.au = 1;
        // A general film podcast (cineOnly): only the episodes with a cinematographer
        const mine = p.cineOnly ? feed.items.filter((it) => cineEpisode(it)) : feed.items;
        const eps = first ? mine.slice(0, p.firstTake || 5) : mine.slice(0, 40);
        for (const it of eps) {
          const pt = it.pub ? Date.parse(it.pub) : 0;
          if (pt > newest) newest = pt;
          if (!first && pt && water && pt <= water) continue;
          const link = linkOf(it);
          if (!link) continue;
          push({ url: link, direct: true, title: it.title, desc: it.desc, contentSignals: it.contentSignals, pub: it.pub, src: feed.title || p.name, dom: hostOf(link), lang: langOf(it.title + " " + it.desc, "en"), media: "audio", transcript: it.transcript, via: "pod", feed: p.id, trust: p.core ? "core" : p.type || (!p.discovered || isCineShow(p.name) ? "craft" : "film"), priority: !!p.priority, dur: fmtDuration(it.duration), maxAge: first ? 100000 : 120, img: it.img || feed.image, audio: it.enclosure });
          n++;
        }
        if (newest) h.newest = new Date(newest).toISOString().replace(/\.\d{3}Z$/, "Z");
        h.first = true;
        h.name = feed.title || p.name;
        if (fb) h.fb = 1;
      }
      markOk(h, n);
      return n;
    } catch (e) {
      markFail(h, e);
      note(p.id, e);
      throw e;
    }
  }));
}

function itunesTasks() {
  const tasks = [];
  const t = rotate(CFG.itunesTerms, state.cur.it || 0, Math.max(1, L.itunesPerRun - 1));
  state.cur.it = t.next;
  const n = rotate(WATCH, state.cur.itn || 0, 1);
  state.cur.itn = n.next;
  const terms = [...t.pick.map((x) => ({ term: x, label: "Apple Podcasts: " + x })), ...n.pick.map((w) => ({ term: w.name, label: "Apple Podcasts: " + w.name, qname: w.name }))];
  for (const x of terms) {
    tasks.push(T(x.label, async () => {
      const res = await itunesSearch(x.term, "podcastEpisode", 50);
      let k = 0;
      for (const e of res) {
        const url = e.trackViewUrl ? canonUrl(e.trackViewUrl) : "";
        if (!url) continue;
        if (/^https?:\/\//i.test(e.episodeUrl || "")) audioById.set(idOf(url), e.episodeUrl);
        push({ url, direct: true, title: e.trackName || "", desc: (e.collectionName ? e.collectionName + ". " : "") + (e.shortDescription || e.description || ""), pub: isoOrNull(e.releaseDate), src: e.collectionName || "Apple Podcasts", dom: "podcasts.apple.com", lang: langOf(e.trackName || "", "en"), media: "audio", via: "itunes", feed: x.label, qname: x.qname, dur: e.trackTimeMillis ? fmtDuration(Math.round(e.trackTimeMillis / 1000)) : "", maxAge: 45, img: httpsImage(e.artworkUrl600 || e.artworkUrl160 || e.artworkUrl100), audio: e.episodeUrl });
        k++;
      }
      return k;
    }));
  }
  return tasks;
}

async function discoverPodcasts() {
  if (state.daily.podcasts && NOW_MS - Date.parse(state.daily.podcasts) < 20 * 3600000) return 0;
  state.daily.podcasts = NOW_ISO;
  const known = new Set([...CFG.podcasts.map((p) => norm(p.name)), ...state.discovered.podcasts.map((p) => norm(p.name))]);
  const knownFeeds = new Set(Object.values(state.feeds).map((h) => h.url).filter(Boolean));
  let added = 0;
  for (const term of CFG.podcastDiscovery) {
    try {
      const res = await itunesSearch(term, "podcast", 25);
      for (const x of res) {
        const nm = norm(x.collectionName);
        if (!x.feedUrl || !isCinePodcast(x.collectionName) || known.has(nm) || knownFeeds.has(x.feedUrl)) continue;
        if (state.discovered.podcasts.length >= 30) break;
        state.discovered.podcasts.push({ id: "pod-" + hash(x.feedUrl, 8), name: x.collectionName, artist: x.artistName || "", feedUrl: x.feedUrl, page: x.collectionViewUrl ? canonUrl(x.collectionViewUrl) : "", first: NOW_ISO, from: term, firstTake: 3 });
        known.add(nm);
        added++;
      }
    } catch (e) {
      note("discover:" + term, e);
    }
  }
  return added;
}

// ---------- YouTube ----------
async function resolveChannel(c, h) {
  if (c.channelId) return (h.channelId = c.channelId);
  if (h.channelId) return h.channelId;
  if (resolveBudget-- <= 0) return "";
  const r = await get("https://www.youtube.com/@" + encodeURIComponent(c.handle), { accept: "text/html", headers: { Cookie: "SOCS=CAI; CONSENT=YES+cb" } });
  const m = r.body.match(/feeds\/videos\.xml\?channel_id=(UC[\w-]{22})/) || r.body.match(/"externalId":"(UC[\w-]{22})"/) || r.body.match(/itemprop="identifier" content="(UC[\w-]{22})"/) || r.body.match(/\/channel\/(UC[\w-]{22})/);
  if (!m) throw new Error("channel @" + c.handle + " not found");
  h.channelId = m[1];
  return h.channelId;
}

function youtubeTasks() {
  const live = CFG.youtube.filter((c) => !resting(health(c.id)));
  const pick = rotate(live, state.cur.yt || 0, L.ytPerRun);
  state.cur.yt = pick.next;
  return pick.pick.map((c) => T(c.id, async () => {
    const label = c.name || "@" + c.handle;
    const trust = c.section === "art" ? "art" : c.core ? "core" : c.filter === "all" ? "craft" : c.filter === "tech" ? "tech" : "film";
    const h = health(c.id, { name: label, kind: "youtube", type: trust, home: c.handle ? "https://www.youtube.com/@" + c.handle : "https://www.youtube.com/channel/" + c.channelId });
    try {
      const id = await resolveChannel(c, h);
      if (!id) return 0;
      const r = await get("https://www.youtube.com/feeds/videos.xml?channel_id=" + id, { accept: "application/atom+xml,text/xml;q=0.9,*/*;q=0.5" });
      if (!looksLikeFeed(r.body)) throw new Error("not an RSS feed");
      const feed = parseFeed(r.body);
      if (feed.title) h.name = feed.title;
      const first = !h.first;
      const fb = !h.fb && !c.core && (c.filter === "kw" || c.filter === "all"); // read in full once for film news
      const water = h.newest && !fb ? Date.parse(h.newest) : 0;
      let newest = h.newest ? Date.parse(h.newest) : 0, n = 0;
      for (const it of feed.items.slice(0, first ? (c.filter === "all" ? 5 : 15) : 15)) {
        const pt = it.pub ? Date.parse(it.pub) : 0;
        if (pt > newest) newest = pt;
        if (!first && pt && water && pt <= water) continue;
        push({ url: it.link, direct: true, title: it.title, desc: it.desc, contentSignals: it.contentSignals, pub: it.pub, src: feed.title || label, dom: "youtube.com", lang: langOf(it.title, "en"), media: "video", via: "yt", feed: c.id, trust, maxAge: first ? 60 : 30, note: c.note, img: ytThumb(it.link) || it.img });
        n++;
      }
      if (newest) h.newest = new Date(newest).toISOString().replace(/\.\d{3}Z$/, "Z");
      h.first = true;
      if (fb) h.fb = 1;
      markOk(h, n);
      return n;
    } catch (e) {
      markFail(h, e);
      note(c.id, e);
      throw e;
    }
  }));
}

// ---------- chạy ----------
const t0 = Date.now();
const discovered = await discoverPodcasts();
// ---------- tự tìm RSS trên trang chủ các nguồn ----------
// Ứng viên: danh sách nguồn gốc (data/sources.json) và tên miền hay xuất hiện trong kết quả tìm (data/feed/domains.json).
// Tìm thấy RSS hợp lệ thì thêm vào state.auto.feeds; tin từ đó vẫn phải có từ khoá quay phim hoặc tên trong watchlist.
async function discoverFeeds() {
  const tried = state.auto.tried;
  const have = new Set([...CFG.feeds.map((f) => hostOf(f.url)), ...state.auto.feeds.map((f) => hostOf(f.home || f.url)), ...(CFG.siteSearches || []).map((s) => String(s.site).replace(/^www\./, ""))]);
  const doms = (await readJSON(P("data", "feed", "domains.json"), { items: {} })).items || {};
  const cands = [];
  for (const s of SOURCES) if (/^https:\/\//.test(s.url || "")) cands.push({ home: s.url, name: s.name, from: "Source list" });
  for (const [d, v] of Object.entries(doms).sort((a, b) => b[1].n - a[1].n)) if (v.n >= 2 && !blocked(d) && !autoBlocked(d)) cands.push({ home: "https://" + d + "/", name: v.s || d, from: "Seen in search results", lang: (v.l || [])[0] });
  const todo = cands.filter((c) => {
    const h = hostOf(c.home);
    if (!h || autoBlocked(h) || state.auto.pending.some((p) => p.host === h) || have.has(h) || [...have].some((x) => h.endsWith("." + x) || x.endsWith("." + h))) return false;
    const t = tried[h];
    return !t || NOW_MS - Date.parse(t.at) > (t.ok ? 30 : 14) * DAY;
  }).slice(0, L.discoverPerRun);
  let added = 0;
  await pool(todo.map((c) => async () => {
    const h = hostOf(c.home);
    tried[h] = { at: NOW_ISO, ok: false };
    try {
      const page = await getHead(c.home);
      const links = feedLinks(page.html, page.url);
      const guesses = links.length ? links.slice(0, 2) : [new URL("feed/", c.home).toString(), new URL("rss", c.home).toString()];
      for (const u of guesses) {
        try {
          const r = await get(u, { accept: "application/rss+xml,application/atom+xml,text/xml;q=0.9,*/*;q=0.5" });
          if (!looksLikeFeed(r.body) || !parseFeed(r.body).items.length) continue;
          // Found: waits in state.auto.pending for the owner's approval (approvedFeeds) before it is read
          state.auto.pending.push({ host: h, id: "auto-" + h.replace(/[^a-z0-9]+/g, "-"), name: c.name, url: u, home: c.home, type: "film", lang: htmlLang(page.html) || c.lang || "", from: c.from, found: NOW_ISO });
          tried[h] = { at: NOW_ISO, ok: true, feed: u, pending: true };
          have.add(h);
          added++;
          return;
        } catch {}
      }
      tried[h].err = "no RSS found";
    } catch (e) {
      tried[h].err = String(e.message || e).slice(0, 80);
    }
  }), L.concurrency);
  return added;
}
const autoFound = await discoverFeeds();
// Approved pending feeds start being read; pending ones that became blocked are dropped
state.auto.pending = state.auto.pending.filter((p) => {
  const h = String(p.host || "").replace(/^www\./, "");
  if (autoBlocked(h)) return false;
  if (APPROVED.has(h) && state.auto.feeds.length < L.autoFeedsMax) {
    const { host, found, ...f } = p;
    state.auto.feeds.push({ ...f, added: NOW_ISO, approved: true });
    return false;
  }
  return true;
});

const tasks = [...podcastTasks(), ...searchTasks(), ...rssTasks(), ...youtubeTasks(), ...itunesTasks()];
const results = await pool(tasks, L.concurrency);
const taskLog = results.map((r, i) => tasks[i].label + " → " + (r.ok ? r.value : "error: " + (r.error?.message || r.error)));
results.forEach((r) => {
  if (!r.ok && stats.errs.length < 12 && !stats.errs.some((e) => e.endsWith(r.error?.message))) stats.errs.push(String(r.error?.message || r.error));
});

// ---------- chống trùng ----------
const seenFile = P("data", "feed", "seen.txt");
let seenText = "";
try {
  seenText = await fs.readFile(seenFile, "utf8");
} catch {}
const seen = new Set();
const seenLines = [];
const keepAfter = vnDay(new Date(NOW_MS - 400 * DAY));
for (const line of seenText.split("\n")) {
  const [k, d] = line.split(" ");
  if (!k) continue;
  if (d && d < keepAfter) continue;
  seen.add(k);
  seenLines.push(line);
}

// Bài đăng mạng xã hội: không phải bài báo, bỏ.
const SOCIAL = /(^|\.)(facebook\.com|fb\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|threads\.net|pinterest\.com|linkedin\.com)$/;
const AGGREGATOR = new Set(["news.google.com", "bing.com", "msn.com", "youtube.com", "podcasts.apple.com", "itunes.apple.com", "yahoo.com", "news.yahoo.com", "flipboard.com", "newsbreak.com", "ground.news"]);
const knownDomains = new Set([...SOURCES.map((s) => (s.domain || hostOf(s.url) || "").replace(/^www\./, "")), ...CFG.feeds.map((f) => hostOf(f.url))].filter(Boolean));
const filmDomains = new Set([...knownDomains, ...FILM_DOMAINS]);
const filmDomain = (d) => [...filmDomains].some((x) => d === x || d.endsWith("." + x));

const fresh = [];
const newKeys = [];
// General film news (directors, new films, the wider industry): stories from the configured film and
// cinematography outlets (feeds, YouTube channels, podcasts, site searches) that are not about cinematography.
// They go to a separate stream (data/film) shown in their own blocks, never in the cinematography lists.
// Search results, gear outlets, podcast episodes found by a name and automatically found feeds stay out.
const filmFresh = [];
const FILM_DAYS = L.filmDays ?? 14;
// "film": false on a source keeps it out of film news (FilmIsNow: TV clip compilations)
const NO_FILM = new Set([...CFG.feeds, ...CFG.youtube, ...CFG.podcasts].filter((s) => s.film === false).map((s) => s.id)
  .concat((CFG.siteSearches || []).filter((s) => s.film === false).map((s) => "Site: " + s.name)));
function filmNews(r, pt) {
  if (r.trust !== "film" && r.trust !== "craft") return false;
  if (NO_FILM.has(r.feed)) return false;
  const site = r.via === "gnews" && /^(Site|Projects|Awards): /.test(String(r.feed || ""));
  if (!site && r.via !== "rss" && r.via !== "yt" && r.via !== "pod") return false;
  if (String(r.feed || "").startsWith("auto-") || /photograph/i.test(r.src || "")) return false; // stills photography shows
  if (pt && NOW_MS - pt > FILM_DAYS * DAY) return false;
  // Awards searches: the headline names the festival or awards body searched ("Rotterdam" alone brings football)
  if (/^Awards: /.test(String(r.feed || ""))) { const b = AW_LABEL.get(r.feed), a = b && aliasOf(b); if (!a || !a.test(r.title)) return false; }
  // The film press gate (classify.mjs filmGate): cinema news only, no sport, music, politics, gossip, unscripted / talk / game-show
  // news, click lists, database pages or promotions
  const gate = filmGate({ p: r.pub, t: r.title, te: r.te || "", x: r.desc || "", contentSignals: r.contentSignals || {}, d: r.dom, u: r.url, trust: r.trust, sec: r.sec || 0, f: r.feed, ai: r.ai, l: r.lang || "", m: r.via === "pod" || r.via === "itunes" ? "a" : "" });
  r.filterTrace = gate.filterTrace || { lane: gate.lane || "film_press", action: gate.ok ? "accept" : "reject", matchedRules: gate.why ? [gate.why] : [], matchedField: "headline", shieldApplied: false, clusterKey: "", grayZone: false };
  r.lane = gate.lane || "film_press";
  r.pressCode = gate.ok ? "" : gate.code || "rejected";
  if (!gate.ok) return false;
  if (majorFeed(r)) return true; // the major film press: what the smart filter or the relaxed rules let in
  if (gate.pending || (gate.pillar && r.trust === "film" && r.via === "rss")) return true; // a film outlet's story with a subject, or one waiting for its translation (24 Dec 2026)
  if (r.sec) return true; // trade film/TV/awards section: no film word needed (13 Dec 2026)
  return site || hasFilm(r.title + " " + (r.desc || "")) || !!gate.filterTrace?.shieldApplied || gate.filterTrace?.matchedRules?.includes("actor-only-award-selection");
}
const rawBy = {};
for (const r of raws) rawBy[r.via] = (rawBy[r.via] || 0) + 1;
// Pre-classify only to identify selective-fetch candidates; final classification still runs through filmGate below.
for (const r of raws) {
  const pre = filmGate({ p:r.pub, t:r.title, te:r.te||"", x:r.desc||"", contentSignals:r.contentSignals||{}, d:r.dom, u:r.url, trust:r.trust });
  r.grayZone = !pre.filterTrace?.shieldApplied && !pre.filterTrace?.matchedRules?.some((x)=>/^(?:irrelevant|reject)_|outside_pillars|sport|music|gaming|politics|gossip|promotion|click|url-context-path/.test(x));
  setEntities(r);
  const quoted = String(r.title||"").match(/[“\"']([^”\"']{2,80})[”\"']/);
  r.canonicalFilm = quoted ? quoted[1].toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim() : "";
}
// Canonical cinematographer and director of a story: title, lead and URL slug (config/filter-v4.json aliases); run
// again for the stories whose lead was fetched
function setEntities(r) {
  const ids = extractCanonicalEntities({ title:r.title, leadText:r.contentSignals?.leadText||r.desc||"", contentSignals:r.contentSignals||{}, url:r.url });
  r.canonicalDoP = ids[0] || "";
  const entityText = [r.title,r.contentSignals?.leadText,r.contentSignals?.normalizedSlug].filter(Boolean).join(" ");
  r.canonicalDirector = (DIRECTOR_ALIASES.find((d) => d.re.test(entityText)) || {}).id || "";
}
// The gather integration harness uses a local HTTP fixture server. Never let selective article enrichment
// escape that isolated harness; the dedicated lead-fetch suite exercises successful, 403, 429 and timeout paths.
const leadFetchImpl = process.env.GATHER_REWRITE
  ? async () => ({ ok:false, status:403 })
  : globalThis.fetch;
await selectiveLeadFetch(raws, { fetchImpl:leadFetchImpl, skipFetchDomains: CFG.contentAware?.skipFetchDomains || [], maxFetches: CFG.contentAware?.maxFetchesPerRun || 25, concurrency: CFG.contentAware?.concurrency || 4, timeoutMs: CFG.contentAware?.timeoutMs || 4000 });
for (const r of raws) if (r.leadFetchStatus === "ok") setEntities(r);
// The major film press (27 Dec 2026): one address read from several sections of an outlet is one story, filed under TV
// only when no film or awards section carries it; then the smart filter judges what is new, once per address
const pressReport = newReport(NOW_ISO), pressSeen = new Set(), pressCache = loadAiCache(P("data", "feed", "press-ai.json"));
const outletOf = (r) => { const f = majorFeed(r); if (f) return pressReport.outlets[f.outlet || f.name]; if (r.via !== "rss" || !r.src) return null; return (pressReport.others[r.src] ||= { fetched: 0, seen: 0, old: 0, passed: 0, tv: 0, cine: 0, rejected: {} }); };
{
  const secs = new Map();
  for (const r of raws) if (majorFeed(r) && r.url) { const k = canonUrl(r.url); if (!secs.has(k)) secs.set(k, new Set()); secs.get(k).add(r.sec === "tv" ? "tv" : "film"); }
  const todo = [];
  for (const r of raws) {
    if (!majorFeed(r) || !r.url) continue;
    const cu = canonUrl(r.url), s = secs.get(cu);
    r.sec = s && s.size === 1 && s.has("tv") ? "tv" : 1;
    const pt = r.pub ? Date.parse(r.pub) : 0, tk = titleKey(r.title || "");
    if (seen.has(hash(cu)) || (tk && seen.has(hash("t:" + tk))) || (pt && NOW_MS - pt > FILM_DAYS * DAY) || !r.title || junkTitle(r.title, r.src)) continue;
    todo.push({ url: r.url, title: r.title, desc: r.desc || "", contentSignals: r.contentSignals, outlet: majorFeed(r).outlet || r.src, section: majorFeed(r).section || "" });
  }
  // The integration harness (GATHER_REWRITE) never calls out
  pressReport.ai = process.env.GATHER_REWRITE ? { judged: 0, kept: 0, rejected: 0, cached: 0, failed: "", skipped: true } : await judgePress(todo, { cache: pressCache, now: NOW_MS, maxItems: L.pressAiPerRun ?? 90, known: (await readJSON(P("data", "film", "latest.json"), [])).filter((x) => x.ai && x.ai.s && NOW_MS - Date.parse(x.at || 0) < 3 * DAY).map((x) => x.ai.s) });
  console.log("Major film press: " + todo.length + " new addresses, " + JSON.stringify(pressReport.ai));
  for (const r of raws) if (majorFeed(r) && r.url) { const v = verdictOf(pressCache, r.url, NOW_MS); if (v) { r.ai = v; if (v.k && v.tv === 0 && r.sec === "tv") r.sec = 1; if (v.tv) r.sec = "tv"; } }
}
for (const r of raws) {
  const po = outletOf(r);
  if (po && r.url) { const k = canonUrl(r.url); if (pressSeen.has(k)) continue; pressSeen.add(k); po.fetched++; }
  if (!r.title || !/^https?:\/\//i.test(r.url || "") || excludedPromo(r.title) || isPromo(r.title) || junkTitle(r.title, r.src)) { rej.junk++; continue; }
  if (SOCIAL.test(r.dom || "") || /^(facebook|instagram|tiktok|x|threads)$/i.test(r.src || "")) { rej.junk++; continue; }
  // a search result that links straight to a section, category, tag, search or pagination page (no article)
  if ((r.via === "gnews" || r.via === "bing") && !/(^|\.)news\.google\.com$/.test(hostOf(r.url)) && junkUrl(r.url)) { rej.junk++; continue; }
  const cu = r.direct === false ? r.url : canonUrl(r.url);
  if (!cu) { rej.junk++; continue; }
  const k1 = hash(cu);
  const tk = titleKey(r.title);
  const k2 = tk ? hash("t:" + tk) : "";
  if (seen.has(k1) || (k2 && seen.has(k2))) { rej.seen++; if (po) po.seen++; continue; }
  // No publication date from the source: take the one in the URL when there is one (marked pd: "url"), so an old
  // article is still dropped by maxAge or labelled old; with none at all the story is marked nd (date unknown) and the
  // site shows its collection time as such, never as a publication date.
  let pubFrom = "";
  if (!r.pub) { const ud = urlDate(r.url); if (ud) { r.pub = ud; pubFrom = "url"; } }
  const pt = r.pub ? Date.parse(r.pub) : 0;
  if (pt && r.maxAge && NOW_MS - pt > r.maxAge * DAY) { rej.old++; if (po) po.old++; continue; }
  // Filtered YouTube channels are judged on the title only: video descriptions list crew credits
  // ("Director of Photography: …") under every clip, including trivia games and red-carpet videos.
  // Judged on the title and the opening of the description (about what the snippet shows): some feeds carry whole
  // articles, where a passing "camera" or "shot" does not make a story about cinematography.
  const lede = String(r.desc || "").slice(0, L.judgeChars ?? 400);
  const text = r.title + " " + (r.via === "yt" && (r.trust === "film" || r.trust === "tech") ? "" : lede);
  let names = matchNames(text);
  // Watchlist names count outside cinematography outlets only next to film or camera context (common names)
  if (names.length && r.trust !== "core" && r.trust !== "craft" && !NAME_CONTEXT.test(text)) names = [];
  // A video on how a known film was shot carries the names of those who shot it
  const mk = r.via === "yt" || /(^|\.)youtube\.com$/.test(r.dom || "") ? makingOf(r.title, MAKING_FILMS) : null;
  if (mk) names = [...new Set([...names, ...mk.dop.filter((n) => WATCH.some((w) => w.name === n))])];
  const pressGate = filmGate({ p: r.pub, t: r.title, te: r.te || "", x: r.desc || "", contentSignals: r.contentSignals || {}, d: r.dom, u: r.url, trust: r.trust });
  const strong = hasStrong(text) || !!pressGate.filterTrace?.shieldApplied || ((r.via === "yt" || r.trust === "craft" || r.trust === "tech") && hasSociety(r.title)); // craft shield is derived by the unified gate
  if (pressGate.filterTrace) { r.filterTrace = pressGate.filterTrace; r.lane = pressGate.lane || pressGate.filterTrace.lane; }
  let ok;
  // Cinematography only. Cinematography outlets: their craft vocabulary is enough (they also post school, festival
  // and business news). Gear outlets: cine equipment or a specialised technique. Everything else: a cinematography
  // term, a watchlist DoP, or cine-specific gear.
  if (r.trust === "art") { rej.junk++; continue; } // photography & art sources are no longer gathered
  const tech = techStrong(text);
  if (!strong && isDeal(r.title)) { rej.deal++; continue; } // shop deals and gift guides
  const adj = ruleAdjust(r.title, text); // config/filter-rules.json: tier 2 words and headline penalties
  if (r.trust === "core" || mk && names.length) ok = true;
  else if (r.trust === "craft") ok = strong || tech || names.length > 0 || craftWords(text) || techTags(text).length > 0;
  else if (r.trust === "tech") ok = strong || names.length > 0 || tech;
  // Podcast episodes found by a watchlist name need a cinematography term: hosts share names with DoPs
  // ("Ben Davis & Kelly K Show"), and their shows talk about movies too.
  else if (r.qname) ok = names.includes(r.qname) && (strong || tech || (r.via !== "itunes" && (hasFilm(text) || filmDomain(r.dom || ""))));
  else ok = strong || tech || (names.length > 0 && r.via !== "itunes" && (hasFilm(text) || r.via === "yt")); // a watchlist DoP in a video title is enough
  // The cinematography gate (classify.mjs screen()): hard headline patterns, social prompts and source-tier strictness
  let screenWhy = "";
  if (ok) { const g = screen({ contentSignals: r.contentSignals, source: r.src, mk: mk && names.length ? mk.t : "", title: r.title, desc: r.desc || "", titleEn: r.te || "", trust: r.trust || "", names, dom: r.dom || "", feed: r.feed || "", sec: r.sec || "", url: r.url || "" }); if (!g.ok) { ok = false; screenWhy = g.why || "cinematography-screen"; } }
  if (ok && pressGate.filterTrace?.matchedRules?.includes("actor-only-award-selection")) ok = false;
  // Politics, casting, streaming lists, film music, celebrity features (filter-rules scope "cinematography"):
  // never in the cinematography stream unless the headline names a watchlist DoP or a cinematography term
  if (ok && adj.notCine && !names.length && !hasStrong(r.title)) ok = false;
  if (adj.drop) ok = false; // headline penalties (config/filter-rules.json) keep a story out of the cinematography stream
  // Film press: the rule from before the 5 Dec upgrades (filmNews only: film/craft outlets, recent, with film context).
  // Republisher and PR-wire copies are still never gathered (duplicates of the original articles).
  const film = !ok && filmNews(r, pt);
  if (po) {
    if (ok || film) { po.passed++; if (r.sec === "tv") po.tv++; if (ok) po.cine++; }
    else { const c = r.pressCode || (pt && NOW_MS - pt > FILM_DAYS * DAY ? "too_old" : "not_film_news"); po.rejected[c] = (po.rejected[c] || 0) + 1; }
  }
  if (!ok && !film) {
    rej.notCine++;
    if (filterTraceLog.length < 50) filterTraceLog.push({
      id: "f" + k1.slice(0, 10), title: clip(r.title, 120),
      lane: "reject", action: "reject",
      matchedRules: [...(pressGate.filterTrace?.matchedRules || []), ...(screenWhy ? [screenWhy] : [])],
      matchedField: screenWhy ? "headline" : (pressGate.filterTrace?.matchedField || "headline"),
      shieldApplied: !!pressGate.filterTrace?.shieldApplied, clusterKey: ""
    });
    continue;
  }
  const media = r.media || (r.via === "yt" ? "video" : "text");
  const kind = kindOf(r.title, r.desc || "", media);
  let sc = 0;
  if (names.length) sc += 5 + Math.min(names.length - 1, 2);
  if (hasStrong(r.title)) sc += FR.tier1.weight;
  else if (strong) sc += 1;
  sc += adj.add;
  if (["Interview", "Podcast", "Masterclass", "BTS"].includes(kind)) sc += 2;
  if (r.trust === "craft" || r.trust === "core") sc += 2;
  if (r.priority) sc += 4;
  if (pt && NOW_MS - pt < 3 * DAY) sc += 1;
  const snip = r.desc && norm(r.desc).slice(0, 40) !== norm(r.title).slice(0, 40) ? clip(r.desc, L.snippet) : "";
  const short = media === "video" && (/\/shorts\//.test(r.url) || /#shorts?\b/i.test(r.title));
  const item = {
    id: "f" + k1.slice(0, 10),
    t: clip(short ? r.title.replace(/\s*#shorts?\b/gi, "").trim() || r.title : r.title, 220),
    u: r.direct === false ? r.url : cleanUrl(r.url),
    s: clip(r.src || r.dom || "", 60),
    d: r.dom || "",
    p: r.pub || null,
    at: NOW_ISO,
    k: kind,
    m: media === "audio" ? "a" : media === "video" ? "v" : "t",
    l: (r.lang || "en").slice(0, 2),
    v: r.via,
    f: r.feed || "",
    sc,
    cv: RULES, // judged on the full text under this version of the cinematography rules
    lane: film ? (r.lane || "film_press") : "main_craft",
    filterTrace: r.filterTrace || { lane: "main_craft", action: "accept", matchedRules: names.length ? ["watchlist-dop"] : strong ? ["craft-signal"] : [], matchedField: "headline", shieldApplied: false, clusterKey: "" },
  };
  if (r.direct === false) item.gn = 1;
  if (r.sec) item.sec = r.sec; // trade film/TV/awards section: Film News without the gate
  if (r.ai && r.ai.w) item.kw = r.ai.w; // search words, written in the same pass
  if (film && r.ai) { const { w, ...v } = r.ai; void w; item.ai = v; } // the smart filter's verdict (press-ai.mjs)
  if (r.img) item.i = r.img;
  if (snip) item.x = snip;
  if (names.length) item.n = names;
  if (mk && names.length && !film) item.mk = mk.t;
  if (r.dur) item.du = r.dur;
  if (media === "audio" && /^https?:\/\//i.test(r.audio || "")) item.au = r.audio;
  if (media === "audio" && r.transcript) item.transcriptUrl = r.transcript;
  if (r.note) item.no = r.note;
  if (r.contentSignals) item.contentSignals = compactSignals(r.contentSignals); // no article text kept (cluster.mjs)
  if (r.canonicalDoP) item.canonicalDoP = r.canonicalDoP;
  if (r.canonicalDirector) item.canonicalDirector = r.canonicalDirector;
  if (r.canonicalFilm) item.canonicalFilm = r.canonicalFilm;
  if (r.leadFetchStatus) item.leadFetchStatus = r.leadFetchStatus;
  if (short) item.sh = 1; // vertical YouTube Short (Reels)
  if (pt && NOW_MS - pt > 60 * DAY) item.old = 1;
  if (pubFrom) item.pd = pubFrom;
  if (!pt) item.nd = 1;
  if (film) delete item.cv;
  seen.add(k1);
  if (k2) seen.add(k2);
  (film ? filmFresh : fresh).push({ item, keys: [k1, k2].filter(Boolean) });
}

fresh.sort((a, b) => b.item.sc - a.item.sc || Date.parse(b.item.p || 0) - Date.parse(a.item.p || 0));
const kept = fresh.slice(0, L.maxNewPerRun);
for (const f of kept) {
  for (const k of f.keys) newKeys.push(k + " " + vnDay(NOW));
  stats.byVia[f.item.v] = (stats.byVia[f.item.v] || 0) + 1;
  const h = state.feeds[f.item.f];
  if (h) h.n = (h.n || 0) + 1;
}
const items = kept.map((f) => f.item).sort((a, b) => Date.parse(b.p || 0) - Date.parse(a.p || 0) || b.sc - a.sc);
filmFresh.sort((a, b) => b.item.sc - a.item.sc || Date.parse(b.item.p || 0) - Date.parse(a.item.p || 0));
const filmKept = filmFresh.slice(0, L.filmPerRun ?? 120);
for (const f of filmKept) for (const k of f.keys) newKeys.push(k + " " + vnDay(NOW));
const filmItems = filmKept.map((f) => f.item).sort((a, b) => Date.parse(b.p || 0) - Date.parse(a.p || 0) || b.sc - a.sc);
const oldLatest = (await readJSON(path.join(FEED_DIR, "latest.json"), [])).filter((x) => !items.some((y) => y.id === x.id));
// Changes to stories already written (other day files): id → fields; drop: 1 removes the story
const patch = new Map();
const setPatch = (id, p) => patch.set(id, { ...(patch.get(id) || {}), ...p });

// ---------- audio files for podcast episodes gathered before the in-site player ----------
for (const x of [...items, ...oldLatest]) {
  if (x.m !== "a" || x.au) continue;
  const a = audioById.get(x.id);
  if (a) {
    x.au = a;
    setPatch(x.id, { au: a });
  }
}

// ---------- Google News links → publisher links ----------
// Google News RSS links (news.google.com/rss/articles/…) open the story through a JavaScript redirect.
// The publisher link is asked from the endpoint news.google.com itself uses: the article page carries a
// signature and timestamp, then batchexecute returns the link. With the real link the story gets its own
// image and can be read in the site's reader. Search results that turn out to be tag or section pages,
// or stories already gathered directly, are removed.
async function gnLink(link) {
  const id = String(link).split("?")[0].split("/").pop();
  if (!/^[\w-]{20,}$/.test(id)) throw new Error("not a Google News article link");
  const page = await get("https://news.google.com/articles/" + id + "?hl=en-US&gl=US&ceid=US:en", { accept: "text/html", headers: { Cookie: "CONSENT=YES+cb; SOCS=CAI" } });
  const sg = (page.body.match(/data-n-a-sg="([^"]+)"/) || [])[1];
  const tsv = (page.body.match(/data-n-a-ts="([^"]+)"/) || [])[1];
  if (!sg || !tsv) throw new Error("no signature on the article page");
  const req = [[["Fbv4je", JSON.stringify(["garturlreq", [["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], id, Number(tsv), sg]), null, "generic"]]];
  const r = await get("https://news.google.com/_/DotsSplashUi/data/batchexecute", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", Referer: "https://news.google.com/" }, body: "f.req=" + encodeURIComponent(JSON.stringify(req)) });
  let u = "";
  try {
    u = JSON.parse(JSON.parse(r.body.split("\n\n")[1])[0][2])[1];
  } catch {}
  if (!/^https?:\/\//i.test(u || "") || /(^|\.)google\.com$/.test(hostOf(u))) throw new Error("no publisher link returned");
  return u;
}
async function resolveGoogle(list, cap) {
  if (CFG.resolveGoogle === false || !cap) return 0;
  const todo = list.filter((x) => x.gn && !x._drop && (x.gnf || 0) < 2).slice(0, cap);
  let n = 0, fails = 0;
  await pool(todo.map((x) => async () => {
    if (fails >= 4) return; // throttled: try again next run
    try {
      const real = cleanUrl(await gnLink(x.u));
      const k = hash(canonUrl(real) || real);
      if (junkUrl(real) || blocked(hostOf(real), x.s) || seen.has(k)) {
        x._drop = 1;
        setPatch(x.id, { drop: 1 });
        return;
      }
      seen.add(k);
      newKeys.push(k + " " + vnDay(NOW));
      x.u = real;
      x.d = hostOf(real);
      delete x.gn;
      delete x.ni;
      const p = { u: real, d: x.d, gn: 0 };
      // A YouTube result found through Google News is a video (Reels, in-site player)
      if (/(^|\.)youtube\.com$/.test(x.d)) {
        x.m = p.m = "v";
        const th = ytThumb(real);
        if (th && !x.i) x.i = p.i = th;
        if (/\/shorts\//.test(real)) x.sh = p.sh = 1;
      }
      setPatch(x.id, p);
      n++;
    } catch (e) {
      fails++;
      x.gnf = (x.gnf || 0) + 1;
      setPatch(x.id, { gnf: x.gnf });
      if (fails === 1) stats.errs.push("google news link: " + (e.message || e));
    }
  }), 3);
  return n;
}
const gnNew = await resolveGoogle(items, L.resolveGooglePerRun ?? 30);
const gnOld = await resolveGoogle(oldLatest, L.resolveGoogleBackfill ?? 25);
for (let i = items.length - 1; i >= 0; i--) if (items[i]._drop) items.splice(i, 1);

// ---------- thumbnails ----------
// Stories with no picture in their feed: read og:image on the original page (newest first, then older ones).
// Pages that refuse GitHub's servers (bot protection, rate limits) are read once more through Jina Reader, which
// loads them in a real browser; it allows about 20 requests a minute, so at most L.ogReaderPerRun calls per run,
// 3.5 s apart. ni counts failed attempts; a story is tried up to IMG_TRIES times over later runs.
// Not tried: Google News links (redirect pages), YouTube (picture from the video id), Apple Podcasts, MSN.
const NOIMG = /(^|\.)(news\.google\.com|youtube\.com|podcasts\.apple\.com|msn\.com)$/;
const IMG_TRIES = 6;
let readerLeft = L.ogReaderPerRun ?? 8;
let readerNext = 0;
async function readerHTML(u) {
  if (readerLeft <= 0) throw new Error("reader budget used");
  readerLeft--;
  const slot = Math.max(Date.now(), readerNext);
  readerNext = slot + 3500;
  if (slot > Date.now()) await sleep(slot - Date.now());
  stats.req++;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 25000);
  try {
    const target = "https://r.jina.ai/" + u;
    const r = await fetch(REWRITE ? REWRITE + encodeURIComponent(target) : target, { headers: { "X-Return-Format": "html", "X-Timeout": "15" }, signal: ac.signal });
    if (!r.ok) throw new Error("reader HTTP " + r.status);
    stats.ok++;
    return await r.text();
  } catch (e) {
    stats.fail++;
    throw new Error(e.name === "AbortError" ? "reader timed out" : e.message || String(e));
  } finally {
    clearTimeout(t);
  }
}
// Last resort: Bing News often carries a thumbnail for the same story (News:Image); exact-title search, same URL.
let bingImgLeft = L.ogBingPerRun ?? 16;
async function bingImage(x) {
  const want = canonUrl(x.u);
  const host = hostOf(x.u).replace(/^www\./, "");
  // Bing answers a query with no results with an HTML page, so the site-restricted query goes first, then the bare title
  for (const q of [clip(x.t, 110) + " site:" + host, clip(x.t, 110)]) {
    if (bingImgLeft <= 0) throw new Error("bing budget used");
    bingImgLeft--;
    const r = await get("https://www.bing.com/news/search?q=" + encodeURIComponent(q) + "&format=rss&setlang=en-US&cc=US", { accept: "application/rss+xml,text/xml;q=0.9,*/*;q=0.5", retries: 0 });
    if (!looksLikeFeed(r.body)) continue;
    const hit = parseFeed(r.body).items.find((it) => it.img && canonUrl(bingTarget(it.link)) === want);
    if (hit) return httpsImage(hit.img);
  }
  return "";
}
let imgNotes = 0;
async function pageImage(x) {
  const why = [];
  try {
    const r = await getHead(x.u, 300000, true);
    const article = r.html.match(/<article\b[\s\S]*?(?:<\/article>|$)/i)?.[0];
    const img = metaImage(r.html, r.url) || (article && bodyImage(article, r.url));
    if (img) return img;
    why.push("no og:image");
  } catch (e) {
    why.push(e.message || String(e));
  }
  try {
    const html = await readerHTML(x.u);
    const img = metaImage(html, x.u) || bodyImage(html, x.u);
    if (img) return img;
    why.push("reader: no picture (" + html.length + " bytes: " + html.replace(/\s+/g, " ").slice(0, 90) + ")");
  } catch (e) {
    why.push(e.message || String(e));
  }
  try {
    const img = await bingImage(x);
    if (img) return img;
    why.push("bing: no match");
  } catch (e) {
    why.push("bing " + (e.message || e));
  }
  if (imgNotes++ < 3) stats.errs.push("thumbnail " + hostOf(x.u) + ": " + why.join("; "));
  throw new Error(why.join("; "));
}
// Per-site breaker: a site whose pages gave no picture through the whole chain (page, reader, Bing) 3 runs in a row
// is left alone for a day, doubling up to 7 days (state.imgHosts); one success clears it. Without it, sites that
// always refuse (402/403/451 to servers) were retried for every story on every run: about 20 failed requests and
// 30 s per run, and the failed-request share Pipeline health reads.
const imgHosts = (state.imgHosts ||= {});
const imgHostOf = (x) => hostOf(x.u).replace(/^www\./, "");
function imgHostCooling(h) { const e = imgHosts[h]; return !!(e && e.until && Date.parse(e.until) > NOW_MS); }
let imgSkipped = 0;
async function enrich(list, cap) {
  list = list.filter((x) => !x._drop);
  for (const x of list) {
    if (x.m === "t" && x.i && genericArt(x.i)) delete x.i;
    if (!x.i && x.v === "yt") {
      const t = ytThumb(x.u);
      if (t) {
        x.i = t;
        setPatch(x.id, { i: t });
      }
    }
  }
  const want = list.filter((x) => !x.i && (x.ni || 0) < IMG_TRIES && !x.gn && /^https:\/\//.test(x.u || "") && !NOIMG.test(hostOf(x.u)));
  const todo = want.filter((x) => !imgHostCooling(imgHostOf(x))).sort((a, b) => (a.ni || 0) - (b.ni || 0)).slice(0, cap);
  imgSkipped += want.length - want.filter((x) => !imgHostCooling(imgHostOf(x))).length;
  const res = await pool(todo.map((x) => () => pageImage(x)), L.concurrency);
  let n = 0;
  const runOk = {}, runFail = {};
  res.forEach((r, k) => {
    const x = todo[k], h = imgHostOf(x);
    if (r.ok && r.value) {
      x.i = r.value;
      delete x.ni;
      n++;
      runOk[h] = 1;
    } else { x.ni = (x.ni || 0) + 1; runFail[h] = 1; }
    setPatch(x.id, x.i ? { i: x.i } : { ni: x.ni });
  });
  for (const h of Object.keys(runOk)) delete imgHosts[h];
  for (const h of Object.keys(runFail)) {
    if (runOk[h]) continue;
    const e = (imgHosts[h] ||= { f: 0 });
    e.f++;
    e.last = NOW_ISO;
    if (e.f >= 3) e.until = new Date(NOW_MS + Math.min(7, 2 ** (e.f - 3)) * DAY).toISOString();
  }
  return n;
}
const imgNew = await enrich(items, L.ogPerRun);
const imgOld = await enrich(oldLatest, L.ogBackfill);
// Wave 2 Part 3: extract YouTube/Vimeo embeds for article-backed videos & recover podcast MP3s (0 AI tokens)
if (process.env.GATHER_RESOLVE_MEDIA !== "0") {
  const mediaFetch = (u, o) => fetch(REWRITE ? REWRITE + encodeURIComponent(u) : u, o);
  await resolveGatheredMedia(items, { fetchImpl: mediaFetch, maxVideoFetches: L.videoEmbedPerRun ?? 12, maxPodLookups: L.podRecoverPerRun ?? 10 });
}

// ---------- English translation of non-English titles and snippets ----------
// Google Translate's free endpoint (no key, unofficial). When it fails or throttles, stories keep their
// original text and are tried again on a later run. te: English title, xe: English snippet, tr: detected language.
async function translateOne(text) {
  const r = await get("https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=" + encodeURIComponent(text), { accept: "application/json" });
  const j = JSON.parse(r.body);
  return { text: (j[0] || []).map((seg) => (seg && seg[0]) || "").join("").trim(), from: String(j[2] || "") };
}
// A headline in a script other than Latin (Cyrillic, Arabic, Thai, Japanese, Chinese, Korean)
const NON_LATIN = /[\u0400-\u04FF\u0600-\u06FF\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;
// An answer that cannot be right: no text, or "English" for a headline in another script (the endpoint sometimes
// answers so under load: 13 Chinese and 1 Vietnamese stories were left untranslated for good, Dec 2026)
const badTranslation = (x, r) => !r.text || (/^en/i.test(r.from || "") && (NON_LATIN.test(x.t) || norm(r.text.split(/\n\s*\n/)[0] || "") === norm(x.t)));
async function translateItems(list, cap) {
  if (CFG.translate === false || !cap) return 0;
  // Not translated yet, or marked English after such an answer (tr "en" without te): tried again, 3 times at most
  const due = (x) => (x.trn || 0) < 3 && (!x.tr || (x.tr === "en" && !x.te));
  const todo = list.filter((x) => !x._drop && x.l && x.l !== "en" && due(x)).slice(0, cap);
  let n = 0, fails = 0;
  for (const x of todo) {
    if (fails >= 3) break; // throttled: stop for this run
    try {
      const r = await translateOne((x.x ? x.t + "\n\n" + x.x : x.t).slice(0, 1800));
      if (badTranslation(x, r)) {
        // tried again on a later run; after the third such answer the story keeps its own language, untranslated
        const k = (x.trn || 0) + 1, p = { trn: k };
        if (k >= 3) p.tr = x.l; // given up: the story keeps its own language
        Object.assign(x, p);
        patch.set(x.id, { ...(patch.get(x.id) || {}), ...p });
        await sleep(250);
        continue;
      }
      const parts = r.text.split(/\n\s*\n/);
      const p = { tr: (r.from || x.l).toLowerCase().slice(0, 5) };
      if (p.tr !== "en") {
        const te = clip(parts[0] || "", 220);
        const xe = x.x && parts.length > 1 ? clip(parts.slice(1).join(" "), L.snippet) : "";
        if (te && norm(te) !== norm(x.t)) p.te = te;
        if (xe) p.xe = xe;
      }
      Object.assign(x, p);
      patch.set(x.id, { ...(patch.get(x.id) || {}), ...p });
      n++;
    } catch (e) {
      fails++;
      stats.errs.push("translate: " + (e.message || e));
    }
    await sleep(250); // one at a time: the endpoint throttles bursts
  }
  return n;
}
const trNew = await translateItems(items, L.translatePerRun ?? 40);
const trOld = await translateItems(oldLatest, L.translateBackfill ?? 40);
// ---------- general film news (data/film): publisher links, images, translations on a smaller budget ----------
const FILM_DIR = P("data", "film");
const oldFilm = (await readJSON(path.join(FILM_DIR, "latest.json"), [])).filter((x) => !filmItems.some((y) => y.id === x.id));
const gnFilm = (await resolveGoogle(filmItems, L.filmResolvePerRun ?? 10)) + (await resolveGoogle(oldFilm, 5));
const imgFilm = (await enrich(filmItems, L.filmOgPerRun ?? 15)) + (await enrich(oldFilm, 5));
const trFilm = (await translateItems(filmItems, L.filmTranslatePerRun ?? 10)) + (await translateItems(oldFilm, L.filmTranslateBackfill ?? 5));
// Google News may become a video only after URL resolution and translation.
for (const list of [items, filmItems]) {
  for (let i = list.length - 1; i >= 0; i--) if (!videoInScope(list[i])) list.splice(i, 1);
}
const filmLatest = [...filmItems, ...oldFilm]
  .filter((x) => !x._drop && videoInScope(x))
  .filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i)
  .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0) || Date.parse(b.p || 0) - Date.parse(a.p || 0))
  .slice(0, L.filmLatest ?? 400);
// Technical topics (Tech tab): on the original and the English title and snippet
const tagsOf = (x) => techTags([x.t, x.te].filter(Boolean).join(" "), [x.x, x.xe].filter(Boolean).join(" "));
for (const x of items) {
  const tg = tagsOf(x);
  if (tg.length) x.tg = tg;
}
function applyPatch(list) {
  let changed = false;
  for (let i = list.length - 1; i >= 0; i--) {
    const x = list[i];
    const p = patch.get(x.id);
    if (!p) continue;
    if (p.drop) {
      list.splice(i, 1);
      changed = true;
      continue;
    }
    if (p.ov && applyOverride(x, p.ov)) changed = true;
    if (p.i && x.i !== p.i) {
      x.i = p.i;
      delete x.ni;
      changed = true;
    } else if (p.ni && !x.i && (x.ni || 0) < p.ni) {
      x.ni = p.ni;
      changed = true;
    }
    for (const k of ["tr", "trn", "te", "xe", "u", "d", "au", "gnf", "m", "sh"]) {
      if (p[k] && x[k] !== p[k]) {
        x[k] = p[k];
        changed = true;
      }
    }
    if (p.gn === 0 && x.gn) {
      delete x.gn;
      if (!p.ni) delete x.ni;
      changed = true;
    }
  }
  return changed;
}

// ---------- ghi file ----------
const today = vnDay(NOW);
// A stricter video filter can remove a clip from latest while its URL remains
// marked as seen. Recheck named DoP videos only inside the current time window.
// Keep the original dates and skip enrichment, so these never count as new.
const oldest = oldLatest.at(-1)?.at;
if (oldLatest.length < L.latest && Number.isFinite(Date.parse(oldest))) {
  const known = new Set([...items, ...oldLatest].map(x => x.id));
  const firstDay = vnDay(oldest);
  for (const file of await fs.readdir(DAYS_DIR)) {
    if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(file) || file.slice(0, 10) < firstDay || file.slice(0, 10) > today) continue;
    const rows = await readJSON(path.join(DAYS_DIR, file), []);
    if (!Array.isArray(rows)) continue;
    for (const x of rows) {
      if (x?.m !== "v" || !Array.isArray(x.n) || !x.n.length || !x.id || known.has(x.id)) continue;
      if (!x.at || x.at < oldest || x.at > NOW_ISO || x.hid || x.lane === "rejected" || x.aiLane === "rejected" || x.aiExclusion) continue;
      if (syndicated(x.d, x.s) || !screenStored(x).ok) continue;
      known.add(x.id);
      oldLatest.push(x);
    }
  }
}
// Manual corrections (config/overrides.json): applied to new and recent stories, and to their day files via the patch
const OVR = loadOverrides(ROOT);
if (OVR.bad.length) stats.errs.push("overrides: " + OVR.bad.slice(0, 3).join("; "));
if (OVR.size) for (const x of [...items, ...oldLatest, ...filmItems, ...oldFilm]) {
  const rule = overrideOf(OVR, x);
  if (rule && applyOverride(x, rule)) setPatch(x.id, { ov: rule });
}
const dayFile = path.join(DAYS_DIR, today + ".json");
const dayItems = [...items.filter((x) => !x._drop), ...(await readJSON(dayFile, []))];
applyPatch(dayItems);
// The newest list holds what the pages show: a story that is not about shooting films (phones, firmware, streaming kit,
// shops, namesakes) stays in its day file and in Search, and leaves room here for the ones that are (js/cinegate.js)
const GATE_CTX = gateContext(FEST_DATA, { names: WATCH });
const latest = [...items, ...oldLatest]
  .filter((x) => !x._drop && videoInScope(x) && cineVerdict(x, GATE_CTX).keep)
  .filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i)
  .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0) || Date.parse(b.p || 0) - Date.parse(a.p || 0))
  .slice(0, L.latest);
// Story clusters (cl) over both streams, last 72 hours: "Related coverage" in the reader
// Representative of a cluster: the best source tier (taxonomy.mjs); republisher copies take no part
const SRC_IX = sourceIndex(CFG);
// Story types (kindOf) changed (KIND_V in classify.mjs): every story already archived is typed again once, in the
// cinematography days, latest.json and the film press files, so Interviews, BTS, Podcasts… follow the current rules.
// Stories corrected by hand (config/overrides.json, ov) keep their type. Only the type changes; nothing is removed.
async function retypeArchive() {
  if (state.kindV === KIND_V) return;
  const media = (x) => (x.m === "a" ? "audio" : x.m === "v" ? "video" : "text");
  let n = 0;
  const fix = (L) => { let c = 0; for (const x of L) { if (!x || x.ov || !x.t) continue; const k = kindOf(x.t, x.x || "", media(x)); if (k !== x.k) { x.k = k; c++; } } n += c; return c; };
  const files = [
    ...(await fs.readdir(DAYS_DIR)).filter((f) => f.endsWith(".json")).map((f) => path.join(DAYS_DIR, f)),
    ...(await fs.readdir(path.join(FILM_DIR, "days")).catch(() => [])).filter((f) => f.endsWith(".json")).map((f) => path.join(FILM_DIR, "days", f)),
    path.join(FEED_DIR, "latest.json"),
    path.join(FILM_DIR, "latest.json"),
  ];
  for (const f of files) {
    const L = await readJSON(f, null);
    if (Array.isArray(L) && fix(L)) await writeLines(f, L);
  }
  state.kindV = KIND_V;
  await writePretty(path.join(FEED_DIR, "state.json"), state);
  console.log(`Story types: rules v${KIND_V}, ${n} archived stories typed again.`);
}
// Film press archive (data/film/days/YYYY-MM-DD.json, by collection day in Vietnam time, like data/feed/days):
// latest.json keeps only the newest L.filmLatest stories, so every film story is also kept in its day file.
// Stories still in latest.json are written again each run (newer picture, translation or publisher link win);
// stories already gone from latest.json stay as they are in their day file. Day files older than L.filmKeepDays
// (default 365) are deleted: the film press is not kept forever (the cinematography archive is). The weekly backup
// (backup.yml) keeps the deleted days for four more weeks. data/film/index.json lists the days for the page.
async function writeFilmDays() {
  const dir = path.join(FILM_DIR, "days");
  await fs.mkdir(dir, { recursive: true });
  const byDay = {};
  for (const x of filmLatest) { const d = vnDay(x.at || NOW_ISO); (byDay[d] ||= []).push(x); }
  for (const [d, list] of Object.entries(byDay)) {
    const f = path.join(dir, d + ".json");
    const old = await readJSON(f, []);
    const fresh = new Map(list.map((x) => [x.id, x]));
    const merged = [...list, ...old.filter((x) => !fresh.has(x.id))].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0) || Date.parse(b.p || 0) - Date.parse(a.p || 0));
    applyClusterMeta(merged);
    await writeLines(f, merged);
  }
  const keep = L.filmKeepDays ?? 365;
  const cut = vnDay(new Date(NOW_MS - keep * DAY));
  const days = [];
  for (const f of (await fs.readdir(dir)).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort()) {
    const d = f.slice(0, 10);
    if (d < cut) { await fs.rm(path.join(dir, f)); continue; }
    days.push([d, (await readJSON(path.join(dir, f), [])).length]);
  }
  days.reverse();
  await fs.writeFile(path.join(FILM_DIR, "index.json"), JSON.stringify({ v: 1, updatedAt: NOW_ISO, keepDays: keep, total: days.reduce((n, d) => n + d[1], 0), days }) + "\n");
}
const both = [...latest, ...filmLatest];
for (const x of both) if (syndicated(x.d, x.s)) clearCluster(x);
const nClusters = clusterStories(both.filter((x) => !syndicated(x.d, x.s)), NOW_MS, 72, (x) => tierOf(x, SRC_IX.get(String(x.s || "").toLowerCase()) || null));
const clusterMeta = new Map(both.filter((x) => x.cl && x.clv === 2).map((x) => [x.id, { cl: x.cl, clv: 2, cr: x.cr || undefined, relatedCoverage: x.relatedCoverage || undefined, filterTrace: x.filterTrace || undefined }]));
function applyClusterMeta(list) {
  let changed = false;
  for (const x of list) {
    const state = () => JSON.stringify([x.cl, x.clv, x.cr, x.relatedCoverage, x.filterTrace]);
    const before = state();
    clearCluster(x);
    const meta = clusterMeta.get(x.id);
    if (meta) { x.cl = meta.cl; x.clv = 2; if (meta.cr) x.cr = 1; if (meta.relatedCoverage) x.relatedCoverage = meta.relatedCoverage; if (meta.filterTrace) x.filterTrace = meta.filterTrace; }
    if (before !== state()) changed = true;
  }
  return changed;
}
applyClusterMeta(dayItems);
console.log("Story clusters: " + nClusters);

const index = await readJSON(path.join(FEED_DIR, "index.json"), { days: [] });
const dayMap = new Map(index.days || []);
if (dayItems.length) dayMap.set(today, dayItems.length);
const days = [...dayMap.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));

// Tên miền mới bắt gặp (chưa có trong danh sách nguồn)
const domains = await readJSON(path.join(FEED_DIR, "domains.json"), { items: {} });
for (const it of items) {
  const d = it.d;
  if (it.v !== "bing" && it.v !== "gnews") continue;
  if (!d || AGGREGATOR.has(d) || knownDomains.has(d) || [...knownDomains].some((x) => d.endsWith("." + x))) continue;
  const e = (domains.items[d] ||= { s: it.s, first: NOW_ISO, n: 0, l: [] });
  e.n++;
  e.last = NOW_ISO;
  e.s = e.s || it.s;
  if (!e.l.includes(it.l)) e.l.push(it.l);
  if (!it.gn) {
    e.t = it.t;
    e.u = it.u;
  } else if (!e.t) e.t = it.t;
}
domains.updatedAt = NOW_ISO;

const run = {
  at: NOW_ISO,
  ms: Date.now() - t0,
  req: stats.req,
  fail: stats.fail,
  raw: stats.raw,
  added: items.length,
  film: filmItems.filter((x) => !x._drop).length,
  skipped: fresh.length - kept.length,
  via: stats.byVia,
  pods: discovered,
  feedsFound: autoFound,
  img: imgNew + imgOld,
  imgSkip: imgSkipped || undefined,
  award: awardRun.names.length ? { active: awardRun.active, searched: awardRun.names } : undefined,
  tr: trNew + trOld,
  gn: gnNew + gnOld,
  rej,
  filterTrace: filterTraceLog,
  errs: stats.errs.slice(0, 10),
};
const runs = [run, ...(await readJSON(path.join(FEED_DIR, "runs.json"), []))].slice(0, 120);

index.updatedAt = NOW_ISO;
// heartbeat: every clean run, with or without new stories (the page dates "Updated …" from the later of the two)
index.lastCheckedAt = NOW_ISO;
index.days = days;
index.total = days.reduce((s, d) => s + d[1], 0);
index.last = { at: NOW_ISO, added: items.length, req: stats.req, fail: stats.fail };

// Automatically found feeds that keep failing are dropped (their site is tried again in 14 days),
// and so are the ones for sites read through a Google News site search.
{
  const siteHosts = new Set([...(CFG.siteSearches || []).map((s) => String(s.site).replace(/^www\./, "")), ...CFG.feeds.map((f) => hostOf(f.url))]);
  state.auto.feeds = state.auto.feeds.filter((f) => {
    const host = hostOf(f.home || f.url);
    const h = state.feeds[f.id];
    const why = siteHosts.has(host) ? "read through the configured feeds or a site search" : h && (h.fails || 0) >= 6 ? "feed kept failing (" + (h.lastErr || "error") + ")" : "";
    if (why) state.auto.tried[host] = { at: NOW_ISO, ok: false, err: why };
    return !why;
  });
}
// Health records of sources no longer in the configuration (renamed or removed) are forgotten
{
  const live = new Set([...CFG.feeds, ...state.auto.feeds, ...CFG.podcasts, ...state.discovered.podcasts, ...CFG.youtube].map((x) => x.id));
  for (const k of Object.keys(state.feeds)) if (!live.has(k)) delete state.feeds[k];
}

state.updatedAt = NOW_ISO;
state.config = {
  feeds: CFG.feeds.map((f) => ({ id: f.id, name: f.name, type: f.type, core: !!f.core, lang: f.lang, url: f.url, region: f.region, note: f.note, alt: f.alt ? true : undefined })),
  podcasts: [...CFG.podcasts.map((p) => ({ id: p.id, name: p.name, core: !!p.core })), ...state.discovered.podcasts.map((p) => ({ id: p.id, name: p.name, discovered: true }))],
  youtube: CFG.youtube.map((c) => ({ id: c.id, handle: c.handle || "", name: c.name || "", channelId: c.channelId || "", filter: c.filter, core: !!c.core, region: c.region, note: c.note })),
  auto: state.auto.feeds.map((f) => ({ id: f.id, name: f.name, url: f.url, home: f.home, from: f.from, lang: f.lang, added: f.added, blocked: autoBlocked(hostOf(f.home || f.url)) || undefined })),
  pending: state.auto.pending.map((p) => ({ host: p.host, name: p.name, url: p.url, home: p.home, from: p.from, found: p.found })),
  sites: (CFG.siteSearches || []).map((x) => ({ name: x.name, site: x.site, days: x.days || 30, type: x.type || "craft", core: !!x.core, region: x.region, note: x.note })),
  queries: { general: CFG.general.length, native: CFG.native.length, names: WATCH.length },
};

console.log(`Gather ${NOW_ISO}: ${stats.req} requests (${stats.fail} failed), ${stats.raw} raw items, ${items.length} new${fresh.length > kept.length ? ", " + (fresh.length - kept.length) + " left for next run" : ""}, ${Date.now() - t0} ms.`);
for (const [v, n] of Object.entries(stats.byVia)) console.log(`  ${v}: ${n} new / ${rawBy[v] || 0} raw`);
console.log(`Images: ${items.filter((x) => x.i).length}/${items.length} new items have one, ${imgOld} added to older items. New RSS feeds found: ${autoFound} (${state.auto.feeds.length} in total). Translated to English: ${trNew} new, ${trOld} older. Google News links resolved: ${gnNew} new, ${gnOld} older.`);
console.log("Tasks:\n  " + taskLog.join("\n  "));
if (stats.errs.length) console.log("Errors:\n  " + stats.errs.join("\n  "));
for (const it of items.slice(0, 15)) console.log(`  + [${it.k}] ${it.t} — ${it.s}${it.n ? " · " + it.n.join(", ") : ""}`);
console.log(`Film news: ${filmItems.length} new${filmFresh.length > filmKept.length ? ", " + (filmFresh.length - filmKept.length) + " left for next run" : ""}, ${filmLatest.length} kept (images ${imgFilm}, translated ${trFilm}, Google News links resolved ${gnFilm}).`);
for (const it of filmItems.slice(0, 8)) console.log(`  ~ [${it.k}] ${it.t} — ${it.s}`);

if (!DRY) {
  if (dayItems.length) await writeLines(dayFile, dayItems);
  // Persist the same duplicate-cluster version to recent archive days, not just latest.json, so older loaded pages
  // also collapse duplicate coverage consistently. Stories outside the rolling cluster window lose stale labels.
  {
    const cut = vnDay(new Date(NOW_MS - 72 * 36e5));
    for (const name of (await fs.readdir(DAYS_DIR)).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n) && n.slice(0, 10) >= cut && n.slice(0, 10) !== today)) {
      const file = path.join(DAYS_DIR, name), arr = await readJSON(file, null);
      if (Array.isArray(arr) && applyClusterMeta(arr)) await writeLines(file, arr);
    }
  }
  // Images, translations, audio files, publisher links and removals for stories of earlier days
  const byId = new Map([...items, ...oldLatest].map((x) => [x.id, x]));
  const otherDays = new Set([...patch.keys()].map((id) => byId.get(id)).filter(Boolean).map((x) => vnDay(x.at)).filter((d) => d !== today));
  for (const d of otherDays) {
    const f = path.join(DAYS_DIR, d + ".json");
    const arr = await readJSON(f, null);
    if (arr && applyPatch(arr)) {
      await writeLines(f, arr);
      if (dayMap.has(d)) dayMap.set(d, arr.length);
    }
  }
  index.days = [...dayMap.entries()].filter((d) => d[1] > 0).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  index.total = index.days.reduce((s, d) => s + d[1], 0);
  await writeLines(path.join(FEED_DIR, "latest.json"), latest);
  const { days: dl, ...head } = index;
  await fs.writeFile(path.join(FEED_DIR, "index.json"), JSON.stringify(head).slice(0, -1) + ',"days":[\n' + dl.map((x) => JSON.stringify(x)).join(",\n") + "\n]}\n");
  await writePretty(path.join(FEED_DIR, "state.json"), state);
  await writePretty(path.join(FEED_DIR, "domains.json"), domains);
  await writeLines(path.join(FEED_DIR, "runs.json"), runs);
  await fs.writeFile(path.join(FEED_DIR, "press-report.json"), JSON.stringify(pressReport) + "\n");
  if (Object.keys(pressCache.entries).length) saveAiCache(P("data", "feed", "press-ai.json"), pressCache, { maxEntries: 12000, ttlDays: 120, now: NOW_MS });
  await fs.mkdir(FILM_DIR, { recursive: true });
  await writeLines(path.join(FILM_DIR, "latest.json"), filmLatest);
  await writeFilmDays();
  await retypeArchive();
  await fs.writeFile(seenFile, [...seenLines, ...newKeys].join("\n") + "\n");
}
