// Tạm thời: dò nguồn ASC, kênh YouTube, podcast, và dữ liệu liên hoan phim trên Wikidata. Xoá sau khi dùng.
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BOT = "DoPGazette/1.0 (https://github.com/ngnmphuc/dop-gazette)";
async function get(url, ua = UA, accept = "*/*") {
  try {
    const r = await fetch(url, { headers: { "User-Agent": ua, Accept: accept, "Accept-Language": "en-US,en;q=0.9" }, redirect: "follow", signal: AbortSignal.timeout(20000) });
    const t = await r.text();
    return { s: r.status, ct: r.headers.get("content-type") || "", t, url: r.url };
  } catch (e) { return { s: 0, ct: "", t: String(e.message || e), url }; }
}
console.log("=== ASC ===");
for (const u of ["https://theasc.com/", "https://theasc.com/articles", "https://theasc.com/feed", "https://theasc.com/rss", "https://theasc.com/feed.xml", "https://theasc.com/rss.xml", "https://theasc.com/american-cinematographer", "https://theasc.com/american-cinematographer/podcasts", "https://www.theasc.com/"]) {
  const r = await get(u);
  const rss = [...r.t.matchAll(/<link[^>]+type=["']application\/(?:rss|atom)\+xml["'][^>]*>/gi)].map((m) => m[0]).slice(0, 3);
  const arts = [...new Set([...r.t.matchAll(/href=["'](\/(?:articles|news|american-cinematographer|videos|podcasts)\/[a-z0-9-]+[^"']*)["']/gi)].map((m) => m[1]))].slice(0, 6);
  console.log(u, "→", r.s, r.ct.slice(0, 30), r.t.length, "bytes", /<rss|<feed/i.test(r.t.slice(0, 500)) ? "RSS!" : "", rss.join(" "), arts.join(" "));
}
const bot = await get("https://theasc.com/", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 DoPGazette/1.0 (+https://github.com/ngnmphuc/dop-gazette)");
console.log("theasc.com with old UA →", bot.s);

console.log("=== YouTube ===");
for (const h of ["theasc", "TheASC", "TheASCMagazine", "ASCmag", "AmericanCinematographer", "AmericanCinematographerMagazine", "AmericanSocietyofCinematographers", "TheAmericanSocietyofCinematographers", "theasc1919", "ASCcinematographers"]) {
  const r = await get("https://www.youtube.com/@" + h, UA, "text/html");
  const id = (r.t.match(/feeds\/videos\.xml\?channel_id=(UC[\w-]{22})/) || r.t.match(/"externalId":"(UC[\w-]{22})"/) || [])[1];
  const title = (r.t.match(/<meta property="og:title" content="([^"]+)"/) || [])[1];
  console.log("@" + h, r.s, id || "", title || "");
}

console.log("=== Apple Podcasts ===");
{
  const r = await get("https://itunes.apple.com/lookup?id=1259605435&entity=podcast", BOT, "application/json");
  try { const j = JSON.parse(r.t); for (const x of j.results || []) console.log(x.collectionName, "|", x.feedUrl, "|", x.artistName); } catch { console.log(r.s, r.t.slice(0, 200)); }
}

console.log("=== Wikidata: giải thưởng ===");
const labels = ["Palme d'Or", "Golden Lion", "Golden Bear", "Golden Leopard", "Golden Shell", "Crystal Globe", "Tiger Award", "Golden Frog", "Sundance Grand Jury Prize", "New Currents Award", "Tokyo Grand Prix", "Golden Horse Award for Best Cinematography", "Silver Bear for Outstanding Artistic Contribution", "Camerimage", "Golden Horse Award for Best Feature Film", "Platform Prize", "Grand Prix (Cannes Film Festival)", "Silver Lion"];
const found = {};
for (const l of labels) {
  const r = await get("https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=6&search=" + encodeURIComponent(l), BOT, "application/json");
  try {
    const j = JSON.parse(r.t);
    console.log("•", l);
    for (const x of j.search || []) console.log("   ", x.id, "|", x.label, "|", x.description || "");
    found[l] = (j.search || [])[0]?.id;
  } catch { console.log(l, r.s, r.t.slice(0, 120)); }
}

console.log("=== Wikidata: đề cử gần đây ===");
async function sparql(q) {
  const r = await get("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(q), BOT, "application/sparql-results+json");
  try { return JSON.parse(r.t).results.bindings; } catch { console.log("SPARQL lỗi", r.s, r.t.slice(0, 300)); return []; }
}
for (const l of ["Palme d'Or", "Golden Lion", "Golden Bear", "Golden Frog"]) {
  const id = found[l];
  if (!id) continue;
  const q = `SELECT ?film ?filmLabel ?won ?t1 ?edition ?editionLabel ?t2 ?nominee ?nomineeLabel WHERE {
    { ?film p:P1411 ?st . ?st ps:P1411 wd:${id} . BIND("nom" AS ?won) }
    UNION { ?film p:P166 ?st . ?st ps:P166 wd:${id} . BIND("won" AS ?won) }
    UNION { ?nominee p:P1411 ?st . ?st ps:P1411 wd:${id} ; pq:P1686 ?film . BIND("nom-person" AS ?won) }
    UNION { ?nominee p:P166 ?st . ?st ps:P166 wd:${id} ; pq:P1686 ?film . BIND("won-person" AS ?won) }
    OPTIONAL { ?st pq:P585 ?t1 }
    OPTIONAL { ?st pq:P805 ?edition . OPTIONAL { ?edition wdt:P580 ?t2 } }
    FILTER(COALESCE(YEAR(?t1), YEAR(?t2), 0) >= 2024)
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  } LIMIT 400`;
  const rows = await sparql(q);
  const by = {};
  for (const b of rows) { const y = (b.t1?.value || b.t2?.value || "").slice(0, 4); const k = y + " " + b.won.value; by[k] = (by[k] || 0) + 1; }
  console.log("•", l, id, "→", rows.length, "dòng", JSON.stringify(by));
  for (const b of rows.slice(0, 5)) console.log("    ", b.filmLabel?.value, "|", b.won.value, "|", (b.t1?.value || b.t2?.value || "").slice(0, 10), "|", b.editionLabel?.value || "", "|", b.nomineeLabel?.value || "");
}

console.log("=== Wikipedia: trang LHP ===");
for (const p of ["2026 Cannes Film Festival", "83rd Venice International Film Festival", "76th Berlin International Film Festival", "Camerimage 2026", "34th Camerimage"]) {
  const r = await get("https://en.wikipedia.org/w/api.php?action=parse&format=json&prop=sections&redirects=1&page=" + encodeURIComponent(p), BOT, "application/json");
  try { const j = JSON.parse(r.t); console.log(p, "→", j.error ? j.error.code : (j.parse.sections || []).map((s) => s.line).slice(0, 14).join(" | ")); } catch { console.log(p, r.s); }
}
