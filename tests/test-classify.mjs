// The cinematography gate (scripts/lib/classify.mjs screen(), syndicated(), kindOf()) on real headlines that
// leaked or were wrongly kept in December 2026. Run in CI: node tests/test-classify.mjs
import { screen, screenFilm, syndicated, kindOf } from "../scripts/lib/classify.mjs";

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

// Film mode (data/film, the "Film press" tab): mainstream film news is accepted, junk refused in both modes
const filmOnly = (title) => { const c = screen({ title, trust: "film" }), f = screenFilm({ title }); check(!c.ok && f.ok, `film press only (cinematography: ${c.why}; film: ${f.why}): ${title.slice(0, 60)}`); };
const neither = (title) => { const c = screen({ title, trust: "film" }), f = screenFilm({ title }); check(!c.ok && !f.ok, `refused in both modes (${f.why}): ${title.slice(0, 60)}`); };
filmOnly("Lily Collins to Star as Audrey Hepburn in Gia Coppola’s ‘Golightly’");
filmOnly("The ‘Behemoth’ Score Explained: Why 9 Composers Writing 9 Cues for Wildly Different Sources");
filmOnly("Gia Coppola to Direct Lily Collins in ‘Golightly’ Film About Making Of ‘Breakfast At Tiffany’s’");
filmOnly("‘Hamnet’ and the Art of Grief: An Essay on Chloé Zhao’s Shakespeare Film");
filmOnly("Editing ‘One Battle After Another’: Andy Jurgensen on Cutting Paul Thomas Anderson’s Epic");
filmOnly("Will a Hollywood Tax Credit Be Ripe for Fraud?");
filmOnly("‘Toy Story 5’ Director Andrew Stanton on Returning to the Franchise, Exploring Jessie’s Arc, and Landing Taylor Swift");
neither("Trump Issues Order Renaming San Bernadino National Forest After John Wayne");
neither("Billy Ray Cyrus & Jason Earles To Headline Music-Themed Sitcom 'Clyde', Reuniting With 'Hannah Montana' Co-Star");
neither("Behind the Cover: Taylor Swift & THR's Women in Entertainment Issue | THR News Podcast");
neither("Phoebe Bridgers Announces 2027 World Tour Dates");
neither("‘Violent Night 2’ Premiere Red Carpet Photos: Kristen Bell, David Harbour & More");
neither("What's your north star film?");
neither("Black Friday deal alert: 40% off a mirrorless vlogging kit");
check(syndicated("wisevoter.com", "Wisevoter") && syndicated("msn.com", "Variety on MSN"), "Wisevoter and MSN copies are never gathered (both modes)");
console.log(fail ? `Classify: ${fail} of ${n} failures` : `Classify: all ${n} passed`);
process.exit(fail ? 1 : 0);
