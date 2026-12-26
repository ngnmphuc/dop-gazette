// One set of controls for every video, whoever hosts it (25 Dec 2026): play, ±, timeline, speed and captions under the
// official YouTube or Vimeo player, which keeps showing the video itself. It speaks to them by messages (enablejsapi,
// Vimeo's player API), with no script of theirs on this page; a player that does not answer keeps its own controls only.
// Below them, live captions written from the sound of the tab (js/hear.js), also for Apple's podcast player.
import { $, PLAY_SVG } from "./state.js?v=c621c45";
import { langOfItem } from "./reader.js?v=c621c45";
import { PAUSE_SVG, RATES, fmtT } from "./media.js?v=c621c45";
import { txToggle } from "./transcript.js?v=c621c45";
import { LANGS, TAB_ASK, asked, canHear, hearFor, hearStop, hearing, langOptions, tabOn, tabWhy, ready, tongue } from "./hear.js?v=c621c45";

var V=null,YT="https://www.youtube-nocookie.com",VM="https://player.vimeo.com",wired=false;
function q(s){return V&&V.dock.querySelector(s)}
function send(o){try{V.f.contentWindow.postMessage(JSON.stringify(o),V.yt?YT:VM)}catch(e){}}
function yt(f,args){send({event:"command",func:f,args:args||[]})}
function onMsg(e){
  if(!V||!V.f||e.source!==V.f.contentWindow||e.origin!==(V.yt?YT:VM))return;
  var d=e.data;if(typeof d==="string")try{d=JSON.parse(d)}catch(x){return}
  if(!d||typeof d!=="object")return;
  if(V.yt){
    var i=d.info;if(!i||typeof i!=="object")return;
    if(isFinite(i.duration)&&i.duration>0)V.dur=+i.duration;
    if(isFinite(i.currentTime))V.cur=+i.currentTime;
    if(isFinite(i.playerState))V.on=i.playerState===1;
    if(isFinite(i.playbackRate))V.rate=+i.playbackRate;
  }else{
    if(d.event==="ready"){["timeupdate","play","pause","ended","playbackratechange"].forEach(function(k){send({method:"addEventListener",value:k})});return}
    var v=d.data||{};
    if(isFinite(v.duration)&&v.duration>0)V.dur=+v.duration;
    if(d.event==="timeupdate"){V.cur=+v.seconds||0;V.on=true}
    else if(d.event==="play")V.on=true;else if(d.event==="pause"||d.event==="ended")V.on=false;
    else if(d.event==="playbackratechange"&&isFinite(v.playbackRate))V.rate=+v.playbackRate;
    else return;
  }
  draw();
}
function draw(){
  var bar=q(".vbar");if(!bar||!V.dur)return;
  bar.hidden=false;
  var b=q("[data-vp=play]"),on=V.on;
  if(b._on!==on){b._on=on;b.innerHTML=on?PAUSE_SVG:PLAY_SVG;b.setAttribute("aria-label",on?"Pause":"Play");b.classList.toggle("paused",!on)}
  q("[data-vp=cur]").textContent=fmtT(V.cur);q("[data-vp=dur]").textContent=fmtT(V.dur);
  var r=q("input");if(!V.drag)r.value=Math.round(V.cur/V.dur*1000);r.setAttribute("aria-valuetext",fmtT(V.cur)+" of "+fmtT(V.dur));
  q("[data-vp=rate]").textContent=V.rate+"×";
}
function seek(t){t=Math.max(0,Math.min(V.dur-1,t));V.cur=t;if(V.yt)yt("seekTo",[t,true]);else send({method:"setCurrentTime",value:t});draw()}
function press(k,b){
  if(k==="play"){if(V.yt)yt(V.on?"pauseVideo":"playVideo");else send({method:V.on?"pause":"play"})}
  else if(k==="back")seek(V.cur-15);
  else if(k==="fwd")seek(V.cur+30);
  else if(k==="rate"){var n=RATES[(RATES.indexOf(V.rate)+1)%RATES.length];if(V.yt)yt("setPlaybackRate",[n]);else send({method:"setPlaybackRate",value:n})}
  else if(k==="cc"){
    V.cc=!V.cc;b.setAttribute("aria-pressed",String(V.cc));
    if(!V.yt)send(V.cc?{method:"enableTextTrack",value:{language:"en"}}:{method:"disableTextTrack"});
    else if(V.cc){yt("loadModule",["captions"]);yt("setOption",["captions","track",{languageCode:"en"}])}else yt("unloadModule",["captions"]);
  }
}
var BAR='<div class="vbar" role="group" aria-label="Video controls" hidden><button type="button" data-vp="back" aria-label="Rewind 15 seconds">−15</button><button type="button" class="pl-play paused" data-vp="play" aria-label="Play"></button><button type="button" data-vp="fwd" aria-label="Forward 30 seconds">+30</button><span data-vp="cur">0:00</span><input type="range" min="0" max="1000" step="1" value="0" aria-label="Seek timeline"><span data-vp="dur">0:00</span><button type="button" class="pl-rate" data-vp="rate" aria-label="Change playback speed">1×</button><button type="button" class="pl-rate" data-vp="cc" aria-pressed="true" aria-label="Captions of the video">CC</button></div>';
function capHTML(l){return canHear()?'<div class="cap"><p class="cap-t" hidden></p><div class="cap-b"><button type="button" class="cap-go" data-cap aria-pressed="false">Live captions</button><label>Spoken in <select>'+langOptions(l)+'</select></label><span class="cap-s" role="status"></span></div></div>':""}

