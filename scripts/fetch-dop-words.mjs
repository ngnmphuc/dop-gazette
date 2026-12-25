#!/usr/bin/env node
// In their own words, of any year (24 Dec 2026): data/dop-words.json, shown only on a cinematographer's page
// (js/dop.js), and at the foot of Videos and Podcasts ("From the archive"). These are not news: they never enter the
// feed, Home, or the newest rows of any page.
// Sources, all public and free: Apple Podcasts' search, Google News search (without a date limit, and once for the
// years before 2022), the search of trade magazines that offer the WordPress interface and allow it in robots.txt, and
// the references of the English Wikipedia article. An item found once stays; a source that is down removes nothing.
// Past films too (25 Dec 2026): each name is also searched together with its films, a few in each run (WORDS_FILMS,
// default 3), the newest first, so that what was said about earlier films is found; the page groups the archive by film.
// Videos (25 Dec 2026): the most watched videos of every YouTube channel in config/gather.json (YouTube's own RSS of a
// channel's popular uploads, so years back), and Google News search limited to youtube.com. A video found through Google
// is asked for at YouTube (oEmbed): one that is gone, private or not about the name is dropped.
// The Gazette's own stories (25 Dec 2026): interviews, videos and podcasts gathered in the feed that name a Watchlist
// cinematographer in the title are kept here for good, so they pass from "New" to the archive when they leave the feed.
// Each run takes the names in the news this week first (at most once in three days each), then the names never searched,
// then the ones searched longest ago (WORDS_LIMIT, default 60).
import fs from "node:fs";
import { hostOf, sleep, slug } from "./lib/util.mjs";
import { parseFeed } from "./lib/feed.mjs";
import { canon, episode, guestDop, readItems } from "./lib/podfeed.mjs";
import { cleanTitle, isVideoOf, isWords, kindOf, mergeWords, nextFilms, ownItem, wikiRefs } from "./lib/dop-words.mjs";

const OUT = process.env.WORDS_OUT || "data/dop-words.json", LIMIT = +(process.env.WORDS_LIMIT || 60), NOW = new Date().toISOString().slice(0, 10);
const STOP = Date.now() + +(process.env.WORDS_MINUTES || 60) * 60000, GAP = +(process.env.WORDS_GAP || 1500), FILMS = +(process.env.WORDS_FILMS || 3);
const UA = "DoPGazette/1.0 (+https://github.com/ngnmphuc/dop-gazette)";
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const log = (s) => console.log(s);
async function get(url, json, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { "User-Agent": UA, "Accept-Language": "en", ...(opt.headers || {}) }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return json ? r.json() : r.text();
}
// A source that fails five times in a row is left alone for the rest of the run
const SRC = {};
async function ask(id, fn) {
  const s = (SRC[id] ||= { ok: 0, bad: 0, row: 0, found: 0, err: "" });
  if (s.row >= 5) return [];
  try { const L = await fn(); s.ok++; s.row = 0; return L; } catch (e) { s.bad++; s.row++; s.err = e.message; return []; }
}
const day = (d) => { const t = Date.parse(d || ""); return Number.isFinite(t) && t < Date.now() + 864e5 ? new Date(t).toISOString().slice(0, 10) : ""; };

