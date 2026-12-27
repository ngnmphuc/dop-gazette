#!/usr/bin/env node
// Daily Techniques Auto-Update (#techniques) using Gemini Structured Outputs.
// Writes the cards of the tab the way the hand-written ones are (scripts/lib/technique-guide.mjs): picks 1-2 titles a day
// (this season, earlier work of the Watchlist, thin cards), reads up to five interviews the site has found, asks the
// "craft" model for 5-10 cards with a word-for-word passage as evidence, checks every card against the pages, and sends
// the faulty ones back once. What still fails is left out. One title takes one to three requests of the 20 a day.
// Exits 0 without changing a file when GEMINI_API_KEY is missing or the quota is gone.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { norm } from "./lib/util.mjs";
import { callGeminiJSON, hasGeminiKey, outOfQuota } from "./lib/gemini.mjs";
import { GUIDE, checkCard, flat, outletOf } from "./lib/technique-guide.mjs";
import { contentHash, loadAiCache, saveAiCache, cacheHas, cacheSet, dopWordsArchivePath } from "./lib/ai-cache.mjs";
import { VALID_TOPICS, pickTechniqueCandidates, fetchReadableArticle, verifyMoreLink, looksLikeSeries } from "./lib/techniques-candidates.mjs";

const ROOT = process.env.TQ_ROOT ? path.resolve(process.env.TQ_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.TQ_DATA_DIR ? path.resolve(process.env.TQ_DATA_DIR) : path.join(ROOT, "data");
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };

export const TECHNIQUES_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: { techniques: { type: "ARRAY", items: { type: "OBJECT", properties: {
    n: { type: "STRING", description: "Title: the idea in plain words, sentence case, 3 to 48 characters." },
    tp: { type: "ARRAY", items: { type: "STRING", enum: [...VALID_TOPICS] }, description: "1 to 3 topics, the main one first." },
    x: { type: "STRING", description: "One to three short sentences in your own words, 90 to 280 characters: what was done, with the figures of the source, then what it does to the picture." },
    evidence: { type: "ARRAY", items: { type: "OBJECT", properties: {
      source: { type: "INTEGER", description: "Number of the source." },
      quote: { type: "STRING", description: "6 to 40 words copied from that source exactly, holding the figures of the card." },
    }, required: ["source", "quote"] }, description: "Every source that supports the card, up to three." },
    searchKeywords: { type: "ARRAY", items: { type: "STRING" }, description: "3 to 5 short lowercase search words." },
    season: { type: "INTEGER", description: "Series only: the season, 0 when the source does not say." },
  }, required: ["n", "tp", "x", "evidence", "searchKeywords", "season"] } } },
  required: ["techniques"],
};

const SOURCE_CHARS = 45000; // of all sources together; with the guide this stays under the 60,000 a request may carry
/** Share the room: a short page leaves its part to the longer ones */
export function fitSources(list, room = SOURCE_CHARS) {
  const out = new Map(); let left = room, n = list.length;
  for (const a of [...list].sort((x, y) => x.text.length - y.text.length)) { const t = a.text.slice(0, Math.floor(left / n--)); out.set(a, t); left -= t.length; }
  return list.map((a) => ({ ...a, text: out.get(a) }));
}

