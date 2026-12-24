/* ---------- Releases (#releases, 6 Dec 2026) ----------
   US streaming dates (When To Stream: subscription streaming with its service, or digital rental/purchase) and US
   Blu-ray / 4K dates (Blu-ray.com's release calendar), from data/releases.json (scripts/releases.mjs, every 12
   hours). Films of the festival line-ups and awards are marked and can be listed alone. */
import { nomineeFilm } from "./trendingfilmcore.js";
import { posterHTML, dopLinks, TBA, usdRow } from "./festivals.js";
import { $, D, G, dm, esc, festFilms, getJSON, loadFilmMeta, filmMetadataFor, filmsNamed, norm, slug, when } from "./state.js";

var REL={data:null,err:false,loading:false};
var MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
var PAST_H={vod:"VOD",thr:"Released in theaters",disc:"Released on physical media",dop:"Released"};
function loadReleases(done){
  loadFilmMeta().then(function(){if(REL.data&&done)done()});
  if(REL.data||REL.loading)return;
  REL.loading=true;REL.err=false;
  getJSON("releases.json").then(function(v){if(!v||!Array.isArray(v.vod)||!Array.isArray(v.disc))throw new Error("bad");REL.data=v},function(){REL.err=true}).then(function(){REL.loading=false;done()});
}
// The day of each kind for one film, from the same list the Releases tab shows: {thr, vod, disc} (first day of each)
var RI=null;
function releaseDays(f){
  if(!REL.data)return{};
  if(!RI||RI.src!==REL.data){
    RI={src:REL.data,im:{},t:{}};
    ["thr","vod","disc"].forEach(function(k){(REL.data[k]||[]).forEach(function(x){
      if(!x.date)return;
      var im=x.im||x.imdb,put=function(m,key){if(!key)return;var o=m[key]||(m[key]={});if(!o[k]||x.date<o[k])o[k]=x.date};
      put(RI.im,im);put(RI.t,x.t&&x.y?norm(x.t)+"|"+x.y:"");
    })});
  }
  var a=RI.im[f.im||""]||{},b=RI.t[norm(f.t||"")+"|"+(f.y||"")]||{};
  return{thr:a.thr||b.thr||"",vod:a.vod||b.vod||"",disc:a.disc||b.disc||""};
}
// Titles of the festival line-ups and awards (normalised) → the festival to link
function festIndex(){
  var m={};festFilms().forEach(function(o){var k=norm(o.f.t||"");if(k&&!m[k])m[k]=o.e});return m;
}
// Cinematographers of a release: Wikidata (x.dop, from scripts/releases.mjs), else the festival line-ups' film info
var FD=null;
function festDops(){
  if(FD||!D.fest)return FD||{};
  FD={};var info=D.fest.filmInfo||{};
  festFilms().forEach(function(o){var k=norm(o.f.t||""),v=o.f.dop||(o.f.wp&&info[o.f.wp]&&info[o.f.wp].dop)||"";if(k&&v&&!FD[k])FD[k]=String(v).split(/\s*(?:,|;|\band\b|&)\s*/).filter(Boolean)});
  return FD;
}
function dopsOf(x){return x.dop&&x.dop.length?x.dop:festDops()[norm(x.t)]||[]}
// Watchlist names and their other spellings → the cinematographer's page
function wlIndex(){
  var m={};((D.wl&&D.wl.names)||[]).forEach(function(w){var s=slug(w.name);[w.name].concat(w.hints||[]).forEach(function(h){var k=norm(String(h).replace(/^[a-z]{2}(-[A-Za-z]{2})?:/,""));if(k&&!m[k])m[k]={n:w.name,s:s}})});return m;
}
function wlDops(x,wi){return dopsOf(x).map(function(n){return wi[norm(n)]}).filter(Boolean)}
var TYPE={SVOD:"Streaming",PVOD:"Digital (rent/buy)"};
var dayKey=function(d){return new Date(d+"T12:00:00Z")};
function dayHead(d,today){
  var diff=Math.round((dayKey(d)-dayKey(today))/86400000);
  var wd=new Intl.DateTimeFormat("en-GB",{weekday:"long",timeZone:"UTC"}).format(dayKey(d));
  return(diff===0?"Today · ":diff===1?"Tomorrow · ":"")+wd+", "+dm(dayKey(d));
}
// One film card for every tab, laid out like Trending Films: poster, title, what comes out where, genre, director,
// cinematographer, ratings and box office. "TBA" until a source gives the fact, never left out.
function metaOf(x){
  var m=filmMetadataFor(Object.assign({},x,{im:x.im||x.imdb||""}));
  // a calendar row without an id: the identified film of that title by the same cinematographer, or of that season
  return m&&(m.im||m.dir&&m.dir.length)?m:nomineeFilm({t:x.t,y:x.y},x.y||+String(x.date).slice(0,4),(x.dop||[]).join(", "),filmsNamed(x.t),norm)||m||{};
}
function relCard(x,fi,kind){
  var e=fi[norm(x.t)],m=metaOf(x);
  function pick(k){var a=x[k],b=m[k];return Array.isArray(a)&&a.length?a:Array.isArray(b)&&b.length?b:a&&!Array.isArray(a)?a:b&&!Array.isArray(b)?b:null}
  var dop=[],seen={};dopsOf(x).concat(m.dop||[]).forEach(function(n){var k=slug(n);if(k&&!seen[k]){seen[k]=1;dop.push(n)}});
  var ir=+(x.ir||m.ir||x.imdbRating||m.imdbRating||0),rt=pick("rt"),gro=pick("gro"),dir=pick("dir"),g=pick("g");
  var tag=kind==="thr"?'<span class="rl-k th">In theaters</span>':kind==="vod"?'<span class="rl-k'+(x.type==="PVOD"?" pv":"")+'">'+esc(x.type==="SVOD"?"Streaming"+(x.on?" · "+x.on:""):TYPE[x.type]||"Streaming")+"</span>":(x.fmt||[]).map(function(f){return'<span class="rl-k'+(f==="4K"?" k4":"")+'">'+esc(f)+"</span>"}).join("");
  var extra=(kind==="vod"&&x.th?'<span class="na">In theaters '+esc(dm(dayKey(x.th)))+"</span>":"")+(kind==="disc"&&x.studio?'<span class="na">'+esc(x.studio)+"</span>":"")+(kind==="disc"&&x.ed&&x.ed.length?'<span class="na">'+esc(x.ed.join(" · "))+"</span>":"")+(e?'<a class="rl-f" href="#festival-'+esc(e.id)+'">'+esc(e.short||e.name)+"</a>":"");
  return'<li class="film rl-row">'+posterHTML({t:x.t,img:m.img||x.img})+'<div class="fb"><h4 class="rl-t">'+esc(x.t)+(x.y?' <span class="rl-y">'+esc(String(x.y))+"</span>":"")+'</h4><div class="rl-m">'+tag+extra+"</div>"
    +'<div class="gn">'+(g&&g.length?esc(g.slice(0,3).join(" · ")):"Genre "+TBA)+"</div>"
    +'<div class="cr"><span><em>Director</em>'+(dir&&dir.length?esc(dir.join(", ")):TBA)+"</span><span><em>Cinematographer</em>"+(dop.length?dopLinks(dop):TBA)+"</span></div>"
    +'<div class="fx"><span class="fx-r"><b>IMDb</b> '+(ir?esc(ir.toFixed(1)):TBA)+'</span><span class="fx-r"><b>RT</b> '+(rt?esc(String(rt)):TBA)+"</span>"+usdRow("Box office",gro,x.y||m.y)+"</div></div></li>";
}
// Tabs of the Releases page; counts are upcoming items (blank while a file is loading)
function tabBar(tab,n){
  var T=[["thr","In theaters"],["vod","VOD"],["disc","Blu-ray"],["dop","Watchlist DoPs"]];
  return'<div class="chips rl-tabs" role="group" aria-label="Release type">'+T.map(function(t){return'<button type="button" class="pill" data-reltab="'+t[0]+'" aria-pressed="'+(tab===t[0])+'">'+t[1]+(n[t[0]]!=null?' <span class="n">'+n[t[0]]+"</span>":"")+"</button>"}).join("")+"</div>";
}
function renderReleases(){
  var box=$("relBox");
  if(!REL.data){
    if(!REL.err)loadReleases(renderReleases);
    box.innerHTML=REL.err?'<p class="empty lerr" role="alert"><b>The release calendar could not be loaded.</b> <button type="button" class="linkbtn" id="relRetry">Retry</button></p>':'<p class="empty">Loading the release calendar…</p>';
    return;
  }
  var d=REL.data,tab=/^(vod|disc|dop)$/.test(G.relTab||"")?G.relTab:"thr",f=G.relF||"all",fi=D.fest?festIndex():{},wi=wlIndex();
  var today=d.today||new Date(Date.now()+7*3600000).toISOString().slice(0,10),yr=+today.slice(0,4);
  // Watchlist DoPs: streaming and discs of films shot by a tracked cinematographer
  var mark=function(L,k){return L.map(function(x){return Object.assign({_k:k},x)})};
  var thrL=d.thr||[];
  // Blu-ray: new films only (24 Dec 2026). A re-issue of an older film, in 4K or not, is not listed; nor is one whose year is unknown
  var discL=(d.disc||[]).filter(function(x){return x.y>=yr-1});
  var dopAll=mark(thrL,"thr").concat(mark(d.vod,"vod"),mark(discL,"disc")).filter(function(x){return wlDops(x,wi).length}).sort(function(a,b){return a.date<b.date?-1:a.date>b.date?1:0});
  var all=tab==="thr"?thrL:tab==="vod"?d.vod:tab==="disc"?discL:dopAll;
  var FIL=tab==="thr"?[["all","All"],["fest","Festival films"]]:tab==="dop"?[["all","All"],["thr","In theaters"],["vod","Streaming & digital"],["disc","Physical releases"]]:tab==="vod"?[["all","All"],["svod","Streaming services"],["pvod","Digital (rent/buy)"],["fest","Festival films"]]:[["all","Latest films"],["fest","Festival films"]];
  if(!FIL.some(function(z){return z[0]===f}))f="all";
  var keep=function(x){
    if(f==="fest")return!!fi[norm(x.t)];
    if(tab==="dop"&&(f==="thr"||f==="vod"||f==="disc"))return x._k===f;
    if(f==="svod")return x.type==="SVOD";if(f==="pvod")return x.type==="PVOD";
    return true;
  };
    // Released this month (11 Dec 2026, was "the last 7 days"): from the 1st of this month to yesterday, newest first
  var mStart=today.slice(0,8)+"01";
  var L=all.filter(keep),up=L.filter(function(x){return x.date>=today}),past=L.filter(function(x){return x.date<today&&x.date>=mStart});
  var counts=function(k){var s=f;f=k;var r=all.filter(function(x){return keep(x)}).length;f=s;return r};
  var row=function(x){return relCard(x,fi,tab==="dop"?x._k:tab==="vod"&&x.releaseKind==="disc"?"disc":tab)};
  var by={};up.forEach(function(x){(by[x.date]=by[x.date]||[]).push(x)});
  var lim=G.relLim||60,shown=0,html="";
  Object.keys(by).sort().forEach(function(k){
    if(shown>=lim)return;
    var rows=by[k].slice(0,Math.max(0,lim-shown));shown+=rows.length;
    html+='<h3 class="dayh">'+esc(dayHead(k,today))+'</h3><ul class="films rl-list">'+rows.map(row).join("")+"</ul>";
  });
  var stale=tab==="vod"?!!(d.src&&d.src.wts&&d.src.wts.ok===false&&d.src.dvdsreleasedates&&d.src.dvdsreleasedates.ok===false&&d.src.bluray&&d.src.bluray.ok===false):tab==="disc"?!!(d.src&&d.src.bluray&&d.src.bluray.ok===false&&d.src.dvdsreleasedates&&d.src.dvdsreleasedates.ok===false):tab==="thr"?!!(d.src&&d.src.wts&&d.src.wts.ok===false):false;
  box.innerHTML=tabBar(tab,{thr:thrL.filter(function(x){return x.date>=today}).length,vod:(d.vod||[]).filter(function(x){return x.date>=today}).length,disc:discL.filter(function(x){return x.date>=today}).length,dop:dopAll.filter(function(x){return x.date>=today}).length})
    +'<div class="chips rl-fil" role="group" aria-label="Filter">'+FIL.map(function(z){var n=counts(z[0]);return n||z[0]==="all"||z[0]===f?'<button type="button" class="chip" data-relf="'+z[0]+'" aria-pressed="'+(f===z[0])+'">'+esc(z[1])+'<span class="n">'+n+"</span></button>":""}).join("")+"</div>"
    +'<p class="rl-src">'+(d.updatedAt?"Updated "+esc(when(d.updatedAt)):"")+(stale?" · <b>last update failed, earlier list shown</b>":"")+"</p>"
    +(html||'<p class="empty">'+(tab==="dop"?"No upcoming release of a film shot by a Watchlist cinematographer.":"No upcoming release here"+(f!=="all"?" with this filter":"")+".")+"</p>")
    +(up.length>shown?'<button type="button" class="more" id="relMore">Show more ('+(up.length-shown)+")</button>":"")
    +(past.length?'<section class="rl-past" aria-labelledby="relPastH"><h3 class="dayh" id="relPastH">'+esc(PAST_H[tab]+" since 1 "+MONTHS[+today.slice(5,7)-1])+' <span class="n">'+past.length+'</span></h3>'+pastHTML(past,today,row)+"</section>":"");
  $("relSub").textContent=up.length+" upcoming";
}
// Released since the 1st: grouped by day like the upcoming list (a date heading, then the films), newest first
function pastHTML(past,today,row){
  var by={},keys=[];past.forEach(function(x){var k=x.date;if(!by[k]){by[k]=[];keys.push(k)}by[k].push(x)});
  keys.sort(function(a,b){return a<b?1:a>b?-1:0});
  return keys.map(function(k){return'<h4 class="dayh">'+esc(dayHead(k,today))+'</h4><ul class="films rl-list">'+by[k].map(row).join("")+"</ul>"}).join("");
}
function relClick(e){
  var t=e.target.closest&&e.target.closest("[data-reltab],[data-relf],#relMore,#relRetry");if(!t)return;
  if(t.id==="relRetry"){REL.err=false;renderReleases();return}
  if(t.id==="relMore"){G.relLim=(G.relLim||60)+60;renderReleases();return}
  if(t.hasAttribute("data-reltab")){G.relTab=t.getAttribute("data-reltab");G.relF="all";G.relLim=60}
  else G.relF=t.getAttribute("data-relf");
  renderReleases();
}
export { releaseDays, REL, loadReleases, renderReleases, relClick };
