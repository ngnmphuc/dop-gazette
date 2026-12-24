#!/usr/bin/env node
// Award watch: cinematographers nominated for, or winning, a cinematography prize at a festival or awards that is
// under way join the watchlist automatically, and are searched first while it lasts (scripts/gather.mjs).
//   node scripts/award-watch.mjs [--root <dir>] [--now <ISO date>] [--dry-run]
// Reads data/festivals.json (camera prizes "cine" of each edition, dates from the edition or the upcoming list) and
// data/watchlist.json; writes data/watchlist.json when something changed and prints one JSON line:
//   {"changed":bool,"added":[names],"updated":[names],"active":n,"message":"…"}
// "Under way" (the award window): from 60 days before the first day (nominations are out; the press covers the
// nominees) to 30 days after the last day; an awards that has already named its nominees or shortlist counts from the
// day they are known, up to 150 days ahead. Editions of the past year that are over add their nominees too (24 Dec
// 2026: every cinematographer named for a cinematography prize is followed), without searching them first. Editions
// with no camera-prize nominee yet or no dates are skipped.
// Each name gets one "aw" record per edition and prize: {e, n, a, film, won, from, to}. New names are added with
// src "award" and a note naming the prize; names already in the watchlist only get the "aw" record (nothing else of
// theirs changes). A name is matched exactly (accents, case and punctuation aside) against names and other spellings:
// two cinematographers with similar names are never merged. Names are never removed: once added, a cinematographer
// stays tracked; the window only decides when they are searched first.
// Nominations listing a whole crew (more than 4 people, e.g. reality television) are skipped: they do not name the
// cinematographer of a film.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { norm, slug, hash } from "./lib/util.mjs";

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

// Prize names that are not about cinematography (the site's camera-prize filter, js/festivals.js NOT_CAM)
const TV_CAT = /series|television|\btv\b|episode|miniseries|limited|telefilm|music video|commercial|programme/i;
const NOT_CAM = /artistic contribution|cam[eé]ra d.or|lifetime|honorary|career achievement|president'?s award|board of governors/i;

// "Name", "A and B", "A, B", "\"Episode\" Name (Network)", "Name, : \"Title\"" → individual names
function namesOf(who) {
  let s = String(who || "").replace(/[\u200b-\u200f\ufeff]/g, "")
    .replace(/"[^"]*"|“[^”]*”/g, " ")     // episode or film titles in quotes
    .replace(/\([^)]*\)/g, " ")          // (Network), (ASC)
    .replace(/\bEpisode\s+\d+.*$/i, " ") // "Name Episode 5: Ice Melts"
    .replace(/,?\s*:.*$/, " ")           // ", : "Title""
    .replace(/,?\s*\b(?:ASC|BSC|AFC|CSC|AEC|FSF|ISC|ACS|SOC|AIC|BVK|PSC|HFC|ACO|NSC|DFF|SBC|SASC|HKSC|JSC|KSC|AMC|ABC|ADF|GBCT|ACC|ICSC|SCF|RSC|ACK|DAFB)\b\.?/g, " ") // society letters
    .replace(/\s+for\s*$/i, " ")
    .replace(/\s+/g, " ").trim();
  if (!s) return [];
  const parts = s.split(/\s*(?:,|;|\/|&|\band\b|\by\b|\bet\b|\bund\b)\s*/i).map((x) => x.trim()).filter(Boolean);
  if (parts.length > 4) return []; // a crew list, not a cinematographer
  return parts.filter((n) => {
    if (n.length < 4 || n.length > 50 || /\d|@|https?:|not listed|tba|various/i.test(n)) return false;
    const w = n.split(/\s+/);
    if (w.length < 2 || w.length > 5) return /[぀-鿿가-힯]/.test(n) && n.length >= 2; // CJK names have no spaces
    return /^\p{Lu}/u.test(n);
  });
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
      if (!c || NOT_CAM.test(c.a || "")) continue;
      // television prizes: only while they are under way, as before
      if ((e.media === "TV" || TV_CAT.test(c.a || "")) && !(under && NOW >= start - BEFORE * DAY)) continue;
      for (const name of namesOf(c.who)) {
        records.push({ name, rec: { e: key, n: (e.short || e.name) + " " + e.year, a: c.a || "Cinematography", film: c.film || undefined, won: !!c.winner, from: day(under ? from : start - BEFORE * DAY), to: day(to) } });
      }
    }
  }

  const byKey = new Map();
  const keyOf = (s) => norm(String(s).replace(/^[a-z]{2}(-[A-Za-z]{2})?:/, ""));
  for (const w of wl.names) {
    byKey.set(keyOf(w.name), w);
    for (const h of w.hints || []) if (!byKey.has(keyOf(h))) byKey.set(keyOf(h), w);
  }
  const added = [], updated = new Set();
  const today = day(NOW);
  for (const { name, rec } of records) {
    let w = byKey.get(keyOf(name));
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
      const last = aw.slice().sort((a, b) => (a.to < b.to ? 1 : -1))[0];
      const note = (last.won ? "Won" : "Nominated") + ": " + last.n + " · " + last.a + (last.film ? " (" + last.film + ")" : "");
      if (w.note !== note) { w.note = note; if (!added.includes(w.name)) updated.add(w.name); }
    }
  }
  const active = wl.names.filter((w) => (w.aw || []).some((r) => Date.parse(r.from) <= NOW && NOW <= Date.parse(r.to + "T23:59:59Z"))).length;
  const changed = added.length > 0 || updated.size > 0;
  if (changed && !DRY) {
    wl.names.sort((a, b) => a.id.localeCompare(b.id));
    const { names, ...head } = wl;
    await fs.writeFile(FILE, JSON.stringify(head).slice(0, -1) + ',"names":[\n' + names.map((n) => JSON.stringify(n)).join(",\n") + "\n]}\n");
  }
  out({ changed, added, updated: [...updated], active, message: changed ? `Watchlist: ${added.length} cinematographers added from award nominations${updated.size ? ", " + updated.size + " updated" : ""}` : "no change" });
}
main().catch((e) => { console.error("award-watch: " + (e.message || e)); process.exit(1); });
