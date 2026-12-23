#!/usr/bin/env node
// Reliability gate of the Camera & Lens pipeline: 20 real films, three independent runs, against reference equipment
// read elsewhere (tests/fixtures/camera-lens-benchmark.json). Required before a change of the pipeline is deployed.
// Every run asks the source again; nothing is cached and data/ is not touched. Exit 1 when the gate is not met.
//   node scripts/camera-lens-gate.mjs [--runs 3] [--out gate.json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveCinematecaFilmPage, parseCameraEntries, parseCinematecaTechnicalFields, reparseCachedGearRecord, isCameraBodyGear, isUsableGearValue, pageDirector, cinematecaTechnicalText } from "./enrich-camera-lens.mjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const RUNS = Number(arg("--runs", 3)), OUT = arg("--out", "");
const { films } = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/camera-lens-benchmark.json"), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LENS_WORD = /\blens(?:es)?\b|\b(?:prime|zoom|anamorphic|summilux|panatar|baltar|panchro|thalia)s?\b/i;

async function probe(f) {
  const t0 = Date.now(), r = { t: f.t, y: f.y, status: "", http: 0, url: "", director: "", raw: [], camera: [], lens: [], negative: [], aspectRatio: [], checkedAt: new Date().toISOString() };
  try {
    const p = await resolveCinematecaFilmPage(f);
    r.http = p.response.status; r.url = p.url; r.status = p.sourceStatus;
    if (p.sourceStatus === "SUCCESS") {
      r.raw = parseCameraEntries(p.html); r.director = pageDirector(p.html); r.technical = cinematecaTechnicalText(p.html).slice(0, 1500); r.h1 = (/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(p.html) || [])[1]?.replace(/<[^>]+>/g, "|");
      const usable = r.raw.filter(isUsableGearValue), g = reparseCachedGearRecord({ cameraEntries: usable });
      Object.assign(r, { camera: g.camera, lens: g.lens, notes: g.notes || [] }, parseCinematecaTechnicalFields(p.html));
      if (!/\bTechnical\b/i.test(p.html)) r.status = "PARSE_ERROR";
      else if (![r.camera, r.lens, r.negative, r.aspectRatio].some((x) => x.length)) r.status = "NO_DATA";
    }
  } catch (e) { r.status = e.sourceStatus || "PARSE_ERROR"; r.error = String(e.message).slice(0, 200); }
  r.ms = Date.now() - t0;
  return r;
}
const fold = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/gi, "l").toLowerCase();
const hit = (list, re) => list.some((v) => new RegExp(re, "i").test(v));
function judge(f, r) {
  const ok = r.status === "SUCCESS";
  return {
    camera: ok && f.camera.length ? [f.camera.filter((x) => hit(r.camera, x)).length, f.camera.length] : null,
    lens: ok && f.lens.length ? [f.lens.filter((x) => hit(r.lens, x)).length, f.lens.length] : null,
    // an item in the wrong field, and a value that the page did not state
    misfiled: [...r.camera.filter((v) => LENS_WORD.test(v)), ...r.lens.filter((v) => isCameraBodyGear(v))],
    invented: [...r.camera, ...r.lens].filter((v) => v.split(/\s+/).some((w) => !r.raw.join(" ").toLowerCase().includes(w.toLowerCase().replace(/series$/, "")))),
    // a film shoot names a stock or gauge (never another gauge than the reference); a digital one names none
    neg: ok && f.neg !== undefined ? (f.neg === null ? r.negative.length === 0 : r.negative.length > 0 && (!hit(r.negative, "\\bmm\\b") || hit(r.negative, "\\b" + f.neg + "\\s*mm"))) : null,
    director: ok && r.director ? f.dir.some((d) => d.split(" ").pop() && fold(r.director).includes(fold(d.split(" ").pop()))) : null,
    ar: ok && f.ar ? hit(r.aspectRatio, f.ar) : null,
  };
}
const all = [];
for (let n = 1; n <= RUNS; n++) {
  const run = [];
  for (const f of films) { run.push(await probe(f)); await sleep(1200); }
  all.push(run);
  console.log(`run ${n}: ` + Object.entries(run.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {})).map(([k, v]) => k + " " + v).join(", ") + `, ${Math.round(run.reduce((s, r) => s + r.ms, 0) / run.length)} ms a film`);
  if (n < RUNS) await sleep(20000);
}
const rows = films.map((f, i) => { const rs = all.map((x) => x[i]); const key = (r) => JSON.stringify([r.status, r.camera, r.lens, r.negative, r.aspectRatio]); return { f, rs, j: judge(f, rs[0]), same: new Set(rs.map(key)).size === 1 }; });
const sum = (k) => rows.reduce((a, r) => r.j[k] ? [a[0] + r.j[k][0], a[1] + r.j[k][1]] : a, [0, 0]);
const pct = ([a, b]) => b ? `${a}/${b} (${Math.round(100 * a / b)} %)` : "none";
const readable = rows.filter((r) => r.rs.every((x) => x.status === "SUCCESS" || x.status === "NO_DATA" && x.http === 200)).length;
const count = (k, v) => rows.filter((r) => r.j[k] === v).length;
const result = {
  films: films.length, runs: RUNS, readable, repeatable: rows.filter((r) => r.same).length, camera: sum("camera"), lens: sum("lens"),
  misfiled: rows.flatMap((r) => r.j.misfiled.map((v) => r.f.t + ": " + v)), invented: rows.flatMap((r) => r.j.invented.map((v) => r.f.t + ": " + v)),
  negative: [count("neg", true), count("neg", true) + count("neg", false)], aspectRatio: [count("ar", true), count("ar", true) + count("ar", false)],
};
const share = ([a, b]) => b ? a / b : 0;
const failures = [
  readable < 18 && `only ${readable} of ${films.length} pages were read in every run`,
  result.repeatable < films.length && "runs differ from one another",
  rows.some((r) => r.j.director === false) && "another director: " + rows.filter((r) => r.j.director === false).map((r) => r.f.t + " (" + r.rs[0].director + ")").join("; "),
  result.misfiled.length && "items in the wrong field: " + result.misfiled.join("; "),
  result.invented.length && "values the page does not state: " + result.invented.join("; "),
  share(result.camera) < 0.85 && "camera agreement " + pct(result.camera),
  share(result.lens) < 0.85 && "lens agreement " + pct(result.lens),
].filter(Boolean);
const md = [`### Camera & Lens gate: ${failures.length ? "NOT MET" : "met"}`, "", `Readable ${readable}/${films.length} · repeatable ${result.repeatable}/${films.length} · camera ${pct(result.camera)} · lens ${pct(result.lens)} · director confirmed ${count("director", true)}/${films.length} · negative ${pct(result.negative)} · aspect ratio ${pct(result.aspectRatio)}`, "",
  "| Film | Status by run | Camera | Lens | Negative | Aspect ratio | Agrees (camera, lens) |", "|---|---|---|---|---|---|---|",
  ...rows.map(({ f, rs, j }) => `| ${f.t} (${f.y}) | ${rs.map((r) => r.status).join(" / ")} | ${rs[0].camera.join("; ")} | ${rs[0].lens.join("; ")} | ${rs[0].negative.join("; ")} | ${rs[0].aspectRatio.join("; ")} | ${j.camera ? j.camera.join("/") : "–"}, ${j.lens ? j.lens.join("/") : "–"} |`), "", ...failures.map((x) => "- " + x)].join("\n");
console.log(md);
if (process.argv.includes("--source-text")) for (const r of all[0]) console.log("SOURCE " + JSON.stringify([r.t, r.http, r.error || "", r.url, r.h1, r.director, r.raw, r.technical]));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), result, failures, runs: all }, null, 1));
process.exit(failures.length ? 1 : 0);
