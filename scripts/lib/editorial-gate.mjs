// Shared Two-Layer Editorial Gatekeeper, Three-Tier Channel & Qualification Gate,
// 3-Tier Cinema Region Priority, Editorial Scoring (1-100), and Headline Clutter Cleaner (pure Node.js, zero dependencies).
import { newsExclusion } from "./news-policy.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const CFG_PATH = path.join(ROOT_DIR, "config", "editorial-priority.json");
const POLICY = (() => {
  try { return JSON.parse(fs.readFileSync(CFG_PATH, "utf8")); }
  catch { return { blockedDomains: [], blockedSources: [], borderlineOutlets: [], tier1CraftJournals: [], clickbaitPatterns: [], qualitySignals: {} }; }
})();

const BLOCKED_DOM_SET = new Set((POLICY.blockedDomains || []).map((d) => String(d).toLowerCase()));
const BLOCKED_SRC_LIST = (POLICY.blockedSources || []).map((s) => String(s).toLowerCase());
const BORDERLINE_DOM_SET = new Set((POLICY.borderlineOutlets || []).map((d) => String(d).toLowerCase()));
const TIER1_DOM_SET = new Set((POLICY.tier1CraftJournals || []).map((d) => String(d).toLowerCase()));
const TIER1_CH_IDS = new Set((POLICY.tier1Channels?.ids || []).map((s) => String(s).toLowerCase()));
const TIER1_CH_NAMES = [...(POLICY.tier1Channels?.names || []).map((s) => String(s).toLowerCase())];
const TIER2_IDS = new Set((POLICY.tier2AnalyticalChannels?.ids || []).map((s) => String(s).toLowerCase()));
const TIER2_DOM_SET = new Set((POLICY.tier2AnalyticalChannels?.domains || []).map((d) => String(d).toLowerCase()));
const TIER2_NAMES = (POLICY.tier2AnalyticalChannels?.names || []).map((s) => String(s).toLowerCase());

function readLocalJson(relPath) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, relPath), "utf8")); }
  catch { return null; }
}

function hostOf(urlOrDom) {
  const s = String(urlOrDom || "").trim().toLowerCase();
  if (!s) return "";
  try {
    const h = s.includes("://") ? new URL(s).hostname : s.split("/")[0];
    return h.replace(/^(?:www|m|amp|mobile)\./, "");
  } catch {
    return s.replace(/^(?:www|m|amp|mobile)\./, "");
  }
}

// Reconcile Tier 1 allowlist against the repo's configured trusted feeds/siteSearches/channels in config/gather.json
// (excluding Tier 2 analytical channels and borderline outlets).
(() => {
  const gatherCfg = readLocalJson("config/gather.json");
  if (!gatherCfg) return;
  for (const f of gatherCfg.feeds || []) {
    const id = String(f?.id || "").toLowerCase();
    if (!id || TIER2_IDS.has(id)) continue;
    const h = hostOf(f?.url || "");
    if (h && !BORDERLINE_DOM_SET.has(h) && !TIER2_DOM_SET.has(h) && h !== "youtube.com" && h !== "youtu.be" && h !== "vimeo.com") {
      TIER1_DOM_SET.add(h);
    }
    TIER1_CH_IDS.add(id);
  }
  for (const s of gatherCfg.siteSearches || []) {
    const h = hostOf(s?.site || "");
    if (h && !BORDERLINE_DOM_SET.has(h) && !TIER2_DOM_SET.has(h)) TIER1_DOM_SET.add(h);
    if (s?.name) TIER1_CH_IDS.add(("site: " + s.name).toLowerCase());
  }
  for (const p of gatherCfg.podcasts || []) {
    const id = String(p?.id || "").toLowerCase();
    if (!id || TIER2_IDS.has(id)) continue;
    TIER1_CH_IDS.add(id);
  }
  for (const y of gatherCfg.youtube || []) {
    const id = String(y?.id || "").toLowerCase();
    if (!id || TIER2_IDS.has(id)) continue;
    TIER1_CH_IDS.add(id);
  }
})();

function compilePatterns(list) {
  return (list || []).map((p) => {
    try { return new RegExp(p, "i"); } catch { return null; }
  }).filter(Boolean);
}

