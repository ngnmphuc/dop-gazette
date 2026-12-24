// Film pages (25 December 2026): one identity and address per film, Frequent directors, coverage of a film, and the
// static pages that lead to #film-<slug>.   node tests/test-film-index.mjs [built site]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { filmSlug, createFilmIndex, frequentDirectors, splitNames, aboutFilm, titleKey } from "../js/filmindex.js";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// ---- the address
assert.equal(filmSlug({ t: "Dune: Part Three", wp: "Dune: Part Three" }), "dune-part-three");
assert.equal(filmSlug({ t: "Wuthering Heights", page: "Wuthering_Heights_(2026_film)" }), "wuthering-heights-2026-film");
assert.equal(filmSlug({ t: "Amélie", y: 2001 }), "amelie-2001");
assert.equal(filmSlug({ t: "Đất rừng phương Nam", y: 2023 }), "dat-rung-phuong-nam-2023");
assert.equal(filmSlug({ t: "" }), "");

// ---- one film, many records
{
  const ix = createFilmIndex();
  const a = ix.add({ t: "Hamnet", wp: "Hamnet (film)", im: "tt14905854", y: 2025, dir: ["Chloé Zhao"], dop: ["Łukasz Żal"] }, "fest");
  assert.equal(ix.add({ t: "Hamnet: The Film", im: "tt14905854" }, "rel"), a, "the IMDb id comes before the title");
  assert.equal(ix.add({ t: "Hamnet", y: 2025, dop: ["Lukasz Zal"] }, "dop"), a, "title and year, names without their accents");
  assert.equal(ix.films.length, 1);
  assert.equal(ix.bySlug("hamnet-film"), a); assert.equal(ix.bySlug("hamnet-2025"), a); assert.equal(ix.bySlug("hamnet"), a);
}
// ---- one title, two films
{
  const ix = createFilmIndex();
  const old = ix.add({ t: "Suspiria", y: 1977, dop: ["Luciano Tovoli"] }, "dop"), now = ix.add({ t: "Suspiria", y: 2018, dop: ["Sayombhu Mukdeeprom"] }, "dop");
  assert.notEqual(old, now); assert.equal(ix.films.length, 2);
  assert.equal(ix.find({ t: "Suspiria", y: 2018 }), now); assert.equal(ix.find({ t: "Suspiria", y: 1977 }), old);
  assert.equal(ix.find({ t: "Suspiria" }), null, "a title of two films names neither");
  assert.equal(ix.find({ t: "Suspiria", y: 1999 }), null); assert.equal(ix.bySlug("suspiria"), null);
  assert.equal(ix.bySlug("suspiria-1977"), old); assert.equal(ix.bySlug("suspiria-2018"), now);
  // the same title and year, other people: two films, two addresses
  const x = ix.add({ t: "Crash", y: 1996, dop: ["Peter Suschitzky"] }, "dop"), y = ix.add({ t: "Crash", y: 1996, dop: ["Somebody Else"] }, "dop");
  assert.notEqual(x, y); assert.notEqual(x.slug, y.slug); assert.equal(ix.bySlug(x.slug), x); assert.equal(ix.bySlug(y.slug), y);
  // other ids are other films, whatever the title
  const p = ix.add({ t: "Rose", y: 2026, im: "tt1" }, "fest"), q = ix.add({ t: "Rose", y: 2026, im: "tt2" }, "fest"); assert.notEqual(p, q);
}
// ---- no guessed links
{
  const ix = createFilmIndex(); ix.add({ t: "Joy", y: 2015, dop: ["Linus Sandgren"] }, "dop");
  assert.equal(ix.find({ t: "Joyland" }), null); assert.equal(ix.find({ t: "Joy", y: 2024 }), null); assert.equal(ix.find(null), null); assert.equal(ix.bySlug("joyland-2022"), null);
  assert.equal(ix.add({ t: "Severance", wp: "Severance (TV series)" }, "fest"), null, "a series is no film"); assert.equal(ix.add({}, "x"), null);
}

