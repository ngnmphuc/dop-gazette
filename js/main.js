// main.js: Entry point: event listeners and controls, install prompt, then the first route and data load.
// ES module, loaded by index.html without a build step.
import { META_KEY, metaAll, metaClean, metaPut, BK_EXPORTED_KEY, BK_REMIND_KEY, followed, mergeFollowed, $, ADMIN_KEY, BK_VERSION, D, G, PAGE, POLL_MS, applyAdmin, bkCheck, bkMsg, dayKey, dayPromises, esc, isSaved, lastPoll, loadAll, loaded, norm, offerUpdate, plural, poll, reduce, safeUrl, saved, slug, storeSaved, toast, toggleSave, ts, ui, wlFind, mergeRead, readList, dmy } from "./state.js";
import { refresh, renderChrome, renderNav, renderTicker, renderView, route, viewOf } from "./router.js";
import { loadDay, olderDayKeys, renderList, renderHome, olderKeysFor, loadOlderFor } from "./feed.js";
import { issueUrl, renderWatchPanel } from "./watchlist.js";
import { renderArchive } from "./archive.js";
import { RELEVANCE, RELEVANCE_LABEL, RESEARCH, RESEARCH_LABEL, SPAGE, histAdd, histClear, loadOlderSearch, loadSearchIndex, renderSearch, retrySearch, sugFor } from "./search.js";
import { renderAwardsNews, renderFestivals } from "./festivals.js";
import { relClick } from "./releases.js";
import { booksClick, booksInput } from "./books.js";
import { loadText, rdApply, rdItem, rdMem, rdShowTr, rdSet, rdProgress, rdStep } from "./reader.js";
import { POS_KEY, RATES, epById, fmtT, pl, plClose, plErr, plRestore, plSavePos, plSkip, plSync, plTimes, playEp, posAll, posPut, renderPods, renderReels, rl, rlClose, rlGo, rlPlay, rlSetMode, rlShowMore, rlStage } from "./media.js";
import { renderSaved, renderScope } from "./sources.js";

document.addEventListener("click",function(e){if(e.target&&e.target.id==="awMore"){G.awAll=true;renderAwardsNews()}});
RESEARCH.forEach(function(r){RESEARCH_LABEL[r[0]]=r[1]});RELEVANCE.forEach(function(r){RELEVANCE_LABEL[r[0]]=r[1]});
ui.sf={k:"",rl:"",rt:"",l:"",src:"",when:"",sort:"rel"};ui.slim=SPAGE;
window.addEventListener("hashchange",function(){route(false)});

/* ---------- controls ---------- */
function onChip(id,attr,fn){$(id).addEventListener("click",function(e){var b=e.target.closest("button["+attr+"]");if(b){fn(b.getAttribute(attr));renderView()}})}
onChip("langChips","data-lang",function(v){ui.lang=v;ui.lim=PAGE});
onChip("techChips","data-tg",function(v){ui.tg=v;ui.lim=PAGE});
onChip("podChips","data-pf",function(v){ui.pf=v;ui.plim=PAGE});
onChip("festTier","data-ft",function(v){G.festTier=v});
$("pq").addEventListener("input",function(e){ui.pq=norm(e.target.value.trim());ui.plim=PAGE;renderPods()});
$("podMore").addEventListener("click",function(){
  var b=$("podMore"),older=olderDayKeys();
  if(b.textContent==="Show more"){ui.plim+=PAGE;renderPods();return}
  if(older.length){b.disabled=true;b.textContent="Loading…";loadDay(older[0]).then(function(){if(ui.r.v==="pods")renderPods()})}
});
// Videos controls (grid and theater)
$("rlChips").addEventListener("click",function(e){var b=e.target.closest("button[data-rf]");if(!b)return;rl.filter=b.getAttribute("data-rf");rl.ser="";rl.sig="";rl.cur=rl.mode==="theater"?0:-1;renderReels("")});
$("rlGrid").addEventListener("click",function(){rlSetMode("grid")});
$("rlTheater").addEventListener("click",function(){rlSetMode("theater")});
$("rlMore").addEventListener("click",rlShowMore);
$("rlFeed").addEventListener("click",function(e){var b=e.target.closest("button[data-rgo]");if(!b)return;rlPlay(+b.getAttribute("data-rgo"))});
// Videos: a series tile's "Series · … ›" lists every video of the series; the Series chip (✕) goes back to all videos
$("v-reels").addEventListener("click",function(e){var b=e.target.closest("button[data-vser]");if(!b)return;
  rl.ser=b.getAttribute("data-vser");rl.sig="";rl.cur=rl.mode==="theater"?0:-1;renderReels("");
  try{$("rlChips").scrollIntoView({block:"start",behavior:reduce?"auto":"smooth"})}catch(err){}
  var f=$("rlChips").querySelector("button");if(f)f.focus({preventScroll:true})});
