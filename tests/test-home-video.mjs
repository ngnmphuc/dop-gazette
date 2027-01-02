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
    { date: "2026-12-09", t: "Enriched Arthouse Film", y: 2026, type: "PVOD", on: "" },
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
const wl = {
  names: [
    { name: "Roger Deakins", hints: ["Roger A. Deakins"] },
    { name: "Lukasz Zal", hints: ["Łukasz Żal"] },
    { name: "Sturla Brandth Grøvlen", hints: [] },
  ],
};

ok(HOME_VIDEO_CONFIG.label === "Torrent" && HOME_VIDEO_CONFIG.hash === "torrent", "config points to Torrent (#torrent)");
ok(H.MIN_YEAR === 2026, "Torrent catalog starts from 2026 onward (no 2024/2025 titles)");

// Diacritic folding + ALL category tags (Box Office, Acclaimed, Arthouse, Awards, Festival, Watchlist DoP) + announced/cats pedigree
{
  ok(
    H.norm("Łukasz Żal") === "lukasz zal"
      && H.norm("Sturla Brandth Grøvlen") === "sturla brandth grovlen"
      && H.norm("Đạo diễn") === "dao dien",
    "norm() folds non-decomposing Latin characters (Ł/ł, ø/Ø, đ/Đ) cleanly"
  );
  const f = { k: "fatherland|2026", t: "Fatherland", y: 2026, imdb: "tt37304295", dir: [], dop: [{ n: "Łukasz Żal", s: "" }], cats: ["festival"] };
  const offsetFilm = { k: "festival premiere|2026", t: "Festival Premiere", y: 2026, dir: [], dop: [], cats: [] };
  const meta = { films: [
    { t: "Fatherland", y: 2026, im: "tt37304295", ir: 7.8, iv: 4500, rt: "88%", gro: "$25 million", studio: "MUBI", dop: ["Łukasz Żal"] },
    { t: "Festival Premiere", y: 2025, im: "tt9990001", ir: 7.7, iv: 3200, dop: ["Roger Deakins"] },
  ] };
  H.applySharedMetadata([f, offsetFilm], meta, wl);
  ok(
    f.dop[0].s === "lukasz-zal"
      && f.cats.includes("watchlist_dop")
      && f.cats.includes("acclaimed")
      && f.cats.includes("blockbuster")
      && f.cats.includes("arthouse")
      && f.sig && f.sig.imdbRating === 7.8 && f.sig.rt === 88
      && offsetFilm.imdb === "tt9990001"
      && offsetFilm.cats.includes("acclaimed")
      && offsetFilm.cats.includes("watchlist_dop"),
    "applySharedMetadata() updates Watchlist DoP, Acclaimed, Box Office & Arthouse tags and matches ±1 festival-year offsets"
  );
  // festIndex + applyFestivalPedigree cover fest.announced and e.cats[].n nominees/winners and IMDb matching
  const annFest = {
    festivals: [],
    announced: [{
      id: "gotham", name: "Gotham Awards", short: "Gotham", year: 2026,
      cats: [{ a: "Best Feature", n: [{ t: "Original Title Winner", imdb: "tt8880001", w: 1, dop: ["Łukasz Żal"] }] }],
    }],
    filmInfo: {},
  };
  const altFilm = { k: "english title|2026", t: "English Title", y: 2026, imdb: "tt8880001", dir: [], dop: [], cats: [], badges: [], fest: [] };
  H.applyFestivalPedigree([altFilm], annFest, wl);
  ok(
    altFilm.cats.includes("awards")
      && altFilm.cats.includes("watchlist_dop")
      && altFilm.badges.includes("Gotham 2026 · Winner")
      && altFilm.fest.some((x) => x.id === "gotham"),
    "applyFestivalPedigree() indexes fest.announced & cats[].n and matches by IMDb ID"
  );
  ok(
    H.acclaimed({ info: { ir: 7.6, iv: 2000 } })
      && !H.acclaimed({ info: { ir: 8.1, iv: 50 } }),
    "acclaimed() reads ir/iv fields in addition to imdbRating/imdbVotes"
  );
  const late = { k: "late|2026", t: "Late Film", y: 2026, vod: { date: "2026-12-10", type: "PVOD" }, dir: [], dop: [], cats: [] };
  H.applyEnrichEntry(late, { ot: "Original Late", dir: ["Director X"], dop: ["Sturla Brandth Grovlen"], companies: ["MUBI"], rt: 86 }, wl, today);
  H.recheckFilmQualification(late, { companies: ["MUBI"], rt: 86 });
  ok(
    late.ot === "Original Late"
      && late.dir.includes("Director X")
      && late.dop.some((d) => d.s === "sturla-brandth-grovlen")
      && late.cats.includes("watchlist_dop")
      && late.cats.includes("acclaimed")
      && late.cats.includes("arthouse"),
    "late enrichment merges dir/dop/ot and assigns Watchlist DoP, Acclaimed & Arthouse tags"
  );
}

// Exclude 2024 and 2025 titles from both buildFilms() and retain(), while keeping 2026+ titles
{
  const relYears = {
    vod: [
      { date: "2026-12-01", t: "Film From 2024", y: 2024, type: "SVOD", on: "MUBI", rt: "95%" },
      { date: "2026-12-02", t: "Film From 2025", y: 2025, type: "PVOD", on: "", rt: "92%" },
      { date: "2026-12-03", t: "Film From 2026", y: 2026, type: "SVOD", on: "MUBI", rt: "88%" },
      { date: "2027-01-10", t: "Film From 2027", y: 2027, type: "PVOD", on: "", rt: "90%" },
    ],
    disc: [
      { date: "2026-12-04", t: "Disc From 2025", y: 2025, fmt: ["4K"], studio: "A24" },
    ],
    thr: [],
  };
  const prevOld = {
    films: [
      { k: "retained 2024|2024", t: "Retained 2024", y: 2024, vod: { date: "2026-06-01", type: "PVOD" }, cats: ["festival"], dop: [] },
      { k: "retained 2025|2025", t: "Retained 2025", y: 2025, vod: { date: "2026-08-01", type: "PVOD" }, cats: ["arthouse"], dop: [] },
      { k: "retained 2026|2026", t: "Retained 2026", y: 2026, vod: { date: "2026-09-01", type: "PVOD" }, cats: ["festival"], dop: [] },
    ],
    cache: {},
  };
  const built = H.buildFilms({ releases: relYears, fest: { festivals: [], filmInfo: {} }, wl, prev: prevOld, today });
  const names = built.map((f) => f.t);
  ok(
    !names.includes("Film From 2024")
      && !names.includes("Film From 2025")
      && !names.includes("Disc From 2025")
      && !names.includes("Retained 2024")
      && !names.includes("Retained 2025")
      && names.includes("Film From 2026")
      && names.includes("Film From 2027")
      && names.includes("Retained 2026"),
    "buildFilms() and retain() exclude 2024 and 2025 films and retain 2026+ releases"
  );
}

{
  const records = [
    { k: "metadata match|2026", t: "Metadata Match", y: 2026, imdb: "tt1000001", dir: [], dop: [], cats: ["festival"] },
    { k: "year match|2026", t: "Year Match", y: 2026, imdb: "tt1000002", dir: ["Existing Director"], dop: [], cats: ["festival"] },
  ];
  const metadata = { films: [
    { t: "Metadata Match (film)", y: 2027, im: "tt1000001", img: "https://image.tmdb.org/t/p/w342/metadata.jpg", dir: ["Shared Director"], dop: ["Shared DoP"] },
    { t: "Year Match", y: 2026, img: "https://upload.wikimedia.org/year-match.jpg", dir: ["Other Director"], dop: ["Year DoP"] },
  ] };
  const stats = H.applySharedMetadata(records, metadata, wl);
  ok(stats.matched === 2 && records[0].img.endsWith("/metadata.jpg") && records[0].dir.includes("Shared Director") && records[0].dop.some((x) => x.n === "Shared DoP"), "shared metadata matches by IMDb ID first and restores poster, director and DoP");
  ok(records[1].dir.includes("Existing Director") && records[1].dir.includes("Other Director") && records[1].dop.some((x) => x.n === "Year DoP"), "shared metadata merges credits by exact title and year without replacing existing names");
}
{
  const current = { k: "fatherland|2026", t: "Fatherland", y: 2026, cats: ["festival"], dop: [] };
  const legacyPrev = { films: [{ ...current, img: "wrong-1994.jpg", imdb: "tt0109779", sig: { imdbRating: 6.1 } }], cache: {} };
  const legacyRetained = H.retain([{ ...current }], legacyPrev, today);
  const verifiedPrev = {
    films: [{ ...current, img: "fatherland-2026.jpg", imdb: "tt37304295", verRev: H.VERIFY_REV }],
    cache: { "fatherland|2026": { identity: { title: "Fatherland", year: 2026, imdb: "tt37304295" }, img: "fatherland-2026.jpg" } },
  };
  const verifiedRetained = H.retain([{ ...current }], verifiedPrev, today);
  ok(!legacyRetained[0].img && !legacyRetained[0].imdb && !legacyRetained[0].sig, "legacy Home Video metadata without identity is not carried into the next run");
  ok(verifiedRetained[0].img === "fatherland-2026.jpg" && verifiedRetained[0].imdb === "tt37304295", "Home Video retains metadata only when its stored title/year/IMDb identity matches");
}

