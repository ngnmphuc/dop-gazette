// Offline unit tests for the Editorial & Gemini News Display Upgrades:
// 1. Most Nominated renders without studio text/badge (Films & TV Series) while Trending keeps studios
// 2. Both exact offending tabloid/PR articles are rejected across Cinematography and Film News
// 3. High-signal stories (including South Asian indie at Cannes/Locarno & Emmy/ASC TV) pass & score >= 70
// 4. Same-event cross-format clustering (Awards Watch article + YouTube video) -> 1 lead + relatedSources[] (Gemini + offline fallback)
// 5. Cache reuse = 0 Gemini calls on 2nd run + headline clutter cleanup + Layer 1 deterministic 0-token rejection
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { evaluateEditorialGate, cleanHeadlineClutter, isBlockedTabloidDomain, isClickbaitFluffTitle, isSouthAsiaCommercialFluff, classifySourceTier, isTier2AnalyticalChannel, hasVerifiedGazetteAnchor, isGeneralMoviePollOrHub, isScreenwritingAdviceOrTweetReprint } from "../scripts/lib/editorial-gate.mjs";
import { cineVerdict } from "../js/cinegate.js";
import { screenStored, filmGate } from "../scripts/lib/classify.mjs";
import { filmNewsCheck, majorNoise } from "../scripts/lib/film-news.mjs";
import { curateBatch, semanticCluster48h, runNewsCuration } from "../scripts/curate-news-gemini.mjs";
import { discoverRoundupUrlsFromGazetteFeed } from "../scripts/fetch-screenplays.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
}

// =========================================================================
// 1. Most Nominated has no studio display (Feature Films & TV Series)
// =========================================================================
{
  const homeSrc = fs.readFileSync(path.join(ROOT, "js", "home.js"), "utf8");
  const tvSrc = fs.readFileSync(path.join(ROOT, "js", "tv.js"), "utf8");

  // Feature Films: Both Most nominated and Home Trending films strips omit studioRow
  const mostNomMatch = homeSrc.match(/function strip\(film\)\{[\s\S]*?\n\}/);
  ok(Boolean(mostNomMatch), "js/home.js strip(film) found");
  const stripBody = mostNomMatch[0];
  const [trendBranch, nomBranch] = stripBody.split("}else{");
  ok(Boolean(trendBranch) && Boolean(nomBranch), "strip(film) has both Trending and Most Nominated branches");
  ok(!trendBranch.includes("studioRow"), "Home Trending films strip omits studioRow");
  ok(!nomBranch.includes("studioRow"), "Most nominated for cinematography (films) omits studioRow completely");

  // TV Series: posterLi accepts noStudio flag and both Home cam & trend strips pass true
  ok(/function posterLi\(s,\s*sub,\s*i,\s*noStudio\)/.test(tvSrc), "js/tv.js posterLi() accepts noStudio flag");
  ok(/cam:[^\n]*posterLi\(o\.s,[^\n]*,\s*0,\s*true\)/.test(tvSrc), "js/tv.js Most nominated for cinematography (TV) passes noStudio=true");
  ok(/trend:[^\n]*posterLi\(o\.s,[^\n]*i \+ 1,\s*true\)/.test(tvSrc), "js/tv.js Home Trending series strip passes noStudio=true");
}

