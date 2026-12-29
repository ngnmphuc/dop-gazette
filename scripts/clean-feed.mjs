#!/usr/bin/env node
// Dọn lại dữ liệu điểm tin đã gom sau khi sửa bộ lọc: bỏ HTML trong đoạn trích, lọc lại tin không liên quan,
// phân loại lại, tính lại số tin mỗi ngày. Chạy lại bao nhiêu lần cũng được: node scripts/clean-feed.mjs
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { norm, stripHtml, clip, readJSON, writeLines } from "./lib/util.mjs";
import { hasStrong, kindOf, nameMatcher, isPromo, junkTitle, junkUrl, techTags, isDeal, isCineShow, RULES, screenStored, filmGate } from "./lib/classify.mjs";
import { evaluateEditorialGate } from "./lib/editorial-gate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FEED = path.join(ROOT, "data", "feed");
const WATCH = (await readJSON(path.join(ROOT, "data", "watchlist.json"), { names: [] })).names || [];
const match = nameMatcher(WATCH);
const SEARCH = new Set(["bing", "gnews", "itunes"]);
const CFG = (await readJSON(path.join(ROOT, "config", "gather.json"), { feeds: [] })) || { feeds: [] };
// Where a story comes from decides how strict the cinematography check is (same rules as the gatherer):
// craft = cinematography outlet (its craft vocabulary is enough), tech = gear outlet or gear search
// (cine equipment or technique), film = everything else (cinematography term, watchlist DoP or cine gear).
// Sources removed from the config count as film.
// core = cinematography-only outlet: every story stays.
const SITE = new Map((CFG.siteSearches || []).map((x) => ["Site: " + x.name, x.core ? "core" : x.type === "craft" || !x.type ? "craft" : "film"]));
const FEEDS = new Map((CFG.feeds || []).map((f) => [f.id, f.core ? "core" : f.type]));
const POD = new Map((CFG.podcasts || []).map((p) => [p.id, p.core ? "core" : "craft"]));
const YT = new Map((CFG.youtube || []).map((c) => [c.id, c]));
function modeOf(x) {
  const f = String(x.f || "");
  if (x.v === "rss") return { core: "core", craft: "craft", tech: "tech" }[FEEDS.get(f)] || "film";
  if (x.v === "yt") { const c = YT.get(f); return c && !c.section ? (c.core ? "core" : { all: "craft", tech: "tech" }[c.filter] || "film") : "film"; }
  if (x.v === "pod") return POD.get(f) || (isCineShow(x.s) ? "craft" : "film");
  if (SITE.has(f)) return SITE.get(f);
  if (f.startsWith("Tech: ")) return "tech";
  return "film";
}
// Outlets the reader asked to leave out
const BLOCK = (CFG.blockDomains || []).map((d) => String(d).toLowerCase().replace(/^www\./, ""));
const blocked = (x) => {
  const d = String(x.d || "").toLowerCase().replace(/^www\./, "");
  const s = norm(String(x.s || "")).replace(/[^a-z0-9]/g, "");
  return BLOCK.some((b) => d === b || d.endsWith("." + b) || (s && s.startsWith(b.split(".")[0])));
};
// Same rule as the gatherer: a watchlist name in a story from a known film outlet is enough
const SOURCES = (await readJSON(path.join(ROOT, "data", "sources.json"), { items: [] })).items || [];
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^(www|m|amp|mobile)\./, ""); } catch { return ""; } };
const known = new Set([...SOURCES.map((s) => (s.domain || hostOf(s.url) || "").replace(/^www\./, "")), ...CFG.feeds.map((f) => hostOf(f.url))].filter(Boolean));
let dropped = 0, changed = 0;
// A story that fails the cinematography check but comes from a configured film or cinematography outlet moves to
// general film news (data/film), as the gatherer does with new stories (filmNews in gather.mjs).
const DAY = 86400000;
const FILM_DAYS = (CFG.limits || {}).filmDays ?? 14;
const NO_FILM = new Set([...CFG.feeds, ...(CFG.youtube || []), ...(CFG.podcasts || [])].filter((s) => s.film === false).map((s) => s.id));
const toFilm = new Map();
function filmOK(x, mode) {
  if (mode !== "film" && mode !== "craft") return false;
  const f = String(x.f || "");
  const site = SITE.has(f);
  const configured = site || (x.v === "rss" && FEEDS.has(f)) || (x.v === "yt" && YT.has(f)) || x.v === "pod";
  if (!configured || NO_FILM.has(f) || /photograph/i.test(x.s || "")) return false;
  const when = Date.parse(x.p || x.at || "");
  if (when && Date.now() - when > FILM_DAYS * DAY) return false;
  return filmGate({ t: x.t || "", te: x.te || "", x: x.x || "", xe: x.xe || "", d: x.d || "", u: x.u || "", f: x.f || "", l: x.l || "", sec: x.sec || "", ai: x.ai, trn: x.trn || 0 }).ok;
}

