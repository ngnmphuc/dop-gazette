#!/usr/bin/env node
// Offline unit tests for the Specs (#specs) Phase 1 backend data pipeline.
// Covers: canonical catalog, alias normalization, standalone lighting, verified images + fallback metadata,
// anti-hallucination guards, cohort-isolated stats, Watchlist DoP signature kits, and Gemini cache reuse.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  loadCraftCatalog,
  matchCameras,
  matchLenses,
  matchLensFilters,
  normalizeAspectRatio,
  matchNegatives,
  allLightingItems,
} from "../scripts/lib/craft-catalog.mjs";
import { resolveCraftImages, buildFallbackVisual } from "../scripts/fetch-craft-images.mjs";
import {
  sanitizeExtractedFilm,
  sanitizeLightingDiscovery,
  extractCraftSpecs,
} from "../scripts/extract-craft-specs.mjs";
import { enrichCraftProfiles } from "../scripts/enrich-craft-profiles.mjs";
import { buildCraftIndex } from "../scripts/build-craft-index.mjs";
import { resetGeminiState } from "../scripts/lib/gemini.mjs";

let passed = 0;
let failed = 0;

function ok(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error("FAIL:", msg);
  }
}

const ROOT = process.cwd();
const catalog = loadCraftCatalog(ROOT);

// 1. Canonical Catalog structure
{
  ok(catalog.cameras.length >= 35, `cameras count >= 35 (got ${catalog.cameras.length})`);
  ok(catalog.lenses.length >= 35, `lenses count >= 35 (got ${catalog.lenses.length})`);
  ok(catalog.lensFilters.length >= 10, `lensFilters count >= 10 (got ${catalog.lensFilters.length})`);
  ok(catalog.aspectRatios.length === 11, `aspectRatios count === 11 (got ${catalog.aspectRatios.length})`);
  ok(catalog.negatives.length >= 10, `negatives count >= 10 (got ${catalog.negatives.length})`);
  ok(catalog.lightingSubcategories.length === 9, `lightingSubcategories === 9 (got ${catalog.lightingSubcategories.length})`);
  const expectedSubs = [
    "led-hard", "led-soft", "non-led", "stage", "light-control",
    "frames-rags", "gels", "dimming-control", "grip-rigging",
  ];
  ok(
    expectedSubs.every((id) => catalog.lightingSubcategories.some((s) => s.id === id) && (catalog.lighting[id] || []).length > 0),
    "all 9 canonical lighting subcategories exist and are populated"
  );
  ok(allLightingItems(catalog).length >= 100, `standalone lighting library >= 100 items (got ${allLightingItems(catalog).length})`);
}

// 2. Alias Normalization (no splitting, no Spherical/Anamorphic/Vintage merging)
{
  ok(normalizeAspectRatio("2.35:1", catalog) === "2-39", "2.35:1 normalizes to 2-39");
  ok(normalizeAspectRatio("2.40 : 1", catalog) === "2-39", "2.40 : 1 normalizes to 2-39");
  ok(normalizeAspectRatio("2.39:1", catalog) === "2-39", "2.39:1 normalizes to 2-39");
  ok(normalizeAspectRatio("1.85:1", catalog) === "1-85", "1.85:1 normalizes to 1-85");
  ok(normalizeAspectRatio("1.43:1 / 2.20:1", catalog) === "variable", "multi-ratio normalizes to variable");

  const cookeS4 = matchLenses("Shot on Cooke S4/i primes", catalog);
  const cookeAnam = matchLenses("Shot on Cooke Anamorphic/i lenses", catalog);
  const cookeVintage = matchLenses("Shot on Cooke Speed Panchro vintage glass", catalog);
  ok(cookeS4.length === 1 && cookeS4[0] === "cooke-s4i", "Cooke S4/i maps exclusively to cooke-s4i");
  ok(cookeAnam.length === 1 && cookeAnam[0] === "cooke-anamorphic-i", "Cooke Anamorphic/i never merges with Cooke S4/i");
  ok(cookeVintage.length === 1 && cookeVintage[0] === "cooke-speed-panchro", "Cooke Speed Panchro stays separated as Vintage");

  const miniLf = matchCameras("Shot on ARRI ALEXA Mini LF", catalog);
  ok(miniLf.length === 1 && miniLf[0] === "arri-alexa-mini-lf", "ARRI ALEXA Mini LF does not also match ALEXA Mini or Classic");

  const negs = matchNegatives("Kodak Vision3 500T 5219 and Eastman Double-X 5222", catalog);
  ok(negs.includes("kodak-5219") && negs.includes("kodak-5222"), "matches Kodak 5219 and 5222 negatives");

  const filts = matchLensFilters("1/4 Black Pro-Mist with Rota-Pola", catalog);
  ok(filts.includes("black-pro-mist") && filts.includes("circular-polarizer"), "matches Black Pro-Mist and Rota-Pola filters");
}