// =========================================================================
// 2. Both exact offending articles are rejected across Cinematography & Film News
// =========================================================================
{
  const aryanBollywood = {
    id: "offend-1",
    t: "Will Aryan Khan Return In 'King 2'? Cinematographer Satchith Paulose Reflects On Plans For Sequel",
    x: "Cinematographer Satchith Paulose spoke about sequel plans for Shah Rukh Khan's King 2.",
    s: "BollywoodShaadis",
    d: "bollywoodshaadis.com",
    u: "https://www.bollywoodshaadis.com/articles/will-aryan-khan-return-in-king-2-55555",
    k: "News",
  };
  const aryanNews18 = {
    ...aryanBollywood,
    id: "offend-1b",
    s: "News18",
    d: "news18.com",
    u: "https://www.news18.com/movies/will-aryan-khan-return-in-king-2-99999.html",
  };
  const manojZoom = {
    id: "offend-2",
    t: "Cinematographer Manoj Kumar Khatoi on Crafting the Visual Language of Yeh Prem Mol Liya",
    x: "Zoom TV catches up with cinematographer Manoj Kumar Khatoi.",
    s: "Zoom TV",
    d: "zoomtventertainment.com",
    u: "https://www.zoomtventertainment.com/bollywood/manoj-kumar-khatoi-yeh-prem-mol-liya",
    k: "Interview",
  };

  for (const [label, item] of [["BollywoodShaadis King 2", aryanBollywood], ["News18 King 2", aryanNews18], ["Zoom TV Yeh Prem Mol Liya", manojZoom]]) {
    ok(isBlockedTabloidDomain(item.u, item.s), `${label}: blocked by domain/source`);
    const g = evaluateEditorialGate(item);
    ok(!g.pass && g.editorialScore === 0, `${label}: rejected by evaluateEditorialGate`);
    const cv = cineVerdict(item);
    ok(!cv.pass, `${label}: rejected by frontend cineVerdict`);
    const sc = screenStored(item, "film");
    ok(!sc.ok, `${label}: rejected by backend screenStored`);
    const fn = filmNewsCheck(item);
    ok(!fn.ok, `${label}: rejected by Film News filmNewsCheck`);
    ok(Boolean(majorNoise(item)), `${label}: flagged by majorNoise`);
  }

  ok(isClickbaitFluffTitle(aryanBollywood.t), "Will Aryan Khan Return... matches clickbait pattern");
  ok(isSouthAsiaCommercialFluff(manojZoom), "Zoom TV Yeh Prem Mol Liya flagged as South Asia commercial fluff");

  // Layer 1 rejects offending items in curateBatch with 0 Gemini calls
  let calls = 0;
  const batchRes = await curateBatch(
    [
      { key: "k1", title: aryanBollywood.t, source: aryanBollywood.s, d: aryanBollywood.d, u: aryanBollywood.u, snippet: aryanBollywood.x },
      { key: "k2", title: manojZoom.t, source: manojZoom.s, d: manojZoom.d, u: manojZoom.u, snippet: manojZoom.x },
    ],
    {
      geminiFn: async () => { calls++; return { ok: true, data: { items: [] } }; },
    },
  );
  ok(batchRes.ok && calls === 0, "Layer 1 rejects offending tabloid articles at 0 Gemini API calls");
  ok(batchRes.results.get("k1")?.lane === "rejected" && batchRes.results.get("k2")?.lane === "rejected", "Both offending articles marked lane='rejected'");
}

// =========================================================================
// 3. High-signal stories pass & score high (editorialScore >= 70)
// =========================================================================
{
  const highSignal = [
    {
      label: "Jarin Blaschke Werwulf craft interview",
      item: {
        t: "Jarin Blaschke on Shooting Robert Eggers' 'Werwulf' on 35mm Film with Vintage Lenses",
        x: "The Oscar-nominated cinematographer discusses Kodak Vision3 500T, moonlight lighting and anamorphic framing.",
        s: "American Cinematographer",
        d: "theasc.com",
        u: "https://theasc.com/articles/jarin-blaschke-werwulf-35mm",
        k: "Interview",
        n: ["Jarin Blaschke"],
      },
      expectedTier: 1,
    },
    {
      label: "Oliver Stapleton BSC craft piece",
      item: {
        t: "Oliver Stapleton BSC on Lighting Interior Night Scenes and Exposure Latitude",
        x: "BSC Awards nominee shares his T-stop and negative fill approach.",
        s: "British Cinematographer",
        d: "britishcinematographer.co.uk",
        u: "https://britishcinematographer.co.uk/oliver-stapleton-lighting",
        k: "Interview",
        n: ["Oliver Stapleton"],
      },
      expectedTier: 1,
    },
    {
      label: "South Asian indie film at Cannes / Locarno",
      item: {
        t: "Cannes Grand Prix Winner 'All We Imagine as Light' Cinematographer Ranabir Das on Shooting Mumbai Nights",
        x: "Payal Kapadia's acclaimed Indian arthouse feature premiered at Cannes and won critical acclaim.",
        s: "MUBI Notebook",
        d: "mubi.com",
        u: "https://mubi.com/en/notebook/posts/ranabir-das-all-we-imagine-as-light",
        k: "Interview",
      },
      expectedTier: 1, // Tier-1 craft journal boosts or Cannes signal keeps it passing cleanly
    },
    {
      label: "Prestige Emmy / ASC TV Series craft breakdown",
      item: {
        t: "How the Emmy and ASC-Nominated Cinematographers of 'Severance' Lit Lumon's Hallways on Alexa Mini LF",
        x: "Deep dive into the HBO/Apple TV+ series' lighting design and anamorphic lenses.",
        s: "IndieWire",
        d: "indiewire.com",
        u: "https://www.indiewire.com/features/craft/severance-cinematography-emmy-asc-lighting",
        k: "Craft",
      },
      expectedTier: 1,
    },
  ];

  for (const { label, item } of highSignal) {
    const g = evaluateEditorialGate(item);
    ok(g.pass, `${label}: passes evaluateEditorialGate`);
    ok(g.editorialScore >= 70, `${label}: editorialScore=${g.editorialScore} >= 70`);
    ok(!isSouthAsiaCommercialFluff(item), `${label}: NOT misclassified as commercial fluff`);
  }

  // Headline clutter cleaner
  ok(
    cleanHeadlineClutter("[EXCLUSIVE] Jarin Blaschke Talks 'Werwulf' Cinematography - Variety", "Variety") === "Jarin Blaschke Talks 'Werwulf' Cinematography",
    "cleanHeadlineClutter strips [EXCLUSIVE] prefix and trailing '- Variety'",
  );
}

