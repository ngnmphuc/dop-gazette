#!/usr/bin/env node
// Offline unit tests for the 4 targeted fixes:
//   1. Most Nominated for Cinematography 2026 (eligibility >= 2 + controlled 3-part fallback)
//   2. Article-to-Videos deterministic sync & canonical videoId deduplication
//   3. Blu-ray > WEB-DL format priority & upgrade
//   4. TV Series Air-Date Gate & Strict Season-Number Matching
import { selectMostNominated, isMostNominatedFallbackEligible } from "../js/trendingfilmcore.js";
import { syncArticleVideos, canonicalVideoKey } from "../scripts/lib/media-resolve.mjs";
import {
  evalReleaseQuality,
  mergeTorrentUpgrade,
  verifyFilm,
  isTvSeasonAired,
  isTvReleaseMatch,
  verifyTvSeriesRelease,
} from "../scripts/lib/home-video-status.mjs";

let passed = 0;
let failed = 0;
function ok(cond, msg) {
  if (cond) passed++;
  else {
    failed++;
    console.error("FAIL:", msg);
  }
}

// 1. Most Nominated for Cinematography 2026 — Eligibility & Controlled 3-Part Fallback
{
  const primaryOnly = [
    { t: "Film A", n: 4, ir: 8.1, iv: 40000, gro: "$90M", rt: "94%" },
    { t: "Film B", n: 3, ir: 7.9, iv: 30000, gro: "$60M", rt: "90%" },
    { t: "Film C", n: 2, ir: 7.8, iv: 20000, gro: "$40M", rt: "88%" },
    { t: "Film D", n: 2, ir: 7.6, iv: 15000, gro: "$35M", rt: "85%" },
    { t: "Film E", n: 2, ir: 7.5, iv: 10000, gro: "$50M", rt: "84%" },
    // 1-nom film meeting all 3 criteria should NOT be included when primary already has >= 5 films
    { t: "One-Nom Hit", n: 1, ir: 8.2, iv: 80000, gro: "$200M", rt: "95%" },
  ];
  const resFull = selectMostNominated(primaryOnly, { minNoms: 2, minListSize: 5 });
  ok(resFull.length === 5 && resFull.every((x) => x.n >= 2 && !x.fallback), "rejects 1-nom films when >= 5 films have >= 2 nominations");

  const sparse = [
    { t: "Two-Nom Winner", n: 3, ir: 8.0, iv: 50000, gro: "$80M", rt: "92%" },
    { t: "Two-Nom Second", n: 2, ir: 7.7, iv: 25000, gro: "$45M", rt: "86%" },
    // Valid 1-nom fallback (all 3 criteria: IMDb >= 7.5 w/ votes + box office + acclaim)
    { t: "Valid Fallback", n: 1, ir: 7.8, iv: 45000, gro: "$120 million", rt: "91%", mc: 82 },
    // Fails rating (< 7.5)
    { t: "Low Rating 1-Nom", n: 1, ir: 7.1, iv: 45000, gro: "$120 million", rt: "91%" },
    // Fails box office (no gross / low gross)
    { t: "No Box Office 1-Nom", n: 1, ir: 8.1, iv: 45000, gro: "$2 million", rt: "95%" },
    // Fails acclaim (low RT/MC and no majorFestival)
    { t: "No Acclaim 1-Nom", n: 1, ir: 7.7, iv: 45000, gro: "$120 million", rt: "62%", mc: 58 },
  ];
  const resSparse = selectMostNominated(sparse, { minNoms: 2, minListSize: 5 });
  ok(resSparse.length === 3, `sparse list keeps 2 primary + 1 valid 3-part fallback (got ${resSparse.length})`);
  ok(resSparse[0].t === "Two-Nom Winner" && resSparse[1].t === "Two-Nom Second" && !resSparse[0].fallback, ">= 2 nomination films sort strictly above 1-nom fallbacks");
  ok(resSparse[2].t === "Valid Fallback" && resSparse[2].fallback === true, "valid 3-part 1-nom film fills gap and is flagged fallback: true");
  ok(!isMostNominatedFallbackEligible(sparse[3]) && !isMostNominatedFallbackEligible(sparse[4]) && !isMostNominatedFallbackEligible(sparse[5]), "1-nom films failing any of the 3 fallback criteria are rejected");
}

