// Live award results. During a ceremony (its confirmed dates, from 12 h before the first day to 36 h after the
// last), reads the event's official site (the home page and the results/winners pages it links to) and press
// "winners" articles found through Bing News, and records the winners it can match against the known nominees
// (scripts/lib/live-match.mjs) in data/live.json. Runs in every gather pass; during a ceremony the keepalive
// workflow starts a run every 5 minutes.
//   node scripts/live.mjs            live pass (writes data/live.json)
//   node scripts/live.mjs --eval     replays the matcher on each event's latest edition, whose winners are known,
//                                    and writes data/live-eval.json: an event shows live winners on the site only
//                                    after its replay found winners and none wrong (config/live.json "verified")
//   node scripts/live.mjs --now 2027-03-14T22:00Z   pretend it is that time (testing)
// Winners are only ever taken from the event's own site, or from two different press outlets agreeing. Wikipedia
// is not used here.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pageLines, findWinners } from "./lib/live-match.mjs";
import { parseFeed, bingTarget } from "./lib/feed.mjs";
import { readJSON, writePretty, hostOf, sleep } from "./lib/util.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const EVAL = args.includes("--eval");
const NOW = args.includes("--now") ? Date.parse(args[args.indexOf("--now") + 1]) : Date.now();
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const PRESS = /(^|\.)(deadline\.com|variety\.com|hollywoodreporter\.com|indiewire\.com|screendaily\.com|cineuropa\.org|theguardian\.com|apnews\.com|reuters\.com|bbc\.co\.uk|bbc\.com|nytimes\.com|latimes\.com|thewrap\.com|goldderby\.com|awardsdaily\.com|awardswatch\.com|ew\.com|people\.com|usatoday\.com|cnn\.com|nbcnews\.com|cbsnews\.com|abcnews\.go\.com|lemonde\.fr|lefigaro\.fr|elpais\.com|repubblica\.it|spiegel\.de|screenanarchy\.com|filmneweurope\.com|asianmoviepulse\.com|soompi\.com|koreaherald\.com|japantimes\.co\.jp|scmp\.com|smh\.com\.au|theasc\.com|britishcinematographer\.co\.uk|ifa-awards\.com)$/;
const WINWORD = /winner|winners|wins|won|palmar|laureat|ganador|premiad|vincitor|gewinner|preistrag|results|award/;
const LIMIT = 2_000_000;

async function get(u, ms = 15000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(u, { headers: { "User-Agent": UA, "Accept-Language": "en,fr;q=0.8,*;q=0.5" }, redirect: "follow", signal: ac.signal });
    if (!r.ok) return { ok: false, err: "HTTP " + r.status, url: r.url || u };
    const buf = await r.arrayBuffer();
    return { ok: true, text: new TextDecoder("utf-8").decode(buf.byteLength > LIMIT ? buf.slice(0, LIMIT) : buf), url: r.url || u };
  } catch (e) {
    return { ok: false, err: e.name === "AbortError" ? "timeout" : e.message, url: u };
  } finally { clearTimeout(t); }
}
// Pages that refuse GitHub's servers (HTTP 403 from bot protection) or build their content with JavaScript are read
// again through Jina Reader, which loads them in a real browser and returns the rendered HTML. Free tier: about 20
// requests a minute, so calls are spaced out.
let lastJina = 0;
async function getRendered(u) {
  const direct = await get(u);
  const thin = direct.ok && pageLines(direct.text).length < 40;
  if (direct.ok && !thin) return direct;
  const wait = lastJina + 3500 - Date.now();
  if (wait > 0) await sleep(wait);
  lastJina = Date.now();
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 30000);
  try {
    const r = await fetch("https://r.jina.ai/" + u, { headers: { "X-Return-Format": "html", "X-Timeout": "20" }, signal: ac.signal });
    if (!r.ok) return direct.ok ? direct : { ok: false, err: (direct.err || "") + "; reader HTTP " + r.status, url: u };
    const text = await r.text();
    return { ok: true, text, url: u, via: "reader" };
  } catch (e) {
    return direct.ok ? direct : { ok: false, err: (direct.err || "") + "; reader " + (e.name === "AbortError" ? "timeout" : e.message), url: u };
  } finally { clearTimeout(t); }
}
const site = (h) => h.replace(/^www\./, "").split(".").slice(-2).join(".");

// Links on an official page that lead to results: same site, a winner/award word in the address or the link text
function resultLinks(html, base, year) {
  const out = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u;
    try { u = new URL(m[1], base).href; } catch { continue; }
    if (!/^https?:/.test(u) || site(hostOf(u)) !== site(hostOf(base))) continue;
    const label = (u + " " + m[2].replace(/<[^>]+>/g, " ")).toLowerCase();
    if (!WINWORD.test(label)) continue;
    // results pages first; news, blogs, videos and galleries last
    const score = (label.includes(String(year)) ? 3 : 0) + (/winner|palmar|laureat|results|gewinner|vincitor|ganador|ceremon|nominee/.test(label) ? 3 : 0) - (/news|blog|video|gallery|galerie|photo|press|ticket|shop|donat|member|governor|sci-tech|saa\b|honorary/.test(label) ? 4 : 0);
    if (score > 0) out.push({ u, score });
  }
  const seen = new Set();
  return out.sort((a, b) => b.score - a.score).filter((x) => !seen.has(x.u) && seen.add(x.u)).slice(0, 4).map((x) => x.u);
}

