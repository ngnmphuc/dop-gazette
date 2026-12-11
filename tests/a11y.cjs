// Accessibility test of a built site (CI deploy job; locally after npm i --no-save axe-core@4.10.2):
//   node tests/a11y.cjs <site dir>
// Runs axe-core (WCAG 2 A and AA rules) on the main pages in the dark theme (the default) and the light one, on a
// phone and a desktop. Fails on any "serious" or "critical" violation (contrast, invalid ARIA values, names of
// controls…); "moderate" and "minor" ones are printed only.
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(process.argv[2] || ".");
const AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html");
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
const ROUTES = ["home", "home-news", "films", "festivals", "releases", "books", "watchlist", "videos", "podcasts", "search?q=light", "sources-health", "books-dop-roger-deakins"];
const fails = [];
(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = "http://127.0.0.1:" + server.address().port + "/";
  const b = await chromium.launch();
  for (const theme of ["dark", "light"]) for (const W of [390, 1280]) {
    const ctx = await b.newContext({ viewport: { width: W, height: 900 }, isMobile: W < 700, serviceWorkers: "block" });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    if (theme === "light") await ctx.addInitScript(() => { try { localStorage.setItem("dopGazette.theme", "light"); } catch {} });
    const p = await ctx.newPage();
    await p.goto(base); await p.waitForTimeout(1800);
    for (const r of ROUTES) {
      await p.evaluate((h) => { location.hash = h; }, r);
      await p.waitForTimeout(r === "films" || r === "festivals" || r.startsWith("search") ? 2600 : 1300);
      if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ content: AXE });
      const v = await p.evaluate(async () => (await axe.run(document, { runOnly: ["wcag2a", "wcag2aa"], resultTypes: ["violations"] })).violations.map((x) => ({ id: x.id, impact: x.impact, n: x.nodes.length, at: x.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ") })));
      const bad = v.filter((x) => x.impact === "serious" || x.impact === "critical");
      const label = `${theme} ${W}px #${r}`;
      if (bad.length) { fails.push(label); console.log(`  FAIL ${label}: ` + bad.map((x) => `${x.id} (${x.impact}) ×${x.n}: ${x.at}`).join(" ; ")); }
      else console.log(`  ok   ${label}` + (v.length ? ` (minor: ${v.map((x) => x.id).join(", ")})` : ""));
    }
    await ctx.close();
  }
  await b.close(); server.close();
  console.log(fails.length ? `A11y test: ${fails.length} failures` : "A11y test: all passed");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
