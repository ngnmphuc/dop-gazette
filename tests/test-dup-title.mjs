// Same-source duplicates and publisher affixes (node tests/test-dup-title.mjs)
// The page's copy (js/dedupe.js) must answer like scripts/lib/dup-title.mjs; build-indexes marks the copies.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import * as S from "../scripts/lib/dup-title.mjs";
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const P = await import("data:text/javascript;base64," + Buffer.from(fs.readFileSync(path.join(REPO, "js/dedupe.js"), "utf8")).toString("base64"));
let fail = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { fail++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

// (a) CNA: an article and its video report about Mark Lee Ping-bing in London (f800a74f6c0 / f4a0e522f3b)
const cnaA = { id: "f800a74f6c0", t: "李屏賓赴倫敦台灣電影季 談成功關鍵是願意冒險、追求真實就能動人 【專訪】", u: "https://www.cna.com.tw/news/acul/202612090039.aspx", s: "中央社 CNA", d: "cna.com.tw", p: "2026-12-09T03:32:00Z", at: "2026-12-09T04:16:41Z", k: "Interview", m: "t", l: "zh", n: ["Ping Bin Lee"], sc: 8, i: "https://imgcdn.cna.com.tw/x.jpg" };
const cnaB = { id: "f4a0e522f3b", t: "李屏賓倫敦談電影 成功關鍵在冒險", u: "https://www.cna.com.tw/video/news/4357814", s: "中央社 CNA", d: "cna.com.tw", p: "2026-12-09T08:54:51Z", at: "2026-12-11T07:02:10Z", k: "News", m: "t", l: "zh", n: ["Ping Bin Lee"], sc: 6, i: "https://img.youtube.com/vi/x/maxresdefault.jpg" };
// (b) Cinematography World: a colon-prefix edit, the second copy through Google News
const cwA = { id: "fd4f3830072", t: "Natural history’s next evolution: Blue-chip cinematography blended with landmark VFX", u: "https://www.cinematography.world/natural-historys-next-evolution/", s: "Cinematography World", d: "cinematography.world", p: "2026-12-11T13:08:14Z", at: "2026-12-11T13:32:12Z" };
const cwB = { id: "f9bcc1cdf83", t: "Blue-chip cinematography blended with landmark VFX", u: "https://news.google.com/rss/articles/CBMitwFB", s: "Cinematography World", d: "cinematography.world", p: "2026-12-11T13:09:02Z", at: "2026-12-11T21:02:10Z" };
// CinePlay publishes one Dune article through locale-specific routes.
const cineplayEn = { id: "fc135792468", t: "‘Dune: Part Three’ Brings Together a Hollywood Dream Team", u: "https://www.cineplay.co.kr/en-us/articles/31329", s: "CinePlay", d: "cineplay.co.kr", p: "2026-12-15T04:08:00Z", at: "2026-12-15T04:28:06Z", x: "An article about the Dune: Part Three feature film and its production team.", n: [] };
const cineplayVi = { id: "fa246813579", t: "‘Dune: Part Three’ quy tụ đội ngũ trong mơ của Hollywood", u: "https://www.cineplay.co.kr/vi-vn/articles/31329", s: "CinePlay", d: "cineplay.co.kr", p: "2026-12-15T04:08:00Z", at: "2026-12-15T04:30:06Z", x: "An article about the Dune: Part Three feature film and its production team.", n: [] };
const cineplayFr = { ...cineplayEn, id: "fb135792468", t: "« Dune : troisième partie » : le rêve hollywoodien", u: "https://www.cineplay.co.kr/fr-fr/articles/31329" };
// Cross-outlet: the same Mark Lee Ping-bing interview, a long headline and a re-blog (12 Dec 2026)
const pA = { id: "fc988843f5b", t: "Hou Hsiao-hsien Cinematographer Mark Lee Ping-bing on the Director’s Alzheimer’s, His Own ‘Goodbye South, Goodbye’ Regrade and a Possible 2027 Ang Lee Shoot", u: "https://variety.com/2026/film/asia/hou-hsiao-hsien-dp-directors-alzheimers-next-ang-lee-film-1236971621/", s: "Variety Asia", d: "variety.com", p: "2026-12-10T19:43:34Z", n: ["Ping Bin Lee"] };
const pB = { id: "f4e9f9ff687", t: "Hou Hsiao-hsien's DP on the Director's Alzheimer's, Next Ang Lee Film", u: "https://www.indiewire.com/news/hou-dp-alzheimers", s: "IndieWire", d: "indiewire.com", p: "2026-12-10T21:32:11Z" };
for (const [name, M] of [["scripts/lib/dup-title.mjs", S], ["js/dedupe.js", P]]) {
  ok(M.sameSourceDup(cnaA, cnaB), `${name}: CNA article + video report (CJK, same DoP, same outlet, 72 h) are one story`);
  ok(!M.sameSourceDup(cnaA, { ...cnaB, d: "udn.com", s: "UDN" }), `${name}: another outlet is not a same-source copy`);
  ok(!M.sameSourceDup(cnaA, { ...cnaB, p: "2026-12-20T08:00:00Z", at: "2026-12-20T08:00:00Z" }), `${name}: more than 72 hours apart is not a copy`);
  ok(M.sameSourceDup(cwA, cwB), `${name}: "X: Y" / "Y" from the same outlet are one story`);
  ok(M.sameSourceDup(cineplayEn, cineplayVi) && M.sameSourceDup(cineplayEn, cineplayFr), `${name}: CinePlay EN/VI/FR routes for one Dune article collapse`);
  ok(!M.sameSourceDup(cineplayEn, { ...cineplayVi, u: "https://www.cineplay.co.kr/vi-vn/articles/31330" }), `${name}: a different CinePlay article ID is not collapsed`);
  ok(M.crossOutletDup(pA, pB) && !M.crossOutletDup(pA, { ...pB, p: "2026-12-20T10:00:00Z" }), `${name}: cross-outlet copy within 72 hours only`);
  // (c) publisher affixes
  ok(M.stripPublisher("The American Society of Cinematographers | Barco Unveils SP2K-E mFusion", "The ASC") === "Barco Unveils SP2K-E mFusion", `${name}: "The American Society of Cinematographers | …" stripped`);
  ok(M.stripPublisher("Alec Baldwin on the Oscars - World of Reel", "World of Reel") === "Alec Baldwin on the Oscars", `${name}: "… - World of Reel" stripped`);
  ok(M.stripPublisher("Inside the lighting of Hamnet | British Cinematographer", "British Cinematographer") === "Inside the lighting of Hamnet", `${name}: "… | British Cinematographer" stripped`);
  ok(M.stripPublisher("Spider-Man - Into the Verse", "Variety") === "Spider-Man - Into the Verse" && M.stripPublisher("Cut to crew | When light tells the story", "Deccan Herald") === "Cut to crew | When light tells the story", `${name}: other segments kept`);
  ok(M.stripPublisher("Variety | Review", "Variety") === "Variety | Review", `${name}: never down to a single word`);
  // different stories from one outlet stay apart (seen on the archive, 12 Dec 2026)
  const v = (id, t, h = 0) => ({ id, t, s: "Deadline", d: "deadline.com", p: new Date(Date.parse("2026-12-10T10:00:00Z") + h * 36e5).toISOString() });
  ok(!M.sameSourceDup(v("a", "Sarah Pidgeon Joins Meryl Streep Netflix Series ‘The Corrections’"), v("b", "Ebon Moss-Bachrach Joins Meryl Streep Netflix Series ‘The Corrections’", 3)), `${name}: two castings in one series are two stories`);
  ok(!M.sameSourceDup(v("a", "2027 Golden Globe Nomination Predictions – Motion Picture"), v("b", "2027 Golden Globe Nomination Predictions – Television", 1)), `${name}: Motion Picture / Television predictions apart`);
  ok(!M.sameSourceDup(v("a", "Best Films of 2026: Editors’ Poll"), v("b", "Best Films of 2026: Individual Ballots", 1)), `${name}: year-end lists apart`);
  ok(!M.sameSourceDup(v("a", "The Cinematography Podcast Episode 12: Lighting the Night"), v("b", "The Cinematography Podcast Episode 13: Lighting the Night", 24)), `${name}: different episode numbers apart`);
  ok(!M.sameSourceDup({ ...v("a", "Łukasz Żal PSC wins ToruńCAMERIMAGE Golden Frog for Fatherland"), s: "British Cinematographer", d: "britishcinematographer.co.uk" }, { ...v("b", "Łukasz Żal PSC / Fatherland", 2), s: "British Cinematographer", d: "britishcinematographer.co.uk" }), `${name}: an interview headline is not the award news`);
  ok(M.sameSourceDup(v("a", "Viola Davis Exits As Lead Of Paramount+ Series 'Ascent' (Exclusive)"), v("b", "Viola Davis Exits Paramount+ Series ‘Ascent’", 5)), `${name}: an edited headline (every word of the shorter in the longer) is one story`);
}
ok(S.crossOutletDup(pA, pB) && S.crossOutletDup(pB, pA), "cross-outlet: the two Ping Bin Lee headlines (DP = cinematographer, shoot = film, possessives, quotes) are one story");
ok(S.sameSourceDup(pA, { ...pA, id: "fa914a2fc08", s: "Variety Global", u: "https://variety.com/2026/film/global/hou-hsiao-hsien-dp-directors-alzheimers-next-ang-lee-film-1236971621/" }), "one article under two sections of a site (same slug and id) is one story");
ok(!S.crossOutletDup({ id: "w1", t: "Interview: ‘Wild Horse Nine’ Cinematographer Ben Davis on His Return to Easter Island", s: "AwardsWatch", d: "awardswatch.com", p: "2026-12-08T10:00:00Z", n: ["Ben Davis"] }, { id: "w2", t: "‘Wild Horse Nine’ Cinematographer Ben Davis On Reuniting With Martin McDonagh and Shooting Easter Island", s: "Deadline", d: "deadline.com", p: "2026-12-08T12:00:00Z", n: ["Ben Davis"] }), "cross-outlet: two outlets' own interviews with one cinematographer stay two stories");
ok(!S.crossOutletDup({ id: "c1", t: "Sarah Pidgeon Joins Meryl Streep Netflix Series ‘The Corrections’", s: "Deadline", d: "deadline.com", p: "2026-12-08T10:00:00Z" }, { id: "c2", t: "Ebon Moss-Bachrach Joins Meryl Streep Netflix Series ‘The Corrections’", s: "Variety", d: "variety.com", p: "2026-12-08T12:00:00Z" }), "cross-outlet: two castings in one series stay apart");
ok(S.richer(cwA, cwB) === cwA && S.richer(cwB, cwA) === cwA, "the direct publisher link wins over the Google News copy");
ok(S.richer(cnaA, cnaB) === cnaA, "the article (richer record) wins over the video report");
ok(P.dedupeSameSource([cnaB, cnaA, cwA, cwB]).map((x) => x.id).join() === "f800a74f6c0,fd4f3830072", "page safety net: one story per copy group, richer record kept");

// build-indexes marks the copies over the archive (both days, outside latest.json too)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dup-"));
fs.mkdirSync(path.join(tmp, "data/feed/days"), { recursive: true });
fs.cpSync(path.join(REPO, "config"), path.join(tmp, "config"), { recursive: true });
fs.copyFileSync(path.join(REPO, "data/watchlist.json"), path.join(tmp, "data/watchlist.json"));
const tag = (x) => ({ ...x, k: x.k || "News", m: "t", l: x.l || "en", cv: 5, f: "Name: Ping Bin Lee (zh)", v: "gnews", n: x.n || ["Ping Bin Lee"] });
fs.writeFileSync(path.join(tmp, "data/feed/days/2026-12-09.json"), JSON.stringify([tag(cnaA)]));
fs.writeFileSync(path.join(tmp, "data/feed/days/2026-12-11.json"), JSON.stringify([tag(cnaB), tag({ ...cwA, n: ["Ping Bin Lee"], t: cwA.t + " with Mark Lee Ping-bing cinematography" }), tag({ ...cwB, n: ["Ping Bin Lee"], t: cwB.t + " with Mark Lee Ping-bing cinematography" })]));
fs.writeFileSync(path.join(tmp, "data/feed/days/2026-12-10.json"), JSON.stringify([tag(pA), tag({ ...pB, n: [] })]));
// Locale-translated versions all carry the same film/cinematographer context in the source lede.
const cineplayContext = "A feature film article about cinematographer Linus Sandgren and the production of Dune: Part Three.";
fs.writeFileSync(path.join(tmp, "data/feed/days/2026-12-15.json"), JSON.stringify([tag({ ...cineplayEn, x: cineplayContext })]));
fs.writeFileSync(path.join(tmp, "data/feed/days/2026-12-16.json"), JSON.stringify([tag({ ...cineplayVi, x: cineplayContext }), tag({ ...cineplayFr, x: cineplayContext })]));
fs.writeFileSync(path.join(tmp, "data/feed/latest.json"), "[]");
execFileSync(process.execPath, [path.join(REPO, "scripts/build-indexes.mjs"), "--full"], { env: { ...process.env, INDEX_ROOT: tmp }, encoding: "utf8" });
const off = JSON.parse(fs.readFileSync(path.join(tmp, "data/feed/offfront.json"), "utf8"));
ok(off.duplicates.f4a0e522f3b === "f800a74f6c0" && off.duplicateGroups.f800a74f6c0.includes("f4a0e522f3b"), "build-indexes: the CNA video report is marked a copy of the article, over day files outside latest.json");
ok(off.duplicates.f9bcc1cdf83 === "fd4f3830072", "build-indexes: the Google News copy is marked a copy of the direct link");
ok(off.duplicates.f4e9f9ff687 === "fc988843f5b" && off.duplicateGroups.fc988843f5b.includes("f4e9f9ff687"), "build-indexes: the re-blog joins the original interview's group (one lead, Also covered by)");
const cineplayGroup = Object.entries(off.duplicateGroups).find(([rep, members]) => [cineplayEn.id, cineplayVi.id, cineplayFr.id].every(id => id === rep || members.includes(id)));
ok(!!cineplayGroup, "build-indexes: all locale copies of one CinePlay Dune article join the same archive duplicate group");
const once = fs.readFileSync(path.join(tmp, "data/feed/offfront.json"), "utf8");
execFileSync(process.execPath, [path.join(REPO, "scripts/build-indexes.mjs"), "--full"], { env: { ...process.env, INDEX_ROOT: tmp }, encoding: "utf8" });
ok(fs.readFileSync(path.join(tmp, "data/feed/offfront.json"), "utf8") === once, "build-indexes: the scrub is idempotent (a second run writes the same file)");
{ // 13 Dec 2026: one news event from several trade outlets
  const T = "2026-12-13T10:00:00Z", m = (t, s, d) => ({ id: t.slice(0, 12) + d, t, s, d, p: T, at: T });
  const ok = (a, b, want, msg) => { const r = S.crossOutletDup(a, b); if (r !== want || P.crossOutletDup(a, b) !== want) { console.log("FAIL", msg); process.exitCode = 1; } else console.log("ok  ", msg); };
  ok(m("Box Office: ‘Zero A.D.: The Birth of Christ’ Lands at No. 1 With $6.28 Million, Overtaking ‘The Hunger Games’", "Variety", "variety.com"), m("‘Zero A.D.’ Lands No. 1 at Box Office for Angel Ahead of ‘Dunesday’ Windfall", "TheWrap", "thewrap.com"), true, "trade: same box-office story merges");
  ok(m("Mick Jagger Dons Drag in Shock ‘SNL’ Cameo as the Virgin Mary’s Mother", "Variety", "variety.com"), m("Mick Jagger Crashes Robert De Niro’s ‘SNL’ Nativity Sketch In Drag As Mary’s Bickering Mother", "Deadline", "deadline.com"), true, "trade: same sketch story merges");
  ok(m("‘Zero A.D.: The Birth of Christ’ Review: A Handsome but Dreary Nativity Story", "Variety", "variety.com"), m("‘Zero A.D.’ Lands No. 1 at Box Office for Angel", "TheWrap", "thewrap.com"), false, "trade: review and box office of one film stay apart");
  ok(m("‘SNL’ Cold Open Sees Aziz Ansari’s Kash Patel Make Fools of Themselves", "Variety", "variety.com"), m("‘SNL’ Host Robert De Niro Bashes Trump", "Deadline", "deadline.com"), false, "trade: two SNL stories stay apart");
}
{ // 13 Dec 2026: rare-word event duplicates (eventDup)
  const T = "2026-12-13T10:00:00Z", m = (id, t, s) => ({ id, t, s, d: s.toLowerCase() + ".com", p: T, at: T });
  const xs = [m("a", "Lionsgate & Mediawan In Talks Over Possible Merger – Report", "Deadline"), m("b", "Lionsgate Studios and France’s Mediawan Are in Merger Talks", "Variety"),
    m("c", "Neon Acquires Julius Onah’s Jean-Michel Basquiat Biopic ‘Samo Lives’", "Variety"), m("d", "Neon Takes Global To Jean-Michel Basquiat Biopic ‘Samo Lives’", "Deadline"),
    m("e", "‘Samo Lives’ Review: Basquiat Biopic Finds Its Voice", "IndieWire"), m("f", "Dune: Part Three Opens Big Worldwide", "Variety"), m("g", "Dune: Part Three Cinematographer On Shooting IMAX", "Deadline")];
  for (let k = 0; k < 30; k++) xs.push(m("z" + k, "Dune Part Three story number " + k, "X" + k));
  const DF = S.docFreq(xs), by = (id) => xs.find((x) => x.id === id);
  const ok = (c, msg) => { if (!c) { console.log("FAIL", msg); process.exitCode = 1; } else console.log("ok  ", msg); };
  ok(S.eventDup(by("c"), by("d"), DF), "event: Neon Basquiat acquisition in two outlets merges");
  ok(!S.eventDup(by("c"), by("e"), DF), "event: a review is not the acquisition news");
  ok(!S.eventDup(by("f"), by("g"), DF), "event: two Dune stories with only common words stay apart");
}
console.log(fail ? `Dup-title test: ${fail} of ${n} failed` : `Dup-title test: all ${n} passed`);
process.exit(fail ? 1 : 0);
