// Offline unit tests for the Screenplays & Teleplays pipeline (0 Gemini API calls):
// 1. Extracts film & TV series script entries cleanly without inventing URLs
// 2. Handles The Script Lab as login-required / page link (never faking direct PDF) and falls back when FYC PDF is expired
// 3. Accurate tagging across all 5 qualification criteria (screenplay-award, festival, awards, watchlist-dop, box-office)
//    for both films and TV series, rejecting unqualified filler
// 4. Deduplicates & merges multiple sources into primaryUrl + alternateLinks[]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  extractScriptLinksFromHtml,
  discoverFromGazetteFeed,
  checkLinkStatus,
  buildGazetteLookup,
  qualifyAndEnrichEntry,
  dedupeAndMergeScreenplays,
  runFetchScreenplays,
} from "../scripts/fetch-screenplays.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
}

// =========================================================================
// 1. Config & Multi-Source Extraction (Films + TV Series, Zero Fabricated URLs)
// =========================================================================
{
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "screenplay-sources.json"), "utf8"));
  ok(Array.isArray(cfg.sources) && cfg.sources.length >= 12, `config/screenplay-sources.json has ${cfg.sources.length} sources`);
  for (const id of ["theplaylist-fyc-2026", "deadline-screenplays", "scriptslug", "8flix", "imsdb", "thescriptlab", "cinephiliabeyond", "dailyscript", "studiobinder", "bbc-writersroom", "tvwriting"]) {
    ok(cfg.sources.some((s) => s.id === id), `Registry includes ${id}`);
  }
  const scriptLab = cfg.sources.find((s) => s.id === "thescriptlab");
  ok(scriptLab.accessType === "login-required" && scriptLab.linkType === "page", "The Script Lab is marked login-required / page only");

  const roundupHtml = `
    <html><body>
      <p><a href="https://studios.example.com/fyc/2026/werwulf-fyc.pdf">Werwulf (2026) FYC Screenplay</a> written by Robert Eggers.</p>
      <p><a href="https://8flix.com/assets/teleplays/severance-s01e01-pilot.pdf">Severance S01E01 Pilot Teleplay</a> written by Dan Erickson.</p>
      <p><a href="https://8flix.com/tv-show-bibles/stranger-things-series-bible.pdf">Stranger Things Series Bible</a></p>
      <p><a href="https://theplaylist.net/about">About</a></p>
    </body></html>
  `;
  const roundupSrc = cfg.sources.find((s) => s.id === "theplaylist-fyc-2026");
  const got = extractScriptLinksFromHtml(roundupHtml, roundupSrc, "https://theplaylist.net/2026-movie-screenplays-read-download-20261229/");
  ok(got.length === 3, `Extracted 3 script entries and ignored navigation link (got ${got.length})`);
  const film = got.find((x) => x.title === "Werwulf");
  const tvPilot = got.find((x) => x.title.includes("Severance"));
  const bible = got.find((x) => x.episodeLabel === "Series Bible");
  ok(film && film.mediaType === "film" && film.linkType === "pdf" && film.primaryUrl === "https://studios.example.com/fyc/2026/werwulf-fyc.pdf", "Extracts exact film FYC PDF verbatim");
  ok(tvPilot && tvPilot.mediaType === "series" && tvPilot.episodeLabel === "S01E01 · Pilot" && tvPilot.scriptType === "Pilot", "Extracts TV series S01E01 Pilot cleanly");
  ok(bible && bible.mediaType === "series" && bible.scriptType === "Series Bible", "Extracts TV Series Bible cleanly");

  // Gazette feed discovery
  const feedDisc = discoverFromGazetteFeed([
    { t: "Read the Screenplay for 'Fatherland' Ahead of Oscars Voting", u: "https://deadline.com/2026/12/fatherland-screenplay-read-123/", s: "Deadline", p: "2026-12-20T00:00:00Z" },
    { t: "Box Office Weekend Report", u: "https://deadline.com/2026/12/box-office-123/", s: "Deadline", p: "2026-12-20T00:00:00Z" },
  ]);
  ok(feedDisc.length === 1 && feedDisc[0].title === "Fatherland", "Gazette feed discovery finds screenplay announcements and skips unrelated articles");
}

