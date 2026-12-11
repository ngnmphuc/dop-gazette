/* ---------- Releases (#releases, 6 Dec 2026) ----------
   US streaming dates (When To Stream: subscription streaming with its service, or digital rental/purchase) and US
   Blu-ray / 4K dates (Blu-ray.com's release calendar), from data/releases.json (scripts/releases.mjs, every 12
   hours). Films of the festival line-ups and awards are marked and can be listed alone. */
import { $, D, G, dm, esc, festFilms, getJSON, norm, safeUrl, slug, when } from "./state.js";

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
  var seen={},ws=wlDops(x,wi).filter(function(w){if(seen[w.s])return false;seen[w.s]=1;return true});
  return ws.length?'<span class="rl-dop">DoP '+ws.map(function(w){return'<a class="rl-w" href="#dop-'+esc(w.s)+'">'+esc(w.n)+"</a>"}).join(", ")+"</span>":"";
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
  return'<li class="rl-row"><div class="rl-t">'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(x.t)+"</a>":esc(x.t))+(x.y?' <span class="rl-y">'+esc(String(x.y))+"</span>":"")+'</div><div class="rl-m"><span class="rl-k'+(x.type==="PVOD"?" pv":"")+'">'+esc(label)+"</span>"+(x.th?'<span class="na">In theaters '+esc(dm(dayKey(x.th)))+"</span>":"")+dopHTML(x,wi)+(e?'<a class="rl-f" href="#festival-'+esc(e.id)+'">'+esc(e.short||e.name)+"</a>":"")+"</div></li>";
}
function thrRow(x,fi,wi){
  var e=fi[norm(x.t)],u=safeUrl(x.u);
  return'<li class="rl-row"><div class="rl-t">'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(x.t)+"</a>":esc(x.t))+(x.y?' <span class="rl-y">'+esc(String(x.y))+"</span>":"")+'</div><div class="rl-m"><span class="rl-k th">In theaters</span>'+dopHTML(x,wi)+(e?'<a class="rl-f" href="#festival-'+esc(e.id)+'">'+esc(e.short||e.name)+"</a>":"")+"</div></li>";
}
function discRow(x,fi,wi){
  var e=fi[norm(x.t)],u=safeUrl(x.u);
  return'<li class="rl-row"><div class="rl-t">'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(x.t)+"</a>":esc(x.t))+(x.y?' <span class="rl-y">'+esc(String(x.y))+"</span>":"")+'</div><div class="rl-m">'+x.fmt.map(function(f){return'<span class="rl-k'+(f==="4K"?" k4":"")+'">'+esc(f)+"</span>"}).join("")+(x.studio?'<span class="na">'+esc(x.studio)+"</span>":"")+(x.ed&&x.ed.length?'<span class="na">'+esc(x.ed.join(" · "))+"</span>":"")+dopHTML(x,wi)+(e?'<a class="rl-f" href="#festival-'+esc(e.id)+'">'+esc(e.short||e.name)+"</a>":"")+"</div></li>";
}
// Tabs of the Releases page; counts are upcoming items (blank while a file is loading)
function tabBar(tab,n){
  var T=[["thr","In theaters"],["vod","Streaming &amp; digital"],["disc","Blu-ray &amp; 4K"],["dop","Watchlist DoPs"],["books","Books"]];
  return'<div class="chips rl-tabs" role="group" aria-label="Release type">'+T.map(function(t){return'<button type="button" class="pill" data-reltab="'+t[0]+'" aria-pressed="'+(tab===t[0])+'">'+t[1]+(n[t[0]]!=null?' <span class="n">'+n[t[0]]+"</span>":"")+"</button>"}).join("")+"</div>";
}
/* ---------- Books (11 Dec 2026): upcoming film and cinematography books, data/books.json (scripts/books.mjs, Google
   Books and Open Library, every 24 hours). Dated to the day, the month, or (next year onwards) the year only. ---------- */
