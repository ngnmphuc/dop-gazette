#!/usr/bin/env node
// Daily Techniques Auto-Update (#techniques) using Gemini Structured Outputs.
// Picks 1-2 candidate films (Group A current season, Group B Watchlist DoPs, or <5 techniques enrichment),
// verifies live HTTP 200 article & video URLs, extracts concrete cinematography techniques strictly from
// fetched source text, enforces tests/test-techniques.mjs schema, and updates data/techniques.json.
// Graceful fallback: exits 0 without modifying files if GEMINI_API_KEY is missing or rate-limited.
// The one job of the "craft" model (gemini-helium, 20 requests a day) with watch-awards.mjs; one request per film.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { norm } from "./lib/util.mjs";
import { callGeminiJSON, hasGeminiKey, outOfQuota } from "./lib/gemini.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheHas, cacheSet, dopWordsArchivePath } from "./lib/ai-cache.mjs";
import { VALID_TOPICS, pickTechniqueCandidates, fetchReadableArticle, verifyMoreLink } from "./lib/techniques-candidates.mjs";

const ROOT = process.env.TQ_ROOT ? path.resolve(process.env.TQ_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.TQ_DATA_DIR ? path.resolve(process.env.TQ_DATA_DIR) : path.join(ROOT, "data");
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

export const TECHNIQUES_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    techniques: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          n: { type: "STRING", description: "Short concrete technique title, strictly under 50 characters." },
          tp: {
            type: "ARRAY",
            items: { type: "STRING", enum: [...VALID_TOPICS] },
            description: "1 to 3 valid cinematography topics.",
          },
          x: { type: "STRING", description: "Concrete technical breakdown, strictly 65 to 285 characters, naming real gear/exposure/lighting/focal-length/format facts from the article." },
          sourceUrl: { type: "STRING", description: "Exact URL from the provided source list where this technique appears." },
          searchKeywords: { type: "ARRAY", items: { type: "STRING" }, description: "3 to 5 short lowercase search words for this technique (gear, method, look) that are not in its title." },
          quote: { type: "STRING", description: "Short verbatim quote from the article supporting the numbers/specs (for audit log only, never saved to JSON)." },
        },
        required: ["n", "tp", "x", "sourceUrl", "quote", "searchKeywords"],
      },
    },
  },
  required: ["techniques"],
};

