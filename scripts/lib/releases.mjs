// Release calendars (Releases page, 6 Dec 2026): streaming dates from When To Stream's monthly pages and US disc
// dates from Blu-ray.com's release calendar. Both are read as plain pages: whentostream.com's robots.txt closes
// nothing but /wp-admin/, blu-ray.com's closes its search pages only (/search/, /movies/search.php), not
// /movies/releasedates.php.
import { decodeEntities, norm } from "./util.mjs";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
export const wtsMonthSlug = (y, m) => "streaming-" + MONTHS[m - 1] + "-" + y; // m: 1–12
export const wtsTheaterSlug = (y, m) => "in-theaters-" + MONTHS[m - 1] + "-" + y;

const iso = (s) => {
  const t = Date.parse(String(s).replace(/,/g, "") + " 12:00 UTC");
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "";
};

/** When To Stream monthly page (rendered content) → [{date, slug, title, img}] in page order. A date heading
 *  ("December 2, 2026") is followed by poster images linking to film pages (whentostream.com/<slug>/). */
export function parseWtsMonth(html) {
  const s = String(html || "");
  const out = [];
  const heads = [...s.matchAll(/<h2[^>]*>\s*([A-Z][a-z]+ \d{1,2}, \d{4})\s*<\/h2>/g)];
  heads.forEach((h, i) => {
    const date = iso(h[1]);
    if (!date) return;
    const part = s.slice(h.index + h[0].length, i + 1 < heads.length ? heads[i + 1].index : s.length);
    const seen = new Set();
    for (const a of part.matchAll(/<a href="https:\/\/whentostream\.com\/([a-z0-9-]+)\/?"[^>]*>\s*<img([^>]*)>/g)) {
      const slug = a[1];
      if (seen.has(slug) || /^(streaming|in-theaters)-/.test(slug)) continue;
      seen.add(slug);
      const attr = (k) => { const m = new RegExp("\\b" + k + '="([^"]*)"').exec(a[2]); return m ? decodeEntities(m[1]) : ""; };
      const title = (attr("data-image-title") || attr("alt")).replace(/\s+\d{1,2}$/, "").trim();
      const img = (attr("src") || "").replace(/&amp;/g, "&");
      out.push({ date, slug, title, img: /^https:\/\/i\d\.wp\.com\//.test(img) ? img : "" });
    }
  });
  return out;
}

/** The title of a When To Stream film page slug when its page could not be read ("la-bola-negra-2026" → "La Bola
 *  Negra", year 2026). */
export function titleFromSlug(slug) {
  const m = /^(.*?)(?:-(\d{4}))?$/.exec(String(slug || ""));
  return { title: m[1].split("-").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" "), year: m[2] ? +m[2] : 0 };
}

/** Blu-ray.com release calendar page → [{id, title, kw, studio, year, date, casing, edition}]: the page builds its
 *  list in script from `movies[i] = {id: …, title: '…', …}` objects. */
export function parseBluray(html) {
  const out = [];
  for (const m of String(html || "").matchAll(/movies\[\d+\]\s*=\s*\{([^]*?)\};/g)) {
    const o = {};
    for (const f of m[1].matchAll(/(\w+):\s*(?:'((?:[^'\\]|\\.)*)'|(-?\d+))/g)) o[f[1]] = f[2] !== undefined ? f[2].replace(/\\(.)/g, "$1") : +f[3];
    if (!o.id || !o.title || !o.releasedate) continue;
    const date = iso(o.releasedate);
    if (!date) continue;
    out.push({ id: o.id, title: decodeEntities(o.title), kw: String(o.title_keywords || ""), studio: decodeEntities(o.studio || ""), year: +o.year || 0, date, casing: o.casing || "", edition: decodeEntities(o.edition || "") });
  }
  return out;
}

// Discs that are not films: TV seasons and series, anime volumes, concerts, wrestling, fitness…
const NOT_FILM = /\b(season|seasons|series|vol\.?|volume|complete|collection|episodes?|concert|live at|live in|in concert|tour|wwe|aew|ufc|workout|yoga|anime|ova)\b|\b\d+-film\b|\bfilm collection\b/i;

/** One entry per film and date: "Nashville 4K" and "Nashville" on the same day → formats 4K + Blu-ray. */
export function groupDiscs(list) {
  const by = new Map();
  for (const x of list) {
    const fmt = /\s4K$/.test(x.title) ? "4K" : /\s3D$/.test(x.title) ? "3D" : "Blu-ray";
    const t = x.title.replace(/\s(4K|3D)$/, "").trim();
    if (NOT_FILM.test(t) || NOT_FILM.test(x.edition)) continue;
    const k = norm(t) + "|" + x.year + "|" + x.date;
    let g = by.get(k);
    if (!g) by.set(k, (g = { t, y: x.year, date: x.date, fmt: [], ed: [], studio: x.studio, u: "https://www.blu-ray.com/movies/" + x.kw + "-Blu-ray/" + x.id + "/" }));
    if (!g.fmt.includes(fmt)) g.fmt.push(fmt);
    for (const e of [x.casing, x.edition]) if (e && !g.ed.includes(e) && g.ed.length < 3) g.ed.push(e);
  }
  const order = { "4K": 0, "Blu-ray": 1, "3D": 2 };
  return [...by.values()].map((g) => ({ ...g, fmt: g.fmt.sort((a, b) => order[a] - order[b]) })).sort((a, b) => a.date.localeCompare(b.date) || a.t.localeCompare(b.t));
}
