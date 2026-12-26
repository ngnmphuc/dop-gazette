// JustWatch streaming/digital availability lookup via public JustWatch GraphQL API.
// Zero dependencies, no login required; matches strictly by IMDb ID or exact title + release year,
// and filters out CINEMA ticket offers (keeping FLATRATE, RENT, BUY, FREE, ADS).

import { cleanFilmTitle, norm } from "./home-video-status.mjs";

export const JUSTWATCH_API = "https://apis.justwatch.com/graphql";

const JW_QUERY = `query GetSuggestedTitles($country: Country!, $language: Language!, $first: Int!, $filter: TitleFilter) {
  popularTitles(country: $country, first: $first, filter: $filter) {
    edges {
      node {
        id
        objectType
        content(country: $country, language: $language) {
          title
          originalReleaseYear
          externalIds {
            imdbId
            tmdbId
          }
        }
        offers(country: $country, platform: WEB) {
          monetizationType
          presentationType
          package {
            clearName
          }
        }
      }
    }
  }
}`;

const DIGITAL_TYPES = new Set(["FLATRATE", "RENT", "BUY", "FREE", "ADS"]);
const TYPE_PRIORITY = { FLATRATE: 0, FREE: 1, ADS: 2, RENT: 3, BUY: 4 };

export function parseJustWatchResponse(data, film) {
  const edges = (data && data.data && data.data.popularTitles && data.data.popularTitles.edges) || [];
  if (!edges.length || !film) return { ok: false, providers: [], flatrate: [], rentBuy: [] };

  const wantImdb = String(film.imdb || "").trim().toLowerCase();
  const wantTitle = norm(cleanFilmTitle(film.t || ""));
  const wantAlt = norm(cleanFilmTitle(film.ot || ""));
  const wantYear = Number(film.y || 0);
  const multiWord = wantTitle.split(/\s+/).filter(Boolean).length >= 2;

  let matched = null;
  for (const edge of edges) {
    const node = edge && edge.node;
    if (!node || node.objectType !== "MOVIE") continue;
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

  if (!matched) return { ok: false, providers: [], flatrate: [], rentBuy: [] };

  const offers = Array.isArray(matched.offers) ? matched.offers : [];
  const digital = offers
    .filter((o) => o && DIGITAL_TYPES.has(String(o.monetizationType || "").toUpperCase()) && o.package && o.package.clearName)
    .sort((a, b) => (TYPE_PRIORITY[a.monetizationType] ?? 9) - (TYPE_PRIORITY[b.monetizationType] ?? 9));

  const seen = new Set();
  const providers = [];
  const flatrate = [];
  const rentBuy = [];
  for (const o of digital) {
    const name = String(o.package.clearName).trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const mt = String(o.monetizationType || "").toUpperCase();
    if (mt === "FLATRATE" && !flatrate.some((x) => x.toLowerCase() === key)) flatrate.push(name);
    if ((mt === "RENT" || mt === "BUY") && !rentBuy.some((x) => x.toLowerCase() === key)) rentBuy.push(name);
    if (!seen.has(key)) {
      seen.add(key);
      providers.push(name);
    }
  }

  return {
    ok: providers.length > 0,
    providers: providers.slice(0, 8),
    flatrate: flatrate.slice(0, 6),
    rentBuy: rentBuy.slice(0, 6),
  };
}

export async function lookupJustWatch(film, fetchJSON, { country = "US", language = "en", today = "" } = {}) {
  const q = cleanFilmTitle(film && film.t);
  if (!q || typeof fetchJSON !== "function") {
    return { ok: false, providers: [], flatrate: [], rentBuy: [], checkedAt: today };
  }
  try {
    const data = await fetchJSON(JUSTWATCH_API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operationName: "GetSuggestedTitles",
        variables: { country, language, first: 8, filter: { searchQuery: q, objectTypes: ["MOVIE"] } },
        query: JW_QUERY,
      }),
    });
    if (!data || !data.data) return { ok: false, error: true, providers: [], flatrate: [], rentBuy: [], checkedAt: today };
    const parsed = parseJustWatchResponse(data, film);
    return { ...parsed, checkedAt: today };
  } catch {
    return { ok: false, error: true, providers: [], flatrate: [], rentBuy: [], checkedAt: today };
  }
}

export function applyJustWatch(film, jw, today = "") {
  if (!film || !jw) return false;
  const providers = Array.isArray(jw.providers) ? jw.providers.filter(Boolean) : [];
  const flatrate = Array.isArray(jw.flatrate) ? jw.flatrate.filter(Boolean) : [];
  const rentBuy = Array.isArray(jw.rentBuy) ? jw.rentBuy.filter(Boolean) : [];
  film.jw = {
    providers,
    ...(flatrate.length ? { flatrate } : {}),
    ...(rentBuy.length ? { rentBuy } : {}),
    checkedAt: jw.checkedAt || today,
  };
  if (!providers.length) return false;

  const topOn = providers.slice(0, 3).join(", ");
  // Auto-promote films missing a WhenToStream VOD date once JustWatch confirms digital availability
  if (!film.pvod && !(film.vod && film.vod.date)) {
    film.vod = {
      date: today || new Date().toISOString().slice(0, 10),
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
