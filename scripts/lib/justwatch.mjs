// JustWatch streaming/digital availability lookup & New/Upcoming discovery (Movies + Prestige TV Series)
// via public JustWatch GraphQL API (powers justwatch.com/us/new and justwatch.com/us/upcoming).
// Zero dependencies, no login required; extracts direct streaming URLs (standardWebURL) and excludes CINEMA tickets.

import { cleanFilmTitle, norm } from "./home-video-status.mjs";

export const JUSTWATCH_API = "https://apis.justwatch.com/graphql";
const JW_IMG_BASE = "https://images.justwatch.com";

const JW_SEARCH_QUERY = `query GetSuggestedTitles($country: Country!, $language: Language!, $first: Int!, $filter: TitleFilter) {
  popularTitles(country: $country, first: $first, filter: $filter) {
    edges {
      node {
        id
        objectType
        content(country: $country, language: $language) {
          title
          originalReleaseYear
          fullPath
          externalIds { imdbId tmdbId }
        }
        offers(country: $country, platform: WEB) {
          monetizationType
          presentationType
          availableFromTime
          dateCreated
          standardWebURL
          package { clearName }
        }
      }
    }
  }
}`;

const JW_NEW_MOVIES_QUERY = `query GetNewMovies($country: Country!, $language: Language!, $first: Int!, $filter: TitleFilter) {
  newTitles(country: $country, first: $first, filter: $filter) {
    edges {
      node {
        id
        objectType
        content(country: $country, language: $language) {
          title
          originalReleaseYear
          originalReleaseDate
          posterUrl
          externalIds { imdbId tmdbId }
          scoring { imdbScore imdbVotes tomatoMeter }
          genres { shortName }
        }
        offers(country: $country, platform: WEB) {
          monetizationType
          availableFromTime
          dateCreated
          standardWebURL
          package { clearName }
        }
      }
    }
  }
}`;

const JW_NEW_SHOWS_QUERY = `query GetNewShows($country: Country!, $language: Language!, $first: Int!, $filter: TitleFilter) {
  newTitles(country: $country, first: $first, filter: $filter) {
    edges {
      node {
        id
        objectType
        ... on Season {
          content(country: $country, language: $language) {
            title
            seasonNumber
            originalReleaseYear
            originalReleaseDate
            posterUrl
            scoring { imdbScore imdbVotes tomatoMeter }
          }
          show {
            id
            content(country: $country, language: $language) {
              title
              originalReleaseYear
              posterUrl
              externalIds { imdbId tmdbId }
              scoring { imdbScore imdbVotes tomatoMeter }
              genres { shortName }
            }
          }
        }
        offers(country: $country, platform: WEB) {
          monetizationType
          availableFromTime
          dateCreated
          standardWebURL
          package { clearName }
        }
      }
    }
  }
}`;

const JW_UPCOMING_QUERY = `query GetUpcoming($country: Country!, $language: Language!, $first: Int!, $filter: TitleFilter) {
  popularTitles(country: $country, first: $first, filter: $filter, sortBy: POPULAR) {
    edges {
      node {
        id
        objectType
        content(country: $country, language: $language) {
          title
          originalReleaseYear
          originalReleaseDate
          posterUrl
          externalIds { imdbId tmdbId }
          scoring { imdbScore imdbVotes tomatoMeter }
          genres { shortName }
          upcomingReleases {
            releaseDate
            package { clearName }
          }
        }
        offers(country: $country, platform: WEB) {
          monetizationType
          availableFromTime
          dateCreated
          standardWebURL
          package { clearName }
        }
      }
    }
  }
}`;

const DIGITAL_TYPES = new Set(["FLATRATE", "RENT", "BUY", "FREE", "ADS"]);
const TYPE_PRIORITY = { FLATRATE: 0, FREE: 1, ADS: 2, RENT: 3, BUY: 4 };
const CHANNEL_WRAPPER_RE = /\s+(?:Amazon|Apple TV|Roku Premium|Spectrum On Demand)\s+Channel$/i;
const PRESTIGE_TV_NET = /\b(hbo|max|fx|hulu|apple tv|amc|showtime|a24|mubi|bbc|britbox|criterion|netflix)\b/i;
const EXCLUDE_TV_GENRES = new Set(["rly", "fml", "spt", "kid"]);
const GENRE_MAP = {
  act: "Action", ani: "Animation", cmy: "Comedy", crm: "Crime", doc: "Documentary",
  drm: "Drama", eur: "European", fnt: "Fantasy", hst: "History", hrr: "Horror",
  msc: "Music", mys: "Mystery", rma: "Romance", scf: "Sci-Fi", trl: "Thriller",
  war: "War", wst: "Western",
};