// =========================================================================
// 4. Duplicate clustering: Awards Watch article + YouTube video -> 1 lead + relatedSources[]
//    Tests BOTH Gemini semantic clustering AND graceful offline deterministic fallback
// =========================================================================
{
  const now = Date.parse("2026-12-29T12:00:00Z");
  const makePair = () => ([
    {
      id: "st-aw",
      t: "Interview: Jarin Blaschke on Shooting 'Werwulf' on 35mm for Robert Eggers",
      s: "Awards Watch",
      d: "awardswatch.com",
      u: "https://awardswatch.com/jarin-blaschke-werwulf-interview/",
      m: "t",
      k: "Interview",
      n: ["Jarin Blaschke"],
      p: "2026-12-29T08:00:00Z",
    },
    {
      id: "st-yt",
      t: "Jarin Blaschke Interview: Shooting 'Werwulf' on 35mm (Video)",
      s: "Awards Watch",
      d: "youtube.com",
      u: "https://www.youtube.com/watch?v=werwulf12345",
      m: "v",
      k: "Interview",
      n: ["Jarin Blaschke"],
      p: "2026-12-29T09:00:00Z",
    },
  ]);

  // 4A. Gemini semantic clustering
  const pairAi = makePair();
  const resAi = await semanticCluster48h(pairAi, {
    now,
    geminiFn: async () => ({
      ok: true,
      data: {
        clusters: [
          { topic: "Jarin Blaschke Werwulf Interview", leadId: "st-aw", memberIds: ["st-aw", "st-yt"] },
        ],
      },
    }),
  });
  ok(resAi.ok && !resAi.usedFallback && resAi.clusters === 1, "Gemini semanticCluster48h clusters cross-format pair");
  ok(pairAi[0].cr === true && Array.isArray(pairAi[0].relatedSources) && pairAi[0].relatedSources.length === 1, "Lead gets cr=true and 1 relatedSource");
  ok(pairAi[0].relatedSources[0].id === "st-yt" && pairAi[0].relatedSources[0].m === "v", "YouTube video attached under relatedSources[]");
  ok(!pairAi[1].cr && pairAi[1].cl === pairAi[0].cl, "Secondary item shares cluster ID and has no cr");

  // 4B. Offline / 429 deterministic fallback
  const pairDet = makePair();
  const resDet = await semanticCluster48h(pairDet, {
    now,
    geminiFn: async () => ({ ok: false, reason: "rate_limited", error: "HTTP 429" }),
  });
  ok(resDet.ok && resDet.usedFallback && resDet.clusters === 1, "Offline/429 fallback deterministically clusters cross-format pair");
  const leadDet = pairDet.find((x) => x.cr);
  ok(Boolean(leadDet) && Array.isArray(leadDet.relatedSources) && leadDet.relatedSources.length === 1, "Deterministic fallback attaches relatedSources[] on lead");
}

