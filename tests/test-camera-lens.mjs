// Regression coverage for Cinemateca technical Camera field and scene-scope notes.
import assert from "node:assert/strict";
import { parseCameraEntries, parseCinematecaTechnicalFields, isFilmNegativeFormat, isUsableGearValue, isCameraBodyGear, normalizeGearLists, reparseCachedGearRecord, hasUnseenPriorityFilm, pageIdentityMatches, cinematecaMovieUrl, cinematecaMovieUrlCandidates, resolveCinematecaFilmPage, shouldSkipDailyInterval, preserveCachedRecordOnFailure, cinematographyPriorityIds, splitCameraLens, stripSceneQualifiers } from "../scripts/enrich-camera-lens.mjs";

assert.equal(isUsableGearValue("ARRI Alexa 65"), true);
assert.equal(isUsableGearValue("Panavision Primo Lenses"), true);
assert.equal(isUsableGearValue("initial-scale=1"), false, "responsive viewport attributes are never gear");
assert.equal(isUsableGearValue("width=device-width, initial-scale=1"), false, "page metadata is never gear");
assert.equal(isUsableGearValue("font-size: var(--body-size)"), false, "CSS fragments are never gear");
assert.equal(isUsableGearValue("Sennheiser Lenses"), false, "audio equipment is not camera or lens gear");
assert.equal(isUsableGearValue("ARRI Alexa 35"), true);
assert.equal(isUsableGearValue("Cooke S4"), true);
assert.equal(isUsableGearValue("Nikon"), true, "a source-listed lens manufacturer is valid even when no model is supplied");
assert.equal(isUsableGearValue("Viltrox Epic"), true, "a source-listed lens series is not discarded as an unknown brand");
assert.equal(isUsableGearValue('{"aspectRatios":[{"name":"2.39 : 1"}]}'), false, "malformed JSON fragments are rejected as gear names");
assert.equal(isUsableGearValue('\"soundMixes\":[]'), false, "escaped technical JSON keys are not retained as camera/lens values");

// Failed refreshes (404/403/429/timeouts/parser errors) must never erase previously valid data.
const cachedTechnical = {
  url: "https://cinemateca.co/movie/example-2024",
  status: "found",
  cameraEntries: ["ARRI Alexa 35, Cooke S4 Lenses"],
  camera: ["ARRI Alexa 35"],
  lens: ["Cooke S4"],
  negative: ["35 mm"],
  aspectRatio: ["2.39:1"],
};
for (const failure of ["HTTP 404", "HTTP 403", "HTTP 429", "timeout", "invalid page"]) {
  const failedRecord = {
    url: cachedTechnical.url, status: "unavailable", cameraEntries: [], camera: [], lens: [],
    negative: [], aspectRatio: [], error: failure,
  };
  preserveCachedRecordOnFailure(failedRecord, cachedTechnical, cachedTechnical.url);
  assert.equal(failedRecord.status, "found", failure + " preserves the previously found status");
  assert.deepEqual(failedRecord.camera, cachedTechnical.camera, failure + " preserves camera");
  assert.deepEqual(failedRecord.lens, cachedTechnical.lens, failure + " preserves lens");
  assert.deepEqual(failedRecord.negative, cachedTechnical.negative, failure + " preserves negative");
  assert.deepEqual(failedRecord.aspectRatio, cachedTechnical.aspectRatio, failure + " preserves aspect ratio");
}
const changedFilm = { url: "https://cinemateca.co/movie/example-1994", status: "unavailable", camera: [], lens: [], negative: [], aspectRatio: [] };
preserveCachedRecordOnFailure(changedFilm, cachedTechnical, changedFilm.url);
assert.deepEqual(changedFilm.camera, [], "cached gear is not carried across a changed title/year URL");
assert.equal(changedFilm.status, "unavailable", "a different film identity is not falsely marked found");

const recentRun = Date.now() - 60_000;
assert.equal(shouldSkipDailyInterval(recentRun, Date.now(), 24 * 3600000, false), true,
  "normal scheduled runs respect the 24-hour refresh interval");
assert.equal(shouldSkipDailyInterval(recentRun, Date.now(), 24 * 3600000, true), false,
  "forced manual refresh bypasses the 24-hour interval");

const html = `<section data-testid="sub-section-camera">
<ul>
<li><span class="ipc-metadata-list-item__list-content-item">Arriflex 235, Panavision Primo Lenses</span></li>
<li><span class="ipc-metadata-list-item__list-content-item">Panavision Panaflex Millennium XL2, Panavision Primo Lenses</span></li>
</ul></section>
<section data-testid="sub-section-laboratory"><ul><li>DeLuxe</li></ul></section>`;
const entries = parseCameraEntries(html);
assert.deepEqual(entries, [
  "Arriflex 235, Panavision Primo Lenses",
  "Panavision Panaflex Millennium XL2, Panavision Primo Lenses",
]);
assert.deepEqual(splitCameraLens(entries), {
  camera: ["Arriflex 235", "Panavision Panaflex Millennium XL2"],
  lens: ["Panavision Primo"],
});
assert.deepEqual(splitCameraLens(["Arriflex 16SR, Cooke 20-100mm Zoom Lens"]), {
  camera: ["Arriflex 16SR"], lens: ["Cooke 20-100mm Zoom"],
}, "singular Lens suffix is removed as well as plural Lenses");
assert.deepEqual(splitCameraLens(["Canon EOS R6 Mark II, Nikon Lenses"]), {
  camera: ["Canon EOS R6 Mark II"], lens: ["Nikon"],
}, "a manufacturer-only lens field such as Nikon Lenses is retained");
assert.deepEqual(splitCameraLens(["Arri DNA LF and Atlas Mercury Lenses"]), {
  camera: ["Arri DNA LF"], lens: ["Atlas Mercury"],
}, "a flattened no-comma camera and lens pairing is separated correctly");
assert.deepEqual(splitCameraLens(["Leitz HUGO lenses"]), {
  camera: [], lens: ["Leitz HUGO"],
}, "a standalone lens entry is never placed in camera");
assert.equal(isCameraBodyGear("Sony HDW-F900 Camera"), true);
assert.equal(isCameraBodyGear("Panavision 65 HR Camera"), true);
assert.deepEqual(normalizeGearLists(["Leitz HUGO lenses"], []), {
  camera: [], lens: ["Leitz HUGO"],
}, "cached lens-only entries are moved out of the camera field");
assert.deepEqual(splitCameraLens(["Arri Alexa 65, Viltrox Epic, Luna Zoom, Arri Heroes T.One and IronGlass Helios Lenses"]), {
  camera: ["Arri Alexa 65"],
  lens: ["Viltrox Epic", "Luna Zoom", "Arri Heroes T.One", "IronGlass Helios"],
}, "all lens entries from a flattened line are retained when multiple lesser-known brands/models appear");