// Press "winners" articles for an edition, through Bing News
async function pressArticles(name, short, year) {
  const key = (short || name).toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  const urls = [], hosts = new Set();
  const items = [];
  let err = "";
  // News search, then the trade papers that publish a full "winners list" for most ceremonies
  for (const q of [`"${short || name}" ${year} winners`, `${short || name} ${year} winners list site:variety.com`, `${short || name} ${year} winners list site:deadline.com`]) {
    const r = await get("https://www.bing.com/news/search?format=rss&q=" + encodeURIComponent(q));
    if (r.ok) items.push(...parseFeed(r.text).items); else err = r.err;
    await sleep(500);
  }
  if (!items.length && err) return { urls: [], err };
  for (const it of items) {
    const u = bingTarget(it.link) || it.link;
    const h = hostOf(u);
    const t = (it.title || "").toLowerCase();
    if (!PRESS.test(h) || hosts.has(site(h))) continue;
    if (!/winner|wins|won|palmar|laureat|ganador|vincitor|gewinner/.test(t) || !key.some((w) => t.includes(w))) continue;
    hosts.add(site(h)); urls.push(u);
    if (urls.length >= 4) break;
  }
  return { urls };
}

// The categories and candidates of an edition: awards ceremonies list every nominee; for festivals, last
// edition's award names with the competition line-up as candidates
function candidates(e) {
  if (!e) return [];
  const grid = (e.cats || []).filter((c) => (c.n || []).length > 1);
  if (grid.length) return e.cats.map((c) => ({ a: c.a, n: c.n.map((x) => ({ t: x.t, who: x.who })) }));
  const films = (e.films || []).map((f) => ({ t: f.t, who: (f.dir || []).join(", ") }));
  if (!films.length) return [];
  // Acting prizes at festivals name the performer, who is not in the line-up: left out rather than guessed
  return (e.cats || []).filter((c) => !/actor|actress|performance|interpret|acteur|actrice|actriz|attore|attrice|darsteller|schauspiel/i.test(c.a)).map((c) => ({ a: c.a, n: films }));
}

async function readEvent(e, year) {
  const cats = candidates(e);
  const sources = [], per = [];
  if (!cats.length) return { sources, winners: {}, note: "nominees not known yet" };
  // Results pages named in config/live.json ("{year}" is the edition year), read first
  for (const tpl of LIVECFG.pages?.[e.id] || []) {
    const u = tpl.replace(/\{year\}/g, year);
    const r = await getRendered(u);
    sources.push({ u, kind: "official", ok: r.ok, err: r.err, via: r.via });
    if (r.ok) per.push({ kind: "official", host: site(hostOf(r.url)), w: findWinners(pageLines(r.text), cats) });
  }
  // Official site
  if (e.site) {
    const home = await getRendered(e.site);
    sources.push({ u: e.site, kind: "official", ok: home.ok, err: home.err, via: home.via });
    if (home.ok) {
      per.push({ kind: "official", host: site(hostOf(home.url)), w: findWinners(pageLines(home.text), cats) });
      for (const u of resultLinks(home.text, home.url, year)) {
        const r = await getRendered(u);
        sources.push({ u, kind: "official", ok: r.ok, err: r.err, via: r.via });
        if (r.ok) per.push({ kind: "official", host: site(hostOf(r.url)), w: findWinners(pageLines(r.text), cats) });
      }
    }
  }
  // Press
  const pr = await pressArticles(e.name, e.short, year);
  if (pr.err) sources.push({ u: "bing news", kind: "press", ok: false, err: pr.err });
  for (const u of pr.urls) {
    const r = await getRendered(u);
    sources.push({ u, kind: "press", ok: r.ok, err: r.err, via: r.via });
    // A "winners list" article from a trade paper counts on its own when the winner is explicitly marked
    if (r.ok) per.push({ kind: "press", host: site(hostOf(r.url)), list: /winner/i.test(u) && /(variety|deadline|hollywoodreporter|indiewire|screendaily)\./.test(hostOf(u)), w: findWinners(pageLines(r.text), cats) });
    await sleep(300);
  }
  // Official result wins; press only when two outlets agree; any disagreement drops the category
  const winners = {};
  for (const c of cats) {
    const off = per.filter((p) => p.kind === "official" && p.w[c.a]).map((p) => p.w[c.a]);
    const press = per.filter((p) => p.kind === "press" && p.w[c.a]);
    const offT = new Set(off.map((x) => x.t));
    if (offT.size === 1) {
      const conflict = press.some((p) => p.w[c.a].t !== off[0].t);
      winners[c.a] = { t: off[0].t, who: off[0].who, by: "official", src: per.filter((p) => p.kind === "official" && p.w[c.a]).map((p) => p.host)[0], conflict: conflict || undefined };
      continue;
    }
    if (offT.size > 1) continue;
    const byT = {};
    press.forEach((p) => (byT[p.w[c.a].t] ||= []).push(p.host));
    const ts = Object.keys(byT);
    if (ts.length !== 1) continue; // outlets disagree: nothing
    const agree = press.filter((p) => p.w[c.a].t === ts[0]);
    const single = agree.length === 1 && agree[0].list && agree[0].w[c.a].how === "marked";
    if (new Set(byT[ts[0]]).size >= 2 || single) {
      const w = agree[0].w[c.a];
      winners[c.a] = { t: w.t, who: w.who, by: "press", src: [...new Set(byT[ts[0]])].join(", ") };
    }
  }
  return { sources, winners };
}

