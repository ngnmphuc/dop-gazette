// Bibliographies of cinematographers for the Books tab (12 Dec 2026): pure helpers for scripts/fetch-books.mjs,
// tested in tests/test-books.mjs. Nothing here touches the network.
//   - Wikipedia "Bibliography" / "Publications" / "Books" / "Monographs" / "Writings" sections → book entries
//   - volume numbers kept apart ("Writing with Light, Vol. 1: The Light" ≠ "Vol. 2: Colors")
//   - contributor role, exact dates, sort keys, the announced-book radar over the news archive
import { stripTags, decode, parseDate, isbn13 } from "./book-utils.mjs";
import { textWords } from "./dop-names.mjs";

export const BIBLIO_SECTION = /^(?:selected\s+)?(?:bibliography|publications|published works|books|monographs|writings|works as (?:an )?author|books? (?:and|&) publications)$/i;
const FORTHCOMING = /\b(forthcoming|in preparation|in progress|planned|upcoming|to be published|announced|not yet published)\b/i;
const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

/** The volume number in a title ("Vol. 5", "Volume II", "Vol 3") or null */
export function volumeOf(title) {
  const m = /\bvol(?:ume)?\.?\s*(\d{1,2}|[ivx]{1,4})\b/i.exec(String(title || ""));
  if (!m) return null;
  const v = m[1].toLowerCase();
  return /^\d+$/.test(v) ? +v : ROMAN[v] || null;
}

/** Indexes of the bibliography sections in a MediaWiki parse "sections" list */
export function biblioSections(sections) {
  return (sections || []).filter((s) => BIBLIO_SECTION.test(stripTags(s.line || "").trim())).map((s) => s.index);
}

/**
 * The list items of a bibliography section (MediaWiki parse HTML) → entries. A book title must be in italics (the
 * Wikipedia convention); the year is a four-digit year in the item; a publisher is taken only when the item names one
 * after the title ("Electa, 2002", "(Skira, 2003)"); nothing else is guessed.
 */
export function parseBiblioHtml(html, dopName) {
  const out = [];
  for (const m of String(html || "").matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const li = m[1].replace(/<sup\b[\s\S]*?<\/sup>/gi, ""); // footnote markers
    const it = /<i\b[^>]*>([\s\S]*?)<\/i>/i.exec(li);
    if (!it) continue;
    let title = decode(stripTags(it[1])).replace(/\s+/g, " ").trim().replace(/[.,;:]$/, "");
    if (title.length < 2 || title.length > 200) continue;
    const text = decode(stripTags(li)).replace(/\s+/g, " ").trim();
    // a web citation, not a book ("<i>encyclopedia.com</i>. Retrieved …" listed under Burnett Guffey, 12 Dec 2026)
    if (/^(?:www\.)?[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|edu|gov|info|co\.uk|de|fr|it)$/i.test(title) || /\b(?:retrieved|archived from|accessed)\b/i.test(text)) continue;
    const after = text.slice(text.indexOf(title) + title.length);
    const before = text.slice(0, Math.max(0, text.indexOf(title)));
    const years = [...text.matchAll(/\b(1[89]\d\d|20\d\d)\b/g)].map((y) => +y[1]);
    const dm = /\b(\d{1,2}\s+[A-Z][a-z]+\s+\d{4}|[A-Z][a-z]+\s+\d{1,2},\s+\d{4}|[A-Z][a-z]+\s+\d{4})\b/.exec(after);
    const date = (dm && parseDate(dm[1])) || (years.length ? String(years[0]) : null);
    const pub = /(?:^|[(,.;:]\s*)((?:[A-Z][\w'&.-]*\s){0,5}(?:Press|Books|Editore|Edizioni|Éditions|Editions|Publishing|Publishers|Verlag|Electa|Skira|Rizzoli|Mondadori|Damiani|Aperture|Steidl|Phaidon|Taschen|Faber(?: (?:&|and) Faber)?|Focal Press|Routledge|Abrams|Prestel|Silvana|Gangemi|Bompiani|Feltrinelli|Einaudi|Allemandi|Hatje Cantz|Schirmer\/Mosel|Lars Müller))\b/.exec(after);
    const isbn = isbn13((/ISBN[\s:-]*([\dXx-]{10,17})/.exec(text) || [])[1]);
    const role = /\bedited by\b|\(eds?\.?\)|\beditor\b/i.test(before + after) ? "editor"
      : /\bphotograph(?:s|y)? by\b/i.test(after) ? "photographer"
      : /\b(?:with|and|&)\s+[A-Z][a-z]+/.test(before + after.split(/[(,.]/)[0]) ? "co-author" : "author";
    out.push({
      title, subtitle: null, authors: dopName ? [dopName] : [], publisher: pub ? pub[1].trim() : null,
      publishDate: date, isbn13: isbn, forthcoming: FORTHCOMING.test(text),
      catalog: /\b(catalogue|catalog|exhibition)\b/i.test(text), contributorRole: role, volume: volumeOf(title),
    });
  }
  return out;
}

/** "YYYY-MM-DD" | "YYYY-MM" | "YYYY" | null → a key that sorts by year, month, day ("2003-06-00"; undated last) */
export function sortDateOf(d) {
  if (!d) return "9999-99-99";
  const [y, m = "00", dd = "00"] = String(d).split("-");
  return `${y}-${m}-${dd}`;
}
export const yearOf = (d) => (d && /^\d{4}/.test(d) ? +String(d).slice(0, 4) : null);

// News radar: a story naming a cinematographer of the roster together with a book announcement
const BOOK_NEWS = /\b(new book|writing a book|working on a book|forthcoming book|upcoming book|next volume|book (?:is )?(?:out|coming)|publish(?:es|ing)? (?:a|his|her|their) (?:first |new )?book|photo ?book|monograph)\b/i;
/** Stories [{t, x, u, s, p}] → [{dop, title, url, source, publishedAt}] for roster entries named with a book signal */
export function bookRadar(stories, roster) {
  const out = [];
  for (const x of stories) {
    const text = `${x.t || ""} ${x.x || ""}`;
    if (!BOOK_NEWS.test(text)) continue;
    const tw = textWords(text);
    for (const d of roster) if (d.re.test(tw)) out.push({ dop: d.name, title: x.t, url: x.u, source: x.s || null, publishedAt: x.p || null });
  }
  return out;
}

// Internet Archive advancedsearch docs → raw books (texts only; the year is the date's year)
export function fromArchive(doc) {
  if (!doc || !doc.title) return null;
  const creators = [].concat(doc.creator || []).map(String);
  const subj = [].concat(doc.subject || []).map(String);
  const year = /\b(1[89]\d\d|20\d\d)\b/.exec(String(doc.date || doc.year || ""));
  return {
    title: String(Array.isArray(doc.title) ? doc.title[0] : doc.title).trim(), subtitle: null, authors: creators.map((c) => c.replace(/,\s*\d{4}-?(\d{4})?\.?$/, "").replace(/^([^,]+),\s*([^,]+)$/, "$2 $1").trim()).slice(0, 6),
    publisher: [].concat(doc.publisher || [])[0] || null, publishDate: year ? year[1] : null, preorder: false, isbn13: null, description: null, pageCount: null, coverUrl: null,
    categories: subj.slice(0, 12), links: [{ label: "Internet Archive", url: `https://archive.org/details/${encodeURIComponent(doc.identifier)}` }], sources: ["internet-archive"], hint: [],
  };
}
