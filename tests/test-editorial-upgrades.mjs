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

import { evaluateEditorialGate, cleanHeadlineClutter, isBlockedTabloidDomain, isClickbaitFluffTitle, isSouthAsiaCommercialFluff } from "../scripts/lib/editorial-gate.mjs";
import { cineVerdict } from "../js/cinegate.js";
import { screenStored } from "../scripts/lib/classify.mjs";
import { filmNewsCheck, majorNoise } from "../scripts/lib/film-news.mjs";
import { curateBatch, semanticCluster48h, runNewsCuration } from "../scripts/curate-news-gemini.mjs";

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

  // Feature Films: Most nominated strip does NOT call studioRow; Trending strip still calls studioRow
  const mostNomMatch = homeSrc.match(/function strip\(film\)\{[\s\S]*?\n\}/);
  ok(Boolean(mostNomMatch), "js/home.js strip(film) found");
  const stripBody = mostNomMatch[0];
  const [trendBranch, nomBranch] = stripBody.split("}else{");
  ok(Boolean(trendBranch) && Boolean(nomBranch), "strip(film) has both Trending and Most Nominated branches");
  ok(trendBranch.includes("studioRow(f,true)"), "Trending films strip still renders studioRow");
  ok(!nomBranch.includes("studioRow"), "Most nominated for cinematography (films) omits studioRow completely");

  // TV Series: posterLi accepts noStudio flag and cam strip passes true
  ok(/function posterLi\(s,\s*sub,\s*i,\s*noStudio\)/.test(tvSrc), "js/tv.js posterLi() accepts noStudio flag");
  ok(/cam:[^\n]*posterLi\(o\.s,[^\n]*,\s*0,\s*true\)/.test(tvSrc), "js/tv.js Most nominated for cinematography (TV) passes noStudio=true");
  ok(/trend:[^\n]*posterLi\(o\.s,[^\n]*i \+ 1\)/.test(tvSrc) && !/trend:[^\n]*true\)/.test(tvSrc), "js/tv.js Trending series still displays studio/network");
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

console.log(`PASS: ${passed} editorial upgrade tests`);
