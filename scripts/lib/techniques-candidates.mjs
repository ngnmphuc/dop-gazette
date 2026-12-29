// Pure Node.js candidate picker and live URL verifier for the Daily Techniques Auto-Update pipeline (0% AI).
// Alternates Group A (current season: nominations/festivals/trending) and Group B (Watchlist DoPs, prioritizing
// DoPs with 0 films in data/techniques.json), plus Enrichment for existing films with < 5 techniques.
import { norm } from "./util.mjs";
import { filmOf, bareTitle, titleContext } from "../../js/wordfilm.js";
import { isNoise } from "../../js/techcore.js";
import { splitPeople } from "../../js/people.js";
import { seriesIndex, seriesOf } from "../../js/tvcore.js";

export const VALID_TOPICS = new Set([
  "Lighting", "Exposure", "Negative", "Lens", "Color", "Format",
  "Camera", "Movement", "Texture", "Night", "Infrared", "In camera",
]);

export const TRUSTED_ARTICLE_RE = /^https:\/\/(?:www\.)?(?:theasc\.com\/|ascmag\.com\/|kodak\.com\/|motionpictures\.org\/|ymcinema\.com\/|cined\.com\/|nofilmschool\.com\/|indiewire\.com\/|postperspective\.com\/|awardsdaily\.com\/|goldderby\.com\/|moveablefest\.com\/|cinematography\.world\/|panavision\.com\/|afcinema\.com\/|thefilmstage\.com\/|awardsradar\.com\/|variety\.com\/|hollywoodreporter\.com\/|deadline\.com\/|slashfilm\.com\/|collider\.com\/|provideocoalition\.com\/|filmmakermagazine\.com\/|britishcinematographer\.co\.uk\/|keslowcamera\.com\/|frame\.io\/|blog\.frame\.io\/|fdtimes\.com\/|arri\.com\/|zeiss\.com\/|leitz-cine\.com\/|cookeoptics\.com\/|thewrap\.com\/|definitionmagazine\.com\/|newsshooter\.com\/)/i;

export const VIDEO_OR_PODCAST_RE = /^https:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/|vimeo\.com\/\d+|podcasts\.apple\.com\/|open\.spotify\.com\/episode\/|teamdeakins\.libsyn\.com\/|wanderingdp\.com\/|theasc\.com\/podcasts\/)/i;

const UA = "Mozilla/5.0 (compatible; DoPGazette/1.0; +https://github.com/ngnmphuc/dop-gazette)";

function cleanHtmlToText(html) {
  let s = String(html || "");
  s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ");
  s = s.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");
  s = s.replace(/<(?:nav|header|footer|aside|noscript|svg|form)\b[^>]*>[\s\S]*?<\/(?:nav|header|footer|aside|noscript|svg|form)>/gi, " ");
  const article = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(s) || /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(s);
  if (article && article[1].length > 600) s = article[1];
  s = s.replace(/<\/(?:p|div|h[1-6]|li|blockquote|br)>/gi, "\n");
  s = s.replace(/<[^>]+>/g, " ");
  s = s.replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&[lr]squo;/gi, "'").replace(/&[lr]dquo;/gi, '"').replace(/&ndash;/gi, "–").replace(/&mdash;/gi, "—").replace(/&hellip;/gi, "…").replace(/&eacute;/gi, "é")
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/gi, (_, n) => String.fromCodePoint(Number(n)));
  return s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

