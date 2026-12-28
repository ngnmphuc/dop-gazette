// Books tab (#books, 11 Dec 2026): pure helpers for scripts/fetch-books.mjs and scripts/validate-books.mjs, tested in
// tests/test-books.mjs. Nothing here touches the network. Every field comes from a source response; a missing field
// stays null (no invented ISBN, date, description or cover).
import { norm } from "./util.mjs";
import { nameKey } from "./dop-names.mjs";

// Two topics (11 Dec 2026): Cinematography / Filmmaking. Shelves (12 Dec 2026): the page shows two sections,
// Coming Soon (upcoming: a release date after today or a confirmed pre-order; announced: a planned work with no date
// and no ISBN yet) and Published (new_release: the last 12 months; canon: the Essential Canon; backlist: older).
export const TOPICS = ["cinematography", "filmmaking", "visual"];
export const SHELVES = ["upcoming", "announced", "new_release", "canon", "backlist"];
export const PUBLISHED = new Set(["new_release", "canon", "backlist"]);
export const ROLES = ["author", "co-author", "editor", "photographer", "subject"];

// Google Books discovery is limited to these publishers (anti-spam whitelist) …
export const PUBLISHER_WHITELIST = ["Focal Press", "Routledge", "CRC Press", "Taylor & Francis", "Bloomsbury", "BFI", "Faber", "Michael Wiese", "Taschen", "MACK", "University of California Press", "Columbia University Press", "Edinburgh University Press", "American Society of Cinematographers", "Informa UK", "Adakin"];
// … and a book by a cinematographer with a name other authors share needs one of these (trade, academic, art and
// photobook presses) or a photography / cinema / memoir signal (namesake guard of the author sweep)
export const REPUTABLE = [...PUBLISHER_WHITELIST, "Damiani", "Aperture", "Steidl", "Phaidon", "Thames", "Grand Central", "Octopus", "Prestel", "Rizzoli", "Abrams", "Chronicle", "Hatje Cantz", "Kehrer", "Kerber", "Gost", "Dewi Lewis", "Schirmer", "Lars Müller", "Thames & Hudson", "Penguin", "Random House", "Knopf", "Doubleday", "HarperCollins", "Harper", "Simon & Schuster", "Hachette", "Little, Brown", "Macmillan", "St. Martin", "Farrar", "W. W. Norton", "Norton", "Scribner", "Viking", "Bantam", "Ballantine", "Crown", "Hyperion", "Pantheon", "Vintage", "Anchor", "Picador", "Granta", "Verso", "Yale University Press", "Princeton University Press", "Oxford University Press", "Cambridge University Press", "University Press", "MIT Press", "Wesleyan", "Rutgers", "Indiana University Press", "Wayne State", "McFarland", "Applause", "Limelight", "Titan", "Insight Editions", "Weldon Owen", "Running Press", "Silman-James", "Lone Eagle", "Pallas Athene", "Schirmer/Mosel", "Fondazione", "Contrasto", "Silvana", "Electa", "Skira", "Mondadori", "Feltrinelli", "Gallimard", "Cahiers du cinéma", "Actes Sud", "Flammarion", "Seuil", "Taschen"];
// Publisher names as registries write them (Crossref gives the parent company: "Informa UK Limited" for Routledge
// and Focal Press books under DOI prefix 10.4324, Bloomsbury Academic under 10.5040)
export function normPublisher(p, doi) {
  const s = String(p || "").trim(), pre = String(doi || "").split("/")[0];
  if (/^(informa uk( limited)?|taylor (&|and) francis( group)?( ltd)?|routledge|focal press)$/i.test(s)) return pre === "10.4324" || /routledge/i.test(s) ? "Routledge" : /focal/i.test(s) ? "Focal Press" : "Taylor & Francis";
  if (pre === "10.5040" || /^bloomsbury/i.test(s)) return /bfi/i.test(s) ? "BFI / Bloomsbury" : "Bloomsbury";
  return s || null;
}
// Publishers whose film books the catalogue trusts (a strong point for a book found by keyword)
export const TRUSTED = ["Routledge", "Focal Press", "Taylor & Francis", "Informa UK", "Bloomsbury", "BFI", "Faber", "Adakin", "American Society of Cinematographers", "ASC Press", "American Cinematographer", "Grand Central", "Thames & Hudson", "Thames and Hudson", "MACK", "Damiani", "Aperture", "Taschen", "MIT Press", "Oxford University Press", "University of California Press", "Michael Wiese"];
export function trusted(publisher) { const p = norm(publisher || ""); return !!p && TRUSTED.some((w) => p.includes(norm(w))); }
export const stripDiacritics = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
// Print ISBNs before Taylor & Francis eBook ISBNs (9781003…): covers and records are indexed under the print editions
export function printFirst(isbns, types = {}) {
  const L = [...new Set((isbns || []).map(isbn13).filter(Boolean))];
  const ebook = (x) => types[x] === "electronic" || /^9781003/.test(x);
  return L.sort((a, b) => ebook(a) - ebook(b));
}
// Edition number of a title or subtitle ("5th Edition", "Fifth Edition", "2nd ed."; none: 0, a first edition: 1)
const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
export function editionOf(b) {
  if (/^\d{1,2}$/.test(String(b.edition || "").trim())) return +b.edition;
  const t = [b.title, b.subtitle, b.edition].filter(Boolean).join(" ");
  const m = /\b(\d{1,2})(?:st|nd|rd|th)\s+(?:ed\.?|edition)\b/i.exec(t) || /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+edition\b/i.exec(t);
  return m ? (/^\d+$/.test(m[1]) ? +m[1] : ORD[m[1].toLowerCase()]) : 0;
}
// A craft book: cinematography / filmmaking practice, not film theory or cultural studies that only say "film".
// Strong terms count alone; lighting, camera, lens, framing, editing, sound… need a screen word next to them.
const CRAFT_STRONG = /\b(cinematograph\w*|director of photography|directors of photography|film ?lighting|lighting for (?:film|cinema|television|tv|the screen|motion pictures|digital video)|photographic lighting|aspect ratios?|language of the lens|science of cinematography|grammar of the (?:shot|edit)|shot craft|art of directing|directing actors|film ?mak\w*|film production|film editing|virtual production|colou?r grading|visual effects|screenwrit\w*|camera movement|film composition|cinematic composition|production design for film|art direction for film)\b/i;
const CRAFT_WEAK = /\b(lighting|camera\w*|lens\w*|framing|shots?|editing|editors?|sound design|sound for|location sound|directing|director'?s|production|post-?production|vfx|compositing|colou?r|grading|visual story\w*|producing|producers?|composition|art direction|production design|storyboard\w*)\b/i;
// Film studies rather than practice ("Women and Film", "… Through Film Theory", "Teaching AI in Film and Media
// Studies"): left out unless the title says practice ("Cinematography: Theory and Practice")
const STUDIES = /\b(theory|theories|studies|history|histories|cultural|culture|politics|gender|women|race|identity|philosophy|reader|anthology|criticism|ideology|nation(al)?|religion|muslims?|literature|rituals?|citizenship|market|reporting|journalism|teaching)\b/i;
const PRACTICE = /cinematograph|\bpractice|\bpractical|handbook|\bguide|manual|techniques?|\bhow to\b|workflow/i;
const SCREEN = /\b(film|films|cinema|cinematic|movie|movies|screen|television|tv|moving images?|video|motion pictures?|filmmakers?|documentary|hollywood)\b/i;
// The visual craft a cinematographer learns from painting and photography (24 Dec 2026, the owner: "books on lighting,
// composition and so on, even when they never mention cinematography"): light, composition, color, perspective, framing
const VISUAL_CRAFT = /\b(?:photographic lighting|studio lighting|portrait lighting|lighting (?:techniques?|handbook|setups?|for (?:photograph\w*|portrait\w*|artists?|image\w*))|light (?:for (?:visual )?artists|it,? shoot it)|understanding (?:light|colou?r|exposure|composition)|colou?r (?:theory|harmony|management|for (?:artists|photographers|painters))|interaction of colou?r|(?:pictorial|photographic|picture|dynamic|photography|artistic) composition|composition (?:for (?:photograph\w*|artists|film|image\w*)|in (?:photograph\w*|art|painting))|perspective (?:drawing|made easy|for artists|handbook)|framed (?:ink|perspective)|storyboard\w*|(?:photographer|filmmaker|director|cinematographer)[’']?s (?:eye|vision|mind)|light(?:ing)? in painting)\b/i;
// Words that are only a figure of speech in a subtitle ("Between Light and Shadow", "The Power of Empathy in Visual
// Storytelling", 24 Dec 2026): they count in the main title alone
const VISUAL_TITLE = /\b(?:light and shadows?|light science|colou?r and light|light and colou?r|colou?rs of light|(?:elements|principles|theory|language|laws) of (?:composition|colou?r|light)|art of (?:composition|colou?r|light(?:ing)?)|(?:mastering|learning|visual) composition|visual (?:storytelling|story|stories|grammar)|chiaroscuro)\b|^(?:the )?composition\b/i;
const NOT_VISUAL = /\b(?:music\w*|piano|songs?|songwrit\w*|essays?|english|rhetoric|academic writing|creative writing|poe(?:m|ms|try|tics)|quilt\w*|knit\w*|crochet|embroider\w*|garden\w*|interior|architect\w*|make-?up|nails?|hair|tattoo\w*|candles?|colou?ring book|spectroscop\w*|chemi\w*|quantum|body composition|fashion|web|css|user interface|\bux\b|kids|children|journal|notebook|photoshop|lightroom|calculus|biolog\w*|energy|led street|theat(?:re|er)|stage|broadway|performance|dance|curriculum|ancient|medieval|econom\w*|capitalism|globali\w*|health|librar\w*|fellowships?|students?|data|business|marketing|brands?|presentations?|mind|psychoanaly\w*|theolog\w*|wars?)\b/i;
export function visualBook(b) {
  const t = stripDiacritics([b.title, b.subtitle].filter(Boolean).join(": ")), head = stripDiacritics(String(b.title || "")).split(/:\s/)[0];
  return (VISUAL_CRAFT.test(t) || VISUAL_TITLE.test(head)) && !NOT_VISUAL.test(t.replace(/[’']s mind\b/gi, ""));
}
export function craftBook(b) {
  const t = stripDiacritics([b.title, b.subtitle].filter(Boolean).join(" "));
  const practical = CRAFT_STRONG.test(t) || (CRAFT_WEAK.test(t) && SCREEN.test(t));
  if (STUDIES.test(t) && !PRACTICE.test(t) && !practical) return false;
  return practical;
}
/** A Crossref work (type book, monograph or edited-book) → a raw book; every ISBN kept, print ISBNs first */
export function fromCrossref(it) {
  // a title with Latin letters (an id is made from it when there is no ISBN) and an author or editor
  if (!it || !(it.title || [])[0] || !/[a-z]/i.test(it.title[0]) || !((it.author || []).length || (it.editor || []).length)) return null;
  if (/\(subscription\)/i.test(it.title[0])) return null;
  const types = {}; for (const x of it["isbn-type"] || []) { const v = isbn13(x.value); if (v) types[v] = x.type; }
  const isbns = printFirst([...(it.ISBN || []), ...Object.keys(types)], types);
  const dp = ((it.issued || it["published-print"] || it.published || {})["date-parts"] || [])[0] || [];
  const date = dp[0] ? [dp[0], dp[1], dp[2]].filter((x) => x != null).map((x, i) => (i ? String(x).padStart(2, "0") : String(x))).join("-") : null;
  const person = (a) => [a.given, a.family].filter(Boolean).join(" ").trim() || a.name || "";
  const authors = (it.author || []).map(person).filter(Boolean), editors = (it.editor || []).map(person).filter(Boolean);
  const doi = String(it.DOI || "");
  return {
    title: decode(it.title[0]).trim(), subtitle: (it.subtitle || [])[0] ? decode(it.subtitle[0]).trim() : null,
    authors: (authors.length ? authors : editors).slice(0, 6), edited: !authors.length && editors.length > 0,
    publisher: normPublisher(it.publisher, doi), publishDate: parseDate(date), preorder: false,
    isbn13: isbns[0] || null, isbns, description: null, pageCount: null, coverUrl: null,
    edition: it["edition-number"] ? String(it["edition-number"]) : null,
    links: doi ? [{ label: "Publisher (DOI)", url: "https://doi.org/" + doi }] : [], sources: ["crossref"], hint: [], doi,
  };
}
export function reputable(publisher) { const p = norm(publisher || ""); return !!p && REPUTABLE.some((w) => p.includes(norm(w))); }
export function whitelisted(publisher) {
  const p = norm(publisher || "");
  return !!p && PUBLISHER_WHITELIST.some((w) => p.includes(norm(w)));
}

// ---------- text ----------
export function decode(s) {
  return String(s == null ? "" : s)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
}
export function stripTags(html) { return decode(String(html || "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>|<\/li>/gi, "\n").replace(/<[^>]+>/g, " ")).replace(/[ \t\r\f\v]+/g, " ").replace(/\s*\n\s*/g, "\n").trim(); }
export function clip(s, n = 600) { s = String(s || "").replace(/\s+/g, " ").trim(); if (s.length <= n) return s; const cut = s.slice(0, n); const i = cut.lastIndexOf(". "); return (i > n * 0.5 ? cut.slice(0, i + 1) : cut.replace(/\s+\S*$/, "") + "…"); }
export const https = (u) => { if (!u) return null; let s = String(u).trim(); if (s.startsWith("//")) s = "https:" + s; s = s.replace(/^http:\/\//, "https://"); return /^https:\/\/[^\s"'<>]+$/.test(s) ? s : null; };
export function slugify(s) { return norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80); }
export const surname = (name) => {
  const raw = String(name || "").replace(/\(.*?\)/g, "").trim();
  // Bibliographic databases mix "Surname, Given" with "Given Surname, ASC/SOC".
  // Read the surname from the left side of a comma-form name and ignore common industry credentials.
  const left = raw.includes(",") ? raw.split(",")[0] : raw;
  const parts = norm(left).split(/\s+/).filter((w) => w && !/^(asc|acs|afc|bsc|csc|dgc|isc|sasc|soc|jr|sr|ii|iii|iv|phd|mfa)$/.test(w));
  return parts.length ? parts[parts.length - 1] : "";
};
// Title key: no leading article, nothing after ":", "(", a dash or " | ", no edition words ("5TH Ed.", "Fifth
// Edition", "2nd Edition", "25th Anniversary Edition"), "&" = "and", punctuation as spaces ("Save the Cat!" = "Save
// the Cat")
const EDITION = /,?\s*\b(?:\d+(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|new|revised|updated|expanded|anniversary|\d+(?:st|nd|rd|th) anniversary)\s+(?:ed\.?|edition)\b.*$/i;
// The whole title in the same form (subtitle kept): "Film Directing: Shot by Shot - 25th Anniversary Edition" →
// "film directing shot by shot"
export const fullKey = (t) => norm(String(t || "").replace(/['’]s\b/gi, "s").replace(/^(the|a|an)\s+/i, "").replace(/\s+[|]\s.*$/, "").replace(EDITION, "").replace(/&/g, " and ")).replace(/[^a-z0-9]+/g, " ").trim();
// Possessives as one word ("The Cinematographer's Canvas" = "cinematographers canvas"); norm() strips diacritics
export const titleKey = (t) => norm(String(t || "").replace(/['’]s\b/gi, "s").replace(/^(the|a|an)\s+/i, "").replace(/\s+[|–—]\s.*$|\s+-\s.*$/, "").replace(/[:(].*$/, "").replace(EDITION, "").replace(/&/g, " and ")).replace(/[^a-z0-9]+/g, " ").trim();

// ---------- ISBN ----------
export function isbn13(s) {
  const d = String(s || "").replace(/[^0-9Xx]/g, "");
  if (/^97[89]\d{10}$/.test(d)) { let sum = 0; for (let i = 0; i < 12; i++) sum += +d[i] * (i % 2 ? 3 : 1); return (10 - (sum % 10)) % 10 === +d[12] ? d : null; }
  if (/^\d{9}[\dXx]$/.test(d)) { // ISBN-10 → 13 (check digit verified first)
    let s10 = 0; for (let i = 0; i < 10; i++) s10 += (d[i].toUpperCase() === "X" ? 10 : +d[i]) * (10 - i);
    if (s10 % 11) return null;
    const b = "978" + d.slice(0, 9); let sum = 0; for (let i = 0; i < 12; i++) sum += +b[i] * (i % 2 ? 3 : 1);
    return b + ((10 - (sum % 10)) % 10);
  }
  return null;
}

// ---------- dates ----------
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const p2 = (n) => String(n).padStart(2, "0");
// → "YYYY-MM-DD" | "YYYY-MM" | "YYYY" | null
export function parseDate(s) {
  s = String(s || "").trim().replace(/(\d)(st|nd|rd|th)\b/gi, "$1");
  if (!s) return null;
  let m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?:[T ].*)?$/.exec(s);
  if (m) { const y = +m[1]; if (y < 1850 || y > 2100) return null; if (m[3]) return `${m[1]}-${m[2]}-${m[3]}`; if (m[2]) return `${m[1]}-${m[2]}`; return m[1]; }
  const mon = (w) => MON[String(w).slice(0, 3).toLowerCase()];
  m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s); if (m && mon(m[2])) return `${m[3]}-${p2(mon(m[2]))}-${p2(+m[1])}`;
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s); if (m && mon(m[1])) return `${m[3]}-${p2(mon(m[1]))}-${p2(+m[2])}`;
  m = /^([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s); if (m && mon(m[1])) return `${m[2]}-${p2(mon(m[1]))}`;
  return null;
}
// Publisher seasons ("Spring 2027", Damiani's Italian "Stagione: Primavera 2027") → a month: spring 03, summer 06,
// fall / autumn 09, winter 01
const SEASON = { spring: "03", primavera: "03", summer: "06", estate: "06", fall: "09", autumn: "09", autunno: "09", winter: "01", inverno: "01" };
export function seasonDate(s) {
  const m = /\b(spring|summer|fall|autumn|winter|primavera|estate|autunno|inverno)\b[\s/–-]*(?:(?:fall|autumn|autunno)\s+)?(\d{4})\b/i.exec(String(s || ""));
  if (!m) return null; const y = +m[2]; if (y < 1990 || y > 2100) return null;
  return `${m[2]}-${SEASON[m[1].toLowerCase()]}`;
}
const PREC = (d) => (!d ? 0 : d.length === 10 ? 3 : d.length === 7 ? 2 : 1);
export const morePrecise = (a, b) => (PREC(b) > PREC(a) ? b : a);
// A date stated in a product description ("Publication date: 12 March 2027", "Available from May 2027")
export function dateFromText(text) {
  const m = /(?:publication date|publishing date|published|release date|released|available from|available on|ships (?:from|in|on)|out on|on sale)\s*[:\-–]?\s*((?:\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4})|(?:[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})|(?:[A-Za-z]{3,9}\.?\s+\d{4}))/i.exec(String(text || ""));
  if (m) return parseDate(m[1]);
  // "Publication: Spring 2027", "Available Fall/Autumn 2027", "Season: Spring 2027"
  const s = /(?:publication|published|publishing|release|season|stagione|available|coming|out)[^.\n]{0,24}?((?:spring|summer|fall|autumn|winter|primavera|estate|autunno|inverno)\b[\s/–-]*(?:(?:fall|autumn)\s+)?\d{4})/i.exec(String(text || ""));
  return s ? seasonDate(s[1]) : null;
}
// Is the date after today? (a month counts when it is after this month; a year when after this year)
export function isFuture(d, today) { if (!d) return false; return d.length === 10 ? d > today : d.length === 7 ? d > today.slice(0, 7) : d > today.slice(0, 4); }
export function withinMonths(d, today, months) {
  if (!d || isFuture(d, today)) return false;
  // A year alone counts only for this year ("2025" may be January 2025, nearly two years ago)
  if (d.length === 4) return d === today.slice(0, 4);
  const t = Date.parse(today + "T00:00:00Z"), lim = t - months * 30.44 * 864e5;
  const x = Date.parse(d.length === 10 ? d + "T00:00:00Z" : d.length === 7 ? d + "-28T00:00:00Z" : d + "-12-31T00:00:00Z");
  return x >= lim;
}

// ---------- classification ----------
// Cinematography: the image, light, cameras and lenses, and every book by or about a cinematographer (matchedDops);
// everything else is Filmmaking (directing, writing, editing, producing, film history and criticism)
const CINE_RE = /cinematograph|director of photography|\bdops?\b|lighting|\blight\b|exposure|\bcameras?\b|camerawork|\blens(es)?\b|optics|\bgrip\b|gaffer|colou?r (correction|grading|science)|digital imaging|visual style|the image|\bstills?\b|photograph|photo ?book|framing|composition/i;
export function topicsOf(text, hint = [], dops = [], title = null) {
  const out = dops.length || hint.includes("cinematography") || CINE_RE.test(String(text || "")) ? ["cinematography"] : ["filmmaking"];
  // a third shelf across the two: light, color and composition (the title decides)
  if (title && (visualBook(title) || LIGHT_COLOR.test(stripDiacritics(title.title || "")))) out.push("visual");
  return out;
}
const LIGHT_COLOR = /\blighting\b|\bcolou?r (?:correction|grading|science|management)\b|\bcomposition\b|writing with light|scrivere con la luce|painting with light|percorso di luce|technicolor|\bin colou?r\b|colou?rs of film/i;
/** A new edition of an existing book: a second or later edition, or one called revised, updated, expanded, anniversary */
export function newEdition(b) { return editionOf(b) >= 2 || /\b(?:revised|updated|expanded|anniversary|new)\s+(?:and (?:updated|expanded|revised)\s+)?ed(?:ition|\.)|\breissue\b/i.test([b.title, b.subtitle, b.edition].filter(Boolean).join(" ")); }
// A pre-order flag counts only without a date: publishers leave "PreOrder" on offers of other regions or editions of
// books already out (Taschen, 11 Dec 2026).
export function shelfOf(b, today) {
  if (b.publishDate && isFuture(b.publishDate, today)) return "upcoming";
  // a store pre-order is a scheduled release; a work a bibliography calls forthcoming, with no date and no ISBN, is
  // only announced
  if (!b.publishDate && b.preorder) return "upcoming";
  if (!b.publishDate && b.forthcoming) return b.isbn13 ? "upcoming" : "announced";
  if (b.isCanon) return "canon";
  return withinMonths(b.publishDate, today, 12) ? "new_release" : "backlist";
}
// Published in the last 12 months ("New" badge on the Published shelf)
export const isNewRelease = (b, today) => withinMonths(b.publishDate, today, 12);

// Screenplay editions (the full script of one film: A24's "Screenplay Book" series, Faber's "(Screenplay)", playscripts)
// are left out; books about screenwriting stay ("Psychology for Screenwriters", "The Hollywood Standard")
const SCRIPT_TITLE = /screenplay book\b|\((?:the )?(?:screenplay|shooting script|playscript|script)\)|\bplayscript\b|\bshooting script\b|:\s*the (?:complete |original )?(?:screenplay|script)\b|\bthe screenplay$|\bscreenplays? (?:&|and) (?:notes|essays)\b/i;
const SCRIPT_BODY = /screenplay book collection|^the (?:screenplay|shooting script) (?:of|for)\b|^the complete screenplay\b|^the original screenplay\b/i;
const WRITING_CRAFT = /screenwrit|how to write|writing (?:the|your|a|for)|guide|handbook|format|structure|craft|lessons?|workshop|story(?:telling)?\b|psychology|embrace|five screenplays|the art of/i;
export function isScreenplay(b) {
  const head = [b.title, b.subtitle].filter(Boolean).join(": ");
  if (WRITING_CRAFT.test(head)) return false;
  return SCRIPT_TITLE.test(head) || SCRIPT_BODY.test(String(b.description || "").trim());
}
// Low-content and spam records of a name search (Google Books author sweep)
const LOW_CONTENT = /colou?ring book|activity book|sketch ?book|composition book|study guide|exam (?:prep|guide|practice)|test prep|practice (?:tests?|questions)|\bsummary (?:of|and analysis)\b|^summary\b|quick ?read|cliff'?s ?notes|sparknotes|\bword ?search\b|puzzle book|\bgift (?:book|idea)s?\b|\bworkbook\b|\btrivia\b|\bquiz(?:zes)?\b|\bnoveli[sz]ation\b|\bblank journal\b|\bbundle\b|\bbox(?:ed)? set\b/i;
// A notebook, journal, planner or diary is spam only when it is blank (lined, ruled, dot grid…): "A Cinematographer's
// Notebook" stays
const BLANK = /\b(?:notebook|journal|planner|diary|log ?book)\b/i, BLANK_SIGNAL = /blank|lined|ruled|dot ?grid|graph paper|\d+\s*(?:x|×)\s*\d+|\bwide ruled\b|undated|120 pages|110 pages|100 pages/i;
export function lowContent(b) {
  const head = [b.title, b.subtitle].filter(Boolean).join(" ");
  if (LOW_CONTENT.test(head)) return true;
  if (BLANK.test(head) && BLANK_SIGNAL.test(head + " " + String(b.description || "").slice(0, 300))) return true;
  if (b.pageCount && b.pageCount < 24) return true;
  return false;
}
// A film or photography signal (stricter): what a book by a name other authors share must show (11 Dec 2026: a
// reputable publisher alone let in biology revision guides, political philosophy and art criticism by namesakes)
export const FILM_SIGNAL = /cinema|cinemat|kinemat|\bfilms?\b|filmmak|movies?\b|motion pictures?|\bpictures?\b|photograph(?:s|y|ic)?|\bphoto books?\b|camera|kamera|c[aá]mara|cam[eé]ra|kyamera|\blens(es)?\b|hollywood|director of photography|cameraman|kameramann|screen ?play|documentar|\bstills?\b/i;
// A visual/cinema signal used only as a namesake guard; generic photography is not a pass by itself.
export const VISUAL_SIGNAL = /cinema|cinematograph|film|movie|light|lighting|shadow|composition|perspective|colour|color|visual|pictorial|framing|image making|image-making|photograph|photobook|memoir|autobiograph|director|hollywood|screen|documentar|performing arts/i;
const FILM_STUDIES = /\b(film studies|film history|history of (?:world )?cinema|world cinema|film theory|film criticism|film style|film noir|film aesthetics?|surrealism and cinema|signs and meaning in the cinema|film culture|cinema culture)\b/i;
const FILM_MONOGRAPH = /\b(?:the films? of|cinematography of|conversations? with|interviews? with|the work of)\b/i;
const FILM_DESCRIPTION = /\b(cinematograph\w*|director of photography|film (?:lighting|production|editing|camera|set|history|style|stills?)|motion pictures?|moving images?|camera equipment|lenses?)\b/i;
const FILM_BOOK_TITLES = /\b(writing with light|painting with light|master of light|photographic lighting)\b/i;
// Photo books are admitted only in a verified cinematographer-author / DoP bibliography path, never by general discovery.
const AUTHOR_PHOTO_SIGNAL = /\b(photo(?:graph(?:y|s|ic)?|book|books)?|stills?|camera|cinematograph\w*|director of photography)\b/i;
const VISUAL_FORM_SIGNAL = /\b(composition|perspective|colour|color|lighting|light|shadows?|tone|contrast|visual perception|visual language|visual form|image[- ]making|pictorial|framing|form and space|space and form|rendering|seeing|optics|spatial design|balance|shape|texture|visual weight)\b/i;
const PHOTO_VISUAL_EXCEPTIONS = /\b(the art of photography|the photographer'?s vision|the nature of photographs|the photobook|the minimalist photographer)\b/i;
export function filmRelevant(b) {
  const head = stripDiacritics([b && b.title, b && b.subtitle, ...((b && b.categories) || [])].filter(Boolean).join(" "));
  const desc = stripDiacritics(String((b && b.description) || "").slice(0, 700));
  if (STUDIES.test(head) && !PRACTICE.test(head) && !FILM_STUDIES.test(head)) return false;
  // A bare mention of "film" is not enough: exclude books that merely use film as a case study
  // (environment, politics, literature, social science, etc.). Keep craft, established film-studies fields,
  // cinematographer/director monographs, and descriptions that explicitly establish a production craft link.
  return craftBook(b) || visualBook(b) || FILM_STUDIES.test(head) || FILM_MONOGRAPH.test(head) || FILM_BOOK_TITLES.test(head) || FILM_DESCRIPTION.test(desc);
}
// Used only after an exact cinematographer-author / bibliography identity match. This preserves a DoP's own
// photobooks (e.g. Byways) without allowing generic photography titles into normal catalogue discovery.
export function authorWorkRelevant(b) {
  const head = stripDiacritics([b && b.title, b && b.subtitle, ...((b && b.categories) || [])].filter(Boolean).join(" "));
  return filmRelevant(b) || FILM_SIGNAL.test(head) || AUTHOR_PHOTO_SIGNAL.test(head);
}

// Final catalogue safety gate: a name match to a cinematographer is not enough to make an unrelated book relevant.
// Personal-library and Essential Canon entries are curated; Wikipedia exhibition catalogues and explicitly-about-DoP
// records are retained under their separate, narrower rules.
export function relevantBook(b) {
  const sources = Array.isArray(b && b.sources) ? b.sources : [];
  // These are specialist film/cinematography bookshops or collections, so their book products are
  // independently in-scope even when a title is not keyword-rich (e.g. a forthcoming title such as
  // "Shooting the Future"). Do not extend this exception to general marketplaces or author-name matches.
  const specialistStore = sources.some((s) => ["asc-store", "mack", "duclos", "mwp", "taschen", "supplement"].includes(s)); // supplement: read by hand, with its source
  // A narrowly verified sole-author bibliography entry (e.g. Roger Deakins / Night Pages) can lack
  // film keywords in its title and Open Library subjects. The biblio layer adds this marker only
  // after exact author identity + trusted-publisher checks; ordinary namesake matches never receive it.
  const verifiedDopBibliography = sources.includes("verified-dop-bibliography");
  const crossrefOffTopic = sources.includes("crossref") && /\\b(?:neoliberal|affective counteroffensive|social connection|natural environments?|oceans?|seas?|shorelines?|environmental|sociolog(?:y|ical)|political ethos)\\b/i.test(stripDiacritics([b && b.title, b && b.subtitle].filter(Boolean).join(" ")));
  if (crossrefOffTopic && !craftBook(b) && !FILM_STUDIES.test([b.title, b.subtitle].filter(Boolean).join(" ")) && !FILM_MONOGRAPH.test([b.title, b.subtitle].filter(Boolean).join(" "))) return false;
  return filmRelevant(b)
    || verifiedDopBibliography
    || specialistStore
    || (!!(b && b.personalLibrary === true) && sources.includes("personal-library"))
    || !!(b && b.isCanon)
    || (!!(b && b.catalog) && sources.includes("wikipedia"))
    || (!!(b && b.contributorRole === "subject") && Array.isArray(b.matchedDops) && b.matchedDops.length > 0)
    || (!!(b && Array.isArray(b.matchedDops) && b.matchedDops.length > 0) && authorWorkRelevant(b));
}

// ---------- Books the site finds by itself (24 Dec 2026) ----------
// The owner wants filmmaking and cinematography books like those of his own shelf, found automatically; no book whose
// content is only the script of one film. Owned and Essential Canon books never pass through this test.
// - one film's script, or an art book of stills / photographs around one film or star, says nothing about how films are made
const ONE_FILM_BOOK = /screenplay|\bshooting script|\bscript book|deleted scenes|storyboards? (?:of|from) the film/i;
const HOW_MADE = /cinematograph|behind[- ]the[- ]scenes|\bmaking[- ]of\b|the making of|story behind|production (?:design|notes|diar)|diar(?:y|ies)|how (?:the|it|he|she|they)\b.{0,40}\b(?:made|shot|filmed)|filmmaking|interviews?|conversations?|archives?|complete films/i;
// - a subject other than how films are made or seen: sociology, area studies, reception, policy
const ACADEMIC = /\b(decoloni[sz]\w*|postcolonial|colonial|marginali[sz]ation|marxism|psychoanaly\w+|psychodynamic|ecolog\w+|environmental|biosphere|censorship|fandom|cinema-?going|supply chain|sociolog\w+|citizenship|gestures|curatorial|museum|educational|worship|archaeolog\w*|anthropolog\w*|psychotherap\w*|alcoholism|economics|econ\b|civil war|cold war|depictions of war|legislation|cultural analysis|culturally|in academia|practice[- ](?:as[- ])?research|film funds?|regenerative|geopolit\w+|modernit(?:y|ies)|modernism|nationhood|revolution|ideolog\w+|trauma|transmodern|faith|religion|muslims?|gender|feminis\w+|queers?|race|racing|racial|vitalism|affect(?:ive)?|philosophy|archiving|collecting|translating|accessib\w+|national (?:life|culture)|social reality|consumption|global film workers|across borders|film policy|vernacular|diaspora\w*|transnational|community filmmaking|critical lenses)\b/i;
const REGION = /\b(england|african?|arab|asian?|asia-pacific|balkan\w*|brazil\w*|britain|british|chilean|chin(?:a|ese)|cuban?|dutch|egypt\w*|europe\w*|france|french|german\w*|indian?|iran\w*|israel\w*|italian|italy|japan\w*|korean?|latin american|mexic\w+|nordic|polish|russian?|sinophone|soviet|spanish|taiwan\w*|turk\w+|yugoslav\w*)\b/i;
const SHOP_ITEM = /\b(?:program(?:me)? book|awards? (?:program|book)|transcript|gift ?card|poster book|stickers?)\b/i;
const FILM_WORD = /cinema|kinema|\bfilm|\bmovies?\b|motion picture|screen(?:writ|play)|hollywood|cinematograph|cameram[ae]n|kameramann|chef operateur|direttore della fotografia|\bluce\b|director of photography|\bdirect(?:or|ing)\b|filmmak|documentar|\bvfx\b|visual effects|\blens(?:es)?\b|\blighting\b|\bcamera\b|\bshots?\b/i;
/** Why a book the site found by itself does not belong ("" when it does). */
export function discoveryReject(b) {
  // read by hand, with the page that states it (config/books-biblio-supplements.json)
  if ((b.sources || []).includes("supplement")) return "";
  const head = stripDiacritics([b.title, b.subtitle].filter(Boolean).join(": ")), desc = stripDiacritics(String(b.description || ""));
  const dop = !!(b.matchedDops || []).length || b.contributorRole === "subject";
  const visual = visualBook(b), craft = craftBook(b) || visual, practice = PRACTICE.test(head);
  if (isScreenplay(b)) return "script of one film";
  if (!WRITING_CRAFT.test(head) && !craft && ONE_FILM_BOOK.test(head + " " + desc) && !HOW_MADE.test(head)) return "script of one film";
  if (SHOP_ITEM.test(head)) return "not a book for reading";
  if (!dop && !visual && NOT_VISUAL.test(head) && !SCREEN.test(head) && !craft && /\blighting\b|composition|colou?r/i.test(head)) return "not about film";
  if (/^\s*(?:introduction to )?(?:modern )?(?:optics|lens design)\b/i.test(head)) return "optics, not cinematography";
  if (dop && !(b.matchedDops || []).length && b.contributorRole === "subject" && !FILM_WORD.test(head + " " + desc.slice(0, 300))) return "not about film";
  // a cinematographer's own photobook belongs here (28 Dec 2026); a photobook that only mentions one does not
  const ownPhotos = (b.authors || []).some((a) => (b.matchedDops || []).some((d) => norm(d) === norm(a))) && AUTHOR_PHOTO_SIGNAL.test(head + " " + desc);
  if (dop) return ownPhotos || FILM_WORD.test(head + " " + desc) || !desc ? "" : "photographs, not film";
  const trade = (b.sources || []).some((x) => ["asc-store", "mwp", "duclos", "taschen", "mack", "faber"].includes(x)); // film bookshops and film lists
  if (!craft && !trade && !FILM_WORD.test(head + " " + desc)) return "not about film";
  if (/\bpsychotherapy|worship|archaeolog/i.test(head) || (ACADEMIC.test(head) && !/\bguide\b|handbook|manual/i.test(head))) return "film studies of a narrow subject";
  if (REGION.test(head) && !trade && !practice && !/\bfilm editing\b|cinematographers?\b/i.test(head)) return "film studies of a narrow subject";
  // academic presses found by a word search: craft, or a general work on film (history, theory, style, a dictionary)
  if ((b.sources || []).includes("crossref") && !trade) {
    if (!craft && !/^(?:the |a |an )?(?:oxford|routledge|cambridge|comprehensive|historical)?\s*(?:dictionary|encyclopedia|world cinema: a critical introduction|handbook|companion|introduction|history|film (?:theory|history|style|noir))\b/i.test(head)) return "film studies of a narrow subject";
    if (/\b(?:theory|aesthetic concept|criticism)\b/i.test(head) && !practice && !/^(?:the oxford handbook|film theory)/i.test(head)) return "film studies of a narrow subject";
  }
  // an art or photo book around one film or star
  if ((b.sources || []).includes("damiani") && !FILM_WORD.test(head)) return "art or photo book";
  if (/\bthe motion picture$/i.test(head)) return "art or photo book";
  if ((b.sources || []).some((x) => ["mack", "damiani", "taschen"].includes(x)) && !craft && !HOW_MADE.test(head + " " + desc) && !/\bmovies?\b|\bcinema\b|\bfilm (?:noir|posters?)\b/i.test(head)) return "art or photo book";
  return "";
}
/** Two catalogue cards of one work: the same title, or one title the start of the other (a store's "… (4TH Edition)"),
 * by an author in common; five or more words in common need no author (a store listing given a wrong one). */
export function sameWork(a, b) {
  if (volKey(a.title) !== volKey(b.title)) return false;
  const x = fullKey(a.title), y = fullKey(b.title);
  if (!x || !y || !(x === y || x.startsWith(y + " ") || y.startsWith(x + " "))) return false;
  const n = Math.min(x.split(" ").length, y.split(" ").length), A = (a.authors || []).map(surname).filter(Boolean), B = (b.authors || []).map(surname).filter(Boolean);
  if (n >= 5) return true;
  if (!A.length || !B.length) return x === y;
  return A.some((s) => B.includes(s)) && (x === y || n >= 3);
}
/** An older edition or a single volume of a reference book already listed ("American Cinematographer Manual 9th Ed. Vol. I"
 * beside the current manual): the same whole title of three words or more, whoever edited it. */
export function otherEdition(o, b) {
  const base = (t) => fullKey(String(t || "").replace(/,?\s*\bvol(?:ume)?\.?\s*(?:\d{1,2}|[ivx]{1,4})\b.*$/i, "").replace(EDITION, ""));
  const x = base(o.title), y = base(b.title);
  return x === y && x.split(" ").length >= 3 && !volKey(o.title) && (!!volKey(b.title) || yearOf(o) >= yearOf(b));
}
/** A book found automatically is shown only with enough to recognise it: an author, a year, and a cover or a description. */
export function discoveryBare(b) {
  if (!(b.authors || []).length || !b.publishDate) return true;
  // publishers announce a book to Crossref months before it has a cover or a text: that is not a reason to hide it
  return !(b.coverUrl || b.description) && !(b.shelf === "upcoming" && trusted(b.publisher) && craftBook(b));
}

// ---------- Shopify ----------
const NOT_BOOK = /\b(dvd|blu-?ray|4k uhd|vhs|digital (download|video)|download|streaming|video|t-?shirt|tee|shirt|hoodie|sweat(shirt)?|hat|cap|beanie|socks?|pin|enamel|mug|tote|bag|poster|print|lithograph|sticker|patch|vinyl|\blp\b|soundtrack|cassette|candle|calendar|gift ?card|subscription|keychain|magnet|toy|figure|blanket|towel|puzzle|jacket|apparel|bundle)\b/i;
const MAGAZINE = /\bmagazine\b|back issue|\bissues?\b\s*(#|no\.?|\d)|single issue|subscription/i;
const BOOKISH = /\b(book|hardcover|hardback|paperback|softcover|manual|handbook|pages|isbn|screenplay|zine|monograph|edition|volume|guide)\b/i;
export const PREORDER = /pre-?order|preorder|coming soon|forthcoming|not yet published|publishes (in|on)|available (from|on) \w+ \d|ships (in|from|on)/i;
// One Shopify product → a raw book, or null for merchandise. opts: {source, label, base, magazines: false}
export function fromShopify(p, opts) {
  if (!p || !p.title) return null;
  const tags = (Array.isArray(p.tags) ? p.tags : String(p.tags || "").split(",")).map((t) => String(t).trim()).filter(Boolean);
  const body = stripTags(p.body_html || "");
  const head = [p.title, p.product_type, tags.join(" ")].join(" ");
  if (NOT_BOOK.test(p.product_type || "") || NOT_BOOK.test(p.title)) return null;
  if (opts.noMagazines && (MAGAZINE.test(p.title) || /magazine/i.test(p.product_type || ""))) return null;
  if (opts.requireBookish && !BOOKISH.test(head + " " + body.slice(0, 600))) return null;
  // Store bundles and subscriptions ("Khondji + Reflections + Fix It In Prep", "AC Manual + Reflections + Cap",
  // "Print 1 Year plus Student Handbook", "Deakins Bundle")
  if (opts.noBundles && (/\s\+\s|\bbundle\b|\(pack\)|\bpack\b|\b\d+ years?\b|subscription/i.test(p.title))) return null;
  const sku = (p.variants || []).map((v) => isbn13(v && v.sku)).find(Boolean) || null;
  const preorder = PREORDER.test(head) || PREORDER.test(body.slice(0, 800));
  const img = (p.images || [])[0];
  return {
    // " | Collector's Edition", " | Copia firmata" (signed): the same book, merged with it by title
    title: decode(p.title).replace(/\s+[–—-]\s+(hardbound|hardcover|paperback|softcover)\b.*$/i, "").replace(/\s*\|\s*(collector'?s edition|copia firmata|signed( copy| edition)?|limited edition|edizione (limitata|firmata))\s*$/i, "").trim(),
    subtitle: null, authors: [], publisher: opts.publisher || null,
    publishDate: dateFromText(body), preorder,
    isbn13: sku, description: clip(body, 700) || null, pageCount: null,
    coverUrl: img ? https(img.src) : null,
    links: [{ label: opts.label, url: `${opts.base}/products/${p.handle}` }],
    sources: [opts.source], hint: opts.topics || [],
    handle: p.handle, tags, vendor: p.vendor || null,
  };
}

// ---------- JSON-LD (publisher product pages) ----------
export function jsonLdNodes(html) {
  const out = [];
  for (const m of String(html || "").matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const walk = (n) => { if (!n || typeof n !== "object") return; if (Array.isArray(n)) return n.forEach(walk); out.push(n); if (n["@graph"]) walk(n["@graph"]); if (n.mainEntity) walk(n.mainEntity); };
    walk(j);
  }
  return out;
}
const typeHas = (n, t) => [].concat(n["@type"] || []).some((x) => String(x).toLowerCase() === t);
const names = (v) => [].concat(v || []).map((a) => (typeof a === "string" ? a : a && a.name)).filter(Boolean).map((s) => decode(s).trim());
export function meta(html, prop) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop.replace(/[.:]/g, "\\$&")}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop.replace(/[.:]/g, "\\$&")}["']`, "i");
  const m = re.exec(String(html || ""));
  return m ? decode(m[1] || m[2] || "").trim() : "";
}
// A publisher's product page → a raw book (JSON-LD Book first, then Product, then Open Graph), or null
export function fromProductPage(html, url, opts) {
  const nodes = jsonLdNodes(html);
  const book = nodes.find((n) => typeHas(n, "book")) || nodes.find((n) => typeHas(n, "product"));
  const title = decode((book && book.name) || meta(html, "og:title").replace(/\s*[|–-]\s*[^|–-]+$/, "")).trim();
  if (!title) return null;
  const offers = [].concat((book && book.offers) || []);
  const avail = offers.map((o) => String(o.availability || "")).join(" ");
  const isbnLd = book ? [].concat(book.isbn || [], book.gtin13 || [], book.gtin || [], book.sku || []).map(isbn13).find(Boolean) : null;
  const isbnUrl = (/97[89]\d{10}/.exec(url) || [])[0];
  const dateLd = book && (book.datePublished || offers.map((o) => o.availabilityStarts).find(Boolean));
  const img = book && (typeof book.image === "string" ? book.image : book.image && (book.image.url || (Array.isArray(book.image) && (typeof book.image[0] === "string" ? book.image[0] : book.image[0] && book.image[0].url))));
  const desc = (book && book.description) || meta(html, "og:description") || meta(html, "description");
  return {
    title, subtitle: null,
    authors: book ? (names(book.author).length ? names(book.author) : names(book.editor)) : [],
    publisher: (book && names(book.publisher)[0]) || opts.publisher || null,
    publishDate: parseDate(dateLd) || null,
    preorder: /preorder|pre-order|presale/i.test(avail),
    isbn13: isbnLd || isbn13(isbnUrl) || null,
    description: desc ? clip(stripTags(desc), 700) : null,
    pageCount: book && +book.numberOfPages > 0 ? +book.numberOfPages : null,
    coverUrl: https(img ? new URL(img, url).href : meta(html, "og:image")) || null,
    links: [{ label: "Publisher", url }],
    sources: [opts.source], hint: opts.topics || [],
  };
}
// Damiani product page: the details list ("ISBN: 9788862088664", "Pagine: 160", "Stagione: Primavera 2027", or the
// English labels) → {isbn13, pageCount, publishDate}
export function damianiDetails(html) {
  const li = [...String(html || "").matchAll(/<li[^>]*>([\s\S]{1,200}?)<\/li>/gi)].map((m) => stripTags(m[1]));
  const get = (re) => { for (const t of li) { const m = re.exec(t); if (m) return m[1].trim(); } return null; };
  const pages = +get(/^(?:pagine|pages)\s*:\s*(\d{1,4})\b/i) || null;
  return {
    isbn13: isbn13(get(/^isbn\s*:\s*([0-9Xx-]{10,17})/i)),
    pageCount: pages > 0 ? pages : null,
    publishDate: seasonDate(get(/^(?:stagione|season)\s*:\s*(.+)$/i)) || parseDate(get(/^(?:data di pubblicazione|publication date)\s*:\s*(.+)$/i)),
  };
}
// Product links of a catalogue page, absolute, de-duplicated, in page order
export function productLinks(html, base, re) {
  const seen = new Set(), out = [];
  for (const m of String(html || "").matchAll(/href=["']([^"'#]+)["']/gi)) {
    let u; try { u = new URL(decode(m[1]), base).href.replace(/[?#].*$/, ""); } catch { continue; }
    if (!re.test(u) || seen.has(u)) continue;
    seen.add(u); out.push(u);
  }
  return out;
}
// RSS <item> links (Michael Wiese Productions' product feed)
export function rssItems(xml) {
  return [...String(xml || "").matchAll(/<item>([\s\S]*?)<\/item>/gi)].map((m) => ({ title: decode((/<title>([\s\S]*?)<\/title>/i.exec(m[1]) || [])[1] || "").replace(/^<!\[CDATA\[|\]\]>$/g, "").trim(), link: decode((/<link>([\s\S]*?)<\/link>/i.exec(m[1]) || [])[1] || "").trim() })).filter((x) => x.link);
}

// ---------- Google Books / Open Library ----------
export function fromGoogle(v) {
  const i = v && v.volumeInfo; if (!i || !i.title) return null;
  const ids = i.industryIdentifiers || [];
  const all = ids.map((x) => (/ISBN_13|ISBN_10/.test(x.type) ? isbn13(x.identifier) : null)).filter(Boolean);
  const isbn = all[0] || null;
  const img = i.imageLinks && (i.imageLinks.extraLarge || i.imageLinks.large || i.imageLinks.medium || i.imageLinks.thumbnail || i.imageLinks.smallThumbnail);
  return {
    title: i.title, subtitle: i.subtitle || null, authors: (i.authors || []).slice(0, 6), publisher: i.publisher ? normPublisher(i.publisher) : null, isbns: printFirst(all),
    publishDate: parseDate(i.publishedDate), preorder: !!(v.saleInfo && /PREORDER/i.test(v.saleInfo.saleability || "")),
    isbn13: isbn, description: i.description ? clip(stripTags(i.description), 700) : null, pageCount: i.pageCount > 0 ? i.pageCount : null,
    coverUrl: img ? https(img.replace(/&edge=curl/, "")) : null, categories: i.categories || [],
    links: [{ label: "Google Books", url: https(i.canonicalVolumeLink || i.infoLink) }].filter((l) => l.url),
    sources: ["google-books"], hint: [],
  };
}
// Is a Google Books result really the book we looked for? (title key equal or prefix, and the author's surname)
export function sameBook(want, got) {
  const a = titleKey(want.title), b = titleKey(got.title);
  if (!a || !b || !(a === b || b.startsWith(a + " ") || a.startsWith(b + " "))) return false;
  if (!want.authors || !want.authors.length) return true;
  const s = surname(want.authors[0]);
  return !s || (got.authors || []).some((x) => norm(x).includes(s));
}

// ---------- merge ----------
const keyOf = (b) => b.isbn13 || titleKey(b.title) + "|" + surname((b.authors || [])[0] || "");
const richer = (a, b) => (String(b || "").length > String(a || "").length ? b : a);
// Covers: Google's are small thumbnails; prefer a publisher's or Open Library's large image
const coverRank = (u) => (!u ? 0 : /books\.google|googleusercontent/.test(u) ? 1 : /covers\.openlibrary/.test(u) ? 2 : 3);
export function mergeInto(a, b) {
  for (const f of ["subtitle", "publisher", "isbn13", "pageCount"]) if (a[f] == null && b[f] != null) a[f] = b[f];
  // every ISBN of the edition (eBook, paperback, hardback), print first
  if ((b.isbns || []).length || b.isbn13 || (a.isbns || []).length) a.isbns = printFirst([...(a.isbns || []), a.isbn13, ...(b.isbns || []), b.isbn13].filter(Boolean));
  a.description = richer(a.description, b.description) || null;
  if (!(a.authors || []).length && (b.authors || []).length) a.authors = b.authors;
  a.publishDate = morePrecise(a.publishDate || null, b.publishDate || null);
  a.preorder = !!(a.preorder || b.preorder);
  if (coverRank(b.coverUrl) > coverRank(a.coverUrl)) a.coverUrl = b.coverUrl;
  a.isCanon = !!(a.isCanon || b.isCanon); a.isCanonSeed = !!(a.isCanonSeed || b.isCanonSeed);
  // contributor role: the closest one any source states (author before editor, co-author, photographer, subject)
  const RANK = { author: 0, editor: 1, "co-author": 2, photographer: 3, subject: 4 };
  if (b.contributorRole && (a.contributorRole == null || RANK[b.contributorRole] < RANK[a.contributorRole])) a.contributorRole = b.contributorRole;
  a.catalog = !!(a.catalog || b.catalog); a.forthcoming = !!(a.forthcoming || b.forthcoming); a.personalLibrary = !!(a.personalLibrary || b.personalLibrary);
  if (!a.whyItMatters && b.whyItMatters) a.whyItMatters = b.whyItMatters;
  a.hint = [...new Set([...(a.hint || []), ...(b.hint || [])])];
  a.sources = [...new Set([...(a.sources || []), ...(b.sources || [])])];
  const seen = new Set(a.links.map((l) => l.url));
  for (const l of b.links || []) if (l.url && !seen.has(l.url)) { a.links.push(l); seen.add(l.url); }
  return a;
}
// The volume number of a title as a number string ("Vol. 2" = "Volume II" = "2"; none: "")
const ROMAN_N = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
export function volKey(t) { const m = /\bvol(?:ume)?\.?\s*(\d{1,2}|[ivx]{1,4})\b/i.exec(String(t || "")); if (!m) return ""; const v = m[1].toLowerCase(); return String(/^\d+$/.test(v) ? +v : ROMAN_N[v] || v); }
// Two records of one work in different editions? (both state an edition and they differ; or one states it and the
// years are two or more apart with different ISBNs). Returns the newer one, or null when they are the same edition.
const yearOf = (b) => +(String(b.publishDate || "").slice(0, 4)) || 0;
function newerEdition(a, b) {
  const ea = editionOf(a), eb = editionOf(b);
  if (ea && eb) return ea === eb ? null : (eb > ea ? b : a);
  const ya = yearOf(a), yb = yearOf(b), ia = a.isbn13, ib = b.isbn13;
  if (!ya || !yb || !ia || !ib || ia === ib) return null;
  const sa = new Set([ia, ...(a.isbns || [])]);
  if ([ib, ...(b.isbns || [])].some((x) => sa.has(x))) return null;
  // one states an edition: two years apart is another edition; neither does: three years apart with no ISBN in common
  // ("Grammar of the Shot" 2012, 2017, 2023 in Crossref, no edition numbers) — a reprint keeps its ISBN
  if (Math.abs(ya - yb) < (ea || eb ? 2 : 3)) return null;
  return yb > ya ? b : a;
}
// The fields of one edition: never carried from an older edition to a newer one (cover, ISBNs, date, pages, links)
const EDITION_FIELDS = ["title", "subtitle", "edition", "isbn13", "isbns", "coverUrl", "publishDate", "pageCount", "publisher", "preorder", "description", "links", "doi"];
const oldIsbns = new WeakMap();
function supersede(have, b) {
  const old = oldIsbns.get(have) || new Set(); oldIsbns.set(have, old);
  have.reissue = true;
  if (newerEdition(have, b) === b) {
    for (const x of [have.isbn13, ...(have.isbns || [])]) if (x) old.add(x);
    const desc = have.description;
    for (const f of EDITION_FIELDS) have[f] = b[f] != null ? (Array.isArray(b[f]) ? [...b[f]] : b[f]) : (f === "links" || f === "isbns" ? [] : null);
    if (!have.description) have.description = desc || null; // the work's description, not edition data
  } else for (const x of [b.isbn13, ...(b.isbns || [])]) if (x) old.add(x);
  for (const f of ["isCanon", "isCanonSeed", "catalog"]) have[f] = !!(have[f] || b[f]);
  if (!have.whyItMatters && b.whyItMatters) have.whyItMatters = b.whyItMatters;
  if (!(have.authors || []).length && (b.authors || []).length) have.authors = b.authors;
  have.hint = [...new Set([...(have.hint || []), ...(b.hint || [])])];
  have.sources = [...new Set([...(have.sources || []), ...(b.sources || [])])];
}
// Authors a store listing gives only in its description ("By Kris Malkiewicz and M. David Mullen, ASC Since its…",
// the ASC Store's "Cinematography: Third Edition", 12 Dec 2026): up to three names right after a leading "By"
const AFD_SOC = "(?:,?\\s*(?:ASC|BSC|CSC|ACS|AFC|AIC|BVK|DFF|NSC|SBC|AMC|ISC|HKSC|IMAGO|ACO))*";
const AFD_NAME = "(?:[A-Z]\\.\\s*|[A-Z][a-zà-ÿ'’-]+\\s+){1,3}[A-Z][a-zà-ÿ'’-]+";
const AFD = new RegExp("^\\s*(?:[Ww]ritten\\s+|[Ee]dited\\s+)?[Bb]y\\s+(" + AFD_NAME + ")" + AFD_SOC + "(?:\\s*(?:,|and|&)\\s*(" + AFD_NAME + ")" + AFD_SOC + ")?(?:\\s*(?:,|and|&)\\s*(" + AFD_NAME + ")" + AFD_SOC + ")?(?=[\\s.,;:!]|$)");
export function authorsFromDesc(d) { const m = String(d || "").replace(/<[^>]*>/g, " ").match(AFD); return m ? m.slice(1).filter(Boolean).map((x) => x.trim()) : []; }
// The head of a title: before ":", "," or " - ", edition words gone ("Cinematography: Third Edition", "Cinematography,
// a guide for film makers" → "cinematography"); two listings of the same author with the same head, one of them
// with nothing after the head, are editions of one book
export const headKey = (t) => fullKey(String(t || "").replace(EDITION, "").split(/\s*[:,(]\s*|\s+[-–—|]\s+/)[0]);
// Two subtitles that are not one another's start ("The Filmmaker's Eye: The Language of the Lens" and "…: Learning
// (and Breaking) the Rules of Cinematic Composition"): two books, even with the same author and head
const subOf = (t) => { const x = String(t || "").replace(EDITION, ""); const m = x.match(/^[^:]+:\s*(.+)$/); return m ? fullKey(m[1]).replace(/^(?:vol|volume|book|part|no)\s+\w+\s*/, "") : ""; };
export const subConflict = (a, b) => { const x = subOf(a), y = subOf(b); return !!x && !!y && x !== y && !x.startsWith(y + " ") && !y.startsWith(x + " "); };
const headOnly = (t) => fullKey(String(t || "").replace(EDITION, "").replace(/\s*\((?:[^)]*\b(?:ed\.?|edition)\b[^)]*)\)\s*$/i, "")) === headKey(t);
// The work's title in every form a listing gives it (12 Dec 2026: "Reflections" + "On Cinematography" and "Roger A.
// Deakins: Reflections On Cinematography" + "Byways" were two cards): the title without a leading "<author>:", alone
// and with its subtitle; two listings of the same author sharing one of these (3+ words) are one book
export function workKeys(b) {
  let t = String(b.title || "");
  const m = t.match(/^([^:]{3,60}):\s*(.+)$/);
  if (m && (b.authors || []).some((a) => surname(a) && norm(m[1]).includes(surname(a)))) t = m[2];
  const out = new Set([fullKey(t)]);
  if (b.subtitle) out.add(fullKey(t + " " + b.subtitle));
  return [...out].filter((k) => k.split(" ").length >= 3);
}
// Listings before they are compared (24 Dec 2026):
// - a store puts the author before the title ("Roger A. Deakins: Byways-SIGNED", "Roger A. Deakins: Reflections On
//   Cinematography"): two different books shared the short title "Roger A. Deakins" and became one card;
// - Open Library may give the author as the title and the title as the subtitle;
// - the first word of the next sentence is no surname ("By John Alton Few cinematographers …" → John Alton).
/** A shop's title without what is said of the copy: "Works (Signed Edition)", "[SIGNED] Works", "Works | Copia firmata",
 * "Works – Collector's Edition with print", "Works (Used)" are one book */
const COPY = "(?:hand-?)?(?:signed|autographed|inscribed|numbered|copia firmata|firmato|collector['’]?s?|deluxe|limited|special|slipcased?|used|second-?hand|pre-?\\s?order)";
const COPY_TAIL = new RegExp("\\s*(?:[-–—|,:]\\s*|[(\\[]\\s*)" + COPY + "(?:\\s+(?:&|and)\\s+" + COPY + ")*(?:\\s+(?:cop(?:y|ies)|editions?|edizione|book|version|set))?(?:\\s+(?:by|with|of|from)\\b[^)\\]]*)?\\s*[)\\]]?\\s*$", "i");
const COPY_HEAD = new RegExp("^\\s*(?:[(\\[]\\s*" + COPY + "(?:\\s+(?:copy|edition))?\\s*[)\\]]|(?:signed|autographed)(?:\\s+(?:copy|edition))?(?:\\s*[:–—-]|\\s+of\\b))\\s*", "i");
export function plainTitle(t) {
  let s = String(t || "").trim();
  for (let i = 0; i < 3; i++) { const n = s.replace(COPY_TAIL, "").replace(COPY_HEAD, "").trim(); if (!n || n === s) break; s = n; }
  return s;
}
const SMALL = /^(?:the|a|an|of|and|to|in|on|for|with|by|that|its|your|ever|edition|revised|updated|second|third|fourth|fifth|\d+(?:st|nd|rd|th))$/;
const wordSet = (t) => new Set(fullKey(t).split(" ").filter((w) => w && !SMALL.test(w)));
/** One work on two cards that the title keys keep apart (28 Dec 2026): the same words in a different spelling, or a
 * short title that is part of the full one, by the same author in the same year. Volumes and different subtitles stay apart. */
export function repeats(a, b) {
  if (a === b || volKey(a.title) !== volKey(b.title)) return false;
  const full = (x) => wordSet(x.title + (x.subtitle && !fullKey(x.title).includes(fullKey(x.subtitle)) ? " " + x.subtitle : "")), A = full(a), B = full(b);
  const au = (a.authors || []).some((x) => surname(x) && (b.authors || []).some((y) => surname(y) === surname(x)));
  const both = [...A].filter((w) => B.has(w)).length, all = new Set([...A, ...B]).size;
  if (both === all && both >= 5) return true; // the same long title: the interviewer on one card, the interviewed on the other
  if (!au) return false;
  if (both === all && both >= 2) return true;
  const x = wordSet(a.title), y = wordSet(b.title), [s, l] = x.size <= y.size ? [x, y] : [y, x], short = x.size <= y.size ? a : b;
  return s.size >= 2 && !short.subtitle && !/\d/.test(short.title) && [...s].every((w) => l.has(w)) && !!a.publishYear && a.publishYear === b.publishYear;
}
/** Folds repeated cards. The better card stays (owned, canon, more sources, later year) and takes the other's links and gaps. */
export function foldRepeats(books, { same = [], owned = () => false, extra = [] } = {}) {
  const rank = (b) => (owned(b) ? 8 : 0) + (b.isCanon ? 4 : 0) + ((b.sources || []).includes("supplement") ? 16 : 0) + (b.isbn13 ? 2 : 0) + Math.min(1.5, (b.sources || []).length / 3) + (b.publishYear || 0) / 1e4;
  const gone = new Set(), folded = [];
  const join = (keep, o) => {
    if (gone.has(keep) || gone.has(o) || keep === o) return;
    gone.add(o); folded.push([o.title, keep.title]);
    if (keep.publishDate == null && o.publishDate != null) for (const f of ["publishDate", "publishYear", "sortDate", "shelf", "isNew"]) keep[f] = o[f];
    for (const f of ["coverUrl", "description", "publisher", "pageCount", "whyItMatters"]) if (keep[f] == null && o[f] != null) keep[f] = o[f];
    const u = new Set((keep.links || []).map((l) => l.url)); keep.links = [...(keep.links || []), ...(o.links || []).filter((l) => !u.has(l.url))];
    keep.isbns = printFirst([...new Set([...(keep.isbns || []), ...(o.isbns || [])])]); keep.sources = [...new Set([...(keep.sources || []), ...(o.sources || [])])];
    keep.matchedDops = [...new Set([...(keep.matchedDops || []), ...(o.matchedDops || [])])]; keep.isCanon = keep.isCanon || o.isCanon;
  };
  const named = (t, not) => books.find((b) => b !== not && !gone.has(b) && fullKey(b.title) === fullKey(t));
  for (const [from, to] of same) { const o = named(from), k = o && named(to, o); if (o && k) rank(o) > rank(k) && fullKey(from) === fullKey(to) ? join(o, k) : join(k, o); }
  for (const [o, k] of extra) rank(o) > rank(k) ? join(o, k) : join(k, o);
  for (let i = 0; i < books.length; i++) for (let j = i + 1; j < books.length; j++) {
    const a = books[i], b = books[j];
    if (gone.has(a) || gone.has(b) || (a.isCanon && b.isCanon) || !repeats(a, b)) continue;
    rank(a) >= rank(b) ? join(a, b) : join(b, a);
  }
  return { books: books.filter((b) => !gone.has(b)), folded };
}
/** Books the owner does not want (config/books-biblio-supplements.json leaveOut) */
export function leftOut(list) {
  const L = (list || []).filter((x) => x && x.title).map((x) => ({ t: norm(x.title).replace(/[^a-z0-9]+/g, " ").trim(), a: norm(x.author || "") }));
  return (b) => { const t = norm(b.title).replace(/[^a-z0-9]+/g, " ").trim(); return L.some((x) => t === x.t && (!x.a || norm([...(b.authors || []), ...(b.matchedDops || []), b.title].join(" ")).includes(x.a))); };
}
export function normalizeListings(list) {
  const plain = (n) => norm(n).replace(/\b[a-z]\b\.?/g, " ").replace(/^\s*sir\b/, " ").replace(/[^a-z0-9]+/g, " ").trim();
  const known = new Map();
  for (const b of list) for (const a of b.authors || []) { const k = plain(a); if (k.includes(" ") && !known.has(k)) known.set(k, a); }
  return list.map((b0) => {
    const b = { ...b0 };
    if (!(b.authors || []).length) { const fa = authorsFromDesc(b.description); if (fa.length) b.authors = fa.map((a) => { const w = a.split(/\s+/), cut = w.slice(0, -1).join(" "); return w.length > 2 && known.has(plain(cut)) && !known.has(plain(a)) ? cut : a; }); }
    b.title = plainTitle(b.title);
    const m = /^([^:]{5,60}):\s*(\S.*)$/.exec(b.title), who = plain(m ? m[1] : b.title), rest = m ? m[2] : b.subtitle;
    if (rest && who.includes(" ") && known.has(who) && (!(b.authors || []).length || b.authors.some((a) => plain(a) === who))) {
      b.title = rest; if (!m || fullKey(b.subtitle || "") === fullKey(rest) || (b.subtitle && known.has(plain(b.subtitle)))) b.subtitle = null;
      if (!(b.authors || []).length) b.authors = [known.get(who)];
    }
    return b;
  });
}
/** The links of a saved record include one that names another book of the same author ("…/Reflections" on Byways):
 * the record is a mix of two books and its links are not reused. */
export function mixedLinks(b, collection) {
  const own = titleKey(b.title), au = new Set((b.authors || []).map(surname).filter(Boolean));
  const others = (collection || []).filter((m) => titleKey(m.title) !== own && !own.startsWith(titleKey(m.title) + " ") && (m.authors || []).some((a) => au.has(surname(a)))).map((m) => titleKey(m.title));
  return (b.links || []).some((l) => {
    let last = ""; try { last = decodeURIComponent(new URL(l.url).pathname.split("/").filter(Boolean).pop() || ""); } catch { return false; }
    const words = " " + norm(last.replace(/\.html?$/, "")).replace(/[^a-z0-9]+/g, " ").trim() + " ";
    if (words.startsWith(" copy of ")) return false; // a shop's duplicated product page keeps the first book's address
    return others.some((t) => words.includes(" " + t + " ")) && !words.includes(" " + own + " ");
  });
}
export function dedupe(list) {
  list = normalizeListings(list);
  const byIsbn = new Map(), byTitle = new Map(), out = [], seen = [];
  const allIsbns = (b) => [...new Set([b.isbn13, ...(b.isbns || [])].filter(Boolean))];
  const index = (b) => { for (const x of allIsbns(b)) if (!byIsbn.has(x)) byIsbn.set(x, b); };
  // one key a word-prefix of the other (at least 3 words and 10 letters): an edition or a longer store title
  const pre = (a, c) => !!a && !!c && (a === c || ((c.startsWith(a + " ") || a.startsWith(c + " ")) && Math.min(a.length, c.length) >= 10 && Math.min(a.split(" ").length, c.split(" ").length) >= 3));
  // a different volume number is a different book ("Writing with Light, Vol. 1" ≠ "Vol. 2"); so is a numbered omnibus
  const vol = volKey;
  // A one-word short title ("Cinematography") is many books (Blain Brown's, Malkiewicz's): it merges only on the same full
  // title; and a listing that names another author ("… by Kris Malkiewicz") is not this author's book (12 Dec 2026)
  const otherAuthor = (x, y) => { const t = (x.links || []).map((l) => l.url).join(" ").toLowerCase().replace(/[-_]/g, " ");
    // in running text only a capitalised name counts ("By exploring the director's condition" names nobody)
    const m = [...t.matchAll(/\bby ([a-z]+(?: [a-z]+){1,2})/g), ...String(x.description || "").matchAll(/\b[Bb]y ((?:[A-Z][\p{L}.'’-]*\s+){1,2}[A-Z][\p{L}'’-]+)/gu)].map((r) => surname(r[1])); return m.length && (y.authors || []).length && !m.some((sn) => (y.authors || []).some((a) => surname(a) === sn)); };
  const near = (e, b) => { if (vol(e.b.title) !== vol(b.title) || subConflict(e.b.title, b.title)) return false; const k = titleKey(b.title), f = fullKey(b.title), ek = titleKey(e.b.title), ef = fullKey(e.b.title);
    if (otherAuthor(b, e.b) || otherAuthor(e.b, b)) return false;
    // Exact title matches are safe when at least one listing has no author (usually a shop record).
    // This also handles one-word monographs such as "Byways" without merging unrelated authored books.
    if (f && f === ef) return true;
    if ((k.split(" ").length < 2 || e.tk.split(" ").length < 2) && !pre(e.fk, f)) return false;
    return pre(e.tk, k) || pre(e.fk, f) || pre(e.tk, f) || pre(e.fk, k); };
  for (const b0 of list) {
    const b = { links: [], sources: [], ...b0 };
    if (!(b.authors || []).length) { const fa = authorsFromDesc(b.description); if (fa.length) b.authors = fa; }
    const vk = volKey(b.title);
    const tk = titleKey(b.title) + (vk ? "#v" + vk : "") + "|" + surname((b.authors || [])[0] || "");
    // same ISBN; same title + author; or a store listing without author whose title is the same book's (an edition
    // or a longer store title: "Grammar of the Shot Fifth Edition", "Save the Cat! The Last Book…")
    const noAu = !(b.authors || []).length;
    // … or the same author with a title that starts the other's ("The Five C's of Cinematography" and "The Five C's of
    // Cinematography Motion Picture Filming Techniques"), or the same full title as a canon book ("American
    // Cinematographer Manual 10TH Edition", edited by Michael Goi)
    const surs = new Set((b.authors || []).map(surname).filter(Boolean)); // any author in common ("Grammar of the Shot": Thompson and Bowen; Bowen alone)
    // A specialist-store listing often appends "Fifth Edition" to a canon title but has no author.
    // Match the canon's normalized full title first, before the looser prefix/author heuristics.
    const have = allIsbns(b).map((x) => byIsbn.get(x)).find(Boolean)
      || (b.isCanonSeed ? seen.find((e) => !e.b.isCanonSeed && vol(e.b.title) === vol(b.title) && titleKey(e.b.title) === titleKey(b.title)
        // "Cinematography" is Blain Brown's book and Malkiewicz's: a one-word title needs an author in common
        && (titleKey(b.title).includes(" ") || e.noAu || !surs.size || (e.b.authors || []).some((x) => surs.has(surname(x)))))?.b : null)
      || ((h) => h && !subConflict(h.title, b.title) ? h : null)(byTitle.get(tk))
      || seen.find((e) => (noAu || e.noAu) && near(e, b))?.b
      || seen.find((e) => !noAu && !e.noAu && surs.size && (e.b.authors || []).some((a) => surs.has(surname(a))) && near(e, b))?.b
      || seen.find((e) => (e.b.isCanonSeed || b.isCanonSeed) && !(e.b.isCanonSeed && b.isCanonSeed) && e.fk.split(" ").length >= 3 && e.fk === fullKey(b.title))?.b
      || (surs.size ? seen.find((e) => !e.noAu && vol(e.b.title) === vol(b.title) && (e.b.authors || []).some((a) => surs.has(surname(a))) && headKey(e.b.title) && headKey(e.b.title) === headKey(b.title) && (headOnly(e.b.title) || headOnly(b.title)))?.b : null)
      || null;
    // the same work listed twice (author prefix, subtitle split): one record, the better-sourced listing's data first
    if (!have && surs.size) { const wk = workKeys(b); const w = wk.length ? seen.find((e) => vol(e.b.title) === vol(b.title) && (e.b.authors || []).some((a) => surs.has(surname(a))) && workKeys(e.b).some((k) => wk.includes(k)))?.b : null;
      if (w) { // keep the better-sourced listing whole; the other one only adds its links and sources
        const better = (b.sources || []).length > (w.sources || []).length ? b : w, other = better === b ? w : b;
        const add = { links: [...(better.links || []), ...(other.links || []).filter((l) => !(better.links || []).some((x) => x.url === l.url))], sources: [...new Set([...(better.sources || []), ...(other.sources || [])])] };
        if (better === b) { const ix = out.indexOf(w); out[ix] = b; const e = seen.find((x) => x.b === w); if (e) { e.b = b; e.tk = titleKey(b.title); e.fk = fullKey(b.title); } for (const [k, v] of byIsbn) if (v === w) byIsbn.set(k, b); for (const [k, v] of byTitle) if (v === w) byTitle.set(k, b); }
        Object.assign(better, add); index(better); continue; } }
    // Two Essential Canon entries are two different books by definition (config/books-canon.json): never merge
    // them; an ISBN a lookup gave both stays with the first
    if (have && have.isCanonSeed && b.isCanonSeed) { const c = { ...b }; if (c.isbn13 && byIsbn.get(c.isbn13)) { c.isbn13 = null; c.coverUrl = null; c.isbns = []; } out.push(c); index(c); byTitle.set(tk, c); seen.push({ b: c, tk: titleKey(c.title), fk: fullKey(c.title), noAu: !(c.authors || []).length }); continue; }
    if (have) {
      // an older or newer edition of the same work: one record, the newer edition's data only
      const old = oldIsbns.get(have);
      if (old && allIsbns(b).some((x) => old.has(x))) { supersede(have, { ...b, edition: "0", isbn13: null, isbns: [] }); for (const x of allIsbns(b)) old.add(x); continue; }
      if (newerEdition(have, b)) { supersede(have, b); index(have); continue; }
      // the book's own title (canon, publisher, an author's listing) wins over a store listing's ("… Fifth Edition")
      if (!(have.authors || []).length && (b.authors || []).length && b.title) { have.title = b.title; if (b.subtitle) have.subtitle = b.subtitle; }
      // The Essential Canon's title wins over a generic catalogue title. A full, curated Calibre title is
      // more precise than the Canon's shortened display name, so retain it while merging the Canon status.
      else if (b.isCanonSeed && !have.isCanonSeed && b.title) {
        if (!(have.personalLibrary && !headOnly(have.title))) { have.title = b.title; have.subtitle = b.subtitle || null; }
      }
      // An incomplete title-only listing may describe one subtitle book, but must not absorb every distinct
      // subtitle variant (e.g. the two separate Filmmaker's Eye books). Upgrade it to the first exact author/title.
      else if (headOnly(have.title) && !headOnly(b.title) && b.title &&
        (have.authors || []).some((a) => (b.authors || []).some((x) => norm(a) === norm(x)))) {
        have.title = b.title; have.subtitle = b.subtitle || null;
      }
      if (b.personalLibrary && fullKey(b.title) === fullKey(have.title)) have.title = b.title; // the owner's spelling
      mergeInto(have, b); index(have); byTitle.set(titleKey(have.title) + (volKey(have.title) ? "#v" + volKey(have.title) : "") + "|" + surname((have.authors || [])[0] || ""), have);
      const e = seen.find((x) => x.b === have);
      if (e) { e.noAu = !(have.authors || []).length; e.tk = titleKey(have.title); e.fk = fullKey(have.title); }
      continue;
    }
    out.push(b); index(b); byTitle.set(tk, b); seen.push({ b, tk: titleKey(b.title), fk: fullKey(b.title), noAu });
  }
  // A book with authors also takes every other store listing of it (two store editions: "Cinematography: Third
  // Edition" and "Cinematography Theory and Practice … (4TH Edition)" both belong to Blain Brown's book)
  // … and, with the titles as they now stand, a listing of the same author (an enriched store listing "Cinematography
  // Theory and Practice for Cinematographers and Directors (4TH Edition)" by Blain Brown)
  const gone = new Set();
  for (const e of seen) { e.tk = titleKey(e.b.title); e.fk = fullKey(e.b.title); e.noAu = !(e.b.authors || []).length; }
  const shares = (x, y) => { const S = new Set((x.authors || []).map(surname).filter(Boolean)); return (y.authors || []).some((a) => S.has(surname(a))); };
  for (const e of seen) {
    if (e.noAu || gone.has(e.b)) continue;
    for (const o of seen) {
      if (o === e || gone.has(o.b) || !(o.noAu || shares(e.b, o.b)) || !near(e, o.b) || (o.b.isbn13 && e.b.isbn13 && o.b.isbn13 !== e.b.isbn13 && !(e.b.isbns || []).includes(o.b.isbn13)) || newerEdition(e.b, o.b)) continue;
      if (o.b.isCanonSeed && e.b.isCanonSeed) continue;
      if (o.b.isCanon && !e.b.isCanon) continue; // the canon record takes the other, not the reverse
      mergeInto(e.b, o.b); gone.add(o.b);
    }
  }
  // A store listing titled with the author's name only ("Roger A. Deakins", the signed copies of his Damiani monograph
  // Byways, 12 Dec 2026) is that author's book from the same publisher: its links join that book, the card goes
  const pubK = (x) => norm(String(x || "")).replace(/\b(limited|ltd|editore|edizioni|publishing|publishers|press|books)\b/g, "").trim();
  for (const b of out) {
    if (gone.has(b) || !(b.authors || []).some((a) => fullKey(a) === fullKey(b.title))) continue;
    const o = out.find((x) => x !== b && !gone.has(x) && pubK(x.publisher) && pubK(x.publisher) === pubK(b.publisher) && shares(x, b));
    if (!o) continue;
    o.links = [...(o.links || []), ...(b.links || []).filter((l) => !(o.links || []).some((y) => y.url === l.url))];
    o.sources = [...new Set([...(o.sources || []), ...(b.sources || [])])];
    gone.add(b);
  }
  return out.filter((b) => !gone.has(b));
}

// ---------- In the press ----------
const BOOK_CONTEXT = /book review|new book|\bbook\b|monograph|memoir|hardcover|hardback|paperback|published by|publishes|\bmanual\b|handbook/i;
// stories: [{t, s, u, p|at, x}] → press links for a book (title AND author surname, or the exact quoted title, in a
// story that speaks of a book)
export function pressFor(book, stories) {
  const tk = norm(book.title), s = surname((book.authors || [])[0] || "");
  if (!tk || tk.split(" ").length < 2 && !s) return [];
  const out = [];
  for (const x of stories) {
    const text = `${x.t || ""} ${x.x || ""}`;
    if (!BOOK_CONTEXT.test(text)) continue;
    const n = norm(text), quoted = new RegExp(`[“"'‘]${book.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[”"'’]`, "i").test(text);
    const hit = (n.includes(tk) && s && n.includes(s)) || (quoted && tk.split(" ").length >= 2);
    if (hit && https(x.u)) out.push({ title: x.t, source: x.s || null, url: https(x.u), publishedAt: x.p || x.at || null });
    if (out.length >= 5) break;
  }
  return out;
}

// ---------- output ----------
// Author names: once each, without post-nominal letters ("Jeffrey A. Okun, VES" → "Jeffrey A. Okun")
export function cleanAuthors(list) {
  const seen = new Set(), out = [];
  for (const a0 of list || []) {
    const a = String(a0 || "").replace(/,?\s+\b(ASC|BSC|CSC|ACS|VES|ACE|AFC|AIC|NZCS|ISC|SASC|MBE|OBE|CBE|PhD)\b\.?/g, "").replace(/\s+/g, " ").trim();
    if (!a || /^(ASC|BSC|CSC|ACS|VES|ACE|AFC|AIC)$/i.test(a)) continue;
    const k = norm(a); if (seen.has(k)) continue; seen.add(k); out.push(a);
  }
  return out.slice(0, 6);
}
// The cinematographer's part when no source stated it (store listings, author sweeps): author or co-author when a
// matched name is among the authors, subject when the title names them; otherwise unknown (null)
function roleOf(b, dops) {
  if (!dops.length) return null;
  const keys = new Set(dops.map(nameKey)), au = (b.authors || []).map(nameKey);
  if (au.some((k) => keys.has(k))) return au.length > 1 ? "co-author" : "author";
  const t = " " + nameKey(b.title + " " + (b.subtitle || "")) + " ";
  return [...keys].some((k) => t.includes(" " + k + " ")) ? "subject" : null;
}
export function finalize(b, today) {
  const id = b.isbn13 || slugify(b.title + "-" + ((b.authors || [])[0] || b.publisher || "")) || (b.doi ? "doi-" + slugify(b.doi) : "") || "book-" + [...String(b.title || "")].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7).toString(36);
  const text = [b.title, b.subtitle, (b.categories || []).join(" "), (b.description || "").slice(0, 300)].join(" ");
  const matchedDops = [...new Set(b.matchedDops || [])];
  const out = {
    id, isbn13: b.isbn13 || null, isbns: printFirst([b.isbn13, ...(b.isbns || [])].filter(Boolean)), title: decode(b.title), subtitle: b.subtitle ? decode(b.subtitle) : null, authors: cleanAuthors(b.authors), publisher: b.publisher || null,
    publishDate: b.publishDate || null, publishYear: null, sortDate: null, shelf: null, isNew: false, isCanon: !!b.isCanon, preorder: !!b.preorder,
    contributorRole: ROLES.includes(b.contributorRole) ? b.contributorRole : roleOf(b, matchedDops), catalog: !!b.catalog,
    topics: topicsOf(text, b.hint || [], matchedDops, b), matchedDops, description: b.description || null, whyItMatters: b.whyItMatters || null,
    pageCount: b.pageCount || null, coverUrl: https(b.coverUrl), links: (b.links || []).filter((l) => https(l.url)).map((l) => ({ label: l.label, url: https(l.url) })),
    pressLinks: b.pressLinks || [], sources: b.sources || [], enrichedAt: b.enrichedAt || null,
  };
  out.shelf = shelfOf({ ...out, forthcoming: !!b.forthcoming }, today);
  out.isNew = PUBLISHED.has(out.shelf) && isNewRelease(out, today);
  // reissue: an earlier edition of the same book was found; newEdition: what an earlier run or step already knew
  if ((out.isNew || out.shelf === "upcoming") && (newEdition(b) || b.reissue || b.newEdition === true)) out.newEdition = true;
  out.publishYear = out.publishDate ? +out.publishDate.slice(0, 4) : null;
  out.sortDate = !out.publishDate ? "9999-99-99" : (out.publishDate + "-00-00").slice(0, 10).replace(/^(\d{4})-(\d{2})-?$/, "$1-$2-00");
  return out;
}

// ---------- Records kept exactly as written ----------
/** Curated entries marked exact (config/books-biblio-supplements.json) are the whole record: no title, date, ISBN, cover
 * or link of another listing goes into them. Every other card of the same book, or of the same series (exactSeries),
 * is taken out first: catalogues mix up the volumes of Storaro's Writing with Light (24 Dec 2026). */
export function applyExact(books, supp, series, today) {
  const E = (supp || []).filter((m) => m && m.exact && m.title);
  if (!E.length) return books;
  const isbns = new Set(E.flatMap((m) => [m.isbn13, ...(m.isbns || [])]).filter(Boolean)), titles = new Set(E.map((m) => fullKey(m.title)));
  const S = (series || []).map((s) => ({ au: norm(s.author), re: new RegExp(s.match, "i") }));
  // the same title is the same book only by the same author ("Buenos Aires", "Crossover")
  const byTitle = (b) => titles.has(fullKey(b.title)) && (!(b.authors || []).length || E.some((m) => fullKey(m.title) === fullKey(b.title) && (m.authors || []).some((a) => b.authors.some((x) => surname(x) === surname(a)))));
  const other = (b) => [b.isbn13, ...(b.isbns || [])].some((x) => isbns.has(x)) || byTitle(b)
    || S.some((s) => norm([...(b.authors || []), b.title].join(" ")).includes(s.au) && s.re.test([b.title, b.subtitle].join(" ")));
  const gone = books.filter(other), why = gone.map((b) => b.whyItMatters).find(Boolean) || null;
  const made = E.map((m) => finalize({
    title: m.title, subtitle: m.subtitle || null, authors: m.authors || [], publisher: m.publisher || null, publishDate: m.publishDate || null, isbn13: m.isbn13 || null, isbns: m.isbns || [], pageCount: m.pageCount || null,
    description: m.description || null, coverUrl: m.coverUrl || null, catalog: !!m.catalog, contributorRole: m.contributorRole || null, matchedDops: m.dop ? [m.dop] : [], hint: ["cinematography"],
    links: m.links && m.links.length ? m.links : [{ label: m.label || "Source", url: m.source }], sources: ["supplement", ...(m.canon ? ["canon"] : [])], isCanon: !!m.canon, whyItMatters: m.canon ? why : null,
    pressLinks: [],
  }, today));
  return books.filter((b) => !gone.includes(b)).concat(made);
}

// ---------- The owner's collection ----------
/** A catalogue book and a line of the collection name the same book: title (with or without its subtitle) and an
 * author in common; a line or book without an author needs the whole title. */
export function sameTitle(b, m) {
  if (!titleKey(m.title) || titleKey(b.title) !== titleKey(m.title)) return false; // (titleKey leaves the subtitle out)
  const full = slugify(b.title) === slugify(m.title);
  // Volumes of one series share the short title ("FilmCraft: Cinematography", "FilmCraft: Screenwriting"): when both name
  // a subtitle, the subtitles must have a word in common
  const sub = (t) => new Set((slugify(String(t || "").split(/:\s/).slice(1).join(" "))).split("-").filter((w) => w.length > 2 && !/^(?:the|and|for|with)$/.test(w)));
  const x = sub(b.title), y = sub(m.title);
  if (x.size && y.size && ![...x].some((w) => y.has(w))) return false;
  const A = (b.authors || []).map((a) => surname(a)), M = (m.authors || []).map((a) => surname(a));
  return A.length && M.length ? A.some((a) => M.includes(a)) : full;
}
/** Test for books that belong on the page: owned, or in the Essential Canon. */
export function collectionTest(owned) {
  return (b) => !!b.isCanon || (b.sources || []).includes("personal-library") || (owned || []).some((m) => sameTitle(b, m));
}
