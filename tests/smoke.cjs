// Browser smoke test of a built site, run in CI before every deploy (and locally):
//   node tests/smoke.cjs <site dir>
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(process.argv[2] || ".");
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json", ".xml": "application/xml", ".txt": "text/plain" };
const QUICK = !!process.env.SMOKE_QUICK;
const overrides = new Map();
const failing = new Set();
const damaged = new Set();
let allDataDown = false;
let newVersion = "";
const server = http.createServer((req, res) => {
  const u0 = req.url.split("?")[0];
  if (overrides.has(u0)) { res.writeHead(200, { "content-type": "application/json" }); return res.end(overrides.get(u0)); }
  if (failing.has(u0) || (allDataDown && u0.startsWith("/data/"))) { res.writeHead(500); return res.end(); }
  if (damaged.has(u0)) { const t = fs.readFileSync(path.join(ROOT, u0)); res.writeHead(200, { "content-type": "application/json" }); return res.end(t.subarray(0, Math.floor(t.length / 2))); }
  const p = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html");
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  if (newVersion && /\.(html|js)$/.test(p) && !/sw\.js$/.test(p)) return res.end(fs.readFileSync(p, "utf8").replace(/\?v=[\w-]+/g, "?v=" + newVersion));
  fs.createReadStream(p).pipe(res);
});
const fails = [], warns = [];
const check = (ok, msg, level = "critical") => {
  if (!ok) (level === "warning" ? warns : fails).push(msg);
  console.log((ok ? "  ok   " : level === "warning" ? "  WARN " : "  FAIL ") + msg);
};
server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}/index.html`;
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => { const u = new URL(r.request().url()); return u.hostname === "image.tmdb.org" ? r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pXcAAAAASUVORK5CYII=", "base64") }) : r.abort(); });
    const p = await ctx.newPage(); const errs = [];
    const watch = (pg) => {
      // Bound navigation and locator waits so a stalled local page cannot occupy the deploy queue indefinitely.
      pg.setDefaultNavigationTimeout(15000);
      pg.setDefaultTimeout(10000);
      pg.on("pageerror", (e) => errs.push(String(e)));
      pg.on("console", (m) => { if (m.type() !== "error") return; const u = (m.location() || {}).url || ""; if (/Failed to load resource/.test(m.text()) && (!/^http:\/\/localhost/.test(u) || /HTTP 500|status of 500/.test(m.text()) || failingNow)) return; errs.push("console.error: " + m.text()); });
    };
    let failingNow = false;
    const badReq = [];
    const watchReq = (pg) => pg.on("response", (r) => { const u = new URL(r.url()); if (u.hostname === "localhost" && r.status() >= 400 && !failingNow && !failing.has(u.pathname)) badReq.push(r.status() + " " + u.pathname); });
    watch(p); watchReq(p);
    const go = async (h, wait = 900) => { await p.goto(base + "#" + h); await p.waitForTimeout(wait); };
    const h1 = () => p.evaluate(() => [...document.querySelectorAll("h1")].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()));
    await go("home", 1500);
    check(await p.evaluate(() => document.querySelectorAll("#v-home .it").length > 5), "home lists stories");
    check(await p.evaluate(() => !/Loading/.test(document.getElementById("uRun").textContent) && /updated/i.test(document.getElementById("uRun").textContent)), "header shows the last update");
    check(await p.evaluate(() => !document.querySelector(".admin-el, #addForm, #adminExit, #domBody, a[href='#log']")), "owner-only tools are absent from the public page");
    await p.goto(base + "?admin=1#watchlist"); await p.waitForTimeout(900);
    check(await p.evaluate(() => !!document.querySelector("#addForm") && !!document.querySelector("#adminExit")), "admin mode shows the owner tools");
    await go("sources-health", 1800);
    check(await p.evaluate(() => !!document.querySelector("#healthBox #gLog")), "admin mode: the gather log sits in Sources › Pipeline health");
    await p.click("#adminExit"); await p.waitForTimeout(300);
    check(await p.evaluate(() => !document.querySelector(".admin-el, #addForm, #adminExit")), "Exit removes the owner tools");
    await go("home", 900);
    for (const r of ["films", "home-cinematography", "home-case-studies", "home-gear-optics", "home-film-color", "home-societies", "home-production", "home-film-crafts", "home-film-festivals", "home-criticism", "home-crafts", "home-reviews", "home-boxoffice", "home-tech", "videos", "latest", "watchlist", "tech", "festivals", "reels", "podcasts", "film", "search", "archive", "sources", "log", "archive-picks", "story-old", "latest-bts", "latest-projects", "dop-roger-deakins"]) {
      await go(r);
      const hs = await h1();
      const all = await p.evaluate(() => document.querySelectorAll("h1").length);
      check(hs.length === 1 && all === 1, `#${r}: one visible h1 and one in the document (${hs.join(" | ") || "none"}; ${all} in all)`);
    }
    for (const [r, sel, what] of [["home-gear-optics", "#listBody .it", "Gear & Optics stories"], ["videos", "#rlFeed .vcard", "videos"], ["podcasts", "#podList .it, #podList li, #podList article", "podcast episodes"], ["home-cinematography", "#listBody .it", "Cinematography stories"], ["watchlist", "#watchBody tr", "watchlist names"]]) {
      await go(r, 1200);
      const n = await p.evaluate((sel) => document.querySelectorAll(sel).length, sel);
      check(n > 0, `#${r} shows ${what} (${n})`, r === "watchlist" ? "critical" : "warning");
    }
    await go("videos", 1200);
    if (await p.evaluate(() => document.querySelectorAll("#rlFeed .vcard").length)) {
      const g = await p.evaluate(() => { const t = document.querySelector("#rlFeed .vthumb").getBoundingClientRect(); return { ar: t.width / t.height, frames: document.querySelectorAll("iframe").length, chips: [...document.querySelectorAll("#rlChips button")].map((b) => b.textContent.replace(/\s*\d+$/, "")).join("|"), mode: document.getElementById("rlGrid").getAttribute("aria-pressed") }; });
      check(Math.abs(g.ar - 16 / 9) < 0.05 && g.frames === 0 && g.mode === "true", `Videos opens as a 16:9 grid without a player (ratio ${g.ar.toFixed(2)})`);
      const chipList = g.chips.split("|");
      const knownChips = ["All", "Interviews & Talks", "Lighting & Gaffing", "Camera & Lenses", "Color & Post", "Festivals & Roundtables", "Shorts"];
      check(chipList[0] === "All" && chipList.slice(1).every((c) => knownChips.includes(c)), `Videos filter chips are valid (${g.chips})`);
      await p.click("#rlFeed .vcard .vthumb"); await p.waitForTimeout(500);
      const th = await p.evaluate(() => ({ h: location.hash, frames: document.querySelectorAll("#rlStage iframe").length, stage: !document.getElementById("rlStage").hidden, pressed: document.getElementById("rlTheater").getAttribute("aria-pressed") }));
      check(/^#videos-/.test(th.h) && th.frames === 1 && th.stage && th.pressed === "true", "a video click opens Theater with one player and #videos-<id>");
      check(await p.evaluate(() => { const f = document.querySelector("#rlStage iframe").src; return /cc_load_policy=1&cc_lang_pref=en|texttrack=en/.test(f); }), "a video opens with captions on, English first");
      check(await p.evaluate(() => { const f = document.querySelector("#rlStage iframe").src; return document.querySelectorAll("#rlStage .vdock .vbar").length === 1 && (!/youtube/.test(f) || /enablejsapi=1&origin=http/.test(f)); }), "the shared controls stand under the video");
      await p.keyboard.press("Escape"); await p.waitForTimeout(300);
      check(await p.evaluate(() => document.getElementById("rlStage").hidden && !document.querySelector("iframe") && !document.querySelector(".vdock") && location.hash === "#videos"), "Esc closes Theater and removes the player");
    }
    {
      const lat = JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/latest.json"), "utf8"));
      const t0 = Date.now();
      const fx = [1, 2, 3, 4].map((n) => ({ id: "fsertest00" + n, t: "Smoke check cinematography " + n + " | Smoke Series " + n, u: "https://www.youtube.com/watch?v=smokeSer00" + n, s: "Smoke Channel", d: "youtube.com", p: new Date(t0 - n * 6e5).toISOString(), at: new Date(t0 - n * 6e5).toISOString(), k: "Video", m: "v", l: "en", v: "yt", f: "yt-smoke", sc: 0, cv: 4 }));
      const fy = [1, 2, 3, 4].map((n) => ({ ...fx[0], id: "fseramat0" + n, t: "🔴 Live: Smoke AMA cinematographer", u: "https://www.youtube.com/watch?v=smokeAMA00" + n, s: "Smoke Live", f: "yt-smoke-live", p: new Date(t0 - (30 + n) * 6e5).toISOString(), at: new Date(t0 - (30 + n) * 6e5).toISOString() }));
      overrides.set("/data/feed/latest.json", JSON.stringify(fx.concat(fy, lat)));
      await go("home", 300); await p.reload(); await p.waitForTimeout(1800);
      const ama = await p.evaluate(() => [...document.querySelectorAll("#homeList article :is(h3,h4) a")].filter((a) => /Smoke AMA/.test(a.textContent)).length);
      check(ama <= 1, `Home: the same show posted four times under one title is one row (${ama}; one may sit in Watch & listen)`);
      const hs = await p.evaluate(() => { const rows = [...document.querySelectorAll("#homeList article :is(h3,h4) a")].filter((a) => /Smoke Series/.test(a.textContent)); const all = new Set([...document.querySelectorAll("#v-home a[href^='#read-fsertest'], #v-home a[href^='#videos-fsertest']")].map((a) => a.getAttribute("href").replace(/^#(read|videos)-/, ""))); const ser = document.querySelector("#homeList .ser"); return { rows: rows.length, all: all.size, sum: ser ? ser.querySelector("summary").textContent : "", li: ser ? ser.querySelectorAll("li a").length : 0 }; });
      check(hs.rows === 1 && hs.all === 4 && /Smoke Series/.test(hs.sum) && hs.li >= 2, `Home: a 4-part video series is one row with the other episodes under it (${hs.rows} row, "${hs.sum}", ${hs.li} listed, ${hs.all}/4 reachable)`);
      await go("videos", 1500);
      const vs = await p.evaluate(() => ({ tiles: [...document.querySelectorAll("#rlFeed .vcard h3")].filter((h) => /Smoke Series/.test(h.textContent)).length, btn: (document.querySelector("#rlFeed .vser") || {}).textContent || "" }));
      check(vs.tiles === 1 && /Smoke Series · all 4/.test(vs.btn), `Videos: the series is one tile (${vs.tiles}, "${vs.btn}")`);
      await p.click("#rlFeed .vser"); await p.waitForTimeout(500);
      const vo = await p.evaluate(() => ({ n: document.querySelectorAll("#rlFeed .vcard").length, chip: (document.querySelector('#rlChips button[data-vser=""]') || {}).textContent || "", sub: document.getElementById("rlSub").textContent }));
      check(vo.n === 4 && /Series · Smoke Series/.test(vo.chip) && vo.sub === "4 videos", `Videos: "all 4" lists the whole series (${vo.n} tiles, ${vo.sub})`);
      await p.click('#rlChips button[data-vser=""]'); await p.waitForTimeout(400);
      check(await p.evaluate(() => !document.querySelector('#rlChips button[data-vser=""]') && document.querySelectorAll("#rlFeed .vcard").length > 4), "Videos: the Series chip goes back to all videos");
      await p.goto(base + "#videos-fsertest003"); await p.waitForTimeout(1500);
      const dl = await p.evaluate(() => ({ sub: document.getElementById("rlSub").textContent, h: (document.querySelector("#rlStage:not([hidden]) h2") || {}).textContent || "" }));
      check(dl.sub === "4 videos" && /Smoke check cinematography 3/.test(dl.h), `a link to a folded episode opens it in its series (${dl.sub}, "${dl.h}")`);
      await p.keyboard.press("Escape");
      overrides.delete("/data/feed/latest.json"); await go("home", 300); await p.reload(); await p.waitForTimeout(800);
    }
    {
      const fixture = {
        updatedAt: new Date().toISOString(), upcoming: [], announced: [], pressFilms: [],
        festivals: [{ id: "smoke-metadata", name: "Smoke Metadata Festival", edition: "Smoke Metadata Festival 2026", year: 2026, tier: "awards", start: "2026-12-01", end: "2026-12-01", sections: ["Competition"], prize: "Competition", films: [], cats: [
          { a: "Best Cinematography", cine: true, n: [{ t: "Smoke Metadata Film", wp: "Smoke Metadata Film (2026 film)", who: "Smoke DoP", dir: ["Smoke Director"], dop: ["Smoke DoP"], g: ["Drama"], img: "https://example.invalid/smoke.jpg" }, { t: "Smoke Announcement Film", who: "Smoke Announcement DoP", dir: ["Announcement Director"], dop: ["Smoke Announcement DoP"], g: ["Thriller"], imdb: "tt7654321", ir: 7.6, iv: 1234, rt: "92%", mc: 88 }, { t: "Smoke Title Lookup Film", who: "Smoke Lookup DoP" }, { t: "Smoke Wrong Year Film", y: 2026, who: "Wrong Year DoP" }, { t: "Smoke Ambiguous Film", y: 2026, who: "Ambiguous DoP" }] }
        ] }],
        filmInfo: { "Smoke Metadata Film (2026 film)": { page: "Smoke Metadata Film (2026 film)", qid: "Q123456", im: "tt1234567", ir: 8.1, iv: 9876, rt: "95%", bud: "$20 million", gro: "$45 million", ar: "2.39:1", rel: "2026-01-02", rels: [{ d: "2026-01-02", c: "Sundance" }], th: "2026-02-01", pvod: "2026-03-01", svod: "2026-04-01", on: "MUBI", kit: ["ARRI Alexa 35", "Cooke S4"], yt: "abc123" }, "Smoke Title Lookup Film": { im: "tt9876543", ir: 8.4, rt: "97%", bud: "$30 million", gro: "$80 million" }, "Smoke Wrong Year Film (1994 film)": { page: "Smoke Wrong Year Film (1994 film)", title: "Smoke Wrong Year Film", im: "tt1994000", ir: 2.1, rt: "10%" }, "Smoke Ambiguous Film (2026 film)": { page: "Smoke Ambiguous Film (2026 film)", title: "Smoke Ambiguous Film", im: "tt2026000", ir: 8.2, rt: "90%" }, "Smoke Ambiguous Film (2025 film)": { page: "Smoke Ambiguous Film (2025 film)", title: "Smoke Ambiguous Film", im: "tt2025000", ir: 7.1, rt: "70%" } }
      };
      overrides.set("/data/film-metadata.json", JSON.stringify({ v: 2, films: [
        { t: "Smoke Ambiguous Film", y: 2026, im: "tt2026000", ir: "8.2", rt: "90%" },
        { t: "Smoke Ambiguous Film", y: 2026, im: "tt2026001", ir: "7.1", rt: "70%" }
      ] }));
      overrides.set("/data/festivals.json", JSON.stringify(fixture));
      await go("home", 200); await p.reload(); await p.waitForTimeout(1000);
      await go("festival-smoke-metadata-2026", 900);
      const meta = await p.evaluate(() => {
        const card = [...document.querySelectorAll("#festBox .film")].find((x) => /Smoke Metadata Film/.test(x.textContent));
        const manual = [...document.querySelectorAll("#festBox .film")].find((x) => /Smoke Announcement Film/.test(x.textContent));
        const titleLookup = [...document.querySelectorAll("#festBox .film")].find((x) => /Smoke Title Lookup Film/.test(x.textContent));
        const wrongYear = [...document.querySelectorAll("#festBox .film")].find((x) => /Smoke Wrong Year Film/.test(x.textContent));
        const ambiguous = [...document.querySelectorAll("#festBox .film")].find((x) => /Smoke Ambiguous Film/.test(x.textContent));
        return { card: card?.textContent.replace(/\s+/g, " ").trim() || "", manual: manual?.textContent.replace(/\s+/g, " ").trim() || "", titleLookup: titleLookup?.textContent.replace(/\s+/g, " ").trim() || "", wrongYear: wrongYear?.textContent.replace(/\s+/g, " ").trim() || "", ambiguous: ambiguous?.textContent.replace(/\s+/g, " ").trim() || "" };
      });
      check(/8\.1/.test(meta.card) && /95%/.test(meta.card) && /\$20 million/.test(meta.card) && /\$45 million/.test(meta.card) && /2\.39:1/.test(meta.card) && /2026/.test(meta.card) && /ARRI Alexa 35/.test(meta.card) && /Cooke S4/.test(meta.card), "Festival nominee card retains ratings, money, aspect ratio, release dates and camera/lens metadata");
      check(/7\.6/.test(meta.manual) && /92%/.test(meta.manual) && /IMDb 7\.6/.test(meta.manual), "Festival nominee card retains inline announcement metadata");
      check(await p.evaluate(() => { const b = document.getElementById("festBox"); return !b.querySelector('a[href*="imdb.com"], a[href*="rottentomatoes"], a[href*="wikipedia.org"], a[href*="whentostream"], a[href*="cinemateca"]') && !/First release|Theatrical \(US\)|Source:|Official site/.test(b.textContent) && /Release/.test(b.textContent); }), "festival cards: one Release date, no source lines, no links to IMDb, Rotten Tomatoes or Wikipedia");
      check(/8\.4/.test(meta.titleLookup) && /97%/.test(meta.titleLookup) && /\$30 million/.test(meta.titleLookup), "Festival nominee resolves unique title-only filmInfo metadata without a Wikipedia key");
      check(/TBA/.test(meta.wrongYear) && !/2\.1/.test(meta.wrongYear) && !/10%/.test(meta.wrongYear), "Festival nominee rejects title-only metadata from a different film year");
      check(/TBA/.test(meta.ambiguous) && !/8\.2/.test(meta.ambiguous) && !/7\.1/.test(meta.ambiguous), "Festival nominee rejects ambiguous title-only filmInfo matches");
      overrides.delete("/data/festivals.json"); overrides.delete("/data/film-metadata.json"); await go("home", 200); await p.reload(); await p.waitForTimeout(800);
    }
    {
      const fest = JSON.parse(fs.readFileSync(path.join(ROOT, "data/festivals.json"), "utf8"));
      const ff = (fest.festivals || []).flatMap((e) => (e.films || []).map((f) => f.t)).find(Boolean) || "Fixture Festival Film";
      const wlName = JSON.parse(fs.readFileSync(path.join(ROOT, "data/watchlist.json"), "utf8")).names[0].name;
      const wlSlug = wlName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const d0 = new Date(Date.now() + 7 * 3600000), day = (k) => new Date(d0.getTime() + k * 86400000).toISOString().slice(0, 10);
      const rel = { v: 4, updatedAt: new Date().toISOString(), today: day(0), src: { wts: { ok: true, n: 3 }, bluray: { ok: true, n: 2 } },
        thr: [{ date: day(5), t: "Smoke Theatrical", y: 2026, rt: "88%", u: "https://whentostream.com/t-2026/", img: "" }, { date: day(6), t: "Smoke Tracked Theater", y: 2026, dop: [wlName], img: "" }, { date: day(7), t: "Smoke Unfiltered Junk", y: 2026, img: "" }],
        vod: [{ date: day(1), t: ff, y: 2026, type: "SVOD", on: "Netflix", th: "", u: "https://whentostream.com/x-2026/", img: "" }, { date: day(3), t: "Smoke Unfiltered Filler", y: 2026, type: "PVOD", on: "", th: day(-30), u: "https://whentostream.com/y-2026/", img: "" }, { date: day(6), t: "Smoke Tracked Film", y: 2026, type: "PVOD", on: "", th: "", u: "https://whentostream.com/v-2026/", img: "", dop: [wlName, "Not Tracked Person"] }, { date: day(0).endsWith("-01") ? day(-1) : day(0).slice(0, 8) + "01", t: "Smoke Past Film", y: 2026, type: "SVOD", on: "MUBI", th: "", u: "https://whentostream.com/z-2026/", img: "" }, { date: day(-40), t: "Smoke Last Month Film", y: 2026, type: "SVOD", on: "MUBI", th: "", u: "https://whentostream.com/w-2026/", img: "" }],
        disc: [{ date: day(2), t: "Smoke Classic", y: 1975, fmt: ["4K", "Blu-ray"], ed: ["DigiPack"], studio: "Criterion", u: "https://www.blu-ray.com/movies/Smoke-Blu-ray/1/", dop: [wlName, "Not Tracked Person"] }, { date: day(4), t: "Smoke New Film", y: 2026, fmt: ["Blu-ray"], ed: [], studio: "A24", u: "https://www.blu-ray.com/movies/Smoke2-Blu-ray/2/" }] };
      const hv = { v: 1, updatedAt: new Date().toISOString(), today: day(0), meta: { available: 2, upcoming: 1 },
        alerts: [{ id: "leak:tt0999999", at: new Date().toISOString(), type: "leak", t: "Smoke Leak", y: 2026, imdb: "tt0999999", best: "2160p WEB-DL", sub: { en: true, vi: false }, on: "MUBI" }],
        films: [
          { k: "smoke leak|2026", t: "Smoke Leak", y: 2026, imdb: "tt0999999", dir: ["Leak Director"], dop: [{ n: wlName, s: wlSlug }], pvod: day(8), vod: { date: day(8), type: "PVOD", on: "MUBI" }, tor: { ok: true, best: "2160p WEB-DL", tier: "vod", seeds: 80, leak: true }, sub: { en: true, vi: false }, cats: ["festival", "arthouse", "watchlist_dop"], badges: ["Cannes 2026 · Winner"], fest: [{ id: "cannes", n: "Cannes" }] },
          { k: "smoke gem|2026", t: "Smoke Gem", ot: "La Gemme", y: 2026, imdb: "tt0123456", dir: ["Smoke Director"], dop: [{ n: wlName, s: wlSlug }], vod: { date: day(0), type: "SVOD", on: "MUBI" }, jw: { providers: ["MUBI"], links: [{ n: "MUBI", u: "https://mubi.com/films/smoke-gem" }] }, sig: { imdbRating: 7.9, rt: 92, mc: 81 }, tor: { ok: true, best: "1080p WEB-DL", tier: "vod", seeds: 42, leak: false }, sub: { en: true, vi: true }, cats: ["festival", "arthouse", "watchlist_dop"], badges: ["Cannes 2026 · Winner"], fest: [{ id: "cannes", n: "Cannes" }] },
          { k: "smoke blockbuster|2026", t: "Smoke Blockbuster", y: 2026, th: day(-65), dop: [], dir: [], vod: { date: day(-45), type: "PVOD", on: "" }, disc: { date: day(10), fmt: ["4K", "Blu-ray"], studio: "Warner Bros." }, sig: { gro: 120000000 }, cats: ["blockbuster"], badges: [], fest: [] },
          { k: "smoke soon|2026", t: "Smoke Soon", y: 2026, dop: [], dir: [], vod: { date: day(5), type: "SVOD", on: "Max" }, cats: ["awards"], badges: ["Oscars 2027 · Nominee"], fest: [{ id: "oscars", n: "Oscars" }] },
        ] };
      overrides.set("/data/releases.json", JSON.stringify(rel));
      overrides.set("/data/home-video.json", JSON.stringify(hv));
      overrides.set("/data/film-metadata.json", JSON.stringify({ v: 1, films: [
        { t: "Smoke Blockbuster", y: 2026, img: "https://image.tmdb.org/t/p/w342/smoke-poster.jpg", dir: ["Metadata Director"], dop: ["Metadata DoP"] }
      ] }));
      await p.route("https://image.tmdb.org/t/p/w342/smoke-poster.jpg", (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="144"><rect width="96" height="144" fill="#333"/></svg>' }));
      await go("releases", 300); await p.reload(); await p.waitForTimeout(2400);
      check(await p.evaluate(() => {
        const tabs = [...document.querySelectorAll("#relBox .rl-tabs button")].map((b) => b.firstChild.textContent.trim()).join("|");
        const c = document.querySelector("#relBox .hv-card"), t = c ? c.textContent : "";
        const txt = document.getElementById("relBox").textContent;
        const torr = c ? c.querySelectorAll('.hv-l a[href*="knaben"], .hv-l a[href*="ext.to"], .hv-l a[href*="therarbg.com"], .hv-l a[href*="uindex"], .hv-l a[href*="bt4gprx"], .hv-l a[href*="bitsearch.eu"], .hv-l a[href*="thepiratebay"], .hv-l a[href*="1337x"]').length : 0;
        const subs = c ? c.querySelectorAll('.hv-l a[href*="opensubtitles"], .hv-l a[href*="subdl"], .hv-l a[href*="subsource"], .hv-l a[href*="yifysubtitles"], .hv-l a[href*="podnapisi"], .hv-l a[href*="subtitlecat"]').length : 0;
        return tabs === "In theaters|VOD / Streaming|Blu-ray|Watchlist DoPs"
          && document.querySelector('[data-reltab="thr"]')?.getAttribute("aria-pressed") === "true"
          && document.querySelector('[data-relwhen="up"]')?.getAttribute("aria-pressed") === "true"
          && /In theaters/.test(document.querySelector("#relBox .rl-k.th")?.textContent || "")
          && /Director/.test(t) && /Cinematographer/.test(t) && /Studios/.test(t) && /IMDb/.test(t) && /RT/.test(t) && /Box office/.test(t) && /Camera/.test(t)
          && !/Smoke Unfiltered Junk/.test(txt)
          && /^Leak 1$/.test(document.getElementById("relLeakH")?.textContent.trim() || "")
          && /Smoke Leak/.test(document.querySelector("#relBox .rl-leak .hv-t")?.textContent || "")
          && torr === 8 && subs === 7
          && !!document.getElementById("hvClean")
          && document.querySelectorAll("h1").length === 1;
      }), "Releases: opens on In theaters (curated only, verified Leak strip, unified VOD-standard card, 8+7 torrent/sub links, Verified clean filter, 1 <h1>)");

      await p.click('[data-relwhen="avail"]');
      await p.waitForSelector("#relBox .rl-past .hv-card");
      check(await p.evaluate(() => {
        const box = document.getElementById("relBox");
        return /Smoke Blockbuster/.test(box.querySelector(".rl-past")?.textContent || "")
          && box.querySelectorAll(".rl-leak .hv-card").length === 1
          && !/Smoke Theatrical/.test(box.textContent);
      }), "Releases: Released restores older openings, keeps the leak and excludes upcoming titles");

      // Legacy #torrent redirects cleanly to #releases with VOD / Streaming (Available view at top — no scrolling past upcoming!)
      for (const [w, h] of [[1440, 900], [768, 1024], [375, 812], [360, 800]]) {
        await p.setViewportSize({ width: w, height: h });
        await go("torrent", 1500);
        const r = await p.evaluate(() => {
          const gem = [...document.querySelectorAll("#relBox .hv-card")].find((x) => /Smoke Gem/.test(x.querySelector(".hv-t")?.textContent || ""));
          const bb = [...document.querySelectorAll("#relBox .hv-card")].find((x) => /Smoke Blockbuster/.test(x.querySelector(".hv-t")?.textContent || ""));
          return {
            hash: location.hash,
            h1s: document.querySelectorAll("h1").length,
            h1: (document.querySelector("#v-releases h1") || {}).textContent || "",
            navCur: !!document.querySelector('#navIn a[href="#releases"][aria-current="page"]'),
            vodPressed: document.querySelector('[data-reltab="vod"]')?.getAttribute("aria-pressed") === "true",
            availPressed: document.querySelector('[data-relwhen="avail"]')?.getAttribute("aria-pressed") === "true",
            alerts: !!document.getElementById("rlAlerts"),
            leakHead: (document.querySelector("#relLeakH") || {}).textContent?.replace(/\s+/g, " ").trim() || "",
            pastHeads: [...document.querySelectorAll("#relBox .rl-past h3.dayh")].map((x) => x.textContent.replace(/\s+/g, " ").trim()),
            noFiller: !/Smoke Unfiltered Filler/.test(document.getElementById("relBox").textContent),
            opts: [...document.querySelectorAll("#hvCat option")].map((o) => o.value).join("|"),
            cleanBtn: !!document.getElementById("hvClean"),
            noAdminBtn: !document.getElementById("hvPending"),
            festLink: !!(gem && gem.querySelector('a.hv-b[href="#festival-cannes"]')),
            pills: gem ? [...gem.querySelectorAll(".hv-p")].map((x) => x.textContent).join("|") : "",
            noWaiting: !/Waiting clean release/i.test(document.getElementById("relBox").textContent),
            ot: (gem && (gem.querySelector(".hv-ot") || {}).textContent) || "",
            trLink: (gem && gem.querySelector("h4.hv-t a.film-tr")?.getAttribute("href")) || "",
            noTrBtn: !document.querySelector("#relBox .fx.lk"),
            streamRow: (gem && (gem.querySelector(".fx.stream") || {}).textContent) || "",
            streamHref: (gem && gem.querySelector(".fx-st")?.getAttribute("href")) || "",
            metaCredits: bb ? (bb.querySelector(".cr") || {}).textContent : "",
            metaPoster: bb?.querySelector("img.pst")?.getAttribute("src") || "",
            torr: gem ? gem.querySelectorAll('.hv-l a[href*="knaben"], .hv-l a[href*="ext.to"], .hv-l a[href*="therarbg.com"], .hv-l a[href*="uindex"], .hv-l a[href*="bt4gprx"], .hv-l a[href*="bitsearch.eu"], .hv-l a[href*="thepiratebay"], .hv-l a[href*="1337x"]').length : 0,
            subs: gem ? gem.querySelectorAll('.hv-l a[href*="opensubtitles"], .hv-l a[href*="subdl"], .hv-l a[href*="subsource"], .hv-l a[href*="yifysubtitles"], .hv-l a[href*="podnapisi"], .hv-l a[href*="subtitlecat"]').length : 0,
            badLinks: [...document.querySelectorAll("#relBox a[href^='http']")].filter((a) => {
              if (a.target !== "_blank" || !/noopener/.test(a.rel)) return true;
              if (a.classList.contains("fx-st")) return !/^https:\/\//.test(a.href);
              return !/^https:\/\/(www\.)?(knaben\.org|ext\.to|therarbg\.com|uindex\.org|bt4gprx\.com|bitsearch\.eu|thepiratebay\.org|1337x\.to|subdl\.com|subsource\.net|opensubtitles\.com|opensubtitles\.org|yifysubtitles\.ch|podnapisi\.net|subtitlecat\.com|youtube\.com)\//.test(a.href);
            }).map((a) => a.href),
            over: document.documentElement.scrollWidth - innerWidth
          };
        });
        check(
          r.hash === "#releases" && r.h1s === 1 && /Releases/.test(r.h1) && r.navCur && r.vodPressed && r.availPressed && r.alerts
            && /^Leak 1$/.test(r.leakHead) && r.pastHeads.some((x) => /^This week \d+$/.test(x)) && r.noFiller
            && r.opts === "|blockbuster|acclaimed|arthouse|awards_festival|watchlist_dop" && r.cleanBtn && r.noAdminBtn
            && r.festLink && /1080p WEB-DL/.test(r.pills) && /VI Sub/.test(r.pills) && /EN Sub/.test(r.pills) && r.noWaiting
            && r.ot === "La Gemme" && /youtube\.com/.test(r.trLink) && r.noTrBtn && /MUBI/.test(r.streamRow) && r.streamHref === "https://mubi.com/films/smoke-gem"
            && /DirectorMetadata Director/.test(r.metaCredits) && /CinematographerMetadata DoP/.test(r.metaCredits)
            && /smoke-poster\.jpg/.test(r.metaPoster) && r.torr === 8 && r.subs === 7 && !r.badLinks.length && r.over <= 0,
          `Releases VOD via #torrent (${w}px): redirect, Available-first (incl. today VOD) + Leak strip, clickable trailer & Streaming link, 8+7 whitelisted links, 0 overflow (${JSON.stringify(r)})`
        );
        const lowC = await p.evaluate(() => {
          const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
          const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
          const bgOf = (e) => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length >= 3 && (c[3] === undefined || c[3] > 0.5)) return c; } return [18, 19, 20]; };
          return [...document.querySelectorAll("#relBox .hv-p, #relBox .hv-b, #relBox .hv-l a, #relBox .rl-altg, #relBox .fx-st, #relBox .tv-tag")].map((e) => { const a = lum(rgb(getComputedStyle(e).color)), b = lum(bgOf(e)); const q = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); return q < 4.5 ? e.textContent.trim().slice(0, 20) + " " + q.toFixed(2) : ""; }).filter(Boolean);
        });
        check(!lowC.length, `Releases VOD (${w}px): pills, badges, links readable, contrast ≥ 4.5:1 (${lowC.join(", ")})`);
      }

      // Upcoming switcher on VOD shows Tomorrow · ... day headings
      await p.setViewportSize({ width: 1280, height: 900 });
      await p.click('[data-relwhen="up"]'); await p.waitForTimeout(250);
      check(await p.evaluate(() => document.querySelector('[data-relwhen="up"]')?.getAttribute("aria-pressed") === "true" && /^Tomorrow · /.test((document.querySelector("#relBox > h3.dayh") || {}).textContent || "") && !/Smoke Unfiltered Filler/.test(document.getElementById("relBox").textContent)), "Releases VOD: Upcoming switcher shows day-grouped upcoming calendar without filler");
      await p.click('[data-relwhen="avail"]'); await p.waitForTimeout(250);

      // Filters & search on VOD / Streaming (search spans both Available and Upcoming)
      await p.selectOption("#hvCat", "blockbuster"); await p.waitForTimeout(250);
      check(await p.evaluate(() => [...document.querySelectorAll("#relBox .hv-card .hv-t")].every((x) => /Smoke Blockbuster/.test(x.textContent)) && document.querySelectorAll("#relBox .hv-card").length === 1), "Releases VOD: Box Office category filter");
      await p.selectOption("#hvCat", ""); await p.click("#hvClean"); await p.waitForTimeout(250);
      check(await p.evaluate(() => document.getElementById("hvClean")?.getAttribute("aria-pressed") === "true" && document.querySelectorAll("#relBox .hv-card").length === 2), "Releases VOD: Verified clean quick filter");
      await p.click("#hvClean"); await p.fill("#hvQ", "La Gemme"); await p.waitForTimeout(250);
      check(await p.evaluate(() => document.querySelectorAll("#relBox .hv-card").length === 1 && /Smoke Gem/.test(document.querySelector("#relBox .hv-card").textContent) && document.activeElement && document.activeElement.id === "hvQ"), "Releases VOD: search matches original title and keeps focus");
      await p.fill("#hvQ", "Smoke Soon"); await p.waitForTimeout(250);
      check(await p.evaluate(() => document.querySelectorAll("#relBox .hv-card").length === 1 && /Smoke Soon/.test(document.querySelector("#relBox .hv-card").textContent)), "Releases VOD: search finds upcoming films even while Available view is active");
      await p.fill("#hvQ", ""); await p.waitForTimeout(200);

      // Blu-ray tab: 2026+ curated only (no 1975 re-issue), Upcoming switcher shows Smoke New Film with 8 torrent + 7 subtitle links
      await p.click('[data-reltab="disc"]'); await p.waitForTimeout(250);
      await p.click('[data-relwhen="up"]'); await p.waitForTimeout(250);
      const r2 = await p.evaluate(() => {
        const cards = [...document.querySelectorAll("#relBox .hv-card")];
        const c0 = cards[0];
        return {
          rows: cards.map((x) => x.querySelector(".hv-t")?.textContent || ""),
          torr: c0 ? c0.querySelectorAll('.hv-l a[href*="knaben"], .hv-l a[href*="ext.to"], .hv-l a[href*="therarbg.com"], .hv-l a[href*="uindex"], .hv-l a[href*="bt4gprx"], .hv-l a[href*="bitsearch.eu"], .hv-l a[href*="thepiratebay"], .hv-l a[href*="1337x"]').length : 0,
          subs: c0 ? c0.querySelectorAll('.hv-l a[href*="opensubtitles"], .hv-l a[href*="subdl"], .hv-l a[href*="subsource"], .hv-l a[href*="yifysubtitles"], .hv-l a[href*="podnapisi"], .hv-l a[href*="subtitlecat"]').length : 0,
        };
      });
      check(!r2.rows.some((t) => /Smoke Classic/.test(t)) && r2.rows.some((t) => /Smoke New Film 2026/.test(t)) && r2.torr === 8 && r2.subs === 7, `Releases Blu-ray: 2026+ curated only with 8 torrent + 7 sub links (${JSON.stringify(r2)})`);

      // Watchlist DoPs tab: both theatrical and VOD rows carry 8+7 torrent/sub links (in case of leaks)
      await p.click('[data-reltab="dop"]'); await p.waitForTimeout(300);
      const r3 = await p.evaluate(() => {
        const rows = [...document.querySelectorAll("#relBox .rl-row")];
        const thRow = rows.find((r) => /Smoke Tracked Theater/.test(r.textContent));
        const vodRow = rows.find((r) => /Smoke Tracked Film/.test(r.textContent));
        return {
          allWl: rows.length > 0 && rows.every((r) => r.querySelector("a.dp.wl")),
          thLinks: !!thRow && thRow.querySelectorAll(".hv-l a").length === 15,
          vodLinks: !!vodRow && vodRow.querySelectorAll(".hv-l a").length === 15,
        };
      });
      check(r3.allWl && r3.thLinks && r3.vodLinks, `Releases Watchlist DoPs: theatrical and VOD/Blu-ray/Leak rows carry 8+7 links (${JSON.stringify(r3)})`);

      // Graceful degradation when home-video.json fails: calendar still renders with separate hvRetry button
      overrides.set("/data/home-video.json", "{bad"); await go("torrent", 200); await p.reload(); await p.waitForTimeout(3500);
      await p.click('[data-reltab="vod"]'); await p.waitForTimeout(300);
      check(await p.evaluate(() => !!document.getElementById("hvRetry") && document.querySelectorAll("#relBox .rl-row").length >= 1), "Releases: broken home-video.json keeps calendar working with dedicated Retry");

      // Broken releases.json shows calendar Retry
      overrides.set("/data/releases.json", "{bad"); await p.reload(); await p.waitForTimeout(3500);
      check(await p.evaluate(() => /could not be loaded/.test(document.getElementById("relBox").textContent) && !!document.getElementById("relRetry")), "Releases: a broken releases.json says so, with Retry");

      overrides.delete("/data/releases.json"); overrides.delete("/data/home-video.json"); overrides.delete("/data/film-metadata.json");
      await p.unroute("https://image.tmdb.org/t/p/w342/smoke-poster.jpg");
      await p.setViewportSize({ width: 1280, height: 900 }); await go("home", 300); await p.reload(); await p.waitForTimeout(800);
    }
    {
      const d0 = new Date(Date.now() + 7 * 3600000), ymd = (k) => new Date(d0.getTime() + k * 86400000).toISOString().slice(0, 10);
      const ym = (k) => { const x = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + k, 15)); return x.toISOString().slice(0, 7); };
      const bk = (o) => ({ isbn13: null, subtitle: null, authors: ["A. Author"], publisher: "Focal Press", publishDate: null, shelf: "published", isNew: false, isCanon: false, preorder: false, topics: ["cinematography"], matchedDops: [], description: null, whyItMatters: null, pageCount: null, coverUrl: null, links: [{ label: "Publisher", url: "https://www.routledge.com/x" }], pressLinks: [], sources: ["routledge"], ...o });
      const books = [bk({ id: "b-later", title: "Smoke Later Book", publishDate: ym(3), shelf: "upcoming", coverUrl: "https://example.invalid/broken-cover.jpg" }),
        bk({ id: "b-sooner", title: "Smoke Sooner Book", publishDate: ymd(10), shelf: "upcoming", preorder: true, authors: ["Roger A. Deakins"], matchedDops: ["Roger Deakins"], publisher: "Damiani", description: "A long description. ".repeat(20), pressLinks: [{ title: "Review of Smoke Sooner Book", source: "American Cinematographer", url: "https://theasc.com/r", publishedAt: ymd(-2) }] }),
        bk({ id: "b-tba", title: "Smoke Undated Preorder", shelf: "announced", preorder: false, publisher: "MACK", sources: ["mack"], topics: ["filmmaking"] }),
        bk({ id: "b-back", title: "Smoke Backlist Monograph", publishDate: "1998-05-12", shelf: "backlist", contributorRole: "editor", catalog: true, links: [], authors: ["E. Ditor"], publisher: "Electa" }),
        bk({ id: "b-new", title: "Smoke New Release", publishDate: ymd(-40), shelf: "new_release", isNew: true, topics: ["filmmaking"], publisher: "Michael Wiese Productions" }),
        bk({ id: "9780000000001", isbn13: "9780000000001", title: "Smoke Canon Classic", publishDate: "2021-10", shelf: "canon", isCanon: true, whyItMatters: "A smoke-test canon note.", matchedDops: ["Roger Deakins"], publisher: null })];
      overrides.set("/data/books.json", JSON.stringify({ meta: { generatedAt: new Date().toISOString(), totalBooks: 6, upcomingCount: 2, announcedCount: 1, publishedCount: 3, newReleasesCount: 1, canonCount: 1, dopBooksCount: 2, rosterSize: 400, dopsScanned: 120, sources: [{ id: "routledge", name: "Routledge / Focal Press", status: "ok", count: 3, note: "" }, { id: "bloomsbury", name: "Bloomsbury / BFI Publishing", status: "error", count: 0, note: "blocked (HTTP 403, bot protection)" }] }, books }));
      await go("releases", 300); await p.reload(); await p.waitForTimeout(1500);
      check(await p.evaluate(() => !document.querySelector('[data-reltab="books"]') && document.querySelectorAll("#relBox .rl-tabs button").length === 4), "Releases: four tabs, the old Books sub-tab is gone");
      check(await p.evaluate(() => !!document.querySelector('#navIn a[href="#books"]')), "Books is in the main navigation");
      await go("techniques", 1800);
      check(await p.evaluate(() => document.querySelectorAll("#tqBox .tq").length > 2 && [...document.querySelectorAll("#tqBox .tq-l li")].every((li) => li.querySelector('.tq-s a[href^="https://"]')) && document.documentElement.scrollWidth <= innerWidth), "Techniques: films of the season, every technique with a source");
      check(await p.evaluate(() => ![...document.querySelectorAll("#v-techniques h2,#v-techniques blockquote")].some((e) => e.tagName === "BLOCKQUOTE" || /words/i.test(e.textContent)) && [...document.querySelectorAll("#tqBox .tq-l li")].every((li) => li.querySelector("h4") && li.querySelector("p"))), "Techniques: written cards only, no list of quotations");
      // Long film titles and studio credits used to shrink the flex item's poster to a few pixels.
      const checkTechniquePosters = async () => p.evaluate(() => {
        const expected = innerWidth >= 760 ? 76 : 62;
        const posters = [...document.querySelectorAll("#tqBox .tq-h .pst")];
        return posters.length > 0 && posters.every(el => {
          const r = el.getBoundingClientRect();
          return Math.abs(r.width - expected) < 1 && Math.abs(r.height - expected * 1.5) < 1;
        }) && document.documentElement.scrollWidth <= innerWidth;
      });
      for (const width of [1280, 760, 390, 360]) {
        await p.setViewportSize({ width, height: 900 });
        check(await checkTechniquePosters(), `Techniques: consistent poster size and no horizontal overflow at ${width}px`);
      }
      await p.setViewportSize({ width: 1280, height: 900 });
      await p.click('[data-tqv="old"]'); await p.waitForTimeout(200);
      check(await p.evaluate(() => /Northman/.test(document.getElementById("tqBox").innerText)), "Techniques: archive films by the Watchlist's cinematographers");
      check(await p.evaluate(() => !document.querySelector("#v-techniques .chips") && /Archive/.test(document.querySelector('[data-tqv="old"]').textContent) && /Tree of Life[\s\S]*Children of Men/.test(document.getElementById("tqBox").innerText)), "Techniques: one list with no category filters, the older films under Archive");
      await p.click('[data-tqv="press"]'); await p.waitForTimeout(500);
      check(await p.evaluate(() => !!document.querySelector("#tqBox .dayh") && document.getElementById("tqTools").hidden), "Techniques: the press view opens");
      await go("books", 1800);
      const b1 = await p.evaluate(() => ({ h1: (document.querySelector("#v-books h1") || {}).textContent, cards: document.querySelectorAll("#bkList .bk").length, counts: [...document.querySelectorAll("#bkBox .bk-sh [data-bksh]")].map((b) => b.textContent.replace(/\s+/g, " ").trim()), topics: [...document.querySelectorAll("#bkBox [data-bktp]")].map((b) => b.textContent.trim()), jackets: document.querySelectorAll("#bkList .bk-jk").length, why: /smoke-test canon note/.test(document.getElementById("bkList").textContent), all: document.getElementById("bkList").textContent.slice(0, 4000), dop: [...document.querySelectorAll("#bkList .bk-dop")].map((b) => b.textContent), save: !!document.querySelector("[data-save]"), heads: [...document.querySelectorAll("#bkList h3.dayh")].map((h) => h.textContent), date: (document.querySelector("#bkList time[datetime='1998-05-12']") || {}).textContent, back: [...document.querySelectorAll("#bkList .bk-b")].map((b) => b.textContent).filter((t) => /Backlist|Edited by|Exhibition/.test(t)), wc: !document.querySelector("#bkList .bk a[target]") }));
      const yrs = b1.heads.map((h) => parseInt(h, 10));
      check(b1.heads.length >= 3 && yrs.every((y, i) => !i || y < yrs[i - 1]) && b1.heads.some((h) => /^1998 1$/.test(h)) && b1.date === "12 May 1998" && b1.back.join("|") === "Backlist|Edited by a cinematographer|Exhibition catalogue" && b1.wc, `#books Published: year headers newest first, exact date, backlist/role/catalogue badges, no source links (${JSON.stringify({ h: b1.heads, d: b1.date, b: b1.back, wc: b1.wc })})`);
      check(b1.h1 === "Books" && b1.cards === 3 && b1.counts.join("|") === "Published 3|Coming Soon 3" && b1.topics.join("|") === "All topics|Cinematography|Filmmaking|Light, color & composition" && b1.jackets >= 2 && !b1.why && !/Personal library|Essential Canon/.test(b1.all) && b1.dop.join() === "DoP: Roger Deakins" && !b1.save, `#books: two shelves with real counts, two topics, DoP badge, jackets, no Save button, no library or canon tag (${JSON.stringify({ ...b1, all: "" })})`);
      await p.click('#bkBox .bk-sh [data-bksh="upcoming"]'); await p.waitForTimeout(300);
      await p.waitForTimeout(1500);
      check(await p.evaluate(() => [...document.querySelectorAll("#bkList img")].every((i) => i.complete && i.naturalWidth > 0)), "#books: a broken cover is replaced by the typographic jacket (no broken images)");
      const b2 = await p.evaluate(() => ({ heads: [...document.querySelectorAll("#bkList .dayh")].map((h) => h.textContent), titles: [...document.querySelectorAll("#bkList .bk-t")].map((h) => h.textContent), tags: [...document.querySelectorAll("#bkList h3 + .bk-grid .bk-t")].map((h) => h.tagName), pre: document.querySelectorAll("#bkList .bk-b.pre").length }));
      const uy = b2.heads.slice(0, -1).map((h) => parseInt(h, 10));
      check(b2.titles.join("|") === "Smoke Sooner Book|Smoke Later Book|Smoke Undated Preorder" && /^Announced · date TBA 1$/.test(b2.heads[b2.heads.length - 1]) && uy.length >= 1 && uy.every((y, i) => !i || y > uy[i - 1]) && b2.tags.every((t) => t === "H4") && b2.pre === 3, `#books Coming Soon: by year, nearest first, then Announced · date TBA, h3 years / h4 titles (${b2.heads.join(" | ")}; ${b2.titles.join(" | ")})`);
      await p.click('#bkBox [data-bktp="filmmaking"]'); await p.waitForTimeout(300);
      check(await p.evaluate(() => [...document.querySelectorAll("#bkList .bk-t")].map((h) => h.textContent).join("|") === "Smoke Undated Preorder"), "#books: topic filter (Filmmaking)");
      await p.click('#bkBox [data-bktp=""]'); await p.selectOption("#bkPub", "MACK"); await p.waitForTimeout(300);
      check(await p.evaluate(() => [...document.querySelectorAll("#bkList .bk-t")].map((h) => h.textContent).join("|") === "Smoke Undated Preorder"), "#books: publisher menu");
      await p.selectOption("#bkPub", ""); await p.click('#bkBox .bk-sh [data-bksh="published"]'); await p.fill("#bkQ", "9780000000001"); await p.waitForTimeout(400);
      check(await p.evaluate(() => [...document.querySelectorAll("#bkList .bk-t")].map((h) => h.textContent).join("|") === "Smoke Canon Classic"), "#books: search by ISBN-13");
      await p.fill("#bkQ", "deakins"); await p.waitForTimeout(400);
      check(await p.evaluate(() => [...document.querySelectorAll("#bkList .bk-t")].map((h) => h.textContent).join("|") === "Smoke Canon Classic"), "#books: search finds a cinematographer (matchedDops)");
      await p.fill("#bkQ", ""); await p.waitForTimeout(300);
      check(await p.evaluate(() => { const a = document.querySelector('#bkList a.bk-dop[href="#dop-roger-deakins"]'); return !!a && !document.querySelector('#bkList button.bk-dop[data-bkdop="roger-deakins"]'); }), "#books: a Watchlist DoP's badge links to #dop-<slug>");
      await p.click('#bkList a.bk-dop[href="#dop-roger-deakins"]'); await p.waitForTimeout(900);
      check(await p.evaluate(() => location.hash === "#dop-roger-deakins" && !document.getElementById("v-list").hidden), "#books: clicking the DoP badge opens the Watchlist profile page");
      await go("books", 1200);
      await p.selectOption("#bkDop", "roger-deakins"); await p.waitForTimeout(400);
      const b3 = await p.evaluate(() => ({ h: location.hash, titles: [...document.querySelectorAll("#bkList .bk-t")].map((h) => h.textContent), act: (document.querySelector("#bkAct .chip-x") || {}).textContent || "", counts: [...document.querySelectorAll("#bkBox .bk-sh [data-bksh]")].map((b) => b.textContent.replace(/\s+/g, " ").trim()), sel: document.getElementById("bkDop").value }));
      const bib = await p.evaluate(() => ({ txt: (document.querySelector("#bkList .bk-bib") || {}).textContent || "", secs: [...document.querySelectorAll("#bkList h3.bk-sec")].map((h) => h.textContent), segHidden: document.querySelector("#bkBox .bk-sh").hidden }));
      check(/Roger Deakins · bibliography: 2 books \(1 published, 1 coming\)/.test(bib.txt) && bib.secs.join("|") === "Coming Soon|Published" && bib.segHidden, `#books DoP bibliography: header with count, both sections (${JSON.stringify(bib)})`);
      check(await p.evaluate(() => !document.querySelector("#bkList [data-bkord]")), "#books DoP bibliography: no Newest/Oldest toggle (removed 12 Dec 2026), newest first");
      check(b3.h === "#books-dop-roger-deakins" && b3.titles.join("|") === "Smoke Sooner Book|Smoke Canon Classic" && /DoP: Roger Deakins/.test(b3.act) && b3.counts.join("|") === "Published 1|Coming Soon 1" && b3.sel === "roger-deakins", `#books: a DoP badge filters the shelf, with a reset pill (${JSON.stringify(b3)})`);
      await p.click("#bkAct .chip-x"); await p.waitForTimeout(300);
      check(await p.evaluate(() => location.hash === "#books" && document.querySelectorAll("#bkList .bk").length === 3 && !document.querySelector("#bkAct .chip-x")), "#books: the reset pill clears the DoP filter");
      await p.selectOption("#bkDop", "roger-deakins"); await p.waitForTimeout(300);
      check(await p.evaluate(() => [...document.querySelectorAll("#bkList .bk-t")].map((h) => h.textContent).join("|") === "Smoke Sooner Book|Smoke Canon Classic" && /\(2\)/.test(document.querySelector('#bkDop option[value="roger-deakins"]').textContent)), "#books: Cinematographer (DoP) menu with counts");
      await p.selectOption("#bkDop", ""); await p.waitForTimeout(200);
      await go("watchlist", 3200);
      const wb = await p.evaluate(() => { const a = document.querySelector('#watchBody a.bk-n[href="#books-dop-roger-deakins"]'); return a ? a.textContent : ""; });
      check(wb === "2 books", `Watchlist: a cinematographer's book count links to the Books shelf (${wb || "none"})`);
      await p.evaluate(() => document.querySelector('#watchBody a.bk-n[href="#books-dop-roger-deakins"]').click()); await p.waitForTimeout(800);
      check(await p.evaluate(() => location.hash === "#books-dop-roger-deakins" && !document.getElementById("v-books").hidden && [...document.querySelectorAll("#bkList .bk-t")].every((h) => /Smoke (Canon Classic|Sooner Book)/.test(h.textContent)) && document.querySelectorAll("#bkList .bk").length >= 1), "Watchlist → Books opens the shelf filtered to that cinematographer");
      await go("dop-roger-deakins", 1500);
      { const db = await p.evaluate(() => { const s = document.querySelector("#v-list .dop-books"); if (!s) return null; return { h: s.querySelector("h3").textContent.replace(/\s+/g, " ").trim(), items: [...s.querySelectorAll("li")].map((l) => l.textContent.replace(/\s+/g, " ").trim()), roles: s.querySelectorAll(".bk-b").length, sub: s.querySelectorAll("h4").length, broken: [...s.querySelectorAll("img")].filter((i) => i.complete && !i.naturalWidth).length, over: document.documentElement.scrollWidth - innerWidth }; });
        check(db && db.h === "Books 2" && db.items.length === 2 && /Smoke Sooner Book/.test(db.items[0]) && /Coming Soon/.test(db.items[0]) && /Smoke Canon Classic/.test(db.items[1]) && !db.roles && !db.sub && !db.broken && db.over <= 0, `DoP page: one Books section (no role badges or sub-sections), coming first, 0 overflow (${JSON.stringify(db)})`); }
      await go("search", 600); await p.fill("#sq", "Roger Deakins"); await p.waitForTimeout(1200);
      check(await p.evaluate(() => !!document.querySelector('#sxBooks a[href="#books-dop-roger-deakins"]')), "Search: a cinematographer's name shows their books first");
      await p.fill("#sq", ""); await p.waitForTimeout(300);
      {
        const films = Array.from({ length: 40 }, (_, i) => ["Smoke Film " + (i + 1), 2025 - i]);
        overrides.set("/data/dop-profiles.json", JSON.stringify({ v: 1, meta: { generatedAt: new Date().toISOString(), totalProfiles: 1, completedCount: 1 }, profiles: { "roger-deakins": { n: "Roger Deakins", f: films, w: [["Academy Awards – Best Cinematography", "Smoke Film 3", 2023]], m: [["BAFTA Awards – Best Cinematography", "Smoke Film 5", 2021], ["ASC Awards – Feature Film", null, 2020]], h: [["Camerimage – Lifetime Achievement Award", null, 2011]], s: { i: 25 }, c: "2026-12-13", d: { "Smoke Film 1|2025": ["Smoke Director", "Smoke Partner"], "Smoke Film 3|2023": ["Smoke Director"], "Smoke Film 4|2022": ["Smoke Director"], "Smoke Film 6|2020": ["Smoke Partner"], "Smoke Film 9|2017": ["Smoke Once"] } } } }));
        overrides.set("/data/dop-words.json", JSON.stringify({ v: 1, meta: {}, people: { "roger-deakins": { c: "2026-12-24", w: Array.from({ length: 11 }, (_, i) => ({ t: "Smoke Archive Talk " + (i + 1), u: "https://example.org/talk" + i, s: "Smoke Mag", k: "Interview", p: (2020 - i) + "-05-01" })).concat({ t: "Smoke Archive Episode", u: "https://example.org/episode", au: "https://example.org/episode.mp3", s: "Smoke Podcast", k: "Podcast", p: "2019-05-01" }, { t: "Smoke Archive Video", u: "https://www.youtube.com/watch?v=smokeSmoke1", s: "Smoke Channel", k: "Video", p: "2018-05-01" }) } } }));
        let reqs = 0; const cnt = (r) => { if (/dop-profiles\.json/.test(r.url())) reqs++; }; p.on("request", cnt);
        await p.goto(base + "#home"); await p.reload(); await p.waitForTimeout(1800);
        check(reqs === 0, "Home does not load data/dop-profiles.json");
        await go("watchlist", 2500);
        check(reqs === 0, "the Watchlist table does not load data/dop-profiles.json before a profile opens");
        await p.evaluate(() => { document.getElementById("watchCount").closest("details").open = true; });
        await p.evaluate(() => document.querySelector('#watchBody tr[data-dop="roger-deakins"] td.sm').click()); await p.waitForTimeout(1500);
        const pr = await p.evaluate(() => ({ hash: location.hash, h1: document.querySelector("h1").textContent, stats: [...document.querySelectorAll(".dh-s button")].map((x) => x.textContent), secs: [...document.querySelectorAll(".dsec")].map((x) => x.id), films: document.querySelectorAll(".fnames li").length, pics: document.querySelectorAll("#d-films img, #d-awards img").length, more: (document.querySelector('[data-dpmore="films"]') || {}).textContent, aw: document.querySelectorAll(".aw-f").length, hon: (document.querySelector(".aw-h") || {}).textContent || "", dialog: !!document.querySelector("dialog") }));
        check(pr.hash === "#dop-roger-deakins" && pr.h1 === "Roger Deakins", `a Watchlist row opens the cinematographer's page (${pr.hash}, ${pr.h1})`);
        check(reqs === 1, `data/dop-profiles.json loads once, when the first page opens (${reqs})`);
        check(pr.stats.includes("40films") && pr.stats.includes("1win") && pr.stats.some((x) => /nominations?$/.test(x)) && pr.secs.includes("d-films") && pr.secs.includes("d-awards") && !pr.dialog, `DoP page: figures, awards and filmography on one page (${pr.stats.join(", ")}; ${pr.secs.join(", ")})`);
        check(pr.films === 36 && !pr.pics && pr.more === "Show all 40 films" && pr.aw >= 2 && /Lifetime Achievement/.test(pr.hon), `DoP page: filmography as names, 36 then Show all; awards by film; honorary apart (${pr.films}, ${pr.aw})`);
        const lowC = await p.evaluate(() => {
          const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
          const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
          const bgOf = (e) => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length >= 3 && (c[3] === undefined || c[3] > 0.5)) return c; } return [18, 19, 20]; };
          return [...document.querySelectorAll(".dhero button b, .dhero button span, .dh-m li, .dnav button, .aw-c > *, .ft-y, .ft-no")].map((e) => { const a = lum(rgb(getComputedStyle(e).color)), b = lum(bgOf(e)); const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); return r < 4.5 ? e.textContent.trim().slice(0, 20) + " " + r.toFixed(2) : ""; }).filter(Boolean);
        });
        check(!lowC.length, `DoP page: figures, chips and labels readable, contrast ≥ 4.5:1 (${lowC.join(", ")})`);
        {
          // Only a prize for the camera is the cinematographer's (Katelin Arizmendi was shown with the Gotham prize of an actor of her film)
          const wrong = [];
          for (const k of ["katelin-arizmendi", "linus-sandgren", "hoyte-van-hoytema"]) {
            await go("dop-" + k, 1200);
            wrong.push(...await p.evaluate(() => [...document.querySelectorAll(".sea-n .s-won")].map((x) => x.textContent).filter((t) => !/cinemato|photograph|camera|image|frog|visual|artistic contribution/i.test(t))));
          }
          check(!wrong.length, `DoP page: "Won" only for prizes of cinematography (${wrong.join(" | ") || "none wrong"})`);
          await go("dop-roger-deakins", 1200);
        }
        await p.click('[data-dpmore="films"]'); await p.waitForTimeout(300);
        check(await p.evaluate(() => document.querySelectorAll(".fnames li").length === 40), "Show all 40 films");
        { const wd = await p.evaluate(() => ({ n: document.querySelectorAll("#d-words .dwords li").length, first: (document.querySelector("#d-words .dwords li") || {}).textContent, more: (document.querySelector("#d-words .dw-m summary") || {}).textContent }));
          await p.click("#d-words .dw-m summary"); await p.waitForTimeout(300);
          check(wd.n === 13 && /^2020Smoke Archive Talk 1/.test(wd.first) && wd.more === "7 more" && await p.evaluate(() => document.querySelectorAll("#d-words .dwords li").length === 13), `DoP page: what they said in earlier years, on their page (${JSON.stringify(wd)})`);
          { // A video or a podcast of the page opens in the site's players (the owner, 28 December 2026)
            const w = await p.evaluate(() => { const L = [...document.querySelectorAll("#d-words .dwords li")], of = (t) => L.find((l) => l.textContent.includes(t)), v = of("Smoke Archive Video"), e = of("Smoke Archive Episode"); return { v: v && v.querySelector("a") && v.querySelector("a").getAttribute("href"), e: !!(e && e.querySelector("button[data-wpod],button[data-arplay]")), ext: L.filter((l) => /youtube\.com|youtu\.be/.test((l.querySelector("a") || {}).href || "")).length }; });
            await p.evaluate(() => [...document.querySelectorAll("#d-words .dwords button")][0].click()); await p.waitForTimeout(500);
            const played = await p.evaluate(() => !!document.querySelector("#d-words .ar-em iframe") || !document.getElementById("player").hidden);
            await p.evaluate(() => { document.getElementById("plClose").click(); document.querySelector('#d-words .dwords a[href^="#videos-"]').click(); }); await p.waitForTimeout(1800);
            const st = await p.evaluate(() => ({ h: location.hash, frame: !!document.querySelector("#rlStage iframe"), t: (document.querySelector("#rlStage h2") || {}).textContent, n: document.querySelectorAll("#rlFeed .vcard").length }));
            check(/^#videos-arch-/.test(w.v || "") && w.e && !w.ext && played && st.frame && /Smoke Archive Video/.test(st.t || "") && st.n > 1, "DoP page: videos open and start in the Videos player, podcasts play as in Podcasts " + JSON.stringify([w, played, st]));
            await p.evaluate(() => document.getElementById("rlGrid").click());
          }
          for (const r of ["home", "home-news", "videos", "podcasts"]) { await go(r, 900); check(await p.evaluate(() => !/Smoke Archive Talk/.test(document.body.innerText)), `the archive of interviews is not on #${r}`); }
          // Archive cards belong exclusively to the dedicated archive view.
          for (const [r, box, news] of [["podcasts","podArch","#podList .ep"],["videos","rlArch","#rlFeed .vcard"]]) {
            await go(r, 1500);
            check(await p.evaluate(([box,news]) => {
              const el=document.getElementById(box);
              return el.hidden && !el.children.length && !!document.querySelector(news);
            },[box,news]), `#${r}: New renders no archive preview`);
          }
          await go("home", 900); check(await p.evaluate(() => !/Smoke Archive (Episode|Video)/.test(document.body.innerText)), "Home shows nothing from the archive of episodes and videos");
          await go("dop-roger-deakins", 1200); }
        { // Frequent directors: two films or more, co-directors apart. Films have no page of their own (the owner, 25 December 2026)
          const fd = await p.evaluate(() => [...document.querySelectorAll("#d-directors .fdirs li")].map((l) => [l.querySelector("b").textContent, l.querySelector(".fd-h span").textContent, [...l.querySelectorAll(".fd-f i")].map((a) => a.textContent).join(", ")]));
          check(JSON.stringify(fd) === JSON.stringify([["Smoke Director", "3 films", "Smoke Film 1, Smoke Film 3, Smoke Film 4"], ["Smoke Partner", "2 films", "Smoke Film 1, Smoke Film 6"]]), `DoP page: Frequent directors, two films or more, co-directors apart (${JSON.stringify(fd)})`);
          check(await p.evaluate(() => !document.querySelector('a[href^="#film-smoke"]')), "no links to film pages");
          await go("film-smoke-film-3-2023", 700); check(await p.evaluate(() => location.hash === "#home" && !document.getElementById("v-home").hidden), "an old address of a film page opens Home");
          // Videos and Podcasts: the archive view, by year and order, on a phone and on a desktop
          for (const [w, h] of [[390, 844], [1280, 900]]) for (const [r, view, list, t] of [["podcasts", "v-pods", "podList", "Smoke Archive Episode"], ["videos", "v-reels", "rlFeed", "Smoke Archive Video"]]) {
            await p.setViewportSize({ width: w, height: h }); await go(r, 900);
            await p.click(`#${view} .mview [data-mview="arch"]`); await p.waitForTimeout(300);
            const a = await p.evaluate(([view, list, t]) => { const v = document.getElementById(view); return { has: v.innerText.includes(t), hidden: document.getElementById(list).hidden, years: v.querySelectorAll("[data-aryr]").length, over: document.documentElement.scrollWidth - innerWidth, on: v.querySelector('.mview [aria-pressed="true"]').textContent }; }, [view, list, t]);
            check(a.has && a.hidden && a.years > 1 && a.over <= 0 && /archive/i.test(a.on), `[${w}] #${r}: the archive view has the older items alone, with their years (${JSON.stringify(a)})`);
            await p.selectOption(`#${view} [data-arsort]`, "old"); await p.waitForTimeout(200);
            await p.click(`#${view} [data-aryr]:nth-child(2)`); await p.waitForTimeout(200);
            check(await p.evaluate(([view, t]) => { const v = document.getElementById(view); return v.innerText.includes(t) && v.querySelector("[data-arsort]").value === "old" && v.querySelector("[data-aryr]:nth-child(2)").getAttribute("aria-pressed") === "true"; }, [view, t]), `[${w}] #${r}: the archive by year and order`);
            if (r === "videos") { await p.click("#rlArch [data-arwatch]"); await p.waitForTimeout(300); check(await p.evaluate(() => document.querySelectorAll("#rlArch iframe").length === 1 && /youtube-nocookie/.test(document.querySelector("#rlArch iframe").src)), `[${w}] an older video plays in its tile`); }
            await p.click(`#${view} [data-aryr=""]`); await p.selectOption(`#${view} [data-arsort]`, "new"); await p.click(`#${view} .mview [data-mview="new"]`); await p.waitForTimeout(200);
            check(await p.evaluate((list) => !document.getElementById(list).hidden && !document.querySelector("#"+list+" ~ .march [data-ar]"), list), `[${w}] #${r}: back to the newest`);
            if (r === "podcasts" && await p.$("#podList [data-play]")) {
              check(await p.evaluate(() => !/Listen in the story/i.test((document.getElementById("podList") || {}).textContent || "")), `[${w}] Podcasts: zero "Listen in the story" cards`);
              await p.click("#podList [data-play]"); await p.click("#plText"); await p.waitForTimeout(200);
              check(await p.evaluate(() => !document.getElementById("txPanel").hidden && document.querySelector("#txBody p") && document.documentElement.scrollWidth <= innerWidth), "Podcasts: the Text button opens the transcript panel and asks before it downloads anything");
              await p.click("#plClose"); check(await p.evaluate(() => document.getElementById("txPanel").hidden && document.getElementById("player").hidden), "Podcasts: closing the player closes the transcript");
            }
          }
          await p.setViewportSize({ width: 1280, height: 900 }); await go("dop-roger-deakins", 1200); }
        await p.click('.dnav [data-dpgo="d-awards"]'); await p.waitForTimeout(900);
        check(await p.evaluate(() => { const r = document.getElementById("d-awards").getBoundingClientRect(); return r.top > 0 && r.top < 300 && document.activeElement.id === "d-awards"; }), "DoP page: the section links go to their section");
        p.off("request", cnt);
      }
      await go("sources-health", 1500);
      check(await p.evaluate(() => /Book catalog sources/.test((document.getElementById("bkHealth") || {}).textContent || "") && /blocked \(HTTP 403/.test(document.getElementById("bkHealth").textContent) && /120 of 400 cinematographers/.test(document.getElementById("bkHealth").textContent)), "Pipeline health: Book catalog sources with each source's status and the author sweep");
      for (const [w, h] of [[375, 812], [1440, 900]]) {
        const bc = await b.newContext({ serviceWorkers: "block", viewport: { width: w, height: h }, isMobile: w < 700 });
        await bc.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
        await bc.route(/\/data\/books\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: overrides.get("/data/books.json") }));
        await bc.route(/\/data\/dop-profiles\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: overrides.get("/data/dop-profiles.json") }));
        const bp = await bc.newPage(); const errs = []; bp.on("pageerror", (e) => errs.push(e.message)); bp.on("console", (m) => { if (m.type() === "error" && !/ERR_|Failed to load resource|net::/.test(m.text())) errs.push(m.text()); });
        for (const route of ["#books", "#books-dop-roger-deakins"]) {
          await bp.goto(base + route); await bp.waitForTimeout(2500);
          const o = await bp.evaluate(() => { const vw = document.documentElement.clientWidth; const wide = [...document.querySelectorAll("#v-books *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > vw + 1 || r.left < -1) && !e.closest(".chips,.seg,.views"); }).slice(0, 3).map((e) => e.className || e.tagName); return { sw: document.documentElement.scrollWidth, vw, wide, cards: document.querySelectorAll("#bkList .bk").length, broken: [...document.querySelectorAll("#bkList img")].filter((i) => i.complete && !i.naturalWidth).length }; });
          check(o.cards >= 1 && o.sw <= o.vw + 1 && !o.wide.length && !o.broken && !errs.length, `${w}px ${route}: no horizontal overflow, no broken covers, no console errors (${o.sw}/${o.vw}, ${o.cards} cards${o.wide.length ? "; " + o.wide.join(", ") : ""}${errs.length ? "; " + errs[0] : ""})`);
        }
        await bp.goto(base + "#watchlist"); await bp.waitForTimeout(2500);
        await bp.evaluate(() => { location.hash = "#dop-roger-deakins"; }); await bp.waitForTimeout(1500);
        const dq = await bp.evaluate(() => { const vw = document.documentElement.clientWidth; return { vw, sw: document.documentElement.scrollWidth, items: document.querySelectorAll(".fnames li").length, wide: [...document.querySelectorAll("#listInfo *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > vw + 1 && !e.closest(".dnav,.vh"); }).length }; });
        check(dq.items === 36 && dq.sw <= dq.vw + 1 && !dq.wide && !errs.length, `${w}px DoP page fits the screen (${JSON.stringify(dq)}${errs.length ? "; " + errs[0] : ""})`);
        await bc.close();
      }
      overrides.set("/data/books.json", "{bad"); await p.goto(base + "#books"); await p.reload(); await p.waitForTimeout(4500);
      check(await p.evaluate(() => /book list could not be loaded/.test(document.getElementById("bkBox").textContent) && !!document.getElementById("bkRetry")), "#books: a broken file says so, with Retry");
      overrides.delete("/data/books.json"); await go("home", 300); await p.reload(); await p.waitForTimeout(800);
      // Screenplays (#screenplays): nav link right after Techniques, separate Films/TV Series sub-tabs, 5 dedicated tags each, no Season/Sort/All, stacked credits & unified DoP font
      check(await p.evaluate(() => !!document.querySelector('#navIn a[href="#screenplays"]')), "Screenplays is in the main navigation");
      // Deliver the catalogue only after Techniques has painted its first card.
      {
        const cold = await ctx.newPage(); watch(cold);
        const link = "https://example.org/script.pdf", title = 'Light & "Shadow"';
        const films = [title, "Unmatched"].map(t => ({ t, y: new Date().getFullYear(), dop: "Test DoP",
          k: [{ n: "Daylight", x: "Window lighting", tp: ["Lighting"], src: [] }] }));
        await cold.route(/\/data\/techniques\.json/, route => route.fulfill({ json: { films } }));
        const first = cold.locator("#tqBox .tq-h h3").filter({ hasText: title });
        await cold.route(/\/data\/screenplays\.json/, async route => {
          await first.waitFor({ state: "visible" });
          await route.fulfill({ json: { items: [{ title, primaryUrl: link }] } });
        });
        await cold.goto(base + "#techniques", { waitUntil: "domcontentloaded" });
        const chip = first.locator("a.sp-chip");
        await chip.waitFor({ state: "visible" });
        check(await chip.getAttribute("href") === link && await cold.locator("#tqBox .sp-chip").count() === 1,
          "Techniques: the first visit shows the matching script without navigating away");
        await cold.close();
      }
      overrides.set("/data/screenplays.json", JSON.stringify({
        v: 2,
        meta: { generatedAt: "2026-12-30T00:00:00Z", total: 3, films: 2, series: 1, sources: [] },
        items: [
          { id: "fm-smoke-2026", title: "Smoke Film Script", mediaType: "film", year: 2026, draftInfo: "FYC", writers: ["Jane Writer", "Second Long-Name Screenwriter"], director: "John Dir", dop: "Roger Deakins", tags: ["screenplay-award", "best-picture", "watchlist-dop", "box-office"], festivals: ["Cannes"], screenplayAwards: [{ award: "BAFTA", category: "Best Original Screenplay", year: 2027, status: "winner", won: true }, { award: "Academy Awards", category: "Best Original Screenplay", year: 2027, status: "winner", won: true }], bestPictureAwards: [{ award: "Academy Awards", category: "Best Picture", year: 2027, status: "nominee", won: false }], primaryUrl: "https://www.scriptslug.com/script/the-odyssey-2026", linkType: "page", accessType: "public", status: "live", sourceName: "Script Slug", alternateLinks: [] },
          { id: "fm-nonwl-2026", title: "Smoke NonWL Film", mediaType: "film", year: 2026, writers: ["Alex Scripter"], director: "Pat Helmer", dop: "Unknown Cinematographer", tags: ["box-office"], festivals: ["Venice"], screenplayAwards: [], primaryUrl: "https://studio.example/expired-fyc.pdf", originalPdfUrl: "https://studio.example/expired-fyc.pdf", originalStatus: "expired", r2Url: "https://scripts.example.com/screenplays/films/2026/2026-smoke-nonwl-film.pdf", linkType: "pdf", accessType: "public", status: "expired", sourceName: "Studio FYC", alternateLinks: [] },
          { id: "tv-smoke-2026", title: "Smoke TV Pilot", mediaType: "series", year: 2026, episodeLabel: "S01E01 · Pilot", scriptType: "Pilot", writers: ["Sam Showrunner"], creators: ["Sam Showrunner"], director: "Sam Showrunner", dop: "NonWL TV DoP", tags: ["best-series", "acclaimed"], bestSeriesAwards: [{ award: "Emmy Awards", category: "Outstanding Drama Series", year: 2026, status: "winner", won: true }], screenplayAwards: [], primaryUrl: "https://assets.scriptslug.com/live/pdf/scripts/smoke-pilot.pdf", linkType: "pdf", accessType: "public", status: "live", sourceName: "Script Slug", alternateLinks: [] }
        ]
      }));
      await p.goto(base + "#screenplays"); await p.reload(); await p.waitForTimeout(1200);
      const checkSpLayout = async (label) => {
        return p.evaluate((lbl) => {
          const box = document.getElementById("spBox");
          const btns = [...box.querySelectorAll("#spList .sp-btn")];
          const allRead = btns.length > 0 && btns.every((b) => b.textContent.trim() === "Read");
          const slugLink = btns.find((b) => /scriptslug\.com\/script\//.test(b.href));
          const slugHasPage1 = !!slugLink && slugLink.href === "https://www.scriptslug.com/script/the-odyssey-2026?page=1";
          const r2Link = btns.find((b) => /scripts\.example\.com\/screenplays\/films\/2026\/2026-smoke-nonwl-film\.pdf/.test(b.href));
          const r2FallbackOk = !!r2Link;
          const firstCard = [...box.querySelectorAll("#spList .sp-card")].find((c) => /Smoke Film Script/.test(c.textContent));
          const badgeKinds = firstCard ? [...firstCard.querySelectorAll(".bk-tags [data-sp-badge]")].map((el) => el.getAttribute("data-sp-badge")) : [];
          const awardTexts = firstCard ? [...firstCard.querySelectorAll('.bk-tags [data-sp-badge="award"]')].map((el) => el.textContent.trim()) : [];
          const badgeOrderOk = badgeKinds.length >= 4 && /^filter+(?:,filter)*,award+(?:,award)*,draft$/.test(badgeKinds.join(",")) && /^Oscar\b/.test(awardTexts[0] || "");
          let overlaps = 0;
          for (const row of box.querySelectorAll("#spList .sp-cr-row")) {
            const dt = row.querySelector("dt"), dd = row.querySelector("dd");
            if (!dt || !dd) continue;
            const a = dt.getBoundingClientRect(), b = dd.getBoundingClientRect();
            const sameLine = Math.abs(a.top - b.top) < Math.max(a.height, b.height);
            if (sameLine && a.right >= b.left) overlaps++;
          }
          const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
          return { lbl, allRead, slugHasPage1, r2FallbackOk, badgeOrderOk, awardTexts, overlaps, overflow };
        }, label);
      };
      const spFilm = await p.evaluate(() => {
        const box = document.getElementById("spBox");
        const med = [...box.querySelectorAll("[data-spmed]")].map((b) => b.firstChild.textContent.trim());
        const tags = [...box.querySelectorAll("[data-sptag]")].map((b) => b.textContent.trim());
        const hasSeason = /\bseason\b/i.test(box.textContent);
        const hasSort = !!document.getElementById("spSort");
        const hasAllBtn = [...box.querySelectorAll("button")].some((b) => /^all\b/i.test(b.textContent.trim()));
        const has2026Pill = tags.some((t) => /2026/.test(t));
        const cards = box.querySelectorAll("#spList .sp-card").length;
        // Verify stacked credits and identical font-family & font-size for non-Watchlist DoP vs Written by
        const nonWlCard = [...box.querySelectorAll("#spList .sp-card")].find((c) => /Smoke NonWL Film/.test(c.textContent));
        const rows = nonWlCard ? [...nonWlCard.querySelectorAll(".sp-cr-row")] : [];
        const dds = rows.map((r) => r.querySelector("dd"));
        const fontMatch = dds.length === 3 && dds.every((d) => getComputedStyle(d).fontFamily === getComputedStyle(dds[0]).fontFamily && getComputedStyle(d).fontSize === getComputedStyle(dds[0]).fontSize);
        const stacked = rows.length === 3 && rows[1].getBoundingClientRect().top > rows[0].getBoundingClientRect().top && rows[2].getBoundingClientRect().top > rows[1].getBoundingClientRect().top;
        return { hidden: document.getElementById("v-screenplays").hidden, med, tags, hasSeason, hasSort, hasAllBtn, has2026Pill, cards, fontMatch, stacked };
      });
      const spDesk = await checkSpLayout("1280x800");
      await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(150);
      const spMob = await checkSpLayout("390x844");
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(150);
      check(!spFilm.hidden && spFilm.cards === 2, `#screenplays: Films sub-tab active by default (${spFilm.cards} film cards)`);
      check(spFilm.med.join("|") === "Films|TV Series", `#screenplays: separate Films and TV Series sub-tabs (${spFilm.med.join("|")})`);
      check(spFilm.tags.join("|") === "Screenplay Awards|Best Picture|Cinematography|DoP Watchlist|Box Office", `#screenplays: exact 5 Film tags (${spFilm.tags.join("|")})`);
      check(!spFilm.hasSeason && !spFilm.hasSort && !spFilm.hasAllBtn && !spFilm.has2026Pill, `#screenplays: zero Season/Sort/All/2026 pill (${JSON.stringify({ hasSeason: spFilm.hasSeason, hasSort: spFilm.hasSort, hasAllBtn: spFilm.hasAllBtn, has2026Pill: spFilm.has2026Pill })})`);
      check(spFilm.stacked && spFilm.fontMatch, `#screenplays: stacked credit rows and identical non-Watchlist DoP font (${JSON.stringify({ stacked: spFilm.stacked, fontMatch: spFilm.fontMatch })})`);
      check(spDesk.allRead && spDesk.slugHasPage1 && spDesk.r2FallbackOk && spDesk.badgeOrderOk && spDesk.overlaps === 0 && !spDesk.overflow, `#screenplays desktop 1280x800: Read CTA, ScriptSlug ?page=1, R2 fallback, Filter->Award(Oscar)->FYC order, 0 overlaps, 0 overflow (${JSON.stringify(spDesk)})`);
      check(spMob.allRead && spMob.slugHasPage1 && spMob.r2FallbackOk && spMob.badgeOrderOk && spMob.overlaps === 0 && !spMob.overflow, `#screenplays mobile 390x844: Read CTA, ScriptSlug ?page=1, R2 fallback, Filter->Award(Oscar)->FYC order, 0 overlaps, 0 overflow (${JSON.stringify(spMob)})`);
      await p.click('#spBox [data-sptag="box-office"]'); await p.waitForTimeout(200);
      check(await p.evaluate(() => document.querySelectorAll("#spList .sp-card").length === 2), "#screenplays: Box Office filter works");
      await p.click('#spBox [data-sptag="box-office"]'); await p.waitForTimeout(200);
      check(await p.evaluate(() => document.querySelectorAll("#spList .sp-card").length === 2), "#screenplays: clicking active tag again toggles it off");
      await p.click('#spBox [data-sptag="box-office"]'); await p.waitForTimeout(150);
      await p.click('#spBox [data-spmed="series"]'); await p.waitForTimeout(200);
      const spTv = await p.evaluate(() => {
        const box = document.getElementById("spBox");
        const tags = [...box.querySelectorAll("[data-sptag]")].map((b) => b.textContent.trim());
        return { cards: box.querySelectorAll("#spList .sp-card").length, text: box.querySelector("#spList").textContent, tags };
      });
      check(spTv.cards === 1 && /Smoke TV Pilot/.test(spTv.text), "#screenplays: switching to TV Series clears incompatible Film tag and shows TV cards");
      check(spTv.tags.join("|") === "Screenplay Awards|Best Series|Cinematography|DoP Watchlist|Acclaimed", `#screenplays: exact 5 TV Series tags (${spTv.tags.join("|")})`);
      const onlyScript = (media, title) => p.evaluate(([m, name]) => {
        const cards = document.querySelectorAll("#spList .sp-card");
        return document.querySelector('#spBox [data-spmed][aria-pressed="true"]').dataset.spmed === m &&
          cards.length === 1 && cards[0].textContent.includes(name) && !!document.querySelector("#spAct [data-spdop]");
      }, [media, title]);
      await p.fill("#spQ", "Pilot");
      await p.click('#spBox [data-sptag="acclaimed"]');
      await p.selectOption("#spYear", "2026");
      await go("screenplays-dop-roger-deakins", 300);
      check(await onlyScript("film", "Smoke Film Script") && !await p.inputValue("#spQ") && !await p.inputValue("#spYear") &&
        !await p.locator('#spBox [data-sptag][aria-pressed="true"]').count(), "#screenplays: DoP link switches from TV to films and clears stale filters");
      await p.click("#spAct [data-spdop]");
      check(p.url().endsWith("#screenplays") && await p.locator("#spList .sp-card").count() === 2, "#screenplays: removing DoP restores films and URL");
      await go("screenplays-dop-roger-deakins", 300);
      check(await onlyScript("film", "Smoke Film Script"), "#screenplays: reopening the same DoP link reapplies the filter");
      await go("screenplays-dop-nonwl-tv-dop", 300);
      check(await onlyScript("series", "Smoke TV Pilot"), "#screenplays: TV-only DoP link switches back to series");
      overrides.delete("/data/screenplays.json"); await go("home", 300); await p.reload(); await p.waitForTimeout(800);
    }
    {
      await go("home", 1200);
      const sv = await p.evaluate(() => ({ nav: !!document.querySelector('#navUtil a[href="#saved"]'), save: !!document.querySelector("[data-save]"), alert: !!document.getElementById("alertBtn"), view: !!document.getElementById("v-saved"), trend: !!document.getElementById("trendFilters"), th: (document.getElementById("trendH") || {}).textContent || "" }));
      check(!sv.nav && !sv.save && !sv.alert && !sv.view, `Saved and award alerts are gone (${JSON.stringify(sv)})`);
      check(!sv.trend && sv.th === "Top stories", `Home: top stories, no category buttons (${sv.th})`);
      await go("saved", 800);
      check(await p.evaluate(() => !document.getElementById("v-home").hidden), "#saved opens Home");
    }
    await go("home", 1000);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    let navFocus = null;
    for (let i = 0; i < 25 && !navFocus; i++) { await p.keyboard.press("Tab"); navFocus = await p.evaluate(() => { const a = document.activeElement; if (!a || !a.closest("#navIn")) return null; const cs = getComputedStyle(a); return { t: a.textContent.trim(), ring: (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== "none" }; }); }
    check(!!navFocus && navFocus.ring, `keyboard: Tab reaches the navigation with a focus ring (${navFocus ? navFocus.t : "not reached"})`);
    await go("search", 1200);
    await p.fill("#sq", ""); await p.type("#sq", "came", { delay: 20 }); await p.waitForTimeout(400);
    const sg = await p.evaluate(() => ({ n: document.querySelectorAll("#sqSug li").length, exp: document.getElementById("sq").getAttribute("aria-expanded") }));
    check(sg.n > 0 && sg.exp === "true", `Search suggests as you type (${sg.n})`);
    await p.keyboard.press("ArrowDown"); await p.keyboard.press("Enter"); await p.waitForTimeout(500);
    check(await p.evaluate(() => /^#search\?/.test(location.hash) && !!document.querySelector("#sxActive .chip-x, #sq:not(:placeholder-shown)")), "a picked suggestion becomes a query or a filter in the address");
    await p.fill("#sq", "cinematographer"); await p.waitForTimeout(800); await p.keyboard.press("Escape");
    const sx = await p.evaluate(() => ({ h: location.hash, marks: document.querySelectorAll("#searchBody mark").length, adv: !!document.querySelector("details#sfAdv select#sfK"), quick: document.querySelectorAll("#sxQuick .pill").length }));
    check(/q=cinematographer/.test(sx.h) && sx.marks > 0 && sx.adv && sx.quick >= 4, `Search: state in the address, ${sx.marks} highlights, quick chips, Advanced filters`);
    check(await p.evaluate(() => !document.querySelector("#searchBody .it.row > .labs") && ![...document.querySelectorAll("#searchBody p.x")].some((x) => /https?:\/\//.test(x.textContent))), "Search: result labels sit in the text column, snippets have no bare links");
    await p.goto(base + "#search?q=lighting&k=Interview"); await p.waitForTimeout(1500);
    check(await p.evaluate(() => document.getElementById("sq").value === "lighting" && document.getElementById("sfK").value === "Interview" && /Interview/.test(document.getElementById("sxActive").textContent)), "a #search?… link restores the query and filters");
    await p.goto(base + "#topic-tg-light"); await p.waitForTimeout(1500);
    check(await p.evaluate(() => /^#search\b/.test(location.hash) && document.getElementById("sxHub").hidden && !document.getElementById("sfRt") && !document.getElementById("sfRl")), "old gear/craft hub links open Search; no topic or relevance filters");
    {
      const tc = await b.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 }, colorScheme: "light" });
      await tc.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
      await tc.addInitScript(() => { try { localStorage.setItem("dopGazette.theme", "light"); } catch (e) {} });
      const tp = await tc.newPage(); watch(tp);
      await tp.goto(base); await tp.waitForTimeout(700);
      const t0 = await tp.evaluate(() => ({ th: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor, btn: !!document.getElementById("themeBtn") }));
      check(t0.th === "dark" && t0.bg === "rgb(18, 19, 20)" && !t0.btn, `dark only: no theme button, dark on a light system and with an old light choice (${t0.th}, ${t0.bg})`);
      await tc.close();
    }
    {
      const wlj = JSON.parse(fs.readFileSync(path.join(ROOT, "data/watchlist.json"), "utf8"));
      const now = Date.now(), act = wlj.names.filter((w) => (w.aw || []).some((r) => Date.parse(r.from) <= now && now <= Date.parse(r.to) + 864e5));
      if (act.length) {
        await go("watchlist", 1500);
        const has = await p.evaluate(() => !!document.getElementById("wAw"));
        await p.click("#wAw"); await p.waitForTimeout(700);
        const aw = await p.evaluate(() => ({ rows: document.querySelectorAll("#watchBody tr").length, lines: document.querySelectorAll("#watchBody .awl").length, sub: document.getElementById("listSub").textContent }));
        check(has && aw.rows === aw.lines && aw.rows > 0 && /award season/.test(aw.sub), `Watchlist › Award season: ${aw.rows} names, each with its prize`);
        await p.click("#wAw"); await p.waitForTimeout(300);
      } else check(true, "Watchlist › Award season: no camera prize under way in this data", "warning");
    }
    if (fs.existsSync(path.join(ROOT, "data/film/index.json"))) {
      const fl = JSON.parse(fs.readFileSync(path.join(ROOT, "data/film/latest.json"), "utf8"));
      const vn = (t) => new Date(Date.parse(t) + 7 * 36e5).toISOString().slice(0, 10);
      const top = fl.length ? vn(fl.reduce((m, x) => (x.at > m ? x.at : m), "")) : "";
      const fidx = JSON.parse(fs.readFileSync(path.join(ROOT, "data/film/index.json"), "utf8"));
      if (top && (fidx.days || []).some((d) => d[0] < top)) {
        overrides.set("/data/film/latest.json", JSON.stringify(fl.filter((x) => vn(x.at) === top)));
        await p.goto(base + "#home-news"); await p.reload(); await p.waitForTimeout(1500);
        let txt = "", before = 0;
        for (let i = 0; i < 40; i++) {
          txt = await p.evaluate(() => { const b = document.getElementById("homeMore"); return b && !b.hidden ? b.textContent : ""; });
          if (!txt || /^Load stories from/.test(txt)) break;
          await p.click("#homeMore"); await p.waitForTimeout(150);
        }
        before = await p.evaluate(() => document.querySelectorAll("#homeList .it").length);
        const offered = /^Load stories from/.test(txt);
        let after = before;
        for (let i = 0; offered && i < 4 && after <= before; i++) {
          const t = await p.evaluate(() => { const b = document.getElementById("homeMore"); return b && !b.hidden ? b.textContent : ""; });
          if (/^Show more/.test(t)) { await p.click("#homeMore"); await p.waitForTimeout(300); }
          else if (/^Load stories from/.test(t)) { txt = t; await p.click("#homeMore"); await p.waitForTimeout(1500); }
          else break;
          after = await p.evaluate(() => document.querySelectorAll("#homeList .it").length);
        }
        check(offered && after > before, `Film News loads older film press days from the archive (${txt || "no button"}: ${before} → ${after} stories)`);
        overrides.delete("/data/film/latest.json"); await p.reload(); await p.waitForTimeout(600);
      } else check(true, "Film press archive: one day only in this data, nothing older to load", "warning");
    }
    await go("sources-health", 1800);
    const hl = await p.evaluate(() => ({ box: !document.getElementById("healthBox").hidden, main: document.getElementById("scopeMain").hidden, badge: !!document.querySelector("#healthBox .badge"), h1: document.getElementById("scopeH1").textContent }));
    check(hl.box && hl.main && hl.badge && hl.h1 === "Pipeline health", "Sources › Pipeline health shows a status badge");
    const ck = await p.evaluate(() => ({ n: document.querySelectorAll(".hl-checks li").length, build: !!document.querySelector(".hl-build"), txt: [...document.querySelectorAll(".hl-checks li")].map((l) => l.textContent).join(" | ") }));
    check(ck.n >= 3 && ck.build && !/undefined|NaN/.test(ck.txt), `Pipeline health › Checks: ${ck.n} checks and the live build line`);
    {
      const runs = JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/runs.json"), "utf8"));
      // Just after midnight in Vietnam. Keep this clock isolated from the other checks.
      const health = await ctx.newPage(); watch(health);
      const now = Date.parse("2026-12-31T17:01:00Z");
      await health.addInitScript(t => { Date.now = () => t; }, now);
      const old = new Date(now - 6 * 36e5).toISOString().replace(/\.\d+Z$/, "Z");
      const r0 = Object.assign({}, runs[0], { at: old, stages: [{ n: "festivals", st: "partial", at: old, s: 3, note: "festivals.mjs exited with 1" }] });
      const fi = JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/index.json"), "utf8"));
      const dayKey = back => new Date(now + 7 * 36e5 - back * 864e5).toISOString().slice(0, 10);
      const days = Array.from({ length: 34 }, (_, i) => [dayKey(i), 1]).filter((_, i) => ![0, 1, 30, 31].includes(i));
      const fi2 = Object.assign({}, fi, { days });
      overrides.set("/data/feed/runs.json", JSON.stringify([r0].concat(runs.slice(1).map((r) => Object.assign({}, r, { at: old })))));
      overrides.set("/data/feed/index.json", JSON.stringify(fi2));
      await health.goto(base + "#sources-health");
      await health.waitForFunction(() => document.querySelector(".hl-checks")?.textContent.includes("Archive days"));
      const an = await health.evaluate(() => [...document.querySelectorAll(".hl-checks li")].map((l) => l.textContent).join(" | "));
      check(/Problem\s*Updates/.test(an), "Checks: no run for hours is a problem");
      check(/Check\s*Last run stages.*festivals: partial/.test(an), "Checks: a partial stage of the last run is listed");
      check(/Problem\s*Archive days/.test(an) && an.includes("No stories saved on 2026-12-02, 2026-12-31."), "Checks: missing archive days include yesterday and day 30, excluding today and day 31 in Vietnam");
      await health.close();
      overrides.delete("/data/feed/runs.json"); overrides.delete("/data/feed/index.json");
      await p.reload(); await p.waitForTimeout(800);
    }
    await go("home", 900);
    const navs = await p.evaluate(() => ({ nav: [...document.querySelectorAll("#navIn a")].map((a) => a.textContent).join("|"), pills: [...document.querySelectorAll("#homePills a")].map((a) => a.firstChild.textContent).join("|") }));
    check(navs.nav === "Home|Techniques|Screenplays|Trending|Awards & Festivals|Releases|Books|Watchlist|Videos|Podcasts", `main navigation: ${navs.nav}`);
    check(navs.pills === "Cinematography|News|Feature Films|TV Series|Case Studies|Interviews|Gear & Optics|Film & Color|Societies & Honors", `Home sub tabs: ${navs.pills}`);
    const hm = await p.evaluate(() => ({ n: document.querySelectorAll("#homeList .it").length, film: !!document.querySelector("#hero .fzp, #subs .fzp"), other: !!document.querySelector("#v-home #festHome, #v-home #wlHome, #v-home #sections, #v-home #rankList") }));
    check(hm.n > 10 && !hm.film && !hm.other, `Home front leads with cinematography stories only (${hm.n} stories, film press ${hm.film})`);
    { const bl = await p.evaluate(() => ({ heads: [...document.querySelectorAll("#hTopics .tblk h2 span")].map((x) => x.textContent), few: [...document.querySelectorAll("#hTopics .tgrid")].filter((g) => !g.children.length).length, posters: document.querySelectorAll("#hStripList li").length, dead: [...document.querySelectorAll("#hero h2, #subs h3, #hTopics h3, #tk")].filter((h) => /\b(dies|dead at|obituary|passed away)\b/i.test(h.textContent)).map((h) => h.textContent) }));
      check(bl.heads.join("|") === "Case Studies|Interviews|Gear & Optics|Film & Color|Societies & Honors" && !bl.few, `Home: all topics in navigation order (${bl.heads.join(", ")})`);
      const st = await p.evaluate(() => [...document.querySelectorAll("#homeList .it :is(h3,h4) a")].slice(0, 12).filter((x) => getComputedStyle(x).textDecorationLine !== "none" || !/Serif/i.test(getComputedStyle(x).fontFamily)).length);
      check(st === 0, `Home: headlines of the list carry the headline style (${st} without)`);
      check(!bl.dead.length, `Home: no death leads the page or its blocks (${bl.dead.join(" | ") || "none"})`);
      const nom = await p.evaluate(() => [...document.querySelectorAll("#hStripList i")].map((x) => parseInt(x.textContent, 10)));
      check(nom.every((n, i) => n >= 1 && (!i || n <= nom[i-1])), `Home: cinematography nominees ranked by descending count (${nom.join(", ")})`);
      const vh = await p.evaluate(() => ["hWatchH", "hPodsH"].map((i) => document.getElementById(i).firstChild.textContent).join("|"));
      check(vh === "Videos|Podcasts", `Home: ${vh}`);
      const kit = await p.evaluate(() => [...document.querySelectorAll("#v-home :is(h2,h3,h4) a[href^='#read-']")].map((a) => a.textContent).filter((t) => /\b(firmware|smartphone|r\u00f8de|nanlite|selfie|stream deck|in stock|jobs roundup)\b/i.test(t)));
      check(!kit.length, `Home, Cinematography: no phone, firmware, streaming or shop news (${kit.slice(0, 3).join(" | ") || "none"})`); }
    { const ids = await p.evaluate(() => (document.getElementById("tk").dataset.ids || "").split(" ").filter(Boolean));
      const grab = async () => { const m = await p.$("#homeMore:not([hidden])"); if (m) { await m.click(); await p.waitForTimeout(500); } return p.evaluate(() => [...document.querySelectorAll("#homeList a[href^='#read-']")].map((a) => a.getAttribute("href").slice(6))); };
      const have = new Set(await grab());
      await go("home-news", 700); (await grab()).forEach((i) => have.add(i)); await go("home-tv", 700); (await grab()).forEach((i) => have.add(i)); await go("home-news-tv", 700); (await grab()).forEach((i) => have.add(i)); await go("home", 700);
      const miss = ids.filter((i) => !have.has(i));
      check(ids.length >= 5 && !miss.length, `Newest strip ⊂ Latest news (Cinematography + Film News + TV Series): ${ids.length} stories, ${miss.length} missing${miss.length ? " (" + miss.join(" ") + ")" : ""}`); }
    const junk = await p.evaluate(() => { const RE = /\b(trump|taylor swift|women in entertainment|new to streaming|what to watch|composers?|soundtrack)\b/i, CAST = /\bto star as\b/i; return [...document.querySelectorAll("#hero h2, #subs h3, #homeList > .it h3")].filter((h) => RE.test(h.textContent) || (CAST.test(h.textContent) && !h.closest("#hero, #subs"))).map((h) => h.textContent.trim()); });
    check(!junk.length, `Home front and ticker: no politics, celebrity, streaming-list or film-music story${junk.length ? " (" + junk.slice(0, 3).join(" | ") + ")" : ""}`);
    {
      const sh = await p.evaluate(() => ({ more: document.querySelectorAll("#homeList details.more-src").length, rows: [...document.querySelectorAll("#homeList > .it")].map((a) => ((a.querySelector(".src") || {}).textContent || "").trim()) }));
      const cnt = {}; sh.rows.forEach((s) => { cnt[s] = (cnt[s] || 0) + 1; });
      check(sh.more === 0, "Latest news: no \"+N more from …\" groups; every story is listed");
      check(Object.values(cnt).some((n) => n > 2) || sh.rows.length < 10, `Latest news: an outlet with several stories shows all of them (${Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 2).map((e) => e.join(" ")).join(", ")})`, "warning");
    }
    const tr = await p.evaluate(() => { const ts = [...document.querySelectorAll("#homeList > .it time")].map((t) => Date.parse(t.getAttribute("datetime") || "") || 0).filter(Boolean); return { top: !document.getElementById("trendHead").hidden && !!document.querySelector("#hero .it"), latest: !document.getElementById("latestH").hidden, ordered: ts.every((v, i) => !i || v <= ts[i - 1] + 6e4) }; });
    check(tr.top && tr.latest, "Home: top stories first, Latest below");
    const trM = await p.evaluate(() => ({ btn: !!document.querySelector("#trendFilters,[data-trend]"), h: document.getElementById("trendH").textContent, cards: document.querySelectorAll("#hero .it, #subs .it").length }));
    check(!trM.btn && trM.cards === 5, `Home: a lead and four top stories (${trM.cards} cards)`);
    check(tr.ordered, "Home: latest news newest first by effective time (publication capped at collection)");
    const lq = await p.evaluate(() => { const PROMPT = /^(?=[^"“‘]*$)(?=(?:\S+\s+){0,9}\S+\?$)(?=.*\byou(?:r|'re)?\b).*/i; const top = [...document.querySelectorAll("#hero h2, #subs h3, #hTopics h3")].concat([...document.querySelectorAll("#homeList .it h3")].slice(0, 10)); return { prompt: top.filter((h) => PROMPT.test(h.textContent.trim())).map((h) => h.textContent.trim()), msn: [...document.querySelectorAll("#v-home .src, #v-home .trn a")].filter((a) => / on MSN$|^MSN$|^Yahoo/.test(a.textContent.replace(/\s*↗$/, "").trim())).length }; });
    check(!lq.prompt.length, `Home: no social prompt in the Lead, Trending, Craft or top 10 latest${lq.prompt.length ? " (" + lq.prompt.join(" | ") + ")" : ""}`);
    check(lq.msn === 0, "Home: no republisher copy (MSN, Yahoo) anywhere");
    check(await p.evaluate(() => ![...document.querySelectorAll("#v-home p.x")].some((x) => /https?:\/\//.test(x.textContent))), "Home: no snippet shows a bare link");
    {
      const offIds = new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/offfront.json"), "utf8")).ids || {}));
      const leak = [];
      for (const sec of ["cinematography", "interviews", "bts", "masterclass", "analysis"]) {
        await go("home-" + sec, 900);
        const ids = await p.evaluate(() => [...document.querySelectorAll("#homeList article :is(h3,h4) a[href^='#read-']")].map((a) => a.getAttribute("href").slice(6)));
        ids.filter((id) => offIds.has(id)).forEach((id) => leak.push(sec + ":" + id));
      }
      check(leak.length === 0, `cinematography sections hold no off-front story (${leak.join(", ") || "none"})`);
      await go("home", 600);
    }
    const hb = await p.evaluate(() => { const ids = [...document.querySelectorAll("#v-home a[href^='#read-'], #v-home a[href^='#videos-']")].filter((a) => !a.closest("#homeList") && !a.closest(".trn") && !a.closest(".sp-st") && (a.closest("h2,h3") || a.closest(".latest") || a.classList.contains("vthumb"))).map((a) => [a.closest("article, li"), a.getAttribute("href").replace(/^#(read|videos)-/, "")]).filter((v, i, A) => A.findIndex((w) => w[0] === v[0] && w[1] === v[1]) === i).map((v) => v[1]); const dup = ids.filter((x, i) => ids.indexOf(x) !== i); return { dup: [...new Set(dup)], rule: !document.getElementById("leadRule"), wire: [...document.querySelectorAll("#homePills .sw a")].map((b) => b.textContent).join("|"), blocks: ["hStrip", "hSpot", "hWatch"].filter((id) => !document.getElementById(id).hidden) }; });
    check(hb.dup.length === 0, `Home: no story shown twice in the blocks above Latest news${hb.dup.length ? " (" + hb.dup.join(", ") + ")" : ""}`);
    {
      const pick = await p.evaluate(() => { const a = document.querySelector("#hTopics .tblk:nth-child(2) h3 a[href^='#read-']"); return a ? a.getAttribute("href") : ""; });
      if (pick) {
        let found = false;
        for (let i = 0; i < 8 && !found; i++) { found = await p.evaluate((h) => !!document.querySelector('#homeList a[href="' + h + '"]'), pick); if (!found) { const more = await p.$("#homeMore:not([hidden])"); if (!more) break; await more.click(); await p.waitForTimeout(500); } }
        check(found, `Latest news also lists a story shown in a topic block (${pick})`);
        await go("home", 600);
      } else check(true, "Latest news completeness: no block story in this data", "warning");
    }
    check(hb.rule && hb.wire === "Cinematography|News|Feature Films|TV Series", `Home: no (i) rule, Cinematography or News, films or series (${hb.wire})`);
    check(hb.blocks.length >= 2, `Home blocks shown: ${hb.blocks.join(", ")}`, "warning");
    await go("home-news", 900);
    check(await p.evaluate(() => { const its = [...document.querySelectorAll("#homeList .it")]; return its.length > 0 && its.every((i) => i.querySelector(".fzp") || /Production/.test(i.textContent)); }), "Film News front shows Film News only");
    check(await p.evaluate(() => !document.querySelector("#homeList details.more-src")), "Film News: no per-outlet cap");
    { const fnTabs = await p.evaluate(() => ({ t: [...document.querySelectorAll("#homePills .tabs a")].map((a) => a.textContent).join("|"), b: document.querySelectorAll("#hTopics .tblk").length, on: (document.querySelector("#homePills .sw a[aria-current]") || {}).textContent })); check(fnTabs.on === "News" && fnTabs.t === "Production|Craft|Interviews|Awards & Festivals|Reviews|Box Office" && fnTabs.b === 6, `Film News has its 6 redesigned tabs and blocks (${fnTabs.t}; ${fnTabs.b} blocks)`); }
    await go("home-news-tv", 900);
    { const tvTabs = await p.evaluate(() => ({ t: [...document.querySelectorAll("#homePills .tabs a")].map((a) => a.textContent).join("|"), on: (document.querySelector("#homePills .sw a[aria-current]") || {}).textContent })); check(tvTabs.on === "News" && tvTabs.t === "Series & News|Craft & Interviews|Awards & Reviews", `TV News has its 3 redesigned tabs (${tvTabs.t})`); }
    await go("home", 600);
    for (const c of ["interviews", "cinematography", "gear-optics", "case-studies", "film-color", "societies", "production"]) {
      await go("home-" + c);
      const ok = await p.evaluate(() => !!document.querySelector('#latestPills a[aria-current="true"]') && document.querySelectorAll("#listBody .it").length > 0);
      if (c !== "cinematography") check(await p.evaluate(() => !document.querySelector("#v-list .home-top") && !!document.querySelector("#v-list #lq") && document.documentElement.scrollWidth <= innerWidth + 1), `Filtered list on ${c}`);
      check(ok, `sub tab #home-${c} works`);
    }
    { // one card per film, whatever the number of festivals and awards it is at (24 Dec 2026)
      const F = JSON.parse(fs.readFileSync(path.join(ROOT, "data/festivals.json"), "utf8")).festivals, seen = {};
      for (const e of F) for (const x of e.films || []) for (const d of x.dop || []) if (x.wp) { const k = d + "|" + x.wp; (seen[k] ||= { d, t: x.t, n: 0 }).n++; }
      const m = Object.values(seen).sort((a, b) => b.n - a.n)[0];
      if (m && m.n > 1) {
        const id = m.d.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[łŁ]/g, "l").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
        await go("dop-" + id, 1500);
        const c = await p.evaluate((t) => { const L = [...document.querySelectorAll("ul.films > li.film")].filter((l) => (l.querySelector("h3") || {}).textContent?.toLowerCase().startsWith(t.toLowerCase())); return { cards: L.length, links: L[0] ? new Set([...L[0].querySelectorAll('a[href^="#festival-"]')].map((a) => a.getAttribute("href"))).size : 0 }; }, m.t);
        check(c.cards === 1 && c.links >= m.n, `DoP page: ${m.t} is one card with its ${m.n} festivals and awards (${c.cards} card, ${c.links} links)`);
      }
    }
    await go("films", 1500);
    const tf = await p.evaluate(() => ({ n: document.querySelectorAll(".tfilms > li").length, h: document.querySelectorAll(".tfilms > li h3").length, rk: (document.querySelector(".tfilms .rk") || {}).textContent, buzz: document.querySelectorAll(".tfilms .buzz").length, bo: [...document.querySelectorAll(".tfilms .box-office")].every(x => /(?:Underperforming|Below estimated break-even|Near break-even|Hit|Big hit|Major hit|Breakout hit)/.test(x.textContent) && x.textContent.includes("× budget") && /not profit/.test(x.innerHTML)) }));
    check(tf.n > 5 && tf.h === tf.n && tf.rk === "1" && tf.buzz === tf.n, `Trending Films ranks ${tf.n} films with their details`);
    const noTitle = await p.evaluate(() => [...document.querySelectorAll('.tfilms a[href*="search_query="]')].filter((x) => /search_query=(?:%20|\+)/.test(x.getAttribute("href"))).length);
    check(noTitle === 0, "Trending Films: every trailer search names its film (" + noTitle + " without)");
    check(tf.bo, "Trending Films: box-office assessments show a sourced budget multiple, not a profit claim");
    if (fs.existsSync(path.join(ROOT, "data/tv.json")) && JSON.parse(fs.readFileSync(path.join(ROOT, "data/tv.json"), "utf8")).series.length) { // Television (27 Dec 2026): its own part of Home, of Trending and of Releases
      const T = JSON.parse(fs.readFileSync(path.join(ROOT, "data/tv.json"), "utf8")).series, names = new Set(T.map((x) => x.t));
      await go("films", 1500);
      const ft = await p.evaluate(() => ({ sw: [...document.querySelectorAll("#filmsMedia a")].map((a) => a.textContent.trim()).join("|"), tv: document.querySelectorAll(".tfilms .tv-tag").length }));
      check(/Feature Film.*TV Series/.test(ft.sw) && !ft.tv, `Trending: films and series apart (${ft.sw}; ${ft.tv} series among the films)`);
      const bare = await p.evaluate(() => [...document.querySelectorAll(".tfilms > li")].slice(0, 40).filter((li) => ![...li.querySelectorAll('a[href^="#dop-"]')].length && !/Director(?!TBA)\s*\p{Lu}/u.test(li.textContent.replace(/Not confirmed yet/g, ""))).map((li) => li.querySelector("h3")?.textContent.trim()));
      check(bare.length <= 3, "Trending: the leading films are identified, whichever list names them (" + (bare.join(", ") || "none bare") + ")");
      const Y = new Date().getFullYear(), YS = new Date().getMonth() < 3 ? [Y, Y - 1] : [Y], old = await p.evaluate((YS) => [...document.querySelectorAll(".tfilms > li")].map((li) => [li.querySelector("h3").textContent.trim(), (/Release\s*(?:\d{1,2} \p{L}+ )?(\d{4})/u.exec(li.textContent) || [])[1]]).filter((x) => x[1] && +x[1] < Math.min(...YS) - 1), YS);
      // An old first showing at a festival is allowed only with a cinema release of the year in the shared film index
      const FM = JSON.parse(fs.readFileSync(path.join(ROOT, "data/film-metadata.json"), "utf8")).films, bareT = (t) => String(t || "").replace(/ \([^)]*\)$/, "");
      for (let i = old.length - 1; i >= 0; i--) if (FM.some((m) => bareT(m.t) === old[i][0] && [m.firstRel, m.th].some((d) => YS.includes(+String(d || "").slice(0, 4))))) old.splice(i, 1);
      check(!old.length, "Trending: only films of the year (" + (old.slice(0, 4).join("; ") || "no older one") + ")");
      const order = await p.evaluate(() => [...document.querySelectorAll(".tfilms .cr")].filter((c) => { const t = c.textContent; return t.indexOf("Cinematographer") > -1 && t.indexOf("Cinematographer") < t.indexOf("Director"); }).length);
      check(!order, "Trending: the director comes before the cinematographer");
      const hp = await p.evaluate(() => [...document.querySelectorAll(".tfilms h3")].filter((h) => /^\W*Harry Potter\W*$/.test(h.textContent.trim())).length);
      check(!hp, "Trending, Feature Films: the Harry Potter series is not taken for a film");
      { // On a phone the video on the stage is not listed again under itself (28 Dec 2026)
        const was = p.viewportSize(), seen = () => p.evaluate(() => { const c = document.querySelector("#rlFeed .vcard.on"); return { stage: !document.getElementById("rlStage").hidden, on: !!c, shown: !!c && c.offsetHeight > 0, rest: [...document.querySelectorAll("#rlFeed .vcard")].filter((x) => x.offsetHeight > 0).length }; });
        await p.setViewportSize({ width: 390, height: 844 }); await go("videos", 1200);
        await p.click("#rlTheater"); await p.waitForTimeout(500); const ph = await seen();
        await p.setViewportSize({ width: 1280, height: 900 }); await p.waitForTimeout(300); const dk = await seen();
        await p.click("#rlGrid"); await p.setViewportSize(was);
        check(ph.stage && ph.on && !ph.shown && ph.rest > 0 && dk.shown, "Videos, theater: the playing video is not repeated in the list on a phone; on a wide screen it stays marked in the grid " + JSON.stringify([ph, dk]));
      }
      await go("films-tv", 1500);
      const tt = await p.evaluate(() => [...document.querySelectorAll("#v-films :is(li,article) h3")].map((h) => h.textContent.trim()));
      check(tt.length > 3 && tt.every((x) => [...names].some((n) => x.startsWith(n))), `Trending, TV Series: ${tt.length} followed series and nothing else`);
      await go("releases-tv", 1500);
      const rt = await p.evaluate(() => {
        const c0 = document.querySelector("#v-releases .hv-card");
        const torr = c0 ? c0.querySelectorAll('.hv-l a[href*="eztvx.to"], .hv-l a[href*="knaben"], .hv-l a[href*="1337x"], .hv-l a[href*="therarbg.com"], .hv-l a[href*="torrentgalaxy"]').length : 0;
        const subs = c0 ? c0.querySelectorAll('.hv-l a[href*="subdl"], .hv-l a[href*="opensubtitles"], .hv-l a[href*="addic7ed"], .hv-l a[href*="subsource"]').length : 0;
        const noNet = ![...document.querySelectorAll("#v-releases .fx em")].some((e) => /^Network$/i.test(e.textContent.trim()));
        const gateSel = document.getElementById("tvCat");
        const gateOpts = gateSel ? [...gateSel.options].map((o) => o.value) : [];
        const awBadges = document.querySelectorAll('#v-releases a.hv-b.aw[href^="#festival-"]').length;
        return { n: document.querySelectorAll("#v-releases .film h4").length, tabs: document.querySelectorAll("#v-releases .rl-tabs button").length, torr, subs, clean: !!document.getElementById("tvClean"), noNet, gateOpts: gateOpts.join("|"), awBadges };
      });
      check(rt.tabs === 3 && rt.n > 0 && rt.torr === 5 && rt.subs === 5 && rt.clean && rt.noNet && rt.gateOpts.startsWith("|") && !rt.gateOpts.includes("festivals") && rt.awBadges > 0, `Releases, TV Series: three lists, ${rt.n} series, 5 TV torrent + 5 TV sub links, dynamic non-empty gates, ${rt.awBadges} clickable award badges, Verified clean filter, Streaming only (${JSON.stringify(rt)})`);
      await go("home-tv", 1500);
      const ht = await p.evaluate(() => ({ on: (document.querySelector("#homePills .sw a[aria-current]") || {}).textContent, h: document.documentElement.scrollWidth <= innerWidth + 1, posters: document.querySelectorAll("#hStripList li").length }));
      check(ht.on === "Cinematography" && ht.h && ht.posters > 2, `Home, Cinematography, TV Series: its own front (${ht.posters} posters)`);
      for (const r of ["home", "home-tv", "home-news", "home-news-tv", "films", "films-tv", "techniques", "techniques-tv", "festivals", "festivals-tv", "releases", "releases-tv"]) {
        await go(r, 900);
        const sw = await p.evaluate(() => { const s = [...document.querySelectorAll("main section:not([hidden]) .sw")].filter((x) => /Feature Films/.test(x.textContent))[0]; return s ? [...s.querySelectorAll("a")].map((a) => a.textContent + (a.hasAttribute("aria-current") ? "*" : "")).join("|") : ""; });
        check(sw === (r.endsWith("-tv") ? "Feature Films|TV Series*" : "Feature Films*|TV Series"), `#${r}: the same films / series switch (${sw})`);
      }
      await go("festivals", 900); const fst = T.find((s) => s.dop && s.dop.length);
      const merged = await p.evaluate(() => [...document.querySelectorAll('a[href^="#dop-"]')].filter((a) => /,| and | & /.test(a.textContent)).map((a) => a.textContent));
      const tvEd = JSON.parse(fs.readFileSync(path.join(ROOT, "data/festivals.json"), "utf8")).festivals.filter((e) => (e.cine || []).some((c) => /,| and /.test(c.who || "") && c.film)).slice(0, 2);
      for (const e of tvEd) { await go("festival-" + e.id + "-" + e.year, 1500); merged.push(...await p.evaluate(() => [...document.querySelectorAll('a[href^="#dop-"]')].filter((a) => /,| and | & /.test(a.textContent)).map((a) => a.textContent))); }
      check(fst && !merged.length, `Every cinematographer has a link of their own (${merged.slice(0, 3).join(" | ") || "none joined"})`);
      // What the TV desks of the major film press report goes to the television side, whatever the headline says (27 Dec 2026)
      {
        const fl = JSON.parse(fs.readFileSync(path.join(ROOT, "data/film/latest.json"), "utf8")), nowT = new Date(Date.now() - 6e4).toISOString(), st = (id, t, x) => ({ id, t, u: "https://variety.com/2026/tv/news/" + id + "-1/", s: "Variety", d: "variety.com", p: nowT, at: nowT, k: "News", m: "t", l: "en", v: "rss", sc: 3, lane: "film_press", ...x });
        overrides.set("/data/film/latest.json", JSON.stringify([st("f0000000a1", "‘Smoke Harbor’ Sets Its Return Date and a New Lead", { f: "variety-tv", sec: "tv" }), st("f0000000a2", "‘Smoke Valley’ Books a Second Helping With Its Whole Cast", { f: "deadline-film", sec: "tv", ai: { k: 1, p: "production", tv: 1 } }), st("f0000000a3", "Cinematographer Ava Test on Lighting ‘Smoke Island’ by Candlelight", { f: "indiewire-tv", sec: "tv" }), st("f0000000a5", "How ‘Smoke Harbor’ Got Its Winter Look", { f: "variety-tv", sec: "tv", ai: { k: 1, p: "production", tv: 1, c: 1 } }), st("f0000000a4", "‘Smoke Feature’ Begins Production in Prague", { f: "variety-film", sec: 1, ai: { k: 1, p: "production", tv: 0 } }), ...fl]));
        const vp0 = p.viewportSize();
        const listed = () => p.evaluate(() => [...document.querySelectorAll("#v-home a[href*='read-f0000000a']")].map((a) => a.getAttribute("href").slice(-2)).filter((v, i, a) => a.indexOf(v) === i).sort().join());
        await go("home-news-tv", 300); await p.reload(); await p.waitForTimeout(1500);
        const tvNews = await listed(); await go("home-tv", 900); const tvCine = await listed(); await go("home-news", 900); const films = await listed();
        check(/a1/.test(tvNews) && /a2/.test(tvNews) && !/a4/.test(tvNews), `TV news of the major film press is on the TV Series side of News (${tvNews})`);
        check(/a3/.test(tvCine), `a TV desk's piece on lighting is under Cinematography, TV Series (${tvCine})`);
        check(/a4/.test(films) && !/a1|a2|a3/.test(films), `Feature Films keep the film story only (${films})`);
        for (const [w, h] of [[1440, 900], [375, 812]]) { // both sides of the television part, on a desk screen and a phone
          await p.setViewportSize({ width: w, height: h });
          for (const [r, want] of [["home-news-tv", /a1.*a2/], ["home-tv", /a3.*a5/]]) {
            await go(r, 900); const got = await listed(), m = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, rows: document.querySelectorAll("#v-home a[href*='#read-']").length }));
            check(want.test(got) && m.over <= 1 && m.rows > 2, `#${r} at ${w}x${h}: its stories, no sideways scroll (${got}; ${m.rows} links, ${m.over}px)`);
          }
        }
        if (vp0) await p.setViewportSize(vp0);
        overrides.delete("/data/film/latest.json"); await p.reload(); await p.waitForTimeout(600);
      }
      await go("films-tv", 1200);
      check(await p.evaluate(() => !document.querySelector("#tvGreatH") && !document.getElementById("tvTrendCat") && [...document.querySelectorAll(".tfilms > li")].slice(0, 5).every((l) => ["Director", "Cinematographer", "Budget", "Aspect ratio", "Camera", "Lenses"].every((w) => l.textContent.includes(w)) && /(?:Total Plays|Anticipated)/.test(l.textContent) && !/Created by/.test(l.textContent))), "Trending, TV Series: no category filter bar (matching Feature Films), Total Plays/Anticipated metric, and film-card rows");
      overrides.set("/data/tv.json", "{broken");
      await p.goto(base + "#films-tv"); await p.reload(); await p.waitForTimeout(3500);
      check(await p.evaluate(() => !!document.querySelector('#v-films [data-retry="tv"]')), "TV data that cannot be read says so and offers Retry");
      overrides.delete("/data/tv.json");
      await p.click('#v-films [data-retry="tv"]').catch(() => {}); await p.waitForTimeout(1800);
      check(await p.evaluate(() => document.querySelectorAll("#v-films :is(li,article) h3").length > 3), "Retry brings the series back");
      await p.goto(base + "#home"); await p.reload(); await p.waitForTimeout(1500);
    }
    await go("home-cinematography");
    check(await p.evaluate(() => !document.querySelector("#listBody .fzp") && document.querySelectorAll("#listBody .it").length > 0), "Cinematography has no film-press stories");
    for (const [from, to] of [["log", "#sources-health"], ["gather-log", "#sources-health"], ["latest-industry", "#home"], ["film", "#home"], ["home-news", "#home-news"], ["tech", "#home-gear-optics"], ["home-reviews", "#home-reviews"], ["home-criticism", "#home-reviews"], ["home-boxoffice", "#home-box-office"], ["home-industry-news", "#home-production"], ["latest-bts", "#home-case-studies"], ["reels", "#videos"], ["latest", "#home"]]) {
      await go(from, 500);
      check((await p.evaluate(() => location.hash)).replace(/^#videos-.+/, "#videos") === to, `#${from} leads to ${to}`);
    }
    await go("festivals", 1200);
    const fo = await p.evaluate(() => { const up = document.getElementById("festUp"), lu = document.getElementById("festGrid"); return { first: !!up && !!lu && (up.compareDocumentPosition(lu) & Node.DOCUMENT_POSITION_FOLLOWING) > 0, prizes: document.getElementById("prizeAll").textContent }; });
    check(fo.first, "Upcoming is above the line-ups");
    { // One view at a time (the owner, 25 December 2026): nothing has to be scrolled past to reach the results
      const seen = [];
      for (const v of ["res", "pz", "news", "up"]) { await p.click(`#festViews [data-fv="${v}"]`); seen.push(await p.evaluate(() => [...document.querySelectorAll("#v-festivals .fv")].filter((e) => !e.hidden).map((e) => e.id).join() + ":" + document.querySelector('#festViews [aria-pressed="true"]').dataset.fv)); }
      check(seen.join(" ") === "fvRes:res fvPz:pz fvNews:news fvUp:up", `Festivals: Upcoming, Results, Prizes and News are views of one page (${seen.join(" ")})`);
      await go("awards-festivals", 800); check(await p.evaluate(() => !document.getElementById("v-festivals").hidden && document.querySelector("#v-festivals h1")?.textContent.trim() === "Awards & Festivals"), "#awards-festivals opens Awards & Festivals");
      await go("awards", 1200); check(await p.evaluate(() => !document.getElementById("fvNews").hidden), "#awards opens the news of Awards & Festivals");
      await p.click('#festViews [data-fv="up"]'); await go("festivals", 900);
      const two = await p.evaluate(() => { const c = (q) => { const e = document.querySelector(q); return e && getComputedStyle(e).color; }; return [c(".bz-pic .bz-l"), c(".bz-dp .bz-l"), document.querySelectorAll(".bz .bz-i").length]; });
      check(two[0] && two[1] && two[0] !== two[1] && two[2] > 0, `Best Picture and Best Cinematography are told apart by sign and color (${two.join(" · ")})`);
    }
    { // A prize not yet given says how many films are up for it, never which (the owner, 25 December 2026)
      const pz = await p.evaluate(() => [...document.querySelectorAll("#v-festivals .bz")].map((e) => ({ t: e.innerText.replace(/\s+/g, " "), li: !!e.querySelector(".pst, img"), won: !!e.querySelector(".top, .win, .w") || !/\d+ (nominations?|shortlisted|longlisted)/i.test(e.innerText) })));
      const named = pz.filter((x) => /\d+ (nominations?|shortlisted|longlisted)/i.test(x.t) && !/^.{0,90}\d+ (nominations?|shortlisted|longlisted)$/i.test(x.t.trim()));
      const ord = await p.evaluate(() => [...document.querySelectorAll("#v-festivals .bzs")].map((b) => [...b.children].map((c) => c.classList.contains("bz-dp") ? "c" : "p").join("")));
      check(ord.includes("pc") && !ord.some((o) => /^c./.test(o)), `Festivals: Best Picture stands before Best Cinematography (${[...new Set(ord)].join(" ")})`);
      check(pz.length > 0 && !named.length, `Festivals: nominees are counted, not listed (${pz.length} prizes; ${named.map((x) => x.t).slice(0, 2).join(" | ") || "none listed"})`);
    }
    check(!/artistic contribution|cam[eé]ra d.or/i.test(fo.prizes), "camera prizes hold no artistic-contribution or Caméra d'Or prize");
    {
      const fj = JSON.parse(fs.readFileSync(path.join(ROOT, "data/festivals.json"), "utf8"));
      const st = (e) => { const t = Date.now(), s = Date.parse(e.start), en = Date.parse(e.end || e.start) + 864e5; return s && t < s ? 1 : s && t <= en ? 0 : 2; };
      const cards = await p.evaluate(() => [...document.querySelectorAll("#festGrid .fcard h3 a")].map((a) => a.getAttribute("href").slice(10)));
      const ed = cards.map((slug) => fj.festivals.find((e) => slug === e.id + "-" + e.year || slug === e.id)).filter(Boolean);
      let ordered = true;
      for (let i = 1; i < ed.length; i++) { const a = ed[i - 1], b = ed[i], sa = st(a), sb = st(b); if (sa > sb || (sa === sb && (sa < 2 ? Date.parse(a.start) > Date.parse(b.start) : Date.parse(a.end || a.start) < Date.parse(b.end || b.start)))) { ordered = false; break; } }
      check(ordered && ed.length > 0 && ed.every((e) => st(e) === 2), `line-ups: only editions that have taken place, most recent first (${ed.length}; not ended: ${ed.filter((e) => st(e) !== 2).map((e) => e.id).join(", ") || "none"})`);
      const festAll = (fj.festivals || []).concat(fj.announced || []);
      const upcoming = (fj.upcoming || []).filter((e) => e.media !== "TV");
      const dated = upcoming.filter((e) => e.dates !== "postponed" && /^\d{4}-\d{2}-\d{2}/.test(e.start || "")).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
      const undated = upcoming.filter((e) => dated.indexOf(e) < 0);
      const allUpcoming = dated.concat(undated);
      const nowOn = (e) => festAll.some((x) => x.id === e.id && String(x.year) === String(e.year) && st(x) === 0);
      const coming = allUpcoming.filter((e) => !nowOn(e)), expected = Math.min(12, coming.length);
      const up = await p.evaluate(() => ({ count: document.querySelectorAll("#festUp .uplist li.up").length, more: !!document.querySelector("#festUpMore"), split: !!document.querySelector("#festOpen"), heads: [...document.querySelectorAll("#festUp h2")].map((h) => h.textContent), dated: [...document.querySelectorAll("#festUp li.up")].every((li) => li.querySelector(".ewhen .ed").textContent.trim()), big: parseFloat(getComputedStyle(document.querySelector("#festUp li.up h3")).fontSize) > parseFloat(getComputedStyle(document.querySelector("#festUp .ed")).fontSize), pics: document.querySelectorAll("#festUp img, #festGrid img").length }));
      check(up.count === expected && up.more === (coming.length > expected) && !up.split && up.heads.join() === "Upcoming", `Festivals: one Upcoming list, nearest dates first (${up.count}/${expected}; Show all: ${up.more}; ${up.heads.join(", ")})`);
      check(up.dated && up.big && !up.pics, `Festivals: the name is the headline, the date beside it is smaller; no pictures (${JSON.stringify(up)})`);
      {
        const fixture = { updatedAt: new Date().toISOString(), festivals: [], announced: [{ id: "smoke-award", name: "Smoke Awards", short: "Smoke", country: "Test", year: 2099, edition: "Smoke Awards 2099", start: "2099-03-01", end: "2099-03-01", status: "upcoming", dates: "confirmed", announcementOnly: true, nominationStage: "shortlist", nominationCount: 2, cameraNominationCount: 1, cats: [{ a: "Best Cinematography", cine: true, stage: "shortlist", n: [{ t: "Smoke Poster Film", who: "A. Camera", img: "https://image.tmdb.org/t/p/w342/smoke.jpg" }] }, { a: "Best Editing", stage: "shortlist", n: [{ t: "Smoke Edit Film", img: "https://image.tmdb.org/t/p/w342/edit.jpg" }] }] }], upcoming: [] };
        overrides.set("/data/festivals.json", JSON.stringify(fixture));
        // Festivals data is loaded once and cached in the app state. Reload after installing the fixture;
        // changing only the hash would keep the already-loaded production payload and make this test meaningless.
        await p.goto(base + "#festival-smoke-award-2099"); await p.reload(); await p.waitForTimeout(1200);
        const sf = await p.evaluate(() => ({ title: document.querySelector("#festBox h1")?.textContent || "", cats: [...document.querySelectorAll("#festBox h2.fsec")].map(x => x.textContent), posters: [...document.querySelectorAll("#festBox img.pst")].map(x => x.getAttribute("src")), camera: document.querySelectorAll("#festBox h2.fsec.cine").length }));
        check(/Smoke Awards 2099/.test(sf.title) && sf.cats.length === 2 && sf.camera === 1 && sf.cats.some(x => /Best Editing/.test(x)), "Festival detail: all announced categories render; only cinematography is a Camera Prize category");
        check(sf.posters.length === 2 && sf.posters.every(x => /image.tmdb.org/.test(x)), "Festival detail: TMDB posters render for announced nominees");

        const scopeFixture = { updatedAt: new Date().toISOString(), upcoming: [], announced: [], pressFilms: [], filmInfo: {}, festivals: [{
          id: "smoke-cannes", name: "Smoke Cannes", short: "Smoke Cannes", country: "France", tier: "A", year: 2099,
          edition: "Smoke Cannes 2099", start: "2099-05-01", end: "2099-05-10", status: "upcoming",
          sections: ["In Competition"], prize: "Palme d'Or",
          films: ["Competition Film Alpha", "Competition Film Beta", "Competition Film Gamma"].map(t => ({ t, dir: [], dop: [], g: [], won: [], nom: [] })),
          cats: [{ a: "Best Director", stage: "winner-only", scope: "competition", n: [{ t: "Competition Film Alpha", who: "Director Alpha", w: 1 }] }]
        }] };
        overrides.set("/data/festivals.json", JSON.stringify(scopeFixture));
        await p.goto(base + "#festival-smoke-cannes-2099"); await p.reload(); await p.waitForTimeout(900);
        const scope = await p.evaluate(() => ({
          heading: [...document.querySelectorAll("#festBox h2.fsec")].find(x => /Best Director/.test(x.textContent))?.textContent || "",
          note: [...document.querySelectorAll("#festBox .pend")].map(x => x.textContent).join(" ")
        }));
        check(/Best Director/.test(scope.heading) && /Winner/.test(scope.heading) && !/1 nominee/.test(scope.heading), "Cannes-style winner-only award is not mislabeled as one nominee");
        check(/does not publish individual nominees/.test(scope.note) && /Competition section above/.test(scope.note), "Cannes detail explains the Competition pool without inventing category nominees");
        overrides.delete("/data/festivals.json"); await p.goto(base + "#festivals"); await p.reload(); await p.waitForTimeout(900);
      }
    }
    await go("archive", 1200);
    check(await p.evaluate(() => /since/.test(document.getElementById("archiveInfo").textContent) && document.querySelectorAll("#archiveList details").length > 0), "archive lists days with counts");
    const word = await p.evaluate(() => { const t = (document.querySelector("#archiveList .it h3 a, #v-home .it h3 a") || {}).textContent || ""; return (t.match(/[A-Za-z]{6,}/) || [""])[0]; }) || (() => { const idx = JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/search/index.json"), "utf8")); for (const [mo] of idx.months) { const rows = JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/search", mo + ".json"), "utf8")); const hit = rows.find((x) => /[A-Za-z]{6,}/.test(x.t)); if (hit) return (hit.t.match(/[A-Za-z]{6,}/) || [""])[0]; } return "cinematography"; })();
    await go("search", 1500); await p.fill("#sq", word); await p.waitForTimeout(1500);
    check(await p.evaluate(() => document.querySelectorAll("#searchBody .it").length > 0), `search finds “${word}”`);
    check(await p.evaluate(() => /Searched (all \d+ months?|\d+\/\d+ months)/.test(document.getElementById("searchNote").textContent)), "search shows its coverage");
    {
      const latestIds = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/latest.json"), "utf8")).map((x) => x.id));
      const ms = JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/search/index.json"), "utf8")).months.map((m) => m[0]).sort();
      let old = null;
      for (const mo of ms) { old = JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/search", mo + ".json"), "utf8")).find((e) => !latestIds.has(e.id) && !e.off && /[A-Za-z]{4,}.*[A-Za-z]{4,}/.test(e.t)); if (old) break; }
      if (!old) check(false, "no story outside the newest 400 to search for", "warning");
      else {
        const q = old.t.replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter((w) => w.length > 3).slice(0, 5).join(" ");
        const setF = async (sel, v) => { await p.evaluate(([s, v]) => { const e = document.getElementById(s); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); }, [sel, v]); await p.waitForTimeout(500); return p.evaluate(([s, v]) => document.getElementById(s).value === v, [sel, v]); };
        const found = () => p.evaluate((id) => !!document.querySelector('#searchBody a[href="#read-' + id + '"]'), old.id);
        await go("search", 1200); await p.fill("#sq", q); await p.waitForTimeout(3500);
        const res = [];
        for (const [sel, v] of [["sfK", old.k], ["sfL", old.l || "en"], ["sfSrc", old.s], ["sfWhen", "365"]]) {
          const set = await setF(sel, v); res.push(sel + (set && (await found()) ? " ok" : set ? " MISS" : " no-option")); await setF(sel, "");
        }
        for (const v of ["rel", "p", "d"]) { await setF("sfSort", v); res.push("sort " + v + ((await found()) ? " ok" : " MISS")); }
        await setF("sfSort", "rel");
        check(!res.some((r) => / MISS| no-option/.test(r)), `old story ${old.id} (${old.d}) found with each filter and sort: ${res.join(", ")}`);
      }
    }
    const id = await p.evaluate(() => { const a = document.querySelector('#searchBody a[href^="#read-"]'); return a ? a.getAttribute("href").slice(6) : ""; });
    await go("read-" + id, 1500);
    check(await p.evaluate(() => !!document.querySelector("#readBox h1") && !/not found/i.test(document.querySelector("#readBox h1").textContent)), "a story opens by id");
    const RD = "#rdBody .rd-text, #rdBody .rd-card, #readBox .embed iframe, #readBox .pod, #readBox audio";
    await p.waitForSelector(RD, { timeout: 20000 }).catch(() => {});
    check(await p.evaluate((sel) => !!document.querySelector(sel), RD), "the reader shows the text, a fallback card or the media player");
    const offF = (() => { try { const o = JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/offfront.json"), "utf8")); return new Set([...(Array.isArray(o.ids) ? o.ids : Object.keys(o.ids || {})), ...Object.keys(o.duplicates || {})]); } catch { return new Set(); } })();
    const tidAll = JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/latest.json"), "utf8")).filter((x) => (!x.m || x.m === "t") && !/youtube|youtu\.be|vimeo/.test(x.u));
    const tid = (tidAll.find((x) => !offF.has(x.id)) || tidAll[0])?.id;
    if (tid) {
      const reader = await ctx.newPage(); watch(reader);
      const story = tidAll.find(x => x.id === tid);
      const prose = "The crew used reflected light to soften the shadows. <b>Natural light</b> shaped the scene.";
      await reader.route(/\/data\/article-summaries\.json/, route => route.fulfill({json: {items: { [tid]: {u: story.u, summary: prose} }}}));
      await reader.goto(base + "#read-" + tid, {waitUntil:"domcontentloaded"});
      const panel = reader.locator("#readBox .rd > details.article-summary");
      await panel.locator(".msum-btn").click();
      check(await panel.locator(".msum-src").textContent() === "Caption" &&
        await panel.locator(".msum-tldr").isVisible() && await panel.locator(".msum-tldr").textContent() === prose &&
        await panel.locator("b").count() === 0, "Summaries: expand Gemini prose as plain text independently of full-text access");
      const caption = String(story.x || story.xe || "").trim();
      if (caption) {
        await panel.locator(".mtrans-btn").click();
        check(await panel.locator(".mtrans-body").isVisible() && await panel.locator(".mtrans-body").textContent() === caption, "Summaries: expand original caption");
      }
      await reader.close();
      await go("read-" + tid, 1000);
      await p.waitForSelector("#rdBody .rd-text, #rdBody .rd-card", { timeout: 20000 }).catch(() => {});
      check(await p.evaluate(() => !!document.querySelector("#rdBody .rd-text, #rdBody .rd-card a[href^='http']")), "a text story shows its text or the fallback card with the original link");
      {
        const filmIds = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, "data/film/latest.json"), "utf8")).map((x) => x.id));
        const side = await p.evaluate(() => [...document.querySelectorAll("#readSide a[href^='#read-']")].map((a) => a.getAttribute("href").slice(6)));
        check(side.length > 0 && !side.some((id) => filmIds.has(id)), `"Just in" beside a cinematography story lists the cinematography stream only (${side.length} stories)`);
      }
      if (await p.evaluate(() => !!document.querySelector("#rdBody .rd-card"))) check(await p.evaluate(() => /Editorial brief/.test((document.querySelector("#rdBody .rd-brief") || {}).textContent || "")), "the fallback card carries an editorial brief");
      await p.click('#readBox [data-rfs="1"]'); await p.click('#readBox [data-rth="sepia"]'); await p.waitForTimeout(100);
      const rt = await p.evaluate(() => ({ sc: getComputedStyle(document.getElementById("v-read")).getPropertyValue("--rd-scale").trim(), sep: document.getElementById("v-read").classList.contains("rd-th-sepia"), prog: !document.getElementById("rdProg").hidden }));
      check(rt.sc === "1.1" && rt.sep && rt.prog, `reader tools: larger text (${rt.sc}), sepia, progress bar`);
      await p.click('#readBox [data-rfs="-1"]'); await p.click('#readBox [data-rth="dark"]'); await p.waitForTimeout(100);
      check(await p.evaluate(() => { const v = document.getElementById("v-read"); return !v.className.includes("rd-th-") && document.querySelector('#readBox [data-rth="dark"]').getAttribute("aria-pressed") === "true" && !(localStorage.getItem("dopGazette.reader.v1") || "").includes('"th":"dark"'); }), "reader: choosing the site's own colour (Dark) goes back to following the site");
      await p.keyboard.press("j"); await p.waitForTimeout(600);
      const nx = await p.evaluate(() => location.hash);
      check(/^#read-/.test(nx) && nx !== "#read-" + tid, "J opens the next story");
      await p.keyboard.press("Escape"); await p.waitForTimeout(600);
      check(await p.evaluate((t) => location.hash === "#read-" + t, tid), "Esc goes back");
    }
    check(await p.evaluate(() => !!document.querySelector("#readBox .rd-badge")) || await p.evaluate(() => !document.querySelector("#rdBody .rd-card")), "the reader labels full text vs summary");
    await go("read-fffffffffff", 1500);
    check(await p.evaluate(() => /not found/i.test((document.querySelector("#readBox h1") || {}).textContent || "")), "unknown story id shows Story not found");
    await go("festivals", 1200);
    check(await p.evaluate(() => document.querySelectorAll("#festGrid .fcard").length > 0), "festivals list line-ups");
    check(await p.evaluate(() => document.querySelectorAll("#festUp li.up").length > 0), "festivals list upcoming dates", "warning");
    await go("watchlist", 1500);
    check(await p.evaluate(() => document.getElementById("wlScope").getAttribute("data-scope") === "archive"), "watchlist uses archive-wide DoP stats");
    {
      const lp = await ctx.newPage(); watch(lp);
      await lp.goto(base + "#festivals"); await lp.waitForTimeout(1500);
      const r = await lp.evaluate(() => { const C = [...document.querySelectorAll("#festGrid .fcard")].map((c) => ({ n: c.querySelector("h3").textContent, d: c.querySelector(".ed").textContent.replace(/^(?:≈ )?(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat) /, "").trim(), ended: c.dataset.st === "past" })); return C; });
      const und = r.filter((c) => !c.d).map((c) => c.n);
      const endT = r.filter((c) => c.ended).map((c) => Date.parse(c.d.replace(/^\d+[–-]/, "").replace(/^.* – /, "").replace("Sept", "Sep")));
      const bad = endT.findIndex((t, i) => i && t > endT[i - 1] + 864e5);
      check(r.length > 5 && !und.length && bad < 0, `line-ups: every card dated, ended ones newest first (${r.length} cards${und.length ? "; undated: " + und.join(", ") : ""}${bad >= 0 ? "; out of order at " + r.filter((c) => c.ended)[bad].n : ""})`);
      await lp.close();
    }
    {
      const F = JSON.parse(fs.readFileSync(path.join(ROOT, "data/festivals.json"), "utf8"));
      const side = (x, c) => c.a !== x.prize && c.a !== (x.sections || [])[0] && (c.n || []).filter((n) => !n.w && n.t).length && c.n.length > 2;
      const e = F.festivals.find((x) => (x.cats || []).some((c) => side(x, c)));
      const c = e.cats.find((c) => side(e, c));
      const nom = c.n.find((n) => !n.w && n.t);
      overrides.set("/data/live.json", JSON.stringify({ v: 1, updatedAt: new Date().toISOString(), live: true, events: [{ id: e.id, name: e.name, year: e.year, start: "2026-01-01", end: "2026-01-01", official: "https://example.org/", state: "live", winners: { [c.a]: { t: nom.t, by: "official", src: "example.org", at: new Date().toISOString() } } }] }));
      const lp = await ctx.newPage(); watch(lp);
      await lp.goto(base + "#festivals"); await lp.waitForTimeout(1500);
      check(await lp.evaluate(() => /LIVE/.test((document.querySelector("#festLive .livebar.on") || {}).textContent || "")), "live event: LIVE banner on Festivals & Awards");
      const ln = await lp.evaluate((nm) => { const box = document.getElementById("festNowBox"); const now = [...document.querySelectorAll("#festNow .fcard h3")].map((h) => h.textContent); const grid = [...document.querySelectorAll("#festGrid .fcard h3")].map((h) => h.textContent); return { shown: box && !box.hidden, inNow: now.some((h) => h.startsWith(nm)), inGrid: grid.some((h) => h.startsWith(nm)) }; }, e.name);
      if (e.media !== "TV") check(ln.shown && ln.inNow && !ln.inGrid, `live event: ${e.name} in the Live now row only (${JSON.stringify(ln)})`);
      await lp.goto(base + "#festival-" + e.id); await lp.waitForTimeout(1500);
      const tags = await lp.evaluate(() => [...document.querySelectorAll("#festBox .wtag")].filter((t) => /live/.test(t.textContent)).map((t) => t.closest("li").querySelector("h3").textContent));
      check(tags.length === 1 && tags[0].includes(nom.t), `live event: "${nom.t}" marked Winner · live in ${c.a} (${tags.join(" | ") || "none"})`);
      const tb = await lp.evaluate(() => { const C = [...document.querySelectorAll("#festBox li.film .fb")].filter((f) => f.querySelector(".fx")); const has = (f, re) => [...f.querySelectorAll(".fx-r, .fx.kit")].some((r) => re.test(r.textContent)); return { n: C.length, all: C.every((f) => has(f, /^IMDb/) && has(f, /^RT/) && has(f, /^(Camera|Camera & lenses)\b/) && has(f, /^(Lenses|Camera & lenses)\b/)), tba: document.querySelectorAll("#festBox .tba").length, srcOnTba: [...document.querySelectorAll("#festBox .fx.kit")].filter((r) => r.querySelector(".tba") && r.querySelector(".fx-src")).length }; });
      check(tb.n > 0 && tb.all && tb.srcOnTba === 0, `festival film cards keep IMDb, RT, Camera and Lenses rows (${tb.n} cards, ${tb.tba} TBA, ${tb.srcOnTba} source on TBA)`);
      overrides.delete("/data/live.json"); await lp.close();
    }
    if (!QUICK) {
    const months = JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/search/index.json"), "utf8")).months.map((m) => m[0]);
    const bad = "/data/feed/search/" + months[0] + ".json";
    failing.add(bad); failingNow = true;
    const s5 = await ctx.newPage(); watch(s5);
    await s5.goto(base + "#search"); await s5.waitForTimeout(2000);
    const note = await s5.evaluate(() => document.getElementById("searchNote").textContent);
    check(/failed to load/.test(note) && /incomplete/.test(note) && !/Searched all/.test(note) && !!(await s5.$("#sxRetry")), "search reports a failed month index (" + note.slice(0, 80) + ")");
    failing.delete(bad);
    await s5.click("#sxRetry"); await s5.waitForTimeout(1500);
    const note2 = await s5.evaluate(() => document.getElementById("searchNote").textContent);
    check(/Searched all/.test(note2) && !/failed/.test(note2), "Retry failed months loads it (" + note2.slice(0, 60) + ")");
    failingNow = false; await s5.close();
    for (const [file, route, okSel] of [["/data/watchlist.json", "watchlist", "#watchBody tr td a"], ["/data/feed/latest.json", "home-cinematography", "#listBody .it"], ["/data/festivals.json", "festivals", "#festGrid .fcard"], ["/data/feed/state.json", "sources", "#gsBody tr td a"]]) {
      failing.add(file); failingNow = true;
      const fp = await ctx.newPage(); watch(fp);
      const vis = () => [...document.querySelectorAll(".lerr [data-retry], #errRetry")].filter((b) => b.getClientRects().length && !b.closest("[hidden]"));
      // The page tries the file again before it reports it: 1.7 s on a fast machine, 3.3 s on a slow one (24 Dec 2026, a
      // fixed 1.8 s wait stopped a deploy). Waited for, then judged as before.
      await fp.goto(base + "#" + route); await fp.waitForFunction("(" + vis.toString() + ")().length > 0", null, { timeout: 10000 }).catch(() => {}); await fp.waitForTimeout(300);
      const shown = await fp.evaluate((vs) => { const b = eval(vs)()[0]; return b ? b.closest(".lerr, .errbar").textContent.replace(/\s+/g, " ").trim() : ""; }, "(" + vis.toString() + ")");
      check(/could not be loaded/i.test(shown), `${file} failing: #${route} says so with Retry (${shown.slice(0, 60) || "nothing"})`);
      failing.delete(file);
      await fp.evaluate((vs) => { const b = eval(vs)()[0]; if (b) b.click(); }, "(" + vis.toString() + ")"); await fp.waitForTimeout(1500);
      const back = await fp.evaluate((sel) => document.querySelectorAll(sel).length, okSel);
      check(back > 0 && !(await fp.evaluate(() => [...document.querySelectorAll(".lerr")].some((e) => e.getClientRects().length))), `${file}: Retry loads it (${back})`);
      failingNow = false; await fp.close();
    }
    const sc = await b.newContext({ viewport: { width: 1280, height: 900 } });
    await sc.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
    const sp = await sc.newPage(); watch(sp);
    const swBase = base + "?sw=1";
    await sp.goto(swBase + "#home-cinematography"); await sp.waitForTimeout(1500);
    await sp.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready);
    await sp.reload(); await sp.waitForTimeout(1800);
    const live = await sp.evaluate(() => document.getElementById("uState").textContent);
    failingNow = true; allDataDown = true;
    await sp.reload(); await sp.waitForTimeout(1800);
    const off = await sp.evaluate(() => ({ st: document.getElementById("uState").textContent, n: document.querySelectorAll("#listBody .it").length }));
    check(off.n > 10 && /Offline copy/.test(off.st), `data down: the worker serves the saved copy, marked (${off.st}, ${off.n} stories; was ${live})`);
    allDataDown = false; damaged.add("/data/feed/latest.json");
    await sp.reload(); await sp.waitForTimeout(1800);
    const cut = await sp.evaluate(() => ({ st: document.getElementById("uState").textContent, n: document.querySelectorAll("#listBody .it").length }));
    check(cut.n > 10, `damaged latest.json is not cached: the good copy is used (${cut.n} stories, ${cut.st})`);
    damaged.clear(); failingNow = false;
    await sp.reload(); await sp.waitForTimeout(1800);
    const back2 = await sp.evaluate(() => document.getElementById("uState").textContent);
    check(!/Offline copy/.test(back2), `server back: live data again (${back2})`);
    failing.add("/data/feed/index.json"); failingNow = true;
    await sp.reload(); await sp.waitForTimeout(2500);
    const idx = await sp.evaluate(() => ({ st: document.getElementById("uState").textContent, n: document.querySelectorAll("#listBody .it").length, banner: !document.getElementById("errWrap").hidden }));
    check(idx.n > 10 && !idx.banner, `index.json failing: stories still listed, no error banner (${idx.st}, ${idx.n} stories)`);
    failing.delete("/data/feed/index.json"); failingNow = false;
    const before = await sp.evaluate(() => document.querySelector('script[type="module"]').getAttribute("src"));
    newVersion = "deploy2";
    const jsErr = [], js404 = [];
    sp.on("pageerror", (e) => jsErr.push(e.message));
    sp.on("response", (r) => { if (/\/js\//.test(r.url()) && r.status() >= 400) js404.push(r.status() + " " + r.url()); });
    await sp.reload(); await sp.waitForTimeout(2500);
    const after = await sp.evaluate(() => ({ src: document.querySelector('script[type="module"]').getAttribute("src"), st: document.getElementById("uState").textContent, n: document.querySelectorAll("#listBody .it").length, banner: !document.getElementById("errWrap").hidden }));
    check(/v=deploy2/.test(after.src) && !jsErr.length && !js404.length && after.n > 10 && !after.banner && !/Offline/.test(after.st), `new deploy under an old worker: ${before} → ${after.src}, ${after.n} stories, "${after.st}"${jsErr.length ? ", JS: " + jsErr[0] : ""}${js404.length ? ", " + js404[0] : ""}`);
    allDataDown = true; failingNow = true;
    await sc.setOffline(true); await sp.reload().catch(() => {}); await sp.waitForTimeout(2500);
    const off2 = await sp.evaluate(() => ({ src: (document.querySelector('script[type="module"]') || {}).getAttribute?.("src"), n: document.querySelectorAll("#listBody .it").length }));
    check(/v=deploy2/.test(off2.src || "") && off2.n > 10 && !jsErr.length, `offline after the deploy: same-version modules from cache (${off2.src}, ${off2.n} stories)`);
    await sc.setOffline(false); allDataDown = false; failingNow = false; newVersion = "";
    await sc.close();
    { // The previous page with the code of a new deploy (a cache, minutes after a deploy): loaded once more, not left empty
      const oc = await b.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } }); let n = 0;
      await oc.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
      await oc.route(/\/index\.html$/, async (r) => { n++; if (n > 1) return r.continue(); const h = fs.readFileSync(path.join(ROOT, "index.html"), "utf8").replace(/\?v=[\w-]+/g, "?v=olddeploy").replace(/id="podViews"/, 'id="oldViews"'); return r.fulfill({ status: 200, contentType: "text/html", body: h }); });
      const op = await oc.newPage(); await op.goto(base + "#podcasts"); await op.waitForTimeout(4000);
      const ov = await op.evaluate(() => ({ eps: document.querySelectorAll("#podList .ep").length, src: document.querySelector('script[type="module"]').getAttribute("src") })).catch(() => ({}));
      check(n === 2 && ov.eps > 0 && !/olddeploy/.test(ov.src), `a cached old page with new code loads once more (${n} loads, ${ov.eps} episodes)`);
      await oc.close(); }
    {
      const xmlTxt = fs.existsSync(path.join(ROOT, "feed.xml")) ? fs.readFileSync(path.join(ROOT, "feed.xml"), "utf8") : "";
      const rx = await p.evaluate((t) => { const d = new DOMParser().parseFromString(t, "application/xml"); return { err: !!d.querySelector("parsererror") || !t, rss: d.documentElement.nodeName === "rss" && d.documentElement.getAttribute("version") === "2.0", n: d.querySelectorAll("channel > item").length, ok: [...d.querySelectorAll("item")].every((i) => i.querySelector("title")?.textContent && /^https?:/.test(i.querySelector("link")?.textContent || "") && i.querySelector("guid")) }; }, xmlTxt);
      check(!rx.err && rx.rss && rx.n >= Math.min(50, JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/latest.json"), "utf8")).length) && rx.n <= 100 && rx.ok, `feed.xml is valid RSS 2.0 (${rx.n} items)`);
      await go("home", 600);
      check(await p.evaluate(() => !!document.querySelector('head link[rel="alternate"][type="application/rss+xml"][href="feed.xml"]') && !document.querySelector("footer, .tagl")), "RSS linked in the head; header tagline and footer are removed");
    }
    {
      const fc = await b.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 }, acceptDownloads: true });
      await fc.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
      const f = await fc.newPage(); watch(f);
      const fid = "roger-deakins";
      await f.goto(base + "#home"); await f.evaluate((id) => localStorage.setItem("dopGazette.follow.v1", JSON.stringify([{ id, name: "Roger Deakins", at: "2026-12-01T00:00:00Z" }])), fid);
      await f.goto(base + "#watchlist"); await f.reload(); await f.waitForTimeout(1500);
      check(await f.evaluate(() => document.querySelectorAll("#watchBody tr").length > 0 && !document.querySelector("button.follow") && !document.getElementById("wFol")), "Watchlist: no Follow button and no followed-DoPs filter");
      const did = await f.evaluate(() => { const a = document.querySelector('#watchBody a[href^="#dop-"]'); return a.getAttribute("href").slice(5); });
      await f.goto(base + "#dop-" + did); await f.waitForTimeout(1000);
      const arch = await f.evaluate(() => (document.getElementById("listInfo").textContent.match(/in the archive/g) || []).length);
      check(arch <= 1, `a cinematographer's page states the archive count once (${arch})`);
      check(await f.evaluate(() => !document.querySelector("button.follow")), "a cinematographer's page has no Follow button");
      await f.goto(base + "#home"); await f.waitForTimeout(1200);
      check(await f.evaluate(() => !document.querySelector("button.follow")), "Home (DoP spotlight) has no Follow button");
      await fc.close();
    }
    const nj = await b.newContext({ javaScriptEnabled: false });
    const np = await nj.newPage(); await np.goto(base); await np.waitForTimeout(300);
    const st = await np.evaluate(() => { const txt = document.body.textContent || ""; return { adminText: /Admin mode|Add a cinematographer|Issues from other GitHub|Gather Log|New domains spotted/.test(txt) || !!document.querySelector("#addForm, #adminExit, #domBody, #plArt"), err: /could not be loaded|Check your connection/i.test(txt), emptyImg: [...document.images].filter((i) => !i.getAttribute("src")).length, removedChrome: !document.querySelector("footer, .tagl") && !/Cinematography news from around the world, gathered automatically from the press, podcasts and YouTube/.test(txt) && !/Stories are gathered automatically from the press, podcasts and YouTube/.test(txt) }; });
    check(!st.adminText, "no-JS page: no owner-only text or controls");
    check(!st.err, "no-JS page: no error sentence in the static page");
    check(st.emptyImg === 0, `no-JS page: no <img> without a source (${st.emptyImg})`);
    check(st.removedChrome, "no-JS page: header tagline and footer text/block are completely removed");
    {
      const rc = await b.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
      await rc.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
      const rp = await rc.newPage(); watch(rp);
      await rp.goto(base + "#home"); await rp.waitForTimeout(1800);
      const jTripped = await rp.evaluate(async () => {
        try {
          sessionStorage.removeItem("dgJinaCB");
          const reader = await import("./js/reader.js");
          reader.jinaMark(false); reader.jinaMark(false); reader.jinaMark(false);
          return reader.jinaOpen() && JSON.parse(sessionStorage.getItem("dgJinaCB") || "{}").until > Date.now();
        } catch (e) { return false; }
      });
      check(jTripped, "Reader: three consecutive Jina failures open the ten-minute circuit breaker");
      await rc.close();
    }
    {
      const css = fs.readFileSync(path.join(ROOT, "css/app.css"), "utf8").replace(/\/\*[^]*?\*\//g, "");
      let depth = 0, neg = false; for (const ch of css) { if (ch === "{") depth++; else if (ch === "}") { depth--; if (depth < 0) neg = true; } }
      check(depth === 0 && !neg, `css/app.css braces balance (depth ${depth})`);
      const GREY = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAHgAAABaCAIAAAD8YgW4AAAA3klEQVR4Xu3QQQ0AIBDAMMC/sJNFEMFerYEl2zOz+O/8T/AYHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4yOGB0xOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4yOGB0xOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4yOGB0xOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4yOXKD4AwzBg8qbAAAAAElFTkSuQmCC", "base64");
      for (const width of [390, 1280]) {
        const vc = await b.newContext({ serviceWorkers: "block", viewport: { width, height: 900 } });
        await vc.route(/^https?:\/\/(?!localhost)/, (r) => /ytimg\.com/.test(r.request().url()) ? r.fulfill({ status: 200, contentType: "image/png", body: GREY }) : r.abort());
        const vp = await vc.newPage(); watch(vp);
        const vgo = async (h, w = 1200) => { await vp.goto(base + "#" + h); await vp.waitForTimeout(w); };
        await vgo("home", 1500);
        check(await vp.evaluate(() => { const r = [...document.styleSheets].find((x) => /app\.css/.test(x.href || "")); if (!r) return false; const top = [...r.cssRules].filter((x) => x.selectorText).map((x) => x.selectorText); return [/^\.tfilms\b/, /^\.gen\b/, /\.uplist\b/].every((re) => top.some((t) => re.test(t))); }), `[${width}] late stylesheet rules (.tfilms, .gen, .uplist) are top-level`);
        check(await vp.evaluate(() => !document.querySelector("#trendFilters") && document.querySelectorAll("#homePills .sw a").length === 4), `[${width}] Home has two parts, each with films and series`);
        check(await vp.evaluate(() => [...document.querySelectorAll("#v-home .trn a")].every((a) => getComputedStyle(a).color !== "rgb(0, 0, 238)")), `[${width}] "Also covered by" links are styled`);
        check(await vp.evaluate(() => [...document.querySelectorAll("#v-home .gen")].every((g) => getComputedStyle(g).position === "absolute")), `[${width}] drawn thumbnails are styled`);
        for (const r of ["home", "home-tv", "home-news-tv", "films", "films-tv", "techniques", "techniques-tv", "festivals", "festivals-tv", "releases", "releases-tv", "torrent", "watchlist", "videos", "podcasts", "search", "archive", "books", "sources"]) {
          await vgo(r, r === "films" || r === "festivals" ? 2200 : 1100);
          const bad = await vp.evaluate(() => (document.querySelector("main") || document.body).innerText.match(/.{0,24}\b(undefined|NaN)\b.{0,12}/));
          check(!bad, `[${width}] #${r} prints no undefined/NaN${bad ? " (" + bad[0] + ")" : ""}`);
        }
        await vgo("films", 2500);
        const fl = await vp.evaluate(() => ({ n: document.querySelectorAll(".tfilms .film").length, lists: [...document.querySelectorAll("#v-films ol, #v-films ul")].filter((l) => getComputedStyle(l).listStyleType !== "none").length, blue: [...document.querySelectorAll(".tfilms a")].filter((a) => getComputedStyle(a).color === "rgb(0, 0, 238)").length, glued: [...document.querySelectorAll(".tfilms .cr>span, .tfilms .fx>span")].filter((s) => { const e = s.querySelector("em"); return e && e.nextSibling && /^\S/.test(e.nextSibling.textContent || "") && getComputedStyle(e).marginRight === "0px"; }).length }));
        if (fl.n) check(!fl.lists && !fl.blue && !fl.glued, `[${width}] Trending Films: no list markers (${fl.lists}), no default-blue links (${fl.blue}), labels apart from values (${fl.glued})`);
        await vgo("festivals", 2500);
        const fe = await vp.evaluate(() => ({ n: document.querySelectorAll(".uplist li").length, lists: [...document.querySelectorAll(".uplist, #v-festivals .films")].filter((l) => getComputedStyle(l).listStyleType !== "none").length, blue: [...document.querySelectorAll(".uplist a")].filter((a) => getComputedStyle(a).color === "rgb(0, 0, 238)").length }));
        if (fe.n) check(!fe.lists && !fe.blue, `[${width}] Festivals: no list numbers (${fe.lists}), no default-blue links (${fe.blue})`);
        if (width === 1280) {
          const times = JSON.parse(fs.readFileSync(path.join(ROOT, "data/event-times.json"), "utf8")).items || {};
          const fu = await vp.evaluate(() => ({ t: [...document.querySelectorAll("#festUp .up-t")].map((e) => e.textContent), ids: [...document.querySelectorAll("#festUp li.up h3")].map((h) => h.textContent) }));
          if (Object.keys(times).length) check(fu.t.some((t) => /^\d\d:\d\d GMT\+7$/.test(t)) || !fu.ids.some((h) => /Golden Globe|Academy Awards/.test(h)), `Festivals: announced ceremony times shown in GMT+7 (${fu.t.filter((t) => /GMT/.test(t)).join(", ")})`);
          await vgo("sources", 1500);
          check(await vp.evaluate(() => ["rss.xml", "rss-interviews.xml", "rss-podcasts.xml", "rss-gear.xml", "rss-releases.xml"].every((f) => !!document.querySelector('#v-scope a[href="' + f + '"]'))), "Sources lists the five RSS feeds");
          await vgo("home", 1500);
          check(await vp.evaluate(() => !document.querySelector("#v-home .meta .tgs, #searchBody .labs a, #v-list .dop-tags")), "no automatic gear or topic labels on cards");
          check(await vp.evaluate(() => [...document.querySelectorAll("#v-home .xfmt")].every((a) => /^Also as (podcast|video|article)$/.test(a.textContent) && /^#read-/.test(a.getAttribute("href")))), "cross-format badges link to the other format");
        }
        await vgo("videos", 2500);
        const dead = await vp.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 120 && i.naturalHeight === 90 && i.getClientRects().length).length);
        check(dead === 0, `[${width}] Videos: no dead YouTube placeholder shown (${dead})`);
        const JUNK = "\\b(taylor swift|women in entertainment|composers?|soundtrack|trump)\\b";
        const vj = await vp.evaluate((re) => [...document.querySelectorAll("#v-reels .vcard h3, #v-reels .vcard .vt")].slice(0, 12).map((e) => e.textContent).filter((t) => new RegExp(re, "i").test(t)), JUNK);
        check(!vj.length, `[${width}] Videos: no film-music or celebrity episode at the top${vj.length ? " (" + vj[0] + ")" : ""}`);
        await vgo("podcasts", 1500);
        const pj = await vp.evaluate((re) => [...document.querySelectorAll("#v-pods .ep h3, #v-pods .ep h4")].slice(0, 12).map((e) => e.textContent).filter((t) => new RegExp(re, "i").test(t)), JUNK);
        check(!pj.length, `[${width}] Podcasts: no film-music or celebrity episode at the top${pj.length ? " (" + pj[0] + ")" : ""}`);
        if (width === 390) {
          const narrow = await vp.evaluate(() => [...document.querySelectorAll("#v-pods .ep-main")].slice(0, 8).filter((m) => m.getBoundingClientRect().width < 200).length);
          check(narrow === 0, `[390] Podcasts: episode titles at least 200 px wide (${narrow} narrower)`);
        }
        await vc.close();
      }
    }
    {
      const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
      const h1 = (html.match(/<h1[\s>]/g) || []).length;
      check(h1 === 1, `static index.html has exactly one <h1> (${h1})`);
      const dts = [...html.matchAll(/snap-it"[^]*?<time datetime="([^"]+)"/g)].map((m) => Date.parse(m[1]));
      check(dts.length >= 10 && dts.every((v, i) => !i || v <= dts[i - 1]), `static snapshot newest first (${dts.length} stories)`);
      check(!/on MSN<|>MSN<\/span>|>Yahoo/.test(html), "static snapshot has no republisher copy");
      {
        const snapPart = (html.match(/<div class="snap">[^]*?<\/div>\s*<\/div>/) || [""])[0];
        const filmIds = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, "data/film/latest.json"), "utf8")).map((x) => x.id));
        const ids = [...snapPart.matchAll(/(?:#read-|s\/)(f[0-9a-f]{10})/g)].map((m) => m[1]);
        check(ids.length > 0 && !ids.some((id) => filmIds.has(id)), `static snapshot: cinematography stream only (${ids.length} stories)`);
        check(!/\b(Trump|Taylor Swift|New to Streaming|Composers)\b/.test(snapPart), "static snapshot: no off-topic story");
        check(/<\/span> · <time/.test(snapPart), "static snapshot: outlet and time separated");
      }
      const vis = html.replace(/<template[^]*?<\/template>/g, "");
      const shownTables = [...vis.matchAll(/<details class="grp"(?![^>]*\bhidden\b)[^>]*>/g)].length;
      check(shownTables === 0, `static: every table group starts hidden (${shownTables} shown)`);
      check(/<div class="player" id="player" hidden>/.test(vis) && !/id="leadTip"/.test(vis), "static: audio player starts hidden; no (i) rule under Trending now");
      const latestPart = (vis.match(/id="latestH"[^]*?<div class="snap">[^]*?<\/div>\s*<\/div>/) || [""])[0];
      check(!/<h2 class="dayh"/.test(vis) && /<h3 class="dayh"/.test(latestPart), "static: day headers under Latest news are <h3>");
      const v = (/js\/main\.js\?v=([\w-]+)/.exec(html) || [])[1] || "";
      const jsDir = path.join(ROOT, "js"), mods = fs.readdirSync(jsDir).filter((f) => f.endsWith(".js"));
      const bad = mods.flatMap((f) => [...fs.readFileSync(path.join(jsDir, f), "utf8").matchAll(/(?:from |import\()"\.\/([a-z]+\.js)(\?v=[\w-]+)?"/g)].filter((m) => m[2] !== "?v=" + v).map((m) => f + "→" + m[1]));
      check(!!v && !bad.length && /css\/app\.css\?v=/.test(html), `every module import is stamped ?v=${v}${bad.length ? " (missing: " + bad.slice(0, 3).join(", ") + ")" : ""}`);
      const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
      const swMods = JSON.parse((/const MODULES = (\[[^\]]*\])/.exec(sw) || [])[1] || "[]"), swFiles = JSON.parse((/const SHELL_FILES = (\[[^\]]*\])/.exec(sw) || [])[1] || "[]");
      check(swMods.slice().sort().join() === mods.map((f) => f.replace(/\.js$/, "")).sort().join() && swFiles.every((f) => fs.existsSync(path.join(ROOT, f))), `service worker precache matches the build (${swMods.length} modules, ${swFiles.length} files)`);
      check(/<div class="player" id="player" hidden/.test(html) && !/Retry<\/button>/.test(vis) && !/>Loading the news/.test(vis), "static: player, Retry and loading lines hidden or absent");
    }
    const snapN = await np.evaluate(() => document.querySelectorAll("#homeList .snap h3 a[href]").length);
    check(snapN >= 10 && snapN <= 15, `no-JS page: ${snapN} newest stories as plain links`);
    const snapHref = await np.evaluate(() => (document.querySelector("#homeList .snap a[href^='s/']") || {}).getAttribute?.("href") || "");
    if (snapHref) {
      const stub = fs.readFileSync(path.join(ROOT, snapHref), "utf8");
      const id = snapHref.replace(/^s\/|\.html$/g, "");
      check(/<link rel="canonical" href="https:\/\/[^"]+\/s\/[^"]+\.html">/.test(stub) && /property="og:title"/.test(stub) && /twitter:card/.test(stub) && /"NewsArticle"/.test(stub), "story share page: canonical, Open Graph, Twitter card, NewsArticle");
      check(stub.includes('url=../#read-' + id), "story share page redirects to #read-<id>");
    } else check(false, "snapshot links to a story share page");
    await nj.close();
    if (snapHref) { const sp2 = await ctx.newPage(); await sp2.goto(base.replace(/index\.html$/, "") + snapHref); const okRead = await sp2.waitForFunction(() => /#read-/.test(location.hash) && document.getElementById("v-read") && !document.getElementById("v-read").hidden, null, { timeout: 8000 }).then(() => true, () => false); check(okRead, "share page opens the story in the site (" + sp2.url().replace(/^.*\//, "") + ")"); await sp2.close(); }
    for (const dirn of ["dop", "film"]) { const fsn = fs.existsSync(path.join(ROOT, dirn)) ? fs.readdirSync(path.join(ROOT, dirn)) : []; check(fsn.length > 0, `${dirn}/ share pages (${fsn.length})`); if (fsn.length) { const h = fs.readFileSync(path.join(ROOT, dirn, fsn[0]), "utf8"); check(/rel="canonical"/.test(h) && /og:url/.test(h) && new RegExp('url=\\.\\./#' + (dirn === "dop" ? "dop-" : "festival-")).test(h) && (dirn === "dop" ? /"Person"/ : /"Movie"/).test(h), `${dirn}/ share page: canonical, og, JSON-LD, redirect`); } }
    { const sm = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8"); const n = (sm.match(/<loc>/g) || []).length; check(n > 100 && /\/s\/f[0-9a-f]+\.html/.test(sm) && /\/dop\//.test(sm) && /\/film\//.test(sm), `sitemap.xml lists the share pages (${n} URLs)`); }
    for (const f of ["rss.xml", "rss-interviews.xml", "rss-podcasts.xml", "rss-gear.xml"]) { const t = fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), "utf8") : ""; const n = (t.match(/<item>/g) || []).length; check(/^<\?xml/.test(t) && /<rss version="2.0"/.test(t) && n > 0 && !/&(?!amp;|lt;|gt;|quot;|apos;|#)/.test(t), `${f} is RSS 2.0 (${n} items)`); }
    { const f = "rss-releases.xml", t = fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), "utf8") : ""; const n = (t.match(/<item>/g) || []).length; check(/^<\?xml/.test(t) && /<rss version="2.0"/.test(t) && !/&(?!amp;|lt;|gt;|quot;|apos;|#)/.test(t), `${f} is RSS 2.0 (${n} alerts)`); }
    }
    const overflow = (pg) => pg.evaluate(() => {
      const vw = document.documentElement.clientWidth, out = [];
      const scrolls = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return true; } return false; };
      for (const e of document.querySelectorAll("body *")) {
        if (!e.getClientRects().length || e.closest("[hidden],[inert]")) continue;
        const r = e.getBoundingClientRect();
        if ((r.right > vw + 1 || r.left < -1) && r.width > 0 && getComputedStyle(e).position !== "fixed" && !scrolls(e)) out.push(e.tagName.toLowerCase() + (e.id ? "#" + e.id : e.className ? "." + String(e.className).split(" ")[0] : "") + " " + Math.round(r.left) + "–" + Math.round(r.right));
        if (out.length > 3) break;
      }
      return { w: document.documentElement.scrollWidth, wide: out };
    });
    const mc = await b.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true });
    await mc.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
    const m = await mc.newPage(); watch(m);
    for (const r of ["home", "latest", "watchlist", "tech", "festivals", "films", "techniques", "torrent", "videos", "podcasts", "film", "search", "topic-tg-light", "archive", "books", "sources", "sources-health"]) {
      await m.goto(base + "#" + r); await m.waitForTimeout(900);
      const o = await overflow(m);
      check(o.w <= 392 && !o.wide.length, `phone #${r}: no horizontal overflow (${o.w}px${o.wide.length ? "; " + o.wide.join(", ") : ""})`);
    }
    for (const W of [360, 768]) {
      const xc = await b.newContext({ serviceWorkers: "block", viewport: { width: W, height: 900 }, isMobile: W < 700 });
      await xc.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
      const xp = await xc.newPage(); watch(xp);
      for (const r of ["home", "videos", "search", "festivals", "films", "techniques", "torrent", "sources-health", "books"]) {
        await xp.goto(base + "#" + r); await xp.waitForTimeout(800);
        const o = await overflow(xp);
        check(o.w <= W + 2 && !o.wide.length, `${W}px #${r}: no horizontal overflow (${o.w}px${o.wide.length ? "; " + o.wide.join(", ") : ""})`);
      }
      await xc.close();
    }
    if (!QUICK) for (const W of [390, 768, 1024, 1280]) {
      const lc = await b.newContext({ serviceWorkers: "block", viewport: { width: W, height: 844 }, isMobile: W < 700 });
      await lc.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
      await lc.route(/\/data\//, (r) => setTimeout(() => r.continue().catch(() => {}), 600));
      const lp2 = await lc.newPage();
      await lp2.addInitScript(() => { window.__cls = 0; window.__clsEntries = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; window.__clsEntries.push({ value:e.value, startTime:e.startTime, sources:(e.sources||[]).slice(0,5).map(s=>({node:s.node&&((s.node.id?"#"+s.node.id:"")+(s.node.className&&typeof s.node.className==="string"?"."+s.node.className.trim().split(/\\s+/).slice(0,2).join("."):"")||s.node.tagName), previous:s.previousRect&&{x:Math.round(s.previousRect.x),y:Math.round(s.previousRect.y),w:Math.round(s.previousRect.width),h:Math.round(s.previousRect.height)}, current:s.currentRect&&{x:Math.round(s.currentRect.x),y:Math.round(s.currentRect.y),w:Math.round(s.currentRect.width),h:Math.round(s.currentRect.height)}})) }); } }).observe({ type: "layout-shift", buffered: true }); });
      await lp2.goto(base); await lp2.waitForTimeout(3500);
      const layout = await lp2.evaluate(() => ({ cls:window.__cls, entries:window.__clsEntries }));
      const detail = layout.entries.slice(0,8).map(e=>e.value.toFixed(3)+"@"+Math.round(e.startTime)+"ms "+e.sources.map(s=>s.node+":"+s.previous?.y+"→"+s.current?.y).join(",")).join(" | ");
      check(layout.cls < 0.1, `${W}px Home: layout shift while loading ${layout.cls.toFixed(3)} (under 0.1)${detail ? "; " + detail : ""}`);
      await lc.close();
    }
    if (!QUICK) for (const W of [320, 360, 390, 430]) {
      const hc = await b.newContext({ serviceWorkers: "block", viewport: { width: W, height: 844 }, isMobile: true });
      await hc.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
      const hp = await hc.newPage(); await hp.goto(base); await hp.waitForTimeout(1500);
      const hs = await hp.evaluate(() => {
        const w = document.querySelector(".util .wrap"), h = () => Math.round(w.getBoundingClientRect().height), r = { base: h() };
        document.getElementById("uRun").textContent = "Last updated 11 hours ago (23:59)"; r.longRun = h();
        document.getElementById("uState").textContent = "Updates delayed"; document.getElementById("uRefresh").hidden = false; r.late = h();
        r.alert = h();
        return r;
      });
      check(hs.longRun === hs.base && hs.late === hs.base && hs.alert === hs.base, `${W}px top row keeps its height with the longest texts (base ${hs.base}, long ${hs.longRun}, late ${hs.late}, final ${hs.alert})`);
      await hc.close();
    }
    await m.goto(base + "#home-cinematography"); await m.waitForTimeout(1000);
    await m.evaluate(() => window.scrollTo(0, 1400)); await m.waitForTimeout(500);
    const topStory = () => m.evaluate(() => { const a = [...document.querySelectorAll('#listBody a[href^="#read-"]')].find((x) => x.getBoundingClientRect().height && x.getBoundingClientRect().top >= 0); return a ? a.getAttribute("href") + "@" + Math.round(a.getBoundingClientRect().top) : ""; });
    const s0 = await topStory();
    if (s0 && (await m.evaluate(() => scrollY)) > 1000) {
      await m.evaluate(() => { const a = [...document.querySelectorAll('#listBody .it a[href^="#read-"]')].find((x) => { const r = x.getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight; }); a.click(); });
      await m.waitForTimeout(900);
      await m.goBack(); await m.waitForTimeout(2000);
      const s1 = await topStory();
      const [h0, t0] = s0.split("@"), [h1, t1] = s1.split("@");
      check(h0 === h1 && Math.abs(t0 - t1) < 30, `phone: back from a story restores the list position (${s0} → ${s1})`);
    } else check(false, "phone: back-from-story check could not scroll the list", "warning");
    check(errs.length === 0, "no JavaScript errors" + (errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""));
    check(badReq.length === 0, "no failed requests to the site" + (badReq.length ? ": " + [...new Set(badReq)].slice(0, 5).join(", ") : ""));
  } catch (e) { fails.push("smoke test crashed: " + e.message); console.log(e); }
  await b.close(); server.close();
  console.log((fails.length ? `Smoke test: ${fails.length} failures` : "Smoke test: all passed") + (warns.length ? ` (${warns.length} warnings)` : ""));
  process.exit(fails.length ? 1 : 0);
});
