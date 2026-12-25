// Frequent directors on a cinematographer's page (js/directors.js).   node tests/test-directors.mjs
import assert from "node:assert/strict";
import { frequentDirectors, splitNames } from "../js/directors.js";
// ---- Frequent directors
{
  const D = { "A|2010": ["Joel Coen", "Ethan Coen"], "B|2016": ["Joel Coen", "Ethan Coen"], "C|2017": ["Denis Villeneuve"], "D|2013": ["Denis Villeneuve"], "E|2015": ["Denis Villeneuve"], "F|2020": ["Once Only"], "G|2018": ["José Padilha"], "H|2021": ["Jose Padilha"] };
  const films = [["A", 2010], ["B", 2016], ["C", 2017], ["C", 2017], ["D", 2013], ["E", 2015], ["F", 2020], ["G", 2018], ["H", 2021], ["No director", 2001], [null, 2002]];
  const L = frequentDirectors(films, (t, y) => D[t + "|" + y]);
  assert.deepEqual(L.map((g) => [g.n, g.count, g.last]), [["Denis Villeneuve", 3, 2017], ["José Padilha", 2, 2021], ["Ethan Coen", 2, 2016], ["Joel Coen", 2, 2016]], "most films, then the most recent; one film is not frequent; a film listed twice counts once");
  assert.deepEqual(L[0].films.map((f) => f.t), ["C", "E", "D"], "newest film first");
  assert.deepEqual(frequentDirectors(films, () => undefined), [], "no directors known: no section"); assert.deepEqual(frequentDirectors(undefined, () => []), []);
  assert.deepEqual(splitNames("Joel Coen & Ethan Coen"), ["Joel Coen", "Ethan Coen"]); assert.deepEqual(splitNames(["Anthony Russo and Joe Russo", ""]), ["Anthony Russo", "Joe Russo"]);
  assert.deepEqual(splitNames("Alexander Payne, Robert Downey, Jr."), ["Alexander Payne", "Robert Downey Jr."]); assert.deepEqual(splitNames("Alejandro Landes, Andy Sandberg"), ["Alejandro Landes", "Andy Sandberg"]);
}
console.log("Frequent directors: all passed");
