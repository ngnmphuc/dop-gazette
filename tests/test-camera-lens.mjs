// Regression coverage for the [gather] camera/lens metadata pipeline.
// Keep the parser test in the gather pre-publish gate.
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
  lens: ["Panavision Primo Lenses"],
});
assert.deepEqual(parseCameraEntries("<html><body>No camera data</body></html>"), []);
console.log("Camera/Lens parser: IMDb camera section, multi-camera entries and empty pages passed");
