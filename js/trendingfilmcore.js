// Pure helpers for the Trending Films index; kept separate so identity and press discovery have regression tests.
function filmIdentityKey(f, normalize) {
  var qid = String(f && f.qid || "").trim();
  if (qid) return "qid:" + qid;
  var wp = String(f && (f.page || f.wp) || "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  return wp ? "wp:" + normalize(wp) : "t:" + normalize(f && f.t || "");
}
// Page titles in one spelling, remembered per normalizer: the merge compares each of them with every other film
var PAGE_KEYS = new WeakMap();
function findSameFilm(films, candidate, normalize) {
  var seen = PAGE_KEYS.get(normalize);
  if (!seen) PAGE_KEYS.set(normalize, seen = new Map());
  var pageKey = function (value) {
    var raw = String(value || ""), key = seen.get(raw);
    if (key === undefined) seen.set(raw, key = normalize(raw.replace(/_/g, " ").replace(/\s+/g, " ").trim()));
    return key;
  };
  var targetQid = String(candidate && candidate.qid || "").trim();
  var targetPage = pageKey(candidate && (candidate.page || candidate.wp));
  var targetNames = [candidate && candidate.t, candidate && candidate.o]
    .map(function (value) { return normalize(value || ""); }).filter(Boolean);
  return (films || []).find(function (film) {
    var qid = String(film && film.qid || "").trim();
    var page = pageKey(film && (film.page || film.wp));
    // Either stable identifier can establish identity. Prefer a matching QID, but allow an
    // exact canonical Wikipedia-page match to repair stale/inconsistent QIDs in source metadata.
    if (qid && targetQid && qid === targetQid) return true;
    if (page && targetPage && page === targetPage) return true;
    // If both records have resolved identities and neither stable identifier matched,
    // a shared display title is not enough (e.g. a film and its soundtrack).
    if ((qid || page) && (targetQid || targetPage)) return false;
    var names = [film && film.t, film && film.o]
      .map(function (value) { return normalize(value || ""); }).filter(Boolean);
    return names.some(function (name) { return targetNames.indexOf(name) !== -1; });
  }) || null;
}

function mergeFilmRecords(films, normalize) {
  // Keep the original first-match semantics while avoiding a full scan of every
  // previously merged film for each incoming record.
  var out = [], qids = Object.create(null), pages = Object.create(null), names = Object.create(null);
  function add(map, key, index) {
    if (!key) return;
    (map[key] || (map[key] = [])).push(index);
  }
  function keys(film) {
    var qid = String(film && film.qid || "").trim();
    var page = normalize(String(film && (film.page || film.wp) || "").replace(/_/g, " ").replace(/\\s+/g, " ").trim());
    var title = [film && film.t, film && film.o].map(function (v) { return normalize(v || ""); }).filter(Boolean);
    return { qid: qid, page: page, names: title };
  }
  function firstMatch(film) {
    var k = keys(film), candidates = [];
    function collect(list) { (list || []).forEach(function (i) { if (candidates.indexOf(i) < 0) candidates.push(i); }); }
    if (k.qid) collect(qids[k.qid]);
    if (k.page) collect(pages[k.page]);
    k.names.forEach(function (name) { collect(names[name]); });
    candidates.sort(function (a, b) { return a - b; });
    for (var i = 0; i < candidates.length; i++) {
      var existing = out[candidates[i]], ek = keys(existing);
      if (ek.qid && k.qid && ek.qid === k.qid) return existing;
      if (ek.page && k.page && ek.page === k.page) return existing;
      // Match names only if at least one side has no resolved stable identity.
      if ((ek.qid || ek.page) && (k.qid || k.page)) continue;
      if (ek.names.some(function (name) { return k.names.indexOf(name) !== -1; })) return existing;
    }
    return null;
  }
  (films || []).forEach(function (film) {
    var existing = firstMatch(film);
    if (!existing) {
      var index = out.length, k = keys(film);
      out.push(film); add(qids, k.qid, index); add(pages, k.page, index);
      k.names.forEach(function (name) { add(names, name, index); });
      return;
    }
    ["dir", "dop", "g"].forEach(function (key) {
      var values = existing[key] || (existing[key] = []);
      (film[key] || []).forEach(function (value) { if (value && values.indexOf(value) < 0) values.push(value); });
    });
    ["img", "wp", "page", "qid", "o", "c", "year", "media", "season", "im"].forEach(function (key) {
      if (!existing[key] && film[key]) existing[key] = film[key];
    });
    existing.jwTv = !!(existing.jwTv || film.jwTv);
    existing.outlets = Math.max(existing.outlets || 0, film.outlets || 0);
    existing.pressOutlets = Math.max(existing.pressOutlets || 0, film.pressOutlets || 0);
    existing.score = Math.max(existing.score || 0, film.score || 0);
    existing.wins = Math.max(existing.wins || 0, film.wins || 0);
    existing.noms = Math.max(existing.noms || 0, film.noms || 0);
    existing.hot = !!(existing.hot || film.hot);
    var news = existing.news || (existing.news = []);
    (film.news || []).forEach(function (story) {
      var id = story && (story.id || story.url || story.t);
      if (!news.some(function (x) { return (x && (x.id || x.url || x.t)) === id; })) news.push(story);
    });
    var events = existing.ev || (existing.ev = []);
    (film.ev || []).forEach(function (event) {
      var eventKey = function (x) { return String(x && x.e && x.e.id || "") + "|" + String(x && x.e && x.e.year || ""); };
      var found = events.filter(function (x) { return eventKey(x) === eventKey(event); })[0];
      if (!found) { events.push(event); return; }
      found.won = found.won || [];
      (event.won || []).forEach(function (win) { if (found.won.indexOf(win) < 0) found.won.push(win); });
      found.nomKeys = found.nomKeys || [];
      (event.nomKeys || []).forEach(function (key) { if (found.nomKeys.indexOf(key) < 0) found.nomKeys.push(key); });
      found.winKeys = found.winKeys || [];
      (event.winKeys || []).forEach(function (key) { if (found.winKeys.indexOf(key) < 0) found.winKeys.push(key); });
      found.nom = nominationKeys(found.nomKeys).length || Math.max(found.nom || 0, event.nom || 0);
    });
  });
  return out;
}

/* Nomination keys are "category" (a film's own list, which names no person) or "category|nominee" (the category's
   list). Two actors of one film in one category are two nominations; the bare key only counts when the category has
   no named entry, so the same nomination read from both lists counts once. */
function nominationKeys(keys) {
  var named = {}, out = [];
  (keys || []).forEach(function (key) { var i = String(key).indexOf("|"); if (i > -1 && String(key).slice(i + 1)) named[String(key).slice(0, i)] = 1; });
  (keys || []).forEach(function (key) {
    var k = String(key), i = k.indexOf("|"), bare = i < 0 ? k : k.slice(i + 1) ? "" : k.slice(0, i);
    if (bare && named[bare]) return;
    if (bare) k = bare;
    if (k && out.indexOf(k) < 0) out.push(k);
  });
  return out;
}
/* The film an award list means when it gives a title and no ID. The title alone never decides: the cinematographer
   named with it must be the film's, or exactly one identified film of that title belongs to the award's season (the
   edition's year or the one before). Records: identified films with that title. Returns one of them or null. */
function nomineeFilm(row, season, credits, records, normalize) {
  if (!row || !row.t || row.im || row.imdb || row.qid || row.wp) return null;
  var names = String(credits || "").split(/\s*(?:,|;|&|\band\b)\s*/).map(normalize).filter(Boolean);
  var yearOf = function (r) { return Number(r.y || r.releaseYear) || Number((/\b(?:19|20)\d{2}\b/.exec(String(r.page || r.wp || "")) || [])[0]) || 0; };
  var pool = (records || []).filter(function (r) { return isFilmArticle(r) && (r.im || r.qid); });
  var known = Number(row.y || row.year) || 0;
  if (known) pool = pool.filter(function (r) { var y = yearOf(r); return !y || Math.abs(y - known) <= 1; });
  var credited = names.length ? pool.filter(function (r) { return (r.dop || []).some(function (d) { return names.indexOf(normalize(d)) > -1; }); }) : [];
  if (credited.length) return credited.length === 1 ? credited[0] : null;
  // named with another cinematographer: a different film
  if (names.length) pool = pool.filter(function (r) { return !(r.dop || []).length; });
  var y = Number(season) || 0;
  pool = y ? pool.filter(function (r) { var k = yearOf(r); return k === y || k === y - 1; }) : [];
  return pool.length === 1 ? pool[0] : null;
}
function aggregateAwardTotals(events) {
  var nominations = new Set(), wins = new Set(), byEvent = {};
  (events || []).forEach(function (event) {
    var edition = event && event.e || null;
    var eventId = String(event && (event.id || (edition && (edition.id + "|" + (edition.year || "")))) || "");
    byEvent[eventId] = (byEvent[eventId] || []).concat(event && event.nomKeys || []);
    (event && event.winKeys || []).forEach(function (category) {
      wins.add(eventId + "|" + String(category));
    });
  });
  Object.keys(byEvent).forEach(function (eventId) {
    nominationKeys(byEvent[eventId]).forEach(function (key) { nominations.add(eventId + "|" + key); });
  });
  return { nominations: nominations.size, wins: wins.size };
}
function parseMoney(value) {
  var s = String(value == null ? "" : value).trim();
  if (!s || /^(?:tba|n\/a|unknown)$/i.test(s) || /\d\s*(?:–|—|-|to)\s*\d/i.test(s)) return null;
  var currency = /NT\$|TWD/i.test(s) ? "TWD" :
    /HK\$|HKD/i.test(s) ? "HKD" :
    /C\$|CAD/i.test(s) ? "CAD" :
    /A\$|AUD/i.test(s) ? "AUD" :
    /NZ\$|NZD/i.test(s) ? "NZD" :
    /US\$|USD/i.test(s) ? "USD" :
    /CN¥|RMB|CNY/i.test(s) ? "CNY" :
    /₩|KRW/i.test(s) ? "KRW" :
    /R\$|BRL/i.test(s) ? "BRL" :
    /CHF/i.test(s) ? "CHF" :
    /zł|PLN/i.test(s) ? "PLN" :
    /₽|RUB/i.test(s) ? "RUB" :
    /£|GBP/i.test(s) ? "GBP" :
    /€|EUR/i.test(s) ? "EUR" :
    /₹|INR/i.test(s) ? "INR" :
    /\$/.test(s) ? "USD" :
    /¥|￥|JPY/i.test(s) ? "JPY" : "";
  var m = s.replace(/,/g, "").match(/(?:^|[^\d])([\d]+(?:\.\d+)?)(?:\s*)(billion|bn|million|mn|thousand|\bB\b|\bM\b|\bK\b)?/i);
  if (!m) return null;
  var n = Number(m[1]), unit = String(m[2] || "").toLowerCase();
  if (!Number.isFinite(n) || n <= 0) return null;
  var multiplier = /^(?:billion|bn|b)$/.test(unit) ? 1e9 : /^(?:million|mn|m)$/.test(unit) ? 1e6 : /^(?:thousand|k)$/.test(unit) ? 1e3 : 1;
  return { amount: n * multiplier, currency: currency };
}
function assessBoxOffice(budget, gross) {
  var grossText = String(gross == null ? "" : gross);
  var scopes = grossText.match(/\([^)]*\)/g) || [];
  // Do not compare a territory-only gross (e.g. Spain or Taiwan) with a production budget.
  if (/\b(?:domestic|north america|us box office|uk box office)\b/i.test(grossText) ||
      scopes.some(function (scope) { return !/worldwide|global|usd|eur|gbp|cad|aud|nzd|hkd|twd|cny|jpy|krw|inr|brl|chf|pln|rub/i.test(scope); })) return null;
  var b = parseMoney(budget), g = parseMoney(gross);
  if (!b || !g || b.currency !== g.currency) return null;
  var ratio = g.amount / b.amount;
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  var status, label;
  if (ratio < 1.5) { status = "underperforming"; label = "Underperforming"; }
  else if (ratio < 2.5) { status = "below_break_even"; label = "Below estimated break-even"; }
  else if (ratio < 3) { status = "near_break_even"; label = "Near break-even"; }
  else if (ratio < 4) { status = "hit"; label = "Hit"; }
  else if (ratio < 5) { status = "big_hit"; label = "Big hit"; }
  else if (ratio < 10) { status = "major_hit"; label = "Major hit"; }
  else { status = "breakout_hit"; label = "Breakout hit"; }
  return { ratio: ratio, status: status, label: label, currency: b.currency || g.currency || "" };
}
function isFilmArticle(f) {
  var page = String(f && (f.page || f.wp) || "").replace(/_/g, " ").trim();
  return !/(?:soundtrack|sound track|film score|original score|\b(?:album|novel|book|video game)\b|\b(?:tv|television) series\b)/i.test(page);
}
function pressCandidateEligible(candidate, currentYear) {
  var title = String(candidate && candidate.t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  var page = String(candidate && candidate.wp || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  var year = Number(candidate && candidate.year) || 0;
  // A press headline must resolve to the film's own page, not a character or a related older title.
  if (!title || !page || title !== page) return false;
  // Older catalogue titles are not current trends merely because a headline mentions them.
  return !year || year >= Number(currentYear || new Date().getFullYear()) - 2;
}
function pressTrendEligible(storyCount, outletCount) {
  // Recent press eligibility is already bounded to 14 days by the caller.
  return Number(storyCount) > 0 && Number(outletCount) >= 3;
}
function quotedFilmCandidates(records, normalize, minOutlets) {
  var by = {};
  var threshold = Number(minOutlets) || 3;
  var quote = /[‘]([^’]{3,100})[’]|[“]([^”]{3,100})[”]|"([^"]{3,100})"|'([^']{3,100})'/g;
  (records || []).forEach(function (r) {
    var title = String(r && r.title || ""), match;
    quote.lastIndex = 0;
    while ((match = quote.exec(title))) {
      var name = String(match[1] || match[2] || match[3] || match[4] || "")
        .trim().replace(/^[\s:–—-]+|[\s,.;:!?…]+$/g, "").trim();
      if (name.length < 6 || name.split(/\s+/).length < 2) continue;
      var key = normalize(name);
      if (!key) continue;
      var x = by[key];
      if (!x) x = by[key] = { t: name, news: [], outlets: {}, stories: {} };
      var outlet = String(r.outlet || "").trim();
      if (outlet) x.outlets[outlet] = true;
      var id = String(r.id || (r.story && r.story.id) || title);
      if (!x.stories[id]) {
        x.stories[id] = true;
        if (r.story) x.news.push(r.story);
      }
    }
  });
  return Object.keys(by).map(function (key) {
    var x = by[key];
    x.outlets = Object.keys(x.outlets);
    return x;
  }).filter(function (x) { return x.outlets.length >= threshold; });
}
/* Trending holds the films of the year (28 Dec 2026): first in cinemas in it, or first shown at a festival in it. A film
   shown at a festival last year and in cinemas this year belongs to this year; one already in cinemas somewhere last year
   does not, whatever country gets it now. Until the end of March, when the season's last awards are given, the year
   before still counts, or January would start with an empty page. */
