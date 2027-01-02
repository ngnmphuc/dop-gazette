// Release calendars (Releases page): streaming dates from When To Stream's monthly pages, US disc dates from
// Blu-ray.com's release calendar, and Digital HD + disc dates from DVDsReleaseDates.com.
import { decodeEntities, norm } from "./util.mjs";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
export const wtsMonthSlug = (y, m) => "streaming-" + MONTHS[m - 1] + "-" + y; // m: 1–12
export const wtsTheaterSlug = (y, m) => "in-theaters-" + MONTHS[m - 1] + "-" + y;
export const drrDiscMonthPath = (y, m) => `/releases/${y}/${m}/new-dvd-releases-${MONTHS[m - 1]}-${y}`;
export const drrVodMonthPath = (y, m) => `/digital-releases/${y}/${m}/digital-hd-releases-${MONTHS[m - 1]}-${y}`;

const iso = (s) => {
  const t = Date.parse(String(s).replace(/,/g, "") + " 12:00 UTC");
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "";
};

// Discs that are not films: TV seasons and series, anime volumes, concerts, wrestling, fitness…
const NOT_FILM = /\b(season|seasons|series|vol\.?|volume|complete|collection|episodes?|concert|live at|live in|in concert|tour|wwe|aew|ufc|workout|yoga|anime|ova)\b|\b\d+-film\b|\bfilm collection\b/i;

/** When To Stream monthly page (rendered content) → [{date, slug, title, img}] in page order. */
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

/** The title of a When To Stream film page slug when its page could not be read. */
export function titleFromSlug(slug) {
  const m = /^(.*?)(?:-(\d{4}))?$/.exec(String(slug || ""));
  return { title: m[1].split("-").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" "), year: m[2] ? +m[2] : 0 };
}

/** Blu-ray.com release calendar page → [{id, title, kw, studio, year, date, casing, edition}]. */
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

export const cleanDrrTitle = (s) =>
  decodeEntities(String(s || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "))
    .replace(/\s+\[(?:DVD|Blu-?ray|4K[^\]]*)\]\s*$/i, "")
    .replace(/\s+(?:DVD(?:\s+and\s+Blu-?ray)?|Blu-?ray|4K(?:\s+Ultra\s+HD)?|Digital(?:\s+HD)?)\s+Release\s+Date.*$/i, "")
    .replace(/\s*\(\s*(?:19|20)\d{2}\s*\)\s*$/, "") // the site writes "Title ( 2026 )", spaces included
    .trim();

const absDrrImg = (src) => {
  const s = String(src || "").replace(/&amp;/g, "&").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("/")) return "https://www.dvdsreleasedates.com" + s;
  return "";
};

