// Awards alerts test (CI): node tests/test-alerts.mjs
// scripts/lib/alerts.mjs: which headlines announce nominations, line-ups and winners for any body of
// config/festivals.json (predictions, features and other bodies left out), the ceremony window for winners, one alert
// per burst of coverage (next year's announcement is a new alert), and the gatherer's searches near closing days.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bodiesOf, phaseOf, buildAlerts, alertQueries, RECENT_H } from "../scripts/lib/alerts.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fails = [];
const check = (ok, msg) => { console.log((ok ? "  ok   " : "  FAIL ") + msg); if (!ok) fails.push(msg); };
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config/festivals.json"), "utf8"));
const fest = { festivals: [{ id: "golden-globes", start: "2027-01-10", end: "2027-01-10" }, { id: "camerimage", start: "2026-11-14", end: "2026-11-21" }], upcoming: [{ id: "oscars", start: "2027-03-14", end: "2027-03-14", dates: "confirmed" }] };
const bodies = bodiesOf(cfg, fest, { events: [] });
const B = (id) => bodies.find((b) => b.id === id);
check(bodies.length >= 50 && B("asc") && B("bsc") && B("camerimage"), `every festival and awards body of config/festivals.json (${bodies.length})`);

const yes = [
  ["golden-globes", "Golden Globe Nominations 2027: Full List", "nominations"],
  ["golden-globes", "'The Odyssey' Leads Golden Globes Nominations", "nominations"],
  ["oscars", "Oscars Shortlists Revealed in 12 Categories", "shortlist"],
  ["bafta", "BAFTA Longlist 2027: Cinematography", "longlist"],
  ["asc", "ASC Unveils Feature Film Nominees", "nominations"],
  ["asc", "ASC Awards Winners: Complete List", "winners"],
  ["bsc", "BSC Awards 2027 nominations announced", "nominations"],
  ["camerimage", "Łukasz Żal Wins Golden Frog at Camerimage", "winners"],
  ["cannes", "Cannes Film Festival unveils 2027 competition line-up", "lineup"],
  ["critics-choice", "2027 Critics Choice Nominations Revealed: 'The Odyssey' Leads Film Nods With 19", "nominations"],
  ["spirit", "2027 Film Independent Spirit Awards: Cinematography Nominees", "nominations"],
  ["gotham", "Gotham Awards Winners 2026: Complete List", "winners"],
];
for (const [id, t, ph] of yes) check(phaseOf(B(id), t) === ph, `${id} ${ph}: "${t}" (${phaseOf(B(id), t) || "none"})`);
const no = [
  ["oscars", "As Oscar Shortlist Voting Looms, the Academy Music Branch Digs In"],
  ["bafta", "The 2027 BAFTA Games Awards longlist will be revealed on Tuesday"],
  ["golden-globes", "Golden Globe Nominations Predictions: Who Will Make the Cut"],
  ["oscars", "Oscar-winning cinematographer joins new Villeneuve film"],
  ["oscars", "How Roger Deakins won his first Oscar, years ago"],
  ["golden-globes", "Golden Globe nominee to star in thriller"],
  ["tokyo", "Tokyo winners of the city's best ramen"],
  ["oscars", "Oscars 2027: when are the nominations announced?"],
];
for (const [id, t] of no) check(!phaseOf(B(id), t), `not an announcement: "${t}"`);

const H = 36e5, now = Date.parse("2026-12-08T12:00:00Z");
const st = (id, t, hoursAgo, extra = {}) => ({ id, t, s: "Outlet " + id, p: new Date(now - hoursAgo * H).toISOString(), at: new Date(now - hoursAgo * H).toISOString(), ...extra });
const stories = [
  st("a1", "Golden Globe Nominations 2027: Full List", 20, { fz: 1 }),
  st("a2", "Golden Globes 2027: The Cinematography Nominees", 18, { i: "https://x/y.jpg" }),
  st("a3", "Golden Globe Nominations: The Snubs and Surprises", 2, { fz: 1 }),
  st("old", "Golden Globe Nominations 2026: Full List", 24 * 365, { fz: 1 }),
  st("w1", "Golden Globes Winners: Complete List", 10, { fz: 1 }), // winners far from the January ceremony
  st("r1", "Republished copy: Golden Globe Nominations 2027 Full List", 5, { fz: 1 }),
  st("b1", "BAFTA nominations announced", RECENT_H + 5, { fz: 1 }),
];
const out = buildAlerts({ bodies, stories, now, offFilm: new Set(["r1"]) });
const sd = buildAlerts({ bodies, stories: [st("s1", "“The Invite,” “Josephine” and More Sundance Institute–Supported Projects Nominated for 2027 Film Independent Spirit Awards", 3)], now });
check(sd.length === 1 && sd[0].id === "spirit", `an awards body before a festival named in the same headline (${sd.map((a) => a.key)})`);
const gg = out.find((a) => a.id === "golden-globes");
check(out.length === 1 && gg && gg.phase === "nominations" && gg.label === "Golden Globes · Nominations", `one alert under way (${out.map((a) => a.key).join(", ")})`);
check(gg && gg.stories.map((s) => s.id).join() === "a2,a3,a1", `stories: cinematography in the headline first, then the newest; last year's, republished copies left out (${gg && gg.stories.map((s) => s.id)})`);
check(gg && gg.key === "golden-globes-nominations-" + new Date(now - 20 * H).toISOString().slice(0, 10), `keyed by the first day of its coverage (${gg && gg.key})`);
check(!out.some((a) => a.phase === "winners"), "winners away from the ceremony do not count");
check(!out.some((a) => a.id === "bafta"), `an announcement older than ${RECENT_H} hours leaves the top`);
const winNow = Date.parse("2027-01-11T08:00:00Z");
const w = buildAlerts({ bodies, stories: [st("w2", "Golden Globes Winners: Complete List", 0, { p: "2027-01-11T05:00:00Z", at: "2027-01-11T05:10:00Z" })], now: winNow });
check(w.length === 1 && w[0].phase === "winners", "winners on the ceremony night count");
const ny = new Date(now + 365 * 24 * H - H).toISOString();
const next = buildAlerts({ bodies, stories: [st("n2", "Golden Globe Nominations 2028: Full List", 0, { p: ny, at: ny })], now: now + 365 * 24 * H });
check(next.length === 1 && next[0].key !== gg.key, "next year's announcement is a new alert");

const q = alertQueries(bodies, { events: [{ id: "bsc", phase: "nominations", date: "2026-12-08" }] }, now);
check(q[0] && q[0].id === "bsc" && q.some((x) => x.id === "golden-globes") && !q.some((x) => x.id === "camerimage"), `searches: a dated announcement first, then bodies whose ceremony is near (${q.map((x) => x.id).join(", ")})`);
console.log(fails.length ? `Alerts test: ${fails.length} failures` : "Alerts test: all passed");
process.exit(fails.length ? 1 : 0);
