// Torrent tracker (#torrent): VOD (digital) and Blu-ray / 4K (>= 1080p) availability of notable films.
// Built from data/releases.json and data/festivals.json with 12-month sticky retention and automated tracker matching.

export const RETAIN_DAYS = 365;
export const MIN_YEAR = 2024;
export const BUDGET_MIN = 40e6, GROSS_MIN = 50e6;
export const MAJOR_STUDIO = /\b(warner|wb\b|universal|focus features|disney|buena vista|20th century|searchlight|marvel|pixar|lucasfilm|sony|columbia|tristar|paramount|lionsgate|lions gate|amazon mgm|mgm|apple|netflix|neon|a24)\b/i;
export const TENTPOLE_STUDIO = /\b(warner|wb\b|universal|disney|buena vista|20th century|marvel|pixar|lucasfilm|sony|columbia|paramount|lionsgate|lions gate|amazon mgm|mgm)\b/i;

const EXCLUDE_RE = /(?:^|[^a-z0-9])(CAM|HDCAM|CAMRip|TS|HDTS|TELESYNC|PDVD|TC|TELECINE|WORKPRINT|WP|SCREENER|SCR|DVDSCR|R5|R6|HC|KORSUB|1XBET|BET|TRAILER|TEASER|SAMPLE|720p|576p|480p|360p|DVDRip|XviD)(?:$|[^a-z0-9])/i;
const TV_EP_RE = /(?:^|[^a-z0-9])S\d{1,2}E\d{1,2}(?:$|[^a-z0-9])/i;
const DISC_RE = /(?:^|[^a-z0-9])(REMUX|BluRay|Blu-Ray|BDRip|BRRip|BD25|BD50)(?:$|[^a-z0-9])/i;
const VOD_RE = /(?:^|[^a-z0-9])(WEB-DL|WEBDL|WEBRip|WEB|AMZN|NF|ATVP|DSNP|MAX|HMAX|iT|MA|MUBI)(?:$|[^a-z0-9])/i;
const RES_2160_RE = /(?:^|[^a-z0-9])(2160p|4K|UHD)(?:$|[^a-z0-9])/i;
const RES_1080_RE = /(?:^|[^a-z0-9])1080p(?:$|[^a-z0-9])/i;

export const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
export const slug = (s) => norm(s).replace(/\s+/g, "-");
export const keyOf = (t, y) => norm(t) + "|" + (y || "");
const day = (s) => Date.parse(String(s).slice(0, 10) + "T00:00:00Z");
const addDays = (iso, n) => new Date(day(iso) + n * 864e5).toISOString().slice(0, 10);

