// router.js: Page frame (navigation, header) and hash routing: which view shows, inert/hidden on the others, one visible <h1>.
// ES module, loaded by index.html without a build step.
import { $, ensureFest, ALL, CATS, D, G, PAGE, PILLS, pillPart, SEARCH_SVG, VIEWS, ago, catLabel, conn, ensureScopeData, esc, fLong, fWd, feedAll, findFeed, ft, inCat, isPill, loaded, pillLabel, pillNow, plural, timeShort, ts, tt, ui, when, offTopic, byFt, isSynd } from "./state.js?v=b1373db";
import { everyAll, readHref, renderList, subList, latestCine, latestFilm, latestTv, latestTvNews } from "./feed.js?v=b1373db";
import { renderHome } from "./home.js?v=b1373db";
import { findName } from "./watchlist.js?v=b1373db";
import { renderArchive } from "./archive.js?v=b1373db";
import { loadSearchIndex, renderSearch } from "./search.js?v=b1373db";
import { festList, mediaSwitch, renderFestival, renderFestivals, renderFilms } from "./festivals.js?v=b1373db";
import { renderTechniques } from "./techniques.js?v=b1373db";
import { renderReleases } from "./releases.js?v=b1373db";
import { HOME_VIDEO_CONFIG } from "./homevideoconfig.js?v=b1373db";
import { renderBooks } from "./books.js?v=b1373db";
import { renderScreenplays } from "./screenplays.js?v=b1373db";
import { isDeath } from "./cinegate.js?v=b1373db";
import { renderRead } from "./reader.js?v=b1373db";
import { renderPods, renderReels, rl, rlLeave } from "./media.js?v=b1373db";
import { renderScope } from "./sources.js?v=b1373db";


