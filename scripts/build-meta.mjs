// Pipeline metadata (called by publish.sh): node scripts/build-meta.mjs <site dir>
// Writes <site>/data/pipeline-meta.json: {generatedAt, latestStoryAt, totalTrackedDops, activeSourcesCount,
// sourcesCount}. The header's freshness badge and counters read it, so nothing on the page is a placeholder number.
// latestStoryAt is the newest effective story time (publication time capped at the time it was gathered);
// activeSourcesCount counts the feeds read successfully in the last 48 hours.
import fs from "node:fs";
import path from "node:path";

const site = process.argv[2] || ".";
const root = process.env.META_ROOT || ".";
const read = (p, d) => { try { return JSON.parse(fs.readFileSync(path.join(root, p), "utf8")); } catch { return d; } };
const now = Date.now();
const ft = (x) => { const p = Date.parse(x.p || ""), a = Date.parse(x.at || ""); return Math.min(Number.isFinite(p) ? p : Infinity, Number.isFinite(a) ? a : Infinity); };
let latest = 0;
for (const f of ["data/feed/latest.json", "data/film/latest.json"]) for (const x of read(f, [])) { const t = ft(x); if (Number.isFinite(t) && t <= now + 36e5 && t > latest) latest = t; }
const wl = read("data/watchlist.json", {});
const feeds = Object.values(read("data/feed/state.json", {}).feeds || {});
const active = feeds.filter((f) => Date.now() - Date.parse(f.lastSuccessAt || f.lastOk || "") < 48 * 36e5).length;
const out = {
  v: 1,
  generatedAt: new Date(now).toISOString().replace(/\.\d+Z$/, "Z"),
  latestStoryAt: latest ? new Date(latest).toISOString().replace(/\.\d+Z$/, "Z") : null,
  totalTrackedDops: Array.isArray(wl.names) ? wl.names.length : 0,
  activeSourcesCount: active,
  sourcesCount: feeds.length,
};
fs.mkdirSync(path.join(site, "data"), { recursive: true });
fs.writeFileSync(path.join(site, "data/pipeline-meta.json"), JSON.stringify(out));
console.log("pipeline meta: " + JSON.stringify(out));
