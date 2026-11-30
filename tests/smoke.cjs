// Browser smoke test of a built site, run in CI before every deploy (and locally):
//   node tests/smoke.cjs <site dir>
// Serves the directory, opens the main routes on desktop and phone sizes and fails (exit 1) on any JavaScript error,
// a route that does not render, more than one visible <h1>, horizontal scrolling on a phone, an empty Latest list,
// a category filter or archive that does not work, Search that finds nothing for a word from a real headline,
// an old story that cannot be opened, or owner-only tools visible to the public.
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(process.argv[2] || ".");
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json", ".xml": "application/xml", ".txt": "text/plain" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html");
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); console.log((ok ? "  ok   " : "  FAIL ") + msg); };
server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}/index.html`;
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort()); // no third-party calls in CI
    const p = await ctx.newPage(); const errs = [];
    p.on("pageerror", (e) => errs.push(String(e)));
    const go = async (h, wait = 900) => { await p.goto(base + "#" + h); await p.waitForTimeout(wait); };
    const h1 = () => p.evaluate(() => [...document.querySelectorAll("h1")].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()));
    await go("home", 1500);
    check(await p.evaluate(() => document.querySelectorAll("#v-home .it").length > 5), "home lists stories");
    check(await p.evaluate(() => !/Loading/.test(document.getElementById("uRun").textContent) && /Updated/.test(document.getElementById("uRun").textContent)), "header shows the last update");
    check(await p.evaluate(() => [...document.querySelectorAll(".admin-only")].every((e) => e.hidden || !e.getClientRects().length)), "owner-only tools hidden for the public");
    for (const r of ["latest", "watchlist", "tech", "festivals", "podcasts", "film", "search", "archive", "saved", "sources", "log", "archive-picks"]) {
      await go(r);
      const hs = await h1();
      check(hs.length === 1, `#${r}: one visible h1 (${hs.join(" | ") || "none"})`);
    }
    await go("latest");
    const nLatest = await p.evaluate(() => document.querySelectorAll("#listBody .it").length);
    check(nLatest > 10, `Latest lists stories (${nLatest})`);
    for (const c of ["interviews", "industry"]) {
      await go("latest-" + c);
      const ok = await p.evaluate((c) => document.querySelector(`#latestPills a[aria-current="true"]`) && document.querySelectorAll("#listBody .it").length > 0, c);
      check(!!ok, `filter #latest-${c} works`);
    }
    await go("archive", 1200);
    check(await p.evaluate(() => /since/.test(document.getElementById("archiveInfo").textContent) && document.querySelectorAll("#archiveList details").length > 0), "archive lists days with counts");
    // Search: a word from a real headline must be found, with an honest coverage line
    const word = await p.evaluate(() => { const t = (document.querySelector("#archiveList .it h3 a, #v-home .it h3 a") || {}).textContent || ""; return (t.match(/[A-Za-z]{6,}/) || [""])[0]; });
    await go("search", 1500); await p.fill("#sq", word); await p.waitForTimeout(1500);
    check(await p.evaluate(() => document.querySelectorAll("#searchBody .it").length > 0), `search finds “${word}”`);
    check(await p.evaluate(() => /Searched (all \d+ months?|\d+\/\d+ months)/.test(document.getElementById("searchNote").textContent)), "search shows its coverage");
    // An archive story opens from its id
    const id = await p.evaluate(() => { const a = document.querySelector('#searchBody a[href^="#read-"]'); return a ? a.getAttribute("href").slice(6) : ""; });
    await go("read-" + id, 1500);
    check(await p.evaluate(() => !!document.querySelector("#readBox h1") && !/not found/i.test(document.querySelector("#readBox h1").textContent)), "a story opens by id");
    await go("read-fffffffffff", 1500);
    check(await p.evaluate(() => /not found/i.test((document.querySelector("#readBox h1") || {}).textContent || "")), "unknown story id shows Story not found");
    await go("festivals", 1200);
    check(await p.evaluate(() => document.querySelectorAll("#festGrid .fcard").length > 0 && document.querySelectorAll("#festUp li.up").length > 0), "festivals list line-ups and upcoming");
    // Phone: no sideways scrolling
    const m = await (await b.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true })).newPage();
    m.on("pageerror", (e) => errs.push(String(e)));
    for (const r of ["home", "latest", "festivals", "search", "archive"]) {
      await m.goto(base + "#" + r); await m.waitForTimeout(900);
      const w = await m.evaluate(() => document.documentElement.scrollWidth);
      check(w <= 392, `phone #${r}: no horizontal scroll (${w}px)`);
    }
    check(errs.length === 0, "no JavaScript errors" + (errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""));
  } catch (e) { fails.push("smoke test crashed: " + e.message); console.log(e); }
  await b.close(); server.close();
  console.log(fails.length ? `Smoke test: ${fails.length} failures` : "Smoke test: all passed");
  process.exit(fails.length ? 1 : 0);
});
