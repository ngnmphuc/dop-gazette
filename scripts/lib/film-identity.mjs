// Shared film identity resolution for the data pipelines.
// Strong external IDs take precedence. Title + actual release year is a safe fallback only
// when it resolves to one canonical record and no supplied ID contradicts it.
const norm = (value) => String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const yearIn = (value) => {
  const m = String(value ?? "").match(/\b(?:18[89]\d|19\d\d|20\d\d)\b/);
  return m ? Number(m[0]) : 0;
};
const recordYear = (r) => Number(r?.y || r?.year || r?.filmYear) || yearIn(r?.page || r?.wp || "");
function titlesOf(r = {}) {
  const values = [r.t, r.title, r.film, r.originalTitle, r.original_title, r.ot, r.page, r.wp];
  for (const v of [r.titles, r.aliases]) if (Array.isArray(v)) values.push(...v);
  const out = new Set();
  for (const value of values) {
    const raw = String(value ?? "").trim();
    if (!raw) continue;
    out.add(raw);
    const bare = raw.replace(/\s*\((?:18[89]\d|19\d\d|20\d\d)(?:\s+film|\s+movie)?\)\s*$/i, "").trim();
    if (bare) out.add(bare);
  }
  return [...out];
}
const uniquePut = (map, key, record) => {
  if (!key) return;
  if (!map.has(key)) map.set(key, record);
  else if (map.get(key) !== record) map.set(key, false);
};
const stableValues = (r = {}) => ({
  imdb: String(r.im || r.imdb || r.imdbId || r.tt || "").trim(),
  tmdb: String(r.tmdbId || r.tmdb_id || "").trim(),
  qid: String(r.qid || r.wikidataId || "").trim(),
});
function contradicts(row, candidate) {
  const a = stableValues(row), b = stableValues(candidate);
  return Object.keys(a).some((k) => a[k] && b[k] && a[k] !== b[k]);
}
export function createFilmIdentityIndex(records = []) {
  const index = {
    imdb: new Map(), tmdb: new Map(), qid: new Map(), page: new Map(),
    titleYear: new Map(), title: new Map(),
  };
  for (const record of records || []) {
    if (!record || !record.t) continue;
    const ids = stableValues(record), page = norm(record.page || record.wp || "");
    if (ids.imdb && !index.imdb.has(ids.imdb)) index.imdb.set(ids.imdb, record);
    if (ids.tmdb && !index.tmdb.has(ids.tmdb)) index.tmdb.set(ids.tmdb, record);
    if (ids.qid && !index.qid.has(ids.qid)) index.qid.set(ids.qid, record);
    if (page) uniquePut(index.page, page, record);
    const y = recordYear(record);
    for (const title of titlesOf(record)) {
      const key = norm(title);
      if (!key) continue;
      uniquePut(index.title, key, record);
      if (y) uniquePut(index.titleYear, key + "|" + y, record);
    }
  }
  return index;
}
export function resolveFilmIdentity(row = {}, index, { ignoreYear = false } = {}) {
  if (!index) return null;
  const ids = stableValues(row), page = norm(row.page || row.wp || "");
  const strong = [];
  if (ids.imdb && index.imdb.has(ids.imdb)) strong.push(index.imdb.get(ids.imdb));
  if (ids.tmdb && index.tmdb.has(ids.tmdb)) strong.push(index.tmdb.get(ids.tmdb));
  if (ids.qid && index.qid.has(ids.qid)) strong.push(index.qid.get(ids.qid));
  if (page && index.page.has(page)) strong.push(index.page.get(page));
  let candidate = null;
  for (const hit of strong) {
    if (!hit || hit === false) return null;
    if (candidate && candidate !== hit) return null;
    candidate = hit;
  }
  const y = ignoreYear ? 0 : recordYear(row);
  if (candidate) {
    const cy = recordYear(candidate);
    if (y && cy && Math.abs(y - cy) > 1) return null;
    return contradicts(row, candidate) ? null : candidate;
  }
  const names = titlesOf(row);
  if (y) {
    for (const title of names) {
      const key = norm(title) + "|" + y;
      if (!index.titleYear.has(key)) continue;
      const hit = index.titleYear.get(key);
      if (!hit || hit === false || contradicts(row, hit)) continue;
      if (candidate && candidate !== hit) return null;
      candidate = hit;
    }
    return candidate;
  }
  // Without a release year, a title is usable only if it identifies exactly one film
  // throughout the registry. Ambiguous remakes are intentionally left unresolved.
  for (const title of names) {
    const key = norm(title);
    if (!index.title.has(key)) continue;
    const hit = index.title.get(key);
    if (!hit || hit === false || contradicts(row, hit)) continue;
    if (candidate && candidate !== hit) return null;
    candidate = hit;
  }
  return candidate;
}
export function canonicalizeFilmRow(row = {}, index) {
  const match = resolveFilmIdentity(row, index);
  if (!match) return row;
  return {
    ...row,
    t: match.t || row.t,
    y: recordYear(match) || row.y || null,
    tt: row.tt || match.im || match.imdb || undefined,
    qid: row.qid || match.qid || undefined,
    tmdbId: row.tmdbId || match.tmdbId || undefined,
    canonicalFilmId: match.fid || undefined,
  };
}
