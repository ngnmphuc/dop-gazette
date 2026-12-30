// Deterministic multi-year screenplay enrichment & tagging (0 Gemini calls).
// Shared by scripts/fetch-screenplays.mjs and scripts/screenplay-catalog.mjs.
import fs from "node:fs";
import path from "node:path";

export const FILM_TAGS = ["screenplay-award", "best-picture", "cinematography-award", "watchlist-dop", "box-office"];
export const SERIES_TAGS = ["screenplay-award", "best-series", "cinematography-award", "watchlist-dop", "acclaimed"];

export function normKey(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s*\((?:\d{4}\s+)?(?:american|british|french|tv|television|miniseries|series)?\s*(?:film|series)?\)$/i, "")
    .replace(/['’]/g, "")
    .replace(/&/g, "and")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function asArray(v) {
  return Array.isArray(v) ? v : v ? [v] : [];
}

function readJsonSafe(filePath, fallback = {}) {
  try {
    if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {}
  return fallback;
}

export function classifyAwardCategory(category, isTvEvent = false) {
  const cat = String(category || "").trim();
  if (!cat) return null;
  const tvCat = isTvEvent || /\b(?:television|tv|series|miniseries|episode|pilot|limited\s+series|drama\s+series|comedy\s+series)\b/i.test(cat);

  // Exclude short films, student, animated-only, variety, reality, talk shows, documentary-only when not feature/series
  if (/\b(?:short\s+film|student|reality|talk\s+show|variety|game\s+show|soap)\b/i.test(cat)) return null;

  // 1. Screenplay / Writing
  if (/(?:screen\s?play|\bbest\s+script\b|best\s+writing|outstanding\s+writing|best\s+scenari[oó]|writing\s+for\s+a|teleplay)/i.test(cat) && !/\bcasting\b/i.test(cat)) {
    return { kind: "screenplay", media: tvCat ? "series" : "film" };
  }

  // 2. Cinematography
  if (/(?:cinematography|golden\s+frog|silver\s+frog|bronze\s+frog|best\s+photography|best\s+lensing|camera\s+prize)/i.test(cat)) {
    return { kind: "cinematography", media: tvCat ? "series" : "film" };
  }

  // 3. Best Series (TV)
  if (tvCat) {
    if (
      /^(?:best|outstanding)\s+(?:drama|comedy|limited|miniseries|anthology|television|tv)?\s*series\b|^best\s+series\b|^grand\s+prize\b|^peabody/i.test(cat) &&
      !/\b(?:actor|actress|supporting|guest|directing|editing|music|score|sound|casting|animated|costume|hair|makeup|visual|stunt)\b/i.test(cat)
    ) {
      return { kind: "best-series", media: "series" };
    }
    return null;
  }

  // 4. Best Picture / Top Festival Grand Prize (Film)
  if (
    /^(?:best\s+(?:picture|film|motion\s+picture|feature)|outstanding\s+british\s+film|palme\s+d['’]or|golden\s+lion|golden\s+bear|grand\s+jury\s+prize|golden\s+leopard|golden\s+shell|crystal\s+globe|people['’]s\s+choice\s+award|grand\s+prix)/i.test(cat) &&
    !/\b(?:editing|short|documentary|animated|foreign|international|debut|first|music|score|sound|costume|hair|makeup|visual|stunt|actor|actress|casting)\b/i.test(cat)
  ) {
    return { kind: "best-picture", media: "film" };
  }

  return null;
}

export function isAcclaimedSeries(s) {
  if (!s) return false;
  if (String(s.why || "").toLowerCase() === "acclaimed") return true;
  const ir = Number(s.ir || s.imdbRating || 0);
  const iv = Number(s.iv || s.imdbVotes || 0);
  const rt = parseInt(String(s.rt || "").replace(/[^\d]/g, ""), 10) || 0;
  if (ir >= 8.0 && iv >= 5000) return true;
  if (ir >= 7.8 && iv >= 10000) return true;
  if (rt >= 85 && (iv >= 5000 || ir >= 7.4)) return true;
  if (iv >= 50000 && ir >= 7.5) return true;
  return false;
}

function mergeAwardList(lists) {
  const map = new Map();
  for (const list of lists) {
    for (const a of list || []) {
      if (!a || !a.award) continue;
      const status = a.status === "winner" || a.won === true || a.won === 1 ? "winner" : "nominee";
      const normalized = {
        award: String(a.award),
        year: Number(a.year) || null,
        category: String(a.category || ""),
        status,
        won: status === "winner",
      };
      const id = [normKey(normalized.award), normKey(normalized.category), normalized.year || ""].join("|");
      const prev = map.get(id);
      if (!prev || (normalized.status === "winner" && prev.status !== "winner")) {
        map.set(id, normalized);
      }
    }
  }
  return [...map.values()].sort(
    (a, b) => (b.status === "winner" ? 1 : 0) - (a.status === "winner" ? 1 : 0) || (b.year || 0) - (a.year || 0) || a.award.localeCompare(b.award, "en")
  );
}

export function createScreenplayIndex({ rootDir, dataDir }) {
  const readData = (name, fallback = {}) => readJsonSafe(path.join(dataDir, name + ".json"), fallback);
  const readCfg = (name, fallback = {}) => readJsonSafe(path.join(rootDir, "config", name + ".json"), fallback);

  const registry = readCfg("screenplay-catalog", {});
  const nomCfg = readCfg("festival-nominations", { announcements: [] });
  const wl = readData("watchlist", readJsonSafe(path.join(rootDir, "data", "watchlist.json"), { names: [] }));
  const roster = new Map((wl.names || []).map((w) => [w.id, w.name]));
  const wlNames = new Map([...roster.values()].map((n) => [normKey(n), n]));

  const filmIndex = new Map();
  const filmById = new Map();
  const tvIndex = new Map();
  const tvById = new Map();

  function upsert(media, f, yearFallback, opts = {}) {
    const title = f.t || f.title || f.film || f.series;
    const k = normKey(title);
    if (!k) return null;
    const isTv = media === "series";
    const idx = isTv ? tvIndex : filmIndex;
    const byId = isTv ? tvById : filmById;
    const imdb = f.im || f.imdb || f.imdbId || null;
    const y = Number(f.y || f.year || (String(f.wp || "").match(/\((\d{4})\s/)?.[1]) || yearFallback || 0) || 0;

    const list = idx.get(k) || [];
    let m = (imdb && byId.get(imdb)) || list.find((x) => (y && x.year === y) || (!y && !x.year) || (isTv && Math.abs((x.year || 0) - y) <= 2)) || (isTv && list.length === 1 ? list[0] : null);
    if (!m) {
      m = {
        mediaType: media,
        title: String(title),
        year: y,
        imdbId: imdb,
        posterPath: null,
        director: "",
        creators: [],
        writers: [],
        dop: null,
        tags: new Set(),
        festivals: new Set(),
        screenplayAwards: [],
        bestPictureAwards: [],
        bestSeriesAwards: [],
        cinematographyAwards: [],
      };
      list.push(m);
      idx.set(k, list);
    }
    if (imdb) {
      m.imdbId = imdb;
      byId.set(imdb, m);
    }
    if (!m.year && y) m.year = y;
    m.director ||= asArray(f.dir || f.director).join(", ");
    if (isTv && asArray(f.by || f.creators).length && !m.creators.length) {
      m.creators = asArray(f.by || f.creators).map(String);
    }
    if (asArray(f.writers).length && !m.writers.length) {
      m.writers = asArray(f.writers).map(String);
    }
    m.posterPath ||= f.img || f.posterPath || null;

    const dops = asArray(f.dop || f.cinematographer);
    const tracked = dops.map((n) => wlNames.get(normKey(n))).find(Boolean);
    if (tracked && (!m.dop || normKey(m.dop) === normKey(tracked))) {
      m.tags.add("watchlist-dop");
      m.dop = tracked;
    }
    m.dop ||= dops[0] || null;

    if (opts.festivalName) m.festivals.add(String(opts.festivalName));
    if (opts.tag) m.tags.add(opts.tag);
    if (opts.screenplayAward) {
      m.screenplayAwards.push(opts.screenplayAward);
      m.tags.add("screenplay-award");
    }
    if (opts.bestPictureAward && !isTv) {
      m.bestPictureAwards.push(opts.bestPictureAward);
      m.tags.add("best-picture");
    }
    if (opts.bestSeriesAward && isTv) {
      m.bestSeriesAwards.push(opts.bestSeriesAward);
      m.tags.add("best-series");
    }
    if (opts.cinematographyAward) {
      m.cinematographyAwards.push(opts.cinematographyAward);
      m.tags.add("cinematography-award");
    }

    if (!isTv) {
      const gross = String(f.gro || "").replace(/,/g, "").match(/^(?:US)?\$\s*([\d.]+)\s*(million|billion|m\b|b\b)?/i);
      const grossUsd = gross ? Number(gross[1]) * (/^b/i.test(gross[2] || "") ? 1e9 : gross[2] ? 1e6 : 1) : 0;
      if (grossUsd >= 5e7 || Number(f.revenue) >= 5e7 || asArray(f.cats).some((c) => /^box-?office$/i.test(c))) {
        m.tags.add("box-office");
      }
    } else if (isAcclaimedSeries(f)) {
      m.tags.add("acclaimed");
    }

    return m;
  }

  // 1. Film metadata, releases, DoP profiles
  for (const f of Object.values(readData("film-metadata", {}).films || {})) {
    upsert(f.media === "tv" ? "series" : "film", f);
  }
  const rel = readData("releases", {});
  for (const f of [...(rel.thr || []), ...(rel.vod || []), ...(rel.disc || [])]) {
    upsert(f.media === "tv" ? "series" : "film", f);
  }
  for (const [id, p] of Object.entries(readData("dop-profiles", {}).profiles || {})) {
    if (roster.has(id)) {
      for (const [t, y] of p.f || []) {
        if (t && y) upsert("film", { t, y, dop: roster.get(id) });
      }
    }
  }

  // 2. TV series dataset (data/tv.json)
  const tvData = readData("tv", { series: [] });
  for (const s of tvData.series || []) {
    upsert("series", s, s.y);
  }

  // 3. Festivals & Awards (data/festivals.json + config/festival-nominations.json) — BOTH Film & TV
  const fest = readData("festivals", {});
  const allEvents = [
    ...(fest.festivals || []),
    ...(fest.announced || []),
    ...(fest.upcoming || []),
    ...(nomCfg.announcements || []),
  ];
  for (const e of allEvents) {
    const isTvEvent = e.media === "TV";
    const isFestival = Boolean(e.tier && e.tier !== "awards");
    const festShort = e.short || e.name || e.edition || e.id || "";
    const eventYear = Number(e.year) || 0;
    const filmYear = Number(e.filmYear) || (eventYear ? eventYear - (!isFestival && (!e.start || Number(String(e.start).slice(5, 7)) < 5) ? 1 : 0) : 0);

    // Approach A: official festival selections (films & TV series)
    for (const f of e.films || []) {
      const mType = isTvEvent || f.media === "tv" ? "series" : "film";
      upsert(mType, f, filmYear, { festivalName: isFestival ? festShort : null });
      // Also inspect won[] / nom[] prize strings on festival film entries
      for (const prize of asArray(f.won)) {
        const cls = classifyAwardCategory(prize, mType === "series");
        if (!cls) continue;
        const rec = { award: festShort, year: eventYear || filmYear, category: String(prize), status: "winner" };
        if (cls.kind === "screenplay") upsert(cls.media, f, filmYear, { screenplayAward: rec, festivalName: isFestival ? festShort : null });
        else if (cls.kind === "best-picture") upsert("film", f, filmYear, { bestPictureAward: rec, festivalName: isFestival ? festShort : null });
        else if (cls.kind === "best-series") upsert("series", f, filmYear, { bestSeriesAward: rec, festivalName: isFestival ? festShort : null });
        else if (cls.kind === "cinematography") upsert(cls.media, f, filmYear, { cinematographyAward: rec, festivalName: isFestival ? festShort : null });
      }
    }

    // Award & festival categories (exclude shortlists/longlists from official nominations)
    for (const c of e.cats || e.categories || []) {
      const stage = String(c.stage || e.stage || e.nominationStage || "");
      if (/shortlist|longlist/i.test(stage)) continue;
      const category = c.a || c.name || "";
      const cls = classifyAwardCategory(category, isTvEvent);
      for (const n of c.n || c.nominees || []) {
        const won = n.w === true || n.w === 1 || n.winner === true || n.winner === 1;
        const status = won ? "winner" : "nominee";
        const baseOpts = { festivalName: isFestival ? festShort : null };
        if (cls) {
          const rec = { award: festShort, year: eventYear || filmYear, category, status };
          if (cls.kind === "screenplay") baseOpts.screenplayAward = rec;
          else if (cls.kind === "best-picture") baseOpts.bestPictureAward = rec;
          else if (cls.kind === "best-series") baseOpts.bestSeriesAward = rec;
          else if (cls.kind === "cinematography") baseOpts.cinematographyAward = rec;
          upsert(cls.media, n, filmYear, baseOpts);
        } else if (isFestival) {
          upsert(isTvEvent ? "series" : "film", n, filmYear, baseOpts);
        }
      }
    }
  }

  // 4. Historical & multi-year curated metadata from config/screenplay-catalog.json
  for (const [title, year] of Object.entries(registry.worldwide || {})) {
    upsert("film", { title, year }, year, { tag: "box-office" });
  }
  for (const [kind, films] of Object.entries(registry.oscars || {})) {
    for (const [title, year] of Object.entries(films || {})) {
      const ceremony = Number(year) + (["Crash", "The Hurt Locker", "Casablanca"].includes(title) ? 2 : 1);
      upsert("film", { title, year }, year, {
        screenplayAward: { award: "Academy Awards", category: "Best " + kind + " Screenplay", year: ceremony, status: "winner" },
      });
    }
  }
  for (const entry of registry.screenplayAwards || []) {
    upsert(entry.mediaType === "series" ? "series" : "film", entry, entry.year, {
      screenplayAward: {
        award: entry.award,
        category: entry.category || "Best Screenplay",
        year: entry.ceremonyYear || (Number(entry.year) ? Number(entry.year) + 1 : null),
        status: entry.status === "nominee" ? "nominee" : "winner",
      },
      festivalName: entry.festival || null,
    });
  }
  for (const entry of registry.bestPictureAwards || []) {
    upsert("film", entry, entry.year, {
      bestPictureAward: {
        award: entry.award,
        category: entry.category || "Best Picture",
        year: entry.ceremonyYear || (Number(entry.year) ? Number(entry.year) + 1 : null),
        status: entry.status === "nominee" ? "nominee" : "winner",
      },
      festivalName: entry.festival || null,
    });
  }
  for (const entry of registry.bestSeriesAwards || []) {
    upsert("series", entry, entry.year, {
      bestSeriesAward: {
        award: entry.award,
        category: entry.category || "Outstanding Drama Series",
        year: entry.ceremonyYear || Number(entry.year) || null,
        status: entry.status === "nominee" ? "nominee" : "winner",
      },
      festivalName: entry.festival || null,
    });
  }
  for (const entry of registry.cinematographyAwards || []) {
    upsert(entry.mediaType === "series" ? "series" : "film", entry, entry.year, {
      cinematographyAward: {
        award: entry.award,
        category: entry.category || "Best Cinematography",
        year: entry.ceremonyYear || (Number(entry.year) ? Number(entry.year) + 1 : null),
        status: entry.status === "nominee" ? "nominee" : "winner",
      },
      festivalName: entry.festival || null,
    });
  }
  for (const entry of registry.festivalSelections || []) {
    upsert(entry.mediaType === "series" ? "series" : "film", entry, entry.year, {
      festivalName: entry.festival,
    });
  }

  function matchEntry(mediaType, title, year, imdbId, allowNearYear = false) {
    const isTv = mediaType === "series";
    const idx = isTv ? tvIndex : filmIndex;
    const byId = isTv ? tvById : filmById;
    if (imdbId && byId.has(imdbId)) return byId.get(imdbId);
    const all = (idx.get(normKey(title)) || []).filter((x) => !imdbId || !x.imdbId || x.imdbId === imdbId);
    if (!all.length) return null;
    if (isTv) {
      if (all.length === 1) return all[0];
      const exact = all.find((x) => year && x.year === year);
      return exact || all[0];
    }
    const exact = all.filter((x) => year && x.year === year);
    if (exact.length === 1) return exact[0];
    const near = exact.length ? exact : all.filter((x) => !year || (allowNearYear && Math.abs((x.year || 0) - year) <= 1));
    return near.length === 1 ? near[0] : null;
  }

  function sanitizeTags(mediaType, rawTags) {
    const allowed = new Set(mediaType === "series" ? SERIES_TAGS : FILM_TAGS);
    return [...new Set((rawTags || []).filter((t) => allowed.has(t)))];
  }

  function enrichItem(item, prev = null, allowNearYear = false) {
    const mediaType = item.mediaType === "series" ? "series" : "film";
    const m = matchEntry(mediaType, item.title, item.year, item.imdbId, allowNearYear);
    const year = mediaType === "series"
      ? (item.year || m?.year || prev?.year || null)
      : (m?.year || item.year || prev?.year || null);

    const screenplayAwards = mergeAwardList([prev?.screenplayAwards, item.screenplayAwards, m?.screenplayAwards]);
    const bestPictureAwards = mediaType === "film" ? mergeAwardList([prev?.bestPictureAwards, item.bestPictureAwards, m?.bestPictureAwards]) : [];
    const bestSeriesAwards = mediaType === "series" ? mergeAwardList([prev?.bestSeriesAwards, item.bestSeriesAwards, m?.bestSeriesAwards]) : [];
    const cinematographyAwards = mergeAwardList([prev?.cinematographyAwards, item.cinematographyAwards, m?.cinematographyAwards]);
    const festivals = [...new Set([...(prev?.festivals || []), ...(item.festivals || []), ...(m?.festivals || [])])];

    const dopRaw = item.dop || prev?.dop || m?.dop || null;
    const dopTracked = dopRaw ? wlNames.get(normKey(dopRaw)) : null;
    const dop = dopTracked || dopRaw || null;

    const tagSet = new Set([...(prev?.tags || []), ...(item.tags || []), ...(m?.tags || [])]);
    if (screenplayAwards.length) tagSet.add("screenplay-award");
    if (mediaType === "film" && bestPictureAwards.length) tagSet.add("best-picture");
    if (mediaType === "series" && bestSeriesAwards.length) tagSet.add("best-series");
    if (cinematographyAwards.length) tagSet.add("cinematography-award");
    if (dopTracked) tagSet.add("watchlist-dop");
    if (mediaType === "series" && isAcclaimedSeries(item)) tagSet.add("acclaimed");

    const tags = sanitizeTags(mediaType, [...tagSet]);
    const writers = asArray(item.writers).length
      ? asArray(item.writers)
      : asArray(item.writersFromSource).length
        ? asArray(item.writersFromSource)
        : asArray(prev?.writers).length
          ? asArray(prev?.writers)
          : asArray(m?.writers);
    const creators = mediaType === "series"
      ? (asArray(item.creators).length ? asArray(item.creators) : asArray(prev?.creators).length ? asArray(prev?.creators) : asArray(m?.creators))
      : [];

    return {
      year,
      mediaType,
      tags,
      festivals,
      screenplayAwards,
      bestPictureAwards,
      bestSeriesAwards,
      cinematographyAwards,
      writers,
      creators,
      director: item.director || prev?.director || m?.director || null,
      imdbId: item.imdbId || prev?.imdbId || m?.imdbId || null,
      posterPath: item.posterPath || prev?.posterPath || m?.posterPath || null,
      dop,
      matched: Boolean(m),
      qualifies: tags.length > 0 || festivals.length > 0,
    };
  }

  return {
    registry,
    wlNames,
    filmIndex,
    tvIndex,
    matchEntry,
    enrichItem,
    sanitizeTags,
  };
}