function trendYears(now) { var y = now.getFullYear(); return now.getMonth() < 3 ? [y, y - 1] : [y]; }
var FESTIVAL_PLACE = /festival|cannes|berlinale|biennale|sundance|sxsw|\btiff\b/i;
// fi: rels [{d, c}] (a country, or a festival's name), rel (first shown anywhere), firstRel and th (cinemas), y
function outInYears(fi, year, years) {
  fi = fi || {};
  var own = Number(fi.y || fi.releaseYear || year) || 0, iso = function (d) { return /^\d{4}-\d{2}-\d{2}/.test(String(d || "")) ? String(d).slice(0, 10) : ""; };
  // A cinema date of a year before the film's own year is a mistake in the source, not a release
  var ok = function (d) { return d && (!Number(fi.y) || +d.slice(0, 4) >= Number(fi.y)); }, rels = (fi.rels || []).filter(function (r) { return r && iso(r.d); });
  var cinema = rels.filter(function (r) { return !FESTIVAL_PLACE.test(r.c || ""); }).map(function (r) { return iso(r.d); }).concat(iso(fi.firstRel), iso(fi.th)).filter(ok).sort()[0] || "";
  var shown = rels.map(function (r) { return iso(r.d); }).concat(iso(fi.rel), cinema).filter(ok).sort()[0] || "";
  var L = [cinema, shown].filter(Boolean).map(function (d) { return +d.slice(0, 4); });
  return (L.length ? L : [own]).some(function (y) { return years.indexOf(y) > -1; });
}

