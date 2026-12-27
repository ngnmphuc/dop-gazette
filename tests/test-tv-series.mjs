// Television: which series a headline is about (js/tvcore.js), which series are followed (scripts/lib/tv-series.mjs),
// and the whole script against a mock of its three sources
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { seriesIndex, tvOf, context, award } from "../js/tvcore.js";
import { cameraNames, nominated, pickShow, reported, worthy, sane, toSeries } from "../scripts/lib/tv-series.mjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), C = JSON.parse(fs.readFileSync(path.join(ROOT, "config/tv-series.json"), "utf8"));
const I = seriesIndex(C.series), tv = (t, audio) => tvOf({ title: t, audio }, I);
let n = 0; const is = (t, want, fmt) => { n++; const r = tv(t); assert.equal(r ? r.t || "tv" : null, want, t); if (fmt) assert.equal(r.fmt, fmt, t); };

// The series by name
is("Lighting White Walls: How Johanna Coelho Shot ‘The Pitt’", "The Pitt"); is("266: \"VisionQuest\" Cinematographer Christopher Ross, BSC", "VisionQuest"); is("268: \"The Rings of Power\" S3 Cinematographer Alex Disenhof, ASC", "The Lord of the Rings: The Rings of Power");
is("Slow Horses DP Eben Bolter: creating a darker, grittier season 6", "Slow Horses"); is("‘Shogun’ Cinematographer on Lighting Feudal Japan", "Shōgun"); is("‘Severance’ Season 3 Wraps Filming", "Severance"); is("Fallout Season 3 First Look Video", "Fallout");
is("‘Harry Potter’ Trailer: HBO Unveils Full-Length Look At Series", "Harry Potter"); is("Marcell Rév on Shooting Euphoria on Ektachrome", "Euphoria"); is("‘Stranger Things’ Creators Break Down the Finale", "Stranger Things");
// An ordinary word is not the series
is("How the Film Industry Lost Its Cinematographers", null); is("On Wednesday, Cannes Opens With a Surprise", null); is("The Bear That Stole the Picture", null); is("Mission: Impossible – Fallout Cinematographer Rob Hardy", null); is("Inside the Studio Behind Dune", null);
is("Harry Potter and the Goblet of Fire Turns 21", null); is("‘East of Eden’ (1955): James Dean in CinemaScope", null); is("Sony Hack Arcane Lantern Comes to a7 IV", null); is("LUMIX S9 Firmware Mod Adds Internal ProRes", null);
// A series not in the list, and its format
is("‘The Long Shore’ Limited Series Taps Director Jane Doe at HBO", "tv", "limited"); is("‘Winter Harbor’ TV Movie Begins Production", "tv", "movie"); is("‘MobLand’ S2 — Cinematographer Stephan Pehrsson, BSC", "tv", "series"); is("‘Outlander: Blood Of My Blood’ Renewed For Season 3 By Starz", "tv");
// Not television
is("Awards Season 2027: The Contenders", null); is("BFI Announces a “Major” New Season of Caribbean Cinema", null); is("Doug Emmett: Lighting Emmy Rossum and Anya Taylor-Joy in ‘Lucky’", null); is("Absen Announces AE Max Series", null); is("Emmy-Winning Director Jane Doe to Shoot Film ‘Lakes’", null); is("The Lecture Series on Lighting Returns", null);
assert.equal(tv("Season 3 Episode 4: Roger Deakins on 1917", true), null); n++;
// Awards: television's own, and the ones films share
is("2026 Emmy Nominations: Best TV Movie and Limited Series Lead the Field", "tv"); is("BAFTA TV Awards 2026: Nominees Revealed", "tv"); is("‘The Diplomat’ Lands 4 Golden Globe Noms: Debora Cahn Interview", "The Diplomat");
is("Golden Globes Nominations 2027: ‘The Odyssey’ Dominates With 9 Nods, ‘Beef’ Leads TV With 5", null); is("AFI Announces 2026 Awards Honorees, Including Dune: Part Three and The Pitt", null);
// Someone known from a series, on a film
is("Alan Tudyk, ‘Yellowjackets’ Star Sarah Desjardins Wrap On Horror Thriller ‘Taste’", null); is("‘Yellowjackets’ Creators Used Theme Song To Symbolize Teen Natalie", "Yellowjackets");
assert.ok(context("Netflix Orders Drama Series") && !context("A Photo Series From the Set") && award("Primetime Emmys Set Date") && !award("Emmy Rossum Signs On"));

