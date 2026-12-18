// Verified nomination announcements are independent from the event date and from the full festival line-up.
import { buildAnnouncedEditions, mergeNominationData, selectFestivalCategories } from "../scripts/lib/festival-nominations.mjs";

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
const many = Array.from({ length: 42 }, (_, i) => ({ a: "Category " + i }));
check(selectFestivalCategories(many).length === 30, "legacy grid payload cap remains 30 unless an event opts in");
check(selectFestivalCategories(many, { allCats: true }).length === 42, "events marked allCats retain every announced category, including categories after the former cap");
console.log(failures.length ? `Festival nomination tests: ${failures.length} failures` : "Festival nomination tests: all passed");
process.exit(failures.length ? 1 : 0);
