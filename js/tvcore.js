// tvcore.js: is a story about television, about which series, and in what format (27 Dec 2026). One set of rules for
// the pages (the TV Series side of every tab) and for the gather's gate (scripts/lib/film-news.mjs).
// Pure functions, no DOM, no imports. The series themselves are data: config/tv-series.json and data/tv.json.
var DASH = /[–—]/g;
function fold(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[‘’`´“”"]/g, "'").replace(DASH, "-").replace(/\s+/g, " ").trim(); }
function key(s) { return fold(s).toLowerCase().replace(/&/g, " and ").replace(/'/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim(); }

// Words that say television in a headline. "Season" needs a number or premiere/finale (awards season is not one);
// "series" needs a word of television beside it (a film series, a photo series and the World Series are not).
var NUM = "(?:\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|final|new|first|second|third|fourth|fifth|last)";
var NET = "(?:hbo(?: max)?|netflix|apple(?: tv\\+?)?|prime video|amazon|hulu|fx|amc|bbc|itv|sky|channel 4|peacock|paramount\\+?|showtime|starz|disney\\+?|mgm\\+|abc|nbc|cbs|fox|canal\\+|cbc|tvn|jtbc)";
var CONTEXT = new RegExp([
  "\\b(?:tv|television)(?: |-)(?:series|shows?|movies?|films?|seasons?|episodes?|dramas?|productions?|pilots?|adaptation)\\b",
  "\\bmade-for-tv\\b", "\\btelefilms?\\b", "\\bshowrunn(?:er|ers|ing)\\b", "\\bmini-?series\\b", "\\bpilot episode\\b", "\\bseries (?:premiere|finale|regulars?|order|creators?|co-creator|adaptation|lead|star|cinematograph\\w*)\\b",
  "\\bseasons? " + NUM + "\\b(?! (?:awards|at|of the year))", "\\b(?:first|second|third|fourth|fifth|sixth|final) season\\b(?! of (?:awards|festivals?))", "\\bseason (?:premiere|finale|renewal)\\b", "['’\"”] s\\d{1,2}(?:e\\d{1,2})?\\b",
  "\\b(?:limited|scripted|drama|comedy|anthology|event|prequel|sequel|spin-?off|streaming|live-action|crime|thriller|horror|sci-fi|fantasy|period|original) (?:tv )?series\\b",
  "\\b" + NET + "(?:['’]s)? (?:[\\w'’-]+ ){0,5}(?:series|show|drama|pilot|spin-?off)\\b", "\\b(?:series|show|drama) (?:at|for|on|from) " + NET + "(?![\\w+])"
].join("|"), "i");
var AWARD = /\b(?:primetime |creative arts |international )?emmys\b|\bemmy (?:awards?|noms?|nominat\w*|nominees?|wins?|winners?|race|categor\w*|contenders?|campaign|ballot|voters?|season)\b|\btelevision academy\b|\bbafta (?:tv|television)\b|\btelevision (?:craft )?awards\b|\bcritics['’]? choice (?:tv|television)\b|\btca awards?\b|\btelevision critics association\b|\bpeabody awards?\b|\b(?:outstanding|best) (?:drama|comedy|limited|anthology|television|tv) (?:or \w+ )?(?:series|movie|film)\b|\bbest (?:television film|miniseries)\b|\b(?:canneseries|series mania)\b/i;
// "Emmy-winning director X shoots a film": a description of a person
var EPITHET = /\b(?:primetime )?emmy[- ](?:award[- ])?(?:winner|winning|nominated|nominee)\b(?!s)/ig;
var NOT_TV = /\b(?:film|movie|photo|photograph\w*|lecture|talk|screening|video|web|podcast|book|concert|world|tutorial|workshop|webinar|camera|lens|essay) series\b|\bseries of\b|\bseries [abc] (?:funding|round)\b/ig;

function sig(title) { return key(title).split(" ").filter(function (w) { return !/^(?:the|a|an|of|and|in|to|my|on|at)$/.test(w); }); }
/** list: [{k, t, own, film, aka, fmt}] → an index for seriesOf(). One word ("Industry", "The Bear") is an ordinary
 * word: it counts in quotation marks or with a season; `own` lifts that, `film` asks for television context as well. */
function seriesIndex(list) {
  var out = [], seen = {};
  (list || []).forEach(function (s) {
    if (!s || !s.t) return;
    [s.t].concat(s.aka || []).forEach(function (t) {
      var f = fold(t), k = f.toLowerCase();
      if (!f || seen[k]) return; seen[k] = 1;
      out.push({ s: s, raw: f, low: k, own: !!s.own || (sig(t).length > 1 && s.own !== false), film: !!s.film });
    });
  });
  // the longest title first: "Dune: Prophecy" before "Dune", "The Lord of the Rings: The Rings of Power" before its short form
  return out.sort(function (a, b) { return b.raw.length - a.raw.length; });
}
function bounded(h, n) { var i = -1; while ((i = h.indexOf(n, i + 1)) > -1) if (!/[\p{L}\p{N}]/u.test(h.charAt(i - 1)) && !/[\p{L}\p{N}]/u.test(h.charAt(i + n.length))) return i; return -1; }
/** The series a headline is about, or null */
function seriesOf(title, index) {
  var h = " " + fold(title) + " ", l = h.toLowerCase(), ctx = null;
  for (var i = 0; i < (index || []).length; i++) {
    var e = index[i], at = l.indexOf(e.low); if (at < 0) continue;
    var q = new RegExp("(?:^|[^\\p{L}\\p{N}])'" + e.low.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:'|,'|:|\\?'|!'| seasons? | s\\d)", "u").test(l);
    var plain = !q && bounded(h, e.raw) > -1;
    if (!q && !plain) continue;
    if (e.film || (plain && !e.own)) {
      if (ctx === null) ctx = context(title);
      var next = new RegExp("(?:^|[^\\p{L}\\p{N}])" + e.low.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "'? (?:seasons? (?:\\d|one|two|three|four|five)|s\\d|showrunner|creator)", "u").test(l);
      if (!(next || (e.film && ctx) )) continue;
    }
    return e.s;
  }
  return null;
}
// An awards headline that lists films and series together ("‘The Odyssey,’ ‘Beef’ Lead Golden Globe Nominations") stays with the films
var SHARED = /\b(?:golden globes?|critics['’]? choice|sag|actor awards?|astra|aacta|awards?|nominations?)\b/i;
function titles(t) { var out = [], m, re = /[‘](.{2,60}?),?[’](?![\p{L}])|(?:^|[\s(:,])'([^']{2,60}?),?'(?![\p{L}])|[“"]([^”"]{2,60}?),?[”"]/gu; while ((m = re.exec(t))) out.push(key(m[1] || m[2] || m[3])); return out; }
// "‘Yellowjackets’ Star Joins Horror Thriller ‘Taste’": a person known from the series, on something else
var KNOWN_FOR = /^['’]?(?:['’]s)?,? (?:co-)?(?:creators?|stars?|alums?|actors?|actress(?:es)?|directors?|showrunners?|writers?|authors?|cinematographers?|dps?|duo|breakout|boss(?:es)?|producers?|team|helmer|scribe)\b/i;
function elsewhere(t, s, index) {
  var h = fold(t), names = [s.t].concat(s.aka || []), rest = "";
  names.forEach(function (n) { var i = h.toLowerCase().indexOf(fold(n).toLowerCase()); if (i > -1 && !rest) rest = h.slice(i + fold(n).length); });
  if (!KNOWN_FOR.test(rest)) return false;
  var own = names.map(key), others = titles(t).filter(function (q) { return own.indexOf(q) < 0 && !own.some(function (o) { return q.indexOf(o) > -1; }) && !index.some(function (e) { return key(e.raw) === q; }); });
  return /\b(?:movie|film|feature|pic)\b/i.test(rest) || (others.length > 0 && /\b(?:join\w*|cast|star(?:s|ring)?|wraps?|boards?|directs?|to (?:direct|star|write|lead)|sets?|lands?|leads?|thriller|horror|comedy|drama|trailer|sundance|cannes|venice|toronto|with)\b/i.test(rest));
}
function context(title) { return CONTEXT.test(String(title || "").replace(NOT_TV, " ")); }
function award(title) { return AWARD.test(String(title || "").replace(EPITHET, " ")); }
/** limited | movie | series */
function formatOf(title, s) {
  var t = String(title || "");
  if (/\b(?:tv|television)(?: |-)(?:movies?|films?)\b|\bmade-for-tv\b|\btelefilms?\b/i.test(t) && !(s && s.k)) return "movie";
  if (/\blimited series\b|\bmini-?series\b/i.test(t)) return "limited";
  return (s && s.fmt) || "series";
}
/** x: {title, original, audio}. Returns {k, t, fmt} when the story is television, else null. A podcast's own
 * "Episode 12" says nothing: an audio item needs the series, an award or "TV series" by name. */
function tvOf(x, index) {
  var t = [x.title, x.original && x.original !== x.title ? x.original : ""].filter(Boolean).join(" | ");
  if (!t) return null;
  var s = seriesOf(t, index), says = /\btv\b|\btelevision\b/i.test(t);
  if (s && elsewhere(t, s, index || [])) s = null;
  if (!award(t) && SHARED.test(t)) {
    // Films named in the same awards headline: a film story. A bare list ("Including Dune: Part Three and The Pitt") as well
    if (titles(t).some(function (q) { return !(index || []).some(function (e) { return key(e.raw) === q; }); }) && (s || says) && /\b(?:nominat\w*|noms?|nods|wins?|winners?|lead(?:s|ing)?|honou?rees|snub\w*|top 10|mentions|awards?|film)\b/i.test(t) && !/\b(?:drama|comedy|limited|best tv|best television) (?:series|movie)\b/i.test(t)) return null;
    if (s && !says && /, | and | & |including/i.test(t) && key(t).indexOf(key(s.t)) !== 0 && !titles(t).length) return null;
  }
  if (s) return { k: s.k || key(s.t).replace(/ /g, "-"), t: s.t, fmt: formatOf(t, s) };
  if (award(t)) return { k: "", t: "", fmt: formatOf(t, null) };
  if (context(x.audio ? t.replace(/\bs\d{1,2}(?:e\d{1,2})?\b|\bseasons? \w+/ig, " ") : t)) return { k: "", t: "", fmt: formatOf(t, null) };
  return null;
}
var FMT_LABEL = { series: "TV series", limited: "Limited series", movie: "TV movie" };
// ---- tags of a series (28 Dec 2026), used by scripts/lib/tv-series.mjs and js/tv.js ----
// Most Watched: how many people, not how many episodes. Trakt's plays grow with every episode (a sitcom of 150 episodes
// had 900,000 plays from 27,000 people), so the measure is Trakt's watchers, or IMDb votes for what Trakt sees less of.
// 150,000 watchers or 500,000 votes is the top quarter of the list; a series of the last 180 days needs half of that.
var WATCHED = { watchers: 150000, votes: 500000, fresh: 75000, freshDays: 180 };
// Enough of an audience to be followed at all, without the tag
var POPULAR = { watchers: 100000, votes: 150000 };
function mostWatched(s, now) {
  var w = Number(s && s.watchers || 0), v = Number(s && s.iv || 0), L = (s && s.seasons || []).filter(function (x) { return x && x.s; }), age = L[0] ? (now || Date.now()) - Date.parse(L[0].s + "T00:00:00Z") : Infinity;
  return v >= WATCHED.votes || w >= WATCHED.watchers || (age >= 0 && age < WATCHED.freshDays * 864e5 && w >= WATCHED.fresh);
}
function popular(s) { return Number(s && s.watchers || 0) >= POPULAR.watchers || Number(s && s.iv || 0) >= POPULAR.votes; }
// Auteur, in place of Arthouse: a network's name says nothing about a series (Apple TV and HBO make sitcoms too). The
// series of a film-maker known for cinema: they created it, led its first season (four directors at most) or
// directed a whole season alone. Add a name only for a director with a body of work in the cinema.
var AUTEURS = ["Krzysztof Kieślowski", "David Lynch", "Ingmar Bergman", "Rainer Werner Fassbinder", "Edgar Reitz", "Steve McQueen", "Barry Jenkins", "Steven Soderbergh", "Nicolas Winding Refn", "Jean-Marc Vallée", "Justin Kurzel", "Saverio Costanzo", "Alice Rohrwacher", "Luca Guadagnino", "Paolo Sorrentino", "Marco Bellocchio", "Marco Tullio Giordana", "David Fincher", "Michael Mann", "Martin Scorsese", "Kogonada", "Cary Joji Fukunaga", "Andrea Arnold", "Lana Wachowski", "Lilly Wachowski", "the Wachowskis", "Tom Tykwer", "Steven Zaillian", "Alfonso Cuarón", "Alejandro González Iñárritu", "Park Chan-wook", "Bong Joon-ho", "Hirokazu Kore-eda", "Kiyoshi Kurosawa", "Lars von Trier", "Thomas Vinterberg", "Joachim Trier", "Olivier Assayas", "Bruno Dumont", "Claire Denis", "Mia Hansen-Løve", "Xavier Dolan", "Jane Campion", "Lynne Ramsay", "Joanna Hogg", "Andrew Haigh", "Todd Haynes", "Todd Field", "Ava DuVernay", "Derek Cianfrance", "Garth Davis", "Denis Villeneuve", "Yorgos Lanthimos", "Wong Kar-wai", "Edward Yang", "Jafar Panahi", "Asghar Farhadi", "Edward Berger", "Hiro Murai", "Sterlin Harjo", "Robert Eggers", "Ari Aster"].map(key);
function auteurOf(s) {
  var is = function (n) { return AUTEURS.indexOf(key(n)) >= 0; }, L = (s && s.seasons || []).filter(function (x) { return x && (x.dir || []).length; }), hit = (s && s.by || []).filter(is)[0];
  if (hit) return hit;
  if (L[0] && L[0].dir.length <= 4 && is(L[0].dir[0])) return L[0].dir[0];
  var solo = L.filter(function (x) { return x.dir.length === 1 && is(x.dir[0]); })[0];
  return solo ? solo.dir[0] : "";
}
export { key, seriesIndex, seriesOf, context, award, formatOf, tvOf, FMT_LABEL, mostWatched, popular, auteurOf };
