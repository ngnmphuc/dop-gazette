// Lọc và phân loại tin: có liên quan đến cinematography không, thuộc dạng nào, nhắc tới ai trong watchlist.
import { norm, fold } from "./util.mjs";

// Từ khoá mạnh: thấy là gần như chắc chắn nói về quay phim / đạo diễn hình ảnh. Mọi danh sách đi qua fold() khi nạp.
const STRONG_RAW = [
  "cinematograph", "director of photography", "directors of photography", "director-of-photography", "d.o.p", " dop ", " dop,", " dop:", "(dop)",
  "camera operator", "director/dp", " dp on ", " dp of ", " the dp ", " dps ", "lensing", "lensed by", "shot by cinematographer",
  "american cinematographer", "british cinematographer", "camerimage", "team deakins",
  // Việt
  "dao dien hinh anh", "quay phim chinh", "nha quay phim",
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
const STRONG = STRONG_RAW.map(fold);

// Hiệp hội viết sau tên: "Roger Deakins, ASC, BSC".
const SOCIETY = /,\s*(asc|bsc|afc|csc|acs|aic|aec|nsc|isc|hksc|ssc|fsf|dff|bvk|psc|sbc|adf|amc|ccc|tsc|nzcs|sasc|imago|gsc)\b/i;

// Ngữ cảnh điện ảnh: dùng khi tin chỉ khớp tên người (tên dễ trùng với người ngoài ngành).
const FILM_RAW = [
  "film", "movie", "cinema", "cinemat", "camera", "shot ", "shoot", "lens", "lighting", "frame", "director", "oscar", "academy award", "bafta", "emmy", "cannes",
  "venice", "berlinale", "festival", "series", "netflix", "hbo", "a24", "trailer", "premiere", "screen", "imax", "35mm", "16mm", "65mm", "70mm", "kodak", "arri",
  "panavision", "anamorphic", "episode", "podcast", "interview", "masterclass", "documentary", "sundance", "tiff", "toronto",
  "phim", "dien anh", "dao dien", "quay", "cine", "pelicula", "filme", "kino", "영화", "映画", "电影", "電影", "ภาพยนตร์", "фильм", "кино",
];
const FILM = FILM_RAW.map(fold);

const KINDS_RAW = [
  ["Masterclass", ["masterclass", "master class", "master-class", "workshop", "lecture", "seminar", "keynote", "bai giang", "lop hoc", "clase magistral", "aula magna", "lezione", "wyklad", "мастер-класс", "마스터클래스", "大師班", "大师班", "講義", "講演", "マスタークラス"]],
  ["BTS", ["behind the scenes", "behind-the-scenes", " bts", "bts ", "making of", "making-of", "on set", "on the set", "hau truong", "coulisses", "detras de camaras", "detras de las camaras", "bastidores", "dietro le quinte", "hinter den kulissen", "za kulisami", "за кадром", "비하인드", "메이킹", "メイキング", "舞台裏", "幕后", "幕後", "花絮"]],
  ["Interview", ["interview", "in conversation", "conversation with", "conversations", "roundtable", "round table", "fireside chat", "panel discussion", "q&a", "q & a", " talks ", " talks:", " speaks", "discusses", " breaks down", "on shooting", "on lensing", "on capturing", "on filming", "how they shot", "how we shot", "phong van", "tro chuyen", "chia se ve", "chia se cach", "tam su", "ke chuyen", "entretien", "rencontre avec", "entrevista", "intervista", "wywiad", "rozmowa", "интервью", "인터뷰", "インタビュー", "专访", "專訪", "访谈", "訪談", "roportaj", "สัมภาษณ์", "wawancara", "مقابلة", "حوار"]],
  ["Project", ["to shoot", "will shoot", "set to lens", " to lens", " joins ", " boards ", "begins production", "begins filming", "starts filming", "start shooting", "starts shooting", "wraps", "wrapped", "in production", "first look", "first-look", "teaser", "trailer", "release date", "greenlit", " cast ", " casting ", "khoi quay", "dong may", "cong chieu", "ra mat", "tournage", "rodaje", "filmagens", "riprese", "dreharbeiten", "zdjecia do", "съёмки", "съемки", "크랭크인", "クランクイン", "开机", "開鏡", "杀青", "殺青"]],
  ["Awards", ["nominee", "nominated", "nomination", " wins ", "winner", "award", "shortlist", "golden frog", "oscar", "bafta", "emmy", "giai thuong", "de cu", "prix", "premio", "nagroda", "премия", "수상", "受賞", "获奖", "得獎"]],
  ["Analysis", ["breakdown", "analysis", "video essay", "explained", "deconstruct", "how to light", "lighting tutorial", "phan tich", "analyse", "analisis"]],
];
const KINDS = KINDS_RAW.map(([k, words]) => [k, words.map(fold)]);

// YouTube "talks" channels: videos kept even without cinematography words (conversations, roundtables, Q&As, behind the scenes)
export const TALKS = /roundtable|round table|in conversation|conversations?\b|q ?& ?a\b|master ?class|panel|podcast|interview|behind[- ]the[- ]scenes|making[- ]of|\bbts\b|featurette|breaks? down|breakdown|notes on a scene|visual history|\bep\.? ?\d+|episode \d+|how .{0,40}\b(was|were) (shot|filmed|made|lit)\b/i;
// Society letters after a name in a video title ("Michael Goi ASC", "Lol Crawley ASC, BSC"): a cinematographer
export const hasSociety = (t) => /\b(ASC|BSC|AFC|CSC|ACS|AIC|AEC|NSC|ISC|HKSC|FSF|DFF|BVK|SBC|ADF|AMC|IMAGO)\b/.test(String(t || ""));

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
  const t = " " + norm(text) + " ";
  return FILM.some((k) => t.includes(k));
}

