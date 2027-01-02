// Film News editorial gate (26 Dec 2026). Decides whether a film-press story belongs in the Gazette.
// Films remain the priority; notable scripted TV series and TV-movie/limited-series award coverage are also eligible.
// Industry News is a distinct subject for screen-sector policy, markets, company strategy and major leadership changes.
// Reality, talk/game shows, recaps, celebrity gossip, shopping and generic corporate/stock news remain excluded.
// Reads the headline (and its English translation), with the stored description/lead as support only.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SPORT_RE, SPORT_CJK, SCREEN_WORK, SPORT_DOM, sportNews } from "./sport.mjs";
import { PILLARS, screenTrade } from "../../js/filmpillars.js";
import { seriesIndex, seriesOf, context as tvContext, award as tvAwardHead } from "../../js/tvcore.js";
import { isBlockedTabloidDomain, isClickbaitFluffTitle, isSouthAsiaCommercialFluff } from "./editorial-gate.mjs";

// Celebrity gossip outlets: no Film News value whatever the headline names (13 Dec 2026: Celebitchy)
const GOSSIP_DOM = /(^|\.)(celebitchy\.com|tmz\.com|pagesix\.com|perezhilton\.com|justjared\.com|hollywoodlife\.com|radaronline\.com|okmagazine\.com|intouchweekly\.com|lifeandstylemag\.com|starcasm\.net|thesun\.co\.uk|dailymail\.co\.uk|the-sun\.com|celebuzz\.com|socialitelife\.com|dlisted\.com|laineygossip\.com|crazydaysandnights\.net|blind ?gossip\.com)$/i;

export const FILM_NEWS_V = 10; // 9 (27 Dec 2026): the followed series come from data (config/tv-series.json, data/tv.json), not from a list in the code; 8 (26 Dec 2026): Industry News + curated scripted-TV/TV-awards coverage

// What filmGate returns for a kept story is its subject; RELEVANCE are the finer reasons of filmNewsCheck (detail)
export const KEEP_CODES = PILLARS;
export const RELEVANCE_CODES = ["film_production", "filmmaker_news", "cinematographer_news", "industry_business", "festival_award", "film_culture", "film_criticism", "film_general"];
export const REJECT_CODES = ["reject_acquisitions", "reject_box_office", "reject_industry_biz", "reject_listicle", "reject_gossip", "reject_tv_commerce", "reject_pop_promo", "reject_local_press", "reject_casting", "outside_pillars"];
export const DROP_CODES = [...REJECT_CODES, "not_article", "irrelevant_personal", "irrelevant_gossip", "irrelevant_tv_entertainment", "irrelevant_music", "irrelevant_streaming_guide", "irrelevant_promotion", "irrelevant_prediction", "irrelevant_sport", "irrelevant_games", "irrelevant_politics", "irrelevant_database", "insufficient_film_context", "tabloid_personal_life"];

// ---------- celebrity personal life (12 Dec 2026) ----------
// Weddings, pregnancies, babies, birthdays, dating and divorce of celebrities: dropped in both streams before any
// positive signal, so "cinematographer" in "Actor ♥ Cinematographer couple born..'Premarital pregnancy' …" cannot keep
// it. Strong signals always drop; a relationship noun alone ("her cinematographer husband", "♥", "couple") drops only
// without craft context (a married director / DoP team on shooting their film stays).
const TABLOID_STRONG = /\b(premarital pregnancy|(?:is|she's|reveals?|announces?|confirms?|expecting|pregnant) (?:her |their )?(?:pregnancy|pregnant)|pregnant with (?:her|their|baby|first|second|twins?)|baby bump|belated wedding|wedding (?:ceremony|photos?|pictures?|march|day|vows)|register(?:ed|ing)? (?:their )?marriage|marriage registration|first birthday(?: party)?|doljanchi|dol party|get(?:s|ting)? married|got married|ties the knot|tied the knot|(?:secretly|quietly) married|welcomes? (?:a |their |her |his |first )?(?:baby|son|daughter|child|twins)|gives? birth|gave birth|dating rumou?rs?|spotted dating|(?:confirms?|admits?) (?:they are |they're |she is |he is )?dating|files? for divorce|(?:announce[sd]?|confirm(?:s|ed)?) (?:their |her |his )?divorce from|finali[sz]es? (?:their |her |his )?divorce|divorce rumou?rs?|engaged to|engagement (?:announced|ring)|honeymoon)\b|혼전임신|결혼식|혼인신고|돌잔치|열애|이혼|웨딩마치|득남|득녀|출산|婚禮|懷孕|怀孕|離婚|离婚|熱戀|热恋|結婚式|入籍|出産/i;
const TABLOID_WEAK = /\b(?:cinematographer|dop|director of photography|cameraman) (?:husband|wife|boyfriend|girlfriend|fianc[eé]e?|partner|spouse)\b|\b(?:husband|wife|boyfriend|girlfriend|fianc[eé]e?),? (?:a |an )?(?:cinematographer|director of photography)\b|(?:♥|❤|💕|💑|♡)|\bcouple born\b|\bcelebrity couple\b|부부/i;
const TABLOID_CRAFT = /\b(shoot(?:ing|s)?|shot|lighting|lit\b|camera\w*|lens\w*|frames?|framing|cinematography (?:of|for|in)|on (?:making|filming|shooting)|interview|talks?|discuss\w*|conversation|behind the scenes|bts|masterclass|documentary|film(?:ing)? (?:in|on|of))\b/i;
/** A celebrity's personal life: {code, why} or null (title and, where present, the original-language title) */
export function tabloidPersonal(...titles) {
  const t = titles.filter(Boolean).join(" | ");
  if (!t) return null;
  const s = TABLOID_STRONG.exec(t);
  if (s) return { code: "tabloid_personal_life", why: "celebrity personal life: " + s[0] };
  const w = TABLOID_WEAK.exec(t);
  if (w && !TABLOID_CRAFT.test(t)) return { code: "tabloid_personal_life", why: "celebrity relationship: " + w[0] };
  return null;
}

const re = (s, f = "i") => new RegExp(s, f);