// Most Nominated for Cinematography: primary >= 2 nominations; controlled fallback (only when < minListSize)
// allows 1-nomination films ONLY if they pass ALL THREE: high rating + box office success + critical/industry acclaim.
function parsePct(v) {
  var m = /(\d{1,3})/.exec(String(v == null ? "" : v));
  return m ? Number(m[1]) : 0;
}
function grossAmount(v) {
  var m = parseMoney(v);
  return m && Number.isFinite(m.amount) ? m.amount : 0;
}
function isMostNominatedFallbackEligible(c) {
  if (!c || (Number(c.n) || 0) !== 1) return false;
  var ir = Number(c.ir || c.imdbRating || 0);
  var iv = Number(c.iv || c.imdbVotes || 0);
  var tr = Number(c.tmdbRating || 0);
  var tv = Number(c.tmdbVotes || 0);
  var highRating = (ir >= 7.5 && iv >= 5000) || (tr >= 7.4 && tv >= 500);
  if (!highRating) return false;
  var bo = assessBoxOffice(c.bud, c.gro);
  var boHit = Boolean(bo && /^(?:hit|big_hit|major_hit|breakout_hit)$/.test(bo.status));
  var boxOfficeOk = boHit || grossAmount(c.gro) >= 30e6;
  if (!boxOfficeOk) return false;
  var rtVal = parsePct(c.rt);
  var mcVal = Number(c.mc || 0);
  var acclaimedOk = rtVal >= 80 || mcVal >= 75 || Boolean(c.acclaimed || c.majorFestival);
  return acclaimedOk;
}
function selectMostNominated(candidates, opts) {
  var o = opts || {};
  var minNoms = o.minNoms != null ? Number(o.minNoms) : 2;
  var minListSize = o.minListSize != null ? Number(o.minListSize) : 5;
  var list = Array.isArray(candidates) ? candidates : [];
  var byRating = function (a, b) {
    return (Number(b.ir || b.imdbRating || 0) - Number(a.ir || a.imdbRating || 0))
      || (grossAmount(b.gro) - grossAmount(a.gro))
      || String(a.t || "").localeCompare(String(b.t || ""));
  };
  var primary = list
    .filter(function (c) { return (Number(c && c.n) || 0) >= minNoms; })
    .map(function (c) { return Object.assign({}, c, { fallback: false }); })
    .sort(function (a, b) { return (b.n - a.n) || byRating(a, b); });
  if (primary.length >= minListSize) return primary;
  var need = minListSize - primary.length;
  var fallback = list
    .filter(isMostNominatedFallbackEligible)
    .map(function (c) { return Object.assign({}, c, { fallback: true }); })
    .sort(byRating)
    .slice(0, need);
  return primary.concat(fallback);
}

