// Phase 1 Offline Unit Tests for Direct-PDF Screenplay Extraction, Verification, Deduplication & Citation.
// Zero network calls, 0 Gemini calls, 0 TMDB calls.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  isExcludedDomain,
  sanitizePdfUrl,
  looksLikeDirectPdfUrl,
  extractPdfCandidatesFromHtml,
  discoverRoundupUrlsFromGazetteFeed,
  verifyPdfUrl,
  dedupePdfItems,
  parseCliArgs,
  runFetchScreenplays,
} from "../scripts/fetch-screenplays.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
}

// =========================================================================
// 1. PDF-Only Sources Registry & Exclusions
// =========================================================================
{
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "screenplay-sources.json"), "utf8"));
  ok(Array.isArray(cfg.excludedDomains) && cfg.excludedDomains.includes("imsdb.com") && cfg.excludedDomains.includes("thescriptlab.com"), "excludedDomains explicitly blocks imsdb.com and thescriptlab.com");
  for (const id of ["the-playlist-2026-fyc", "deadline-read-the-screenplay", "simplyscripts-oscar", "nofilmschool-fyc", "gazette-news-discovery", "scriptslug-film", "8flix-film", "dailyscript", "cinephilia-beyond", "studiobinder-library", "8flix-tv", "scriptslug-tv", "bbc-writersroom", "tvwriting"]) {
    ok(cfg.sources.some((s) => s.id === id), `Registry includes source '${id}'`);
  }
  ok(isExcludedDomain("https://imsdb.com/scripts/Alien.html", cfg.excludedDomains), "Rejects imsdb.com");
  ok(isExcludedDomain("https://www.thescriptlab.com/screenplay/rocky.pdf", cfg.excludedDomains), "Rejects www.thescriptlab.com");
  ok(!isExcludedDomain("https://amazonmgmstudiosguilds.com/app/uploads/2026/08/I_Play_Rocky_Screenplay.pdf", cfg.excludedDomains), "Allows studio FYC PDF domain");
}

// =========================================================================
// 2. URL Sanitization & Direct-PDF Extraction (Films + TV Series)
// =========================================================================
{
  const cleaned = sanitizePdfUrl("https://amazonmgmstudiosguilds.com/app/uploads/2026/08/I_Play_Rocky_Screenplay.pdf?utm_source=playlist&utm_medium=web&token=abc123#page=1");
  ok(cleaned === "https://amazonmgmstudiosguilds.com/app/uploads/2026/08/I_Play_Rocky_Screenplay.pdf?token=abc123", "sanitizePdfUrl strips utm_* and hash while preserving meaningful query params");
  ok(looksLikeDirectPdfUrl(cleaned), "Direct .pdf URL recognized");
  ok(!looksLikeDirectPdfUrl("https://www.dailyscript.com/scripts/alien.html"), "Daily Script .html rejected as non-PDF");
  ok(!looksLikeDirectPdfUrl("https://www.dailyscript.com/scripts/alien.txt"), "Daily Script .txt rejected as non-PDF");

  const html = `
    <html><body>
      <p><a href="https://amazonmgmstudiosguilds.com/app/uploads/2026/08/I_Play_Rocky_Screenplay.pdf?utm_source=fyc">I Play Rocky (2026)</a> written by Peter Gamble.</p>
      <p><a href="https://8flix.com/assets/teleplays/severance-s01e01-pilot.pdf">Severance S01E01 Pilot Teleplay</a> written by Dan Erickson.</p>
      <p><a href="https://8flix.com/tv-show-bibles/the-wire-series-bible.pdf">The Wire Series Bible</a></p>
      <p><a href="https://imsdb.com/scripts/Alien.html">Alien</a></p>
      <p><a href="https://thescriptlab.com/screenplay/rocky.pdf">Rocky Script Lab</a></p>
      <p><a href="https://www.dailyscript.com/scripts/chinatown.html">Chinatown HTML</a></p>
      <iframe src="https://studios.example.com/fyc/2026/Werwulf_Screenplay.pdf"></iframe>
    </body></html>
  `;
  const src = { id: "the-playlist-2026-fyc", name: "The Playlist", role: "seasonal-fyc", mediaTypes: ["film"], priority: 1 };
  const cands = extractPdfCandidatesFromHtml(html, src, "https://theplaylist.net/2026-movie-screenplays-read-download-20261229/");
  ok(cands.length === 4, `Extracted 4 direct PDFs and excluded imsdb/scriptlab/html (got ${cands.length})`);

  const rocky = cands.find((c) => c.title === "I Play Rocky");
  ok(rocky && rocky.mediaType === "film" && rocky.year === 2026 && rocky.originalPdfUrl === "https://amazonmgmstudiosguilds.com/app/uploads/2026/08/I_Play_Rocky_Screenplay.pdf" && rocky.writersFromSource.includes("Peter Gamble"), "Extracts I Play Rocky with sanitized URL, year 2026, and writer");

  const sev = cands.find((c) => c.title.includes("Severance"));
  ok(sev && sev.mediaType === "series" && sev.episodeLabel === "S01E01 · Pilot", "Extracts TV series S01E01 · Pilot");

  const bible = cands.find((c) => c.episodeLabel === "Series Bible");
  ok(bible && bible.mediaType === "series" && bible.episodeLabel === "Series Bible", "Extracts TV Series Bible");

  const embedded = cands.find((c) => c.originalPdfUrl.includes("Werwulf_Screenplay.pdf"));
  ok(embedded && embedded.title === "Werwulf", "Extracts embedded iframe PDF and derives clean title from filename");

  // Gazette feed discovery
  const roundups = discoverRoundupUrlsFromGazetteFeed([
    { t: "2026 FYC Screenplays to Read and Download", u: "https://deadline.com/2026/12/fyc-screenplays-read/" },
    { t: "Box Office Report", u: "https://deadline.com/2026/12/box-office/" },
    { t: "Read Screenplay PDF on Script Lab", u: "https://thescriptlab.com/screenplay/x" },
  ]);
  ok(roundups.length === 1 && roundups[0] === "https://deadline.com/2026/12/fyc-screenplays-read/", "Gazette feed discovery picks roundup URLs and excludes blocked domains");
}

