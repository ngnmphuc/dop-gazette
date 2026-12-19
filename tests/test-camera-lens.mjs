// Regression coverage for IMDb's combined Camera field.
import assert from "node:assert/strict";
import { parseCameraEntries, splitCameraLens } from "../scripts/enrich-camera-lens.mjs";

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

const example = [
  "Aaton Penelope, Kowa Cine Prominar Lenses (some scenes) · Aaton Xtera, Kowa Cine Ultra T 16 Lenses (some scenes)",
  "Arri Alexa 65, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses (Arrakis scenes)",
  "Arri Alexa Mini LF, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses (Arrakis scenes)",
  "IMAX Keighley, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses",
  "IMAX MSM 9802, Atlas Custom IMAX, Panavision IMAX, Sphero 65 and System 65 Lenses",
  "Panavision Panaflex System 65 High Speed, Panavision Sphero 65 and System 65 Lenses",
  "Panavision Panaflex System 65 Studio, Panavision Sphero 65 and System 65 Lenses",
];
const parsed = splitCameraLens(example);
assert.deepEqual(parsed.camera, [
  "Aaton Penelope (some scenes)", "Aaton Xtera (some scenes)",
  "Arri Alexa 65 (Arrakis scenes)", "Arri Alexa Mini LF (Arrakis scenes)",
  "IMAX Keighley", "IMAX MSM 9802",
  "Panavision Panaflex System 65 High Speed", "Panavision Panaflex System 65 Studio",
]);
assert.deepEqual(parsed.lens, [
  "Kowa Cine Prominar (some scenes)", "Kowa Cine Ultra T 16 (some scenes)",
  "Atlas Custom IMAX (Arrakis scenes)", "Panavision IMAX (Arrakis scenes)",
  "Panavision Sphero 65 (Arrakis scenes)", "Panavision System 65 (Arrakis scenes)",
  "Atlas Custom IMAX", "Panavision IMAX", "Panavision Sphero 65", "Panavision System 65",
  "Panavision Sphero 65", "Panavision System 65",
]);
assert.deepEqual(splitCameraLens([""]), { camera: [], lens: [] });
assert.deepEqual(parseCameraEntries("<html><body>No camera data</body></html>"), []);
console.log("Camera/Lens parser: combined IMDb field, grouped cameras/lenses, scene qualifiers and empty pages passed");
