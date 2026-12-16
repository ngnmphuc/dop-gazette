// Release calendar for the Releases page (#releases): streaming dates (When To Stream's monthly "Streaming –
// <Month> <Year>" pages, each film's page then telling digital rental/purchase from subscription streaming) and US
// Blu-ray / 4K dates (Blu-ray.com's release calendar). Writes data/releases.json and data/releases-cache.json on the
// data branch. Runs in every gather run with --if-stale (every 12 hours). On a failure the previous files are kept.
//   node scripts/releases.mjs [--if-stale] [--root dir] [--now ISO]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodeEntities, norm } from "./lib/util.mjs";
import { parseWts } from "./lib/whentostream.mjs";
import { wtsMonthSlug, wtsTheaterSlug, parseWtsMonth, titleFromSlug, parseBluray, groupDiscs, parseDrrMonth, parseDrrFilm } from "./lib/releases.mjs";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const ROOT = path.resolve(opt("--root") || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const NOW = opt("--now") ? Date.parse(opt("--now")) : Date.now();
const OUT = path.join(ROOT, "data/releases.json"), CACHE = path.join(ROOT, "data/releases-cache.json");
const UA = "DoPGazette/1.0 (https://github.com/ngnmphuc/dop-gazette; release calendar)";
const WTS = process.env.RELEASES_WTS || "https://whentostream.com";
const BR = process.env.RELEASES_BLURAY || "https://www.blu-ray.com";
const DRR = process.env.RELEASES_DRR || "https://www.dvdsreleasedates.com";
const DAY = 86400000, STALE_H = 12, DETAIL_MAX = 60, DETAIL_AGE = 5 * DAY;
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const prev = rd(OUT, null);
const V = 4; // bumped when the output changes: an older file is rebuilt at once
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
const today = vn.toISOString().slice(0, 10), from = today.slice(0, 8) + "01", until = new Date(NOW + 100 * DAY).toISOString().slice(0, 10);
const inWindow = (d) => d >= from && d <= until;
const errs = [];

// ---------- When To Stream ----------
let vod = null, thr = null;
try {
  // "Streaming – <Month> <Year>" and "In Theaters – <Month> <Year>" (US theatrical, same layout)
  const listed = [], inTh = [];
  for (const [y, m] of months) {
    const j = await get(WTS + "/wp-json/wp/v2/pages?" + new URLSearchParams({ slug: wtsMonthSlug(y, m), _fields: "content" }), true);
    if (Array.isArray(j) && j[0]) listed.push(...parseWtsMonth(j[0].content?.rendered || ""));
    await sleep(400);
    try {
      const k = await get(WTS + "/wp-json/wp/v2/pages?" + new URLSearchParams({ slug: wtsTheaterSlug(y, m), _fields: "content" }), true);
      if (Array.isArray(k) && k[0]) inTh.push(...parseWtsMonth(k[0].content?.rendered || ""));
    } catch (e) { errs.push("wts theaters " + y + "-" + m + ": " + e.message); }
    await sleep(400);
  }
  if (!listed.length && !inTh.length) throw new Error("no film on the monthly pages");
  // Each film's page: title, director, digital (PVOD) and subscription (SVOD) dates. Read once, again after 5 days
  let n = 0;
  for (const x of listed.concat(inTh).filter((x) => inWindow(x.date))) {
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
  const base = (x) => {
    const c = cache.wts[x.slug] || {}, ty = titleFromSlug(x.slug);
    // page titles carry the year: "Wildwood (2026)"
    const pt = /^(.*?)\s*\((\d{4})\)\s*$/.exec(c.t || "");
    if (pt) { c.t = pt[1]; ty.year = ty.year || +pt[2]; }
    return { c, ty };
  };
  thr = inTh.filter((x) => inWindow(x.date)).map((x) => { const { c, ty } = base(x); return { date: x.date, t: c.t || x.title || ty.title, y: ty.year, u: WTS + "/" + x.slug + "/", img: x.img }; })
    .filter((x) => { const k = "t|" + x.date + "|" + x.u; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.date.localeCompare(b.date) || a.t.localeCompare(b.t));
  vod = listed.filter((x) => inWindow(x.date)).map((x) => {
    const { c, ty } = base(x);
    const type = c.svod === x.date ? "SVOD" : c.pvod === x.date ? "PVOD" : "";
    return { date: x.date, t: c.t || x.title || ty.title, y: ty.year, type, on: type === "SVOD" ? c.on : "", th: c.th || "", u: WTS + "/" + x.slug + "/", img: x.img };
  }).filter((x) => { const k = x.date + "|" + x.u; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.date.localeCompare(b.date) || a.t.localeCompare(b.t));
  // forget film pages no longer listed
  const keep = new Set(listed.concat(inTh).map((x) => x.slug));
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

if (!vod && !disc && !drrVod && !drrDisc) { console.error("Releases: all calendar sources failed: " + errs.join("; ")); process.exit(1); }

// ---------- DVDsReleaseDates.com (Digital HD + DVD / Blu-ray / 4K) ----------
let drrVod = null, drrDisc = null;
try {
  const html = await get(DRR + "/", false);
  const listed = parseDrrMonth(html);
  if (!listed.length) throw new Error("no dated movie entries found");
  const details = [];
  for (const item of listed.filter((x) => inWindow(x.date)).slice(0, 100)) {
    try {
      const d = parseDrrFilm(await get(item.u, false), item.u);
      if (!d.t) d.t = item.title;
      if (!d.disc) d.disc = item.date;
      if (!d.y) { const yr = /\b(19|20)\d{2}\b/.exec(item.title); if (yr) d.y = +yr[0]; }
      details.push(d);
    } catch (e) { errs.push("dvdsreleasedates " + item.slug + ": " + e.message); }
    await sleep(250);
  }
  drrVod = details.filter((x) => x.vod).map((x) => ({ date:x.vod,t:x.t,y:x.y,type:"PVOD",on:"",u:x.u,source:"dvdsreleasedates" }));
  drrDisc = details.filter((x) => x.disc && x.fmt.some((f) => f !== "DVD")).map((x) => ({ t:x.t,y:x.y,date:x.disc,fmt:x.fmt.filter((f) => f !== "DVD"),ed:[],studio:"",u:x.u,source:"dvdsreleasedates" }));
  if (!drrVod.length && !drrDisc.length) throw new Error("no Digital HD or Blu-ray/4K dates parsed");
} catch (e) { errs.push("dvdsreleasedates: " + e.message); }

// ---------- Cinematographers (Wikidata P344, director of photography), for the Watchlist DoPs tab ----------
// One SPARQL query per 40 titles (6 at most per run); a title found is asked again after 30 days, one not found after
// 14. A film matches by its English label and, when the release has a year, a publication year within one year.
const WD = process.env.RELEASES_WIKIDATA || "https://query.wikidata.org/sparql";
cache.dop = cache.dop || {};
const dkey = (x) => norm(x.t) + "|" + (x.y || "");
let dopErr = 0;
{
  const items = [...(thr || prev?.thr || []), ...(vod || prev?.vod || []), ...(disc || prev?.disc || []), ...(drrVod || prev?.drrVod || []), ...(drrDisc || prev?.drrDisc || [])];
  const want = [], seenK = new Set();
  for (const x of items) {
    const k = dkey(x), c = cache.dop[k];
    if (seenK.has(k) || !x.t) continue;
    seenK.add(k);
    if (c && NOW - Date.parse(c.at) < (c.d.length ? 30 : 14) * DAY) continue;
    want.push(x);
  }
  const lit = (t) => '"' + String(t).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"@en';
  for (let i = 0; i < want.length && i < 240; i += 40) {
    const batch = want.slice(i, i + 40);
    const q = "SELECT ?l ?y ?dopLabel WHERE { VALUES ?l { " + [...new Set(batch.map((x) => lit(x.t)))].join(" ") + " } ?f rdfs:label ?l ; wdt:P344 ?dop . OPTIONAL { ?f wdt:P577 ?d . BIND(YEAR(?d) AS ?y) } SERVICE wikibase:label { bd:serviceParam wikibase:language \"en\". } }";
    try {
      const j = await fetch(WD + "?" + new URLSearchParams({ query: q, format: "json" }), { headers: { "User-Agent": UA, Accept: "application/sparql-results+json" }, signal: AbortSignal.timeout(40000) }).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
      const rows = (j.results?.bindings || []).map((b) => ({ l: b.l?.value || "", y: b.y ? +b.y.value : 0, dop: b.dopLabel?.value || "" })).filter((r) => r.dop && !/^Q\d+$/.test(r.dop));
      for (const x of batch) {
        let m = rows.filter((r) => r.l === x.t);
        if (x.y) m = m.filter((r) => !r.y || Math.abs(r.y - x.y) <= 1);
        else if (new Set(m.map((r) => r.y)).size > 1) m = []; // several films of that name and no year: none
        cache.dop[dkey(x)] = { at: new Date(NOW).toISOString(), d: [...new Set(m.map((r) => r.dop))].slice(0, 4) };
      }
    } catch (e) { dopErr++; errs.push("wikidata: " + e.message); }
    await sleep(1000);
  }
  // forget titles no longer listed
  for (const k of Object.keys(cache.dop)) if (!seenK.has(k)) delete cache.dop[k];
}
const withDop = (L) => L && L.map((x) => { const c = cache.dop[dkey(x)]; return c && c.d.length ? { ...x, dop: c.d } : x; });
vod = withDop(vod); disc = withDop(disc); thr = withDop(thr); drrVod = withDop(drrVod); drrDisc = withDop(drrDisc);
const mergeRows = (a,b) => { const m=new Map(); for(const x of [...(a||[]),...(b||[])]) { const k=norm(x.t)+"|"+(x.y||"")+"|"+x.date, p=m.get(k); if(!p)m.set(k,{...x}); else { p.fmt=[...new Set([...(p.fmt||[]),...(x.fmt||[])])]; p.ed=[...new Set([...(p.ed||[]),...(x.ed||[])])]; if(!p.u&&x.u)p.u=x.u; if(!p.source)p.source=x.source; } } return [...m.values()].sort((x,y)=>x.date.localeCompare(y.date)||x.t.localeCompare(y.t)); };
const finalVod = mergeRows(vod || prev?.vod, drrVod || prev?.drrVod);
const finalDisc = mergeRows(disc || prev?.disc, drrDisc || prev?.drrDisc);
const keepDop = (L) => L && L.map((x) => { const c = cache.dop[dkey(x)]; return c && c.d.length && !x.dop ? { ...x, dop: c.d } : x; });

const out = {
  v: V, updatedAt: new Date(NOW).toISOString(), today,
  src: { wts: { ok: !!vod, n: (vod || prev?.vod || []).length }, bluray: { ok: !!disc, n: (disc || prev?.disc || []).length }, dvdsreleasedates: { ok: !!(drrVod || drrDisc), vod: (drrVod || prev?.drrVod || []).length, disc: (drrDisc || prev?.drrDisc || []).length } },
  thr: thr || keepDop(prev?.thr) || [], vod: finalVod || [], disc: finalDisc || [], drrVod: drrVod || prev?.drrVod || [], drrDisc: drrDisc || prev?.drrDisc || [],
};
fs.writeFileSync(OUT, JSON.stringify(out));
fs.writeFileSync(CACHE, JSON.stringify(cache));
console.log(`Releases: ${out.thr.length} theatrical, ${out.vod.length} streaming${vod ? "" : " (kept)"}, ${out.disc.length} discs${disc ? "" : " (kept)"}${errs.length ? "; " + errs.length + " errors: " + errs.slice(0, 3).join("; ") : ""}`);
