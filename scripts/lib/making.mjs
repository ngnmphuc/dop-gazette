// Videos on how a known film was shot (25 Dec 2026): studios title them by the film alone ("Primetime | Production
// Diary | Behind the Scenes | A24"), without the cinematographer's name. Films are those of the season with a known
// cinematographer and those of data/techniques.json. Pure functions, tested by tests/test-making.mjs.
import { titleContext } from "../../js/wordfilm.js";
import { excludedPromo } from "../../js/cinegate.js";
import { norm } from "./util.mjs";

const MAKING = /behind[- ]the[- ](?:scenes|camera|lens|shot)|\bbts\b|production diar(?:y|ies)|\bmaking of\b|\bhow (?:they|he|she|we|it was|[‘'“"]).*\b(?:shot|filmed|made|lit)\b|\bcinematograph\w*|director of photography|\bshot on (?:film|imax|\d\dmm|vistavision)|\bshooting (?:on|in|with)\b|\b(?:lighting|camera|imax|vistavision|65mm|35mm|16mm) (?:breakdown|test|featurette|look)/i;
const OUT = /\bgag reel|\bcast\b|\bon set with\b|[“\"][^”\"]+ (?:&|and) [^”\"]+[”\"]|\((?:19|20)\d\d\) 4k|\bsword|\bfight|\btraining\b|\bbloopers?\b|red carpet|\bpremiere\b|\breact(?:s|ion|ing)?\b|\bofficial (?:trailer|teaser|clip)\b|\btrailer\b|\bteaser\b|\bfan ?made\b|\bfull movie\b|#shorts?\b|\bsoundtrack\b|\bscore\b|\bcostumes?\b|\bmake-?up\b|\bstunts?\b|\bcast (?:plays|interview)|\bending explained\b|\breview\b|\bseason \d|\bepisode \d/i;
const plain = (s) => " " + norm(String(s || "")).replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";

/** Does a title speak of how a film was shot, and not of its cast? A studio's "Featurette" alone does not. */
export const isMaking = (t) => { t = String(t || ""); return t.length > 7 && t.length <= 200 && !excludedPromo(t) && MAKING.test(t) && !OUT.test(t); };

/** films: [{ t, y?, dop: [names] }] → [{ t, dop, k }] with the same film once and its cinematographers together */
export function makingFilms(...lists) {
  const by = new Map();
  for (const f of lists.flat()) {
    const k = plain(f && f.t).trim(), dop = [].concat((f && f.dop) || []).filter(Boolean);
    if (k.length < 3 || !dop.length) continue;
    const e = by.get(k) || by.set(k, { t: f.t, k, dop: [] }).get(k);
    for (const n of dop) if (!e.dop.includes(n)) e.dop.push(n);
  }
  return [...by.values()].sort((a, b) => b.k.length - a.k.length);
}
/** The film a video is the making of, or null. A one-word title is an ordinary word too ("Dune", "Nope", "Digger"):
 *  it has to be a part of the headline of its own or stand in quotation marks. */
export function makingOf(title, films) {
  const t = String(title || "");
  if (!isMaking(t)) return null;
  const h = plain(t), parts = t.split(/\s*[|–—:•]\s*|\s+-\s+|[“”"‘]|(?<=\w)’(?!\w)|(?<!\w)'|'(?!\w)|\s*[([\])]\s*/).map((s) => plain(s).trim());
  for (const f of films || []) {
    if (!h.includes(" " + f.k + " ") || !titleContext(t, f.t, f.dop)) continue;
    if (f.k.includes(" ") ? f.k.length > 6 || parts.includes(f.k) : parts.some((p) => p === f.k || p === "the making of " + f.k || p === "making of " + f.k || p === "behind the scenes of " + f.k)) return { t: f.t, dop: f.dop };
  }
  return null;
}
