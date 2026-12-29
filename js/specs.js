// specs.js: Specs (#specs) tab — Trends & Stats, Cameras, Lenses (+ Filters), Aspect Ratios (Compare Studio + Full Screen),
// Film Negatives, standalone 9-subcategory Lighting Library (with Quick Compare), and Shared Slide-Over Side Drawer.
// Zero external dependencies; pure HTML/CSS/JS + inline SVG.
import { $, esc, norm, safeUrl, slug, ui } from "./state.js";
import { CRAFT, SLUG_PILLAR, loadCraftData, specHref, normAspectSlug } from "./craftdata.js";

var SUBTABS = [
  ["stats", "Trends & Stats"],
  ["cameras", "Cameras"],
  ["lenses", "Lenses"],
  ["aspects", "Aspect Ratios"],
  ["negatives", "Film Negatives"],
  ["lighting", "Lighting"]
];

var RATIO_NOTES = {
  "1-33": { feel: "Intimate, vertical, archival portrait feel.", space: "Tight horizontal edges emphasize posture, height, and claustrophobic framing.", pairing: "35mm/16mm spherical primes, 28–50mm.", cue: "Choose for period authenticity, subjective isolation, or towering interiors." },
  "1-37": { feel: "Classic Academy cinema balance with human-scale warmth.", space: "Generous headroom for eye-level blocking and vertical architecture.", pairing: "Spherical vintage primes (Speed Panchro, Baltar) on 35mm.", cue: "Choose for character-driven intimacy and classical theatrical staging." },
  "1-50": { feel: "Still-photography 3:2 poise; VistaVision clarity.", space: "Balanced horizontal and vertical planes for architectural compositions.", pairing: "VistaVision 8-perf 35mm or Full Frame spherical lenses.", cue: "Choose when you want photographic elegance without heavy letterboxing." },
  "1-66": { feel: "European arthouse poise between Academy and Flat.", space: "Holds single-subject intimacy while allowing two-shots room to breathe.", pairing: "Super 16mm / 35mm spherical primes (Cooke, Zeiss).", cue: "Choose for naturalistic drama and restrained negative space." },
  "1-78": { feel: "Full-bleed 16:9 immediacy; zero letterboxing on modern displays.", space: "Neutral commercial canvas adaptable to both close-ups and medium wides.", pairing: "Modern spherical digital sensors (ALEXA, VENICE).", cue: "Choose for streaming-native immediacy and unobtrusive framing." },
  "1-85": { feel: "Theatrical Flat standard: natural, observational, versatile.", space: "Strong vertical headroom for faces and doors while keeping ensemble clarity.", pairing: "Spherical S35 or Large Format primes (24–75mm).", cue: "Choose when dialogue, eye-line geometry, and human presence lead the story." },
  "2-00": { feel: "Univisium bridge: cinematic sweep without Scope's vertical squeeze.", space: "Slightly wider than 16:9 while preserving vertical headroom on tall subjects.", pairing: "Large Format digital + modern spherical primes.", cue: "Choose for prestige cinema/streaming hybrids seeking refined width." },
  "2-20": { feel: "70mm 5-perf grandeur: expansive yet grounded vertically.", space: "Commanding horizontal scale with lush vertical depth for landscapes and crowds.", pairing: "65mm film / ALEXA 65 with medium-format spherical glass.", cue: "Choose for epic physical scale and tactile large-format depth." },
  "2-39": { feel: "Widescreen Scope: mythic, horizontal, enveloping.", space: "Wide negative space separates characters or links subject to environment.", pairing: "2x Anamorphic lenses (Panavision, Cooke, Hawk) or cropped LF.", cue: "Choose for kinetic horizontal movement, landscapes, and visual separation." },
  "2-76": { feel: "Ultra Panavision 70: monumental panoramic horizon.", space: "Extreme horizontal canvas built for vast vistas and multi-plane staging.", pairing: "65mm + 1.25x Ultra Panatar anamorphic optics.", cue: "Choose for sweeping historical or architectural epics." },
  "variable": { feel: "Shifting canvas: dynamically expands scale for key sequences.", space: "Transitions between restrained Scope and towering 1.43:1 / 1.90:1 IMAX frames.", pairing: "IMAX 15/70 or dual-format digital packages.", cue: "Choose when narrative shifts justify changing the frame's physical boundaries." }
};

var SP = {
  tab: "stats",
  slice: "currentYear",
  camF: "all",
  lensF: "all",
  negF: "all",
  lightSub: "all",
  lightQ: "",
  compareIds: [],
  compareOpen: false,
  // Aspect Ratio Compare Studio state
  arA: "1-85",
  arB: "2-39",
  arC: "",
  arMode: "overlay", // overlay | height | width
  arGrid: "off", // off | thirds | center | golden
  arStillIdx: 0,
  arShowB: true,
  // Drawer state
  drawer: null, // { pillar, id, prevHash, scrollY }
  fsTimer: 0,
  bound: false
};

function escAttr(s) { return esc(String(s == null ? "" : s)); }

