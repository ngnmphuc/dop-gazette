// Awards alerts (6 Dec 2026), for every festival and awards body the site follows (config/festivals.json), every year:
// when nominations, shortlists, longlists, a competition line-up or the winners are announced, the stories reporting
// them go to the top of Home (Trending now) and readers who asked get a browser notification.
// Nothing is tied to one season: a story counts when its headline names the body and the announcement ("Golden Globe
// nominations: full list", "BAFTA winners", "ASC unveils nominees"), is not a prediction, and is recent. Winners
// count only around the body's ceremony or closing day when festivals.json knows it (editions and upcoming dates,
// renewed every year by scripts/festivals.mjs); data/award-season.json may add dated announcements (optional).

const DAY = 864e5;
export const RECENT_H = 72; // an announcement stays at the top of Home for three days after its first story
// Names the press uses (the fallback is built from the name and short name)
const ALIAS = {
  "golden-globes": /\bgolden globes?\b/i,
  oscars: /\boscars?\b|\bacademy awards?\b/i,
  bafta: /\bBAFTAs?\b(?! TV| Television| Games| Children| Cymru| Scotland)/i,
  "bafta-tv": /\bBAFTA (?:TV|Television)\b(?! Craft)/i,
  "bafta-tv-craft": /\bBAFTA (?:TV|Television) Craft\b/i,
  asc: /\bASC Awards?\b|\bAmerican Society of Cinematographers\b|\bASC (?:unveils|announces|reveals|names|nominees|nominations|winners)\b/i,
  bsc: /\bBSC Awards?\b|\bBritish Society of Cinematographers\b|\bBSC (?:unveils|announces|reveals|names|nominees|nominations|winners)\b/i,
  csc: /\bCSC Awards?\b|\bCanadian Society of Cinematographers\b/i,
  acs: /\bACS (?:National )?Awards?\b|\bAustralian Cinematographers Society\b/i,
  efa: /\bEuropean Film Awards?\b|\bEuropean Cinematographer\b/i,
  bifa: /\bBIFAs?\b|\bBritish Independent Film Awards?\b/i,
  "critics-choice": /\bcritics'? choice\b/i,
  spirit: /\b(?:independent )?spirit awards?\b/i,
  cesar: /\bc[ée]sars?\b(?! salad)/i,
  goya: /\bgoyas?\b|\bpremios goya\b/i,
  emmys: /\bemmys?\b(?! (?:craft|creative))/i,
  "creative-emmys": /\bcreative arts emmys?\b/i,
  camerimage: /\bcamerimage\b|\bgolden frog\b/i,
  cannes: /\bcannes\b(?!eries| lions)|\bpalme d'?or\b/i,
  venice: /\bvenice (?:international )?film festival\b|\bvenice festival\b|\bgolden lion\b/i,
  berlin: /\bberlinale\b|\bberlin (?:international )?film festival\b|\bgolden bear\b/i,
  toronto: /\bTIFF\b|\btoronto (?:international )?film festival\b|\bpeople's choice award\b/i,
};
// Festivals named after their city: the city alone is not enough
const CITY = new Set(["rotterdam", "locarno", "san-sebastian", "busan", "tokyo", "shanghai", "annecy", "warsaw", "mar-del-plata", "cairo", "telluride", "karlovy-vary", "tallinn"]);
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function aliasOf(b) {
  if (ALIAS[b.id]) return ALIAS[b.id];
  const short = String(b.short || "").trim(), name = String(b.name || "").trim();
  if (CITY.has(b.id)) return new RegExp("\\b" + esc(short) + " (?:international )?(?:film |animation )?(?:festival|film fest)\\b|\\b" + esc(name) + "\\b", "i");
  const parts = [name, short, short.replace(/\s+Awards?$/i, "")].filter((s) => s.length > 3);
  return parts.length ? new RegExp("\\b(?:" + [...new Set(parts)].map((s) => esc(s) + "s?").join("|") + ")\\b", "i") : null;
}