function safeHttps(u) {
  const s = String(u || "").trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : "";
}

function jwPoster(p) {
  const s = String(p || "").trim();
  if (!s) return "";
  if (/^https:\/\//i.test(s)) return s;
  return JW_IMG_BASE + s.replace("{profile}", "s332").replace("{format}", "jpg");
}

// Sellers of discs: JustWatch lists them beside the digital shops ("Amazon DVD / Blu-ray", Barnes & Noble, which sold
// "Artificial Flowers" under the film Artificial)
const DISC_SELLER = /dvd|blu-?ray|barnes|walmart(?! on demand)|target\b|best buy|gruv/i;
/** The first day the film could be watched at home, or "". A shop's own start time counts; the day JustWatch first saw
 *  an offer counts only for a subscription or a rental, because a film on pre-order is listed for sale weeks before.
 *  Dates before the film's own release are leftovers of another edition. */
export function homeDate(offers, { after = "" } = {}) {
  const L = [];
  for (const o of offers || []) {
    const mt = String(o?.monetizationType || "").toUpperCase(); if (!DIGITAL_TYPES.has(mt) || DISC_SELLER.test(o.package?.clearName || "")) continue;
    const from = String(o.availableFromTime || "").slice(0, 10), seen = String(o.dateCreated || "").slice(0, 10), ok = (d) => /^20\d{2}-\d{2}-\d{2}$/.test(d) && (!after || d >= after);
    if (ok(from)) L.push(from); else if (mt !== "BUY" && ok(seen)) L.push(seen);
  }
  return L.sort()[0] || "";
}

/** Extract clean, deduplicated digital streaming offers with direct URLs (excluding CINEMA tickets and redundant channel wrappers) */
export function extractDigitalOffers(offers) {
  const digital = (Array.isArray(offers) ? offers : [])
    .filter((o) => o && DIGITAL_TYPES.has(String(o.monetizationType || "").toUpperCase()) && o.package && o.package.clearName && !DISC_SELLER.test(o.package.clearName))
    .sort((a, b) => (TYPE_PRIORITY[a.monetizationType] ?? 9) - (TYPE_PRIORITY[b.monetizationType] ?? 9));

  const primaryNames = new Set(
    digital
      .map((o) => String(o.package.clearName || "").trim())
      .filter((n) => n && !CHANNEL_WRAPPER_RE.test(n))
      .map((n) => n.toLowerCase())
  );

  const seen = new Set();
  const providers = [];
  const links = [];
  const flatrate = [];
  const rentBuy = [];

  for (const o of digital) {
    const rawName = String(o.package.clearName || "").trim();
    if (!rawName) continue;
    // Skip redundant channel wrappers (e.g. "HBO Max Amazon Channel") when the base service ("HBO Max") is present
    const stripped = rawName.replace(CHANNEL_WRAPPER_RE, "").trim();
    if (stripped !== rawName && primaryNames.has(stripped.toLowerCase())) continue;

    const key = rawName.toLowerCase();
    const mt = String(o.monetizationType || "").toUpperCase();
    const url = safeHttps(o.standardWebURL);
    if (mt === "FLATRATE" && !flatrate.some((x) => x.toLowerCase() === key)) flatrate.push(rawName);
    if ((mt === "RENT" || mt === "BUY") && !rentBuy.some((x) => x.toLowerCase() === key)) rentBuy.push(rawName);

    if (!seen.has(key)) {
      seen.add(key);
      providers.push(rawName);
      links.push({ n: rawName, ...(url ? { u: url } : {}) });
    } else if (url) {
      const existing = links.find((x) => x.n.toLowerCase() === key);
      if (existing && !existing.u) existing.u = url;
    }
  }

  return {
    ok: providers.length > 0,
    providers: providers.slice(0, 8),
    links: links.slice(0, 8),
    flatrate: flatrate.slice(0, 6),
    rentBuy: rentBuy.slice(0, 6),
  };
}

export function parseJustWatchResponse(data, film) {
  const edges = (data && data.data && data.data.popularTitles && data.data.popularTitles.edges) || [];
  if (!edges.length || !film) return { ok: false, providers: [], links: [], flatrate: [], rentBuy: [] };

  const wantType = film.media === "tv" ? "SHOW" : "MOVIE";
  const wantImdb = String(film.imdb || "").trim().toLowerCase();
  const wantTitle = norm(cleanFilmTitle(film.t || ""));
  const wantAlt = norm(cleanFilmTitle(film.ot || ""));
  const wantYear = Number(film.y || 0);
  const multiWord = wantTitle.split(/\s+/).filter(Boolean).length >= 2;

  let matched = null;
  for (const edge of edges) {
    const node = edge && edge.node;
    if (!node || node.objectType !== wantType) continue;
    const c = node.content || {};
    const ext = c.externalIds || {};
    const nodeImdb = String(ext.imdbId || "").trim().toLowerCase();
    const nodeTitle = norm(cleanFilmTitle(c.title || ""));
    const nodeYear = Number(c.originalReleaseYear || 0);

    if (wantImdb && nodeImdb) {
      if (nodeImdb === wantImdb) { matched = node; break; }
      continue;
    }
    const titleMatches = nodeTitle && (nodeTitle === wantTitle || (wantAlt && nodeTitle === wantAlt));
    if (!titleMatches) continue;
    if (wantYear && nodeYear) {
      const diff = Math.abs(nodeYear - wantYear);
      if (diff === 0 || (multiWord && diff <= 1)) { matched = node; break; }
    } else if (!wantYear) {
      matched = node;
      break;
    }
  }

  if (!matched) return { ok: false, providers: [], links: [], flatrate: [], rentBuy: [] };
  const out = extractDigitalOffers(matched.offers), date = homeDate(matched.offers, { after: film.th || (wantYear ? wantYear + "-01-01" : "") });
  if (date) out.date = date;
  return out;
}

export async function lookupJustWatch(film, fetchJSON, { country = "US", language = "en", today = "" } = {}) {
  const q = cleanFilmTitle(film && film.t);
  if (!q || typeof fetchJSON !== "function") {
    return { ok: false, providers: [], links: [], flatrate: [], rentBuy: [], checkedAt: today };
  }
  const objectTypes = film && film.media === "tv" ? ["SHOW"] : ["MOVIE"];
  try {
    const data = await fetchJSON(JUSTWATCH_API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operationName: "GetSuggestedTitles",
        variables: { country, language, first: 8, filter: { searchQuery: q, objectTypes } },
        query: JW_SEARCH_QUERY,
      }),
    });
    if (!data || !data.data) return { ok: false, error: true, providers: [], links: [], flatrate: [], rentBuy: [], checkedAt: today };
    const parsed = parseJustWatchResponse(data, film);
    return { ...parsed, checkedAt: today };
  } catch {
    return { ok: false, error: true, providers: [], links: [], flatrate: [], rentBuy: [], checkedAt: today };
  }
}