/* ---------- Verified Image + Inline Technical SVG Renderer ---------- */
function inlineTechSVG(pillar, item, img) {
  var fb = (img && img.fallback) || img || {};
  var vis = (item && item.visual) || {};
  var hex = fb.swatchHex || vis.swatchHex || (item && item.specs && item.specs.swatchHex) || "";
  var stopLoss = fb.stopLoss || vis.stopLoss || (item && item.specs && item.specs.stopLoss) || "";
  var diffGrade = fb.diffGrade || vis.diffGrade || "";
  var lee = item && item.specs && item.specs.leeCode;
  var rosco = item && item.specs && item.specs.roscoCode;

  if (pillar === "lighting" && item && item.subcategory === "gels") {
    var fill = hex || "#e57f2d";
    var code = [lee ? "L" + lee : "", rosco ? "R" + rosco : ""].filter(Boolean).join(" / ");
    return '<svg class="sp-svg" viewBox="0 0 240 135" role="img" aria-label="' + escAttr(item.name) + ' gel swatch">'
      + '<rect x="10" y="10" width="220" height="115" rx="6" fill="' + escAttr(fill) + '" fill-opacity="0.88" stroke="currentColor" stroke-opacity="0.22"/>'
      + '<rect x="10" y="88" width="220" height="37" rx="0" fill="rgba(0,0,0,0.48)"/>'
      + '<text x="20" y="108" fill="#ffffff" font-family="var(--f-mono)" font-size="11" font-weight="600">' + esc(code || "GEL") + '</text>'
      + (stopLoss ? '<text x="220" y="108" text-anchor="end" fill="#ffffff" font-family="var(--f-mono)" font-size="10.5">' + esc(stopLoss) + "</text>" : "")
      + "</svg>";
  }

  if (pillar === "lighting" && item && (item.subcategory === "frames-rags" || diffGrade)) {
    var bg = hex || "#e9ecef";
    var label = diffGrade || stopLoss || "DIFFUSION";
    return '<svg class="sp-svg" viewBox="0 0 240 135" role="img" aria-label="' + escAttr(item.name) + ' diagram">'
      + '<rect x="14" y="14" width="212" height="107" rx="4" fill="' + escAttr(bg) + '" fill-opacity="0.28" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.5" stroke-dasharray="5 3"/>'
      + '<line x1="14" y1="14" x2="226" y2="121" stroke="currentColor" stroke-opacity="0.16"/>'
      + '<line x1="226" y1="14" x2="14" y2="121" stroke="currentColor" stroke-opacity="0.16"/>'
      + '<text x="120" y="72" text-anchor="middle" fill="currentColor" font-family="var(--f-mono)" font-size="12" font-weight="600">' + esc(label) + "</text>"
      + "</svg>";
  }

  if (pillar === "aspectRatios") {
    var num = (item && item.numeric) || 1.85;
    var maxW = 180, maxH = 92;
    var w = maxW, h = Math.round(maxW / num);
    if (h > maxH) { h = maxH; w = Math.round(maxH * num); }
    var x = Math.round((240 - w) / 2), y = Math.round((135 - h) / 2);
    return '<svg class="sp-svg" viewBox="0 0 240 135" role="img" aria-label="' + escAttr(item ? item.name : "Aspect ratio") + '">'
      + '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="2" fill="var(--brand)" fill-opacity="0.14" stroke="var(--brand)" stroke-width="2"/>'
      + '<text x="120" y="72" text-anchor="middle" fill="currentColor" font-family="var(--f-mono)" font-size="15" font-weight="700">' + esc(item ? item.name : "Ratio") + "</text>"
      + "</svg>";
  }

  if (pillar === "negatives") {
    var isBw = item && /black & white/i.test(item.colorType || "");
    var stockFill = isBw ? "#55575a" : "#b86b2b";
    return '<svg class="sp-svg" viewBox="0 0 240 135" role="img" aria-label="' + escAttr(item ? item.name : "Film stock") + '">'
      + '<rect x="16" y="16" width="208" height="103" rx="4" fill="' + stockFill + '" fill-opacity="0.22" stroke="currentColor" stroke-opacity="0.35"/>'
      + '<g fill="currentColor" fill-opacity="0.38">'
      + [28, 60, 92, 124, 156, 188].map(function (px) { return '<rect x="' + px + '" y="22" width="14" height="8" rx="1.5"/><rect x="' + px + '" y="105" width="14" height="8" rx="1.5"/>'; }).join("")
      + "</g>"
      + '<text x="120" y="66" text-anchor="middle" fill="currentColor" font-family="var(--f-mono)" font-size="14" font-weight="700">EI ' + esc(item && item.ei != null ? item.ei : "—") + "</text>"
      + '<text x="120" y="86" text-anchor="middle" fill="var(--mute)" font-family="var(--f-mono)" font-size="10.5">' + esc(item && item.balance ? item.balance : "Motion Picture Stock") + "</text>"
      + "</svg>";
  }

  if (pillar === "lenses" || pillar === "lensFilters") {
    var isAnam = item && item.optics === "Anamorphic";
    return '<svg class="sp-svg" viewBox="0 0 240 135" role="img" aria-label="' + escAttr(item ? item.name : "Optics") + '">'
      + '<circle cx="120" cy="67" r="44" fill="none" stroke="currentColor" stroke-opacity="0.32" stroke-width="2"/>'
      + '<ellipse cx="120" cy="67" rx="' + (isAnam ? 18 : 28) + '" ry="28" fill="var(--film)" fill-opacity="0.18" stroke="var(--film)" stroke-width="1.8"/>'
      + '<circle cx="120" cy="67" r="10" fill="currentColor" fill-opacity="0.22"/>'
      + '<text x="120" y="124" text-anchor="middle" fill="var(--mute)" font-family="var(--f-mono)" font-size="10">' + esc(isAnam ? "ANAMORPHIC" : pillar === "lensFilters" ? "OPTICAL FILTER" : "SPHERICAL") + "</text>"
      + "</svg>";
  }

  if (pillar === "cameras") {
    return '<svg class="sp-svg" viewBox="0 0 240 135" role="img" aria-label="' + escAttr(item ? item.name : "Cinema camera") + '">'
      + '<rect x="52" y="34" width="112" height="68" rx="6" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-opacity="0.38" stroke-width="2"/>'
      + '<rect x="164" y="50" width="24" height="36" rx="3" fill="currentColor" fill-opacity="0.15" stroke="currentColor" stroke-opacity="0.38" stroke-width="1.5"/>'
      + '<rect x="70" y="20" width="52" height="14" rx="3" fill="currentColor" fill-opacity="0.18"/>'
      + '<text x="108" y="72" text-anchor="middle" fill="currentColor" font-family="var(--f-mono)" font-size="11" font-weight="600">' + esc(item && item.sensorClass ? item.sensorClass : "CINEMA") + "</text>"
      + "</svg>";
  }

  // Generic lighting / control / grip SVG
  return '<svg class="sp-svg" viewBox="0 0 240 135" role="img" aria-label="' + escAttr(item ? item.name : "Lighting gear") + '">'
    + '<circle cx="120" cy="58" r="24" fill="var(--warn)" fill-opacity="0.18" stroke="var(--warn)" stroke-width="1.8"/>'
    + '<line x1="120" y1="22" x2="120" y2="30" stroke="var(--warn)" stroke-width="2"/>'
    + '<line x1="84" y1="58" x2="92" y2="58" stroke="var(--warn)" stroke-width="2"/>'
    + '<line x1="148" y1="58" x2="156" y2="58" stroke="var(--warn)" stroke-width="2"/>'
    + '<text x="120" y="108" text-anchor="middle" fill="var(--mute)" font-family="var(--f-mono)" font-size="10.5">' + esc((item && item.brand) || "LIGHTING") + "</text>"
    + "</svg>";
}

function mediaThumbHTML(pillar, item, showCaption) {
  var key = pillar + ":" + item.id;
  var img = (CRAFT.images && CRAFT.images.items && CRAFT.images.items[key]) || (item.image || null);
  var url = img && safeUrl(img.thumbUrl || img.url);
  var svg = inlineTechSVG(pillar, item, img);
  if (!url) return '<div class="sp-media">' + svg + "</div>";
  var cap = showCaption && img.attribution
    ? '<figcaption class="sp-cap">' + esc(img.attribution) + "</figcaption>"
    : "";
  return '<figure class="sp-media sp-hasimg">'
    + '<img src="' + escAttr(url) + '" alt="' + escAttr(item.name) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-sp-fb="1">'
    + '<div class="sp-fb" hidden>' + svg + "</div>"
    + cap + "</figure>";
}

/* ---------- Usage Counts & Helpers ---------- */
function seasonCountOf(pillar, id) {
  var cur = CRAFT.stats && CRAFT.stats.slices && CRAFT.stats.slices.currentYear && CRAFT.stats.slices.currentYear.rankings;
  var list = cur && cur[pillar];
  if (!Array.isArray(list)) return 0;
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].count || 0;
  return 0;
}

function totalCountOf(pillar, id) {
  var entry = CRAFT.links && CRAFT.links.byItem && CRAFT.links.byItem[pillar + ":" + id];
  return entry ? (entry.filmCount || 0) : 0;
}

function profileOf(pillar, id) {
  return (CRAFT.profiles && CRAFT.profiles.items && CRAFT.profiles.items[pillar + ":" + id]) || null;
}

function findItem(pillar, id) {
  var cat = CRAFT.catalog || {};
  if (pillar === "lighting") {
    var subs = (CRAFT.lighting && CRAFT.lighting.subcategories) || [];
    for (var i = 0; i < subs.length; i++) {
      var list = subs[i].items || [];
      for (var j = 0; j < list.length; j++) if (list[j].id === id) return list[j];
    }
    var bySub = cat.lighting || {};
    var ks = Object.keys(bySub);
    for (var k = 0; k < ks.length; k++) {
      var arr = bySub[ks[k]] || [];
      for (var m = 0; m < arr.length; m++) if (arr[m].id === id) return arr[m];
    }
    return null;
  }
  var normId = pillar === "aspectRatios" ? normAspectSlug(id) : id;
  var items = cat[pillar] || [];
  for (var x = 0; x < items.length; x++) if (items[x].id === normId) return items[x];
  return null;
}

function allLinkedStills() {
  var films = (CRAFT.links && CRAFT.links.films) || [];
  var out = [];
  films.forEach(function (f) {
    if (f.backdropPath && f.backdropPath.indexOf("/") === 0) {
      out.push({ title: f.title, year: f.year, dop: f.dop, url: "https://image.tmdb.org/t/p/w780" + f.backdropPath });
    }
  });
  return out;
}

