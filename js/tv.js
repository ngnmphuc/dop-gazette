// tv.js: the TV Series side of the site (27 Dec 2026): both sides of Home, Trending, Releases, awards. The series come from
// data/tv.json (scripts/tv-series.mjs: the owner's list, and nominated, acclaimed or widely reported series that pass a
// quality gate); awards come from festivals.json, stories from the two streams. js/tvcore.js says what is television.
// ES module, loaded by index.html without a build step.
import { $, D, G, dm, dmy, esc, feedAll, ft, isSynd, loaded, loadErrHTML, plural, safeUrl, slug, ts, tt, ui, when } from "./state.js";
import { TBA, dopLinks, fShort, festList, festivalHref, filmFacts, genreHTML, people, posterHTML, trailerUrl } from "./festivals.js";
import { HV, hasTor, loadHV, buildHvIndex, matchHvFilm, hvPills, hvTvLinksHTML } from "./homevideo.js";
import { filmYear } from "./home.js";
import { storyTv, tvSeries } from "./feed.js";
import { key } from "./tvcore.js";

var TV_GATE_LABEL={most_watched:"Most Watched",acclaimed:"Acclaimed",arthouse:"Arthouse",awards:"Awards",festivals:"Festivals",watchlist_dop:"Watchlist DoP"};
var TV_GATE_ORDER=["most_watched","acclaimed","arthouse","awards","festivals","watchlist_dop"];
var TV_PRESTIGE_NET=/^(?:hbo|hbo\s*max|max|fx|fx\s+on\s+hulu|apple\s*tv\+?|a24|mubi|arte|bbc\s*film|bbc\s*one|bbc\s*two|bbc\s*iplayer|film4|channel\s*4|canal\+)$/i;