assert.deepEqual(splitCameraLens([
  "Arri Alexa Mini LF, Leitz Elsie, Panavision H-Series and SLZ Lenses , Beaumont VistaVision Camera, Leitz Elsie, Panavision H-Series and SLZ Lenses",
]), {
  camera: ["Arri Alexa Mini LF", "Beaumont VistaVision Camera"],
  lens: ["Leitz Elsie", "Panavision H-Series", "Panavision SLZ"],
}, "a second camera body embedded after a flattened pairing is split into camera, not lens");
assert.equal(isCameraBodyGear("Red Weapon Dragon"), true);
assert.equal(isCameraBodyGear("Fujinon Sony FX3"), true);
assert.equal(isCameraBodyGear("Panavision Beaumont VistaVision Camera"), true);
assert.equal(isCameraBodyGear("Z CAM E2-F6"), true);
assert.equal(isCameraBodyGear("Zeiss Master Prime"), false);
assert.deepEqual(normalizeGearLists([], ["Z CAM E2-F6", "Panavision Sony FX3", "Cooke Sony FX6"]), {
  camera: ["Z CAM E2-F6", "Sony FX3", "Sony FX6"],
  lens: [],
}, "Z CAM and Sony FX bodies previously placed in the lens list are normalized to camera models");
assert.deepEqual(normalizeGearLists(
  ["Arri Alexa 35"],
  ["Zeiss Master Prime", "Red Weapon Dragon", "Fujinon Sony FX3", "Panavision Beaumont VistaVision Camera"],
), {
  camera: ["Arri Alexa 35", "Red Weapon Dragon", "Sony FX3", "Beaumont VistaVision Camera"],
  lens: ["Zeiss Master Prime"],
}, "previously cached camera bodies stored under lens are restored to camera without dropping data");
const reparsedCache = reparseCachedGearRecord({
  cameraEntries: ["Canon EOS R6 Mark II, Nikon Lenses"],
  camera: ["Canon EOS R6 Mark II"],
  lens: [],
});
assert.deepEqual(reparsedCache.camera, ["Canon EOS R6 Mark II"]);
assert.deepEqual(reparsedCache.lens, ["Nikon"],
  "cached raw pairings are re-parsed to recover manufacturer-only lens data without network access");
const correctedCache = reparseCachedGearRecord({
  cameraEntries: ["Arri DNA LF and Atlas Mercury Lenses", "Leitz HUGO lenses"],
  camera: ["Arri DNA LF and Atlas Mercury Lenses", "Leitz HUGO lenses"],
  lens: [],
});
assert.deepEqual(correctedCache.camera, ["Arri DNA LF"]);
assert.deepEqual([...correctedCache.lens].sort(), ["Atlas Mercury", "Leitz HUGO"],
  "cached no-comma lens pairings and lens-only camera entries are corrected without a network request");
assert.equal(hasUnseenPriorityFilm(new Set(["tt1", "tt2"]), { tt1: { status: "found" } }), true);
assert.equal(hasUnseenPriorityFilm(new Set(["tt1"]), { tt1: { status: "found" } }), false);

assert.deepEqual(parseCameraEntries("<section data-testid='sub-section-camera'><ul><li>IMAX Keighley, Panavision IMAX Lenses</li></ul></section>"), ["IMAX Keighley, Panavision IMAX Lenses"], "source section marker accepts single quotes too");

assert.deepEqual(parseCameraEntries(`<section data-testid="sub-section-camera">
  <div><a href="/gear/1">Aaton Penelope, Kowa Cine Prominar Lenses</a></div>
  <div><a href="/gear/2">Aaton Xtera, Kowa Cine Ultra T 16 Lenses</a></div>
  <div><a href="/gear/3">Arri Alexa 65, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses</a></div>
</section><section data-testid="sub-section-process">ARRIRAW</section>`), [
  "Aaton Penelope, Kowa Cine Prominar Lenses",
  "Aaton Xtera, Kowa Cine Ultra T 16 Lenses",
  "Arri Alexa 65, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses",
], "current Cinemateca linked gear cards inside the camera subsection are extracted without list items or semantic headings");