// =========================================================================
// 2. The Script Lab (login-required/page) & Expired FYC PDF Automatic Fallback
// =========================================================================
{
  const scriptLabSrc = { id: "thescriptlab", name: "The Script Lab", accessType: "login-required", linkType: "page", parser: "scriptlab", linkPriority: 6 };
  const slHtml = `<a href="https://thescriptlab.com/screenplay/werwulf-2026/">Werwulf (2026)</a>`;
  const slEntries = extractScriptLinksFromHtml(slHtml, scriptLabSrc, "https://thescriptlab.com/screenplays/");
  ok(slEntries.length === 1 && slEntries[0].accessType === "login-required" && slEntries[0].linkType === "page" && slEntries[0].status === "login-required", "The Script Lab entry marked login-required / page (never faking PDF)");

  // HEAD status check marks 404 FYC PDF as expired and 200 ScriptSlug as live
  const cache = {};
  const mockHead = async (u) => ({ ok: !u.includes("expired"), status: u.includes("expired") ? 404 : 200 });
  const stExp = await checkLinkStatus("https://studio.example.com/expired-fyc.pdf", { fetchImpl: mockHead, cache });
  const stLive = await checkLinkStatus("https://www.scriptslug.com/script/werwulf-2026", { fetchImpl: mockHead, cache });
  const stLab = await checkLinkStatus("https://thescriptlab.com/screenplay/werwulf-2026/", { fetchImpl: mockHead, cache });
  ok(stExp === "expired" && stLive === "live" && stLab === "login-required", "checkLinkStatus marks expired, live, and login-required accurately");

  // Merge expired FYC PDF + live ScriptSlug + IMSDb + The Script Lab -> live ScriptSlug promoted to primaryUrl
  const merged = dedupeAndMergeScreenplays([
    {
      title: "Werwulf", mediaType: "film", year: 2026, imdbId: "tt9990001",
      primaryUrl: "https://studio.example.com/expired-fyc.pdf", linkType: "pdf", status: "expired",
      sourceName: "The Playlist FYC", sourceUrl: "https://theplaylist.net/fyc", linkPriority: 1,
      tags: ["watchlist-dop"], writers: ["Robert Eggers"], screenplayAwards: [],
    },
    {
      title: "Werwulf", mediaType: "film", year: 2026, imdbId: "tt9990001",
      primaryUrl: "https://www.scriptslug.com/script/werwulf-2026", linkType: "page", status: "live",
      sourceName: "ScriptSlug", sourceUrl: "https://www.scriptslug.com/script/werwulf-2026", linkPriority: 2,
      tags: ["awards"], writers: ["Robert Eggers"], screenplayAwards: [],
    },
    {
      title: "Werwulf", mediaType: "film", year: 2026, imdbId: "tt9990001",
      primaryUrl: "https://thescriptlab.com/screenplay/werwulf-2026/", linkType: "page", accessType: "login-required", status: "login-required",
      sourceName: "The Script Lab", sourceUrl: "https://thescriptlab.com/screenplays/", linkPriority: 6,
      tags: ["awards"], writers: [], screenplayAwards: [],
    },
  ]);
  ok(merged.length === 1, "Deduplicates 3 sources for Werwulf into 1 record");
  ok(merged[0].primaryUrl === "https://www.scriptslug.com/script/werwulf-2026" && merged[0].status === "live", "Expired FYC PDF automatically falls back to live ScriptSlug archive");
  ok(merged[0].alternateLinks.length === 1 && merged[0].alternateLinks[0].label === "The Script Lab" && merged[0].alternateLinks[0].accessType === "login-required", "Preserves The Script Lab in alternateLinks[] while dropping expired PDF");
  ok(merged[0].tags.includes("watchlist-dop") && merged[0].tags.includes("awards"), "Merges qualification tags across sources");
}

