// How often the facts of a film are read again (24 Dec 2026, the owner's rule): a film in cinemas every other day, for its
// box office; a film out of cinemas with everything known is left alone; one with something missing is asked for again
// until it is complete, less often as it gets older.
const DAY = 864e5;
const theatrical = (c) => [c.wts && c.wts.th, c.rel, ...((c.rels || []).map((r) => r.d))].map((d) => Date.parse(d || "")).filter(Number.isFinite);
/** In cinemas: from a week before a theatrical (or first) date to 120 days after the last one, unless it is streaming */
export function inCinemas(c, now = new Date()) {
  const t = now.getTime(), D = theatrical(c);
  if (!D.length) return false;
  const svod = Date.parse(c.wts && c.wts.svod || "");
  if (Number.isFinite(svod) && svod < t) return false;
  return D.some((d) => t > d - 7 * DAY && t < d + 120 * DAY);
}
/** Everything the cards show, apart from camera and lenses (they have their own schedule) */
export function complete(c) {
  return !!((c.dop || []).length && (c.dir || []).length && (c.g || []).length && c.img && c.im && c.ir && c.rt && (c.gro || c.groW));
}
/** Days between two readings of the film's article and Wikidata item; Infinity: not read again */
export function refreshDays(c, now = new Date()) {
  if (inCinemas(c, now)) return 2;
  if (complete(c)) return Infinity;
  const D = theatrical(c), first = D.length ? Math.min(...D) : NaN, age = Number.isFinite(first) ? (now.getTime() - first) / DAY : 0;
  if (!(c.dop || []).length || !c.img) return age > 730 ? 30 : 3;
  return age > 730 ? 60 : age > 365 ? 20 : 7;
}