const nonSemanticTechnicalPage = `<main>
  <div class="section-title">Technical</div>
  <div class="sub-title">Cameras</div>
  <p>Aaton Penelope, Kowa Cine Prominar Lenses, Aaton Xtera, Kowa Cine Ultra T 16 Lenses, Arri Alexa 65, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses, Arri Alexa Mini LF, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses</p>
  <div class="sub-title">Process</div><p>ARRIRAW</p>
  <div class="sub-title">Negative</div><p>16 mm, 35 mm, 65 mm</p>
  <div class="sub-title">Filming Locations</div><p>Budapest</p>
</main>`;
assert.deepEqual(parseCameraEntries(nonSemanticTechnicalPage), [
  "Aaton Penelope, Kowa Cine Prominar Lenses",
  "Aaton Xtera, Kowa Cine Ultra T 16 Lenses",
  "Arri Alexa 65, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses",
  "Arri Alexa Mini LF, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses",
], "non-semantic Cameras labels are parsed from the bounded Technical text field");

const example = [
  "Aaton Penelope, Kowa Cine Prominar Lenses (some scenes) · Aaton Xtera, Kowa Cine Ultra T 16 Lenses (some scenes)",
  "Arri Alexa 65, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses (Arrakis scenes)",
  "Arri Alexa Mini LF, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses (Arrakis scenes)",
  "IMAX Keighley, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses",
  "IMAX MSM 9802, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses",
  "Panavision Panaflex System 65 High Speed, Panavision Sphero 65 and System 65 Lenses",
  "Panavision Panaflex System, Panavision Sphero 65 and System 65 Lenses",
];
const parsed = splitCameraLens(example);
assert.deepEqual(parsed.camera, [
  "Aaton Penelope", "Aaton Xtera", "Arri Alexa 65", "Arri Alexa Mini LF",
  "IMAX Keighley", "IMAX MSM 9802",
  "Panavision Panaflex System 65 High Speed", "Panavision Panaflex System",
]);
assert.deepEqual(parsed.lens, [
  "Kowa Cine Prominar", "Kowa Cine Ultra T 16",
  "Atlas Custom IMAX", "Panavision IMAX", "Panavision Sphero 65", "Panavision System 65",
]);
assert.ok(!JSON.stringify(parsed).match(/some scenes|Arrakis scenes/i), "scene-use notes never enter the displayed camera/lens lists");

assert.equal(stripSceneQualifiers("ARRI Alexa 65 (Arrakis scenes) (65mm)"), "ARRI Alexa 65 (65mm)",
  "scene qualifiers are removed without deleting meaningful technical parentheses");
assert.deepEqual(splitCameraLens([
  "ARRICAM LT (Studio), Zeiss Master Prime (T1.3) Lenses (some scenes)",
]), {
  camera: ["ARRICAM LT (Studio)"],
  lens: ["Zeiss Master Prime (T1.3)"],
}, "non-scene parentheticals remain part of the equipment name");
assert.deepEqual(splitCameraLens(["IMAX MSM 9802 (some scenes)"]), {
  camera: ["IMAX MSM 9802"], lens: [],
}, "a camera-only entry does not invent a lens");
assert.deepEqual(splitCameraLens([""]), { camera: [], lens: [] });
assert.deepEqual(parseCameraEntries("<html><body>No camera data</body></html>"), []);
const technicalHtml = `<main><h2>Technical</h2>
<h3>Cameras</h3><p>Bell &amp; Howell 2709</p>
<h3>Process</h3><p>Spherical</p>
<h3>Negative</h3><p>16 mm, 35 mm, Digital</p>
<h3>Aspect Ratio</h3><p>1.66 : 1 (negative ratio)</p>
<h3>Aspect Ratio</h3><p>1.85 : 1 (intended ratio)</p>
<h3>Sound</h3><p>Dolby Stereo</p>
<h3>Filming Locations</h3><p>Los Angeles</p></main>`;
assert.deepEqual(parseCinematecaTechnicalFields(technicalHtml), {
  negative: ["16 mm", "35 mm"],
  aspectRatio: ["1.66 : 1 (negative ratio)", "1.85 : 1 (intended ratio)"],
}, "Cinemateca repeated aspect-ratio entries and negative formats are captured without crossing into later fields");

const cinematecaPage = `<!doctype html><html><body>
<h1>Dune: Part Three 2027</h1><h2>Technical</h2>
<h3>Cameras</h3><p>Aaton Penelope, Kowa Cine Prominar Lenses, Aaton Xtera, Kowa Cine Ultra T 16 Lenses, Arri Alexa 65, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses</p>
<h3>Process</h3><p>ARRIRAW, Digital Intermediate</p>
<h3>Negative</h3><p>16 mm, 35 mm, 65 mm</p>
<h3>Aspect Ratio</h3><p>1.43 : 1 (IMAX 70mm)</p>
<h3>Filming Locations</h3><p>Budapest</p></body></html>`;
assert.equal(pageIdentityMatches(cinematecaPage, { t: "Dune: Part Three", y: 2027 }), true, "Cinemateca release year differences do not reject an exact title match");
assert.equal(pageIdentityMatches(cinematecaPage, { t: "Dune: Part Two", y: 2027 }), false, "a different film title is rejected");
assert.equal(parseCameraEntries(cinematecaPage).length, 3, "Cinemateca Technical → Cameras flattened pairings are split into individual cameras");
assert.deepEqual(parseCinematecaTechnicalFields(cinematecaPage), {
  negative: ["16 mm", "35 mm", "65 mm"],
  aspectRatio: ["1.43 : 1 (IMAX 70mm)"],
});
assert.deepEqual(splitCameraLens(parseCameraEntries(cinematecaPage)).camera, ["Aaton Penelope", "Aaton Xtera", "Arri Alexa 65"]);
assert.deepEqual(splitCameraLens(parseCameraEntries(cinematecaPage)).lens, ["Kowa Cine Prominar", "Kowa Cine Ultra T 16", "Atlas Custom IMAX", "Panavision IMAX", "Panavision Sphero 65", "Panavision System 65"]);

