// Award watch test (CI): node tests/test-award-watch.mjs
// scripts/award-watch.mjs on fixtures in a temporary directory: which editions are "under way", how nominee strings
// are split, crew lists and non-cinematography prizes left out, existing names only get the award record, other
// spellings match, similar names are never merged, winners update, and a second run changes nothing.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const W = fs.mkdtempSync(path.join(os.tmpdir(), "award-watch-"));
fs.mkdirSync(path.join(W, "data"));
const fails = [];
const check = (ok, msg) => { console.log((ok ? "  ok   " : "  FAIL ") + msg); if (!ok) fails.push(msg); };
const NOW = "2026-12-05T12:00:00Z";
const cine = (a, who, film, winner = false) => ({ a, who, film, winner });
const fest = {
  festivals: [
    { id: "bsc", year: 2027, short: "BSC", start: "2027-02-01", cine: [
      cine("Cinematography In A Short Film (BSC Club)", "Short Winner", "Short", true),
      cine("Cinematography In A Short Film (Undergraduate Student)", "Student One", "A"),
      cine("Cinematography In A Short Film (Postgraduate Student)", "Student Two", "B"),
      { ...cine("Best Cinematography", "Early Name", "C"), stage: "shortlist" },
      cine("Cinematography in a Feature Film", "Feature Winner", "D", true),
      cine("Cinematography In A Television Drama (International/Streaming)", "Drama Nominee", "E"),
    ] },
    { id: "aacta", year: 2027, start: "2027-01-15", cine: [
      cine("Best Cinematography in Television", "Factual Crew", "The Jury: Skeleton in the Garden"),
      { ...cine("Best Cinematography", "Short Form", "F"), format: "Short Form" },
    ] },
    { id: "local", year: 2027, start: "2027-01-15", cine: [cine("Best Cinematography", "Local Name", "G")] },
    { id: "critics-choice", name: "Critics Choice Awards", short: "Critics Choice", year: 2027, start: "2027-01-03", end: "2027-01-03", cine: [
      cine("Best Cinematography", "Linus Sandgren", "Dune: Part Three"),
      cine("Best Cinematography", "Gris Jordana", "La bola negra"),
      cine("Best Cinematography", "Kyung-pyo Hong", "Hope"), // an other spelling of a watchlist name
      cine("Best Cinematography", "Linus Sandgreen", "Fake Film"), // similar to Linus Sandgren: a different person
    ] },
    { id: "efa", name: "European Film Awards", short: "", year: 2027, start: "", end: "", cine: [cine("European Cinematographer", "Frank van den Eeden and Łukasz Żal", "Coward")] }, // dates from upcoming
    { id: "golden-horse", name: "Golden Horse Awards", short: "Golden Horse", year: 2026, start: "2026-11-22", end: "2026-11-22", cine: [cine("Best Cinematography", "Yu Jing-pin", "A", true)] },
    { id: "cesar", name: "Old Awards", year: 2026, start: "2026-03-01", end: "2026-03-01", cine: [cine("Best Cinematography", "Old Nominee", "X")] }, // ended 9 months ago
    { id: "oscars", name: "Far Awards", year: 2027, start: "2027-03-14", end: "2027-03-14", cine: [cine("Best Cinematography", "Far Nominee", "Y")] }, // 99 days away
    { id: "bafta", name: "Ancient Awards", year: 2025, start: "2025-03-01", end: "2025-03-01", cine: [cine("Best Cinematography", "Ancient Nominee", "X")] },
    { id: "goya", name: "Later Awards", year: 2027, start: "2027-06-14", end: "2027-06-14", cine: [cine("Best Cinematography", "Later Nominee", "Y")] }, // 190 days away
    { id: "creative-emmys", name: "Creative Emmys", year: 2026, start: "2026-12-20", end: "2026-12-20", cine: [
      cine("Outstanding Cinematography for a Reality Program", "A One, B Two, C Three, D Four, E Five and F Six (CBS)", ""), // crew list
      cine("Outstanding Cinematography for a Series (One Hour)", '"Episode 4" Geoff Thomas and Cian O\'Clery (Netflix)', ""),
      cine("Lifetime Achievement", "Honorary Person", ""), // not a camera prize
    ] },
    { id: "prix-afc", name: "TV Awards", year: 2026, media: "TV", start: "2026-05-01", end: "2026-05-01", cine: [cine("Best Cinematography of a Series", "Series Nominee", "S"), cine("Best Cinematography of a Series", "Timothy Grucza, Jeremy Gould, Nick Kraus", "S2"), cine("Outstanding Cinematography for a Reality Program", "Reality Camera", "R")] },
    { id: "bifa", name: "No Date", year: 2027, start: "", end: "", cine: [cine("Best Cinematography", "Dateless Nominee", "Z")] },
  ],
  announced: [{ id: "spirit", name: "Announced Awards", year: 2027, start: "2027-03-14", end: "2027-03-14", cine: [cine("Best Cinematography", 'Karl Someone, ASC, BVK for "The Film" (Netflix)', "Z")] }],
  upcoming: [{ id: "efa", year: 2027, start: "2027-01-16", end: "2027-01-16" }],
};
const wl = { note: "test", perRun: 10, names: [
  { hints: [], id: "old-short", name: "Old Short", src: "award", note: "Won: old", aw: [{e:"bsc-2027",a:"Short Form"}] },
  { hints: [], id: "student-one", name: "Student One", src: "instagram", note: "Instagram @one", aw: [{e:"bsc-2027",a:"Short Form"}] },
  { hints: [], id: "linus-sandgren", name: "Linus Sandgren", note: "Instagram @linus", src: "instagram" },
  { hints: ["Kyung-pyo Hong", "ko:홍경표"], id: "hong-kyung-pyo", name: "Hong Kyung-pyo", note: "" },
] };
fs.writeFileSync(path.join(W, "data", "festivals.json"), JSON.stringify(fest));
fs.writeFileSync(path.join(W, "data", "watchlist.json"), JSON.stringify(wl));
const run = (now = NOW) => JSON.parse(execFileSync(process.execPath, [path.join(ROOT, "scripts", "award-watch.mjs"), "--root", W, "--now", now], { encoding: "utf8" }).trim().split("\n").pop());
const names = () => JSON.parse(fs.readFileSync(path.join(W, "data", "watchlist.json"), "utf8")).names;
const by = (n) => names().find((x) => x.name === n);

