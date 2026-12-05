// Static pages written at build time next to index.html, so links shared or crawled carry a real title and preview:
//   node scripts/build-static.mjs <siteDir>
// - s/<id>.html          one share page per story of the last 30 days (NewsArticle; redirect, noindex, not in sitemap)
// - dop/<slug>.html      cinematographer research page (Person): archive counts, latest stories, festival credits
// - film/<slug>.html     film page (Movie): credits, festivals, equipment with sources, stories naming it
// - technique/<id>.html  topic page: editorial definition, latest stories, cinematographers named
// - equipment/<id>.html  equipment page: maker, category, films with sourced mentions, stories naming it
// - sitemap.xml          the home page and the research pages with content (thin pages are left out and noindex)
// - index.html       the 15 newest stories as plain links inside #homeList (replaced as soon as the page script
//                    renders Home) and a CollectionPage + NewsMediaOrganization JSON-LD block
// Story share pages send the browser to the story at once (meta refresh + location.replace). Research pages are real,
// readable pages (they work without scripts) with a link to the full page in the site. Nothing is invented: every field
// comes from the gathered data (title, source, date, excerpt, picture) or the festival data (director, DoP, poster).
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

const CSS = `:root{--bg:#FBFAF6;--ink:#26241F;--head:#161512;--mute:#66625A;--line:#E2DDD2;--brand:#8E1B2D;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#121315;--ink:#E4E1DA;--head:#F4F1EA;--mute:#A29E95;--line:#2E3033;--brand:#EE6276;color-scheme:dark}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}
.w{max-width:46em;margin:0 auto;padding:24px max(16px,env(safe-area-inset-left,0px)) 48px}
header{display:flex;justify-content:space-between;gap:12px;align-items:baseline;border-bottom:2px solid var(--head);padding-bottom:8px;margin-bottom:22px}
header a{color:var(--head);font:700 18px/1 Georgia,serif;text-decoration:none}
h1{margin:0 0 6px;font:700 clamp(26px,5vw,36px)/1.15 Georgia,"Noto Serif",serif;color:var(--head)}
h2{margin:28px 0 8px;font:700 13px/1.2 system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--mute);border-left:4px solid var(--brand);padding-left:8px}
a{color:var(--brand)}.m{color:var(--mute);font-size:13px}.lead{font:18px/1.6 Georgia,serif}
ol,ul{padding-left:1.2em}li{margin:6px 0}.cta{display:inline-block;margin-top:14px;padding:10px 14px;background:var(--brand);color:var(--bg);text-decoration:none;font-weight:600}
img.p{float:right;width:140px;margin:0 0 12px 16px}`;
function page({ url, hash, title, desc, image, type, ld, body = "", redirect = true, index = true }) {
  const target = "../#" + hash;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · The DoP Gazette</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
${index ? "" : '<meta name="robots" content="noindex,follow">\n'}<meta property="og:type" content="${esc(type)}">
<meta property="og:site_name" content="The DoP Gazette">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image || SITE + "icons/icon-512.png")}">
<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
${redirect ? `<meta http-equiv="refresh" content="0;url=${esc(target)}">\n` : ""}<script type="application/ld+json">${json(ld)}</script>
${redirect ? `<script>location.replace(${json(target)})</script>\n` : ""}<style>${CSS}</style>
</head>
<body><div class="w">
<header><a href="../">The DoP Gazette</a><span class="m">Cinematography research</span></header>
${body || `<p><a href="${esc(target)}">${esc(title)}</a></p><p>${esc(desc)}</p>`}
${body ? `<p><a class="cta" href="${esc(target)}">Open the full page in The DoP Gazette</a></p>` : ""}
<p class="m">Gathered automatically from the press, podcasts and YouTube; texts and images belong to their publishers. Festival and film data: Wikipedia and Wikidata.</p>
</div></body>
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
const add = (x) => { if (x && safeId(x.id) && x.t && !x.hid && !synd(x) && !seen.has(x.id)) { const t = Date.parse(x.p || x.at || ""); if (Number.isFinite(t) && t >= since && t <= now + 864e5) seen.set(x.id, x); } };
const daysDir = path.join(dir, "data/feed/days");
const dayFiles = fs.existsSync(daysDir) ? fs.readdirSync(daysDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse() : [];
for (const f of dayFiles) {
  if (Date.parse(f.slice(0, 10)) < since - 864e5) break;
  const L = read("data/feed/days/" + f, []);
  (Array.isArray(L) ? L : L.items || []).forEach(add);
}
read("data/feed/latest.json", []).forEach(add);
read("data/film/latest.json", []).forEach(add);
const stories = [...seen.values()].sort((a, b) => Date.parse(b.p || b.at) - Date.parse(a.p || a.at));
const kindType = { Interview: "Interview", Podcast: "PodcastEpisode", Video: "VideoObject" };
writeAll("s", stories.map((x) => {
  const url = SITE + "s/" + x.id + ".html";
  const title = cut(x.te || x.t, 160);
  const src = x.s || x.d || "";
  const desc = cut((x.xe || x.x || "") || `${x.k || "Story"} from ${src}.`, 280);
  const image = httpUrl(x.i);
  const orig = httpUrl(x.u);
  // Share page only (a line and a redirect): kept out of the sitemap and marked noindex (thin page)
  return [x.id, page({
    url, hash: "read-" + x.id, title, desc: src ? `${desc} (${src})` : desc, image, type: "article", index: false,
    ld: { "@context": "https://schema.org", "@type": "NewsArticle", headline: title, url, datePublished: iso(x.p || x.at) || undefined,
      image: image || undefined, inLanguage: x.l || undefined, genre: x.k || undefined,
      about: (x.n || []).map((n) => ({ "@type": "Person", name: n })),
      publisher: src ? { "@type": "Organization", name: src } : undefined,
      isBasedOn: orig || undefined, additionalType: kindType[x.k] },
  })];
}));

// ---- the archive's search index: every story (title, source, date, names, labels)
const IDX = [];
{
  const sd = path.join(dir, "data/feed/search");
  for (const f of fs.existsSync(sd) ? fs.readdirSync(sd).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)) : []) {
    const L = read("data/feed/search/" + f, []);
    if (Array.isArray(L)) for (const e of L) if (e && safeId(e.id) && !synd(e)) IDX.push(e);
  }
  IDX.sort((a, b) => (b.p || b.d || "").localeCompare(a.p || a.d || ""));
}
const sHref = (e) => (seen.has(e.id) ? "../s/" + e.id + ".html" : "../#read-" + e.id);
const storyLi = (e) => `<li><a href="${esc(sHref(e))}">${esc(cut(e.te || e.t, 160))}</a> <span class="m">${esc(e.s || "")} · ${esc(e.p || e.d || "")}</span></li>`;
const termsRe = (terms) => { const L = (terms || []).filter(Boolean); if (!L.length) return null; try { return new RegExp("(?<![\\p{L}\\p{N}])(?:" + L.join("|") + ")(?![\\p{L}\\p{N}])", "iu"); } catch { return null; } };
const txt = (e) => [e.t, e.te, e.x].filter(Boolean).join(" · ");

