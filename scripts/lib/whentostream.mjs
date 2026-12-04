// When To Stream (whentostream.com, a WordPress site; robots.txt only closes /wp-admin/): US theatrical, PVOD
// (digital rental/purchase) and SVOD (subscription streaming) dates of a film, read from its page through the
// site's public REST API: /wp-json/wp/v2/pages?slug=<title-slug>-<year>.
import { decodeEntities, norm } from "./util.mjs";

export function wtsSlug(title) {
  return norm(String(title || "").replace(/\s*\([^)]*\)\s*$/, ""))
    .replace(/&/g, " and ").replace(/['’‘`.:]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

const DATE = "([A-Z][a-z]+\\.? \\d{1,2},? \\d{4})";
const iso = (s) => { const t = Date.parse(String(s).replace(/,/g, "").replace(/\.(?= )/, "")); return Number.isFinite(t) ? new Date(t + 12 * 3600000).toISOString().slice(0, 10) : ""; };

/** { th, pvod, svod, svodOn, dir } from the page's rendered content; dates as YYYY-MM-DD. */
export function parseWts(html) {
  const text = decodeEntities(String(html || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
  const get = (label) => { const m = new RegExp(label + "\\s*:?\\s*" + DATE, "i").exec(text); return m ? iso(m[1]) : ""; };
  const sv = new RegExp("SVOD Release Date\\s*:?\\s*" + DATE + "(?:\\s*\\(([^)]{2,40})\\))?", "i").exec(text);
  return {
    th: get("Theater Date"),
    pvod: get("PVOD Release Date") || get("(?:Digital|VOD) Release Date"),
    svod: sv ? iso(sv[1]) : "",
    svodOn: sv && sv[2] ? sv[2].trim() : "",
    dir: norm((/Director\s*:\s*([^:]{2,120}?)\s+(?:Cast|Distributor|Synopsis|Writer)\b/i.exec(text) || [])[1] || ""),
  };
}
