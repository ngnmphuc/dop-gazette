// Wikidata for cinematographers (12 Dec 2026): resolving a roster name to its Wikidata item (only a person whose
// occupation is cinematographer, Q222344), and the SPARQL texts the Books and DoP-profile pipelines send. Pure:
// the caller does the HTTP (query.wikidata.org/sparql, a polite User-Agent) and passes the JSON back.
export const SPARQL = "https://query.wikidata.org/sparql";
export const CINEMATOGRAPHER = "Q222344";
const lit = (s) => '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';

/** Names → one query returning ?name ?p (item) ?imdb (P345) for people whose occupation is cinematographer */
export function resolveQuery(names) {
  return `SELECT ?name ?p ?imdb WHERE {
  VALUES ?name { ${names.map((n) => lit(n) + "@en").join(" ")} }
  { ?p rdfs:label ?name } UNION { ?p skos:altLabel ?name }
  ?p wdt:P106 wd:${CINEMATOGRAPHER} .
  OPTIONAL { ?p wdt:P345 ?imdb }
}`;
}
/** SPARQL JSON → {name: [{q, imdb}]} (several items for one name: ambiguous, the caller skips it) */
export function resolveRows(json) {
  const out = {};
  for (const b of (json && json.results && json.results.bindings) || []) {
    const name = b.name && b.name.value, q = b.p && b.p.value.split("/").pop();
    if (!name || !/^Q\d+$/.test(q || "")) continue;
    const L = (out[name] = out[name] || []);
    const imdb = b.imdb && /^nm\d+$/.test(b.imdb.value) ? b.imdb.value : null;
    const have = L.find((x) => x.q === q);
    if (have) { if (!have.imdb && imdb) have.imdb = imdb; } else L.push({ q, imdb });
  }
  return out;
}

// Books by (P50 author, P98 editor) or about (P921 main subject) the people; written works, books, editions,
// exhibition catalogues. The works of the people are found first (a sub-query) and their types checked here in
// worksRows: a VALUES list of types in the main pattern let the query service start from every book on Wikidata, and
// every query timed out (Update Books, 11 Dec 2026: 9 of 9 failed, 18 minutes lost)
export const BOOK_TYPES = new Set(["Q571", "Q47461344", "Q7725634", "Q3331189", "Q1279564", "Q26805001", "Q8063"]);
// One relation per query, the same plain shape as the DoP-profile queries that run fine (a UNION of the three, with
// or without a sub-query, timed out on every run: 11 Dec 2026)
export const WORK_RELS = { author: "P50", editor: "P98", subject: "P921" };
export function worksQuery(qids, rel = "author") {
  return `SELECT ?dop ?work ?workLabel ?type ?date ?prec ?isbn13 ?publisherLabel WHERE {
  VALUES ?dop { ${qids.map((q) => "wd:" + q).join(" ")} }
  ?work wdt:${WORK_RELS[rel]} ?dop .
  OPTIONAL { ?work wdt:P31 ?type }
  OPTIONAL { ?work wdt:P577 ?date . OPTIONAL { ?work p:P577/psv:P577/wikibase:timePrecision ?prec } }
  OPTIONAL { ?work wdt:P212 ?isbn13 }
  OPTIONAL { ?work wdt:P123 ?publisher }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,it,fr,es,de" . }
}`;
}
/** SPARQL JSON → [{q, work, title, rel, date, isbn13, publisher}] (one row per work and person, first values kept) */
export function worksRows(json, rel = "author") {
  const seen = new Map();
  for (const b of (json && json.results && json.results.bindings) || []) {
    const q = b.dop && b.dop.value.split("/").pop(), work = b.work && b.work.value.split("/").pop();
    const title = b.workLabel && b.workLabel.value, type = b.type && b.type.value.split("/").pop();
    if (!q || !work || !title || /^Q\d+$/.test(title)) continue; // no label in any of the languages
    if (!BOOK_TYPES.has(type)) continue; // films, articles, paintings… about the person
    const k = q + "|" + work;
    const row = seen.get(k) || { q, work, title, rel: rel, date: null, isbn13: null, publisher: null };
    // the date only to its stated precision (9 year, 10 month, 11 day): "2002-01-01" with year precision is "2002"
    if (!row.date && b.date) { const d = String(b.date.value).replace(/^\+/, ""), pr = +(b.prec && b.prec.value) || 9; row.date = pr >= 11 ? d.slice(0, 10) : pr === 10 ? d.slice(0, 7) : d.slice(0, 4); }
    if (!row.isbn13 && b.isbn13) row.isbn13 = b.isbn13.value;
    if (!row.publisher && b.publisherLabel && !/^Q\d+$/.test(b.publisherLabel.value)) row.publisher = b.publisherLabel.value;
    if (rel === "author") row.rel = "author";
    seen.set(k, row);
  }
  return [...seen.values()];
}