// ---- Live captions ----
function capWire(dock,src){
  var c=dock.querySelector(".cap");if(!c)return null;
  var text=c.querySelector(".cap-t"),b=c.querySelector("[data-cap]"),sel=c.querySelector("select"),st=c.querySelector(".cap-s"),k=null,L=[],now="";
  // The last words said, like the caption line of a television: about thirty
  var show=function(){var w=(L.join(" ")+" "+now).trim().split(/\s+/).slice(-30).join(" ");text.textContent=w;text.hidden=!w};
  var note=function(s){st.textContent=s};
  var stop=function(s){if(k)hearStop(k);k=null;b.setAttribute("aria-pressed","false");b.textContent="Live captions";text.hidden=true;note(s||"")};
  var go=function(){
    L=[];now="";text.textContent="";
    k={lang:sel.value,playing:src.playing,note:note,now:function(t){now=t;show()},off:function(){stop("Sharing has ended.")},lines:function(x){L=L.concat(x.map(function(s){return s.t})).slice(-3);now="";show()}};
    hearFor(k);b.setAttribute("aria-pressed","true");b.textContent="Stop captions";note("Listening…");
  };
  var on=async function(){
    note(TAB_ASK+(asked()?"":"The first time, a speech recogniser is downloaded (60 to 100 MB)."));
    try{await tabOn()}catch(e){note(tabWhy(e));return}
    try{await ready(sel.value,note)}catch(e){note("The speech recogniser could not be loaded.");return}
    if(dock.isConnected)go();
  };
  b.addEventListener("click",function(){if(k)stop();else on()});
  sel.addEventListener("change",function(){tongue(sel.value).catch(function(){});if(k)on()});
  // Agreed to once: the next video has its captions by itself
  if(hearing())on();
  return function(){stop()};
}
function langOf(x){var l=langOfItem({l:x&&x.l});return LANGS[l]?l:"en"}
// The controls and captions under the player `f` of the item x, placed after `box`
function vpMount(f,x,box){
  vpOff();if(!f)return;
  if(!$("plAudio").paused)$("plAudio").pause();
  if(!$("txPanel").hidden)txToggle(false); // it would cover the video
  if(!wired){wired=true;window.addEventListener("message",onMsg)}
  var d=document.createElement("div");d.className="vdock";d.innerHTML=BAR+capHTML(langOf(x));box.after(d);
  V={f:f,dock:d,yt:f.src.indexOf(YT)===0,cur:0,dur:0,on:false,rate:1,cc:true,drag:false,tick:0};
  var me=V;
  d.querySelector(".vbar").addEventListener("click",function(e){var b=e.target.closest("button[data-vp]");if(b&&V===me)press(b.getAttribute("data-vp"),b)});
  var r=d.querySelector("input");
  r.addEventListener("input",function(){me.drag=true;d.querySelector("[data-vp=cur]").textContent=fmtT(r.value/1000*me.dur)});
  r.addEventListener("change",function(){me.drag=false;if(V===me)seek(r.value/1000*me.dur)});
  me.cap=capWire(d,{playing:function(){return d.isConnected&&(!me.dur||me.on)}});
  // YouTube answers only a page that says it listens; asked until it does, for ten seconds
  if(me.yt){var n=0;me.tick=setInterval(function(){if(V!==me||me.dur||++n>20){clearInterval(me.tick);return}send({event:"listening",id:1,channel:"widget"})},500)}
}
// Removes them; with `inside`, only when they stand in that part of the page
function vpOff(inside){if(!V||(inside&&!inside.contains(V.dock)))return;clearInterval(V.tick);if(V.cap)V.cap();V.dock.remove();V=null}
// Live captions alone, for a player that takes no commands (Apple's)
function capMount(box,x){var d=document.createElement("div");d.className="vdock";d.innerHTML=capHTML(langOf(x));if(!d.innerHTML)return;box.append(d);var off=capWire(d,{});box._off=off}

export { capMount, vpMount, vpOff };
