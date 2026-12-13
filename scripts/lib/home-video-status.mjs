// Torrent tab (#torrent) film curation & release schedule helpers.
// Selects notable films: festivals, awards, Watchlist DoPs, box-office winners (no minimum budget floor),
// films praised by critics/filmmakers/audiences, and curated arthouse distributors.

export const RETAIN_DAYS = 365;
export const MIN_YEAR = 2024;
export const GROSS_MIN = 40e6;
export const SLEEPER_GROSS_MIN = 10e6;
export const TENTPOLE_STUDIO = /\b(warner|wb\b|universal|disney|buena vista|20th century|marvel|pixar|lucasfilm|sony|columbia|paramount|lionsgate|lions gate|amazon mgm|mgm)\b/i;
export const ARTHOUSE_DIST = /\b(a24|neon|mubi|searchlight|focus features|sony pictures classics|ifc films|janus films|sideshow|criterion channel|curzon|mk2|wild bunch|strand releasing|kino lorber|oscilloscope|bleecker street)\b/i;

export const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
export const slug = (s) => norm(s).replace(/\s+/g, "-");
export const keyOf = (t, y) => norm(t) + "|" + (y || "");
const day = (s) => Date.parse(String(s).slice(0, 10) + "T00:00:00Z");
const addDays = (iso, n) => new Date(day(iso) + n * 864e5).toISOString().slice(0, 10);

export function money(s) {
  if (typeof s === "number" && Number.isFinite(s)) return s;
  const t = String(s || "").replace(/,/g, "");
  const m = t.match(/(\d+(?:\.\d+)?)\s*(?:[–-]\s*\d+(?:\.\d+)?\s*)?(million|billion|m\b|bn\b)?/i);
  if (!m) return 0;
  const n = parseFloat(m[1]), u = (m[2] || "").toLowerCase();
  return u.startsWith("b") ? n * 1e9 : u.startsWith("m") ? n * 1e6 : n;
}

function parsePct(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v <= 1 ? v * 100 : v;
  const m = String(v || "").match(/(\d{2,3})\s*%/);
  return m ? Number(m[1]) : 0;
}

function parseScore10(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const s = String(v || "").trim();
  if (!s || /^tt\d+$/i.test(s)) return 0;
  const m = s.match(/(\d(?:\.\d)?)\s*(?:\/\s*10)?$/);
  return m ? parseFloat(m[1]) : 0;
}

function parseScore5(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const m = String(v || "").trim().match(/(\d(?:\.\d{1,2})?)\s*(?:\/\s*5)?$/);
  return m ? parseFloat(m[1]) : 0;
}

export function watchIndex(wl) {
  const m = {};
  for (const w of (wl && wl.names) || []) for (const h of [w.name, ...(w.hints || [])]) { const k = norm(String(h).replace(/^[a-z]{2}(-[A-Za-z]{2})?:/, "")); if (k && !m[k]) m[k] = w.name; }
  return m;
}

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

/** Box-office winner (no minimum budget floor): >= $40M gross, sleeper hit >= 2.5x budget (>= $10M gross), or wide studio tentpole */
export function blockbuster({ info, studio, y, today, extra = null }) {
  const bud = Math.max(money(info && info.bud), money(extra && extra.bud));
  const gro = Math.max(money(info && info.gro), money(extra && extra.gro));
  if (gro >= GROSS_MIN) return true;
  if (gro >= SLEEPER_GROSS_MIN && bud > 0 && gro >= bud * 2.5) return true;
  return !!(studio && TENTPOLE_STUDIO.test(studio) && y >= +String(today).slice(0, 4) - 1);
}

/** Strong reception from critics (RT >= 75%, Metacritic >= 70), audiences (IMDb/TMDB >= 7.2, Letterboxd >= 3.6), or filmmaker/press buzz */
export function acclaimed({ info, extra = null, trend = null }) {
  const rt = Math.max(parsePct(info && info.rt), parsePct(extra && extra.rt));
  if (rt >= 75) return true;
  const mc = Math.max(Number((info && (info.mc || info.metacritic)) || 0), Number((extra && (extra.mc || extra.metacritic)) || 0));
  if (mc >= 70) return true;
  const imdb = Math.max(parseScore10(info && (info.imdbRating || info.rating)), parseScore10(extra && (extra.imdbRating || extra.rating)));
  if (imdb >= 7.2) return true;
  const lb = Math.max(parseScore5(info && (info.lb || info.letterboxd)), parseScore5(extra && (extra.lb || extra.letterboxd)));
  if (lb >= 3.6) return true;
  if (extra && Number(extra.tmdbScore) >= 7.1 && Number(extra.tmdbVotes) >= 100) return true;
  if (trend && (Number(trend.buzz) >= 3 || Number(trend.rank) <= 25)) return true;
  return false;
}

