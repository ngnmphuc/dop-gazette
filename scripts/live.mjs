// Collect public results from the official site, trade RSS and Bing News.
// The quick watcher reuses saved URLs and avoids rendered-page fallbacks.
// The normal gather also imports its snapshot. Only confirmed winners are
// applied to nominee cards. One marked press report remains provisional.
//   node scripts/live.mjs            live pass (writes data/live.json)
//   node scripts/live.mjs --eval     replays the matcher on each event's latest edition, whose winners are known,
//                                    and writes data/live-eval.json: an event shows live winners on the site only
//                                    after its replay found winners and none wrong (config/live.json "verified")
//   node scripts/live.mjs --now 2027-03-14T22:00Z   pretend it is that time (testing)
// Winners are only ever taken from the event's own site, or from two different press outlets agreeing. Wikipedia
// is not used here.
import { decide, reconcile, nsfc, nsfcPosts } from "./lib/live-results.mjs";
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
  const direct = await get(u, fast ? 6500 : 15000);
  if (fast) return direct;
  const thin = direct.ok && pageLines(direct.text).length < 40;
  if (direct.ok && !thin) return direct;
  const slot = Math.max(lastJina + 3500, Date.now());
  lastJina = slot;
  const wait = slot - Date.now();
  if (wait > 0) await sleep(wait);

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
const site = h => h.split(".").slice(/\.(co\.uk|com\.au|co\.jp)$/.test(h) ? -3 : -2).join(".");
const fast = process.env.LIVE_FAST === "1";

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
  const key = (short || name).toLowerCase().split(/\s+/).filter(w => w.length > 2 && !/^(awards?|film|the|festival)$/.test(w));
  const urls = [], hosts = new Set();
  const items = [];
  let err = "";
  const queries = [`"${short || name}" ${year} winners`];
  if (!fast) queries.push(...["variety.com","deadline.com"].map(h=>`${short || name} ${year} winners list site:${h}`));
  const feeds = ["https://variety.com/feed/","https://deadline.com/feed/","https://www.hollywoodreporter.com/feed/",
    ...queries.map(q=>"https://www.bing.com/news/search?format=rss&q="+encodeURIComponent(q))];
  const responses = await Promise.all(feeds.map(u=>get(u,fast?6500:12000)));
  for (const r of responses) {
    if (r.ok) items.push(...parseFeed(r.text).items); else err = r.err;
  }
  if (!items.length && err) return { urls: [], err };
  for (const it of items) {
    const u = bingTarget(it.link) || it.link;
    const h = hostOf(u);
    const t = (it.title || "").toLowerCase();
    if (!PRESS.test(h) || hosts.has(site(h)) || !/^https:\/\//i.test(u)) continue;
    if (!t.includes(String(year)) && !u.includes("/"+year+"/") && !u.includes("-"+year+"-")) continue;
    if (/prediction|odds|who should|forecast/.test(t)) continue;
    if (!/winner|wins|won|palmar|laureat|ganador|vincitor|gewinner/.test(t) || (!key.length || !key.every(w => t.includes(w)))) continue;
    hosts.add(site(h)); urls.push(u);
    if (urls.length >= 4) break;
  }
  return { urls };
}

// The categories and candidates of an edition: awards ceremonies list every nominee; for festivals, last
// edition's award names with the competition line-up as candidates
function candidates(e) {
  if (!e) return [];
  const grid = (e.cats || []).filter(c => (c.n || []).length > 1 && !["shortlist","longlist"].includes(c.stage));
  if (grid.length) return grid.map((c) => ({ a: c.a, n: c.n.map((x) => ({ t: x.t, who: x.who })) }));
  const films = (e.films || []).map((f) => ({ t: f.t, who: (f.dir || []).join(", ") }));
  if (!films.length) return [];
  // Acting prizes at festivals name the performer, who is not in the line-up: left out rather than guessed
  return (e.cats || []).filter((c) => !/actor|actress|performance|interpret|acteur|actrice|actriz|attore|attrice|darsteller|schauspiel/i.test(c.a)).map((c) => ({ a: c.a, n: films }));
}

