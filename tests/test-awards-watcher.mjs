// Offline unit tests for the Unified Official Awards & Festivals Watcher, 3-Stage Data Model, and UI:
// 1. Official press-room URL matching & seenPressUrls deduplication (0 Gemini calls when unchanged)
// 2. Layer 1 deterministic parser on 99th Oscars press release extracts all 20 Cinematography shortlisted films
//    with stage="shortlist", filmYear=2026, ceremonyYear=2027, and sourceUrl (0 Gemini calls)
// 3. Multi-award support (BAFTA longlist, ASC nominees, BSC, Camerimage, festival prizes) + 3-stage promotion
//    (shortlist -> nominated -> winners) retaining prior shortlists underneath
// 4. Shortlist/longlist entries are strictly excluded from Most Nominated for Cinematography 2026
// 5. Anti-hallucination gate + unverified DoP stays null/absent + Telegram alert + UI shortlist rendering
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  loadAwardsSources,
  discoverOfficialAnnouncementUrls,
  parseOscarsPressRelease,
  normalizeAnnouncement,
  mergeWatchedAnnouncement,
  enrichAwardEntries,
  sendAwardsTelegramAlert,
  runWatchAwards,
} from "../scripts/watch-awards.mjs";
import { buildAnnouncedEditions } from "../scripts/lib/festival-nominations.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
}

const OSCARS_99_FILMS = [
  "All of a Sudden",
  "The Bride!",
  "Digger",
  "Disclosure Day",
  "Dune: Part Three",
  "Fatherland",
  "Fjord",
  "The Further Mis-Adventures of Cliff Booth",
  "La Bola Negra",
  "The Odyssey",
  "Paper Tiger",
  "Primetime",
  "Project Hail Mary",
  "Queen at Sea",
  "Rose",
  "Werwulf",
  "Wild Horse Nine",
  "Wildwood",
  "You Can See Everything",
  "Your Mother Your Mother Your Mother",
];

// =========================================================================
// 1. Unified Registry (config/awards-sources.json) & Zero-API URL Discovery
// =========================================================================
{
  const sources = loadAwardsSources(ROOT);
  ok(sources.length >= 25, `config/awards-sources.json loads ${sources.length} tracked awards & festivals`);
  for (const id of ["oscars", "asc", "bafta", "bafta-tv-craft", "bsc", "camerimage", "cesar", "efa", "spirit", "gotham", "bifa", "asian-film-awards", "golden-horse", "critics-choice", "emmys", "cannes", "venice", "berlin", "sundance", "locarno", "san-sebastian", "toronto", "rotterdam", "series-mania", "canneseries"]) {
    ok(sources.some((s) => s.id === id), `Registry includes ${id}`);
  }
  // Respect owner's Dec 28 rule: removed festivals must NOT be in awards-sources.json
  for (const removed of ["warsaw", "mar-del-plata", "satellite", "astra", "red-sea"]) {
    ok(!sources.some((s) => s.id === removed), `Registry does not re-add removed event ${removed}`);
  }

  const oscarsSrc = sources.find((s) => s.id === "oscars");
  const mockListingHtml = `
    <html><body>
      <a href="/news/99th-oscarsr-shortlists-12-award-categories-announced">99th Oscars Shortlists</a>
      <a href="/news/academy-museum-gala-photos">Museum Gala</a>
      <a href="/news/99th-oscars-nominations-announced">99th Oscars Nominations</a>
    </body></html>
  `;
  const mockFetch = async () => ({ ok: true, status: 200, url: "https://press.oscars.org/news", text: async () => mockListingHtml });

  const found1 = await discoverOfficialAnnouncementUrls(oscarsSrc, { fetchImpl: mockFetch, seenPressUrls: new Set() });
  ok(found1.length === 2, `URL matcher picks 2 Oscars announcements and skips unrelated gala link (got ${found1.length})`);
  ok(found1[0].includes("99th-oscarsr-shortlists-12-award-categories-announced"), "Discovered exact 99th Oscars shortlist URL");

  // Second pass with seenPressUrls populated -> 0 new URLs
  const seen = new Set(found1);
  const found2 = await discoverOfficialAnnouncementUrls(oscarsSrc, { fetchImpl: mockFetch, seenPressUrls: seen });
  ok(found2.length === 0, "seenPressUrls deduplicates already-processed announcement URLs");
}

