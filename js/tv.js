// tv.js: the TV Series side of the site (27 Dec 2026): Home's third part, Trending, and Releases. The series come from
// data/tv.json (scripts/tv-series.mjs: the owner's list, and nominated, acclaimed or widely reported series that pass a
// quality gate); awards come from festivals.json, stories from the two streams. js/tvcore.js says what is television.
// ES module, loaded by index.html without a build step.
import { $, D, G, dm, dmy, esc, feedAll, ft, isSynd, loaded, loadErrHTML, plural, safeUrl, slug, ts, tt } from "./state.js";
import { TBA, dopLinks, fShort, festList, festivalHref, posterHTML } from "./festivals.js";
import { storyTv, tvSeries } from "./feed.js";
import { key } from "./tvcore.js";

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
    });
  }
  return AW.by[key(s.t)] || { n: 0, w: 0, cam: 0, camW: 0, ev: [], who: "" };
  function put(t, e, a, cam, won, who) {
    var k = key(t); if (!k) return;
    var r = AW.by[k] || (AW.by[k] = { n: 0, w: 0, cam: 0, camW: 0, ev: [], who: "", seen: {} }), id = e.id + e.year + "|" + a, had = r.seen[id];
    if (!had) { r.n++; if (won) r.w++; var v = r.ev.filter(function (x) { return x.e === e; })[0]; if (!v) r.ev.push(v = { e: e, n: 0, w: 0 }); v.n++; if (won) v.w++; r.seen[id] = { won: won }; }
    else if (won && !had.won) { had.won = true; r.w++; r.ev.filter(function (x) { return x.e === e; })[0].w++; }
    if (cam && !r.seen["c" + id]) { r.seen["c" + id] = 1; r.cam++; if (won) r.camW++; }
    if (cam && who && !r.who) r.who = who;
  }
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
// The series that stay: ended, or between seasons, rated 8.5 or more by a wide audience, or chosen by the owner
function greats() {
  var hot = {}; trendingTV().forEach(function (o) { hot[o.s.k] = 1; });
  return tvSeries().filter(function (s) { return !hot[s.k] && s.seasons.length && (s.why === "owner" ? s.ir >= 8.2 : s.ir >= 8.5 && s.iv >= 50000); }).sort(function (a, b) { return b.ir - a.ir || b.iv - a.iv; });
}
/* ---------- cards ---------- */
function asFilm(s) { return { t: s.t, img: s.img, im: s.im, media: "tv" }; }
function trailer(s) { return "https://www.youtube.com/results?search_query=" + encodeURIComponent(s.t + (s.now && s.now.s ? " season " + s.now.s.n : " TV series") + " official trailer"); }
function facts(s) {
  var n = [];
  if (s.ir) n.push('<span class="fx-r" title="IMDb user rating, ' + (+s.iv).toLocaleString("en-GB") + ' votes"><b>IMDb</b> ' + esc(s.ir.toFixed(1)) + "</span>");
  if (s.rt) n.push('<span class="fx-r" title="Rotten Tomatoes Tomatometer"><b>RT</b> ' + esc(String(s.rt).replace(/%?$/, "%")) + "</span>");
  if (s.net) n.push("<span><em>Network</em> " + esc(s.net) + "</span>");
  if (s.seasons.length && s.fmt !== "limited") n.push("<span><em>Seasons</em> " + s.seasons.length + "</span>");
  var c = s.seasons.filter(function (x) { return x.ep; }).slice(-1)[0]; if (c) n.push("<span><em>Episodes</em> " + c.ep + (s.fmt === "limited" ? "" : " in season " + c.n) + "</span>");
  return n.length ? '<div class="fx">' + n.join("") + "</div>" : "";
}
function card(s, opt) {
  opt = opt || {};
  var u = trailer(s), H = opt.h || "h3";
  return '<li class="film tvc">' + (opt.rank ? '<span class="rk">' + opt.rank + "</span>" : "") + posterHTML(asFilm(s), u) + '<div class="fb"><' + H + '><a class="film-tr" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer" title="Find the trailer on YouTube">' + esc(s.t) + "</a></" + H + ">"
    + '<p class="tv-air ' + seasonNow(s).state + '">' + esc(airLine(s)) + "</p>" + (s.g.length ? '<div class="gn">' + esc(s.g.join(" · ")) + "</div>" : "")
    + '<div class="cr">' + (s.by && s.by.length ? "<span><em>Created by</em>" + esc(s.by.join(", ")) + "</span>" : "") + "<span><em>Cinematographer</em>" + (s.dop && s.dop.length ? dopLinks(s.dop) : TBA) + "</span></div>" + facts(s) + (opt.more || "") + "</div></li>";
}
function trendCard(o, i) {
  var a = o.a, circ = a.ev.slice().sort(function (x, y) { return ts(y.e.end || y.e.start) - ts(x.e.end || x.e.start); }).slice(0, 5).map(function (v) {
    return '<a href="' + esc(festivalHref(v.e)) + '">' + esc(fShort(v.e)) + "</a> " + (v.w ? '<b class="tw">★ ' + esc(plural(v.w, "win", "wins")) + "</b>" : '<span class="na">' + esc(plural(v.n, "nomination", "nominations")) + "</span>"); }).join(" · ");
  var buzz = o.stories ? '<div class="buzz"><b>' + esc(plural(o.stories, "story", "stories")) + " · " + esc(plural(o.outlets, "outlet", "outlets")) + "</b></div>" : "";
  var news = o.news.slice(0, 3).map(function (x) { return '<li><a href="#read-' + esc(x.id) + '">' + esc(tt(x)) + '</a> <span class="na">' + esc(x.s || x.d || "") + "</span></li>"; }).join("");
  return card(o.s, { rank: i + 1, more: buzz + (circ ? '<div class="circ"><em>Awards</em> ' + circ + "</div>" : "") + (news ? '<ul class="tnews">' + news + "</ul>" : "") });
}
function posterLi(s, sub, i) {
  return "<li>" + posterHTML(asFilm(s), trailer(s)) + (i ? '<span class="ps-n">' + i + "</span>" : "") + '<b><a class="film-tr" href="' + esc(trailer(s)) + '" target="_blank" rel="noopener noreferrer" title="Find the trailer on YouTube">' + esc(s.t) + "</a></b>" + (sub || "") + "</li>";
}
function noData(what) { return '<p class="empty">' + (D.tv === false ? loadErrHTML("tv", "span") : loaded && D.tv ? what : "Loading…") + "</p>"; }

