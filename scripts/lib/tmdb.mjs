// TMDB (api.themoviedb.org): the official trailer of a film or a season, and who shot and directed each episode.
// The site credits TMDB in its footer, as its terms ask. Pure helpers and one small client; tests: tests/test-trailers.mjs.
import { sleep } from "./util.mjs";
import { norm } from "./util.mjs";

/** TMDB gives two secrets, a short key and a long "read access token"; the token was saved as TMDB_API_KEY, so every
 *  call was refused (found 27 Dec 2026). Either one works under either name. */
export function tmdbAuth(env = process.env) {
  const a = String(env.TMDB_API_KEY || "").trim(), b = String(env.TMDB_TOKEN || "").trim(), long = [b, a].find((x) => /^ey[\w-]+\./.test(x)) || "";
  return { key: long ? "" : a || b, token: long };
}
export function tmdbClient({ key = tmdbAuth().key, token = tmdbAuth().token, base = process.env.TMDB_API || "https://api.themoviedb.org/3", gap = 30, fetchFn = fetch } = {}) {
  let last = 0; const stat = { n: 0, failed: 0 };
  /** JSON, null when TMDB has no such record, undefined when it could not be asked */
  async function get(p) {
    for (let i = 0; i < 3; i++) {
      const w = last + gap - Date.now(); if (w > 0) await sleep(w); last = Date.now();
      try {
        const r = await fetchFn(base + p + (token ? "" : (p.includes("?") ? "&" : "?") + "api_key=" + key), { headers: { accept: "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, signal: AbortSignal.timeout(15000) });
        if (r.status === 404) return null;
        if (r.status === 429) { await sleep(2000); continue; }
        if (!r.ok) throw new Error("HTTP " + r.status);
        stat.n++; return await r.json();
      } catch (e) { if (i === 2) { stat.failed++; stat.err = String(e.message).replace(/api_key=\w+/g, "api_key=…"); return undefined; } await sleep(400); }
    }
    stat.failed++; return undefined;
  }
  return { on: !!(key || token), get, stat };
}
/** The one YouTube trailer that stands for a title: official, in English, a full trailer before a teaser, the newest
 *  ("Final Trailer" of a coming film). Clips, featurettes, re-cuts and trailers for a re-release are left out. */
export function pickTrailer(videos, { released = "" } = {}) {
  const L = (videos && videos.results || videos || []).filter((v) => v && v.site === "YouTube" && /^[\w-]{11}$/.test(v.key || "") && /^(?:trailer|teaser)$/i.test(v.type || ""))
    .filter((v) => !/\b(?:re-?release|anniversary|4k restoration|remaster\w*|imax re|fan[- ]?made|concept|reaction|recut|tv spot|dubbed|audio descri\w*|sign language|asl)\b/i.test(v.name || ""));
  const at = (v) => Date.parse(v.published_at || "") || 0, limit = released ? Date.parse(released) + 200 * 864e5 : 0;
  const score = (v) => (/^trailer$/i.test(v.type) ? 8 : 0) + (v.official ? 4 : 0) + ((v.iso_639_1 || "en") === "en" ? 2 : 0) + (/official trailer/i.test(v.name || "") ? 1 : 0) - (limit && at(v) > limit ? 6 : 0);
  return L.sort((a, b) => score(b) - score(a) || at(b) - at(a))[0]?.key || "";
}
const JOB = { dop: /^director of photography$/i, dir: /^director$/i };
/** Who shot and directed a season, by the number of episodes: {dop: [names], dir: [names]} */
export function seasonCrew(season) {
  const n = { dop: new Map(), dir: new Map() }, add = (k, name, c = 1) => name && n[k].set(name, (n[k].get(name) || 0) + c);
  for (const e of season?.episodes || []) for (const c of e.crew || []) for (const k of ["dop", "dir"]) if (JOB[k].test(c.job || "")) add(k, c.name);
  // The season's own credits, when the episodes do not say
  for (const c of season?.aggregate_credits?.crew || []) for (const j of c.jobs || []) for (const k of ["dop", "dir"]) if (JOB[k].test(j.job || "") && !n[k].has(c.name)) add(k, c.name, j.episode_count || 1);
  const list = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  return { dop: list(n.dop), dir: list(n.dir) };
}
/** Is a TMDB record the film we mean? By IMDb id it always is; by title it needs the title and the year */
export function sameTitle(rec, title, year) {
  const y = Number(String(rec.release_date || rec.first_air_date || "").slice(0, 4)) || 0;
  return [rec.title, rec.original_title, rec.name, rec.original_name].filter(Boolean).some((t) => norm(t) === norm(title)) && !!year && y > 0 && Math.abs(y - year) <= 1;
}
