#!/usr/bin/env node
// Kiểm thử gom tin không cần mạng: dựng máy chủ giả trả về RSS/JSON mẫu, chạy gather.mjs trên bản sao của repo.
// Cách chạy: node scripts/test-gather.mjs
import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const now = Date.now();
const d = (days) => new Date(now - days * 86400000).toUTCString();
const iso = (days) => new Date(now - days * 86400000).toISOString();

const rss = (title, items) => `<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:News="https://www.bing.com/news"><channel><title>${title}</title>${items
  .map((i) => `<item><title><![CDATA[${i.t}]]></title><link>${i.l.replace(/&/g, "&amp;")}</link><pubDate>${i.p}</pubDate><description><![CDATA[${i.x || ""}]]></description>${i.src ? `<source url="${i.su}">${i.src}</source>` : ""}${i.ns ? `<News:Source>${i.ns}</News:Source>` : ""}${i.img ? `<media:content url="${i.img}" medium="image"/>` : ""}${i.bimg ? `<News:Image>${i.bimg}</News:Image>` : ""}${i.du ? `<itunes:duration>${i.du}</itunes:duration>` : ""}${i.enc ? `<enclosure url="${i.enc}" length="1" type="audio/mpeg"/>` : ""}</item>`)
  .join("")}</channel></rss>`;

