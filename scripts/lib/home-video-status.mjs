// Home Video (#home-video, 12 Dec 2026): official VOD (digital) and Blu-ray / 4K release dates of notable films.
// Pure helpers for scripts/fetch-home-video.mjs: the qualification gate (festival or award pedigree, a Watchlist
// cinematographer, a blockbuster, a manual pin), a film's VOD / Blu-ray status on a day, 12-month sticky retention and
// the optional TMDB watch providers. No scraping: the dates come from data/releases.json (When To Stream, Blu-ray.com)
// and data/festivals.json (filmInfo pvod/svod dates of the line-up films); nothing about unofficial copies.

export const RETAIN_DAYS = 365;
export const MIN_YEAR = 2024;
export const BUDGET_MIN = 40e6, GROSS_MIN = 50e6;
export const MAJOR_STUDIO = /\b(warner|wb\b|universal|focus features|disney|buena vista|20th century|searchlight|marvel|pixar|lucasfilm|sony|columbia|tristar|paramount|lionsgate|lions gate|amazon mgm|mgm|apple|netflix|neon|a24)\b/i;
// The studios whose discs are wide theatrical releases (not boutique labels): a new film from one of them is a tentpole
export const TENTPOLE_STUDIO = /\b(warner|wb\b|universal|disney|buena vista|20th century|marvel|pixar|lucasfilm|sony|columbia|paramount|lionsgate|lions gate|amazon mgm|mgm)\b/i;

export const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
export const slug = (s) => norm(s).replace(/\s+/g, "-");
export const keyOf = (t, y) => norm(t) + "|" + (y || "");
const day = (s) => Date.parse(String(s).slice(0, 10) + "T00:00:00Z");
const addDays = (iso, n) => new Date(day(iso) + n * 864e5).toISOString().slice(0, 10);

/** "$40–50 million", "$1.2 billion", "$307,714", "US$85 million" → a number of dollars (the lower bound), or 0 */
export function money(s) {
  const t = String(s || "").replace(/,/g, "");
  const m = t.match(/(\d+(?:\.\d+)?)\s*(?:[–-]\s*\d+(?:\.\d+)?\s*)?(million|billion|m\b|bn\b)?/i);
  if (!m) return 0;
  const n = parseFloat(m[1]), u = (m[2] || "").toLowerCase();
  return u.startsWith("b") ? n * 1e9 : u.startsWith("m") ? n * 1e6 : n;
}

/** Watchlist names (and hints) → {norm name: display name} */
export function watchIndex(wl) {
  const m = {};
  for (const w of (wl && wl.names) || []) for (const h of [w.name, ...(w.hints || [])]) { const k = norm(String(h).replace(/^[a-z]{2}(-[A-Za-z]{2})?:/, "")); if (k && !m[k]) m[k] = w.name; }
  return m;
}

/** Festival and award films (editions from MIN_YEAR - 1): norm title → [{id, name, short, year, tier, won, nom, info}] */
export function festIndex(fest) {
  const m = {};
  for (const e of (fest && fest.festivals) || []) {
    if (!(+e.year >= MIN_YEAR - 1)) continue;
    for (const f of e.films || []) {
      const k = norm(f.t); if (!k) continue;
      const info = (fest.filmInfo || {})[f.wp] || {};
      (m[k] = m[k] || []).push({ id: e.id, name: e.name, short: e.short || e.name, year: +e.year, tier: e.tier || "", won: (f.won || []).length > 0, nom: (f.nom || []).length > 0, info, wp: f.wp || "", t: f.t, dir: f.dir || [] });
    }
  }
  return m;
}
const yearOfInfo = (info, fallback) => { const r = String(info.rel || "").slice(0, 4); return /^\d{4}$/.test(r) ? +r : fallback; };

/** Pedigree of one film: festival / award badges and categories (year within one of the edition's) */
export function pedigree(t, y, fi) {
  const L = (fi[norm(t)] || []).filter((x) => !y || Math.abs(x.year - y) <= 1 || Math.abs(yearOfInfo(x.info, x.year) - y) <= 1);
  const cats = new Set(), badges = [], fest = [];
  for (const x of L) {
    cats.add(x.tier === "awards" ? "awards" : "festival");
    const b = x.short + " " + x.year + (x.won ? " · Winner" : x.nom && x.tier === "awards" ? " · Nominee" : "");
    if (!badges.includes(b)) badges.push(b);
    if (!fest.some((f) => f.id === x.id)) fest.push({ id: x.id, n: x.short });
  }
  return { cats: [...cats], badges, fest, hits: L };
}

/** Blockbuster: budget ≥ $40M or gross ≥ $50M (Wikipedia / Wikidata via filmInfo), or a new film on disc from a major studio */
export function blockbuster({ info, studio, y, today }) {
  if (info && (money(info.bud) >= BUDGET_MIN || money(info.gro) >= GROSS_MIN)) return true;
  return !!(studio && TENTPOLE_STUDIO.test(studio) && y >= +String(today).slice(0, 4) - 1);
}

