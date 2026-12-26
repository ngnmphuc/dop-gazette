#!/usr/bin/env node
// BAFTA Film Awards longlist → config/festival-nominations.json, without anyone at the keyboard
// (.github/workflows/update-bafta-longlist.yml, every January).
//   node scripts/award-longlist.mjs [--year 2027] [--dry-run] [--urls "https://… https://…"]
// bafta.org and British Cinematographer refuse GitHub's servers (403) and are left alone. The list is read from trade
// articles that answer, and a category is only stored when two different outlets print exactly the same films.
// A longlist is stored with stage "shortlist": films still in the running, never counted as nominations.
// Prints a report; writes state=done|already|waiting|problem to $GITHUB_OUTPUT and the report to longlist-report.md.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJSON, hostOf } from "./lib/util.mjs";
import { parseFeed, bingTarget } from "./lib/feed.mjs";
import { parseLonglist, agree, creditsIndex } from "./lib/longlist.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] || "" : ""; };
const DRY = process.argv.includes("--dry-run"), NOW = new Date();
const YEAR = Number(arg("--year")) || NOW.getUTCFullYear();
const FILE = path.join(ROOT, "config", "festival-nominations.json");
const UA = "Mozilla/5.0 (compatible; DoPGazette/1.0; +https://github.com/ngnmphuc/dop-gazette)";
// Outlets that name the longlists in full, best first (the first one gives the spelling)
const TRUST = ["thewrap.com", "variety.com", "deadline.com", "hollywoodreporter.com", "indiewire.com", "screendaily.com", "awardsdaily.com", "awardswatch.com", "goldderby.com", "nextbestpicture.com", "broadwayworld.com", "ibc.org", "televisual.com", "eyeforfilm.co.uk"];
const siteOf = (u) => { const h = hostOf(u).replace(/^www\./, ""); return TRUST.find((t) => h === t || h.endsWith("." + t)) || ""; };
const isIt = (t) => /bafta/i.test(t) && /long[\s-]?list/i.test(t) && !/\bgames?\b|television|\btv\b|craft awards/i.test(t);

async function get(u) {
  try {
    const r = await fetch(u, { headers: { "user-agent": UA, accept: "text/html,application/json,application/rss+xml,*/*" }, signal: AbortSignal.timeout(20000) });
    return { ok: r.ok, status: r.status, body: r.ok ? await r.text() : "", url: r.url || u };
  } catch (e) { return { ok: false, status: e.name, body: "", url: u }; }
}

