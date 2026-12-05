// Guard before saving the data branch: no archive day may lose stories abnormally.
//   node scripts/check-days.mjs <old data commit>
// Compares each data/feed/days/*.json of that commit with the working copy. Fails (exit 1) when a day file
// disappeared, or lost 10 or more stories, or more than 20 % of them; smaller drops are printed as warnings (a
// story can legitimately leave when the filters are tightened). Prints the warnings for the gather log.
// The film press archive (data/film/days) is checked the same way, except that a day older than its retention
// (data/film/index.json keepDays, config limits.filmKeepDays) may be deleted, and nothing in it may be lost.
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const OLD = process.argv[2];
if (!OLD) process.exit(0);
const ls = (dir) => execFileSync("git", ["ls-tree", "--name-only", OLD, dir], { encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".json"));
let keep = 365;
try { keep = JSON.parse(fs.readFileSync("data/film/index.json", "utf8")).keepDays || keep; } catch {}
const cut = new Date(Date.now() + 7 * 36e5 - keep * 864e5).toISOString().slice(0, 10);
const film = ls("data/film/days/").filter((f) => f.slice(-15, -5) >= cut);
const list = [...ls("data/feed/days/"), ...film];
const errors = [], warns = [];
for (const f of list) {
  let before = 0, after = 0;
  try { before = JSON.parse(execFileSync("git", ["show", `${OLD}:${f}`], { encoding: "utf8", maxBuffer: 64 << 20 })).length; } catch { continue; }
  if (!fs.existsSync(f)) { errors.push(`${f} is gone (had ${before} stories)`); continue; }
  try { after = JSON.parse(fs.readFileSync(f, "utf8")).length; } catch { errors.push(`${f} does not parse`); continue; }
  const lost = before - after;
  if (lost <= 0) continue;
  if (f.startsWith("data/film/")) { errors.push(`${f}: ${before} → ${after} stories (the film press archive never loses stories)`); continue; }
  if (lost >= 10 || lost > before * 0.2) errors.push(`${f}: ${before} → ${after} stories`);
  else warns.push(`${f}: ${before} → ${after} stories`);
}
for (const w of warns) console.log("warning: " + w);
for (const e of errors) console.log("::error::" + e);
console.log(`Day check: ${list.length} days compared, ${errors.length} abnormal drops, ${warns.length} small drops.`);
process.exit(errors.length ? 1 : 0);
