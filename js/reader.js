// reader.js: Story pages read inside the site: WordPress API / Jina Reader raced with timeouts, sanitised (allow-list + DOMPurify), IndexedDB cache, fallback card.
// ES module, loaded by index.html without a build step.
import { loadFilmDay, $, D, G, TECH_LABEL, LANG, PLAY_SVG, catCrumb, catHref, catOfItem, dmy, esc, feedAll, findFeed, getJSON, host, loaded, metaAll, metaPut, nk, safeUrl, saveBtn, saved, slug, toast, toggleSave, ts, tt, tx, ui, offTopic, markRead } from "./state.js";
import { everyAll, justIn, latestLi, loadDay, metaHTML, origHTML, rowHTML, filmKeys } from "./feed.js";
import { PAUSE_SVG, fmtT, pl, posGet } from "./media.js";


/* ---------- reader: stories open inside the site ----------
   Videos play in the page (YouTube, Vimeo), podcast episodes in an audio player (Apple Podcasts embed when
   the feed gave no audio file). Article text is fetched from the original page when the story is opened:
   first from the site's own WordPress API (IndieWire, Deadline, Variety, The Hollywood Reporter, CSC…),
   otherwise through Jina Reader (r.jina.ai) and Mozilla Readability. Nothing is stored on the site; the last
   stories read are kept in this browser. Text in other languages is translated to English with Google
   Translate's free endpoint. Sites that block readers (Screen Daily, AFC, Cinematography.com, paywalls)
   show the summary and a link to the original. */
