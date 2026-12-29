// Shared Two-Layer Editorial Gatekeeper, 3-Tier Cinema Region Priority, Quality/Notability Gate,
// Editorial Scoring (1-100), and Headline Clutter Cleaner (pure Node.js, zero dependencies).
import { newsExclusion } from "./news-policy.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CFG_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "config", "editorial-priority.json");
const POLICY = (() => {
  try { return JSON.parse(fs.readFileSync(CFG_PATH, "utf8")); }
  catch { return { blockedDomains: [], blockedSources: [], borderlineOutlets: [], tier1CraftJournals: [], clickbaitPatterns: [], qualitySignals: {} }; }
})();

const BLOCKED_DOM_SET = new Set((POLICY.blockedDomains || []).map((d) => String(d).toLowerCase()));
const BLOCKED_SRC_LIST = (POLICY.blockedSources || []).map((s) => String(s).toLowerCase());
const BORDERLINE_DOM_SET = new Set((POLICY.borderlineOutlets || []).map((d) => String(d).toLowerCase()));
const TIER1_DOM_SET = new Set((POLICY.tier1CraftJournals || []).map((d) => String(d).toLowerCase()));
const CLICKBAIT_RES = (POLICY.clickbaitPatterns || []).map((p) => {
  try { return new RegExp(p, "i"); } catch { return null; }
}).filter(Boolean);

