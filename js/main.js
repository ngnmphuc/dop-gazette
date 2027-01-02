// main.js: Entry point: event listeners and controls, install prompt, then the first route and data load.
// ES module, loaded by index.html without a build step.
import { CODE_V, $, ADMIN_KEY, D, G, PAGE, POLL_MS, applyAdmin, dayKey, dayPromises, ensureFest, esc, lastPoll, loadAll, loaded, norm, offerUpdate, plural, poll, forceRefresh, reduce, safeUrl, slug, toast, ts, ui, wlFind, readList, dmy } from "./state.js?v=b1373db";
import { refresh, renderChrome, renderNav, renderTicker, renderView, route, viewOf } from "./router.js?v=b1373db";
import { loadDay, olderDayKeys, renderList, olderKeysFor, loadOlderFor } from "./feed.js?v=b1373db";
import { renderHome } from "./home.js?v=b1373db";
import { issueUrl, renderWatchPanel } from "./watchlist.js?v=b1373db";
import { dopClick } from "./dop.js?v=b1373db";
import { renderArchive } from "./archive.js?v=b1373db";
import { RELEVANCE, RELEVANCE_LABEL, RESEARCH, RESEARCH_LABEL, SPAGE, histAdd, histClear, loadOlderSearch, loadSearchIndex, renderSearch, retrySearch, sugFor } from "./search.js?v=b1373db";
import { renderAwardsNews, renderFestivals } from "./festivals.js?v=b1373db";
import { relClick, relInput } from "./releases.js?v=b1373db";
import { booksClick, booksInput } from "./books.js?v=b1373db";
import { screenplaysClick, screenplaysInput } from "./screenplays.js?v=b1373db";
import { appleEmbed, huntStory, loadText, rdApply, rdItem, rdMem, rdShowTr, rdSet, rdProgress, rdStep } from "./reader.js?v=b1373db";
import { techInit } from "./techniques.js?v=b1373db";
import { txInit } from "./transcript.js?v=b1373db";
import { canPlay, isPod, isVid, arPlay, arWatch, POS_KEY, RATES, epById, fmtT, pl, plClose, plCycleRate, plDuration, plErr, plRestore, plSavePos, plSeekFrac, plSkip, plSync, plTimes, plToggle, plToggleTakeaways, plToggleVideo, playEp, posAll, posPut, renderPods, renderReels, rl, rlClose, rlGo, rlPlay, rlSetMode, rlShowMore, rlStage } from "./media.js?v=b1373db";
import { renderScope } from "./sources.js?v=b1373db";
/* In the minutes after a deploy a cache can still hand out the previous page with the new code; parts the code needs are
   then missing and the page stays empty. Load the page once more. */
(function(){
  var v=(/[?&]v=([\w-]+)/.exec(import.meta.url)||[])[1]||"";
  if(!v||!CODE_V||v===CODE_V)return;
  try{if(sessionStorage.getItem("dg.stale")===CODE_V)return;sessionStorage.setItem("dg.stale",CODE_V)}catch(e){return}
  location.reload();
})();

document.addEventListener("click",function(e){if(e.target&&e.target.id==="awMore"){G.awAll=true;renderAwardsNews()}});
RESEARCH.forEach(function(r){RESEARCH_LABEL[r[0]]=r[1]});RELEVANCE.forEach(function(r){RELEVANCE_LABEL[r[0]]=r[1]});
ui.sf={k:"",rl:"",rt:"",l:"",src:"",when:"",sort:"rel"};ui.slim=SPAGE;
window.addEventListener("hashchange",function(){route(false)});

