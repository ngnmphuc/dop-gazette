// Television series the Gazette follows (data/tv.json): which ones, and what is said of them. Pure functions, used by
// scripts/tv-series.mjs. Tests: tests/test-tv-series.mjs.
import { key, context, seriesIndex, seriesOf } from "../../js/tvcore.js";
import { slug } from "./util.mjs";

// The prizes that speak for a series: best drama, comedy or limited series, TV movie, directing, cinematography, at the
// awards the whole trade watches. A nomination for stunts, or at a national awards, does not bring a series in.
const TOP_CAT = /(?:drama|comedy|limited|anthology|musical or comedy).{0,40}(?:series|programme|movie)|(?:television|tv).{0,40}(?:series|movie|film)|series.{0,20}(?:drama|comedy)|miniseries|regular series|half-hour series|scripted comedy|single drama|directing|director|cinematograph|photography and lighting|made for tele/i;
const NOT_SCRIPTED = /reality|variety|factual|documentar|nonfiction|news|lifestyle|talk|children|kids|game show|sports?|commercial|music video|entertainment p|daytime|podcast|\bhost|competition|information|short form|stand-?up|animated|act(?:or|ress)|performance|foreign|supporting/i;
const FILM_CAT = /motion picture(?! made)|theatrical|feature film|\bbest (?:picture|director|cinematography|film)$/i;
const TOP_EVENT = new Set(["emmys", "creative-emmys", "bafta-tv", "bafta-tv-craft", "golden-globes", "critics-choice", "asc", "sag", "dga", "wga", "pga", "bsc", "tca", "peabody"]);
export const isTvCategory = (e, a) => TOP_CAT.test(a || "") && !NOT_SCRIPTED.test(a || "") && (e.media === "TV" || !FILM_CAT.test(a || ""));
/** "“In God We Trust” Marcell Rév (HBO)", "Pete Konczal, ASC for \"Isle of Joy\" (Netflix)" → names */
export function cameraNames(who) {
  return String(who || "").replace(/["“][^"”]*["”]/g, " ").replace(/\([^)]*\)/g, " ").replace(/\bfor\s*$/i, " ").replace(/,?\s*:.*$/, " ").replace(/\bEpisode \d+.*$/i, " ")
    .replace(/,\s*(?:ASC|BSC|AFC|CSC|ACS|ISC|AIC|ACO|DFF|NSC|FSF)\b/g, "").split(/\s*(?:,|;|\band\b|&)\s*/).map((n) => n.replace(/\s+/g, " ").trim()).filter((n) => /^\p{Lu}[\p{L}.'’-]+(?: [\p{L}.'’-]+)+$/u.test(n)).slice(0, 4);
}
/** "Peter Konczal" and "Pete Konczal" */
export const samePerson = (a, b) => { const x = key(a).split(" "), y = key(b).split(" "); return key(a) === key(b) || (x.at(-1) === y.at(-1) && x[0].slice(0, 3) === y[0].slice(0, 3)); };
/** Series named in the scripted categories of the last two years' awards: Map key → {t, n, cam, dop, ev} */
export function nominated(fest, now = Date.now()) {
  const m = new Map();
  for (const e of [...(fest.festivals || []), ...(fest.announced || [])]) {
    if (!TOP_EVENT.has(e.id) || now - (Date.parse(e.end || e.start || "") || now) > 540 * 864e5) continue;
    const add = (t, a, cam, who) => {
      const k = key(t); if (!k || !isTvCategory(e, a)) return;
      const r = m.get(k) || { t, n: 0, cam: 0, dop: [], ev: new Set(), seen: new Set() };
      if (!r.seen.has(e.id + e.year + a)) { r.seen.add(e.id + e.year + a); r.n++; if (cam) r.cam++; }
      if (cam) for (const d of cameraNames(who)) if (!r.dop.some((x) => samePerson(x, d))) r.dop.push(d);
      r.ev.add((e.short || e.name) + " " + e.year); m.set(k, r);
    };
    for (const c of e.cats || []) for (const n of c.n || []) add(n.t, c.a, false, "");
    for (const c of e.cine || []) add(c.film, c.a, true, c.who);
  }
  return m;
}
/** Titles in quotation marks that three outlets or more put in a television headline: [{t, outlets}] */
export function reported(stories, index, min, now = Date.now()) {
  const m = new Map();
  for (const x of stories) {
    const title = x.te || x.t || "", at = Date.parse(x.p || x.at || ""); if (!context(title) || !(now - at < 21 * 864e5) || seriesOf(title, index)) continue;
    for (const q of title.matchAll(/[‘“]([^‘’“”]{3,60}?),?[’”](?!\p{L})/gu)) { const k = key(q[1]); if (!/^[\p{Lu}\p{N}]/u.test(q[1])) continue; const r = m.get(k) || { t: q[1].trim(), o: new Set() }; r.o.add(x.s || x.d); m.set(k, r); }
  }
  return [...m.values()].filter((r) => r.o.size >= min).map((r) => ({ t: r.t, outlets: r.o.size }));
}
/** The TVmaze search result that is this series: the same title, scripted, and the year when one is known */
export function pickShow(results, title, year) {
  const L = (results || []).map((r) => r.show || r).filter((s) => s && key(s.name) === key(title) && /^(?:scripted|animation)$/i.test(s.type || ""));
  const y = (s) => Number(String(s.premiered || "").slice(0, 4)) || 0;
  if (year) return L.find((s) => y(s) && Math.abs(y(s) - year) <= 1) || L.find((s) => !y(s)) || null;
  // no year: the newest one, or one not on air yet
  return L.sort((a, b) => (y(b) || 9999) - (y(a) || 9999))[0] || null;
}
const day = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || "") ? s : "");
const https = (u) => (/^https?:\/\//.test(u || "") ? String(u).replace(/^http:/, "https:") : "");
/** One series from its TVmaze record (with embedded seasons and next episode) */
export function toSeries(show, extra = {}) {
  const S = (show._embedded?.seasons || []).filter((s) => s.number > 0).map((s) => ({ n: s.number, s: day(s.premiereDate), e: day(s.endDate), ep: Number(s.episodeOrder) || 0 })).sort((a, b) => a.n - b.n);
  const nx = show._embedded?.nextepisode, y = Number(String(show.premiered || "").slice(0, 4)) || extra.y || 0;
  const limited = extra.limited || (S.length === 1 && show.status === "Ended");
  // An end date equal to the first one of a season still to come, or of one whose length is not known, only means that
  // no later episode is listed yet
  const now = extra.now || Date.now(); for (const s of S) if (s.e && s.e >= new Date(now).toISOString().slice(0, 10) && (!s.ep || s.e === s.s)) s.e = "";
  const o = { k: slug(show.name) + (extra.dupe ? "-" + y : ""), t: show.name, y, end: show.status === "Ended" ? Number(String(show.ended || "").slice(0, 4)) || 0 : 0, st: show.status || "", net: show.network?.name || show.webChannel?.name || "", g: (show.genres || []).slice(0, 4), img: https(show.image?.medium), im: /^tt\d+$/.test(show.externals?.imdb || "") ? show.externals.imdb : "", tvm: show.id, url: https(show.officialSite), fmt: limited ? "limited" : "series", seasons: S };
  if (nx && day(nx.airdate)) o.next = { d: nx.airdate, s: nx.season, e: nx.number };
  return o;
}
/** Is it worth following? why: owner | nominated | camera | acclaimed | press | new, or "" */
export function worthy(s, f, gate, networks, now = Date.now()) {
  if (f.seed) return "owner";
  const r = s.ir || 0, v = s.iv || 0, ok = (g) => g && r >= g.rating && v >= g.votes;
  if (r && v > 1500 && r < 7) return "";
  if (f.animation && !f.cand) return ""; // drawn series: only those on the list
  if (f.cam && ok(gate.camera)) return "camera";
  if (f.n && ok(gate.nominated) && (networks.includes(s.net) || r >= gate.acclaimed.rating - 0.1)) return "nominated";
  if (ok(gate.acclaimed)) return "acclaimed";
  if (f.outlets >= gate.press.outlets && ok(gate.press)) return "press";
  // Not aired yet, or just begun: no rating to go by, so the outlets and the network speak for it
  const first = Date.parse((s.seasons[0] || {}).s || "") || 0;
  if (f.outlets >= gate.new.outlets && networks.includes(s.net) && (!first || now - first < gate.new.days * 864e5) && !(r && v > 1500 && r < gate.press.rating)) return "new";
  return "";
}
export const followed = (config, data) => seriesIndex([...(config.series || []), ...((data && data.series) || [])]);
/** A new list that lost much of the old one is a source failing, not the truth */
export function sane(next, prev, seeds) {
  if (!Array.isArray(next.series) || next.series.length < Math.min(40, seeds * 0.6)) return "only " + (next.series || []).length + " series";
  if (prev && Array.isArray(prev.series) && next.series.length < prev.series.length * 0.7) return next.series.length + " series, " + prev.series.length + " before";
  const seen = new Set();
  for (const s of next.series) { if (!s.k || !s.t || seen.has(s.k)) return "a series without a name, or twice: " + s.k; seen.add(s.k); for (const u of [s.img, s.url]) if (u && !/^https:\/\//.test(u)) return "a link that is not https: " + u; }
  return "";
}
