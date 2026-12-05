// The cinematography gate (scripts/lib/classify.mjs screen(), syndicated(), kindOf()) on real headlines that
// leaked or were wrongly kept in December 2026. Run in CI: node tests/test-classify.mjs
import { screen, screenStored, syndicated, kindOf } from "../scripts/lib/classify.mjs";

let fail = 0, n = 0;
const check = (ok, what) => { n++; console.log((ok ? "  ok   " : "  FAIL ") + what); if (!ok) fail++; };
const reject = (title, trust, extra = {}) => { const r = screen({ title, trust, ...extra }); check(!r.ok, `reject (${r.why}): ${title.slice(0, 70)}`); };
const keep = (title, trust, extra = {}) => { const r = screen({ title, trust, ...extra }); check(r.ok, `keep (${r.why}): ${title.slice(0, 70)}`); };

// Must not reach the cinematography stream, Videos or Podcasts
reject("Trump Issues Order Renaming San Bernadino National Forest After John Wayne", "film");
reject("Trump Signs Order Renaming San Bernardino National Forest After John Wayne", "film");
reject("Billy Ray Cyrus & Jason Earles To Headline Music-Themed Sitcom 'Clyde'", "film");
reject("Phoebe Bridgers on Her 'Primetime' Acting Debut and Writing for the Screen", "film");
reject("29 Best Movies New to Streaming in December: 'Cliff Booth,' 'La Bola Negra'", "film");
reject("Lily Collins to Star as Audrey Hepburn in Gia Coppola’s ‘Golightly’", "film");
reject("Inside the Truly Unique Score of 'Behemoth!' w/Tony Gilroy & Composers | Filmmaker Toolkit Podcast", "film");
reject("Inside the Truly Unique Score of 'Behemoth!' w/Tony Gilroy & Composers | Filmmaker Toolkit Podcast", "", { names: [] });
reject("Behind the Cover: Taylor Swift & THR's Women in Entertainment Issue | THR News Podcast", "film");
reject("Fields Studios Names Orbital Preferred Virtual Production Provider", "");
reject("What's your north star film?", "craft");
reject("What's your north star film?", "film");
reject("CVP Cine Broadcast – The Convergence: Free London Event on Cinema Cameras in Live Production", "tech");
reject("Courteney Cox To Star In & Exec Produce Limited Series ‘Dorothea’ In The Works At Netflix", "film");
reject("New Movies and Shows Streaming in December: What to Watch on Netflix, Prime Video, Disney+", "film");
reject("Druski Releases Debut Album, a Soundtrack to His Netflix Series ‘Collect & Praise’", "film");
reject("Celluloid Junkie Announces Strategic Partnership With Dine-In Cinema Summit", "film");
reject("Black Friday deal alert: 40% off a mirrorless vlogging kit", "tech");
reject("‘Toy Story 5’ Director Andrew Stanton on Returning to the Franchise", "film");
check(syndicated("msn.com", "Hollywood Reporter on MSN"), "republisher blocked: Jörgen Persson Dead… (Hollywood Reporter on MSN)");
check(syndicated("wisevoter.com", "Wisevoter"), "press-release site blocked: Wisevoter");
check(syndicated("www.prnewswire.com", "PR Newswire") && syndicated("example.com", "Variety via Flipboard"), "PR wire and Flipboard copies blocked");
check(kindOf("Lily Collins to Star as Audrey Hepburn in Gia Coppola’s ‘Golightly’", "the 'Breakfast at Tiffany's' making of adaptation", "text") !== "BTS", "casting news is never Behind the scenes");

// Stories in other languages (5 Dec 2026): film words of other languages are context for a tracked name, the
// Vietnamese name of the prize is a signal, and the English translation (te) is read when the original headline has
// no signal; other rejections stand
{
  const st = (x) => screenStored({ f: "Search (xx): test", ...x });
  const k = (x, what) => { const g = st(x); check(g.ok, `keep (${g.why}): ${what}`); };
  const r = (x, what) => { const g = st(x); check(!g.ok, `reject (${g.why}): ${what}`); };
  k({ t: "討論牆 | 李屏賓出席杜林電影節(圖)", n: ["Ping Bin Lee"], f: "Name: Ping Bin Lee (zh)" }, "a tracked name at a film festival, in Chinese");
  k({ t: "Nguyễn Vinh Phúc thắng giải Quay phim xuất sắc nhất: 'Món quà vô giá cho bố Vinh Sơn'", n: ["Nguyễn Vinh Phúc"] }, "Best Cinematography, in Vietnamese");
  k({ t: "Jon Kilik To EP Oscar Hopeful ‘Robert Richardson: The White Devil’", n: ["Robert Richardson"], f: "Search: cinematographer behind the scenes" }, "a tracked name in an Oscar story");
  k({ t: "Le magicien des images revient à Lyon", te: "The cinematographer of 'Dune' returns to Lyon" }, "a French headline judged on its English translation");
  r({ t: "李屏賓帶女兒逛街", te: "Lee Ping-bing goes shopping with his daughter", n: ["Ping Bin Lee"], f: "Name: Ping Bin Lee (zh)" }, "a tracked name without film context, even translated");
  r({ t: "Un titre sans rapport", te: "An unrelated headline about the weather" }, "a translation without a signal");
  r({ t: "Trump firma una orden ejecutiva", te: "Trump signs an executive order on cinematography" }, "a political headline is not saved by its translation");
}