{
  const records = [
    { t: "Twin Film", y: 2026, im: "tt2000001", img: "https://example.com/first.jpg" },
    { t: "Twin Film", y: 2026, im: "tt2000002", img: "https://example.com/second.jpg" },
  ];
  const noId = { t: "Twin Film", y: 2026, dir: [], dop: [] };
  const exactId = { t: "Twin Film", y: 2026, imdb: "tt2000002", dir: [], dop: [] };
  H.applySharedMetadata([noId, exactId], { films: records }, wl);
  ok(!noId.img && exactId.img === "https://example.com/second.jpg", "same-title same-year shared metadata is skipped when ambiguous, but an exact IMDb match is used");
}

{
  const f = { t: "Wikidata Credits", y: 2026, imdb: "tt1000003", dir: [], dop: [] };
  const fakeFetch = async (url) => {
    if (!url.includes("query.wikidata.org/sparql")) return null;
    return { results: { bindings: [
      { imdb: { value: "tt1000003" }, directorLabel: { value: "Verified Director" }, dopLabel: { value: "Verified DoP" } },
      { imdb: { value: "tt1000003" }, directorLabel: { value: "Co-director" }, dopLabel: { value: "Second DoP" } },
      { imdb: { value: "tt1000003" }, directorLabel: { value: "Q113990990" }, dopLabel: { value: " Q134742614 " } },
    ] } };
  };
  const stats = await H.fillWikidataCredits([f], fakeFetch, wl);
  ok(!f.dir.includes("Q113990990") && !f.dop.some(d => d.n.trim() === "Q134742614"), "unresolved Wikidata labels are not credited as people");
  ok(stats.directors === 2 && stats.cinematographers === 2 && f.dir.includes("Verified Director") && f.dop.some((x) => x.n === "Verified DoP"), "Wikidata credits fill all IMDb-matched directors and cinematographers");
}


// Mock TMDB + OMDb enrichment test (including original_title)
{
  const fakeFetch = async (u) => {
    if (/\/search\/movie/.test(u)) return { results: [{ id: 999, title: "Enriched Arthouse Film", release_date: "2026-05-10" }] };
    if (/\/movie\/999/.test(u)) return {
      id: 999, title: "Enriched Arthouse Film", original_title: "Le Film Enrichi", release_date: "2026-05-10", imdb_id: "tt7654321",
      budget: 8000000, revenue: 28000000, vote_average: 7.5, vote_count: 420,
      poster_path: "/poster.jpg", production_companies: [{ name: "NEON" }, { name: "Film4" }],
      credits: { crew: [{ job: "Director", name: "Indie Auteur" }, { job: "Director of Photography", name: "Roger Deakins" }] },
    };
    if (/omdbapi\.com/.test(u)) return {
      Response: "True", imdbID: "tt7654321", Metascore: "82", imdbRating: "7.7", imdbVotes: "12,400",
      Ratings: [{ Source: "Rotten Tomatoes", Value: "94%" }], BoxOffice: "$28,000,000",
    };
    return null;
  };
  const { entry, tmdbOk, omdbOk } = await H.enrichFilm({ t: "Enriched Arthouse Film", y: 2026 }, null, fakeFetch, { tmdbKey: "k", omdbKey: "o", today });
  ok(tmdbOk && omdbOk && entry.imdb === "tt7654321" && entry.ot === "Le Film Enrichi" && entry.rt === 94 && entry.mc === 82 && entry.companies.includes("NEON") && entry.dop[0] === "Roger Deakins", "TMDB + OMDb enrichment populates original_title, companies, ratings, credits, IMDb ID");

  const films = H.buildFilms({ releases, fest, wl, cache: { "enriched arthouse film|2026": entry }, prev: null, today });
  const by = Object.fromEntries(films.map((f) => [f.t, f]));
  const ef = by["Enriched Arthouse Film"];
  ok(ef && ef.ot === "Le Film Enrichi" && ef.cats.includes("arthouse") && ef.cats.includes("acclaimed") && ef.cats.includes("blockbuster") && ef.cats.includes("watchlist_dop") && ef.dop[0].s === "roger-deakins" && ef.imdb === "tt7654321", "enriched film qualifies for Arthouse, Acclaimed, Box Office & Watchlist DoP");
  ok(by["Festival Gem"] && by["Festival Gem"].cats.includes("festival") && by["Festival Gem"].cats.includes("awards"), "festival / award film qualified");
  ok(!by["Big Studio Film"], "unqualified studio film without box office/acclaim/festival/watchlist DoP is excluded");
  ok(by["Low Budget Sleeper Hit"] && by["Low Budget Sleeper Hit"].cats.includes("blockbuster"), "low-budget box-office winner qualified without budget floor");
  ok(by["Critics Choice Indie"] && by["Critics Choice Indie"].cats.includes("acclaimed") && by["Critics Choice Indie"].cats.includes("arthouse"), "critically acclaimed & MUBI arthouse film qualified");
  ok(by["Arthouse Indie"] && by["Arthouse Indie"].cats.includes("arthouse"), "A24 new film qualified as arthouse");
  ok(!by["Direct To Video Filler"] && !by["Boutique Disc"] && !by["Old Classic"], "unqualified direct-to-VOD filler, boutique discs, and older catalogue titles are excluded");
  ok(by["Arthouse Supplement"] && by["Arthouse Supplement"].src === "festivals" && !by["Old Supplement"], "festival supplement added within 12 months");
}

ok(
  H.blockbuster({ info: { bud: "$5 million", gro: "$45 million" }, y: 2026, today })
    && !H.blockbuster({ info: { gro: "$4 million" }, studio: "A24", y: 2026, today })
    && !H.blockbuster({ studio: "Lionsgate", y: 2026, today })
    && !H.blockbuster({ info: { gro: "$50 million", rt: "48%", imdbRating: "5.4" }, y: 2026, today }),
  "box office thresholds require real gross/budget and enforce quality floor"
);
ok(H.acclaimed({ info: { imdbRating: "7.6" } }) && H.acclaimed({ info: { mc: 74 } }) && !H.acclaimed({ extra: { imdbRating: 8.5, imdbVotes: 20 } }) && !H.acclaimed({ info: { rt: "52%", imdbRating: "6.1" } }), "critic & audience acclaim thresholds block low-vote noise");
ok(
  H.arthouse({ studio: "A24" })
    && H.arthouse({ on: "MUBI" })
    && H.arthouse({ extra: { companies: ["Arte France Cinéma"] } })
    && !H.arthouse({ extra: { companies: ["Film4", "Warner Bros. Pictures"] } })
    && !H.arthouse({ studio: "Arrow" })
    && !H.arthouse({ studio: "A24", info: { rt: "57%", imdbRating: "5.5", mc: "48" } }),
  "arthouse distributor matching excludes major studio co-productions and low-rated titles"
);
{
  const theatricalFlop = { t: "Low Rated Theatrical Flop", cats: ["blockbuster", "arthouse"], sig: { gro: 25e6, rt: 45, imdbRating: 5.5 } };
  const vodFlop = { t: "Low Rated VOD Release", vod: { date: "2026-12-10", type: "PVOD" }, cats: ["blockbuster", "arthouse"], sig: { gro: 25e6, rt: 45, imdbRating: 5.5 } };
  const festDivisive = { t: "Divisive Festival Film", cats: ["festival", "arthouse"], sig: { rt: 45, imdbRating: 5.5 } };
  ok(
    !H.recheckFilmQualification(theatricalFlop)
      && !H.recheckFilmQualification(vodFlop) && vodFlop.cats.length === 0
      && H.recheckFilmQualification(festDivisive) && festDivisive.cats.join(",") === "festival",
    "quality floor drops low-rated titles without exempt badges while keeping festival films"
  );
}

// Same-title films must never be guessed from a single TMDb search result.
{
  const noYearCalls = [], wrongYearCalls = [];
  const noYearFetch = async (url) => { noYearCalls.push(url); return { results: [{ id: 1994, title: "Fatherland", release_date: "1994-01-01" }] }; };
  const wrongYearFetch = async (url) => {
    wrongYearCalls.push(url);
    if (url.includes("/search/movie")) return { results: [{ id: 1994, title: "Fatherland", release_date: "1994-01-01" }] };
    if (url.includes("/movie/1994")) return { id: 1994, title: "Fatherland", original_title: "Fatherland", release_date: "1994-01-01", poster_path: "/old.jpg" };
    return null;
  };
  const noYear = await H.enrichFilm({ t: "Fatherland" }, null, noYearFetch, { tmdbKey: "k", today });
  const wrongYear = await H.enrichFilm({ t: "Fatherland", y: 2026 }, null, wrongYearFetch, { tmdbKey: "k", today });
  ok(!noYearCalls.length && !noYear.tmdbOk && !noYear.entry.img, "no-year title-only Home Video enrichment is skipped");
  ok(wrongYearCalls.some(url => url.includes("/search/movie")) && !wrongYear.tmdbOk && !wrongYear.entry.img, "Fatherland 1994 is rejected when enriching Fatherland 2026");
}
{
  const calls = [];
  const wrongId = await H.enrichFilm({ t: "Fatherland", y: 1994, imdb: "tt37304295" }, null, async (url) => {
    calls.push(url);
    if (url.includes("/find/tt37304295")) return { movie_results: [{ id: 2026, title: "Fatherland", release_date: "2026-05-14" }] };
    return null;
  }, { tmdbKey: "k", today });
  ok(!calls.some((url) => url.includes("/search/movie")) && !wrongId.tmdbOk && !wrongId.entry.img, "a mismatched IMDb/year pair is not replaced by a title search");
}