// =========================================================================
// 5. Cache reuse = 0 Gemini calls on 2nd run of runNewsCuration()
// =========================================================================
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dop-ed-test-"));
  fs.mkdirSync(path.join(tmpDir, "data", "feed"), { recursive: true });
  const now = Date.parse("2026-12-29T12:00:00Z");
  const initialLatest = [
    {
      id: "good-1",
      t: "[EXCLUSIVE] Lol Crawley on Lighting 'The Brutalist' in VistaVision - Variety",
      s: "Variety",
      d: "variety.com",
      u: "https://variety.com/2026/film/craft/lol-crawley-vistavision-123/",
      x: "Cinematographer Lol Crawley breaks down VistaVision lenses and Kodak 5219.",
      p: "2026-12-29T10:00:00Z",
      n: ["Lol Crawley"],
    },
    {
      id: "bad-1",
      t: "Will Aryan Khan Return In 'King 2'? Cinematographer Satchith Paulose Reflects On Plans For Sequel",
      s: "BollywoodShaadis",
      d: "bollywoodshaadis.com",
      u: "https://www.bollywoodshaadis.com/articles/will-aryan-khan-return-in-king-2-55555",
      x: "Sequel buzz around King 2.",
      p: "2026-12-29T10:05:00Z",
      n: [],
    },
  ];
  fs.writeFileSync(path.join(tmpDir, "data", "feed", "latest.json"), JSON.stringify(initialLatest), "utf8");

  let geminiCalls = 0;
  const mockGemini = async ({ prompt }) => {
    geminiCalls++;
    if (prompt.includes("Recent stories")) {
      return { ok: true, data: { clusters: [] } };
    }
    return {
      ok: true,
      data: {
        items: [
          {
            key: "feed:good-1",
            lane: "main_craft",
            craft: true,
            dops: ["Lol Crawley"],
            searchKeywords: ["vistavision", "kodak", "lighting"],
            editorialScore: 91,
            regionTier: 1,
          },
        ],
      },
    };
  };

  const run1 = await runNewsCuration({ root: tmpDir, geminiFn: mockGemini, now, cluster: true });
  ok(!run1.skipped && run1.processed === 1 && geminiCalls === 1, `Run 1 processed 1 item with 1 Gemini call (bad-1 rejected at Layer 1; got calls=${geminiCalls})`);

  const afterRun1 = JSON.parse(fs.readFileSync(path.join(tmpDir, "data", "feed", "latest.json"), "utf8"));
  const goodAfter = afterRun1.find((x) => x.id === "good-1");
  const badAfter = afterRun1.find((x) => x.id === "bad-1");
  ok(goodAfter.editorialScore === 91 && goodAfter.regionTier === 1, "Run 1 saved editorialScore=91 & regionTier=1");
  ok(goodAfter.t === "Lol Crawley on Lighting 'The Brutalist' in VistaVision", "Run 1 cleaned headline clutter");
  ok(badAfter.aiLane === "rejected" && badAfter.hid === 1, "Run 1 hid offending tabloid item deterministically");

  // 2nd run with same data -> 0 Gemini calls!
  geminiCalls = 0;
  const run2 = await runNewsCuration({ root: tmpDir, geminiFn: mockGemini, now, cluster: true });
  ok(!run2.skipped && run2.processed === 0 && geminiCalls === 0, `Run 2 reused cache with 0 Gemini calls (got calls=${geminiCalls})`);

  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// =========================================================================
