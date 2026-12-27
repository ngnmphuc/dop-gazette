import assert from "node:assert/strict";
import fs from "node:fs";
import { unsafeFile } from "../scripts/lib/unsafe-files.mjs";
const list = JSON.parse(fs.readFileSync(new URL("../config/unsafe-files.json", import.meta.url))).films, day = "2026-12-27", tor = (...src) => ({ ok: true, src });
const art = { t: "Artificial", y: 2026, imdb: "tt37171180", pvod: "2027-02-09", tor: tor("A", "B", "C") };
assert.equal(unsafeFile(art, list, day), "reported as malware"); assert.equal(unsafeFile(art, list, "2027-02-10"), "", "after the home release");
assert.ok(unsafeFile({ t: "Digger", y: 2026, imdb: "tt1", tor: tor("A") }, list, day)); assert.equal(unsafeFile({ t: "Digger", y: 2026, imdb: "tt1", vod: { date: "2026-12-20" }, tor: tor("A") }, list, day), "");
assert.equal(unsafeFile({ t: "Artificial", y: 2026, tor: { ok: false } }, list, day), "");
console.log("test-unsafe-files: all passed");