// ---- films in the festival and awards data (all editions)
const fest = read("data/festivals.json", { festivals: [], filmInfo: {} });
const FI = fest.filmInfo || {};
const films = new Map();
const edTime = (e) => Date.parse(e.end || e.start || "") || 0;
for (const e of (fest.festivals || []).slice().sort((a, b) => edTime(b) - edTime(a))) {
  if (e.media === "TV") continue;
  for (const f of e.films || []) {
    if (!f.wp) continue;
    const x = films.get(f.wp) || { f, ev: [] };
    x.ev.push({ e, won: f.won || [] });
    films.set(f.wp, x);
  }
}
const evName = (e) => (e.short || e.name) + " " + (e.year || "");

// ---- cinematographers: the watchlist plus every DoP credited on a festival film
const wl = read("data/watchlist.json", { names: [] });
const stats = (read("data/feed/dop-stats.json", { dops: {} }).dops) || {};
const people = new Map();
for (const n of wl.names || []) if (n && n.name && !/^[a-z-]{2,5}:/.test(n.name)) people.set(slug(n.name), { name: n.name, tracked: true });
for (const [wp, x] of films) for (const d of (FI[wp]?.dop || x.f.dop || [])) { const k = slug(d); if (k && !people.has(k)) people.set(k, { name: d, tracked: false }); }
const dopPages = [];
for (const [k, p] of people) {
  const st = stats[k];
  const S = IDX.filter((e) => (e.n || []).some((n) => slug(n) === k)).slice(0, 15);
  const F = [...films.entries()].filter(([wp, x]) => (FI[wp]?.dop || x.f.dop || []).some((d) => slug(d) === k));
  const rich = S.length > 0 || F.length > 0;
  if (!p.tracked && !rich) continue;
  const url = SITE + "dop/" + k + ".html";
  if (rich) urls.push({ loc: url, freq: "daily", pri: "0.6" });
  const body = `<h1>${esc(p.name)}</h1><p class="m">Cinematographer${p.tracked ? " · tracked by The DoP Gazette" : ""}${st ? ` · ${st.totalStories} ${st.totalStories === 1 ? "story" : "stories"} in the archive` : ""}</p>` +
    (S.length ? `<h2>Latest coverage</h2><ol>${S.map(storyLi).join("")}</ol>` : "") +
    (F.length ? `<h2>Films in the festival and awards data</h2><ul>${F.map(([wp, x]) => `<li><a href="../film/${esc(slug(wp))}.html"><i>${esc(x.f.t)}</i></a>${(FI[wp]?.dir || x.f.dir || []).length ? " · dir. " + esc((FI[wp]?.dir || x.f.dir).join(", ")) : ""} <span class="m">${esc(x.ev.map((v) => evName(v.e) + (v.won.length ? " ★" : "")).join(", "))}</span></li>`).join("")}</ul><p class="m">Credits from Wikipedia for the line-ups the site follows; not a complete filmography.</p>` : "");
  dopPages.push([k, page({ url, hash: "dop-" + k, title: p.name + ": cinematographer", type: "profile", redirect: false, index: rich, body,
    desc: cut(`${p.name}, cinematographer: ${st ? st.totalStories + " stories in the archive" : "coverage"}${F.length ? ", " + F.length + " festival films" : ""}. Interviews, videos and podcasts gathered by The DoP Gazette.`, 280),
    ld: { "@context": "https://schema.org", "@type": "Person", name: p.name, jobTitle: "Cinematographer", url } })]);
}
writeAll("dop", dopPages);
const DOPS = new Set(dopPages.map((p) => p[0])); // links only to DoP pages that exist

