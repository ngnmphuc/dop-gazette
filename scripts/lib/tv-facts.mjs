// Facts on a series from its Wikipedia article: budget, viewers, picture format, cameras, lenses and negative. Only
// what the article states in so many words; nothing is worked out. Tests: tests/test-tv-facts.mjs.
import { clean, infoboxMoney, infoboxField, gearMentions } from "./wikitext.mjs";

const text = (wt) => clean(String(wt || "").replace(/<ref[^>]*\/>/gi, "").replace(/<ref[\s\S]*?<\/ref>/gi, "").replace(/<!--[\s\S]*?-->/g, "")
  .replace(/\{\{\s*(?:US\$|USD)\s*\|\s*([\d.,–-]+)[^{}]*\}\}/gi, "$$$1").replace(/\{\{\s*nbsp\s*\}\}|&nbsp;/gi, " ").replace(/\{\{\s*cite[^{}]*\}\}/gi, "")).replace(/\s+/g, " ");
const M = "\\$\\s?(\\d+(?:\\.\\d+)?)(?:\\s*million)?(?:\\s*(?:–|-|to|and)\\s*\\$?\\s?(\\d+(?:\\.\\d+)?))?\\s*million";
/** "$200 million (season 2)", "$4–6 million per episode", or "" */
export function budgetOf(wt) {
  const box = infoboxMoney(wt, "budget");
  if (box && /[$£€]/.test(box)) return box.replace(/\s*\((season \d+)\)/i, " ($1)");
  const t = text(wt), money = (a, b) => "$" + a + (b ? "–" + b : "") + " million";
  let m = new RegExp("\\b(?:each|every|per) episode[^.]{0,60}(?:budget|cost)[^.$]{0,30}" + M, "i").exec(t) || new RegExp("\\beach episode had a reported " + M + " budget", "i").exec(t);
  if (m) return money(m[1], m[2]) + " per episode";
  m = new RegExp(M + "(?: dollars?| US)? per[- ]episode", "i").exec(t);
  if (m && /budget|cost|spen[dt]/i.test(t.slice(Math.max(0, m.index - 140), m.index + 140)) && !/salar|paid|earn|receiv|contract|fee/i.test(t.slice(Math.max(0, m.index - 140), m.index + 160))) return money(m[1], m[2]) + " per episode";
  m = new RegExp("(?:production|total|reported) budget of (?:about |around |approximately |nearly |over )?" + M, "i").exec(t) || new RegExp(M + "(?: production)? budget", "i").exec(t);
  return m ? money(m[1], m[2]) : "";
}
/** Viewers an episode, the last average the article gives: "18M per episode", or "" */
export function viewsOf(wt) {
  const t = text(wt), out = [], n = "(\\d+(?:\\.\\d+)?) (million|thousand)";
  for (const re of [new RegExp("averag\\w*[^.;]{0,60}?" + n + " (?:[A-Za-z.]+ ){0,3}(?:viewers|views)", "gi"), new RegExp(n + " (?:[A-Za-z.]+ ){0,3}(?:viewers|views) (?:per|an|each) episode", "gi"), /averag\w*[^.;]{0,40}?(\d{3},\d{3}) (?:[A-Za-z.]+ ){0,3}viewers/gi])
    for (const m of t.matchAll(re)) { if (/linear|18[-–]49|demographic|live[- ]same|household/i.test(m[0] + t.slice(Math.max(0, m.index - 80), m.index))) continue; out.push({ at: m.index, v: m[2] ? m[1] + (/^m/i.test(m[2]) ? "M" : "K") : m[1] }); }
  out.sort((a, b) => a.at - b.at);
  return out.length ? out.at(-1).v + " per episode" : "";
}
const AR = /\b(1\.33|1\.37|1\.43|1\.66|1\.78|1\.85|1\.90|2\.00|2\.0|2|2\.20|2\.35|2\.39|2\.40|2\.55|2\.76|16|4)\s?:\s?(1|9|3)\b/g;
/** Picture formats named in a text: ["1.85:1"] ("16:9" is written 1.78:1) */
export function aspectsIn(s) {
  const out = [];
  for (const m of String(s || "").matchAll(AR)) { const k = m[1] === "16" ? (m[2] === "9" ? "1.78:1" : "") : m[1] === "4" ? (m[2] === "3" ? "1.33:1" : "") : m[2] === "1" ? (m[1] === "2" || m[1] === "2.0" ? "2.00:1" : m[1] + ":1") : ""; if (k && !out.includes(k)) out.push(k); }
  return out;
}
export function aspectOf(wt) {
  const t = text(wt), i = t.search(/aspect ratio/i); if (i < 0) return [];
  return aspectsIn(t.slice(Math.max(0, i - 200), i + 300)).slice(0, 3);
}
/** Everything from the article of the series and, when it has its own, of the season on now */
export function wikiFacts(show, season = "") {
  const kit = [...new Set([...gearMentions(season), ...(season ? [] : gearMentions(show))])];
  return { bud: budgetOf(season) || budgetOf(show), views: viewsOf(season) || viewsOf(show), ar: (aspectOf(season).length ? aspectOf(season) : aspectOf(show)), kit, dir: infoboxField(season, "director").concat(infoboxField(show, "director")).filter((x, i, a) => a.indexOf(x) === i), dop: infoboxField(show, "cinematography") };
}
/** The technical block at the end of an American Cinematographer article: [{h: "Season 2", ar, camera, lens, negative}] */
export function ascSpecs(html) {
  const lines = String(html || "").replace(/<(?:script|style)[\s\S]*?<\/(?:script|style)>/gi, "").replace(/<br\s*\/?>|<\/(?:p|div|li|h\d|tr|strong|b)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "’").replace(/&#8211;|&ndash;/g, "–").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const from = lines.findIndex((l) => /^tech(?:nical)?[ .]*specs?(?:ifications)?\b/i.test(l)); if (from < 0) return [];
  const out = []; let cur = null, field = "", head = "";
  const open = () => { cur = { h: head, ar: [], camera: [], lens: [], negative: [] }; out.push(cur); };
  const put = (f, v) => { if (!cur) open(); for (const x of v.split(/\s*[,;]\s*(?![^()]*\))/)) { const y = x.replace(/^(?:and|&)\s+/i, "").trim(); if (y.length > 2 && y.length < 60 && !cur[f].includes(y)) cur[f].push(y); } };
  for (const l of lines.slice(from + 1, from + 45)) {
    if (/^(?:subscribe|related|more|you may also|explore|follow|share|tags?|©)/i.test(l)) break;
    if (/^(?:season \w+|specials?\b.*|episodes?\b.*|part \w+)$/i.test(l) && l.length < 60) { head = l; cur = null; field = ""; continue; }
    const f = /^(cameras?|lens(?:es)?|film stocks?|negative|stocks?)\s*[|:]?\s*(.*)$/i.exec(l);
    if (f) { field = /^cam/i.test(f[1]) ? "camera" : /^lens/i.test(f[1]) ? "lens" : "negative"; if (f[2]) put(field, f[2]); continue; }
    if (/^[\d.:x\s,&and]+(?:\([^)]*\))?$/i.test(l) && aspectsIn(l).length) { if (!cur || cur.camera.length) { cur = null; open(); } cur.ar.push(...aspectsIn(l)); field = ""; continue; }
    const v = l.replace(/^[|:]\s*/, ""); if (field && v && (l.startsWith("|") || cur && !cur[field].length)) { put(field, v); continue; }
    if (field && l.length > 90) break;
  }
  return out.filter((x) => x.camera.length || x.lens.length || x.ar.length);
}
