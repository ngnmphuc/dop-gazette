// media.js: Videos (one live iframe at a time) and Podcasts with the persistent player.
// ES module, loaded by index.html without a build step.
import { $, inCat, ALL, D, PLAY_SVG, dayPromises, esc, feedAll, fhay, filmAll, findFeed, ft, host, loaded, p2, plural, reduce, safeUrl, slug, timeShort, toast, tt, tx, ui, offTopic, norm } from "./state.js";
import { everyAll, genPic, groupSeries, isCraft, isTech, loadDay, olderDayKeys, readHref, seriesOf } from "./feed.js";
import { dedupeStories } from "./dedupe.js";
import { appleEmbed, httpsUrl, rdItem, vimeoId, ytId } from "./reader.js";


/* ---------- Videos: a 16:9 cinema grid with a theater player ----------
   Every gathered YouTube/Vimeo story (cinematography stream and film press). Grid shows thumbnails only; a click
   opens Theater: one player (the only iframe on the page), the title and links, previous/next, and the rest of the
   list below as the playlist. #videos-<id> opens Theater on that video. Keys in Theater: j/k or ←/→, Esc back to Grid. */
var RL_FILTERS=[["all","All"],["talks","Interviews & Talks"],["light","Lighting & Gaffing"],["camera","Camera & Lenses"],["color","Color & Post"],["fest","Festivals & Roundtables"],["shorts","Shorts"]];
var PAUSE_SVG='<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1h2.2v8H2zM5.8 1H8v8H5.8z"/></svg>';
var RL_PAGE=24;
var rl={open:false,sig:"",filter:"all",ser:"",mode:"grid",list:[],shown:0,cur:-1,loading:false};
function isVid(x){return x.m==="v"&&(!!ytId(x.u)||!!vimeoId(x.u))}
function isShort(x){return!!x.sh||/youtube\.com\/shorts\//.test(x.u||"")}
function hasTg(x,a){return(x.tg||[]).some(function(t){return a.indexOf(t)>=0})||(x.rt||[]).some(function(t){return a.indexOf(t)>=0})}
var RX={
  talks:/\b(interview|in conversation|conversation with|talks?\b|q ?& ?a|podcast|panel|masterclass|lecture|keynote|seminar|discuss(es|ion)?|on (shooting|lensing|filming))/i,
  light:/\b(light(ing|s)?|gaff(er|ing)|lamp|led|aputure|nanlite|godox|kino ?flo|arri sky|skypanel|hmi|tungsten|softbox|diffusion)\b/i,
  camera:/\b(camera|lens(es)?|anamorphic|prime|zoom|alexa|arri|venice|red (v-raptor|komodo)|sony fx|blackmagic|ursa|cooke|zeiss|panavision|leitz|atlas|sensor|35 ?mm|16 ?mm|65 ?mm|imax|film stock|kodak)\b/i,
  color:/\b(colou?r(ist|ing| grade| grading)?|grad(e|ing)|davinci|resolve|baselight|lut|post[- ]production|editing|editor|vfx|visual effects|dailies|hdr)\b/i,
  fest:/\b(festival|cannes|sundance|berlinale|venice|tiff|toronto|telluride|camerimage|tribeca|sxsw|locarno|rotterdam|roundtable|awards?|oscars?|bafta|asc awards|nominee|premiere)\b/i
};
function rlMatch(x,f){
  if(f==="shorts")return isShort(x);
  if(isShort(x))return false;// Shorts are vertical: they have their own chip
  if(f==="all")return true;
  var t=(x.t||"")+" "+(x.te||"");
  if(f==="talks")return inCat(x,"interviews")||inCat(x,"masterclasses")||RX.talks.test(t);
  if(f==="light")return hasTg(x,["light","lighting"])||RX.light.test(t);
  if(f==="camera")return hasTg(x,["cam","lens","film","camera","film-stock","digital-format"])||RX.camera.test(t);
  if(f==="color")return hasTg(x,["color","post","workflow"])||isCraft(x)||RX.color.test(t);
  if(f==="fest")return RX.fest.test(t);
  return true;
}
function thumbOf(x){var y=ytId(x.u);return safeUrl(x.i)||(y?"https://i.ytimg.com/vi/"+y+"/hqdefault.jpg":"")}
function rlSrc(x){var t=ft(x);return(x.s||x.d||"")+(t?" · "+timeShort(t):"")}
// Every video of the page: off-topic stories (film music, celebrity features…) stay out; a video that is the filmed
// version of a podcast episode on Podcasts lives there only
function rlAll(){
  var podT=new Set(everyAll().filter(function(x){return isPod(x)&&!isVid(x)}).map(epKey));
  return dedupeStories(everyAll().filter(function(x){return isVid(x)&&!offTopic(x)&&!podT.has(epKey(x))}),D.dupMap,D.dupGroups);
}
// The grid: one tile per video series (groupSeries: its newest video, "N videos" lists them all); rl.ser = one series
function rlBuild(all){
  if(rl.ser){var S=all.filter(function(x){var s=seriesOf(x);return!!s&&s.key===rl.ser});if(S.length>1)return S;rl.ser=""}
  return groupSeries(all.filter(function(x){return rlMatch(x,rl.filter)}));
}
function rlCount(L){return L.reduce(function(a,x){return a+1+(x._ser?x._ser.items.length:0)},0)}
function renderReels(p){
  rl.open=true;
  var all=rlAll();
  if(p&&all.some(function(x){return x.id===p})&&!rl.list.some(function(x){return x.id===p})){var px=all.find(function(x){return x.id===p});rl.filter=isShort(px)?"shorts":"all";rl.ser="";
    // a video folded into its series tile: open the series
    var ps=seriesOf(px);if(ps&&!rlBuild(all).some(function(x){return x.id===p}))rl.ser=ps.key}
  var serLabel="";if(rl.ser){var sx=groupSeries(all).find(function(x){return x._ser&&x._ser.key===rl.ser});serLabel=sx?sx._ser.label:""}
  $("rlChips").innerHTML=(rl.ser?'<button type="button" class="pill ser-on" data-vser="" aria-pressed="true" aria-label="Series: '+esc(serLabel)+'. Show all videos">Series · '+esc(serLabel)+' <span aria-hidden="true">✕</span></button>':"")+RL_FILTERS.map(function(f){var n=all.filter(function(x){return rlMatch(x,f[0])}).length;return n||f[0]===rl.filter?'<button type="button" class="pill" data-rf="'+f[0]+'" aria-pressed="'+(!rl.ser&&rl.filter===f[0])+'">'+esc(f[1])+' <span class="n">'+n+"</span></button>":""}).join("");
  var sig=rl.filter+"|"+rl.ser+"|"+loaded;
  if(rl.sig!==sig){rl.sig=sig;rl.list=rlBuild(all);rl.shown=0;$("rlFeed").innerHTML=""}
  $("rlSub").textContent=rl.list.length?plural(rlCount(rl.list),"video"):"";
  if(p){var k=rl.list.findIndex(function(x){return x.id===p});if(k>=0){rl.mode="theater";rl.cur=k}}
  if(rl.mode==="theater"&&rl.cur<0&&rl.list.length)rl.cur=0;
  rlModeBtns();
  if(!rl.list.length){rlStop();$("rlStage").hidden=true;$("rlFeed").innerHTML='<p class="empty">'+(loaded?"No videos here yet.":"Loading videos…")+"</p>";$("rlMore").hidden=true;return}
  if(!rl.shown)rlMore(Math.max(RL_PAGE,rl.cur+1));
  if(rl.mode==="theater")rlStage(false);else{rlStop();$("rlStage").hidden=true}
  rlMark();
}
function reelHTML(x,i){
  var th=thumbOf(x),u=safeUrl(x.u),S=x._ser&&x._ser.items.length?x._ser:null;
  var names=(x.n||[]).slice(0,2).map(function(n){return'<a href="#dop-'+slug(n)+'">'+esc(n)+"</a>"}).join(", ");
  return'<article class="vcard" data-i="'+i+'" data-id="'+esc(x.id)+'"><button type="button" class="vthumb" data-rgo="'+i+'" data-gen="'+esc(genPic(x))+'" aria-label="Play: '+esc(tt(x))+'">'+(th?'<img src="'+esc(th)+'" alt="" loading="lazy" decoding="async" width="480" height="270" referrerpolicy="no-referrer">':"")+(isShort(x)&&!S?'<span class="vtag">Short</span>':"")+(S?'<span class="vtag vser-n">'+esc(plural(S.items.length+1,"video"))+"</span>":"")+'<span class="vplay">'+PLAY_SVG+'</span></button><div class="vbody"><div class="vsrc">'+esc(rlSrc(x))+'</div><h3><a href="'+readHref(x)+'">'+esc(tt(x))+"</a></h3>"+(names?'<div class="vnames">'+names+"</div>":"")+(S?'<button type="button" class="vser" data-vser="'+esc(S.key)+'">Series · '+esc(S.label)+" · all "+esc(String(S.items.length+1))+" ›</button>":"")+'<div class="vacts">'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(host(u))+" ↗</a>":"")+"</div></div></article>";
}
function rlMore(n){
  var feed=$("rlFeed"),html="",end=Math.min(n,rl.list.length);
  for(var i=rl.shown;i<end;i++)html+=reelHTML(rl.list[i],i);
  if(html)feed.insertAdjacentHTML("beforeend",html);
  rl.shown=Math.max(rl.shown,end);
  var b=$("rlMore");b.hidden=rl.shown>=rl.list.length&&!olderDayKeys().length;b.disabled=false;b.textContent="Show more";
}
function reelFrame(x){
  var y=ytId(x.u),v=y?null:vimeoId(x.u),src;
  if(y)src="https://www.youtube-nocookie.com/embed/"+y+"?autoplay=1&playsinline=1&rel=0&modestbranding=1";
  else src="https://player.vimeo.com/video/"+v.id+"?autoplay=1&playsinline=1&dnt=1&title=0&byline=0&portrait=0"+(v.h?"&h="+v.h:"");
  return'<iframe class="rl-frame" src="'+esc(src)+'" title="'+esc(tt(x))+'" allow="autoplay; encrypted-media; picture-in-picture; fullscreen; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
}
// Theater: the chosen video above the list. play=true starts it (a click); otherwise it shows the still with a play button.
function rlStage(play){
  var x=rl.list[rl.cur],st=$("rlStage");if(!x){st.hidden=true;return}
  var th=thumbOf(x),u=safeUrl(x.u),names=(x.n||[]).map(function(n){return'<a href="#dop-'+slug(n)+'">'+esc(n)+"</a>"}).join(", ");
  if(st.getAttribute("data-id")!==x.id||play){
    rlStop();
    st.setAttribute("data-id",x.id);
    st.innerHTML='<div class="vscreen" data-gen="'+esc(genPic(x))+'">'+(play?reelFrame(x):(th?'<img src="'+esc(th)+'" alt="" width="1280" height="720" referrerpolicy="no-referrer">':"")+'<button type="button" class="vplay big" data-rplay="1" aria-label="Play: '+esc(tt(x))+'">'+PLAY_SVG+"</button>")+'</div><div class="vinfo"><div class="vsrc">'+esc(rlSrc(x))+'</div><h2><a href="'+readHref(x)+'">'+esc(tt(x))+"</a></h2>"+(names?'<div class="vnames">'+names+"</div>":"")+(x._ser&&x._ser.items.length?'<button type="button" class="vser" data-vser="'+esc(x._ser.key)+'">Series · '+esc(x._ser.label)+" · all "+esc(String(x._ser.items.length+1))+" ›</button>":"")+'<div class="vacts"><button type="button" data-rstep="-1"'+(rl.cur<=0?" disabled":"")+'>← Previous</button><button type="button" data-rstep="1"'+(rl.cur>=rl.list.length-1&&!olderDayKeys().length?" disabled":"")+'>Next →</button>'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">Open on '+esc(host(u))+" ↗</a>":"")+"</div></div>";
  }
  st.hidden=false;
  try{history.replaceState(null,"","#videos-"+encodeURIComponent(x.id))}catch(e){}
  rlMark();
}
function rlMark(){$("rlFeed").querySelectorAll(".vcard").forEach(function(el){var on=rl.mode==="theater"&&+el.getAttribute("data-i")===rl.cur;el.classList.toggle("on",on);if(on)el.setAttribute("aria-current","true");else el.removeAttribute("aria-current")})}
function rlModeBtns(){
  $("v-reels").classList.toggle("theater",rl.mode==="theater");
  $("rlGrid").setAttribute("aria-pressed",String(rl.mode==="grid"));$("rlTheater").setAttribute("aria-pressed",String(rl.mode==="theater"));
}
function rlPlay(i){
  if(!rl.list[i])return;
  rl.mode="theater";rl.cur=i;rlModeBtns();
  if(i>=rl.shown-2)rlMore(rl.shown+RL_PAGE);
  rlStage(true);
  var st=$("rlStage");try{st.scrollIntoView({block:"start",behavior:reduce?"auto":"smooth"})}catch(e){}
}
function rlSetMode(m){
  rl.mode=m;rlModeBtns();
  if(m==="grid"){rlStop();$("rlStage").hidden=true;$("rlStage").removeAttribute("data-id");try{history.replaceState(null,"","#videos")}catch(e){}rlMark()}
  else{if(rl.cur<0)rl.cur=0;rlStage(false)}
}
function rlExtend(){
  var older=olderDayKeys();if(!older.length||rl.loading)return Promise.resolve();
  rl.loading=true;var b=$("rlMore");b.disabled=true;b.textContent="Loading…";
  return loadDay(older[0]).then(function(){
    rl.loading=false;if(!rl.open)return;
    // An older day can add episodes to a series tile already on screen (or make a new series): the tiles shown are
    // kept when they are unchanged, else the grid is drawn again; the video playing stays the current one
    var key=function(x){return x.id+":"+(x._ser?x._ser.items.length:0)};
    var curId=rl.list[rl.cur]?rl.list[rl.cur].id:"",before=rl.list.slice(0,rl.shown).map(key).join(),n=rl.shown;
    rl.list=rlBuild(rlAll());
    if(curId){var k=rl.list.findIndex(function(x){return x.id===curId||(x._ser&&x._ser.items.some(function(y){return y.id===curId}))});if(k>=0)rl.cur=k}
    if(rl.list.slice(0,n).map(key).join()!==before){rl.shown=0;$("rlFeed").innerHTML=""}
    rlMore(n+RL_PAGE);rlMark();
    $("rlSub").textContent=rl.list.length?plural(rlCount(rl.list),"video"):"";
  },function(){rl.loading=false;rlMore(rl.shown)});
}
function rlShowMore(){if(rl.shown<rl.list.length)rlMore(rl.shown+RL_PAGE);else rlExtend()}
// Removes the player: src blanked first so iOS Safari stops the video and frees its memory at once
function rlStop(){document.querySelectorAll("#rlStage .rl-frame").forEach(function(f){try{f.src="about:blank"}catch(e){}f.remove()})}
function rlClose(){rlSetMode("grid")}
function rlLeave(){
  if(!rl.open)return;
  rl.open=false;rlStop();var st=$("rlStage");st.hidden=true;st.removeAttribute("data-id");st.innerHTML="";
}
function rlGo(d){
  var i=rl.cur+d;
  if(i<0)return;
  if(i>=rl.list.length){rlExtend().then(function(){if(rl.list[i])rlPlay(i)});return}
  rlPlay(i);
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
    var a=posAll();a[id]={t:Math.round(t||0),d:Math.round(d||0),r:pl.rate||1,done:done?1:0,at:Date.now()};
    var ks=Object.keys(a);if(ks.length>400)ks.sort(function(x,y){return a[x].at-a[y].at}).slice(0,ks.length-400).forEach(function(k){delete a[k]});
    localStorage.setItem(POS_KEY,JSON.stringify(a));
  }catch(e){}
}
function fmtT(s){s=Math.max(0,Math.floor(s||0));var h=Math.floor(s/3600),m=Math.floor(s%3600/60);return(h?h+":"+p2(m):m)+":"+p2(s%60)}
function canPlay(x){return!!(x&&httpsUrl(x.au))}
// Episode title without the show suffix ("… | Filmmaker Toolkit Podcast"), to match a video with its podcast episode
function epKey(x){return norm(String(x.te||x.t||"").split(/\s[|–—]\s/)[0]).replace(/\s+/g," ").trim()}
// Audio, or an episode the source labels a podcast; never a film-press article that only mentions one (a TV recap,
// "… comments made on podcast"): those have no audio to play here
// An episode is a podcast in whatever form it came: audio, the show's video, or its page ("The Cinematography Podcast")
var POD_SHOW=/\bpodcast\b|\bteam deakins\b|\bgo creative show\b|\bthe kodakery\b/i;
function isPod(x){return x.m==="a"||(x.k==="Podcast"&&!(x.fz&&x.m==="t"))||(!isShort(x)&&POD_SHOW.test(String(x.s||""))&&!/\b(?:trailer|teaser|promo)\b/i.test(tt(x)))}
// The same episode as audio and as video has one key
function podKey(x){return norm(tt(x)).replace(/[^\p{L}\p{N}]+/gu," ").trim().slice(0,60)}
function epById(id){return findFeed(id)||(pl.x&&pl.x.id===id?pl.x:null)||(rdItem&&rdItem.id===id?rdItem:null)}
function plSnap(x){return{id:x.id,t:x.t,te:x.te,tr:x.tr,s:x.s,i:x.i,au:x.au,du:x.du,u:x.u,k:x.k,m:x.m,l:x.l,at:x.at,p:x.p,n:x.n}}
function plStore(){try{if(pl.x)localStorage.setItem(PL_KEY,JSON.stringify(plSnap(pl.x)));else localStorage.removeItem(PL_KEY)}catch(e){}}
function plShow(x){
  // Cover art only when the episode has one: no empty src, no needless request
  var art=$("plArt"),ai=safeUrl(x.i);if(ai){if(!art){art=document.createElement("img");art.className="pl-art";art.id="plArt";art.alt="";art.referrerPolicy="no-referrer";$("player").prepend(art)}art.src=ai}else if(art)art.remove();$("plTitle").textContent=tt(x);$("plTitle").href=readHref(x);$("plShow").textContent=x.s||"Podcast";
  // Fallback: the episode's own page (Apple Podcasts, the show's site), shown when the audio cannot play here
  var su=safeUrl(x.u);$("plSrc").hidden=true;if(su&&su!==x.au)$("plSrc").href=su;else $("plSrc").removeAttribute("href");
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
function plErr(e){if(e&&(e.name==="NotAllowedError"||e.name==="AbortError"))return;var s=$("plSrc");if(s&&s.getAttribute("href"))s.hidden=false;toast("This episode could not be played here. "+(s&&s.getAttribute("href")?"Use “Listen on the source” in the player.":"Open the story to listen on the source."))}
function plSavePos(){var a=$("plAudio");if(pl.x&&a.getAttribute("src")&&a.currentTime>0)posPut(pl.x.id,a.currentTime,a.duration||0,a.duration&&a.currentTime>a.duration-30)}
function plTimes(){var a=$("plAudio"),d=a.duration||0,t=a.currentTime||0;$("plCur").textContent=fmtT(t);$("plDur").textContent=d?fmtT(d):(pl.x&&pl.x.du)||"0:00";$("plRange").setAttribute("aria-valuetext",fmtT(t)+(d?" of "+fmtT(d):""));if(!pl.drag)$("plRange").value=d?Math.round(t/d*1000):0}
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
  var act=play?'<button type="button" class="ep-play" data-play="'+esc(x.id)+'" aria-pressed="'+(on?"true":"false")+'" aria-label="'+(on?"Pause":"Play")+'">'+(on?PAUSE_SVG:PLAY_SVG)+"</button>":inStory?'<a class="ep-ext" href="'+readHref(x)+'">Listen in the story</a>':u?'<a class="ep-ext" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" title="'+esc("Listen on "+(host(u)||"the source"))+'">Listen ↗<small>'+esc(host(u))+"</small></a>":"";
  return'<article class="ep'+(done?" done":"")+'">'+(img?'<img class="ep-art" src="'+esc(img)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'<span class="ep-art" aria-hidden="true"></span>')+'<div class="ep-main"><div class="ep-show">'+esc(x.s||"Podcast")+(t?" · "+esc(timeShort(t)):"")+(x.du?" · "+esc(x.du):"")+(done?" · Played":pct?" · "+pct+"% heard":"")+'</div><h3><a href="'+readHref(x)+'">'+esc(tt(x))+"</a></h3>"+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+(pct?'<div class="ep-bar" aria-hidden="true"><i style="width:'+pct+'%"></i></div>':"")+"</div>"+act+"</article>";
}
function renderPods(){
  var all=dedupeStories(everyAll().filter(function(x){return isPod(x)&&!offTopic(x)}),D.dupMap,D.dupGroups),cnt={};
  // One row per episode: the audio before the video before the page
  var ep={},rk=function(x){return x.m==="a"?0:x.m==="v"?1:2};
  all.forEach(function(x){var k=(x.s||"")+"|"+podKey(x);if(!ep[k]||rk(x)<rk(ep[k]))ep[k]=x});
  all=all.filter(function(x){return ep[(x.s||"")+"|"+podKey(x)]===x});
  all.forEach(function(x){var k=x.s||"Podcast";cnt[k]=(cnt[k]||0)+1});
  var shows=Object.keys(cnt).sort(function(a,b){return cnt[b]-cnt[a]||a.localeCompare(b,"en")}).slice(0,24);
  if(ui.pf!==ALL&&!cnt[ui.pf])ui.pf=ALL;
  $("podChips").innerHTML=[ALL].concat(shows).map(function(k){return'<button type="button" class="chip" data-pf="'+esc(k)+'" aria-pressed="'+(k===ui.pf)+'">'+esc(k)+'<span class="n">'+(k===ALL?all.length:cnt[k])+"</span></button>"}).join("");
  var list=all.filter(function(x){return(ui.pf===ALL||(x.s||"Podcast")===ui.pf)&&(!ui.pq||fhay(x).indexOf(ui.pq)>-1)});
  var pos=posAll(),plain=ui.pf===ALL&&!ui.pq;
  var resume=plain?all.filter(function(x){var q=pos[x.id];return q&&!q.done&&q.t>30&&canPlay(x)}).sort(function(a,b){return pos[b.id].at-pos[a.id].at}).slice(0,4):[];
  $("podResume").innerHTML=resume.length?'<h2 class="box-h mt"><span>Continue listening</span></h2>'+resume.map(epHTML).join(""):"";
  $("podSub").textContent=loaded?plural(list.length,"episode","episodes")+" · "+all.filter(canPlay).length+" play here":"";
  var eps=list.slice(0,ui.plim).map(epHTML);
  $("podList").innerHTML=list.length?(resume.length?'<h2 class="box-h mt"><span>Latest episodes</span></h2>':"")+eps.join(""):'<p class="empty">'+(loaded?"No episodes in the days loaded.":"Loading episodes…")+"</p>";
  var more=$("podMore"),older=olderDayKeys();
  if(list.length>ui.plim){more.hidden=false;more.disabled=false;more.textContent="Show more"}
  else if(older.length){more.hidden=false;more.disabled=!!dayPromises[older[0]];more.textContent=more.disabled?"Loading…":"Load older episodes"}
  else more.hidden=true;
}

export { RL_FILTERS, PAUSE_SVG, rl, rlAll, isVid, isShort, rlMatch, thumbOf, renderReels, reelHTML, rlMore, reelFrame, rlStage, rlPlay, rlSetMode, rlShowMore, rlExtend, rlStop, rlClose, rlLeave, rlGo, POS_KEY, PL_KEY, RATES, pl, posAll, posGet, posPut, fmtT, canPlay, isPod, podKey, epById, plSnap, plStore, plShow, playEp, plErr, plSavePos, plTimes, plSync, plSkip, plMedia, plClose, plRestore, epHTML, renderPods };