// ---- films
const filmSeen = new Set();
const filmPages = [];
for (const [wp, x] of films) {
  const k = slug(wp);
  if (!k || filmSeen.has(k)) continue;
  filmSeen.add(k);
  const f = x.f, info = FI[wp] || {};
  const dir_ = info.dir || f.dir || [], dop = info.dop || f.dop || [];
  const image = httpUrl(info.img || f.img);
  const url = SITE + "film/" + k + ".html";
  const names = [f.t, f.o].filter(Boolean).map((t) => t.replace(/\s*\(.*\)$/, "").trim()).filter((t) => t.length >= 3);
  const reQ = names.length ? new RegExp(names.map((n) => "[‘'\"“]" + n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[’'\"”]").concat(names.filter((n) => n.split(/\s+/).length >= 2).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("|"), "u") : null;
  const S = reQ ? IDX.filter((e) => reQ.test(e.t || "") || reQ.test(e.te || "")).slice(0, 15) : [];
  const kit = [...(info.kit || []).map((g) => [g, "Wikipedia"]), ...(info.kitW || []).map((g) => [g, "Wikidata"]), ...(info.kitP || []).map((g) => [g.g, g.s || "press"])];
  const rich = dop.length > 0 && (dir_.length > 0 || S.length > 0);
  if (rich) urls.push({ loc: url, freq: "weekly", pri: "0.5" });
  const bits = [dir_.length && "Directed by " + dir_.join(", "), dop.length && "cinematography by " + dop.join(", "), "selected at " + x.ev.slice(0, 3).map((v) => evName(v.e)).join(", ")].filter(Boolean);
  const body = (image ? `<img class="p" src="${esc(image)}" alt="Poster of ${esc(f.t)}" loading="lazy" referrerpolicy="no-referrer">` : "") + `<h1>${esc(f.t)}</h1>` + (f.o && f.o !== f.t ? `<p class="m">Original title: ${esc(f.o)}</p>` : "") +
    `<p class="lead">${esc(bits.join("; "))}.</p><ul>${dir_.length ? `<li>Director: ${esc(dir_.join(", "))}</li>` : ""}<li>Cinematography: ${dop.length ? dop.map((d) => DOPS.has(slug(d)) ? `<a href="../dop/${esc(slug(d))}.html">${esc(d)}</a>` : esc(d)).join(", ") : "not listed in the sources"}</li>${info.rel ? `<li>First release: ${esc(info.rel)}</li>` : ""}${info.ar ? `<li>Aspect ratio: ${esc(info.ar)}</li>` : ""}</ul>` +
    `<h2>Festivals &amp; awards</h2><ul>${x.ev.map((v) => `<li>${esc(evName(v.e))}${v.won.length ? " — ★ " + esc(v.won.join(", ")) : ""}</li>`).join("")}</ul>` +
    (kit.length ? `<h2>Camera, lenses and film</h2><ul>${kit.map(([g, src]) => `<li>${esc(g)} <span class="m">(${esc(src)})</span></li>`).join("")}</ul>` : "") +
    (S.length ? `<h2>Coverage</h2><ol>${S.map(storyLi).join("")}</ol>` : "") +
    `<p class="m">Details: <a href="https://en.wikipedia.org/wiki/${esc(encodeURIComponent(wp.replace(/ /g, "_")))}">Wikipedia</a>${info.im ? ` · <a href="https://www.imdb.com/title/${esc(info.im)}/">IMDb</a>` : ""}</p>`;
  filmPages.push([k, page({ url, hash: "films-" + k, title: f.t || wp, type: "video.movie", image, redirect: false, index: rich, body,
    desc: cut(bits.join(", ") + ".", 280),
    ld: { "@context": "https://schema.org", "@type": "Movie", name: f.t || wp, url, image: image || undefined,
      director: dir_.map((n) => ({ "@type": "Person", name: n })),
      contributor: dop.map((n) => ({ "@type": "Person", name: n, jobTitle: "Director of photography" })),
      genre: (info.g || f.g || []).length ? (info.g || f.g) : undefined,
      sameAs: [info.im && "https://www.imdb.com/title/" + info.im + "/", "https://en.wikipedia.org/wiki/" + encodeURIComponent(wp.replace(/ /g, "_"))].filter(Boolean) } })]);
}
writeAll("film", filmPages);
const FILMS = new Set(filmPages.map((p) => p[0]));

// ---- techniques and equipment (data/techniques.json, data/equipment.json)
const TQ = read("data/techniques.json", { topics: [] }), EQ = read("data/equipment.json", { items: [], categories: [] });
const tqPages = (TQ.topics || []).map((t) => {
  const re = termsRe(t.terms);
  const S = IDX.filter((e) => (t.rt || []).some((k) => (e.rt || []).includes(k)) || (t.tg || []).some((k) => (e.tg || []).includes(k)) || (re && re.test(txt(e))));
  const dc = {}; S.forEach((e) => (e.n || []).forEach((n) => { dc[n] = (dc[n] || 0) + 1; }));
  const D_ = Object.keys(dc).sort((a, b) => dc[b] - dc[a]).slice(0, 12);
  const url = SITE + "technique/" + t.id + ".html";
  urls.push({ loc: url, freq: "daily", pri: "0.6" });
  const body = `<h1>${esc(t.name)}</h1><p class="m">Cinematography technique · ${S.length} ${S.length === 1 ? "story" : "stories"} in the archive</p><p class="lead">${esc(t.def)}</p><p class="m">Editorial definition.</p>` +
    (S.length ? `<h2>Latest stories</h2><ol>${S.slice(0, 20).map(storyLi).join("")}</ol>` : "") +
    (D_.length ? `<h2>Cinematographers named</h2><ul>${D_.map((n) => `<li>${DOPS.has(slug(n)) ? `<a href="../dop/${esc(slug(n))}.html">${esc(n)}</a>` : esc(n)} <span class="m">${dc[n]}</span></li>`).join("")}</ul>` : "") +
    `<h2>Other topics</h2><ul>${TQ.topics.filter((x) => x.id !== t.id).map((x) => `<li><a href="${esc(x.id)}.html">${esc(x.name)}</a></li>`).join("")}</ul>`;
  return [t.id, page({ url, hash: "technique-" + t.id, title: t.name + ": cinematography technique", type: "website", redirect: false, body, desc: cut(t.def, 280),
    ld: { "@context": "https://schema.org", "@type": "DefinedTerm", name: t.name, description: t.def, url, inDefinedTermSet: SITE + "#techniques" } })];
});
writeAll("technique", tqPages);
const catName = Object.fromEntries((EQ.categories || []).map((c) => [c[0], c[1]]));
const eqPages = (EQ.items || []).map((g) => {
  const re = termsRe(g.terms);
  const S = re ? IDX.filter((e) => re.test(txt(e))) : [];
  const F = re ? Object.entries(FI).flatMap(([wp, info]) => { const src = []; if ((info.kit || []).some((k) => re.test(k))) src.push("Wikipedia"); if ((info.kitW || []).some((k) => re.test(k))) src.push("Wikidata"); (info.kitP || []).forEach((k) => { if (re.test(k.g)) src.push(k.s || "press"); }); return src.length ? [[wp, info, src]] : []; }) : [];
  const url = SITE + "equipment/" + g.id + ".html";
  const rich = S.length > 0 || F.length > 0;
  if (rich) urls.push({ loc: url, freq: "weekly", pri: "0.4" });
  const name = (g.maker ? g.maker + " " : "") + g.name;
  const body = `<h1>${esc(name)}</h1><p class="m">${esc(catName[g.cat] || "Equipment")}${g.maker ? " · maker: " + esc(g.maker) : ""}${httpUrl(g.site) ? ` · <a href="${esc(g.site)}">maker’s site</a>` : ""}</p>` +
    (F.length ? `<h2>Documented on films</h2><ul>${F.map(([wp, info, src]) => `<li><a href="${FILMS.has(slug(wp)) ? "../film/" + esc(slug(wp)) + ".html" : "https://en.wikipedia.org/wiki/" + esc(encodeURIComponent(wp.replace(/ /g, "_")))}"><i>${esc(wp.replace(/\s*\((?:\d{4} )?film\)$/, ""))}</i></a>${(info.dop || []).length ? " · DoP " + esc(info.dop.join(", ")) : ""} <span class="m">(source: ${esc(src.join(", "))})</span></li>`).join("")}</ul>` : "") +
    (S.length ? `<h2>Stories that name it</h2><ol>${S.slice(0, 20).map(storyLi).join("")}</ol><p class="m">Being named in a story is not proof that a cinematographer used it.</p>` : "");
  return [g.id, page({ url, hash: "equipment-" + g.id, title: name, type: "website", redirect: false, index: rich, body, desc: cut(`${name}: ${catName[g.cat] || "equipment"}. ${F.length} films with sourced mentions, ${S.length} stories in the archive.`, 280),
    ld: { "@context": "https://schema.org", "@type": "Product", name, brand: g.maker ? { "@type": "Brand", name: g.maker } : undefined, category: catName[g.cat], url } })];
});
writeAll("equipment", eqPages);

// ---- sitemap
fs.writeFileSync(path.join(dir, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.last ? `<lastmod>${u.last.slice(0, 10)}</lastmod>` : ""}<changefreq>${u.freq}</changefreq><priority>${u.pri}</priority></url>`).join("\n")}
</urlset>
`);

// ---- index.html: newest stories as plain links, and the JSON-LD block
const ixPath = path.join(dir, "index.html");
let ix = fs.readFileSync(ixPath, "utf8");
// The newest stories of both streams as on Home's latest news (no podcasts, Shorts, hidden, republisher or
// low-quality stories, nothing over 7 days old), newest first by effective time, grouped by day like the page
const snapAll = [...read("data/feed/latest.json", []), ...read("data/film/latest.json", [])];
const snapSeen = new Set();
const snap = snapAll.filter((x) => x && safeId(x.id) && x.t && !x.hid && !x.old && !synd(x) && !lowQ(x) && x.m !== "a" && x.k !== "Podcast" && !x.sh && eff(x) && now - eff(x) < 7 * 864e5 && !snapSeen.has(x.id) && snapSeen.add(x.id))
  .sort((a, b) => eff(b) - eff(a)).slice(0, SNAP);
const href = (x) => (seen.has(x.id) ? "s/" + x.id + ".html" : "#read-" + x.id);
const DAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayH = (t) => { const d = new Date(t); return DAYS_EN[d.getUTCDay()] + ", " + d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear(); };
let lastDay = "", snapHTML = "";
for (const x of snap) {
  const t = eff(x), k = new Date(t).toISOString().slice(0, 10);
  if (k !== lastDay) { snapHTML += `<h2 class="dayh">${esc(dayH(t))}</h2>`; lastDay = k; }
  snapHTML += `<article class="it row wide noimg snap-it"><div><h3><a href="${esc(href(x))}">${esc(cut(x.te || x.t, 200))}</a></h3><div class="meta"><span class="src">${esc(x.s || x.d || "")}</span><time datetime="${new Date(t).toISOString()}">${String(new Date(t).getUTCHours()).padStart(2, "0")}:${String(new Date(t).getUTCMinutes()).padStart(2, "0")} UTC</time></div></div></article>`;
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
console.log(`static: ${stories.length} story share pages, ${dopPages.length} DoP pages, ${filmPages.length} film pages, ${tqPages.length} technique pages, ${eqPages.length} equipment pages, sitemap ${urls.length} URLs, snapshot ${snap.length}`);
