// When To Stream (whentostream.com, a WordPress site; robots.txt only closes /wp-admin/): US theatrical, PVOD
// (digital rental/purchase) and SVOD (subscription streaming) dates of a film, read from its page through the
// site's public REST API: /wp-json/wp/v2/pages?slug=<title-slug>-<year>.
import { decodeEntities, norm } from "./util.mjs";

export function wtsSlug(title) {
  return norm(String(title || "").replace(/\s*\([^)]*\)\s*$/, ""))
    .replace(/&/g, " and ").replace(/['’‘`.:]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

const MONTH = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const DATE = "(" + MONTH + "\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4})";

const iso = (s) => {
  const clean = String(s || "")
    .replace(/(\d)(?:st|nd|rd|th)\b/gi, "$1")
    .replace(/,/g, "")
    .replace(/([A-Za-z])\.(?=\s)/g, "$1")
    .replace(/\bSept\b/i, "Sep")
    .replace(/\s+/g, " ")
    .trim();
  const t = Date.parse(clean + " 12:00 UTC");
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "";
};

const earliestMatch = (text, re) => {
  const dates = [];
  const gRe = new RegExp(re.source, "gi");
  for (const m of text.matchAll(gRe)) {
    const d = iso(m[1]);
    if (d) dates.push(d);
  }
  return dates.sort()[0] || "";
};

/** { th, pvod, svod, svodOn, dir } from the page's rendered content; dates as YYYY-MM-DD. */
export function parseWts(html) {
  const text = decodeEntities(String(html || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  const get = (label) => {
    const m = new RegExp("\\b(?:" + label + ")\\s*:?\\s*" + DATE, "i").exec(text);
    return m ? iso(m[1]) : "";
  };

  // Theatrical: structured labels + prose ("in theaters August 14th, 2026")
  const thLabel = get("Theat(?:er|rical)(?:\\s+Release)?\\s+Date") || get("In\\s+Theaters");
  const thProse = earliestMatch(text, new RegExp("\\b(?:in\\s+theaters?|theatrical(?:ly)?(?:\\s+release)?)(?:\\s+(?:on|since|starting))?\\s+" + DATE, "i"));
  const th = thLabel || thProse;

  // PVOD / Digital / VOD: word boundary prevents matching "SVOD Release Date"
  const pvodLabel = get("PVOD(?:\\s+Release)?\\s+Date") || get("(?:Digital|VOD)(?:\\s+HD)?(?:\\s+Release)?\\s+Date");
  const pvodProse = earliestMatch(
    text,
    new RegExp(
      "\\b(?:pvod|vod|digital(?:ly)?)(?:\\s+(?:and|or|\\/)\\s*(?:pvod|vod|digital|blu-?ray|4k|dvd|theaters?))*(?:\\s+(?:hd|platforms?|stores?|services?|outlets?|purchase|rent(?:al)?|download|release|debut|date))*\\s+(?:(?:back|earlier)\\s+)?(?:on|since|starting|beginning|is|was|for|set\\s+for|scheduled\\s+for)\\s+" +
        DATE,
      "i"
    )
  );
  const pvodShort = earliestMatch(
    text,
    new RegExp(
      "\\b(?:launched|released|debuted|premiered|arrived|available|landed|dropped|hits?|coming|heads?)\\s+(?:on|to)\\s+(?:pvod|vod|digital)(?:\\s+(?:and|or|\\/)\\s*(?:pvod|vod|digital))?(?:\\s+(?:hd|platforms?|stores?|services?))?\\s+" +
        DATE,
      "i"
    )
  );
  const pvod = [pvodLabel, pvodProse, pvodShort].filter(Boolean).sort()[0] || "";

  // SVOD: structured label first, then prose ("SVOD debut ..., arriving on Netflix on December 22nd, 2026")
  const sv = new RegExp("\\bSVOD(?:\\s+Release)?\\s+Date\\s*:?\\s*" + DATE + "(?:\\s*\\(([^)]{2,40})\\))?", "i").exec(text);
  let svod = sv ? iso(sv[1]) : "";
  let svodOn = sv && sv[2] ? sv[2].trim() : "";
  if (!svod) {
    const ms = new RegExp(
      "\\b(?:svod|streaming)\\s+(?:debut|premiere|release)[^.!?]{0,60}?\\b(?:arriving|streaming|debuting|premiering|landing|releasing|coming)\\s+on\\s+([A-Z][A-Za-z0-9+ &'’-]{1,30}?)\\s+on\\s+" +
        DATE,
      "i"
    ).exec(text);
    if (ms && !/^(?:vod|pvod|digital|blu-?ray|dvd|4k)/i.test(ms[1].trim())) {
      svod = iso(ms[2]);
      svodOn = ms[1].trim();
    }
  }

  return {
    th,
    pvod,
    svod,
    svodOn,
    dir: norm((/Director\s*:\s*([^:]{2,120}?)\s+(?:Cast|Distributor|Synopsis|Writer)\b/i.exec(text) || [])[1] || ""),
  };
}
