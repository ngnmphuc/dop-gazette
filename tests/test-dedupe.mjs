// Display-layer duplicate suppression: one representative per verified cluster, without deleting archive stories.
import { dedupeStories, dedupeSearchRows } from "../js/dedupe.js";
let fail = 0, total = 0;
const check = (ok, msg) => { total++; console.log((ok ? "  ok   " : "  FAIL ") + msg); if (!ok) fail++; };
const s = (id, title, domain, extra = {}) => ({ id, t: title, s: domain, d: domain, at: "2026-12-04T08:00:00Z", ...extra });
{
  const L = [
    s("a", "The Odyssey leads Golden Globe nominations with nine", "variety.com", { cl: "c-b", clv: 2 }),
    s("b", "The Odyssey leads Golden Globe nominations with nine nods", "deadline.com", { cl: "c-b", clv: 2, cr: 1 }),
    s("c", "The Odyssey leads Golden Globe nominations with nine nominations", "hollywoodreporter.com", { cl: "c-b", clv: 2 }),
  ];
  const R = dedupeStories(L);
  check(R.length === 1 && R[0].id === "b", "one best representative remains from a verified multi-source cluster");
}
{
  const L = [
    s("a", "Film News version", "variety.com", { cl: "c-a", clv: 2 }),
    s("b", "Cinematography version", "deadline.com", { cl: "c-a", clv: 2, sc: 8 }),
  ];
  const R = dedupeStories(L.slice(1));
  check(R.length === 1 && R[0].id === "b", "a filtered subset keeps its own available representative");
}
{
  const L = [
    s("a", "Ari Wegner to Shoot New Jane Campion Film", "variety.com"),
    s("b", "Ari Wegner to Shoot New Jane Campion Film", "screendaily.com"),
  ];
  check(dedupeStories(L).length === 1, "exactly repeated headlines from different publishers collapse even before the next gather");
}
{
  const L = [
    s("a", "Ari Wegner interview about the next film", "variety.com", { cl: "old", clv: 1 }),
    s("b", "Ari Wegner starts shooting a new project", "deadline.com", { cl: "old", clv: 1 }),
  ];
  check(dedupeStories(L).length === 2, "legacy broad cluster labels are not trusted by the display layer");
}
{
  const L = [
    s("rep", "A reworded report on the same awards announcement", "variety.com"),
    s("copy", "Awards announcement: the same event from another publisher", "deadline.com"),
    s("other", "A separate camera interview unrelated to the awards", "indiewire.com"),
  ];
  const R = dedupeStories(L, { copy: "rep" }, { rep: ["copy"] });
  check(R.length === 2 && R.some((x) => x.id === "rep") && R.some((x) => x.id === "other"),
    "the archive duplicate map collapses paraphrased headlines across sources");
}
{
  const L = [
    { e: s("a", "The Odyssey nominations", "variety.com", { cl: "c-a", clv: 2 }) },
    { e: s("b", "The Odyssey nominations", "deadline.com", { cl: "c-a", clv: 2 }) },
    { e: s("c", "A separate camera interview", "indiewire.com") },
  ];
  const R = dedupeSearchRows(L, { b: "a" }, { a: ["b"] });
  check(R.length === 2 && R.some((x) => x.e.id === "a") && R.some((x) => x.e.id === "c"),
    "Search keeps one result per verified duplicate cluster");

  const indexed = dedupeSearchRows([
    { e: s("rep", "The same exact story headline", "variety.com", { dup: "rep" }) },
    { e: s("copy", "The same exact story headline", "deadline.com", { dup: "rep" }) },
    { e: s("other", "A separate story headline", "indiewire.com") },
  ]);
  check(indexed.length === 2 && indexed.some((x) => x.e.id === "rep") && indexed.some((x) => x.e.id === "other"),
    "Search removes indexed copies while keeping their canonical result");

  const mapBased = dedupeStories([
    s("rep-map", "JIMMY PRICE - Producer", "youtube.com"),
    s("copy-map", "JIMMY PRICE - Producer", "teamdeakins.libsyn.com"),
  ], { "copy-map": "rep-map" }, { "rep-map": ["copy-map"] });
  check(mapBased.length === 1 && mapBased[0].id === "rep-map",
    "duplicate map suppresses exact short-title copies across Team Deakins platforms");

}
console.log(fail ? `Dedup UI: ${fail} of ${total} failures` : `Dedup UI: all ${total} passed`);
process.exit(fail ? 1 : 0);
