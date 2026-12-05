// Performance figures and screenshots of a built site (not part of the deploy gate):
//   node tests/perf.cjs <siteDir> <outDir> [label]
// Serves the site on localhost (external requests blocked, as in the smoke test), opens each route at 390 and 1280 px,
// records FCP, LCP, CLS, long-task time, requests and bytes for Home, and saves a screenshot of every route.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const [ROOT, OUT, LABEL = "run"] = process.argv.slice(2);
if (!ROOT || !OUT) { console.error("usage: node tests/perf.cjs <siteDir> <outDir> [label]"); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".html": "text/html", ".xml": "application/xml", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const srv = http.createServer((q, r) => {
  let p = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html");
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, "index.html");
  fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" }); r.end(b); });
});
const ROUTES = (process.env.ROUTES || "home,videos,podcasts,festivals,films,watchlist,search,saved,sources,archive").split(",");
srv.listen(0, async () => {
  const base = "http://localhost:" + srv.address().port + "/";
  const b = await chromium.launch();
  const res = { label: LABEL, at: new Date().toISOString(), home: {}, routes: {} };
  for (const W of [390, 1280]) {
    const ctx = await b.newContext({ viewport: { width: W, height: W < 700 ? 844 : 900 }, isMobile: W < 700, serviceWorkers: "block" });
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
    const pg = await ctx.newPage();
    let reqs = 0, bytes = 0;
    pg.on("response", async (r) => { reqs++; try { const h = await r.headerValue("content-length"); bytes += +h || (await r.body()).length; } catch {} });
    await pg.addInitScript(() => {
      window.__m = { cls: 0, lcp: 0, lt: 0 };
      new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) window.__m.cls += e.value; })).observe({ type: "layout-shift", buffered: true });
      new PerformanceObserver((l) => l.getEntries().forEach((e) => { window.__m.lcp = e.startTime; })).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((l) => l.getEntries().forEach((e) => { window.__m.lt += e.duration; })).observe({ type: "longtask", buffered: true });
    });
    const t0 = Date.now();
    await pg.goto(base + "#home", { waitUntil: "load" });
    await pg.waitForFunction(() => document.querySelectorAll("#homeList .it, #homeList article").length > 3, null, { timeout: 15000 }).catch(() => {});
    const ready = Date.now() - t0;
    await pg.waitForTimeout(2500);
    const m = await pg.evaluate(() => ({ fcp: (performance.getEntriesByName("first-contentful-paint")[0] || {}).startTime || 0, ...window.__m, dom: document.getElementsByTagName("*").length, heap: performance.memory ? performance.memory.usedJSHeapSize : 0 }));
    res.home[W] = { storiesReadyMs: ready, fcpMs: Math.round(m.fcp), lcpMs: Math.round(m.lcp), cls: +m.cls.toFixed(4), longTaskMs: Math.round(m.lt), domNodes: m.dom, heapMB: +(m.heap / 1048576).toFixed(1), requests: reqs, kB: Math.round(bytes / 1024) };
    for (const r of ROUTES) {
      await pg.goto(base + "#" + r); await pg.waitForTimeout(1800);
      const errs = await pg.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      (res.routes[r] ||= {})[W] = { overflow: errs };
      await pg.screenshot({ path: path.join(OUT, `${LABEL}-${r}-${W}.png`), fullPage: false });
    }
    await ctx.close();
  }
  fs.writeFileSync(path.join(OUT, `${LABEL}-perf.json`), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res.home));
  await b.close(); srv.close();
});
