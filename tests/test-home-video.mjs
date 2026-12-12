// Torrent tracker unit tests: run in CI: node tests/test-home-video.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as H from "../scripts/lib/home-video-status.mjs";
import { HOME_VIDEO_CONFIG, fillLink, buildMagnet, TORRENT_LINKS, SUBTITLE_LINKS } from "../js/homevideoconfig.js";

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

ok(HOME_VIDEO_CONFIG.label === "Torrent" && HOME_VIDEO_CONFIG.hash === "torrent", "config points to Torrent (#torrent)");

const films = H.buildFilms({ releases, fest, wl, pins: [{ title: "Pinned Indie", year: 2026 }], prev: null, today });
const by = Object.fromEntries(films.map((f) => [f.t, f]));
ok(by["Festival Gem"] && by["Festival Gem"].cats.includes("festival") && by["Festival Gem"].cats.includes("awards") && by["Festival Gem"].imdb === "tt1234567", "festival / award film: categories, badges, IMDb id");
ok(by["Big Studio Film"] && by["Big Studio Film"].cats.includes("blockbuster") && by["Big Studio Film"].disc.studio === "Warner Bros.", "blockbuster & disc dates joined");
ok(by["Watchlist Shot"] && by["Watchlist Shot"].cats.includes("watchlist_dop") && by["Watchlist Shot"].dop[0].s === "roger-deakins", "Watchlist DoP linked to #dop-roger-deakins");
ok(!by["Direct To Video Filler"] && !by["Boutique Disc"] && !by["Old Classic"], "filler and catalogue titles excluded");
ok(by["Arthouse Supplement"] && by["Arthouse Supplement"].src === "festivals" && !by["Old Supplement"], "festival supplement added within 12 months");
ok(by["Pinned Indie"] && by["Pinned Indie"].cats.includes("pinned"), "manual pin listed");

// Torrent classification (>= 1080p only, reject CAM/TS/720p/TV) & matching
ok(H.classifyTorrentTitle("Festival.Gem.2026.2160p.WEB-DL.DDP5.1.H265")?.bucket === "vod" && H.classifyTorrentTitle("Festival.Gem.2026.2160p.WEB-DL")?.quality === "2160p", "2160p WEB-DL classified as VOD");
ok(H.classifyTorrentTitle("Festival.Gem.2026.1080p.BluRay.REMUX.AVC")?.bucket === "disc" && H.classifyTorrentTitle("Festival.Gem.2026.1080p.BluRay.REMUX")?.fmt === "REMUX", "1080p BluRay REMUX classified as disc");
ok(!H.classifyTorrentTitle("Festival.Gem.2026.720p.WEB-DL") && !H.classifyTorrentTitle("Festival_Gem_2026_720p_WEB-DL") && !H.classifyTorrentTitle("Festival.Gem.2026.1080p.HDCAM") && !H.classifyTorrentTitle("Festival.Gem.2026.1080p.HDTS") && !H.classifyTorrentTitle("Festival.Gem.S01E01.1080p.WEB-DL"), "720p, HDCAM, HDTS, and TV episodes rejected");
ok(H.matchesTitleAndYear("In.Waves.2026.1080p.WEB-DL", { t: "In Waves", y: 2026 }) && !H.matchesTitleAndYear("In.Waves.2021.1080p.BluRay", { t: "In Waves", y: 2026 }), "title + year matching blocks wrong-year collision");
ok(H.torrentDue({ vod: { date: "2026-12-14" } }, today) && !H.torrentDue({ vod: { date: "2026-12-15" } }, today), "D-2 polling window: D-2 is due, D-3 waits");

// Fake fetchTorrents test
{
  const fake = async (u) => {
    if (/knaben/.test(u)) return { hits: [
      { title: "Festival.Gem.2026.2160p.WEB-DL.H265", bytes: 5e9, seeders: 120, tracker: "1337x", hash: "0123456789abcdef0123456789abcdef01234567" },
      { title: "Festival.Gem.2026.1080p.WEB-DL.H264", bytes: 2.5e9, seeders: 90, tracker: "RuTracker", hash: "abcdef0123456789abcdef0123456789abcdef01" },
      { title: "Festival.Gem.2026.720p.WEB-DL", bytes: 9e8, seeders: 300, tracker: "YTS", hash: "1111111111111111111111111111111111111111" },
    ] };
    return null;
  };
  const r = await H.fetchTorrents({ t: "Festival Gem", y: 2026 }, fake, "2026-12-12T10:00:00Z");
  ok(r.vod.length === 2 && r.vod[0].q === "2160p" && r.vod[1].q === "1080p", "fetchTorrents keeps best 2160p + best 1080p and ignores 720p");
}

// Temp root script check (HV_TOR_MAX=0 for offline CI)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hv-"));
try {
  fs.mkdirSync(path.join(tmp, "data"), { recursive: true }); fs.mkdirSync(path.join(tmp, "config"));
  fs.writeFileSync(path.join(tmp, "data/releases.json"), JSON.stringify(releases));
  fs.writeFileSync(path.join(tmp, "data/festivals.json"), JSON.stringify(fest));
  fs.writeFileSync(path.join(tmp, "data/watchlist.json"), JSON.stringify(wl));
  fs.writeFileSync(path.join(tmp, "config/home-video-watchlist.json"), JSON.stringify({ pins: [] }));
  const run = () => spawnSync(process.execPath, [path.join(ROOT, "scripts/fetch-home-video.mjs")], { env: { ...process.env, HV_ROOT: tmp, HV_TODAY: today, HV_TOR_MAX: "0", TMDB_API_KEY: "", TMDB_TOKEN: "" }, encoding: "utf8" });
  const o = run();
  const out = JSON.parse(fs.readFileSync(path.join(tmp, "data/home-video.json"), "utf8"));
  ok(o.status === 0 && out.films.length === 4, "fetch-home-video writes data/home-video.json cleanly: " + o.stdout.trim());
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

// Link templates & magnet builder
{
  const f = { t: "Festival Gem", y: 2026, imdb: "tt0123456" };
  const T = TORRENT_LINKS.map((t) => fillLink(t, f)), S = SUBTITLE_LINKS.map((t) => fillLink(t, f));
  const mag = buildMagnet("0123456789abcdef0123456789abcdef01234567", "Festival Gem 2026");
  ok(T.some((l) => /knaben\.org\/search\/Festival%20Gem%202026/.test(l.href)) && T.some((l) => /yts\.mx\/browse-movies\/tt0123456/.test(l.href)), "torrent search links use Title+Year and IMDb ID");
  ok(!T.some((l) => /whentostream|blu-ray\.com/.test(l.href)), "Watch/Buy links completely removed");
  ok(S.some((l) => /sublanguageid-vie\/imdbid-123456$/.test(l.href)) && S.some((l) => /subdl\.com/.test(l.href)), "subtitle search links preserved");
  ok(/^magnet:\?xt=urn:btih:0123456789ABCDEF/.test(mag), "magnet URI assembled cleanly");
}
console.log(failed ? `Torrent test: ${failed} of ${n} failed` : `Torrent test: all ${n} passed`);
process.exit(failed ? 1 : 0);