export function money(s) {
  const t = String(s || "").replace(/,/g, "");
  const m = t.match(/(\d+(?:\.\d+)?)\s*(?:[–-]\s*\d+(?:\.\d+)?\s*)?(million|billion|m\b|bn\b)?/i);
  if (!m) return 0;
  const n = parseFloat(m[1]), u = (m[2] || "").toLowerCase();
  return u.startsWith("b") ? n * 1e9 : u.startsWith("m") ? n * 1e6 : n;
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

export function blockbuster({ info, studio, y, today }) {
  if (info && (money(info.bud) >= BUDGET_MIN || money(info.gro) >= GROSS_MIN)) return true;
  return !!(studio && TENTPOLE_STUDIO.test(studio) && y >= +String(today).slice(0, 4) - 1);
}

export const fmtStatus = (rel, today) => (rel && rel.date ? (rel.date <= today ? "available" : "upcoming") : null);
const torDropDate = (f) => [...((f.tor && f.tor.vod) || []), ...((f.tor && f.tor.disc) || [])].map((x) => String(x.at || "").slice(0, 10)).filter(Boolean).sort().pop() || "";
export function availDate(f, today) {
  const d = [f.vod, f.disc].filter((r) => r && r.date && r.date <= today).map((r) => r.date).sort()[0] || "";
  const td = torDropDate(f);
  return d && td ? (d > td ? d : td) : (d || td);
}
export function filmStatus(f, today) {
  const tv = !!(f.tor && f.tor.vod && f.tor.vod.length), td = !!(f.tor && f.tor.disc && f.tor.disc.length);
  const v = tv ? "available" : fmtStatus(f.vod, today);
  const d = td ? "available" : fmtStatus(f.disc, today);
  return { vod: v, disc: d, state: v === "available" || d === "available" ? "available" : v || d ? "upcoming" : "undated" };
}

export function buildFilms({ releases, fest, wl, pins = [], prev = null, today }) {
  const fi = festIndex(fest), wi = watchIndex(wl), year = +today.slice(0, 4);
  const films = new Map();
  const get = (t, y) => { const k = keyOf(t, y); if (!films.has(k)) films.set(k, { k, t, y: y || null, dop: [], src: "releases" }); return films.get(k); };
  const dopsOf = (names) => (names || []).map((n) => ({ n, s: wi[norm(n)] ? slug(wi[norm(n)]) : "" }));
  const addDops = (f, names) => { for (const d of dopsOf(names)) if (!f.dop.some((x) => norm(x.n) === norm(d.n))) f.dop.push(d); };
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
    if (pinKeys.has(f.k) || (f.imdb && pinKeys.has("imdb:" + f.imdb))) cats.add("pinned");
    if (!cats.size) continue;
    f.cats = [...cats];
    f.badges = ped.badges.slice(0, 6);
    f.fest = ped.fest;
    out.push(f);
  }
  for (const p of pins) {
    const k = keyOf(p.title, p.year);
    if (!p.title || out.some((f) => f.k === k || (p.imdb && f.imdb === p.imdb))) continue;
    out.push({ k, t: p.title, y: p.year || null, imdb: p.imdb || "", dop: [], dir: [], cats: ["pinned"], badges: [], fest: [], src: "manual" });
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
      ...(p && p.prov && !f.prov ? { prov: p.prov, provAt: p.provAt } : {}),
      ...(p && p.tor && !f.tor ? { tor: p.tor, torAt: p.torAt } : {}),
    };
  });
  const have = new Set(out.map((f) => f.k));
  for (const p of prevBy.values()) {
    if (have.has(p.k)) continue;
    const last = [p.vod && p.vod.date, p.disc && p.disc.date, p.addedAt].filter(Boolean).sort().pop();
    if (p.cats && p.cats.includes("pinned")) { out.push({ ...p, kept: 1 }); continue; }
    if (last && addDays(last, RETAIN_DAYS) >= today) out.push({ ...p, kept: 1 });
  }
  return out;
}

export function sortFilms(list, today) {
  const nextDate = (f) => [f.vod, f.disc].filter((r) => r && r.date && r.date > today).map((r) => r.date).sort()[0] || "";
  return list.slice().sort((a, b) => {
    const A = availDate(a, today), B = availDate(b, today);
    if (A || B) {
      if (A !== B) return A && B ? (A < B ? 1 : -1) : (A ? -1 : 1);
      const ta = ((a.tor && a.tor.vod) || []).length + ((a.tor && a.tor.disc) || []).length;
      const tb = ((b.tor && b.tor.vod) || []).length + ((b.tor && b.tor.disc) || []).length;
      if (ta !== tb) return tb - ta;
      return 0;
    }
    const a2 = nextDate(a), b2 = nextDate(b);
    if (a2 || b2) return a2 && b2 ? (a2 < b2 ? -1 : a2 > b2 ? 1 : 0) : a2 ? -1 : 1;
    return a.t.localeCompare(b.t);
  });
}