// 6. Three-Tier Channel & Qualification Gate (Videos & News)
// =========================================================================
{
  // Open YouTube keyword scraping removed from config/gather.json techniqueQueries
  const gatherCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "gather.json"), "utf8"));
  ok(
    !(gatherCfg.techniqueQueries || []).some((q) => /site:youtube\.com/i.test(q)),
    "config/gather.json techniqueQueries contains no open site:youtube.com keyword scraping"
  );

  // 1. Rejected: Tier 3 aggregator interview with no Gazette anchor (Vijay Kartik Kannan | RVS)
  const vijayRvs = {
    id: "t3-rvs-1",
    t: "The Visuals Of Jailer, Daaku Maharaaj & Kaaka | Cinematographer Vijay Kartik Kannan interview | RVS",
    u: "https://www.youtube.com/watch?v=rvs12345678",
    s: "YouTube",
    d: "youtube.com",
    m: "v",
    v: "gnews",
    k: "Interview",
    f: "Search (en-IN): cinematographer interview",
  };
  ok(classifySourceTier(vijayRvs) === 3, "RVS YouTube interview classified as Tier 3");
  const gVijay = evaluateEditorialGate(vijayRvs);
  ok(!gVijay.pass && gVijay.reason === "tier3_no_gazette_anchor", `Rejects unanchored RVS interview (${gVijay.reason})`);
  ok(!screenStored(vijayRvs, "film").ok, "screenStored rejects unanchored RVS interview");

  // 2. Rejected: Tier 3 how-to tutorial with no Gazette anchor (Nicole Shapiro)
  const nicoleTut = {
    id: "f71b87f759f",
    t: "How to Light On-Location: Cinematography Breakdown | Nicole Shapiro",
    u: "https://www.youtube.com/watch?v=h_srX1r0tMk",
    s: "YouTube",
    d: "youtube.com",
    m: "v",
    v: "gnews",
    k: "Analysis",
    f: "Technique: cinematographer lighting breakdown site:youtube.com",
  };
  ok(classifySourceTier(nicoleTut) === 3, "Nicole Shapiro YouTube clip classified as Tier 3");
  const gNicole = evaluateEditorialGate(nicoleTut);
  ok(!gNicole.pass && gNicole.reason === "tier3_tutorial_or_promo", `Rejects Tier 3 how-to lighting tutorial (${gNicole.reason})`);
  ok(!screenStored(nicoleTut, "film").ok, "screenStored rejects Tier 3 how-to lighting tutorial");

  // 3. Accepted (Tier 2): Wandering DP lighting breakdown without Oscar/Watchlist anchor
  const wanderingBreakdown = {
    id: "t2-wdp-1",
    t: "Commercial Lighting Breakdown: Motivated Daylight Through Practical Windows",
    u: "https://www.youtube.com/watch?v=wdp98765432",
    s: "Wandering DP",
    d: "youtube.com",
    m: "v",
    v: "yt",
    f: "yt-wandering-dp",
    k: "Analysis",
  };
  ok(classifySourceTier(wanderingBreakdown) === 2 && isTier2AnalyticalChannel(wanderingBreakdown), "Wandering DP classified as Tier 2 analytical channel");
  const gWdp = evaluateEditorialGate(wanderingBreakdown);
  ok(gWdp.pass && gWdp.sourceTier === 2, `Wandering DP lighting breakdown passes without Oscar/Watchlist anchor (${JSON.stringify(gWdp)})`);
  ok(screenStored(wanderingBreakdown, "core").ok, "screenStored keeps Wandering DP lighting breakdown");

  // 4. Accepted (Tier 2): StudioBinder film-analysis essay without Watchlist DoP reference
  const studioBinderEssay = {
    id: "t2-sb-1",
    t: "How Blocking and Camera Movement Build Tension — Cinematography Breakdown",
    u: "https://www.youtube.com/watch?v=sb123456789",
    s: "StudioBinder",
    d: "youtube.com",
    m: "v",
    v: "yt",
    f: "yt-studiobinder",
    k: "Analysis",
  };
  ok(classifySourceTier(studioBinderEssay) === 2 && isTier2AnalyticalChannel(studioBinderEssay), "StudioBinder classified as Tier 2 analytical channel");
  const gSb = evaluateEditorialGate(studioBinderEssay);
  ok(gSb.pass && gSb.sourceTier === 2, `StudioBinder essay passes without Watchlist DoP reference (${JSON.stringify(gSb)})`);
  ok(screenStored(studioBinderEssay, "film").ok, "screenStored keeps StudioBinder visual essay");

  // 5. Rejected (Tier 2 promo): Wandering DP / StudioBinder course sale / enroll now / giveaway
  for (const promoTitle of [
    "Cinematography Masterclass Course Promo — Enroll Now & Save 40%",
    "Black Friday Camera Giveaway | Channel Update",
    "Patreon Teaser: Lighting Rig Unboxing",
  ]) {
    const promoItem = {
      t: promoTitle,
      u: "https://www.youtube.com/watch?v=promo123",
      s: "Wandering DP",
      d: "youtube.com",
      m: "v",
      v: "yt",
      f: "yt-wandering-dp",
    };
    const gp = evaluateEditorialGate(promoItem);
    ok(!gp.pass && (gp.reason === "tier2_promo_fluff" || gp.reason === "commercial_promo"), `Rejects Tier 2 promo clip: "${promoTitle}" (${gp.reason})`);
  }

  // 6. Accepted (Tier 3 with verified Gazette anchor): Watchlist DoP & Cannes-tracked international/Indian film
  const tier3Watchlist = {
    id: "t3-ok-1",
    t: "In Conversation with Cinematographer Roger Deakins on Natural Light",
    u: "https://www.youtube.com/watch?v=indie99999",
    s: "Small Indie Cinema Channel",
    d: "youtube.com",
    m: "v",
    v: "gnews",
    k: "Interview",
  };
  ok(classifySourceTier(tier3Watchlist) === 3 && hasVerifiedGazetteAnchor(tier3Watchlist), "Tier 3 interview with Watchlist DoP has verified Gazette anchor");
  ok(evaluateEditorialGate(tier3Watchlist).pass, "Tier 3 interview featuring Watchlist DoP passes");

  const tier3CannesIndia = {
    id: "t3-ok-2",
    t: "Cannes Grand Prix Winner 'All We Imagine as Light': Cinematographer Ranabir Das Interview",
    u: "https://www.youtube.com/watch?v=cannes8888",
    s: "Independent Cinema Talks",
    d: "youtube.com",
    m: "v",
    v: "gnews",
    k: "Interview",
  };
  ok(classifySourceTier(tier3CannesIndia) === 3 && hasVerifiedGazetteAnchor(tier3CannesIndia), "Tier 3 interview on Cannes-tracked Indian film has verified Gazette anchor");
  ok(evaluateEditorialGate(tier3CannesIndia).pass, "Tier 3 interview on Cannes-tracked Indian film passes (no nationality blocklist)");

  // 7. Accepted (FYC News): FYC screenplay roundup articles from The Playlist & Deadline pass intact and remain discoverable
  const fycPlaylist = {
    id: "fyc-pl-1",
    t: "Read & Download 2026 Oscar FYC Movie Screenplays (PDF Links)",
    u: "https://theplaylist.net/2026-movie-screenplays-read-download-20261229/",
    s: "The Playlist",
    d: "theplaylist.net",
    f: "the-playlist",
    v: "rss",
    k: "News",
  };
  const fycDeadline = {
    id: "fyc-dl-1",
    t: "Read The Screenplay: 'Project Hail Mary' FYC Script Now Available",
    u: "https://deadline.com/2026/12/project-hail-mary-screenplay-read-fyc-123456/",
    s: "Deadline",
    d: "deadline.com",
    f: "deadline-film",
    v: "rss",
    k: "News",
  };
  ok(classifySourceTier(fycPlaylist) === 1 && evaluateEditorialGate(fycPlaylist).pass && filmGate(fycPlaylist).ok, "The Playlist FYC screenplay roundup passes Tier 1 & filmGate");
  ok(classifySourceTier(fycDeadline) === 1 && evaluateEditorialGate(fycDeadline).pass && filmGate(fycDeadline).ok, "Deadline FYC screenplay roundup passes Tier 1 & filmGate");
  const discovered = discoverRoundupUrlsFromGazetteFeed([fycPlaylist, fycDeadline]);
  ok(discovered.length === 2, `FYC screenplay discovery still finds both roundup URLs (got ${discovered.length})`);
}

