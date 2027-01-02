// Release calendar test (CI): node tests/test-releases.mjs
// scripts/releases.mjs against a local server that answers like When To Stream (monthly pages, film pages) and
// Blu-ray.com (release calendar): dates and types read right, editions of one film merged, TV seasons and concerts
// left out, a failed source keeps the previous list, --if-stale skips a fresh file.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseWtsMonth, parseBluray, groupDiscs, titleFromSlug, parseDrrMonth, parseDrrFilm, homeTitleKey, pickEarliestDigitalRelease, pickEarliestHomeRelease, pickFilmFacts } from "../scripts/lib/releases.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fails = [];
const check = (ok, msg) => { console.log((ok ? "  ok   " : "  FAIL ") + msg); if (!ok) fails.push(msg); };
const fig = (slug, title) => `<figure class="wp-block-image"><a href="https://whentostream.com/${slug}/"><img loading="lazy" width="640" height="960" data-image-title="${title}" src="https://i0.wp.com/whentostream.com/wp-content/uploads/2026/12/${slug}.jpg?w=640&amp;ssl=1" alt="" /></a></figure>`;
const MONTH = `<div><a href="https://whentostream.com/streaming-january-2027/">January 2027 &gt;</a></div>
<h2 class="wp-block-heading">December 2, 2026</h2><div>${fig("la-bola-negra-2026", "La Bola Negra 2")}${fig("by-any-means-2026", "By Any Means 10")}</div><hr/>
<h2 class="wp-block-heading">December 9, 2026</h2><div>${fig("hamnet-2025", "Hamnet")}</div>`;
const FILM = {
  "la-bola-negra-2026": { t: "La Bola Negra (2026)", c: "Director : Javier Calvo Cast : x PVOD Release Date : N/A SVOD Release Date : December 2, 2026 (Netflix)" },
  "avengers-doomsday-2026": { t: "Avengers: Doomsday (2026)", c: "Theater Date : December 18, 2026 PVOD Release Date : N/A" },
  "by-any-means-2026": { t: "By Any Means", c: "Theater Date : October 3, 2026 PVOD Release Date : December 2, 2026 SVOD Release Date : N/A" },
  "hamnet-2025": { t: "Hamnet (2025)", c: "PVOD Release Date : December 4, 2026 SVOD Release Date : December 9, 2026 (Netflix)" },
};
const mv = (i, o) => `movies[${i}] = {id: ${o.id}, casing: '${o.casing || ""}', artworkurl: '', title_sort: '', title: '${o.title}', edition: '${o.edition || ""}', extended: '', title_keywords: '${o.kw}', studio: '${o.studio}', year: '${o.year}', yearend: '${o.year}', releasedate: '${o.date}', popularity: ${i}, width: 156, height: 198};`;
const CAL = "<script>function init() { " + [
  { id: 1, title: "Nashville 4K", kw: "Nashville-4K", studio: "Criterion", year: 1975, date: "December 08, 2026", casing: "DigiPack" },
  { id: 2, title: "Nashville", kw: "Nashville", studio: "Criterion", year: 1975, date: "December 08, 2026" },
  { id: 3, title: "The Bear: Season 4", kw: "The-Bear-Season-4", studio: "Disney", year: 2026, date: "December 08, 2026" },
  { id: 4, title: "Taylor Swift: The Eras Tour", kw: "Eras", studio: "x", year: 2026, date: "December 15, 2026" },
  { id: 5, title: "Pan\\'s Labyrinth 4K", kw: "Pans-Labyrinth-4K", studio: "Cineverse", year: 2006, date: "December 01, 2026", casing: "SteelBook", edition: "20th Anniversary" },
].map((o, i) => mv(i, o)).join(" ") + " }</script>";

// Parsers

