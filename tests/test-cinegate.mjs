// What belongs under Cinematography (js/cinegate.js), on real headlines of December 2026.
//   node tests/test-cinegate.mjs
import { videoInScope, cineVerdict, gateContext, isDeath, oneAwardEach, oneDeathEach } from "../js/cinegate.js";
let bad = 0;
const check = (ok, what) => { console.log((ok ? "  ok   " : "  FAIL ") + what); if (!ok) bad++; };
const now = Date.parse("2026-12-24T05:00:00Z");
const ctx = gateContext({ festivals: [], announced: [{ id: "oscars", films: [], cats: [{ a: "Best Cinematography", n: [{ t: "Dune: Part Three" }, { t: "The Odyssey" }, { t: "Digger" }, { t: "La Bola Negra" }] }] }] },
  { names: [{ name: "Linus Sandgren" }, { name: "Hoyte van Hoytema" }, { name: "Emmanuel Lubezki" }, { name: "Adolpho Veloso" }, { name: "Caleb Deschanel" }, { name: "Roger Deakins" }, { name: "Ben Davis", hints: ["Ben Davis BSC"] }, { name: "Kim Ji-yong" }] }, now);
const v = (t, s = "Example", o = {}) => cineVerdict({ id: t, t, s, k: "News", ...o }, ctx);
for (const t of [
  "The American Society of Cinematographers | Viltrox Launches AF 40mm F1.2 Pro",
  "Viltrox AF 40mm F1.2 Pro lens review for cinema cameras",
  "New cage for Sony FX6 cinema camera", "ARRI launches SkyPanel lights",
  "Vintage Canon FD lenses for portrait photography", "Sony announces mirrorless camera",
  "New 50mm lens for Sony FX3", "Vintage Helios 44 lens review",
]) check(!v(t, "The ASC", { x: "Works with ARRI ALEXA 35 and PL mount cameras." }).keep, "exclude gear: " + t);
for (const t of ["Sony FX6 camera review", "ARRI ALEXA 35", "Viltrox launches 40mm T2.0 Cine Lens",
  "Vintage Canon FD lenses for filmmaking", "Using vintage Helios 44 lenses for cinematography",
  "Canon Cinema EOS C400 announced"])
  check(v(t, "The ASC").pillar === "gear_optics", "cinema gear: " + t);
