#!/usr/bin/env node
// Weekly reading list for the Techniques tab: films it does not have yet, with the interviews and videos the site has
// already found on them. No AI: titles are matched, nothing is read or summed up. Writes techniques-ideas.md.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJSON, norm } from "./lib/util.mjs";
import { filmOf, bareTitle } from "../js/wordfilm.js";
import { isNoise } from "../js/techcore.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), J = (f, d) => readJSON(path.join(ROOT, f), d);
const [tech, wl, fest, words, prof, feed] = await Promise.all([J("data/techniques.json", null), J("data/watchlist.json", null), J("data/festivals.json", {}), J("data/dop-words.json", {}), J("data/dop-profiles.json", {}), J("data/feed/latest.json", [])]);
if (!tech || !wl) { console.error("techniques.json or watchlist.json is missing"); process.exit(1); }
const YEAR = new Date().getUTCFullYear(), have = new Set(tech.films.map((f) => norm(f.t))), dops = new Map(wl.names.map((w) => [norm(w.name), w]));
const stories = Array.isArray(feed) ? feed : feed.items || [];
// Reading on a film: the archive of its cinematographer, then this week's stories that name both
function reading(title, w) {
  const L = [], seen = new Set(), films = [[title, 0]], add = (x) => { if (/^https:\/\/(?!news\.google\.)\S{1,300}$/.test(x.u || "") && !seen.has(norm(x.t)) && !isNoise(x.t)) { seen.add(norm(x.t)); L.push(x); } };
  for (const x of words.people?.[w.id]?.w || []) if (filmOf(x.t, films, w.name)) add(x);
  for (const x of stories) if (((x.n || []).includes(w.name) || norm(x.t).includes(norm(w.name))) && filmOf(x.t, films, w.name)) add(x);
  return L;
}
const season = new Map();
for (const e of [...(fest.festivals || []), ...(fest.announced || [])]) if (e.year >= YEAR && e.media !== "TV" && (!e.start || Date.parse(e.start) > Date.now() - 120 * 864e5)) for (const c of e.cine || []) {
  const t = bareTitle(c.film || ""), w = dops.get(norm(c.who || "")); if (!t || !w || have.has(norm(t))) continue;
  const s = season.get(norm(t)) || { t, w, ev: new Set() }; s.ev.add((e.short || e.name) + " " + e.year); season.set(norm(t), s);
}
const now = [...season.values()].map((s) => ({ ...s, read: reading(s.t, s.w) })).sort((a, b) => !!b.read.length - !!a.read.length || b.ev.size - a.ev.size || b.read.length - a.read.length).slice(0, 6);
// Earlier films: cinematographers with no film in the tab first, then the films with the most to read
const done = new Set(tech.films.map((f) => norm(f.dop))), old = [];
for (const w of wl.names) {
  let best = null;
  for (const [t0, y] of prof.profiles?.[w.id]?.f || []) {
    const t = bareTitle(t0); if (!t || y >= YEAR || have.has(norm(t)) || season.has(norm(t))) continue;
    const read = reading(t, w); if (read.length > 1 && (!best || read.length > best.read.length)) best = { t, y, w, read };
  }
  if (best) old.push(best);
}
// Another six every week: the list moves on by itself instead of repeating what was passed over
old.sort((a, b) => done.has(norm(a.w.name)) - done.has(norm(b.w.name)) || b.read.length - a.read.length);
const week = Math.floor(Date.now() / 6048e5), pool = old.slice(0, 36), from = pool.length ? (week * 6) % pool.length : 0;
const older = [...pool.slice(from), ...pool.slice(0, from)].slice(0, 6);
const thin = tech.films.filter((f) => f.k.length < 5).map((f) => `${f.t} (${f.k.length})`);
const safe = (s) => String(s || "").replace(/[\[\]<>`*_|\\]/g, " ").replace(/@/g, "@\u200b").replace(/#(?=\d)/g, "#\u200b").replace(/\s+/g, " ").trim();
const block = (f, note) => `### ${safe(f.t)}${note}\n${safe(f.w.name)}\n\n` + (f.read.length ? f.read.slice(0, 6).map((x) => `- [${safe(x.t)}](${x.u.replace(/[()\s]/g, encodeURIComponent)}) · ${safe(x.s)}`).join("\n") : "- nothing found yet") + "\n";
const md = [`The Techniques tab has ${tech.films.length} films and ${tech.films.reduce((n, f) => n + f.k.length, 0)} techniques. These films are not in it yet.`,
  `**[Write a card](https://github.com/${process.env.GITHUB_REPOSITORY || "ngnmphuc/dop-gazette"}/issues/new?template=add-technique.yml)**: fill in the form and the page updates itself.`,
  "## This season", ...now.map((f) => block(f, " · " + safe([...f.ev].join(", ")))), "## Earlier work", ...older.map((f) => block(f, ` (${f.y})`)),
  ...(thin.length ? ["## Fewer than five techniques", thin.map(safe).join(", ")] : [])].join("\n\n");
await fs.writeFile(path.join(ROOT, "techniques-ideas.md"), md + "\n");
console.log(md);
