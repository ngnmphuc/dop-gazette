#!/usr/bin/env node
// Offline audit of the Cinematography stream on stored stories (no network request, nothing written to data/):
// data/feed/latest.json and data/feed/days/*.json (bash scripts/pull-data.sh first), each story through the gather's
// gate (classify.mjs screenStored) and then the page's (js/cinegate.js cineVerdict), counted by subject and reason code.
// Usage: node scripts/cinematography-audit.mjs [--before <checkout root>] [--examples 5] [--days 120]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const N = +arg("--examples", 5), DAYS = +arg("--days", 0);
const J = (f) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, "data", f), "utf8")); } catch { return null; } };
const load = async (root) => ({ ...(await import(pathToFileURL(path.join(root, "scripts/lib/classify.mjs")).href)), ...(await import(pathToFileURL(path.join(root, "js/cinegate.js")).href)) });
const NEW = await load(ROOT), OLD = arg("--before") ? await load(path.resolve(arg("--before"))) : null;
const all = new Map();
const add = (L) => (Array.isArray(L) ? L : []).forEach((x) => x && x.id && !all.has(x.id) && all.set(x.id, x));
add(J("feed/latest.json"));
for (const f of fs.readdirSync(path.join(ROOT, "data/feed/days")).sort()) if (f.endsWith(".json") && (!DAYS || Date.parse(f.slice(0, 10)) > Date.now() - DAYS * 864e5)) add(J("feed/days/" + f));
const fest = J("festivals.json"), wl = J("watchlist.json");
const judge = (M, x, ctx) => {
  if (M.syndicated(x.d, x.s)) return { keep: false, code: "republisher" };
  const s = M.screenStored(x);
  if (!s.ok) return { keep: false, code: s.code || "shared: " + String(s.why).replace(/:.*/, ""), why: s.why };
  const v = M.cineVerdict(x, ctx);
  return { ...v, code: v.keep ? v.pillar || v.topic : v.code || "page: " + v.why };
};
const nc = NEW.gateContext(fest, wl), oc = OLD && OLD.gateContext(fest, wl);
let kept = 0, was = 0; const by = {}, ex = {}, lost = {}, lostEx = {}, src = {};
for (const x of all.values()) {
  const r = judge(NEW, x, nc), o = OLD && judge(OLD, x, oc);
  if (r.keep) kept++;
  if (o && o.keep) was++;
  by[r.code] = (by[r.code] || 0) + 1;
  (ex[r.code] ||= []).length < N && ex[r.code].push(`${String(x.s || "").slice(0, 22)} | ${(x.te || x.t).slice(0, 120)}`);
  if (o && o.keep && !r.keep) { lost[r.code] = (lost[r.code] || 0) + 1; (lostEx[r.code] ||= []).length < N * 3 && lostEx[r.code].push(`${String(x.s || "").slice(0, 22)} | ${(x.te || x.t).slice(0, 120)} [${r.why || ""}]`); }
  if (o && !o.keep && r.keep) { lost["(newly kept)"] = (lost["(newly kept)"] || 0) + 1; (lostEx["(newly kept)"] ||= []).length < N * 2 && lostEx["(newly kept)"].push(`${String(x.s || "").slice(0, 22)} | ${(x.te || x.t).slice(0, 120)}`); }
}
console.log(`Cinematography audit: ${all.size} stored stories, ${OLD ? was + " kept before, " : ""}${kept} kept now`);
const P = NEW.CINE_PILLARS;
console.log("Subjects:", P.map((p) => `${p} ${by[p] || 0}`).join(" · "));
console.log("Removed, by reason code:"); for (const [c, n] of Object.entries(by).filter(([c]) => !P.includes(c)).sort((a, b) => b[1] - a[1])) console.log(`  ${c.padEnd(34)} ${n}`);
if (OLD) { console.log("Changed against --before:", JSON.stringify(lost)); for (const [c, L] of Object.entries(lostEx)) { console.log(`\n[changed] ${c}:`); L.forEach((l) => console.log("  " + l)); } }
for (const [c, L] of Object.entries(ex)) { console.log(`\n${c}:`); L.forEach((l) => console.log("  " + l)); }
