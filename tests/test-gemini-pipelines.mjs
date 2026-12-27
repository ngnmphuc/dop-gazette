// Comprehensive offline unit tests for all Gemini API pipelines, cache, candidate selection,
// news curation, awards watcher, books/profile enrichment, and failure diagnostics.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { callGeminiJSON, callGeminiText, hasGeminiKey, getGeminiModel, DEFAULT_GEMINI_MODEL } from "../scripts/lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheGet, cacheSet, cacheHas } from "../scripts/lib/ai-cache.mjs";
import { pickTechniqueCandidates, fetchReadableArticle } from "../scripts/lib/techniques-candidates.mjs";
import { sanitizeTechniqueItem, runAutoTechniques } from "../scripts/auto-techniques.mjs";
import { runNewsCuration } from "../scripts/curate-news-gemini.mjs";
import { normalizeAnnouncement, mergeWatchedAnnouncement, runWatchAwards } from "../scripts/watch-awards.mjs";
import { runEnrichBooksAndProfiles } from "../scripts/enrich-books-profiles-gemini.mjs";
import { summarizeFailureLog, reportFailureIssue } from "../scripts/diagnose-failure.mjs";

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

    const badSan = sanitizeTechniqueItem({ n: "Too short", tp: ["Lighting"], x: "Too short", sourceUrl: "https://theasc.com/articles/fatherland-35mm", quote: "q" }, new Map([["https://theasc.com/articles/fatherland-35mm", { s: "ASC", u: "https://theasc.com/articles/fatherland-35mm" }]]));
    ok(badSan === null, "sanitizeTechniqueItem() rejects descriptions <= 60 chars");

    const runRes = await runAutoTechniques({
      root,
      dataDir: path.join(root, "data"),
      dryRun: false,
      maxFilms: 2,
      fetchImpl: mockFetch,
      geminiFn: async () => ({
        ok: true,
        data: {
          techniques: [
            { n: "Single-source tungsten practicals", tp: ["Lighting", "Exposure"], x: "Shot night interiors on Arricam LT with Kodak 500T 5219 at T2.8, relying on practical tungsten fixtures with no overhead fill.", sourceUrl: "https://theasc.com/articles/fatherland-35mm", quote: "single-source tungsten practicals" },
            { n: "Vintage Cooke Speed Panchros", tp: ["Lens", "Texture"], x: "Paired vintage Cooke Speed Panchro primes with 35mm negative to soften highlights and hold skin-tone contrast in low key.", sourceUrl: "https://theasc.com/articles/fatherland-35mm", quote: "vintage Cooke Speed Panchro lenses" },
            { n: "Rated 500T at box speed", tp: ["Negative", "Exposure"], x: "Exposed Kodak Vision3 500T 5219 at EI 500 to preserve shadow detail across candlelit corridors without pushing development.", sourceUrl: "https://theasc.com/articles/fatherland-35mm", quote: "Kodak Vision3 500T 5219" },
          ],
        },
      }),
    });
    const savedTech = JSON.parse(fs.readFileSync(path.join(root, "data", "techniques.json"), "utf8"));
    const fl = savedTech.films.find((f) => f.t === "Fatherland");
    ok(runRes.changed && fl && fl.k.length === 3 && !("quote" in fl.k[0]) && fl.more.length === 1, "runAutoTechniques() saves schema-valid film, strips internal quote, and attaches verified more video link");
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

  // 10. Wave 2: YouTube Native Input + Gemini File API (upload, poll ACTIVE, guaranteed DELETE cleanup in finally)
  {
    const { buildUserParts, withGeminiUploadedFile } = await import("../scripts/lib/gemini.mjs");
    const ytParts = buildUserParts({ youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", prompt: "Summarize" });
    ok(
      ytParts.length === 2 && ytParts[0]?.fileData?.fileUri === "https://www.youtube.com/watch?v=dQw4w9WgXcQ" && ytParts[1]?.text === "Summarize",
      "buildUserParts() attaches YouTube URL via fileData.fileUri alongside prompt text"
    );

    const events = [];
    let pollCount = 0;
    const mockFileFetch = async (url, init = {}) => {
      const method = (init.method || "GET").toUpperCase();
      events.push(`${method}:${url}`);
      if (method === "POST" && url.includes("/upload/v1beta/files")) {
        assert.equal(init.headers["x-goog-api-key"], "secret-k");
        return { ok: true, status: 200, headers: new Headers({ "x-goog-upload-url": "https://upload.example/session-1" }), text: async () => "" };
      }
      if (method === "POST" && url === "https://upload.example/session-1") {
        return {
          ok: true, status: 200, headers: new Headers(),
          text: async () => JSON.stringify({ file: { name: "files/abc123", uri: "https://generativelanguage.googleapis.com/v1beta/files/abc123", mimeType: "audio/mpeg", state: "PROCESSING" } }),
        };
      }
      if (method === "GET" && url.endsWith("/files/abc123")) {
        pollCount++;
        return {
          ok: true, status: 200, headers: new Headers(),
          text: async () => JSON.stringify({ name: "files/abc123", uri: "https://generativelanguage.googleapis.com/v1beta/files/abc123", mimeType: "audio/mpeg", state: pollCount >= 2 ? "ACTIVE" : "PROCESSING" }),
        };
      }
      if (method === "DELETE" && url.endsWith("/files/abc123")) {
        return { ok: true, status: 200, headers: new Headers(), text: async () => "{}" };
      }
      return { ok: false, status: 404, headers: new Headers(), text: async () => "" };
    };

    const upRes = await withGeminiUploadedFile(
      Buffer.from("fake-mp3-bytes"),
      { mimeType: "audio/mpeg", displayName: "ep1.mp3", apiKey: "secret-k", fetchImpl: mockFileFetch, pollMs: 1, maxWaitMs: 5000 },
      async (file) => ({ usedUri: file.uri }),
    );
    ok(
      upRes.ok && upRes.result?.usedUri.endsWith("/files/abc123") && pollCount === 2 && events.some((e) => e.startsWith("DELETE:") && e.endsWith("/files/abc123")),
      "withGeminiUploadedFile() uploads, polls until ACTIVE, executes callback, and DELETEs remote file"
    );

    // Ensure DELETE still executes even when callback throws!
    let deletedOnThrow = false;
    const mockThrowFetch = async (url, init = {}) => {
      const m = (init.method || "GET").toUpperCase();
      if (m === "DELETE" && url.endsWith("/files/err99")) { deletedOnThrow = true; return { ok: true, status: 200, headers: new Headers(), text: async () => "{}" }; }
      if (m === "POST" && url.includes("/upload/v1beta/files")) return { ok: true, status: 200, headers: new Headers({ "x-goog-upload-url": "https://upload.example/s2" }), text: async () => "" };
      if (m === "POST" && url === "https://upload.example/s2") return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ file: { name: "files/err99", uri: "https://generativelanguage.googleapis.com/v1beta/files/err99", state: "ACTIVE" } }) };
      return { ok: false, status: 500, headers: new Headers(), text: async () => "" };
    };
    let caught = false;
    try {
      await withGeminiUploadedFile(Buffer.from("abc"), { apiKey: "secret-k", fetchImpl: mockThrowFetch, pollMs: 1 }, async () => { throw new Error("boom"); });
    } catch { caught = true; }
    ok(caught && deletedOnThrow, "withGeminiUploadedFile() ALWAYS deletes remote file in finally even when generateContent throws");
  }

  // 11. Wave 2: Podcast & Video Transcript + Summarization (never summarizes from title alone)
  {
    const { summarizeVideoItem, summarizePodcastItem, runMediaSummarization, MAX_AUDIO_BYTES } = await import("../scripts/summarize-media-gemini.mjs");
    const sampleData = {
      tldr: "Roger Deakins explains motivated single-source soft lighting using an ARRI SkyPanel through unbleached muslin.",
      keyPoints: [
        "Bounced soft key light through unbleached muslin for natural skin falloff.",
        "Shot wide open on ARRI Signature Primes to isolate subjects in dim interiors.",
        "Kept negative fill close on the shadow side to maintain contrast ratio.",
      ],
      gearMentioned: ["ARRI ALEXA Mini LF", "ARRI Signature Primes", "ARRI SkyPanel"],
      transcript: "[00:00] Host: Welcome back to the show. [00:15] Roger Deakins: We kept the rig minimal with a single bounced key and heavy negative fill on the shadow side.",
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

    // Video 2: no captions -> falls back to Gemini native YouTube URL input
    let seenYtUri = "";
    const vYt = await summarizeVideoItem(
      { id: "v2", t: "Anamorphic Test", u: "https://youtu.be/12345678901", s: "Cooke" },
      {
        transcriptFetcher: async () => "",
        geminiFn: async (opts) => { seenYtUri = opts.youtubeUrl || ""; return { ok: true, data: sampleData }; },
      },
    );
    ok(vYt.ok && vYt.summary.summarySource === "youtube" && seenYtUri === "https://www.youtube.com/watch?v=12345678901", "summarizeVideoItem() falls back to native YouTube URL input (summarySource: 'youtube')");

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
    ok(!pSkip.ok && pSkip.skipped && !calledOnTitleOnlyPod, "summarizePodcastItem() skips cleanly when no transcript or audio URL exists");

    // Podcast 2: MP3 exceeds 80 MB cap -> skips cleanly
    const pBig = await summarizePodcastItem(
      { id: "p2", t: "Huge Episode", u: "https://pod.example/ep2", au: "https://pod.example/ep2.mp3" },
      { audioDownloader: async () => ({ ok: false, reason: "too_large", bytes: MAX_AUDIO_BYTES + 10 }) },
    );
    ok(!pBig.ok && pBig.skipped && pBig.reason === "too_large", "summarizePodcastItem() skips cleanly when MP3 exceeds 80 MB cap");

    // Full runMediaSummarization() writes media-summaries.json + media-transcripts/<id>.json and caches
    const mRoot = path.join(tmp, "media-repo");
    fs.mkdirSync(path.join(mRoot, "data", "feed"), { recursive: true });
    fs.writeFileSync(path.join(mRoot, "data", "feed", "latest.json"), JSON.stringify([
      { id: "fv1", t: "Deakins on Lighting", u: "https://www.youtube.com/watch?v=abcdefghijk", m: "v", s: "ASC" },
      { id: "fp1", t: "Team Deakins Ep 1", u: "https://pod.example/1", au: "https://pod.example/1.mp3", m: "a", s: "Team Deakins" },
    ]));
    let mCalls = 0;
    const mockMediaGem = async () => { mCalls++; return { ok: true, data: sampleData }; };
    const m1 = await runMediaSummarization({
      root: mRoot, dataDir: path.join(mRoot, "data"), videoLimit: 5, podcastLimit: 5,
      geminiFn: mockMediaGem,
      transcriptFetcher: async () => "",
      audioDownloader: async () => ({ ok: true, buffer: Buffer.from("mp3"), mimeType: "audio/mpeg", bytes: 3 }),
      withUploadedFileFn: async (_buf, _opts, fn) => ({ ok: true, result: await fn({ name: "files/p1", uri: "https://files/p1", mimeType: "audio/mpeg" }) }),
    });
    const mCallsAfter1 = mCalls;
    const m2 = await runMediaSummarization({
      root: mRoot, dataDir: path.join(mRoot, "data"), videoLimit: 5, podcastLimit: 5,
      geminiFn: mockMediaGem, transcriptFetcher: async () => "",
    });
    const savedSummaries = JSON.parse(fs.readFileSync(path.join(mRoot, "data", "media-summaries.json"), "utf8"));
    ok(
      m1.videosDone === 1 && m1.podcastsDone === 1 && m1.transcriptsWritten === 2
        && savedSummaries.items.fv1.summarySource === "youtube" && savedSummaries.items.fp1.summarySource === "audio"
        && fs.existsSync(path.join(mRoot, "data", "media-transcripts", "fv1.json"))
        && m2.videosDone === 0 && m2.podcastsDone === 0 && mCalls === mCallsAfter1,
      "runMediaSummarization() writes compact summaries + sharded transcripts and skips cached episodes on 2nd run"
    );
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
    const { extractArticleWithGemini, buildCraftTranslationPrompt } = await import("../scripts/reader-fallback-gemini.mjs");
    const trPrompt = buildCraftTranslationPrompt("vi");
    ok(
      trPrompt.includes("neg fill") && trPrompt.includes("key light") && trPrompt.includes("push 1 stop") && trPrompt.includes("anamorphic squeeze") && trPrompt.includes("T-stop"),
      "buildCraftTranslationPrompt() explicitly preserves cinematography technical terminology"
    );

    const mockRdFetch = async (url) => {
      if (url.startsWith("https://r.jina.ai/")) return { ok: false, status: 403, text: async () => "Forbidden" };
      return { ok: true, status: 200, text: async () => "<html><body><nav>Menu</nav><article><h1>Lighting Night</h1><p>" + "Cinematographer shot on 35mm with pushed 500T stock and strong neg fill. ".repeat(10) + "</p></article></body></html>" };
    };
    const extracted = await extractArticleWithGemini("https://theasc.com/lighting-night", {
      fetchImpl: mockRdFetch,
      geminiFn: async () => ({
        ok: true,
        data: {
          title: "Lighting Night",
          lang: "en",
          paragraphs: [
            "Cinematographer shot on 35mm film using Kodak Vision3 500T pushed 1 stop to retain shadow texture under practical streetlights across the entire night exterior sequence.",
            "The crew placed heavy neg fill on the camera-left side and bounced an M18 HMI into unbleached muslin to create a soft key light metered at T2.8 with natural falloff.",
            "Anamorphic squeeze 2x optics from Panavision C-Series lenses gave the night exteriors subtle horizontal halation and controlled flare without overpowering the actors' faces.",
          ],
          captions: ["On set with the Arricam LT and Panavision C-Series anamorphics."],
          craftViSummary: "Đoàn phim quay bằng phim nhựa 35mm Kodak 500T push 1 stop, dùng neg fill để giữ độ tương phản và bounce đèn M18 qua vải muslin tạo key light mềm ở T2.8.",
        },
      }),
    });
    ok(
      extracted.ok && extracted.via === "gemini" && extracted.paragraphs.length === 3 && extracted.captions.length === 1 && extracted.craftViSummary.includes("neg fill"),
      "extractArticleWithGemini() falls back from blocked Jina Reader to raw HTML + Gemini extraction with clean paragraphs, captions, and VI craft summary"
    );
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

  console.log(`Gemini pipelines test: all ${passed} passed`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

