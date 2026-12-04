// Story clusters: stories of the last 72 hours from different outlets about the same thing. Two stories are linked
// when their headlines share a quoted title (headlines quoting at most two titles) or three uncommon words; a
// cluster is a seed story and its direct links (no chaining, so one broad story cannot merge unrelated ones).
// Members of a cluster of 2+ stories get cl = "c" + the seed's id; the site lists them as "Related coverage".
// Same rules as the Trending block on Home (js/feed.js trending()).
const STOP = new Set("the and for with from that this into over about after before their they them have has had will what when where which while your more most than then just into onto upon also film films movie movies series season episode new news first last year years says said review watch video interview trailer official exclusive update report reports here there best only how why who its it's his her him she he are was were been being out off all any can not but you our one two three".split(" "));
// Craft words every cinematography headline shares: never enough to link two stories
for (const w of "cinematographer cinematographers cinematography director directors camera cameras behind scenes interview shoots shooting shot shots lens lenses lighting visual visuals look looks".split(" ")) STOP.add(w);
const norm = (s) => String(s || "").replace(/[đĐ]/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "").normalize("NFC").toLowerCase();
function words(x) {
  const title = x.te || x.t || "", t = norm(title), q = [];
  for (const m of title.match(/[‘'"“]([^’'"”]{3,60})[’'"”]/g) || []) q.push("q:" + norm(m.slice(1, -1)));
  return [...new Set(q.concat(t.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3 && !STOP.has(w) && !/^\d+$/.test(w))))];
}
export function clusterStories(list, nowMs = Date.now(), hours = 72) {
  for (const x of list) delete x.cl;
  const when = (x) => { const p = Date.parse(x.p || ""), a = Date.parse(x.at || ""); return Number.isFinite(p) && (!Number.isFinite(a) || p <= a + 36e5) ? p : a || 0; };
  const pool = list.filter((x) => !x.old && !x.hid && nowMs - when(x) < hours * 36e5);
  if (pool.length < 2) return 0;
  const W = pool.map(words), df = {};
  for (const ws of W) for (const w of ws) df[w] = (df[w] || 0) + 1;
  const cap = Math.max(3, Math.round(pool.length * 0.06));
  const nb = pool.map(() => []);
  const quotes = W.map((ws) => ws.filter((w) => w.startsWith("q:")).length);
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    if ((pool[i].s || pool[i].d) === (pool[j].s || pool[j].d)) continue;
    const shared = W[i].filter((w) => df[w] <= cap && W[j].includes(w));
    if ((quotes[i] <= 2 && quotes[j] <= 2 && shared.some((w) => w.startsWith("q:"))) || shared.filter((w) => !w.startsWith("q:")).length >= 3) { nb[i].push(j); nb[j].push(i); }
  }
  const taken = new Set();
  let n = 0;
  for (const i of pool.map((_, i) => i).sort((a, b) => nb[b].length - nb[a].length)) {
    if (taken.has(i) || !nb[i].length) continue;
    const mem = [i, ...nb[i].filter((j) => !taken.has(j))];
    if (mem.length < 2) continue;
    mem.forEach((j) => taken.add(j));
    const cid = "c" + pool[i].id;
    for (const j of mem) pool[j].cl = cid;
    n++;
  }
  return n;
}