export const PHASE_LABEL = { nominations: "Nominations", shortlist: "Shortlists", longlist: "Longlists", lineup: "Line-up", winners: "Winners" };
const NOM = /\bnominations\b|\bnominees\b|\bnominated for\b|\bnoms\b|\bsnubs?\b/i;
// A nominations story announces the list (a feature that mentions a nomination does not)
const NOM_ANN = /\bannounc|\breveal|\bunveil|\bfull list|\bcomplete list|\blist\b|\blead(?:s|ing)?\b|\btops?\b|\bdominat|\bearns?\b|\bscores?\b|\bsnubs?\b|\bsurprises?\b|\bhere are\b|\bbreakdown\b|\b20\d\d\b/i;
const WIN = /\bwinners\b|\bwins\b|\bwon\b|\btakes? (?:home|top)\b|\bsweeps?\b|\btriumphs?\b|\bfull list\b|\bcomplete list\b|\bawarded\b|\bgoes to\b|\bhonou?red with\b|\bpalme d'?or\b|\bgolden (?:lion|bear|frog)\b/i;
const LINEUP = /\bline-?up\b|\bofficial selection\b|\bcompetition (?:slate|titles|films)\b|\bin competition\b/i;
const NOT = /\bpredict\w*|\bforecast\w*|\bshould win\b|\bwill win\b|\bwho will\b|\bcould (?:win|be nominated)\b|\bodds\b|\bfor your consideration\b|\bFYC\b|\bcampaign\b|\bhow to watch\b|\bwhere to watch\b|\bwhat time\b|\blivestream\b|\bhost(?:s|ing)?\b|\b(?:oscar|academy award|golden globe|bafta|emmy|c[ée]sar|cannes|sundance|venice)[- ](?:winn(?:er|ing)|nominated|nominee)\b|\bnominee\b(?!s)|\bformer\b|\bonce\b|\byears? ago\b|\bthrowback\b|\banniversary\b|\bremember|\blooms?\b|\bwill be (?:revealed|announced|unveiled)\b|\bto be (?:revealed|announced|unveiled)\b|\bset to (?:announce|reveal|unveil)\b|\bahead of\b|\bvoting\b|\bdates?\b|\bcalendar\b|\bschedule\b|\bwhen (?:are|is|will)\b|\bgames\b/i;

/** The phase a headline announces for this body, or "" */
export function phaseOf(body, title) {
  const t = String(title || "");
  const a = aliasOf(body);
  if (!a || !a.test(t) || NOT.test(t)) return "";
  if (/\bshort-?list/i.test(t)) return "shortlist";
  if (/\blong-?list/i.test(t)) return "longlist";
  if (NOM.test(t) && NOM_ANN.test(t)) return "nominations";
  if (WIN.test(t)) return "winners";
  if (body.festival && LINEUP.test(t)) return "lineup";
  return "";
}

/** Every body the site follows, with the closing days festivals.json knows (editions, upcoming) and the dated
 *  announcements of data/award-season.json. */
export function bodiesOf(cfg, fest, season) {
  const by = new Map();
  for (const f of [...((cfg && cfg.festivals) || []), ...((cfg && cfg.ceremonies) || [])]) by.set(f.id, { id: f.id, name: f.name, short: f.short || f.name, festival: !/award|prize|emmy|oscar|globe|bafta|goya|c[ée]sar|ariel|platino|david|rooster|horse|dragon|aacta|screen awards|satellite|critics/i.test(f.name), days: [] });
  const day = (id, end) => { const b = by.get(id); if (b && /^\d{4}-\d{2}-\d{2}$/.test(end || "")) b.days.push(end); };
  for (const e of (fest && fest.festivals) || []) day(e.id, e.end || e.start);
  for (const u of (fest && fest.upcoming) || []) if (u.dates !== "expected" && u.dates !== "postponed") day(u.id, u.end || u.start);
  for (const s of (season && season.events) || []) if (s.phase === "winners") day(s.id, s.date);
  return [...by.values()];
}

// Winners need a known closing day nearby (a day before to four days after) when the body has dates at all
function winnersTime(b, t) {
  if (!b.days.length) return true;
  return b.days.some((d) => { const e = Date.parse(d + "T23:59:59Z"); return t >= e - 2 * DAY && t <= e + 4 * DAY; });
}

