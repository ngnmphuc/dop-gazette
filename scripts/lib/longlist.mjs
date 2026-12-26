// Reads an awards longlist from the press: categories and their films out of an article, and what two or more outlets
// agree on. Pure (no network), used by scripts/award-longlist.mjs. Tests: tests/test-longlist.mjs.
import { decodeEntities, fold } from "./util.mjs";

// BAFTA Film Awards categories. people: the entry is "Name, Film". The Cinematography list is the one that must be there.
export const BAFTA = [
  { name: "Cinematography", camera: true },
  { name: "Best Film" },
  { name: "Outstanding British Film" },
  { name: "Outstanding Debut by a British Writer, Director or Producer", re: /^outstanding (british )?debut/ },
  { name: "Children’s & Family Film", re: /^(best )?childrens? and family film/ },
  { name: "Film Not in the English Language", re: /^film not in (the )?english language/ },
  { name: "Documentary" },
  { name: "Animated Film" },
  { name: "Director", people: true },
  { name: "Original Screenplay" },
  { name: "Adapted Screenplay" },
  { name: "Leading Actress", people: true },
  { name: "Leading Actor", people: true },
  { name: "Supporting Actress", people: true },
  { name: "Supporting Actor", people: true },
  { name: "Casting" },
  { name: "Costume Design" },
  { name: "Editing" },
  { name: "Make Up & Hair", re: /^make ?up and hair/ },
  { name: "Original Score" },
  { name: "Production Design" },
  { name: "Special Visual Effects", re: /^(special )?visual effects/ },
  { name: "Sound" },
  { name: "British Short Animation" },
  { name: "British Short Film" },
];
const MIN = 5, MAX = 20;
export const key = (s) => fold(decodeEntities(s)).toLowerCase().replace(/&/g, " and ").replace(/[‘’'`´]/g, "").replace(/[^\p{L}\p{N}+]+/gu, " ").trim();

/** The visible lines of a page. Emphasis inside a line does not break it; blocks, line breaks and bullets do. */
export function linesOf(html) {
  return decodeEntities(String(html || "").replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, "\n")
    .replace(/\s+/g, " ")
    .replace(/<\/?(?:br|p|div|li|ul|ol|h[1-6]|hr|tr|td|table|section|article|figure|blockquote)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, ""))
    .split(/\n|\s[•·]\s|^[•·]\s?/m).map((l) => l.replace(/\s+/g, " ").replace(/^[•·*–-]\s*/, "").trim()).filter(Boolean);
}
const headingOf = (line, cats) => {
  if (line.length > 70) return null;
  const k = key(line.replace(/\(\d+\)|:$/g, " ")).replace(/ longlist$/, "");
  return cats.find((c) => (c.re ? c.re.test(k) && k.split(" ").length <= 9 : k === key(c.name) || k === "best " + key(c.name))) || null;
};
// How a list is chosen ("Ten films will advance…") stands between the heading and the films
const RULE = /\b(?:will advance|longlist|voting|voted?|votes|submitted|eligible|jury|nominations|members|chapter|advertisement|read more|related)\b/i;
const strip = (s) => s.replace(/^["“”‘’'\s]+|["“”‘’'\s,]+$/g, "").trim();

function entry(line, people) {
  if (!people) return { film: strip(line) };
  const q = /[“"]([^”"]+)[”"]/.exec(line);
  if (q) return { film: strip(q[1]), who: strip(line.replace(q[0], "").replace(/\s*[-–—,(]+\s*\)?\s*$|^\s*[-–—,]+\s*/g, "")) };
  const m = /^([^,–—]+)(?:,| [–—-])\s+(.+)$/.exec(line);
  return m ? { film: strip(m[2]), who: strip(m[1]) } : null;
}

/** {category name: [{film, who?}]} of one article. A list that is too short, too long or unclear is left out. */
export function parseLonglist(html, cats = BAFTA) {
  const L = linesOf(html), out = {};
  for (let i = 0; i < L.length; i++) {
    const c = headingOf(L[i], cats); if (!c) continue;
    const list = [];
    let j = i + 1;
    for (; j < L.length && !headingOf(L[j], cats); j++) {
      if (RULE.test(L[j])) { if (list.length) break; continue; }
      if (L[j].length > 110 || /[.!?]$/.test(L[j]) && L[j].split(" ").length > 9) break;
      const e = entry(L[j], c.people);
      if (!e || !e.film) { if (list.length) break; continue; }
      if (!list.some((x) => key(x.film + " " + (x.who || "")) === key(e.film + " " + (e.who || "")))) list.push(e);
    }
    if (list.length >= MIN && list.length <= MAX && !out[c.name]) out[c.name] = list;
    i = j - 1;
  }
  return out;
}

const sig = (list) => list.map((e) => key(e.film) + "|" + key(e.who || "")).sort().join("\n");
/**
 * pages: [{site, url, lists}]. A category is kept when two different sites give exactly the same films (and people).
 * Returns {categories: [{name, camera?, nominees}], split: {category: [{site, only}]}, single: [category]}
 */
export function agree(pages, cats = BAFTA) {
  const categories = [], split = {}, single = [];
  for (const c of cats) {
    const have = pages.filter((p) => p.lists[c.name]);
    if (!have.length) continue;
    const by = new Map();
    for (const p of have) { const k = sig(p.lists[c.name]); by.set(k, [...(by.get(k) || []), p]); }
    const best = [...by.values()].map((v) => ({ v, n: new Set(v.map((p) => p.site)).size })).sort((a, b) => b.n - a.n);
    // two pairs that contradict each other settle nothing
    if (best[0].n >= 2 && !(best[1] && best[1].n === best[0].n)) categories.push({ name: c.name, ...(c.camera ? { camera: true } : {}), nominees: best[0].v[0].lists[c.name], sites: [...new Set(best[0].v.map((p) => p.site))] });
    else if (new Set(have.map((p) => p.site)).size < 2) single.push(c.name);
    else split[c.name] = have.map((p) => ({ site: p.site, only: p.lists[c.name].filter((e) => have.some((o) => o !== p && !o.lists[c.name].some((x) => key(x.film) === key(e.film)))).map((e) => e.film) }));
  }
  // A person's film must be on one of the film lists as well: otherwise the line was cut in the wrong place
  const films = new Set(categories.filter((c) => !cats.find((x) => x.name === c.name).people).flatMap((c) => c.nominees.map((n) => key(n.film))));
  return { categories: categories.filter((c) => !cats.find((x) => x.name === c.name).people || c.nominees.every((n) => films.has(key(n.film)))), split, single };
}

const bare = (t) => String(t || "").replace(/\s*\((?:\d{4} )?(?:film|movie)\)$/i, "");
/** Cinematographer by film title, from what the site already knows; a title that fits two films gives none. */
export function creditsIndex(filmInfo = {}, announcements = [], year) {
  const m = new Map();
  const put = (t, who) => { const k = key(t); if (!k || !who) return; if (!m.has(k)) m.set(k, who); else if (key(m.get(k)) !== key(who)) m.set(k, ""); };
  for (const [page, f] of Object.entries(filmInfo)) {
    const y = +String(f.rel || "").slice(0, 4) || +(/\((\d{4}) film\)/.exec(page) || [])[1] || 0;
    if (y >= year - 2 && y <= year && (f.dop || []).length) put(bare(page), f.dop.join(", "));
  }
  const verified = new Map();
  for (const a of announcements) if (Math.abs(a.year - year) < 1) for (const c of a.categories || []) if (c.camera) for (const n of c.nominees || []) if (n.film && n.cinematographer) verified.set(key(n.film), n.cinematographer);
  return (title) => verified.get(key(title)) || m.get(key(title)) || "";
}