let round = 0;
const hits = { blocked: {} }; // requests to the refusing site's pages (and the reader for them), by run
function respond(target) {
  const u = new URL(target);
  const h = u.hostname;
  if (h.endsWith("bing.com")) {
    const q = u.searchParams.get("q") || "";
    return ["application/rss+xml", rss("Bing: " + q, [
      { t: `Roger Deakins on lighting 1917: an interview (${q.slice(0, 12)})`, l: "http://www.bing.com/news/apiclick.aspx?ref=FexRss&aid=&tid=x&url=" + encodeURIComponent("https://www.indiewire.com/features/roger-deakins-interview-123/?utm_source=rss") + "&c=1", p: d(1), x: "The cinematographer talks about practical lights and the long takes.", ns: "IndieWire", bimg: "https://www.bing.com/th?id=OVFT.test&amp;pid=News" },
      { t: "Stock market rallies on Friday", l: "http://www.bing.com/news/apiclick.aspx?url=" + encodeURIComponent("https://example.com/markets"), p: d(0), x: "Unrelated.", ns: "Example" },
      { t: "Ari Wegner to shoot new Jane Campion film", l: "http://www.bing.com/news/apiclick.aspx?url=" + encodeURIComponent("https://deadline.com/2026/11/ari-wegner-jane-campion-1236/"), p: d(2), x: "The Power of the Dog cinematographer reunites with Campion.", ns: "Deadline" },
      { t: "Old interview with Gordon Willis, cinematographer", l: "http://www.bing.com/news/apiclick.aspx?url=" + encodeURIComponent("https://example.org/willis"), p: d(400), x: "Old." },
    ])];
  }
  // Google News article page (signature) and batchexecute (publisher link); the article id comes in the POST body
  if (h === "news.google.com" && u.pathname.startsWith("/articles/")) return ["text/html", `<html><c-wiz><div jscontroller="x" data-n-a-sg="SIG${u.pathname.length}" data-n-a-ts="1764480000"></div></c-wiz></html>`];
  if (h === "news.google.com" && u.pathname.includes("batchexecute")) {
    const id = (decodeURIComponent(reqBody).match(/CBMi[\w-]+/) || ["x"])[0];
    const link = id.endsWith("0") ? "https://baomau.vn/tag/phim" : "https://baomau.vn/bai-" + id.slice(-8) + ".html";
    return ["application/json", ")]}'\n\n" + JSON.stringify([["wrb.fr", "Fbv4je", JSON.stringify(["garturlres", link, 1]), null, null, null, "generic"]])];
  }
  if (h === "news.google.com") {
    const q = u.searchParams.get("q") || "";
    const hl = u.searchParams.get("hl");
    const t = hl === "vi" ? "Đạo diễn hình ảnh K'Linh Nguyễn chia sẻ về phim mới" : hl === "ko" ? "촬영감독 홍경표 인터뷰: 빛을 다루는 법" : hl === "ja" ? "撮影監督インタビュー：宮川一夫の仕事" : `Directeur de la photographie : entretien (${q.slice(0, 10)})`;
    return ["application/rss+xml", rss("Google News", [
      { t: t + " - Báo Mẫu", l: "https://news.google.com/rss/articles/CBMiAU_yqLN" + Buffer.from(t).toString("hex").slice(0, 20) + "?oc=5", p: d(1), x: `<a href="x">${t}</a>&nbsp;<font>Báo Mẫu</font>`, src: "Báo Mẫu", su: "https://baomau.vn" },
    ])];
  }
  if (h === "itunes.apple.com") {
    const ent = u.searchParams.get("entity");
    const term = u.searchParams.get("term");
    if (ent === "podcast") {
      return ["application/json", JSON.stringify({ results: [
        { collectionName: "Team Deakins", artistName: "Roger & James Deakins", feedUrl: "https://teamdeakins.libsyn.com/rss", collectionViewUrl: "https://podcasts.apple.com/us/podcast/team-deakins/id1?uo=4" },
        { collectionName: "The Cinematography Podcast", feedUrl: "https://feeds.example.com/camnoir", collectionViewUrl: "https://podcasts.apple.com/us/podcast/x/id2" },
        { collectionName: "Cinematography Conversations " + term.length, feedUrl: "https://feeds.example.com/cc" + term.length },
        { collectionName: "Cooking Show", feedUrl: "https://feeds.example.com/cook" },
      ] })];
    }
    return ["application/json", JSON.stringify({ results: [
      { trackName: "Episode 88: Linus Sandgren, cinematographer", collectionName: "Film Craft Talk", releaseDate: iso(3), trackViewUrl: "https://podcasts.apple.com/us/podcast/film-craft/id9?i=1000&uo=4", trackTimeMillis: 3725000, shortDescription: "On shooting La La Land." },
      { trackName: "Gardening tips", collectionName: "Garden", releaseDate: iso(1), trackViewUrl: "https://podcasts.apple.com/us/podcast/garden/id8?i=2" },
    ] })];
  }
  if (h === "teamdeakins.libsyn.com") {
    const eps = [{ t: "Nikolaus Summerer - Cinematographer", l: "https://teamdeakins.libsyn.com/nikolaus-summerer-cinematographer", p: d(5), du: "1:05:12" }, { t: "Greig Fraser - Cinematographer", l: "https://teamdeakins.libsyn.com/greig-fraser", p: d(12), du: "3912" }];
    if (round > 0) eps.unshift({ t: "Rina Yang - Cinematographer", l: "https://teamdeakins.libsyn.com/rina-yang", p: d(0), du: "58:00" });
    // Episode audio files appear from the second run: older episodes get them through the backfill
    if (round > 0) eps.forEach((e) => (e.enc = e.l.replace("teamdeakins.libsyn.com", "traffic.libsyn.com/teamdeakins") + ".mp3"));
    return ["application/rss+xml", rss("Team Deakins", eps)];
  }
  if (h === "feeds.example.com") return ["application/rss+xml", rss("Podcast " + u.pathname, [{ t: "Ep. 12 with a camera operator " + u.pathname, l: "https://example.com" + u.pathname + "/12", p: d(2) }])];
  if (h === "www.youtube.com" && u.pathname.startsWith("/@")) {
    if (u.pathname.includes("Panavision")) return [404];
    return ["text/html", `<html><link rel="alternate" type="application/rss+xml" href="https://www.youtube.com/feeds/videos.xml?channel_id=UC${"a".repeat(21)}${u.pathname.length % 10}"></html>`];
  }
  if (h === "www.youtube.com" && u.pathname === "/feeds/videos.xml") {
    const id = u.searchParams.get("channel_id");
    return ["application/atom+xml", `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/"><title>Channel ${id.slice(-3)}</title><entry><id>yt:video:${id.slice(-5)}1</id><yt:videoId>${id.slice(-5)}1</yt:videoId><title>How Greig Fraser shot Dune: cinematography breakdown ${id.slice(-2)}</title><link rel="alternate" href="https://www.youtube.com/watch?v=${id.slice(-5)}1"/><published>${iso(2)}</published><media:group><media:description>Behind the scenes with the DP.</media:description></media:group></entry><entry><title>Unboxing a phone #shorts</title><link rel="alternate" href="https://www.youtube.com/watch?v=zz${id.slice(-3)}"/><published>${iso(1)}</published></entry></feed>`];
  }
  if (h === "theasc.com") return [404];
  // A site that refuses servers: its feed works, its pages answer 403 and Jina Reader 451 (thumbnail breaker)
  if (h === "blocked.example") {
    hits.blocked[round] = (hits.blocked[round] || 0) + (/\/feed\/?$/.test(u.pathname) ? 0 : 1);
    if (/\/feed\/?$/.test(u.pathname)) return ["application/rss+xml", rss("Blocked", [{ t: "Cinematographer interview on anamorphic lenses " + round, l: "https://blocked.example/craft/" + round, p: d(0), x: "The director of photography on lighting." }])];
    return [403];
  }
  // Google Translate (gather.mjs translateItems): the Korean headline (gathered on run 2) gets an answer that cannot
  // be right ("en", the text unchanged) twice, as the endpoint gave for Chinese and Vietnamese headlines in Dec 2026;
  // the third request gets a real translation
  if (h === "translate.googleapis.com") {
    const q = u.searchParams.get("q") || "";
    if (/촬영감독 홍경표/.test(q)) { hits.trKo = (hits.trKo || 0) + 1; return ["application/json", JSON.stringify(hits.trKo <= 2 ? [[[q, q, null, null, 10]], null, "en"] : [[["Cinematographer Hong Kyung-pyo interview: how to handle light", q, null, null, 10]], null, "ko"])]; }
    return ["application/json", JSON.stringify([[["EN " + q.slice(0, 80), q, null, null, 10]], null, ""])];
  }
  if (h === "r.jina.ai" && target.includes("blocked.example")) { hits.blocked[round] = (hits.blocked[round] || 0) + 1; return [451]; }
  if (h === "vnexpress.net") return ["application/rss+xml", rss("VnExpress", [{ t: "Đạo diễn hình ảnh Nguyễn Vinh Phúc kể chuyện quay phim", l: "https://vnexpress.net/dao-dien-hinh-anh-123.html", p: d(1) }, { t: "Ca sĩ ra mắt MV mới", l: "https://vnexpress.net/ca-si-456.html", p: d(1) }])];
  const path = u.pathname;
  if (path === "/" || path === "") return ["text/html", `<html lang="en"><head><title>${h}</title><link rel="alternate" type="application/rss+xml" href="/feed/"></head><body></body></html>`];
  if (!/\/(feed|rss)\b|\.xml\/?$|\.rss$|backend|full-rss/.test(path + u.search)) {
    return ["text/html", `<html><head><meta property="og:title" content="x"><meta property="og:image" content="/img/${path.length}.jpg"></head><body>…</body></html>`];
  }
  return ["application/rss+xml", rss("Feed " + h, [
    { t: `${h}: cinematographer interview about anamorphic lenses`, l: `https://${h}/craft/interview-${round}-${h.length}`, p: d(1), x: "A conversation with the director of photography.", img: h.length % 2 ? `https://${h}/wp-content/uploads/a${round}.jpg` : "" },
    { t: `${h}: box office weekend`, l: `https://${h}/news/box-office`, p: d(1) },
  ])];
}

