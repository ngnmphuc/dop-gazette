#!/usr/bin/env node
// Film News editorial gate (classify.mjs filmGate v10 → film-news.mjs filmNewsCheck), no network.
// tests/fixtures/film-news-cases.json: real film press headlines labelled by hand, and synthetic cases per group of the
// editorial brief (projects, filmmakers, cinematographers, production, festivals, industry, scripted-TV craft, casting,
// private life, gossip, fashion, unscripted TV, guides, promotions, predictions, music, keyword traps, no-keyword film
// news, and the shieldApplied regression). Synthetic cases must all pass. Real cases: every miss is listed; the run
// fails when the real-case accuracy falls under 95 % or a miss is not marked "known".
// Plus reason codes and structure checks.
import "./tv-config-only.mjs";
import "./test-news-policy.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { filmGate, screen } from "../scripts/lib/classify.mjs";
import { PILLARS, PATH_PILLAR } from "../js/filmpillars.js";
import { filmNewsCheck, KEEP_CODES, DROP_CODES, REJECT_CODES } from "../scripts/lib/film-news.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const F = JSON.parse(fs.readFileSync(path.join(ROOT, "tests", "fixtures", "film-news-cases.json"), "utf8"));
let pass = 0, fail = 0;
const check = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL " + m); } };
const run = (c) => filmGate({ t: c.t, te: c.te || "", x: c.x || "", d: c.d || "", u: c.u || "", f: c.f || "", l: c.l || "en" });

// Synthetic: all must pass
const groups = {};
for (const c of F.synthetic) {
  const g = run(c), got = g.ok ? "keep" : "drop";
  groups[c.group] = groups[c.group] || [0, 0];
  groups[c.group][got === c.expect ? 0 : 1]++;
  check(got === c.expect, `[${c.group}] expected ${c.expect}, got ${got} (${g.code}): ${c.t}`);
  check(g.ok ? KEEP_CODES.includes(g.code) : DROP_CODES.includes(g.code), `[${c.group}] reason code "${g.code}" is a known code: ${c.t}`);
}
// Six subjects and the reject codes (26 Dec 2026): the exact subject or code of every case
for (const c of F.subjects) { const g = run(c); check((g.ok ? "keep" : "drop") === c.expect && g.code === c.code, `[subjects] expected ${c.expect} ${c.code}, got ${g.ok ? "keep" : "drop"} ${g.code} (${g.detail}): ${c.t} ${c.u || ""}`); }
check(KEEP_CODES.join() === "production,craft,interviews,festivals,criticism,industry", "exactly six subjects including Industry News");
{ const C = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "filter-v4.json"), "utf8"));
  check(C.version === 12 && C.filmNews.pillars.join() === PILLARS.join(), "filter-v4.json version 12 names the same six subjects");
  for (const w of C.filmNews.positiveUrlPath) check(PILLARS.includes(PATH_PILLAR[w]), `the site section /${w}/ has a subject`);
  for (const [w, code] of Object.entries(C.filmNews.negativeUrlPath)) check(REJECT_CODES.includes(code), `the site section /${w}/ has a reject code`);
  for (const r of [...C.filmNews.reject, ...C.filmNews.leadReject]) check(REJECT_CODES.includes(r.code), `known reject code ${r.code}`);
  const G = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "gather.json"), "utf8"));
  for (const f of [...G.feeds, ...G.siteSearches, ...G.podcasts, ...G.youtube]) if (f.pillar) check(PILLARS.includes(f.pillar), `${f.id || f.name}: subject ${f.pillar}`); }
// The gather judges before it translates: a foreign headline from a film outlet waits for its translation, is judged on
// the English headline afterwards, and box office or gossip in its own language is out at once
{ const ja = { t: "名作がよみがえる冬", d: "cine21.com", f: "Site: Cine21", l: "ja", u: "https://cine21.com/news/view/20261224" }, a = filmGate(ja);
  check(a.ok && a.pending === true, "an untranslated story of a foreign film outlet waits for its translation");
  const b = filmGate({ ...ja, te: "Interview: Hirokazu Kore-eda on Directing ‘Sheep in the Box’" }); check(b.ok && !b.pending && b.code === "interviews", "once translated it is judged on the English headline");
  check(!filmGate({ ...ja, te: "Idol Group Announces Arena Tour" }).ok, "once translated an off-topic story is out");
  check(!filmGate({ ...ja, t: "人気俳優の熱愛が発覚" }).ok, "gossip in Japanese is out before the translation");
  check(!filmGate({ ...ja, f: "", d: "example.jp" }).ok, "an unknown foreign site is not kept waiting"); }
