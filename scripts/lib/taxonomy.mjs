// Classification shared by the archive indexes, the tests and (through the search index) the site.
// Everything here is inferred automatically from a story's own title and snippet and its source; it is shown on the
// site as "auto" and never as verified metadata.

// Technical research tags: a tag needs one of its terms (whole words) in the title or snippet.
export const RESEARCH_TAGS = [
  ["camera", "Camera", /\b(camera|cameras|alexa\s?\d*|arri|red (komodo|v-raptor|raptor|monstro)|sony (venice|burano|fx\d)|blackmagic|ursa|lumix|bolex|cinema camera)\b/i],
  ["lens", "Lens", /\b(lens|lenses|anamorphic|primes?|cooke|zeiss|panavision|atlas|leitz|signature primes|vintage glass|focal length)\b/i],
  ["film-stock", "Film Stock", /\b(film stock|kodak|vision3|eastman|fujifilm eterna|35\s?mm|16\s?mm|super ?16|super ?8|65\s?mm|70\s?mm|celluloid|shot on film|film negative)\b/i],
  ["digital-format", "Digital Format", /\b(raw|prores|log (c|3)|open gate|sensor|8k|6k|4k|large format|full[- ]frame|vistavision|codec|bit depth|hdr)\b/i],
  ["lighting", "Lighting", /\b(lighting|lit|gaffer|light(s|ing)? setup|hmi|tungsten|skypanel|led (panel|wall)|practical lights?|key light|backlight|softbox|book light|natural light|daylight)\b/i],
  ["exposure", "Exposure", /\b(exposure|exposing|t-?stop|f-?stop|iso|dynamic range|light meter|false colou?r|latitude|underexpos\w*|overexpos\w*)\b/i],
  ["composition", "Composition", /\b(composition|composed|symmetry|negative space|rule of thirds|visual language|imagery)\b/i],
  ["framing", "Framing", /\b(framing|aspect ratio|close-?ups?|wide shots?|shot sizes?|headroom|2\.39|1\.85|4:3|academy ratio)\b/i],
  ["blocking", "Blocking", /\b(blocking|staging|mise[- ]en[- ]sc[eè]ne|choreograph\w*)\b/i],
  ["movement", "Camera Movement", /\b(dolly|crane|steadicam|handheld|hand-held|gimbal|tracking shots?|oners?|long takes?|one-shot|single take|drone|push-?in|whip pan|dolly zoom|crash zoom|technocrane)\b/i],
  ["color", "Color", /\b(colou?r grad\w*|grad(e|ing)|colou?rists?|luts?|palette|aces|davinci|resolve|colou?r science|colou?r)\b/i],
  ["filtration", "Filtration", /\b(filters?|filtration|diffusion|pro-?mist|black pro|tiffen|nd filters?|polari[sz]er)\b/i],
  ["grip", "Grip", /\b(grips?|key grip|dolly grip|rigging|car mount|jib|slider|camera car|cablecam)\b/i],
  ["production-design", "Production Design", /\b(production design(er)?|set design|art direct(ion|or)|sets? built)\b/i],
  ["post", "Post-production", /\b(post-?production|vfx|visual effects|dailies|digital intermediate|di|edit(ing|or)|conform)\b/i],
  ["workflow", "Workflow", /\b(workflow|pipeline|dit|data wrangl\w*|on-set monitoring|camera reports?|virtual production|led volume|previs)\b/i],
];
export const RESEARCH_LABEL = Object.fromEntries(RESEARCH_TAGS.map(([k, l]) => [k, l]));

export function researchTags(text) {
  const t = String(text || "");
  return RESEARCH_TAGS.filter(([, , re]) => re.test(t)).map(([k]) => k);
}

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