// =========================================================================
// 2. Layer 1 Deterministic Parser on 99th Oscars Press Release (0 Gemini calls)
// =========================================================================
{
  const url = "https://press.oscars.org/news/99th-oscarsr-shortlists-12-award-categories-announced";
  const html = `
    <html><body>
      <h1>99th Oscars® Shortlists in 12 Award Categories Announced</h1>
      <p>December 15, 2026 — Los Angeles, CA</p>
      <h2>CASTING</h2>
      <p>Some Casting Film</p>
      <h2>CINEMATOGRAPHY</h2>
      <p>Twenty films will advance in the Cinematography category for the 99th Academy Awards. Members of the Cinematographers Branch vote to determine the shortlist.</p>
      ${OSCARS_99_FILMS.map((t) => `<p>“${t}”</p>`).join("\n")}
      <h2>DOCUMENTARY FEATURE FILM</h2>
      <p>Fifteen films will advance...</p>
    </body></html>
  `;
  const parsed = parseOscarsPressRelease(html, url);
  ok(parsed && parsed.hasAnnouncement === true, "parseOscarsPressRelease() detects 99th Oscars shortlist");
  ok(parsed.stage === "shortlist", "Stage is 'shortlist'");
  ok(parsed.ceremonyYear === 2027 && parsed.filmYear === 2026, "filmYear=2026 and ceremonyYear=2027");
  ok(parsed.announcedAt === "2026-12-15", "announcedAt parsed as 2026-12-15");
  ok(parsed.categories.length === 1 && parsed.categories[0].camera === true, "Extracts Best Cinematography with camera=true");
  const extractedTitles = parsed.categories[0].nominees.map((n) => n.film);
  ok(extractedTitles.length === 20, `Extracts all 20 Cinematography shortlisted films (got ${extractedTitles.length})`);
  for (const title of OSCARS_99_FILMS) {
    ok(extractedTitles.includes(title), `99th Oscars shortlist includes "${title}"`);
  }

  // Also verify live config/festival-nominations.json contains all 20 with filmYear=2026 & ceremonyYear=2027
  const liveConf = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "festival-nominations.json"), "utf8"));
  const osc27 = liveConf.announcements.find((a) => a.id === "oscars" && Number(a.year) === 2027);
  ok(Boolean(osc27) && osc27.stage === "shortlist" && osc27.filmYear === 2026 && osc27.ceremonyYear === 2027, "config/festival-nominations.json has 99th Oscars 2027 shortlist with filmYear=2026 & ceremonyYear=2027");
  const liveCam = osc27.categories.find((c) => c.camera);
  ok(liveCam && liveCam.nominees.length === 20, "config/festival-nominations.json has all 20 Cinematography shortlisted films");
}

