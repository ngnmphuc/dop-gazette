// Automated accessibility check (axe-core, WCAG 2.0/2.1/2.2 A and AA rules) on the main routes of a built site:
//   node tests/a11y.cjs <siteDir>        (needs axe-core: npm i --no-save axe-core@4.10.2)
// Fails on "serious" and "critical" violations; "moderate" and "minor" ones are listed as warnings.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
let AXE;
try { AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"); } catch { console.log("axe-core not installed: skipped (npm i --no-save axe-core@4.10.2)"); process.exit(0); }
const ROOT = process.argv[2];
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".html": "text/html" };
const srv = http.createServer((q, r) => {
  let p = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html");
  fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" }); r.end(b); });
});
const ROUTES = (process.env.ROUTES || "home,videos,podcasts,festivals,films,watchlist,search,saved,sources,archive,sources-health,topic-tg-light").split(",");
srv.listen(0, async () => {
  const base = "http://localhost:" + srv.address().port + "/";
  const b = await chromium.launch();
  let serious = 0;
  for (const scheme of ["light", "dark"]) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme, serviceWorkers: "block" });
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
    const pg = await ctx.newPage();
    for (const r of ROUTES) {
      await pg.goto(base + "#" + r); await pg.waitForTimeout(1800);
      await pg.addScriptTag({ content: AXE });
      const out = await pg.evaluate(async () => {
        const res = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }, resultTypes: ["violations"] });
        return res.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, eg: v.nodes.slice(0, 2).map((n) => n.target.join(" ")) }));
      });
      for (const v of out) {
        const bad = v.impact === "serious" || v.impact === "critical";
        if (bad) serious++;
        console.log(`  ${bad ? "FAIL" : "warn"} [${scheme}] #${r} ${v.id} (${v.impact}, ${v.n}): ${v.help} — ${v.eg.join(" | ")}`);
      }
      if (!out.length) console.log(`  ok   [${scheme}] #${r}`);
    }
    await ctx.close();
  }
  console.log(serious ? `Accessibility: ${serious} serious/critical violations` : "Accessibility: no serious or critical violations");
  await b.close(); srv.close(); process.exit(serious ? 1 : 0);
});
