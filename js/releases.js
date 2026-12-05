/* ---------- Releases (#releases, 6 Dec 2026) ----------
   US streaming dates (When To Stream: subscription streaming with its service, or digital rental/purchase) and US
   Blu-ray / 4K dates (Blu-ray.com's release calendar), from data/releases.json (scripts/releases.mjs, every 12
   hours). Films of the festival line-ups and awards are marked and can be listed alone. */
import { $, D, G, dm, esc, festFilms, getJSON, norm, safeUrl, when } from "./state.js";

var REL={data:null,err:false,loading:false};
function loadReleases(done){
  if(REL.data||REL.loading)return;
  REL.loading=true;REL.err=false;
  getJSON("releases.json").then(function(v){if(!v||!Array.isArray(v.vod)||!Array.isArray(v.disc))throw new Error("bad");REL.data=v},function(){REL.err=true}).then(function(){REL.loading=false;done()});
}
// Titles of the festival line-ups and awards (normalised) → the festival to link
function festIndex(){
  var m={};festFilms().forEach(function(o){var k=norm(o.f.t||"");if(k&&!m[k])m[k]=o.e});return m;
}
var TYPE={SVOD:"Streaming",PVOD:"Digital (rent/buy)"};
var dayKey=function(d){return new Date(d+"T12:00:00Z")};
function dayHead(d,today){
  var diff=Math.round((dayKey(d)-dayKey(today))/86400000);
  var wd=new Intl.DateTimeFormat("en-GB",{weekday:"long",timeZone:"UTC"}).format(dayKey(d));
  return(diff===0?"Today · ":diff===1?"Tomorrow · ":"")+wd+", "+dm(dayKey(d));
}
function vodRow(x,fi){
  var e=fi[norm(x.t)],u=safeUrl(x.u);
  var label=x.type==="SVOD"?"Streaming"+(x.on?" · "+x.on:""):TYPE[x.type]||"Streaming";
  return'<li class="rl-row"><div class="rl-t">'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(x.t)+"</a>":esc(x.t))+(x.y?' <span class="rl-y">'+esc(String(x.y))+"</span>":"")+'</div><div class="rl-m"><span class="rl-k'+(x.type==="PVOD"?" pv":"")+'">'+esc(label)+"</span>"+(x.th?'<span class="na">In theaters '+esc(dm(dayKey(x.th)))+"</span>":"")+(e?'<a class="rl-f" href="#festival-'+esc(e.id)+'">'+esc(e.short||e.name)+"</a>":"")+"</div></li>";
}
function discRow(x,fi){
  var e=fi[norm(x.t)],u=safeUrl(x.u);
  return'<li class="rl-row"><div class="rl-t">'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(x.t)+"</a>":esc(x.t))+(x.y?' <span class="rl-y">'+esc(String(x.y))+"</span>":"")+'</div><div class="rl-m">'+x.fmt.map(function(f){return'<span class="rl-k'+(f==="4K"?" k4":"")+'">'+esc(f)+"</span>"}).join("")+(x.studio?'<span class="na">'+esc(x.studio)+"</span>":"")+(x.ed&&x.ed.length?'<span class="na">'+esc(x.ed.join(" · "))+"</span>":"")+(e?'<a class="rl-f" href="#festival-'+esc(e.id)+'">'+esc(e.short||e.name)+"</a>":"")+"</div></li>";
}
function renderReleases(){
  var box=$("relBox");
  if(!REL.data){
    if(!REL.err)loadReleases(renderReleases);
    box.innerHTML=REL.err?'<p class="empty lerr" role="alert"><b>The release calendar could not be loaded.</b> <button type="button" class="linkbtn" id="relRetry">Retry</button></p>':'<p class="empty">Loading the release calendar…</p>';
    return;
  }
  var d=REL.data,tab=G.relTab==="disc"?"disc":"vod",f=G.relF||"all",fi=D.fest?festIndex():{};
  var today=d.today||new Date(Date.now()+7*3600000).toISOString().slice(0,10),yr=+today.slice(0,4);
  var all=tab==="vod"?d.vod:d.disc;
  var FIL=tab==="vod"?[["all","All"],["svod","Streaming services"],["pvod","Digital (rent/buy)"],["fest","Festival films"]]:[["all","All"],["new","New films"],["catalog","Restorations & catalog"],["4k","4K"],["fest","Festival films"]];
  if(!FIL.some(function(z){return z[0]===f}))f="all";
  var keep=function(x){
    if(f==="fest")return!!fi[norm(x.t)];
    if(f==="svod")return x.type==="SVOD";if(f==="pvod")return x.type==="PVOD";
    if(f==="new")return x.y>=yr-1;if(f==="catalog")return x.y&&x.y<yr-1;if(f==="4k")return x.fmt.indexOf("4K")>-1;
    return true;
  };
  var L=all.filter(keep),up=L.filter(function(x){return x.date>=today}),past=L.filter(function(x){return x.date<today});
  var counts=function(k){return all.filter(function(x){var s=f;f=k;var r=keep(x);f=s;return r}).length};
  var by={};up.forEach(function(x){(by[x.date]=by[x.date]||[]).push(x)});
  var lim=G.relLim||60,shown=0,html="";
  Object.keys(by).sort().forEach(function(k){
    if(shown>=lim)return;
    var rows=by[k].slice(0,Math.max(0,lim-shown));shown+=rows.length;
    html+='<h3 class="dayh">'+esc(dayHead(k,today))+'</h3><ul class="rl-list">'+rows.map(function(x){return tab==="vod"?vodRow(x,fi):discRow(x,fi)}).join("")+"</ul>";
  });
  var src=tab==="vod"?'US streaming dates from <a href="https://whentostream.com/" target="_blank" rel="noopener noreferrer">When To Stream</a>':'US disc dates from the <a href="https://www.blu-ray.com/movies/releasedates.php" target="_blank" rel="noopener noreferrer">Blu-ray.com release calendar</a>';
  var stale=d.src&&d.src[tab==="vod"?"wts":"bluray"]&&d.src[tab==="vod"?"wts":"bluray"].ok===false;
  box.innerHTML='<div class="chips rl-tabs" role="group" aria-label="Release type"><button type="button" class="pill" data-reltab="vod" aria-pressed="'+(tab==="vod")+'">Streaming &amp; digital <span class="n">'+d.vod.filter(function(x){return x.date>=today}).length+'</span></button><button type="button" class="pill" data-reltab="disc" aria-pressed="'+(tab==="disc")+'">Blu-ray &amp; 4K <span class="n">'+d.disc.filter(function(x){return x.date>=today}).length+"</span></button></div>"
    +'<div class="chips rl-fil" role="group" aria-label="Filter">'+FIL.map(function(z){var n=counts(z[0]);return n||z[0]==="all"||z[0]===f?'<button type="button" class="chip" data-relf="'+z[0]+'" aria-pressed="'+(f===z[0])+'">'+esc(z[1])+'<span class="n">'+n+"</span></button>":""}).join("")+"</div>"
    +'<p class="rl-src">'+src+(d.updatedAt?" · updated "+esc(when(d.updatedAt)):"")+(stale?" · <b>last update failed, earlier list shown</b>":"")+"</p>"
    +(html||'<p class="empty">No upcoming release here'+(f!=="all"?" with this filter":"")+".</p>")
    +(up.length>shown?'<button type="button" class="more" id="relMore">Show more ('+(up.length-shown)+")</button>":"")
    +(past.length?'<details class="rl-past"><summary>Released in the last 7 days ('+past.length+")</summary><ul class=\"rl-list\">"+past.slice().reverse().map(function(x){return(tab==="vod"?vodRow(x,fi):discRow(x,fi)).replace('<div class="rl-t">','<div class="rl-t"><span class="na">'+esc(dm(dayKey(x.date)))+"</span> ")}).join("")+"</ul></details>":"");
  $("relSub").textContent=up.length+" upcoming";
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
