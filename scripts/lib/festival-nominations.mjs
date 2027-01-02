// Normalises manually verified nomination announcements so they can appear before the event itself.
// Kept separate from the scraped festival editions: a shortlist is not a full festival line-up or a final nomination.
const clean = (v) => String(v || "").trim();
const uniq = (values) => [...new Set(values.map(clean).filter(Boolean))];

export function buildAnnouncedEditions(announcements = [], registry = {}, now = new Date()) {
  const events = [...(registry.festivals || []), ...(registry.ceremonies || [])];
  return (announcements || []).flatMap((a) => {
    const year = Number(a.year);
    const event = events.find((x) => x.id === a.id);
    if (!event || !Number.isInteger(year) || !Array.isArray(a.categories)) return [];
    const categories = a.categories.filter((c) => c && clean(c.name) && Array.isArray(c.nominees) && c.nominees.length)
      .map((c) => {
        const camera = c.camera === true || c.cine === true;
        const stage = clean(c.stage || a.stage || "nominees");
        const nominees = c.nominees.map((n) => ({
          t: clean(n.film || n.title),
          who: clean(n.cinematographer || n.who),
          wp: clean(n.wikipedia || n.wp) || undefined,
          img: clean(n.img || n.poster) || undefined,
          tmdbId: n.tmdbId || undefined, imdb: clean(n.imdb) || undefined,
          dir: Array.isArray(n.dir) ? n.dir.filter(Boolean) : undefined,
          dop: Array.isArray(n.dop) ? n.dop.filter(Boolean) : undefined,
          g: Array.isArray(n.g) ? n.g.filter(Boolean) : undefined,
          w: n.winner === true || undefined, // a critics' circle publishes its winners only
          ir: n.ir || undefined, iv: n.iv || undefined, rt: n.rt || undefined, mc: n.mc || undefined,
        })).filter((n) => n.t || n.who);
        return { a: clean(c.name), cine: camera || undefined, stage, n: nominees };
      });
    if (!categories.length) return [];
    const dates = event.dates && event.dates[String(year)] || [];
    const start = clean(a.start || dates[0]);
    const end = clean(a.end || dates[1] || start);
    const dateSource = clean(a.dateSource || (event.datesSrc && event.datesSrc[String(year)]));
    const cameraCategories = categories.filter((c) => c.cine);
    const cine = cameraCategories.flatMap((c) => c.n.map((n) => ({
      a: c.a, who: n.who, film: n.t, winner: n.w === true, stage: c.stage,
    })));
    const titleCount = uniq(categories.flatMap((c) => c.n.map((n) => n.t || n.who))).length;
    const cameraCount = uniq(cameraCategories.flatMap((c) => c.n.map((n) => n.t || n.who))).length;
    const date = start && Date.parse(start + "T00:00:00Z");
    const status = !date ? "upcoming" : date > now.getTime() ? "upcoming" : (end && Date.parse(end + "T23:59:59Z") >= now.getTime() ? "now" : "past");
    const retainedShortlists = Array.isArray(a.shortlists) ? a.shortlists.filter((c) => c && clean(c.name || c.a) && Array.isArray(c.nominees || c.n) && (c.nominees || c.n).length).map((c) => ({
      a: clean(c.name || c.a),
      cine: (c.camera === true || c.cine === true) || undefined,
      stage: clean(c.stage || "shortlist"),
      source: clean(c.source || a.shortlistSource) || undefined,
      announcedAt: clean(c.announcedAt || a.shortlistAnnouncedAt) || undefined,
      n: (c.nominees || c.n).map((n) => ({
        t: clean(n.film || n.title || n.t),
        who: clean(n.cinematographer || n.who),
        wp: clean(n.wikipedia || n.wp) || undefined,
        img: clean(n.img || n.poster) || undefined,
        tmdbId: n.tmdbId || undefined,
        imdb: clean(n.imdb) || undefined,
      })).filter((n) => n.t || n.who),
    })) : undefined;
    return [{
      id: event.id, name: event.name, short: event.short || event.name, country: event.country || "",
      tier: event.tier || "awards", kind: event.kind || undefined, media: event.media || undefined,
      indie: event.indie || undefined, year,
      ...(Number.isInteger(Number(a.filmYear)) ? { filmYear: Number(a.filmYear) } : {}),
      ...(Number.isInteger(Number(a.ceremonyYear)) ? { ceremonyYear: Number(a.ceremonyYear) } : {}),
      edition: clean(a.edition) || (event.short || event.name) + " " + year,
      start, end, status, _st: status, dates: start ? (dateSource ? "confirmed" : "wiki") : "tba", src: dateSource,
      site: event.site || "", url: clean(a.url || a.source),
      source: clean(a.source), nominationSource: clean(a.source), creditsSource: clean(a.creditsSource),
      nominationAnnouncedAt: clean(a.announcedAt), nominationStage: clean(a.stage || "nominees"),
      nominationCount: titleCount, cameraNominationCount: cameraCount,
      ...(retainedShortlists && retainedShortlists.length ? { shortlists: retainedShortlists } : {}),
      announcementOnly: true, sections: categories.map((c) => c.a), films: [], winners: [], cats: categories, cine,
    }];
  });
}

