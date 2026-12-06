// Awards season alerts (called by publish.sh): node scripts/build-alerts.mjs <site dir> [--now ISO]
// Writes <site>/data/award-alerts.json: the nominations, shortlists, longlists, line-ups and winners of every festival
// and awards body of config/festivals.json announced in the last three days, with the stories of both streams that
// report them. Home puts
// them at the top of Trending now; the page and the service worker notify readers who asked (scripts/lib/alerts.mjs).
import fs from "node:fs";
import path from "node:path";
import { bodiesOf, buildAlerts } from "./lib/alerts.mjs";

const args = process.argv.slice(2);
const site = args.find((a) => !a.startsWith("--")) || ".";
const ni = args.indexOf("--now");
const now = ni > -1 ? Date.parse(args[ni + 1]) : Date.now();
const root = process.env.ALERTS_ROOT || ".";
const read = (p, d) => { try { return JSON.parse(fs.readFileSync(path.join(root, p), "utf8")); } catch { return d; } };
const season = read("data/award-season.json", { events: [] });
const cfg = read("config/festivals.json", {});
const fest = read("data/festivals.json", {});
const cine = read("data/feed/latest.json", []);
const film = read("data/film/latest.json", []);
const off = read("data/feed/offfront.json", {});
const stories = [...(Array.isArray(cine) ? cine : []), ...(Array.isArray(film) ? film.map((x) => ({ ...x, fz: 1 })) : [])];
const alerts = buildAlerts({ bodies: bodiesOf(cfg, fest, season), stories, now, offFilm: new Set(Object.keys(off.film || {})) });
fs.mkdirSync(path.join(site, "data"), { recursive: true });
fs.writeFileSync(path.join(site, "data/award-alerts.json"), JSON.stringify({ v: 1, updatedAt: new Date(now).toISOString().replace(/\.\d+Z$/, "Z"), alerts }));
console.log("award alerts: " + (alerts.map((a) => a.label + " (" + a.stories.length + ")").join(", ") || "none"));
