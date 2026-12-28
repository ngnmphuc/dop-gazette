// Cinematographer names for the Books tab (11 Dec 2026): the live Watchlist (data/watchlist.json) merged with the
// master roster (config/dop-authors.json), name normalisation and matching. Pure functions, tested in
// tests/test-books.mjs.
//   "Sir Roger A. Deakins", "Roger A Deakins", "Roger Deakins, ASC, BSC" → one key "roger deakins"
import { fold, slug } from "./util.mjs";

// Honorifics and society / guild letters dropped before names are compared
const DROP = new Set(["sir", "dame", "dr", "mr", "mrs", "ms", "prof", "asc", "bsc", "csc", "afc", "acs", "isc", "dff", "sasc", "bvk", "imago", "aic", "nzcs", "ves", "ace", "obe", "mbe", "cbe", "hkcs", "aac", "fnf", "nsc", "fsf", "jr", "sr", "ii", "iii"]);

/** Name → lowercase ASCII words, honorifics and society letters out ("Sir Roger A. Deakins, ASC" → roger a deakins) */
export function nameWords(s) {
  return fold(String(s || "").replace(/\(.*?\)/g, " ")).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w && !DROP.has(w));
}
/** Comparison key: the words without middle initials ("roger deakins"); a name of initials + one word keeps them */
export function nameKey(s) {
  const w = nameWords(s), full = w.filter((x) => x.length > 1);
  return (full.length >= 2 ? full : w).join(" ");
}
/** Free text → the same word form, for searching names inside titles and descriptions */
export const textWords = (s) => " " + fold(String(s || "")).replace(/[^a-z0-9]+/g, " ").trim() + " ";

/**
 * Roster from the Watchlist and the master list: [{name, id, keys:[...], re, common, watch}]
 * watchlist: data/watchlist.json; master: config/dop-authors.json
 */
export function buildRoster(watchlist, master) {
  const commonSur = new Set(((master && master.commonSurnames) || []).map((s) => fold(s)));
  const byKey = new Map(), out = [];
  const add = (name, aka, flags) => {
    const keys = [...new Set([name, ...(aka || [])].map(nameKey).filter((k) => k && k.includes(" ")))];
    if (!keys.length) return;
    const have = keys.map((k) => byKey.get(k)).find(Boolean);
    if (have) { for (const k of keys) if (!have.keys.includes(k)) { have.keys.push(k); byKey.set(k, have); } have.watch = have.watch || flags.watch; have.common = have.common || !!flags.common; return; }
    const sur = keys[0].split(" ").pop();
    const d = { name, id: slug(name), keys, watch: !!flags.watch, common: !!flags.common || commonSur.has(sur) };
    out.push(d); for (const k of keys) byKey.set(k, d);
  };
  for (const w of (watchlist && watchlist.names) || []) {
    if (!w || !w.name) continue;
    const native = (w.hints || []).map((h) => /^(?:ja|ko|zh)(?:-[A-Z]{2})?:(.+)$/.exec(h)).filter(Boolean).map((m) => m[1].trim());
    add(w.name, (w.hints || []).filter((h) => !/^[a-z]{2}(-[A-Z]{2})?:/.test(h)), { watch: true });
    if (native.length) { const d = out.find((x) => x.name === w.name); if (d) d.native = native; } // 瀧本幹也: how a Japanese catalogue lists his books
  }
  for (const d of (master && master.dops) || []) if (d && d.name) add(d.name, d.aka, { common: d.common });
  // A name in free text: its words in order, with optional single-letter middle initials ("roger a deakins")
  for (const d of out) {
    const alts = d.keys.map((k) => k.split(" ").map((w) => w.replace(/[^a-z0-9]/g, "")).join("(?: [a-z])* "));
    d.alt = alts.join("|");
    d.re = new RegExp(" (?:" + d.alt + ") ");
  }
  return out;
}

/** The roster entries an author string is (exact key, middle initials and society letters ignored) */
export function dopOfAuthor(roster, author) {
  const k = nameKey(author);
  if (!k.includes(" ")) return null;
  return roster.find((d) => d.keys.includes(k)) || null;
}
/** Roster entries named in a text (full name, words in order) */
export function dopsInText(roster, text) {
  const t = textWords(text);
  return roster.filter((d) => d.re.test(t));
}
/** Is the text saying the book is by this cinematographer? (" by … <name>", at most six words between) */
export function byDop(d, text) {
  return new RegExp(" by (?:[a-z]+ ){0,6}?(?:" + d.alt + ") ").test(textWords(text).replace(/ (sir|dame) /g, " "));
}