check(v("SmallRig Macro Photography LED Light: Hands-On Field Test for cinematographers", "The ASC").pillar === "case_studies", "lighting field tests for cinematographers stay outside gear");
check(!v("SmallRig launches an LED light: field test for cinematographers", "The ASC").keep, "a launch still fails the accessory gate");
check(v("Film Noir Lighting in a Tight Space | Aputure STORM XT52", "The ASC").pillar === "case_studies", "lighting lesson stays outside gear");
for (const t of ["Phoebe Rensink // Cinematography Reel 2022", "DP Reel 2027", "Director of Photography | Reel", "Cinematography 2026 Reel", "ARRI France Showreel 2026 [4K HDR]", "Cinematography Show Reel", "DP Demo-Reel", "Dune: Part Three - Zendaya And Her Camera Featurette"]) {
  check(!v(t, "ARRIChannel", { m: "v", n: ["Linus Sandgren"] }).keep, "skip promo: " + t);
}
check(!v("1924 · American Cinematographer issue archive", "The ASC", { aiCraft: true }).keep, "skip ASC directory even with a positive craft label");
check(!v("The cinematography of Arrival", "The ASC", { u: "https://theasc.com/magazine_issue/?issues=1932" }).keep, "skip ASC year URL even if the title changes");
check(v("From the Archives: Cinematography of The Northman", "The ASC", { u: "https://theasc.com/article/the-northman/" }).keep, "keep ASC archive features");
// Left out: the owner's own examples (24 Dec 2026) first
for (const [t, s, o] of [
  ["RØDE Brings a New Switching Workflow and USB-C 4K ISO Recording to RØDECaster Video", "No Film School"],
  ["The American Society of Cinematographers | ROE Visual Unveils Sirius", "The ASC"],
  ["Nanlite Pico LED Mini Pocket Light", "No Film School"],
  ["NANLITE’s Got a New Rear-Camera Selfie Light for Your Smartphone Content", "No Film School"],
  ["HONOR ANNOUNCES HONOR MAGIC9 PRO MAX OPENS PRE-ORDER, BRINGING PROFESSIONAL CINEMATOGRAPHY TO YOUR HANDS", "Mena FN"],
  ["AWN Jobs Roundup, December 23: 65 Animation and VFX Openings Worldwide", "Animation World Network"],
  ["Canon Firmware Updates Are Available Now for the C400, C80, C50 and R5 C", "ProVideo Coalition"],
  ["Chamber Lighting Contest winners announced – Vote for the grand champion!", "Clearwater Tribune"],
  ["UNISEX grey hoodie 2026 – Camerimage shop", "Sklep Camerimage"],
  ["12/18/2026 The Last One Of 2026", "Ben Davis & Kelly K Show", { k: "Podcast", m: "a", n: ["Ben Davis"] }],
  ["SCIA Head Kim Ji-yong Holds First Nationwide Meeting on Responsible Investigation System", "조선일보", { n: ["Kim Ji-yong"] }],
  ["Jordan Gumberg seeking consistency and belief as he reaches DP World Tour milestone", "www.europeantour.com"],
  ["Gen Z cinema attendance climbs 35% in four years, Cinema United report says", "Screen Daily"],
  ["Sony FX5 in stock at B&H", "Newsshooter"], ["ARRI Live Production System LPS-1 SUP 1.6.0", "Newsshooter"],
  ["‘THE ODYSSEY’ LEADS BLACK FILM CRITICS CIRCLE AWARDS WITH FIVE WINS, INCLUDING BEST FILM", "FilmInk"],
  ["Clint Eastwood (1930–2026) – The Director Who Trusted the Dark", "CineD"],
]) { const r = v(t, s, o); check(!r.keep, `left out: ${t.slice(0, 70)} (${r.why || r.topic})`); }
// Kept, each under its tab
for (const [t, s, topic, o] of [
  ["DP Gris Jordana AEC on shooting \"La Bola Negra”", "ARRIChannel", "interviews", { k: "Interview", m: "v" }],
  ["272: \"Dune Part 3\" Cinematographer Linus Sandgren, FSF ASC", "Frame & Reference Podcast", "interviews", { k: "Interview", m: "a" }],
  ["Clubhouse Conversations — ‘Wicker’", "The ASC", "interviews", { k: "Interview" }],
  ["Behind the shot: how they filmed Blade Runner 2099", "Definition Magazine", "bts"],
  ["A Myth Made Real: How DP Hoyte van Hoytema Brought Christopher Nolan’s “The Odyssey” to Life in IMAX", "The Credits (MPA)", "bts"],
  ["Emmanuel Lubezki Braved Freezing Cold and Remote Locations to Shoot ‘The Revenant’ — but ‘Digger’ Was Even Harder", "IndieWire", "bts", { k: "Project" }],
  ["How I Stop Windows Blowing Out on Location", "Wandering DP", "masterclass", { k: "Video", m: "v" }],
  ["All 3 Dune Movies, Ranked by Cinematography", "FandomWire", "analysis"],
  ["Robert Eggers Prepares Werwulf and Changes Cinematographer", "Demokratis.co.id", "projects"],
  ["Lighting Emotion with One Tube Light", "Filmmakers Academy", "crafts"],
  ["Twenty films make the Oscars cinematography shortlist", "Cinematography World", "awards", { k: "Awards" }],
  ["Lomography Joseph Petzval 35 T/1.7 Cine Lens Announced – PL Mount, Seven Swirl Levels, Focus-Coupled Bokeh Control", "CineD", "tech"],
]) { const r = v(t, s, o); check(r.keep && r.topic === topic, `${topic}: ${t.slice(0, 70)} (${r.keep ? r.topic : "left out: " + r.why})`); }
check(v("‘Digger’ Was Even Harder for the Cinematographer").hot && !v("Coal digger photographed by a cinematographer").hot, "a one-word title counts only in quotation marks");
// Deaths: once per person, at most one a day, never a fiction or a tribute award
const d = (t, p, id) => ({ id: id || t, t, p, s: "x" });
const L = [
  d("Clint Eastwood obituary: giant of American cinema", "2026-12-23T00:00:00Z"), d("Meryl Streep pays tribute to late ‘Bridges of Madison County’ costar and director Clint Eastwood", "2026-12-23T20:00:00Z"),
  d("Clint Eastwood, Acting Icon and Oscar-Winning Director, Dead at 96", "2026-12-22T22:00:00Z"), d("Peter Hoffman, Movie Financier and Carolco Films President, Dies at 77", "2026-12-18T17:00:00Z"),
  d("Peter M. Hoffman Dies: Former Carolco Pictures CEO And Seven Arts Founder Was 77", "2026-12-18T18:00:00Z"), d("‘Avengers: Doomsday’: Who Dies in the Marvel Blockbuster", "2026-12-18T19:00:00Z"), d("The Odyssey tops the box office", "2026-12-18T19:00:00Z")];