async function candidates() {
  const list = [], add = (u, t, from) => { if (u && siteOf(u) && isIt(t) && !list.some((x) => x.u === u)) list.push({ u, t, from }); };
  for (const u of arg("--urls").split(/[\s,;]+/).filter((x) => /^https:\/\//.test(x))) if (siteOf(u) && !list.some((x) => x.u === u)) list.push({ u, t: "given by hand", from: "input" });
  // Stories the site has gathered already
  for (const f of ["data/feed/latest.json", "data/film/latest.json"]) { const d = await readJSON(path.join(ROOT, f), []); for (const x of Array.isArray(d) ? d : d.items || []) add(x.u, x.t, "gather"); }
  // TheWrap and AwardsWatch refuse this search (403): their stories come with the feeds the site reads
  for (const s of ["www.awardsdaily.com"]) {
    const r = await get(`https://${s}/wp-json/wp/v2/posts?search=bafta+longlist&per_page=20&after=${YEAR - 1}-12-28T00:00:00&before=${YEAR}-02-15T00:00:00&_fields=link,title`);
    try { for (const p of JSON.parse(r.body)) add(p.link, p.title?.rendered || "", s); } catch { log.push(`- search on ${s}: no answer (${r.status})`); }
  }
  for (const q of [`BAFTA film awards longlist ${YEAR}`, `BAFTA longlists ${YEAR} cinematography full list`]) {
    const r = await get("https://www.bing.com/news/search?format=rss&q=" + encodeURIComponent(q));
    try { for (const it of parseFeed(r.body).items || []) add(bingTarget(it.link) || it.link, it.title, "news search"); } catch { log.push(`- news search: no answer (${r.status})`); }
  }
  return list.sort((a, b) => TRUST.indexOf(siteOf(a.u)) - TRUST.indexOf(siteOf(b.u))).slice(0, 14);
}

const log = [];
async function finish(state) {
  const text = `BAFTA Film Awards ${YEAR} longlist: **${state}**\n\n${log.join("\n")}\n`;
  console.log(text);
  await fs.writeFile(path.join(ROOT, "longlist-report.md"), text);
  if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, `state=${state}\nyear=${YEAR}\n`);
}

async function main() {
  const conf = JSON.parse(await fs.readFile(FILE, "utf8"));
  if (!DRY && conf.announcements.some((a) => a.id === "bafta" && a.year === YEAR)) { log.push("The list is in config/festival-nominations.json."); return finish("already"); }
  const pages = [], dates = [];
  for (const c of await candidates()) {
    const r = await get(c.u);
    if (!r.ok) { log.push(`- ${c.u}: not readable (${r.status})`); continue; }
    // The article must be from this season: last year's longlist is still online
    const at = (/(?:article:published_time"\s+content|"datePublished"\s*:)\s*=?\s*"([^"]+)"/.exec(r.body) || [])[1] || "";
    const d = at ? new Date(at) : null;
    if (d && !isNaN(d) ? d < new Date(Date.UTC(YEAR - 1, 11, 28)) || d > new Date(Date.UTC(YEAR, 1, 15)) : !new RegExp("\\b" + YEAR).test(c.t + " " + c.u)) { log.push(`- ${c.u}: another season (${at || "no date"})`); continue; }
    const lists = parseLonglist(r.body), n = Object.keys(lists).length;
    log.push(`- ${c.u}: ${n} categories, cinematography ${lists.Cinematography ? lists.Cinematography.length + " films" : "not listed"}`);
    if (n) { pages.push({ site: siteOf(c.u), url: c.u, lists }); if (d && !isNaN(d)) dates.push(d); }
  }
  const { categories, split, single } = agree(pages);
  const camera = categories.find((c) => c.camera);
  for (const [k, v] of Object.entries(split)) log.push(`- outlets disagree on ${k}: ${v.map((x) => x.site + (x.only.length ? " alone has " + x.only.join(" / ") : "")).join("; ")}`);
  if (single.length) log.push(`- in one outlet only: ${single.join(", ")}`);
  if (!camera) {
    const old = dates.length && NOW - Math.min(...dates) > 24 * 36e5;
    log.push("", "The cinematography longlist was not found word for word in two outlets: nothing was stored.");
    return finish(old || NOW >= new Date(Date.UTC(YEAR, 0, 14)) ? "problem" : "waiting");
  }
  const fest = await readJSON(path.join(ROOT, "data", "festivals.json"), {});
  const dop = creditsIndex(fest.filmInfo, conf.announcements, YEAR);
  const out = categories.map(({ sites, ...c }) => ({ ...c, name: c.camera ? "Best Cinematography" : c.name, nominees: c.nominees.map((n) => {
    if (!c.camera) return n;
    const who = dop(n.film); return who ? { film: n.film, cinematographer: who } : { film: n.film };
  }) }));
  const used = pages.filter((p) => p.lists.Cinematography && camera.sites.includes(p.site));
  const announcedAt = dates.length ? new Date(Math.min(...dates)).toISOString().slice(0, 10) : NOW.toISOString().slice(0, 10);
  conf.announcements.push({ id: "bafta", year: YEAR, edition: `${YEAR} EE BAFTA Film Awards`, stage: "shortlist", announcedAt, source: used[0].url, checkedAgainst: used.slice(1).map((p) => p.url), categories: out });
  log.push("", `Stored: ${out.length} categories, announced ${announcedAt}.`, "", ...out[0].nominees.map((n) => `- ${n.film}: ${n.cinematographer || "cinematographer not known to the site yet"}`));
  if (!DRY) await fs.writeFile(FILE, JSON.stringify(conf, null, 2) + "\n");
  return finish("done");
}
await main();
