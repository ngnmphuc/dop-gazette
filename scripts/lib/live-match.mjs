// Finds award winners in a web page (an official results page or a press "winners list") by matching it against
// the nominees the site already knows for each category. Built to be wrong as rarely as possible: a winner is
// recorded only when exactly one known nominee of the category is marked as the winner, or is the only nominee
// named under the category heading (a winners-only page). A page that lists nominees without winners (before or
// during a ceremony) gives nothing.
import { decodeEntities } from "./util.mjs";

const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
// Lower case, no accents, no quotes or punctuation except apostrophes inside words and & + -
const clean = (s) => fold(s).replace(/[’‘`´]/g, "'").replace(/(^|[^\p{L}])'|'(?![\p{L}])/gu, "$1 ").replace(/[^\p{L}\p{N}'&+-]+/gu, " ").replace(/\s+/g, " ").trim();

// HTML to lines of text, one block element per line
export function pageLines(html) {
  let s = String(html || "")
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|td|th|dt|dd|section|article|header|footer|figcaption|blockquote|ul|ol|table|span class="?winner)[^>]*>/gi, "\n")
    .replace(/<(p|div|li|h[1-6]|tr|dt|dd|section|article)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  return s.split(/\n+/).map((l) => clean(l)).filter((l) => l.length > 1);
}

const WIN = /(^| )(winner|winners|won|wins|win|gagnant|gagnante|laureat|laureate|ganador|ganadora|vencedor|vencedora|vincitore|vincitrice|gewinner|gewinnerin|preistrager|preistragerin|zwyciezca|nagroda dla)( |$)|★|🏆|✓|\(w\)/;
const STOP_PREFIX = /^(the |best |outstanding |achievement in |award for |prize for |prix (de la |du |de l'|d')?|premio (al |a la |a )?|premio |preis fur (die |den |das )?|golden |silver |special jury |the award for )/;

// Ways a category can be written. Wikipedia says "Best Actor", the Academy "Actor in a Leading Role", BAFTA
// "Leading Actor"; "Best Director" is "Directing", "Best Original Screenplay" "Writing (Original Screenplay)"…
const SYN = [
  [/^(best )?(lead(ing)? )?actor( in a leading role)?$/, ["best actor", "actor in a leading role", "leading actor", "lead actor", "best leading actor", "best actor in a leading role", "best performance by an actor"]],
  [/^(best )?(lead(ing)? )?actress( in a leading role)?$/, ["best actress", "actress in a leading role", "leading actress", "lead actress", "best leading actress", "best actress in a leading role"]],
  [/^(best )?(supporting actor|actor in a supporting role)$/, ["best supporting actor", "supporting actor", "actor in a supporting role", "best actor in a supporting role"]],
  [/^(best )?(supporting actress|actress in a supporting role)$/, ["best supporting actress", "supporting actress", "actress in a supporting role", "best actress in a supporting role"]],
  [/^(best )?(director|directing|direction)$/, ["best director", "directing", "director", "best direction"]],
  [/^(best )?(cinematography|photography)$/, ["best cinematography", "cinematography", "best photography"]],
  [/^(best )?(picture|film|motion picture)$/, ["best picture", "best film", "best motion picture"]],
  [/^(best )?original screenplay$/, ["best original screenplay", "original screenplay", "writing original screenplay"]],
  [/^(best )?adapted screenplay$/, ["best adapted screenplay", "adapted screenplay", "writing adapted screenplay"]],
  [/^(best )?(film )?editing$/, ["best editing", "film editing", "best film editing", "editing"]],
  [/^(best )?production design$/, ["best production design", "production design"]],
  [/^(best )?costume design$/, ["best costume design", "costume design"]],
  [/^(best )?original score$/, ["best original score", "original score", "music original score"]],
  [/^(best )?original song$/, ["best original song", "original song", "music original song"]],
  [/^(best )?visual effects$/, ["best visual effects", "visual effects", "special visual effects"]],
  [/^(best )?(sound|best sound)$/, ["best sound", "sound"]],
  [/^(best )?makeup and hairstyling$/, ["best makeup and hairstyling", "makeup and hairstyling", "make up hair"]],
  [/^(best )?casting$/, ["best casting", "casting"]],
];
function catKeys(name) {
  const full = clean(name);
  let core = full;
  for (let i = 0; i < 3; i++) core = core.replace(STOP_PREFIX, "");
  const keys = new Set([full]);
  if (core && core !== full && (core.split(" ").length >= 2 || core.length >= 7)) keys.add(core);
  for (const [re, alt] of SYN) if (re.test(full) || re.test(core)) alt.forEach((a) => keys.add(a));
  return [...keys].filter((k) => k.length >= 4);
}
// Ways a nominee can be written: the film title, and the first person named (acting and craft categories)
function nomKeys(n) {
  const keys = [];
  const t = clean(n.t).replace(/^the /, "");
  if (t.length >= 3) keys.push(t);
  const who = String(n.who || "").split(/,| and | & | – | — | for |\(/)[0];
  const w = clean(who);
  if (w.length >= 5 && w.split(" ").length >= 2) keys.push(w);
  return keys;
}
const has = (line, key) => new RegExp("(^| )" + key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "( |$)").test(line);

// cats: [{ a: "Best Cinematography", n: [{ t, who }] }]. Returns { "<category>": { t, who, how } }
export function findWinners(lines, cats) {
  const K = cats.map((c) => ({ c, keys: catKeys(c.a), noms: c.n.map((n) => ({ n, keys: nomKeys(n) })).filter((x) => x.keys.length) }));
  // Heading lines: short lines naming a category (a line naming two categories is not a heading of either)
  const headOf = lines.map((l) => {
    if (l.length > 90) return -1;
    // a one-word name ("cinematography", "directing") only counts on a line of its own
    const hits = K.map((k, i) => (k.keys.some((key) => has(l, key) && (key.includes(" ") || l.length <= key.length + 12)) ? i : -1)).filter((i) => i >= 0);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) {
      // the longest exact name wins ("best documentary director" over "best director")
      const exact = hits.filter((i) => has(l, K[i].keys[0]));
      if (exact.length === 1) return exact[0];
      const best = hits.sort((a, b) => K[b].keys[0].length - K[a].keys[0].length);
      return K[best[0]].keys[0].length > K[best[1]].keys[0].length && l.includes(K[best[0]].keys[0]) ? best[0] : -1;
    }
    return -1;
  });
  const out = {};
  const votes = {};
  for (let i = 0; i < lines.length; i++) {
    const ci = headOf[i];
    if (ci < 0) continue;
    const k = K[ci];
    // The segment: until the next heading, at most 40 lines; the heading line itself may hold the answer
    const seg = [];
    for (let j = i; j < Math.min(lines.length, i + 40); j++) { if (j > i && headOf[j] >= 0) break; seg.push(lines[j]); }
    const found = new Map(), marked = new Map();
    seg.forEach((l, idx) => {
      for (const x of k.noms) {
        if (!x.keys.some((key) => has(l, key))) continue;
        found.set(x.n, (found.get(x.n) || 0) + 1);
        const prev = idx > 0 ? seg[idx - 1] : "", next = seg[idx + 1] || "";
        // "Winner: X", "X (winner)", "★ X", or a "WINNER" label alone on the line before / after
        if (WIN.test(l) || /^(winner|gagnant|ganador|vincitore|gewinner)s?:?$/.test(prev) || /^(winner|gagnant|ganador|vincitore|gewinner):?$/.test(next)) marked.set(x.n, 1);
      }
    });
    let w = null, how = "";
    if (marked.size === 1) { w = [...marked.keys()][0]; how = "marked"; }
    else if (marked.size === 0 && found.size === 1 && seg.length <= 8) { w = [...found.keys()][0]; how = "only nominee named"; }
    if (!w) continue;
    const v = (votes[k.c.a] ||= new Map());
    v.set(w, (v.get(w) || 0) + 1);
    out[k.c.a] = { t: w.t, who: w.who || "", how };
  }
  // A category whose sections on the page point to different nominees is dropped
  for (const [a, v] of Object.entries(votes)) if (v.size > 1) delete out[a];
  return out;
}
