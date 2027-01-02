// Lọc và phân loại tin: có liên quan đến cinematography không, thuộc dạng nào, nhắc tới ai trong watchlist.
import { titleContext } from "../../js/wordfilm.js";
import { videoInScope, ascIssueIndex, gearScope } from "../../js/cinegate.js";
import { isMaking } from "./making.mjs";
import { norm, fold } from "./util.mjs";
import { filmNewsV4, FILTER_RULES_V4 } from "./filter-v4.mjs";
import { filmNewsCheck, FILM_NEWS_V, tabloidPersonal, isTvStory, isEditorialTvStory, pressReject, leadReject, castingOnly, craftRescue, quotedTitle, dbPage, majorNoise, majorPillar } from "./film-news.mjs";
import { execMove, pillarOf } from "../../js/filmpillars.js";
import { sportNews, SPORT_DOM } from "./sport.mjs";
import { nonArticlePath, subjectCollision, tradeEvidence } from "./news-policy.mjs";
import { evaluateEditorialGate } from "./editorial-gate.mjs";
import fsSync from "node:fs";
import pathMod from "node:path";
import { fileURLToPath } from "node:url";

// Extra rules from config/filter-rules.json (tier 1 terms, tier 2 context words, headline penalties, rule version)
function loadRules() {
  const def = { version: 0, dropAt: -5, tier1: { weight: 3, terms: [] }, tier2: { weight: 1, terms: [] }, penalties: [] };
  try {
    const f = pathMod.join(pathMod.dirname(fileURLToPath(import.meta.url)), "..", "..", "config", "filter-rules.json");
    const r = JSON.parse(fsSync.readFileSync(f, "utf8"));
    const terms = (t) => (Array.isArray(t?.terms) ? t.terms.filter((x) => typeof x === "string" && x.trim().length > 2) : []);
    const num = (v, d) => (Number.isFinite(+v) ? +v : d);
    return {
      version: num(r.version, 0), dropAt: num(r.dropAt, -5),
      tier1: { weight: num(r.tier1?.weight, 3), terms: terms(r.tier1) },
      tier2: { weight: num(r.tier2?.weight, 1), terms: terms(r.tier2) },
      penalties: (Array.isArray(r.penalties) ? r.penalties : []).map((p) => { try { return { re: new RegExp(p.pattern, "i"), w: num(p.weight, -1), why: p.why || "", cine: p.scope === "cinematography" }; } catch { return null; } }).filter(Boolean),
    };
  } catch { return def; }
}
export const FR = loadRules();

// Từ khoá mạnh: thấy là gần như chắc chắn nói về quay phim / đạo diễn hình ảnh. Mọi danh sách đi qua fold() khi nạp.
const STRONG_RAW = [
  "cinematograph", "director of photography", "directors of photography", "director-of-photography", "d.o.p", " dop ", " dop,", " dop:", "(dop)",
  "camera operator", "lensing", "lensed by", "shot by cinematographer",
  "american cinematographer", "british cinematographer", "camerimage", "team deakins",
  // Việt
  "dao dien hinh anh", "quay phim chinh", "nha quay phim", "quay phim xuat sac", "giai quay phim",
  // Pháp
  "directeur de la photographie", "directrice de la photographie", "chef operateur", "cheffe operatrice", "chef-operateur",
  // Tây Ban Nha / Bồ Đào Nha / Ý
  "director de fotografia", "directora de fotografia", "diretor de fotografia", "diretora de fotografia", "direttore della fotografia", "direttrice della fotografia", "cinefotografo",
  // Đức / Ba Lan / Nga / Thổ / Indonesia
  "kameramann", "kamerafrau", "bildgestalter", "operator filmowy", "operatorka filmowa", "autor zdjec", "autorka zdjec",
  "оператор-постановщик", "кинооператор", "goruntu yonetmeni", "sinematografer", "penata kamera", "penata sinematografi",
  // Hàn / Nhật / Trung / Thái / Ả Rập
  "촬영감독", "撮影監督", "摄影指导", "攝影指導", "攝影師", "摄影师", "ผู้กำกับภาพ", "مدير التصوير",
];
const STRONG = [...STRONG_RAW, ...FR.tier1.terms].map(fold);

// Hiệp hội viết sau tên: "Roger Deakins, ASC, BSC".
const SOCIETY = /,\s*(asc|bsc|afc|csc|acs|aic|aec|nsc|isc|hksc|ssc|fsf|dff|bvk|psc|sbc|adf|amc|ccc|tsc|nzcs|sasc|imago|gsc)\b/i;