/* ---------- 4A. Trends & Stats ---------- */
function sliceOptions() {
  var curY = (CRAFT.stats && CRAFT.stats.currentYear) || new Date().getFullYear();
  return [
    ["currentYear", curY + " Season"],
    ["previousYears", "Previous Years"],
    ["allTime", "All-Time"],
    ["awards:oscars", "Oscars"],
    ["awards:asc", "ASC"],
    ["awards:bafta", "BAFTA"],
    ["awards:bsc", "BSC"],
    ["festivals:cannes", "Cannes"],
    ["festivals:venice", "Venice"],
    ["festivals:sundance", "Sundance"],
    ["festivals:berlinale", "Berlinale"],
    ["festivals:tiff", "TIFF"]
  ];
}

function getSliceData(key) {
  var sl = (CRAFT.stats && CRAFT.stats.slices) || {};
  if (key.indexOf("awards:") === 0) return (sl.awards && sl.awards[key.slice(7)]) || null;
  if (key.indexOf("festivals:") === 0) return (sl.festivals && sl.festivals[key.slice(10)]) || null;
  return sl[key] || null;
}

function renderTrendsTab() {
  var opts = sliceOptions();
  var data = getSliceData(SP.slice) || { sampleSize: { filmsWithData: 0, totalFilmsInSlice: 0 }, rankings: {}, splits: {} };
  var ss = data.sampleSize || { filmsWithData: 0, totalFilmsInSlice: 0 };
  var sp = data.splits || {};

  var pills = '<div class="pills sp-slices" role="group" aria-label="Statistics slice">'
    + opts.map(function (o) {
      return '<button type="button" class="pill" data-spslice="' + escAttr(o[0]) + '" aria-pressed="' + (SP.slice === o[0] ? "true" : "false") + '">' + esc(o[1]) + "</button>";
    }).join("") + "</div>";

  var splitRow = function (label, aName, aPct, aN, bName, bPct, bN) {
    var empty = (aN + bN) === 0;
    return '<div class="sp-split-card"><div class="sp-split-top"><b>' + esc(label) + '</b><span class="sm mute">'
      + (empty ? "No recorded split" : esc(aName + " " + aPct + "% (" + aN + ") · " + bName + " " + bPct + "% (" + bN + ")"))
      + '</span></div><div class="sp-sbar">'
      + '<i class="sp-sa" style="width:' + (empty ? 50 : aPct) + '%"></i>'
      + '<i class="sp-sb" style="width:' + (empty ? 50 : bPct) + '%"></i>'
      + "</div></div>";
  };

  var rankCard = function (title, pillar, arr) {
    var list = Array.isArray(arr) ? arr.slice(0, 8) : [];
    var max = (list[0] && list[0].count) || 1;
    return '<section class="sp-stat-box"><h3>' + esc(title) + '</h3>'
      + (list.length
        ? '<ul class="sp-bars">' + list.map(function (x) {
          var w = Math.max(10, Math.round((x.count / max) * 100));
          return '<li><button type="button" class="sp-barbtn" data-spopen="' + escAttr(pillar + ":" + x.id) + '"><span class="sp-bn">' + esc(x.name) + '</span><span class="sp-bc">' + x.count + '</span></button><div class="sp-bt"><i style="width:' + w + '%"></i></div></li>';
        }).join("") + "</ul>"
        : '<p class="sm mute">No films with verified data in this slice yet.</p>')
      + "</section>";
  };

  var df = sp.digitalVsFilm || { digital: 0, film: 0, pctDigital: 0, pctFilm: 0 };
  var as = sp.anamorphicVsSpherical || { anamorphic: 0, spherical: 0, pctAnamorphic: 0, pctSpherical: 0 };
  var lf = sp.largeFormatVsS35 || { largeFormat: 0, super35: 0, pctLargeFormat: 0, pctSuper35: 0 };

  return pills
    + '<p class="sp-sample">Sample size: <b>n = ' + ss.filmsWithData + " / " + ss.totalFilmsInSlice + " films with data</b></p>"
    + '<div class="sp-splits">'
    + splitRow("Digital vs. Film", "Digital", df.pctDigital, df.digital, "Film", df.pctFilm, df.film)
    + splitRow("Anamorphic vs. Spherical", "Anamorphic", as.pctAnamorphic, as.anamorphic, "Spherical", as.pctSpherical, as.spherical)
    + splitRow("Large Format vs. Super 35", "Large Format", lf.pctLargeFormat, lf.largeFormat, "Super 35", lf.pctSuper35, lf.super35)
    + "</div>"
    + '<div class="sp-rank-grid">'
    + rankCard("Top Cameras", "cameras", data.rankings && data.rankings.cameras)
    + rankCard("Top Lens Families", "lenses", data.rankings && data.rankings.lenses)
    + rankCard("Top Aspect Ratios", "aspectRatios", data.rankings && data.rankings.aspectRatios)
    + rankCard("Top Film Negatives", "negatives", data.rankings && data.rankings.negatives)
    + "</div>";
}

/* ---------- 4B. Cameras, Lenses (+ Filters), Film Negatives ---------- */
function sortByUsage(pillar, list) {
  return list.slice().sort(function (a, b) {
    return seasonCountOf(pillar, b.id) - seasonCountOf(pillar, a.id)
      || totalCountOf(pillar, b.id) - totalCountOf(pillar, a.id)
      || a.name.localeCompare(b.name, "en");
  });
}

function itemCardHTML(pillar, item, badgeText, trait) {
  var sc = seasonCountOf(pillar, item.id);
  var tc = totalCountOf(pillar, item.id);
  var prof = profileOf(pillar, item.id);
  var line = trait || (prof && prof.character) || (prof && prof.summary) || "";
  return '<article class="sp-card">'
    + '<button type="button" class="sp-card-btn" data-spopen="' + escAttr(pillar + ":" + item.id) + '">'
    + mediaThumbHTML(pillar, item, false)
    + '<div class="sp-cb">'
    + '<div class="sp-ctop"><span class="sp-brand">' + esc(item.brand || "") + '</span>' + (badgeText ? '<span class="sp-badge">' + esc(badgeText) + "</span>" : "") + "</div>"
    + '<h3>' + esc(item.name) + "</h3>"
    + '<p class="sp-usage">' + sc + " this season · " + tc + " total</p>"
    + (line ? '<p class="sp-trait">' + esc(line) + "</p>" : "")
    + "</div></button></article>";
}

function renderCamerasTab() {
  var filters = [["all", "All"], ["digital", "Digital"], ["film", "Film (16/35/65mm)"], ["lf", "Large Format"], ["s35", "Super 35"]];
  var list = (CRAFT.catalog && CRAFT.catalog.cameras) || [];
  var filtered = sortByUsage("cameras", list.filter(function (c) {
    if (SP.camF === "digital") return c.format === "Digital";
    if (SP.camF === "film") return /film/i.test(c.format || "");
    if (SP.camF === "lf") return c.sensorClass === "Large Format" || c.sensorClass === "65mm";
    if (SP.camF === "s35") return c.sensorClass === "Super 35";
    return true;
  }));
  return '<div class="pills" role="group" aria-label="Filter cameras">'
    + filters.map(function (f) { return '<button type="button" class="pill" data-spcam="' + f[0] + '" aria-pressed="' + (SP.camF === f[0] ? "true" : "false") + '">' + esc(f[1]) + "</button>"; }).join("")
    + '</div><div class="sp-grid">'
    + filtered.map(function (c) { return itemCardHTML("cameras", c, [c.format, c.sensorClass].filter(Boolean).join(" · "), c.specs && c.specs.resolution ? c.specs.resolution + (c.specs.dynamicRange ? " · " + c.specs.dynamicRange : "") : ""); }).join("")
    + "</div>";
}