/** Curated arthouse / prestige distributor or label for new releases (MIN_YEAR+) */
export function arthouse({ info, studio, on, extra = null }) {
  const hay = [studio, on, info && info.dist, info && info.studio, extra && extra.dist, extra && extra.studio].filter(Boolean).join(" | ");
  return !!(hay && ARTHOUSE_DIST.test(hay));
}

export const fmtStatus = (rel, today) => (rel && rel.date ? (rel.date <= today ? "available" : "upcoming") : null);
export function availDate(f, today) {
  return [f.vod, f.disc].filter((r) => r && r.date && r.date <= today).map((r) => r.date).sort()[0] || "";
}
export function filmStatus(f, today) {
  const v = fmtStatus(f.vod, today), d = fmtStatus(f.disc, today);
  return { vod: v, disc: d, state: v === "available" || d === "available" ? "available" : v || d ? "upcoming" : "undated" };
}

export function buildFilms({ releases, fest, wl, trending = null, prev = null, today }) {
  const fi = festIndex(fest), wi = watchIndex(wl), year = +today.slice(0, 4);
  const prevBy = new Map(((prev && prev.films) || []).map((f) => [f.k, f]));
  const trendMap = new Map();
  ((trending && trending.films) || []).forEach((item, idx) => {
    const t = item.t || item.title;
    if (!t) return;
    trendMap.set(keyOf(t, item.y || item.year), { rank: idx + 1, buzz: item.buzz || item.count || 0 });
    trendMap.set(norm(t), { rank: idx + 1, buzz: item.buzz || item.count || 0 });
  });

  const films = new Map();
  const get = (t, y) => {
    const k = keyOf(t, y);
    if (!films.has(k)) films.set(k, { k, t, y: y || null, dop: [], src: "releases", _extra: {} });
    return films.get(k);
  };
  const dopsOf = (names) => (names || []).map((n) => ({ n, s: wi[norm(n)] ? slug(wi[norm(n)]) : "" }));
  const addDops = (f, names) => { for (const d of dopsOf(names)) if (!f.dop.some((x) => norm(x.n) === norm(d.n))) f.dop.push(d); };
  const mergeExtra = (f, x) => {
    if (!x) return;
    for (const key of ["bud", "gro", "rt", "mc", "metacritic", "imdbRating", "rating", "lb", "letterboxd", "tmdbScore", "tmdbVotes", "dist", "studio"]) {
      if (x[key] != null && f._extra[key] == null) f._extra[key] = x[key];
    }
    if (x.imdb && !f.imdb) f.imdb = x.imdb;
  };

  for (const x of (releases && releases.vod) || []) {
    if (!x.t || !(x.y >= MIN_YEAR)) continue;
    const f = get(x.t, x.y);
    if (!f.vod || x.date < f.vod.date) f.vod = { date: x.date, type: x.type || "", on: x.on || "", u: x.u || "" };
    if (x.th) f.th = x.th;
    if (x.img && !f.img) f.img = x.img;
    addDops(f, x.dop);
    mergeExtra(f, x);
  }
  for (const x of (releases && releases.disc) || []) {
    if (!x.t || !(x.y >= MIN_YEAR)) continue;
    const f = get(x.t, x.y);
    if (!f.disc || x.date < f.disc.date) f.disc = { date: x.date, fmt: x.fmt || [], ed: x.ed || [], studio: x.studio || "", u: x.u || "" };
    addDops(f, x.dop);
    mergeExtra(f, x);
  }
  for (const x of (releases && releases.thr) || []) {
    const f = films.get(keyOf(x.t, x.y));
    if (f) { if (!f.th) f.th = x.date; if (x.img && !f.img) f.img = x.img; addDops(f, x.dop); mergeExtra(f, x); }
  }
  for (const L of Object.values(fi)) for (const x of L) {
    const info = x.info, y = yearOfInfo(info, x.year);
    if (!(y >= MIN_YEAR) || !(info.svod || info.pvod)) continue;
    if (films.has(keyOf(x.t, y)) || films.has(keyOf(x.t, y - 1)) || films.has(keyOf(x.t, y + 1))) continue;
    const svod = info.svod && (!info.pvod || info.svod <= info.pvod), vd = svod ? info.svod : info.pvod;
    if (!vd || addDays(vd, RETAIN_DAYS) < today) continue;
    const f = get(x.t, y); f.src = "festivals";
    f.vod = { date: svod ? info.svod : info.pvod, type: svod ? "SVOD" : "PVOD", on: svod ? info.on || "" : "", u: info.wts ? "https://whentostream.com/" + String(info.wts).replace(/^\/+/, "") : "" };
    if (info.th) f.th = info.th;
  }

  const out = [];
  for (const f of films.values()) {
    const p = prevBy.get(f.k);
    if (p && p.sig) mergeExtra(f, p.sig);
    if (p && p.imdb && !f.imdb) f.imdb = p.imdb;

    const ped = pedigree(f.t, f.y, fi);
    const info = (ped.hits.find((h) => h.info && (h.info.im || h.info.img || h.info.bud || h.info.gro || h.info.rt)) || {}).info || {};
    if (info.im && !f.imdb) f.imdb = info.im;
    if (!f.img && info.img) f.img = info.img;
    f.dir = (ped.hits.find((h) => (h.info.dir || h.dir || []).length) || {}).info?.dir || (ped.hits[0] && ped.hits[0].dir) || [];
    addDops(f, info.dop);

    const trend = trendMap.get(f.k) || trendMap.get(norm(f.t)) || null;
    const cats = new Set(ped.cats);
    if (blockbuster({ info, studio: f.disc && f.disc.studio, y: f.y || year, today, extra: f._extra })) cats.add("blockbuster");
    if (acclaimed({ info, extra: f._extra, trend })) cats.add("acclaimed");
    if (arthouse({ info, studio: f.disc && f.disc.studio, on: f.vod && f.vod.on, extra: f._extra })) cats.add("arthouse");
    if (f.dop.some((d) => d.s)) cats.add("watchlist_dop");
    if (!cats.size) continue;

    f.cats = [...cats];
    f.badges = ped.badges.slice(0, 6);
    f.fest = ped.fest;
    if (Object.keys(f._extra).length) f.sig = f._extra;
    delete f._extra;
    out.push(f);
  }
  return retain(out, prev, today);
}

