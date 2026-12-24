#!/usr/bin/env node
// In their own words (scripts/lib/dop-words.mjs): what is kept, what is not, and that nothing found is lost.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanTitle, isWords, kindOf, mergeWords, names, wikiRefs } from "../scripts/lib/dop-words.mjs";
const N = "Linus Sandgren", ok = (x, n = N) => isWords({ u: "https://example.org/a", ...x }, n);
assert.ok(ok({ t: "Cinematographer Linus Sandgren on shooting La La Land in one take" }));
assert.ok(ok({ t: "Interview: Linus Sandgren, ASC, FSF" }));
assert.ok(ok({ t: "Ep. 45: Linus Sandgren, First Man", k: "Podcast", s: "Go Creative Show", x: "The director of photography talks lenses" }));
assert.ok(ok({ t: "First Man: Reaching for the Moon", h: "britishcinematographer.co.uk", x: "Linus Sandgren explains how the film was shot on 16mm" }), "a trade feature titled by its film");
for (const t of ["Linus Sandgren wins the Oscar for Best Cinematography", "Linus Sandgren nominated for ASC Award", "Cinematographer Linus Sandgren to receive lifetime achievement award", "Linus Sandgren joins Bond film as cinematographer", "Babylon review: shot by Linus Sandgren"]) assert.ok(!ok({ t }), t);
assert.ok(!ok({ t: "Interview with Aaron Smith, city councillor" }, "Aaron Smith"), "a namesake without the craft");
assert.ok(!ok({ t: "Aaron Smith talks rugby", k: "Podcast", s: "Rugby Pod" }, "Aaron Smith"));
assert.ok(!ok({ t: "Cinematographer Linus Sandgren interview", u: "https://www.msn.com/x" }), "no republisher");
assert.ok(names("A talk with Łukasz Żal, PSC", "Lukasz Zal") && !names("Ben Davison talks", "Ben Davis"));
assert.equal(cleanTitle("Linus Sandgren on Light &amp; Color - Variety", "Variety"), "Linus Sandgren on Light & Color");
assert.equal(kindOf({ t: "A talk", u: "https://www.youtube.com/watch?v=1" }), "Video");
const R = wikiRefs('<ref>{{cite web |title=Interview with \'\'Linus Sandgren\'\' |url=https://a.org/1 |date=12 March 2015 |website=[[Film Mag|FM]]}}</ref>{{cite news|title=B|url=https://b.org|year=2009}}');
assert.deepEqual(R[0], { t: "Interview with Linus Sandgren", u: "https://a.org/1", s: "FM", p: "2015-03-12" });
assert.equal(R[1].p, "2009");
const A = mergeWords([{ t: "Old talk", u: "https://a.org/old", p: "2009" }, { t: "Same", u: "https://news.google.com/x", g: 1, p: "2015-01-01" }], [{ t: "Same", u: "https://pub.org/same", p: "2015-01-01" }, { t: "New", u: "https://a.org/new", p: "2020-02-02" }]);
assert.deepEqual(A.map((x) => x.u), ["https://a.org/new", "https://pub.org/same", "https://a.org/old"], "newest first, the publisher's address wins, the old item stays");
assert.equal(mergeWords(A, []).length, 3, "a run that finds nothing removes nothing");
// The archive is only on the cinematographer's page: no other module or script that builds a list reads the file
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const users = ["js", "scripts"].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => /\.m?js$/.test(f) && /dop-words\.json/.test(fs.readFileSync(path.join(ROOT, d, f), "utf8"))).map((f) => d + "/" + f));
assert.deepEqual(users.sort(), ["js/dop.js", "scripts/fetch-dop-words.mjs"]);
console.log("In their words: all passed");
