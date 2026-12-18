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
      a: c.a, who: n.who, film: n.t, winner: false, stage: c.stage,
    })));
    const titleCount = uniq(categories.flatMap((c) => c.n.map((n) => n.t || n.who))).length;
    const cameraCount = uniq(cameraCategories.flatMap((c) => c.n.map((n) => n.t || n.who))).length;
    const date = start && Date.parse(start + "T00:00:00Z");
    const status = !date ? "upcoming" : date > now.getTime() ? "upcoming" : (end && Date.parse(end + "T23:59:59Z") >= now.getTime() ? "now" : "past");
    return [{
      id: event.id, name: event.name, short: event.short || event.name, country: event.country || "",
      tier: event.tier || "awards", kind: event.kind || undefined, media: event.media || undefined,
      indie: event.indie || undefined, year, edition: clean(a.edition) || (event.short || event.name) + " " + year,
      start, end, status, _st: status, dates: start ? (dateSource ? "confirmed" : "wiki") : "tba", src: dateSource,
      site: event.site || "", url: clean(a.url || a.source),
      source: clean(a.source), nominationSource: clean(a.source), creditsSource: clean(a.creditsSource),
      nominationAnnouncedAt: clean(a.announcedAt), nominationStage: clean(a.stage || "nominees"),
      nominationCount: titleCount, cameraNominationCount: cameraCount,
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
