// The cinematography gate (scripts/lib/classify.mjs screen(), syndicated(), kindOf()) on real headlines that
// leaked or were wrongly kept in December 2026. Run in CI: node tests/test-classify.mjs
import "./tv-config-only.mjs";
import { screen, screenStored, syndicated, kindOf, filmGate, junkTitle, junkUrl, sectionTitle } from "../scripts/lib/classify.mjs";

let fail = 0, n = 0;
const check = (ok, what) => { n++; console.log((ok ? "  ok   " : "  FAIL ") + what); if (!ok) fail++; };
const reject = (title, trust, extra = {}) => { const r = screen({ title, trust, ...extra }); check(!r.ok, `reject (${r.why}): ${title.slice(0, 70)}`); };
const keep = (title, trust, extra = {}) => { const r = screen({ title, trust, ...extra }); check(r.ok, `keep (${r.why}): ${title.slice(0, 70)}`); };

// Must not reach the cinematography stream, Videos or Podcasts
reject("Trump Issues Order Renaming San Bernadino National Forest After John Wayne", "film");
reject("Trump Signs Order Renaming San Bernardino National Forest After John Wayne", "film");
reject("Billy Ray Cyrus & Jason Earles To Headline Music-Themed Sitcom 'Clyde'", "film");
reject("Phoebe Bridgers on Her 'Primetime' Acting Debut and Writing for the Screen", "film");
// A teaser was indexed as an interview just because the headline started with "DOP Says".
{
  const promo = { t:"DOP Says This Chiranjeevi Shot Will Thrill Fans", d:"flipit.money", k:"Interview", v:"gnews" };
  reject(promo.t, "film");
  check(screenStored(promo).code === "clickbait_rumor_fluff", "old interview label cannot rescue a fan teaser");
  check(!filmGate({ ...promo, ai:{ k:1, p:"craft" } }).ok, "fan teaser stays out of Film News even with a craft label");
  keep("The Visuals Of Jailer, Daaku Maharaaj & Kaaka | Cinematographer Vijay Kartik Kannan interview | RVS", "film");
  keep("DOP says this Chiranjeevi shot was lit with a single light", "film");
}
// A reaction headline about disturbing content isn't reporting on how the film was shot.
{
  const reaction = { t:"DC Talk’s Kevin Max Praises Cinematography of Horror Film Featuring Child Sexual Abuse", d:"churchleaders.com", k:"News", v:"gnews" };
  reject(reaction.t, "film");
  check(screenStored(reaction).code === "clickbait_rumor_fluff", "reaction is not craft just because it praises cinematography");
  check(!filmGate({ ...reaction, ai:{ k:1, p:"craft" } }).ok, "reaction cannot enter Film News through a craft label");
  keep("Werwulf | Robert Eggers Talks Shooting on Film", "film");
  keep("Director praises the cinematography of a horror film featuring practical lighting", "film");
}
reject("29 Best Movies New to Streaming in December: 'Cliff Booth,' 'La Bola Negra'", "film");
reject("Lily Collins to Star as Audrey Hepburn in Gia Coppola’s ‘Golightly’", "film");
reject("Inside the Truly Unique Score of 'Behemoth!' w/Tony Gilroy & Composers | Filmmaker Toolkit Podcast", "film");
reject("Inside the Truly Unique Score of 'Behemoth!' w/Tony Gilroy & Composers | Filmmaker Toolkit Podcast", "", { names: [] });
reject("Behind the Cover: Taylor Swift & THR's Women in Entertainment Issue | THR News Podcast", "film");
reject("Fields Studios Names Orbital Preferred Virtual Production Provider", "");
reject("What's your north star film?", "craft");
reject("What's your north star film?", "film");
reject("Luke Donald and Shane Lowry set for DP World India Championship return", "film");
reject("Why the DP is losing the public on impeachment", "film");
reject("DP World weighs selling a stake in London Gateway to fund expansion: report", "film");
reject("DP World port delays: hauliers wait up to 8 hours at UK ports", "film");
// Bare DP means Democratic Party in Korean political headlines, not Director of Photography.
for (const t of [
  "Public Opinion Worsens, but Han Is Appointed; DP Fears Losing Young Voters",
  "DP Lawmakers Face Criticism Over Donation Appeals During Impeachment Push",
  "DP Report Deems Han Jun-ho Fit for Interior Minister, Citing Communication and Ability to Reconcile Interests",
  "DP Plans Task Force to Protect People’s Wallets - What’s Behind the Move?",
  "DP-Led Committee Adopts Confirmation Report for Interior Minister Nominee Han Jun-ho as PPP Walks Out",
  "DP pushes ahead with chief justice’s impeachment, Assembly vote could come this week",
  "DP tells foreign correspondents that chief justice impeachment will protect separation of powers",
  "Choi Min-hee Faults DP Ethics Panel for Hearing Appeal With Same Members",
  "President Lee’s Approval Rating at 36.4%; DP at 34.6%, PPP at 43.0% Outside Margin of Error",
  "Impeachment win leaves DP uneasy as support slides",
  "Rebuilding Korea Party Urges DP Introducing Chief Justice Cho Impeachment Motion Tomorrow: Must Swiftly Vote in Plenary Session",
  "PPP Calls Han Jun-ho’s Hyung-nim Texts Begging for Office as DP Gauges Public Sentiment",
  "PPP Challenges Kang Kum-sil’s Security Views, Expertise at Hearing as DP Mounts Defense",
  "DP Lawmaker’s Absurd Claim That Judicial Independence Is Not in Constitution"
]) reject(t, "film");
keep("DP Jo Willems shoots The Hunger Games: Sunrise On The Reaping", "film");
check(!filmGate({ t: "Dubai’s DP World Said to Weigh Stake Sale in London Terminal", d: "bloomberg.com" }).ok, "DP World is excluded even if a story has unrelated craft-like words in its description");
check(!filmGate({ t: "PPP Calls Han Jun-ho’s Hyung-nim Texts Begging for Office as DP Gauges Public Sentiment", d: "news.sbs.co.kr", f: "sbs" }).ok, "Korean Democratic Party headlines are excluded from Film News too");