const CLICKBAIT_RES = compilePatterns(POLICY.clickbaitPatterns);
const TIER2_PROMO_RES = compilePatterns(POLICY.tier2PromoPatterns);
const TIER3_TUTORIAL_RES = compilePatterns(POLICY.tier3TutorialPatterns);
const SCREENWRITING_DOM_SET = new Set((POLICY.screenwritingAdviceDomains || []).map((d) => String(d).toLowerCase()));
const SCREENWRITING_ADVICE_RES = compilePatterns(POLICY.screenwritingAdvicePatterns);
const FYC_ROUNDUP_RE = /(?:screenplay|teleplay|script).*(?:read|download|fyc|pdf)|(?:read|download|fyc|pdf).*(?:screenplay|teleplay|script)/i;
const TIER1_BEGINNER_OR_PROMO_RES = [
  /\bhow\s+to\s+light\b/i,
  /\bbeginner(?:s|'s)?\b/i,
  /(?<!\d\.)\b101\b(?!\.\d)/i,
  /\btutorial\b/i,
  /\bunboxing\b/i,
  ...TIER2_PROMO_RES,
];

const FESTIVAL_RE = /\b(cannes|venice|mostra|berlinale|berlin film festival|sundance|tiff|toronto international|locarno|rotterdam|iffr|telluride|nyff|new york film festival|bfi london|sxsw|san sebasti[aá]n|karlovy vary|camerimage|series mania|canneseries|berlinale series|busan|golden horse|palme d['’]or|golden lion|golden bear)\b/i;
const AWARD_RE = /\b(oscars?|academy awards?|asc awards?|bafta|bsc awards?|golden frog|emmys?|independent spirit|spirit awards?|gotham awards?|bifa|european film awards?|asian film awards?|c[eé]sar|goya|david di donatello|best cinematography|grimae awards?|shortlist|nominated|nominee|winner)\b/i;
const DEEP_CRAFT_RE = /\b(anamorphic|35mm|65mm|70mm|16mm|imax|vistavision|alexa|venice 2|panavision|cooke|zeiss|leitz|kodak|vision3|lighting|gaffer|t-?stop|exposure|negative fill|di\b|digital intermediate|color grading|lut|aspect ratio|lens(?:es)?|camera movement|steadicam|technocrane|masterclass|visual language|shot on|cinematography of)\b/i;

const SOUTH_ASIA_COMMERCIAL_RE = /\b(bollywood|tollywood|kollywood|sandalwood|mollywood|shah rukh khan|salman khan|aamir khan|aryan khan|suhana khan|ranbir kapoor|alia bhatt|deepika padukone|hrithik roshan|prabhas|allu arjun|vijay thalapathy|king 2|yeh prem mol liya|zoom tv|bollywoodshaadis|news18|pinkvilla|koimoi|filmfare)\b/i;
const SOUTH_ASIA_INDIE_SIGNAL_RE = /\b(cannes|locarno|venice|berlinale|sundance|tiff|rotterdam|camerimage|oscars?|academy awards?|bafta|sight & sound|mubi|criterion|indiewire|screen daily|american cinematographer|british cinematographer|payal kapadia|all we imagine as light|chaitanya tamhane|neeraj ghaywan|rian|independent|arthouse|un certain regard|directors['’] fortnight|critics['’] week)\b/i;

const TIER1_REGION_RE = /\b(europe|french|france|uk|british|london|german|germany|italian|italy|polish|poland|spanish|spain|nordic|swedish|danish|hollywood|american|north america|canada|japan|japanese|korean|south korea|taiwan|hong kong|china|chinese|cannes|venice|berlinale|sundance|oscars?|bafta|emmy|asc|bsc|afc)\b/i;
const TIER2_REGION_RE = /\b(latin america|mexico|mexican|brazil|brazilian|argentin|chile|colombia|middle east|iran|iranian|lebanon|egypt|morocco|palestin|tunisia|israel|turkey|turkish|southeast asia|vietnam|vietnamese|thai|thailand|philippines|filipino|indonesia|malaysia|singapore)\b/i;
const TIER3_REGION_RE = /\b(africa|african|nigeria|nollywood|senegal|kenya|south africa|india|indian|pakistan|bangladesh|sri lanka|nepal|australia|australian|new zealand|oceania)\b/i;

function normMatchText(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‘’`]/g, "'")
    .replace(/[^a-z0-9'\s]+/g, " ")
    .replace(/(?:^|\s)'+|'+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Default Gazette Anchor Index loaded once from local JSON datasets (0 network / 0 Gemini calls)
const DEFAULT_ANCHORS = (() => {
  const dopNames = new Set();
  const nonLatinHints = new Set();
  const filmTitles = new Set();

  const addDop = (raw) => {
    const str = String(raw || "").trim();
    if (!str) return;
    if (/[^\x00-\x7F]/.test(str) && !/[a-zA-Z]/.test(str) && str.length >= 2) {
      nonLatinHints.add(str);
    }
    const n = normMatchText(str);
    if (!n || n.length < 6 || !n.includes(" ")) return;
    dopNames.add(n);
  };
  const addFilm = (raw, allowShort = false) => {
    const rawStr = String(raw || "");
    const t = normMatchText(rawStr).replace(/\s*\(\d{4}\)$/, "").trim();
    if (!t || t.length < (allowShort ? 4 : 5)) return;
    if (!allowShort && !t.includes(" ") && t.length < 7) return;
    filmTitles.add(t);
    if (allowShort && rawStr.includes(":")) {
      const base = normMatchText(rawStr.split(":")[0]);
      if (base.length >= 4) filmTitles.add(base);
    }
  };

  const wl = readLocalJson("data/watchlist.json");
  for (const w of wl?.names || []) {
    addDop(w?.name);
    for (const a of w?.aka || w?.aliases || []) addDop(a);
    for (const h of w?.hints || []) {
      const part = String(h || "").split(":").pop()?.trim();
      if (part) addDop(part);
    }
  }

  const fv4 = readLocalJson("config/filter-v4.json");
  for (const [k, v] of Object.entries(fv4?.aliases || {})) {
    addDop(k);
    if (Array.isArray(v)) for (const a of v) addDop(a);
    else addDop(v);
  }

  const noms = readLocalJson("config/festival-nominations.json");
  for (const ev of noms?.events || []) {
    for (const list of [ev?.shortlist, ev?.longlist, ev?.nominees, ev?.nominated, ev?.winners]) {
      for (const e of list || []) {
        addFilm(e?.film || e?.title || e?.t);
        for (const d of Array.isArray(e?.dop) ? e.dop : [e?.dop]) addDop(d);
      }
    }
  }

  const tech = readLocalJson("data/techniques.json");
  for (const f of tech?.films || []) {
    addFilm(f?.t || f?.title || f?.film, true);
    for (const d of Array.isArray(f?.dop) ? f.dop : [f?.dop]) addDop(d);
  }

  const fests = readLocalJson("data/festivals.json");
  for (const f of fests?.films || []) {
    addFilm(f?.t || f?.title);
    for (const d of Array.isArray(f?.dop) ? f.dop : [f?.dop]) addDop(d);
  }

  const tv = readLocalJson("data/tv.json");
  for (const s of tv?.series || []) {
    addFilm(s?.t || s?.title);
    for (const d of Array.isArray(s?.dop) ? s.dop : [s?.dop]) addDop(d);
  }

  return { dopNames, nonLatinHints, filmTitles };
})();

function containsWholePhrase(normHaystack, phrase) {
  if (!normHaystack || !phrase) return false;
  let pos = normHaystack.indexOf(phrase);
  while (pos !== -1) {
    const before = pos === 0 || normHaystack[pos - 1] === " ";
    const end = pos + phrase.length;
    const after = end === normHaystack.length || normHaystack[end] === " ";
    if (before && after) return true;
    pos = normHaystack.indexOf(phrase, pos + 1);
  }
  return false;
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

export function isTier2AnalyticalChannel(item) {
  const f = String(item?.f || item?.feed || "").trim().toLowerCase();
  if (f && TIER2_IDS.has(f)) return true;
  for (const raw of [item?.u, item?.url, item?.d, item?.dom]) {
    const h = hostOf(raw);
    if (domainMatchesSet(h, TIER2_DOM_SET)) return true;
  }
  const src = String(item?.s || item?.source || "").toLowerCase().trim();
  if (src && TIER2_NAMES.some((n) => src === n || src.includes(n))) return true;
  // Also recognize Wandering DP / StudioBinder when discovered via YouTube search with channel suffix in title
  const title = String(item?.te || item?.t || item?.title || "");
  if (/(?:[|—–-]\s*(?:the\s+)?wandering\s+dp(?:\s+podcast)?|\bwandering\s+dp\s+podcast\b|[|—–-]\s*studiobinder)\b/i.test(title)) {
    return true;
  }
  return false;
}

export function isTier1CraftJournal(urlOrDom, sourceName = "", feedId = "", extraDom = "") {
  const f = String(feedId || "").trim().toLowerCase();
  if (f && (TIER1_CH_IDS.has(f) || f.startsWith("site: "))) return true;
  const src = String(sourceName || "").toLowerCase().trim();
  if (/variety india/i.test(src)) return false;
  for (const raw of [urlOrDom, extraDom]) {
    const h = hostOf(raw);
    if (h && h !== "youtube.com" && h !== "youtu.be" && h !== "vimeo.com" && domainMatchesSet(h, TIER1_DOM_SET)) {
      return true;
    }
  }
  if (src && TIER1_CH_NAMES.some((n) => src === n || src.startsWith(n + " ") || src.startsWith(n + " (") || src.startsWith(n + ":") || src.includes(n))) {
    return true;
  }
  return /american cinematographer|british cinematographer|afcinema|camerimage|sight & sound|cahiers|mubi notebook|indiewire|screen daily|cineuropa|team deakins|cooke optics|kodak|panavision|arri\b|cined|newsshooter|awards ?watch|the film stage|below the line|the credits/i.test(src);
}

/**
 * Three-Tier Channel Classifier for Videos & News:
 * - Tier 1: Authoritative industry / trade / craft journals, societies, manufacturers, studios, and configured RSS/core feeds
 * - Tier 2: Approved analytical / essay channels (Wandering DP, StudioBinder)
 * - Tier 3: Everything else (uncurated YouTube channels, aggregators like RVS, personal creator blogs)
 */
export function classifySourceTier(item) {
  if (isTier2AnalyticalChannel(item)) return 2;
  if (item?.v === "rss" || item?.trust === "core" || item?.mode === "core") return 1;
  if (isTier1CraftJournal(item?.u || item?.url || "", item?.s || item?.source || "", item?.f || item?.feed || "", item?.d || item?.dom || "")) return 1;
  return 3;
}

export function isTier2PromoFluff(title) {
  const t = String(title || "").trim();
  if (!t) return false;
  return TIER2_PROMO_RES.some((re) => re.test(t));
}

export function isTutorialOrSelfPromoFormat(title) {
  const t = String(title || "").trim();
  if (!t) return false;
  return TIER3_TUTORIAL_RES.some((re) => re.test(t)) || isTier2PromoFluff(t);
}

export function isTier1BeginnerOrPromo(title) {
  const t = String(title || "").trim();
  if (!t) return false;
  return TIER1_BEGINNER_OR_PROMO_RES.some((re) => re.test(t));
}

export function hasVerifiedGazetteAnchor(item, { watchlistSet = null, trackedFilmsSet = null } = {}) {
  const title = String(item?.te || item?.t || item?.title || "").trim();
  const rawTitle = String(item?.t || item?.title || "").trim();
  const body = String(item?.xe || item?.x || item?.snippet || item?.contentSignals?.leadText || "").trim();
  const text = `${title} ${rawTitle} ${body}`;

  // 1. Pre-matched Watchlist DoP names on item.n / item.names or Watchlist query target (qname / Name: / Award: feed)
  const taggedNames = Array.isArray(item?.n) && item.n.length ? item.n : (Array.isArray(item?.names) ? item.names : []);
  if (taggedNames.length > 0) {
    if (!watchlistSet || taggedNames.some((n) => watchlistSet.has(String(n).toLowerCase()))) return true;
  }
  if (item?.qname && DEFAULT_ANCHORS.dopNames.has(normMatchText(item.qname))) return true;
  const f = String(item?.f || item?.feed || "");
  if (/^(?:Name|Award):\s+/i.test(f)) {
    const target = normMatchText(f.replace(/^(?:Name|Award):\s+/i, "").replace(/\s*\([^)]+\)\s*$/, ""));
    if (target && DEFAULT_ANCHORS.dopNames.has(target)) return true;
  }

  // 2. Major cinematography awards or major recognized festivals in text
  if (AWARD_RE.test(text) || FESTIVAL_RE.test(text)) return true;

  // 3. Non-Latin Watchlist hints (e.g., 홍경표, 李屏賓)
  for (const hint of DEFAULT_ANCHORS.nonLatinHints) {
    if (text.includes(hint)) return true;
  }

  // 4. Explicit match against Watchlist DoPs or tracked Gazette films/series
  const normHaystack = normMatchText(text);
  if (normHaystack) {
    const dopSource = watchlistSet || DEFAULT_ANCHORS.dopNames;
    for (const dop of dopSource) {
      const nd = watchlistSet ? normMatchText(dop) : dop;
      if (nd && nd.includes(" ") && containsWholePhrase(normHaystack, nd)) return true;
    }
    const filmSource = trackedFilmsSet || DEFAULT_ANCHORS.filmTitles;
    for (const film of filmSource) {
      const nf = trackedFilmsSet ? normMatchText(film) : film;
      if (nf && containsWholePhrase(normHaystack, nf)) return true;
    }
  }

  return false;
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
  if (isTier1CraftJournal(item?.u || item?.d, item?.s || item?.source, item?.f || "")) {
    return false;
  }
  if (SOUTH_ASIA_INDIE_SIGNAL_RE.test(text)) {
    return false;
  }
  return true;
}

export function detectRegionTier(item) {
  const text = [item?.te, item?.t, item?.title, item?.xe, item?.x, item?.s, item?.source].filter(Boolean).join(" ");
  if (TIER1_REGION_RE.test(text) || isTier1CraftJournal(item?.u || item?.d, item?.s || item?.source, item?.f || "")) return 1;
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

const CINE_ONLY_DOMAINS = new Set([
  "theasc.com",
  "britishcinematographer.co.uk",
  "afcinema.com",
  "camerimage.pl",
  "imago.org",
  "cinematographyworld.com",
]);

const KO_NON_CAMERA_ROLES = [
  /감독/,
  /배우/,
  /제작자/,
  /시나리오/,
  /각본/,
  /신인감독/,
  /신인배우/,
  /스태프/,
  /프로듀서/,
];

const EN_NON_CAMERA_ROLES = [
  /\bactors?\b/i,
  /\bactress(?:es)?\b/i,
  /\bdirectors?\b/i,
  /\bproducers?\b/i,
  /\bscreenwriters?\b/i,
  /\bwriters?\b/i,
  /\beditors?\b/i,
  /\bcomposers?\b/i,
];

/**
 * Exclude pure screenwriting-advice blogs and tweet-reprint formats from News/Videos
 * while preserving FYC screenplay roundups on trade outlets (for #screenplays discovery).
 */
export function isScreenwritingAdviceOrTweetReprint(item) {
  const f = String(item?.f || item?.feed || "").trim().toLowerCase();
  const src = String(item?.s || item?.source || "").toLowerCase().trim();
  if (f === "go-into-the-story" || /\bgo into the story\b/i.test(src)) return true;
  for (const raw of [item?.u, item?.url, item?.d, item?.dom]) {
    const h = hostOf(raw);
    if (domainMatchesSet(h, SCREENWRITING_DOM_SET)) return true;
  }
  const title = String(item?.te || item?.t || item?.title || "").trim();
  const rawTitle = String(item?.t || item?.title || "").trim();
  const combined = `${title} ${rawTitle}`.trim();
  if (!combined) return false;
  // Preserve trade FYC screenplay roundups (The Playlist, Deadline, IndieWire, No Film School, etc.)
  if (FYC_ROUNDUP_RE.test(combined)) return false;
  if (DEEP_CRAFT_RE.test(combined)) return false;
  return SCREENWRITING_ADVICE_RES.some((re) => re.test(title) || re.test(rawTitle));
}

/**
 * Exclude general multi-category year-end movie polls and thin series-intro hub stubs
 * (e.g., Cine21 "2026 BEST MOVIE" multi-role surveys / "이어지는 기사 1/4" stubs)
 * while keeping dedicated cinematography-only roundups and dedicated DoP interviews allowed.
 */
export function isGeneralMoviePollOrHub(item) {
  const title = String(item?.te || item?.t || item?.title || "").trim();
  const rawTitle = String(item?.t || item?.title || "").trim();
  const body = String(item?.xe || item?.x || item?.snippet || item?.contentSignals?.leadText || "").trim();
  const combinedTitle = `${rawTitle} ${title}`.trim();
  if (!combinedTitle) return false;

  // Never block dedicated cinematography-only craft journals (e.g., ASC Most-Read Stories)
  for (const raw of [item?.u, item?.url, item?.d, item?.dom]) {
    if (domainMatchesSet(hostOf(raw), CINE_ONLY_DOMAINS)) return false;
  }

  // 1. Korean multi-role year-end polls (strip 촬영감독 first so it doesn't count as 감독)
  const koNoDop = combinedTitle.replace(/촬영\s*감독/g, " ");
  const koRoleHits = KO_NON_CAMERA_ROLES.filter((re) => re.test(koNoDop)).length;
  const isKoPollFrame = /(?:BEST\s+MOVIE|베스트|올해의|특집|결산|선정)/i.test(combinedTitle);
  if (koRoleHits >= 2 && (isKoPollFrame || /촬영\s*감독/.test(combinedTitle))) {
    return true;
  }
  if (/(?:20\d\d\s+BEST\s+MOVIE|한국영화\s*[·,/\s]\s*해외영화\s*베스트|(?:한국|해외|올해의)\s*영화\s*베스트(?:\s*\d+)?|베스트\s*10)/i.test(combinedTitle)) {
    const isDedicatedKoCine = /촬영\s*(?:베스트|미학|특집)|올해의\s*촬영/i.test(combinedTitle) && koRoleHits === 0;
    if (!isDedicatedKoCine) return true;
  }

  // 2. Thin series-intro / table-of-contents hub stubs (e.g., Cine21 "이어지는 기사" 1/4 blurb)
  if (/이어지는\s*기사/i.test(body) && (/(?:\b1\s*\/\s*[2-9]\b|BEST\s+MOVIE|베스트|특집)/i.test(`${combinedTitle} ${body}`) && !DEEP_CRAFT_RE.test(`${combinedTitle} ${body}`))) {
    return true;
  }

  // 3. English multi-role year-end polls / general Best Movies of the Year surveys
  const enNoDop = combinedTitle.replace(/\b(?:cinematographers?|directors?\s+of\s+photography)\b/gi, " ");
  const enRoleHits = EN_NON_CAMERA_ROLES.filter((re) => re.test(enNoDop)).length;
  if (enRoleHits >= 2 && /\b(?:best\s+(?:movies|films|of\s+20\d\d)|of\s+the\s+year|poll|survey|roundup)\b/i.test(combinedTitle)) {
    return true;
  }
  if (/\b(?:best\s+(?:movies|films)\s+of\s+(?:20\d\d|the\s+year)|year[- ]end\s+(?:movie|film)\s+poll|critics['’]?\s+(?:poll|survey)\s*[:—–-]\s*best\s+(?:movies|films))\b/i.test(combinedTitle)) {
    const isDedicatedEnCine = /\b(?:best\s+cinematography|cinematography\s+(?:stories|roundup|highlights)|best[- ]shot\s+films)\b/i.test(combinedTitle) && enRoleHits === 0;
    if (!isDedicatedEnCine) return true;
  }

  return false;
}

/**
 * Shared deterministic Editorial Gate + Three-Tier Channel Gate + Priority Scorer (1-100):
 * - Layer 1 anti-fluff & tabloid blocking
 * - Structural exclusion of general multi-role movie polls, thin series-intro hubs, and screenwriting-advice/tweet-reprint blogs
 * - Three-Tier Channel & Qualification Gate (Tier 1 authoritative, Tier 2 Wandering DP & StudioBinder, Tier 3 format + Gazette anchor)
 * - 3-Tier Cinema Region Priority & 6-Signal Quality Gate
 */
export function evaluateEditorialGate(item, { watchlistSet = null, trackedFilmsSet = null, isFilmGate = false, skipThreeTier = false } = {}) {
  const title = String(item?.te || item?.t || item?.title || "").trim();
  const rawTitle = String(item?.t || item?.title || "").trim();
  const body = String(item?.xe || item?.x || item?.snippet || "").trim();
  const url = String(item?.u || item?.url || "");
  const dom = String(item?.d || "");
  const src = String(item?.s || item?.source || "");
  const text = `${title} ${rawTitle} ${body}`;

  const veto = newsExclusion(item);
  if (veto) return { pass: false, reason: veto.code, field: veto.field, sourceTier: 3, regionTier: 3, editorialScore: 0, signals: [] };
  if (isBlockedTabloidDomain(url || dom, src)) {
    return { pass: false, reason: "blocked_tabloid_domain", sourceTier: 3, regionTier: 3, editorialScore: 0, signals: [] };
  }
  if (isClickbaitFluffTitle(title) || isClickbaitFluffTitle(rawTitle)) {
    return { pass: false, reason: "clickbait_rumor_fluff", sourceTier: 3, regionTier: 3, editorialScore: 0, signals: [] };
  }
  if (isSouthAsiaCommercialFluff(item)) {
    return { pass: false, reason: "south_asia_commercial_pr", sourceTier: 3, regionTier: 3, editorialScore: 0, signals: [] };
  }
  if (isScreenwritingAdviceOrTweetReprint(item)) {
    return { pass: false, reason: "screenwriting_advice_blog", sourceTier: 3, regionTier: 3, editorialScore: 0, signals: [] };
  }
  if (isGeneralMoviePollOrHub(item)) {
    return { pass: false, reason: "general_movie_poll", sourceTier: 3, regionTier: 3, editorialScore: 0, signals: [] };
  }

  const sourceTier = classifySourceTier(item);
  const hasSourceContext = Boolean(url || dom || src || item?.f || item?.v || item?.m);
  const isSyntheticBareFilmGate = isFilmGate && !url && !src && !item?.f && !item?.v && !item?.m;

  // Three-Tier Channel & Qualification Gate
  if (!skipThreeTier) {
    if (sourceTier === 1) {
      if (isTier1BeginnerOrPromo(title) || isTier1BeginnerOrPromo(rawTitle)) {
        return { pass: false, reason: "tier1_tutorial_or_promo", sourceTier: 1, regionTier: 3, editorialScore: 0, signals: [] };
      }
    } else if (sourceTier === 2) {
      // Tier 2 (Wandering DP, StudioBinder): explicitly keep analytical breakdowns/essays without requiring Oscar/Watchlist anchor;
      // reject only obvious sales/non-editorial fluff.
      if (isTier2PromoFluff(title) || isTier2PromoFluff(rawTitle)) {
        return { pass: false, reason: "tier2_promo_fluff", sourceTier: 2, regionTier: 3, editorialScore: 0, signals: [] };
      }
    } else if (hasSourceContext) {
      // Tier 3 (uncurated YouTube channels, aggregators like RVS, personal creator blogs):
      // must pass BOTH (1) not a tutorial/self-promo format AND (2) verified Gazette anchor.
      if (isTutorialOrSelfPromoFormat(title) || isTutorialOrSelfPromoFormat(rawTitle)) {
        return { pass: false, reason: "tier3_tutorial_or_promo", sourceTier: 3, regionTier: 3, editorialScore: 0, signals: [] };
      }
      if (!isSyntheticBareFilmGate && !hasVerifiedGazetteAnchor(item, { watchlistSet, trackedFilmsSet })) {
        return { pass: false, reason: "tier3_no_gazette_anchor", sourceTier: 3, regionTier: 3, editorialScore: 0, signals: [] };
      }
    }
  }

  const signals = [];
  if (sourceTier === 1) signals.push("tier1_press");
  if (sourceTier === 2) signals.push("tier2_analytical");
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
  if (sourceTier === 1) score += 16;
  else if (sourceTier === 2) score += 14;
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
    sourceTier,
    regionTier,
    editorialScore: score,
    signals,
    needsGeminiCheck: sourceTier === 3 || (isBorderlineOutlet(url || dom, src) && sourceTier !== 1) || signals.length === 0,
  };
}

export { POLICY as EDITORIAL_POLICY };
