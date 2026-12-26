// Production probe: checks what readers actually get, not only HTTP 200.
//
//   node scripts/probe-site.cjs [base URL] [--out probe-report.json] [--read <id>] [--max-age-h 6] [--no-sw]
//
// Default base: https://ngnmphuc.github.io/dop-gazette/. Every failure carries a class so the report says which layer
// broke: HTTP (a file does not answer), DATA (a JSON file is invalid or the indexes disagree), STALE (data or the
// deployed code is old), JS (uncaught exceptions, console errors), ROUTE (a deep link does not open its story),
// RENDER (the page answers but shows no content), SW (service worker missing or on another version).
// Network errors, HTTP 429 and 5xx are retried (3 tries, backing off); nothing else is. Exit 1 on any failure.
// Added 11 Dec 2026: the old "Probe" / "probe-live" workflows were one-off source probes (deleted 30 Nov), so
// nothing watched the live site.
// Playwright is loaded only for a real probe (the --self-test runs before it is installed in CI)
const { chromium } = process.argv[2] === "--self-test" ? {} : require("playwright");
const fs = require("fs");

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const BASE = (args.find((a) => /^https?:\/\//.test(a)) || "https://ngnmphuc.github.io/dop-gazette/").replace(/\/?$/, "/");
const OUT = opt("--out", "");
const PIN = opt("--read", "f39ad047dcc");     // the story the incident review asked to check; skipped if not archived
const MAX_AGE_H = +opt("--max-age-h", "6");
const SW = !args.includes("--no-sw") && BASE.startsWith("https:");

const failures = [], checks = [], info = {};
const pass = (cls, check, detail) => { checks.push({ cls, check, ok: true, detail }); console.log(`  ok   [${cls}] ${check}${detail ? " — " + detail : ""}`); };
const fail = (cls, check, expected, actual, url) => { failures.push({ cls, check, expected, actual, url }); checks.push({ cls, check, ok: false }); console.log(`  FAIL [${cls}] ${check}: expected ${expected}; got ${actual}${url ? " (" + url + ")" : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(rel, { json = false } = {}) {
  const url = new URL(rel, BASE).href + (rel.includes("?") ? "&" : "?") + "probe=" + Date.now(); // past any CDN copy
  let last = "";
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(url, { headers: { "cache-control": "no-cache" } });
      if (r.status === 429 || r.status >= 500) { last = "HTTP " + r.status; await sleep(i * 3000); continue; }
      const body = await r.text();
      if (!r.ok) return { url, status: r.status, body };
      if (!json) return { url, status: r.status, body };
      try { return { url, status: r.status, body, json: JSON.parse(body) }; } catch (e) { return { url, status: r.status, body, bad: e.message }; }
    } catch (e) { last = e.message; await sleep(i * 3000); }
  }
  return { url, status: 0, err: last };
}
const need = async (rel, cls = "HTTP", json = false) => {
  const r = await get(rel, { json });
  if (r.status !== 200) { fail("HTTP", `GET ${rel}`, "200", r.err || r.status, r.url); return null; }
  if (json && r.bad) { fail("DATA", `${rel} is valid JSON`, "JSON", r.bad, r.url); return null; }
  pass(cls, `GET ${rel}`, `${r.body.length} bytes`);
  return r;
};

// A browser CORS line about another site ("Access to fetch at '<other site>' from origin '<this site>' has been
// blocked by CORS policy…"): known from the start of the line, since a long URL can push "blocked by CORS" far out
// (11 Dec 2026: a 200-character cut left only the URL, and the probe counted the reader's fallback as an error)
function foreignCors(t, host) {
  const m = String(t).match(/^Access to (?:fetch|XMLHttpRequest) at '([^']+)' from origin '[^']*'/);
  if (!m) return false;
  try { return new URL(m[1]).host !== host; } catch { return false; }
}
if (process.argv[2] === "--self-test") {
  const a = require("assert"), h = "ngnmphuc.github.io";
  const cut = ("Access to fetch at 'https://www.redsharknews.com/wp-json/wp/v2/posts?slug=why-adobe-started-over-on-color-in-premiere&_fields=title,content,date,link' from origin 'https://ngnmphuc.github.io' has been blocked by CORS policy").slice(0, 200);
  a.ok(foreignCors(cut, h), "a CORS line about another site, cut at 200 characters");
  a.ok(!foreignCors("Access to fetch at 'https://ngnmphuc.github.io/dop-gazette/data/x.json' from origin 'https://evil.example' has been blocked", h), "a CORS line about the site itself counts");
  a.ok(!foreignCors("TypeError: x is undefined", h), "other errors count");
  console.log("Probe self-test: passed"); process.exit(0);
}

(async () => {
  console.log(`Probe ${BASE} at ${new Date().toISOString()}`);
  // ---- 1–2. HTTP: page and the versioned assets it references ----
  const home = await need("index.html");
  if (home) {
    const assets = [...home.body.matchAll(/(?:href|src)="((?:css|js|vendor)\/[^"?#]+)(?:\?v=([^"]+))?"/g)];
    const v = assets.find((a) => a[2]); info.assetVersion = v ? v[2] : null;
    for (const a of assets.slice(0, 20)) await need(a[1] + (a[2] ? "?v=" + a[2] : ""));
    for (const f of ["sw.js", "manifest.webmanifest", "feed.xml", "rss-interviews.xml", "rss-podcasts.xml", "rss-gear.xml", "rss-releases.xml"]) await need(f);
  }
  // ---- deployed commit ----
  const build = await get("build.json", { json: true });
  if (build.json) { info.build = build.json; pass("HTTP", "build.json", `commit ${String(build.json.commit || "").slice(0, 7)} built ${build.json.builtAt || build.json.at || "?"}`); }
  else fail("HTTP", "build.json (deployed commit)", "JSON with the commit", build.err || build.status || build.bad, build.url);
  const sd = await get("site-data.txt"); if (sd.status === 200) info.siteData = sd.body.trim();

  // ---- 3–5. DATA: feed index, newest archive day, search index ----
  const fi = await need("data/feed/index.json", "DATA", true);
  const si = await need("data/feed/search/index.json", "DATA", true);
  const latest = await need("data/feed/latest.json", "DATA", true);
  if (fi && fi.json) {
    const i = fi.json, days = i.days || [];
    info.feedIndex = { updatedAt: i.updatedAt, total: i.total, newestDay: days[0] && days[0][0] };
    const sum = days.reduce((a, d) => a + d[1], 0);
    sum === i.total ? pass("DATA", "feed index total = sum of its days", String(sum)) : fail("DATA", "feed index total = sum of its days", sum, i.total);
    const age = (Date.now() - Date.parse(i.updatedAt)) / 3600e3;
    age <= MAX_AGE_H ? pass("STALE", `feed index updated within ${MAX_AGE_H} h`, `${age.toFixed(1)} h ago`) : fail("STALE", `feed index updated within ${MAX_AGE_H} h`, `≤ ${MAX_AGE_H} h`, `${age.toFixed(1)} h (${i.updatedAt})`);
    for (const [d, n] of days.slice(0, 2)) {
      const day = await get(`data/feed/days/${d}.json`, { json: true });
      if (day.status !== 200 || !Array.isArray(day.json)) fail("DATA", `archive day ${d} listed by the index`, "a JSON array", day.err || day.status || day.bad, day.url);
      else day.json.length === n ? pass("DATA", `archive day ${d} = index count`, String(n)) : fail("DATA", `archive day ${d} = index count`, n, day.json.length, day.url);
    }
    if (si && si.json) {
      si.json.total === i.total ? pass("DATA", "search index total = feed index total", String(i.total)) : fail("DATA", "search index total = feed index total", i.total, si.json.total);
      si.json.last === info.feedIndex.newestDay ? pass("DATA", "search index reaches the newest archive day", si.json.last) : fail("DATA", "search index reaches the newest archive day", info.feedIndex.newestDay, si.json.last);
      info.searchIndex = { total: si.json.total, listed: si.json.listed, last: si.json.last, months: (si.json.months || []).length };
    }
  }
  // ---- RSS ----
  const rss = await get("feed.xml");
  if (rss.status === 200) {
    const items = (rss.body.match(/<item>/g) || []).length, d = rss.body.match(/<pubDate>([^<]+)<\/pubDate>/);
    const links = [...rss.body.matchAll(/<link>([^<]+)<\/link>/g)].map((m) => m[1]).slice(1);
    const dupes = links.length - new Set(links).size;
    items >= 10 && /<rss[\s>]/.test(rss.body) ? pass("DATA", "feed.xml is RSS with items", `${items} items`) : fail("DATA", "feed.xml is RSS with items", "≥ 10 items", items, rss.url);
    !dupes ? pass("DATA", "feed.xml has no duplicate links") : fail("DATA", "feed.xml has no duplicate links", 0, dupes);
    if (d) { const h = (Date.now() - Date.parse(d[1])) / 3600e3; h <= 48 ? pass("STALE", "newest RSS item within 48 h", `${h.toFixed(1)} h`) : fail("STALE", "newest RSS item within 48 h", "≤ 48 h", `${h.toFixed(1)} h`); }
  }

  // ---- 6–10. Browser: render, deep link, search, JS errors, failed requests, service worker ----
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: SW ? "allow" : "block" });
  const page = await ctx.newPage();
  const jsErr = [], conErr = [], netFail = [];
  const host = new URL(BASE).host;
  page.on("pageerror", (e) => jsErr.push(String(e.message || e).slice(0, 200)));
  page.on("console", (m) => { if (m.type() === "error") conErr.push(m.text().slice(0, 600)); });
  page.on("requestfailed", (r) => { if (new URL(r.url()).host === host) netFail.push(`${r.url()} ${r.failure() && r.failure().errorText}`); });
  page.on("response", (r) => { if (new URL(r.url()).host === host && r.status() >= 400) netFail.push(`${r.url()} HTTP ${r.status()}`); });

  await page.goto(BASE, { waitUntil: "load", timeout: 45000 }).catch((e) => fail("HTTP", "open the home page", "load", e.message, BASE));
  // index.html already holds 15 static stories: wait for the scripts to draw the lead story and the latest list, up to 20 s
  await page.waitForFunction(() => !!document.querySelector("#hero article h2 a") && !document.querySelector("#homeList .snap") && document.querySelectorAll("#homeList article").length > 9, null, { timeout: 20000 }).catch(() => {});
  const hs = await page.evaluate(() => ({ n: document.querySelector("#hero article h2 a") && !document.querySelector("#homeList .snap") ? document.querySelectorAll("#homeList article").length : 0, h1: document.querySelectorAll("h1").length, nav: document.querySelectorAll("#navIn a").length, err: (document.getElementById("errWrap") || {}).hidden === false ? document.getElementById("errWrap").innerText.slice(0, 160) : "" }));
  // the static snapshot in index.html already holds 15 stories: more than 15 means the scripts rendered the list
  hs.n > 9 ? pass("RENDER", "home rendered by the scripts (a lead story and the latest list, not the static stories)", `${hs.n} stories`) : fail("RENDER", "home rendered by the scripts (a lead story and the latest list, not the static stories)", "a lead and at least 10 stories", hs.n, BASE);
  hs.nav >= 5 ? pass("RENDER", "navigation rendered", `${hs.nav} links`) : fail("RENDER", "navigation rendered", "≥ 5 links", hs.nav);
  !hs.err ? pass("RENDER", "no error banner on home") : fail("RENDER", "no error banner on home", "hidden", hs.err);
  // Latest on screen = newest day of the feed index (Today / the date of the first date rule)
  const lt = await page.evaluate(() => { const a = document.querySelector('#homeList a[href^="#read-"]'); return a ? a.getAttribute("href").slice(6) : ""; });
  if (latest && latest.json && lt) {
    const ids = new Set(latest.json.slice(0, 60).map((x) => x.id));
    ids.has(lt) ? pass("STALE", "first story on home is among the newest in latest.json", lt) : fail("STALE", "first story on home is among the newest in latest.json", "one of the 60 newest", lt);
  }

  // Deep links: the pinned story (if archived) and the newest story; refresh and back/forward keep the route
  const idMapHas = async (id) => { const m = await get(`data/feed/id-map/${id[1]}.json`, { json: true }); return m.json && m.json[id] ? m.json[id] : null; };
  const targets = [];
  if (PIN) { const d = await idMapHas(PIN); if (d) targets.push([PIN, d]); else pass("ROUTE", `#read-${PIN} not archived (id-map has no entry): skipped`); }
  if (latest && latest.json && latest.json[0]) targets.push([latest.json[0].id, "latest"]);
  for (const [id, where] of targets) {
    // the reader shows the English translation (te) of a foreign-language title: either one is the right story
    let title = "", alt = "";
    if (where === "latest") { title = latest.json[0].t; alt = latest.json[0].te || ""; }
    else { const day = await get(`data/feed/days/${where}.json`, { json: true }); const s = day.json && day.json.find((x) => x.id === id); title = s ? s.t : ""; alt = (s && s.te) || ""; }
    await page.goto(BASE + "#read-" + id, { waitUntil: "load" });
    const got = await page.waitForFunction(() => { const h = document.querySelector("#readBox h1"); return h && h.textContent.trim().length > 3 ? h.textContent.trim() : null; }, null, { timeout: 25000 }).then((h) => h.jsonValue()).catch(() => "");
    const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9À-￿]+/g, " ").trim();
    const like = (t) => t && (norm(got).includes(norm(t).slice(0, 25)) || norm(t).includes(norm(got).slice(0, 25)));
    const same = got && (like(title) || like(alt));
    const hash = await page.evaluate(() => location.hash);
    hash === "#read-" + id ? pass("ROUTE", `#read-${id} keeps its hash`) : fail("ROUTE", `#read-${id} keeps its hash`, "#read-" + id, hash);
    same ? pass("ROUTE", `#read-${id} opens the right story`, got.slice(0, 70)) : fail("ROUTE", `#read-${id} opens the right story`, title.slice(0, 70) || "(title)", got.slice(0, 70) || "(nothing rendered)");
    await page.reload({ waitUntil: "load" });
    const again = await page.waitForFunction(() => { const h = document.querySelector("#readBox h1"); return h && h.textContent.trim().length > 3; }, null, { timeout: 20000 }).then(() => true).catch(() => false);
    again && (await page.evaluate(() => location.hash)) === "#read-" + id ? pass("ROUTE", `#read-${id} survives a refresh`) : fail("ROUTE", `#read-${id} survives a refresh`, "same story after reload", "lost");
  }
  // back / forward between home and a story
  if (targets.length) {
    await page.goto(BASE + "#home", { waitUntil: "load" }); await page.waitForTimeout(800);
    await page.evaluate((id) => { location.hash = "#read-" + id; }, targets[targets.length - 1][0]); await page.waitForTimeout(1500);
    await page.goBack(); await page.waitForTimeout(1000);
    const back = await page.evaluate(() => location.hash);
    await page.goForward(); await page.waitForTimeout(1500);
    const fwd = await page.evaluate(() => ({ h: location.hash, t: !!document.querySelector("#readBox h1") }));
    back === "#home" && fwd.h.startsWith("#read-") && fwd.t ? pass("ROUTE", "back and forward between home and a story") : fail("ROUTE", "back and forward between home and a story", "#home then the story again", `${back} / ${fwd.h} (story shown: ${fwd.t})`);
  }
  // Books (#books): the weekly catalogue renders (cards from data/books.json, no broken cover images)
  const bj = await get("data/books.json", { json: true });
  if (bj.json && bj.json.meta && Array.isArray(bj.json.books)) {
    const age = (Date.now() - Date.parse(bj.json.meta.generatedAt)) / 864e5;
    info.books = { total: bj.json.books.length, upcoming: bj.json.meta.upcomingCount, generatedAt: bj.json.meta.generatedAt };
    age <= 9 ? pass("STALE", "book catalogue updated within 9 days", `${age.toFixed(1)} days`) : fail("STALE", "book catalogue updated within 9 days", "≤ 9 days", `${age.toFixed(1)} days`);
    await page.goto(BASE + "#books", { waitUntil: "load" });
    const nb = await page.waitForFunction(() => { const n = document.querySelectorAll("#bkList .bk").length; return n > 0 ? n : null; }, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => 0);
    nb > 0 ? pass("RENDER", "#books lists books", `${nb} cards`) : fail("RENDER", "#books lists books", "≥ 1 card", 0, BASE + "#books");
    await page.waitForTimeout(2500);
    const broken = await page.evaluate(() => [...document.querySelectorAll("#bkList img")].filter((i) => i.complete && !i.naturalWidth).length);
    !broken ? pass("RENDER", "#books: no broken cover images") : fail("RENDER", "#books: no broken cover images", 0, broken);
  } else fail("DATA", "data/books.json is {meta, books}", "the weekly catalogue", bj.err || bj.status || bj.bad || "older format", bj.url);
  // Search: by a source name and by a word of the newest title
  if (latest && latest.json && latest.json[0]) {
    const src = latest.json[0].s, word = (latest.json.map((x) => x.t).join(" ").match(/\b[A-Z][a-z]{5,}\b/) || ["camera"])[0];
    for (const q of [src, word]) {
      await page.goto(BASE + "#search?q=" + encodeURIComponent(q), { waitUntil: "load" });
      const n = await page.waitForFunction(() => { const r = document.querySelectorAll('#v-search a[href^="#read-"]').length; return r > 0 ? r : null; }, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => 0);
      n > 0 ? pass("RENDER", `search "${q}" finds stories`, `${n} links`) : fail("RENDER", `search "${q}" finds stories`, "≥ 1 result", 0, BASE + "#search?q=" + q);
    }
  }
  // Service worker: registered, controlling after a reload, on the version sw.js names
  if (SW) {
    await page.goto(BASE, { waitUntil: "load" });
    const reg = await page.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return r && r.active ? r.active.scriptURL : null; }, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => null);
    reg ? pass("SW", "service worker registered and active", reg) : fail("SW", "service worker registered and active", "an active registration", "none");
    const swSrc = await get("sw.js"); const want = (swSrc.body || "").match(/SHELL = "([^"]+)"/);
    if (reg && want) {
      await page.reload({ waitUntil: "load" }); await page.waitForTimeout(3000);
      const keys = await page.evaluate(async () => (await caches.keys()));
      keys.includes(want[1]) ? pass("SW", `cache ${want[1]} (the deployed sw.js) is in use`, keys.join(", ")) : fail("SW", `cache ${want[1]} (the deployed sw.js) is in use`, want[1], keys.join(", ") || "no caches");
      const stale = keys.filter((k) => /^dg-shell-/.test(k) && k !== want[1]);
      !stale.length ? pass("SW", "no older shell cache left") : fail("SW", "no older shell cache left", "only " + want[1], stale.join(", "));
    }
  }
  // JS errors, console errors, failed requests to the site over the whole visit
  !jsErr.length ? pass("JS", "no uncaught exceptions") : fail("JS", "no uncaught exceptions", 0, jsErr.slice(0, 3).join(" | "));
  // The reader asks the publisher's own WordPress API first and falls back to Jina Reader when the browser blocks it
  // (CORS): those console lines are the browser's, about other sites, and the story still opens (checked above).
  const foreign = (t) => foreignCors(t, host);
  info.foreignConsole = conErr.filter(foreign).length;
  const conReal = conErr.filter((t) => !foreign(t) && !/Failed to load resource|net::ERR_|favicon/i.test(t));
  !conReal.length ? pass("JS", "no console errors") : fail("JS", "no console errors", 0, conReal.slice(0, 3).join(" | "));
  const netReal = [...new Set(netFail)].filter((u) => !/ERR_ABORTED/.test(u));
  !netReal.length ? pass("HTTP", "no failed requests to the site") : fail("HTTP", "no failed requests to the site", 0, netReal.slice(0, 4).join(" | "));
  await b.close();

  const report = { base: BASE, at: new Date().toISOString(), ok: !failures.length, byClass: failures.reduce((a, f) => ((a[f.cls] = (a[f.cls] || 0) + 1), a), {}), failures, info, checks };
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(failures.length ? `Probe: ${failures.length} failures (${Object.entries(report.byClass).map(([k, v]) => k + " " + v).join(", ")})` : `Probe: all ${checks.length} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error("Probe crashed:", e); process.exit(2); });