function today() { return new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10); }
function dayDiff(a, b) { return Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 864e5); }
function at(d) { return new Date(d + "T12:00:00"); }
/* ---------- seasons ---------- */
// The season that matters now: {state: "air" | "soon" | "done" | "past" | "tba", s: season, ...}. Without a published
// end date a season counts as on air for as many weeks as it has episodes (ten when that is not known either)
function seasonNow(s, day) {
  day = day || today();
  var L = (s.seasons || []).filter(function (x) { return x.s; }), up = L.filter(function (x) { return x.s > day; })[0], cur = L.filter(function (x) { return x.s <= day; }).slice(-1)[0];
  if (cur) {
    // First and last episode on one day: all of it at once on Netflix; elsewhere it is that after a week, when no other
    // episode has been listed, and not on the day of a premiere
    var once = cur.e && cur.e === cur.s && (/netflix/i.test(s.net) || dayDiff(day, cur.s) > 8);
    if (once) return dayDiff(day, cur.s) <= 45 ? { state: "air", s: cur, end: cur.e, once: true } : later({ state: dayDiff(day, cur.s) <= 120 ? "done" : "past", s: cur, end: cur.e });
    var last = cur.e && cur.e !== cur.s ? cur.e : "", end = last || new Date(Date.parse(cur.s + "T00:00:00Z") + Math.max(1, cur.ep || 10) * 7 * 864e5).toISOString().slice(0, 10);
    if (end >= day || (s.next && s.next.s === cur.n && s.next.d >= day)) return { state: "air", s: cur, end: last };
    return later({ state: dayDiff(day, end) <= 120 ? "done" : "past", s: cur, end: end });
  }
  // The next season comes first when it is near, or when the last one is long over
  function later(o) { return up && (o.state === "past" || dayDiff(up.s, day) <= 45) ? { state: "soon", s: up } : o; }
  return up ? { state: "soon", s: up } : { state: "tba", s: null };
}
function airLine(s, day) {
  var n = seasonNow(s, day), S = n.s && (s.fmt === "limited" ? "Limited series" : "Season " + n.s.n);
  if (n.state === "air") return S + (n.once ? " · all " + (n.s.ep ? n.s.ep + " " : "") + "episodes out" : " · on air" + (n.end ? " until " + dm(at(n.end)) : ""));
  if (n.state === "soon") return S + " · from " + dmy(at(n.s.s));
  if (n.state === "done") return S + " · ended " + dm(at(n.end));
  if (n.state === "tba") return "Date to be announced";
  return (s.y ? s.y + (s.end ? (s.end > s.y ? "–" + s.end : "") : "–") : "") + (s.seasons.length ? " · " + plural(s.seasons.length, "season", "seasons") : "");
}
/* ---------- awards ---------- */
// Nominations and prizes of each series in the scripted categories of the last 14 months: {n, w, cam, camW, ev, who}
var AW = { fest: null, by: {} };
var NOT_SCRIPTED = /reality|variety|factual|documentar|nonfiction|news|lifestyle|talk|children|kids|game show|sport|commercial|music video|information|stand-?up/i;
function awardsOf(s) {
  if (AW.fest !== D.fest) {
    AW = { fest: D.fest, by: {} };
    festList().forEach(function (e) {
      if (Date.now() - ts(e.end || e.start) > 430 * 864e5) return;
      (e.cats || []).forEach(function (c) {
        if (NOT_SCRIPTED.test(c.a)) return;
        c.n.forEach(function (x) { put(x.t, e, c.a, !!c.cine, !!x.w, x.who); });
      });
      (e.cine || []).forEach(function (c) { if (!NOT_SCRIPTED.test(c.a)) put(c.film, e, c.a, true, !!c.winner, c.who); });
      if (e.media === "TV") {
        (e.films || []).forEach(function (f) { put(f.t, e, e.prize || "Official Selection", false, !!(f.won && f.won.length), ""); });
      }
    });
  }
  var hit = AW.by[key(s.t)];
  if (!hit && Array.isArray(s.aka)) {
    for (var i = 0; i < s.aka.length; i++) {
      if (AW.by[key(s.aka[i])]) { hit = AW.by[key(s.aka[i])]; break; }
    }
  }
  return hit || { n: 0, w: 0, cam: 0, camW: 0, ev: [], who: "" };
  function put(t, e, a, cam, won, who) {
    var k = key(t); if (!k) return;
    var r = AW.by[k] || (AW.by[k] = { n: 0, w: 0, cam: 0, camW: 0, ev: [], who: "", seen: {} }), id = e.id + e.year + "|" + a, had = r.seen[id];
    if (!had) { r.n++; if (won) r.w++; var v = r.ev.filter(function (x) { return x.e === e; })[0]; if (!v) r.ev.push(v = { e: e, n: 0, w: 0 }); v.n++; if (won) v.w++; r.seen[id] = { won: won }; }
    else if (won && !had.won) { had.won = true; r.w++; r.ev.filter(function (x) { return x.e === e; })[0].w++; }
    if (cam && !r.seen["c" + id]) { r.seen["c" + id] = 1; r.cam++; if (won) r.camW++; }
    if (cam && who && !r.who) r.who = who;
  }
}
/* ---------- editorial gates (unified with Feature Films) ---------- */
function tvGatesOf(s, f) {
  var out = Array.isArray(s.gates) ? s.gates.slice() : [];
  var add = function (g) { if (out.indexOf(g) < 0) out.push(g); };
  var a = awardsOf(s);
  if (Number(s.totalPlays || 0) >= 500000 || Number(s.anticipatedCount || 0) >= 5000 || Number(s.iv || 0) >= 50000) add("most_watched");
  if ((Number(s.ir || 0) >= 8.0 && Number(s.iv || 0) >= 5000) || Number(s.mc || 0) >= 78) add("acclaimed");
  if (TV_PRESTIGE_NET.test(String(s.net || "").trim())) add("arthouse");
  if (a.n > 0 || a.cam > 0) add("awards");
  if ((Array.isArray(s.festivals) && s.festivals.length) || a.ev.some(function (v) { return v.e && v.e.tier !== "awards"; })) add("festivals");
  var dops = (f && f.dop && f.dop.length ? f.dop : s.dop) || [];
  if (dops.length && /class="dp wl"/.test(dopLinks(dops))) add("watchlist_dop");
  return TV_GATE_ORDER.filter(function (g) { return out.indexOf(g) >= 0; });
}
function tvGateOpts(upcoming, list, selected) {
  var base = [
    ["", "All series"],
    ["most_watched", upcoming ? "Anticipated" : "Most Watched"],
    ["acclaimed", "Acclaimed"],
    ["arthouse", "Arthouse"],
    ["awards", "Awards"],
    ["festivals", "Festivals"],
    ["watchlist_dop", "Watchlist DoPs"]
  ];
  if (!Array.isArray(list)) return base;
  var counts = {};
  list.forEach(function (o) {
    tvGatesOf(o.s || o).forEach(function (g) { counts[g] = (counts[g] || 0) + 1; });
  });
  return base.filter(function (o) { return !o[0] || counts[o[0]] > 0 || o[0] === selected; });
}
function tvGateBadgesHTML(gates, upcoming, a) {
  var out = [];
  (gates || []).forEach(function (g) {
    var label = (g === "most_watched" && upcoming) ? "Anticipated" : (TV_GATE_LABEL[g] || g);
    out.push('<span class="hv-b">' + esc(label) + "</span>");
  });
  if (a && Array.isArray(a.ev) && a.ev.length) {
    a.ev.slice().sort(function (x, y) { return ts(y.e.end || y.e.start) - ts(x.e.end || x.e.start); }).slice(0, 6).forEach(function (v) {
      var label = fShort(v.e) + " · " + (v.w ? "★ " + plural(v.w, "win", "wins") : "Nominee");
      out.push('<a class="hv-b aw" href="' + esc(festivalHref(v.e)) + '">' + esc(label) + "</a>");
    });
  }
  return out.length ? '<div class="hv-bs">' + out.join("") + "</div>" : "";
}
/* ---------- trending ---------- */
// Its own ranking: the press of the last 14 days, a season on air or about to start, awards, and the audience's rating
var TT = { sig: null, list: [] };
function trendingTV() {
  var sig = [D.tv, D.fest, D.flatest, D.film, D.dup, today()];
  if (TT.sig && TT.sig.every(function (v, i) { return v === sig[i]; })) return TT.list;
  var now = Date.now(), hits = {}, day = today();
  feedAll().concat(D.film || []).forEach(function (x) {
    if (x.hid || isSynd(x) || now - ft(x) > 14 * 864e5 || (D.dup && D.dup.has(x.id))) return;
    var v = storyTv(x); if (v && v.k) (hits[v.k] || (hits[v.k] = [])).push(x);
  });
  var out = tvSeries().map(function (s) {
    var H = (hits[s.k] || []).sort(function (a, b) { return ft(b) - ft(a); }), a = awardsOf(s), n = seasonNow(s, day);
    var outlets = new Set(H.map(function (x) { return x.s || x.d; })).size, fresh = H.filter(function (x) { return now - ft(x) < 3 * 864e5; }).length;
    var recent = a.ev.filter(function (v) { return now - ts(v.e.end || v.e.start) < 120 * 864e5; }).reduce(function (m, v) { return m + v.n + v.w * 2; }, 0);
    var live = n.state === "air" ? 14 : n.state === "soon" && dayDiff(n.s.s, day) <= 45 ? 9 : n.state === "done" && dayDiff(day, n.end) <= 45 ? 5 : 0;
    // A story left out of the news (ratings, a guest star) still says the series is talked about; it is not linked
    var shown = H.filter(function (x) { return !x.fz || !(D.offFilm && D.offFilm.has(x.id)); });
    return { s: s, news: shown, outlets: outlets, stories: H.length, a: a, now: n, hot: live > 0 || outlets >= 2 || recent >= 3,
      score: outlets * 6 + H.length * 1.5 + fresh * 3 + live + Math.min(recent, 10) + a.cam * 3 + (s.ir ? Math.max(0, s.ir - 7.5) * 4 : 0) };
  });
  TT = { sig: sig, list: out.filter(function (o) { return o.hot; }).sort(function (a, b) { return b.score - a.score || a.s.t.localeCompare(b.s.t); }) };
  return TT.list;
}
/* ---------- one record, one card ---------- */
// A series in the shape of a film record, so that festivals.js filmFacts() draws both: the season on now (or the one
// asked for) with its own directors, cinematographers, equipment and trailer, and what is known of the whole series
function recordOf(s, season) {
  var day = today(), n = seasonNow(s, day), S = season || n.s || (s.seasons || []).slice(-1)[0] || {}, sp = S.spec || {}, some = function (a, b) { return a && a.length ? a : b || []; }, lim = s.fmt === "limited";
  // Another season's people are not this one's: a season without its own credits says TBA (one or two cinematographers
  // for the whole series are the series' own)
  var others = function (k) { return (s.seasons || []).some(function (x) { return x !== S && x[k] && x[k].length; }); };
  var fin = S.e && S.e !== S.s ? S.e : "", nx = s.next && s.next.s === S.n && s.next.d >= day ? s.next : null;
  var air = [["Premiere", S.s || ""], ["Finale", fin && S.e]];
  if (S.e && S.e === S.s) air[1] = ["Finale", "all episodes at once", 1];
  if (nx && nx.d !== S.s) air.push(["Next episode", dmy(at(nx.d)) + (nx.e ? " · episode " + nx.e : ""), 1]);
  air.push(["Episodes", S.ep ? String(S.ep) : "", 1]);
  var streamList = s.links && s.links.length ? s.links : (s.url && s.net ? [{ n: s.net, u: s.url }] : (s.net ? [s.net] : []));
  var firstPrem = S.s || ((s.seasons || [])[0] && s.seasons[0].s) || "";
  var isUpcoming = n.state === "soon" || n.state === "tba" || (firstPrem && dayDiff(day, firstPrem) < 14);
  return { tvs: s, t: s.t, y: Number(String(S.s || "").slice(0, 4)) || s.y, sn: lim ? 0 : S.n || 0, media: "tv", img: s.img, im: s.im, g: s.g || [], dir: some(S.dir, others("dir") ? [] : s.dir), dop: some(S.dop, others("dop") && s.dop.length > 2 ? [] : s.dop),
    ir: s.ir || 0, iv: s.iv || 0, rt: s.rt || "", budTv: s.bud || "", views: s.views || "",
    totalPlays: s.totalPlays || 0, watchers: s.watchers || 0, anticipatedCount: s.anticipatedCount || 0, upcoming: isUpcoming,
    aspectRatio: some(sp.ar, s.ar), camera: sp.camera || [], lens: sp.lens || [], negative: sp.negative || [],
    kit: sp.camera && sp.camera.length ? [] : s.kit || [], streaming: streamList, yt: S.yt || s.yt || "", air: air.filter(function (a) { return !a[2] || a[1]; }) };
}
// The record of a title named by an award, or null
function tvRecord(t) {
  var k = key(t), s = k && tvSeries().filter(function (x) { return key(x.t) === k || (x.aka || []).some(function (a) { return key(a) === k; }); })[0];
  return s ? recordOf(s) : null;
}
function credits(f) { return '<div class="cr"><span><em>Director</em>' + (f.dir.length ? esc(f.dir.slice(0, 4).join(", ")) + (f.dir.length > 4 ? " +" + (f.dir.length - 4) : "") : TBA) + "</span><span><em>Cinematographer</em>" + (f.dop.length ? dopLinks(f.dop) : TBA) + "</span></div>"; }
function seasonTag(s, f) { return '<span class="tv-tag">' + (s.fmt === "limited" ? "Limited Series" : f.sn ? "Season " + f.sn : "Series") + "</span>" + (s.net ? ' <span class="tv-tag tv-net">' + esc(s.net) + "</span>" : ""); }
function title(f, u) { return '<a class="film-tr" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer" title="Watch trailer on YouTube">' + esc(f.t) + "</a>"; }
function trendCard(o, i) {
  var s = o.s, f = recordOf(s), u = trailerUrl(f, f.t, f.y), a = o.a, circ = a.ev.slice().sort(function (x, y) { return ts(y.e.end || y.e.start) - ts(x.e.end || x.e.start); }).slice(0, 6).map(function (v) {
    return '<a href="' + esc(festivalHref(v.e)) + '">' + esc(fShort(v.e)) + "</a> " + (v.w ? '<b class="tw">★ ' + esc(plural(v.w, "win", "wins")) + "</b>" : '<span class="na">' + esc(plural(v.n, "nomination", "nominations")) + "</span>"); }).join(" · ");
  var buzz = '<div class="buzz"><b>' + (o.stories ? esc(plural(o.stories, "story", "stories")) + " · " + esc(plural(o.outlets, "outlet", "outlets")) : esc(airLine(s))) + "</b></div>";
  var news = o.news.slice(0, 3).map(function (x) { return '<li><a href="#read-' + esc(x.id) + '">' + esc(tt(x)) + '</a> <span class="na">' + esc(x.s || x.d || "") + "</span></li>"; }).join("");
  return '<li class="film"><span class="rk">' + (i + 1) + "</span>" + posterHTML(f, u) + '<div class="fb"><h3>' + title(f, u) + " " + seasonTag(s, f) + "</h3>" + genreHTML(f) + credits(f) + filmFacts(f, f.t, f.y, true) + buzz
    + (circ ? '<div class="circ"><em>Circuit</em> ' + circ + "</div>" : "") + (news ? '<ul class="tnews">' + news + "</ul>" : "") + "</div></li>";
}
// A season in Releases: the same card as Feature Films Releases (editorial gates + clickable award badges + auto-verified pills + TV-native Torrent & Subtitles links)
function relCardTV(o, hvIdx, day) {
  var s = o.s, f = recordOf(s, o.n.s), u = trailerUrl(f, f.t, f.y);
  var h = matchHvFilm(hvIdx, { t: f.t, y: f.y, im: f.im, imdb: f.im });
  var pillStr = h ? hvPills(h, day) : "";
  var gates = tvGatesOf(s, f);
  var badgesHtml = tvGateBadgesHTML(gates, o.n.state === "soon", awardsOf(s));
  var seasonNum = f.sn || (o.n && o.n.s && o.n.s.n) || 1;
  var completed = Boolean(o.n && (o.n.state === "done" || o.n.once));
  var latestEp = (!completed && s.next && s.next.s === seasonNum && s.next.e > 1) ? (s.next.e - 1) : 0;
  var linkItem = { t: f.t, y: f.y, imdb: f.im || (h && h.imdb) || "", season: seasonNum, episode: latestEp, completed: completed };
  return '<li class="film rl-row hv-card">' + posterHTML(f, u) + '<div class="fb hv-bd"><div class="rl-card-top"><h4 class="rl-t hv-t">' + title(f, u) + ' <span class="rl-y hv-y">' + esc(String(f.y || "")) + '</span></h4><div class="rl-m">' + seasonTag(s, f)
    + "</div></div>" + (genreHTML(f) || '<div class="gn">Genre ' + TBA + "</div>") + credits(f) + filmFacts(f, f.t, f.y, true)
    + (pillStr || badgesHtml ? '<div class="rl-tags">' + (pillStr ? '<div class="hv-ps">' + pillStr + "</div>" : "") + badgesHtml + "</div>" : "")
    + '<div class="rl-links">' + hvTvLinksHTML(linkItem) + "</div>"
    + "</div></li>";
}
function posterLi(s, sub, i) {
  var f = recordOf(s), u = trailerUrl(f, f.t, f.y);
  return "<li>" + posterHTML(f, u) + (i ? '<span class="ps-n">' + i + "</span>" : "") + "<b>" + title(f, u) + "</b>" + (sub || "") + "</li>";
}
function noData(what) { return '<p class="empty">' + (D.tv === false ? loadErrHTML("tv", "span") : loaded && D.tv ? what : "Loading…") + "</p>"; }