export function applyJustWatch(film, jw, today = "") {
  if (!film || !jw) return false;
  const providers = Array.isArray(jw.providers) ? jw.providers.filter(Boolean) : [];
  const links = Array.isArray(jw.links) ? jw.links.filter((x) => x && x.n) : providers.map((n) => ({ n }));
  const flatrate = Array.isArray(jw.flatrate) ? jw.flatrate.filter(Boolean) : [];
  const rentBuy = Array.isArray(jw.rentBuy) ? jw.rentBuy.filter(Boolean) : [];
  film.jw = {
    providers,
    ...(links.length ? { links } : {}),
    ...(flatrate.length ? { flatrate } : {}),
    ...(rentBuy.length ? { rentBuy } : {}),
    ...(jw.date ? { date: jw.date } : {}),
    checkedAt: jw.checkedAt || today,
  };
  if (!providers.length) return false;

  const topOn = providers.slice(0, 3).join(", ");
  // Two calendars, the earlier day counts (27 Dec 2026): JustWatch's own date fills a film When To Stream has no date
  // for, and replaces a later one. Offers for sale only, without a date, are pre-orders: they say nothing yet.
  const known = [film.pvod, film.vod && film.vod.date].filter(Boolean).sort()[0] || "";
  if (!known && !jw.date && !flatrate.length) return false;
  if (!known || (film.media !== "tv" && jw.date && jw.date < known)) {
    if (known) delete film.pvod;
    film.vod = {
      date: jw.date || today || new Date().toISOString().slice(0, 10),
      type: flatrate.length ? "SVOD" : "PVOD",
      on: topOn,
      src: "justwatch",
    };
    return true;
  }
  if (film.vod && !film.vod.on) {
    film.vod.on = topOn;
  }
  return false;
}

