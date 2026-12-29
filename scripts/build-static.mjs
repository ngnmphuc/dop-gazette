// Static pages written at build time next to index.html, so links shared or crawled carry a real title and preview:
//   node scripts/build-static.mjs <siteDir>
// - s/<id>.html      one page per story of the last 30 days (NewsArticle)
// - dop/<slug>.html  one page per watchlist cinematographer (Person)
// - film/<slug>.html one page per film in the festival and awards data (Movie)
// - sitemap.xml      the home page and every page above
// - index.html       the 15 newest stories as plain links inside #homeList (replaced as soon as the page script
//                    renders Home) and a CollectionPage + NewsMediaOrganization JSON-LD block
// Each stub page has its own canonical URL and Open Graph tags, then sends the browser to the matching #hash of the
// single-page site at once (meta refresh, plus location.replace when scripts run). Nothing is invented: every field
// comes from the gathered data (title, source, date, excerpt, picture) or the festival data (director, DoP, poster).
import { excludedPromo, cineVerdict, gateContext, isDeath } from "../js/cinegate.js";
import fs from "node:fs";
import path from "node:path";

const SITE = "https://ngnmphuc.github.io/dop-gazette/";
const DAYS = 30, SNAP = 15;
const dir = process.argv[2];
if (!dir) { console.error("usage: node scripts/build-static.mjs <siteDir>"); process.exit(2); }