$("rlStage").addEventListener("click",function(e){
  if(e.target.closest("button[data-rplay]")){rlStage(true);return}
  var b=e.target.closest("button[data-rstep]");if(b)rlGo(+b.getAttribute("data-rstep"));
});
document.addEventListener("keydown",function(e){
  if(ui.r.v!=="reels"||rl.mode!=="theater"||e.altKey||e.ctrlKey||e.metaKey)return;
  var tg=e.target&&e.target.tagName;if(tg==="INPUT"||tg==="TEXTAREA"||tg==="SELECT")return;
  var k=e.key;
  if(k==="j"||k==="ArrowRight"){e.preventDefault();rlGo(1)}
  else if(k==="k"||k==="ArrowLeft"){e.preventDefault();rlGo(-1)}
  else if(k==="Escape"){e.preventDefault();rlClose()}
});
// Player controls
(function(){
  var a=$("plAudio");
  $("plPlay").addEventListener("click",function(){if(!pl.x)return;if(a.paused){if(pl.seekTo&&!a.currentTime&&a.readyState<1)a.preload="metadata";a.play().catch(plErr)}else a.pause()});
  $("plBack").addEventListener("click",function(){plSkip(-15)});
  $("plFwd").addEventListener("click",function(){plSkip(30)});
  $("plClose").addEventListener("click",plClose);
  $("plRate").addEventListener("click",function(){pl.rate=RATES[(RATES.indexOf(pl.rate)+1)%RATES.length];a.playbackRate=pl.rate;$("plRate").textContent=pl.rate+"×";$("plRate").setAttribute("aria-label","Change playback speed: "+pl.rate+"×")});
  var r=$("plRange");
  r.addEventListener("input",function(){pl.drag=true;var d=a.duration||0;if(d)$("plCur").textContent=fmtT(r.value/1000*d)});
  r.addEventListener("change",function(){pl.drag=false;var d=a.duration||0;if(d){a.currentTime=r.value/1000*d;plTimes()}});
  a.addEventListener("loadedmetadata",function(){if(pl.seekTo){try{a.currentTime=pl.seekTo}catch(e){}pl.seekTo=0}plTimes()});
  a.addEventListener("timeupdate",function(){plTimes();if(pl.x&&Date.now()-pl.saved>5000){pl.saved=Date.now();plSavePos()}});
  a.addEventListener("play",plSync);
  a.addEventListener("pause",function(){plSavePos();plSync();if(ui.r.v==="pods")renderPods()});
  a.addEventListener("ended",function(){if(pl.x)posPut(pl.x.id,a.duration||0,a.duration||0,true);plSync();if(ui.r.v==="pods")renderPods()});
  a.addEventListener("error",function(){if(pl.x&&a.getAttribute("src"))plErr(new Error("media"));plSync()});
  document.addEventListener("visibilitychange",function(){if(document.hidden)plSavePos()});
  window.addEventListener("pagehide",plSavePos);
})();
onChip("archiveNav","data-amon",function(v){ui.amon=v});
// Filters, sort, paging and retry on the Search page
["sfK","sfL","sfSrc","sfWhen","sfSort"].forEach(function(id){$(id).addEventListener("change",function(e){var k={sfK:"k",sfRl:"rl",sfRt:"rt",sfL:"l",sfSrc:"src",sfWhen:"when",sfSort:"sort"}[id];ui.sf[k]=e.target.value;ui.slim=SPAGE;loadSearchIndex().then(function(){loadOlderSearch()});goSearch()})});
// Active filter chips (✕ removes one), Clear all, quick chips and recent searches
$("v-search").addEventListener("click",function(e){
  var t=e.target.closest("button");if(!t)return;
  if(t.id==="sfClear"){ui.sf={k:"",rl:"",rt:"",l:"",src:"",when:"",sort:ui.sf.sort};ui.slim=SPAGE;goSearch();return}
  if(t.id==="sxHistClear"){histClear();renderSearch();return}
  var k=t.getAttribute("data-sfx");if(k){ui.sf[k]=k==="sort"?"rel":"";ui.slim=SPAGE;goSearch();return}
  k=t.getAttribute("data-qk");if(k){var v=t.getAttribute("data-qv");ui.sf[k]=ui.sf[k]===v?"":v;ui.slim=SPAGE;goSearch();return}
  var hq=t.getAttribute("data-hq");if(hq!=null){$("sq").value=hq;onSearch({target:$("sq")});return}
});
// From a hub (#topic-…) a filter change turns it into an ordinary search with the same filters
function goSearch(){if(ui.r.topic){ui.r={v:"search",p:null};try{history.replaceState(null,"","#search")}catch(e){}G.sxTopic=""}renderSearch()}
// Suggestions under the search box: ↑/↓ to move, Enter to pick, Esc to close
var sug={L:[],i:-1};
function sugShow(){
  var box=$("sqSug"),q=$("sq").value;sug.L=sugFor(q);sug.i=-1;
  if(!sug.L.length||document.activeElement!==$("sq")){box.hidden=true;$("sq").setAttribute("aria-expanded","false");box.innerHTML="";return}
  box.innerHTML=sug.L.map(function(o,i){return'<li role="option" id="sqo'+i+'" data-i="'+i+'" aria-selected="false"><span>'+esc(o.l)+'</span><em>'+esc(o.t)+(o.n?" · "+o.n:"")+"</em></li>"}).join("");
  box.hidden=false;$("sq").setAttribute("aria-expanded","true");
}
function sugHide(){$("sqSug").hidden=true;$("sq").setAttribute("aria-expanded","false");$("sq").removeAttribute("aria-activedescendant");sug.i=-1}
function sugMove(d){if(!sug.L.length)return;sug.i=(sug.i+d+sug.L.length)%sug.L.length;$("sqSug").querySelectorAll("li").forEach(function(li,i){li.setAttribute("aria-selected",String(i===sug.i))});$("sq").setAttribute("aria-activedescendant","sqo"+sug.i)}
function sugPick(i){
  var o=sug.L[i];if(!o)return;sugHide();
  if(o.src){ui.sf.src=o.src;$("sq").value="";}else $("sq").value=o.q;
  onSearch({target:$("sq")});histAdd(o.l);
}
$("sq").addEventListener("keydown",function(e){
  if(e.key==="ArrowDown"){if($("sqSug").hidden)sugShow();e.preventDefault();sugMove(1)}
  else if(e.key==="ArrowUp"){e.preventDefault();sugMove(-1)}
  else if(e.key==="Enter"){if(sug.i>-1&&!$("sqSug").hidden){e.preventDefault();sugPick(sug.i)}else{sugHide();histAdd($("sq").value)}}
  else if(e.key==="Escape"){if(!$("sqSug").hidden){e.preventDefault();sugHide()}}
});
$("sq").addEventListener("blur",function(){setTimeout(sugHide,150);if(ui.r.v==="search")histAdd($("sq").value)});
$("sqSug").addEventListener("mousedown",function(e){var li=e.target.closest("li[data-i]");if(li){e.preventDefault();sugPick(+li.getAttribute("data-i"))}});
// "/" anywhere (outside a text field) jumps to Search
document.addEventListener("keydown",function(e){if(e.key!=="/"||e.ctrlKey||e.metaKey||e.altKey)return;var tg=e.target&&e.target.tagName;if(tg==="INPUT"||tg==="TEXTAREA"||tg==="SELECT"||(e.target&&e.target.isContentEditable))return;e.preventDefault();if(ui.r.v!=="search")location.hash="search";setTimeout(function(){$("sq").focus()},50)});
document.addEventListener("click",function(e){if(e.target.id==="sxMore"){ui.slim+=SPAGE;renderSearch()}else if(e.target.id==="sxRetry")retrySearch()});
function onSearch(e){
  var raw=e.target.value;ui.q=norm(raw.trim());ui.qRaw=raw.trim();ui.slim=SPAGE;
  loadSearchIndex().then(function(){if(ui.q)loadOlderSearch()});
  if(ui.r.v!=="search"){if(ui.q)location.hash="search"}else goSearch();
  sugShow();
}
$("sq").addEventListener("input",onSearch);
// Links carrying data-sq open Search with that query (e.g. "Search all" on a DoP page)
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[data-sq]");if(!a)return;var q=a.getAttribute("data-sq");setTimeout(function(){$("sq").value=q;onSearch({target:$("sq")})},0)});
$("lq").addEventListener("input",function(e){ui.lq=norm(e.target.value.trim());ui.lim=PAGE;renderList(ui.r)});
$("aq").addEventListener("input",function(e){ui.aq=norm(e.target.value.trim());renderArchive()});
$("wq").addEventListener("input",function(e){ui.wq=norm(e.target.value.trim());renderWatchPanel()});
document.addEventListener("submit",function(e){
  if(!e.target||e.target.id!=="addForm")return;
  e.preventDefault();
  var name=$("addName").value.replace(/\s+/g," ").trim(),hints=$("addHints").value.replace(/\s+/g," ").trim(),msg=$("addMsg");
  msg.hidden=false;
  if(name.length<3||name.length>60||/https?:|www\.|@/.test(name)){msg.className="msg bad";msg.textContent="Enter a name of 3 to 60 characters.";return}
  var w=wlFind(name);
  if(w){msg.className="msg";msg.innerHTML=esc(w.name)+' is already tracked. <a href="#dop-'+slug(w.name)+'">See their stories ›</a>';return}
  var url=issueUrl("add",name,hints),win=window.open(url,"_blank");
  if(win){try{win.opener=null}catch(err){}}
  msg.className="msg ok";
  msg.innerHTML=(win?"A GitHub issue for "+esc(name)+" opened in a new tab. Click <b>Create</b> there; the name shows up in this list within a few minutes.":'Your browser blocked the new tab: <a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">open the GitHub issue</a>, then click Create.');
  $("addName").value="";$("addHints").value="";
});
// Saved: search, tag filter, notes and tags, Markdown export
$("svq").addEventListener("input",function(e){ui.svq=e.target.value;renderSaved()});
$("v-saved").addEventListener("click",function(e){
  var b=e.target.closest("button");if(!b)return;
  var t=b.getAttribute("data-svtag");if(t!=null){ui.svtag=ui.svtag===t?"":t;renderSaved();return}
  var c=b.getAttribute("data-svcol");if(c!=null){ui.svcol=ui.svcol===c?"":c;renderSaved();return}
  var k=b.getAttribute("data-svmeta");if(k){var f=b.closest("form"),ci=f.querySelector(".sv-col");metaPut(k,{note:f.querySelector("textarea").value,tags:f.querySelector("input").value.split(","),col:ci?ci.value:""});renderSaved();return}
  if(b.id==="svMd")exportMarkdown();
});
$("v-saved").addEventListener("submit",function(e){e.preventDefault()});
function exportMarkdown(){
  var ma=metaAll(),L=["# The DoP Gazette: saved stories","","Exported "+new Date().toISOString().slice(0,10)+" · "+plural(saved.length,"item","items"),""];
  saved.forEach(function(s){var m=ma[s.kind+":"+s.id]||{},u=safeUrl(s.u),t=(s.te||s.t||"").replace(/[\[\]]/g,"");L.push("- "+(u?"["+t+"]("+u+")":t)+(s.s?" · "+s.s:"")+(s.p?" · "+String(s.p).slice(0,10):""));if(m.col)L.push("  - Collection: "+m.col);if(m.tags&&m.tags.length)L.push("  - Tags: "+m.tags.join(", "));if(m.note)L.push("  - Note: "+m.note.replace(/\s*\n\s*/g," "))});
  var blob=new Blob([L.join("\n")+"\n"],{type:"text/markdown"}),a=document.createElement("a");
  a.href=URL.createObjectURL(blob);a.download="dop-gazette-saved-"+dayKey(Date.now())+".md";document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1000);
}
// Reader: text size, page colour, progress bar, J / K / S / Esc
$("v-read").addEventListener("click",function(e){var b=e.target.closest("button[data-rfs],button[data-rth]");if(!b)return;if(b.hasAttribute("data-rfs"))rdSet("fs",+b.getAttribute("data-rfs"));else rdSet("th",b.getAttribute("data-rth"))});
window.addEventListener("scroll",function(){if(ui.r.v==="read")rdProgress()},{passive:true});
window.addEventListener("hashchange",function(){setTimeout(rdProgress,0)});
document.addEventListener("keydown",function(e){
  if(ui.r.v!=="read"||e.altKey||e.ctrlKey||e.metaKey)return;
  var tg=e.target&&e.target.tagName;if(tg==="INPUT"||tg==="TEXTAREA"||tg==="SELECT"||(e.target&&e.target.isContentEditable))return;
  if(e.key==="j"){e.preventDefault();rdStep(1)}
  else if(e.key==="k"){e.preventDefault();rdStep(-1)}
  else if(e.key==="s"){var sb=document.querySelector("#readBox .actions [data-save]");if(sb){e.preventDefault();sb.click()}}
  else if(e.key==="Escape"){e.preventDefault();if(history.length>1)history.back();else location.hash=G.prevHash||"home"}
});
// DoP page: All / Articles / Videos / Podcasts
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("button[data-dtab]");if(!b)return;ui.dtab=b.getAttribute("data-dtab");ui.lim=PAGE;renderView()});
// (i) beside "Trending now": a tap opens or closes the explanation (hover and focus show it too)
// Home: latest wire filter (All / Cinematography / Film news)
$("wireFilt").addEventListener("click",function(e){var b=e.target.closest("button[data-wf],button[data-ws],button[data-unread]");if(!b)return;if(b.hasAttribute("data-unread"))ui.unread=!ui.unread;else if(b.hasAttribute("data-wf"))ui.wf=b.getAttribute("data-wf");else ui.ws=b.getAttribute("data-ws");ui.lim=PAGE;renderHome()});
$("wireTabs").addEventListener("click",function(e){var b=e.target.closest("button[data-wire]");if(!b)return;ui.wire=b.getAttribute("data-wire");ui.lim=PAGE;renderHome()});
$("trendFilters").addEventListener("click",function(e){var b=e.target.closest("button[data-trend]");if(!b)return;var v=b.getAttribute("data-trend");if(ui.trend===v)return;ui.trend=v;ui.lim=PAGE;renderHome()});
// Home: more stories, then older days from the archive
$("homeMore").addEventListener("click",function(){
  // the entries on screen (one wire, video series folded: ui.homeN from renderHome); more of them first, then older days
  if((ui.homeN||0)>ui.lim){ui.lim+=PAGE;renderHome();return}
  var older=olderKeysFor(ui.r);if(!older.length)return;
  loadOlderFor(ui.r,older[0]).then(function(){ui.lim+=PAGE;if(ui.r.v==="home")renderHome()});
  renderHome();
});
$("listMore").addEventListener("click",function(){
  // entries on screen (video series folded: ui.listN from renderList)
  if((ui.listN||0)>ui.lim){ui.lim+=PAGE;renderList(ui.r);return}
  var older=olderKeysFor(ui.r);if(!older.length)return;
  var k=older[0];
  loadOlderFor(ui.r,k).then(function(){ui.lim+=PAGE;if(viewOf(ui.r.v)==="list")renderList(ui.r)});
  renderList(ui.r);
});
document.addEventListener("click",function(e){
  var pb=e.target.closest("[data-play]");
  if(pb){var ex=epById(pb.getAttribute("data-play"));if(ex)playEp(ex);return}
  var rb=e.target.closest("button[data-rd]");
  if(rb){
    var x=rdItem;if(!x||x.id!==G.rdFor)return;
    if(rb.getAttribute("data-rd")==="retry"){delete rdMem[x.id];loadText(x,false)}
    else{G.rdShowOrig=!G.rdShowOrig;var r=rdMem[x.id];if(r&&r.hen)rdShowTr(x,r)}
    return;
  }
  var b=e.target.closest("button[data-save]");if(!b)return;
  var v=b.getAttribute("data-save"),i=v.indexOf(":"),kind=v.slice(0,i),id=v.slice(i+1);
  var on=toggleSave(kind,id);
  document.querySelectorAll('button[data-save="'+CSS.escape(v)+'"]').forEach(function(x){x.setAttribute("aria-pressed",String(on));x.textContent=x.classList.contains("rl-sv")?(on?"★":"☆"):(on?"★ Saved":"☆ Save")});
  if(ui.r.v==="saved")renderSaved();
  renderNav();// the count on Saved
});
document.addEventListener("toggle",function(e){
  var d=e.target;if(!d||d.tagName!=="DETAILS")return;
  var k=d.getAttribute("data-k");if(!k)return;
  if(d.open){ui.open.add(k);ui.shut.delete(k)}else{ui.open.delete(k);ui.shut.add(k)}
  var day=d.getAttribute("data-day");
  if(d.open&&day&&!D.fdays[day]&&!dayPromises[day])loadDay(day).then(function(){if(ui.r.v==="archive")renderArchive()});
},true);
// Broken images (blocked by the source, removed…): drop the frame, the story shows as text.
function brokenImg(img){
  if(img.closest(".rd-text,.pod")){var fig=img.closest("figure");if(fig&&!fig.textContent.trim())fig.remove();else img.remove();return}
  if(img.classList.contains("ep-art")){var sp=document.createElement("span");sp.className="ep-art";img.replaceWith(sp);return}
  if(img.classList.contains("pst")){var ps=document.createElement("span");ps.className="pst none";ps.setAttribute("aria-hidden","true");img.replaceWith(ps);return}
  if(img.id==="plArt"){img.remove();return}
  if(img.closest(".reel")){img.style.visibility="hidden";return}
  var vbox=img.closest(".vthumb,.vscreen");if(vbox){var vg=vbox.getAttribute("data-gen");if(vg)img.outerHTML=vg;else img.remove();return}
  var box=img.closest(".pic");if(!box)return;
  // A picture that fails to load is replaced by the drawn one
  var art=box.closest(".it"),g=box.getAttribute("data-gen");
  if(g){img.outerHTML=g;box.classList.add("g")}else{box.remove();if(art)art.classList.add("noimg")}
}
document.addEventListener("error",function(e){var img=e.target;if(img&&img.tagName==="IMG")brokenImg(img)},true);
// YouTube answers a missing thumbnail with a 120×90 grey placeholder instead of an error: try the standard size
// (hqdefault) for the large variants, otherwise treat it as a broken picture
document.addEventListener("load",function(e){
  var img=e.target;if(!img||img.tagName!=="IMG"||img.naturalWidth>120||!/ytimg\.com\/vi(_webp)?\//.test(img.currentSrc||img.src))return;
  var src=img.currentSrc||img.src;
  if(/\/(maxresdefault|sddefault|hq720)\./.test(src)){img.src=src.replace(/\/(maxresdefault|sddefault|hq720)\./,"/hqdefault.");return}
  brokenImg(img);
},true);
var tkEl=$("tk");
["mouseenter","focusin"].forEach(function(ev){tkEl.addEventListener(ev,function(){G.tkHold=true})});
["mouseleave","focusout"].forEach(function(ev){tkEl.addEventListener(ev,function(){G.tkHold=false})});
if(!reduce)setInterval(function(){if(G.tkHold||document.hidden)return;G.tkIdx++;renderTicker()},5000);
setInterval(renderChrome,30000);

/* ---------- install as an app ---------- */
// Theme: dark by default (index.html sets data-theme before the first paint); the button switches and remembers
function themeShow(){var dark=document.documentElement.getAttribute("data-theme")!=="light",b=$("themeBtn");if(b){b.textContent=dark?"Dark":"Light";b.setAttribute("aria-pressed",String(dark));b.setAttribute("aria-label",dark?"Dark mode on: switch to light":"Light mode on: switch to dark")}var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",dark?"#121314":"#A3132B")}
$("themeBtn").addEventListener("click",function(){var light=document.documentElement.getAttribute("data-theme")!=="light";document.documentElement.setAttribute("data-theme",light?"light":"dark");try{if(light)localStorage.setItem("dopGazette.theme","light");else localStorage.removeItem("dopGazette.theme")}catch(e){}themeShow();rdApply()});
themeShow();
window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();G.installEvt=e;$("install").hidden=false});
window.addEventListener("appinstalled",function(){G.installEvt=null;$("install").hidden=true;toast("DoP Gazette is installed on this device.")});
$("install").addEventListener("click",function(){
  if(!G.installEvt)return;
  G.installEvt.prompt();
  Promise.resolve(G.installEvt.userChoice).then(function(){G.installEvt=null;$("install").hidden=true},function(){});
});
// Registered on the live site (https); on localhost only with ?sw=1, so local edits are never hidden by a cached copy
if("serviceWorker" in navigator&&((location.protocol==="https:"&&location.hostname!=="localhost")||(location.hostname==="localhost"&&/[?&]sw=1\b/.test(location.search)))){
  // A new version of the site takes over in the background: offer a reload instead of waiting for the next visit
  var hadSW=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange",function(){if(hadSW)toast("The site was updated. Tap to reload.",function(){location.reload()})});
  window.addEventListener("load",function(){navigator.serviceWorker.register("sw.js").catch(function(){})});
}
$("errRetry").addEventListener("click",function(){var b=$("errRetry");b.disabled=true;b.textContent="Retrying…";loadAll().then(function(){b.disabled=false;b.textContent="Retry"})});
if("serviceWorker" in navigator)navigator.serviceWorker.addEventListener("message",function(e){var m=e.data||{};if(m.type==="data-updated"&&loaded&&D.fidx&&m.at&&m.at!==D.fidx.updatedAt)offerUpdate(null)});
// Award alerts: a browser notification when nominations, a line-up or the winners of a festival or awards body are
// announced (data/award-alerts.json). The page notifies while it is open (checked every five minutes, also in a
// background tab); an installed app on Chrome/Edge also checks in the background (periodic sync in sw.js). The
// announcements already notified are kept in the "dg-alerts" cache, shared with the service worker.
var AL_ON="dopGazette.awardAlerts",AL_SEEN="dopGazette.awardAlertsSeen";
function alOn(){try{return localStorage.getItem(AL_ON)==="1"&&window.Notification&&Notification.permission==="granted"}catch(e){return false}}
function alSeen(){try{return JSON.parse(localStorage.getItem(AL_SEEN)||"[]")}catch(e){return[]}}
function alStore(seen){seen=seen.slice(-200);try{localStorage.setItem(AL_SEEN,JSON.stringify(seen))}catch(e){}
  if(window.caches)caches.open("dg-alerts").then(function(c){return Promise.all([c.put("seen",new Response(JSON.stringify(seen))),c.put("on",new Response(alOn()?"1":"0"))])}).catch(function(){})}
