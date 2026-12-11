// Upcoming film and cinematography books (Releases page → Books tab): pure helpers for scripts/books.mjs, tested in
// tests/test-books.mjs. Sources: the Google Books API (volumes search, newest first) and the Open Library search API.
// Only books whose publication date is known to the month or day are dated; a year-only date counts as upcoming
// only when the year is after the current one ("2027"), and is shown as such. No date is ever invented.
import { norm } from "./util.mjs";

// Searches. "cine": the book is about cinematography whatever its title says (the subject/title says so);
// "film": a film or cinema book, kept only when its text says film/cinema/filmmaking.
export const GOOGLE_QUERIES = [
  ["subject:cinematography", "cine"],
  ["intitle:cinematography", "cine"],
  ["intitle:cinematographer", "cine"],
  ['intitle:"director of photography"', "cine"],
  ['intitle:"film lighting"', "cine"],
  ["intitle:filmmaking", "film"],
  ['subject:"motion pictures"', "film"],
  ['subject:"performing arts" film', "film"],
  ["intitle:cinema", "film"],
  ["intitle:film director", "film"],
];
// first_publish_year from last year on: "sort=new" alone brought 2023 anime guides first (11 Dec 2026)
export const OL_QUERIES = [
  ["subject:cinematography first_publish_year:[{Y0} TO *]", "cine"],
  ['subject:"motion pictures production and direction" first_publish_year:[{Y0} TO *]', "film"],
  ['subject:"motion pictures" first_publish_year:[{Y1} TO *]', "film"],
];

const CINE = /cinematograph|director of photography|\bDoPs?\b|\bcamera\b|lighting|\blens(es)?\b|colou?r grad|visual storytelling|the shot\b|framing|camerawork|steadicam/i;
const FILM = /\bfilms?\b|cinema|movies?\b|filmmak|motion pictures?|hollywood|documentar|screen(writing|play)?\b|director|auteur|animation|television|cinematic|new wave/i;
// Blank notebooks, logbooks, colouring books, calendars, test prep, fiction and children's books
const JUNK = /\b(notebook|journal|log ?book|planner|diary|colou?ring|calendar|sketchbook|composition book|password book|gift for|activity book|puzzle|word search|quiz book|exam|study guide|workbook for kids)\b/i;
const BAD_CAT = /fiction|juvenile|comics|poetry|cooking|religion|self-help|games|sports/i;

// "2027-03-15" → day, "2027-03" → month, "2027" → year; anything else → null
export function parseDate(s) {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(String(s || "").trim());
  if (!m) return null;
  const y = +m[1], mo = m[2] ? +m[2] : 0, d = m[3] ? +m[3] : 0;
  if (y < 1900 || y > 2100 || mo > 12 || d > 31) return null;
  if (d) return { date: `${m[1]}-${m[2]}-${m[3]}`, prec: "day" };
  if (mo) return { date: `${m[1]}-${m[2]}`, prec: "month" };
  return { date: m[1], prec: "year" };
}
// Open Library dates are free text: "Mar 15, 2027", "March 2027", "2027"
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
export function parseLooseDate(s) {
  s = String(s || "").trim();
  if (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(s)) return parseDate(s);
  const mon = (w) => MON[String(w).slice(0, 3).toLowerCase()];
  const p2 = (n) => String(n).padStart(2, "0");
  let m = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(s);          // Mar 15, 2027
  if (m && mon(m[1])) return parseDate(`${m[3]}-${p2(mon(m[1]))}-${p2(+m[2])}`);
  m = /^(\d{1,2}) ([A-Za-z]{3,9})\.? (\d{4})$/.exec(s);                // 15 March 2027
  if (m && mon(m[2])) return parseDate(`${m[3]}-${p2(mon(m[2]))}-${p2(+m[1])}`);
  m = /^([A-Za-z]{3,9})\.? (\d{4})$/.exec(s);                          // March 2027
  if (m && mon(m[1])) return parseDate(`${m[2]}-${p2(mon(m[1]))}`);
  return null;
}

