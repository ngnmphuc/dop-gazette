// watchlist.js: Watchlist table and DoP profiles (archive-wide counts from data/feed/dop-stats.json).
// ES module, loaded by index.html without a build step.
import { $, LS, loadErrHTML, D, G, REPO, dm, dmy, esc, feedAll, festFilms, ft, getJSON, norm, slug, ts, ui, when, ensureFest } from "./state.js";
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
  $("watchBody").innerHTML=wf.length?wf.map(function(w){var k=slug(w.name);var nb=dopBookCount(k);return'<tr data-prof="'+k+'"><td><a href="#dop-'+k+'">'+esc(w.name)+"</a>"+' <button type="button" class="wl-pf" data-prof="'+k+'" aria-haspopup="dialog" aria-label="Filmography and awards of '+esc(w.name)+'">Profile</button>'+(nb?' <a class="bk-n" href="#books-dop-'+k+'" aria-label="'+esc(nb+(nb>1?" books":" book")+" by or about "+w.name)+'">'+nb+(nb>1?" books":" book")+"</a>":"")+(w.fav?' <span class="fav" title="Featured">★</span>':"")+(w.added&&Date.now()-ts(w.added)<14*864e5?' <span class="ok-tag">New</span>':"")+awLine(w)+'</td><td class="sm">'+esc(hintTxt(w))+"</td>"+(ts(nc[w.id])?'<td class="tm">'+esc(when(ts(nc[w.id])))+"</td>":'<td class="na">Not checked yet</td>')+(lastStory[k]?'<td class="tm">'+esc(dm(new Date(lastStory[k])))+"</td>":'<td class="na">'+(ts(nc[w.id])?"No recent news":"—")+"</td>")+'<td class="n">'+(cnt[k]||"")+"</td>"+(G.admin?'<td><a class="rm" href="'+esc(issueUrl("remove",w.name))+'" target="_blank" rel="noopener noreferrer" title="Opens a pre-filled GitHub issue">Remove</a></td>':"")+"</tr>"}).join(""):'<tr><td colspan="'+(G.admin?6:5)+'">'+(ws.length?"No name matches.":LS.wl==="err"&&!D.wl?loadErrHTML("wl","span"):(D.wl===null?"Loading…":"The watchlist is empty."))+"</td></tr>";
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
  getJSON("feed/dop-stats.json").then(function(d){if(!d||typeof d.dops!=="object")throw new Error("bad dop-stats");D.dst=d},function(){D.dst=false}).catch(function(){D.dst=false}).then(function(){if(ui.r&&ui.r.v==="home"){var host=$("hSpotBody");if(host)Array.prototype.forEach.call(host.querySelectorAll(".sp-st"),function(el){el.innerHTML=dopStatLine(el.getAttribute("data-prof")||"")})}else if(ui.r&&(ui.r.v==="watch"||ui.r.v==="dop"))renderList(ui.r)});
}

/* ---------- DoP profile panel (12 Dec 2026) ----------
   Filmography, awards won and nominations of a Watchlist cinematographer as plain text (data/dop-profiles.json,
   weekly: scripts/fetch-dop-profiles.mjs). The file loads only when a profile is first opened; the panel is a modal
   <dialog> (Esc and the close button close it, focus goes back to the row's button). */
