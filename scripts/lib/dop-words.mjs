// What a cinematographer said over the years: which interviews, podcasts, videos and pieces on their craft belong in
// data/dop-words.json (scripts/fetch-dop-words.mjs). Pure functions, tested by tests/test-dop-words.mjs.
import { norm, hostOf, decodeEntities, stripHtml } from "./util.mjs";
import { bareTitle, filmOf, titleContext } from "../../js/wordfilm.js";
import { celebrityShoot, podcastNamesake } from "../../js/cinegate.js";
import { canon } from "./podfeed.mjs";

const OUT = /\bdies\b|\bdied\b|dead at|\bobituar|passes away|passed away|in memoriam|remembering|\btribute to\b|\bwins?\b|\bwon\b|\bwinners?\b|nominat|nominee|shortlist|longlist|to receive|honou?red|to be honou?r|lifetime achievement|\bhall of fame\b|to star\b|\bcast(?:s|ing)?\b(?! light)|joins\b|\bsigns with\b|\bboards\b|box office|\btrailer\b|\bteaser\b|\bfirst look\b|best (?:films|movies|shows)|where to watch|what to watch|release date|\breview\b|\bjury\b|line-?up|\bset to (?:shoot|direct|helm)|for sale|\bjob\b|\bobit\b|\bdiscount\b|welcomed (?:in)?to\b|net worth|\bheight\b.*\bage\b/i;
const SAYS = /interview|\bq ?& ?a\b|in conversation|conversations? with|a conversation|\btalks?\b|speaks?\b|discuss|explains?\b|masterclass|master class|\bpodcast\b|\bep(?:isode|\.)? ?#?\d+|behind the (?:scenes|lens|camera)|breaks? down|breakdown|reveals?\b|reflects?\b|recalls?\b|shares?\b|tells\b|lecture|seminar|workshop|\bpanel\b|\badvice\b|\btips\b|\blessons?\b|how (?:he|she|they|dp|dop|cinematographer|to)\b|\bon (?:shooting|lensing|lighting|filming|creating|capturing|crafting|working|the (?:look|art|craft|challenges?|visuals?|cinematography)|how|why|his|her|their|using|collaborating|framing|finding|bringing|making|color|colour|natural|film|being|becoming)\b|\bdives? into\b|\bunpacks?\b|\bchats?\b|sits? down|\bwith (?:dp|dop|cinematographer|director of photography)\b|\bentretien\b|\bentrevista\b|\bintervista\b|\binterviste?\b|\bgespr[aä]ch\b/i;
const CRAFT = /cinematograph|director of photography|\bdo?p\b|\bdop\b|\b(?:asc|bsc|afc|csc|acs|aec|isc|psc|bvk)\b|\blens(?:es|ing)?\b|\bcameras?\b|lighting|\bshoot(?:ing)?\b|\bshot\b|\bvisuals?\b|\blook of\b|photograph|kinemat|camerimage/i;
const JUNK = /(?:^|\.)(?:msn\.com|yahoo\.com|imdb\.com|facebook\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|reddit\.com|pinterest\.\w+|newsbreak\.com|amazon\.\w+|ebay\.\w+|wikipedia\.org|wikidata\.org|linkedin\.com|quora\.com|tmz\.com|famousbirthdays\.com)$/i;
const TRADE = /(?:^|\.)(?:theasc\.com|ascmag\.com|britishcinematographer\.co\.uk|cinematography\.world|filmmakermagazine\.com|motionpictures\.org|thefilmstage\.com|moveablefest\.com|ymcinema\.com|cined\.com|postperspective\.com|awardsdaily\.com|nofilmschool\.com|afcinema\.com|cinematographers\.nl|arri\.com|kodak\.com|icgmagazine\.com|panavision\.com|definitionmagazine\.com|creativecow\.net|studiodaily\.com|provideocoalition\.com|redsharknews\.com|filmmaker\.com|cineuropa\.org|goldderby\.com|indiewire\.com)$/i;