// =========================================================================
// 3. Multi-Award Support (BAFTA longlist, ASC nominees, BSC, Camerimage) & 3-Stage Merge
// =========================================================================
{
  const sources = loadAwardsSources(ROOT);
  const bafta = sources.find((s) => s.id === "bafta");
  const asc = sources.find((s) => s.id === "asc");
  const bsc = sources.find((s) => s.id === "bsc");
  const cam = sources.find((s) => s.id === "camerimage");

  const baftaAnn = normalizeAnnouncement(bafta, {
    hasAnnouncement: true,
    stage: "longlist",
    ceremonyYear: 2027,
    filmYear: 2026,
    announcedAt: "2027-01-09",
    categories: [{ name: "Cinematography", camera: true, nominees: [{ film: "Werwulf" }, { film: "Fatherland" }] }],
  }, "https://www.bafta.org/longlist-2027", "2027-01-09", "BAFTA 2027 Longlist: Werwulf, Fatherland");
  ok(baftaAnn && baftaAnn.stage === "longlist" && baftaAnn.filmYear === 2026, "BAFTA longlist normalizes with stage='longlist' & filmYear=2026");

  const ascAnn = normalizeAnnouncement(asc, {
    hasAnnouncement: true,
    stage: "nominated",
    ceremonyYear: 2027,
    filmYear: 2026,
    announcedAt: "2027-01-12",
    categories: [{ name: "Theatrical Feature Film", camera: true, nominees: [{ film: "Werwulf", cinematographer: "Jarin Blaschke" }] }],
  }, "https://theasc.com/41st-asc-awards-nominees", "2027-01-12", "41st ASC Awards: Werwulf - Jarin Blaschke");
  ok(ascAnn && ascAnn.stage === "nominated" && ascAnn.categories[0].nominees[0].cinematographer === "Jarin Blaschke", "ASC nominees normalize cleanly");

  const bscAnn = normalizeAnnouncement(bsc, {
    hasAnnouncement: true,
    stage: "nominated",
    ceremonyYear: 2027,
    filmYear: 2026,
    announcedAt: "2027-01-18",
    categories: [{ name: "Best Cinematography in a Theatrical Feature Film", camera: true, nominees: [{ film: "Fatherland", cinematographer: "Łukasz Żal" }] }],
  }, "https://bscine.com/awards-2027", "2027-01-18", "BSC Awards: Fatherland - Łukasz Żal");
  ok(bscAnn && bscAnn.stage === "nominated", "BSC nominees normalize cleanly");

  const camAnn = normalizeAnnouncement(cam, {
    hasAnnouncement: true,
    stage: "winners",
    ceremonyYear: 2026,
    filmYear: 2026,
    announcedAt: "2026-11-21",
    categories: [{ name: "Main Competition (Golden Frog)", camera: true, nominees: [{ film: "Fatherland", cinematographer: "Łukasz Żal", winner: true }] }],
  }, "https://camerimage.pl/en/winners-2026", "2026-11-21", "Golden Frog Winner: Fatherland - Łukasz Żal");
  ok(camAnn && camAnn.stage === "winners" && camAnn.categories[0].nominees[0].winner === true, "Camerimage winners normalize cleanly");

  // 3-Stage progression: shortlist -> nominated -> winners preserves shortlist underneath and never downgrades
  const conf = { announcements: [] };
  ok(mergeWatchedAnnouncement(conf, baftaAnn), "Insert BAFTA longlist");
  const baftaNoms = {
    ...baftaAnn,
    stage: "nominated",
    announcedAt: "2027-01-27",
    source: "https://www.bafta.org/nominations-2027",
    categories: [{ name: "Cinematography", camera: true, nominees: [{ film: "Werwulf", cinematographer: "Jarin Blaschke" }] }],
  };
  ok(mergeWatchedAnnouncement(conf, baftaNoms), "Upgrade BAFTA longlist -> nominated");
  ok(conf.announcements[0].stage === "nominated" && Array.isArray(conf.announcements[0].shortlists) && conf.announcements[0].shortlists.length === 1, "Retains prior longlist inside shortlists[] when promoted to nominated");
  ok(!mergeWatchedAnnouncement(conf, baftaAnn), "Refuses to downgrade nominated -> longlist");

  const baftaWin = {
    ...baftaNoms,
    stage: "winners",
    announcedAt: "2027-02-21",
    source: "https://www.bafta.org/winners-2027",
    categories: [{ name: "Cinematography", camera: true, nominees: [{ film: "Werwulf", cinematographer: "Jarin Blaschke", winner: true }] }],
  };
  ok(mergeWatchedAnnouncement(conf, baftaWin), "Upgrade BAFTA nominated -> winners");
  ok(conf.announcements[0].stage === "winners" && conf.announcements[0].shortlists.length === 1, "Retains shortlists[] even after promotion to winners");
  ok(!mergeWatchedAnnouncement(conf, baftaNoms), "Refuses to downgrade winners -> nominated");
}

// =========================================================================
// 4. Shortlist / Longlist Strictly Excluded from Most Nominated 2026
// =========================================================================
{
  const homeSrc = fs.readFileSync(path.join(ROOT, "js", "home.js"), "utf8");
  ok(/if\(!\/\^\(nominees\|nominated\)\$\/\.test\(c\.stage\)/.test(homeSrc), "js/home.js contendersOf() strictly excludes shortlist & longlist from official nomination counts");

  const festReg = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "festivals.json"), "utf8"));
  const liveConf = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "festival-nominations.json"), "utf8"));
  const built = buildAnnouncedEditions([liveConf.announcements.find((a) => a.id === "oscars" && a.year === 2027)], festReg, new Date("2026-12-29T00:00:00Z"));
  ok(built.length === 1 && built[0].nominationStage === "shortlist" && built[0].cats[0].stage === "shortlist", "Built 99th Oscars edition preserves stage='shortlist' so Most Nominated never counts it");
}