reject("CVP Cine Broadcast – The Convergence: Free London Event on Cinema Cameras in Live Production", "tech");
reject("Courteney Cox To Star In & Exec Produce Limited Series ‘Dorothea’ In The Works At Netflix", "film");
reject("New Movies and Shows Streaming in December: What to Watch on Netflix, Prime Video, Disney+", "film");
reject("Druski Releases Debut Album, a Soundtrack to His Netflix Series ‘Collect & Praise’", "film");
reject("Celluloid Junkie Announces Strategic Partnership With Dine-In Cinema Summit", "film");
reject("Black Friday deal alert: 40% off a mirrorless vlogging kit", "tech");
reject("‘Toy Story 5’ Director Andrew Stanton on Returning to the Franchise", "film");
reject("DC’s ‘Injustice 3’ Game Revealed for 2027 With New Fighters Like Static Shock, Constantine and Beast Boy", "core");
reject("The 2027 BAFTA Game Awards longlist will be revealed on Tuesday", "craft");
reject("Lady Gaga Joins ‘The Witcher 4’ as Game Sets 2028 Release", "tech");
{
  const title = "‘The Witcher IV’ Casts Lady Gaga, Matthew Lewis and Travis Fimmel as New Cinematic Trailer Debuts";
  const names = ["Matthew Lewis"];
  reject(title, "", { names });
  check(!screenStored({ t: title, n: names, f: "Name: Matthew Lewis", k: "Project" }).ok, "a game cast member is not the Watchlist cinematographer");
  check(!filmGate({ t: title, d: "theartsshelf.com" }).ok, "game trailer without the word game stays out of Film News");
  check(!filmGate({ t: "Lady Gaga Plays a Bloodthirsty Villain in Trailer for 'The Witcher IV'", d: "phantasmag.com" }).ok, "game villain trailer is not a film announcement");
  check(filmGate({ t: "‘The Witcher IV’ Film Adaptation Starts Shooting in London", d: "variety.com" }).ok, "a film adaptation is still Film News");
  keep("Matthew Lewis on the cinematography of Adolescence", "", { names });
  reject("It's Neville Longbottom in his pants! Matthew Lewis strips off to reveal his hunky body in sexy shoot", "", { names });
}
reject("Amazon’s ‘Secret Level’ Video Game Anthology Sets Season 2 Episodes and More Adaptations", "core");
reject("Parowozy z Zamościa i Zwierzyńca dojechały na wystawę do Warszawy. Dziś szczególny dzień! Autor zdjęć Zenon Koryszko obchodzi 70. rocznicę rozpoczęcia pracy na kolei", "film");

check(syndicated("msn.com", "Hollywood Reporter on MSN"), "republisher blocked: Jörgen Persson Dead… (Hollywood Reporter on MSN)");
check(syndicated("wisevoter.com", "Wisevoter"), "press-release site blocked: Wisevoter");
check(syndicated("www.prnewswire.com", "PR Newswire") && syndicated("example.com", "Variety via Flipboard"), "PR wire and Flipboard copies blocked");
check(kindOf("Lily Collins to Star as Audrey Hepburn in Gia Coppola’s ‘Golightly’", "the 'Breakfast at Tiffany's' making of adaptation", "text") !== "BTS", "casting news is never Behind the scenes");

// Google News surfaced annual ASC indexes as fresh case studies, sometimes before resolving the URL.
for (const year of [1924, 1932, 1967]) {
  const t = year + " · American Cinematographer issue archive";
  const u = "https://theasc.com/magazine_issue/?issues=" + year;
  check(junkTitle(t, "The ASC") && junkUrl(u), "reject ASC index by title and URL independently " + year);
  reject(t, "craft", { url: "https://news.google.com/rss/articles/abc" });
  const item = { t, u, s: "The ASC", d: "theasc.com", v: "gnews", aiCraft: true };
  check(screenStored(item).code === "not_article" && !filmGate(item).ok, "exclude stored ASC index in both streams " + year);
}
reject("Cinematography of The Northman", "craft", { url: "https://www.theasc.com/magazine_issue?ref=x&issues=1955" });
keep("From the Archives: Filming The Northman on 35mm", "craft", { url: "https://theasc.com/article/the-northman/" });
check(!junkUrl("https://theasc.com/article/the-northman/") && !junkUrl("https://theasc.com/magazine_issue/december-2026/"), "retain individual ASC stories and issue pages");
// Legitimate editorial/community URLs must not be mistaken for archive pages.
for (const u of [
  "https://cinematography.com/topic/104983-lighting-a-church-hall-for-documentary/",
  "https://www.iftn.ie/news/?act1=record&only=1&aid=73&rid=4297598&tpl=archnews&force=1",
  "https://topics.smt.docomo.ne.jp/article/huffingtonpost/entertainment/huffingtonpost-6aea8a59e4b056519dff2cba?page=3",
]) check(!junkUrl(u), `keep valid editorial URL: ${u}`);
// URL-level page-type rejection is shared by all streams.
for (const u of [
  "https://www.lwlies.com/genre/biopic",
  "https://example.com/category/reviews",
  "https://example.com/tag/cinematography",
  "https://example.com/name/jane-doe/filmography",
  "https://example.com/people/jane-doe",
  "https://www.the-numbers.com/movies/franchise/Marvel",
]) check(junkUrl(u), `reject non-editorial URL: ${u}`);
for (const u of [
  "https://variety.com/2026/film/news/new-film-announcement-1234567890/",
  "https://www.indiewire.com/news/festivals/slamdance-2027-lineup-films-female-lgbtq-directors-1235236209/",
]) check(!junkUrl(u), `keep editorial article URL: ${u}`);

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

  r({ t: "新しいゲーム業界のニュース", te: "BAFTA Game Awards 2027 longlist announced", f: "yt-teamdeakins" }, "a translated gaming headline is rejected even from a core channel");
  r({ t: "Parowozy na wystawie", te: "A railway photo exhibition of steam locomotives", f: "yt-teamdeakins" }, "translated still-photography coverage is rejected from a core channel");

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

