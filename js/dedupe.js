// Same-source duplicates and publisher affixes: a copy of scripts/lib/dup-title.mjs (keep them in step;
// tests/test-dup-title.mjs compares both)
const PUBLISHER_NAMES = [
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
function stripPublisher(title, source) {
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
function dupTitle(x) {
  return fold(stripPublisher(x && (x.te || x.t) || "", x && x.s)).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
const STOP = new Set(["the", "a", "an", "of", "and", "in", "on", "for", "to", "with", "at", "by", "from", "is", "its", "how", "what"]);
const words = (t) => new Set(t.split(" ").filter((w) => w.length > 1 && !STOP.has(w)));
function bigrams(s) { const out = new Set(); for (const part of String(s).split(/[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/u)) for (let i = 0; i < part.length - 1; i++) out.add(part.slice(i, i + 2)); return out; }
const nums = (t) => (t.match(/\b\d+\b/g) || []).sort().join(",");
function sourceKey(x) {
  const d = String(x && x.d || "").toLowerCase().replace(/^www\./, "");
  if (d && !/news\.google\.com|bing\.com/.test(d)) return d;
  return nameKey(x && x.s);
}
const whenOf = (x) => { const p = Date.parse(x.p || ""), a = Date.parse(x.at || ""); return Number.isFinite(p) && Number.isFinite(a) ? Math.min(p, a) : Number.isFinite(p) ? p : Number.isFinite(a) ? a : 0; };
function canonicalLocalizedArticleUrl(x) {
  try {
    const u = new URL(String(x && x.u || ""));
    const host = u.hostname.toLowerCase().replace(/^(www|m|amp)\./, "");
    if (!host || /news\.google\.com|bing\.com/.test(host)) return "";
    u.protocol = "https:"; u.hostname = host; u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_[a-z0-9_]+|fbclid|gclid|mc_[a-z]+|ref|ref_src|campaign|source)$/i.test(k)) u.searchParams.delete(k);
    u.pathname = u.pathname.replace(/^\/[a-z]{2}(?:-[a-z]{2})?\/(?=(?:articles?|stories?|posts?|news)\/)/i, "/").replace(/\/+$/, "");
    u.searchParams.sort();
    return u.toString().replace(/\/$/, "");
  } catch { return ""; }
}
const nameSet = (x, alias) => new Set((x.n || []).map((n) => (alias && alias(n)) || nameKey(n)));
function sameSourceDup(a, b, { hours = 72, alias = null } = {}) {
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
function richer(a, b) {
  const q = (x) => (/news\.google\.com|bing\.com\/news/.test(String(x.u || "")) ? 0 : 100) + (x.i ? 10 : 0) + ((x.n || []).length ? 5 : 0) + (Number(x.sc) || 0) + (x.m === "v" || /\/video\//.test(String(x.u || "")) ? 0 : 1);
  return q(b) > q(a) || (q(b) === q(a) && whenOf(b) < whenOf(a)) ? b : a;
}

// The last segment of an article's address when it identifies the article: a long slug or one ending in an id
function urlSlug(x) {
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
function storyTokens(x) {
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
function rareNames(x) {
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
function crossOutletDup(a, b, { hours = 72, alias = null } = {}) {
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

// One representative per verified duplicate cluster. Stories remain in the archive and are reachable from
// the representative's reader page through its Related coverage section.
function normTitle(x) {
  return String(x && (x.te || x.t) || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
function outletOf(x) {
  const d = String(x && x.d || "").toLowerCase().replace(/^www\./, "").replace(/\/+$/, "");
  return d || String(x && x.s || "").toLowerCase().trim();
}
function quality(x) {
  return (x && x.cr ? 1000 : 0) + (Number(x && x.sc) || 0) + (x && x.n && x.n.length ? 2 : 0) +
    (x && x.i ? 1 : 0) + (x && x.m === "v" ? 0 : 1);
}
function duplicateOwners(duplicates, groups) {
  const owners = Object.create(null);
  Object.entries(duplicates || {}).forEach(([id, rep]) => { owners[id] = rep; owners[rep] = rep; });
  Object.entries(groups || {}).forEach(([rep, members]) => {
    owners[rep] = rep;
    (Array.isArray(members) ? members : []).forEach((id) => { owners[id] = rep; });
  });
  return owners;
}
function duplicateKey(x, owners) {
  if (!x) return "";
  const rep = owners && owners[x.id] || x.dup;
  if (rep) return "cluster:" + rep;
  if (x.cl && x.clv === 2) return "cluster:" + String(x.cl).replace(/^c/, "");
  // Before the next gather/index run, catch exact repeated headlines from independent publishers.
  const title = normTitle(x);
  if (title.length >= 28 && title.split(" ").length >= 5) return "title:" + title;
  return "";
}
function collapse(list, owners) {
  const groups = new Map();
  const storyOf = (x) => x && x.e && typeof x.e === "object" ? x.e : x;
  list.forEach((x, i) => {
    if (!x) return;
    const story = storyOf(x);
    const key = duplicateKey(story, owners);
    if (!key) return;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ x, story, i });
  });
  const hidden = new Set();
  for (const [key, group] of groups) {
    // a repeated headline counts across outlets only; a group the index built (cluster:) may be one outlet's copies
    if (group.length < 2 || (key.indexOf("title:") === 0 && new Set(group.map(({ story }) => outletOf(story))).size < 2)) continue;
    const repId = key.indexOf("cluster:") === 0 ? key.slice(8) : "";
    const best = group.find(({ story }) => repId && story.id === repId) ||
      group.slice().sort((a, b) => quality(b.story) - quality(a.story) ||
        (Date.parse(b.story.at || b.story.p || 0) || 0) - (Date.parse(a.story.at || a.story.p || 0) || 0))[0];
    for (const item of group) if (item.i !== best.i) hidden.add(item.i);
  }
  return list.filter((x, i) => !hidden.has(i));
}
function dedupeStories(list, duplicates, groups) {
  if (!Array.isArray(list) || list.length < 2) return list || [];
  return collapse(list, duplicateOwners(duplicates, groups));
}
function dedupeSearchRows(rows, duplicates, groups) {
  if (!Array.isArray(rows) || rows.length < 2) return rows || [];
  const owners = duplicateOwners(duplicates, groups);
  // The monthly search index stores only the duplicate -> representative edge. Reconstruct the reverse
  // edge so the representative is grouped with its copies even when it has no own "dup" field.
  rows.forEach((row) => {
    const e = row && row.e;
    if (e && e.dup) { owners[e.id] = e.dup; owners[e.dup] = e.dup; }
  });
  return collapse(rows, owners);
}

// Last safety net (a DoP's page): one outlet's copies of a story the index has not marked yet. Star groups: a story
// is dropped only when it matches a kept story directly; the richer record stays in its place.
function dedupeSameSource(list) {
  if (!Array.isArray(list) || list.length < 2) return list || [];
  const kept = [];
  for (const x of list) {
    const i = kept.findIndex((k) => sameSourceDup(k, x));
    if (i < 0) kept.push(x);
    else if (richer(kept[i], x) === x) kept[i] = x;
  }
  return kept;
}
export { duplicateOwners, duplicateKey, dedupeStories, dedupeSearchRows, dedupeSameSource, stripPublisher, sameSourceDup, crossOutletDup, dupTitle, PUBLISHER_NAMES };
