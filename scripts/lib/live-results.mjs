import { decodeEntities } from "./util.mjs";

const key = w => JSON.stringify([w.t || "", w.who || ""]);
export function decide(cats, pages) {
  const winners = {}, reported = {}, conflicts = [];
  for (const {a} of cats) {
    const votes = pages.filter(p => p.w[a] && (p.w[a].t || p.w[a].who));
    const official = votes.filter(p => p.kind === "official");
    const pool = official.length ? official : votes;
    if (!pool.length) continue;
    if (new Set(pool.map(p => key(p.w[a]))).size !== 1) { conflicts.push(a); continue; }
    const hosts = [...new Set(pool.map(p => p.host))].sort();
    const w = pool[0].w[a];
    const value = {t:w.t, who:w.who, by:pool[0].kind, src:hosts.join(", "), url:pool[0].url};
    if (official.length || hosts.length >= 2) winners[a] = value;
    else if (pool.some(p => p.w[a].how === "marked")) reported[a] = value;
  }
  return { winners, reported, conflicts };
}

export function reconcile(old, result, now) {
  const winners = {...old?.winners}, reported = {}, conflicts = [...(result.conflicts || [])];
  for (const a of conflicts) delete winners[a];
  for (const [a,w] of Object.entries(result.winners)) {
    const before = winners[a];
    if (before?.by === "official" && w.by !== "official") continue;
    winners[a] = {...w, at:before && key(before) === key(w) ? before.at || now : now};
  }
  for (const [a,w] of Object.entries(result.reported || {})) {
    if (!winners[a]) reported[a] = w;
    else if (winners[a].by !== "official" && key(winners[a]) !== key(w)) {
      delete winners[a]; conflicts.push(a);
    }
  }
  return {winners, reported, conflicts};
}

// NSFC votes without a nominee grid. Only score-bearing category lines from the
// official post for the film year qualify. Never consume runner-up lines.
export function nsfc(html, year) {
  const winners = {};
  const posts = html.split(/<div\s+id=["']post-\d+["']/i);
  for (const article of posts.length > 1 ? posts.slice(1) : html.match(/<article\b[^>]*>[\s\S]*?<\/article>/gi) || []) {
    const plain = decodeEntities(article.replace(/<p\b[^>]*>|<br\b[^>]*>|<\/(?:p|h[1-6]|div)>/gi,"\n").replace(/<[^>]+>/g,"")).replace(/\u00a0/g," ");
    if (!new RegExp("best picture of\\s+" + (year-1) + "\\b","i").test(plain.slice(0,450))) continue;
    for (const line of plain.split("\n")) {
      const m = /^BEST ([A-Z ]+):\s*(.{1,220}?)\s*\(\d+ points?\)/.exec(line.trim());
      if (!m) continue;
      const title = m[2].match(/[“"]([^”"]+)[”"]/g);
      const a = "Best " + m[1].toLowerCase().replace(/\b[a-z]/g,s=>s.toUpperCase());
      winners[a] = {t:title?.length===1 ? title[0].slice(1,-1) : m[2], who:title?.length===1 ? m[2].split(title[0])[0].replace(/,\s*$/,"") : "",by:"official",src:"nationalsocietyoffilmcritics.com",url:"https://nationalsocietyoffilmcritics.com/"};
    }
  }
  return winners;
}

// Official WordPress.com mirror of the society's posts. Ignore unrelated links.
export function nsfcPosts(json, year) {
  try {
    const posts = JSON.parse(json).posts.filter(p => /^https?:\/\/nationalsocietyoffilmcritics\.com\//i.test(p.URL));
    return nsfc(posts.map(p => "<article>"+p.title+"<p>"+p.content+"</article>").join(""),year);
  } catch { return {}; }
}