var BK={data:null,err:false,loading:false};
function loadBooks(done){
  if(BK.data||BK.loading)return;
  BK.loading=true;BK.err=false;
  getJSON("books.json").then(function(v){if(!v||!Array.isArray(v.books))throw new Error("bad");BK.data=v},function(){BK.err=true}).then(function(){BK.loading=false;done()});
}
var MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
function bkToday(){return(BK.data&&BK.data.today)||new Date(Date.now()+7*3600000).toISOString().slice(0,10)}
// Upcoming: a day after today, a month from this month on (its exact day unknown), a year after this year
function bkUp(b,today){return b.prec==="day"?b.date>today:b.prec==="month"?b.date>=today.slice(0,7):b.date>today.slice(0,4)}
function bookCount(){if(!BK.data)return null;var t=bkToday();return BK.data.books.filter(function(b){return bkUp(b,t)}).length}
function bkWhen(b){var p=b.date.split("-");return b.prec==="day"?+p[2]+" "+MONTHS[+p[1]-1].slice(0,3)+" "+p[0]:b.prec==="month"?MONTHS[+p[1]-1]+" "+p[0]+" (day not announced)":p[0]+" (date not announced)"}
function bkGroup(b){var p=b.date.split("-");return b.prec==="year"?p[0]+" · date not announced":MONTHS[+p[1]-1]+" "+p[0]}
function bookRow(b){
  var u=safeUrl(b.u),img=safeUrl(b.img);
  return'<li class="rl-row bk">'+(img?'<img class="bk-c" src="'+esc(img)+'" alt="" width="46" height="68" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">':"")+'<div class="bk-b"><div class="rl-t">'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(b.t)+"</a>":esc(b.t))+(b.sub?'<span class="bk-s">'+esc(b.sub)+"</span>":"")+'</div><div class="rl-m">'+(b.topic==="cine"?'<span class="rl-k k4">Cinematography</span>':'<span class="rl-k">Film</span>')+'<span>'+esc((b.au||[]).join(", "))+"</span>"+(b.pub?'<span class="na">'+esc(b.pub)+"</span>":"")+'<span class="na">'+esc(bkWhen(b))+"</span>"+(b.isbn?'<span class="na">ISBN '+esc(b.isbn)+"</span>":"")+"</div></div></li>";
}
function renderBooks(){
  var box=$("relBox");
  if(!BK.data){
    if(!BK.err)loadBooks(renderBooks);
    box.innerHTML=tabBar("books",{})+(BK.err?'<p class="empty lerr" role="alert"><b>The book list could not be loaded.</b> <button type="button" class="linkbtn" id="bkRetry">Retry</button></p>':'<p class="empty">Loading upcoming books…</p>');
    return;
  }
  var d=BK.data,today=bkToday(),f=/^(cine|film)$/.test(G.relF||"")?G.relF:"all";
  var keep=function(b){return f==="all"||b.topic===f};
  var all=d.books.filter(keep),up=all.filter(function(b){return bkUp(b,today)}),past=all.filter(function(b){return!bkUp(b,today)});
  // Month groups in date order; year-only books after the dated ones of that year
  var key=function(b){return b.prec==="year"?b.date+"-13":b.date.slice(0,7)};
  var by={};up.forEach(function(b){(by[key(b)]=by[key(b)]||[]).push(b)});
  var lim=G.relLim||60,shown=0,html="";
  Object.keys(by).sort().forEach(function(k){if(shown>=lim)return;var rows=by[k].slice(0,lim-shown);shown+=rows.length;html+='<h3 class="dayh">'+esc(bkGroup(rows[0]))+'</h3><ul class="rl-list">'+rows.map(bookRow).join("")+"</ul>"});
  var cnt=function(k){return d.books.filter(function(b){return(k==="all"||b.topic===k)&&bkUp(b,today)}).length};
  var R=REL.data,rt=R&&(R.today||today);
  var counts=R?{thr:(R.thr||[]).filter(function(x){return x.date>=rt}).length,vod:R.vod.filter(function(x){return x.date>=rt}).length,disc:R.disc.filter(function(x){return x.date>=rt}).length,books:bookCount()}:{books:bookCount()};
  var fail=[d.src&&d.src.google&&d.src.google.ok===false?"Google Books":"",d.src&&d.src.openlibrary&&d.src.openlibrary.ok===false?"Open Library":""].filter(Boolean);
  box.innerHTML=tabBar("books",counts)
    +'<div class="chips rl-fil" role="group" aria-label="Filter">'+[["all","All"],["cine","Cinematography"],["film","Film & cinema"]].map(function(z){return'<button type="button" class="chip" data-relf="'+z[0]+'" aria-pressed="'+(f===z[0])+'">'+esc(z[1])+'<span class="n">'+cnt(z[0])+"</span></button>"}).join("")+"</div>"
    +'<p class="rl-src">Publication dates from <a href="https://books.google.com/" target="_blank" rel="noopener noreferrer">Google Books</a> and <a href="https://openlibrary.org/" target="_blank" rel="noopener noreferrer">Open Library</a>; publishers may move them'+(d.updatedAt?" · updated "+esc(when(d.updatedAt)):"")+(fail.length?" · <b>"+esc(fail.join(" and "))+": last update failed, earlier list shown</b>":"")+"</p>"
    +(html||'<p class="empty">No upcoming book here'+(f!=="all"?" with this filter":"")+".</p>")
    +(up.length>shown?'<button type="button" class="more" id="relMore">Show more ('+(up.length-shown)+")</button>":"")
    +(past.length?'<details class="rl-past"><summary>Published in the last 60 days ('+past.length+')</summary><ul class="rl-list">'+past.slice().reverse().map(bookRow).join("")+"</ul></details>":"");
  $("relSub").textContent=up.length+" upcoming";
}
function renderReleases(){
  var box=$("relBox");
  if(G.relTab==="books"){renderBooks();if(!REL.data&&!REL.err)loadReleases(function(){if(G.relTab==="books")renderBooks()});return}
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
  var all=tab==="thr"?thrL:tab==="vod"?d.vod:tab==="disc"?d.disc:dopAll;
  var FIL=tab==="thr"?[["all","All"],["fest","Festival films"]]:tab==="dop"?[["all","All"],["thr","In theaters"],["vod","Streaming & digital"],["disc","Blu-ray & 4K"]]:tab==="vod"?[["all","All"],["svod","Streaming services"],["pvod","Digital (rent/buy)"],["fest","Festival films"]]:[["all","All"],["new","New films"],["catalog","Restorations & catalog"],["4k","4K"],["fest","Festival films"]];
  if(!FIL.some(function(z){return z[0]===f}))f="all";
  var keep=function(x){
    if(f==="fest")return!!fi[norm(x.t)];
    if(tab==="dop"&&(f==="thr"||f==="vod"||f==="disc"))return x._k===f;
    if(f==="svod")return x.type==="SVOD";if(f==="pvod")return x.type==="PVOD";
    if(f==="new")return x.y>=yr-1;if(f==="catalog")return x.y&&x.y<yr-1;if(f==="4k")return x.fmt.indexOf("4K")>-1;
    return true;
  };
  var L=all.filter(keep),up=L.filter(function(x){return x.date>=today}),past=L.filter(function(x){return x.date<today});
  var counts=function(k){return all.filter(function(x){var s=f;f=k;var r=keep(x);f=s;return r}).length};
  var row=function(x){var k=tab==="dop"?x._k:tab,w=tab==="dop"?wi:null;return k==="thr"?thrRow(x,fi,w):k==="vod"?vodRow(x,fi,w):discRow(x,fi,w)};
  var by={};up.forEach(function(x){(by[x.date]=by[x.date]||[]).push(x)});
  var lim=G.relLim||60,shown=0,html="";
  Object.keys(by).sort().forEach(function(k){
    if(shown>=lim)return;
    var rows=by[k].slice(0,Math.max(0,lim-shown));shown+=rows.length;
    html+='<h3 class="dayh">'+esc(dayHead(k,today))+'</h3><ul class="rl-list">'+rows.map(row).join("")+"</ul>";
  });
  var src=tab==="thr"?'US theatrical dates from <a href="https://whentostream.com/" target="_blank" rel="noopener noreferrer">When To Stream</a>':tab==="dop"?'Films shot by cinematographers on the <a href="#watchlist">Watchlist</a> (cinematographers from Wikidata and the festival line-ups)':tab==="vod"?'US streaming dates from <a href="https://whentostream.com/" target="_blank" rel="noopener noreferrer">When To Stream</a>':'US disc dates from the <a href="https://www.blu-ray.com/movies/releasedates.php" target="_blank" rel="noopener noreferrer">Blu-ray.com release calendar</a>';
  var sk=tab==="vod"||tab==="thr"?"wts":tab==="disc"?"bluray":"",stale=sk&&d.src&&d.src[sk]&&d.src[sk].ok===false;
  box.innerHTML=tabBar(tab,{thr:thrL.filter(function(x){return x.date>=today}).length,vod:d.vod.filter(function(x){return x.date>=today}).length,disc:d.disc.filter(function(x){return x.date>=today}).length,dop:dopAll.filter(function(x){return x.date>=today}).length,books:bookCount()})
    +'<div class="chips rl-fil" role="group" aria-label="Filter">'+FIL.map(function(z){var n=counts(z[0]);return n||z[0]==="all"||z[0]===f?'<button type="button" class="chip" data-relf="'+z[0]+'" aria-pressed="'+(f===z[0])+'">'+esc(z[1])+'<span class="n">'+n+"</span></button>":""}).join("")+"</div>"
    +'<p class="rl-src">'+src+(d.updatedAt?" · updated "+esc(when(d.updatedAt)):"")+(stale?" · <b>last update failed, earlier list shown</b>":"")+"</p>"
    +(html||'<p class="empty">'+(tab==="dop"?"No upcoming release of a film shot by a Watchlist cinematographer.":"No upcoming release here"+(f!=="all"?" with this filter":"")+".")+"</p>")
    +(up.length>shown?'<button type="button" class="more" id="relMore">Show more ('+(up.length-shown)+")</button>":"")
    +(past.length?'<details class="rl-past"><summary>Released in the last 7 days ('+past.length+")</summary><ul class=\"rl-list\">"+past.slice().reverse().map(function(x){return row(x).replace('<div class="rl-t">','<div class="rl-t"><span class="na">'+esc(dm(dayKey(x.date)))+"</span> ")}).join("")+"</ul></details>":"");
  $("relSub").textContent=up.length+" upcoming";
}
function relClick(e){
  var t=e.target.closest&&e.target.closest("[data-reltab],[data-relf],#relMore,#relRetry,#bkRetry");if(!t)return;
  if(t.id==="bkRetry"){BK.err=false;renderReleases();return}
  if(t.id==="relRetry"){REL.err=false;renderReleases();return}
  if(t.id==="relMore"){G.relLim=(G.relLim||60)+60;renderReleases();return}
  if(t.hasAttribute("data-reltab")){G.relTab=t.getAttribute("data-reltab");G.relF="all";G.relLim=60}
  else G.relF=t.getAttribute("data-relf");
  renderReleases();
}
export { REL, BK, loadReleases, renderReleases, relClick };
