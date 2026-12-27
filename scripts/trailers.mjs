#!/usr/bin/env node
// The official trailer of every film on the site → data/trailers.json (.github/workflows/update-tv.yml, twice a day).
// From TMDB's list of a film's own videos, found by IMDb id (else by title and year), and checked with YouTube before it
// is linked. scripts/build-film-metadata.mjs puts it on the film; a film without one keeps the YouTube search link.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJSON, norm } from "./lib/util.mjs";
import { tmdbClient, pickTrailer, sameTitle } from "./lib/tmdb.mjs";
const ROOT = process.env.TRAILERS_ROOT ? path.resolve(process.env.TRAILERS_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), P = (...a) => path.join(ROOT, ...a);
const OEMBED = process.env.YT_OEMBED || "https://www.youtube.com/oembed", MAX = Number(process.env.TRAILERS_MAX || 900), NOW = Date.now(), DAY = 864e5;
const prev = await readJSON(P("data", "trailers.json"), { v: 1, films: {} }), meta = await readJSON(P("data", "film-metadata.json"), { films: [] }), rel = await readJSON(P("data", "releases.json"), {});
const tm = tmdbClient(), films = { ...(prev.films || {}) };
if (!tm.on) { console.log("no TMDB key: the trailers stay as they are"); process.exit(0); }
const keyOf = (f) => f.im || norm(f.t) + "|" + (f.y || 0);
const want = new Map();
for (const f of [...(rel.thr || []), ...(rel.vod || []), ...(rel.disc || []), ...(meta.films || [])]) {
  if (f.media === "tv" || /series\)/i.test(f.page || "") || !f.t || !(f.im || f.y)) continue;
  const o = { im: /^tt\d+$/.test(f.im || f.imdb || "") ? f.im || f.imdb : "", t: String(f.t).replace(/\s*\([^)]*\bfilm\)$/i, ""), y: Number(f.y) || 0, rel: f.th || f.rel || f.date || "" };
  if (!want.has(keyOf(o))) want.set(keyOf(o), o);
}
// Never looked up first; then a coming or new film every 3 days (a newer trailer), one without a trailer after 10, others after 60
const due = [...want.values()].filter((o) => {
  const p = films[keyOf(o)]; if (!p) return true;
  const age = NOW - Date.parse(p.at), young = !o.rel || NOW - Date.parse(o.rel) < 45 * DAY;
  return age > (young ? 3 : p.k ? 60 : 10) * DAY;
}).sort((a, b) => !!films[keyOf(a)] - !!films[keyOf(b)] || String(b.rel).localeCompare(String(a.rel)) || b.y - a.y).slice(0, MAX);
const live = async (k) => { try { const r = await fetch(OEMBED + "?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + k), { signal: AbortSignal.timeout(10000) }); return r.status === 200 ? true : r.status === 404 || r.status === 400 ? false : null; } catch { return null; } };
let found = 0, asked = 0;
for (const o of due) {
  if (tm.stat.failed > 15) { console.log("TMDB does not answer: " + tm.stat.err); break; }
  const id = films[keyOf(o)]?.id || await (async () => {
    if (o.im) { const r = await tm.get(`/find/${o.im}?external_source=imdb_id`); return r === undefined ? undefined : r?.movie_results?.[0]?.id || 0; }
    const r = await tm.get(`/search/movie?query=${encodeURIComponent(o.t)}&year=${o.y}`); if (r === undefined) return undefined;
    const L = (r?.results || []).filter((x) => sameTitle(x, o.t, o.y)); return L.length === 1 ? L[0].id : 0; // two films of one title and year: not guessed
  })();
  if (id === undefined) continue; asked++;
  let k = "";
  if (id) { const v = await tm.get(`/movie/${id}/videos?language=en-US&include_video_language=en,null`); if (v === undefined) continue; let L = v?.results || []; for (let i = 0; i < 3 && !k; i++) { const c = pickTrailer(L, { released: o.rel }); if (!c) break; const ok = await live(c); if (ok !== false) k = c; else L = L.filter((x) => x.key !== c); } }
  films[keyOf(o)] = { ...(id ? { id } : {}), ...(k ? { k } : {}), at: new Date(NOW).toISOString().slice(0, 10) }; if (k) found++;
}
for (const k of Object.keys(films)) if (!want.has(k) && NOW - Date.parse(films[k].at) > 200 * DAY) delete films[k];
const have = [...want.keys()].filter((k) => films[k]?.k).length;
console.log(`Trailers: ${asked} films asked (${due.length} due), ${found} trailers; ${have} of ${want.size} films have one`);
await fs.mkdir(P("data"), { recursive: true });
await fs.writeFile(P("data", "trailers.json"), JSON.stringify({ v: 1, updatedAt: new Date(NOW).toISOString(), films }) + "\n");