function renderLensesTab() {
  var filters = [["all", "All"], ["spherical", "Spherical"], ["anamorphic", "Anamorphic"], ["modern", "Modern"], ["vintage", "Vintage"], ["filters", "Lens Filters"]];
  var lenses = (CRAFT.catalog && CRAFT.catalog.lenses) || [];
  var lFilters = (CRAFT.catalog && CRAFT.catalog.lensFilters) || [];
  var pills = '<div class="pills" role="group" aria-label="Filter lenses and optical filters">'
    + filters.map(function (f) { return '<button type="button" class="pill" data-splens="' + f[0] + '" aria-pressed="' + (SP.lensF === f[0] ? "true" : "false") + '">' + esc(f[1]) + "</button>"; }).join("")
    + "</div>";

  if (SP.lensF === "filters") {
    return pills + '<div class="sp-grid">'
      + sortByUsage("lensFilters", lFilters).map(function (f) { return itemCardHTML("lensFilters", f, f.category || "Filter", ""); }).join("")
      + "</div>";
  }

  var filtered = sortByUsage("lenses", lenses.filter(function (l) {
    if (SP.lensF === "spherical") return l.optics === "Spherical";
    if (SP.lensF === "anamorphic") return l.optics === "Anamorphic";
    if (SP.lensF === "modern") return l.era === "Modern";
    if (SP.lensF === "vintage") return l.era === "Vintage";
    return true;
  }));

  var html = pills + '<div class="sp-grid">'
    + filtered.map(function (l) { return itemCardHTML("lenses", l, [l.optics, l.era].filter(Boolean).join(" · "), l.coverage ? "Coverage: " + l.coverage + (l.squeeze && l.squeeze !== "1x" ? " · " + l.squeeze + " squeeze" : "") : ""); }).join("")
    + "</div>";

  if (SP.lensF === "all" && lFilters.length) {
    html += '<h3 class="sp-subh">Optical Lens Filters</h3><div class="sp-grid">'
      + sortByUsage("lensFilters", lFilters).map(function (f) { return itemCardHTML("lensFilters", f, f.category || "Filter", ""); }).join("")
      + "</div>";
  }
  return html;
}

function renderNegativesTab() {
  var filters = [["all", "All"], ["color", "Color Negative"], ["bw", "B&W"], ["reversal", "Reversal"], ["16mm", "16mm"], ["35mm", "35mm"], ["65mm", "65mm"]];
  var list = (CRAFT.catalog && CRAFT.catalog.negatives) || [];
  var filtered = sortByUsage("negatives", list.filter(function (n) {
    if (SP.negF === "color") return /color negative/i.test(n.colorType || "");
    if (SP.negF === "bw") return /black & white/i.test(n.colorType || "");
    if (SP.negF === "reversal") return /reversal/i.test(n.colorType || "");
    if (SP.negF === "16mm" || SP.negF === "35mm" || SP.negF === "65mm") return (n.gauges || []).indexOf(SP.negF) > -1;
    return true;
  }));
  return '<div class="pills" role="group" aria-label="Filter film negatives">'
    + filters.map(function (f) { return '<button type="button" class="pill" data-spneg="' + f[0] + '" aria-pressed="' + (SP.negF === f[0] ? "true" : "false") + '">' + esc(f[1]) + "</button>"; }).join("")
    + '</div><div class="sp-grid">'
    + filtered.map(function (n) { return itemCardHTML("negatives", n, n.colorType || "Film", "EI " + (n.ei || "—") + " · " + (n.balance || "") + (n.gauges ? " · " + n.gauges.join("/") : "")); }).join("")
    + "</div>";
}

/* ---------- 4C. Aspect Ratios — Compare Studio + Full Screen Cinema Mode ---------- */
function gridOverlaySVG(mode) {
  if (mode === "thirds") {
    return '<svg class="sp-ar-grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">'
      + '<line x1="33.33" y1="0" x2="33.33" y2="100"/><line x1="66.66" y1="0" x2="66.66" y2="100"/>'
      + '<line x1="0" y1="33.33" x2="100" y2="33.33"/><line x1="0" y1="66.66" x2="100" y2="66.66"/></svg>';
  }
  if (mode === "center") {
    return '<svg class="sp-ar-grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">'
      + '<line x1="50" y1="0" x2="50" y2="100"/><line x1="0" y1="50" x2="100" y2="50"/>'
      + '<circle cx="50" cy="50" r="4" fill="none"/></svg>';
  }
  if (mode === "golden") {
    return '<svg class="sp-ar-grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">'
      + '<line x1="38.2" y1="0" x2="38.2" y2="100"/><line x1="61.8" y1="0" x2="61.8" y2="100"/>'
      + '<line x1="0" y1="38.2" x2="100" y2="38.2"/><line x1="0" y1="61.8" x2="100" y2="61.8"/></svg>';
  }
  return "";
}

function renderCompareCanvas(ratios) {
  var getR = function (id) { return ratios.filter(function (r) { return r.id === id; })[0] || { id: id, name: id, numeric: 1.85, commonName: "" }; };
  var rA = getR(SP.arA);
  var rB = getR(SP.arB);
  var rC = SP.arC ? getR(SP.arC) : null;
  var nA = rA.numeric || 1.85;
  var nB = rB.numeric || 2.39;
  var nC = rC ? (rC.numeric || 1.66) : 0;

  var stills = allLinkedStills();
  var still = stills.length ? stills[SP.arStillIdx % stills.length] : null;
  var bgStyle = still ? ' style="background-image:url(\'' + escAttr(still.url) + '\')"' : "";

  if (SP.arMode === "overlay") {
    var boxW = 100, boxH = 100;
    // Inside Ratio A matte (aspect-ratio: nA), draw Ratio B centered with exact relative geometry
    var bW = nB >= nA ? 100 : (nB / nA) * 100;
    var bH = nB >= nA ? (nA / nB) * 100 : 100;
    var cHTML = "";
    if (rC) {
      var cW = nC >= nA ? 100 : (nC / nA) * 100;
      var cH = nC >= nA ? (nA / nC) * 100 : 100;
      cHTML = '<div class="sp-ar-ov sp-ar-ovc" style="width:' + cW.toFixed(2) + '%;height:' + cH.toFixed(2) + '%"><span>C: ' + esc(rC.name) + "</span></div>";
    }
    return '<div class="sp-ar-stage" data-mode="overlay">'
      + '<div class="sp-ar-matte" style="aspect-ratio:' + nA + '"' + bgStyle + ">"
      + '<span class="sp-ar-lbl">A: ' + esc(rA.name + " · " + rA.commonName) + "</span>"
      + (SP.arShowB ? '<div class="sp-ar-ov" style="width:' + bW.toFixed(2) + '%;height:' + bH.toFixed(2) + '%"><span>B: ' + esc(rB.name) + "</span></div>" : "")
      + cHTML
      + gridOverlaySVG(SP.arGrid)
      + "</div>"
      + (still ? '<p class="sp-still-cap">Still: <i>' + esc(still.title) + "</i>" + (still.year ? " (" + still.year + ")" : "") + (still.dop ? " · DoP: " + esc(still.dop) : "") + "</p>" : "")
      + "</div>";
  }

  var active = [rA, rB].concat(rC ? [rC] : []);
  if (SP.arMode === "height") {
    var maxN = Math.max.apply(null, active.map(function (r) { return r.numeric || 1.85; }));
    return '<div class="sp-ar-stage sp-ar-stack" data-mode="height">'
      + active.map(function (r, idx) {
        var n = r.numeric || 1.85;
        var wPct = Math.round((n / maxN) * 100);
        return '<div class="sp-ar-item"><div class="sp-ar-box sp-ar-c' + idx + '" style="width:' + wPct + '%;aspect-ratio:' + n + '"' + bgStyle + '>'
          + '<span class="sp-ar-lbl">' + ["A", "B", "C"][idx] + ": " + esc(r.name) + "</span>" + gridOverlaySVG(SP.arGrid) + "</div></div>";
      }).join("") + "</div>";
  }

  // Common Width
  return '<div class="sp-ar-stage sp-ar-stack" data-mode="width">'
    + active.map(function (r, idx) {
      var n = r.numeric || 1.85;
      return '<div class="sp-ar-item"><div class="sp-ar-box sp-ar-c' + idx + '" style="width:100%;max-width:460px;aspect-ratio:' + n + '"' + bgStyle + '>'
        + '<span class="sp-ar-lbl">' + ["A", "B", "C"][idx] + ": " + esc(r.name) + "</span>" + gridOverlaySVG(SP.arGrid) + "</div></div>";
    }).join("") + "</div>";
}

