#!/usr/bin/env node
// [gather] Backfill IMDb Technical Specifications → Camera entries.
// IMDb's public technical-spec page is community-contributed; preserve the source URL and never infer missing gear.
// No proxy, CAPTCHA bypass, authenticated scraping, or bulk high-rate crawling.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "data");
const DAY = 86400000;
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const read = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };
const clean = (s) => String(s || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\s+/g, " ").trim();

function sectionHtml(html, key) {
  const marker = new RegExp('data-testid=["\\']sub-section-' + key + '["\\']', "i").exec(html);
  if (!marker) return "";
  const start = Math.max(0, html.lastIndexOf("<", marker.index));
  const next = /data-testid=["']sub-section-[^"']+["']/ig;
  next.lastIndex = marker.index + marker[0].length;
  const endMatch = next.exec(html);
  return html.slice(start, endMatch ? endMatch.index : Math.min(html.length, marker.index + 60000));
}

export function parseCameraEntries(html) {
  if (typeof html !== "string" || !html) return [];
  const section = sectionHtml(html, "camera");
  if (!section) return [];
  const values = [];
  const patterns = [
    /class=["'][^"']*ipc-metadata-list-item__list-content-item[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|span|div)>/gi,
    /data-testid=["']item[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|span|div)>/gi,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(section))) {
      const value = clean(m[1]);
      if (value && value.length < 300 && !values.includes(value)) values.push(value);
    }
    if (values.length) break;
  }
  // Some IMDb page variants render the list without the content-item class.
  if (!values.length) {
    const list = section.match(/<ul[^>]*>([\s\S]*?)<\/ul>/i)?.[1] || "";
    for (const m of list.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const value = clean(m[1]);
      if (value && value.length < 300 && !values.includes(value)) values.push(value);
    }
  }
  return values.filter((v) => !/^(camera|lens)$/i.test(v));
}

export function stripSceneQualifiers(value) {
  // IMDb appends scope notes such as "(some scenes)" or "(Arrakis scenes)".
  // They describe where equipment was used, not the camera or lens model.
  // Keep other parentheticals because they may be genuine model/format details.
  return String(value || "")
    .replace(/\s*\(([^()]*)\)/g, (note, detail) => /\bscenes?\b/i.test(detail) ? "" : note)
    .replace(/\s+/g, " ")
    .trim();
}

export function splitCameraLens(entries = []) {
  const camera = [], lens = [];
  const add = (list, value) => {
    const cleaned = stripSceneQualifiers(value).replace(/\s+/g, " ").trim();
    if (cleaned && !list.some((item) => item.toLowerCase() === cleaned.toLowerCase())) list.push(cleaned);
  };
  for (const entry of entries) {
    // IMDb combines each camera/lens pairing in the Camera field:
    // camera body, lens list · next camera body, next lens list.
    // The middle dot is the pairing boundary; commas inside a pairing
    // separate the camera body from one or more lens names.
    const groups = String(entry || "").split(/\s*[·•]\s*/).map((x) => x.trim()).filter(Boolean);
    for (const group of groups) {
      const withoutSceneNotes = stripSceneQualifiers(group);
      const comma = withoutSceneNotes.indexOf(",");
      const body = (comma >= 0 ? withoutSceneNotes.slice(0, comma) : withoutSceneNotes).trim();
      const lensText = comma >= 0 ? withoutSceneNotes.slice(comma + 1).trim() : "";
      if (body) add(camera, body);
      if (!lensText) continue;
      const normalizedLensText = lensText.replace(/\s+Lenses?\.?$/i, "").trim();
      const lensNames = normalizedLensText
        .split(/\s*,\s*|\s+and\s+/i)
        .map((x) => x.trim())
        .filter(Boolean);
      let lensBrand = "";
      for (const name of lensNames) {
        if (/^(Panavision|Zeiss|Cooke|Angenieux|Angénieux|Canon|Fujinon|Hasselblad)\b/i.test(name)) {
          lensBrand = name.match(/^(Panavision|Zeiss|Cooke|Angenieux|Angénieux|Canon|Fujinon|Hasselblad)\b/i)?.[0] || "";
          add(lens, name);
        } else {
          add(lens, (lensBrand ? lensBrand + " " : "") + name);
        }
      }
    }
  }
  return { camera, lens };
}

async function main() {
  const meta = read(path.join(DATA, "film-metadata.json"), { films: [] });
  const file = path.join(DATA, "camera-lens.json");
  const state = read(file, { v: 1, updatedAt: null, lastRunAt: null, items: {} });
  state.items ||= {};
  const now = Date.now();
  const interval = Number(process.env.CAMERA_LENS_INTERVAL_HOURS || 24) * 3600000;
  const lastRun = Date.parse(state.lastRunAt || "");
  const blockedUntil = Date.parse(state.blockedUntil || "");
  if (Number.isFinite(blockedUntil) && now < blockedUntil) {
    console.log("Camera/Lens backfill paused until " + state.blockedUntil + " after an IMDb rate-limit response.");
    return;
  }
  if (Number.isFinite(lastRun) && now - lastRun < interval) {
    console.log("Camera/Lens backfill skipped: daily interval has not elapsed.");
    return;
  }
  const limit = Math.max(1, Math.min(150, Number(process.env.CAMERA_LENS_LIMIT || 80)));
  const candidates = (meta.films || []).filter((f) => /^tt\d+$/.test(String(f.im || f.imdb || "")))
    .filter((f) => { const old=state.items[String(f.im||f.imdb)]; if(!old)return true; const days=old.status==="found"?180:old.status==="no-data"?7:old.status==="rate-limited"?1:3; return now-Date.parse(old.checkedAt||0)>days*DAY; })
    .sort((a, b) => {
      const score = (f) => ((f.dop || []).length ? 4 : 0) + (f.y && f.y >= 2020 ? 2 : 0) + (f.im || f.imdb ? 1 : 0);
      return score(b) - score(a) || Number(b.y || 0) - Number(a.y || 0);
    }).slice(0, limit);
  let found = 0, empty = 0, failed = 0;
  for (const film of candidates) {
    const imdb = String(film.im || film.imdb);
    const url = "https://www.imdb.com/title/" + imdb + "/technical/";
    const record = { imdb, title: film.t, year: film.y || null, url, checkedAt: new Date().toISOString(), status: "unavailable", cameraEntries: [], camera: [], lens: [] };
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; DoPGazette/1.0; +https://github.com/ngnmphuc/dop-gazette)", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.8" },
        signal: AbortSignal.timeout(12000),
      });
      if (response.status === 403 || response.status === 429) {
        record.status = "rate-limited";
        state.items[imdb] = record;
        state.blockedUntil = new Date(now + (response.status === 403 ? 7 : 1) * DAY).toISOString();
        failed++;
        console.log("IMDb technical page unavailable (" + response.status + "); pausing to respect rate limits.");
        break;
      }
      if (!response.ok) throw new Error("HTTP " + response.status);
      const html = await response.text();
      if (!/technical specifications|technical specs|data-testid=["']sub-section-/i.test(html)) {
        throw new Error("IMDb technical page markup missing; not recording a false no-data result");
      }
      const entries = parseCameraEntries(html);
      const parts = splitCameraLens(entries);
      record.cameraEntries = entries;
      record.camera = parts.camera;
      record.lens = parts.lens;
      record.status = entries.length ? "found" : "no-data";
      record.source = "IMDb Technical Specifications (community-contributed)";
      if (entries.length) found++; else empty++;
    } catch (error) {
      record.status = "unavailable";
      record.error = String(error?.message || error).slice(0, 160);
      failed++;
    }
    state.items[imdb] = record;
    await new Promise((resolve) => setTimeout(resolve, 900));
  }
  if (found || empty) delete state.blockedUntil;
  state.lastRunAt = new Date().toISOString();
  state.updatedAt = state.lastRunAt;
  state.stats = { checked: Object.keys(state.items).length, found: Object.values(state.items).filter((x) => x.status === "found").length, noData: Object.values(state.items).filter((x) => x.status === "no-data").length, unavailable: Object.values(state.items).filter((x) => ["unavailable", "rate-limited"].includes(x.status)).length };
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state));
  console.log("Camera/Lens IMDb backfill: " + candidates.length + " checked this run; " + found + " found, " + empty + " no data, " + failed + " unavailable; " + state.stats.checked + " cached total.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
