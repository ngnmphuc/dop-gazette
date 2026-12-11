// DoP profiles (12 Dec 2026): filmography, awards won and nominations of the Watchlist cinematographers, as plain
// text (data/dop-profiles.json, scripts/fetch-dop-profiles.mjs). Pure helpers: IMDb dataset lines, Wikidata SPARQL
// texts and rows, Wikipedia filmography / awards tables, TMDB credits, award-name normalisation and the merges.
// Nothing here is invented: a credit, a year, a win or a nomination is kept only as a source states it.
import { parseTable, tableGrid, clean } from "./wikitext.mjs";

export const UA = "TheDoPGazette/1.0 (https://ngnmphuc.github.io/dop-gazette/)";
const lit = (s) => '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';

// ---------- keys ----------
const fold = (s) => String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Title key: accents, punctuation and a leading article dropped ("The Assassination of …" = "assassination of …") */
export function titleKey(t) {
  return fold(t).replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^(the|a|an|le|la|les|el|il|der|die|das) /, "");
}
const year = (v) => { const m = String(v ?? "").match(/\b(18[89]\d|19\d\d|20\d\d)\b/); return m ? +m[1] : null; };
export { year as yearOf };
// Footnote marks and stray symbols at the end of a title cell ("Skyfall †", "Dune[a]")
export const tidy = (t) => String(t ?? "").replace(/\[(?:[a-z]|\d{1,2}|note \d+|nb \d+)\]/gi, "").replace(/[\s*†‡§¤#^]+$/u, "").replace(/\s+/g, " ").trim();

// ---------- IMDb non-commercial datasets (streamed, never stored) ----------
export const IMDB_TYPES = new Set(["movie", "tvMovie", "tvMiniSeries", "tvSeries", "short"]);
/** title.principals line → [tconst, nconst] when the credit is "cinematographer" and the person is wanted */
export function principalsHit(line, want) {
  if (line.indexOf("\tcinematographer\t") < 0) return null;
  const c = line.split("\t");
  return c[3] === "cinematographer" && want.has(c[2]) ? [c[0], c[2]] : null;
}
/** title.episode line → [episode tconst, parent tconst] when the episode is wanted */
export function episodeHit(line, want) {
  const t = line.slice(0, line.indexOf("\t"));
  if (!want.has(t)) return null;
  const c = line.split("\t");
  return /^tt\d+$/.test(c[1]) ? [c[0], c[1]] : null;
}
/** title.basics line → {tconst, type, title, year} for a wanted title of a kept type (adult titles left out) */
export function basicsHit(line, want) {
  const t = line.slice(0, line.indexOf("\t"));
  if (!want.has(t)) return null;
  const c = line.split("\t");
  if (c[4] === "1") return null;
  return { tconst: c[0], type: c[1], title: c[2], year: /^\d{4}$/.test(c[5]) ? +c[5] : null };
}
/** name.basics line → {nconst, key} when the person lists cinematographer among their professions */
export function nameHit(line, wantKeys) {
  if (line.indexOf("cinematographer") < 0) return null;
  const c = line.split("\t");
  if (!/(^|,)cinematographer(,|$)/.test(c[4] || "")) return null;
  const key = personKey(c[1]);
  return wantKeys.has(key) ? { nconst: c[0], key } : null;
}
export const personKey = (n) => fold(n).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** IMDb credits → film rows: episodes rolled up to their series, kept types only, one row per title */
export function imdbFilms(tconsts, parentOf, basics) {
  const out = new Map();
  for (const t of tconsts) {
    const id = parentOf.get(t) || t, b = basics.get(id);
    if (!b || !IMDB_TYPES.has(b.type) || out.has(id)) continue;
    out.set(id, { t: b.title, y: b.year, tt: id, ty: b.type, src: "i" });
  }
  return [...out.values()];
}

// ---------- Wikidata ----------
/** Items → their English Wikipedia article, IMDb (P345) and TMDB person (P4985) ids */
export function infoQuery(qids) {
  return `SELECT ?p ?article ?imdb ?tmdb WHERE {
  VALUES ?p { ${qids.map((q) => "wd:" + q).join(" ")} }
  OPTIONAL { ?article schema:about ?p ; schema:isPartOf <https://en.wikipedia.org/> }
  OPTIONAL { ?p wdt:P345 ?imdb }
  OPTIONAL { ?p wdt:P4985 ?tmdb }
}`;
}
export function infoRows(json) {
  const out = {};
  for (const b of rows(json)) {
    const q = qid(b.p); if (!q) continue;
    const o = (out[q] = out[q] || { wp: null, imdb: null, tmdb: null });
    if (!o.wp && b.article) o.wp = decodeURIComponent(b.article.value.split("/wiki/")[1] || "").replace(/_/g, " ") || null;
    if (!o.imdb && b.imdb && /^nm\d+$/.test(b.imdb.value)) o.imdb = b.imdb.value;
    if (!o.tmdb && b.tmdb && /^\d+$/.test(b.tmdb.value)) o.tmdb = b.tmdb.value;
  }
  return out;
}
// Works with this person as director of photography (P344); an episode counts as its series (P179)
const EPISODE = new Set(["Q21191270", "Q1983062"]);
const NOT_FILM = new Set(["Q193977", "Q37038", "Q7889", "Q482994", "Q134556", "Q105543609"]); // music video, advert, video game, album, single, musical work
export function filmsQuery(qids) {
  return `SELECT ?dop ?film ?filmLabel ?date ?type ?imdb ?series ?seriesLabel ?sdate ?simdb WHERE {
  VALUES ?dop { ${qids.map((q) => "wd:" + q).join(" ")} }
  ?film wdt:P344 ?dop .
  OPTIONAL { ?film wdt:P577 ?date }
  OPTIONAL { ?film wdt:P31 ?type }
  OPTIONAL { ?film wdt:P345 ?imdb }
  OPTIONAL { ?film wdt:P179 ?series . OPTIONAL { ?series wdt:P580 ?sdate } OPTIONAL { ?series wdt:P345 ?simdb } }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,fr,es,it,de,pt,ja,ko,zh" . }
}`;
}
/** → {qid: [{t, y, tt, src:"d"}]} */
export function filmsRows(json) {
  const by = new Map();
  for (const b of rows(json)) {
    const q = qid(b.dop), f = qid(b.film); if (!q || !f) continue;
    const k = q + "|" + f;
    const r = by.get(k) || { q, t: label(b.filmLabel), y: null, tt: null, types: new Set(), series: null };
    const y = b.date ? year(b.date.value) : null;
    if (y && (!r.y || y < r.y)) r.y = y;
    if (b.type) r.types.add(qid(b.type));
    if (!r.tt && b.imdb && /^tt\d+$/.test(b.imdb.value)) r.tt = b.imdb.value;
    if (b.series && label(b.seriesLabel)) {
      const sy = b.sdate ? year(b.sdate.value) : null;
      r.series = r.series || { t: label(b.seriesLabel), y: sy, tt: b.simdb && /^tt\d+$/.test(b.simdb.value) ? b.simdb.value : null };
      if (sy && (!r.series.y || sy < r.series.y)) r.series.y = sy;
    }
    by.set(k, r);
  }
  const out = {};
  for (const r of by.values()) {
    if ([...r.types].some((t) => NOT_FILM.has(t))) continue;
    const ep = [...r.types].some((t) => EPISODE.has(t));
    const row = ep ? (r.series ? { t: r.series.t, y: r.series.y, tt: r.series.tt } : null) : { t: r.t, y: r.y, tt: r.tt };
    if (!row || !row.t) continue;
    (out[r.q] = out[r.q] || []).push({ ...row, src: "d" });
  }
  return out;
}
/** Awards received (P166) and nominations (P1411) with the work (P1686) and the date (P585) */
export function awardsQuery(qids) {
  return `SELECT ?dop ?kind ?award ?awardLabel ?workLabel ?date WHERE {
  VALUES ?dop { ${qids.map((q) => "wd:" + q).join(" ")} }
  { ?dop p:P166 ?st . ?st ps:P166 ?award . BIND("w" AS ?kind) } UNION { ?dop p:P1411 ?st . ?st ps:P1411 ?award . BIND("m" AS ?kind) }
  OPTIONAL { ?st pq:P1686 ?work }
  OPTIONAL { ?st pq:P585 ?date }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" . }
}`;
}
// State honours, degrees and memberships are not film awards
const NOT_AWARD = /\b(order of|knight|dame|commander|officer of|chevalier|legion of honou?r|honorary (doctor|degree|fellow)|doctor honoris|fellow(ship)? of the|member of|star on the|medal of (arts|merit) of|cross of merit|national order|state prize of the ussr|people's artist|honou?red artist|merited artist)\b/i;
const FILM_AWARD = /award|prize|medal|lion|bear|palm|palme|frog|goya|c[eé]sar|bafta|oscar|emmy|camerimage|guild|society|critics|festival|film|cinema|golden|silver|bronze|globe|spirit|gotham|satellite|saturn|nika|lola|david di donatello|nastro|robert|bodil|guldbagge|amanda|jussi|horse|rooster|dragon|blue|grand bell|hundred flowers|asian|ariel|condor|kikito|india|filmfare|zee|iifa|national film/i;
export function awardsRows(json) {
  const out = {};
  for (const b of rows(json)) {
    const q = qid(b.dop), a = label(b.awardLabel); if (!q || !a) continue;
    if (NOT_AWARD.test(a) || !FILM_AWARD.test(a)) continue;
    (out[q] = out[q] || []).push({ a: awardFromLabel(a), f: label(b.workLabel) || null, y: b.date ? year(b.date.value) : null, won: b.kind.value === "w", src: "d" });
  }
  return out;
}
function rows(json) { return (json && json.results && json.results.bindings) || []; }
function qid(b) { const q = b && b.value && b.value.split("/").pop(); return /^Q\d+$/.test(q || "") ? q : null; }
function label(b) { const v = b && b.value; return v && !/^Q\d+$/.test(v) ? v : ""; }

// ---------- award names ----------
const ORGS = [
  [/^(the )?(academy awards?|oscars?|annual academy awards?)$/i, "Academy Awards"],
  [/^(bafta( film)?( awards?)?|british academy (film )?awards?|british academy of film and television arts( awards?)?)$/i, "BAFTA Awards"],
  [/^(bafta tv( awards?)?|british academy television (craft )?awards?|bafta television( craft)?( awards?)?)$/i, "BAFTA TV Awards"],
  [/^(asc( awards?)?|american society of cinematographers( awards?)?)$/i, "ASC Awards"],
  [/^(bsc( awards?)?|british society of cinematographers( awards?)?)$/i, "BSC Awards"],
  [/^(csc( awards?)?|canadian society of cinematographers( awards?)?)$/i, "CSC Awards"],
  [/^(acs( awards?)?|australian cinematographers society( awards?)?)$/i, "ACS Awards"],
  [/camerimage/i, "Camerimage"],
  [/^(film )?independent spirit awards?$/i, "Independent Spirit Awards"],
  [/^critics'? choice( movie| television| tv)? awards?$/i, "Critics' Choice Awards"],
  [/^primetime( creative arts)? emmy awards?$/i, "Primetime Emmy Awards"],
  [/^emmy awards?$/i, "Emmy Awards"],
  [/^golden globe awards?$/i, "Golden Globe Awards"],
  [/^(european film awards?|efa)$/i, "European Film Awards"],
  [/^c[eé]sar awards?$/i, "César Awards"],
  [/^goya awards?$/i, "Goya Awards"],
  [/^satellite awards?$/i, "Satellite Awards"],
  [/^gotham( independent film)? awards?$/i, "Gotham Awards"],
  [/^venice (international )?film festival$/i, "Venice Film Festival"],
  [/^cannes film festival$/i, "Cannes Film Festival"],
  [/^berlin (international )?film festival|^berlinale$/i, "Berlin International Film Festival"],
  [/^golden horse awards?$/i, "Golden Horse Awards"],
  [/^hong kong film awards?$/i, "Hong Kong Film Awards"],
  [/^asian film awards?$/i, "Asian Film Awards"],
  [/^national society of film critics( awards?)?$/i, "National Society of Film Critics"],
  [/^new york film critics circle( awards?)?$/i, "New York Film Critics Circle"],
  [/^los angeles film critics association( awards?)?$/i, "Los Angeles Film Critics Association"],
];
export function normOrg(o) {
  const s = tidy(clean(o)).replace(/^\d+(st|nd|rd|th)\s+/i, "").replace(/\s+\d{4}$/, "").replace(/^\d{4}\s+/, "").trim();
  for (const [re, v] of ORGS) if (re.test(s)) return v;
  return s;
}
/** "Academy Award for Best Cinematography" → "Academy Awards – Best Cinematography" */
export function awardFromLabel(l) {
  const s = tidy(l), m = s.match(/^(.+?)\s+for\s+(.+)$/i);
  return m ? normAward(m[1], m[2]) : normAward(s, "");
}
export function normAward(org, cat) {
  const o = normOrg(org), c = tidy(clean(cat)).replace(/^(award for|for)\s+/i, "");
  return c && fold(c) !== fold(o) ? o + " – " + c.charAt(0).toUpperCase() + c.slice(1) : o;
}
const awardWords = (a) => new Set(fold(a).replace(/\b(the|for|in|of|a|an|and|award|awards|achievement|outstanding|best)\b/g, " ").split(/[^\p{L}\p{N}]+/u).filter(Boolean));
function sameAward(x, y) {
  const ox = fold(x.split(" – ")[0]), oy = fold(y.split(" – ")[0]);
  if (ox !== oy) return false;
  const a = awardWords(x), b = awardWords(y);
  if (!a.size || !b.size) return a.size === b.size;
  let n = 0; for (const w of a) if (b.has(w)) n++;
  return n / Math.min(a.size, b.size) >= 0.6;
}

// ---------- Wikipedia ----------
/** Wikitext → [{level, title, body}] (body: the text under the heading, up to the next heading of any level) */
export function sections(wt) {
  const s = String(wt ?? ""), hs = [...s.matchAll(/^(={2,6})\s*(.+?)\s*\1\s*$/gm)], out = [{ level: 1, title: "", body: s.slice(0, hs.length ? hs[0].index : s.length) }];
  hs.forEach((h, i) => out.push({ level: h[1].length, title: clean(h[2]), body: s.slice(h.index + h[0].length, i + 1 < hs.length ? hs[i + 1].index : s.length) }));
  return out;
}
// A section and its sub-sections, each with the titles above it (path)
function under(secs, re) {
  const out = [];
  for (let i = 0; i < secs.length; i++) {
    if (!re.test(secs[i].title)) continue;
    const lv = secs[i].level, path = [secs[i].title];
    out.push({ path: path.slice(), body: secs[i].body });
    for (let j = i + 1; j < secs.length && secs[j].level > lv; j++) {
      path.length = secs[j].level - lv; path[secs[j].level - lv] = secs[j].title;
      out.push({ path: path.filter(Boolean), body: secs[j].body });
    }
    break;
  }
  return out;
}
const FILMO = /^(selected |partial )?(filmography|films?|works|credits|cinematography)$|filmography/i;
// Sub-sections that are not the person's credits as director of photography
const OTHER_ROLE = /\b(as (a |an )?)?(director|directing|directed|producer|writer|screenwriter|actor|actress|acting|editor|camera operator|operator|second unit|additional photography|music videos?|commercials?|adverts?|advertisements?|video games?|exhibitions?|bibliography|books?|publications?)\b/i;
const IS_DOP = /cinematograph|director of photography|\bdop\b|\bdp\b/i;
const YES = /\{\{\s*(yes|y|ya|tick|check|done|✓)\b|✓|✔|^\s*(yes|x)\s*$/i;
function tables(body) {
  const out = []; let s = String(body);
  for (let i = s.search(/^[ \t]*\{\|/m); i > -1; ) {
    const rest = s.slice(i), rws = parseTable(rest); if (rws) out.push(rws);
    const end = rest.search(/^[ \t]*\|\}/m); if (end < 0) break;
    s = rest.slice(end + 2); i = s.search(/^[ \t]*\{\|/m);
  }
  return out;
}
/** The person's filmography as director of photography: [{t, y, src:"p"}] from tables and bulleted lists */
export function wikiFilmography(wt) {
  const out = [];
  for (const sec of under(sections(wt), FILMO)) {
    const sub = sec.path.slice(1).join(" "), title = sec.path.join(" ");
    if (sub && OTHER_ROLE.test(sub) && !IS_DOP.test(sub)) continue;
    if (/music video|commercial|advert/i.test(title)) continue;
    for (const rws of tables(sec.body)) {
      const g = tableGrid(rws); if (!g) continue;
      const find = (re) => g.header.findIndex((h) => re.test(h));
      const yi = find(/^(year|released?|date)/), ti0 = find(/^(title|film|films|show|series|programme|program|production|project|work)/);
      const ti = ti0 > -1 ? ti0 : g.header.findIndex((h, k) => k !== yi);
      const ci = find(/^(cinematograph|director of photography|dop$|dp$)/), di = find(/^director/);
      const ri = find(/^(role|credit|credited as|position|job)/), ni = find(/^(notes?|remarks?)/);
      g.grid.forEach((row) => {
        const tc = row[ti]; if (!tc || tc.head || tc.colspan >= Math.max(2, g.header.length - 1)) return;
        // Credit flag columns (Director | Cinematographer with ✓): only the rows ticked as cinematographer
        if (ci > -1 && di > -1) { const c = row[ci]; if (!c || !YES.test(c.text)) return; }
        if (ri > -1 && row[ri]) { const r = clean(row[ri].text); if (r && (!IS_DOP.test(r) || /additional|second unit|operator|assistant/i.test(r))) return; }
        if (ni > -1 && row[ni] && /^(additional photography|second unit( photography| cinematograph(er|y))?|camera operator|uncredited)\s*$/i.test(clean(row[ni].text))) return;
        const t = tidy(clean(tc.text).replace(/\s*\((?:TV series|TV film|TV movie|miniseries|short( film)?|documentary|segments?: [^)]*|uncredited)\)\s*$/i, ""));
        if (!t || t.length > 140 || /^(tba|tbd|—|–|-)$/i.test(t)) return;
        out.push({ t, y: yi > -1 && row[yi] ? year(clean(row[yi].text)) : null, src: "p" });
      });
    }
    // Bulleted lists: "* ''[[Film]]'' (1999)", "* 1999 – ''Film''", or years as ";1999" lines above the bullets
    let ctx = null;
    for (const raw of sec.body.replace(/^[ \t]*\{\|[\s\S]*?^[ \t]*\|\}/gm, "").split("\n")) {
      const yl = raw.match(/^\s*(?:;|'''|=+)\s*((?:18|19|20)\d\d)\b/); if (yl) { ctx = +yl[1]; continue; }
      const m = raw.match(/^\s*[*#]+\s*(.*)$/); if (!m) continue;
      const line = m[1];
      if (/\(\s*(as |also )?(director|co-director|producer|writer|actor|second unit|additional photography|camera operator|operator)\s*\)/i.test(line)) continue;
      const it = line.replace(/'''(?!')/g, "").match(/''(?!')(.+?)''(?!')/); if (!it) continue;
      const t = tidy(clean(it[1])); if (!t || t.length > 140) continue;
      const py = line.match(/\((?:[^)]*?\b)?((?:18|19|20)\d\d)\b[^)]*\)/), ly = line.match(/^\s*((?:18|19|20)\d\d)\b/);
      out.push({ t, y: py ? +py[1] : ly ? +ly[1] : ctx, src: "p" });
    }
  }
  return out;
}
const AWARDS = /award|honou?r|accolade|recognition|nomination|prize/i;
/** Awards tables: [{a, f, y, won, src:"p"}]; a row whose result is neither won nor nominated is left out.
 *  listPage: the whole page is the awards list ("List of awards and nominations received by …") */
export function wikiAwards(wt, dopName, listPage) {
  const secs = sections(wt), out = [], me = personKey(dopName || "");
  const parts = listPage ? secs.map((s, i) => ({ path: secs.slice(0, i + 1).filter((x, k) => k === i || x.level < s.level).map((x) => x.title).filter(Boolean), body: s.body })) : under(secs, AWARDS);
  for (const sec of parts) {
    if (/^(references|see also|notes|external links|further reading|sources|bibliography)$/i.test(sec.path[sec.path.length - 1] || "")) continue;
    const ctxAward = [...sec.path].reverse().find((p) => !AWARDS.test(p) || /\b(academy|bafta|emmy|asc|bsc|camerimage|globe|spirit|critics|society|festival|c[eé]sar|goya)\b/i.test(p)) || "";
    for (const rws of tables(sec.body)) {
      const g = tableGrid(rws); if (!g) continue;
      const find = (re) => g.header.findIndex((h) => re.test(h));
      const yi = find(/^(year|date)/), ai = find(/^(award|awards|organi[sz]ation|association|festival|ceremony|event|group|presenter)/);
      const ci = find(/^categor/), wi = find(/^(nominated work|nominee|work|film|title|project|recipient|for)/), ri = find(/^(result|outcome|status|won\b)/);
      if (ri < 0) continue; // win or nomination cannot be told apart
      let last = ctxAward;
      g.grid.forEach((row) => {
        const rc = row[ri]; if (!rc) return;
        const raw = rc.text, rt = clean(raw);
        const won = /\{\{\s*(won|win|winner|yes)\b/i.test(raw) || /^(won|winner|win)\b/i.test(rt);
        const nom = /\{\{\s*(nom|nominated|nominee)\b/i.test(raw) || /^(nominated|nominee|nom\.?)\b/i.test(rt);
        if (won === nom) return; // pending, honorary text, both or neither
        const org = ai > -1 && row[ai] ? clean(row[ai].text) : "";
        if (org) last = org;
        const awardOrg = org || ctxAward || last; if (!awardOrg) return;
        let f = wi > -1 && row[wi] ? tidy(clean(row[wi].text)) : "";
        if (f && personKey(f) === me) f = "";
        const y = yi > -1 && row[yi] ? year(clean(row[yi].text)) : ai > -1 && row[ai] ? year(clean(row[ai].text)) : null;
        out.push({ a: normAward(awardOrg, ci > -1 && row[ci] && row[ci] !== row[ai] ? clean(row[ci].text) : ""), f: f || null, y, won, src: "p" });
      });
    }
  }
  return out;
}
export const awardsListTitle = (name) => "List of awards and nominations received by " + name;

// ---------- TMDB (only with a key) ----------
const TMDB_JOBS = new Set(["Director of Photography", "Cinematography", "Cinematographer"]);
/** /person/{id}/combined_credits → [{t, y, src:"t"}] (crew jobs of a director of photography only) */
export function tmdbFilms(json) {
  const out = [];
  for (const c of (json && json.crew) || []) {
    if (!TMDB_JOBS.has(c.job)) continue;
    const t = c.media_type === "tv" ? c.name || c.original_name : c.title || c.original_title;
    if (!t) continue;
    out.push({ t, y: year(c.media_type === "tv" ? c.first_air_date : c.release_date), src: "t" });
  }
  return out;
}

// ---------- merges ----------
const RANK = { i: 0, d: 1, p: 2, t: 3 };
/** Union of the sources: the same IMDb id, else the same title with the year ±1 (or one side without a year).
 *  → [[title, year|null]] newest first (no year last) and the per-source counts */
export function mergeFilms(list) {
  const groups = [];
  const sorted = list.filter((f) => f && f.t).slice().sort((a, b) => RANK[a.src] - RANK[b.src]);
  for (const f of sorted) {
    const k = titleKey(f.t);
    let g = f.tt ? groups.find((x) => x.tt.has(f.tt)) : null;
    if (!g) g = groups.find((x) => x.keys.has(k) && (f.y == null || x.y == null || Math.abs(x.y - f.y) <= 1) && !(f.tt && x.tt.size && !x.tt.has(f.tt)));
    if (!g) { g = { t: f.t, y: f.y, keys: new Set(), tt: new Set(), src: new Set(), ty: null, names: {} }; groups.push(g); }
    g.keys.add(k); if (f.tt) g.tt.add(f.tt); g.src.add(f.src); if (!g.ty && f.ty) g.ty = f.ty;
    if (!g.names[f.src]) g.names[f.src] = f.t;
    if (g.y == null && f.y != null) g.y = f.y;
  }
  // The title shown: the English one where a source gives it (Wikidata's English label, then the Wikipedia article),
  // else IMDb's primary title, which is often the original-language title ("Gei wo 1 tian" for "Just 1 Day")
  for (const g of groups) g.t = g.names.d || g.names.p || g.names.i || g.names.t || g.t;
  // Two titles with the same name and year (a film and a series called "The Trip", 2010): the IMDb type tells them
  // apart; with no type to tell, they are one entry
  const LABEL = { tvSeries: " (TV series)", tvMiniSeries: " (miniseries)", tvMovie: " (TV film)", short: " (short)" };
  const dupKey = (g) => titleKey(g.t) + "|" + g.y;
  const n = new Map(); for (const g of groups) n.set(dupKey(g), (n.get(dupKey(g)) || 0) + 1);
  for (const g of groups) if (n.get(dupKey(g)) > 1 && LABEL[g.ty]) g.t += LABEL[g.ty];
  const seen = new Set();
  for (let i = 0; i < groups.length; i++) { const k = dupKey(groups[i]); if (seen.has(k)) { groups.splice(i--, 1); continue; } seen.add(k); }
  groups.sort((a, b) => (b.y ?? -1) - (a.y ?? -1) || a.t.localeCompare(b.t));
  const counts = {}; for (const g of groups) for (const s of g.src) counts[s] = (counts[s] || 0) + 1;
  return { films: groups.map((g) => [g.t, g.y ?? null]), counts };
}
/** Awards: one row per (award, film, year ±1); a win is never also a nomination. → {w, m} tuples, newest first */
export function mergeAwards(list) {
  const fk = (f) => (f ? titleKey(f) : "");
  const same = (x, y) => sameAward(x.a, y.a) && (fk(x.f) === fk(y.f) || !x.f || !y.f) && (x.y == null || y.y == null || Math.abs(x.y - y.y) <= 1);
  const wins = [], noms = [];
  // A "work" that is the honour itself ("Lifetime Achievement Award" in the work column) is no film
  const honour = (r) => r.f && (/\b(award|prize|honou?r|lifetime|career achievement|tribute|medal|fellowship)\b/i.test(r.f) || r.a.toLowerCase().includes(r.f.toLowerCase()));
  list = list.map((r) => (r && honour(r) ? { ...r, f: null } : r));
  const sorted = list.filter((r) => r && r.a).slice().sort((a, b) => RANK[a.src] - RANK[b.src]);
  for (const r of sorted.filter((x) => x.won)) {
    const h = wins.find((x) => same(x, r));
    if (h) { if (!h.f && r.f) h.f = r.f; if (h.y == null && r.y != null) h.y = r.y; } else wins.push({ ...r });
  }
  for (const r of sorted.filter((x) => !x.won)) {
    if (wins.some((x) => same(x, r))) continue;
    const h = noms.find((x) => same(x, r));
    if (h) { if (!h.f && r.f) h.f = r.f; if (h.y == null && r.y != null) h.y = r.y; } else noms.push({ ...r });
  }
  const tup = (L) => L.sort((a, b) => (b.y ?? -1) - (a.y ?? -1) || a.a.localeCompare(b.a)).map((r) => [r.a, r.f || null, r.y ?? null]);
  return { w: tup(wins), m: tup(noms) };
}
/** Never lose earlier data on a failed lookup: union of the new profile with the previous one */
export function unionProfile(prev, next) {
  if (!prev) return next;
  const films = mergeFilms([...next.f.map(([t, y]) => ({ t, y, src: "i" })), ...prev.f.map(([t, y]) => ({ t, y, src: "p" }))]).films;
  const aw = mergeAwards([...next.w.map(([a, f, y]) => ({ a, f, y, won: true, src: "i" })), ...next.m.map(([a, f, y]) => ({ a, f, y, won: false, src: "i" })), ...prev.w.map(([a, f, y]) => ({ a, f, y, won: true, src: "p" })), ...prev.m.map(([a, f, y]) => ({ a, f, y, won: false, src: "p" }))]);
  return { ...next, f: films, w: aw.w, m: aw.m };
}
