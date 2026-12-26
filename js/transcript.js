// Podcast transcript that follows the voice (25 Dec 2026). None of the shows publishes one, so the reader's own device
// listens and writes: a speech recogniser (Whisper, open source) runs in a worker, only after the reader asks for it.
// Nothing is sent anywhere and nothing is stored or published by the site. Another language comes out as English.
// It needs a host that lets a page read its sound (Libsyn, Art19, Megaphone, Podbean do; Anchor/Spotify does not);
// for the others, Chrome and Edge on a computer can write from the sound of the tab (js/hear.js).
import { $, esc, safeUrl } from "./state.js?v=c621c45";
import { langOfItem } from "./reader.js?v=c621c45";
import { fmtT, pl } from "./media.js?v=c621c45";
import { LANGS, SR, TAB_ASK, ask, asked, canHear, hearFor, hearStop, hearing, langOptions, listen, quick, ready, tabOn, tabWhy, tongue, warm } from "./hear.js?v=c621c45";
import { addSegs, frameAt, id3Size, nextAt, readChunks, segAt, syncFrom } from "./speech.js?v=c621c45";

var WIN=28,AHEAD=150;
// Hosts that never answer with permission to read (checked 25 Dec 2026): said at once, without a failed try
var CLOSED=/^(?:[^/]*\.)?(?:anchor\.fm|cloudfront\.net|api\.substack\.com)$/i;
var T={open:false,id:null,run:0,segs:[],done:[],f:null,cur:-1,lang:"en",busy:false,hand:0,tab:null,ear:null,said:"",state:""};

function say(s){T.state=s;var e=$("txState");if(e)e.textContent=s}

// ---- The sound: the same file the player plays, read in parts ----
function hostOf(u){try{return new URL(u).host}catch(e){return""}}
async function openFile(x,run){
  var a=$("plAudio"),url=a.getAttribute("src");
  if(CLOSED.test(hostOf(url)))throw new Error("closed");
  var r;try{r=await fetch(url,{referrerPolicy:"no-referrer"})}catch(e){throw new Error("closed")}
  if(!r.ok)throw new Error("closed");
  var size=+r.headers.get("content-length")||0,rd=r.body.getReader(),got=[],n=0,need=10,head;
  // Enough of the start for the tag and the first frames
  while(n<need){var q=await rd.read();if(q.done)break;got.push(q.value);n+=q.value.length;if(need===10&&n>=10){head=join(got,n);need=Math.min(id3Size(head)+16384,8e6)}}
  rd.cancel().catch(function(){});head=join(got,n);
  var i=syncFrom(head,id3Size(head));if(i<0)throw new Error("format");
  if(run!==T.run)return null;
  // Advertising is put in per request: the player moves to the very file read here, so that words and voice agree
  if(r.url&&r.url!==a.src){var on=!a.paused;pl.seekTo=a.currentTime||pl.seekTo;a.src=r.url;a.playbackRate=pl.rate;if(on)a.play().catch(function(){})}
  return{url:r.url||url,start:i,size:size,bps:frameAt(head,i).kbps*125,all:null};
}
function join(L,n){if(L.length===1)return L[0];var o=new Uint8Array(n),p=0;L.forEach(function(b){o.set(b,p);p+=b.length});return o}
async function sound(f,t,sec,dur){
  if(f.size&&dur>1)f.bps=(f.size-f.start)/dur;
  var from=Math.floor(f.start+Math.max(0,t-.1)*f.bps),to=Math.ceil(from+(sec+.6)*f.bps),b;
  if(f.size)to=Math.min(to,f.size-1);
  if(!f.all){
    var r=await fetch(f.url,{headers:{Range:"bytes="+from+"-"+to},referrerPolicy:"no-referrer"});
    if(!r.ok)throw new Error("sound "+r.status);
    b=new Uint8Array(await r.arrayBuffer());if(r.status===200)f.all=b;
  }
  if(f.all)b=f.all.subarray(from,to);
  var i=syncFrom(b,0);if(i<0)throw new Error("format");
  var C=window.OfflineAudioContext||window.webkitOfflineAudioContext,buf=await new C(1,1,SR).decodeAudioData(b.slice(i).buffer);
  var pcm=new Float32Array(Math.min(buf.length,SR*30)),ch=buf.numberOfChannels;
  for(var c=0;c<ch;c++){var d=buf.getChannelData(c);for(var k=0;k<pcm.length;k++)pcm[k]+=d[k]/ch}
  return{pcm:pcm,at:(from+i-f.start)/f.bps,len:pcm.length/SR};
}

