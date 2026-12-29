// Videos on how a known film was shot (scripts/lib/making.mjs) and their way through the gates
import assert from "node:assert/strict";
import { makingFilms, makingOf } from "../scripts/lib/making.mjs";
import { screen, screenStored } from "../scripts/lib/classify.mjs";
import { ownItem } from "../scripts/lib/dop-words.mjs";
import { cineVerdict } from "../js/cinegate.js";
const F = makingFilms([{ t: "Primetime", dop: "David Bolen" }, { t: "Dune", dop: "Greig Fraser" }, { t: "Dune: Part Three", dop: ["Linus Sandgren"] }, { t: "The Odyssey", dop: "Hoyte van Hoytema" }, { t: "Nope", dop: "Hoyte van Hoytema" }], [{ t: "Primetime", dop: ["David Bolen"] }]);
assert.equal(F.length, 5);
const yes = (t, f) => assert.equal(makingOf(t, F)?.t, f, t), no = (t) => assert.equal(makingOf(t, F), null, t);
const A24 = "Primetime | Production Diary | Behind the Scenes | A24";
yes(A24, "Primetime"); yes("Behind the Scenes of DUNE: PART THREE in IMAX", "Dune: Part Three"); yes("The Odyssey | Shot on IMAX Featurette", "The Odyssey"); yes("The Making of ‘Nope’", "Nope");
no("Primetime | Official Trailer HD | A24"); no("The Odyssey Cast Gag Reel and Behind the Scenes"); no("Behind the scenes of primetime television news"); no("Nope, I am not showing you behind the scenes"); no("Primetime"); no("Behind the Scenes at A24");
no("Dune: Part Three - Zendaya And Her Camera Featurette");
no('Dune: Part Three | "Zendaya & Rob" BTS | Now Playing'); no("The Odyssey - Cast - Behind the Scenes"); no("The Odyssey | Official Featurette"); no("THE ODYSSEY Behind The Scenes (2026) 4K"); no("The Odyssey Behind The Scenes Footage | On Set With Zendaya");
yes("An Inside Look at the Cinematography of The Odyssey | Netflix", "The Odyssey");
const base = { title: A24, trust: "film", dom: "youtube.com" };
assert.ok(!screen(base).ok); assert.ok(screen({ ...base, mk: "Primetime", names: ["David Bolen"] }).ok);
const x = { id: "f1", t: A24, u: "https://www.youtube.com/watch?v=SgYIVYAfzEM", d: "youtube.com", s: "A24", m: "v", k: "BTS", f: "yt-a24", n: ["David Bolen"], mk: "Primetime", p: "2026-10-01T00:00:00Z" };
assert.ok(screenStored(x).ok && !screenStored({ ...x, mk: undefined }).ok);
const v = cineVerdict(x, {}); assert.ok(v.keep && v.topic === "bts" && v.people);
assert.equal(ownItem(x, "David Bolen").k, "Video"); assert.equal(ownItem({ ...x, mk: "" }, "David Bolen"), null);
assert.ok(!screenStored({ ...x, t: "Primetime - Cast - Behind the Scenes" }).ok);
// #85: the gather used a second title matcher. A stale mk tag also let these videos bypass screening.
const road = "On the Road", dp = "Ximena Amann", films = makingFilms([{t: road, dop: dp}]);
for (const t of [
  "Behind the Scenes with a TV Chef | A Day on the Road with Peter Sidwell",
  "On The Road! 😱👉Incredible Making of Crafting Broom From a Tube🧹",
  "Behind The Scenes Of The Wear-Tyne Derby, Newcastle United 0-1 Sunderland AFC | On The Road",
  "SCS On The Road: Volvo Trucks Iceland DLC Commercial Behind The Scenes",
  "Eric Church - On The Road (Free The Machine Tour: Behind The Scenes)",
  "Behind The Scenes Of HUGE Away Win | Everton 0-2 Sunderland | On The Road",
  "Behind the Scenes with Crystal Watson | Helping Drivers Get Back on the Road!"
]) {
  const old = {...x, t, mk: road, n: [dp], f: "Making: " + road};
  assert.equal(makingOf(t, films), null, t);
  assert.equal(screenStored(old).ok, false, t);
  assert.equal(cineVerdict(old, {}).keep, false, t);
  assert.equal(ownItem(old, dp), null, t);
}
for (const t of ["Behind the Scenes of ‘On the Road’", "On the Road | Behind the Scenes with Ximena Amann"]) {
  const good = {...x, t, mk: road, n: [dp]};
  assert.equal(makingOf(t, films)?.t, road);
  assert.ok(screenStored(good).ok && cineVerdict(good, {}).keep && ownItem(good, dp));
}
console.log("test-making: all passed");
