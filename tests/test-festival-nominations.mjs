// Verified nomination announcements are independent from the event date and from the full festival line-up.
import { syncAnnouncements, mergeAnnouncement, buildAnnouncedEditions, dropPlaceholderNominees, mergeFestivalAwardCategories, mergeNominationData, selectFestivalCategories } from "../scripts/lib/festival-nominations.mjs";
import { awardsFromGrid } from "../scripts/lib/wikitext.mjs";

const failures = [];
const check = (ok, message) => { console.log((ok ? "  ok   " : "  FAIL ") + message); if (!ok) failures.push(message); };
const registry = { festivals: [], ceremonies: [{
  id: "oscars", name: "Academy Awards", short: "Oscars", country: "United States", tier: "awards",
  site: "https://www.oscars.org", dates: { "2027": ["2027-03-14", "2027-03-14"], "2032": ["2032-03-14", "2032-03-14"] },
}] };
const nominees = Array.from({ length: 20 }, (_, i) => ({ film: "Shortlisted film " + (i + 1), cinematographer: "Cinematographer " + (i + 1) }));
const announcements = [{
  id: "oscars", year: 2032, edition: "104th Academy Awards", stage: "shortlist",
  announcedAt: "2031-12-15", source: "https://example.org/academy-shortlist",
  creditsSource: "https://example.org/cinematography-credits",
  categories: [{ name: "Best Cinematography", camera: true, nominees }],
}];
const built = buildAnnouncedEditions(announcements, registry, new Date("2031-12-18T00:00:00Z"));
check(built.length === 1 && built[0].announcementOnly, "a verified announcement creates a separate pre-event edition");
check(built[0].year === 2032 && built[0].start === "2032-03-14" && built[0].status === "upcoming", "an event many months away remains upcoming");
check(built[0].cine.length === 20 && built[0].cats[0].cine && built[0].cats[0].stage === "shortlist", "all 20 camera-shortlist entries feed the Camera Prize category");
check(built[0].cine.every((x) => !x.winner), "shortlisted people are never marked as winners");
const allBuilt = buildAnnouncedEditions([{ id: "oscars", year: 2032, stage: "shortlist", categories: [{ name: "Animated Short Film", nominees: [{ film: "Short A" }] }, { name: "Best Cinematography", camera: true, nominees: [{ film: "Camera A" }] }] }], registry, new Date("2031-12-18T00:00:00Z"));
check(allBuilt[0].cats.length === 2 && allBuilt[0].cine.length === 1 && allBuilt[0].cats.filter((c) => c.cine).length === 1, "all announced categories are retained while Camera Prize receives only camera-tagged categories");
const peopleOnly = buildAnnouncedEditions([{ id: "oscars", year: 2032, categories: [{ name: "Spotlight Award", camera: true, nominees: [{ who: "Camera Person" }] }] }], registry, new Date("2031-12-18T00:00:00Z"));
check(peopleOnly[0].nominationCount === 1 && peopleOnly[0].cameraNominationCount === 1 && peopleOnly[0].cine[0].who === "Camera Person", "person-only cinematography awards are counted and retained without inventing a film title");
const merged = mergeNominationData([{ id: "oscars", year: 2032, start: "2032-03-14", dates: "confirmed" }], built, new Date("2031-12-18T00:00:00Z"));
check(merged.length === 1 && merged[0].nominationCount === 20 && merged[0].cameraNominationCount === 20, "nomination counts merge into the existing Upcoming event without duplicating it");
check(merged[0].nominationStage === "shortlist" && merged[0].nominationSource === "https://example.org/academy-shortlist", "Upcoming retains the stage and its source");
const far = mergeNominationData([], built, new Date("2031-12-18T00:00:00Z"));
check(far.length === 1 && far[0].year === 2032 && far[0].nominationCount === 20, "a future nomination list can create an Upcoming entry by itself");
const old = mergeNominationData([], [{ id: "old", year: 2026, start: "2026-01-01", end: "2026-01-02", cats: [{ a: "Best Cinematography", cine: true, n: [{ t: "Old film", who: "Old DoP" }] }] }], new Date("2026-12-18T00:00:00Z"));
check(old.length === 0, "a past-edition nomination does not reappear in Upcoming");
const awardTable = "== Awards ==\n=== Best Director ===\n{|\n|-\n! Film !! Director\n|-\n| ''[[Film Alpha]]'' || [[Director Alpha]]\n|-\n| style=background:#eedd82 | ''[[Film Beta]]'' || [[Director Beta]]\n|-\n| ''[[Film Gamma]]'' || [[Director Gamma]]\n|}";
const parsedAwardTable = awardsFromGrid(awardTable);
check(parsedAwardTable.length === 1 && parsedAwardTable[0].items.length === 3, "non-grid festival award tables retain every category nominee");
check(parsedAwardTable[0].items.some((x) => x.films[0] === "Film Beta" && x.winner), "the highlighted category entry remains marked as the winner");
const mergedAwardCats = mergeFestivalAwardCategories(parsedAwardTable, [{ a: "Best Director", films: ["Film Beta"], who: "Director Beta" }], { scope: "competition", cineCat: (a) => /cinematography/i.test(a) });
check(mergedAwardCats.length === 1 && mergedAwardCats[0].n.length === 3 && mergedAwardCats[0].n.find((x) => x.t === "Film Beta")?.w === 1, "parsed nominees and separately listed winner merge without dropping the other films");
check(mergedAwardCats[0].stage === "nominees" && mergedAwardCats[0].scope === "competition", "a category with a verified nominee table is marked as nominees and keeps its candidate scope");
const winnerOnlyCats = mergeFestivalAwardCategories([], [{ a: "Best Director", films: ["Only Winner"], who: "Director" }, { a: "Camera d'Or", films: ["Debut Winner"], who: "Director" }], { scopeFor: (a) => a === "Best Director" ? "competition" : "" });
check(winnerOnlyCats[0].stage === "winner-only" && winnerOnlyCats[0].scope === "competition" && winnerOnlyCats[0].n.length === 1, "winner-only data is not misrepresented as a one-person nominee list");
check(winnerOnlyCats[1].stage === "winner-only" && !winnerOnlyCats[1].scope, "a festival-specific candidate-pool note is limited to its configured award category");