const one = oneDeathEach(L).map((x) => x.t);
check(one.filter((t) => /Eastwood/.test(t)).length === 1 && one.some((t) => /Dead at 96/.test(t)), "a death is reported once, by the first report");
check(one.filter((t) => /Hoffman/.test(t)).length === 1, "with and without the middle initial is one person");
check(one.some((t) => /Who Dies in the Marvel/.test(t)) && one.some((t) => /box office/.test(t)), "a character's death and other news stay");
check(oneDeathEach([...L, d("Hans Beimler, Writer-Producer, Dies at 73", "2026-12-18T17:30:00Z")], 1).filter(isDeath).length === 2, "at most one obituary a day");
// The same nomination of the same person: once a week, the trade press first
const A = [d("Brazilian Adolpho Veloso is on the Oscar shortlist for best cinematography", "2026-12-16T10:00:00Z", "a"), { ...d("Adolpho Veloso Makes Oscar Cinematography Shortlist Again", "2026-12-17T10:00:00Z", "b"), s: "Variety" }, d("‘Wildwood’ DP Caleb Deschanel to Receive Seattle Film Critics Award", "2026-12-17T10:00:00Z", "c"), d("Adolpho Veloso and Linus Sandgren among cinematography nominees", "2026-12-17T10:00:00Z", "d")];
check(oneAwardEach(A, ctx).map((x) => x.id).join() === "b,c,d", "one story per person and award week; a round-up of several people stays");

// Google News supplies a query label even for unrelated results. A film match can
// inject a real DoP into the metadata without any mention in the video itself.
const discoveredVideo = { m: "v", s: "YouTube", v: "gnews", f: "Making: Wuthering Heights", mk: "Wuthering Heights", n: ["Linus Sandgren"], x: "Interview with cinematographer Linus Sandgren, ASC" };
for (const t of [
  "A Gay Adaptation of Wuthering Heights Chapter 15 | Behind-the-Scenes (Final Footage at the end)",
  "How to Set Up 3-Point Lighting for Cinematic Videos",
  "Austin Brown – Hard Candy Christmas | Music Video Reaction & Cinematography Critique",
  "Kumki Shooting-ல யானைதான் என்னோட Assistant! 😂🐘 | Cinematographer Sukumar | Journey With Ananya Bhat",
  "🌸 Baby Shower Candid Cinematography | Beautiful Moments & Emotions | Vicithiram Studio 🌸",
  "🎬 CINEMATOGRAPHY – LIGHTING A SCENE | LIVE FILMMAKING MASTERCLASS",
  "Dharmendra Sisodia Wins Best Cinematography – Film 2026 | Raibaar | YUCA 2026",
  "\"Train Set-அ Real-அ Accurate Dimensions-ல பண்ணோம்! 🚂\" | Cinematographer Fowzia Fathima Masterclass",
  "Event Cinematography Behind The Scenes | Sony FX30",
  "Wuthering Heights | Cinematography Featurette",
  "Linus Sandgren | Cinematography Featurette | Showreel",
  "Linus Sandgren | Behind the Scenes #cinematography #featurette",
  "Behind the scenes in the studio #cinematography",
  "Best Cinematography nominees | Local Movie Club",
  "Lionel Big Bay Repair & Lighting Upgrade!!!!"
]) {
  if (videoInScope({ ...discoveredVideo, t })) throw new Error("Off-topic video admitted: " + t);
}
for (const story of [
  { ...discoveredVideo, t: "How Dune was shot on Kodak 65mm film" },
  { ...discoveredVideo, t: "Linus Sandgren on lighting Dune" },
  { ...discoveredVideo, t: "Paper Tiger's Lighting Explained" },
  { ...discoveredVideo, t: "Wildwood | Interview with Caleb Deschanel", n: ["Caleb Deschanel"] },
  { ...discoveredVideo, t: "WILDWOOD | The Art of Cinematography with Caleb Deschanel", n: ["Caleb Deschanel"] },
  { ...discoveredVideo, t: "LA BOLA NEGRA | GRIS JORDANA CINEMATOGRAPHY FEATURETTE | IN UK & IRISH CINEMAS NOW | Altitude Films", n: ["Gris Jordana"] },
  { m: "v", v: "yt", s: "Wandering DP", t: "How I Stop Windows Blowing Out on Location" },
  { m: "a", t: "Music video reaction" }
]) if (!videoInScope(story)) throw new Error("Unexpected rejection: " + story.t);
console.log(bad ? bad + " failures" : "All cinematography gate checks passed"); process.exit(bad ? 1 : 0);
