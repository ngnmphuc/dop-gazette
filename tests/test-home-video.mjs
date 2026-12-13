// Torrent tab unit tests: run in CI: node tests/test-home-video.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as H from "../scripts/lib/home-video-status.mjs";
import { HOME_VIDEO_CONFIG, fillLink, TORRENT_LINKS, SUBTITLE_LINKS } from "../js/homevideoconfig.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let n = 0, failed = 0;
const ok = (c, m) => { n++; console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) failed++; };
const today = "2026-12-12";
const releases = {
  vod: [
    { date: "2026-12-08", t: "Big Studio Film", y: 2026, type: "PVOD", on: "", th: "2026-10-01", u: "https://whentostream.com/big-2026/" },
    { date: "2026-12-02", t: "Festival Gem", y: 2026, type: "SVOD", on: "Netflix", u: "https://whentostream.com/gem-2026/" },
    { date: "2026-12-20", t: "Watchlist Shot", y: 2026, type: "SVOD", on: "Max", dop: ["Roger Deakins"] },
    { date: "2026-12-04", t: "Low Budget Sleeper Hit", y: 2026, type: "PVOD", on: "", bud: "$6 million", gro: "$22 million" },
    { date: "2026-12-03", t: "Critics Choice Indie", y: 2026, type: "SVOD", on: "MUBI", rt: "91%" },
    { date: "2026-12-05", t: "Direct To Video Filler", y: 2026, type: "PVOD", on: "" },
    { date: "2026-12-06", t: "Old Classic", y: 1975, type: "SVOD", on: "Criterion Channel" },
  ],
  disc: [
    { date: "2026-12-15", t: "Big Studio Film", y: 2026, fmt: ["4K", "Blu-ray"], studio: "Warner Bros.", u: "https://www.blu-ray.com/movies/big/1/" },
    { date: "2026-12-07", t: "Arthouse Indie", y: 2026, fmt: ["Blu-ray"], studio: "A24" },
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

ok(HOME_VIDEO_CONFIG.label === "Torrent" && HOME_VIDEO_CONFIG.hash === "torrent", "config points to Torrent (#torrent)");

const films = H.buildFilms({ releases, fest, wl, prev: null, today });
const by = Object.fromEntries(films.map((f) => [f.t, f]));
ok(by["Festival Gem"] && by["Festival Gem"].cats.includes("festival") && by["Festival Gem"].cats.includes("awards") && by["Festival Gem"].imdb === "tt1234567", "festival / award film qualified");
ok(by["Big Studio Film"] && by["Big Studio Film"].cats.includes("blockbuster") && by["Big Studio Film"].disc.studio === "Warner Bros.", "wide studio release qualified");
ok(by["Low Budget Sleeper Hit"] && by["Low Budget Sleeper Hit"].cats.includes("blockbuster"), "low-budget box-office winner qualified without budget floor");
ok(by["Critics Choice Indie"] && by["Critics Choice Indie"].cats.includes("acclaimed") && by["Critics Choice Indie"].cats.includes("arthouse"), "critically acclaimed & MUBI arthouse film qualified");
ok(by["Arthouse Indie"] && by["Arthouse Indie"].cats.includes("arthouse"), "A24 new film qualified as arthouse");
ok(by["Watchlist Shot"] && by["Watchlist Shot"].cats.includes("watchlist_dop") && by["Watchlist Shot"].dop[0].s === "roger-deakins", "Watchlist DoP linked to #dop-roger-deakins");
ok(!by["Direct To Video Filler"] && !by["Boutique Disc"] && !by["Old Classic"], "unrated filler, non-arthouse boutique, and catalogue titles excluded");
ok(by["Arthouse Supplement"] && by["Arthouse Supplement"].src === "festivals" && !by["Old Supplement"], "festival supplement added within 12 months");

ok(H.blockbuster({ info: { bud: "$5 million", gro: "$45 million" }, y: 2026, today }) && !H.blockbuster({ info: { gro: "$4 million" }, studio: "A24", y: 2026, today }), "box office thresholds work without minimum budget");
ok(H.acclaimed({ info: { imdbRating: "7.6" } }) && H.acclaimed({ info: { mc: 74 } }) && !H.acclaimed({ info: { rt: "52%", imdbRating: "6.1" } }), "critic & audience acclaim thresholds");
ok(H.arthouse({ studio: "A24" }) && H.arthouse({ on: "MUBI" }) && !H.arthouse({ studio: "Arrow" }), "arthouse distributor matching");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hv-"));
try {
  fs.mkdirSync(path.join(tmp, "data"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "data/releases.json"), JSON.stringify(releases));
  fs.writeFileSync(path.join(tmp, "data/festivals.json"), JSON.stringify(fest));
  fs.writeFileSync(path.join(tmp, "data/watchlist.json"), JSON.stringify(wl));
  const run = () => spawnSync(process.execPath, [path.join(ROOT, "scripts/fetch-home-video.mjs")], { env: { ...process.env, HV_ROOT: tmp, HV_TODAY: today, TMDB_API_KEY: "", TMDB_TOKEN: "" }, encoding: "utf8" });
  const o = run();
  const out = JSON.parse(fs.readFileSync(path.join(tmp, "data/home-video.json"), "utf8"));
  ok(o.status === 0 && out.films.length === 7, "fetch-home-video writes data/home-video.json cleanly (7 films): " + o.stdout.trim());
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

// Link templates
{
  const f = { t: "Festival Gem", y: 2026, imdb: "tt0123456" }, g = { t: "No Id Film", y: 2026 };
  const T = TORRENT_LINKS.map((t) => fillLink(t, f)), Tg = TORRENT_LINKS.map((t) => fillLink(t, g)), S = SUBTITLE_LINKS.map((t) => fillLink(t, f));
  ok(T.length === 8 && T.some((l) => /knaben\.org\/search\/Festival%20Gem%202026/.test(l.href)) && T.some((l) => /torrentgalaxy\.to\/torrents\.php\?search=tt0123456/.test(l.href)) && Tg.some((l) => /torrentgalaxy\.to\/torrents\.php\?search=No%20Id%20Film%202026/.test(l.href)), "8 torrent links use IMDb ID when present and Title+Year fallback otherwise");
  ok(!T.some((l) => /whentostream|blu-ray\.com/.test(l.href)), "Watch/Buy links completely removed");
  ok(S.length === 8 && S.some((l) => /sublanguageid-vie\/imdbid-123456$/.test(l.href)) && S.some((l) => /subf2m\.co/.test(l.href)) && S.some((l) => /yifysubtitles\.ch\/movie-imdb\/tt0123456/.test(l.href)), "8 subtitle search links preserved");
}
console.log(failed ? `Torrent test: ${failed} of ${n} failed` : `Torrent test: all ${n} passed`);
process.exit(failed ? 1 : 0);
