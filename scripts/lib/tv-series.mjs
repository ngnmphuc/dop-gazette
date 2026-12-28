// Television series the Gazette follows (data/tv.json): which ones, and what is said of them. Pure functions, used by
// scripts/tv-series.mjs. Tests: tests/test-tv-series.mjs.
import { key, context, seriesIndex, seriesOf, mostWatched, popular, auteurOf } from "../../js/tvcore.js";
import { slug } from "./util.mjs";
import { splitPeople } from "../../js/people.js";

// The prizes that speak for a series: best drama, comedy or limited series, TV movie, directing, cinematography, at the
// awards the whole trade watches. A nomination for stunts, or at a national awards, does not bring a series in.
const TOP_CAT = /(?:drama|comedy|limited|anthology|musical or comedy).{0,40}(?:series|programme|movie)|(?:television|tv).{0,40}(?:series|movie|film)|series.{0,20}(?:drama|comedy)|miniseries|regular series|half-hour series|scripted comedy|single drama|directing|director|cinematograph|photography and lighting|made for tele/i;
const NOT_SCRIPTED = /reality|variety|factual|documentar|nonfiction|news|lifestyle|talk|children|kids|game show|sports?|commercial|music video|entertainment p|daytime|podcast|\bhost|competition|information|short form|stand-?up|animated|act(?:or|ress)|performance|foreign|supporting/i;
const FILM_CAT = /motion picture(?! made)|theatrical|feature film|\bbest (?:picture|director|cinematography|film)$/i;
const TOP_EVENT = new Set(["emmys", "creative-emmys", "bafta-tv", "bafta-tv-craft", "golden-globes", "critics-choice", "asc", "sag", "dga", "wga", "pga", "bsc", "tca", "peabody"]);
export const isTvCategory = (e, a) => TOP_CAT.test(a || "") && !NOT_SCRIPTED.test(a || "") && (e.media === "TV" || !FILM_CAT.test(a || ""));
/** "“In God We Trust” Marcell Rév (HBO)", "Pete Konczal, ASC for \"Isle of Joy\" (Netflix)" → names */
export const cameraNames = (who) => splitPeople(who).slice(0, 6);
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

/* ---------- Wave 2: 2-Stage Lifecycle Gating (6 Curated Gates) ---------- */
export const TV_GATES = ["most_watched", "acclaimed", "auteur", "awards", "festivals", "watchlist_dop"];
export const HARD_REJECT_TV_TYPE = /\b(?:reality|talk\s*show|news|game\s*show|soap|kids|children|variety|panel\s*show|award\s*show|sports?)\b/i;
export const PRESTIGE_ARTHOUSE_NET = /^(?:hbo|hbo\s*max|max|fx|fx\s+on\s+hulu|apple\s*tv\+?|a24|mubi|arte|bbc\s*film|bbc\s*one|bbc\s*two|bbc\s*iplayer|film4|channel\s*4|canal\+)$/i;
export const PRESTIGE_TV_FEST = /\b(?:berlinale\s+series|canneseries|series\s+mania|sundance(?:\s+indie\s+episodic)?|tiff\s+primetime|sxsw|venice\s+series)\b/i;
const GENERIC_DOC_TYPE = /\b(?:documentary|docuseries|factual|nonfiction)\b/i;

/** Hard Rejection Gate (All Stages): Reality, Talk Show, News, Game Show, Soap, Kids, and generic unvetted docs */
export function isHardRejectedShow(show, ctx = {}) {
  const typeText = [show?.type, ...(Array.isArray(show?.g) ? show.g : []), ...(Array.isArray(show?.genres) ? show.genres : [])].filter(Boolean).join(" ");
  if (HARD_REJECT_TV_TYPE.test(typeText)) return true;
  if (GENERIC_DOC_TYPE.test(typeText)) {
    const vetted = Boolean(ctx.seed || ctx.awards || ctx.festivals || ctx.watchlistDop || (ctx.cam || 0) > 0);
    if (!vetted) return true;
  }
  return false;
}

/** Prestige network or studio: only a reason to look at a series before it airs, never a tag (explicitly does NOT auto-pass Netflix/Prime/Hulu on network name alone) */
export function isPrestigeArthouseNetwork(net = "", studios = []) {
  const n = String(net || "").trim();
  if (n && PRESTIGE_ARTHOUSE_NET.test(n)) return true;
  for (const st of Array.isArray(studios) ? studios : []) {
    if (PRESTIGE_ARTHOUSE_NET.test(String(st || "").trim())) return true;
  }
  return false;
}

export function isPrestigeTvFestival(events = []) {
  return (Array.isArray(events) ? events : []).some((ev) => PRESTIGE_TV_FEST.test(String(ev || "")));
}

/**
 * Match Watchlist DoPs using TMDb `/tv/{id}/aggregate_credits` (catches pilot & multi-episode DoPs).
 * Returns array of matched canonical DoP names.
 */
export function matchWatchlistDopsFromAggregateCredits(aggregateCredits, watchlistNames = []) {
  const wl = (Array.isArray(watchlistNames) ? watchlistNames : []).map((x) => (typeof x === "string" ? x : x?.name || "")).filter(Boolean);
  if (!wl.length) return [];
  const crew = Array.isArray(aggregateCredits?.crew) ? aggregateCredits.crew : [];
  const found = [];
  for (const member of crew) {
    const name = String(member?.name || "").trim();
    if (!name) continue;
    const jobs = Array.isArray(member?.jobs) ? member.jobs : (member?.job ? [{ job: member.job }] : []);
    const isDop = jobs.some((j) => /^(?:director of photography|cinematographer)$/i.test(String(j?.job || "").trim()));
    if (!isDop) continue;
    const match = wl.find((w) => samePerson(w, name));
    if (match && !found.some((x) => samePerson(x, match))) found.push(match);
  }
  return found;
}

