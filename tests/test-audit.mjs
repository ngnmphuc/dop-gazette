// Regression test for scripts/audit-data.mjs: a consistent archive passes; each kind of drift the incident review of
// 7–11 Dec 2026 asked about is detected, and the message names the layer (archive / feed-index / search-index / id-map).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const AUDIT = path.resolve("scripts/audit-data.mjs");
let failed = 0;
const ok = (c, m) => { console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) failed++; };
const w = (f, j) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(j)); };
const mk = (day, n, p) => Array.from({ length: n }, (_, i) => ({ id: `f${p}${String(i).padStart(9, "0")}`.slice(0, 11).padEnd(11, "0"), t: `Story ${day} #${i}`, u: `https://example.com/${day}/${i}`, d: day }));

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "audit-"));
  const days = { "2026-12-09": mk("2026-12-09", 3, "a"), "2026-12-08": mk("2026-12-08", 2, "b"), "2026-11-30": mk("2026-11-30", 4, "c") };
  const feed = path.join(root, "feed");
  for (const [d, s] of Object.entries(days)) w(path.join(feed, "days", d + ".json"), s);
  const all = Object.values(days).flat(), dayOf = {};
  for (const [d, s] of Object.entries(days)) for (const x of s) dayOf[x.id] = d;
  w(path.join(feed, "index.json"), { updatedAt: "2026-12-09T10:00:00Z", total: all.length, last: {}, days: Object.keys(days).sort().reverse().map((d) => [d, days[d].length]) });
  const byMonth = {};
  for (const x of all) (byMonth[dayOf[x.id].slice(0, 7)] ||= []).push({ id: x.id, t: x.t, d: dayOf[x.id] });
  for (const [m, a] of Object.entries(byMonth)) w(path.join(feed, "search", m + ".json"), a);
  w(path.join(feed, "search", "index.json"), { v: 2, months: Object.entries(byMonth).map(([m, a]) => [m, a.length]).sort().reverse(), total: all.length, listed: all.length, first: "2026-11-30", last: "2026-12-09", days: 3, missing: [] });
  const shards = {};
  for (const x of all) (shards[x.id[1]] ||= {})[x.id] = dayOf[x.id];
  for (const [k, m] of Object.entries(shards)) w(path.join(feed, "id-map", k + ".json"), m);
  w(path.join(feed, "latest.json"), all.slice(0, 3));
  return { root, feed };
}
const run = (root) => { const r = spawnSync(process.execPath, [AUDIT, "--root", root], { encoding: "utf8" }); return { code: r.status, out: r.stdout }; };
const has = (o, layer) => o.out.includes(`[${layer}]`);

{ const { root } = fixture(); const r = run(root); ok(r.code === 0, "consistent archive: audit passes"); }

// The 9 Dec archive starts on 8 Dec at 17:00 UTC, midnight in Vietnam.
{
  const { root, feed } = fixture();
  const file = path.join(feed, "index.json"), index = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const [updatedAt, stale] of [["2026-12-08T16:59:59Z", true], ["2026-12-08T17:00:00Z", false], ["2026-12-09T01:46:00+07:00", false]]) {
    w(file, { ...index, updatedAt });
    const result = run(root);
    ok(result.code === 0 && result.out.includes("updatedAt not before the newest day") === stale, "archive day compared in Vietnam time at " + updatedAt);
  }
}

// 1. The 9 Dec case: the archive has the day, feed/index.json stops at 8 Dec
{ const { root, feed } = fixture(); const i = JSON.parse(fs.readFileSync(path.join(feed, "index.json"), "utf8")); i.days = i.days.filter((d) => d[0] !== "2026-12-09"); i.total -= 3; w(path.join(feed, "index.json"), i);
  const r = run(root); ok(r.code === 1 && has(r, "feed-index") && /day 2026-12-09 listed/.test(r.out), "archive day missing from feed index: reported by name"); }