// The Cinematography gate keeps its own rules: another department stays out there, and is craft in Film News
{ const t = "Composer Hildur Guðnadóttir on the Original Score of ‘Hamnet’"; check(!screen({ title: t, trust: "film" }).ok && filmGate({ t, d: "variety.com" }).code === "craft", "film music: craft in Film News, never in Cinematography"); }
// Real headlines
let ok = 0, unknownMiss = 0;
const misses = [];
for (const c of F.real) {
  const g = run(c), got = g.ok ? "keep" : "drop";
  if (got === c.expect) { ok++; continue; }
  misses.push(`${c.known ? "known " : ""}${c.expect === "keep" ? "false negative" : "false positive"} (${g.code}): ${c.te || c.t}`);
  if (!c.known) unknownMiss++;
}
const acc = ok / F.real.length;
check(acc >= 0.95, `real-headline accuracy ${(acc * 100).toFixed(1)} % ≥ 95 %`);
if (misses.length) { console.log(`  Real-headline misses (${misses.length}):`); for (const m of misses) console.log("    " + m); }
check(unknownMiss === 0, `every real-headline miss is marked "known" in the fixture (${unknownMiss} unmarked)`);

// TV and Industry News: positives are tightly scoped; their exclusion cases must remain excluded.
for (const [t,d,code] of [
  ["‘Stranger Things’ Season 5 Wraps Filming in Atlanta","deadline.com","production"],
  ["Marvel’s TV Series ‘VisionQuest’ Begins Filming","variety.com","production"],
  ["HBO’s ‘Harry Potter’ TV Series Names Its Showrunner","hollywoodreporter.com","production"],
  ["‘Severance’ Renewed for Season 4","variety.com","production"],
  ["‘Shōgun’ Cinematographer on Lighting Feudal Japan for the Series","theasc.com","craft"],
  ["2026 Emmy Nominations: Best TV Movie and Limited Series Lead the Field","variety.com","festivals"],
  ["BAFTA TV Awards 2026: TV Movie and Limited Series Nominees Revealed","deadline.com","festivals"],
  ["UK Raises Independent Film Tax Credit to 53%","screendaily.com","industry"],
  ["Paramount and Skydance Complete Merger to Create a New Studio Group","variety.com","industry"],
  ["Focus Features Names Anna Smith President of Production","variety.com","industry"],
  ["European Film Market Report Forecasts a Shift in Theatrical Exhibition","screendaily.com","industry"],
]) { const g=run({t,d}); check(g.ok && g.code===code, `curated TV/industry kept as ${code}: ${t} (${g.code})`); }
for (const [t,d] of [
  ["‘Stranger Things’ Recap: Everything That Happened in the Finale","variety.com"],
  ["‘Culinary Class Wars’ Season 3 Swaps Solo Chefs for Restaurant Teams","variety.com"],
  ["‘The Perfect Couple’ Season 2 Nixed at Netflix","thewrap.com"],
  ["Netflix Stock Rises 4% After Quarterly Earnings Beat Estimates","bloomberg.com"],
  ["Warner Bros. Discovery Announces Layoffs Across Its Film Division","variety.com"],
  ["Neon Acquires North American Rights to Palme d’Or Winner","deadline.com"],
  ["Animated Sci-Fi Movie ‘Moonfish’ Acquired in North America by Dekanalog","variety.com"],
  ["‘South of Midnight’ Video Game TV Series Adaptation Set From Higher Ground","variety.com"],
]) { const g=run({t,d}); check(!g.ok, `TV/industry noise remains excluded: ${t} (${g.code})`); }
// Structure: hard exclusions win over a craft name, a craft word, a pure craft source and a film word
for (const [t, d] of [
  ["Cinematographer Roger Deakins Spotted on Date With Mystery Woman", "ew.com"],
  ["Mark Lee Ping-bing Fans React to Viral Photo", "britishcinematographer.co.uk"],
  ["Anamorphic Lens Maker’s Founder Arrested on Fraud Charges, Film Industry Shocked", "variety.com"],
]) { const g = run({ t, d }); check(!g.ok && /^(?:irrelevant|reject)_/.test(g.code), `an exclusion is never lifted by a craft or film signal: ${t} (${g.code})`); }
// URL-level exclusions apply even when the headline resembles a legitimate feature.
for (const [t, u, d] of [
  ["biopic Reviews and Features", "https://www.lwlies.com/genre/biopic", "lwlies.com"],
  ["Best films", "https://example.com/category/reviews", "example.com"],
  ["Person credits", "https://example.com/name/jane-doe/filmography", "example.com"],
  ["A franchise", "https://www.the-numbers.com/movies/franchise/Marvel", "the-numbers.com"],
]) {
  const g = filmGate({ t, d, u });
  check(!g.ok && g.code === "not_article", `non-editorial URL is excluded: ${u} (${g.code})`);
}
// Editorial category/genre archives must not pass as article pages.
for (const u of ["https://www.lwlies.com/genre/biopic", "https://example.com/category/reviews", "https://example.com/tag/cinematography"]) {
  const g = filmGate({ t: "biopic Reviews and Features", d: new URL(u).hostname, u });
  check(!g.ok && g.code === "not_article", `category/archive URL is excluded: ${u} (${g.code})`);
}
// The Numbers franchise/database index pages are never editorial Film News.
for (const t of ["“Ant-Man” Movies", "“Beast (Marvel)” Movies", "“Winter Soldier” Movies", "“Mister Fantastic” Movies", "“Invisible Woman” Movies", "“Captain America” Movies"]) {
  const g = filmGate({ t, d: "the-numbers.com" });
  check(!g.ok && g.code === "irrelevant_database", `The Numbers database page is excluded: ${t} (${g.code})`);
}
// The filterTrace carries the reason; uncertain only for undecided stories from specialist outlets
const u = filmGate({ t: "Thoughts on a Long Year", d: "variety.com" }), v = filmGate({ t: "Thoughts on a Long Year", d: "example.com" });
check(!u.ok && u.code === "insufficient_film_context" && u.uncertain === true && u.filterTrace.uncertain === true, "an undecided story from a specialist outlet is marked uncertain");
check(!v.ok && v.uncertain === false, "an undecided story elsewhere is not marked uncertain");
const k = filmGate({ t: "‘Sirât’ Wins the Jury Prize at Cannes", d: "deadline.com" });
check(k.ok && k.filterTrace.matchedRules[0] === k.code && k.filterTrace.action === "accept", "an accepted story records its reason code in filterTrace.matchedRules");
// Quoted film titles do not trigger exclusions ("Kiss", "Wedding" in a title)
check(run({ t: "‘The Wedding Banquet’ Remake Wraps Filming in Seattle", d: "deadline.com" }).ok, "a quoted title containing an excluded word is not excluded");
// The description supports a named film, never a personal-life headline
check(!run({ t: "Chelsea Handler shares personal life update", x: "A film, movie and cinema podcast description.", d: "youtube.com" }).ok, "a description never rescues a personal-life headline");
check(filmNewsCheck({ title: "Sofia Coppola and Kirsten Dunst Reunite", desc: "The pair will make a new feature film, which begins production in Rome next year." }).ok, "the description supports a headline that names filmmakers");