// ---- Frequent directors
{
  const D = { "A|2010": ["Joel Coen", "Ethan Coen"], "B|2016": ["Joel Coen", "Ethan Coen"], "C|2017": ["Denis Villeneuve"], "D|2013": ["Denis Villeneuve"], "E|2015": ["Denis Villeneuve"], "F|2020": ["Once Only"], "G|2018": ["José Padilha"], "H|2021": ["Jose Padilha"] };
  const films = [["A", 2010], ["B", 2016], ["C", 2017], ["C", 2017], ["D", 2013], ["E", 2015], ["F", 2020], ["G", 2018], ["H", 2021], ["No director", 2001], [null, 2002]];
  const L = frequentDirectors(films, (t, y) => D[t + "|" + y]);
  assert.deepEqual(L.map((g) => [g.n, g.count, g.last]), [["Denis Villeneuve", 3, 2017], ["José Padilha", 2, 2021], ["Ethan Coen", 2, 2016], ["Joel Coen", 2, 2016]], "most films, then the most recent; one film is not frequent; a film listed twice counts once");
  assert.deepEqual(L[0].films.map((f) => f.t), ["C", "E", "D"], "newest film first");
  assert.deepEqual(frequentDirectors(films, () => undefined), [], "no directors known: no section"); assert.deepEqual(frequentDirectors(undefined, () => []), []);
  assert.deepEqual(splitNames("Joel Coen & Ethan Coen"), ["Joel Coen", "Ethan Coen"]); assert.deepEqual(splitNames(["Anthony Russo and Joe Russo", ""]), ["Anthony Russo", "Joe Russo"]);
  assert.deepEqual(splitNames("Alexander Payne, Robert Downey, Jr."), ["Alexander Payne", "Robert Downey Jr."]); assert.deepEqual(splitNames("Alejandro Landes, Andy Sandberg"), ["Alejandro Landes", "Andy Sandberg"]);
}

// ---- which stories are about a film
{
  const rose = { t: "Rose", dir: ["Markus Schleinzer"], dop: ["Gerald Kerkletz"] }, dune = { t: "Dune: Part Three", dir: ["Denis Villeneuve"], dop: ["Linus Sandgren"] };
  assert.ok(aboutFilm(dune, "How ‘Dune: Part Three’ Finds its Otherworldly Look"));
  assert.ok(!aboutFilm(rose, "Rose Byrne on her new comedy") && !aboutFilm(rose, "Box office rose 12% this weekend") && !aboutFilm(rose, "Rose"), "a short title alone proves nothing");
  assert.ok(aboutFilm(rose, "Gerald Kerkletz on Shooting ‘Rose’ in Black and White"));
  assert.ok(!aboutFilm({ t: "Her", dop: ["Hoyte van Hoytema"] }, "Hoyte van Hoytema and her favourite lens")); assert.ok(!aboutFilm({ t: "" }, "Anything"));
  assert.equal(titleKey("Wuthering Heights (2026 film)"), "wuthering heights");
}

// ---- static pages lead to the film page, and every address they use opens there
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "film-static-"));
  try {
    let site = process.argv[2];
    if (!site) {
      site = tmp; fs.mkdirSync(path.join(tmp, "data"), { recursive: true });
      for (const f of ["index.html", "config", "js"]) if (fs.existsSync(path.join(ROOT, f))) fs.cpSync(path.join(ROOT, f), path.join(tmp, f), { recursive: true });
      fs.writeFileSync(path.join(tmp, "data", "festivals.json"), JSON.stringify({ updatedAt: "2026-12-25T00:00:00Z", filmInfo: { "Dune: Part Three": { im: "tt31378509" } }, festivals: [{ id: "x", name: "X", short: "X", year: 2026, start: "2026-05-01", end: "2026-05-10", films: [{ t: "Dune: Part Three", wp: "Dune: Part Three", dir: ["Denis Villeneuve"], dop: ["Linus Sandgren"] }, { t: "Wuthering Heights", wp: "Wuthering Heights (2026 film)", dir: ["Emerald Fennell"], dop: ["Linus Sandgren"] }], cats: [] }, { id: "tv", name: "TV", short: "TV", year: 2026, media: "TV", start: "2026-01-01", end: "2026-01-02", films: [{ t: "Severance", wp: "Severance (TV series)" }], cats: [] }] }));
      const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build-static.mjs"), tmp], { encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
    }
    const fest = JSON.parse(fs.readFileSync(path.join(site, "data", "festivals.json"), "utf8")), ix = createFilmIndex();
    for (const e of fest.festivals || []) if (e.media !== "TV") for (const f of e.films || []) ix.add(Object.assign({}, (fest.filmInfo || {})[f.wp], f), "fest");
    const L = fs.readdirSync(path.join(site, "film")).filter((f) => f.endsWith(".html"));
    assert.ok(L.length >= 2, "film pages were built");
    let tv = 0;
    for (const f of L) {
      const h = fs.readFileSync(path.join(site, "film", f), "utf8"), s = f.replace(/\.html$/, "");
      if (!ix.bySlug(s)) { tv++; assert.ok(/#festival-[a-z0-9-]+/.test(h) && !h.includes("#film-"), f + ": not a film, leads to its award and to no missing page"); continue; }
      assert.ok(h.includes("#film-" + s), f + " leads to #film-" + s);
      assert.ok(!/(?:location[^;]*|url=)[^"']*#(?:festival|dop)-/.test(h), f + " leads nowhere else");
      assert.ok(/<title>/.test(h) && /application\/ld\+json/.test(h) && /og:title/.test(h), f + " keeps its description for search engines");
    }
    console.log(`Film index: all passed (${L.length} static pages: ${L.length - tv} to a film page, ${tv} television to an award)`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
