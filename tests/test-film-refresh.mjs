// How often a film's facts are read again (scripts/lib/film-refresh.mjs) and the hand-read cameras. node tests/test-film-refresh.mjs
import fs from "node:fs";
import { wikiPoster } from "../scripts/lib/util.mjs";
import { complete, inCinemas, refreshDays } from "../scripts/lib/film-refresh.mjs";
let bad = 0; const ok = (c, m) => { console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) bad++; };
const now = new Date("2026-12-24T00:00:00Z");
const full = { dop: ["A B"], dir: ["C D"], g: ["Drama"], img: "https://x/y.jpg", im: "tt1", ir: 7, rt: "90%", gro: "$10 million" };
ok(refreshDays({ ...full, rel: "2026-12-01" }, now) === 2, "in cinemas: every other day, even when complete (box office)");
ok(refreshDays({ ...full, rel: "2025-12-01" }, now) === Infinity, "out of cinemas and complete: not read again");
ok(refreshDays({ ...full, gro: "", rel: "2026-02-01" }, now) === 7 && refreshDays({ ...full, dop: [], rel: "2026-02-01" }, now) === 3, "something missing: asked again until complete");
ok(refreshDays({ ...full, rt: "", rel: "2020-02-01" }, now) === 60, "an old film with a gap: rarely");
ok(!inCinemas({ rel: "2026-11-01", wts: { th: "2026-11-01", svod: "2026-12-10" } }, now) && inCinemas({ wts: { th: "2026-12-30" } }, now), "streaming ends the run; the week before release counts");
ok(!complete({ ...full, groW: "", gro: "" }) && complete(full), "complete needs a box office figure");
const W = "https://upload.wikimedia.org/wikipedia/";
ok(wikiPoster({ thumbnail: { source: W + "en/1/1e/P.jpg?utm=1" } }) === W + "en/1/1e/P.jpg?utm=1" && wikiPoster({ thumbnail: { source: "https://thumb.example/P.jpg" }, original: { source: W + "en/a/a7/Skyfall.jpg", width: 258, height: 387 } }) === W + "en/a/a7/Skyfall.jpg" && wikiPoster({ original: { source: W + "commons/a/a7/Big.jpg", width: 4000, height: 6000 } }) === "" && wikiPoster(null) === "", "posters: the resized picture, else the small original; never a large free file");
const C = JSON.parse(fs.readFileSync(new URL("../config/camera-lens-curated.json", import.meta.url), "utf8")).films;
ok(C.length > 0 && C.every((f) => f.t && f.dop && /^https:\/\//.test(f.source) && Array.isArray(f.camera) && Array.isArray(f.lens) && f.camera.length + f.lens.length > 0), "hand-read cameras: each film with its cinematographer and the page that states it (" + C.length + ")");
process.exit(bad ? 1 : 0);