// =========================================================================
// 3. Strict PDF Verification (HEAD -> Ranged GET bytes=0-4 + Stream Cancel)
// =========================================================================
{
  const makeHeaders = (obj) => ({ get: (k) => obj[String(k).toLowerCase()] ?? null });

  // 3A. HEAD returns 200 application/pdf
  const vHead = await verifyPdfUrl("https://studio.example.com/a.pdf", {
    fetchImpl: async (u, opts) => {
      ok(opts.method === "HEAD", "Tries HEAD first");
      return {
        ok: true, status: 200, url: "https://cdn.example.com/final/a.pdf?utm_source=x",
        headers: makeHeaders({ "content-type": "application/pdf; charset=binary", "content-length": "512000" }),
      };
    },
  });
  ok(vHead.pdfStatus === "live" && vHead.httpStatus === 200 && vHead.contentType === "application/pdf" && vHead.contentLengthBytes === 512000 && vHead.resolvedUrl === "https://cdn.example.com/final/a.pdf", "HEAD 200 application/pdf -> live with resolved sanitized URL and contentLengthBytes");

  // 3B. HEAD returns 405 -> ranged GET bytes=0-4 reads "%PDF-" and cancels stream
  let cancelled = false;
  let rangeHeaderSeen = "";
  const vRange = await verifyPdfUrl("https://studio.example.com/b.pdf", {
    fetchImpl: async (u, opts) => {
      if (opts.method === "HEAD") return { ok: false, status: 405, url: u, headers: makeHeaders({}) };
      rangeHeaderSeen = opts.headers.Range || "";
      return {
        ok: true, status: 206, url: u,
        headers: makeHeaders({ "content-type": "application/octet-stream", "content-range": "bytes 0-4/987654" }),
        body: {
          getReader: () => ({
            read: async () => ({ value: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]), done: false }),
            cancel: async () => { cancelled = true; },
          }),
        },
      };
    },
  });
  ok(rangeHeaderSeen === "bytes=0-4" && cancelled === true, "Ranged GET sends Range: bytes=0-4 and cancels stream immediately after 5 bytes");
  ok(vRange.pdfStatus === "live" && vRange.contentLengthBytes === 987654, "Magic bytes %PDF- accepted as live with total contentLengthBytes from Content-Range");

  // 3C. HTML disguised as .pdf -> rejected as non-pdf
  const vHtml = await verifyPdfUrl("https://fake.example.com/not-a-pdf.pdf", {
    fetchImpl: async (u, opts) => {
      if (opts.method === "HEAD") return { ok: true, status: 200, url: u, headers: makeHeaders({ "content-type": "text/html" }) };
      return {
        ok: true, status: 200, url: u,
        headers: makeHeaders({ "content-type": "text/html" }),
        text: async () => "<!DOCTYPE html><html>Login</html>",
      };
    },
  });
  ok(vHtml.pdfStatus === "non-pdf", "HTML page disguised as .pdf is marked non-pdf");

  // 3D. 404 -> expired; 403 -> blocked
  const v404 = await verifyPdfUrl("https://studio.example.com/gone.pdf", {
    fetchImpl: async (u) => ({ ok: false, status: 404, url: u, headers: makeHeaders({}) }),
  });
  ok(v404.pdfStatus === "expired" && v404.httpStatus === 404, "HTTP 404 marked expired");

  const v403 = await verifyPdfUrl("https://studio.example.com/cf.pdf", {
    fetchImpl: async (u) => ({ ok: false, status: 403, url: u, headers: makeHeaders({ "cf-mitigated": "challenge" }) }),
  });
  ok(v403.pdfStatus === "blocked" && v403.httpStatus === 403, "HTTP 403 / Cloudflare marked blocked");
}