// Film press gate (6 Dec 2026): film and series news kept; sport, music, politics, private life, gossip, reality/talk shows, click
// lists, database pages and promotions out. [headline, domain, kept?]
for (const [t, d, want] of [
  ["Steven Spielberg to Direct 'Heart in Winter' From Paul Thomas Anderson", "hollywoodreporter.com", true],
  ["Wes Anderson Casts Josh Finan In Next Movie", "deadline.com", true],
  ["Emma D’Arcy Joins Zendaya in Alex Garland’s Untitled Sci-Fi Film at A24 (EXCLUSIVE)", "variety.com", true],
  ["‘Violent Night 2’ Scares Up $950K Previews; ‘Hunger Games’ To Win Weekend With $20M+ – Box Office", "deadline.com", false], // 24 Dec 2026: box office and obituaries are out of Film News
  ["‘The Odyssey’ Earns Record Breaking 19 Nominations To Lead Critic Choice Awards", "deadline.com", true],
  ["Michael Caine Dies: Sandra Bullock, Mike Myers, Muppets Pay Tribute", "variety.com", false], // 24 Dec 2026: box office and obituaries are out of Film News
  ["‘Alias Rukmini’ movie review: Nithiin, Aafiya Sayed shine in a brave relationship drama", "thehindu.com", false], // 25 Dec 2026 (owner): one country's own film press is out of Film News
  ["‘Star Wars: Starfighter’ Trailer: Ryan Gosling Is a Hotshot Pilot Racing Around the Galaxy", "au.variety.com", true],
  ["Brandon Engel, Oliver Aaro to Lead Daniel Talbott's 'Crickets'", "variety.com", true],
  ["'Sunrise on the Reaping' Executive Music Producer on Sound, Artists", "variety.com", true],
  ["Angelos Frantzis starts shooting Xasteria, a biopic of Greek singer Nikos Xylouris", "cineuropa.org", true],
  ["REPORT: Co-Production Fund @ the TFL Meeting Event 2026", "cineuropa.org", true],
  ["Sparta Rotterdam 0-3 down to NEC inside half an hour as Meijer slams defending", "dongqiudi.com", false],
  ["Grammy-Winning Songwriter Amy Allen Talks Olivia Dean, Rodrigo", "variety.com", false],
  ["Billie Holiday Gets Trump Pardon for 1940s Drug Case", "variety.com", false],
  ["Kim Kardashian asks Kendall Jenner if she dated Lewis Hamilton", "ew.com", false],
  ["Amanda Seyfried makes NSFW remark about Billy Evans’ penis to Seth Rogen", "ew.com", false],
  ["Connor Wood sends Tom Holland a message after recreating his ‘Umbrella’ routine on DWTS", "ew.com", false],
  // Curated scripted TV from trusted outlets is in scope; generic release/guide content is not.
  ["‘Lord of the Rings: The Rings of Power’ Renewed for Season 4 at Amazon Prime Video", "variety.com", true],
  ["Elisabeth Moss to Lead ‘The Break-In’ Limited Series at Peacock", "hollywoodreporter.com", false],
  ["‘Survivor 51’ recap: The best episode of the season", "ew.com", false],
  ["5 Best Movies Like Home Alone", "slashfilm.com", false],
  ["Pedro Pascal Movies and TV Ranked by Tomatometer", "editorial.rottentomatoes.com", false],
  ["The Smile Clinic - Cast (Korean Drama, 2026, Smile Clinic)", "hancinema.net", false],
  ["Maddie Kulicka", "cineuropa.org", false],
  ["Just Look Up (2027)", "the-numbers.com", false],
  ["What Does TIFF Mean to You? | TIFF 365", "youtube.com", false],
  ["YouTube TV Base Plan Price Is Going Up by $7 per Month", "variety.com", false],
  ["Robert Pattinson Almost Quit Acting to Become a Furniture Designer", "variety.com", false],
  ["Joshua Jackson talks about his love of fatherhood: ‘It just keeps building’", "ew.com", false],
]) { const g = filmGate({ t, d }); check(g.ok === want, `film press: "${t.slice(0, 60)}" ${want ? "kept" : "out"}${g.why ? " (" + g.why + ")" : ""}`); }

