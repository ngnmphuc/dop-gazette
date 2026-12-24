#!/usr/bin/env node
// Checks data/dop-profiles.json before it is saved (update-dop-profiles.yml): the shape, tuple types, no
// "null"/"undefined"/"NaN" text, no duplicate film or award row, no win also listed as a nomination, meta counts.
// Exit 1 on any problem. Usage: node scripts/validate-dop-profiles.mjs [file]
import fs from "node:fs";
import { titleKey } from "./lib/dop-profile.mjs";

const file = process.argv[2] || "data/dop-profiles.json";
const errs = [];
const bad = (m) => { if (errs.length < 40) errs.push(m); };
let j;
try { j = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { console.error(`${file}: not JSON (${e.message})`); process.exit(1); }
// Case-sensitive: "Ie ni san'nan nijo ari" is a real title (Yuharu Atsuta), "NaN" and "undefined" are code leaks
const LEAK = /^(null|undefined|NaN|\[object Object\])$|\bundefined\b|\bNaN\b/;
const str = (s, where) => { if (typeof s !== "string" || !s.trim()) bad(`${where}: empty or not text`); else if (LEAK.test(s)) bad(`${where}: "${s}"`); };
const yr = (y, where) => { if (y !== null && !(Number.isInteger(y) && y >= 1880 && y <= new Date().getUTCFullYear() + 100)) bad(`${where}: year ${JSON.stringify(y)}`); };
if (!j || typeof j !== "object" || !j.meta || !j.profiles || typeof j.profiles !== "object") { console.error(`${file}: {meta, profiles} expected`); process.exit(1); }
const m = j.meta;
if (!m.generatedAt || isNaN(Date.parse(m.generatedAt))) bad("meta.generatedAt");
if (m.totalProfiles !== Object.keys(j.profiles).length) bad(`meta.totalProfiles ${m.totalProfiles} ≠ ${Object.keys(j.profiles).length} profiles`);
if (!Number.isInteger(m.completedCount) || m.completedCount < 0) bad("meta.completedCount");
let films = 0, wins = 0, noms = 0, hons = 0;
for (const [id, p] of Object.entries(j.profiles)) {
  if (!/^[a-z0-9-]+$/.test(id)) bad(`profile id "${id}"`);
  str(p.n, `${id}.n`);
  for (const k of ["f", "w", "m"]) if (!Array.isArray(p[k])) bad(`${id}.${k} is not a list`);
  if (!Array.isArray(p.f) || !Array.isArray(p.w) || !Array.isArray(p.m)) continue;
  const seenF = new Set();
  p.f.forEach((t, i) => {
    if (!Array.isArray(t) || t.length !== 2) return bad(`${id}.f[${i}] is not [title, year]`);
    str(t[0], `${id}.f[${i}] title`); yr(t[1], `${id}.f[${i}]`);
    const k = titleKey(t[0]) + "|" + t[1];
    if (seenF.has(k)) bad(`${id}: film listed twice: ${t[0]} (${t[1]})`); seenF.add(k);
  });
  // Newest first, films without a year last
  for (let i = 1; i < p.f.length; i++) { const a = p.f[i - 1][1], b = p.f[i][1]; if (a === null && b !== null) { bad(`${id}: a film without a year before a dated one`); break; } if (a !== null && b !== null && b > a) { bad(`${id}: films not newest first`); break; } }
  const key = (t) => t[0].toLowerCase() + "|" + (t[1] ? titleKey(t[1]) : "") + "|" + t[2];
  const seen = { w: new Set(), m: new Set(), h: new Set() };
  if (p.h !== undefined && !Array.isArray(p.h)) bad(`${id}.h is not a list`);
  for (const k of ["w", "m", "h"]) (Array.isArray(p[k]) ? p[k] : []).forEach((t, i) => {
    if (!Array.isArray(t) || t.length !== 3) return bad(`${id}.${k}[${i}] is not [award, film, year]`);
    str(t[0], `${id}.${k}[${i}] award`);
    if (t[1] !== null) str(t[1], `${id}.${k}[${i}] film`);
    yr(t[2], `${id}.${k}[${i}]`);
    if (seen[k].has(key(t))) bad(`${id}: ${k === "w" ? "win" : k === "h" ? "honorary award" : "nomination"} listed twice: ${t.join(" · ")}`); seen[k].add(key(t));
  });
  for (const t of p.m) if (Array.isArray(t) && seen.w.has(key(t))) bad(`${id}: a win also listed as a nomination: ${t.join(" · ")}`);
  if (p.i !== undefined) for (const [k, u] of Object.entries(p.i || {})) { if (typeof u !== "string" || !/^[a-z-]+\/[^\s"'<>?#]+$/.test(u)) bad(`${id}.i: "${k}" is not a poster path`); if (!p.f.some((f) => f[0] + "|" + (f[1] || "") === k)) bad(`${id}.i: "${k}" is not in the filmography`); }
  if (p.d !== undefined) for (const [k, L] of Object.entries(p.d || {})) { if (!Array.isArray(L) || !L.length || L.some((n) => typeof n !== "string" || !n.trim() || LEAK.test(n))) bad(`${id}.d: "${k}" is not a list of names`); if (!p.f.some((f) => f[0] + "|" + (f[1] || "") === k)) bad(`${id}.d: "${k}" is not in the filmography`); }
  films += p.f.length; wins += p.w.length; noms += p.m.length; hons += (p.h || []).length;
}
if (errs.length) { console.error(`${file}: ${errs.length} problem(s)\n  ` + errs.join("\n  ")); process.exit(1); }
const raw = fs.statSync(file).size;
console.log(`${file}: OK · ${m.totalProfiles} profiles · ${films} films · ${wins} wins · ${noms} nominations · ${hons} honorary · ${(raw / 1024).toFixed(1)} KB`);
