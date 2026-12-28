#!/usr/bin/env node
// Trending Films identity and press-led discovery regression tests.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = fs.readFileSync(path.join(ROOT, "js/trendingfilmcore.js"), "utf8");
const core = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
assert.equal(core.pressTrendEligible(8, 10), true, "a current film with 10 independent press outlets qualifies even if the stories are spread across the 14-day window");
assert.equal(core.pressTrendEligible(2, 2), false, "fewer than three independent outlets do not qualify as a press-led trend");
assert.equal(core.pressTrendEligible(0, 10), false, "an outlet count without matched current stories is not enough");
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
assert.equal(core.filmIdentityKey({ t: "La Bola Negra", wp: "La Bola Negra" }, norm),
  core.filmIdentityKey({ t: "La bola negra", wp: "la bola negra" }, norm),
  "Wikipedia page IDs differing only by case must resolve to one film");
assert.equal(core.filmIdentityKey({ t: "5 More Minutes", wp: "5 More Minutes", qid: "Q136484794" }, norm),
  core.filmIdentityKey({ t: "5 More Minutes", wp: "Five More Minutes (film)", qid: "Q136484794" }, norm),
  "different Wikipedia titles for the same Wikidata entity must resolve to one film");
const fiveMore = { t: "5 More Minutes", wp: "5 More Minutes", qid: "Q136484794" };
assert.equal(core.findSameFilm([fiveMore], {
  t: "5 More Minutes", wp: "Five More Minutes (film)", qid: "Q136484794"
}, norm), fiveMore, "same Wikidata entity must merge even when Wikipedia page titles differ");
const staleQidFilm = { t: "La Bola Negra", wp: "La bola negra", qid: "Q-STALE" };
assert.equal(core.findSameFilm([staleQidFilm], {
  t: "La Bola Negra", wp: "La bola negra", qid: "Q-CURRENT"
}, norm), staleQidFilm,
"an exact canonical Wikipedia page must merge despite inconsistent Wikidata IDs");
assert.equal(core.findSameFilm([{ t: "Dune", wp: "Dune (2021 film)", qid: "Q1" }], {
  t: "Dune", wp: "Dune (novel)", qid: "Q2"
}, norm), null, "different Wikidata entities with the same title must stay separate");
assert.notEqual(core.filmIdentityKey({ t: "Dune", wp: "Dune (2021 film)" }, norm),
  core.filmIdentityKey({ t: "Dune", wp: "Dune (novel)" }, norm),
  "different Wikipedia entities must remain separate");
assert.equal(core.findSameFilm([{ t: "Elsinore", qid: "Q-FILM" }], {
  t: "Elsinore", wp: "Elsinore (soundtrack)"
}, norm), null, "a resolved film and a resolved soundtrack must not merge by title");
const festivalFilm = { t: "La Bola Negra", wp: "La Bola Negra", dir: ["Javier Calvo"] };
assert.equal(core.findSameFilm([festivalFilm], {
  t: "La bola negra — release date", wp: "la_bola_negra"
}, norm), festivalFilm, "a press alias resolving to the same Wikipedia page must merge into the existing card");
assert.equal(core.findSameFilm([{ t: "Dune", wp: "Dune (2021 film)" }], {
  t: "Dune", wp: "Dune (novel)"
}, norm), null, "same display title must not merge two distinct Wikipedia entities");
assert.ok(core.findSameFilm([{ t: "The Odyssey", wp: "" }], {
  t: "The Odyssey", wp: "The Odyssey (2026 film)"
}, norm), "an unresolved existing card should be enriched instead of duplicated");
const duplicateCards = core.mergeFilmRecords([
  { t: "La Bola Negra", wp: "La Bola Negra", qid: "Q134548431", dir: ["Javier Calvo"], ev: [] },
  { t: "La bola negra", wp: "la bola negra", qid: "Q134548431", dop: ["Gris Jordana"], img: "poster.jpg", ev: [] }
], norm);
assert.equal(duplicateCards.length, 1, "same QID and case-variant Wikipedia pages must render as one card");
assert.deepEqual(duplicateCards[0].dir, ["Javier Calvo"], "deduplication keeps existing credits");
assert.deepEqual(duplicateCards[0].dop, ["Gris Jordana"], "deduplication fills missing credits from the alias");
assert.equal(duplicateCards[0].img, "poster.jpg", "deduplication keeps poster metadata from either record");
const multiEventAwards = core.aggregateAwardTotals([
  { id: "oscar-2027", nomKeys: ["best picture", "cinematography"], winKeys: ["best picture"] },
  { id: "bafta-2027", nomKeys: ["best picture"], winKeys: ["best picture"] },
  { id: "golden-globes-2027", nomKeys: ["best director"] }
]);
assert.equal(multiEventAwards.nominations, 4, "nominations aggregate across categories and separate ceremonies");
assert.equal(multiEventAwards.wins, 2, "wins aggregate across separate ceremonies");
assert.ok(multiEventAwards.nominations >= 3 || multiEventAwards.wins >= 2,
  "multi-event awards alone qualify a film for Trending");
