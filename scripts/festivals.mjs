#!/usr/bin/env node
// Major film festivals: competition line-ups with director, cinematographer (DoP) and awards.
// Source: the Wikipedia page of each edition (competition table, awards section) and each film's article:
// infobox (cinematography), first sentence (genre), main image (poster). Dates, official websites and genres
// the article does not name come from Wikidata. No Claude needed.
//   node scripts/festivals.mjs             refresh now
//   node scripts/festivals.mjs --if-stale  refresh only if data/festivals.json is older than 6 hours
//                                          (always refreshes on a manual "Run workflow")
import { tmdbAuth } from "./lib/tmdb.mjs";
import { refreshDays } from "./lib/film-refresh.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJSON, writePretty, norm, pool, wikiPoster } from "./lib/util.mjs";
import { validateFestivals } from "./lib/validate-festivals.mjs";
import { buildAnnouncedEditions, mergeAnnouncement, dropPlaceholderNominees, mergeFestivalAwardCategories, mergeNominationData, selectFestivalCategories } from "./lib/festival-nominations.mjs";
import { enrichAnnouncedNominees, enrichFilmRecords, prioritizeFilmRecords } from "./lib/festival-metadata.mjs";
import { clean, filmsFromTable, filmsFromList, awardsFromBullets, awardsFromGrid, productionCompanies, infoboxField, infoboxDates, leadGenres, infoboxMoney, gearMentions, gearText } from "./lib/wikitext.mjs";
import { gunzipSync } from "node:zlib";
import { wtsSlug, parseWts } from "./lib/whentostream.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (...a) => path.join(ROOT, ...a);
const UA = "DoPGazette/1.0 (https://github.com/ngnmphuc/dop-gazette; festival line-ups)";
const API = "https://en.wikipedia.org/w/api.php";
const DAY = 86400000;
// Cinematography prizes only. The page shows the prize's real name. "Artistic contribution" prizes (Berlin's
// Silver Bear, Tokyo, Busan) go to editors, composers, designers or directors as often as to DoPs: not camera prizes.
const CINE = /cinematograph|photography|\bfrog\b|best camera/i;
// honorary prizes for a body of work, directing prizes ("Best Director: Multi-Camera", but not "Director of
// Photography"), the Caméra d'Or (a first-feature prize) and artistic-contribution prizes
const NOT_CINE = /world cinema|lifetime|honorary|career|president'?s award|tribute|director(?! of photography)|directing|cam[eé]ra d.or|artistic contribution/i;
const isCine = (a) => CINE.test(a) && !NOT_CINE.test(a);
const tidy = (a) => String(a).replace(/\s*,\s*\(/g, " (").replace(/\s+/g, " ").replace(/[\s,;:]+$/, "").trim();
const AWARD_SECTION = /^(official )?awards?\b|awards and winners|^winners|^prizes|^palmar|^official selection awards|^main competition awards/i;

function ordinal(n) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function titlesFor(f, year) {
  // {prev}: pages named after the year of the films honoured (2025 American Society of Cinematographers Awards = 2026 ceremony)
  return [].concat(f.title).map((t) => t.replace("{year}", String(year)).replace("{prev}", String(year - 1)).replace("{ord}", f.ordBase ? ordinal(year - f.ordBase) : ""));
}
const key = (t) => norm(t).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
const wpUrl = (t) => "https://en.wikipedia.org/wiki/" + encodeURIComponent(t.replace(/ /g, "_")).replace(/%2F/g, "/").replace(/%3A/g, ":");
const pressFilmCandidates = (records, now) => {
  const groups = new Map();
  const quote = /[“”"]/g;
  for (const x of records) {
    const date = Date.parse(x.p || x.at || "");
    if (!Number.isFinite(date) || now.getTime() - date > 14 * DAY || date > now.getTime() + DAY) continue;
    const headline = String(x.te || x.t || "").replace(quote, '"');
    const outlet = String(x.s || x.d || "").toLowerCase().replace(/^www\./, "").trim();
    if (!outlet) continue;
    const re = /"([^"]{5,100})"|[‘']([^’']{5,100})[’']/g;
    for (const m of headline.matchAll(re)) {
      const title = tidy(m[1] || m[2]).replace(/[.!?,:;]+$/, "").trim();
      if (title.split(/\s+/).length < 2 || title.length > 90) continue;
      const k = key(title);
      if (!k) continue;
      const g = groups.get(k) || { title, outlets: new Set() };
      g.outlets.add(outlet); groups.set(k, g);
    }
  }
  return [...groups.values()].filter((x) => x.outlets.size >= 3)
    .sort((a, b) => b.outlets.size - a.outlets.size).slice(0, 100);
};


