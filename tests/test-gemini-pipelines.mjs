// Comprehensive offline unit tests for all Gemini API pipelines, cache, candidate selection,
// news curation, awards watcher, books/profile enrichment, and failure diagnostics.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { callGeminiJSON, callGeminiText, hasGeminiKey, getGeminiModel, DEFAULT_GEMINI_MODEL } from "../scripts/lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheGet, cacheSet, cacheHas } from "../scripts/lib/ai-cache.mjs";
import { pickTechniqueCandidates, fetchReadableArticle } from "../scripts/lib/techniques-candidates.mjs";
import { runAutoTechniques } from "../scripts/auto-techniques.mjs";
import { runNewsCuration } from "../scripts/curate-news-gemini.mjs";
import { normalizeAnnouncement, mergeWatchedAnnouncement, runWatchAwards } from "../scripts/watch-awards.mjs";
import { runEnrichBooksAndProfiles } from "../scripts/enrich-books-profiles-gemini.mjs";
import { MAJOR, judgePress, verdictOf, clusterPress, groupByKey, nearKeys, mergeGroups, applyPressClusters, newReport, reportMarkdown } from "../scripts/lib/press-ai.mjs";
import { mergeable, pressLead } from "../scripts/lib/dup-title.mjs";
import { filmGate } from "../scripts/lib/classify.mjs";
import { runPressDesk } from "../scripts/curate-news-gemini.mjs";
import { FALLBACK_GEMINI_MODEL } from "../scripts/lib/gemini.mjs";
import { summarizeFailureLog, reportFailureIssue } from "../scripts/diagnose-failure.mjs";

// No pauses between simulated calls (the pauses have a test of their own)
process.env.GEMINI_PACE_LITE_MS = "0"; process.env.GEMINI_PACE_CRAFT_MS = "0";
for (const k of ["GEMINI_MODEL", "GEMINI_MODEL_LITE", "GEMINI_MODEL_CRAFT"]) delete process.env[k];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dg-gemini-test-"));
let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); console.log("  ok   " + msg); passed++; };