const dedupedAwards = core.aggregateAwardTotals([
  { id: "oscar-2027", nomKeys: ["best picture", "best picture"], winKeys: ["best picture", "best picture"] },
  { id: "oscar-2027", nomKeys: ["best picture"], winKeys: ["best picture"] }
]);
assert.equal(dedupedAwards.nominations, 1, "the same event/category nomination is counted once across duplicate sources");
assert.equal(dedupedAwards.wins, 1, "the same event/category win is counted once across duplicate sources");
const realTrendingEvents = core.aggregateAwardTotals([
  { e: { id: "oscar", year: 2027 }, nomKeys: ["best picture", "cinematography"], winKeys: ["best picture"] },
  { e: { id: "bafta", year: 2027 }, nomKeys: ["best picture"], winKeys: [] }
]);
assert.equal(realTrendingEvents.nominations, 3, "real Trending event records count three category nominations across two ceremonies");
assert.equal(realTrendingEvents.wins, 1, "real Trending event records count wins by category");
const mergedAwardFilm = core.mergeFilmRecords([
  { t: "The Odyssey", wp: "The Odyssey (2026 film)", ev: [
    { e: { id: "oscar", year: 2027 }, won: ["Best Picture"], nom: 2,
      nomKeys: ["best picture", "cinematography"], winKeys: ["best picture"] }
  ] },
  { t: "The Odyssey", wp: "The Odyssey (2026 film)", ev: [
    { e: { id: "oscar", year: 2027 }, won: ["Best Picture"], nom: 1,
      nomKeys: ["best picture"], winKeys: ["best picture"] },
    { e: { id: "bafta", year: 2027 }, won: [], nom: 1,
      nomKeys: ["best picture"], winKeys: [] }
  ] }
], norm);
assert.equal(mergedAwardFilm.length, 1, "award records from multiple sources merge onto one film");
const mergedAwardTotals = core.aggregateAwardTotals(mergedAwardFilm[0].ev);
assert.equal(mergedAwardTotals.nominations, 3, "duplicate event/category nominations are deduplicated after film merging");
assert.equal(mergedAwardTotals.wins, 1, "duplicate event/category wins are deduplicated after film merging");
const threeNoms = core.aggregateAwardTotals([
  { e: { id: "oscar", year: 2027 }, nomKeys: ["best picture", "cinematography"], winKeys: [] },
  { e: { id: "bafta", year: 2027 }, nomKeys: ["best picture"], winKeys: [] }
]);
assert.ok(threeNoms.nominations >= 3, "two Oscar nominations plus one BAFTA nomination meet the multi-nomination threshold");
const multiEvent = core.aggregateAwardTotals([
  { e: { id: "cannes", year: 2026 }, nomKeys: ["competition"], winKeys: [] },
  { e: { id: "venice", year: 2026 }, nomKeys: ["competition"], winKeys: [] }
]);
assert.equal(new Set(["cannes", "venice"]).size, 2);
assert.equal(multiEvent.nominations, 2, "nominations at two separate events remain distinct");
assert.equal(core.assessBoxOffice("$100 million", "$300 million").status, "hit",
  "three times budget is classified as a hit");