// Is it in the window shown (published since `from`, up to `until`, both YYYY-MM-DD)?
export function inWindow(p, today, from, until) {
  if (!p) return false;
  if (p.prec === "year") return +p.date > +today.slice(0, 4) && +p.date <= +until.slice(0, 4);
  if (p.prec === "month") return p.date >= from.slice(0, 7) && p.date <= until.slice(0, 7);
  return p.date >= from && p.date <= until;
}

// Topic of a book: "cine" (cinematography) or "film", or "" when it is not about film at all
export function topicOf(text, cats, origin) {
  const t = String(text || ""), c = (cats || []).join(" ");
  if (JUNK.test(t) || (BAD_CAT.test(c) && !/film|cinema|performing arts/i.test(c))) return "";
  if (origin === "cine") return "cine"; // the search itself was by the cinematography subject or title
  if (CINE.test(t) || /cinematograph/i.test(c)) return FILM.test(t) || /film|cinema|performing arts|photograph/i.test(c) ? "cine" : "";
  if (FILM.test(t) || /film|cinema|motion pictures/i.test(c)) return "film";
  return "";
}

const isbn13 = (ids) => ((ids || []).find((x) => x.type === "ISBN_13") || {}).identifier || "";
const https = (u) => (u ? String(u).replace(/^http:\/\//, "https://") : "");

// One Google Books volume → a book record, or null when it is out of scope
export function fromGoogle(item, origin, today, from, until) {
  const v = item && item.volumeInfo;
  if (!v || !v.title) return null;
  if (v.printType && v.printType !== "BOOK") return null;
  const p = parseDate(v.publishedDate);
  if (!inWindow(p, today, from, until)) return null;
  const topic = topicOf([v.title, v.subtitle, (v.description || "").slice(0, 400)].join(" "), v.categories, origin);
  if (!topic) return null;
  if (!v.authors || !v.authors.length) return null; // anonymous self-published blanks
  return {
    date: p.date, prec: p.prec, t: v.title, sub: v.subtitle || "", au: v.authors.slice(0, 4), pub: v.publisher || "",
    isbn: isbn13(v.industryIdentifiers), lang: v.language || "", topic,
    u: https(v.canonicalVolumeLink || v.infoLink), img: https(v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail)), src: "google",
  };
}

// One Open Library search doc → a book record (the newest dated edition in the window), or null
export function fromOpenLibrary(doc, origin, today, from, until) {
  if (!doc || !doc.title) return null;
  const dates = (doc.publish_date || []).map(parseLooseDate).filter((p) => inWindow(p, today, from, until));
  if (!dates.length) return null;
  const p = dates.sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const topic = topicOf([doc.title, doc.subtitle].join(" "), doc.subject ? doc.subject.slice(0, 30) : [], origin);
  if (!topic || !doc.author_name || !doc.author_name.length) return null;
  const isbn = (doc.isbn || []).find((x) => /^97[89]\d{10}$/.test(x)) || "";
  return {
    date: p.date, prec: p.prec, t: doc.title, sub: doc.subtitle || "", au: doc.author_name.slice(0, 4), pub: (doc.publisher || [])[0] || "",
    isbn, lang: "", topic, u: doc.key ? "https://openlibrary.org" + doc.key : "", img: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : "", src: "openlibrary",
  };
}

// Merge: the same book from both sources (same ISBN, or same title + first author) once; Google's record first,
// the more precise date kept; "cine" wins over "film"
export function mergeBooks(list) {
  const out = new Map(), rank = { day: 3, month: 2, year: 1 };
  for (const b of list) {
    const k = b.isbn || norm(b.t) + "|" + norm((b.au || [])[0] || "");
    const alt = norm(b.t) + "|" + norm((b.au || [])[0] || "");
    const have = out.get(k) || out.get(alt);
    if (!have) { out.set(k, b); if (k !== alt) out.set(alt, b); continue; }
    if (rank[b.prec] > rank[have.prec]) { have.date = b.date; have.prec = b.prec; }
    if (b.topic === "cine") have.topic = "cine";
    for (const f of ["sub", "pub", "isbn", "img", "u"]) if (!have[f] && b[f]) have[f] = b[f];
  }
  return [...new Set(out.values())].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.t.localeCompare(b.t)));
}
