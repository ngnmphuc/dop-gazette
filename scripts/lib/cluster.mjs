// Story clusters: stories of the last 72 hours from different outlets about the same thing. Two stories are linked
// when their headlines share a quoted title (headlines quoting at most two titles) or three uncommon words; a
// cluster is a seed story and its direct links (no chaining, so one broad story cannot merge unrelated ones).
// Members of a cluster of 2+ stories get cl = "c" + the representative's id; the site lists them as "Related coverage".
// Event words are matched as one meaning (dead/dies/obituary, wins/named/awarded, shoots/lensed/DP); two stories
// naming the same person (or film) and the same event or quoted title are linked too, as are headlines with a
// word overlap (Jaccard) of 0.5 or more. The best-tier story of a cluster carries cr: 1 (its representative).
const STOP = new Set("the and for with from that this into over about after before their they them have has had will what when where which while your more most than then just into onto upon also film films movie movies series season episode new news first last year years says said review watch video interview trailer official exclusive update report reports here there best only how why who its it's his her him she he are was were been being out off all any can not but you our one two three".split(" "));
// Craft words every cinematography headline shares: never enough to link two stories
for (const w of "cinematographer cinematographers cinematography director directors camera cameras behind scenes interview shoots shooting shot shots lens lenses lighting visual visuals look looks".split(" ")) STOP.add(w);
const norm = (s) => String(s || "").replace(/[đĐ]/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "").normalize("NFC").toLowerCase();
// Event words with the same meaning count as one ("Dead" = "Dies at 90" = "obituary")
const EVENTS = [
  ["~died", /^(dead|dies|died|death|passes|passed|obituary|obit|rip|mourns?)$/],
  ["~won", /^(wins?|won|named|awarded|winners?|honou?red|honou?rs|takes)$/],
  ["~shoot", /^(shoots|shot|lensed|lenses|lensing|cinematography|dp|dop|cinematographer)$/],
];
const QUOTE = /[‘'"“]([^’'"”]{3,60})[’'"”]/g;
const cleanQ = (q) => norm(q).replace(/[\s,.;:!?…-]+$/, "").trim();
function sig(x) {
  const title = x.te || x.t || "", t = norm(title), q = [], ev = new Set(), words = [];
  for (const m of title.matchAll(QUOTE)) { const v = cleanQ(m[1]); if (v.length >= 3) q.push("q:" + v); }
  for (const w of t.split(/[^\p{L}\p{N}]+/u)) {
    if (!w) continue;
    const e = EVENTS.find(([, re]) => re.test(w));
    if (e) { ev.add(e[0]); continue; }
    if (w.length > 3 && !STOP.has(w) && !/^\d+$/.test(w)) words.push(w);
  }
  // Names: the cinematographers the gatherer matched, and capitalised runs of 2–3 words in the headline
  const ents = new Set((x.n || []).map((n) => norm(n)));
  for (const m of title.matchAll(/(?:^|[^\p{L}])(\p{Lu}[\p{Ll}'’-]+(?:\s+\p{Lu}[\p{Ll}'’-]+){1,2})/gu)) ents.add(norm(m[1]));
  // Chinese, Japanese and Korean headlines have no spaces between words: their characters in pairs (bigrams), to
  // link near-identical headlines of two outlets (the same wire story)
  const cj = new Set();
  for (const run of (x.t || "").match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2,}/gu) || []) for (let i = 0; i + 1 < run.length; i++) cj.add(run.slice(i, i + 2));
  return { q: [...new Set(q)], w: [...new Set(words)], ev, ents, cj };
}
// rank(x): lower is better (source tier); used to pick the story that represents the cluster
export function clusterStories(list, nowMs = Date.now(), hours = 72, rank = () => 3) {
  for (const x of list) { delete x.cl; delete x.cr; }
  const when = (x) => { const p = Date.parse(x.p || ""), a = Date.parse(x.at || ""); return Number.isFinite(p) && Number.isFinite(a) ? Math.min(p, a) : Number.isFinite(p) ? p : a || 0; };
  const pool = list.filter((x) => !x.old && !x.hid && !x.synd && nowMs - when(x) < hours * 36e5);
  if (pool.length < 2) return 0;
  const S = pool.map(sig), df = {};
  for (const g of S) for (const w of new Set([...g.w, ...g.q])) df[w] = (df[w] || 0) + 1;
  const cap = Math.max(3, Math.round(pool.length * 0.06));
  const nb = pool.map(() => []);
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    if ((pool[i].s || pool[i].d) === (pool[j].s || pool[j].d)) continue;
    const a = S[i], b = S[j];
    const sq = a.q.length <= 2 && b.q.length <= 2 && a.q.some((q) => b.q.includes(q));
    const sw = a.w.filter((w) => df[w] <= cap && b.w.includes(w));
    const shE = [...a.ents].filter((e) => b.ents.has(e)), se = shE.length > 0;
    const sev = [...a.ev].some((e) => e !== "~shoot" && b.ev.has(e)); // died / won: shoot words are in every headline
    const eWords = new Set(shE.join(" ").split(" "));
    const swx = sw.filter((w) => !eWords.has(w)); // uncommon words besides the shared name
    const qAny = a.q.some((q) => b.q.includes(q));
    const uni = new Set([...a.w, ...b.w]).size, jac = uni ? a.w.filter((w) => b.w.includes(w)).length / uni : 0;
    // CJK headlines: at least 6 character pairs each and 60 % of them shared (one outlet's copy of another's story)
    let cjk = false;
    if (a.cj.size >= 6 && b.cj.size >= 6) { let c = 0; for (const g of a.cj) if (b.cj.has(g)) c++; cjk = c / (a.cj.size + b.cj.size - c) >= 0.6; }
    if (sq || sw.length >= 3 || (se && (qAny || sev || swx.length >= 1)) || (jac >= 0.5 && sw.length >= 2) || cjk) { nb[i].push(j); nb[j].push(i); }
  }
  const taken = new Set();
  let n = 0;
  for (const i of pool.map((_, i) => i).sort((a, b) => nb[b].length - nb[a].length)) {
    if (taken.has(i) || !nb[i].length) continue;
    const mem = [i, ...nb[i].filter((j) => !taken.has(j))];
    if (mem.length < 2) continue;
    mem.forEach((j) => taken.add(j));
    // Representative: the best source tier, then a story read from the outlet itself (not a search result), then a
    // the story linked to most others, then a picture, then the higher score
    const direct = (x) => (x.v === "bing" || x.v === "gnews" ? 1 : 0);
    const links = new Map(mem.map((j) => [pool[j], nb[j].length]));
    const rep = mem.map((j) => pool[j]).sort((a, b) => rank(a) - rank(b) || direct(a) - direct(b) || links.get(b) - links.get(a) || (b.i ? 1 : 0) - (a.i ? 1 : 0) || (b.sc || 0) - (a.sc || 0))[0];
    const cid = "c" + rep.id;
    for (const j of mem) pool[j].cl = cid;
    rep.cr = 1;
    n++;
  }
  return n;
}
