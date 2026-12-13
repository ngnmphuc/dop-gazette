// Torrent tab (#torrent) film curation, metadata enrichment (TMDB + OMDb), and release schedule helpers.
// Selects notable films: festivals, awards, Watchlist DoPs, box-office winners (no minimum budget floor),
// films praised by critics/filmmakers/audiences, and curated arthouse distributors.

export const RETAIN_DAYS = 365;
export const MIN_YEAR = 2024;
export const GROSS_MIN = 40e6;
export const SLEEPER_GROSS_MIN = 10e6;
export const TENTPOLE_STUDIO = /\b(warner|wb\b|universal|disney|buena vista|20th century|marvel|pixar|lucasfilm|sony|columbia|paramount|lionsgate|lions gate|amazon mgm|mgm)\b/i;
export const ARTHOUSE_LABEL = /\b(a24|neon|mubi|searchlight|focus features|sony pictures classics|ifc films|janus films|sideshow|criterion channel|curzon|mk2|wild bunch|strand releasing|kino lorber|oscilloscope|bleecker street|les films du losange|why not productions|ad vitam|the match factory|killer films|hanway films|memento films|charades|goodfellas)\b/i;
export const ARTHOUSE_CO = /\b(film4|bbc film|arte france cinema)\b/i;
export const MAJOR_STUDIO = /\b(warner bros|universal pictures|walt disney pictures|marvel|pixar|lucasfilm|paramount pictures|columbia pictures|dc studios|illumination|dreamworks animation|20th century studios)\b/i;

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
  if (!s || /^tt\d+$/i.test(s) || /^n\/a$/i.test(s)) return 0;
  const m = s.match(/(\d(?:\.\d)?)\s*(?:\/\s*10)?$/);
  return m ? parseFloat(m[1]) : 0;
}

function parseScore5(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const m = String(v || "").trim().match(/(\d(?:\.\d{1,2})?)\s*(?:\/\s*5)?$/);
  return m ? parseFloat(m[1]) : 0;
}

