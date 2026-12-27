// What a series' Wikipedia article and an American Cinematographer article state (scripts/lib/tv-facts.mjs)
import assert from "node:assert/strict";
import { budgetOf, viewsOf, aspectsIn, aspectOf, ascSpecs, wikiFacts } from "../scripts/lib/tv-facts.mjs";
const box = (b) => "{{Infobox television\n| creator = A\n| budget = " + b + "\n}}\n";
assert.equal(budgetOf(box("{{US$|200}}{{nbsp}}million (season 2)<ref>x</ref>")), "$200 million (season 2)"); assert.equal(budgetOf(box("$3–6&nbsp;million per episode")), "$3–6 million per episode");
assert.equal(budgetOf(box("") + "Each episode had a reported budget of {{USD|4}} million to {{USD|6}} million dollars.<ref>y</ref>"), "$4–6 million per episode"); assert.equal(budgetOf(box("") + "Each episode had a reported $15 million budget."), "$15 million per episode");
assert.equal(budgetOf(box("") + "She received $500,000 per episode in the first two seasons and $1 million per episode in the third season."), "", "a salary is no budget"); assert.equal(budgetOf(""), "");
assert.equal(budgetOf(box("") + "The series has a reported production budget of $40&nbsp;million, as part of a deal."), "$40 million");
assert.equal(viewsOf("averaged 10 million viewers per episode by April. Later it was amassing more than 18 million viewers per episode."), "18M per episode"); assert.equal(viewsOf("On linear television, the season has an average of 366,000 US viewers per episode"), ""); assert.equal(viewsOf("The finale had 6.6 million viewers."), "", "one episode is no average");
assert.deepEqual(aspectsIn("mostly in 16:9, then 2.39:1 and 4:3"), ["1.78:1", "2.39:1", "1.33:1"]); assert.deepEqual(aspectOf("The score won 2:1. Nothing here."), []);
const html = "<p>Tech Specs</p><p><strong>Season 1</strong><br>1.78:1</p><p>Camera | Arri Alexa 65</p><p>Lenses | Arri Rental Prime DNA</p><p>Season 2</p><p>1.85:1</p><p>Cameras | Arricam LT, Arriflex 435, 416</p><p>Lenses | Cooke S4/i, Panchro</p><p>Film Stocks | Kodak Vision3 500T 5219, Ektachrome 100D 5294</p><p>Related articles</p>";
const S = ascSpecs(html); assert.equal(S.length, 2, JSON.stringify(S)); assert.deepEqual(S[0], { h: "Season 1", ar: ["1.78:1"], camera: ["Arri Alexa 65"], lens: ["Arri Rental Prime DNA"], negative: [] }); assert.equal(S[1].h, "Season 2"); assert.deepEqual(S[1].negative, ["Kodak Vision3 500T 5219", "Ektachrome 100D 5294"]);
assert.deepEqual(ascSpecs("<p>No block here</p>"), []); assert.deepEqual(wikiFacts("", ""), { bud: "", views: "", ar: [], kit: [], dir: [], dop: [] });
console.log("test-tv-facts: all passed");