async function readEvent(e, year, old) {
  const cats = candidates(e);
  const sources = [], per = [];
  if (!cats.length) return { sources, winners: {}, note: "nominees not known yet" };
  const seen = new Set();
  async function scan(u, kind) {
    if (seen.has(u)) return;
    seen.add(u);
    const r = await getRendered(u);
    const h = hostOf(r.url);
    const ok = !!(r.ok && h && (kind === "official" ? site(h) === site(hostOf(u)) : PRESS.test(h)));
    sources.push({u, kind, ok, err:r.err});
    if (!ok) return;
    const w = findWinners(pageLines(r.text), cats);
    // Generic homepages and nomination stories need an explicit winner marker.
    for (const [a,v] of Object.entries(w)) {
      if (v.how !== "marked" && (kind === "press" || !/winner|palmar|results|gewinner/i.test(u))) delete w[a];
    }
    per.push({kind,host:site(h),url:u,w});
    return r;
  }
  const direct = (LIVECFG.pages?.[e.id] || []).map(t=>t.replace(/\{year\}/g,year));
  const pinned = (old?.sources || []).filter(x=>x.kind==="press" && x.ok && PRESS.test(hostOf(x.u)) && /^https:\/\//.test(x.u)).map(x=>x.u);
  const search = fast && pinned.length >= 2 && new Date(NOW).getUTCMinutes()%5 ? {urls:[]} : pressArticles(e.name,e.short,year);
  const official = (async()=>{
    if (!e.site) return;
    const home = await scan(e.site,"official");
    if (home) await Promise.all(resultLinks(home.text,home.url,year).filter(u=>!(/20\d\d/.test(u) && !u.includes(String(year)))).map(u=>scan(u,"official")));
  })();
  const pr = await search;
  if (pr.err) sources.push({u:"press feeds", kind:"press", ok:false, err:pr.err});
  const urls = [...new Set([...pr.urls,...pinned])].slice(0,6);
  await Promise.all([official,...direct.map(u=>scan(u,"official")),...urls.map(u=>scan(u,"press"))]);
  per.sort((a,b)=>a.url.localeCompare(b.url));
  sources.sort((a,b)=>a.u.localeCompare(b.u));
  return {sources,...decide(cats,per)};
}

const LIVECFG = await readJSON(path.join(ROOT, "config", "live.json"), { verified: {}, pages: {} });
const fest = await readJSON(path.join(ROOT, "data", "festivals.json"), null);
if (!fest || !Array.isArray(fest.festivals)) { console.log("Live: no festivals.json, nothing to do."); process.exit(0); }
const times = (await readJSON(path.join(ROOT,"data","event-times.json"),{})).items || {};
const byId = Object.fromEntries([...(fest.announced || []),...fest.festivals].map(e=>[e.id+":"+e.year,e]));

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
let prev = await readJSON(path.join(ROOT, "data", "live.json"), { events: [] });
const quick = await readJSON(path.join(ROOT,"data","live-fast.json"),null);
if (quick && Date.parse(quick.updatedAt) > (Date.parse(prev.updatedAt)||0)) prev = quick;
const prevBy = Object.fromEntries((prev.events || []).map((x) => [x.id + ":" + x.year, x]));
const H = 36e5;
const events = [];
for (const u of fest.upcoming || []) {
  if (!["confirmed"].includes(u.dates) || !u.start) continue; // estimated dates never open a live window
  const at = Date.parse(times[u.id+"-"+u.year]?.at);
  const s = Number.isFinite(at) ? at : Date.parse(u.start + "T00:00:00Z") - 12 * H, end = Number.isFinite(at) ? at + 8*H : Date.parse((u.end || u.start) + "T23:59:59Z") + 36 * H;
  if (NOW < s - 7 * 24 * H || NOW > end) continue; // keep a week of "coming up" notice
  const e = byId[u.id+":"+u.year];
  const sameEdition = e && +e.year === +u.year;
  const ev = { id: u.id, name: u.name, year: u.year, start: u.start, end: u.end || u.start, official: u.site || e?.site || "", state: NOW < s ? "soon" : "live", trusted: !!cfg.verified?.[u.id], winners: {}, sources: [] };
  const old = prevBy[u.id + ":" + u.year];
  if (Number.isFinite(at)) ev.startsAt = new Date(at).toISOString();
  if (old && ev.state === "live") {
    ev.winners = Object.fromEntries(Object.entries(old.winners || {}).filter(([,w]) =>
      w.by === "official" || (w.by === "press" && new Set((w.src || "").split(", ")).size >= 2)));
  }
  if (ev.state === "live") {
    if (u.id === "nsfc") {
      const url = "https://nationalsocietyoffilmcritics.com/";
      const r = await get(url,8000);
      const ok = r.ok && hostOf(r.url)===hostOf(url) && /<article|id=["']post-/.test(r.text);
      ev.sources = [{u:url,kind:"official",ok:!!ok}];
      let winners = ok ? nsfc(r.text,u.year) : {};
      if (!ok) {
        const api = "https://public-api.wordpress.com/rest/v1.1/sites/nationalsocietyoffilmcritics.com/posts/";
        const mirror = await get(api,8000);
        let usable = false;
        if (mirror.ok && hostOf(mirror.url)===hostOf(api)) {
          try { usable = JSON.parse(mirror.text).posts.some(p=>hostOf(p.URL)==="nationalsocietyoffilmcritics.com"); } catch {}
          if (usable) winners = nsfcPosts(mirror.text,u.year);
        }
        ev.sources.push({u:api,kind:"official",ok:usable});
        if (!usable) ev.note = "source unavailable";
      }
      Object.assign(ev,reconcile(ev,{winners},new Date(NOW).toISOString()));
    } else if (!sameEdition || ["shortlist","longlist"].includes(e.nominationStage)) ev.note = "nominees not known yet";
    else {
      const r = await readEvent(e, u.year, old);
      ev.sources = r.sources.map((x) => ({ u: x.u, kind: x.kind, ok: x.ok }));
      Object.assign(ev,reconcile(ev,r,new Date(NOW).toISOString()));
      if (r.note) ev.note = r.note;
    }
  }
  events.push(ev);
}
const out = { v: 2, updatedAt: new Date(NOW).toISOString(), live: events.some((x) => x.state === "live"), events };
const file = path.join(ROOT, "data", "live.json");
const before = await fs.readFile(file, "utf8").catch(() => "");
const strip = (s) => s.replace(/"updatedAt":\s*"[^"]*"/, "");
// Only rewritten when something besides the time changed, so a quiet pass does not republish the site
if (!before || strip(before) !== strip(JSON.stringify(out, null, 1) + "\n")) await writePretty(file, out);
console.log(`Live: ${events.length} events in or near their window, ${events.filter((x) => x.state === "live").length} live, ${events.reduce((n, x) => n + Object.keys(x.winners).length, 0)} winners recorded.`);
