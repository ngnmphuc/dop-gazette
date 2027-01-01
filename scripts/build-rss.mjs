// RSS 2.0 feed of the newest cinematography stories, written at build time next to index.html:
//   node scripts/build-rss.mjs <siteDir>     (reads <siteDir>/data/feed/latest.json, writes <siteDir>/feed.xml)
// Up to 100 stories, newest first as on the Latest page; titles in English where a translation exists. Links go
// to the original article (a Google News redirect goes to the story's page on the site instead).
import { ascIssueIndex, excludedPromo } from "../js/cinegate.js";
import { stripPublisher } from "./lib/dup-title.mjs";
import fs from "node:fs";
import path from "node:path";

const SITE = "https://ngnmphuc.github.io/dop-gazette/";
const MAX = 100;
const dir = process.argv[2];
if (!dir) { console.error("usage: node scripts/build-rss.mjs <siteDir>"); process.exit(2); }

// XML 1.0 allows only these characters; everything else (control characters from feeds) is dropped
const clean = (s) => String(s ?? "").replace(/[^\u0009\u000A\u000D -퟿-�\u{10000}-\u{10FFFF}]/gu, "");
const esc = (s) => clean(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const date = (s) => { const t = Date.parse(s || ""); return Number.isFinite(t) ? new Date(t).toUTCString() : ""; };
const httpUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };

const off = (() => { try { return JSON.parse(fs.readFileSync(path.join(dir, "data/feed/offfront.json"), "utf8")); } catch { return {}; } })();
const articles = (x) => x && !ascIssueIndex(x.t, x.u, x.te) && !off.duplicates?.[x.id];
const list = JSON.parse(fs.readFileSync(path.join(dir, "data/feed/latest.json"), "utf8")).filter(x => articles(x) && !off.ids?.[x.id]);
const film = (() => { try { return JSON.parse(fs.readFileSync(path.join(dir, "data/film/latest.json"), "utf8")).filter(x => articles(x) && !off.film?.[x.id]); } catch { return []; } })();
// Newest first by effective time (publication capped at collection), as on the site
const eff = (x) => { const p = Date.parse(x.p || ""), a = Date.parse(x.at || ""); return Number.isFinite(p) && Number.isFinite(a) ? Math.min(p, a) : Number.isFinite(p) ? p : Number.isFinite(a) ? a : 0; };
const byTime = (a, b) => eff(b) - eff(a);
const GCFG = (() => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "config", "gather.json"), "utf8")); } catch { return {}; } })();
const SY_D = GCFG.syndication?.domains || [], SY_S = GCFG.syndication?.sourcePattern ? new RegExp(GCFG.syndication.sourcePattern) : null;
const synd = (x) => { const d = String(x.d || "").toLowerCase().replace(/^www\./, ""); return SY_D.some((b) => d === b || d.endsWith("." + b)) || !!(SY_S && SY_S.test(String(x.s || "").trim())); };
const cine = list.filter((x) => x && !x.hid && !excludedPromo(x.t) && !excludedPromo(x.te) && !synd(x)).sort(byTime);
const every = (() => { const m = new Map(); for (const x of list.concat(film)) if (x && x.id && !x.hid && !excludedPromo(x.t) && !excludedPromo(x.te) && !synd(x) && !m.has(x.id)) m.set(x.id, x); return [...m.values()].sort(byTime); })();
const item = (x) => {
  const own = SITE + "#read-" + x.id;
  const link = httpUrl(x.u) || own;
  const desc = x.xe || x.x || "";
  return [
    "<item>",
    `<title>${esc(stripPublisher(x.te || x.t, x.s))}</title>`,
    `<link>${esc(link)}</link>`,
    `<guid isPermaLink="false">dop-gazette-${esc(x.id)}</guid>`,
    date(x.p || x.at) && `<pubDate>${date(x.p || x.at)}</pubDate>`,
    x.k && `<category>${esc(x.k)}</category>`,
    x.s && `<source url="${esc(SITE + "feed.xml")}">${esc(x.s)}</source>`,
    httpUrl(x.au) && `<enclosure url="${esc(httpUrl(x.au))}" length="0" type="audio/mpeg"/>`,
    `<description>${esc((desc ? desc + " " : "") + "Source: " + (x.s || x.d || "") + ". On The DoP Gazette: " + own)}</description>`,
    "</item>",
  ].filter(Boolean).join("");
};
// feed.xml keeps its old content (newest cinematography stories); the three topic feeds draw on both streams
const FEEDS = [
  ["feed.xml", "The DoP Gazette", "Cinematography news gathered automatically from the press, podcasts and YouTube.", cine, MAX, () => true],
  ["rss.xml", "The DoP Gazette", "Cinematography news gathered automatically from the press, podcasts and YouTube.", cine, MAX, () => true],
  ["rss-interviews.xml", "The DoP Gazette: Interviews", "Interviews, masterclasses and talks with cinematographers and filmmakers.", every, 50, (x) => /^(Interview|Masterclass)$/.test(x.k || "")],
  ["rss-podcasts.xml", "The DoP Gazette: Podcasts", "Podcast episodes on cinematography and filmmaking.", every, 50, (x) => x.m === "a" || x.k === "Podcast"],
  ["rss-gear.xml", "The DoP Gazette: Gear & Tech", "Cameras, lenses, lighting, color and other cinematography technology.", cine, 50, (x) => Array.isArray(x.tg) && x.tg.length > 0],
];
for (const [file, title, about, src, max, keep] of FEEDS) {
  const L = src.filter((x) => x && x.id && x.t && !x.gn && keep(x)).slice(0, max);
  const built = date(L[0] && L[0].at) || new Date().toUTCString();
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${esc(title)}</title>
<link>${SITE}</link>
<atom:link href="${SITE}${file}" rel="self" type="application/rss+xml"/>
<description>${esc(about)} Texts and images belong to their original publishers.</description>
<language>en</language>
<lastBuildDate>${built}</lastBuildDate>
<ttl>30</ttl>
${L.map(item).join("\n")}
</channel>
</rss>
`;
  fs.writeFileSync(path.join(dir, file), xml);
  console.log(`${file}: ${L.length} stories`);
}

// Releases & Drops RSS feed (rss-releases.xml) from data/home-video.json alerts
{
  const hv = (() => { try { return JSON.parse(fs.readFileSync(path.join(dir, "data/home-video.json"), "utf8")); } catch { return {}; } })();
  const alerts = (Array.isArray(hv.alerts) ? hv.alerts : []).filter((a) => a && a.id && a.t).slice(0, 50);
  const labelOf = { leak: "LEAK", release: "NEW HD+", tv_ep: "TV EP", upgrade: "BLURAY", sub_vi: "VI SUB", sub_en: "EN SUB" };
  const built = date((alerts[0] && alerts[0].at) || hv.updatedAt) || new Date().toUTCString();
  const relItems = alerts.map((a) => {
    const tag = labelOf[a.type] || String(a.type || "UPDATE").toUpperCase();
    const name = a.ep ? `${a.t} ${a.ep}` : `${a.t}${a.y ? ` (${a.y})` : ""}`;
    const titleParts = [`[${tag}] ${name}`];
    if (a.best) titleParts.push(a.best);
    const descParts = [name];
    if (a.best) descParts.push(`Quality: ${a.best}`);
    if (a.on) descParts.push(`Platform: ${a.on}`);
    if (a.sub && (a.sub.vi || a.sub.en)) {
      const subs = [a.sub.vi ? "VI" : "", a.sub.en ? "EN" : ""].filter(Boolean).join("/");
      descParts.push(`Subtitles: ${subs}`);
    }
    if (a.imdb) descParts.push(`IMDb: ${a.imdb}`);
    const link = SITE + "#releases";
    return [
      "<item>",
      `<title>${esc(titleParts.join(" · "))}</title>`,
      `<link>${esc(link)}</link>`,
      `<guid isPermaLink="false">dop-gazette-rel-${esc(a.id)}</guid>`,
      date(a.at) && `<pubDate>${date(a.at)}</pubDate>`,
      `<category>${esc(tag)}</category>`,
      `<description>${esc(descParts.join(" · ") + ". On The DoP Gazette: " + link)}</description>`,
      "</item>",
    ].filter(Boolean).join("");
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>The DoP Gazette: Releases &amp; Drops</title>
<link>${SITE}#releases</link>
<atom:link href="${SITE}rss-releases.xml" rel="self" type="application/rss+xml"/>
<description>Automatic alerts for verified clean HD+ releases, early Leaks, Blu-ray / REMUX upgrades, and EN/VI subtitles on The DoP Gazette.</description>
<language>en</language>
<lastBuildDate>${built}</lastBuildDate>
<ttl>30</ttl>
${relItems.join("\n")}
</channel>
</rss>
`;
  fs.writeFileSync(path.join(dir, "rss-releases.xml"), xml);
  console.log(`rss-releases.xml: ${alerts.length} alerts`);
}