const longRows = Array.from({ length: 20 }, (_, i) => "|-\n| ''[[Nominee Film " + (i + 1) + "]]'' || [[Director " + (i + 1) + "]]").join("\n");
const longTable = "=== Best Cinematography ===\n{|\n|-\n! Film !! Director\n" + longRows + "\n|}";
const parsedLongTable = awardsFromGrid(longTable);
check(parsedLongTable.length === 1 && parsedLongTable[0].items.length === 20, "category parsing keeps every nominee when a category contains more than 16 entries");


const many = Array.from({ length: 42 }, (_, i) => ({ a: "Category " + i }));
check(selectFestivalCategories(many).length === 30, "legacy grid payload cap remains 30 unless an event opts in");
check(selectFestivalCategories(many, { allCats: true }).length === 42, "all announced categories remain available beyond the former category cap");
// 23 Dec 2026: the Oscars 2027 page listed "Best Picture * * * * *" as if it were a nominee
const placeholders = dropPlaceholderNominees([
  { a: "Awards", n: [{ t: "", who: "Best Picture * * * * *, Best Directing * * * * *" }, { t: "", who: " * " }] },
  { a: "Best Cinematography", n: [{ t: "Digger", who: "Emmanuel Lubezki" }, { t: "", who: "TBA" }] },
  { a: "Best Actor", n: [{ t: "M*A*S*H", who: "" }, { t: "", who: "Honorary recipient" }] },
]);
check(placeholders.length === 2 && placeholders[0].n.length === 1 && placeholders[1].n.length === 2, "empty template bullets are not nominees; real nominees, asterisks in a title and film-less recipients stay");
// 24 Dec 2026: when the Oscar nominees replace the December shortlist, the shortlist stays beside them
{
  const listed = (a, stage, films, cine) => ({ a, cine, stage, n: films.map((t) => ({ t, who: "DoP " + t })) });
  const sl = { nominationStage: "shortlist", nominationCount: 20, cats: [listed("Best Cinematography", "shortlist", ["A", "B", "C"], true), listed("Sound", "shortlist", ["A", "D"]), listed("Casting", "shortlist", ["E"])], cine: ["A", "B", "C"].map((t) => ({ a: "Best Cinematography", film: t, who: "DoP " + t, stage: "shortlist" })) };
  const after = mergeAnnouncement({ id: "oscars", cats: [listed("Best Cinematography", "nominees", ["A", "B"], true), listed("Best Sound", "nominees", ["D"])], cine: ["A", "B"].map((t) => ({ a: "Best Cinematography", film: t, who: "DoP " + t })) }, structuredClone(sl));
  check(after.cats[0].stage === "nominees" && after.cats[0].n.length === 2 && after.cine.length === 2 && after.nominationStage !== "shortlist", "after the nominations the nominees are the category and the event is no longer at its shortlist");
  check(after.shortlists.map((c) => c.a).join() === "Best Cinematography,Sound" && after.shortlists[0].n.length === 3, "the shortlist is kept beside the nominees, also under another category name");
  const before = mergeAnnouncement({ id: "oscars", cats: [], cine: [] }, structuredClone(sl));
  check(before.nominationStage === "shortlist" && before.cats.length === 3 && before.cine.length === 3 && !before.shortlists, "before the nominations the shortlist is shown as the category");
}
{
 const old={id:"film",year:2027,announcementOnly:true,nominationStage:"nominees",cats:[{a:"TV",n:[{t:"Episode",img:"art"}]}]};
 const fresh={...old,nominationAnnouncedAt:"2026-11-10",nominationCount:2,cats:[{a:"TV",n:[{t:"Episode",who:"A, B"}]},{a:"Film",n:[{t:"Title"}]}]};
 const snapshot={announced:[old],upcoming:[{id:"film",year:2027,lineup:1}]};
 check(syncAnnouncements(snapshot,[fresh]) && snapshot.upcoming[0].lineup===2 && snapshot.announced[0].cats[0].n[0].img==="art","late nominations update cached lineups without dropping artwork");
 check(!syncAnnouncements(snapshot,[fresh]),"same publication is idempotent");
 check(!syncAnnouncements({...snapshot,festivals:[fresh],announced:[old]},[fresh]),"scraped results retain priority");
}
console.log(failures.length ? `Festival nomination tests: ${failures.length} failures` : "Festival nomination tests: all passed");
process.exit(failures.length ? 1 : 0);
