// RSS 2.0 feed of the newest cinematography stories, written at build time next to index.html:
//   node scripts/build-rss.mjs <siteDir>     (reads <siteDir>/data/feed/latest.json, writes <siteDir>/feed.xml)
// Up to 100 stories, newest first as on the Latest page; titles in English where a translation exists. Links go
// to the original article (a Google News redirect goes to the story's page on the site instead).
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

const list = JSON.parse(fs.readFileSync(path.join(dir, "data/feed/latest.json"), "utf8"));
const items = list.filter((x) => x && x.id && x.t && !x.gn).slice(0, MAX).map((x) => {
  const own = SITE + "#read-" + x.id;
  const link = httpUrl(x.u) || own;
  const desc = x.xe || x.x || "";
  return [
    "<item>",
    `<title>${esc(x.te || x.t)}</title>`,
    `<link>${esc(link)}</link>`,
    `<guid isPermaLink="false">dop-gazette-${esc(x.id)}</guid>`,
    date(x.p || x.at) && `<pubDate>${date(x.p || x.at)}</pubDate>`,
    x.k && `<category>${esc(x.k)}</category>`,
    x.s && `<source url="${esc(SITE + "feed.xml")}">${esc(x.s)}</source>`,
    `<description>${esc((desc ? desc + " " : "") + "Source: " + (x.s || x.d || "") + ". On The DoP Gazette: " + own)}</description>`,
    "</item>",
  ].filter(Boolean).join("");
});
const built = date(list[0] && (list[0].at || list[0].p)) || new Date().toUTCString();
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>The DoP Gazette</title>
<link>${SITE}</link>
<atom:link href="${SITE}feed.xml" rel="self" type="application/rss+xml"/>
<description>Cinematography news gathered automatically from the press, podcasts and YouTube. Texts and images belong to their original publishers.</description>
<language>en</language>
<lastBuildDate>${built}</lastBuildDate>
<ttl>30</ttl>
${items.join("\n")}
</channel>
</rss>
`;
fs.writeFileSync(path.join(dir, "feed.xml"), xml);
console.log(`feed.xml: ${items.length} stories`);
