#!/usr/bin/env node
// Offline audit of the Film News gate on stored stories (no network request, nothing written to data/):
// data/film/latest.json and data/film/days/*.json (bash scripts/pull-data.sh first), each story through
// classify.mjs filmGate, counted by reason code, with examples.
// Usage: node scripts/film-news-audit.mjs [--dir data/film] [--before <checkout>/scripts/lib/classify.mjs]
//        [--examples 15] [--json out.json]
// --before compares with another version of the classifier (a checkout of an earlier commit): kept/removed counts
// and how many stories the earlier gate kept that the current one files under each exclusion.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const DIR = path.resolve(arg("--dir", path.join(ROOT, "data", "film")));
const N = +arg("--examples", 12);
const NEW = await import(pathToFileURL(path.join(ROOT, "scripts", "lib", "classify.mjs")).href);
const OLD = arg("--before") ? await import(pathToFileURL(path.resolve(arg("--before"))).href) : null;

const seen = new Set(), all = [];
const add = (f) => { try { for (const x of JSON.parse(fs.readFileSync(f, "utf8"))) if (x && x.id && !seen.has(x.id)) { seen.add(x.id); all.push(x); } } catch {} };
add(path.join(DIR, "latest.json"));
try { for (const f of fs.readdirSync(path.join(DIR, "days")).sort()) if (/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) add(path.join(DIR, "days", f)); } catch {}
if (!all.length) { console.error(`No film press stories under ${DIR} (run bash scripts/pull-data.sh)`); process.exit(1); }

const GROUP = {
  irrelevant_personal: "personal/gossip", irrelevant_gossip: "personal/gossip",
  irrelevant_tv_entertainment: "TV entertainment", irrelevant_music: "music",
  irrelevant_streaming_guide: "guides/promotion", irrelevant_promotion: "guides/promotion", irrelevant_prediction: "guides/promotion",
};
const codes = {}, ex = {}, before = { kept: 0, removed: 0, keptByNewExclusion: {} };
let kept = 0, removed = 0, uncertain = 0, republisher = 0;
for (const x of all) {
  if (NEW.syndicated(x.d, x.s)) { republisher++; continue; }
  const g = NEW.filmGate(x);
  codes[g.code] = (codes[g.code] || 0) + 1;
  (ex[g.code] = ex[g.code] || []).length < N && ex[g.code].push(`${(x.s || "").slice(0, 18)} | ${(x.te || x.t).slice(0, 140)}`);
  if (g.ok) kept++; else removed++;
  if (g.uncertain) uncertain++;
  if (OLD) {
    const o = OLD.filmGate(x);
    if (o.ok) { before.kept++; if (!g.ok) { const k = GROUP[g.code] || g.code; before.keptByNewExclusion[k] = (before.keptByNewExclusion[k] || 0) + 1; } } else before.removed++;
  }
}
const grouped = {}; for (const [c, n] of Object.entries(codes)) if (GROUP[c]) grouped[GROUP[c]] = (grouped[GROUP[c]] || 0) + n;
console.log(`Film News audit: ${all.length} stored stories (${republisher} republisher copies skipped), ${kept} kept, ${removed} removed, ${uncertain} uncertain (undecided, specialist outlet)`);
console.log("By reason code:"); for (const [c, n] of Object.entries(codes).sort((a, b) => b[1] - a[1])) console.log(`  ${c.padEnd(30)} ${n}`);
console.log("Removed, grouped:", JSON.stringify(grouped));
if (OLD) console.log(`Before (${arg("--before")}): ${before.kept} kept, ${before.removed} removed; kept before and now excluded:`, JSON.stringify(before.keptByNewExclusion));
for (const [c, L] of Object.entries(ex)) { console.log(`\n${c} (examples):`); for (const l of L) console.log("  " + l); }
if (arg("--json")) fs.writeFileSync(arg("--json"), JSON.stringify({ total: all.length, republisher, kept, removed, uncertain, codes, grouped, before: OLD ? before : null }, null, 1));