/* ---------- Trending ---------- */
function renderTrendingTV(box) {
  if (!D.tv) { box.innerHTML = noData(""); return; }
  var L = trendingTV(), C = greats(), lim = G.tvLim || 30;
  box.innerHTML = (L.length ? '<ol class="films tfilms">' + L.slice(0, lim).map(trendCard).join("") + "</ol>" + (L.length > lim ? '<button type="button" class="more-btn" data-tvmore="tvLim">Show all (' + L.length + ")</button>" : "") : noData("No series to rank yet."))
    + (C.length ? '<section class="tv-great" aria-labelledby="tvGreatH"><h2 class="dayh" id="tvGreatH">The greats</h2><ul class="posters wrapg">' + C.slice(0, G.tvGreat ? C.length : 24).map(function (s) { return posterLi(s, "<span>" + esc(airLine(s)) + "</span><i>IMDb " + esc(s.ir.toFixed(1)) + "</i>"); }).join("") + "</ul>" + (C.length > 24 && !G.tvGreat ? '<button type="button" class="more-btn" data-tvmore="tvGreat">Show all (' + C.length + ")</button>" : "") + "</section>" : "");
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
  var R = releaseLists(), tab = TABS.some(function (t) { return t[0] === G.tvTab; }) ? G.tvTab : "air", q = key(G.tvQ || ""), day = today(), last = "", html = "";
  var L = R[tab].filter(function (o) { return !q || key([o.s.t, o.s.net, (o.s.dop || []).join(" "), (o.s.by || []).join(" "), o.s.g.join(" ")].join(" ")).indexOf(q) > -1; });
  L.forEach(function (o) {
    var d = tab === "done" ? o.n.end : o.n.s.s, dd = dayDiff(d, day), m = at(d);
    var head = tab === "soon" ? (dd === 0 ? "Today" : dd === 1 ? "Tomorrow" : dd <= 7 ? "In the next 7 days" : m.toLocaleDateString("en-GB", { month: "long", year: "numeric" })) : tab === "air" ? (dd >= -7 ? "Began this week" : "Began in " + m.toLocaleDateString("en-GB", { month: "long", year: "numeric" })) : "Ended in " + m.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    if (head !== last) { html += (last ? "</ul>" : "") + '<h3 class="dayh">' + esc(head) + '</h3><ul class="films rl-list">'; last = head; }
    var nx = tab === "air" && o.s.next && o.s.next.d >= day ? "<span><em>Next episode</em> " + esc(dayDiff(o.s.next.d, day) === 0 ? "today" : dm(at(o.s.next.d))) + (o.s.next.e ? " · episode " + o.s.next.e : "") + "</span>" : "";
    html += card(o.s, { h: "h4", more: '<div class="fx rel"><span><em>Premiere</em> ' + esc(dmy(at(o.n.s.s))) + "</span>" + (o.n.s.e && o.n.s.e !== o.n.s.s ? "<span><em>Finale</em> " + esc(dmy(at(o.n.s.e))) + "</span>" : "") + nx + "</div>" });
  });
  var f = document.activeElement && document.activeElement.id === "tvQ" ? $("tvQ").selectionStart : -1;
  box.innerHTML = '<div class="views rl-tabs t3" role="group" aria-label="Which seasons">' + TABS.map(function (t) { return '<button type="button" data-tvtab="' + t[0] + '" aria-pressed="' + (t[0] === tab) + '">' + t[1] + ' <span class="n">' + R[t[0]].length + "</span></button>"; }).join("") + "</div>"
    + '<div class="mtools"><input type="search" class="search" id="tvQ" placeholder="Series, network, cinematographer…" aria-label="Find a series" autocomplete="off" value="' + esc(G.tvQ || "") + '"></div>' + (html ? html + "</ul>" : '<p class="empty">No series here' + (q ? " with this search" : "") + ".</p>");
  if (f > -1) { $("tvQ").focus(); try { $("tvQ").setSelectionRange(f, f); } catch (e) { /* not selectable */ } }
  $("relSub").textContent = R.air.length + " on air · " + R.soon.length + " coming up";
}
/* ---------- Home ---------- */
// Most nominated for cinematography, television only: the prizes of the last 14 months
function contendersTV() {
  return tvSeries().map(function (s) { return { s: s, a: awardsOf(s) }; }).filter(function (o) { return o.a.cam > 0 && safeUrl(o.s.img); }).sort(function (x, y) { return y.a.cam * 2 + y.a.camW - x.a.cam * 2 - x.a.camW || y.a.n - x.a.n || x.s.t.localeCompare(y.s.t); }).slice(0, 14);
}
function homeStrips() {
  var T = trendingTV().filter(function (o) { return safeUrl(o.s.img); }).slice(0, 10), C = contendersTV();
  return { trend: T.length < 3 ? "" : T.map(function (o, i) { return posterLi(o.s, "<span>" + esc(airLine(o.s)) + "</span>", i + 1); }).join(""),
    cam: C.length < 3 ? "" : C.map(function (o) { var d = (o.s.dop || [])[0]; return posterLi(o.s, (d ? '<span><a href="#dop-' + esc(slug(d)) + '">' + esc(d) + "</a></span>" : "") + "<i>" + esc(plural(o.a.cam, "nomination", "nominations")) + (o.a.camW ? " · " + esc(plural(o.a.camW, "win", "wins")) : "") + "</i>"); }).join("") };
}
function nextPremieres() {
  var L = D.tv ? releaseLists().soon.slice(0, 5) : [];
  return L.length ? '<div class="hfest"><h2 class="box-h hsec"><span>Next premieres</span><a href="#releases-tv">All ›</a></h2><ol>' + L.map(function (o) { return "<li><b>" + esc(o.s.t) + '</b><span class="hf-d">' + (o.s.fmt === "limited" ? "" : "Season " + o.n.s.n + " · ") + esc(dm(at(o.n.s.s))) + " · " + esc(o.s.net) + "</span></li>"; }).join("") + "</ol></div>" : "";
}
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-tvtab],[data-tvmore]"); if (!b) return;
  if (b.hasAttribute("data-tvmore")) { G[b.getAttribute("data-tvmore")] = 999; renderTrendingTV($("filmsBox")); return; }
  G.tvTab = b.getAttribute("data-tvtab"); renderReleasesTV($("relBox")); var x = document.querySelector('[data-tvtab="' + G.tvTab + '"]'); if (x) x.focus();
});
document.addEventListener("input", function (e) { if (e.target.id === "tvQ") { G.tvQ = e.target.value; renderReleasesTV($("relBox")); } });

export { seasonNow, airLine, awardsOf, trendingTV, contendersTV, renderTrendingTV, renderReleasesTV, homeStrips, nextPremieres };