function parseIntSafe(v) {
  if (typeof v === "number" && Number.isFinite(v)) return Math.round(v);
  const n = Number(String(v || "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? Math.round(n) : 0;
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

/** Box-office winner (no minimum budget floor): >= $40M gross, sleeper hit >= 2.5x budget (>= $10M gross), or wide studio disc release */
export function blockbuster({ info, studio, y, today, extra = null }) {
  const bud = Math.max(money(info && info.bud), money(extra && extra.bud));
  const gro = Math.max(money(info && info.gro), money(extra && extra.gro), money(extra && extra.boxOffice));
  if (gro >= GROSS_MIN) return true;
  if (gro >= SLEEPER_GROSS_MIN && bud > 0 && gro >= bud * 2.5) return true;
  return !!(studio && TENTPOLE_STUDIO.test(studio) && y >= +String(today).slice(0, 4) - 1);
}

/** Strong reception from critics (RT >= 75%, Metacritic >= 70), audiences (IMDb >= 7.2, TMDB >= 7.1, Letterboxd >= 3.6), or press buzz */
export function acclaimed({ info, extra = null, trend = null }) {
  const rt = Math.max(parsePct(info && info.rt), parsePct(extra && extra.rt));
  if (rt >= 75) return true;
  const mc = Math.max(parseIntSafe(info && (info.mc || info.metacritic)), parseIntSafe(extra && (extra.mc || extra.metacritic)));
  if (mc >= 70) return true;
  const imdb = Math.max(parseScore10(info && (info.imdbRating || info.rating)), parseScore10(extra && (extra.imdbRating || extra.rating)));
  const imdbVotes = parseIntSafe(extra && extra.imdbVotes);
  if (imdb >= 7.2 && (imdbVotes === 0 || imdbVotes >= 500)) return true;
  const lb = Math.max(parseScore5(info && (info.lb || info.letterboxd)), parseScore5(extra && (extra.lb || extra.letterboxd)));
  if (lb >= 3.6) return true;
  const tScore = Number((extra && extra.tmdbScore) || 0), tVotes = Number((extra && extra.tmdbVotes) || 0);
  if ((tScore >= 7.1 && tVotes >= 100) || (tScore >= 7.4 && tVotes >= 50)) return true;
  if (trend && (Number(trend.buzz) >= 3 || Number(trend.rank) <= 25)) return true;
  return false;
}

/** Curated arthouse / prestige distributor or indie co-financier (excluding major Hollywood tentpoles) */
export function arthouse({ info, studio, on, extra = null }) {
  const cos = Array.isArray(extra && extra.companies) ? extra.companies.join(" | ") : "";
  const hay = norm([studio, on, info && info.dist, info && info.studio, extra && extra.dist, extra && extra.studio, cos].filter(Boolean).join(" | "));
  if (!hay) return false;
  if (ARTHOUSE_LABEL.test(hay)) return true;
  return ARTHOUSE_CO.test(hay) && !MAJOR_STUDIO.test(hay);
}

export const fmtStatus = (rel, today) => (rel && rel.date ? (rel.date <= today ? "available" : "upcoming") : null);
export function availDate(f, today) {
  return [f.vod, f.disc].filter((r) => r && r.date && r.date <= today).map((r) => r.date).sort()[0] || "";
}
export function filmStatus(f, today) {
  const v = fmtStatus(f.vod, today), d = fmtStatus(f.disc, today);
  return { vod: v, disc: d, state: v === "available" || d === "available" ? "available" : v || d ? "upcoming" : "undated" };
}

/** Collect all candidate films (>= MIN_YEAR) from releases.json and festivals.json BEFORE filtering */
export function collectCandidates({ releases, fest, wl, today }) {
  const fi = festIndex(fest), wi = watchIndex(wl);
  const films = new Map();
  const get = (t, y) => {
    const k = keyOf(t, y);
    if (!films.has(k)) films.set(k, { k, t, y: y || null, dop: [], dir: [], src: "releases", _extra: {} });
    return films.get(k);
  };
  const dopsOf = (names) => (names || []).map((n) => ({ n, s: wi[norm(n)] ? slug(wi[norm(n)]) : "" }));
  const addDops = (f, names) => { for (const d of dopsOf(names)) if (!f.dop.some((x) => norm(x.n) === norm(d.n))) f.dop.push(d); };
  const mergeExtra = (f, x) => {
    if (!x) return;
    for (const key of ["bud", "gro", "boxOffice", "rt", "mc", "metacritic", "imdbRating", "imdbVotes", "rating", "lb", "letterboxd", "tmdbScore", "tmdbVotes", "dist", "studio", "companies"]) {
      if (x[key] != null && f._extra[key] == null) f._extra[key] = x[key];
    }
    if (x.imdb && !f.imdb) f.imdb = x.imdb;
    if (x.ot && !f.ot && norm(x.ot) !== norm(f.t)) f.ot = x.ot;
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

  for (const f of films.values()) {
    const ped = pedigree(f.t, f.y, fi);
    const info = (ped.hits.find((h) => h.info && (h.info.im || h.info.img || h.info.bud || h.info.gro || h.info.rt)) || {}).info || {};
    if (info.im && !f.imdb) f.imdb = info.im;
    if (!f.img && info.img) f.img = info.img;
    f.dir = (ped.hits.find((h) => (h.info.dir || h.dir || []).length) || {}).info?.dir || (ped.hits[0] && ped.hits[0].dir) || [];
    addDops(f, info.dop);
    f._ped = ped;
    f._info = info;
  }
  return { films: [...films.values()], wi };
}

/** Decide whether a candidate film needs TMDB / OMDb enrichment on `today` */
export function enrichDue(cand, entry, today, { hasTmdb = false, hasOmdb = false } = {}) {
  if (!hasTmdb && !hasOmdb) return false;
  if (!entry) return true;
  if (entry.miss) return !entry.at || addDays(entry.at, 7) <= today;
  if (hasTmdb && !entry.tmdbAt) return true;
  if (hasOmdb && !entry.omdbAt && (entry.imdb || cand.imdb)) return true;
  const a = availDate(cand, today);
  const recentOrUpcoming = !a || addDays(a, 60) >= today;
  const missingMetrics = !(entry.gro > 0) || (!(entry.rt > 0) && !(entry.imdbRating > 0));
  if (recentOrUpcoming && missingMetrics) return !entry.at || addDays(entry.at, 14) <= today;
  return false;
}

/** Fetch TMDB (revenue, budget, vote_average, production_companies, credits, original_title, poster, imdb_id) + OMDb (RT, Metacritic, IMDb, BoxOffice) */
export async function enrichFilm(cand, prevEntry, fetchJSON, { tmdbKey = "", tmdbToken = "", omdbKey = "", today }) {
  const out = { ...(prevEntry || {}), at: today };
  let tmdbOk = false, omdbOk = false;

  if (tmdbKey || tmdbToken) {
    const base = "https://api.themoviedb.org/3";
    const tmdbOpts = tmdbToken ? { headers: { authorization: "Bearer " + tmdbToken } } : {};
    const q = (p) => base + p + (tmdbKey && !tmdbToken ? (p.includes("?") ? "&" : "?") + "api_key=" + encodeURIComponent(tmdbKey) : "");
    let id = out.tmdbId || null;
    const imdb = cand.imdb || out.imdb || "";
    if (!id && /^tt\d+$/.test(imdb)) {
      const r = await fetchJSON(q("/find/" + encodeURIComponent(imdb) + "?external_source=imdb_id"), tmdbOpts);
      id = r && r.movie_results && r.movie_results[0] && r.movie_results[0].id;
    }
    if (!id) {
      const pick = (list) => {
        const ft = norm(cand.t);
        return (list || []).find((m) => (norm(m.title) === ft || norm(m.original_title) === ft) && (!cand.y || !m.release_date || Math.abs(Number(m.release_date.slice(0, 4)) - Number(cand.y)) <= 1));
      };
      let r = await fetchJSON(q("/search/movie?query=" + encodeURIComponent(cand.t) + (cand.y ? "&year=" + cand.y : "")), tmdbOpts);
      let hit = pick(r && r.results);
      if (!hit && cand.y) {
        r = await fetchJSON(q("/search/movie?query=" + encodeURIComponent(cand.t)), tmdbOpts);
        hit = pick(r && r.results);
      }
      id = hit && hit.id;
    }
    if (id) {
      const det = await fetchJSON(q("/movie/" + id + "?append_to_response=credits"), tmdbOpts);
      if (det && det.id) {
        tmdbOk = true;
        out.tmdbId = det.id;
        out.tmdbAt = today;
        delete out.miss;
        if (det.imdb_id) out.imdb = det.imdb_id;
        if (det.original_title && norm(det.original_title) !== norm(cand.t) && norm(det.original_title) !== norm(det.title || "")) out.ot = det.original_title;
        if (det.budget > 0) out.bud = det.budget;
        if (det.revenue > 0) out.gro = det.revenue;
        if (det.vote_average > 0) out.tmdbScore = Number(det.vote_average.toFixed(1));
        if (det.vote_count > 0) out.tmdbVotes = det.vote_count;
        if (det.poster_path) out.img = "https://image.tmdb.org/t/p/w342" + det.poster_path;
        const cos = (det.production_companies || []).map((c) => c && c.name).filter(Boolean).slice(0, 8);
        if (cos.length) out.companies = cos;
        const crew = (det.credits && det.credits.crew) || [];
        const dirs = [...new Set(crew.filter((c) => c.job === "Director" && c.name).map((c) => c.name))].slice(0, 3);
        const dops = [...new Set(crew.filter((c) => c.job === "Director of Photography" && c.name).map((c) => c.name))].slice(0, 2);
        if (dirs.length) out.dir = dirs;
        if (dops.length) out.dop = dops;
      }
    } else {
      out.miss = 1;
    }
  }

  if (omdbKey) {
    const imdb = cand.imdb || out.imdb || "";
    const url = /^tt\d+$/.test(imdb)
      ? "https://www.omdbapi.com/?i=" + encodeURIComponent(imdb) + "&apikey=" + encodeURIComponent(omdbKey)
      : "https://www.omdbapi.com/?t=" + encodeURIComponent(cand.t) + (cand.y ? "&y=" + encodeURIComponent(cand.y) : "") + "&type=movie&apikey=" + encodeURIComponent(omdbKey);
    const r = await fetchJSON(url);
    if (r && r.Response === "True") {
      omdbOk = true;
      out.omdbAt = today;
      delete out.miss;
      if (r.imdbID && !out.imdb) out.imdb = r.imdbID;
      const rtItem = (r.Ratings || []).find((x) => x && x.Source === "Rotten Tomatoes");
      const rt = parsePct(rtItem && rtItem.Value);
      if (rt > 0) out.rt = rt;
      const mc = parseIntSafe(r.Metascore);
      if (mc > 0) out.mc = mc;
      const ir = parseScore10(r.imdbRating);
      if (ir > 0) out.imdbRating = ir;
      const iv = parseIntSafe(r.imdbVotes);
      if (iv > 0) out.imdbVotes = iv;
      const bo = money(r.BoxOffice);
      if (bo > 0) out.boxOffice = bo;
      if (r.Director && r.Director !== "N/A" && !(out.dir && out.dir.length)) {
        out.dir = r.Director.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 3);
      }
    } else if (r && r.Response === "False") {
      out.omdbAt = today;
    }
  }

  return { entry: out, tmdbOk, omdbOk };
}

export function buildFilms({ releases, fest, wl, trending = null, cache = null, prev = null, today }) {
  const { films, wi } = collectCandidates({ releases, fest, wl, today });
  const year = +today.slice(0, 4);
  const prevBy = new Map(((prev && prev.films) || []).map((f) => [f.k, f]));
  const trendMap = new Map();
  ((trending && trending.films) || []).forEach((item, idx) => {
    const t = item.t || item.title;
    if (!t) return;
    trendMap.set(keyOf(t, item.y || item.year), { rank: idx + 1, buzz: item.buzz || item.count || 0 });
    trendMap.set(norm(t), { rank: idx + 1, buzz: item.buzz || item.count || 0 });
  });
  const addDops = (f, names) => {
    for (const n of names || []) {
      const s = wi[norm(n)] ? slug(wi[norm(n)]) : "";
      if (!f.dop.some((x) => norm(x.n) === norm(n))) f.dop.push({ n, s });
    }
  };
  const mergeExtra = (f, x) => {
    if (!x) return;
    for (const key of ["bud", "gro", "boxOffice", "rt", "mc", "metacritic", "imdbRating", "imdbVotes", "rating", "lb", "letterboxd", "tmdbScore", "tmdbVotes", "dist", "studio", "companies"]) {
      if (x[key] != null && (f._extra[key] == null || (typeof x[key] === "number" && x[key] > Number(f._extra[key] || 0)))) f._extra[key] = x[key];
    }
    if (x.imdb && !f.imdb) f.imdb = x.imdb;
    if (x.img && !f.img) f.img = x.img;
    if (x.ot && !f.ot && norm(x.ot) !== norm(f.t)) f.ot = x.ot;
    if ((!f.dir || !f.dir.length) && Array.isArray(x.dir) && x.dir.length) f.dir = x.dir.slice();
    if (Array.isArray(x.dop) && x.dop.length) addDops(f, x.dop);
  };

  const out = [];
  for (const f of films) {
    const p = prevBy.get(f.k);
    const c = cache && cache[f.k];
    if (c && !c.miss) mergeExtra(f, c);
    if (p && p.sig) mergeExtra(f, p.sig);
    if (p && p.imdb && !f.imdb) f.imdb = p.imdb;
    if (p && p.ot && !f.ot && norm(p.ot) !== norm(f.t)) f.ot = p.ot;

    const ped = f._ped, info = f._info;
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
    delete f._extra; delete f._ped; delete f._info;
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
      ...(p && p.ot && !f.ot ? { ot: p.ot } : {}),
      ...(p && p.sig && !f.sig ? { sig: p.sig } : {}),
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