const DRR_MONTH = '<h2>Tuesday December 15, 2026</h2><a href="/movies/1234/sample-film">Sample Film</a>';
const DRR_FILM = '<h1>Sample Film (2026)</h1><h2>Sample Film DVD and Blu-ray release date was set for December 15, 2026 and available on Digital HD from Amazon Video on October 20, 2026.</h2><div>Digital HD DVD Blu-ray 4K UHD</div>';
const drrList = parseDrrMonth(DRR_MONTH), drrDetail = parseDrrFilm(DRR_FILM, 'https://www.dvdsreleasedates.com/movies/1234/sample-film');
check(drrList.length === 1 && drrList[0].date === '2026-12-15', 'DVDsReleaseDates monthly calendar parser');
check(drrDetail.t === 'Sample Film' && drrDetail.y === 2026 && drrDetail.vod === '2026-10-20' && drrDetail.disc === '2026-12-15' && drrDetail.fmt.includes('4K'), 'DVDsReleaseDates detail parser');
const dvdOnly = parseDrrFilm('<h1>DVD Only Film (2026)</h1><h2>DVD release date was set for December 15, 2026.</h2><div>DVD</div>');
check(drrDetail.disc === '2026-12-15' && !drrDetail.fmt.includes('DVD'), 'DVD is not exposed as a separate physical format');
check(dvdOnly.disc === '2026-12-15' && dvdOnly.fmt.join() === 'Physical', 'DVD-only dates remain in the physical release calendar without a DVD format label');
const spaced = parseDrrFilm('<h1>Pillion ( 2025 )</h1><p>available on Digital HD from Amazon Video and iTunes on March 31, 2026.</p>');
check(spaced.t === 'Pillion' && spaced.y === 2025 && spaced.vod === '2026-03-31', 'a spaced "( 2025 )" is the film year, not part of the title and not the release-date year');
const earliest = pickEarliestHomeRelease([
  { t: "Example Film", y: 2026, date: "2026-12-20", type: "SVOD", u: "https://whentostream.com/example/" },
  { t: "Example Film", y: 2026, date: "2026-12-12", type: "PVOD", source: "dvdsreleasedates", u: "https://www.dvdsreleasedates.com/movies/1/example" },
  { t: "Streaming First", y: 2026, date: "2026-12-08", type: "SVOD", u: "https://whentostream.com/streaming-first/" },
  { t: "Streaming First", y: 2026, date: "2026-12-12", type: "PVOD", u: "https://www.dvdsreleasedates.com/movies/2/streaming-first" },
], [
  { t: "Example Film", y: 2026, date: "2026-12-10", fmt: ["4K", "Blu-ray"], source: "dvdsreleasedates", u: "https://www.dvdsreleasedates.com/movies/1/example" },
  { t: "Streaming First", y: 2026, date: "2026-12-15", fmt: ["Blu-ray"], source: "bluray", u: "https://www.blu-ray.com/movies/streaming-first/2/" },
  { t: "Disc First", y: 2026, date: "2026-12-14", fmt: ["Blu-ray"], source: "bluray", u: "https://www.blu-ray.com/movies/disc-first/3/" },
]);
check(earliest.length === 3
  && earliest.find((x) => x.t === "Example Film").date === "2026-12-10"
  && earliest.find((x) => x.t === "Example Film").releaseKind === "disc"
  && earliest.find((x) => x.t === "Streaming First").date === "2026-12-08"
  && earliest.find((x) => x.t === "Streaming First").type === "SVOD"
  && earliest.find((x) => x.t === "Disc First").releaseKind === "disc",
"first home release chooses the earliest recorded digital or physical date without preferring PVOD");

