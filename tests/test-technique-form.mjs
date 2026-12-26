// Technique cards from an issue (scripts/lib/technique-form.mjs)
import assert from "node:assert/strict";
import { fields, apply } from "../scripts/lib/technique-form.mjs";
const data = { v: 2, checked: "2026-01-01", films: [{ t: "New", y: 2026, dop: "Ann Lee", k: [{ n: "Kept", tp: ["Lens"], x: "k".repeat(70), src: [["S", "https://s.example/"]] }] }, { t: "Old", y: 1990, dop: "Bo Day", k: [] }] };
const watch = [{ id: "ann-lee", name: "Ann Lee", hints: [] }, { id: "bo-day", name: "Bo Day", hints: ["ko:보"] }], text = "The moon was filmed for real, with a very long still-photo lens on the big camera.";
const body = (o = {}) => `### Film\n\n${o.t || "Mid"}\n\n### Year\n\n${o.y || 2010}\n\n### Cinematographer\n\n${o.d || "bo day"}\n\n### Techniques\n\n${o.k || `Real moon\nTopics: lens, Night\n${text}\nSource: Kodak https://www.kodak.com/x\nSource: https://theasc.com/y\n\nSecond one\nTopics: In camera\n${text}\nSource: ASC https://theasc.com/y`}\n\n### Watch, listen and read (optional)\n\n${o.m || "_No response_"}`;
let r = apply(data, watch, fields(body().replace(/\n/g, "\r\n")));
assert.equal(r.added, 2); assert.deepEqual(r.data.films.map((f) => f.t), ["New", "Mid", "Old"]);
assert.deepEqual(r.data.films[1], { t: "Mid", y: 2010, dop: "Bo Day", k: [{ n: "Real moon", tp: ["Lens", "Night"], x: text, src: [["Kodak", "https://www.kodak.com/x"], ["theasc.com", "https://theasc.com/y"]] }, { n: "Second one", tp: ["In camera"], x: text, src: [["ASC", "https://theasc.com/y"]] }] });
r = apply(data, watch, fields(body({ t: "New", y: 2026, d: "Ann Lee", m: "Video | A talk | ASC | https://theasc.com/v" })));
assert.equal(r.total, 3); assert.equal(r.data.films[0].k[0].n, "Kept"); assert.equal(r.data.films[0].more.length, 1); assert.equal(data.films[0].k.length, 1, "the input is not changed");
const bad = (o, re) => assert.match((apply(data, watch, fields(body(o))).errors || []).join("; "), re);
bad({ d: "Nobody Known" }, /Watchlist/); bad({ y: "soon" }, /year/); bad({ k: `X\nTopics: Drone\n${text}\nSource: K https://k.com/` }, /"Drone" is not/); bad({ k: "X\nTopics: Lens\nshort\nSource: K https://k.com/" }, /61 to 299/);
bad({ k: `X\nTopics: Lens\n${text}\nSource: K http://k.com/` }, /https/); bad({ m: "just a title" }, /Kind/); bad({ t: "New", y: 2026, d: "Bo Day" }, /names Ann Lee/); bad({ t: "New", y: 2026, d: "Ann Lee", k: `Kept\nTopics: Lens\n${text}\nSource: K https://k.com/` }, /already/);
console.log("test-technique-form: all passed");