export async function refreshFestivals({ now = new Date(), log = console.log, maxFilmLookups = 1500 } = {}) {
  const stats = { req: 0, errs: [] };
  async function getJSON(url) {
    stats.req++;
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    if (j.error) throw new Error(j.error.code || "API error");
    return j;
  }
  const wp = (params) => getJSON(API + "?" + new URLSearchParams({ format: "json", formatversion: "2", ...params }));
  // Resolve requested titles through normalisation and redirects to the returned page objects.
  function pageMap(j) {
    const norms = new Map((j.query?.normalized || []).map((r) => [r.from, r.to]));
    const redir = new Map((j.query?.redirects || []).map((r) => [r.from, r.to]));
    const pages = new Map((j.query?.pages || []).map((p) => [p.title, p]));
    return (t) => {
      let n = norms.get(t) || t;
      n = redir.get(n) || n;
      return pages.get(n);
    };
  }

  const cfg = await readJSON(P("config", "festivals.json"), { festivals: [] });
  const nominationConfig = await readJSON(P("config", "festival-nominations.json"), { announcements: [] });
  const cache = await readJSON(P("data", "festivals-cache.json"), { films: {} });
  cache.films ||= {};
  const Y = now.getUTCFullYear();
  // Search every explicitly configured edition year, not just the next calendar year. A published list stays
  // relevant to Upcoming and Camera Prize no matter how far away its ceremony is.
  const configuredYears = (cfg.festivals || []).flatMap((f) => Object.keys(f.dates || {}).map(Number))
    .concat((nominationConfig.announcements || []).map((a) => Number(a.year)));
  const years = [...new Set([Y + 1, Y, Y - 1, ...configuredYears.filter((y) => Number.isInteger(y) && y >= Y - 1)])]
    .sort((a, b) => b - a);

  // 1. Which edition pages exist (one batched query for every festival and year)
  const cands = cfg.festivals.flatMap((f) => years.flatMap((y) => titlesFor(f, y).map((title) => ({ f, y, title }))))
    .concat(cfg.festivals.filter((f) => !f.qid && f.wp).map((f) => ({ f, y: 0, title: f.wp }))); // the festival's own article

  const exist = new Map();
  for (let i = 0; i < cands.length; i += 50) {
    const batch = cands.slice(i, i + 50);
    try {
      const j = await wp({ action: "query", redirects: "1", titles: batch.map((c) => c.title).join("|"), prop: "pageprops", ppprop: "wikibase_item" });
      const get = pageMap(j);
      for (const c of batch) {
        const p = get(c.title);
        exist.set(c.title, p && !p.missing ? { title: p.title, qid: p.pageprops?.wikibase_item || "" } : null);
        if (!c.y && p && !p.missing) {
          c.f.qid ||= p.pageprops?.wikibase_item || "";
          c.f.wpTitle = p.title;
        }
      }
    } catch (err) {
      stats.errs.push("pages: " + (err.message || err));
    }
  }

  // 2. Each festival: the newest edition that already has a competition line-up
  async function readEdition(f, y, e) {
    const awardScopeFor = (name) => (f.awardScopeCategories || []).find((rule) => new RegExp(rule.pattern, "i").test(name))?.scope || "";
    const j = await wp({ action: "parse", page: e.title, prop: "wikitext", redirects: "1" });
    const wt = j.parse.wikitext;
    // Headings are read from the wikitext itself: the API's section offsets do not line up with
    // the returned text on pages with non-Latin characters.
    const secs = [...wt.matchAll(/^(={2,6})[ \t]*(.+?)[ \t]*\1[ \t]*$/gm)].map((m) => ({ level: m[1].length, name: clean(m[2]), at: m.index }));
    // Parent heading of each section: line-ups never sit under "Juries" or "Awards"
    secs.forEach((s, i) => {
      for (let k = i - 1; k >= 0; k--) if (secs[k].level < s.level) { s.parent = secs[k].name; break; }
    });
    const textOf = (i, withSubs) => {
      const s = secs[i];
      let end = wt.length;
      for (let k = i + 1; k < secs.length; k++) {
        if (!withSubs || secs[k].level <= s.level) { end = secs[k].at; break; }
      }
      return wt.slice(s.at, end);
    };
    let dates = infoboxDates(wt.slice(0, secs.length ? secs[0].at : wt.length));
    // Some edition pages carry dates copied from an earlier year: trust Wikidata instead
    if (dates && !String(dates.start).startsWith(String(y))) dates = null;
    const ed = {
      id: f.id, name: f.name, short: f.short, country: f.country, focus: f.focus || undefined, tier: f.tier || undefined, kind: f.kind || undefined, media: f.media || undefined, indie: f.indie || undefined,
      edition: e.title, year: y, url: wpUrl(e.title), qid: e.qid,
      // No dates in the infobox (BIFA 2026; Satellite Awards 2027): use checked dates from config/festivals.json ("dates", with "datesSrc").
      // Without them an ended edition had no date and sank to the end of the line-ups (11 Dec 2026).
      start: dates?.start || (f.dates && f.dates[y] ? f.dates[y][0] : ""), end: dates?.end || (f.dates && f.dates[y] ? f.dates[y][1] : ""), site: "",
      prize: f.prize, sections: [], films: [], cine: [], winners: [],
    };

    if (f.grid) {
      // Awards ceremony laid out as a grid of categories (Golden Horse): nominees = the line-up.
      const reF = new RegExp(f.grid.films || "^$", "i"), reC = new RegExp(f.grid.cine || "cinematograph|photography", "i");
      const gi = secs.findIndex((s) => /winners and nominees|nominees|nominations|^awards$|^winners$/i.test(s.name));
      const grid = awardsFromGrid(gi > -1 ? textOf(gi, true) : wt);
      const cat = grid.find((g) => reF.test(g.a)) || grid[0];
      // Every category with its nominees (the winner flagged); the main one is the line-up below
      const cut = (t, n) => (t.length > n ? t.slice(0, n - 1).replace(/[\s,;]+\S*$/, "") + "…" : t);
      // At most 30 categories, plus every cinematography one (the Canadian Screen Awards have 140)
      const cineCat = (a) => f.allCine || ((reC.test(a) || isCine(a)) && !NOT_CINE.test(a));
      ed.cats = selectFestivalCategories(grid, { allCats: true, cineCat }).map((g) => ({ a: g.a, cine: cineCat(g.a) || undefined, stage: "nominees", scope: awardScopeFor(g.a) || undefined, n: g.items.map((it) => ({ t: it.films[0] || "", wp: it.films[0] ? it.wp || undefined : undefined, who: cut(it.who, 140), w: it.winner ? 1 : undefined })) }));
      if (cat) {
        ed.sections.push(cat.a);
        for (const it of cat.items) {
          const t = it.films[0];
          if (t) ed.films.push({ t, o: "", wp: it.wp, dir: [], c: "", won: it.winner ? [cat.a] : [], nom: [cat.a] });
        }
      }
      for (const g of grid) {
        // Every category of a cinematographers' society (ASC: features, series, documentaries, music videos)
        if (f.allCine || ((reC.test(g.a) || isCine(g.a)) && !NOT_CINE.test(g.a))) {
          for (const it of g.items) ed.cine.push({ a: g.a, who: it.who, film: it.films[0] || "", winner: it.winner, soc: f.allCine || undefined });
        }
        const w = g.items.find((x) => x.winner);
        if (w) ed.winners.push({ a: g.a, films: w.films, who: w.who });
        // Nominations in other categories for the line-up films (e.g. Best Director)
        if (g === cat) continue;
        for (const it of g.items) {
          const fm = ed.films.find((x) => it.films.some((t) => key(t) === key(x.t)));
          if (!fm) continue;
          if (!fm.nom.includes(g.a)) fm.nom.push(g.a);
          if (it.winner && !fm.won.includes(g.a)) fm.won.push(g.a);
        }
      }
      return ed;
    }

    const res = (f.sections || []).map((r) => new RegExp(r, "i"));
    const want = f.multi || 1;
    for (const re of res) {
      for (let i = 0; i < secs.length && ed.sections.length < want; i++) {
        if (!re.test(secs[i].name) || ed.sections.includes(secs[i].name)) continue;
        if (/jur(y|ies)/i.test(secs[i].parent || "") || AWARD_SECTION.test(secs[i].parent || "")) continue;
        const tx = textOf(i, false);
        let films = filmsFromTable(tx);
        if (films.length < 3) films = filmsFromList(tx); // some pages list the line-up as bullets
        if (films.length < 3) continue; // jury lists share the section name but have no film titles
        ed.sections.push(secs[i].name);
        for (const fm of films) {
          if (ed.films.some((x) => key(x.t) === key(fm.t))) continue;
          ed.films.push({ ...fm, sec: want > 1 ? secs[i].name : undefined, won: [], nom: [f.prize] });
        }
      }
      if (ed.sections.length >= want) break;
    }

    // Awards: attach each prize to the competition film it went to
    const byTitle = new Map();
    for (const fm of ed.films) {
      byTitle.set(key(fm.t), fm);
      if (fm.o) byTitle.set(key(fm.o), fm);
    }
    const awardRe = f.awards ? new RegExp(f.awards, "i") : null;
    const awardSecs = secs.map((s, i) => [s, i]).filter(([s]) => AWARD_SECTION.test(s.name) || (awardRe && awardRe.test(s.name)));
    const seen = new Set();
    for (const [, i] of awardSecs) {
      for (const a0 of awardsFromBullets(textOf(i, true))) {
        const a = { ...a0, a: tidy(a0.a) };
        const sig = a.a + "|" + a.films.join(",") + "|" + a.who;
        if (seen.has(sig)) continue;
        seen.add(sig);
        let hit = false;
        for (const t of a.films) {
          const fm = byTitle.get(key(t));
          if (!fm) continue;
          hit = true;
          if (!fm.won.includes(a.a)) fm.won.push(a.a);
        }
        if (hit) ed.winners.push(a);
        if (isCine(a.a)) ed.cine.push({ a: a.a, who: a.who, film: a.films[0] || "", winner: true });
      }
    }
    // Read nomination tables in each awards section as well as the separate winner bullets.
    // This covers non-grid festivals whose edition pages publish category nominee tables.
    const parsedAwardCategories = awardSecs.flatMap(([, i]) => awardsFromGrid(textOf(i, true)));
    ed.cats = mergeFestivalAwardCategories(parsedAwardCategories, ed.winners, { scopeFor: awardScopeFor, cineCat: isCine });
    // Camera Prize keeps every cinematography nominee, with the winner flagged separately.
    const cineSeen = new Set((ed.cine || []).map((c) => key(c.a) + "|" + key(c.film) + "|" + key(c.who)));
    for (const c of ed.cats) if (c.cine) for (const n of c.n) {
      const item = { a: c.a, who: n.who || "", film: n.t || "", winner: !!n.w, stage: c.stage };
      const sig = key(item.a) + "|" + key(item.film) + "|" + key(item.who);
      if (!cineSeen.has(sig)) { ed.cine.push(item); cineSeen.add(sig); }
    }
    // Prizes marked only by the row colour (Camerimage frogs), or a winner highlight with no awards list yet
    for (const fm of ed.films) {
      const label = f.highlights?.[fm.bg];
      if (label && !fm.won.length) {
        fm.won.push(label);
        if (isCine(label) && !ed.cine.some((c) => c.a === label && key(c.film) === key(fm.t))) ed.cine.push({ a: label, who: "", film: fm.t, winner: true });
      }
      else if (!label && fm.hl && !awardSecs.length && !fm.won.length) fm.won.push("Winner (highlighted on Wikipedia)");
    }
    return ed;
  }

  const editions = [];
  let comingUp = [];
  const missing = [];
  await pool(
    cfg.festivals.map((f) => async () => {
      let tried = 0;
      for (const y of years) {
        for (const title of titlesFor(f, y)) {
          const e = exist.get(title);
          if (!e) continue;
          tried++;
          try {
            const ed = await readEdition(f, y, e);
            const hasNominations = (ed.cine || []).length > 0 || (ed.cats || []).some((c) => (c.n || []).length > 0);
            // A published category list is a valid edition even when the page has no three-film main line-up
            // (for example, a camera-prize shortlist). Keep it in the data used by Upcoming and Camera Prize.
            if (ed.films.length >= 3 || hasNominations) {
              editions.push(ed);
              return;
            }
            if (!ed.start || Date.parse(ed.start) > now.getTime()) {
              comingUp.push({ id: f.id, name: f.name, short: f.short, country: f.country, edition: ed.edition, year: y, url: ed.url, start: ed.start, end: ed.end, qid: ed.qid, site: "" });
            }
          } catch (err) {
            stats.errs.push(f.id + " " + y + ": " + (err.message || err));
          }
        }
      }
      missing.push(f.id + (tried ? " (no line-up table found)" : " (no edition page)"));
    }),
    3
  );

  // 3. Missing dates (P580 start, P582 end) and official websites (P856) from Wikidata
  const ids = [...new Set([...editions, ...comingUp].filter((e) => (!e.start || !e.end) && e.qid).map((e) => e.qid).concat(cfg.festivals.map((f) => f.qid).filter(Boolean)))];
  const claims = {};
  for (let i = 0; i < ids.length; i += 50) {
    try {
      const j = await getJSON("https://www.wikidata.org/w/api.php?" + new URLSearchParams({ action: "wbgetentities", format: "json", props: "claims", ids: ids.slice(i, i + 50).join("|") }));
      for (const [id, ent] of Object.entries(j.entities || {})) claims[id] = ent.claims || {};
    } catch (err) {
      stats.errs.push("wikidata: " + (err.message || err));
    }
  }
  // Only day-precision dates (precision 11); year-only values would show as "1 January".
  const day = (c) => {
    const v = c?.find((x) => x.rank !== "deprecated")?.mainsnak?.datavalue?.value;
    return v && v.precision >= 11 ? String(v.time).replace(/^\+/, "").slice(0, 10) : "";
  };
  const site = (qid) => {
    const v = claims[qid]?.P856?.find((c) => c.rank !== "deprecated")?.mainsnak?.datavalue?.value;
    return typeof v === "string" && /^https?:\/\//.test(v) ? v : "";
  };
  for (const e of [...editions, ...comingUp]) {
    const cl = claims[e.qid] || {};
    e.start ||= day(cl.P580) || day(cl.P585);
    e.end ||= day(cl.P582) || e.start;
    // A start years before the edition (Satellite Awards on Wikidata) is not this edition's: keep the end only
    if (e.start && e.year && +e.start.slice(0, 4) < e.year - 1) e.start = e.end;
    const fc = cfg.festivals.find((f) => f.id === e.id);
    e.site = fc?.site || site(fc?.qid);
  }
  comingUp = comingUp.filter((e) => e.start && Date.parse(e.start) > now.getTime());

  // 4. Cinematographer (and director when the table lacks one) from each film's infobox, genre from the
  // article's first sentence, poster from the article's main image (the infobox poster), cached.
  // Films whose DoP is already in the line-up table (Camerimage) still get their article checked for a director.
  const CACHE_V = 3; // 3: press-discovered films use the same poster and metadata enrichment
  // Every nominee in every category gets the same details as the best-film line-up: its article comes from the
  // category's own link, else from the line-up film of the same title
  for (const e of editions) for (const c of e.cats || []) for (const x of c.n) {
    if (x.wp || !x.t) continue;
    const fm = e.films.find((f) => key(f.t) === key(x.t) || (f.o && key(f.o) === key(x.t)));
    if (fm?.wp) x.wp = fm.wp;
  }
  // Press-led Trending discovery: resolve multi-outlet film headlines to exact English Wikipedia pages,
  // then verify the linked Wikidata item is a film before enriching it through the same cache as festival films.
  const pressRecords = [];
  for (const file of ["data/film/latest.json", "data/feed/latest.json"]) {
    const rows = await readJSON(P(...file.split("/")), []);
    if (Array.isArray(rows)) pressRecords.push(...rows);
  }
  const pressCandidates = pressFilmCandidates(pressRecords, now);
  const pressPages = [];
  for (const c of pressCandidates) {
    try {
      const j = await wp({ action: "query", redirects: "1", titles: c.title, prop: "pageprops", ppprop: "wikibase_item" });
      // Resolve MediaWiki normalisation and redirects through the same page map used by the festival pipeline.
      // Comparing raw titles would silently drop legitimate aliases (e.g. a press name redirecting to a film page).
      const p = pageMap(j)(c.title);
      if (p && !p.missing && p.pageprops?.wikibase_item) pressPages.push({ title: p.title, qid: p.pageprops.wikibase_item, headline: c.title, outlets: c.outlets.size });
    } catch (err) { stats.errs.push("press film page " + c.title + ": " + (err.message || err)); }
  }
  const pressQids = [...new Set(pressPages.map((x) => x.qid))];
  const pressClaims = {};
  for (let i = 0; i < pressQids.length; i += 50) {
    try {
      const j = await getJSON("https://www.wikidata.org/w/api.php?" + new URLSearchParams({ action: "wbgetentities", format: "json", props: "claims", ids: pressQids.slice(i, i + 50).join("|") }));
      for (const [id, ent] of Object.entries(j.entities || {})) pressClaims[id] = ent.claims || {};
    } catch (err) { stats.errs.push("press film verification: " + (err.message || err)); }
  }
  // Press-only films often have no festival entry to supply their credits or artwork. Enrich them from
  // Wikidata's director (P57), cinematographer (P344), genre (P136) and image (P18) claims.
  const relatedIds = new Set();
  for (const claims of Object.values(pressClaims)) for (const prop of ["P57", "P344", "P136", "P272"]) {
    for (const c of claims[prop] || []) {
      const id = c.mainsnak?.datavalue?.value?.id;
      if (id) relatedIds.add(id);
    }
  }
  const relatedLabels = {};
  const relatedList = [...relatedIds];
  for (let i = 0; i < relatedList.length; i += 50) {
    try {
      const j = await getJSON("https://www.wikidata.org/w/api.php?" + new URLSearchParams({ action: "wbgetentities", format: "json", props: "labels", languages: "en", ids: relatedList.slice(i, i + 50).join("|") }));
      for (const [id, ent] of Object.entries(j.entities || {})) relatedLabels[id] = ent.labels?.en?.value || "";
    } catch (err) { stats.errs.push("press film labels: " + (err.message || err)); }
  }
  const pressDetails = {};
  for (const qid of pressQids) {
    const claims = pressClaims[qid] || {};
    const names = (prop) => (claims[prop] || []).filter(c => c.rank !== "deprecated").map((c) => relatedLabels[c.mainsnak?.datavalue?.value?.id] || "").filter(Boolean);
    const imageClaim = (claims.P18 || []).map((c) => c.mainsnak?.datavalue?.value).find((v) => typeof v === "string");
    pressDetails[qid] = {
      dir: names("P57"), dop: names("P344"), g: names("P136"), companies: names("P272"),
      img: imageClaim ? "https://commons.wikimedia.org/wiki/Special:FilePath/" + encodeURIComponent(imageClaim.replace(/ /g, "_")) : "",
    };
  }
  const FILM_TYPES = new Set(["Q11424", "Q202866", "Q93204", "Q229390", "Q24869", "Q220898"]);
  // A film the shared index already identifies (same Wikidata item) is a film whatever class Wikidata gives it today:
  // "Avengers: Doomsday", with 18 outlets in two weeks, dropped out of Trending when its class changed (25 Dec 2026)
  const known = new Set(((await readJSON(P("data", "film-metadata.json"), {})).films || []).map((f) => f.qid).filter(Boolean));
  const pressFilms = pressPages.filter((x) => known.has(x.qid) || (pressClaims[x.qid]?.P31 || []).some((c) => FILM_TYPES.has(c.mainsnak?.datavalue?.value?.id)))
    .map((x) => ({ t: x.headline, wp: x.title, outlets: x.outlets }));
  const titles = [...new Set(editions.flatMap((e) => e.films.map((f) => f.wp).concat((e.cats || []).flatMap((c) => c.n.map((x) => x.wp)))).filter(Boolean).concat(pressFilms.map((x) => x.wp)))];
  // [gather] Enrich all films shown in line-ups and award categories. Identity keys include a
  // real release year when available; ceremony year is never treated as film year.
  cache.externalFilms ||= {};
  const externalInputs = new Map();
  const addExternal = (title, wpTitle = "", source = {}) => {
    title = String(title || "").trim();
    if (!title) return;
    const article = wpTitle ? cache.films[wpTitle] || {} : {};
    const yearFromTitle = /\b(?:19|20)\d{2}\b/.exec(String(wpTitle || ""));
    const year = Number(source.filmYear || source.releaseYear || source.year ||
      String(article.rel || "").slice(0, 4) || (yearFromTitle && yearFromTitle[0])) || 0;
    const imdb = String(source.im || source.imdb || article.im || "").trim();
    // Prefer an external identity; otherwise require a known release year. Never key unknown-year films by title.
    if (!imdb && !year) return;
    const id = imdb ? "imdb|" + imdb : norm(title) + "|" + year;
    const meta = {};
    const copy = (target, value) => {
      if (value != null && value !== "" && !(Array.isArray(value) && !value.length)) meta[target] = value;
    };
    for (const k of ["img","dir","dop","g","companies","ir","iv","rt","mc"]) copy(k, source[k] ?? article[k]);
    copy("imdb", imdb);
    const old = externalInputs.get(id) || { key: title, title, year, meta: {}, priority: false };
    old.priority = old.priority || !!source._priority || (Array.isArray(source.nom) && source.nom.some((n) => /cinematograph|camera\s*prize|best\s+picture/i.test(String(n))));
    old.meta = { ...meta, ...old.meta };
    externalInputs.set(id, old);
  };
  for (const t of titles) addExternal(t, t, cache.films[t] || {});
  for (const e of editions) {
    for (const fm of e.films || []) addExternal(fm.t, fm.wp, fm);
    for (const c of e.cats || []) for (const n of c.n || []) addExternal(n.t, n.wp, { ...n, _priority: /cinematograph|camera\s*prize|best\s+picture/i.test(String(c.a || "")) });
  }
  const externalRecords = await enrichFilmRecords(prioritizeFilmRecords([...externalInputs.values()]), async (url, headers = {}) => {
    stats.req++;
    const response = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json", ...headers }, signal: AbortSignal.timeout(18000) });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json();
  }, {
    tmdbKey: tmdbAuth().key, tmdbToken: tmdbAuth().token,
    omdbKey: process.env.OMDB_API_KEY || "", cache: cache.externalFilms, today: iso(now), maxLookups: 60,
  });
  const externalMeta = new Map();
  const externalByImdb = new Map();
  for (const r of externalRecords) {
    const meta = r.meta || {}, imdb = String(meta.imdb || meta.im || "").trim();
    const year = Number(r.year) || 0;
    if (imdb) externalByImdb.set(imdb, meta);
    if (year) externalMeta.set(norm(r.title) + "|" + year, meta);
  }
  const externalFor = (title, wpTitle = "", source = {}) => {
    const article = wpTitle ? cache.films[wpTitle] || {} : {};
    const yearFromTitle = /\b(?:19|20)\d{2}\b/.exec(String(wpTitle || ""));
    const year = Number(source.filmYear || source.releaseYear || source.year ||
      String(article.rel || "").slice(0, 4) || (yearFromTitle && yearFromTitle[0])) || 0;
    const imdb = String(source.im || source.imdb || article.im || "").trim();
    if (imdb && externalByImdb.has(imdb)) return externalByImdb.get(imdb);
    // No title-only or "only remaining candidate" fallback: an unrelated remake may be the sole cached result.
    return year ? externalMeta.get(norm(title) + "|" + year) || {} : {};
  };
  for (const t of titles) {
    const meta = externalFor(cache.films[t]?.page || t, t, cache.films[t] || {});
    const c = cache.films[t] || (cache.films[t] = {});
    if (!c.img && meta.img) c.img = meta.img;
    if (!c.dir?.length && meta.dir?.length) c.dir = meta.dir;
    if (!c.dop?.length && meta.dop?.length) c.dop = meta.dop;
    if (meta.companies?.length) c.companies = meta.companies;
    if (!c.g?.length && meta.g?.length) c.g = meta.g;
    if (!c.im && meta.imdb) c.im = meta.imdb;
    if (!c.ir && meta.ir) c.ir = meta.ir;
    if (!c.iv && meta.iv) c.iv = meta.iv;
    if (!c.rt && meta.rt) c.rt = meta.rt;
    if (!c.mc && meta.mc) c.mc = meta.mc;
  }
  const due = titles.filter((t) => {
    const c = cache.films[t];
    if (!c || c.v !== CACHE_V) return true;
    return now.getTime() - Date.parse(c.at || 0) > refreshDays(c, now) * DAY;
  });
  // Articles read before budget, box office and camera details were kept (x: 1): 400 a run until all have them
  const noX = titles.filter((t) => cache.films[t] && cache.films[t].v === CACHE_V && (!cache.films[t].x || !cache.films[t].companies) && !due.includes(t)).slice(0, 400);
  const stale = [...due, ...noX].slice(0, maxFilmLookups);
  for (let i = 0; i < stale.length; i += 40) {
    const batch = stale.slice(i, i + 40);
    try {
      // Posters are non-free images on English Wikipedia: pilicense=any returns them (a small thumbnail)
      const j = await wp({ action: "query", prop: "revisions|pageimages|pageprops", rvprop: "content", rvslots: "main", piprop: "thumbnail|original", pithumbsize: "320", pilicense: "any", pilimit: "50", ppprop: "wikibase_item", redirects: "1", titles: batch.join("|") });
      const get = pageMap(j);
      for (const t of batch) {
        const p = get(t);
        if (p && !p.missing && !p.revisions) continue; // content cut off by the API size limit: retry next time
        const content = p?.revisions?.[0]?.slots?.main?.content || "";
        const img = wikiPoster(p), companies = productionCompanies(content);
        cache.films[t] = {
          companies: companies.length ? companies : cache.films[t]?.companies || [],
          dop: infoboxField(content, "cinematography"), dir: infoboxField(content, "director"), g: leadGenres(content),
          img: /^https:\/\/upload\.wikimedia\.org\//.test(img) ? img : "", qid: p?.pageprops?.wikibase_item || "",
          at: iso(now), page: p && !p.missing ? p.title : "", v: CACHE_V,
          // Budget and box office as the infobox states them; cameras, lenses and stocks the article names
          bud: infoboxMoney(content, "budget"), gro: infoboxMoney(content, "gross"), kit: gearMentions(content), x: 1,
          ...(cache.films[t] ? { im: cache.films[t].im, rt: cache.films[t].rt, rtid: cache.films[t].rtid, yt: cache.films[t].yt, budW: cache.films[t].budW, groW: cache.films[t].groW, xw: cache.films[t].xw, xv: cache.films[t].xv, ir: cache.films[t].ir, iv: cache.films[t].iv, ar: cache.films[t].ar, rel: cache.films[t].rel, rels: cache.films[t].rels, wts: cache.films[t].wts, wtsAt: cache.films[t].wtsAt } : {}),
        };
      }
    } catch (err) {
      stats.errs.push("infobox: " + (err.message || err));
    }
  }
  // Genres from Wikidata (P136) for films whose first sentence names none (asked once per cached entry)
  const noGenre = titles.filter((t) => cache.films[t]?.qid && !cache.films[t].g?.length && !cache.films[t].gw);
  const gOf = {};
  for (let i = 0; i < noGenre.length; i += 50) {
    const batch = noGenre.slice(i, i + 50);
    try {
      const j = await getJSON("https://www.wikidata.org/w/api.php?" + new URLSearchParams({ action: "wbgetentities", format: "json", props: "claims", ids: batch.map((t) => cache.films[t].qid).join("|") }));
      for (const t of batch) {
        const cl = j.entities?.[cache.films[t].qid]?.claims?.P136 || [];
        gOf[t] = cl.filter((c) => c.rank !== "deprecated").map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
        cache.films[t].gw = 1;
      }
    } catch (err) {
      stats.errs.push("wikidata genres: " + (err.message || err));
    }
  }
  const gIds = [...new Set(Object.values(gOf).flat())];
  const gLabel = {};
  for (let i = 0; i < gIds.length; i += 50) {
    try {
      const j = await getJSON("https://www.wikidata.org/w/api.php?" + new URLSearchParams({ action: "wbgetentities", format: "json", props: "labels", languages: "en", ids: gIds.slice(i, i + 50).join("|") }));
      for (const [id, ent] of Object.entries(j.entities || {})) {
        // "drama film" → "Drama"; skip labels that are not genres ("film based on a novel", "independent film")
        const l = String(ent.labels?.en?.value || "").replace(/\s+(film|movie)$/i, "").trim();
        if (l && !/based on|independent|^(film|feature|short)$|television/i.test(l)) gLabel[id] = l.charAt(0).toUpperCase() + l.slice(1);
      }
    } catch (err) {
      stats.errs.push("wikidata genre labels: " + (err.message || err));
    }
  }
  for (const [t, ids] of Object.entries(gOf)) cache.films[t].g = [...new Set(ids.map((id) => gLabel[id]).filter(Boolean))].slice(0, 3);
  // IMDb id, Rotten Tomatoes score, trailer and money figures from Wikidata (asked again after 10 days)
  const noExt = titles.filter((t) => cache.films[t]?.qid && (!cache.films[t].xw || cache.films[t].xv !== 6 || now.getTime() - Date.parse(cache.films[t].xw) > refreshDays(cache.films[t], now) * DAY)).slice(0, 1500);
  const companyIds = new Map(); // P272 production companies, never P750 distributors
  const arIds = new Map(); // film → aspect-ratio item ids (labels fetched below)
  const relIds = new Map(); // film → [{ p: place item id, d }]
  const usesIds = new Map(); // film → equipment item ids (P2283)
  const money = (cl) => {
    const v = (cl || []).filter((c) => c.rank !== "deprecated").map((c) => c.mainsnak?.datavalue?.value).find((x) => x && x.amount);
    if (!v) return "";
    const sym = { Q4917: "$", Q4916: "€", Q25224: "£", Q8146: "¥", Q202040: "₩", Q39099: "CN¥", Q80524: "₹", Q259502: "A$", Q1104069: "CA$" }[String(v.unit || "").split("/").pop()];
    const n = Math.abs(Number(v.amount));
    if (!sym || !Number.isFinite(n) || !n) return "";
    return sym + (n >= 1e9 ? +(n / 1e9).toFixed(2) + " billion" : n >= 1e6 ? +(n / 1e6).toFixed(1) + " million" : n.toLocaleString("en-US"));
  };
  for (let i = 0; i < noExt.length; i += 50) {
    const batch = noExt.slice(i, i + 50);
    try {
      const j = await getJSON("https://www.wikidata.org/w/api.php?" + new URLSearchParams({ action: "wbgetentities", format: "json", props: "claims", ids: batch.map((t) => cache.films[t].qid).join("|") }));
      for (const t of batch) {
        const c = cache.films[t], cl = j.entities?.[c.qid]?.claims || {};
        const val = (p) => (cl[p] || []).filter((x) => x.rank !== "deprecated").sort((a, b) => (b.rank === "preferred") - (a.rank === "preferred")).map((x) => x.mainsnak?.datavalue?.value).filter(Boolean);
        c.im = val("P345").find((v) => /^tt\d{5,10}$/.test(v)) || "";
        // Rotten Tomatoes score (P444 "review score" by Q105584), the newest one
        const rts = (cl.P444 || []).filter((x) => x.rank !== "deprecated" && (x.qualifiers?.P447 || []).some((q) => q.datavalue?.value?.id === "Q105584"))
          .map((x) => ({ v: String(x.mainsnak?.datavalue?.value || ""), at: (x.qualifiers?.P585 || [])[0]?.datavalue?.value?.time || "" }))
          .filter((x) => /^\d{1,3}\s?%$/.test(x.v)).sort((a, b) => (b.at > a.at ? 1 : -1));
        c.rt = rts[0] ? rts[0].v.replace(/\s/g, "") : "";
        c.rtid = val("P1258").find((v) => /^m\/[\w-]+$/.test(v)) || "";
        c.yt = val("P1651").find((v) => /^[\w-]{11}$/.test(v)) || "";
        c.budW = money(cl.P2130); c.groW = money(cl.P2142);
        // Aspect ratio (P2061: items such as "2.39:1"), first release date (P577, the earliest, day precision)
        const ar = val("P2061").map((v) => v.id).filter(Boolean);
        if (ar.length) arIds.set(t, ar); else delete c.ar;
        const pubs = (cl.P577 || []).filter((x) => x.rank !== "deprecated" && x.mainsnak?.datavalue?.value?.precision >= 11)
          .map((x) => ({ d: String(x.mainsnak.datavalue.value.time).replace(/^\+/, "").slice(0, 10), p: (x.qualifiers?.P291 || [])[0]?.datavalue?.value?.id || "" }))
          .sort((a, b) => (a.d < b.d ? -1 : 1));
        if (pubs[0]) c.rel = pubs[0].d; else delete c.rel;
        // Release dates by country (P577 with "place of publication" P291): the earliest per country, labels below
        const byPlace = new Map();
        for (const x of pubs) if (x.p && !byPlace.has(x.p)) byPlace.set(x.p, x.d);
        if (byPlace.size) { relIds.set(t, [...byPlace].map(([p, d]) => ({ p, d }))); } else delete c.rels;
        // Equipment the film "uses" (P2283), kept only when the label names camera, lens or film-stock gear
        const uses = val("P2283").map((v) => v.id).filter(Boolean);
        if (uses.length) usesIds.set(t, uses); else delete c.kitW;
        const companies = val("P272").map(v => v.id).filter(Boolean);
        if (companies.length && !c.companies?.length) companyIds.set(t, companies);
        c.xw = iso(now); c.xv = 6;
      }
    } catch (err) {
      stats.errs.push("wikidata details: " + (err.message || err));
    }
  }
  const arAll = [...new Set([...[...arIds.values()].flat(), ...[...relIds.values()].flat().map((x) => x.p), ...[...usesIds.values()].flat(), ...[...companyIds.values()].flat()])];
  const arLabel = {};
  for (let i = 0; i < arAll.length; i += 50) {
    try {
      const j = await getJSON("https://www.wikidata.org/w/api.php?" + new URLSearchParams({ action: "wbgetentities", format: "json", props: "labels", languages: "en", ids: arAll.slice(i, i + 50).join("|") }));
      for (const [id, ent] of Object.entries(j.entities || {})) { const l = String(ent.labels?.en?.value || "").trim(); if (/^\d+(?:\.\d+)?\s*:\s*1$|^\d+:\d+$/.test(l)) arLabel[id] = l.replace(/\s+/g, ""); else if (l) arLabel[id] = l; }
    } catch (err) { stats.errs.push("wikidata aspect ratios: " + (err.message || err)); }
  }
  for (const [t, ids] of companyIds) {
    const names = [...new Set(ids.map(id => arLabel[id]).filter(Boolean))];
    if (names.length) cache.films[t].companies = names;
  }
  for (const [t, L] of relIds) { const r = L.map((x) => ({ c: arLabel[x.p] || "", d: x.d })).filter((x) => x.c && x.c.length < 40).slice(0, 8); if (r.length) cache.films[t].rels = r; else delete cache.films[t].rels; }
  for (const [t, ids] of usesIds) { const g = [...new Set(ids.map((id) => arLabel[id]).filter((l) => l && gearText(l).length))].slice(0, 6); if (g.length) cache.films[t].kitW = g; else delete cache.films[t].kitW; }
  for (const [t, ids] of arIds) { const l = [...new Set(ids.map((id) => arLabel[id]).filter((v) => v && /^\d+(?:\.\d+)?:\d+$/.test(v)))]; if (l.length) cache.films[t].ar = l.join(", "); else delete cache.films[t].ar; }
  // IMDb ratings from IMDb's own dataset (title.ratings.tsv.gz, refreshed daily by IMDb; personal and
  // non-commercial use): read once a day for the films with an IMDb id
  const imIds = new Map();
  for (const t of titles) { const c = cache.films[t]; if (c?.im) imIds.set(c.im, t); }
  if (imIds.size && (!cache.imdbAt || now.getTime() - Date.parse(cache.imdbAt) > 20 * 3600000)) {
    try {
      stats.req++;
      const r = await fetch("https://datasets.imdbws.com/title.ratings.tsv.gz", { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const txt = gunzipSync(Buffer.from(await r.arrayBuffer())).toString("utf8");
      let n = 0;
      for (const line of txt.split("\n")) {
        const tab = line.indexOf("\t");
        const t = tab > 0 && imIds.get(line.slice(0, tab));
        if (!t) continue;
        const [, avg, votes] = line.split("\t");
        cache.films[t].ir = +avg; cache.films[t].iv = +votes; n++;
      }
      cache.imdbAt = iso(now);
      log(`IMDb ratings: ${n} of ${imIds.size} films`);
    } catch (err) {
      stats.errs.push("imdb ratings: " + (err.message || err));
    }
  }
  // US theatrical, PVOD and SVOD dates from When To Stream (whentostream.com/wp-json/wp/v2/pages?slug=<slug>-<year>):
  // the film's year from its article title "(2025 film)", else the edition years; when the page names a director,
  // it must be the film's. Films with every date known are read again after 30 days, others after 7, missing after
  // 14. At most 80 requests and 40 s a run, two at a time.
  const yearsOf = new Map();
  for (const e of editions) for (const t of [...e.films.map((f) => f.wp), ...(e.cats || []).flatMap((c) => c.n.map((x) => x.wp))]) if (t) (yearsOf.get(t) || yearsOf.set(t, new Set()).get(t)).add(+e.year);
  for (const c of Object.values(cache.films)) { delete c.sow; delete c.sowAt; } // ShotOnWhat is no longer read
  const wtsDue = titles.filter((t) => {
    const c = cache.films[t];
    if (!c?.page) return false;
    const age = now.getTime() - Date.parse(c.wtsAt || 0);
    return !c.wtsAt || age > (!c.wts ? 14 : c.wts.svod && c.wts.pvod ? 30 : 7) * DAY;
  });
  let wReq = 0, wHit = 0, wFail = 0;
  const wEnd = Date.now() + 40000;
  const wStop = () => wReq >= 80 || Date.now() > wEnd || wFail >= 3;
  const wtsOne = async (t) => {
    const c = cache.films[t];
    const fy = +(/\((\d{4})\b[^)]*\)\s*$/.exec(c.page) || [])[1];
    const ys = [...new Set([fy, ...[...(yearsOf.get(t) || [])].flatMap((y) => [y, y - 1])].filter(Boolean))].slice(0, 3);
    const slug = wtsSlug(c.page);
    if (!slug) { c.wtsAt = iso(now); return; }
    for (const y of ys) {
      if (wStop()) return; // the rest next run (wtsAt not set)
      wReq++; stats.req++;
      let j;
      try { j = await getJSON("https://whentostream.com/wp-json/wp/v2/pages?" + new URLSearchParams({ slug: slug + "-" + y, _fields: "link,content" })); } catch (e) { wFail++; throw e; }
      const pg = Array.isArray(j) ? j[0] : null;
      if (!pg) continue;
      const d = parseWts(pg.content?.rendered || "");
      const dirs = (c.dir || []).map((n) => norm(n));
      if (d.dir && dirs.length && !dirs.some((n) => d.dir.includes(n))) continue; // another film of that name
      if (d.th || d.pvod || d.svod) { c.wts = { u: String(pg.link || "").replace(/^https:\/\/whentostream\.com\//, ""), th: d.th, pvod: d.pvod, svod: d.svod, on: d.svodOn }; wHit++; }
      c.wtsAt = iso(now);
      return;
    }
    if (!wStop()) { delete c.wts; c.wtsAt = iso(now); }
  };
  const wRes = await pool(wtsDue.slice(0, 60).map((t) => () => wtsOne(t)), 2);
  const wErr = wRes.filter((x) => !x.ok).length;
  if (wErr) stats.errs.push(`whentostream: ${wErr} pages failed`);
  log(`When To Stream: ${wReq} requests, ${wHit} films with dates${wErr ? ", " + wErr + " failed" : ""}, ${wtsDue.length} due`);
  // Drop cache entries no edition uses any more
  for (const t of Object.keys(cache.films)) if (!titles.includes(t)) delete cache.films[t];

  // Film details are keyed by article; qid and page are included for cross-festival entity deduplication.
  const filmInfo = {};
  for (const e of editions) for (const c of e.cats || []) for (const x of c.n) {
    const ci = x.wp ? cache.films[x.wp] : null;
    const ext = externalFor(x.t, x.wp, x);
    if (!ci && !Object.keys(ext).length) continue;
    if (ext.img && !x.img) x.img = ext.img;
    if (ext.dir?.length && !x.dir?.length) x.dir = ext.dir;
    if (ext.dop?.length && !x.dop?.length) x.dop = ext.dop;
    if (ext.g?.length && !x.g?.length) x.g = ext.g;
    for (const k of ["imdb", "ir", "iv", "rt", "mc"]) { const target = k === "imdb" ? "im" : k; if (!x[target] && ext[k]) x[target] = ext[k]; }
    if (ci && !ci.page) delete x.wp; // red link; retain independently verified metadata
    const v = {};
    if (ci?.qid) v.qid = ci.qid;
    if (ci?.page) v.page = ci.page;
    if (ci?.dop?.length || ext.dop?.length) v.dop = ci?.dop?.length ? ci.dop : ext.dop;
    if (ci?.dir?.length || ext.dir?.length) v.dir = ci?.dir?.length ? ci.dir : ext.dir;
    if (ci?.companies?.length || ext.companies?.length) v.companies = ci?.companies?.length ? ci.companies : ext.companies;
    if (ci?.g?.length || ext.g?.length) v.g = ci?.g?.length ? ci.g : ext.g;
    if (ci?.img || ext.img) v.img = ci?.img || ext.img;
    if (ci?.im || ext.imdb) v.im = ci?.im || ext.imdb;
    if (ci?.ir || ext.ir) v.ir = ci?.ir || ext.ir;
    if (ci?.iv || ext.iv) v.iv = ci?.iv || ext.iv;
    if (ci?.rt || ext.rt) v.rt = ci?.rt || ext.rt;
    if (ci?.mc || ext.mc) v.mc = ci?.mc || ext.mc;
    if (Object.keys(v).length) filmInfo[x.wp || x.t] = v;
  }
  // Ratings, money, camera and trailer for every film with an article, line-ups and categories alike
  for (const t of titles) {
    const ci = cache.films[t];
    if (!ci?.page) continue;
    const v = filmInfo[t] || (filmInfo[t] = {});
    const pressPage = pressPages.find((p) => p.title === t);
    const pressMeta = pressPage && pressDetails[pressPage.qid] || {};
    // Press-only films need the same metadata path as festival-line-up films.
    // The article cache is authoritative for its poster and infobox credits; Wikidata fills gaps.
    if (ci.companies?.length || pressMeta.companies?.length) v.companies = ci.companies?.length ? ci.companies : pressMeta.companies;
    if (!v.dir?.length && ci.dir?.length) v.dir = ci.dir;
    if (!v.dop?.length && ci.dop?.length) v.dop = ci.dop;
    if (!v.g?.length && ci.g?.length) v.g = ci.g;
    if (!v.img && ci.img) v.img = ci.img;
    if (!v.dir?.length && pressMeta.dir?.length) v.dir = pressMeta.dir;
    if (!v.dop?.length && pressMeta.dop?.length) v.dop = pressMeta.dop;
    if (!v.g?.length && pressMeta.g?.length) v.g = pressMeta.g;
    if (!v.img && pressMeta.img) v.img = pressMeta.img;
    if (ci.qid) v.qid = ci.qid;
    if (ci.page) v.page = ci.page;
    if (ci.im) v.im = ci.im;
    if (ci.ir) { v.ir = ci.ir; v.iv = ci.iv; }
    if (ci.rt) v.rt = ci.rt;
    if (ci.rtid) v.rtid = ci.rtid;
    if (ci.bud || ci.budW) v.bud = ci.bud || ci.budW;
    if (ci.gro || ci.groW) v.gro = ci.gro || ci.groW;
    if (ci.kit?.length) v.kit = ci.kit;
    if (ci.kitW?.length) v.kitW = ci.kitW;
    if (ci.wts) { v.wts = ci.wts.u; for (const k of ["th", "pvod", "svod", "on"]) if (ci.wts[k]) v[k] = ci.wts[k]; }
    if (ci.ar) v.ar = ci.ar;
    if (ci.rel) v.rel = ci.rel;
    if (ci.rels?.length) v.rels = ci.rels;
    if (ci.yt) v.yt = ci.yt;
    if (!Object.keys(v).length) delete filmInfo[t];
  }
  // Gear named in the cinematography press: stories of the archive's search index whose headline names the film
  // (in quotes, or its exact capitalised title of 2+ words) and that are about the image (a camera, lens or film
  // topic, a gear tag, or the film's DoP named). The gear terms come from the headline and snippet only, each
  // with the story it came from (kitP: [{g, id, s}]). Nothing is inferred from a film's other credits.
  try {
    const dir = path.join(ROOT, "data/feed/search");
    const months = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)) : [];
    const S = [];
    for (const f of months) { try { const L = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); if (Array.isArray(L)) for (const e of L) { const txt = (e.t || "") + " " + (e.te || "") + " " + (e.x || ""); if (gearText(txt, 1).length) S.push({ e, txt, hd: (e.t || "") + " " + (e.te || "") }); } } catch {} }
    const dopOf = {};
    for (const e of editions) for (const fm of e.films) if (fm.wp && fm.dop?.length) dopOf[fm.wp] = fm.dop;
    const shown = {};
    for (const e of editions) for (const fm of e.films) if (fm.wp && !shown[fm.wp]) shown[fm.wp] = fm.t || fm.wp;
    const IMAGE = /camera|lens|film-stock|digital-format|lighting|color/;
    let hits = 0;
    for (const [wp, title] of Object.entries(shown)) {
      const t = String(title).trim();
      if (t.length < 3) continue;
      const words = t.split(/\s+/).length;
      const esc = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const quoted = new RegExp("[‘'\"“]" + esc + "[’'\"”]");
      const exact = words >= 2 ? new RegExp("(^|[^\\p{L}])" + esc + "($|[^\\p{L}])", "u") : null;
      const dops = (dopOf[wp] || []).map((n) => norm(n));
      const out = [], seenG = new Set();
      for (const { e, txt, hd } of S) {
        if (!(quoted.test(hd) || (exact && exact.test(hd)))) continue;
        const about = (e.rt || []).some((k) => IMAGE.test(k)) || (e.tg || []).some((k) => /cam|lens|film|light|color/.test(k)) || (e.n || []).some((n) => dops.includes(norm(n)));
        if (!about) continue;
        for (const g of gearText(txt)) { const k = g.toLowerCase().replace(/[\s-]/g, ""); if ([...seenG].some((x) => x.includes(k) || k.includes(x))) continue; seenG.add(k); out.push({ g, id: e.id, s: e.s || "" }); }
        if (out.length >= 6) break;
      }
      if (out.length) { (filmInfo[wp] ||= {}).kitP = out.slice(0, 6); hits++; }
    }
    console.log("Gear from the press: " + hits + " films (" + S.length + " stories name gear)");
  } catch (err) { stats.errs.push("press gear: " + (err.message || err)); }
  for (const e of editions) {
    for (const fm of e.films) {
      const c = fm.wp ? cache.films[fm.wp] : null;
      const ext = externalFor(fm.t, fm.wp, fm);
      if (!fm.img && ext.img) fm.img = ext.img;
      if (!fm.dir?.length && ext.dir?.length) fm.dir = ext.dir;
      if (!fm.dop?.length && ext.dop?.length) fm.dop = ext.dop;
      if (!fm.g?.length && ext.g?.length) fm.g = ext.g;
      for (const k of ["imdb", "ir", "iv", "rt", "mc"]) { const target = k === "imdb" ? "im" : k; if (!fm[target] && ext[k]) fm[target] = ext[k]; }
      fm.dop = fm.dop?.length ? fm.dop : c?.dop || [];
      if (!fm.dir.length && c?.dir?.length) fm.dir = c.dir;
      if (c?.g?.length) fm.g = c.g; // genres
      if (c?.img) fm.img = c.img; // poster thumbnail (Wikipedia)
      if (c && !c.page) fm.wp = ""; // red link: no article to point to
      delete fm.hl;
      delete fm.bg;
      for (const k of ["sec", "note", "info", "o", "c"]) if (!fm[k]) delete fm[k];
    }
    for (const c of e.cine) {
      const fm = e.films.find((x) => key(x.t) === key(c.film));
      if (fm && !c.who && fm.dop.length) c.who = fm.dop.join(", ");
    }
    // Camera prizes: cinematography awards only (a cinematographers' society: every category)
    e.cine = e.cine.filter((c) => {
      if (c.soc) { delete c.soc; return true; }
      return /cinematograph|photograph|\bfrog\b|camera/i.test(c.a) && !NOT_CINE.test(c.a);
    });
    // Categories marked as camera prizes on the festival page follow the same rule
    for (const c of e.cats || []) if (c.cine && NOT_CINE.test(c.a)) delete c.cine;
    e.cats = dropPlaceholderNominees(e.cats);
  }

  // 5. Status and order: on now → coming up → most recently finished
  const t0 = now.getTime();
  for (const e of editions) {
    const s = Date.parse(e.start || ""), en = Date.parse(e.end || e.start || "");
    e.status = s && t0 < s ? "upcoming" : s && t0 <= en + DAY ? "now" : "past";
  }
  const rank = { now: 0, upcoming: 1, past: 2 };
  const when = (e) => Date.parse(e.end || e.start || 0) || 0;
  editions.sort((a, b) => rank[a.status] - rank[b.status] || (a.status === "upcoming" ? Date.parse(a.start) - Date.parse(b.start) : when(b) - when(a)));
  comingUp.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

  // 6. Upcoming festivals and awards ceremonies to track: FIAPF A-list and other influential festivals, and the
  // tier-1 awards (the awards-tier festivals above plus cfg.ceremonies, which have no line-ups here).
  // Dates, best first: official announcements and FIAPF's calendar (config dates), the edition's Wikipedia page or
  // Wikidata item (festivals only: for awards those give the eligibility period, not the ceremony). When the next
  // edition has none yet, it is estimated from the last known one, moved forward by 52 weeks per year (same
  // weekdays), and marked expected. A ceremony with no known date at all shows its tba note.
  const DAYS364 = 364 * DAY;
  const dstr = (ms) => new Date(ms).toISOString().slice(0, 10);
  // The verified-announcement merge adds editions that may not yet exist in the scraped calendar.
  let upcoming = [];
  const tracked = cfg.festivals.filter((x) => x.tier === "A" || x.tier === "major" || x.tier === "awards")
    .concat((cfg.ceremonies || []).map((c) => ({ ...c, tier: c.tier || "awards", ceremony: (c.tier || "awards") === "awards" })));
  for (const f of tracked) {
    const known = new Map(); // year → { start, end, src }
    const add = (y, start, end, src) => { if (y && start && !known.has(y)) known.set(y, { start, end: end || start, src }); };
    for (const [y, d] of Object.entries(f.dates || {})) add(+y, d[0], d[1], f.datesSrc?.[y] || "");
    // Awards: an edition's dates count only when they are the ceremony (at most 3 days); Wikidata often gives the
    // eligibility or nomination period instead
    const ok = (e) => f.tier !== "awards" || (e.start && Date.parse(e.end || e.start) - Date.parse(e.start) <= 3 * DAY);
    const ed = editions.find((e) => e.id === f.id);
    if (ed && ok(ed)) add(ed.year, ed.start, ed.end, ed.url);
    for (const c of comingUp.filter((c) => c.id === f.id && ok(c))) add(c.year, c.start, c.end, c.url);
    const site = f.site || (() => { const v = claims[f.qid]?.P856?.find((c) => c.rank !== "deprecated")?.mainsnak?.datavalue?.value; return typeof v === "string" && /^https?:\/\//.test(v) ? v : ""; })();
    const wpT = f.wpTitle || (!f.title ? f.wp : "") || "";
    const base = { id: f.id, name: f.name, short: f.short, country: f.country, tier: f.tier, kind: f.kind || undefined, media: f.media || undefined, indie: f.indie || undefined, focus: f.focus || undefined, ceremony: f.ceremony || f.tier === "awards" || undefined, site, wp: wpT ? wpUrl(wpT) : "" };
    if (!known.size) {
      if (f.tba) upcoming.push({ ...base, year: f.tba[0], dates: "tba", note: f.tba[1], noteSrc: f.tba[2] || "", status: "upcoming" });
      continue;
    }
    const years = [...known.keys()].sort((a, b) => a - b);
    // The first known edition that has not ended
    const nextY = years.find((y) => Date.parse(known.get(y).end) + DAY > t0);
    let e;
    if (nextY) {
      const k = known.get(nextY);
      e = { ...base, year: nextY, start: k.start, end: k.end, dates: "confirmed", src: k.src };
    } else {
      // Estimate from the last known edition
      const lastY = years[years.length - 1], k = known.get(lastY);
      let n = 1;
      while (Date.parse(k.end) + n * DAYS364 + DAY <= t0) n++;
      e = { ...base, year: lastY + n, start: dstr(Date.parse(k.start) + n * DAYS364), end: dstr(Date.parse(k.end) + n * DAYS364), dates: "expected", from: { year: lastY, start: k.start, end: k.end, src: k.src } };
    }
    const note = f.notes?.[e.year];
    if (note) {
      // Postponed or cancelled edition: the estimate means nothing, the note says what is known
      Object.assign(e, { note: note[0], noteSrc: note[1] || "", dates: "postponed" });
      delete e.start; delete e.end; delete e.from;
    }
    const lineup = editions.find((x) => x.id === f.id && x.year === e.year && x.films.length >= 3);
    if (lineup) e.lineup = lineup.films.length;
    const ep = !f.title ? null : [...exist.entries()].find(([t, v]) => v && titlesFor(f, e.year).includes(t));
    if (ep) e.page = wpUrl(ep[1].title);
    e.status = e.start && Date.parse(e.start) <= t0 ? "now" : "upcoming";
    upcoming.push(e);
  }
  upcoming.sort((a, b) => (a.start ? 0 : 1) - (b.start ? 0 : 1) || Date.parse(a.start || 0) - Date.parse(b.start || 0));

  // Verified announcements may arrive before Wikipedia has a usable edition page. Keep those entries separately
  // so a shortlist is not mistaken for a full line-up; if the scraper already has a camera category for the same
  // edition, its current nominee list takes precedence over the older manual announcement.
  // Optional TMDB/OMDb enrichment for all announced categories; cached for 30 days, never blocks a gather.
  cache.nominees ||= {};
  const nominationAnnouncements = await enrichAnnouncedNominees(nominationConfig.announcements || [], async (url, headers = {}) => {
    stats.req++;
    const response = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json", ...headers }, signal: AbortSignal.timeout(18000) });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json();
  }, { tmdbKey: tmdbAuth().key, tmdbToken: tmdbAuth().token, omdbKey: process.env.OMDB_API_KEY || "", cache: cache.nominees, today: iso(now) });
  let announced = buildAnnouncedEditions(nominationAnnouncements, cfg, now);
  announced = announced.filter((a) => {
    const scraped = editions.find((e) => e.id === a.id && Number(e.year) === Number(a.year));
    if (!scraped) return true;
    mergeAnnouncement(scraped, a); // per category; a shortlist never hides or relabels the nominees
    return false;
  });
  upcoming = mergeNominationData(upcoming, [...editions, ...announced]);

  const currentPressFilms = pressFilms.map((p) => ({ ...p, year: cache.films[p.wp]?.rel ? +cache.films[p.wp].rel.slice(0, 4) : 0 }))
    // Do not publish a character/related-page redirect or a decades-old catalogue title as a current trend.
    .filter((p) => norm(p.t) === norm(p.wp) && (!p.year || p.year >= Y - 2));
  const out = { updatedAt: iso(now), pressFilms: currentPressFilms, source: "Wikipedia (line-ups, awards, film infoboxes) + Wikidata (dates, credits, genres, ratings) + TMDB/OMDb (film posters, credits, genres, IMDb/RT ratings); FIAPF calendar and official announcements", festivals: editions, announced, filmInfo, upcoming, comingUp, missing, errs: stats.errs.slice(0, 20) };
  // Checked against the previous file first: a broken parse keeps the last good line-ups (see lib/validate-festivals.mjs)
  const prevOut = await readJSON(P("data", "festivals.json"), null);
  const checked = validateFestivals(out, prevOut, { missingIds: missing.map((m) => m.split(" ")[0]) });
  if (!checked.keptAll) {
    const rank2 = { now: 0, upcoming: 1, past: 2 };
    checked.data.festivals.sort((a, b) => rank2[a.status] - rank2[b.status] || (a.status === "upcoming" ? Date.parse(a.start) - Date.parse(b.start) : when(b) - when(a)));
  }
  await writePretty(P("data", "festivals.json"), checked.data);
  if (checked.warnings.length) {
    for (const w of checked.warnings) log("::warning::" + w);
    // …and in the Gather log on the site: the errors of the latest gather run
    const runsFile = P("data", "feed", "runs.json");
    const runs = await readJSON(runsFile, null);
    if (Array.isArray(runs) && runs.length) {
      const k = runs.reduce((b, r, i) => (Date.parse(r.at || 0) > Date.parse(runs[b].at || 0) ? i : b), 0);
      runs[k].errs = [...(runs[k].errs || []), ...checked.warnings].slice(-30);
      await writePretty(runsFile, runs);
    }
  }
  await writePretty(P("data", "festivals-cache.json"), cache);
  const films = editions.reduce((s, e) => s + e.films.length, 0);
  const withDop = editions.reduce((s, e) => s + e.films.filter((f) => f.dop.length).length, 0);
  const withG = editions.reduce((s, e) => s + e.films.filter((f) => f.g?.length).length, 0);
  const withImg = editions.reduce((s, e) => s + e.films.filter((f) => f.img).length, 0);
  log(`Festivals: ${editions.length} editions, ${announced.length} verified pre-announcements, ${films} films, DoP known for ${withDop}, genre for ${withG}, poster for ${withImg}, ${comingUp.length} coming up, ${stats.req} requests, ${stale.length} infobox lookups`);
  if (missing.length) log("  Not shown: " + missing.join(", "));
  if (stats.errs.length) log("  Errors: " + stats.errs.join("; "));
  for (const e of editions) {
    log(`  ${e.status.padEnd(8)} ${e.edition} (${e.start || "?"} to ${e.end || "?"}) · ${e.films.length} films · ${e.sections.join(" + ")} · won: ${e.films.filter((f) => f.won.length).length} · cine: ${e.cine.length} · site: ${e.site || "-"}`);
  }
  for (const e of comingUp) log(`  coming   ${e.edition} (${e.start} to ${e.end})`);
  for (const e of upcoming) log(`  next     ${e.short} ${e.year} (${e.start || "?"} to ${e.end || "?"}) · ${e.tier} · ${e.dates}${e.lineup ? " · line-up" : ""}${e.note ? " · " + e.note : ""}`);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--if-stale") && process.env.GITHUB_EVENT_NAME !== "workflow_dispatch") {
    const prev = await readJSON(P("data", "festivals.json"), null);
    const age = prev?.updatedAt ? Date.now() - Date.parse(prev.updatedAt) : Infinity;
    if (age < 6 * 3600000) {
      console.log(`Festivals: updated ${Math.round(age / 60000)} min ago, next refresh after 6 hours.`);
      process.exit(0);
    }
  }
  await refreshFestivals();
}