/** Chọn loại tin chính: xét tiêu đề trước, rồi mới tới mô tả. media: "audio" | "video" | "text". */
export function kindOf(title, desc, media) {
  const t = " " + norm(title) + " ";
  if (media === "audio" || /\bpodcast\b|\bepisode\b|\bep\.? ?\d/.test(t)) return "Podcast";
  for (const [k, words] of KINDS) if (words.some((w) => t.includes(w))) return k;
  // "Cinematographer X on ...", "DP X talks/breaks down ..." là dạng phỏng vấn.
  if (/\b(cinematographer|cinematographers|dp|dop|director of photography)\b.{0,60}\b(on|talks|discusses|reveals|explains|breaks down|recalls|shares)\b/.test(t)) return "Interview";
  // Mô tả hay nhắc giải thưởng, lịch chiếu một cách thoáng qua: chỉ dùng cho các dạng nội dung.
  const x = " " + norm(desc) + " ";
  for (const [k, words] of KINDS) if (k !== "Awards" && k !== "Project" && words.some((w) => x.includes(w))) return k;
  return media === "video" ? "Video" : "News";
}

/** Bài quảng cáo, tài trợ: bỏ. */
export function isPromo(title) {
  return /^\s*(sponsored|advertorial|promoted|partner content|paid post)\b|sponsored (feature|content|post)|\[ad\]|\(ad\)/i.test(title);
}

/** Podcast tự tìm thấy có đúng chủ đề quay phim không (theo tên). */
export function isCinePodcast(name) {
  const n = norm(name);
  return /\bcinematograph(y|er|ers|er's)\b|director of photography|directors of photography|camera department|deakins|\bthe dp\b|\bdp podcast\b|\bdop\b/.test(n);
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
  if (/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(s)) return "vi";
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
export function junkTitle(title, src) {
  const t = String(title || "").trim();
  if (!t || /^[-–—|:·]/.test(t) || (src && norm(t) === norm(src))) return true;
  return /\sArchives$|^(home|homepage|news|blog|podcasts?|videos?|festivals?|on screen|events?)\s*([|–—-].*)?$|store locator|page not found|^404\b|privacy policy|terms of (use|service)/i.test(t);
}
// Links that are not stories (found once a Google News link is resolved)
export function junkUrl(u) {
  let x;
  try {
    x = new URL(u);
  } catch {
    return true;
  }
  const p = x.pathname;
  return p === "/" || p === "" || /\/(wp-admin|wp-login|tag|tags|category|categories|author|authors|page\/\d+)(\/|$)|\*|^\/-[^/]+-\/?$/i.test(p) || /[?&](s|debut_articles|redirect)=/.test(x.search);
}

// Film press: a watchlist name found in a story from these sites is enough, even without a film word
export const FILM_DOMAINS = ["variety.com", "deadline.com", "hollywoodreporter.com", "indiewire.com", "screendaily.com", "filmmakermagazine.com", "nofilmschool.com", "theasc.com", "britishcinematographer.co.uk", "ascmag.com", "imdb.com", "letterboxd.com", "thewrap.com", "collider.com", "slashfilm.com", "empireonline.com", "bfi.org.uk", "cinema.de", "cine21.com"];