/** Strict prestige gate for TV Series discovered from JustWatch New & Upcoming */
export function isPrestigeTvSeries({ scoring, genres, providers, upcoming }) {
  const gCodes = (genres || []).map((g) => String((g && g.shortName) || g || "").toLowerCase());
  if (gCodes.some((c) => EXCLUDE_TV_GENRES.has(c))) return false;
  const ir = Number((scoring && scoring.imdbScore) || 0);
  const iv = Number((scoring && scoring.imdbVotes) || 0);
  const rt = Number((scoring && scoring.tomatoMeter) || 0);
  // Reject poorly reviewed shows even on prestige networks
  if ((ir > 0 && ir < 6.8 && iv >= 1000) || (rt > 0 && rt < 65)) return false;
  if (ir >= 7.5 && iv >= 2500) return true;
  if (rt >= 85 && (ir === 0 || ir >= 7.0)) return true;
  const onPrestige = (providers || []).some((p) => PRESTIGE_TV_NET.test(p));
  if (onPrestige && ((ir >= 7.2 && iv >= 1000) || rt >= 80 || (upcoming && !ir))) return true;
  return false;
}

/** Strict quality gate for Movies discovered from JustWatch New & Upcoming */
export function isQualityJwMovie({ scoring }) {
  const ir = Number((scoring && scoring.imdbScore) || 0);
  const iv = Number((scoring && scoring.imdbVotes) || 0);
  const rt = Number((scoring && scoring.tomatoMeter) || 0);
  if ((ir > 0 && ir < 6.5 && iv >= 500) || (rt > 0 && rt < 65)) return false;
  return (ir >= 7.2 && iv >= 3000) || (rt >= 82 && (ir === 0 || ir >= 6.8));
}

function mapGenres(genres) {
  return (genres || [])
    .map((g) => GENRE_MAP[String((g && g.shortName) || g || "").toLowerCase()] || "")
    .filter(Boolean)
    .slice(0, 3);
}

