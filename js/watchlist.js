// watchlist.js: Watchlist table and DoP profiles (archive-wide counts from data/feed/dop-stats.json).
// ES module, loaded by index.html without a build step.
import { $, LS, loadErrHTML, D, G, REPO, dm, dmy, esc, feedAll, festFilms, ft, getJSON, norm, slug, ts, ui, when } from "./state.js";
import { renderHome, renderList } from "./feed.js";
import { dedupeStories } from "./dedupe.js";
import { BKS, loadBooks, dopBookCount } from "./books.js";

function wlNames(){return D.wl&&Array.isArray(D.wl.names)?D.wl.names:[]}
// Award season (scripts/award-watch.mjs): the camera-prize records of a name whose festival or awards is under way,
// newest edition first; awardSlugs() lists those names for the "Award season" filter
function awActive(w){var now=Date.now();return(w&&w.aw||[]).filter(function(r){return ts(r.from)<=now&&now<=ts(r.to)+864e5}).sort(function(a,b){return ts(a.to)-ts(b.to)})}
function awardSlugs(){return wlNames().filter(function(w){return awActive(w).length}).map(function(w){return slug(w.name)})}
function awLine(w){var A=awActive(w);if(!A.length)return"";return'<div class="sm awl">'+A.slice(0,2).map(function(r){return'<span class="'+(r.won?"aw-won":"aw-nom")+'">'+(r.won?"Won":"Nominated")+"</span> "+esc(r.n+" · "+r.a+(r.film?" ("+r.film+")":""))}).join("<br>")+"</div>"}
function hintTxt(w){return(w.hints||[]).map(function(h){return String(h).replace(/^[a-z]{2}(-[A-Za-z]{2})?:/,"")}).join(", ")}
function findName(p){
  var w=wlNames().filter(function(x){return slug(x.name)===p})[0];if(w)return w.name;
  var f=feedAll();for(var i=0;i<f.length;i++){var n=f[i].n||[];for(var j=0;j<n.length;j++)if(slug(n[j])===p)return n[j]}
  var ff=festFilms();for(var k=0;k<ff.length;k++){var ds=(ff[k].f.dop||[]).concat(ff[k].f.dir||[]);for(var m=0;m<ds.length;m++)if(slug(ds[m])===p)return ds[m]}
  return"";
}
function issueUrl(kind,name,hints){
  var q="template="+(kind==="add"?"add-dop.yml":"remove-dop.yml")+"&title="+encodeURIComponent((kind==="add"?"Add DoP: ":"Remove DoP: ")+name)+"&name="+encodeURIComponent(name);
  if(hints)q+="&hints="+encodeURIComponent(hints);
  return REPO+"/issues/new?"+q;
}
function renderWatchPanel(){
  // Book counts beside the names: data/books.json loads a moment after the table is on screen (not before)
  if(!BKS.data&&!BKS.err&&!BKS.loading&&!G.wlBooksT)G.wlBooksT=setTimeout(function(){loadBooks(function(){if(ui.r&&ui.r.v==="watch")renderList(ui.r)})},1200);
  var ws=wlNames(),nc=D.fstate&&D.fstate.nameChecked||{},cnt={};
  var lastStory={};
  // Whole-archive counts from data/feed/dop-stats.json; until it loads (or if it fails) the loaded stories are used and the note says so
  loadDopStats();
  var st=D.dst&&D.dst.dops;
  if(st)Object.keys(st).forEach(function(k){var d=st[k];if(d.totalStories)cnt[k]=d.totalStories;if(d.latestPublishedAt)lastStory[k]=ts(d.latestPublishedAt)});
  else dedupeStories(feedAll().filter(function(x){return !(D.off&&D.off.has(x.id))&&!(D.dup&&D.dup.has(x.id))}),D.dupMap,D.dupGroups).forEach(function(x){(x.n||[]).forEach(function(n){var k=slug(n),t=ft(x);cnt[k]=(cnt[k]||0)+1;if(t>(lastStory[k]||0))lastStory[k]=t})});
  $("wlScope").textContent=st?"":D.dst===false?"Archive-wide counts unavailable: showing recent stories only.":"";$("wlScope").setAttribute("data-scope",st?"archive":D.dst===false?"recent":"loading");
  var wf=ws.filter(function(w){return!ui.waw||awActive(w).length}).filter(function(w){return!ui.wq||norm(w.name+" "+(w.hints||[]).join(" ")).indexOf(ui.wq)>-1}).slice().sort(function(a,b){return(b.fav?1:0)-(a.fav?1:0)||(awActive(b).length?1:0)-(awActive(a).length?1:0)||a.name.localeCompare(b.name,"en")});
  $("watchCount").textContent=LS.wl==="err"&&!D.wl?"—":ws.length;$("watchCount").removeAttribute("aria-busy");
  // The table starts hidden in the static page: shown once it has rows (or an error to show)
  $("watchCount").closest("details").hidden=!ws.length&&!(LS.wl==="err"&&!D.wl);
  // the last column holds the owner's Remove link only: readers do not get an empty column
  var lastTh=$("watchBody").closest("table").querySelector("thead th:last-child");if(lastTh)lastTh.hidden=!G.admin;
  $("watchBody").innerHTML=wf.length?wf.map(function(w){var k=slug(w.name);var nb=dopBookCount(k);return'<tr><td><a href="#dop-'+k+'">'+esc(w.name)+"</a>"+(nb?' <a class="bk-n" href="#books-dop-'+k+'" aria-label="'+esc(nb+(nb>1?" books":" book")+" by or about "+w.name)+'">'+nb+(nb>1?" books":" book")+"</a>":"")+(w.fav?' <span class="fav" title="Featured">★</span>':"")+(w.added&&Date.now()-ts(w.added)<14*864e5?' <span class="ok-tag">New</span>':"")+awLine(w)+'</td><td class="sm">'+esc(hintTxt(w))+"</td>"+(ts(nc[w.id])?'<td class="tm">'+esc(when(ts(nc[w.id])))+"</td>":'<td class="na">Not checked yet</td>')+(lastStory[k]?'<td class="tm">'+esc(dm(new Date(lastStory[k])))+"</td>":'<td class="na">'+(ts(nc[w.id])?"No recent news":"—")+"</td>")+'<td class="n">'+(cnt[k]||"")+"</td>"+(G.admin?'<td><a class="rm" href="'+esc(issueUrl("remove",w.name))+'" target="_blank" rel="noopener noreferrer" title="Opens a pre-filled GitHub issue">Remove</a></td>':"")+"</tr>"}).join(""):'<tr><td colspan="'+(G.admin?6:5)+'">'+(ws.length?"No name matches.":LS.wl==="err"&&!D.wl?loadErrHTML("wl","span"):(D.wl===null?"Loading…":"The watchlist is empty."))+"</td></tr>";
}

