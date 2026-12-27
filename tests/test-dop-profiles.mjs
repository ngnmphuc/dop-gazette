#!/usr/bin/env node
// DoP profiles (scripts/fetch-dop-profiles.mjs, scripts/lib/dop-profile.mjs, scripts/validate-dop-profiles.mjs):
// pure helpers, then a full run against local stand-ins for the IMDb datasets, Wikidata, Wikipedia and TMDB
// (episodes rolled up, union by IMDb id and title ± 1 year, a win never also a nomination, footnotes stripped,
// rowspan years, no raw dataset file on disk, a failed source keeps the previous profile), and the validator.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as P from "../scripts/lib/dop-profile.mjs";
import { createFilmIdentityIndex, canonicalizeFilmRow, resolveFilmIdentity } from "../scripts/lib/film-identity.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
ok(P.NATIVE_WIKIS.includes("zh") && P.NATIVE_WIKIS.includes("ja") && P.NATIVE_WIKIS.includes("ko") && P.NATIVE_WIKIS.includes("pt") && P.NATIVE_WIKIS.includes("ru") && P.NATIVE_WIKIS.includes("th") && P.NATIVE_WIKIS.length >= 20, "native-language award sources cover major Asian, European and other Wikipedia editions");
{
  const index = createFilmIdentityIndex([
    { t: "Film A", y: 2026, im: "tt1000001", qid: "Q1001", tmdbId: 1001, page: "Film A (2026 film)", titles: ["Film A — original title"] },
    { t: "Film A", y: 1994, im: "tt1000002", qid: "Q1002", page: "Film A (1994 film)" },
  ]);
  const crossFestival = canonicalizeFilmRow({ t: "Film A", y: 2026, src: "p" }, index);
  ok(crossFestival.t === "Film A" && crossFestival.tt === "tt1000001" && crossFestival.qid === "Q1001", "a festival / Wikipedia filmography row with no external ID inherits the unique canonical film identity");
  ok(resolveFilmIdentity({ t: "Film A — original title", y: 2026 }, index)?.im === "tt1000001", "known alternate titles resolve to the same canonical film");
  ok(resolveFilmIdentity({ t: "Film A", y: 1994 }, index)?.im === "tt1000002", "the exact release year disambiguates same-title films");
  ok(resolveFilmIdentity({ t: "Film A" }, index) === null, "a title-only match is rejected when multiple same-title films exist");
  ok(resolveFilmIdentity({ t: "Film A", y: 2026, tt: "tt9999999" }, index) === null, "a conflicting external identity is never merged by title and year");
}