/** Cards for one title. existing: the cards it has already ([{ n, x }]). */
export async function extractTechniquesForFilm(candidate, articles, { geminiFn = callGeminiJSON, existing = [] } = {}) {
  const sources = fitSources(articles).map((a) => ({ ...a, s: outletOf(a.u, a.s), flat: flat(a.text) }));
  const about = `${candidate.tv ? "Series" : "Film"}: ${candidate.t}${candidate.label && candidate.label !== "Series" ? ", " + candidate.label + " only" : ""} (${candidate.y})\nCinematographer: ${candidate.dop}\n`;
  const have = existing.length ? `\nCARDS THE SITE HAS ALREADY (write other ones, never the same idea again):\n${existing.map((k) => "- " + k.n + ": " + k.x).join("\n")}\n` : "";
  const text = "\nSOURCES\n" + sources.map((a, i) => `### SOURCE ${i + 1}\nOutlet: ${a.s}\nTitle: ${a.t}\n${a.text}`).join("\n\n");
  const ask = (task) => geminiFn({ tier: "craft", prompt: about + have + task + text, systemInstruction: GUIDE, responseSchema: TECHNIQUES_RESPONSE_SCHEMA, temperature: 0.3, maxOutputTokens: 8192 });
  const read = (res) => (Array.isArray(res.data?.techniques) ? res.data.techniques : []);
  const none = (res) => ({ ok: false, reason: res.reason, error: res.error, stop: outOfQuota(res), failed: true, items: [], quotes: [], dropped: [] });

  const res = await ask("\nWrite the cards.\n");
  if (!res.ok) return none(res);
  const taken = existing.map((k) => k.n), opt = () => ({ title: candidate.t, dop: candidate.dop, taken }), good = [], faulty = [], dropped = [];
  const keep = (c, at) => { good.push({ at, ...c }); taken.push(c.entry.n); };
  read(res).forEach((raw, at) => { const c = checkCard(raw, sources, opt()); if (c.hard.length || c.soft.length) faulty.push({ raw, c, at }); else keep(c, at); });
  // Up to two more requests: correct what is faulty, and look again when long pages gave few cards
  let stop = false, open = faulty; const long = sources.reduce((t, a) => t + a.text.length, 0) >= 7000;
  for (let round = 0; round < 2 && !stop; round++) {
    const few = long && good.length + open.length < (existing.length ? 2 : 6);
    if (!open.length && !few) break;
    const list = open.map(({ raw, c }, i) => `${i + 1}. ${JSON.stringify({ n: raw?.n, tp: raw?.tp, x: raw?.x, evidence: raw?.evidence })}\n   To correct: ${[...c.hard, ...c.soft].join("; ")}`).join("\n");
    const again = await ask("\n" + (open.length ? `These cards have faults. Correct each one from the sources and return them first, in the same order, one for each. When the sources do not support a card, return it with an empty x.\n${list}\n` : "")
      + (few ? `${open.length ? "After them, add" : "Add"} cards for methods in the sources that have no card yet. Read the sources again from start to end; return no more than the sources support, and none if everything is covered.\n` : "")
      + (good.length ? `Cards already accepted, not to be returned: ${good.map((g) => g.entry.n + ": " + g.entry.x).join(" | ")}\n` : ""));
    if (!again.ok) { stop = outOfQuota(again); break; }
    const back = read(again), next = [];
    open.forEach((f, i) => {
      const c = back[i] ? checkCard(back[i], sources, opt()) : null;
      if (c && !c.hard.length && !c.soft.length) keep(c, f.at); // clean
      else next.push(c && (!c.hard.length || f.c.hard.length) ? { raw: back[i], c, at: f.at } : f); // the better of the two goes on
    });
    if (few) back.slice(open.length).forEach((raw, i) => { const c = checkCard(raw, sources, opt()), at = 100 * (round + 1) + i; if (!c.hard.length && !c.soft.length) keep(c, at); else next.push({ raw, c, at }); });
    open = next;
  }
  for (const f of open) { // a matter of style alone does not keep a true card out
    if (!f.c.hard.length && !taken.some((t) => flat(t) === flat(f.c.entry.n))) keep(f.c, f.at); else dropped.push(`${f.c.entry.n || "?"}: ${f.c.hard.join("; ") || "twice"}`);
  }
  good.sort((a, b) => a.at - b.at);
  // a card of one season takes nothing from another
  const items = good.filter((g) => !candidate.sn || !g.season || g.season === candidate.sn).slice(0, 10);
  return { ok: items.length > 0, reason: items.length ? "ok" : "no_valid_items", stop, model: res.model || "", items: items.map((g) => g.entry), seasons: items.map((g) => g.season), quotes: items.map((g) => ({ n: g.entry.n, quote: g.quote, src: g.entry.src[0] })), dropped };
}

/** Which season a series card stands for, the way the hand-written cards say it */
export function seasonOf(candidate, seasons) {
  const N = candidate.seasons || [], S = [...new Set(seasons.filter((n) => N.some((x) => x.n === n)))].sort((a, b) => a - b), year = (n) => (N.find((x) => x.n === n) || {}).y || candidate.y;
  if (N.length === 1) return { tv: candidate.limited ? "Series" : "Season 1", ...(candidate.limited ? {} : { sn: 1 }), y: year(N[0].n) };
  if (S.length === 1 && seasons.filter((n) => n === S[0]).length * 2 >= seasons.length) return { tv: "Season " + S[0], sn: S[0], y: year(S[0]) };
  if (S.length > 1 && S[S.length - 1] - S[0] === S.length - 1) return { tv: `Seasons ${S[0]}–${S[S.length - 1]}`, y: year(S[S.length - 1]) };
  return { tv: "Series", y: candidate.y };
}