function renderAspectsTab() {
  var ratios = (CRAFT.catalog && CRAFT.catalog.aspectRatios) || [];
  var stills = allLinkedStills();
  var optHTML = function (sel, allowNone) {
    return (allowNone ? '<option value="">None</option>' : "")
      + ratios.map(function (r) {
        return '<option value="' + escAttr(r.id) + '"' + (sel === r.id ? " selected" : "") + ">" + esc(r.name + " — " + r.commonName) + "</option>";
      }).join("");
  };
  var noteA = RATIO_NOTES[SP.arA] || RATIO_NOTES["1-85"];
  var noteB = RATIO_NOTES[SP.arB] || RATIO_NOTES["2-39"];
  var rA = findItem("aspectRatios", SP.arA) || { name: SP.arA, commonName: "" };
  var rB = findItem("aspectRatios", SP.arB) || { name: SP.arB, commonName: "" };

  var studio = '<section class="sp-studio" id="spStudio" aria-label="Aspect Ratio Compare Studio">'
    + '<div class="sp-studio-head"><div><h3>Aspect Ratio Compare Studio</h3><p class="sm mute">Compare framing geometry, headroom, and horizontal expansion</p></div>'
    + '<div class="sp-studio-act">'
    + (stills.length > 1 ? '<button type="button" class="btn" id="spNextStill">Next still (' + ((SP.arStillIdx % stills.length) + 1) + "/" + stills.length + ")</button>" : "")
    + '<button type="button" class="btn sp-fsbtn" id="spFsBtn">Full Screen Cinema</button>'
    + "</div></div>"
    + '<div class="sp-studio-bar">'
    + '<label>Ratio A <select id="spArA">' + optHTML(SP.arA, false) + "</select></label>"
    + '<label>Ratio B <select id="spArB">' + optHTML(SP.arB, false) + "</select></label>"
    + '<label>Ratio C (optional) <select id="spArC">' + optHTML(SP.arC, true) + "</select></label>"
    + '<div class="sp-seg" role="group" aria-label="Comparison mode">'
    + [["overlay", "Overlay"], ["height", "Common Height"], ["width", "Common Width"]].map(function (m) {
      return '<button type="button" data-armode="' + m[0] + '" aria-pressed="' + (SP.arMode === m[0] ? "true" : "false") + '">' + esc(m[1]) + "</button>";
    }).join("") + "</div>"
    + '<div class="sp-seg" role="group" aria-label="Composition grid">'
    + [["off", "Grid: Off"], ["thirds", "Thirds"], ["center", "Center"], ["golden", "Golden"]].map(function (g) {
      return '<button type="button" data-argrid="' + g[0] + '" aria-pressed="' + (SP.arGrid === g[0] ? "true" : "false") + '">' + esc(g[1]) + "</button>";
    }).join("") + "</div>"
    + "</div>"
    + '<div class="sp-fs-hud" id="spFsHud" hidden><span>←/→ Ratio A · O Overlay B · G Grid · Space Still · Esc Exit</span><button type="button" class="btn" id="spFsExit">Exit Full Screen</button></div>'
    + renderCompareCanvas(ratios)
    + '<div class="sp-decision">'
    + '<div class="sp-dec-col"><h4>Ratio A · ' + esc(rA.name) + ' <span>' + esc(rA.commonName) + "</span></h4>"
    + '<dl><dt>Psychological feel</dt><dd>' + esc(noteA.feel) + '</dd><dt>Blocking &amp; negative space</dt><dd>' + esc(noteA.space) + '</dd><dt>Typical pairings</dt><dd>' + esc(noteA.pairing) + '</dd><dt>Decision cue</dt><dd>' + esc(noteA.cue) + "</dd></dl></div>"
    + '<div class="sp-dec-col"><h4>Ratio B · ' + esc(rB.name) + ' <span>' + esc(rB.commonName) + "</span></h4>"
    + '<dl><dt>Psychological feel</dt><dd>' + esc(noteB.feel) + '</dd><dt>Blocking &amp; negative space</dt><dd>' + esc(noteB.space) + '</dd><dt>Typical pairings</dt><dd>' + esc(noteB.pairing) + '</dd><dt>Decision cue</dt><dd>' + esc(noteB.cue) + "</dd></dl></div>"
    + "</div></section>";

  var cards = '<h3 class="sp-subh">All 11 Canonical Aspect Ratios</h3><div class="sp-grid">'
    + ratios.map(function (r) {
      var n = RATIO_NOTES[r.id];
      return itemCardHTML("aspectRatios", r, r.commonName || "", n ? n.feel : "");
    }).join("") + "</div>";

  return studio + cards;
}

/* ---------- 4D. Lighting (Standalone 9-Subcategory Technical Library) ---------- */
function renderLightingTab() {
  var subs = (CRAFT.lighting && CRAFT.lighting.subcategories) || [];
  if (!subs.length && CRAFT.catalog && CRAFT.catalog.lightingSubcategories) {
    subs = CRAFT.catalog.lightingSubcategories.map(function (sc) {
      return { id: sc.id, name: sc.name, items: (CRAFT.catalog.lighting && CRAFT.catalog.lighting[sc.id]) || [] };
    });
  }
  var q = norm(SP.lightQ);
  var pills = '<div class="pills sp-lsubs" role="group" aria-label="Lighting subcategories">'
    + '<button type="button" class="pill" data-splsub="all" aria-pressed="' + (SP.lightSub === "all" ? "true" : "false") + '">All (9)</button>'
    + subs.map(function (sc) {
      return '<button type="button" class="pill" data-splsub="' + escAttr(sc.id) + '" aria-pressed="' + (SP.lightSub === sc.id ? "true" : "false") + '">' + esc(sc.name) + "</button>";
    }).join("") + "</div>";

  var cmpBar = '<div class="sp-ltools">'
    + '<input type="search" class="search" id="spLightQ" value="' + escAttr(SP.lightQ) + '" placeholder="Instant search: scrim, 5000B, 216, CRLS, Leko, grandMA3, Maxi-Brute…" aria-label="Search lighting library" autocomplete="off">'
    + (SP.compareIds.length
      ? '<div class="sp-cmpbar"><span>Compare (' + SP.compareIds.length + '/3)</span>'
        + (SP.compareIds.length >= 2 ? '<button type="button" class="btn" id="spCmpOpen">Compare side-by-side</button>' : "")
        + '<button type="button" class="linkbtn" id="spCmpClear">Clear</button></div>'
      : '<span class="sm mute">Select 2–3 fixtures to compare specs side-by-side</span>')
    + "</div>";

  var sections = subs.filter(function (sc) { return SP.lightSub === "all" || SP.lightSub === sc.id; }).map(function (sc) {
    var items = (sc.items || []).filter(function (it) {
      if (!q) return true;
      var hay = norm([it.name, it.brand, it.family, sc.name, JSON.stringify(it.specs || {})].join(" "));
      return hay.indexOf(q) > -1;
    });
    if (!items.length) return "";
    return '<section class="sp-lsec"><h3 class="sp-subh">' + esc(sc.name) + ' <span class="sm mute">(' + items.length + ')</span></h3><div class="sp-grid">'
      + items.map(function (it) {
        var inCmp = SP.compareIds.indexOf(it.id) > -1;
        var specBits = [];
        if (it.specs) {
          if (it.specs.powerW) specBits.push(typeof it.specs.powerW === "number" ? it.specs.powerW + "W" : it.specs.powerW);
          if (it.specs.engine) specBits.push(it.specs.engine);
          if (it.specs.cct) specBits.push(it.specs.cct);
          if (it.specs.leeCode) specBits.push("Lee " + it.specs.leeCode);
          if (it.specs.stopLoss) specBits.push(it.specs.stopLoss);
          if (it.specs.type && !specBits.length) specBits.push(it.specs.type);
        }
        return '<article class="sp-card sp-lcard">'
          + '<button type="button" class="sp-card-btn" data-spopen="' + escAttr("lighting:" + it.id) + '">'
          + mediaThumbHTML("lighting", it, false)
          + '<div class="sp-cb">'
          + '<div class="sp-ctop"><span class="sp-brand">' + esc(it.brand || "") + "</span>"
          + (it.isNew ? '<span class="sp-new">New</span>' : it.family ? '<span class="sp-badge">' + esc(it.family) + "</span>" : "")
          + "</div>"
          + '<h3>' + esc(it.name) + "</h3>"
          + (specBits.length ? '<p class="sp-trait">' + esc(specBits.slice(0, 3).join(" · ")) + "</p>" : "")
          + "</div></button>"
          + '<button type="button" class="sp-cmpbtn" data-spcmp="' + escAttr(it.id) + '" aria-pressed="' + (inCmp ? "true" : "false") + '">' + (inCmp ? "✓ Selected" : "+ Compare") + "</button>"
          + "</article>";
      }).join("") + "</div></section>";
  }).filter(Boolean).join("");

  return '<p class="sm mute sp-lnote">Standalone technical reference for project prep — fixtures, modifiers, gels, dimming &amp; grip.</p>'
    + pills + cmpBar
    + (sections || '<p class="mute">No lighting items match “' + esc(SP.lightQ) + '”.</p>')
    + renderCompareModal();
}

