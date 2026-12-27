#!/usr/bin/env node
// Per-outlet yield of the 11 major film press outlets in this gather run (27 Dec 2026): written to the job summary and
// kept in data/feed/press-report.json (read by nobody else; not published). Copies hidden are counted here because the
// groups are settled by build-indexes.mjs. Never fails a run.
import fs from "node:fs";
import { MAJOR, reportMarkdown } from "./lib/press-ai.mjs";
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const F = "data/feed/press-report.json", R = read(F, null);
if (R && R.outlets) {
  const dup = read("data/feed/offfront.json", {}).duplicates || {}, cut = Date.now() - 72 * 36e5;
  for (const o of Object.values(R.outlets)) o.deduped = 0;
  for (const x of read("data/film/latest.json", [])) {
    const f = x && MAJOR.get(x.f), o = f && R.outlets[f.outlet || f.name];
    if (o && dup[x.id] && Date.parse(x.at || 0) >= cut) o.deduped++;
  }
  const md = reportMarkdown(R), quiet = Object.entries(R.outlets).filter(([, o]) => !o.fetched).map(([n]) => n);
  R.quiet = quiet;
  fs.writeFileSync(F, JSON.stringify(R) + "\n");
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "\n" + md + "\n");
  if (quiet.length) console.log("::notice::No story read from: " + quiet.join(", ") + " (unchanged feeds answer 304)");
}