// 3. Anti-Hallucination Guards
{
  const rejectedNoUrl = sanitizeExtractedFilm(
    { filmTitle: "Test Film", cameras: ["ARRI ALEXA 35"] },
    { catalog, sourceUrl: "" }
  );
  ok(rejectedNoUrl === null, "sanitizeExtractedFilm rejects records without valid sourceUrl");

  const sanitized = sanitizeExtractedFilm(
    {
      filmTitle: "The Brutalist",
      year: 2024,
      dop: "Lol Crawley",
      cameras: ["VistaVision", "Invented Fake Camera 9000"],
      lenses: ["Cooke Speed Panchro"],
      aspectRatio: "2.35:1",
      whyChosen: [
        {
          pillar: "cameras",
          itemId: "vistavision-35mm",
          quote: "VistaVision gave us the architectural scale and negative grain we wanted.",
          sourceUrl: "https://example.com/interview",
        },
        {
          pillar: "lighting",
          itemId: "arri-m18",
          quote: "We bounced an M18 into unbleached muslin for the interior scene.",
          sourceUrl: "https://example.com/interview",
        },
      ],
    },
    { catalog, sourceUrl: "https://example.com/interview", sourceName: "ASC" }
  );
  ok(sanitized !== null, "sanitizeExtractedFilm accepts valid sourced record");
  ok(sanitized.cameras.length === 1 && sanitized.cameras[0] === "vistavision-35mm", "drops invented camera IDs and keeps canonical IDs");
  ok(sanitized.aspectRatio === "2-39", "normalizes extracted 2.35:1 to 2-39");
  ok(sanitized.whyChosen.length === 1 && sanitized.whyChosen[0].pillar === "cameras", "strips lighting pillar from film whyChosen quotes");

  const badDisc = sanitizeLightingDiscovery(
    { name: "Test Light", brand: "BrandX", subcategory: "led-hard" },
    { catalog, sourceUrl: "" }
  );
  ok(badDisc === null, "sanitizeLightingDiscovery rejects entries without sourceUrl");

  const dupDisc = sanitizeLightingDiscovery(
    { name: "Aputure STORM XT52", brand: "Aputure", subcategory: "led-hard" },
    { catalog, sourceUrl: "https://cined.com/storm-xt52" }
  );
  ok(dupDisc === null, "sanitizeLightingDiscovery rejects lighting gear already in canonical catalog");

  const goodDisc = sanitizeLightingDiscovery(
    {
      name: "STORM 4000X Prototype",
      brand: "Aputure",
      subcategory: "led-hard",
      releaseYear: 2026,
      specs: { powerW: "4000W" },
      highlights: ["High-output BLAIR engine point source"],
    },
    { catalog, sourceUrl: "https://cined.com/aputure-storm-4000x", sourceName: "CineD", fallbackImageUrl: "https://cined.com/img/4000x.jpg" }
  );
  ok(goodDisc !== null && goodDisc.autoDiscovered === true && goodDisc.isNew === true, "sanitizeLightingDiscovery accepts valid new gear with sourceUrl");
}