// Film News filter v3: platform and publisher names never grant automatic acceptance.
for (const [t, d] of [
  ["Chelsea Handler & Chloe Kim Get Candid About Mental Health, Success & More | Game Recognize Game", "youtube.com"],
  ["Jordan Firstman’s Celebrity Crushes & A Very Surprising Pick For Who’d Play Him In His Biopic", "youtube.com"],
  ["The 2027 BAFTA Games Awards longlist will be revealed on Tuesday", "youtube.com"],
  ["Ella Langley Announces Her First Arena Headlining Tour for 2027", "variety.com"],
  ["EJAE on Her Magical Year and Her New Single", "variety.com"],
  ["Taskmaster Tour Sets Madison Square Garden Date", "deadline.com"],
  ["The New York Times Debuts Concert Series Filmed in Its Newsroom", "hollywoodreporter.com"],
  ["Fashion Police Returning To E! With Tan France As Host", "deadline.com"],
  ["‘Survivor 51’ recap: The best episode of the season", "ew.com"],
  ["‘Culinary Class Wars’ Season 3 Swaps Solo Chefs for Restaurant Teams", "variety.com"],
  ["‘Angry Birds’ Sets New Games, Platform Expansions Ahead of Third Film Debut (Gaming News Roundup)", "variety.com"],
  ["DC’s ‘Injustice 3’ Game Revealed for 2027 With New Fighters", "variety.com"],
  ["BAFTA Game Awards 2027 Longlist: Full List of Categories and Choices", "deadline.com"],
  ["Lady Gaga Reveals ‘The Witcher IV’ Role In Surprise Game Awards Appearance", "deadline.com"],
  ["Lady Gaga Joins ‘The Witcher 4’ as Game Sets 2028 Release", "variety.com"],

  ["Chris Hemsworth Dodges 'Avengers' Red Carpet Gatecrasher", "deadline.com"],
  ["‘Violent Night 2’ Premiere Red Carpet Photos: Kristen Bell, David Harbour & More", "deadline.com"],
  // Video-game news/adaptations remain excluded even when announced in a screen-media context.
  ["Amazon’s ‘Secret Level’ Video Game Anthology Sets Season 2 Episodes: ‘Slay the Spire,’ ‘Halo,’ ‘Warcraft,’ ‘Pong’ and More Adaptations", "variety.com"],
]) { const g = filmGate({ t, d }); check(!g.ok, `Film News rejects gaming noise: "${t.slice(0, 64)}" (${g.why})`); }
for (const [t,d] of [
  ["‘Fallout’ Season 3 Teaser Debuts at Game Awards, Series to Return in Summer 2027","variety.com"],
  ["‘The Rings of Power’ Renewed for Season 4 at Amazon Prime Video","variety.com"],
  ["Marvel’s TV Series ‘VisionQuest’ Begins Filming","variety.com"],
  ["HBO’s ‘Harry Potter’ TV Series Names Its Showrunner","hollywoodreporter.com"],
  ["‘Stranger Things’ Season 5 Wraps Filming in Atlanta","deadline.com"],
]) { const g=filmGate({t,d}); check(g.ok, `Curated scripted TV is kept: "${t.slice(0,64)}" (${g.detail || g.why})`); }
for (const [t, d] of [
  ["Angelos Frantzis starts shooting Xasteria, a biopic of Greek singer Nikos Xylouris", "cineuropa.org"],
  ["Inside the Score of 'Behemoth!' with Tony Gilroy, Henry Jackman, & Brandon Roberts", "youtube.com"],

  ["Steven Spielberg to Direct 'Heart in Winter' From Paul Thomas Anderson", "hollywoodreporter.com"],
  ["‘The Odyssey’ Earns Record Breaking 19 Nominations To Lead Critics Choice Awards", "deadline.com"],
  ["‘Sunrise on the Reaping’ Executive Music Producer on Sound and Artists", "variety.com"],
  ["REPORT: Co-Production Fund @ the TFL Meeting Event 2026", "cineuropa.org"],
]) { const g = filmGate({ t, d }); check(g.ok, `Film News v3 keeps relevant: "${t.slice(0, 64)}" (${g.why})`); }
check(!filmGate({ t: "‘South of Midnight’ Video Game TV Series Adaptation Set From Higher Ground", d: "variety.com" }).ok,
  "a video-game adaptation announced as a TV series is excluded");
// Description may disambiguate an interview, but never overrides a hard exclusion or rescues a generic headline alone.
check(filmGate({ t: "Interview with Director Jane Doe", x: "A feature film production with cinematography and camera crew details.", d: "youtube.com" }).ok, "description supports a clearly identified film interview");
check(!filmGate({ t: "Chelsea Handler shares personal life update", x: "A film, movie and cinema podcast description.", d: "youtube.com" }).ok, "description cannot override an unrelated headline");

// Original-language and translation fields are both authoritative for Film News exclusions.
for (const x of [
  { t: "신작 게임 공개", te: "A new video game is revealed for 2027", d: "variety.com" },
  { t: "새 게임 산업 소식", te: "BAFTA Game Awards 2027 longlist announced", d: "deadline.com" },
  { t: "연예인 사생활 소식", te: "Celebrity dating and relationship update", d: "ew.com" },
]) {
  const g = filmGate(x);
  check(!g.ok, "Film News rejects noise identified by either original or translated headline: " + x.te);
}
check(!filmGate({ t: "비디오 게임 원작 드라마 제작", te: "Scripted TV series adaptation based on a video game announced", d: "variety.com" }).ok,
  "a TV-series adaptation remains outside the Gazette scope even when the original headline is in another language");

