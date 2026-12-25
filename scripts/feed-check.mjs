// Manual tool (Actions → "Check feeds"): tests candidate sources before they go into config/gather.json.
//   node scripts/feed-check.mjs "Name | https://url" "Name | https://home.page/" "pod: Podcast name" …
// A URL that answers a feed prints its item count and newest date; a web page is searched for <link rel=alternate>
// feeds (and /feed/, /rss) that are then tested. "pod:" looks the show up in the iTunes Search API and tests its feed.
import { parseFeed, looksLikeFeed, feedLinks } from "./lib/feed.mjs";

const UA = "Mozilla/5.0 (compatible; DoPGazetteFeedCheck/1.0; +https://github.com/ngnmphuc/dop-gazette)";
async function get(url) {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html, */*" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
    const body = await r.text();
    return { status: r.status, url: r.url, body, type: r.headers.get("content-type") || "" };
  } catch (e) { return { status: 0, url, body: "", err: e.message }; }
}
function feedInfo(body) {
  const f = parseFeed(body);
  const items = f.items || [];
  const dates = items.map((i) => Date.parse(i.pub || "")).filter(Number.isFinite).sort((a, b) => b - a);
  return { title: f.title || "", n: items.length, newest: dates[0] ? new Date(dates[0]).toISOString().slice(0, 10) : "no dates", first: (items[0] || {}).title || "" };
}
async function tryFeed(url) {
  const r = await get(url);
  if (r.status === 200 && looksLikeFeed(r.body)) { const i = feedInfo(r.body); return { ok: i.n > 0, line: `FEED ${r.url} · ${i.n} items · newest ${i.newest} · "${i.title}" · e.g. ${i.first.slice(0, 70)}` }; }
  return { ok: false, line: `no feed at ${url} (${r.status}${r.err ? " " + r.err : ""})`, html: r.status === 200 ? r.body : "", final: r.url };
}
async function check(name, url) {
  console.log(`\n## ${name}`);
  const a = await tryFeed(url);
  console.log("  " + a.line);
  if (a.ok) return;
  const cands = new Set(a.html ? feedLinks(a.html, a.final || url) : []);
  try { const u = new URL(a.final || url); for (const p of ["/feed/", "/rss", "/rss.xml", "/feed.xml", "/atom.xml"]) cands.add(u.origin + p); } catch {}
  let found = 0;
  for (const c of cands) { if (c === url) continue; const b = await tryFeed(c); if (b.ok) { console.log("  " + b.line); if (++found >= 3) break; } }
  if (!found) console.log("  NO FEED FOUND");
}
async function pod(term) {
  console.log(`\n## podcast: ${term}`);
  const r = await get("https://itunes.apple.com/search?media=podcast&entity=podcast&limit=4&term=" + encodeURIComponent(term));
  let res = [];
  try { res = JSON.parse(r.body).results || []; } catch {}
  if (!res.length) { console.log("  NOT FOUND in iTunes"); return; }
  for (const p of res.slice(0, 3)) {
    let extra = "no feedUrl";
    if (p.feedUrl) { const f = await get(p.feedUrl); extra = f.status === 200 && looksLikeFeed(f.body) ? (() => { const i = feedInfo(f.body); return `${i.n} eps · newest ${i.newest}`; })() : `feed ${f.status}`; }
    console.log(`  "${p.collectionName}" by ${p.artistName} · id ${p.collectionId} · ${p.feedUrl || ""} · ${extra}`);
  }
}
// "page: URL": status, links and the lines that name cameras, lenses or film stocks (for data sources that are pages)
async function page(url) {
  console.log(`\n## page: ${url}`);
  const r = await get(url);
  console.log(`  ${r.status} ${r.url} ${r.type}${r.err ? " " + r.err : ""} · ${r.body.length} bytes`);
  if (/robots\.txt$/.test(url) || /^text\/plain/.test(r.type)) { console.log(r.body.split("\n").map((l) => "  > " + l).join("\n")); return; }
  const text = r.body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ");
  const links = [...new Set([...r.body.matchAll(/href="([^"]+)"/g)].map((m) => m[1]))].filter((h) => !/\.(css|js|png|jpg|svg|ico)(\?|$)/.test(h)).slice(0, 60);
  console.log("  links: " + links.join(" "));
  const lines = text.replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d|\/dd|\/dt)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  lines.filter((l) => /camera|lens|negative|film stock|format|aspect|cinematograph|laboratory|printed/i.test(l)).slice(0, 40).forEach((l) => console.log("  | " + l.slice(0, 200)));
  const m = r.body.match(/<(?:main|article)[\s\S]{0,4000}/i);
  if (m) console.log("  HTML: " + m[0].replace(/\s+/g, " ").slice(0, 2500));
}
for (const arg of process.argv.slice(2)) {
  const s = arg.trim();
  if (!s) continue;
  if (/^pod:/i.test(s)) await pod(s.replace(/^pod:\s*/i, ""));
  else if (/^cors:/i.test(s)) { // "cors: URL": may a page on github.io read this file, hop by hop, and in parts?
    let u = s.replace(/^cors:\s*/i, ""); console.log(`\n## cors: ${u.slice(0, 160)}`);
    for (let i = 0; i < 8 && u; i++) {
      try {
        const r = await fetch(u, { redirect: "manual", headers: { Origin: "https://ngnmphuc.github.io", Range: "bytes=0-1023", "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20000) });
        console.log(`  ${new URL(u).host} ${r.status} allow-origin=${r.headers.get("access-control-allow-origin")} range=${r.headers.get("content-range") || r.headers.get("accept-ranges")} type=${r.headers.get("content-type")} length=${r.headers.get("content-length")}`);
        await r.body?.cancel(); const l = r.headers.get("location"); u = l && r.status >= 300 && r.status < 400 ? new URL(l, u).href : "";
      } catch (e) { console.log("  error: " + e.message); u = ""; }
    }
  }
  else if (/^page:/i.test(s)) await page(s.replace(/^page:\s*/i, ""));
  else if (/^raw:/i.test(s)) { // "raw: URL @ word": the HTML around each place the word occurs (first 6)
    const [u, w] = s.replace(/^raw:\s*/i, "").split("@").map((x) => x.trim());
    const r = await get(u);
    console.log(`\n## raw: ${u} (${r.status}, ${r.body.length} bytes)`);
    let i = -1, n = 0;
    while (w && (i = r.body.indexOf(w, i + 1)) > -1 && n++ < 6) console.log("  ~ " + r.body.slice(Math.max(0, i - 300), i + 900).replace(/\s+/g, " "));
    if (!w) console.log("  ~ " + r.body.slice(0, 3000).replace(/\s+/g, " "));
  }
  else { const [name, url] = s.includes("|") ? s.split("|").map((x) => x.trim()) : [s, s]; await check(name, url); }
}