assert.equal(isFilmNegativeFormat("65 mm"), true);
assert.equal(isFilmNegativeFormat("Kodak Vision3 500T"), true);
for (const digital of ["Codex", "AXSM", "CFexpress Type A", "Redcode RAW"]) {
  assert.equal(isFilmNegativeFormat(digital), false, digital + " is a digital recording format, not film negative");
}
assert.deepEqual(parseCinematecaTechnicalFields(`<h2>Technical</h2><h3>Negative</h3><p>16 mm, 35 mm, 65 mm, Codex, AXSM, CFexpress Type A, Redcode RAW</p><h3>Aspect Ratio</h3><p>2.00 : 1</p>`), {
  negative: ["16 mm", "35 mm", "65 mm"], aspectRatio: ["2.00 : 1"],
}, "Negative retains only actual film stocks/gauges and excludes digital recording media/codecs");

const unsemanticLinkedCameraPage = `<div class="section-title">Technical</div>
<div class="sub-title">Cameras</div>
<div><a href="/gear/1">Aaton Penelope, Kowa Cine Prominar Lenses</a></div>
<div><a href="/gear/2">Aaton Xtera, Kowa Cine Ultra T 16 Lenses</a></div>
<div class="sub-title">Process</div><a>ARRIRAW</a>`;
assert.deepEqual(parseCameraEntries(unsemanticLinkedCameraPage), [
  "Aaton Penelope, Kowa Cine Prominar Lenses",
  "Aaton Xtera, Kowa Cine Ultra T 16 Lenses",
], "Cinemateca layouts without semantic headings or data-testid wrappers still expose linked camera/lens pairings");

const linkedCameraPage = `<h2>Technical</h2><h3>Cameras</h3>
<a href="/gear/1">Aaton Penelope, Kowa Cine Prominar Lenses</a>
<a href="/gear/2">Aaton Xtera, Kowa Cine Ultra T 16 Lenses</a>
<a href="/gear/3">Arri Alexa 65, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses</a>
<h3>Process</h3><a>ARRIRAW</a><h3>Negative</h3><p>65 mm, Codex</p>`;
assert.deepEqual(parseCameraEntries(linkedCameraPage), [
  "Aaton Penelope, Kowa Cine Prominar Lenses",
  "Aaton Xtera, Kowa Cine Ultra T 16 Lenses",
  "Arri Alexa 65, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses",
], "Cinemateca gear links are extracted from the real Technical → Cameras subsection, not its layout markup");
assert.deepEqual(splitCameraLens(parseCameraEntries(linkedCameraPage)), {
  camera: ["Aaton Penelope", "Aaton Xtera", "Arri Alexa 65"],
  lens: ["Kowa Cine Prominar", "Kowa Cine Ultra T 16", "Atlas Custom IMAX", "Panavision IMAX", "Panavision Sphero 65", "Panavision System 65"],
});

console.log("Film technical parser: Cinemateca camera/lens pairings, negative formats, multiple aspect ratios and scene-note removal passed");


const festivalPriority = cinematographyPriorityIds({
  festivals: [{
    cine: [{ film: "Festival Prize Film", im: "tt1234567" }],
    cats: [{ a: "Best Cinematography", n: [{ t: "Category Nominee", im: "tt2345678" }] },
      { a: "Best Picture", n: [{ t: "Not a camera nominee", im: "tt3456789" }] }],
    films: [{ t: "Nominee via category list", im: "tt4567890", nom: ["Best Cinematography", "Best Picture"] }]
  }]
}, []);
assert.deepEqual([...festivalPriority].sort(), ["tt1234567", "tt2345678", "tt3456789", "tt4567890"],
  "festival camera-prize and Best Picture nominees are prioritized, while unrelated categories are excluded");
const titleResolvedPriority = cinematographyPriorityIds({
  festivals: [{ cats: [{ a: "Best Cinematography", n: [
    { t: "Dune: Part Three" }, { t: "Fatherland", y: 2026 },
  ] }] }]
}, [
  { t: "Dune: Part Three (2026 film)", y: 2026, im: "tt31378509" },
  { t: "Fatherland (1994 film)", y: 1994, im: "tt00001994" },
  { t: "Fatherland (2026 film)", y: 2026, im: "tt37304295" },
]);
assert.deepEqual([...titleResolvedPriority].sort(), ["tt31378509", "tt37304295"],
  "title-only Camera Prize nominees resolve Wikipedia-style film suffixes and preserve same-title year identity");
const ambiguousTitlePriority = cinematographyPriorityIds({
  festivals: [{ cine: [{ film: "Fatherland" }] }]
}, [
  { t: "Fatherland (1994 film)", y: 1994, im: "tt00001994" },
  { t: "Fatherland (2026 film)", y: 2026, im: "tt37304295" },
]);
assert.deepEqual([...ambiguousTitlePriority], [],
  "a title-only Camera Prize record with multiple year variants is not assigned to a guessed film");

const fatherland2026 = { t: "Fatherland", y: 2026, im: "tt37304295" };
assert.equal(cinematecaMovieUrl({ t: "Project Hail Mary (film)", y: 2026 }), "https://cinemateca.co/movie/project-hail-mary-2026",
  "a trailing (film) disambiguator is removed from the Cinemateca slug");