/** Parse dated movie links (and inline IMDb ratings / posters from td.dvdcell) from a DVDsReleaseDates calendar page. */
export function parseDrrMonth(html, kind = "disc") {
  let s = String(html || "")
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ");
  // Cut off the "Most Requested DVD Release Dates" sidebar/footer so un-dated popular titles aren't attached to the last date
  const cut = s.search(/Most\s+Requested\s+DVD\s+Release\s+Dates/i);
  if (cut > 0) s = s.slice(0, cut);

  const by = new Map();
  const dateRe = /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})\b/gi;
  const heads = [...s.matchAll(dateRe)];

  const addEntry = (date, slug, title, img, imdbRating) => {
    if (!title || NOT_FILM.test(title)) return;
    const k = date + "|" + slug;
    const prev = by.get(k);
    if (!prev) {
      by.set(k, {
        date,
        title,
        slug,
        u: "https://www.dvdsreleasedates.com" + slug,
        img: img || "",
        ...(imdbRating ? { imdbRating } : {}),
        kind,
      });
    } else {
      if (!prev.img && img) prev.img = img;
      if (!prev.imdbRating && imdbRating) prev.imdbRating = imdbRating;
      if (title.length > prev.title.length) prev.title = title;
    }
  };

  for (let i = 0; i < heads.length; i++) {
    const date = iso(heads[i][1]);
    if (!date) continue;
    const part = s.slice(heads[i].index + heads[i][0].length, heads[i + 1]?.index ?? s.length);
    const cells = [...part.matchAll(/<td\b[^>]*class=["'][^"']*\bdvdcell\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi)];

    if (cells.length) {
      for (const cell of cells) {
        const chunk = cell[1];
        const links = [...chunk.matchAll(/<a\b[^>]*href=["'](?:https?:\/\/www\.dvdsreleasedates\.com)?(\/movies\/\d+\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
        if (!links.length) continue;
        const slug = links[0][1];
        let title = "", img = "";
        for (const a of links) {
          const inner = a[2];
          const imgM = /<img[^>]*\bsrc=["']([^"']+)["']/i.exec(inner);
          const altM = /<img[^>]*\b(?:alt|title)=["']([^"']+)["']/i.exec(inner);
          const txt = decodeEntities(inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).trim();
          if (imgM && !img) img = absDrrImg(imgM[1]);
          if (txt) title = cleanDrrTitle(txt);
          else if (!title && altM) title = cleanDrrTitle(altM[1]);
        }
        const rateM = /imdb:\s*(\d\.\d)\b/i.exec(chunk.replace(/<[^>]+>/g, " "));
        addEntry(date, slug, title, img, rateM ? rateM[1] : "");
      }
    } else {
      for (const a of part.matchAll(/<a\b[^>]*href=["'](?:https?:\/\/www\.dvdsreleasedates\.com)?(\/movies\/\d+\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        const slug = a[1], inner = a[2];
        const imgM = /<img[^>]*\bsrc=["']([^"']+)["']/i.exec(inner);
        const altM = /<img[^>]*\b(?:alt|title)=["']([^"']+)["']/i.exec(inner);
        const txt = decodeEntities(inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).trim();
        const title = cleanDrrTitle(txt || (altM ? altM[1] : ""));
        addEntry(date, slug, title, imgM ? absDrrImg(imgM[1]) : "", "");
      }
    }
  }
  return [...by.values()];
}

/** Parse official Digital HD, disc dates, year, formats, poster, and IMDb info from one DVDsReleaseDates film page. */
export function parseDrrFilm(html, url = "") {
  const raw = String(html || "");
  const bodyHtml = raw
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<header[\s\S]*?<\/header>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ");
  const plain = decodeEntities(bodyHtml.replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " "));

  const discM = /(?:DVD(?:\s+and\s+Blu-?ray)?|Blu-?ray(?:\s+and\s+DVD)?|4K(?:\s+Ultra\s+HD)?(?:\s+and\s+Blu-?ray)?)\s+release\s+date\s+(?:was|is)\s+(?:set|estimated|scheduled)\s+for\s+([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/i.exec(plain);
  const vodM = /(?:available\s+on\s+Digital(?:\s+HD)?[^.]{0,180}?\bon|Digital(?:\s+HD)?\s+release\s+date\s+(?:was|is)\s+(?:set|estimated|scheduled)\s+for)\s+([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/i.exec(plain);

  const h1M = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(raw);
  const heading = h1M ? decodeEntities(h1M[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : "";
  const titleTagM = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw);
  const titleTag = titleTagM ? decodeEntities(titleTagM[1]).trim() : "";

  const yrFromH1 = /\(\s*(\d{4})\s*\)/.exec(heading);
  const yrFromTitle = /\(\s*(\d{4})\s*\)/.exec(titleTag);
  const yrFromText = /(?:in\s+theaters|theatrical\s+release|released\s+in)[^.]{0,60}\b((?:19|20)\d{2})\b/i.exec(plain)
    || /\b((?:19|20)\d{2})\s*\|\s*(?:G|PG|PG-13|R|NC-17|NR|Not Rated)\b/i.exec(plain);
  const yrFromUrl = /-((?:19|20)\d{2})(?:\.html|\/|$)/.exec(String(url || ""));
  const y = yrFromH1 ? +yrFromH1[1] : yrFromTitle ? +yrFromTitle[1] : yrFromText ? +yrFromText[1] : yrFromUrl ? +yrFromUrl[1] : 0;

  const t = cleanDrrTitle(heading);
  const formats = [];
  if (/\b4K(?:\s*UHD|\s*Ultra\s*HD)?\b/i.test(plain)) formats.push("4K");
  if (/\bBlu-?ray\b/i.test(plain)) formats.push("Blu-ray");
  // DVD is part of the same physical home-video bucket, not a separate format filter.
  if (!formats.length && discM) formats.push("Physical");

  const imdbM = /imdb\.com\/title\/(tt\d+)/i.exec(raw);
  const ratingM = /IMDb[^0-9]{0,20}(\d\.\d)\b/i.exec(plain) || /\b(\d\.\d)\s*\/\s*10\b/.exec(plain);
  const posterM = /<img[^>]*\bsrc=["']((?:https?:\/\/www\.dvdsreleasedates\.com)?\/posters\/[^"']+)["']/i.exec(raw);

  return {
    t,
    y,
    vod: vodM ? iso(vodM[1]) : "",
    disc: discM ? iso(discM[1]) : "",
    fmt: [...new Set(formats)],
    ...(imdbM ? { imdb: imdbM[1] } : {}),
    ...(ratingM ? { imdbRating: ratingM[1] } : {}),
    ...(posterM ? { img: absDrrImg(posterM[1]) } : {}),
    u: url,
    source: "dvdsreleasedates",
  };
}

/** Stable matching key for release calendars that differ only by punctuation or an appended year. */
export function homeTitleKey(title) {
  return norm(title)
    .replace(/\s*\(\s*(?:19|20)\d{2}\s*\)\s*$/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Keep the earliest digital-date row per film; ties have no PVOD/SVOD preference. */
export function pickEarliestDigitalRelease(list) {
  const out = [];
  for (const source of list || []) {
    if (!source || !source.t || !source.date) continue;
    // A WTS page can list the SVOD date in its monthly calendar while exposing an earlier PVOD date separately.
    // Treat that explicit pvod value as a real date candidate, not just metadata.
    const rows = source.pvod && source.pvod !== source.date
      ? [{ ...source, date: source.pvod, type: "PVOD", on: "" }, source]
      : [source];
    for (const x of rows) {
      const prev = out.find((p) => homeTitleKey(p.t) === homeTitleKey(x.t) && (!p.y || !x.y || Math.abs(p.y - x.y) <= 1));
      if (!prev) {
        out.push({ ...x });
        continue;
      }
      if (!prev.y && x.y) prev.y = x.y;
      if (x.date < prev.date) Object.assign(prev, x, { y: prev.y || x.y || 0 });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.t.localeCompare(b.t));
}

/** Keep the first home-release milestone per film across digital and physical formats.
 * Dates alone determine the winner; PVOD, SVOD, Digital HD, Blu-ray, 4K and DVD have no fixed priority. */
export function pickEarliestHomeRelease(vodRows, discRows) {
  const rows = [
    ...(vodRows || []).map((x) => ({ ...x, releaseKind: "digital" })),
    ...(discRows || []).map((x) => ({ ...x, releaseKind: "disc", type: "DISC" })),
  ];
  const out = [];
  for (const x of rows) {
    if (!x || !x.t || !x.date) continue;
    const prev = out.find((p) => homeTitleKey(p.t) === homeTitleKey(x.t) && (!p.y || !x.y || Math.abs(p.y - x.y) <= 1));
    if (!prev) {
      out.push({ ...x });
      continue;
    }
    if (!prev.y && x.y) prev.y = x.y;
    if (x.date < prev.date) Object.assign(prev, x, { y: prev.y || x.y || 0 });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.t.localeCompare(b.t));
}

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

/** Facts of films looked up by English title: one row per Wikidata film */
export function filmFactsQuery(titles) {
  const lit = (t) => '"' + String(t).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"@en';
  const list = (v, n) => `(GROUP_CONCAT(DISTINCT ?${v}L; separator="|") AS ?${n})`;
  const lab = (p, v) => `OPTIONAL { ?f wdt:${p} ?${v} . OPTIONAL { ?${v} rdfs:label ?${v}En . FILTER(LANG(?${v}En) = "en") } OPTIONAL { ?${v} rdfs:label ?${v}Mul . FILTER(LANG(?${v}Mul) = "mul") } BIND(COALESCE(?${v}En, ?${v}Mul) AS ?${v}L) }`;
  return `SELECT ?f ?l (MIN(YEAR(?d)) AS ?y) (SAMPLE(?imdb) AS ?im) (SAMPLE(?rts) AS ?rt) (MAX(?usd) AS ?gro) ${list("dir", "dirs")} ${list("dop", "dops")} ${list("gen", "gens")} WHERE {
  VALUES ?l { ${[...new Set(titles)].map(lit).join(" ")} }
  ?f rdfs:label ?l ; wdt:P57 ?any .
  OPTIONAL { ?f wdt:P577 ?d } OPTIONAL { ?f wdt:P345 ?imdb }
  OPTIONAL { ?f p:P444 ?rs . ?rs ps:P444 ?rts ; pq:P447 wd:Q105584 . FILTER(CONTAINS(?rts, "%")) }
  OPTIONAL { ?f p:P2142/psv:P2142 ?bo . ?bo wikibase:quantityAmount ?usd ; wikibase:quantityUnit wd:Q4917 }
  ${lab("P57", "dir")} ${lab("P344", "dop")} ${lab("P136", "gen")}
} GROUP BY ?f ?l`;
}
export function filmFactsRows(json) {
  const v = (b, k) => (b[k] && b[k].value) || "", L = (s) => s.split("|").map((x) => x.trim()).filter((x) => x && !/^Q\d+$/.test(x));
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return ((json && json.results && json.results.bindings) || []).map((b) => ({
    t: v(b, "l"), y: +v(b, "y") || 0, im: /^tt\d+$/.test(v(b, "im")) ? v(b, "im") : "", rt: /^\d{1,3}%$/.test(v(b, "rt")) ? v(b, "rt") : "",
    gro: +v(b, "gro") > 0 ? money(+v(b, "gro")) : "", dir: L(v(b, "dirs")).slice(0, 4), dop: L(v(b, "dops")).slice(0, 4),
    g: [...new Set(L(v(b, "gens")).map((x) => cap(x.replace(/\s*(?:films?|movies?)$/i, "").trim())).filter(Boolean))].slice(0, 3),
  }));
}
export function money(n) { return n >= 1e9 ? "$" + +(n / 1e9).toFixed(3) + " billion" : n >= 1e6 ? "$" + +(n / 1e6).toFixed(1) + " million" : "$" + Math.round(n).toLocaleString("en-US"); }
/** The one film a calendar title means: same title, year at most one apart; two films of one title: undecided (null) */
export function pickFilmFacts(rows, x) {
  let m = rows.filter((r) => r.t === x.t);
  if (x.imdb && m.some((r) => r.im === x.imdb)) return m.find((r) => r.im === x.imdb);
  if (x.y) m = m.filter((r) => r.y && Math.abs(r.y - x.y) <= 1);
  if (x.imdb) m = m.filter((r) => !r.im);
  return m.length === 1 ? m[0] : null;
}

// Fill display fields only. Require a stable ID or the exact listing linked by Home Video.
export function supplementReleases(calendar, index, home) {
  const identities = new Map(), links = new Map();
  for (const m of index?.films || []) {
    if (!m.im || m.media === "tv") continue;
    identities.set(m.im, identities.has(m.im) ? null : m);
  }
  for (const f of home?.films || []) {
    if (f.media === "tv" || !f.imdb || f.imdb === "tt43383343" && f.k === "blood|2026") continue;
    for (const url of [f.disc?.u, f.vod?.u]) {
      if (url) links.set(url, links.has(url) && links.get(url) !== f.imdb ? null : f.imdb);
    }
  }
  for (const row of [...calendar.thr, ...calendar.vod, ...calendar.disc]) {
    if (row.media === "tv" || !(row.y >= 2026) || (row.im && row.imdb && row.im !== row.imdb)) continue;
    const linked = links.get(row.u), id = row.im || row.imdb || linked;
    if (linked && id !== linked) continue;
    const m = identities.get(id);
    if (m && (!m.y || Math.abs(row.y - m.y) <= 1) &&
        [m.t,...(m.titles || [])].some(t => String(t).trim().toLowerCase() === row.t.trim().toLowerCase())) {
      if (!row.im && !row.imdb) row.im = id;
      if (!row.img && /^https:\/\//.test(m.img)) row.img = m.img;
      for (const k of ["g","dir","dop","companies"]) {
        if (!row[k]?.length && Array.isArray(m[k]) && m[k].length && m[k].every(x=>typeof x==="string")) row[k] = m[k];
      }
      for (const k of ["ir","iv","rt","gro"]) if (!row[k] && m[k]) row[k] = m[k];
    }
    // Distributor SKU SRS312, https://www.mvdb2b.com/s/Blood/SRS312 (North American disc).
    if (row.u === "https://www.blu-ray.com/movies/Blood-Blu-ray/424569/" &&
        row.t === "Blood" && row.y === 2026 && row.studio === "SRS Cinema") {
      if (!row.img) row.img = "https://mvd.cloud/images/SRS312.jpg";
      if (!row.dir?.length) row.dir = ["Fabrizio Spurio"];
      if (!row.g?.length) row.g = ["Horror"];
    }
  }
  return calendar;
}
