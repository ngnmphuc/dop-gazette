// filmpillars.js: the six subjects of Film News (26 Dec 2026). A story has exactly one, or none and then it is not
// Film News: production, craft, interviews, festivals, criticism and Industry News. Scripted, notable TV work is
// eligible; reality, talk-show and recap coverage remains excluded by the gather gate.
// One set of rules for the pages (tabs, Home blocks) and for the gather. Pure functions, no DOM, no imports.
var PILLARS = ["production", "craft", "interviews", "festivals", "criticism", "industry"];
var PILLAR_LABEL = { production: "Production", craft: "Craft & BTS", interviews: "Interviews", festivals: "Festivals", criticism: "Criticism", industry: "Industry News" };

// Section of the publisher's own site → subject (config/filter-v4.json filmNews.positiveUrlPath lists the same words)
var PATH_PILLAR = {
  "behind-the-screen": "craft", "production-value": "craft", "making-of": "craft", craft: "craft", crafts: "craft", artisans: "craft", "below-the-line": "craft", editing: "craft", "production-design": "craft",
  "behind-the-lens": "interviews", "filmmaker-toolkit": "interviews", interviews: "interviews", interview: "interviews", "q-and-a": "interviews",
  criticism: "criticism", reviews: "criticism", "movie-reviews": "criticism", "film-reviews": "criticism", essays: "criticism", journal: "criticism", "great-movies": "criticism",
  festivals: "festivals", "festivals-and-awards": "festivals",
  industry: "industry", "industry-news": "industry", business: "industry", market: "industry", markets: "industry", policy: "industry", distribution: "industry", exhibition: "industry"
};
function pathPillar(url) {
  var p = "";
  try { var u = new URL(url); if (/(^|\.)news\.google\.com$/.test(u.hostname)) return ""; p = u.pathname.toLowerCase(); } catch (e) { return ""; }
  var s = p.split("/").filter(Boolean).slice(0, -1);
  // An awards section kept under "industry" (thewrap.com/industry-news/awards, indiewire.com/awards/industry) is not
  // business news: conversations about the season's films, or the awards themselves
  if (s.indexOf("awards") > -1 && (s.indexOf("industry") > -1 || s.indexOf("industry-news") > -1)) {
    var slug = p.split("/").filter(Boolean).pop() || "";
    return !/(?:^|-)interview(?:-|$)/.test(slug) ? "festivals" : /(?:^|-)(?:production-design|costumes?|vfx|visual-effects|make-?up|sound|editing|editor|cinematograph\w*|puppet\w*)(?:-|$)/.test(slug) ? "craft" : "interviews";
  }
  for (var i = s.length - 1; i >= 0; i--) if (Object.prototype.hasOwnProperty.call(PATH_PILLAR, s[i])) return PATH_PILLAR[s[i]];
  return "";
}