assert.equal(core.assessBoxOffice("$100 million", "$450 million").status, "big_hit",
  "four and a half times budget is classified as a big hit");
assert.equal(core.assessBoxOffice("$10 million", "$100 million").status, "breakout_hit",
  "ten times budget is classified as a breakout hit");
assert.equal(core.assessBoxOffice("$100 million", "$200 million").status, "below_break_even",
  "two times budget remains below the rough theatrical break-even estimate");
assert.equal(core.assessBoxOffice("$100 million", "€300 million"), null,
  "different currencies are not compared without a currency conversion");
assert.equal(core.assessBoxOffice("₩8 billion", "$1.8 million"), null,
  "a won budget and dollar gross are not compared");
assert.equal(core.assessBoxOffice("NT$40 million", "NT$100 million").status, "near_break_even",
  "matching New Taiwan dollar figures can be compared");
assert.equal(core.assessBoxOffice("€15 million", "€41.4 million (Spain)"), null,
  "a territory-only gross is not compared with a whole-production budget");
assert.equal(core.assessBoxOffice("$100 million", "$300 million (worldwide)").status, "hit",
  "an explicitly worldwide gross remains eligible");
assert.equal(core.assessBoxOffice("$13–15 million", "$53 million"), null,
  "a budget range is not reduced to its lower endpoint");
assert.equal(core.assessBoxOffice("TBA", "$300 million"), null,
  "missing budget or gross data does not produce a guessed assessment");
assert.equal(core.isFilmArticle({ t: "Elsinore", wp: "Elsinore (soundtrack)" }), false,
  "soundtracks must not enter the film index as separate films");
assert.equal(core.isFilmArticle({ t: "Elsinore", wp: "Elsinore (film)" }), true,
  "the actual film article remains eligible");
assert.equal(core.pressCandidateEligible({ t: "Avengers: Doomsday", wp: "Avengers: Doomsday", year: 2026 }, 2026), true,
  "a current film resolved to its own article is eligible for press discovery");
assert.equal(core.pressCandidateEligible({ t: "Cliff Booth", wp: "Once Upon a Time in Hollywood", year: 2019 }, 2026), false,
  "a character headline must not resolve to an unrelated older film");
assert.equal(core.pressCandidateEligible({ t: "Die Hard", wp: "Die Hard", year: 1988 }, 2026), false,
  "an old catalogue film is not a current press trend");
const outlets = ["Deadline", "The Hollywood Reporter", "Screen Daily", "AwardsWatch", "IndieWire", "Variety", "TheWrap"];
const records = outlets.map((outlet, i) => ({
  id: "d" + i, outlet, title: i % 2 ? "‘Avengers: Doomsday’ Review: Critics react" : "Avengers: Doomsday — ‘Avengers: Doomsday’ arrives",
  story: { id: "d" + i, t: "Avengers: Doomsday coverage" }
}));
const candidates = core.quotedFilmCandidates(records, norm, 3);
assert.equal(candidates.length, 1, "one multi-outlet film title should produce one press candidate");
assert.equal(candidates[0].t, "Avengers: Doomsday", "trailing punctuation and quote variants should normalize");
assert.equal(candidates[0].outlets.length, 7, "candidate carries independent outlet count");
assert.equal(candidates[0].news.length, 7, "candidate retains all source stories");
assert.equal(core.quotedFilmCandidates(records.slice(0, 2), norm, 3).length, 0,
  "one or two outlets are insufficient to create a new trending-film candidate");
console.log("Trending film core: identity normalization and press-led discovery passed");