/* ---------- frame ---------- */
function catsPresent(){var F=feedAll();return CATS.filter(function(c){return F.some(function(x){return inCat(x,c[0])})})}
// Navigation. Primary row: ten pages (Home holds the sub tabs: News, Interviews, BTS, Masterclass, Analysis,
// Film Projects, Tech); Search pinned at the right. The Archive opens from Search ("Browse by date");
// Sources has no link (#sources).
var NAV=[["home","Home"],["techniques","Techniques"],["screenplays","Screenplays"],["films","Trending"],["festivals","Awards & Festivals"],["releases","Releases"],["books","Books"],["watchlist","Watchlist"],["videos","Videos"],["podcasts","Podcasts"]];
function filmCatLabel(c){return c==="industry"?"Film Industry":catLabel(c)}
function navKey(){
  var v=ui.r.v;
  if(v==="home"||v==="latest")return"home";
  if(v==="watch"||v==="dop")return"watchlist";
  if(v==="festivals"||v==="festival")return"festivals";
  if(v==="films")return"films";
  if(v==="releases")return"releases";
  if(v==="techniques")return"techniques";
  if(v==="books")return"books";
  if(v==="screenplays")return"screenplays";
  if(v==="pods")return"podcasts";
  return{reels:"videos",search:"search",archive:"archive",scope:"sources"}[v]||"";
}
function renderNav(){
  var key=navKey(),sig=key;
  if(sig===G.navSig)return;
  G.navSig=sig;
  $("navIn").innerHTML=NAV.map(function(n){return'<a href="#'+n[0]+'"'+(key===n[0]?' aria-current="page"':"")+">"+esc(n[1])+"</a>"}).join("");
  $("navUtil").innerHTML='<a href="#search"'+(key==="search"?' aria-current="page"':"")+' aria-label="Search">'+SEARCH_SVG+'<span class="lbl">Search</span></a>';
}
// Home's two parts and the tabs of the part on screen. cur: the tab that is open ("" on the front of a part)
function homeTopics(part,cur){
  return PILLS.filter(function(p){
    return p[2]===part&&p[3]&&(p[0]===cur||subList(p[0]).length||part==="film"||part==="tvn");
  });
}
function pillsHTML(cur,part){
  part=part||pillPart(cur);
  var news=/^(?:film|tvn)$/.test(part),tv=/^tv/.test(part);
  return'<div class="sw">'+[[false,"Cinematography",tv?"home-tv":"home"],[true,"News",tv?"home-news-tv":"home-news"]].map(function(s){var on=news===s[0];return'<a href="#'+s[2]+'"'+(on?' aria-current="'+(cur?"true":"page")+'"':"")+">"+s[1]+"</a>"}).join("")+"</div>"
    +'<div class="sw">'+mediaSwitch(news?"home-news":"home",tv)+'</div><div class="tabs" data-part="'+esc(part)+'">'
    +homeTopics(part,cur).map(function(p){return'<a class="pill" href="#home-'+p[0]+'"'+(cur===p[0]?' aria-current="true"':"")+">"+esc(p[1])+"</a>"}).join("")
    +"</div>";
}
function renderTicker(){
  // The newest stories of Latest news in both streams (12 Dec 2026): Cinematography (latestCine) and Film News
  // (latestFilm), merged newest first; every story here is at the top of one of the two Latest news tabs
  var L=latestCine().concat(latestFilm(),latestTv(),latestTvNews()).filter(function(x){return!isDeath(x)}).sort(function(a,b){return ft(b)-ft(a)}).slice(0,8);
  $("tk").setAttribute("data-ids",L.map(function(x){return x.id}).join(" "));
  if(!L.length){$("tk").innerHTML='<span class="mute">'+(conn==="off"?"No connection":"Loading stories…")+"</span>";return}
  if(G.tkIdx>=L.length)G.tkIdx=0;
  var x=L[G.tkIdx],t=ft(x);
  $("tk").innerHTML='<a href="'+readHref(x)+'"><time'+(t?' datetime="'+new Date(t).toISOString()+'"':"")+">"+esc(t?timeShort(t):"")+"</time>"+esc(tt(x))+"</a>";
}
function renderChrome(){
  var now=new Date();
  $("uDate").textContent=fWd.format(now)+", "+fLong.format(now);
  var lamp=$("lamp"),st=$("uState"),fu=D.fidx?Math.max(ts(D.fidx.updatedAt)||0,ts(D.fidx.lastCheckedAt)||0):0,run=$("uRun");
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
  // Behind, offline or served from the saved copy: a Refresh that fetches the newest files past every cache
  $("uRefresh").hidden=!(late||conn==="off"||D.stale);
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
  // Gear & craft hubs were removed with the automatic labels: old #topic-… links open Search
  if(/^topic-(tg|rt)-[a-z0-9-]+$/.test(h))return{v:"search",canon:"search"};
  try{h=decodeURIComponent(h)}catch(e){}
  var legacy={front:"home","trang-chu":"home","diem-tin":"latest","moi-nhat":"latest","diem-tin-watchlist":"watchlist","diem-tin-podcast":"podcasts","diem-tin-du-an":"latest-projects","du-an":"latest-projects","pham-vi":"sources",scope:"sources",nguon:"sources","luu-tru":"archive","nhat-ky":"log","tuyen-chon":"picks","da-luu":"saved","tim-kiem":"search","lien-hoan-phim":"festivals"};
  if(legacy[h])h=legacy[h];
  var m;
  if((m=/^muc-(.+)$/.exec(h)))h="section-"+(CAT_LEGACY[m[1]]||m[1]);
  if((m=/^bai-(.+)$/.exec(h)))h="story-"+m[1];
  if(!h||h==="home")return{v:"home"};
  if(h===HOME_VIDEO_CONFIG.hash||h==="home-video")return{v:"releases",p:"vod",canon:"releases"}; // legacy #torrent / #home-video → Releases VOD sub-tab
  if(/^story-/.test(h))return{v:"archive",canon:"archive"};
  if((m=/^read-(.+)$/.exec(h)))return{v:"read",p:m[1]};
  if((m=/^(?:videos|reels)-(.+)$/.exec(h)))return{v:"reels",p:m[1]};
  // Home and its sub tabs (#home-news, #home-interviews … #home-tech); #home-all lists every story
  if((m=/^home-(.+)$/.exec(h))){var hp=pillNow(m[1]),hc=hp===m[1]?"":"home-"+hp;if(hp==="news"||hp==="tv"||hp==="news-tv")return{v:"home",p:hp,canon:hc};if(isPill(hp))return{v:"latest",p:hp,canon:hc};return{v:"home",canon:"home"}}
  // Old section pages and bare type names (#section-interviews, #awards, #video, #podcast, #industry…) lead to
  // the page or filter that holds them now; removed sections (Photography & art) open Latest
  if((m=/^section-(.+)$/.exec(h)))h=m[1];
  var TYPE={interview:"interviews",masterclass:"masterclasses",project:"projects","film-projects":"projects",podcast:"podcasts",award:"awards",news:"industry","industry-news":"industry","behind-the-scenes":"bts"};
  if(TYPE[h])h=TYPE[h];
  // News was folded into Home (4 Dec 2026): its old addresses open Home
  if(h==="films-tv"||h==="trending-tv")return{v:"films",p:"tv",canon:h==="films-tv"?"":"films-tv"};
  if(h==="festivals-tv"||h==="awards-festivals-tv"||h==="techniques-tv")return{v:h==="techniques-tv"?"techniques":"festivals",p:"tv"};
  if(h==="releases-tv")return{v:"releases",p:"tv"};
  if(h==="tv"||h==="tv-series")return{v:"home",p:"tv",canon:"home-tv"};
  if(h==="industry"||h==="film"||/^film-/.test(h)||h==="news"||h==="latest")return{v:"home",canon:"home"};
  if(h!=="news"&&h!=="awards"&&isPill(pillNow(h))&&pillNow(h)!=="news")return{v:"latest",p:pillNow(h),canon:"home-"+pillNow(h)};
  if(h==="podcasts")return{v:"pods",canon:"podcasts"};
  if(h==="video"||h==="reels"||h==="videos")return{v:"reels",canon:h==="videos"?"":"videos"};
  if(h==="awards")return{v:"festivals",awards:true};
  // Latest is now Home: #latest-<tab> opens the sub tab, #latest the list of every story
  if((m=/^latest-(.+)$/.exec(h))){var lp=pillNow(m[1]);return lp==="news"||lp==="tv"||lp==="news-tv"?{v:"home",p:lp,canon:"home-"+lp}:isPill(lp)?{v:"latest",p:lp,canon:"home-"+lp}:{v:"home",canon:"home"}}
  if(CATS.some(function(c){return c[0]===h})||/^(photography|art|photo)/.test(h))return{v:"home",canon:"home"};
  if((m=/^dop-(.+)$/.exec(h)))return{v:"dop",p:m[1]};
  if((m=/^books-dop-(.+)$/.exec(h)))return{v:"books",p:m[1]};
  if((m=/^screenplays-dop-(.+)$/.exec(h)))return{v:"screenplays",p:m[1]};
  if((m=/^festival-(.+)$/.exec(h)))return{v:"festival",p:m[1]};
  // The gather log lives in Sources › Pipeline health (old #log / #gather-log links open it there)
  if(h==="sources-health"||h==="health"||h==="pipeline"||h==="log"||h==="gather-log"||h==="nhat-ky")return{v:"scope",p:"health",canon:h==="sources-health"?"":"sources-health"};
  // Editor's Picks were removed: old links open the Archive
  if(h==="picks"||h==="archive-picks")return{v:"archive",canon:"archive"};
  var simple={releases:"releases",techniques:"techniques",books:"books",screenplays:"screenplays",scripts:"screenplays",films:"films","trending-films":"films",podcasts:"pods",watchlist:"watch",festivals:"festivals","awards-festivals":"festivals",archive:"archive",saved:"home",sources:"scope",methodology:"scope",search:"search"};
  return simple[h]?{v:simple[h]}:{v:"home"};
}
function viewOf(v){return v==="latest"||v==="watch"||v==="dop"?"list":v}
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
  if(v==="festivals"||v==="films"||v==="techniques"||v==="festival"||v==="releases"||v==="search"||(v==="list"&&r.v==="dop"))ensureFest();
  if(v==="home")renderHome();
  else if(v==="list")renderList(r);
  else if(v==="festivals")renderFestivals();
  else if(v==="films")renderFilms();
  else if(v==="releases")renderReleases();
  else if(v==="techniques")renderTechniques();
  else if(v==="books")renderBooks();
  else if(v==="screenplays")renderScreenplays();
  else if(v==="festival")renderFestival(r.p);
  else if(v==="read")renderRead(r.p);
  else if(v==="reels"){if(!r.p&&rl.extra){rl.extra=null;rl.sig=""}renderReels(r.p)}
  else if(v==="pods")renderPods();
  else if(v==="search")renderSearch();
  else if(v==="archive")renderArchive();
  else if(v==="scope")renderScope();
  var t={home:"",films:r.p==="tv"?"Trending TV Series":"Trending Films",releases:r.p==="tv"?"TV Series Releases":"Releases",techniques:r.p==="tv"?"TV Series Techniques":"Techniques",books:"Books",screenplays:"Screenplays",latest:"All stories",reels:"Videos",pods:"Podcasts",festivals:r.p==="tv"?"Television Awards":"Awards & Festivals",search:"Search",archive:"Archive",scope:"Sources & Methodology",watch:"Watchlist"}[r.v];
  if(r.v==="latest"&&r.p)t=({film:"Film News: ",tvc:"TV Cinematography: ",tvn:"TV News: "}[pillPart(r.p)]||"")+(r.p==="cinematography"?"Cinematography":pillLabel(r.p));else if(r.v==="home"&&r.p==="news")t="Film News";else if(r.v==="home"&&r.p==="tv")t="TV Cinematography";else if(r.v==="home"&&r.p==="news-tv")t="TV News";else if(r.v==="dop")t=findName(r.p);else if(r.v==="festival"){var fm=/^(.*)-(\d{4})$/.exec(r.p),fid=fm?fm[1]:r.p,fy=fm?+fm[2]:0,e=festList().filter(function(x){return x.id===fid&&(!fy||+x.year===fy)})[0];t=e?e.edition:"Awards & Festivals"}else if(r.v==="read"){var fx=findFeed(r.p);t=fx?tt(fx):"Story"}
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
function topAnchor(){var as=document.querySelectorAll('main section.view:not([hidden]) a[href^="#read-"]');for(var i=0;i<as.length;i++){var r=as[i].getBoundingClientRect();if(r.height&&r.top>=0)return{a:as[i].getAttribute("href"),o:Math.round(r.top),area:(as[i].closest("#homeList,#listBody,#hTopics,#hero,#subs")||{}).id,pic:as[i].classList.contains("pic")}}return null}
window.addEventListener("scroll",function(){if(ui.r&&(ui.r.v==="read"||ui.r.v==="reels"&&location.hash.indexOf("#videos")!==0))return;var k=curKey(),t=topAnchor();SCR[k]={y:window.scrollY,lim:ui.lim,a:t&&t.a,o:t&&t.o,area:t&&t.area,pic:t&&t.pic};clearTimeout(scrT);scrT=setTimeout(function(){try{sessionStorage.setItem("dgScroll",JSON.stringify(SCR))}catch(e){}},300)},{passive:true});
var userMoved=false;["wheel","touchstart","keydown"].forEach(function(ev){window.addEventListener(ev,function(){userMoved=true},{passive:true})});
function restoreScroll(s){
  userMoved=false;var n=0,t0=Date.now(),key=curKey();
  function target(){
    var root=s.area?$(s.area):document.querySelector("main section.view:not([hidden])");
    if(s.a&&root){
      var links=root.querySelectorAll('a[href^="#read-"]');
      for(var i=0;i<links.length;i++){
        var el=links[i];
        if(el.getAttribute("href")===s.a&&el.classList.contains("pic")===!!s.pic&&el.getClientRects().length)
          return window.scrollY+el.getBoundingClientRect().top-(s.o||0);
      }
    }
    return s.y;
  }
  // Re-applied while the page settles (about 1.5 s), unless the reader scrolls first
  (function go(){if(userMoved||curKey()!==key)return;var y=Math.max(0,Math.round(target()));if(Math.abs(window.scrollY-y)>1)window.scrollTo(0,y);if(Date.now()-t0<1500)setTimeout(go,++n<4?50:150)})();
}
function route(first){
  var prev=ui.r;ui.r=parseHash();
  // A video from Home now opens in the player. Back must restore the originating list just as Reader does.
  var back=!first&&prev&&(prev.v==="read"||(prev.v==="reels"&&G.prevHash===curKey().slice(1)))&&ui.r.v!=="read"&&SCR[curKey()];
  // Old links (#section-…, #video, #industry…) are rewritten to the address of the page they now open
  if(ui.r.canon&&history.replaceState){try{history.replaceState(null,"","#"+ui.r.canon)}catch(e){}}
  if(prev.v!==ui.r.v||prev.p!==ui.r.p||prev.awards!==ui.r.awards||prev.topic!==ui.r.topic){ui.lim=PAGE;ui.lq="";ui.lang=ALL;$("lq").value="";if(ui.r.v!=="dop"||prev.p!==ui.r.p)ui.dtab="all";ui.plim=PAGE}
  if(ui.r.v==="releases"){
    if(ui.r.p==="vod"){G.relTab="vod";G.relWhen="avail";G.relF="all";G.relLim=60}
    else if(first||prev.v!=="releases"){G.relTab="thr";G.relWhen="up";G.relF="all";G.relLim=60}
  }
  if(ui.r.v!=="reels")G.prevHash=(location.hash||"#home").slice(1);
  if(ui.r.v==="dop"||ui.r.v==="watch")ensureScopeData();
  if(back&&SCR[curKey()].lim)ui.lim=Math.max(ui.lim,SCR[curKey()].lim);
  ui.awScroll=!!ui.r.awards;
  refresh();
  if(back){restoreScroll(back);return}
  if(!first){
    window.scrollTo(0,0);
    ["#navIn a[aria-current]",'#latestPills a[aria-current]'].forEach(function(s){var cur=document.querySelector(s);if(cur&&cur.scrollIntoView)cur.scrollIntoView({block:"nearest",inline:"center"})});

    if(ui.r.v==="search"){$("sq").focus();loadSearchIndex()}
  }
}

export { homeTopics, catsPresent, NAV, filmCatLabel, navKey, renderNav, pillsHTML, renderTicker, renderChrome, CAT_LEGACY, parseHash, viewOf, renderView, refresh, route };