// Awards data → series and cinematographers
assert.deepEqual(cameraNames("\"Isle of Joy\" Peter Konczal (Netflix)"), ["Peter Konczal"]); assert.deepEqual(cameraNames("Dana Gonzales, ASC for \"Neverland\" (FX)"), ["Dana Gonzales"]); assert.deepEqual(cameraNames("Geoff Thomas, Aaron Smith Episode 1: The Death"), ["Geoff Thomas", "Aaron Smith"]);
const NOW = Date.now(), iso = (d) => new Date(NOW + d * 864e5).toISOString().slice(0, 10);
const fest = { festivals: [{ id: "emmys", year: 2026, media: "TV", short: "Emmys", start: iso(-100), cats: [{ a: "Outstanding Drama Series", n: [{ t: "New Harbour" }, { t: "Weak Show" }] }, { a: "Outstanding Reality Competition", n: [{ t: "The Race" }] }, { a: "Outstanding Stunt Coordination", n: [{ t: "Cop Show" }] }, { a: "Outstanding Supporting Actor in a Drama Series", n: [{ t: "Star Turn" }] }], cine: [{ a: "Outstanding Cinematography for a Series (One Hour)", film: "New Harbour", who: "\"Pilot\" Kim Ro (HBO)" }] },
  { id: "critics-choice", year: 2027, start: iso(5), cats: [{ a: "Best Picture", n: [{ t: "A Film" }] }], cine: [] }], filmInfo: { "Silo (2026 film)": { rel: iso(-60), bud: "$20 million" } } };
const N = nominated(fest, NOW); assert.deepEqual([...N.keys()], ["new harbour", "weak show"]); assert.equal(N.get("new harbour").cam, 1); assert.deepEqual(N.get("new harbour").dop, ["Kim Ro"]);
const story = (t, s) => ({ t, s, at: iso(-1) });
const press = [story("‘Glass Coast’ Season 1 Wraps at Netflix", "Variety"), story("Netflix Series ‘Glass Coast’ Sets Date", "Deadline"), story("‘Glass Coast’ TV Series: First Look", "THR"), story("‘Lone Note’ Series Order at Hulu", "Variety"), story("‘The Pitt’ Season 3 Date", "A"), story("‘The Pitt’ Season 3", "B"), story("‘The Pitt’ Season 3", "C")];
assert.deepEqual(reported(press, I, 3, NOW), [{ t: "Glass Coast", outlets: 3 }], "a title three outlets report; a series already followed is not new");
const S = (name, y, o = {}) => ({ show: { id: 1, name, type: "Scripted", premiered: y ? y + "-01-05" : null, ...o } });
assert.equal(pickShow([S("The Wire", 1998), S("The Wire", 2002, { id: 9 })], "The Wire", 2002).id, 9); assert.equal(pickShow([S("The Race", 2020, { type: "Reality" })], "The Race"), null); assert.equal(pickShow([S("The Wire", 1998)], "The Wire", 2002), null);
const T = (o) => ({ seasons: [], net: "", ir: 0, iv: 0, ...o }), W = (s, f) => worthy(T(s), f, C.gate, C.networks, NOW);
assert.equal(W({}, { seed: true }), "owner"); assert.equal(W({ ir: 8, iv: 9000, net: "HBO" }, { n: 2 }), "nominated"); assert.equal(W({ ir: 8, iv: 90000, net: "CBS" }, { n: 2 }), ""); assert.equal(W({ ir: 8.7, iv: 90000, net: "HBO" }, { n: 2, animation: true }), ""); assert.equal(W({ ir: 6.4, iv: 9000 }, { n: 5, cam: 1 }), ""); assert.equal(W({ ir: 7.5, iv: 2000 }, { cam: 1 }), "camera"); assert.equal(W({ ir: 7.4, iv: 90000 }, { cand: true }), "");
assert.equal(W({ net: "HBO" }, { outlets: 4 }), "new"); assert.equal(W({ net: "CBS" }, { outlets: 9 }), ""); assert.equal(W({ net: "HBO", seasons: [{ n: 1, s: iso(-400) }] }, { outlets: 4 }), "");
assert.ok(sane({ series: [] }, null, 80)); assert.ok(sane({ series: Array.from({ length: 60 }, (_, i) => ({ k: "s" + i, t: "S" })) }, { series: Array(100).fill({}) }, 80)); assert.ok(/https/.test(sane({ series: Array.from({ length: 60 }, (_, i) => ({ k: "s" + i, t: "S", img: "javascript:x" })) }, null, 80)));
{ const s = toSeries({ id: 5, name: "One Run", type: "Scripted", status: "Ended", premiered: "2019-05-06", ended: "2019-06-03", image: { medium: "http://img.example/a.jpg" }, externals: { imdb: "tt1" }, _embedded: { seasons: [{ number: 1, premiereDate: "2019-05-06", endDate: "2019-06-03", episodeOrder: 5 }] } }); assert.equal(s.fmt, "limited"); assert.equal(s.img, "https://img.example/a.jpg"); assert.deepEqual(s.seasons, [{ n: 1, s: "2019-05-06", e: "2019-06-03", ep: 5 }]); }