/* ---------- controls ---------- */
function onChip(id,attr,fn){$(id).addEventListener("click",function(e){var b=e.target.closest("button["+attr+"]");if(b){fn(b.getAttribute(attr));renderView()}})}
onChip("langChips","data-lang",function(v){ui.lang=v;ui.lim=PAGE});
onChip("techChips","data-tg",function(v){ui.tg=v;ui.lim=PAGE});
["podShow","podDop"].forEach(function(id){$(id).addEventListener("change",function(e){if(id==="podShow")ui.pf=e.target.value;else ui.pd=e.target.value;ui.plim=PAGE;ui.arN=15;renderPods()})});
// The archive of Videos and Podcasts: its views, years, order, players
[["v-pods",renderPods],["v-reels",function(){renderReels("")}]].forEach(function(z){
  var pods=z[0]==="v-pods",set=function(k,v){if(pods)ui[k==="arch"?"pv":k]=k==="arch"?v?"arch":"":v;else rl[k]=v},n0=pods?15:12;
  $(z[0]).addEventListener("click",function(e){
    var b=e.target.closest("[data-mview],[data-aryr],[data-armore],[data-arplay],[data-arwatch]");if(!b)return;
    if(b.hasAttribute("data-arplay")){arPlay(b.getAttribute("data-arplay"));return}
    if(b.hasAttribute("data-arwatch")){arWatch(b.getAttribute("data-arwatch"));return}
    if(b.hasAttribute("data-armore")){var L=$(z[0]).querySelectorAll("[data-ar]").length;set("arN",(pods?ui.arN||15:rl.arN)+(pods?30:24));z[1]();var a=($(z[0]).querySelectorAll("[data-ar]")[L]||document.createElement("i")).querySelector("h3 a,h4 a,h3 button");if(a)a.focus({preventScroll:true});return}
    if(b.hasAttribute("data-aryr")){var y=b.getAttribute("data-aryr");set("arY",y);set("arN",n0);z[1]();var p=$(z[0]).querySelector('[data-aryr="'+y+'"]');if(p)p.focus({preventScroll:true});return}
    var arch=b.getAttribute("data-mview")==="arch";
    set("arch",arch);set("arN",n0);set("arY","");if(!pods&&rl.mode==="theater")rlSetMode("grid");z[1]();
    var on=$(z[0]).querySelector('.mview [aria-pressed="true"]');if(on)on.focus({preventScroll:true});
  });
  $(z[0]).addEventListener("change",function(e){if(!e.target.matches("[data-arsort]"))return;set("arS",e.target.value);set("arN",n0);z[1]();var s=$(z[0]).querySelector("[data-arsort]");if(s)s.focus({preventScroll:true})});
});
$("vDop").addEventListener("change",function(e){rl.dop=e.target.value;rl.ser="";rl.sig="";rlSetMode("grid");rl.cur=-1;renderReels("")});
$("vq").addEventListener("input",function(e){rl.q=norm(e.target.value.trim());rl.ser="";rl.sig="";if(rl.mode==="theater")rlSetMode("grid");rl.cur=-1;renderReels("")});
onChip("festTier","data-ft",function(v){G.festTier=v});
$("festViews").addEventListener("click",function(e){var b=e.target.closest("[data-fv]");if(!b)return;ui.awScroll=false;G.festView=b.getAttribute("data-fv");renderFestivals();var n=$("festViews").querySelector('[aria-pressed="true"]');if(n)n.focus({preventScroll:true})});
$("pq").addEventListener("input",function(e){ui.pq=norm(e.target.value.trim());ui.plim=PAGE;ui.arN=15;renderPods()});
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
$("rlFeed").addEventListener("click",function(e){var b=e.target.closest("[data-rgo]");if(!b)return;rlPlay(+b.getAttribute("data-rgo"))});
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
// Dual-Engine Player controls (HTML5 Audio + YouTube IFrame API)
(function(){
  var a=$("plAudio");
  $("plPlay").addEventListener("click",plToggle);
  $("plBack").addEventListener("click",function(){plSkip(-15)});
  $("plFwd").addEventListener("click",function(){plSkip(15)});
  $("plClose").addEventListener("click",plClose);
  $("plRate").addEventListener("click",plCycleRate);
  if($("plVid"))$("plVid").addEventListener("click",plToggleVideo);
  if($("plTake"))$("plTake").addEventListener("click",plToggleTakeaways);
  var r=$("plRange");
  r.addEventListener("input",function(){pl.drag=true;var d=plDuration();if(d)$("plCur").textContent=fmtT(r.value/1000*d)});
  r.addEventListener("change",function(){pl.drag=false;plSeekFrac(r.value/1000)});
  a.addEventListener("loadedmetadata",function(){if(pl.seekTo){try{a.currentTime=pl.seekTo}catch(e){}pl.seekTo=0}plTimes()});
  a.addEventListener("timeupdate",function(){plTimes();if(pl.x&&Date.now()-pl.saved>5000){pl.saved=Date.now();plSavePos()}});
  a.addEventListener("play",plSync);
  a.addEventListener("pause",function(){plSavePos();plSync();if(ui.r.v==="pods")renderPods()});
  a.addEventListener("ended",function(){if(pl.x)posPut(pl.x.id,a.duration||0,a.duration||0,true);plSync();if(ui.r.v==="pods")renderPods()});
  a.addEventListener("error",function(){if(pl.x&&pl.engine==="audio"&&a.getAttribute("src"))plErr(new Error("media"));plSync()});
  document.addEventListener("visibilitychange",function(){if(document.hidden)plSavePos()});
  window.addEventListener("pagehide",plSavePos);
})();
txInit();techInit();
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
// Reader: text size, page colour, progress bar, J / K / S / Esc
$("v-read").addEventListener("click",function(e){var b=e.target.closest("button[data-rfs],button[data-rth]");if(!b)return;if(b.hasAttribute("data-rfs"))rdSet("fs",+b.getAttribute("data-rfs"));else rdSet("th",b.getAttribute("data-rth"))});
window.addEventListener("scroll",function(){if(ui.r.v==="read")rdProgress()},{passive:true});
window.addEventListener("hashchange",function(){setTimeout(rdProgress,0)});
document.addEventListener("keydown",function(e){
  if(ui.r.v!=="read"||e.altKey||e.ctrlKey||e.metaKey)return;
  var tg=e.target&&e.target.tagName;if(tg==="INPUT"||tg==="TEXTAREA"||tg==="SELECT"||(e.target&&e.target.isContentEditable))return;
  if(e.key==="j"){e.preventDefault();rdStep(1)}
  else if(e.key==="k"){e.preventDefault();rdStep(-1)}
  else if(e.key==="Escape"){e.preventDefault();if(history.length>1)history.back();else location.hash=G.prevHash||"home"}
});
// DoP page: All / Articles / Videos / Podcasts
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("button[data-dtab]");if(!b)return;ui.dtab=b.getAttribute("data-dtab");ui.lim=PAGE;renderView()});
// (i) beside "Trending now": a tap opens or closes the explanation (hover and focus show it too)
// Home: latest wire filter (All / Cinematography / Film news)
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
function openStoryMedia(x,link){
  if(!x)return false;
  if(isVid(x)){ui.playVid=x.id;location.hash="#videos-"+encodeURIComponent(x.id);return true}
  if(!isPod(x))return false;
  if(canPlay(x)){playEp(x);return true}
  var row=link.closest("article,li")||link.parentElement;
  if(row&&appleEmbed(x.u)){arPlay(x.id,row);return true}
  return false;
}
document.addEventListener("click",function(e){
  var wp=e.target.closest("[data-wpod]");if(wp){var wx=epById(wp.getAttribute("data-wpod"));if(wx)playEp(wx);return}
  // Play media from any story list, including related coverage and the ticker.
  var ml=e.target.closest("a[href^='#read-']");
  if(ml&&!e.defaultPrevented&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){
    var id=decodeURIComponent(ml.hash.slice(6)),mx=epById(id);
    if(openStoryMedia(mx,ml)){e.preventDefault();return}
    if(!mx&&ml.closest("[data-index-media]")){
      e.preventDefault();
      var origin=location.hash;
      huntStory(id).catch(function(){return null}).then(function(x){
        if(location.hash===origin&&!openStoryMedia(x,ml))location.hash=ml.hash;
      });
      return;
    }
  }
  var vl=e.target.closest("a[href^='#videos-']");if(vl)ui.playVid=decodeURIComponent(vl.getAttribute("href").slice(8));
  var pb=e.target.closest("[data-play]");
  if(pb){var ex=epById(pb.getAttribute("data-play"));if(ex)playEp(ex);return}
  var rb=e.target.closest("button[data-rd]");
  if(rb){
    var x=rdItem;if(!x||x.id!==G.rdFor)return;
    if(rb.getAttribute("data-rd")==="retry"){delete rdMem[x.id];loadText(x,false)}
    else{G.rdShowOrig=!G.rdShowOrig;var r=rdMem[x.id];if(r&&r.hen)rdShowTr(x,r)}
    return;
  }
});
document.addEventListener("toggle",function(e){
  var d=e.target;if(!d||d.tagName!=="DETAILS")return;
  var k=d.getAttribute("data-k");if(!k)return;
  if(d.open){ui.open.add(k);ui.shut.delete(k)}else{ui.open.delete(k);ui.shut.add(k)}
  var day=d.getAttribute("data-day");
  if(d.open&&day&&!D.fdays[day]&&!dayPromises[day])loadDay(day).then(function(){if(ui.r.v==="archive")renderArchive()});
},true);
// Each candidate is tried once. Keep the card and media controls in place.
function brokenImg(img){
  if(img.classList.contains("rd-card-img")){img.remove();return}
  if(img.closest(".pic,.vthumb,.vscreen")){
    if(/^https?:\/\/(?:i\d*\.ytimg\.com|img\.youtube\.com)\/vi(?:_webp)?\/[\w-]{11}\/(maxresdefault|sddefault|hq720)\./.test(img.src)){
      img.src="https://i.ytimg.com/vi/"+img.src.split("/")[4]+"/hqdefault.jpg";return
    }
    if(img.dataset.next){
      var urls=JSON.parse(img.dataset.next),next=urls.shift();
      img.dataset.next=JSON.stringify(urls);
      if(next){img.src=next;return}
    }
  }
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
document.addEventListener("load",function(e){
  var img=e.target;
  if(!img||img.tagName!=="IMG"||!img.closest(".pic,.vthumb,.vscreen"))return;
  var w=img.naturalWidth,h=img.naturalHeight;
  if(w<=120||h<68||w/h>4||h/w>3)brokenImg(img);
  else if(h>w)img.classList.add("portrait");
},true);
var tkEl=$("tk");
["mouseenter","focusin"].forEach(function(ev){tkEl.addEventListener(ev,function(){G.tkHold=true})});
["mouseleave","focusout"].forEach(function(ev){tkEl.addEventListener(ev,function(){G.tkHold=false})});
if(!reduce)setInterval(function(){if(G.tkHold||document.hidden)return;G.tkIdx++;renderTicker()},5000);
setInterval(renderChrome,30000);

/* ---------- install as an app ---------- */
// Dark only (11 Dec 2026): no theme button; index.html sets data-theme="dark"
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
if($("uRefresh"))$("uRefresh").addEventListener("click",function(){$("uRefresh").disabled=true;Promise.resolve(forceRefresh()).finally(function(){$("uRefresh").disabled=false})});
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
// Releases page: tabs, filters, search, category dropdown, alerts, Show more/all, Retry
document.addEventListener("click",function(e){if(ui.r.v==="releases")relClick(e)});
document.addEventListener("input",function(e){if(ui.r.v==="releases")relInput(e)});
document.addEventListener("click",function(e){if(ui.r.v==="books")booksClick(e);else if(ui.r.v==="screenplays")screenplaysClick(e)});
// DoP profile panel (Watchlist rows, Profile buttons, the DoP page): clicks, arrow keys on its tabs, focus back on close
document.addEventListener("click",dopClick);
document.addEventListener("input",function(e){if(ui.r.v==="books")booksInput(e);else if(ui.r.v==="screenplays")screenplaysInput(e)});
// Upcoming festivals: the first 8, then all
document.addEventListener("click",function(e){if(e.target.closest&&e.target.closest("#festUpMore")){G.upAll=true;renderFestivals()}else if(e.target.closest&&e.target.closest("#festResMore")){G.resAll=true;renderFestivals()}});
// Award season chip on the Watchlist (Follow was removed on 6 Dec 2026; names followed before stay in the backup)
document.addEventListener("click",function(e){
  if(e.target.closest&&e.target.closest("#wAw")){ui.waw=!ui.waw;ui.lim=PAGE;renderList(ui.r)}
});
plRestore();
route(true);
// Keep the first paint behind the boot curtain until the data for the requested view is ready.
// Home waits for the core feed; Trending Films / Festivals also wait for their shared festival dataset.
var initialLoad=loadAll();
if(/^#?(films|trending-films|festivals|festival-|awards)\b/.test(location.hash||"")){
  initialLoad=Promise.all([initialLoad,ensureFest()]);
}
initialLoad.then(function(){
  document.documentElement.classList.remove("js-boot");
},function(){
  // loadAll handles its own error state; never leave the page hidden on an unexpected rejection.
  document.documentElement.classList.remove("js-boot");
});

export { onChip, onSearch, tkEl };
