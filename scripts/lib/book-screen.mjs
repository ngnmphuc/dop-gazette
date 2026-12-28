// A last reading of the books the site found itself, by Gemini (lite), 28 Dec 2026. The word rules let through what
// uses the right words for another subject, and miss one work listed under two titles. Asked once per book; the answer
// is kept in data/books-state.json (state.screen). It can only take a found book out or join two cards: it never adds a
// book, never writes a title, an ISBN or a date, and never touches the owner's collection, the Essential Canon or the
// curated supplement. No key, no quota or a strange answer: the books stay as the word rules left them.
import { callGeminiJSON, hasGeminiKey } from "./gemini.mjs";
import { norm } from "./util.mjs";
import { surname, fullKey, volKey } from "./book-utils.mjs";

const REASONS = ["not_film_or_visual_craft", "narrow_academic_study", "script_or_novel", "merchandise_or_not_a_book", "same_name_other_person"];
const SCHEMA = { type: "OBJECT", properties: { items: { type: "ARRAY", items: { type: "OBJECT", properties: { n: { type: "INTEGER" }, keep: { type: "BOOLEAN" }, reason: { type: "STRING", enum: ["ok", ...REASONS] }, sameAs: { type: "INTEGER", nullable: true } }, required: ["n", "keep", "reason"] } } }, required: ["items"] };
const SYSTEM = [
  "You keep the shelves of a library for cinematographers. For each numbered book decide whether it belongs.",
  "KEEP: cinematography, lighting, lenses, composition, color, visual storytelling, storyboarding; directing, editing, production, screenwriting craft; film history, theory and criticism of general use; interviews with and monographs on film-makers; photobooks and memoirs by cinematographers.",
  "DROP, with the reason: a subject outside film and the visual craft; a narrow academic study (one country's politics, one social theme); the script or novel of one film; merchandise; a book by another person who only shares a cinematographer's name.",
  "When you are not certain, keep the book. sameAs: the number of another book in the list that is the same work (another edition, a signed copy, another spelling of the title), else null. Volumes of a set and different books of one author are not the same work.",
].join("\n");
const keyOf = (b) => fullKey(b.title) + "|" + surname((b.authors || [])[0] || "");
const words = (t) => new Set(norm(t || "").replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 2 && !/^(?:the|and|for|with|edition)$/.test(w)));
/** Two cards the model calls one work must also look like it: an author in common, half the title, the same volume */
export function plausibleSame(a, b) {
  const A = (a.authors || []).map(surname), B = (b.authors || []).map(surname), x = words(a.title), y = words(b.title), both = [...x].filter((w) => y.has(w)).length;
  return A.some((s) => s && B.includes(s)) && volKey(a.title) === volKey(b.title) && both / Math.max(1, Math.min(x.size, y.size)) >= 0.5;
}
/** → { drop: Map(book → reason), same: [[book, the book it repeats]], asked } */
export async function screenBooks(books, state, { geminiFn = callGeminiJSON, fixed = () => false, max = 6, size = 40, now = Date.now(), log = console.log } = {}) {
  const S = (state.screen = state.screen || {}), drop = new Map(), same = [];
  let asked = 0;
  if (geminiFn !== callGeminiJSON || hasGeminiKey()) {
    const todo = books.filter((b) => !fixed(b) && !S[keyOf(b)]);
    for (let i = 0; i < todo.length && asked < max; i += size) {
      const part = todo.slice(i, i + size);
      asked++;
      const r = await geminiFn({ tier: "lite", temperature: 0, maxOutputTokens: 4096, systemInstruction: SYSTEM, responseSchema: SCHEMA,
        prompt: "Books:\n" + part.map((b, n) => JSON.stringify({ n, title: b.title, subtitle: b.subtitle || undefined, authors: (b.authors || []).slice(0, 3), publisher: b.publisher || undefined, year: b.publishYear || undefined, about: String(b.description || "").slice(0, 220) || undefined, byCinematographer: (b.matchedDops || [])[0] })).join("\n") });
      if (!r || !r.ok || !Array.isArray(r.data?.items)) { log(`  Gemini screen: stopped (${r?.reason || "no answer"}); the word rules stand`); break; }
      const rows = r.data.items.filter((x) => part[x.n]), out = rows.filter((x) => x.keep === false && REASONS.includes(x.reason));
      // the list has been through the word rules: a judge that throws out over a third of it has misread the task
      if (out.length > part.length / 3) { log(`  Gemini screen: ${out.length} of ${part.length} refused in one batch, not believed`); continue; }
      for (const x of rows) {
        const b = part[x.n], o = Number.isInteger(x.sameAs) && x.sameAs !== x.n ? part[x.sameAs] : null;
        S[keyOf(b)] = { k: out.includes(x) ? 0 : 1, ...(out.includes(x) ? { why: x.reason } : {}), ...(o && plausibleSame(b, o) ? { same: keyOf(o) } : {}), at: new Date(now).toISOString().slice(0, 10) };
      }
    }
  }
  const byKey = new Map(books.map((b) => [keyOf(b), b])), gone = new Set();
  for (const b of books) {
    const v = S[keyOf(b)]; if (!v || fixed(b)) continue;
    if (v.k === 0) { drop.set(b, v.why); gone.add(b); continue; }
    const o = v.same && byKey.get(v.same);
    if (o && o !== b && !gone.has(o)) { same.push([b, o]); gone.add(b); }
  }
  return { drop, same, asked };
}
