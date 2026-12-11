// Hostile-data test of a built site (CI, before every deploy, and locally):
//   node tests/xss.cjs <site dir>
// Gathered stories come from third-party feeds, so every field can carry markup. The newest stories, the film press,
// the watchlist and the source status are served with hostile values: <script>/<img onerror> in titles, snippets,
// source names and DoP names, javascript:/data: URLs as links, images and audio, quotes that try to break out of an
// attribute. The page must never run them (window.__xss stays unset, no dialog opens) and must never render a
// javascript:/data: link, image or audio source. Every main route is visited, then the reader, Books (with cross-links) and Search.
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(process.argv[2] || ".");
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml" };
const P = (tag) => `"><img src=x onerror="window.__xss='${tag}'"><script>window.__xss='${tag}'</script>'`;
const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
function hostile(id, kind, m, extra = {}) {
  return Object.assign({
    id, t: "Cinematographer interview " + P("t-" + id), u: "javascript:window.__xss='u-" + id + "'", s: "Evil " + P("s-" + id),
    d: "evil.example", p: now, at: now, k: kind, m, l: "en", v: "rss", f: "evil", sc: 9, cv: 5,
    x: "Snippet " + P("x-" + id), i: "javascript:window.__xss='i-" + id + "'", n: ["Roger Deakins", P("n-" + id)], tg: ["cam"],
  }, extra);
}
const EVIL = [
  hostile("fe0000000a1", "Interview", "t"),
  hostile("fe0000000a2", "Video", "v", { u: "data:text/html,<script>parent.__xss='v'</script>", i: "data:image/svg+xml,<svg onload=alert(1)>" }),
  hostile("fe0000000a3", "Podcast", "a", { au: "javascript:window.__xss='au'", u: "https://evil.example/ep\" onmouseover=\"window.__xss='q'" }),
];
const latest = JSON.parse(fs.readFileSync(path.join(ROOT, "data/feed/latest.json"), "utf8"));
const film = JSON.parse(fs.readFileSync(path.join(ROOT, "data/film/latest.json"), "utf8"));
const wl = JSON.parse(fs.readFileSync(path.join(ROOT, "data/watchlist.json"), "utf8"));
const overrides = new Map([
  ["/data/feed/latest.json", JSON.stringify(EVIL.concat(latest.items || latest))],
  ["/data/film/latest.json", JSON.stringify([hostile("fe0000000b1", "News", "t")].concat(film))],
  // Books: hostile title, authors, DoP names (badges, Watchlist and Search cross-links), description and links
  ["/data/books.json", JSON.stringify({ meta: { generatedAt: now, totalBooks: 2, upcomingCount: 1, publishedCount: 1, newReleasesCount: 0, canonCount: 0, dopBooksCount: 2, sources: [{ id: "x", name: P("bsrc"), status: "ok", count: 1, note: P("bnote") }] }, books: [
    { id: "bk-evil-1", isbn13: null, title: P("bt"), subtitle: P("bst"), authors: [P("ba")], publisher: P("bp"), publishDate: "2099-03", shelf: "upcoming", isNew: false, isCanon: false, preorder: true, topics: ["cinematography"], matchedDops: ["Evil " + P("wl"), "Roger Deakins"], description: P("bd"), whyItMatters: null, pageCount: null, coverUrl: "javascript:alert(1)", links: [{ label: P("bl"), url: "javascript:alert(1)" }], pressLinks: [{ title: P("bpr"), source: P("bps"), url: "javascript:alert(1)" }], sources: ["x"] },
    { id: "bk-evil-2", isbn13: null, title: "Plain", subtitle: null, authors: [P("ba2")], publisher: null, publishDate: "2020", shelf: "backlist", contributorRole: P("br"), catalog: true, isNew: false, isCanon: true, preorder: false, topics: ["filmmaking"], matchedDops: ["Roger Deakins"], description: null, whyItMatters: P("bw"), pageCount: null, coverUrl: "https://covers.openlibrary.org/b/id/1-L.jpg\" onerror=\"window.__xss=1", links: [], pressLinks: [], sources: ["x"] }] })],
]);
// Watchlist: one hostile name (the list keeps its shape: array or {dops|names: [...]})
(function () {
  const evil = { name: "Evil " + P("wl"), films: [P("wlf")], note: P("wln") };
  const arr = Array.isArray(wl) ? wl : wl.dops || wl.names || wl.list;
  if (Array.isArray(arr)) { arr.unshift(typeof arr[0] === "string" ? evil.name : evil); overrides.set("/data/watchlist.json", JSON.stringify(wl)); }
})();
const server = http.createServer((req, res) => {
  const u0 = req.url.split("?")[0];
  if (overrides.has(u0)) { res.writeHead(200, { "content-type": "application/json" }); return res.end(overrides.get(u0)); }
  const p = path.join(ROOT, decodeURIComponent(u0).replace(/^\/+/, "") || "index.html");
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); console.log((ok ? "  ok   " : "  FAIL ") + msg); };
(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = "http://127.0.0.1:" + server.address().port + "/";
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  let dialogs = 0;
  page.on("dialog", (d) => { dialogs++; d.dismiss().catch(() => {}); });
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e.message || e)));
  // No image, script, frame or media from the hostile host, and no javascript: URL (either would mean a value broke
  // out of its attribute). The reader's own fetch of the story URL (WordPress API, Jina Reader) is expected.
  const outbound = [];
  await page.route("**/*", (r) => { const q = r.request(), u = q.url(); if (/^javascript:/i.test(u) || (/evil\.example/.test(u) && /^(image|script|media|document|stylesheet|font)$/.test(q.resourceType()))) outbound.push(q.resourceType() + " " + u); if (!u.startsWith(base)) return r.abort(); return r.continue(); });
  const scan = async (where) => {
    const r = await page.evaluate(() => {
      const bad = [];
      document.querySelectorAll("[href],[src],[poster],[srcset],[data-src],audio,source").forEach((e) => {
        for (const a of ["href", "src", "poster", "srcset", "data-src"]) {
          const v = e.getAttribute(a);
          if (v && /^\s*(javascript|data|vbscript):/i.test(v) && !(a === "src" && e.tagName === "IMG" && /^data:image\/(svg\+xml|png|gif);base64,|^data:image\/svg\+xml,%3Csvg/i.test(v) && !/onload|script/i.test(decodeURIComponent(v)))) bad.push(e.tagName + "[" + a + "]=" + v.slice(0, 50));
        }
        for (const at of e.attributes || []) if (/^on/i.test(at.name) && /__xss|alert/.test(at.value)) bad.push(e.tagName + " " + at.name);
      });
      document.querySelectorAll("script").forEach((s) => { if (/__xss/.test(s.textContent)) bad.push("inline script"); });
      return { xss: window.__xss || null, bad };
    });
    check(!r.xss, `${where}: no hostile code ran${r.xss ? " (" + r.xss + ")" : ""}`);
    check(!r.bad.length, `${where}: no javascript:/data: link, image or handler${r.bad.length ? ": " + r.bad.slice(0, 3).join(" | ") : ""}`);
  };
  await page.goto(base, { waitUntil: "load" });
  await page.waitForTimeout(2500);
  check(await page.evaluate(() => /Cinematographer interview/.test(document.body.textContent)), "hostile stories are listed (the test reached them)");
  await scan("#home");
  for (const r of ["home-news", "home-interviews", "home-cinematography", "videos", "podcasts", "watchlist", "films", "festivals", "sources", "sources-health", "archive"]) {
    await page.evaluate((h) => { location.hash = h; }, r);
    await page.waitForTimeout(r === "films" || r === "festivals" ? 2500 : 1200);
    await scan("#" + r);
  }
  for (const e of EVIL) {
    await page.evaluate((h) => { location.hash = h; }, "read-" + e.id);
    await page.waitForTimeout(1500);
    await scan("#read-" + e.id);
  }
  // Books with hostile data: both shelves, a DoP shelf, the Watchlist counts, a DoP page and Search cross-links
  for (const r of ["books", "books-dop-roger-deakins", "watchlist", "dop-roger-deakins", "search?q=Roger%20Deakins"]) {
    await page.evaluate((h) => { location.hash = h; }, r);
    await page.waitForTimeout(2600);
    if (r === "books") await page.evaluate(() => { const b = document.querySelector('[data-bksh="upcoming"]'); if (b) b.click(); });
    await scan("#" + r);
  }
  // Search for the hostile story
  await page.evaluate((h) => { location.hash = h; }, "search?q=interview");
  await page.waitForTimeout(2500);
  await scan("#search");
  // Video theater and podcast player on the hostile items
  await page.evaluate((h) => { location.hash = h; }, "videos-fe0000000a2");
  await page.waitForTimeout(1200);
  await scan("#videos theater");
  await page.evaluate(() => { const b = document.querySelector('[data-play="fe0000000a3"],[data-pod="fe0000000a3"]'); if (b) b.click(); });
  await page.waitForTimeout(800);
  await scan("podcast player");
  check(dialogs === 0, "no dialog opened");
  check(!outbound.length, "no image, script or media from the hostile host, no javascript: URL" + (outbound.length ? ": " + outbound.slice(0, 3).join(", ") : ""));
  check(!errs.length, "no JavaScript errors on hostile data" + (errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""));
  await browser.close();
  server.close();
  console.log(fails.length ? `XSS test: ${fails.length} failures` : "XSS test: all passed");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
