// Manual corrections (config/overrides.json), applied by the gatherer (stories it writes and the patch of earlier
// day files) and by build-indexes (the search index and DoP statistics). Each rule matches a story by id ("f…") or
// by URL (compared after canonUrl) and may set:
//   k       primary type (Interview, BTS, Masterclass, Analysis, Podcast, Video, Project, Awards, News)
//   tg      topic tags (gear tags: gear, cam, lens, light, color, film, grip, vp); [] removes them
//   n       cinematographers named (replaces the automatic list); [] removes them
//   hidden  true hides the story everywhere on the site (it stays in the archive files, marked hid: 1)
// A story changed by a rule carries ov: 1. Nothing else is changed.
import fs from "node:fs";
import path from "node:path";
import { canonUrl } from "./util.mjs";

const KINDS = new Set(["Interview", "BTS", "Masterclass", "Analysis", "Podcast", "Video", "Project", "Awards", "News"]);
const TAGS = new Set(["gear", "cam", "lens", "light", "color", "film", "grip", "vp"]);

export function loadOverrides(root) {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(path.join(root, "config", "overrides.json"), "utf8")); } catch { raw = {}; }
  const byId = new Map(), byUrl = new Map(), bad = [];
  for (const r of Array.isArray(raw.items) ? raw.items : []) {
    if (!r || typeof r !== "object") continue;
    const rule = {};
    if (typeof r.k === "string") { if (KINDS.has(r.k)) rule.k = r.k; else bad.push("unknown type " + r.k); }
    if (Array.isArray(r.tg)) rule.tg = r.tg.filter((t) => TAGS.has(t));
    if (Array.isArray(r.n)) rule.n = r.n.filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim()).slice(0, 10);
    if (r.hidden === true) rule.hidden = true;
    if (!Object.keys(rule).length) continue;
    if (typeof r.id === "string" && /^f[0-9a-f]{10}$/.test(r.id)) byId.set(r.id, rule);
    else if (typeof r.url === "string" && canonUrl(r.url)) byUrl.set(canonUrl(r.url), rule);
    else bad.push("rule without a valid id or url");
  }
  return { byId, byUrl, size: byId.size + byUrl.size, bad };
}
export function overrideOf(O, x) {
  if (!O || !O.size || !x) return null;
  return O.byId.get(x.id) || (x.u ? O.byUrl.get(canonUrl(x.u)) : null) || null;
}
// Applies a rule to a story in place; true when something changed
export function applyOverride(x, rule) {
  if (!x || !rule) return false;
  const before = JSON.stringify([x.k, x.tg, x.n, x.hid, x.ov]);
  if (rule.k) x.k = rule.k;
  if (rule.tg) { if (rule.tg.length) x.tg = rule.tg; else delete x.tg; }
  if (rule.n) { if (rule.n.length) x.n = rule.n; else delete x.n; }
  if (rule.hidden) x.hid = 1; else delete x.hid;
  x.ov = 1;
  return JSON.stringify([x.k, x.tg, x.n, x.hid, x.ov]) !== before;
}