function clean(x) {
  const before = JSON.stringify(x);
  if (x.x) {
    let t = stripHtml(x.x);
    if (!t || norm(t).slice(0, 30) === norm(x.t).slice(0, 30)) delete x.x;
    else x.x = clip(t, 240);
  }
  if (x.k === "Art") return null; // Photography & art was removed: cinematography only
  // Apply URL-level editorial integrity to every stored record, even when its classifier version is current.
  // [gather] Reprocess the complete stored archive with the strengthened page-type classifier.
  if (x.u && junkUrl(x.u)) return null;
  if (/^(?:the-numbers\.com|boxofficemojo\.com)$/i.test(String(x.d || "").replace(/^www\./, ""))) return null;
  if (!evaluateEditorialGate(x).pass) return null;
  if (isPromo(x.t) || blocked(x) || junkTitle(x.t, x.s)) return null;
  if (isDeal(x.t) && !hasStrong(x.t)) return null;
  // Search results whose publisher link turned out to be a tag, section or home page
  if (SEARCH.has(x.v) && !x.gn && x.v !== "itunes" && junkUrl(x.u)) return null;
  if (/(^|\.)(facebook\.com|fb\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|threads\.net|pinterest\.com|linkedin\.com)$/.test(x.d || "") || /^(facebook|instagram|tiktok|x|threads)$/i.test(x.s || "")) return null;
  // Cinematography only. The gatherer already judged stories on their full text under the current rules (cv);
  // only older stories are judged again here, from the stored title and snippet. Stories from the first run of
  // the cinematography-only rules (30 Nov 2026, 08:24 UTC) were judged before cv was recorded.
  const cv = x.cv || (String(x.at || "") >= "2026-11-30T08:24:00Z" ? 2 : 0);
  if (cv === RULES) {
    if (x.m === "v" && /youtube\.com\/shorts\//.test(x.u || "")) x.sh = 1;
    if (JSON.stringify(x) !== before) changed++;
    return x;
  }
  // YouTube channels that are not cinematography channels are judged on the title alone (their descriptions list
  // the crew of every clip).
  const mode = modeOf(x);
  const full = [x.t, x.te, x.x, x.xe].filter(Boolean).join(" ");
  const tags = techTags([x.t, x.te].filter(Boolean).join(" "), [x.x, x.xe].filter(Boolean).join(" "));
  // Reuse the same gate as the live gatherer and archive indexer; this prevents manual clean-ups drifting from them.
  const ok = screenStored(x, mode).ok;
  if (!ok) {
    if (filmOK(x, mode)) {
      delete x.cv;
      delete x.tg;
      x.k = kindOf(x.t, x.x || "", x.m === "a" ? "audio" : x.m === "v" ? "video" : "text");
      toFilm.set(x.id, x);
    }
    return null;
  }
  // Technical topics (Tech tab), vertical Shorts (Reels), watchlist names, kind
  if (tags.length) x.tg = tags; else delete x.tg;
  if (x.m === "v" && /youtube\.com\/shorts\//.test(x.u || "")) x.sh = 1;
  const names = match(full);
  if (names.length) x.n = names; else delete x.n;
  x.k = kindOf(x.t, x.x || "", x.m === "a" ? "audio" : x.m === "v" ? "video" : "text");
  x.cv = RULES;
  if (JSON.stringify(x) !== before) changed++;
  return x;
}
function run(list) {
  const out = [];
  for (const x of list) {
    const y = clean({ ...x });
    if (y) out.push(y); else dropped++;
  }
  return out;
}

const dayDir = path.join(FEED, "days");
const counts = {};
for (const f of (await fs.readdir(dayDir)).filter((f) => f.endsWith(".json"))) {
  const list = run(await readJSON(path.join(dayDir, f), []));
  counts[f.slice(0, -5)] = list.length;
  await writeLines(path.join(dayDir, f), list);
}
await writeLines(path.join(FEED, "latest.json"), run(await readJSON(path.join(FEED, "latest.json"), [])));
// General film news (data/film): not about cinematography by design, so only promos, shop deals, junk pages,
// blocked outlets and social posts are removed.
const filmFile = path.join(ROOT, "data", "film", "latest.json");
const film = await readJSON(filmFile, null);
if (Array.isArray(film) || toFilm.size) {
  const cur = Array.isArray(film) ? film : [];
  const moved = [...toFilm.values()].filter((x) => !cur.some((y) => y.id === x.id));
  const keep = [...moved, ...cur]
    .filter((x) => !(NO_FILM.has(x.f) || !evaluateEditorialGate(x).pass || isPromo(x.t) || blocked(x) || junkTitle(x.t, x.s) || (isDeal(x.t) && !hasStrong(x.t)) || (x.u && junkUrl(x.u)) || /^(?:the-numbers\.com|boxofficemojo\.com)$/i.test(String(x.d || "").replace(/^www\./, "")) || !filmGate({ t: x.t || "", te: x.te || "", x: x.x || "", xe: x.xe || "", d: x.d || "", u: x.u || "" }).ok || /(^|\.)(facebook\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com)$/.test(x.d || "")))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0) || Date.parse(b.p || 0) - Date.parse(a.p || 0))
    .slice(0, (CFG.limits || {}).filmLatest ?? 400);
  if (moved.length || keep.length !== cur.length) {
    await fs.mkdir(path.dirname(filmFile), { recursive: true });
    await writeLines(filmFile, keep);
  }
  if (moved.length) console.log(`Chuyển ${moved.length} tin sang Film news.`);
}
// Tính lại danh sách tên miền mới bắt gặp từ tin tìm kiếm còn lại.
const AGG = new Set(["news.google.com", "bing.com", "msn.com", "youtube.com", "podcasts.apple.com", "itunes.apple.com", "yahoo.com", "news.yahoo.com", "flipboard.com", "newsbreak.com", "ground.news"]);
const domFile = path.join(FEED, "domains.json");
const domOld = await readJSON(domFile, { items: {} });
const dom = {};
for (const f of Object.keys(counts).sort()) {
  for (const it of await readJSON(path.join(dayDir, f + ".json"), [])) {
    const d = it.d;
    if ((it.v !== "bing" && it.v !== "gnews") || !d || AGG.has(d) || known.has(d) || [...known].some((x) => d.endsWith("." + x))) continue;
    const e = (dom[d] ||= { s: it.s, first: it.at, n: 0, l: [] });
    e.n++;
    if (it.at < e.first) e.first = it.at;
    if (!e.last || it.at > e.last) e.last = it.at;
    if (!e.l.includes(it.l)) e.l.push(it.l);
    if (!it.gn) { e.t = it.t; e.u = it.u; } else if (!e.t) e.t = it.t;
  }
}
await fs.writeFile(domFile, JSON.stringify({ ...domOld, items: dom }, null, 1) + "\n");

const idxFile = path.join(FEED, "index.json");
const index = await readJSON(idxFile, { days: [] });
index.days = Object.entries(counts).sort((a, b) => (a[0] < b[0] ? 1 : -1));
index.total = index.days.reduce((s, d) => s + d[1], 0);
const { days, ...head } = index;
await fs.writeFile(idxFile, JSON.stringify(head).slice(0, -1) + ',"days":[\n' + days.map((d) => JSON.stringify(d)).join(",\n") + "\n]}\n");
console.log(`Đã dọn: bỏ ${dropped} tin (tính cả bản trong latest.json), sửa ${changed} tin. Tổng còn ${index.total} tin.`);