// =========================================================================
// 4. Deduplication, Exact Citation Schema & Fault-Tolerant E2E Run
// =========================================================================
{
  const cli = parseCliArgs(["--source", "the-playlist-2026-fyc", "--limit", "5", "--skip-verify", "--out", "/tmp/out.json"]);
  ok(cli.source === "the-playlist-2026-fyc" && cli.limit === 5 && cli.skipVerify === true && cli.out === "/tmp/out.json", "CLI flags parsed accurately");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dop-sp-p1-"));
  fs.mkdirSync(path.join(tmpDir, "config"), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, "data"), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, "config", "screenplay-sources.json"), JSON.stringify({
    version: 1,
    excludedDomains: ["imsdb.com", "thescriptlab.com"],
    sources: [
      { id: "blocked-src", name: "Blocked Site", role: "seasonal-fyc", mediaTypes: ["film"], urls: ["https://blocked.example.com/fyc"], priority: 1 },
      { id: "the-playlist-2026-fyc", name: "The Playlist", role: "seasonal-fyc", mediaTypes: ["film"], urls: ["https://theplaylist.net/2026-movie-screenplays-read-download-20261229/"], priority: 1 },
      { id: "8flix-film", name: "8FLiX", role: "film-archive", mediaTypes: ["film"], urls: ["https://8flix.com/scripts/film/"], priority: 3 },
    ],
  }), "utf8");

  const makeHeaders = (obj) => ({ get: (k) => obj[String(k).toLowerCase()] ?? null });
  const mockFetch = async (u, opts = {}) => {
    if (u.includes("blocked.example.com")) {
      return { ok: false, status: 403, url: u, headers: makeHeaders({ "cf-mitigated": "challenge" }), text: async () => "<title>Just a moment...</title>" };
    }
    if (u.includes("theplaylist.net")) {
      return {
        ok: true, status: 200, url: u, headers: makeHeaders({ "content-type": "text/html" }),
        text: async () => `
          <a href="https://amazonmgmstudiosguilds.com/app/uploads/2026/08/I_Play_Rocky_Screenplay.pdf">I Play Rocky (2026)</a>
          <a href="https://fake.example.com/fake.pdf">Fake HTML Script</a>
        `,
      };
    }
    if (u.includes("8flix.com/scripts/film")) {
      return {
        ok: true, status: 200, url: u, headers: makeHeaders({ "content-type": "text/html" }),
        text: async () => `<a href="https://8flix.com/assets/screenplays/i-play-rocky-2026.pdf">I Play Rocky (2026)</a>`,
      };
    }
    if (u.includes("fake.pdf")) {
      return { ok: true, status: 200, url: u, headers: makeHeaders({ "content-type": "text/html" }), text: async () => "<html>Not a PDF</html>" };
    }
    if (u.endsWith(".pdf")) {
      return { ok: true, status: 200, url: u, headers: makeHeaders({ "content-type": "application/pdf", "content-length": "333333" }) };
    }
    return { ok: false, status: 404, url: u, headers: makeHeaders({}), text: async () => "" };
  };

  const outFile = path.join(tmpDir, "data", "screenplays.json");
  const result = await runFetchScreenplays({
    root: tmpDir,
    dataDir: path.join(tmpDir, "data"),
    outPath: outFile,
    fetchImpl: mockFetch,
    now: Date.parse("2026-12-30T07:00:00Z"),
  });

  ok(result.generatedAt === "2026-12-30T07:00:00.000Z", "Output includes generatedAt ISO timestamp");
  ok(result.sourcesReport.length === 3, "sourcesReport records all 3 sources");
  const blockedRep = result.sourcesReport.find((r) => r.sourceId === "blocked-src");
  const plRep = result.sourcesReport.find((r) => r.sourceId === "the-playlist-2026-fyc");
  ok(blockedRep.status === "blocked", "Blocked source isolated with status='blocked' without crashing run");
  ok(plRep.status === "ok" && plRep.candidatesFound === 2 && plRep.verifiedLivePdfs === 1 && plRep.rejectedNonPdf === 1, "Playlist report counts 2 candidates, 1 verified live PDF, 1 rejected non-PDF");

  ok(result.items.length === 1, "Deduplicated I Play Rocky across 2 sources into 1 item and excluded non-PDF");
  const item = result.items[0];
  ok(item.id === "film-2026-i-play-rocky" && item.title === "I Play Rocky" && item.mediaType === "film" && item.year === 2026, "Exact id, title, mediaType, and year");
  ok(item.originalPdfUrl === "https://amazonmgmstudiosguilds.com/app/uploads/2026/08/I_Play_Rocky_Screenplay.pdf" && item.pdfStatus === "live" && item.httpStatus === 200 && item.contentType === "application/pdf", "Prefers higher-priority Playlist FYC PDF as originalPdfUrl");
  ok(item.sourceId === "the-playlist-2026-fyc" && item.sourceName === "The Playlist" && item.sourceUrl === "https://theplaylist.net/2026-movie-screenplays-read-download-20261229/", "Includes exact sourceId, sourceName, sourceUrl citation");
  ok(Array.isArray(item.alternatePdfUrls) && item.alternatePdfUrls.length === 1 && item.alternatePdfUrls[0].url === "https://8flix.com/assets/screenplays/i-play-rocky-2026.pdf", "Preserves secondary verified PDF in alternatePdfUrls[]");

  // Update Screenplays fetches this temporary file even on a dry run.
  const staged = path.join(tmpDir, "data", "screenplays-pdf.json");
  const writes = [];
  const stage = await runFetchScreenplays({
    root: tmpDir, dataDir: path.dirname(staged), outPath: staged, archiveLimit: 1,
    env: { R2_ACCOUNT_ID: "mock", R2_ACCESS_KEY_ID: "mock", R2_SECRET_ACCESS_KEY: "mock",
      R2_BUCKET_NAME: "mock", R2_PUBLIC_BASE_URL: "https://example.org" },
    fetchImpl: async (url, opts) => {
      if (opts?.method === "PUT") { writes.push(url); return { ok: true }; }
      const res = await mockFetch(url, opts);
      return res.headers.get("content-type") === "application/pdf"
        ? { ...res, arrayBuffer: async () => Buffer.from("%PDF-test") } : res;
    }
  });
  ok(stage.items.length === 1 && stage.items[0].pdfStatus === "live" && !writes.length && !stage.items[0].r2Key,
    "Verify staged PDFs without spending the catalogue R2 budget or uploading during dry runs");

  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// 8. Multi-year awards, Approach A festival selections, TV Acclaimed & strict Films vs. TV tag separation
{
  const { classifyAwardCategory, isAcclaimedSeries, createScreenplayIndex, FILM_TAGS, SERIES_TAGS } = await import("../scripts/lib/screenplay-enrich.mjs");

  ok(FILM_TAGS.join("|") === "screenplay-award|best-picture|cinematography-award|watchlist-dop|box-office", "FILM_TAGS has exact 5 film tags");
  ok(SERIES_TAGS.join("|") === "screenplay-award|best-series|cinematography-award|watchlist-dop|acclaimed", "SERIES_TAGS has exact 5 TV series tags");

  ok(classifyAwardCategory("Best Original Screenplay", false)?.kind === "screenplay", "Classifies film screenplay category");
  ok(classifyAwardCategory("Best Scripted Casting", true) === null, "Does NOT misclassify Best Scripted Casting as screenplay");
  ok(classifyAwardCategory("Palme d'Or", false)?.kind === "best-picture", "Classifies Palme d'Or as best-picture");
  ok(classifyAwardCategory("Best Film Editing", false) === null, "Does NOT misclassify Best Film Editing as best-picture");
  ok(classifyAwardCategory("Outstanding Drama Series", true)?.kind === "best-series", "Classifies Outstanding Drama Series as best-series");
  ok(classifyAwardCategory("Golden Frog", false)?.kind === "cinematography", "Classifies Camerimage Golden Frog as cinematography");
  ok(classifyAwardCategory("Outstanding Cinematography for a Limited Series", true)?.kind === "cinematography", "Classifies Emmy TV cinematography");

  ok(isAcclaimedSeries({ ir: 8.4, iv: 45000 }), "High rating + votes qualifies TV series as acclaimed");
  ok(!isAcclaimedSeries({ ir: 6.2, iv: 800 }), "Low rating TV series is not acclaimed");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dop-sp-enrich-"));
  fs.mkdirSync(path.join(tmpDir, "config"), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, "data"), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, "data", "watchlist.json"), JSON.stringify({ names: [{ id: "roger-deakins", name: "Roger Deakins" }] }));
  fs.writeFileSync(path.join(tmpDir, "data", "tv.json"), JSON.stringify({
    series: [{ t: "Severance", y: 2022, ir: 8.7, iv: 250000, rt: "97%", why: "acclaimed", by: ["Dan Erickson"], dop: ["Jessica Lee Gagné"], im: "tt11280740" }],
  }));
  fs.writeFileSync(path.join(tmpDir, "data", "festivals.json"), JSON.stringify({
    festivals: [
      { id: "cannes", short: "Cannes", tier: "A", year: 2025, films: [{ t: "Festival Gem", y: 2025, won: ["Best Screenplay"] }, { t: "Approach A Film", y: 2025 }] },
      { id: "oscars", short: "Oscars", tier: "awards", year: 2025, cats: [{ a: "Best Cinematography", n: [{ t: "1917", y: 2019, w: true }] }] },
      { id: "emmys", short: "Emmys", media: "TV", tier: "awards", year: 2025, cats: [{ a: "Outstanding Drama Series", n: [{ t: "Severance", y: 2022, w: false }] }] },
    ],
  }));
  fs.writeFileSync(path.join(tmpDir, "config", "festival-nominations.json"), JSON.stringify({ announcements: [] }));
  fs.writeFileSync(path.join(tmpDir, "config", "screenplay-catalog.json"), JSON.stringify({
    worldwide: { "1917": 2019 },
    oscars: {},
  }));

  const idx = createScreenplayIndex({ rootDir: tmpDir, dataDir: path.join(tmpDir, "data") });
  const archive = { title: "Festival Gem", mediaType: "film", sourceId: "dailyscript" };
  ok(!idx.enrichItem(archive, null, true).matched && !idx.enrichItem({ ...archive, year: 2024 }, null, true).matched &&
    idx.enrichItem({ ...archive, year: 2025 }, null, true).matched, "Archive films need an exact year, not a sole title or neighbouring production");

  const festGem = idx.enrichItem({ title: "Festival Gem", year: 2025, mediaType: "film", tags: ["acclaimed", "awards", "festival"] });
  ok(festGem.tags.includes("screenplay-award"), "Festival Best Screenplay winner receives screenplay-award tag");
  ok(!festGem.tags.includes("acclaimed") && !festGem.tags.includes("awards") && !festGem.tags.includes("festival"), "Strips disallowed tags from films");
  ok(festGem.festivals.includes("Cannes"), "Records compact festival badge");

  const approachA = idx.enrichItem({ title: "Approach A Film", year: 2025, mediaType: "film" });
  ok(approachA.tags.length === 0 && approachA.festivals.includes("Cannes") && approachA.qualifies === true, "Approach A allows major festival selection into default list without adding a filter pill");

  const tvItem = idx.enrichItem({ title: "Severance", year: 2022, mediaType: "series", tags: ["box-office", "best-picture"] });
  ok(tvItem.tags.includes("acclaimed") && tvItem.tags.includes("best-series"), "TV series receives acclaimed and best-series tags");
  ok(!tvItem.tags.includes("box-office") && !tvItem.tags.includes("best-picture"), "Never applies box-office or best-picture to TV series");
  ok(tvItem.creators.includes("Dan Erickson") && tvItem.dop === "Jessica Lee Gagné", "Preserves TV creators and non-watchlist DoP");

  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// 9. ScriptSlug ?page=1 URL normalization
{
  const { normalizeScriptSlugUrl } = await import("../scripts/fetch-screenplays.mjs");
  ok(
    normalizeScriptSlugUrl("https://www.scriptslug.com/script/the-odyssey-2026") === "https://www.scriptslug.com/script/the-odyssey-2026?page=1",
    "Appends ?page=1 to www.scriptslug.com/script/... URLs"
  );
  ok(
    normalizeScriptSlugUrl("https://scriptslug.com/script/anora-2024") === "https://scriptslug.com/script/anora-2024?page=1",
    "Appends ?page=1 to bare scriptslug.com/script/... URLs"
  );
  ok(
    normalizeScriptSlugUrl("https://www.scriptslug.com/script/the-odyssey-2026?page=1") === "https://www.scriptslug.com/script/the-odyssey-2026?page=1",
    "Idempotent when ?page=1 is already present"
  );
  ok(
    normalizeScriptSlugUrl("https://www.scriptslug.com/script/the-odyssey-2026?page=5") === "https://www.scriptslug.com/script/the-odyssey-2026?page=5",
    "Preserves existing page query parameter without duplicating"
  );
  ok(
    normalizeScriptSlugUrl("https://assets.scriptslug.com/live/pdf/scripts/the-odyssey-2026.pdf") === "https://assets.scriptslug.com/live/pdf/scripts/the-odyssey-2026.pdf",
    "Leaves direct assets.scriptslug.com .pdf URLs untouched"
  );
  ok(
    normalizeScriptSlugUrl("https://www.scriptslug.com/scripts/format/film") === "https://www.scriptslug.com/scripts/format/film",
    "Leaves non-/script/ ScriptSlug pages untouched"
  );
  ok(
    normalizeScriptSlugUrl("https://amazonmgmstudiosguilds.com/app/uploads/2026/08/I_Play_Rocky_Screenplay.pdf") === "https://amazonmgmstudiosguilds.com/app/uploads/2026/08/I_Play_Rocky_Screenplay.pdf",
    "Leaves non-ScriptSlug domains untouched"
  );
}

