// Production check: opens the live site in a real browser after a deploy and fails (exit 1) when it does not work
// for readers. Run in CI after GitHub Pages serves the new version:
//   node tests/live.cjs https://ngnmphuc.github.io/dop-gazette/
// Checks: data files answer 200 with valid JSON; Latest, Watchlist (names, not "0" or an error), Search, Archive,
// a story by id, Festivals & Awards and Sources render; no "could not be loaded" message; no JavaScript error and
// no failed request to the site; the phone layout does not scroll sideways.
const { chromium } = require("playwright");
const BASE = (process.argv[2] || "https://ngnmphuc.github.io/dop-gazette/").replace(/\/?$/, "/");
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); console.log((ok ? "  ok   " : "  FAIL ") + msg); };
(async () => {
  const b = await chromium.launch();
  try {
    // 1. Data files
    for (const f of ["feed/index.json", "feed/latest.json", "watchlist.json", "festivals.json", "film/latest.json", "feed/search/index.json", "feed/dop-stats.json", "feed/state.json"]) {
      // GitHub Pages answers a short-lived 5xx now and then: up to 3 tries before it counts as a failure
      let r;
      for (let i = 0; i < 3; i++) {
        r = await fetch(BASE + "data/" + f + "?t=" + Date.now()).catch((e) => ({ ok: false, status: e.message }));
        if (r.ok || (typeof r.status === "number" && r.status < 500)) break;
        await new Promise((res) => setTimeout(res, 5000));
      }
      let ok = r.ok, note = String(r.status);
      if (ok) { try { await r.json(); } catch { ok = false; note += " invalid JSON"; } }
      check(ok, `data/${f}: ${note}`);
    }
    const idx = await (await fetch(BASE + "data/feed/index.json?t=" + Date.now())).json();
    const ageH = (Date.now() - Date.parse(idx.updatedAt)) / 36e5;
    check(ageH < 6, `latest gather ${idx.updatedAt} (${ageH.toFixed(1)} h ago)`);
    // 2. Pages
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage(); const errs = [], badReq = [];
    const host = new URL(BASE).host;
    p.on("pageerror", (e) => errs.push(String(e)));
    p.on("response", (r) => { const u = new URL(r.url()); if (u.host === host && r.status() >= 400) badReq.push(r.status() + " " + u.pathname); });
    const go = async (h, w = 2500) => { await p.goto(BASE + "#" + h); await p.waitForTimeout(w); };
    const errShown = () => p.evaluate(() => [...document.querySelectorAll(".lerr, #errWrap")].some((e) => !e.hidden && e.getClientRects().length));
    await go("home-cinematography", 4000);
    const n = await p.evaluate(() => document.querySelectorAll("#listBody .it").length);
    check(n > 10 && !(await errShown()), `All stories lists ${n} stories`);
    await go("watchlist");
    const wl = await p.evaluate(() => ({ c: document.getElementById("watchCount").textContent, rows: document.querySelectorAll("#watchBody tr td a").length, scope: document.getElementById("wlScope").getAttribute("data-scope") }));
    check(+wl.c > 0 && wl.rows > 0 && !(await errShown()), `Watchlist: ${wl.c} names, ${wl.rows} rows, counts ${wl.scope}`);
    await go("archive");
    check(await p.evaluate(() => document.querySelectorAll("#archiveList details").length > 0) && !(await errShown()), "Archive lists days");
    const word = await p.evaluate(() => ((document.querySelector("#archiveList .it h3 a") || {}).textContent || "").match(/[A-Za-z]{6,}/)?.[0] || "cinematographer");
    await go("search", 3000); await p.fill("#sq", word); await p.waitForTimeout(2500);
    const sx = await p.evaluate(() => ({ n: document.querySelectorAll("#searchBody .it").length, note: document.getElementById("searchNote").textContent }));
    check(sx.n > 0 && /Searched all/.test(sx.note), `Search “${word}”: ${sx.n} results · ${sx.note.slice(0, 70)}`);
    const id = await p.evaluate(() => { const a = document.querySelector('#searchBody a[href^="#read-"]'); return a ? a.getAttribute("href").slice(6) : ""; });
    await go("read-" + id, 3000);
    check(await p.evaluate(() => !!document.querySelector("#readBox h1") && !/not found/i.test(document.querySelector("#readBox h1").textContent)), `story ${id} opens by id`);
    await go("festivals");
    check(await p.evaluate(() => document.querySelectorAll("#festGrid .fcard").length > 0) && !(await errShown()), "Festivals & Awards lists line-ups");
    await go("sources", 3500);
    check(await p.evaluate(() => document.querySelectorAll("#gsBody tr td a").length > 0) && !(await errShown()), "Sources lists the sources");
    for (const r of ["home", "films", "home-tech", "videos", "podcasts", "home-reviews"]) { await go(r, 2000); check(!(await errShown()), `#${r} loads without an error message`); }
    check(errs.length === 0, "no JavaScript errors" + (errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""));
    check(badReq.length === 0, "no failed requests to the site" + (badReq.length ? ": " + [...new Set(badReq)].slice(0, 5).join(", ") : ""));
    // 3. Phone
    const m = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })).newPage();
    for (const r of ["home", "watchlist", "festivals", "search"]) {
      await m.goto(BASE + "#" + r); await m.waitForTimeout(2000);
      const w = await m.evaluate(() => document.documentElement.scrollWidth);
      check(w <= 392, `phone #${r}: no sideways scroll (${w}px)`);
    }
  } catch (e) { fails.push("live check crashed: " + e.message); console.log(e); }
  await b.close();
  console.log(fails.length ? `Live check: ${fails.length} failures` : "Live check: all passed");
  process.exit(fails.length ? 1 : 0);
})();
