import { normalizeCanonicalUrl } from "./content-signals.mjs";
// Same-source duplicates and publisher affixes in headlines (12 Dec 2026).
// A copy of stripPublisher / sameSourceDup runs in the page (js/dedupe.js, js/state.js); keep them in step
// (tests/test-dup-title.mjs checks both give the same answers).
//
// stripPublisher: "The American Society of Cinematographers | Barco Unveils SP2K-E mFusion" → "Barco Unveils …";
// "… - Variety", "… | British Cinematographer", "… | The Wandering DP": a first or last segment (split on " | ",
// " - ", " – ", " — ") that names the publisher (the story's own source, or a known outlet) goes, when at least two
// words remain.
// sameSourceDup: two stories from the same outlet within 72 hours are one story when one headline (without the
// publisher) contains the other (a colon-prefix edit: "Natural history's next evolution: Blue-chip cinematography
// blended with landmark VFX" / "Blue-chip cinematography blended with landmark VFX"), or their words overlap by at
// least 1.0 containment (every content word of the shorter) or 0.85 Jaccard; for Chinese / Japanese / Korean headlines (no spaces), character pairs overlap
// by at least 0.5 AND both name the same cinematographer (CNA: an article and its video report about Mark Lee
// Ping-bing in London). Different numbers (episode 12 / 13, part 1 / 2) are never the same story.