function renderCompareModal() {
  if (!SP.compareOpen || SP.compareIds.length < 2) return "";
  var items = SP.compareIds.map(function (id) { return findItem("lighting", id); }).filter(Boolean);
  if (items.length < 2) return "";
  var keys = [];
  items.forEach(function (it) {
    Object.keys(it.specs || {}).forEach(function (k) {
      if (it.specs[k] != null && it.specs[k] !== "" && keys.indexOf(k) === -1) keys.push(k);
    });
  });
  var labelOf = { powerW: "Power (W)", engine: "Light Engine", cct: "CCT", mount: "Mount", weatherRating: "IP / Weather", type: "Type", source: "Source", protocols: "Protocols", control: "Control", leeCode: "Lee Code", roscoCode: "Rosco Code", stopLoss: "Stop Loss", miredShift: "Mired Shift", pixelControl: "Pixel Control" };
  return '<div class="sp-cmp-wrap" id="spCmpModal" role="dialog" aria-modal="true" aria-label="Fixture comparison">'
    + '<div class="sp-cmp-box"><div class="sp-cmp-head"><h3>Quick Compare (' + items.length + ' items)</h3><button type="button" class="sp-x" id="spCmpClose" aria-label="Close comparison">✕</button></div>'
    + '<div class="tbl"><table class="stk"><thead><tr><th>Spec</th>' + items.map(function (it) { return "<th>" + esc(it.name) + '<br><span class="sm mute">' + esc(it.brand || "") + "</span></th>"; }).join("") + "</tr></thead><tbody>"
    + keys.map(function (k) {
      return "<tr><td><b>" + esc(labelOf[k] || k) + "</b></td>" + items.map(function (it) {
        var v = it.specs && it.specs[k];
        return "<td>" + esc(v == null || v === "" ? "—" : v === true ? "Yes" : v === false ? "No" : String(v)) + "</td>";
      }).join("") + "</tr>";
    }).join("")
    + "</tbody></table></div></div></div>";
}

/* ---------- 3. Shared Right-Side Slide-Over Drawer ---------- */
function specTableHTML(pillar, item) {
  var rows = [];
  var add = function (k, v) { if (v !== null && v !== undefined && v !== "" && v !== false) rows.push([k, v === true ? "Yes" : Array.isArray(v) ? v.join(", ") : String(v)]); };
  add("Brand", item.brand);
  add("Format", item.format);
  add("Sensor Class", item.sensorClass);
  add("Mount", item.mount);
  add("Optics", item.optics);
  add("Squeeze", item.squeeze && item.squeeze !== "1x" ? item.squeeze : null);
  add("Era", item.era);
  add("Coverage", item.coverage);
  add("Category", item.category);
  add("Common Name", item.commonName);
  add("EI / ISO", item.ei);
  add("Balance", item.balance);
  add("Gauges", item.gauges);
  add("Stock Type", item.colorType);
  var labels = { sensorSize: "Sensor / Gate", resolution: "Resolution", nativeEi: "Native EI", dynamicRange: "Dynamic Range", weightKg: "Weight (kg)", engine: "Light Engine", powerW: "Power (W)", cct: "CCT", mount: "Mount", weatherRating: "IP / Weather", type: "Type", source: "Source", protocols: "DMX / Protocols", control: "Control", leeCode: "Lee Code", roscoCode: "Rosco Code", stopLoss: "Stop Loss", miredShift: "Mired Shift", pixelControl: "Pixel Control", loadCapacity: "Load Capacity" };
  Object.keys(item.specs || {}).forEach(function (k) {
    if (k === "swatchHex") return;
    add(labels[k] || k, item.specs[k]);
  });
  if (!rows.length) return "";
  return '<table class="sp-specs-tbl"><tbody>'
    + rows.map(function (r) { return "<tr><th>" + esc(r[0]) + "</th><td>" + esc(r[1]) + "</td></tr>"; }).join("")
    + "</tbody></table>";
}

