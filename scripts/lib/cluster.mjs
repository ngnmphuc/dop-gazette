import { normalizeEntityName, canonicalEntityId, canonicalEntityName, awardRegistry, extractCanonicalEntities, DIRECTOR_ALIASES, TALK_CITIES } from "./filter-v4.mjs";
import { normalizeCanonicalUrl } from "./content-signals.mjs";
import { stripPublisher } from "./dup-title.mjs";
import { canonicalVideoKey } from "./media-resolve.mjs";
// Duplicate-story clusters: collapse near-identical reports of the same event from multiple outlets.
// A shared film title, cinematographer or awards season is not enough on its own: reviews, interviews,
// development news and production updates about the same work remain separate stories.
const STOP = new Set("the and for with from that this into over about after before their they them have has had will what when where which while your more most than then just onto upon also film films movie movies series season episode new news first last year years says said review watch video interview trailer official exclusive update report reports here there best only how why who its it's his her him she he are was were been being out off all any can not but you our one two three at by as to of on in an the a is it its be were had".split(" "));
for (const w of "cinematographer cinematographers cinematography director directors camera cameras behind scenes interview shoots shooting shot shots lens lenses lighting visual visuals look looks".split(" ")) STOP.add(w);

// Apostrophes inside names and possessives are not opening quotation marks.
const QUOTE = /(?<![\p{L}\p{N}])[‘'"“]([^’'"”]{2,80})[’'"”](?![\p{L}\p{N}])/gu;
const EVENT_PATTERNS = [
  ["death", /\b(dead|dies|died|death|passes away|passed away|obituary|obit|rip|mourns?)\b/],
  ["nomination", /\b(nomination|nominations|nominated|nominee|nominees|longlist|shortlist|nods?)\b/],
  ["award-selection", /\b(selected|chosen|voted|picked|named)\b.{0,45}\b(by|as)\b.{0,35}\b(cinematographers?|camera directors?|critics?|jury|judges?)\b|\b(cinematographers?|camera directors?)\b.{0,45}\b(select(?:ed)?|cho(?:se|sen)|pick(?:ed)?|vot(?:ed|e))\b|촬영감독.{0,35}(선정|뽑|투표)|촬영감독들이.{0,35}(선정|뽑)/iu],
  ["win", /\b(wins?|won|winner|winners|awarded|takes home)\b|수상|受賞|获奖|得獎/iu],
  ["trailer", /\b(trailer|teaser|first look|first-look|unveils? trailer|debuts? trailer|releases? trailer)\b/],
  ["lineup", /\b(line-?up|programme|program|festival selection|selected for|official selection)\b/],
  ["casting", /\b(cast|casting|joins? the cast|boards? the|stars? as|to star as|tapped to play)\b/],
  ["shooting", /\b(shoots|shooting|filming|principal photography|wraps? production|wrapped production|lensing)\b/],
  ["release", /\b(release date|released|release|opens? in|opening weekend|premieres? on|premiere date)\b/],
  ["deal", /\b(first-?look deal|overall deal|pact|partnership|acquires?|acquisition|signs? deal|lands? deal|financing deal)\b/],
  ["renewal", /\b(renewed|renewal|cancelled|canceled|greenlit|green-?lighted)\b/],
  ["review", /\b(review|reviews|reviewed|critique)\b/],
  ["interview", /\b(interview|in conversation|conversation with|talks? about|discusses|q\s*&\s*a)\b/],
];
function eventOf(t) {
  return EVENT_PATTERNS.filter(([, re]) => re.test(t)).map(([k]) => k);
}
const AWARD_BODIES = awardRegistry().map((award) => [award.id, award.aliases.map(normalizeEntityName)]);
const ENTITY_STOP = new Set("the new best golden globe globes academy award awards oscar oscars bafta emmy emmys spirit gotham camerimage critics choice nomination nominations nominated nominees longlist shortlist nod nods list leads lead top tops with nine director directors cinematographer cinematographers filmmaker filmmakers film films movie movies series season review reviews interview interviews trailer trailers first official exclusive dead dies died".split(" "));
for (const w of "actor actors actress actresses male female cinematography lighting camera award awards win wins winner winners selected chosen voted".split(" ")) ENTITY_STOP.add(w);

