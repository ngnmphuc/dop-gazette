// Automation policy: a failed or cancelled run is never started again by the project itself, and a publication is only
// reported when the live site serves it. Static checks of the workflows, and verify-live.sh against a local server.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fails = [];
const check = (ok, msg) => { console.log((ok ? "  ok   " : "  FAIL ") + msg); if (!ok) fails.push(msg); };
const code = (f) => fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
const wf = fs.readdirSync(path.join(ROOT, ".github/workflows")).filter((f) => /\.ya?ml$/.test(f)).map((f) => ".github/workflows/" + f);
const sh = fs.readdirSync(path.join(ROOT, "scripts")).filter((f) => f.endsWith(".sh")).map((f) => "scripts/" + f);
const RERUN = /gh\s+run\s+rerun|\/rerun(?:-failed-jobs)?\b|re-?run-failed|nick-(?:fields|invision)\/retry/i;
for (const f of [...wf, ...sh]) if (RERUN.test(code(f))) check(false, f + " reruns a finished run");
check(true, wf.length + " workflows and " + sh.length + " scripts read");
for (const f of wf) {
  const s = code(f);
  if (/workflow_run:/.test(s)) check(!/conclusion\s*==\s*'?(?:failure|cancelled|timed_out)/.test(s), f + " does not start work because a run failed or was cancelled");
}
// 24 Dec 2026: GitHub keeps one waiting job per group, so the next gather run cancelled a books, profiles or Home Video
// save waiting in the gather queue; and a save holding that queue waited for the gather runs queued behind it.
for (const f of ["update-books.yml", "update-dop-profiles.yml", "update-dop-words.yml", "update-home-video.yml"]) {
  const s = code(".github/workflows/" + f);
  check(!/gazette-data-writer/.test(s) && /save-books\.sh|save-data-files\.sh/.test(s) && /wait-gather\.sh|no gather/.test(s), f + " saves outside the gather queue, after waiting for running gathers, with a lease");
}
const keep = code(".github/workflows/keepalive.yml");
check(/created_at >=/.test(keep) && !/conclusion/.test(keep), "the schedule keeper counts any run of a slot, whatever its result: a failed or cancelled one is not replaced");
const alert = code("scripts/alert.sh");
check(/= "failure" \] \|\| exit 0/.test(alert) && /timed_out/.test(alert) && !/dispatches/.test(alert), "alerts report failures and time-outs, not cancellations, and start nothing");
const gather = code("scripts/gather-run.sh");
const update = code(".github/workflows/update.yml");
check(keep.includes('-f "inputs[mode]=$2" -f "inputs[scheduled_fallback]=true"') &&
  /scheduled_fallback:\s*description: [^\n]+\s+type: boolean\s+default: false/.test(update),
  "keeper identifies fallback dispatches without changing full/live, manual runs default to explicit refresh");
for (const [flag, tag] of [["FORCE_FESTIVAL_REFRESH", "gather"], ["CAMERA_LENS_FORCE", "camera-refresh"]]) {
  const line = update.split("\n").find((l) => l.trim().startsWith(flag + ":"));
  const expected = "(github.event_name == 'workflow_dispatch' && !inputs.scheduled_fallback) || (github.event_name == 'push' && contains(github.event.head_commit.message, '[" + tag + "]'))";
  check(line?.trim() === flag + ": $" + "{{ " + expected + " }}", flag + " only on explicit dispatch or [" + tag + "] push");
}
check(gather.includes("node scripts/festivals.mjs --if-stale") && update.includes('if [ "$FORCE_FESTIVAL_REFRESH" = "true" ]') &&
  update.includes('FEST_CMD="node scripts/festivals.mjs"') &&
  /if \(process\.argv\.includes\("--if-stale"\)\) \{[\s\S]*?age < 6 \* 3600000/.test(code("scripts/festivals.mjs")),
  "an explicit --if-stale uses the six-hour cache even during workflow_dispatch");
check(/verify-live\.sh/.test(gather) && gather.indexOf("scripts/publish.sh || fail") < gather.indexOf("verify-live.sh"), "gather runs check the live site after publishing");
let body = "old code:1";
const srv = http.createServer((q, r) => { r.writeHead(200); r.end(body + "\n"); }).listen(0);
await new Promise((r) => srv.once("listening", r));
const run = () => new Promise((res) => spawn("bash", [path.join(ROOT, "scripts/verify-live.sh"), "new code:2"], { env: { ...process.env, NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1", LIVE_URL: "http://127.0.0.1:" + srv.address().port + "/", LIVE_TRIES: "2", LIVE_WAIT: "0" } }).on("close", res));
check(await run() === 1, "a site that still serves the previous build is reported as stale");
body = "new code:2";
check(await run() === 0, "a site that serves the build is reported as live");
srv.close();
console.log(fails.length ? "Workflow policy: " + fails.length + " failures" : "Workflow policy: all passed");
process.exit(fails.length ? 1 : 0);
