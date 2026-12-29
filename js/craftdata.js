// craftdata.js: Lazy loader & cross-link helpers for Specs (#specs), Watchlist Signature Kit, DoP Craft Footprint, and film spec chips.
// ES module, loaded by index.html without a build step.
import { esc, getJSON, norm, safeUrl, slug } from "./state.js";

var CRAFT = {
  catalog: null,
  links: null,
  stats: null,
  profiles: null,
  dopStats: null,
  lighting: null,
  images: null,
  loading: false,
  loaded: false,
  wait: [],
  byFilmKey: null,
  byImdb: null,
  byDopKey: null,
  itemNames: null
};

var PILLAR_SLUG = {
  cameras: "camera",
  lenses: "lens",
  lensFilters: "filter",
  aspectRatios: "aspect",
  negatives: "negative",
  lighting: "lighting"
};

var SLUG_PILLAR = {
  camera: "cameras",
  cameras: "cameras",
  lens: "lenses",
  lenses: "lenses",
  filter: "lensFilters",
  filters: "lensFilters",
  aspect: "aspectRatios",
  aspects: "aspectRatios",
  negative: "negatives",
  negatives: "negatives",
  lighting: "lighting"
};

function specHref(pillar, id) {
  var seg = PILLAR_SLUG[pillar] || pillar;
  return "#specs/" + encodeURIComponent(seg) + "/" + encodeURIComponent(String(id || ""));
}

function normAspectSlug(id) {
  var s = String(id || "").trim().toLowerCase();
  if (s === "2-39-1" || s === "2-35-1" || s === "2-40-1") return "2-39";
  return s.replace(/-1$/, "");
}

function normTitleKey(t, y) {
  var nt = norm(String(t || "")).replace(/[^a-z0-9]+/g, "");
  return nt ? nt + "|" + (Number(y) || 0) : "";
}

function buildLookups() {
  var byImdb = {};
  var byFilmKey = {};
  var films = CRAFT.links && Array.isArray(CRAFT.links.films) ? CRAFT.links.films : [];
  films.forEach(function (f) {
    if (f.imdbId) byImdb[String(f.imdbId).toLowerCase()] = f;
    var tk = normTitleKey(f.title, f.year);
    if (tk) byFilmKey[tk] = f;
    if (f.key) byFilmKey[f.key] = f;
  });
  CRAFT.byImdb = byImdb;
  CRAFT.byFilmKey = byFilmKey;

  var byDop = {};
  var dops = CRAFT.dopStats && CRAFT.dopStats.dops && typeof CRAFT.dopStats.dops === "object" ? CRAFT.dopStats.dops : {};
  Object.keys(dops).forEach(function (name) {
    byDop[slug(name)] = dops[name];
  });
  CRAFT.byDopKey = byDop;

  var names = {};
  var cat = CRAFT.catalog || {};
  ["cameras", "lenses", "lensFilters", "aspectRatios", "negatives"].forEach(function (p) {
    (cat[p] || []).forEach(function (item) {
      names[p + ":" + item.id] = item.name;
    });
  });
  CRAFT.itemNames = names;
}

function flushCraft() {
  var w = CRAFT.wait;
  CRAFT.wait = [];
  w.forEach(function (fn) { try { fn(); } catch (e) {} });
}

function loadCraftData(done) {
  if (done) CRAFT.wait.push(done);
  if (CRAFT.loaded) { flushCraft(); return; }
  if (CRAFT.loading) return;
  CRAFT.loading = true;
  var safe = function (file) { return getJSON(file).catch(function () { return null; }); };
  Promise.all([
    safe("craft-catalog.json"),
    safe("craft-links.json"),
    safe("craft-stats.json"),
    safe("craft-profiles.json"),
    safe("dop-craft-stats.json"),
    safe("lighting-library.json"),
    safe("craft-images.json")
  ]).then(function (res) {
    CRAFT.catalog = res[0] || { cameras: [], lenses: [], lensFilters: [], aspectRatios: [], negatives: [], lightingSubcategories: [], lighting: {} };
    CRAFT.links = res[1] || { films: [], byItem: {} };
    CRAFT.stats = res[2] || { slices: {} };
    CRAFT.profiles = res[3] || { items: {} };
    CRAFT.dopStats = res[4] || { dops: {} };
    CRAFT.lighting = res[5] || { subcategories: [] };
    CRAFT.images = res[6] || { items: {} };
    buildLookups();
    CRAFT.loaded = true;
    CRAFT.loading = false;
    flushCraft();
  });
}

