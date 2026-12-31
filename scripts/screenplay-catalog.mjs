// Compile a reader catalogue without downloading or republishing scripts (0 Gemini API calls).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createScreenplayIndex, enrichMissingWithTmdb, normKey } from "./lib/screenplay-enrich.mjs";
import { archiveScreenplaysToR2, isFycScreenplay } from "./lib/r2-archive.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.resolve(process.argv[2] || "data");
const read = (name, fallback = {}) => {
  const file = path.join(dir, name + ".json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback;
};
const urlOK = (s) => {
  try {
    const url = new URL(s);
    // Older archive imports include Wikipedia references from script credits.
    return /^https?:$/.test(url.protocol) && !/(^|\.)wikipedia\.org\.?$/i.test(url.hostname);
  } catch {
    return false;
  }
};
const normalizeScriptSlugUrl = (raw) => {
  if (!raw || typeof raw !== "string") return raw;
  try {
    const u = new URL(raw);
    if ((u.hostname === "scriptslug.com" || u.hostname === "www.scriptslug.com") && u.pathname.startsWith("/script/")) {
      if (!u.searchParams.has("page")) u.searchParams.set("page", "1");
      return u.toString();
    }
    return raw;
  } catch {
    return raw;
  }
};

const prior = read("screenplays");
const enricher = createScreenplayIndex({ rootDir: root, dataDir: dir });
const registry = enricher.registry;
const defaultYear = Number(registry.year || registry.season || new Date().getFullYear());

const entries = new Map();

// Repair legacy title-only imports using the specific edition listed at
// https://www.dailyscript.com/movie.html, before forming the title/year key.
function resolveEdition(x) {
  const file = /^https?:\/\/(?:www\.)?dailyscript\.com\/scripts\/([^?#/]+)/i.exec(x.primaryUrl)?.[1];
  const edition = file && registry.dailyScriptEditions?.[file];
  if (!edition?.imdbId || x.mediaType !== "film" || (edition.title && x.title !== edition.title)) return x;
  const { year, imdbId, director, dop, separateUrl, separateId } = edition;
  if (x.imdbId === imdbId) return { ...x, year };

  // Two imported cards grouped a StudioBinder link for a different adaptation.
  // Keep the original credits with that link and the draft with its own film.
  let alternateLinks = x.alternateLinks || [];
  const other = separateUrl && x.imdbId === separateId && alternateLinks.find(a => a.url === separateUrl);
  if (other) {
    add({ id: x.id, title: x.title, year: x.year, mediaType: x.mediaType, imdbId: x.imdbId,
      tmdbId: x.tmdbId, posterPath: x.posterPath, director: x.director, dop: x.dop,
      writers: edition.separateWriters || x.writers, tags: x.tags, sourceName: other.label,
      primaryUrl: other.url, sourceUrl: other.url, linkType: "page", accessType: other.accessType || "public" });
    alternateLinks = alternateLinks.filter(a => a.url !== separateUrl);
  }
  return { ...x, year, imdbId, director, dop, alternateLinks, writers: edition.writers || x.writers,
    id: x.id?.replace(/-\d{4}$/, "-" + year), tmdbId: null, posterPath: null, tags: [] };
}

function add(x) {
  if (!urlOK(x.primaryUrl) || x.status === "expired" || !normKey(x.title)) return;
  x = resolveEdition(x);
  x = { ...x, primaryUrl: normalizeScriptSlugUrl(x.primaryUrl) };
  const tv = x.mediaType === "series";
  const k = [tv ? "tv" : "film", normKey(x.title), x.year || "", tv ? normKey(x.episodeLabel) : ""].join("|");
  // Also check existing key without year if year was missing
  let prev = entries.get(k);
  const enr = enricher.enrichItem(x, prev, !!x.roundup);
  const finalKey = [tv ? "tv" : "film", normKey(x.title), enr.year || "", tv ? normKey(x.episodeLabel) : ""].join("|");
  if (!prev && finalKey !== k) {
    prev = entries.get(finalKey);
  }

  const alternateLinks = [];
  const best =
    prev &&
    (prev.linkType === "pdf" ||
      (x.linkType !== "pdf" && (!x.roundup || (x.accessType === "login-required" && prev.accessType === "public"))))
      ? prev
      : x;

  for (const a of [prev, x, ...(prev?.alternateLinks || []), ...(x.alternateLinks || [])]) {
    if (!a) continue;
    const url = normalizeScriptSlugUrl(a.primaryUrl || a.url);
    if (urlOK(url) && url !== best.primaryUrl && !alternateLinks.some((b) => b.url === url)) {
      alternateLinks.push({ url, label: a.sourceName || a.label, accessType: a.accessType });
    }
  }

  const merged = {
    ...prev,
    ...x,
    ...best,
    year: enr.year,
    mediaType: enr.mediaType,
    primaryUrl: best.primaryUrl,
    tags: enr.tags,
    festivals: enr.festivals,
    screenplayAwards: enr.screenplayAwards,
    bestPictureAwards: enr.bestPictureAwards,
    bestSeriesAwards: enr.bestSeriesAwards,
    cinematographyAwards: enr.cinematographyAwards,
    alternateLinks,
    roundup: x.roundup || prev?.roundup,
    sourceName: best.sourceName,
    writers: enr.writers,
    creators: enr.creators,
    director: enr.director,
    tmdbId: enr.tmdbId,
    imdbId: enr.imdbId,
    posterPath: enr.posterPath,
    dop: enr.dop,
    r2Key: x.r2Key || prev?.r2Key || undefined,
    r2Url: x.r2Url || prev?.r2Url || undefined,
    r2ArchivedAt: x.r2ArchivedAt || prev?.r2ArchivedAt || undefined,
    r2Bytes: x.r2Bytes || prev?.r2Bytes || undefined,
    r2Sha256: x.r2Sha256 || prev?.r2Sha256 || undefined,
  };
  if (finalKey !== k) entries.delete(k);
  entries.set(finalKey, merged);
}

const verified = new Map();
function recordPdf(x) {
  if (x.pdfStatus !== "live" || !urlOK(x.originalPdfUrl)) return;
  verified.set(x.originalPdfUrl, x);
}

for (const x of prior.items || []) {
  if (x.originalPdfUrl && !x.primaryUrl) {
    recordPdf(x);
    continue;
  }
  if (x.linkType === "pdf" && x.pdfStatus === "live") verified.set(x.primaryUrl, x);
  add({ ...x, title: String(x.title || "").replace(/^[‘“]|[’'”]:\s*$/g, "") });
}
for (const x of read("screenplays-pdf").items || []) recordPdf(x);

const curated = new Set();
for (const x of [...(registry.links || []), ...(registry.archives || [])]) {
  curated.add(x.url);
  const roundup = !x.source;
  const sourceName =
    x.source || (x.url.includes("scriptslug.com") ? "Script Slug" : new URL(x.url).hostname.replace(/^www\./, ""));
  const vPdf = verified.get(x.url);
  const direct = x.pdf || Boolean(vPdf);

  add({
    title: x.title,
    year: x.year || defaultYear,
    mediaType: "film",
    writers: x.writers,
    director: x.director,
    dop: x.dop,
    primaryUrl: x.url,
    sourceName,
    sourceUrl: x.sourceUrl || (roundup ? registry.roundup : x.url),
    roundup: roundup ? registry.roundup : undefined,
    linkType: direct ? "pdf" : /\.pdf$/i.test(x.url) ? "source" : "page",
    accessType: x.login ? "login-required" : "public",
    pdfStatus: direct ? "live" : undefined,
    draftInfo: roundup ? "FYC" : null,
    r2Key: vPdf?.r2Key,
    r2Url: vPdf?.r2Url,
    r2ArchivedAt: vPdf?.r2ArchivedAt,
    r2Bytes: vPdf?.r2Bytes,
    r2Sha256: vPdf?.r2Sha256,
  });
}

for (const x of registry.tvLinks || []) {
  curated.add(x.url);
  const direct = x.pdf || verified.has(x.url);
  add({
    title: x.title,
    year: x.year || defaultYear,
    mediaType: "series",
    episodeLabel: x.episodeLabel || null,
    scriptType: x.scriptType || "Episode",
    writers: x.writers,
    creators: x.creators,
    director: x.director,
    dop: x.dop,
    primaryUrl: x.url,
    sourceName: x.source || "Script Slug",
    sourceUrl: x.sourceUrl || x.url,
    linkType: direct ? "pdf" : "page",
    accessType: x.login ? "login-required" : "public",
    pdfStatus: direct ? "live" : undefined,
  });
}

for (const [url, x] of verified) {
  if (curated.has(url) || !x.originalPdfUrl) continue;
  const enr = enricher.enrichItem(x, null, true);
  // Approach A: include verified PDFs matching any of the 5 tags OR major festival selections OR FYC roundups
  if (!enr.qualifies && !x.draftInfo?.includes("FYC")) continue;
  add({ ...x, primaryUrl: url, linkType: "pdf", writers: x.writers || x.writersFromSource || [] });
}

// Archive discovery (--discover): verified direct PDFs from ScriptSlug sitemap & curated roundup pages
const counts = {};
if (process.argv.includes("--discover")) {
  counts["Script Slug Sitemap"] = 0;
  try {
    const res = await fetch("https://www.scriptslug.com/sitemap-scripts.xml", {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)" },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const xml = await res.text();
      const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/gi)].map((m) => m[1]);
      let fetchedPages = 0;
      for (const pageUrl of locs) {
        if (fetchedPages >= 40) break;
        if (curated.has(pageUrl)) continue;
        const tvMatch = pageUrl.match(/\/script\/([a-z0-9-]+?)-(\d{3,4})-([a-z0-9-]+)-(\d{4})$/);
        const filmMatch = !tvMatch && pageUrl.match(/\/script\/([a-z0-9-]+)-(\d{4})$/);
        if (!tvMatch && !filmMatch) continue;
        const mediaType = tvMatch ? "series" : "film";
        const titleGuess = (tvMatch ? tvMatch[1] : filmMatch[1]).replace(/-/g, " ");
        const yearGuess = Number(tvMatch ? tvMatch[4] : filmMatch[2]);
        const m = enricher.matchEntry(mediaType, titleGuess, mediaType === "series" ? null : yearGuess, null, false);
        if (!m || (!m.tags.size && !m.festivals.size)) continue;
        // Skip if we already have an entry for this title/year
        const alreadyHave = [...entries.values()].some(
          (e) => e.mediaType === mediaType && normKey(e.title) === normKey(m.title) && (mediaType === "series" || e.year === m.year)
        );
        if (alreadyHave) continue;
        fetchedPages++;
        try {
          const pr = await fetch(pageUrl, {
            headers: { "User-Agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)" },
            signal: AbortSignal.timeout(10000),
          });
          if (!pr.ok) continue;
          const html = await pr.text();
          const pdfHit = html.match(/https:\/\/assets\.scriptslug\.com\/live\/pdf\/scripts\/[^"'\s<>]+\.pdf/i);
          if (!pdfHit) continue;
          const pdfUrl = pdfHit[0];
          const hr = await fetch(pdfUrl, {
            method: "HEAD",
            headers: { "User-Agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)" },
            signal: AbortSignal.timeout(8000),
          });
          if (!hr.ok || !/pdf/i.test(hr.headers.get("content-type") || "")) continue;
          const epCode = tvMatch ? tvMatch[2] : null;
          const epLabel = tvMatch
            ? `S${String(Math.floor(Number(epCode) / 100)).padStart(2, "0")}E${String(Number(epCode) % 100).padStart(2, "0")} · ${tvMatch[3].replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}`
            : null;
          add({
            title: m.title.replace(/\s*\((?:\d{4}\s+)?film\)$/i, ""),
            year: m.year || yearGuess,
            mediaType,
            episodeLabel: epLabel,
            scriptType: tvMatch ? (epCode === "101" ? "Pilot" : "Episode") : null,
            primaryUrl: pdfUrl,
            sourceName: "Script Slug",
            sourceUrl: pageUrl,
            linkType: "pdf",
            accessType: "public",
            pdfStatus: "live",
          });
          counts["Script Slug Sitemap"]++;
        } catch {}
      }
    }
  } catch (err) {
    console.warn("Script Slug Sitemap", err.message);
  }
}

const items = [...entries.values()];
for (const item of items) item.isFyc = isFycScreenplay(item);
if (process.argv.includes("--discover") && !process.argv.includes("--dry-run")) {
  const alIdx = process.argv.indexOf("--archive-limit");
  const archiveLimit = alIdx > -1 && process.argv[alIdx + 1] ? Number(process.argv[alIdx + 1]) : undefined;
  const fycOnly = process.argv.includes("--fyc-only");
  const tmdbRes = await enrichMissingWithTmdb(items, { wlNames: enricher.wlNames });
  if (!tmdbRes.skipped) console.log("TMDB enriched", tmdbRes.enriched, "of", tmdbRes.queried, "queried");
  await archiveScreenplaysToR2(items, { archiveLimit, fycOnly });
}
const films = items.filter((x) => x.mediaType === "film").length;
const meta = {
  ...prior.meta,
  generatedAt: process.argv.includes("--discover")
    ? new Date().toISOString()
    : prior.generatedAt || prior.meta?.generatedAt || new Date().toISOString(),
  total: items.length,
  films,
  series: items.length - films,
  discovered: process.argv.includes("--discover") ? counts : prior.meta?.discovered,
};
console.log("Screenplays", items.length, "films", films, "series", meta.series, "new source matches", counts);
if (!process.argv.includes("--dry-run")) {
  fs.writeFileSync(path.join(dir, "screenplays.json"), JSON.stringify({ v: 2, meta, items }) + "\n");
}