export const PUBLISHER_NAMES = [
  "The American Society of Cinematographers", "American Society of Cinematographers", "American Cinematographer", "ASC",
  "British Cinematographer", "Variety", "World of Reel", "Deadline", "The Hollywood Reporter", "IndieWire", "Screen Daily",
  "Screen International", "No Film School", "Cinematography World", "Definition Magazine", "befores & afters", "CineD",
  "Newsshooter", "Y.M.Cinema Magazine", "YMCinema", "Film Comment", "Sight and Sound", "Sight & Sound", "All Football",
  "The Wandering DP", "Filmmaker Magazine", "Collider", "Screen Rant", "/Film", "Little White Lies", "Cineuropa",
];
const fold = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[’‘]/g, "'");
const nameKey = (s) => fold(s).replace(/^the\s+/, "").replace(/[^\p{L}\p{N}&]+/gu, " ").trim();
const KNOWN = new Set(PUBLISHER_NAMES.map(nameKey));
function isPublisher(seg, source) {
  const k = nameKey(seg);
  if (!k) return false;
  if (KNOWN.has(k)) return true;
  const s = nameKey(source);
  return !!s && s.length >= 3 && (k === s || k === s.replace(/\s+(magazine|news|online)$/, ""));
}
const SEP = /\s+[|–—-]\s+/;
export function stripPublisher(title, source) {
  const t = String(title || "");
  const parts = t.split(SEP);
  if (parts.length < 2) return t;
  const words = (a) => a.join(" ").split(/\s+/).filter(Boolean).length;
  let a = 0, b = parts.length;
  if (isPublisher(parts[0], source) && words(parts.slice(1)) >= 2) a = 1;
  if (b - a >= 2 && isPublisher(parts[b - 1], source) && words(parts.slice(a, b - 1)) >= 2) b -= 1;
  if (a === 0 && b === parts.length) return t;
  // rebuild with the separators the remaining part had
  const seps = t.match(new RegExp(SEP.source, "g")) || [];
  let out = parts[a];
  for (let i = a + 1; i < b; i++) out += seps[i - 1] + parts[i];
  return out.trim();
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
export function dupTitle(x) {
  return fold(stripPublisher(x && (x.te || x.t) || "", x && x.s)).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
const STOP = new Set(["the", "a", "an", "of", "and", "in", "on", "for", "to", "with", "at", "by", "from", "is", "its", "how", "what"]);
const words = (t) => new Set(t.split(" ").filter((w) => w.length > 1 && !STOP.has(w)));
function bigrams(s) { const out = new Set(); for (const part of String(s).split(/[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/u)) for (let i = 0; i < part.length - 1; i++) out.add(part.slice(i, i + 2)); return out; }
const nums = (t) => (t.match(/\b\d+\b/g) || []).sort().join(",");
export function sourceKey(x) {
  const d = String(x && x.d || "").toLowerCase().replace(/^www\./, "");
  if (d && !/news\.google\.com|bing\.com/.test(d)) return d;
  return nameKey(x && x.s);
}
const whenOf = (x) => { const p = Date.parse(x.p || ""), a = Date.parse(x.at || ""); return Number.isFinite(p) && Number.isFinite(a) ? Math.min(p, a) : Number.isFinite(p) ? p : Number.isFinite(a) ? a : 0; };
function canonicalLocalizedArticleUrl(x) {
  const normalized = normalizeCanonicalUrl(x && x.u || "");
  if (!normalized) return "";
  try {
    const u = new URL(normalized);
    u.pathname = u.pathname.replace(/^\/[a-z]{2}(?:-[a-z]{2})?\/(?=(?:articles?|stories?|posts?|news)\/)/i, "/");
    return u.toString().replace(/\/$/, "");
  } catch { return normalized; }
}
const nameSet = (x, alias) => new Set((x.n || []).map((n) => (alias && alias(n)) || nameKey(n)));
export function sameSourceDup(a, b, { hours = 72, alias = null } = {}) {
  if (!a || !b || a.id === b.id) return false;
  const sa = sourceKey(a), sb = sourceKey(b);
  if (!sa || sa !== sb) return false;
  const ta = whenOf(a), tb = whenOf(b);
  if (!ta || !tb || Math.abs(ta - tb) > hours * 36e5) return false;
  const ua = canonicalLocalizedArticleUrl(a), ub = canonicalLocalizedArticleUrl(b);
  if (ua && ua === ub) return true;
  // one article filed under two sections of the site (variety.com/…/asia/<slug>-1236971621/ and …/global/…)
  if (urlSlug(a) && urlSlug(a) === urlSlug(b)) return true;
  const A = dupTitle(a), B = dupTitle(b);
  if (!A || !B) return false;
  if (A === B) return true;
  if (nums(A) !== nums(B)) return false;
  if (CJK.test(A) || CJK.test(B)) {
    const ga = bigrams(A), gb = bigrams(B);
    if (ga.size < 6 || gb.size < 6) return false;
    const c = [...ga].filter((g) => gb.has(g)).length;
    if (c / Math.min(ga.size, gb.size) < 0.5) return false;
    const na = nameSet(a, alias), nb = nameSet(b, alias);
    return [...na].some((n) => nb.has(n)) || c / (ga.size + gb.size - c) >= 0.72;
  }
  // year-end lists and polls ("The Best Film and TV Performances of 2026" / "The Best Breakout …", "Best Films of
  // 2026: Editors' Poll" / "… Individual Ballots"): separate pieces unless the headlines are the same
  const LIST = /^(the )?(best|top|worst)\b|\b(ranked|ballots?|poll|countdown|list)\b/;
  if (LIST.test(A) || LIST.test(B)) return false;
  const [s, l] = A.length <= B.length ? [A, B] : [B, A];
  const sw = s.split(" ").filter(Boolean);
  if (sw.length >= 4 && (" " + l + " ").includes(" " + s + " ")) return true;
  // every content word of the shorter headline in the longer one (a cut or a reordering: "Viola Davis Exits
  // Paramount+ Series 'Ascent'"), or Jaccard ≥ 0.85 (a typo). A containment of 0.75 merged different stories on the
  // archive (12 Dec 2026, 149 pairs checked by hand: "Sarah Pidgeon Joins Meryl Streep Netflix Series" / "Ebon
  // Moss-Bachrach Joins …", "… Predictions – Motion Picture" / "– Television", "… Winners" / "… Nominations").
  const wa = words(A), wb = words(B);
  const [ws, wl] = wa.size <= wb.size ? [wa, wb] : [wb, wa];
  if (ws.size < 5) return false;
  const c = [...ws].filter((w) => wl.has(w)).length;
  return c === ws.size || c / (wa.size + wb.size - c) >= 0.85;
}
// The record to keep: a direct publisher link over a Google News / Bing redirect, then a picture, a named
// cinematographer, the score, a text article over a video, then the earliest
export function richer(a, b) {
  const q = (x) => (/news\.google\.com|bing\.com\/news/.test(String(x.u || "")) ? 0 : 100) + (x.i ? 10 : 0) + ((x.n || []).length ? 5 : 0) + (Number(x.sc) || 0) + (x.m === "v" || /\/video\//.test(String(x.u || "")) ? 0 : 1);
  return q(b) > q(a) || (q(b) === q(a) && whenOf(b) < whenOf(a)) ? b : a;
}

// The last segment of an article's address when it identifies the article: a long slug or one ending in an id
export function urlSlug(x) {
  try {
    const u = new URL(String(x && x.u || ""));
    if (/news\.google\.com|bing\.com/.test(u.hostname)) return "";
    const seg = u.pathname.split("/").filter(Boolean).pop() || "";
    const host = u.hostname.toLowerCase().replace(/^(www|m|amp)\./, "");
    return (seg.length >= 30 && seg.split("-").length >= 5) || /\d{6,}/.test(seg) ? host + "/" + seg.toLowerCase().replace(/\.html?$/, "") : "";
  } catch { return ""; }
}

// ---------- the same story from two outlets (12 Dec 2026) ----------
// "Hou Hsiao-hsien Cinematographer Mark Lee Ping-bing on the Director’s Alzheimer’s, His Own ‘Goodbye South, Goodbye’
// Regrade and a Possible 2027 Ang Lee Shoot" / "Hou Hsiao-hsien's DP on the Director's Alzheimer's, Next Ang Lee Film":
// quotes and possessives unified, stop words out, synonyms canonical (dp / dop / director of photography →
// cinematographer; shoot / movie / project → film); the shorter headline's words contained in the longer at ≥ 0.55,
// within 72 hours, and the two share the cinematographer named (n) or at least two rare names (capitalised words).
const SYN = [[/\bdirector of photography\b|\bdops?\b|\bdps?\b|\bcinematographers?\b/g, "cinematographer"], [/\b(shoots?|shooting|movies?|projects?|films?|features?)\b/g, "film"]];
const STOP2 = new Set([...STOP, "his", "her", "their", "own", "about", "after", "as", "be", "are", "was", "new", "next", "possible", "says", "say", "s"]);
const GENERIC = new Set(["the", "a", "an", "on", "in", "of", "and", "for", "with", "his", "her", "how", "why", "what", "best", "film", "films", "movie", "director", "directors", "cinematographer", "cinematography", "dp", "dop", "interview", "exclusive", "new", "first", "watch", "trailer", "review", "festival", "award", "awards", "oscar", "oscars"]);
const TOK = new WeakMap(), RARE = new WeakMap();
export function storyTokens(x) {
  if (x && typeof x === "object" && TOK.has(x)) return TOK.get(x);
  const r = storyTokens0(x); if (x && typeof x === "object") TOK.set(x, r); return r;
}
function storyTokens0(x) {
  let t = fold(stripPublisher(x && (x.te || x.t) || "", x && x.s)).replace(/['’`]s\b/g, "").replace(/[“”"‘’'`]/g, " ");
  for (const [re, v] of SYN) t = t.replace(re, v);
  return new Set(t.replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w.length > 1 && !STOP2.has(w)));
}
// Rare names of a headline: capitalised words that are not generic, without quoted titles (a film's title is shared
// by every interview about it) and without the cinematographer's own name (shared by every story about them)
export function rareNames(x) {
  if (x && typeof x === "object" && RARE.has(x)) return RARE.get(x);
  const r = rareNames0(x); if (x && typeof x === "object") RARE.set(x, r); return r;
}
function rareNames0(x) {
  const t = stripPublisher(x && (x.te || x.t) || "", x && x.s).replace(/['’]s\b/g, "").replace(/[‘“"][^’”"]{2,80}[’”"]/g, " ");
  const dop = new Set((x && x.n || []).flatMap((n) => fold(n).split(/[^\p{L}]+/u)));
  const out = new Set();
  t.split(/[^\p{L}\p{N}-]+/u).forEach((w) => { if (/^\p{Lu}[\p{L}-]{2,}$/u.test(w) && !GENERIC.has(fold(w))) for (const p of fold(w).split("-")) if (p.length > 2 && !dop.has(p)) out.add(p); });
  return out;
}
const quotedTitles = (x) => (String(x && (x.te || x.t) || "").match(/[‘“"'][^’”"']{2,80}[’”"']/g) || []).map((q) => fold(q).replace(/[^\p{L}\p{N}]+/gu, " ").trim()).filter((q) => q.length >= 3 && !STOP2.has(q));
const INTERVIEW = /\b(on|talks?|discuss(?:es)?|interview|q ?& ?a|in conversation|breaks down|explains|reflects)\b|—/i;
export function crossOutletDup(a, b, { hours = 72, alias = null } = {}) {
  if (!a || !b || a.id === b.id) return false;
  if (sourceKey(a) && sourceKey(a) === sourceKey(b)) return false; // the same outlet: sameSourceDup
  const ta = whenOf(a), tb = whenOf(b);
  if (!ta || !tb || Math.abs(ta - tb) > hours * 36e5) return false;
  const A = storyTokens(a), B = storyTokens(b);
  const [s, l] = A.size <= B.size ? [A, B] : [B, A];
  let c = 0; for (const w of s) if (l.has(w)) c++;
  // One news event from several trade outlets within 48 hours (13 Dec 2026: "Box Office: 'Zero A.D.' Lands at No. 1
  // …" in Variety and "'Zero A.D.' Lands No. 1 at Box Office …" in TheWrap): the same quoted title (or two rare names)
  // and most of the shorter headline's words; interviews keep the stricter rule below
  if (s.size >= 4 && c / s.size >= 0.45 && Math.abs(ta - tb) <= 48 * 36e5 && !(INTERVIEW.test(a.te || a.t || "") && INTERVIEW.test(b.te || b.t || ""))) {
    const qa = quotedTitles(a), qb = quotedTitles(b);
    // words outside the quoted titles must agree too (a film's title is shared by its review, its box office and its
    // awards: "'Dune 3' Is a 'Free Adaptation'" vs "Villeneuve Was 'Deeply Disappointed'…")
    const qw = new Set([...qa, ...qb].flatMap((q) => q.split(" ")));
    const sa = [...s].filter((w) => !qw.has(w)); let cq = 0; for (const w of sa) if (l.has(w)) cq++;
    const restOk = sa.length >= 3 && cq >= 3 && cq / sa.length >= 0.5;
    // two different people leading the headlines are two stories ("Sarah Pidgeon Joins …" / "Ebon Moss-Bachrach Joins …")
    const lead = (x) => { const m = String(x.te || x.t || "").replace(/^[‘“"'][^’”"']{1,80}[’”"']\s*/, "").match(/^(\p{Lu}[\p{L}.'’-]+)\s+(\p{Lu}[\p{L}.'’-]+)/u); return m ? [fold(m[1]), fold(m[2])].map((w) => w.replace(/['’]s$/, "").replace(/[^\p{L}\p{N}-]/gu, "")) : null; };
    const la = lead(a), lb = lead(b), inT = (w, T) => w.split("-").every((p) => T.has(p));
    const otherLead = la && lb && !(inT(la[0], B) && inT(la[1], B)) && !(inT(lb[0], A) && inT(lb[1], A));
    // a capitalised acronym or title in one headline only names something else ("2027 BRIT Awards …", "OBSESSION
    // Producers Tap A BARRY Star …")
    const caps = (x, O) => (String(x.te || x.t || "").match(/\b\p{Lu}{3,}\b/gu) || []).some((w) => !O.has(fold(w)));
    const capsOff = caps(a, B) || caps(b, A);
    if (!otherLead && !capsOff && restOk && qa.some((x) => qb.some((y) => x === y || x.startsWith(y + " ") || y.startsWith(x + " ")))) return true;
    const ra = rareNames(a), rb = rareNames(b); let r = 0; for (const w of ra) if (rb.has(w)) r++;
    void r; // headline Title Case makes every word a "rare name": no rare-name shortcut here ("Maggie Siff … Production Wraps" ≠ "'From' Wraps Production …")
    if (otherLead) return false;
  }
  if (s.size < 5) return false;
  if (c / s.size < 0.55) return false;
  // Interviews: two outlets often interview one cinematographer about one film ("'Wild Horse Nine' Cinematographer
  // Ben Davis on …" in Deadline and AwardsWatch): separate pieces unless every word of the shorter headline (8 at
  // least) is in the longer — a re-blog or a syndicated copy
  const iv = (x) => INTERVIEW.test(x.te || x.t || "");
  if (iv(a) && iv(b)) return c === s.size && s.size >= 8;
  if (c / s.size < 0.8 || s.size < 6) return false;
  // news: the same cinematographer named, or three rare names in common
  const na = nameSet(a, alias), nb = nameSet(b, alias);
  if ([...na].some((n) => nb.has(n))) return true;
  const ra = rareNames(a), rb = rareNames(b);
  let r = 0; for (const w of ra) if (rb.has(w)) r++;
  return r >= 3;
}

// One news event, judged by rare words (13 Dec 2026): headline Title Case hides proper names, so a word is "rare" when
// few stories of the archive window use it (df ≤ 4: "pravin", "bhatt", "mediawan", "rowling"); two stories within 48
// hours that share at least two rare words, covering half the rarer headline's rare words, report one event
// ("Lionsgate & Mediawan In Talks Over Possible Merger" / "Lionsgate Studios and France's Mediawan Are in Merger Talks").
// Same outlet or not; two interviews stay apart; the people/acronym vetoes of crossOutletDup apply.
export function docFreq(stories) {
  const df = new Map();
  for (const x of stories) for (const w of storyTokens(x)) df.set(w, (df.get(w) || 0) + 1);
  return df;
}
export function eventDup(a, b, df, { hours = 48, max = 4 } = {}) {
  if (!a || !b || a.id === b.id || !df) return false;
  const ta = whenOf(a), tb = whenOf(b);
  if (!ta || !tb || Math.abs(ta - tb) > hours * 36e5) return false;
  if (INTERVIEW.test(a.te || a.t || "") && INTERVIEW.test(b.te || b.t || "")) return false;
  const rare = (x) => [...storyTokens(x)].filter((w) => w.length >= 4 && !/^\d+$/.test(w) && (df.get(w) || 0) <= max);
  const ra = rare(a), rb = new Set(rare(b));
  if (!ra.length || !rb.size) return false;
  const shared = ra.filter((w) => rb.has(w));
  if (shared.length < 2 || shared.length / Math.min(ra.length, rb.size) < 0.6) return false;
  // two rare words are enough only with the same quoted title; otherwise three
  if (shared.length < 3) { const qa = quotedTitles(a), qb = quotedTitles(b); if (!qa.some((x) => qb.includes(x))) return false; }
  // a review, a trailer, an interview, an obituary are different pieces from the news about the same film
  const KIND = [/\breview\b|\bcr[ií]tica\b/i, /\btrailer\b|\bteaser\b/i, /\bdies\b|\bdead at\b|\bobituary\b|умер/i, /\bbox office\b/i, /\bscreenplay\b/i];
  for (const k of KIND) if (k.test(a.te || a.t || "") !== k.test(b.te || b.t || "")) return false;
  const A = storyTokens(a), B = storyTokens(b);
  const caps = (x, O) => (String(x.te || x.t || "").match(/\b\p{Lu}{3,}\b/gu) || []).some((w) => !O.has(fold(w)));
  if (caps(a, B) || caps(b, A)) return false;
  // numbers that differ (episode 3 vs 4, 10 wins vs 19 nominations) are different stories
  const na = (String(a.te || a.t).match(/\b\d+\b/g) || []).filter((n) => n.length < 4), nb = (String(b.te || b.t).match(/\b\d+\b/g) || []).filter((n) => n.length < 4);
  if (na.length && nb.length && !na.some((n) => nb.includes(n))) return false;
  return true;
}

// ---------- may two outlets' stories stand as one? (27 Dec 2026) ----------
// The check behind the event groups Gemini proposes for the major film press (press-ai.mjs). A review, an interview, a
// craft feature, an obituary, a trailer, a box office report or a list is one with its own kind only, two reviews and
// two interviews never are, and neither are different episodes, seasons, parts or dates.
export const storyTime = (x) => whenOf(x);
const STORY_KIND = [
  ["podcast", /\bpodcast\b|\bepisode of\b/i],
  ["review", /\breviews?\b(?! (?:board|bombing))|\bcritics (?:say|react|split)\b|\bfirst reactions\b|\bcr[ií]tica\b/i],
  ["interview", /\binterview\b|\bq ?(?:&|and) ?a\b|\bin conversation\b|\broundtable\b|\b(?:directors?|cinematographers?|dp|dop|showrunners?|creators?|writers?|composers?|editors?|designers?|filmmakers?|stars?|actors?|actress(?:es)?) (?:[\p{Lu}][\p{L}.'’-]+ ){0,4}(?:on|talks?|explains?|breaks? down|discuss(?:es)?|reflects?)\b/iu],
  ["interview", /^(?!.*\b(?:[Tt]akes?|[Ss]igns?|[Pp]uts?|[Mm]oves?|[Gg]oes|[Dd]oubles? [Dd]own|[Hh]olds?|[Cc]arries) [Oo]n\b)[\p{Lu}][\p{L}.'’-]+(?: [\p{Lu}][\p{L}.'’-]+){1,3} (?:[Oo]n|[Tt]alks?|[Bb]reaks? [Dd]own|[Dd]iscusses|[Rr]eflects) (?![Bb]oard)/u],
  ["interview", /\bexplains?\b|\binterviews? with\b|\b(?:tells|told) (?:variety|deadline|thr|indiewire|thewrap)\b/i],
  ["interview", /[:;–—] ?[\p{Lu}][\p{L}.'’-]+(?: [\p{Lu}][\p{L}.'’-]+){1,3}(?:,? (?:and|&) [\p{Lu}][\p{L}.'’-]+(?: [\p{Lu}][\p{L}.'’-]+){1,3})? [Oo]n (?!Board)/u],
  ["craft", /\bmake-?up\b|\bprosthetics?\b|\bcostumes?\b|\bproduction design\w*|\bvisual effects\b|\bvfx\b|\bstunts?\b|\bstoryboards?\b|\bhow (?:the |they |he |she |we )?.{2,80}\b(?:made|shot|built|created|designed|filmed|lit|edited|crafted)\b|\bbehind[- ]the[- ]scenes\b|\bmaking[- ]of\b|\bbreakdown\b|\bcinematography\b/i],
  ["feature", /^(?:how|why|inside|meet|what)\b|\byou (?:may have )?missed\b|\beaster eggs?\b|\bwoven into\b|\bexplained\b/i],
  ["obituary", /\bdies\b|\bdied\b|\bdead at\b|\bobituary\b|\bremember(?:ed|ing)\b/i],
  ["trailer", /\btrailers?\b|\bteasers?\b|\bfirst look\b/i],
  ["box office", /\bbox office\b|\bopens? to \$|\bweekend\b.*\$|\$\d[\d.]*\s?(?:m|million|b|billion)\b/i],
  ["list", /^(?:the )?(?:\d+|best|top)\b.*\b(?:films?|movies?|shows?|series|performances?)\b/i],
];
export function storyKind(x) {
  const t = stripPublisher(x && (x.te || x.t) || "", x && x.s);
  for (const [k, re] of STORY_KIND) if (re.test(t)) return k;
  return x && x.k === "Interview" ? "interview" : "news";
}
const NUMWORD = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, ii: 2, iii: 3, iv: 4, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, final: "f" };
/** "Episode 2", "Season Three", "Part II", "S2E4" → { episode: "2" … } */
function partsOf(x) {
  const t = fold(x && (x.te || x.t) || ""), out = {};
  const num = (v) => String(NUMWORD[v] || v);
  for (const m of t.matchAll(/\b(episodes?|ep|season|part|chapter|volume|vol|week|day)\.? (\d+|one|two|three|four|five|six|seven|eight|nine|ten|ii|iii|iv)\b/g)) out[m[1].replace(/^episodes$|^ep$/, "episode").replace(/^vol$/, "volume")] = num(m[2]);
  for (const m of t.matchAll(/\b(first|second|third|fourth|fifth|final) season\b/g)) out.season = num(m[1]);
  for (const m of t.matchAll(/\bs(\d{1,2})e(\d{1,2})\b/g)) { out.season = m[1].replace(/^0/, ""); out.episode = m[2].replace(/^0/, ""); }
  return out;
}
export function mergeable(a, b, { hours = 72 } = {}) {
  if (!a || !b || a.id === b.id) return false;
  const ta = whenOf(a), tb = whenOf(b);
  if (!ta || !tb || Math.abs(ta - tb) > hours * 36e5) return false;
  if (a.s && a.s === b.s) return false; // one outlet does not copy itself: two articles, or an update with news of its own
  if ((a.m || "t") !== (b.m || "t")) return false; // a video or an episode is not a copy of an article
  const ka = storyKind(a), kb = storyKind(b);
  if (ka !== kb || ["review", "interview", "craft", "feature", "list", "podcast"].includes(ka)) return false;
  const pa = partsOf(a), pb = partsOf(b);
  for (const k of new Set([...Object.keys(pa), ...Object.keys(pb)])) if (pa[k] && pb[k] ? pa[k] !== pb[k] : k === "episode") return false;
  // two titles in quotes and none in common: two works
  const qa = quotedTitles(a), qb = quotedTitles(b);
  if (qa.length && qb.length && !qa.some((x) => qb.some((y) => x === y || x.includes(y) || y.includes(x)))) return false;
  // one work, and not one more word in common: two stories about it (a new scene, a talk with the cast), not one event
  if (qa.length && qb.length) {
    const T = new Set([...qa, ...qb].join(" ").split(" ")), W = (x) => new Set(fold(stripPublisher(x.te || x.t || "", x.s)).split(/[^\p{L}\p{N}]+/u).filter((w) => (w.length > 2 || /\d/.test(w)) && !T.has(w) && !STOP2.has(w) && !/^(?:series|season|film|movie|show|premieres?|more|that|this|first|all)$/.test(w)));
    const B = W(b); if (![...W(a)].some((w) => B.has(w))) return false;
  }
  return true;
}
// The story that stands for the group: craft and editorial depth first, then the trades, then a full summary and a
// picture, then the earliest report. An "Exclusive" is the original reporting of a scoop.
const LEAD_RANK = [[/below the line|the credits/i, 0], [/indiewire/i, 1], [/variety|hollywood reporter|deadline/i, 2], [/thewrap|the film stage|moviemaker/i, 3], [/playlist|screenanarchy/i, 4]];
export const outletRank = (x) => (LEAD_RANK.find(([re]) => re.test(String(x && x.s || ""))) || [0, 5])[1];
export function pressLead(list, rank = outletRank) {
  const score = (x) => (/\bexclusive\b/i.test(x.t || "") ? -3 : 0) + rank(x) + (/news\.google\.com/.test(x.u || "") ? 3 : 0) - (x.i ? 0.5 : 0) - (String(x.x || "").length > 80 ? 0.4 : 0);
  return [...list].sort((a, b) => score(a) - score(b) || whenOf(a) - whenOf(b))[0];
}