/* Year-agnostic display and awards-season helpers (2028+ safeguard):
   - getDefaultDisplayYear(availableYears, now): selects the latest year that actually has data,
     never assuming new Date().getFullYear() is already populated on Jan 1.
   - getActiveAwardsSeasonYear(date): during Jan–Mar awards season, keeps year - 1 active alongside
     year and computes dynamic ceremony numbers (e.g. Oscars ceremony = ceremonyYear - 1928). */
function getDefaultDisplayYear(availableYears, now) {
  var d = now instanceof Date ? now : (now ? new Date(now) : new Date());
  var cur = d.getFullYear();
  var yrs = (Array.isArray(availableYears) ? availableYears : [])
    .map(function (y) { return Number(y); })
    .filter(function (y) { return Number.isInteger(y) && y >= 1900 && y <= cur + 2; })
    .sort(function (a, b) { return b - a; });
  if (!yrs.length) return cur;
  if (yrs.indexOf(cur) > -1) return cur;
  for (var i = 0; i < yrs.length; i++) {
    if (yrs[i] <= cur) return yrs[i];
  }
  return yrs[0];
}
function getActiveAwardsSeasonYear(date) {
  var d = date instanceof Date ? date : (date ? new Date(date) : new Date());
  var year = d.getFullYear();
  var inAwardsSeason = d.getMonth() < 3; // Jan–Mar awards season
  var filmYear = inAwardsSeason ? year - 1 : year;
  var ceremonyYear = inAwardsSeason ? year : year + 1;
  return {
    year: year,
    filmYear: filmYear,
    activeFilmYears: inAwardsSeason ? [year, year - 1] : [year],
    ceremonyYear: ceremonyYear,
    oscarsCeremonyNumber: ceremonyYear - 1928,
    inAwardsSeason: inAwardsSeason
  };
}

export { filmIdentityKey, quotedFilmCandidates, findSameFilm, mergeFilmRecords, nominationKeys, nomineeFilm, aggregateAwardTotals, parseMoney, assessBoxOffice, isFilmArticle, pressCandidateEligible, pressTrendEligible, trendYears, outInYears, isMostNominatedFallbackEligible, selectMostNominated, getDefaultDisplayYear, getActiveAwardsSeasonYear };
