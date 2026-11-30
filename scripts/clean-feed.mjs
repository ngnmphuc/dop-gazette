#!/usr/bin/env node
// Dọn lại dữ liệu điểm tin đã gom sau khi sửa bộ lọc: bỏ HTML trong đoạn trích, lọc lại tin không liên quan,
// phân loại lại, tính lại số tin mỗi ngày. Chạy lại bao nhiêu lần cũng được: node scripts/clean-feed.mjs
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { norm, stripHtml, clip, readJSON, writeLines } from "./lib/util.mjs";
import { hasStrong, hasFilm, kindOf, nameMatcher, isPromo, TALKS, hasSociety, junkTitle, junkUrl, FILM_DOMAINS, techTags, techStrong, isDeal } from "./lib/classify.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FEED = path.join(ROOT, "data", "feed");
const WATCH = (await readJSON(path.join(ROOT, "data", "watchlist.json"), { names: [] })).names || [];
const match = nameMatcher(WATCH);
const SEARCH = new Set(["bing", "gnews", "itunes"]);
const CFG = (await readJSON(path.join(ROOT, "config", "gather.json"), { feeds: [] })) || { feeds: [] };
// Site searches keep the type set in the config: craft and art are kept whole, film is keyword-filtered
const SITE_TYPE = new Map((CFG.siteSearches || []).map((x) => ["Site: " + x.name, x.type || "craft"]));
// Photography & art sources: RSS feeds and YouTube channels marked art in the config
const ART = new Set([...(CFG.feeds || []).filter((f) => f.type === "art").map((f) => f.id), ...(CFG.youtube || []).filter((c) => c.section === "art").map((c) => c.id), ...[...SITE_TYPE].filter(([, t]) => t === "art").map(([l]) => l)]);
const YT = new Map((CFG.youtube || []).map((c) => [c.id, c]));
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
const FILM = [...known, ...FILM_DOMAINS];
const filmDomain = (d) => !!d && FILM.some((x) => d === x || d.endsWith("." + x));
let dropped = 0, changed = 0;

function clean(x) {
  const before = JSON.stringify(x);
  if (x.x) {
    let t = stripHtml(x.x);
    if (!t || norm(t).slice(0, 30) === norm(x.t).slice(0, 30)) delete x.x;
    else x.x = clip(t, 240);
  }
  const text = x.t + " " + (x.x || "");
  if (isPromo(x.t) || blocked(x) || junkTitle(x.t, x.s)) return null;
  if (isDeal(x.t) && !hasStrong(x.t) && x.k !== "Art" && !ART.has(x.f)) return null;
  // Search results whose publisher link turned out to be a tag, section or home page
  if (SEARCH.has(x.v) && !x.gn && x.v !== "itunes" && junkUrl(x.u)) return null;
  if (/(^|\.)(facebook\.com|fb\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|threads\.net|pinterest\.com|linkedin\.com)$/.test(x.d || "") || /^(facebook|instagram|tiktok|x|threads)$/i.test(x.s || "")) return null;
  const names = match(text);
  const st = SITE_TYPE.get(String(x.f || ""));
  const trusted = st === "craft" || st === "art";
  // Gear searches ("Tech: …") keep stories that name equipment or a technique; any story naming cine gear counts
  const tags = techTags([x.t, x.te].filter(Boolean).join(" "), [x.x, x.xe].filter(Boolean).join(" "));
  const techOk = techStrong(text) || (String(x.f || "").startsWith("Tech: ") && tags.length > 0);
  if (SEARCH.has(x.v) && !trusted && !techOk && !(hasStrong(text) || (names.length && (hasFilm(text) || filmDomain(String(x.d || "").replace(/^www\./, "")))))) return null;
  // Filtered YouTube channels: the title alone must show cinematography, a watchlist name, or (talks / match) a conversation
  const ch = x.v === "yt" ? YT.get(x.f) : null;
  if (ch && ch.filter !== "all" && ch.section !== "art") {
    const keep = ch.match ? new RegExp(ch.match, "i") : ch.filter === "talks" ? TALKS : null;
    const tn = match(x.t);
    if (!((keep && keep.test(x.t)) || hasStrong(x.t) || hasSociety(x.t) || tn.length || ((ch.filter === "tech" || techStrong(x.t)) && techTags(x.t).length))) return null;
  }
  // Technical topics (Tech tab) and vertical Shorts (Reels)
  if (tags.length) x.tg = tags; else delete x.tg;
  if (x.m === "v" && /youtube\.com\/shorts\//.test(x.u || "")) x.sh = 1;
  if (names.length) x.n = names; else delete x.n;
  // Stories filed under Photography & art stay there, even if their source was later removed from the config
  x.k = ART.has(x.f) || x.k === "Art" ? "Art" : kindOf(x.t, x.x || "", x.m === "a" ? "audio" : x.m === "v" ? "video" : "text");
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
