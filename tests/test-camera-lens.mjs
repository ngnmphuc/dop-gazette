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
assert.deepEqual(normalizeGearLists(["Leitz HUGO lenses", "Arri DNA LF and Atlas Mercury Lenses"], []), {
  camera: ["Arri DNA LF"], lens: ["Leitz HUGO"],
}, "cached lens-only and flattened-pair entries are moved out of the camera field");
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
assert.deepEqual(correctedCache.lens, ["Atlas Mercury", "Leitz HUGO"],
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
assert.deepEqual([...festivalPriority].sort(), ["tt1234567", "tt2345678", "tt4567890"],
  "festival camera-prize winners and cinematography nominees are prioritized, while unrelated categories are excluded");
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
