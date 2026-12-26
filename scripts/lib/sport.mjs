// Sport detector shared by the cinematography gate (classify.mjs screen / screenStored) and the Film News gate
// (film-news.mjs filmNewsCheck, classify.mjs filmGate). 13 Dec 2026: "Hertha BSC – Darmstadt 98 – live · stream ·
// lineups | 2. Bundesliga | All Football" and three "BSC Young Boys …" pages from dongqiudi.com reached the
// cinematography stream through an "Awards: BSC Awards" search ("BSC" read as the British Society of
// Cinematographers); Deadline's "Jeff Bezos & … Buy Into English Football Giants Liverpool" reached Film News (the
// old sport list had no "football").
// A sport story stays out of both lanes unless it is a screen work about sport (a documentary, a biopic, a drama, a
// series named as such) or names cinematography; the outlet, the search query or a society acronym never keeps it.

// Sports outlets and score/live pages: never film or cinematography news
export const SPORT_DOM = /(^|\.)(dongqiudi\.com|allfootball\.app|allfootballapp\.com|livescore\.com|livescores?\.\w+|espn\.[a-z.]+|espncricinfo\.com|cricbuzz\.com|goal\.com|skysports\.com|bleacherreport\.com|transfermarkt\.[a-z.]+|sofascore\.com|flashscore\.[a-z.]+|fotmob\.com|whoscored\.com|besoccer\.com|footmercato\.net|football365\.com|football\.london|90min\.com|onefootball\.com|sportskeeda\.com|cbssports\.com|foxsports\.com|nbcsports\.com|si\.com|theathletic\.com|marca\.com|as\.com|mundodeportivo\.com|sport\.es|gazzetta\.it|corrieredellosport\.it|tuttosport\.com|lequipe\.fr|kicker\.de|sport1\.de|sportbild\.bild\.de|bola\.net|bolasport\.com|bola\.okezone\.com|thethao247\.vn|bongda\.com\.vn|bongdaplus\.vn|thethaovanhoa\.vn|webthethao\.vn|zingnews\.vn\/the-thao|sports\.sina\.com\.cn|sports\.qq\.com|hupu\.com|zhibo8\.cc|sportsseoul\.com|sports\.donga\.com|sports\.khan\.co\.kr|sports\.chosun\.com|sponichi\.co\.jp|nikkansports\.com|hochi\.news|sanspo\.com|daily\.co\.jp\/(?:baseball|soccer)|nba\.com|nfl\.com|mlb\.com|nhl\.com|uefa\.com|fifa\.com|premierleague\.com|laliga\.com|bundesliga\.com|formula1\.com|motogp\.com|atptour\.com|wtatennis\.com|pgatour\.com|olympics\.com)$/i;