// ---------- context ----------
const FILM_WORD = /\b(films?|movies?|cinema\w*|motion pictures?|feature films?|(?:debut|first|second|third|new|next|latest|sophomore) features?|documentar\w*|docu-?drama|biopics?|filmmak\w*|screenplays?|screenwrit\w*|box office|theatrical\w*|hollywood|bollywood|tollywood|nollywood|short films?|animated features?|indie pic|pic\b|arthouse|cineast\w*|cinephil\w*)\b|電影|映画|영화|película|cinéma|фильм/i;
// Studios and specialist distributors; "Universal Music", "Paramount+" are not film studios
const STUDIO = /\b(A24|Neon(?! (?:sign|light))|Mubi|Searchlight|Focus Features|Blumhouse|Lionsgate|Warner Bros\.?(?! (?:TV|Television|Discovery Global))|Universal(?! (?:Music|Records|Parks|Orlando|Studios Hollywood|Basic Income))|Paramount(?!\+| Plus| Global)|Sony Pictures|TriStar|Columbia Pictures|Amazon MGM|MGM(?!\+)|Pixar|Lucasfilm|DreamWorks|Legendary|Annapurna|Magnolia|IFC Films|Janus|Kino Lorber|Sideshow|Utopia|Bleecker Street|Roadside Attractions|Oscilloscope|Film4|BBC Film|Pathé|Gaumont|StudioCanal|Wild Bunch|MK2|Toho|Shochiku|Toei|CJ ENM|Showbox|NEW|Lotte Entertainment|Fathom|Picturehouse)\b/;
const GENRE = /\b(drama|thriller|comedy|horror|romcom|rom-com|sci-fi|science fiction|western|romance|satire|musical|animated|animation|action pic|heist|noir|coming-of-age|period piece|epic|indie|feature|sequel|prequel|remake|reboot|spinoff|spin-off|franchise)\b/i;
const TV_WORD = /\b(?:tv\s+(?:series|show|movie|film|season|episode|drama|production|original)|television\s+(?:series|show|movie|film|season|episode|drama|production)|tv movie|television movie|television film|made-for-tv (?:film|movie)|showrunners?|series review|series adaptation|sitcom|telenovela|docuseries|reality show|soap opera|broadcaster|ratings|(?<![a-z] )nielsen|upfronts?|carriage|licen[cs]e fee|late[- ]night|talk show|pilot(?: episode| order| season)|miniseries|limited series|scripted series|streaming series|animated series|anime series|drama series|comedy series|network series|series order|series production|series finale|series premiere|series renewal|series renewed|series canceled|series cancelled|series greenlit|series cast|(?:first|second|third|fourth|fifth|\d+(?:st|nd|rd|th)?) season|season\s+\d+|episode(?:s)?\s+\d+|for the series|series of episodes|(?:hbo|max|itv|cbs|nbc|abc|fox|starz|hulu|peacock|paramount\+|disney\+|apple tv\+?|bbc iplayer|prime video|netflix)\s+(?:series|show|season|episode|original))\b|\b(?:bbc|itv) (?:chair|boss|director-general)\b/i;
const TV_PLATFORM_CONTEXT = /\b(?:hbo|max|itv|cbs|nbc|abc|fox|starz|hulu|peacock|paramount\+|disney\+|apple tv\+?|bbc iplayer|prime video|netflix)\b[\s\S]{0,160}\b(?:series|show|season|episode|reboot|pilot|showrunner|docuseries)\b/i;
export function isTvStory(title = "", translated = "", description = "") {
  const cleanup = (value) => String(value || "")
    .replace(/\b(?:Australian )?Academy of Cinema and Television Arts\b/gi, " ");
  const headlines = [cleanup(title), cleanup(translated)].filter(Boolean).join(" | ");
  const desc = cleanup(description);
  const franchiseLabel = /\b(?:animated series|film series)\b/i.test(headlines);
  const theatricalFilm = /\b(?:the )?(?:film|movie|feature film)\b.{0,80}\b(?:hits? cinemas?|opens? in theaters?|theatrical release|film release)\b/i.test(desc);
  // A franchise article sometimes calls a feature film an animated "series".
  // Keep it only when the article itself explicitly confirms a theatrical release.
  const explicitTvDescription = /\b(?:tv|television)\s+(?:series|show|drama|production)\b|\b(?:series review|series adaptation|limited series|miniseries|docuseries|reality show)\b|\b(?:first|second|third|fourth|fifth|\d+(?:st|nd|rd|th)?)\s+season\b/i.test(desc);
  if (franchiseLabel && theatricalFilm && !explicitTvDescription) return false;
  const platformPilot = /\bpilot\b.{0,70}\b(?:hbo|max|itv|cbs|nbc|abc|fox|starz|hulu|peacock|paramount\+|disney\+|apple tv\+?|bbc iplayer|prime video|netflix)\b/i.test(headlines);
  // A TV platform must be tied to a TV-specific format in the headline or description.
  // Do not reject a film article merely because the description says a crew works in both film and television,
  // or calls a filmmaker the showrunner of an unrelated project.
  return TV_WORD.test(headlines) ||
    TV_PLATFORM_CONTEXT.test(headlines) ||
    explicitTvDescription ||
    TV_PLATFORM_CONTEXT.test(desc) ||
    platformPilot;
}
// A film title in quotes (title case) or in capitals ("THE LAND OF NOD Teaser", as Fangoria and ScreenAnarchy write)
const QUOTED_RE = /(?<![\p{L}\p{N}])[‘'“"]([^‘’'“”"]{2,70})[’'”"](?![\p{L}\p{N}])/gu;
const SPEECH_CODES = new Set(["irrelevant_gossip", "irrelevant_personal"]);
const SPEECH_BEFORE = /\b(?:says?|said|calls?|admits?|reveals?|tells?|insists?|warns?|claims?|jokes?|should|must|is|was|are|were|feels?|felt)\s*$|:\s*$/i;
export function quotedTitle(t) {
  for (const m of String(t).matchAll(QUOTED_RE)) {
    const q = m[1].trim(), ws = q.split(/\s+/).filter((w) => w.replace(/[^\p{L}\p{N}]/gu, "").length >= 4);
    if (/^[\p{Lu}\p{N}]/u.test(q) && ws.every((w) => /^[\p{Lu}\p{N}(]/u.test(w))) return true;
  }
  return /「[^」]{2,40}」|『[^』]{2,40}』|《[^》]{2,40}》|“[^”]{2,40}”/.test(t);
}
const CAPS_ACRONYM = /^(?:BBC|ITV|HBO|CBS|NBC|ABC|AMC|TV|USA|UK|US|EU|AI|VFX|DP|DOP|ASC|BSC|BAFTA|SAG|AFTRA|WGA|DGA|IATSE|LA|NYC|CEO|EXCLUSIVE|FIRST|LOOK|NEW|VIDEO|WATCH|LIVE|THR|IMAX|4K|HDR|II|III|IV|NFT|GTA|DLC|RTL)$/;
function capsTitle(t) {
  for (const m of String(t).matchAll(/\b([A-Z][A-Z0-9'’&:.()-]{1,}(?:\s+[A-Z0-9][A-Z0-9'’&:.()-]*){1,6})/g)) {
    const ws = m[1].split(/\s+/).filter((w) => !CAPS_ACRONYM.test(w.replace(/[^A-Z0-9]/g, "")));
    const all = m[1].split(/\s+/);
    if ((ws.length >= 2 && ws.filter((w) => w.replace(/[^A-Z]/g, "").length >= 3).length >= 1) || (all.length >= 3 && ws.some((w) => w.replace(/[^A-Z]/g, "").length >= 4))) return true;
  }
  return false;
}