// 2. Sync Articles Containing Videos into Videos Tab (0 Gemini calls + canonical videoId dedupe)
{
  const items = [
    // Existing channel video (should NOT be duplicated)
    { id: "yt1", t: "ARRI ALEXA 35 Breakdown", u: "https://www.youtube.com/watch?v=abcDEF12345", m: "v", k: "Video", s: "ARRI", p: "2026-12-28T10:00:00Z" },
    // Home article embedding the SAME YouTube video -> must deduplicate!
    { id: "artDup", t: "Article linking same video", u: "https://example.com/same-video", x: "Watch https://youtu.be/abcDEF12345", m: "t", k: "News", s: "CineD", p: "2026-12-28T11:00:00Z" },
    // Home article with a NEW YouTube video in excerpt -> must mirror!
    { id: "artNewYt", t: "How Fatherland Was Lit on Location", u: "https://theasc.com/articles/fatherland-lighting", x: "Watch the breakdown: https://youtu.be/xyz98765432", m: "t", k: "Analysis", s: "American Cinematographer", p: "2026-12-28T12:00:00Z", n: ["Łukasz Żal"] },
    // Home article with a NEW Vimeo embed in fetched HTML -> must mirror!
    { id: "artNewVm", t: "Watch: Behind the Scenes Camera Test", u: "https://example.com/bts-camera-test", x: "Exclusive camera test breakdown.", m: "t", k: "BTS", s: "IndieWire", p: "2026-12-28T13:00:00Z" },
  ];
  const mockFetch = async () => ({
    ok: true,
    text: async () => '<html><body><iframe src="https://player.vimeo.com/video/987654321"></iframe></body></html>',
  });
  const sync = await syncArticleVideos(items, { fetchImpl: mockFetch, maxArticleVideoFetches: 5 });
  ok(sync.articleVideosMirrored === 2, `mirrored exactly 2 new unique videos (got ${sync.articleVideosMirrored})`);
  const ytMirror = items.find((x) => x.fromArticle === true && canonicalVideoKey(x.vidUrl) === "yt:xyz98765432");
  const vmMirror = items.find((x) => x.fromArticle === true && canonicalVideoKey(x.vidUrl) === "vm:987654321");
  ok(ytMirror && /^f[0-9a-f]{10}$/.test(ytMirror.id) && ytMirror.id !== "artNewYt", `YouTube mirrored video ID strictly matches /^f[0-9a-f]{10}$/ (got ${ytMirror && ytMirror.id})`);
  ok(vmMirror && /^f[0-9a-f]{10}$/.test(vmMirror.id) && vmMirror.id !== "artNewVm", `Vimeo mirrored video ID strictly matches /^f[0-9a-f]{10}$/ (got ${vmMirror && vmMirror.id})`);
  ok(ytMirror && ytMirror.m === "v" && ytMirror.fromArticle === true && ytMirror.articleUrl === "https://theasc.com/articles/fatherland-lighting" && canonicalVideoKey(ytMirror.vidUrl) === "yt:xyz98765432", "YouTube article video mirrored with articleUrl backlink and canonical URL");
  ok(vmMirror && vmMirror.m === "v" && vmMirror.v === "vm" && vmMirror.articleUrl === "https://example.com/bts-camera-test" && canonicalVideoKey(vmMirror.vidUrl) === "vm:987654321", "Vimeo HTML-embedded article video mirrored with articleUrl backlink");
  ok(items.filter((x) => canonicalVideoKey(x.vidUrl || x.u) === "yt:abcDEF12345" && x.m === "v").length === 1, "existing YouTube channel video is never duplicated");
}

// 3. Blu-ray Tab — Upgrade WEB-DL to Blu-ray When Available (4K UHD / Blu-ray > WEB-DL / WEB)
{
  const web4k = evalReleaseQuality("Fatherland.2026.2160p.WEB-DL.DDP5.1.H.265-GRP", "Fatherland");
  const bd1080 = evalReleaseQuality("Fatherland.2026.1080p.BluRay.x264-GRP", "Fatherland");
  const remux1080 = evalReleaseQuality("Fatherland.2026.1080p.REMUX.AVC-GRP", "Fatherland");
  const uhd4k = evalReleaseQuality("Fatherland.2026.2160p.4K.UHD.BluRay-GRP", "Fatherland");
  ok(bd1080.tier === "bluray" && web4k.tier === "vod" && bd1080.score > web4k.score, "1080p BluRay strictly outranks 2160p WEB-DL");
  ok(remux1080.tier === "bluray" && remux1080.score > web4k.score, "1080p REMUX strictly outranks 2160p WEB-DL");
  ok(uhd4k.tier === "bluray" && uhd4k.score > bd1080.score, "2160p 4K UHD BluRay outranks 1080p BluRay");

  const upgraded = mergeTorrentUpgrade(
    { ok: true, best: "2160p WEB-DL", tier: "vod", seeds: 50, src: ["Knaben"] },
    { ok: true, best: "1080p BluRay", tier: "bluray", seeds: 12, src: ["TPB"] },
    { eligible: true }
  );
  ok(upgraded.ok && upgraded.tier === "bluray" && upgraded.best === "1080p BluRay", "older cached WEB-DL upgrades cleanly to Blu-ray when Blu-ray arrives");

  const neverDowngrade = mergeTorrentUpgrade(
    { ok: true, best: "2160p REMUX", tier: "bluray", seeds: 20, src: ["TPB"] },
    { ok: true, best: "2160p WEB-DL", tier: "vod", seeds: 80, src: ["Knaben"] },
    { eligible: true }
  );
  ok(neverDowngrade.ok && neverDowngrade.tier === "bluray" && neverDowngrade.best === "2160p REMUX", "verified Blu-ray is never downgraded back to WEB-DL");
}