assert.deepEqual(cinematecaMovieUrlCandidates({ t: "Project Hail Mary (film)", y: 2026 }), [
  "https://cinemateca.co/movie/project-hail-mary-2026",
  "https://cinemateca.co/movie/project-hail-mary",
], "year-qualified title-only slug candidates are both checked");
assert.equal(cinematecaMovieUrl({ t: "On the Road (2025 Mexican film)" }), "https://cinemateca.co/movie/on-the-road-2025",
  "an embedded year in a regional film disambiguator is retained in the slug");
assert.equal(pageIdentityMatches("<h1>On the Road 2025</h1>", { t: "On the Road (2025 Mexican film)" }), true,
  "the year embedded in the film disambiguator validates the source page identity");
assert.equal(pageIdentityMatches("<h1>On the Road 2012</h1>", { t: "On the Road (2025 Mexican film)" }), false,
  "embedded-year disambiguation prevents same-title film mismatches");
assert.equal(cinematecaMovieUrl(fatherland2026), "https://cinemateca.co/movie/fatherland-2026",
  "same-title films use year-specific Cinemateca slugs");
assert.deepEqual(cinematecaMovieUrlCandidates(fatherland2026), [
  "https://cinemateca.co/movie/fatherland-2026",
  "https://cinemateca.co/movie/fatherland",
], "year-qualified URL is tried first, then the legacy title-only route");

const mockHtml = "<html><h1>Fatherland 2026</h1><h2>Technical</h2></html>";
const mockFetchCalls = [];
const resolvedLegacy = await resolveCinematecaFilmPage(fatherland2026, async (url) => {
  mockFetchCalls.push(url);
  return url.endsWith("fatherland-2026")
    ? new Response("not found", { status: 404 })
    : new Response(mockHtml, { status: 200 });
});
assert.equal(mockFetchCalls.length, 2, "legacy route is checked only after the year-qualified route returns 404");
assert.equal(resolvedLegacy.url, "https://cinemateca.co/movie/fatherland", "legacy route is recorded as the resolved source URL");
assert.equal(resolvedLegacy.html, mockHtml, "resolved page HTML is returned for parsing");

const wrongYearCalls = [];
await assert.rejects(() => resolveCinematecaFilmPage(fatherland2026, async (url) => {
  wrongYearCalls.push(url);
  return new Response("<html><h1>Fatherland 1994</h1></html>", { status: 200 });
}), /No exact Cinemateca title\/year page found/, "a legacy route resolving to the 1994 film is rejected");
assert.equal(wrongYearCalls.length, 2, "both routes are checked but neither same-title wrong-year page is accepted");

assert.equal(pageIdentityMatches("<h1>Fatherland 1994</h1>", fatherland2026), false,
  "Fatherland (1994) technical data cannot be attached to the 2026 film");
assert.equal(pageIdentityMatches("<h1>Fatherland 2026</h1>", fatherland2026), true,
  "the exact title and release year are required for technical metadata");
assert.equal(pageIdentityMatches("<h1>Fatherland</h1>", fatherland2026), false,
  "a yearless same-title page is ambiguous and rejected");

// ---------- 23 Dec 2026: defects found in production data/camera-lens.json ----------
import { cleanAspectRatio, equipmentNotes, classifyResponse, pageIdentity, pageDirector, isSeriesRecord, releaseYearOf, quarantineRecord, recordFailedLookup, sourceStatusOf, sourceStats, cinematographyPriorityTiers } from "../scripts/enrich-camera-lens.mjs";
const gear = (...entries) => reparseCachedGearRecord({ cameraEntries: entries, camera: [], lens: [] });
const only = (r) => ({ camera: r.camera, lens: r.lens });
assert.deepEqual(only(gear("Sony CineAlta Venice 2, Panavision T-Series and ALZ10 Lenses")), { camera: ["Sony CineAlta Venice 2"], lens: ["Panavision T-Series", "Panavision ALZ10"] }, "a Sony model is kept whole");
assert.deepEqual(only(gear("Arriflex 235, Panavision Primo, C- and T-Series Lenses , GoPro")), { camera: ["Arriflex 235", "GoPro"], lens: ["Panavision Primo", "Panavision C-Series", "Panavision T-Series"] }, "a camera listed after a lens set is a camera, and C- and T-Series are two series");
assert.deepEqual(only(gear("Arricam ST, Cooke and Ancient Optics Tamashii Lenses , DJI Camera , Insta360 X5")), { camera: ["Arricam ST", "DJI Camera", "Insta360 X5"], lens: ["Cooke", "Ancient Optics Tamashii"] }, "no lens maker is invented for a camera");
assert.deepEqual(only(gear("ARRICAM Lite (LT) Camera Lenses Cooke S4/i Lenses")), { camera: ["ARRICAM Lite (LT)"], lens: ["Cooke S4/i"] }, "Aftersun: a pairing without its comma is separated");
assert.deepEqual(only(gear("Arri 416")), { camera: ["Arri 416"], lens: [] }, "a camera body alone never becomes a lens");
assert.deepEqual(only(gear("Arri Alexa 35, Arri Signature Prime and Signature Zoom Lenses")).lens, ["Arri Signature Prime", "Arri Signature Zoom"]);
assert.deepEqual(only(reparseCachedGearRecord({ cameraEntries: ["Sony FX3, Cooke S4 Lenses"], camera: ["Sony FX3", "Bolex H16"], lens: ["Cooke S4", "Kowa FF"] })), { camera: ["Sony FX3", "Bolex H16"], lens: ["Cooke S4", "Kowa FF"] }, "stored equipment that the raw pairings do not explain is kept");
const again = gear("Arriflex 235, Panavision Primo, C- and T-Series Lenses , GoPro");
assert.deepEqual(reparseCachedGearRecord(again), again, "reparsing is stable");
assert.deepEqual(equipmentNotes(["Aaton Penelope, Kowa Cine Prominar Lenses (some scenes)", "Arri Alexa 65 (certain sequences)", "ARRICAM LT (Studio)"]), ["Aaton Penelope, Kowa Cine Prominar — some scenes", "Arri Alexa 65 — certain sequences"], "scope notes are kept beside the clean names");
assert.equal(cleanAspectRatio('1.85 : 1 More like this Appears In Top 250 Documentary Films self.__next_f.push([1,"x"])'), "1.85 : 1", "page text is cut from an aspect ratio");
assert.equal(cleanAspectRatio("2.39 : 1 (IMAX version some sequences)"), "2.39 : 1 (IMAX version some sequences)");
assert.deepEqual(parseCinematecaTechnicalFields("<h2>Technical</h2><h3>Aspect Ratio</h3><p>1.85 : 1</p><h2>More like this</h2><p>Appears In</p><script>self.__next_f.push([1])</script>").aspectRatio, ["1.85 : 1"]);