/* ---------- Trending ---------- */
function renderTrendingTV(box) {
  if (!D.tv) { box.innerHTML = noData(""); return; }
  var L = trendingTV(), lim = G.tvLim || 30;
  box.innerHTML = L.length ? '<ol class="films tfilms">' + L.slice(0, lim).map(trendCard).join("") + "</ol>" + (L.length > lim ? '<button type="button" class="more-btn" data-tvmore="tvLim">Show all (' + L.length + ")</button>" : "") : noData("No series to rank yet.");
}
/* ---------- Releases ---------- */
var TABS = [["air", "On air"], ["soon", "Coming up"], ["done", "Just ended"]];
function releaseLists() {
  var day = today(), out = { air: [], soon: [], done: [] };
  tvSeries().forEach(function (s) {
    var n = seasonNow(s, day);
    if (n.state === "air" || n.state === "done") out[n.state].push({ s: s, n: n });
    // The next season is listed too while the current one is on
    var up = s.seasons.filter(function (x) { return x.s > day; })[0]; if (up) out.soon.push({ s: s, n: { state: "soon", s: up } });
  });
  out.air.sort(function (a, b) { return a.n.s.s < b.n.s.s ? 1 : -1; }); out.done.sort(function (a, b) { return a.n.end < b.n.end ? 1 : -1; }); out.soon.sort(function (a, b) { return a.n.s.s < b.n.s.s ? -1 : 1; });
  return out;
}
function renderReleasesTV(box) {
  if (!D.tv) { box.innerHTML = noData(""); $("relSub").textContent = ""; return; }
  if (!HV.data && !HV.err && !HV.loading) loadHV(function () { if (ui.r.v === "releases" && ui.r.p === "tv") renderReleasesTV($("relBox")); });
  var hvIdx = buildHvIndex((HV.data && Array.isArray(HV.data.films)) ? HV.data.films : []);
  var R = releaseLists(), tab = TABS.some(function (t) { return t[0] === G.tvTab; }) ? G.tvTab : "air";
  var opts = tvGateOpts(tab === "soon", R[tab], "");
  var cat = opts.some(function (o) { return o[0] === G.tvCat; }) ? G.tvCat : "";
  if (cat !== (G.tvCat || "")) G.tvCat = cat;
  var q = key(G.tvQ || ""), cleanOnly = !!G.tvClean, day = today(), last = "", html = "";
  var L = R[tab].filter(function (o) {
    if (cat && tvGatesOf(o.s).indexOf(cat) < 0) return false;
    if (cleanOnly) {
      var y = Number(String((o.n.s && o.n.s.s) || "").slice(0, 4)) || o.s.y;
      if (!hasTor(matchHvFilm(hvIdx, { t: o.s.t, y: y, im: o.s.im, imdb: o.s.im }))) return false;
    }
    return !q || key([o.s.t, o.s.net, (o.s.links || []).map(function (x) { return x.n; }).join(" "), (o.s.dir || []).join(" "), (o.s.dop || []).join(" "), (o.s.by || []).join(" "), (o.s.g || []).join(" "), awardsOf(o.s).ev.map(function (v) { return fShort(v.e); }).join(" ")].join(" ")).indexOf(q) > -1;
  });
  L.forEach(function (o) {
    var d = tab === "done" ? o.n.end : o.n.s.s, dd = dayDiff(d, day), m = at(d);
    var head = tab === "soon" ? (dd === 0 ? "Today" : dd === 1 ? "Tomorrow" : dd <= 7 ? "In the next 7 days" : m.toLocaleDateString("en-GB", { month: "long", year: "numeric" })) : tab === "air" ? (dd >= -7 ? "Began this week" : "Began in " + m.toLocaleDateString("en-GB", { month: "long", year: "numeric" })) : "Ended in " + m.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    if (head !== last) { html += (last ? "</ul>" : "") + '<h3 class="dayh">' + esc(head) + '</h3><ul class="films rl-list hv-list">'; last = head; }
    html += relCardTV(o, hvIdx, day);
  });
  var srcLine = [D.tv && D.tv.builtAt ? "TV schedule updated " + esc(when(D.tv.builtAt)) : "", HV.data && HV.data.updatedAt ? "Torrent checks " + esc(when(HV.data.updatedAt)) : ""].filter(Boolean).join(" · ");
  var f = document.activeElement && document.activeElement.id === "tvQ" ? $("tvQ").selectionStart : -1;
  box.innerHTML = '<div class="views rl-tabs t3" role="group" aria-label="Which seasons">' + TABS.map(function (t) { return '<button type="button" data-tvtab="' + t[0] + '" aria-pressed="' + (t[0] === tab) + '">' + t[1] + ' <span class="n">' + R[t[0]].length + "</span></button>"; }).join("") + "</div>"
    + '<div class="mtools hv-tools"><label class="vh" for="tvQ">Find a series</label><input type="search" class="search" id="tvQ" placeholder="Series, streaming, director, DoP, award…" aria-label="Find a series" autocomplete="off" value="' + esc(G.tvQ || "") + '">'
    + '<label class="vh" for="tvCat">Category</label><select id="tvCat">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === cat ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select>"
    + '<button type="button" class="chip hv-clean" id="tvClean" aria-pressed="' + (cleanOnly ? "true" : "false") + '">Verified clean</button></div>'
    + (srcLine ? '<p class="rl-src">' + srcLine + "</p>" : "")
    + (html ? html + "</ul>" : '<p class="empty">No series here' + (q || cat || cleanOnly ? " matching this filter" : "") + ".</p>");
  if (f > -1) { $("tvQ").focus(); try { $("tvQ").setSelectionRange(f, f); } catch (e) { /* not selectable */ } }
  $("relSub").textContent = R.air.length + " on air · " + R.soon.length + " coming up";
}
/* ---------- Home ---------- */
// Most nominated for cinematography, television only: the prizes for the work of one year (as for the films, filmYear())
function contendersTV(year) {
  var by = {};
  festList().forEach(function (e) {
    if (year && filmYear(e) !== year) return; if (!year && Date.now() - ts(e.end || e.start) > 430 * 864e5) return;
    (e.cine || []).forEach(function (c) { if ((e.media !== "TV" && !/series|television|\btv\b|episode|limited|telefilm/i.test(c.a || "")) || NOT_SCRIPTED.test(c.a || "")) return;
      var k = key(c.film), r = by[k] || (by[k] = { at: {}, w: 0, who: [] }); if (!r.at[e.id + c.a]) r.at[e.id + c.a] = 1; if (c.winner) r.w++; people([c.who]).forEach(function (n) { if (r.who.indexOf(n) < 0) r.who.push(n); }); });
  });
  return tvSeries().map(function (s) { var r = by[key(s.t)]; return r && { s: s, a: { cam: Object.keys(r.at).length, camW: r.w }, who: r.who }; }).filter(function (o) { return o && safeUrl(o.s.img); }).sort(function (x, y) { return y.a.cam * 2 + y.a.camW - x.a.cam * 2 - x.a.camW || (y.s.ir || 0) - (x.s.ir || 0) || x.s.t.localeCompare(y.s.t); }).slice(0, 16);
}
function homeStrips() {
  var T = trendingTV().filter(function (o) { return safeUrl(o.s.img); }).slice(0, 10), Y = new Date().getFullYear(), C = contendersTV(Y); if (C.length < 3) { Y--; C = contendersTV(Y); }
  return { year: Y, trend: T.length < 3 ? "" : T.map(function (o, i) { return posterLi(o.s, "<span>" + esc(airLine(o.s)) + "</span>", i + 1); }).join(""),
    cam: C.length < 3 ? "" : C.map(function (o) { return posterLi(o.s, "<span>" + o.who.slice(0, 3).map(function (d) { return '<a href="#dop-' + esc(slug(d)) + '">' + esc(d) + "</a>"; }).join(", ") + "</span><i>" + esc(plural(o.a.cam, "nomination", "nominations")) + (o.a.camW ? " · " + esc(plural(o.a.camW, "win", "wins")) : "") + "</i>"); }).join("") };
}
function nextPremieres() {
  var L = D.tv ? releaseLists().soon.slice(0, 5) : [];
  return L.length ? '<div class="hfest"><h2 class="box-h hsec"><span>Next premieres</span><a href="#releases-tv">All ›</a></h2><ol>' + L.map(function (o) { return "<li><b>" + esc(o.s.t) + '</b><span class="hf-d">' + (o.s.fmt === "limited" ? "" : "Season " + o.n.s.n + " · ") + esc(dm(at(o.n.s.s))) + " · " + esc(o.s.net) + "</span></li>"; }).join("") + "</ol></div>" : "";
}
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-tvtab],[data-tvmore],#tvClean"); if (!b) return;
  if (b.id === "tvClean") { G.tvClean = !G.tvClean; renderReleasesTV($("relBox")); var c = $("tvClean"); if (c) c.focus(); return; }
  if (b.hasAttribute("data-tvmore")) { G[b.getAttribute("data-tvmore")] = 999; renderTrendingTV($("filmsBox")); return; }
  G.tvTab = b.getAttribute("data-tvtab"); renderReleasesTV($("relBox")); var x = document.querySelector('[data-tvtab="' + G.tvTab + '"]'); if (x) x.focus();
});
document.addEventListener("input", function (e) { if (e.target.id === "tvQ") { G.tvQ = e.target.value; renderReleasesTV($("relBox")); } });
document.addEventListener("change", function (e) {
  if (e.target.id === "tvCat") { G.tvCat = e.target.value; renderReleasesTV($("relBox")); var s = $("tvCat"); if (s) s.focus(); }
});

export { recordOf, tvRecord, seasonNow, airLine, awardsOf, tvGatesOf, trendingTV, contendersTV, renderTrendingTV, renderReleasesTV, homeStrips, nextPremieres };