const tiedDigital = pickEarliestDigitalRelease([
  { t: "Same Day", y: 2026, date: "2026-12-12", type: "SVOD" },
  { t: "Same Day", y: 2026, date: "2026-12-12", type: "PVOD" },
]);
check(tiedDigital.length === 1 && tiedDigital[0].type === "SVOD", "equal dates do not receive an artificial PVOD preference");
const explicitPvod = pickEarliestDigitalRelease([
  { t: "PVOD Listed Early", y: 2026, date: "2026-12-20", type: "SVOD", pvod: "2026-12-10", u: "https://whentostream.com/pvod-listed-early/" },
]);
check(explicitPvod.length === 1 && explicitPvod[0].date === "2026-12-10" && explicitPvod[0].type === "PVOD", "an explicit earlier PVOD date is compared against the monthly SVOD date");
const variantDigital = pickEarliestDigitalRelease([
  { t: "Coyote vs. Acme", y: 2026, date: "2026-09-29", type: "PVOD" },
  { t: "Coyote vs. Acme ( 2026 )", y: 2026, date: "2026-10-06", type: "SVOD" },
]);
check(homeTitleKey("Coyote vs. Acme ( 2026 )") === homeTitleKey("Coyote vs Acme")
  && variantDigital.length === 1 && variantDigital[0].date === "2026-09-29",
"punctuation and an appended year do not split a film across digital sources");
const variantHome = pickEarliestHomeRelease([
  { t: "Batman: Knightfall Part 2: Knightquest", y: 2026, date: "2026-12-15", type: "PVOD" },
], [
  { t: "Batman Knightfall: Part 2: Knightquest", y: 2026, date: "2026-12-14", fmt: ["4K", "Blu-ray"], u: "https://www.blu-ray.com/movies/batman/1/" },
]);
check(variantHome.length === 1 && variantHome[0].releaseKind === "disc" && variantHome[0].date === "2026-12-14",
"disc dates are compared with the same film when providers differ only in title punctuation");
const L = parseWtsMonth(MONTH);
check(L.length === 3 && L[0].date === "2026-12-02" && L[0].slug === "la-bola-negra-2026" && L[0].title === "La Bola Negra" && L[2].date === "2026-12-09" && /^https:\/\/i0\.wp\.com\//.test(L[0].img), `monthly page: dates, film links and titles (${L.map((x) => x.date + " " + x.slug).join(", ")})`);
check(titleFromSlug("la-bola-negra-2026").title === "La Bola Negra" && titleFromSlug("la-bola-negra-2026").year === 2026, "a title from a page slug");
const B = parseBluray(CAL);
check(B.length === 5 && B[4].title === "Pan's Labyrinth 4K" && B[0].date === "2026-12-08", `Blu-ray calendar objects read (${B.length})`);
const G = groupDiscs(B);
check(G.length === 2 && G.some((g) => g.t === "Nashville" && g.fmt.join() === "4K,Blu-ray" && g.ed.includes("DigiPack")), `editions of one film merge; seasons and concerts left out (${G.map((g) => g.t + " [" + g.fmt + "]").join("; ")})`);

// The script against a local server
let wtsDown = false;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const send = (code, body, type = "application/json") => { res.writeHead(code, { "content-type": type }); res.end(body); };
  if (u.pathname === "/wts/wp-json/wp/v2/pages") {
    if (wtsDown) return send(503, "{}");
    const slug = u.searchParams.get("slug");
    if (/^streaming-/.test(slug)) return send(200, JSON.stringify(slug === "streaming-december-2026" ? [{ content: { rendered: MONTH } }] : []));
    if (/^in-theaters-/.test(slug)) return send(200, JSON.stringify(slug === "in-theaters-december-2026" ? [{ content: { rendered: '<h2 class="wp-block-heading">December 18, 2026</h2><div>' + fig("avengers-doomsday-2026", "Avengers Doomsday 3") + "</div>" } }] : []));
    const f = FILM[slug];
    return send(200, JSON.stringify(f ? [{ title: { rendered: f.t }, content: { rendered: "<p>" + f.c + "</p>" } }] : []));
  }
  if (u.pathname === "/br/movies/releasedates.php") {
    // Windows-1252, as Blu-ray.com serves it: ’ is byte 0x92
    const body = u.searchParams.get("month") === "12" ? CAL.replace("Nashville', kw", "Nashville', kw") + mv(9, { id: 9, title: "Demon\u2019s Apartment", kw: "Demons", studio: "x", year: 1985, date: "December 08, 2026" }) : "<html></html>";
    const buf = Buffer.from([...body].map((ch) => (ch === "\u2019" ? 0x92 : ch.charCodeAt(0) & 0xff)));
    res.writeHead(200, { "content-type": "text/html; charset=ISO-8859-1" }); return res.end(buf);
  }
  if (u.pathname === "/drr/digital-releases/") {
    return send(200, '<h2>Tuesday December 22, 2026</h2><a href="/movies/9999/drr-placeholder-2026">DRR Placeholder</a>', "text/html");
  }
  if (u.pathname === "/drr/movies/9999/drr-placeholder-2026") {
    return send(200, '<h1>DRR Placeholder (2026)</h1><p>Available on Digital HD from Amazon Video on December 22, 2026.</p>', "text/html");
  }
  if (u.pathname.startsWith("/drr/")) return send(200, "<html></html>", "text/html");
  if (u.pathname === "/wd") {
    hits.wd = (hits.wd || 0) + 1;
    const q = u.searchParams.get("query") || "";
    const b = (l, y, dop, o = {}) => ({ f: { value: "http://www.wikidata.org/entity/Q" + y }, l: { value: l }, y: { value: String(y) }, dops: { value: dop }, dirs: { value: o.dir || "" }, gens: { value: o.g || "" }, ...(o.im ? { im: { value: o.im } } : {}), ...(o.rt ? { rt: { value: o.rt } } : {}), ...(o.gro ? { gro: { value: o.gro } } : {}) });
    const rows = [];
    if (q.includes('"La Bola Negra"@en')) rows.push(b("La Bola Negra", 2026, "Gris Jordana", { dir: "Javier Calvo|Javier Ambrossi", g: "drama film|Q999|epic film", im: "tt35511966", rt: "86%", gro: "45400000" }));
    if (q.includes('"Nashville"@en')) hits.old = 1;
    if (q.includes('"Nashville"@en')) rows.push(b("Nashville", 1975, "Paul Lohmann"), b("Nashville", 2012, "Someone Else"));
    if (q.includes('"By Any Means"@en')) rows.push(b("By Any Means", 1999, "Old Film DoP"), b("By Any Means", 1999, "Q12345"));
    return send(200, JSON.stringify({ results: { bindings: rows } }), "application/sparql-results+json");
  }
  if (u.pathname === "/ratings") return send(200, "tconst\taverageRating\tnumVotes\ntt35511966\t8.1\t21301\ntt0000001\t5.0\t10\n", "text/tab-separated-values");
  send(404, "");
});
const hits = {};
await new Promise((r) => server.listen(0, r));
const base = "http://127.0.0.1:" + server.address().port;
const W = fs.mkdtempSync(path.join(os.tmpdir(), "releases-"));
fs.mkdirSync(path.join(W, "data"));
const run = (args = [], now = "2026-12-05T12:00:00Z") => new Promise((resolve) => execFile(process.execPath, [path.join(ROOT, "scripts/releases.mjs"), "--root", W, "--now", now, ...args], { env: { ...process.env, RELEASES_WTS: base + "/wts", RELEASES_BLURAY: base + "/br", RELEASES_DRR: base + "/drr", RELEASES_WIKIDATA: base + "/wd", RELEASES_IMDB: base + "/ratings" } }, (err, out, er) => resolve({ code: err ? err.code || 1 : 0, out: out + er })));
const read = () => JSON.parse(fs.readFileSync(path.join(W, "data/releases.json"), "utf8"));