export function metaOf(list, today) {
  const c = { total: list.length, available: 0, torReady: 0, vodReady: 0, discReady: 0, upcoming: 0, byCat: {}, fromReleases: 0, fromFestivals: 0, manual: 0, kept: 0, latestDrop: "" };
  for (const f of list) {
    const s = filmStatus(f, today);
    const hasTor = ((f.tor && f.tor.vod) || []).length + ((f.tor && f.tor.disc) || []).length > 0;
    if (hasTor) c.torReady++;
    if (s.state === "available") c.available++; else if (s.state === "upcoming") c.upcoming++;
    if (s.vod === "available") c.vodReady++;
    if (s.disc === "available") c.discReady++;
    for (const k of f.cats || []) c.byCat[k] = (c.byCat[k] || 0) + 1;
    if (f.kept) c.kept++; else if (f.src === "festivals") c.fromFestivals++; else if (f.src === "manual") c.manual++; else c.fromReleases++;
    const a = availDate(f, today); if (a > c.latestDrop) c.latestDrop = a;
  }
  return c;
}

/** Classify a torrent release title: requires >= 1080p (2160p/4K/UHD/1080p) and rejects CAM/TS/720p/TV episodes */
export function classifyTorrentTitle(releaseTitle, filmTitle = "") {
  const t = String(releaseTitle || "");
  if (!t || EXCLUDE_RE.test(t)) return null;
  if (TV_EP_RE.test(t) && !TV_EP_RE.test(filmTitle)) return null;
  const q = RES_2160_RE.test(t) ? "2160p" : RES_1080_RE.test(t) ? "1080p" : "";
  if (!q) return null;
  const isRemux = /(?:^|[^a-z0-9])REMUX(?:$|[^a-z0-9])/i.test(t);
  if (DISC_RE.test(t)) return { bucket: "disc", quality: q, fmt: isRemux ? "REMUX" : "BluRay" };
  if (VOD_RE.test(t)) return { bucket: "vod", quality: q, fmt: /(?:^|[^a-z0-9])WEBRip(?:$|[^a-z0-9])/i.test(t) ? "WEBRip" : "WEB-DL" };
  return null;
}

/** Strict title + year verification for title-based searches (prevents short-title collisions) */
export function matchesTitleAndYear(releaseTitle, film) {
  const rt = norm(releaseTitle), ft = norm(film && film.t);
  if (!ft || !(rt === ft || rt.startsWith(ft + " "))) return false;
  const ym = String(releaseTitle || "").match(/\b(19|20)\d{2}\b/);
  const isShort = ft.length <= 5 || !ft.includes(" ");
  if (film && film.y) {
    if (ym) return Math.abs(Number(ym[0]) - Number(film.y)) <= 1;
    if (isShort) return false;
  }
  return true;
}

function scoreTorrent(item) {
  const t = item.t || "", is2160 = item.q === "2160p", isRemux = item.fmt === "REMUX", isBd = item.fmt === "BluRay", isWebDl = item.fmt === "WEB-DL";
  let s = is2160 && isRemux ? 600 : is2160 && isBd ? 520 : is2160 && isWebDl ? 500 : is2160 ? 440 : isRemux ? 420 : isBd ? 350 : isWebDl ? 330 : 260;
  if (is2160 && /\b(DV|DoVi|HDR10\+|HDR)\b/i.test(t)) s += 25;
  if (item.se >= 20) s += 15;
  if (item.sz > 0 && item.sz < 1.2e9) s -= 45;
  return s;
}

function pickBestPerTier(list) {
  const sorted = list.slice().sort((a, b) => scoreTorrent(b) - scoreTorrent(a) || b.se - a.se);
  return [sorted.find((r) => r.q === "2160p"), sorted.find((r) => r.q === "1080p")].filter(Boolean);
}

