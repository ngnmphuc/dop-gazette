#!/usr/bin/env node
// Award watch: cinematographers nominated for, or winning, a cinematography prize at a festival or awards that is
// under way join the watchlist automatically, and are searched first while it lasts (scripts/gather.mjs).
//   node scripts/award-watch.mjs [--root <dir>] [--now <ISO date>] [--dry-run]
// Reads data/festivals.json (camera prizes "cine" of each edition, dates from the edition or the upcoming list) and
// data/watchlist.json; writes data/watchlist.json when something changed and prints one JSON line:
//   {"changed":bool,"added":[names],"updated":[names],"active":n,"message":"…"}
// "Under way" (the award window): from 60 days before the first day (nominations are out; the press covers the
// nominees) to 30 days after the last day. Published nominations count up to 150 days ahead.
// Eligible editions of the past year also add names without prioritising them after the window.
// Each name gets one "aw" record per edition and prize: {e, n, a, film, won, from, to}. New names are added with
// src "award" and a note naming the prize; names already in the watchlist only get the "aw" record (nothing else of
// theirs changes). A name is matched exactly (accents, case and punctuation aside) against names and other spellings:
// two cinematographers with similar names are never merged. Eligible names stay tracked after the award window.
// Remove obsolete award links separately, preserving personal entries and other qualifying prizes.
// Nominations listing a whole crew (more than 4 people, e.g. reality television) are skipped: they do not name the
// cinematographer of a film.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { norm, slug, hash } from "./lib/util.mjs";
import { splitPeople } from "../js/people.js";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const ROOT = path.resolve(opt("--root") || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const NOW = opt("--now") ? Date.parse(opt("--now")) : Date.now();
const DRY = argv.includes("--dry-run");
const DAY = 864e5, BEFORE = 60, AFTER = 30, AHEAD = 150, YEAR = 365;
const FILE = path.join(ROOT, "data", "watchlist.json");
const day = (t) => new Date(t).toISOString().slice(0, 10);

const readJ = async (f) => JSON.parse(await fs.readFile(f, "utf8"));
const out = (o) => { console.log(JSON.stringify(o)); };

// Only reviewed event IDs and full category names qualify. Unknown formats
// stay in Festivals & Awards until the category can be reviewed.
const FEATURE_PRIZES = new Set([
  "oscars", "gopo", "bafta", "critics-choice", "spirit", "bifa", "efa", "cesar", "goya",
  "david", "deutscher-filmpreis", "aacta", "ariel", "platino", "csa", "apsa",
  "golden-horse", "blue-dragon", "hkfa", "japan-academy", "asian-film-awards",
  "nyfcc", "lafca", "nsfc", "san-sebastian", "venice", "berlin", "sundance",
  "camerimage", "bsc", "asc", "prix-afc",
]);
const SPECIAL_PRIZES = {
  efa: ["European Cinematographer"],
  "blue-dragon": ["Best Cinematography and Lighting"],
  "san-sebastian": ["Jury Prize for Best Cinematography"],
  camerimage: ["Golden Frog", "Silver Frog", "Bronze Frog", "Golden Frog – Main Competition", "TV Series Competition"],
  bsc: ["Cinematography in a Feature Film", "Best Cinematography in a Feature Film",
    "Cinematography in a Television Drama", "Best Cinematography in a Television Drama",
    "Cinematography in a Television Drama (UK)", "Cinematography in a Television Drama (International)",
    "Cinematography in a Television Drama (UK Terrestrial)", "Cinematography in a Television Drama (Streaming/International)", "Cinematography in a Television Drama (International/Streaming)"],
  asc: ["Theatrical Feature Film", "Feature Film", "Spotlight Award",
    "Episode of a Half-Hour Series", "Episode of a One-Hour Regular Series",
    "Episode of a One-Hour Series", "Limited or Anthology Series or Motion Picture Made for Television"],
  "prix-afc": ["Best Cinematography – Feature Film", "Best Cinematography of a Series",
    "Best French Cinematographer’s Debut (1st or 2nd Feature Film)"],
  "bafta-tv-craft": ["Best Photography and Lighting: Fiction", "Photography and Lighting: Fiction"],
  "creative-emmys": ["Outstanding Cinematography for a Series (Half-Hour)",
    "Outstanding Cinematography for a Series (One Hour)",
    "Outstanding Cinematography for a Limited or Anthology Series or Movie"],
  aacta: ["Best Cinematography in Television", "Best Cinematography in Film"],
  platino: ["Best Cinematography for a Miniseries or TV series"],
  csa: ["Photography in a comedy series", "Photography in a drama program or series"],
};
const TV_CAT = /series|television|\btv\b|episode|limited|telefilm/i;
// Some broad television categories include factual programmes. Check the
// production as well as the category, including on older watchlist records.
function eligible(id, category, stage, film, format = "") {
  if (/short|student|graduate|documentar|unscripted|reality|non.fiction|music video|commercial/i.test(format)) return false;
  if (id === "aacta" && /^the jury\s*:?\s*skeleton in the garden\b/i.test(String(film || "").trim())) return false;
  // Older edition pages have no stage. They list nominees and winners in cine.
  if (stage && !/^(?:nominees?|nominations?|nominated|winner-only|winners?|won)$/i.test(stage)) return false;
  const label = norm(category || "").replace(/\s+[-—]\s+/g, " – ");
  if (!label || /\b(?:short\w*|student\w*|\w*graduate\w*|scholarship)\b/.test(label)) return false;
  if (FEATURE_PRIZES.has(id) && label === "best cinematography") return true;
  return Object.hasOwn(SPECIAL_PRIZES, id) && SPECIAL_PRIZES[id].some((a) => norm(a) === label);
}

// The names of a nomination, each on its own (js/people.js); a list longer than max is a crew, not a cinematographer
function namesOf(who, max) {
  const L = splitPeople(who).filter((n) => n.length >= 4 || /[\u3040-\u9fff\uac00-\ud7af]/.test(n));
  return L.length > max ? [] : L;
}

function awardNote(aw) {
  const last = aw.slice().sort((a, b) => (a.to < b.to ? 1 : -1))[0];
  return (last.won ? "Won" : "Nominated") + ": " + last.n + " · " + last.a + (last.film ? " (" + last.film + ")" : "");
}

async function main() {
  let fest, wl;
  try { fest = await readJ(path.join(ROOT, "data", "festivals.json")); } catch { return out({ changed: false, added: [], updated: [], active: 0, message: "no festivals.json: nothing to do" }); }
  try { wl = await readJ(FILE); } catch { return out({ changed: false, added: [], updated: [], active: 0, message: "no watchlist.json: nothing to do" }); }
  if (!Array.isArray(wl.names)) return out({ changed: false, added: [], updated: [], active: 0, message: "watchlist.json has no names list" });

  // Dates of each edition: its own, else the upcoming list's (an awards whose page has no date yet)
  const upDates = {};
  for (const u of fest.upcoming || []) if (u.start) upDates[u.id + "-" + u.year] = { start: u.start, end: u.end || u.start };
  const records = []; // {name, rec}
  const seenEd = new Set();
  for (const e of [...(fest.festivals || []), ...(fest.announced || [])]) {
    const key = e.id + "-" + e.year;
    if (seenEd.has(key)) continue; seenEd.add(key);
    const d = e.start ? { start: e.start, end: e.end || e.start } : upDates[key];
    if (!d) continue;
    const start = Date.parse(d.start + "T00:00:00Z"), to = Date.parse(d.end + "T23:59:59Z") + AFTER * DAY;
    if (start - NOW > AHEAD * DAY || NOW - to > (YEAR - AFTER) * DAY) continue;
    const from = Math.min(start - BEFORE * DAY, Math.floor(NOW / DAY) * DAY), under = NOW <= to;
    for (const c of e.cine || []) {
      if (!c || !eligible(e.id, c.a, c.stage || e.stage || e.nominationStage, c.film,
        [c.format, c.type, c.genre, c.medium, c.section, c.media, c.filmType, e.media, c.isShort && "short", c.student && "student"].filter(Boolean).join(" "))) continue;
      const tv = e.media === "TV" || TV_CAT.test(c.a);
      for (const name of namesOf(c.who, tv ? 8 : 4)) {
        records.push({ name, rec: { e: key, n: (e.short || e.name) + " " + e.year, a: c.a || "Cinematography", film: c.film || undefined, won: !!c.winner, from: day(under ? from : start - BEFORE * DAY), to: day(to) } });
      }
    }
  }

  // Legacy records omitted stage. The Oscars 2027 shortlist was imported
  // before nominations. Reconcile only those records while still shortlisted.
  const shortlisted = new Set([...(fest.festivals || []), ...(fest.announced || [])]
    .filter(e => e.nominationStage === "shortlist" || e.cine?.some(c => c.stage === "shortlist"))
    .map(e => e.id + "-" + e.year));
  const removed = [], updated = new Set();
  wl.names = wl.names.filter(w => {
    if (w.src !== "award" || !w.aw?.length) return true;
    const valid = w.aw.filter(r => eligible(r.e.replace(/-\d{4}$/, ""), r.a, r.stage, r.film)
      && (!shortlisted.has(r.e) || r.won || records.some(({ name, rec }) =>
        rec.e === r.e && rec.a === r.a && rec.film === r.film && norm(name) === norm(w.name))));
    if (valid.length === w.aw.length) return true;
    if (!valid.length && w.src === "award" && !w.fav && !w.hints?.length && /^(Won|Nominated): /.test(w.note)) {
      removed.push(w.name);
      return false;
    }
    if (valid.length) w.aw = valid;
    else delete w.aw;
    if (w.src === "award" && /^(Won|Nominated): /.test(w.note)) {
      w.note = valid.length ? awardNote(valid) : "";
    }
    updated.add(w.name);
    return true;
  });

  const byKey = new Map();
  const keyOf = (s) => norm(String(s).replace(/^[a-z]{2}(-[A-Za-z]{2})?:/, ""));
  for (const w of wl.names) {
    byKey.set(keyOf(w.name), w);
    for (const h of w.hints || []) if (!byKey.has(keyOf(h))) byKey.set(keyOf(h), w);
  }
  const added = [];
  const today = day(NOW);
  for (const { name, rec } of records) {
    let w = byKey.get(keyOf(name));
    if (w?.src === "instagram") continue; // User imports are read-only for this job.
    if (!w) {
      const id0 = slug(name) || "dop-" + hash(name, 8);
      const id = wl.names.some((x) => x.id === id0) ? id0 + "-" + hash(name, 4) : id0;
      w = { hints: [], id, name, note: "", src: "award", added: today, aw: [] };
      wl.names.push(w);
      byKey.set(keyOf(name), w);
      added.push(name);
    }
    const aw = (w.aw ||= []);
    const same = aw.find((x) => x.e === rec.e && x.a === rec.a && (x.film || "") === (rec.film || ""));
    if (!same) { aw.push(rec); if (!added.includes(w.name)) updated.add(w.name); }
    else if ((rec.from = same.from < rec.from ? same.from : rec.from), same.won !== rec.won || same.from !== rec.from || same.to !== rec.to || same.n !== rec.n) { Object.assign(same, rec); if (!added.includes(w.name)) updated.add(w.name); }
    // The note of a name added by this script says why it is tracked (newest prize first)
    if (w.src === "award") {
      const note = awardNote(aw);
      if (w.note !== note) { w.note = note; if (!added.includes(w.name)) updated.add(w.name); }
    }
  }
  const active = wl.names.filter((w) => (w.aw || []).some((r) => Date.parse(r.from) <= NOW && NOW <= Date.parse(r.to + "T23:59:59Z"))).length;
  const changed = removed.length > 0 || added.length > 0 || updated.size > 0;
  if (changed && !DRY) {
    wl.names.sort((a, b) => a.id.localeCompare(b.id));
    const { names, ...head } = wl;
    await fs.writeFile(FILE, JSON.stringify(head).slice(0, -1) + ',"names":[\n' + names.map((n) => JSON.stringify(n)).join(",\n") + "\n]}\n");
  }
  out({ changed, added, removed, updated: [...updated], active, message: changed ? `Watchlist: ${added.length} cinematographers added from award nominations, ${removed.length} removed${updated.size ? ", " + updated.size + " updated" : ""}` : "no change" });
}
main().catch((e) => { console.error("award-watch: " + (e.message || e)); process.exit(1); });