async function podcasts(name) {
  const j = await get("https://itunes.apple.com/search?media=podcast&entity=podcastEpisode&limit=50&country=us&term=" + encodeURIComponent(name + " cinematographer"), true);
  return (j.results || []).map((x) => ({ t: cleanTitle(x.trackName), u: String(x.trackViewUrl || "").split("&uo=")[0], s: x.collectionName || "", k: "Podcast", p: day(x.releaseDate), x: x.description || x.shortDescription || "" }));
}
async function gnews(name, extra) {
  const q = `"${name}" cinematographer (interview OR conversation OR "behind the scenes" OR masterclass OR podcast OR "on shooting" OR explains OR discusses)${extra}`;
  const b = await get("https://news.google.com/rss/search?q=" + encodeURIComponent(q) + "&hl=en-US&gl=US&ceid=US:en");
  if (!/<rss|<feed/.test(b)) throw new Error("no RSS");
  return parseFeed(b).items.map((x) => ({ t: cleanTitle(x.title, x.source), u: x.link, s: x.source || hostOf(x.sourceUrl || ""), h: hostOf(x.sourceUrl || ""), p: day(x.pub), g: 1 }));
}
async function gfilm(name, film) {
  const b = await get("https://news.google.com/rss/search?q=" + encodeURIComponent(`"${name}" "${film}" (interview OR cinematography OR cinematographer OR podcast OR "behind the scenes" OR shooting)`) + "&hl=en-US&gl=US&ceid=US:en");
  if (!/<rss|<feed/.test(b)) throw new Error("no RSS");
  return parseFeed(b).items.map((x) => ({ t: cleanTitle(x.title, x.source), u: x.link, s: x.source || hostOf(x.sourceUrl || ""), h: hostOf(x.sourceUrl || ""), p: day(x.pub), g: 1, film }));
}
const SITES = ["britishcinematographer.co.uk", "www.cinematography.world", "filmmakermagazine.com", "www.motionpictures.org", "thefilmstage.com", "moveablefest.com", "ymcinema.com", "www.cined.com", "postperspective.com", "www.awardsdaily.com", "www.indiewire.com", "www.goldderby.com"];
const SITE_NAME = { "britishcinematographer.co.uk": "British Cinematographer", "www.cinematography.world": "Cinematography World", "filmmakermagazine.com": "Filmmaker Magazine", "www.motionpictures.org": "The Credits (MPA)", "thefilmstage.com": "The Film Stage", "moveablefest.com": "The Moveable Fest", "ymcinema.com": "Y.M.Cinema Magazine", "www.cined.com": "CineD", "postperspective.com": "postPerspective", "www.awardsdaily.com": "Awards Daily", "www.indiewire.com": "IndieWire", "www.goldderby.com": "Gold Derby" };
// robots.txt: the rules for every robot, longest match first
const allowed = {};
async function mayRead(host) {
  if (host in allowed) return allowed[host];
  let ok = true;
  try {
    const t = await get(`https://${host}/robots.txt`), P = "/wp-json/wp/v2/posts?search=a";
    let on = false, best = ["", true], inRules = false;
    for (const l of t.split(/\r?\n/)) {
      const m = /^\s*(user-agent|allow|disallow)\s*:\s*(.*?)\s*(?:#.*)?$/i.exec(l); if (!m) continue;
      const k = m[1].toLowerCase();
      if (k === "user-agent") { if (inRules) { on = false; inRules = false; } if (m[2] === "*") on = true; continue; }
      inRules = true;
      if (!on || !m[2]) continue;
      const re = new RegExp("^" + m[2].replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$$/, "$"));
      if (re.test(P) && m[2].length >= best[0].length) best = [m[2], k === "allow"];
    }
    ok = best[1];
  } catch (e) { ok = /HTTP 404/.test(e.message); }
  return (allowed[host] = ok);
}
async function site(host, name) {
  if (!(await mayRead(host))) throw new Error("not allowed by robots.txt");
  const j = await get(`https://${host}/wp-json/wp/v2/posts?per_page=20&_fields=title,link,date,excerpt&search=${encodeURIComponent('"' + name + '"')}`, true);
  if (!Array.isArray(j)) throw new Error("no list");
  return j.map((x) => ({ t: cleanTitle(x.title?.rendered), u: x.link, s: SITE_NAME[host], h: host.replace(/^www\./, ""), p: day(x.date), x: cleanTitle(x.excerpt?.rendered) }));
}
async function wikipedia(name) {
  const j = await get("https://en.wikipedia.org/w/api.php?" + new URLSearchParams({ action: "query", format: "json", formatversion: "2", redirects: "1", prop: "revisions", rvprop: "content", rvslots: "main", titles: name }), true);
  const wt = j.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content || "";
  return /cinematographer|director of photography/i.test(wt.slice(0, 4000)) ? wikiRefs(wt) : [];
}
// A Google News address becomes the publisher's own (the way news.google.com itself opens it)
async function publisher(link) {
  const id = String(link).split("?")[0].split("/").pop();
  const page = await get("https://news.google.com/articles/" + id + "?hl=en-US&gl=US&ceid=US:en", false, { headers: { Cookie: "CONSENT=YES+cb; SOCS=CAI" } });
  const sg = (page.match(/data-n-a-sg="([^"]+)"/) || [])[1], at = (page.match(/data-n-a-ts="([^"]+)"/) || [])[1];
  if (!sg || !at) throw new Error("no signature");
  const req = [[["Fbv4je", JSON.stringify(["garturlreq", [["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], id, Number(at), sg]), null, "generic"]]];
  const b = await get("https://news.google.com/_/DotsSplashUi/data/batchexecute", false, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", Referer: "https://news.google.com/" }, body: "f.req=" + encodeURIComponent(JSON.stringify(req)) });
  const u = JSON.parse(JSON.parse(b.split("\n\n")[1])[0][2])[1];
  if (!/^https?:\/\//.test(u || "") || /(?:^|\.)google\.com$/.test(hostOf(u))) throw new Error("no address");
  return u;
}

// Two shows of general film talk with cinematographers among their guests, read whole (every episode since the start) as a
// stream (lib/podfeed.mjs). Only an episode that presents a cinematographer of the Watchlist, by full name, as a guest.
// Episodes of a show read to its end: what an earlier, looser rule kept from it and the present one refuses goes
const READ = new Map();
const SHOWS = [["The Next Best Picture Podcast", "https://rss.art19.com/the-next-best-picture-podcast"], ["The Big Picture", "https://feeds.megaphone.fm/the-big-picture"]];
async function show(title, url, people) {
  const t0 = Date.now(), r = await fetch(process.env.WORDS_SHOW_BASE ? process.env.WORDS_SHOW_BASE + encodeURIComponent(title) : url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(300000) });
  if (!r.ok || !r.body) throw new Error("HTTP " + r.status);
  const out = {}, seen = new Set(), all = new Set(); let hits = 0;
  const st = await readItems(r.body, (b) => {
    const e = episode(b), id = e.guid || e.u || e.au;
    if (!e.t || seen.has(id)) return;
    seen.add(id);
    let hit = 0; [e.u, e.au].filter(Boolean).forEach((x) => all.add(canon(x)));
    for (const p of people) if (guestDop(e, p.name)) { (out[p.k] ||= []).push({ t: cleanTitle(e.t), u: e.u || e.au, au: e.au, s: title, k: "Podcast", p: e.p }); hit = 1; }
    hits += hit;
  });
  if (!st.items) throw new Error("no episodes");
  log(`  ${title}: ${st.items} episodes, ${(st.bytes / 1e6).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(1)} s, at most ${(st.peak / 1e6).toFixed(2)} MB held${st.cut ? ", cut at " + st.cut : ""}; ${hits} with a Watchlist cinematographer, ${Object.keys(out).length} names`);
  if (!st.cut) READ.set(title, all);
  return out;
}

async function gvideo(name) {
  const b = await get("https://news.google.com/rss/search?q=" + encodeURIComponent(`"${name}" cinematographer site:youtube.com`) + "&hl=en-US&gl=US&ceid=US:en");
  if (!/<rss|<feed/.test(b)) throw new Error("no RSS");
  return parseFeed(b).items.map((x) => ({ t: cleanTitle(x.title, x.source), u: x.link, s: "YouTube", k: "Video", p: day(x.pub), g: 1 }));
}
async function popular(channel, list) {
  const b = await get("https://www.youtube.com/feeds/videos.xml?playlist_id=" + list + channel.slice(2)), f = parseFeed(b);
  const by = cleanTitle((/<author>\s*<name>([^<]+)</.exec(b) || [])[1]);
  return f.items.map((x) => ({ t: cleanTitle(x.title), u: x.link, s: by || "YouTube", k: "Video", p: day(x.pub) }));
}

const names = (read("data/watchlist.json", { names: [] }).names || []).filter((x) => x && x.name && x.name.trim().includes(" "));
const prev = read(OUT, { people: {} }), people = prev.people || {};
const aw = (x) => (x.aw || []).some((a) => a.to >= NOW) ? 0 : 1;
// What the feed has now and in its last days
const list = (f) => { const d = read(f, []); return Array.isArray(d) ? d : d.items || []; };
const FEED = [...list("data/feed/latest.json"), ...(fs.existsSync("data/feed/days") ? fs.readdirSync("data/feed/days").sort().slice(-31).flatMap((f) => list("data/feed/days/" + f)) : [])];
const WEEK = new Date(Date.now() - 7 * 864e5).toISOString(), D3 = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), HOT = new Set();
let own = 0;
for (const x of FEED) for (const n of x.n || []) {
  const k = slug(n); if (!names.some((y) => slug(y.name) === k)) continue;
  if (String(x.p || x.at) > WEEK) HOT.add(k);
  const y = ownItem(x, n); if (!y) continue;
  const p = (people[k] ||= { c: "", w: [] }), n0 = p.w.length; p.w = mergeWords(p.w, [y], 240, NOW); own += Math.max(0, p.w.length - n0);
}
// The videos, interviews and features checked for the Techniques page (data/techniques.json)
let tqN = 0;
for (const f of read("data/techniques.json", { films: [] }).films || []) {
  const k = slug(f.dop || ""); if (!names.some((y) => slug(y.name) === k)) continue;
  const L = (f.more || []).map((x) => ({ t: x.t, u: x.u, s: x.s, k: x.k, p: x.p || "", f: f.t }));
  const p = (people[k] ||= { c: "", w: [] }), n0 = p.w.length; p.w = mergeWords(p.w, L, 240, NOW); tqN += Math.max(0, p.w.length - n0);
}
log(`Techniques: ${tqN} pieces added`);
log(`The feed's own: ${FEED.length} stories read, ${own} kept; ${HOT.size} names in the news this week`);
const hot = (k) => HOT.has(k) && String(people[k]?.c || "") < D3 ? 0 : 1;
const todo = names.map((x) => ({ x, k: slug(x.name) })).sort((a, b) => hot(a.k) - hot(b.k) || String(people[a.k]?.c || "").localeCompare(String(people[b.k]?.c || "")) || aw(a.x) - aw(b.x)).slice(0, LIMIT);
const PROFILES = read("data/dop-profiles.json", {}).profiles || {};
let done = 0, added = 0, asked = 0;
const SHOWN = {};
for (const [t, u] of SHOWS) {
  const o = await ask(t, async () => [await show(t, u, names.map((x) => ({ name: x.name, k: slug(x.name) })))]);
  for (const [k, L] of Object.entries(o[0] || {})) { SRC[t].found += L.length; (SHOWN[k] ||= []).push(...L); }
}
// 1. The channels' most watched videos
const CHANNELS = (read("config/gather.json", {}).youtube || []).filter((c) => /^UC[\w-]{22}$/.test(c.channelId || "") && c.film !== false);
const VIDS = {}; let seenV = 0;
for (const c of CHANNELS) for (const list of ["PU", "UULP"]) {
  if (SRC["YouTube channels"]?.row >= 5) break;
  const L = await ask("YouTube channels", () => popular(c.channelId, list)), trade = c.core || c.filter === "all";
  seenV += L.length;
  for (const y of L) if (!/\/shorts\//.test(y.u)) for (const n of names) if (isVideoOf(y.t, n.name, trade)) { (VIDS[slug(n.name)] ||= []).push(y); SRC["YouTube channels"].found++; }
  await sleep(300);
}
// 2. Google's index of YouTube, the names never searched first, each again after 120 days
const VLIMIT = +(process.env.WORDS_VIDEOS || 100); let vn = 0;
for (const n of names.map((x) => ({ n: x.name, k: slug(x.name) })).filter((x) => !people[x.k]?.v || Date.parse(NOW) - Date.parse(people[x.k].v) > 120 * 864e5).sort((a, b) => String(people[a.k]?.v || "").localeCompare(String(people[b.k]?.v || ""))).slice(0, VLIMIT)) {
  if (SRC["Google videos"]?.row >= 3) break;
  const bad = SRC["Google videos"]?.bad || 0, L = (await ask("Google videos", () => gvideo(n.n))).filter((y) => isVideoOf(y.t, n.n, false)).slice(0, 15);
  if ((SRC["Google videos"]?.bad || 0) === bad) { (people[n.k] ||= { c: "", w: [] }).v = NOW; vn++; }
  if (L.length) { (VIDS[n.k] ||= []).push(...L); SRC["Google videos"].found += L.length; }
  await sleep(GAP);
}
let newV = 0;
for (const [k, L] of Object.entries(VIDS)) { const p = (people[k] ||= { c: "", w: [] }), n0 = p.w.length; p.w = mergeWords(p.w, L, 240, NOW); newV += Math.max(0, p.w.length - n0); }
log(`Videos: ${seenV} popular videos of ${CHANNELS.length} channels read, ${vn} names searched; ${newV} videos added`);
for (const { x, k } of todo) {
  if (Date.now() > STOP) { log("time budget reached"); break; }
  const n = x.name, wait = sleep(GAP);
  const L = await Promise.all([
    ask("Apple Podcasts", () => podcasts(n)), ask("Google News", () => gnews(n, "")), ask("Wikipedia", () => wikipedia(n)),
    ...SITES.map((h) => ask(h, () => site(h, n))),
  ]);
  await wait;
  L.push(await ask("Google News", () => gnews(n, " before:2022-01-01")));
  const ids = ["Apple Podcasts", "Google News", "Wikipedia", ...SITES, "Google News"], found = [];
  // A person who answers to no source at all (everything down) is not marked as searched
  L.forEach((l, i) => l.forEach((y) => { if (isWords(y, n)) { y.k = kindOf(y); found.push(y); SRC[ids[i]].found++; } }));
  const fl = { ...(people[k]?.fl || {}) };
  for (const t of nextFilms(PROFILES[k]?.f, fl, FILMS, NOW)) {
    if (Date.now() > STOP || SRC["Google News"]?.row >= 5) break;
    await sleep(GAP);
    const bad = SRC["Google News"]?.bad || 0, L2 = await ask("Google News", () => gfilm(n, t));
    if ((SRC["Google News"]?.bad || 0) === bad) { fl[t] = NOW; asked++; }
    for (const { film, ...y } of L2) if (isWords(y, n, film)) { y.k = kindOf(y); if (!isWords(y, n)) y.f = film; found.push(y); SRC["Google News"].found++; }
  }
  const old = people[k]?.w || [], w = mergeWords(old, found, 240, NOW);
  if (Object.values(SRC).some((s) => s.row === 0)) people[k] = { ...(people[k]?.v ? { v: people[k].v } : {}), c: NOW, w, ...(Object.keys(fl).length ? { fl } : {}) };
  added += Math.max(0, w.length - old.length); done++;
  await sleep(GAP);
}
// The two shows are read for every name, not only those of this run
for (const [k, L] of Object.entries(SHOWN)) { const p = (people[k] ||= { c: "", w: [] }), n0 = p.w.length; p.w = mergeWords(p.w, L, 240, NOW); added += Math.max(0, p.w.length - n0); }
let gone = 0;
for (const [title, all] of READ) for (const [k, p] of Object.entries(people)) {
  const keep = new Set((SHOWN[k] || []).filter((x) => x.s === title).map((x) => canon(x.u)));
  p.w = p.w.filter((x) => { const c = canon(x.u), out = x.s === title && all.has(c) && !keep.has(c); if (out) gone++, log(`  no guest of ${title}: ${x.t}`); return !out; });
}
// Publishers' own addresses, a share of them in each run
let real = 0;
const isV = (x) => x.k === "Video" ? 0 : 1, G = Object.values(people).flatMap((p) => p.w.filter((x) => x.g)).sort((a, b) => isV(a) - isV(b)); // videos first: a page can only play them at their own address
for (const x of G.slice(0, +(process.env.WORDS_RESOLVE || 400))) {
  if (Date.now() > STOP + 10 * 60000) break;
  const u = await ask("Google links", () => publisher(x.u)); if (typeof u === "string") { x.u = u; delete x.g; if (/youtube\.com|youtu\.be|vimeo\.com/.test(hostOf(u))) x.k = "Video"; real++; }
  if ((SRC["Google links"] || {}).row >= 5) break;
  await sleep(400);
}
// Is the video still there, and whose is it? (YouTube's oEmbed, made for this)
let lost = 0;
for (const [k, p] of Object.entries(people)) for (const x of p.w.filter((x) => x.k === "Video" && !x.g && (!x.s || x.s === "YouTube"))) {
  if (!/youtube\.com|youtu\.be/.test(hostOf(x.u)) || SRC["YouTube oEmbed"]?.row >= 5) continue;
  let o = null, gonev = false;
  await ask("YouTube oEmbed", async () => { try { o = await get("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(x.u), true); } catch (e) { if (!/HTTP (?:400|401|403|404)/.test(e.message)) throw e; gonev = true; } return []; });
  const nm = (names.find((n) => slug(n.name) === k) || {}).name;
  if (o && o.author_name) { x.s = cleanTitle(o.author_name); const t = cleanTitle(o.title); if (nm && t && !isVideoOf(t, nm, false)) gonev = true; else if (t) x.t = t; }
  if (gonev) { p.w = p.w.filter((y) => y !== x); lost++; }
  await sleep(200);
}
if (lost) log(`  ${lost} videos dropped: gone, private, or another title at YouTube`);
const total = Object.values(people).reduce((s, p) => s + p.w.length, 0), before = Object.values(read(OUT, { people: {} }).people || {}).reduce((s, p) => s + (p.w || []).length, 0);
for (const [id, s] of Object.entries(SRC)) log(`  ${id}: ${s.ok} answers, ${s.bad} errors${s.err ? " (" + s.err + ")" : ""}, ${s.found} kept`);
log(`In their words: ${done} names and ${asked} films searched, ${added} items added, ${real} addresses resolved; ${total} items of ${Object.keys(people).length} names`);
// Fewer items than before only by those refused above, counted one by one
if (total + gone + lost < before || gone > 100) { log(`Not written: ${total} items against ${before} before, ${gone} refused`); process.exit(1); }
if (done && !Object.values(SRC).some((s) => s.ok)) { log("Not written: no source answered"); process.exit(1); }
fs.writeFileSync(OUT + ".tmp", JSON.stringify({ v: 1, meta: { generatedAt: new Date().toISOString(), names: Object.keys(people).length, items: total }, people }));
fs.renameSync(OUT + ".tmp", OUT);
