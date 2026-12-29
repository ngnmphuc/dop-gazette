// Data consistency audit (read-only): Archive days <-> Feed index <-> Search index <-> id-map <-> latest.json.
//
//   node scripts/audit-data.mjs [--root <dir that holds feed/>] [--out audit-report.json] [--max-age-h 6]
//
// Exit 0 = no errors (warnings allowed), 1 = at least one error. Each finding names the file, what was expected and
// what was found, so a red run says which layer drifted: archive (days), feed index, search index, id-map or latest.
// Nothing is written except the report file. Added after the 11 Dec 2026 review (incident brief, phase 4).
import fs from "node:fs";
import path from "node:path";
import { vnDay } from "./lib/util.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.resolve(arg("--root", "data"));
const OUT = arg("--out", "");
const MAX_AGE_H = +arg("--max-age-h", "0");   // 0 = do not judge freshness (the live site is judged by the probe)
const FEED = path.join(ROOT, "feed");

const errors = [], warnings = [];
const err = (layer, file, expected, found) => errors.push({ layer, file, expected, found });
const warn = (layer, file, expected, found) => warnings.push({ layer, file, expected, found });
const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return { __error: String(e.message || e) }; } };
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/, ID = /^f[0-9a-f]{10}$/i;
const rel = (f) => path.relative(ROOT, f);

// ---- Archive (days) ----
const daysDir = path.join(FEED, "days");
const dayFiles = fs.existsSync(daysDir) ? fs.readdirSync(daysDir).filter((f) => f.endsWith(".json")).sort() : [];
if (!dayFiles.length) err("archive", rel(daysDir), "at least one day file", "none");
const arch = new Map();            // id -> day
const dayCount = new Map();        // day -> number of stories
let storyTotal = 0, dupIds = 0, missingId = 0;
for (const f of dayFiles) {
  const day = f.replace(/\.json$/, "");
  if (!ISO_DAY.test(day) || Number.isNaN(Date.parse(day))) { err("archive", `feed/days/${f}`, "YYYY-MM-DD.json", f); continue; }
  const j = readJSON(path.join(daysDir, f));
  if (j.__error) { err("archive", `feed/days/${f}`, "valid JSON", j.__error); continue; }
  if (!Array.isArray(j)) { err("archive", `feed/days/${f}`, "array of stories", typeof j); continue; }
  dayCount.set(day, j.length);
  for (const s of j) {
    storyTotal++;
    if (!s || typeof s !== "object" || !s.id) { missingId++; if (missingId <= 5) err("archive", `feed/days/${f}`, "story with id", JSON.stringify(s).slice(0, 80)); continue; }
    if (!s.t || !s.u) err("archive", `feed/days/${f}`, "story with title (t) and url (u)", `${s.id}: t=${!!s.t} u=${!!s.u}`);
    if (arch.has(s.id)) { dupIds++; if (dupIds <= 5) err("archive", `feed/days/${f}`, "unique id across days", `${s.id} also in ${arch.get(s.id)}`); }
    else arch.set(s.id, day);
  }
}
if (dupIds > 5) err("archive", "feed/days", "unique ids", `${dupIds} duplicates in total`);

// ---- Feed index ----
// --repair-feed-index: feed/index.json is written by gather.mjs; when its day list or total drifted from the archive,
// recompute them from feed/days (other fields kept), written to a temporary file and renamed (never half-written).
if (process.argv.includes("--repair-feed-index") && dayCount.size) {
  const f = path.join(FEED, "index.json"), cur = readJSON(f), base = cur.__error ? {} : cur;
  const days = [...dayCount.entries()].sort((x, y) => (x[0] < y[0] ? 1 : -1));
  const fixed = { ...base, updatedAt: base.updatedAt || new Date().toISOString().replace(/\.\d+Z$/, "Z"), total: days.reduce((a, x) => a + x[1], 0), days };
  if (JSON.stringify(fixed) !== JSON.stringify(base)) { fs.writeFileSync(f + ".tmp", JSON.stringify(fixed)); fs.renameSync(f + ".tmp", f); console.log("feed/index.json: days and total recomputed from feed/days"); }
}
const fi = readJSON(path.join(FEED, "index.json"));
if (fi.__error) err("feed-index", "feed/index.json", "valid JSON", fi.__error);
else {
  const days = Array.isArray(fi.days) ? fi.days : [];
  const listed = new Map(days.map(([d, n]) => [d, n]));
  for (const d of dayCount.keys()) if (!listed.has(d)) err("feed-index", "feed/index.json", `day ${d} listed (the archive has ${dayCount.get(d)} stories)`, "missing");
  for (const [d, n] of listed) {
    if (!dayCount.has(d)) err("feed-index", "feed/index.json", `day ${d} has a file in feed/days`, "no such file");
    else if (dayCount.get(d) !== n) err("feed-index", "feed/index.json", `day ${d}: ${dayCount.get(d)} stories (archive)`, `${n} (index)`);
  }
  const sorted = [...days.map((x) => x[0])].sort().reverse();
  if (JSON.stringify(sorted) !== JSON.stringify(days.map((x) => x[0]))) err("feed-index", "feed/index.json", "days newest first", days.slice(0, 4).map((x) => x[0]).join(","));
  const sum = days.reduce((a, x) => a + x[1], 0);
  if (fi.total !== sum) err("feed-index", "feed/index.json", `total = sum of days (${sum})`, String(fi.total));
  if (fi.total !== storyTotal) err("feed-index", "feed/index.json", `total = stories in feed/days (${storyTotal})`, String(fi.total));
  const at = Date.parse(fi.updatedAt);
  if (!Number.isFinite(at)) err("feed-index", "feed/index.json", "updatedAt ISO time", String(fi.updatedAt));
  else if (MAX_AGE_H && Date.now() - at > MAX_AGE_H * 3600e3) warn("feed-index", "feed/index.json", `updatedAt within ${MAX_AGE_H} h`, `${fi.updatedAt} (${((Date.now() - at) / 3600e3).toFixed(1)} h ago)`);
  // gather.mjs names each archive day in Vietnam time, even while UTC is still on the previous date.
  const newestDay = [...dayCount.keys()].sort().pop();
  if (newestDay && Number.isFinite(at) && vnDay(fi.updatedAt) < newestDay) warn("feed-index", "feed/index.json", "updatedAt not before the newest day", fi.updatedAt);
}