// 4. Strict TV Series Season Gating & Matching (Air-Date Gate + Strict Season-Number Matching)
{
  ok(!isTvSeasonAired("2027-06-15", "2026-12-29"), "future 2027 premiereDate fails Air-Date Gate on 2026-12-29");
  ok(!isTvSeasonAired("", "2026-12-29"), "missing premiereDate fails Air-Date Gate");
  ok(isTvSeasonAired("2026-01-18", "2026-12-29"), "past premiereDate passes Air-Date Gate");

  // Strict season matching for Season 2
  ok(!isTvReleaseMatch("A.Knight.of.the.Seven.Kingdoms.S01E01.1080p.WEB-DL", "A Knight of the Seven Kingdoms", { season: 2 }).match, "S01E01 is strictly rejected for Season 2");
  ok(!isTvReleaseMatch("A.Knight.of.the.Seven.Kingdoms.Season.1.Complete.1080p.WEB-DL", "A Knight of the Seven Kingdoms", { season: 2 }).match, "Season 1 Complete is strictly rejected for Season 2");
  ok(!isTvReleaseMatch("A.Knight.of.the.Seven.Kingdoms.S01-S02.Complete.Series.1080p.WEB-DL", "A Knight of the Seven Kingdoms", { season: 2 }).match, "multi-season pack is rejected for Season 2");
  ok(!isTvReleaseMatch("A.Knight.of.the.Seven.Kingdoms.2027.1080p.WEB-DL", "A Knight of the Seven Kingdoms", { season: 2 }).match, "torrent lacking season identifier is rejected for Season 2");
  ok(isTvReleaseMatch("A.Knight.of.the.Seven.Kingdoms.S02E01.1080p.WEB-DL", "A Knight of the Seven Kingdoms", { season: 2 }).match, "valid S02E01 matches Season 2");
  ok(isTvReleaseMatch("A.Knight.of.the.Seven.Kingdoms.Season.2.Complete.1080p.WEB-DL", "A Knight of the Seven Kingdoms", { season: 2 }).match, "valid Season 2 Complete matches Season 2");

  // Un-aired Season 2 must skip torrent lookup completely (0 fetches) and purge stale cached torrents
  let fetchCalled = 0;
  const spyFetch = async () => { fetchCalled++; return { torrents: [{ title: "A.Knight.of.the.Seven.Kingdoms.S01E01.1080p.WEB-DL", season: "1", episode: "1", seeds: 500 }] }; };
  const s2Res = await verifyTvSeriesRelease(
    { t: "A Knight of the Seven Kingdoms", im: "tt27497448", season: "S2" },
    spyFetch,
    { season: 2, premiereDate: "2027-06-15", today: "2026-12-29" }
  );
  ok(!s2Res.ok && s2Res.upcoming === true && s2Res.hits === 0 && fetchCalled === 0, "un-aired 2027 Season 2 skips torrent lookup completely (0 fetches)");

  // verifyFilm on cached un-aired TV Season 2 purges stale S01 torrent
  const cachedFutureTv = {
    t: "A Knight of the Seven Kingdoms",
    y: 2027,
    media: "tv",
    season: "S2",
    imdb: "tt27497448",
    vod: { date: "2027-06-15", type: "SVOD", on: "HBO" },
    tor: { ok: true, best: "1080p WEB-DL", tier: "vod", seeds: 200, src: ["EZTV"] },
    verified: true,
  };
  await verifyFilm(cachedFutureTv, spyFetch, { today: "2026-12-29" });
  ok(cachedFutureTv.tor.ok === false && cachedFutureTv.tor.upcoming === true && cachedFutureTv.verified === false && fetchCalled === 0, "verifyFilm() purges stale cached torrents on un-aired TV Season 2");

  // Once Season 2 has aired, S01 torrents are ignored and valid S02 torrent matches cleanly
  const airedFetch = async () => ({
    torrents: [
      { title: "A.Knight.of.the.Seven.Kingdoms.S01E01.1080p.WEB-DL", season: "1", episode: "1", seeds: 500 },
      { title: "A.Knight.of.the.Seven.Kingdoms.S02E01.1080p.WEB-DL", season: "2", episode: "1", seeds: 120 },
    ],
  });
  const s2Aired = await verifyTvSeriesRelease(
    { t: "A Knight of the Seven Kingdoms", im: "tt27497448", season: "S2" },
    airedFetch,
    { season: 2, premiereDate: "2027-06-15", today: "2027-06-20" }
  );
  ok(s2Aired.ok && s2Aired.season === 2 && s2Aired.episode === 1 && s2Aired.hits === 1, "aired Season 2 rejects S01 torrent and matches valid S02E01 torrent");
}