// Archive bylines identify the film, independently of the draft date and title.
{
  const base = "https://www.dailyscript.com/movie.html";
  const source = { id: "dailyscript" };
  const input = '<p><a href="scripts/Flight.pdf">Flight</a>&nbsp;by John Gatins&nbsp;2012<br>December 2011 draft <a href="http://www.imdb.com/title/tt1907668/">imdb</a></p>' +
    '<p><a href="scripts/CONAN-2-2010-LOBEL-DRAFT.pdf">Conan</a> by Andrew Lobel 2011<br>2010 draft <a href="http://imdb.com/Title?0816462">imdb</a></p>' +
    '<p><a href="scripts/Unknown.pdf">Unknown</a><br>1995 draft</p>';
  const hits = dedupePdfItems(extractPdfCandidatesFromHtml(input, source, base));
  ok(hits.some(x => x.title === "Flight" && x.year === 2012 && x.imdbId === "tt1907668"), "Preserve the release year and IMDb ID through PDF deduplication");
  ok(hits.some(x => x.title === "Conan" && x.year === 2011 && x.imdbId === "tt0816462"), "Use the archive year before the draft filename");
  ok(hits.some(x => x.title === "Unknown" && !x.year && !x.imdbId), "Do not borrow a neighbouring ID or draft year");
  const { enrichMissingWithTmdb } = await import("../scripts/lib/screenplay-enrich.mjs");
  const item = { title: "Frankenstein", year: 1994, mediaType: "film", imdbId: "tt0109836" };
  const fetchImpl = async url => ({ ok: true, json: async () => url.includes("/search/")
    ? { results: [{ id: 3034, release_date: "1974-12-15" }, { id: 3036, release_date: "1994-11-04" }] }
    : { id: 3036, imdb_id: "tt0072431", poster_path: "/wrong.jpg" } });
  await enrichMissingWithTmdb([item], { apiKey: "mock", fetchImpl });
  ok(!item.tmdbId && !item.posterPath, "Do not mix credits when the IMDb ID conflicts");
  const film = { ...item };
  await enrichMissingWithTmdb([film], { apiKey: "mock", fetchImpl: async url => url.includes("/movie/3036?")
    ? { ok: true, json: async () => ({ id: 3036, imdb_id: film.imdbId, poster_path: "/correct.jpg" }) } : fetchImpl(url) });
  ok(film.tmdbId === 3036 && film.posterPath.endsWith("/correct.jpg"), "Use the matching release instead of the first search hit");
}