function renderDrawer() {
  var host = $("spDrawer");
  if (!host) return;
  if (!SP.drawer) {
    host.hidden = true;
    host.innerHTML = "";
    document.body.classList.remove("sp-drawer-open");
    return;
  }
  var pillar = SP.drawer.pillar;
  var item = findItem(pillar, SP.drawer.id);
  if (!item) {
    closeDrawer();
    return;
  }
  var prof = profileOf(pillar, item.id);
  var isLighting = pillar === "lighting";

  var body = "";
  if (isLighting) {
    // Standalone Lighting Drawer (NO film/interview linking)
    body += '<section class="sp-dsec"><h3>Verified Technical Specs</h3>' + (specTableHTML(pillar, item) || '<p class="sm mute">Core reference entry.</p>') + "</section>";
    if (prof || (item.highlights && item.highlights.length)) {
      body += '<section class="sp-dsec"><h3>On-Set Purpose &amp; Workflow</h3>'
        + (prof && prof.summary ? "<p>" + esc(prof.summary) + "</p>" : "")
        + (prof && prof.character ? "<p>" + esc(prof.character) + "</p>" : "")
        + (prof && prof.setNotes ? '<p class="sp-setnote"><b>Rigging / Power / Control:</b> ' + esc(prof.setNotes) + "</p>" : "")
        + (prof && prof.useCases && prof.useCases.length ? '<ul class="sp-bullets">' + prof.useCases.map(function (u) { return "<li>" + esc(u) + "</li>"; }).join("") + "</ul>" : "")
        + (item.highlights && item.highlights.length ? '<ul class="sp-bullets">' + item.highlights.map(function (h) { return "<li>" + esc(h) + "</li>"; }).join("") + "</ul>" : "")
        + "</section>";
    }
    if (item.isNew && safeUrl(item.sourceUrl)) {
      body += '<section class="sp-dsec"><p class="sm"><span class="sp-new">New</span> Auto-discovered via <a href="' + escAttr(safeUrl(item.sourceUrl)) + '" target="_blank" rel="noopener noreferrer">' + esc(item.sourceName || "Source article") + " ↗</a></p></section>";
    }
  } else {
    // 5 ordered sections for Cameras, Lenses, Filters, Aspect Ratios, Negatives
    var linkInfo = (CRAFT.links && CRAFT.links.byItem && CRAFT.links.byItem[pillar + ":" + item.id]) || { filmKeys: [], whyChosen: [] };
    var filmByKey = {};
    ((CRAFT.links && CRAFT.links.films) || []).forEach(function (f) { filmByKey[f.key] = f; });
    var linkedFilms = (linkInfo.filmKeys || []).map(function (k) { return filmByKey[k]; }).filter(Boolean);
    var tier1 = linkedFilms.filter(function (f) { return f.cohort === "current_season"; });
    var tier2 = linkedFilms.filter(function (f) { return f.cohort !== "current_season"; });

    // 1. Verified Tech Specs Table
    body += '<section class="sp-dsec"><h3>1. Verified Tech Specs</h3>' + (specTableHTML(pillar, item) || '<p class="sm mute">No additional numeric specs recorded.</p>') + "</section>";

    // 2. Optical / Storytelling / Stock Character
    var rn = pillar === "aspectRatios" ? RATIO_NOTES[item.id] : null;
    body += '<section class="sp-dsec"><h3>2. ' + (pillar === "aspectRatios" ? "Storytelling &amp; Framing Character" : pillar === "negatives" ? "Stock Character" : "Optical &amp; Technical Character") + "</h3>";
    if (prof) {
      body += "<p>" + esc(prof.summary) + "</p><ul class=\"sp-bullets\"><li>" + esc(prof.character) + "</li>"
        + (prof.setNotes ? "<li>" + esc(prof.setNotes) + "</li>" : "")
        + (prof.useCases || []).map(function (u) { return "<li>" + esc(u) + "</li>"; }).join("")
        + "</ul>";
    } else if (rn) {
      body += '<ul class="sp-bullets"><li>' + esc(rn.feel) + "</li><li>" + esc(rn.space) + "</li><li>" + esc(rn.pairing) + "</li><li>" + esc(rn.cue) + "</li></ul>";
    } else {
      body += '<p class="sm mute">Craft profile pending next scheduled enrichment run.</p>';
    }
    body += "</section>";

    // 3. "Why DoPs Choose This" Quotes
    var quotes = (linkInfo.whyChosen || []).filter(function (q) { return q && q.quote && safeUrl(q.sourceUrl); });
    body += '<section class="sp-dsec"><h3>3. Why DoPs Choose This</h3>';
    if (quotes.length) {
      body += '<ul class="sp-quotes">' + quotes.slice(0, 6).map(function (q) {
        return '<li><blockquote>“' + esc(q.quote) + '”</blockquote><p class="sm">— '
          + (q.dop ? '<a href="#dop-' + escAttr(slug(q.dop)) + '">' + esc(q.dop) + "</a>, " : "")
          + "<i>" + esc(q.filmTitle || "") + "</i>" + (q.year ? " (" + q.year + ")" : "")
          + ' · <a href="' + escAttr(safeUrl(q.sourceUrl)) + '" target="_blank" rel="noopener noreferrer">' + esc(q.sourceName || "Source") + " ↗</a></p></li>";
      }).join("") + "</ul>";
    } else {
      body += '<p class="sm mute">No attributed interview quotes indexed yet.</p>';
    }
    body += "</section>";

    // 4. Linked Films (2 clear tiers)
    var filmRow = function (f) {
      var badges = (f.awards || []).slice(0, 2).concat((f.festivals || []).slice(0, 2));
      return '<li><div><b>' + esc(f.title) + "</b>" + (f.year ? ' <span class="yr">' + f.year + "</span>" : "")
        + (f.dop ? ' <span class="sm mute">· DoP: <a href="#dop-' + escAttr(slug(f.dop)) + '">' + esc(f.dop) + "</a></span>" : "")
        + (badges.length ? '<div class="sp-fbadges">' + badges.map(function (b) { return '<span class="sp-badge">' + esc(b) + "</span>"; }).join("") + "</div>" : "")
        + "</div></li>";
    };
    body += '<section class="sp-dsec"><h3>4. Linked Films (' + linkedFilms.length + ")</h3>";
    if (tier1.length) body += '<h4 class="sp-tierh">Current Season, Festivals &amp; Awards</h4><ul class="sp-flist">' + tier1.slice(0, 12).map(filmRow).join("") + "</ul>";
    if (tier2.length) body += '<h4 class="sp-tierh">Watchlist DoPs &amp; Acclaimed Works</h4><ul class="sp-flist">' + tier2.slice(0, 15).map(filmRow).join("") + "</ul>";
    if (!linkedFilms.length) body += '<p class="sm mute">No linked films recorded yet.</p>';
    body += "</section>";

    // 5. Frequent DoPs
    var dopMap = {};
    linkedFilms.forEach(function (f) { if (f.dop) dopMap[f.dop] = (dopMap[f.dop] || 0) + 1; });
    var topDops = Object.keys(dopMap).map(function (n) { return [n, dopMap[n]]; }).sort(function (a, b) { return b[1] - a[1] || a[0].localeCompare(b[0]); }).slice(0, 8);
    body += '<section class="sp-dsec"><h3>5. Frequent DoPs</h3>';
    if (topDops.length) {
      body += '<div class="sp-dopchips">' + topDops.map(function (d) {
        return '<a class="sp-chip" href="#dop-' + escAttr(slug(d[0])) + '">' + esc(d[0]) + " (" + d[1] + ")</a>";
      }).join("") + "</div>";
    } else {
      body += '<p class="sm mute">No recurring DoP credits recorded yet.</p>';
    }
    body += "</section>";
  }

  host.innerHTML = '<div class="sp-backdrop" data-spclose="1"></div>'
    + '<aside class="sp-panel" role="dialog" aria-modal="true" aria-label="' + escAttr(item.name) + '">'
    + '<div class="sp-phead"><div><span class="sp-brand">' + esc(item.brand || (isLighting ? "Lighting Library" : pillar)) + "</span><h2>" + esc(item.name) + "</h2></div>"
    + '<button type="button" class="sp-x" data-spclose="1" aria-label="Close specs drawer">✕</button></div>'
    + '<div class="sp-pbody">' + mediaThumbHTML(pillar, item, true) + body + "</div>"
    + "</aside>";
  host.hidden = false;
  document.body.classList.add("sp-drawer-open");
}

function openDrawer(pillar, id, pushHash) {
  var normId = pillar === "aspectRatios" ? normAspectSlug(id) : id;
  var prevHash = SP.drawer ? SP.drawer.prevHash : ("#specs" + (SP.tab === "stats" ? "" : "/" + SP.tab));
  var scrollY = SP.drawer ? SP.drawer.scrollY : window.scrollY;
  SP.drawer = { pillar: pillar, id: normId, prevHash: prevHash, scrollY: scrollY };
  renderDrawer();
  if (pushHash && history.replaceState) {
    try { history.replaceState(null, "", specHref(pillar, normId)); } catch (e) {}
  }
}

function closeDrawer() {
  if (!SP.drawer) return;
  var prevHash = SP.drawer.prevHash || "#specs";
  var scrollY = SP.drawer.scrollY;
  SP.drawer = null;
  renderDrawer();
  if (history.replaceState && location.hash.indexOf("#specs/") === 0) {
    try { history.replaceState(null, "", prevHash); } catch (e) {}
  }
  if (typeof scrollY === "number") window.scrollTo(0, scrollY);
}

/* ---------- Full Screen Cinema Mode ---------- */
function showFsHud() {
  var hud = $("spFsHud");
  if (!hud) return;
  hud.classList.remove("sp-hud-hide");
  clearTimeout(SP.fsTimer);
  SP.fsTimer = setTimeout(function () { if (document.fullscreenElement) hud.classList.add("sp-hud-hide"); }, 2000);
}

function toggleFullscreen() {
  var el = $("spStudio");
  if (!el) return;
  if (document.fullscreenElement) {
    if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
  } else if (el.requestFullscreen) {
    el.requestFullscreen().catch(function () {});
  }
}