function findCraftFilm(film) {
  if (!CRAFT.loaded || !film) return null;
  var im = String(film.imdb || film.im || film.imdbId || "").trim().toLowerCase();
  if (im && CRAFT.byImdb[im]) return CRAFT.byImdb[im];
  var t = film.t || film.title || "";
  var y = Number(film.y || film.year || film.releaseYear || 0);
  var tk = normTitleKey(t, y);
  if (tk && CRAFT.byFilmKey[tk]) return CRAFT.byFilmKey[tk];
  return null;
}

function itemName(pillar, id) {
  return (CRAFT.itemNames && CRAFT.itemNames[pillar + ":" + id]) || id;
}

function dopCraftOf(name) {
  if (!CRAFT.loaded || !name) return null;
  return (CRAFT.byDopKey && CRAFT.byDopKey[slug(name)]) || null;
}

// Watchlist DoP Card: compact single-line Signature Kit tag row (NO equipment filter bar)
function dopSignatureHTML(name, onLoaded) {
  if (!CRAFT.loaded) {
    loadCraftData(onLoaded);
    return "";
  }
  var d = dopCraftOf(name);
  if (!d || !d.filmCount) return "";
  var tags = [];
  if (d.topCameras && d.topCameras[0]) tags.push({ p: "cameras", id: d.topCameras[0].id, n: d.topCameras[0].name });
  if (d.topLenses && d.topLenses[0]) tags.push({ p: "lenses", id: d.topLenses[0].id, n: d.topLenses[0].name });
  if (d.topAspectRatios && d.topAspectRatios[0]) tags.push({ p: "aspectRatios", id: d.topAspectRatios[0].id, n: d.topAspectRatios[0].name });
  if (d.topNegatives && d.topNegatives[0]) tags.push({ p: "negatives", id: d.topNegatives[0].id, n: d.topNegatives[0].name });
  if (!tags.length) return "";
  var countLabel = d.isSignature
    ? d.filmCount + " films"
    : "Recorded in " + d.filmCount + (d.filmCount === 1 ? " film" : " films");
  return '<div class="sp-sig" aria-label="Signature kit">'
    + tags.map(function (t) { return '<a class="sp-tag" href="' + esc(specHref(t.p, t.id)) + '">' + esc(t.n) + "</a>"; }).join('<span class="sp-dot" aria-hidden="true">·</span>')
    + ' <span class="sp-cnt">(' + esc(countLabel) + ")</span></div>";
}