/** Status of one format on a day: "available" (date reached), "upcoming", or null (no date) */
export const fmtStatus = (rel, today) => (rel && rel.date ? (rel.date <= today ? "available" : "upcoming") : null);
/** The date a film first became available at home (the earliest reached VOD or disc date), or "" */
export function availDate(f, today) {
  return [f.vod, f.disc].filter((r) => r && r.date && r.date <= today).map((r) => r.date).sort()[0] || "";
}
export function filmStatus(f, today) {
  const v = fmtStatus(f.vod, today), d = fmtStatus(f.disc, today);
  return { vod: v, disc: d, state: v === "available" || d === "available" ? "available" : v || d ? "upcoming" : "undated" };
}

/** Build the list of qualified films from the inputs (no network) */
export function buildFilms({ releases, fest, wl, pins = [], prev = null, today }) {
  const fi = festIndex(fest), wi = watchIndex(wl), year = +today.slice(0, 4);
  const films = new Map();
  const get = (t, y) => { const k = keyOf(t, y); if (!films.has(k)) films.set(k, { k, t, y: y || null, dop: [], src: "releases" }); return films.get(k); };
  const dopsOf = (names) => (names || []).map((n) => ({ n, s: wi[norm(n)] ? slug(wi[norm(n)]) : "" }));
  const addDops = (f, names) => { for (const d of dopsOf(names)) if (!f.dop.some((x) => norm(x.n) === norm(d.n))) f.dop.push(d); };
  // 1. #releases: streaming / digital and Blu-ray / 4K dates (films from MIN_YEAR; catalogue discs and restorations out)
  for (const x of (releases && releases.vod) || []) {
    if (!x.t || !(x.y >= MIN_YEAR)) continue;
    const f = get(x.t, x.y);
    if (!f.vod || x.date < f.vod.date) f.vod = { date: x.date, type: x.type || "", on: x.on || "", u: x.u || "" };
    if (x.th) f.th = x.th;
    if (x.img && !f.img) f.img = x.img;
    addDops(f, x.dop);
  }
  for (const x of (releases && releases.disc) || []) {
    if (!x.t || !(x.y >= MIN_YEAR)) continue;
    const f = get(x.t, x.y);
    if (!f.disc || x.date < f.disc.date) f.disc = { date: x.date, fmt: x.fmt || [], ed: x.ed || [], studio: x.studio || "", u: x.u || "" };
    addDops(f, x.dop);
  }
  for (const x of (releases && releases.thr) || []) { const f = films.get(keyOf(x.t, x.y)); if (f) { if (!f.th) f.th = x.date; if (x.img && !f.img) f.img = x.img; addDops(f, x.dop); } }
  // 2. Festival supplement: line-up films with a streaming date (When To Stream via filmInfo) not in the calendar
  for (const L of Object.values(fi)) for (const x of L) {
    const info = x.info, y = yearOfInfo(info, x.year);
    if (!(y >= MIN_YEAR) || !(info.svod || info.pvod)) continue;
    if (films.has(keyOf(x.t, y)) || films.has(keyOf(x.t, y - 1)) || films.has(keyOf(x.t, y + 1))) continue;
    const svod = info.svod && (!info.pvod || info.svod <= info.pvod), vd = svod ? info.svod : info.pvod;
    if (!vd || addDays(vd, RETAIN_DAYS) < today) continue; // released at home more than a year ago
    const f = get(x.t, y); f.src = "festivals";
    f.vod = { date: svod ? info.svod : info.pvod, type: svod ? "SVOD" : "PVOD", on: svod ? info.on || "" : "", u: info.wts ? "https://whentostream.com/" + String(info.wts).replace(/^\/+/, "") : "" };
    if (info.th) f.th = info.th;
  }
  // 3. Enrich and qualify
  const pinKeys = new Set(pins.map((p) => (p.imdb ? "imdb:" + p.imdb : keyOf(p.title, p.year))));
  const out = [];
  for (const f of films.values()) {
    const ped = pedigree(f.t, f.y, fi);
    const info = (ped.hits.find((h) => h.info && (h.info.im || h.info.img)) || {}).info || {};
    if (info.im) f.imdb = info.im;
    if (!f.img && info.img) f.img = info.img;
    f.dir = (ped.hits.find((h) => (h.info.dir || h.dir || []).length) || {}).info?.dir || (ped.hits[0] && ped.hits[0].dir) || [];
    addDops(f, info.dop);
    const cats = new Set(ped.cats);
    if (blockbuster({ info, studio: f.disc && f.disc.studio, y: f.y || year, today })) cats.add("blockbuster");
    if (f.dop.some((d) => d.s)) cats.add("watchlist_dop");
    if (pinKeys.has(f.k) || (f.imdb && pinKeys.has("imdb:" + f.imdb))) { cats.add("pinned"); }
    if (!cats.size) continue;
    f.cats = [...cats];
    f.badges = ped.badges.slice(0, 6);
    f.fest = ped.fest;
    out.push(f);
  }
  // 4. Pins not found in the inputs: listed without dates (the owner's own list)
  for (const p of pins) {
    const k = keyOf(p.title, p.year);
    if (!p.title || out.some((f) => f.k === k || (p.imdb && f.imdb === p.imdb))) continue;
    out.push({ k, t: p.title, y: p.year || null, imdb: p.imdb || "", dop: [], dir: [], cats: ["pinned"], badges: [], fest: [], src: "manual" });
  }
  return retain(out, prev, today);
}