// ---- Search index ----
const sdir = path.join(FEED, "search");
const si = readJSON(path.join(sdir, "index.json"));
const inSearch = new Set();
if (si.__error) err("search-index", "feed/search/index.json", "valid JSON", si.__error);
else {
  const months = Array.isArray(si.months) ? si.months : [];
  let listedSum = 0;
  for (const [m, n] of months) {
    const f = path.join(sdir, `${m}.json`);
    if (!fs.existsSync(f)) { err("search-index", `feed/search/${m}.json`, "month file listed in index.json", "missing"); continue; }
    const j = readJSON(f);
    if (j.__error || !Array.isArray(j)) { err("search-index", `feed/search/${m}.json`, "array", j.__error || typeof j); continue; }
    if (j.length !== n) err("search-index", `feed/search/${m}.json`, `${n} entries (index.json)`, String(j.length));
    listedSum += j.length;
    for (const e of j) {
      if (!e || !e.id) { err("search-index", `feed/search/${m}.json`, "entry with id", JSON.stringify(e).slice(0, 80)); continue; }
      if (inSearch.has(e.id)) err("search-index", `feed/search/${m}.json`, "unique id", `${e.id} twice`);
      inSearch.add(e.id);
      if (!arch.has(e.id)) err("search-index", `feed/search/${m}.json`, "story exists in the archive", `${e.id} not in feed/days (dangling reference)`);
      else if (!String(arch.get(e.id)).startsWith(m)) warn("search-index", `feed/search/${m}.json`, `story in month ${m}`, `${e.id} archived under ${arch.get(e.id)}`);
    }
  }
  if (si.listed !== listedSum) err("search-index", "feed/search/index.json", `listed = entries in month files (${listedSum})`, String(si.listed));
  if (fi.total != null && si.total !== fi.total) err("search-index", "feed/search/index.json", `total = feed index total (${fi.total})`, String(si.total));
  if (si.total !== storyTotal) err("search-index", "feed/search/index.json", `total = stories in feed/days (${storyTotal})`, String(si.total));
  const unlisted = storyTotal - inSearch.size;
  if (si.total - si.listed !== unlisted) err("search-index", "feed/search/index.json", `total - listed = stories missing from the month files (${unlisted})`, String(si.total - si.listed));
  const newest = [...dayCount.keys()].sort().pop();
  if (si.last !== newest) err("search-index", "feed/search/index.json", `last = newest archive day (${newest})`, String(si.last));
  if (Array.isArray(si.missing) && si.missing.length) warn("search-index", "feed/search/index.json", "no missing days", si.missing.join(","));
}

// ---- id-map (deep links #read-<id>) ----
const idDir = path.join(FEED, "id-map");
const idMap = new Map();
for (const f of fs.existsSync(idDir) ? fs.readdirSync(idDir) : []) {
  const j = readJSON(path.join(idDir, f));
  if (j.__error) { err("id-map", `feed/id-map/${f}`, "valid JSON", j.__error); continue; }
  for (const [id, d] of Object.entries(j)) idMap.set(id, d);
}
let noMap = 0, badMap = 0;
for (const [id, d] of arch) { if (!idMap.has(id)) noMap++; else if (idMap.get(id) !== d) badMap++; }
if (noMap) err("id-map", "feed/id-map", "every archived id mapped (deep links open)", `${noMap} ids missing`);
if (badMap) err("id-map", "feed/id-map", "id -> the day that holds it", `${badMap} ids point at another day`);
for (const [id, d] of idMap) if (!dayCount.has(d)) { err("id-map", "feed/id-map", "map targets an existing day", `${id} -> ${d}`); break; }

// ---- latest.json ----
const lat = readJSON(path.join(FEED, "latest.json"));
if (lat.__error || !Array.isArray(lat)) err("latest", "feed/latest.json", "array", lat.__error || typeof lat);
else {
  let gone = 0;
  for (const s of lat) if (s && s.id && !arch.has(s.id)) gone++;
  if (gone) warn("latest", "feed/latest.json", "every story also in feed/days", `${gone} of ${lat.length} not in the archive`);
}

const report = {
  generatedAt: new Date().toISOString(), root: ROOT,
  ok: errors.length === 0,
  counts: { days: dayFiles.length, stories: storyTotal, uniqueIds: arch.size, searchListed: inSearch.size, idMap: idMap.size },
  newestDay: [...dayCount.keys()].sort().pop() || null,
  feedIndexUpdatedAt: fi && fi.updatedAt || null,
  errors, warnings,
};
if (OUT) fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(`Data audit: ${report.counts.days} days, ${report.counts.stories} stories, ${errors.length} errors, ${warnings.length} warnings`);
for (const e of errors) console.log(`  ERROR [${e.layer}] ${e.file}: expected ${e.expected}; found ${e.found}`);
for (const w of warnings) console.log(`  warn  [${w.layer}] ${w.file}: expected ${w.expected}; found ${w.found}`);
process.exit(errors.length ? 1 : 0);
