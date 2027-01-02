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
import { runEnrichBooks } from "../scripts/enrich-books-profiles-gemini.mjs";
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
    assert.doesNotMatch(JSON.stringify(savedLatest), /"ai(Summary|Topics|Films)":/);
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
    const eRes = await runEnrichBooks({
      root,
      dataDir: path.join(root, "data"),
      geminiFn: async () => ({
        ok: true,
        data: { items: [{ key: "book:painting with light", description: "Classic treatise on noir lighting, shadow placement, and practical studio setups.", craftTags: ["lighting"] }] },
      }),
    });
    const savedBooks = JSON.parse(fs.readFileSync(path.join(root, "config", "books-discovered.json"), "utf8"));
    ok(eRes.changedBooks && eRes.enrichedBooks === 1 && savedBooks.books[0].description === "Existing blurb." && /noir lighting/.test(savedBooks.books[1].description) && !savedBooks.books[1].craftTags, "runEnrichBooks() enriches only missing entries without overwriting existing descriptions");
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

  // 8. Google Search Grounding in the shared client (HTTP 400 schema fallback) + the metadata backfill, which does not use it
  {
    const {
      fillScalar,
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

    const guarded = { t: "Mystery Film", img: "https://keep.example/p.jpg" };
    ok(!fillScalar(guarded, "img", "https://evil.example/new.jpg") && !fillScalar(guarded, "tor", "bad"), "forbidden keys (img, tor, sub, coverUrl) are never overwritten");

    // Full offline runBackfillMissing() + delta cache hit on 2nd run
    const bfRoot = path.join(tmp, "bf-repo");
    fs.mkdirSync(path.join(bfRoot, "data", "feed"), { recursive: true });
    fs.writeFileSync(path.join(bfRoot, "data", "books.json"), JSON.stringify({ meta: {}, books: [{ id: "b1", title: "Painting with Light", authors: ["John Alton"], description: "", craftTags: [], publisher: "", isbn13: "" }] }));
    fs.writeFileSync(path.join(bfRoot, "data", "dop-profiles.json"), JSON.stringify({ meta: {}, profiles: { "roger-deakins": { n: "Roger Deakins", f: [["Blade Runner 2049", 2017]], w: [], m: [] } } }));
    fs.writeFileSync(path.join(bfRoot, "data", "film-metadata.json"), JSON.stringify({ v: 2, films: [{ t: "Fatherland", y: 2026, dir: [], dop: [], camera: [], lens: [], aspectRatio: [], im: "" }] }));
    fs.writeFileSync(path.join(bfRoot, "data", "feed", "latest.json"), JSON.stringify([{ id: "n1", t: "Roger Deakins on Practical Lighting", u: "https://theasc.com/deakins", s: "ASC" }]));
    let bfCalls = 0;
    let bfSearch = 0;
    const mockBfGem = async ({ prompt, searchGrounding }) => {
      bfCalls++; if (searchGrounding) bfSearch++;
      if (!searchGrounding && prompt.includes("book")) return { ok: true, data: { items: [{ key: "t1:book:b1", description: "Classic guide to film noir lighting and composition.", craftTags: ["lighting"], topics: ["cinematography", "noir"] }] }, groundingSources: [] };
      if (!searchGrounding && prompt.includes("genres")) return { ok: true, data: { items: [{ key: "t1:film:fatherland|2026", synopsis: "A stark drama.", genres: ["Drama"], craftTags: ["lighting"] }] }, groundingSources: [] };
      if (!searchGrounding && prompt.includes("headlines")) return { ok: true, data: { items: [{ key: "t1:feed:n1", aiSummary: "A summary.", aiTopics: ["Lighting"], dops: ["Roger Deakins", "Someone Else"] }] }, groundingSources: [] };
      return { ok: true, data: {}, groundingSources: [] };
    };
    const bf1 = await runBackfillMissing({ root: bfRoot, dataDir: path.join(bfRoot, "data"), limit: 10, geminiFn: mockBfGem });
    const callsAfterFirst = bfCalls;
    const bf2 = await runBackfillMissing({ root: bfRoot, dataDir: path.join(bfRoot, "data"), limit: 10, geminiFn: mockBfGem });
    ok(
      JSON.stringify(bf1.stats) === '{"t1Books":1,"t1Films":1,"t1News":1}' && callsAfterFirst === 3 && bfSearch === 0
        && bf2.changedFiles.length === 0 && bfCalls === callsAfterFirst,
      "runBackfillMissing() fills books, film genres and names in news with no web search; a second run makes 0 Gemini calls"
    );
    const D = (f) => JSON.parse(fs.readFileSync(path.join(bfRoot, "data", f), "utf8")), UNUSED = /"(?:bio|visualStyle|aiBlurb|craftTags|synopsis|pageCount|birthYear|nationality|society|notableAwards|keyFilms|aiSummary|aiTopics|aiFilms|country|runtime)":/;
    ok(!UNUSED.test(JSON.stringify([D("books.json").books.map(({ craftTags, ...b }) => b), D("dop-profiles.json"), D("film-metadata.json"), D("feed/latest.json")])), "no field that nothing reads is written, even when the model sends it");
    ok(D("feed/latest.json")[0].n.join() === "Roger Deakins" && D("books.json").books[0].topics.join() === "cinematography" && D("film-metadata.json").films[0].g.join() === "Drama", "a cinematographer named in the headline goes into n, a name that is not there does not; topics keep to the site's list");

    // What costs a request and what does not (28 Dec 2026)
    const calls = async (files, { cache = null, answer = () => ({ items: [] }), days = 0 } = {}) => {
      const root = fs.mkdtempSync(path.join(tmp, "need-")), dir = path.join(root, "data"); fs.mkdirSync(path.join(dir, "feed"), { recursive: true });
      for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
      const at = Date.parse("2026-12-28T05:10:00Z"); if (cache) fs.writeFileSync(path.join(dir, "ai-cache-backfill.json"), JSON.stringify({ v: 1, entries: cache }));
      const asked = []; const r = await runBackfillMissing({ root, dataDir: dir, now: at + days * 864e5, geminiFn: async (o) => { asked.push(o); return { ok: true, data: answer(o), groundingSources: [] }; } });
      return { n: asked.length, asked, r, read: (f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")), dir };
    };
    const film = { t: "Dune", y: 2021, im: "tt1160419", dir: ["A"], dop: ["B"], camera: ["C"], lens: ["D"], aspectRatio: ["2.39:1"], g: ["Drama"] }, book = { id: "b", title: "Book", authors: ["A"], description: "x", topics: ["cinematography"], publisher: "P", publishYear: 2001, publishDate: "2001", isbn13: "9780240812090", shelf: "backlist" }, story = { id: "s1", t: "Roger Deakins on light", u: "https://a.example/1", n: ["Roger Deakins"] };
    const F = (f) => ({ "film-metadata.json": { v: 2, films: [f] } }), B = (b) => ({ "books.json": { books: [b] } }), S = (x) => ({ "feed/latest.json": [x] });
    ok((await calls({ "dop-profiles.json": { profiles: { a: { n: "Roger Deakins", f: [["1917", 2019]] } } } })).n === 0, "0 calls: a cinematographer's profile without bio, birth year or society");
    ok((await calls(F(film))).n === 0, "0 calls: a film with g and no synopsis");
    ok(!(await calls(F({ t: "Juliette Binoche", y: null }))).asked.some((o) => !o.searchGrounding), "0 calls for genres: a bare name from an award list");
    ok((await calls(B(book))).n === 0, "0 calls: a book complete but for its page count");
    ok((await calls(S(story))).n === 0 && (await calls(S({ ...story, n: undefined, filterTrace: { aiClassified: true } }))).n === 0, "0 calls: a story without the three AI fields that has its names, or that the news desk has read for names");
    const g0 = await calls(F({ ...film, g: [] }), { answer: () => ({ items: [{ key: "t1:film:tt1160419", genres: ["Sci-Fi"] }] }) });
    ok(g0.n === 1 && g0.read("film-metadata.json").films[0].g[0] === "Sci-Fi", "1 call: a film without g gets it");
    const b0 = await calls(B({ ...book, description: "" }), { answer: () => ({ items: [{ key: "t1:book:b", description: "On light." }] }) });
    ok(b0.n === 1 && b0.read("books.json").books[0].description === "On light." && !("craftTags" in b0.asked[0].responseSchema.properties.items.items.properties), "1 call: a book without a description gets it");
    ok((await calls(B({ ...book, isbn13: null }))).n === 0 && (await calls(S({ ...story, n: undefined }))).n === 1, "0 calls for a book without an ISBN (catalogues give those), 1 for a story with no name on it yet");
    // Caches of the version before: they never put a dropped field back, nor keep a needed one from being filled
    const { contentHash } = await import("../scripts/lib/ai-cache.mjs"), at = "2026-12-27T05:10:00Z", bh = contentHash({ title: book.title, authors: book.authors, publisher: book.publisher }), fh = contentHash({ t: film.t, y: film.y, dir: film.dir, dop: film.dop });
    const old = { "t1:book:b": { hash: bh, at, value: { ok: true } }, "t1:film:tt1160419": { hash: fh, at, value: { ok: true } }, "t1:dop:a": { at, value: { ok: true, bio: "x" } } };
    const o1 = await calls({ ...B({ ...book, description: "" }), ...F({ ...film, g: [] }) }, { cache: old }), o2 = await calls({ ...B(book), ...F(film) }, { cache: old });
    ok(o1.n === 2 && o2.n === 0 && !/bio/.test(JSON.stringify(o1.r)), "an old cache entry: a record that still lacks a needed field is asked about once more, a complete one is not");
    const kept = { "t1:film:tt1160419": { hash: fh, at, value: { v: 2, ok: true, g: ["Drama"], synopsis: "x" } } }, o3 = await calls(F({ ...film, g: [] }), { cache: kept });
    ok(o3.n === 0 && o3.read("film-metadata.json").films[0].g[0] === "Drama" && !o3.read("film-metadata.json").films[0].synopsis, "an answer in the cache is used again without a call, and only for the fields in use");
    // the weekly job, books only
    const wk = async (b, cache) => { const root = fs.mkdtempSync(path.join(tmp, "wk-")); for (const d of ["config", "data"]) fs.mkdirSync(path.join(root, d)); fs.writeFileSync(path.join(root, "config", "books-discovered.json"), JSON.stringify({ books: [b] })); fs.writeFileSync(path.join(root, "data", "dop-profiles.json"), JSON.stringify({ profiles: { a: { n: "A", f: [["X", 2001]] } } })); if (cache) fs.writeFileSync(path.join(root, "data", "ai-cache-enrich.json"), JSON.stringify({ v: 1, entries: cache })); let n = 0; const before = fs.readFileSync(path.join(root, "data", "dop-profiles.json"), "utf8"); await runEnrichBooks({ root, dataDir: path.join(root, "data"), geminiFn: async () => { n++; return { ok: true, data: { items: [{ key: "book:9780240812090", description: "On light." }] } }; } }); return { n, same: before === fs.readFileSync(path.join(root, "data", "dop-profiles.json"), "utf8"), b: JSON.parse(fs.readFileSync(path.join(root, "config", "books-discovered.json"), "utf8")).books[0] }; };
    const w1 = await wk(book), w2 = await wk({ ...book, description: null }), w3 = await wk({ ...book, description: "" }, { "book:9780240812090": { hash: bh, at, value: { description: "", craftTags: ["lighting"] } } }), w4 = await wk({ ...book, description: "" }, { "book:9780240812090": { hash: bh, at, value: { description: "Kept.", craftTags: ["lighting"] } } });
    ok(w1.n === 0 && w1.same && w2.n === 1 && w2.b.description === "On light.", "the weekly job: 0 calls for profiles and for a book with a description but no craft tags, 1 for a book without a description");
    ok(w3.n === 1 && w4.n === 0 && w4.b.description === "Kept." && !w4.b.craftTags, "the weekly job: an old entry with tags alone does not stand for a description; one with a description is used, without its tags");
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
        transcriptFetcher: async () => "We used an ARRI ALEXA Mini LF with Signature Primes and bounced a SkyPanel into unbleached muslin with heavy negative fill on set for every interior scene. We dimmed the practicals behind the actor and flagged the window.",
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
        && savedSummaries.items.fv1.summarySource === "transcript" && savedSummaries.items.fp1.summarySource === "transcript" && savedSummaries.items.fv1.hasTranscript === true
        && ["fv1","fp1"].every(id=>JSON.parse(fs.readFileSync(path.join(mRoot, "data", "media-transcripts", id+".json"), "utf8")).text===spoken)
        && m2.videosDone === 0 && m2.podcastsDone === 0 && mCalls === mCallsAfter1,
      "runMediaSummarization() persists both local captions and RSS transcripts, and skips what is done on the 2nd run"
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
    ok(m.videosDone === 1 && Object.keys(kept.items).length === 2 && kept.items.q1.keyPoints.length === 3 && kept.items.q2.hasTranscript && !kept.items.q2.keyPoints && n <= 3, "media: quota leaves the second transcript indexed and ready for a summary retry");
    // no web search, whatever is missing (28 Dec 2026)
    fs.writeFileSync(path.join(D, "feed", "latest.json"), "[]");
    fs.writeFileSync(path.join(D, "film-metadata.json"), JSON.stringify({ v: 2, films: Array.from({ length: 9 }, (_, i) => ({ t: "Film " + i, y: 2026 })) }));
    fs.writeFileSync(path.join(D, "books.json"), JSON.stringify({ books: [{ id: "b", title: "Book", description: "x", topics: ["cinematography"] }] }));
    let g = 0; const day = Date.parse("2026-12-27T05:10:00Z");
    await runBackfillMissing({ root, dataDir: D, geminiFn: async (o) => { assert.equal(o.tier, "lite"); if (o.searchGrounding) g++; return { ok: true, data: { items: [] } }; }, now: day });
    ok(g === 0, "backfill: films without credits and books without an ISBN start no web search");
    fs.writeFileSync(path.join(D, "film-metadata.json"), JSON.stringify({ v: 2, films: Array.from({ length: 9 }, (_, i) => ({ t: "Other " + i, y: 2026 })) }));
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
    const { extractArticle, articleFromHtml, runReaderFallback, buildCraftTranslationPrompt } = await import("../scripts/reader-fallback-gemini.mjs");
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
    const dataDir = path.join(tmp, "reader-data");
    fs.mkdirSync(path.join(dataDir, "feed"), { recursive: true });
    const readerPath = path.join(dataDir, "reader-cache.json");
    const old = { paragraphs: ["Existing article"], craftViSummary: "Legacy" };
    fs.writeFileSync(readerPath, JSON.stringify({ items: { old } }));
    fs.writeFileSync(path.join(dataDir, "feed/latest.json"), JSON.stringify([
      { id: "old", u: "https://theasc.com/old" },
      { id: "new", u: "https://theasc.com/new" },
    ]));
    let calls = 0;
    await runReaderFallback({ dataDir, fetchImpl: mockRdFetch, geminiFn: () => { calls++; } });
    const items = JSON.parse(fs.readFileSync(readerPath, "utf8")).items;
    assert.deepEqual(items.old, old);
    assert.deepEqual(items.new.paragraphs, extracted.paragraphs);
    ok(calls === 0 && !("craftViSummary" in items.new), "Reader preserves old articles and extracts new ones without Gemini");
  }

  // 14. Wave 2: Semantic Search Index Enrichment (searchKeywords)
  {
    const { runSearchEnrichment } = await import("../scripts/enrich-search-gemini.mjs");
    const sRoot = path.join(tmp, "search-repo");
    fs.mkdirSync(path.join(sRoot, "data", "feed", "search"), { recursive: true });
    fs.writeFileSync(path.join(sRoot, "data", "feed", "latest.json"), JSON.stringify([
      { id: "existing", t: "Existing keywords for an interview" },
      { id: "existing", t: "Existing keywords for an interview", kw: ["HMI"] },
      { id: "fa111111111", t: "Bouncing M18 into unbleached muslin for daylight interiors", x: "Soft daylight rig on location.", tg: ["light"], kw: ["  ", null, {}] },
    ]));
    fs.writeFileSync(path.join(sRoot, "data", "techniques.json"), JSON.stringify({
      films: [{ t: "Test Film", y: 2026, dop: "Roger Deakins", k: [{ n: "Muslin Bounce", x: "Bouncing M18 into unbleached muslin through the window.", tp: ["Lighting"] }] }],
    }));
    let sCalls = 0;
    const mockSearchGem = async ({ prompt }) => {
      sCalls++;
      assert.ok(!prompt.includes("art:existing"));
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
      kwDoc.articles.existing.includes("hmi") && s1.articlesEnriched === 1 && s1.techniquesEnriched === 1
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
    // The press gate checks the URL before invoking the mock. Use each fixture's
    // own outlet so this exercises all eight stories, including the independent interview.
    const domains = { Variety: "variety.com", Deadline: "deadline.com", TheWrap: "thewrap.com", IndieWire: "indiewire.com" };
    const stored = all.map((x) => ({ ...x, u: "https://" + domains[x.s] + "/fixture/" + x.id, f: { Variety: "variety-film", Deadline: "deadline-film", TheWrap: "thewrap-movies", IndieWire: "indiewire-film" }[x.s] }));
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

  // ---------- 15. Wave 2 Part 1: TV Series 2-Stage Lifecycle Gating, Trakt & TV-Native Torrents/Subtitles ----------
  {
    const { traktClient, formatPlays, formatAnticipated } = await import("../scripts/lib/trakt.mjs");
    const { evaluateTvLifecycle, matchWatchlistDopsFromAggregateCredits, isHardRejectedShow, isPrestigeArthouseNetwork } = await import("../scripts/lib/tv-series.mjs");
    const { parseTvReleaseTag, isTvReleaseMatch, fetchEztvTorrents, verifyTvSeriesRelease } = await import("../scripts/lib/home-video-status.mjs");
    const { TV_TORRENT_LINKS, TV_SUBTITLE_LINKS, fillTvLink } = await import("../js/homevideoconfig.js");

    // Trakt formatting & fallback when TRAKT_CLIENT_ID is unset
    const noKeyTrakt = traktClient({ clientId: "" });
    ok(!noKeyTrakt.on && (await noKeyTrakt.showStats("tt1234567")) === null, "traktClient() falls back gracefully when TRAKT_CLIENT_ID is unset");
    ok(formatPlays(14200000) === "14.2M plays" && formatAnticipated(18400) === "18.4K anticipated", "Trakt compact formatters render plays and anticipated cleanly");

    let traktSeenUrl = "";
    const mockTrakt = traktClient({
      clientId: "test-trakt-key",
      gap: 0,
      fetchFn: async (u) => {
        traktSeenUrl = u;
        if (u.includes("/stats")) return { ok: true, status: 200, json: async () => ({ plays: 14200000, watchers: 1850000 }) };
        if (u.includes("/anticipated")) return { ok: true, status: 200, json: async () => [{ list_count: 18400, show: { title: "Widow's Bay", year: 2026, ids: { imdb: "tt9991111" } } }] };
        return { ok: false, status: 404 };
      },
    });
    const st = await mockTrakt.showStats("tt8772296");
    const ant = await mockTrakt.anticipatedShows();
    ok(traktSeenUrl.includes("api.trakt.tv") && st && st.totalPlays === 14200000 && st.watchers === 1850000 && ant.size === 1 && ant.get("tt9991111")?.anticipatedCount === 18400, "traktClient() queries stats & anticipated anchored by imdb_id");

    // TMDb aggregate_credits Watchlist DoP matching (catches pilot & multi-episode DoPs)
    const aggMatches = matchWatchlistDopsFromAggregateCredits(
      { crew: [{ name: "Marcell Rév", jobs: [{ job: "Director of Photography", episode_count: 8 }] }, { name: "Jane Editor", jobs: [{ job: "Editor", episode_count: 8 }] }] },
      ["Marcell Rév", "Roger Deakins"]
    );
    ok(aggMatches.length === 1 && aggMatches[0] === "Marcell Rév", "matchWatchlistDopsFromAggregateCredits() catches pilot & multi-episode Watchlist DoPs");

    // Hard Rejection Gate + Stage 1 + Stage 2 (6 Gates) + Post-Air Prune
    const nowMs = Date.parse("2026-12-27T12:00:00Z");
    ok(isHardRejectedShow({ type: "Reality", g: ["Reality"] }) && isHardRejectedShow({ type: "Talk Show", g: ["Talk"] }) && isHardRejectedShow({ g: ["Documentary"] }), "isHardRejectedShow() rejects reality, talk shows, and generic unvetted docs");
    ok(isPrestigeArthouseNetwork("HBO") && isPrestigeArthouseNetwork("Apple TV+") && !isPrestigeArthouseNetwork("Netflix") && !isPrestigeArthouseNetwork("Prime Video"), "isPrestigeArthouseNetwork() passes HBO/Apple TV+ and refuses to auto-pass Netflix/Prime on network name alone");

    const s1Ant = evaluateTvLifecycle({ t: "Future Show", net: "Netflix", anticipatedCount: 9500, seasons: [{ n: 1, s: "2027-02-01" }] }, {}, nowMs);
    const s1NetflixNoSig = evaluateTvLifecycle({ t: "Filler Show", net: "Netflix", anticipatedCount: 400, seasons: [{ n: 1, s: "2027-02-01" }] }, {}, nowMs);
    const s1Dop = evaluateTvLifecycle({ t: "Pilot DoP Show", net: "Prime Video", seasons: [{ n: 1, s: "2027-03-01" }] }, { watchlistDop: true }, nowMs);
    ok(s1Ant.pass && s1Ant.stage === 1 && !s1NetflixNoSig.pass && s1Dop.pass && s1Dop.gates.includes("watchlist_dop"), "Stage 1 upcoming gating requires >= 1 pre-release signal (Anticipated / Watchlist DoP / etc.) and blocks unvetted Netflix filler");

    const s2Good = evaluateTvLifecycle({ t: "Acclaimed HBO", net: "HBO", ir: 8.6, iv: 60000, watchers: 210000, seasons: [{ n: 1, s: "2026-01-10", dir: ["Steve McQueen"] }] }, { n: 3, ev: ["Berlinale Series 2026"], watchlistDop: true }, nowMs);
    const s2Pruned = evaluateTvLifecycle({ t: "Bad Ended Show", net: "HBO", st: "Ended", ir: 5.8, iv: 12000, seasons: [{ n: 1, s: "2026-01-10", e: "2026-03-01" }] }, {}, nowMs);
    const s2Protected = evaluateTvLifecycle({ t: "Polarizing DoP Show", net: "Netflix", st: "Ended", ir: 6.1, iv: 5000, seasons: [{ n: 1, s: "2026-01-10", e: "2026-03-01" }] }, { watchlistDop: true }, nowMs);
    ok(s2Good.pass && s2Good.stage === 2 && s2Good.gates.length === 6 && s2Good.gates.includes("auteur") && !s2Pruned.pass && s2Pruned.pruned && s2Protected.pass, "Stage 2 evaluates all 6 curated gates (Auteur in place of Arthouse) and applies Post-Air Quality Prune unless protected by Watchlist DoP/Festival/Award");

    const soap = evaluateTvLifecycle({ t: "Long Sitcom", net: "CBS", ir: 6.9, iv: 14000, totalPlays: 900000, watchers: 27500, seasons: [{ n: 1, s: "2018-10-01" }] }, {}, nowMs), netOnly = evaluateTvLifecycle({ t: "HBO Filler", net: "HBO", ir: 7.1, iv: 9000, watchers: 20000, seasons: [{ n: 1, s: "2025-01-10" }] }, {}, nowMs), pop = evaluateTvLifecycle({ t: "Popular", net: "Netflix", ir: 7.6, iv: 90000, watchers: 120000, seasons: [{ n: 1, s: "2023-01-10" }] }, {}, nowMs);
    ok(!soap.pass && !netOnly.pass && pop.pass && !pop.gates.length && pop.reason === "popular", "many episodes are not many viewers, a network's name is not a merit; a popular series is followed without a Most Watched tag");

    // TV-Native Torrent & Subtitle Matching (EZTV numeric imdb_id, S01E01 / S01 Complete, links)
    const epTag = parseTvReleaseTag("The.Pitt.S02E04.1080p.WEB-DL.DDP5.1.H.264");
    const packTag = parseTvReleaseTag("Euphoria.S03.Complete.2160p.WEB-DL.DV");
    const camTag = parseTvReleaseTag("The.Pitt.S02E01.HDCAM.480p");
    ok(epTag.valid && epTag.clean && epTag.season === 2 && epTag.episode === 4 && packTag.complete && packTag.season === 3 && !camTag.clean, "parseTvReleaseTag() parses S02E04 and S03 Complete while rejecting HDCAM/480p");
    ok(isTvReleaseMatch("The.Pitt.S02E04.1080p.WEB-DL", "The Pitt", { season: 2 }).match && !isTvReleaseMatch("The.Pitt.S01E04.1080p.WEB-DL", "The Pitt", { season: 2 }).match, "isTvReleaseMatch() matches target season and rejects mismatched seasons");

    let eztvUrl = "";
    const eztvHits = await fetchEztvTorrents("tt0944947", async (u) => {
      eztvUrl = u;
      return { torrents: [{ title: "The.Pitt.S02E03.1080p.WEB-DL.H264", season: "2", episode: "3", seeds: 140, size_bytes: "1800000000", magnet_url: "magnet:?xt=urn:btih:abc" }] };
    }, { showTitle: "The Pitt", season: 2 });
    const tvVer = await verifyTvSeriesRelease({ t: "The Pitt", im: "tt0944947" }, async () => ({ torrents: [{ title: "The.Pitt.S02.Complete.1080p.WEB-DL", season: "2", episode: "0", seeds: 90, size_bytes: "9000000000" }] }), { season: 2 });
    ok(eztvUrl.includes("imdb_id=944947") && eztvHits.length === 1 && tvVer.ok && tvVer.complete && tvVer.source === "EZTV", "fetchEztvTorrents() & verifyTvSeriesRelease() query EZTV by numeric imdb_id cleanly");

    const tvLinks = TV_TORRENT_LINKS.map((t) => fillTvLink(t, { t: "The Pitt", imdb: "tt31938062", season: 2, episode: 4, completed: false }));
    const tvSubs = TV_SUBTITLE_LINKS.map((t) => fillTvLink(t, { t: "The Pitt", imdb: "tt31938062", season: 2, episode: 4, completed: false }));
    ok(tvLinks.length === 5 && tvLinks[0].href.includes("eztvx.to") && tvLinks[0].href.includes("S02") && !tvLinks[0].href.includes("E04") && tvLinks[2].href.includes("S02") && !tvLinks[2].href.includes("E04") && tvLinks[2].href.includes("/TV/1/") && tvSubs.length === 5 && tvSubs.some((l) => l.href.includes("addic7ed.com") && l.href.includes("S02") && !l.href.includes("E04")) && tvSubs.some((l) => l.href.includes("subdl.com")), "TV-native torrent & subtitle links search by full season (S02, never single episode) across EZTV/Knaben/1337x/TheRARBG/TorrentGalaxy + SubDL/OpenSubtitles/Addic7ed/SubSource");
  }

  // ---------- 16. Wave 2 Part 2: Deepgram Nova-3 + 3-Tier Podcast & Video Funnel ----------
  {
    const { buildDeepgramUrl, formatDiarizedTranscript, transcribeUrlWithDeepgram, transcribeBufferWithDeepgram, DEEPGRAM_KEYTERMS } = await import("../scripts/lib/deepgram.mjs");
    const { stripSponsorBoilerplate, summarizePodcastItem, summarizeVideoItem, runMediaSummarization } = await import("../scripts/summarize-media-gemini.mjs");

    const dgUrl = buildDeepgramUrl();
    ok(
      dgUrl.includes("model=nova-3") && dgUrl.includes("smart_format=true") && dgUrl.includes("diarize=true") && dgUrl.includes("paragraphs=true") && dgUrl.includes("punctuate=true")
        && DEEPGRAM_KEYTERMS.every((k) => dgUrl.includes("keyterm=" + encodeURIComponent(k))),
      "buildDeepgramUrl() attaches Nova-3 diarization, paragraphs, punctuation, and cinematography keyterms"
    );

    const sampleDgPayload = {
      results: {
        channels: [{
          alternatives: [{
            paragraphs: {
              paragraphs: [
                { speaker: 0, start: 12.4, sentences: [{ text: "We tested ARRI Alexa 35 with Cooke Anamorphics on location and kept the key light soft through unbleached muslin." }] },
                { speaker: 1, start: 45.0, sentences: [{ text: "Shooting at T2.8 let us keep deep negative fill on the shadow side across the entire night exterior scene." }] },
              ],
            },
          }],
        }],
      },
    };
    const diag = formatDiarizedTranscript(sampleDgPayload);
    ok(diag.speakerCount === 2 && diag.text.includes("[00:12] Speaker 0:") && diag.text.includes("[00:45] Speaker 1:"), "formatDiarizedTranscript() outputs timestamped speaker-diarized turns");

    // Podcast URL JSON request + 402/429 stopRun handling
    let dgBodySent = "", dgCtSent = "";
    const dgOk = await transcribeUrlWithDeepgram("https://cdn.pod.example/ep1.mp3", {
      apiKey: "dg-test-key",
      fetchImpl: async (u, init) => {
        dgBodySent = init.body; dgCtSent = init.headers["Content-Type"];
        return { ok: true, status: 200, json: async () => sampleDgPayload };
      },
    });
    const dg402 = await transcribeBufferWithDeepgram(Buffer.from("fake-mp3"), "audio/mpeg", {
      apiKey: "dg-test-key",
      fetchImpl: async () => ({ ok: false, status: 402 }),
    });
    const dg429 = await transcribeUrlWithDeepgram("https://cdn.pod.example/ep2.mp3", {
      apiKey: "dg-test-key",
      fetchImpl: async () => ({ ok: false, status: 429 }),
    });
    ok(dgOk.ok && dgCtSent === "application/json" && dgBodySent.includes("ep1.mp3") && dg402.stopRun && dg402.status === 402 && dg429.stopRun && dg429.status === 429, "Deepgram sends JSON {url} for podcasts, binary for YouTube, and halts cleanly on 402/429");

    // Tier 3 Show Notes fallback (>= 400 chars after sponsor stripping; skip thin blurbs)
    const rawNotes = "<p>Sponsored by Squarespace! Use code DEAKINS for 10% off.</p><p>" + "In this deep technical conversation, cinematographer Roger Deakins breaks down how he lit the night exterior rain sequences using overhead softboxes, bounced HMIs into unbleached muslin, and custom Cooke prime lenses on large format digital sensors while collaborating closely with the production designer and gaffer on color temperature contrast. ".repeat(2) + "</p>";
    const stripped = stripSponsorBoilerplate(rawNotes);
    ok(!/Squarespace|code DEAKINS/i.test(stripped) && stripped.length >= 400, "stripSponsorBoilerplate() strips podcast ad copy while preserving craft notes");

    const sampleSum = { tldr: "Soft HMI bounce and Cooke lenses for night exteriors.", keyPoints: ["Bounced HMIs into unbleached muslin overhead.", "Maintained heavy negative fill on shadow side.", "Shot wide open at T2.8 on large format."], gearMentioned: ["ARRI Alexa 35", "Cooke"] };
    let usedLite = false;
    const liteGem = async (o) => { if (o.tier === "lite") usedLite = true; return { ok: true, data: sampleSum }; };
    const podNotesRes = await summarizePodcastItem({ id: "pn1", t: "Lighting Rain", u: "https://pod.example/n1", au: "https://pod.example/n1.mp3", contentEncoded: rawNotes }, { canTranscribe: false, geminiFn: liteGem });
    const podThinRes = await summarizePodcastItem({ id: "pn2", t: "Short Ep", u: "https://pod.example/n2", au: "https://pod.example/n2.mp3", x: "Great chat this week!" }, { canTranscribe: false, geminiFn: liteGem });
    ok(podNotesRes.ok && podNotesRes.summary.summarySource === "show_notes" && usedLite && !podThinRes.ok, "Tier 3 summarizes substantial show notes (>= 400 chars) as show_notes via tier lite and skips thin blurbs");

    // Enforce --transcribe-limit cap & save data/media-transcripts/<id>.json
    const dgRoot = path.join(tmp, "dg-media-repo");
    fs.mkdirSync(path.join(dgRoot, "data", "feed"), { recursive: true });
    fs.writeFileSync(path.join(dgRoot, "data", "feed", "latest.json"), JSON.stringify([
      { id: "dgv1", t: "Captionless Vid 1", u: "https://www.youtube.com/watch?v=dgvideo0001", m: "v", s: "ASC" },
      { id: "dgp1", t: "Podcast Ep 1", u: "https://pod.example/dg1", au: "https://pod.example/dg1.mp3", m: "a", s: "Team Deakins" },
      { id: "dgp2", t: "Podcast Ep 2", u: "https://pod.example/dg2", au: "https://pod.example/dg2.mp3", m: "a", s: "Team Deakins" },
      { id: "dgp3", t: "Podcast Ep 3", u: "https://pod.example/dg3", au: "https://pod.example/dg3.mp3", m: "a", s: "Team Deakins" },
    ]));
    let dgCalls = 0;
    const dgRun = await runMediaSummarization({
      root: dgRoot, dataDir: path.join(dgRoot, "data"),
      videoLimit: 4, podcastLimit: 4, transcribeLimit: 2, deepgramEnabled: true,
      geminiFn: liteGem,
      transcriptFetcher: async () => "",
      podTranscriptFetcher: async () => "",
      deepgramUrlFn: async () => { dgCalls++; return { ok: true, text: diag.text }; },
    });
    const trFile = path.join(dgRoot, "data", "media-transcripts", "dgp1.json");
    const dgSumStore = JSON.parse(fs.readFileSync(path.join(dgRoot, "data", "media-summaries.json"), "utf8"));
    ok(dgRun.transcribedCount === 2 && dgCalls === 2 && fs.existsSync(trFile) && dgSumStore.items.dgp1.hasTranscript === true && dgSumStore.items.dgp1.transcriptId === "dgp1" && !dgSumStore.items.dgp3 && !dgSumStore.items.dgv1, "runMediaSummarization() enforces the --transcribe-limit cap, transcribes podcasts only (never a YouTube video) and writes diarized transcripts to data/media-transcripts/<id>.json");

    // Videos: the maker's own description when YouTube gives neither captions nor audio; a story turned down gets nothing (28 Dec 2026)
    const { fetchVideoDescriptions } = await import("../scripts/summarize-media-gemini.mjs");
    const { fetchYouTubeTranscript } = await import("../scripts/summarize-media-gemini.mjs"); let pageAsked = 0; const capPage = async (u) => { pageAsked++; return { ok: true, text: async () => String(u).includes("watch") ? '"captionTracks":[{"languageCode":"en","baseUrl":"https://cap.example/t"}]' : "<text>" + "Soft key light through muslin on the night exterior. ".repeat(6) + "</text>" }; };
    const onGh = await fetchYouTubeTranscript("https://www.youtube.com/watch?v=abcdefghijk", { fetchImpl: capPage, env: { GITHUB_ACTIONS: "true" } }), asked0 = pageAsked, atHome = await fetchYouTubeTranscript("https://www.youtube.com/watch?v=abcdefghijk", { fetchImpl: capPage, env: {} });
    ok(onGh === "" && asked0 === 0 && atHome.length > 120, "YouTube is not asked for captions from GitHub Actions; on a computer of one's own it still is");
    ok(!/yt-dlp/.test(fs.readFileSync(new URL("../.github/workflows/summarize-media.yml", import.meta.url), "utf8")), "no YouTube audio download in the workflow");
    const longD = "We break down how the night exterior was lit with a single HMI through a frame of muslin, why the crew chose vintage anamorphic lenses, and how the camera moved on a slider. ".repeat(3);
    const urls = []; const dFetch = async (u) => { urls.push(String(u)); return { ok: true, text: async () => u.includes("feeds/videos.xml") ? `<feed><entry><yt:videoId>chanvideo01</yt:videoId><media:description>${longD}</media:description></entry></feed>` : JSON.stringify({ items: [{ id: "othervideo1", snippet: { description: longD } }] }) }; };
    const vids = [{ id: "c", f: "yt-x", u: "https://www.youtube.com/watch?v=chanvideo01" }, { id: "o", f: "Making: X", u: "https://www.youtube.com/watch?v=othervideo1" }];
    const dNo = await fetchVideoDescriptions(vids, { channels: [{ id: "yt-x", channelId: "UC1" }], fetchImpl: dFetch }), nNo = urls.length, dYes = await fetchVideoDescriptions(vids, { channels: [{ id: "yt-x", channelId: "UC1" }], apiKey: "k", fetchImpl: dFetch });
    ok(dNo.size === 1 && nNo === 1 && dYes.size === 2, "fetchVideoDescriptions(): the channel's feed for followed channels, the Data API for the rest only with a key");
    const dRoot = path.join(tmp, "desc-repo"), dData = path.join(dRoot, "data"); fs.mkdirSync(path.join(dData, "feed"), { recursive: true });
    fs.writeFileSync(path.join(dData, "feed", "latest.json"), JSON.stringify([...Array(6)].map((_, i) => ({ id: "dv" + i, t: "Vid " + i, u: "https://www.youtube.com/watch?v=descvideo0" + i, m: "v" })).concat([{ id: "bad", t: "Antiques review of the year", u: "https://pod.example/a", au: "https://pod.example/a.mp3", m: "a", x: longD, lane: "rejected" }])));
    fs.writeFileSync(path.join(dData, "media-summaries.json"), JSON.stringify({ v: 1, items: { bad: { tldr: "x", keyPoints: ["y"] }, old: { tldr: "keep", keyPoints: ["kept point"] } } }));
    let asked = 0; const dRun = await runMediaSummarization({ root: dRoot, dataDir: dData, deepgramEnabled: true, geminiFn: async (o) => { asked++; return liteGem(o); }, transcriptFetcher: async () => "", podTranscriptFetcher: async () => "", deepgramUrlFn: async () => ({ ok: true, text: diag.text }), descriptionsFn: async () => new Map([["descvideo05", longD], ["descvideo04", "Subscribe!"]]) });
    const dStore = JSON.parse(fs.readFileSync(path.join(dData, "media-summaries.json"), "utf8")).items;
    ok(dRun.videosDone === 1 && asked === 1 && dStore.dv5.summarySource === "description" && !dStore.dv4 && !dStore.bad && dStore.old, "videos: summarized from a full description, never from a title or a line of links; a rejected story keeps no takeaways");
  }

  // ---------- 17. Wave 2 Part 3: Unified Video Embed Extraction & Podcast MP3 Recovery ----------
  {
    const { extractEmbedFromHtml, resolveGatheredMedia } = await import("../scripts/lib/media-resolve.mjs");
    const e1 = extractEmbedFromHtml('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>');
    const e2 = extractEmbedFromHtml('<meta property="og:video:secure_url" content="https://player.vimeo.com/video/123456789">');
    const e3 = extractEmbedFromHtml('<script type="application/ld+json">{"@type":"VideoObject","embedUrl":"https://youtu.be/abcDEF12345"}</script>');
    const e4 = extractEmbedFromHtml('<div class="proprietary-jwplayer">No YT or Vimeo here</div>');
    ok(e1.embeddable && e1.ytId === "dQw4w9WgXcQ" && e2.embeddable && e2.vmId === "123456789" && e3.embeddable && e3.ytId === "abcDEF12345" && !e4.embeddable, "extractEmbedFromHtml() extracts YouTube/Vimeo from iframe, og:video, and VideoObject JSON-LD and rejects proprietary players");

    const gathered = [
      { id: "v1", t: "Article With YT Embed", u: "https://indiewire.com/2026/video-piece/", m: "v", k: "Video" },
      { id: "v2", t: "Article With Proprietary Player", u: "https://variety.com/2026/jwplayer-only/", m: "v", k: "Video" },
      { id: "p1", t: "Roger Deakins Lighting Masterclass", s: "Team Deakins", u: "https://pod.example/page-only", m: "a", k: "Podcast" },
      { id: "p2", t: "Unrecoverable Podcast Story", s: "Unknown Show", u: "https://mag.example/podcast-story", m: "a", k: "Podcast" },
    ];
    const mockMediaFetch = async (u) => {
      if (u.includes("indiewire.com")) return { ok: true, text: async () => '<iframe data-src="https://www.youtube-nocookie.com/embed/vidEmbed123"></iframe>' };
      if (u.includes("variety.com")) return { ok: true, text: async () => "<p>Proprietary video player only</p>" };
      if (u.includes("itunes.apple.com") && u.includes("Roger")) return { ok: true, json: async () => ({ results: [{ trackName: "Roger Deakins Lighting Masterclass", episodeUrl: "http://cdn.pod.example/deakins.mp3", episodeContentType: "audio/mpeg" }] }) };
      return { ok: true, json: async () => ({ results: [] }) };
    };
    const rMed = await resolveGatheredMedia(gathered, { fetchImpl: mockMediaFetch });
    ok(
      rMed.vidResolved === 1 && gathered[0].vidUrl === "https://www.youtube.com/watch?v=vidEmbed123" && gathered[0].srcArticle === "https://indiewire.com/2026/video-piece/"
        && rMed.vidRerouted === 1 && gathered[1].m === "t"
        && rMed.podRecovered === 1 && gathered[2].au === "https://cdn.pod.example/deakins.mp3"
        && rMed.podRerouted === 1 && gathered[3].m === "t" && gathered[3].k === "Interviews",
      "resolveGatheredMedia() extracts article video embeds, recovers podcast MP3s via iTunes API, and re-routes non-embeddable/unplayable items to News/Interviews"
    );
  }

  // ---------- 18. Wave 2 Part 4: Redesigned Film News (6 sub-tabs) & TV News (3 sub-tabs) + Legacy Migration ----------
  {
    const { NEWS_SUBTABS, TV_NEWS_SUBTABS, filmNewsTabOf, tvNewsTabOf } = await import("../js/filmpillars.js");
    ok(NEWS_SUBTABS.join("|") === "production|craft|interviews|awards_festivals|reviews|box_office", "Film News defines the exact 6 redesigned sub-tabs");
    ok(TV_NEWS_SUBTABS.join("|") === "series_news|craft_interviews|awards_reviews", "TV News defines the exact 3 redesigned sub-tabs");
    ok(
      filmNewsTabOf({ t: "‘Dune’ Review: A Visual Triumph" }, "criticism") === "reviews"
        && filmNewsTabOf({ t: "Cannes 2026 Competition Lineup Announced" }, "festivals") === "awards_festivals"
        && filmNewsTabOf({ t: "Oscars Cinematography Shortlist Revealed" }, "awards") === "awards_festivals"
        && filmNewsTabOf({ t: "‘Doomsday’ Tops Holiday Box Office With $120M Opening Weekend" }, "industry") === "box_office"
        && filmNewsTabOf({ t: "Studio Names New Film Chief and Production Slate" }, "industry") === "production"
        && filmNewsTabOf({ t: "How the Sound Team Built the World" }, "craft") === "craft"
        && filmNewsTabOf({ t: "Greig Fraser Talks Shooting Large Format" }, "interviews") === "interviews",
      "filmNewsTabOf() migrates legacy Criticism -> Reviews, Festivals/Awards -> Awards & Festivals, Industry -> Box Office or Production"
    );
    ok(
      tvNewsTabOf({ t: "‘The Pitt’ Renewed for Season 3" }, "production") === "series_news"
        && tvNewsTabOf({ t: "How ‘Euphoria’ Crafted Its 35mm Look" }, "craft") === "craft_interviews"
        && tvNewsTabOf({ t: "Showrunner Talks Season 2" }, "interviews") === "craft_interviews"
        && tvNewsTabOf({ t: "Emmys 2026 Nominations Announced" }, "festivals") === "awards_reviews"
        && tvNewsTabOf({ t: "‘Industry’ Season 4 Review" }, "criticism") === "awards_reviews",
      "tvNewsTabOf() maps all TV News stories into Series & News, Craft & Interviews, and Awards & Reviews"
    );
  }

  // ---------- 19. Media Summarization Watchlist DoP Prioritization ----------
  {
    const { runMediaSummarization, buildWatchlistMatcher, prioritizeWatchlistCandidates } = await import("../scripts/summarize-media-gemini.mjs");
    const wlFixture = {
      names: [
        { id: "roger-deakins", name: "Roger Deakins", fav: true, hints: [] },
        { id: "ari-wegner", name: "Ari Wegner", hints: [] },
      ],
    };
    const matcher = buildWatchlistMatcher(wlFixture);
    const ordered = prioritizeWatchlistCandidates([
      { id: "other1", t: "Random Camera Test", n: ["Unknown DP"] },
      { id: "wl1", t: "Lighting on Location", n: ["Ari Wegner"] },
      { id: "fav1", t: "Roger Deakins on Practical Lighting" },
    ], matcher);
    ok(ordered.map((x) => x.id).join(",") === "fav1,wl1,other1", "prioritizeWatchlistCandidates() ranks favourite Watchlist DoPs first, then Watchlist DoPs, then others");

    const wlRoot = path.join(tmp, "wl-media-repo");
    fs.mkdirSync(path.join(wlRoot, "data", "feed"), { recursive: true });
    fs.writeFileSync(path.join(wlRoot, "data", "watchlist.json"), JSON.stringify(wlFixture));
    fs.writeFileSync(path.join(wlRoot, "data", "feed", "latest.json"), JSON.stringify([
      { id: "v_other", t: "Generic Lens Review", u: "https://www.youtube.com/watch?v=otherVid001", m: "v" },
      { id: "v_wl", t: "Ari Wegner on Framing", u: "https://www.youtube.com/watch?v=watchVid001", m: "v", n: ["Ari Wegner"] },
      { id: "p_other", t: "General Indie Podcast", u: "https://pod.example/other", m: "a", au: "https://cdn.example/other.mp3" },
      { id: "p_wl", t: "Conversation with Roger Deakins", u: "https://pod.example/deakins", m: "a", au: "https://cdn.example/deakins.mp3" },
    ]));
    const longCap = "We lit the entire corridor with bounced Tungsten 2K fresnels through unbleached muslin at T2.8 on Alexa Mini LF with Cooke S4 primes. ".repeat(5);
    const sampleOut = { tldr: "Watchlist DoP craft summary.", keyPoints: ["Bounced Tungsten 2K through muslin", "T2.8 on Alexa Mini LF", "Cooke S4 primes"], gearMentioned: ["Alexa Mini LF", "Cooke S4"] };
    const r1 = await runMediaSummarization({
      root: wlRoot, dataDir: path.join(wlRoot, "data"),
      videoLimit: 1, podcastLimit: 1, transcribeLimit: 1, deepgramEnabled: true,
      geminiFn: async () => ({ ok: true, data: sampleOut }),
      transcriptFetcher: async () => longCap,
      podTranscriptFetcher: async () => "",
      deepgramUrlFn: async () => ({ ok: true, text: longCap }),
    });
    const st1 = JSON.parse(fs.readFileSync(path.join(wlRoot, "data", "media-summaries.json"), "utf8"));
    ok(r1.videosDone === 1 && r1.podcastsDone === 1 && !!st1.items.v_wl && !st1.items.v_other && !!st1.items.p_wl && !st1.items.p_other, "runMediaSummarization() gives Key Takeaways & Deepgram slots to Watchlist DoP videos/podcasts before non-Watchlist items");

    // 2nd run: Watchlist items already done -> now processes non-Watchlist items
    const r2 = await runMediaSummarization({
      root: wlRoot, dataDir: path.join(wlRoot, "data"),
      videoLimit: 1, podcastLimit: 1, transcribeLimit: 1, deepgramEnabled: true,
      geminiFn: async () => ({ ok: true, data: sampleOut }),
      transcriptFetcher: async () => longCap,
      podTranscriptFetcher: async () => "",
      deepgramUrlFn: async () => ({ ok: true, text: longCap }),
    });
    const st2 = JSON.parse(fs.readFileSync(path.join(wlRoot, "data", "media-summaries.json"), "utf8"));
    ok(r2.videosDone === 1 && r2.podcastsDone === 1 && !!st2.items.v_other && !!st2.items.p_other, "runMediaSummarization() falls through to non-Watchlist videos/podcasts once Watchlist items are done");
  }

  // ---------- 20. Apify Cloud-Safe YouTube Transcript Provider ----------
  {
    const {
      DEFAULT_APIFY_YT_ACTOR,
      buildApifyEndpoint,
      extractApifyTranscriptText,
      fetchYouTubeTranscriptsViaApify,
    } = await import("../scripts/lib/apify.mjs");
    const { runMediaSummarization, summarizeVideoItem } = await import("../scripts/summarize-media-gemini.mjs");

    // 20a. Endpoint & actor override (token never in URL)
    const epDefault = buildApifyEndpoint();
    const epCustom = buildApifyEndpoint("custom~actor-id");
    ok(
      DEFAULT_APIFY_YT_ACTOR === "farovin~youtube-transcripts"
        && epDefault === "https://api.apify.com/v2/acts/farovin~youtube-transcripts/run-sync-get-dataset-items"
        && epCustom === "https://api.apify.com/v2/acts/custom~actor-id/run-sync-get-dataset-items",
      "buildApifyEndpoint() defaults to farovin~youtube-transcripts and supports custom actor override"
    );

    // 20b. Batched POST request, Authorization: Bearer header, token absent from URL, defensive plain + segment parsing
    let apUrl = "", apAuth = "", apBody = null;
    const plainText = "We lit the entire practical corridor with an ARRI SkyPanel bounced through unbleached muslin and paired it with Cooke Anamorphic primes at T2.8 across the night shoot. ".repeat(2);
    const apBatchRes = await fetchYouTubeTranscriptsViaApify(
      [
        "https://www.youtube.com/watch?v=apifyVid001",
        "https://youtu.be/apifyVid002",
        "https://www.youtube.com/watch?v=apifyNoCap3",
      ],
      {
        apiToken: "apify_secret_test_token_123",
        fetchImpl: async (u, init) => {
          apUrl = String(u);
          apAuth = init.headers?.Authorization || "";
          apBody = JSON.parse(init.body);
          return {
            ok: true,
            status: 200,
            json: async () => [
              { videoId: "apifyVid001", text: plainText },
              {
                url: "https://www.youtube.com/watch?v=apifyVid002",
                segments: [
                  { start: 5, text: "For the daytime desert exterior we used Kodak Vision3 500T 65mm stock with heavy negative fill on the shadow side." },
                  { start: 60, text: "We kept the camera on a 40mm Panavision Primo lens and rated the negative at EI 320 for rich highlight rolloff." },
                ],
              },
              { videoId: "apifyNoCap3", text: "" },
            ],
          };
        },
      }
    );
    ok(
      apBatchRes.ok
        && !apUrl.includes("apify_secret_test_token_123")
        && apAuth === "Bearer apify_secret_test_token_123"
        && Array.isArray(apBody?.videos) && apBody.videos.length === 3
        && apBatchRes.transcripts.get("apifyVid001")?.includes("ARRI SkyPanel")
        && apBatchRes.transcripts.get("apifyVid002")?.includes("[00:05]")
        && apBatchRes.transcripts.get("apifyVid002")?.includes("[01:00]")
        && apBatchRes.noCaptions.has("apifyNoCap3"),
      "fetchYouTubeTranscriptsViaApify() sends one batched POST with Bearer auth (no token in URL), parses plain text & timestamped segments, and flags no_captions"
    );

    // 20c. Defensive extractApifyTranscriptText on error/empty payloads
    ok(extractApifyTranscriptText({ error: "No captions" }) === "", "extractApifyTranscriptText() returns empty string on error item");

    // 20d. Graceful stop on 402, 429, and timeout
    const ap402 = await fetchYouTubeTranscriptsViaApify(["https://www.youtube.com/watch?v=apifyErr001"], {
      apiToken: "tok", fetchImpl: async () => ({ ok: false, status: 402 }),
    });
    const ap429 = await fetchYouTubeTranscriptsViaApify(["https://www.youtube.com/watch?v=apifyErr002"], {
      apiToken: "tok", fetchImpl: async () => ({ ok: false, status: 429 }),
    });
    const apTimeout = await fetchYouTubeTranscriptsViaApify(["https://www.youtube.com/watch?v=apifyErr003"], {
      apiToken: "tok", fetchImpl: async () => { const e = new Error("The operation was aborted due to timeout"); e.name = "TimeoutError"; throw e; },
    });
    ok(
      !ap402.ok && ap402.stopRun && ap402.reason === "credit_exhausted"
        && !ap429.ok && ap429.stopRun && ap429.reason === "rate_limited"
        && !apTimeout.ok && apTimeout.stopRun && apTimeout.reason === "timeout",
      "fetchYouTubeTranscriptsViaApify() stops gracefully on HTTP 402, 429, and actor timeout"
    );

    // 20e. Full runMediaSummarization(): single Apify batch, permanent transcript + no_captions cache, 0 re-billing on 2nd run
    const apRoot = path.join(tmp, "apify-media-repo");
    const apData = path.join(apRoot, "data");
    fs.mkdirSync(path.join(apData, "feed"), { recursive: true });
    fs.writeFileSync(path.join(apData, "feed", "latest.json"), JSON.stringify([
      { id: "apv1", t: "Lighting Night Exteriors", u: "https://www.youtube.com/watch?v=apifyRun001", m: "v", s: "ASC" },
      { id: "apv2", t: "Captionless Music Reel", u: "https://www.youtube.com/watch?v=apifyRun002", m: "v", s: "Reel" },
      { id: "app1", t: "Team Deakins Ep", u: "https://pod.example/ep1", au: "https://cdn.pod.example/ep1.mp3", m: "a", s: "Team Deakins" },
    ]));
    const apBatches = [];
    const sampleOut = { tldr: "SkyPanel muslin bounce with Cooke anamorphics.", keyPoints: ["Bounced SkyPanel through unbleached muslin", "Cooke Anamorphic primes at T2.8", "Heavy negative fill on shadow side"], gearMentioned: ["ARRI SkyPanel", "Cooke Anamorphic"] };
    let directCapCalls = 0;
    const rAp1 = await runMediaSummarization({
      root: apRoot, dataDir: apData,
      videoLimit: 8, podcastLimit: 4, transcribeLimit: 4,
      deepgramEnabled: true, apifyEnabled: true,
      env: { GITHUB_ACTIONS: "true", APIFY_API_TOKEN: "tok" },
      fetchImpl: async () => { directCapCalls++; return { ok: false, status: 403, text: async () => "" }; },
      geminiFn: async () => ({ ok: true, data: sampleOut }),
      podTranscriptFetcher: async () => "",
      descriptionsFn: async () => new Map(),
      deepgramUrlFn: async () => ({ ok: true, text: plainText }),
      apifyBatchFn: async (urls) => {
        apBatches.push(urls);
        return { ok: true, stopRun: false, status: 200, transcripts: new Map([["apifyRun001", plainText]]), noCaptions: new Set(["apifyRun002"]) };
      },
    });
    const apStore1 = JSON.parse(fs.readFileSync(path.join(apData, "media-summaries.json"), "utf8"));
    const apTrFile = path.join(apData, "media-transcripts", "apv1.json");
    const apTrData = fs.existsSync(apTrFile) ? JSON.parse(fs.readFileSync(apTrFile, "utf8")) : null;
    ok(
      apBatches.length === 1 && apBatches[0].length === 2
        && rAp1.videosDone === 1 && rAp1.podcastsDone === 1
        && directCapCalls === 0
        && apStore1.items.apv1?.hasTranscript === true && apStore1.items.apv1?.summarySource === "transcript"
        && apTrData?.source === "apify-youtube-transcripts" && apTrData?.text.includes("ARRI SkyPanel")
        && !apStore1.items.apv2,
      "runMediaSummarization() batches YouTube URLs to Apify, skips direct caption scrape in GITHUB_ACTIONS=true, and persists Apify transcripts"
    );

    // 2nd run: apv1 already summarized and apv2 permanently cached as no_captions -> 0 Apify calls!
    await runMediaSummarization({
      root: apRoot, dataDir: apData,
      videoLimit: 8, podcastLimit: 4, transcribeLimit: 4,
      deepgramEnabled: true, apifyEnabled: true,
      env: { GITHUB_ACTIONS: "true", APIFY_API_TOKEN: "tok" },
      geminiFn: async () => ({ ok: true, data: sampleOut }),
      transcriptFetcher: async () => "",
      podTranscriptFetcher: async () => "",
      descriptionsFn: async () => new Map(),
      deepgramUrlFn: async () => ({ ok: true, text: plainText }),
      apifyBatchFn: async (urls) => { apBatches.push(urls); return { ok: true, transcripts: new Map(), noCaptions: new Set() }; },
    });
    ok(apBatches.length === 1, "runMediaSummarization() permanently caches no_captions so Apify is never re-billed on subsequent runs");

    // 20f. Apify 402 credit exhaustion does NOT break Podcast Deepgram runs
    const ap402Root = path.join(tmp, "apify-402-repo");
    const ap402Data = path.join(ap402Root, "data");
    fs.mkdirSync(path.join(ap402Data, "feed"), { recursive: true });
    fs.writeFileSync(path.join(ap402Data, "feed", "latest.json"), JSON.stringify([
      { id: "v402", t: "Video During 402", u: "https://www.youtube.com/watch?v=apify402001", m: "v" },
      { id: "p402", t: "Podcast Still Works", u: "https://pod.example/p402", au: "https://cdn.pod.example/p402.mp3", m: "a" },
    ]));
    const r402 = await runMediaSummarization({
      root: ap402Root, dataDir: ap402Data,
      videoLimit: 8, podcastLimit: 4, transcribeLimit: 4,
      deepgramEnabled: true, apifyEnabled: true,
      env: { GITHUB_ACTIONS: "true", APIFY_API_TOKEN: "tok" },
      geminiFn: async () => ({ ok: true, data: sampleOut }),
      transcriptFetcher: async () => "",
      podTranscriptFetcher: async () => "",
      descriptionsFn: async () => new Map(),
      deepgramUrlFn: async () => ({ ok: true, text: plainText }),
      apifyBatchFn: async () => ({ ok: false, stopRun: true, reason: "credit_exhausted", status: 402, transcripts: new Map(), noCaptions: new Set() }),
    });
    ok(r402.apifyHaltedReason === "credit_exhausted" && r402.videosDone === 0 && r402.podcastsDone === 1, "Apify HTTP 402 halts video transcripts gracefully while Podcast Deepgram runs complete normally");

    // 20g. Real direct YouTube scrape skipped in summarizeVideoItem when GITHUB_ACTIONS=true (no APIFY_API_TOKEN)
    let directCalledInCi = false;
    const ciVid = await summarizeVideoItem(
      { id: "ci1", t: "CI Video", u: "https://www.youtube.com/watch?v=ciVideo0001" },
      { env: { GITHUB_ACTIONS: "true" }, fetchImpl: async () => { directCalledInCi = true; return { ok: true, text: async () => "" }; }, geminiFn: async () => ({ ok: true, data: sampleOut }) }
    );
    ok(!ciVid.ok && !directCalledInCi, "summarizeVideoItem() skips direct YouTube caption scraping when GITHUB_ACTIONS=true");
  }

  console.log(`Gemini pipelines test: all ${passed} passed`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