/* ---------- data ---------- */
function dopStatLine(k){
  loadDopStats();
  var d=D.dst&&D.dst.dops&&D.dst.dops[k];
  if(!D.dst)return"";
  if(!d||!d.totalStories)return"<div>No story in the archive names this cinematographer yet.</div>";
  return"<div>"+d.totalStories+" "+(d.totalStories===1?"story":"stories")+" in the archive · latest: "+(d.latestStoryId?'<a href="#read-'+esc(d.latestStoryId)+'">'+esc(d.latestTitle||"story")+"</a>":"")+(d.latestPublishedAt?" ("+esc(dmy(new Date(ts(d.latestPublishedAt))))+")":"")+' · <a href="#search" data-sq="'+esc(d.name)+'">Search all</a></div>';
}
function loadDopStats(){
  if(D.dst!==undefined)return;
  D.dst=null;
  getJSON("feed/dop-stats.json").then(function(d){if(!d||typeof d.dops!=="object")throw new Error("bad dop-stats");D.dst=d},function(){D.dst=false}).catch(function(){D.dst=false}).then(function(){if(ui.r&&ui.r.v==="home")renderHome();else if(ui.r&&(ui.r.v==="watch"||ui.r.v==="dop"))renderList(ui.r)});
}

export { awActive, awardSlugs, awLine, wlNames, hintTxt, findName, issueUrl, renderWatchPanel, dopStatLine, loadDopStats };
