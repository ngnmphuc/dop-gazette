// Torrent & Home Video (#torrent): official VOD (digital) and Blu-ray / 4K release dates of notable films,
// TMDB + OMDb + Wikidata metadata/poster enrichment, and automated clean-torrent (PVOD leak & post-release) + EN/VI subtitle verification.

export const RETAIN_DAYS = 365;
export const PRE_RELEASE_DAYS = 30;
export const VERIFY_REV = 3;
export const MIN_YEAR = 2024;
export const BUDGET_MIN = 40e6, GROSS_MIN = 20e6;
export const MAJOR_STUDIO = /\b(warner|wb\b|universal|focus features|disney|buena vista|20th century|searchlight|marvel|pixar|lucasfilm|sony|columbia|tristar|paramount|lionsgate|lions gate|amazon mgm|mgm|apple|netflix|neon|a24)\b/i;
export const TENTPOLE_STUDIO = /\b(warner|wb\b|universal|disney|buena vista|20th century|marvel|pixar|lucasfilm|sony|columbia|paramount|lionsgate|lions gate|amazon mgm|mgm)\b/i;
export const ARTHOUSE_COMPANY = /\b(a24|neon|mubi|ifc films|janus films|sideshow|bleecker street|magnolia|oscilloscope|strand releasing|kino lorber|cohen media|curzon|altitude|picturehouse|studiocanal|pathe|gaumont|mk2|losange|wild bunch|haut et court|pyramide|arte|film4|bbc film|bfi|hanway|protagonist|match factory|goodfellas|charades|celluloid dreams|coproduction office|el deseo|lucky red|rai cinema|beta cinema|komplizen|zentropa|nordisk|cj enm|showbox|lotte|gaga|bitters end)\b/i;
export const ARTHOUSE_SERVICE = /\b(mubi|criterion channel|shudder|sundancenow|sundance now|ifc films unlimited|metrograph|ovid)\b/i;

const REJECT_RELEASE = /\b(cam|hdcam|ts|telesync|tc|hdts|dvdscr|screener|workprint|wp|sample|trailer|teaser|ost|soundtrack|s\d{1,2}e\d{1,2}|season\s*\d+)\b/i;
const CLEAN_SOURCE = /\b(web-?dl|webrip|bluray|blu-ray|bdrip|brrip|remux|hdtv)\b/i;
const RESOLUTION = /\b(2160p|4k|1080p|720p)\b/i;
const BLURAY_SRC = /\b(bluray|blu-ray|bdrip|brrip|remux)\b/i;

export const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
export const slug = (s) => norm(s).replace(/\s+/g, "-");
export const keyOf = (t, y) => norm(t) + "|" + (y || "");
const day = (s) => Date.parse(String(s).slice(0, 10) + "T00:00:00Z");
const addDays = (iso, n) => new Date(day(iso) + n * 864e5).toISOString().slice(0, 10);