function alShow(){var b=$("alertBtn");if(!b)return;if(!window.Notification){b.hidden=true;return}b.hidden=false;var on=alOn();b.textContent="Alerts: "+(on?"on":"off");b.setAttribute("aria-pressed",String(on));b.setAttribute("aria-label","Award alerts: "+(on?"on":"off"));b.title=on?"You get a notification when nominations or winners are announced. Tap to turn off.":"Get a notification when nominations, line-ups or winners are announced"}
function alNotify(v){
  if(!alOn())return;
  var seen=alSeen(),now=Date.now(),fresh=((v&&v.alerts)||[]).filter(function(a){return seen.indexOf(a.key)<0&&now-Date.parse(a.last)<24*36e5&&a.stories&&a.stories.length});
  if(!fresh.length)return;
  fresh.forEach(function(a){
    var s=a.stories[0],o={body:s.t+(s.s?" · "+s.s:""),tag:a.key,icon:"icons/icon-192.png",data:{url:"#read-"+s.id}};
    var shown=navigator.serviceWorker&&navigator.serviceWorker.controller?navigator.serviceWorker.ready.then(function(r){return r.showNotification(a.label,o)}):Promise.reject();
    shown.catch(function(){try{var n=new Notification(a.label,o);n.onclick=function(){window.focus();location.hash=o.data.url;n.close()}}catch(e){}});
    seen.push(a.key);
  });
  alStore(seen);
}
G.onAlerts=alNotify;
function alSync(on){if(!navigator.serviceWorker)return;navigator.serviceWorker.ready.then(function(r){if(!r.periodicSync)return;return on?r.periodicSync.register("dg-awards",{minInterval:36e5}):r.periodicSync.unregister("dg-awards")}).catch(function(){})}
if($("alertBtn")){alShow();$("alertBtn").addEventListener("click",function(){
  if(alOn()){try{localStorage.removeItem(AL_ON)}catch(e){}alStore(alSeen());alSync(false);alShow();toast("Award alerts off.");return}
  Notification.requestPermission().then(function(p){
    if(p!=="granted"){toast("Notifications are blocked for this site in the browser's settings.");alShow();return}
    try{localStorage.setItem(AL_ON,"1")}catch(e){}
    // What is already announced counts as seen: the next announcement notifies
    var seen=alSeen();((D.alerts&&D.alerts.alerts)||[]).forEach(function(a){if(seen.indexOf(a.key)<0)seen.push(a.key)});alStore(seen);
    alSync(true);alShow();toast("Award alerts on: nominations, line-ups and winners, as they are announced.");
  });
})}
if($("uRefresh"))$("uRefresh").addEventListener("click",function(){$("uRefresh").disabled=true;Promise.resolve(poll()).finally(function(){$("uRefresh").disabled=false})});
// Sources: filter as you type, status chips
if($("srcQ")){var srcT;$("srcQ").addEventListener("input",function(){clearTimeout(srcT);srcT=setTimeout(function(){ui.sq=$("srcQ").value;if(ui.r.v==="scope")renderScope()},150)});
  $("srcSt").addEventListener("click",function(e){var b=e.target.closest("[data-sst]");if(!b)return;ui.sst=b.getAttribute("data-sst");if(ui.r.v==="scope")renderScope()})}