export function sanitizeTechniqueItem(raw, verifiedSourcesByUrl) {
  if (!raw || typeof raw !== "object") return null;
  const n = String(raw.n || "").replace(/\s+/g, " ").trim();
  const x = String(raw.x || "").replace(/\s+/g, " ").trim();
  const quote = String(raw.quote || "").replace(/\s+/g, " ").trim();
  const tp = [...new Set((Array.isArray(raw.tp) ? raw.tp : []).map((t) => String(t || "").trim()).filter((t) => VALID_TOPICS.has(t)))].slice(0, 3);
  const srcUrl = String(raw.sourceUrl || "").trim();
  const matchedSrc = verifiedSourcesByUrl.get(srcUrl) || [...verifiedSourcesByUrl.values()][0];
  if (!matchedSrc || !/^https:\/\//.test(matchedSrc.u)) return null;
  if (!n || n.length >= 50) return null;
  if (!tp.length || tp.length > 3) return null;
  const kw = [...new Set((Array.isArray(raw.searchKeywords) ? raw.searchKeywords : []).map((w) => String(w || "").replace(/\s+/g, " ").trim().toLowerCase()).filter((w) => w.length > 1 && w.length <= 40))].slice(0, 5);
  if (x.length <= 60 || x.length >= 300) return null;
  return {
    entry: {
      n,
      tp,
      x,
      ...(kw.length ? { kw } : {}),
      src: [[matchedSrc.s, matchedSrc.u]],
    },
    quote,
  };
}

export async function extractTechniquesForFilm(candidate, verifiedArticles, { geminiFn = callGeminiJSON } = {}) {
  const byUrl = new Map(verifiedArticles.map((a) => [a.u, a]));
  const sourcesText = verifiedArticles
    .map((a, i) => `### SOURCE ${i + 1}\nOutlet: ${a.s}\nURL: ${a.u}\nTitle: ${a.t}\nText:\n${a.text}`)
    .join("\n\n---\n\n");

  const systemInstruction = [
    "You are an expert cinematography editor for The DoP Gazette.",
    "Extract 5 to 8 concrete, verifiable cinematography techniques strictly from the provided interview/article text.",
    "Rules:",
    "- Every technique MUST cite concrete production facts from the text (lighting fixtures, T-stops, EI/ISO, focal lengths, film stocks, camera bodies, lensing, rigs, negative formats, color/DI pipelines).",
    "- Never invent or extrapolate numbers or equipment not explicitly stated in the text.",
    "- Write in crisp, direct English.",
    "- Field `n`: short title strictly under 50 characters.",
    "- Field `tp`: 1 to 3 topics chosen ONLY from: Lighting, Exposure, Negative, Lens, Color, Format, Camera, Movement, Texture, Night, Infrared, In camera.",
    "- Field `x`: strictly between 70 and 280 characters.",
    "- Field `sourceUrl`: exact URL from one of the provided sources.",
    "- Field `searchKeywords`: 3 to 5 short lowercase words a reader could type to find this technique.",
    "- Field `quote`: short verbatim excerpt from that source proving the numbers/facts.",
  ].join("\n");

  const prompt = `Film: ${candidate.t} (${candidate.y})\nCinematographer: ${candidate.dop}\n\n${sourcesText}`;
  const res = await geminiFn({
    tier: "craft",
    prompt,
    systemInstruction,
    responseSchema: TECHNIQUES_RESPONSE_SCHEMA,
    temperature: 0.15,
    maxOutputTokens: 4096,
  });
  if (!res.ok) return { ok: false, reason: res.reason, error: res.error, stop: outOfQuota(res), failed: true, items: [], quotes: [] };

  const rawList = Array.isArray(res.data?.techniques) ? res.data.techniques : [];
  const items = [];
  const quotes = [];
  const seenN = new Set();
  for (const r of rawList) {
    const clean = sanitizeTechniqueItem(r, byUrl);
    if (!clean) continue;
    const nk = norm(clean.entry.n);
    if (seenN.has(nk)) continue;
    seenN.add(nk);
    items.push(clean.entry);
    quotes.push({ n: clean.entry.n, quote: clean.quote, src: clean.entry.src[0] });
    if (items.length >= 10) break;
  }
  return { ok: items.length > 0, reason: items.length ? "ok" : "no_valid_items", items, quotes };
}

export async function runAutoTechniques({
  root = ROOT,
  dataDir = DATA_DIR,
  dryRun = process.argv.includes("--dry-run"),
  maxFilms = Number((process.argv.find((a) => a.startsWith("--max-films=")) || "").split("=")[1] || process.env.TQ_MAX_FILMS || 2),
  fetchImpl = fetch,
  geminiFn = callGeminiJSON,
  cachePath = path.join(dataDir, "ai-cache-techniques.json"),
  now = Date.now(),
} = {}) {
  if (geminiFn === callGeminiJSON && !hasGeminiKey()) {
    console.log("[auto-techniques] GEMINI_API_KEY is not set; exiting cleanly without modifying data/techniques.json.");
    return { changed: false, skipped: true, reason: "missing_key", added: 0, enriched: 0 };
  }

  const techFile = path.join(root, "data", "techniques.json");
  const wlFile = path.join(root, "data", "watchlist.json");
  const tech = readJson(techFile, null);
  const wl = readJson(wlFile, null);
  if (!tech || !Array.isArray(tech.films) || !wl || !Array.isArray(wl.names)) {
    throw new Error("data/techniques.json or data/watchlist.json is missing or invalid");
  }
  const wlJson = JSON.stringify(wl);

  const nom = readJson(path.join(root, "config", "festival-nominations.json"), { announcements: [] });
  const fest = readJson(path.join(dataDir, "festivals.json"), {});
  const words = readJson(dopWordsArchivePath(dataDir), {});
  const prof = readJson(path.join(dataDir, "dop-profiles.json"), {});
  const feed = readJson(path.join(dataDir, "feed", "latest.json"), []);
  const film = readJson(path.join(dataDir, "film", "latest.json"), []);
  const meta = readJson(path.join(dataDir, "film-metadata.json"), {});

  const cache = loadAiCache(cachePath);
  const candidates = pickTechniqueCandidates({ tech, wl, nom, fest, words, prof, feed, film, meta, maxFilms: Math.max(1, Math.min(2, maxFilms || 2)), now });
  console.log(`[auto-techniques] Selected ${candidates.length} candidate(s): ${candidates.map((c) => `${c.t} (${c.y}) [${c.group}]`).join(", ") || "none"}`);

  let added = 0;
  let enriched = 0;
  const reportLines = [`# Daily Techniques Auto-Update (${new Date(now).toISOString().slice(0, 10)})`, ""];

  for (const cand of candidates) {
    if (!wlJson.includes(cand.dop)) continue;
    const verified = [];
    for (const art of cand.articles) {
      if (cacheHas(cache, art.u)) continue;
      const got = await fetchReadableArticle(art.u, fetchImpl);
      if (got.ok) {
        verified.push({ ...art, u: got.finalUrl || art.u, text: got.text });
      }
    }
    if (!verified.length) {
      console.log(`[auto-techniques] Skip ${cand.t}: no readable HTTP 200 new articles.`);
      continue;
    }

    const extracted = await extractTechniquesForFilm(cand, verified, { geminiFn });
    // a refused or broken request says nothing about the article: it is read again next time
    if (!extracted.failed) for (const a of verified) {
      cacheSet(cache, a.u, { film: cand.t, ok: extracted.ok, count: extracted.items.length }, contentHash(a.text), now);
    }

    if (!extracted.ok || !extracted.items.length) {
      console.log(`[auto-techniques] Skip ${cand.t}: ${extracted.reason || extracted.error || "no techniques extracted"}`);
      if (extracted.stop) { console.log("[auto-techniques] Out of quota: what is done is saved, the rest waits for the next run."); break; }
      continue;
    }

    const verifiedMore = [];
    for (const m of cand.more.slice(0, 3)) {
      const okMore = await verifyMoreLink(m, fetchImpl);
      if (okMore) verifiedMore.push(okMore);
    }

    const existing = tech.films.find((f) => norm(f.t) === norm(cand.t) && Number(f.y) === Number(cand.y));
    if (existing) {
      const haveN = new Set(existing.k.map((k) => norm(k.n)));
      let addedK = 0;
      for (const item of extracted.items) {
        if (!haveN.has(norm(item.n)) && existing.k.length < 10) {
          existing.k.push(item);
          haveN.add(norm(item.n));
          addedK++;
        }
      }
      if (verifiedMore.length) {
        existing.more ||= [];
        const haveU = new Set(existing.more.map((m) => m.u));
        for (const m of verifiedMore) if (!haveU.has(m.u)) existing.more.push(m);
      }
      if (addedK > 0) {
        enriched++;
        reportLines.push(`## Enriched: ${cand.t} (${cand.y}) — ${cand.dop} (+${addedK} techniques)`);
        for (const q of extracted.quotes) reportLines.push(`- **${q.n}** (${q.src[0]}): "${q.quote}"`);
        reportLines.push("");
      }
    } else if (extracted.items.length >= 3) {
      // Never duplicate an existing t+y pair
      if (tech.films.some((f) => f.t + f.y === cand.t + cand.y)) continue;
      const newFilm = {
        t: cand.t,
        y: cand.y,
        dop: cand.dop,
        ...(cand.page ? { page: cand.page } : {}),
        k: extracted.items.slice(0, 10),
        ...(verifiedMore.length ? { more: verifiedMore } : {}),
      };
      tech.films.unshift(newFilm);
      added++;
      reportLines.push(`## Added: ${cand.t} (${cand.y}) — ${cand.dop} (${newFilm.k.length} techniques)`);
      for (const q of extracted.quotes) reportLines.push(`- **${q.n}** (${q.src[0]}): "${q.quote}"`);
      reportLines.push("");
    }
  }

  const changed = added > 0 || enriched > 0;
  if (!dryRun) {
    try { saveAiCache(cachePath, cache); } catch {}
    if (changed) {
      tech.checked = new Date(now).toISOString().slice(0, 10);
      fs.writeFileSync(techFile, JSON.stringify(tech, null, 1) + "\n", "utf8");
    }
  }
  const report = reportLines.join("\n") + "\n";
  if (!dryRun) {
    try { fs.writeFileSync(path.join(root, "techniques-auto-report.md"), report, "utf8"); } catch {}
  }
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\nadded=${added}\nenriched=${enriched}\n`);
  }
  console.log(`[auto-techniques] Done: added=${added}, enriched=${enriched}, changed=${changed}${dryRun ? " (dry-run)" : ""}`);
  return { changed, skipped: false, added, enriched, report };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runAutoTechniques();
}