/** The name as whole words in a text (accents and case aside) */
export function names(text, name) {
  const t = " " + norm(text).replace(/[^\p{L}\p{N}]+/gu, " ") + " ", n = norm(name).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return n.includes(" ") && t.includes(" " + n + " ");
}
export function kindOf(x) {
  const h = hostOf(x.u || ""), t = String(x.t || "");
  if (x.k === "Podcast") return "Podcast";
  if (/(?:^|\.)(?:youtube\.com|youtu\.be|vimeo\.com)$/.test(h) || /^(?:youtube|vimeo)$/i.test(x.s || "")) return "Video";
  if (/master ?class|workshop|seminar|lecture/i.test(t)) return "Masterclass";
  if (/podcast|\bep(?:isode|\.)? ?#?\d+/i.test(t + " " + (x.s || ""))) return "Podcast";
  if (/behind the scenes|breakdown|breaks? down|making of/i.test(t)) return "Behind the scenes";
  if (/interview|q ?& ?a|conversation|talks?\b|speaks?\b|discuss|entretien|entrevista|intervista/i.test(t)) return "Interview";
  return "Feature";
}
/** The films of a cinematographer to search next: those never searched, the newest first, then none until `days` pass */
export function nextFilms(films, done, n, today, days = 180) {
  const old = (t) => !done?.[t] || Date.parse(today) - Date.parse(done[t]) > days * 864e5;
  const seen = new Set();
  return (films || []).map((f) => bareTitle(f[0])).filter((t) => t && !seen.has(t) && seen.add(t) && old(t)).sort((a, b) => String(done?.[a] || "").localeCompare(String(done?.[b] || ""))).slice(0, n);
}
/** Is this item something the cinematographer says, or a piece on how they work?
 *  `film`: the search asked for the name and this film together, so a trade magazine's piece on its photography counts. */
export function isWords(x, name, film) {
  const t = String(x.t || ""), h = hostOf(x.u || ""), trade = TRADE.test(hostOf(x.h || "") || h) || TRADE.test(String(x.h || ""));
  if (t.length < 8 || t.length > 260 || OUT.test(t) || celebrityShoot(t) || JUNK.test(h) || JUNK.test(String(x.h || ""))) return false;
  if (x.k === "Podcast") return !podcastNamesake(x) && names(t, name) && CRAFT.test([t, x.x, x.s].join(" "));
  if (names(t, name)) return SAYS.test(t) && (trade || CRAFT.test(t)) || trade && CRAFT.test(t + " " + (x.x || ""));
  if (film && trade && CRAFT.test(t) && filmOf(t, [[film]])) return true;
  // A trade magazine titles its features by the film: the name then stands in the standfirst
  return trade && names(x.x || "", name) && SAYS.test(t + " " + x.x) && CRAFT.test(t + " " + x.x);
}
export function cleanTitle(t, source) {
  let s = decodeEntities(stripHtml(String(t || ""))).replace(/\s+/g, " ").trim();
  const src = String(source || "").trim();
  if (src) for (const sep of [" - ", " | ", " – ", " — "]) if (s.toLowerCase().endsWith((sep + src).toLowerCase())) s = s.slice(0, -(sep + src).length).trim();
  return s.replace(/\s+-\s+(?:YouTube|Vimeo)$/i, "");
}
/** References of an English Wikipedia article: [{t, u, s, p}] */
export function wikiRefs(wt) {
  const out = [];
  for (const m of String(wt || "").matchAll(/\{\{\s*cite (?:web|news|magazine|av media|interview|podcast|journal)\s*\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}/gi)) {
    const f = {};
    for (const p of m[1].replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").split("|")) { const i = p.indexOf("="); if (i > 0) f[p.slice(0, i).trim().toLowerCase()] = p.slice(i + 1).trim(); }
    const u = f["url-status"] === "dead" && /^https:\/\/web\.archive\.org\//.test(f["archive-url"] || "") ? f["archive-url"] : f.url;
    if (!/^https?:\/\//.test(u || "") || !f.title) continue;
    const y = /\b(?:19|20)\d{2}\b/.exec(f.date || f.year || ""), d = Date.parse((f.date || "") + " UTC");
    out.push({ t: cleanTitle(f.title.replace(/'{2,}/g, "")), u, s: f.website || f.work || f.magazine || f.publisher || f.newspaper || hostOf(u), p: Number.isFinite(d) && /\d.*\s/.test(f.date || "") ? new Date(d).toISOString().slice(0, 10) : y ? y[0] : "" });
  }
  return out;
}
/** A story of the Gazette's own feed (data/feed) as an item of the archive: an interview, video or podcast whose title
 *  names the cinematographer in full; anything else is null. */
export function ownItem(x, name) {
  if (podcastNamesake(x)) return null;
  const t = String(x.te || x.t || ""), u = String(x.u || ""), v = /youtube\.com|youtu\.be|vimeo\.com/.test(hostOf(u)), k = v ? "Video" : /podcast/i.test(x.k || "") || x.m === "a" ? "Podcast" : /interview|masterclass/i.test(x.k || "") ? "Interview" : "";
  if (!k || !/^https?:/.test(u) || /\/shorts\//.test(u) || !names(t, name) && !(x.mk && v && titleContext(t, x.mk, name)) || OUT.test(t) || v && VIDEO_OUT.test(t)) return null;
  return { t: cleanTitle(t), u, s: x.s || hostOf(u), k, p: String(x.p || x.at || "").slice(0, 10) };
}
/** Is this video one in which the cinematographer speaks, or one on their work? A title that names them in full.
 *  `trade`: the channel is about cinematography, so the name is enough; elsewhere the title has to say so. */
export function isVideoOf(t, name, trade) {
  t = String(t || "");
  if (t.length < 8 || t.length > 200 || OUT.test(t) || VIDEO_OUT.test(t) || !names(t, name)) return false;
  return trade || CRAFT.test(t) && (SAYS.test(t) || /\bon\b|\bwith\b|\bby\b|[:|–—]/i.test(t));
}
const VIDEO_OUT = /#shorts?\b|\breaction\b|\bofficial (?:clip|video|teaser)\b|\bfull movie\b|\bsoundtrack\b|\bpresets?\b|\bluts?\b|\bunboxing\b|\bfan ?made\b/i;
/** Earlier items stay; a new one is added once (same address or same title) and keeps the day it was found (`a`, when `today` is given). Newest first, at most `cap`. */
export function mergeWords(prev, found, cap = 240, today = "") {
  const was = new Set(prev || []), by = new Map(), seen = new Set(), out = [];
  for (const x of [...(prev || []), ...(found || [])]) {
    if (!x || !x.t || !/^https?:\/\//.test(x.u || "")) continue;
    const k = norm(x.t).replace(/[^\p{L}\p{N}]+/gu, " ").trim(), old = by.get(k);
    if (old) { if (old.g && !x.g) { old.u = x.u; delete old.g; } if (!old.p && x.p) old.p = x.p; if (!old.f && x.f) old.f = x.f; if (!old.au && /^https:\/\//.test(x.au || "")) old.au = x.au; continue; }
    // The same episode under two addresses (tracking added, http and https) is one
    if (seen.has(canon(x.u))) continue;
    seen.add(canon(x.u));
    const y = { t: x.t, u: x.u, s: x.s || "", k: x.k || kindOf(x), p: x.p || "" };
    if (x.f) y.f = x.f;
    if (/^https:\/\//.test(x.au || "")) y.au = x.au;
    if (x.g) y.g = 1;
    if (x.a || today && !was.has(x)) y.a = x.a || today;
    by.set(k, y); out.push(y);
  }
  return out.sort((a, b) => String(b.p).localeCompare(String(a.p))).slice(0, cap);
}
