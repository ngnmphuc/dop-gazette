// Regression coverage for IMDb's combined Camera field and scene-scope notes.
import assert from "node:assert/strict";
import { parseCameraEntries, splitCameraLens, stripSceneQualifiers } from "../scripts/enrich-camera-lens.mjs";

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

assert.deepEqual(parseCameraEntries("<section data-testid='sub-section-camera'><ul><li>IMAX Keighley, Panavision IMAX Lenses</li></ul></section>"), ["IMAX Keighley, Panavision IMAX Lenses"], "IMDb section marker accepts single quotes too");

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
console.log("Camera/Lens parser: IMDb camera/lens pairings, scene-note removal, model details and empty pages passed");

// Temporary PR-only live probe: this branch is not intended for production merge.
await import("../scripts/prototype-cinemateca-audit.mjs");
