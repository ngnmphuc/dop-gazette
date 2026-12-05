// router.js: Page frame (navigation, header) and hash routing: which view shows, inert/hidden on the others, one visible <h1>.
// ES module, loaded by index.html without a build step.
import { $, ensureFest, ALL, CATS, D, G, PAGE, PILLS, SEARCH_SVG, VIEWS, ago, catLabel, conn, ensureScopeData, esc, fLong, fWd, feedAll, findFeed, ft, inCat, isPill, loaded, pillLabel, plural, saved, timeShort, ts, tt, ui, when } from "./state.js";
import { everyAll, readHref, renderHome, renderList, subList } from "./feed.js";
import { findName } from "./watchlist.js";
import { renderArchive } from "./archive.js";
import { loadSearchIndex, renderSearch } from "./search.js";
import { festList, renderFestival, renderFestivals, renderFilms } from "./festivals.js";
import { renderArticle, renderRead } from "./reader.js";
import { renderPods, renderReels, rl, rlLeave } from "./media.js";
import { renderSaved, renderScope } from "./sources.js";
import { renderEquipment, renderFilmPage, renderFilmsDir, renderGear, renderTechnique, renderTechniques } from "./research.js";


/* ---------- frame ---------- */
function catsPresent(){var F=feedAll();return CATS.filter(function(c){return F.some(function(x){return inCat(x,c[0])})})}
// Navigation. Primary row: five pages (Home holds the sub tabs: News, Interviews, BTS, Masterclass, Analysis,
// Film Projects, Tech); Search and Saved pinned at the right. Archive, Editor's Picks, Sources and the Gather Log
// are in the footer.
// Main navigation (also written in the static page, so it is there before the scripts run): Discover, People,
// Films, Techniques, Equipment, Watch & Listen, Festivals, My Research; Search in the right corner
var NAV=[["home","Discover"],["people","People"],["films","Films"],["techniques","Techniques"],["equipment","Equipment"],["watch","Watch & Listen"],["festivals","Festivals"],["research","My Research"]];
var SAVED_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>';
function filmCatLabel(c){return c==="industry"?"Film Industry":catLabel(c)}
function navKey(){
  var v=ui.r.v;
  if(v==="home"||v==="latest"||v==="tech")return"home";
  if(v==="watch"||v==="dop")return"people";
  if(v==="festivals"||v==="festival")return"festivals";
  if(v==="films"||v==="film")return"films";
  if(v==="techniques"||v==="technique")return"techniques";
  if(v==="equipment"||v==="gear")return"equipment";
  if(v==="pods"||v==="reels")return"watch";
  if(v==="saved")return"research";
  if(v==="search")return ui.r.topic?"techniques":"search";
  return{archive:"archive",picks:"archive",article:"archive",scope:"sources"}[v]||"";
}
function renderNav(){
  var key=navKey(),sig=key+"#"+saved.length;
  if(sig===G.navSig)return;
  G.navSig=sig;
  var nav=$("navIn");
  if(nav.querySelectorAll("a").length!==NAV.length)nav.innerHTML=NAV.map(function(n){return'<a href="#'+n[0]+'">'+esc(n[1])+"</a>"}).join("");
  nav.querySelectorAll("a").forEach(function(a){var on=a.getAttribute("href")==="#"+key;if(on)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");if(a.getAttribute("href")==="#research")a.innerHTML="My Research"+(saved.length?'<span class="cnt" aria-label="'+esc(plural(saved.length,"saved item","saved items"))+'">'+(saved.length>99?"99+":saved.length)+"</span>":"")});
  var sa=$("navUtil").querySelector('a[href="#search"]');if(sa){if(key==="search")sa.setAttribute("aria-current","page");else sa.removeAttribute("aria-current")}
  document.querySelectorAll("#footLinks a").forEach(function(a){if(a.getAttribute("href")==="#"+key)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current")});
}
// Home's sub tabs: a link per tab; the one on links back to Home
function pillsHTML(cur){
  return PILLS.map(function(p){var on=cur===p[0],n=subList(p[0]).length;return'<a class="pill" href="#'+(on?"home":"home-"+p[0])+'"'+(on?' aria-current="true" title="Back to Home"':"")+">"+esc(p[1])+(n?'<span class="n">'+n+"</span>":"")+"</a>"}).join("");
}
function renderTicker(){
  var L=everyAll().slice(0,8);
  if(!L.length){$("tk").innerHTML='<span class="mute">'+(conn==="off"?"No connection":"Loading stories…")+"</span>";return}
  if(G.tkIdx>=L.length)G.tkIdx=0;
  var x=L[G.tkIdx],t=ft(x);
  $("tk").innerHTML='<a href="'+readHref(x)+'"><time>'+esc(t?timeShort(t):"")+"</time>"+esc(tt(x))+"</a>";
}
function renderChrome(){
  var now=new Date();
  $("uDate").textContent=fWd.format(now)+", "+fLong.format(now);
  var lamp=$("lamp"),st=$("uState"),fu=D.fidx?ts(D.fidx.updatedAt):0,run=$("uRun");
  // Until the first answer: a short loading bar; then the real time of the last gather
  if(!loaded&&conn==="connecting"){$("uSig").hidden=true;return}
  $("uSig").hidden=false;
  if(conn==="off"){lamp.className="tally off";st.textContent=loaded&&D.flatest.length?"Offline copy":navigator.onLine?"Server unreachable":"Offline"}
  // Served from the service worker's offline copy: say so instead of "Live"
  else if(D.stale){lamp.className="tally off";st.textContent="Offline copy"}
  else if(D.idxDown){lamp.className="tally off";st.textContent="Archive index delayed"}
  else if(fu&&Date.now()-fu<90*60000){lamp.className="tally live";st.textContent="Live"}
  else{lamp.className="tally slow";st.textContent="Updating slowly"}
  // More than 4 hours without a gather: the time is flagged so a reader knows the news may be behind
  var late=fu&&Date.now()-fu>4*36e5;
  if(late&&conn!=="off"&&!D.stale){lamp.className="tally off";st.textContent="Updates delayed"}
  run.classList.toggle("late",!!late);
  run.textContent=fu?(late?"Last updated ":"Updated ")+ago(fu)+" ("+when(fu)+")":(loaded&&conn!=="off"?"Not updated yet":"");
  $("uCount").textContent=D.fidx&&D.fidx.total?D.fidx.total.toLocaleString("en-GB")+" stories gathered":"";
}

/* ---------- routing ---------- */
var CAT_LEGACY={"phong-van":"interviews",podcast:"podcasts",video:"video",bts:"bts",masterclass:"masterclasses","phan-tich":"analysis","du-an-phim":"projects","giai-thuong":"awards","tin-nganh":"industry"};
function parseHash(){
  var h=(location.hash||"").replace(/^#/,""),m0;
  // Search keeps its query and filters in the address: #search?q=…&rt=… (read before decoding, so & stays a separator)
  if((m0=/^search\?(.*)$/.exec(h)))return{v:"search",p:m0[1]};
  // Gear & craft hubs: every story labelled with one gear tag (tg) or research topic (rt)
  if((m0=/^topic-(tg|rt)-([a-z0-9-]+)$/.exec(h)))return{v:"search",topic:m0[1]+":"+m0[2]};
  try{h=decodeURIComponent(h)}catch(e){}
  var legacy={front:"home","trang-chu":"home","diem-tin":"latest","moi-nhat":"latest","diem-tin-watchlist":"watchlist","diem-tin-podcast":"podcasts","diem-tin-du-an":"latest-projects","du-an":"latest-projects","pham-vi":"sources",scope:"sources",nguon:"sources","luu-tru":"archive","nhat-ky":"log","tuyen-chon":"picks","da-luu":"saved","tim-kiem":"search","lien-hoan-phim":"festivals"};
  if(legacy[h])h=legacy[h];
  var m;
  if((m=/^muc-(.+)$/.exec(h)))h="section-"+(CAT_LEGACY[m[1]]||m[1]);
  if((m=/^bai-(.+)$/.exec(h)))h="story-"+m[1];
  if(!h||h==="home")return{v:"home"};
  if((m=/^story-(.+)$/.exec(h)))return{v:"article",p:m[1]};
  if((m=/^read-(.+)$/.exec(h)))return{v:"read",p:m[1]};
  if((m=/^(?:videos|reels)-(.+)$/.exec(h)))return{v:"reels",p:m[1]};
  // Home and its sub tabs (#home-news, #home-interviews … #home-tech); #home-all lists every story
  if((m=/^home-(.+)$/.exec(h))){if(m[1]==="tech")return{v:"tech"};if(isPill(m[1]))return{v:"latest",p:m[1]};return{v:"home",canon:"home"}}
  // Old section pages and bare type names (#section-interviews, #awards, #video, #podcast, #industry…) lead to
  // the page or filter that holds them now; removed sections (Photography & art) open Latest
  if((m=/^section-(.+)$/.exec(h)))h=m[1];
  var TYPE={interview:"interviews",masterclass:"masterclasses",project:"projects","film-projects":"projects",podcast:"podcasts",award:"awards",news:"industry","industry-news":"industry","behind-the-scenes":"bts"};
  if(TYPE[h])h=TYPE[h];
  // News was folded into Home (4 Dec 2026): its old addresses open Home
  if(h==="industry"||h==="film"||/^film-/.test(h)||h==="news"||h==="latest")return{v:"home",canon:"home"};
  if(h==="tech")return{v:"tech",canon:"home-tech"};
  if(isPill(h))return{v:"latest",p:h,canon:"home-"+h};
  if(h==="podcasts")return{v:"pods",canon:"podcasts"};
  if(h==="video"||h==="reels"||h==="videos")return{v:"reels",canon:h==="videos"?"":"videos"};
  if(h==="awards")return{v:"festivals",awards:true};
  // Latest is now Home: #latest-<tab> opens the sub tab, #latest the list of every story
  if((m=/^latest-(.+)$/.exec(h))){var lp=m[1];return lp==="tech"?{v:"tech",canon:"home-tech"}:isPill(lp)?{v:"latest",p:lp,canon:"home-"+lp}:{v:"home",canon:"home"}}
  if(CATS.some(function(c){return c[0]===h})||/^(photography|art|photo)/.test(h))return{v:"home",canon:"home"};
  if((m=/^dop-(.+)$/.exec(h)))return{v:"dop",p:m[1]};
  if((m=/^festival-(.+)$/.exec(h)))return{v:"festival",p:m[1]};
  // The gather log lives in Sources › Pipeline health (old #log / #gather-log links open it there)
  if(h==="sources-health"||h==="health"||h==="pipeline"||h==="log"||h==="gather-log"||h==="nhat-ky")return{v:"scope",p:"health",canon:h==="sources-health"?"":"sources-health"};
  // Editor's Picks (no longer updated) live in the Archive: old #picks links open it with that filter on
  if(h==="picks"||h==="archive-picks")return{v:"archive",picks:true,canon:h==="picks"?"archive-picks":""};
  if(h==="people")return{v:"watch"};
  if(h==="watch")return{v:"reels",canon:"videos"};
  if(h==="research")return{v:"saved"};
  if(h==="techniques")return{v:"techniques"};
  if(h==="equipment")return{v:"equipment"};
  if((m=/^technique-([a-z0-9-]+)$/.exec(h)))return{v:"technique",p:m[1]};
  if((m=/^equipment-([a-z0-9-]+)$/.exec(h)))return{v:"gear",p:m[1]};
  if((m=/^films-(.+)$/.exec(h)))return h==="films-all"?{v:"films",p:"all"}:{v:"film",p:m[1]};
  var simple={films:"films","trending-films":"films",podcasts:"pods",watchlist:"watch",festivals:"festivals",archive:"archive",saved:"saved",sources:"scope",methodology:"scope",search:"search"};
  return simple[h]?{v:simple[h]}:{v:"home"};
}
function viewOf(v){return v==="latest"||v==="tech"||v==="watch"||v==="dop"?"list":v}
// One <h1> in the document: each view's title is an h2[data-h1] in the static page; the view on screen gets it as
// h1, the others go back to h2 (the reader writes its own h1, so there every title stays h2)
function retag(el,tag){if(el.tagName===tag.toUpperCase())return el;var n=document.createElement(tag);Array.prototype.forEach.call(el.attributes,function(a){n.setAttribute(a.name,a.value)});while(el.firstChild)n.appendChild(el.firstChild);el.parentNode.replaceChild(n,el);return n}
function promoteH1(v){document.querySelectorAll("[data-h1]").forEach(function(el){var on=v!=="read"&&!!el.closest("#v-"+v);retag(el,on?"h1":"h2")})}
function renderView(){
  var r=ui.r,v=viewOf(r.v);
  // Hidden views are also inert: no Tab stops or screen-reader content behind the page in view
  VIEWS.forEach(function(x){var el=$("v-"+x),off=x!==v;el.hidden=off;if(off)el.setAttribute("inert","");else el.removeAttribute("inert")});
  promoteH1(v);
  if(v!=="read"&&G.rdFor){G.rdFor="";$("readBox").innerHTML=""}// leaving the reader stops its video (podcasts keep playing in the player)
  if(v!=="reels")rlLeave();
  if(v==="festivals"||v==="films"||v==="film"||v==="festival"||v==="search"||v==="techniques"||v==="technique"||v==="equipment"||v==="gear"||(v==="list"&&r.v==="dop"))ensureFest();
  if(v==="home")renderHome();
  else if(v==="list")renderList(r);
  else if(v==="festivals")renderFestivals();
  else if(v==="films"){if(!renderFilmsDir(r))renderFilms()}
  else if(v==="film")renderFilmPage(r.p);
  else if(v==="techniques")renderTechniques();
  else if(v==="technique")renderTechnique(r.p);
  else if(v==="equipment")renderEquipment();
  else if(v==="gear")renderGear(r.p);
  else if(v==="festival")renderFestival(r.p);
  else if(v==="article")renderArticle(r.p);
  else if(v==="read")renderRead(r.p);
  else if(v==="reels")renderReels(r.p);
  else if(v==="pods")renderPods();
  else if(v==="search")renderSearch();
  else if(v==="archive")renderArchive();
  else if(v==="saved")renderSaved();
  else if(v==="scope")renderScope();
  var t={home:"",films:r.p==="all"?"All films":"Trending Films",latest:"All stories",tech:"Tech",reels:"Videos",pods:"Podcasts",festivals:"Festivals & Awards",picks:"Editor's Picks",search:"Search",archive:"Archive",saved:"My Research",scope:"Sources & Methodology",watch:"People",techniques:"Techniques",equipment:"Equipment"}[r.v];
  if(r.v==="film"||r.v==="technique"||r.v==="gear"){var h=document.querySelector("#v-"+r.v+" [data-h1]");t=h?h.textContent:""}
  if(r.v==="latest"&&r.p)t=pillLabel(r.p);else if(r.v==="dop")t=findName(r.p);else if(r.v==="festival"){var e=festList().filter(function(x){return x.id===r.p})[0];t=e?e.edition:"Festivals & Awards"}else if(r.v==="article"){var a=D.arts.filter(function(x){return x.id===r.p})[0];t=a?a.title:""}else if(r.v==="read"){var fx=findFeed(r.p);t=fx?tt(fx):"Story"}
  document.title=t?t+" · The DoP Gazette":"The DoP Gazette";
}
function refresh(){renderNav();renderTicker();renderView();renderChrome()}
// Scroll position (and list length) per page, so going back from a story returns to where the reader was
// (mobile Chrome and Safari do not restore it for hash pages that re-render)
var SCR={};
try{SCR=JSON.parse(sessionStorage.getItem("dgScroll")||"{}")||{}}catch(e){}
try{if("scrollRestoration" in history)history.scrollRestoration="manual"}catch(e){}
var scrT=0;
function curKey(){return location.hash||"#home"}
// The story nearest the top of the screen is kept as an anchor: images or blocks that settle after the list is
// drawn again would shift a plain pixel position
function topAnchor(){var as=document.querySelectorAll('main section:not([hidden]) a[href^="#read-"]');for(var i=0;i<as.length;i++){var r=as[i].getBoundingClientRect();if(r.height&&r.top>=0)return{a:as[i].getAttribute("href"),o:Math.round(r.top)}}return null}
window.addEventListener("scroll",function(){if(ui.r&&ui.r.v==="read")return;var k=curKey(),t=topAnchor();SCR[k]={y:window.scrollY,lim:ui.lim,a:t&&t.a,o:t&&t.o};clearTimeout(scrT);scrT=setTimeout(function(){try{sessionStorage.setItem("dgScroll",JSON.stringify(SCR))}catch(e){}},300)},{passive:true});
var userMoved=false;["wheel","touchstart","keydown"].forEach(function(ev){window.addEventListener(ev,function(){userMoved=true},{passive:true})});
function restoreScroll(s){
  userMoved=false;var n=0,t0=Date.now();
  function target(){if(s.a){var el=document.querySelector('main section:not([hidden]) a[href="'+s.a+'"]');if(el&&el.getClientRects().length)return window.scrollY+el.getBoundingClientRect().top-(s.o||0)}return s.y}
  // Re-applied while the page settles (about 1.5 s), unless the reader scrolls first
  (function go(){if(userMoved)return;var y=Math.max(0,Math.round(target()));if(Math.abs(window.scrollY-y)>1)window.scrollTo(0,y);if(Date.now()-t0<1500)setTimeout(go,++n<4?50:150)})();
}
function route(first){
  var prev=ui.r;ui.r=parseHash();
  var back=!first&&prev&&prev.v==="read"&&ui.r.v!=="read"&&SCR[curKey()];
  // Old links (#section-…, #video, #industry…) are rewritten to the address of the page they now open
  if(ui.r.canon&&history.replaceState){try{history.replaceState(null,"","#"+ui.r.canon)}catch(e){}}
  if(prev.v!==ui.r.v||prev.p!==ui.r.p||prev.awards!==ui.r.awards||prev.topic!==ui.r.topic){ui.lim=PAGE;ui.lq="";ui.lang=ALL;$("lq").value="";if(ui.r.v!=="tech")ui.tg="all";if(ui.r.v!=="dop"||prev.p!==ui.r.p)ui.dtab="all";ui.plim=PAGE}
  if(ui.r.v!=="reels")G.prevHash=(location.hash||"#home").slice(1);
  if(ui.r.v==="dop"||ui.r.v==="watch")ensureScopeData();
  if(back&&SCR[curKey()].lim)ui.lim=Math.max(ui.lim,SCR[curKey()].lim);
  ui.awScroll=!!ui.r.awards;
  if(ui.r.v==="archive")ui.amode=ui.r.picks?"a":(prev.v==="archive"?ui.amode:"f");
  refresh();
  if(back){restoreScroll(back);return}
  if(!first){
    window.scrollTo(0,0);
    ["#navIn a[aria-current]",'#latestPills a[aria-current]'].forEach(function(s){var cur=document.querySelector(s);if(cur&&cur.scrollIntoView)cur.scrollIntoView({block:"nearest",inline:"center"})});

    if(ui.r.v==="search"){$("sq").focus();loadSearchIndex()}
  }
}

export { catsPresent, NAV, SAVED_SVG, filmCatLabel, navKey, renderNav, pillsHTML, renderTicker, renderChrome, CAT_LEGACY, parseHash, viewOf, renderView, refresh, route };
