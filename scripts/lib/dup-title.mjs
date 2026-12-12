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
const nameSet = (x, alias) => new Set((x.n || []).map((n) => (alias && alias(n)) || nameKey(n)));
export function sameSourceDup(a, b, { hours = 72, alias = null } = {}) {
  if (!a || !b || a.id === b.id) return false;
  const sa = sourceKey(a), sb = sourceKey(b);
  if (!sa || sa !== sb) return false;
  const ta = whenOf(a), tb = whenOf(b);
  if (!ta || !tb || Math.abs(ta - tb) > hours * 36e5) return false;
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