let reqBody = "";
const server = http.createServer(async (req, res) => {
  const target = decodeURIComponent(req.url.slice(1));
  reqBody = "";
  for await (const c of req) reqBody += c;
  try {
    const [type, body] = respond(target);
    if (!body) {
      res.writeHead(type || 404);
      return res.end();
    }
    res.writeHead(200, { "Content-Type": type });
    res.end(body);
  } catch (e) {
    res.writeHead(500);
    res.end(String(e));
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "gather-test-"));
for (const p of ["scripts", "config", "data", "js"]) await fs.cp(path.join(ROOT, p), path.join(tmp, p), { recursive: true });
await fs.rm(path.join(tmp, "data", "feed"), { recursive: true, force: true });

const AWARD_PER_RUN = 40;
// The refusing site as a core feed of the test copy
{
  const gp = path.join(tmp, "config", "gather.json");
  const g = JSON.parse(await fs.readFile(gp, "utf8"));
  g.feeds.push({ id: "blocked-test", name: "Blocked Test", url: "https://blocked.example/feed/", core: true });
  // awardPerRun: the live watchlist had 34 award-season names on 11 Dec 2026 and about 110 on 24 Dec; the 5 test runs
  // must go round all of them, or the test fails on the size of the live data, not on the code
  g.limits = { ...(g.limits || {}), translatePerRun: 500, translateBackfill: 500, awardPerRun: AWARD_PER_RUN }; // every headline is translated on its first run
  await fs.writeFile(gp, JSON.stringify(g));
}
// Film press archive: a day file older than the retention (365 days) is deleted, a recent one is kept and merged
{
  const fd = path.join(tmp, "data", "film", "days");
  await fs.mkdir(fd, { recursive: true });
  await fs.writeFile(path.join(fd, iso(400).slice(0, 10) + ".json"), JSON.stringify([{ id: "fold0000001", t: "Old film story", u: "https://example.com/old", s: "Old", at: iso(400) }]));
  // Day files are named by the day in Vietnam (UTC+7): between 17:00 and 24:00 UTC the UTC day put the story in the wrong file
  const keptStory = { id: "fkeep000001", t: "Kept film story", u: "https://example.com/kept", s: "Kept", at: iso(3) };
  await fs.writeFile(path.join(fd, iso(3 - 7 / 24).slice(0, 10) + ".json"), JSON.stringify([keptStory, { id: "fkind000001", t: "IRONGLASS ADAPTERS adds three new lenses to its RED P Limited Edition Set", u: "https://example.com/lens", s: "Kept", at: iso(3), k: "BTS", m: "t" }, { id: "fkind000002", t: "Kept by hand", u: "https://example.com/hand", s: "Kept", at: iso(3), k: "BTS", m: "t", ov: { k: "BTS" } }]));
  // The fixture's mock sources intentionally return cinematography stories, not general film-press stories.
  // Seed the rolling film latest list so this test exercises the real archive → latest → day-file invariant.
  await fs.writeFile(path.join(tmp, "data", "film", "latest.json"), JSON.stringify([keptStory]));
}
// A camera-prize nominee in award season (scripts/award-watch.mjs record): searched first by every run
{
  const wp = path.join(tmp, "data", "watchlist.json");
  const w = JSON.parse(await fs.readFile(wp, "utf8"));
  w.names.push({ hints: [], id: "award-test-dop", name: "Award Test Dop", note: "Nominated: Test Awards 2027", src: "award", aw: [{ e: "test-2027", n: "Test Awards 2027", a: "Best Cinematography", film: "Test Film", won: false, from: iso(5).slice(0, 10), to: iso(-30).slice(0, 10) }] });
  w.names.push({ hints: [], id: "past-award-dop", name: "Past Award Dop", note: "", src: "award", aw: [{ e: "old-2025", n: "Old 2025", a: "Best Cinematography", from: iso(400).slice(0, 10), to: iso(300).slice(0, 10) }] });
  // The Korean headline of the translation test comes from the search for Hong Kyung-pyo and needs three of the five runs:
  // he is first in line here, whatever the live watchlist holds (26 Dec 2026: his real award season ended the day
  // before, he was first searched in run 4, and only two translations could be tried)
  const kr = w.names.find((x) => x.id === "hong-kyung-pyo") || { id: "hong-kyung-pyo", name: "Hong Kyung-pyo", note: "" };
  w.names = [{ ...kr, hints: ["ko:홍경표"], aw: [{ e: "test-2027", n: "Test Awards 2027", a: "Best Cinematography", won: false, from: iso(5).slice(0, 10), to: iso(-30).slice(0, 10) }] }, ...w.names.filter((x) => x !== kr)];
  await fs.writeFile(wp, JSON.stringify(w));
}
const env = { ...process.env, GATHER_REWRITE: `http://127.0.0.1:${port}/` };
function run() {
  return new Promise((resolve, reject) => {
    import("node:child_process").then(({ execFile }) => {
      execFile(process.execPath, [path.join(tmp, "scripts", "gather.mjs")], { env, timeout: 120000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) {
          const details = [
            `Gather subprocess failed (${err.code || err.signal || err.message})`,
            stderr && `STDERR:\\n${stderr}`,
            stdout && `STDOUT:\\n${stdout}`,
          ].filter(Boolean).join("\\n\\n");
          reject(new Error(details));
        } else resolve(stdout);
      });
    });
  });
}
for (round = 0; round < 5; round++) {
  console.log(`\n===== Lần ${round + 1} =====`);
  console.log(await run());
  if (round === 0) {
    // A previous video filter removed these from latest, but retained the day file.
    const dir = path.join(tmp, "data", "feed");
    const [{ at }] = JSON.parse(await fs.readFile(path.join(dir, "latest.json"), "utf8"));
    const file = path.join(dir, "days", new Date(Date.parse(at) + 7 * 3600000).toISOString().slice(0, 10) + ".json");
    const rows = JSON.parse(await fs.readFile(file, "utf8"));
    const clip = { at, p: at, s: "YouTube", d: "youtube.com", v: "gnews", m: "v", n: ["Caleb Deschanel"] };
    rows.push(
      { ...clip, id: "fdf511d884f", t: "WILDWOOD | The Art of Cinematography with Caleb Deschanel", u: "https://www.youtube.com/watch?v=WBqbf5Fx9MI" },
      { ...clip, id: "fddbc233c76", t: "Baby Shower Candid Cinematography", u: "https://www.youtube.com/watch?v=6dhTU07n54c" });
    await fs.writeFile(file, JSON.stringify(rows));
  }
}
const feed = path.join(tmp, "data", "feed");
const files = await fs.readdir(path.join(feed, "days"));
const day = JSON.parse(await fs.readFile(path.join(feed, "days", files[0]), "utf8"));
const ids = new Set(day.map((x) => x.id));
console.log("Ngày:", files, "số tin:", day.length, "id trùng:", day.length - ids.size);
const urls = day.map((x) => x.u);
console.log("Có link Bing gốc chưa giải mã:", urls.some((u) => u.includes("bing.com")));
console.log("Có tin chứng khoán (lẽ ra bị lọc):", day.some((x) => /stock market/i.test(x.t)));
console.log("Có tin cũ 400 ngày (lẽ ra bị lọc):", day.some((x) => /gordon willis/i.test(x.t)));
console.log("Có video #shorts (lẽ ra bị lọc):", day.some((x) => /#shorts/i.test(x.t)));
console.log("Team Deakins:", day.filter((x) => x.f === "team-deakins").map((x) => x.t + " [" + x.du + "]"));
console.log("Khớp watchlist:", [...new Set(day.flatMap((x) => x.n || []))]);
console.log("Loại:", day.reduce((m, x) => ((m[x.k] = (m[x.k] || 0) + 1), m), {}));
const state = JSON.parse(await fs.readFile(path.join(feed, "state.json"), "utf8"));
console.log("Nguồn lỗi:", Object.entries(state.feeds).filter(([, h]) => !h.ok).map(([k, h]) => k + " (" + h.lastErr + ")"));
console.log("Podcast tự tìm thấy:", state.discovered.podcasts.map((p) => p.name));
const domains = JSON.parse(await fs.readFile(path.join(feed, "domains.json"), "utf8"));
console.log("Tên miền mới:", Object.keys(domains.items));
const latest = JSON.parse(await fs.readFile(path.join(feed, "latest.json"), "utf8"));
console.log("Có ảnh:", latest.filter((x) => x.i).length + "/" + latest.length, "· ví dụ:", [...new Set(latest.filter((x) => x.i).map((x) => x.v + " " + x.i.slice(0, 50)))].slice(0, 6));
console.log("Không lấy được ảnh (ni):", latest.filter((x) => x.ni).length);
console.log("RSS tự tìm thấy:", (state.auto?.feeds || []).map((f) => f.id + " ← " + f.from).slice(0, 8), "tổng", (state.auto?.feeds || []).length);
console.log("Thư mục thử:", tmp);
server.close();

// ---------- assertions (exit 1 on failure) ----------
const fails = [];
const check = (ok, msg) => { console.log((ok ? "  ok   " : "  FAIL ") + msg); if (!ok) fails.push(msg); };
const all = [];
check(latest.filter(x => x.id === "fdf511d884f").length === 1 && !latest.some(x => x.id === "fddbc233c76"),
  "reconsider recent archived videos once without reintroducing off-topic footage");
for (const f of files) all.push(...JSON.parse(await fs.readFile(path.join(feed, "days", f), "utf8")));
check(all.length > 0, `stories gathered (${all.length})`);
check(new Set(all.map((x) => x.id)).size === all.length, "no duplicate story id");
check(!all.some((x) => (x.u || "").includes("bing.com")), "Bing redirect links are resolved");
check(!all.some((x) => /stock market/i.test(x.t)), "off-topic story (stock market) is left out");
check(!all.some((x) => /gordon willis/i.test(x.t)), "a 400-day-old story is left out");
check(!all.some((x) => /#shorts/i.test(x.t)), "#shorts tags are removed from titles");
check(!all.some((x) => /vnexpress\.net/.test(x.u || "")), "blocked domains (vnexpress.net) are not gathered");
const runsJ = JSON.parse(await fs.readFile(path.join(feed, "runs.json"), "utf8"));
const r0 = runsJ[0];
check(runsJ.length === 5, `one runs.json entry per run (${runsJ.length})`);
check(r0.rej && typeof r0.rej.seen === "number" && r0.rej.seen > 0, `runs.json records rejected items by reason (${JSON.stringify(r0.rej)})`);
check(r0.rej && r0.rej.notCine > 0, "off-topic items are counted as rejected");
const ih = state.imgHosts && state.imgHosts["blocked.example"];
check(!!(ih && ih.until && Date.parse(ih.until) > Date.now()), `a site that refuses every thumbnail request is rested (${JSON.stringify(ih)})`);
check((hits.blocked[4] || 0) === 0, `no thumbnail request to the rested site on the next run (${hits.blocked[4] || 0}; earlier runs ${[0, 1, 2, 3].map((k) => hits.blocked[k] || 0).join("/")})`);
check((r0.imgSkip || 0) > 0, `the run reports the stories it did not try (${r0.imgSkip || 0})`);
check(all.some((x) => /blocked\.example/.test(x.u)), "the rested site's stories are still gathered");
check(latest.filter((x) => x.i).length > 0, "thumbnails are found on pages that give one");
{
  const fd = path.join(tmp, "data", "film", "days");
  const files = (await fs.readdir(fd)).sort();
  const fi = JSON.parse(await fs.readFile(path.join(tmp, "data", "film", "index.json"), "utf8"));
  const fl = JSON.parse(await fs.readFile(path.join(tmp, "data", "film", "latest.json"), "utf8"));
  const inDays = new Set(), twice = [];
  for (const f of files) for (const x of JSON.parse(await fs.readFile(path.join(fd, f), "utf8"))) { if (inDays.has(x.id)) twice.push(f.slice(0, 10) + " " + x.id + " " + x.t); inDays.add(x.id); }
  check(!files.includes(iso(400).slice(0, 10) + ".json"), "film press day older than 365 days is deleted");
  check(inDays.has("fkeep000001"), "a recent film press day keeps stories that left latest.json");
  const kept = JSON.parse(await fs.readFile(path.join(fd, iso(3 - 7 / 24).slice(0, 10) + ".json"), "utf8"));
  check(kept.find((x) => x.id === "fkind000001")?.k === "News", "an archived story typed under old rules is typed again (BTS → News)");
  check(kept.find((x) => x.id === "fkind000002")?.k === "BTS", "a story typed by hand (override) keeps its type");
  check(fl.length > 0 && fl.every((x) => inDays.has(x.id)), `every film press story in latest.json is in a day file (${fl.length})`);
  check(fi.keepDays === 365 && fi.days.length === files.length && fi.total === inDays.size, `film/index.json lists the days (${fi.days.length} of ${files.length} days, ${fi.total} of ${inDays.size} stories${twice.length ? "; twice: " + twice.slice(0, 3).join(" | ") : ""})`);
}
{
  const ko = all.find((x) => /촬영감독 홍경표/.test(x.t)), ja = all.find((x) => /撮影監督インタビュー/.test(x.t));
  check(!!ko && hits.trKo === 3 && ko.te === "Cinematographer Hong Kyung-pyo interview: how to handle light" && ko.tr === "ko" && ko.trn === 2, `a translation answer that cannot be right ("en" for a Korean headline) is tried again on later runs (${hits.trKo} requests; ${ko ? JSON.stringify({ tr: ko.tr, trn: ko.trn, te: ko.te }) : "no story"})`);
  check(!!ja && /^EN /.test(ja.te || "") && !ja.trn, `other headlines are translated on their first run (${ja ? ja.te : "no story"})`);
}
const awr = runsJ.filter((r) => r.award);
check(awr.length === runsJ.length && awr.every((r) => r.award.searched.length === Math.min(AWARD_PER_RUN, r.award.active)), `every run searches award-season names first (${awr.map((r) => r.award.searched.length + "/" + r.award.active).join(", ")})`);
check(awr.some((r) => r.award.searched.includes("Award Test Dop")), "the rotation reaches a newly added nominee");
check(!runsJ.some((r) => r.award && r.award.searched.includes("Past Award Dop")), "a nominee whose season has ended is not searched first");
console.log(fails.length ? `Gather test: ${fails.length} failures` : "Gather test: all passed");
process.exit(fails.length ? 1 : 0);