// =========================================================================
// 7. General Multi-Role Movie Polls / Thin Hubs & Screenwriting-Advice Blogs
// =========================================================================
{
  // go-into-the-story removed from config/gather.json feeds
  const gatherCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "gather.json"), "utf8"));
  ok(
    !(gatherCfg.feeds || []).some((f) => f.id === "go-into-the-story" || /gointothestory|blcklst\.com/i.test(f.url || "")),
    "config/gather.json no longer includes Go Into The Story (gointothestory.blcklst.com) in News/Videos feeds"
  );

  // 1. Rejected: Cine21 111576 general multi-role year-end movie poll & thin hub
  const cine21Poll = {
    id: "cine21-111576",
    t: "[특집] 2026 BEST MOVIE - 한국영화·해외영화 베스트, 올해의 감독·배우·제작자·시나리오·촬영감독",
    u: "https://cine21.com/news/view/?mag_id=111576",
    s: "씨네21",
    d: "cine21.com",
    f: "Site: Cine21",
    v: "gnews",
    l: "ko",
    k: "News",
    x: "이어지는 기사 1/4 — 2026년 한국영화와 해외영화 베스트 10, 올해의 감독·배우·제작자·시나리오·촬영감독을 선정했습니다.",
  };
  ok(isGeneralMoviePollOrHub(cine21Poll), "Cine21 111576 flagged as general multi-role movie poll / thin hub");
  const gC21 = evaluateEditorialGate(cine21Poll);
  ok(!gC21.pass && gC21.reason === "general_movie_poll", `Rejects Cine21 111576 poll (${gC21.reason})`);
  ok(!screenStored(cine21Poll, "film").ok, "screenStored rejects Cine21 111576 poll");
  ok(!filmGate(cine21Poll).ok, "filmGate rejects Cine21 111576 poll");

  // 2. Rejected: Go Into The Story Tweetstorm & screenwriting-advice formats
  const gitsTweet = {
    id: "f10192f9bc6",
    t: "Tweetstorm: Daniel Kunka on the Importance of Ideas",
    u: "https://gointothestory.blcklst.com/tweetstorm-daniel-kunka-on-the-importance-of-ideas/",
    s: "Go Into The Story (The Black List)",
    d: "gointothestory.blcklst.com",
    f: "go-into-the-story",
    v: "rss",
    k: "News",
  };
  ok(isScreenwritingAdviceOrTweetReprint(gitsTweet), "Go Into The Story Tweetstorm flagged as screenwriting advice / tweet reprint");
  const gGits = evaluateEditorialGate(gitsTweet);
  ok(!gGits.pass && gGits.reason === "screenwriting_advice_blog", `Rejects Go Into The Story Tweetstorm (${gGits.reason})`);
  ok(!screenStored(gitsTweet, "film").ok && !filmGate(gitsTweet).ok, "screenStored and filmGate both reject Go Into The Story Tweetstorm");

  for (const adviceTitle of [
    "Screenwriting 101: Anthony Minghella",
    "Page One: Opening Scenes That Hook Readers",
    "Daily Dialogue: Writing Subtext in Spec Scripts",
    "Writing Prompt: Build a Three-Act Turning Point",
  ]) {
    const adviceItem = {
      t: adviceTitle,
      u: "https://nofilmschool.com/example-writing-advice",
      s: "No Film School",
      d: "nofilmschool.com",
      v: "rss",
      k: "News",
    };
    const ga = evaluateEditorialGate(adviceItem);
    ok(!ga.pass && ga.reason === "screenwriting_advice_blog", `Rejects pure screenwriting-advice format: "${adviceTitle}" (${ga.reason})`);
  }

  // 3. Accepted: Dedicated Cine21 cinematographer column/interview
  const cine21DopInterview = {
    id: "f49761cce1a",
    t: "[박홍열의 촬영 미학] 진창의 룩, 박홍열 촬영감독 인터뷰",
    te: "[Park Hong-yeol's Cinematography Aesthetics] Interview with Cinematographer Park Hong-yeol on Lighting and Camera Movement",
    u: "https://cine21.com/news/view/?mag_id=111409",
    s: "씨네21",
    d: "cine21.com",
    f: "Site: Cine21",
    v: "gnews",
    l: "ko",
    k: "Interview",
  };
  ok(!isGeneralMoviePollOrHub(cine21DopInterview), "Dedicated Cine21 DoP interview is NOT flagged as a general poll");
  ok(evaluateEditorialGate(cine21DopInterview).pass, "Dedicated Cine21 DoP interview passes evaluateEditorialGate");

  // 4. Accepted: Dedicated cinematography-only year-end roundup (ASC Most-Read Stories)
  const ascRoundup = {
    id: "asc-wrapped-2026",
    t: "AC Wrapped: Our 10 Most-Read Cinematography Stories of 2026",
    u: "https://theasc.com/articles/ac-wrapped-most-read-stories-2026",
    s: "American Cinematographer",
    d: "theasc.com",
    f: "Site: American Cinematographer (theasc.com)",
    v: "gnews",
    k: "News",
  };
  ok(!isGeneralMoviePollOrHub(ascRoundup) && evaluateEditorialGate(ascRoundup).pass, "Dedicated ASC cinematography year-end roundup passes");
}

console.log(`PASS: ${passed} editorial upgrade tests`);