const r1 = run();
const N = names().map((x) => x.name);
check(["Feature Winner", "Drama Nominee"].every(n => N.includes(n)), "professional BSC film and drama prizes qualify");
check(!["Old Short", "Short Winner", "Student Two", "Early Name", "Factual Crew", "Short Form", "Local Name"].some(n => N.includes(n)), "exclude shorts, students, shortlists, factual TV and unreviewed events");
check(r1.changed && r1.added.includes("Gris Jordana"), "a Critics Choice nominee (in 29 days) is added");
check(["Frank van den Eeden", "Łukasz Żal"].every((n) => N.includes(n)), "two cinematographers in one nomination are both added; dates come from the upcoming list");
check(N.includes("Yu Jing-pin") && by("Yu Jing-pin").aw[0].won === true, "a winner of an awards that ended 13 days ago is added, marked won");
check(N.includes("Old Nominee") && by("Old Nominee").aw[0].to < "2026-12-05", "a nominee of the past year is followed, but no longer searched first");
check(N.includes("Far Nominee") && by("Far Nominee").aw[0].from === "2026-12-05", "a nominee already named for an awards 99 days away is followed from today");
check(N.includes("Karl Someone") && !N.some((n) => /ASC|BVK|\bfor\b/.test(n)), "announced editions count; society letters and film titles are not names");
check(!["Ancient Nominee", "Later Nominee", "Dateless Nominee"].some((n) => N.includes(n)), "editions over a year old, over 150 days away and without dates are left out");
// 27 Dec 2026, asked by the owner: the nominees of television's cinematography prizes are followed as well, each on their own
check(["Series Nominee", "Timothy Grucza", "Jeremy Gould", "Nick Kraus"].every((n) => N.includes(n)) && !N.some((n) => /,|Reality Camera/.test(n)), "television nominees of the past year join one by one; reality crews do not");
check(N.includes("Geoff Thomas") && N.includes("Cian O'Clery") && !N.some((n) => /Episode|Netflix/.test(n)), "episode titles and networks are stripped from nominee strings");
check(!N.some((n) => /^(A One|F Six)$/.test(n)), "a crew list of more than 4 people is skipped");
check(!N.includes("Honorary Person"), "a lifetime/honorary prize is not a camera prize");
assertInstagram();
function assertInstagram() {
  check(JSON.stringify(by("Student One")) === JSON.stringify(wl.names.find(n=>n.id==="student-one")), "keep imported Instagram record even with an ineligible old award");
}
const ls = by("Linus Sandgren");
check(ls.note === "Instagram @linus" && ls.src === "instagram" && !ls.aw, "Instagram remains untouched for a valid nomination");
check(by("Hong Kyung-pyo").aw?.length === 1 && !N.includes("Kyung-pyo Hong"), "another spelling of a tracked name matches it (no duplicate)");
check(N.includes("Linus Sandgreen") && by("Linus Sandgreen").id !== "linus-sandgren", "a similar but different name is a separate entry");
const gj = by("Gris Jordana");
check(gj.src === "award" && /^Nominated: Critics Choice 2027 · Best Cinematography \(La bola negra\)$/.test(gj.note) && gj.aw[0].from === "2026-11-04" && gj.aw[0].to === "2027-02-02", `new names say why they are tracked and carry the window (${gj.note}; ${gj.aw[0].from} – ${gj.aw[0].to})`);
check(r1.active >= 8, `active names counted (${r1.active})`);
const r2 = run();
check(!r2.changed, "a second run changes nothing");
// The winner is announced: the record updates
fest.festivals.find(e => e.id === "critics-choice").cine[1].winner = true;
fs.writeFileSync(path.join(W, "data", "festivals.json"), JSON.stringify(fest));
const r3 = run("2027-01-04T12:00:00Z");
check(r3.changed && by("Gris Jordana").aw[0].won && /^Won:/.test(by("Gris Jordana").note), "a win announced later updates the record and the note");
// After the window the names stay in the watchlist
const r4 = run("2027-06-01T00:00:00Z");
check(names().some((x) => x.name === "Gris Jordana") && r4.active === 1 && by("Later Nominee"), "names stay after the season; only the nominee of the next awards counts as active");
fs.rmSync(W, { recursive: true, force: true });
console.log(fails.length ? `Award watch test: ${fails.length} failures` : "Award watch test: all passed");
process.exit(fails.length ? 1 : 0);
