// The techniques (data/techniques.json) and how a headline is recognised (js/techcore.js)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { famsOf, isNoise } from "../js/techcore.js";
const D = JSON.parse(readFileSync(new URL("../data/techniques.json", import.meta.url))), TOPICS = new Set("Lighting Exposure Negative Lens Color Format Camera Movement Texture Night Infrared In_camera".split(" ").map((t) => t.replace("_", " ")));
const roster = JSON.parse(readFileSync(new URL("../data/watchlist.json", import.meta.url))).names;
const wl = new Set(roster.flatMap(n => [n.name, ...(n.hints || [])])), seen = new Set();
// Research survives an unfollow. Pin the reviewed historical credits by film
// and year, so an unrelated title or a misspelled DoP still fails validation.
const archivedCredits = new Map([
  ["All of a Sudden|2026", "Alan Guichaoua"],
  ["Star Wars: Episode IX - The Rise of Skywalker|2019", "Dan Mindel"],
  ["You Can See Everything|2026", "David Bolen"],
  ["Primetime|2026", "David Bolen"],
  ["Rose|2026", "Gerald Kerkletz"],
  ["Paper Tiger|2026", "Joaquín Baca-Asay"],
]);
for (const f of D.films) {
  assert.ok(f.t && f.y > 1900 && f.k.length, f.t); assert.ok(!seen.has(f.t + f.y), "twice: " + f.t); seen.add(f.t + f.y);
  const credit = archivedCredits.get(f.t + "|" + f.y);
  if (credit) assert.equal(f.dop, credit, f.t + " historical DoP credit");
  else assert.ok(wl.has(f.dop), f.t + " requires a tracked or reviewed DoP credit");
  for (const k of f.k) {
    assert.ok(k.tp.length && k.tp.length < 4 && k.tp.every((t) => TOPICS.has(t)), f.t + ": " + k.tp); assert.ok(k.n.length < 50 && k.x.length > 60 && k.x.length < 300, f.t + ": " + k.n);
    assert.ok(k.src.length && k.src.every((s) => s[0] && /^https:\/\//.test(s[1])), "a source for " + k.n);
  }
  for (const x of f.more || []) assert.ok(x.k && x.t && x.s && /^https:\/\//.test(x.u), f.t + ": " + x.t);
}
const of = (t) => D.films.find((f) => f.t === t);
for (const t of ["The Northman", "The Tree of Life", "Children of Men"]) assert.ok(of(t).k.length >= 7, t + " in depth");
const is = (t, f) => assert.ok(famsOf(t).includes(f) && !isNoise(t), t);
is("David Bolen on the Truth Behind Primetime's 16mm Look", "film"); is("Jarin Blaschke, ASC: The Orthochromatic Color of Werwulf", "filter");
is("Cinematographer Tudor Vladimir Panduru Breaks Down Long Takes on ‘Fjord’", "move"); is("Stuart Dryburgh: Lighting East of Eden by Oil Lamp and Candle", "light");
is("Digger cinematographer Emmanuel Lubezki explains VistaVision", "format"); is("How David Fincher Used LED Volume Technology", "volume");
assert.ok(isNoise("Lomography reveals new Petzval Cine Lens in PL-mount") && isNoise("Maryland's First Virtual Production Stage Opens"));
assert.deepEqual(famsOf("Hasselblad XCD 65mm f/1.7 E Lens"), []); assert.deepEqual(famsOf("The cast of the new comedy"), []);
console.log("test-techniques: all passed (" + D.films.length + " films)");
