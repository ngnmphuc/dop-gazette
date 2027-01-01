// Light indexes over the whole archive (data/feed/days), rebuilt after each gather pass:
// - data/feed/id-map/<0-f>.json: story id → archive day, split by the first hex digit of the id's hash (ids are "f" + 10 hex digits, so f3a… goes to 3.json), so the page finds the
//   day of any story (an old #read-<id> link) with one request;
// - data/feed/search/YYYY-MM.json + search/index.json: per story id, title (original and English), excerpt, archive
//   day, publication date, source, DoPs, type, language, gear tags, technical research tags (inferred), relevance
//   level and source tier, by month; index.json adds counts, first and last day and the days missing from the archive.
// - data/feed/dop-stats.json: for every DoP named in the archive (and every watchlist name, even with no story yet),
//   totalStories, latestPublishedAt (publication date, or the collection time when the source gave none or a later one),
//   latestStoryId, latestTitle, over the whole archive, so the Watchlist page is not limited to the stories it loads.
// Files are only rewritten when their content changes.
import { excludedPromo } from "../js/cinegate.js";
import fs from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { researchTags, relevanceOf, sourceIndex, tierOf, confidenceOf, REVIEW_BELOW } from "./lib/taxonomy.mjs";
import { loadOverrides, overrideOf, applyOverride } from "./lib/overrides.mjs";
import { screenStored, syndicated, filmGate } from "./lib/classify.mjs";
import { pillarOf } from "../js/filmpillars.js";
import { applyPressClusters } from "./lib/press-ai.mjs";
import { clusterStories, createClusterGuard } from "./lib/cluster.mjs";
import { sameSourceDup, crossOutletDup, eventDup, docFreq, sourceKey, richer, urlSlug } from "./lib/dup-title.mjs";
const filmShown = (x) => { const g = filmGate(x); return g.ok && !g.pending; };