const clean = (s) => String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
const esc = (s) => clean(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const json = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
const httpUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };
const read = (p, d) => { try { return JSON.parse(fs.readFileSync(path.join(dir, p), "utf8")); } catch { return d; } };
// Effective time, as on the site (ft): the publication date capped at the collection time, else the collection time
const eff = (x) => { const p = Date.parse(x.p || ""), a = Date.parse(x.at || ""); return Number.isFinite(p) && Number.isFinite(a) ? Math.min(p, a) : Number.isFinite(p) ? p : Number.isFinite(a) ? a : 0; };
// Republisher copies and low-quality stories (the same rules as the site: js/state.js isSynd, js/feed.js isLowQ)
const GCFG = (() => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "config", "gather.json"), "utf8")); } catch { return {}; } })();
const SY_D = (GCFG.syndication?.domains || []), SY_S = GCFG.syndication?.sourcePattern ? new RegExp(GCFG.syndication.sourcePattern) : null;
const synd = (x) => { const d = String(x.d || "").toLowerCase().replace(/^www\./, ""); return SY_D.some((b) => d === b || d.endsWith("." + b)) || !!(SY_S && SY_S.test(String(x.s || "").trim())); };
const PROMPT = /^(?=[^"“‘]*$)(?=(?:\S+\s+){0,9}\S+\?$)(?=.*\byou(?:r|'re)?\b).*/i;
const lowQ = (x) => { const t = x.te || x.t || ""; return (PROMPT.test(t) && !(x.n || []).some((n) => t.includes(n))) || (!!x.te && (x.v === "bing" || x.v === "gnews") && /^Search \(/.test(x.f || "")); };
const iso = (s) => { const t = Date.parse(s || ""); return Number.isFinite(t) ? new Date(t).toISOString() : ""; };
// Same slug as the page's slug() in js/state.js: accents dropped, lower case, runs of other characters to "-"
const slug = (s) => String(s || "").replace(/[đĐ]/g, "d").replace(/[łŁ]/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const safeId = (id) => /^[a-z0-9_-]{4,40}$/i.test(id || "");
const cut = (s, n) => { s = clean(s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; };

function page({ url, hash, title, desc, image, type, ld }) {
  const target = "../#" + hash;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${esc(title)} · The DoP Gazette</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="${esc(type)}">
<meta property="og:site_name" content="The DoP Gazette">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image || SITE + "icons/icon-512.png")}">
<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta http-equiv="refresh" content="0;url=${esc(target)}">
<script type="application/ld+json">${json(ld)}</script>
<script>location.replace(${json(target)})</script>
</head>
<body style="font:16px/1.5 Georgia,serif;max-width:40em;margin:40px auto;padding:0 16px">
<p><a href="${esc(target)}">${esc(title)}</a> · The DoP Gazette</p>
<p>${esc(desc)}</p>
</body>
</html>
`;
}
function writeAll(sub, pages) {
  const d = path.join(dir, sub);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  for (const [name, html] of pages) fs.writeFileSync(path.join(d, name + ".html"), html);
}
const urls = [{ loc: SITE, freq: "hourly", pri: "1.0" }];

// ---- stories of the last 30 days
const now = Date.now(), since = now - DAYS * 864e5;
const seen = new Map();
const excluded = read("data/feed/offfront.json", {});
const add = (x, film = false) => { if (x && !(film ? excluded.film : excluded.ids)?.[x.id] && safeId(x.id) && x.t && !x.hid && !excludedPromo(x.t) && !excludedPromo(x.te) && !synd(x) && !seen.has(x.id)) { const t = Date.parse(x.p || x.at || ""); if (Number.isFinite(t) && t >= since && t <= now + 864e5) seen.set(x.id, x); } };
const daysDir = path.join(dir, "data/feed/days");
const dayFiles = fs.existsSync(daysDir) ? fs.readdirSync(daysDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse() : [];
for (const f of dayFiles) {
  if (Date.parse(f.slice(0, 10)) < since - 864e5) break;
  const L = read("data/feed/days/" + f, []);
  (Array.isArray(L) ? L : L.items || []).forEach(x => add(x));
}
read("data/feed/latest.json", []).forEach(x => add(x));
read("data/film/latest.json", []).forEach(x => add(x, true));
const stories = [...seen.values()].sort((a, b) => Date.parse(b.p || b.at) - Date.parse(a.p || a.at));
const kindType = { Interview: "Interview", Podcast: "PodcastEpisode", Video: "VideoObject" };
writeAll("s", stories.map((x) => {
  const url = SITE + "s/" + x.id + ".html";
  const title = cut(x.te || x.t, 160);
  const src = x.s || x.d || "";
  const desc = cut((x.xe || x.x || "") || `${x.k || "Story"} from ${src}.`, 280);
  const image = httpUrl(x.i);
  const orig = httpUrl(x.u);
  urls.push({ loc: url, last: iso(x.p || x.at), freq: "weekly", pri: "0.5" });
  return [x.id, page({
    url, hash: "read-" + x.id, title, desc: src ? `${desc} (${src})` : desc, image, type: "article",
    ld: { "@context": "https://schema.org", "@type": "NewsArticle", headline: title, url, datePublished: iso(x.p || x.at) || undefined,
      image: image || undefined, inLanguage: x.l || undefined, genre: x.k || undefined,
      about: (x.n || []).map((n) => ({ "@type": "Person", name: n })),
      publisher: src ? { "@type": "Organization", name: src } : undefined,
      isBasedOn: orig || undefined, additionalType: kindType[x.k] },
  })];
}));

// ---- watchlist cinematographers
const wl = read("data/watchlist.json", { names: [] });
const dops = (wl.names || []).filter((n) => n && n.name && !/^[a-z-]{2,5}:/.test(n.name));
const dopSeen = new Set();
writeAll("dop", dops.flatMap((n) => {
  const s = slug(n.name);
  if (!s || dopSeen.has(s)) return [];
  dopSeen.add(s);
  const url = SITE + "dop/" + s + ".html";
  urls.push({ loc: url, freq: "daily", pri: "0.6" });
  return [[s, page({
    url, hash: "dop-" + s, title: n.name + ": cinematographer", type: "profile",
    desc: `News, interviews, videos and podcasts about ${n.name} gathered by The DoP Gazette.`,
    ld: { "@context": "https://schema.org", "@type": "Person", name: n.name, jobTitle: "Cinematographer", url },
  })]];
}));

// ---- films in the festival and awards data
const fest = read("data/festivals.json", { festivals: [], filmInfo: {} });
const films = new Map();
const edTime = (e) => Date.parse(e.end || e.start || "") || 0;
for (const e of (fest.festivals || []).slice().sort((a, b) => edTime(b) - edTime(a))) {
  for (const f of e.films || []) {
    const key = f.wp || "";
    if (!key || films.has(key)) continue;
    films.set(key, { f, e });
  }
}
const filmSeen = new Set();
writeAll("film", [...films.values()].flatMap(({ f, e }) => {
  const s = slug(f.wp);
  if (!s || filmSeen.has(s)) return [];
  filmSeen.add(s);
  const info = (fest.filmInfo || {})[f.wp] || {};
  const dir_ = info.dir || f.dir || [], dop = info.dop || f.dop || [];
  const image = httpUrl(info.img || f.img);
  const url = SITE + "film/" + s + ".html";
  const bits = [dir_.length && "Directed by " + dir_.join(", "), dop.length && "cinematography by " + dop.join(", "), "in " + (e.edition || e.name)].filter(Boolean);
  urls.push({ loc: url, freq: "weekly", pri: "0.4" });
  return [[s, page({
    url, hash: "festival-" + e.id, title: f.t || f.wp, type: "video.movie", image,
    desc: cut(bits.join(", ") + ".", 280),
    ld: { "@context": "https://schema.org", "@type": "Movie", name: f.t || f.wp, url, image: image || undefined,
      director: dir_.map((n) => ({ "@type": "Person", name: n })),
      contributor: dop.map((n) => ({ "@type": "Person", name: n, jobTitle: "Director of photography" })),
      genre: (info.g || f.g || []).length ? (info.g || f.g) : undefined,
      sameAs: [info.im && "https://www.imdb.com/title/" + info.im + "/", "https://en.wikipedia.org/wiki/" + encodeURIComponent(f.wp.replace(/ /g, "_"))].filter(Boolean) },
  })]];
}));

// ---- sitemap
fs.writeFileSync(path.join(dir, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.last ? `<lastmod>${u.last.slice(0, 10)}</lastmod>` : ""}<changefreq>${u.freq}</changefreq><priority>${u.pri}</priority></url>`).join("\n")}
</urlset>
`);

// ---- index.html: newest stories as plain links, and the JSON-LD block
const ixPath = path.join(dir, "index.html");
let ix = fs.readFileSync(ixPath, "utf8");
// The newest cinematography stories as on Home's latest news (the film press is not on the front; no podcasts,
// Shorts, hidden, republisher, low-quality or off-topic stories, nothing over 7 days old), newest first by effective time, grouped by day like the page. OFF_TOPIC/CINE_WORD: same as js/state.js.
const OFF_TOPIC = /\b(trump|white house|congress|senate|republicans?|democrats?|election|national forest|taylor swift|women in entertainment|thr news podcast|red carpet|composers?|soundtrack|film score|original score|the score of|score of|original song|what to watch|new to streaming|streaming this (week|month)|best (movies|films|shows|horror movies)( new)? (to stream|on netflix|streaming)|free (horror )?movies streaming)\b|\b(to star|cast as|cast in|joins? (the )?cast)\b/i;
const CINE_WORD = /cinematograph|\bd\.?o\.?p\b|\bdp\b|director of photography|camera|lens(es|ing)?\b|lighting|gaffer|shot on|imax|35 ?mm|65 ?mm|70 ?mm|anamorphic|colou?r grad/i;
const OFF = new Set(Object.keys(read("data/feed/offfront.json", { ids: {} }).ids || {})); // build-indexes re-screening
const offTopic = (x) => OFF.has(x.id) || OFF_TOPIC.test(x.te || x.t || "") && !(x.n || []).length && !(x.tg || []).length && !CINE_WORD.test((x.te || x.t || "") + " " + String(x.xe || x.x || "").slice(0, 160));
const snapAll = read("data/feed/latest.json", []);
const snapSeen = new Set();
const GATE_CTX = gateContext(read("data/festivals.json", null), read("data/watchlist.json", null));
const snap = snapAll.filter((x) => x && safeId(x.id) && x.t && !x.hid && !excludedPromo(x.t) && !excludedPromo(x.te) && !x.old && !synd(x) && !lowQ(x) && x.m !== "a" && x.k !== "Podcast" && !x.sh && eff(x) && now - eff(x) < 7 * 864e5 && !offTopic(x) && cineVerdict(x, GATE_CTX).keep && !isDeath(x) && !snapSeen.has(x.id) && snapSeen.add(x.id))
  .sort((a, b) => eff(b) - eff(a)).slice(0, SNAP);
const href = (x) => (seen.has(x.id) ? "s/" + x.id + ".html" : "#read-" + x.id);
const DAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayH = (t) => { const d = new Date(t); return DAYS_EN[d.getUTCDay()] + ", " + d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear(); };
let lastDay = "", snapHTML = "";
for (const x of snap) {
  const t = eff(x), k = new Date(t).toISOString().slice(0, 10);
  if (k !== lastDay) { snapHTML += `<h3 class="dayh">${esc(dayH(t))}</h3>`; lastDay = k; }
  snapHTML += `<article class="it row wide noimg snap-it"><div><h3><a href="${esc(href(x))}">${esc(cut(x.te || x.t, 200))}</a></h3><div class="meta"><span class="src">${esc(x.s || x.d || "")}</span> · <time datetime="${new Date(t).toISOString()}">${String(new Date(t).getUTCHours()).padStart(2, "0")}:${String(new Date(t).getUTCMinutes()).padStart(2, "0")} UTC</time></div></div></article>`;
}
if (snapHTML) snapHTML = `<div class="snap">${snapHTML}</div>`;
if (!ix.includes('<div id="homeList"></div>')) { console.error("build-static: #homeList not found in index.html"); process.exit(1); }
ix = ix.replace('<div id="homeList"></div>', `<div id="homeList">${snapHTML}</div>`);
const ld = { "@context": "https://schema.org", "@graph": [
  { "@type": "NewsMediaOrganization", "@id": SITE + "#org", name: "The DoP Gazette", url: SITE, logo: SITE + "icons/icon-512.png" },
  { "@type": "CollectionPage", name: "The DoP Gazette", url: SITE, inLanguage: "en", publisher: { "@id": SITE + "#org" },
    mainEntity: { "@type": "ItemList", itemListElement: snap.map((x, i) => ({ "@type": "ListItem", position: i + 1, url: seen.has(x.id) ? SITE + "s/" + x.id + ".html" : SITE + "#read-" + x.id, name: cut(x.te || x.t, 200) })) } },
] };
ix = ix.replace("</head>", `<script type="application/ld+json">${json(ld)}</script>\n</head>`);
fs.writeFileSync(ixPath, ix);
console.log(`static: ${stories.length} story pages, ${dopSeen.size} DoP pages, ${filmSeen.size} film pages, sitemap ${urls.length} URLs, snapshot ${snap.length}`);
