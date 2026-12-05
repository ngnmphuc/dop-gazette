// Unit checks for config/overrides.json handling (scripts/lib/overrides.mjs) and config/filter-rules.json (classify.mjs)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadOverrides, overrideOf, applyOverride } from "../scripts/lib/overrides.mjs";
import { FR, RULES, hasStrong, ruleAdjust, kindOf } from "../scripts/lib/classify.mjs";
let fail = 0;
const check = (ok, what) => { console.log((ok ? "  ok   " : "  FAIL ") + what); if (!ok) fail++; };
const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovr-"));
fs.mkdirSync(path.join(root, "config"));
fs.writeFileSync(path.join(root, "config", "overrides.json"), JSON.stringify({ items: [
  { id: "f0123456789", k: "Interview", tg: ["lens", "bogus"], n: ["Roger Deakins"] },
  { url: "https://example.com/story?utm_source=x", hidden: true },
  { id: "bad-id", k: "Interview" },
  { id: "fabcdefabcd", k: "Nonsense" },
] }));
const O = loadOverrides(root);
check(O.size === 2 && O.bad.length === 2, `rules loaded: ${O.size}, rejected: ${O.bad.length}`);
const a = { id: "f0123456789", k: "News", tg: ["gear"], u: "https://a.com/x" };
check(applyOverride(a, overrideOf(O, a)) && a.k === "Interview" && a.tg.join() === "lens" && a.n[0] === "Roger Deakins" && a.ov === 1, "override by id sets type, tags (known only) and DoPs");
const b = { id: "f1111111111", k: "News", u: "https://example.com/story" };
check(applyOverride(b, overrideOf(O, b)) && b.hid === 1, "override by URL (tracking parameters ignored) hides a story");
check(!applyOverride(a, overrideOf(O, a)), "applying the same rule twice changes nothing");
check(overrideOf(O, { id: "f9999999999", u: "https://other.com" }) === null, "no rule, no change");
fs.rmSync(root, { recursive: true, force: true });
// Filter rules
check(RULES >= 4 && FR.tier1.terms.length > 0, `filter rules loaded (version ${RULES}, ${FR.tier1.terms.length} tier-1 terms)`);
check(hasStrong("Meet the focus puller behind Dune") && !hasStrong("The first act of the play"), "tier-1 terms count as cinematography terms");
check(ruleAdjust("Best promo code for camera bags", "").drop === true, "a headline penalty at dropAt drops the story");
check(ruleAdjust("How the color grading was done", "How the color grading was done").add === FR.tier2.weight, "tier-2 words add their weight");
// Cinematography-first (5 Dec 2026): politics, casting, streaming lists, film music and celebrity features stay
// out of the cinematography stream but are not dropped from the film press; casting is never behind-the-scenes
for (const t of ["Trump Signs Order Renaming San Bernardino National Forest After John Wayne", "Lily Collins to Star as Audrey Hepburn in Gia Coppola’s ‘Golightly’", "29 Best Movies New to Streaming in December", "Inside the Truly Unique Score of 'Behemoth!' w/Tony Gilroy & Composers", "Behind the Cover: Taylor Swift & THR's Women in Entertainment Issue"]) {
  const r = ruleAdjust(t, t);
  check(r.notCine && !r.drop, `kept out of the cinematography stream only: ${t.slice(0, 50)}`);
}
check(!ruleAdjust("Greig Fraser on lighting Dune: Part Three", "").notCine, "a cinematography headline is not penalised");
check(kindOf("Lily Collins to Star as Audrey Hepburn in Gia Coppola’s ‘Golightly’", "the 'Breakfast at Tiffany's' making of adaptation", "text") !== "BTS", "casting news is not behind-the-scenes");
check(kindOf("Gia Coppola to Direct Lily Collins in ‘Golightly’ Film About Making Of ‘Breakfast At Tiffany’s’", "", "text") !== "BTS", "a making-of film announcement is not behind-the-scenes");
check(kindOf("Behind the scenes of Dune with Greig Fraser", "", "text") === "BTS", "real behind-the-scenes stays BTS");
console.log(fail ? `Overrides/rules: ${fail} failures` : "Overrides/rules: all passed");
process.exit(fail ? 1 : 0);