const ftOf = (x) => Math.min(Date.parse(x.p || x.at) || Infinity, Date.parse(x.at || x.p) || Infinity);
const CINE = /cinematograph|\bDoP\b|director of photography|\bASC\b|\bBSC\b|\bGolden Frog\b/i;

/** data/award-alerts.json: announcements whose newest story is under RECENT_H hours old, with their stories (the
 *  most useful first: cinematography in the headline, the cinematography stream, a picture, the newest). One alert
 *  per body, phase and burst of coverage (stories more than five days apart start a new one), keyed by its first day,
 *  so the next year's announcement is a new alert. */
export function buildAlerts({ bodies, stories, now, offFilm }) {
  const groups = new Map();
  // Awards bodies before festivals: "Sundance-supported projects nominated for the Spirit Awards" is the Spirit Awards'
  bodies = bodies.slice().sort((a, c) => (a.festival ? 1 : 0) - (c.festival ? 1 : 0));
  for (const x of stories) {
    if (!x || !x.id || (x.fz && offFilm && offFilm.has(x.id))) continue;
    const t = ftOf(x);
    if (!Number.isFinite(t) || t > now + 36e5 || now - t > 30 * DAY) continue;
    for (const b of bodies) {
      const ph = phaseOf(b, x.te || x.t);
      if (!ph || (ph === "winners" && !winnersTime(b, t))) continue;
      const k = b.id + "|" + ph;
      if (!groups.has(k)) groups.set(k, { b, ph, list: [] });
      groups.get(k).list.push(x);
      break;
    }
  }
  const out = [];
  for (const { b, ph, list } of groups.values()) {
    list.sort((a, c) => ftOf(a) - ftOf(c));
    // The latest burst of coverage
    let start = 0;
    for (let i = 1; i < list.length; i++) if (ftOf(list[i]) - ftOf(list[i - 1]) > 5 * DAY) start = i;
    const burst = list.slice(start);
    const last = ftOf(burst[burst.length - 1]);
    if (now - last > RECENT_H * 36e5) continue;
    const first = new Date(ftOf(burst[0])).toISOString();
    const seen = new Set();
    const top = burst.slice().sort((a, c) => (CINE.test(c.te || c.t) ? 1 : 0) - (CINE.test(a.te || a.t) ? 1 : 0) || (a.fz ? 1 : 0) - (c.fz ? 1 : 0) || (c.i ? 1 : 0) - (a.i ? 1 : 0) || ftOf(c) - ftOf(a))
      .filter((x) => { const k = (x.s || x.d || "") + "|" + (x.te || x.t); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 12);
    out.push({ key: b.id + "-" + ph + "-" + first.slice(0, 10), id: b.id, name: b.short, phase: ph, label: b.short + " · " + PHASE_LABEL[ph], first, last: new Date(last).toISOString(), stories: top.map((x) => ({ id: x.id, t: x.te || x.t, s: x.s || x.d || "", fz: x.fz ? 1 : 0 })) });
  }
  return out.sort((a, c) => c.last.localeCompare(a.last));
}

/** Gather: searches for the bodies whose closing day or a dated announcement is near (three days past to 75 days
 *  ahead: nominations come weeks before a ceremony), rotated; results go to the film press stream. */
export function alertQueries(bodies, season, now) {
  const near = (d, before, after) => { const t = Date.parse(d + "T12:00:00Z"); return now >= t - before * DAY && now <= t + after * DAY; };
  const dated = new Set(((season && season.events) || []).filter((e) => near(e.date, 1, 2)).map((e) => e.id));
  const out = [];
  for (const b of bodies) {
    // Festivals named after their city are searched by their full name ("Rotterdam" alone brings football)
    const term = CITY.has(b.id) ? b.name : b.short.replace(/\s+Awards?$/i, "");
    if (dated.has(b.id) || b.days.some((d) => near(d, 75, 3))) out.push({ id: b.id, label: "Awards: " + b.short, q: '"' + term + '" (nominations OR nominees OR winners' + (b.festival ? ' OR "line-up"' : "") + ")", first: dated.has(b.id) });
  }
  return out.sort((a, c) => (c.first ? 1 : 0) - (a.first ? 1 : 0));
}
