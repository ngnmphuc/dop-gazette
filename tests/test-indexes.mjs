// Incremental build-indexes gives the same files as a full rebuild (node tests/test-indexes.mjs)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "idx-"));
let fail = 0;
const check = (ok, what) => { console.log((ok ? "  ok   " : "  FAIL ") + what); if (!ok) fail++; };
const run = (...a) => execFileSync(process.execPath, [path.join(REPO, "scripts/build-indexes.mjs"), ...a], { env: { ...process.env, INDEX_ROOT: tmp }, encoding: "utf8" });
const snap = () => { const out = {}; const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (!/index-cache\.json$/.test(p) && !/\/days\//.test(p)) out[path.relative(tmp, p)] = fs.readFileSync(p, "utf8"); } }; walk(path.join(tmp, "data/feed")); return out; };
const same = (a, b) => { const ka = Object.keys(a).sort(), kb = Object.keys(b).sort(); if (ka.join() !== kb.join()) return "file lists differ"; const d = ka.find((k) => a[k] !== b[k]); return d ? "differs: " + d : ""; };
fs.mkdirSync(path.join(tmp, "data/feed/days"), { recursive: true });
fs.cpSync(path.join(REPO, "config"), path.join(tmp, "config"), { recursive: true });
fs.copyFileSync(path.join(REPO, "data/watchlist.json"), path.join(tmp, "data/watchlist.json"));
// A small archive of its own (two months), so the test never depends on the gathered data
const story = (id, day, extra = {}) => ({ id, t: "Story " + id, u: "https://example.com/" + id, s: "Example", d: "example.com", p: day + "T10:00:00Z", at: day + "T11:00:00Z", k: "News", m: "t", l: "en", ...extra });
const write = (day, list) => fs.writeFileSync(path.join(tmp, "data/feed/days", day + ".json"), JSON.stringify(list));
write("2026-10-30", [story("f0000000001", "2026-10-30", { n: ["Roger Deakins"], t: "Roger Deakins on lighting a night exterior" }), story("f0000000002", "2026-10-30"), story("f0000000006", "2026-10-30", { t: "BAFTA Game Awards 2027 longlist: full list of categories", f: "yt-teamdeakins", v: "yt", s: "Team Deakins", d: "youtube.com" }), story("f0000000009", "2026-10-30", { t: "Archive interview about camera movement", s: "Variety", d: "variety.com", cl: "archive-copy-group", clv: 2 }), story("f0000000010", "2026-10-30", { t: "Archive interview about camera movement", s: "Deadline", d: "deadline.com", cl: "archive-copy-group", clv: 2 })]);
write("2026-10-31", [story("f0000000003", "2026-10-31", { n: ["Ari Wegner"], t: "Ari Wegner on cinematography and lighting" }), story("f0000000001", "2026-10-31", { n: ["Roger Deakins"] })]);

const duplicateAt = new Date(Date.now() - 45 * 60_000).toISOString();
const duplicateA = story("f0000000007", "2026-11-01", { t: "Roger Deakins on lighting a night exterior for Team Deakins", n: ["Duplicate DoP"], f: "yt-teamdeakins", v: "yt", s: "Team Deakins", d: "youtube.com", p: duplicateAt, at: duplicateAt });
const duplicateB = story("f0000000008", "2026-11-01", { t: "Roger Deakins on lighting a night exterior for Team Deakins", n: ["Duplicate DoP"], f: "yt-teamdeakins", v: "yt", s: "Team Deakins", d: "teamdeakins.libsyn.com", p: duplicateAt, at: duplicateAt });
write("2026-11-01", [story("f0000000004", "2026-11-01", { n: ["Roger Deakins", "Ari Wegner"], tg: ["lens"], kw: ["negative fill", "tungsten"] }), duplicateA, duplicateB]);
fs.mkdirSync(path.join(tmp, "data/feed"), { recursive: true });
fs.writeFileSync(path.join(tmp, "data/feed/latest.json"), JSON.stringify([duplicateA, duplicateB]));

fs.mkdirSync(path.join(tmp, "data/feed/search"), { recursive: true });
fs.writeFileSync(path.join(tmp, "data/feed/search/keywords.json"), JSON.stringify({ articles: { f0000000004: [" "] } }));
run("--full"); const A = snap();
run(); const B = snap();
check(same(A, B) === "", "nothing changed: incremental = full " + same(A, B));

const dupIndex = JSON.parse(A["data/feed/search/2026-11.json"]);
check(dupIndex.find((e) => e.id === "f0000000004")?.kw?.join() === "negative fill,tungsten", "the search words of a story (kw) reach the Search index");
const dupA = dupIndex.find((e) => e.id === "f0000000007");
const dupB = dupIndex.find((e) => e.id === "f0000000008");
check(dupA?.dup && dupA.dup === dupB?.dup && [dupA.id, dupB.id].includes(dupA.dup), "Search index assigns the same canonical duplicate key to both publisher copies");
const duplicateMap = JSON.parse(A["data/feed/offfront.json"]).duplicates || {};
check((duplicateMap.f0000000007 === "f0000000008") || (duplicateMap.f0000000008 === "f0000000007"), "offfront duplicate map records the representative and hidden copy");


const octSearch = JSON.parse(A["data/feed/search/2026-10.json"]);
check(octSearch.find((e) => e.id === "f0000000006")?.off === "gaming or esports", "older archive: gaming story from a core YouTube source is screened");
const feedOff = JSON.parse(A["data/feed/offfront.json"]);
check(feedOff.ids.f0000000006 === "gaming or esports", "older archive: offfront map hides the same gaming story from loaded sections");
const oldDupRows = octSearch.filter((e) => e.id === "f0000000009" || e.id === "f0000000010");
check(oldDupRows.length === 2 && oldDupRows.every((e) => e.cl === "archive-copy-group" && e.clv === 2), "Search index carries verified duplicate labels from older archive days");

check(/0 rebuilt/.test(run()), "nothing changed: no month rebuilt");
write("2026-11-02", [story("f0000000005", "2026-11-02", { n: ["Roger Deakins"], t: "Roger Deakins on lighting a new scene", p: "2026-11-02T12:00:00Z" }), story("f0000000003", "2026-11-02", { n: ["Ari Wegner"], t: "Ari Wegner on cinematography and lighting" })]);
const out = run(); const C = snap(); run("--full"); const D = snap();
check(/1 rebuilt/.test(out), "a new day rebuilds only its month (" + out.trim() + ")");
check(same(C, D) === "", "after a new day: incremental = full " + same(C, D));
const ds = JSON.parse(D["data/feed/dop-stats.json"]);
check(ds.dops["roger-deakins"].totalStories === 3 && ds.dops["roger-deakins"].latestStoryId === "f0000000005" && ds.dops["ari-wegner"].totalStories === 2, "DoP statistics count each story once across months (" + JSON.stringify({roger:ds.dops["roger-deakins"],ari:ds.dops["ari-wegner"]}) + ")");
check(ds.dops["duplicate-dop"]?.totalStories === 1, "DoP statistics count a syndicated duplicate cluster only once");
const im = JSON.parse(D["data/feed/id-map/0.json"]);
check(im.f0000000001 === "2026-10-30" && im.f0000000003 === "2026-10-31", "a story keeps the first day it was filed under");
fs.writeFileSync(path.join(tmp, "config/overrides.json"), JSON.stringify({ items: [{ id: "f0000000004", hidden: true }] }));
run(); const E = snap(); run("--full"); const F = snap();
check(same(E, F) === "" && !E["data/feed/search/2026-11.json"].includes("f0000000004"), "a changed override rebuilds every month and hides the story");

/* The Film News gate must screen older archive days too, not only the last 30 days. */
fs.mkdirSync(path.join(tmp, "data/film/days"), { recursive: true });
const filmNoise = story("f0000000101", "2026-10-01", { t: "Ella Langley Announces Her First Arena Headlining Tour for 2027", s: "Variety", d: "variety.com" });
const filmGood = story("f0000000102", "2026-10-01", { t: "Steven Spielberg to Direct 'Heart in Winter' From Paul Thomas Anderson", s: "Variety", d: "variety.com" });
const filmGame = story("f0000000103", "2026-10-01", { t: "DC’s 'Injustice 3' Game Revealed for 2027 With New Fighters", s: "Variety", d: "variety.com" });
const filmAdaptation = story("f0000000104", "2026-10-01", { t: "‘ToeJam & Earl’ Movie: Rudy Mancuso to Direct Video Game Adaptation From Amazon and Story Kitchen", s: "Variety", d: "variety.com" });
fs.writeFileSync(path.join(tmp, "data/film/days/2026-10-01.json"), JSON.stringify([filmNoise, filmGood, filmGame, filmAdaptation]));
fs.writeFileSync(path.join(tmp, "data/film/latest.json"), JSON.stringify([filmNoise, filmGood]));
run("--full");
const oldFilmOff = JSON.parse(fs.readFileSync(path.join(tmp, "data/feed/offfront.json"), "utf8")).film;
check(oldFilmOff.f0000000101 === "irrelevant_music", "Film News gate re-screens noise older than 30 days");
check(!oldFilmOff.f0000000102, "Film News gate retains relevant stories in older archive days");

check(oldFilmOff.f0000000103 === "irrelevant_games", "Film News archive excludes direct video-game news");
check(!oldFilmOff.f0000000104, "Film News archive keeps a genuine screen adaptation of a game (reason codes: Film News v5)");

// 11 Dec 2026: duplicate groups are a function of the data, not of the wall clock. Two copies gathered long ago (far
// outside 72 hours of now, inside 72 hours of the newest story in the data) still group, and a second build is identical.
{
  const oldAt = "2026-11-20T08:00:00Z"; // newest in this test data (film latest: 1 Oct), and over 72 hours before now
  const c1 = story("f0000000201", "2026-11-20", { t: "Roger Deakins on lighting a night exterior for Team Deakins", n: ["Clock DoP"], f: "yt-teamdeakins", v: "yt", s: "Team Deakins", d: "youtube.com", p: oldAt, at: oldAt });
  const c2 = story("f0000000202", "2026-11-20", { t: "Roger Deakins on lighting a night exterior for Team Deakins", n: ["Clock DoP"], f: "yt-teamdeakins", v: "yt", s: "Team Deakins", d: "teamdeakins.libsyn.com", p: oldAt, at: oldAt });
  write("2026-11-20", [c1, c2]);
  fs.writeFileSync(path.join(tmp, "data/feed/latest.json"), JSON.stringify([c1, c2]));
  run("--full"); const G1 = snap(); run("--full"); const G2 = snap();
  const o = JSON.parse(fs.readFileSync(path.join(tmp, "data/feed/offfront.json"), "utf8"));
  const grouped = !!(o.duplicates && (o.duplicates.f0000000201 || o.duplicates.f0000000202));
  if (!grouped) console.log("    offfront duplicates:", JSON.stringify(o.duplicates), "off:", JSON.stringify(Object.keys(o.ids).filter((k) => k > "f00000002")));
  check(grouped, "duplicate copies gathered months ago still group (window ends at the newest story in the data, not now)");
  check(!same(G1, G2), "two builds of the same data are identical " + same(G1, G2));
}
// Archive rows may still carry the old cluster formed from a channel's boilerplate.
{
  const video = (id, t, key) => story(id, "2026-11-21", {
    t, s: "Frame & Reference Podcast", d: "youtube.com", m: "v", v: "yt",
    u: "https://www.youtube.com/shorts/" + key, cl: "cf185b81b176", clv: 2,
    n: ["Linus Sandgren"], contentSignals: { shingleHashes: ["a", "b", "c"] }
  });
  const clips = [
    video("f185b81b176", "Linus Sandgren on Creative LUTs", "5U8Yk4UgFUM"),
    video("f268d246845", "Linus Sandgren on using Blender on Dune 3", "Nlv_hVAJM_E")
  ];
  write("2026-11-21", clips);
  fs.writeFileSync(path.join(tmp, "data/feed/latest.json"), JSON.stringify(clips));
  run("--full");
  const search = JSON.parse(snap()["data/feed/search/2026-11.json"]);
  const rows = search.filter(row => clips.some(clip => row.id === clip.id));
  check(rows.length === 2 && rows.every(row => !row.off && !row.dup) && !rows.find(row => row.id === clips[1].id).cl,
    "Search drops stale duplicate labels for different uploads from one channel");
}
// Old day files contain cluster labels even after a story has left latest.json.
{
  const day = "2026-11-21";
  const pair = ["River Glass", "The Orchard"].map((film, i) => story("f00000cb00" + i, day, {
    t: 'Roger Deakins on shooting "' + film + '" with the same camera crew in ' + (2025 + i),
    canonicalFilm: film, canonicalDoP: "roger-deakins", canonicalDirector: "same-director",
    n: ["Roger Deakins"], k: "Interview", cl: "cf00000cb000", clv: 2,
    s: "Outlet " + i, d: i + ".example.com"
  }));
  write(day, pair);
  fs.writeFileSync(path.join(tmp, "data/feed/latest.json"), "[]");
  run("--full");
  const files = snap();
  const rows = JSON.parse(files["data/feed/search/2026-11.json"]).filter(row => pair.some(x => x.id === row.id));
  const { duplicates } = JSON.parse(files["data/feed/offfront.json"]);
  check(rows.length === 2 && rows.every(row => !row.off && !row.dup && !duplicates[row.id]) &&
    !rows.find(row => row.id === pair[1].id)?.cl, "Search and archive dedupe do not restore a stale cross-film project cluster");
}
// The two lists and the archive must agree even if Gemini ran after the day file was saved.
{
  const day = "2026-11-22";
  const clip = story("f00000fa001", day, { t: "Behind the scenes at a recording studio", s: "YouTube", m: "v", v: "yt" });
  const kept = story("f00000fa002", day, { t: "Cinematographer Roger Deakins on camera movement", n: ["Roger Deakins"] });
  const directory = story("f00000fa008", day, { t:"Index of /wp-includes/pomo/", u:"https://www.sensesofcinema.com/wp-includes/pomo/", f:"Site: Senses of Cinema", v:"gnews" });
  const director = story("f00000fa009", day, { t:"Paula Delsol", u:"https://sabzian.be/director/paula-delsol", f:"Site: Sabzian", v:"gnews", lane:"film_press", ai:{k:1,p:"criticism"} });
  const topic = story("f00000fa010", day, { t:"Golden Globes - News on Date, Nominations and Hosts - The Mirror - Page 14", u:"https://www.mirror.co.uk/all-about/the-golden-globes/?pageNumber=14", f:"Awards: Golden Globes", k:"Awards", v:"gnews", lane:"film_press" });
  const product = story("f00000fa011", day, { t:"Wes Anderson Archive Ringer T-shirt", u:"https://www.criterion.com/shop/product/298-wes-anderson-archive-ringer-t-shirt", f:"Site: The Criterion Collection – Current", k:"Interview", v:"gnews", lane:"film_press", ai:{k:1,p:"criticism"} });
  const civic = story("f00000fa006", day, { t:"United Way of Sheboygan County Now Accepting 2027 Spirit Award Nominations", f:"Awards: Spirit Awards", k:"Awards", v:"gnews", lane:"film_press" });
  const indie = story("f00000fa007", day, { t:"Film Independent Spirit Awards announce nominations", f:"Awards: Spirit Awards", k:"Awards", v:"gnews" });
  const bank = story("f00000fa003", day, { t: "Producer closes $20m credit facility with bank", f:"deadline-film", k:"Interview", ai:{k:1,p:"production"} });
  const latestPath = path.join(tmp, "data/feed/latest.json");
  const pod = { m:"a", k:"Podcast", v:"itunes", d:"podcasts.apple.com", n:["Chris Teague"] };
  const road = story("f00000fa004", day, { ...pod, t:"Chris Teague road tests a Subaru", u:"https://podcasts.apple.com/us/podcast/test/id1517715529?i=1" });
  const dp = story("f00000fa005", day, { ...pod, t:"Cinematographer Chris Teague on lighting interiors", u:"https://podcasts.apple.com/us/podcast/talk/id12345?i=2" });
  const personal = story("f8b65575e8c", day, { t:"Meera Vasudevan Announces Divorce From Cinematographer Vipin Puthiyankam", v:"gnews", f:"Film: Company", d:"technosports.co.in" });
  const reaction = story("f21698aa508", day, { t:"DC Talk’s Kevin Max Praises Cinematography of Horror Film Featuring Child Sexual Abuse", v:"gnews", d:"churchleaders.com", k:"News" });
  write(day,[clip,kept,road,dp,personal,reaction]);
  fs.writeFileSync(latestPath, JSON.stringify([{...clip,aiLane:"rejected",aiExclusion:"unrelated_bts"},kept,road,dp,{...personal,aiLane:"rejected"},{...reaction,aiLane:"rejected"}]));
  fs.mkdirSync(path.join(tmp, "data/film"),{recursive:true});
  fs.writeFileSync(path.join(tmp, "data/film/latest.json"),JSON.stringify([bank,civic,indie,directory,director,topic,product]));
  run();
  const current = snap();
  const off = JSON.parse(current["data/feed/offfront.json"]);
  check(off.film[product.id] === "not_article", "Criterion merchandise stays off Film News after rebuilding indexes");
  check([director,directory,topic].every(x=>off.film[x.id] === "not_article"), "Film News rechecks stored director, file and topic indexes despite source or AI approval");
  check(off.film[civic.id] === "unrelated_namesake" && !off.film[indie.id], "Film News excludes United Way's Spirit Awards and keeps Film Independent");
  check(off.film[bank.id] === "corporate_finance" && off.ids[clip.id] === "ai_unrelated_bts" && !off.ids[kept.id], "archive and latest use the same exclusions");
  const rows = JSON.parse(current["data/feed/search/2026-11.json"]);
  check(rows.find(e=>e.id===clip.id)?.off === "ai_unrelated_bts", "corroborated rejection also hides the archived search row");
  fs.writeFileSync(path.join(tmp,"data/home-video.json"), JSON.stringify({alerts:[
    {id:"tv_ep:tt33043892:s02e10",type:"tv_ep",t:"Dexter: Resurrection",y:2027,ep:"S02E10"},
    {id:"sub_vi:tt11041332:s04e07",type:"sub_vi",t:"Yellowjackets",y:2027,ep:"S04E07"},
    {id:"release:tt1234567",type:"release",t:"Feature Film",y:2026}
  ]}));
  execFileSync(process.execPath,[path.join(REPO,"scripts/build-rss.mjs"),tmp]);
  const rss = file => fs.readFileSync(path.join(tmp,file),"utf8");
  const drops = rss("rss-releases.xml");
  check(drops.includes("<title>[TV EP] Dexter: Resurrection S02E10</title>") &&
    drops.includes("<description>Dexter: Resurrection S02E10") &&
    drops.includes("<title>[VI SUB] Yellowjackets S04E07</title>") &&
    drops.includes("<title>[NEW HD+] Feature Film (2026)</title>"),
    "release RSS names the episode for TV and subtitle alerts and keeps the film year");
  check(off.ids[reaction.id] && rows.find(e=>e.id===reaction.id)?.off && ["feed.xml","rss.xml"].every(file=>!rss(file).includes(reaction.id) && rss(file).includes(kept.id)), "celebrity reaction stays out of Home, search and RSS without hiding a camera interview");
  check(off.ids[personal.id] && rows.find(e=>e.id===personal.id)?.off && ["feed.xml","rss.xml"].every(file=>!rss(file).includes(personal.id) && rss(file).includes(kept.id)), "divorce announcement stays out of Home, archive search and both RSS feeds while a camera interview stays in");
  const stats = JSON.parse(current["data/feed/dop-stats.json"]).dops["chris-teague"];
  check(stats?.totalStories === 1 && stats.latestStoryId === dp.id && rows.find(e=>e.id===road.id)?.off === "unrelated_namesake", "only the real interview counts toward the DoP profile and search");
  check(["feed.xml","rss.xml","rss-podcasts.xml"].every(file=>!rss(file).includes(road.id) && rss(file).includes(dp.id)), "RSS keeps the cinematographer, not the road test");
  check(!rss("rss-interviews.xml").includes(product.id) && !rss("rss-interviews.xml").includes(bank.id) && !rss("feed.xml").includes(clip.id) && rss("feed.xml").includes(kept.id), "RSS excludes rejected news and keeps real interviews");
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail ? `Index test: ${fail} failures` : "Index test: all passed");
process.exit(fail ? 1 : 0);