// Strict release matching, BitSearch modern/magnet parser, Torrents-CSV & SolidTorrents JSON APIs, TPB fallback
{
  ok(
    H.matchesTitleYear("[TGx] Fatherland.2026.1080p.MUBI.WEB-DL.H264", "Fatherland", 2026)
      && H.matchesTitleYear("www.UIndex.org - Fatherland (2026) 1080p WEB-DL", "Fatherland", 2026)
      && H.matchesTitleYear("Fatherland AKA Vaterland 2026 1080p WEB-DL", "Fatherland", 2026)
      && !H.matchesTitleYear("Fatherland 1994 1080p BluRay", "Fatherland", 2026)
      && !H.matchesTitleYear("Jimmy Kimmel 2026 1080p WEB-DL", "Jimmy", 2026),
    "matchesTitleYear() handles leading group tags & AKA titles while rejecting remakes and prefix collisions"
  );

  // BitSearch modern /info/ and magnet dn= HTML parsing
  const bsModern = `<div class="card"><a href="/info/abc123">Fatherland.2026.1080p.MUBI.WEB-DL.DDP5.1.H264</a><span>2.91 GB</span><span class="text-green-500">17</span></div>`;
  const bsMagnet = `<div class="card"><span>3.10 GB</span><span>Seeders: 22</span><a href="magnet:?xt=urn:btih:0123456789abcdef&amp;dn=Fatherland.2026.2160p.MUBI.WEB-DL.H265">Magnet</a></div>`;
  const hModern = H.parseBitsearch(bsModern, { t: "Fatherland", y: 2026 });
  const hMagnet = H.parseBitsearch(bsMagnet, { t: "Fatherland", y: 2026 });
  ok(hModern.length === 1 && hModern[0].quality === "1080p WEB-DL" && hModern[0].seeds === 17 && hMagnet.length === 1 && hMagnet[0].quality === "2160p WEB-DL" && hMagnet[0].seeds === 22, "parseBitsearch() handles modern /info/ anchors and magnet dn= fallback");

  // Torrents-CSV verifies clean releases even when HTML trackers are Cloudflare-blocked
  const csvRes = await H.verifyTorrent(
    { t: "Fatherland", y: 2026, imdb: "tt37304295" },
    async (url) => {
      if (url.includes("torrents-csv.com")) return { torrents: [{ name: "Fatherland.2026.1080p.MUBI.WEB-DL.H264", size_bytes: 2800000000, seeders: 14 }] };
      return null;
    },
    { fetchText: async () => ({ ok: false, status: 403, text: "Just a moment...", blocked: true, err: false }) }
  );
  ok(csvRes.ok && csvRes.best === "1080p WEB-DL" && csvRes.src.includes("Torrents-CSV") && csvRes.seeds === 14, "verifyTorrent() detects clean releases via Torrents-CSV when HTML trackers are 403-blocked");

  // TPB falls back to Title+Year when IMDb query returns empty, and ignores mismatched IMDb IDs
  const tpbRes = await H.verifyTorrent(
    { t: "Fatherland", y: 2026, imdb: "tt37304295" },
    async (url) => {
      if (url.includes("apibay.org/q.php?q=tt37304295")) return [{ id: "0", name: "No results returned" }];
      if (url.includes("apibay.org/q.php?q=Fatherland%202026&cat=200")) return [
        { id: "10", imdb: "tt0109779", category: "207", size: "2500000000", seeders: "20", name: "Fatherland.2026.1080p.WEB-DL.H264" },
        { id: "11", imdb: "", category: "207", size: "2400000000", seeders: "12", name: "[TGx] Fatherland.2026.1080p.MUBI.WEB-DL.DDP5.1.H264" },
      ];
      return { hits: [] };
    },
    { fetchText: async () => ({ ok: true, status: 200, text: "<html></html>", blocked: false, err: false }) }
  );
  ok(tpbRes.ok && tpbRes.best === "1080p WEB-DL" && tpbRes.src.includes("The Pirate Bay") && tpbRes.seeds === 12, "verifyTorrent() falls back to TPB Title+Year when IMDb tag is missing, while rejecting wrong IMDb IDs");

  // BitSearch SSR cards with Tailwind space-x-2 mb-2 classes and data-swarm-field="seeders"
  const bsTailwind = `<div class="flex items-center space-x-2 mb-2"><h3 class="text-base"><a href="/torrent/6b1ed10cbb8335be8b8c9c6e" data-listed-torrent="6b1ed10cbb8335be8b8c9c6e">Fatherland.2026.1080p.WEBRip.x264.AAC.mp4</a></h3></div><div class="torrent-result-meta"><span><i class="fas fa-download"></i><span>4.24 GB</span></span></div><div class="torrent-result-meta"><span class="text-green-600"><i class="fas fa-arrow-up"></i><span class="font-medium"><span data-swarm-id="6b1ed10cbb8335be8b8c9c6e" data-swarm-field="seeders">102</span></span><span>seeders</span></span></div>`;
  const bsTailwindSmall = `<div class="flex items-center space-x-2 mb-2"><a href="/torrent/6b1ed10cbb8335be8b8c9c6f">Fatherland.2026.1080p.WEBRip.x264.mp4</a></div><div><span>180 MB</span></div><div><span data-swarm-field="seeders">50</span></div>`;
  const hTw = H.parseBitsearch(bsTailwind, { t: "Fatherland", y: 2026 });
  const hTwSmall = H.parseBitsearch(bsTailwindSmall, { t: "Fatherland", y: 2026 });
  ok(hTw.length === 1 && hTw[0].quality === "1080p WEBRip" && hTw[0].seeds === 102 && hTwSmall.length === 0, "parseBitsearch() reads data-swarm-field seeders and ignores Tailwind mb-2 class while keeping <300MB floor");

  // Knaben liveSeeders fallback when static seeders === 0 (still blocking CAM/480p/<300MB)
  const knabenRes = await H.verifyTorrent(
    { t: "Fatherland", y: 2026, imdb: "tt37304295" },
    async (url) => {
      if (url.includes("api.knaben.org")) return {
        hits: [
          { title: "Fatherland 2026 1080p HDCAM x264", category: "Movies / HD", bytes: 2000000000, seeders: 0, liveSeeders: 500 },
          { title: "Fatherland 2026 480p WEBRip x264", category: "Movies / SD", bytes: 900000000, seeders: 0, liveSeeders: 200 },
          { title: "Fatherland 2026 1080p WEB-DL sample", category: "Movies / HD", bytes: 150000000, seeders: 0, liveSeeders: 120 },
          { title: "Fatherland 2026 2160p AMZN WEB-DL DDP5 1 H 265-CHORTLE", category: "Movies / UHD", bytes: 9425975044, seeders: 0, liveSeeders: 158 },
        ],
      };
      return null;
    },
    { fetchText: async () => ({ ok: false, status: 403, text: "Just a moment...", blocked: true, err: false }) }
  );
  ok(knabenRes.ok && knabenRes.best === "2160p WEB-DL" && knabenRes.src.includes("Knaben") && knabenRes.seeds === 158, "verifyTorrent() uses Knaben liveSeeders when static seeders is 0 while keeping CAM/480p/<300MB filters strict");
}

