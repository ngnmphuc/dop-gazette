// Duplicate-story clusters: collapse near-identical reports of the same event from multiple outlets.
// A shared film title, cinematographer or awards season is not enough on its own: reviews, interviews,
// development news and production updates about the same work remain separate stories.
const STOP = new Set("the and for with from that this into over about after before their they them have has had will what when where which while your more most than then just onto upon also film films movie movies series season episode new news first last year years says said review watch video interview trailer official exclusive update report reports here there best only how why who its it's his her him she he are was were been being out off all any can not but you our one two three at by as to of on in an the a is it its be were had".split(" "));
for (const w of "cinematographer cinematographers cinematography director directors camera cameras behind scenes interview shoots shooting shot shots lens lenses lighting visual visuals look looks".split(" ")) STOP.add(w);

const norm = (s) => String(s || "").normalize("NFKC").replace(/[đĐ]/g, "d").normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase();
const titleKey = (s) => norm(s).replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
const QUOTE = /[‘'\"“]([^’'\"”]{3,80})[’'”]/g;
const EVENT_PATTERNS = [
  ["death", /\b(dead|dies|died|death|passes away|passed away|obituary|obit|rip|mourns?)\b/],
  ["nomination", /\b(nomination|nominations|nominated|nominee|nominees|longlist|shortlist|nods?)\b/],
  ["award-selection", /\b(selected|chosen|voted|picked|named)\b.{0,45}\b(by|as)\b.{0,35}\b(cinematographers?|camera directors?|critics?|jury|judges?)\b|\b(cinematographers?|camera directors?)\b.{0,45}\b(select(?:ed)?|cho(?:se|sen)|pick(?:ed)?|vot(?:ed|e))\b|촬영감독.{0,35}(선정|뽑|투표)|촬영감독들이.{0,35}(선정|뽑)/iu],
  ["win", /\b(wins?|won|winner|winners|awarded|takes home)\b|수상|受賞|获奖|得獎/iu],
  ["trailer", /\b(trailer|teaser|first look|first-look|unveils? trailer|debuts? trailer|releases? trailer)\b/],
  ["lineup", /\b(line-?up|programme|program|festival selection|selected for|official selection)\b/],
  ["casting", /\b(cast|casting|joins? the cast|boards? the|stars? as|to star as|tapped to play)\b/],
  ["shooting", /\b(shoots|shooting|filming|principal photography|wraps? production|wrapped production|lensing)\b/],
  ["release", /\b(release date|released|release|opens? in|opening weekend|premieres? on|premiere date)\b/],
  ["deal", /\b(first-?look deal|overall deal|pact|partnership|acquires?|acquisition|signs? deal|lands? deal|financing deal)\b/],
  ["renewal", /\b(renewed|renewal|cancelled|canceled|greenlit|green-?lighted)\b/],
  ["review", /\b(review|reviews|reviewed|critique)\b/],
  ["interview", /\b(interview|in conversation|conversation with|talks? about|discusses|q\s*&\s*a)\b/],
];
function eventOf(t) {
  return EVENT_PATTERNS.filter(([, re]) => re.test(t)).map(([k]) => k);
}
const AWARD_BODIES = [
  ["golden-globes", /\bgolden globes?\b/i],
  ["academy", /\b(academy awards?|oscars?)\b/i],
  ["critics-choice", /\bcritics'? choice\b/i],
  ["bafta", /\bbaftas?\b/i],
  ["emmy", /\bemmys?\b/i],
  ["spirit", /\bspirit awards?\b/i],
  ["gotham", /\bgotham awards?\b/i],
  ["camerimage", /\bcamerimage\b/i],
  ["asc", /\basc awards?\b/i],
  ["bsc", /\bbsc awards?\b/i],
  ["afc", /\bafc awards?\b/i],
  ["grimae", /\bgrimae awards?\b|그리메상/iu],
];
const ENTITY_STOP = new Set("the new best golden globe globes academy award awards oscar oscars bafta emmy emmys spirit gotham camerimage critics choice nomination nominations nominated nominees longlist shortlist nod nods list leads lead top tops with nine director directors cinematographer cinematographers filmmaker filmmakers film films movie movies series season review reviews interview interviews trailer trailers first official exclusive dead dies died".split(" "));

function signature(x) {
  // Keep both source-language and English titles. Translation is enrichment, never a replacement for source text.
  const titles = [x.t, x.te].filter((v, i, a) => v && a.indexOf(v) === i).map(String);
  const raw = titles.join(" ");
  const t = norm(raw);
  const key = titleKey(String(x.te || x.t || ""));
  const q = [...new Set(titles.flatMap((title) => [...title.matchAll(QUOTE)].map((m) => titleKey(m[1]))).filter((v) => v.length >= 4))];
  const ev = new Set(eventOf(t));
  const awardBodies = new Set(AWARD_BODIES.filter(([, re]) => re.test(raw)).map(([k]) => k));
  const lemma = (w) => w.endsWith("ies") && w.length > 5 ? w.slice(0, -3) + "y" : w.endsWith("s") && w.length > 4 && !w.endsWith("ss") ? w.slice(0, -1) : w;
  const words = [...new Set(t.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)).map(lemma))];
  const ents = new Set((x.n || []).map((n) => titleKey(n)).filter(Boolean));
  for (const title of titles) {
    for (const w of title.split(/[^\p{L}\p{N}]+/u)) if (/^\p{Lu}/u.test(w) && !ENTITY_STOP.has(norm(w)) && w.length > 2) ents.add(titleKey(w));
    // Proper-name runs: enough to link a person plus an event, but broad title words alone are not treated as entities.
    for (const m of title.matchAll(/(?:^|[^\p{L}])(\p{Lu}[\p{Ll}'’.-]+(?:\s+\p{Lu}[\p{Ll}'’.-]+){1,2})/gu)) {
      const e = titleKey(m[1]);
      if (e && !/^(new |best |golden globes?$|academy awards?$)/i.test(e)) ents.add(e);
    }
  }
  const cj = new Set();
  for (const title of titles) for (const run of (title.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2,}/gu) || [])) {
    for (let i = 0; i + 1 < run.length; i++) cj.add(run.slice(i, i + 2));
  }
  return { key, q, words, ev, ents, awardBodies, cj };
}
function overlap(a, b) {
  const shared = a.filter((x) => b.includes(x));
  const union = new Set([...a, ...b]);
  return { shared, jaccard: union.size ? shared.length / union.size : 0 };
}
function sameStory(a, b) {
  if (a.key && a.key === b.key) return true;
  if (!a.words.length || !b.words.length) return false;
  const { shared, jaccard } = overlap(a.words, b.words);
  const sharedQuote = a.q.some((q) => b.q.includes(q));
  const sharedEntity = [...a.ents].some((e) => b.ents.has(e));
  const sharedPerson = [...a.ents].some((e) => b.ents.has(e) &&
    !/(grimae|golden globes?|academy awards?|oscars?|critics'? choice|baftas?|emmys?|spirit awards?|gotham awards?|camerimage|asc awards?|bsc awards?|afc awards?|cinematographers?|camera directors?|jury|judges?)/i.test(e));
  const sharedEvent = [...a.ev].some((e) => b.ev.has(e));
  const sharedAwardsBody = [...a.awardBodies].some((e) => b.awardBodies.has(e));
  const coverage = Math.min(a.words.length, b.words.length) ? shared.length / Math.min(a.words.length, b.words.length) : 0;
  const incompatibleEvents = a.ev.size && b.ev.size && !sharedEvent;
  if (incompatibleEvents) return false;
  // If both headlines name an award body, never merge coverage of different ceremonies.
  if (a.awardBodies.size && b.awardBodies.size && !sharedAwardsBody) return false;
  // Obituaries may use different verbs ("dead" / "dies") but must share several specific title words.
  if (a.ev.has("death") && b.ev.has("death")) return shared.length >= 4 && coverage >= 0.55;
  // Different festivals’ nominations for the same film are distinct events; require the same award body.
  if (a.ev.has("nomination") && b.ev.has("nomination")) return sharedAwardsBody && sharedEntity && shared.length >= 3;
  // Cross-language award-selection reports: same named person + the same selection event.
  // A named but different award body was rejected above; a single headline may omit the award's name.
  if (a.ev.has("award-selection") && b.ev.has("award-selection")) return sharedPerson && shared.length >= 3;

  // Reviews and interviews are usually independent editorial work, even when they discuss the same film/person.
  // Only collapse them when their headlines are virtually the same.
  const editorial = a.ev.has("review") || a.ev.has("interview") || b.ev.has("review") || b.ev.has("interview");
  if (editorial) return jaccard >= 0.86 && shared.length >= 4;

  // Strong paraphrases of a report about the same event.
  if (sharedEvent && jaccard >= 0.62 && shared.length >= 4) return true;
  // Same named person + same event + a shared specific detail or quoted title.
  if (sharedEvent && sharedEntity && (shared.length >= 3 || (sharedQuote && shared.length >= 2))) return true;
  // Near-identical titles with no explicit event verb.
  if (!sharedEvent && !a.ev.size && !b.ev.size && jaccard >= 0.82 && shared.length >= 4) return true;
  // CJK headlines have no spaces: compare character bigrams, but require a very close match.
  if (a.cj.size >= 6 && b.cj.size >= 6) {
    const c = [...a.cj].filter((g) => b.cj.has(g)).length;
    const jac = c / (a.cj.size + b.cj.size - c);
    if (jac >= 0.72) return true;
  }
  return false;
}

// rank(x): lower is better (source tier); used to pick the original/most authoritative story for a cluster.
export function clusterStories(list, nowMs = Date.now(), hours = 72, rank = () => 3) {
  for (const x of list) { delete x.cl; delete x.cr; delete x.clv; }
  const when = (x) => {
    const p = Date.parse(x.p || ""), a = Date.parse(x.at || "");
    return Number.isFinite(p) && Number.isFinite(a) ? Math.min(p, a) : Number.isFinite(p) ? p : Number.isFinite(a) ? a : 0;
  };
  const pool = list.filter((x) => !x.old && !x.hid && !x.synd && nowMs - when(x) >= 0 && nowMs - when(x) < hours * 36e5);
  if (pool.length < 2) return 0;
  const S = pool.map(signature);
  const nb = pool.map(() => []);
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    const a = S[i], b = S[j];
    const sameSource = (pool[i].s || pool[i].d) === (pool[j].s || pool[j].d);
    const match = sameStory(a, b);
    if (!match) continue;
    // Same publisher/platform can still publish the same item twice (e.g. a podcast RSS and its YouTube upload).
    // Only allow those pairs when the headlines are exact or almost exact.
    if (sameSource && a.key !== b.key && overlap(a.words, b.words).jaccard < 0.88) continue;
    nb[i].push(j);
    nb[j].push(i);
  }
  const taken = new Set();
  let n = 0;
  for (const i of pool.map((_, i) => i).sort((a, b) => nb[b].length - nb[a].length)) {
    if (taken.has(i) || !nb[i].length) continue;
    // Complete-link grouping: every member must match every other member, preventing a broad headline
    // from bridging two separate events merely because it matches both individually.
    const mem = [i];
    const candidates = nb[i].filter((j) => !taken.has(j)).sort((a, b) => nb[b].length - nb[a].length);
    for (const j of candidates) if (mem.every((k) => nb[k].includes(j))) mem.push(j);
    if (mem.length < 2) continue;
    mem.forEach((j) => taken.add(j));
    const direct = (x) => (x.v === "bing" || x.v === "gnews" ? 1 : 0);
    const links = new Map(mem.map((j) => [pool[j], nb[j].length]));
    const rep = mem.map((j) => pool[j]).sort((a, b) =>
      rank(a) - rank(b) ||
      direct(a) - direct(b) ||
      links.get(b) - links.get(a) ||
      (b.i ? 1 : 0) - (a.i ? 1 : 0) ||
      (b.sc || 0) - (a.sc || 0) ||
      when(b) - when(a)
    )[0];
    const cid = "c" + rep.id;
    for (const j of mem) { pool[j].cl = cid; pool[j].clv = 2; }
    rep.cr = 1;
    n++;
  }
  return n;
}
