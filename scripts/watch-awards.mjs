#!/usr/bin/env node
// Official Awards & Shortlists Watcher (BAFTA, Oscars, ASC, BSC, Camerimage) → config/festival-nominations.json.
// Monitors official award pages (and trusted trade announcements if an official site blocks datacenter IPs),
// hashes page text via ai-cache.mjs so unchanged pages cost 0 tokens, parses new shortlists/nominations via
// Gemini Structured Outputs into exact config/festival-nominations.json schema, and preserves all existing data.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { callGeminiJSON, hasGeminiKey, outOfQuota } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheHas, cacheSet } from "./lib/ai-cache.mjs";
import { fetchReadableArticle } from "./lib/techniques-candidates.mjs";

const ROOT = process.env.AWARDS_ROOT ? path.resolve(process.env.AWARDS_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.AWARDS_DATA_DIR ? path.resolve(process.env.AWARDS_DATA_DIR) : path.join(ROOT, "data");
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

export const WATCHED_AWARDS = [
  { id: "oscars", name: "Academy Awards", editionFmt: (y) => `${y - 1928}th Academy Awards`, urls: ["https://press.oscars.org/news"] },
  { id: "bafta", name: "EE BAFTA Film Awards", editionFmt: (y) => `${y} EE BAFTA Film Awards`, urls: ["https://www.bafta.org/awards/film/"] },
  { id: "asc", name: "ASC Awards", editionFmt: (y) => `${y - 1986}th Annual ASC Awards`, urls: ["https://theasc.com/asc-awards"] },
  { id: "bsc", name: "BSC Awards", editionFmt: (y) => `${y} BSC Awards`, urls: ["https://bscine.com/awards"] },
  { id: "camerimage", name: "EnergaCAMERIMAGE", editionFmt: (y) => `Camerimage ${y}`, urls: ["https://camerimage.pl/en/"] },
];

export const AWARDS_PARSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    hasAnnouncement: { type: "BOOLEAN", description: "True ONLY if the text contains an official shortlist, longlist, or nominations list for the target award and ceremony year." },
    stage: { type: "STRING", enum: ["shortlist", "nominated"], description: "Use 'shortlist' for shortlists/longlists, 'nominated' for official final nominations." },
    ceremonyYear: { type: "INTEGER", description: "4-digit year of the award ceremony." },
    announcedAt: { type: "STRING", description: "Announcement date in YYYY-MM-DD format if stated, else empty string." },
    categories: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "Category name, e.g. 'Best Cinematography', 'Best Picture', 'Best Film'." },
          camera: { type: "BOOLEAN", description: "True ONLY for cinematography / camera categories." },
          nominees: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                film: { type: "STRING", description: "Film title (clean, without year suffix)." },
                cinematographer: { type: "STRING", description: "Cinematographer name if listed, else empty string." },
              },
              required: ["film"],
            },
          },
        },
        required: ["name", "camera", "nominees"],
      },
    },
  },
  required: ["hasAnnouncement", "stage", "ceremonyYear", "announcedAt", "categories"],
};

const STAGE_RANK = { shortlist: 1, nominated: 2 };