/** Earliest premiere timestamp (ms) of the current or first season */
function activePremiereMs(series, now = Date.now()) {
  const seasons = Array.isArray(series?.seasons) ? series.seasons.filter((x) => x && x.s) : [];
  if (!seasons.length) return 0;
  const todayIso = new Date(now).toISOString().slice(0, 10);
  const upcoming = seasons.find((x) => x.s > todayIso);
  const current = seasons.filter((x) => x.s <= todayIso).at(-1);
  if (current) return Date.parse(current.s + "T00:00:00Z") || 0;
  return upcoming ? (Date.parse(upcoming.s + "T00:00:00Z") || 0) : 0;
}

/**
 * 2-Stage Lifecycle Gating for TV Series:
 * - Hard Rejection Gate (All Stages)
 * - Stage 1 (Upcoming or < 14 days since premiere): requires >= 1 pre-release signal
 * - Stage 2 (Airing >= 14 days or Ended): evaluates the 6 Curated Gates + Post-Air Quality Prune
 */
export function evaluateTvLifecycle(series, ctx = {}, now = Date.now()) {
  const ir = Number(series?.ir || 0);
  const iv = Number(series?.iv || 0);
  const mc = Number(series?.mc || ctx.mc || 0);
  const anticipatedCount = Number(series?.anticipatedCount || ctx.anticipatedCount || 0);
  const seasons = Array.isArray(series?.seasons) ? series.seasons : [];
  const firstSeasonStart = seasons[0]?.s ? Date.parse(seasons[0].s + "T00:00:00Z") : 0;
  const activeStart = activePremiereMs(series, now);
  const daysSinceFirst = firstSeasonStart ? (now - firstSeasonStart) / 864e5 : -1;
  const daysSinceActive = activeStart ? (now - activeStart) / 864e5 : -1;
  const isReturning = seasons.length > 1 && firstSeasonStart > 0 && daysSinceFirst >= 14;
  const isStage1 = !firstSeasonStart || daysSinceFirst < 14 || (upcomingSeason(seasons, now) && daysSinceActive < 14);

  const hasWatchlistDop = Boolean(ctx.watchlistDop || (Array.isArray(ctx.watchlistDops) && ctx.watchlistDops.length > 0));
  const hasAwards = Boolean(ctx.awards || (ctx.n || 0) > 0 || (ctx.cam || 0) > 0);
  const hasFestivals = Boolean(ctx.festivals || isPrestigeTvFestival(ctx.ev || series?.festivals || []));
  const prestigeNet = isPrestigeArthouseNetwork(series?.net, ctx.studios || series?.studios || []);

  if (isHardRejectedShow(series, { seed: ctx.seed, awards: hasAwards, festivals: hasFestivals, watchlistDop: hasWatchlistDop, cam: ctx.cam })) {
    return { pass: false, stage: isStage1 ? 1 : 2, gates: [], pruned: false, reason: "hard_rejected" };
  }

  // Compute the 6 Curated Gates
  const gates = [];
  if (mostWatched(series, now)) gates.push("most_watched");
  if ((ir >= 8.0 && iv >= 5000) || mc >= 78) gates.push("acclaimed");
  if (auteurOf(series)) gates.push("auteur");
  if (hasAwards) gates.push("awards");
  if (hasFestivals) gates.push("festivals");
  if (hasWatchlistDop) gates.push("watchlist_dop");

  // Stage 1: Upcoming or Newly Aired (< 14 days since premiere)
  if (isStage1 && !isEnded(series)) {
    const signals = [];
    if (anticipatedCount >= 5000) signals.push("anticipated");
    if (isReturning && (ir >= 7.8 || hasAwards)) signals.push("returning_acclaimed");
    if (prestigeNet) signals.push("prestige_network");
    if (gates.includes("auteur")) signals.push("auteur");
    if (hasFestivals) signals.push("festivals");
    if (hasWatchlistDop) signals.push("watchlist_dop");
    if ((ctx.outlets || 0) >= 2 || ctx.hasGazetteCraft) signals.push("press_buzz");

    if (ctx.seed || signals.length > 0) {
      return { pass: true, stage: 1, gates, signals, pruned: false, reason: ctx.seed ? "owner" : signals[0] };
    }
    return { pass: false, stage: 1, gates, signals: [], pruned: false, reason: "no_stage1_signal" };
  }

  // Post-Air Quality Prune (Stage 2): poor reception without Watchlist DoP, Festival, or Award tag
  if (!ctx.seed && ir > 0 && ir < 6.5 && iv >= 1000 && !hasWatchlistDop && !hasFestivals && !hasAwards) {
    return { pass: false, stage: 2, gates: [], pruned: true, reason: "post_air_prune" };
  }

  if (ctx.seed) {
    return { pass: true, stage: 2, gates, pruned: false, reason: "owner" };
  }

  if (gates.length > 0) {
    return { pass: true, stage: 2, gates, pruned: false, reason: gates[0] };
  }
  if (popular(series)) return { pass: true, stage: 2, gates, pruned: false, reason: "popular" };
  return { pass: false, stage: 2, gates: [], pruned: false, reason: "no_stage2_gate" };
}

function upcomingSeason(seasons, now) {
  const todayIso = new Date(now).toISOString().slice(0, 10);
  return seasons.some((x) => x && x.s && x.s > todayIso);
}

function isEnded(series) {
  return String(series?.st || "").toLowerCase() === "ended";
}
