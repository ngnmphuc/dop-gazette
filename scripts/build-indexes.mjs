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
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { researchTags, relevanceOf, sourceIndex, tierOf, confidenceOf, REVIEW_BELOW } from "./lib/taxonomy.mjs";
import { loadOverrides, overrideOf, applyOverride } from "./lib/overrides.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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

export async function buildIndexes() {
  const cfg = JSON.parse(await fs.readFile(path.join(ROOT, "config", "gather.json"), "utf8").catch(() => "{}"));
  const SRC = sourceIndex(cfg);
  const OVR = loadOverrides(ROOT); // manual corrections: type, tags, DoPs, hidden
  const days = (await fs.readdir(path.join(FEED, "days")).catch(() => [])).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const ids = {}, months = {}, dops = {};
  const slug = (v) => String(v || "").replace(/[đĐ]/g, "d").replace(/[łŁ]/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  // Same rule as the site (ft): the publication date, unless it is missing or later than the collection time
  const when = (x) => { const p = Date.parse(x.p || ""), a = Date.parse(x.at || ""); return Number.isFinite(p) && (!Number.isFinite(a) || p <= a + 36e5) ? p : Number.isFinite(a) ? a : 0; };
  const seenDop = new Set();
  for (const f of days) {
    const day = f.slice(0, 10);
    let list;
    try { list = JSON.parse(await fs.readFile(path.join(FEED, "days", f), "utf8")); } catch { console.warn("Indexes: could not read " + f); continue; }
    if (!Array.isArray(list)) continue;
    for (const x of list) {
      if (!x || typeof x.id !== "string") continue;
      ids[x.id] ||= day; // a story stays in the first day it was filed under
      const rule = overrideOf(OVR, x);
      if (rule) applyOverride(x, rule);
      if (x.hid) continue; // hidden by an override: still found by id, not listed in Search or the DoP statistics
      if (Array.isArray(x.n) && !seenDop.has(x.id)) {
        seenDop.add(x.id);
        for (const name of new Set(x.n)) {
          const k = slug(name);
          if (!k) continue;
          const d = (dops[k] ||= { name, totalStories: 0, latestPublishedAt: null, latestStoryId: null, latestTitle: null, _t: -1 });
          d.totalStories++;
          const t = when(x);
          if (t > d._t) { d._t = t; d.latestPublishedAt = t ? new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z") : null; d.latestStoryId = x.id; d.latestTitle = x.te || x.t || ""; }
        }
      }
      const m = (months[day.slice(0, 7)] ||= new Map());
      if (m.has(x.id)) continue;
      const e = { id: x.id, t: x.t || "", d: day, s: x.s || x.d || "", k: x.k || "News" };
      if (x.te && x.te !== x.t) e.te = x.te;
      if (Array.isArray(x.n) && x.n.length) e.n = x.n;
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
      if (x.old) e.old = 1;
      m.set(x.id, e);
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
  if (await writeIfChanged(path.join(FEED, "search", "index.json"), { v: 2, months: list.reverse(), total: Object.keys(ids).length, first, last, days: days.length, missing })) changed++;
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
  console.log(`Indexes: ${Object.keys(ids).length} stories in ${days.length} days, ${list.length} months, ${changed} files updated.`);
  return { stories: Object.keys(ids).length, changed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildIndexes();