// Live site 11 Dec 2026 (cinematography stream): a non-film festival from a craft outlet; "celluloid" as an idiom
reject("WOW – Women of the World announces further line-up for 2027 London festival", "craft", { desc: "WOW London 2027, the world’s biggest festival celebrating women, girls and non-binary people" });
keep("TorunCAMERIMAGE 2026 Festival Shop", "craft");
keep("Sundance Festival unveils its 2027 lineup", "craft");
keep("Berlinale festival names jury president", "craft");
reject("Alec Baldwin Calls Tom Cruise's ‘Magnolia' Oscar Loss “One of the Biggest Robberies in Celluloid History”", "");
keep("Why the director shot on celluloid for his new drama", "");
// Celebrity personal life (12 Dec 2026): out of the cinematography stream even with "cinematographer" in the title
reject("Actor ♥ Cinematographer couple born..'Premarital pregnancy' Ahn Si-ha, belated wedding on the 13th [Full text]", "");
reject("Musical actress Ahn Si-ha and her cinematographer husband get married ‘one year after registering their marriage’… Son's first birthday party and special celebration", "");
reject("Jang Na-ra, '6 years younger' ♥ Cinematographer husband revealed", "");
reject("Star Cinematographer Ties the Knot With K-Drama Actress", "core");
reject("Meera Vasudevan Announces Divorce From Cinematographer Vipin Puthiyankam", "");
reject("Cinematographer confirms his divorce from actor", "core");
keep("Cinematographer on lighting the divorce scene in ‘Marriage Story’", "film");
keep("Director Jane Doe and her cinematographer husband on shooting their new film", "");
keep("Roger Deakins on lighting the wedding scene in ‘1917’", "");
{ const r = screenStored({ t: "배우♥촬영감독 부부 탄생했다..'혼전임신' 안시하, 13일 뒤늦은 결혼식[전문]", te: "Actor ♥ Cinematographer couple born..'Premarital pregnancy' Ahn Si-ha, belated wedding on the 13th [Full text]", d: "sportschosun.com", f: "Search (ko): 촬영감독 영화" }); check(!r.ok && r.code === "tabloid_personal_life", `stored story: tabloid_personal_life on the original or the translation (${r.why})`); }
// Actor awards and gray-zone stories (12 Dec 2026: fc98d583831, "Search (id): sinematografer film")
const CHAE_ID = "Dipilih Langsung oleh Para Sinematografer, Chae Jong Hyeop Raih Aktor Terbaik di Grimae Awards 2026!";
const CHAE_EN = "Directly Selected by Cinematographers, Chae Jong Hyeop Wins Best Actor at the 2026 Grimae Awards!";
for (const tr of ["", "film", "core"]) { reject(CHAE_ID, tr); reject(CHAE_EN, tr); }
reject("[Photo] Chae Jong-hyeop, actor selected by cinematographer", "");
reject("[HD Photo] Chae Jong-hyeop, ‘Best Male Actor Award Selected by Cinematographers’ (2026 Grimae Awards)", "");
reject("Rising star wins Best Actor voted by cinematographers at year-end awards", "");
reject("Kim Ji-won named Best Actress selected by cinematographers", "film");
reject("Cinematographers select actor Park Bo-gum for Grimae acting prize", "");
reject("촬영감독들이 뽑은 남우주연상, 배우 채종협", "");
reject("Aktris Han So-hee Raih Aktris Terbaik Pilihan Para Sinematografer", "");
reject("Actor Lee Min-ho joins cast of new thriller, DP Kim Woo-hyung attached", "film");
reject("Actor Lee Min-ho joins cast of new thriller, DP Kim Woo-hyung attached", "");
keep("Hong Kyung-pyo wins Best Cinematography at the 2026 Grimae Awards", "");
keep("Grimae Awards: Best Cinematography goes to Kim Ji-yong for ‘Harbin’", "film");
keep("Cinematographer Kim Ji-yong discusses lighting and camera work on ‘Harbin’", "film");
keep("Cinematographer wins award for cinematography at Camerimage", "");
keep("Cinematographer Lee Mo-gae on the visual language of ‘Exhuma’", "");
keep("Cinematographer Hong Kyung-pyo on lighting the night scenes of ‘Parasite’", "film");
{ // stored, translated, unenriched and enriched forms
  const base = { id: "fc98d583831", t: CHAE_ID, te: CHAE_EN, u: "https://kpopchart.net/blog-detail/91616979505/dipilih-langsung-oleh-para-sinematografer-chae-jong-hyeop-raih-aktor-terbaik-di-grimae-awards-2026-0bd98593980/", s: "Kpop Chart", d: "kpopchart.net", v: "gnews", f: "Search (id): sinematografer film", l: "id" };
  for (const [what, x] of [["title + translation", base], ["original only", { ...base, te: "" }], ["translation only", { ...base, t: CHAE_EN, te: "" }], ["with a lede", { ...base, x: "Aktor Chae Jong Hyeop meraih penghargaan Aktor Terbaik di Grimae Awards 2026 yang dipilih langsung oleh para sinematografer Korea.", xe: "Actor Chae Jong Hyeop won Best Actor at the 2026 Grimae Awards, chosen by Korean cinematographers." }], ["no description, no metadata", { t: CHAE_ID }]]) {
    const r = screenStored(x); check(!r.ok, `stored Chae Jong Hyeop story (${what}) is out of the cinematography stream: ${r.why}`);
  }
  const good = screenStored({ t: "Grimae Awards 2026: Kim Ji-yong takes Best Cinematography for ‘Harbin’", u: "https://www.hancinema.net/grimae-awards-2026-kim-ji-yong-takes-best-cinematography-for-harbin-180001.html", s: "HanCinema", d: "hancinema.net", v: "gnews", f: "Site: HanCinema" });
  check(good.ok, "stored Grimae Best Cinematography story stays: " + good.why);
}
// Section, category and listing pages (12 Dec 2026: fb93d297aaa, HanCinema "Korean Movies & Dramas" in Film News)
for (const t of ["Korean Movies & Dramas", "Korean Movies", "Korean Dramas", "Movies & TV", "Film & Television", "Movie News", "Drama News", "Entertainment News", "Latest Movies", "Latest Dramas", "All Movies", "All Dramas", "Browse Movies", "Browse Dramas", "Filmography", "Categories", "Topics", "Archives", "Films / Reviews", "Korean Movies & Dramas - HanCinema", "Berita Film", "Drama Korea Terbaru", "한국 영화", "영화 뉴스"])
  check(junkTitle(t, "HanCinema") && sectionTitle(t, "HanCinema"), "section title is junk: " + t);
