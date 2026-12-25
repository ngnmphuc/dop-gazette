// The techniques (data/techniques.json) and how a headline is recognised (js/techcore.js)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FAMS, famsOf, isNoise } from "../js/techcore.js";
const D = JSON.parse(readFileSync(new URL("../data/techniques.json", import.meta.url))), fams = new Set(FAMS.map((f) => f[0]));
const wl = JSON.stringify(JSON.parse(readFileSync(new URL("../data/watchlist.json", import.meta.url)))), seen = new Set();
for (const f of D.films) {
  assert.ok(f.t && f.y > 1900 && f.k.length, f.t); assert.ok(!seen.has(f.t + f.y), "twice: " + f.t); seen.add(f.t + f.y);
  assert.ok(wl.includes(f.dop), f.dop + " is on the Watchlist");
  for (const k of f.k) {
    assert.ok(fams.has(k.f), k.f); assert.ok(k.n.length < 50 && k.x.length > 60 && k.x.length < 300, f.t + ": " + k.n);
    assert.ok(k.src.length && k.src.every((s) => s[0] && /^https:\/\//.test(s[1])), "a source for " + k.n);
  }
}
const is = (t, f) => assert.ok(famsOf(t).includes(f) && !isNoise(t), t);
is("David Bolen on the Truth Behind Primetime's 16mm Look", "film"); is("Jarin Blaschke, ASC: The Orthochromatic Color of Werwulf", "filter");
is("Cinematographer Tudor Vladimir Panduru Breaks Down Long Takes on ‘Fjord’", "move"); is("Stuart Dryburgh: Lighting East of Eden by Oil Lamp and Candle", "light");
is("Digger cinematographer Emmanuel Lubezki explains VistaVision", "format"); is("How David Fincher Used LED Volume Technology", "volume");
assert.ok(isNoise("Lomography reveals new Petzval Cine Lens in PL-mount") && isNoise("Maryland's First Virtual Production Stage Opens"));
assert.deepEqual(famsOf("Hasselblad XCD 65mm f/1.7 E Lens"), []); assert.deepEqual(famsOf("The cast of the new comedy"), []);
console.log("test-techniques: all passed (" + D.films.length + " films)");
