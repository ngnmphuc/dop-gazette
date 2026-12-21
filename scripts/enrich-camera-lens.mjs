#!/usr/bin/env node
// [gather] Backfill camera and lens data from Cinemateca film technical records.
// Read camera/lens and other technical facts directly from Cinemateca film pages. [gather] Priority refresh is enabled by an explicit gather push.
// Keep camera bodies, lenses, negative formats and aspect ratios separate; retain source URLs and never infer missing facts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "data");
const DAY = 86400000;
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const read = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };
const clean = (s) => String(s || "").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ").replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\s+/g, " ").trim();

function slugify(title) {
  return String(title || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function sectionHtml(html, key) {
  const marker = new RegExp(`data-testid=["']sub-section-${key}["']`, "i").exec(html);
  if (!marker) return "";
  const start = Math.max(0, html.lastIndexOf("<", marker.index));
  const next = /data-testid=["']sub-section-[^"']+["']/ig;
  next.lastIndex = marker.index + marker[0].length;
  const endMatch = next.exec(html);
  return html.slice(start, endMatch ? endMatch.index : Math.min(html.length, marker.index + 60000));
}

function cinematecaCameraSection(html) {
  // Some Cinemateca responses render Technical subsections as divs rather than semantic headings.
  // Keep raw HTML so linked gear labels can be extracted before markup is stripped.
  const technical = /\bTechnical\b/i.exec(html);
  if (!technical) return "";
  const tail = html.slice(technical.index + technical[0].length);
  const camera = /\bCameras\b/i.exec(tail);
  if (!camera) return "";
  const after = tail.slice(camera.index + camera[0].length);
  const end = /\b(?:VFX Houses|Process|Negative|Aspect Ratio|Sound|Color|Print|Laboratory|Filming Locations)\b/i.exec(after);
  return after.slice(0, end ? end.index : Math.min(after.length, 30000)).replace(/^[:\s-]+/, "").trim();
}

function cinematecaTechnicalText(html) {
  const headings = [...html.matchAll(/<h[1-6]\b[^>]*>\s*Technical\s*<\/h[1-6]>/gi)];
  const technical = headings.length ? headings[headings.length - 1] : /\bTechnical\b/i.exec(html);
  if (!technical) return "";
  const tail = html.slice(technical.index + technical[0].length);
  const end = /<h[1-6]\b[^>]*>\s*Filming Locations\s*<\/h[1-6]>/i.exec(tail) || /\bFilming Locations\b/i.exec(tail);
  return clean(tail.slice(0, end ? end.index : Math.min(tail.length, 30000)));
}

export function parseTechnicalField(html, field) {
  if (typeof html !== "string" || !html) return [];
  const text = cinematecaTechnicalText(html);
  if (!text) return [];
  const labels = /(?<!\()\b(?:VFX Houses|Aspect Ratio|Film Stock|Shot Length|Filming Locations|Laboratory|Negative|Process|Cameras|Sound|Audio|Color|Print)\b/gi;
  const target = String(field || "").toLowerCase();
  const matches = [...text.matchAll(labels)];
  const values = [];
  for (let i = 0; i < matches.length; i++) {
    const label = matches[i][0];
    if (label.toLowerCase() !== target) continue;
    const start = matches[i].index + label.length;
    const end = matches[i + 1]?.index ?? text.length;
    const value = text.slice(start, end).replace(/^[:\s–-]+/, "").replace(/[\s,;]+$/, "").trim();
    if (value && !values.some((v) => v.toLowerCase() === value.toLowerCase())) values.push(value);
  }
  return values;
}

export function isFilmNegativeFormat(value) {
  const v = String(value || "").trim();
  if (!v || /\b(?:codex|axsm|cfexpress|redcode|raw|arriraw|prores|braw|digital|ssd|memory card)\b/i.test(v)) return false;
  return /\b(?:super\s*)?(?:8|16|35|65|70)\s*mm\b|\b15\s*\/\s*70\s*mm\b|\b(?:vistavision|techniscope|ultra panavision 70|super panavision 70|imax film|kodak (?:vision\d|5219|5207|5203|5213|5222|tri-x|double-x|ektachrome)|fuji(?:film)? (?:eterna|velvia|pro\d+))\b/i.test(v);
}

export function parseCinematecaTechnicalFields(html) {
  const negative = parseTechnicalField(html, "Negative").flatMap((v) => v.split(/\s*,\s*/)).map((v) => v.trim()).filter(isFilmNegativeFormat);
  const aspectRatio = parseTechnicalField(html, "Aspect Ratio");
  return { negative, aspectRatio };
}

const LENS_BRAND = /^(?:Panavision|Zeiss|Cooke|Angenieux|Angénieux|Canon|Nikon|Sigma|Tamron|Tokina|Olympus|Panasonic|Fujifilm|Samyang|Rokinon|Voigtlander|Laowa|DZO|Sirui|Meike|Yongnuo|Arri(?:\\/Zeiss)?|Fujinon|Hasselblad|Kowa|Atlas|IronGlass|Jupiter|Helios|Mir|Optica|Leitz|Schneider|Technovision|Masterbuilt|Zero\\s+Optik|Vantage|Hawk|Bausch\\s*&\\s*Lomb)\\b/i;

export function isCameraBodyGear(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || /\blenses?\b/i.test(text)) return false;
  return /\\b(?:arri\\s+(?:alexa\\b|dna\\s+lf\\b)|arricam\\b|arriflex\\b|aaton\\b|imax\\s+(?:msm|keighley|mk|gt|sr)\\b|panavision\\s+(?:panaflex|millennium|65\\s+hr\\s+camera)\\b|(?:panavision\\s+)?beaumont\\s+vistavision\\s+camera\\b|moviecam\\b|red(?:\\s+digital cinema)?\\s+(?:weapon|raptor|v-?raptor|dragon|epic|komodo|one)\\b|sony\\s+(?:cinealta|venice|fx\\d|hvr-[a-z0-9-]+|hdw-[a-z0-9-]+)\\b|z\\s*cam\\s+(?:e|f|s)\\d[a-z0-9-]*\\b|canon\\s+(?:c\\d{2}|eos|cinema)\\b|blackmagic\\s+(?:ursa|production)\\b|bolex\\s+[a-z0-9]|bell\\s*&\\s*howell\\b|mitchell\\b|eyemo\\b)/i.test(text);
}

function isImplicitCameraLensPair(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const split = /\s+and\s+(?=(?:Panavision|Zeiss|Cooke|Angenieux|Angénieux|Canon|Nikon|Sigma|Tamron|Tokina|Olympus|Panasonic|Fujifilm|Samyang|Rokinon|Voigtlander|Laowa|DZO|Sirui|Meike|Yongnuo|Arri|Fujinon|Hasselblad|Kowa|Atlas|IronGlass|Jupiter|Helios|Mir|Optica|Leitz|Schneider|Technovision)\b)/i.exec(text);
  return !!split && isCameraBodyGear(text.slice(0, split.index));
}

function isClearlyLensValue(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || isCameraBodyGear(text) || isImplicitCameraLensPair(text)) return false;
  return /\blenses?\b/i.test(text) || LENS_BRAND.test(text);
}

export function normalizeGearLists(camera = [], lens = []) {
  const bodies = [], lenses = [];
  const bodyName = (value) => {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    const sony = /\bSony\s+(CineAlta|VENICE|FX\d|HVR-[A-Z0-9-]+|HDW-[A-Z0-9-]+)\b/i.exec(text);
    if (sony) return "Sony " + sony[1];
    if (/\bBeaumont\s+VistaVision\s+Camera\b/i.test(text)) return "Beaumont VistaVision Camera";
    return text;
  };
  const add = (list, value) => {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    const key = text.toLowerCase().replace(/^panavision\s+(?=beaumont\s+vistavision\s+camera$)/, "");
    if (text && !list.some((item) => item.toLowerCase().replace(/^panavision\s+(?=beaumont\s+vistavision\s+camera$)/, "") === key)) list.push(text);
  };
  for (const value of camera || []) {
    if (isCameraBodyGear(value)) add(bodies, bodyName(value));
    else if (isImplicitCameraLensPair(value)) continue;
    else if (isClearlyLensValue(value)) add(lenses, String(value).replace(/\s+Lens(?:es)?\.?$/i, "").trim());
    else add(bodies, value);
  }
  for (const value of lens || []) add(isCameraBodyGear(value) ? bodies : lenses, isCameraBodyGear(value) ? bodyName(value) : value);
  return { camera: bodies, lens: lenses };
}

export function reparseCachedGearRecord(entry = {}) {
  const cameraEntries = (Array.isArray(entry.cameraEntries) ? entry.cameraEntries : []).filter(isUsableGearValue);
  const camera = (Array.isArray(entry.camera) ? entry.camera : []).filter(isUsableGearValue);
  const lens = (Array.isArray(entry.lens) ? entry.lens : []).filter(isUsableGearValue);
  const parsed = splitCameraLens(cameraEntries);
  const normalized = normalizeGearLists(
    [...camera, ...parsed.camera],
    [...lens, ...parsed.lens],
  );
  return { ...entry, cameraEntries, camera: normalized.camera, lens: normalized.lens };
}

export function hasUnseenPriorityFilm(priorityIds, items = {}) {
  return [...priorityIds].some((id) => !items[id]);
}

function splitCinematecaPairings(value) {
  // Cinemateca flattens repeated camera/lens pairings into one comma-separated line.
  // Split only at recognisable camera-body starts; lens manufacturers/series remain in the
  // preceding pairing and are subsequently parsed by splitCameraLens().
  const start = /,\s*(?=(?:ARRI\s+Alexa\b|Arri\s+Alexa\b|ARRICAM\b|Arricam\b|Arriflex\b|Aaton\b|IMAX\s+(?:MSM|Keighley|MK|GT|SR)\b|Panavision\s+Panaflex\b|Panavision\s+Millennium\b|(?:Panavision\s+)?Beaumont\s+VistaVision\s+Camera\b|Moviecam\b|RED\s+(?:Weapon|Raptor|V\-?Raptor|Dragon|Epic|Komodo|One)\b|Sony\s+(?:VENICE|FX\d|HVR\-[A-Z0-9-]+|F\d|CineAlta)\b|Canon\s+(?:C\d{2}|EOS|Cinema)\b|Blackmagic\s+(?:URSA|Production)\b|Bolex\s+[A-Z0-9]))/i;
  return String(value || "").split(start).map((s) => s.trim()).filter(Boolean);
}

function technicalCameraAnchors(html) {
  // Locate the page's actual Technical heading, then its Cameras subsection.
  // Cinemateca renders each camera/lens pairing as a linked gear item.
  const headings = [...html.matchAll(/<h[1-6]\b[^>]*>\s*Technical\s*<\/h[1-6]>/gi)];
  const technicalAt = headings.length ? headings[headings.length - 1].index : -1;
  if (technicalAt < 0) return [];
  const tail = html.slice(technicalAt);
  const cameraHeading = /<h[1-6]\b[^>]*>\s*Cameras\s*<\/h[1-6]>/i.exec(tail);
  if (!cameraHeading) return [];
  const after = tail.slice(cameraHeading.index + cameraHeading[0].length);
  const nextHeading = /<h[1-6]\b[^>]*>\s*(?:Process|Negative|Aspect Ratio|Sound|Color|Print|Laboratory|Filming Locations)\s*<\/h[1-6]>/i.exec(after);
  const section = after.slice(0, nextHeading ? nextHeading.index : Math.min(after.length, 30000));
  const values = [];
  for (const match of section.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const value = clean(match[1]);
    if (value && value.length < 500 && !values.includes(value)) values.push(value);
  }
  return values;
}

export function parseCameraEntries(html) {
  if (typeof html !== "string" || !html) return [];
  const linked = technicalCameraAnchors(html);
  if (linked.length) return linked;
  const section = sectionHtml(html, "camera");
  if (section) {
    // Current Cinemateca pages render each camera/lens pairing as an anchor inside
    // data-testid="sub-section-camera" (not necessarily inside <li> or an h3).
    // Read linked gear labels directly before trying older list layouts.
    const linked = [];
    for (const match of section.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
      const value = clean(match[1]);
      if (value && value.length < 500 && !linked.includes(value)) linked.push(value);
    }
    if (linked.length) return linked;
    const values = [];
    const list = section.match(/<ul[^>]*>([\s\S]*?)<\/ul>/i)?.[1] || section;
    for (const m of list.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const value = clean(m[1]);
      if (value && value.length < 500 && !/<[^>]+>/.test(value) && !values.includes(value)) values.push(value);
    }
    const valid = values.filter((v) => !/^(camera|lens)$/i.test(v) && !/^(?:<div|font-size:|var\(--)/i.test(v));
    if (valid.length) return valid;
  }
  const rawSection = cinematecaCameraSection(html);
  if (rawSection) {
    // Last-resort path for layouts without semantic h-tags or data-testid wrappers.
    const linked = [];
    for (const match of rawSection.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
      const value = clean(match[1]);
      if (value && value.length < 500 && !linked.includes(value)) linked.push(value);
    }
    if (linked.length) return linked;
    const flattened = clean(rawSection);
    if (!/<[^>]+>|font-size:|var\(--/i.test(flattened)) {
      const parsed = splitCinematecaPairings(flattened);
      if (parsed.length) return parsed;
    }
  }
  // Cinemateca can render "Cameras" as a non-semantic div. Parse the plain-text
  // Technical → Cameras field, bounded by the next technical label, as a fallback.
  const flattenedField = parseTechnicalField(html, "Cameras");
  if (flattenedField.length) return flattenedField.flatMap(splitCinematecaPairings);
  return [];
}
export function isUsableGearValue(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || text.length > 180 || /[{}"\\]/.test(text)) return false;
  // Reject HTML/CSS, responsive-image attributes, JSON fragments and page chrome.
  if (/<\/?[a-z][^>]*>|font-size:|var\(--|initial-scale|viewport|maximum-scale|minimum-scale|user-scalable|srcset|\b(?:aspectRatios|soundMixes|colorations|technicalSpecifications|productionCompanies)\b/i.test(text)) return false;
  if (/^(?:cameras?|lenses?|technical|process|negative|aspect ratio)$/i.test(text)) return false;
  // Cinemateca sometimes returns unrelated linked UI labels in the Cameras subsection.
  // Keep only recognisable camera bodies or cinema lens makers/series.
  const knownGear = /\b(?:arri|arriflex|arricam|aaton|imax|panavision|moviecam|red(?: digital cinema)?|sony|canon|blackmagic|bolex|beaumont|bell\s*&\s*howell|mitchell|eyemo|clairmont|fujinon|cooke|zeiss|angenieux|angénieux|hasselblad|kowa|atlas|ironglass|jupiter|helios|mir|optica|leitz|schneider|technovision|master prime|ultra prime|super speed|speed panchro|super baltar|petzval|sphero|vista\s*vision|nikon|sigma|tamron|tokina|olympus|panasonic|fujifilm|samyang|rokinon|voigtlander|laowa|dzo|sirui|viltrox|meike|yongnuo|luna zoom|z\s*cam)\b/i;
  return knownGear.test(text);
}

export function stripSceneQualifiers(value) {
  return String(value || "")
    .replace(/\s*\(([^()]*)\)/g, (note, detail) => /\bscenes?\b/i.test(detail) ? "" : note)
    .replace(/\s+/g, " ").trim();
}

export function splitCameraLens(entries = []) {
  const camera = [], lens = [];
  const add = (list, value) => {
    const cleaned = stripSceneQualifiers(value).replace(/\s+/g, " ").trim();
    if (cleaned && !list.some((item) => item.toLowerCase() === cleaned.toLowerCase())) list.push(cleaned);
  };
  for (const entry of entries) {
    const pairings = splitCinematecaPairings(entry);
    const groups = pairings.flatMap((pairing) => String(pairing || "").split(/\s*[·•]\s*/).map((x) => x.trim()).filter(Boolean));
    for (const group of groups) {
      const withoutSceneNotes = stripSceneQualifiers(group);
      const comma = withoutSceneNotes.indexOf(",");
      let body = "", lensText = "";
      if (comma >= 0) {
        body = withoutSceneNotes.slice(0, comma).trim();
        lensText = withoutSceneNotes.slice(comma + 1).trim();
      } else {
        const implicit = /\s+and\s+(?=(?:Panavision|Zeiss|Cooke|Angenieux|Angénieux|Canon|Nikon|Sigma|Tamron|Tokina|Olympus|Panasonic|Fujifilm|Samyang|Rokinon|Voigtlander|Laowa|DZO|Sirui|Meike|Yongnuo|Arri|Fujinon|Hasselblad|Kowa|Atlas|IronGlass|Jupiter|Helios|Mir|Optica|Leitz|Schneider|Technovision)\b)/i.exec(withoutSceneNotes);
        if (implicit && isCameraBodyGear(withoutSceneNotes.slice(0, implicit.index))) {
          body = withoutSceneNotes.slice(0, implicit.index).trim();
          lensText = withoutSceneNotes.slice(implicit.index).replace(/^\s+and\s+/i, "").trim();
        } else if (isClearlyLensValue(withoutSceneNotes)) {
          lensText = withoutSceneNotes;
        } else {
          body = withoutSceneNotes.trim();
        }
      }
      if (body) add(camera, body);
      if (!lensText) continue;
      const normalizedLensText = lensText.replace(/\s+Lens(?:es)?\.?$/i, "").trim();
      const lensNames = normalizedLensText.replace(/,\s*and\s+/gi, ", ").split(/\s*,\s*|\s+and\s+/i).map((x) => x.trim()).filter(Boolean);
      let lensBrand = "";
      for (const name of lensNames) {
        // A malformed/flattened pair may place a second camera body in the lens list.
        // Reclassify explicit camera models instead of displaying them as lenses.
        if (isCameraBodyGear(name)) { add(camera, name); lensBrand = ""; continue; }
        if (LENS_BRAND.test(name)) {
          lensBrand = LENS_BRAND.exec(name)?.[0] || "";
          add(lens, name);
        } else {
          add(lens, (lensBrand ? lensBrand + " " : "") + name);
        }
      }
    }
  }
  return { camera, lens };
}

export function normalizedFilmIdentity(film) {
  const raw = String(film.t || film.title || "").trim();
  // Film lists often carry Wikipedia disambiguators, e.g. "(film)", "(2025 Mexican film)",
  // or "(American TV series)". These are not part of Cinemateca's title/slug.
  const disambiguator = /\s*\((?:(?:18|19|20|21)\d{2}\s+)?[^()]*\b(?:film|movie|tv series|television series|mini series|series|documentary)\b[^()]*\)\s*$/i;
  const yearMatch = raw.match(/\(((?:18|19|20|21)\d{2})(?=\s+[^()]*\b(?:film|movie|tv series|television series|mini series|series|documentary)\b)[^()]*\)\s*$/i);
  const embeddedYear = yearMatch ? Number(yearMatch[1]) : 0;
  return {
    title: raw.replace(disambiguator, "").trim(),
    year: Number(film.y || film.year || embeddedYear || 0),
  };
}

export function cinematecaMovieUrl(film) {
  const identity = normalizedFilmIdentity(film);
  const slug = slugify(identity.title);
  return "https://cinemateca.co/movie/" + (identity.year >= 1888 && identity.year <= 2100 ? slug + "-" + identity.year : slug);
}

export function cinematecaMovieUrlCandidates(film) {
  const identity = normalizedFilmIdentity(film);
  const primary = cinematecaMovieUrl(film);
  const legacy = "https://cinemateca.co/movie/" + slugify(identity.title);
  // Cinemateca has used both year-qualified and legacy title-only film routes.
  // Legacy pages are accepted only after exact title/year validation (including years
  // embedded in Wikipedia-style disambiguators).
  return [...new Set([primary, legacy])];
}

export async function resolveCinematecaFilmPage(film, fetchImpl = fetch) {
  const candidates = cinematecaMovieUrlCandidates(film);
  const failures = [];
  for (const url of candidates) {
    const response = await fetchImpl(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; DoPGazette/1.0; +https://github.com/ngnmphuc/dop-gazette)", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.8" },
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 403 || response.status === 429) return { response, url };
    if (response.status === 404) { failures.push(url + " → HTTP 404"); continue; }
    if (!response.ok) { failures.push(url + " → HTTP " + response.status); continue; }
    const html = await response.text();
    if (!pageIdentityMatches(html, film)) {
      failures.push(url + " → title/year mismatch");
      continue;
    }
    return { response, url, html };
  }
  throw new Error("No exact Cinemateca title/year page found: " + failures.join("; ").slice(0, 140));
}

export function pageIdentityMatches(html, film) {
  const headingHtml = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  if (!headingHtml) return false;
  const heading = clean(headingHtml);
  const headingYear = Number(heading.match(/\b(18|19|20|21)\d{2}\b/)?.[0] || 0);
  const identity = normalizedFilmIdentity(film);
  const expectedYear = identity.year;
  const title = heading.replace(/\b(18|19|20|21)\d{2}\b/g, "").trim();
  if (norm(title) !== norm(identity.title)) return false;
  if (expectedYear && headingYear !== expectedYear) return false;
  return true;
}
export function preserveCachedRecordOnFailure(record, cached, url = record.url) {
  // A failed refresh is not evidence that previously captured technical data disappeared.
  // Carry cached values only when the source URL still identifies the same title/year record.
  if (!cached || cached.url !== url || record.url !== url) return record;
  for (const key of ["cameraEntries", "camera", "lens", "negative", "aspectRatio"]) {
    const oldValues = Array.isArray(cached[key]) ? cached[key] : [];
    const newValues = Array.isArray(record[key]) ? record[key] : [];
    const merged = [];
    for (const value of [...oldValues, ...newValues]) {
      const text = String(value || "").trim();
      if (text && !merged.some((item) => String(item).toLowerCase() === text.toLowerCase())) merged.push(text);
    }
    record[key] = merged;
  }
  const hasCachedData = ["camera", "lens", "negative", "aspectRatio"].some((key) => record[key].length);
  if (hasCachedData) record.status = "found";
  record.previousDataPreserved = hasCachedData;
  return record;
}

export function shouldSkipDailyInterval(lastRun, now, interval, force) {
  return !force && Number.isFinite(lastRun) && now - lastRun < interval;
}

export function cinematographyPriorityIds(festivalData, films = []) {
  const ids = new Set();
  const byTitle = new Map();
  const addTitle = (key, record) => {
    if (!key) return;
    const list = byTitle.get(key) || [];
    if (!list.some((item) => item.id === record.id && item.year === record.year)) list.push(record);
    byTitle.set(key, list);
  };
  for (const film of films) {
    const id = String(film.im || film.imdb || "");
    if (!/^tt\d+$/.test(id)) continue;
    const identity = normalizedFilmIdentity(film);
    const record = { id, year: identity.year };
    addTitle(norm(film.t || film.title), record);
    addTitle(norm(identity.title), record);
  }
  const resolveTitle = (title, year) => {
    const identity = normalizedFilmIdentity({ t: title, y: year });
    const candidates = new Map();
    for (const key of new Set([norm(title), norm(identity.title)])) {
      for (const item of byTitle.get(key) || []) candidates.set(item.id, item);
    }
    const values = [...candidates.values()];
    if (identity.year) {
      const exactYear = values.filter((item) => item.year === identity.year);
      if (exactYear.length === 1) return exactYear[0].id;
      if (exactYear.length > 1) return "";
      // A yearless index record is usable only when no competing known-year version exists.
      const yearless = values.filter((item) => !item.year);
      if (values.every((item) => !item.year) && yearless.length === 1) return yearless[0].id;
      return "";
    }
    return values.length === 1 ? values[0].id : "";
  };
  const addFilm = (film) => {
    if (!film || typeof film !== "object") return;
    const id = String(film.im || film.imdb || "");
    const title = film.t || film.title || film.film;
    // A direct IMDb ID is authoritative. Otherwise resolve title aliases with year-aware
    // disambiguation so "Dune: Part Three" matches "(2026 film)" without merging namesakes.
    const resolved = /^tt\d+$/.test(id) ? id : resolveTitle(title, film.y || film.year);
    if (resolved) ids.add(resolved);
  };
  const walk = (value, cineContext = false) => {
    if (Array.isArray(value)) { for (const item of value) walk(item, cineContext); return; }
    if (!value || typeof value !== "object") return;
    const category = String(value.a || value.category || value.name || value.prize || "");
    const context = cineContext || /cinematograph|camera\s*prize/i.test(category);
    if (context && (value.t || value.title || value.film || value.im || value.imdb)) addFilm(value);
    if (Array.isArray(value.nom) && value.nom.some((n) => /cinematograph|camera\s*prize/i.test(String(n)))) addFilm(value);
    for (const [key, child] of Object.entries(value)) {
      const childContext = context || /^(?:cine|cinematography|cameraPrize|camera_prize)$/i.test(key);
      walk(child, childContext);
    }
  };
  walk(festivalData);
  return ids;
}

async function main() {
  const meta = read(path.join(DATA, "film-metadata.json"), { films: [] });
  const file = path.join(DATA, "camera-lens.json");
  const state = read(file, { v: 1, updatedAt: null, lastRunAt: null, items: {} });
  const festivalData = read(path.join(DATA, "festivals.json"), {});
  state.items ||= {};
  // Reparse cached source pairings with the current camera/lens parser. This upgrades existing
  // records without another Cinemateca request, and moves known camera bodies out of the lens list.
  let cacheNormalizationChanged = false;
  for (const [id, entry] of Object.entries(state.items)) {
    const before = JSON.stringify({
      cameraEntries: entry.cameraEntries || [], camera: entry.camera || [], lens: entry.lens || [],
    });
    const normalized = reparseCachedGearRecord(entry);
    Object.assign(entry, normalized);
    const after = JSON.stringify({
      cameraEntries: entry.cameraEntries || [], camera: entry.camera || [], lens: entry.lens || [],
    });
    if (before !== after) cacheNormalizationChanged = true;
  }
  const now = Date.now();
  const interval = Number(process.env.CAMERA_LENS_INTERVAL_HOURS || 24) * 3600000;
  const lastRun = Date.parse(state.lastRunAt || "");
  const blockedUntil = Date.parse(state.blockedUntil || "");
  const force = /^(1|true|yes)$/i.test(String(process.env.CAMERA_LENS_FORCE || ""));
  const priorityIds = ["tt21357150", "tt31378509", "tt22084616", "tt11995650", "tt33764258"];
  const priority = new Map(priorityIds.map((id, index) => [id, index]));
  const festivalPriorityIds = cinematographyPriorityIds(festivalData, meta.films || []);
  const priorityNeedsCheck = hasUnseenPriorityFilm(festivalPriorityIds, state.items);
  const priorityOnly = !force && priorityNeedsCheck;
  const saveCacheNormalization = () => {
    if (!cacheNormalizationChanged) return;
    state.updatedAt = new Date().toISOString();
    state.stats = {
      checked: Object.keys(state.items).length,
      found: Object.values(state.items).filter((x) => x.status === "found").length,
      noData: Object.values(state.items).filter((x) => x.status === "no-data").length,
      unavailable: Object.values(state.items).filter((x) => ["unavailable", "rate-limited"].includes(x.status)).length,
    };
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state));
    console.log("Reparsed cached Cinemateca camera/lens pairings without network requests.");
  };
  if (Number.isFinite(blockedUntil) && now < blockedUntil) {
    saveCacheNormalization();
    console.log("Cinemateca technical-data backfill paused until " + state.blockedUntil + " after a Cinemateca access error.");
    return;
  }
  if (shouldSkipDailyInterval(lastRun, now, interval, force) && !priorityNeedsCheck) {
    saveCacheNormalization();
    console.log("Cinemateca technical-data backfill skipped: daily interval has not elapsed.");
    return;
  }
  const limit = Math.max(1, Math.min(200, Number(process.env.CAMERA_LENS_LIMIT || 200)));
  const candidates = (meta.films || []).filter((f) => /^tt\d+$/.test(String(f.im || f.imdb || "")))
    .filter((f) => {
      const id = String(f.im || f.imdb || "");
      // Forced runs refresh the full priority set. When the daily interval is active,
      // a targeted completion pass fetches only priority films with no cached record;
      // existing source pairings are reparsed above without re-hitting Cinemateca.
      if (force && (priority.has(id) || festivalPriorityIds.has(id))) return true;
      if (priorityOnly) return festivalPriorityIds.has(id) && !state.items[id];
      const old = state.items[id];
      if (!old || !String(old.source || "").startsWith("Cinemateca")) return true;
      // Refresh legacy title-only slugs so a same-title film from another year
      // cannot remain attached to this IMDb record.
      if (old.url !== cinematecaMovieUrl(f)) return true;
      // Revisit camera/lens records written by the first Cinemateca pass before these two fields existed.
      if (!Array.isArray(old.negative) || !Array.isArray(old.aspectRatio)) return true;
      const invalidGear = (values) => (Array.isArray(values) ? values : []).some((v) => !isUsableGearValue(v));
      if (invalidGear(old.camera) || invalidGear(old.lens) || invalidGear(old.cameraEntries)) return true;
      if ((old.negative || []).some((v) => !isFilmNegativeFormat(v))) return true;
      if (!(old.lens || []).length && (old.cameraEntries || []).some((v) => String(v).includes(","))) return true;
      const days = old.status === "found" ? 180 : old.status === "no-data" ? 7 : 3;
      return now - Date.parse(old.checkedAt || 0) > days * DAY;
    })
    .sort((a, b) => {
      const aid = String(a.im || a.imdb || ""), bid = String(b.im || b.imdb || "");
      const priorityRank = (id) => priority.has(id) ? priority.get(id) : 999;
      const festivalRank = (id) => festivalPriorityIds.has(id) ? 0 : 1;
      const score = (f) => ((f.dop || []).length ? 4 : 0) + (f.y && f.y >= 2020 ? 2 : 0) + 1;
      return priorityRank(aid) - priorityRank(bid) || festivalRank(aid) - festivalRank(bid) || score(b) - score(a) || Number(b.y || 0) - Number(a.y || 0);
    }).slice(0, limit);
  let found = 0, empty = 0, failed = 0;
  for (const film of candidates) {
    const imdb = String(film.im || film.imdb);
    const url = cinematecaMovieUrl(film);
    const record = { imdb, title: film.t || film.title, year: film.y || null, url, checkedAt: new Date().toISOString(), status: "unavailable", cameraEntries: [], camera: [], lens: [], negative: [], aspectRatio: [], source: "Cinemateca" };
    try {
      const resolved = await resolveCinematecaFilmPage(film);
      const response = resolved.response;
      record.resolvedUrl = resolved.url;
      if (response.status === 403 || response.status === 429) {
        record.status = "rate-limited";
        preserveCachedRecordOnFailure(record, state.items[imdb], url);
        state.items[imdb] = record;
        state.blockedUntil = new Date(now + (response.status === 403 ? 3 : 1) * DAY).toISOString();
        failed++;
        console.log("Cinemateca technical page unavailable (" + response.status + "); pausing to respect source limits.");
        break;
      }
      if (!response.ok) throw new Error("HTTP " + response.status);
      const html = resolved.html ?? await response.text();
      if (!pageIdentityMatches(html, film)) throw new Error("Cinemateca slug resolved to a different film; refusing mismatched gear");
      if (!/\bTechnical\b/i.test(html)) throw new Error("Cinemateca technical section missing; not recording false no-data");
      const entries = parseCameraEntries(html);
      const parts = splitCameraLens(entries);
      const technical = parseCinematecaTechnicalFields(html);
      // A refresh must never erase previously captured gear when the source returns a partial section.
      // Never carry technical fields across a URL/film-identity change. This also
      // purges stale data previously scraped from a same-title film (e.g. 1994).
      const cached = state.items[imdb] || {};
      const previous = cached.url === url && pageIdentityMatches(html, film) ? cached : {};
      const mergeKnown = (fresh, old, gear = false) => {
        const out = [];
        for (const value of [...(Array.isArray(old) ? old : []), ...(Array.isArray(fresh) ? fresh : [])]) {
          const text = String(value || "").trim();
          const key = text.toLowerCase();
          if (text && (!gear || isUsableGearValue(text)) && !out.some((item) => String(item).trim().toLowerCase() === key)) out.push(text);
        }
        return out;
      };
      record.cameraEntries = mergeKnown(entries, previous.cameraEntries, true);
      record.camera = mergeKnown(parts.camera, previous.camera, true);
      record.lens = mergeKnown(parts.lens, previous.lens, true);
      Object.assign(record, normalizeGearLists(record.camera, record.lens));
      record.negative = mergeKnown(technical.negative, previous.negative);
      record.aspectRatio = mergeKnown(technical.aspectRatio, previous.aspectRatio);
      const hasData = record.camera.length || record.lens.length || record.negative.length || record.aspectRatio.length;
      record.status = hasData ? "found" : "no-data";
      if (hasData) found++; else empty++;
    } catch (error) {
      record.status = "unavailable";
      record.error = String(error?.message || error).slice(0, 180);
      preserveCachedRecordOnFailure(record, state.items[imdb], url);
      failed++;
    }
    state.items[imdb] = record;
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }
  if (found || empty) delete state.blockedUntil;
  state.lastRunAt = new Date().toISOString();
  state.updatedAt = state.lastRunAt;
  state.stats = { checked: Object.keys(state.items).length, found: Object.values(state.items).filter((x) => x.status === "found").length, noData: Object.values(state.items).filter((x) => x.status === "no-data").length, unavailable: Object.values(state.items).filter((x) => ["unavailable", "rate-limited"].includes(x.status)).length };
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state));
  console.log("Cinemateca film technical-data backfill" + (force ? " (forced priority refresh)" : "") + ": " + candidates.length + " checked this run; " + found + " found, " + empty + " no data, " + failed + " unavailable; " + festivalPriorityIds.size + " festival cinematography-priority films queued; " + state.stats.checked + " cached total.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