// Same title, another work (the Fatherland class of error)
const facts = (h, who) => `<h1>${h}</h1><h2>Technical</h2><p>Film Facts Directed by ${who} Released November 14, 2025 Runtime 1h</p>`;
assert.equal(pageDirector(facts("X 2025", "Ryan White")), "Ryan White");
assert.equal(isSeriesRecord({ t: "Severance (TV series)" }), true); assert.equal(isSeriesRecord({ t: "Euphoria (American TV series)" }), true); assert.equal(isSeriesRecord({ t: "Fatherland (2026 film)" }), false);
assert.equal(pageIdentity("<h1>Severance 2006</h1>", { t: "Severance (TV series)" }).ok, false, "a series never takes a film's equipment");
assert.equal(pageIdentity("<h1>Backrooms 2026</h1>", { t: "Backrooms (film)" }).ok, false, "a title alone is not an identity");
assert.equal(releaseYearOf({ rels: [{ d: "2026-05-27" }, { d: "2026-05-07" }] }), 2026);
assert.equal(pageIdentity("<h1>Backrooms 2026</h1>", { t: "Backrooms (film)", rel: "2026-05-07" }).ok, true, "the first dated release supplies the year");
assert.equal(pageIdentity("<h1>Backrooms 1994</h1>", { t: "Backrooms (film)", rel: "2026-05-07" }).ok, false);
assert.equal(pageIdentity(facts("The Tasters 2024", "Silvio Soldini"), { t: "The Tasters", rel: "2025-05-29", dir: ["Silvio Soldini"] }).ok, true, "an adjacent year needs the same director");
assert.equal(pageIdentity(facts("The Tasters 2024", "Someone Else"), { t: "The Tasters", rel: "2025-05-29", dir: ["Silvio Soldini"] }).ok, false);
assert.equal(pageIdentity(facts("Fatherland 2026", "Christopher Menaul"), { t: "Fatherland", y: 2026, dir: ["Paweł Pawlikowski"] }).ok, false, "same title and year, another director: refused");
assert.equal(pageIdentity(facts("Fatherland 2026", "Pawel Pawlikowski"), { t: "Fatherland", y: 2026, dir: ["Paweł Pawlikowski"] }).ok, true);
assert.equal(pageIdentity("<h1>2001: A Space Odyssey 1968</h1>", { t: "2001: A Space Odyssey", y: 1968 }).ok, true, "a number in the title is not the year");

// Source status: six outcomes, never collapsed
assert.deepEqual([200, 202, 403, 429, 404, 500].map((c) => classifyResponse(c, "<h1>x</h1>")), ["SUCCESS", "BLOCKED", "BLOCKED", "RATE_LIMITED", "NO_DATA", "NETWORK_ERROR"], "HTTP 202 is not a success and a block is not missing data");
assert.equal(classifyResponse(200, "<title>Just a moment...</title>"), "BLOCKED", "a challenge page served with 200 is a block");
for (const [code, want] of [[202, "BLOCKED"], [403, "BLOCKED"], [429, "RATE_LIMITED"]]) assert.equal((await resolveCinematecaFilmPage(fatherland2026, async () => new Response("", { status: code }))).sourceStatus, want);
await assert.rejects(() => resolveCinematecaFilmPage(fatherland2026, async () => { throw new Error("socket"); }), (e) => e.sourceStatus === "NETWORK_ERROR");
const known = { imdb: "tt1", title: "A", year: 2026, url: "u-2026", status: "found", checkedAt: "2026-12-01", cameraEntries: ["Sony FX3"], camera: ["Sony FX3"], lens: [], negative: [], aspectRatio: ["1.85 : 1"] };
const blank = () => ({ imdb: "tt1", title: "A", year: 2026, url: "u-2026", checkedAt: "2026-12-23", cameraEntries: [], camera: [], lens: [], negative: [], aspectRatio: [] });
for (const st of ["BLOCKED", "RATE_LIMITED", "NETWORK_ERROR", "PARSE_ERROR", "NO_DATA"]) {
  const r = recordFailedLookup(blank(), known, st);
  assert.deepEqual([r.camera, r.aspectRatio, r.sourceStatus, r.dataAt], [["Sony FX3"], ["1.85 : 1"], st, "2026-12-01"], st + " keeps the known data and says what happened");
}
assert.equal(recordFailedLookup(blank(), undefined, "BLOCKED").status, "blocked", "blocked is not no-data");
const titleOnly = { ...known, year: null, url: "u" };
assert.deepEqual(recordFailedLookup(blank(), titleOnly, "NETWORK_ERROR").camera, ["Sony FX3"], "an outage is no evidence against data read earlier");
const refused = recordFailedLookup(blank(), titleOnly, "NO_DATA", { reason: "identity-mismatch" });
assert.deepEqual([refused.camera, refused.quarantined.camera], [[], ["Sony FX3"]], "another film's data is set aside, not deleted");
assert.deepEqual(quarantineRecord(known, "x").camera, []);
assert.equal(sourceStatusOf({ status: "unavailable", error: "HTTP 403" }), "BLOCKED");
assert.equal(sourceStats({ a: known, b: recordFailedLookup(blank(), undefined, "BLOCKED") }).bySourceStatus.BLOCKED, 1);