try {
  // 1. Shared Gemini client (scripts/lib/gemini.mjs)
  {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    ok(!hasGeminiKey(), "hasGeminiKey() returns false when GEMINI_API_KEY is unset");
    ok(getGeminiModel() === DEFAULT_GEMINI_MODEL && DEFAULT_GEMINI_MODEL === "gemini-3.5-flash-lite", "default model is gemini-3.5-flash-lite");
    const missing = await callGeminiJSON({ prompt: "hi", quiet: true });
    ok(!missing.ok && missing.skipped && missing.reason === "missing_key", "callGeminiJSON() skips cleanly when key is missing");

    let calls = 0;
    let seenHeader = "";
    let seenUrl = "";
    const res = await callGeminiJSON({
      prompt: "test",
      apiKey: "test-secret-key",
      responseSchema: { type: "OBJECT", properties: { a: { type: "INTEGER" } } },
      maxRetries: 2,
      quiet: true,
      fetchImpl: async (url, opts) => {
        calls++;
        seenUrl = url;
        seenHeader = opts.headers["x-goog-api-key"];
        if (calls === 1) return { ok: false, status: 429, headers: new Headers({ "retry-after": "0.01" }), text: async () => "rate limit" };
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => JSON.stringify({
            candidates: [{ content: { parts: [{ text: "{\"a\":42}" }] } }],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
          }),
        };
      },
    });
    ok(res.ok && res.data.a === 42 && calls === 2 && seenHeader === "test-secret-key" && !seenUrl.includes("test-secret-key"), "callGeminiJSON() retries 429, parses Structured Outputs JSON, and sends key via header only");
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }

  // 2. AI Cache (scripts/lib/ai-cache.mjs)
  {
    const cacheFile = path.join(tmp, "cache.json");
    const c = loadAiCache(cacheFile);
    const h = contentHash({ title: "Test" });
    cacheSet(c, "k1", { ok: true }, h, 1000);
    saveAiCache(cacheFile, c, { now: 1000 });
    const c2 = loadAiCache(cacheFile);
    ok(cacheHas(c2, "k1", h, { now: 2000 }) && cacheGet(c2, "k1", h, { now: 2000 }).ok === true, "ai-cache persists and hits on matching hash");
    ok(!cacheHas(c2, "k1", "different-hash", { now: 2000 }), "ai-cache invalidates when content hash changes");
    ok(!cacheHas(c2, "k1", h, { ttlDays: 1, now: 1000 + 2 * 86400000 }), "ai-cache expires entries past ttlDays");
  }

  // 3. Techniques Candidate Picker & Auto-Update (scripts/lib/techniques-candidates.mjs + scripts/auto-techniques.mjs)
  {
    const root = path.join(tmp, "tech-repo");
    fs.mkdirSync(path.join(root, "data", "feed"), { recursive: true });
    fs.mkdirSync(path.join(root, "config"), { recursive: true });
    fs.writeFileSync(path.join(root, "data", "watchlist.json"), JSON.stringify({
      names: [
        { id: "emmanuel-lubezki", name: "Emmanuel Lubezki", hints: [] },
        { id: "lukasz-zal", name: "Łukasz Żal", hints: [] },
      ],
    }));
    fs.writeFileSync(path.join(root, "data", "techniques.json"), JSON.stringify({
      v: 2,
      checked: "2026-12-20",
      films: [
        {
          t: "Thin Film",
          y: 2025,
          dop: "Emmanuel Lubezki",
          k: [{ n: "Single lighting setup", tp: ["Lighting"], x: "Shot entirely with practical sodium-vapor lamps and bounce cards across night exteriors in Mexico City.", src: [["ASC", "https://theasc.com/old-article"]] }],
        },
      ],
    }));
    fs.writeFileSync(path.join(root, "config", "festival-nominations.json"), JSON.stringify({
      version: 1,
      announcements: [{
        id: "oscars", year: 2027, stage: "shortlist",
        categories: [{ name: "Best Cinematography", camera: true, nominees: [{ film: "Fatherland", cinematographer: "Łukasz Żal", year: 2026 }] }],
      }],
    }));
    fs.writeFileSync(path.join(root, "data", "dop-words.json"), JSON.stringify({
      people: {
        "lukasz-zal": {
          w: [
            { t: "Łukasz Żal on Shooting Fatherland on 35mm", u: "https://theasc.com/articles/fatherland-35mm", s: "American Cinematographer" },
            { t: "Fatherland Behind the Scenes", u: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", s: "MUBI", m: "v" },
          ],
        },
        "emmanuel-lubezki": {
          w: [{ t: "Emmanuel Lubezki Breaks Down Thin Film Exposure", u: "https://www.cined.com/thin-film-exposure/", s: "CineD" }],
        },
      },
    }));
    fs.writeFileSync(path.join(root, "data", "dop-profiles.json"), JSON.stringify({
      profiles: { "lukasz-zal": { f: [["Fatherland", 2026]] }, "emmanuel-lubezki": { f: [["Thin Film", 2025]] } },
    }));

    const picked = pickTechniqueCandidates({
      tech: JSON.parse(fs.readFileSync(path.join(root, "data", "techniques.json"), "utf8")),
      wl: JSON.parse(fs.readFileSync(path.join(root, "data", "watchlist.json"), "utf8")),
      nom: JSON.parse(fs.readFileSync(path.join(root, "config", "festival-nominations.json"), "utf8")),
      words: JSON.parse(fs.readFileSync(path.join(root, "data", "dop-words.json"), "utf8")),
      prof: JSON.parse(fs.readFileSync(path.join(root, "data", "dop-profiles.json"), "utf8")),
      maxFilms: 3,
    });
    ok(picked.some((p) => p.t === "Fatherland" && p.group === "A") && picked.some((p) => p.t === "Thin Film" && p.group === "enrich"), "pickTechniqueCandidates() selects Group A season film and <5-technique enrichment film");

    const articleBody = "<article><p>" + "Łukasz Żal shot Fatherland on Arricam LT with Kodak Vision3 500T 5219 at T2.8 using single-source tungsten practicals and vintage Cooke Speed Panchro lenses. ".repeat(6) + "</p></article>";
    const mockFetch = async (u) => {
      if (u.includes("youtube.com/oembed")) return { status: 200, ok: true, text: async () => "{}" };
      return { status: 200, ok: true, url: u, text: async () => articleBody };
    };
    const readRes = await fetchReadableArticle("https://theasc.com/articles/fatherland-35mm", mockFetch);
    ok(readRes.ok && readRes.text.includes("Arricam LT"), "fetchReadableArticle() extracts clean prose from HTTP 200 article");

    const asked = [];
    const runRes = await runAutoTechniques({
      root,
      dataDir: path.join(root, "data"),
      dryRun: false,
      maxFilms: 2,
      fetchImpl: mockFetch,
      geminiFn: async (o) => {
        asked.push(o);
        const evidence = [{ source: 1, quote: "Arricam LT with Kodak Vision3 500T 5219 at T2.8 using single-source tungsten practicals" }];
        return { ok: true, data: { techniques: [
          { n: "One tungsten source a room", tp: ["Lighting", "Exposure"], x: "Night interiors rely on a single tungsten practical, metered at T2.8, so the corners of each room are allowed to go black.", evidence, searchKeywords: ["practical lamp", "tungsten"], season: 0 },
          { n: "Old glass on a sharp stock", tp: ["Lens", "Texture"], x: "Speed Panchros from Cooke take the edge off the 35mm picture: highlights bloom slightly and skin stays soft.".replace("35mm ", ""), evidence, searchKeywords: ["cooke"], season: 0 },
          { n: "500T for everything", tp: ["Negative"], x: "One stock, Kodak 5219, went through the Arricam for the whole shoot, which keeps grain and color the same from scene to scene.", evidence, searchKeywords: ["kodak"], season: 0 },
        ] } };
      },
    });
    const savedTech = JSON.parse(fs.readFileSync(path.join(root, "data", "techniques.json"), "utf8"));
    const fl = savedTech.films.find((f) => f.t === "Fatherland");
    ok(runRes.changed && fl && fl.k.length === 3 && !("quote" in fl.k[0]) && fl.more.length === 2 && fl.more[1].k === "Interview" && fl.k[0].src[0][0] === "American Cinematographer", "runAutoTechniques() saves the cards without their evidence, with the checked video and the interview they rest on");
    ok(asked.length === 2 && asked.every((o) => o.tier === "craft"), "one craft request a title when nothing needs correcting");
    const again = await runAutoTechniques({ root, dataDir: path.join(root, "data"), maxFilms: 2, fetchImpl: mockFetch, geminiFn: async (o) => { asked.push(o); return { ok: false, reason: "api_error" }; } });
    ok(!again.changed && asked.length === 2, "a title whose pages were read is not asked for again");
  }

  // 4. Smart News Curation (scripts/curate-news-gemini.mjs)
  {
    const root = path.join(tmp, "curate-repo");
    fs.mkdirSync(path.join(root, "data", "feed"), { recursive: true });
    fs.writeFileSync(path.join(root, "data", "feed", "latest.json"), JSON.stringify([
      { id: "f1", t: "How Greig Fraser Lit Dune with LED Softboxes", u: "https://theasc.com/dune", s: "ASC", x: "Breakdown of lighting.", n: [] },
      { id: "f2", t: "Studio Buys Festival Comedy for $10M", u: "https://variety.com/deal", s: "Variety", x: "Distribution deal.", n: [] },
    ]));
    let gemCalls = 0;
    const mockGem = async () => {
      gemCalls++;
      return {
        ok: true,
        data: {
          items: [
            { key: "feed:f1", craft: true, summary: "Fraser explains custom LED softbox rigs used for desert exteriors.", dops: ["Greig Fraser"], films: ["Dune"], topics: ["Lighting"] },
            { key: "feed:f2", craft: false, summary: "", dops: [], films: [], topics: [] },
          ],
        },
      };
    };
    const r1 = await runNewsCuration({ root, geminiFn: mockGem });
    const r2 = await runNewsCuration({ root, geminiFn: mockGem });
    const savedLatest = JSON.parse(fs.readFileSync(path.join(root, "data", "feed", "latest.json"), "utf8"));
    ok(r1.processed === 2 && r2.processed === 0 && gemCalls === 1 && savedLatest[0].aiCraft === true && savedLatest[0].n.includes("Greig Fraser") && savedLatest[1].aiCraft === false, "runNewsCuration() batches craft curation, tags DoP, and caches URLs so second run makes 0 Gemini calls");
  }

  // 5. Awards & Shortlists Watcher (scripts/watch-awards.mjs)
  {
    const conf = { version: 1, announcements: [{ id: "oscars", year: 2027, stage: "shortlist", categories: [{ name: "Best Cinematography", camera: true, nominees: [{ film: "A" }] }] }] };
    const nom = normalizeAnnouncement(
      { id: "oscars", name: "Academy Awards", editionFmt: (y) => `${y - 1928}th Academy Awards` },
      { hasAnnouncement: true, stage: "nominated", ceremonyYear: 2027, announcedAt: "2027-01-22", categories: [
        { name: "Best Picture", camera: false, nominees: [{ film: "Fatherland" }] },
        { name: "Best Cinematography", camera: true, nominees: [{ film: "Fatherland", cinematographer: "Łukasz Żal" }] },
      ] },
      "https://press.oscars.org/news/99th-nominations",
      "2027-01-22"
    );
    ok(nom && nom.categories[0].camera === true && mergeWatchedAnnouncement(conf, nom) && conf.announcements[0].stage === "nominated", "watch-awards upgrades shortlist -> nominated and orders Cinematography first");
    const downgrade = normalizeAnnouncement(
      { id: "oscars", name: "Academy Awards", editionFmt: (y) => `${y - 1928}th Academy Awards` },
      { hasAnnouncement: true, stage: "shortlist", ceremonyYear: 2027, announcedAt: "2027-01-23", categories: [{ name: "Best Cinematography", camera: true, nominees: [{ film: "A" }] }] },
      "https://press.oscars.org/news/old",
      "2027-01-23"
    );
    ok(!mergeWatchedAnnouncement(conf, downgrade) && conf.announcements[0].stage === "nominated", "watch-awards never downgrades nominated -> shortlist");

    const awRoot = path.join(tmp, "aw-repo");
    fs.mkdirSync(path.join(awRoot, "config"), { recursive: true });
    fs.mkdirSync(path.join(awRoot, "data"), { recursive: true });
    fs.writeFileSync(path.join(awRoot, "config", "festival-nominations.json"), JSON.stringify({ version: 1, announcements: [] }));
    const awRes = await runWatchAwards({
      root: awRoot,
      dataDir: path.join(awRoot, "data"),
      fetchImpl: async () => ({ status: 200, ok: true, text: async () => "<main><p>" + "Official ASC Awards 2027 Cinematography nominees announced: Fatherland shot by Łukasz Żal. ".repeat(10) + "</p></main>" }),
      geminiFn: async ({ prompt }) => ({
        ok: true,
        data: prompt.includes("Target Award: ASC Awards")
          ? { hasAnnouncement: true, stage: "nominated", ceremonyYear: 2027, announcedAt: "2027-01-15", categories: [{ name: "Theatrical Feature Film", camera: true, nominees: [{ film: "Fatherland", cinematographer: "Łukasz Żal" }] }] }
          : { hasAnnouncement: false, stage: "shortlist", ceremonyYear: 2027, announcedAt: "", categories: [] },
      }),
    });
    ok(awRes.changed && awRes.added.length === 1, "runWatchAwards() detects official announcement and saves config/festival-nominations.json");
  }

  // 6. Books & Profiles Enrichment (scripts/enrich-books-profiles-gemini.mjs)
  {
    const root = path.join(tmp, "enrich-repo");
    fs.mkdirSync(path.join(root, "config"), { recursive: true });
    fs.mkdirSync(path.join(root, "data"), { recursive: true });
    fs.writeFileSync(path.join(root, "config", "books-discovered.json"), JSON.stringify({
      books: [
        { title: "Masters of Light", authors: ["Dennis Schaefer"], description: "Existing blurb.", craftTags: ["lighting"] },
        { title: "Painting with Light", authors: ["John Alton"], description: "" },
      ],
    }));
    const eRes = await runEnrichBooksAndProfiles({
      root,
      dataDir: path.join(root, "data"),
      geminiFn: async () => ({
        ok: true,
        data: { items: [{ key: "book:painting with light", description: "Classic treatise on noir lighting, shadow placement, and practical studio setups.", craftTags: ["lighting", "framing"] }] },
      }),
    });
    const savedBooks = JSON.parse(fs.readFileSync(path.join(root, "config", "books-discovered.json"), "utf8"));
    ok(eRes.changedBooks && eRes.enrichedBooks === 1 && savedBooks.books[0].description === "Existing blurb." && savedBooks.books[1].craftTags.includes("lighting"), "runEnrichBooksAndProfiles() enriches only missing entries without overwriting existing descriptions");
  }

  // 7. Failure Diagnostics (scripts/diagnose-failure.mjs)
  {
    const diag = await summarizeFailureLog("Error: test-techniques failed on line 11", {
      workflow: "Techniques Auto-Update (Gemini)",
      runUrl: "https://github.com/ngnmphuc/dop-gazette/actions/runs/1",
      geminiFn: async () => ({ ok: true, text: "1. **Probable Root Cause**\nDescription exceeded 300 chars." }),
    });
    ok(diag.usedGemini && diag.title === "[Diagnostics] Techniques Auto-Update (Gemini)" && diag.body.includes("Probable Root Cause"), "summarizeFailureLog() formats Gemini root-cause diagnostics");

    let postedUrl = "";
    const rep = await reportFailureIssue({
      workflow: "Watch Awards",
      repo: "ngnmphuc/dop-gazette",
      token: "gh-tok",
      geminiFn: async () => ({ ok: false, reason: "missing_key", text: "" }),
      fetchImpl: async (url, opts) => {
        if (opts?.method === "POST") { postedUrl = url; return { ok: true, json: async () => ({ number: 99 }) }; }
        return { ok: true, json: async () => [] };
      },
    });
    ok(rep.posted && rep.created === 99 && postedUrl.endsWith("/issues"), "reportFailureIssue() opens GitHub Issue cleanly even when Gemini is unavailable");
  }

  // 8. Google Search Grounding + HTTP 400 Schema Fallback + Two-Tier Full Metadata Backfill
  {
    const {
      fillScalar,
      verifyGroundedUrl,
      applyGroundedFilmFields,
      applyGroundedBookFields,
      applyGroundedProfileFields,
      runBackfillMissing,
    } = await import("../scripts/backfill-missing-gemini.mjs");

    // Grounding payload, HTTP 400 fallback when google_search + responseSchema is rejected, and groundingSources extraction
    let reqBodies = [];
    const gRes = await callGeminiJSON({
      prompt: "Find specs for Wild Horse Nine",
      apiKey: "test-key",
      searchGrounding: true,
      responseSchema: { type: "OBJECT", properties: { camera: { type: "ARRAY", items: { type: "STRING" } } } },
      quiet: true,
      fetchImpl: async (_url, opts) => {
        const body = JSON.parse(opts.body);
        reqBodies.push(body);
        if (reqBodies.length === 1) {
          return { ok: false, status: 400, headers: new Headers(), text: async () => JSON.stringify({ error: { message: "Tool use with responseSchema is unsupported" } }) };
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => JSON.stringify({
            candidates: [{
              content: { parts: [{ text: "```json\n{\"camera\":[\"ARRI Alexa 35\"]}\n```" }] },
              groundingMetadata: {
                groundingChunks: [
                  { web: { uri: "https://www.imdb.com/title/tt15799564/technical/", title: "IMDb" } },
                ],
              },
            }],
          }),
        };
      },
    });
    ok(
      gRes.ok && gRes.fellBackFromSchema && reqBodies.length === 2
        && Array.isArray(reqBodies[0].tools) && reqBodies[0].tools[0].google_search
        && !reqBodies[1].generationConfig.responseSchema
        && gRes.data.camera[0] === "ARRI Alexa 35"
        && gRes.groundingSources.length === 1 && gRes.groundingSources[0].uri === "https://www.imdb.com/title/tt15799564/technical/",
      "callGeminiJSON(searchGrounding: true) sends google_search tool, auto-falls back on HTTP 400, and extracts groundingSources"
    );

    // Reject ungrounded Tier 2 fields & protect forbidden fields
    const ungroundedFilm = { t: "Mystery Film", dir: ["Existing Dir"], dop: [], camera: [], tor: { ok: true }, img: "https://keep.example/p.jpg" };
    ok(!applyGroundedFilmFields(ungroundedFilm, { dir: ["Overwritten"], dop: ["Invented DoP"], camera: ["ALEXA 35"], im: "tt1234567" }, []), "applyGroundedFilmFields() rejects ALL Tier 2 fields when groundingSources is empty");
    ok(ungroundedFilm.dop.length === 0 && ungroundedFilm.dir[0] === "Existing Dir", "ungrounded film remains untouched");

    const groundedSources = [{ uri: "https://www.imdb.com/title/tt1234567/", title: "IMDb" }];
    ok(applyGroundedFilmFields(ungroundedFilm, { dir: ["Overwritten"], dop: ["Łukasz Żal"], camera: ["ARRI Alexa 35"], aspectRatio: ["2.39:1"], im: "tt1234567", runtime: null }, groundedSources), "applyGroundedFilmFields() fills only empty fields when grounded");
    ok(ungroundedFilm.dir[0] === "Existing Dir" && ungroundedFilm.dop[0] === "Łukasz Żal" && ungroundedFilm.im === "tt1234567" && ungroundedFilm.runtime === undefined, "non-destructive merge keeps existing dir and ignores null runtime");
    ok(!fillScalar(ungroundedFilm, "img", "https://evil.example/new.jpg") && !fillScalar(ungroundedFilm, "tor", "bad"), "forbidden keys (img, tor, sub, coverUrl) are never overwritten");

    // HTTP 200 URL guard
    const okUrl = await verifyGroundedUrl("https://www.imdb.com/title/tt1234567/", groundedSources, async () => ({ status: 200 }));
    const notInSources = await verifyGroundedUrl("https://invented.example/page", groundedSources, async () => ({ status: 200 }));
    const deadUrl = await verifyGroundedUrl("https://www.imdb.com/title/tt1234567/", groundedSources, async () => ({ status: 404 }));
    ok(okUrl === "https://www.imdb.com/title/tt1234567/" && notInSources === null && deadUrl === null, "verifyGroundedUrl() accepts only verbatim groundingSources URLs that return HTTP 200");

    // Book & Profile Tier 2 verification
    const bk = { title: "Cinematography", publisher: "", isbn13: "" };
    ok(!applyGroundedBookFields(bk, { publisher: "Focal Press", isbn13: "9780240812090" }, []), "applyGroundedBookFields() rejects ungrounded data");
    ok(applyGroundedBookFields(bk, { publisher: "Focal Press", publishYear: 2016, pageCount: 384, isbn13: "978-0-240-81209-0" }, groundedSources) && bk.isbn13 === "9780240812090", "applyGroundedBookFields() normalizes verified ISBN-13 when grounded");

    const pr = { n: "Roger Deakins", birthYear: null, society: "" };
    ok(applyGroundedProfileFields(pr, { birthYear: 1949, nationality: "British", society: "ASC, BSC", notableAwards: ["Academy Award for Best Cinematography"] }, groundedSources) && pr.birthYear === 1949 && pr.society === "ASC, BSC", "applyGroundedProfileFields() fills verified biography fields when grounded");

    // Full offline runBackfillMissing() + delta cache hit on 2nd run
    const bfRoot = path.join(tmp, "bf-repo");
    fs.mkdirSync(path.join(bfRoot, "data", "feed"), { recursive: true });
    fs.writeFileSync(path.join(bfRoot, "data", "books.json"), JSON.stringify({ meta: {}, books: [{ id: "b1", title: "Painting with Light", authors: ["John Alton"], description: "", craftTags: [], publisher: "", isbn13: "" }] }));
    fs.writeFileSync(path.join(bfRoot, "data", "dop-profiles.json"), JSON.stringify({ meta: {}, profiles: { "roger-deakins": { n: "Roger Deakins", f: [["Blade Runner 2049", 2017]], w: [], m: [] } } }));
    fs.writeFileSync(path.join(bfRoot, "data", "film-metadata.json"), JSON.stringify({ v: 2, films: [{ t: "Fatherland", y: 2026, dir: [], dop: [], camera: [], lens: [], aspectRatio: [], im: "" }] }));
    fs.writeFileSync(path.join(bfRoot, "data", "feed", "latest.json"), JSON.stringify([{ id: "n1", t: "Roger Deakins on Practical Lighting", u: "https://theasc.com/deakins", s: "ASC", n: [] }]));
    let bfCalls = 0;
    const mockBfGem = async ({ prompt, searchGrounding }) => {
      bfCalls++;
      if (!searchGrounding && prompt.includes("book")) return { ok: true, data: { items: [{ key: "t1:book:b1", description: "Classic guide to film noir lighting and composition.", craftTags: ["lighting", "framing"], topics: ["lighting"] }] }, groundingSources: [] };
      if (!searchGrounding && prompt.includes("cinematographer bios")) return { ok: true, data: { items: [{ key: "t1:dop:roger-deakins", bio: "British cinematographer known for naturalistic lighting.", visualStyle: "Clean framing and motivated practicals.", craftTags: ["lighting", "framing"] }] }, groundingSources: [] };
      if (!searchGrounding && prompt.includes("synopses")) return { ok: true, data: { items: [{ key: "t1:film:fatherland|2026", synopsis: "A stark drama exploring memory and identity.", genres: ["Drama"], craftTags: ["lighting"] }] }, groundingSources: [] };
      if (!searchGrounding && prompt.includes("news/interviews")) return { ok: true, data: { items: [{ key: "t1:feed:n1", aiSummary: "Deakins discusses motivated practical lighting rigs.", aiTopics: ["Lighting"], aiFilms: [], dops: ["Roger Deakins"] }] }, groundingSources: [] };
      if (searchGrounding && prompt.includes("Fatherland")) return { ok: true, data: { dir: ["Dir A"], dop: ["Łukasz Żal"], camera: ["Arricam LT"], im: "tt37304295" }, groundingSources: groundedSources };
      if (searchGrounding && prompt.includes("Painting with Light")) return { ok: true, data: { publisher: "University of California Press", publishYear: 1995, pageCount: 224, isbn13: "9780520200685" }, groundingSources: groundedSources };
      if (searchGrounding && prompt.includes("Roger Deakins")) return { ok: true, data: { birthYear: 1949, nationality: "British", society: "ASC, BSC" }, groundingSources: groundedSources };
      return { ok: true, data: {}, groundingSources: [] };
    };
    const bf1 = await runBackfillMissing({ root: bfRoot, dataDir: path.join(bfRoot, "data"), limit: 10, groundedLimit: 10, geminiFn: mockBfGem });
    const callsAfterFirst = bfCalls;
    const bf2 = await runBackfillMissing({ root: bfRoot, dataDir: path.join(bfRoot, "data"), limit: 10, groundedLimit: 10, geminiFn: mockBfGem });
    ok(
      bf1.stats.t1Books === 1 && bf1.stats.t1Profiles === 1 && bf1.stats.t1Films === 1 && bf1.stats.t1News === 1
        && bf1.stats.t2Films === 1 && bf1.stats.t2Books === 1 && bf1.stats.t2Profiles === 1
        && bf2.changedFiles.length === 0 && bfCalls === callsAfterFirst,
      "runBackfillMissing() backfills Tier 1 + grounded Tier 2 across all 4 targets and caches so second run makes 0 Gemini calls"
    );
  }

  // 10. Models by tier, pauses, circuit breaker, length cap, text only (27 Dec 2026)
  {
    const { buildUserParts, capText, resetGeminiState, quotaExhausted, outOfQuota, MAX_PROMPT_CHARS, PACE_MS } = await import("../scripts/lib/gemini.mjs");
    const reply = (status, text = "{\"a\":1}") => ({ ok: status === 200, status, headers: new Headers({ "retry-after": "0.001" }), text: async () => (status === 200 ? JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) : "busy") });
    const modelOf = (u) => /models\/([^:]+)/.exec(u)[1];
    ok(getGeminiModel() === "gemini-3.5-flash-lite" && getGeminiModel(undefined, "craft") === "gemini-helium", "lite is gemini-3.5-flash-lite, craft is gemini-helium");
    process.env.GEMINI_MODEL_LITE = "lite-x"; process.env.GEMINI_MODEL_CRAFT = "craft-x";
    ok(getGeminiModel() === "lite-x" && getGeminiModel(undefined, "craft") === "craft-x", "GEMINI_MODEL_LITE and GEMINI_MODEL_CRAFT name other models");
    process.env.GEMINI_MODEL = "one-run"; ok(getGeminiModel(undefined, "craft") === "one-run", "GEMINI_MODEL is an override for a single run");
    for (const k of ["GEMINI_MODEL", "GEMINI_MODEL_LITE", "GEMINI_MODEL_CRAFT"]) delete process.env[k];
    const src = (f) => fs.readFileSync(f, "utf8"), all = fs.readdirSync("scripts").filter((f) => f.endsWith(".mjs")).map((f) => "scripts/" + f).concat("scripts/lib/press-ai.mjs");
    const craft = all.filter((f) => /tier: "craft"/.test(src(f))).sort();
    ok(craft.join() === "scripts/auto-techniques.mjs,scripts/watch-awards.mjs", "only the techniques and awards jobs use the craft model");
    ok(all.concat("scripts/lib/gemini.mjs").every((f) => !/fileData|file_data|upload\/v1beta|youtubeUrl|withGeminiUploadedFile/.test(src(f))), "no script uploads a file or sends a video address");
    ok(fs.readdirSync(".github/workflows").every((f) => !/^\s*GEMINI_MODEL:/m.test(src(".github/workflows/" + f))), "no workflow passes one model for everything");
    const crons = ["watch-awards", "techniques-auto", "enrich-books-profiles", "backfill-missing", "summarize-media"].map((f) => { const m = /cron: ["'](\d+) (\d+) /.exec(src(`.github/workflows/${f}.yml`)); return +m[2] * 60 + +m[1]; });
    ok(crons.every((t, i) => !i || t - crons[i - 1] >= 60), "the daily Gemini jobs start at least an hour apart");

    ok(PACE_MS.lite === 5000 && PACE_MS.craft === 15000, "5 seconds between lite calls, 15 between craft calls");
    resetGeminiState(); process.env.GEMINI_PACE_LITE_MS = "60"; const times = [], stamp = async () => { times.push(Date.now()); return reply(200); };
    await Promise.all([1, 2, 3].map(() => callGeminiJSON({ prompt: "x", apiKey: "k", quiet: true, fetchImpl: stamp })));
    process.env.GEMINI_PACE_LITE_MS = "0";
    ok(times[1] - times[0] >= 50 && times[2] - times[1] >= 50, "calls wait their turn, also when made at the same time");

    resetGeminiState(); let n = 0; const seen = [], busy = async (u) => { n++; seen.push(modelOf(u)); return reply(429); }, call = (o) => callGeminiJSON({ prompt: "x", apiKey: "k", quiet: true, ...o });
    const b1 = await call({ fetchImpl: busy, maxRetries: 9 }), n1 = n, b2 = await call({ fetchImpl: busy, maxRetries: 0 }), n2 = n, b3 = await call({ fetchImpl: busy });
    ok(n1 === 3 && !b1.quotaExhausted && n2 === 4 && b2.quotaExhausted && outOfQuota(b2) && b3.reason === "quota_exhausted" && n === 4 && quotaExhausted("gemini-3.5-flash-lite"), "two retries at most; after two refused calls in a row the model is not asked again");
    resetGeminiState(); await call({ fetchImpl: busy, maxRetries: 0 }); await call({ fetchImpl: async () => reply(200) }); await call({ fetchImpl: busy, maxRetries: 0 });
    ok(!quotaExhausted("gemini-3.5-flash-lite"), "an answer in between resets the count");
    resetGeminiState(); seen.length = 0; const half = async (u) => { seen.push(modelOf(u)); return /helium/.test(u) ? reply(429) : reply(200); };
    const c1 = await call({ tier: "craft", fetchImpl: half, maxRetries: 0 }), c2 = await call({ tier: "craft", fetchImpl: half, maxRetries: 0 }), c3 = await call({ tier: "craft", fetchImpl: half, maxRetries: 0 });
    ok(c1.ok && c2.ok && c3.ok && seen.join() === "gemini-helium,gemini-3.5-flash-lite,gemini-helium,gemini-3.5-flash-lite,gemini-3.5-flash-lite", "when the craft model is out of quota its work goes on with lite");
    resetGeminiState();

    const long = "line of text\n".repeat(20000); let sent = 0;
    await call({ prompt: long, systemInstruction: "s".repeat(20000), fetchImpl: async (u, o) => { const b = JSON.parse(o.body); sent = b.contents[0].parts[0].text.length + b.systemInstruction.parts[0].text.length; return reply(200); } });
    ok(MAX_PROMPT_CHARS === 60000 && sent > 50000 && sent <= 60000 && capText(long, 100).endsWith("text"), "no request carries more than 60,000 characters, whatever the caller passes");
    const parts = buildUserParts({ prompt: "Summarize", youtubeUrl: "https://www.youtube.com/watch?v=abcdefghijk", fileUri: "https://files/x" });
    ok(parts.length === 1 && Object.keys(parts[0]).join() === "text", "a request holds text only");
  }

  // 11. Videos and podcasts: from published text only
  {
    const { summarizeVideoItem, summarizePodcastItem, runMediaSummarization, MAX_TRANSCRIPT_CHARS } = await import("../scripts/summarize-media-gemini.mjs");
    const sampleData = {
      tldr: "Roger Deakins explains motivated single-source soft lighting using an ARRI SkyPanel through unbleached muslin.",
      keyPoints: [
        "Bounced soft key light through unbleached muslin for natural skin falloff.",
        "Shot wide open on ARRI Signature Primes to isolate subjects in dim interiors.",
        "Kept negative fill close on the shadow side to maintain contrast ratio.",
      ],
      gearMentioned: ["ARRI ALEXA Mini LF", "ARRI Signature Primes", "ARRI SkyPanel"],
    };

    // Video 1: captions available -> summarySource: "transcript"
    const vCap = await summarizeVideoItem(
      { id: "v1", t: "Lighting Breakdown", u: "https://www.youtube.com/watch?v=abcdefghijk", s: "ASC" },
      {
        transcriptFetcher: async () => "We used an ARRI ALEXA Mini LF with Signature Primes and bounced a SkyPanel into unbleached muslin with heavy negative fill on set for every interior scene.",
        geminiFn: async () => ({ ok: true, data: sampleData }),
      },
    );
    ok(vCap.ok && vCap.summary.summarySource === "transcript" && vCap.summary.keyPoints.length === 3, "summarizeVideoItem() uses captions first (summarySource: 'transcript')");

    // Video 2: no captions -> no call
    let asked2 = 0;
    const vYt = await summarizeVideoItem({ id: "v2", t: "Anamorphic Test", u: "https://youtu.be/12345678901", s: "Cooke" }, { transcriptFetcher: async () => "", geminiFn: async () => { asked2++; return { ok: true, data: sampleData }; } });
    ok(!vYt.ok && vYt.reason === "no_transcript" && asked2 === 0, "a video without captions is skipped without a call");
    let len = 0, opt = null;
    await summarizeVideoItem({ id: "v9", t: "Long", u: "https://youtu.be/12345678901", s: "Cooke" }, { transcriptFetcher: async () => "word ".repeat(9000), geminiFn: async (o) => { len = o.prompt.length; opt = o; return { ok: true, data: { ...sampleData, keyPoints: Array.from({ length: 8 }, (_, i) => "A concrete lighting point number " + i) } }; } });
    ok(MAX_TRANSCRIPT_CHARS === 18000 && len <= 18100 && len > 17000 && opt.tier === "lite" && !opt.responseSchema.properties.transcript && !opt.youtubeUrl && !opt.fileUri, "at most 18,000 characters of a transcript go to the lite model, and no transcript is asked for");

    // Video 3: non-YouTube URL -> skips cleanly (NEVER summarizes from title alone)
    let calledOnNonYt = false;
    const vSkip = await summarizeVideoItem(
      { id: "v3", t: "Vimeo Short", u: "https://vimeo.com/12345678", s: "Vimeo" },
      { geminiFn: async () => { calledOnNonYt = true; return { ok: true, data: sampleData }; } },
    );
    ok(!vSkip.ok && vSkip.skipped && !calledOnNonYt, "summarizeVideoItem() skips cleanly without calling Gemini on title alone");

    // Podcast 1: no transcriptUrl and no audio URL -> skips cleanly (NEVER summarizes from title alone)
    let calledOnTitleOnlyPod = false;
    const pSkip = await summarizePodcastItem(
      { id: "p1", t: "Episode 100", u: "https://podcasts.apple.com/ep100", s: "Team Deakins" },
      { geminiFn: async () => { calledOnTitleOnlyPod = true; return { ok: true, data: sampleData }; } },
    );
    ok(!pSkip.ok && pSkip.skipped && !calledOnTitleOnlyPod, "summarizePodcastItem() skips cleanly when no transcript exists");

    const pAudio = await summarizePodcastItem({ id: "p2", t: "Audio only", u: "https://pod.example/ep2", au: "https://pod.example/ep2.mp3" }, { fetchImpl: async () => { throw new Error("audio must not be read"); }, geminiFn: async () => { calledOnTitleOnlyPod = true; return { ok: true, data: sampleData }; } });
    ok(!pAudio.ok && pAudio.reason === "no_transcript" && !calledOnTitleOnlyPod, "an episode with audio only is skipped; the audio is never downloaded");
    const { parseFeed } = await import("../scripts/lib/feed.mjs");
    const pf = parseFeed('<rss><channel><title>Pod</title><item><title>Ep</title><link>https://p.example/1</link><enclosure url="https://p.example/1.mp3" type="audio/mpeg"/><podcast:transcript url="https://p.example/1.html" type="text/html"/><podcast:transcript url="https://p.example/1.vtt" type="text/vtt"/></item></channel></rss>');
    ok(pf.items[0].transcript === "https://p.example/1.vtt", "the transcript a podcast feed links is read, plain text first");

    // Full runMediaSummarization() writes media-summaries.json and caches
    const mRoot = path.join(tmp, "media-repo");
    fs.mkdirSync(path.join(mRoot, "data", "feed"), { recursive: true });
    fs.writeFileSync(path.join(mRoot, "data", "feed", "latest.json"), JSON.stringify([
      { id: "fv1", t: "Deakins on Lighting", u: "https://www.youtube.com/watch?v=abcdefghijk", m: "v", s: "ASC" },
      { id: "fp1", t: "Team Deakins Ep 1", u: "https://pod.example/1", au: "https://pod.example/1.mp3", transcriptUrl: "https://pod.example/1.vtt", m: "a", s: "Team Deakins" },
    ]));
    const spoken = "We bounced a SkyPanel into muslin and kept heavy negative fill on the shadow side. ".repeat(6);
    let mCalls = 0;
    const mockMediaGem = async () => { mCalls++; return { ok: true, data: sampleData }; };
    const m1 = await runMediaSummarization({
      root: mRoot, dataDir: path.join(mRoot, "data"), videoLimit: 5, podcastLimit: 5,
      geminiFn: mockMediaGem,
      transcriptFetcher: async () => spoken, podTranscriptFetcher: async () => spoken,
    });
    const mCallsAfter1 = mCalls;
    const m2 = await runMediaSummarization({
      root: mRoot, dataDir: path.join(mRoot, "data"), videoLimit: 5, podcastLimit: 5,
      geminiFn: mockMediaGem, transcriptFetcher: async () => spoken, podTranscriptFetcher: async () => spoken,
    });
    const savedSummaries = JSON.parse(fs.readFileSync(path.join(mRoot, "data", "media-summaries.json"), "utf8"));
    ok(
      m1.videosDone === 1 && m1.podcastsDone === 1
        && savedSummaries.items.fv1.summarySource === "transcript" && savedSummaries.items.fp1.summarySource === "transcript" && savedSummaries.items.fv1.hasTranscript === false
        && !fs.existsSync(path.join(mRoot, "data", "media-transcripts"))
        && m2.videosDone === 0 && m2.podcastsDone === 0 && mCalls === mCallsAfter1,
      "runMediaSummarization() writes summaries only, no transcript files, and skips what is done on the 2nd run"
    );
  }

  // Out of quota half way: what is done is saved and the job ends normally
  {
    const { resetGeminiState } = await import("../scripts/lib/gemini.mjs"), { runMediaSummarization } = await import("../scripts/summarize-media-gemini.mjs"), { runBackfillMissing } = await import("../scripts/backfill-missing-gemini.mjs");
    const root = path.join(tmp, "quota"), D = path.join(root, "data"); fs.mkdirSync(path.join(D, "feed"), { recursive: true });
    fs.writeFileSync(path.join(D, "feed", "latest.json"), JSON.stringify([1, 2, 3, 4, 5].map((i) => ({ id: "q" + i, t: "Video " + i, u: "https://www.youtube.com/watch?v=abcdefghij" + i, m: "v", s: "ASC" }))));
    let n = 0; const limited = async (o) => { n++; if (n === 1) return { ok: true, data: { tldr: "A summary.", keyPoints: ["Soft key light through muslin on set.", "Negative fill on the shadow side.", "Shot wide open for skin."], gearMentioned: [] } }; const f = async () => ({ ok: false, status: 429, headers: new Headers({ "retry-after": "0.001" }), text: async () => "" }); return callGeminiJSON({ ...o, apiKey: "k", quiet: true, maxRetries: 0, fetchImpl: f }); };
    resetGeminiState(); const m = await runMediaSummarization({ root, dataDir: D, videoLimit: 5, podcastLimit: 0, geminiFn: limited, transcriptFetcher: async () => "We bounced a SkyPanel into muslin with heavy negative fill on set. ".repeat(6) });
    const kept = JSON.parse(fs.readFileSync(path.join(D, "media-summaries.json"), "utf8"));
    ok(m.videosDone === 1 && Object.keys(kept.items).length === 1 && n <= 3, "media: the first summary is saved when the quota runs out, and the rest is left for the next run");
    // grounded search: three a day over all targets and all runs
    fs.writeFileSync(path.join(D, "feed", "latest.json"), "[]");
    fs.writeFileSync(path.join(D, "film-metadata.json"), JSON.stringify({ v: 2, films: Array.from({ length: 9 }, (_, i) => ({ t: "Film " + i, y: 2026 })) }));
    fs.writeFileSync(path.join(D, "books.json"), JSON.stringify({ books: [{ id: "b", title: "Book", description: "x", craftTags: ["lens"] }] }));
    let g = 0; const ground = async (o) => { assert.equal(o.tier, "lite"); if (o.searchGrounding) g++; return { ok: true, data: { items: [] }, groundingSources: [] }; }, day = Date.parse("2026-12-27T05:10:00Z");
    await runBackfillMissing({ root, dataDir: D, geminiFn: ground, now: day }); const g1 = g; await runBackfillMissing({ root, dataDir: D, geminiFn: ground, now: day + 36e5 }); const g2 = g; await runBackfillMissing({ root, dataDir: D, geminiFn: ground, now: day + 864e5 });
    ok(g1 === 3 && g2 === 3 && g === 6, "backfill: at most 3 grounded searches a day in all, also over several runs");
    let q = 0; await runBackfillMissing({ root, dataDir: D, geminiFn: async () => { q++; return { ok: false, reason: "quota_exhausted", quotaExhausted: true }; }, now: day + 5 * 864e5 });
    ok(q === 1, "backfill: nothing more is asked once the quota is gone");
    resetGeminiState();
  }

  // 12. Wave 2: 4-Lane Semantic Classification + 48h Semantic Story Clustering (with automatic regex/deterministic fallback)
  {
    const { classifyLaneBatch, semanticCluster48h } = await import("../scripts/curate-news-gemini.mjs");
    const batch = [
      { key: "k1", title: "How Hoyte van Hoytema Shot IMAX 65mm Night Exteriors", source: "American Cinematographer", snippet: "Custom Panavision lenses and tungsten rigs." },
      { key: "k2", title: "A24 Acquires North American Rights to Sundance Title", source: "Deadline", snippet: "Distribution deal closed for $5M." },
    ];
    const clsRes = await classifyLaneBatch(batch, {
      geminiFn: async () => ({
        ok: true,
        data: {
          items: [
            { key: "k1", lane: "main_craft", craft: true, summary: "Hoytema breaks down IMAX 65mm night shooting.", dops: ["Hoyte van Hoytema"], films: [], topics: ["Format", "Night"] },
            { key: "k2", lane: "rejected", craft: false, summary: "", dops: [], films: [], topics: [] },
          ],
        },
      }),
    });
    ok(
      clsRes.ok && !clsRes.usedFallback && clsRes.results.get("k1")?.lane === "main_craft" && clsRes.results.get("k2")?.lane === "rejected",
      "classifyLaneBatch() classifies articles into exact 4 lanes (main_craft vs rejected distribution deal)"
    );

    // Fallback when Gemini is rate-limited
    const clsFallback = await classifyLaneBatch(batch, {
      geminiFn: async () => ({ ok: false, reason: "rate_limited", error: "HTTP 429" }),
    });
    ok(clsFallback.ok && clsFallback.usedFallback && clsFallback.results.size === 2, "classifyLaneBatch() falls back cleanly to regex classifier when Gemini is rate-limited");

    // 48h semantic clustering grouping completely different headlines + picking strongest craft source as lead
    const now = Date.parse("2026-12-27T12:00:00Z");
    const stories = [
      { id: "f1111111111", t: "ASC Announces 2027 Feature Cinematography Nominees", s: "American Cinematographer", at: "2026-12-27T10:00:00Z" },
      { id: "f2222222222", t: "Camera Guild Reveals Five Contenders for Top Prize", s: "Film Aggregator", at: "2026-12-27T11:00:00Z" },
      { id: "f3333333333", t: "Kodak Releases New 16mm Daylight Stock", s: "IndieWire", at: "2026-12-27T09:00:00Z" },
    ];
    const clRes = await semanticCluster48h(stories, {
      now,
      geminiFn: async () => ({
        ok: true,
        data: { clusters: [{ topic: "ASC 2027 nominees", leadId: "f1111111111", memberIds: ["f1111111111", "f2222222222"] }] },
      }),
    });
    ok(
      clRes.ok && !clRes.usedFallback && clRes.clusters === 1
        && stories[0].cl === stories[1].cl && stories[0].cr === true && !stories[1].cr && !stories[2].cl,
      "semanticCluster48h() clusters different-headline duplicates within 48h and marks strongest craft source as lead"
    );

    // Fallback to deterministic clusterStories on Gemini error
    let fbCalled = false;
    const clFb = await semanticCluster48h(stories, {
      now,
      geminiFn: async () => ({ ok: false, reason: "server_error", error: "HTTP 503" }),
      fallbackClusterFn: () => { fbCalled = true; return 1; },
    });
    ok(clFb.ok && clFb.usedFallback && fbCalled, "semanticCluster48h() falls back to deterministic clusterStories() when Gemini errors");
  }

  // 13. Wave 2: Reader Extraction Fallback + Craft-Accurate Translation
  {
    const { extractArticle, articleFromHtml, summarizeCraft, buildCraftTranslationPrompt } = await import("../scripts/reader-fallback-gemini.mjs");
    const trPrompt = buildCraftTranslationPrompt("vi");
    ok(
      trPrompt.includes("neg fill") && trPrompt.includes("key light") && trPrompt.includes("push 1 stop") && trPrompt.includes("anamorphic squeeze") && trPrompt.includes("T-stop"),
      "buildCraftTranslationPrompt() explicitly preserves cinematography technical terminology"
    );

    const P = (t) => "<p>" + t + "</p>", body = P("The crew shot on 35mm, pushed <b>500T</b> stock one stop &amp; kept strong neg fill on the shadow side of every face.").repeat(1) + Array.from({ length: 6 }, (_, i) => P(`Paragraph ${i}: an M18 bounced into unbleached muslin gave the key at T2.8 through the whole night exterior sequence.`)).join("");
    const html = `<html lang="en"><head><title>x</title><meta property="og:title" content="Lighting Night"></head><body><nav><p>Menu of links that should never be read by anybody</p></nav><script>var p="<p>code code code code code code code</p>"</script><article><h1>Lighting Night</h1>${body}<p>Sign up for our newsletter to read more stories like this one.</p><p><a href="/x">A related story that is only a link to another page</a></p><figure><figcaption>On set with the Arricam LT.</figcaption></figure></article><footer><p>All rights reserved by the publisher of this site.</p></footer></body></html>`;
    const a = articleFromHtml(html);
    ok(a.title === "Lighting Night" && a.paragraphs.length === 7 && a.paragraphs[0].includes("pushed 500T stock one stop & kept") && a.captions[0] === "On set with the Arricam LT." && !/Menu|newsletter|related|rights|code code/.test(a.paragraphs.join(" ")), "the article is taken out of a page by plain rules: text unchanged, menus and notices left out");
    const mockRdFetch = async (url) => (url.startsWith("https://r.jina.ai/") ? { ok: false, status: 403, text: async () => "Forbidden" } : { ok: true, status: 200, text: async () => html });
    const extracted = await extractArticle("https://theasc.com/lighting-night", { fetchImpl: mockRdFetch });
    ok(extracted.ok && extracted.via === "html" && extracted.paragraphs.length === 7, "a page Jina Reader refuses is read without a model");
    const closed = await extractArticle("https://theasc.com/closed", { fetchImpl: async () => ({ ok: false, status: 403, text: async () => "" }) });
    ok(!closed.ok && closed.reason === "html_http_403", "a page that refuses the request is left alone");
    let sentText = ""; const sum = await summarizeCraft("T", extracted.paragraphs, { geminiFn: async (o) => { sentText = o.prompt; assert.equal(o.tier, "lite"); return { ok: true, data: { craftViSummary: "Dùng neg fill." } }; } });
    ok(sum.ok && !/<[a-z]/i.test(sentText) && sentText.length < 8200, "a craft summary gets cleaned text, never HTML");
  }

  // 14. Wave 2: Semantic Search Index Enrichment (searchKeywords)
  {
    const { runSearchEnrichment } = await import("../scripts/enrich-search-gemini.mjs");
    const sRoot = path.join(tmp, "search-repo");
    fs.mkdirSync(path.join(sRoot, "data", "feed", "search"), { recursive: true });
    fs.writeFileSync(path.join(sRoot, "data", "feed", "latest.json"), JSON.stringify([
      { id: "fa111111111", t: "Bouncing M18 into unbleached muslin for daylight interiors", x: "Soft daylight rig on location.", tg: ["light"] },
    ]));
    fs.writeFileSync(path.join(sRoot, "data", "techniques.json"), JSON.stringify({
      films: [{ t: "Test Film", y: 2026, dop: "Roger Deakins", k: [{ n: "Muslin Bounce", x: "Bouncing M18 into unbleached muslin through the window.", tp: ["Lighting"] }] }],
    }));
    let sCalls = 0;
    const mockSearchGem = async ({ prompt }) => {
      sCalls++;
      const keys = [...prompt.matchAll(/"key":"([^"]+)"/g)].map((m) => m[1]);
      return {
        ok: true,
        data: { items: keys.map((key) => ({ key, searchKeywords: ["soft light", "HMI", "daylight", "diffusion"] })) },
      };
    };
    const s1 = await runSearchEnrichment({ root: sRoot, dataDir: path.join(sRoot, "data"), geminiFn: mockSearchGem });
    const sCallsAfter1 = sCalls;
    const s2 = await runSearchEnrichment({ root: sRoot, dataDir: path.join(sRoot, "data"), geminiFn: mockSearchGem });
    const kwDoc = JSON.parse(fs.readFileSync(path.join(sRoot, "data", "feed", "search", "keywords.json"), "utf8"));
    ok(
      s1.articlesEnriched === 1 && s1.techniquesEnriched === 1
        && kwDoc.articles.fa111111111.includes("soft light") && kwDoc.articles.fa111111111.includes("hmi")
        && Object.keys(kwDoc.techniques).length === 1
        && s2.articlesEnriched === 0 && s2.techniquesEnriched === 0 && sCalls === sCallsAfter1,
      "runSearchEnrichment() generates cached semantic searchKeywords for articles and techniques and makes 0 Gemini calls on 2nd run"
    );
  }

  // ---------- Major film press (27 Dec 2026) ----------
  {
    const G = JSON.parse(fs.readFileSync("config/gather.json", "utf8")), M = G.feeds.filter((f) => f.majorFilmPress && f.tier === "major_press"), by = {};
    for (const f of M) (by[f.outlet] ||= []).push(f.section);
    ok(G.majorPress.outlets.length === 11 && G.majorPress.outlets.every((n) => by[n] && by[n].length) && Object.keys(by).length === 11, "all 11 major film press outlets have feeds");
    ok(M.every((f) => /^https?:\/\/[a-z0-9.-]+\.[a-z]+\/\S*(?:feed\/|sa-everything)$/.test(f.url) && f.section && f.type === "film") && new Set(M.map((f) => f.url)).size === M.length && MAJOR.size === M.length, "every feed has a valid address of its own and a section, so it is read in every run");
    for (const [n, want] of Object.entries({ Variety: ["film", "tv", "awards"], "The Hollywood Reporter": ["film", "tv", "awards"], Deadline: ["film", "tv", "awards", "box_office"], IndieWire: ["film", "tv", "awards", "toolkit"], TheWrap: ["film", "tv", "awards"], "The Credits": ["film", "tv", "interviews"], MovieMaker: ["all", "festivals"] })) assert.ok(want.every((w) => by[n].includes(w)), n + " sections");
    const gate = (f, t, extra = {}) => filmGate({ t, f, d: new URL(MAJOR.get(f).url).hostname.replace(/^www\./, ""), u: "https://" + new URL(MAJOR.get(f).url).hostname + "/2026/12/story-1/", sec: MAJOR.get(f).section === "tv" ? "tv" : 1, ...extra });
    // Without Gemini: the relaxed rules
    const keep = [
      ["deadline-box-office", "‘Doomsday’ At $120M+ Leading Near-Record Holiday Frame; ‘Jumanji’ Posts $25M Christmas Day", "industry"],
      ["variety-film", "‘King’ Review: Bollywood’s Emperor Shah Rukh Khan Has No Clothes in a Bloated Action Epic", "criticism"],
      ["thewrap-tv", "‘Harry Potter’ Review: HBO Series Is a Handsome, Overlong Return to Hogwarts", "criticism"],
      ["the-film-stage", "Christopher Schobert’s Top 10 Films of 2026", "criticism"],
      ["indiewire-toolkit", "Chris Rock Stopped Trying to Imitate Adam Sandler, and Came Out With His Best Film", "interviews"],
      ["moviemaker", "The Best Film Commissions for Independent Producers in the Southwest", null],
      ["variety-tv", "‘The Diplomat’ Renewed for Season 5 at Netflix", "production"],
      ["thr-awards", "Oscars: ‘The Odyssey’ Leads Shortlists With Seven Mentions", "festivals"],
      ["the-credits-tv", "“Blade Runner 2099” Showrunner Silka Luisa on Finding Humanity in the Machine", null],
      ["deadline-film", "Neon Acquires North American Rights to Cannes Winner ‘Fjord’", "industry"],
    ];
    for (const [f, t, p] of keep) { const g = gate(f, t); assert.ok(g.ok && (!p || g.code === p), `keep ${p || ""}: ${t} (${g.ok} ${g.code} ${g.detail})`); }
    ok(true, "reviews, festivals, TV, Filmmaker Toolkit, awards, deals and box office from the major press pass without a Gemini key");
    const drop = [["thr-movies", "Megan Fox Finally Breaks Silence on Michele Morrone Dating Rumors"], ["variety-film", "Best Dressed at the ‘Jumanji’ Premiere: Red Carpet Fashion Highlights"], ["thr-tv", "Where to Watch the 2026 Kennedy Center Honors Ceremony Streaming Online"], ["thewrap-tv", "‘The Traitors’ Season 4 Cast Revealed: Reality TV’s Biggest Schemers"], ["deadline-tv", "‘Saturday Night Live’ Cold Open Takes On Holiday Travel"], ["thewrap-movies", "‘Avengers: Doomsday’ Ending Explained"], ["variety-tv", "Top 10 on Netflix This Week"], ["thr-movies", "The Best Black Friday Deals on Movie Lover Gifts"]];
    for (const [f, t] of drop) assert.ok(!gate(f, t).ok, "drop: " + t);
    ok(true, "gossip, fashion, reality TV, talk shows, viewing guides and shopping are out without a Gemini key");
    ok(!filmGate({ t: keep[0][1], d: "example.com", f: "some-blog" }).ok, "the relaxed rules are for the 11 outlets only");
    // With Gemini: its verdict decides, once per address
    let calls = 0;
    const smart = async (o) => { calls++; return { ok: true, data: { items: o.prompt.split("\n").filter((l) => l[0] === "{").map((l) => JSON.parse(l)).map((x) => ({ key: x.key, decision: /Feud|odd/.test(x.title) ? "reject" : "keep", reason: /Feud/.test(x.title) ? "gossip" : "none", stream: /Series|Pitt/.test(x.title) ? "tv" : "film_news", tvCraft: /Lit/.test(x.title), category: /Gross/.test(x.title) ? "Box Office" : "Awards", storyKey: /Review/.test(x.title) ? x.key + "-review" : /Villeneuve|Dune Director/.test(x.title) ? "Villeneuve Cleopatra Sony" : "story-" + x.key, searchKeywords: ["Guild", "guild", "prizes"] })) } }; };
    const cache = { v: 1, entries: {} }, L = [{ url: "https://variety.com/a-1/", title: "Star Feud Heats Up" }, { url: "https://variety.com/b-2/?utm_source=rss", title: "Holiday Gross Report" }, { url: "https://variety.com/c-3/", title: "Guild Series Prizes" }, { url: "https://variety.com/d-4/", title: "odd answer" }];
    const r1 = await judgePress(L, { cache, geminiFn: smart }), r2 = await judgePress(L.slice(0, 3), { cache, geminiFn: smart });
    ok(r1.judged === 3 && r1.kept === 2 && r1.rejected === 1 && calls === 1 && r2.judged === 0 && r2.cached === 3, "judgePress() reads a batch once per address and ignores a rejection without a reason");
    const v = (u) => verdictOf(cache, u);
    ok(v("https://variety.com/b-2/").p === "industry" && v("https://variety.com/c-3/").p === "festivals" && v("https://variety.com/c-3/").tv === 1, "box office and awards map to the subjects the site has; television is marked");
    ok(v("https://variety.com/c-3/").s && v("https://variety.com/c-3/").w.join() === "guild,prizes" && r1.calls === 1 && r2.calls === 0, "subject, part of the site, story key and search words come from one request");
    const older = { v: 1, entries: {} }; cacheSet(older, [...Object.keys(cache.entries)][1], { k: 1, p: "industry", tv: 0 }); const up = await judgePress([L[1]], { cache: older, geminiFn: smart, upgrade: true }), again = await judgePress([L[1]], { cache: older, geminiFn: smart, upgrade: true });
    ok(up.judged === 1 && again.cached === 1, "a verdict without a story key is asked for once more");
    ok(!gate("variety-film", "Star Feud Heats Up", { ai: { k: 0, r: "gossip" } }).ok && gate("variety-film", "Late Fees and Other Small Matters", { ai: { k: 1, p: "production", tv: 0 } }).code === "production", "the gate follows the verdict");
    const down = await judgePress([{ url: "https://variety.com/z/", title: "Anything" }], { cache, geminiFn: async () => ({ ok: false, reason: "rate_limited", error: "HTTP 429" }) });
    ok(down.failed === "HTTP 429" && !v("https://variety.com/z/"), "a rate limit leaves the story to the rules");

    // One event, several outlets
    const at = (h) => new Date(Date.now() - h * 36e5).toISOString(), S = (id, s, t, h = 3, x = {}) => ({ id, s, t, u: "https://e.com/" + id, p: at(h), at: at(h), m: "t", ...x });
    const scoop = S("f1", "Deadline", "Denis Villeneuve Sets ‘Cleopatra’ at Sony", 5), b = S("f2", "Variety", "Sony Dates Villeneuve’s Egyptian Epic for 2028", 4), c = S("f3", "TheWrap", "Dune Director Finds His Next Desert", 3);
    const rev = S("f4", "Variety", "‘Cleopatra’ Review: Villeneuve Conquers Egypt"), iv = S("f5", "IndieWire", "Denis Villeneuve on ‘Cleopatra’ and Why He Left Arrakis"), e1 = S("f6", "TheWrap", "‘The Pitt’ Season 3 Episode 1 Sets Viewing Record"), e2 = S("f7", "Deadline", "‘The Pitt’ Season 3 Episode 2 Sets Viewing Record"), rev2 = S("f8", "TheWrap", "‘Cleopatra’ Review: Sand and Fury"), pod = S("f9", "Next Best Picture", "The Next Best Picture Podcast – “Cleopatra”");
    ok(mergeable(scoop, b) && mergeable(b, c) && !mergeable(scoop, rev) && !mergeable(rev, rev2) && !mergeable(scoop, iv) && !mergeable(e1, e2) && !mergeable(scoop, pod) && !mergeable(scoop, { ...b, id: "f20", p: at(100), at: at(100) }), "reviews, interviews, episodes, podcasts and older stories are never copies of a news item");
    const all = [scoop, b, c, rev, iv, e1, e2, rev2];
    const greedy = async (o) => { const K = o.prompt.split("\n").filter((l) => l[0] === "{").map((l) => JSON.parse(l)); const k = (re) => K.filter((x) => re.test(x.title)).map((x) => x.key); return { ok: true, data: { events: [{ event: "Villeneuve film", members: k(/Villeneuve|Dune Director|Cleopatra/) }, { event: "The Pitt", members: k(/Pitt/) }] } }; };
    const live = (a, s1, b, s2) => mergeable(S("l1", s1, a), S("l2", s2, b)); // seen on the live site
    ok(!live("From Dolly To Diana: The “Real Wizards” Woven Into HBO’s ‘Harry Potter’ Series", "Deadline", "Extraordinary ‘Harry Potter’ Details You Missed, From The Leaky Cauldron’s House Rules To Potter’s Bedtime Reading", "Deadline") && !live("‘Harry Potter’ Premiere Adds Flashback to Voldemort Killing Harry’s Parents", "Variety", "‘Harry Potter’ Premiere: Bel Powley and Daniel Rigby on That Mega Opener — and Showing a New Side to the Dursleys", "The Hollywood Reporter") && !live("‘Harry Potter’ Premiere Adds Flashback to Voldemort Killing Harry’s Parents, Ron and Hermione’s Home Lives and More New Scenes", "Variety", "The New ‘Harry Potter’ Trio Prepares to Stupefy Us All", "The Hollywood Reporter") && live("J.K. Rowling Says Her Family Gave HBO’s ‘New Harry Potter’ Series a 10/10", "Variety", "J.K. Rowling’s Family Gives HBO’s ‘Harry Potter’ Series a 10/10", "The Hollywood Reporter"), "two articles of one outlet, features and cast interviews stay apart; the same report of two outlets does not");
    const cl = await clusterPress(all, { geminiFn: greedy });
    ok(cl.ok && cl.groups.length === 1 && [cl.groups[0].rep, ...cl.groups[0].ids].sort().join() === "f1,f2,f3", "clones of one event from several outlets are one story, whatever else the model puts with them");
    ok(pressLead([c, b, S("f10", "Below the Line", "How ‘Cleopatra’ Builds Its Camera Crew")]).id === "f10" && pressLead([c, scoop]).id === "f1", "the lead is the outlet with more craft and original reporting");
    const m1 = mergeGroups([], cl.groups, new Map(all.map((x) => [x.id, x]))), d = S("f11", "The Playlist", "Villeneuve Takes On Ancient Egypt Next", 1), m2 = mergeGroups(m1.groups, [{ rep: "f11", ids: ["f2", "f4"] }], new Map([...all, d].map((x) => [x.id, x])));
    ok(m2.groups.length === 1 && m2.groups[0].ids.includes("f11") && !m2.groups[0].ids.includes("f4"), "a newcomer joins the older group; a review does not");
    const of = {}, gr = {};
    applyPressClusters([{ rep: "f1", ids: ["f2", "f3"] }], of, gr, (id) => id !== "f1");
    ok(!of.f2 && of.f3 === "f2" && gr.f2.join() === "f3", "when the lead is not shown another story of the group stands for it");
    const of2 = { x9: "f2" }, gr2 = { f2: ["x9"] }; applyPressClusters([{ rep: "f1", ids: ["f2"] }], of2, gr2, () => true);
    ok(of2.f2 === "f1" && of2.x9 === "f1" && !gr2.f2 && gr2.f1.join() === "f2,x9", "groups that meet become one, with no orphan");

    const keyed = (x, k) => ({ ...x, ai: { k: 1, s: k } }), byKey = groupByKey([keyed(scoop, "villeneuve-cleopatra-sony"), keyed(b, "villeneuve-cleopatra-sony"), keyed(rev, "villeneuve-cleopatra-sony"), keyed(S("f30", "Variety", "Old Report on Cleopatra at Sony", 90), "villeneuve-cleopatra-sony"), keyed(c, "other-story-key")]);
    ok(byKey.length === 1 && [byKey[0].rep, ...byKey[0].ids].sort().join() === "f1,f2", "the same story key within 72 hours is one story; a review with that key stays, and an older report too");
    const near = nearKeys([keyed(scoop, "villeneuve-cleopatra-sony"), keyed(c, "villeneuve-cleopatra-release-date"), keyed(iv, "deakins-lighting-interview")], new Set(["f3"]));
    ok(near.map((x) => x.id).sort().join() === "f1,f3" && nearKeys([keyed(scoop, "villeneuve-cleopatra-sony"), keyed(c, "villeneuve-cleopatra-release-date")], new Set()).length === 0, "only stories whose keys nearly agree are looked at twice, and only once");

    // The desk on disk: nothing lost, nothing asked twice
    const root = path.join(tmp, "desk"); fs.mkdirSync(path.join(root, "data", "film"), { recursive: true }); fs.mkdirSync(path.join(root, "data", "feed"), { recursive: true });
    const stored = all.map((x) => ({ ...x, f: { Variety: "variety-film", Deadline: "deadline-film", TheWrap: "thewrap-movies", IndieWire: "indiewire-film" }[x.s] }));
    fs.writeFileSync(path.join(root, "data", "film", "latest.json"), JSON.stringify(stored)); fs.writeFileSync(path.join(root, "data", "feed", "press-report.json"), JSON.stringify(newReport("now")));
    let n = 0; const both = async (o) => { n++; return o.responseSchema.properties.events ? greedy(o) : smart(o); };
    const k1 = await runPressDesk({ root, geminiFn: both }), n1 = n; await runPressDesk({ root, geminiFn: both });
    const after = JSON.parse(fs.readFileSync(path.join(root, "data", "film", "latest.json"), "utf8"));
    ok(k1.judged === 8 && k1.events.added === 2 && n1 === 1 && n === 1 && after.length === 8 && after.every((x) => x.ai), "runPressDesk() judges, groups, keeps every story and does not ask again");
    const broken = await runPressDesk({ root, geminiFn: async () => ({ ok: false, reason: "server_error", error: "HTTP 503" }), now: Date.now() + 36e5 * 70 });
    ok(!broken.skipped && JSON.parse(fs.readFileSync(path.join(root, "data", "feed", "press-clusters.json"), "utf8")).groups.length === 1, "a failure keeps the groups already found");
    const R = newReport("now"); R.outlets.Variety.fetched = 12; R.outlets.Variety.rejected.irrelevant_gossip = 2; R.ai = r1;
    ok(Object.keys(R.outlets).length === 11 && /\| Variety \| 12 \|.*gossip 2/.test(reportMarkdown(R)), "the run report has one line per outlet");
    R.others["Little White Lies"] = { fetched: 9, seen: 1, old: 0, passed: 1, tv: 0, cine: 0, rejected: { reject_gossip: 1 } }; ok(/\| Other sources \(1\) \| 9 \|.*gossip 1/.test(reportMarkdown(R)), "and one line for all other sources");

    // A retired model
    const asked = [];
    const old = await callGeminiJSON({ prompt: "x", apiKey: "k", model: "gemini-2.5-flash", quiet: true, maxRetries: 0, fetchImpl: async (u) => { asked.push(/models\/([^:]+)/.exec(u)[1]); return /2\.5/.test(u) ? { ok: false, status: 404, headers: { get: () => null }, text: async () => JSON.stringify({ error: { message: "This model models/gemini-2.5-flash is no longer available to new users." } }) } : { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: "{\"a\":1}" }] } }] }) }; } });
    ok(old.ok && old.data.a === 1 && old.model === FALLBACK_GEMINI_MODEL && asked.join() === "gemini-2.5-flash," + FALLBACK_GEMINI_MODEL, "a model closed to new accounts is replaced by its successor");
  }

  console.log(`Gemini pipelines test: all ${passed} passed`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