// INDEX_ROOT: another copy of the repository (tests)
const ROOT = process.env.INDEX_ROOT ? path.resolve(process.env.INDEX_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FEED = path.join(ROOT, "data", "feed");

async function writeIfChanged(file, obj) {
  const text = JSON.stringify(obj) + "\n";
  try { if ((await fs.readFile(file, "utf8")) === text) return false; } catch {}
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
  return true;
}

// Shard of a story id: the digit after the "f" prefix; anything else goes to _.json
export const shardOf = (id) => (/^f[0-9a-f]{10}$/i.test(id) ? id[1].toLowerCase() : "_");

// Incremental by default: a month is rebuilt only when one of its day files changed (content hash), or when the
// rules behind the index changed (this script, the taxonomy, the classifier, config/gather.json, the overrides);
// otherwise its search file is reused with the cached id list and DoP events (data/feed/index-cache.json). Config/filter-rules.json is part of the rule key.
// --full rebuilds every month. Both give identical files (tests/test-indexes.mjs).
const sha = (t) => crypto.createHash("sha1").update(t).digest("hex");
export async function buildIndexes({ full = false } = {}) {
  const cfgText = await fs.readFile(path.join(ROOT, "config", "gather.json"), "utf8").catch(() => "{}");
  const cfg = JSON.parse(cfgText);
  const SRC = sourceIndex(cfg);
  const OVR = loadOverrides(ROOT); // manual corrections: type, tags, DoPs, hidden
  const days = (await fs.readdir(path.join(FEED, "days")).catch(() => [])).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const ids = {}, months = {}, dops = {};
  const slug = (v) => String(v || "").replace(/[đĐ]/g, "d").replace(/[łŁ]/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  // Same rule as the site (ft): the publication date capped at the collection time; the collection time when there is none
  const when = (x) => { const p = Date.parse(x.p || ""), a = Date.parse(x.at || ""); return Number.isFinite(p) && Number.isFinite(a) ? Math.min(p, a) : Number.isFinite(p) ? p : Number.isFinite(a) ? a : 0; };
  // Republisher copies (config/gather.json "syndication") stay out of Search and the DoP statistics
  const SYND_DOMS = (cfg.syndication?.domains || []).map((d) => String(d).toLowerCase());
  const SYND_SRC = cfg.syndication?.sourcePattern ? new RegExp(cfg.syndication.sourcePattern) : null;
  const synd = (x) => { const d = String(x.d || "").toLowerCase().replace(/^www\./, ""); return SYND_DOMS.some((b) => d === b || d.endsWith("." + b)) || !!(SYND_SRC && SYND_SRC.test(String(x.s || "").trim())); };
  const here = path.dirname(fileURLToPath(import.meta.url));
  const readArray = async (file) => { try { const v = JSON.parse(await fs.readFile(file, "utf8")); return Array.isArray(v) ? v : []; } catch { return []; } };
  // Rebuild strict duplicate groups from the recent cross-stream feed, independently of old cl labels in stored data.
  const recentById = new Map();
  for (const x of await readArray(path.join(FEED, "latest.json"))) if (x && typeof x.id === "string" && !recentById.has(x.id)) recentById.set(x.id, { ...x, _stream: "cinematography" });
  for (const x of await readArray(path.join(ROOT, "data", "film", "latest.json"))) if (x && typeof x.id === "string" && !recentById.has(x.id)) recentById.set(x.id, { ...x, _stream: "film" });
  // Curation is written after gathering. Project only corroborated exclusions
  // onto day copies with the same ID so Search and DoP counts agree with Home.
  const reviewed = new Map();
  for (const x of recentById.values()) {
    if (x._stream === "cinematography" && x.aiExclusion && x.aiLane === "rejected") {
      const decision = screenStored(x);
      if (!decision.ok && decision.code?.startsWith("ai_")) reviewed.set(x.id, decision);
    }
  }
  const recentStories = [...recentById.values()].filter((x) => !x.hid && !synd(x) && (x._stream === "film" ? filmShown(x) : screenStored(x).ok));
  // The 72-hour window ends at the newest collection time in the data, not at the wall clock: with Date.now() the
  // groups changed whenever a story crossed the 72-hour mark between two runs, so a run without news rewrote the data
  // branch and the pipeline test failed at random (11 Dec 2026). The indexes stay a function of the data alone.
  const dataNow = recentStories.reduce((m, x) => Math.max(m, Date.parse(x.at || "") || 0), 0) || Date.now();
  clusterStories(recentStories, dataNow, 72, (x) => tierOf(x, SRC.get(String(x.s || "").toLowerCase()) || null));
  const duplicateOf = {}, duplicateGroups = {};
  const byCluster = new Map();
  for (const x of recentStories) if (x.cl) { if (!byCluster.has(x.cl)) byCluster.set(x.cl, []); byCluster.get(x.cl).push(x); }
  for (const group of byCluster.values()) {
    const rep = group.find((x) => x.cr) || group[0];
    const members = group.map((x) => x.id).filter((id) => id !== rep.id);
    if (!members.length) continue;
    duplicateGroups[rep.id] = members;
    for (const id of members) duplicateOf[id] = rep.id;
  }
  // Same-source duplicates over the whole archive, both streams (12 Dec 2026): an outlet that publishes one story
  // twice within 72 hours (an article and its video report, a headline edited after publication, a Google News copy
  // of a direct link). The copies stay in the day files and in Search's archive; they are marked as duplicates of the
  // richer record (offfront.json), so the page shows one. A copy already in a cross-outlet group joins that group.
  const shownStories = new Map();
  const independent = createClusterGuard();
  const ssCount = await (async () => {
    const all = shownStories;
    for (const x of recentStories) all.set(x.id, x);
    for (const dir of [path.join(FEED, "days"), path.join(ROOT, "data", "film", "days")]) {
      let files = []; try { files = (await fs.readdir(dir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)); } catch {}
      const film = dir.includes(path.join("data", "film"));
      // only stories the page shows (the same gates as above): a hidden database page has no copy to hide
      for (const f of files) for (const x of await readArray(path.join(dir, f))) if (x && typeof x.id === "string" && !all.has(x.id) && !x.hid && !synd(x) && (film ? filmShown(x) : screenStored(x).ok)) all.set(x.id, x);
    }
    const bySrc = new Map();
    for (const x of all.values()) { const k = sourceKey(x); if (!k) continue; if (!bySrc.has(k)) bySrc.set(k, []); bySrc.get(k).push(x); }
    const t = (x) => Date.parse(x.p || x.at || "") || 0;
    // star groups, not chains: a copy joins a group only when it matches the group's representative itself
    // (with a union of pairs, "Best Films of 2026" tied an editors' poll, individual ballots and a podcast together)
    const repOf = new Map(), members = new Map();
    let pairs = 0;
    for (const L of bySrc.values()) {
      if (L.length < 2) continue;
      L.sort((a, b) => t(a) - t(b));
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length && t(L[j]) - t(L[i]) <= 72 * 36e5 + 864e5; j++) {
        const x = L[i], y = L[j];
        if (repOf.has(y.id)) continue;
        const r = repOf.get(x.id) ? all.get(repOf.get(x.id)) : x;
        if (!sameSourceDup(r, y)) continue;
        // A publisher can file one article under multiple sections with an identical slug.
        if (!(urlSlug(r) && urlSlug(r) === urlSlug(y)) && independent(r, y, { lexical: true })) continue;
        pairs++;
        const R = richer(r, y), C = R === r ? y : r;
        const list = [...(members.get(r.id) || [r]), y].filter((m) => m.id !== R.id);
        members.delete(r.id); members.set(R.id, [R, ...list]);
        for (const m of [R, ...list]) repOf.set(m.id, R.id);
        repOf.delete(R.id);
        void C;
      }
    }
    // The same story from two outlets within 72 hours (crossOutletDup): the lead is the original reporting (the
    // better source tier, then a direct link, then the earliest); the other joins its group ("Also covered by")
    const tierRank = (x) => tierOf(x, SRC.get(String(x.s || "").toLowerCase()) || null);
    const lead = (a, b) => { const ra = tierRank(a), rb = tierRank(b); if (ra !== rb) return ra < rb ? a : b; const ga = /news\.google\.com/.test(a.u || ""), gb = /news\.google\.com/.test(b.u || ""); if (ga !== gb) return ga ? b : a; return t(a) <= t(b) ? a : b; };
    const S = [...all.values()].filter((x) => t(x)).sort((a, b) => t(a) - t(b));
    const DF = docFreq(S); // rare-word event duplicates (eventDup)
    const same = (a, b) => (crossOutletDup(a, b) || eventDup(a, b, DF)) && !independent(a, b, { lexical: true });
    let cross = 0;
    for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length && t(S[j]) - t(S[i]) <= 72 * 36e5; j++) {
      const x = S[i], y = S[j];
      if (repOf.has(y.id) || (repOf.has(x.id) && repOf.get(x.id) === repOf.get(y.id))) continue;
      const r = repOf.get(x.id) ? all.get(repOf.get(x.id)) : x;
      if (!r || r.id === y.id || !same(r, y)) continue;
      // every member must match the newcomer: no chains through a changing lead (12–13 Dec 2026: "Maggie Siff Among …" joined
      // "'From' Wraps Filming …" through a third headline)
      if ((members.get(r.id) || []).some((m) => m.id !== r.id && m.id !== y.id && !same(m, y))) continue;
      cross++;
      const R = lead(r, y);
      const list = [...(members.get(r.id) || [r]), y].filter((m) => m.id !== R.id);
      members.delete(r.id); members.set(R.id, [R, ...list]);
      for (const m of [R, ...list]) repOf.set(m.id, R.id);
      repOf.delete(R.id);
    }
    pairs += cross;
    let marked = 0;
    for (const G of members.values()) {
      const ids = [...new Set(G.map((x) => x.id))];
      if (ids.length < 2) continue;
      // an existing cross-outlet group's representative wins; otherwise the richer record
      const existing = ids.map((id) => duplicateOf[id] || (duplicateGroups[id] ? id : "")).find(Boolean);
      const rep = existing || G.reduce((a, b) => richer(a, b)).id;
      if (!duplicateGroups[rep]) duplicateGroups[rep] = [];
      for (const id of ids) if (id !== rep && duplicateOf[id] !== rep) { duplicateOf[id] = rep; if (!duplicateGroups[rep].includes(id)) duplicateGroups[rep].push(id); marked++; }
    }
    return { pairs, marked };
  })();
  // One event in several outlets of the film press, as grouped by Gemini and checked by the rules (curate-news-gemini.mjs)
  {
    const pc = await fs.readFile(path.join(FEED, "press-clusters.json"), "utf8").then(JSON.parse).catch(() => null);
    const n = applyPressClusters(pc && pc.groups, duplicateOf, duplicateGroups, (id) => shownStories.has(id));
    if (n) console.log(`film press events: ${n} copies marked`);
  }
  if (ssCount.marked) console.log(`duplicates (one outlet, or across outlets): ${ssCount.pairs} pairs, ${ssCount.marked} copies marked`);
  const filterText = await fs.readFile(path.join(ROOT, "config", "filter-rules.json"), "utf8").catch(() => "{}");
  const filterV4Text = await fs.readFile(path.join(ROOT, "config", "filter-v4.json"), "utf8").catch(() => "{}");
  const keywordsText = await fs.readFile(path.join(FEED, "search", "keywords.json"), "utf8").catch(() => "");
  const keywordsMap = (() => { try { const j = JSON.parse(keywordsText || "{}"); return j && typeof j.articles === "object" && j.articles ? j.articles : {}; } catch { return {}; } })();
  const ruleKey = sha([JSON.stringify([...reviewed]), cfgText, filterText, filterV4Text, keywordsText, await fs.readFile(path.join(ROOT, "config", "overrides.json"), "utf8").catch(() => ""), ...(await Promise.all(["build-indexes.mjs", "../js/cinegate.js", "lib/taxonomy.mjs", "lib/classify.mjs", "lib/editorial-gate.mjs", "lib/news-policy.mjs", "../config/editorial-priority.json", "lib/filter-v4.mjs", "lib/film-news.mjs", "lib/cluster.mjs", "lib/util.mjs", "lib/overrides.mjs", "lib/dup-title.mjs"].map((f) => fs.readFile(path.join(here, f), "utf8").catch(() => ""))))].join("\u0000"));
  const CACHE = path.join(FEED, "index-cache.json");
  let cache = full ? null : JSON.parse(await fs.readFile(CACHE, "utf8").catch(() => "null"));
  if (!cache || cache.v !== 1 || cache.key !== ruleKey) cache = { v: 1, key: ruleKey, months: {} };
  const byMonth = {};
  for (const f of days) (byMonth[f.slice(0, 7)] ||= []).push(f);
  const newCache = { v: 1, key: ruleKey, months: {} };
  let rebuilt = 0;
  for (const mo of Object.keys(byMonth).sort()) {
    const texts = [];
    for (const f of byMonth[mo]) texts.push([f, await fs.readFile(path.join(FEED, "days", f), "utf8").catch(() => null)]);
    const h = sha(texts.map(([f, t]) => f + ":" + (t == null ? "-" : sha(t))).join("\n"));
    const c = cache.months[mo];
    let reuse = null;
    if (c && c.h === h) { try { const L = JSON.parse(await fs.readFile(path.join(FEED, "search", mo + ".json"), "utf8")); if (Array.isArray(L)) reuse = L; } catch {} }
    if (reuse) {
      months[mo] = new Map(reuse.map((e) => [e.id, e]));
      newCache.months[mo] = c;
      continue;
    }
    rebuilt++;
    const m = (months[mo] = new Map());
    const idl = [], ev = [], seenEv = new Set(), seenId = new Set();
    for (const [f, text] of texts) {
      const day = f.slice(0, 10);
      let list;
      try { list = JSON.parse(text); } catch { console.warn("Indexes: could not read " + f); continue; }
      if (!Array.isArray(list)) continue;
      for (const x of list) {
        if (!x || typeof x.id !== "string") continue;
        if (!seenId.has(x.id)) { seenId.add(x.id); idl.push([x.id, day]); }
        const rule = overrideOf(OVR, x);
        if (rule) applyOverride(x, rule);
        if (x.hid || excludedPromo(x.t) || excludedPromo(x.te) || synd(x)) continue; // hidden by an override (or a republisher copy): still found by id, not listed in Search or the DoP statistics
        const g = reviewed.get(x.id) || screenStored(x);
        // DoP counts and pages must not be inflated by a story that the current cinematography gate hides.
        if (g.ok && !duplicateOf[x.id] && Array.isArray(x.n) && !seenEv.has(x.id)) { seenEv.add(x.id); ev.push([x.id, when(x), x.te || x.t || "", [...new Set(x.n)]]); }
        if (m.has(x.id)) continue;
        const e = { id: x.id, t: x.t || "", d: day, s: x.s || x.d || "", k: x.k || "News" };
        // A stored cluster ID is "c" plus the representative's story ID.
        const representative = x.cl && shownStories.get(String(x.cl).slice(1));
        if (x.cl && x.clv === 2 && (!representative || representative.id === x.id || !independent(x, representative))) {
          e.cl = x.cl; e.clv = 2;
        }
        const duplicateKey = duplicateOf[x.id] || (duplicateGroups[x.id] ? x.id : "");
        if (duplicateKey) e.dup = duplicateKey;
        if (x.te && x.te !== x.t) e.te = x.te;
        if (Array.isArray(x.n) && x.n.length) e.n = x.n;
        if (x.mk) e.mk = x.mk;
        const ex = String(x.xe || x.x || "").replace(/\s+/g, " ").trim();
        if (ex) e.x = ex.length > 240 ? ex.slice(0, 239).replace(/\s+\S*$/, "") + "…" : ex;
        if (/^\d{4}-\d{2}-\d{2}/.test(x.p || "")) e.p = x.p.slice(0, 10);
        if (x.l && x.l !== "en") e.l = x.l;
        if (x.m && x.m !== "t") e.m = x.m;
        if (Array.isArray(x.tg) && x.tg.length) e.tg = x.tg;
        const src = SRC.get(String(x.s || "").toLowerCase()) || null;
        const rt = researchTags([x.t, x.te, x.x, x.xe].join(" "));
        if (rt.length) e.rt = rt;
        e.rl = relevanceOf(x, src, rt);
        e.tr = tierOf(x, src);
        e.cf = confidenceOf(x, src, rt); // automatic labels: confidence 0–100
        if (e.cf < REVIEW_BELOW) e.rv = 1; // low confidence: flagged for review on the site
        const stored = keywordsMap[x.id];
        const kw = Array.isArray(stored) && stored.some((w) => typeof w === "string" && w.trim().length >= 2 && w.trim().length <= 48)
          ? stored : x.kw;
        if (Array.isArray(kw) && kw.length) e.kw = kw;
        if (x.old) e.old = 1;
        // Re-screened with the current cinematography gate: a story gathered under older rules that now fails is
        // flagged (kept in the archive and id map, excluded from the front, all sections, DoP lists and default Search)
        if (!g.ok) e.off = g.why;
        m.set(x.id, e);
      }
    }
    newCache.months[mo] = { h, ids: idl, ev };
  }
  // Merge the months in date order: the same results as reading every day file in order
  const seenDop = new Set();
  for (const mo of Object.keys(newCache.months).sort()) {
    const c = newCache.months[mo];
    for (const [id, day] of c.ids) ids[id] ||= day; // a story stays in the first day it was filed under
    for (const [id, t, title, names] of c.ev) {
      if (seenDop.has(id)) continue;
      seenDop.add(id);
      for (const name of names) {
        const k = slug(name);
        if (!k) continue;
        const d = (dops[k] ||= { name, totalStories: 0, latestPublishedAt: null, latestStoryId: null, latestTitle: null, _t: -1 });
        d.totalStories++;
        if (t > d._t) { d._t = t; d.latestPublishedAt = t ? new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z") : null; d.latestStoryId = id; d.latestTitle = title; }
      }
    }
  }
  let changed = 0;
  const shards = {};
  for (const [id, day] of Object.entries(ids)) {
    const k = shardOf(id);
    (shards[k] ||= {})[id] = day;
  }
  for (const k of "0123456789abcdef_".split("")) {
    if (k === "_" && !shards._) continue;
    if (await writeIfChanged(path.join(FEED, "id-map", k + ".json"), shards[k] || {})) changed++;
  }
  // total: every story id in the archive (old links open by id); listed: the stories Search lists (republished copies
  // are left out of the monthly files), the figure Search compares its coverage with
  const list = [];
  for (const [mo, m] of Object.entries(months).sort()) {
    if (await writeIfChanged(path.join(FEED, "search", mo + ".json"), [...m.values()])) changed++;
    list.push([mo, m.size]);
  }
  // Archive coverage: first and last day, and the calendar days in between with no file (gather runs that never ran)
  const have = new Set(days.map((f) => f.slice(0, 10)));
  const first = days.length ? days[0].slice(0, 10) : "", last = days.length ? days[days.length - 1].slice(0, 10) : "";
  const missing = [];
  if (first) for (let t = Date.parse(first + "T00:00:00Z"); t <= Date.parse(last + "T00:00:00Z"); t += 864e5) { const k = new Date(t).toISOString().slice(0, 10); if (!have.has(k)) missing.push(k); }
  if (await writeIfChanged(path.join(FEED, "search", "index.json"), { v: 2, months: list.reverse(), total: Object.keys(ids).length, listed: list.reduce((n, m) => n + m[1], 0), first, last, days: days.length, missing })) changed++;
  const wl = JSON.parse(await fs.readFile(path.join(ROOT, "data", "watchlist.json"), "utf8").catch(() => "{}"));
  for (const w of wl.names || []) {
    const k = slug(w.name);
    if (!k) continue;
    const d = (dops[k] ||= { name: w.name, totalStories: 0, latestPublishedAt: null, latestStoryId: null, latestTitle: null });
    d.watch = w.id;
  }
  const out = {};
  for (const k of Object.keys(dops).sort()) { const { _t, ...d } = dops[k]; out[k] = d; }
  if (await writeIfChanged(path.join(FEED, "dop-stats.json"), { v: 1, days: days.length, first, last, dops: out })) changed++;
  // data/feed/offfront.json: every retained cinematography story the current gate keeps off the front and its sections,
  // plus Film News videos / podcasts without a cinematography signal. This covers loaded historical days too; the
  // source day files and id-map remain untouched.
  {
    const off = {};
    for (const m of Object.values(months)) for (const e of m.values()) if (e.off) off[e.id] = e.off;
    const read = async (f) => { try { const v = JSON.parse(await fs.readFile(f, "utf8")); return Array.isArray(v) ? v : []; } catch { return []; } };
    for (const x of await read(path.join(FEED, "latest.json"))) {
      if (!x || typeof x.id !== "string" || off[x.id]) continue;
      if (syndicated(x.d, x.s)) { off[x.id] = "republisher"; continue; }
      const g = screenStored(x);
      if (!g.ok) off[x.id] = g.why;
    }
    // film: film press stories hidden from the Film press tab, Film News, Trending and the alerts: republisher copies
    // and what the film press gate (classify.mjs filmGate v3) keeps out (sport, music, politics, gossip,
    // unscripted / talk / game-show coverage, click lists, database pages, promotions), over the latest list and every retained Film News archive day (up to filmKeepDays, currently 365).
    // Film-press videos and episodes also need the cinematography gate for Videos and Podcasts.
    const film = {}, pillars = {};
    const filmDays = [];
    try { for (const f of await fs.readdir(path.join(ROOT, "data", "film", "days"))) if (/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) filmDays.push(...(await read(path.join(ROOT, "data", "film", "days", f)))); } catch {}
    const seenFilm = new Set();
    for (const x of [...(await read(path.join(ROOT, "data", "film", "latest.json"))), ...filmDays]) {
      if (!x || typeof x.id !== "string" || seenFilm.has(x.id)) continue;
      seenFilm.add(x.id);
      if (syndicated(x.d, x.s)) { film[x.id] = off[x.id] = "republisher"; continue; }
      const fg = filmGate(x);
      if (!fg.ok) film[x.id] = fg.why;
      else if (fg.pending) film[x.id] = "pending_translation"; // shown once its English headline has been judged
      // The page works the subject out from the headline and the address (js/filmpillars.js); what only the source or
      // the lead decided is written here
      else if (fg.pillar !== pillarOf({ title: x.te || x.t, original: x.t, url: x.u }).pillar) pillars[x.id] = fg.pillar;
      if (x.m !== "v" && x.m !== "a") continue;
      const g = screenStored(x, "film");
      if (!g.ok) off[x.id] = g.why;
    }
    if (await writeIfChanged(path.join(FEED, "offfront.json"), { v: 2, ids: off, film, pillars, duplicates: duplicateOf, duplicateGroups })) changed++;
    // data/feed/topics.json: archive-wide story counts per gear tag and craft topic (Home's craft pillars, hubs)
    const tg = {}, rt = {};
    let total = 0;
    for (const m of Object.values(months)) for (const e of m.values()) { if (e.off || (e.dup && e.dup !== e.id)) continue; total++; for (const k of e.tg || []) tg[k] = (tg[k] || 0) + 1; for (const k of e.rt || []) rt[k] = (rt[k] || 0) + 1; }
    if (await writeIfChanged(path.join(FEED, "topics.json"), { v: 1, total, tg, rt })) changed++;
  }
  await writeIfChanged(CACHE, newCache);
  console.log(`Indexes: ${Object.keys(ids).length} stories in ${days.length} days, ${list.length} months (${rebuilt} rebuilt${full ? ", full" : ""}), ${changed} files updated.`);
  return { stories: Object.keys(ids).length, changed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildIndexes({ full: process.argv.includes("--full") });