// 4. End-to-end offline workspace: Build Craft Index, Cohort Isolation, Watchlist DoP Signature, Standalone Lighting, Images, and Gemini Cache Reuse
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "craft-specs-test-"));
  const dataDir = path.join(tmp, "data");
  const feedDir = path.join(dataDir, "feed");
  fs.mkdirSync(feedDir, { recursive: true });
  fs.mkdirSync(path.join(tmp, "config"), { recursive: true });

  // Copy canonical catalog & add a manual override
  fs.copyFileSync(path.join(ROOT, "config", "craft-catalog.json"), path.join(tmp, "config", "craft-catalog.json"));
  fs.writeFileSync(
    path.join(tmp, "config", "craft-image-overrides.json"),
    JSON.stringify({ "cameras:arri-alexa-35": "https://cdn.example.com/override-alexa35.jpg" }) + "\n"
  );

  // Watchlist with diacritics (Łukasz Żal)
  fs.writeFileSync(
    path.join(dataDir, "watchlist.json"),
    JSON.stringify({ dops: [{ name: "Łukasz Żal" }, { name: "Roger Deakins" }] }) + "\n"
  );

  // Seed films:
  // - 3 films by Łukasz Żal (2026 current_season + 2 older watchlist_acclaimed) -> isSignature === true
  // - 1 old film by Roger Deakins (2017, watchlist_acclaimed) -> must NOT pollute 2026 currentYear stats!
  fs.writeFileSync(
    path.join(dataDir, "festivals.json"),
    JSON.stringify({
      films: [
        {
          t: "Fatherland",
          y: 2026,
          imdb: "tt37304295",
          dop: "Lukasz Zal",
          kit: "ARRI ALEXA 35, Cooke Anamorphic/i",
          ar: "2.35:1",
          festivals: ["Cannes Film Festival"],
          awards: ["Oscars"],
          backdropPath: "/fatherland-still.jpg",
        },
        {
          t: "The Zone of Interest",
          y: 2023,
          imdb: "tt7160372",
          dop: "Łukasz Żal",
          kit: "Sony VENICE, Leitz Thalia",
          ar: "1.78:1",
          festivals: ["Cannes"],
          awards: ["Oscars", "BAFTA"],
          backdropPath: "/zone-still.jpg",
        },
        {
          t: "Cold War",
          y: 2018,
          imdb: "tt6543652",
          dop: "Łukasz Żal",
          kit: "ARRI ALEXA XT, Cooke S4/i",
          ar: "1.37:1",
          festivals: ["Cannes"],
          awards: ["Oscars", "ASC"],
          backdropPath: "/coldwar-still.jpg",
        },
        {
          t: "Blade Runner 2049",
          y: 2017,
          imdb: "tt1856101",
          dop: "Roger Deakins",
          kit: "ARRI ALEXA XT, ARRI Master Prime",
          ar: "2.39:1",
          awards: ["Oscars", "ASC", "BAFTA"],
          backdropPath: "/br2049-still.jpg",
        },
      ],
    }) + "\n"
  );

  // Seed a newly discovered lighting item
  fs.writeFileSync(
    path.join(dataDir, "lighting-discovered.json"),
    JSON.stringify({
      version: 1,
      items: [
        {
          id: "aputure-storm-4000x",
          name: "Aputure STORM 4000X",
          brand: "Aputure",
          subcategory: "led-hard",
          releaseYear: 2026,
          specs: { powerW: 4000 },
          highlights: ["New BLAIR engine fixture"],
          imageUrl: "https://cined.com/img/storm-4000x.jpg",
          sourceUrl: "https://cined.com/storm-4000x",
          sourceName: "CineD",
          autoDiscovered: true,
          isNew: true,
        },
      ],
    }) + "\n"
  );

  // Build index (first pass)
  const idx = buildCraftIndex({ root: tmp, dataDir, currentYear: 2026 });
  ok(
    fs.existsSync(path.join(dataDir, "craft-catalog.json")),
    "build-craft-index emits the catalog artifact consumed by the Specs loader"
  );
  ok(
    /build-craft-index\.mjs/.test(fs.readFileSync(path.join(ROOT, "scripts", "publish.sh"), "utf8")) &&
      /craft-profiles\.json/.test(fs.readFileSync(path.join(ROOT, "scripts", "publish.sh"), "utf8")) &&
      /craft-images\.json/.test(fs.readFileSync(path.join(ROOT, "scripts", "publish.sh"), "utf8")),
    "publish includes the craft index and fallback profile/image artifacts"
  );

  // Cohort isolation check
  ok(
    idx.craftStatsOut.slices.currentYear.sampleSize.totalFilmsInSlice === 1 &&
    idx.craftStatsOut.slices.currentYear.sampleSize.filmsWithData === 1,
    "currentYear slice isolates 2026 current_season films from older watchlist_acclaimed films"
  );
  ok(
    idx.craftStatsOut.slices.allTime.sampleSize.filmsWithData === 4,
    "allTime slice includes all 4 films with data"
  );
  ok(
    idx.craftStatsOut.slices.awards.oscars.sampleSize.filmsWithData === 4 &&
    idx.craftStatsOut.slices.festivals.cannes.sampleSize.filmsWithData === 3,
    "awards (Oscars) and festivals (Cannes) slices have accurate sampleSize counts"
  );

  // Watchlist DoP signature kit check (diacritics preserved!)
  const zal = idx.dopCraftStatsOut.dops["Łukasz Żal"];
  const deakins = idx.dopCraftStatsOut.dops["Roger Deakins"];
  ok(zal && zal.filmCount === 3 && zal.isSignature === true, "Łukasz Żal matched with diacritics and isSignature === true (filmCount >= 3)");
  ok(deakins && deakins.filmCount === 1 && deakins.isSignature === false, "Roger Deakins has filmCount === 1 and isSignature === false");

  // Standalone Lighting check: 0 film links
  ok(idx.lightingLibraryOut.standalone === true, "lighting-library.json is marked standalone");
  ok(idx.lightingLibraryOut.subcategories.length === 9, "lighting-library.json contains all 9 subcategories");
  ok(idx.lightingLibraryOut.newCount === 1, "lighting-library.json flags auto-discovered gear with isNew: true");
  ok(
    Object.keys(idx.craftLinksOut.byItem).every((k) => !k.startsWith("lighting:")),
    "craft-links.json has ZERO lighting film links"
  );

  // Verified Image Resolution check (override + TMDB backdrop + mocked Wikimedia + og_image + fallback metadata)
  const mockWikiFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      query: {
        pages: {
          1: {
            index: 1,
            title: "File:ARRI ALEXA Mini LF.jpg",
            imageinfo: [
              {
                mime: "image/jpeg",
                width: 1200,
                height: 800,
                thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/alexa-mini-lf.jpg",
                descriptionurl: "https://commons.wikimedia.org/wiki/File:ARRI_ALEXA_Mini_LF.jpg",
                extmetadata: {
                  LicenseShortName: { value: "CC BY-SA 4.0" },
                  Artist: { value: "CinemaPhotographer" },
                },
              },
            ],
          },
        },
      },
    }),
  });

  const imgs = await resolveCraftImages({ root: tmp, dataDir, fetchImpl: mockWikiFetch, limit: 3 });
  ok(imgs.items["cameras:arri-alexa-35"]?.source === "override", "manual override wins for cameras:arri-alexa-35");
  ok(imgs.items["cameras:arri-alexa-mini-lf"]?.source === "wikimedia", "Wikimedia Commons lookup resolves cameras:arri-alexa-mini-lf");
  ok(
    imgs.items["aspectRatios:2-39"]?.source === "tmdb_backdrop" &&
    imgs.items["aspectRatios:2-39"]?.thumbUrl.includes("/fatherland-still.jpg"),
    "aspectRatios:2-39 uses verified TMDB backdropPath still"
  );
  ok(imgs.items["lighting:aputure-storm-4000x"]?.source === "og_image", "discovered lighting item uses og:image");
  ok(
    imgs.items["lighting:gel-full-cto"]?.source === "fallback" &&
    imgs.items["lighting:gel-full-cto"]?.swatchHex === "#e57f2d" &&
    imgs.items["lighting:gel-full-cto"]?.diagramType === "gel-swatch",
    "gels use deterministic swatchHex visual fallback metadata"
  );

  // Gemini Cache Reuse check (2nd run = 0 API calls!)
  fs.writeFileSync(
    path.join(feedDir, "latest.json"),
    JSON.stringify({
      items: [
        {
          u: "https://theasc.com/articles/test-interview",
          s: "American Cinematographer",
          t: "Inside the Cinematography of Test Film",
          lane: "main_craft",
          summary: "Shot on ARRI ALEXA 35 with Cooke S4/i primes in 2.39:1. ".repeat(12),
        },
      ],
    }) + "\n"
  );

  resetGeminiState();
  let extractApiCalls = 0;
  const mockExtractFetch = async () => {
    extractApiCalls++;
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () =>
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      films: [
                        {
                          filmTitle: "Test Film",
                          year: 2026,
                          dop: "Łukasz Żal",
                          cameras: ["ARRI ALEXA 35"],
                          lenses: ["Cooke S4/i"],
                          aspectRatio: "2.39:1",
                          whyChosen: [
                            {
                              pillar: "cameras",
                              itemId: "arri-alexa-35",
                              quote: "The ALEXA 35 latitude let us hold exterior windows effortlessly.",
                              sourceName: "American Cinematographer",
                              sourceUrl: "https://theasc.com/articles/test-interview",
                            },
                          ],
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
    };
  };

  const r1 = await extractCraftSpecs({ root: tmp, dataDir, limit: 5, apiKey: "test-key", fetchImpl: mockExtractFetch, paceMs: 0, quiet: true });
  const r2 = await extractCraftSpecs({ root: tmp, dataDir, limit: 5, apiKey: "test-key", fetchImpl: mockExtractFetch, paceMs: 0, quiet: true });
  ok(r1.geminiCalls === 1 && extractApiCalls === 1, "extractCraftSpecs calls Gemini once on first run");
  ok(r2.geminiCalls === 0 && extractApiCalls === 1, "extractCraftSpecs 2nd run makes 0 Gemini API calls (cached)");

  // Profile enrichment cache reuse check (2nd run on enriched batch skips already-enriched items)
  resetGeminiState();
  let profileApiCalls = 0;
  const mockProfileFetch = async (_url, init) => {
    profileApiCalls++;
    const body = JSON.parse(init.body);
    const text = body.contents[0].parts[0].text;
    const keys = [...text.matchAll(/"key":\s*"([^"]+)"/g)].map((m) => m[1]);
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () =>
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      profiles: keys.map((k) => ({
                        key: k,
                        summary: "Concise verified technical summary for cinematographers preparing a package.",
                        character: "Smooth highlight roll-off with natural skin tone rendition.",
                        useCases: ["Narrative features", "Low-light interiors"],
                        setNotes: "Pair with standard PL/LPL matte box and wireless FIZ.",
                      })),
                    }),
                  },
                ],
              },
            },
          ],
        }),
    };
  };

  const p1 = await enrichCraftProfiles({ root: tmp, dataDir, limit: 1, batchSize: 2, apiKey: "test-key", fetchImpl: mockProfileFetch, paceMs: 0, quiet: true });
  ok(p1.stats.geminiCalls === 1 && p1.stats.newlyEnriched === 2, "enrichCraftProfiles enriches 2 items in 1 craft-tier batch");
  const p2 = await enrichCraftProfiles({ root: tmp, dataDir, limit: 0, batchSize: 2, apiKey: "test-key", fetchImpl: mockProfileFetch, paceMs: 0, quiet: true });
  ok(p2.stats.geminiCalls === 0 && p2.stats.totalEnriched === 2, "enrichCraftProfiles preserves existing profiles without re-querying");

  // Cleanup temp dir
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`test-craft-specs: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