// 5. Future-Proof Year-Rollover Resilience (2027 & 2028+) & Mirrored Video ID Integrity
{
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { trendYears, getDefaultDisplayYear, getActiveAwardsSeasonYear } = await import("../js/trendingfilmcore.js");
  const { mirroredVideoId } = await import("../scripts/lib/media-resolve.mjs");
  const { pool } = await import("../scripts/lib/util.mjs");

  // 2027-01-01 rollover
  const jan2027 = new Date("2027-01-01T00:05:00Z");
  ok(trendYears(jan2027).includes(2027) && trendYears(jan2027).includes(2026), "trendYears(2027-01-01) keeps both 2027 and 2026");

  // 2028-01-01T00:05:00Z rollover with ZERO 2028 records
  const jan2028 = new Date("2028-01-01T00:05:00Z");
  ok(getDefaultDisplayYear([2026, 2027], jan2028) === 2027, "getDefaultDisplayYear([2026, 2027], 2028-01-01) falls back cleanly to 2027 when zero 2028 records exist");
  ok(getDefaultDisplayYear([2026, 2027, 2028], jan2028) === 2028, "getDefaultDisplayYear selects 2028 once 2028 data exists");
  ok(getDefaultDisplayYear([], jan2028) === 2028, "getDefaultDisplayYear handles empty array without throwing");

  const s2028Jan = getActiveAwardsSeasonYear(jan2028);
  ok(
    s2028Jan.inAwardsSeason === true &&
      s2028Jan.filmYear === 2027 &&
      s2028Jan.ceremonyYear === 2028 &&
      s2028Jan.oscarsCeremonyNumber === 100 &&
      s2028Jan.activeFilmYears.includes(2027) &&
      s2028Jan.activeFilmYears.includes(2028),
    `getActiveAwardsSeasonYear(2028-01-01) keeps 2027 active alongside 2028 and computes 100th Oscars (${JSON.stringify(s2028Jan)})`
  );
  const s2028May = getActiveAwardsSeasonYear(new Date("2028-05-15T12:00:00Z"));
  ok(s2028May.inAwardsSeason === false && s2028May.filmYear === 2028 && s2028May.oscarsCeremonyNumber === 101, "getActiveAwardsSeasonYear(2028-05-15) switches cleanly to 2028 film year / 101st Oscars");

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const homeSrc = fs.readFileSync(path.join(repoRoot, "js", "home.js"), "utf8");
  const dopSrc = fs.readFileSync(path.join(repoRoot, "js", "dop.js"), "utf8");
  const gatherCfg = JSON.parse(fs.readFileSync(path.join(repoRoot, "config", "gather.json"), "utf8"));
  ok(homeSrc.includes("getDefaultDisplayYear("), "js/home.js contenders() uses year-agnostic getDefaultDisplayYear()");
  ok(dopSrc.includes("getActiveAwardsSeasonYear("), "js/dop.js season() uses year-agnostic getActiveAwardsSeasonYear()");
  ok(!(gatherCfg.techniqueQueries || []).some((q) => /\b2026\b/.test(q)), "config/gather.json techniqueQueries contains no hardcoded 2026");

  // Per-source fault isolation in gather pool(): a single 404 new-year feed never aborts other sources
  const poolRes = await pool([
    async () => { throw new Error("HTTP 404: 2028 feed not published yet"); },
    async () => 12,
  ], 2);
  ok(poolRes[0].ok === false && /404/.test(String(poolRes[0].error?.message || "")) && poolRes[1].ok === true && poolRes[1].value === 12, "gather pool() isolates per-source 404 errors without failing healthy feeds");

  // Mirrored video ID format compatible with scripts/test-data.mjs
  const id1 = mirroredVideoId("yt:abcDEF12345", "f762e4f77d4");
  const id2 = mirroredVideoId("yt:abcDEF12345", "f762e4f77d4");
  ok(id1 === id2 && /^f[0-9a-f]{10}$/.test(id1) && !id1.startsWith("v-"), `mirroredVideoId is deterministic and strictly matches /^f[0-9a-f]{10}$/ (${id1})`);
}

console.log(`test-targeted-fixes: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