let r = await run();
let j = read();
const lb = j.vod.find((x) => x.t === "La Bola Negra"), ba = j.vod.find((x) => x.t === "By Any Means"), hm = j.vod.find((x) => /^Hamnet/.test(x.t));
check(r.code === 0 && lb && lb.type === "SVOD" && lb.on === "Netflix" && lb.date === "2026-12-02", `subscription streaming with its service (${JSON.stringify(lb)})`);
check(ba && ba.type === "PVOD" && ba.th === "2026-10-03", "digital rental/purchase, with the theatrical date");
check(hm && hm.type === "PVOD" && hm.date === "2026-12-04" && hm.y === 2025, "an explicit earlier PVOD date replaces the later monthly SVOD date");
check(j.disc.length === 3 && j.src.wts.ok && j.src.bluray.ok, `discs (${j.disc.length}) and sources recorded`);
check(Array.isArray(j.firstHome)
  && j.firstHome.some((x) => x.t === "La Bola Negra" && x.releaseKind === "digital")
  && j.firstHome.some((x) => x.t === "Nashville" && x.releaseKind === "disc" && x.fmt.includes("4K")),
"published firstHome calendar includes earliest digital and physical releases");
check(j.disc.some((x) => x.t === "Demon\u2019s Apartment"), "a Windows-1252 page is decoded (Demon’s, not Demon�s)");
check(lb && lb.t === "La Bola Negra" && lb.y === 2026, "the year in a page title goes to the year field");
const av = (j.thr || []).find((x) => x.t === "Avengers: Doomsday");
check(j.thr && j.thr.length === 1 && av && av.date === "2026-12-18" && av.y === 2026, `theatrical releases from the "In Theaters" monthly pages (${JSON.stringify(av)})`);
const nv = j.disc.find((x) => x.t === "Nashville");
check(lb.dop && lb.dop.join() === "Gris Jordana" && nv && !hits.old, `cinematographers from Wikidata, matched by title and year; a re-issue of an old film is not looked up (${lb.dop})`);
check(lb.dir.join() === "Javier Calvo,Javier Ambrossi" && lb.g.join() === "Drama,Epic" && lb.ir === 8.1 && lb.rt === "86%" && lb.gro === "$45.4 million", `director, genre, ratings and box office on a release (${JSON.stringify({ d: lb.dir, g: lb.g, ir: lb.ir, rt: lb.rt, gro: lb.gro })})`);
{ const row = (y, im) => ({ t: "Twin", y, im, dir: ["D" + y] });
  check(pickFilmFacts([row(2026, "tt1"), row(2026, "tt2")], { t: "Twin", y: 2026 }) === null && pickFilmFacts([row(2026, "tt1"), row(2026, "tt2")], { t: "Twin", y: 2026, imdb: "tt2" }).im === "tt2" && pickFilmFacts([row(1999, "tt1")], { t: "Twin", y: 2026 }) === null, "two films of one title and year are not guessed between; the IMDb id decides"); }