/** The pages the cards rest on, for "Watch, Listen and Read" */
export function readingOf(articles, dop) {
  return articles.map((a) => ({ k: /\binterview\b|\bq ?& ?a\b|\b(?:on|talks?|explains?|discusses|breaks? down|tells)\b/i.test(a.t) && flat(a.t).includes(flat(dop).split(" ").pop()) ? "Interview" : "Feature", t: a.t.slice(0, 140), s: outletOf(a.u, a.s).slice(0, 60), u: a.u, p: a.p || "" }));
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

  const tv = readJson(path.join(dataDir, "tv.json"), {});

  const cache = loadAiCache(cachePath);
  const want = Math.max(1, Math.min(2, maxFilms || 2));
  // A longer list than needed: a title whose pages cannot be read, or gave nothing, makes room for the next one
  const triedKey = (c) => "v2|" + (c.tv ? "tv:" : "") + norm(c.t) + "|" + contentHash(c.articles.map((a) => a.u).sort().join(" "));
  const candidates = pickTechniqueCandidates({ tech, wl, nom, fest, words, prof, feed, film, meta, tv, maxFilms: 60, now }).filter((c) => wlJson.includes(c.dop) && !cacheHas(cache, triedKey(c), "", { ttlDays: 60, now })).slice(0, 12);
  console.log(`[auto-techniques] Next in line: ${candidates.map((c) => `${c.t} (${c.y}) [${c.group}${c.tv ? ", series" : ""}]`).join(", ") || "none"}`);

  let added = 0;
  let enriched = 0;
  const reportLines = [`# Daily Techniques Auto-Update (${new Date(now).toISOString().slice(0, 10)})`, ""];

  let asked = 0;
  for (const cand of candidates) {
    if (asked >= want) break;
    const existing = tech.films.find((f) => cand.mode === "enrich" && norm(f.t) === norm(cand.t) && Number(f.y) === Number(cand.y));
    const verified = [];
    for (const art of cand.articles) {
      const got = await fetchReadableArticle(art.u, fetchImpl, { maxChars: SOURCE_CHARS });
      if (!got.ok) continue;
      // the page must be about this title and name the cinematographer
      const text = flat(art.t + " " + got.text);
      if (!text.includes(flat(cand.t)) || !text.includes(flat(cand.dop).split(" ").pop())) continue;
      if (!cand.tv && !existing && looksLikeSeries(art.t + " " + art.u, got.text)) continue;
      verified.push({ ...art, u: got.finalUrl || art.u, text: got.text });
    }
    if (!verified.length) {
      console.log(`[auto-techniques] Skip ${cand.t}: no page to read.`);
      cacheSet(cache, triedKey(cand), { film: cand.t, ok: false, count: 0 }, "", now);
      continue;
    }
    asked++;
    const extracted = await extractTechniquesForFilm(cand, verified, { geminiFn, existing: existing ? existing.k : [] });
    // a refused or broken request says nothing about the pages: they are read again next time
    if (!extracted.failed) cacheSet(cache, triedKey(cand), { film: cand.t, ok: extracted.ok, count: extracted.items.length }, "", now);
    for (const d of extracted.dropped) console.log(`[auto-techniques] ${cand.t}: left out "${d}"`);
    if (extracted.stop) asked = want;
    const enough = extracted.items.length >= (existing ? 1 : 3);
    if (!enough) {
      console.log(`[auto-techniques] Skip ${cand.t}: ${extracted.reason === "ok" ? "only " + extracted.items.length + " good card(s)" : extracted.reason || extracted.error}`);
      if (extracted.stop) { console.log("[auto-techniques] Out of quota: what is done is saved, the rest waits for the next run."); break; }
      continue;
    }
    console.log(`[auto-techniques] ${cand.t} (${cand.y}), ${cand.dop}: ${extracted.items.length} cards from ${verified.length} page(s)${extracted.model ? ", " + extracted.model : ""}`);
    for (const k of extracted.items) console.log(`  - ${k.n} [${k.tp.join(", ")}] ${k.x} (${k.src.map((x) => x[0]).join(", ")})`);

    const verifiedMore = [];
    for (const m of cand.more.slice(0, 5)) {
      const okMore = await verifyMoreLink(m, fetchImpl);
      if (okMore) verifiedMore.push(okMore);
    }
    verifiedMore.push(...readingOf(verified, cand.dop)); // these pages have just been read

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
    } else {
      const season = cand.tv ? seasonOf(cand, extracted.seasons) : null, y = season ? season.y : cand.y;
      // Never duplicate an existing t+y pair
      if (tech.films.some((f) => f.t + f.y === cand.t + y)) continue;
      const newFilm = {
        t: cand.t,
        y,
        dop: cand.dop,
        ...(season ? { tv: season.tv, ...(season.sn ? { sn: season.sn } : {}), ...(/^https:/.test(cand.img) ? { img: cand.img } : {}) } : {}),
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