const tiers = cinematographyPriorityTiers({ festivals: [{ cats: [{ a: "Best Picture", n: [{ t: "P", im: "tt0000001" }, { t: "Both", im: "tt0000002" }] }, { a: "Best Cinematography", n: [{ t: "Both", im: "tt0000002" }] }, { a: "Best Sound", n: [{ t: "S", im: "tt0000003" }] }] }] });
assert.deepEqual([...tiers].sort(), [["tt0000001", 2], ["tt0000002", 1]], "camera prizes come before Best Picture");
console.log("Camera and lens: production defects, identity, source status and priority passed");

// ---------- 24 Dec 2026: Cinemateca's second layout (found by the 20-film gate), page text as served ----------
import { parseSeparateFields, parseRecordingFormat } from "../scripts/enrich-camera-lens.mjs";
const pageOf = (text) => "<h2>Technical</h2><div>" + text.replace(/&/g, "&amp;") + "</div>";
const read = (text) => { const r = reparseCachedGearRecord({ cameraEntries: parseCameraEntries(pageOf(text)).filter(isUsableGearValue) }); return { camera: r.camera, lens: r.lens }; };
const BARRY = "Cameras ARRIFLEX 35 BL Camera , Mitchell BNC Camera Lenses Canon K35 Prime Lenses , Carl Zeiss Planar 50 mm f0.7 Lens (Modified by Ed DiGiulio) , Cinema Products Cine-Pro 24-480 mm T9 Zoom Lens Film Stock Eastman Color Negative 100T 5254/7254 Film Process Digital Intermediate , Spherical Format 35mm Aspect Ratio 1.66 : 1 Audio Mono";
assert.deepEqual(read(BARRY), { camera: ["ARRIFLEX 35 BL", "Mitchell BNC"], lens: ["Canon K35 Prime", "Carl Zeiss Planar 50 mm f0.7 (Modified by Ed DiGiulio)", "Cinema Products Cine-Pro 24-480 mm T9 Zoom"] }, "lenses under their own heading stay lenses, unknown makers included");
assert.deepEqual(parseCinematecaTechnicalFields(pageOf(BARRY)), { negative: ["Eastman Color Negative 100T 5254/7254"], aspectRatio: ["1.66 : 1"] }, "the emulsion comes from Film Stock");
assert.deepEqual(read("Cameras ARRI ALEXA 65 Camera , Panavision Silent Reflex PSR Camera Lenses ARRI Rental Prime 65 Lenses , Zeiss Master Prime Lenses Process ARRIRAW"), { camera: ["ARRI ALEXA 65", "Panavision Silent Reflex PSR"], lens: ["ARRI Rental Prime 65", "Zeiss Master Prime"] }, "a camera the wording rules do not know keeps the field its source gives");
assert.deepEqual(read("Cameras ARRICAM Lite (LT) Camera , Red Digital Cinema Cameras Process ARRIRAW"), { camera: ["ARRICAM Lite (LT)", "Red Digital Cinema"], lens: [] });
assert.deepEqual(read("Cameras ARRI Rental ALEXA 65, Panavision Ultra Panatar Lenses Process ARRIRAW"), { camera: ["ARRI Rental ALEXA 65"], lens: ["Panavision Ultra Panatar"] }, "first layout: the camera is not taken for a lens because of its maker");
assert.deepEqual(parseSeparateFields(pageOf("Cameras IMAX MKIV, Panavision Sphero 65, Petzval, and Canon EF Lenses , IMAX MSM 9802, Panavision Sphero 65 Lenses Process IMAX")), [], "the first layout is left to its own parser");
const digital = pageOf("Cameras Arri Alexa 35 Process ARRIRAW , Digital Intermediate Negative Codex Aspect Ratio 1.37 : 1");
assert.deepEqual([parseCinematecaTechnicalFields(digital).negative, parseRecordingFormat(digital)], [[], ["Codex", "ARRIRAW"]], "Codex and ARRIRAW are recording formats, not negative");
const stable = reparseCachedGearRecord({ cameraEntries: parseCameraEntries(pageOf(BARRY)) });
assert.deepEqual(reparseCachedGearRecord(stable), stable, "stored entries of the second layout reparse to the same record");
assert.equal(pageDirector("<script>a</script><h1>X</h1><p>Directed by Ryan White Released November 14, 2025</p>"), "Ryan White", "scripts in the head do not hide the credit");
console.log("Camera and lens: second page layout, film stock and recording format passed");

import { fieldSources } from "../scripts/enrich-camera-lens.mjs";
const prov = fieldSources({ camera: ["A"], lens: [], negative: ["35 mm"], url: "u", resolvedUrl: "r", dataAt: "2026-12-24" });
assert.deepEqual(prov, { camera: { name: "Cinemateca", url: "r", at: "2026-12-24", status: "SUCCESS" }, negative: { name: "Cinemateca", url: "r", at: "2026-12-24", status: "SUCCESS" } }, "each field carries its own source, address and date; an empty one carries none");

