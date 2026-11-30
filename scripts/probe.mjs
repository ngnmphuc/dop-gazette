// Tạm thời: dò nguồn. Xoá sau khi dùng.
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BOT = "DoPGazette/1.0 (https://github.com/ngnmphuc/dop-gazette)";
async function get(url, ua = BOT, accept = "*/*") {
  try {
    const r = await fetch(url, { headers: { "User-Agent": ua, Accept: accept, "Accept-Language": "en-US,en;q=0.9" }, redirect: "follow", signal: AbortSignal.timeout(20000) });
    return { s: r.status, t: await r.text(), url: r.url };
  } catch (e) { return { s: 0, t: String(e.message || e), url }; }
}
const wp = (params) => get("https://en.wikipedia.org/w/api.php?format=json&formatversion=2&" + params, BOT, "application/json").then((r) => { try { return JSON.parse(r.t); } catch { return { error: r.s }; } });

console.log("=== Apple lookup ===");
for (const c of ["us", "gb", "au"]) {
  const r = await get("https://itunes.apple.com/lookup?id=1259605435&entity=podcast&country=" + c, BOT, "application/json");
  try { const j = JSON.parse(r.t); console.log(c, j.resultCount, (j.results || []).map((x) => x.collectionName + " | " + x.feedUrl).join(" ; ")); } catch { console.log(c, r.s); }
}
console.log("=== Bing/Google site:theasc.com ===");
{
  const b = await get("https://www.bing.com/news/search?q=" + encodeURIComponent("site:theasc.com") + "&format=rss&setlang=en-US&cc=US", UA);
  console.log("bing", b.s, (b.t.match(/<item>/g) || []).length, [...b.t.matchAll(/<title>([^<]+)<\/title>/g)].slice(1, 6).map((m) => m[1]).join(" | "));
  const b2 = await get("https://www.bing.com/news/search?q=" + encodeURIComponent('"American Cinematographer" ASC') + "&format=rss&setlang=en-US&cc=US", UA);
  console.log("bing2", b2.s, (b2.t.match(/<item>/g) || []).length, [...b2.t.matchAll(/<link>([^<]+)<\/link>/g)].slice(1, 6).map((m) => decodeURIComponent((m[1].match(/url=([^&]+)/) || [, m[1]])[1])).join(" | "));
  const g = await get("https://news.google.com/rss/search?q=" + encodeURIComponent("site:theasc.com when:60d") + "&hl=en-US&gl=US&ceid=US:en", UA);
  console.log("gnews", g.s, (g.t.match(/<item>/g) || []).length, [...g.t.matchAll(/<title>([^<]+)<\/title>/g)].slice(1, 6).map((m) => m[1]).join(" | "));
}
console.log("=== Camerimage ===");
for (const u of ["https://camerimage.pl/en/", "https://camerimage.pl/en/feed/", "https://camerimage.pl/en/category/news/"]) {
  const r = await get(u, UA);
  const links = [...new Set([...r.t.matchAll(/href=["'](https:\/\/camerimage\.pl\/en\/[^"']*(?:competition|konkurs|film)[^"']*)["']/gi)].map((m) => m[1]))].slice(0, 10);
  console.log(u, r.s, r.t.length, /<rss/i.test(r.t.slice(0, 300)) ? "RSS" : "", links.join(" "));
}
console.log("=== Wikidata: LHP ===");
const fests = ["Cannes Film Festival", "Venice Film Festival", "Berlin International Film Festival", "Sundance Film Festival", "Locarno Film Festival", "San Sebastián International Film Festival", "Karlovy Vary International Film Festival", "Busan International Film Festival", "Tokyo International Film Festival", "International Film Festival Rotterdam", "Toronto International Film Festival", "Golden Horse Awards", "Camerimage"];
const ids = {};
for (const f of fests) {
  const r = await get("https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=3&search=" + encodeURIComponent(f), BOT, "application/json");
  try { const j = JSON.parse(r.t); ids[f] = j.search?.[0]?.id; console.log(f, "→", (j.search || []).map((x) => x.id + " " + x.label + " (" + (x.description || "") + ")").join(" ; ")); } catch { console.log(f, r.s); }
}
const vals = Object.values(ids).filter(Boolean).map((x) => "wd:" + x).join(" ");
const q = `SELECT ?fest ?festLabel ?ed ?edLabel ?start ?end ?title WHERE {
  VALUES ?fest { ${vals} }
  { ?ed wdt:P179 ?fest } UNION { ?ed wdt:P31 ?cls . ?cls wdt:P279? ?fest } UNION { ?ed wdt:P361 ?fest }
  OPTIONAL { ?ed wdt:P580 ?start } OPTIONAL { ?ed wdt:P582 ?end } OPTIONAL { ?ed wdt:P585 ?pt }
  BIND(COALESCE(?start, ?pt) AS ?when)
  FILTER(BOUND(?when) && ?when >= "2025-01-01T00:00:00Z"^^xsd:dateTime)
  OPTIONAL { ?a schema:about ?ed ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
} ORDER BY ?festLabel ?when`;
const sr = await get("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(q), BOT, "application/sparql-results+json");
try { for (const b of JSON.parse(sr.t).results.bindings) console.log("  ", b.festLabel?.value, "|", b.edLabel?.value, "|", (b.start?.value || "").slice(0, 10), "→", (b.end?.value || "").slice(0, 10), "|", b.title?.value || ""); } catch { console.log("sparql", sr.s, sr.t.slice(0, 300)); }

console.log("=== Wikipedia: bảng tranh giải ===");
const pages = ["2026 Cannes Film Festival", "83rd Venice International Film Festival", "76th Berlin International Film Festival", "2026 Sundance Film Festival", "79th Locarno Film Festival", "74th San Sebastián International Film Festival", "60th Karlovy Vary International Film Festival", "31st Busan International Film Festival", "39th Tokyo International Film Festival", "International Film Festival Rotterdam 2026", "55th International Film Festival Rotterdam", "2026 Toronto International Film Festival", "63rd Golden Horse Awards"];
for (const p of pages) {
  const j = await wp("action=parse&prop=sections&redirects=1&page=" + encodeURIComponent(p));
  if (j.error || !j.parse) { console.log("•", p, "→ không có", JSON.stringify(j.error || "").slice(0, 60)); continue; }
  const secs = j.parse.sections;
  console.log("•", p, "→", j.parse.title, "|", secs.map((s) => s.index + ":" + s.line.replace(/<[^>]+>/g, "")).join(" | ").slice(0, 700));
  const comp = secs.find((s) => /^(in competition|main competition|competition|official competition|tiger competition|new currents|platform|u\.s\. dramatic competition|international competition|concorso)/i.test(s.line.replace(/<[^>]+>/g, "")) && s.toclevel >= 2) || secs.find((s) => /competition/i.test(s.line));
  if (comp) {
    const w = await wp("action=parse&prop=wikitext&redirects=1&page=" + encodeURIComponent(p) + "&section=" + comp.index);
    const lines = (w.parse?.wikitext || "").split("\n");
    console.log("   [" + comp.line + "] " + lines.length + " dòng");
    for (const l of lines.slice(0, 22)) console.log("   | " + l.slice(0, 200));
  }
  const aw = secs.find((s) => /^(awards|official awards|main competition awards|winners|official selection awards)/i.test(s.line.replace(/<[^>]+>/g, "")));
  if (aw) {
    const w = await wp("action=parse&prop=wikitext&redirects=1&page=" + encodeURIComponent(p) + "&section=" + aw.index);
    const lines = (w.parse?.wikitext || "").split("\n").filter((l) => l.trim());
    console.log("   [" + aw.line + "]");
    for (const l of lines.slice(0, 14)) console.log("   ~ " + l.slice(0, 200));
  }
}
console.log("=== Infobox phim ===");
for (const t of ["Fjord (film)", "Father Mother Sister Brother", "Sinners (2025 film)"]) {
  const j = await wp("action=parse&prop=wikitext&redirects=1&section=0&page=" + encodeURIComponent(t));
  const w = j.parse?.wikitext || "";
  const m = w.match(/\|\s*cinematography\s*=([^\n]*(?:\n(?!\s*\|)[^\n]*)*)/i);
  console.log(t, "→", m ? m[1].slice(0, 160).replace(/\n/g, " ⏎ ") : "(không có)");
}