/* ---------- Main Render & Deep-Link Parsing ---------- */
function applyRouteParam(p) {
  if (!p) {
    SP.drawer = null;
    return;
  }
  var parts = String(p).split("/").filter(Boolean);
  var first = (parts[0] || "").toLowerCase();
  if (parts.length >= 2 && SLUG_PILLAR[first]) {
    var pillar = SLUG_PILLAR[first];
    var tabMap = { cameras: "cameras", lenses: "lenses", lensFilters: "lenses", aspectRatios: "aspects", negatives: "negatives", lighting: "lighting" };
    SP.tab = tabMap[pillar] || "stats";
    var id = pillar === "aspectRatios" ? normAspectSlug(parts[1]) : parts[1];
    SP.drawer = { pillar: pillar, id: id, prevHash: "#specs/" + SP.tab, scrollY: window.scrollY };
    return;
  }
  var tabAlias = { stats: "stats", trends: "stats", cameras: "cameras", camera: "cameras", lenses: "lenses", lens: "lenses", aspects: "aspects", aspect: "aspects", "aspect-ratios": "aspects", negatives: "negatives", negative: "negatives", lighting: "lighting" };
  if (tabAlias[first]) SP.tab = tabAlias[first];
  SP.drawer = null;
}

function bindSpecsEvents() {
  if (SP.bound) return;
  SP.bound = true;

  document.addEventListener("error", function (e) {
    var img = e.target;
    if (img && img.tagName === "IMG" && img.getAttribute("data-sp-fb")) {
      img.hidden = true;
      var fb = img.nextElementSibling;
      if (fb && fb.classList.contains("sp-fb")) fb.hidden = false;
    }
  }, true);

  document.addEventListener("click", function (e) {
    var closeEl = e.target.closest("[data-spclose]");
    if (closeEl) { closeDrawer(); return; }

    var openBtn = e.target.closest("[data-spopen]");
    if (openBtn) {
      var parts = openBtn.getAttribute("data-spopen").split(":");
      openDrawer(parts[0], parts.slice(1).join(":"), true);
      return;
    }

    var tabBtn = e.target.closest("[data-sptab]");
    if (tabBtn) {
      SP.tab = tabBtn.getAttribute("data-sptab");
      SP.drawer = null;
      if (history.replaceState) try { history.replaceState(null, "", SP.tab === "stats" ? "#specs" : "#specs/" + SP.tab); } catch (err) {}
      renderSpecs();
      return;
    }

    var slBtn = e.target.closest("[data-spslice]");
    if (slBtn) { SP.slice = slBtn.getAttribute("data-spslice"); renderSpecs(); return; }

    var camBtn = e.target.closest("[data-spcam]");
    if (camBtn) { SP.camF = camBtn.getAttribute("data-spcam"); renderSpecs(); return; }

    var lensBtn = e.target.closest("[data-splens]");
    if (lensBtn) { SP.lensF = lensBtn.getAttribute("data-splens"); renderSpecs(); return; }

    var negBtn = e.target.closest("[data-spneg]");
    if (negBtn) { SP.negF = negBtn.getAttribute("data-spneg"); renderSpecs(); return; }

    var lsubBtn = e.target.closest("[data-splsub]");
    if (lsubBtn) { SP.lightSub = lsubBtn.getAttribute("data-splsub"); renderSpecs(); return; }

    var cmpBtn = e.target.closest("[data-spcmp]");
    if (cmpBtn) {
      var cid = cmpBtn.getAttribute("data-spcmp");
      var idx = SP.compareIds.indexOf(cid);
      if (idx > -1) SP.compareIds.splice(idx, 1);
      else if (SP.compareIds.length < 3) SP.compareIds.push(cid);
      renderSpecs();
      return;
    }
    if (e.target.closest("#spCmpOpen")) { SP.compareOpen = true; renderSpecs(); return; }
    if (e.target.closest("#spCmpClear")) { SP.compareIds = []; SP.compareOpen = false; renderSpecs(); return; }
    if (e.target.closest("#spCmpClose")) { SP.compareOpen = false; renderSpecs(); return; }

    var arMode = e.target.closest("[data-armode]");
    if (arMode) { SP.arMode = arMode.getAttribute("data-armode"); renderSpecs(); return; }

    var arGrid = e.target.closest("[data-argrid]");
    if (arGrid) { SP.arGrid = arGrid.getAttribute("data-argrid"); renderSpecs(); return; }

    if (e.target.closest("#spNextStill")) { SP.arStillIdx++; renderSpecs(); return; }
    if (e.target.closest("#spFsBtn") || e.target.closest("#spFsExit")) { toggleFullscreen(); return; }
  });

  document.addEventListener("change", function (e) {
    if (e.target.id === "spArA") { SP.arA = e.target.value; renderSpecs(); }
    else if (e.target.id === "spArB") { SP.arB = e.target.value; renderSpecs(); }
    else if (e.target.id === "spArC") { SP.arC = e.target.value; renderSpecs(); }
  });

  document.addEventListener("input", function (e) {
    if (e.target.id === "spLightQ") {
      SP.lightQ = e.target.value;
      var pos = e.target.selectionStart;
      renderSpecs();
      var inp = $("spLightQ");
      if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (err) {} }
    }
  });

  document.addEventListener("fullscreenchange", function () {
    var hud = $("spFsHud");
    var on = !!document.fullscreenElement;
    if (hud) hud.hidden = !on;
    if (on) showFsHud();
  });

  document.addEventListener("mousemove", function () {
    if (document.fullscreenElement) showFsHud();
  }, { passive: true });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (SP.compareOpen) { SP.compareOpen = false; renderSpecs(); return; }
      if (SP.drawer) { closeDrawer(); return; }
    }
    if (document.fullscreenElement && ui.r && ui.r.v === "specs" && SP.tab === "aspects") {
      var ratios = (CRAFT.catalog && CRAFT.catalog.aspectRatios) || [];
      if (!ratios.length) return;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        var cur = ratios.findIndex(function (r) { return r.id === SP.arA; });
        var next = (cur + (e.key === "ArrowRight" ? 1 : -1) + ratios.length) % ratios.length;
        SP.arA = ratios[next].id;
        renderSpecs();
        showFsHud();
      } else if (e.key === "o" || e.key === "O") {
        SP.arShowB = !SP.arShowB;
        renderSpecs();
        showFsHud();
      } else if (e.key === "g" || e.key === "G") {
        var gs = ["off", "thirds", "center", "golden"];
        SP.arGrid = gs[(gs.indexOf(SP.arGrid) + 1) % gs.length];
        renderSpecs();
        showFsHud();
      } else if (e.key === " ") {
        e.preventDefault();
        SP.arStillIdx++;
        renderSpecs();
        showFsHud();
      }
    }
  });
}

function renderSpecs(routeParam) {
  bindSpecsEvents();
  if (routeParam !== undefined) applyRouteParam(routeParam);
  var box = $("specsBox");
  var sub = $("specsSub");
  if (!box) return;

  if (!CRAFT.loaded) {
    box.innerHTML = '<p class="mute" aria-busy="true">Loading craft specs &amp; lighting library…</p>';
    loadCraftData(function () { if (ui.r && ui.r.v === "specs") renderSpecs(); });
    return;
  }

  var filmsWithData = (CRAFT.links && CRAFT.links.filmsWithData) || 0;
  var lightTotal = (CRAFT.lighting && CRAFT.lighting.totalItems) || 0;
  if (sub) sub.textContent = filmsWithData + " films indexed · " + lightTotal + " lighting tools";

  var nav = $("specsViews");
  if (nav) {
    nav.innerHTML = SUBTABS.map(function (t) {
      return '<button type="button" data-sptab="' + t[0] + '" aria-pressed="' + (SP.tab === t[0] ? "true" : "false") + '">' + esc(t[1]) + "</button>";
    }).join("");
  }

  var html = "";
  if (SP.tab === "stats") html = renderTrendsTab();
  else if (SP.tab === "cameras") html = renderCamerasTab();
  else if (SP.tab === "lenses") html = renderLensesTab();
  else if (SP.tab === "aspects") html = renderAspectsTab();
  else if (SP.tab === "negatives") html = renderNegativesTab();
  else if (SP.tab === "lighting") html = renderLightingTab();

  box.innerHTML = html;
  renderDrawer();
}

export { renderSpecs, openDrawer, closeDrawer };
