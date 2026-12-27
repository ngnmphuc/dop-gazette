// The guide for the automatic technique cards and the checks on what comes back (scripts/lib/technique-guide.mjs)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXAMPLES, GUIDE, checkCard, flat, outletOf, quoted, sharedRun } from "../scripts/lib/technique-guide.mjs";
import { extractTechniquesForFilm, fitSources, readingOf, seasonOf } from "../scripts/auto-techniques.mjs";
import { pickTechniqueCandidates } from "../scripts/lib/techniques-candidates.mjs";
const D = JSON.parse(readFileSync(new URL("../data/techniques.json", import.meta.url)));
for (const e of EXAMPLES) { const k = D.films.filter((f) => f.t === e.film).flatMap((f) => f.k).find((x) => x.n === e.n); assert.ok(k && k.x === e.x && k.tp.join() === e.tp.join(), "an example is a card of the site: " + e.n); }
assert.ok(GUIDE.length < 12000, "the guide fits its part of a request");
const text = "Gris Jordana shot La Bola Negra on 3-perf 35mm. “We overexposed the whole film by two thirds of a stop,” she says, “to get a dense negative.” The dinner was lit by twelve tungsten bulbs of 40 watts hung over the table, and the lens was a 32mm at T2.8. The club scene recalls the ’80s.";
const src = [{ s: "Kodak", u: "https://www.kodak.com/a", flat: flat(text) }, { s: "CineD", u: "https://www.cined.com/b", flat: flat("The team hung 12 bulbs over the table for the dinner and left the rest of the room dark.") }];
const card = (o = {}) => ({ n: "A dinner under twelve bulbs", tp: ["Lighting"], x: "Twelve 40-watt tungsten bulbs hang above the dinner table and nothing else is lit, so faces hold and the room around them drops away.", evidence: [{ source: 1, quote: "The dinner was lit by twelve tungsten bulbs of 40 watts hung over the table" }, { source: 2, quote: "The team hung 12 bulbs over the table for the dinner" }], searchKeywords: ["Practical", "practical", "table"], season: 0, ...o });
const C = (o, opt) => checkCard(card(o), src, { title: "La Bola Negra", dop: "Gris Jordana", ...opt }), hard = (o, re, opt) => assert.match(C(o, opt).hard.join("; "), re), soft = (o, re) => assert.match(C(o).soft.join("; "), re);
{ const c = C(); assert.deepEqual([c.hard, c.soft], [[], []]); assert.deepEqual(c.entry.src, [["Kodak", "https://www.kodak.com/a"], ["CineD", "https://www.cined.com/b"]]); assert.deepEqual(c.entry.kw, ["practical", "table"]); assert.ok(!("quote" in c.entry)); }
hard({ x: card().x.replace("40-watt", "60-watt") }, /figure 60/); hard({ evidence: [{ source: 1, quote: "The dinner was lit by candles alone that night" }] }, /not in the source/); hard({ evidence: [{ source: 9, quote: text }] }, /not in the source/);
hard({ x: "The dinner was lit by twelve tungsten bulbs of 40 watts hung over the table, and it looks warm." }, /copied/); hard({ x: "Too short." }, /characters/); hard({ tp: ["Drone"] }, /topic/); hard({}, /already/, { taken: ["A dinner under twelve bulbs"] });
hard({ x: "“We overexposed all of it by two thirds of a stop,” Jordana says of the negative, and the faces stay dense on it." }, /quotations/);
soft({ n: "Use of tungsten bulbs" }, /category/); soft({ n: "Practical lighting" }, /category/); soft({ n: "Twelve Bulbs Over Dinner" }, /sentence case/); soft({ n: "Jordana and her bulbs" }, /name/); soft({ x: card().x.replace("hang", "make a stunning rig") }, /stunning/);
assert.ok(quoted("We overexposed the whole film … to get a dense negative", src[0].flat) && !quoted("dense negative", src[0].flat)); assert.ok(sharedRun("hung over the table and the lens", src[0].flat) === 7);
soft({ n: "Transcendental high perspective" }, /leans on/); soft({ x: card().x.replace("Twelve", "Under a 65 millimeter lens twelve").replace("40-watt ", ""), evidence: card().evidence }, /65mm/);
assert.equal(outletOf("https://www.motionpictures.org/x", "The Credits (MPA)"), "The Credits"); assert.equal(outletOf("https://mail.theasc.com/x"), "American Cinematographer"); assert.equal(outletOf("https://a.example/x", "A Blog"), "A Blog");
// Long pages share the room; a short one gives its part away
{ const f = fitSources([{ text: "a".repeat(90000) }, { text: "b".repeat(1000) }]); assert.deepEqual(f.map((a) => a.text.length), [44000, 1000]); }
// Faulty cards go back once; what is still wrong is left out, a matter of style is not
{
  const cand = { t: "La Bola Negra", y: 2026, dop: "Gris Jordana" }, arts = [{ t: "Gris Jordana on La Bola Negra", u: "https://www.kodak.com/a", s: "KODAK", text }], ev = card().evidence.slice(0, 1), P = [];
  const first = [card({ evidence: ev }), card({ n: "Dense negative", x: "The film was overexposed by one and 5/8 stops all the way through, which leaves full shadows on the negative.", evidence: [{ source: 1, quote: "We overexposed the whole film by two thirds of a stop" }] }), card({ n: "Ghost card", evidence: [{ source: 1, quote: "nothing of the kind was ever said here" }] }), card({ n: "Vintage lenses", x: "One 32mm lens at T2.8 covers the dinner, wide enough to keep the bulbs and the faces in a single frame.", evidence: [{ source: 1, quote: "the lens was a 32mm at T2.8" }] })];
  const second = [card({ n: "Two thirds of a stop over", x: "Every scene got two thirds of a stop more light than the meter asked for, which leaves full shadows on the negative.", tp: ["Exposure", "Negative"], evidence: [{ source: 1, quote: "We overexposed the whole film by two thirds of a stop" }] }), card({ x: "" })];
  const r = await extractTechniquesForFilm(cand, arts, { existing: [{ n: "The corners of the gate", x: "Old card." }], geminiFn: async (o) => { P.push(o); return { ok: true, data: { techniques: P.length === 1 ? first : P.length === 2 ? second : [card({ x: "" })] } }; } });
  assert.deepEqual(r.items.map((k) => k.n), ["A dinner under twelve bulbs", "Two thirds of a stop over", "Vintage lenses"]); assert.equal(P.length, 3); assert.equal(r.dropped.length, 1);
  assert.ok(P.every((o) => o.tier === "craft" && o.systemInstruction === GUIDE && /The corners of the gate/.test(o.prompt) && /SOURCE 1/.test(o.prompt))); assert.match(P[1].prompt, /figure 8 is not|figure 5 is not/);
  { const long = [{ ...arts[0], text: text + " Filler words of no use here.".repeat(300) }], Q = []; const f = await extractTechniquesForFilm(cand, long, { geminiFn: async (o) => { Q.push(o.prompt); return { ok: true, data: { techniques: Q.length === 1 ? [first[0]] : Q.length === 2 ? [second[0]] : [] } }; } }); assert.equal(f.items.length, 2, "a long interview that gave few cards is read again"); assert.equal(Q.length, 3); assert.match(Q[1], /have no card yet/); }
  const down = await extractTechniquesForFilm(cand, arts, { geminiFn: async () => ({ ok: false, reason: "quota_exhausted", quotaExhausted: true }) }); assert.ok(down.failed && down.stop && !down.items.length);
}
// Series: the season the sources speak of
const S = { y: 2022, seasons: [{ n: 1, y: 2022 }, { n: 2, y: 2025 }] };
assert.deepEqual(seasonOf(S, [2, 2, 0]), { tv: "Season 2", sn: 2, y: 2025 }); assert.deepEqual(seasonOf(S, [1, 2, 0]), { tv: "Seasons 1–2", y: 2025 }); assert.deepEqual(seasonOf(S, [0, 0]), { tv: "Series", y: 2022 }); assert.deepEqual(seasonOf({ y: 2021, limited: true, seasons: [{ n: 1, y: 2021 }] }, [0]), { tv: "Series", y: 2021 });
assert.deepEqual(readingOf([{ t: "Cinematographer Gris Jordana on Crafting “La Bola Negra”", u: "https://www.motionpictures.org/x", s: "The Credits (MPA)", p: "2026-10-01" }, { t: "The look of La Bola Negra", u: "https://www.cined.com/x", s: "CineD" }], "Gris Jordana").map((x) => [x.k, x.s]), [["Interview", "The Credits"], ["Feature", "CineD"]]);
{
  const w = { names: [{ id: "a-b", name: "Ann Bee", hints: [] }] }, words = { people: { "a-b": { w: [{ t: "Ann Bee on shooting Harbor Lights", u: "https://theasc.com/h", s: "ASC" }] } } }, prof = { profiles: { "a-b": { f: [["Harbor Lights", 2026]] } } }, now = Date.parse("2026-12-28");
  const p = pickTechniqueCandidates({ wl: w, words, prof, now, tv: { series: [{ t: "Harbor Lights", y: 2026, dop: ["Ann Bee"], seasons: [{ n: 1, s: "2026-10-01" }] }] } }); assert.equal(p.length, 1); assert.ok(p[0].tv, "a series is never filed as a film");
}
console.log("test-technique-guide: all passed");