/** 12-month sticky retention: a film once listed stays (with its last known dates) until 365 days after its last
 *  release date or, with no date, after it was added; addedAt is kept from the first run that listed it */
export function retain(list, prev, today) {
  const prevBy = new Map(((prev && prev.films) || []).map((f) => [f.k, f]));
  const out = list.map((f) => { const p = prevBy.get(f.k); return { ...f, addedAt: (p && p.addedAt) || today, ...(p && p.prov && !f.prov ? { prov: p.prov, provAt: p.provAt } : {}) }; });
  const have = new Set(out.map((f) => f.k));
  for (const p of prevBy.values()) {
    if (have.has(p.k)) continue;
    const last = [p.vod && p.vod.date, p.disc && p.disc.date, p.addedAt].filter(Boolean).sort().pop();
    if (p.cats && p.cats.includes("pinned")) { out.push({ ...p, kept: 1 }); continue; }
    if (last && addDays(last, RETAIN_DAYS) >= today) out.push({ ...p, kept: 1 });
  }
  return out;
}

/** Sort: available films by the date they arrived (newest first), then upcoming by nearest date, then undated */
export function sortFilms(list, today) {
  const nextDate = (f) => [f.vod, f.disc].filter((r) => r && r.date && r.date > today).map((r) => r.date).sort()[0] || "";
  return list.slice().sort((a, b) => {
    const A = availDate(a, today), B = availDate(b, today);
    if (A || B) return A && B ? (A < B ? 1 : A > B ? -1 : 0) : A ? -1 : 1;
    const a2 = nextDate(a), b2 = nextDate(b);
    if (a2 || b2) return a2 && b2 ? (a2 < b2 ? -1 : a2 > b2 ? 1 : 0) : a2 ? -1 : 1;
    return a.t.localeCompare(b.t);
  });
}

export function metaOf(list, today) {
  const c = { total: list.length, available: 0, vodReady: 0, discReady: 0, upcoming: 0, byCat: {}, fromReleases: 0, fromFestivals: 0, manual: 0, kept: 0, latestDrop: "" };
  for (const f of list) {
    const s = filmStatus(f, today);
    if (s.state === "available") c.available++; else if (s.state === "upcoming") c.upcoming++;
    if (s.vod === "available") c.vodReady++;
    if (s.disc === "available") c.discReady++;
    for (const k of f.cats || []) c.byCat[k] = (c.byCat[k] || 0) + 1;
    if (f.kept) c.kept++; else if (f.src === "festivals") c.fromFestivals++; else if (f.src === "manual") c.manual++; else c.fromReleases++;
    const a = availDate(f, today); if (a > c.latestDrop) c.latestDrop = a;
  }
  return c;
}

/** TMDB watch providers (US), only with a key: imdb id → TMDB id (or a title + year search) → flat-rate / rent / buy
 *  provider names. fetchJSON is injected (tests use a fake). Returns {flat:[], rent:[], buy:[], link} or null */
export async function tmdbProviders(film, fetchJSON, auth) {
  const base = "https://api.themoviedb.org/3";
  const q = (path) => base + path + (auth.key ? (path.includes("?") ? "&" : "?") + "api_key=" + encodeURIComponent(auth.key) : "");
  let id = null;
  if (film.imdb) { const r = await fetchJSON(q("/find/" + encodeURIComponent(film.imdb) + "?external_source=imdb_id")); id = r && r.movie_results && r.movie_results[0] && r.movie_results[0].id; }
  if (!id) {
    const r = await fetchJSON(q("/search/movie?query=" + encodeURIComponent(film.t) + (film.y ? "&year=" + film.y : "")));
    const hit = ((r && r.results) || []).find((m) => norm(m.title) === norm(film.t) && (!film.y || String(m.release_date || "").startsWith(String(film.y))));
    id = hit && hit.id;
  }
  if (!id) return null;
  const r = await fetchJSON(q("/movie/" + id + "/watch/providers"));
  const us = r && r.results && r.results.US;
  if (!us) return { flat: [], rent: [], buy: [], link: "" };
  const names = (L) => (L || []).map((p) => p.provider_name).filter(Boolean).slice(0, 6);
  return { flat: names(us.flatrate), rent: names(us.rent), buy: names(us.buy), link: us.link || "" };
}