check(ba && !ba.dop, "a film of the same name from another year, or an unnamed entity, gives no cinematographer");
const wd1 = hits.wd;
r = await run([], "2026-12-05T13:00:00Z");
check(hits.wd === wd1 && read().vod.find((x) => x.t === "La Bola Negra").dop, "cinematographers are cached (no new Wikidata query an hour later)");
r = await run(["--if-stale"], "2026-12-05T18:00:00Z");
check(/skipped/.test(r.out), "--if-stale skips a file 6 hours old");
wtsDown = true;
r = await run([], "2026-12-06T12:00:00Z");
j = read();
check(r.code === 0 && j.vod.length === 4 && !j.src.wts.ok && j.src.bluray.ok && j.src.dvdsreleasedates.ok, "When To Stream down: the previous digital list is kept and the mocked DRR / disc sources remain available");
fs.rmSync(W, { recursive: true, force: true });
server.close();
// Tab structure (23 Dec 2026): discs under one Blu-ray tab, digital under VOD
{
  const tabs = /var T=\[(.*?)\];/.exec(fs.readFileSync(path.join(ROOT, "js/releases.js"), "utf8"))[1];
  check(/\["vod","VOD(?: \/ Streaming)?"\]/.test(tabs) && /\["disc","Blu-ray"\]/.test(tabs) && !/DVD|First Home/i.test(tabs), "tabs: VOD / Streaming and Blu-ray, no DVD tab, no First Home Release");
  const vodFirst = (a, b) => pickEarliestDigitalRelease([{ t: "X", y: 2026, date: a, type: "SVOD" }, { t: "X", y: 2026, date: b, type: "PVOD" }])[0];
  check(vodFirst("2026-12-20", "2026-12-12").type === "PVOD" && vodFirst("2026-12-10", "2026-12-12").type === "SVOD", "VOD is the earliest digital date; PVOD has no preference");
  check((j.vod || []).every((x) => !(x.fmt || []).length && !/DVD|Blu-?ray|4K|DISC/i.test(x.type || "")), "no physical format under VOD");
}

