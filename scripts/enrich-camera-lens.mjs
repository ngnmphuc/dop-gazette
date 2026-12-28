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

export function cinematecaTechnicalText(html) {
  const headings = [...html.matchAll(/<h[1-6]\b[^>]*>\s*Technical\s*<\/h[1-6]>/gi)];
  const technical = headings.length ? headings[headings.length - 1] : /\bTechnical\b/i.exec(html);
  if (!technical) return "";
  const tail = html.slice(technical.index + technical[0].length);
  // The section ends at Filming Locations or, on films without locations, at the page chrome that follows it. Without
  // that second stop the last field swallowed the related-films list and Next.js payload (Dec 2026, an aspect ratio).
  const end = /<h[1-6]\b[^>]*>\s*Filming Locations\s*<\/h[1-6]>/i.exec(tail) || /\bFilming Locations\b/i.exec(tail)
    || /<script\b|\bMore like this\b|\bAppears In\b|\bFilms Like This\b|\bFilm Facts\b|self\.__next_f/i.exec(tail);
  return clean(tail.slice(0, end ? end.index : Math.min(tail.length, 30000)));
}

export function parseTechnicalField(html, field) {
  if (typeof html !== "string" || !html) return [];
  const text = cinematecaTechnicalText(html);
  if (!text) return [];
  const labels = /(?<!\()\b(?:VFX Houses|Aspect Ratio|Film Stock|Shot Length|Filming Locations|Laboratory|(?<!\bColou?r |\bWhite )Negative|Process|Cameras|Sound|Audio|Color(?!\s+Negative)|Print)\b/gi;
  const target = String(field || "").toLowerCase();
  const found = [...text.matchAll(labels)];
  // "Red Digital Cinema Cameras": the word closing a name in the list is not the heading again
  const matches = found.filter((m, i) => {
    if (!/^cameras$/i.test(m[0]) || !found.slice(0, i).some((x) => /^cameras$/i.test(x[0]))) return true;
    const after = text.slice(m.index + m[0].length, found[i + 1]?.index ?? text.length).trim();
    return after !== "" && !/^(?:,|Lenses\b)/i.test(after);
  });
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

const DIGITAL_RECORDING = /\b(?:codex|axsm|cfexpress|redcode|arriraw|prores|braw|x-ocn|hdcam|xavc|raw)\b/i;
export function isFilmNegativeFormat(value) {
  const v = String(value || "").trim();
  if (!v || /\b(?:codex|axsm|cfexpress|redcode|raw|arriraw|prores|braw|digital|ssd|memory card)\b/i.test(v)) return false;
  return /\b(?:super\s*)?(?:8|16|35|65|70)\s*mm\b|\b15\s*\/\s*70\s*mm\b|\b(?:vistavision|techniscope|ultra panavision 70|super panavision 70|imax film|kodak (?:vision\d|5219|5207|5203|5213|5222|tri-x|double-x|ektachrome)|fuji(?:film)? (?:eterna|velvia|pro\d+))\b/i.test(v)
    || /\b(?:kodak|eastman|fuji(?:color|film)?|agfa(?:color)?|orwo|ilford|gevacolor)\b.*(?:\b\d{2,4}[TD]\b|\b[578]\d{3}\b|\b(?:double|plus|tri|super)-?x\b|negative)/i.test(v);
}

/** One aspect-ratio value: page text that leaked in after the ratio is cut, a value with no ratio is refused. */
export function cleanAspectRatio(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const cut = text.split(/\s*(?:More like this|Appears In|Films Like This|Film Facts|self\.__next_f)\b/i)[0].trim();
  if (!/\d/.test(cut) || cut.length > 160 || /[{}<>"\\]/.test(cut)) return "";
  return cut;
}

export function parseCinematecaTechnicalFields(html) {
  const listed = parseTechnicalField(html, "Negative").flatMap((v) => v.split(/\s*,\s*/)).map((v) => v.trim());
  // Pages of the second layout name the emulsions under "Film Stock" ("Kodak Vision3 500T 5219/7219 Neg. Film")
  const stocks = parseTechnicalField(html, "Film Stock").flatMap((v) => v.split(/\s*,\s*/)).map((v) => v.replace(/\s+(?:Neg\.?\s*)?Film$/i, "").trim());
  const negative = [...new Set([...listed, ...stocks].filter(isFilmNegativeFormat))];
  const aspectRatio = parseTechnicalField(html, "Aspect Ratio").map(cleanAspectRatio).filter(Boolean);
  return { negative, aspectRatio };
}

/** What a digital camera records ("ARRIRAW", "Codex"): a field of its own, never film negative. */
export function parseRecordingFormat(html) {
  const values = ["Negative", "Process"].flatMap((field) => parseTechnicalField(html, field)).flatMap((v) => v.split(/\s*,\s*/)).map((v) => v.trim());
  return [...new Set(values.filter((v) => DIGITAL_RECORDING.test(v) && v.length < 60))];
}

const LENS_BRAND = /^(?:Panavision|Zeiss|Cooke|Angenieux|Angénieux|Canon|Nikon|Sigma|Tamron|Tokina|Olympus|Panasonic|Fujifilm|Samyang|Rokinon|Voigtlander|Laowa|DZO|Sirui|Meike|Yongnuo|Arri(?:\/Zeiss)?|Fujinon|Hasselblad|Kowa|Atlas|IronGlass|Jupiter|Helios|Mir|Optica|Leitz|Schneider|Technovision|Masterbuilt|Zero\s+Optik|Vantage|Hawk|Bausch\s*&\s*Lomb|Sony|Lomo|P\+S\s+Technik|Ancient\s+Optics|Xelmus|Blazar|Viltrox|Luna|Caldwell|Heroes|Gecko-Cam|TLS|Leica)\b/i;
// Recorders, action cameras and consumer cameras that a source lists after a lens set ("… Lenses , GoPro")
const OTHER_BODY = /\b(?:gopro|dji|insta360|phantom\s+(?:flex|v\d)|ikegami|minolta\s+xl|kodak\s+super\s*8|beaulieu|canon\s+(?:scoopic|auto\s+zoom)|panasonic\s+(?:ag|au|aj)-|sony\s+(?:dcr|dvw|dxc|pmw|pxw|hdr|nex|ilce|burano|a7|f\d{1,2}\b)|arri\s+(?:16\s*sr|235|416|435|765|amira)\b)/i;

export function isCameraBodyGear(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || /\blenses?\b/i.test(text)) return false;
  if (OTHER_BODY.test(text)) return true;
  return /\b(?:arri\s+(?:rental\s+)?(?:alexa\b|dna\s+lf\b)|arricam\b|arriflex\b|aaton\b|imax\s+(?:msm|keighley|mk|gt|sr)\b|panavision\s+(?:panaflex|millennium|65\s+hr\s+camera)\b|(?:panavision\s+)?beaumont\s+vistavision\s+camera\b|moviecam\b|red(?:\s+digital cinema)?\s+(?:weapon|raptor|v-?raptor|dragon|epic|komodo|one)\b|sony\s+(?:cinealta|venice|fx\d|hvr-[a-z0-9-]+|hdw-[a-z0-9-]+)\b|z\s*cam\s+(?:e|f|s)\d[a-z0-9-]*\b|canon\s+(?:c\d{2}|eos|cinema)\b|blackmagic\s+(?:ursa|production)\b|bolex\s+[a-z0-9]|bell\s*&\s*howell\b|mitchell\b|eyemo\b)/i.test(text);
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

// Comparison key: case, accents ("Angenieux" = "Angénieux") and a "Lenses" suffix do not make a different item
const gearKey = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/\s+lens(?:es)?\.?$/, "").replace(/^panavision\s+(?=beaumont\s+vistavision\s+camera$)/, "").replace(/\s+/g, " ").trim();

export function normalizeGearLists(camera = [], lens = []) {
  const bodies = [], lenses = [];
  const bodyName = (value) => {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    // A lens maker carried over from the preceding pairing is not part of a camera name ("Cooke Sony FX6"); the
    // model that follows is kept whole ("Sony CineAlta Venice 2" is not "Sony CineAlta")
    const own = /\b(?:Sony\s|GoPro|DJI|Insta360|Phantom\s|Ikegami|Minolta\s|Kodak\s+Super|Bolex|Beaulieu|Canon\s+(?:Scoopic|Auto\s+Zoom))/i.exec(text);
    if (own) {
      const before = text.slice(0, own.index).trim(), brand = LENS_BRAND.exec(before);
      const name = brand && brand[0].length === before.length ? text.slice(own.index) : text;
      return /^Sony\s/i.test(name) ? name.replace(/\s+Cameras?$/i, "") : name;
    }
    if (/\bBeaumont\s+VistaVision\s+Camera\b/i.test(text)) return "Beaumont VistaVision Camera";
    return text;
  };
  const add = (list, value) => {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (text && !list.some((item) => gearKey(item) === gearKey(text))) list.push(text);
  };
  for (const value of camera || []) {
    if (isCameraBodyGear(value)) add(bodies, bodyName(value));
    else if (isImplicitCameraLensPair(value)) continue;
    else if (isClearlyLensValue(value)) add(lenses, String(value).replace(/\s+Lens(?:es)?\.?$/i, "").trim());
    else add(bodies, value);
  }
  for (const value of lens || []) {
    if (isCameraBodyGear(value)) add(bodies, bodyName(value));
    else add(lenses, String(value || "").replace(/\s+Lens(?:es)?\.?$/i, ""));
  }
  return { camera: bodies, lens: lenses };
}

export function reparseCachedGearRecord(entry = {}) {
  const cameraEntries = (Array.isArray(entry.cameraEntries) ? entry.cameraEntries : []).filter(isUsableGearValue);
  const camera = (Array.isArray(entry.camera) ? entry.camera : []).filter(isUsableGearValue);
  const lens = (Array.isArray(entry.lens) ? entry.lens : []).filter(isUsableGearValue);
  const stated = splitCameraLens(cameraEntries.filter((v) => STATED.test(v)));
  const split = splitCameraLens(cameraEntries.filter((v) => !STATED.test(v)));
  const loose = normalizeGearLists(split.camera, split.lens);
  const join = (a, b) => [...a, ...b.filter((v) => !a.some((x) => gearKey(x) === gearKey(v)))];
  const parsed = { camera: join(stated.camera, loose.camera), lens: join(stated.lens, loose.lens) };
  // The raw pairings are the source text. A stored value that is only a cut-off or wrongly prefixed form of a value
  // parsed from them ("Panavision C-", "Sony CineAlta", "Cooke DJI Camera") is replaced by it; any other is kept.
  const fromSource = [...parsed.camera, ...parsed.lens].map(gearKey);
  const own = (value) => { const k = gearKey(value); return !fromSource.some((p) => p === k || p.startsWith(k) || k.endsWith(" " + p)); };
  // Items under the source's own headings are not sorted again by their wording ("Panavision Silent Reflex PSR")
  const kept = normalizeGearLists(camera.filter(own), lens.filter(own));
  const out = { ...entry, cameraEntries, camera: join(parsed.camera, kept.camera), lens: join(parsed.lens, kept.lens) };
  if (Array.isArray(entry.aspectRatio)) out.aspectRatio = entry.aspectRatio.map(cleanAspectRatio).filter(Boolean);
  const notes = equipmentNotes(cameraEntries);
  if (notes.length) out.notes = notes; else delete out.notes;
  return out;
}

export function hasUnseenPriorityFilm(priorityIds, items = {}) {
  return [...priorityIds].some((id) => !items[id]);
}

function splitCinematecaPairings(value) {
  // Cinemateca flattens repeated camera/lens pairings into one comma-separated line.
  // Split only at recognisable camera-body starts; lens manufacturers/series remain in the
  // preceding pairing and are subsequently parsed by splitCameraLens().
  const start = /,\s*(?=(?:ARRI\s+Alexa\b|Arri\s+Alexa\b|ARRICAM\b|Arricam\b|Arriflex\b|Aaton\b|IMAX\s+(?:MSM|Keighley|MK|GT|SR)\b|Panavision\s+Panaflex\b|Panavision\s+Millennium\b|(?:Panavision\s+)?Beaumont\s+VistaVision\s+Camera\b|Moviecam\b|RED\s+(?:Weapon|Raptor|V\-?Raptor|Dragon|Epic|Komodo|One)\b|Sony\s+(?:VENICE|FX\d|HVR\-[A-Z0-9-]+|F\d|CineAlta)\b|Canon\s+(?:C\d{2}|EOS|Cinema)\b|Blackmagic\s+(?:URSA|Production)\b|Bolex\s+[A-Z0-9]))/i;
  // The source also ends a pairing with " , " or with "… Lenses," ("… T-Series Lenses , GoPro"): what follows is a new
  // camera, not another lens. "BODY Camera Lenses X" is one pairing written without its comma.
  return String(value || "").replace(/\s+Cameras?\s+Lenses?\s+(?=\S)/i, ", ")
    .split(/\s+,\s*|(?<=\bLens(?:es)?),\s*/i).flatMap((part) => part.split(start)).map((s) => s.trim()).filter(Boolean);
}

/** Scope notes the source gives for a pairing ("… (some scenes)"), kept next to the clean camera and lens names. */
export function equipmentNotes(entries = []) {
  const out = [];
  for (const entry of entries || []) for (const pairing of (STATED.test(entry) ? [statedName(entry)] : splitCinematecaPairings(entry)).flatMap((x) => x.split(/\s*[·•]\s*/))) {
    const note = [...pairing.matchAll(/\(([^()]*)\)/g)].map((m) => m[1].trim()).filter((d) => SCOPE_NOTE.test(d));
    if (!note.length) continue;
    const gear = stripSceneQualifiers(pairing).replace(/\s+Lens(?:es)?$/i, "").trim();
    const text = gear + " — " + note.join("; ");
    if (gear && !out.includes(text)) out.push(text);
  }
  return out;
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

// Entries of a page that lists cameras and lenses under headings of their own keep the heading in front of the name:
// the field is then the source's statement, not a guess from the wording
const STATED = /^(Camera|Lens): (.+)$/;
/** Second Cinemateca layout: "Cameras A Camera , B Camera Lenses C Lenses , D Lens". Returns [] for the first one. */
export function parseSeparateFields(html) {
  const field = parseTechnicalField(html, "Cameras").join(" , ");
  const m = /^(.*?\bCameras?)\s+Lenses\s+(.+)$/i.exec(field);
  const list = (text) => text.split(/\s+,\s*/).map((v) => v.trim()).filter(Boolean);
  if (m && !/\bLens(?:es)?\b/i.test(m[1])) return [...list(m[1]).map((v) => "Camera: " + v), ...list(m[2]).map((v) => "Lens: " + v)];
  // the same layout with no lenses known: every item is a camera by name
  const items = list(field);
  return items.length && items.every((v) => /\bCameras?$/i.test(v) && !/,|\blens/i.test(v)) ? items.map((v) => "Camera: " + v) : [];
}
const statedName = (entry) => {
  const [, kind, name] = STATED.exec(entry);
  if (kind === "Lens") return name.replace(/\s+Lens(?:es)?(?=\s*(?:\(|$))/i, "").trim();
  const short = name.replace(/\s+Cameras?$/i, "").trim();
  return /\s/.test(short) ? short : name;
};

export function parseCameraEntries(html) {
  if (typeof html !== "string" || !html) return [];
  const separate = parseSeparateFields(html);
  if (separate.length) return separate;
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
  if (STATED.test(text)) return !/<\/?[a-z][^>]*>|font-size:|var\(--|srcset/i.test(text); // named by the source: any maker
  // Reject HTML/CSS, responsive-image attributes, JSON fragments and page chrome.
  if (/<\/?[a-z][^>]*>|font-size:|var\(--|initial-scale|viewport|maximum-scale|minimum-scale|user-scalable|srcset|\b(?:aspectRatios|soundMixes|colorations|technicalSpecifications|productionCompanies)\b/i.test(text)) return false;
  if (/\bsenn?heiser\b/i.test(text) && !/,/.test(text)) return false; // microphones
  if (/^(?:cameras?|lenses?|technical|process|negative|aspect ratio)$/i.test(text)) return false;
  // Cinemateca sometimes returns unrelated linked UI labels in the Cameras subsection.
  // Keep only recognisable camera bodies or cinema lens makers/series.
  const knownGear = /\b(?:arri|arriflex|arricam|aaton|imax|panavision|moviecam|red(?: digital cinema)?|sony|canon|blackmagic|bolex|beaumont|bell\s*&\s*howell|mitchell|eyemo|clairmont|fujinon|cooke|zeiss|angenieux|angénieux|hasselblad|kowa|atlas|ironglass|jupiter|helios|mir|optica|leitz|schneider|technovision|master prime|ultra prime|super speed|speed panchro|super baltar|petzval|sphero|vista\s*vision|nikon|sigma|tamron|tokina|olympus|panasonic|fujifilm|samyang|rokinon|voigtlander|laowa|dzo|sirui|viltrox|meike|yongnuo|luna zoom|z\s*cam|hawk|vantage|xelmus|blazar|caldwell|lomo|ancient optics|masterbuilt|zero optik|signature (?:prime|zoom)|leica|heroes|gecko-cam|bausch\s*&\s*lomb)\b|\bp\+s technik\b/i;
  return knownGear.test(text) || OTHER_BODY.test(text);
}

const SCOPE_NOTE = /\b(?:scenes?|sequences?|shots?|footage|flashbacks?|segments?|inserts?|second unit|additional camera)\b/i;
export function stripSceneQualifiers(value) {
  return String(value || "")
    .replace(/\s*\(([^()]*)\)/g, (note, detail) => SCOPE_NOTE.test(detail) ? "" : note)
    .replace(/\s+/g, " ").trim();
}

export function splitCameraLens(entries = []) {
  const camera = [], lens = [];
  const add = (list, value) => {
    const cleaned = stripSceneQualifiers(value).replace(/\s+/g, " ").trim();
    if (cleaned && !list.some((item) => item.toLowerCase() === cleaned.toLowerCase())) list.push(cleaned);
  };
  for (const entry of entries) {
    if (STATED.test(entry)) { add(/^Lens/.test(entry) ? lens : camera, statedName(entry)); continue; }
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
      const listed = normalizedLensText.replace(/,\s*and\s+/gi, ", ").split(/\s*,\s*|\s+and\s+/i).map((x) => x.trim()).filter(Boolean);
      // "C- and E-Series" names two series: C-Series and E-Series
      const lensNames = listed.map((x, i) => /(?:^|\s)[A-Z]-$/.test(x) && listed.slice(i + 1).some((y) => /(?:^|\s)[A-Z]-Series\b/i.test(y)) ? x + "Series" : x);
      let lensBrand = "";
      for (const name of lensNames) {
        // A malformed/flattened pair may place a second camera body in the lens list.
        // Reclassify explicit camera models instead of displaying them as lenses.
        if (isCameraBodyGear(name)) { add(camera, name); lensBrand = ""; continue; }
        if (LENS_BRAND.test(name)) {
          // "P+S Technik Skate Scope Masterbuilt Portrait and Soft Flare": the set that follows is the last maker's
          lensBrand = /\bMasterbuilt\b/i.test(name) ? "Masterbuilt" : LENS_BRAND.exec(name)?.[0] || "";
          add(lens, name);
        } else {
          add(lens, (lensBrand ? lensBrand + " " : "") + name);
        }
      }
    }
  }
  return { camera, lens };
}

/** Release year of a film record: its own year, else the earliest dated release (Wikidata), else 0. */
export function releaseYearOf(film = {}) {
  const own = Number(film.y || film.year || 0);
  if (own) return own;
  const dates = [film.rel, ...(Array.isArray(film.rels) ? film.rels : []).map((r) => r && r.d)].map((d) => Number(String(d || "").slice(0, 4))).filter((y) => y >= 1888 && y <= 2100);
  return dates.length ? Math.min(...dates) : 0;
}

/** A television or web series: Cinemateca's /movie/ pages are films, so a page with the same title is another work. */
export function isSeriesRecord(film = {}) {
  return [film.t, film.title, film.page, film.wp].some((v) => /\([^()]*\b(?:tv|television|web|mini|limited|anthology)[\s-]*(?:mini)?series\b[^()]*\)|\((?:[^()]*\s)?(?:miniseries|series)\)/i.test(String(v || "")));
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
    year: Number(film.y || film.year || embeddedYear || releaseYearOf(film) || 0),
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

/** An error that says what the source did. Only a page that was read can support NO_DATA. */
export class SourceError extends Error {
  constructor(message, sourceStatus, reason = "") { super(message); this.sourceStatus = sourceStatus; this.reason = reason; }
}
const CHALLENGE = /awswaf|aws-waf-token|cf-chl|challenge-platform|<title>\s*(?:Just a moment|Attention Required|Access Denied)|verify you are (?:a )?human/i;
/** SUCCESS here means "a page came back"; the technical data still has to be found in it. */
export function classifyResponse(status, body = "", headers = null) {
  const wafAction = headers && typeof headers.get === "function"
    ? headers.get("x-amzn-waf-action")
    : (headers && (headers["x-amzn-waf-action"] || headers["X-Amzn-Waf-Action"]));
  if (status === 202 || wafAction) return "BLOCKED"; // AWS WAF challenge or accepted-not-delivered bot check
  if (status === 429) return "RATE_LIMITED";
  if ([401, 403, 451].includes(status)) return "BLOCKED";
  if (status >= 500) return CHALLENGE.test(body) ? "BLOCKED" : "NETWORK_ERROR";
  if (status === 404 || status === 410) return "NO_DATA";
  if (status < 200 || status >= 300) return "NETWORK_ERROR";
  return CHALLENGE.test(body) && !/<h1\b/i.test(body) && !/"technicalSpecifications"/.test(body) ? "BLOCKED" : "SUCCESS";
}

const IMDB_GRAPHQL_URL = "https://graphql.imdb.com/";
const IMDB_TECH_QUERY = `query TechSpecs($id: ID!) {
  title(id: $id) {
    id
    titleText { text }
    releaseYear { year }
    technicalSpecifications {
      aspectRatios { items { aspectRatio attributes { text } } }
      cameras { items { camera attributes { text } } }
      negativeFormats { items { negativeFormat attributes { text } } }
      processes { items { process attributes { text } } }
    }
  }
}`;

export function imdbTechnicalUrl(imdb) {
  const id = String(imdb || "").trim();
  return /^tt\d+$/.test(id) ? `https://www.imdb.com/title/${id}/technical/` : "";
}

export function parseImdbTechnicalSpecs(payload) {
  const title = payload?.data?.title;
  const ts = title?.technicalSpecifications || {};
  const cameraEntries = [];
  for (const item of ts.cameras?.items || []) {
    const raw = stripSceneQualifiers(String(item?.camera || "").trim());
    if (raw && isUsableGearValue(raw) && !cameraEntries.some((v) => v.toLowerCase() === raw.toLowerCase())) {
      cameraEntries.push(raw);
    }
  }
  const split = splitCameraLens(cameraEntries);
  const normalized = normalizeGearLists(split.camera, split.lens);
  const negative = [];
  const recordingFormat = [];
  for (const item of ts.negativeFormats?.items || []) {
    const base = String(item?.negativeFormat || "").trim();
    if (!base) continue;
    const attrs = (item?.attributes || []).map((a) => String(a?.text || "").trim()).filter(Boolean);
    const label = attrs.length ? `${base} (${attrs.join(", ")})` : base;
    if (isFilmNegativeFormat(label)) {
      if (!negative.some((v) => v.toLowerCase() === label.toLowerCase())) negative.push(label);
    } else if (DIGITAL_RECORDING.test(label)) {
      if (!recordingFormat.some((v) => v.toLowerCase() === label.toLowerCase())) recordingFormat.push(label);
    }
  }
  const aspectRatio = [];
  for (const item of ts.aspectRatios?.items || []) {
    const raw = String(item?.aspectRatio || "").replace(/\s*:\s*/g, ":").trim();
    const cleaned = cleanAspectRatio(raw);
    if (cleaned && !aspectRatio.some((v) => v.toLowerCase() === cleaned.toLowerCase())) aspectRatio.push(cleaned);
  }
  return {
    id: String(title?.id || "").trim(),
    title: String(title?.titleText?.text || "").trim(),
    year: Number(title?.releaseYear?.year || 0) || null,
    cameraEntries,
    camera: normalized.camera,
    lens: normalized.lens,
    negative,
    aspectRatio,
    recordingFormat,
  };
}

export async function fetchImdbTechnicalSpecs(imdb, fetchImpl = fetch) {
  const id = String(imdb || "").trim();
  const url = imdbTechnicalUrl(id);
  if (!url) throw new SourceError("Invalid IMDb ID: " + id, "NO_DATA", "invalid-imdb");
  let response;
  try {
    response = await fetchImpl(IMDB_GRAPHQL_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "accept": "application/json",
        "x-imdb-client-name": "imdb-web-next",
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      },
      body: JSON.stringify({ query: IMDB_TECH_QUERY, variables: { id } }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new SourceError("IMDb GraphQL request failed: " + (e?.message || e), "NETWORK_ERROR");
  }
  let kind = classifyResponse(response.status, "", response.headers);
  if (kind === "BLOCKED" || kind === "RATE_LIMITED") return { response, url, sourceStatus: kind };
  const text = await response.text();
  kind = classifyResponse(response.status, text, response.headers);
  if (kind === "BLOCKED" || kind === "RATE_LIMITED") return { response, url, sourceStatus: kind };
  if (kind !== "SUCCESS") throw new SourceError("IMDb GraphQL HTTP " + response.status, kind);
  let json;
  try { json = JSON.parse(text); } catch { throw new SourceError("IMDb GraphQL returned non-JSON body", "PARSE_ERROR"); }
  if (!json?.data?.title || json.data.title.id !== id) {
    throw new SourceError("IMDb GraphQL title not found for " + id, "NO_DATA", "title-not-found");
  }
  return { response, url, data: json, parsed: parseImdbTechnicalSpecs(json), sourceStatus: "SUCCESS" };
}

export async function resolveCinematecaFilmPage(film, fetchImpl = fetch) {
  const candidates = cinematecaMovieUrlCandidates(film);
  const failures = [];
  let status = "NO_DATA", reason = "page-not-found";
  for (const url of candidates) {
    let response;
    try {
      response = await fetchImpl(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; DoPGazette/1.0; +https://github.com/ngnmphuc/dop-gazette)", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.8" },
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) { throw new SourceError("Cinemateca request failed: " + (e?.message || e), "NETWORK_ERROR"); }
    let kind = classifyResponse(response.status);
    if (kind === "BLOCKED" || kind === "RATE_LIMITED") return { response, url, sourceStatus: kind };
    if (kind === "NO_DATA") { failures.push(url + " → HTTP " + response.status); continue; }
    const html = await response.text();
    kind = classifyResponse(response.status, html);
    if (kind === "BLOCKED") return { response, url, sourceStatus: kind };
    if (kind !== "SUCCESS") { failures.push(url + " → HTTP " + response.status); status = kind; reason = ""; continue; }
    const identity = pageIdentity(html, film);
    if (!identity.ok) {
      failures.push(url + " → " + identity.why);
      if (status === "NO_DATA") reason = "identity-mismatch";
      continue;
    }
    return { response, url, html, sourceStatus: "SUCCESS" };
  }
  throw new SourceError("No exact Cinemateca title/year page found: " + failures.join("; ").slice(0, 140), status, reason);
}

/** The director credit in Cinemateca's Film Facts ("Directed by … Released …"), or "". */
export function pageDirector(html) {
  const text = clean(html);
  return (/\bDirected by:?\s+(.{2,160}?)\s+(?:Written by|Released|Release date|Runtime|Rating|Genres?|Country|Starring|Cinematograph\w*|Language)\b/i.exec(text) || [])[1] || "";
}
// "same" when a stated director shares two name words (or the whole of a one-word name) with a known one; "different"
// when none shares any; "" when a side is missing or the evidence is thin (a transliteration)
function directorEvidence(html, film) {
  const known = (Array.isArray(film.dir) ? film.dir : film.dir ? [film.dir] : []).map((n) => norm(n)).filter(Boolean);
  const page = new Set(norm(pageDirector(html)).split(" ").filter((w) => w.length > 1));
  if (!known.length || !page.size) return "";
  let any = false;
  for (const name of known) {
    const words = name.split(" ").filter((w) => w.length > 1), hits = words.filter((w) => page.has(w)).length;
    if (hits && hits >= Math.min(2, words.length)) return "same";
    if (hits) any = true;
  }
  return any ? "" : "different";
}
export function pageIdentity(html, film) {
  const headingHtml = String(html || "").match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  if (!headingHtml) return { ok: false, why: "no title on the page" };
  if (isSeriesRecord(film)) return { ok: false, why: "the record is a series, the page is a film" };
  const heading = clean(headingHtml);
  // The year is the last one of the heading: a title may hold a number of its own ("2001: A Space Odyssey 1968")
  const years = [...heading.matchAll(/\b(?:18|19|20|21)\d{2}\b/g)];
  const headingYear = years.length ? Number(years[years.length - 1][0]) : 0;
  const identity = normalizedFilmIdentity(film);
  const bare = heading.replace(/\s*\(?\b(?:18|19|20|21)\d{2}\b\)?\s*$/, "").trim();
  if (norm(bare) !== norm(identity.title) && norm(heading) !== norm(identity.title)) return { ok: false, why: "title mismatch (" + heading.slice(0, 60) + ")" };
  const director = directorEvidence(html, film);
  if (director === "different") return { ok: false, why: "director mismatch" };
  const stated = normalizedFilmIdentity({ t: film.t, title: film.title, y: film.y, year: film.year }).year;
  if (stated) return headingYear === stated ? { ok: true, why: "title and year" } : { ok: false, why: "title/year mismatch" };
  if (identity.year) {
    // A year derived from the first dated release: a festival premiere can precede the listed year by one
    if (headingYear === identity.year) return { ok: true, why: "title and release year" };
    if (headingYear && Math.abs(headingYear - identity.year) === 1 && director === "same") return { ok: true, why: "title, director and adjacent year" };
    return { ok: false, why: "title/year mismatch" };
  }
  return director === "same" ? { ok: true, why: "title and director" } : { ok: false, why: "title alone is not an identity" };
}
export function pageIdentityMatches(html, film) { return pageIdentity(html, film).ok; }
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
  return new Set(cinematographyPriorityTiers(festivalData, films).keys());
}

/** Days before IMDb is asked again. A page that gave only an aspect ratio is not a finished answer: 353 of 854 "found"
 * films had no camera and would have waited 180 days (28 Dec 2026). */
export function recheckDays(item, year, now = Date.now()) {
  if (item.status !== "found") return 7;
  if ((item.camera || []).length && (item.lens || []).length) return 180;
  const recent = !year || year >= new Date(now).getUTCFullYear() - 2;
  return recent ? ((item.camera || []).length ? 30 : 10) : 90;
}
/** IMDb ID → 1 for a film up for a camera prize, 2 for a Best Picture film that is not. */
export function cinematographyPriorityTiers(festivalData, films = []) {
  const ids = new Map();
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
  const addFilm = (film, tier) => {
    if (!film || typeof film !== "object") return;
    const id = String(film.im || film.imdb || "");
    const title = film.t || film.title || film.film;
    // A direct IMDb ID is authoritative. Otherwise resolve title aliases with year-aware
    // disambiguation so "Dune: Part Three" matches "(2026 film)" without merging namesakes.
    const resolved = /^tt\d+$/.test(id) ? id : resolveTitle(title, film.y || film.year);
    if (resolved) ids.set(resolved, Math.min(tier, ids.get(resolved) || 9));
  };
  const tierOf = (label) => /cinematograph|camera\s*prize/i.test(label) ? 1 : /best\s+picture/i.test(label) ? 2 : 0;
  const best = (x, y) => x && y ? Math.min(x, y) : x || y;
  const walk = (value, inherited = 0) => {
    if (Array.isArray(value)) { for (const item of value) walk(item, inherited); return; }
    if (!value || typeof value !== "object") return;
    const tier = best(inherited, tierOf(String(value.a || value.category || value.name || value.prize || "")));
    if (tier && (value.t || value.title || value.film || value.im || value.imdb)) addFilm(value, tier);
    const named = Array.isArray(value.nom) ? value.nom.reduce((n, x) => best(n, tierOf(String(x))), 0) : 0;
    if (named) addFilm(value, named);
    for (const [key, child] of Object.entries(value)) walk(child, best(tier, /^(?:cine|cinematography|cameraPrize|camera_prize)$/i.test(key) ? 1 : 0));
  };
  walk(festivalData);
  return ids;
}

// Raised when a page read earlier holds more than was taken from it (2: second page layout, film stock)
const PARSER_V = 2;
/** Where each field was read: camera and lens may come from different pages, now or later. */
export function fieldSources(record) {
  const out = {};
  const name = record.source || "Cinemateca";
  for (const k of ["camera", "lens", "negative", "aspectRatio", "recordingFormat"]) if (record[k]?.length) out[k] = { name, url: record.resolvedUrl || record.url, at: record.dataAt || record.checkedAt, status: "SUCCESS" };
  return out;
}
/** Answered by the source within the last day, by this version of the parser (an outage is not an answer). */
export function readRecently(entry, now) {
  return !!entry && now - Date.parse(entry.checkedAt || 0) < DAY && ["SUCCESS", "NO_DATA"].includes(entry.sourceStatus) && (entry.status !== "found" || entry.parserV === PARSER_V);
}
const FIELDS = ["cameraEntries", "camera", "lens", "negative", "aspectRatio"];
const hasFields = (entry) => FIELDS.some((k) => Array.isArray(entry?.[k]) && entry[k].length);
/** Sets data that belongs to another film aside: it leaves the film's fields but stays in the file, with the reason. */
export function quarantineRecord(entry, reason, at = new Date().toISOString()) {
  if (!hasFields(entry)) return entry;
  const held = Object.fromEntries(FIELDS.filter((k) => entry[k]?.length).map((k) => [k, entry[k]]));
  const out = { ...entry, status: "unavailable", quarantined: { reason, at, url: entry.resolvedUrl || entry.url, ...held } };
  for (const k of FIELDS) out[k] = [];
  delete out.notes;
  return out;
}
const LEGACY_STATUS = { SUCCESS: "found", NO_DATA: "no-data", BLOCKED: "blocked", RATE_LIMITED: "rate-limited", PARSE_ERROR: "unavailable", NETWORK_ERROR: "unavailable" };
/** The record to store after a request that gave no data: known data of the same film always survives it. */
export function recordFailedLookup(record, cached, sourceStatus, { reason = "", error = "" } = {}) {
  const out = { ...record, sourceStatus, status: LEGACY_STATUS[sourceStatus] || "unavailable" };
  if (reason === "page-not-found" || reason === "identity-mismatch") out.status = "unavailable"; // no page of this film was read
  if (reason) out.reason = reason;
  if (error) out.error = error;
  if (cached?.quarantined) out.quarantined = cached.quarantined;
  if (!hasFields(cached)) return out;
  if (cached.url === out.url) {
    const kept = preserveCachedRecordOnFailure(out, cached, out.url);
    for (const k of ["notes", "recordingFormat", "fields", "parserV"]) if (cached[k]) kept[k] = cached[k];
    if (cached.dataAt || cached.checkedAt) kept.dataAt = cached.dataAt || cached.checkedAt;
    return kept;
  }
  // Transient IMDb outage or WAF block must never erase previously verified gear from a legacy source.
  if (record.source === "IMDb" && cached.status === "found" && ["BLOCKED", "RATE_LIMITED", "NETWORK_ERROR", "PARSE_ERROR"].includes(sourceStatus)) {
    return { ...cached, checkedAt: out.checkedAt, dataAt: cached.dataAt || cached.checkedAt, sourceStatus, ...(reason ? { reason } : {}), ...(error ? { error } : {}) };
  }
  // Read earlier from a title-only address, before the film's year was known. A page of another year or director is
  // evidence against it; a missing or unreachable page is not.
  if (cached.year || reason === "identity-mismatch") return { ...out, quarantined: quarantineRecord(cached, "the page with this title is another film").quarantined };
  return { ...cached, checkedAt: out.checkedAt, dataAt: cached.dataAt || cached.checkedAt, sourceStatus, ...(reason ? { reason } : {}), ...(error ? { error } : {}) };
}
/** Six distinct outcomes of the last request, for records written before the field existed too. */
export function sourceStatusOf(entry = {}) {
  if (entry.sourceStatus) return entry.sourceStatus;
  if (entry.status === "found") return "SUCCESS";
  if (entry.status === "no-data") return "NO_DATA";
  const e = String(entry.error || "");
  if (/HTTP (?:401|403|202)/.test(e)) return "BLOCKED";
  if (/HTTP 429/.test(e) || entry.status === "rate-limited") return "RATE_LIMITED";
  if (/HTTP 404|mismatch|No exact/.test(e)) return "NO_DATA";
  if (/section missing|pars/i.test(e)) return "PARSE_ERROR";
  return "NETWORK_ERROR";
}
export function sourceStats(items = {}) {
  const all = Object.values(items), by = {};
  for (const x of all) { const k = sourceStatusOf(x); by[k] = (by[k] || 0) + 1; }
  return {
    checked: all.length, found: all.filter((x) => x.status === "found").length, noData: all.filter((x) => x.status === "no-data").length,
    unavailable: all.filter((x) => ["unavailable", "rate-limited", "blocked"].includes(x.status)).length,
    quarantined: all.filter((x) => x.quarantined).length, bySourceStatus: by,
  };
}
function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".tmp", JSON.stringify(state));
  fs.renameSync(file + ".tmp", file);
}

async function main() {
  const meta = read(path.join(DATA, "film-metadata.json"), { films: [] });
  const file = path.join(DATA, "camera-lens.json");
  const state = read(file, { v: 1, updatedAt: null, lastRunAt: null, items: {} });
  const festivalData = read(path.join(DATA, "festivals.json"), {});
  state.items ||= {};
  // Switch active source to IMDb GraphQL (retiring Cinemateca after persistent blocking).
  // Clear any stale Cinemateca blockedUntil cooldown so IMDb GraphQL starts immediately.
  if (state.source !== "IMDb") {
    delete state.blockedUntil;
    state.source = "IMDb";
  }
  let cacheNormalizationChanged = false;
  for (const [id, entry] of Object.entries(state.items)) {
    const before = JSON.stringify(entry);
    let next = reparseCachedGearRecord(entry);
    // Legacy Cinemateca film pages never describe a series; IMDb GraphQL queries by exact tt ID so series are valid.
    if (next.source !== "IMDb" && isSeriesRecord(entry)) next = quarantineRecord(next, "a series record was given a film page with the same title");
    next.sourceStatus = sourceStatusOf(next.quarantined && !entry.sourceStatus ? { ...next, status: "unavailable", error: "mismatch" } : next);
    state.items[id] = next;
    if (before !== JSON.stringify(next)) cacheNormalizationChanged = true;
  }
  const now = Date.now();
  const interval = Number(process.env.CAMERA_LENS_INTERVAL_HOURS || 24) * 3600000;
  const lastRun = Date.parse(state.lastRunAt || "");
  const blockedUntil = Date.parse(state.blockedUntil || "");
  const force = /^(1|true|yes)$/i.test(String(process.env.CAMERA_LENS_FORCE || ""));
  const priorityIds = ["tt21357150", "tt31378509", "tt22084616", "tt11995650", "tt33764258"];
  const priority = new Map(priorityIds.map((id, index) => [id, index]));
  const festivalTiers = cinematographyPriorityTiers(festivalData, meta.films || []);
  const festivalPriorityIds = new Set(festivalTiers.keys());
  const priorityNeedsCheck = hasUnseenPriorityFilm(festivalPriorityIds, state.items);
  const priorityOnly = !force && priorityNeedsCheck;
  const saveCacheNormalization = () => {
    if (!cacheNormalizationChanged) return;
    state.updatedAt = new Date().toISOString();
    state.stats = sourceStats(state.items);
    writeState(file, state);
    console.log("Reparsed cached camera/lens pairings without network requests.");
  };
  if (Number.isFinite(blockedUntil) && now < blockedUntil) {
    saveCacheNormalization();
    console.log("IMDb technical-data backfill paused until " + state.blockedUntil + " after an IMDb access error.");
    return;
  }
  if (shouldSkipDailyInterval(lastRun, now, interval, force) && !priorityNeedsCheck) {
    saveCacheNormalization();
    console.log("IMDb technical-data backfill skipped: daily interval has not elapsed.");
    return;
  }
  const limit = Math.max(1, Math.min(250, Number(process.env.CAMERA_LENS_LIMIT || 200)));
  const queue = (meta.films || []).filter((f) => /^tt\d+$/.test(String(f.im || f.imdb || "")))
    .filter((f) => {
      const id = String(f.im || f.imdb || "");
      const old = state.items[id];
      // Upgrade any missing or non-IMDb entry (including legacy Cinemateca NO_DATA/unavailable/series records).
      if (!old || old.source !== "IMDb") return true;
      // Never block retry on transient failures (BLOCKED / RATE_LIMITED / NETWORK_ERROR / PARSE_ERROR).
      if (readRecently(old, now)) return false;
      if (force && (priority.has(id) || festivalPriorityIds.has(id))) return true;
      if (priorityOnly) return festivalPriorityIds.has(id) && (!old || old.source !== "IMDb");
      if (old.url !== imdbTechnicalUrl(id)) return true;
      if (old.status === "found" && (old.parserV || 1) < PARSER_V) return true;
      if (!Array.isArray(old.negative) || !Array.isArray(old.aspectRatio)) return true;
      const invalidGear = (values) => (Array.isArray(values) ? values : []).some((v) => !isUsableGearValue(v));
      if (invalidGear(old.camera) || invalidGear(old.lens) || invalidGear(old.cameraEntries)) return true;
      if ((old.negative || []).some((v) => !isFilmNegativeFormat(v))) return true;
      // Cache policy: found with camera and lens = 180d, found in part = recheckDays(), verified 200 OK with no specs yet = 7d, blocked/error = retry immediately on next run.
      if (!["SUCCESS", "NO_DATA"].includes(old.sourceStatus)) return true;
      const days = recheckDays(old, Number(f.y || old.year || 0), now);
      return now - Date.parse(old.checkedAt || 0) > days * DAY;
    })
    .sort((a, b) => {
      const aid = String(a.im || a.imdb || ""), bid = String(b.im || b.imdb || "");
      const priorityRank = (id) => priority.has(id) ? priority.get(id) : 999;
      const festivalRank = (id) => festivalTiers.get(id) || 3; // camera prizes, then Best Picture, then the rest
      const score = (f) => ((f.dop || []).length ? 4 : 0) + (f.y && f.y >= 2020 ? 2 : 0) + (f.media === "tv" ? 2 : 0) + 1;
      return priorityRank(aid) - priorityRank(bid) || festivalRank(aid) - festivalRank(bid) || score(b) - score(a) || Number(b.y || 0) - Number(a.y || 0);
    });
  const candidates = queue.slice(0, limit);
  let found = 0, empty = 0, failed = 0, done = 0;
  // gather-run.sh stops this step after 240 s. The run ends by itself before that, and saves every 10 films, so the
  // answers already received are never lost with it.
  const deadline = Date.now() + Math.max(1000, Number(process.env.CAMERA_LENS_BUDGET_MS || 210000));
  for (const film of candidates) {
    if (Date.now() > deadline) break;
    done++;
    const imdb = String(film.im || film.imdb);
    const url = imdbTechnicalUrl(imdb);
    const record = {
      imdb,
      title: film.t || film.title,
      year: normalizedFilmIdentity(film).year || null,
      ...(film.media === "tv" ? { media: "tv" } : {}),
      url,
      checkedAt: new Date().toISOString(),
      status: "unavailable",
      cameraEntries: [],
      camera: [],
      lens: [],
      negative: [],
      aspectRatio: [],
      source: "IMDb",
    };
    try {
      const resolved = await fetchImdbTechnicalSpecs(imdb);
      const response = resolved.response;
      record.resolvedUrl = resolved.url;
      if (resolved.sourceStatus === "BLOCKED" || resolved.sourceStatus === "RATE_LIMITED") {
        state.items[imdb] = recordFailedLookup(record, state.items[imdb], resolved.sourceStatus, { error: "HTTP " + response.status });
        state.blockedUntil = new Date(now + 6 * 3600000).toISOString();
        failed++;
        console.log("IMDb GraphQL " + resolved.sourceStatus + " (HTTP " + response.status + "); pausing 6h without caching empty data.");
        break;
      }
      const parsed = resolved.parsed;
      const cached = state.items[imdb] || {};
      const sameFilm = cached.url === url ? cached : {};
      const mergeKnown = (fresh, old, gear = false) => {
        const out = [];
        for (const value of [...(Array.isArray(fresh) ? fresh : []), ...(Array.isArray(old) ? old : [])]) {
          const text = String(value || "").trim();
          const key = text.toLowerCase();
          if (text && (!gear || isUsableGearValue(text)) && !out.some((item) => String(item).trim().toLowerCase() === key)) out.push(text);
        }
        return out;
      };
      record.cameraEntries = mergeKnown(parsed.cameraEntries, sameFilm.cameraEntries, true);
      record.camera = mergeKnown(parsed.camera, sameFilm.camera, true);
      record.lens = mergeKnown(parsed.lens, sameFilm.lens, true);
      Object.assign(record, reparseCachedGearRecord(record));
      record.negative = mergeKnown(parsed.negative, sameFilm.negative);
      record.aspectRatio = mergeKnown(parsed.aspectRatio, sameFilm.aspectRatio);
      const recording = mergeKnown(parsed.recordingFormat, sameFilm.recordingFormat);
      if (recording.length) record.recordingFormat = recording;
      const hasData = record.camera.length || record.lens.length || record.negative.length || record.aspectRatio.length;
      record.status = hasData ? "found" : "no-data";
      record.sourceStatus = hasData ? "SUCCESS" : "NO_DATA";
      record.parserV = PARSER_V;
      if (hasData) { record.dataAt = record.checkedAt; record.fields = fieldSources(record); }
      if (hasData) found++; else empty++;
      state.items[imdb] = record;
    } catch (error) {
      state.items[imdb] = recordFailedLookup(record, state.items[imdb], error?.sourceStatus || "PARSE_ERROR", { reason: error?.reason || "", error: String(error?.message || error).slice(0, 180) });
      failed++;
    }
    if (done % 10 === 0) writeState(file, state);
    await new Promise((resolve) => setTimeout(resolve, 450));
  }
  if (found || empty) delete state.blockedUntil;
  state.lastRunAt = new Date().toISOString();
  state.updatedAt = state.lastRunAt;
  state.stats = sourceStats(state.items);
  state.deferred = queue.length - done;
  writeState(file, state);
  console.log("IMDb technical-data backfill" + (force ? " (forced priority refresh)" : "") + ": " + done + " checked this run, " + state.deferred + " left for later runs; " + found + " found, " + empty + " no data, " + failed + " without data (" + Object.entries(state.stats.bySourceStatus).map(([k, n]) => k + " " + n).join(", ") + " in all); " + festivalPriorityIds.size + " festival cinematography-priority titles queued; " + state.stats.checked + " cached total.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