console.log("Groups:", Object.entries(groups).map(([g, [a, b]]) => `${g} ${a}/${a + b}`).join(", "));
// 13 Dec 2026 audit: real leaks of 10–12 Dec 2026 (sport, stage, food, merchandise, software, fashion, talk shows,
// gossip in quoted speech, gossip outlets, music lawsuits, magazine credit blocks) and the film stories next to them
for (const [t, d] of [
  ["Jeff Bezos & Facebook Co-Founder Eduardo Saverin Get Greenlight To Buy Into English Football Giants Liverpool", "deadline.com"],
  ["BSC Young Boys vs Thun Kick-off Time, TV Channel, Form, H2H & Injuries | Swiss Super League | All Football", "m.dongqiudi.com"],
  ["Cristiano Ronaldo scores twice as Al Nassr win Saudi Pro League clash", ""],
  ["‘Galileo’ Broadway Review: Raúl Esparza-Led Rock Musical Falls Short of the Heavens", "variety.com"],
  ["Tony-Winning Musical ‘Once’ Sets Brisbane Premiere at QPAC", "variety.com"],
  ["Multi-Michelin-Starred Chef Ryan Ratino Makes West Coast Debut with Ôde by Jônt", "hollywoodreporter.com"],
  ["The DUNE: PART THREE x IMAX Film Projector Popcorn Bucket is Now Available", "boxofficepro.com"],
  ["INSYDIUM releases NeXus 2026.1 for Cinema 4D and Blender", "provideocoalition.com"],
  ["The Luckiest Designer Label to Wear to the Golden Globes, According to Decades of Data", "parade.com"],
  ["Photos Of Zendaya’s Method Dressing For ‘Dune: Part Three’", "deadline.com"],
  ["Charles Barkley won’t go on ‘The View’ because cohosts are ‘bitter women’ with opinions", "ew.com"],
  ["‘View’ star Sara Haines reveals sexual fantasy her husband won’t perform", "ew.com"],
  ["‘Frasier’ Star Kelsey Grammer Says Americans Who Are Struggling Financially Should ‘Get a Second Job’ or ‘Move’", "variety.com"],
  ["Did Robert Pattinson get a Golden Globe nom because he was cast as James Bond?", "celebitchy.com"],
  ["Gotye Sues Doechii for $10 Million Over ‘Somebody That I Used to Know’ Sample in ‘Anxiety’", "variety.com"],
  ["DistroKid Seeks Dismissal of Universal Music Copyright Lawsuit", "variety.com"],
  ["DIRECTOR: JAMES WATKINS PRODUCTION COMPANY: DC STUDIOS AND 6TH & IDAHO PRODUCTIONS", "assets.adg.org"],
  ["AMANDA SERINO ANDREW L. JONES & DOUG CHIANG", "assets.adg.org"],
]) { const g = run({ t, d }); check(!g.ok, `audit 13 Dec: out "${t.slice(0, 60)}" (${g.why})`); }
for (const [t, d] of [
  ["Steph Curry Co-Directs Oscar Contender 'The Baddest Speechwriter of All'", "deadline.com"],
  ["Dash Shaw’s ‘Unknownia’ Boarded by the Match Factory Ahead of Sundance Premiere", "variety.com"],
  ["‘ToeJam & Earl’ Movie: Rudy Mancuso to Direct Video Game Adaptation From Amazon, Stephen Curry and Story Kitchen", "variety.com"],
  ["David Harbour On Reuniting With Kristen Bell In ‘Violent Night 2’ After They Were “Broadway Kids Together”", "deadline.com"],
  ["The first Spaceballs sequel trailer parodies Dune and Avatar : ‘We could win an award with this one’", "ew.com"],
  ["The region heads to Sundance 2027 with Marta Popivoda’s new film. Here’s everything you need to know", "vogue.rs"],

  ["PARANORMAL ACTIVITY On Broadway Scared Me In A Way The Film Could Not", "fangoria.com"],
]) { const g = run({ t, d }); check(g.ok, `audit 13 Dec: kept "${t.slice(0, 60)}" (${g.why})`); }
for (const [t, d] of [
  ["BBC Chair Says “We Should Talk To Public More About How We Spend Our Money” As Funding Debate Rages", "deadline.com"],
  ["L.A. Lakers Face TV Crisis As Charter’s Spectrum SportsNet Halts $200M Annual Rights Payments", "deadline.com"],
  ["Canon EOS R50 V Mirrorless Camera on sale for $469 USD", "newsshooter.com"],
  ["Netflix Orders Football Docuseries From ‘Welcome to Wrexham’ Producers", "deadline.com"],
]) {
  const g = run({ t, d });
  check(!g.ok, `scope regression: out "${t.slice(0, 62)}" (${g.why})`);
}
check(run({
  t: "‘Sonic The Hedgehog 4’ Trailer: Jim Carrey, Ben Schwartz & Kristen Bell Return To Animated Series",
  x: "Paramount has dropped the first trailer for Sonic the Hedgehog 4. The film hits cinemas on March 19, 2027."
}).ok, "an animated film franchise is not mistaken for a TV series when its theatrical release is explicit");

console.log(`Film News test: ${pass + fail} checks, ${pass} passed, ${fail} failed · ${F.synthetic.length} synthetic + ${F.real.length} real headlines (${ok} right, ${misses.length} misses)`);
process.exit(fail ? 1 : 0);