var REVIEW = /^[^|]{0,110}\breview\b\s*(?::|\||–|—|-|$)|^(?:film |movie |short film )?(?:review|critique|kritik|cr[ií]tica)\s?[:|]|\|\s*(?:film |movie |cannes |venice |berlin |sundance )?review\b|\breview(?:ed|s)?:|\bfirst reactions\b|\breviews (?:praise|are in)\b|レビュー|리뷰/i;
var TALK = /\binterview(?:s|ed)?\b|\bq ?(?:&|and|\+) ?a\b|\bin conversation\b|\bconversations? with\b|\bmaster ?class\b|\bfilmmaker toolkit\b|\broundtable\b|インタビュー|対談|인터뷰|entrevista|entretien/i;
var CRAFT_TABLE = /\bcraft(?:s|speople)? roundtable\b/i;
var BTS = /\bmaking[- ]of\b|\bbehind[- ]the[- ]scenes\b|\bbts\b|\bset (?:report|visit)\b|\bon the set of\b|\bhow (?:the |a )?(?:\S+ ){0,3}(?:directors?|filmmakers?|writers?|team|crew|producers?)\b|\b(?:filmmaker|production|shooting|director)(?:['’]s)? diar(?:y|ies)\b|\bbreak(?:s|ing)? ?down\b|\bread the (?:script|screenplay)\b|\bfyc scripts?\b|\bhow .{2,90}(?:\bwas|\bwere|\bgot|['’]s team|\bcreated|\bbuilt|\bdesigned|\bedited|\bscored|\bshot|\bfilmed|\bmade|\bturned|\bwrote|\bcrafted|\bfound|\bbrought|\bbecame|\bbecomes|\bturns|\bcaptures?|\buses|\bfinds|\bhelped|\bbuilds|\bbrings|\bused|\bcaptured|\bwrangled)\b|\bshot on (?:film|35mm|16mm|65mm|70mm|super)|\bvistavision\b|メイキング|메이킹/i;
var TRADE = /\b(?:production design\w*|art direct(?:or|ion)|set decorat\w*|costume design\w*|costum(?:es|ing|er)|wardrobe|stop-motion|make-?up|hair ?styl\w*|hair and make-?up|prosthetics?|film edit(?:or|ing)|editors?|editing|edited|sound (?:design\w*|mix\w*|edit\w*|team)|re-recording|foley|(?:film|movie|original|musical) scores?|scoring|scores? (?:by|for)|scores? of|composers?|music (?:producers?|supervisors?|editors?|editing)|soundtracks?|colou?r (?:grad\w*|ist)|colou?rists?|visual effects|vfx|special effects|practical effects|stunts?(?: coordinator)?|storyboards?|poster (?:design\w*|art)|screenwriting|screenplays?|cinematograph\w*|director of photography|dops?|location manag\w*|casting directors?|animators?|animation (?:team|process)|puppet\w*|miniatures?|documentary (?:filmmaking|craft|ethics|practice)|archive producers?|intimacy coordinators?|choreograph\w*|below[- ]the[- ]line|artisans?)\b/i;
// A person on a film or on a way of working: "Lee Chang-dong and Jeon Do-yeon on 'Possible Love'", "X Talks Y"
var SOFT = /(?<!in )\b(?:talks?|discuss(?:es)?|explains?|reflects?(?: on)?|opens up|recalls?|looks back)\b|\bon (?:\p{L}{3,}ing|why|how|what|his|her|their|the)\b|\s•\s/iu;
// "Eman Pradipta on Bara", "… on ‘Possible Love’", "… with Director Mike Leigh" (case-sensitive: names)
var NAME_ON = /^[\p{Lu}](?:[\p{L}.-]|[’'](?!s\b))+(?:,? (?:and |& )?[\p{Lu}](?:[\p{L}.-]|[’'](?!s\b))*){1,7} [Oo]n [\p{Lu}‘'“"]|[\p{L}’'.-]+ [Oo]n [‘'“"][\p{Lu}\p{N}]|\bwith (?:[Dd]irectors?|[Ff]ilmmakers?|[Cc]inematographers?|[Ee]ditors?|[Ww]riters?|[Cc]omposers?) [\p{Lu}]|\b(?:Co-?)?(?:Directors?|Filmmakers?|Stars?|Writers?|Producers?|Screenwriters?) [Oo]n [\p{Lu}]/u;
// An actor's casting counts only with the director whose film it is: "Joins Zendaya in Alex Garland’s Untitled…"
var DIRECTOR_FILM = /[\p{Lu}][\p{L}.-]+ [\p{Lu}][\p{L}.-]+(?:[’'](?:s)? )(?:[‘'“"]|(?:Next|New|Untitled|Upcoming|Latest|next|new|untitled|upcoming)\b)|\bin (?:[\p{Lu}][\p{L}.-]+ ){2,3}(?:Pic|Film|Movie|Feature|film|movie)\b/u;
var CASTS = /\b(?:casts?|star(?:s|ring)?|leads?|joins?|confirmed|reunit\w*|to reunite|eyed|topline)\b/i;
var INDUSTRY_CONTEXT = /\b(?:film|films|movie|movies|cinema|cinemas|theatrical|screen|studios?|production compan(?:y|ies)|film compan(?:y|ies)|distributor|distributors|exhibitors?|streamers?|streaming platforms?|television|tv|entertainment|media group|netflix|paramount|disney|warner bros|sony pictures|amazon mgm|universal pictures|apple tv|mubi|a24|neon|lionsgate|focus features|searchlight|film nation|studiocanal|cineworld|regal cinemas|odeon|skydance|mediawan|banijay|iatse)\b/i;
var INDUSTRY_EVENT = /\b(?:industry report|market report|market analysis|market outlook|merger|merges|merged|acquir\w*|acquisition|takeover|invest(?:s|ed|ing|ors?|ments?)?|venture capital|(?:new|expand\w*|announce\w*|strategic|via|enters?|forms?|signs?|unveils?|launch\w*)\b[^|]{0,60}\bpartnership|joint venture|strategic alliance|funding|financing|film fund|tax credits?|tax incentives?|rebates?|production incentives?|film policy|cinema policy|film legislation|screen legislation|censorship|regulat\w*|lawmakers|film commission|name(?:s|d)? .{0,50}(?:ceo|chief|president|head of)|appoint\w* .{0,50}(?:ceo|chief|president|head of)|steps down as (?:ceo|chief|president)|executive appointment|tentative deal|union agreement|closes? .{0,30}(?:cinemas?|theat(?:er|re)s?)|cinema closures?|theater closures?|theatre closures?|restructur\w*)\b/i;
// Someone takes, leaves or changes a leading post at a screen company or body: "X Joins Mubi as Chief Content Officer",
// "Warner Bros. Film Chief X Exits". Not a jury, not a character, not a head of state.
var POST = /\b(?:c[eof]o|chief (?:[\w-]+ ){1,3}officer|(?:co-)?chiefs?|(?:co-)?president|(?:co-)?chair(?:man|woman|person)?|(?:co-)?heads? of|executive vice president|evp|managing director|general manager)\b/i;
var POST_MOVE = /\b(?:names?|named|appoints?|appointed|promotes?|promoted|elevates?|elevated|upped|ups|becomes?|joins?|joining|hires?|hired|taps?|tapped|steps? down|stepping down|exits?|exiting|departs?|departing|leaves|leaving|resigns?|retires?|succeeds?|replaces?|ousted)\b/i;
var SCREEN_BODY = /\bpath[eé](?![\p{L}\w])|\b(?:gaumont|imax|amc|cinemark|criterion|janus films|legendary|blumhouse|sony|amazon|apple|universal|hbo|hulu|bfi|motion picture association|mpa|academy|cnc|kofic|screen (?:australia|ireland|nsw|scotland)|telefilm|vue|picturehouse|curzon|fremantle|plan b|annapurna|black bear|bleecker street|ifc|magnolia|sideshow|metrograph|letterboxd|panavision|arri|dolby|technicolor|company 3)\b/iu;
function execMove(title) {
  var t = String(title || "").replace(QUOTED, " ");
  return POST.test(t) && POST_MOVE.test(t) && (INDUSTRY_CONTEXT.test(t) || SCREEN_BODY.test(t)) && !/\b(?:jury|juror|plays?|playing|stars?|starring|role|white house|u\.?s\.? president|president (?:trump|biden|macron|obama))\b/i.test(t);
}
// Cinemas and policy by their other names
var SCREEN_TRADE = /\b(?:film|screen|cinema|movie)[^|]{0,24}\b(?:tax relief|levy|quota|subsid(?:y|ies))\b|\b(?:cinemas?|theat(?:er|re)s?|large-format|screens?)\b[^|]{0,50}\b(?:expan(?:ds?|sion)|rollout|to open \d+)\b|\bexpands?\b[^|]{0,50}\b(?:large-format|cinemas|movie theat(?:er|re)s|cinema screens|screens)\b/i;
function screenTrade(title) { return execMove(title) || SCREEN_TRADE.test(String(title || "")); }
var MERGER = /\b(?:merger|takeover)\b/i;
var TV_CRAFT = /\b(?:showrunners?|writers? room|series cinematograph\w*|television cinematograph\w*|director of photography|cinematograph\w*|production designers?|costume designers?|editors?|composers?|lighting|camera movement|behind[- ]the[- ]scenes|making of|one take|visual effects|vfx|sound design)\b/i;
var TV_WORK_CONTEXT = /\b(?:tv|television|series|season|episode|miniseries|limited series|showrunner|pilot)\b/i;
var TV_PRODUCTION = /\b(?:series order|ordered|greenlit|renewed|renewal|season \d+|premiere date|season premiere|season finale|pilot|spinoff|spin-?off|wraps? filming|wrapped filming|begins? filming|starts? filming|principal photography|first look|trailer|teaser|release date|casts?|casting|joins?|stars? in|to star|to lead|reunites?|announces? the cast)\b/i;
var ROLE_NAME = /\b(?:Filmmaker|(?:Co-?)?Director|(?:Co-?)?Writer|Writer[-/ ]Director|Screenwriter|Producer)s? [\p{Lu}][\p{L}.’'-]+ [\p{Lu}]/u;
var QUOTED = /[‘“"][^’”"]{2,70}[’”"]/g;
// "Says", "reveals", "shares": an interview only when the headline is about the film and its making
var SAYS = /\b(?:says?|reveals?|shares?|tells|speaks?|details?|breaks? (?:his|her|their) silence)\b/i;
var MAKING = /\b(?:films?|movies?|cinema|direct\w*|filmmak\w*|scripts?|screenplay|shoot\w*|scenes?|sequel|adapt\w*|ending|roles?|character)\b/i;
var PEOPLE = /\b[\p{Lu}][\p{L}'’.-]+ [\p{Lu}][\p{L}'’.-]+/u;
// A new project under way
var PROJECT = /\b(?:to|will|set to|tapped to|in talks to) (?:direct|helm|write and direct|co-direct|lens|shoot|score|edit|produce)\b|\b(?:sets?|reveals?|plots?|lines? up|preps?|preparing|unveils?|announces?|confirms?|begins?|plans?|starts?|finds?) (?:\S+ ){0,4}?(?:next|new|debut|first|second|third|follow-?up|upcoming)\b[^|]{0,30}\b(?:film|movie|feature|pic|project|documentary|directorial)\b|\bnext (?:film|movie|feature|project|directorial)\b|\bfollow-?up (?:film|feature|to)\b|\b(?:begins?|began|starts?|started|wraps?|wrapped|kicks? off|rolls? on|underway on|completes?|completed|enters?|entered) (?:on )?(?:filming|shooting|production|principal photography|lensing|post-?production|cameras)\b|\bcameras (?:roll|rolling)\b|\bprincipal photography\b|\b(?:now |currently )?in (?:pre-?|post-?)?production\b|\bgreen-?lights?\b|\bgreenlit\b|\bgreen light\b|\bfilming (?:in|on|begins|starts|wraps|underway)\b|\bwraps? (?:on|shoot|filming)\b|\bdirectorial debut\b|\bmov(?:es|ing) forward\b|\bin (?:development|the works)\b|\bdevelop(?:s|ing)\b|\b(?:boards|joins|tapped for|hired for|attached to)\b[^|]{0,70}\b(?:as (?:director|writer|cinematographer|composer|editor|dp|producer)|director|cinematographer|screenwriter|to direct|to write)\b|クランクイン|クランクアップ|監督最新作|크랭크인|크랭크업|촬영 (?:시작|돌입|종료)|comienza (?:el )?rodaje|inicia (?:el )?rodaje|tournage/i;
var PROJECT_SOFT = /\b(?:adaptation|adapt(?:s|ing)?|remake|reboot|sequel|prequel|biopic|trilogy|spin-?off|directs|directed by|directing|helmed|helming|co-?productions?|project|script|first look|first[- ]image|teaser|trailer|new (?:film|movie|feature|documentary)|debut feature|feature debut|spec(?: script)?|pitch|to reunite|reunit(?:es|ing))\b|予告|特報|예고편|신작/i;
var FEST = /\b(?:cannes|croisette|berlinale|berlin(?: film)? (?:festival|competition)|venice|locarno|sundance|tiff|toronto|telluride|rotterdam|iffr|karlovy vary|san sebasti[aá]n|busan|biff|tribeca|sxsw|nyff|bfi london|annecy|idfa|hot docs|cph:dox|camerimage|thessaloniki|tallinn|black nights|sitges|fantastic fest|fantasia|palm springs|gij[oó]n|mar del plata|true\/false|visions du r[eé]el|doc(?:umentary)? fortnight|directors['’] fortnight|critics['’] week|slamdance|ventana sur|film bazaar|iffi|iffk|fidmarseille|viennale|clermont-ferrand|marrakech|red sea (?:film|international)|torino|cinemart|les arcs|film ?fest(?:ival)?s?|festivals?|cin[eé]ma du r[eé]el|asc awards?|bsc awards?|csc awards?|american society of cinematographers|british society of cinematographers|ace eddies?|art directors guild|adg awards?|costume designers guild|cdga?|cinema audio society|cas awards?|ves awards?|visual effects society|mpse|oscars?|emmys?|emmy awards?|television academy|bafta television|bafta tv|tca awards?|television critics association|peabody awards?|critics choice television|critics choice tv|oscar race|academy awards?|bafta(?:s)?|golden globes?|c[eé]sars?|goyas?|lumi[eè]res?|european film awards?|efas?|(?:independent )?spirit awards?|gothams?|bifas?|critics['’]? (?:choice|circle|association|awards?)|film critics|national board of review|afi (?:awards?|top)|nyfcc|lafca|cinema eye|ida documentary awards?|golden horse|blue dragon|asian film awards?|apsa|aactas?|asia pacific screen|satellite awards?|astra (?:film )?awards?|dga awards?|wga awards?|pga awards?|sag awards?|awards? season|fyc)\b|映画祭|영화제|映画賞|영화상|青龍|日本アカデミー賞/i;
var PRIZE = /\b(?:nominat\w*|nominees?|short-?list\w*|long-?list\w*|wins?|won|winners?|awards?|awarded|prizes?|honou?r(?:s|ed|ee)?|tribute|jury|jurors?|line-?ups?|selection|selected|competition|opening (?:night )?film|closing (?:night )?film|opens? .{0,40}fest\w*|closes? .{0,40}fest\w*|world premieres?|program(?:me|mers?)?|sidebar|slate|dispatch|report|diary|coverage|palme|golden (?:lion|bear|leopard|shell|frog|globe)|silver (?:lion|bear)|artistic director|festival director|best (?:picture|film|director|cinematography|documentary|screenplay|international|animated|editing|score|sound|costume|production design|visual effects))\b|受賞|ノミネート|수상|후보/i;
var ESSAY = /\b(?:essays?|video essays?|analysis|appreciation|retrospectives?|revisit\w*|reconsider\w*|auteurs?|mise-en-sc[eè]ne|film criticism|film theory|close reading|[’'”"] at \d{2}\b|at \d{2}:|\d+ years (?:later|on|after)|ode to|in praise of|on the (?:cinema|films) of|book review|the year in|why .{5,90}(?:matters|works|endures|still|is|are)|meaning of|portrait of|profile|eulogy|reflections on|criticism)\b/iu;

/**
 * The subject of a film-press story.
 * x: { title (English when there is one), original, url, hint (subject a source is known for) }
 * Returns { pillar, by: "headline" | "path" | "source" | "" }
 */
function pillarOf(x) {
  var t = [x.title, x.original && x.original !== x.title ? x.original : ""].filter(Boolean).join(" | "), path = pathPillar(x.url || "");
  if (!t) return { pillar: "", by: "" };
  var r = function (p, by) { return { pillar: p, by: by || "headline" }; };
  if (MERGER.test(t) && INDUSTRY_CONTEXT.test(t)) return r("industry"); // "… Merger Clears EU Review" is no film review
  if (REVIEW.test(t)) return r("criticism");
  // "Oscar-winning director X", "Cannes winner Y": a description of a person or a film, not awards news
  var f = t.replace(/\b(?:oscars?|emmy|bafta|golden globe|academy award|palme d['’]or|cannes|venice|berlin(?:ale)?|sundance|locarno|award)[®-]?[- ](?:winner|winning|nominee|nominated|short-?listed|qualified|qualifying|contender|hopeful|buzzed)\b(?!s)(?=\s+[‘'“"\p{L}])/giu, " ");
  var fest = FEST.test(f), prize = PRIZE.test(f);
  if (CRAFT_TABLE.test(t)) return r("craft");
  if (TALK.test(t) && !(fest && /\b(?:nominat\w*|short-?list\w*|wins?|won|winners?|line-?ups?|jury)\b/i.test(t))) return r("interviews");
  if (/\bessays?\b/i.test(t)) return r("criticism");
  // Filed under the publisher's own interviews: "Robert Eggers on … Why Focus Was ‘Very Courageous to Greenlight’…"
  if (path === "interviews") return r("interviews", "path");
  if (PROJECT.test(t) && !(fest && prize && /\b(?:wins?|won|winners?|nominat\w*|line-?ups?|opens?|competition)\b/i.test(t))) return r("production");
  if (fest && prize) return r("festivals");
  if ((INDUSTRY_EVENT.test(t) && INDUSTRY_CONTEXT.test(t)) || screenTrade(t)) return r("industry");
  if (TV_WORK_CONTEXT.test(t) && /\bname(?:s|d)?\b[^|]{0,70}\bshowrunner\b/i.test(t)) return r("production");
  if (TV_WORK_CONTEXT.test(t) && TV_CRAFT.test(t)) return r("craft");
  if (TV_WORK_CONTEXT.test(t) && TV_PRODUCTION.test(t)) return r("production");
  if (/\b(?:trailer|teaser)\b/i.test(t)) return r("production");
  if (path) return r(path, "path");
  if (BTS.test(t) || TRADE.test(t)) return r("craft");
  if (PEOPLE.test(t) && !/\bupdates? on\b/i.test(t) && (NAME_ON.test(t) || SOFT.test(t.replace(QUOTED, " ")) || (SAYS.test(t) && MAKING.test(t)))) return r("interviews");
  if (fest || (prize && /\b(?:awards?|association|society|critics|journalists|guild)\b/i.test(f)) || /\b(?:cannes|venice|berlin|sundance|locarno|toronto|rotterdam)-bound\b/i.test(t)) return r("festivals");
  if (ESSAY.test(t) || /\b(?:[Cc]inema|[Ff]ilms|[Ww]ork|[Ww]orlds?|[Aa]rt|[Ll]egacy|[Ll]anguage|[Pp]olitics|[Pp]oetics) of [\p{Lu}]/u.test(t)) return r("criticism");
  if (PROJECT_SOFT.test(t)) return r("production");
  if (DIRECTOR_FILM.test(t) && CASTS.test(t)) return r("production");
  if (ROLE_NAME.test(t)) return r("interviews");
  if (/\bbest (?:picture|director|cinematography|documentary|screenplay)\b/i.test(t) && prize) return r("festivals");
  if (x.hint && PILLARS.indexOf(x.hint) > -1) return r(x.hint, "source");
  return { pillar: "", by: "" };
}

/* ---------- Wave 2: Redesigned Film News (6 sub-tabs) & TV News (3 sub-tabs) + Legacy Migration ---------- */
var NEWS_SUBTABS = ["production", "craft", "interviews", "awards_festivals", "reviews", "box_office"];
var NEWS_SUBTAB_LABEL = {
  production: "Production",
  craft: "Craft",
  interviews: "Interviews",
  awards_festivals: "Awards & Festivals",
  reviews: "Reviews",
  box_office: "Box Office",
};
var TV_NEWS_SUBTABS = ["series_news", "craft_interviews", "awards_reviews"];
var TV_NEWS_SUBTAB_LABEL = {
  series_news: "Series & News",
  craft_interviews: "Craft & Interviews",
  awards_reviews: "Awards & Reviews",
};
var BOX_OFFICE_RE = /\bbox[- ]office\b|opening weekend|weekend (?:gross|box|ticket|haul|tally)|\bgrosse[sd]\b|ticket sales|\badmissions\b|\bdomestic gross\b|\bglobal gross\b|\bworldwide gross\b|\bcinema[sc]ore\b|\bper[- ]theater average\b/i;
var BOX_OFFICE_DOM = /(^|\.)(boxofficepro\.com|the-numbers\.com|boxofficemojo\.com|boxofficevietnam\.com|comscore\.com)$/i;
var BOX_OFFICE_PATH = /\/box-?office(?:\/|$)/i;

function isBoxOfficeStory(x) {
  if (!x) return false;
  var text = [x.te, x.t, x.title, x.original].filter(Boolean).join(" ");
  if (BOX_OFFICE_RE.test(text)) return true;
  var u = String(x.u || x.url || "");
  if (BOX_OFFICE_PATH.test(u)) return true;
  try {
    var h = u ? new URL(u).hostname.replace(/^www\./, "") : String(x.d || "");
    if (BOX_OFFICE_DOM.test(h)) return true;
  } catch (e) {}
  return false;
}

/**
 * Map any Film News story (current or legacy archived category) to one of the 6 Film News sub-tabs:
 *   production | craft | interviews | awards_festivals | reviews | box_office
 * Legacy migrations:
 *   criticism -> reviews
 *   festivals / awards -> awards_festivals
 *   industry -> box_office (if box-office related) else production
 */
function filmNewsTabOf(x, rawPillar) {
  var aiTab = String((x && x.ai && x.ai.newsTab) || (x && x.newsTab) || "").toLowerCase().trim();
  if (NEWS_SUBTABS.indexOf(aiTab) >= 0) return aiTab;
  var raw = String(rawPillar || (x && x.ai && x.ai.p) || (x && x.pillar) || "").toLowerCase().trim();
  if (!raw && x) {
    raw = pillarOf({ title: x.te || x.t || x.title || "", original: x.t || x.original || "", url: x.u || x.url || "" }).pillar;
  }
  if (raw === "box_office" || raw === "box-office" || raw === "boxoffice" || isBoxOfficeStory(x)) return "box_office";
  if (raw === "criticism" || raw === "reviews" || raw === "review") return "reviews";
  if (raw === "festivals" || raw === "awards" || raw === "awards_festivals" || raw === "awards-festivals") return "awards_festivals";
  if (raw === "craft" || raw === "crafts") return "craft";
  if (raw === "interviews" || raw === "interview") return "interviews";
  if (raw === "industry" || raw === "industry-news" || raw === "production") return "production";
  return "production";
}

/**
 * Map any TV News story (current or legacy archived category) to one of the 3 TV News sub-tabs:
 *   series_news | craft_interviews | awards_reviews
 */
function tvNewsTabOf(x, rawPillar) {
  var aiTab = String((x && x.ai && x.ai.tvTab) || (x && x.tvTab) || "").toLowerCase().trim();
  if (TV_NEWS_SUBTABS.indexOf(aiTab) >= 0) return aiTab;
  var raw = String(rawPillar || (x && x.ai && x.ai.p) || (x && x.pillar) || "").toLowerCase().trim();
  if (!raw && x) {
    raw = pillarOf({ title: x.te || x.t || x.title || "", original: x.t || x.original || "", url: x.u || x.url || "" }).pillar;
  }
  if (raw === "craft" || raw === "crafts" || raw === "interviews" || raw === "interview" || raw === "craft_interviews") return "craft_interviews";
  if (raw === "festivals" || raw === "awards" || raw === "awards_festivals" || raw === "criticism" || raw === "reviews" || raw === "awards_reviews") return "awards_reviews";
  return "series_news";
}

export { execMove, screenTrade, PILLARS, PILLAR_LABEL, PATH_PILLAR, pathPillar, pillarOf, NEWS_SUBTABS, NEWS_SUBTAB_LABEL, TV_NEWS_SUBTABS, TV_NEWS_SUBTAB_LABEL, isBoxOfficeStory, filmNewsTabOf, tvNewsTabOf };