import { readRecently } from "../scripts/enrich-camera-lens.mjs";
const hourAgo = new Date(Date.now() - 3600000).toISOString(), weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
assert.deepEqual([
  readRecently({ status: "found", sourceStatus: "SUCCESS", parserV: 2, checkedAt: hourAgo }, Date.now()),
  readRecently({ status: "unavailable", sourceStatus: "NO_DATA", checkedAt: hourAgo }, Date.now()),
  readRecently({ status: "found", sourceStatus: "SUCCESS", checkedAt: hourAgo }, Date.now()),
  readRecently({ status: "found", sourceStatus: "BLOCKED", parserV: 2, checkedAt: hourAgo }, Date.now()),
  readRecently({ status: "found", sourceStatus: "SUCCESS", parserV: 2, checkedAt: weekAgo }, Date.now()),
  readRecently(undefined, Date.now()),
], [true, true, false, false, false, false], "answered today: not asked again; an older parser, an outage or an unread film: asked");

import { imdbTechnicalUrl, parseImdbTechnicalSpecs, fetchImdbTechnicalSpecs } from "../scripts/enrich-camera-lens.mjs";
assert.equal(imdbTechnicalUrl("tt1375666"), "https://www.imdb.com/title/tt1375666/technical/");
assert.equal(classifyResponse(202, ""), "BLOCKED", "HTTP 202 is always BLOCKED even when response.ok is true");
assert.equal(classifyResponse(200, "{}", new Headers({ "x-amzn-waf-action": "challenge" })), "BLOCKED", "x-amzn-waf-action header is always BLOCKED");

const mockImdbPayload = {
  data: {
    title: {
      id: "tt15799564",
      titleText: { text: "Wild Horse Nine" },
      releaseYear: { year: 2026 },
      technicalSpecifications: {
        aspectRatios: { items: [{ aspectRatio: "2.39 : 1", attributes: [] }] },
        cameras: {
          items: [
            { camera: "Arri Alexa 35, Bausch & Lomb Super Baltar, Cooke Speed Panchro and Zeiss Super Speed Lenses", attributes: [] },
            { camera: "Arriflex 16 SR3 Advanced", attributes: [{ text: "some scenes" }] },
          ],
        },
        negativeFormats: {
          items: [
            { negativeFormat: "16 mm", attributes: [{ text: "Kodak" }] },
            { negativeFormat: "Codex", attributes: [] },
          ],
        },
      },
    },
  },
};
const parsedImdb = parseImdbTechnicalSpecs(mockImdbPayload);
assert.deepEqual(parsedImdb.camera, ["Arri Alexa 35", "Arriflex 16 SR3 Advanced"]);
assert.deepEqual(parsedImdb.lens, ["Bausch & Lomb Super Baltar", "Cooke Speed Panchro", "Zeiss Super Speed"]);
assert.deepEqual(parsedImdb.negative, ["16 mm (Kodak)"]);
assert.deepEqual(parsedImdb.recordingFormat, ["Codex"]);
assert.deepEqual(parsedImdb.aspectRatio, ["2.39:1"]);

const okResp = await fetchImdbTechnicalSpecs("tt15799564", async () => ({
  status: 200,
  ok: true,
  headers: new Headers(),
  text: async () => JSON.stringify(mockImdbPayload),
}));
assert.equal(okResp.sourceStatus, "SUCCESS");
assert.equal(okResp.url, "https://www.imdb.com/title/tt15799564/technical/");
assert.deepEqual(okResp.parsed.aspectRatio, ["2.39:1"]);

const wafResp = await fetchImdbTechnicalSpecs("tt15799564", async () => ({
  status: 202,
  ok: true,
  headers: new Headers({ "x-amzn-waf-action": "challenge" }),
  text: async () => "<html></html>",
}));
assert.equal(wafResp.sourceStatus, "BLOCKED", "HTTP 202 / AWS WAF challenge returns BLOCKED instead of empty NO_DATA");

const legacyFound = {
  imdb: "tt15799564",
  url: "https://cinemateca.co/movie/wild-horse-nine-2026",
  source: "Cinemateca",
  status: "found",
  sourceStatus: "SUCCESS",
  camera: ["Arri Alexa 35"],
  lens: ["Cooke Speed Panchro"],
  negative: ["16 mm"],
  aspectRatio: ["2.39:1"],
  checkedAt: "2026-12-20T00:00:00Z",
};
const imdbBlocked = recordFailedLookup(
  { imdb: "tt15799564", url: imdbTechnicalUrl("tt15799564"), source: "IMDb", checkedAt: "2026-12-26T00:00:00Z", camera: [], lens: [], negative: [], aspectRatio: [] },
  legacyFound,
  "BLOCKED",
  { error: "HTTP 202" }
);
assert.equal(imdbBlocked.status, "found", "transient IMDb WAF block preserves prior verified gear");
assert.deepEqual(imdbBlocked.camera, ["Arri Alexa 35"]);
assert.equal(readRecently(imdbBlocked, Date.now()), false, "BLOCKED record is never treated as recently answered");
console.log("IMDb GraphQL technical specs, WAF 202 detection and cache preservation passed");

{ // IMDb is asked again sooner when it gave no camera (28 Dec 2026)
  const { recheckDays } = await import("../scripts/enrich-camera-lens.mjs"), now = Date.parse("2026-12-28");
  const full = { status: "found", camera: ["Arri Alexa 35"], lens: ["Cooke S4"] }, part = { status: "found", camera: [], lens: [], aspectRatio: ["2.39:1"] };
  assert.deepEqual([recheckDays(full, 2026, now), recheckDays(part, 2026, now), recheckDays(part, 1975, now), recheckDays({ status: "no-data" }, 2026, now)], [180, 10, 90, 7]);
  console.log("Recheck of partly answered films passed");
}