// DoP Profile: Craft Footprint 4-column summary + Digital vs Film split + collected whyChosen quotes
function dopCraftFootprintHTML(name, onLoaded) {
  if (!CRAFT.loaded) {
    loadCraftData(onLoaded);
    return "";
  }
  var d = dopCraftOf(name);
  if (!d || !d.filmCount) return "";
  var col = function (title, pillar, arr) {
    if (!arr || !arr.length) return '<div class="sp-fp-col"><h3>' + esc(title) + '</h3><p class="sm mute">No recorded data</p></div>';
    var max = arr[0].count || 1;
    return '<div class="sp-fp-col"><h3>' + esc(title) + '</h3><ul class="sp-bars">'
      + arr.slice(0, 4).map(function (x) {
        var w = Math.max(12, Math.round((x.count / max) * 100));
        return '<li><a href="' + esc(specHref(pillar, x.id)) + '"><span class="sp-bn">' + esc(x.name) + '</span><span class="sp-bc">' + x.count + '</span></a><div class="sp-bt"><i style="width:' + w + '%"></i></div></li>';
      }).join("") + "</ul></div>";
  };
  var df = d.digitalVsFilm || { digital: 0, film: 0, pctDigital: 0, pctFilm: 0 };
  var splitHTML = (df.digital + df.film > 0)
    ? '<div class="sp-split-row"><span class="sp-sl">Digital vs. Film</span><div class="sp-sbar"><i class="sp-sa" style="width:' + df.pctDigital + '%"></i><i class="sp-sb" style="width:' + df.pctFilm + '%"></i></div><span class="sp-sv">Digital ' + df.pctDigital + "% (" + df.digital + ") · Film " + df.pctFilm + "% (" + df.film + ")</span></div>"
    : "";
  var quotes = (d.whyChosen || []).filter(function (q) { return q && q.quote && safeUrl(q.sourceUrl); });
  var quotesHTML = quotes.length
    ? '<div class="sp-fp-q"><h3>In their words on gear</h3><ul>' + quotes.slice(0, 4).map(function (q) {
      return '<li><blockquote>“' + esc(q.quote) + '”</blockquote><p class="sm">— <i>' + esc(q.filmTitle || "") + "</i>" + (q.year ? " (" + q.year + ")" : "") + ' · <a href="' + esc(safeUrl(q.sourceUrl)) + '" target="_blank" rel="noopener noreferrer">' + esc(q.sourceName || "Source") + " ↗</a></p></li>";
    }).join("") + "</ul></div>"
    : "";
  var note = d.isSignature
    ? "Signature kit across " + d.filmCount + " tracked films"
    : "Recorded in " + d.filmCount + (d.filmCount === 1 ? " film" : " films");
  return '<div class="sp-fp"><p class="sm mute">' + esc(note) + "</p>"
    + splitHTML
    + '<div class="sp-fp-grid">'
    + col("Cameras", "cameras", d.topCameras)
    + col("Lens Families", "lenses", d.topLenses)
    + col("Aspect Ratios", "aspectRatios", d.topAspectRatios)
    + col("Film Negatives", "negatives", d.topNegatives)
    + "</div>" + quotesHTML + "</div>";
}

// Film Cards (#techniques / #releases / #festivals): subtle clickable spec chips (uses .sp-chips, NOT .chips)
function filmCraftChipsHTML(film, onLoaded) {
  if (!CRAFT.loaded) {
    loadCraftData(onLoaded);
    return "";
  }
  var cf = findCraftFilm(film);
  if (!cf) return "";
  var chips = [];
  (cf.cameras || []).slice(0, 2).forEach(function (id) { chips.push({ p: "cameras", id: id, n: itemName("cameras", id) }); });
  (cf.lenses || []).slice(0, 2).forEach(function (id) { chips.push({ p: "lenses", id: id, n: itemName("lenses", id) }); });
  if (cf.aspectRatio) chips.push({ p: "aspectRatios", id: cf.aspectRatio, n: itemName("aspectRatios", cf.aspectRatio) });
  (cf.negatives || []).slice(0, 1).forEach(function (id) { chips.push({ p: "negatives", id: id, n: itemName("negatives", id) }); });
  if (!chips.length) return "";
  return '<div class="sp-chips" aria-label="Technical specs">'
    + chips.map(function (c) { return '<a class="sp-chip" href="' + esc(specHref(c.p, c.id)) + '">' + esc(c.n) + "</a>"; }).join("")
    + "</div>";
}

export { CRAFT, PILLAR_SLUG, SLUG_PILLAR, specHref, normAspectSlug, loadCraftData, findCraftFilm, itemName, dopCraftOf, dopSignatureHTML, dopCraftFootprintHTML, filmCraftChipsHTML };