// Tables that become stacked cards on a phone: each cell carries its column name (data-l) for the card label
function stackLabels(t){var hs=[].map.call(t.querySelectorAll("thead th"),function(th){return th.textContent.trim()});[].forEach.call(t.querySelectorAll("tbody tr"),function(tr){[].forEach.call(tr.children,function(td,i){if(hs[i]&&!td.hasAttribute("data-l"))td.setAttribute("data-l",hs[i])})})}
[].forEach.call(document.querySelectorAll("table.stk"),function(t){stackLabels(t);if(window.MutationObserver)new MutationObserver(function(){stackLabels(t)}).observe(t.tBodies[0]||t,{childList:true})});
setInterval(poll,POLL_MS);
document.addEventListener("visibilitychange",function(){if(!document.hidden&&Date.now()-lastPoll>120000)poll()});
window.addEventListener("online",function(){if(Date.now()-lastPoll>30000)poll()});
applyAdmin();
// --player-offset follows the podcast player's real height, so fixed items (the admin bar) sit above it
(function(){
  var pl=$("player"),root=document.documentElement;
  function upd(){root.style.setProperty("--player-offset",pl.hidden?"0px":Math.ceil(pl.getBoundingClientRect().height)+"px")}
  if(window.ResizeObserver)new ResizeObserver(upd).observe(pl);
  new MutationObserver(upd).observe(pl,{attributes:true,attributeFilter:["hidden"]});
  window.addEventListener("resize",upd);upd();
})();
document.addEventListener("click",function(e){if(!e.target.closest||!e.target.closest("#adminExit"))return;try{localStorage.removeItem(ADMIN_KEY)}catch(e){}G.admin=false;applyAdmin();G.navSig="";refresh();toast("Admin mode is off.")});
// Film projects: stage chips
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("button[data-stg]");if(b){ui.stg=b.getAttribute("data-stg");ui.lim=PAGE;renderList(ui.r)}});
// Releases page: tabs, filters, Show more, Retry
document.addEventListener("click",function(e){if(ui.r.v==="releases")relClick(e)});
document.addEventListener("click",function(e){if(ui.r.v==="books")booksClick(e)});
document.addEventListener("input",function(e){if(ui.r.v==="books")booksInput(e)});
// Upcoming festivals: the first 8, then all
document.addEventListener("click",function(e){if(e.target.closest&&e.target.closest("#festUpMore")){G.upAll=true;renderFestivals()}});
// Award season chip on the Watchlist (Follow was removed on 6 Dec 2026; names followed before stay in the backup)
document.addEventListener("click",function(e){
  if(e.target.closest&&e.target.closest("#wAw")){ui.waw=!ui.waw;ui.lim=PAGE;renderList(ui.r)}
});
// A reminder to export a backup when more than 5 stories were saved since the last backup (or since the reminder was
// last dismissed): saved stories live only in this browser
function remindBackup(){
  var last=0,dis=0;
  try{last=ts(localStorage.getItem(BK_EXPORTED_KEY)||"");dis=ts(localStorage.getItem(BK_REMIND_KEY)||"")}catch(e){last=Date.now()}
  var since=Math.max(last,dis),n=saved.filter(function(s){return ts(s.savedAt)>since}).length;
  var bar=$("bkRemind");
  if(n<=5){if(bar)bar.remove();return}
  if(!bar){
    bar=document.createElement("div");bar.className="wrap";bar.id="bkRemind";
    bar.innerHTML='<div class="remind" role="status"><span id="bkRemindTxt"></span><span class="remind-act"><button type="button" class="btn" id="bkRemindGo">Export backup</button><button type="button" class="linkbtn" id="bkRemindX">Dismiss</button></span></div>';
    $("errWrap").after(bar);
    $("bkRemindGo").addEventListener("click",function(){$("bkExport").click()});
    $("bkRemindX").addEventListener("click",function(){try{localStorage.setItem(BK_REMIND_KEY,new Date().toISOString())}catch(err){}bar.remove()});
  }
  $("bkRemindTxt").textContent=last?n+" stories saved since your last backup ("+dmy(new Date(last))+"). Export a new one to keep them.":n+" saved stories are kept only in this browser. Export a backup to keep them.";
}
document.addEventListener("click",function(e){if(e.target.closest&&e.target.closest(".save,[data-save]"))setTimeout(remindBackup,0)});
$("bkExport").addEventListener("click",function(){
  var data={app:"The DoP Gazette",version:BK_VERSION,exportedAt:new Date().toISOString(),saved:saved,savedMeta:metaAll(),followedDops:followed.slice(),podcastProgress:posAll(),readIds:readList().slice()};
  var blob=new Blob([JSON.stringify(data,null,1)],{type:"application/json"}),a=document.createElement("a");
  a.href=URL.createObjectURL(blob);a.download="dop-gazette-backup-"+dayKey(Date.now())+".json";document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1000);
  try{localStorage.setItem(BK_EXPORTED_KEY,data.exportedAt)}catch(e){}
  remindBackup();
  bkMsg("Backup saved: "+plural(saved.length,"story","stories")+", "+plural(followed.length,"followed cinematographer","followed cinematographers")+", "+plural(Object.keys(data.podcastProgress).length,"podcast position","podcast positions")+".");
});
$("bkFile").addEventListener("change",function(e){
  var f=e.target.files&&e.target.files[0];e.target.value="";if(!f)return;
  if(f.size>5e6){bkMsg("This file is too large to be a backup.",true);return}
  f.text().then(function(txt){
    var d;try{d=JSON.parse(txt)}catch(err){bkMsg("The file is not valid JSON, nothing was imported.",true);return}
    var why=bkCheck(d);if(why){bkMsg(why+" Nothing was imported.",true);return}
    var added=0,skipped=0;
    d.saved.forEach(function(x){
      if(!x||(x.kind!=="f"&&x.kind!=="a")||typeof x.id!=="string"||!x.id||x.id.length>40){skipped++;return}
      if(isSaved(x.kind,x.id))return;
      var clean={};Object.keys(x).forEach(function(k){var v=x[k];if(v==null||typeof v==="string"||typeof v==="number"||(Array.isArray(v)&&v.every(function(y){return typeof y==="string"})))clean[k]=v});
      if(clean.u&&!safeUrl(clean.u))delete clean.u;if(clean.i&&!safeUrl(clean.i))delete clean.i;if(clean.au&&!safeUrl(clean.au))delete clean.au;
      saved.push(clean);added++;
    });
    saved.sort(function(a,b){return ts(b.savedAt)-ts(a.savedAt)});storeSaved();
    var pos=posAll(),pAdded=0;
    Object.keys(d.podcastProgress||{}).forEach(function(id){var v=d.podcastProgress[id];if(!v||typeof v.t!=="number"||id.length>40)return;if(!pos[id]||(v.at||0)>(pos[id].at||0)){pos[id]={t:Math.max(0,Math.round(v.t)),d:Math.max(0,Math.round(+v.d||0)),r:+v.r>0&&+v.r<=3?+v.r:1,done:v.done?1:0,at:+v.at||Date.now()};pAdded++}});
    try{localStorage.setItem(POS_KEY,JSON.stringify(pos))}catch(err){}
    var fAdded=mergeFollowed(d.followedDops),mAdded=0,ma=metaAll();mergeRead(d.readIds);
    // Notes and tags: added where this device has none for that item (nothing here is overwritten)
    Object.keys(d.savedMeta||{}).forEach(function(k){if(!/^[fa]:[\w-]{1,40}$/.test(k)||ma[k])return;var c=metaClean(d.savedMeta[k]);if(c){ma[k]=c;mAdded++}});
    if(mAdded)try{localStorage.setItem(META_KEY,JSON.stringify(ma))}catch(err){}
    bkMsg("Imported "+plural(added,"story","stories")+", "+plural(fAdded,"followed cinematographer","followed cinematographers")+" and "+plural(pAdded,"podcast position","podcast positions")+(mAdded?", "+plural(mAdded,"note","notes"):"")+(skipped?" ("+skipped+" invalid entries skipped)":"")+".");
    renderSaved();G.navSig="";renderNav();if(ui.r.v==="watch"||ui.r.v==="dop")renderList(ui.r);
  },function(){bkMsg("The file could not be read.",true)});
});
plRestore();
route(true);
document.documentElement.classList.remove("js-boot");
loadAll();
remindBackup();

export { onChip, onSearch, tkEl };
