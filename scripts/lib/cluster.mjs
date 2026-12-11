// Near-duplicate stories: recent headlines from different original outlets that report the same item.
// A cluster is deliberately conservative: same film/person is not enough. Headlines must be very similar, or
// share a specific subject AND the same event (e.g. the same nominations announcement).
// Members receive cl/clv=2; the best original carries cr=1. The client shows one representative and keeps the
// other source links available as related coverage. Old/ambiguous clusters are cleared on every run.
const STOP = new Set(("the and for with from that this into over about after before their they them have has had will what when where which while your more most than then just onto upon also first last year years says said review reviews watch video interview interviews trailer trailers official exclusive update report reports here there best only how why who its it's his her him she he are was were been being out off all any can not but you our one two three film films movie movies cinema cinematic cinematography cinematographer cinematographers director directors dp dop camera cameras series season episode episodes new news star stars actor actors actress actresses producer producers filmmaker filmmakers screenwriter screenwriters hollywood television tv project projects production feature features story stories scene scenes cast crew award awards awardswatch pictures picture image images photos photo premier premiere worldwide international related latest breaking today revealed reveals announced announces launch launches release released available talk talks talking spoke speaks said says shares explains explanation looks behind making made based nominated nomination nominations nominees nominator win wins won winner winners winning nominations").split(/\s+/));

