// Checks a freshly built data/festivals.json against the previous one before it is written. Wikipedia pages change
// layout now and then; a parser that suddenly finds nothing must not wipe good line-ups.
// - shape: festivals and upcoming are arrays; each edition has id, year, films (array), cats (array or absent);
// - per edition: an edition that disappears (page not read) or loses most of its films or nominees in the same
//   year is replaced by its previous version;
// - whole file: far fewer editions or films than before means the parse went wrong: the previous file is kept.
// Returns { data, warnings, keptAll }.
const count = (e) => (e.cats || []).reduce((s, c) => s + ((c && c.n) || []).length, 0);

export function shapeErrors(d) {
  const errs = [];
  if (!d || typeof d !== "object") return ["not an object"];
  if (!Array.isArray(d.festivals)) errs.push("festivals is not a list");
  if (!Array.isArray(d.upcoming)) errs.push("upcoming is not a list");
  if (d.announced !== undefined && !Array.isArray(d.announced)) errs.push("announced is not a list");
  for (const e of d.announced || []) {
    if (!e || typeof e.id !== "string" || !e.id || typeof e.year !== "number") { errs.push("an announced edition has no id or year"); continue; }
    if (!Array.isArray(e.cine) || !Array.isArray(e.cats)) errs.push(e.id + ": announced edition needs cine and cats lists");
  }
  for (const e of d.festivals || []) {
    if (!e || typeof e.id !== "string" || !e.id) { errs.push("an edition has no id"); continue; }
    if (typeof e.year !== "number") errs.push(e.id + ": year is not a number");
    if (!Array.isArray(e.films)) errs.push(e.id + ": films is not a list");
    if (e.cats !== undefined && !Array.isArray(e.cats)) errs.push(e.id + ": cats is not a list");
    for (const c of Array.isArray(e.cats) ? e.cats : []) if (!c || typeof c.a !== "string" || !Array.isArray(c.n)) { errs.push(e.id + ": a category is malformed"); break; }
  }
  return errs;
}

export function validateFestivals(next, prev, { missingIds = [] } = {}) {
  const warnings = [];
  const errs = shapeErrors(next);
  if (errs.length) {
    if (prev && !shapeErrors(prev).length) return { data: { ...prev, warnings: ["New data rejected (" + errs.slice(0, 3).join("; ") + "): the previous line-ups are kept."] }, warnings: ["Festivals: new data rejected (" + errs.slice(0, 3).join("; ") + "), previous file kept"], keptAll: true };
    throw new Error("festivals data malformed: " + errs.join("; "));
  }
  if (!prev || shapeErrors(prev).length) return { data: next, warnings, keptAll: false };

  // Whole-file drops
  const films = (d) => d.festivals.reduce((s, e) => s + e.films.length, 0);
  const nE = next.festivals.length, pE = prev.festivals.length, nF = films(next), pF = films(prev);
  if (pE >= 4 && nE < pE * 0.75) return keep(`editions fell from ${pE} to ${nE}`);
  if (pF >= 30 && nF < pF * 0.6) return keep(`films fell from ${pF} to ${nF}`);
  function keep(why) {
    const w = "Festivals: " + why + " — previous file kept (Wikipedia layout change or fetch errors?)";
    return { data: { ...prev, upcoming: next.upcoming.length ? next.upcoming : prev.upcoming, announced: Array.isArray(next.announced) ? next.announced : (prev.announced || []), warnings: [w] }, warnings: [w], keptAll: true };
  }

  // Per edition
  const out = next.festivals.slice();
  for (const p of prev.festivals) {
    const i = out.findIndex((e) => e.id === p.id);
    if (i < 0) {
      // The festival is still configured but no edition was read this time: keep the last good one
      if (missingIds.includes(p.id) && p.films.length >= 3) { out.push(p); warnings.push(`Festivals: ${p.id} not read this time, kept ${p.edition || p.year}`); }
      continue;
    }
    const e = out[i];
    if (e.year !== p.year) continue; // a newer edition replaced it
    const lostFilms = p.films.length >= 3 && e.films.length < p.films.length * 0.5;
    const lostCats = count(p) >= 10 && count(e) < count(p) * 0.5;
    if (lostFilms || lostCats) {
      out[i] = p;
      warnings.push(`Festivals: ${p.edition || p.id} lost ${lostFilms ? `films (${p.films.length} → ${e.films.length})` : `nominees (${count(p)} → ${count(e)})`}, kept the previous version`);
    }
  }
  const upcoming = next.upcoming.length || !prev.upcoming.length ? next.upcoming : (warnings.push("Festivals: upcoming list came back empty, kept the previous one"), prev.upcoming);
  const announced = Array.isArray(next.announced) ? next.announced : (prev.announced || []);
  return { data: { ...next, festivals: out, announced, upcoming, warnings: warnings.length ? warnings : undefined }, warnings, keptAll: false };
}