// Must pass
keep("How 'I Play Rocky' Rebuilt Scenes From the Original 'Rocky'", "core");
keep("I Play Rocky: Sean Porter Campbell, ASC on recreating an icon", "core");
keep("How “Primetime” Was Shot – ALEXA 35 at ISO 6400, a 16mm Print, DV Hidden Cameras and a 1982 Tube Camera", "tech");
keep("John Ford and Akira Kurosawa Shaped the Cinematography of 'Rose'", "film");
keep("Jörgen Persson, Cinematographer on 'Pelle the Conqueror' and 'The House of the Spirits,' Dies at 90", "film");
keep("IRONGLASS ADAPTERS adds three new lenses to its RED P Limited Edition Set", "tech");
keep("Never Correct the Director in Front of the Crew", "core");
keep("Joyce Bente appointed President & CEO of ARRI Americas", "craft");
keep("Doug Emmett: Lighting Emmy Rossum and Anya Taylor-Joy in Furious and Lucky", "core");
keep("'Wild Horse Nine' DoP Ben Davis Talks Shooting On Easter Island", "film");
keep("Rotterdam Film Fest to Honor ‘The Beast’ DP Josée Deshaies", "film");
check(kindOf("Behind the scenes of Dune with Greig Fraser", "", "text") === "BTS", "real behind-the-scenes stays BTS");

// Film press (data/film) keeps the rule from before the 5 Dec upgrades: these stay out of the cinematography stream
// only (they may be film press); republisher copies are never gathered in either stream
for (const t of ["Lily Collins to Star as Audrey Hepburn in Gia Coppola’s ‘Golightly’", "The ‘Behemoth’ Score Explained: Why 9 Composers Writing 9 Cues for Wildly Different Sources", "Billy Ray Cyrus & Jason Earles To Headline Music-Themed Sitcom 'Clyde', Reuniting With 'Hannah Montana' Co-Star"]) { const c = screen({ title: t, trust: "film" }); check(!c.ok, `not cinematography (${c.why}): ${t.slice(0, 60)}`); }
check(syndicated("wisevoter.com", "Wisevoter") && syndicated("msn.com", "Variety on MSN"), "Wisevoter and MSN copies are never gathered");
// Another craft as the subject (producer, editor, composer…): film press, unless a core term or a tracked DoP
for (const [t, ok, names] of [
  ["‘Club Kid’ Producer Alex Coco on Finding Arlo, Working with Jordan Firstman and the Commitment to Shooting on Film [Audio Interview]", false, []],
  ["Composer Ludwig Göransson Talks Scoring Sinners", false, []],
  ["Editor Jennifer Lame on cutting Oppenheimer on 65mm IMAX", true, []],
  ["Production Designer Hannah Beachler and Cinematographer Autumn Durald Arkapaw Build the Juke Joint", true, []],
  ["Producer and DP Bradford Young on shooting on film", true, ["Bradford Young"]],
]) { const g = screen({ title: t, desc: "", trust: "film", names }); check(g.ok === ok, `another craft: "${t.slice(0, 60)}" → ${ok ? "kept" : "film press"} (${g.why})`); }
check(screen({ title: "Producer Alex Coco on Finding Arlo", desc: "", trust: "core", names: [] }).ok, "a cinematography outlet keeps its producer interview");

// Story types (kindOf, KIND_V 2): whole-word matching, gear headlines, the "Name on <film>" interview form, TV recaps
const K = (t, d = "", m = "text") => kindOf(t, d, m);
for (const [t, want, m, d] of [
  ["IRONGLASS ADAPTERS adds three new lenses to its RED P Limited Edition Set", "News"],
  ["Nikon ZR Joins KOMODO and V-RAPTOR in the RED Control App", "News"],
  ["5 Best '80s Sci-Fi Movies Nobody Talks About Anymore", "News"],
  ["Erik Messerschmidt on The Further Mis-Adventures of Cliff Booth, David Fincher and Quentin Tarantino", "Interview"],
  ["Stefan Duscio, ACS on TENZING", "Interview"],
  ["Joaquin Baca-Asay / Paper Tiger", "Interview"],
  ["'Paper Tiger' — Cinematographer Joaquín Baca-Asay", "Interview", "video"],
  ["How “Primetime” Was Shot – ALEXA 35 at ISO 6400, a 16mm Print", "BTS"],
  ["Inside the Gritty, Neo-Noir Cinematography of 'Furious' with DP Doug Emmett", "BTS"],
  ["‘Survivor 51’ recap: The best episode of the season", "News"],
  ["NBA star Josh Hart apologizes for controversial comments made on podcast hosted with Jalen Brunson", "News"],
  ["Love of Your Life with Rachel Morrison and Malcolm Washington (Ep. 630)", "Podcast"],
  ["The Primary Node: Curves, Exposure & Contrast | Road to Pro 1.2", "Video", "video", "interviews, tutorials and behind the scenes"],
  ["Camerimage 2026 winners announced", "Awards"],
  ["BSC to honour Barry Ackroyd BSC at 71st awards", "Awards"],
  ["Behind the scenes of Dune with Greig Fraser", "BTS"],
  ["Kornél Mundruczó Wraps Stalin Epic 'The Revolution According to Kamo'", "Project"],
  ["Cinematographer Ben Davis Shoots 'Wild Horse Nine' [Video]", "BTS"],
  ["Glass, Steel, and a Moving Camera: Jeff Cronenweth Shoots ‘The Social Reckoning’", "BTS"],
  ["Lily Collins to Star in Biopic as Crew Shoots ‘Golightly’ in Paris", "News"],
  ["Jörgen Persson, Cinematographer on ‘Pelle the Conqueror,’ ‘A Swedish Love Story’ and ‘The House of the Spirits,’ Dies at 90", "News"],
]) check(K(t, d || "", m || "text") === want, `kind: "${t.slice(0, 60)}" → ${want} (got ${K(t, d || "", m || "text")})`);

console.log(fail ? `Classify: ${fail} of ${n} failures` : `Classify: all ${n} passed`);
process.exit(fail ? 1 : 0);