// ---- Listening ahead of the voice, one stretch at a time ----
async function work(){
  if(T.busy||!T.open||!T.f)return;
  var a=$("plAudio"),t=a.currentTime||pl.seekTo||0,dur=isFinite(a.duration)?a.duration:0,run=T.run;
  if(!dur)return;
  var p=nextAt(T.done,t,dur,AHEAD);if(p<0){say(T.segs.length?"":T.state);return}
  T.busy=true;
  try{
    if(p-t<3)say("Listening at "+fmtT(p)+"…");
    var s=await sound(T.f,p,T.done.length?WIN:12,dur);if(run!==T.run)return;
    var loud=0;for(var i=0;i<s.pcm.length;i+=50)loud=Math.max(loud,Math.abs(s.pcm[i]));
    var last=s.at+s.len>=dur-1.5,r=loud<.004?{segs:[],end:s.at+s.len}:null;
    if(!r){var len=s.len,d=await ask({pcm:s.pcm,lang:T.lang},[s.pcm.buffer]);if(run!==T.run)return;r=readChunks(d.chunks,s.at,len,last)}
    T.segs=addSegs(T.segs,r.segs);T.done.push([p,Math.max(r.end,p+4)]);T.fail=0;
    var now=a.currentTime||0;say(nextAt(T.done,now,dur,1)>-1&&!a.paused?"This device writes more slowly than the voice speaks. The text is catching up.":"");
    lines();
  }catch(e){
    if(run!==T.run)return;
    T.fail=(T.fail||0)+1;
    if(T.fail>2){T.f=null;stopped("The text stopped here: "+(navigator.onLine===false?"the device is offline.":"the sound could not be read."),true);return}
    T.done.push([p,p+(T.fail>1?6:.6)]);
  }finally{T.busy=false}
  setTimeout(work,30);
}