export function nominationSummary(entry) {
  const categories = entry.cats || [];
  const titles = uniq(categories.flatMap((c) => (c.n || []).map((n) => n.t || n.who)));
  const camera = categories.filter((c) => c.cine);
  const cameraTitles = uniq(camera.flatMap((c) => (c.n || []).map((n) => n.t || n.who)));
  if (!titles.length && !(entry.cine || []).length) return null;
  return {
    nominationCount: titles.length || cameraTitles.length,
    cameraNominationCount: cameraTitles.length || (entry.cine || []).length,
    nominationStage: clean(entry.nominationStage || camera[0]?.stage || "nominees"),
    nominationAnnouncedAt: clean(entry.nominationAnnouncedAt),
    nominationSource: clean(entry.nominationSource || entry.source || entry.url),
    creditsSource: clean(entry.creditsSource),
  };
}

const categoryKey = (value) => clean(value).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const entryKey = (value) => clean(value).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Combine real category nominee tables with the separately parsed winners.
 * A winner-only source is not represented as a one-person nominee list.
 */
/** The same category under two names: "Best Sound" / "Sound", "Best Original Score" / "Music (Original Score)" */
const awardKey = (a) => [...new Set(categoryKey(a).split(" ").filter((w) => w && !/^(best|the|for|in|award|outstanding|achievement|music|of)$/.test(w)))].sort().join(" ") || categoryKey(a);
const PRE_NOMINATION = (c) => c?.stage === "shortlist" || c?.stage === "longlist";
/**
 * Adds a verified announcement to the scraped edition of the same event. A shortlist (or longlist) is the list of films
 * before it is cut down to the nominees: when the nominees of a category are known they are the category, and the
 * shortlist stays beside them in `shortlists`; it never replaces, relabels or joins the nominees.
 */
export function mergeAnnouncement(scraped, a) {
  const cats = scraped.cats || [], byKey = new Map(cats.map((c) => [awardKey(c.a), c])), cine = scraped.cine || [];
  const kept = [];
  for (const c of a.cats || []) {
    const have = byKey.get(awardKey(c.a));
    if (!have) { cats.push(c); byKey.set(awardKey(c.a), c); continue; }
    if (PRE_NOMINATION(c) && !PRE_NOMINATION(have)) kept.push(c);
  }
  const cineKey = (c) => awardKey(c.a) + "|" + entryKey(c.film) + "|" + entryKey(c.who), have = new Set(cine.map(cineKey));
  for (const c of a.cine || []) {
    if (kept.some((k) => awardKey(k.a) === awardKey(c.a)) || have.has(cineKey(c))) continue;
    cine.push(c); have.add(cineKey(c));
  }
  scraped.cats = cats; scraped.cine = cine;
  if (kept.length) scraped.shortlists = kept;
  // the event is at its shortlist only while no category has its nominees
  const nominated = cats.some((c) => c.stage === "nominees" && (c.n || []).length);
  if (!nominated || !PRE_NOMINATION({ stage: a.nominationStage })) Object.assign(scraped, {
    nominationStage: a.nominationStage, nominationCount: a.nominationCount,
    cameraNominationCount: a.cameraNominationCount, nominationAnnouncedAt: a.nominationAnnouncedAt,
    nominationSource: a.nominationSource, creditsSource: a.creditsSource,
  });
  return scraped;
}

/** Wikipedia prepares a ceremony's page before the announcement with empty bullets ("Best Picture * * * * *"). Those rows
 * are not nominees: they are removed, and with them a category that has nothing else. */
export function dropPlaceholderNominees(cats) {
  if (!Array.isArray(cats)) return cats;
  const empty = (n) => !clean(n?.t) && (/\*\s*\*/.test(String(n?.who || "")) || !clean(n?.who).replace(/[*•·\s]|\bTBA\b/gi, ""));
  return cats.map((c) => ({ ...c, n: (c.n || []).filter((n) => !empty(n)) })).filter((c, i) => c.n.length || !(cats[i].n || []).length);
}