// Ngữ cảnh điện ảnh: dùng khi tin chỉ khớp tên người (tên dễ trùng với người ngoài ngành). So khớp nguyên từ ("arri"
// không khớp "married", "hbo" không khớp "neighbors", "cine" không khớp "medicine"); dấu * cho phép đuôi (films,
// filmmaker, movies, cameras…). Không dùng các từ chung như "podcast", "episode", "interview", "director", "festival".
const FILM_RAW = [
  "film*", "movie*", "cinema*", "camera*", "shot", "shots", "shoot", "shoots", "shooting", "lens", "lenses", "lensing", "lensed", "lighting",
  "frame", "frames", "framing", "oscar*", "academy award*", "bafta*", "emmy", "emmys", "cannes", "venice", "berlinale", "series", "netflix",
  "hbo", "a24", "trailer*", "premiere*", "screen", "screens", "screening*", "screenplay*", "screenwriter*", "imax", "35mm", "16mm", "65mm",
  "70mm", "kodak", "arri", "panavision", "anamorphic", "masterclass*", "documentar*", "sundance", "tiff", "toronto", "hollywood", "cineast*",
  "phim", "dien anh", "dao dien", "quay phim", "cine", "pelicula*", "filme*", "kino", "영화", "映画", "电影", "電影", "ภาพยนตร์", "фильм", "кино",
];
const FILM_RE = new RegExp("(^|[^a-z0-9])(" + FILM_RAW.map((w) => {
  const open = w.endsWith("*");
  const f = fold(open ? w.slice(0, -1) : w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return open ? f + "[a-z0-9]*" : f;
}).join("|") + ")(?=[^a-z0-9]|$)");

const KINDS_RAW = [
  ["Masterclass", ["masterclass", "master class", "master-class", "workshop", "lecture", "seminar", "keynote", "bai giang", "lop hoc", "clase magistral", "aula magna", "lezione", "wyklad", "мастер-класс", "마스터클래스", "大師班", "大师班", "講義", "講演", "マスタークラス"]],
  ["BTS", ["behind the scenes", "behind-the-scenes", " bts", "bts ", "making of", "making-of", "on set", "on the set", "hau truong", "coulisses", "detras de camaras", "detras de las camaras", "bastidores", "dietro le quinte", "hinter den kulissen", "za kulisami", "за кадром", "비하인드", "메이킹", "メイキング", "舞台裏", "幕后", "幕後", "花絮"]],
  ["Interview", ["interview", "in conversation", "conversation with", "conversations", "roundtable", "round table", "fireside chat", "panel discussion", "q&a", "q & a", " talks ", " talks:", " speaks", "discusses", " breaks down", "on shooting", "on lensing", "on capturing", "on filming", "how they shot", "how we shot", "phong van", "tro chuyen", "chia se ve", "chia se cach", "tam su", "ke chuyen", "entretien", "rencontre avec", "entrevista", "intervista", "wywiad", "rozmowa", "интервью", "인터뷰", "インタビュー", "专访", "專訪", "访谈", "訪談", "roportaj", "สัมภาษณ์", "wawancara", "مقابلة", "حوار"]],
  ["Project", ["to shoot", "will shoot", "may shoot", "to photograph", "will photograph", "may photograph", "in talks to", "set to lens", " to lens", " joins ", " boards ", "begins production", "begins filming", "starts filming", "start shooting", "starts shooting", "wraps", "wrapped", "in production", "first look", "first-look", "teaser", "trailer", "release date", "greenlit", " cast ", " casting ", "khoi quay", "dong may", "cong chieu", "ra mat", "tournage", "rodaje", "filmagens", "riprese", "dreharbeiten", "zdjecia do", "съёмки", "съемки", "크랭크인", "クランクイン", "开机", "開鏡", "杀青", "殺青"]],
  ["Awards", ["nominee", "nominated", "nomination", " wins ", "winner", "award", "shortlist", "golden frog", "oscar", "bafta", "emmy", "giai thuong", "de cu", "prix", "premio", "nagroda", "премия", "수상", "受賞", "获奖", "得獎"]],
  ["Analysis", ["breakdown", "analysis", "video essay", "explained", "deconstruct", "how to light", "lighting tutorial", "phan tich", "analyse", "analisis"]],
];
const KINDS = KINDS_RAW.map(([k, words]) => [k, words.map(fold)]);

// Society letters after a name in a video title ("Michael Goi ASC", "Lol Crawley ASC, BSC"): a cinematographer
export const hasSociety = (t) => SOCIETY_CREDIT.test(String(t || ""));

export const KIND_LIST = ["Podcast", "Video", ...KINDS_RAW.map((k) => k[0]), "News"];

// "ผู้กำกับภาพยนตร์" (đạo diễn phim) chứa "ผู้กำกับภาพ" (đạo diễn hình ảnh): bỏ trước khi so.
const FALSE_HITS = [/ผู้กำกับภาพยนตร์/g];

export function hasStrong(text) {
  let t = " " + norm(text) + " ";
  for (const re of FALSE_HITS) t = t.replace(re, " ");
  if (SOCIETY.test(text)) return true;
  return STRONG.some((k) => t.includes(k));
}

export function hasFilm(text) {
  return FILM_RE.test(" " + norm(text) + " ");
}

// Same pattern as CASTING in js/state.js (applied to normalised, lower-case text)
export const CASTING = /\b(to (star|direct|helm|lead|play)|set to (star|direct)|cast (as|in)|joins? (the )?cast|starring|tapped to|boards?)\b/;
/** Chọn loại tin chính: xét tiêu đề trước, rồi mới tới mô tả. media: "audio" | "video" | "text". */
// Version of the story-type rules below: when it changes, gather.mjs re-types every story already archived once
// (data/feed/days, data/film), so the Interviews, BTS and Podcasts lists follow the current rules.
export const KIND_V = 3;
// Whole-word matching ("on set" must not match "edition set", "talks" not "Nobody Talks About"); words in scripts
// without spaces between words (CJK, Thai) are matched as they are.
// The start of a word is always a word start; its end is open (award → awards, awarded) unless the word was listed
// with a trailing space (" talks ", "bts ").
const KIND_RE = KINDS.map(([k, words]) => [k, words.map((w) => {
  const core = w.trim();
  if (/[^\x00-\x7f]/.test(core) && !/[a-z]/.test(core)) return { has: (t) => t.includes(core) };
  const re = new RegExp("(^|[^a-z0-9])" + core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (/\s$/.test(w) ? "(?=[^a-z0-9]|$)" : ""));
  return { has: (t) => re.test(t) };
})]);
const kindHit = (t, k, words) => words.some((m) => m.has(t));
// A gear or software headline (firmware, apps, lenses, cages…) without a production: never BTS or a film project
const GEAR_HEAD = /\b(firmware|app|update|adapters?|lens(es)?|lens set|cage|gimbal|monitor|light meter|battery|batteries|codec|sensor|plug-?in|luts?|software|v-?raptor|komodo|alexa ?(35|mini|265)?|fx[3-9]|fx30|burano|venice 2|ursa|pyxis|lumix|nikon z|canon c\d+|eos|dji|ronin|teradek|tilta|smallrig|aputure|nanlite|godox|resolve|premiere pro|final cut)\b/;
const PROD_CUE = /\b(film|movie|feature|series|season|documentary|director|shoot(s|ing)? (on|in)|wraps|cast|starring)\b/;
// "Erik Messerschmidt on …", "Stefan Duscio, ACS on TENZING", "Gris Jordana On …", "Joaquin Baca-Asay / Paper Tiger":
// a cinematographer speaking about a work (the house style of American Cinematographer, British Cinematographer,
// Film and Digital Times, The Film Stage…). Needs a capitalised name of 2–4 words at the start.
const NAME_ON = /^[\s'"‘“]*\p{Lu}[\p{L}'’.-]+(?: (?:\p{Lu}[\p{L}'’.-]+|de|da|van|von|der|del|le|la)){1,4}(?:,? (?:ASC|BSC|AFC|CSC|ACS|AIC|AEC|NSC|ISC|HKSC|FSF|DFF|BVK|SBC|ADF|AMC|PSC|SASC|NZCS|IMAGO))*,? (?:on|On|talks|Talks|discusses|Discusses|breaks down|Breaks Down) /u;
// "'Paper Tiger' — Cinematographer Joaquín Baca-Asay" (American Cinematographer's video interviews)
const FILM_DASH_DOP = /^\s*['‘"“].+['’"”]\s+[—–-]\s+(cinematographer|director of photography|d\.?o\.?p\.?)\b/i;
const NAME_SLASH = /^\p{Lu}[\p{L}'’.-]+(?: \p{Lu}[\p{L}'’.-]+){1,3}(?:,? [A-Z]{3,5})* \/ \S/u;
// "Cinematographer Ben Davis Shoots 'Wild Horse Nine'", "Jeff Cronenweth Shoots ‘The Social Reckoning’" (The ASC's
// and the trade papers' features on a shoot): behind the scenes (KIND_V 3)
const OBIT = /\b(dies|died|dead at \d+|obituary|passes away|passed away|in memoriam)\b/;
const SHOOTS_FILM = /\bshoots\s+[‘'"“][^’'"”]{2,60}[’'"”]/i;
const HOW_SHOT = /\bhow (?:\S+ ){1,8}(?:was|were|got) (?:shot|lit|filmed|photographed|lensed)\b|\binside (?:the )?(?:\S+ ){0,6}(?:cinematography|camerawork|camera work|lighting|look|visuals)\b|\bbehind the shot\b/;
// Lists and rankings ("5 Best '80s Sci-Fi Movies Nobody Talks About"): never an interview or behind-the-scenes
const LISTICLE = /^\s*(the )?\d+ (best|worst|great|greatest|essential|underrated|most)\b|\branked\b|\b(nobody|no one|everyone) talks\b/;
// "Episode" alone is a TV recap or a release schedule as often as a podcast
const NOT_POD = /\b(recap|ending explained|release dates?|premiere date|tv series|season \d+ episode|episode \d+ review|review)\b/;

export function kindOf(title, desc, media) {
  const t = " " + norm(title) + " ";
  if (media === "audio") return "Podcast";
  if (/\bpodcast\b|\bep\.? ?\d/.test(t) && !/\b(apologi[sz]es|controvers)/.test(t)) return "Podcast";
  if (/\bepisode\b/.test(t) && !NOT_POD.test(t) && media !== "video") return "Podcast";
  // Casting and development news ("X to Star as…", "Y to Direct…") is never behind-the-scenes, even when the
  // film is about the making of another one ("… Making-of Movie 'Golightly'")
  const casting = CASTING.test(t);
  const gear = GEAR_HEAD.test(t) && !PROD_CUE.test(t);
  const raw = String(title || "");
  if ((HOW_SHOT.test(t) || SHOOTS_FILM.test(raw)) && !casting) return "BTS";
  // An obituary ("Jörgen Persson, Cinematographer on 'Pelle the Conqueror' …, Dies at 90") is news, not an interview
  if (OBIT.test(t) && media !== "video") return "News";
  const list = LISTICLE.test(t);
  for (const [k, words] of KIND_RE) {
    if ((casting || gear || list) && k === "BTS") continue;
    if (list && k === "Interview") continue;
    if (gear && k === "Project") continue;
    if (kindHit(t, k, words)) return k;
  }
  if (NAME_ON.test(raw) || NAME_SLASH.test(raw) || FILM_DASH_DOP.test(raw)) return "Interview";
  // "Cinematographer X on ...", "DP X talks/breaks down ..." là dạng phỏng vấn.
  if (/\b(cinematographer|cinematographers|dop|director of photography)\b.{0,60}\b(on|talks|discusses|reveals|explains|breaks down|recalls|shares)\b/.test(t)) return "Interview";
  // A cinematographer quoted in the headline ("…, directora de fotografía de 'X': "Había…"", "Le chef opérateur : « … »",
  // "X Cinematographer Says…"): an interview. Needs both the cinematographer and the quote or the speech verb, so a
  // news item that merely names a DoP stays News.
  const dopWord = /\b(cinematographer|director of photography|dop|directora? de fotografia|director de fotografia|diretora? de fotografia|direttore della fotografia|directeur de la photographie|chef operateur|kameramann|kamerafrau|operator obrazu|quay phim|dao dien hinh anh)\b/;
  const quoted = /[:,]\s*["“«‘']\s*\S|^\s*["“«]/.test(String(title || "")) || /\b(says|said|tells|told|reveals|recalls|admits|promises|explains|dice|dijo|explica|cuenta|raconte|explique|erzahlt|racconta)\b/.test(t);
  if (dopWord.test(t) && quoted) return "Interview";
  // Mô tả hay nhắc giải thưởng, lịch chiếu một cách thoáng qua: chỉ dùng cho các dạng nội dung.
  const x = " " + norm(desc) + " ";
  // Video descriptions carry channel boilerplate ("interviews, tutorials, behind the scenes…"): titles only
  for (const [k, words] of KIND_RE) if (k !== "Awards" && k !== "Project" && (media !== "video" || k === "Analysis") && !((casting || gear) && k === "BTS") && kindHit(x, k, words)) return k;
  return media === "video" ? "Video" : "News";
}

/** Bài quảng cáo, tài trợ: bỏ. */
export function isPromo(title) {
  return /^\s*(sponsored|advertorial|promoted|partner content|paid post)\b|sponsored (feature|content|post)|\[ad\]|\(ad\)/i.test(title);
}

/** Podcast tự tìm thấy có đúng chủ đề quay phim không (theo tên). */
export function isCinePodcast(name) {
  const n = norm(name);
  return /\bcinematograph(y|er|ers|er's)\b|director of photography|directors of photography|camera department|deakins|\bdop\b/.test(n);
}

/** Bộ so khớp tên watchlist: tên chính + hints (bỏ tiền tố ngôn ngữ "ja:", "ko:"...). */
export function nameMatcher(names) {
  const rules = [];
  for (const n of names) {
    const forms = new Set([n.name, ...(n.hints || []).map((h) => String(h).replace(/^[a-z]{2}(-[A-Z]{2})?:/, ""))]);
    for (const f of forms) {
      const k = norm(f);
      const latin = /^[a-z0-9 .'’-]+$/.test(k);
      if (!k || (latin ? k.length < 5 || !k.includes(" ") : k.length < 2)) continue;
      rules.push({ name: n.name, k, re: latin ? new RegExp("(^|[^a-z0-9])" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^a-z0-9]|$)") : null });
    }
  }
  return function match(text) {
    const t = norm(text);
    const hit = new Set();
    for (const r of rules) if (r.re ? r.re.test(t) : t.includes(r.k)) hit.add(r.name);
    return [...hit];
  };
}

/** Đoán ngôn ngữ theo chữ viết; trả về mã 2 chữ. */
export function langOf(text, fallback = "en") {
  const s = String(text ?? "");
  if (/[가-힯]/.test(s)) return "ko";
  if (/[぀-ヿ]/.test(s)) return "ja";
  if (/[一-鿿]/.test(s)) return "zh";
  if (/[฀-๿]/.test(s)) return "th";
  if (/[Ѐ-ӿ]/.test(s)) return "ru";
  if (/[؀-ۿ]/.test(s)) return "ar";
  if (/[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(s)) return "vi";
  return fallback;
}

/** Hint có tiền tố mã ngôn ngữ ("ja:宮川一夫") → { q, hl, gl, ceid, lang } cho Google News. */
const LOCALES = {
  en: ["en-US", "US", "US:en"], vi: ["vi", "VN", "VN:vi"], ko: ["ko", "KR", "KR:ko"], ja: ["ja", "JP", "JP:ja"], "zh-TW": ["zh-TW", "TW", "TW:zh-Hant"], "zh-CN": ["zh-CN", "CN", "CN:zh-Hans"],
  zh: ["zh-TW", "TW", "TW:zh-Hant"], th: ["th", "TH", "TH:th"], ru: ["ru", "RU", "RU:ru"], fr: ["fr", "FR", "FR:fr"], es: ["es-419", "MX", "MX:es-419"],
  pt: ["pt-BR", "BR", "BR:pt-419"], it: ["it", "IT", "IT:it"], de: ["de", "DE", "DE:de"], pl: ["pl", "PL", "PL:pl"], tr: ["tr", "TR", "TR:tr"], id: ["id", "ID", "ID:id"], ar: ["ar", "AE", "AE:ar"],
};
export function hintLocale(h) {
  const m = String(h).match(/^([a-z]{2}(?:-[A-Z]{2})?):(.+)$/);
  if (!m) return null;
  const loc = LOCALES[m[1]];
  if (!loc) return null;
  return { q: m[2].trim(), hl: loc[0], gl: loc[1], ceid: loc[2], lang: m[1].slice(0, 2) };
}
export function localeFor(lang) {
  const loc = LOCALES[lang];
  return loc ? { hl: loc[0], gl: loc[1], ceid: loc[2] } : { hl: "en-US", gl: "US", ceid: "US:en" };
}

// Search results that are not stories: an empty headline ("- The ASC"), tag and section pages, shop pages.
// Section, category and directory titles (12 Dec 2026: HanCinema's "Korean Movies & Dramas" page in Film News):
// a whole headline made only of region / list words and medium words ("Korean Movies", "Movies & TV", "Latest
// Dramas", "Movie News", "Film & Television", "Berita Film", "한국 영화"), after the publisher's name is cut off
const SEC_LEAD = "(?:korean|japanese|chinese|asian|thai|indian|indonesian|filipino|vietnamese|hollywood|bollywood|k|latest|new|all|browse|top|upcoming|popular|trending|recent|featured|more|best|film|movie|drama|entertainment|tv)";
const SEC_MEDIUM = "(?:movies?|films?|dramas?|tv|television|series|shows?|cinema|k-?dramas?|k-?movies?|entertainment|news|reviews?|trailers?|videos?|celebrities|actors?|actresses|stars)";
const SECTION_TITLE = new RegExp("^(?:" + SEC_LEAD + "[\\s-]+){0,2}" + SEC_MEDIUM + "(?:\\s*(?:&|and|\\+|/|,)\\s*(?:" + SEC_LEAD + "[\\s-]+){0,1}" + SEC_MEDIUM + ")*(?:\\s+(?:news|reviews?|list|database|guide))?$", "i");
const SECTION_OTHER = /^(?:filmography|categories|category|topics?|tags?|archives?|index|directory|database|sitemap|search( results)?|results|browse|all (?:posts|articles|stories)|page \d+)$|^(?:berita|info)\s+(?:film|hiburan|drama|selebriti|terbaru)(?:\s+(?:korea|terbaru|hari ini))?$|^(?:film|drama|serial)\s+(?:korea|terbaru|indonesia|asia|jepang)(?:\s+terbaru)?$|^(?:semua|daftar)\s+(?:film|drama)$|^(?:한국\s*)?(?:영화|드라마)(?:\s*(?:&|및|·)\s*(?:영화|드라마))?(?:\s*(?:뉴스|정보|목록))?$|^(?:연예|영화|드라마)\s*뉴스$|^(?:最新)?(?:电影|電影|映画|ドラマ)(?:\s*(?:新闻|新聞|ニュース))?$/i;
export function sectionTitle(title, src) {
  let t = String(title || "").replace(/\s+/g, " ").trim();
  if (ascIssueIndex(t)) return true;
  // "Korean Movies & Dramas - HanCinema", "HanCinema | Korean Movies"
  if (src) { const sn = norm(src); t = t.split(/\s+[-–—|:·]\s+/).filter((p) => norm(p) !== sn).join(" - "); }
  t = t.replace(/\s+[-–—|]\s+[^-–—|]{2,40}$/, (m) => (SECTION_TITLE.test(t.replace(m, "")) ? "" : m)).trim();
  const genericSection = /^(?:(?:korean|japanese|chinese|asian|latest|new|all)\s+)?(?:movies?|films?|dramas?|series|tv|television)(?:\s*(?:&|and|\+)\s*(?:movies?|films?|dramas?|series|tv|television))?(?:\s+(?:news|latest|archive|archives|list|database|guide))?$|^(?:film|movie|drama|entertainment)\s+news$|^(?:latest|all|browse|upcoming|popular|trending)\s+(?:movies?|films?|dramas?)$|^korean movies?\s*(?:&|and)\s*dramas?$|^korean (?:movies?|dramas?)$/i.test(t);
  return t.length > 0 && t.length <= 60 && (SECTION_TITLE.test(t) || SECTION_OTHER.test(t) || genericSection);
}
export function junkTitle(title, src) {
  const t = String(title || "").trim();
  if (sectionTitle(t, src)) return true;
  if (!t || /^[-–—|:·]/.test(t) || (src && norm(t) === norm(src))) return true;
  if (/^[\[(]?\s*(advertorial|sponsored|paid (content|post|partnership)|partner content|promoted)\s*[\]):|–—-]/i.test(t)) return true; // paid content
  if (/^((articles?|posts?|news|stories|videos?) )?(category|categories|tag|tags|topic|topics|author|archives?)\s*:/i.test(t)) return true; // "Articles Category: Disney", "News Tag: Argentina"
  // Author, section and edition pages that Google News lists as stories ("Contributions from …", "… Reviews and Articles")
  if (/^the best of (?:european |world |asian |international )?(?:cinema|film|movies)$/i.test(t)) return true; // a section page ("the best of european cinema", Cineuropa)
  if (/^contributions? (from|by)\b|\b(reviews and articles|articles and reviews)$|^(features|reviews|interviews|opinion|columns|lists|culture)$|^screen (digital|print) edition\b|\bfilm industry news from\b/i.test(t)) return true;
  return /\sArchives(\s*[-–—|:]\s*[^-–—|:]{1,40})?$|^(home|homepage|news|blog|podcasts?|videos?|festivals?|on screen|events?)\s*([|–—-].*)?$|store locator|page not found|^404\b|privacy policy|terms of (use|service)/i.test(t);
}
// Links that are not stories (found once a Google News link is resolved)
export function junkUrl(u) {
  if (ascIssueIndex("", u)) return true;
  let x;
  try { x = new URL(u); } catch { return true; }
  const p = x.pathname.replace(/\/{2,}/g, "/");
  const segs = p.replace(/\.(php|html?|aspx?)$/i, "").split("/").filter(Boolean);
  const host = x.hostname.toLowerCase().replace(/^www\./, "");

  if (nonArticlePath(host, p)) return true;

  // [gather] Reprocess the feed after correcting article-vs-archive URL classification.
  // Real discussion topics use a numeric topic ID and a descriptive slug; they are editorial/community posts.
  if (/^\/(?:topic|topics)\/\d{3,}(?:-|\/|$)/i.test(p) &&
      /^(?:cinematography\.com|reduser\.net|creativecow\.net|arri\.com)$/i.test(host)) return false;

  // Explicit non-editorial page families. Singular /topic/ is deliberately not included:
  // many film-industry forums use it for individual discussion threads.
  if (/^\/(?:genres?|categories|tags?|topics?|search|browse|archives?|people|persons?|profiles?|filmographies|filmography|credits|cast|crew|actors?|actresses|directors|writers|names)(?:\/|$)/i.test(p)) return true;
  if (/(^|\/)(?:filmography|filmographies|full[-_]?credits|credits|profile|profiles|person|people|name|names)(?:\/|$)/i.test(p)) return true;
  if (/^(the-numbers\.com|boxofficemojo\.com|themoviedb\.org|letterboxd\.com)$/.test(host) &&
      !/^\/(?:news|articles?)\//i.test(p)) return true;

  // A page=N parameter can be pagination on a genuine article (e.g. a multi-page feature).
  // Only unambiguous search/filter/sort parameters are rejected here.
  if (/[?&](?:s|q|query|search|tag|cat|category|genre|paged|offset|sort)=/i.test(x.search)) return true;

  // An article ID in the query must be checked before short section paths such as /news/.
  const idQuery = /[?&](p|id|aid|rid|nid|pk|sid|article(_?id)?|story(_?id)?|post(_?id)?|no|idx)=[0-9a-f]{3,}/i.test(x.search);
  const articlePath = segs.some((sg) => /\d{3,}/.test(sg) || sg.split(/[-_]+/).length >= 4);
  if (idQuery || articlePath) return false;

  const SECW = /^(korean|japanese|chinese|asian|thai|indian|hollywood|latest|new|all|browse|top|upcoming|popular|trending|recent|movies?|films?|dramas?|tv|television|series|shows?|cinema|entertainment|news|reviews?|trailers?|videos?|celebrities|actors?|stars|archives?|categories|category|genres?|genre|topics?|tags?|search|list|lists|index|en|ko|id|ja|zh|berita|hiburan|film|drama|terbaru)$/i;
  if (segs.length && segs.length <= 3 && segs.every((sg) => sg.split(/[-_]+/).filter(Boolean).every((w) => SECW.test(w)))) return true;
  return p === "/" || p === "" || /\/(?:wp-admin|wp-login|tag|tags|category|categories|author|authors|page\/\d+)(?:\/|$)/i.test(p) ||
    /[?&](?:debut_articles|redirect)=/i.test(x.search);
}// Film press: a watchlist name found in a story from these sites is enough, even without a film word
export const FILM_DOMAINS = ["variety.com", "deadline.com", "hollywoodreporter.com", "indiewire.com", "screendaily.com", "filmmakermagazine.com", "nofilmschool.com", "theasc.com", "britishcinematographer.co.uk", "ascmag.com", "imdb.com", "letterboxd.com", "thewrap.com", "collider.com", "slashfilm.com", "empireonline.com", "bfi.org.uk", "cinema.de", "cine21.com"];

// ---------- Technical topics (Tech tab) ----------
// Each story gets tags for the technical side it covers. Lists are matched on folded text (lowercase, no accents),
// whole words only. "strong" entries are specific enough (brands, models, specialised terms) to let a story from a
// general film outlet through the cinematography filter on their own; "weak" ones only tag stories already kept.
const TECH_DEF = {
  cam: {
    strong: ["arri alexa", "alexa 35", "alexa 265", "alexa 65", "alexa mini", "alexa mini lf", "alexa lf", "amira", "arricam", "arriflex", "arriraw", "red komodo", "komodo-x", "v-raptor", "red raptor", "red monstro", "red digital cinema", "redcode", "sony venice", "venice 2", "burano", "sony fx3", "sony fx6", "sony fx9", "fx30", "blackmagic camera", "blackmagic cinema camera", "blackmagic pyxis", "blackmagic ursa", "ursa cine", "ursa mini", "pocket cinema camera", "bmpcc", "pyxis 6k", "z cinema", "shx1", "au-shx1", "video assist", "video tap", "canon c70", "canon c80", "canon c300", "canon c400", "canon c500", "cinema eos", "panavision dxl", "millennium dxl", "dxl2", "panavision millennium", "panaflex", "imax camera", "imax cameras", "imax film camera", "shot on imax", "filmed for imax", "aaton", "moviecam", "phantom flex", "phantom 4k", "freefly ember", "ronin 4d", "kinefinity", "z cam", "nikon zr", "varicam", "panavision", "sony rialto", "sony fx5", "eos r5 c", "gfx eterna", "zenmuse", "cinema camera", "cinema cameras", "cine camera", "camera test", "camera tests", "prores raw", "blackmagic raw", "s-log3", "slog3", "log c", "logc4", "global shutter", "open gate", "large format camera", "full-frame sensor", "full frame sensor"],
    weak: ["lumix", "blackmagic", "gopro", "osmo pocket", "mirrorless", "camera body", "camera package", "large format", "super 35", "dynamic range", "frame rate", "high frame rate", "high-speed camera", "rolling shutter", "native iso", "dual iso", "dual base iso", "sensor", "8k", "6k", "4k raw", "raw recording", "codec", "camera settings"],
  },
  lens: {
    strong: ["anamorphic", "cine lens", "cine lenses", "cine prime", "cine primes", "prime lens", "prime lenses", "zoom lens", "cooke optics", "cooke lenses", "cooke s4", "cooke s7", "cooke s8", "cooke panchro", "cooke anamorphic", "s8/i", "s7/i", "s4/i", "panchro/i", "full frame plus", "zeiss", "supreme prime", "supreme primes", "master prime", "master primes", "ultra prime", "ultra primes", "signature prime", "signature primes", "signature zoom", "panavision primo", "primo 70", "panaspeed", "ultra panatar", "leitz", "leica thalia", "summilux-c", "summicron-c", "angenieux", "optimo", "fujinon premista", "premista", "atlas lens", "atlas orion", "atlas mercury", "sigma cine", "dzofilm", "laowa", "sirui", "tokina vista", "canon k35", "k35", "super baltar", "baltar", "lomo", "hawk anamorphic", "vantage hawk", "kowa", "iron glass", "detuned", "rehoused", "rehousing", "lens test", "lens tests", "lens choice", "lens choices", "lens package", "vintage lens", "vintage lenses", "vintage glass", "lensed by", "lensing"],
    weak: ["lenses", "primes", "t-stop", "focal length", "focal lengths", "bokeh", "lens flare", "lens flares", "diopter", "split diopter", "macro lens", "probe lens", "tilt-shift", "wide-angle lens", "telephoto", "lensbaby"],
  },
  light: {
    strong: ["chief lighting technician", "lighting setup", "lighting setups", "lighting design", "lighting rig", "skypanel", "orbiter", "arri m18", "arri m40", "arri m90", "aputure", "amaran", "nanlux", "nanlite", "creamsource", "kino flo", "litepanels", "astera", "titan tube", "quasar science", "light meter", "sekonic", "book light", "negative fill", "lighting console", "led fixture", "led fixtures", "practical lights", "practical lighting", "day for night", "lee filters", "rosco"],
    weak: ["gaffer", "gaffers", "lighting", "lit by", "key light", "fill light", "backlight", "backlighting", "practicals", "fresnel", "softbox", "diffusion", "color temperature", "colour temperature", "tungsten", "false color", "waveform", "moonlight", "night exterior", "night exteriors", "fixtures", "luminaire", "light source", "light sources"],
  },
  color: {
    strong: ["color grading", "colour grading", "color grade", "colour grade", "colorist", "colourist", "color science", "colour science", "davinci resolve", "baselight", "film emulation", "print film emulation", "kodak 2383", "show lut", "look-up table", "digital intermediate", "digital imaging technician", "color pipeline", "colour pipeline", "dolby vision", "aces workflow"],
    weak: ["grading", "luts", "film grain", "grain structure", "film look", "dailies", "color space", "colour space", "wide gamut", "rec.2020", "rec 2020", "rec.709", "rec 709", "look development", "on-set color"],
  },
  film: {
    strong: ["film stock", "film stocks", "kodak vision3", "vision3", "vision 3", "500t", "250d", "200t", "kodak 5219", "kodak 5207", "kodak 5213", "kodak 5203", "eastman double-x", "double-x", "ektachrome", "fujifilm eterna", "shot on film", "shooting on film", "shot on 35mm", "shot on 16mm", "shot on 65mm", "super 16", "super16", "super 8", "super8", "shot on celluloid", "on celluloid", "celluloid film", "celluloid prints", "film negative", "film lab", "fotokem", "cinelab", "photochemical", "bleach bypass", "push processing", "pushed two stops", "vistavision", "ultra panavision 70", "kodak motion picture", "kodak film"],
    weak: ["kodak", "35mm", "16mm", "65mm", "70mm", "8mm", "film scan", "negative scan", "aspect ratio", "academy ratio", "2.39:1", "1.85:1", "1.33:1", "1.66:1", "black-and-white", "black and white", "monochrome", "4:3"],
  },
  grip: {
    strong: ["steadicam", "technocrane", "russian arm", "motion control", "easyrig", "key grip", "dolly grip", "remote head", "car rig", "snorricam", "cable cam", "spidercam", "fpv drone", "fpv drones", "dji inspire", "inspire 2", "inspire 3", "bolt high-speed", "dolly zoom", "camera operator", "a-camera operator"],
    weak: ["gimbal", "ronin", "dolly", "dolly track", "crane", "jib", "drone", "drones", "handheld", "hand-held", "slider", "rigging", "camera movement", "oner", "one-take", "single take", "long take", "long takes", "tracking shot", "tracking shots", "underwater housing", "grips"],
  },
  vp: {
    strong: ["virtual production", "led volume", "led volumes", "led wall", "led walls", "led stage", "icvfx", "in-camera vfx", "in-camera visual effects", "unreal engine", "stagecraft", "xr stage", "techvis", "mo-sys", "ncam"],
    weak: ["previs", "previz", "camera tracking"],
  },
};
// A launch, release or test of equipment ("New gear"), when the story also names gear or a gear maker
const LAUNCH = /(^|[^a-z0-9])(announce[sd]?|announcing|launch(es|ed|ing)?|unveil(s|ed|ing)?|introduce[sd]?|introducing|debut(s|ed)?|release[sd]|ships|shipping|now available|available now|pre-?orders?|firmware|software update|hands-on|first look|first impressions|review|reviewed|tested|test footage|versus|comparison|price|pricing|nab show|nab 20\d\d|ibc 20\d\d|cine gear|bsc expo)([^a-z0-9]|$)/;
const MAKERS = /(^|[^a-z0-9])(arri|red digital cinema|blackmagic|panavision|cooke optics|zeiss|leitz|angenieux|fujinon|sigma cine|atlas lens|dzofilm|laowa|sirui|aputure|amaran|nanlux|nanlite|creamsource|kino flo|astera|litepanels|godox|tilta|smallhd|teradek|atomos|freefly|easyrig|oconnor|sachtler|cartoni|kodak|fujifilm|lee filters|rosco|tiffen|schneider|sony cine|canon cinema|dji)([^a-z0-9]|$)/;
const TECH_KEYS = Object.keys(TECH_DEF);
const toRe = (list) => new RegExp("(^|[^a-z0-9])(" + list.map((p) => fold(p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")([^a-z0-9]|$)");
const TECH_RE = TECH_KEYS.map((k) => [k, toRe([...TECH_DEF[k].strong, ...TECH_DEF[k].weak])]);
const TECH_STRONG = toRe(TECH_KEYS.flatMap((k) => TECH_DEF[k].strong));
// "through the lens of …", "in the light of …" are figures of speech, not gear
const FIGURES = /(through|from) (the|a|an|his|her|their|our|my) lens(es)? of|in (the )?light of/g;

/** Tech tags for a story: gear (new equipment), cam, lens, light, color, film, grip, vp. */
export function techTags(title, desc) {
  const raw = String(title || "") + " " + String(desc || "");
  const t = " " + fold(raw).replace(FIGURES, " ") + " ";
  const tags = TECH_RE.filter(([, re]) => re.test(t)).map(([k]) => k);
  const add = (k) => { if (!tags.includes(k)) tags.push(k); };
  if (/\bLEDs?\b|\bHMIs?\b/.test(raw)) add("light");
  if (/\bLUTs?\b|\bACES\b|\bDIT\b|\bHDR\b/.test(raw)) add("color");
  if (LAUNCH.test(t) && (MAKERS.test(t) || TECH_STRONG.test(t))) tags.unshift("gear");
  return tags;
}
/** True when the text names cine equipment or a specialised technique (enough for a general film outlet's story). */
export function techStrong(text) {
  return TECH_STRONG.test(" " + fold(String(text || "")).replace(FIGURES, " ") + " ");
}

// Shop deals, sales and gift guides (gear sites post many); not stories
export function isDeal(title) {
  return /(^|[^a-z0-9])(black friday|cyber monday|cyber week|prime (big deal )?days?|boxing day|((holiday|christmas|anniversary|summer|spring|winter)( 20\d\d)? (deals?|sales?|savings|discounts?))|lowest price|deals? (on|of the)|save up to|discount(s|ed)?|coupons?|gift guide|price drop|flash sale|sale ends|giveaway)([^a-z0-9]|$)|save (usd )?\$|\$[\d,.]+ off|\d+% off/i.test(String(title || ""));
}
/** Camera/gear sale ads are not film or cinematography editorial stories. */
export function isGearSale(text) {
  const t = String(text || "");
  const product = /\b(?:camera|cameras|mirrorless|cinema camera|video camera|lens|lenses|monitor|recorder|gimbal|tripod|lighting kit|camera body)\b/i.test(t);
  const sale = /\b(?:on sale|sale for|price(?:d)? at|retail(?:s|ing)? for|discount|deal|price drop|save \$|\d+% off)\b|\$\s?\d[\d,.]*/i.test(t);
  return product && sale;
}

// ---------- Cinematography only ----------
// Version of the relevance rules. The gatherer judges each story on its full text and records this number (cv);
// clean-feed only re-checks stories recorded under an older version, from the shorter stored snippet.
// Bump it when the rules change in a way that should apply to stories already gathered.
export const RULES = Math.max(5, FR.version); // 5: reject law-enforcement namesakes even when generic "on" triggers NAME_CONTEXT
// Cinematography outlets (ASC, BSC, British Cinematographer, In Depth Cine, Team Deakins…) also post festival,
// school and business news. Their stories stay when they are about the image: any of these words is enough there.
// Other sources need a cinematography term (hasStrong), a watchlist DoP or cine-specific gear (techStrong).
const CRAFT_RAW = FILTER_RULES_V4.outletCraftTerms || [];
const CRAFT_RE = new RegExp("(^|[^a-z0-9])(" + CRAFT_RAW.map((p) => fold(p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")([^a-z0-9]|$)");
/** True when a story from a cinematography outlet talks about the image (camera, light, lenses, framing, color…). */
// Figures of speech that use the same words ("shed light on", "in light of", "through the lens of")
const CRAFT_FIGURES = /(shed|sheds|shedding|throw|throws|cast|casts|casting) (new |some |more |a )?light on|in (the )?light of|light-hearted|(bring|brings|brought|come|comes|came) to light|make light of|(through|from) (the|a|an|his|her|their|our|my) lens(es)? of/g;
export function craftWords(text) {
  return CRAFT_RE.test(" " + fold(String(text || "")).replace(CRAFT_FIGURES, " ") + " ");
}
/** A podcast whose name says it is about cinematography (not "cinématographe" = cinema, or film criticism). */
// Shows that mix in stills photography ("Photography & Cinematography") count as general film shows.
export function isCineShow(name) {
  const n = norm(String(name || "")).replace(/directors? of photography/g, "dop");
  return /\bcinematograph(y|er|ers)\b|camera department|\bdops?\b|deakins/.test(n) && !/critique|cinematographe|cinematographie|photograph/.test(n);
}

// ---------- 16 research topics (inferred, shown as "auto" on the site) ----------
// Each topic has "sure" terms (set and trade vocabulary that rarely means anything else) and "weak" terms
// (everyday words such as light, frame, colour, grade, raw) that only count when the same text also talks about
// cinematography (CINE_CTX). Matching is on whole words, case-insensitive, on the title + snippet (original and English).
// Research topics are computed when the search index is built, not stored in data/feed, so changing them needs no
// RULES bump and no clean-feed pass: the next index build relabels the whole archive.
const CINE_CTX = /\b(cinematograph\w*|director of photography|DoPs?|camera\w*|lens\w*|shot on|shooting|filmmak\w*|on set|gaffer|colou?rist|footage|frames? rate|image|visuals?|imax|steadicam|anamorphic)\b/i;
const W = (s) => new RegExp("(?<![\\p{L}\\p{N}])(?:" + s + ")(?![\\p{L}\\p{N}])", "iu");
export const RESEARCH_TOPICS = [
  ["camera", "Camera",
    W("arri|alexa(?: ?(?:35|65|mini(?: lf)?|lf|265))?|arricam|arriflex|sony venice(?: 2)?|venice 2|burano|sony fx[369]|fx3|fx6|red (?:komodo|v-raptor|raptor|monstro|dragon|helium)|v-raptor|panavision dxl2?|panaflex|millennium xl2?|blackmagic (?:ursa|pyxis|cinema camera)|ursa cine|canon c(?:300|500|70|80|400)|eos c\\d{2,3}|imax(?: 65 ?mm| cameras?| 65| film cameras?)|bolex|aaton|cinema cameras?|camera bodies|camera bod(?:y)?|large[- ]format camera|vistavision"),
    W("cameras?|65 ?mm")],
  ["lens", "Lens",
    W("anamorphics?|spherical lens(?:es)?|cooke(?: s[478]i?| anamorphic| panchro)?|master primes?|signature primes?|supreme primes?|ultra primes?|atlas orion|panavision (?:c-series|e-series|g-series|primo)|primo 70|leitz (?:primes|elsie|summilux)|zeiss (?:supreme|ultra|master|super speed)s?|super speeds?|canon k-?35|kowa|lomo|hawk v-lite|diopters?|split diopter|focal lengths?|vintage glass|vintage lenses|rehoused lenses|zoom lens(?:es)?|prime lens(?:es)?|wide-angle lens|telephoto|macro lens|tilt-shift|lens choice|lens package|lensing|bokeh|focus pull(?:er|ing)?|1st ac|first ac"),
    W("lens(?:es)?|primes|zooms?|glass")],
  ["film-stock", "Film Stock",
    W("film stocks?|kodak vision ?3|vision ?3|kodak (?:5219|5207|5213|5203|5222|500t|250d|200t|50d|ektachrome|double-x|tri-x)|5219|5207|5213|5203|500t|250d|ektachrome|double-x|fujifilm eterna|orwo|(?:shot |shooting |filmed |on )celluloid|celluloid (?:film|stock|prints?|projection|negative)|photochemical|shot on (?:35|16|65|70) ?mm|shot on film|on 35 ?mm|on 16 ?mm|super ?16|super ?8|super ?35|35 ?mm film|16 ?mm film|65 ?mm film|70 ?mm (?:film|print)|film negative|negative stock|reversal (?:film|stock)|release prints?|answer print|film lab(?:oratory)?|fotokem|kodak"),
    W("35 ?mm|16 ?mm|70 ?mm|film grain|grain|print|negative")],
  ["digital-format", "Digital Format",
    W("arriraw|x-ocn|prores(?: raw| 4444| 422)?|redcode(?: raw)?|blackmagic raw|braw|cinema dng|log ?c ?[34]?|s-log ?3|slog3|s-gamut ?3?|open gate|full[- ]frame sensor|large[- ]format sensor|super 35 sensor|vistavision sensor|sensor size|dynamic range|dual (?:native|base) iso|native iso|bit depth|10-bit|12-bit|16-bit|4:4:4|4:2:2|hdr grade|dolby vision|codec|recording format|frame rates?|high frame rate|hfr|48 ?fps|120 ?fps|resolution of \\d+k"),
    W("raw|sensor|8k|6k|4k|log|hdr|fps")],
  ["lighting", "Lighting",
    W("lighting (?:design|setup|plan|package|choices?|scheme)|key light|fill light|back ?light(?:ing)?|rim light|edge light|negative fill|bounce(?: board| light)?|book light|soft ?box|space lights?|china balls?|chimera|hmis?|tungsten|skypanels?|aputure|astera(?: tubes)?|kino ?flos?|creamsource|arri orbiter|litemat|nanlux|led (?:panels?|tubes?|walls?)|practicals?|practical lights?|available light|natural light|motivated light(?:ing)?|chiaroscuro|low[- ]key|high[- ]key|gaffers?|best boy electric|electricians?|sparks|day[- ]for[- ]night|night exteriors?|moonlight|magic hour|golden hour|blue hour|candlelight|firelight|light(?:ing)? the (?:scene|set|actors?|faces?)|lit (?:the|with|by|a)|top ?light|side ?light"),
    W("lighting|light|lights|lit|shadows?|contrast|silhouettes?")],
  ["exposure", "Exposure",
    W("t-?stops?|f-?stops?|stop down|wide open|light meters?|incident (?:reading|meter)|spot meter|false colou?r|waveforms?|histogram|zebras|overexpos\\w*|underexpos\\w*|exposure index|ei ?\\d{3,4}|iso ?\\d{3,5}|push(?:ed)? (?:one|two|a) stops?|pull(?:ed)? (?:one|two|a) stops?|pushed? process(?:ing)?|exposure latitude|highlight roll-?off|clipping|middle gr[ae]y|grey card|exposure"),
    W("exposing|expose")],
  ["composition", "Composition",
    W("composition(?:s|al)?|compositional|rule of thirds|symmetr(?:y|ical)|negative space|leading lines|depth staging|deep focus|shallow depth of field|depth of field|foreground|tableau(?:x)?|visual language|visual grammar|frame within a frame|lens height|eye level|low angles?|high angles?|dutch angles?|single-point perspective"),
    W("composed|composing")],
  ["framing", "Framing",
    W("framing|aspect ratios?|2\\.39(?::1)?|2\\.35(?::1)?|1\\.85(?::1)?|1\\.66(?::1)?|1\\.33(?::1)?|1\\.37(?::1)?|1\\.43(?::1)?|4:3|academy ratio|scope ratio|widescreen|letterbox(?:ed|ing)?|close-?ups?|extreme close-?ups?|medium shots?|wide shots?|establishing shots?|over-the-shoulder|two-?shots?|insert shots?|shot sizes?|headroom|lead room|nose room|coverage|shot list|storyboards?"),
    W("frame|framed|frames")],
  ["blocking", "Blocking",
    W("blocking|staging|mise[- ]en[- ]sc[eè]ne|choreograph(?:y|ed|ing)|eyelines?|actors'? marks|hit (?:their|the) marks?|rehearsals?|rehearsed|camera rehearsal|line[- ]up|walk-?through|180[- ]degree rule|crossing the line"),
    null],
  ["movement", "Camera Movement",
    W("steadicam|dolly(?: shots?| track| zoom)?|technocrane|super ?techno|crane shots?|cranes?|jib arm|handheld|hand-held|gimbal|ronin|trinity rig|movi|tracking shots?|oners?|long takes?|single takes?|one[- ]shot|one continuous (?:shot|take)|whip pans?|crash zooms?|dolly zoom|vertigo shot|push-?ins?|pull-?outs?|pans? and tilts?|tilt shots?|drone shots?|fpv drones?|aerials?|cable ?cam|spidercam|camera move(?:s|ment)?|moving camera|snorricam|bodycam"),
    W("zooms?|pans?|tilts?")],
  ["color", "Color",
    W("colou?r grad(?:e|ed|es|ing)|colou?rists?|luts?|show luts?|look-?up tables?|colou?r palettes?|colou?r science|colou?r pipeline|colou?r space|aces|acescct|rec\\.? ?709|rec\\.? ?2020|p3|davinci resolve|baselight|digital intermediate|di (?:suite|session)|skin tones?|teal and orange|bleach bypass|desaturat\\w*|monochrome|black[- ]and[- ]white|b&w|technicolor|colou?r temperature|white balance|kelvin"),
    W("colou?rs?|colou?red|grade|graded|grading|palette|hues?|tones?")],
  ["filtration", "Filtration",
    W("filtration|nd filters?|neutral density|ird?nd|variable nd|pro-?mist|black pro-?mist|black satin|glimmerglass|hollywood black magic|classic soft|soft fx|tiffen|schneider (?:filters|hollywood)|polari[sz](?:er|ing) filters?|polari[sz]ers?|diffusion filters?|in-camera diffusion|net(?:s)? behind the lens|stocking on the lens|optical filters?|streak filters?|star filters?|matte box"),
    W("filters?|diffusion|haze|smoke")],
  ["grip", "Grip",
    W("key grips?|dolly grips?|best boy grip|grips?|rigging|riggers?|c-stands?|overheads?|butterfl(?:y|ies)|silks?|solids|flags|floppies|ultrabounce|griffolyn|rags|12x12|20x20|car mounts?|hostess tray|hood mount|russian arm|camera cars?|process trailer|low ?loader|condors?|scissor lifts?|lighting balloons?|dana dolly|fisher dolly|chapman|sliders?|speed rail"),
    null],
  ["production-design", "Production Design",
    W("production designers?|production design|set design(?:ers?)?|set decorat(?:or|ion)|art direct(?:ion|ors?)|built sets?|sets? built|soundstages?|backlots?|practical locations?|location scout(?:ing)?|costume design(?:ers?)?|wardrobe|period details?|props? master|world-?building|design palette|matte paintings?"),
    null],
  ["post", "Post-production",
    W("post-?production|vfx|visual effects|cgi|compositing|composited|virtual production|led volume|icvfx|in-camera vfx|stagecraft|unreal engine|rotoscop\\w*|green ?screen|blue ?screen|chroma key|digital intermediate|finishing|conform(?:ed|ing)?|online edit|offline edit|picture lock|editors?|editing|cut(?:ting)? room|sound mix|imax (?:dmr|conversion)|remaster(?:ed|ing)?|restor(?:ed|ation)|4k restoration|scan(?:ned)? at \\dk"),
    null],
  ["workflow", "Workflow",
    W("workflows?|dits?|digital imaging technicians?|data wrangl\\w*|on-set (?:colou?r|grading|monitoring|lut)|camera tests?|lens tests?|wardrobe tests?|makeup tests?|prep(?:aration)? (?:weeks?|period)|camera prep|camera reports?|dailies|rushes|proxies|media management|camera department|camera crew|second unit|splinter unit|multi-?camera|two-camera|a and b cameras?|a-camera|b-camera|previs(?:ualization)?|techvis|shot planning|look development|look book|lookbook|camera notes"),
    W("pipeline")],
];
export const RESEARCH_LABEL = Object.fromEntries(RESEARCH_TOPICS.map(([k, l]) => [k, l]));
export function researchTags(text) {
  const t = String(text || "");
  const ctx = CINE_CTX.test(t);
  return RESEARCH_TOPICS.filter(([, , sure, weak]) => sure.test(t) || (ctx && weak && weak.test(t))).map(([k]) => k);
}

// Score adjustment from config/filter-rules.json: tier 2 words found in the text (weight each, at most 3) plus the
// penalties whose pattern matches the headline. drop: the total of the penalties reaches dropAt.
const TIER2 = FR.tier2.terms.map((t) => fold(t));
export function ruleAdjust(title, text) {
  const f = " " + fold(String(text || "")) + " ";
  const t2 = Math.min(3, TIER2.filter((w) => f.includes(w)).length) * FR.tier2.weight;
  // scope "cinematography": the penalty only keeps the story out of the cinematography stream (it may still be
  // film news: casting, a streaming list); the others drop the story everywhere
  const hit = FR.penalties.filter((p) => p.re.test(String(title || "")));
  const pen = hit.filter((p) => !p.cine).reduce((n, p) => n + p.w, 0);
  const cinePen = hit.filter((p) => p.cine).reduce((n, p) => n + p.w, 0);
  return { add: t2 + pen + cinePen, drop: pen < 0 && pen <= FR.dropAt, notCine: cinePen < 0 && cinePen <= FR.dropAt };
}

// ---------- Cinematography gate (5 Dec 2026) ----------
// screen() decides whether a story may stand in the cinematography stream (and on Videos and Podcasts). Four layers:
// 1 republishers and press-release wires (config/gather.json "syndication": never gathered at all), 2 hard headline
// patterns (politics, mainstream entertainment, other crafts, corporate PR, promotions, empty social prompts) unless
// the headline itself carries a core cinematography term, 3 source-tier strictness (cinematography outlets pass;
// gear outlets need cine gear or technique; the film press, mixed channels and searches need an explicit
// cinematography signal in the headline or the opening), 4 tests (tests/test-classify.mjs).
// It is used by the gatherer, by scripts/build-indexes.mjs (data/feed/offfront.json: stories gathered under older
// rules that now fail) and, through that file, by the site.
// "<Role> <Capitalised Name>": the headline is about that person's craft (directors are not on the list: they talk
// about the image as often as cinematographers do)
const ROLE_SUBJECT = /\b(?:[Pp]roducers?|[Ee]xecutive [Pp]roducer|[Ee]ditors?|[Cc]omposers?|[Ss]creenwriters?|[Ww]riters?|[Aa]ctors?|[Aa]ctress(?:es)?|[Ss]tars?|[Ss]howrunners?|[Pp]roduction [Dd]esigners?|[Cc]ostume [Dd]esigners?|[Cc]asting [Dd]irectors?|[Ss]ound [Dd]esigners?|[Ss]ound [Mm]ixers?|[Ss]upervising [Ss]ound [Ee]ditors?|VFX [Ss]upervisors?|[Cc]horeographers?|[Mm]ake-?[Uu]p (?:[Aa]rtists?|[Dd]esigners?)|[Hh]air (?:and|&) [Mm]ake-?[Uu]p)\s+\p{Lu}\p{L}+(?:\s+\p{Lu}\p{L}+)+/u;
export const CORE_TERM = /cinematograph|director of photography|\bgaffer|anamorphic|\b(16|35|65|70) ?mm\b|\bimax\b|\barri\b|\balexa\b|panavision|\bkodak\b/i;
const CINE_SIGNAL_RE = /cinematograph|director of photography|\bd\.?o\.?p\.?\b|\bgaffer|anamorphic|\b(8|16|35|65|70) ?mm\b|\bimax\b|\barri\b|\balexa\b|panavision|\bkodak\b|\bred (komodo|raptor|v-raptor|dsmc)|\bvenice 2?\b|\bcamera (operator|work|test|movement|moves?|angles?|placement|department)\b|\b(shot|lensed|filmed) (on|with|in)\b|\blens(es|ing)?\b|\blighting\b|\bcolou?r (grade|grading|science)\b|\bvisual (language|style|look)\b|\bframing\b|\bcinema camera|\bfilm stock|\b(?:camera|film|original) negative\b|steadicam|\bfocus pull|\bdolly\b|\bcrane shot|x-ocn|arriraw|\bbraw\b|prores raw|redcode/i;
// Society letters count only as a credit after a person's name ("Roger Deakins, ASC, BSC", "Lol Crawley BSC") or
// beside the society's own events ("BSC Awards"): bare "BSC" is also Hertha BSC, BSC Young Boys and the Barcelona
// Supercomputing Center (13 Dec 2026)
const SOC_WORDS = ["Awards?", "Nominations?", "Nominees?", "Winners?", "Members?", "Magazine", "Clubhouse", "Masterclass", "Manual", "Expo", "President", "Spotlight", "Lifetime", "Board", "Show"]
  .map((w) => w + "|" + w.toLowerCase() + "|" + w.toUpperCase().replace("S?", "S?")).join("|");
export const SOCIETY_CREDIT = new RegExp("\\p{Lu}[\\p{L}'’.-]+\\s+\\p{Lu}[\\p{L}'’.-]+(?:,?\\s+(?:CBE|OBE|MBE|BAFTA|ACE|VES))*,?\\s+(?:ASC|BSC|AFC|CSC|ACS|AIC|AEC|NSC|ISC|HKSC|FSF|DFF|BVK|SBC|ADF|AMC|PSC|SASC|NZCS|SSC|IMAGO)\\b|\\b(?:ASC|BSC|AFC|CSC|ACS|AIC|NSC|SASC|NZCS|IMAGO)\\s+(?:(?:NSW|VIC|QLD|WA|SA|NT|TAS|ACT)\\s+)?(?:" + SOC_WORDS + ")\\b", "u");
const DP_ROLE_CREDIT = /\bDP\s+(?!World\b)\p{Lu}[\p{L}'’.-]+\s+\p{Lu}[\p{L}'’.-]+\s+(?=(?:shoots?|shot|lensed|on|talks?|discusses|describes|explains|reveals|creates|lights?|lighting|films?|filming|working|works?)\b)|\b\p{Lu}[\p{L}'’.-]+(?:\s+\p{L}[\p{L}'’.-]+){1,2}['’]s\s+DP\b|\b(?:film|cinema|movie|festival|fest|award|honou?r|prize)\b.{0,80}\bDP\s+(?!World\b)\p{Lu}[\p{L}'’.-]+\s+\p{Lu}[\p{L}'’.-]+\b/iu;
// The trade's newer words (VistaVision, ACES, DI, Technocrane, Sony VENICE…): config/filter-v4.json cinematography.modernTerms
const CINE_CFG = FILTER_RULES_V4.cinematography || {};
const MODERN = new RegExp(CINE_CFG.modernTerms || "(?!)", "i");
// "How DP Lawrence Sher Translates…", "DP/Co-Director Neil Berkeley on…"; DP World is a port company
const HOW_DP = /\b(?:[Hh]ow|[Ww]hy|[Bb]y|[Ww]ith|[Mm]eet) DP (?!World)\p{Lu}[\p{L}'’.-]+ \p{Lu}|\bDP\/(?:Co-?)?(?:Director|Operator|Producer) \p{Lu}/u;
const CINE_SIGNAL = { test: (s) => CINE_SIGNAL_RE.test(s) || MODERN.test(String(s || "")) || HOW_DP.test(String(s || "")) || DP_ROLE_CREDIT.test(String(s || "")) || SOCIETY_CREDIT.test(String(s || "")) };
const NAME_CONTEXT_RE = /cinematograph|\bd\.?o\.?p\.?\b|director of photography|shot by|lensed|camera|lighting|\b(16|35|65|70) ?mm\b|\bfilms?\b|cinema|movie|documentary|\b(look|shot|shoot|shooting|visuals?)\b|\b(on|talks|interview|discusses|honou?red|honou?rs|tribute|award|dies|dead|obituary|career|retrospective)\b|攝影|摄影|撮影|촬영|التصوير|fotograf|photograph|電影|电影|映画|영화|\bphim\b|pel[ií]cula|\bfilme?s?\b|cin[ée]ma|\bkino\b|фильм|кино|فيلم|سينما|hollywood|\boscars?\b|festival/i;
export const NAME_CONTEXT = { test: (s) => NAME_CONTEXT_RE.test(s) || DP_ROLE_CREDIT.test(String(s || "")) || SOCIETY_CREDIT.test(String(s || "")) };
const NAME_FILM = /cinematograph|\bd\.?o\.?p\.?\b|director of photography|shot by|lensed|\bcamera|\blighting\b|\b(16|35|65|70) ?mm\b|\bfilms?\b|filmmak|cinema|\bmovies?\b|documentar|\b(shoot|shooting|shot (?:on|in|with))\b|攝影|摄影|撮影|촬영|التصوير|電影|电影|映画|영화|\bphim\b|pel[ií]cula|\bfilme?s?\b|cin[ée]ma|\bkino\b|фильм|кино|فيلم|سينما|hollywood|\boscars?\b|\bbafta\b|camerimage|retrospective/i;
const NAME_OFF = /\b(music|musician|songs?|songwriter|singer|concerts?|albums?|band|gig|records|ceo|chairman|chief executive|bank|stocks?|shares|investors?|politic\w*|minister|mayor|council|police|court|church|pastor|football|soccer|basketball|baseball|real estate|state assets?|serious crimes?|criminal|crime|investigat(?:ion|ions|ive|or|ors)|prosecut(?:or|ors|ion)|law enforcement|public safety|interior ministry|regional chiefs?|commissioner|government|agency headquarters)\b|사장|회장|대표이사|국유재산|대통령 표창|의원|장관|경찰|수사|검찰|범죄|음악|가수|노래|音乐|音樂|歌手|演唱会|演唱會|新歌|社長|議員|ca sĩ|âm nhạc/i;

const FG_LIST = /^\d+\b.{0,60}\byou can (?:stream|watch)\b|^\d+\s+(?:best|worst|greatest|underrated|overrated|most|movies|films|shows|things|reasons|times|actors|actresses|characters|scenes)\b|\b(?:movies|films|shows) like\b|\branked\b|\branking (?:every|all)\b|\bby tomatometer\b|\bwhere to (?:stream|watch)\b|\bhow to watch\b|\bending explained\b|\bpost-credits?\b|\beaster eggs?\b|\bfan theor\w*|\bmade (?:him|her|them) a star\b|\byou (?:didn't|never) knew\b|\bquiz\b|\bhoroscope\b|\bbest new \w+ (?:movies|films|shows)\b|\bnew (?:on|to) (?:netflix|streaming|max|prime video|hulu|disney\+)\b|\bstreaming this (?:week|weekend|month)\b|\bwhat to watch\b|\bgift guide\b|\bmemes?\b|\bhere'?s what we know\b|\bmust list\b/i;
const GAME_NEWS = /\b(video games?|gaming|esports|playstation|xbox|nintendo|roblox|fortnite|minecraft|gameplay|game developers?|game studios?|game publishers?|gamers?|game of the year|best game|game awards?|bafta games?|gaming news|game industry|game longlist)\b/i;
const GAME_ACTION = /\bgame (?:sets?|reveal(?:s|ed)?|announc(?:e|es|ed|ing)|launch(?:es|ed|ing)?|releas(?:e|es|ed|ing)|release date|developer|studio)\b/i;
const GAME_AWARDS = /\b(?:bafta )?game awards?\b/i;
const GAME_ADAPTATION = /\b(adaptations?|adapted|based on|inspired by)\b/i;
const SCREEN_PROJECT = /\b(film|movie|series|television|tv|season \d+|episodes?|showrunner|scripted series|streaming series)\b/i;
function gameNews(text, allowScreenAdaptations = false) {
  const t = String(text || "");
  // Cast and trailer headlines for the game can omit "game" and match a DoP's namesake.
  if (/\bthe witcher (?:iv|4)\b/i.test(t) && /\b(?:casts?|joins?|joining|trailer|villain)\b/i.test(t)
      && !SCREEN_PROJECT.test(t) && !GAME_ADAPTATION.test(t)) return true;
  if (!GAME_NEWS.test(t) && !GAME_ACTION.test(t)) return false;
  if (allowScreenAdaptations && ((GAME_ADAPTATION.test(t) && SCREEN_PROJECT.test(t)) || (GAME_AWARDS.test(t) && SCREEN_PROJECT.test(t)))) return false;
  return true;
}
// Photo-only stories may share translated credit phrases with cinematography (e.g. "autor zdjęć").
const NONFILM_PHOTO = /\b(photographer|photography|photo exhibition|photographic exhibition|photography exhibition|photobook|street photography|railway exhibition|locomotives?)\b|autor(?:ka)?\s+zdjęć/iu;
const PHOTO_CONTEXT = /\b(exhibition|gallery|museum|railway|locomotive|street|wildlife|photo album)\b|wystaw|kolei|parowoz/i;

// Rules unique to the cinematography lane. Shared hard/context exclusions live in config/filter-v4.json.
const SCREEN_EXTRA_HARD = (FILTER_RULES_V4.screenExtraHardExclusions || []).map(({id,pattern}) => [id,new RegExp(pattern,"i")]);
function socialPrompt(title, names) {
  const t = String(title || "").trim();
  if (t.length > 55 || !/\?\s*$/.test(t)) return false;
  if ((names || []).some((n) => t.includes(n))) return false;
  if (/["“‘'][^"”’']{2,}["”’']/.test(t) && !/\b(what's|whats|what is|which|who)\b/i.test(t.split(/["“‘']/)[0] || "")) return false; // names a film
  return !CINE_SIGNAL.test(t);
}
// Film festivals by name (config/festivals.json: Camerimage, Berlinale, Sundance… have no "film" in the name)
const FEST_NAMES = (() => { try { const c = JSON.parse(fsSync.readFileSync(pathMod.join(pathMod.dirname(fileURLToPath(import.meta.url)), "..", "..", "config", "festivals.json"), "utf8")); return [...(c.festivals || []), ...(c.ceremonies || [])].flatMap((f) => [f.name, f.short]).filter((n) => n && n.length >= 3).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")); } catch { return []; } })();
const FILM_FEST = new RegExp("\\b(films?|cinema\\w*|cin[eé]\\w*|movies?|screen\\w*|documentar\\w*|shorts?|animat\\w*|directors?|premieres?|cinematograph\\w*|camera\\w*|\\w*camerimage|berlinale|tiff|sxsw|idfa|iffr|docfest|cph:dox|hot docs|raindance|annecy|sitges|karlovy vary" + (FEST_NAMES.length ? "|" + FEST_NAMES.join("|") : "") + ")\\b", "i");
/** story: { title, desc, trust ("core" | "craft" | "tech" | "film" | "" for searches), names: [watchlist DoPs], tags: [gear tags] } */
// Acting awards (12 Dec 2026: "Directly Selected by Cinematographers, Chae Jong Hyeop Wins Best Actor at the 2026
// Grimae Awards", from an Indonesian search): the subject is an actor's prize, even when cinematographers voted. A
// cinematography, lighting or camera prize in the same headline keeps the story ("Best Cinematography at Grimae").
const ACTING_AWARD = /\b(?:best|outstanding)\s+(?:lead(?:ing)?\s+|supporting\s+|new\s+|male\s+|female\s+|young\s+)?(?:actor|actress|performance by an? (?:actor|actress))\b|\b(?:actor|actress)\s+of\s+the\s+year\b|\bbest\s+(?:male|female)\s+(?:lead|performance|performer)\b|\b(?:aktor|aktris)\s+(?:utama\s+|pendukung\s+)?terbaik\b|\bpemeran\s+(?:utama\s+|pendukung\s+)?(?:pria|wanita)\s+terbaik\b|남우주연상|여우주연상|남우조연상|여우조연상|남자연기상|여자연기상|신인남우상|신인여우상|연기상|최우수\s*(?:남자|여자)?\s*(?:배우|연기)상?|(?:남자|여자)\s*배우상|最佳(?:男|女)(?:主角|配角|演员|演員)|(?:主演|助演)(?:男優|女優)賞/i;
const ACTOR_PICK = /\b(?:actors?|actress(?:es)?)\s+(?:selected|chosen|picked|voted)\s+by\s+(?:the\s+)?(?:cinematographers?|dops?|directors? of photography)\b|\b(?:cinematographers?|dops?)\s+(?:select|choose|pick|vote for|name|honou?r)s?\s+(?:an?\s+|the\s+)?(?:actor|actress)\b|\b(?:aktor|aktris)\s+(?:yang\s+)?dipilih\b|촬영감독(?:들)?이\s*(?:뽑|선정|선택)한\s*(?:배우|연기)/i;
const CINE_AWARD = /\b(?:best|outstanding)\s+(?:cinematography|cinematographer|lighting|camera(?:work)?|visual)\b|\bcinematography\s+(?:award|prize|winner)|sinematografi\s+terbaik|penata\s+kamera\s+terbaik|촬영상|조명상|\b(?:golden|silver|bronze)\s+frog\b|camera\s+prize/i;
export function actorAward(...titles) {
  const t = titles.filter(Boolean).join(" | ");
  if (!t || CINE_AWARD.test(t)) return null;
  return ACTING_AWARD.test(t) || ACTOR_PICK.test(t) ? { code: "actor_award", why: "acting award" } : null;
}
// The profession word as the only cinematography evidence ("selected by cinematographers", "DP X attached"): the
// headline and lede with the profession taken out carry no craft term, gear or cinematography phrase
const PROFESSION = /\b(?:cinematographers?|directors? of photography|d\.?o\.?p\.?s?)\b|sinematografer|penata kamera|촬영감독(?:들)?|撮影監督|摄影指导|攝影指導/gi;
const VOTING_ROLE = /\b(?:selected|chosen|picked|voted|named)\s+(?:directly\s+)?by\s+(?:the\s+|korean\s+|fellow\s+)?(?:cinematographers|dops|directors of photography)\b|\bcinematographers'?\s*(?:pick|choice|vote|poll)\b|dipilih\s+(?:langsung\s+)?oleh\s+(?:para\s+)?sinematografer|pilihan\s+(?:para\s+)?sinematografer|촬영감독(?:들)?이\s*(?:뽑|선정|선택)/i;
const ACTOR_WORD = /\b(?:actors?|actress(?:es)?|cast|stars?|starring|lead roles?|aktor|aktris|pemeran)\b|배우|演员|演員|俳優/i;
export function professionOnly(title, lede = "") {
  const s = (String(title) + " " + String(lede)).replace(PROFESSION, " ");
  return !(CINE_SIGNAL.test(s) || hasStrong(s) || techStrong(s));
}
// Still photography, consumer gear and forum small talk (24 Dec 2026): reject rules of the Cinematography gate, each with
// its reason code. A forum's own rules apply only to forums ("forum": true on the feed, or cinematography.com).
const CINE_REJECT = (CINE_CFG.reject || []).map((r) => ({ code: r.code, forum: !!r.forum, re: new RegExp(r.pattern, "i"), unless: r.unless ? new RegExp(r.unless, "i") : null }));
const CINEMA_ONLY = new RegExp(CINE_CFG.cinemaOnlyTerms || "(?!)", "i");
const FORUM_FEED = new Set(), CINEMA_ONLY_FEED = new Set();
const FORUM_DOM = /(^|\.)cinematography\.com$/i, CINEMA_ONLY_DOM = /(^|\.)(?:lensrentals\.com|redsharknews\.com)$/i;
const FORUM_CRAFT = /\bday[- ]for[- ]\w+|\bhighlights?\b|\bwindows?\b|\bexposure\b|\bgels?\b|\bdiffusion\b|\bbounce\b|\bfilm grain\b|\bstops?\b|\blooks?\b|\bkino ?flo\b|\bstock\b|\bnegative\b/i;
const isForum = (story) => FORUM_FEED.has(String(story.feed || "")) || FORUM_DOM.test(String(story.dom || ""));
export function cineReject(story) {
  const forum = isForum(story);
  for (const t of [story.title, story.titleEn].filter(Boolean).map(String)) for (const r of CINE_REJECT) {
    if (r.forum && !forum) continue;
    const m = r.re.exec(t);
    // "Dirección de fotografía" is cinematography. Machine translation can
    // render it as "film photography direction", triggering the stills veto.
    if (m && r.code === "reject_still_photo" && t === story.titleEn && /^film photography$/i.test(m[0])
        && /\bfilm photography direction\b/i.test(t) && /\bdirecci[oó]n de fotograf[ií]a\b/i.test(story.title)) continue;
    if (m && !(r.unless && r.unless.test(t))) return { code: r.code, why: r.code.replace(/^reject_/, "").replace(/_/g, " ") + ": " + m[0].trim() };
  }
  if (gearScope({ t: story.title, te: story.titleEn, x: story.desc }) === "reject")
    return { code: "reject_consumer_gear", why: "outside cinema camera and optics coverage" };
  return null;
}
export function screen(story) {
  const policy = evaluateEditorialGate({ ...story, t: story.title, te: story.titleEn, x: story.desc, u: story.url, d: story.dom });
  if (!policy.pass) return { ok: false, why: policy.reason, code: policy.reason };
  const title = String(story.title || ""), lede = String(story.desc || "").slice(0, 320), trust = story.trust || "";
  const names = story.names || [];
  // Previously indexed videos can carry a film and DoP assigned from a travel idiom.
  if (story.mk && !titleContext(title, story.mk, names)) return { ok: false, why: "ambiguous film title", code: "insufficient_film_context" };
  const core = CORE_TERM.test(title);
  // Gazette scope: Film / Cinema and Film Awards only. Dedicated TV feeds and any series/television headline
  // are rejected before trusted-source or cinematography-craft exceptions can run.
  if (story.sec === "tv" || SEC_TV.test(String(story.feed || "")) || isTvStory(title, story.titleEn || "", lede)) {
    return { ok: false, why: "television and series are outside the Gazette scope", code: "irrelevant_tv_entertainment" };
  }
  { const cr = cineReject(story); if (cr) return { ok: false, why: cr.why, code: cr.code }; }
  // A new cinema camera or cine lens announced with its price is gear news, not a sale
  const launch = /\b(?:announc\w*|unveil\w*|introduc\w*|launch\w*|debuts?|releas\w*|first look|review)\b/i.test(title) && /\bcinema camera|\bcine\b|anamorphic|\barri\b|\bvenice\b|\bburano\b|v-raptor|komodo|ursa cine|eterna 55/i.test(title) && !/\b(?:sale|deals?|discount|save|lowest|price (?:drop|cut)|pre-?order|% off|under \$)/i.test(title);
  if (!launch && isGearSale(title + " " + lede)) return { ok: false, why: "camera or gear shopping promotion", code: "irrelevant_promotion" };
  // a celebrity's wedding, pregnancy, baby or dating news: out before any positive signal ("cinematographer husband")
  { const tb = tabloidPersonal(title); if (tb) return { ok: false, why: tb.why, code: tb.code }; }
  { const aa = actorAward(title, story.titleEn || ""); if (aa) return { ok: false, why: aa.why, code: aa.code }; }
  // Sport (13 Dec 2026): a sports outlet, or a sport headline that is not about a film or series; before every
  // positive signal (the "Awards: BSC Awards" search brought "BSC Young Boys vs Thun Kick-off Time…")
  { const sp = sportNews(title, story.dom || "", lede) || (story.titleEn ? sportNews(story.titleEn, "", lede) : null); if (sp) return { ok: false, why: sp.why, code: sp.code }; }
  // Not a story page: a section, category or directory title
  if (sectionTitle(title) || ascIssueIndex(story.titleEn, story.url || story.u)) return { ok: false, why: "not an article", code: "not_article" };
  const unified = filmNewsV4({ title, original:title, description:lede, leadText:story.contentSignals?.leadText || lede, contentSignals:story.contentSignals || {}, url:story.url || story.u || "", sourceTier:trust });
  // Explicit game-industry stories must not bypass the gate just because they came from a trusted outlet/channel.
  // A game-to-film/TV adaptation may belong in Film News, but it only enters the cinematography stream with a
  // genuine craft signal in the headline or lede.
  if (gameNews(title) && !CINE_SIGNAL.test(title + " " + lede)) return { ok: false, why: "gaming or esports" };
  // Ambiguous Polish photo-credit wording needs film/camera context when the headline is clearly about a photo exhibit.
  if (NONFILM_PHOTO.test(title) && PHOTO_CONTEXT.test(title + " " + lede) && !CINE_SIGNAL.test(title + " " + lede)) return { ok: false, why: "still photography, not film" };
  if (unified.hardReject || !unified.ok) return { ok:false, why:unified.why || "shared exclusion" };
  for (const [why, re] of SCREEN_EXTRA_HARD) {
    if (!re.test(title) || core || trust === "core") continue;
    return { ok:false, why };
  }
  if (socialPrompt(title, names)) return { ok: false, why: "social prompt" };
  if (trust === "core") return { ok: true, why: "cinematography outlet" };
  // Gray zone (12 Dec 2026): outside cinematography and craft outlets, the profession word as the only cinematography
  // evidence does not make a cinematography story when it is a voting role ("selected by cinematographers") or sits
  // beside an actor's casting; the search query that found the story, or the outlet, does not make it one either.
  // (A cinematographer hired, interviewed or honoured is the subject and stays: "Cinematographer X joins Y's film".)
  if (trust !== "craft" && trust !== "tech" && !names.some((n) => title.includes(n)) && professionOnly(title, lede)) {
    if (VOTING_ROLE.test(title)) return { ok: false, why: "cinematographers as voters, profession only", code: "insufficient_film_context" };
    if (/\b(to star|cast (as|in|for)|starring|lead roles?|in talks to star|offered the role|confirmed (for|to (star|appear|lead|join)) (an? |the |new |upcoming )*(drama|film|movie|series|role|project))\b/i.test(title) || (ACTOR_WORD.test(title) && (CASTING.test(norm(title)) || /\bjoins?\b/i.test(title)))) return { ok: false, why: "casting, profession only", code: "casting" };
  }
  // A festival that is not a film festival (12 Dec 2026: "WOW – Women of the World announces further line-up for
  // 2027 London festival" from a craft outlet): no film word, no film festival's name, no tracked cinematographer
  if (/\bfestivals?\b/i.test(title) && !core && !names.length && !FILM_FEST.test(title + " " + lede)) return { ok: false, why: "non-film festival" };
  const said = title + " " + lede;
  // A forum thread is not journalism: it stays when it speaks of the craft, not because of where it was posted
  if (isForum(story) && !(CINE_SIGNAL.test(said) || hasStrong(said) || craftWords(said) || techStrong(said) || FORUM_CRAFT.test(title))) return { ok: false, why: "forum thread without the craft", code: "reject_forum_noise" };
  // Gear outlets that also cover stills and consumer kit need a cinema term
  if ((CINEMA_ONLY_FEED.has(String(story.feed || "")) || CINEMA_ONLY_DOM.test(String(story.dom || ""))) && !CINEMA_ONLY.test(said)) return { ok: false, why: "gear outlet, no cinema term", code: "reject_consumer_gear" };
  if (trust === "craft") return { ok: true, why: "craft outlet" };
  // Another craft as the subject ("'Club Kid' Producer Alex Coco on … Shooting on Film", "Editor X on …",
  // "Composer Y Talks …"): the film press story of that craft, even when it mentions shooting on film, unless the
  // headline has a core cinematography term or names a tracked cinematographer
  if (ROLE_SUBJECT.test(title) && !core && !names.some((n) => title.includes(n))) return { ok: false, why: "another craft" };
  // How a known film was shot (scripts/lib/making.mjs), recognised by the gather from the film's title
  if (story.mk) return isMaking(title) ? { ok: true, why: "making of a film" } : { ok: false, why: "a video about the cast, not the photography" };
  const both = title + " " + lede;
  const gear = techStrong(both) || techTags(title, lede).length > 0 || (story.tags || []).length > 0;
  if (trust === "tech") return gear || hasStrong(both) || CINE_SIGNAL.test(both) ? { ok: true, why: "cine gear" } : { ok: false, why: "not cine gear" };
  // Film press, mixed channels and podcasts, searches: an explicit signal in the headline or the opening
  // (hasStrong also knows the cinematographer's title in other languages: 촬영감독, 撮影監督, مدير التصوير…)
  if (CINE_SIGNAL.test(title) || CINE_SIGNAL.test(lede) || hasStrong(both)) return { ok: true, why: "cinematography signal" };
  // A tracked name with nothing else (13 Dec 2026): namesakes in music, business and public life ("Lizzie Rose Music
  // Room presents Michael McDermott on Thursday", a music podcast with Sean O'Reilly, KAMCO's CEO 정정훈) passed on
  // generic words ("on", "talks"); a non-film cue and no film word keep them out
  if (names.length && NAME_CONTEXT.test(title + " " + lede)) {
    if (NAME_OFF.test(title + " " + lede) && !NAME_FILM.test(title + " " + lede)) return { ok: false, why: "namesake outside film", code: "insufficient_film_context" };
    return { ok: true, why: "watchlist DoP" };
  }
  if (gear) return { ok: true, why: "cine gear" };
  return { ok: false, why: "no cinematography signal" };
}
// A stored story, as build-indexes re-screens the archive. Original and translated headlines both receive the
// global game / still-photo exclusions before trusted-source handling; the translation is also judged as a
// cinematography signal when the original headline has no signal.
export function screenStored(x, trust) {
  const result = screenStoredStory(x, trust);
  if (result.ok && !videoInScope(x)) return { ok: false, why: "off-topic video", code: "video_scope" };
  return result;
}
function screenStoredStory(x, trust) {
  // the stored film-stock tag is not trusted (screen recomputes tags from the text): an older rule took "celluloid" in
  // "one of the biggest robberies in celluloid history" for film stock
  const base = { mk: x.mk || "", trust: trust ?? trustOf(x), names: x.n || [], tags: (x.tg || []).filter((t) => t !== "film") };
  // The gather-time gate runs before translation. On archive/index rebuilds, apply the same global exclusions to
  // the translated headline too, including stories from trusted core/craft sources.
  const titles = [x.t || "", x.te || ""].filter(Boolean).join(" ");
  { const tb = tabloidPersonal(x.te || "", x.t || ""); if (tb) return { ok: false, why: tb.why, code: tb.code }; }
  { const eg = evaluateEditorialGate(x); if (!eg.pass) return { ok: false, why: eg.reason, code: eg.reason }; }
  { const aa = actorAward(x.t || "", x.te || ""); if (aa) return { ok: false, why: aa.why, code: aa.code }; }
  if (sectionTitle(x.t || "", x.s) || (x.te && sectionTitle(x.te, x.s))) return { ok: false, why: "not an article", code: "not_article" };
  if ((x.v === "gnews" || x.v === "bing") && x.u && !/news\.google\.com/.test(x.u) && junkUrl(x.u)) return { ok: false, why: "not an article (listing URL)", code: "not_article" };
  const lede = [x.x || "", x.xe || ""].filter(Boolean).join(" ").slice(0, 320);
  if (gameNews(titles) && !CINE_SIGNAL.test(titles + " " + lede)) return { ok: false, why: "gaming or esports" };
  if (NONFILM_PHOTO.test(titles) && PHOTO_CONTEXT.test(titles + " " + lede) && !CINE_SIGNAL.test(titles + " " + lede)) return { ok: false, why: "still photography, not film" };
  const g = screen({ title: x.t || "", desc: x.x || "", titleEn: x.te || "", dom: x.d || "", feed: x.f || "", sec: x.sec || "", url: x.u || "", ...base });
  if (g.ok || g.why !== "no cinematography signal" || !x.te || x.te === x.t) return g;
  const e = screen({ title: x.te, desc: x.xe || "", feed: x.f || "", sec: x.sec || "", url: x.u || "", ...base });
  return e.ok ? { ok: true, why: e.why + " (English translation)" } : g;
}
// Republishers and press-release wires (config/gather.json "syndication")
const SYN = (() => {
  try {
    const c = JSON.parse(fsSync.readFileSync(pathMod.join(pathMod.dirname(fileURLToPath(import.meta.url)), "..", "..", "config", "gather.json"), "utf8")).syndication || {};
    return { d: (c.domains || []).map((x) => String(x).toLowerCase()), s: c.sourcePattern ? new RegExp(c.sourcePattern) : null };
  } catch { return { d: [], s: null }; }
})();
export function syndicated(domain, source) {
  const d = String(domain || "").toLowerCase().replace(/^www\./, "");
  return SYN.d.some((b) => d === b || d.endsWith("." + b)) || (!!SYN.s && SYN.s.test(String(source || "").trim()));
}
// Source tier of a stored story (its feed id or search label "f"), as the gatherer judged it
const GCFG = (() => { try { return JSON.parse(fsSync.readFileSync(pathMod.join(pathMod.dirname(fileURLToPath(import.meta.url)), "..", "..", "config", "gather.json"), "utf8")); } catch { return {}; } })();
const TIER = new Map();
for (const f of GCFG.feeds || []) { TIER.set(f.id, f.core ? "core" : f.type || ""); if (f.forum) FORUM_FEED.add(f.id); if (f.cinemaOnly) CINEMA_ONLY_FEED.add(f.id); }
for (const s of GCFG.siteSearches || []) TIER.set("Site: " + s.name, s.core ? "core" : s.type || "craft");
for (const c of GCFG.youtube || []) if (c.id) TIER.set(c.id, c.core ? "core" : c.filter === "all" ? "craft" : c.filter === "tech" ? "tech" : "film");
for (const p of GCFG.podcasts || []) if (p.id) TIER.set(p.id, p.core ? "core" : p.type || "craft");
export function trustOf(x) {
  const f = String(x.f || "");
  if (TIER.has(f)) return TIER.get(f);
  if (/^Tech: /.test(f)) return "tech";
  if (/^(Projects|Awards): /.test(f)) return "film";
  if (/^pod-/.test(f)) return isCinePodcast(x.s || "") ? "craft" : "film";
  return "";
}

// ---------- Film press gate (6 Dec 2026) ----------
// The film press stream (data/film, the Film press tab and Film News) is about cinema: films, filmmakers, festivals,
// awards, production, distribution, criticism. Left out: sport, music-industry and political news, celebrity private
// life and gossip, reality, talk and game shows, click lists and streaming guides, database
// pages (cast lists, photo galleries, people and company profiles), promotions. The rules are in film-news.mjs.
// Source domains are metadata only: CINE_OUTLET marks an undecided story from a specialist outlet as "uncertain";
// no outlet or hosting platform keeps an unrelated headline.
const CINE_OUTLET = /(^|\.)(variety\.com|deadline\.com|hollywoodreporter\.com|ew\.com|thewrap\.com|slashfilm\.com|goldderby\.com|rottentomatoes\.com|cineuropa\.org|screenanarchy\.com|sensesofcinema\.com|fangoria\.com|screendaily\.com|indiewire\.com|awardswatch\.com|nofilmschool\.com|asianmoviepulse\.com|boxofficepro\.com|the-numbers\.com|reverseshot\.org|lwlies\.com|thefilmstage\.com|theplaylist\.net|sundance\.org|tiff\.net|criterion\.com|highonfilms\.com|hancinema\.net|eiga\.com|filmcomment\.com|bfi\.org\.uk|cahiersducinema\.com|phantasmag\.com|afa-academy\.com|asiapacificscreenacademy\.com|filmmakermagazine\.com|cinemaescapist\.com|rogerebert\.com|slantmagazine\.com|inreviewonline\.com|ioncinema\.com|letterboxd\.com|povmagazine\.com|documentary\.org|cinephiliabeyond\.org|directorsnotes\.com|sabzian\.be|desistfilm\.com|cinemontage\.org|moviemaker\.com|cinematoday\.jp|windowsonworlds\.com|easternkicks\.com|latamcinema\.com|cine21\.com|filmbiz\.asia|filmcompanion\.in|mubi\.com|filmlinc\.org|theasc\.com|britishcinematographer\.co\.uk|camerimage\.pl|cinematographyworld\.com|ascmag\.com|frame\.io|postperspective\.com|befores-afters\.com|fxguide\.com|asoundeffect\.com|artofthecut\.)$/i;
const PROMO = /\| TIFF 365\b|\bTHR News Podcast\b|\bwomen in entertainment\b|\bwhat does .{2,30} mean to you\b|^\S+(?: \S+)? podcast$/i;
export const FILM_GATE_V = 12; // 11 (27 Dec 2026): followed series from data, unknown series by their making; 10 (26 Dec 2026): Industry News + curated scripted TV; 9 (24 Dec 2026): five subjects
/** Film press gate: {ok, why, code, uncertain, lane, filterTrace}. Outlet reputation is never a substitute for relevance.
 *  v5 (12 Dec 2026): the editorial decision is filmNewsCheck (film-news.mjs) with a reason code; hard exclusions
 *  can no longer be lifted by the V4 craft shield, a broad film word or a studio name (before, shieldApplied skipped
 *  the sport, private-life, unscripted-TV, music, politics and gossip checks, and the V4 context exclusions were
 *  computed but never applied to the film press). */
// Section feeds: which are TV or mixed (filtered to scripted series) by feed id
// The major film press of config/gather.json (press-ai.mjs has the same list for the gather)
const MAJOR_FEED = new Map((GCFG.feeds || []).filter((f) => f.majorFilmPress).map((f) => [f.id, f]));
const majorFeed = (x) => MAJOR_FEED.get(String(x.f || x.feed || "")) || null;
const NOISE_CODE = { gossip: "irrelevant_gossip", personal_life: "irrelevant_personal", fashion: "irrelevant_promotion", unscripted_tv: "irrelevant_tv_entertainment", streaming_guide: "irrelevant_streaming_guide", shopping: "irrelevant_promotion", off_topic: "insufficient_film_context" };
const SEC_TV = /(^|-)tv$/;
const SCRIPTED_TV = /\b(series|season \d+|seasons?|episodes?|showrunners?|limited series|miniseries|drama series|comedy series|pilot|spinoff|spin-off|prequel series|anthology|renewed|renewal|cancel(?:led|ed|s)?|axed|nixed|premiere date|finale|writers'? room|EPs?|executive producers?)\b|[‘“"][^’”"]{2,60}[’”"]/i;
const UNSCRIPTED_TV = /\b(snl|saturday night live|weekend update|cold open|monologue|late[- ]night|talk show|tonight show|the view|kimmel|fallon|colbert|seth meyers|reality|survivor|bachelor(?:ette)?|big brother|love island|real housewives|dancing with the stars|american idol|the voice|game show|jeopardy|wheel of fortune|news anchor|newscast|cnn|msnbc|fox news|nfl|nba|ufc|super bowl|broadcaster|ratings|nielsen|upfronts?|merger|carriage)\b/i;
// The subject a source is known for ("pillar" of a feed, site search, channel or show in config/gather.json): used only
// when neither the headline nor the publisher's own section says it, and never against a reject rule
const HINT = new Map();
for (const f of GCFG.feeds || []) if (f.pillar) HINT.set(f.id, f.pillar);
for (const s of GCFG.siteSearches || []) if (s.pillar) HINT.set("Site: " + s.name, s.pillar);
for (const p of [...(GCFG.podcasts || []), ...(GCFG.youtube || [])]) if (p.id && p.pillar) HINT.set(p.id, p.pillar);
export const pillarHint = (x) => HINT.get(String(x.f || x.feed || "")) || "";
const FILM_FEED = (x) => ["film", "craft", "core"].includes(TIER.get(String(x.f || x.feed || "")) || "");
// The trade press covers music and television too: there an interview must name a film
const TRADES = /(^|\.)(variety|deadline|hollywoodreporter|ew|thewrap|indiewire|goldderby)\.com$/i;
const LOCAL = (() => { const c = (FILTER_RULES_V4.filmNews || {}).localPress || {}; return { d: c.domains || [], s: new RegExp(c.sources || "(?!)", "i") }; })();
const localPress = (x, dom) => LOCAL.d.some((d) => dom === d || dom.endsWith("." + d)) || LOCAL.s.test(String(x.s || "").trim());
/** Editorial exclusions precede both AI and craft/source preferences. */
export function filmGate(x) {
  // Nothing, including an old positive verdict, can override a shared hard exclusion.
  const hard = evaluateEditorialGate(x, { isFilmGate: true, skipThreeTier: true });
  if (!hard.pass) {
    const code = ({ not_article: "not_article", corporate_finance: "reject_industry_biz", list_filler: "reject_listicle",
      clickbait_rumor_fluff: "reject_gossip", blocked_tabloid_domain: "reject_gossip", south_asia_commercial_pr: "reject_pop_promo",
      unrelated_namesake: "insufficient_film_context", unrelated_bts: "insufficient_film_context" })[hard.reason] || "irrelevant_promotion";
    return { ok: false, code, why: hard.reason, detail: hard.reason, lane: "reject",
      filterTrace: { lane: "reject", action: "reject", matchedRules: [hard.reason], matchedField: hard.field || "editorial", shieldApplied: false, grayZone: false, reason: hard.reason, clusterKey: "" } };
  }
  const g = pressGate(x), m = majorFeed(x);
  if (g.ok) {
    const tiered = evaluateEditorialGate(x, { isFilmGate: true });
    if (!tiered.pass) {
      return { ok: false, code: "irrelevant_promotion", why: tiered.reason, detail: tiered.reason, lane: "reject",
        filterTrace: { lane: "reject", action: "reject", matchedRules: [tiered.reason], matchedField: "editorial", shieldApplied: false, grayZone: false, reason: tiered.reason, clusterKey: "" } };
    }
  }
  // an address that is no article, a republisher or a foreign headline waiting for its translation: the rules alone
  if (!m || g.code === "not_article" || g.pending || !String(x.te || x.title || x.t || "").trim()) return g;
  const title = String(x.te || x.title || x.t || ""), original = String(x.t || x.title || ""), url = String(x.u || x.url || ""), ai = x.ai && (x.ai.k === 0 || x.ai.k === 1) ? x.ai : null;
  const say = (ok, code, rule, detail) => ({ ...g, ok, why: ok ? "" : code, code, pillar: ok ? code : undefined, by: ok ? "press" : undefined, detail, uncertain: false, lane: ok ? "film_press" : "reject", filterTrace: { ...(g.filterTrace || {}), lane: ok ? "film_press" : "reject", action: ok ? "accept" : "reject", matchedRules: [ok ? rule : code], matchedField: ai ? "ai" : "headline", reason: detail } });
  // An AI keep can resolve ambiguity, never reinstate an ad or database page.
  if (!g.ok && (g.code === "irrelevant_database" || /^(?:betting-promo|crypto-promo|coupon-deal|explicit-product-ad|url-commercial-path|dp-world-entity|korean-democratic-party-politics|gear sale)$/.test(g.detail))) return g;
  const n = majorNoise({ title, original: original !== title ? original : "", url, desc: x.xe || x.x || "", dom: x.d, source: x.s });
  if (n && !subjectCollision(title, n.code)) {
    const drop = say(false, n.code, "", n.why);
    drop.filterTrace.matchedField = "trade_rules";
    return drop;
  }
  if (ai && !ai.k) return say(false, NOISE_CODE[ai.r] || "irrelevant_gossip", "", "smart filter: " + ai.r);
  if (g.ok) return ai && ai.p && g.by !== "headline" ? say(true, ai.p, "major-press", "smart filter") : g;
  if (ai && ai.p) return say(true, ai.p, "major-press", "smart filter");
  if (!tradeEvidence(x, m.section)) return say(false, "insufficient_film_context", "", "no film or craft evidence");
  const p = pillarOf({ title, original, url, hint: m.pillar || "" });
  return say(true, majorPillar({ title, section: m.section, pillar: p.pillar }), "major-press", "trade subject (" + g.code + ")");
}
function pressGate(x) {
  const title = String(x.te || x.title || x.t || "").replace(/\s+/g, " ").trim();
  const original = String(x.t || x.title || "").replace(/\s+/g, " ").trim();
  const desc = String(x.xe || x.x || x.desc || x.contentSignals?.leadText || "").replace(/\s+/g, " ").trim();
  const dom = String(x.dom || x.d || "").toLowerCase().replace(/^www\./, "");
  const url = String(x.u || x.url || "");
  const trace = (action, lane, rules, field, shield, extra = {}) => ({ lane, action, matchedRules: rules, matchedField: field, shieldApplied: !!shield, clusterKey: "", ...extra });
  if (!title) return { ok: false, why: "no headline", code: "insufficient_film_context", lane: "reject", filterTrace: trace("reject", "reject", ["no-headline"], "headline", false) };
  // A section, category, search or tag page is no story (HanCinema "Korean Movies & Dramas", 12 Dec 2026)
  { const gn = /(^|\.)news\.google\.com$/.test((() => { try { return new URL(url).hostname; } catch { return ""; } })());
    if (sectionTitle(original, x.s) || sectionTitle(title, x.s) || (url && !gn && /^https?:/i.test(url) && junkUrl(url))) return { ok: false, why: "not_article", code: "not_article", detail: "section, category or listing page", uncertain: false, lane: "reject", filterTrace: trace("reject", "reject", ["not_article"], sectionTitle(original, x.s) || sectionTitle(title, x.s) ? "headline" : "url.path", false) }; }
  const v4 = filmNewsV4({ title, original, description: desc, leadText: x.contentSignals?.leadText || x.leadText || desc, contentSignals: x.contentSignals || {}, bodyText: x.contentSignals?.bodyText || "", url, sourceTier: x.trust || x.tier });
  const tv = isTvStory(title, original, desc);
  const reject = (code, why, field = "headline", uncertain = false, shield = v4.shieldApplied) => ({ ok: false, why: code, code, detail: why, uncertain, lane: "reject", filterTrace: trace("reject", "reject", [code], field, shield, { grayZone: code === "insufficient_film_context", reason: why, uncertain }) });
  if (localPress(x, dom) && !/cinematograph|director of photography|撮影監督|촬영감독/i.test(title + " " + original)) return reject("reject_local_press", "an outlet of one country's own film news", "source");
  // 1. Hard exclusions remain first. Scripted TV is admitted only through the narrow editorial rule below.
  const sectionTV = x.sec === "tv" || SEC_TV.test(String(x.f || ""));
  const trustedTV = CINE_OUTLET.test(dom) || TRADES.test(dom) || sectionTV;
  const tvAllowed = isEditorialTvStory(title, original, desc, trustedTV);
  const story = { title, original, desc, url, allowTv: tvAllowed }, rescued = craftRescue(story);
  const rej = pressReject(story);
  if (rej) return reject(rej.code, rej.why, rej.field, false, v4.shieldApplied && !tv && !sectionTV);
  if (sectionTV && !tvAllowed) return { ...reject("irrelevant_tv_entertainment", "TV section story is outside the curated scripted-series scope", "source.section", false, false) };
  // Television only in the summary, craft in the headline ("What Joe Wright’s ‘Pride & Prejudice’ Camera Knew…"): a film story
  if (tv && !tvAllowed && !(rescued && !sectionTV && !isTvStory(title, original, ""))) return { ...reject("irrelevant_tv_entertainment", "TV story is outside the curated scripted-series scope", "headline", false, false) };
  if (isGearSale(title + " " + original + " " + desc)) return { ...reject("irrelevant_promotion", "gear sale", "headline", false, false), why: "camera or gear shopping promotion" };
  if (v4.hardReject && !(rescued && v4.why === "click-listicle")) { const code = /korean-democratic-party-politics/.test(v4.why) ? "irrelevant_politics" : /dp-world-entity/.test(v4.why) ? "insufficient_film_context" : /listicle/.test(v4.why) ? "reject_listicle" : /dating|gossip/.test(v4.why) ? "irrelevant_personal" : "irrelevant_promotion"; return reject(code, v4.why, v4.matchedField); }
  const t = title + " " + original;
  if (!rescued && FG_LIST.test(t) && !(/\b(?:best male actor|best female actor|best actor|best actress|best cinematography|best lighting)\b/i.test(t) && /\b(?:award|awards|selected|won|winner)\b/i.test(t))) return reject("reject_listicle", "click list");
  if (PROMO.test(t)) return reject("irrelevant_promotion", "promotion");
  if (SPORT_DOM.test(dom)) return reject("irrelevant_sport", "sports outlet");
  // Games coverage stays out. A TV trailer merely debuting at a games-awards ceremony is not game news;
  // allow it only after the curated scripted-TV gate has independently accepted the named series.
  const tvTrailerAtGamesAwards = tvAllowed && /\bgame awards?\b/i.test(t) && /\b(?:series|tv|television|season \d+)\b/i.test(t);
  if (gameNews(t, true) && !tvTrailerAtGamesAwards) return reject("irrelevant_games", "games coverage; tvAllowed=" + tvAllowed + "; gamesAwards=" + /\bgame awards?\b/i.test(t) + "; screenProject=" + /\b(?:series|tv|television|season \d+)\b/i.test(t));
  if (castingOnly(title, original) && !tvAllowed && !execMove(title)) return reject("reject_casting", "an actor's casting, no director's project");
  if (dbPage(title, dom) || (original && dbPage(original, dom))) return reject("irrelevant_database", "database or gallery page");
  // 2. Relevance: is it about films and filmmakers
  const v = filmNewsCheck({ title, original: original !== title ? original : "", desc, dom, outlet: CINE_OUTLET.test(dom), tvAllowed, tvTrusted: trustedTV });
  // 3. The subject. The publisher's own section or a source kept for one subject can decide a headline that is only a
  // film's title ("Artificial", rogerebert.com/reviews); it never lifts an exclusion.
  const feedOK = CINE_OUTLET.test(dom) || FILM_FEED(x), hint = pillarHint(x);
  const p = pillarOf({ title, original, url: feedOK ? url : "", hint });
  // Visual research can name the film only in quotes. Require film context for
  // "second feature" so that software/product feature stories stay out.
  if (!p.pillar && feedOK && quotedTitle(title) &&
      /\b(?:real[- ]life images|archival (?:images|photos|footage)|photographs|paintings) that inspired\b/i.test(title)) {
    p.pillar = "craft"; p.by = "headline";
  }
  if (!p.pillar && /\b(?:second|sophomore) feature (?:problem|challenge)\b/i.test(title)
      && /\b(?:filmmakers?|debut feature|feature film)\b/i.test(desc)) {
    p.pillar = "production"; p.by = "lead";
  }
  if (!v.ok) {
    if (v.code !== "insufficient_film_context") return reject(v.code, v.why, v.field, v.uncertain);
    const craftLead = v4.craftSignal && !(v4.matchedRules || []).includes("actor-only-award-selection");
    // Not translated yet (the gather judges before it translates): a story in another language from a film outlet
    // waits for its English headline instead of being dropped for having no English film word. It is not shown meanwhile.
    const foreign = !x.te && String(x.l || x.lang || "en").slice(0, 2) !== "en" && feedOK && (x.trn || 0) < 3;
    // A film outlet whose headline names a film and has a subject: "‘Narnia: The Magician’s Nephew’ Trailer: Greta Gerwig’s…"
    const named = feedOK && p.by === "headline" && (rescued || (quotedTitle(title) && ["production", "craft", "interviews"].includes(p.pillar)) || (p.pillar === "interviews" && !TRADES.test(dom) && /\binterview\b|\bin conversation\b|\bq ?& ?a\b/i.test(t)));
    if (!(craftLead || named || (feedOK && p.pillar && (p.by === "path" || hint)) || foreign)) return reject(v.code, v.why, v.field, v.uncertain);
    if (foreign && !(p.pillar && p.by !== "source")) return { ok: true, pending: true, why: "", code: hint || "criticism", pillar: hint || "", detail: "waiting for its translation", uncertain: false, lane: "film_press", filterTrace: trace("accept", "film_press", ["pending_translation"], "headline", v4.shieldApplied, { grayZone: true, reason: "waiting for its translation" }) };
    if (craftLead && !p.pillar) { p.pillar = "craft"; p.by = "lead"; }
  }
  if (!p.pillar && v.code === "cinematographer_news") { p.pillar = "craft"; p.by = "headline"; }
  if (!p.pillar) return reject("outside_pillars", "film news outside the five subjects: " + v.code);
  if (p.pillar === "production" || p.pillar === "festivals" || p.by !== "headline") { const lr = leadReject(story); if (lr) return reject(lr.code, lr.why, lr.field); }
  return { ok: true, why: "", code: p.pillar, pillar: p.pillar, by: p.by, detail: v.ok ? v.code + ": " + v.why : p.by, uncertain: false, lane: v4.lane, filterTrace: trace("accept", v4.lane, [p.pillar, ...(rescued ? ["craft-rescue"] : []), ...v4.matchedRules], p.by === "path" ? "url.path" : p.by === "source" ? "source" : v.field === "description" ? "description" : v4.matchedField, v4.shieldApplied, { grayZone: !v4.craftSignal, reason: v.ok ? v.why : p.by }) };
}
export { FILM_NEWS_V };