var PROF={data:null,err:false,loading:false,wait:[]},pf={k:"",name:"",tab:"f",all:false,opener:null};
function loadProfiles(done){
  if(done)PROF.wait.push(done);
  if(PROF.data||PROF.loading){if(PROF.data)pflush();return}
  PROF.loading=true;PROF.err=false;
  getJSON("dop-profiles.json").then(function(v){if(!v||typeof v.profiles!=="object"||!v.meta)throw new Error("bad");PROF.data=v}).catch(function(){PROF.err=true}).then(function(){PROF.loading=false;pflush()});
}
function pflush(){var w=PROF.wait;PROF.wait=[];w.forEach(function(f){try{f()}catch(e){}})}
// Honorary / lifetime awards (h) get their own tab when a profile has any (12 Dec 2026)
var PF_ALL=[["f","Filmography"],["w","Awards won"],["m","Nominations"],["h","Honorary"]],PF_TABS=PF_ALL.slice(0,3);
function pfTabs(p){return PF_ALL.filter(function(t){return t[0]!=="h"||(p&&p.h&&p.h.length)})}
function pfRows(p,t){
  var L=p[t]||[];
  if(!L.length)return'<p class="na">'+(t==="f"?"No film listed yet.":t==="w"?"No award win listed.":t==="h"?"No honorary award listed.":"No nomination listed.")+"</p>";
  if(t==="f"){
    var lim=!pf.all?20:L.length;
    var films=L.slice(0,lim).map(function(r){return'<li><span class="y">'+(r[1]||"—")+"</span> <span>"+esc(r[0])+"</span></li>"}).join("");
    return'<ul class="dp-l">'+films+"</ul>"+(L.length>lim?'<button type="button" class="more" id="dpAll">Show all ('+L.length+")</button>":"");
  }
  // Group awards by film, not by festival: the film appears once and every distinct award remains listed below.
  var groups=[],byFilm=Object.create(null);
  L.forEach(function(r){
    var film=String(r[1]||"").trim(),key=film?"film|"+norm(film):"award|"+norm(r[0])+"|"+(r[2]||"");
    var g=byFilm[key];
    if(!g){g={film:film,rows:[],year:0};byFilm[key]=g;groups.push(g);}
    g.rows.push(r);g.year=Math.max(g.year,+r[2]||0);
  });
  groups.sort(function(a,b){return b.year-a.year||(a.film||a.rows[0][0]).localeCompare(b.film||b.rows[0][0],"en")});
  var lim=!pf.all?20:groups.length;
  var items=groups.slice(0,lim).map(function(g){
    if(!g.film)return"<li><span class='y'>"+(g.year||"—")+"</span> <span>"+esc(g.rows[0][0])+"</span></li>";
    var detail=g.rows.map(function(r){return"<div><span class='y'>"+(r[2]||"—")+"</span> "+esc(r[0])+"</div>"}).join("");
    var count=g.rows.length+" "+(t==="w"?(g.rows.length===1?"win":"wins"):(g.rows.length===1?"nomination":"nominations"));
    return"<li><span class='y'>"+(g.year||"—")+"</span> <span>"+esc(g.film)+" <span class='mute'>· "+count+"</span></span><div class='dp-award-detail'>"+detail+"</div></li>";
  }).join("");
  return'<ul class="dp-l">'+items+"</ul>"+(groups.length>lim?'<button type="button" class="more" id="dpAll">Show all ('+groups.length+" film groups)</button>":"");
}
// Camera prizes from Festivals & Awards (data/festivals.json, refreshed by every gather run) go straight into the
// profile (12 Dec 2026): a nomination or a win of this cinematographer that the weekly profile file does not have
// yet is added to Awards won / Nominations (same award body, year ±1 and film = already listed)
var NOT_CAM_P=/artistic contribution|cam[eé]ra d.or|lifetime|honorary|career achievement|president'?s award|board of governors/i;
function festNames(who){
  var s0=String(who||"").replace(/"[^"]*"|“[^”]*”/g," ").replace(/\([^)]*\)/g," ").replace(/,?\s*:.*$/," ").replace(/\s+/g," ").trim();
  var parts=s0.split(/\s*(?:,|;|\/|&|\band\b|\by\b|\bet\b|\bund\b)\s*/i).filter(Boolean);
  return parts.length>4?[]:parts;
}
function festAwardsFor(name){
  var F=D.fest;if(!F||!Array.isArray(F.festivals))return{w:[],m:[]};
  var w=wlNames().filter(function(x){return slug(x.name)===slug(name)})[0];
  var keys=[name].concat(w&&w.hints||[]).map(function(h){return norm(String(h).replace(/^[a-z]{2}(-[A-Za-z]{2})?:/,"")).trim()}).filter(Boolean);
  var out={w:[],m:[]};
  F.festivals.forEach(function(e){(e.cine||[]).forEach(function(c){
    if(!c||NOT_CAM_P.test(c.a||""))return;
    if(!festNames(c.who).some(function(n){return keys.indexOf(norm(n).trim())>-1}))return;
    out[c.winner?"w":"m"].push([(e.name||e.short||e.id)+" – "+(c.a||"Cinematography"),c.film||null,+e.year||null]);
  })});
  return out;
}
function withFestAwards(p,name){
  var ex=festAwardsFor(name);if(!ex.w.length&&!ex.m.length)return p;
  var org=function(a){return norm(String(a).split(" – ")[0]).replace(/\b(the|awards?|festival|international|film)\b/g,"").replace(/\s+/g," ").trim()};
  var fk=function(f){return norm(f||"").replace(/[^a-z0-9]+/g,"")};
  var all=[].concat(p.w||[],p.m||[],p.h||[]);
  var has=function(r){return all.some(function(q){var o1=org(q[0]),o2=org(r[0]);return(o1.indexOf(o2)>-1||o2.indexOf(o1)>-1)&&(!q[2]||!r[2]||Math.abs(q[2]-r[2])<=1)&&(!q[1]||!r[1]||fk(q[1])===fk(r[1]))})};
  var q={};for(var k in p)q[k]=p[k];
  // a win the weekly file still lists as a nomination moves to Awards won
  var winKeys=ex.w;
  q.m=(p.m||[]).filter(function(r){return!winKeys.some(function(x){var o1=org(r[0]),o2=org(x[0]);return(o1.indexOf(o2)>-1||o2.indexOf(o1)>-1)&&(!r[2]||Math.abs(r[2]-x[2])<=1)&&(!r[1]||!x[1]||fk(r[1])===fk(x[1]))})});
  all=[].concat(p.w||[],q.m,p.h||[]);
  var by=function(a,b){return(b[2]||0)-(a[2]||0)};
  q.w=(p.w||[]).concat(ex.w.filter(function(r){return!has(r)})).sort(by);
  all=[].concat(q.w,q.m,p.h||[]);
  q.m=q.m.concat(ex.m.filter(function(r){return!has(r)})).sort(by);
  return q;
}
function pfRender(){
  var box=$("dpBody");if(!box)return;
  var pend='<p class="dp-pend">Filmography and awards data pending next weekly update.</p>';
  if(!PROF.data){box.innerHTML=PROF.err?pend+'<p><button type="button" class="linkbtn" id="dpRetry">Retry</button></p>':'<p class="dp-pend" aria-busy="true">Loading filmography and awards…</p>';return}
  var p=PROF.data.profiles[pf.k];
  if(D.fest)p=withFestAwards(p||{n:pf.name,f:[],w:[],m:[]},pf.name);
  if(!p||!(p.f.length||p.w.length||p.m.length||(p.h&&p.h.length))){box.innerHTML=pend;return}
  var n=function(x,a,b){return x+" "+(x===1?a:b)};
  PF_TABS=pfTabs(p);
  var cur=PF_TABS.filter(function(t){return t[0]===pf.tab})[0]||PF_TABS[0];
  box.innerHTML='<p class="dp-sum">'+esc(n(p.f.length,"film","films")+" · "+n(p.w.length,"win","wins")+" · "+n(p.m.length,"nomination","nominations")+(p.h&&p.h.length?" · "+p.h.length+" honorary":""))+"</p>"
    +'<div class="dp-tabs" role="tablist" aria-label="Profile sections">'+PF_TABS.map(function(t){var on=t[0]===cur[0];return'<button type="button" role="tab" id="dpt-'+t[0]+'" aria-controls="dpPanel" aria-selected="'+on+'" tabindex="'+(on?0:-1)+'" data-pft="'+t[0]+'">'+t[1]+' <span class="n">'+p[t[0]].length+"</span></button>"}).join("")+"</div>"
    +'<div id="dpPanel" role="tabpanel" aria-labelledby="dpt-'+cur[0]+'" tabindex="0">'+pfRows(p,cur[0])+"</div>"
    +'<p class="dp-src">Information courtesy of IMDb (imdb.com). Used with permission. Also from Wikidata, Wikipedia and Festivals & Awards'+(PROF.data.meta.generatedAt?" · updated "+esc(when(ts(PROF.data.meta.generatedAt))):"")+"</p>";
}
function openProfile(k,name,opener){
  var d=$("dopProf");if(!d)return;
  pf={k:k,name:name||findName(k)||k,tab:"f",all:false,opener:opener||document.activeElement};
  $("dpT").textContent=pf.name;
  pfRender();
  if(!d.open){if(d.showModal)d.showModal();else d.setAttribute("open","")}
  if(!PROF.data)loadProfiles(function(){if(pf.k===k)pfRender()});
  if(!D.fest)ensureFest().then(function(){if(pf.k===k)pfRender()});
  var x=$("dpClose");if(x)x.focus();
}
function closeProfile(){var d=$("dopProf");if(d&&d.open){if(d.close)d.close();else d.removeAttribute("open")}}
function profClick(e){
  var t=e.target;if(!t||!t.closest)return;
  var d=$("dopProf");
  if(d&&t===d){closeProfile();return} // a click on the backdrop
  if(t.closest("#dpClose")){closeProfile();return}
  if(t.closest("#dpRetry")){PROF.err=false;pfRender();loadProfiles(function(){pfRender()});return}
  if(t.closest("[data-pft]"))pf.all=false;
  if(t.closest("#dpAll")){pf.all=true;pfRender();var f=document.querySelector("#dpPanel li:nth-child(21)");if(f)f.setAttribute("tabindex","-1"),f.focus();return}
  var tb=t.closest("[data-pft]");if(tb){pf.tab=tb.getAttribute("data-pft");pfRender();var nb=$("dpt-"+pf.tab);if(nb)nb.focus();return}
  // A Watchlist row (anywhere but its links) or a Profile button
  var b=t.closest("button[data-prof]")||(!t.closest("a,button,input,select,summary")&&t.closest("#watchBody tr[data-prof]"));
  if(b){var k=b.getAttribute("data-prof"),w=wlNames().filter(function(x){return slug(x.name)===k})[0];openProfile(k,w?w.name:"",b.tagName==="BUTTON"?b:b.querySelector("button[data-prof]"))}
}
function profKey(e){
  // Arrow keys move between the tabs
  var tb=e.target&&e.target.closest&&e.target.closest("[data-pft]");if(!tb||(e.key!=="ArrowRight"&&e.key!=="ArrowLeft"&&e.key!=="Home"&&e.key!=="End"))return;
  var i=PF_TABS.findIndex(function(t){return t[0]===pf.tab}),L=PF_TABS.length;
  i=e.key==="Home"?0:e.key==="End"?L-1:(i+(e.key==="ArrowRight"?1:-1)+L)%L;
  e.preventDefault();pf.tab=PF_TABS[i][0];pf.all=false;pfRender();$("dpt-"+pf.tab).focus();
}
function profClosed(){var o=pf.opener;pf.opener=null;if(o&&o.isConnected&&o.focus)o.focus()}

export { PROF, loadProfiles, openProfile, closeProfile, profClick, profKey, profClosed, awActive, awardSlugs, awLine, wlNames, hintTxt, findName, issueUrl, renderWatchPanel, dopStatLine, loadDopStats };
