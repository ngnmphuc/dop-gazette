// ShotOnWhat? (shotonwhat.com): cameras, lenses and film negative of a film, read from its page
// (https://shotonwhat.com/<title-slug>-<year>). Its robots.txt sets no limit for other crawlers; we read slowly
// (two pages at a time, a capped number a run) and cache each answer for weeks.
import { decodeEntities, norm } from "./util.mjs";

export function sowSlug(title) {
  return norm(String(title || "").replace(/\s*\([^)]*\)\s*$/, ""))
    .replace(/&/g, " and ").replace(/['’‘`]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

const strip = (s) => decodeEntities(String(s).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** The values listed under a label of the page's tables: "Cameras" → ["ARRIFLEX 435 Camera", …]. */
export function sowField(html, label) {
  const re = new RegExp('<div class="tablediv">\\s*' + label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '\\s*</div>\\s*<div class="tablediv_content">([\\s\\S]*?)</div>', "i");
  const m = re.exec(html);
  if (!m) return [];
  return [...new Set(m[1].split(/<br\s*\/?>/i).map(strip).filter((v) => v && v.length < 120))];
}

/** { cam, lens, neg, names } of a film page, cleaned for display ("ARRIFLEX 435 Camera" → "ARRIFLEX 435"). */
export function parseSow(html) {
  const cam = sowField(html, "Cameras").map((v) => v.replace(/\s+-\s+.*$/, "").replace(/\s+Camera$/i, ""));
  const lens = sowField(html, "Lenses");
  let neg = sowField(html, "Film Negative Stock").map((v) => v.replace(/\s+Neg(?:ative)?\.? Film$/i, ""));
  if (!neg.length) neg = sowField(html, "Film Negative Width").map((v) => v.replace(/\s+Film Negative Width$/i, " film"));
  // People named on the page (cinematography, direction): to check that the page is this film
  const names = norm(strip((html.match(/Cinematography by[\s\S]{0,1500}/i) || [""])[0] + " " + (html.match(/Directed by[\s\S]{0,800}/i) || [""])[0]));
  return { cam: [...new Set(cam)].slice(0, 6), lens: lens.slice(0, 6), neg: neg.slice(0, 4), names };
}
