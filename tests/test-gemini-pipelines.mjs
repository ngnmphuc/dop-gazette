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
    ok(getGeminiModel() === DEFAULT_GEMINI_MODEL && DEFAULT_GEMINI_MODEL === "gemini-2.5-flash", "default model is gemini-2.5-flash");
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

  console.log(`Gemini pipelines test: all ${passed} passed`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
