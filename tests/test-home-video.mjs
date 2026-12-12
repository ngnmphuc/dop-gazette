// Home Video (scripts/lib/home-video-status.mjs, scripts/fetch-home-video.mjs, js/homevideoconfig.js): the gate,
// status on a day, 12-month sticky retention, the safe write, TMDB providers (fake fetch), and the link templates.
// Run in CI: node tests/test-home-video.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as H from "../scripts/lib/home-video-status.mjs";
import { fillLink, WATCH_LINKS, SUBTITLE_LINKS } from "../js/homevideoconfig.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let n = 0, failed = 0;
const ok = (c, m) => { n++; console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) failed++; };
const today = "2026-12-12";
const releases = {
  vod: [
    { date: "2026-12-08", t: "Big Studio Film", y: 2026, type: "PVOD", on: "", th: "2026-10-01", u: "https://whentostream.com/big-2026/" },
    { date: "2026-12-02", t: "Festival Gem", y: 2026, type: "SVOD", on: "Netflix", u: "https://whentostream.com/gem-2026/" },
    { date: "2026-12-20", t: "Watchlist Shot", y: 2026, type: "SVOD", on: "Max", dop: ["Roger Deakins"] },
    { date: "2026-12-05", t: "Direct To Video Filler", y: 2026, type: "PVOD", on: "" },
    { date: "2026-12-06", t: "Old Classic", y: 1975, type: "SVOD", on: "Criterion Channel" },
  ],
  disc: [
    { date: "2026-12-15", t: "Big Studio Film", y: 2026, fmt: ["4K", "Blu-ray"], studio: "Warner Bros.", u: "https://www.blu-ray.com/movies/big/1/" },
    { date: "2026-12-01", t: "Boutique Disc", y: 2026, fmt: ["Blu-ray"], studio: "Arrow" },
    { date: "2026-12-03", t: "Old Classic", y: 1975, fmt: ["4K"], studio: "Criterion" },
  ],
  thr: [],
};
const fest = {
  festivals: [
    { id: "cannes", name: "Cannes Film Festival", short: "Cannes", year: 2026, tier: "A", films: [{ t: "Festival Gem", wp: "Festival Gem", dir: ["A Director"], won: ["Palme d'Or"], nom: [] }, { t: "Arthouse Supplement", wp: "Arthouse Supplement", dir: ["B Director"], won: [], nom: [] }, { t: "Old Supplement", wp: "Old Supplement", won: [], nom: [] }] },
    { id: "oscars", name: "Academy Awards", short: "Oscars", year: 2027, tier: "awards", films: [{ t: "Festival Gem", wp: "Festival Gem", won: [], nom: ["Best Picture"] }] },
  ],
  filmInfo: {
    "Festival Gem": { im: "tt1234567", img: "https://upload.wikimedia.org/gem.jpg", dop: ["Some DoP"], rel: "2026-05-15" },
    "Arthouse Supplement": { rel: "2026-05-20", svod: "2026-11-30", on: "MUBI", wts: "arthouse-supplement-2026/", dop: ["Roger Deakins"] },
    "Old Supplement": { rel: "2024-05-20", svod: "2025-01-10", on: "MUBI" },
  },
};
const wl = { names: [{ name: "Roger Deakins", hints: ["Roger A. Deakins"] }] };