// ---------- hard exclusions (headline) ----------
// Each: [code, pattern, narrow exception or null]. The exception is about the same subject (film music for music,
// a screen adaptation for games), never a general film word or the outlet.
const FILM_MUSIC = /\b(scores?|soundtracks?|composers?|original songs?|film music|movie music|concert films?|music documentar\w*|biopics?|musical (?:film|adaptation|drama)|needle ?drops?|music supervisors?)\b/i;
const ADAPTATION = /\b(adaptations?|adapts?|adapting|live-action|movie|film|feature|tv series adaptation|series adaptation|to direct|director)\b/i;
const SCREEN_POLICY = /\b(films?|movies?|cinemas?|hollywood|production (?:incentives?|tax|hub|infrastructure)|tax (?:credits?|incentives?|rebates?)|incentives?|film commissions?|festivals?|studios?|documentar\w*|screen (?:industry|sector)|filmmakers?|censorship|ban(?:s|ned)? (?:the )?(?:film|movie))\b/i;
const EXCLUDE = [
  ["irrelevant_promotion", /\b(gift bags?|swag bag|sweepstakes|giveaway|lottery|official rules|merch(?:andise)?(?: shop| drop)?|shop now|pre-?order now|promo code|coupon|discount|\d+% off|on sale now|deals? of the (?:day|week)|black friday|cyber monday|sponsored|advertorial|unveils exclusive gift|limited-edition (?:sneakers?|collection)|collab(?:oration)? collection|capsule collection)\b|\bmerch\b|\bmerch shop\b/i, null],
  // A speculative question about a celebrity ("Did X get a nom because…?")
  ["irrelevant_gossip", /^did (?:the )?[\p{Lu}‘'“].{5,120}\?$/u, null],
  // Product and software updates belong to the gear and tech coverage, not Film News
  ["irrelevant_promotion", /\b(?:mirrorless|cinema|digital|video|film|action) cameras?\b.{0,80}\b(?:on sale|sale for|price|priced at|discount|deal|save \$|\d+% off)\b|\b(?:camera|lens|monitor|recorder|gimbal|tripod|lighting kit)\b.{0,70}\b(?:on sale|sale for|price|priced at|discount|deal|save \$|\d+% off)\b/i, null],
  ["irrelevant_promotion", /\b(?:releases? version \d|version \d+(?:\.\d+)+|firmware|app update|winter release|software update|new update brings|point of sale|monitor setup|upgrades|support updates|(?:film|instant|digital|disposable|point-and-shoot) cameras? (?:prices?|sales|deals?)|for (?:hobby|amateur) photographers|photography (?:gear|tips)|obsbot|dji|gopro|insta360|ptz|webcams?|gimbals?|tripods?|headphones|earbuds|laptops?|smartphones?|essential gear|gear guide|buyer['’]?s guide|gift guide)\b/i, null],
  ["irrelevant_personal", /\b(dating|boyfriend|girlfriend|divorc\w*|break-?up|split(?:s)? from|engaged|engagement ring|honeymoon|pregnan\w*|baby bump|gives birth|welcomes? (?:a )?(?:baby|son|daughter)|nsfw|topless|nude|sex life|net worth|plastic surgery|weight loss|rehab|arrested|charged with|sexual assault|allegations?|lawsuit against (?:his|her)|restraining order|custody|feud|kardashians?|jenner|hospitali[sz]ed|diagnos\w*|surgery|cancer battle|health update|paparazzi|birthday post|morning ritual|exes|ex-wife|ex-husband|teen son|teen daughter|late (?:dad|mom|father|mother)|family photos?|steals the spotlight|luckiest guy|calls (?:himself|herself)|shack up|spotted|personal life|life update|crush(?:es)?|celebrity crushes|sexual fantas\w*|sex(?:ual)? (?:life|fantasy|fantasies)|hormones|menopause|drank (?:him|her|them|me) under the table)\b/i, null],
  ["irrelevant_gossip", /\b(slams|claps back|fires back|blasts|reacts? to|responds? to (?:backlash|criticism|rumou?rs|trolls|haters)|trolls?|viral|sparks? (?:outrage|debate|backlash)|disgusted|blowhard|apologetic|apologi[sz]es? (?:for|to)|rumou?rs?|fan theor\w*|heartfelt tribute|pens tribute|rare public appearance|fights back tears|tears up|jokes? (?:about|her|his|their|that|she|he|they)\b|social networks|weighs in|won'?t attend|will not attend|to skip|skips? .{0,30}premiere|not 100% sure|possible .{0,40}appearance|says (?:americans|people|fans|everyone|the world) (?:must|should|need)|should ["“]?move|get a second job|(?:americans|people|fans|everyone) should|financially struggling|admits? (?:she|he|they) (?:was|were|felt|had)|jealous|woke idiot|calls .{0,40}idiot|thinks .{0,40}worried|show secrets|nobu menu|first look at the ballroom|printable ballot|what to know about|everything we know|spoken openly about|about their faith|triggered police|attends? .{0,40}premiere|playing .{0,30}to relax|fans (?:baffled|react|slam|furious)|baffled|had everyone talking|hilarious|instagram|tiktok|social media post|selfie|thirst trap|stan twitter|hot take)\b/i, null],
  ["irrelevant_promotion", /\b(red carpet|premiere (?:photos?|gallery|looks?)|photo gallery|best dressed|worst dressed|dress(?:es)?|gowns?|outfits|wears|wore|borrows? (?:a )?dress|glam (?:look|squad)|(?<![-\w])fashion|inspired .{0,30}collection|livestream|live stream|beauty look|makeup look|hairstyle|manicure|jewel(?:ry|lery)|met gala|lady gaga ['‘’]?bad romance['‘’]? look|revives? iconic .{0,30} look|cast in .{0,20}photos?:|photos?: )\b/i, /\b(costume design\w*|costume designers?|production design\w*|first[- ]look|teaser|trailer|documentar\w*)\b/i],
  ["irrelevant_prediction", /\b(predictions?|predict\w*|odds|frontrunners?|front-runners?|who will win|will win|should win|could win|power rankings?|leaderboard|tracker|bellwether|snub predictions|buzzometer)\b/i, null],
  ["irrelevant_streaming_guide", /\b(to (?:stream|watch|binge) (?:this|tonight|now|right now|at home|this weekend)\b|(?:films|movies|shows|titles|series) to (?:watch|stream|catch|see)\b|movie nights?|(?:gift|party|date night) ideas|ideas for your|streaming for free|is (?:now )?streaming|now streaming|underrated|overrated|nobody talks about|you might have missed|hidden gems?|where to (?:stream|watch)|how to watch|streaming guide|what to watch|new (?:on|to) (?:netflix|prime|hulu|max|disney\+|apple tv|peacock|streaming)|leaving (?:netflix|prime|max|hulu)|coming to (?:netflix|prime|max|hulu|disney\+)|cast (?:&|and) characters|cast guide|who['’]?s who|true story(?:\b|:)|ending explained|explained:|(?:every|all) .{0,40} ranked|\branked\b|movies like|shows like|films like|(?:the )?\d+ (?:best|greatest|worst|scariest|funniest)(?!\s+(?:drama |comedy |supporting |lead )?(?:actor|actress|director|picture|film nominee))|^\d{1,3} (?:former|forgotten|famous|iconic|actors|actresses|stars|celebrities|child stars|teen idols|things|times|reasons|facts|secrets|times)\b|(?:best|worst|greatest|scariest|funniest|top) (?:[\w-]+ ){0,2}(?:movies|films|shows|series|episodes|performances)(?: of| to| on| ever| right now|$)|top \d+ (?:films|movies|shows)|great .{0,30} films\b|must-see|must-watch|watchlist|binge)\b/i, /^(?!.*\b(?:how|where|what) to (?:watch|stream))(?=.*\b(?:emmys?|emmy awards?|bafta|golden globes?|critics[’']? choice|sag awards?|actor awards|peabody|dga awards?|asc awards?)\b)(?=.*\b(?:winners?|wins?|nominees?|nominations?|takes)\b)/i],
  // Unscripted shows by name: tested on the whole headline, quotes included ('American Idol', 'The Traitors')
  ["irrelevant_tv_entertainment", /\b(snl|saturday night live|dwts|dancing with the stars|the bachelor(?:ette)?|love island|love is blind|90 day fianc[eé]|real housewives|top gear|survivor \d+|big brother|american idol|the voice|the traitors|drag ?race|ru ?paul|dragcon|beast games|mrbeast)\b/i, null, true],
  ["irrelevant_tv_entertainment", /\b(talk show|late[- ]night|the view|tonight show|jimmy (?:fallon|kimmel)|reality (?:tv|show|star|series|competition)|unscripted|soap opera|game shows?|jeopardy|wheel of fortune|baking show|good morning america|the challenge|selling sunset|shark tank|news anchor|(?:tv|news|breakfast|bbc|itv|radio) presenter|radio host|tv host|talk show host|taskmaster|contestants?|elimination|dating show|talent (?:show|competition)|cooking (?:show|competition)|travel series|variety show|reunion special|comedy special|stand-?up special|special debuts|nbc ?100|anniversary (?:special|celebration|show)|ratings|viewership|viewing numbers|strong showing|most popular actor|online vote|fan vote|best podcast|podcast nominees|podcast nominations)\b/i, null],
  // Cast reunions on TV specials; a film's reunion screening, a cinematheque event or a new film together stays
  ["irrelevant_tv_entertainment", /\b(cast reunit\w*|reunites? (?:on ?stage|onstage|at|with|for (?:first time|.{0,30}anniversary))|reunion\b)/i, /\b(films?|movies?|cinematheque|cin[eé]math[eè]que|double feature|screening|director|to reunite (?:for|on) (?!stage)|reunite for (?:a |the |new |his |her |their )?(?:film|movie|pic|drama|thriller|comedy|feature|project))\b/i],
  ["irrelevant_music", /\b(grammys?|albums?|new single|singles? chart|songwriters?(?! (?:and|&) composers?)|rappers?|singers?|pop stars?|popstars?|boy band|girl group|band(?:'s)? (?:tour|reunion|album)|tour dates|world tour|arena tour|headlining tour|on tour|concerts?(?! films?)|setlist|billboard (?:hot|200|chart)|music charts?|chart-topping|spotify|record labels?|records deal|music group|music publish\w*|music catalogs?|vinyl|mixtape|k-?pop|j-?pop|music video|music festival|eurovision|hip-hop|rap (?:beef|feud)|dj set)\b/i, FILM_MUSIC],
  // Sport (13 Dec 2026, sport.mjs): leagues, clubs, matches, transfers, other sports; a screen work about sport stays
  ["irrelevant_sport", SPORT_RE, SCREEN_WORK],
  ["irrelevant_sport", SPORT_CJK, SCREEN_WORK],
  // Stage, food and drink, merchandise, software releases (13 Dec 2026 audit: "‘Galileo’ Broadway Review: … Rock
  // Musical", "Multi-Michelin-Starred Chef … Makes West Coast Debut", "Sandworm & IMAX Projector Popcorn Box is now on
  // sale!", "INSYDIUM releases NeXus 2026.1 for Cinema 4D and Blender")
  ["irrelevant_promotion", /\b(?:broadway|off-broadway|west end)\b.{0,50}\b(?:review|musical|play|revival|previews|opening night|tonys?|tony awards?)\b|\b(?:review|musical|play|revival)\b.{0,50}\b(?:broadway|off-broadway|west end)\b|\btony(?:-| award-)winning (?:musical|play|revival)\b|\b(?:stage (?:musical|play|production|version)|rock musical|musical review|theat(?:er|re) review|cast album)\b/i, /\b(films?|movies?|screen adaptation|filmed|cinema|feature|documentar\w*|national theatre live|movie musical|film musical)\b/i],
  ["irrelevant_promotion", /\b(michelin|chefs?|restaurants?|menus?|cocktails?|recipes?|wineries|winemaker|dining|bakery|tasting menu)\b/i, /\b(films?|movies?|documentar\w*|cinema|director|festival|series)\b/i],
  ["irrelevant_promotion", /\b(popcorn (?:box|bucket|tin)|now on sale|on sale now|merch(?:andise)?|collectibles?|funko|lego set|toy line|action figures?|limited-edition (?:sneakers|watch|bottle)|pre-?orders? (?:open|now))\b/i, /\b(blu-?ray|4k uhd|criterion|box set|restoration|soundtrack|vinyl score)\b/i],
  ["irrelevant_promotion", /\bfor (?:cinema 4d|blender|after effects|premiere pro|davinci resolve|maya|houdini|nuke|unreal engine|final cut pro)\b|\b(?:releases?|launch(?:es)?|ships?) [\p{L}-]+ (?:v?\d+(?:\.\d+)+|20\d\d\.\d+)\b/iu, null],
  ["irrelevant_promotion", /\blaunch(?:es|ed)?\b.{0,70}\b(?:platform|plug-?in|app|software|tool|workflow)\b|\bclient\b.{0,40}\bnotes\b|\b(?:mirrorless|camera|lens kit).{0,40}\((?:used|refurbished)\)/i, null],
  // Celebrity fashion around ceremonies
  ["irrelevant_promotion", /\b(designer labels?|method dressing|to wear to|fashion (?:moments?|recap)|beauty (?:secrets|routine)|skincare)\b/i, /\b(costume design\w*|costume designers?)\b/i],
  // Talk shows by name and hosts' guests; a named unscripted show in quotes counts ("won’t go on ‘The View’")
  ["irrelevant_tv_entertainment", /(?:^|[\s‘'“"])(?:the view|view|day drinking|watch what happens live|wwhl|hot ones)[’'”"]?\s+(?:star|stars|co-?hosts?|cohosts?|host|guests?|appearance|panel)|\bgo on [‘'“"]the view\b|\bcohosts?\b|\bco-hosts?\b/i, null, true],
  // Music lawsuits over samples and songs
  ["irrelevant_music", /\b(?:sues?|sued|lawsuit|copyright suit)\b.{0,80}\b(?:sample|song|track|lyrics)\b|\b(?:universal music|sony music|warner music|music copyright|music royalt\w*|distrokid|music publishers?)\b/i, /\b(films?|movies?|soundtrack|score)\b/i],
  // Game titles and game events by name, quotes included
  ["irrelevant_games", /\b(gta ?(?:6|vi)|grand theft auto|bafta games?|game awards|as (?:the )?game|game sets|game'?s release)\b/i, /\b(adaptations?|live-action|movie adaptation|film adaptation|series adaptation)\b/i, true],
  ["irrelevant_games", /\b(best game|bafta games?|games? (?:awards|longlist|finalists)|video games?|gaming|gameplay|game awards|games awards|bafta games|dlc|playstation|xbox|nintendo|switch 2|esports|gta ?(?:6|vi)|remake of (?:the )?original game|patch notes|console|game studio|game developer|playable|early access)\b/i, ADAPTATION],
  ["irrelevant_politics", /\b(trump|biden|kamala harris|maga|republicans?|democrats?|congress(?:man|woman)?|senate|white house|elections?|gop|pardon\w*|gaza|israel|netanyahu|ukraine|putin|immigration|ice raids?|airport renaming|medicaid|tariffs?|parliament|prime minister)\b/i, SCREEN_POLICY],
];
// Database and gallery pages (cast lists, stills, posters, profiles), not news
export function dbPage(t, dom) {
  if (/(^|\.)hancinema\.net$/i.test(dom) && (/ - (?:Photo Gallery|Cast \(|Updates|🔄|🔢|Box Office|Videos? \(|Picture|Poster|Stills|Teaser(?: \d+)?|Trailer(?: \d+)?)\s*$|\((?:Korean|Chinese|Japanese) (?:Drama|Movie),|\((?:Drama|Movie), \d{4}|^\[Ratings\]|(?:Dramas?|Movies?) (?:Starting|Opening) Today|^\[New (?:Drama|Movie)\]|^[\p{Lu}][\p{L}.' -]+ \(([\p{L}.' -]+)\) - Picture/u.test(t))) return true;
  // Credit blocks and name lists lifted from magazine PDFs (ADG Perspective: "DIRECTOR: JAMES WATKINS PRODUCTION
  // COMPANY: …", "AMANDA SERINO ANDREW L. JONES & DOUG CHIANG")
  if (/^(?:DIRECTOR|PRODUCTION (?:DESIGNER|COMPANY)|DISTRIBUTION COMPANY|SET DECORATOR|ART DIRECTOR)S?\s*:/.test(t)) return true;
  if (!/\p{Ll}/u.test(t) && /^[\p{Lu}.' &-]+$/u.test(t.trim()) && /&/.test(t) && t.trim().split(/\s+/).length <= 10) return true;
  if (/(^|\.)hancinema\.net$/i.test(dom) && /^[^:]{2,60} - News$/.test(t)) return true; // a person's page
  if (/(^|\.)the-numbers\.com$/i.test(dom) && /^.{1,80} \(\d{4}\)$/.test(t)) return true;
  if (/\b(photo gallery|cast list|full cast|people directory|company profile|filmography)\b/i.test(t)) return true;
  if (/(^|\.)(cineuropa\.org|hancinema\.net)$/i.test(dom) && !/[:'‘’"“”?!•|–—]/.test(t) && /^(?:[\p{Lu}][\p{L}.'-]*\s?){1,4}(?:\[[A-Z]{2}\])?(?:\s?\([^)]{1,30}\))?$/u.test(t.trim()) && !/\d/.test(t)) return true;
  return false;
}

// ---------- obituaries ----------
const OBIT = /\b(dies|died|dead at|passes away|passed away|obituary|r\.?i\.?p\.?|in memoriam|remembering|laid to rest|funeral|memorial service)\b/i;
const SCREEN_PERSON = /\b(actor|actress|director|filmmaker|cinematographer|producer|screenwriter|writer-director|editor|production designer|costume designer|animator|film critic|critic|film|movie|cinema|hollywood|star of|oscar|documentar\w*)\b/i;
const NOT_SCREEN_PERSON = /\b(theat(?:er|re) actor|stage actor|presenter|host of|tv host|talk show host|news anchor|radio|broadcaster|journalist|singer|rapper|musician|guitarist|drummer|band|footballer|athlete|politician)\b/i;

// ---------- positive categories (headline; the description supports, see below) ----------
const FEST_AWARD = /\b(cannes|croisette|the lido|berlinale|berlin (?:film )?festival|venice (?:film )?festival|mostra|locarno|sundance|tiff|toronto (?:international )?film festival|telluride|rotterdam|iffr|karlovy vary|san sebasti[aá]n|busan|biff|tribeca|sxsw|new york film festival|nyff|london film festival|bfi london|annecy|afi (?:awards?|top 10|fest)|clermont-ferrand|idfa|hot docs|cph:dox|camerimage|thessaloniki|tallinn|sitges|fantastic fest|fantasia|beyond fest|palm springs|santa barbara (?:international )?film fest\w*|solothurn|hainan|far east film|udine|tokyo international film|golden horse|hong kong film awards?|asian film awards?|apsa|asia pacific screen|oscars?|academy awards?|bafta(?:s)?(?! games)|golden globes?|c[eé]sars?|goyas?|lumi[eè]re awards?|louis-delluc|european film awards?|efa|lux (?:audience )?award|independent spirit|spirit awards?|gotham awards?|bifa|critics?['’]?s? choice|critics (?:circle|association|awards)|cfca|nyfcc|lafca|nsfc|sag(?:-aftra)? (?:awards|actor awards)|actor awards|dga awards?|pga awards?|wga awards?|asc awards?|bsc awards?|ace eddie|annie awards?|ves awards?|visual effects society|eufcn|location awards?|saturn awards?|razzies?|filmfare|iifa|national film awards?|luna awards?|guldbagge|david di donatello|nastro|robert awards?|bodil|amanda|jussi|ariel|platino|grand bell|blue dragon|baeksang|kinema junpo|japan academy)\b/i;
const AWARD_WORD = /\b(nominations?|nominees?|nominated|shortlists?|longlists?|wins?|won|winners?|awards?|awarded|prizes?|honou?red|honou?rs|tribute|jury|line-?ups?|selections?|selected|competition|in competition|opening film|closing film|world premieres?|premieres? at|programme|program(?:me)? unveils|sidebar|strand)\b/i;
const BEST_CAT = /\b(best (?:picture|film|director|cinematography|screenplay|documentary|feature|international|animated|editing|score|production design|costume|visual effects|sound|first film|debut|television film|tv movie|limited series|miniseries|drama series|comedy series|television series|actress? in a (?:limited|drama|comedy) series|actor in a (?:limited|drama|comedy) series)|outstanding (?:drama|comedy|limited|anthology|television movie|tv movie|lead actor|lead actress)|palme d['’]or|golden (?:lion|bear|leopard|shell|frog)|silver (?:lion|bear))\b/i;
const BUSINESS = /\b(box office|grosses?|opening weekend|admissions|ticket sales|acquir\w*|acquisitions?|buys|bought|snaps up|picks up|swoop\w* on|boards|lands? .{0,40}(?:deal|distribution|rights|release|sales)|deals?|pacts?|signs|signed|rights|distribut\w*|sales (?:agent|company|rights|launch)|sells|financ\w*|funds?|funding|fund-?raising|backs|backed|invest\w*|incentives?|tax credits?|rebates?|budget|mergers?|merge|merger talks|takeover|bidding war|suitor|layoffs?|restructur\w*|re-?org\w*|reorgani\w*|promot(?:es|ed)|hires?|hired|appoint\w*|names .{0,40}(?:head|chief|president|ceo)|exits?|steps down|exec\w*|chief|president|ceo|partnership|joint venture|slate|first-look deal|overall deal|output deal|windows?|exhibit\w*|theat(?:er|re)s\b|cinemas?(?: chain)?|multiplex|imax|projection|projectionists?|premium large format|streamers?|svod|avod|licens\w*|co-?productions?|production (?:company|companies|hub|studio|services|infrastructure)|soundstages?|studio (?:space|complex)|partners?|partnering|firms?|sets? up (?:shop|at)|bets?|bet on|lawsuits?|class action|sues|sued|antitrust|worth|valuation|valued at|corporate value|revenue|earnings|profits?|stock|shares|ipo|ad sales|channels|organi[sz]ational|boss|economic (?:impact|output)|proposed .{0,25}act|guilds?|unions?|strikes?|wga|sag-aftra|iatse|dga|labou?r|workers|jobs|hearing|lawmakers|legislation|policy|regulat\w*|quota|market share|record year|record high|market|mipcom|efm|marche|afm|filmart|ventana sur)\b/i;
const SCREEN_INDUSTRY = /\b(imax|distribution|exhibition|digital capture|films?|movies?|cinemas?|pic|features?|titles?|studios?|productions?|producers?|distributors?|exhibitors?|theat(?:er|re)s\b|movie theat(?:er|re)|hollywood|streamers?|streaming platforms?|screen|series|tv|television|scripted|slate|projects?|documentar\w*|animation|vfx|post-?production|indie|sales|festival|box office|filmmakers?|film commissions?|cinema policy|film policy|film funds?)\b/i;
const CINE_CRAFT = /\b(cinematograph\w*|director of photography|\bdops?\b|DP\s+[A-Z][\p{L}'’.-]+\s+[A-Z][\p{L}'’.-]+\s+(?:shoots?|shot|lensed|on|talks?|discusses|describes|explains|reveals|creates|lights?|lighting|films?|filming|working|works?)\b|(?:film|cinema|movie|festival|fest|award|honou?r|prize)\b.{0,80}\bDP\s+[A-Z][\p{L}'’.-]+\s+[A-Z][\p{L}'’.-]+\b|camerawork|camera (?:work|operator|movement|department|team)|shot on|shot with|lensed|lenses|anamorphic|35mm|16mm|65mm|70mm|film stock|celluloid|lighting|gaffer|colou?r(?:ist| grading| grade)|lut|aspect ratio|imax cameras?|long take|oner|tracking shot|steadicam|camera)\b/i;
const CRAFT_ROLE = /\b(DP\s+[A-Z][\p{L}'’.-]+\s+[A-Z][\p{L}'’.-]+\s+(?:shoots?|shot|lensed|on|talks?|discusses|describes|explains|reveals|creates|lights?|lighting|films?|filming|working|works?)|direct|director|directors|directing|directed|directs|directorial|helm\w*|filmmakers?|auteur|writer-director|screenwriters?|screenwriting|writers?|editors?|editing|production designers?|production design|costume designers?|costume design|set decorat\w*|location (?:team|managers?|scouts?)|composers?|score|sound design\w*|sound (?:team|mixer|editor)|re-recording|visual effects|vfx|\w+ fx|weta|ilm|framestore|dneg|wylie co|special effects|makeup (?:artists?|effects)|prosthetic\w*|stunt\w*|choreograph\w*|casting directors?|producers?|showrunners?|animators?|animation|storyboard\w*|art department|creative team|crew|below-the-line|artisans?)\b/i;
const PRODUCTION = /\b(to direct|will direct|set to direct|to helm|helming|directing|to star|stars? in|starring|to lead|leads? cast|joins?|boards?|in talks|in negotiations|attached|tapped|cast(?:s|ing)? (?:in|as)|lands? (?:lead|role)|greenlit|green-?lights?|green light|ordered|developing|in development|in the works|set(?:s)? (?:for|to)|begins? (?:filming|shooting|production|lensing)|starts? (?:filming|shooting|production|lensing)|wraps?\b|wrapped|filming|filmed|shoot(?:s|ing)?|shot in|lensing|principal photography|in production|post-?production|first look|first-look|first image|trailer|teaser|release date|sets? .{0,25}(?:release|premiere|date|bow)|dated|bows?|premieres?|debuts?|opens?|re-?release\w*|sequel|prequel|remake|reboot|adaptation|adapts?|adapting|based on|optioned|options|rights to|scripts?|pitch|package|project|next (?:film|movie|pic|feature)|new (?:film|movie|pic|feature|documentary)|cameo|recast\w*|final cut|test screening|reshoots?|runtime|rated r|rating)\b/i;
const PROD_STRONG = /\b((?:begins?|began|starts?|started|wraps?|wrapped|completes?|completed|finishes|finished|kicks? off|underway|poised to wrap|to wrap) (?:on )?(?:filming|shooting|production|principal photography|lensing)|principal photography|(?:currently |now )?in (?:pre-|post-)?production|greenlit|green-?lights?|wrap(?:s|ped)? (?:on|filming)|film shoot|on set of)\b/i;
const CASTING = /\b(casts|joins?|boards?|in talks|in negotiations|to star|stars? in|cast(?:s)? (?:in|as)|lands? (?:lead|role)|tapped|leads? cast|rounds? out cast|adds? to cast|final additions|latest to join|signs on|set to play|will play|to play)\b/i;
const CRITICISM = /\s•\s|\b(?:showrunners?|directors?|creators?|writers?|cinematographers?|dops?|editors?|composers?|designers?|producers?|filmmakers?|and more|cast|stars?|team) on\b|\b(first reactions|reviews?|critique|kritik|crítica|interview|in conversation|conversation|q&a|q ?& ?a|talks?|discusses|podcast|roundtable|panel|masterclass|essay|analysis|breaks? down|explains? (?:how|why)|on (?:making|directing|shooting|writing|editing|scoring|designing|filming)|how .{0,60}(?:made|shot|filmed|built|created|designed|edited|scored|cast)|behind the scenes|making of|oral history|profile|retrospective|appreciation|revisit\w*|at \d+\b|\d+ years later|ten years later|years later)\b/i;
// A review headline naming its film: "Rose Review: …", "'Bunker' Review", "Review: Kiro"; "Review: A new drama…" names none
const REVIEW_HEAD = /^[‘'“"]?[\p{Lu}\p{N}][^:|]{0,90}?\s(?:movie |film |short film |documentary |book )?review\b|^(?:review|critique|kritik|crítica)\s?:\s*(?!(?:a|an|one|this|the new|another)\s+\p{Ll})[‘'“"\p{Lu}\p{N}]/iu;
const CULTURE = /\b(screenings?|retrospectives?|restor\w*|remaster\w*|4k (?:restoration|uhd)|criterion|archives?|archival|cinematheque|cin[eé]math[eè]que|repertory|preservation|preserv\w*|re-?release\w*|box set|classics?|anniversary|centenary|centennial|at \d+\b|years later|film history|film criticism|film culture|film society|film club|film school|film education|programmers?|curat\w*|season of|book review|new book|memoir|exhibition|museum|academy museum|projection booth|celluloid)\b/i;

const has = (rx, s) => rx.test(s);

// ---------- Film News reject rules (24 Dec 2026, config/filter-v4.json filmNews) ----------
// Read on the headline as published and in English, quoted film titles left out ('Box Office', 'The Merger' are
// titles); the first sentence of the summary only for the two deal and box-office readings of leadReject.
const RULES = (() => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "config", "filter-v4.json"), "utf8")).filmNews || {}; } catch { return {}; } })();
const rx = (s) => (s ? new RegExp(s, "iu") : null);
const compiled = (L) => (L || []).map((r) => ({ code: r.code, re: rx(r.pattern), unless: rx(r.unless), rescue: r.rescue !== false }));
const REJECT = compiled(RULES.reject), LEAD_REJECT = compiled(RULES.leadReject);
const RESCUE = rx(RULES.rescue), CASTING_ONLY = rx(RULES.castingOnly), NEG_PATH = RULES.negativeUrlPath || {};

// Scripted television. The series followed are data: config/tv-series.json (the owner's picks and the canon) and
// data/tv.json (scripts/tv-series.mjs: nominated, acclaimed or widely reported series that pass a quality gate), so a
// new series needs no change here. A headline that only mentions one is not enough: it must also say something about
// the making, the release, the awards or the criticism of it. TV awards are a separate path.
const readData = (f) => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", f), "utf8")); } catch { return {}; } };
// TV_CONFIG_ONLY=1 (tests): the followed list of the repository alone, so an expected result never moves with the gathered data
export const TV_INDEX = seriesIndex([...(readData("config/tv-series.json").series || []), ...(process.env.TV_CONFIG_ONLY ? [] : readData("data/tv.json").series || [])]);
export const followedSeries = (headline) => seriesOf(headline, TV_INDEX);
// Said of any series: a series the Gazette does not know yet comes in only with one of these and a title in quotes
const TV_MAKING = /\b(?:cinematograph\w*|director of photography|dops?|camera(?:work)?|lensing|lensed|lighting|shot on|visual (?:language|style|effects)|vfx|production design\w*|costume design\w*|sound design\w*|composers?|score|editors?|editing|colou?rist|one[- ]take|single take|oner)\b/i;
const TV_AUTHOR = /\b(?:showrunners?|(?:co-)?creators?|directors?|writers?)\b.{0,60}\b(?:on|talks?|explains?|breaks? down|discuss\w*|interview|details?|reveals? how|q ?& ?a)\b|\binterview\b.{0,60}\b(?:showrunners?|creators?|directors?)\b/i;
const TV_PREMIUM = /\b(?:hbo(?: max)?|apple tv\+?|fx|amc|netflix|prime video|bbc|a24|showtime|hulu|channel 4|arte|canal\+)\b/i;
const TV_NEW_WORK = /\b(?:to direct|will direct|directing|directed by|to (?:write|create|showrun)|names? .{0,40}showrunner|taps? .{0,60}(?:director|showrunner|cinematographer)|begins? (?:filming|production)|starts? (?:filming|production)|wraps? (?:filming|production)|principal photography)\b/i;
const TV_DROPPED = /\b(?:cancel(?:l?ed|s|lation)|nixed|axed|not moving forward)\b/i;
// An actor joining a series, and nothing else in the headline: too little for news, for a followed series too
const TV_CASTING = /\b(?:adds?|joins?|joined|boards?|casts|recurring|guest[- ]stars?|to star|stars? in|set to play|to play|in talks|ey(?:es|eing) (?:a )?roles?|upped to|promoted to series regular|series regular)\b/i;
const TV_BEYOND_CASTING = /\b(?:trailer|(?:co-)?creators?|final season|teaser|first look|renew\w*|premier\w*|release date|filming|production|shooting|wraps?|wrapped|series order|greenlit|showrunner|directors?|directs?|directed|directing|writers?|review|finale|adaptation)\b/i;
const TV_NUMBERS = /\b(?:viewers|viewership|ratings|nielsen|streaming charts?|most[- ]watched|weekly top|ending explained|recap|release schedule|when do(?:es)? .{0,40}(?:come|arrive|episodes)|everything we know|cast shack|tour)\b/i;
const TV_UNSCRIPTED = /\b(?:reality|unscripted|docuseries|variety show|talk show|late[- ]night|game show|survivor|bachelor(?:ette)?|big brother|love island|real housewives|dancing with the stars|american idol|the voice|jeopardy|wheel of fortune|snl|saturday night live|the view|kimmel|fallon|colbert|news anchor|newscast|nielsen|ratings|upfronts?|broadcaster|nfl|nba|ufc|super bowl|culinary class wars|the traitors|love is blind|top chef|physical 100|selling sunset|rupaul'?s drag race)\b/i;
const TV_NOISE = /\b(?:recap|episode recap|recapped|ending explained|where to stream|where to watch|how to watch|what to watch|release date and time|deal alert|gift guide|sweepstakes|promo codes?|black friday|cyber monday|prime day|coupon|discount|video games?|gaming|game studio)\b/i;
const TV_AWARD_ORG = /\b(?:emmys?|television academy|bafta television|bafta tv|critics'? choice television|critics'? choice tv|tca awards?|television critics association|peabody awards?|international emmys?|daytime emmys?|sports emmys?)\b/i;
const TV_AWARD_CATEGORY = /\b(?:outstanding (?:drama|comedy|limited|anthology|television movie|tv movie)|best (?:television film|tv movie|limited series|miniseries|drama series|comedy series|television series)|(?:limited series|miniseries|tv movie|television movie|television film) categories?)\b/i;
const TV_AWARD_EVENT = /(?:\b(?:emmys?|television academy|bafta television|bafta tv|critics'? choice television|critics'? choice tv|tca awards?|television critics association|peabody awards?|international emmys?|daytime emmys?|sports emmys?)\b|\b(?:outstanding (?:drama|comedy|limited|anthology|television movie|tv movie)|best (?:television film|tv movie|limited series|miniseries|drama series|comedy series|television series))\b)/i;
const TV_EDITORIAL_CUE = /\b(?:filming|shooting|production|wraps?|wrapped|first look|trailer|teaser|release date|premier\w*|renew\w*|season \d+|showrunner|writers?' room|director|directs?|directing|writer|screenwriter|cinematograph\w*|director of photography|dops?|camera|lighting|to star|to lead|behind the scenes|making of|interview|in conversation|roundtable|review|criticism|analysis|nominat\w*|nominees?|wins?|won|winners?|award|casts?|casting|joins?|star(?:s|ring)?|leads?)\b/i;
export function isEditorialTvStory(title = "", original = "", description = "", trustedSource = false) {
  const H = [title, original].filter(Boolean).join(" | ");
  if (!H || TV_UNSCRIPTED.test(H) || TV_NOISE.test(H)) return false;
  const tvAward = (TV_AWARD_ORG.test(H) || TV_AWARD_CATEGORY.test(H) || TV_AWARD_EVENT.test(H)) && /\b(?:nominat\w*|nominees?|shortlist\w*|wins?|won|winners?|awards?)\b/i.test(H);
  if (tvAward) return true;
  if (!trustedSource || TV_NUMBERS.test(H)) return false;
  if (TV_CASTING.test(H) && !TV_BEYOND_CASTING.test(H) && !TV_MAKING.test(H) && !TV_DROPPED.test(H)) return false;
  // A followed series: news of it, its end included
  if (followedSeries(H)) return TV_EDITORIAL_CUE.test(H) || TV_MAKING.test(H) || TV_AUTHOR.test(H) || TV_DROPPED.test(H);
  // A series not known yet: how it was made, its author on the work, or a premium production with its director named
  if (TV_DROPPED.test(H) || !quotedTitle(H) || !(tvContext(H) || isTvStory(H, "", description))) return false;
  // A single screen work (TV film, limited series) going into production is news wherever it airs, the holiday-film factories aside
  if (/\b(?:tv|television) (?:movie|film)\b|\b(?:limited|mini)[- ]?series\b/i.test(H) && TV_NEW_WORK.test(H) && !/\b(?:hallmark|lifetime|christmas|holiday)\b/i.test(H)) return true;
  return TV_MAKING.test(H) || (TV_PREMIUM.test(H + " " + description) && (TV_AUTHOR.test(H) || TV_NEW_WORK.test(H)));
}

// Narrow industry-news exception: screen-sector policy, markets, company M&A/partnerships and consequential
// leadership appointments are in; stock, earnings, lawsuits, layoffs and routine rights sales remain out.
const INDUSTRY_CONTEXT = /\b(?:film|films|movie|movies|cinema|cinemas|theatrical|screen|studio|studios|production compan(?:y|ies)|film compan(?:y|ies)|distributor|distributors|exhibitor|exhibitors|theat(?:er|re) chain|streamer|streamers|streaming platform|streaming service|television|tv|media group|entertainment group|film commission)\b/i;
const INDUSTRY_BRANDS = /\b(?:netflix|warner bros|warner bros discovery|universal pictures|universal studios|paramount|disney|sony pictures|amazon mgm|apple tv|hbo|max|mubi|a24|neon|lionsgate|focus features|searchlight|film nation|studiocanal|legendary entertainment|amc networks|cineworld|regal cinemas|odeon|pvr inox|skydance|mediawan|banijay|comcast|itv studios|bbc studios)\b/i;
const INDUSTRY_ACTION = /\b(?:industry report|market report|market analysis|market outlook|market forecast|merger|merges|merged|acquir\w*|acquisition|takeover|invest(?:s|ed|ing|ors?|ments?)?|venture capital|(?:new|expand\w*|announce\w*|strategic|via|enters?|forms?|signs?|unveils?|launch\w*)\b[^|]{0,60}\bpartnership|joint venture|strategic alliance|funding|financing|film fund|tax credits?|tax incentives?|rebates?|production incentives?|film policy|cinema policy|film legislation|screen legislation|censorship|regulat\w*|lawmakers|film commission|name(?:s|d)? .{0,60}(?:ceo|chief|president|head of)|appoint\w* .{0,60}(?:ceo|chief|president|head of)|promot\w* .{0,60}(?:ceo|chief|president|head of)|steps down as (?:ceo|chief|president)|executive appointment|distribution model|exhibition strategy|streaming strategy|business model|theatrical strategy|tentative deal|union agreement|closes? .{0,30}(?:cinemas?|theat(?:er|re)s?)|cinema closures?|theater closures?|theatre closures?|restructur\w*)\b/i;
const INDUSTRY_EXCLUDE = /\b(?:lawsuits?|su(?:ed|es|ing)|earnings|quarterly (?:revenue|results)|stock price|shareholders?|lay-?offs?|strike vote|union contract|bankruptcy filing|valuation|stock market|share price|ubisoft|electronic arts|video ?games?|game (?:maker|publisher|studio)s?|world cup)\b/i;
// One film changing hands ("Neon Acquires … ‘Samo Lives’"): a rights sale, however the headline words it
const FILM_DEAL = /\b(?:acquires?|acquired|buys|bought|picks? up|picked up|lands|sells|sold|wins?|nabs?|takes) \b|\bacquired by\b/i, COMPANY_DEAL = /\b(?:compan(?:y|ies)|stake|library|catalogue?|studio complex|cinemas|theat(?:er|re)s|merger|takeover|joint venture)\b/i;
const RIGHTS_SALE = /\b(?:acquir\w*|acquisition|buys?|bought|picks? up|lands?|sells?|sold|rights deal|sales deal)\b[^.]{0,100}\b(?:rights|territor(?:y|ies)|sales rights|distribution rights)\b|\b(?:film|movie|feature|documentary)\b[^.]{0,100}\b(?:acquir\w*|picked up|lands?|buys?)\b[^.]{0,60}\b(?:in|for) (?:north america|north american|u\.?s\.?|united states|worldwide|international)\b/i;
export function industryBusinessStory(headline = "", description = "") {
  const H = String(headline || "").replace(/\s+/g, " ").trim();
  if (!H || INDUSTRY_EXCLUDE.test(H) || RIGHTS_SALE.test(H)) return false;
  if (FILM_DEAL.test(H) && /\b(?:acqui|rights|buy|bought|sells|sold|picks? up|picked up)/i.test(H) && quotedTitle(H) && !COMPANY_DEAL.test(H)) return false;
  return screenTrade(H) || INDUSTRY_ACTION.test(H) && (INDUSTRY_CONTEXT.test(H) || INDUSTRY_BRANDS.test(H));
}

const stripTitles = (t) => String(t || "").replace(QUOTED_RE, (m, q, off, all) => (SPEECH_BEFORE.test(all.slice(Math.max(0, off - 24), off)) ? m : " ")).replace(/「[^」]*」|『[^』]*』|《[^》]*》|“[^”]{2,60}”/g, " ");
function pathOf(url) { try { const u = new URL(url); return /(^|\.)news\.google\.com$/.test(u.hostname) ? "" : u.pathname.toLowerCase(); } catch { return ""; } }
/** A strong craft signal in the headline or the address: lifts the rules marked rescue */
export function craftRescue(x) { return !!(RESCUE && RESCUE.test([x.title, x.original, pathOf(x.url).replace(/[-_/]+/g, " ")].filter(Boolean).join(" | "))); }
/** The first reject rule a story hits: { code, why, field } or null */
export function pressReject(x) {
  const full = [x.title, x.original && x.original !== x.title ? x.original : ""].filter(Boolean).join(" | "), head = stripTitles(full), rescued = craftRescue(x);
  const industryStory = industryBusinessStory(full, x.desc || ""), tvStory = x.allowTv === true;
  // "The Game Awards" is sometimes only the venue where a scripted-series teaser premieres.
  // It is not a game-news exception unless the trusted-source TV gate has already approved the series.
  const tvTrailerAtGamesAwards = tvStory && /\bgame awards?\b/i.test(full) && /\b(?:series|tv|television|season \d+)\b/i.test(full);
  for (const r of REJECT) {
    if (rescued && r.rescue) continue;
    if (industryStory && !OBIT.test(head) && (r.code === "reject_industry_biz" || r.code === "reject_acquisitions")) continue;
    if (tvStory && r.code === "reject_tv_commerce") continue;
    if (tvTrailerAtGamesAwards && r.code === "irrelevant_games") continue;
    const m = r.re.exec(head);
    if (m && !(r.unless && r.unless.test(full))) return { code: r.code, why: m[0].toLowerCase().trim(), field: "headline" };
  }
  const seg = pathOf(x.url).split("/").filter(Boolean).slice(0, -1).find((s) => Object.prototype.hasOwnProperty.call(NEG_PATH, s));
  // Some mixed film/TV awards analyses are filed under /tv/. Only relax
  // that path check, after headline checks and before the usual film gate.
  if (seg === "tv" && /\b(?:critics[’']? choice awards|golden globes?)\b/i.test(full)
      && /\b(?:predictions?|nominees?|nominations?|voters?|upset|frontrunners?)\b/i.test(full)
      && quotedTitle(full) && !/\b(?:how to watch|streaming|tickets?|hosts?|red carpet|podcast)\b/i.test(full)) return null;
  if (seg === "lists" && /\b(?:nominat\w*|nominees?|winners?|short-?list)\b/i.test(full)) return null;
  if (seg && !(tvStory && NEG_PATH[seg] === "reject_tv_commerce") && !(rescued && NEG_PATH[seg] !== "reject_tv_commerce" && NEG_PATH[seg] !== "reject_acquisitions")) return { code: NEG_PATH[seg], why: "url: /" + seg + "/", field: "url.path" };
  return null;
}
export function leadReject(x) {
  const lead = String(x.desc || "").replace(/<[^>]*>/g, " ").split(/(?<=[.!?])\s/)[0].slice(0, 260), rescued = craftRescue(x);
  if (!lead) return null;
  for (const r of LEAD_REJECT) { if (rescued && r.rescue) continue; const m = r.re.exec(lead); if (m) return { code: r.code, why: m[0].toLowerCase().trim(), field: "description" }; }
  return null;
}
/** An actor's casting and nothing else: no director's project, no shoot, no named director behind the film */
export function castingOnly(title, original = "") {
  const t = [title, original !== title ? original : ""].filter(Boolean).join(" | ");
  if (!CASTING_ONLY || !CASTING_ONLY.test(stripTitles(t))) return false;
  // An actor talking about the work is an interview, whatever the role was
  if (/\btalks?\b|\binterview\b|\bon (?:how|why|what|his|her|their|the|\p{L}{3,}ing)\b/iu.test(t)) return false;
  if (/\b(?:to direct|will direct|directs|directing|directed by|directorial|directors?|filmmakers?|sets? (?:\S+ ){0,4}next|next (?:film|movie|feature)|trailers?|teasers?|first look|documentary|begins? (?:filming|production|shooting)|starts? (?:filming|production|shooting)|principal photography|wraps?|greenlit|green-?lights?|boards|screenwriter|cinematographers?|composers?|editors?|producers?|writers?|jury|festival|awards?)\b|監督|감독/iu.test(t)) return false;
  // "Denis Villeneuve's 'Rendezvous With Rama'", "'Rose' From Markus Schleinzer"
  return !(/[\p{Lu}][\p{L}.-]+ [\p{Lu}][\p{L}.-]+(?: [\p{Lu}][\p{L}.-]+)?[’'](?:s )?\s*(?:next |new |upcoming |\p{L}+[- ]){0,3}[‘'“"]|[\p{Lu}][\p{L}.-]+ [\p{Lu}][\p{L}.-]+[’']s? (?:Next|New|Untitled|Upcoming|Latest|next|new|untitled|upcoming)\b|\bin (?:[\p{Lu}][\p{L}.-]+ ){2,3}(?:Pic|Film|Movie|Feature)\b/u.test(t) || /[’'”"] (?:from|by) (?:director )?[\p{Lu}][\p{L}.-]+ [\p{Lu}]/u.test(t));
}

// ---------- major film press (27 Dec 2026) ----------
// The 11 outlets of config/gather.json (majorFilmPress) come in by default. Only genuine noise is out: private life and
// gossip, red-carpet fashion, reality / talk / game shows and recaps, viewing guides, shopping, and music, sport, games
// or politics without a screen work. Used when Gemini has not judged the story (press-ai.mjs).
const MAJOR_NOISE = new Set(["irrelevant_personal", "irrelevant_gossip", "irrelevant_promotion", "irrelevant_streaming_guide", "irrelevant_tv_entertainment", "irrelevant_music", "irrelevant_sport", "irrelevant_games", "irrelevant_politics"]);
const MAJOR_PATH = { fashion: "irrelevant_promotion", style: "irrelevant_promotion", lifestyle: "irrelevant_promotion", shopping: "irrelevant_promotion", commerce: "irrelevant_promotion", recaps: "irrelevant_tv_entertainment", "reality-tv": "irrelevant_tv_entertainment", music: "irrelevant_music", sports: "irrelevant_sport", gaming: "irrelevant_games", politics: "irrelevant_politics" };
const RECAP = /\brecap(?:s|ped)?\b|\bending,? explained\b|\bwhere to (?:watch|stream)\b|\bhow to (?:watch|stream)\b|\bwhat to (?:watch|stream)\b|\btop 10 (?:on|in) (?:netflix|streaming)\b|\bbest (?:movies|shows|films|series) (?:on|to (?:watch|stream))\b/i;
const MAJOR_UNSCRIPTED = /\b(?:reality (?:tv|show|star|series|competition)|unscripted|talk show|late[- ]night|game show|dancing with the stars|the bachelor(?:ette)?|big brother|love island|love is blind|real housewives|american idol|the voice|the masked singer|jeopardy|wheel of fortune|saturday night live|snl|the view|kimmel|fallon|colbert|seth meyers|survivor (?:\d+|season)|the traitors|top chef|selling sunset|drag race|below deck|vanderpump|news anchor|newscast)\b/i;
// Said of the work itself: a review, a festival, an award, the box office or the craft is never gossip or fashion
const MAJOR_WORK = /\breview\b|\bbox office\b|\bfilm festival\b|\b(?:oscars?|emmys?|golden globes?|baftas?|academy awards?|guild awards?)\b.{0,60}\b(?:nominat\w*|short-?list\w*|wins?|winners?|contenders?|race|season|ballot)\b|\b(?:cinematographers?|costume design\w*|production design\w*|composers?|film editors?|vfx|visual effects)\b/i;
export function majorNoise(x) {
  const title = String(x.title || "").replace(/\s+/g, " ").trim(), original = String(x.original || "").trim(), H = original && original !== title ? title + " | " + original : title;
  const hit = (code, why) => ({ code, why: String(why).toLowerCase().trim() });
  const tb = tabloidPersonal(title, original); if (tb) return hit(tb.code, tb.why);
  if (isBlockedTabloidDomain(x.url || x.dom || "", x.source || x.s || "")) return hit("irrelevant_gossip", "blocked tabloid/pr outlet");
  if (isClickbaitFluffTitle(title) || isClickbaitFluffTitle(original)) return hit("irrelevant_gossip", "clickbait/rumor headline");
  if (isSouthAsiaCommercialFluff({ t: title, te: original, x: x.desc || "", u: x.url || "", d: x.dom || "", s: x.source || x.s || "" })) return hit("reject_pop_promo", "commercial south asia pr");
  const seg = pathOf(x.url).split("/").filter(Boolean).slice(0, -1).find((s) => Object.prototype.hasOwnProperty.call(MAJOR_PATH, s));
  if (seg) return hit(MAJOR_PATH[seg], "url: /" + seg + "/");
  const rc = RECAP.exec(H); if (rc) return hit(/recap/i.test(rc[0]) ? "irrelevant_tv_entertainment" : "irrelevant_streaming_guide", rc[0]);
  const un = MAJOR_UNSCRIPTED.exec(H); if (un && !/\b(?:film|movie|feature|scripted|drama series|limited series)\b/i.test(stripTitles(H))) return hit("irrelevant_tv_entertainment", un[0]);
  const bare = stripTitles(H), work = MAJOR_WORK.test(H);
  const sp = sportNews(title, "", "") || (/\b(?:lakers|yankees|knicks|dodgers|cowboys|sportsnet|espn)\b/i.test(bare) && !SCREEN_WORK.test(H) ? { why: "sports business" } : null);
  if (sp) return hit("irrelevant_sport", sp.why);
  // Broadcaster politics and trade-body housekeeping; a contestant's news; an unfollowed series that never went ahead
  const dull = /\b(?:licen[cs]e fee|funding debate|(?:extends?|expands?) membership)\b/i.exec(H); if (dull) return hit("irrelevant_tv_entertainment", dull[0]);
  if (/\b(?:contestants?|castaways?|former .{0,30}player|housemates?)\b/i.test(H) && !SCREEN_WORK.test(bare)) return hit("irrelevant_tv_entertainment", "a contestant of a reality show");
  if (TV_DROPPED.test(H) && (tvContext(H) || isTvStory(title, original, "")) && !followedSeries(H) && !work) return hit("irrelevant_tv_entertainment", "an unfollowed series that was dropped");
  for (const [code, rx, unless, full] of EXCLUDE) {
    if (!MAJOR_NOISE.has(code)) continue;
    // a critic's list of the year is criticism; a list of things to stream is a guide
    if (code === "irrelevant_streaming_guide" && /\b(?:films?|movies?|shows?|series|performances?)\b.{0,24}\b20\d\d\b/i.test(H) && !/\b(?:netflix|hulu|prime video|streaming|to (?:watch|stream|binge))\b/i.test(H)) continue;
    const m = (full ? H : bare).match(rx);
    if (m && !(unless && unless.test(H)) && !(work && /gossip|promotion|personal|tv_entertainment|games|sport/.test(code))) return hit(code, m[0]);
  }
  return null;
}
/** The subject of a story the headline rules could not place, from the section it was filed under */
const SECTION_PILLAR = { tv: "production", film: "production", all: "production", awards: "festivals", festivals: "festivals", reviews: "criticism", crafts: "craft", interviews: "interviews", toolkit: "interviews", box_office: "industry" };
export function majorPillar({ title = "", section = "", pillar = "", code = "" }) {
  if (/\bbox office\b|\bacquir\w*|\brights\b|\bopens? to \$/i.test(title)) return "industry";
  if (pillar && !/\btop \d+\b/i.test(title)) return pillar;
  if (/\breviews?\b|\b(?:top \d+|best|favou?rite)\b.{0,40}\b(?:films?|movies?|shows?|series|performances?)\b/i.test(title)) return "criticism";
  if (/\b(?:oscars?|emmys?|golden globes?|baftas?|awards?|festival|nominat\w*|short-?list\w*)\b/i.test(title)) return "festivals";
  return { industry_business: "industry", festival_award: "festivals", film_criticism: "criticism", film_culture: "criticism" }[code] || SECTION_PILLAR[section] || "production";
}

/**
 * @param {{title?:string, original?:string, desc?:string, dom?:string, outlet?:boolean}} x
 *   title: headline in English (translation when there is one); original: headline as published;
 *   desc: stored description or lead; dom: source domain; outlet: a specialist film outlet (only flags "uncertain")
 * @returns {{ok:boolean, code:string, why:string, field:string, uncertain:boolean}}
 */
export function filmNewsCheck(x) {
  const title = String(x.title || "").replace(/\s+/g, " ").trim();
  const original = String(x.original || "").replace(/\s+/g, " ").trim();
  const H = original && original !== title ? title + " | " + original : title;
  const D = String(x.desc || "").replace(/<[^>]*>/g, " ").replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim().slice(0, 320);
  const dom = String(x.dom || "").toLowerCase().replace(/^www\./, "");
  const tvAllowedEarly = x.tvAllowed === true || isEditorialTvStory(H, "", D, x.tvTrusted === true);
  const tvTrailerAtGamesAwards = tvAllowedEarly && /\bgame awards?\b/i.test(H) && /\b(?:series|tv|television|season \d+)\b/i.test(H);
  const out = (ok, code, why, field = "headline") => ({ ok, code, why: why || code, field, uncertain: !ok && code === "insufficient_film_context" && !!x.outlet });
  // celebrity personal life first: no positive signal keeps it
  { const tb = tabloidPersonal(title, original); if (tb) return out(false, tb.code, tb.why); }
  if (!title) return out(false, "insufficient_film_context", "no headline");
  if (dom && SPORT_DOM.test(dom)) return out(false, "irrelevant_sport", "sports outlet");
  // The Numbers is a film/box-office database, not an editorial news outlet. Its search results
  // expose franchise index pages (e.g. “Ant-Man” Movies) as if they were news headlines.
  if (/(^|\.)the-numbers\.com$/i.test(dom)) return out(false, "irrelevant_database", "The Numbers database page, not editorial news");
  if (dom && GOSSIP_DOM.test(dom)) return out(false, "irrelevant_gossip", "celebrity gossip outlet");
  if (isBlockedTabloidDomain(x.url || dom, x.source || x.s || "")) return out(false, "irrelevant_gossip", "blocked tabloid/pr outlet");
  if (isClickbaitFluffTitle(title) || isClickbaitFluffTitle(original)) return out(false, "irrelevant_gossip", "clickbait/rumor headline");
  if (isSouthAsiaCommercialFluff({ t: title, te: original, x: D, u: x.url || "", d: dom, s: x.source || x.s || "" })) return out(false, "reject_pop_promo", "commercial south asia pr");

  // 1. Hard exclusions: no positive signal lifts them; only the rule's own narrow exception
  // Quoted titles are left out of the exclusion test: 'Kiss of the Spider Woman', 'The Wedding Banquet' are films
  // Quoted speech is not a title (13 Dec 2026: "Kelsey Grammer Says Americans … Should ‘Get a Second Job’" hid its
  // gossip words): a quote right after a speech verb or a colon stays in the exclusion test
  const Hx = H.replace(QUOTED_RE, " ").replace(/「[^」]*」|『[^』]*』|《[^》]*》/g, " ");
  const Hs = H.replace(QUOTED_RE, (m, q, off, all) => (SPEECH_BEFORE.test(all.slice(Math.max(0, off - 24), off)) ? m : " ")).replace(/「[^」]*」|『[^』]*』|《[^》]*》/g, " ");
  for (const [code, rx, unless, full] of EXCLUDE) {
    if (tvTrailerAtGamesAwards && code === "irrelevant_games") continue;
    const m = (full ? H : SPEECH_CODES.has(code) ? Hs : Hx).match(rx);
    if (m && !(unless && unless.test(H))) return out(false, code, code + ": " + m[0].toLowerCase());
  }
  if (dbPage(title, dom) || (original && dbPage(original, dom))) return out(false, "irrelevant_database", "database or gallery page");

  const sequel = /[‘'“"][^’'”"]{2,60}\s(?:[2-9]|II|III|IV|Part (?:Two|Three|Four|\d))[’'”"]|\bPart (?:Two|Three|Four|II|III|[2-9])\b/.test(H);
  const filmWord = has(FILM_WORD, H) || sequel, quoted = quotedTitle(H) || capsTitle(title), studio = has(STUDIO, H);
  const festAward = has(FEST_AWARD, H);
  const tvAward = has(TV_AWARD_EVENT, H) && has(AWARD_WORD, H);
  const tvAllowed = tvAllowedEarly;
  const ctx = filmWord || quoted || studio || has(GENRE, H) || tvAllowed || tvAward;
  // TV is in scope only for notable scripted series coverage from a trusted film/trade source, plus TV awards.
  const tvOnly = isTvStory(H, "", D);

  // 2. Obituaries: screen people are film culture; presenters, musicians and athletes are not Film News
  if (OBIT.test(H)) {
    if (/\b(?:theat(?:er|re)|stage|musical theat(?:er|re)) actor\b/i.test(H) && !filmWord) return out(false, "insufficient_film_context", "obituary of a stage artist");
    if (has(NOT_SCREEN_PERSON, H) && !has(/\b(actor|actress|director|filmmaker|cinematographer|screenwriter)\b/i, H)) return out(false, has(/\b(singer|rapper|musician|guitarist|drummer|band)\b/i, H) ? "irrelevant_music" : "irrelevant_tv_entertainment", "obituary outside film");
    if (has(SCREEN_PERSON, H) || filmWord) return out(true, "film_culture", "obituary of a screen artist");
  }

  // 3. Positive categories
  // Casting news alone (an actor joins, stars, is in talks); a trailer, a director, a development or a deal is more
  const castingOnly = has(CASTING, H) && !has(PROD_STRONG, H) && !has(/\b(trailers?|teasers?|first[- ]look|in development|in the works|to direct|will direct|directs|directing|sets? .{0,25}release)\b/i, H) && !has(CRAFT_ROLE, H.replace(CASTING, " ")) && !has(BUSINESS, H.replace(CASTING, " ").replace(/\bboards?\b/gi, " "));
  // Scripted TV development (an order, a development, an adaptation set up): production news
  const tvDev = /\b(series order|orders?|ordered|greenlit|green-?lights?|in development|in the works|to develop|developing|adaptation (?:set|in the works|in development)|series adaptation|lands? .{0,30}order|sets? up)\b/i;
  if (tvOnly && !tvAllowed && !tvAward) return out(false, "irrelevant_tv_entertainment", "television story is outside the curated scripted-series scope");
  if (tvAward || festAward || (has(AWARD_WORD, H) && (filmWord || has(BEST_CAT, H) || (quoted && has(/\b(nominations?|nominees?|wins?|won|winners?|prize|award)\b/i, H))))) return out(true, "festival_award", "festival or TV awards");
  const craftHits = new Set((H.match(new RegExp(CINE_CRAFT.source, "gi")) || []).map((w) => w.toLowerCase())).size + (/\b(virtual production|led volume|camera tracking)\b/i.test(H) ? 1 : 0);
  if (has(CINE_CRAFT, H) && (ctx || has(CRAFT_ROLE, H) || has(CRITICISM, H) || craftHits >= 2)) return out(true, "cinematographer_news", "cinematography");
  if (industryBusinessStory(H, D)) return out(true, "industry_business", "film-industry policy, market or corporate change");
  if (has(BUSINESS, H) && (has(SCREEN_INDUSTRY, H) || ctx) && !castingOnly) return out(true, "industry_business", "screen industry");
  if (tvAllowed && has(CINE_CRAFT, H)) return out(true, "cinematographer_news", "TV cinematography");
  if (tvAllowed && has(CRAFT_ROLE, H)) return out(true, "filmmaker_news", "TV creative craft");
  if (tvAllowed && (REVIEW_HEAD.test(title) || has(CRITICISM, H))) return out(true, "film_criticism", "TV criticism");
  if (tvAllowed) return out(true, "film_production", "notable scripted television news");
  if (has(PROD_STRONG, H)) return out(true, "film_production", "production");
  if (castingOnly) {
    if (tvAllowed) return out(true, "film_production", "casting on a notable scripted series");
    // Casting: kept for a named film project (a film, a studio, a director's film), not for every actor in talks
    if (quoted && (filmWord || studio || has(/[’']s ['‘“]|\bfrom (?:director )?[A-Z][a-z]+ [A-Z]|\b(?:pic|indie|feature|thriller|drama|comedy|horror|biopic|sequel)\b/i, H))) return out(true, "film_production", "casting on a named film");
    if (filmWord || studio) return out(true, "film_production", "film casting");
    return out(false, "insufficient_film_context", "casting without a named film");
  }
  if (has(PRODUCTION, H) && ctx) return out(true, "film_production", "film project");
  const nameOn = /^\p{Lu}[\p{L}.'’-]+(?: \p{Lu}[\p{L}.'’-]+){1,3} on \S/u.test(title);
  if (has(CRAFT_ROLE, H) && (ctx || has(CRITICISM, H) || nameOn)) return out(true, "filmmaker_news", "filmmakers");
  // Criticism and interviews need a film named or a film word; a genre word alone ("a moving drama") does not do
  if (REVIEW_HEAD.test(title) || (has(CRITICISM, H) && (filmWord || quoted || studio))) return out(true, "film_criticism", "criticism or interview");
  if (has(CULTURE, H) && ctx) return out(true, "film_culture", "film culture");
  // Restoration and archive work names its subject plainly ("An Iranian classic is restored…")
  if (/\b(restor(?:ed|ation)|remaster(?:ed)?|film archives?|cin[eé]math[eè]que|cinematheque|repertory|nitrate print)\b/i.test(H)) return out(true, "film_culture", "restoration or archive");
  // "Name on 'Title'" or "Name on … | Criterion Closet": an interview about a film
  if (nameOn && (quoted || has(CULTURE, H) || has(CRITICISM, H))) return out(true, "film_criticism", "interview about a film");
  if (filmWord) return out(true, "film_general", "about films");

  // 4. The description supports a headline that names a film or people: film context there plus a category cue
  if (D && (quoted || /\b[\p{Lu}][\p{L}'’-]+ [\p{Lu}][\p{L}'’-]+\b/u.test(title)) && !has(TV_WORD, D.slice(0, 160))) {
    for (const [code, rx] of EXCLUDE) if (code !== "irrelevant_politics" && rx.test(D.slice(0, 160))) return out(false, "insufficient_film_context", "headline without film context; description off-topic");
    if (has(FILM_WORD, D) && (has(PRODUCTION, D) || has(CRAFT_ROLE, D) || has(BUSINESS, D) || has(FEST_AWARD, D))) return out(true, has(FEST_AWARD, D) ? "festival_award" : has(BUSINESS, D) ? "industry_business" : has(CRAFT_ROLE, D) ? "filmmaker_news" : "film_production", "film context in the description", "description");
  }
  return out(false, "insufficient_film_context", "no film context");
}
