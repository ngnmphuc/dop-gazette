// A file offered before a film can be watched at home is not shown when it was reported as malware
// (config/unsafe-files.json), or when nothing but one common word ties it to the film ("Artificial"): one tracker, a
// one-word title. It only ever takes a listing away. Tests: tests/test-unsafe-files.mjs.
import { norm } from "./util.mjs";
export function unsafeFile(film, list, today) {
  if (!film?.tor?.ok) return "";
  const home = [film.pvod, film.vod?.date, film.disc?.date].filter(Boolean).sort()[0] || "";
  if (home && home <= today) return "";
  const r = (list || []).find((x) => (x.imdb && film.imdb ? x.imdb === film.imdb : norm(x.t) === norm(film.t) && Math.abs((x.y || 0) - (film.y || 0)) <= 1));
  if (r) return "reported as malware";
  return norm(film.t).split(" ").length === 1 && (film.tor.src || []).length < 2 ? "one-word title, one source, before the home release" : "";
}
export const NO_FILE = { ok: false, best: "", tier: "", seeds: 0, src: [], leak: false };