const films = H.buildFilms({ releases, fest, wl, pins: [{ title: "Pinned Indie", year: 2026 }], prev: null, today });
const by = Object.fromEntries(films.map((f) => [f.t, f]));
ok(by["Festival Gem"] && by["Festival Gem"].cats.includes("festival") && by["Festival Gem"].cats.includes("awards") && by["Festival Gem"].badges.includes("Cannes 2026 · Winner") && by["Festival Gem"].badges.includes("Oscars 2027 · Nominee") && by["Festival Gem"].imdb === "tt1234567", "festival / award film: categories, Winner / Nominee badges, IMDb id from filmInfo");
ok(by["Big Studio Film"] && by["Big Studio Film"].cats.includes("blockbuster") && by["Big Studio Film"].disc.studio === "Warner Bros.", "a new film on disc from a major studio is a blockbuster; VOD and disc dates joined");
ok(by["Watchlist Shot"] && by["Watchlist Shot"].cats.includes("watchlist_dop") && by["Watchlist Shot"].dop[0].s === "roger-deakins", "a Watchlist cinematographer's film, linked to #dop-roger-deakins");
ok(!by["Direct To Video Filler"] && !by["Boutique Disc"] && !by["Old Classic"], "no pedigree, no Watchlist DoP, not a blockbuster, or a catalogue title (1975): left out");
ok(by["Arthouse Supplement"] && by["Arthouse Supplement"].src === "festivals" && by["Arthouse Supplement"].vod.on === "MUBI" && /whentostream\.com\/arthouse-supplement-2026\//.test(by["Arthouse Supplement"].vod.u), "festival film not in the calendar, with a streaming date: added from the festival data");
ok(!by["Old Supplement"], "festival film whose home release is more than a year old: not added");
ok(by["Pinned Indie"] && by["Pinned Indie"].cats.includes("pinned") && by["Pinned Indie"].src === "manual", "a manual pin not in the inputs is listed (no dates)");
ok(H.money("$40–50 million") === 40e6 && H.money("$1.2 billion") === 1.2e9 && H.money("$307,714") === 307714 && H.blockbuster({ info: { bud: "$45 million" }, y: 2026, today }) && !H.blockbuster({ info: { gro: "$12 million" }, studio: "A24", y: 2026, today }), "money parsing and the blockbuster thresholds ($40M budget / $50M gross; A24 is no tentpole studio)");
// status
const s1 = H.filmStatus(by["Big Studio Film"], today), s2 = H.filmStatus(by["Watchlist Shot"], today);
ok(s1.vod === "available" && s1.disc === "upcoming" && s1.state === "available" && s2.state === "upcoming" && H.availDate(by["Big Studio Film"], today) === "2026-12-08", "status on a day: VOD available, disc upcoming; a future film is upcoming");
const sorted = H.sortFilms(films, today).map((f) => f.t);
ok(sorted.indexOf("Big Studio Film") < sorted.indexOf("Festival Gem") && sorted.indexOf("Festival Gem") < sorted.indexOf("Watchlist Shot"), "sort: available newest first, then upcoming");
// sticky retention
const prev = { films: [{ k: "gone film|2026", t: "Gone Film", y: 2026, vod: { date: "2026-03-01" }, cats: ["festival"], addedAt: "2026-02-20" }, { k: "too old|2025", t: "Too Old", y: 2025, vod: { date: "2025-10-01" }, cats: ["festival"], addedAt: "2025-09-01" }, { k: H.keyOf("Festival Gem", 2026), t: "Festival Gem", addedAt: "2026-11-01" }] };
const r = H.buildFilms({ releases, fest, wl, pins: [], prev, today });
const rb = Object.fromEntries(r.map((f) => [f.t, f]));
ok(rb["Gone Film"] && rb["Gone Film"].kept && !rb["Too Old"] && rb["Festival Gem"].addedAt === "2026-11-01", "12-month retention: a film gone from the calendar stays (9 months), one released 14 months ago goes; addedAt is kept");
// safe write and the real script on a temp root
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hv-"));
try {
  fs.mkdirSync(path.join(tmp, "data"), { recursive: true }); fs.mkdirSync(path.join(tmp, "config"));
  fs.writeFileSync(path.join(tmp, "data/releases.json"), JSON.stringify(releases));
  fs.writeFileSync(path.join(tmp, "data/festivals.json"), JSON.stringify(fest));
  fs.writeFileSync(path.join(tmp, "data/watchlist.json"), JSON.stringify(wl));
  fs.writeFileSync(path.join(tmp, "config/home-video-watchlist.json"), JSON.stringify({ pins: [] }));
  const run = () => spawnSync(process.execPath, [path.join(ROOT, "scripts/fetch-home-video.mjs")], { env: { ...process.env, HV_ROOT: tmp, HV_TODAY: today, TMDB_API_KEY: "", TMDB_TOKEN: "" }, encoding: "utf8" });
  let o = run();
  const out = JSON.parse(fs.readFileSync(path.join(tmp, "data/home-video.json"), "utf8"));
  ok(o.status === 0 && out.films.length === 4 && out.meta.vodReady >= 2 && out.meta.upcoming === 1 && out.src.tmdb.enabled === false, "fetch-home-video writes data/home-video.json (4 films, counts, TMDB off without a key): " + o.stdout.trim());
  // a collapse (the calendar emptied, the previous file had 20 films) keeps the previous file
  const big = { ...out, films: Array.from({ length: 20 }, (_, i) => ({ k: "x" + i + "|2026", t: "X" + i, y: 2026, vod: { date: "2026-12-0" + ((i % 9) + 1) }, cats: ["festival"], addedAt: "2026-12-01" })) };
  fs.writeFileSync(path.join(tmp, "data/home-video.json"), JSON.stringify(big));
  fs.writeFileSync(path.join(tmp, "data/releases.json"), JSON.stringify({ vod: [], disc: [], thr: [] }));
  fs.writeFileSync(path.join(tmp, "data/festivals.json"), JSON.stringify({ festivals: [], filmInfo: {} }));
  o = run();
  ok(JSON.parse(fs.readFileSync(path.join(tmp, "data/home-video.json"), "utf8")).films.length === 20 && o.status === 0, "sticky films survive an empty calendar (retained, not wiped)");
  fs.writeFileSync(path.join(tmp, "data/releases.json"), "{bad");
  o = run();
  ok(o.status === 1 && JSON.parse(fs.readFileSync(path.join(tmp, "data/home-video.json"), "utf8")).films.length >= 20, "an unreadable calendar: exit 1, previous file kept");
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
// TMDB providers with a fake fetch
{
  const calls = [];
  const fake = async (u) => { calls.push(u); if (/\/find\//.test(u)) return { movie_results: [{ id: 42 }] }; if (/watch\/providers/.test(u)) return { results: { US: { link: "https://www.themoviedb.org/movie/42/watch", flatrate: [{ provider_name: "Netflix" }], rent: [{ provider_name: "Apple TV" }], buy: [] } } }; return null; };
  const p = await H.tmdbProviders({ t: "Festival Gem", y: 2026, imdb: "tt1234567" }, fake, { key: "K" });
  ok(p && p.flat[0] === "Netflix" && p.rent[0] === "Apple TV" && calls.length === 2 && calls.every((u) => /api_key=K/.test(u)), "TMDB watch providers: imdb id → TMDB id → US flat-rate / rent / buy");
  const none = await H.tmdbProviders({ t: "Nothing", y: 2026 }, async () => ({ results: [] }), { key: "K" });
  ok(none === null, "TMDB: no match → no providers (nothing invented)");
}
// link templates
{
  const f = { t: "Festival Gem", y: 2026, imdb: "tt0123456" }, g = { t: "No Id Film", y: 2026 };
  const W = WATCH_LINKS.map((t) => fillLink(t, f)), S = SUBTITLE_LINKS.map((t) => fillLink(t, f)), Sg = SUBTITLE_LINKS.map((t) => fillLink(t, g));
  ok(W.some((l) => l.href === "https://www.imdb.com/title/tt0123456/") && W.some((l) => l.href === "https://letterboxd.com/imdb/tt0123456/") && W.some((l) => /whentostream\.com\/\?s=Festival%20Gem/.test(l.href)) && W.some((l) => /blu-ray\.com\/search/.test(l.href)), "watch / buy links: IMDb and Letterboxd by IMDb id, When To Stream and Blu-ray.com searches");
  ok(S.some((l) => /sublanguageid-vie\/imdbid-123456$/.test(l.href)) && S.some((l) => /sublanguageid-eng\/imdbid-123456$/.test(l.href)) && S.some((l) => /subdl\.com\/search\/Festival%20Gem/.test(l.href)) && S.some((l) => /subsource\.net\/search\//.test(l.href)), "subtitle searches: OpenSubtitles EN / VI by IMDb id, SubDL, Subsource");
  ok(Sg.some((l) => /moviename-No%20Id%20Film%202026/.test(l.href)) && Sg.every((l) => l && !/undefined|imdbid-$/.test(l.href)), "a film without an IMDb id: title + year searches, no broken link");
  ok([...W, ...S].every((l) => /^https:\/\//.test(l.href) && !/download/i.test(l.href)), "links are https search / title pages only (no download endpoint)");
}
console.log(failed ? `Home video test: ${failed} of ${n} failed` : `Home video test: all ${n} passed`);
process.exit(failed ? 1 : 0);