// Leagues, competitions, positions and match vocabulary (English and the languages the searches use)
const SPORT_WORDS = [
  // football
  "football clubs?", "esporte clube", "futebol clube", "clube", "club de f[uú]tbol", "sporting club", "atl[eé]tico", "football giants?", "football teams?", "football matches?", "football league", "soccer", "f[uú]tbol", "futebol", "calcio", "footballers?",
  "premier league", "la liga", "laliga", "serie a", "bundesliga", "2\\. bundesliga", "ligue 1", "eredivisie", "primeira liga", "super lig",
  "swiss super league", "chinese super league", "saudi pro league", "indian super league", "a-league", "j1 league", "j\\.? ?league", "k league", "v\\.?league",
  "mls", "champions league", "europa league", "conference league", "copa (?:del rey|am[eé]rica|libertadores|sudamericana)", "fa cup", "carabao cup", "community shield",
  "world cup qualif\\w*", "(?:men|women)['’]s world cup", "fifa", "uefa", "aff cup", "asean cup", "sea games", "asian games", "asian cup", "ballon d['’]or", "golden boot",
  "striker", "midfielder", "defender signs?", "goalkeeper", "winger", "head coach", "manager sacked", "sacks? (?:the )?(?:manager|coach)",
  "relegation", "promoted to the", "transfer (?:window|fee|news|target|saga|bid)", "completes? (?:a )?(?:\\w+ )?transfer", "loan move", "signs? (?:a )?new contract",
  "hat-?trick", "penalty shoot-?out", "own goal", "clean sheet", "red card", "yellow card", "stoppage time", "injury time", "added time", "starting xi", "starting line-?ups?",
  "line-?ups", "kick-?off(?: time)?", "h2h", "match (?:report|preview|prediction|recap|result|highlights|day)", "matchday", "match-?week", "derby day",
  "live (?:score|scores|commentary)", "goals and key moments", "score prediction", "betting tips", "odds and predictions", "tv channel",
  "league table", "league standings", "semi-?finals?", "quarter-?finals?", "round of 16", "group stage", "knockout stage",
  // other sports
  "nba", "nfl", "mlb", "nhl", "wnba", "ncaa", "super bowl", "world series", "stanley cup", "quarterback", "touchdown", "home run", "slam dunk", "playoffs?",
  "cricket", "ipl", "t20", "odi", "test match", "wicket", "rugby", "six nations", "tennis", "wimbledon", "roland garros", "us open tennis", "grand slam title", "atp", "wta",
  "golf", "pga tour", "ryder cup", "masters tournament", "formula (?:1|one)", "f1(?![.\\d]|-\\d)", "grand prix", "motogp", "nascar", "indycar", "le mans",
  "boxing (?:match|champion\\w*|title|bout|fight)", "heavyweight (?:title|champion\\w*|bout)", "ufc", "mma fight", "wwe", "aew", "wrestlemania", "olympics?", "olympic games", "paralympics?", "marathon", "athletics championships",
  "badminton", "volleyball", "basketball", "baseball", "ice hockey", "cycling team", "tour de france", "esports",
].join("|");
const SPORT_RE = new RegExp("\\b(?:" + SPORT_WORDS + ")\\b", "i");
// Scripts without word boundaries
const SPORT_CJK = /足球|篮球|籃球|排球|网球|網球|棒球|英超|西甲|意甲|德甲|法甲|中超|欧冠|歐冠|亚冠|亞冠|世界杯|世界盃|联赛|聯賽|球员|球員|转会|轉會|进球|進球|比分|赛程|賽程|直播吧|サッカー|野球|Jリーグ|ワールドカップ|プロ野球|축구|야구|농구|배구|K리그|프리미어리그|월드컵|챔피언스리그|bóng đá|thể thao|cầu thủ|đội tuyển|ngoại hạng anh|sepak bola|pertandingan|timnas|liga 1 indonesia/i;
// "Team A vs Team B" with match words around it: a fixture page
const FIXTURE = /\b\p{Lu}[\p{L}.'’-]*(?: \p{Lu}[\p{L}.'’-]*|\s\d{2,4})*\s+vs\.?\s+\p{Lu}[\p{L}.'’-]*(?: \p{Lu}[\p{L}.'’-]*)*\b.{0,80}\b(?:live|stream|score|kick-?off|lineups?|h2h|highlights|goals|preview|prediction|odds|injuries|tv channel|result)\b/iu;
// "X vs Y" where one side is a club ("Ceilândia Esporte Clube vs San Salvador BSC", 13 Dec 2026)
const CLUB_VS = /\bvs\.?\s.*\b(?:FC|SC|BSC|EC|CF|AC|AFC|CD|SV|FK|United|City|Rovers|Wanderers|Athletic)\b|\b(?:FC|SC|BSC|EC|CF|AC|AFC|CD|SV|FK|Clube|Club)\b.*\bvs\.?\s/u;
// A screen work about sport, or cinematography: the story belongs to film
const SCREEN_WORK = /\b(documentar\w*|docu-?series|docuseries|biopic|feature films?|films?|movies?|cinema\w*|cinematograph\w*|director of photography|dops?|screenplay|screenwriters?|filmmakers?|trailer|teaser|sequel|prequel|remake|adaptation|actors?|actress(?:es)?|starring|casting|premieres?|drama (?:film|series)|limited series|scripted series|miniseries|box office|camera operators?|camerawork|shot on|lensed|(?<!sporting |technical |football |athletic |club )directors?(?! of (?:football|rugby|cricket|sport))|(?:sports?|tennis|football|soccer|boxing|basketball|baseball|golf|racing|wrestling|hockey|surf(?:ing)?|skate(?:boarding)?) (?:drama|comedy|thriller|saga|series|show))\b|纪录片|紀錄片|电影|電影|映画|영화|다큐|phim tài liệu|\bphim\b|film dokumenter/i;
const SCREEN_STRONG = /\b(documentar\w*|docu-?series|docuseries|biopic|feature film|cinematograph\w*|director of photography)\b/i;

/** The sport rule hit in a headline (or headline + lede), or "" */
export function sportHit(text) {
  const t = String(text || "");
  const m = t.match(SPORT_RE) || t.match(SPORT_CJK) || t.match(FIXTURE) || t.match(CLUB_VS);
  return m ? m[0] : "";
}
/** A sport story: a sports outlet, or a sport headline that is not about a screen work */
export function sportNews(title, dom = "", lede = "") {
  const d = String(dom || "").toLowerCase().replace(/^www\./, "");
  if (d && SPORT_DOM.test(d)) return { code: "irrelevant_sport", why: "sports outlet" };
  const t = String(title || "");
  const hit = sportHit(t);
  if (!hit) return null;
  if (SCREEN_WORK.test(t)) return null;
  // the headline names a sport; a lede about the film or series about it keeps the story ("… docuseries", "the film")
  if (lede && SCREEN_STRONG.test(String(lede).slice(0, 200))) return null;
  return { code: "irrelevant_sport", why: "sport: " + hit.toLowerCase() };
}
export { SPORT_RE, SPORT_CJK, SCREEN_WORK };
