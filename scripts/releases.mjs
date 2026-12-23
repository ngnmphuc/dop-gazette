// Release calendar for the Releases page (#releases) & Torrent tab (#torrent): streaming dates (When To Stream's
// monthly "Streaming – <Month> <Year>" pages), US Blu-ray / 4K dates (Blu-ray.com's release calendar), and Digital HD
// + disc dates (DVDsReleaseDates.com). Writes data/releases.json and data/releases-cache.json on the data branch.
//   node scripts/releases.mjs [--if-stale] [--root dir] [--now ISO]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodeEntities, norm } from "./lib/util.mjs";
import { parseWts } from "./lib/whentostream.mjs";
import {
  wtsMonthSlug,
  wtsTheaterSlug,
  drrDiscMonthPath,
  drrVodMonthPath,
  parseWtsMonth,
  titleFromSlug,
  parseBluray,
  groupDiscs,
  parseDrrMonth,
  parseDrrFilm,
  pickEarliestDigitalRelease,
  pickEarliestHomeRelease,
  cleanDrrTitle,
} from "./lib/releases.mjs";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const ROOT = path.resolve(opt("--root") || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const NOW = opt("--now") ? Date.parse(opt("--now")) : Date.now();
const OUT = path.join(ROOT, "data/releases.json"), CACHE = path.join(ROOT, "data/releases-cache.json");
const UA = "DoPGazette/1.0 (https://github.com/ngnmphuc/dop-gazette; release calendar)";
const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36";
const WTS = process.env.RELEASES_WTS || "https://whentostream.com";
const BR = process.env.RELEASES_BLURAY || "https://www.blu-ray.com";
const DRR = process.env.RELEASES_DRR || "https://www.dvdsreleasedates.com";
const DAY = 86400000, STALE_H = 12, DETAIL_MAX = 120, DETAIL_AGE = 5 * DAY;
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const prev = rd(OUT, null);
const V = 7; // 7: "Title ( 2025 )" is read as a title and its year (Dec 2026: the release date's year was used instead)
const WTS_REV = 2;
const drrFailedPrev = prev?.src?.dvdsreleasedates?.ok === false;
const staleLimitMs = (drrFailedPrev ? 1 : STALE_H) * 3600000;
if (argv.includes("--if-stale") && prev && prev.v === V && NOW - Date.parse(prev.updatedAt || 0) < staleLimitMs) {
  console.log("Releases: fresh (" + prev.updatedAt + "), skipped");
  process.exit(0);
}
const cache = rd(CACHE, { v: 1, wts: {}, drr: {} });
cache.wts = cache.wts || {};
cache.drr = cache.drr || {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, json, browser = false) {
  const headers = browser
    ? {
        "User-Agent": BROWSER_UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      }
    : { "User-Agent": UA, Accept: json ? "application/json" : "text/html" };
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
  if (json) return r.json();
  // Blu-ray.com serves Windows-1252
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
  let n = 0;
  for (const x of listed.concat(inTh).filter((x) => inWindow(x.date))) {
    const c = cache.wts[x.slug];
    if (c && c.rev === WTS_REV && NOW - Date.parse(c.at) < DETAIL_AGE) continue;
    if (n++ >= DETAIL_MAX) break;
    try {
      const j = await get(WTS + "/wp-json/wp/v2/pages?" + new URLSearchParams({ slug: x.slug, _fields: "title,content" }), true);
      const pg = Array.isArray(j) ? j[0] : null;
      const d = pg ? parseWts(pg.content?.rendered || "") : {};
      cache.wts[x.slug] = { rev: WTS_REV, at: new Date(NOW).toISOString(), t: pg ? decodeEntities(pg.title?.rendered || "").trim() : "", th: d.th || "", pvod: d.pvod || "", svod: d.svod || "", on: d.svodOn || "" };
    } catch (e) { errs.push("wts " + x.slug + ": " + e.message); }
    await sleep(300);
  }
  const seen = new Set();
  const base = (x) => {
    const c = { ...(cache.wts[x.slug] || {}) }, ty = titleFromSlug(x.slug);
    const pt = /^(.*?)\s*\((\d{4})\)\s*$/.exec(c.t || "");
    if (pt) { c.t = pt[1]; ty.year = ty.year || +pt[2]; }
    return { c, ty };
  };
  thr = inTh.filter((x) => inWindow(x.date)).map((x) => { const { c, ty } = base(x); return { date: x.date, t: c.t || x.title || ty.title, y: ty.year, u: WTS + "/" + x.slug + "/", img: x.img }; })
    .filter((x) => { const k = "t|" + x.date + "|" + x.u; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.date.localeCompare(b.date) || a.t.localeCompare(b.t));
  vod = listed.filter((x) => inWindow(x.date)).map((x) => {
    const { c, ty } = base(x);
    const earlyPvod = c.svod === x.date && c.pvod && c.pvod < x.date;
    const date = earlyPvod ? c.pvod : x.date;
    const type = earlyPvod ? "PVOD" : c.svod === x.date ? "SVOD" : c.pvod === x.date ? "PVOD" : "";
    return {
      date,
      t: c.t || x.title || ty.title,
      y: ty.year,
      type,
      on: type === "SVOD" ? c.on : "",
      th: c.th || "",
      ...(c.pvod && c.pvod !== date ? { pvod: c.pvod } : {}),
      u: WTS + "/" + x.slug + "/",
      img: x.img,
    };
  }).filter((x) => { const k = x.date + "|" + x.u; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.date.localeCompare(b.date) || a.t.localeCompare(b.t));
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

// ---------- DVDsReleaseDates.com (Digital HD + physical-release backup) ----------
let drrVod = null, drrDisc = null;
try {
  const bySlug = new Map();
  let firstDrrErr = "";
  const addDrrList = (items) => {
    for (const it of items) {
      if (!inWindow(it.date)) continue;
      const p = bySlug.get(it.slug);
      if (!p) {
        bySlug.set(it.slug, {
          slug: it.slug,
          title: it.title,
          u: DRR + it.slug,
          img: it.img || "",
          imdbRating: it.imdbRating || "",
          vodDate: it.kind === "vod" ? it.date : "",
          discDate: it.kind === "disc" ? it.date : "",
        });
      } else {
        if (!p.img && it.img) p.img = it.img;
        if (!p.imdbRating && it.imdbRating) p.imdbRating = it.imdbRating;
        if (it.kind === "vod" && (!p.vodDate || it.date < p.vodDate)) p.vodDate = it.date;
        if (it.kind === "disc" && (!p.discDate || it.date < p.discDate)) p.discDate = it.date;
      }
    }
  };

  const drrPages = [
    [DRR + "/", "disc"],
    [DRR + "/digital-releases/", "vod"],
    ...months.slice(1).flatMap(([y, m]) => [
      [DRR + drrDiscMonthPath(y, m), "disc"],
      [DRR + drrVodMonthPath(y, m), "vod"],
    ]),
  ];
  for (const [url, kind] of drrPages) {
    try {
      addDrrList(parseDrrMonth(await get(url, false, true), kind));
    } catch (e) {
      if (!firstDrrErr) firstDrrErr = e.message;
    }
    await sleep(350);
  }
  const listed = [...bySlug.values()];
  if (!listed.length) throw new Error(firstDrrErr || "no dated movie entries found");

  // Fetch film detail pages with 5-day cache (max 40 fresh fetches per run)
  let n = 0;
  for (const item of listed) {
    const c = cache.drr[item.slug];
    if (c && NOW - Date.parse(c.at) < DETAIL_AGE) continue;
    if (n++ >= 40) break;
    try {
      const d = parseDrrFilm(await get(item.u, false, true), item.u);
      cache.drr[item.slug] = {
        at: new Date(NOW).toISOString(),
        t: d.t || item.title,
        y: d.y || 0,
        vod: d.vod || "",
        disc: d.disc || "",
        fmt: d.fmt || [],
        img: d.img || item.img || "",
        imdb: d.imdb || "",
        imdbRating: d.imdbRating || item.imdbRating || "",
      };
    } catch (e) { errs.push("dvdsreleasedates " + item.slug + ": " + e.message); }
    await sleep(250);
  }

  const details = listed.map((item) => {
    const c = cache.drr[item.slug] || {};
    const stored = c.t || item.title, inTitle = /\(\s*((?:19|20)\d{2})\s*\)\s*$/.exec(stored);
    const t = cleanDrrTitle(stored);
    const vodDate = c.vod || item.vodDate || "";
    const discDate = c.disc || item.discDate || "";
    let y = inTitle ? +inTitle[1] : c.y || 0;
    if (!y) {
      const yr = /\b((?:19|20)\d{2})\b/.exec(item.title) || /-((?:19|20)\d{2})(?:\.html|\/|$)/.exec(item.slug);
      if (yr) y = +yr[1]; // otherwise unknown: a home release date is not the film's year
    }
    const fmt = Array.isArray(c.fmt) && c.fmt.length ? c.fmt : (discDate ? ["Blu-ray"] : []);
    return {
      t,
      y,
      vod: vodDate,
      disc: discDate,
      fmt,
      img: c.img || item.img || "",
      imdb: c.imdb || "",
      imdbRating: c.imdbRating || item.imdbRating || "",
      u: item.u,
    };
  });

  drrVod = details
    .filter((x) => x.vod && x.vod <= until)
    .map((x) => ({
      date: x.vod,
      t: x.t,
      y: x.y,
      type: "PVOD",
      on: "",
      u: x.u,
      ...(x.img ? { img: x.img } : {}),
      ...(x.imdb ? { imdb: x.imdb } : {}),
      ...(x.imdbRating ? { imdbRating: x.imdbRating } : {}),
      source: "dvdsreleasedates",
    }));
  drrDisc = details
    .filter((x) => x.disc && inWindow(x.disc) && x.fmt.length)
    .map((x) => ({
      t: x.t,
      y: x.y,
      date: x.disc,
      fmt: x.fmt,
      ed: [],
      studio: "",
      u: x.u,
      ...(x.img ? { img: x.img } : {}),
      ...(x.imdb ? { imdb: x.imdb } : {}),
      ...(x.imdbRating ? { imdbRating: x.imdbRating } : {}),
      source: "dvdsreleasedates",
    }));
  const keepDrr = new Set(listed.map((x) => x.slug));
  for (const k of Object.keys(cache.drr)) if (!keepDrr.has(k)) delete cache.drr[k];
  if (!drrVod.length && !drrDisc.length) throw new Error("no Digital HD or Blu-ray/4K dates parsed");
} catch (e) { errs.push("dvdsreleasedates: " + e.message); }

if (!vod && !disc && !drrVod && !drrDisc) { console.error("Releases: all calendar sources failed: " + errs.join("; ")); process.exit(1); }

// ---------- Cinematographers (Wikidata P344, director of photography), for the Watchlist DoPs tab ----------
const WD = process.env.RELEASES_WIKIDATA || "https://query.wikidata.org/sparql";
cache.dop = cache.dop || {};
const dkey = (x) => norm(x.t) + "|" + (x.y || "");
let dopErr = 0;
{
  const items = [...(thr || prev?.thr || []), ...(vod || prev?.vod || []), ...(disc || prev?.disc || drrDisc || prev?.drrDisc || []), ...(drrVod || prev?.drrVod || [])];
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
        else if (new Set(m.map((r) => r.y)).size > 1) m = [];
        cache.dop[dkey(x)] = { at: new Date(NOW).toISOString(), d: [...new Set(m.map((r) => r.dop))].slice(0, 4) };
      }
    } catch (e) { dopErr++; errs.push("wikidata: " + e.message); }
    await sleep(1000);
  }
  for (const k of Object.keys(cache.dop)) if (!seenK.has(k)) delete cache.dop[k];
}
const withDop = (L) => L && L.map((x) => { const c = cache.dop[dkey(x)]; return c && c.d.length ? { ...x, dop: c.d } : x; });
const keepDop = (L) => L && L.map((x) => { const c = cache.dop[dkey(x)]; return c && c.d.length && !x.dop ? { ...x, dop: c.d } : x; });
vod = withDop(vod); disc = withDop(disc); thr = withDop(thr); drrVod = withDop(drrVod); drrDisc = withDop(drrDisc);

const mergeRows = (a, b, isDisc = false) => {
  const list = [];
  for (const x of [...(a || []), ...(b || [])]) {
    const nt = norm(x.t);
    const p = list.find((o) => norm(o.t) === nt && o.date === x.date && (!o.y || !x.y || Math.abs(o.y - x.y) <= 1));
    if (!p) {
      list.push({ ...x });
    } else {
      if (!p.y && x.y) p.y = x.y;
      if (isDisc) {
        p.fmt = [...new Set([...(p.fmt || []), ...(x.fmt || [])])];
        p.ed = [...new Set([...(p.ed || []), ...(x.ed || [])])];
        if (!p.studio && x.studio) p.studio = x.studio;
      } else {
        if (!p.type && x.type) p.type = x.type;
        if (!p.on && x.on) p.on = x.on;
        if (!p.th && x.th) p.th = x.th;
        if (!p.pvod && x.pvod) p.pvod = x.pvod;
        else if (p.pvod && x.pvod && x.pvod < p.pvod) p.pvod = x.pvod;
        if (x.type === "PVOD" && (!p.pvod || x.date < p.pvod)) p.pvod = x.date;
      }
      if (!p.u && x.u) p.u = x.u;
      if (!p.img && x.img) p.img = x.img;
      if (!p.imdb && x.imdb) p.imdb = x.imdb;
      if (!p.imdbRating && x.imdbRating) p.imdbRating = x.imdbRating;
      if ((!p.dop || !p.dop.length) && x.dop && x.dop.length) p.dop = x.dop;
      if (!p.source && x.source) p.source = x.source;
    }
  }
  return list.sort((x, y) => x.date.localeCompare(y.date) || x.t.localeCompare(y.t));
};

const mergedVod = mergeRows(vod || prev?.vod, drrVod || prev?.drrVod, false);
const finalVod = keepDop(pickEarliestDigitalRelease(mergedVod));
// Never merge two providers’ physical calendars: the same film/date is often represented differently.
// Blu-ray.com is primary; DVDsReleaseDates is used only when the primary calendar is unavailable.
const physicalRows = disc && disc.length ? disc : drrDisc && drrDisc.length ? drrDisc : prev?.disc || prev?.drrDisc || [];
const finalDisc = keepDop(mergeRows(physicalRows, [], true));
const firstHome = keepDop(pickEarliestHomeRelease(finalVod || [], finalDisc || []));

const out = {
  v: V, updatedAt: new Date(NOW).toISOString(), today,
  src: { wts: { ok: !!vod, n: (vod || prev?.vod || []).length }, bluray: { ok: !!disc, n: (disc || prev?.disc || []).length }, dvdsreleasedates: { ok: !!(drrVod || drrDisc), vod: (drrVod || prev?.drrVod || []).length, disc: (drrDisc || prev?.drrDisc || []).length } },
  thr: thr || keepDop(prev?.thr) || [], vod: finalVod || [], disc: finalDisc || [], firstHome: firstHome || [], drrVod: drrVod || prev?.drrVod || [], drrDisc: drrDisc || prev?.drrDisc || [],
};
fs.writeFileSync(OUT, JSON.stringify(out));
fs.writeFileSync(CACHE, JSON.stringify(cache));
console.log(`Releases: ${out.thr.length} theatrical, ${out.vod.length} streaming${vod ? "" : " (kept)"}, ${out.disc.length} discs${disc ? "" : " (kept)"}, ${out.firstHome.length} first-home, drr=${out.src.dvdsreleasedates.vod}v/${out.src.dvdsreleasedates.disc}d${errs.length ? "; " + errs.length + " errors: " + errs.slice(0, 3).join("; ") : ""}`);