// ---------- helpers ----------
ok(P.awardFromLabel("Academy Award for Best Cinematography") === "Academy Awards – Best Cinematography", "Wikidata label → Academy Awards");
ok(P.normAward("[[British Academy Film Awards|BAFTA]]", "Best Cinematography") === "BAFTA Awards – Best Cinematography", "BAFTA normalised");
ok(P.normAward("Oscars", "") === "Academy Awards", "Oscar → Academy Awards");
ok(P.normAward("[[American Society of Cinematographers]]", "Outstanding Achievement in Cinematography in Theatrical Releases").startsWith("ASC Awards – "), "ASC normalised");
ok(P.tidy("Dune[a]") === "Dune" && P.tidy("Skyfall †") === "Skyfall", "footnote marks stripped");
const want = new Set(["nm1"]);
ok(JSON.stringify(P.principalsHit("tt9\t3\tnm1\tcinematographer\t\\N\t\\N", want)) === '["tt9","nm1"]', "principals: cinematographer credit");
ok(P.principalsHit("tt9\t3\tnm1\tdirector\t\\N\t\\N", want) === null && P.principalsHit("tt9\t3\tnm2\tcinematographer\t\\N\t\\N", want) === null, "principals: other categories and people left out");
ok(P.basicsHit("tt5\tmovie\tX\tX\t1\t1999\t\\N\t90\tAdult", new Set(["tt5"])) === null, "basics: adult titles left out");
const m1 = P.mergeAwards([{ a: "Academy Awards – Best Cinematography", f: "Film A", y: 2018, won: true, src: "p" }, { a: "Academy Awards – Best Cinematography", f: "Film A", y: 2017, won: false, src: "d" }, { a: "Academy Awards – Best Cinematography", f: "Film A", y: 2018, won: true, src: "d" }]);
ok(m1.w.length === 1 && m1.m.length === 0, "a win is never also a nomination, wins de-duplicated");
const f1 = P.mergeFilms([{ t: "The Film", y: 2001, tt: "tt1", src: "i" }, { t: "Film", y: 2002, src: "p" }, { t: "The Film", y: 2010, tt: "tt2", src: "i" }]);
ok(f1.films.length === 2 && f1.films[0][1] === 2010, "union by IMDb id, title ± 1 year; a remake with another IMDb id stays separate; newest first");
const f2 = P.mergeFilms([{ t: "The Trip", y: 2010, tt: "tt1", ty: "movie", src: "i" }, { t: "The Trip", y: 2010, tt: "tt2", ty: "tvSeries", src: "i" }, { t: "The Trip", y: 2010, src: "p" }]).films.map((x) => x[0]).sort().join("|");
ok(f2 === "The Trip|The Trip (TV series)", "a film and a series of the same name and year are told apart by the IMDb type (ben-smithard, 11 Dec 2026): " + f2);
const f4 = P.mergeFilms([{ t: "Gei wo 1 tian", y: 2021, tt: "tt9", ty: "movie", src: "i" }, { t: "Just 1 Day", y: 2021, tt: "tt9", src: "d" }, { t: "Just 1 Day", y: 2021, src: "p" }]).films;
ok(f4.length === 1 && f4[0][0] === "Just 1 Day", "the English title (Wikidata, Wikipedia) is shown over IMDb's original-language primary title: " + JSON.stringify(f4));
const a4 = P.mergeAwards([{ a: "ASC Awards – Lifetime Achievement Award", f: "Lifetime Achievement Award", y: 2001, won: true, src: "p" }]).h;
ok(a4[0][1] === null, "an honour named in the work column is not a film, and a lifetime award is honorary (Storaro, 11 Dec 2026)");
{ // Awards formats (12 Dec 2026): tables without a result column, bulleted lists, filmography notes, native wikis
  const winsTable = "== Awards ==\n=== Wins ===\n{| class=\"wikitable\"\n! Year !! Award !! Category !! Film\n|-\n| rowspan=\"2\" | 2008 || [[Golden Horse Awards]] || Best Cinematography || ''[[Flight of the Red Balloon]]''\n|-\n| [[Asian Film Awards]] || Best Cinematographer || ''[[Flight of the Red Balloon]]''\n|}\n";
  const A = P.wikiAwards(winsTable, "Mark Lee Ping-bing", false).map((r) => [r.a, r.f, r.y, r.won].join(" · "));
  ok(A.length === 2 && A.includes("Golden Horse Awards – Best Cinematography · Flight of the Red Balloon · 2008 · true") && A.includes("Asian Film Awards – Best Cinematographer · Flight of the Red Balloon · 2008 · true"), "Format A: a table with no result column under a 'Wins' heading, rowspan year kept on both rows: " + A.join(" | "));
  const bullets = "== Awards ==\n* 1994 – [[Golden Horse Award for Best Cinematography]] – ''[[Ashes of Time]]''\n* 2000: Won, [[Cannes Film Festival]] Technical Grand Prize for ''[[In the Mood for Love]]''\n* 2001 – [[Hong Kong Film Award for Best Cinematography]] (nominated) – ''[[Comrades]]''\n* 2015 – [[Camerimage]] Lifetime Achievement Award\n* A talk at the British Library\n";
  const B = P.wikiAwards(bullets, "Christopher Doyle", false);
  const bs = B.map((r) => [r.a, r.f, r.y, r.hon ? "h" : r.won ? "w" : "m"].join(" · "));
  ok(B.length === 4 && bs.includes("Golden Horse Awards – Best Cinematography · Ashes of Time · 1994 · w") && bs.some((x) => /^Cannes Film Festival.*Technical Grand Prize · In the Mood for Love · 2000 · w$/.test(x)) && bs.includes("Hong Kong Film Awards – Best Cinematography · Comrades · 2001 · m") && bs.some((x) => /^Camerimage.*Lifetime Achievement.* · 2015 · h$/.test(x)), "Format B: bulleted awards (won, nominated, lifetime → honorary; a non-award line left out): " + bs.join(" | "));
  const filmo = "== Filmography ==\n{| class=\"wikitable\"\n! Year !! Title !! Notes\n|-\n| 2016 || ''American Honey'' || Won – British Independent Film Award for Best Cinematography\n|-\n| 2018 || ''The Favourite'' || Nominated – Academy Award for Best Cinematography<br>Won – British Independent Film Award for Best Cinematography\n|-\n| 2019 || ''Marriage Story'' || Shot on 35mm\n|}\n";
  const C = P.wikiAwards(filmo, "Robbie Ryan", false).map((r) => [r.a, r.f, r.y, r.won ? "w" : "m"].join(" · "));
  ok(C.length === 3 && C.includes("Academy Awards – Best Cinematography · The Favourite · 2018 · m") && C.includes("British Independent Film Awards – Best Cinematography · American Honey · 2016 · w") && !C.some((x) => /Marriage Story/.test(x)), "Format C: explicit Won / Nominated entries in a filmography notes column: " + C.join(" | "));
  const zh = "== 獲獎 ==\n{| class=\"wikitable\"\n! 年份 !! 獎項 !! 類別 !! 作品 !! 結果\n|-\n| 2001 || 金馬獎 || 最佳攝影 || 千禧曼波 || 獲獎\n|-\n| 2003 || 金馬獎 || 最佳攝影 || 不散 || 提名\n|}\n";
  {
    // An "Awards and nominations" list with no result words (Mark Lee Ping-bing's article): neither wins nor
    // nominations can be told, so only lines that say so count; a shared second place is neither
    const mixed = "== Awards and nominations ==\n* 2000, [[Golden Horse Awards]], ''[[In the Mood for Love]]'': Best Cinematography\n* 2001, [[Boston Society of Film Critics]], ''[[In the Mood for Love]]'': Best Cinematography (shared 2nd place)\n* 2014, [[César Awards]], ''[[Renoir (film)|Renoir]]'': Best Cinematography (nominated)\n* 2008, National Award for Arts (Taiwan): Lifetime Achievement\n";
    const M = P.wikiAwards(mixed, "Mark Lee Ping-bing", false).map((r) => [r.a, r.f, r.y, r.hon ? "h" : r.won ? "w" : "m"].join(" · "));
    ok(M.length === 1 && M[0] === "César Awards – Best Cinematography · Renoir · 2014 · m", "'Awards and nominations' list: a line without a result word is left out (not guessed), a nomination that says so stays, no runner-up: " + M.join(" | "));
    const plainAw = P.wikiAwards(mixed.replace("Awards and nominations", "Awards"), "Mark Lee Ping-bing", false).map((r) => [r.a, r.f, r.y, r.hon ? "h" : r.won ? "w" : "m"].join(" · "));
    ok(plainAw.length === 3 && plainAw.includes("Golden Horse Awards – Best Cinematography · In the Mood for Love · 2000 · w") && plainAw.some((x) => /Lifetime Achievement.* · 2008 · h$/.test(x)), "the same list under a plain 'Awards' heading: wins (category after the colon kept), lifetime → honorary: " + plainAw.join(" | "));
    // Several prizes on one line, each with its own result
    const many = "== Awards ==\n* ''[[In the Mood for Love]]'' (2000) – Grand Technical Prize at the Cannes Film Festival, New York Film Critics Circle Award for Best Cinematographer, Nominated- Chicago Film Critics Association Award for Best Cinematography\n";
    const N = P.wikiAwards(many, "Christopher Doyle", false).map((r) => [r.a, r.f, r.y, r.won ? "w" : "m"].join(" · "));
    ok(N.length === 3 && N.filter((x) => / · w$/.test(x)).length === 2 && N.some((x) => /^Chicago Film Critics.* · In the Mood for Love · 2000 · m$/.test(x)) && !N.some((x) => /,/.test(x.split(" · ")[0])), "one line with several prizes: one award each, the 'Nominated-' one a nomination: " + N.join(" | "));
  }
  const Z = P.wikiAwards(zh, "Ping Bin Lee", false).map((r) => [r.a, r.f, r.y, r.won ? "w" : "m"].join(" · "));
  ok(Z.length === 2 && Z[0] === "Golden Horse Awards – 最佳攝影 · 千禧曼波 · 2001 · w" && Z[1] === "Golden Horse Awards – 最佳攝影 · 不散 · 2003 · m", "native-language table: Chinese headers, 獲獎 = won, 提名 = nominated, 金馬獎 = Golden Horse Awards: " + Z.join(" | "));
  ok(JSON.stringify(P.awardsSubpages("== Awards and nominations ==\n{{Main|List of awards and nominations received by Roger Deakins}}\nText.")) === '["List of awards and nominations received by Roger Deakins"]', "a {{Main|…}} hatnote in the awards section names the sub-page to read");
  ok(P.resultOf("{{won}}") === "w" && P.resultOf("Nominated") === "m" && P.resultOf("Lauréat") === "w" && P.resultOf("ノミネート") === "m" && P.resultOf("{{pending}}") === null && P.resultOf("Honorary") === "h", "result words and templates, native languages, honorary; pending is neither");
  const M = P.mergeAwards([{ a: "Academy Awards – Best Cinematography", f: "1917", y: 2020, won: true, src: "d" }, { a: "ASC Awards – Outstanding Achievement in Cinematography in Theatrical Releases", f: "1917", y: 2020, won: true, src: "p" }, { a: "Academy Awards – Best Cinematography", f: "1917", y: 2020, won: true, src: "p" }, { a: "Camerimage – Lifetime Achievement Award", f: null, y: 2011, won: true, src: "p" }]);
  ok(M.w.length === 2 && M.h.length === 1 && M.m.length === 0, "an Oscar and an ASC Award for one film and year stay two rows; the same Oscar from two sources is one; the lifetime award is honorary: " + JSON.stringify(M));
  const rev = P.awardsRows({ results: { bindings: [{ dop: { value: "http://www.wikidata.org/entity/Q711121" }, kind: { value: "w" }, award: { value: "http://www.wikidata.org/entity/Q900" }, awardLabel: { value: "Golden Horse Award for Best Cinematography" }, workLabel: { value: "Flight of the Red Balloon" }, date: { value: "2008-11-22T00:00:00Z" } }] } });
  ok(rev.Q711121 && rev.Q711121[0].a === "Golden Horse Awards – Best Cinematography" && rev.Q711121[0].y === 2008 && /pq:P1346/.test(P.awardsReverseQuery(["Q711121"])) && /pq:P2453/.test(P.awardsReverseQuery(["Q711121"])), "reverse Wikidata statements (winner / nominee qualifiers on film and ceremony items) read like direct ones");
  ok(/FILTER EXISTS \{ \?work wdt:P57\|wdt:P344\|wdt:P577/.test(P.awardsReverseQuery(["Q1"])), "reverse statements only take works (director, cinematographer or release date) as the film");
  {
    const d = P.dropStrayWorks({ n: "Christopher Doyle", f: [["2046", 2004], ["Happy Together", 1997]], w: [["Hong Kong Film Awards – Best Cinematography", "2046", 2005], ["Hong Kong Film Awards – Best Cinematography", "Lai Yiu-fai", 2005], ["Hong Kong Film Awards – Best Cinematography", "Happy Together", 1998], ["Golden Horse Awards – Best Cinematography", "Some Short", 2010]], m: [] });
    ok(d.w.length === 3 && !d.w.some((r) => r[1] === "Lai Yiu-fai") && d.w.some((r) => r[1] === "Some Short"), "one award in one year with a work outside the filmography beside one inside: the stray work goes, a lone unlisted film stays");
  }
}
const f3 = P.mergeFilms([{ t: "Twin", y: 2001, tt: "tt5", ty: "movie", src: "i" }, { t: "Twin", y: 2001, tt: "tt6", ty: "movie", src: "i" }]).films;
ok(f3.length === 1, "two same-name same-year titles with nothing to tell them apart are one entry");

// ---------- a full run against stand-ins ----------
const gz = (lines) => zlib.gzipSync(lines.join("\n") + "\n");
const FILES = {
  "/name.basics.tsv.gz": gz(["nconst\tprimaryName\tbirthYear\tdeathYear\tprimaryProfession\tknownForTitles", "nm0000003\tIndie Shooter\t\\N\t\\N\tcinematographer,camera_department\ttt0000020", "nm0000004\tCommon Name\t\\N\t\\N\tcinematographer\t\\N", "nm0000005\tCommon Name\t\\N\t\\N\tcinematographer,director\t\\N"]),
  "/title.principals.tsv.gz": gz(["tconst\tordering\tnconst\tcategory\tjob\tcharacters", "tt0000010\t3\tnm0000001\tcinematographer\t\\N\t\\N", "tt0000011\t3\tnm0000001\tcinematographer\t\\N\t\\N", "tt0000012\t3\tnm0000001\tcinematographer\t\\N\t\\N", "tt0000013\t3\tnm0000001\tcinematographer\t\\N\t\\N", "tt0000014\t3\tnm0000001\tdirector\t\\N\t\\N", "tt0000020\t4\tnm0000003\tcinematographer\t\\N\t\\N", "tt0000030\t4\tnm0000002\tcinematographer\t\\N\t\\N"]),
  "/title.episode.tsv.gz": gz(["tconst\tparentTconst\tseasonNumber\tepisodeNumber", "tt0000012\tt0000040\t1\t1", "tt0000013\tt0000040\t1\t2"]),
  "/title.basics.tsv.gz": gz(["tconst\ttitleType\tprimaryTitle\toriginalTitle\tisAdult\tstartYear\tendYear\truntimeMinutes\tgenres", "tt0000010\tmovie\tBlade Runner 2049\tBlade Runner 2049\t0\t2017\t\\N\t164\tSci-Fi", "tt0000011\tvideo\tA Making-of\tA Making-of\t0\t2017\t\\N\t20\tDocumentary", "tt0000040\ttvSeries\tThe Long Show\tThe Long Show\t0\t2005\t2007\t60\tDrama", "tt0000020\tshort\tIndie Short\tIndie Short\t0\t2019\t\\N\t12\tDrama", "tt0000030\tmovie\tIl Conformista\tIl Conformista\t0\t1970\t\\N\t113\tDrama"]),
};
const B = (v) => ({ value: v });
const Q = (q) => B("http://www.wikidata.org/entity/" + q);
let failWikidataWorks = false, imdbHits = 0;
function sparql(q) {
  if (/rdfs:label \?name/.test(q)) {
    const rows = [];
    if (/"Roger Deakins"@en/.test(q)) rows.push({ name: B("Roger Deakins"), p: Q("Q1"), imdb: B("nm0000001") });
    if (/"Vittorio Storaro"@en/.test(q)) rows.push({ name: B("Vittorio Storaro"), p: Q("Q2"), imdb: B("nm0000002") });
    return { results: { bindings: rows } };
  }
  if (/schema:about/.test(q)) return { results: { bindings: [{ p: Q("Q1"), article: B("https://en.wikipedia.org/wiki/Roger_Deakins"), tmdb: B("151") }, { p: Q("Q2"), article: B("https://en.wikipedia.org/wiki/Vittorio_Storaro") }] } };
  if (/wdt:P344/.test(q)) {
    if (failWikidataWorks) return null;
    return { results: { bindings: [
      { dop: Q("Q1"), film: Q("Q10"), filmLabel: B("Blade Runner 2049"), date: B("2017-10-06T00:00:00Z"), type: Q("Q11424"), imdb: B("tt0000010") },
      { dop: Q("Q1"), film: Q("Q11"), filmLabel: B("Fargo"), date: B("1996-03-08T00:00:00Z"), type: Q("Q11424") },
      { dop: Q("Q1"), film: Q("Q12"), filmLabel: B("A Song Video"), type: Q("Q193977") },
      { dop: Q("Q1"), film: Q("Q13"), filmLabel: B("Pilot"), type: Q("Q21191270"), series: Q("Q40"), seriesLabel: B("The Long Show"), sdate: B("2005-01-01T00:00:00Z"), simdb: B("tt0000040") },
      { dop: Q("Q2"), film: Q("Q20"), filmLabel: B("The Conformist"), date: B("1970-01-01T00:00:00Z"), type: Q("Q11424") },
      { dop: Q("Q2"), film: Q("Q21"), filmLabel: B("Apocalypse Now"), date: B("1979-05-10T00:00:00Z"), type: Q("Q11424") }] } };
  }
  if (/p:P166/.test(q)) {
    if (failWikidataWorks) return null;
    return { results: { bindings: [
      { dop: Q("Q1"), kind: B("w"), award: Q("Q100"), awardLabel: B("Academy Award for Best Cinematography"), workLabel: B("Blade Runner 2049"), date: B("2018-03-04T00:00:00Z") },
      { dop: Q("Q1"), kind: B("m"), award: Q("Q100"), awardLabel: B("Academy Award for Best Cinematography"), workLabel: B("Blade Runner 2049"), date: B("2018-01-23T00:00:00Z") },
      { dop: Q("Q1"), kind: B("w"), award: Q("Q101"), awardLabel: B("Commander of the Order of the British Empire") },
      { dop: Q("Q2"), kind: B("w"), award: Q("Q100"), awardLabel: B("Academy Award for Best Cinematography"), workLabel: B("Apocalypse Now"), date: B("1980-04-14T00:00:00Z") }] } };
  }
  return { results: { bindings: [] } };
}
const DEAKINS_WT = `'''Roger Deakins''' is a cinematographer.
== Filmography ==
=== Film ===
{| class="wikitable"
! Year !! Title !! Director
|-
| rowspan="2" | 1996 || ''[[Fargo (1996 film)|Fargo]]'' || Joel Coen
|-
| ''[[Courage Under Fire]]''<ref>x</ref> || Edward Zwick
|-
| 2017 || ''[[Blade Runner 2049]]''[a] || Denis Villeneuve
|}
=== As director ===
* ''Something Else'' (2001)
== Awards and nominations ==
{| class="wikitable"
! Year !! Award !! Category !! Nominated work !! Result
|-
| 1997 || [[Academy Awards]] || [[Academy Award for Best Cinematography|Best Cinematography]] || ''[[Fargo (1996 film)|Fargo]]'' || {{nom}}
|-
| 2018 || [[British Academy Film Awards|BAFTA]] || Best Cinematography || ''Blade Runner 2049'' || {{won}}
|-
| 2026 || [[Camerimage]] || Golden Frog || ''Future Film'' || {{pending}}
|}
== References ==`;
const LIST_WT = `== Academy Awards ==
{| class="wikitable"
! Year !! Category !! Nominated work !! Result
|-
| 2018 || Best Cinematography || ''Blade Runner 2049'' || {{won}}
|-
| 2020 || Best Cinematography || ''[[1917 (2019 film)|1917]]'' || {{won}}
|}
== References ==`;
function wikiApi(u) {
  const t = u.searchParams.get("titles") || "";
  if (!u.searchParams.get("prop")) {
    const pages = t.split("|").map((x) => /Roger Deakins$/.test(x) ? { title: x } : { title: x, missing: true });
    return { query: { pages } };
  }
  if (t === "Roger Deakins") return { query: { pages: [{ title: t, pageprops: { wikibase_item: "Q1" }, revisions: [{ slots: { main: { content: DEAKINS_WT } } }] }] } };
  if (t === "List of awards and nominations received by Roger Deakins") return { query: { pages: [{ title: t, revisions: [{ slots: { main: { content: LIST_WT } } }] }] } };
  // Storaro's article belongs to another item (a namesake): never read as his
  if (t === "Vittorio Storaro") return { query: { pages: [{ title: t, pageprops: { wikibase_item: "Q999" }, revisions: [{ slots: { main: { content: "== Filmography ==\n* ''Wrong Film'' (1990)" } } }] }] } };
  return { query: { pages: [{ title: t, missing: true }] } };
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const send = (code, body, type = "application/json") => { res.writeHead(code, { "Content-Type": type }); res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
  if (!/^TheDoPGazette\/1\.0 \(https:\/\/ngnmphuc\.github\.io\/dop-gazette\/\)$/.test(req.headers["user-agent"] || "")) return send(403, { error: "UA" });
  if (u.pathname.startsWith("/imdb/")) { const f = FILES[u.pathname.slice(5)]; imdbHits++; return f ? send(200, f, "application/gzip") : send(404, ""); }
  if (u.pathname === "/wd/sparql") { const r = sparql(u.searchParams.get("query")); return r ? send(200, r) : send(500, { error: "down" }); }
  if (u.pathname === "/wp/w/api.php") return send(200, wikiApi(u));
  if (u.pathname === "/tmdb/3/person/151/combined_credits") {
    if (req.headers.authorization !== "Bearer test-token") return send(401, {});
    return send(200, { crew: [{ job: "Director of Photography", media_type: "movie", title: "Sicario", release_date: "2015-05-19" }, { job: "Director", media_type: "movie", title: "Not Mine", release_date: "2010-01-01" }, { job: "Cinematography", media_type: "tv", name: "The Long Show", first_air_date: "2005-02-01" }] });
  }
  send(404, {});
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dopp-"));
const wl = { names: [{ id: "roger-deakins", name: "Roger Deakins" }, { id: "vittorio-storaro", name: "Vittorio Storaro" }, { id: "indie-shooter", name: "Indie Shooter" }, { id: "common-name", name: "Common Name" }] };
const wlFile = path.join(tmp, "watchlist.json");
const env = { ...process.env, DOPP_DIR: tmp, DOPP_BASE_IMDB: base + "/imdb", DOPP_BASE_WIKIDATA: base + "/wd", DOPP_BASE_WIKIPEDIA: base + "/wp", DOPP_BASE_TMDB: base + "/tmdb", TMDB_TOKEN: "test-token", TMDB_API_KEY: "", DOPP_SPARQL_GAP: "0", DOPP_WIKI_GAP: "0", DOPP_TMDB_GAP: "0", DOPP_NOW: "2026-12-13T05:00:00Z", DOP_PROFILES_LIMIT: "10", DOPP_WATCHLIST: wlFile };
// Asynchronous: the stand-in servers live in this process
const run = (extra = {}) => new Promise((resolve) => {
  const c = spawn(process.execPath, [path.join(ROOT, "scripts", "fetch-dop-profiles.mjs")], { env: { ...env, ...extra } });
  let stdout = "", stderr = ""; c.stdout.on("data", (b) => (stdout += b)); c.stderr.on("data", (b) => (stderr += b));
  const t = setTimeout(() => c.kill(), 60000); c.on("close", (status) => { clearTimeout(t); resolve({ status, stdout, stderr }); });
});
try {
  fs.writeFileSync(wlFile, JSON.stringify(wl));
  const r = await run();
  ok(r.status === 0, "fetch-dop-profiles runs: " + r.stderr + r.stdout.slice(-600));
  const out = JSON.parse(fs.readFileSync(path.join(tmp, "dop-profiles.json"), "utf8"));
  const d = out.profiles["roger-deakins"], s = out.profiles["vittorio-storaro"], ind = out.profiles["indie-shooter"];
  const titles = d.f.map((x) => x.join(" "));
  ok(JSON.stringify(d.f[0]) === '["Sicario",2015]' || JSON.stringify(d.f[0]) === '["Blade Runner 2049",2017]', "newest first: " + titles.join(" | "));
  ok(titles.includes("Blade Runner 2049 2017") && titles.filter((t) => /Blade Runner/.test(t)).length === 1, "one Blade Runner 2049 from IMDb, Wikidata and Wikipedia");
  ok(titles.includes("The Long Show 2005") && titles.filter((t) => /Long Show/.test(t)).length === 1, "episodes rolled up to their series (IMDb, Wikidata P179, TMDB tv)");
  ok(!titles.some((t) => /Making-of|A Song Video|Something Else|Not Mine/.test(t)), "video, music video, other roles and other TMDB jobs left out");
  ok(titles.includes("Fargo 1996") && titles.includes("Courage Under Fire 1996"), "Wikipedia table with a rowspan year: " + titles.join(" | "));
  ok(titles.includes("Sicario 2015"), "TMDB credits with a token");
  ok(d.f.every(([t]) => !/\[a\]|†|<ref/.test(t)), "footnotes stripped");
  const wins = d.w.map((x) => x.join(" · ")), noms = d.m.map((x) => x.join(" · "));
  ok(wins.filter((x) => /^Academy Awards – Best Cinematography · Blade Runner 2049/.test(x)).length === 1 && wins.some((x) => /^Academy Awards – Best Cinematography · 1917 · 2020$/.test(x)) && wins.some((x) => /^BAFTA Awards – Best Cinematography · Blade Runner 2049 · 2018$/.test(x)), "wins from Wikidata, the article and the awards list page, de-duplicated: " + wins.join(" | "));
  ok(!noms.some((x) => /Blade Runner/.test(x)) && noms.some((x) => /^Academy Awards – Best Cinematography · Fargo · 1997$/.test(x)), "the Blade Runner nomination is folded into the win; Fargo stays a nomination: " + noms.join(" | "));
  ok(![...wins, ...noms].some((x) => /Order of the British Empire|Camerimage/.test(x)), "state honours and pending results left out");
  ok(s && !s.f.some(([t]) => t === "Wrong Film") && s.f.some(([t]) => t === "Il Conformista" || t === "The Conformist") && s.w.some((x) => /Apocalypse Now/.test(x[1] || "")), "an article of another Wikidata item is not read; IMDb + Wikidata give the profile");
  ok(ind && ind.f.length === 1 && ind.f[0][0] === "Indie Short", "IMDb id from name.basics when Wikidata has none");
  ok(!out.profiles["common-name"], "a name shared by two IMDb cinematographers is not guessed");
  ok(out.meta.totalProfiles === 3 && out.meta.completedCount === 4 && typeof out.meta.generatedAt === "string", "meta counts");
  ok(!fs.readdirSync(tmp).some((f) => /\.tsv(\.gz)?$/.test(f)) && !execFileSync("git", ["-C", ROOT, "status", "--porcelain", "--untracked-files=all"], { encoding: "utf8" }).split("\n").some((l) => /\.tsv(\.gz)?$/.test(l)), "no raw dataset file on disk or in the working tree");
  const v = spawnSync(process.execPath, [path.join(ROOT, "scripts", "validate-dop-profiles.mjs"), path.join(tmp, "dop-profiles.json")], { encoding: "utf8" });
  ok(v.status === 0, "validator accepts the output: " + v.stderr);
  const st = JSON.parse(fs.readFileSync(path.join(tmp, "dop-profiles-state.json"), "utf8"));
  ok(st.dops["roger-deakins"].imdbId === "nm0000001" && st.dops["roger-deakins"].wikidataId === "Q1" && st.dops["roger-deakins"].tmdbId === "151" && st.dops["roger-deakins"].status === "ok", "state keeps the ids and the status");

  // A second run with Wikidata works failing and IMDb down: the earlier profile is kept, nothing erased
  FILES["/title.principals.tsv.gz"] = undefined; failWikidataWorks = true;
  const r2 = await run({ DOPP_NOW: "2026-12-20T05:00:00Z" });
  ok(r2.status === 0, "second run: " + r2.stderr);
  const out2 = JSON.parse(fs.readFileSync(path.join(tmp, "dop-profiles.json"), "utf8"));
  const d2 = out2.profiles["roger-deakins"];
  ok(d2.f.length >= d.f.length && d2.w.length >= d.w.length && out2.profiles["indie-shooter"] && /error/.test(out2.meta.sources.imdb), "failed sources keep the previous data (union)");
  ok(JSON.parse(fs.readFileSync(path.join(tmp, "dop-profiles-state.json"), "utf8")).dops["roger-deakins"].status === "partial", "status partial when a source failed");

  // Real titles the first live run (11 Dec 2026) flagged wrongly: "nan" inside a romanised title, a 2115 release
  fs.writeFileSync(path.join(tmp, "ok.json"), JSON.stringify({ meta: { generatedAt: "2026-12-13T05:00:00Z", totalProfiles: 1, completedCount: 1 }, profiles: { x: { n: "X", f: [["100 Years", 2115], ["Ie ni san'nan nijo ari", 2012]], w: [], m: [] } } }));
  ok(spawnSync(process.execPath, [path.join(ROOT, "scripts", "validate-dop-profiles.mjs"), path.join(tmp, "ok.json")], { encoding: "utf8" }).status === 0, "validator accepts a romanised title with 'nan' and a far-future release year");
  // The validator refuses broken files
  const badFile = path.join(tmp, "bad.json");
  const cases = [
    { profiles: { x: { n: "X", f: [["A", 2001], ["A", 2001]], w: [], m: [] } } },
    { profiles: { x: { n: "X", f: [["undefined", 2001]], w: [], m: [] } } },
    { profiles: { x: { n: "X", f: [["A", "2001"]], w: [], m: [] } } },
    { profiles: { x: { n: "X", f: [], w: [["Academy Awards", "A", 2001]], m: [["Academy Awards", "A", 2001]] } } },
    { profiles: { x: { n: "X", f: [["A", null], ["B", 2001]], w: [], m: [] } } },
    { profiles: { x: { n: "X", f: [["NaN", 2001]], w: [], m: [] } } },
  ];
  for (const c of cases) {
    fs.writeFileSync(badFile, JSON.stringify({ meta: { generatedAt: "2026-12-13T05:00:00Z", totalProfiles: 1, completedCount: 1 }, ...c }));
    ok(spawnSync(process.execPath, [path.join(ROOT, "scripts", "validate-dop-profiles.mjs"), badFile], { encoding: "utf8" }).status === 1, "validator refuses " + JSON.stringify(c.profiles.x).slice(0, 80));
  }
} finally {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
{ // posters of a filmography (24 Dec 2026: the first run found none, every address carried "?utm_source=…")
  const e = (q) => ({ value: "http://www.wikidata.org/entity/" + q });
  const [r] = P.posterRows({ results: { bindings: [{ dop: e("Q1"), film: e("Q2"), name: { value: "Babylon (2022 film)" }, label: { value: "Babylon" }, date: { value: "2022-12-23T00:00:00Z" } }] } });
  { const b = (n) => ({ dop: e("Q1"), film: e("Q3"), name: { value: "Hail, Caesar!" }, dir: { value: n } }), [c] = P.posterRows({ results: { bindings: [b("Joel Coen"), b("Ethan Coen"), b("Joel Coen")] } });
    ok(c.dirs.join() === "Joel Coen,Ethan Coen" && !r.dirs.length, "directors of a filmography: each co-director once, none invented"); ok(/"mul"/.test(P.posterQuery(["Q1"])), "directors: names Wikidata keeps for every language at once (Christopher Nolan)"); }
  ok(P.matchFilm([["Babylon", 2022], ["Babylon", 1980]], r)[1] === 2022 && P.matchFilm([["Babel", 2006]], r) === null, "posters: a film is matched by title and year");
  ok(P.posterPath("https://upload.wikimedia.org/wikipedia/en/1/1e/A_Poster.jpg?utm_source=en.wikipedia.org&utm_campaign=api") === "en/1/1e/A_Poster.jpg" && P.posterPath("https://upload.wikimedia.org/wikipedia/commons/a/a1/Film_logo.svg") === "" && P.posterPath("https://example.org/x.jpg") === "", "posters: Wikipedia addresses with or without a query; no logos, no other host"); }
{ // 27 Dec 2026: the first run with TMDB was refused, eight pictures and director lists were under a title or year since corrected
  const F = [["Nosferatu", 2024], ["DreamQuil", 2025], ["The Trip", 2010], ["The Trip (TV series)", 2010]];
  const m = P.rekey(F, { "Nosferatu (2024 film)|2024": "a", "dreamquil|2026": "b", "The Trip|2010": "c", "Gone|1999": "d", "Trip|2010": "e" });
  ok(JSON.stringify(m) === JSON.stringify({ "The Trip|2010": "c", "Nosferatu|2024": "a", "DreamQuil|2025": "b" }), "pictures follow a corrected title or year, and go with a film no longer listed: " + JSON.stringify(m));
  const u = P.mergeFilms([{ t: "Violence Violence", y: 2027, src: "p" }, { t: "Violence Violence (film)", y: 2027, src: "p" }, { t: "The Trip", y: 2010, src: "p" }, { t: "The Trip (TV series)", y: 2010, src: "p" }, { t: "The Bear (TV series)", y: 2022, src: "p" }]).films.map((f) => f[0]);
  ok(JSON.stringify(u.sort()) === JSON.stringify(["The Bear", "The Trip", "The Trip (TV series)", "Violence Violence"]), "one film under an article's name and its own is one; a film and a series of one title stay two: " + u);
  ok(P.mergeAwards([{ a: "Camerimage – Golden Frog", f: "Fatherland (2026 film)", y: 2026, won: true, src: "d" }]).w[0][1] === "Fatherland", "awards name the film, not its Wikipedia article"); }
console.log(`DoP profiles test: ${n} passed`);
