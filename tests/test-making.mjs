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
const base = { title: A24, trust: "film", dom: "youtube.com" };
assert.ok(!screen(base).ok); assert.ok(screen({ ...base, mk: "Primetime", names: ["David Bolen"] }).ok);
const x = { id: "f1", t: A24, u: "https://www.youtube.com/watch?v=SgYIVYAfzEM", d: "youtube.com", s: "A24", m: "v", k: "BTS", f: "yt-a24", n: ["David Bolen"], mk: "Primetime", p: "2026-10-01T00:00:00Z" };
assert.ok(screenStored(x).ok && !screenStored({ ...x, mk: undefined }).ok);
const v = cineVerdict(x, {}); assert.ok(v.keep && v.topic === "bts" && v.people);
assert.equal(ownItem(x, "David Bolen").k, "Video"); assert.equal(ownItem({ ...x, mk: "" }, "David Bolen"), null);
console.log("test-making: all passed");