// =========================================================================
// 5. Anti-Hallucination Gate, Unverified DoP Stays Null/Absent, Telegram & UI
// =========================================================================
{
  const sources = loadAwardsSources(ROOT);
  const oscars = sources.find((s) => s.id === "oscars");
  const pageText = "99th Oscars Shortlist Cinematography: Werwulf, Fatherland.";
  const cleaned = normalizeAnnouncement(oscars, {
    hasAnnouncement: true,
    stage: "shortlist",
    ceremonyYear: 2027,
    filmYear: 2026,
    announcedAt: "2026-12-15",
    categories: [{
      name: "Best Cinematography",
      camera: true,
      nominees: [
        { film: "Werwulf", cinematographer: "Hallucinated DoP" },
        { film: "Invented Movie Not In Text", cinematographer: "Fake Person" },
      ],
    }],
  }, "https://press.oscars.org/news/test", "2026-12-15", pageText);
  ok(cleaned && cleaned.categories[0].nominees.length === 1 && cleaned.categories[0].nominees[0].film === "Werwulf", "Anti-hallucination gate drops invented film not in source text");
  ok(!cleaned.categories[0].nominees[0].cinematographer, "Anti-hallucination gate strips unverified DoP not in source text");

  // Enrichment leaves unverified DoP absent when neither local metadata nor TMDB has it
  await enrichAwardEntries(cleaned, { filmMeta: {}, existingAnnouncements: [], tmdbToken: "" });
  ok(!cleaned.categories[0].nominees[0].cinematographer, "Unverified DoP remains unset (no guessing)");

  // Telegram alert formatting
  let tgPayload = null;
  const tgRes = await sendAwardsTelegramAlert([cleaned], {
    token: "fake-token",
    chatId: "12345",
    fetchImpl: async (u, init) => {
      tgPayload = { u, body: JSON.parse(init.body) };
      return { ok: true, status: 200 };
    },
  });
  ok(tgRes.sent && tgPayload.body.text.includes("99th Academy Awards") && tgPayload.body.text.includes("Shortlist"), "sendAwardsTelegramAlert() sends concise HTML alert with award, stage, and official URL");

  // UI renders stage badge, announcement date, and clickable official source link
  const festUiSrc = fs.readFileSync(path.join(ROOT, "js", "festivals.js"), "utf8");
  ok(festUiSrc.includes("Official source ↗") && festUiSrc.includes("Announced "), "js/festivals.js renders announcement date and Official source link on detail view");

  // End-to-end offline runWatchAwards() with Layer 1 deterministic parser makes 0 Gemini calls and caches seenPressUrls
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dop-aw-test-"));
  fs.mkdirSync(path.join(tmpDir, "config"), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, "data"), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, "config", "awards-sources.json"), JSON.stringify({
    version: 1,
    sources: [oscars],
  }), "utf8");
  fs.writeFileSync(path.join(tmpDir, "config", "festival-nominations.json"), JSON.stringify({ version: 1, announcements: [] }), "utf8");

  const pressUrl = "https://press.oscars.org/news/99th-oscarsr-shortlists-12-award-categories-announced";
  const pressHtml = `<html><body><h1>99th Oscars Shortlists</h1><p>December 15, 2026</p><h2>CINEMATOGRAPHY</h2>${OSCARS_99_FILMS.map((t) => `<p>${t}</p>`).join("")}<h2>SOUND</h2><p>Sound Film</p></body></html>`;
  let geminiCalls = 0;
  const mockFetchE2E = async (u) => {
    if (String(u).includes("shortlists-12")) return { ok: true, status: 200, url: pressUrl, text: async () => pressHtml };
    return { ok: true, status: 200, url: "https://press.oscars.org/news", text: async () => `<a href="${pressUrl}">Shortlists</a>` };
  };
  const r1 = await runWatchAwards({
    root: tmpDir,
    dataDir: path.join(tmpDir, "data"),
    fetchImpl: mockFetchE2E,
    geminiFn: async () => { geminiCalls++; return { ok: true, data: { hasAnnouncement: false } }; },
    now: Date.parse("2026-12-29T12:00:00Z"),
  });
  ok(r1.changed && r1.added.length === 1 && geminiCalls === 0, "E2E runWatchAwards() ingests 99th Oscars 20-film shortlist deterministically with 0 Gemini calls");

  const r2 = await runWatchAwards({
    root: tmpDir,
    dataDir: path.join(tmpDir, "data"),
    fetchImpl: mockFetchE2E,
    geminiFn: async () => { geminiCalls++; return { ok: true, data: { hasAnnouncement: false } }; },
    now: Date.parse("2026-12-29T13:00:00Z"),
  });
  ok(!r2.changed && geminiCalls === 0, "Second E2E run hits seenPressUrls cache with 0 changes and 0 Gemini calls");

  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`PASS: ${passed} awards watcher tests`);