// 23 Dec 2026: two nominees of one film in one category are two nominations; the film's own list repeats none of them
const actors = core.aggregateAwardTotals([
  { id: "oscar-2027", nomKeys: ["best supporting actor|a", "best supporting actor|b", "best picture", "best picture|producers"] },
  { id: "bafta-2027", nomKeys: ["best picture"] },
]);
assert.equal(actors.nominations, 4, "nominees stay separate, the same nomination from two lists counts once, events add up");
assert.deepEqual(core.nominationKeys(["best film|", "best film"]), ["best film"], "an entry without a nominee is the category itself");
const page = fs.readFileSync(path.join(ROOT, "js/festivals.js"), "utf8");
assert.doesNotMatch(page, /TF\.list=[^;]*\.slice\(/, "Trending Films has no size limit");
assert.match(page, /c\.stage==="shortlist"\?\[\]/, "a shortlist is not counted as nominations");
console.log("Trending film core: separate nominees, no size limit, shortlists passed");

// 24 Dec 2026: the Oscars shortlist for cinematography gives titles without IDs
const low = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const ody26 = { t: "The Odyssey", im: "tt33764258", releaseYear: 2026, dop: ["Hoyte van Hoytema"], page: "The Odyssey (2026 film)" };
const ody97 = { t: "The Odyssey", im: "tt0118414", y: 1997, dop: ["Sergei Kozlov"], page: "The Odyssey (1997 miniseries)" };
const score = { t: "The Odyssey", qid: "Q1", releaseYear: 2026, page: "The Odyssey (soundtrack)" };
const pick = (row, credits, records, season = 2027) => core.nomineeFilm(row, season, credits, records, low);
assert.equal(pick({ t: "The Odyssey" }, "Hoyte van Hoytema", [ody97, score, ody26]), ody26, "title and cinematographer identify the film");
assert.equal(pick({ t: "The Odyssey" }, "", [ody97, score, ody26]), ody26, "one film of that title in the award's season");
assert.equal(pick({ t: "The Odyssey" }, "Somebody Else", [ody26]), null, "another cinematographer: another film");
assert.equal(pick({ t: "The Odyssey" }, "", [ody97]), null, "a title alone is not an identity");
assert.equal(pick({ t: "The Odyssey" }, "", [ody26, { ...ody26, im: "tt9" }]), null, "two films of the season with one title: undecided");
assert.equal(pick({ t: "The Odyssey", y: 1997 }, "", [ody26, ody97], 1998), ody97, "a stated year is respected");
assert.equal(pick({ t: "The Odyssey", im: "tt1" }, "", [ody26]), null, "a nominee with an ID keeps it");
console.log("Trending film core: award nominees without IDs passed");

{ // The films of the year (28 Dec 2026)
  const { trendYears, outInYears } = await import("../js/trendingfilmcore.js"), A = (await import("node:assert/strict")).default;
  A.deepEqual(trendYears(new Date(2026, 11, 28)), [2026]); A.deepEqual(trendYears(new Date(2027, 0, 2)), [2027, 2026]); A.deepEqual(trendYears(new Date(2027, 3, 1)), [2027]);
  const y26 = (fi) => outInYears(fi, 0, [2026]);
  A.ok(y26({ y: 2025, rel: "2025-09-05", th: "2026-05-15", firstRel: "2026-05-13", rels: [{ c: "France", d: "2026-05-13" }] })); // Obsession: a festival last year, cinemas this year
  A.ok(y26({ y: 2025, rel: "2025-08-30", rels: [{ c: "82nd Venice International Film Festival", d: "2025-08-30" }, { c: "United Kingdom", d: "2026-04-24" }] }));
  A.ok(!y26({ rel: "2025-05-18", th: "2026-02-06", rels: [{ c: "2025 Cannes Film Festival", d: "2025-05-18" }, { c: "Japan", d: "2025-06-06" }] })); // in cinemas at home last year
  A.ok(y26({ y: 2026, th: "2025-04-24", rel: "2026-04-10", rels: [{ c: "Hungary", d: "2026-04-22" }] })); // Michael: a cinema date before the film's own year is a mistake
  A.ok(y26({ rel: "2026-09-02", th: "2027-01-15" })); // first shown this year, in cinemas next year
  A.ok(!y26({ y: 2025, rel: "2025-10-19", rels: [{ c: "Adelaide Film Festival", d: "2025-10-19" }] }) && !y26({ y: 2026, th: "2027-02-01" }) && y26({ y: 2026 }) && !y26({}));
  console.log("Trending film core: films of the year passed");
}