// 2. Total that does not match the days
{ const { root, feed } = fixture(); const i = JSON.parse(fs.readFileSync(path.join(feed, "index.json"), "utf8")); i.total = 900; w(path.join(feed, "index.json"), i);
  const r = run(root); ok(r.code === 1 && /total = sum of days/.test(r.out), "stale total: reported"); }
// 3. A day whose count changed after the index was written
{ const { root, feed } = fixture(); const f = path.join(feed, "days", "2026-12-09.json"); const j = JSON.parse(fs.readFileSync(f, "utf8")); j.push({ id: "fffffffffff", t: "new", u: "https://example.com/n" }); w(f, j);
  const r = run(root); ok(r.code === 1 && has(r, "feed-index"), "day count differs from index: reported"); }
// 4. Search index referencing a story that is not in the archive (dangling)
{ const { root, feed } = fixture(); const f = path.join(feed, "search", "2026-12.json"); const j = JSON.parse(fs.readFileSync(f, "utf8")); j[0].id = "f9999999999"; w(f, j);
  const r = run(root); ok(r.code === 1 && /dangling reference/.test(r.out), "search entry for a story that no longer exists: reported"); }
// 5. Story lost from the search month file (incremental update dropped it)
{ const { root, feed } = fixture(); const f = path.join(feed, "search", "2026-12.json"); const j = JSON.parse(fs.readFileSync(f, "utf8")); j.pop(); w(f, j);
  const r = run(root); ok(r.code === 1 && has(r, "search-index"), "story dropped from search month: reported"); }
// 6. Duplicate id across two days (a retry that re-added a story)
{ const { root, feed } = fixture(); const f = path.join(feed, "days", "2026-12-08.json"); const j = JSON.parse(fs.readFileSync(f, "utf8")); j.push({ ...JSON.parse(fs.readFileSync(path.join(feed, "days", "2026-12-09.json"), "utf8"))[0] }); w(f, j);
  const r = run(root); ok(r.code === 1 && /unique id across days/.test(r.out), "same id on two days: reported"); }
// 7. Broken JSON day file
{ const { root, feed } = fixture(); fs.writeFileSync(path.join(feed, "days", "2026-12-08.json"), "{ not json"); const r = run(root); ok(r.code === 1 && has(r, "archive"), "corrupt day file: reported"); }
// 8. Deep link: id missing from the id-map
{ const { root, feed } = fixture(); for (const f of fs.readdirSync(path.join(feed, "id-map"))) fs.unlinkSync(path.join(feed, "id-map", f));
  const r = run(root); ok(r.code === 1 && has(r, "id-map"), "id-map missing: reported (#read- links would not open)"); }
// 8b. --repair-feed-index recomputes days and total from the archive (the 9 Dec case), then the audit passes
{ const { root, feed } = fixture(); const f = path.join(feed, "index.json"); const i = JSON.parse(fs.readFileSync(f, "utf8")); i.days = i.days.slice(1); i.total = 900; w(f, i);
  spawnSync(process.execPath, [AUDIT, "--root", root, "--repair-feed-index"]); const j = JSON.parse(fs.readFileSync(f, "utf8"));
  ok(run(root).code === 0 && j.total === 9 && j.days[0][0] === "2026-12-09" && j.updatedAt === i.updatedAt, "--repair-feed-index restores the missing day and total, keeps updatedAt"); }
// 9. Report file is written and machine-readable
{ const { root } = fixture(); const out = path.join(root, "r.json"); spawnSync(process.execPath, [AUDIT, "--root", root, "--out", out]); const j = JSON.parse(fs.readFileSync(out, "utf8")); ok(j.ok === true && j.counts.stories === 9 && j.newestDay === "2026-12-09", "audit-report.json written (ok, counts, newestDay)"); }

console.log(failed ? `Audit test: ${failed} failures` : "Audit test: all passed");
process.exit(failed ? 1 : 0);