export function normalizeAnnouncement(award, parsed, sourceUrl, today) {
  if (!parsed || !parsed.hasAnnouncement) return null;
  const stage = parsed.stage === "nominated" ? "nominated" : "shortlist";
  const year = Number(parsed.ceremonyYear) || 0;
  if (year < 2025 || year > 2035) return null;

  const categories = [];
  for (const c of Array.isArray(parsed.categories) ? parsed.categories : []) {
    const name = String(c?.name || "").trim();
    if (!name) continue;
    const isCam = Boolean(c.camera) || /cinematograph|golden frog|camerimage/i.test(name);
    const seen = new Set();
    const nominees = [];
    for (const n of Array.isArray(c.nominees) ? c.nominees : []) {
      const film = String(n?.film || "").replace(/\s*\(\d{4}\)\s*$/, "").trim();
      const dop = String(n?.cinematographer || "").trim();
      if (!film && !dop) continue;
      const key = `${film.toLowerCase()}|${dop.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      nominees.push({
        ...(film ? { film } : {}),
        ...(dop ? { cinematographer: dop } : {}),
      });
    }
    if (!nominees.length) continue;
    categories.push({
      name,
      ...(isCam ? { camera: true } : {}),
      nominees,
    });
  }
  // Put Cinematography categories first
  categories.sort((a, b) => Number(Boolean(b.camera)) - Number(Boolean(a.camera)));
  if (!categories.length || !categories.some((c) => c.camera)) return null;

  const announcedAt = /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.announcedAt || "")) ? parsed.announcedAt : today;
  return {
    id: award.id,
    year,
    edition: award.editionFmt(year),
    stage,
    announcedAt,
    source: sourceUrl,
    categories,
  };
}

export function mergeWatchedAnnouncement(conf, candidate) {
  if (!conf || !Array.isArray(conf.announcements) || !candidate) return false;
  const idx = conf.announcements.findIndex((a) => a.id === candidate.id && Number(a.year) === Number(candidate.year));
  if (idx < 0) {
    conf.announcements.push(candidate);
    return true;
  }
  const existing = conf.announcements[idx];
  const oldRank = STAGE_RANK[existing.stage] || 0;
  const newRank = STAGE_RANK[candidate.stage] || 0;
  // Never downgrade nominated -> shortlist, and never overwrite an identical stage with fewer categories
  if (newRank < oldRank) return false;
  if (newRank === oldRank && (existing.categories?.length || 0) >= candidate.categories.length) return false;
  conf.announcements[idx] = { ...existing, ...candidate };
  return true;
}

export async function runWatchAwards({
  root = ROOT,
  dataDir = DATA_DIR,
  dryRun = process.argv.includes("--dry-run"),
  fetchImpl = fetch,
  geminiFn = callGeminiJSON,
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[watch-awards] GEMINI_API_KEY is not set; exiting cleanly without modifying config/festival-nominations.json.");
    return { changed: false, skipped: true, reason: "missing_key", added: [] };
  }

  const confPath = path.join(root, "config", "festival-nominations.json");
  const conf = readJson(confPath, null);
  if (!conf || !Array.isArray(conf.announcements)) {
    throw new Error("config/festival-nominations.json is missing or invalid");
  }

  const cachePath = path.join(dataDir, "ai-cache-awards.json");
  const cache = loadAiCache(cachePath);
  const today = new Date(now).toISOString().slice(0, 10);
  const curYear = new Date(now).getUTCFullYear();
  const targetYears = [curYear, curYear + 1];

  const added = [];
  let stop = false;
  for (const award of WATCHED_AWARDS) {
    if (stop) break;
    // Skip if already have final nominated stage for next/current ceremony year
    const alreadyFinal = conf.announcements.some((a) => a.id === award.id && targetYears.includes(Number(a.year)) && a.stage === "nominated");
    if (alreadyFinal) continue;

    for (const url of award.urls) {
      const page = await fetchReadableArticle(url, fetchImpl, { maxChars: 18000 });
      if (!page.ok) {
        console.log(`[watch-awards] ${award.id} (${url}): HTTP ${page.status}, skipping.`);
        continue;
      }
      const h = contentHash(page.text);
      if (cacheHas(cache, `${award.id}:${url}`, h, { ttlDays: 30, now })) {
        continue;
      }

      const systemInstruction = [
        "You monitor official film & cinematography award announcements for The DoP Gazette.",
        "Extract ONLY verified official shortlists, longlists, or final nominations from the page text.",
        "Rules:",
        "- Set `hasAnnouncement: false` if the page is only a general landing page, call for entries, predictions, or an older year.",
        "- Prioritize Cinematography (`camera: true`), then Best Film/Picture and major craft categories.",
        "- Never invent films or cinematographers not explicitly printed in the text.",
      ].join("\n");

      const res = await geminiFn({
        tier: "craft",
        prompt: `Target Award: ${award.name} (ceremony years ${targetYears.join(" or ")})\nURL: ${page.finalUrl || url}\n\nPage Text:\n${page.text}`,
        systemInstruction,
        responseSchema: AWARDS_PARSE_SCHEMA,
        temperature: 0.1,
        maxOutputTokens: 4096,
      });
      if (!res.ok) {
        console.warn(`[watch-awards] Gemini error for ${award.id}: ${res.reason} (${res.error})`);
        if (outOfQuota(res)) { stop = true; break; }
        continue;
      }
      cacheSet(cache, `${award.id}:${url}`, { has: Boolean(res.data?.hasAnnouncement) }, h, now);

      const normalized = normalizeAnnouncement(award, res.data, page.finalUrl || url, today);
      if (normalized && mergeWatchedAnnouncement(conf, normalized)) {
        added.push(`${normalized.id} ${normalized.year} (${normalized.stage}, ${normalized.categories.length} cats)`);
        console.log(`[watch-awards] Detected & merged: ${added[added.length - 1]}`);
      }
    }
  }

  const changed = added.length > 0;
  if (!dryRun) {
    try { saveAiCache(cachePath, cache, { maxEntries: 500, ttlDays: 60, now }); } catch {}
    if (changed) {
      fs.writeFileSync(confPath, JSON.stringify(conf, null, 2) + "\n", "utf8");
    }
  }
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\nsummary=${added.join("; ")}\n`);
  }
  console.log(`[watch-awards] Done: changed=${changed}, updates=${added.length}${dryRun ? " (dry-run)" : ""}`);
  return { changed, skipped: false, added };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runWatchAwards();
}
