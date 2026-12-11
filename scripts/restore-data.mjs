// Restores archive data from a backup (scripts/backup-data.sh / the weekly Release) into a working copy, never
// removing anything that is already there:
//   node scripts/restore-data.mjs <backup.tar.gz | unpacked dir> [--to <dir>] [--full | --month YYYY-MM | --day YYYY-MM-DD | --story <id> | --config] [--dry-run]
// --to        the checkout to restore into (default: the current directory); its data/ is changed, nothing else
// --full      every archive day, the film press, festivals and source state. Story files are merged (stories missing
//             here are added back, stories present are kept as they are); other files are copied only when missing
//             here, or when --replace is given
// --month     the archive days of one month (merged the same way)
// --day       one archive day (merged)
// --story     one story by id, put back into its day file (from the backup's id-map, or by searching every day)
// --config    the hand-maintained files of main as they were at backup time (watchlist, sources, event times,
//             config/), written under restored-main/ for comparison; nothing on main is overwritten
// --dry-run   only report what would change
// Afterwards: node scripts/build-indexes.mjs --full && node scripts/test-data.mjs, then save the data branch as
// scripts/gather-run.sh does (docs/ARCHITECTURE.md, "Sao lưu và khôi phục"). Prints a JSON summary on the last line.
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const has = (k) => argv.includes(k);
const src0 = argv[0];
if (!src0 || src0.startsWith("--")) { console.error("usage: node scripts/restore-data.mjs <backup.tar.gz|dir> [--to dir] [--full|--month YYYY-MM|--day YYYY-MM-DD|--story id|--config] [--dry-run] [--replace]"); process.exit(2); }
const TO = path.resolve(opt("--to") || ".");
const DRY = has("--dry-run"), REPLACE = has("--replace");

// The backup, unpacked (a directory is used as it is)
let SRC = path.resolve(src0), tmp = "";
if (fs.statSync(SRC).isFile()) {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "restore-"));
  execFileSync("tar", ["-xzf", SRC, "-C", tmp]);
  SRC = tmp;
}
const done = () => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); };
const rd = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const items = (j) => (Array.isArray(j) ? j : j.items || []);
const summary = { mode: "", days: 0, added: 0, kept: 0, files: [], skipped: [] };

function write(f, v) {
  summary.files.push(path.relative(TO, f));
  if (DRY) return;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v));
}
// One day file: stories of the backup that this copy lacks are added back (same order: newest first)
function mergeDay(name, onlyId, dir = "data/feed/days") {
  const from = path.join(SRC, dir, name), to = path.join(TO, dir, name);
  if (!fs.existsSync(from)) return false;
  const b = rd(from), bItems = items(b).filter((x) => !onlyId || x.id === onlyId);
  if (!bItems.length) return false;
  const cur = fs.existsSync(to) ? rd(to) : Array.isArray(b) ? [] : Object.assign({}, b, { items: [] });
  const curItems = items(cur), ids = new Set(curItems.map((x) => x.id));
  const add = bItems.filter((x) => !ids.has(x.id));
  summary.kept += curItems.length; summary.added += add.length; summary.days++;
  if (!add.length) return true;
  const merged = curItems.concat(add).sort((a, c) => Date.parse(c.p || c.at || 0) - Date.parse(a.p || a.at || 0));
  write(to, Array.isArray(cur) ? merged : Object.assign({}, cur, { items: merged }));
  return true;
}
function copyIfMissing(rel) {
  const from = path.join(SRC, rel), to = path.join(TO, rel);
  if (!fs.existsSync(from)) return;
  if (fs.existsSync(to) && !REPLACE) { summary.skipped.push(rel); return; }
  write(to, fs.readFileSync(from, "utf8"));
}
const dayFiles = () => (fs.existsSync(path.join(SRC, "data/feed/days")) ? fs.readdirSync(path.join(SRC, "data/feed/days")).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort() : []);

try {
  if (!fs.existsSync(path.join(SRC, "data/feed/days"))) throw new Error("the backup has no data/feed/days");
  const month = opt("--month"), day = opt("--day"), story = opt("--story");
  if (month) {
    if (!/^\d{4}-\d\d$/.test(month)) throw new Error("--month wants YYYY-MM");
    summary.mode = "month " + month;
    const fs1 = dayFiles().filter((f) => f.startsWith(month));
    if (!fs1.length) throw new Error("no archive day of " + month + " in the backup");
    fs1.forEach((f) => mergeDay(f));
  } else if (day) {
    summary.mode = "day " + day;
    if (!mergeDay(day + ".json")) throw new Error("no archive day " + day + " in the backup");
  } else if (story) {
    summary.mode = "story " + story;
    let where = "";
    const shard = path.join(SRC, "data/feed/id-map", story.charAt(1) + ".json");
    if (fs.existsSync(shard)) { const v = rd(shard)[story]; if (v) where = String(v).slice(0, 10) + ".json"; }
    const cands = where ? [where] : dayFiles();
    if (!cands.some((f) => mergeDay(f, story))) throw new Error("story " + story + " is not in the backup");
  } else if (has("--config")) {
    summary.mode = "config";
    const base = path.join(SRC, "main");
    if (!fs.existsSync(base)) throw new Error("this backup has no main/ (made before 5 Dec 2026)");
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of walk(base)) write(path.join(TO, "restored-main", path.relative(base, f)), fs.readFileSync(f, "utf8"));
  } else if (has("--full")) {
    summary.mode = "full";
    dayFiles().forEach((f) => mergeDay(f));
    // The film press archive (data/film/days, since 5 Dec 2026): merged day by day the same way
    const fdir = path.join(SRC, "data/film/days");
    if (fs.existsSync(fdir)) for (const f of fs.readdirSync(fdir).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) mergeDay(f, null, "data/film/days");
    copyIfMissing("data/film/index.json");
    // The film press stream: stories of the backup missing here are added back
    const fb = path.join(SRC, "data/film/latest.json"), ft = path.join(TO, "data/film/latest.json");
    if (fs.existsSync(fb)) {
      if (!fs.existsSync(ft)) write(ft, fs.readFileSync(fb, "utf8"));
      else {
        const cur = rd(ft), ids = new Set(items(cur).map((x) => x.id));
        const add = items(rd(fb)).filter((x) => !ids.has(x.id));
        if (add.length) { const m = items(cur).concat(add).sort((a, c) => Date.parse(c.p || c.at || 0) - Date.parse(a.p || a.at || 0)); write(ft, Array.isArray(cur) ? m : Object.assign({}, cur, { items: m })); }
        summary.added += add.length;
      }
    }
    for (const rel of ["data/feed/index.json", "data/feed/latest.json", "data/festivals.json", "data/festivals-cache.json", "data/feed/state.json", "data/feed/seen.txt", "data/feed/domains.json", "data/feed/runs.json", "data/live.json", "data/releases.json", "data/releases-cache.json", "data/books.json", "data/books-state.json", "data/dop-profiles.json", "data/dop-profiles-state.json"]) copyIfMissing(rel);
  } else throw new Error("say what to restore: --full, --month, --day, --story or --config");
  console.log(`Restore (${summary.mode})${DRY ? " — dry run" : ""}: ${summary.added} stories added back over ${summary.days} day files; ${summary.files.length} files written${summary.skipped.length ? "; kept as they are: " + summary.skipped.join(", ") : ""}`);
  if (summary.files.length && !DRY && summary.mode !== "config") console.log("Next: node scripts/build-indexes.mjs --full && node scripts/test-data.mjs");
  console.log(JSON.stringify(summary));
  done();
} catch (e) {
  done();
  console.error("restore: " + e.message);
  process.exit(1);
}