export function retain(list, prev, today) {
  const prevBy = new Map(((prev && prev.films) || []).map((f) => [f.k, f]));
  const out = list.map((f) => {
    const p = prevBy.get(f.k);
    return {
      ...f,
      addedAt: (p && p.addedAt) || today,
      ...(p && p.imdb && !f.imdb ? { imdb: p.imdb } : {}),
      ...(p && p.sig && !f.sig ? { sig: p.sig } : {}),
      ...(p && p.prov && !f.prov ? { prov: p.prov, provAt: p.provAt } : {}),
    };
  });
  const have = new Set(out.map((f) => f.k));
  for (const p of prevBy.values()) {
    if (have.has(p.k)) continue;
    const last = [p.vod && p.vod.date, p.disc && p.disc.date, p.addedAt].filter(Boolean).sort().pop();
    if (last && addDays(last, RETAIN_DAYS) >= today) out.push({ ...p, kept: 1 });
  }
  return out;
}

export function sortFilms(list, today) {
  const nextDate = (f) => [f.vod, f.disc].filter((r) => r && r.date && r.date > today).map((r) => r.date).sort()[0] || "";
  return list.slice().sort((a, b) => {
    const A = availDate(a, today), B = availDate(b, today);
    if (A || B) return A && B ? (A < B ? 1 : A > B ? -1 : 0) : (A ? -1 : 1);
    const a2 = nextDate(a), b2 = nextDate(b);
    if (a2 || b2) return a2 && b2 ? (a2 < b2 ? -1 : a2 > b2 ? 1 : 0) : a2 ? -1 : 1;
    return a.t.localeCompare(b.t);
  });
}

export function metaOf(list, today) {
  const c = { total: list.length, available: 0, vodReady: 0, discReady: 0, upcoming: 0, byCat: {}, fromReleases: 0, fromFestivals: 0, kept: 0, latestDrop: "" };
  for (const f of list) {
    const s = filmStatus(f, today);
    if (s.state === "available") c.available++; else if (s.state === "upcoming") c.upcoming++;
    if (s.vod === "available") c.vodReady++;
    if (s.disc === "available") c.discReady++;
    for (const k of f.cats || []) c.byCat[k] = (c.byCat[k] || 0) + 1;
    if (f.kept) c.kept++; else if (f.src === "festivals") c.fromFestivals++; else c.fromReleases++;
    const a = availDate(f, today); if (a > c.latestDrop) c.latestDrop = a;
  }
  return c;
}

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
  const det = await fetchJSON(q("/movie/" + id));
  const r = await fetchJSON(q("/movie/" + id + "/watch/providers"));
  const us = r && r.results && r.results.US;
  const names = (L) => (L || []).map((p) => p.provider_name).filter(Boolean).slice(0, 6);
  return {
    flat: us ? names(us.flatrate) : [],
    rent: us ? names(us.rent) : [],
    buy: us ? names(us.buy) : [],
    link: (us && us.link) || "",
    imdb: (det && det.imdb_id) || film.imdb || "",
    sig: det ? { bud: det.budget || 0, gro: det.revenue || 0, tmdbScore: det.vote_average || 0, tmdbVotes: det.vote_count || 0 } : null,
  };
}