/** Whether a film should be polled on `today` (starts D-2 before earliest VOD/disc date, re-checks missing formats) */
export function torrentDue(f, today) {
  const dates = [f.vod && f.vod.date, f.disc && f.disc.date].filter(Boolean).sort();
  if (dates.length && addDays(dates[0], -2) > today) return false;
  const hasDisc = !!(f.tor && f.tor.disc && f.tor.disc.length);
  if (hasDisc) return !f.torAt || addDays(f.torAt, 14) <= today;
  const hasVod = !!(f.tor && f.tor.vod && f.tor.vod.length);
  const discUpcoming = f.disc && f.disc.date && addDays(f.disc.date, -2) > today;
  if (hasVod && (!f.disc || !f.disc.date || discUpcoming)) return !f.torAt || addDays(f.torAt, 7) <= today;
  const newestDate = dates[dates.length - 1] || f.addedAt || today;
  const postDays = Math.round((day(today) - day(newestDate)) / 864e5);
  if (postDays > 14) return !f.torAt || f.torAt < today;
  return true;
}

/** Query Knaben (Title + Year), YTS (IMDb ID), and ApiBay (IMDb ID) for >= 1080p VOD/Blu-ray torrents */
export async function fetchTorrents(film, fetchJSON, nowIso = new Date().toISOString()) {
  const vodHits = [], discHits = [];
  const prevAt = new Map([...((film.tor && film.tor.vod) || []), ...((film.tor && film.tor.disc) || [])].map((r) => [r.h || r.t, r.at]));
  const push = (title, { sz = 0, se = 0, src = "", h = "", u = "" }) => {
    if (!title || Number(se) <= 0) return;
    const cls = classifyTorrentTitle(title, film.t);
    if (!cls) return;
    const item = { t: title, q: cls.quality, fmt: cls.fmt, sz: Number(sz) || 0, se: Number(se) || 0, src, h: h || "", u: u || "", at: prevAt.get(h || title) || nowIso };
    if (cls.bucket === "disc") discHits.push(item); else vodHits.push(item);
  };

  // 1. Knaben Meta-API (Title + Year -> aggregates 1337x, RuTracker, TPB, YTS)
  const kn = await fetchJSON("https://api.knaben.org/v1", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: (film.t + (film.y ? " " + film.y : "")).trim(), search_field: "title", size: 45 }),
  });
  for (const h of (kn && kn.hits) || []) {
    if (!matchesTitleAndYear(h.title || "", film)) continue;
    push(h.title, { sz: h.bytes, se: h.seeders, src: h.tracker || "Knaben", h: h.hash, u: h.details });
  }

  // 2. YTS & ApiBay (exact IMDb ID lookup when available)
  if (/^tt\d+$/.test(film.imdb || "")) {
    const yts = await fetchJSON("https://yts.mx/api/v2/list_movies.json?query_term=" + encodeURIComponent(film.imdb));
    const m = ((yts && yts.data && yts.data.movies) || []).find((x) => x.imdb_code === film.imdb);
    for (const t of (m && m.torrents) || []) {
      if (t.quality !== "1080p" && t.quality !== "2160p") continue;
      push(`${film.t} ${film.y || ""} ${t.quality} ${t.type === "bluray" ? "BluRay" : "WEB-DL"} YTS`.trim(), { sz: t.size_bytes, se: t.seeds, src: "YTS", h: t.hash, u: m.url });
    }
    const ab = await fetchJSON("https://apibay.org/q.php?q=" + encodeURIComponent(film.imdb));
    if (Array.isArray(ab)) {
      for (const r of ab) if (r.id !== "0") push(r.name, { sz: r.size, se: r.seeders, src: "ApiBay", h: r.info_hash });
    }
  }

  const prevVod = (film.tor && film.tor.vod) || [], prevDisc = (film.tor && film.tor.disc) || [];
  const vod = pickBestPerTier(vodHits), disc = pickBestPerTier(discHits);
  return {
    vod: vod.length ? vod : prevVod,
    disc: disc.length ? disc : prevDisc,
  };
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
  const r = await fetchJSON(q("/movie/" + id + "/watch/providers"));
  const us = r && r.results && r.results.US;
  if (!us) return { flat: [], rent: [], buy: [], link: "" };
  const names = (L) => (L || []).map((p) => p.provider_name).filter(Boolean).slice(0, 6);
  return { flat: names(us.flatrate), rent: names(us.rent), buy: names(us.buy), link: us.link || "" };
}