/** Discover curated 2026+ VOD Movies & Prestige TV Series from JustWatch US New & Upcoming */
export async function fetchJustWatchDiscovery(fetchJSON, { today = "", country = "US", language = "en" } = {}) {
  if (typeof fetchJSON !== "function") return { movies: [], series: [] };
  const post = async (operationName, query, variables) => {
    try {
      const d = await fetchJSON(JUSTWATCH_API, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operationName, query, variables }),
      });
      return (d && d.data) || null;
    } catch {
      return null;
    }
  };

  const [newMov, newShow, upAll] = await Promise.all([
    post("GetNewMovies", JW_NEW_MOVIES_QUERY, { country, language, first: 40, filter: { objectTypes: ["MOVIE"], releaseYear: { min: 2026 } } }),
    post("GetNewShows", JW_NEW_SHOWS_QUERY, { country, language, first: 40, filter: { objectTypes: ["SHOW"], releaseYear: { min: 2026 } } }),
    post("GetUpcoming", JW_UPCOMING_QUERY, { country, language, first: 40, filter: { objectTypes: ["MOVIE", "SHOW"], releaseYear: { min: 2026 } } }),
  ]);

  const movies = [];
  const series = [];
  const seenM = new Set();
  const seenS = new Set();

  // 1. JustWatch /us/new Movies (2026+)
  for (const edge of (newMov && newMov.newTitles && newMov.newTitles.edges) || []) {
    const n = edge && edge.node;
    const c = n && n.content;
    if (!c || !c.title) continue;
    const dig = extractDigitalOffers(n.offers);
    if (!dig.ok) continue; // skip cinema-only movies
    if (!isQualityJwMovie({ scoring: c.scoring })) continue;
    const imdb = String((c.externalIds && c.externalIds.imdbId) || "").trim();
    const y = Number(c.originalReleaseYear || 2026);
    if (y < 2026) continue;
    const key = imdb || `${norm(c.title)}|${y}`;
    if (seenM.has(key)) continue;
    seenM.add(key);
    const vodDate = /^\d{4}-\d{2}-\d{2}$/.test(String(c.originalReleaseDate || "").slice(0, 10))
      ? String(c.originalReleaseDate).slice(0, 10)
      : today;
    movies.push({
      t: cleanFilmTitle(c.title),
      y,
      imdb,
      img: jwPoster(c.posterUrl),
      g: mapGenres(c.genres),
      sig: {
        ...(c.scoring && c.scoring.imdbScore ? { imdbRating: c.scoring.imdbScore } : {}),
        ...(c.scoring && c.scoring.imdbVotes ? { imdbVotes: c.scoring.imdbVotes } : {}),
        ...(c.scoring && c.scoring.tomatoMeter ? { rt: c.scoring.tomatoMeter } : {}),
      },
      vod: {
        date: vodDate <= today ? vodDate : today,
        type: dig.flatrate.length ? "SVOD" : "PVOD",
        on: dig.providers.slice(0, 3).join(", "),
        src: "justwatch",
      },
      jw: { ...dig, checkedAt: today },
      cats: ["acclaimed"],
      src: "justwatch-new",
    });
  }

  // 2. JustWatch /us/new TV Seasons (2026 prestige series)
  for (const edge of (newShow && newShow.newTitles && newShow.newTitles.edges) || []) {
    const n = edge && edge.node;
    const sc = n && n.content;
    const sh = n && n.show && n.show.content;
    if (!sh || !sh.title) continue;
    const dig = extractDigitalOffers(n.offers);
    const scoring = (sh.scoring && (sh.scoring.imdbScore || sh.scoring.tomatoMeter)) ? sh.scoring : (sc && sc.scoring);
    if (!dig.ok || !isPrestigeTvSeries({ scoring, genres: sh.genres, providers: dig.providers, upcoming: false })) continue;
    const imdb = String((sh.externalIds && sh.externalIds.imdbId) || "").trim();
    const seasonNum = Number((sc && sc.seasonNumber) || 0);
    const y = Number((sc && sc.originalReleaseYear) || sh.originalReleaseYear || 2026);
    if (y < 2026) continue;
    const key = imdb || `${norm(sh.title)}|${y}`;
    if (seenS.has(key)) continue;
    seenS.add(key);
    const dRaw = String((sc && sc.originalReleaseDate) || "").slice(0, 10);
    const vodDate = /^\d{4}-\d{2}-\d{2}$/.test(dRaw) ? dRaw : today;
    series.push({
      t: cleanFilmTitle(sh.title),
      y,
      media: "tv",
      ...(seasonNum > 0 ? { season: `S${seasonNum}` } : {}),
      imdb,
      img: jwPoster((sc && sc.posterUrl) || sh.posterUrl),
      g: mapGenres(sh.genres),
      sig: {
        ...(scoring && scoring.imdbScore ? { imdbRating: scoring.imdbScore } : {}),
        ...(scoring && scoring.imdbVotes ? { imdbVotes: scoring.imdbVotes } : {}),
        ...(scoring && scoring.tomatoMeter ? { rt: scoring.tomatoMeter } : {}),
      },
      vod: {
        date: vodDate,
        type: dig.flatrate.length ? "SVOD" : "PVOD",
        on: dig.providers.slice(0, 3).join(", "),
        src: "justwatch",
      },
      jw: { ...dig, checkedAt: today },
      cats: ["acclaimed"],
      src: "justwatch-new",
    });
  }

  // 3. JustWatch /us/upcoming (Movies & Prestige TV Series with upcomingReleases)
  for (const edge of (upAll && upAll.popularTitles && upAll.popularTitles.edges) || []) {
    const n = edge && edge.node;
    const c = n && n.content;
    if (!c || !c.title) continue;
    const isTv = n.objectType === "SHOW";
    const dig = extractDigitalOffers(n.offers);
    const upRel = (Array.isArray(c.upcomingReleases) ? c.upcomingReleases : [])
      .filter((u) => u && /^\d{4}-\d{2}-\d{2}/.test(String(u.releaseDate || "")))
      .sort((a, b) => String(a.releaseDate).localeCompare(String(b.releaseDate)))[0];
    const upDate = upRel ? String(upRel.releaseDate).slice(0, 10) : "";
    const upPkg = upRel && upRel.package && upRel.package.clearName ? String(upRel.package.clearName).trim() : "";
    const providers = dig.providers.length ? dig.providers : (upPkg ? [upPkg] : []);
    if (!providers.length && !upDate) continue;

    const imdb = String((c.externalIds && c.externalIds.imdbId) || "").trim();
    const y = Number(c.originalReleaseYear || 2026);
    if (y < 2026) continue;

    if (isTv) {
      if (!isPrestigeTvSeries({ scoring: c.scoring, genres: c.genres, providers, upcoming: Boolean(upDate && upDate > today) })) continue;
      const key = imdb || `${norm(c.title)}|${y}`;
      if (seenS.has(key)) continue;
      seenS.add(key);
      const dRaw = String(c.originalReleaseDate || "").slice(0, 10);
      const vodDate = upDate || (/^\d{4}-\d{2}-\d{2}$/.test(dRaw) ? dRaw : today);
      series.push({
        t: cleanFilmTitle(c.title),
        y,
        media: "tv",
        imdb,
        img: jwPoster(c.posterUrl),
        g: mapGenres(c.genres),
        sig: {
          ...(c.scoring && c.scoring.imdbScore ? { imdbRating: c.scoring.imdbScore } : {}),
          ...(c.scoring && c.scoring.imdbVotes ? { imdbVotes: c.scoring.imdbVotes } : {}),
          ...(c.scoring && c.scoring.tomatoMeter ? { rt: c.scoring.tomatoMeter } : {}),
        },
        vod: {
          date: vodDate,
          type: dig.flatrate.length || upPkg ? "SVOD" : "PVOD",
          on: providers.slice(0, 3).join(", "),
          src: "justwatch",
        },
        jw: {
          providers,
          links: dig.links.length ? dig.links : providers.map((p) => ({ n: p })),
          ...(dig.flatrate.length ? { flatrate: dig.flatrate } : {}),
          ...(dig.rentBuy.length ? { rentBuy: dig.rentBuy } : {}),
          checkedAt: today,
        },
        cats: ["acclaimed"],
        src: upDate && upDate > today ? "justwatch-upcoming" : "justwatch-new",
      });
    } else if (upDate && upDate > today && isQualityJwMovie({ scoring: c.scoring })) {
      const key = imdb || `${norm(c.title)}|${y}`;
      if (seenM.has(key)) continue;
      seenM.add(key);
      movies.push({
        t: cleanFilmTitle(c.title),
        y,
        imdb,
        img: jwPoster(c.posterUrl),
        g: mapGenres(c.genres),
        sig: {
          ...(c.scoring && c.scoring.imdbScore ? { imdbRating: c.scoring.imdbScore } : {}),
          ...(c.scoring && c.scoring.imdbVotes ? { imdbVotes: c.scoring.imdbVotes } : {}),
          ...(c.scoring && c.scoring.tomatoMeter ? { rt: c.scoring.tomatoMeter } : {}),
        },
        vod: {
          date: upDate,
          type: "SVOD",
          on: providers.slice(0, 3).join(", "),
          src: "justwatch",
        },
        jw: {
          providers,
          links: dig.links.length ? dig.links : providers.map((p) => ({ n: p })),
          checkedAt: today,
        },
        cats: ["acclaimed"],
        src: "justwatch-upcoming",
      });
    }
  }

  return { movies, series };
}