// The whole script: a mock TVmaze, ratings file and Wikidata
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tv-")); for (const d of ["config", "data/film", "data/feed"]) fs.mkdirSync(path.join(tmp, d), { recursive: true });
fs.copyFileSync(path.join(ROOT, "config/tv-series.json"), path.join(tmp, "config/tv-series.json")); fs.writeFileSync(path.join(tmp, "data/festivals.json"), JSON.stringify(fest)); fs.writeFileSync(path.join(tmp, "data/film/latest.json"), JSON.stringify(press)); fs.writeFileSync(path.join(tmp, "data/feed/latest.json"), "[]");
const all = [...C.series.map((s) => [s.t, s.y]), ["New Harbour", 2025], ["Weak Show", 2025], ["Glass Coast", 0]], show = (i) => ({ id: i + 1, name: all[i][0], type: "Scripted", status: "Running", premiered: all[i][1] ? all[i][1] + "-02-01" : null, network: { name: "HBO" }, externals: { imdb: "tt" + (1000 + i) }, image: { medium: "https://static.example/" + i + ".jpg" }, _embedded: { seasons: [{ number: 1, premiereDate: all[i][1] ? all[i][1] + "-02-01" : null, episodeOrder: 8 }] } });
let down = false; const srv = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"); if (down) { r.writeHead(500); return r.end(); }
  if (u.pathname === "/search/shows") { const k = u.searchParams.get("q"); return r.end(JSON.stringify(all.map((a, i) => i).filter((i) => all[i][0] === k).map((i) => ({ show: show(i) })))); }
  if (/^\/shows\/\d+/.test(u.pathname)) return r.end(JSON.stringify(show(+u.pathname.split("/")[2] - 1)));
  if (u.pathname === "/ratings") return r.end(zlib.gzipSync("tconst\taverageRating\tnumVotes\n" + all.map((a, i) => `tt${1000 + i}\t${a[0] === "Weak Show" ? 5.9 : a[0] === "Glass Coast" ? "x" : 8.4}\t${a[0] === "Glass Coast" ? 0 : 50000}`).join("\n")));
  r.end(JSON.stringify({ results: { bindings: [{ im: { value: "tt1000" }, p: { value: "dop" }, n: { value: "Marcell Rév" } }] } }));
}).listen(0); await new Promise((r) => srv.once("listening", r)); const at = "http://127.0.0.1:" + srv.address().port;
const run = () => new Promise((res) => execFile(process.execPath, [path.join(ROOT, "scripts/tv-series.mjs")], { env: { ...process.env, TV_ROOT: tmp, TV_MAZE: at, TV_IMDB: at + "/ratings", TV_WD: at + "/wd", TV_GAP: "0", TV_FACTS: "0", NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" }, maxBuffer: 1e7 }, (e, o, x) => res({ code: e ? e.code : 0, out: o + x })));
let r = await run(); assert.equal(r.code, 0, r.out); const file = path.join(tmp, "data/tv.json"), read = () => JSON.parse(fs.readFileSync(file, "utf8")); let d = read(); const by = (t) => d.series.find((s) => s.t === t);
assert.deepEqual(by("Euphoria").dop, ["Marcell Rév"]); assert.equal(by("New Harbour").why, "camera"); assert.deepEqual(by("New Harbour").dop, ["Kim Ro"]); assert.equal(by("Glass Coast").why, "new"); assert.ok(!by("Weak Show"), "a series rated 5.9 is not followed, whatever it was nominated for"); assert.ok(by("Silo").film, "a film of the same title: the headline must say television");
down = true; const before = fs.readFileSync(file, "utf8"); r = await run(); d = read(); assert.equal(d.series.length, JSON.parse(before).series.length, "every source down: nothing is lost"); assert.equal(by("Euphoria").ir, 8.4); assert.ok(!d.src.tvmaze.ok);
fs.unlinkSync(file); r = await run(); assert.notEqual(r.code, 0, "every source down and no previous file: the run fails"); assert.ok(!fs.existsSync(file));
srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log("test-tv-series: all passed (" + n + " headlines)");