{
  const { supplementReleases } = await import("../scripts/lib/releases.mjs");
  const { default: assert } = await import("node:assert/strict");
  const film = {t:"Example",y:2027,im:"tt1234567",img:"https://example.org/poster",dop:["A"]};
  const rows = [{...film,img:"",dop:["B"]},{t:"Example",y:2027},{t:"Example",y:2027,u:"disc"},
    {t:"Example",y:2027,im:"tt8888888",u:"disc"},{t:"Example",y:2027,media:"tv",im:film.im}];
  const data={thr:[],vod:[],disc:rows}, home={films:[{imdb:film.im,disc:{u:"disc"}}]};
  supplementReleases(data,{films:[film]},home);
  assert.equal(rows[0].img,film.img);
  assert.deepEqual(rows[0].dop,["B"]);
  assert.equal(rows[2].img,film.img);
  for(const i of [1,3,4])assert.equal(rows[i].img,undefined);
  console.log("Release enrichment: matching IDs, listing URLs, conflicting IDs, TV and manual credits passed");
}
// Exercise both browser modules together, including the film card and timing filters.
{
  const { runInNewContext } = await import("node:vm");
  const source = name => fs.readFileSync(path.join(ROOT,"js",name+".js"),"utf8").replace(/^(import|export) .+$/gm,"");
  const nodes = {}, blank = () => "";
  const page = { D:{}, G:{}, ui:{r:{}}, $:id => nodes[id] ||= {}, esc:String, mediaSwitch:blank,
    filmMetadataFor:()=>({im:"tt123"}), releaseDirectors:x=>x, dopLinks:blank, genreHTML:blank,
    posterHTML:blank, trailerUrl:blank, filmFacts:blank, scriptChipHTML:blank, TBA:"", when:blank };
  runInNewContext(source("homevideo")+"\n"+source("releases"),page);
  page.hvLinksHTML = blank;
  const movie = {t:"Avengers: Doomsday",y:2026,th:"2026-12-18",imdb:"tt21357150",cats:["pinned"],
    tor:{ok:true,leak:true,best:"2160p DCP",tier:"dcp"}};
  page.REL.data={today:"2027-01-02",thr:[],vod:[],disc:[]};
  page.HV.data={films:[movie,{t:"December Film",y:2026,th:"2026-12-12",cats:["pinned"]}]};
  const render = (relTab,relWhen) => {
    Object.assign(page.G,{relTab,relWhen});
    page.renderReleases();
    return nodes.relBox.innerHTML;
  };
  const hasDcp = html => (html.match(/Avengers: Doomsday/g)||[]).length===1 &&
    html.includes('id="relLeakH"') && html.includes("2160p DCP");
  check(hasDcp(render("vod","avail")), "Undated DCP remains a Leak after VOD card conversion");
  check(hasDcp(render("thr","up")), "Theatrical view pins leaks across calendar rollovers");
  page.REL.data.thr.push({t:movie.t,y:movie.y,imdb:movie.imdb,date:movie.th});
  const released = render("thr","avail");
  check(hasDcp(released) && released.includes("December Film"), "Released restores past openings without duplicate leaks");
  page.G.hvQ="December Film";
  check(!render("thr","avail").includes("Doomsday"), "Pinned leaks respect film search");
  check(!page.isLeak({...movie,pvod:"2027-01-02"},"2027-01-02"), "A home release ends the leak flag");
}
console.log(fails.length ? `Releases test: ${fails.length} failures` : "Releases test: all passed");
process.exit(fails.length ? 1 : 0);
