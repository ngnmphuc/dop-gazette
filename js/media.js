// media.js: Videos (one live iframe at a time) and Podcasts with the persistent player.
// ES module, loaded by index.html without a build step.
import { $, inCat, ALL, PLAY_SVG, dayPromises, esc, feedAll, fhay, filmAll, findFeed, ft, host, isSaved, loaded, p2, plural, reduce, safeUrl, slug, timeShort, toast, tt, tx, ui } from "./state.js";
import { everyAll, filmPanel, isTech, loadDay, olderDayKeys, readHref } from "./feed.js";
import { appleEmbed, httpsUrl, rdItem, vimeoId, ytId } from "./reader.js";


/* ---------- reels: the gathered videos, one per screen ----------
   Only the video on screen has a player (YouTube or Vimeo, muted autoplay unless sound is on); the others
   show their thumbnail. Swipe or scroll, arrow keys or j/k, Esc closes. */
// Videos gathers every YouTube/Vimeo story: the cinematography stream and the film press together
var RL_FILTERS=[["all","All"],["interviews","Interviews"],["bts","BTS"],["masterclasses","Masterclass"],["analysis","Breakdowns"],["tech","New tech"],["news","News"],["watch","Watchlist"],["shorts","Shorts"]];
var SND_ON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>';
var SND_OFF='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="m17 9 5 6M22 9l-5 6"/></svg>';
var PAUSE_SVG='<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1h2.2v8H2zM5.8 1H8v8H5.8z"/></svg>';
var rl={open:false,sig:"",filter:"all",list:[],shown:0,cur:-1,io:null,sound:false,back:""};
function isVid(x){return x.m==="v"&&(!!ytId(x.u)||!!vimeoId(x.u))}
function isShort(x){return!!x.sh||/youtube\.com\/shorts\//.test(x.u||"")}
function rlMatch(x,f){return f==="all"?true:f==="shorts"?isShort(x):f==="watch"?!!(x.n&&x.n.length):f==="tech"?isTech(x):f==="news"?!!x.fz||inCat(x,"industry"):inCat(x,f)}
function thumbOf(x){var y=ytId(x.u);return safeUrl(x.i)||(y?"https://i.ytimg.com/vi/"+y+"/hqdefault.jpg":"")}
function renderReels(p){
  var first=!rl.open;
  rl.open=true;document.documentElement.classList.add("reels-on");
  if(first){var a=$("plAudio");if(a&&!a.paused){a.pause();toast("Podcast paused for Videos.")}}
  var all=everyAll().filter(isVid);
  if(p&&!rl.list.some(function(x){return x.id===p})&&all.some(function(x){return x.id===p}))rl.filter="all";
  $("rlChips").innerHTML=RL_FILTERS.map(function(f){var n=all.filter(function(x){return rlMatch(x,f[0])}).length;return n||f[0]===rl.filter?'<button type="button" class="rl-chip" data-rf="'+f[0]+'" aria-pressed="'+(rl.filter===f[0])+'">'+f[1]+" <span>"+n+"</span></button>":""}).join("");
  if(!first&&rl.sig===rl.filter+"|"+loaded)return;// a data refresh keeps the video that is playing
  rl.sig=rl.filter+"|"+loaded;
  rl.list=all.filter(function(x){return rlMatch(x,rl.filter)});
  rlSoundBtn();
  var feed=$("rlFeed");rlStop();if(rl.io)rl.io.disconnect();feed.innerHTML="";rl.shown=0;
  if(!rl.list.length){feed.innerHTML='<p class="rl-empty">'+(loaded?"No videos here yet.":"Loading videos…")+"</p>";return}
  var start=0;if(p){var k=rl.list.findIndex(function(x){return x.id===p});if(k>0)start=k}
  rlObserver();rlMore(Math.max(30,start+10));
  var hint=$("rlHint");hint.textContent=matchMedia("(hover:hover)").matches?"Scroll or press ↓ for the next video":"Swipe up for the next video";hint.hidden=false;
  var el=feed.querySelector('.reel[data-i="'+start+'"]');feed.scrollTop=el?el.offsetTop:0;
  try{feed.focus({preventScroll:true})}catch(e){}
}
function reelHTML(x,i){
  var th=thumbOf(x),t=ft(x),u=safeUrl(x.u),on=isSaved("f",x.id);
  var names=(x.n||[]).slice(0,3).map(function(n){return'<a href="#dop-'+slug(n)+'">'+esc(n)+"</a>"}).join(", ");
  return'<article class="reel" data-i="'+i+'" data-id="'+esc(x.id)+'">'+(th?'<img class="rl-bg" src="'+esc(th)+'" alt="" aria-hidden="true" loading="lazy" referrerpolicy="no-referrer">':"")+'<div class="rl-media '+(isShort(x)?"tall":"wide")+'">'+(th?'<img src="'+esc(th)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':"")+'<button type="button" class="rl-play" data-rgo="'+i+'" aria-label="Play this video">'+PLAY_SVG+'</button></div><div class="rl-info"><div class="rl-src">'+esc((x.s||x.d||"")+(t?" · "+timeShort(t):""))+'</div><h3><a href="'+readHref(x)+'">'+esc(tt(x))+"</a></h3>"+(names?'<div class="rl-names">'+names+"</div>":"")+'</div><div class="rl-acts"><button type="button" class="rl-sv" data-save="f:'+esc(x.id)+'" aria-pressed="'+on+'" aria-label="Save">'+(on?"★":"☆")+"</button>"+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" aria-label="Open on '+esc(host(u))+'">↗</a>':"")+"</div></article>";
}
function rlMore(n){
  var feed=$("rlFeed"),html="",end=Math.min(n,rl.list.length);
  for(var i=rl.shown;i<end;i++)html+=reelHTML(rl.list[i],i);
  if(!html)return;
  feed.insertAdjacentHTML("beforeend",html);
  feed.querySelectorAll(".reel:not([data-o])").forEach(function(el){el.setAttribute("data-o","1");if(rl.io)rl.io.observe(el)});
  rl.shown=end;
}
function rlObserver(){
  rl.io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting&&e.intersectionRatio>=.6)rlActivate(+e.target.getAttribute("data-i"))})},{root:$("rlFeed"),threshold:[.6]});
}
function reelFrame(x){
  var y=ytId(x.u),v=y?null:vimeoId(x.u),m=rl.sound?0:1,src;
  if(y)src="https://www.youtube-nocookie.com/embed/"+y+"?autoplay=1&mute="+m+"&playsinline=1&rel=0&modestbranding=1&enablejsapi=1&loop=1&playlist="+y+"&origin="+encodeURIComponent(location.origin);
  else src="https://player.vimeo.com/video/"+v.id+"?autoplay=1&muted="+m+"&loop=1&playsinline=1&dnt=1&title=0&byline=0&portrait=0"+(v.h?"&h="+v.h:"");
  return'<iframe class="rl-frame" src="'+esc(src)+'" title="'+esc(tt(x))+'" allow="autoplay; encrypted-media; picture-in-picture; fullscreen; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
}
function rlActivate(i){
  if(i===rl.cur||!rl.open)return;
  rlStop();
  var x=rl.list[i];if(!x)return;
  if(rl.cur>-2&&i>0)$("rlHint").hidden=true;
  rl.cur=i;
  rlWindow(i);
  if(i>=rl.shown-6)rlMore(rl.shown+30);
  if(i>=rl.list.length-4)rlExtend();
  var box=$("rlFeed").querySelector('.reel[data-i="'+i+'"] .rl-media');
  if(box&&!$("rlFeed").querySelector(".rl-frame"))box.insertAdjacentHTML("beforeend",reelFrame(x));
  try{history.replaceState(null,"","#videos-"+encodeURIComponent(x.id))}catch(e){}
}
// Virtual mounting: only the reel on screen has a player (one iframe at a time, rlStop removes the last one), and
// only the reels within 3 of it keep their pictures loaded; farther ones drop them so long sessions stay light.
function rlWindow(i){
  $("rlFeed").querySelectorAll(".reel").forEach(function(el){
    var near=Math.abs(+el.getAttribute("data-i")-i)<=3;
    el.querySelectorAll("img").forEach(function(im){
      if(near&&im.dataset.src){im.src=im.dataset.src;delete im.dataset.src}
      else if(!near&&im.getAttribute("src")){im.dataset.src=im.getAttribute("src");im.removeAttribute("src")}
    });
  });
}
function rlExtend(){
  var older=olderDayKeys();if(!older.length||rl.loading)return;
  rl.loading=true;
  loadDay(older[0]).then(function(){
    rl.loading=false;if(!rl.open)return;
    var have=new Set(rl.list.map(function(x){return x.id}));
    rl.list=rl.list.concat(feedAll().filter(function(x){return isVid(x)&&rlMatch(x,rl.filter)&&!have.has(x.id)}));
    rlMore(rl.shown+30);
  },function(){rl.loading=false});
}
// Removes every player (there should be one): the src is blanked first so iOS Safari stops the video and frees its
// memory at once, then the element leaves the DOM
function rlStop(){$("rlFeed").querySelectorAll(".rl-frame").forEach(function(f){try{f.src="about:blank"}catch(e){}f.remove()});rl.cur=-1}
function rlClose(){location.hash=rl.back||"home"}
function rlLeave(){
  if(!rl.open)return;
  rl.open=false;rl.sig="";rlStop();if(rl.io){rl.io.disconnect();rl.io=null}
  $("rlFeed").innerHTML="";$("rlHint").hidden=true;document.documentElement.classList.remove("reels-on");
}
function rlGo(d){
  var feed=$("rlFeed"),i=Math.max(0,Math.min(rl.list.length-1,(rl.cur<0?0:rl.cur)+d));
  if(i>=rl.shown)rlMore(i+20);
  var el=feed.querySelector('.reel[data-i="'+i+'"]');
  if(el)feed.scrollTo({top:el.offsetTop,behavior:reduce?"auto":"smooth"});
}
function rlSoundBtn(){var b=$("rlSound");b.setAttribute("aria-pressed",String(rl.sound));b.innerHTML=(rl.sound?SND_ON:SND_OFF)+"<span>"+(rl.sound?"Sound on":"Sound off")+"</span>"}
function rlSetSound(on){
  rl.sound=on;try{localStorage.setItem("dopGazette.reelSound",on?"1":"0")}catch(e){}
  rlSoundBtn();
  var f=$("rlFeed").querySelector(".rl-frame");if(!f||!f.contentWindow)return;
  var yt=/youtube/.test(f.src),msgs=yt?[{event:"command",func:on?"unMute":"mute",args:[]}].concat(on?[{event:"command",func:"setVolume",args:[100]},{event:"command",func:"playVideo",args:[]}]:[]):[{method:"setVolume",value:on?1:0},{method:"setMuted",value:!on}];
  msgs.forEach(function(m){try{f.contentWindow.postMessage(JSON.stringify(m),"*")}catch(e){}});
}

