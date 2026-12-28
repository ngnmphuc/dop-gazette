// Data integrity tests, run before the data branch is saved (gather-run.sh) and before every deploy.
// Critical failures exit with code 1: the run stops, nothing is saved or published. Warnings are printed only.
//   node scripts/test-data.mjs            (data in ./data, e.g. after scripts/pull-data.sh)
//   node scripts/test-data.mjs <site dir> (a built site)
import fs from "node:fs";
import path from "node:path";
import { loadOverrides, overrideOf } from "./lib/overrides.mjs";
import { fileURLToPath } from "node:url";
import { shapeErrors } from "./lib/validate-festivals.mjs";
import { excludedPromo } from "../js/cinegate.js";

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const D = (...p) => path.join(ROOT, "data", ...p);
const fails = [], warns = [];
const fail = (m) => fails.push(m), warn = (m) => warns.push(m);
function json(file, need = true) {
  if (!fs.existsSync(file)) { if (need) fail("missing " + path.relative(ROOT, file)); return null; }
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { fail("invalid JSON " + path.relative(ROOT, file) + ": " + e.message); return null; }
}
const ID = /^f[0-9a-f]{10}$/;

// 1. Every JSON file parses
for (const dir of ["feed", "film"]) {
  const walk = (d) => { if (!fs.existsSync(d)) return; for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith(".json")) json(p); } };
  walk(D(dir));
}