export function mergeFestivalAwardCategories(parsed = [], winners = [], { scope = "", scopeFor = () => scope, cineCat = () => false } = {}) {
  const out = [];
  const byCategory = new Map();
  const get = (name) => {
    const a = clean(name);
    const key = categoryKey(a);
    if (!key) return null;
    if (!byCategory.has(key)) {
      const category = { a, cine: cineCat(a) || undefined, stage: "winner-only", n: [] };
      const categoryScope = scopeFor(a) || scope;
      if (categoryScope) category.scope = categoryScope;
      byCategory.set(key, category);
      out.push(category);
    }
    return byCategory.get(key);
  };

  for (const group of parsed || []) {
    const category = get(group?.a);
    if (!category) continue;
    category.stage = "nominees";
    category.cine = group.cine === true || cineCat(category.a) ? true : category.cine;
    for (const item of group.items || []) {
      const t = clean((item.films || [])[0] || item.film || item.t);
      const who = clean(item.who);
      if (!t && !who) continue;
      const key = entryKey(t) + "|" + entryKey(who);
      const existing = category.n.find((x) => entryKey(x.t) + "|" + entryKey(x.who) === key);
      if (existing) {
        if (item.winner) existing.w = 1;
        if (!existing.wp && item.wp) existing.wp = item.wp;
      } else {
        category.n.push({ t, who, wp: item.wp || undefined, w: item.winner ? 1 : undefined });
      }
    }
  }

  for (const winner of winners || []) {
    const category = get(winner?.a);
    if (!category) continue;
    const titles = (winner.films || []).map(clean).filter(Boolean);
    for (const t of (titles.length ? titles : [""])) {
      const who = clean(winner.who);
      const existing = category.n.find((x) =>
        (t && entryKey(x.t) === entryKey(t)) || (!t && who && entryKey(x.who) === entryKey(who))
      );
      if (existing) existing.w = 1;
      else category.n.push({ t, who, w: 1 });
    }
  }

  return out.filter((category) => category.n.length).map((category) => ({ ...category, cine: category.cine || undefined }));
}

export function mergeNominationData(upcoming = [], entries = [], now = new Date()) {
  const out = (upcoming || []).map((x) => ({ ...x }));
  for (const entry of entries || []) {
    const info = nominationSummary(entry);
    if (!info) continue;
    const i = out.findIndex((x) => x.id === entry.id && Number(x.year) === Number(entry.year));
    if (i >= 0) {
      out[i] = { ...out[i], ...info };
      if (!out[i].lineup) out[i].lineup = info.nominationCount;
      continue;
    }
    // Do not resurrect old editions into Upcoming. An entry with no date is retained only when its year
    // is current/future; dated editions need an end date that has not passed yet.
    const end = entry.end || entry.start;
    if (end && Date.parse(end + "T23:59:59Z") < now.getTime()) continue;
    if (!end && Number(entry.year) < now.getUTCFullYear()) continue;
    out.push({
      id: entry.id, name: entry.name, short: entry.short, country: entry.country, tier: entry.tier,
      kind: entry.kind, media: entry.media, indie: entry.indie, year: entry.year,
      start: entry.start || "", end: entry.end || "", dates: entry.dates || (entry.start ? (entry.src ? "wiki" : "tba") : "tba"),
      src: entry.src || "", status: entry.status || "upcoming", site: entry.site || "", wp: entry.wp || "",
      ...info, lineup: info.nominationCount,
    });
  }
  return out.sort((a, b) => (a.start ? 0 : 1) - (b.start ? 0 : 1) || String(a.start || "").localeCompare(String(b.start || "")));
}

/** Select award-grid categories. Explicit allCats overrides the legacy 30-category payload cap. */
export function selectFestivalCategories(grid = [], { allCats = false, cineCat = () => false } = {}) {
  return (grid || []).filter((g, i) => allCats || i < 30 || cineCat(g.a));
}

// Apply a later official release to an existing pre-event edition between full
// scrapes. Never replace scraped results, a later stage or an unrelated edition.
export function syncAnnouncements(fest, verified) {
  let changed = false;
  for (const next of verified) {
    const same = e => e.id === next.id && +e.year === +next.year;
    const i = (fest.announced || []).findIndex(same);
    if (i < 0 || (fest.festivals || []).some(same)) continue;
    const old = fest.announced[i];
    if (!old.announcementOnly || old.nominationStage !== next.nominationStage ||
        !next.nominationAnnouncedAt || (old.nominationAnnouncedAt || "") >= next.nominationAnnouncedAt) continue;
    const previous = old.cats || [];
    if (previous.some(c => c.n.some(n => n.w) || !next.cats.some(k => k.a === c.a &&
      c.n.every(n => k.n.some(v => v.t === n.t && (!v.imdb || !n.imdb || v.imdb === n.imdb)))))) continue;
    for (const c of next.cats) {
      const prior = previous.find(k => k.a === c.a);
      c.n = c.n.map(n => ({...prior?.n.find(v=>v.t===n.t), ...Object.fromEntries(Object.entries(n).filter(([,v])=>v!=null))}));
    }
    fest.announced[i] = next;
    for (const list of [fest.upcoming,fest.comingUp]) {
      const entry = list?.find(same);
      if (entry) Object.assign(entry,nominationSummary(next),{lineup:next.nominationCount});
    }
    changed = true;
  }
  return changed;
}