// Offline script run check (all 10 new 2026+ VOD/Disc + festival supplement films kept)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hv-"));
try {
  fs.mkdirSync(path.join(tmp, "data"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "data/releases.json"), JSON.stringify(releases));
  fs.writeFileSync(path.join(tmp, "data/festivals.json"), JSON.stringify(fest));
  fs.writeFileSync(path.join(tmp, "data/watchlist.json"), JSON.stringify(wl));
  const run = () => spawnSync(process.execPath, [path.join(ROOT, "scripts/fetch-home-video.mjs")], { env: { ...process.env, HV_ROOT: tmp, HV_TODAY: today, TMDB_API_KEY: "", TMDB_TOKEN: "", OMDB_API_KEY: "" }, encoding: "utf8" });
  const o = run();
  const out = JSON.parse(fs.readFileSync(path.join(tmp, "data/home-video.json"), "utf8"));
  ok(o.status === 0 && out.films.length === 6 && out.films.every((f) => (f.cats || []).length > 0), "fetch-home-video writes only curated qualifying 2026+ titles cleanly offline (6 films): " + o.stdout.trim());

  // Both the cache and shared index feed the next refresh, even when Wikidata is offline.
  const film = out.films.find(x => x.t === "Arthouse Indie");
  const cached = out.cache[film.k];
  cached.dir = ["Simon Hynd", "Q113990990"];
  cached.dop = ["Q134742614"];
  cached.qid = "Q12345";
  fs.writeFileSync(path.join(tmp, "data/home-video.json"), JSON.stringify(out));
  fs.writeFileSync(path.join(tmp, "data/film-metadata.json"), JSON.stringify({ films: [
    { t: film.t, y: film.y, dir: ["Q137218816"], dop: ["Álvaro Gutiérrez", "Q115272117"] }
  ] }));
  const rerun = run();
  const refreshed = JSON.parse(fs.readFileSync(path.join(tmp, "data/home-video.json"), "utf8"));
  const row = refreshed.films.find(x => x.k === film.k), saved = refreshed.cache[film.k];
  ok(rerun.status === 0 && row.dir.includes("Simon Hynd") && row.dop.some(d => d.n === "Álvaro Gutiérrez")
    && saved.qid === "Q12345" && !/Q\d+/.test(JSON.stringify([row.dir, row.dop, saved.dir, saved.dop])),
    "refresh removes stale QIDs from director and DoP names only, preserving real credits and identity");

  // Exercise the production TV branch (HV_ROOT skips it), with isolated data and no network.
  fs.mkdirSync(path.join(tmp, "scripts"));
  fs.copyFileSync(path.join(ROOT, "scripts/fetch-home-video.mjs"), path.join(tmp, "scripts/fetch-home-video.mjs"));
  for (const dir of ["js", "scripts/lib"]) fs.symlinkSync(path.join(ROOT, dir), path.join(tmp, dir), "junction");
  const show = { t: "The Pitt", im: "tt31938062", gates: ["acclaimed"], seasons: [{n:2,s:today}], next: { s: 2, e: 4, d: today } };
  fs.writeFileSync(path.join(tmp, "data/tv.json"), JSON.stringify({ series: [show, {
    ...show, t: "Another Show", im: "tt1234567"
  }] }));
  fs.writeFileSync(path.join(tmp, "offline.mjs"), `
    globalThis.fetch = async url => {
      const id = new URL(url).searchParams.get("imdb_id");
      if (id) return Response.json({ torrents: [{ title: (id === "31938062" ? "The.Pitt" : "Another.Show") + ".S02E04.1080p.WEB-DL" }] });
      if (url === "https://opensubtitles-v3.strem.io/subtitles/series/tt31938062:2:4.json")
        return Response.json({ subtitles: [{ lang: "eng" }, { lang: "vie" }] });
      return new Response(null, { status: 503 });
    };
  `);
  const tvRun = spawnSync(process.execPath, ["--import", "./offline.mjs", "scripts/fetch-home-video.mjs"], {
    cwd: tmp, encoding: "utf8", env: { HV_TODAY: today, HV_DRY_RUN: "1", HV_SKIP_VERIFY: "1", HV_SKIP_METADATA_LOOKUP: "1" }
  });
  const alerts = JSON.parse(fs.readFileSync(path.join(tmp, "data/home-video.json"), "utf8")).alerts;
  ok(tvRun.status === 0 && alerts.some(a => a.id === "tv_ep:tt31938062:s02e04" && a.sub.en && a.sub.vi)
    && !alerts.some(a => a.id === "sub_vi:tt31938062:s02e04"),
    "TV build checks JSON subtitles for the exact episode and saves only the episode alert" + (tvRun.status ? tvRun.stderr : ""));
  ok(alerts.some(a => a.id === "tv_ep:tt1234567:s02e04" && !a.sub.vi)
    && !alerts.some(a => a.id === "sub_vi:tt1234567:s02e04"),
    "subtitle outage keeps the episode alert without claiming Vietnamese subtitles");
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

// cleanFilmTitle(), applySharedMetadata() original title + diacritic director dedup, and fillLink() year-suffix stripping
{
  ok(
    H.cleanFilmTitle("Spider-Man: Brand New Day ( 2026 )") === "Spider-Man: Brand New Day"
      && H.cleanFilmTitle("You Can See Everything (secret screening)") === "You Can See Everything"
      && H.matchesTitleYear("Spider-Man.Brand.New.Day.2026.2160p.WEB-DL", "Spider-Man: Brand New Day ( 2026 )", 2026),
    "cleanFilmTitle() strips stray ( YYYY ) / screening suffixes so title-year matching and queries succeed"
  );
  const fMeta = [{ k: "fatherland|2026", t: "Fatherland", y: 2026, imdb: "tt37304295", dir: ["Pawel Pawlikowski"], dop: [], cats: ["festival"] }];
  H.applySharedMetadata(fMeta, { films: [{ t: "Fatherland", y: 2026, im: "tt37304295", o: "Vaterland", dir: ["Paweł Pawlikowski", "Pawel Pawlikowski"] }] }, wl);
  ok(fMeta[0].ot === "Vaterland" && fMeta[0].dir.length === 1 && fMeta[0].dir[0] === "Paweł Pawlikowski", "applySharedMetadata() copies original title (o -> ot) and deduplicates diacritic/ASCII director names");
  const dirtyLink = fillLink(TORRENT_LINKS[0], { t: "Spider-Man: Brand New Day ( 2026 )", y: 2026 });
  ok(dirtyLink && /Spider-Man%3A%20Brand%20New%20Day%202026/.test(dirtyLink.href) && !/2026.*2026/.test(dirtyLink.href), "fillLink() strips stray ( 2026 ) suffix before building torrent/subtitle search URLs");
}

// Verified 2026 link templates (8 torrent + 7 subtitle)
{
  const f = { t: "Festival Gem", y: 2026, imdb: "tt0123456" }, g = { t: "No Id Film", y: 2026 };
  const T = TORRENT_LINKS.map((t) => fillLink(t, f)), Tg = TORRENT_LINKS.map((t) => fillLink(t, g));
  const S = SUBTITLE_LINKS.map((t) => fillLink(t, f)), Sg = SUBTITLE_LINKS.map((t) => fillLink(t, g));
  ok(
    T.length === 8
      && T.some((l) => /knaben\.org\/search\/Festival%20Gem%202026/.test(l.href))
      && T.some((l) => /ext\.to\/browse\/\?imdb_id=tt0123456$/.test(l.href))
      && Tg.some((l) => /ext\.to\/browse\/\?q=No%20Id%20Film%202026$/.test(l.href))
      && T.some((l) => /therarbg\.com\/get-posts\/keywords:tt0123456\/$/.test(l.href))
      && Tg.some((l) => /therarbg\.com\/get-posts\/keywords:No%20Id%20Film%202026\/$/.test(l.href))
      && T.some((l) => /uindex\.org\/search\.php\?search=Festival%20Gem%202026/.test(l.href))
      && T.some((l) => /bt4gprx\.com\/search\?q=Festival%20Gem%202026/.test(l.href))
      && T.some((l) => /bitsearch\.eu\/search\?q=Festival%20Gem%202026/.test(l.href))
      && T.some((l) => /thepiratebay\.org\/search\.php\?q=tt0123456$/.test(l.href))
      && Tg.some((l) => /thepiratebay\.org\/search\.php\?q=No%20Id%20Film%202026&cat=200$/.test(l.href))
      && T.some((l) => /1337x\.to\/category-search\/Festival%20Gem%202026\/Movies\/1\/$/.test(l.href)),
    "8 verified torrent search links generated cleanly"
  );
  ok(!T.some((l) => /btdig|torrentgalaxy|yts\.mx|rutracker|whentostream|blu-ray\.com/.test(l.href)), "dead torrent domains, RuTracker & Watch/Buy links removed");
  ok(
    S.length === 7
      && S.some((l) => /subdl\.com\/search\/tt0123456$/.test(l.href))
      && Sg.some((l) => /subdl\.com\/search\/No%20Id%20Film%202026$/.test(l.href))
      && S.some((l) => /subsource\.net\/search\?q=tt0123456$/.test(l.href))
      && Sg.some((l) => /subsource\.net\/search\?q=No%20Id%20Film%202026$/.test(l.href))
      && S.some((l) => /sublanguageid-vie\/imdbid-123456$/.test(l.href))
      && S.some((l) => /subtitlecat\.com\/index\.php\?search=/.test(l.href)),
    "7 verified subtitle search links generated cleanly"
  );
}

// Two-tier cooldown, hot release window, verification priority, release-date change retry, retain preservation, and 10-verifier diagnostic
{
  const nowDay = "2026-12-25";
  const nowMs = Date.parse("2026-12-25T05:00:00Z");
  ok(
    H.isInHotWindow({ vod: { date: "2026-12-25" } }, nowDay)
      && H.isInHotWindow({ vod: { date: "2026-12-18" } }, nowDay)
      && H.isInHotWindow({ disc: { date: "2026-12-27" } }, nowDay)
      && !H.isInHotWindow({ vod: { date: "2026-12-17" } }, nowDay)
      && !H.isInHotWindow({ disc: { date: "2026-12-28" } }, nowDay),
    "hot release window covers [today - 7d, today + 2d] across PVOD, VOD and Disc dates"
  );

  ok(
    H.hasHomeRelease({ vod: { date: "2026-12-25" } })
      && H.hasHomeRelease({ disc: { date: "2027-02-23" } })
      && !H.hasHomeRelease({ th: "2026-12-10" })
      && H.verifyPriority({ vod: { date: "2026-12-25" }, tor: { ok: false } }, nowDay) === 0
      && H.verifyPriority({ vod: { date: "2026-11-01" }, tor: { ok: false } }, nowDay) === 1
      && H.verifyPriority({ vod: { date: "2027-02-01" }, tor: { ok: false } }, nowDay) === 2
      && H.verifyPriority({ vod: { date: "2026-12-25" }, tor: { ok: true } }, nowDay) === 3,
    "hasHomeRelease and verifyPriority put hot-window and released unverified films ahead of upcoming and verified films"
  );

  const legacyCold = { verAt: nowDay, verRev: H.VERIFY_REV, tor: { ok: false }, vod: { date: "2026-10-01" } };
  const legacyHot = { verAt: nowDay, verRev: H.VERIFY_REV, tor: { ok: false }, vod: { date: "2026-12-25" } };
  const hotRecent = { verAt: nowDay, verTs: "2026-12-25T03:00:00Z", verVod: "2026-12-25", verDisc: "", verRev: H.VERIFY_REV, tor: { ok: false }, vod: { date: "2026-12-25" } };
  const hotDue = { ...hotRecent, verTs: "2026-12-25T01:30:00Z" };
  const dateChanged = { verAt: nowDay, verTs: "2026-12-25T04:30:00Z", verVod: "", verDisc: "", verRev: H.VERIFY_REV, tor: { ok: false }, vod: { date: "2027-01-15" } };
  const coldNextDay = { verAt: "2026-12-24", verTs: "2026-12-24T12:00:00Z", verVod: "2026-10-01", verDisc: "", verRev: H.VERIFY_REV, tor: { ok: false }, vod: { date: "2026-10-01" } };

  ok(!H.isDueVerify(legacyCold, nowDay, false, nowMs), "legacy unverified film outside hot window does not trigger mass re-verify on the same day");
  ok(H.isDueVerify(legacyHot, nowDay, false, nowMs), "legacy unverified film inside hot window (missing verTs) re-verifies immediately");
  ok(!H.isDueVerify(hotRecent, nowDay, false, nowMs), "hot-window unverified film waits 3 hours before re-verifying");
  ok(H.isDueVerify(hotDue, nowDay, false, nowMs), "hot-window unverified film re-verifies once >= 3 hours elapsed");
  ok(H.isDueVerify(dateChanged, nowDay, false, nowMs), "unverified film re-verifies immediately when recorded VOD/Disc date changes");
  ok(H.isDueVerify(coldNextDay, nowDay, false, nowMs), "cold-window unverified film re-verifies on the next day");

  // retain() preserves verTs and empty-string verVod/verDisc when VERIFY_REV matches
  const kept = H.retain(
    [{ k: "fatherland|2026", t: "Fatherland", y: 2026, cats: ["festival"], dop: [] }],
    { films: [{ k: "fatherland|2026", t: "Fatherland", y: 2026, cats: ["festival"], dop: [], verAt: nowDay, verTs: "2026-12-25T00:47:48Z", verVod: "", verDisc: "2027-02-23", verRev: H.VERIFY_REV }] },
    nowDay
  );
  ok(kept[0].verTs === "2026-12-25T00:47:48Z" && kept[0].verVod === "" && kept[0].verDisc === "2027-02-23", "retain() preserves verTs, verVod (including empty string) and verDisc");

  // verifyFilm() writes verTs, verVod, verDisc
  const vf = { t: "Fatherland", y: 2026, imdb: "tt37304295", vod: { date: "2026-12-25", type: "SVOD", on: "MUBI" }, disc: { date: "2027-02-23" } };
  await H.verifyFilm(vf, async () => null, { today: nowDay, nowIso: "2026-12-25T05:00:00Z", fetchText: async () => ({ ok: true, status: 200, text: "<html></html>", blocked: false, err: false }) });
  ok(vf.verTs === "2026-12-25T05:00:00Z" && vf.verVod === "2026-12-25" && vf.verDisc === "2027-02-23", "verifyFilm() stamps verTs, verVod and verDisc");

  // diagnoseTorrent() probes all 10 verifiers and captures pass hits + rejection reasons
  const diag = await H.diagnoseTorrent(
    { t: "Fatherland", y: 2026, imdb: "tt37304295" },
    async () => null,
    {
      fetchJSONRaw: async (url) => {
        if (url.includes("apibay.org")) return { ok: true, status: 200, blocked: false, err: false, data: [
          { id: "1", imdb: "tt37304295", category: "207", size: "2500000000", seeders: "15", name: "Fatherland.2026.1080p.WEB-DL.H264" },
          { id: "2", imdb: "tt37304295", category: "207", size: "1500000000", seeders: "8", name: "Fatherland.2026.1080p.HDCAM" },
        ] };
        return { ok: true, status: 200, blocked: false, err: false, data: { hits: [], torrents: [], results: [] } };
      },
      fetchText: async () => ({ ok: true, status: 200, text: "<html></html>", blocked: false, err: false }),
    }
  );
  const tpbDiag = diag.find((s) => s.site === "The Pirate Bay");
  ok(diag.length === 10 && tpbDiag.hits.length === 1 && tpbDiag.rejected.some((r) => r.reason === "reject_release_tag"), "diagnoseTorrent() reports all 10 verifiers with hits and rejection reasons");

  // Alert diffing (leak, new HD+ release, Blu-ray upgrade, VI/EN subtitles, dedup & MIN_YEAR=2026 floor)
  const prevSnap = {
    alerts: [{ id: "release:tt9000001", at: "2026-12-20T00:00:00Z", type: "release", t: "Already Alerted", y: 2026, sent: true }],
    films: [
      { k: "leak film|2026", t: "Leak Film", y: 2026, imdb: "tt9000010", cats: ["arthouse"], vod: { date: "2027-01-10", type: "PVOD", on: "MUBI" }, pvod: "2027-01-10", tor: { ok: false, best: "", tier: "", leak: false }, sub: { en: false, vi: false } },
      { k: "new drop|2026", t: "New Drop", y: 2026, imdb: "tt9000011", cats: ["acclaimed"], vod: { date: "2026-12-25", type: "SVOD", on: "MUBI" }, tor: { ok: false, best: "", tier: "", leak: false }, sub: { en: false, vi: false } },
      { k: "upgrade film|2026", t: "Upgrade Film", y: 2026, imdb: "tt9000012", cats: ["awards"], vod: { date: "2026-12-23", type: "PVOD" }, disc: { date: "2026-12-25", studio: "Criterion" }, tor: { ok: true, best: "1080p WEB-DL", tier: "vod", leak: false }, sub: { en: true, vi: false } },
      { k: "stale vod|2026", t: "Stale VOD Film", y: 2026, imdb: "tt9000013", cats: ["acclaimed"], vod: { date: "2026-12-22", type: "SVOD" }, tor: { ok: false }, sub: { en: false, vi: false } },
      { k: "low res|2026", t: "Low Res 720p", y: 2026, imdb: "tt9000014", cats: ["festival"], vod: { date: "2026-12-25", type: "SVOD" }, tor: { ok: false }, sub: { en: false, vi: false } },
      { k: "box office only|2026", t: "Box Office Only", y: 2026, imdb: "tt9000015", cats: ["blockbuster"], vod: { date: "2026-12-25", type: "PVOD" }, tor: { ok: false }, sub: { en: false, vi: false } },
      { k: "already alerted|2026", t: "Already Alerted", y: 2026, imdb: "tt9000001", cats: ["watchlist_dop"], vod: { date: "2026-12-24", type: "SVOD" }, tor: { ok: false }, sub: { en: false, vi: false } },
      { k: "old classic|2025", t: "Old Classic", y: 2025, imdb: "tt9000099", cats: ["acclaimed"], vod: { date: "2025-12-01", type: "SVOD" }, tor: { ok: false }, sub: { en: false, vi: false } },
    ],
  };
  const nextFilms = [
    { k: "leak film|2026", t: "Leak Film", y: 2026, imdb: "tt9000010", cats: ["arthouse"], vod: { date: "2027-01-04", type: "PVOD", on: "MUBI" }, pvod: "2027-01-04", tor: { ok: true, best: "2160p WEB-DL", tier: "vod", leak: true }, sub: { en: false, vi: false } },
    { k: "new drop|2026", t: "New Drop", y: 2026, imdb: "tt9000011", cats: ["acclaimed"], vod: { date: "2026-12-25", type: "SVOD", on: "MUBI" }, tor: { ok: true, best: "1080p WEB-DL", tier: "vod", leak: false }, sub: { en: true, vi: true } },
    { k: "upgrade film|2026", t: "Upgrade Film", y: 2026, imdb: "tt9000012", cats: ["awards"], vod: { date: "2026-12-23", type: "PVOD" }, disc: { date: "2026-12-25", studio: "Criterion" }, tor: { ok: true, best: "2160p REMUX", tier: "bluray", leak: false }, sub: { en: true, vi: true } },
    { k: "stale vod|2026", t: "Stale VOD Film", y: 2026, imdb: "tt9000013", cats: ["acclaimed"], vod: { date: "2026-12-22", type: "SVOD" }, tor: { ok: true, best: "1080p WEB-DL", tier: "vod", leak: false }, sub: { en: false, vi: false } },
    { k: "low res|2026", t: "Low Res 720p", y: 2026, imdb: "tt9000014", cats: ["festival"], vod: { date: "2026-12-25", type: "SVOD" }, tor: { ok: true, best: "720p WEB-DL", tier: "vod", leak: false }, sub: { en: false, vi: false } },
    { k: "box office only|2026", t: "Box Office Only", y: 2026, imdb: "tt9000015", cats: ["blockbuster"], vod: { date: "2026-12-25", type: "PVOD" }, tor: { ok: true, best: "1080p WEB-DL", tier: "vod", leak: false }, sub: { en: false, vi: false } },
    { k: "theater only|2026", t: "Avengers: Doomsday", y: 2026, imdb: "tt21357150", cats: ["acclaimed"], th: "2026-12-18", tor: { ok: true, best: "1080p WEB-DL", tier: "vod", leak: true }, sub: { en: false, vi: false } },
    { k: "already alerted|2026", t: "Already Alerted", y: 2026, imdb: "tt9000001", cats: ["watchlist_dop"], vod: { date: "2026-12-24", type: "SVOD" }, tor: { ok: true, best: "1080p WEB-DL", tier: "vod", leak: false }, sub: { en: false, vi: false } },
    { k: "old classic|2025", t: "Old Classic", y: 2025, imdb: "tt9000099", cats: ["acclaimed"], vod: { date: "2025-12-01", type: "SVOD" }, tor: { ok: true, best: "1080p BluRay", tier: "bluray", leak: false }, sub: { en: true, vi: true } },
  ];
  const dAlerts = H.diffAlerts(prevSnap, nextFilms, nowDay, "2026-12-25T06:00:00Z");
  const film = nextFilms[1], drop = dAlerts.find(a => a.type === "release");
  const scope = H.releaseScope({vod:[{...film,date:nowDay}]}, [], nowDay);
  ok(scope.includes(film) && !scope.includes({...film,imdb:"tt9999999"}) && !scope.includes(nextFilms[0])
    && !scope.includes({...film, media:"tv"}) && scope.accepts(drop, nextFilms)
    && !scope.accepts({...drop,imdb:"tt9999999"}, nextFilms), "Only current calendar films with matching identity qualify");
  ok(!H.diffAlerts(prevSnap,[{...film,media:"tv"}],nowDay).length, "TV cannot generate movie alerts");
  const replay = H.uniqueDrops([{...drop,id:"leak:old",type:"leak",sent:true}, {...drop,type:"sub_vi",id:"sub_vi:old"}],
    [{...drop,imdb:"",at:"2026-12-25T07:00:00Z"}], "2026-12-25T08:00:00Z");
  ok(replay.length === 1 && replay[0].sent, "Legacy subtitles removed and sent status survives leak to release and ID changes");
  const dTypes = dAlerts.map((a) => `${a.type}:${a.imdb}`);
  ok(
    dTypes.includes("leak:tt9000010")
      && !dTypes.includes("release:tt9000010")
      && dTypes.includes("release:tt9000011")
      && !dTypes.includes("sub_vi:tt9000011")
      && !dTypes.includes("sub_en:tt9000011")
      && dTypes.includes("upgrade:tt9000012")
      && !dTypes.includes("sub_vi:tt9000012")
      && !dTypes.some((x) => x.includes("tt9000013"))
      && !dTypes.some((x) => x.includes("tt9000014"))
      && !dTypes.some((x) => x.includes("tt9000015"))
      && !dTypes.includes("release:tt9000001")
      && !dTypes.some((x) => x.includes("tt21357150"))
      && !dTypes.some((x) => x.includes("tt9000099")),
    "diffAlerts() enforces 1080p+, curated filters (Acclaimed/Arthouse/Awards/Festival/Watchlist DoP), VOD <= +2d window, and VI Sub only"
  );

  // TV Series new-episode alerts: Anticipated/Acclaimed/Awards/Watchlist DoP, clean 1080p+, [-1d..+1d] air window + VI Sub
  const tvAlerts = H.diffTvAlerts(prevSnap.alerts, [
    { show: { t: "The Pitt", y: 2026, im: "tt31938062", net: "Max", gates: ["acclaimed", "awards"] }, season: 2, episode: 4, airDate: "2026-12-24", ok: true, best: "1080p WEB-DL", sub: { en: true, vi: true } },
    { show: { t: "Too Old Ep", y: 2026, im: "tt31938063", net: "HBO", gates: ["acclaimed"] }, season: 1, episode: 2, airDate: "2026-12-22", ok: true, best: "1080p WEB-DL", sub: { en: false, vi: false } },
    { show: { t: "Low Res TV", y: 2026, im: "tt31938064", net: "HBO", gates: ["watchlist_dop"] }, season: 1, episode: 1, airDate: "2026-12-25", ok: true, best: "720p WEB-DL", sub: { en: false, vi: false } },
    { show: { t: "Junk Reality", y: 2026, im: "tt31938065", net: "Netflix", gates: [] }, season: 1, episode: 1, airDate: "2026-12-25", ok: true, best: "1080p WEB-DL", sub: { en: false, vi: true } },
  ], nowDay, "2026-12-25T06:00:00Z");
  ok(
    tvAlerts.length === 1
      && tvAlerts.some((a) => a.type === "tv_ep" && a.ep === "S02E04" && a.imdb === "tt31938062")
      && !tvAlerts.some((a) => a.type === "sub_vi" && a.ep === "S02E04" && a.imdb === "tt31938062"),
    "diffTvAlerts() emits 1080p+ TV EP alerts only for qualified shows within [-1d..+1d] of episode air date"
  );

  // mergeAlerts() deduplicates, expires >30d items, and caps at 50
  const allNewAlerts = [...dAlerts, ...tvAlerts];
  const mergedAlerts = H.mergeAlerts(
    [
      { id: "release:tt0000old", at: "2026-10-01T00:00:00Z", type: "release", t: "Expired", y: 2026, sent: true },
      ...prevSnap.alerts,
    ],
    allNewAlerts,
    "2026-12-25T06:00:00Z"
  );
  ok(
    mergedAlerts.length === allNewAlerts.length + 1
      && !mergedAlerts.some((a) => a.id === "release:tt0000old")
      && H.diffAlerts({ films: nextFilms, alerts: mergedAlerts }, nextFilms, nowDay, "2026-12-25T10:00:00Z").length === 0,
    "mergeAlerts() keeps 30-day window without duplicates and prevents repeat alerts on the next run"
  );

  // Telegram message formatting & delivery (LEAK / NEW 1080p+ / TV EP / BLURAY / VI SUB; never EN SUB)
  const msg = H.formatTelegramMessage([...allNewAlerts, {type:"sub_vi", t:"legacy"}]);
  ok(
    msg.includes("[LEAK]") && msg.includes("[NEW 1080p+]") && msg.includes("[TV EP]") && msg.includes("The Pitt S02E04") && msg.includes("[BLURAY]")
      && !msg.includes("[VI SUB]") && !msg.includes("[EN SUB]")
      && msg.includes("https://ngnmphuc.github.io/dop-gazette/#releases")
      && msg.length <= 3500,
    "formatTelegramMessage() renders LEAK/NEW 1080p+/TV EP/BLURAY (no subtitle alerts) under 3500 chars"
  );
  const skipNoTok = await H.sendTelegramAlerts(allNewAlerts, async () => { throw new Error("should not call"); }, { token: "", chatId: "" });
  ok(skipNoTok.skipped && !skipNoTok.ok, "sendTelegramAlerts() skips cleanly when token or chatId is missing");

  const fail500 = await H.sendTelegramAlerts(allNewAlerts, async () => ({ ok: false, status: 500 }), { token: "tok", chatId: "123" });
  ok(!fail500.ok && !fail500.skipped && fail500.status === 500 && allNewAlerts.every((a) => !a.sent), "sendTelegramAlerts() never throws on HTTP 500 and leaves alerts unsent");

  let tgPayload = null;
  const okSend = await H.sendTelegramAlerts(
    allNewAlerts,
    async (url, opts) => { tgPayload = { url, body: JSON.parse(opts.body) }; return { ok: true, status: 200 }; },
    { token: "tok123", chatId: "999" }
  );
  const skipAlreadySent = await H.sendTelegramAlerts(allNewAlerts, async () => { throw new Error("should not resend"); }, { token: "tok123", chatId: "999" });
  ok(
    okSend.ok && okSend.count === allNewAlerts.length
      && tgPayload && tgPayload.url === "https://api.telegram.org/bottok123/sendMessage"
      && tgPayload.body.chat_id === "999" && tgPayload.body.parse_mode === "HTML" && tgPayload.body.disable_web_page_preview === true
      && allNewAlerts.every((a) => a.sent === true)
      && skipAlreadySent.skipped,
    "sendTelegramAlerts() sends one HTML message for curated film drops, TV episodes, marks them sent, and skips on replay"
  );
}

// HC WEB-DL leak acceptance (lower priority than clean WEB-DL; CAM/TS/480p/PT-BR Dub still rejected)
{
  const hc = H.evalReleaseQuality("Digger.2026.HC.1080p.WEB-DL.AAC5.1.H.264-DUDU");
  const clean = H.evalReleaseQuality("Digger.2026.1080p.WEB-DL.DDP5.1.H.264-FLUX");
  const cam = H.evalReleaseQuality("Digger.2026.1080p.HDCAM.x264");
  const sd = H.evalReleaseQuality("Digger.2026.480p.WEB-DL.x264");
  const dub = H.evalReleaseQuality("DUNE: PART THREE (2026) 1080p WEB-DL [PT-BR Dub]");
  ok(
    hc && hc.quality === "1080p WEB-DL (HC)"
      && clean && clean.quality === "1080p WEB-DL" && clean.score > hc.score
      && !cam && !sd && !dub,
    "evalReleaseQuality() accepts HC 1080p WEB-DL leaks below clean WEB-DL while still rejecting CAM, 480p, and [PT-BR Dub]"
  );
}

// Knaben Movies category filter (3000000), multi-word y-1 fallback (The Librarians), and single-word y-1 guard (Bunker)
{
  const knabenBodies = [];
  const res = await H.verifyTorrent(
    { t: "The Librarians", y: 2026, imdb: "tt34966678" },
    async (url, opts) => {
      if (url.includes("api.knaben.org/v1")) {
        const body = JSON.parse(opts.body);
        knabenBodies.push(body);
        if (body.query === "The Librarians 2025") {
          return { hits: [{ title: "The Librarians (2025) [1080p] [WEBRip] [x265] [10bit]", bytes: 1900000000, seeders: 53 }] };
        }
        return { hits: [] };
      }
      return null;
    },
    { fetchText: async () => ({ ok: true, status: 200, text: "<html></html>", blocked: false, err: false }) }
  );
  const bunkerQueries = [];
  await H.verifyTorrent(
    { t: "Bunker", y: 2026, imdb: "tt36770512" },
    async (url, opts) => {
      if (url.includes("api.knaben.org/v1")) bunkerQueries.push(JSON.parse(opts.body).query);
      return { hits: [] };
    },
    { fetchText: async () => ({ ok: true, status: 200, text: "<html></html>", blocked: false, err: false }) }
  );
  ok(
    res.ok && res.best === "1080p WEBRip" && res.seeds === 53
      && knabenBodies.length >= 2
      && knabenBodies.every((b) => Array.isArray(b.categories) && b.categories[0] === 3000000)
      && knabenBodies.some((b) => b.query === "The Librarians 2025")
      && !bunkerQueries.includes("Bunker 2025"),
    "verifyTorrent() restricts Knaben to Movies (3000000), falls back to y-1 for multi-word titles, and avoids y-1 on single-word titles"
  );
}

// Verify in-theater titles for DCP and keep pre-premiere checks.
// Theatrical DCP detection across a calendar rollover, with no VOD or disc date.
{
  const name = "Avengers.Doomsday.2026.2160p.DCP.SDR.AC3.H265-AOC";
  const date = "2027-01-02", now = Date.parse(date + "T06:17:00Z");
  const film = { t: "Avengers: Doomsday", y: 2026, imdb: "tt21357150", th: "2026-12-18",
    firstRel: "2026-12-16", kept: 1, src: "releases", verRev: H.VERIFY_REV,
    verAt: date, verTs: date + "T03:23:00Z", tor: { ok: false } };
  const scope = H.releaseScope({}, [], date);
  ok(scope.includes(film) && !scope.includes({...film, imdb:""}) &&
    !H.releaseScope({thr:[{...film, date:film.th, imdb:"tt123"}]}, [], date).includes(film) &&
    !H.inTheaters(film, "2027-01-31"), "Retained theatrical films require an IMDb identity, no conflict and a current 45-day window");
  ok(H.isDueVerify(film, date, false, now) && !H.isDueVerify(film, date, false, now - 3600000),
    "A late run does not skip the next theatrical verification slot");
  const post = title => ({data:{title, created_utc: now/1000 - 60}});
  const signals = (...names) => H.sceneSignals({data:{children:names.map(post)}}, [film], now);
  const listing = `<shreddit-post created-timestamp="2027-01-02T06:16:00Z" post-title="${name}" permalink="/r/SceneReleases/comments/example/"></shreddit-post>`;
  ok(H.sceneSignals(H.sceneListing(listing),[film],now).has(film) &&
    !H.sceneListing(listing.replace("SceneReleases","Other")), "Only posts from the requested subreddit supply listing signals");
  const atom = H.sceneAtom(`<feed><title>SceneReleases</title><entry><published>2027-01-02T06:16:00Z</published><title>${name}</title></entry></feed>`);
  ok(H.sceneSignals(atom, [film], now).has(film) && !H.sceneAtom("<html>Unavailable</html>"),
    "Public Atom fallback supplies the same signal and ignores non-feed responses");
  ok(signals(name).has(film) && !film.tor.ok && !H.sceneSignals(null,[film]).size &&
    !signals(name.replace("2026","2025"), name.replace("DCP","TS"), name.replace("Doomsday","Other")).size,
    "SceneReleases prioritizes matching posts without verifying them");
  ok(H.evalReleaseQuality(name,film.t)?.quality === "2160p DCP" &&
    ["CAM","TS","SCR","TELESYNC","HDTC","Trailer","Sample"].every(tag =>
      !H.evalReleaseQuality(name.replace("DCP", "DCP."+tag), film.t, {imdbMatched:true})),
    "DCP cannot override disallowed release tags");
  const tracker = title => async url => url.includes("apibay") ? [{name:title, imdb:film.imdb, seeders:2}] : null;
  await H.verifyFilm(film, tracker(name.replace("DCP","WEB-DL")), {today:date});
  ok(!film.tor.ok, "An ordinary WEB listing alone cannot verify a theater-only film");
  await H.verifyFilm(film, tracker(name), {today:date});
  ok(film.tor.ok && film.tor.best === "2160p DCP" && film.tor.leak && !film.vod && !film.disc &&
    !H.isFilmLeak({...film, pvod:date},date), "Tracker DCP confirms a leak without creating a home release date");
}
{
  let calledOpen = false;
  const thOpen = { k: "avengers doomsday|2026", t: "Avengers: Doomsday", y: 2026, imdb: "tt21357150", th: "2026-12-01" };
  await H.verifyFilm(thOpen, async (u) => { if (u.includes("knaben") || u.includes("apibay")) calledOpen = true; return null; }, { today });
  let calledPre = false;
  const thFuture = { k: "future premiere|2026", t: "Future Premiere", y: 2026, imdb: "tt21359999", rel: "2026-12-30", th: "2027-01-15" };
  await H.verifyFilm(thFuture, async (u) => { if (u.includes("knaben") || u.includes("apibay")) calledPre = true; return null; }, { today });
  ok(
    calledOpen && !thOpen.tor.ok && !thOpen.tor.leak
      && calledPre
      && H.earliestTheatricalDate(thFuture) === "2026-12-30",
    "verifyFilm() checks already-in-theaters films without VOD/Disc, tracks pre-theatrical leaks before earliest global release date"
  );
}

// JustWatch GraphQL parsing, direct streaming URLs, automatic VOD promotion, discovery & prestige TV series
{
  const JW = await import("../scripts/lib/justwatch.mjs");
  const mockJwResp = {
    data: {
      popularTitles: {
        edges: [
          {
            node: {
              id: "tm2869338",
              objectType: "MOVIE",
              content: { title: "Coward", originalReleaseYear: 2026, externalIds: { imdbId: "tt39328391", tmdbId: "1437981" } },
              offers: [
                { monetizationType: "CINEMA", presentationType: "CANVAS", standardWebURL: "https://fandango.com/coward", package: { clearName: "Fandango" } },
                { monetizationType: "BUY", presentationType: "_4K", standardWebURL: "https://athome.fandango.com/content/browse/details/Coward/5496199", package: { clearName: "Fandango At Home" } },
                { monetizationType: "BUY", presentationType: "HD", standardWebURL: "https://athome.fandango.com/content/browse/details/Coward/5496199", package: { clearName: "Fandango At Home" } },
                { monetizationType: "FLATRATE", presentationType: "HD", standardWebURL: "https://mubi.com/films/coward", package: { clearName: "MUBI" } },
                { monetizationType: "FLATRATE", presentationType: "HD", standardWebURL: "https://amazon.com/mubi-coward", package: { clearName: "MUBI Amazon Channel" } },
              ],
            },
          },
        ],
      },
    },
  };
  const coward = { k: "coward|2026", t: "Coward", y: 2026, imdb: "tt39328391", th: "2026-12-25" };
  const jwRes = await JW.lookupJustWatch(coward, async () => mockJwResp, { today });
  const promoted = JW.applyJustWatch(coward, jwRes, today);
  ok(
    jwRes.ok && jwRes.providers.join(",") === "MUBI,Fandango At Home" && !jwRes.providers.includes("Fandango")
      && !jwRes.providers.includes("MUBI Amazon Channel")
      && Array.isArray(jwRes.links) && jwRes.links.length === 2
      && jwRes.links[0].u === "https://mubi.com/films/coward"
      && jwRes.links[1].u === "https://athome.fandango.com/content/browse/details/Coward/5496199"
      && promoted && coward.vod && coward.vod.src === "justwatch" && coward.vod.on === "MUBI, Fandango At Home" && coward.vod.date === today
      && coward.jw.links.length === 2,
    "lookupJustWatch() excludes CINEMA & channel wrappers, extracts direct streaming URLs, and applyJustWatch() promotes to VOD"
  );

  // Two calendars, the earlier day; a pre-order is no release and a disc seller no place to stream (27 Dec 2026)
  {
    const off = (mt, n, from, seen) => ({ monetizationType: mt, availableFromTime: from ? from + "T05:00:00Z" : null, dateCreated: seen || null, standardWebURL: "https://x.org/" + n, package: { clearName: n } });
    const ask = async (film, offers) => { const jw = await JW.lookupJustWatch(film, async () => ({ data: { popularTitles: { edges: [{ node: { objectType: "MOVIE", content: { title: film.t, originalReleaseYear: 2026, externalIds: { imdbId: film.imdb } }, offers } }] } } }), { today }); JW.applyJustWatch(film, jw, today); return film; };
    const art = await ask({ t: "Artificial", y: 2026, imdb: "tt37171180", th: "2026-12-25", vod: { date: "2027-02-09", type: "PVOD", on: "" }, pvod: "2027-02-09" }, [off("BUY", "Fandango At Home", "", "2026-12-26"), off("BUY", "Barnes & Noble", "", "2026-12-26"), off("BUY", "Amazon DVD / Blu-ray", "", "2026-12-20")]);
    const early = await ask({ t: "Early", y: 2026, imdb: "tt9", th: "2026-10-02", vod: { date: "2026-12-20", type: "PVOD", on: "" }, pvod: "2026-12-20" }, [off("RENT", "Amazon Video", "2026-12-08", "2026-12-09"), off("BUY", "Apple TV Store", "2026-12-08")]);
    const none = await ask({ t: "None", y: 2026, imdb: "tt8", th: "2026-10-02" }, [off("FLATRATE", "MUBI", "", "2026-12-11"), off("RENT", "Fandango At Home", "", "2000-07-14")]);
    ok(art.vod.date === "2027-02-09" && !art.jw.providers.some((n) => /barnes|dvd/i.test(n)) && early.vod.date === "2026-12-08" && early.vod.src === "justwatch" && !early.pvod && none.vod.date === "2026-12-11", "JustWatch dates: the earlier of two calendars, none from a pre-order or a disc shop");
  }

  // Prestige TV Series editorial gate
  ok(
    JW.isPrestigeTvSeries({ scoring: { imdbScore: 8.6, imdbVotes: 25000 }, genres: ["drm"], providers: ["HBO Max"] })
      && JW.isPrestigeTvSeries({ scoring: { imdbScore: 7.4, imdbVotes: 4000 }, genres: ["drm"], providers: ["Apple TV+"] })
      && JW.isPrestigeTvSeries({ scoring: { imdbScore: 0, imdbVotes: 0, tomatoMeter: 0 }, genres: ["drm"], providers: ["FX on Hulu"], upcoming: true })
      && !JW.isPrestigeTvSeries({ scoring: { imdbScore: 8.2, imdbVotes: 10000 }, genres: ["rly"], providers: ["Netflix"] })
      && !JW.isPrestigeTvSeries({ scoring: { imdbScore: 6.1, imdbVotes: 20000 }, genres: ["drm"], providers: ["HBO Max"] }),
    "isPrestigeTvSeries() keeps prestige/acclaimed series and rejects reality/low-rated filler"
  );

  // JustWatch /us/new & /us/upcoming discovery for Movies and Prestige TV Series
  const discMock = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    const objTypes = (body.variables && body.variables.filter && body.variables.filter.objectTypes) || [];
    if (body.query.includes("newTitles") && objTypes[0] === "MOVIE") {
      return {
        data: {
          newTitles: {
            edges: [{
              node: {
                objectType: "MOVIE",
                content: {
                  title: "Sentimental Value",
                  originalReleaseYear: 2026,
                  originalReleaseDate: "2026-12-24",
                  posterUrl: "/poster/123/{profile}",
                  externalIds: { imdbId: "tt27714581", tmdbId: "1124566" },
                  scoring: { imdbScore: 8.1, imdbVotes: 14000, tomatoMeter: 96 },
                  genres: [{ shortName: "drm" }],
                },
                offers: [{ monetizationType: "FLATRATE", standardWebURL: "https://mubi.com/films/sentimental-value", package: { clearName: "MUBI" } }],
              },
            }],
          },
        },
      };
    }
    if (body.query.includes("newTitles") && objTypes[0] === "SHOW") {
      return {
        data: {
          newTitles: {
            edges: [
              {
                node: {
                  objectType: "SEASON",
                  content: { seasonNumber: 2, originalReleaseYear: 2026, originalReleaseDate: "2026-12-20", posterUrl: "/poster/pitt/{profile}" },
                  show: {
                    content: {
                      title: "The Pitt",
                      originalReleaseYear: 2025,
                      externalIds: { imdbId: "tt31938062", tmdbId: "250307" },
                      scoring: { imdbScore: 8.9, imdbVotes: 45000, tomatoMeter: 95 },
                      genres: [{ shortName: "drm" }],
                    },
                  },
                  offers: [{ monetizationType: "FLATRATE", standardWebURL: "https://play.hbomax.com/show/the-pitt", package: { clearName: "HBO Max" } }],
                },
              },
              {
                node: {
                  objectType: "SEASON",
                  content: { seasonNumber: 1, originalReleaseYear: 2026, originalReleaseDate: "2026-12-22" },
                  show: {
                    content: {
                      title: "Reality Trash Show",
                      originalReleaseYear: 2026,
                      externalIds: { imdbId: "tt9999998" },
                      scoring: { imdbScore: 5.4, imdbVotes: 800 },
                      genres: [{ shortName: "rly" }],
                    },
                  },
                  offers: [{ monetizationType: "FLATRATE", standardWebURL: "https://netflix.com/title/999", package: { clearName: "Netflix" } }],
                },
              },
            ],
          },
        },
      };
    }
    return { data: { popularTitles: { edges: [] } } };
  };
  const disc = await JW.fetchJustWatchDiscovery(discMock, { today });
  const pitt = disc.series.find((s) => s.imdb === "tt31938062");
  ok(
    disc.movies.length === 1 && disc.movies[0].t === "Sentimental Value" && disc.movies[0].jw.links[0].u === "https://mubi.com/films/sentimental-value"
      && disc.series.length === 1 && pitt && pitt.media === "tv" && pitt.season === "S2" && pitt.jw.links[0].u === "https://play.hbomax.com/show/the-pitt",
    "fetchJustWatchDiscovery() discovers qualified 2026+ Movies and Prestige TV Series with direct URLs and filters out reality junk"
  );

  // TV torrent evaluation accepts season/episode packs when isTv: true, while rejecting them for movies
  const tvTor = H.evalReleaseQuality("The.Pitt.S02E01.1080p.WEB-DL.DDP5.1.H.264", "The Pitt", { isTv: true });
  const mvTor = H.evalReleaseQuality("The.Pitt.S02E01.1080p.WEB-DL.DDP5.1.H.264", "The Pitt", { isTv: false });
  ok(tvTor && tvTor.quality === "1080p WEB-DL" && !mvTor, "evalReleaseQuality() allows SxxExx torrents for TV series while blocking them for movies");
}

// retain() deduplicates films sharing the same IMDb ID under different title keys
{
  const cur = [{ k: "josephine|2026", t: "Josephine", y: 2026, imdb: "tt5555555", vod: { date: "2026-12-20", type: "SVOD" }, cats: ["festival"], dop: [] }];
  const prevDup = {
    films: [
      { k: "josephine 2026|2026", t: "Josephine (2026)", y: 2026, imdb: "tt5555555", vod: { date: "2026-12-20", type: "SVOD" }, cats: ["festival"], dop: [], verRev: H.VERIFY_REV },
    ],
  };
  const retained = H.retain(cur, prevDup, today);
  ok(retained.length === 1 && retained[0].t === "Josephine", "retain() deduplicates prior films that share an IMDb ID with a current record");
}

console.log(failed ? `Torrent test: ${failed} of ${n} failed` : `Torrent test: all ${n} passed`);
process.exit(failed ? 1 : 0);
