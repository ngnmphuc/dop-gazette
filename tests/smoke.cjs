// Browser smoke test of a built site, run in CI before every deploy (and locally):
//   node tests/smoke.cjs <site dir>
// Serves the directory, opens the main routes on desktop and phone sizes and fails (exit 1) on any JavaScript error,
// a route that does not render, more than one visible <h1>, horizontal scrolling on a phone, an empty Latest list,
// a category filter or archive that does not work, Search that finds nothing for a word from a real headline,
// an old story that cannot be opened, owner-only tools visible to the public, a console.error, an element wider than
// a 390 px phone screen (outside its own scroll box), or a Search that hides a failed monthly index (one month is
// made to answer HTTP 500: the page must say so and offer a working Retry).
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(process.argv[2] || ".");
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json", ".xml": "application/xml", ".txt": "text/plain" };
const failing = new Set(); // paths answered with HTTP 500 (simulated outage)
const server = http.createServer((req, res) => {
  if (failing.has(req.url.split("?")[0])) { res.writeHead(500); return res.end(); }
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
    // Uncaught errors and console.error (network errors from the third-party calls blocked above are expected)
    const watch = (pg) => {
      pg.on("pageerror", (e) => errs.push(String(e)));
      pg.on("console", (m) => { if (m.type() !== "error") return; const u = (m.location() || {}).url || ""; if (/Failed to load resource/.test(m.text()) && (!/^http:\/\/localhost/.test(u) || /HTTP 500|status of 500/.test(m.text()) || failingNow)) return; errs.push("console.error: " + m.text()); });
    };
    let failingNow = false;
    watch(p);
    const go = async (h, wait = 900) => { await p.goto(base + "#" + h); await p.waitForTimeout(wait); };
    const h1 = () => p.evaluate(() => [...document.querySelectorAll("h1")].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()));
    await go("home", 1500);
    check(await p.evaluate(() => document.querySelectorAll("#v-home .it").length > 5), "home lists stories");
    check(await p.evaluate(() => !/Loading/.test(document.getElementById("uRun").textContent) && /Updated/.test(document.getElementById("uRun").textContent)), "header shows the last update");
    check(await p.evaluate(() => [...document.querySelectorAll(".admin-only")].every((e) => e.hidden || !e.getClientRects().length)), "owner-only tools hidden for the public");
    for (const r of ["latest", "watchlist", "tech", "festivals", "reels", "podcasts", "film", "search", "archive", "saved", "sources", "log", "archive-picks", "latest-bts", "latest-projects", "dop-roger-deakins"]) {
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
    // Watchlist: archive-wide counts loaded from dop-stats.json
    await go("watchlist", 1500);
    check(await p.evaluate(() => document.getElementById("wlScope").getAttribute("data-scope") === "archive"), "watchlist uses archive-wide DoP stats");
    // Search with one monthly index failing (HTTP 500): partial coverage stated, Retry failed months works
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
    // Phone (390 px): no sideways scrolling, and no element sticking out of the screen outside its own scroll box
    const mc = await b.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true });
    await mc.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
    const m = await mc.newPage(); watch(m);
    for (const r of ["home", "latest", "watchlist", "tech", "festivals", "podcasts", "film", "search", "archive", "saved", "sources"]) {
      await m.goto(base + "#" + r); await m.waitForTimeout(900);
      const w = await m.evaluate(() => document.documentElement.scrollWidth);
      const wide = await m.evaluate(() => {
        const vw = document.documentElement.clientWidth, out = [];
        const scrolls = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return true; } return false; };
        for (const e of document.querySelectorAll("body *")) {
          if (!e.getClientRects().length || e.closest("[hidden],[inert]")) continue;
          const r = e.getBoundingClientRect();
          if ((r.right > vw + 1 || r.left < -1) && r.width > 0 && getComputedStyle(e).position !== "fixed" && !scrolls(e)) out.push(e.tagName.toLowerCase() + (e.id ? "#" + e.id : e.className ? "." + String(e.className).split(" ")[0] : "") + " " + Math.round(r.left) + "–" + Math.round(r.right));
          if (out.length > 3) break;
        }
        return out;
      });
      check(w <= 392 && !wide.length, `phone #${r}: no horizontal overflow (${w}px${wide.length ? "; " + wide.join(", ") : ""})`);
    }
    check(errs.length === 0, "no JavaScript errors" + (errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""));
  } catch (e) { fails.push("smoke test crashed: " + e.message); console.log(e); }
  await b.close(); server.close();
  console.log(fails.length ? `Smoke test: ${fails.length} failures` : "Smoke test: all passed");
  process.exit(fails.length ? 1 : 0);
});