// ---- The panel ----
function lines(){
  var box=$("txLines"),L=T.segs;
  if(!box)return;
  box.innerHTML=L.map(function(s,i){var gap=i&&s.a-L[i-1].b>20?' class="gap"':"";return'<li'+gap+'><button type="button" data-tx="'+s.a.toFixed(2)+'"><span class="tm">'+fmtT(s.a)+"</span> "+esc(s.t)+"</button></li>"}).join("");
  T.cur=-1;follow();
}
function follow(){
  var box=$("txLines");if(!box||!T.open)return;
  // Written live, a line comes a few seconds after the voice: the newest one stays marked
  var k=segAt(T.segs,$("plAudio").currentTime||0,!!T.tab);if(k===T.cur)return;
  var old=box.querySelector("[aria-current]");if(old)old.removeAttribute("aria-current");
  T.cur=k;if(k<0)return;
  var li=box.children[k],b=li&&li.firstChild;if(!b)return;
  b.setAttribute("aria-current","true");
  // Not while the reader is looking through the text by hand
  if(Date.now()-T.hand>5000)box.scrollTop=li.offsetTop-box.clientHeight*.35;
}
function stopped(why,retry){
  var x=pl.x||{},u=safeUrl(x.u),ap=u&&/podcasts\.apple\.com/.test(u);
  $("txBody").innerHTML=(T.segs.length?'<ol class="tx-l" id="txLines"></ol>':"")+'<div class="tx-m"><p>'+esc(why)+"</p>"+(retry?'<button type="button" class="tx-go" data-txgo="1">Try again</button>':"")+(ap?'<p><a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">Open the episode in Apple Podcasts ↗</a> (the app shows its own transcript for most English shows)</p>':"")+"</div>";
  say("");if(T.segs.length)lines();
}
function shell(){
  $("txPanel").innerHTML='<div class="tx-h"><b id="txName">'+(T.lang==="en"?"Transcript":"English subtitles")+'</b><label>Spoken in <select id="txLang">'+langOptions(T.lang)+'</select></label><button type="button" class="pl-x" id="txClose" aria-label="Close the transcript">✕</button></div><div id="txBody"></div><p class="tx-s" id="txState" role="status"></p>';
}
function begin(){
  quiet();T.run++;T.id=pl.x&&pl.x.id;T.segs=[];T.done=[];T.f=null;T.cur=-1;T.fail=0;shell();say("");
  if(!pl.x)return;
  if(CLOSED.test(hostOf($("plAudio").getAttribute("src")))){closedNote();if(hearing())startTab();return}
  if(!asked()){
    $("txBody").innerHTML='<div class="tx-m"><p>No show here publishes a transcript, so your device writes one while you listen. The first time it downloads a speech recogniser of about 100 MB; Wi-Fi is best. The sound stays on your device.</p><button type="button" class="tx-go" data-txgo="1">Start the transcript</button></div>';return;
  }
  start();
}
function closedNote(){
  var who="The host of "+(pl.x&&pl.x.s||"this show")+" does not let a web page read its sound. ";
  if(!canHear()){stopped(who+"On a phone, turn on Live Captions in its accessibility settings; on a computer, open this page in Chrome or Edge and the text is written here.");return}
  stopped(who+"The text can be written from the sound of this tab instead, as it is spoken.");
  $("txBody").querySelector(".tx-m p").insertAdjacentHTML("afterend",'<button type="button" class="tx-go" data-txtab="1">Use the sound of this tab</button><p>'+esc(TAB_ASK+(asked()?"":"The first time, a speech recogniser is downloaded (60 to 100 MB)."))+"</p>");
}
function quiet(){if(T.tab)hearStop(T.tab);T.tab=null;if(T.ear)T.ear();T.ear=null;T.said="";words("")}
var LIST='<ol class="tx-l" id="txLines"></ol><p class="tx-now" id="txNow" hidden></p>';
// The words being spoken at this moment, under the finished lines
function words(t){var e=$("txNow");if(!e)return;var w=t.split(/\s+/).slice(-30).join(" ").trim();e.textContent=w;e.hidden=!w}
// Where the text ahead of the voice is not written yet, the browser's own recogniser follows the player itself
async function instant(run){
  var a=$("plAudio"),f=T.f,stay=function(){return run===T.run&&T.f===f};
  if(!canHear()||!a.captureStream||!await quick(T.lang,function(){}))return;
  try{if(!(await fetch(f.url,{headers:{Range:"bytes=0-9"},referrerPolicy:"no-referrer"})).ok)return}catch(e){return}
  if(!stay())return;
  var go=function(){
    var tr=a.captureStream().getAudioTracks()[0];if(!tr||!stay())return;
    var gap=function(){return nextAt(T.done,a.currentTime,0,1)>-1};
    T.ear=listen(tr,T.lang,{pos:function(){return a.currentTime},now:function(t){words(gap()?T.said+" "+t:"")},lines:function(L){T.said=L[0].t;words(gap()?T.said:"")},lost:function(){T.ear=null;words("")}});
  };
  // The sound of another site can be read only from a player opened with its permission
  var on=!a.paused;pl.seekTo=a.currentTime||pl.seekTo;a.crossOrigin="anonymous";a.src=f.url;a.playbackRate=pl.rate;
  a.addEventListener("playing",go,{once:true});if(on)a.play().catch(function(){});
}
// The other way: write down what this tab plays, as it plays
async function startTab(){
  var run=++T.run,a=$("plAudio");
  try{await tabOn()}catch(e){if(run===T.run)say(tabWhy(e));return}
  if(run!==T.run)return;
  $("txBody").innerHTML=LIST;lines();
  try{await ready(T.lang,say)}catch(e){if(run===T.run)stopped("The speech recogniser could not be loaded.");return}
  if(run!==T.run)return;
  say(a.paused?"Press Play: the text is written as the voice speaks.":"Listening…");
  T.tab={lang:T.lang,pos:function(){return a.currentTime},playing:function(){return!a.paused},note:say,now:words,lines:function(L){words("");T.segs=addSegs(T.segs,L);lines()},off:function(){T.tab=null;closedNote();say("Sharing has ended.")}};
  hearFor(T.tab);
}
async function start(){
  var run=++T.run;T.done=[];T.fail=0;
  if(!window.Worker||!window.WebAssembly||!(window.OfflineAudioContext||window.webkitOfflineAudioContext)){stopped("This browser cannot run the speech recogniser.");return}
  $("txBody").innerHTML=LIST;lines();say("Opening the episode…");
  try{
    T.f=await openFile(pl.x,run);if(run!==T.run)return;
    instant(run);
    await warm(say);
    if(run!==T.run)return;
    say("Listening…");work();
  }catch(e){
    if(run!==T.run)return;
    T.f=null;var m=String(e&&e.message);
    if(m==="closed")closedNote();else if(m==="format")stopped("This episode is not an MP3 file, the only kind the transcript can read.");
    else stopped("The speech recogniser could not be loaded.",true);
  }
}
function txToggle(on){
  T.open=on==null?!T.open:on;
  $("txPanel").hidden=!T.open;$("plText").setAttribute("aria-pressed",String(T.open));document.body.classList.toggle("has-tx",T.open);
  if(!T.open)return;
  if(pl.x&&T.id===pl.x.id&&(T.f||T.tab)){follow();work();return}
  T.lang=pl.x&&LANGS[langOfItem({l:pl.x.l})]?langOfItem({l:pl.x.l}):"en";begin();
}
// Called as the voice moves, and when another episode starts or the player closes
function txTick(){
  if(!T.open)return;
  if(!pl.x){quiet();txToggle(false);T.id=null;T.run++;return}
  if(pl.x.id!==T.id){T.lang=LANGS[langOfItem({l:pl.x.l})]?langOfItem({l:pl.x.l}):"en";begin();return}
  follow();work();
}
function txInit(){
  $("plText").addEventListener("click",function(){txToggle()});
  var p=$("txPanel"),hand=function(){T.hand=Date.now()};
  p.addEventListener("click",function(e){
    var t=e.target.closest("button");if(!t)return;
    if(t.id==="txClose"){txToggle(false);$("plText").focus()}
    else if(t.hasAttribute("data-txgo"))start();
    else if(t.hasAttribute("data-txtab"))startTab();
    else if(t.hasAttribute("data-tx")){T.hand=0;$("plAudio").currentTime=+t.getAttribute("data-tx")+.05;follow()}
  });
  p.addEventListener("change",function(e){if(e.target.id==="txLang"){T.lang=e.target.value;tongue(T.lang).catch(function(){});begin()}});
  ["wheel","touchmove"].forEach(function(k){p.addEventListener(k,hand,{passive:true})});
  $("plClose").addEventListener("click",txTick);
  var a=$("plAudio");a.addEventListener("play",function(){if(T.tab)hearFor(T.tab)});["timeupdate","play","seeked","loadedmetadata","emptied"].forEach(function(k){a.addEventListener(k,txTick)});
}

export { txInit, txToggle };