const JW_SHOW_QUERY = `query GetSuggestedTitles($country: Country!, $language: Language!, $first: Int!, $filter: TitleFilter) {
  popularTitles(country: $country, first: $first, filter: $filter) { edges { node {
    objectType
    content(country: $country, language: $language) { title originalReleaseYear externalIds { imdbId } scoring { tomatoMeter } credits { role name } }
    offers(country: $country, platform: WEB) { monetizationType availableFromTime dateCreated standardWebURL package { clearName } }
  } } }
}`;
/** One series: {rt, dir, links}, null when JustWatch does not know it, undefined when it could not be asked */
export async function lookupShow({ t, y, im }, fetchJSON, { country = "US", language = "en" } = {}) {
  let d;
  try { d = await fetchJSON(JUSTWATCH_API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operationName: "GetSuggestedTitles", query: JW_SHOW_QUERY, variables: { country, language, first: 6, filter: { searchQuery: t, objectTypes: ["SHOW"] } } }) }); } catch { return undefined; }
  if (!d?.data) return undefined;
  const L = (d.data.popularTitles?.edges || []).map((e) => e?.node).filter((n) => n?.objectType === "SHOW" && n.content), id = (n) => n.content.externalIds?.imdbId || "";
  const n = (im && L.find((x) => id(x) === im)) || L.find((x) => !(im && id(x)) && norm(x.content.title) === norm(t) && y && Math.abs((x.content.originalReleaseYear || 0) - y) <= 1);
  if (!n) return null;
  const c = n.content, off = extractDigitalOffers((n.offers || []).filter((o) => o.monetizationType !== "BUY" && o.monetizationType !== "RENT"));
  return { rt: c.scoring?.tomatoMeter ? Math.round(c.scoring.tomatoMeter) + "%" : "", dir: [...new Set((c.credits || []).filter((x) => x.role === "DIRECTOR").map((x) => x.name))], links: off.links.slice(0, 4) };
}
