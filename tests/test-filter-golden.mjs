// Golden benchmark: deterministic filter precision, false rejects and false merges.
import "./tv-config-only.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { craftWords, filmGate, screen } from "../scripts/lib/classify.mjs";
import { cineVerdict } from "../js/cinegate.js";
import { clusterStories } from "../scripts/lib/cluster.mjs";
import { normalizeEntityName, canonicalEntityId } from "../scripts/lib/filter-v4.mjs";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixture = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/filter-golden.json"), "utf8"));
const now = Date.parse("2026-12-14T12:00:00Z");
let pass = 0, fail = 0, tp = 0, fp = 0, fn = 0, tn = 0, falseMerges = 0;
const check = (ok, label) => { if (ok) { pass++; console.log("  ok   " + label); } else { fail++; console.log("  FAIL " + label); } };
if (!Array.isArray(fixture.cases) || fixture.cases.length < 45) throw new Error("Golden fixture must contain at least 45 cases");
for (const item of fixture.cases.filter((x) => x.kind === "filter")) {
  const result = filmGate(item.input);
  const actual = !!result.ok;
  const expected = item.expect === "pass";
  if (actual && expected) tp++;
  else if (actual && !expected) fp++;
  else if (!actual && expected) fn++;
  else tn++;
  check(actual === expected, item.id + " expected " + item.expect + (result.why ? " (" + result.why + ")" : ""));
  check(!!result.filterTrace && result.filterTrace.action === (actual ? "accept" : "reject"), item.id + " exposes deterministic filterTrace");
  if (expected && actual && item.id === "filter-14") check(result.lane === "film_press", "actor-only cinematographer-voted award is demoted to film_press");
}
for (const item of fixture.cases.filter((x) => x.kind === "cinematography")) {
  const { t, trust, d = "" } = item.input, g = screen({ title: t, trust, dom: d }), v = g.ok ? cineVerdict({ id: item.id, t, d, s: d === "cinematography.com" ? "Cinematography.com: Lighting" : "Example" }) : null;
  const ok = !!(g.ok && v.keep), code = !g.ok ? g.code || "" : v.keep ? v.pillar : v.code;
  check(ok === (item.expect === "pass") && (!item.code || item.code.split("|").includes(code)), `${item.id} expected ${item.expect} ${item.code}, got ${ok ? "pass" : "fail"} ${code}: ${t}`);
}
for (const t of ["Studio Green Lights New Comedy", "Actor Takes First Shot at Directing", "Film Earns A+ Grade from Audiences", "New Book Sheds Light on Hollywood"]) check(!craftWords(t), "everyday words are no craft term: " + t);
for (const t of ["A lighting setup for two", "Shot on 35mm", "The DI grade of a period film", "ACES in practice"]) check(craftWords(t), "craft term: " + t);
for (const item of fixture.cases.filter((x) => x.kind === "pair")) {
  const stories = item.stories.map((x) => ({...x}));
  clusterStories(stories, now);
  const clustered = stories.length > 1 && stories.every((x) => x.cl && x.cl === stories[0].cl);
  const expectedCluster = item.expect !== "not-merge";
  check(clustered === expectedCluster, item.id + " expected " + item.expect);
  if (clustered) check(stories.every((x) => x.filterTrace?.clusterKey === stories[0].cl), item.id + " traces clusterKey for every member");
  if (!expectedCluster && clustered) falseMerges++;
  if (item.expect === "cluster" && clustered) {
    const rep = stories.find((x) => x.cr === 1) || stories[0];
    check(Array.isArray(rep.relatedCoverage) && rep.relatedCoverage.length === stories.length - 1, item.id + " preserves relatedCoverage links");
  }
}
check(normalizeEntityName("Łukasz Żal") === normalizeEntityName("Lukasz Zal"), "NFKD/Ł diacritic folding");
check(normalizeEntityName("Chae Jong-hyeop") === normalizeEntityName("Chae Jong-hyup"), "Korean hyup/hyeop romanization folding");
check(normalizeEntityName("Seo-jun") === normalizeEntityName("Su-jun"), "Korean eo/u romanization folding");
check(canonicalEntityId("Hong Kyung-pyo") === "hong-kyung-pyo", "canonical Watchlist alias resolves to stable DoP ID");
check(canonicalEntityId("홍경표") === "hong-kyung-pyo", "Korean Watchlist alias resolves to stable DoP ID");
const precision = tp + fp ? tp / (tp + fp) : 1;
const recall = tp + fn ? tp / (tp + fn) : 1;
console.log("\nGolden benchmark: " + pass + " passed, " + fail + " failed; " + fixture.cases.length + " cases");
console.log("Filter metrics: TP=" + tp + " FP=" + fp + " FN=" + fn + " TN=" + tn +
  " precision=" + (precision * 100).toFixed(2) + "% recall=" + (recall * 100).toFixed(2) +
  "% false-reject-count=" + fn + " false-merge-count=" + falseMerges);
if (fail) process.exit(1);