// Rebuild persisted cards without conflating remakes or losing any reading URLs.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dop-sp-editions-"));
  try {
    const file = path.join(dir, "screenplays.json");
    const daily = "https://www.dailyscript.com/scripts/";
    const marvel = "https://www.studiobinder.com/blog/the-avengers-script-screenplay-pdf-download/";
    const badBoys = { title: "Bad Boys", mediaType: "film", primaryUrl: daily + "bad_boys.pdf", linkType: "pdf" };
    fs.writeFileSync(file, JSON.stringify({ items: [
      { ...badBoys, year: 1995, imdbId: "tt0112442", dop: "Howard Atherton", tags: ["box-office"] },
      { ...badBoys, year: 1983, dop: "Bruce Surtees", tags: ["watchlist-dop"] },
      { title: "The Avengers", year: 2012, mediaType: "film", imdbId: "tt0848228", primaryUrl: daily + "Avengers.html",
        director: "Joss Whedon", posterPath: "/marvel.jpg", alternateLinks: [{ url: marvel, label: "StudioBinder" }] },
      { title: "Frankenstein", year: 1994, mediaType: "film", imdbId: "tt0072431", primaryUrl: daily + "Frankenstein+(1994).txt",
        posterPath: "/wrong.jpg", director: "Mel Brooks", tmdbId: 3034 },
      { title: "Frankenstein", year: 2025, mediaType: "film", primaryUrl: "https://example.org/Frankenstein+(1994).txt", dop: "Dan Laustsen" }
    ] }));
    const publish = () => {
      execFileSync(process.execPath, [path.join(ROOT, "scripts/screenplay-catalog.mjs"), dir]);
      return JSON.parse(fs.readFileSync(file, "utf8")).items;
    };
    const items = publish();
    const byUrl = url => items.find(x => x.primaryUrl === url);
    const merged = byUrl(badBoys.primaryUrl);
    ok(items.filter(x => x.primaryUrl === badBoys.primaryUrl).length === 1 && merged.year === 1995 &&
      merged.dop === "Howard Atherton" && merged.tags.includes("box-office"), "Merge duplicate PDF with the right credits and tags");
    const older = byUrl(daily + "Avengers.html");
    ok(older.year === 1998 && older.director === "Jeremiah S. Chechik" && !older.alternateLinks.length &&
      byUrl(marvel).year === 2012 && byUrl(marvel).posterPath === "/marvel.jpg", "Separate the two Avengers scripts");
    const corrected = byUrl(daily + "Frankenstein+(1994).txt");
    ok(corrected.dop === "Roger Pratt" && !corrected.posterPath && !corrected.tmdbId &&
      byUrl("https://example.org/Frankenstein+(1994).txt").dop === "Dan Laustsen", "Replace only the mismatched archive edition");
    assert.deepEqual(publish(), items, "Repeated builds must retain exactly the same cards");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// A Daily Script byline linked to the poem, not a script for the 2007 film.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dop-sp-links-"));
  try {
    const file = path.join(dir, "screenplays.json");
    const script = "https://www.dailyscript.com/scripts/example.html";
    const pdf = "https://example.org/draft.pdf";
    fs.writeFileSync(file, JSON.stringify({ items: [
      { title: "Beowulf", year: 2007, primaryUrl: "http://en.wikipedia.org/wiki/Beowulf", sourceName: "Daily Script" },
      { title: "Example Script", primaryUrl: script, sourceName: "Daily Script",
        alternateLinks: [{ url: "https://fr.wikipedia.org/wiki/Exemple" }, { url: pdf }] },
    ] }));
    execFileSync(process.execPath, [path.join(ROOT, "scripts/screenplay-catalog.mjs"), dir]);
    const { items, meta } = JSON.parse(fs.readFileSync(file, "utf8"));
    ok(!items.some(x => x.primaryUrl === "http://en.wikipedia.org/wiki/Beowulf"), "Exclude encyclopedia links from imported script cards");
    const kept = items.find(x => x.primaryUrl === script);
    ok(kept?.alternateLinks.length === 1 && kept.alternateLinks[0].url === pdf, "Keep the archive script and its PDF, excluding Wikipedia mirrors");
    ok(meta.total === items.length, "Catalogue counts match published scripts");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// 11. Phase 2: AWARD_PRESTIGE_RANK, Cloudflare R2 (@aws-sdk/client-s3) Archiver & Read Link Fallback
{
  const { getAwardPrestigeRank, compareAwardsByPrestige, resolveReadUrl } = await import("../scripts/lib/screenplay-enrich.mjs");
  const { getR2Config, normalizeAccountId, buildR2ObjectKey, probeR2Connection, archiveScreenplaysToR2, formatR2Summary, MAX_PDF_BYTES } = await import("../scripts/lib/r2-archive.mjs");

  // Prestige hierarchy: Films (Oscars #1 > BAFTA > Cannes > Venice > Berlinale > WGA > ASC > Camerimage > BSC > Golden Globes)
  ok(getAwardPrestigeRank("Academy Awards", "film") === 1, "Oscars ranks #1 for films");
  ok(getAwardPrestigeRank("BAFTA Film Awards", "film") === 2, "BAFTA ranks #2 for films");
  ok(getAwardPrestigeRank("Cannes", "film") === 3, "Cannes ranks #3 for films");
  ok(getAwardPrestigeRank("Venice", "film") === 4, "Venice ranks #4 for films");
  ok(getAwardPrestigeRank("WGA Awards", "film") < getAwardPrestigeRank("ASC Awards", "film"), "WGA ranks above ASC for films");
  ok(getAwardPrestigeRank("ASC Awards", "film") < getAwardPrestigeRank("Camerimage", "film"), "ASC ranks above Camerimage");
  ok(getAwardPrestigeRank("Camerimage", "film") < getAwardPrestigeRank("BSC Awards", "film"), "Camerimage ranks above BSC");
  ok(
    compareAwardsByPrestige({ award: "Academy Awards", status: "nominee" }, { award: "BAFTA", status: "winner" }, "film") < 0,
    "Academy Awards strictly outranks BAFTA"
  );
  ok(
    compareAwardsByPrestige({ award: "Academy Awards", status: "winner" }, { award: "Academy Awards", status: "nominee" }, "film") < 0,
    "Winner strictly outranks nominee within same award tier"
  );

  // Prestige hierarchy: TV Series (Emmy #1 > BAFTA TV > WGA TV)
  ok(getAwardPrestigeRank("Emmy Awards", "series") === 1, "Emmys rank #1 for TV series");
  ok(getAwardPrestigeRank("BAFTA TV Craft", "series") === 2, "BAFTA TV ranks #2 for TV series");
  ok(getAwardPrestigeRank("WGA Awards", "series") === 3, "WGA TV ranks #3 for TV series");

  // Read URL fallback
  ok(
    resolveReadUrl({ originalPdfUrl: "https://studio.example/fyc.pdf", originalStatus: "expired", r2Url: "https://scripts.example.com/screenplays/films/2026/2026-test.pdf" }) === "https://scripts.example.com/screenplays/films/2026/2026-test.pdf",
    "resolveReadUrl switches to r2Url when originalStatus is expired"
  );
  ok(
    resolveReadUrl({ originalPdfUrl: "https://www.scriptslug.com/script/the-odyssey-2026", originalStatus: "live", r2Url: "https://scripts.example.com/x.pdf" }) === "https://www.scriptslug.com/script/the-odyssey-2026?page=1",
    "resolveReadUrl keeps live ScriptSlug URL with ?page=1"
  );
  ok(
    resolveReadUrl({ originalPdfUrl: "https://studio.example/dead.pdf", originalStatus: "blocked", alternatePdfUrls: [{ url: "https://www.scriptslug.com/script/anora-2024", pdfStatus: "live" }] }) === "https://www.scriptslug.com/script/anora-2024?page=1",
    "resolveReadUrl falls back to live mirror when original is blocked and r2Url is absent"
  );

  // Env var trimming & normalization
  ok(normalizeAccountId("  https://acc123.r2.cloudflarestorage.com/  ") === "acc123", "Strips https:// and .r2.cloudflarestorage.com from R2_ACCOUNT_ID");
  const messyCfg = getR2Config({
    R2_ACCOUNT_ID: "  https://acc123.r2.cloudflarestorage.com/bucket ",
    R2_ACCESS_KEY_ID: "  AKIA_TEST \n",
    R2_SECRET_ACCESS_KEY: "  SECRET_TEST  ",
    R2_BUCKET_NAME: " gazette-scripts ",
    R2_PUBLIC_BASE_URL: " https://scripts.example.com/// ",
  });
  ok(
    messyCfg.configured &&
      messyCfg.accountId === "acc123" &&
      messyCfg.endpoint === "https://acc123.r2.cloudflarestorage.com" &&
      messyCfg.accessKeyId === "AKIA_TEST" &&
      messyCfg.secretAccessKey === "SECRET_TEST" &&
      messyCfg.bucketName === "gazette-scripts" &&
      messyCfg.publicBaseUrl === "https://scripts.example.com",
    "Trims whitespace and normalizes all R2_* env vars cleanly"
  );

  // R2 object key layout
  const fk = buildR2ObjectKey({ mediaType: "film", year: 2026, title: "I Play Rocky", draftInfo: "FYC" }, "screenplays");
  ok(fk.key === "screenplays/films/2026/2026-i-play-rocky-fyc.pdf", `Film R2 key matches layout (${fk.key})`);
  const sk = buildR2ObjectKey({ mediaType: "series", year: 2026, title: "A Knight of the Seven Kingdoms", episodeLabel: "S01E05 · In the Name of the Mother" }, "screenplays");
  ok(sk.key === "screenplays/series/2026/2026-a-knight-of-the-seven-kingdoms-s01e05-in-the-name-of-the-mother.pdf", `TV Series R2 key matches layout (${sk.key})`);

  // Graceful skip when R2 env vars are absent
  const missingCfg = getR2Config({ R2_ACCOUNT_ID: "acc123" });
  ok(!missingCfg.configured && missingCfg.missing.includes("R2_ACCESS_KEY_ID") && missingCfg.missing.includes("R2_PUBLIC_BASE_URL"), "Reports exact missing R2 env var names");
  const skipLogs = [];
  const skipRes = await archiveScreenplaysToR2([{ title: "Test", isFyc: true, originalPdfUrl: "https://wbawards.com/a.pdf", pdfStatus: "live" }], { env: {}, logger: (m) => skipLogs.push(m) });
  ok(skipRes.r2Configured === false && skipRes.skipped === true && skipRes.uploaded === 0 && skipRes.eligible === 1, "Gracefully skips R2 archival when secrets are absent");
  ok(skipLogs.join("\n").includes("r2Configured       : false"), "Explicitly logs r2Configured: false in summary");

  // Mock @aws-sdk/client-s3 SDK
  const sentCommands = [];
  let clientInitConfig = null;
  let failNextPutWith = null;
  class MockPutObjectCommand { constructor(input) { this.type = "PutObject"; this.input = input; } }
  class MockHeadObjectCommand { constructor(input) { this.type = "HeadObject"; this.input = input; } }
  class MockDeleteObjectCommand { constructor(input) { this.type = "DeleteObject"; this.input = input; } }
  class MockS3Client {
    constructor(opts) { clientInitConfig = opts; }
    async send(cmd) {
      sentCommands.push(cmd);
      if (cmd.type === "PutObject" && failNextPutWith) {
        const err = failNextPutWith;
        failNextPutWith = null;
        throw err;
      }
      if (cmd.type === "HeadObject") return { $metadata: { httpStatusCode: 200 }, ContentLength: 48 };
      if (cmd.type === "DeleteObject") return { $metadata: { httpStatusCode: 204 } };
      return { $metadata: { httpStatusCode: 200 } };
    }
  }
  const mockSdk = {
    S3Client: MockS3Client,
    PutObjectCommand: MockPutObjectCommand,
    HeadObjectCommand: MockHeadObjectCommand,
    DeleteObjectCommand: MockDeleteObjectCommand,
  };

  const r2Env = {
    R2_ACCOUNT_ID: "acc123",
    R2_ACCESS_KEY_ID: "AKIA_TEST",
    R2_SECRET_ACCESS_KEY: "SECRET_TEST",
    R2_BUCKET_NAME: "gazette-scripts",
    R2_PUBLIC_BASE_URL: "https://scripts.example.com/",
  };

  // --test-r2 probe (PutObject -> HeadObject -> DeleteObject)
  const probeOk = await probeR2Connection({ env: r2Env, sdk: mockSdk, logger: () => {} });
  ok(
    probeOk.ok === true &&
      clientInitConfig.region === "auto" &&
      clientInitConfig.endpoint === "https://acc123.r2.cloudflarestorage.com" &&
      clientInitConfig.forcePathStyle === true &&
      sentCommands.map((c) => c.type).join(",") === "PutObject,HeadObject,DeleteObject" &&
      sentCommands[0].input.Key === "_probe/healthcheck.pdf",
    "probeR2Connection runs PutObject -> HeadObject -> DeleteObject with region=auto and forcePathStyle=true"
  );

  // --test-r2 probe explicit S3 error reporting
  failNextPutWith = Object.assign(new Error("The AWS Access Key Id you provided does not exist."), { Code: "InvalidAccessKeyId", $metadata: { httpStatusCode: 403 } });
  const probeErr = await probeR2Connection({ env: r2Env, sdk: mockSdk, logger: () => {} });
  ok(probeErr.ok === false && probeErr.stage === "PutObject" && probeErr.error.code === "InvalidAccessKeyId" && probeErr.error.httpStatus === 403, "probeR2Connection surfaces exact S3 error code and HTTP status");

  // Full archival pass: realistic headers + Referer, %PDF- check, 50MB cap, 8flix login skip, idempotency, S3 PUT error reporting
  const samplePdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "ascii");
  const downloadHeadersSeen = [];
  const mockR2Fetch = async (url, opts = {}) => {
    downloadHeadersSeen.push({ url, headers: opts.headers || {} });
    if (url.includes("good.pdf")) return { ok: true, status: 200, headers: new Headers({ "content-length": String(samplePdf.length) }), arrayBuffer: async () => samplePdf };
    if (url.includes("html.pdf")) return { ok: true, status: 200, headers: new Headers({ "content-length": "25" }), arrayBuffer: async () => Buffer.from("<html>Login wall</html>") };
    if (url.includes("huge.pdf")) return { ok: true, status: 200, headers: new Headers({ "content-length": String(MAX_PDF_BYTES + 10) }), body: { cancel: async () => {} } };
    if (url.includes("forbid.pdf")) return { ok: false, status: 403, headers: new Headers() };
    return { ok: false, status: 404, headers: new Headers() };
  };
  sentCommands.length = 0;
  const r2Items = [
    { title: "Already Archived", year: 2026, mediaType: "film", isFyc: true, originalPdfUrl: "https://wbawards.com/good.pdf", pdfStatus: "live", r2Key: "screenplays/films/2026/existing.pdf", r2Url: "https://scripts.example.com/screenplays/films/2026/existing.pdf" },
    { title: "Valid Script", year: 2026, mediaType: "film", draftInfo: "FYC", originalPdfUrl: "https://cdn.studio.example/good.pdf", sourceUrl: "https://studio.example/fyc-page", pdfStatus: "live" },
    { title: "HTML Trap", year: 2026, mediaType: "film", isFyc: true, originalPdfUrl: "https://wbawards.com/html.pdf", pdfStatus: "live" },
    { title: "Huge Script", year: 2026, mediaType: "film", isFyc: true, originalPdfUrl: "https://wbawards.com/huge.pdf", pdfStatus: "live" },
    { title: "Blocked Studio", year: 2026, mediaType: "film", isFyc: true, originalPdfUrl: "https://wbawards.com/forbid.pdf", pdfStatus: "live" },
    { title: "Login Wall", year: 2026, mediaType: "film", isFyc: true, primaryUrl: "https://8flix.com/assets/scripts/login.pdf", linkType: "pdf", pdfStatus: "live" },
  ];
  const r2Run = await archiveScreenplaysToR2(r2Items, { env: r2Env, sdk: mockSdk, fetchImpl: mockR2Fetch, nowDate: new Date("2026-12-30T12:00:00Z"), logger: () => {} });
  ok(
    r2Run.r2Configured === true &&
      r2Run.eligible === 4 &&
      r2Run.alreadyArchived === 1 &&
      r2Run.uploaded === 1 &&
      r2Run.skippedLoginWalled === 1 &&
      r2Run.downloadFailed === 1 &&
      r2Run.notPdfRejected === 2 &&
      r2Run.r2PutFailed === 0 &&
      sentCommands.length === 1,
    `R2 archiver uploads 1 valid FYC PDF, skips 1 existing & 1 login-walled, rejects HTML + >50MB, logs 1 download failure (${JSON.stringify(r2Run)}, puts=${sentCommands.length})`
  );
  const validDownload = downloadHeadersSeen.find((d) => d.url.includes("good.pdf"));
  ok(validDownload?.headers?.Referer === "https://studio.example/fyc-page" && /Mozilla\/5\.0/.test(validDownload?.headers?.["User-Agent"] || ""), "Sends realistic browser User-Agent and originating Referer on PDF downloads");
  ok(sentCommands[0].input.ContentType === "application/pdf" && sentCommands[0].input.ContentDisposition === 'inline; filename="2026-valid-script-fyc.pdf"', "Sets ContentType and inline ContentDisposition on PutObjectCommand");
  ok(r2Items[1].r2Url === "https://scripts.example.com/screenplays/films/2026/2026-valid-script-fyc.pdf" && r2Items[1].r2Bytes === samplePdf.length && /^[a-f0-9]{64}$/.test(r2Items[1].r2Sha256), "Persists r2Url, r2Bytes, and r2Sha256 on uploaded item");
  ok(formatR2Summary(r2Run).includes("downloadFailureSamples:") && formatR2Summary(r2Run).includes("[403]"), "Summary includes explicit downloadFailureSamples with HTTP status");

  // Upload limit & idempotent resume across runs (FYC items)
  const catalogue = ["First", "Second"].map((title) => ({
    title, isFyc: true, primaryUrl: "https://wbawards.com/" + title + "/good.pdf", linkType: "pdf", pdfStatus: "live",
  }));
  const archive = () => archiveScreenplaysToR2(catalogue, { env: r2Env, sdk: mockSdk, archiveLimit: 1, fetchImpl: mockR2Fetch, logger: () => {} });
  sentCommands.length = 0;
  await archive();
  ok(sentCommands.length === 1 && catalogue[0].r2Key && !catalogue[1].r2Key, "Apply the upload limit once to final catalogue FYC PDFs");
  const resumed = await archive();
  ok(sentCommands.length === 2 && resumed.alreadyArchived === 1 && catalogue[1].r2Key, "Resume at the next FYC PDF without uploading the first again");
}

// 12. Strict FYC-Only R2 Archiving, isFycScreenplay(), Oscar-first ordering & concurrency slot reservation
{
  const { isFycScreenplay, archiveScreenplaysToR2, archivePdfToR2, formatR2Summary, getR2Config } = await import("../scripts/lib/r2-archive.mjs");
  const { parseCliArgs } = await import("../scripts/fetch-screenplays.mjs");

  // 12a. isFycScreenplay classifier & config defaults
  ok(isFycScreenplay({ originalPdfUrl: "https://amazonmgmstudiosguilds.com/app/uploads/2026/08/Crime-101-Script.pdf" }), "Detects studio guilds domain as FYC");
  ok(isFycScreenplay({ originalPdfUrl: "https://focusfeaturesguilds.com/elsinore/screenplay/Elsinore.pdf" }), "Detects focusfeaturesguilds.com as FYC");
  ok(isFycScreenplay({ originalPdfUrl: "https://a24awards.com/scripts/test.pdf" }), "Detects a24awards.com as FYC");
  ok(isFycScreenplay({ sourceName: "The Playlist", primaryUrl: "https://s3.documentcloud.org/documents/1/x.pdf" }), "Detects The Playlist roundup as FYC");
  ok(isFycScreenplay({ sourceName: "SimplyScripts", primaryUrl: "https://example.com/a.pdf" }), "Detects SimplyScripts as FYC");
  ok(isFycScreenplay({ sourceName: "Deadline", primaryUrl: "https://example.com/a.pdf" }), "Detects Deadline as FYC");
  ok(isFycScreenplay({ draftInfo: "FYC Shooting Script", primaryUrl: "https://example.com/a.pdf" }), "Detects FYC draftInfo label");
  ok(isFycScreenplay({ isFyc: true, primaryUrl: "https://example.com/a.pdf" }), "Honors explicit isFyc: true");
  ok(!isFycScreenplay({ title: "Pulp Fiction", year: 1994, sourceName: "Script Slug", primaryUrl: "https://assets.scriptslug.com/live/pdf/scripts/pulp-fiction-1994.pdf" }), "Returns false for standard ScriptSlug archive");
  ok(!isFycScreenplay({ title: "Chinatown", year: 1974, sourceName: "Daily Script", primaryUrl: "https://www.dailyscript.com/scripts/chinatown.pdf" }), "Returns false for standard Daily Script archive");
  ok(getR2Config({}).archiveLimit === 200, "Default R2_ARCHIVE_LIMIT is 200 for FYC-only policy");
  const parsedCli = parseCliArgs(["--archive-limit", "150"]);
  ok(parsedCli.archiveLimit === 150 && !("fycOnly" in parsedCli), "parseCliArgs parses --archive-limit and has no dead fycOnly toggle");

  // 12b. Strict FYC-only: zero fetch or PutObject calls for non-FYC items even with high archiveLimit, while non-FYC records stay intact
  const samplePdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "ascii");
  const uploadOrder = [];
  const fetchedUrls = [];
  class MockPutObjectCommand { constructor(input) { this.type = "PutObject"; this.input = input; } }
  class MockS3Client {
    async send(cmd) {
      uploadOrder.push(cmd.input.Key);
      return { $metadata: { httpStatusCode: 200 } };
    }
  }
  const mockSdk = { S3Client: MockS3Client, PutObjectCommand: MockPutObjectCommand };
  const mockFetch = async (url) => {
    fetchedUrls.push(String(url));
    return {
      ok: true,
      status: 200,
      headers: new Headers({ "content-length": String(samplePdf.length) }),
      arrayBuffer: async () => samplePdf,
    };
  };
  const r2Env = {
    R2_ACCOUNT_ID: "acc123",
    R2_ACCESS_KEY_ID: "AKIA_TEST",
    R2_SECRET_ACCESS_KEY: "SECRET_TEST",
    R2_BUCKET_NAME: "gazette-scripts",
    R2_PUBLIC_BASE_URL: "https://scripts.example.com",
  };

  // Direct archivePdfToR2 hard-gate on non-FYC
  const directSkip = await archivePdfToR2(
    { title: "Archive Direct", year: 2024, sourceName: "Script Slug", primaryUrl: "https://assets.scriptslug.com/live/pdf/scripts/direct.pdf", linkType: "pdf" },
    getR2Config(r2Env),
    { client: new MockS3Client(), sdk: mockSdk, fetchImpl: mockFetch }
  );
  ok(directSkip.status === "skipped-non-fyc" && fetchedUrls.length === 0 && uploadOrder.length === 0, "archivePdfToR2 hard-gates non-FYC items before any fetch or S3 PUT");

  const mixedItems = [
    { title: "Archive Classic A", year: 2024, mediaType: "film", sourceName: "Script Slug", primaryUrl: "https://assets.scriptslug.com/live/pdf/scripts/a.pdf", linkType: "pdf", pdfStatus: "live" },
    { title: "Archive Classic B", year: 2023, mediaType: "film", sourceName: "Script Slug", primaryUrl: "https://assets.scriptslug.com/live/pdf/scripts/b.pdf", linkType: "pdf", pdfStatus: "live", r2Key: "screenplays/films/2023/preserved.pdf", r2Url: "https://scripts.example.com/screenplays/films/2023/preserved.pdf" },
    { title: "Archive Classic C", year: 2022, mediaType: "film", sourceName: "Daily Script", primaryUrl: "https://www.dailyscript.com/scripts/c.pdf", linkType: "pdf", pdfStatus: "live" },
    { title: "FYC Existing", year: 2026, mediaType: "film", draftInfo: "FYC", originalPdfUrl: "https://wbawards.com/existing.pdf", pdfStatus: "live", r2Key: "screenplays/films/2026/2026-fyc-existing-fyc.pdf", r2Url: "https://scripts.example.com/screenplays/films/2026/2026-fyc-existing-fyc.pdf" },
    { title: "FYC One", year: 2026, mediaType: "film", draftInfo: "FYC", originalPdfUrl: "https://amazonmgmstudiosguilds.com/one.pdf", pdfStatus: "live" },
    { title: "FYC Two", year: 2026, mediaType: "film", draftInfo: "FYC", originalPdfUrl: "https://focusfeaturesguilds.com/two.pdf", pdfStatus: "live", screenplayAwards: [{ award: "Academy Awards", status: "winner" }] },
    { title: "FYC Three", year: 2026, mediaType: "film", sourceName: "The Playlist", originalPdfUrl: "https://s3.documentcloud.org/three.pdf", pdfStatus: "live" },
    { title: "FYC Four", year: 2025, mediaType: "film", sourceName: "Deadline", originalPdfUrl: "https://s3.documentcloud.org/four.pdf", pdfStatus: "live" },
  ];

  const runFycOnly = await archiveScreenplaysToR2(mixedItems, {
    env: r2Env,
    sdk: mockSdk,
    fetchImpl: mockFetch,
    archiveLimit: 200,
    concurrency: 1,
    perHostDelayMs: 0,
    logger: () => {},
  });

  ok(
    runFycOnly.fyc.uploaded === 4 &&
      runFycOnly.fyc.alreadyOnR2 === 1 &&
      runFycOnly.nonFycSkipped === 3 &&
      uploadOrder.length === 4 &&
      fetchedUrls.every((u) => !u.includes("scriptslug.com") && !u.includes("dailyscript.com")),
    `Archives all 4 unarchived FYC items, skips 1 existing FYC, and makes zero fetch/PUT calls for 3 non-FYC items (${JSON.stringify({ fyc: runFycOnly.fyc, nonFycSkipped: runFycOnly.nonFycSkipped, fetched: fetchedUrls.length })})`
  );
  ok(
    uploadOrder[0].includes("fyc-two") && uploadOrder[3].includes("fyc-four"),
    `Uploads FYC items in newest-year + Oscar-first order (${uploadOrder.join(" -> ")})`
  );
  ok(
    mixedItems.length === 8 &&
      mixedItems[0].isFyc === false && !mixedItems[0].r2Url && mixedItems[0].primaryUrl.includes("scriptslug.com") &&
      mixedItems[1].r2Key === "screenplays/films/2023/preserved.pdf" &&
      mixedItems[2].isFyc === false && !mixedItems[2].r2Url,
    "Non-FYC items remain intact in screenplays data with source links untouched and pre-existing r2* preserved"
  );
  const summaryText = formatR2Summary(runFycOnly);
  ok(
    summaryText.includes("Non-FYC skipped (policy: FYC-only): 3") &&
      summaryText.includes("FYC R2 coverage    : 5 / 5 archived"),
    "Summary reports Non-FYC skipped (policy: FYC-only) and FYC R2 coverage"
  );

  // 12c. Concurrency slot reservation, per-host pacing, and failed download slot-freeing (FYC items)
  const fycScripts = (n) => Array.from({ length: n }, (_, i) => ({
    title: "Queue " + i, originalPdfUrl: "https://wbawards.com/fyc-" + i + ".pdf", isFyc: true,
  }));
  const opts = { env: r2Env, sdk: mockSdk, fetchImpl: mockFetch, logger: () => {}, perHostDelayMs: 0 };
  const starts = [];
  const paced = await archiveScreenplaysToR2(fycScripts(3), {
    ...opts, archiveLimit: 3, perHostDelayMs: 30,
    fetchImpl: async (u) => { starts.push(Date.now()); return mockFetch(u); },
  });
  ok(paced.uploaded === 3 && starts[2] - starts[0] >= 55, "three FYC downloads on one host observe two pacing intervals");
  const before = uploadOrder.length;
  const capped = await archiveScreenplaysToR2(fycScripts(10), {
    ...opts, archiveLimit: 4,
  });
  ok(capped.fyc.uploaded === 4 && capped.fyc.skippedByLimit === 6 && uploadOrder.length - before === 4,
    "concurrent FYC PUTs respect archiveLimit and count only attempted items: " + JSON.stringify(capped.fyc));
  let attempts = 0;
  const fallback = await archiveScreenplaysToR2(fycScripts(6), {
    ...opts, archiveLimit: 2,
    fetchImpl: async (u) => ++attempts === 1 ? { ok: false, status: 403 } : mockFetch(u),
  });
  ok(attempts === 3 && fallback.downloadFailed === 1 && fallback.uploaded === 2 && fallback.fyc.skippedByLimit === 3,
    "failed FYC downloads free a slot for the next screenplay without exceeding the cap");
}

console.log(`PASS: ${passed} screenplays tests`);
