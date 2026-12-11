// V4 deterministic Film News shield, URL taxonomy and canonical DoP aliases.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")); } catch { return fallback; } };
const WATCH = read("data/watchlist.json", { names: [] }).names || [];
const CFG = read("config/gather.json", {});
const AWARDS = read("config/awards-registry.json", { awards: [] });

export function normalizeEntityName(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[Łł]/g, (c) => c === "Ł" ? "L" : "l")
    .replace(/[đĐ]/g, (c) => c === "Đ" ? "D" : "d")
    .toLowerCase().replace(/[’'".,()\[\]{}:;!?_]/g, " ")
    .replace(/[‐‑‒–—-]+/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\bhyup\b/g, "hyeop").replace(/\byung\b/g, "yeong").replace(/\bou\b/g, "o").replace(/\b([a-z])eo\b/g, "$1u")
    .replace(/\s+/g, " ").trim();
}
function romanizationVariants(value) {
  const base = normalizeEntityName(value);
  const variants = new Set([base]);
  const swaps = [["hyup","hyeop"],["yung","yeong"],["ou","o"]];
  for (const [a,b] of swaps) {
    for (const v of [...variants]) {
      if (v.includes(a)) variants.add(v.replaceAll(a,b));
      if (v.includes(b)) variants.add(v.replaceAll(b,a));
    }
  }
  for (const v of [...variants]) {
    if (/\beo\b/.test(v)) variants.add(v.replace(/\beo\b/g,"u"));
    if (/\bu\b/.test(v)) variants.add(v.replace(/\bu\b/g,"eo"));
  }
  return [...variants];
}
const aliasToId = new Map();
const canonicalNames = new Map();
for (const person of WATCH) {
  if (!person?.id || !person?.name) continue;
  canonicalNames.set(person.id, person.name);
  for (const alias of [person.name, ...(person.hints || []).map((h) => String(h).replace(/^[a-z]{2}(?:-[A-Z]{2})?:/, ""))]) {
    for (const variant of romanizationVariants(alias)) aliasToId.set(variant, person.id);
  }
}
export function canonicalEntityId(value) {
  for (const variant of romanizationVariants(value)) if (aliasToId.has(variant)) return aliasToId.get(variant);
  return "";
}
export function canonicalEntityName(value) {
  const id = canonicalEntityId(value);
  return id ? canonicalNames.get(id) : normalizeEntityName(value);
}
export function matchWatchlistAliases(text) {
  const hay = normalizeEntityName(text);
  const hits = [];
  for (const [alias, id] of aliasToId) {
    if (alias.length >= 5 && (" " + hay + " ").includes(" " + alias + " ")) hits.push(id);
    else if (/^[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]+$/u.test(alias) && alias.length >= 2 && hay.includes(alias)) hits.push(id);
  }
  return [...new Set(hits)];
}
const coreDomains = new Set();
for (const item of [...(CFG.feeds || []), ...(CFG.siteSearches || []), ...(CFG.podcasts || []), ...(CFG.youtube || [])]) {
  if (!item.core) continue;
  const raw = item.url || item.feedUrl || "";
  try { if (raw) coreDomains.add(new URL(raw).hostname.replace(/^(www|m|amp)\./,"").toLowerCase()); } catch {}
  if (item.domain) coreDomains.add(String(item.domain).toLowerCase().replace(/^www\./,""));
}
const PURE_CINE_DOMAINS = /(^|\.)(theasc\.com|ascmag\.com|britishcinematographer\.co\.uk|camerimage\.pl|teamdeakins\.com|filmanddigitaltimes\.com)$/i;
const GUILDS = /\b(?:ASC|BSC|CSC|AFC|ACS|ISC|KSC|JSC|BVK|AIC|AEC|DFF|SASC|IMAGO)\b/;
const CRAFT = /\b(?:cinematograph\w*|director of photography|\bDoP\b|\bDP\b|lighting|lenses?|anamorphic|35mm|65mm|color grading|colour grading|camera movement|virtual production|unreal engine|LED volume|gaffer|key grip|film stock|shooting on film|camera department|cinematographers?)\b/i;
const HARD = [
  ["crypto-promo", /\b(?:crypto(?:currency)?|bitcoin|ethereum|token presale|nft drop)\b.{0,55}\b(?:sponsor(?:ed)?|promo(?:tion)?|giveaway|sign up|bonus|deal)\b/i],
  ["betting-promo", /\b(?:sportsbook|betting|casino|odds boost|stake now|bet now)\b/i],
  ["coupon-deal", /\b(?:coupon code|promo code|discount code|flash sale|save \d+%|\d+% off|clearance deal|gift guide|shopping deals?)\b/i],
  ["pure-dating-gossip", /\b(?:dating|relationship status|breakup|cheating|scandal|affair)\b/i],
  ["click-listicle", /^(?:\s*\d+\s+)?(?:best|worst|top|most|least)\b|\b\d+ (?:best|worst|reasons|things) to\b/i],
  ["explicit-product-ad", /\b(?:sponsored|advertorial|paid partnership|buy now|shop now|limited time offer)\b/i],
];
const CONTEXT = [
  ["sport", /\b(?:match recap|match report|league table|standings|scores?|fixtures?|transfer window|playoffs?|championship game|race results?)\b/i],
  ["music", /\b(?:new single|new album|tour dates?|concert review|record label|music chart|grammy nominations?)\b/i],
  ["gaming", /\b(?:video game review|gameplay|game walkthrough|gaming news|esports|console release|game patch|game update)\b/i],
  ["politics", /\b(?:election campaign|parliamentary vote|political party|government policy|presidential campaign)\b/i],
  ["reality-variety", /\b(?:reality tv|reality show|variety show|talk show|game show|unscripted series|dating show)\b/i],
];
const NEGATIVE_PATH = /\/(?:gaming|games|sports|music|lifestyle|shopping|deals|coupons|reality-tv|celebrity|gossip|horoscope)(?:\/|$)/i;
const POSITIVE_PATH = /\/(?:cinematography|craft|artisans|camera|lighting|lenses|below-the-line)(?:\/|$)/i;
function hostAndPath(url) { try { const u = new URL(url); return { host:u.hostname.toLowerCase().replace(/^www\./,""), path:u.pathname.toLowerCase() }; } catch { return {host:"",path:""}; } }
function isPureSource(host, tier) {
  return tier === "core" || coreDomains.has(host) || PURE_CINE_DOMAINS.test(host);
}
const CRAFT_SIGNAL_PATTERNS = [
  /\\bcinematograph\\w*|director of photography|\\bDoP\\b|\\bDP\\b/i,
  /\\blight(?:ing|ed)?\\b|gaffer|key grip|electrics/i,
  /\\blens(?:es|ing)?\\b|anamorphic|focal length|optics/i,
  /\\bcamera movement|blocking|composition|framing|camera department/i,
  /\\b35mm|16mm|65mm|70mm|film stock|shooting on film/i,
  /\\bcolor grading|colour grading|exposure|dynamic range|contrast ratio/i,
  /\\bvirtual production|LED volume|motion control|steadicam|dolly/i
];
const CINEMA_CONTEXT = /\\b(cinematograph\\w*|director of photography|\\bDoP\\b|\\bDP\\b|Ang Lee|Hou Hsiao-hsien|Golden Horse|film festival|film|cinema|movie|camera|\\bASC\\b|\\bBSC\\b)\\b|攝影師|攝影指導|電影|电影|李安/u;
export function extractCanonicalEntities(input = {}) {
  const title = String(input.title || input.t || "");
  const lead = String(input.leadText || input.contentSignals?.leadText || input.description || input.desc || "");
  const slug = String(input.normalizedSlug || input.contentSignals?.normalizedSlug || (()=>{try{return new URL(input.url||input.u).pathname.split("/").filter(Boolean).join(" ").replace(/[-_]+/g," ")}catch{return ""}})());
  const all = [title,lead,slug].join(" ");
  const ids = new Set(matchWatchlistAliases(all));
  const shortMark = /\\bmark lee\\b/i.test(all);
  if (shortMark && CINEMA_CONTEXT.test(title+" "+lead)) ids.add("ping-bin-lee");
  return [...ids];
}
export function filmNewsV4(input = {}) {
  const title = String(input.title || input.te || input.t || "");
  const original = String(input.original || input.t || "");
  const headline = [title, original].filter(Boolean).join(" ");
  const url = String(input.url || input.u || "");
  const {host,path} = hostAndPath(url);
  const signals = input.contentSignals || {};
  const leadText = String(input.leadText || signals.leadText || input.description || input.desc || "").slice(0,1200);
  const bodyText = String(signals.bodyText || input.bodyText || "").slice(0,4000);
  const desc = leadText.replace(/<[^>]*>/g," ").replace(/\\s+/g," ").trim();
  const all = headline + " " + desc;
  const awardCategoryHeadline = /\\b(?:best male actor|best female actor|best actor|best actress|best cinematography|best lighting)\\b/i.test(headline) && /\\b(?:award|awards|selected|won|winner)\\b/i.test(headline);
  const hard = HARD.find(([name,re]) => !(name === "click-listicle" && awardCategoryHeadline) && re.test(headline));
  if (hard) return { ok:false, hardReject:true, why:hard[0], lane:"reject", matchedRules:[hard[0]], matchedField:"headline", shieldApplied:false, craftSignal:false };
  if (/\\/(?:deals|coupons)(?:\\/|$)/i.test(path)) return { ok:false, hardReject:true, why:"url-commercial-path", lane:"reject", matchedRules:["url-commercial-path"], matchedField:"url.path", shieldApplied:false, craftSignal:false };
  const aliases = extractCanonicalEntities({title,leadText,contentSignals:signals,url});
  const guild = GUILDS.test(headline+" "+desc);
  const actorOnlyAward = /\\b(?:best actor|best actress|actor award|actress award|male actor|female actor)\\b/i.test(headline) &&
    /\\b(?:selected|chosen|voted|picked|won|winner|award)\\b|촬영감독.{0,35}(선정|뽑|투표)/iu.test(headline) &&
    !/\\b(?:cinematography|lighting|camera movement|camera department|director of photography|cinematographer on|shot by|lensed by|35mm|65mm|anamorphic)\\b/i.test(headline);
  const craftHeadline = (CRAFT.test(headline) || aliases.length > 0 || guild) && !actorOnlyAward;
  const craftLede = !craftHeadline && !actorOnlyAward && CRAFT.test(desc);
  const bodySignals = CRAFT_SIGNAL_PATTERNS.filter(re=>re.test(bodyText)).length;
  const bodyRescue = !craftHeadline && !craftLede && bodySignals >= 3;
  const sourceShield = isPureSource(host, input.sourceTier || input.trust);
  const pathNegative = NEGATIVE_PATH.test(path);
  const pathPositive = POSITIVE_PATH.test(path);
  const contextHits = CONTEXT.filter(([,re]) => re.test(headline+" "+desc)).map(([name])=>name);
  const shieldApplied = sourceShield || craftHeadline || craftLede || bodyRescue;
  if ((pathNegative || contextHits.length) && !shieldApplied) {
    const rule = pathNegative ? "url-context-path" : contextHits[0];
    return { ok:false, hardReject:false, why:rule, lane:"reject", matchedRules:[...contextHits,...(pathNegative?["url-context-path"]:[])], matchedField:pathNegative?"url.path":"headline", shieldApplied:false, craftSignal:false };
  }
  const craftSignal = !actorOnlyAward && (craftHeadline || craftLede || bodyRescue || pathPositive || sourceShield);
  return {
    ok:true, hardReject:false, why:"", lane:actorOnlyAward ? "film_press" : (craftSignal ? "main_craft" : "film_press"),
    matchedRules:[...(actorOnlyAward?["actor-only-award-selection"]:[]),...(craftHeadline?["craft-headline"]:[]),...(craftLede?["craft-lede"]:[]),...(bodyRescue?["body-multi-signal-rescue"]:[]),...(guild?["cinematography-guild"]:[]),...(pathPositive?["url-craft-path"]:[]),...contextHits],
    matchedField:craftHeadline?"headline":craftLede?"contentSignals.leadText":bodyRescue?"contentSignals.bodyText":pathPositive?"url.path":"headline",
    shieldApplied, craftSignal, canonicalDoP:aliases.find(id=>id==="ping-bin-lee") || "",
  };
}
export function awardRegistry() { return AWARDS.awards || []; }
