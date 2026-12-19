/* ---------- Releases (#releases, 6 Dec 2026) ----------
   US streaming dates (When To Stream: subscription streaming with its service, or digital rental/purchase) and US
   Blu-ray / 4K dates (Blu-ray.com's release calendar), from data/releases.json (scripts/releases.mjs, every 12
   hours). Films of the festival line-ups and awards are marked and can be listed alone. */
import { $, D, G, dm, esc, festFilms, getJSON, loadFilmMeta, norm, safeUrl, slug, when } from "./state.js";
import { filmInfoFor } from "./festivals.js";

var REL={data:null,err:false,loading:false};
var MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
var PAST_H={vod:"VOD",thr:"Released in theaters",disc:"Released on Blu-ray & 4K",dop:"Released"};
function loadReleases(done){
  loadFilmMeta().then(function(){if(REL.data&&done)done()});
  if(REL.data||REL.loading)return;
  REL.loading=true;REL.err=false;
  getJSON("releases.json").then(function(v){if(!v||!Array.isArray(v.vod)||!Array.isArray(v.disc))throw new Error("bad");REL.data=v},function(){REL.err=true}).then(function(){REL.loading=false;done()});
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
// Only in the Watchlist DoPs tab (wi given): the tracked cinematographers of the film, nothing else
function dopHTML(x,wi){
  if(!wi)return"";
  var meta=filmInfoFor(x),source=Object.assign({},x,{dop:(x.dop||[]).concat(meta.dop||[])}),seen={},ws=wlDops(source,wi).filter(function(w){if(seen[w.s])return false;seen[w.s]=1;return true});
  return ws.length?'<span class="rl-dop">DoP '+ws.map(function(w){return'<a class="rl-w" href="#dop-'+esc(w.s)+'">'+esc(w.n)+"</a>"}).join(", ")+"</span>":"";
}
function sourceHTML(x){
  var u=safeUrl(x.u),host="";
  if(u){try{host=new URL(u).hostname.toLowerCase()}catch(e){}}
  var name=x.source==="dvdsreleasedates"||host.indexOf("dvdsreleasedates.com")>-1?"DVDsReleaseDates":host.indexOf("whentostream.com")>-1?"When To Stream":host.indexOf("blu-ray.com")>-1?"Blu-ray.com":"";
  return name&&u?'<a class="rl-source" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">Source: '+esc(name)+'</a>':"";
}
var TYPE={SVOD:"Streaming",PVOD:"Digital (rent/buy)"};
var dayKey=function(d){return new Date(d+"T12:00:00Z")};
function dayHead(d,today){
  var diff=Math.round((dayKey(d)-dayKey(today))/86400000);
  var wd=new Intl.DateTimeFormat("en-GB",{weekday:"long",timeZone:"UTC"}).format(dayKey(d));
  return(diff===0?"Today · ":diff===1?"Tomorrow · ":"")+wd+", "+dm(dayKey(d));
}
function vodRow(x,fi,wi){
  var e=fi[norm(x.t)],u=safeUrl(x.u);
  var label=x.type==="SVOD"?"Streaming"+(x.on?" · "+x.on:""):TYPE[x.type]||"Streaming";
  return'<li class="rl-row"><div class="rl-t">'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(x.t)+"</a>":esc(x.t))+(x.y?' <span class="rl-y">'+esc(String(x.y))+"</span>":"")+'</div><div class="rl-m"><span class="rl-k'+(x.type==="PVOD"?" pv":"")+'">'+esc(label)+"</span>"+(x.th?'<span class="na">In theaters '+esc(dm(dayKey(x.th)))+"</span>":"")+sourceHTML(x)+dopHTML(x,wi)+(e?'<a class="rl-f" href="#festival-'+esc(e.id)+'">'+esc(e.short||e.name)+"</a>":"")+"</div></li>";
}
function thrRow(x,fi,wi){
  var e=fi[norm(x.t)],u=safeUrl(x.u);
  return'<li class="rl-row"><div class="rl-t">'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(x.t)+"</a>":esc(x.t))+(x.y?' <span class="rl-y">'+esc(String(x.y))+"</span>":"")+'</div><div class="rl-m"><span class="rl-k th">In theaters</span>'+dopHTML(x,wi)+(e?'<a class="rl-f" href="#festival-'+esc(e.id)+'">'+esc(e.short||e.name)+"</a>":"")+"</div></li>";
}
function discRow(x,fi,wi){
  var e=fi[norm(x.t)],u=safeUrl(x.u);
  return'<li class="rl-row"><div class="rl-t">'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(x.t)+"</a>":esc(x.t))+(x.y?' <span class="rl-y">'+esc(String(x.y))+"</span>":"")+'</div><div class="rl-m">'+x.fmt.map(function(f){return'<span class="rl-k'+(f==="4K"?" k4":"")+'">'+esc(f)+"</span>"}).join("")+(x.studio?'<span class="na">'+esc(x.studio)+"</span>":"")+(x.ed&&x.ed.length?'<span class="na">'+esc(x.ed.join(" · "))+"</span>":"")+sourceHTML(x)+dopHTML(x,wi)+(e?'<a class="rl-f" href="#festival-'+esc(e.id)+'">'+esc(e.short||e.name)+"</a>":"")+"</div></li>";
}
// Tabs of the Releases page; counts are upcoming items (blank while a file is loading)
function tabBar(tab,n){
  var T=[["thr","In theaters"],["vod","VOD"],["disc","Blu-ray &amp; 4K"],["dop","Watchlist DoPs"]];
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
  var dopAll=mark(thrL,"thr").concat(mark(d.vod,"vod"),mark(d.disc,"disc")).filter(function(x){return wlDops(x,wi).length}).sort(function(a,b){return a.date<b.date?-1:a.date>b.date?1:0});
  var firstHome=d.firstHome||d.vod||[];
  var all=tab==="thr"?thrL:tab==="vod"?firstHome:tab==="disc"?d.disc:dopAll;
  var FIL=tab==="thr"?[["all","All"],["fest","Festival films"]]:tab==="dop"?[["all","All"],["thr","In theaters"],["vod","Streaming & digital"],["disc","Blu-ray & 4K"]]:tab==="vod"?[["all","All"],["svod","Streaming services"],["pvod","Digital (rent/buy)"],["disc","Blu-ray / DVD / 4K"],["fest","Festival films"]]:[["all","All"],["new","New films"],["catalog","Restorations & catalog"],["4k","4K"],["fest","Festival films"]];
  if(!FIL.some(function(z){return z[0]===f}))f="all";
  var keep=function(x){
    if(f==="fest")return!!fi[norm(x.t)];
    if(tab==="dop"&&(f==="thr"||f==="vod"||f==="disc"))return x._k===f;
    if(f==="svod")return x.releaseKind!=="disc"&&x.type==="SVOD";if(f==="pvod")return x.releaseKind!=="disc"&&x.type==="PVOD";if(tab==="vod"&&f==="disc")return x.releaseKind==="disc";
    if(f==="new")return x.y>=yr-1;if(f==="catalog")return x.y&&x.y<yr-1;if(f==="4k")return x.fmt.indexOf("4K")>-1;
    return true;
  };
    // Released this month (11 Dec 2026, was "the last 7 days"): from the 1st of this month to yesterday, newest first
  var mStart=today.slice(0,8)+"01";
  var L=all.filter(keep),up=L.filter(function(x){return x.date>=today}),past=L.filter(function(x){return x.date<today&&x.date>=mStart});
  var counts=function(k){var s=f;f=k;var r=all.filter(function(x){return keep(x)}).length;f=s;return r};
  var row=function(x){var k=tab==="dop"?x._k:tab==="vod"&&x.releaseKind==="disc"?"disc":tab,w=tab==="dop"?wi:null;return k==="thr"?thrRow(x,fi,w):k==="vod"?vodRow(x,fi,w):discRow(x,fi,w)};
  var by={};up.forEach(function(x){(by[x.date]=by[x.date]||[]).push(x)});
  var lim=G.relLim||60,shown=0,html="";
  Object.keys(by).sort().forEach(function(k){
    if(shown>=lim)return;
    var rows=by[k].slice(0,Math.max(0,lim-shown));shown+=rows.length;
    html+='<h3 class="dayh">'+esc(dayHead(k,today))+'</h3><ul class="rl-list">'+rows.map(row).join("")+"</ul>";
  });
  var src=tab==="thr"?'US theatrical dates from <a href="https://whentostream.com/" target="_blank" rel="noopener noreferrer">When To Stream</a>':tab==="dop"?'Films shot by cinematographers on the <a href="#watchlist">Watchlist</a> (cinematographers from Wikidata and the festival line-ups)':tab==="vod"?'Earliest listed US home-release date per film across Digital HD, streaming, Blu-ray, 4K and DVD calendars':'US disc dates from <a href="https://www.blu-ray.com/movies/releasedates.php" target="_blank" rel="noopener noreferrer">Blu-ray.com</a> and <a href="https://www.dvdsreleasedates.com/" target="_blank" rel="noopener noreferrer">DVDsReleaseDates</a>';
  var stale=tab==="vod"?!!(d.src&&d.src.wts&&d.src.wts.ok===false&&d.src.dvdsreleasedates&&d.src.dvdsreleasedates.ok===false&&d.src.bluray&&d.src.bluray.ok===false):tab==="disc"?!!(d.src&&d.src.bluray&&d.src.bluray.ok===false&&d.src.dvdsreleasedates&&d.src.dvdsreleasedates.ok===false):tab==="thr"?!!(d.src&&d.src.wts&&d.src.wts.ok===false):false;
  box.innerHTML=tabBar(tab,{thr:thrL.filter(function(x){return x.date>=today}).length,vod:firstHome.filter(function(x){return x.date>=today}).length,disc:d.disc.filter(function(x){return x.date>=today}).length,dop:dopAll.filter(function(x){return x.date>=today}).length})
    +'<div class="chips rl-fil" role="group" aria-label="Filter">'+FIL.map(function(z){var n=counts(z[0]);return n||z[0]==="all"||z[0]===f?'<button type="button" class="chip" data-relf="'+z[0]+'" aria-pressed="'+(f===z[0])+'">'+esc(z[1])+'<span class="n">'+n+"</span></button>":""}).join("")+"</div>"
    +'<p class="rl-src">'+src+(d.updatedAt?" · updated "+esc(when(d.updatedAt)):"")+(stale?" · <b>last update failed, earlier list shown</b>":"")+"</p>"
    +(html||'<p class="empty">'+(tab==="dop"?"No upcoming release of a film shot by a Watchlist cinematographer.":"No upcoming release here"+(f!=="all"?" with this filter":"")+".")+"</p>")
    +(up.length>shown?'<button type="button" class="more" id="relMore">Show more ('+(up.length-shown)+")</button>":"")
    +(past.length?'<section class="rl-past" aria-labelledby="relPastH"><h3 class="dayh" id="relPastH">'+esc(PAST_H[tab]+" since 1 "+MONTHS[+today.slice(5,7)-1])+' <span class="n">'+past.length+'</span></h3>'+pastHTML(past,today,row)+"</section>":"");
  $("relSub").textContent=up.length+" upcoming";
}
// Released since the 1st: grouped by day like the upcoming list (a date heading, then the films), newest first
function pastHTML(past,today,row){
  var by={},keys=[];past.forEach(function(x){var k=x.date;if(!by[k]){by[k]=[];keys.push(k)}by[k].push(x)});
  keys.sort(function(a,b){return a<b?1:a>b?-1:0});
  return keys.map(function(k){return'<h4 class="dayh">'+esc(dayHead(k,today))+'</h4><ul class="rl-list">'+by[k].map(row).join("")+"</ul>"}).join("");
}
function relClick(e){
  var t=e.target.closest&&e.target.closest("[data-reltab],[data-relf],#relMore,#relRetry");if(!t)return;
  if(t.id==="relRetry"){REL.err=false;renderReleases();return}
  if(t.id==="relMore"){G.relLim=(G.relLim||60)+60;renderReleases();return}
  if(t.hasAttribute("data-reltab")){G.relTab=t.getAttribute("data-reltab");G.relF="all";G.relLim=60}
  else G.relF=t.getAttribute("data-relf");
  renderReleases();
}
export { REL, loadReleases, renderReleases, relClick };
