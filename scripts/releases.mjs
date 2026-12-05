// Release calendar for the Releases page (#releases): streaming dates (When To Stream's monthly "Streaming –
// <Month> <Year>" pages, each film's page then telling digital rental/purchase from subscription streaming) and US
// Blu-ray / 4K dates (Blu-ray.com's release calendar). Writes data/releases.json and data/releases-cache.json on the
// data branch. Runs in every gather run with --if-stale (every 12 hours). On a failure the previous files are kept.
//   node scripts/releases.mjs [--if-stale] [--root dir] [--now ISO]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodeEntities } from "./lib/util.mjs";
import { parseWts } from "./lib/whentostream.mjs";
import { wtsMonthSlug, parseWtsMonth, titleFromSlug, parseBluray, groupDiscs } from "./lib/releases.mjs";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const ROOT = path.resolve(opt("--root") || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const NOW = opt("--now") ? Date.parse(opt("--now")) : Date.now();
const OUT = path.join(ROOT, "data/releases.json"), CACHE = path.join(ROOT, "data/releases-cache.json");
const UA = "DoPGazette/1.0 (https://github.com/ngnmphuc/dop-gazette; release calendar)";
const WTS = process.env.RELEASES_WTS || "https://whentostream.com";
const BR = process.env.RELEASES_BLURAY || "https://www.blu-ray.com";
const DAY = 86400000, STALE_H = 12, DETAIL_MAX = 60, DETAIL_AGE = 5 * DAY;
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const prev = rd(OUT, null);
const V = 2; // bumped when the output changes: an older file is rebuilt at once
if (argv.includes("--if-stale") && prev && prev.v === V && NOW - Date.parse(prev.updatedAt || 0) < STALE_H * 3600000) {
  console.log("Releases: fresh (" + prev.updatedAt + "), skipped");
  process.exit(0);
}
const cache = rd(CACHE, { v: 1, wts: {} });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, json) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: json ? "application/json" : "text/html" }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
  if (json) return r.json();
  // Blu-ray.com serves Windows-1252 ("Demon’s" came out as "Demon�s" read as UTF-8)
  const cs = (/charset=([\w-]+)/i.exec(r.headers.get("content-type") || "") || [])[1] || "utf-8";
  const buf = await r.arrayBuffer();
  try { return new TextDecoder(/^utf-?8$/i.test(cs) ? "utf-8" : cs, { fatal: /^utf-?8$/i.test(cs) }).decode(buf); } catch { return new TextDecoder("windows-1252").decode(buf); }
}
// The current month and the next two, in Vietnam time
const vn = new Date(NOW + 7 * 3600000);
const months = [0, 1, 2].map((k) => { const d = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() + k, 1)); return [d.getUTCFullYear(), d.getUTCMonth() + 1]; });
const today = vn.toISOString().slice(0, 10), from = new Date(NOW - 7 * DAY).toISOString().slice(0, 10), until = new Date(NOW + 100 * DAY).toISOString().slice(0, 10);
const inWindow = (d) => d >= from && d <= until;
const errs = [];

// ---------- When To Stream ----------
let vod = null;
try {
  const listed = [];
  for (const [y, m] of months) {
    const j = await get(WTS + "/wp-json/wp/v2/pages?" + new URLSearchParams({ slug: wtsMonthSlug(y, m), _fields: "content" }), true);
    if (Array.isArray(j) && j[0]) listed.push(...parseWtsMonth(j[0].content?.rendered || ""));
    await sleep(400);
  }
  if (!listed.length) throw new Error("no film on the monthly pages");
  // Each film's page: title, director, digital (PVOD) and subscription (SVOD) dates. Read once, again after 5 days
  let n = 0;
  for (const x of listed.filter((x) => inWindow(x.date))) {
    const c = cache.wts[x.slug];
    if (c && NOW - Date.parse(c.at) < DETAIL_AGE) continue;
    if (n++ >= DETAIL_MAX) break;
    try {
      const j = await get(WTS + "/wp-json/wp/v2/pages?" + new URLSearchParams({ slug: x.slug, _fields: "title,content" }), true);
      const pg = Array.isArray(j) ? j[0] : null;
      const d = pg ? parseWts(pg.content?.rendered || "") : {};
      cache.wts[x.slug] = { at: new Date(NOW).toISOString(), t: pg ? decodeEntities(pg.title?.rendered || "").trim() : "", th: d.th || "", pvod: d.pvod || "", svod: d.svod || "", on: d.svodOn || "" };
    } catch (e) { errs.push("wts " + x.slug + ": " + e.message); }
    await sleep(300);
  }
  const seen = new Set();
  vod = listed.filter((x) => inWindow(x.date)).map((x) => {
    const c = cache.wts[x.slug] || {}, ty = titleFromSlug(x.slug);
    // page titles carry the year: "Wildwood (2026)"
    const pt = /^(.*?)\s*\((\d{4})\)\s*$/.exec(c.t || "");
    if (pt) { c.t = pt[1]; ty.year = ty.year || +pt[2]; }
    const type = c.svod === x.date ? "SVOD" : c.pvod === x.date ? "PVOD" : "";
    return { date: x.date, t: c.t || x.title || ty.title, y: ty.year, type, on: type === "SVOD" ? c.on : "", th: c.th || "", u: WTS + "/" + x.slug + "/", img: x.img };
  }).filter((x) => { const k = x.date + "|" + x.u; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.date.localeCompare(b.date) || a.t.localeCompare(b.t));
  // forget film pages no longer listed
  const keep = new Set(listed.map((x) => x.slug));
  for (const k of Object.keys(cache.wts)) if (!keep.has(k)) delete cache.wts[k];
} catch (e) { errs.push("whentostream: " + e.message); }

// ---------- Blu-ray.com (US release calendar) ----------
let disc = null;
try {
  const all = [];
  for (const [y, m] of months) {
    all.push(...parseBluray(await get(BR + "/movies/releasedates.php?" + new URLSearchParams({ year: String(y), month: String(m) }), false)));
    await sleep(1500);
  }
  if (!all.length) throw new Error("no title in the calendar");
  disc = groupDiscs(all.filter((x) => inWindow(x.date)));
} catch (e) { errs.push("blu-ray.com: " + e.message); }

if (!vod && !disc) { console.error("Releases: both sources failed: " + errs.join("; ")); process.exit(1); }
const out = {
  v: V, updatedAt: new Date(NOW).toISOString(), today,
  src: { wts: { ok: !!vod, n: (vod || prev?.vod || []).length }, bluray: { ok: !!disc, n: (disc || prev?.disc || []).length } },
  vod: vod || prev?.vod || [], disc: disc || prev?.disc || [],
};
fs.writeFileSync(OUT, JSON.stringify(out));
fs.writeFileSync(CACHE, JSON.stringify(cache));
console.log(`Releases: ${out.vod.length} streaming${vod ? "" : " (kept)"}, ${out.disc.length} discs${disc ? "" : " (kept)"}${errs.length ? "; " + errs.length + " errors: " + errs.slice(0, 3).join("; ") : ""}`);
