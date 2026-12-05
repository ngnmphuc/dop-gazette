// Classification shared by the archive indexes, the tests and (through the search index) the site.
// Everything here is inferred automatically from a story's own title and snippet and its source; it is shown on the
// site as "auto" and never as verified metadata.

// Technical research tags: a tag needs one of its terms (whole words) in the title or snippet.
// The 16 research-topic dictionaries live in classify.mjs with the other cinematography vocabulary.
import { RESEARCH_TOPICS, RESEARCH_LABEL, researchTags, hasStrong } from "./classify.mjs";
export const RESEARCH_TAGS = RESEARCH_TOPICS;
export { RESEARCH_LABEL, researchTags };

// Relevance levels, from the source and the story itself:
// core     Core Cinematography: a cinematography-only source, or an interview, BTS, masterclass or analysis naming a DoP
// craft    Craft-related: a cinematography-craft source, or a story with technical terms
// industry Film Industry: industry, project and awards news that passed the cinematography filter
// gear     Gear & Commercial: new equipment, launches, reviews, deals from gear outlets and makers
export const RELEVANCE = { core: "Core Cinematography", craft: "Craft-related", industry: "Film Industry", gear: "Gear & Commercial" };
export function relevanceOf(x, src, rt) {
  const tg = x.tg || [];
  const core = !!(src && src.core);
  if (!core && (tg.includes("gear") || (src && src.type === "tech") || /^Tech:/.test(x.f || ""))) return "gear";
  if (core || (["Interview", "BTS", "Masterclass", "Analysis"].includes(x.k) && (x.n || []).length)) return "core";
  if ((src && src.type === "craft") || (rt || []).length >= 2 || tg.length) return "craft";
  return "industry";
}

// Source reliability tiers (also shown on Sources & Methodology):
// 1 official organisations, professional cinematography publications, direct creator sources
// 2 established specialist publications, professional interviews and talks
// 3 general film journalism and search-engine results
// 4 promotional and commercial material
export const TIERS = { 1: "Tier 1 · Official & professional", 2: "Tier 2 · Specialist", 3: "Tier 3 · General press & search", 4: "Tier 4 · Commercial" };
export function sourceIndex(cfg) {
  const by = new Map();
  const put = (name, v) => { if (name) by.set(String(name).toLowerCase(), v); };
  for (const f of cfg.feeds || []) put(f.name, { core: !!f.core, type: f.type || "film", tier: f.core || f.type === "craft" ? 1 : f.type === "tech" ? 4 : 3 });
  for (const s of cfg.siteSearches || []) put(s.name, { core: !!s.core, type: s.type || "craft", tier: s.core || (s.type || "craft") === "craft" ? 1 : s.type === "tech" ? 4 : 3 });
  for (const p of cfg.podcasts || []) put(p.name, { core: !!p.core, type: "craft", tier: p.core ? 1 : 2 });
  for (const y of cfg.youtube || []) put(y.name, { core: !!y.core, type: y.filter === "tech" ? "tech" : y.filter === "all" ? "craft" : "film", tier: y.core ? 1 : y.filter === "tech" ? 4 : 2 });
  return by;
}
export function tierOf(x, src) {
  if (src) return src.tier;
  if (/^Tech:/.test(x.f || "")) return 4;
  if (x.v === "pod" || x.v === "itunes") return 2;
  return 3;
}

// Confidence of the automatic labels (type, relevance, cinematographer), 0–100, from what the story itself shows:
// a cinematography-only or craft source, an explicit type word ("interview", "behind the scenes"…), a tracked DoP
// named, a cinematography term in the title, research topics found. A story found only through a search engine,
// with no such evidence, scores low and is flagged for review (rv) — it is kept and shown, never dropped.
// Why a story is in the archive and labelled as it is, in plain terms (no score): the source kind, a type word in
// the headline, a cinematographer named, a cinematography term, a technical topic, a manual correction, or only a
// search-engine result. Shown on the site instead of a confidence number.
export function reasonsOf(x, src, rt) {
  const w = [];
  if (src?.core) w.push("src-core"); else if (src?.type === "craft") w.push("src-craft"); else if (src?.type === "tech") w.push("src-tech");
  else if (src) w.push("src-film");
  if (x.k && x.k !== "News") w.push("type");
  if ((x.n || []).length) w.push("dop");
  if (hasStrong(x.t || "") || hasStrong(x.te || "")) w.push("term");
  if ((rt || []).length) w.push("topic");
  if (x.ov) w.push("manual");
  if (!src && (x.v === "gnews" || x.v === "bing")) w.push("search");
  return w;
}
// Few signals: found by a search engine only, with no type word, no cinematographer and no cinematography term
export const fewSignals = (w) => !w.some((r) => /^src-(core|craft)$|^dop$|^term$|^manual$/.test(r)) && !w.includes("type");
export function confidenceOf(x, src, rt) {
  let c = 40;
  if (src?.core) c += 30;
  else if (src?.type === "craft") c += 15;
  else if (src?.type === "tech") c += 5;
  if (x.k && x.k !== "News") c += 10;
  if ((x.n || []).length) c += 15;
  if (hasStrong(x.t || "") || hasStrong(x.te || "")) c += 10;
  if ((rt || []).length) c += 5;
  if (!src && (x.v === "gnews" || x.v === "bing")) c -= 10;
  if (x.gn) c -= 5;
  return Math.max(0, Math.min(100, c));
}
export const REVIEW_BELOW = 45;