/* ---------- podcasts and the player ----------
   One audio element for the whole site: it keeps playing while you move between tabs, remembers the
   position of each episode in this browser and shows on the phone's lock screen (Media Session). */
var POS_KEY="dopGazette.pos.v1",PL_KEY="dopGazette.player.v1",RATES=[1,1.25,1.5,2,.75];
var pl={x:null,seekTo:0,saved:0,rate:1};
function posAll(){try{var v=JSON.parse(localStorage.getItem(POS_KEY)||"{}");return v&&typeof v==="object"?v:{}}catch(e){return{}}}
function posGet(id){return posAll()[id]||null}
function posPut(id,t,d,done){
  try{
    var a=posAll();a[id]={t:Math.round(t||0),d:Math.round(d||0),done:done?1:0,at:Date.now()};
    var ks=Object.keys(a);if(ks.length>400)ks.sort(function(x,y){return a[x].at-a[y].at}).slice(0,ks.length-400).forEach(function(k){delete a[k]});
    localStorage.setItem(POS_KEY,JSON.stringify(a));
  }catch(e){}
}
function fmtT(s){s=Math.max(0,Math.floor(s||0));var h=Math.floor(s/3600),m=Math.floor(s%3600/60);return(h?h+":"+p2(m):m)+":"+p2(s%60)}
function canPlay(x){return!!(x&&httpsUrl(x.au))}
function isPod(x){return x.m==="a"||x.k==="Podcast"}
function epById(id){return findFeed(id)||(pl.x&&pl.x.id===id?pl.x:null)||(rdItem&&rdItem.id===id?rdItem:null)}
function plSnap(x){return{id:x.id,t:x.t,te:x.te,tr:x.tr,s:x.s,i:x.i,au:x.au,du:x.du,u:x.u,k:x.k,m:x.m,l:x.l,at:x.at,p:x.p,n:x.n}}
function plStore(){try{if(pl.x)localStorage.setItem(PL_KEY,JSON.stringify(plSnap(pl.x)));else localStorage.removeItem(PL_KEY)}catch(e){}}
function plShow(x){
  // Cover art only when the episode has one: no empty src, no needless request
  var art=$("plArt"),ai=safeUrl(x.i);if(ai){if(!art){art=document.createElement("img");art.className="pl-art";art.id="plArt";art.alt="";art.referrerPolicy="no-referrer";$("player").prepend(art)}art.src=ai}else if(art)art.remove();$("plTitle").textContent=tt(x);$("plTitle").href=readHref(x);$("plShow").textContent=x.s||"Podcast";
  $("player").hidden=false;document.body.classList.add("has-player");
}
function playEp(x,auto){
  var a=$("plAudio");if(!canPlay(x))return;
  if(pl.x&&pl.x.id===x.id&&a.getAttribute("src")){if(a.paused)a.play().catch(plErr);else a.pause();return}
  plSavePos();
  pl.x=x;a.src=httpsUrl(x.au);a.playbackRate=pl.rate;
  var p=posGet(x.id);pl.seekTo=p&&!p.done&&p.t>15?p.t:0;
  plShow(x);plStore();plMedia();plTimes();
  if(auto!==false)a.play().catch(plErr);
  plSync();
}
function plErr(e){if(e&&(e.name==="NotAllowedError"||e.name==="AbortError"))return;toast("This episode could not be played here. Open the story to listen on the source.")}
function plSavePos(){var a=$("plAudio");if(pl.x&&a.getAttribute("src")&&a.currentTime>0)posPut(pl.x.id,a.currentTime,a.duration||0,a.duration&&a.currentTime>a.duration-30)}
function plTimes(){var a=$("plAudio"),d=a.duration||0,t=a.currentTime||0;$("plCur").textContent=fmtT(t);$("plDur").textContent=d?fmtT(d):(pl.x&&pl.x.du)||"0:00";if(!pl.drag)$("plRange").value=d?Math.round(t/d*1000):0}
function plSync(){
  var a=$("plAudio"),id=pl.x&&pl.x.id,on=!!id&&!a.paused;
  var b=$("plPlay");b.innerHTML=on?PAUSE_SVG:PLAY_SVG;b.setAttribute("aria-label",on?"Pause":"Play");b.classList.toggle("paused",!on);
  document.querySelectorAll("[data-play]").forEach(function(el){var me=on&&el.getAttribute("data-play")===id;el.setAttribute("aria-pressed",String(me));if(el.classList.contains("pod-play"))el.innerHTML=(me?PAUSE_SVG+" Pause":PLAY_SVG+" Play episode");else{el.innerHTML=me?PAUSE_SVG:PLAY_SVG;el.setAttribute("aria-label",me?"Pause":"Play")}});
  if("mediaSession" in navigator)try{navigator.mediaSession.playbackState=on?"playing":"paused"}catch(e){}
}
function plSkip(s){var a=$("plAudio");if(!a.getAttribute("src"))return;a.currentTime=Math.max(0,Math.min((a.duration||1e9)-1,a.currentTime+s));plTimes()}
function plMedia(){
  if(!("mediaSession" in navigator)||!pl.x||typeof MediaMetadata==="undefined")return;
  try{
    var img=safeUrl(pl.x.i);
    navigator.mediaSession.metadata=new MediaMetadata({title:tt(pl.x),artist:pl.x.s||"Podcast",album:"The DoP Gazette",artwork:img?[{src:img,sizes:"512x512"}]:[]});
    [["play",function(){$("plAudio").play().catch(plErr)}],["pause",function(){$("plAudio").pause()}],["seekbackward",function(){plSkip(-15)}],["seekforward",function(){plSkip(30)}],["seekto",function(d){if(d&&d.seekTime!=null){$("plAudio").currentTime=d.seekTime;plTimes()}}]].forEach(function(h){try{navigator.mediaSession.setActionHandler(h[0],h[1])}catch(e){}});
  }catch(e){}
}
function plClose(){var a=$("plAudio");plSavePos();a.pause();a.removeAttribute("src");try{a.load()}catch(e){}pl.x=null;plStore();$("player").hidden=true;document.body.classList.remove("has-player");plSync()}
function plRestore(){
  var x=null;try{x=JSON.parse(localStorage.getItem(PL_KEY)||"null")}catch(e){}
  if(!x||!canPlay(x))return;
  pl.x=x;var a=$("plAudio");a.preload="none";a.src=httpsUrl(x.au);
  var p=posGet(x.id);pl.seekTo=p&&!p.done?p.t:0;
  plShow(x);plMedia();$("plCur").textContent=fmtT(pl.seekTo);$("plDur").textContent=p&&p.d?fmtT(p.d):x.du||"";if(p&&p.d)$("plRange").value=Math.round(pl.seekTo/p.d*1000);
  plSync();
}
function epHTML(x){
  var p=posGet(x.id),done=!!(p&&p.done),pct=p&&p.d&&!done?Math.min(100,Math.round(p.t/p.d*100)):0,t=ft(x),img=safeUrl(x.i),u=safeUrl(x.u),play=canPlay(x),on=play&&pl.x&&pl.x.id===x.id&&!$("plAudio").paused;
  var inStory=!play&&(!!appleEmbed(x.u)||!!ytId(x.u));
  var act=play?'<button type="button" class="ep-play" data-play="'+esc(x.id)+'" aria-pressed="'+on+'" aria-label="'+(on?"Pause":"Play")+'">'+(on?PAUSE_SVG:PLAY_SVG)+"</button>":inStory?'<a class="ep-ext" href="'+readHref(x)+'">Listen in the story</a>':u?'<a class="ep-ext" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" title="'+esc("Listen on "+(host(u)||"the source"))+'">Listen ↗<small>'+esc(host(u))+"</small></a>":"";
  return'<article class="ep'+(done?" done":"")+'">'+(img?'<img class="ep-art" src="'+esc(img)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'<span class="ep-art" aria-hidden="true"></span>')+'<div class="ep-main"><div class="ep-show">'+esc(x.s||"Podcast")+(t?" · "+esc(timeShort(t)):"")+(x.du?" · "+esc(x.du):"")+(done?" · Played":pct?" · "+pct+"% heard":"")+'</div><h3><a href="'+readHref(x)+'">'+esc(tt(x))+"</a></h3>"+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+(pct?'<div class="ep-bar" aria-hidden="true"><i style="width:'+pct+'%"></i></div>':"")+"</div>"+act+"</article>";
}
function renderPods(){
  var all=feedAll().filter(isPod),cnt={};
  all.forEach(function(x){var k=x.s||"Podcast";cnt[k]=(cnt[k]||0)+1});
  var shows=Object.keys(cnt).sort(function(a,b){return cnt[b]-cnt[a]||a.localeCompare(b,"en")}).slice(0,14);
  if(ui.pf!==ALL&&!cnt[ui.pf])ui.pf=ALL;
  $("podChips").innerHTML=[ALL].concat(shows).map(function(k){return'<button type="button" class="chip" data-pf="'+esc(k)+'" aria-pressed="'+(k===ui.pf)+'">'+esc(k)+'<span class="n">'+(k===ALL?all.length:cnt[k])+"</span></button>"}).join("");
  var list=all.filter(function(x){return(ui.pf===ALL||(x.s||"Podcast")===ui.pf)&&(!ui.pq||fhay(x).indexOf(ui.pq)>-1)});
  var pos=posAll(),plain=ui.pf===ALL&&!ui.pq;
  var resume=plain?all.filter(function(x){var q=pos[x.id];return q&&!q.done&&q.t>30&&canPlay(x)}).sort(function(a,b){return pos[b.id].at-pos[a.id].at}).slice(0,4):[];
  $("podResume").innerHTML=resume.length?'<h2 class="box-h mt"><span>Continue listening</span></h2>'+resume.map(epHTML).join(""):"";
  $("podSub").textContent=loaded?plural(list.length,"episode","episodes")+" · "+all.filter(canPlay).length+" play here":"";
  var fpod=plain?filmPanel("podcasts",5,true):"",eps=list.slice(0,ui.plim).map(epHTML);
  if(fpod)eps.splice(Math.min(6,eps.length),0,fpod);
  $("podList").innerHTML=list.length?(resume.length?'<h2 class="box-h mt"><span>Latest episodes</span></h2>':"")+eps.join(""):'<p class="empty">'+(loaded?"No episodes in the days loaded.":"Loading episodes…")+"</p>"+fpod;
  var more=$("podMore"),older=olderDayKeys();
  if(list.length>ui.plim){more.hidden=false;more.disabled=false;more.textContent="Show more"}
  else if(older.length){more.hidden=false;more.disabled=!!dayPromises[older[0]];more.textContent=more.disabled?"Loading…":"Load older episodes"}
  else more.hidden=true;
}

export { RL_FILTERS, SND_ON, SND_OFF, PAUSE_SVG, rl, isVid, isShort, rlMatch, thumbOf, renderReels, reelHTML, rlMore, rlObserver, reelFrame, rlActivate, rlWindow, rlExtend, rlStop, rlClose, rlLeave, rlGo, rlSoundBtn, rlSetSound, POS_KEY, PL_KEY, RATES, pl, posAll, posGet, posPut, fmtT, canPlay, isPod, epById, plSnap, plStore, plShow, playEp, plErr, plSavePos, plTimes, plSync, plSkip, plMedia, plClose, plRestore, epHTML, renderPods };
