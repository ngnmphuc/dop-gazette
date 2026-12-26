// Technique cards written by hand in a GitHub issue ("Add technique: <film>") → entries of data/techniques.json.
// Pure; used by scripts/technique-issue.mjs. The limits are those of tests/test-techniques.mjs. Tests: tests/test-technique-form.mjs.
import { norm } from "./util.mjs";
export const TOPICS = ["Lighting", "Exposure", "Negative", "Lens", "Color", "Format", "Camera", "Movement", "Texture", "Night", "Infrared", "In camera"];
const clean = (s) => String(s || "").replace(/[\u0000-\u0009\u000b-\u001f<>]/g, " ").replace(/[ \t]+/g, " ").trim();

/** Issue-form body: "### Label\n\nvalue" blocks */
export function fields(text) {
  const out = {};
  for (const b of String(text || "").replace(/\r/g, "").split(/^###\s+/m).slice(1)) {
    const nl = b.indexOf("\n"), v = nl < 0 ? "" : b.slice(nl + 1).trim();
    out[b.slice(0, nl < 0 ? undefined : nl).trim().toLowerCase()] = v === "_No response_" ? "" : v;
  }
  return out;
}
const link = (s) => { const m = /https:\/\/[^\s)\]]+/.exec(s); if (!m) return null; try { new URL(m[0]); } catch { return null; } return [clean(s.replace(m[0], "").replace(/[()[\]]/g, " ")).replace(/[\s:|–-]+$/, "") || new URL(m[0]).hostname.replace(/^www\./, ""), m[0]]; };

/** Blocks separated by an empty line: name / "Topics: …" / text / "Source: Name https://…" (one or more) */
export function parseTechniques(text) {
  const k = [], errors = [];
  for (const block of String(text || "").replace(/\r/g, "").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean)) {
    const L = block.split("\n").map(clean).filter(Boolean), n = L.shift(), tp = [], src = [], x = [];
    for (const l of L) {
      const m = /^(topics?|sources?)\s*:\s*(.+)$/i.exec(l);
      if (!m) x.push(l);
      else if (/^topic/i.test(m[1])) for (const t of m[2].split(/\s*,\s*/).filter(Boolean)) { const T = TOPICS.find((y) => y.toLowerCase() === t.toLowerCase()); if (T) { if (!tp.includes(T)) tp.push(T); } else errors.push(`"${n}": the topic "${t}" is not in the list`); }
      else { const s = link(m[2]); if (s) src.push(s); else errors.push(`"${n}": a source needs an https link`); }
    }
    const body = x.join(" ");
    if (n.length >= 50) errors.push(`"${n}": the name must be under 50 characters (${n.length})`);
    if (body.length <= 60 || body.length >= 300) errors.push(`"${n}": the text must be 61 to 299 characters (${body.length})`);
    if (!tp.length || tp.length > 3) errors.push(`"${n}": give 1 to 3 topics`);
    if (!src.length) errors.push(`"${n}": give at least one source`);
    k.push({ n, tp, x: body, src });
  }
  if (!k.length) errors.push("no technique was found in the form");
  return { k, errors };
}
/** One line each: "Interview | Title | Outlet | https://…" */
export function parseMore(text) {
  const out = [], errors = [];
  for (const l of String(text || "").split("\n").map(clean).filter(Boolean)) {
    const p = l.split(/\s*\|\s*/);
    if (p.length !== 4 || !p.every(Boolean) || !/^https:\/\/\S+$/.test(p[3])) errors.push(`"${l.slice(0, 80)}": write Kind | Title | Outlet | https link`);
    else out.push({ k: p[0], t: p[1], s: p[2], u: p[3] });
  }
  return { more: out, errors };
}

/** Adds the form to the data. A card that exists is never changed or removed. Returns {data, added, message} or {errors}. */
export function apply(data, watch, f) {
  const get = (re) => clean((Object.entries(f).find(([k]) => re.test(k)) || [])[1]);
  const raw = (re) => (Object.entries(f).find(([k]) => re.test(k)) || [])[1] || "";
  const t = get(/^film/), y = Number(get(/^year/)), name = get(/^cinematographer/), errors = [];
  if (!t || t.length > 120) errors.push("the film title is missing");
  if (!Number.isInteger(y) || y < 1901 || y > new Date().getUTCFullYear() + 2) errors.push("the year is not a year");
  const w = watch.find((x) => norm(x.name) === norm(name) || (x.hints || []).some((h) => norm(h.replace(/^[a-z]{2}(-[A-Za-z]{2})?:/, "")) === norm(name)));
  if (!w) errors.push(`"${name}" is not on the Watchlist: add the name there first`);
  const K = parseTechniques(raw(/^technique/)), M = parseMore(raw(/^watch|^more/));
  errors.push(...K.errors, ...M.errors);
  if (errors.length) return { errors };
  const films = data.films.map((x) => ({ ...x }));
  let film = films.find((x) => norm(x.t) === norm(t) && x.y === y);
  const fresh = K.k.filter((k, i) => !(film?.k || []).some((o) => norm(o.n) === norm(k.n)) && K.k.findIndex((o) => norm(o.n) === norm(k.n)) === i);
  if (!fresh.length) return { errors: ["every technique in the form is already on the page"] };
  if (film && film.dop !== w.name) return { errors: [`the page names ${film.dop} for ${film.t}`] };
  if (film) film.k = [...film.k, ...fresh];
  else { film = { t, y, dop: w.name, k: fresh }; const i = films.findIndex((x) => x.y < y); if (i < 0) films.push(film); else films.splice(i, 0, film); }
  const more = [...(film.more || []), ...M.more.filter((m) => !(film.more || []).some((o) => o.u === m.u))];
  if (more.length) film.more = more;
  return { data: { ...data, checked: new Date().toISOString().slice(0, 10), films }, added: fresh.length, film: film.t, total: film.k.length };
}
