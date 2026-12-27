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
/** Reverse statements (12 Dec 2026): awards recorded on a film or ceremony item with the cinematographer as a
 *  qualifier — winner (P1346) or nominee (P2453) of an "award received" (P166) / "nominated for" (P1411) statement of
 *  the work, and winner / nominee statements on an award or ceremony item; date from P585 or the ceremony (P805) */
export function awardsReverseQuery(qids) {
  return `SELECT ?dop ?kind ?award ?awardLabel ?workLabel ?date WHERE {
  VALUES ?dop { ${qids.map((q) => "wd:" + q).join(" ")} }
  {
    { ?work p:P166 ?st . ?st ps:P166 ?award . ?st pq:P1346 ?dop . BIND("w" AS ?kind) }
    UNION { ?work p:P1411 ?st . ?st ps:P1411 ?award . ?st pq:P2453 ?dop . BIND("m" AS ?kind) }
    UNION { ?work p:P1411 ?st . ?st ps:P1411 ?award . ?st pq:P1346 ?dop . BIND("w" AS ?kind) }
    OPTIONAL { ?st pq:P585 ?d1 } OPTIONAL { ?st pq:P805 ?cer . ?cer wdt:P585 ?d2 }
    BIND(COALESCE(?d1, ?d2) AS ?date)
    FILTER EXISTS { ?work wdt:P57|wdt:P344|wdt:P577 [] }
  } UNION {
    { ?award p:P1346 ?st . ?st ps:P1346 ?dop . BIND("w" AS ?kind) } UNION { ?award p:P2453 ?st . ?st ps:P2453 ?dop . BIND("m" AS ?kind) }
    OPTIONAL { ?st pq:P1686 ?work . FILTER EXISTS { ?work wdt:P57|wdt:P344|wdt:P577 [] } } OPTIONAL { ?st pq:P585 ?d3 } OPTIONAL { ?award wdt:P585 ?d4 }
    BIND(COALESCE(?d3, ?d4) AS ?date)
  }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" . }
}`;
}
/** Wikipedia articles of the cinematographers in other languages (sitelinks), for the native-language fallback */
export const NATIVE_WIKIS = ["zh", "ja", "ko", "fr", "it", "es", "de", "pt", "ru", "pl", "nl", "sv", "da", "fi", "no", "cs", "hu", "ro", "tr", "uk", "th", "hi", "ar"];
export function sitelinksQuery(qids) {
  return `SELECT ?dop ?lang ?title WHERE {
  VALUES ?dop { ${qids.map((q) => "wd:" + q).join(" ")} }
  ?a schema:about ?dop ; schema:isPartOf ?w ; schema:name ?title . ?w wikibase:wikiGroup "wikipedia" .
  BIND(REPLACE(STR(?w), "^https://([a-z-]+)\\\\.wikipedia\\\\.org/$", "$1") AS ?lang)
  FILTER(?lang IN (${NATIVE_WIKIS.map((l) => '"' + l + '"').join(", ")}))
}`;
}
export function sitelinksRows(json) {
  const out = {};
  for (const b of rows(json)) { const q = qid(b.dop), l = b.lang && b.lang.value, t = b.title && b.title.value; if (q && l && t) (out[q] = out[q] || {})[l] = t; }
  return out;
}
// State honours, degrees and memberships are not film awards
const NOT_AWARD = /\b(order of|knight|dame|commander|officer of|chevalier|legion of honou?r|honorary (doctor|degree|fellow)|doctor honoris|fellow(ship)? of the|member of|star on the|medal of (arts|merit) of|cross of merit|national order|state prize of the ussr|people's artist|honou?red artist|merited artist)\b/i;
const FILM_AWARD = /award|prize|medal|lion|bear|palm|palme|frog|goya|c[eé]sar|bafta|oscar|emmy|camerimage|guild|society|critics|festival|film|cinema|golden|silver|bronze|globe|spirit|gotham|satellite|saturn|nika|lola|david di donatello|nastro|robert|bodil|guldbagge|amanda|jussi|horse|rooster|dragon|blue|grand bell|hundred flowers|asian|ariel|condor|kikito|india|filmfare|zee|iifa|national film|osella|vulcain|ang[ée]nieux|camera 300|manaki|imago|orły|orly|eagle|tribute|lifetime|honou?rary|nsfc|nyfcc|lafca|bsfc|cfca|tfca|cinematograph/i;
export function awardsRows(json) {
  const out = {};
  for (const b of rows(json)) {
    const q = qid(b.dop), a = label(b.awardLabel); if (!q || !a) continue;
    if (NOT_AWARD.test(a) || !FILM_AWARD.test(a)) continue;
    const r = { a: awardFromLabel(a), f: label(b.workLabel) || null, y: b.date ? year(b.date.value) : null, won: b.kind.value === "w", src: "d" };
    if (r.won && HONORARY.test(a)) r.hon = true;
    (out[q] = out[q] || []).push(r);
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
  [/^(boston society of film critics|bsfc)( awards?)?$/i, "Boston Society of Film Critics"],
  [/^(chicago film critics association|cfca)( awards?)?$/i, "Chicago Film Critics Association"],
  [/^(toronto film critics association|tfca)( awards?)?$/i, "Toronto Film Critics Association"],
  [/^(afc( awards?)?|association fran[cç]aise des directeurs de la photographie)/i, "AFC"],
  [/^imago( awards?)?$|^international federation of cinematographers/i, "IMAGO Awards"],
  [/^(premi )?david di donatello( awards?)?$/i, "David di Donatello"],
  [/^(german film awards?|deutscher filmpreis|lola)$/i, "German Film Awards"],
  [/^(polish film awards?|eagles?|orły|orly)( awards?)?$/i, "Polish Film Awards"],
  [/^(manaki brothers|camera 300)/i, "Manaki Brothers Film Festival"],
  [/^sundance( film festival)?$/i, "Sundance Film Festival"],
  [/^san sebasti[aá]n (international )?film festival$/i, "San Sebastián Film Festival"],
  [/^locarno (international )?film festival$/i, "Locarno Film Festival"],
  [/^(international film festival rotterdam|iffr|rotterdam (international )?film festival)$/i, "International Film Festival Rotterdam"],
  [/^(british independent film awards?|bifa)$/i, "British Independent Film Awards"],
  [/^blue dragon film awards?$/i, "Blue Dragon Film Awards"],
  [/^(japan academy (film )?prizes?|japan academy awards?)$/i, "Japan Academy Film Prize"],
  [/^(金馬獎|金马奖|台北金馬影展)|^golden horse film festival( and awards)?$/i, "Golden Horse Awards"],
  [/^(香港電影金像獎|香港电影金像奖)/, "Hong Kong Film Awards"],
  [/^(亞洲電影大獎|亚洲电影大奖)/, "Asian Film Awards"],
  [/^(坎城|康城|戛納|戛纳)(國際)?(影展|電影節|电影节)|^festival de cannes$/i, "Cannes Film Festival"],
  [/^柏林(國際)?(影展|電影節|电影节)/, "Berlin International Film Festival"],
  [/^威尼斯(國際)?(影展|電影節|电影节)|^mostra/i, "Venice Film Festival"],
  [/^日本アカデミー賞/, "Japan Academy Film Prize"],
  [/^청룡영화상/, "Blue Dragon Film Awards"],
  [/^대종상/, "Grand Bell Awards"],
  [/^(premios? )?goya$/i, "Goya Awards"],
  [/^(prix |les )?c[ée]sars?( du cinéma)?$/i, "César Awards"],
];
export function normOrg(o) {
  const s = tidy(clean(o)).replace(/^\d+(st|nd|rd|th)\s+/i, "").replace(/\s+\d{4}$/, "").replace(/^\d{4}\s+/, "").trim();
  for (const [re, v] of ORGS) if (re.test(s)) return v;
  return s;
}
/** "Academy Award for Best Cinematography" → "Academy Awards – Best Cinematography" */
export function awardFromLabel(l) {
  const s = tidy(l), m = s.match(/^(.+?)\s+for\s+(.+)$/i);
  if (m) return normAward(m[1], m[2]);
  // "Camerimage Lifetime Achievement Award", "Cannes Film Festival Technical Grand Prize": a known organisation's
  // name first, the prize after it
  const w = s.split(/\s+/);
  for (let k = w.length - 1; k >= 1; k--) { const o = w.slice(0, k).join(" "), rest = w.slice(k).join(" "); if (KNOWN_ORG.has(normOrgExact(o))) return normAward(o, /^(awards?|prizes?|film awards?)$/i.test(rest) ? "" : rest); }
  return normAward(s, "");
}
const KNOWN_ORG = new Set(ORGS.map(([, v]) => v));
function normOrgExact(o) { const t = tidy(clean(o)).trim(); for (const [re, v] of ORGS) if (re.test(t) && (re.source.startsWith("^") || fold(t) === fold(v))) return v; return ""; }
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
// Awards sections, in English and in the native-language fallbacks (zh, ja, ko, fr, it, es, de, pl, sv, da)
const AWARDS = /award|honou?r|accolade|recognition|nomination|prize|獎|奖|榮譽|荣誉|受賞|수상|賞|distinction|récompense|prix|premi|riconosciment|galardon|auszeichnung|preis|nagrod|wyróżnien|utmärkelse|pris\b|hædersbevisning/i;
// Win / nomination / honorary, by template or word (the native-language words too)
const WON_RE = /\{\{\s*(won|win|winner|yes|award)\b|^(won|winner|win|recipient|received|awarded|laureate|獲獎|获奖|得獎|得奖|獲得|获得|lauréate?|gagnante?|vincitore|vincitrice|vinto|ganadora?|wygrana|laureat(ka)?|受賞|수상|vinnare|vinder|gewonnen|preisträger(in)?)/i;
const NOM_RE = /\{\{\s*(nom|nominated|nominee)\b|^(nominated|nominee|nom\.?|nomination|提名|入圍|入围|nommée?|candidatura|candidat[oa]|nominad[oa]|nominacja|nominowan[ya]|ノミネート|후보|nominerad|nomineret|nominiert)/i;
const HON_RE = /\{\{\s*(honorary|honored|honoured)\b|^(honorary|honou?red|lifetime|tribute|special (award|prize|mention))\b/i;
export const HONORARY = /\b(lifetime achievement|career achievement|honorary|honou?rary|tribute|special achievement|outstanding contribution|international achievement|legend award|life ?time award)\b|終身成就|终身成就|特別貢獻|特别贡献|功労賞|공로상/i;
/** "w" (won), "m" (nominated), "h" (honorary / lifetime) or null, from a result cell or a bullet line */
export function resultOf(raw) {
  const r = String(raw ?? ""), t = clean(r);
  if (HON_RE.test(r) || HON_RE.test(t)) return "h";
  const w = WON_RE.test(r) || WON_RE.test(t), n = NOM_RE.test(r) || NOM_RE.test(t);
  if (w === n) return null;
  return w ? "w" : "m";
}
// A section title that says what its rows are ("Wins", "Nominations", "Awards received")
// "Awards and nominations" is both: no kind of its own
const pathKind = (path) => { const p = path.join(" ").toLowerCase(); if (/(award|accolade|honou?r|win)s?\s+(and|&)\s+nominat|nominat\w*\s+(and|&)\s+(award|win)/.test(p)) return null; return /nominat|提名|ノミネート|후보/.test(p) ? "m" : /\b(wins|won|awards received|honou?rs received)\b|獲獎|获奖|受賞歴/.test(p) ? "w" : /honorary|lifetime|tribute/.test(p) ? "h" : null; };
const SKIP_SEC = /^(references|see also|notes|external links|further reading|sources|bibliography|參考|参考|参考文献|注釋|脚注|出典|각주|références|liens externes|note|bibliografia|referencias|einzelnachweise|literatur|przypisy|referenser|kilder)$/i;
// Titles of the awards sub-pages a section points to: {{Main|List of awards and nominations received by …}}
export function awardsSubpages(wt) {
  const out = new Set();
  for (const sec of under(sections(wt), AWARDS)) for (const m of String(sec.body).matchAll(/\{\{\s*(?:main|further|see also|details)\s*\|([^}]+)\}\}/gi))
    for (const t of m[1].split("|")) { const x = t.trim(); if (x && !/=/.test(x) && /award|accolade|honou?r|nomination/i.test(x)) out.add(x); }
  return [...out];
}
const rec = (a, f, y, kind) => ({ a, f: f || null, y, won: kind !== "m", hon: kind === "h", src: "p" });
const PRIZE_WORD = /award|prize|prix|premio|preis|nagroda|frog|bear|lion|osella|vulcain|golden|silver|bronze|camera|cinematograph|獎|奖|賞|상|festival|oscar|bafta|c[eé]sar|goya|emmy|spirit|critics|society|circle/i;
const ITALIC = new RegExp("''(?!')(.+?)''(?!')");
/** Awards: [{a, f, y, won, hon, src:"p"}] from three formats — tables (rowspan / colspan expanded; result column, or
 *  the section's own kind), bulleted lists, and the awards / notes column of filmography tables.
 *  listPage: the whole page is the awards list ("List of awards and nominations received by …") */
export function wikiAwards(wt, dopName, listPage) {
  const secs = sections(wt), out = [], me = personKey(dopName || "");
  const parts = listPage ? secs.map((s, i) => ({ path: secs.slice(0, i + 1).filter((x, k) => k === i || x.level < s.level).map((x) => x.title).filter(Boolean), body: s.body })) : under(secs, AWARDS);
  for (const sec of parts) {
    if (SKIP_SEC.test(sec.path[sec.path.length - 1] || "")) continue;
    const ctxAward = [...sec.path].reverse().find((p) => !AWARDS.test(p) || /\b(academy|bafta|emmy|asc|bsc|camerimage|globe|spirit|critics|society|festival|c[eé]sar|goya)\b|金馬|金像|電影節|影展/i.test(p)) || "";
    const secKind = pathKind(sec.path);
    // Format A: tables
    for (const rws of tables(sec.body)) {
      const g = tableGrid(rws); if (!g) continue;
      const find = (re) => g.header.findIndex((h) => re.test(h));
      const yi = find(/^(year|date|年|年份|年度|연도|année|anno|año|jahr|rok|år)/);
      const ai = find(/^(award|awards|organi[sz]ation|association|festival|ceremony|event|group|presenter|獎項|奖项|頒獎|颁奖|賞|상|prix|récompense|premio|preis|auszeichnung|nagroda|pris)/);
      const ci = find(/^(categor|類別|类别|部門|부문|catégorie|kategori)/);
      const wi = find(/^(nominated work|nominee|work|film|title|project|recipient|for\b|作品|提名作品|參賽作品|影片|작품|œuvre|oeuvre|opera|película|werk|dzieło|verk|værk)/);
      const ri = find(/^(result|outcome|status|won\b|結果|结果|결과|résultat|risultato|resultado|ergebnis|wynik|resultat)/);
      if (ri < 0 && !secKind) continue; // win or nomination cannot be told apart
      let last = ctxAward;
      g.grid.forEach((row) => {
        let kind = secKind;
        if (ri > -1) { const rc = row[ri]; if (!rc) return; kind = resultOf(rc.text); }
        if (!kind) return; // pending, both or neither
        const org = ai > -1 && row[ai] ? clean(row[ai].text) : "";
        if (org) last = org;
        const awardOrg = org || ctxAward || last; if (!awardOrg) return;
        let f = wi > -1 && row[wi] ? tidy(clean(row[wi].text)) : "";
        if (f && personKey(f) === me) f = "";
        const y = yi > -1 && row[yi] ? year(clean(row[yi].text)) : ai > -1 && row[ai] ? year(clean(row[ai].text)) : null;
        const cat = ci > -1 && row[ci] && row[ci] !== row[ai] ? clean(row[ci].text) : "";
        const a = normAward(awardOrg, cat);
        out.push(rec(a, f, y, kind === "w" && HONORARY.test(a) ? "h" : kind));
      });
    }
    // Format B: bulleted lists ("* 1994 – Golden Horse Award for Best Cinematography – ''Ashes of Time''", "Won",
    // "(nominated)"); a line with no result word takes the section's kind, or counts as won under a plain
    // "Awards" / "Honours" heading
    let yctx = null;
    for (const raw of String(sec.body).replace(/^[ \t]*\{\|[\s\S]*?^[ \t]*\|\}/gm, "").split("\n")) {
      const yl = raw.match(/^\s*(?:;|=+)\s*((?:18|19|20)\d\d)\b/) || raw.match(/^\s*'{3}\s*((?:18|19|20)\d\d)\b/); if (yl) { yctx = +yl[1]; continue; }
      const m = raw.match(/^\s*[*#]+\s*(.*)$/); if (!m) continue;
      const line = m[1];
      const plain = clean(line); if (!plain || plain.length > 400 || !PRIZE_WORD.test(plain)) continue;
      // Runner-up places and mentions are neither a win nor a nomination
      if (/\b(runner[- ]up|2nd place|second place|3rd place|third place|honou?rable mention)\b/i.test(plain)) continue;
      const NOMW = /\bnominat|\bnominee\b|\(nom\.?\)|提名|入圍|入围|ノミネート|후보|nommé|candidat|nominad|nominacja|nominerad|nominiert/i, WONW = /\b(won|winner|wins|received|awarded|recipient)\b|獲獎|获奖|得獎|受賞|수상/i;
      // the kind a line takes when it names no result: the section's, or won under an "Awards" / "Honours" heading
      // ("Awards and nominations" mixes both: a line there with no result word is left out rather than guessed)
      const lineKind = secKind || (sec.path.length && !/nominat/i.test(sec.path.join(" ")) ? "w" : null);
      const it = line.replace(/'{3}(?!')/g, "").match(ITALIC);
      let f = it ? tidy(clean(it[1])) : "";
      if (f && personKey(f) === me) f = "";
      const yy = year(plain) || yctx;
      let body = plain.replace(/\([^)]*\)/g, (x) => (NOMW.test(x) || WONW.test(x) ? " " + x.replace(/[()]/g, "") + " " : " ")).replace(/\b(18|19|20)\d\d\b/g, " ");
      if (f) body = body.split(f).join(" ");
      // Several prizes on one line ("Grand Technical Prize at Cannes, NYFCC Award for Best Cinematographer,
      // Nominated- Chicago …"): each item is one award with its own result word
      const items = body.split(/,\s+(?=(?:nominated|nominee|won|winner)\b|[A-Z])|;\s+/i).map((x) => x.trim()).filter(Boolean);
      const multi = items.length >= 2 && items.filter((x) => /award|prize|prix|premio|preis|nagroda|frog|bear|lion|osella|獎|奖|賞/i.test(x)).length >= 2;
      for (const item of multi ? items : [body]) {
        const kind = NOMW.test(item) ? "m" : WONW.test(item) ? "w" : multi ? lineKind : (NOMW.test(plain) ? "m" : WONW.test(plain) ? "w" : lineKind);
        if (!kind) continue;
        const a0 = item.replace(/\b(won|winner|wins|received|awarded|recipient|nominated|nominee|for the film)\b\s*[:–—-]?/gi, " ").replace(/\s{2,}/g, " ").trim();
        const parts = a0.split(/\s+[–—-]\s+|\s*:\s+|,\s+(?=for\b)|,\s+/).map((x) => x.replace(/^[\s:;,–—-]+|[\s:;,–—-]+$/g, "").replace(/\s+for$/i, "").trim()).filter((x) => x.length >= 4);
        const ai0 = parts.findIndex((x) => PRIZE_WORD.test(x));
        if (ai0 < 0) continue;
        const a = parts[ai0];
        // "Golden Horse Awards: Best Cinematography": the organisation, then its category further on the line
        const cat = parts.slice(ai0 + 1).find((x) => /^(best|outstanding|golden|silver|bronze|grand|technical|special|light|glory|lifetime|career)\b|cinematograph/i.test(x));
        const award = cat && !/cinematograph|\bbest\b|prize|frog|bear|lion/i.test(a) ? normAward(a, cat) : awardFromLabel(a);
        out.push(rec(award, f, yy, kind === "w" && HONORARY.test(award) ? "h" : kind));
      }
    }
  }
  // Format C: the awards / notes column of filmography tables (only explicit "Won …" / "Nominated …" entries)
  if (!listPage) for (const sec of under(secs, FILMO)) for (const rws of tables(sec.body)) {
    const g = tableGrid(rws); if (!g) continue;
    const find = (re) => g.header.findIndex((h) => re.test(h));
    const ni = find(/^(awards?|notes?|accolades|recognition|remarks?|honou?rs)/); if (ni < 0) continue;
    const yi = find(/^(year|released?|date)/), ti0 = find(/^(title|film|films|show|series|programme|program|production|project|work)/);
    const ti = ti0 > -1 ? ti0 : g.header.findIndex((h, k) => k !== yi && k !== ni);
    g.grid.forEach((row) => {
      const cell = row[ni]; if (!cell || cell === row[ti]) return;
      const f = row[ti] ? tidy(clean(row[ti].text)) : "", y = yi > -1 && row[yi] ? year(clean(row[yi].text)) : null;
      for (const seg of String(cell.text).split(/<br\s*\/?>|\n|;|•/i)) {
        const t = clean(seg); if (!t) continue;
        const m1 = t.match(/^(won|winner|nominated|nominee)\s*[:–—-]?\s*(.+)$/i), m2 = !m1 && t.match(/^(.+?)\s*\((won|winner|nominated|nominee)\)$/i);
        if (!m1 && !m2) continue;
        const word = m1 ? m1[1] : m2[2], what = m1 ? m1[2] : m2[1];
        if (!PRIZE_WORD.test(what)) continue;
        out.push(rec(awardFromLabel(what), f || null, y, /nominat/i.test(word) ? "m" : "w"));
      }
    });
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
/** An article's name without what sets it apart on Wikipedia: "Fatherland (2026 film)" → Fatherland, "The Bear (TV series)"
 *  → The Bear with the type kept → {t, ty} */
const APART = /\s*\(((?:(?:18|19|20)\d\d\s+)?(?:[\p{L}-]+\s+){0,2}?)(film|movie|TV series|television series|miniseries|TV film|television film|short film|short)\)$/iu;
export function plainTitle(t) {
  const m = APART.exec(String(t ?? "")); if (!m || !m.index) return { t, ty: null };
  const w = m[2].toLowerCase();
  return { t: t.slice(0, m.index), ty: /^(tv|television) series$/.test(w) ? "tvSeries" : w === "miniseries" ? "tvMiniSeries" : /^(tv|television) film$/.test(w) ? "tvMovie" : /^short/.test(w) ? "short" : null };
}
/** Pictures and directors are kept under "title|year": the key follows its film when the title or year was corrected,
 *  and goes when the film did */
export function rekey(films, map) {
  const out = {}, id = (f) => f[0] + "|" + (f[1] || ""), exact = new Set(films.map(id));
  for (const [k, v] of Object.entries(map || {})) if (exact.has(k)) out[k] = v;
  for (const [k, v] of Object.entries(map || {})) {
    if (exact.has(k)) continue;
    const at = k.lastIndexOf("|"), key = titleKey(plainTitle(k.slice(0, at)).t), y = +k.slice(at + 1) || null;
    const L = films.filter((f) => titleKey(f[0]) === key && (!y || !f[1] || Math.abs(y - f[1]) <= 1));
    if (L.length === 1 && !out[id(L[0])]) out[id(L[0])] = v;
  }
  return out;
}
export function mergeFilms(list) {
  const groups = [];
  list = list.filter((f) => f && f.t).map((f) => { const p = plainTitle(f.t); return p.t === f.t ? f : { ...f, t: p.t, ty: f.ty || p.ty, labelled: p.ty }; });
  const sorted = list.slice().sort((a, b) => RANK[a.src] - RANK[b.src]);
  for (const f of sorted) {
    const k = titleKey(f.t);
    let g = f.tt ? groups.find((x) => x.tt.has(f.tt)) : null;
    if (!g) g = groups.find((x) => x.keys.has(k) && (f.y == null || x.y == null || Math.abs(x.y - f.y) <= 1) && !(f.tt && x.tt.size && !x.tt.has(f.tt)) && !(f.labelled && x.names[f.src] && x.ty !== f.labelled));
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
/** Awards: one row per (award, film, year ±1); a win is never also a nomination; honorary / lifetime awards apart.
 *  Distinct awards of one film and year stay distinct (an Oscar and an ASC Award for the same film are two rows).
 *  → {w, m, h} tuples, newest first */
export function mergeAwards(list) {
  const fk = (f) => (f ? titleKey(f) : "");
  const same = (x, y) => sameAward(x.a, y.a) && (fk(x.f) === fk(y.f) || !x.f || !y.f) && (x.y == null || y.y == null || Math.abs(x.y - y.y) <= 1);
  const wins = [], noms = [], hons = [];
  // A "work" that is the honour itself ("Lifetime Achievement Award" in the work column) is no film
  const honour = (r) => r.f && (/\b(award|prize|honou?r|lifetime|career achievement|tribute|medal|fellowship)\b/i.test(r.f) || r.a.toLowerCase().includes(r.f.toLowerCase()));
  list = list.map((r) => (r && r.f ? { ...r, f: plainTitle(r.f).t } : r));
  list = list.map((r) => (r && honour(r) ? { ...r, f: null } : r)).map((r) => (r && r.won && !r.hon && HONORARY.test(r.a) ? { ...r, hon: true } : r));
  const sorted = list.filter((r) => r && r.a).slice().sort((a, b) => RANK[a.src] - RANK[b.src]);
  // the richer record stays: a film, a year, the longer award name of the same award
  const into = (L, r) => { const h = L.find((x) => same(x, r)); if (h) { if (!h.f && r.f) h.f = r.f; if (h.y == null && r.y != null) h.y = r.y; if (r.a.length > h.a.length) h.a = r.a; } else L.push({ ...r }); };
  for (const r of sorted.filter((x) => x.won && x.hon)) into(hons, r);
  for (const r of sorted.filter((x) => x.won && !x.hon)) { if (hons.some((x) => same(x, r))) continue; into(wins, r); }
  for (const r of sorted.filter((x) => !x.won)) { if (wins.some((x) => same(x, r)) || hons.some((x) => same(x, r))) continue; into(noms, r); }
  const tup = (L) => L.sort((a, b) => (b.y ?? -1) - (a.y ?? -1) || a.a.localeCompare(b.a)).map((r) => [r.a, r.f || null, r.y ?? null]);
  return { w: tup(wins), m: tup(noms), h: tup(hons) };
}
/** One award in one year credited to two works, one in the filmography and one not (a character or other item
 *  given as the work on Wikidata: "Lai Yiu-fai" beside "2046"): the work outside the filmography goes */
export function dropStrayWorks(p) {
  const films = new Set((p.f || []).map(([t]) => titleKey(t)));
  const fix = (L) => {
    if (!L) return L;
    const key = (r) => r[0].toLowerCase() + "|" + r[2];
    const inF = new Set(L.filter((r) => r[1] && films.has(titleKey(r[1]))).map(key));
    return L.filter((r) => !(r[1] && !films.has(titleKey(r[1])) && inF.has(key(r))));
  };
  const out = { ...p, w: fix(p.w), m: fix(p.m) };
  if (p.h) out.h = fix(p.h);
  return out;
}
/** Never lose earlier data on a failed lookup: union of the new profile with the previous one */
export function unionProfile(prev, next) {
  if (!prev) return next;
  const films = mergeFilms([...next.f.map(([t, y]) => ({ t, y, src: "i" })), ...prev.f.map(([t, y]) => ({ t, y, src: "p" }))]).films;
  const T = (L, won, hon, src) => (L || []).map(([a, f, y]) => ({ a, f, y, won, hon, src }));
  const aw = mergeAwards([...T(next.w, true, false, "i"), ...T(next.m, false, false, "i"), ...T(next.h, true, true, "i"), ...T(prev.w, true, false, "p"), ...T(prev.m, false, false, "p"), ...T(prev.h, true, true, "p")]);
  const out = { ...next, f: films, w: aw.w, m: aw.m };
  if (aw.h.length) out.h = aw.h; else delete out.h;
  return dropStrayWorks(out);
}

/* Posters of a filmography: the films of a person that have an English Wikipedia article */
// Names: Wikidata keeps many in "mul" (one spelling for every language, e.g. Christopher Nolan) and no longer in "en"
export function posterQuery(qids) {
  return `SELECT ?dop ?film ?name ?label ?date ?dir WHERE {
  VALUES ?dop { ${qids.map((q) => "wd:" + q).join(" ")} }
  ?film wdt:P344 ?dop .
  ?a schema:about ?film ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?name .
  OPTIONAL { ?film rdfs:label ?label . FILTER(LANG(?label) = "en") }
  OPTIONAL { ?film wdt:P577 ?date }
  OPTIONAL { ?film wdt:P57 ?d . OPTIONAL { ?d rdfs:label ?den . FILTER(LANG(?den) = "en") } OPTIONAL { ?d rdfs:label ?dmul . FILTER(LANG(?dmul) = "mul") } BIND(COALESCE(?den, ?dmul) AS ?dir) }
}`;
}
/** → [{dop, article, titles, years}] one row a film */
export function posterRows(json) {
  const by = new Map();
  for (const b of rows(json)) {
    const dop = qid(b.dop), film = qid(b.film); if (!dop || !film || !b.name) continue;
    const k = dop + "|" + film, o = by.get(k) || by.set(k, { dop, article: b.name.value, titles: new Set(), years: new Set(), dirs: new Set() }).get(k);
    o.titles.add(b.name.value.replace(/\s*\([^)]*\)$/, "")); if (b.label) o.titles.add(b.label.value.replace(/\s*\([^)]*\)$/, ""));
    const y = b.date && +String(b.date.value).slice(0, 4); if (y) o.years.add(y);
    if (b.dir && b.dir.value.trim()) o.dirs.add(b.dir.value.trim());
  }
  return [...by.values()].map((o) => ({ ...o, titles: [...o.titles], years: [...o.years], dirs: [...o.dirs].slice(0, 4) }));
}
/** The film of the filmography ([title, year]) that a Wikidata film is; never a guess between two of one title */
export function matchFilm(films, r) {
  const keys = new Set(r.titles.map(titleKey)), L = films.filter((f) => keys.has(titleKey(f[0].replace(/\s*\([^)]*\)$/, ""))) && (!f[1] || !r.years.length || r.years.some((y) => Math.abs(y - f[1]) <= 1)));
  return L.length === 1 ? L[0] : L.find((f) => r.years.includes(f[1])) || null;
}
/** Path under https://upload.wikimedia.org/wikipedia/ of a poster; "" for a logo, a flag or another host */
export function posterPath(u) {
  const m = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/([^?#\s"'<>]+)(?:[?#]\S*)?$/.exec(String(u || "")); // the API adds "?utm_source=…"
  return m && !/\.svg|logo|wordmark|flag_of/i.test(m[1]) ? m[1] : "";
}