const norm = (s) => String(s || "").replace(/[đĐ]/g, "d").normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase().replace(/[’‘]/g, "'");
const EVENTS = [
  ["~death", /\b(dead|dies|died|death|passes|passed|obituary|obit|rip|mourns?)\b/i],
  ["~nominations", /\b(nominations?|nominees?|nominated|longlist|shortlist|nods?)\b/i],
  ["~win", /\b(wins?|won|winner|winners|winning|awarded|takes? home)\b/i],
  ["~trailer", /\b(trailers?|teasers?|first[- ]look|first reactions?)\b/i],
  ["~lineup", /\b(line[- ]?up|programme|program|selection|selected|official selection)\b/i],
  ["~interview", /\b(interview|conversation|talks?|speaks?|discusses?|breaks? down| Q\s*&\s*A )\b/i],
  ["~review", /\b(reviews?|critiques?|verdict)\b/i],
  ["~shooting", /\b(shooting|filming|principal photography|cameras? roll|wraps? production)\b/i],
  ["~deal", /\b(deal|pact|signs?|inks?|first[- ]look deal)\b/i],
  ["~release", /\b(release date|released|premiere|opens? in theaters?|arrives? on|coming to theaters?)\b/i],
];
const QUOTE = /[‘'"“]([^’'"”]{3,70})[’'"”]/g;
function signature(x) {
  const title = String(x.te || x.t || "").trim(), t = norm(title);
  const words = new Set(t.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3 && !STOP.has(w) && !/^\d+$/.test(w)).map((w) => w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
  const events = new Set(EVENTS.filter(([, re]) => re.test(title)).map(([k]) => k));
  const quotes = new Set();
  for (const m of title.matchAll(QUOTE)) {
    const q = norm(m[1]).replace(/[\s,.;:!?…-]+$/u, "").trim();
    if (q.length >= 4) quotes.add(q);
  }
  // Tracked cinematographers and clearly capitalised names/titles provide context, never a match by themselves.
  const entities = new Set((x.n || []).map(norm).filter(Boolean));
  for (const m of title.matchAll(/(?:^|[^\p{L}])(\p{Lu}[\p{Ll}'’-]+(?:\s+\p{Lu}[\p{Ll}'’-]+){1,2})/gu)) entities.add(norm(m[1]));
  // CJK headlines have no spaces: compare character bigrams, but only at a high similarity threshold.
  const cjk = new Set();
  for (const run of (String(x.t || "").match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2,}/gu) || [])) {
    for (let i = 0; i + 1 < run.length; i++) cjk.add(run.slice(i, i + 2));
  }
  return { words, events, quotes, entities, cjk };
}
function sourceKey(x) {
  const d = String(x.d || "").toLowerCase().replace(/^www\./, "").replace(/\/+$/, "");
  return d || norm(x.s || "");
}
function pairScore(a, b) {
  if (sourceKey(a.x) && sourceKey(a.x) === sourceKey(b.x)) return 0;
  const A = a.sig.words, B = b.sig.words;
  const shared = [...A].filter((w) => B.has(w));
  const union = new Set([...A, ...B]).size;
  const jac = union ? shared.length / union : 0;
  const coverage = Math.min(A.size, B.size) ? shared.length / Math.min(A.size, B.size) : 0;
  const sharedEntity = [...a.sig.entities].some((e) => b.sig.entities.has(e));
  const sharedQuote = [...a.sig.quotes].some((q) => b.sig.quotes.has(q));
  const sharedEvent = [...a.sig.events].some((e) => b.sig.events.has(e));
  // Exact/near-exact copy, independent of the event vocabulary.
  const nearTitle = shared.length >= 4 && (jac >= 0.66 || coverage >= 0.86);
  // Reworded coverage of the same event. A shared film/person alone is intentionally insufficient.
  let sameEvent = false;
  if (sharedEvent && sharedEntity) {
    if (a.sig.events.has("~death") && b.sig.events.has("~death")) sameEvent = shared.length >= 2 && coverage >= 0.55;
    else if (a.sig.events.has("~nominations") && b.sig.events.has("~nominations")) sameEvent = shared.length >= 3 && (jac >= 0.42 || coverage >= 0.68);
    else sameEvent = shared.length >= 4 && (jac >= 0.52 || coverage >= 0.76);
  }
  // A quoted title is a useful clue only when the rest of the headline also describes the same event.
  const quoteEvent = sharedQuote && sharedEvent && shared.length >= 3 && (jac >= 0.45 || coverage >= 0.7);
  let cjk = 0;
  if (a.sig.cjk.size >= 7 && b.sig.cjk.size >= 7) {
    let n = 0;
    for (const g of a.sig.cjk) if (b.sig.cjk.has(g)) n++;
    const u = a.sig.cjk.size + b.sig.cjk.size - n;
    cjk = u ? n / u : 0;
  }
  if (nearTitle || sameEvent || quoteEvent || cjk >= 0.76) return Math.max(jac, coverage, cjk);
  return 0;
}
// rank(x): lower is better (source tier); used to pick the representative of a duplicate cluster.
export function clusterStories(list, nowMs = Date.now(), hours = 72, rank = () => 3) {
  for (const x of list) { delete x.cl; delete x.cr; delete x.clv; }
  const when = (x) => {
    const p = Date.parse(x.p || ""), a = Date.parse(x.at || "");
    return Number.isFinite(p) && Number.isFinite(a) ? Math.min(p, a) : Number.isFinite(p) ? p : a || 0;
  };
  const pool = list.filter((x) => !x.old && !x.hid && !x.synd && nowMs - when(x) < hours * 36e5);
  if (pool.length < 2) return 0;
  const nodes = pool.map((x) => ({ x, sig: signature(x) }));
  const links = pool.map(() => new Map());
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    const score = pairScore(nodes[i], nodes[j]);
    if (score > 0) { links[i].set(j, score); links[j].set(i, score); }
  }
  // Complete-link grouping prevents one broad headline from joining several unrelated stories.
  const order = pool.map((_, i) => i).sort((a, b) => links[b].size - links[a].size || rank(pool[a]) - rank(pool[b]) || when(pool[b]) - when(pool[a]));
  const taken = new Set();
  let count = 0;
  for (const seed of order) {
    if (taken.has(seed) || !links[seed].size) continue;
    const members = [seed];
    const candidates = [...links[seed].keys()].filter((j) => !taken.has(j)).sort((a, b) => links[seed].get(b) - links[seed].get(a));
    for (const j of candidates) {
      if (members.every((i) => links[i].has(j))) members.push(j);
    }
    if (members.length < 2) continue;
    members.forEach((i) => taken.add(i));
    const direct = (x) => (x.v === "bing" || x.v === "gnews" ? 1 : 0);
    const rep = members.map((i) => pool[i]).sort((a, b) =>
      rank(a) - rank(b) ||
      direct(a) - direct(b) ||
      (b.cr ? 1 : 0) - (a.cr ? 1 : 0) ||
      (b.i ? 1 : 0) - (a.i ? 1 : 0) ||
      (b.sc || 0) - (a.sc || 0) ||
      when(b) - when(a)
    )[0];
    const cid = "c" + rep.id;
    for (const i of members) { pool[i].cl = cid; pool[i].clv = 2; }
    rep.cr = 1;
    count++;
  }
  return count;
}