// =========================================================================
// 3. Accurate Tagging Across All 5 Criteria (Films & TV Series) & Filler Rejection
// =========================================================================
{
  const lookup = buildGazetteLookup({
    watchlist: { names: [{ name: "Jarin Blaschke" }, { name: "Jessica Lee Gagné" }] },
    filmMeta: {
      films: [
        { t: "Werwulf", y: 2026, im: "tt9990001", dop: ["Jarin Blaschke"], dir: ["Robert Eggers"], gro: "$120M", img: "https://image.tmdb.org/t/p/w342/werwulf.jpg" },
      ],
    },
    festivals: {
      events: [
        {
          id: "cannes", name: "Cannes Film Festival", year: 2026, tier: "A",
          films: [{ t: "Werwulf" }],
          cats: [{ a: "Best Screenplay", n: [{ t: "Werwulf", w: 1 }] }],
        },
      ],
    },
    nominations: {
      announcements: [
        { id: "oscars", year: 2027, edition: "99th Academy Awards", categories: [{ name: "Best Cinematography", camera: true, nominees: [{ film: "Werwulf", cinematographer: "Jarin Blaschke" }] }] },
      ],
    },
    tv: {
      series: [
        { t: "Severance", y: 2022, im: "tt11280740", dop: ["Jessica Lee Gagné"], by: ["Dan Erickson"], gates: ["awards", "watchlist_dop", "acclaimed"], ir: 8.7 },
      ],
    },
  });

  const qFilm = await qualifyAndEnrichEntry({
    title: "Werwulf", mediaType: "film", year: 2026,
    primaryUrl: "https://www.scriptslug.com/script/werwulf-2026", linkType: "page", status: "live", sourceName: "ScriptSlug",
  }, lookup, { tmdbToken: "" });
  ok(Boolean(qFilm), "Werwulf qualifies");
  for (const tag of ["screenplay-award", "festival", "awards", "watchlist-dop", "box-office"]) {
    ok(qFilm.tags.includes(tag), `Werwulf receives tag '${tag}'`);
  }
  ok(qFilm.screenplayAwards.length === 1 && qFilm.screenplayAwards[0].won === true, "Werwulf records screenplayAwards with won=true");

  const qTv = await qualifyAndEnrichEntry({
    title: "Severance", mediaType: "series", year: 2022, episodeLabel: "S01E01 · Pilot",
    primaryUrl: "https://8flix.com/assets/teleplays/severance-s01e01-pilot.pdf", linkType: "pdf", status: "live", sourceName: "8FLiX",
  }, lookup, { tmdbToken: "" });
  ok(Boolean(qTv) && qTv.mediaType === "series" && qTv.dop === "Jessica Lee Gagné", "Severance TV series enriches Watchlist DoP");
  ok(qTv.tags.includes("awards") && qTv.tags.includes("watchlist-dop") && qTv.tags.includes("box-office"), "Severance receives awards, watchlist-dop, and box-office/acclaimed tags");

  // Unqualified random filler is rejected
  const qFiller = await qualifyAndEnrichEntry({
    title: "Obscure Unlisted Student Short 999", mediaType: "film", year: 2026,
    primaryUrl: "https://example.com/obscure.pdf", linkType: "pdf", status: "live", sourceName: "Random",
  }, lookup, { tmdbToken: "" });
  ok(qFiller === null, "Unqualified filler matching 0 criteria is rejected");
}

// =========================================================================
// 4. End-to-End Fault-Tolerant Offline Run (1 failing source never crashes run)
// =========================================================================
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dop-sp-test-"));
  fs.mkdirSync(path.join(tmpDir, "config"), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, "data"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "config", "screenplay-sources.json"), path.join(tmpDir, "config", "screenplay-sources.json"));
  fs.copyFileSync(path.join(ROOT, "data", "watchlist.json"), path.join(tmpDir, "data", "watchlist.json"));

  const out = await runFetchScreenplays({
    root: tmpDir,
    dataDir: path.join(tmpDir, "data"),
    fetchImpl: async () => { throw new Error("network_blocked"); },
    checkUrls: false,
    tmdbToken: "",
  });
  ok(out && out.items.length >= 15 && out.meta.films >= 10 && out.meta.series >= 5, `Fault-tolerant run succeeds despite unreachable sources (${out.meta.films} films, ${out.meta.series} TV series)`);
  ok(fs.existsSync(path.join(tmpDir, "data", "screenplays.json")), "Writes data/screenplays.json cleanly");
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`PASS: ${passed} screenplays tests`);
