#!/usr/bin/env node
// In their own words (scripts/lib/dop-words.mjs): what is kept, what is not, and that nothing found is lost.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isVideoOf, ownItem, cleanTitle, isWords, kindOf, mergeWords, names, nextFilms, wikiRefs } from "../scripts/lib/dop-words.mjs";
import { filmOf, groupByFilm } from "../js/wordfilm.js";
import { pickTechniqueCandidates } from "../scripts/lib/techniques-candidates.mjs";
const radio = {t:"LA Catholic Morning with Chris Teague", u:"https://podcasts.apple.com/us/podcast/morning/id791671205?i=1000803138450", k:"Podcast", x:"Robert Brennan on the film Jimmy. Chris Teague on Prayer Breakfast."};
assert.equal(ownItem(radio, "Chris Teague"), null);
assert.equal(isWords(radio, "Chris Teague"), false);
const portrait = { t: "It's Neville Longbottom in his pants! Matthew Lewis strips off to reveal his hunky body in sexy shoot", u: "https://www.irishmirror.ie/showbiz/celebrity-news/its-neville-longbottom-pants-matthew-5736344" };
assert.equal(isWords(portrait, "Matthew Lewis"), false, "a celebrity photo shoot is not a cinematographer interview");
assert.equal(isWords({ t: "Filming Netflix's Boiling Point | An interview with DP Matthew Lewis", u: "https://example.org/interview" }, "Matthew Lewis"), true);
assert.ok(ownItem({...radio,t:"Cinematographer Chris Teague on lighting interiors"}, "Chris Teague"));
// Issue #85: a trip, a craft video, football and a truck commercial were attributed to Amann.
const road = [["On the Road", 2025]];
const travel = [
  "Behind the Scenes with a TV Chef A Day on the Road with Peter Sidwell",
  "On The Road! 😱👉Incredible Making of Crafting Broom From a Tube🧹",
  "Behind The Scenes Of The Wear-Tyne Derby, Newcastle United 0-1 Sunderland AFC On The Road",
  "SCS On The Road: Volvo Trucks Iceland DLC Commercial Behind The Scenes"
];
for (const t of travel) {
  assert.equal(filmOf(t, road, "Ximena Amann"), "", t);
  assert.equal(groupByFilm([{t, f: "On the Road"}], road)[0].t, "", "ignore stale search attribution");
}
for (const t of ["Lighting ‘On the Road’", "Ximena Amann on shooting On the Road", "The cinematography of On the Road"])
  assert.equal(filmOf(t, road, "Ximena Amann"), "On the Road", t);