const LIVECFG = await readJSON(path.join(ROOT, "config", "live.json"), { verified: {}, pages: {} });
const fest = await readJSON(path.join(ROOT, "data", "festivals.json"), null);
if (!fest || !Array.isArray(fest.festivals)) { console.log("Live: no festivals.json, nothing to do."); process.exit(0); }
const byId = Object.fromEntries(fest.festivals.map((e) => [e.id, e]));

if (EVAL) {
  // Replay on the latest edition of every event whose winners are known
  const report = { at: new Date().toISOString(), events: {} };
  for (const e of fest.festivals) {
    const truth = {};
    (e.cats || []).forEach((c) => { const w = (c.n || []).filter((x) => x.w); if (w.length === 1) truth[c.a] = w[0].t; });
    if (!Object.keys(truth).length) continue;
    const r = await readEvent(e, e.year);
    let correct = 0, wrong = 0;
    const wrongs = [];
    for (const [a, w] of Object.entries(r.winners)) {
      if (!(a in truth)) continue;
      if (truth[a] === w.t) correct++; else { wrong++; wrongs.push(`${a}: got ${w.t}, was ${truth[a]}`); }
    }
    report.events[e.id] = { year: e.year, categories: Object.keys(truth).length, correct, wrong, missed: Object.keys(truth).length - correct - wrong, wrongs, sources: r.sources.map((s) => `${s.kind} ${s.ok ? "ok" : s.err}${s.via ? " (" + s.via + ")" : ""} ${s.u}`) };
    console.log(`${e.id} ${e.year}: ${correct} correct, ${wrong} wrong of ${Object.keys(truth).length} (${r.sources.filter((s) => s.ok).length}/${r.sources.length} sources)`);
  }
  await writePretty(path.join(ROOT, "data", "live-eval.json"), report);
  process.exit(0);
}

// Live pass
const cfg = LIVECFG;
const prev = await readJSON(path.join(ROOT, "data", "live.json"), { events: [] });
const prevBy = Object.fromEntries((prev.events || []).map((x) => [x.id + ":" + x.year, x]));
const H = 36e5;
const events = [];
for (const u of fest.upcoming || []) {
  if (!["confirmed"].includes(u.dates) || !u.start) continue; // estimated dates never open a live window
  const s = Date.parse(u.start + "T00:00:00Z") - 12 * H, end = Date.parse((u.end || u.start) + "T23:59:59Z") + 36 * H;
  if (NOW < s - 7 * 24 * H || NOW > end) continue; // keep a week of "coming up" notice
  const e = byId[u.id];
  const sameEdition = e && +e.year === +u.year;
  const ev = { id: u.id, name: u.name, year: u.year, start: u.start, end: u.end || u.start, official: u.site || e?.site || "", state: NOW < s ? "soon" : "live", trusted: !!cfg.verified?.[u.id], winners: {}, sources: [] };
  const old = prevBy[u.id + ":" + u.year];
  if (old) ev.winners = old.winners || {};
  if (ev.state === "live") {
    if (!sameEdition) ev.note = "nominees not known yet";
    else {
      const r = await readEvent(e, u.year);
      ev.sources = r.sources.map((x) => ({ u: x.u, kind: x.kind, ok: x.ok }));
      const stamp = new Date().toISOString();
      for (const [a, w] of Object.entries(r.winners)) if (!ev.winners[a] || ev.winners[a].t !== w.t) ev.winners[a] = { ...w, at: stamp };
      if (r.note) ev.note = r.note;
    }
  }
  events.push(ev);
}
const out = { v: 1, updatedAt: new Date(NOW).toISOString(), live: events.some((x) => x.state === "live"), events };
const file = path.join(ROOT, "data", "live.json");
const before = await fs.readFile(file, "utf8").catch(() => "");
const strip = (s) => s.replace(/"updatedAt":\s*"[^"]*"/, "");
// Only rewritten when something besides the time changed, so a quiet pass does not republish the site
if (!before || strip(before) !== strip(JSON.stringify(out, null, 1) + "\n")) await writePretty(file, out);
console.log(`Live: ${events.length} events in or near their window, ${events.filter((x) => x.state === "live").length} live, ${events.reduce((n, x) => n + Object.keys(x.winners).length, 0)} winners recorded.`);
