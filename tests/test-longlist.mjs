// The BAFTA longlist reader (scripts/lib/longlist.mjs): three page layouts, agreement between outlets, credits
import assert from "node:assert/strict";
import { parseLonglist, agree, creditsIndex } from "../scripts/lib/longlist.mjs";
const cam = ["Film One", "Die, My Film", "F1", "Father’s Night", "Sirāt", "Red & Blue"], best = ["Film One", "F1", "Sirāt", "Other Film", "Last Film"];
const dirs = [["Ann Lee", "Film One"], ["Bo Day", "F1"], ["Cy Oh", "Sirāt"], ["Di Ray", "Other Film"], ["Ed Moe", "Last Film"]];
// TheWrap: bold heading and an explanation in one paragraph, then a list in quotation marks
const A = (c = cam) => `<p>BAFTA longlists.</p><p><strong>BEST FILM</strong><br /><em>Ten films will advance in this category. 200 films were submitted.</em></p><ul>${best.map((f) => `<li>“${f}”</li>`).join("")}</ul><hr/>
<p><strong>DIRECTOR</strong><br/><em>Members vote to determine the longlist.</em></p><ul>${dirs.map(([w, f]) => `<li>${w}, “${f}”</li>`).join("")}</ul><hr/>
<p><strong>CINEMATOGRAPHY</strong><br /><em>Ten films will advance in the Cinematography category.</em></p><ul> ${c.map((f) => `<li>“${f}”</li>`).join(" ")} </ul><p><strong>COSTUME DESIGN</strong></p><ul><li>“F1”</li></ul>`.replace(/ & /g, " &amp; ");
// AwardsDaily: headings as paragraphs, films in one paragraph with line breaks, an advert in between
const B = `<p class="a"><strong>Best Film</strong></p><p><em>${best.join("<br />\n ")}</em></p><div id="ad"></div><p><strong>Director</strong></p><p>${dirs.map(([w, f]) => `${w}, <em>${f}</em>`).join("<br />")}</p>
<p><strong>Cinematography</strong></p><p><em>${cam.join("<br /> ").replace("Father’s", "Father's").replace(" & ", " &amp; ")}</em></p><div><strong>Editing</strong></div><p>Read more about the longlist.</p>`;
// BroadwayWorld: bullets as characters
const C = `<div>CINEMATOGRAPHY<br>${cam.map((f) => "• " + f).join("<br>")}<br>COSTUME DESIGN<br>• F1</div>`;
const a = parseLonglist(A()), b = parseLonglist(B), c = parseLonglist(C);
assert.deepEqual(a.Cinematography.map((x) => x.film), cam); assert.equal(b.Cinematography.length, 6); assert.deepEqual(c.Cinematography.map((x) => x.film), cam);
assert.deepEqual(a.Director[0], { film: "Film One", who: "Ann Lee" }); assert.deepEqual(b.Director, a.Director);
assert.ok(!a["Costume Design"], "a list of one film is not a longlist");
const P = (site, lists) => ({ site, url: "https://" + site, lists });
let r = agree([P("a", a), P("b", b), P("c", c)]);
assert.deepEqual(r.categories.map((x) => x.name), ["Cinematography", "Best Film", "Director"]); assert.ok(r.categories[0].camera);
r = agree([P("a", parseLonglist(A([...cam.slice(0, 5), "Wrong Film"]))), P("b", b)]);
assert.ok(!r.categories.some((x) => x.camera) && r.split.Cinematography, "outlets that disagree: nothing is stored"); assert.deepEqual(r.split.Cinematography[0].only, ["Wrong Film"]);
assert.ok(!agree([P("a", a), P("a", a)]).categories.length, "one outlet twice is one outlet");
assert.deepEqual(agree([P("a", a)]).categories, []);
assert.deepEqual(parseLonglist("<p>Cinematography</p><p>The longlist is out.</p><p>One film leads with 16 mentions across the categories this year.</p>"), {});
const who = creditsIndex({ "Film One (2026 film)": { dop: ["Kim Ro"], rel: "2026-05-01" }, "F1 (film)": { dop: ["A B"], rel: "2025-06-01" }, "F1 (2026 film)": { dop: ["C D"] }, "Sirāt": { dop: ["Old Man"], rel: "1990-01-01" } }, [{ year: 2027, categories: [{ camera: true, nominees: [{ film: "Other Film", cinematographer: "V W" }] }] }], 2027);
assert.equal(who("Film One"), "Kim Ro"); assert.equal(who("F1"), "", "two films of one title: no guess"); assert.equal(who("Sirāt"), ""); assert.equal(who("Other Film"), "V W");
console.log("test-longlist: all passed");