for (const t of ["Korean Movies Are Having a Moment at Cannes", "‘Korean Dramas’ Exhibition Opens in Seoul With Costume Archive", "Movie News: Roger Deakins Joins ‘The Batman Part II’", "Latest Movies Shot on 65mm Film", "The Filmography of Hong Kyung-pyo, Ranked by His Lighting", "Drama Korea ‘Moving’ Raih Penghargaan Sinematografi Terbaik"])
  check(!sectionTitle(t, "HanCinema"), "story headline is not a section title: " + t);
for (const u of ["https://www.hancinema.net/korean_movies.php", "https://www.hancinema.net/korean-movies-dramas", "https://www.hancinema.net/korean_dramas.php", "https://example.com/movies/", "https://www.hancinema.net/search.php?q=lighting", "https://example.com/tag/cinematography/", "https://example.com/category/news/page/3/", "https://www.hancinema.net/archives/", "https://example.com/browse/dramas", "https://example.com/?s=cinematographer", "https://www.hancinema.net/"])
  check(junkUrl(u), "listing URL is junk: " + u);
for (const u of ["https://www.hancinema.net/hancinema-news-cinematographer-hong-kyung-pyo-on-lighting-parasite-170512.html", "https://cinematography.com/topic/104983-lighting-a-church-hall-for-documentary/", "https://www.studiobinder.com/?p=195315", "https://www.iftn.ie/news/?act1=record&only=1&aid=73&rid=4297598&tpl=archnews&force=1", "https://variety.com/2026/film/news/roger-deakins-batman-1236001234/", "https://topics.smt.docomo.ne.jp/article/huffingtonpost/entertainment/huffingtonpost-6aea8a59e4b056519dff2cba?page=3"])
  check(!junkUrl(u), "article URL is not junk: " + u);
{ // Film News gate on HanCinema: listing pages out, ordinary entertainment news judged as before, craft stories in
  const fg = (x) => filmGate({ s: "HanCinema", d: "hancinema.net", ...x });
  check(!fg({ t: "Korean Movies & Dramas", u: "https://news.google.com/rss/articles/CBMikgFBVV95cUxN" }).ok, "Film News: HanCinema 'Korean Movies & Dramas' (Google News link, unresolved) is out");
  check(!fg({ t: "Korean Movies & Dramas" }).ok, "Film News: 'Korean Movies & Dramas' with no URL, no description is out");
  check(!fg({ t: "Korean Movies & Dramas", x: "Find the latest Korean movies and dramas on HanCinema, the Korean movie and drama database.", u: "https://www.hancinema.net/korean-movies-dramas" }).ok, "Film News: the enriched listing page is out");
  check(!fg({ t: "Latest News", u: "https://www.hancinema.net/archives/2026/12/" }).ok, "Film News: HanCinema archive page is out");
  check(!fg({ t: "Search results for lighting", u: "https://www.hancinema.net/search.php?q=lighting" }).ok, "Film News: HanCinema search page is out");
  check(!fg({ t: "Tag: cinematography", u: "https://www.hancinema.net/tag/cinematography/" }).ok, "Film News: HanCinema tag page is out");
  check(fg({ t: "Cinematographer Hong Kyung-pyo on lighting the night scenes of ‘Parasite’", u: "https://www.hancinema.net/hancinema-news-cinematographer-hong-kyung-pyo-170512.html" }).ok, "Film News: HanCinema cinematographer article stays");
  check(fg({ t: "‘Harbin’ wins Best Cinematography at the 2026 Grimae Awards", u: "https://www.hancinema.net/hancinema-news-harbin-wins-best-cinematography-170513.html" }).ok, "Film News: HanCinema cinematography award article stays");
  // cinematography stream: ordinary HanCinema casting / entertainment news is not cinematography
  const cs = (t) => screenStored({ t, s: "HanCinema", d: "hancinema.net", v: "gnews", f: "Site: HanCinema", u: "https://www.hancinema.net/hancinema-news-x-170600.html" });
  check(!cs("Kim Soo-hyun cast as lead in new tvN drama ‘Spring Night’").ok, "cinematography stream: HanCinema actor casting news is out");
  check(!cs("Kim Soo-hyun, Park Eun-bin confirmed for new drama; cinematographer Lee Ji-hoon also joins").ok, "cinematography stream: HanCinema casting with a DP mention only is out");
  check(cs("Cinematographer Hong Kyung-pyo on lighting the night scenes of ‘Parasite’").ok, "cinematography stream: HanCinema cinematographer article stays");
  check(cs("Hong Kyung-pyo wins Best Cinematography at the 2026 Grimae Awards").ok, "cinematography stream: HanCinema cinematography award stays");
  check(cs("How the camera and lighting crew of ‘Exhuma’ built its night look").ok, "cinematography stream: HanCinema lighting and camera work article stays");
}
{ // 13 Dec 2026: sport, society acronyms, namesakes (real leaks of 12 Dec 2026)
  const aw = (t, d) => screenStored({ t, s: "懂球帝", d, f: "Awards: BSC Awards", v: "gnews", u: "https://m.dongqiudi.com/en/live/4566674" });
  check(!aw("Hertha BSC – Darmstadt 98 – live · stream · lineups | 2. Bundesliga | All Football", "m.dongqiudi.com").ok, "sport: Hertha BSC fixture page (dongqiudi) is out");
  check(!aw("BSC Young Boys vs Thun Kick-off Time, TV Channel, Form, H2H & Injuries | Swiss Super League | All Football", "m.dongqiudi.com").ok, "sport: BSC Young Boys kick-off page is out");
  check(!aw("Highlights BSC Young Boys vs Shakhtar: BSC Young Boys 2-0 Shakhtar, goals and key moments | All Football", "").ok, "sport: highlights page is out without the domain");
  check(!aw("BSC Young Boys vs Grasshoppers – Live Stream, Kick-off & Score", "").ok, "sport: live stream fixture is out without the domain");
  check(!aw("Hertha BSC held 1-1 by Darmstadt 98 as Thorsteinsson strike extends unbeaten run", "m.dongqiudi.com").ok, "sport: match report from a sports outlet is out");
  check(!screenStored({ t: "The BSC’s bid for Barcelona to develop the chips for future supercomputers", s: "The New Barcelona Post", d: "thenewbarcelonapost.com", f: "Search: \"BSC\" cinematographer", v: "gnews" }).ok, "society acronym: Barcelona Supercomputing Center is not the BSC");
  reject("Liverpool striker completes transfer to Bayern Munich", "film");
  reject("Golden Globes winner joins Premier League club as owner", "film");
  reject("FIFA World Cup qualifiers: Vietnam vs Indonesia live score", "");
  reject("Đội tuyển bóng đá Việt Nam thắng Thái Lan", "");
  reject("손흥민, 토트넘전 결승골… 축구 팬들 열광", "");
  keep("‘Sunderland ’Til I Die’ cinematographer on filming the Premier League", "film");
  reject("Netflix football docuseries: cinematographer on shooting the World Cup in 8K", "film");
  reject("The American Society of Cinematographers | Viltrox Launches AF 40mm F1.2 Pro", "core");
  check(!screenStored({ t: "Viltrox Launches AF 40mm F1.2 Pro", d: "theasc.com", tg: ["lens"] }, "core").ok, "reject archived photo product on ASC");
  keep("Vintage Canon FD lenses for filmmaking", "tech");
  keep("Viltrox announces 40mm T2.0 Cine Lens", "tech");
  reject("Viltrox AF 40mm F1.2 Pro lens review for cinema cameras", "tech");
  keep("Roger Deakins, CBE, ASC, BSC on lighting ‘Empire of Light’", "film");
  keep("BSC Awards 2027 nominees announced for Best Cinematography", "film");
  keep("Lol Crawley BSC talks ‘The Brutalist’", "film");
  keep("ACS NT AWARD WINNERS 2026 ANNOUNCED AT DECKCHAIR CINEMA GALA EVENT", "film");
  // namesakes of tracked cinematographers in music and business
  reject("Lizzie Rose Music Room presents Michael McDermott on Thursday", "", { names: ["Michael McDermott"] });
  reject("Nutmeg Original Music Podcast #11: Sean O'Reilly", "", { names: ["Sean O'Reilly"], desc: "Sean O'Reilly is a singular presence on the CT music scene. He joins the podcast to talk about writing his song." });
  reject("캠코, '나라On' 추진 공로 대통령 표창…정정훈 사장 \"국유재산 가치, 지역과 함께 나눌 것\"", "", { names: ["Chung-hoon Chung"] });
  reject("SCIA Head Kim Ji-yong Holds First Nationwide Meeting on Responsible Investigation System", "", { names: ["Kim Ji-yong"], desc: "Kim Ji-yong, chief of the Serious Crimes Investigation Agency, chaired a meeting of regional office chiefs to discuss an accountability-based investigation system." });
    keep("Erik Messerschmidt on The Further Mis-Adventures of Cliff Booth", "", { names: ["Erik Messerschmidt"] });
  keep("Josée Deshaies to receive 2027 Robby Müller Award", "", { names: ["Josée Deshaies"] });
}
{ // 26 Dec 2026: TV sections may pass only curated scripted series and TV-award coverage
  check(!filmGate({ t: "The 3 Best Movies to Watch on Hulu This Week", d: "thewrap.com", f: "thewrap-movies", sec: 1 }).ok, "film section cannot bypass the streaming-guide exclusion");
  check(!filmGate({ t: "TPEC Changes Name, Extends Membership Beyond TV Publicity", d: "variety.com", f: "variety-awards", sec: 1 }).ok, "awards section cannot bypass the Film/Awards editorial gate");
  check(filmGate({ t: "‘Dune: Part Three’ Cinematographer Linus Sandgren on Shooting With Different Formats", d: "hollywoodreporter.com", f: "thr-film", sec: 1 }).ok, "genuine film craft story remains in a Film section");
  check(filmGate({ t: "Hong Kyung-pyo Wins Best Cinematography at the 2026 Grimae Awards", d: "hancinema.net", f: "hancinema-awards", sec: 1 }).ok, "genuine film cinematography award remains in an Awards section");
  check(!filmGate({ t: "‘SNL’ Pays Tribute To Stephen DeMaria, Show’s 50-Year Carpenter & Foreman", d: "deadline.com", f: "deadline-tv", sec: 1 }).ok, "TV story is out even if section metadata is ambiguous");
  check(!filmGate({ t: "BBC Chair Says “We Should Talk To Public More About How We Spend Our Money” As Funding Debate Rages", d: "deadline.com", f: "deadline-tv", sec: "tv" }).ok, "BBC funding and TV broadcaster business is out");
  check(!filmGate({ t: "L.A. Lakers Face TV Crisis As Charter’s Spectrum SportsNet Halts $200M Annual Rights Payments", d: "deadline.com", f: "deadline-tv", sec: "tv" }).ok, "sports rights and TV crisis story is out");
  check(!filmGate({ t: "Where to Stream UFC 335: Oliveira vs. Lopes", d: "hollywoodreporter.com", f: "thr-tv", sec: "tv" }).ok, "sports streaming story is out");
  check(!filmGate({ t: "Jamie Newton, Former ‘Survivor’ Player, Dies at 45", d: "hollywoodreporter.com", f: "thr-tv", sec: "tv" }).ok, "reality TV story is out");
  check(!filmGate({ t: "Lego’s Parent Company Acquires Theme Park Group Merlin Entertainments", d: "variety.com", f: "variety-global", sec: "tv" }).ok, "non-film business story is out");
  check(!filmGate({ t: "‘The Perfect Couple’ Season 2 Nixed at Netflix", d: "thewrap.com", f: "thewrap-tv", sec: "tv" }).ok, "scripted TV cancellation is out");
  check(!filmGate({ t: "‘Cable Guy’ Pilot With Jake Johnson Not Moving Forward at Hulu", d: "variety.com", f: "variety-tv", sec: "tv" }).ok, "TV pilot news is out");
  for (const x of [
    {t:"‘Stranger Things’ Season 5 Wraps Filming in Atlanta",d:"deadline.com",f:"deadline-tv",sec:"tv"},
    {t:"Marvel’s TV Series ‘VisionQuest’ Begins Filming",d:"variety.com",f:"variety-tv",sec:"tv"},
    {t:"HBO’s ‘Harry Potter’ TV Series Names Its Showrunner",d:"hollywoodreporter.com",f:"thr-tv",sec:"tv"},
    {t:"‘Shōgun’ Cinematographer on Lighting Feudal Japan for the Series",d:"theasc.com",f:"variety-tv",sec:"tv"}
  ]) check(filmGate(x).ok, "curated scripted TV is allowed in a TV section: "+x.t);
  for (const x of [
    {t:"2026 Emmy Nominations: Best TV Movie and Limited Series Lead the Field",d:"variety.com",f:"variety-awards",sec:1},
    {t:"BAFTA TV Awards 2026: TV Movie and Limited Series Nominees Revealed",d:"deadline.com",f:"deadline-awards",sec:1},
    {t:"Golden Globes 2027: Best TV Movie and Limited Series Nominees Announced",d:"hollywoodreporter.com",f:"thr-awards",sec:1}
  ]) check(filmGate(x).ok && filmGate(x).code==="festivals", "TV movie/limited-series nominations are awards news: "+x.t);
  for (const x of [
    {t:"UK Raises Independent Film Tax Credit to 53%",d:"screendaily.com"},
    {t:"Paramount and Skydance Complete Merger to Create a New Studio Group",d:"variety.com"},
    {t:"Focus Features Names Anna Smith President of Production",d:"variety.com"},
    {t:"European Film Market Report Forecasts a Shift in Theatrical Exhibition",d:"screendaily.com"}
  ]) check(filmGate(x).ok && filmGate(x).code==="industry", "Industry News is classified separately: "+x.t);
  for (const x of [
    {t:"Warner Bros. Discovery Announces Layoffs Across Its Film Division",d:"variety.com"},
    {t:"Netflix Stock Rises 4% After Quarterly Earnings Beat Estimates",d:"bloomberg.com"}
  ]) check(!filmGate(x).ok, "generic corporate/stock noise stays out: "+x.t);
  check(!filmGate({ t: "Canon EOS R50 V Mirrorless Camera on sale for $469 USD", d: "newsshooter.com", f: "newsshooter", sec: 1 }).ok, "camera shopping promotion is out of Film News");
  check(!screenStored({ t: "83488_Ceilândia Esporte Clube vs San Salvador BSC", s: "懂球帝", d: "m.dongqiudi.com", f: "Awards: BSC Awards", v: "gnews" }).ok, "sport: club fixture with BSC out of the cinematography lane");
}
console.log(fail ? `Classify: ${fail} of ${n} failures` : `Classify: all ${n} passed`);
process.exit(fail ? 1 : 0);
