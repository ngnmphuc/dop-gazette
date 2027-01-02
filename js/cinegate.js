/* What belongs under Cinematography, and under which tab (24 Dec 2026).
   Pure functions, shared by the pages (js/feed.js), the gather and the tests: no DOM, no state.
   A story is kept for what its headline (or summary) is about: people who shoot films, how a film was shot, the craft,
   or a tool made for cinema. Phones, apps, firmware, streaming and broadcast kit, shops and namesakes are left out. */
import { titleContext } from "./wordfilm.js?v=b1373db";
const T = (x) => String(x.te || x.t || "");
const both = (x) => (T(x) + " " + (x.te ? String(x.t || "") : "")).replace(/the american society of cinematographers \| /gi, "");
const body = (x) => String(x.xe || x.x || "").slice(0, 500);

/* ---- deaths ---- */
const DEATH = /\b(?:dies|died|has died|is dead|dead at \d+|passed away|passes away|obituary|in memoriam|cause of death|mourns?|mourned|funeral of|last rites|r\.i\.p)\b|\bdeath at \d+|\b(?:his|her|filmmaker[’']s|director[’']s|actor[’']s|legendary) death\b|\bdeath: |\bpays? tribute to\b|\btributes? (?:from|pour|paid|to)\b|\bremembered by\b|\bremember(?:s|ing) (?:the late|[A-Z])|\(1[89]\d\d\s*[–-]\s*20\d\d\)/i;
const FICTION = /\bwho (?:actually )?(?:dies|died)|\bwho dies\b|ending explained|\bexplained\b|\bseason \d|\bepisode\b|\bspoilers?\b|\bdies? hard\b|\bdies in ['‘“"]|\bcharacter\b.*\bdies\b|tribute to (?:classic|cinema|the (?:genre|original|film|movie)|hollywood)|\btribute (?:band|concert|album|award)\b|award/i;
function isDeath(x) { const t = T(x); return DEATH.test(t) && !FICTION.test(t); }
const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const noInitials = (s) => s.replace(/ \p{L}\.(?= )/gu, "");
const PERSON = /\p{Lu}[\p{L}’'.-]*(?: (?:\p{Lu}[\p{L}’'.-]*|de|da|del|van|von|der|la|le|bin|al))* \p{Lu}[\p{L}’'-]+/gu;
/* One obituary per person: the first story on a death stays, every other one about that person is dropped.
   the story kept is the earliest one that reports the death itself. perDay: at most this many
   obituaries on one day (the person most outlets wrote about, film-makers and cinematographers first). */
function oneDeathEach(list, perDay = 0) {
  const dead = list.filter(isDeath);
  if (!dead.length) return list;
  const named = dead.map((x) => ({ x, names: (noInitials(T(x)).match(PERSON) || []).map(fold) }));
  const count = new Map();
  named.forEach((d) => new Set(d.names).forEach((n) => count.set(n, (count.get(n) || 0) + 1)));
  const groups = new Map();
  for (const d of named) {
    // the name in the headline that the other obituaries share; else the first name in it
    const t = fold(noInitials(T(d.x)));
    const shared = [...count.keys()].filter((n) => t.includes(n)).sort((a, b) => count.get(b) - count.get(a) || t.indexOf(a) - t.indexOf(b));
    const k = shared[0] || d.x.id;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(d.x);
  }
  const drop = new Set(), at = (x) => Date.parse(x.p || x.at) || 0, days = new Map();
  for (const g of groups.values()) {
    const report = g.filter((x) => /\b(?:dies|died|dead|death|obituary|passe[sd] away)\b/i.test(T(x)));
    const keep = (report.length ? report : g).slice().sort((a, b) => at(a) - at(b))[0];
    g.forEach((x) => { if (x !== keep) drop.add(x); });
    const day = Math.floor((at(keep) + 7 * 36e5) / 864e5);
    (days.get(day) || days.set(day, []).get(day)).push({ x: keep, w: g.length + (g.some((x) => /cinematograph|director of photography/i.test(T(x))) ? 40 : g.some((x) => /director|filmmaker/i.test(T(x))) ? 10 : 0) });
  }
  if (perDay) for (const L of days.values()) L.sort((a, b) => b.w - a.w).slice(perDay).forEach((d) => drop.add(d.x));
  return list.filter((x) => !drop.has(x));
}

/* ---- cinematography ---- */
// Programmes and magazines where every item is about shooting films, whatever its title says
const PURE = /team deakins|frame (?:&|and) reference|wandering dp|american cinematographer|clubhouse conversations|\bthe asc\b|filmmakers academy|shotdeck|go creative show|cinematography podcast|cinepod/i;
const WHO = /cinematograph(?:er|y|ic)|攝影大師|chef(?:fe)?[- ]op[ée]rat(?:eur|rice)|direct(?:eur|rice) de la photo|directora? de fotograf|diretora? de fotograf|dirett(?:ore|rice) della fotografia|kamera(?:mann|frau)|cameraman|camerawoman|攝影師|撮影監督|摄影指导|攝影指導|촬영감독|director of photography|directors of photography|\bD\.?o\.?P\.?s?\b(?! world)|\bDPs?\b(?! world)|\b(?:ASC|BSC|AFC|CSC|AEC|FSF|ISC|ACS|SOC|AIC|BVK|PSC|HFC|ACO)\b|camera operator|\bfocus puller\b|steadicam|\bgaffer\b|\bgrips?\b|colou?rist|technocrane|\bbest boy\b|\b(?:1st|first) AC\b|lensed by|lensing\b|\bphotography\b.*\b(?:oscar|film|feature)|best photography|oscar.*\bphotography/iu;
const CRAFT = /\bday[- ]for[- ](?:night|dusk|dawn)\b|\blighting\b|\blit\b|\blight(?:s)? (?:quality|a|an|the|emotion|scene)|\bcomposition\b|\bframing\b|\bcamera (?:movement|move|angle|work|language)|\bcolou?r (?:grad|palette|science|theory)|\bfilm looks?\b|\bskin tones?\b|\blooks?\b.*\b(?:film|scene)|\bshot (?:on|in|with|for)\b|\bshoot(?:ing)?\b.*\b(?:film|scene|imax|65mm|35mm|16mm|day for night)\b|\b(?:65|70|35|16|8)\s?mm\b|\bimax\b|vistavision|anamorphic|aspect ratio|\bfilm stock\b|\blarge[- ]format\b|\bsuper ?(?:16|35)\b|\bdiopter|\bACES\b|\bLUTs?\b|digital intermediate|\bfalse colou?r|photochemical|bleach bypass|\bcolou?r (?:management|pipeline|correction)\b|\bcelluloid\b|kodak|\bLED (?:volume|stage|wall)|virtual production|\bvisual (?:language|style|storytelling)\b|\bscene breakdown\b|\bone[- ]shot\b|\blong take\b|\boner\b|behind the (?:scenes|shot|camera)|how (?:they|he|she|it was|the film was) (?:shot|filmed)|\bfilming the\b|\bopening shot\b|\bblocking\b|\bexposure\b|\bvisual effects? of light\b|\bbokeh\b|\bcinema lens(?:es)? to\b|\bditched\b.*\blens/i;
const FILMCTX = /\bfilms?\b|\bmovies?\b|\bcinema\b|\bdirector\b|\boscar|\bfilmmak|\bscenes?\b|\bshot\b|\bset\b|\bcamera\b|\blens|\bseries\b|festival|cannes|sundance|berlinale|venice|\bvisual\b|\bphotography\b/i;
// Channels and sites that only speak of the craft
const HOUSE = /team deakins|frame (?:&|and) reference|wandering dp|american cinematographer|\bthe asc\b|clubhouse conversations|british cinematographer|cooke optics|go creative show|cinematography podcast|the making of\b|\barrichannel\b|panavision|cinema(?:tographer|tography) (?:style|world)|definition magazine|afcinema|imago|filmmakers academy|shotdeck|studiobinder|kodak|y\.m\.cinema/i;
// Kit, and what makes a piece of kit a cinema tool
const KIT = /\b(?:cameras?|lens(?:es)?|primes?|zooms?|gimbal|tripod|monitor|recorder|switcher|decaster|batter(?:y|ies)|v-mount|card reader|cfexpress|ssd|spotlight|fresnel|led|panel|tube light|pocket light|selfie|light(?:s)?|microphone|mic|wireless|dolly|slider|crane|drone|osmo|follow focus|matte box|filter|adapter|clamp|plugin|plug-?ins?|software|app|firmware|update[sd]?|version \d|sup \d|kit|rig|stream deck|codec|raw)\b/i;
const NEWKIT = /\b(?:announc\w*|launch\w*|introduc\w*|unveil\w*|releas\w*|brings?|adds?|arrives?|updates?|now (?:here|available|ready)|available|in stock|pre-?orders?|ships?|ready to ship|pric(?:e|ing)|review(?:ed)?|hands[- ]on|first look|specs?|deal|save|discount|sale|rumou?rs?|leak\w*|prototype|vs\.?|better than|best cameras?|cameras? of the year|worst|buy(?:ing|er)?|invest|update)\b/i;
const CINEKIT = /\b(?:arri|alexa|arricam|venice(?: 2)?|burano|panavision|panaflex|millennium dxl|red (?:v-raptor|komodo|ranger)|v-raptor|ursa (?:cine|mini)|cinema cameras?|digital cinema camera|film camera|imax (?:film )?camera|cine (?:lens(?:es)?|primes?|zooms?|anamorphic)|cinema (?:lens(?:es)?|primes?|zooms?)|anamorphic (?:lens(?:es)?|primes?|zooms?)|cooke|zeiss (?:supreme|cp\.?3|nano)|signature (?:prime|zoom)|leitz|angenieux|angénieux|petzval|film stock|vision3|eterna 55|kodak|aaton|leica (?:hugo|summilux-c)|skypanel|trueblue|nanlux|creamsource|astera|aputure (?:storm|nova|electro|vega|ls)|pl[- ]mount|sekonic|light meter|kinefinity|pyxis|shx1|rialto|teradek|fiz|follow focus|smallhd)\b/i;
// Channels of people who teach or talk about the craft: "Dolly Zoom" and "Where the Camera Sits" are lessons, not kit
const TEACH = /in depth cine|wandering dp|team deakins|frame (?:&|and) reference|gaffer (?:&|and) gear|meet the gaffer|crafttruck|cullen kelly|mixing light|lowepost|colou?r training|filmmakers academy|american cinematographer|the asc\b|shotdeck|panavision|offset podcast/i;
const COLORIST = /cullen kelly|mixing light|lowepost|colou?r training|offset podcast|colorist society/i;
// Camerimage, the societies' own prizes and the color awards are cinematography awards whatever the headline names
const OWN_AWARD = /camerimage|golden frog|filmlight|colou?r awards?|hpa awards?|\b(?:ASC|BSC|CSC|AFC|ACS|SOC|IMAGO)\b/i;
// "Matt Perren / Craving My British Cowboy": the case studies of British Cinematographer
const CASE = (x, t) => /british cinematographer|cinematography world/i.test(String(x.s || "")) && /^\p{Lu}[\p{L}.'’-]+ [^/•|]{2,40}\s[/•]\s\S/u.test(t);
// Words that belong to shooting films wherever they stand
const SURE = /vistavision|\bACES (?:colou?r|workflow|pipeline|\d)|technocrane|bleach bypass|photochemical|digital intermediate|\b(?:35|65|70) ?mm film\b|\bfilm stocks?\b|colou?r grad(?:e|ing)\b/i;
const SMALL = /\bfirmware\b|\bapps?\b|\bios\b|\bandroid\b|\bipad\b|\biphone\b|\bsmartphone|\bphone\b|\bvivo\b|\bhonor\b|\boppo\b|\bxiaomi\b|\bgalaxy\b|\bmah\b|\bselfie\b|\bstream(?:ing)? (?:deck|kit)|\bswitch(?:er|ing)\b|\busb-?c\b|\biso recording\b|decaster|\bbatter(?:y|ies)\b|\bcard reader\b|\bcfexpress\b|\bssd\b|\bdeals?\b|\bsave (?:big|\$|up)|\bdiscount|\btoday only\b|\bin stock\b|\bpre-?orders?\b|\bsup \d|\bversion \d|\bv?\d+\.\d+(?:\.\d+)? (?:update|released|sup)|\bcamera \d+\.\d|\bplug-?ins?\b|\badobe\b|\bcamera raw\b|\bresolve\b|\bafter effects\b|\bvideo assist\b|\bfx5\b|\bpremiere pro\b|\bfinal cut\b|\bdavinci\b|\bcreator studio\b|\bcreative cloud\b|\bai agent\b|\bphotographers?\b(?!.*\b(?:film|motion|set)\b)|\binstax\b|\bhasselblad\b|\blandscape\b|\bvlog|\bcontent creat|\bosmo\b|\baction cam|\bdrone\b|\binsta360\b|\blivestream|\blive (?:production|event|stream)|\bbroadcast|\bled (?:wall|screen|display|panel)s? (?:manufactur|unveil)|\broe visual\b|\brøde\b|\brode\b|\bdjs?\b|\bchurch|\bcorporate\b|\bspatial audio\b|\bambisonic|\bmicrophone|\bmic\b|\bnanlite\b|\bvela\b|\bclamp\b|\btripod|\bgimbal|\blumix\b|\bmirrorless\b|\bxf lens\b|\bfe \d|\bz9|\beos r\d|\bnews roundup\b|\bweek in review\b|\bin review:|\bcrossword\b/i;
const NOISE = /\bbreakfast at\b|\bwalk-in\b|\binvites you\b|\bannual membership\b|\bbirthday\b|\bshooting stars\b|\bfilm school announces\b|\binvestigation system\b|\bjobs? roundup\b|\bopenings worldwide\b|\bcall for entries\b|\bapply\b.*\b(?:deadline|cost)\b|\bshop\b|\bhoodie|\bt-?shirt|\bmerch\b|\blighting contest\b|\bchristmas lights?\b|\bhome lighting\b|\bdp world\b|\beuropean ?tour\b|\bgolf\b|\bivf\b|\bembryo|\bwedding anniversary\b|\bengagement\b|\bmarriage\b|\bhusband\b|\bwife\b|\bcinema attendance\b|\battendance climbs\b|\bposter auction\b|\bpropstore\b|\bmechanical engineering\b|\bafc-related\b|\bcampus\b|\btraining the next\b|\bfirst virtual production (?:stage|soundstage)|\bopens (?:first )?virtual production\b|\blaunches virtual production\b|\bmotion-picture technology\b|\bbritannica\b|\bhistory of film\b|\bcrash injures\b|\bking tides\b|\bbeauty pageant\b|\breal estate\b|\bgame\b(?=.*shop)|\binnovator of the year\b|\bproducer,? .*award|\bbfi imax number\b|\bopening weekend\b|\bbox office\b|\bflops?\b|\bdonat|\bcity council\b|\barrested\b|\blawsuit\b|\bnet worth\b/i;
const RADIO = /\bkiis\b|\bradio host\b|ben davis (?:&|and) kelly|roll the credits radio|\bnews today\b|venice beach news|\bivf\b|dp world|tour\b.*\bcom$/i;

const INTERVIEW = /\binterview|\bspeaks? (?:on|about|to)\b|\btalks? (?:about|to|through|us)\b|\bconversation|\bq ?& ?a\b|\bon (?:shooting|making|creating|filming|working|bringing|lighting|capturing|experimenting|crafting|visual|finding|lensing|how)\b|\bdiscuss(?:es|ing)?\b|\breveals?\b|\bexplains?\b|\btells?\b|\bshares?\b|\bbreaks? down\b|\bwishes\b/i;
const BTS = /behind[- ]the[- ](?:scenes|shot|camera|lens)|\bbts\b|\bmaking of\b|\bthe making\b|\bhow (?:they|he|she|dp|dop|director|cinematographer|the)\b.*\b(?:shot|filmed|brought|built|lit|made|kept|used|shoots?)\b|\bhow [‘'“"].*\b(?:shot|filmed|made|look)\b|\bfilming the\b|\bon set\b|\bopening (?:shot|scene|battle)\b|\brecreating\b|\bbraved\b|\bto life\b|\bshot (?:on|for|largely|in)\b|\bshoots [‘'“"]/i;
const MASTER = /master ?class|\bworkshop\b|\btutorial\b|\blesson|\bcrash course\b|\bhow to\b|\bhow i\b|\btips?\b|\bguide to\b|\blearn\b|\btechniques?\b|\bcreating an?\b|\bfix(?:es|ing)?\b|\bmistakes?\b/i;
const ANALYSIS = /\banalysis\b|\bvideo essay\b|\bwhy .*\b(?:look|works?|feels?|is|are|chose|scenes?)\b|\bthe (?:visual|look|language) of\b|\branked\b|\bbest (?:film )?cinematography of\b|\bbest[- ]looking\b|\bvisual (?:language|signature|style)|\bcinematic (?:languages?|signature)|\bthree (?:film )?formats\b|\bfour (?:cinematic )?looks\b|\bexplained\b|\bbreakdown\b|\bessay\b/i;
const PROJECT = /\b(?:sets? to|sets? .{3,40} to|tapped to|will|could(?: finally)?) (?:shoot|direct|lens)\b|\bsets? .{3,40} shoot\b|\bproduction (?:underway|begins|starts)|\b(?:begins|starts|wraps) (?:filming|shooting|production)|\bchang(?:es|ing) cinematographer\b|\bis out\b.*\b(?:dp|cinematographer)\b|\breuni\w+ with\b.*\b(?:cinematographer|dp)\b|\bnext (?:film|project)\b|\brescue effort\b|\bshoots? (?:january|february|march|april|may|june|july|august|september|october|november|december)\b/i;
const AWARD = /\boscars?\b|\bacademy award|\bbafta|\bshort-?list|\bpre-?list|\bnomin(?:at|e)|\bnods?\b|\bawards?\b|\bwins?\b|\bwinners?\b|\bprize\b|\bcamerimage\b|\bgolden frog\b|\bhonou?r(?:ed|ee|s)\b/i;

const LIGHTCRAFT = /\bhow (?:to|i) (?:light|shoot|frame|expose|film)\b|\bnight exteriors?\b|\bone light\b|\blighting (?:emotion|a|an|the|for|with|setup|ratio)\b|\bcinematic looks?\b|\bsunset effect\b|\bmasterclass\b|\bnight interior\b|\bday for night\b|\bskin tones?\b|\bwindows? blowing\b/i;

/* ctx.film: RegExp of the films in the running at festivals and awards now; ctx.dop: RegExp of followed cinematographers.
   → { keep, topic, why, hot } topic: interviews | bts | masterclass | analysis | projects | crafts | tech | awards | news */
// Apple episode search also matches hosts and unrelated guests. The collection
// ID survives changes to the episode slug and storefront. Only challenge the
// specific name on that show, and allow explicit cinematography coverage.
const PODCAST_NAMESAKES = new Map([
  ["1517715529", /\bChris Teague\b/i],     // America on the Road
  ["791671205", /\bChris Teague\b/i],      // LA Catholic Morning
  ["1439071126", /\bBen Davis\b/i],        // Ben Davis & Kelly K Show
  ["1171005292", /\bMichael Chapman\b/i],  // The IVF Journey
  ["1412469278", /\bJ\.? Stevens\b/i],     // Harkening Deer (Sean J Stevens)
  ["1788550490", /\bMichael Marshall\b/i], // The Know Rogan Experience
]);

// Tabloid photo shoots can match both a watchlisted name and the craft keyword "shoot".
function celebrityShoot(title) {
  return /\bstrips? off\b/i.test(title) && /\b(?:sexy|steamy|underwear) (?:photo[- ]?)?shoot\b/i.test(title)
    && !/\b(?:cinematograph(?:y|er)|director of photography|Do?P|lighting breakdown|shot by)\b/i.test(title);
}

function podcastNamesake(x, page) {
  if (!page) {
    try { page = new URL(x.u || x.url); } catch { return false; }
  }
  if (page.hostname !== "podcasts.apple.com") return false;
  const show = /\/id(\d+)\/?$/.exec(page.pathname)?.[1];
  const namesake = PODCAST_NAMESAKES.get(show);
  if (!namesake) return false;
  const episode = [x.t || x.title, x.te || x.titleEn, x.x || x.desc || x.snippet, x.xe].join(" ");
  return namesake.test([episode, x.s, x.source, x.f, x.feed, x.n, x.names].join(" "))
    && !/\b(?:cinematography|cinematographers?|director of photography|DoP|camera department|camera movement|lighting breakdown|lensed by|shot (?:by|on|with)|ASC|BSC)\b/i.test(episode);
}

// Portfolio reels and the cast promo that matched "camera featurette" in Making.
// A search label, inherited film crew and description credits are not video evidence.
// Evaluate only headlines. Curated channel feeds can carry terse episode titles.
function videoInScope(x) {
  if (x.m !== "v") return true;
  const t = fold(both(x)).replace(/[-–—_]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t || excludedPromo(x.t) || excludedPromo(x.te)) return false;
  if (/\b(?:baby ?shower|pre ?wedding|wedding ?(?:cinematography|film|teaser|highlights?|full video|videography)|bridal shoot|candid cinematography|music video reaction|reaction (?:to|and|&)|fan (?:film|edit|made)|final footage at the end|studio tour tickets|live filmmaking masterclass|talking head videos?|cinematic videos? for beginners)\b/.test(t)) return false;
  if (/\b(?:wins?|won|nominees? for) (?:the )?best cinematography\b|\bbest cinematography nominees?\b|\b(?:3|three) point lighting\b.*\b(?:cinematic videos?|beginners?|setup|youtube)\b/.test(t)) return false;

  const search = /^(?:youtube|youtu\.be|vimeo)(?:\.com)?$/i.test(x.s || "") ||
    /site:(?:www\.)?(?:youtube|vimeo)\.com/i.test(x.f || "") ||
    (/^(?:gnews|bing)$/.test(x.v || "") && /(?:^|\.)(?:youtube\.com|youtu\.be|vimeo\.com)$/i.test(x.d || ""));
  if (!search) return true;
  if (/\b(?:event cinematography|cast interview|radioinfo|iphone|smartphone|official trailer|reissue trailer|reaction|unboxing|photo dump|fanmade|ad film|chapter \d+|buy now)\b/.test(t)) return false;
  const h = t.replace(/#[\p{L}\p{N}_]+/gu, "").trim();
  const named = (x.n || []).some((n) => {
    const name = fold(n).replace(/[-–—_]+/g, " ").trim();
    return name.includes(" ") && h.includes(name);
  });
  if (named && /\b(?:cinematographer|cinematography (?:with|featurette)|director of photography|dop|asc|bsc|acs|afc|fsf|interview with|conversation|roundtable|masterclass|gaffer|shooting|lensing|digital cinema|filming|lighting|camera|lenses|anamorphic)\b/.test(h)) return true;
  if (/\b(?:cinematographer|director of photography)\b.{3,65}\b(?:on (?:crafting|creating|capturing|shooting|lighting|lensing)|interview)\b/.test(h)) return true;
  const craft = /\b(?:cinematography|cinematographers?|director of photography|gaffer|lighting|camera movement|camera operating|lens choices?|anamorphic|cine lenses|film stock|film lighting|color grading|colour grading|steadicam|snorricam|long take|oner|arri alexa|sony venice|imax|35 ?mm camera|16 ?mm camera)\b/.test(h);
  const insight = /\b(?:breakdown|analysis|explained|deconstructing|case study|video essay|roundtable|interview with|in conversation with|on shooting|on filming|on lighting|on using|how (?:we|they|he|she|the crew)|lens test|camera test|deep dive)\b/.test(h);
  return (craft && insight) ||
    /\b(?:cinematography (?:of|behind) ['“"‘]?|(?:shot|shooting|filmed) (?:on film|for imax|in black and white|on (?:arri|kodak|imax|35mm|16mm))|why .+ (?:uses?|chose) .{0,30}lenses|inside .{0,50}35 ?mm camera)\b/.test(h);
}

function excludedPromo(title) {
  return /\b(?:show|demo|portfolio|(?:cinematography|cinematographer(?:[’\x27]s)?|director of photography|d\.?o?\.?p\.?)(?:[\s–—:/|_-]+(?:commercial|narrative|documentary|music video|20\d\d))?)[\s–—:/|_-]*reels?\b|\bzendaya\s+(?:and|&)\s+her\s+camera\s+featurette\b/i.test(title || "");
}
// Google News can surface annual issue directories before the ASC URL is resolved.
function ascIssueIndex(title, url, translated) {
  const heading = /^\s*\d{4}\s*[·|–—-]\s*American Cinematographer issue archive\s*$/i;
  if (heading.test(title) || (translated && heading.test(translated))) return true;
  if (!/\/magazine_issue\/?\?/i.test(url)) return false;
  try {
    const page = new URL(url);
    return /^(?:www\.)?theasc\.com$/i.test(page.hostname) && /^\/magazine_issue\/?$/i.test(page.pathname)
      && /^\d{4}$/.test(page.searchParams.get("issues"));
  } catch { return false; }
}
// Layer 1 anti-fluff & tabloid blocking (shared policy with config/editorial-priority.json)
const TABLOID_SRC = /\b(?:bollywoodshaadis|zoom\s*tv|zoomtventertainment|news18|pinkvilla|koimoi|bollywood\s*hungama|filmfare|startefacts|tellychakkar|india\s*forums|times\s*now|filmibeat|spotboye|peepingmoon|lehren)\b/i;
const CLICKBAIT_FLUFF = /\bwill\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+return\b|\breacts?\s+to\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?[’']s\s+cameo\b|\bamid\s+legal\s+controvers(?:y|ies)\b|\bthink\s+your\s+tv[’']s\s+acting\s+up\b|\bnetizens\s+react\b|\breflects\s+on\s+plans\s+for\s+sequel\b/i;

// Classify the subject, never the outlet, mount alone or a compatible camera.
const CINE_BODY = /\b(?:cinema (?:line|cameras?)|cinema eos|alexa (?:mini|lf|35|65|265)|arricam|arriflex|panaflex|sony (?:venice|burano)|fx(?:2|3a?|6|9|30)|canon (?:eos )?c(?:50|70|80|100|200|300|400|500|700)|red (?:komodo|v-raptor|ranger)|v-raptor|ursa (?:cine|mini)|pyxis|bmpcc\w*|eterna 55|nikon zr)\b/i;
const CINE_GLASS = /\b(?:(?:cine|cinema|motion picture)[- ](?:[a-z\d.-]+ ){0,3}(?:lens(?:es)?|primes?|zooms?|anamorphics?)|(?:master|ultra|signature|supreme|blackwing7) primes?|cooke (?:s[478]|panchro|sp3|anamorphic)|leitz (?:hugo|elsie)|zeiss (?:cp\.?[23]|supreme|nano prime)|atlas orion|dzofilm vespid|ironglass adapters|ang[eé]nieux optimo|panavision\b.{0,55}\b(?:anamorphic|c-series)|7artisans floral bloom|cine[- ]rehoused)\b/i;
const OPTIC = /\b(?:lens(?:es)?|primes?|zooms?|anamorphics?|viltrox|helios[- ]?44\w*|canon fd|takumar)\b|\d\s*mm\s*(?:[ft]\s*\/?\s*\d|af\b)/i;
const ACCESSORY = /\b(?:accessor(?:y|ies)|gear friday|clears inventory|items for|cages?|monitors?|recorders?|tripods?|gimbals?|batter(?:ies|y)|matte box|follow focus|adapters?|filters?|rigs?|housings?|speed booster|microphones?|firmware|skypanel|nanlux|nanlite|aputure|smallhd|teradek|light meters?|led lights?|light kits?)\b/i;
const PHOTO_SPEC = /\b(?:af|autofocus)\s*\d+\s*mm|\d\s*mm\s*f\s*\/?\s*\d|\b(?:mirrorless|dslr|still[s]? photography|photo lens|hybrid camera)\b/i;
const PRACTICE = /\b(?:used to shoot|shot (?:on|with|by)|was shot|cinematographer explains|cinematographer interview (?:on|about) (?:anamorphic |cine |cinema )?lenses|i built|adapting .+ for|shoot films with|i shoot on|ad film .+crew|on shooting|how .{1,65} (?:shot|lit|filmed)|behind the (?:scenes|shot|lens)|lighting in|camera movement|camera department|lenses behind|used in the filming|cinematographer on)\b/i;
function gearScope(x) {
  const t = both(x).trim(), lead = body(x).slice(0, 220);
  const launch = NEWKIT.test(t) || /\b(?:debuts?|testing|tested|tests?|new|hands on)\b/i.test(t);
  // Explicit lighting field tests for working cinematographers are craft, not product launches.
  if (/\b(?:lighting|lights?)\b/i.test(t) && /\bfield tests? for cinematographers?\b/i.test(t)
      && !/\b(?:launch\w*|announc\w*|unveil\w*|introduc\w*|sale|discount|pre-?order)\b/i.test(t)) return "craft";
  if (/\bnatural light vs artificial light\b/i.test(t)) return "craft";
  if (!launch && (PRACTICE.test(t) || LIGHTCRAFT.test(t))) return "craft";
  if (/\b(?:support for|compact lenses|save \$|on sale|discounts?|in stock|pre-?order|firmware)\b/i.test(t) && (CINE_BODY.test(t) || OPTIC.test(t))) return "reject";
  if (ACCESSORY.test(t.replace(/\bironglass adapters\b/ig, "")) || /\b(?:cineback|camera cage|shoulder rig)\b/i.test(lead) && CINE_BODY.test(t)) return "reject";
  const optics = OPTIC.test(t);
  if (CINE_GLASS.test(t) || optics && /\bT\/?\d(?:\.\d+)?\b/i.test(t) && /anamorphic|lens|prime|zoom|\dmm/i.test(t)) return "gear";
  if (optics && /\b(?:vintage|rehous\w*|helios[- ]?44\w*|canon fd|takumar)\b/i.test(t)) {
    return /\b(?:cinematograph\w*|filmmak\w*|filming|motion picture|cine[- ]mod\w*|(?:rehoused|adapted|used) for cinema|shooting (?:a |on )?film|shot .{1,50} with)\b/i.test(t+" "+lead) ? "gear" : "reject";
  }
  if (PHOTO_SPEC.test(t) || optics && /\b(?:for|on) (?:the |your )?(?:sony |arri |canon )?(?:fx\d+|alexa|cinema cameras?)\b/i.test(t)) return "reject";
  if (optics && !/\bfor (?:the )?(?:cine|cinema) cameras?/i.test(t) && (CINE_GLASS.test(lead) || /\bT\/?\d(?:\.\d+)?\b.*\bPL[- ]mount/i.test(lead))) return "gear";
  if (CINE_BODY.test(t) && !/\b(?:for|on|with) (?:the |your )?(?:\w+ ){0,2}cinema camera/i.test(t) && !(optics && /\b(?:for|on|with)\b/i.test(t))) return "gear";
  if (launch && (optics || /\b(?:cameras?|lighting kit|lights?|gimbal|drone|flash|microphone)\b/i.test(t) || /\b(?:viltrox|arri|canon|nikon|sony|fujifilm|panasonic|leica|sigma|tamron|tilta|dji|blackmagic design)\b/i.test(t)) && !WORKFLOW_I.test(t)) return "reject";
  if (optics && /\b(?:viltrox|lens kit|compact lenses|anamorphic lenses|photo lenses|lenses for)\b/i.test(t)) return "reject";
  return "other";
}

function cineVerdict(x, ctx = {}) {
  const t = both(x), all = t + " " + body(x), src = String(x.s || "") + " " + String(x.d || "") + " " + String(x.u || "");
  const no = (why) => ({ keep: false, topic: "", pillar: "", why, code: NO_CODE[why] || "outside_cinematography", hot: false });
  if (ascIssueIndex(x.t, x.u, x.te)) return no("issue archive");
  if (excludedPromo(t)) return no("promotional reel");
  if (TABLOID_SRC.test(src)) return no("not about cinematography");
  if (CLICKBAIT_FLUFF.test(t)) return no("not about cinematography");
  if (x.mk && !titleContext(x.t||x.te, x.mk, x.n)) return no("ambiguous film title");
  const scope = gearScope(x);
  if (scope === "reject") return no("kit that is not a cinema tool");
  const yes = (v) => {
    if (v.topic === "tech" && scope === "craft") v.topic = "crafts";
    v.pillar = cinePillar(x, v, ctx);
    return v.pillar === "gear_optics" && scope !== "gear" ? no("kit that is not a cinema tool") : v;
  };
  const house = HOUSE.test(src), pure = PURE.test(src) || (x.m === "a" || x.m === "v") && /cinematograph(?:y|ers?|innen)\b/i.test(String(x.s || "")), ft = fold(t);
  // ctx.dop: every followed name; ctx.sure: those not shared with anyone else in the news
  const named = !!(ctx.dop && ctx.dop.test(ft)), sure = !!(ctx.sure && ctx.sure.test(ft));
  const who = WHO.test(t), craft = CRAFT.test(t);
  const film = !!(ctx.film && ctx.film.test(ft));
  if (RADIO.test(src) || /\bkiis (?:fm|1065)\b|\bbreakfast radio\b/i.test(t)) return no("a namesake or a general radio programme");
  if (/britannica|net ?worth|camerimage shop|sklep camerimage|k-pop/i.test(src)) return no("not about cinematography");
  if (NOISE.test(t) && !(who && /interview|oscar/i.test(t))) return no("not about cinematography");
  if (isDeath(x)) return who || named || house ? yes({ keep: true, topic: "news", why: "obituary", hot: false, obit: true }) : no("an obituary of someone else");
  // product news: only tools made for cinema, and only the tool itself (no firmware, apps, phones, deals, broadcast)
  const cinekit = scope === "gear" || CINEKIT.test(t), teach = TEACH.test(src), product = KIT.test(t) && (NEWKIT.test(t) && !(teach && /\b(?:why|how|where|rule|look)\b/i.test(t)) || !who && !craft && !film && !teach);
  const people = named || /\b(?:cinematographer|director of photography|dop|dp)\b/i.test(t);
  const cinecam = /\bcinema cameras?\b|\brialto\b|\bv-?raptor\b/i.test(t) && !/\bfirmware\b|\bapps?\b|\bios\b|\bversion \d|\bhousing\b|\bpre-?order|\bdeals?\b|\bsave\b/i.test(t);
  const lesson = COLORIST.test(src) && /\b(?:how|why|start here|balance|look|colou?r|grad\w*)\b/i.test(t) && !/\b(?:update|released|version)\b/i.test(t);
  if (SMALL.test(t) && !people && !LIGHTCRAFT.test(t) && !lesson && !cinecam) return no("consumer, software or broadcast kit");
  if (scope !== "craft" && (product || scope === "gear") && x.k !== "Interview" && !people && !film && !(craft && house) && !LIGHTCRAFT.test(t)) return cinekit && !/\brumou?rs?\b|\bvs\.?\b|better than|over the\b|\bbest\b.*\bcameras\b|\bworst\b/i.test(t) ? yes({ keep: true, topic: "tech", why: "a cinema tool", hot: false }) : no("kit that is not a cinema tool");
  const award = AWARD.test(t), own = OWN_AWARD.test(t) && (/\b(?:awards?|awarded|nomin\w*|nominees?|winners?|wins?|honou?r\w*|prize|jur(?:y|ies)|competition|line-?up)\b/i.test(t) || who || named);
  if (own && award && !/\b(?:shop|market|badge|actors?|actress|editor|soundscoring|vip)\b/i.test(t)) return yes({ keep: true, topic: "awards", why: "", hot: named || film, people: who || named });
  if (award && !who && !named && !/cinematograph|photograph|camera/i.test(all.slice(0, t.length + 160))) return no("awards news without cinematography");
  // The making of a known film: marked by the gather, which knows who shot it (scripts/lib/making.mjs)
  if (x.mk && (x.n || []).length) return yes({ keep: true, topic: "bts", why: "", hot: true, people: true });
  const context = scope === "craft" && PRACTICE.test(t) && CINEKIT.test(t) || who || cinekit || SURE.test(t) || teach || CASE(x, t) || /\bhow (?:to|i) (?:light|shoot|frame|expose|film)\b|\bnight exteriors?\b/i.test(t) || pure && !KIT.test(t) || named || (craft && (FILMCTX.test(all) || film || house || /cinematography\.com/i.test(src))) || (film && /\b(?:shot|filmed|filming|camera|imax|look|visual|editor|editing|production design|stunt|vfx)\b/i.test(t)) || (house && (FILMCTX.test(all) || x.m === "v" || x.m === "a"));
  if (!context) return no("nothing about how a film is shot");
  // a name shared with someone else: the summary has to speak of film
  if (!who && named && !sure && !pure && !craft && !film && !FILMCTX.test(all)) return no("a namesake");
  const hot = named || film;
  const k = x.k || "";
  let topic = "news";
  if (award && !/interview|podcast/i.test(k) && !INTERVIEW.test(t)) topic = "awards";
  else if (PROJECT.test(t)) topic = "projects";
  else if (k === "Masterclass" || MASTER.test(t)) topic = "masterclass";
  else if (k === "BTS" || BTS.test(t)) topic = "bts";
  else if (k === "Interview" || x.m === "a" || k === "Podcast" || (people || house) && INTERVIEW.test(t)) topic = "interviews";
  else if (k === "Analysis" || ANALYSIS.test(t)) topic = "analysis";
  else if (k === "Project" && !pure) topic = "projects";
  else if (cinekit && !people && !film || /rolling shutter|dynamic range|latitude\b/i.test(t)) topic = "tech";
  else if (craft || LIGHTCRAFT.test(t) || house) topic = "crafts";
  else if (who || named) topic = "news";
  return yes({ keep: true, topic, why: "", hot, people: who || named });
}
const NO_CODE = { "consumer, software or broadcast kit": "reject_consumer_gear", "kit that is not a cinema tool": "reject_consumer_gear", "a namesake": "reject_namesake", "a namesake or a general radio programme": "reject_namesake", "an obituary of someone else": "reject_obituary", "awards news without cinematography": "reject_other_awards", "nothing about how a film is shot": "no_craft_signal", "not about cinematography": "outside_cinematography" };
/* The five subjects of the Cinematography part (24 Dec 2026). A story has exactly one:
   societies_festivals  prizes, nominations and news of the cinematographers' societies and Camerimage
   interviews           a cinematographer or crew member speaking: interview, talk, masterclass, podcast
   workflow_color       film stock, lab, DI, color, LUT and ACES, dailies, virtual production
   gear_optics          cinema cameras, cine lenses and vintage glass used for filmmaking
   case_studies         how a film or a scene was shot, and everything else about the craft */
const CINE_PILLARS = ["case_studies", "interviews", "gear_optics", "workflow_color", "societies_festivals"];
const CINE_PILLAR_LABEL = { case_studies: "Case Studies", interviews: "Interviews", gear_optics: "Gear & Optics", workflow_color: "Film & Color", societies_festivals: "Societies & Honors" };
const SOCIETY_NEWS = /\bcamerimage\b|\bgolden frog\b|\bimago\b|society of (?:\w+ )?(?:cinematographers|camera operators)|cinematographers['’]? (?:guild|society)|\blocal 600\b|\b(?:ASC|BSC|CSC|AFC|ACS|SOC|AIC|BVK)\b (?:awards?|members?|president|board|clubhouse opens|nominat\w+|announces|honou?rs|names|elects|welcomes)|\b(?:joins?|welcomed (?:in)?to|elected|invited (?:in)?to) (?:the )?(?:ASC|BSC|CSC|AFC|ACS|SOC|american society)|lifetime achievement/i;
const WORKFLOW = /colou?rists?\b|\bcolou?r (?:grad\w*|science|management|pipeline|correction|workflow|space|theory)|\bgrading\b|\bACES\b|\bLUTs?\b|digital intermediate|\bDI\b|\bfilm stocks?\b|\bfilm looks?\b|\bcelluloid\b|photochemical|bleach bypass|\bfilm lab|\bdailies\b|virtual production|\bLED (?:volume|stage|wall)|\bfilm (?:print|negative|scan\w*|emulation|grain)\b|\bvision3\b|\bektachrome\b|\bHDR\b|dolby vision|\bshot on film\b|\bshooting (?:on )?film\b|\b(?:super ?)?(?:16|35|65|70|8) ?mm (?:film|prints?|negative|projection)|\bskin tones?\b|\bDITs?\b/;
const WORKFLOW_I = new RegExp(WORKFLOW.source.replace("|\\bDI\\b", ""), "i");
const LESSON = /\bhow (?:to|i)\b|\btutorial\b|\btips?\b|\bguide to\b|\bcrash course\b|\bmistakes?\b|\bfix(?:es|ing)?\b/i;
function cinePillar(x, v, ctx) {
  const t = both(x), flow = WORKFLOW.test(t) || WORKFLOW_I.test(t);
  if (v.obit || v.topic === "awards" || (SOCIETY_NEWS.test(t) && !/\binterview\b|\bon (?:shooting|lighting|filming)\b/i.test(t) && v.topic !== "interviews")) return "societies_festivals";
  if (v.topic === "tech") return flow && !/\b(?:cameras?|lens(?:es)?|primes?|zooms?)\b/i.test(t) ? "workflow_color" : "gear_optics";
  if (v.topic === "interviews" && !(flow && !WHO.test(t) && !(ctx && ctx.dop && ctx.dop.test(fold(t))) && !/\binterview|\bconversation|\btalks?\b|\bq ?& ?a\b/i.test(t) && x.m !== "a")) return "interviews";
  if (flow) return "workflow_color";
  if (v.topic === "masterclass") return LESSON.test(t) && !/master ?class/i.test(t) ? "case_studies" : "interviews";
  return "case_studies";
}
/* Awards news repeats itself: twenty papers report the same nomination of the same person. One story per person and
   week stays, the one from a film or cinematography title first, then the earliest. */
const TRADE = /variety|hollywood reporter|deadline|indiewire|the wrap|screen daily|american cinematographer|the asc|british cinematographer|playlist|awardswatch|petapixel|cined|animation magazine|imago|afcinema|cinematography world/i;
function oneAwardEach(list, ctx = {}, isAward = (x) => cineVerdict(x, ctx).topic === "awards") {
  if (!ctx.dopAll) return list;
  const at = (x) => Date.parse(x.p || x.at) || 0, best = new Map(), drop = new Set();
  for (const x of list) {
    if (!isAward(x)) continue;
    const who = (fold(both(x)).match(ctx.dopAll) || []).map((n) => n.replace(/^[^\p{L}]+/u, ""));
    if (new Set(who).size !== 1) continue; // a round-up of several people is its own story
    const L = best.get(who[0]) || best.set(who[0], []).get(who[0]);
    const near = L.find((y) => Math.abs(at(y) - at(x)) < 7 * 864e5);
    if (!near) { L.push(x); continue; }
    const score = (y) => (TRADE.test(y.s || "") ? 2 : 0) + (y.te ? 0 : 1);
    const win = score(x) > score(near) || score(x) === score(near) && at(x) < at(near) ? x : near;
    if (win === x) L[L.indexOf(near)] = x;
    drop.add(win === x ? near : x);
  }
  return list.filter((x) => !drop.has(x));
}
/* RegExp that finds any of the given names or titles in a folded headline */
function namesRe(list, min = 5, flags = "u") {
  const L = [...new Set(list.map((n) => fold(n).trim()).filter((n) => n.length >= min))].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return L.length ? new RegExp("(?:^|[^\\p{L}\\p{N}])(?:" + L.join("|") + ")(?=$|[^\\p{L}\\p{N}])", flags) : null;
}
/* The names a story is checked against: films of the festivals and awards of this season (data/festivals.json) and the
   followed cinematographers (data/watchlist.json). A one-word title ("Digger") counts only in quotation marks. */
function gateContext(fest, wl, now = Date.now()) {
  const names = (wl && wl.names || []).filter((w) => w && w.name);
  const evs = fest ? (fest.festivals || []).filter((e) => { const t = Date.parse(e.end || e.start); return t > now - 240 * 864e5; }).concat(fest.announced || []) : [];
  const films = new Set();
  evs.forEach((e) => { if (e.media === "TV") return; (e.films || []).forEach((f) => f.t && films.add(f.t)); (e.cats || []).forEach((c) => { if (/cinematograph|camera|photograph|frog/i.test(c.a || "")) (c.n || []).forEach((n) => n.t && films.add(n.t)); }); });
  const many = [], one = [];
  films.forEach((t) => (/\s/.test(t.trim()) && t.length > 7 ? many : one).push(t));
  const q = one.map((n) => fold(n).trim()).filter((n) => n.length > 2).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const m = namesRe(many, 6), src = [m && m.source, q.length ? "[‘'“\"](?:" + q.join("|") + ")[’'”\"]" : ""].filter(Boolean);
  // a surname shared by half a country is no proof on its own
  const common = /^(?:kim|lee|park|choi|jung|wang|li|zhang|chen|liu|nguyen|singh|kumar|john|michael|ben|david|james) \S+$/;
  return { film: src.length ? new RegExp(src.join("|"), "u") : null, dop: namesRe(names.map((w) => w.name), 7), dopAll: namesRe(names.map((w) => w.name), 7, "gu"),
    sure: namesRe(names.filter((w) => !(w.hints || []).some((h) => !/^[a-z]{2}(-[A-Za-z]{2})?:/.test(h)) && !common.test(fold(w.name))).map((w) => w.name), 7) };
}
const CINE_TOPICS = ["interviews", "bts", "masterclass", "analysis", "projects", "crafts", "awards", "tech"];
export { videoInScope, gearScope, celebrityShoot, podcastNamesake, ascIssueIndex, excludedPromo, isDeath, fold, oneDeathEach, oneAwardEach, cineVerdict, namesRe, gateContext, CINE_TOPICS, CINE_PILLARS, CINE_PILLAR_LABEL, cinePillar };