/** "$40–50 million", "$1.2 billion", "$307,714", "US$85 million" → a number of dollars (the lower bound), or 0 */
export function money(s) {
  if (typeof s === "number") return Number.isFinite(s) && s > 0 ? s : 0;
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

/** Box office / blockbuster: gross ≥ $20M (without budget floor), budget ≥ $40M, or wide release from major studio */
export function blockbuster({ info = {}, extra = {}, studio = "", y = 0, today = "" } = {}) {
  const bud = Math.max(money(info.bud), money(extra.bud), money(extra.budget));
  const gro = Math.max(money(info.gro), money(extra.gro), money(extra.revenue), money(extra.boxOffice));
  if (gro >= GROSS_MIN || bud >= BUDGET_MIN) return true;
  return !!(studio && TENTPOLE_STUDIO.test(studio) && y >= +String(today).slice(0, 4) - 1);
}

/** Critical & audience acclaim (with low-vote noise guard) */
export function acclaimed({ info = {}, extra = {} } = {}) {
  const rt = parseInt(String(extra.rt ?? info.rt ?? ""), 10);
  const mc = parseInt(String(extra.mc ?? info.mc ?? ""), 10);
  const imdb = parseFloat(String(extra.imdbRating ?? info.imdbRating ?? ""));
  const votesRaw = extra.imdbVotes ?? info.imdbVotes;
  const votes = votesRaw != null ? parseInt(String(votesRaw).replace(/,/g, ""), 10) : null;
  const tmdbAvg = parseFloat(String(extra.voteAvg ?? info.voteAvg ?? ""));
  const tmdbCnt = extra.voteCount ?? info.voteCount;

  if (!Number.isNaN(rt) && rt >= 80) return true;
  if (!Number.isNaN(mc) && mc >= 72) return true;
  if (!Number.isNaN(imdb) && imdb >= 7.5 && (votes === null || Number.isNaN(votes) || votes >= 1000)) return true;
  if (!Number.isNaN(tmdbAvg) && tmdbAvg >= 7.5 && tmdbCnt != null && tmdbCnt >= 300) return true;
  return false;
}

/** Arthouse distributor / streamer / production company matching (excludes major studio co-productions) */
export function arthouse({ studio = "", on = "", extra = {} } = {}) {
  const companies = Array.isArray(extra.companies) ? extra.companies : [];
  if (studio && TENTPOLE_STUDIO.test(studio)) return false;
  if (companies.some((c) => TENTPOLE_STUDIO.test(c))) return false;
  if (on && ARTHOUSE_SERVICE.test(on)) return true;
  if (studio && ARTHOUSE_COMPANY.test(studio)) return true;
  if (companies.some((c) => ARTHOUSE_COMPANY.test(c))) return true;
  return false;
}

/** Earliest explicit PVOD (digital purchase/rental) date — never returns an SVOD date */
export function pvodDateOf(f) {
  if (!f) return "";
  const dates = [];
  if (f.pvod) dates.push(f.pvod);
  if (f.vod && f.vod.date && f.vod.type === "PVOD") dates.push(f.vod.date);
  return dates.sort()[0] || "";
}

/** Status of one format on a day: "available" (date reached), "upcoming", or null (no date) */
export const fmtStatus = (rel, today) => (rel && rel.date ? (rel.date <= today ? "available" : "upcoming") : null);
/** The date a film first became available at home: prefers PVOD milestone when reached, else VOD/disc */
export function availDate(f, today) {
  const pv = pvodDateOf(f);
  if (pv && pv <= today) return pv;
  return [f.vod && f.vod.date, f.disc && f.disc.date].filter((d) => d && d <= today).sort()[0] || "";
}
export function filmStatus(f, today) {
  const v = fmtStatus(f.vod, today), d = fmtStatus(f.disc, today);
  const pv = pvodDateOf(f);
  const p = pv && pv <= today ? "available" : null;
  return { vod: p || v, disc: d, state: v === "available" || d === "available" || p === "available" ? "available" : v || d ? "upcoming" : "undated" };
}

/** Strict Leak check: ONLY true when a clean torrent exists strictly BEFORE an explicit PVOD date (and before disc/VOD). Never uses SVOD! */
export function isFilmLeak(film, today) {
  if (!film || !film.tor || !film.tor.ok) return false;
  const pv = pvodDateOf(film);
  if (!pv || pv <= today) return false;
  if (film.vod && film.vod.date && film.vod.date <= today) return false;
  if (film.disc && film.disc.date && film.disc.date <= today) return false;
  return true;
}

/** Extract earliest Digital (type 4) and Physical (type 5) release dates from TMDB release_dates payload */
function parseTmdbHomeDates(relResults) {
  let vodDate = "", discDate = "";
  for (const country of (relResults && relResults.results) || []) {
    for (const rel of country.release_dates || []) {
      const d = String(rel.release_date || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      if (rel.type === 4 && (!vodDate || d < vodDate)) vodDate = d;
      if (rel.type === 5 && (!discDate || d < discDate)) discDate = d;
    }
  }
  return { vodDate, discDate };
}

/** TMDB + OMDb enrichment for a single candidate film */
export async function enrichFilm(film, prevEntry, fetchJSON, { tmdbKey = "", tmdbToken = "", omdbKey = "", today = "" } = {}) {
  const entry = { ...(prevEntry || {}), at: today };
  let tmdbOk = false, omdbOk = false;

  if (tmdbKey || tmdbToken) {
    const q = (p) => "https://api.themoviedb.org/3" + p + (tmdbKey ? (p.includes("?") ? "&" : "?") + "api_key=" + encodeURIComponent(tmdbKey) : "");
    let id = entry.tmdbId || null;
    let imdb = film.imdb || entry.imdb || "";

    if (!id && imdb) {
      const found = await fetchJSON(q(`/find/${encodeURIComponent(imdb)}?external_source=imdb_id`));
      id = found && found.movie_results && found.movie_results[0] && found.movie_results[0].id;
    }
    if (!id && film.t) {
      const sr = await fetchJSON(q(`/search/movie?query=${encodeURIComponent(film.t)}${film.y ? "&year=" + film.y : ""}`));
      const hit = ((sr && sr.results) || []).find((m) => norm(m.title) === norm(film.t) && (!film.y || Math.abs(+(String(m.release_date || "").slice(0, 4) || film.y) - film.y) <= 1)) || (sr && sr.results && sr.results[0]);
      id = hit && hit.id;
    }
    if (id) {
      const det = await fetchJSON(q(`/movie/${id}?append_to_response=credits,external_ids,release_dates`));
      if (det && det.id) {
        tmdbOk = true;
        entry.tmdbId = det.id;
        entry.imdb = det.imdb_id || (det.external_ids && det.external_ids.imdb_id) || imdb || "";
        if (det.original_title) entry.ot = det.original_title;
        if (det.budget) entry.bud = det.budget;
        if (det.revenue) entry.gro = det.revenue;
        if (det.vote_average != null) entry.voteAvg = det.vote_average;
        if (det.vote_count != null) entry.voteCount = det.vote_count;
        if (det.poster_path) entry.img = "https://image.tmdb.org/t/p/w342" + det.poster_path;
        if (Array.isArray(det.production_companies)) {
          entry.companies = det.production_companies.map((c) => c.name).filter(Boolean);
        }
        const crew = (det.credits && det.credits.crew) || [];
        const dirs = crew.filter((c) => c.job === "Director").map((c) => c.name).filter(Boolean);
        const dops = crew.filter((c) => c.job === "Director of Photography" || c.job === "Cinematography").map((c) => c.name).filter(Boolean);
        if (dirs.length) entry.dir = dirs;
        if (dops.length) entry.dop = dops;
        const { vodDate, discDate } = parseTmdbHomeDates(det.release_dates);
        if (vodDate) entry.vodDate = vodDate;
        if (discDate) entry.discDate = discDate;
      }
    }
  }

  if (omdbKey) {
    const imdbId = entry.imdb || film.imdb || "";
    const url = imdbId
      ? `https://www.omdbapi.com/?i=${encodeURIComponent(imdbId)}&apikey=${encodeURIComponent(omdbKey)}`
      : `https://www.omdbapi.com/?t=${encodeURIComponent(film.t)}${film.y ? "&y=" + film.y : ""}&apikey=${encodeURIComponent(omdbKey)}`;
    const om = await fetchJSON(url);
    if (om && om.Response === "True") {
      omdbOk = true;
      if (om.imdbID && !entry.imdb) entry.imdb = om.imdbID;
      const rtObj = (om.Ratings || []).find((r) => r.Source === "Rotten Tomatoes");
      if (rtObj && rtObj.Value) {
        const rv = parseInt(rtObj.Value, 10);
        if (!Number.isNaN(rv)) entry.rt = rv;
      }
      if (om.Metascore && om.Metascore !== "N/A") {
        const mv = parseInt(om.Metascore, 10);
        if (!Number.isNaN(mv)) entry.mc = mv;
      }
      if (om.imdbRating && om.imdbRating !== "N/A") entry.imdbRating = parseFloat(om.imdbRating);
      if (om.imdbVotes && om.imdbVotes !== "N/A") entry.imdbVotes = parseInt(String(om.imdbVotes).replace(/,/g, ""), 10);
      if (om.BoxOffice && om.BoxOffice !== "N/A") entry.boxOffice = om.BoxOffice;
    }
  }

  return { entry, tmdbOk, omdbOk };
}

/** Batch-fetch missing posters from Wikidata (P3383 / P18) and English Wikipedia infoboxes (pageimages) by IMDb ID */
export async function fillWikidataPosters(films, fetchJSON) {
  const need = films.filter((f) => !f.img && f.imdb && /^tt\d+$/.test(f.imdb));
  if (!need.length) return 0;

  let found = 0;
  const byImdb = new Map();
  for (const f of need) {
    if (!byImdb.has(f.imdb)) byImdb.set(f.imdb, []);
    byImdb.get(f.imdb).push(f);
  }
  const ids = [...byImdb.keys()];
  const toCommonsUrl = (raw) => {
    const u = String(raw || "").replace(/^http:\/\//i, "https://");
    if (!u) return "";
    return u.includes("?") ? u : u + "?width=342";
  };

  for (let i = 0; i < ids.length; i += 40) {
    const batch = ids.slice(i, i + 40);
    const values = batch.map((id) => `"${id}"`).join(" ");
    const query = `SELECT ?imdb ?poster ?img ?enTitle WHERE { VALUES ?imdb { ${values} } ?item wdt:P345 ?imdb . OPTIONAL { ?item wdt:P3383 ?poster . } OPTIONAL { ?item wdt:P18 ?img . } OPTIONAL { ?art schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?enTitle . } }`;
    const wd = await fetchJSON("https://query.wikidata.org/sparql?" + new URLSearchParams({ query, format: "json" }), {
      headers: { accept: "application/sparql-results+json" },
    });

    const wpTitleToImdb = new Map();
    for (const row of (wd && wd.results && wd.results.bindings) || []) {
      const imdb = row.imdb && row.imdb.value;
      if (!imdb || !byImdb.has(imdb)) continue;
      const pic = (row.poster && row.poster.value) || (row.img && row.img.value) || "";
      if (pic) {
        const url = toCommonsUrl(pic);
        for (const f of byImdb.get(imdb)) {
          if (!f.img) { f.img = url; found++; }
        }
      } else if (row.enTitle && row.enTitle.value) {
        wpTitleToImdb.set(row.enTitle.value, imdb);
      }
    }

    const wpTitles = [...wpTitleToImdb.keys()].filter((t) => byImdb.get(wpTitleToImdb.get(t)).some((f) => !f.img));
    if (wpTitles.length) {
      const wp = await fetchJSON(
        "https://en.wikipedia.org/w/api.php?" +
          new URLSearchParams({
            action: "query",
            prop: "pageimages",
            piprop: "thumbnail",
            pithumbsize: "342",
            redirects: "1",
            format: "json",
            titles: wpTitles.join("|"),
          })
      );
      const q = (wp && wp.query) || {};
      const normMap = new Map();
      for (const n of q.normalized || []) normMap.set(n.to, n.from);
      for (const r of q.redirects || []) normMap.set(r.to, normMap.get(r.from) || r.from);

      for (const pg of Object.values(q.pages || {})) {
        const src = pg && pg.thumbnail && pg.thumbnail.source;
        if (!src) continue;
        const origTitle = normMap.get(pg.title) || pg.title;
        const imdb = wpTitleToImdb.get(origTitle) || wpTitleToImdb.get(pg.title);
        if (!imdb || !byImdb.has(imdb)) continue;
        for (const f of byImdb.get(imdb)) {
          if (!f.img) { f.img = src; found++; }
        }
      }
    }
  }
  return found;
}

/** Build the list of qualified films from the inputs (no network) */
export function buildFilms({ releases, fest, wl, pins = [], cache = {}, prev = null, today }) {
  const fi = festIndex(fest), wi = watchIndex(wl), year = +today.slice(0, 4);
  const films = new Map();
  const get = (t, y) => { const k = keyOf(t, y); if (!films.has(k)) films.set(k, { k, t, y: y || null, dop: [], src: "releases", _raw: {} }); return films.get(k); };
  const dopsOf = (names) => (names || []).map((n) => ({ n, s: wi[norm(n)] ? slug(wi[norm(n)]) : "" }));
  const addDops = (f, names) => { for (const d of dopsOf(names)) if (!f.dop.some((x) => norm(x.n) === norm(d.n))) f.dop.push(d); };

  // 1. #releases: streaming / digital and Blu-ray / 4K dates (films from MIN_YEAR; catalogue discs out)
  for (const x of (releases && releases.vod) || []) {
    if (!x.t || !(x.y >= MIN_YEAR)) continue;
    const f = get(x.t, x.y);
    if (x.pvod && (!f.pvod || x.pvod < f.pvod)) f.pvod = x.pvod;
    if (x.type === "PVOD" && x.date && (!f.pvod || x.date < f.pvod)) f.pvod = x.date;
    if (!f.vod || x.date < f.vod.date) f.vod = { date: x.date, type: x.type || "", on: x.on || "", u: x.u || "", source: x.source || (/dvdsreleasedates\\.com/i.test(x.u || "") ? "dvdsreleasedates" : /whentostream\\.com/i.test(x.u || "") ? "whentostream" : "") };
    if (x.th) f.th = x.th;
    if (x.img && !f.img) f.img = x.img;
    if (x.imdb && !f.imdb) f.imdb = x.imdb;
    if (x.bud) f._raw.bud = x.bud;
    if (x.gro) f._raw.gro = x.gro;
    if (x.rt) f._raw.rt = x.rt;
    if (x.mc) f._raw.mc = x.mc;
    if (x.imdbRating) f._raw.imdbRating = x.imdbRating;
    if (x.imdbVotes) f._raw.imdbVotes = x.imdbVotes;
    if (x.studio) f._raw.studio = x.studio;
    addDops(f, x.dop);
  }
  for (const x of (releases && releases.disc) || []) {
    if (!x.t || !(x.y >= MIN_YEAR)) continue;
    const f = get(x.t, x.y);
    if (!f.disc || x.date < f.disc.date) f.disc = { date: x.date, fmt: x.fmt || [], ed: x.ed || [], studio: x.studio || "", u: x.u || "", source: x.source || (/dvdsreleasedates\\.com/i.test(x.u || "") ? "dvdsreleasedates" : /blu-ray\\.com/i.test(x.u || "") ? "bluray" : "") };
    if (x.img && !f.img) f.img = x.img;
    if (x.imdb && !f.imdb) f.imdb = x.imdb;
    if (x.bud && !f._raw.bud) f._raw.bud = x.bud;
    if (x.gro && !f._raw.gro) f._raw.gro = x.gro;
    if (x.rt && !f._raw.rt) f._raw.rt = x.rt;
    if (x.mc && !f._raw.mc) f._raw.mc = x.mc;
    if (x.imdbRating && !f._raw.imdbRating) f._raw.imdbRating = x.imdbRating;
    addDops(f, x.dop);
  }
  for (const x of (releases && releases.thr) || []) {
    const f = films.get(keyOf(x.t, x.y));
    if (f) { if (!f.th) f.th = x.date; if (x.img && !f.img) f.img = x.img; addDops(f, x.dop); }
  }

  // 2. Festival supplement: line-up films with a streaming date not in the calendar
  for (const L of Object.values(fi)) for (const x of L) {
    const info = x.info, y = yearOfInfo(info, x.year);
    if (!(y >= MIN_YEAR) || !(info.svod || info.pvod)) continue;
    if (films.has(keyOf(x.t, y)) || films.has(keyOf(x.t, y - 1)) || films.has(keyOf(x.t, y + 1))) continue;
    const svod = info.svod && (!info.pvod || info.svod <= info.pvod), vd = svod ? info.svod : info.pvod;
    if (!vd || addDays(vd, RETAIN_DAYS) < today) continue;
    const f = get(x.t, y); f.src = "festivals";
    if (info.pvod) f.pvod = info.pvod;
    f.vod = { date: svod ? info.svod : info.pvod, type: svod ? "SVOD" : "PVOD", on: svod ? info.on || "" : "", u: info.wts ? "https://whentostream.com/" + String(info.wts).replace(/^\/+/, "") : "" };
    if (info.th) f.th = info.th;
  }

  // 3. Enrich and qualify
  const pinKeys = new Set(pins.map((p) => (p.imdb ? "imdb:" + p.imdb : keyOf(p.title, p.year))));
  const out = [];
  for (const f of films.values()) {
    const ped = pedigree(f.t, f.y, fi);
    const info = { ...f._raw, ...((ped.hits.find((h) => h.info && (h.info.im || h.info.img || h.info.pvod || h.info.svod)) || {}).info || {}) };
    const extra = (cache && cache[f.k]) || {};

    if (extra.imdb) f.imdb = extra.imdb;
    else if (info.im) f.imdb = info.im;

    if (extra.ot) f.ot = extra.ot;
    if (!f.img && (extra.img || info.img)) f.img = extra.img || info.img;

    // Record real PVOD date from festivals or TMDB (only trust TMDB Digital date if already out <= today, or not SVOD)
    if (info.pvod && (!f.pvod || info.pvod < f.pvod)) f.pvod = info.pvod;
    if (extra.vodDate && (extra.vodDate <= today || !f.vod || f.vod.type !== "SVOD")) {
      if (!f.pvod || extra.vodDate < f.pvod) f.pvod = extra.vodDate;
      if (!f.vod) f.vod = { date: extra.vodDate, type: "PVOD", on: "", u: "" };
    }

    const baseDir = (ped.hits.find((h) => (h.info.dir || h.dir || []).length) || {}).info?.dir || (ped.hits[0] && ped.hits[0].dir) || [];
    f.dir = extra.dir && extra.dir.length ? extra.dir : baseDir;
    addDops(f, info.dop);
    addDops(f, extra.dop);

    const studio = (f.disc && f.disc.studio) || f._raw.studio || "";
    const on = (f.vod && f.vod.on) || "";
    const cats = new Set(ped.cats);
    if (blockbuster({ info, extra, studio, y: f.y || year, today })) cats.add("blockbuster");
    if (acclaimed({ info, extra })) cats.add("acclaimed");
    if (arthouse({ studio, on, extra })) cats.add("arthouse");
    if (f.dop.some((d) => d.s)) cats.add("watchlist_dop");
    if (pinKeys.has(f.k) || (f.imdb && pinKeys.has("imdb:" + f.imdb))) cats.add("pinned");

    const sig = {};
    const imdbR = parseFloat(String(extra.imdbRating ?? info.imdbRating ?? ""));
    const rtV = parseInt(String(extra.rt ?? info.rt ?? ""), 10);
    const mcV = parseInt(String(extra.mc ?? info.mc ?? ""), 10);
    const groV = Math.max(money(info.gro), money(extra.gro), money(extra.revenue), money(extra.boxOffice));
    if (!Number.isNaN(imdbR) && imdbR > 0) sig.imdbRating = imdbR;
    if (!Number.isNaN(rtV) && rtV > 0) sig.rt = rtV;
    if (!Number.isNaN(mcV) && mcV > 0) sig.mc = mcV;
    if (groV >= 1e6) sig.gro = groV;
    if (Object.keys(sig).length) f.sig = sig;

    delete f._raw;
    if (!cats.size) continue;
    f.cats = [...cats];
    f.badges = ped.badges.slice(0, 6);
    f.fest = ped.fest;
    out.push(f);
  }

  // 4. Pins not found in the inputs: listed without dates
  for (const p of pins) {
    const k = keyOf(p.title, p.year);
    if (!p.title || out.some((f) => f.k === k || (p.imdb && f.imdb === p.imdb))) continue;
    out.push({ k, t: p.title, y: p.year || null, imdb: p.imdb || "", dop: [], dir: [], cats: ["pinned"], badges: [], fest: [], src: "manual" });
  }
  return retain(out, prev, today);
}

/** 12-month sticky retention: keeps addedAt, resolved imdb, poster, pvod, metrics, and verified torrent/subtitle state */
export function retain(list, prev, today) {
  const prevBy = new Map(((prev && prev.films) || []).map((f) => [f.k, f]));
  const out = list.map((f) => {
    const p = prevBy.get(f.k);
    const earliestPvod = [f.pvod, p && p.pvod].filter(Boolean).sort()[0] || "";
    return {
      ...f,
      addedAt: (p && p.addedAt) || today,
      ...(earliestPvod ? { pvod: earliestPvod } : {}),
      ...(p && p.imdb && !f.imdb ? { imdb: p.imdb } : {}),
      ...(p && p.img && !f.img ? { img: p.img } : {}),
      ...(p && p.sig && !f.sig ? { sig: p.sig } : {}),
      ...(p && p.tor && !f.tor ? { tor: p.tor } : {}),
      ...(p && p.sub && !f.sub ? { sub: p.sub } : {}),
      ...(p && typeof p.verified === "boolean" && typeof f.verified !== "boolean" ? { verified: p.verified } : {}),
      ...(p && p.verAt && !f.verAt ? { verAt: p.verAt } : {}),
      ...(p && p.verRev && !f.verRev ? { verRev: p.verRev } : {}),
    };
  });
  const have = new Set(out.map((f) => f.k));
  for (const p of prevBy.values()) {
    if (have.has(p.k)) continue;
    const last = [p.pvod, p.vod && p.vod.date, p.disc && p.disc.date, p.addedAt].filter(Boolean).sort().pop();
    if (p.cats && p.cats.includes("pinned")) { out.push({ ...p, kept: 1 }); continue; }
    if (last && addDays(last, RETAIN_DAYS) >= today) out.push({ ...p, kept: 1 });
  }
  return out;
}

/** Sort: available films by the date they arrived (newest first), then upcoming by nearest date, then undated */
export function sortFilms(list, today) {
  const nextDate = (f) => [f.pvod, f.vod && f.vod.date, f.disc && f.disc.date].filter((d) => d && d > today).sort()[0] || "";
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

/* ---------- Automated Clean-Torrent & EN/VI Subtitle Verification ---------- */

export function matchesTitleYear(releaseName, title, year, altTitle = "") {
  const nr = norm(releaseName);
  if (!nr) return false;
  const titles = [norm(title), norm(altTitle)].filter(Boolean);
  const matchedTitle = titles.find((nt) => nr === nt || nr.startsWith(nt + " "));
  if (!matchedTitle) return false;
  const y = +year;
  if (!y) return true;
  const validYears = [String(y - 1), String(y), String(y + 1)];
  const tokens = nr.split(" ");
  const titleLen = matchedTitle.split(" ").length;
  const tail = tokens.slice(titleLen, titleLen + 5);
  return validYears.some((vy) => tail.includes(vy));
}

export function evalReleaseQuality(releaseName) {
  if (!releaseName || REJECT_RELEASE.test(releaseName)) return null;
  const hasSrc = CLEAN_SOURCE.test(releaseName);
  const resM = releaseName.match(RESOLUTION);
  if (!hasSrc && !resM) return null;
  const rawRes = resM ? resM[1].toUpperCase() : "1080P";
  const res = rawRes === "4K" ? "2160p" : rawRes.toLowerCase();
  let tier = "vod", label = "WEB-DL", score = res === "2160p" ? 40 : res === "1080p" ? 30 : 20;
  if (/\bremux\b/i.test(releaseName)) { tier = "bluray"; label = "REMUX"; score += 10; }
  else if (BLURAY_SRC.test(releaseName)) { tier = "bluray"; label = "BluRay"; score += 7; }
  else if (/\bwebrip\b/i.test(releaseName)) { label = "WEBRip"; score += 3; }
  else { score += 5; }
  return { quality: `${res} ${label}`, tier, score };
}

/** Resolve IMDb tt-ID for free (zero API key) via IMDb public Suggest JSON endpoint */
export async function resolveImdbId(film, fetchJSON) {
  if (film.imdb && /^tt\d+$/.test(film.imdb)) return film.imdb;
  const qSlug = norm(film.t).replace(/\s+/g, "_");
  if (!qSlug) return "";
  const first = /^[a-z0-9]/.test(qSlug) ? qSlug[0] : "x";
  const data = await fetchJSON(`https://v3.sg.media-imdb.com/suggestion/${first}/${encodeURIComponent(qSlug)}.json`);
  const list = (data && data.d) || [];
  const y = +film.y;
  const isMovie = (item) => !item.qid || item.qid === "movie" || item.qid === "tvMovie";
  const exact = list.find((it) => /^tt\d+$/.test(it.id || "") && isMovie(it) && (norm(it.l) === norm(film.t) || (film.ot && norm(it.l) === norm(film.ot))) && (!y || !it.y || Math.abs(+it.y - y) <= 1));
  const fallback = list.find((it) => /^tt\d+$/.test(it.id || "") && isMovie(it) && (!y || !it.y || Math.abs(+it.y - y) <= 1));
  return (exact && exact.id) || (fallback && fallback.id) || "";
}

/** Check whether a film is inside the pre-PVOD (-30d) to post-release (+365d) window and due for verification */
export function isDueVerify(f, today, force = false) {
  const dates = [f.pvod, f.vod && f.vod.date, f.disc && f.disc.date].filter(Boolean);
  if (dates.length) {
    const inWindow = dates.some((d) => addDays(d, -PRE_RELEASE_DAYS) <= today && addDays(d, RETAIN_DAYS) >= today);
    if (!inWindow) return false;
  }
  if (force || !f.verAt || f.verRev !== VERIFY_REV) return true;
  if (!f.verified) return f.verAt < today;
  const upgradeNeeded = (f.tor && f.tor.tier !== "bluray") || !(f.sub && f.sub.vi);
  const intervalDays = upgradeNeeded ? 3 : 14;
  return Date.parse(f.verAt) <= Date.parse(today) - intervalDays * 864e5;
}

/** Verify clean torrent availability via Knaben, YTS, APIBay, and Torrentio JSON (no raw magnets stored) */
export async function verifyTorrent(film, fetchJSON) {
  const query = `${film.t}${film.y ? " " + film.y : ""}`.trim();
  const ytsTerm = encodeURIComponent(film.imdb || query);

  const [knaben, ytsMx, ytsBz, apibay, torrentio] = await Promise.all([
    fetchJSON("https://api.knaben.org/v1", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query, search_field: "title", size: 30, order_by: "seeders", order_direction: "desc", hide_unsafe: true, hide_xxx: true }),
    }),
    fetchJSON(`https://yts.mx/api/v2/list_movies.json?query_term=${ytsTerm}`),
    fetchJSON(`https://yts.bz/api/v2/list_movies.json?query_term=${ytsTerm}`),
    fetchJSON(`https://apibay.org/q.php?q=${encodeURIComponent(query)}&cat=201,207`),
    film.imdb ? fetchJSON(`https://torrentio.strem.fun/stream/movie/${encodeURIComponent(film.imdb)}.json`) : null,
  ]);

  const hits = [];
  for (const h of (knaben && knaben.hits) || []) {
    const seeds = +(h && h.seeders) || 0;
    if (seeds < 1 || !matchesTitleYear(h.title, film.t, film.y, film.ot)) continue;
    const q = evalReleaseQuality(h.title);
    if (q) hits.push({ src: "Knaben", seeds, ...q });
  }
  const ytsMovies = [
    ...((ytsMx && ytsMx.data && ytsMx.data.movies) || []),
    ...((ytsBz && ytsBz.data && ytsBz.data.movies) || []),
  ];
  for (const m of ytsMovies) {
    const imdbOk = film.imdb && m.imdb_code === film.imdb;
    if (!imdbOk && !matchesTitleYear(`${m.title} ${m.year}`, film.t, film.y, film.ot)) continue;
    for (const t of m.torrents || []) {
      const seeds = +t.seeds || 0;
      if (seeds < 1) continue;
      const q = evalReleaseQuality(`${m.title} ${m.year} ${t.quality || ""} ${t.type || ""}`);
      if (q) hits.push({ src: "YTS", seeds, ...q });
    }
  }
  if (Array.isArray(apibay)) {
    for (const item of apibay) {
      if (!item || item.id === "0") continue;
      const seeds = +item.seeders || 0;
      if (seeds < 1) continue;
      const imdbOk = film.imdb && item.imdb === film.imdb;
      if (!imdbOk && !matchesTitleYear(item.name, film.t, film.y, film.ot)) continue;
      const q = evalReleaseQuality(item.name);
      if (q) hits.push({ src: "APIBay", seeds, ...q });
    }
  }
  for (const st of (torrentio && torrentio.streams) || []) {
    const raw = String(st.title || "");
    const sm = raw.match(/👤\s*(\d+)/);
    const seeds = sm ? +sm[1] : 1;
    if (seeds < 1) continue;
    const q = evalReleaseQuality(raw.split("\n")[0]);
    if (q) hits.push({ src: "Torrentio", seeds, ...q });
  }

  if (!hits.length) return { ok: false, best: "", tier: "", seeds: 0, src: [] };
  hits.sort((a, b) => b.score - a.score || b.seeds - a.seeds);
  return {
    ok: true,
    best: hits[0].quality,
    tier: hits[0].tier,
    seeds: Math.max(...hits.map((h) => h.seeds)),
    src: [...new Set(hits.map((h) => h.src))],
  };
}

/** Verify English (en) and Vietnamese (vi) subtitle availability */
export async function verifySubtitles(film, fetchJSON, auth = {}) {
  const osKey = auth.osKey || "";
  const subdlKey = auth.subdlKey || "";
  const wyzieKey = auth.wyzieKey || "";
  const query = `${film.t}${film.y ? " " + film.y : ""}`.trim();
  const numImdb = film.imdb ? film.imdb.replace(/^tt/, "") : "";

  const [stremio, osLegacy, osRest, subdl, wyzie] = await Promise.all([
    film.imdb ? fetchJSON(`https://opensubtitles-v3.strem.io/subtitles/movie/${encodeURIComponent(film.imdb)}.json`) : null,
    numImdb
      ? fetchJSON(`https://rest.opensubtitles.org/search/imdbid-${encodeURIComponent(numImdb)}/sublanguageid-eng,vie`, {
          headers: { "User-Agent": "TemporaryUserAgent" },
        })
      : null,
    osKey
      ? fetchJSON(
          `https://api.opensubtitles.com/api/v1/subtitles?${new URLSearchParams(
            numImdb ? { imdb_id: numImdb, languages: "en,vi" } : { query, languages: "en,vi" }
          )}`,
          { headers: { "Api-Key": osKey } }
        )
      : null,
    subdlKey
      ? fetchJSON(
          `https://api.subdl.com/api/v1/subtitles?${new URLSearchParams(
            film.imdb
              ? { api_key: subdlKey, imdb_id: film.imdb, languages: "EN,VI", type: "movie" }
              : { api_key: subdlKey, film_name: film.t, ...(film.y ? { year: String(film.y) } : {}), languages: "EN,VI", type: "movie" }
          )}`
        )
      : null,
    wyzieKey && film.imdb
      ? fetchJSON(`https://sub.wyzie.io/search?id=${encodeURIComponent(film.imdb)}&language=en,vi&key=${encodeURIComponent(wyzieKey)}`)
      : null,
  ]);

  let en = false, vi = false;
  const src = new Set();
  for (const s of (stremio && stremio.subtitles) || []) {
    const l = String(s.lang || "").toLowerCase();
    if (l === "eng" || l === "en") { en = true; src.add("OpenSubtitles"); }
    if (l === "vie" || l === "vi") { vi = true; src.add("OpenSubtitles"); }
  }
  if (Array.isArray(osLegacy)) {
    for (const s of osLegacy) {
      const l = String((s && (s.ISO639 || s.SubLanguageID)) || "").toLowerCase();
      if (l === "en" || l === "eng") { en = true; src.add("OpenSubtitles"); }
      if (l === "vi" || l === "vie") { vi = true; src.add("OpenSubtitles"); }
    }
  }
  for (const it of (osRest && osRest.data) || []) {
    const l = String((it.attributes && it.attributes.language) || "").toLowerCase();
    if (l === "en") { en = true; src.add("OpenSubtitles"); }
    if (l === "vi") { vi = true; src.add("OpenSubtitles"); }
  }
  for (const s of (subdl && subdl.subtitles) || []) {
    const l = String(s.lang || s.language || "").toLowerCase();
    if (l === "en" || l === "english") { en = true; src.add("Subdl"); }
    if (l === "vi" || l === "vietnamese") { vi = true; src.add("Subdl"); }
  }
  if (Array.isArray(wyzie)) {
    for (const s of wyzie) {
      const l = String((s && s.language) || "").toLowerCase();
      if (l === "en" || l === "eng") { en = true; src.add("Wyzie"); }
      if (l === "vi" || l === "vie") { vi = true; src.add("Wyzie"); }
    }
  }
  return { en, vi, src: [...src] };
}

/** Resolve IMDb ID if missing, then combine torrent + subtitle checks into final public visibility gate */
export async function verifyFilm(film, fetchJSON, { today, osKey = "", subdlKey = "", wyzieKey = "" }) {
  if (!film.imdb) {
    const resolved = await resolveImdbId(film, fetchJSON);
    if (resolved) film.imdb = resolved;
  }

  const [torRes, subRes] = await Promise.all([
    verifyTorrent(film, fetchJSON),
    verifySubtitles(film, fetchJSON, { osKey, subdlKey, wyzieKey }),
  ]);

  const prevTor = film.tor || {};
  const prevSub = film.sub || {};
  const torOk = Boolean(torRes.ok || prevTor.ok);
  const enOk = Boolean(subRes.en || prevSub.en);
  const viOk = Boolean(subRes.vi || prevSub.vi);

  film.tor = {
    ok: torOk,
    best: torRes.best || prevTor.best || "",
    tier: torRes.tier || prevTor.tier || "",
    seeds: Math.max(torRes.seeds || 0, prevTor.seeds || 0),
    src: [...new Set([...(prevTor.src || []), ...(torRes.src || [])])],
    leak: false,
  };
  film.tor.leak = isFilmLeak(film, today);

  film.sub = {
    en: enOk,
    vi: viOk,
    src: [...new Set([...(prevSub.src || []), ...(subRes.src || [])])],
  };
  film.verified = Boolean(torOk && (enOk || viOk));
  film.verAt = today;
  film.verRev = VERIFY_REV;
  return film;
}