// Aggregator descriptions and publisher footers are identical across unrelated
// articles. Drop their cached hashes too when re-indexing older day files.
function storyLead(cs) {
  const lead = String(cs.leadText || "");
  return /^(?:Comprehensive up-to-date news coverage, aggregated from sources all over the world by Google News\.?|\[\s*Read the whole post on screenanarchy\.com\.*\s*\])$/i.test(lead.trim())
    ? { lead: "", hashes: [] }
    : { lead, hashes: Array.isArray(cs.shingleHashes) ? cs.shingleHashes : shingleHashes(lead.slice(0,600)) };
}
// Korean production notices often transliterate the same title differently.
function debutShoot(title) {
  if (!/크랭크인|첫 촬영 돌입/.test(title) || /인터뷰|리뷰|비하인드/.test(title)) return "";
  const dp = title.match(/([가-힣]{3,4})\s+촬영감독|촬영감독\s+([가-힣]{3,4})/);
  const film = title.match(/(?:첫 연출작|연출 데뷔작)\s*['‘“"]([^'’”"]{2,60})['’”"]/);
  return dp && film ? (dp[1] || dp[2]) + ":" + film[1] : "";
}
// The ASC publishes an episode page and the playable interview separately.
// Match the exact episode link in the official description, not just a film title.
function ascEpisode(x) {
  if (x.m !== "v" || x.s !== "American Cinematographer (Vimeo)" || !/^https:\/\/vimeo\.com\/\d+/.test(x.u || "")) return "";
  const match = /^Find our complete episode notes here:\s*(https:\/\/theasc\.com\/video\/clubhouse-conversations-[\w-]+\/?)(?:\s|$)/i.exec(x.x || "");
  return match ? canonicalStoryUrl(match[1]) : "";
}
function signature(x) {
  // Keep both source-language and English titles. Translation is enrichment, never a replacement for source text.
  // without the publisher's name around it ("The American Society of Cinematographers | …", "… - Variety")
  const titles = [x.t, x.te].filter((v, i, a) => v && a.indexOf(v) === i).map((v) => stripPublisher(String(v), x.s));
  const raw = titles.join(" ");
  const t = normalizeEntityName(raw);
  const q = [...new Set(titles.flatMap((title) => [...title.matchAll(QUOTE)].map((m) => normalizeEntityName(m[1]))).filter((v) => v.length >= 2 && !/^(?:oscars?|academy awards?|golden globes?)$/.test(v)))];
  const ev = new Set(eventOf(t));
  const awardText = normalizeEntityName(raw);
  const awardBodies = new Set(AWARD_BODIES.filter(([, aliases]) => aliases.some((alias) => alias && awardText.includes(alias))).map(([id]) => id));
  const lemma = (w) => w.endsWith("ies") && w.length > 5 ? w.slice(0, -3) + "y" : w.endsWith("s") && w.length > 4 && !w.endsWith("ss") ? w.slice(0, -1) : w;
  const words = [...new Set(t.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)).map(lemma))];
  const ents = new Set((x.n || []).map((n) => canonicalEntityId(n) || canonicalEntityName(n)).filter(Boolean));
  for (const title of titles) {
    for (const w of title.split(/[^\p{L}\p{N}]+/u)) if (/^\p{Lu}/u.test(w) && !ENTITY_STOP.has(normalizeEntityName(w)) && w.length > 2) ents.add(normalizeEntityName(w));
    // Proper-name runs: enough to link a person plus an event, but broad title words alone are not treated as entities.
    for (const m of title.matchAll(/(?:^|[^\p{L}])(\p{Lu}[\p{Ll}'’.-]+(?:\s+\p{Lu}[\p{Ll}'’.-]+){1,2})/gu)) {
      const e = canonicalEntityId(m[1]) || canonicalEntityName(m[1]);
      if (e && !/^(new |best |golden globes?$|academy awards?$)/i.test(e)) ents.add(e);
    }
  }
  const cj = new Set();
  for (const title of titles) for (const run of (title.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2,}/gu) || [])) {
    for (let i = 0; i + 1 < run.length; i++) cj.add(run.slice(i, i + 2));
  }
  const personIds = new Set((x.n || []).map((n) => canonicalEntityId(n)).filter(Boolean));
  const rawText = titles.join(" ");
  const subtype = /\b(?:best )?(?:cinematography|director of photography|camera work)\b|\blighting award\b/i.test(rawText) ? "cinematography" :
    /\b(?:best actor|best actress|male actor|female actor|actor award|actress award|actor|actress)\b|연기자|배우/iu.test(rawText) ? "actor" :
    ev.has("award-selection") ? "selection" : ev.has("nomination") ? "nomination" : ev.has("win") ? "win" : "";
  const yearMatch = rawText.match(/\b(20\d{2})\b/);
  const awardYear = yearMatch ? yearMatch[1] : "";
  const gear = gearSignature(rawText);
  const cs = x.contentSignals || {};
  const { lead, hashes } = storyLead(cs);
  const leadText = lead.slice(0,600);
  // Stored stories keep hashed shingles of their first 600 lead characters (compactSignals), not the text itself
  const shingles = new Set(hashes);
  // A quoted film title is not a quotation from a speaker.
  const leadQuotes = [...new Set((cs.quotes || []).map(normalizeEntityName).filter(v => v.length >= 8 && !q.includes(v)))];
  const citedOutlets = [...new Set((cs.citedOutlets||[]).map(v=>normalizeEntityName(v)))];
  const outboundUrls = [...new Set((cs.outboundUrls||[]).map(normalizeCanonicalUrl).filter(Boolean))];
  const slug = String(cs.normalizedSlug || "");
  const allEntityText = [raw,leadText,slug].join(" ");
  const extractedIds = extractCanonicalEntities({title:raw,leadText,contentSignals:cs,url:x.u||""});
  const canonicalDoP = x.canonicalDoP || extractedIds[0] || [...personIds][0] || "";
  const canonicalDirector = x.canonicalDirector || (DIRECTOR_ALIASES.find((d) => d.re.test(allEntityText)) || {}).id || "";
  const storedFilm = normalizeEntityName(x.canonicalFilm);
  // Some older feeds captured the possessive in "director's 'Title'" as the film.
  const canonicalFilm = (storedFilm === "s" ? "" : storedFilm) || q[0] || "";
  const project = raw + " " + leadText;
  const years = [...new Set(project.match(/\b20\d{2}\b/g) || [])];
  const schedule = /\b(?:shoot(?:s|ing)?|filming|principal photography|production (?:will )?(?:begins?|starts?)|nakręci|zdjęcia)\b|開拍|开拍/iu.test(project);
  const production = schedule || /\b(?:production|biopic|next film)\b/i.test(project);
  const unnamedProject = /\b(?:biopic|(?:next|new|untitled) (?:film|project)|nowy film)\b|新片/iu.test(project);
  const publicTalk = /\b(?:film (?:festival )?talk|panel discussion)\b|座談|座谈/iu.test(project);
  const craftFeature = !ev.has("death") && (ev.has("interview") ||
    /^(?:Interviews?|Analysis|BTS|Masterclass|Podcast|Case[ _-]?Stud(?:y|ies))$/i.test(x.k) ||
    /^(?:case_studies|interviews)$/.test(x.pillar) ||
    /\b(?:case stud(?:y|ies)|behind the scenes|breakdown|on (?:shooting|lighting|filming)|q (?:and )?a|interviews?|masterclass|how .{1,60} (?:shot|lit|filmed))\b|인터뷰|訪談/iu.test(t));
  const installment = t.match(/\b(?:part|episode|chapter) (?:\d+|[ivx]+|one|two|three|four|five)\b/)?.[0];
  // Text and video editions may add a format label. Keep topic words such as "lighting" and "lenses".
  const interviewTopic = t.replace(/ youtube$/, "").replace(/^the .+? podcast /, "").split(" ")
    .filter(w => !/^(?:a|an|the|of|on|about|discusses|interview|video|with)$/.test(w)).sort().join(" ");
  const talkCue = /\b(interview|in conversation|talks?|panel|masterclass|screening|festival|Q\s*&\s*A)\b|訪談|對談|座談|대담|인터뷰/iu.test(raw+" "+leadText);
  const cityText = raw+" "+leadText;
  const city = (TALK_CITIES.find((c) => c.re.test(cityText)) || {}).id || "";
  return { episode: ascEpisode(x), debut: x.m === "t" ? debutShoot(x.t || "") : "", q, words, ev, ents, personIds, awardBodies, awardSubtype: subtype, awardYear, cj, gear, media: x.m || "", url: canonicalStoryUrl(x.u || ""), source: x.s || "", title: x.t || "", titleVariants: [x.t, x.te].map(normalizeEntityName).filter(Boolean),
    years, production, schedule, unnamedProject, publicTalk, craftFeature, installment, interviewTopic,
    leadText, shingles, leadQuotes, citedOutlets, outboundUrls, canonicalDoP, canonicalDirector, canonicalFilm, talkCue, city };
}
const GEAR_ACTION = /\b(firmware|firmware update|software update|support(?:s|ed)?|release[sd]?|launch(?:es|ed)?|announc(?:e|es|ed|ement)|adds? support)\b/i;
const GEAR_BRANDS = ["RED","Nikon","ARRI","Sony","Canon","Blackmagic","DJI","Aputure","SmallHD","Atomos","Teradek","Cooke","Zeiss","Panavision","Tilta","Fujifilm"];
function gearSignature(text) {
  if (!GEAR_ACTION.test(text)) return "";
  const brand = GEAR_BRANDS.find((b) => new RegExp("(^|[^\p{L}])"+b+"([^\p{L}]|$)","iu").test(text));
  if (!brand) return "";
  const rest = text.replace(new RegExp(brand,"i")," ");
  const model = (rest.match(/\b(?:Control|ZR|V-Raptor|Komodo|Alexa(?: 35| 265| Mini)?|FX[369]|C[3579]00|Pyxis|Ursa|Ronin|App)\b/i) || [])[0] || "";
  if (!model) return "";
  const action = /firmware|software update|support/i.test(text) ? "update-support" : "product-release";
  return normalizeEntityName(brand + " " + model + " " + action);
}
// 5-word shingles (4-character shingles for Chinese / Japanese / Korean) of a lead, hashed (FNV-1a, base 36)
function fnv(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }
export function shingleHashes(text) {
  const t = String(text || "").slice(0, 600), out = new Set();
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(t)) {
    const c = t.replace(/\s+/g, ""); for (let i = 0; i + 4 <= c.length; i++) out.add(fnv(c.slice(i, i + 4)));
  } else {
    const w = normalizeEntityName(t).split(/[^\p{L}\p{N}]+/u).filter(Boolean); for (let i = 0; i + 5 <= w.length; i++) out.add(fnv(w.slice(i, i + 5).join(" ")));
  }
  return [...out];
}
// What a stored story keeps of its content signals (11 Dec 2026): the public data branch and the site's JSON must not
// carry article text, so the lead is cut to a snippet (280 characters, like the RSS snippet), the body is dropped,
// and the lead's shingles are kept as hashes for the 72-hour clustering of later runs
export function compactSignals(cs) {
  if (!cs || typeof cs !== "object") return undefined;
  const { lead, hashes } = storyLead(cs);
  return {
    ...(cs.gamblingLink ? { gamblingLink: true } : {}),
    leadText: lead.slice(0, 280), shingleHashes: hashes.slice(0, 160),
    quotes: (cs.quotes || []).slice(0, 3).map((q) => String(q).slice(0, 200)), citedOutlets: (cs.citedOutlets || []).slice(0, 6),
    outboundUrls: (cs.outboundUrls || []).slice(0, 6), normalizedSlug: String(cs.normalizedSlug || "").slice(0, 160),
  };
}
function withinWindow(a, b, ms) {
  const ta = Date.parse(a.p || a.at || "") || 0, tb = Date.parse(b.p || b.at || "") || 0;
  return ta && tb && Math.abs(ta - tb) <= ms;
}
function overlap(a, b) {
  const shared = a.filter((x) => b.includes(x));
  const union = new Set([...a, ...b]);
  return { shared, jaccard: union.size ? shared.length / union.size : 0 };
}
function outletKey(value) { return normalizeEntityName(String(value||"").replace(/^https?:\/\//,"").replace(/^www\./,"").split("/")[0].replace(/\.com$|\.org$|\.net$|\.tw$/,"")); }
function canonicalStoryUrl(raw) {
  const normalized = normalizeCanonicalUrl(raw);
  if (!normalized) return "";
  try {
    const u = new URL(normalized);
    // Localised copies of the same publisher article: /en-us/articles/31329,
    // /fr-fr/articles/31329, /ko-kr/articles/31329 all identify one story.
    u.pathname = u.pathname.replace(/^\/[a-z]{2}(?:-[a-z]{2})?\/(?=(?:articles?|stories?|posts?|news)\/)/i, "/");
    return u.toString().replace(/\/$/, "");
  } catch { return normalized; }
}
// null is a veto, distinct from no content evidence ("") which allows event matching.
function contentMatch(a,b) {
  // Preserve V4's cross-award safety guard before any content-level merge path.
  if (a.awardBodies.size && b.awardBodies.size && ![...a.awardBodies].some(id=>b.awardBodies.has(id))) return null;
  if ((a.episode && a.episode === b.url && b.media === "t") ||
      (b.episode && b.episode === a.url && a.media === "t")) return "episode_notes";
  if (a.debut && a.debut === b.debut) return "debut_shoot";
  if (a.url && b.url && a.url === b.url) return "same_canonical_url";
  const sameDop = !!a.canonicalDoP && a.canonicalDoP === b.canonicalDoP;
  const sameDirector = !!a.canonicalDirector && a.canonicalDirector === b.canonicalDirector;
  const sameFilm = !!a.canonicalFilm && a.canonicalFilm === b.canonicalFilm;
  const collaboration = sameDop && sameDirector;
  const editorial = a.craftFeature || b.craftFeature;
  if (editorial && a.installment && b.installment && a.installment !== b.installment) return null;
  if ((collaboration || editorial || (a.production && b.production)) &&
      a.canonicalFilm && b.canonicalFilm && !sameFilm) return null;
  if (collaboration && a.years.length && b.years.length && !a.years.some(y => b.years.includes(y))) return null;
  // An interview can link to another independent piece as background.
  if (!(a.craftFeature && b.craftFeature) &&
      ((a.url && b.outboundUrls.includes(a.url)) || (b.url && a.outboundUrls.includes(b.url)))) return "outbound_link_citation";
  // A localized feed may carry an English translation (te). Treat an exact translated-title
  // match as the same story, while retaining the original source title for display.
  if (a.titleVariants.some(t => b.titleVariants.includes(t))) return "translated_title_match";
  // Explicit first-party attribution is stronger than language or source-tier preferences.
  // Require an attribution cue in the headline as well as a matching cited outlet.
  const attributionCue = /\b(?:originally|originalmente|first reported|first published|original report|source)\b/i;
  const aCreditsB = a.citedOutlets.includes(outletKey(b.source)) && attributionCue.test(a.title);
  const bCreditsA = b.citedOutlets.includes(outletKey(a.source)) && attributionCue.test(b.title);
  if (aCreditsB || bCreditsA) return "explicit_original_attribution";
  if (editorial && a.ev.has("review") !== b.ev.has("review")) return null;
  if (a.shingles.size && b.shingles.size) {
    const c=[...a.shingles].filter(x=>b.shingles.has(x)).length;
    const jac=c/(a.shingles.size+b.shingles.size-c);
    if(jac>=0.55) return "lead_shingle_syndication";
  }
  if (sameDop && a.publicTalk && b.publicTalk && a.city && a.city === b.city) return "talk_location_cluster";
  // Editorial work needs evidence of a copy. The same guest, city or film is insufficient.
  if (editorial) {
    if (a.media !== b.media && a.interviewTopic.length >= 12 &&
        a.interviewTopic === b.interviewTopic) return "interview_edition";
    return null;
  }
  if (a.ev.has("review") || b.ev.has("review")) return "";
  if (sameDop) {
    const qa=overlap(a.leadQuotes,b.leadQuotes).jaccard;
    const cited = a.citedOutlets.includes(outletKey(b.source)) || b.citedOutlets.includes(outletKey(a.source));
    if(qa>=0.70 || cited) return "quote_or_citation_cluster";
    if(a.talkCue && b.talkCue && a.city && a.city===b.city) return "talk_location_cluster";
  }
  if (collaboration && a.production && b.production) {
    // For an as-yet untitled production, require two reports of a shoot in one unambiguous year.
    const sameSchedule = !a.canonicalFilm && !b.canonicalFilm && a.unnamedProject && b.unnamedProject &&
      a.schedule && b.schedule &&
      a.years.length === 1 && b.years.length === 1 && a.years[0] === b.years[0];
    return sameFilm || sameSchedule ? "project_collab_cluster" : null;
  }
  return "";
}
function sameStory(a, b) {
  const quotedTitleTokens = (q) => q.split(" ").filter((w) => w.length > 3);
  const sharedQuotedFilm = a.q.some((q) => quotedTitleTokens(q).some((w) => b.words.includes(w) || [...b.ents].some((e) => e.split(" ").includes(w)))) ||
    b.q.some((q) => quotedTitleTokens(q).some((w) => a.words.includes(w) || [...a.ents].some((e) => e.split(" ").includes(w))));
  const sharedFilm = a.q.some((q) => b.q.includes(q) || b.ents.has(q)) || b.q.some((q) => a.ents.has(q)) || sharedQuotedFilm;
  const quotedTitles = new Set([...a.q, ...b.q]);
  const quoteWords = new Set([...a.q, ...b.q].flatMap((q) => q.split(" ")));
  const isAwardEntity = (value) => {
    const name = normalizeEntityName(value);
    return AWARD_BODIES.some(([, aliases]) => aliases.some((alias) => alias && (name.includes(alias) || alias.includes(name))));
  };
  const sharedPeople = [...a.personIds].some((id) => b.personIds.has(id)) ||
    [...a.ents].some((e) => b.ents.has(e) && !ENTITY_STOP.has(e) && !quoteWords.has(e) && !quotedTitles.has(e) && ![...quotedTitles].some((q) => q.includes(e) || e.includes(q)) && !isAwardEntity(e));
  if (a.awardBodies.size || b.awardBodies.size) {
    if (!a.awardBodies.size && !b.awardBodies.size) return false;
    if (a.awardBodies.size && b.awardBodies.size && ![...a.awardBodies].some((id) => b.awardBodies.has(id))) return false;
    if (a.awardYear && b.awardYear && a.awardYear !== b.awardYear) return false;
    if (!a.awardSubtype || a.awardSubtype !== b.awardSubtype) return false;
    if (!sharedPeople && !sharedFilm) return false;
    if (!a.ev.size || !b.ev.size || ![...a.ev].some((event) => b.ev.has(event))) return false;
    return true;
  }
  if (a.gear || b.gear) return !!a.gear && a.gear === b.gear;

  if (a.title && normalizeEntityName(a.title) === normalizeEntityName(b.title)) return true;
  if (!a.words.length || !b.words.length) return false;
  const { shared, jaccard } = overlap(a.words, b.words);
  const sharedQuote = a.q.some((q) => b.q.includes(q));
  const sharedEntity = [...a.ents].some((e) => b.ents.has(e));
  const sharedPerson = [...a.ents].some((e) => b.ents.has(e) && !isAwardEntity(e) &&
    !/(cinematographers?|camera directors?|jury|judges?)/i.test(e));
  const sharedEvent = [...a.ev].some((e) => b.ev.has(e));
  const sharedAwardsBody = [...a.awardBodies].some((e) => b.awardBodies.has(e));
  const coverage = Math.min(a.words.length, b.words.length) ? shared.length / Math.min(a.words.length, b.words.length) : 0;
  const incompatibleEvents = a.ev.size && b.ev.size && !sharedEvent;
  if (incompatibleEvents) return false;
  // If both headlines name an award body, never merge coverage of different ceremonies.
  if (a.awardBodies.size && b.awardBodies.size && !sharedAwardsBody) return false;
  // Obituaries may use different verbs ("dead" / "dies") but must share several specific title words.
  if (a.ev.has("death") && b.ev.has("death")) return shared.length >= 4 && coverage >= 0.55;
  // Different festivals’ nominations for the same film are distinct events; require the same award body.
  if (a.ev.has("nomination") && b.ev.has("nomination")) return sharedAwardsBody && sharedEntity && shared.length >= 3;
  // Cross-language award-selection reports: same named person + the same selection event.
  // A named but different award body was rejected above; a single headline may omit the award's name.
  if (a.ev.has("award-selection") && b.ev.has("award-selection")) return sharedPerson && shared.length >= 3;

  if (a.ev.has("review") || b.ev.has("review")) return jaccard >= 0.86 && shared.length >= 4;
  // Strong paraphrases of a report about the same event.
  if (sharedEvent && jaccard >= 0.62 && shared.length >= 4) return true;
  // Same named person + same event + a shared specific detail or quoted title.
  if (sharedEvent && sharedEntity && (shared.length >= 3 || (sharedQuote && shared.length >= 2))) return true;
  // Near-identical titles with no explicit event verb.
  if (!sharedEvent && !a.ev.size && !b.ev.size && jaccard >= 0.82 && shared.length >= 4) return true;
  // CJK headlines have no spaces: compare character bigrams, but require a very close match.
  if (a.cj.size >= 6 && b.cj.size >= 6) {
    const c = [...a.cj].filter((g) => b.cj.has(g)).length;
    const jac = c / (a.cj.size + b.cj.size - c);
    if (jac >= 0.72) return true;
  }
  return false;
}

// Channel descriptions and citations repeat across different uploads. Keep
// same-title reposts and alternate links to one upload eligible for deduplication.
export function distinctChannelVideos(a, b) {
  if (a?.m !== "v" || b?.m !== "v" || (a.s || a.d) !== (b.s || b.d)) return false;
  const first = canonicalVideoKey(a.vidUrl || a.u), second = canonicalVideoKey(b.vidUrl || b.u);
  return !!first && !!second && first !== second && first.split(":")[0] === second.split(":")[0]
    && normalizeEntityName(a.t) !== normalizeEntityName(b.t);
}

// Archive and index passes also compare pairs via lexical rules. Never let those
// paths re-join a pair vetoed here. Cache signatures only for the current pass.
export function createClusterGuard() {
  const cache = new WeakMap();
  function get(x) {
    if (!cache.has(x)) cache.set(x, signature(x));
    return cache.get(x);
  }
  return (a, b, { lexical = false } = {}) => {
    if (distinctChannelVideos(a, b)) return true;
    const x = get(a), y = get(b);
    const sameDop = x.canonicalDoP && x.canonicalDoP === y.canonicalDoP;
    const collaboration = sameDop && x.canonicalDirector && x.canonicalDirector === y.canonicalDirector;
    if (!collaboration && !x.craftFeature && !y.craftFeature) return false;
    if (contentMatch(x, y) !== null) return false;
    if (!lexical || collaboration || x.ev.has("review") !== y.ev.has("review") ||
        (x.installment && y.installment && x.installment !== y.installment)) return true;
    // The archive also has independent evidence from sameSourceDup/crossOutletDup.
    // Keep an outlet's own alternate editions (including aggregator links).
    const outlet = s => normalizeEntityName(s).replace(/ (?:s )?(?:filmmaker toolkit|podcast|notebook)$/, "");
    const publisher = outlet(a.s);
    if (publisher && publisher === outlet(b.s) &&
        (a.m !== b.m || a.v === "gnews" || b.v === "gnews") &&
        !(x.canonicalFilm && y.canonicalFilm && x.canonicalFilm !== y.canonicalFilm)) return false;
    return !!(sameDop && (x.canonicalFilm || y.canonicalFilm)) || (x.craftFeature && y.craftFeature) ||
      !!(x.canonicalFilm && y.canonicalFilm) || x.ev.has("interview") || y.ev.has("interview");
  };
}

export function clearCluster(x) {
  delete x.cl; delete x.cr; delete x.clv; delete x.relatedCoverage;
  if (x.filterTrace?.clusterKey || x.filterTrace?.clusterReason) {
    const trace = { ...x.filterTrace };
    delete trace.clusterKey; delete trace.clusterReason;
    if (["merged", "cluster-representative"].includes(trace.action)) trace.action = "accept";
    x.filterTrace = trace;
  }
}

// rank(x): lower is better (source tier); used to pick the original/most authoritative story for a cluster.
export function clusterStories(list, nowMs = Date.now(), hours = 72, rank = () => 3) {
  for (const x of list) clearCluster(x);
  const when = (x) => {
    const p = Date.parse(x.p || ""), a = Date.parse(x.at || "");
    return Number.isFinite(p) && Number.isFinite(a) ? Math.min(p, a) : Number.isFinite(p) ? p : Number.isFinite(a) ? a : 0;
  };
  const pool = list.filter((x) => !x.old && !x.hid && !x.synd && nowMs - when(x) >= 0 && nowMs - when(x) < 14 * 864e5);
  if (pool.length < 2) return 0;
  const S = pool.map(signature);
  const nb = pool.map(() => []);
  const edgeReasons = new Map();
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    const a = S[i], b = S[j];
    const sameSource = (pool[i].s || pool[i].d) === (pool[j].s || pool[j].d);
    const contentReason = contentMatch(a,b);
    if (contentReason === null) continue;
    const awardPair = a.awardBodies.size || b.awardBodies.size;
    const gearPair = !!(a.gear || b.gear);
    const interviewPair = a.ev.has("interview") && b.ev.has("interview") && a.media !== b.media;
    const windowMs = awardPair ? 14 * 864e5 : gearPair ? 72 * 36e5 : interviewPair ? 7 * 864e5 : contentReason ? 72 * 36e5 : hours * 36e5;
    if (!withinWindow(pool[i], pool[j], windowMs)) continue;
    if ((!contentReason && !sameStory(a, b)) || distinctChannelVideos(pool[i], pool[j])) continue;
    // Same publisher/platform can still publish the same item twice (e.g. a podcast RSS and its YouTube upload).
    // Only allow those pairs when the headlines are exact or almost exact.
    if (sameSource && !contentReason && normalizeEntityName(a.title) !== normalizeEntityName(b.title) && overlap(a.words, b.words).jaccard < 0.88) continue;
    nb[i].push(j);
    nb[j].push(i);
    edgeReasons.set([Math.min(i,j),Math.max(i,j)].join(":"), contentReason || "event-signature");
  }
  const taken = new Set();
  let n = 0;
  for (const i of pool.map((_, i) => i).sort((a, b) => nb[b].length - nb[a].length)) {
    if (taken.has(i) || !nb[i].length) continue;
    // Complete-link grouping: every member must match every other member, preventing a broad headline
    // from bridging two separate events merely because it matches both individually.
    const mem = [i];
    const candidates = nb[i].filter((j) => !taken.has(j)).sort((a, b) => nb[b].length - nb[a].length);
    for (const j of candidates) if (mem.every((k) => nb[k].includes(j))) mem.push(j);
    if (mem.length < 2) continue;
    mem.forEach((j) => taken.add(j));
    const direct = (x) => (x.v === "bing" || x.v === "gnews" ? 1 : 0);
    const links = new Map(mem.map((j) => [pool[j], nb[j].length]));
    // The lead is the original report: the member the others link to (outbound links) or cite by name ("told
    // Variety"), not a republisher, then the better source tier, a direct link, the earliest story (11 Dec 2026: the
    // newest member used to win ties, so a Polish rewrite led the Variety cluster), then the best-connected one
    const M = mem.map((j) => pool[j]), SIG = new Map(mem.map((j) => [pool[j], S[j]]));
    const credit = (x) => { const sx = SIG.get(x); let c = 0; for (const o of M) if (o !== x) { const so = SIG.get(o); if (sx.url && so.outboundUrls.includes(sx.url)) c += 3; if (so.citedOutlets.includes(outletKey(sx.source))) c += 2; } return c; };
    const republisher = (x) => /(?:yahoo\.com|wtye\.com|udn\.com|msn\.com|flipboard\.com|newsbreak\.com)/i.test(x.u || "");
    const cred = new Map(M.map((x) => [x, credit(x)]));
    // [gather] Prefer the original English-language report over a translated/local-language rewrite when
    // no stronger provenance signal identifies the source. x.l is the source/feed language;
    // x.tr is the detected language recorded by the translation pass.
    const languagePenalty = (x) => {
      const lang = String(x.l || x.tr || "").toLowerCase();
      if (/^en(?:[-_]|$)/.test(lang)) return 0;
      if (lang) return 1;
      // Legacy records may not have l/tr. Do not guess Latin-script languages; only detect
      // scripts that cannot be English, leaving unknown records neutral.
      return /[\\u0400-\\u04FF\\u0600-\\u06FF\\u0E00-\\u0E7F\\u3040-\\u30FF\\u3400-\\u9FFF\\uAC00-\\uD7AF]/.test(String(x.t || "")) ? 1 : 0;
    };
    const linkedPlayer = (x) => SIG.get(x).episode && M.some(y => SIG.get(y).url === SIG.get(x).episode) ? 1 : 0;
    const rep = M.slice().sort((a, b) =>
      linkedPlayer(b) - linkedPlayer(a) ||
      cred.get(b) - cred.get(a) ||
      languagePenalty(a) - languagePenalty(b) ||
      Number(republisher(a)) - Number(republisher(b)) ||
      rank(a) - rank(b) ||
      direct(a) - direct(b) ||
      when(a) - when(b) ||
      links.get(b) - links.get(a) ||
      (b.i ? 1 : 0) - (a.i ? 1 : 0) ||
      (b.sc || 0) - (a.sc || 0))[0];
    const cid = "c" + rep.id;
    const clusterReason = mem.slice(1).map(j=>edgeReasons.get([Math.min(mem[0],j),Math.max(mem[0],j)].join(":"))).find(Boolean) || "event-signature";
    rep.relatedCoverage = mem.filter((j) => pool[j] !== rep).map((j) => ({
      url: pool[j].u || "", title: pool[j].t || "", source: pool[j].s || "",
      format: pool[j].m === "v" ? "video" : pool[j].m === "a" ? "audio" : "article",
      media: pool[j].m || "t", audio: pool[j].au || ""
    })).filter((x) => x.url);
    for (const j of mem) {
      pool[j].cl = cid; pool[j].clv = 2;
      pool[j].filterTrace = { ...(pool[j].filterTrace || {}), lane: pool[j].lane || pool[j].filterTrace?.lane || "main_craft", action: pool[j] === rep ? "cluster-representative" : "merged", clusterKey: cid, clusterReason };
    }
    rep.cr = 1;
    n++;
  }
  return n;
}