export async function fetchReadableArticle(url, fetchImpl = fetch, { maxChars = 14000, timeoutMs = 15000 } = {}) {
  if (!/^https:\/\//i.test(String(url || ""))) return { ok: false, status: 0, text: "" };
  try {
    const res = await fetchImpl(url, {
      headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,*/*;q=0.8", "accept-language": "en-US,en;q=0.9" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status !== 200) return { ok: false, status: res.status, text: "" };
    const html = await res.text();
    if (/cf-chl|challenge-platform|aws-waf-token|verify you are human|subscribe to continue reading/i.test(html) && html.length < 15000) {
      return { ok: false, status: 403, text: "" };
    }
    const text = cleanHtmlToText(html);
    if (text.length < 400) return { ok: false, status: 204, text: "" };
    return { ok: true, status: 200, text: text.slice(0, maxChars), finalUrl: res.url || url };
  } catch {
    return { ok: false, status: 0, text: "" };
  }
}

export async function verifyMoreLink(item, fetchImpl = fetch, { timeoutMs = 10000 } = {}) {
  const u = String(item?.u || "").trim();
  if (!/^https:\/\//i.test(u) || !item?.t || !item?.s) return null;
  try {
    if (/youtube\.com\/watch\?v=|youtu\.be\//i.test(u)) {
      const r = await fetchImpl(`https://www.youtube.com/oembed?url=${encodeURIComponent(u)}&format=json`, { signal: AbortSignal.timeout(timeoutMs) });
      if (r.status !== 200) return null;
    } else {
      const r = await fetchImpl(u, { method: "HEAD", headers: { "user-agent": UA }, signal: AbortSignal.timeout(timeoutMs) });
      if (r.status !== 200 && r.status !== 405) return null;
    }
    return {
      k: item.k || (/youtube|youtu\.be|vimeo/i.test(u) ? "Video" : /podcast|spotify|libsyn|wanderingdp/i.test(u) ? "Podcast" : "Feature"),
      t: String(item.t).trim().slice(0, 140),
      s: String(item.s).trim().slice(0, 60),
      u,
      p: /^\d{4}-\d{2}-\d{2}/.test(String(item.p || "")) ? String(item.p).slice(0, 10) : "",
    };
  } catch {
    return null;
  }
}

/** Is this page about a television series? (a film candidate that is one is left to the series side) */
export const looksLikeSeries = (head, text) => /\b(?:tv|season[ -]\d+|(?:limited|tv|television)[ -]series|miniseries|showrunner)\b/i.test(String(head || "").replace(/[-_/]/g, " ")) || (String(text || "").match(/\b(?:episodes?|seasons? (?:\d+|one|two|three|four|five)|showrunners?|the pilot)\b/gi) || []).length >= 4;

const NORMS = new Map(), normOf = (t) => { let v = NORMS.get(t); if (v === undefined) NORMS.set(t, v = norm(t)); return v; };
function collectSourcesForFilm(title, year, dopName, dopId, { words, stories, existingUrls = new Set(), allowExtra, tv = false }) {
  const articles = [];
  const more = [];
  const seenUrl = new Set(existingUrls);
  const films = [[title, year || 0]], ix = tv ? seriesIndex([{ k: "x", t: title, own: true }]) : null, long = norm(title).split(" ").sort((a, b) => b.length - a.length)[0] || "";
  // a headline without the longest word of the title is about something else: said cheaply, before the real reading
  const about = (t) => normOf(t).includes(long) && (ix ? seriesOf(t, ix) : filmOf(t, films, dopName));
  const dopNorm = norm(dopName);

  const consider = (raw) => {
    const u = String(raw?.u || "").trim();
    const t = String(raw?.te || raw?.t || "").trim();
    const s = String(raw?.s || "").trim() || (() => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } })();
    if (!u || !t || seenUrl.has(u) || !/^https:\/\/(?!news\.google\.)\S{1,300}$/.test(u) || isNoise(t)) return;
    seenUrl.add(u);
    const p = /^\d{4}-\d{2}-\d{2}/.test(String(raw?.p || "")) ? String(raw.p).slice(0, 10) : "";
    if (VIDEO_OR_PODCAST_RE.test(u) || raw?.m === "v" || raw?.m === "a") {
      more.push({ k: raw?.m === "a" ? "Podcast" : raw?.m === "v" ? "Video" : "Feature", t, s, u, p });
    } else if (TRUSTED_ARTICLE_RE.test(u) || (allowExtra && allowExtra.test(u))) {
      articles.push({ t, s, u, p });
    }
  };

  for (const x of words?.people?.[dopId]?.w || []) {
    if (about(x.t || "") || (norm(x.f || "") === norm(title) && (tv || titleContext(x.t, title, dopName)))) consider(x);
  }
  for (const x of stories || []) {
    const txt = x.te || x.t || "";
    if (!about(txt)) continue;
    const names = (x.n || []).map(norm);
    if (names.includes(dopNorm) || norm(txt).includes(dopNorm) || /cinematograph|director of photography|\bdp\b/i.test(txt)) {
      consider(x);
    }
  }
  return { articles: articles.slice(0, 5), more: more.slice(0, 6) };
}

/**
 * Pick 2-3 films/day alternating Group A (current season), Group B (Watchlist DoPs, 0-film DoPs first),
 * and Enrichment (existing films with < 5 techniques that gained new sources).
 */
export function pickTechniqueCandidates({
  tech = { films: [] },
  wl = { names: [] },
  nom = { announcements: [] },
  fest = {},
  words = {},
  prof = {},
  feed = [],
  film = [],
  meta = {},
  tv = {},
  maxFilms = 3,
  now = Date.now(),
  allowExtra = null,
} = {}) {
  const YEAR = new Date(now).getUTCFullYear();
  const stories = [
    ...(Array.isArray(feed) ? feed : feed?.items || []),
    ...(Array.isArray(film) ? film : film?.items || []),
  ];

  const dopsByNorm = new Map();
  for (const w of wl.names || []) {
    for (const alias of [w.name, ...(w.hints || [])]) {
      const k = norm(String(alias).replace(/^[a-z]{2}(?:-[a-z]{2})?:/i, ""));
      if (k && !dopsByNorm.has(k)) dopsByNorm.set(k, w);
    }
  }

  const techByKey = new Map();
  const dopFilmCount = new Map();
  for (const f of tech.films || []) {
    techByKey.set(norm(bareTitle(f.t)), f);
    const dk = norm(f.dop);
    dopFilmCount.set(dk, (dopFilmCount.get(dk) || 0) + 1);
  }

  const metaByTitle = new Map();
  for (const m of meta.films || []) {
    if (m?.t && m.y) metaByTitle.set(norm(bareTitle(m.t)), m);
  }

  const resolveYear = (t, w, fallbackYear) => {
    const nt = norm(bareTitle(t));
    const m = metaByTitle.get(nt);
    if (m?.y > 1900) return Number(m.y);
    const hit = (prof?.profiles?.[w.id]?.f || []).find((f) => f[1] > 1900 && norm(bareTitle(f[0])) === nt);
    if (hit) return Number(hit[1]);
    return Number(fallbackYear) > 1900 ? Number(fallbackYear) : YEAR;
  };

  // Series have their own side of the tab: never filed as a film
  const series = new Set((tv.series || []).map((s) => norm(bareTitle(s.t))));

  // --- Group A: Current season (nominations/shortlists, recent festivals, trending) ---
  const groupAMap = new Map();
  const addA = (rawTitle, dopRaw, yearHint, score, why) => {
    const t = bareTitle(String(rawTitle || "").replace(/\s*\(\s*\d{4}\s*\)$/, "")).trim();
    if (!t || techByKey.has(norm(t)) || series.has(norm(t))) return;
    for (const name of splitPeople(dopRaw)) {
      const w = dopsByNorm.get(norm(name));
      if (!w) continue;
      const nt = norm(t);
      const y = resolveYear(t, w, yearHint);
      const cur = groupAMap.get(nt) || { group: "A", mode: "new", t, y, dop: w.name, dopId: w.id, page: metaByTitle.get(nt)?.page || "", score: 0, why: new Set() };
      cur.score += score;
      cur.why.add(why);
      groupAMap.set(nt, cur);
    }
  };

  for (const a of nom?.announcements || []) {
    if (Number(a.year) < YEAR - 1) continue;
    for (const c of a.categories || []) {
      if (!c.camera && !/cinematograph/i.test(c.name || "")) continue;
      for (const n of c.nominees || []) {
        if (n.film && n.cinematographer) addA(n.film, n.cinematographer, n.year || a.year - 1, 8, `${a.id} ${a.stage || "nom"}`);
      }
    }
  }

  for (const e of [...(fest?.festivals || []), ...(fest?.announced || [])]) {
    if (e.media === "TV") continue;
    if (e.end && now - Date.parse(e.end) > 400 * 864e5) continue;
    for (const c of e.cine || []) {
      if (/series|television|\btv\b|episode|reality|documentar/i.test(c.a || "")) continue;
      if (c.film && c.who) addA(c.film, c.who, e.year, 6, `${e.short || e.name} ${e.year}`);
    }
    for (const f of e.films || []) {
      const dop = fest?.filmInfo?.[f.wp]?.dop || f.dop;
      if (f.t && dop) addA(f.t, [].concat(dop).join(", "), e.year, 3, `${e.short || e.name} ${e.year}`);
    }
  }

  // Boost Group A films mentioned in the last 14 days of news
  const recentStories = stories.filter((s) => now - Date.parse(s.p || s.at || 0) < 14 * 864e5);
  const groupAList = [];
  for (const c of groupAMap.values()) {
    const src = collectSourcesForFilm(c.t, c.y, c.dop, c.dopId, { words, stories, allowExtra });
    if (!src.articles.length) continue;
    const recentHits = recentStories.filter((s) => normOf(s.te || s.t || "").includes(norm(c.t).split(" ").sort((a, b) => b.length - a.length)[0] || "") && filmOf(s.te || s.t || "", [[c.t, c.y]], c.dop)).length;
    c.score += Math.min(recentHits * 2, 8) + src.articles.length;
    groupAList.push({ ...c, why: [...c.why], articles: src.articles, more: src.more });
  }
  // Series by a cinematographer of the Watchlist: on air within the last 400 days with the season, older ones after it
  const oldSeries = [];
  for (const s of tv.series || []) {
    if (!s.t || techByKey.has(norm(bareTitle(s.t)))) continue;
    for (const name of s.dop || []) {
      const w = dopsByNorm.get(norm(name)); if (!w) continue;
      const src = collectSourcesForFilm(s.t, s.y, w.name, w.id, { words, stories, allowExtra, tv: true });
      if (!src.articles.length) continue;
      const recent = (s.seasons || []).some((x) => x.s && Math.abs(now - Date.parse(x.s)) < 400 * 864e5);
      (recent ? groupAList : oldSeries).push({ group: recent ? "A" : "B", mode: "new", t: s.t, y: s.y, tv: true, seasons: (s.seasons || []).map((x) => ({ n: x.n, y: Number(String(x.s || "").slice(0, 4)) || 0 })), limited: s.fmt === "limited", img: s.img || "", dop: w.name, dopId: w.id, page: "", score: recent ? 6 + src.articles.length : 20 + src.articles.length * 5, why: ["series"], articles: src.articles, more: src.more });
      break;
    }
  }
  groupAList.sort((a, b) => b.score - a.score || b.articles.length - a.articles.length || b.y - a.y);

  // --- Group B: Watchlist DoPs (prioritizing DoPs with 0 films in techniques.json) ---
  const groupBList = [];
  const seenB = new Set(groupAList.map((x) => norm(x.t)));
  for (const w of wl.names || []) {
    const existingCount = dopFilmCount.get(norm(w.name)) || 0;
    let best = null;
    for (const [t0, y0] of prof?.profiles?.[w.id]?.f || []) {
      const t = bareTitle(t0);
      const y = Number(y0) || 0;
      if (!t || y <= 1900 || techByKey.has(norm(t)) || series.has(norm(t)) || seenB.has(norm(t))) continue;
      const src = collectSourcesForFilm(t, y, w.name, w.id, { words, stories, allowExtra });
      if (!src.articles.length) continue;
      const score = (existingCount === 0 ? 100 : Math.max(0, 40 - existingCount * 15)) + src.articles.length * 5 + (y >= 2000 ? 3 : 1);
      if (!best || score > best.score) {
        best = {
          group: "B",
          mode: "new",
          t,
          y,
          dop: w.name,
          dopId: w.id,
          page: metaByTitle.get(norm(t))?.page || "",
          score,
          why: [existingCount === 0 ? "watchlist-0-films" : "watchlist"],
          articles: src.articles,
          more: src.more,
        };
      }
    }
    if (best) {
      seenB.add(norm(best.t));
      groupBList.push(best);
    }
  }
  groupBList.push(...oldSeries);
  groupBList.sort((a, b) => b.score - a.score || b.articles.length - a.articles.length || b.y - a.y);

  // --- Enrichment: Existing films with < 5 techniques that have new unreferenced sources ---
  const enrichList = [];
  for (const f of tech.films || []) {
    if ((f.k || []).length >= 5) continue;
    const w = dopsByNorm.get(norm(f.dop));
    if (!w) continue;
    const usedUrls = new Set();
    for (const k of f.k || []) for (const [, u] of k.src || []) usedUrls.add(u);
    const src = collectSourcesForFilm(f.t, f.y, w.name, w.id, { words, stories, existingUrls: usedUrls, allowExtra, tv: Boolean(f.tv) });
    if (!src.articles.length) continue;
    enrichList.push({
      group: "enrich",
      mode: "enrich",
      t: f.t,
      y: f.y,
      dop: f.dop,
      dopId: w.id,
      page: f.page || "",
      ...(f.tv ? { tv: true, label: f.tv, sn: f.sn || 0 } : {}),
      existingCount: (f.k || []).length,
      score: (5 - (f.k || []).length) * 10 + src.articles.length * 3,
      why: [`enrich (<5 techniques: ${(f.k || []).length})`],
      articles: src.articles,
      more: src.more,
    });
  }
  enrichList.sort((a, b) => b.score - a.score || a.existingCount - b.existingCount);

  // Alternate Group A, Group B, Enrichment (rotating starting slot by day-of-year so neither starves)
  const daySlot = Math.floor(now / 86400000) % 2;
  const buckets = daySlot === 0 ? [groupAList, groupBList, enrichList] : [groupBList, groupAList, enrichList];
  const picked = [];
  const pickedKeys = new Set();
  let round = 0;
  while (picked.length < maxFilms && round < 60) {
    let added = false;
    for (const bucket of buckets) {
      if (picked.length >= maxFilms) break;
      const next = bucket.find((c) => !pickedKeys.has(norm(c.t)));
      if (next) {
        pickedKeys.add(norm(next.t));
        picked.push(next);
        added = true;
      }
    }
    if (!added) break;
    round++;
  }
  return picked;
}