assert.equal(filmOf("A Day on the Road with Peter", [["A Day on the Road"], ...road]), "A Day on the Road");
// A cached film tag must not re-admit the same clips in the daily selector.
const who = "Ximena Amann", film = "On the Road";
const [candidate] = pickTechniqueCandidates({
  wl: { names: [{id: "xa", name: who}] },
  fest: { festivals: [{year: 2026, cine: [{film, who}]}] },
  words: {people: {xa: {w: [
    ...travel.map((t,i) => ({t, f: film, u: "https://www.youtube.com/watch?v=bad" + i})),
    {t: "Shooting On the Road with Ximena Amann", u: "https://www.youtube.com/watch?v=craft"},
    {t: "Lighting ‘On the Road’", u: "https://theasc.com/article/test-fixture/"}
  ]}}}
});
assert.equal(candidate.articles.length, 1);
assert.deepEqual(candidate.more.map(x => x.t), ["Shooting On the Road with Ximena Amann"]);
assert.equal(filmOf("Cinematographer David Bolen on You Can See Everything", [["You Can See Everything", 2026]]), "You Can See Everything");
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
// By film: real headlines
const RD = [["Empire of Light", 2022], ["1917", 2019], ["Blade Runner 2049", 2017], ["Skyfall", 2012], ["Doubt", 2008], ["The Reader", 2008]];
for (const [t, f] of [["‘1917’ DP Roger Deakins on the Film’s Historic Shoot + His Advice for Creators", "1917"], ["Exclusive Interview: Roger Deakins CBE BSC ASC on 1917", "1917"], ["Subtle Cinematography of Roger Deakins on Empire of Light", "Empire of Light"], ["Skyfall is the First 007 Movie Shot Digitally", "Skyfall"], ["No doubt: Roger Deakins on light", ""], ["Roger Deakins Without a Doubt the Best", ""], ["Roger Deakins on ‘Doubt’", "Doubt"], ["Roger Deakins Talks About Lenses: Spherical Primes Preferred", ""]]) assert.equal(filmOf(t, RD), f, t);
assert.equal(filmOf("Cinematographer Linus Sandgren on capturing ‘Wuthering Heights’", [["\"Wuthering Heights\" (2026 film)", 2026]]), "\"Wuthering Heights\" (2026 film)");
assert.deepEqual(groupByFilm([{ t: "On lenses" }, { t: "On ‘Skyfall’" }, { t: "Shooting ‘1917’" }, { t: "The look", f: "Skyfall" }], RD).map((g) => [g.t, g.w.length]), [["1917", 1], ["Skyfall", 2], ["", 1]], "newest film first, the general talks last");
assert.deepEqual(nextFilms(RD, { 1917: "2026-12-20", Skyfall: "2025-01-01" }, 3, "2026-12-25"), ["Empire of Light", "Blade Runner 2049", "Doubt"], "films never searched first");
assert.deepEqual(nextFilms(RD.slice(1, 2), { 1917: "2026-12-20" }, 3, "2026-12-25"), [], "a film searched lately is left alone");
assert.ok(isWords({ t: "Skyfall: the cinematography of a Bond film", u: "https://x.org/1", h: "britishcinematographer.co.uk" }, "Roger Deakins", "Skyfall") && !isWords({ t: "Skyfall: the cinematography of a Bond film", u: "https://x.org/1", h: "example.org" }, "Roger Deakins", "Skyfall"), "a trade piece on the film, found by name and film");
// The archive is on the cinematographer's page and, below the newest, Videos and Podcasts (the owner, 25 December 2026): no other module or script that builds a list reads the file
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const users = ["js", "scripts"].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => /\.m?js$/.test(f) && /dop-words\.json/.test(fs.readFileSync(path.join(ROOT, d, f), "utf8"))).map((f) => d + "/" + f));
// scripts/techniques-ideas.mjs (26 Dec 2026) builds no list of the site: a reading list for the owner, posted as an issue
const ISSUE_ONLY = "scripts/techniques-ideas.mjs", ideas = fs.readFileSync(path.join(ROOT, ISSUE_ONLY), "utf8");
assert.deepEqual([...ideas.matchAll(/writeFile\(path\.join\(ROOT, "([^"]+)"/g)].map((m) => m[1]), ["techniques-ideas.md"]); assert.equal((ideas.match(/writeFile/g) || []).length, 1);
// One more reads the archive for the addresses of interviews and writes only a file of its own, never a story list (27 Dec 2026)
const OWN = { "scripts/tv-series.mjs": '"data", "tv.json"' };
for (const [f, out] of Object.entries(OWN)) { const c = fs.readFileSync(path.join(ROOT, f), "utf8"); assert.equal((c.match(/writeFile/g) || []).length, 1, f); assert.ok(c.slice(c.indexOf("writeFile")).includes(out), f); }
assert.deepEqual(users.filter((f) => f !== ISSUE_ONLY && !OWN[f]).sort(), ["js/dop.js", "js/media.js", "scripts/fetch-dop-words.mjs"]);
// Videos of any year (25 Dec 2026)
{
  const n = "Roger Deakins";
  for (const [t, trade, want] of [["Roger Deakins on Learning to Light", true, true], ["Roger Deakins on Learning to Light", false, false], ["Cinematographer Roger Deakins on shooting 1917", false, true], ["Interview with cinematographer Roger Deakins", false, true],
    ["Roger Deakins wins his second Oscar for cinematography", true, false], ["Sicario - Official Trailer - cinematography by Roger Deakins", true, false], ["Deakins on lighting", true, false], ["Roger Deakins cinematography LUTs for Premiere", true, false], ["", true, false]]) assert.equal(isVideoOf(t, n, trade), want, t + " / trade " + trade);
  const a = { t: "An old interview", u: "https://example.org/a", p: "2015-01-01" }, b = { t: "Another one", u: "https://www.youtube.com/watch?v=aaaaaaaaaaa", p: "2012-01-01", k: "Video" }, c = { t: "A third", u: "https://www.youtube.com/watch?v=bbbbbbbbbbb", p: "2011-01-01", k: "Video" };
  const w = mergeWords([a], [b, c, { ...a }], 240, "2026-12-25");
  assert.deepEqual(w.map((x) => [x.t, x.a]), [["An old interview", undefined], ["Another one", "2026-12-25"], ["A third", "2026-12-25"]], "the day an item was found is kept, for new ones only; two videos are two addresses");
  assert.equal(mergeWords(w, [{ ...b }], 240, "2027-01-01").find((x) => x.t === b.t).a, "2026-12-25", "found again: the first day stays");
}
// The Gazette's own interviews, videos and podcasts go to the archive (25 Dec 2026)
{
  const n = "Linus Sandgren", f = (o) => ownItem({ t: "Linus Sandgren on shooting First Man", u: "https://britishcinematographer.co.uk/a", s: "British Cinematographer", k: "Interview", m: "t", p: "2026-12-25T01:00:00Z", ...o }, n);
  assert.deepEqual(f({}), { t: "Linus Sandgren on shooting First Man", u: "https://britishcinematographer.co.uk/a", s: "British Cinematographer", k: "Interview", p: "2026-12-25" });
  assert.equal(f({ u: "https://www.youtube.com/watch?v=abcdefghijk", k: "BTS", m: "v" }).k, "Video"); assert.equal(f({ k: "Podcast", m: "a" }).k, "Podcast");
  assert.equal(f({ k: "News" }), null); assert.equal(f({ t: "The look of First Man" }), null); assert.equal(f({ u: "https://www.youtube.com/shorts/abcdefghijk", m: "v" }), null); assert.equal(f({ t: "Linus Sandgren wins the ASC Award" }), null);
}
console.log("In their words: all passed");
