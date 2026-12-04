// Unit checks for config/overrides.json handling (scripts/lib/overrides.mjs) and config/filter-rules.json (classify.mjs)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadOverrides, overrideOf, applyOverride } from "../scripts/lib/overrides.mjs";
import { FR, RULES, hasStrong, ruleAdjust } from "../scripts/lib/classify.mjs";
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
console.log(fail ? `Overrides/rules: ${fail} failures` : "Overrides/rules: all passed");
process.exit(fail ? 1 : 0);