var RD_LIB="vendor/readability-0.5.0.js",PURIFY_LIB="vendor/purify-3.1.6.min.js",RD_KEY="dopGazette.reader.v1",JINA="https://r.jina.ai/";
// Every request for an article (the site's WordPress API, Jina Reader, translation) gives up after 8 seconds:
// the reader then shows the fallback card with a link to the original instead of waiting
var RD_TIMEOUT=8000,JINA_TIMEOUT=14000;// Jina Reader renders the page itself: it gets longer
var GTX="https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t";
var RD_REMOVE="script,style,noscript,svg,form,button,nav,footer,aside,[role=navigation],[aria-hidden=true]";
var NOT_WP=/(^|\.)(youtube\.com|youtu\.be|vimeo\.com|apple\.com|google\.com|msn\.com|yahoo\.com|nofilmschool\.com|mubi\.com|worldofreel\.com|imdb\.com|chosun\.com|cinematography\.com|screendaily\.com|afcinema\.com|letterboxd\.com|libsyn\.com|anchor\.fm|substack\.com|medium\.com)$/;
var rdLib=null,rdMem={},rdItem=null,rdHunt="";
var od=document.implementation.createHTMLDocument("");
function ytId(u){var h=host(u);if(!/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/.test(h))return"";var m=String(u).match(/(?:[?&]v=|youtu\.be\/|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/);return m?m[1]:""}
function vimeoId(u){if(!/(^|\.)vimeo\.com$/.test(host(u)))return null;var m=String(u).match(/vimeo\.com\/(?:video\/)?(\d{6,})(?:\/([0-9a-f]{6,}))?/);return m?{id:m[1],h:m[2]||""}:null}
function appleEmbed(u){var m=String(u||"").match(/^https:\/\/podcasts\.apple\.com(\/[a-z]{2}\/podcast\/[^?#]+)(\?i=\d+)?/);return m?"https://embed.podcasts.apple.com"+m[1]+(m[2]||""):""}
function httpsUrl(u){return safeUrl(u)?u.replace(/^http:\/\//i,"https://"):""}
function langOfItem(x){return String(x.tr||x.l||"en").slice(0,2).toLowerCase()}
function frameHTML(src,title,cls,allow){return'<div class="embed'+(cls?" "+cls:"")+'"><iframe src="'+esc(src)+'" title="'+esc(title)+'" allow="'+allow+'" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>'}
function mediaHTML(x){
  var y=ytId(x.u);
  if(y)return frameHTML("https://www.youtube-nocookie.com/embed/"+y+"?rel=0",tt(x),/\/shorts\//.test(x.u)?"tall":"","accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share");
  var v=vimeoId(x.u);
  if(v)return frameHTML("https://player.vimeo.com/video/"+v.id+"?dnt=1"+(v.h?"&h="+v.h:""),tt(x),"","autoplay; fullscreen; picture-in-picture");
  if(x.m!=="a")return"";
  var au=httpsUrl(x.au),img=safeUrl(x.i);
  if(au){var on=pl.x&&pl.x.id===x.id&&!$("plAudio").paused,pp=posGet(x.id);return'<div class="pod">'+(img?'<img src="'+esc(img)+'" alt="" referrerpolicy="no-referrer">':"")+'<div class="pod-r"><b>'+esc(x.s||"Podcast")+"</b>"+(x.du?"<span>"+esc(x.du)+(pp&&!pp.done&&pp.t>30?" · stopped at "+fmtT(pp.t):"")+"</span>":"")+'<button type="button" class="pod-play" data-play="'+esc(x.id)+'" aria-pressed="'+on+'">'+(on?PAUSE_SVG+" Pause":PLAY_SVG+" Play episode")+'</button><span class="pod-note">Keeps playing while you browse the site.</span></div></div>'}
  var ae=appleEmbed(x.u);
  return ae?frameHTML(ae,tt(x),"ap","autoplay *; encrypted-media *; clipboard-write"):"";
}
// Reading tools: text size (A−/A+), Light / Sepia / Dark, kept in this browser; a progress bar while reading
var RD_PREF="dopGazette.reader.v1";
function rdPref(){try{var v=JSON.parse(localStorage.getItem(RD_PREF)||"{}");return{fs:Math.max(-2,Math.min(3,+v.fs||0)),th:["light","sepia","dark"].indexOf(v.th)>-1?v.th:""}}catch(e){return{fs:0,th:""}}}
// Page colour: none chosen = the site's theme (dark by default since 5 Dec 2026); Light, Sepia or Dark paint the
// reading column whatever the site's theme is. Choosing the site's own theme goes back to following it.
function siteTheme(){return document.documentElement.getAttribute("data-theme")==="light"?"light":"dark"}
function rdApply(){var p=rdPref(),v=$("v-read"),site=siteTheme(),th=p.th&&p.th!==site?p.th:"";v.style.setProperty("--rd-scale",String(1+p.fs*0.1));["light","sepia","dark"].forEach(function(t){v.classList.toggle("rd-th-"+t,th===t)});document.querySelectorAll("[data-rth]").forEach(function(b){b.setAttribute("aria-pressed",String((th||site)===b.getAttribute("data-rth")))})}
function rdSet(k,v){var p=rdPref();if(k==="fs")p.fs=Math.max(-2,Math.min(3,p.fs+v));else p.th=v===siteTheme()?"":v;try{localStorage.setItem(RD_PREF,JSON.stringify(p))}catch(e){}rdApply()}
function rdTools(){return'<div class="rd-tools" role="toolbar" aria-label="Reading options"><button type="button" data-rfs="-1" aria-label="Smaller text">A−</button><button type="button" data-rfs="1" aria-label="Larger text">A+</button><span class="seg" role="group" aria-label="Page colour"><button type="button" data-rth="light">Light</button><button type="button" data-rth="sepia">Sepia</button><button type="button" data-rth="dark">Dark</button></span><span class="rd-keys mute" aria-hidden="true">J / K next · S save · Esc back</span></div>'}
function rdProgress(){var bar=$("rdProg");if(!bar)return;if(ui.r.v!=="read"){bar.hidden=true;return}var a=document.querySelector("#readBox .rd");if(!a){bar.hidden=true;return}var r=a.getBoundingClientRect(),h=r.height-window.innerHeight,p=h>0?Math.min(1,Math.max(0,-r.top/h)):1;bar.hidden=false;bar.style.transform="scaleX("+p.toFixed(3)+")"}
// J / K: the next or previous story (newest first, both streams); S: save; Esc: back to where the reader came from
// J / K: the next / previous story of the lists. A duplicate copy (hidden from the lists since PR #18, still opened by
// its link or from Related coverage) steps from the place of the story that represents it.
function rdStep(d){var x=rdItem;if(!x)return;var L=everyAll(),at=function(id){return L.findIndex(function(y){return y.id===id})},i=at(x.id);if(i<0&&D.dupMap&&D.dupMap[x.id])i=at(D.dupMap[x.id]);if(i<0)return;var y=L[i+d];if(y)location.hash="read-"+y.id}
function renderRead(id){
  var box=$("readBox"),x=findFeed(id);
  if(!x){var sv=saved.filter(function(s){return s.kind==="f"&&s.id===id})[0];if(sv)x=nk({id:sv.id,t:sv.t,te:sv.te,tr:sv.tr,u:sv.u,s:sv.s,d:sv.d,k:sv.k,m:sv.m,p:sv.p,at:sv.at,n:sv.n,gn:sv.gn,i:sv.i,l:sv.l,x:sv.x,xe:sv.xe,au:sv.au,du:sv.du})}
  if(!x){
    G.rdFor="";
    box.innerHTML='<p class="empty">'+(loaded?"Looking for this story in the archive…":"Loading…")+"</p>";
    $("readSide").innerHTML="";
    if(loaded&&rdHunt!==id){rdHunt=id;huntStory(id).then(function(f){if(ui.r.v!=="read"||ui.r.p!==id)return;if(f)renderRead(id);else{box.innerHTML=notFoundHTML();document.title="Story not found · The DoP Gazette"}})}
    return;
  }
  document.title=tt(x)+" · The DoP Gazette";
  if(G.rdFor===id&&box.querySelector(".rd")){$("readSide").innerHTML=justIn(id);return}// keep the player and the text
  G.rdFor=id;rdItem=x;G.rdShowOrig=false;markRead(id);
  var u=safeUrl(x.u),c=catOfItem(x),media=mediaHTML(x),foreign=langOfItem(x)!=="en";
  // Related stories (up to four): the same cinematographer, then the same film, then the same gear; else the same outlet
  var fk=filmKeys(x),pool=feedAll().filter(function(y){return y.id!==x.id&&!offTopic(y)}),rel,relTitle;
  rel=pool.filter(function(y){return(x.n||[]).some(function(n){return(y.n||[]).indexOf(n)>-1})}).slice(0,4);relTitle=x.n&&x.n.length?"More about "+x.n[0]:"";
  if(!rel.length&&fk.length){rel=pool.filter(function(y){return filmKeys(y).some(function(k){return fk.indexOf(k)>-1})}).slice(0,4);relTitle="More about this film"}
  if(!rel.length&&(x.tg||[]).length){rel=pool.filter(function(y){return(y.tg||[]).some(function(t){return t!=="gear"&&x.tg.indexOf(t)>-1})}).slice(0,4);relTitle="Related stories"}
  if(!rel.length){rel=pool.filter(function(y){return y.s&&y.s===x.s}).slice(0,4);relTitle="More from "+(x.s||"this source")}
  // Related coverage: the other stories of the same cluster (cl, written by the gatherer over the last 72 hours)
  // All duplicate copies remain available via findFeed()/the archive even though list views suppress them.
  var repId=(D.dupMap&&D.dupMap[x.id])||x.id;
  var covIds=D.dupGroups&&D.dupGroups[repId]||[];
  var cov=covIds.map(findFeed).filter(function(y){return y&&y.id!==x.id});
  if(repId!==x.id){var rep=findFeed(repId);if(rep&&rep.id!==x.id)cov.unshift(rep);}
  if(!cov.length&&x.cl&&x.clv===2)cov=feedAll().concat(D.film||[]).filter(function(y){return y.cl===x.cl&&y.clv===2&&y.id!==x.id});
  var mediaCoverage=Array.isArray(x.relatedCoverage)?x.relatedCoverage.filter(function(y){return y&&safeUrl(y.url)}):[];
  var mediaCoverageHTML=mediaCoverage.length?'<section class="rel"><h2 class="box-h"><span>Also available as ('+mediaCoverage.length+')</span></h2><ol class="latest">'+mediaCoverage.slice(0,8).map(function(y){var fmt=y.format==="video"?"VIDEO":y.format==="audio"?"AUDIO":"ARTICLE",url=safeUrl(y.url),audio=safeUrl(y.audio);return'<li><span class="tag">'+fmt+'</span> <a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(y.title||"Related coverage")+'</a><span class="sm"> · '+esc(y.source||"Publisher")+'</span>'+(audio?' · <a href="'+esc(audio)+'" target="_blank" rel="noopener noreferrer">Listen</a>':"")+'</li>'}).join("")+'</ol></section>':"";
  var traceHTML=G.admin&&x.filterTrace?'<details class="rd-trace"><summary>Filter trace</summary><pre>'+esc(JSON.stringify(x.filterTrace,null,2))+'</pre></details>':"";
  var pubT=ts(x.p),colT=ts(x.at),dates=(pubT?"Published "+dmy(new Date(pubT))+(x.pd==="url"?" (from the URL)":""):"Publication date not given by the source")+(colT&&(!pubT||Math.abs(colT-pubT)>36e5*36)?" · collected "+dmy(new Date(colT)):"");
  box.innerHTML='<article class="art rd"><nav class="crumb" aria-label="Breadcrumb"><a href="#home">Home</a> › <a href="'+(x.fz?"#home-news":catHref(c))+'">'+esc(x.fz?"News":catCrumb(c))+"</a></nav><h1>"+esc(tt(x))+"</h1>"+origHTML(x)+metaHTML(x)+'<p class="rd-dates">'+esc(dates)+(x.te?" · headline machine-translated":"")+(x.fromIndex?" · from the archive index":"")+"</p>"+rdTools()+media+(media&&tx(x)?'<p class="rd-desc">'+esc(tx(x))+"</p>":"")+'<div class="rd-body" id="rdBody"></div><div class="actions">'+(u?'<a class="cta" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+(x.m==="v"?"Watch":x.m==="a"?"Listen":"Read")+" on "+esc(x.s||host(u))+" ↗</a>":"")+saveBtn("f",x.id,true)+(u&&foreign&&!x.gn?'<a class="rd-gt" href="https://translate.google.com/translate?sl=auto&amp;tl=en&amp;u='+encodeURIComponent(u)+'" target="_blank" rel="noopener noreferrer">Open in Google Translate ↗</a>':"")+'</div><p class="rd-note">© '+esc(x.s||"the publisher")+"</p>"+traceHTML+(cov.length?'<section class="rel" id="rdCov"><h2 class="box-h"><span>Related coverage ('+cov.length+")</span></h2><ol class=\"latest\">"+cov.slice(0,8).map(latestLi).join("")+"</ol></section>":"")+mediaCoverageHTML+(rel.length?'<section class="rel"><h2 class="box-h"><span>'+esc(relTitle)+"</span></h2>"+rel.map(function(y){return rowHTML(y,false,true)}).join("")+"</section>":"")+"</article>";
  $("readSide").innerHTML=justIn(id);
  rdApply();rdProgress();
  if(x.m==="t"&&!media)loadText(x,false);
  else if(x.m==="a"&&!/(^|\.)apple\.com$/.test(host(x.u))&&safeUrl(x.u)&&x.u!==x.au)loadText(x,true);// episode notes, shown only when found
}
// Shard of the archive's id map for a story id: ids are "f" + 10 hex digits and are filed under the digit after
// the "f" (data/feed/id-map/<digit>.json, written by scripts/build-indexes.mjs). Anything else is not a story id.
function idShard(id){return/^f[0-9a-f]{10}$/i.test(String(id||""))?String(id).charAt(1).toLowerCase():""}
// A story that is not among the newest: one request to the id map gives its day, then that day's file is loaded
function huntStory(id){
  var k=idShard(id);if(!k)return Promise.resolve(null);
  return getJSON("feed/id-map/"+k+".json").then(function(m){
    var day=m&&typeof m==="object"?m[id]:"";
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day||""))return huntFilm(id);
    return loadDay(day).then(function(){return findFeed(id)});
  },function(){return huntFilm(id)});
}
// A film press story older than film/latest.json: its day files, newest first (at most 14 files)
function huntFilm(id){
  var days=(D.filmIdx&&D.filmIdx.days||[]).map(function(d){return d[0]}).sort().reverse().slice(0,14);
  return(function next(i){if(i>=days.length)return Promise.resolve(null);return loadFilmDay(days[i]).then(function(){return findFeed(id)||next(i+1)})})(0);
}
function notFoundHTML(){return'<div class="rd-gone"><h1>Story not found</h1><p>This story does not exist or has been removed from the archive. The link may be mistyped or out of date.</p><div class="actions"><a class="cta" href="#home">Back to the front page</a><a class="ghost" href="#search">Search the archive</a></div></div>'}
function rdLede(x){return tx(x)?'<p class="lede">'+esc(tx(x))+"</p>":""}
function loadText(x,quiet){
  var el=$("rdBody");if(!el)return;
  if(x.gn){if(!quiet){var e0=new Error("gn");e0.why=(x.gnf||0)>=2?"Google News did not give the publisher’s own link for this story, so it can only be read on the original page.":"This story still links through Google News; the publisher’s own link is looked up within the hour, then the full text can be shown here.";showFail(x,e0)}return}
  var u=safeUrl(x.u);if(!u)return;
  if(rdMem[x.id]){showText(x,rdMem[x.id],quiet);return}
  if(!quiet){
    el.innerHTML=rdBadge(false,"Fetching full text…")+rdLede(x)+'<p class="rd-msg" role="status"><span class="spin" aria-hidden="true"></span>Fetching the full text from '+esc(x.s||host(u))+'…<a class="rd-slow" id="rdSlow" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" hidden>Taking a while? Open original ↗</a></p>';
    // After 4.5 seconds still loading: a quiet way out to the original
    setTimeout(function(){var sl=$("rdSlow");if(sl&&G.rdFor===x.id)sl.hidden=false},4500);
  }
  loadPurify().catch(function(){}).then(function(){return rdCacheGet(x.id)}).then(function(c){
    if(G.rdFor!==x.id)return;
    if(c){rdMem[x.id]=c;showText(x,c,quiet);return}
    if(!navigator.onLine){if(!quiet)showFail(x,new Error("offline"));return}
    return fetchText(u).then(function(r){rdMem[x.id]=r;rdCachePut(x.id,r);if(G.rdFor===x.id)showText(x,r,quiet)},function(e){if(G.rdFor===x.id&&!quiet)showFail(x,e)});
  });
}
// fetch with a timeout; `stop` (an AbortSignal) cancels it early when another source already answered
function tfetch(url,opt,ms,stop){
  var ctl=new AbortController(),t=setTimeout(function(){ctl.abort()},ms);opt=opt||{};opt.signal=ctl.signal;
  if(stop){if(stop.aborted)ctl.abort();else stop.addEventListener("abort",function(){ctl.abort()})}
  return fetch(url,opt).then(function(r){clearTimeout(t);return r},function(e){clearTimeout(t);throw new Error(stop&&stop.aborted?"cancelled":e&&e.name==="AbortError"?"timed out":"network")});
}
// Both sources race: the site's own WordPress API first (fast, 8 s), Jina Reader 1.5 s later (or at once if the
// WordPress try already failed; 14 s). The first good text wins and the other request is cancelled. A clear refusal
// (401, 403, 429, 451) fails that source at once, so the fallback card comes as soon as both are out.
function fetchText(u){
  return loadPurify().catch(function(){}).then(function(){
    var stop=new AbortController(),jinaGo;
    var startJ=new Promise(function(res){jinaGo=res;setTimeout(res,1500)});
    var wp=tryWp(u,stop.signal).catch(function(e){jinaGo();throw e});
    // Session circuit breaker: after three Jina failures in a row the reader skips it for ten minutes and shows the
    // editorial brief card straight away (the WordPress API is still tried)
    var jina=jinaOpen()?Promise.reject(new Error("reader paused")):startJ.then(function(){if(stop.signal.aborted)throw new Error("cancelled");return tryJina(u,false,stop.signal)}).then(function(r){jinaMark(true);return r},function(e){if(e&&e.message!=="cancelled")jinaMark(false);throw e});
    // Hard cap: whatever the two sources do, the reader gives up after RD_HARD ms and shows the fallback card
    var hard=new Promise(function(res,rej){setTimeout(function(){stop.abort();var e=new Error("timed out");e.hard=1;rej(e)},RD_HARD)});
    return Promise.race([anyOf([wp,jina]),hard.catch(function(e){throw[e]})]).then(function(r){stop.abort();return r},function(errs){throw(errs[1]&&errs[1].message!=="cancelled"?errs[1]:errs[0])||new Error("no article")});
  });
}
var RD_HARD=16000;
var JCB_KEY="dgJinaCB";
function jinaState(){try{return JSON.parse(sessionStorage.getItem(JCB_KEY)||"{}")||{}}catch(e){return{}}}
function jinaOpen(){var s=jinaState();return!!s.until&&s.until>Date.now()}
function jinaMark(ok){var s=jinaState();if(ok)s={};else{s.fails=(s.fails||0)+1;if(s.fails>=3){s.until=Date.now()+10*6e4;s.fails=0}}try{sessionStorage.setItem(JCB_KEY,JSON.stringify(s))}catch(e){}}
// Access badge at the top of the text: the whole article fetched from the original, or only the summary this site keeps
function rdBadge(full,extra){return'<p class="rd-access"><span class="rd-badge '+(full?"full":"sum")+'">'+(full?"Full text":"Excerpt only · read the original")+"</span>"+(extra?'<span class="mute">'+esc(extra)+"</span>":"")+"</p>"}
// Promise.any with a fallback for older browsers: first fulfilled value, or the list of errors
function anyOf(ps){
  if(Promise.any)return Promise.any(ps).catch(function(e){throw(e&&e.errors)||[e]});
  return new Promise(function(res,rej){var n=ps.length,errs=[];ps.forEach(function(p,i){p.then(res,function(e){errs[i]=e;if(--n===0)rej(errs)})})});
}
function wpApi(u){
  var x;try{x=new URL(u)}catch(e){return""}
  if(NOT_WP.test(x.hostname.replace(/^www\./,"")))return"";
  var segs=x.pathname.split("/").filter(Boolean),last=segs[segs.length-1]||"",f="_fields=title,content,date,link",p=x.searchParams.get("p"),m;
  if(p&&/^\d+$/.test(p))return x.origin+"/wp-json/wp/v2/posts/"+p+"?"+f;
  if((m=last.match(/-(\d{6,})$/)))return x.origin+"/wp-json/wp/v2/posts/"+m[1]+"?"+f;
  if(!last||/\.[a-z]{2,5}$/i.test(last)||segs.length>6)return"";
  return x.origin+"/wp-json/wp/v2/posts?slug="+encodeURIComponent(decodeURIComponent(last))+"&"+f;
}
function decodeEnt(s){var t=od.createElement("textarea");t.innerHTML=String(s||"");return t.value}
function tryWp(u,stop){
  var api=wpApi(u);if(!api)return Promise.reject(new Error("not WordPress"));
  return tfetch(api,{credentials:"omit",headers:{Accept:"application/json"}},RD_TIMEOUT,stop).then(function(r){if(!r.ok)throw new Error("HTTP "+r.status);return r.json()}).then(function(j){
    var p=Array.isArray(j)?j[0]:j,html=p&&p.content&&p.content.rendered;
    if(!html||html.replace(/<[^>]+>/g,"").replace(/\s+/g," ").length<300)throw new Error("no text");
    return{h:sanitize(html,u),via:"wp",t:decodeEnt(p.title&&p.title.rendered)};
  });
}
function loadReadability(){
  if(window.Readability)return Promise.resolve(window.Readability);
  if(rdLib)return rdLib;
  rdLib=new Promise(function(res,rej){var sc=document.createElement("script");sc.src=RD_LIB;sc.async=true;sc.onload=function(){window.Readability?res(window.Readability):rej(new Error("reader script"))};sc.onerror=function(){rdLib=null;rej(new Error("reader script"))};document.head.appendChild(sc)});
  return rdLib;
}
// Jina Reader answers in JSON; its own refusals (rate limit, quota) are retried once after a short pause
function tryJina(u,again,stop){
  return tfetch(JINA+u,{headers:{Accept:"application/json","X-Return-Format":"html","X-Remove-Selector":RD_REMOVE}},JINA_TIMEOUT,stop).then(function(r){
    if(r.status===429||r.status===401||r.status===402||r.status===403||r.status===451||r.status>=500)return r.json().catch(function(){return{}}).then(function(j){
      var e=new Error(r.status===429?"busy":r.status>=500?"service":"service-refused");e.code=r.status;e.detail=String((j&&(j.readableMessage||j.message))||"").replace(/\s+/g," ").slice(0,160);throw e;
    });
    return r.json().catch(function(){throw new Error("no answer")});
  }).catch(function(e){
    throw e;// refusals (401, 403, 429, 451) fail at once: no retry, the fallback card shows sooner
  }).then(function(j){
    var d=(j&&j.data)||{},html=String(d.html||""),title=String(d.title||"");
    if(!html)throw new Error(j&&+j.code===403?"refused":"no answer");
    if(/^(just a moment|human verification|access denied|attention required|403 forbidden|are you a robot|security check|verifying you are human)/i.test(title)||(html.length<4000&&/captcha|cf-chl|enable javascript and cookies/i.test(html)))throw new Error("blocked");
    if(/^(page not found|404|not found)\b/i.test(title))throw new Error("not found");
    return loadReadability().then(function(R){
      var doc=new DOMParser().parseFromString(html,"text/html"),b=doc.createElement("base");b.setAttribute("href",u);(doc.head||doc.documentElement).insertBefore(b,(doc.head||doc.documentElement).firstChild);
      var a=null;try{a=new R(doc,{charThreshold:300}).parse()}catch(e){}
      if(!a||!a.content||String(a.textContent||"").replace(/\s+/g," ").length<400)throw new Error("no article");
      return{h:sanitize(a.content,u),via:"jina",t:a.title||title};
    });
  });
}
// Rebuilds the text with a short list of safe elements; links and images must be http(s). Video players in
// the text become YouTube/Vimeo embeds; everything else (scripts, forms, styles, other frames) is dropped.
var RD_TAG={P:"p",H1:"h2",H2:"h2",H3:"h3",H4:"h4",H5:"h4",H6:"h4",UL:"ul",OL:"ol",LI:"li",BLOCKQUOTE:"blockquote",FIGURE:"figure",FIGCAPTION:"figcaption",EM:"em",I:"em",STRONG:"strong",B:"strong",U:"u",SUP:"sup",SUB:"sub",BR:"br",HR:"hr",PRE:"pre",CODE:"code",TABLE:"table",THEAD:"thead",TBODY:"tbody",TFOOT:"tfoot",TR:"tr",TH:"th",TD:"td",CAPTION:"caption",A:"a",IMG:"img",DL:"dl",DT:"dt",DD:"dd",SMALL:"small",CITE:"cite",Q:"q",MARK:"mark",S:"s",DEL:"del",INS:"ins",ABBR:"abbr"};
var RD_SKIP=/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|FORM|INPUT|BUTTON|SELECT|TEXTAREA|OPTION|LABEL|SVG|MATH|CANVAS|OBJECT|EMBED|AUDIO|VIDEO|SOURCE|TRACK|NAV|ASIDE|FOOTER|LINK|META|FRAME|FRAMESET|DIALOG|MENU|HEAD|TITLE|BASE|MAP|AREA)$/;
var RD_INLINE=/^(#text|A|EM|STRONG|U|SUP|SUB|BR|CODE|SMALL|CITE|Q|MARK|S|DEL|INS|ABBR|IMG)$/;
function absUrl(h,base){h=String(h||"").trim();if(!h||/^(javascript|data|vbscript|blob|about):/i.test(h))return"";try{var x=new URL(h,base);return/^https?:$/.test(x.protocol)?x.href:""}catch(e){return""}}
function imgSrc(c,base){
  var list=[c.getAttribute("data-src"),c.getAttribute("data-lazy-src"),c.getAttribute("data-original"),c.getAttribute("src")],ss=c.getAttribute("data-srcset")||c.getAttribute("srcset");
  if(ss){var opts=ss.split(",").map(function(p){var q=p.trim().split(/\s+/);return{u:q[0],w:parseInt(q[1],10)||0}}).sort(function(a,b){return b.w-a.w});var pk=opts.filter(function(o){return o.w&&o.w<=1400})[0]||opts[0];if(pk)list.unshift(pk.u)}
  for(var i=0;i<list.length;i++){var v=list[i];if(!v||/^data:/i.test(v))continue;var x=absUrl(v,base);if(x&&!/pixel|spacer|blank\.(gif|png)|transparent\.(gif|png)|1x1|doubleclick|trx-hub|scorecardresearch/i.test(x))return x}
  return"";
}
function embedEl(src,base){
  var x=absUrl(src,base);if(!x)return null;var y=ytId(x),v=y?null:vimeoId(x.replace("player.vimeo.com/video/","vimeo.com/"));if(!y&&!v)return null;
  var d=od.createElement("div");d.setAttribute("class","embed");var f=od.createElement("iframe");
  f.setAttribute("src",y?"https://www.youtube-nocookie.com/embed/"+y+"?rel=0":"https://player.vimeo.com/video/"+v.id+"?dnt=1");f.setAttribute("title","Video");f.setAttribute("allow","encrypted-media; picture-in-picture; fullscreen");f.setAttribute("allowfullscreen","");f.setAttribute("loading","lazy");f.setAttribute("referrerpolicy","strict-origin-when-cross-origin");
  d.appendChild(f);return d;
}
function rdWalk(n,parent,base,st){
  for(var c=n.firstChild;c;c=c.nextSibling){
    if(c.nodeType===3){parent.appendChild(od.createTextNode(c.nodeValue));continue}
    if(c.nodeType!==1)continue;
    var tag=c.tagName.toUpperCase(),m=RD_TAG[tag];
    if(tag==="IFRAME"){var e=embedEl(c.getAttribute("src")||c.getAttribute("data-src"),base);if(e&&st.emb++<6)parent.appendChild(e);continue}
    if(RD_SKIP.test(tag))continue;
    if(!m){rdWalk(c,parent,base,st);if(/^(DIV|SECTION|ARTICLE|MAIN|HEADER)$/.test(tag))parent.appendChild(od.createTextNode("\n"));continue}
    if(m==="img"){
      var sx=imgSrc(c,base),w=parseInt(c.getAttribute("width"),10)||0,hh=parseInt(c.getAttribute("height"),10)||0;
      if(!sx||st.img>=40||(w&&w<60)||(hh&&hh<60))continue;
      var im=od.createElement("img");im.setAttribute("src",sx);im.setAttribute("alt",String(c.getAttribute("alt")||"").slice(0,240));im.setAttribute("loading","lazy");im.setAttribute("decoding","async");im.setAttribute("referrerpolicy","no-referrer");
      parent.appendChild(im);st.img++;continue;
    }
    if(m==="a"){var hr=absUrl(c.getAttribute("href"),base);if(!hr){rdWalk(c,parent,base,st);continue}}
    var el=od.createElement(m);
    if(m==="a"){el.setAttribute("href",hr);el.setAttribute("target","_blank");el.setAttribute("rel","noopener noreferrer")}
    if(m==="td"||m==="th")["colspan","rowspan"].forEach(function(k){var v=c.getAttribute(k);if(v&&/^\d{1,2}$/.test(v))el.setAttribute(k,v)});
    rdWalk(c,el,base,st);parent.appendChild(el);
  }
}
var RD_JUNK=/^(skip to (main )?content|advertisement|sponsored|share( this( article| story)?)?|subscribe|sign up|newsletter|related( (articles|posts|stories))?|read more|loading more|popular|latest|most (read|popular)|follow us|comments?|tags?:|filed under)\b/i;
function rdTidy(root){
  var kids=Array.prototype.slice.call(root.childNodes),run=[];
  function flush(){
    if(!run.length)return;
    var txt=run.map(function(n){return n.textContent}).join("").trim(),img=run.some(function(n){return n.nodeName==="IMG"||(n.querySelector&&n.querySelector("img"))});
    if(txt||img){var p=od.createElement("p");root.insertBefore(p,run[0]);run.forEach(function(n){p.appendChild(n)})}else run.forEach(function(n){if(n.parentNode)n.parentNode.removeChild(n)});
    run=[];
  }
  kids.forEach(function(n){if(RD_INLINE.test(n.nodeType===3?"#text":n.nodeName))run.push(n);else flush()});flush();
  Array.prototype.slice.call(root.querySelectorAll("p,li,h2,h3,h4,blockquote,figcaption,figure,ul,ol,strong,em,a,table,dl")).reverse().forEach(function(e){if(!e.textContent.trim()&&!e.querySelector("img,iframe")&&e.parentNode)e.parentNode.removeChild(e)});
  function edge(first){for(var i=0;i<12;i++){var e=first?root.firstElementChild:root.lastElementChild;if(!e||e.querySelector("img,iframe")||/^(FIGURE|BLOCKQUOTE|TABLE|UL|OL)$/.test(e.nodeName))return;var t=e.textContent.replace(/\s+/g," ").trim();if(t.length<60&&(RD_JUNK.test(t)||!/[.!?…"”’)]$/.test(t)))root.removeChild(e);else return}}
  edge(true);edge(false);
}
// Two layers: rdWalk rebuilds the text from a short list of safe elements in an inert document (relative links and
// images made absolute from the article's URL, images lazy and without referrer), then DOMPurify checks the result
// against a strict allowlist: no scripts, styles, forms, event handlers, javascript: or data: URLs, and no frames
// except YouTube (nocookie) and Vimeo players.
var PURIFY_TAGS=["p","h2","h3","h4","ul","ol","li","blockquote","figure","figcaption","em","strong","u","sup","sub","br","hr","pre","code","table","thead","tbody","tfoot","tr","th","td","caption","a","img","dl","dt","dd","small","cite","q","mark","s","del","ins","abbr","div","iframe"];
var PURIFY_ATTR=["href","target","rel","src","alt","loading","decoding","referrerpolicy","colspan","rowspan","class","title","allow","allowfullscreen"];
var PLAYER_SRC=/^https:\/\/(www\.youtube-nocookie\.com\/embed\/[\w-]{11}|player\.vimeo\.com\/video\/\d+)(\?[^"'<>\s]*)?$/;
var purifyHooked=false;
function purify(html){
  var P=window.DOMPurify;if(!P||!P.sanitize)return html;
  if(!purifyHooked){purifyHooked=true;
    P.addHook("uponSanitizeElement",function(node,data){if(data.tagName==="iframe"&&!PLAYER_SRC.test(node.getAttribute("src")||""))node.parentNode&&node.parentNode.removeChild(node)});
    P.addHook("afterSanitizeAttributes",function(node){
      if(node.tagName==="A"){var h=node.getAttribute("href")||"";if(!/^https?:\/\//i.test(h))node.removeAttribute("href");else{node.setAttribute("target","_blank");node.setAttribute("rel","noopener noreferrer")}}
      if(node.tagName==="IMG"){if(!/^https?:\/\//i.test(node.getAttribute("src")||""))node.parentNode&&node.parentNode.removeChild(node);else{node.setAttribute("loading","lazy");node.setAttribute("referrerpolicy","no-referrer")}}
      if(node.hasAttribute&&node.hasAttribute("class")&&node.getAttribute("class")!=="embed")node.removeAttribute("class");
    });
  }
  return P.sanitize(html,{ALLOWED_TAGS:PURIFY_TAGS,ALLOWED_ATTR:PURIFY_ATTR,ALLOW_DATA_ATTR:false,ALLOWED_URI_REGEXP:/^https?:\/\//i,FORBID_TAGS:["style","script","form","input","object","embed","svg","math"],KEEP_CONTENT:true});
}
function sanitize(html,base){
  var src=new DOMParser().parseFromString("<!doctype html><html><body>"+String(html||"")+"</body></html>","text/html").body,out=od.createElement("div");
  rdWalk(src,out,base,{img:0,emb:0});rdTidy(out);return purify(out.innerHTML);
}
var purifyLib=null;
function loadPurify(){
  if(window.DOMPurify)return Promise.resolve(window.DOMPurify);
  if(purifyLib)return purifyLib;
  purifyLib=new Promise(function(res,rej){var sc=document.createElement("script");sc.src=PURIFY_LIB;sc.async=true;sc.onload=function(){window.DOMPurify?res(window.DOMPurify):rej(new Error("reader script"))};sc.onerror=function(){purifyLib=null;rej(new Error("reader script"))};document.head.appendChild(sc)});
  return purifyLib;
}
function rdWords(h){return(String(h).replace(/<[^>]+>/g," ").match(/\S+/g)||[]).length}
function showText(x,r,quiet){
  var el=$("rdBody");if(!el)return;
  var words=rdWords(r.h);if(quiet&&words<40)return;
  var foreign=langOfItem(x)!=="en";
  el.innerHTML=(quiet?"":rdBadge(true))+'<div class="rd-head"><span>'+(quiet?"Episode notes":"Full text")+" · "+Math.max(1,Math.round(words/230))+" min read · from "+esc(host(x.u))+"</span>"+(foreign?'<span id="rdTr"></span>':"")+'</div><div class="rd-text" id="rdText" lang="'+esc(langOfItem(x))+'"></div>';
  $("rdText").innerHTML=purify(r.h); // sanitised again at display: cached copies come back from IndexedDB
  if(foreign)rdTranslate(x,r);
}
// Fallback card: the text could not be fetched (timeout, proxy error, a site that blocks readers, a paywall, offline).
// Shows what the site already has — title, source, date, summary — and a clear way to the original.
// The title, source and the "Read on …" button are already on the page (header and the button row right under
// this card), so the card only says why, shows the summary when it is not shown above, and offers a retry.
// Editorial brief: what the site knows about a story whose text cannot be shown (paywall, bot wall, truncated
// page): source, type, dates, cinematographers named, gear and topic labels (links to the hubs). No invented text.
function briefHTML(x){
  var t=ts(x.p),rows=[["Source",esc(x.s||host(x.u)||"")],["Type",esc(x.k||"News")],["Published",t?esc(dmy(new Date(t))):""],["Cinematographers",(x.n||[]).map(function(n){return'<a href="#dop-'+slug(n)+'">'+esc(n)+"</a>"}).join(", ")]].filter(function(r){return r[1]});
  return'<dl class="rd-brief"><dt class="rd-brief-h">Editorial brief</dt>'+rows.map(function(r){return"<div><dt>"+r[0]+"</dt><dd>"+r[1]+"</dd></div>"}).join("")+"</dl>";
}
// "Save quote to notes": select a passage of the article text, the button saves the story (if needed) and adds the
// quote to its note in Saved (localStorage, part of the backup)
function quoteBtn(){
  var b=$("rdQuote");
  if(!b){b=document.createElement("button");b.type="button";b.id="rdQuote";b.className="rd-quote";b.hidden=true;b.textContent="Save quote to notes";document.body.appendChild(b);
    b.addEventListener("mousedown",function(e){e.preventDefault()});
    b.addEventListener("click",function(){var q=b.getAttribute("data-q"),id=G.rdFor;if(!q||!id)return;if(!saved.some(function(s){return s.kind==="f"&&s.id===id}))toggleSave("f",id);var k="f:"+id,m=metaAll()[k]||{};metaPut(k,{note:((m.note||"")+(m.note?"\n\n":"")+"“"+q+"”").slice(0,2000),tags:m.tags||[],col:m.col||""});b.hidden=true;try{getSelection().removeAllRanges()}catch(e){}toast("Quote saved to the story’s notes in Saved.")})}
  return b;
}
document.addEventListener("selectionchange",function(){
  var b=quoteBtn(),sel=getSelection(),txt=sel&&!sel.isCollapsed?String(sel).replace(/\s+/g," ").trim():"";
  var body=$("rdBody"),inBody=!!(body&&sel&&sel.anchorNode&&body.contains(sel.anchorNode));
  if(!inBody||txt.length<20){b.hidden=true;return}
  var r=sel.getRangeAt(0).getBoundingClientRect();
  b.setAttribute("data-q",txt.slice(0,600));b.style.top=Math.max(8,window.scrollY+r.top-44)+"px";b.style.left=Math.max(8,Math.min(window.scrollX+r.left,window.scrollX+innerWidth-200))+"px";b.hidden=false;
});
function showFail(x,e){
  var el=$("rdBody");if(!el)return;var m=e&&e.message;
  var why=e&&e.why?e.why:!navigator.onLine?"You are offline, and this story was not saved for offline reading yet.":({"reader paused":"The text reader failed several times in a row, so it is paused for a few minutes; here is what the site knows about the story.","timed out":"The original page took too long to answer.",blocked:"This site blocks automated readers.",refused:"This site doesn’t let reader services fetch its pages.","no article":"No article text was found (it may be a video page, a gallery or behind a paywall).","not found":"The original page was not found.",busy:"The reader service is busy right now."}[m]||"The full text is not available here.");
  var shown=!!document.querySelector("#readBox .rd-desc");
  var u=safeUrl(x.u),img=safeUrl(x.i),foreign=langOfItem(x)!=="en";
  // Everything the site has about the story, at once: picture, the (translated) summary, the original and a translated view of it
  el.innerHTML=rdBadge(false)+'<div class="rd-card" role="status">'+(img&&x.m!=="v"&&x.m!=="a"?'<img class="rd-card-img" src="'+esc(img)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':"")+'<p class="rd-card-why"><b>Full text unavailable.</b> '+esc(why)+"</p>"+briefHTML(x)+(!shown&&tx(x)?'<p class="rd-card-x">'+esc(tx(x))+(x.xe?' <span class="mute">(summary machine-translated)</span>':"")+"</p>":"")+'<div class="rd-card-act">'+(u?'<a class="cta" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">Read on '+esc(x.s||host(u))+" ↗</a>":"")+(u&&foreign&&!x.gn?'<a class="ghost" href="https://translate.google.com/translate?sl=auto&amp;tl=en&amp;u='+encodeURIComponent(u)+'" target="_blank" rel="noopener noreferrer">Google Translate ↗</a>':"")+'<button type="button" class="ghost" data-rd="retry">Try again</button></div></div>';
}
// Translation: block by block (paragraphs, headings, list items), in batches of about 3,500 characters
function gtx(text){return tfetch(GTX,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"},body:"q="+encodeURIComponent(text)},RD_TIMEOUT).then(function(r){if(!r.ok)throw new Error("HTTP "+r.status);return r.json()}).then(function(j){return{t:(j[0]||[]).map(function(s){return(s&&s[0])||""}).join(""),l:String(j[2]||"")}})}
function rdBlocks(root){return Array.prototype.slice.call(root.querySelectorAll("p,h2,h3,h4,li,blockquote,figcaption,td,th,dt,dd")).filter(function(e){return!e.querySelector("p,li,blockquote,h2,h3,h4")&&e.textContent.trim()})}
function rdTranslate(x,r){
  var bar=$("rdTr");if(!bar)return;
  if(r.hen){rdShowTr(x,r);return}
  if(r.en===false){bar.innerHTML="";return}
  bar.innerHTML='<span class="spin" aria-hidden="true"></span>Translating to English…';
  var doc=new DOMParser().parseFromString("<!doctype html><body>"+r.h+"</body>","text/html"),blocks=rdBlocks(doc.body),texts=blocks.map(function(e){return e.textContent.replace(/\s+/g," ").trim()});
  var batches=[],cur=[],len=0,total=0;
  texts.forEach(function(t,i){if(total>40000)return;if(len+t.length>3500&&cur.length){batches.push(cur);cur=[];len=0}cur.push(i);len+=t.length+2;total+=t.length});
  if(cur.length)batches.push(cur);
  var out=texts.slice(),from="";
  batches.reduce(function(pr,b){return pr.then(function(){
    if(from==="en")return;
    return gtx(b.map(function(i){return texts[i]}).join("\n\n")).then(function(g){
      from=from||g.l;var parts=g.t.split(/\n\s*\n/);
      if(parts.length===b.length){b.forEach(function(i,k){out[i]=parts[k].trim()});return}
      return b.reduce(function(p2,i){return p2.then(function(){return gtx(texts[i]).then(function(g2){out[i]=g2.t.trim()})})},Promise.resolve());
    });
  })},Promise.resolve()).then(function(){
    if(from==="en"){r.en=false;bar.innerHTML="";return}
    blocks.forEach(function(e,i){if(out[i]&&out[i]!==texts[i])e.textContent=out[i]});
    r.hen=doc.body.innerHTML;r.from=from||langOfItem(x);rdCachePut(x.id,r);
    if(G.rdFor===x.id)rdShowTr(x,r);
  },function(){if(G.rdFor===x.id&&$("rdTr"))$("rdTr").textContent="Translation unavailable right now."});
}
function rdShowTr(x,r){
  var box=$("rdText"),bar=$("rdTr");if(!box||!bar)return;
  box.innerHTML=purify(G.rdShowOrig?r.h:r.hen);box.setAttribute("lang",G.rdShowOrig?langOfItem(x):"en");
  bar.innerHTML=(G.rdShowOrig?"Original ("+esc(LANG[r.from]||LANG[langOfItem(x)]||r.from||"")+")":"Translated from "+esc(LANG[r.from]||LANG[langOfItem(x)]||r.from||"another language")+" by Google Translate")+' · <button type="button" class="linkbtn" data-rd="orig">'+(G.rdShowOrig?"Show translation":"Show original")+"</button>";
}
// The last 25 stories read stay in this browser (re-checked by the sanitizer when read back)
// Articles read on this device are kept in IndexedDB (dopGazette/reader), newest 80 or about 8 MB, least recently
// opened dropped first, so they reopen at once and can be read offline in the installed app. Browsers without
// IndexedDB (or private windows that refuse it) fall back to a small localStorage cache.
var RD_MAX=80,RD_BYTES=8e6,rdDbP=null;
function rdDb(){
  if(rdDbP)return rdDbP;
  rdDbP=new Promise(function(res){
    try{var rq=indexedDB.open("dopGazette",1);rq.onupgradeneeded=function(){rq.result.createObjectStore("reader",{keyPath:"id"})};rq.onsuccess=function(){res(rq.result)};rq.onerror=rq.onblocked=function(){res(null)}}catch(e){res(null)}
  }).then(function(db){
    // Articles cached by the earlier localStorage version move over once
    if(db){var old=rdLsAll(),ks=Object.keys(old);if(ks.length){try{var tx=db.transaction("reader","readwrite"),st=tx.objectStore("reader");ks.forEach(function(k){var v=old[k];if(v&&v.h)st.put({id:k,h:v.h,hen:v.hen||"",from:v.from||"",en:v.en,via:v.via,t:v.t||Date.now(),n:String(v.h).length+String(v.hen||"").length})});localStorage.removeItem(RD_KEY)}catch(e){}}}
    return db;
  });
  return rdDbP;
}
function rdLsAll(){try{var c=JSON.parse(localStorage.getItem(RD_KEY)||"{}");return c&&typeof c==="object"?c:{}}catch(e){return{}}}
function rdLsPut(id,r){
  try{
    var c=rdLsAll();c[id]={h:r.h,hen:r.hen||"",from:r.from||"",en:r.en,via:r.via,t:Date.now()};
    var ks=Object.keys(c).sort(function(a,b){return(c[b].t||0)-(c[a].t||0)});ks.slice(25).forEach(function(k){delete c[k]});
    var s=JSON.stringify(c);if(s.length>2500000){ks.slice(8).forEach(function(k){delete c[k]});s=JSON.stringify(c)}
    localStorage.setItem(RD_KEY,s);
  }catch(e){}
}
function rdUnpack(e){return e&&e.h?{h:sanitize(e.h,location.href),hen:e.hen?sanitize(e.hen,location.href):"",from:e.from||"",en:e.en,via:e.via}:null}
// Promise of the cached article (or null); opening it marks it as recently used
function rdCacheGet(id){
  return rdDb().then(function(db){
    if(!db)return rdUnpack(rdLsAll()[id]);
    return new Promise(function(res){
      try{var st=db.transaction("reader","readwrite").objectStore("reader"),g=st.get(id);g.onsuccess=function(){var v=g.result;if(v){v.t=Date.now();try{st.put(v)}catch(e){}}res(rdUnpack(v))};g.onerror=function(){res(null)}}catch(e){res(null)}
    });
  }).catch(function(){return null});
}
function rdCachePut(id,r){
  rdDb().then(function(db){
    if(!db){rdLsPut(id,r);return}
    try{
      var st=db.transaction("reader","readwrite").objectStore("reader");
      st.put({id:id,h:r.h,hen:r.hen||"",from:r.from||"",en:r.en,via:r.via,t:Date.now(),n:String(r.h).length+String(r.hen||"").length});
      var all=st.getAll();all.onsuccess=function(){
        var L=(all.result||[]).sort(function(a,b){return b.t-a.t}),sum=0;
        L.forEach(function(v,i){sum+=v.n||0;if(i>=RD_MAX||sum>RD_BYTES)st.delete(v.id)});
      };
    }catch(e){rdLsPut(id,r)}
  }).catch(function(){});
}

export { jinaOpen, jinaMark, rdPref, rdApply, rdSet, rdTools, rdProgress, rdStep, briefHTML, RD_LIB, PURIFY_LIB, RD_KEY, JINA, RD_TIMEOUT, JINA_TIMEOUT, GTX, RD_REMOVE, NOT_WP, rdLib, rdMem, rdItem, rdHunt, od, ytId, vimeoId, appleEmbed, httpsUrl, langOfItem, frameHTML, mediaHTML, renderRead, idShard, huntStory, notFoundHTML, rdLede, loadText, tfetch, fetchText, anyOf, wpApi, decodeEnt, tryWp, loadReadability, tryJina, RD_TAG, RD_SKIP, RD_INLINE, absUrl, imgSrc, embedEl, rdWalk, RD_JUNK, rdTidy, PURIFY_TAGS, PURIFY_ATTR, PLAYER_SRC, purifyHooked, purify, sanitize, purifyLib, loadPurify, rdWords, showText, showFail, gtx, rdBlocks, rdTranslate, rdShowTr, RD_MAX, RD_BYTES, rdDbP, rdDb, rdLsAll, rdLsPut, rdUnpack, rdCacheGet, rdCachePut };