// 2. Daily archive: records, ids, dates
const dayFiles = fs.existsSync(D("feed", "days")) ? fs.readdirSync(D("feed", "days")).filter((f) => f.endsWith(".json")).sort() : [];
if (!dayFiles.length) fail("no archive days in data/feed/days");
const byId = new Map(), titles = new Map(), unlisted = new Set();
// Not listed in Search: hidden by an override, or a republisher copy (config/gather.json "syndication")
const gc = json(path.join(ROOT, "config", "gather.json"), false) || {};
const SD = gc.syndication?.domains || [], SS = gc.syndication?.sourcePattern ? new RegExp(gc.syndication.sourcePattern) : null;
const synd = (x) => { const d = String(x.d || "").toLowerCase().replace(/^www\./, ""); return SD.some((b) => d === b || d.endsWith("." + b)) || !!(SS && SS.test(String(x.s || "").trim())); };
const OVR = loadOverrides(ROOT);
let records = 0;
for (const f of dayFiles) {
  if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) { fail("bad day file name " + f); continue; }
  const list = json(D("feed", "days", f));
  if (!Array.isArray(list)) { fail(f + " is not a list"); continue; }
  for (const x of list) {
    records++;
    if (!x || !ID.test(x.id || "")) { fail(f + ": story with a malformed id " + (x && x.id)); continue; }
    if (byId.has(x.id)) fail(`duplicate story id ${x.id} in ${byId.get(x.id)} and ${f}`);
    byId.set(x.id, f.slice(0, 10));
    if (x.hid || excludedPromo(x.t) || excludedPromo(x.te) || synd(x) || overrideOf(OVR, x)?.hidden) unlisted.add(x.id);
    if (typeof x.t !== "string" || !x.t.trim()) fail(f + ": story " + x.id + " has no title");
    if (!/^https?:\/\//.test(x.u || "")) fail(f + ": story " + x.id + " has no http(s) link");
    if (!Date.parse(x.at || "")) fail(f + ": story " + x.id + " has no collection date");
    if (x.p && Date.parse(x.p) > Date.now() + 2 * 864e5) warn(`${x.id}: publication date in the future (${x.p})`);
    if (x.p && x.at && Date.parse(x.p) > Date.parse(x.at) + 2 * 864e5) warn(`${x.id}: published after it was collected`);
    const k = (x.s || "") + "|" + String(x.te || x.t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (titles.has(k) && titles.get(k).m === x.m) warn(`same title from the same source: ${x.id} and ${titles.get(k).id} (“${(x.te || x.t).slice(0, 60)}”)`);
    titles.set(k, { id: x.id, m: x.m });
  }
}

// 3. Feed index and latest list agree with the archive
const idx = json(D("feed", "index.json"));
if (idx) {
  const listed = new Map((idx.days || []).map((d) => [d[0], d[1]]));
  for (const f of dayFiles) if (!listed.has(f.slice(0, 10))) fail("day " + f + " missing from feed/index.json");
  for (const [k] of listed) if (!dayFiles.includes(k + ".json")) fail("feed/index.json lists a day with no file: " + k);
  for (const f of dayFiles) { const n = (json(D("feed", "days", f)) || []).length; if (listed.has(f.slice(0, 10)) && listed.get(f.slice(0, 10)) !== n) warn(`count for ${f.slice(0, 10)}: index says ${listed.get(f.slice(0, 10))}, file has ${n}`); }
}
const latest = json(D("feed", "latest.json"));
if (latest && !Array.isArray(latest)) fail("feed/latest.json is not a list");
for (const x of latest || []) if (!byId.has(x.id)) warn("latest story " + x.id + " is not in the archive days");

// 4. Indexes: every story reachable by id map and search index
const shard = (id) => (ID.test(id) ? id[1] : "_");
const maps = {};
for (const [id, day] of byId) {
  const s = shard(id);
  maps[s] ||= json(D("feed", "id-map", s + ".json")) || {};
  if (maps[s][id] !== day) fail(`id-map/${s}.json: ${id} → ${maps[s][id] || "missing"} (archive: ${day})`);
}
for (const s of "0123456789abcdef") {
  maps[s] ||= json(D("feed", "id-map", s + ".json")) || {};
  for (const [id, day] of Object.entries(maps[s])) {
    if (shard(id) !== s) fail(`id-map/${s}.json holds ${id}, which belongs in ${shard(id)}.json`);
    if (!byId.has(id)) fail(`id-map/${s}.json: ${id} → ${day} is not in the archive days`);
  }
}
const six = json(D("feed", "search", "index.json"));
if (six) {
  if (six.total !== byId.size) fail(`search index total ${six.total} ≠ ${byId.size} stories in the archive`);
  let n = 0;
  for (const [m] of six.months || []) { const L = json(D("feed", "search", m + ".json")); if (!Array.isArray(L)) fail("search month " + m + " is not a list"); else n += L.length; }
  // Stories hidden by an override (hid) or republisher copies (config/gather.json syndication) are not listed
  const listed = byId.size - unlisted.size;
  if (n < listed) fail(`search months hold ${n} stories, the archive ${listed} listable (${byId.size} in all)`);
  // Search shows its coverage against "listed": it must be what the monthly files hold
  if (six.listed !== undefined && six.listed !== n) fail(`search/index.json listed ${six.listed} ≠ ${n} stories in the monthly files`);
  if ((six.missing || []).length) warn("archive days missing: " + six.missing.join(", "));
}

// 4b. Search month schema, months listed in index.json must exist, stray month files, and DoP stats
const RT = new Set(["camera","lens","film-stock","digital-format","lighting","exposure","composition","framing","blocking","movement","color","filtration","grip","production-design","post","workflow"]);
const RL = new Set(["core", "craft", "industry", "gear"]);
if (six) {
  if (!Array.isArray(six.months)) fail("search/index.json has no months list");
  const files = fs.existsSync(D("feed", "search")) ? fs.readdirSync(D("feed", "search")).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)) : [];
  const listedM = new Set((six.months || []).map((m) => m[0]));
  for (const f of files) if (!listedM.has(f.slice(0, 7))) fail("search/" + f + " is not listed in search/index.json");
  for (const [m, n] of six.months || []) {
    if (!/^\d{4}-\d{2}$/.test(m)) { fail("search/index.json lists a malformed month " + m); continue; }
    const L = json(D("feed", "search", m + ".json"));
    if (!Array.isArray(L)) continue;
    if (L.length !== n) fail(`search/index.json says ${n} stories for ${m}, the file has ${L.length}`);
    for (const e of L) {
      if (!e || !ID.test(e.id || "") || typeof e.t !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.d || "")) { fail(`search/${m}.json: malformed entry ${e && e.id}`); continue; }
      if (!byId.has(e.id)) fail(`search/${m}.json: ${e.id} is not in the archive days`);
      if (e.d.slice(0, 7) !== m) fail(`search/${m}.json: ${e.id} dated ${e.d}`);
      // Every record carries what the 6 search filters and 3 sort orders read: type, relevance, source, date (p or d)
      for (const k of ["k", "rl", "s"]) if (typeof e[k] !== "string" || !e[k]) fail(`search/${m}.json: ${e.id} has no ${k} (a search filter needs it)`);
      if (e.rl && !RL.has(e.rl)) fail(`search/${m}.json: ${e.id} has unknown relevance ${e.rl}`);
      if (e.cf !== undefined && !(Number.isInteger(e.cf) && e.cf >= 0 && e.cf <= 100)) fail(`search/${m}.json: ${e.id} has a confidence outside 0–100 (${e.cf})`);
      for (const t of e.rt || []) if (!RT.has(t)) fail(`search/${m}.json: ${e.id} has unknown topic ${t}`);
    }
  }
}
// Live award results (optional file): shape only
const lv = fs.existsSync(D("live.json")) ? json(D("live.json")) : null;
if (lv) {
  if (!Array.isArray(lv.events)) fail("live.json has no events list");
  else for (const ev of lv.events) {
    if (!ev.id || !ev.year || !/^\d{4}-\d{2}-\d{2}$/.test(ev.start || "") || !["live", "soon"].includes(ev.state) || typeof ev.winners !== "object") fail("live.json: malformed event " + (ev.id || "?"));
    for (const [a, w] of Object.entries(ev.winners || {})) if (!w || typeof w.t !== "string" || !["official", "press"].includes(w.by)) fail(`live.json: ${ev.id} ${a}: malformed winner`);
  }
}
// event-times.json (hand-edited ceremony start times): every entry has a UTC time and a source
{
  const et = json(D("event-times.json"), false);
  if (et) for (const [k, v] of Object.entries(et.items || {})) if (!/^[a-z0-9-]+-\d{4}$/.test(k) || !/Z$/.test(String(v?.at || "")) || !Number.isFinite(Date.parse(v.at)) || !/^https:\/\//.test(v.src || "")) fail("event-times.json: bad entry " + k);
}
// offfront.json (build-indexes re-screening): optional; when present, ids of known stories with a reason
{
  const of = json(D("feed", "offfront.json"), false);
  if (of) {
    if (typeof of.ids !== "object" || !of.ids) fail("offfront.json has no ids object");
    else for (const [id, why] of Object.entries(of.ids)) if (!/^f[0-9a-f]{10}$/.test(id) || typeof why !== "string") { fail("offfront.json: malformed entry " + id); break; }
  }
}
const ds = json(D("feed", "dop-stats.json"));
if (ds) {
  if (typeof ds.dops !== "object" || !ds.dops) fail("dop-stats.json has no dops object");
  else for (const [k, d] of Object.entries(ds.dops)) {
    if (!d || typeof d.name !== "string" || !Number.isInteger(d.totalStories) || d.totalStories < 0) { fail("dop-stats.json: malformed entry " + k); continue; }
    if (d.totalStories && (!byId.has(d.latestStoryId) || !Date.parse(d.latestPublishedAt || ""))) fail(`dop-stats.json: ${k} latest story ${d.latestStoryId} is not in the archive or has no date`);
  }
}

// 5. Festivals
const fest = json(D("festivals.json")); // required: the Festivals & Awards page reads it
if (fest) { for (const e of shapeErrors(fest)) fail("festivals.json: " + e); if ((fest.warnings || []).length) warn("festivals: " + fest.warnings.join("; ")); }

// 5b. Film press archive (data/film/days, data/film/index.json): every story of latest.json is in a day file, ids
// unique across days, the index lists exactly the day files with their counts
{
  const dir = D("film", "days");
  if (fs.existsSync(dir)) {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
    const seenF = new Map();
    const counts = {};
    for (const f of files) {
      if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) { fail("film/days/" + f + ": bad file name"); continue; }
      const L = json(path.join(dir, f));
      if (!Array.isArray(L)) { fail("film/days/" + f + " is not a list"); continue; }
      counts[f.slice(0, 10)] = L.length;
      for (const x of L) {
        if (!x || !ID.test(x.id || "") || !x.t || !/^https?:\/\//.test(x.u || "")) { fail(`film/days/${f}: malformed story ${x && x.id}`); continue; }
        if (seenF.has(x.id)) fail(`film press story ${x.id} in two day files (${seenF.get(x.id)}, ${f})`);
        seenF.set(x.id, f);
      }
    }
    const fl = json(D("film", "latest.json"), false) || [];
    const missing = fl.filter((x) => !seenF.has(x.id));
    if (files.length && missing.length) fail(`${missing.length} film press stories of latest.json are in no day file (e.g. ${missing[0].id})`);
    const fi = json(D("film", "index.json"), false);
    if (files.length && !fi) fail("data/film/days exists but data/film/index.json does not");
    if (fi) {
      const listed = new Map((fi.days || []).map((d) => [d[0], d[1]]));
      for (const [d, n] of Object.entries(counts)) if (listed.get(d) !== n) fail(`film/index.json: ${d} listed with ${listed.get(d)} stories, the file has ${n}`);
      for (const d of listed.keys()) if (!(d in counts)) fail(`film/index.json lists ${d}, which has no file`);
    }
  }
}

// 6. Hand-kept data on main
for (const f of ["watchlist.json"]) { const v = json(D(f), false); if (f === "watchlist.json" && v && !Array.isArray(v.names)) fail("watchlist.json has no names list"); }
// Watchlist: unique ids and names; award records (scripts/award-watch.mjs) well formed (the page and the gatherer
// read from/to as dates)
{
  const v = json(D("watchlist.json"), false);
  if (v && Array.isArray(v.names)) {
    const ids = new Set(), nm = new Set();
    for (const w of v.names) {
      if (!w || !w.id || !w.name) { fail("watchlist: an entry without id or name"); continue; }
      if (ids.has(w.id)) fail("watchlist: duplicate id " + w.id); ids.add(w.id);
      const k = w.name.toLowerCase(); if (nm.has(k)) fail("watchlist: duplicate name " + w.name); nm.add(k);
      for (const r of w.aw || []) if (!r || !r.e || !r.n || !r.a || !/^\d{4}-\d{2}-\d{2}$/.test(r.from || "") || !/^\d{4}-\d{2}-\d{2}$/.test(r.to || "") || r.from > r.to || typeof r.won !== "boolean") fail(`watchlist: ${w.id} has a malformed award record ${JSON.stringify(r).slice(0, 120)}`);
    }
  }
}

console.log(`Data tests: ${dayFiles.length} days, ${records} records, ${byId.size} stories · ${fails.length} failures, ${warns.length} warnings`);
for (const w of warns.slice(0, 25)) console.log("  warning: " + w);
if (warns.length > 25) console.log(`  … ${warns.length - 25} more warnings`);
for (const f of fails.slice(0, 40)) console.log("::error::" + f);
process.exit(fails.length ? 1 : 0);