const FESTIVAL_RE = /\b(cannes|venice|mostra|berlinale|berlin film festival|sundance|tiff|toronto international|locarno|rotterdam|iffr|telluride|nyff|new york film festival|bfi london|sxsw|san sebasti[aá]n|karlovy vary|camerimage|series mania|canneseries|berlinale series|busan|golden horse|palme d['’]or|golden lion|golden bear)\b/i;
const AWARD_RE = /\b(oscars?|academy awards?|asc awards?|bafta|bsc awards?|golden frog|emmys?|independent spirit|gotham awards?|bifa|european film awards?|asian film awards?|c[eé]sar|goya|david di donatello|shortlist|nominated|nominee|winner)\b/i;
const DEEP_CRAFT_RE = /\b(anamorphic|35mm|65mm|70mm|16mm|imax|vistavision|alexa|venice 2|panavision|cooke|zeiss|leitz|kodak|vision3|lighting|gaffer|t-?stop|exposure|negative fill|di\b|digital intermediate|color grading|lut|aspect ratio|lens(?:es)?|camera movement|steadicam|technocrane|masterclass|visual language|shot on|cinematography of)\b/i;

const SOUTH_ASIA_COMMERCIAL_RE = /\b(bollywood|tollywood|kollywood|sandalwood|mollywood|shah rukh khan|salman khan|aamir khan|aryan khan|suhana khan|ranbir kapoor|alia bhatt|deepika padukone|hrithik roshan|prabhas|allu arjun|vijay thalapathy|king 2|yeh prem mol liya|zoom tv|bollywoodshaadis|news18|pinkvilla|koimoi|filmfare)\b/i;
const SOUTH_ASIA_INDIE_SIGNAL_RE = /\b(cannes|locarno|venice|berlinale|sundance|tiff|rotterdam|camerimage|oscars?|academy awards?|bafta|sight & sound|mubi|criterion|indiewire|screen daily|american cinematographer|british cinematographer|payal kapadia|all we imagine as light|chaitanya tamhane|neeraj ghaywan|rian|independent|arthouse|un certain regard|directors['’] fortnight|critics['’] week)\b/i;

const TIER1_REGION_RE = /\b(europe|french|france|uk|british|london|german|germany|italian|italy|polish|poland|spanish|spain|nordic|swedish|danish|hollywood|american|north america|canada|japan|japanese|korean|south korea|taiwan|hong kong|china|chinese|cannes|venice|berlinale|sundance|oscars?|bafta|emmy|asc|bsc|afc)\b/i;
const TIER2_REGION_RE = /\b(latin america|mexico|mexican|brazil|brazilian|argentin|chile|colombia|middle east|iran|iranian|lebanon|egypt|morocco|palestin|tunisia|israel|turkey|turkish|southeast asia|vietnam|vietnamese|thai|thailand|philippines|filipino|indonesia|malaysia|singapore)\b/i;
const TIER3_REGION_RE = /\b(africa|african|nigeria|nollywood|senegal|kenya|south africa|india|indian|pakistan|bangladesh|sri lanka|nepal|australia|australian|new zealand|oceania)\b/i;

function hostOf(urlOrDom) {
  const s = String(urlOrDom || "").trim().toLowerCase();
  if (!s) return "";
  try {
    const h = s.includes("://") ? new URL(s).hostname : s.split("/")[0];
    return h.replace(/^www\./, "");
  } catch {
    return s.replace(/^www\./, "");
  }
}

function domainMatchesSet(host, set) {
  if (!host) return false;
  if (set.has(host)) return true;
  for (const d of set) {
    if (host.endsWith("." + d)) return true;
  }
  return false;
}

export function isBlockedTabloidDomain(urlOrDom, sourceName = "") {
  const h = hostOf(urlOrDom);
  if (domainMatchesSet(h, BLOCKED_DOM_SET)) return true;
  const src = String(sourceName || "").toLowerCase().trim();
  if (src && BLOCKED_SRC_LIST.some((b) => src === b || src.includes(b))) return true;
  return false;
}

export function isBorderlineOutlet(urlOrDom, sourceName = "") {
  const h = hostOf(urlOrDom);
  if (domainMatchesSet(h, BORDERLINE_DOM_SET)) return true;
  const src = String(sourceName || "").toLowerCase();
  return /variety india|collider|screen ?rant|cbr\b|movieweb|fandomwire|comingsoon/i.test(src);
}

export function isTier1CraftJournal(urlOrDom, sourceName = "") {
  const h = hostOf(urlOrDom);
  if (domainMatchesSet(h, TIER1_DOM_SET)) return true;
  const src = String(sourceName || "").toLowerCase();
  return /american cinematographer|british cinematographer|afcinema|camerimage|sight & sound|cahiers|mubi notebook|indiewire|screen daily|cineuropa|team deakins|wandering dp|cooke optics|kodak|panavision|arri\b|cined|newsshooter|awards ?watch|the film stage|below the line|the credits/i.test(src);
}

export function isClickbaitFluffTitle(title) {
  const t = String(title || "").trim();
  if (!t) return false;
  return CLICKBAIT_RES.some((re) => re.test(t));
}

export function isSouthAsiaCommercialFluff(item) {
  const title = String(item?.te || item?.t || item?.title || "");
  const text = [item?.te, item?.t, item?.title, item?.xe, item?.x, item?.snippet, item?.s, item?.source, item?.d, item?.u]
    .filter(Boolean)
    .join(" ");
  if (!SOUTH_ASIA_COMMERCIAL_RE.test(text)) return false;
  if (isBlockedTabloidDomain(item?.u || item?.d, item?.s || item?.source)) return true;
  // Formal film criticism/reviews from non-tabloid press are editorial criticism, not commercial PR
  if (/\breview\s*[:—–-]|[:—–-]\s*review\b|\bfilm review\b/i.test(title)) return false;
  // Strictly accept ONLY South Asian independent / festival / Tier-1 craft branch
  if (isTier1CraftJournal(item?.u || item?.d, item?.s || item?.source)) {
    return false;
  }
  if (SOUTH_ASIA_INDIE_SIGNAL_RE.test(text)) {
    return false;
  }
  return true;
}

export function detectRegionTier(item) {
  const text = [item?.te, item?.t, item?.title, item?.xe, item?.x, item?.s, item?.source].filter(Boolean).join(" ");
  if (TIER1_REGION_RE.test(text) || isTier1CraftJournal(item?.u || item?.d, item?.s || item?.source)) return 1;
  if (TIER2_REGION_RE.test(text)) return 2;
  if (TIER3_REGION_RE.test(text)) return 3;
  return 1;
}

/**
 * Deterministic headline clutter cleaner: strips trailing duplicate site names and excessive bracket prefixes.
 */
export function cleanHeadlineClutter(title, sourceName = "") {
  let t = String(title || "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  // Strip noisy leading promo brackets like [EXCLUSIVE], [VIDEO INTERVIEW], EXCLUSIVE:
  t = t.replace(/^\s*(?:\[(?:exclusive|video interview|video|watch|interview|breaking|updated)\]|exclusive\s*:)\s*/i, "");
  // Strip trailing " - Site Name" or " | Site Name" when matching source or generic outlet suffixes
  if (sourceName) {
    const escSrc = String(sourceName).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (escSrc.length >= 3) {
      t = t.replace(new RegExp(`\\s*[|\\-–—]\\s*${escSrc}\\s*$`, "i"), "");
    }
  }
  t = t.replace(/\s*[|\-–—]\s*(?:Variety|Deadline|The Hollywood Reporter|IndieWire|Collider|ScreenRant|Zoom TV|News18|BollywoodShaadis|YouTube)\s*$/i, "");
  return t.trim() || String(title || "").trim();
}

/**
 * Shared deterministic Editorial Gate + Priority Scorer (1-100) enforcing:
 * - Layer 1 anti-fluff & tabloid blocking
 * - 3-Tier Cinema Region Priority (Tier 1 Core, Tier 2 Auteur/High-Growth, Tier 3 Selective / South Asia Indie-Only)
 * - 6-Signal Quality & Notability Gate (Festivals, Awards, Tier-1 Press, Ratings, Box Office, Watchlist DoPs/Deep Craft)
 */
export function evaluateEditorialGate(item, { watchlistSet = null } = {}) {
  const title = String(item?.te || item?.t || item?.title || "").trim();
  const rawTitle = String(item?.t || item?.title || "").trim();
  const body = String(item?.xe || item?.x || item?.snippet || "").trim();
  const url = String(item?.u || item?.url || "");
  const dom = String(item?.d || "");
  const src = String(item?.s || item?.source || "");
  const text = `${title} ${rawTitle} ${body}`;

  const veto = newsExclusion(item);
  if (veto) return { pass: false, reason: veto.code, field: veto.field, regionTier: 3, editorialScore: 0, signals: [] };
  if (isBlockedTabloidDomain(url || dom, src)) {
    return { pass: false, reason: "blocked_tabloid_domain", regionTier: 3, editorialScore: 0, signals: [] };
  }
  if (isClickbaitFluffTitle(title) || isClickbaitFluffTitle(rawTitle)) {
    return { pass: false, reason: "clickbait_rumor_fluff", regionTier: 3, editorialScore: 0, signals: [] };
  }
  if (isSouthAsiaCommercialFluff(item)) {
    return { pass: false, reason: "south_asia_commercial_pr", regionTier: 3, editorialScore: 0, signals: [] };
  }

  const signals = [];
  const tier1Source = isTier1CraftJournal(url || dom, src);
  if (tier1Source) signals.push("tier1_press");
  if (FESTIVAL_RE.test(text)) signals.push("festival");
  if (AWARD_RE.test(text)) signals.push("awards");
  if (DEEP_CRAFT_RE.test(text)) signals.push("deep_craft");
  const hasWatchlistDop = Array.isArray(item?.n) && item.n.length > 0
    && (!watchlistSet || item.n.some((n) => watchlistSet.has(String(n).toLowerCase())));
  if (hasWatchlistDop) signals.push("watchlist_dop");
  if (Number(item?.ir || item?.imdbRating || 0) >= 7.5) signals.push("high_rating");
  if (/\bbox office\b.*(?:\$\d{2,}m|\brecord\b|\bbreakout\b|\bhit\b)/i.test(text)) signals.push("box_office");

  const regionTier = detectRegionTier(item);
  const regionBonus = regionTier === 1 ? 14 : regionTier === 2 ? 8 : 3;

  let score = 38 + regionBonus;
  if (tier1Source) score += 16;
  if (signals.includes("watchlist_dop")) score += 14;
  if (signals.includes("deep_craft")) score += 12;
  if (signals.includes("awards")) score += 10;
  if (signals.includes("festival")) score += 10;
  if (item?.k === "Interview" || item?.k === "Masterclass") score += 8;
  if (isBorderlineOutlet(url || dom, src) && !signals.length) score -= 18;
  score = Math.max(1, Math.min(100, Math.round(score)));

  return {
    pass: true,
    reason: "",
    regionTier,
    editorialScore: score,
    signals,
    needsGeminiCheck: isBorderlineOutlet(url || dom, src) || signals.length === 0,
  };
}

export { POLICY as EDITORIAL_POLICY };
