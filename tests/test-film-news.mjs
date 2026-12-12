#!/usr/bin/env node
// Film News editorial gate (classify.mjs filmGate v5 → film-news.mjs filmNewsCheck), no network.
// tests/fixtures/film-news-cases.json: real film press headlines labelled by hand, and synthetic cases per group of the
// editorial brief (projects, filmmakers, cinematographers, production, festivals, industry, scripted-TV craft, casting,
// private life, gossip, fashion, unscripted TV, guides, promotions, predictions, music, keyword traps, no-keyword film
// news, and the shieldApplied regression). Synthetic cases must all pass. Real cases: every miss is listed; the run
// fails when the real-case accuracy falls under 95 % or a miss is not marked "known".
// Plus reason codes and structure checks.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { filmGate } from "../scripts/lib/classify.mjs";
import { filmNewsCheck, KEEP_CODES, DROP_CODES } from "../scripts/lib/film-news.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const F = JSON.parse(fs.readFileSync(path.join(ROOT, "tests", "fixtures", "film-news-cases.json"), "utf8"));
let pass = 0, fail = 0;
const check = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL " + m); } };
const run = (c) => filmGate({ t: c.t, te: c.te || "", x: c.x || "", d: c.d || "" });

// Synthetic: all must pass
const groups = {};
for (const c of F.synthetic) {
  const g = run(c), got = g.ok ? "keep" : "drop";
  groups[c.group] = groups[c.group] || [0, 0];
  groups[c.group][got === c.expect ? 0 : 1]++;
  check(got === c.expect, `[${c.group}] expected ${c.expect}, got ${got} (${g.code}): ${c.t}`);
  check(g.ok ? KEEP_CODES.includes(g.code) : DROP_CODES.includes(g.code), `[${c.group}] reason code "${g.code}" is a known code: ${c.t}`);
}
// Real headlines
let ok = 0, unknownMiss = 0;
const misses = [];
for (const c of F.real) {
  const g = run(c), got = g.ok ? "keep" : "drop";
  if (got === c.expect) { ok++; continue; }
  misses.push(`${c.known ? "known " : ""}${c.expect === "keep" ? "false negative" : "false positive"} (${g.code}): ${c.te || c.t}`);
  if (!c.known) unknownMiss++;
}
const acc = ok / F.real.length;
check(acc >= 0.95, `real-headline accuracy ${(acc * 100).toFixed(1)} % ≥ 95 %`);
if (misses.length) { console.log(`  Real-headline misses (${misses.length}):`); for (const m of misses) console.log("    " + m); }
check(unknownMiss === 0, `every real-headline miss is marked "known" in the fixture (${unknownMiss} unmarked)`);

// Structure: hard exclusions win over a craft name, a craft word, a pure craft source and a film word
for (const [t, d] of [
  ["Cinematographer Roger Deakins Spotted on Date With Mystery Woman", "ew.com"],
  ["Mark Lee Ping-bing Fans React to Viral Photo", "britishcinematographer.co.uk"],
  ["Anamorphic Lens Maker’s Founder Arrested on Fraud Charges, Film Industry Shocked", "variety.com"],
]) { const g = run({ t, d }); check(!g.ok && /^irrelevant_/.test(g.code), `an exclusion is never lifted by a craft or film signal: ${t} (${g.code})`); }
// The filterTrace carries the reason; uncertain only for undecided stories from specialist outlets
const u = filmGate({ t: "Thoughts on a Long Year", d: "variety.com" }), v = filmGate({ t: "Thoughts on a Long Year", d: "example.com" });
check(!u.ok && u.code === "insufficient_film_context" && u.uncertain === true && u.filterTrace.uncertain === true, "an undecided story from a specialist outlet is marked uncertain");
check(!v.ok && v.uncertain === false, "an undecided story elsewhere is not marked uncertain");
const k = filmGate({ t: "Neon Acquires ‘Sirât’ After Cannes Premiere", d: "deadline.com" });
check(k.ok && k.filterTrace.matchedRules[0] === k.code && k.filterTrace.action === "accept", "an accepted story records its reason code in filterTrace.matchedRules");
// Quoted film titles do not trigger exclusions ("Kiss", "Wedding" in a title)
check(run({ t: "‘The Wedding Banquet’ Remake Wraps Filming in Seattle", d: "deadline.com" }).ok, "a quoted title containing an excluded word is not excluded");
// The description supports a named film, never a personal-life headline
check(!run({ t: "Chelsea Handler shares personal life update", x: "A film, movie and cinema podcast description.", d: "youtube.com" }).ok, "a description never rescues a personal-life headline");
check(filmNewsCheck({ title: "Sofia Coppola and Kirsten Dunst Reunite", desc: "The pair will make a new feature film, which begins production in Rome next year." }).ok, "the description supports a headline that names filmmakers");

console.log("Groups:", Object.entries(groups).map(([g, [a, b]]) => `${g} ${a}/${a + b}`).join(", "));
console.log(`Film News test: ${pass + fail} checks, ${pass} passed, ${fail} failed · ${F.synthetic.length} synthetic + ${F.real.length} real headlines (${ok} right, ${misses.length} misses)`);
process.exit(fail ? 1 : 0);
