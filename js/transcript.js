// Podcast transcript that follows the voice (25 Dec 2026). None of the shows publishes one, so the reader's own device
// listens and writes: a speech recogniser (Whisper, open source) runs in a worker, only after the reader asks for it.
// Nothing is sent anywhere and nothing is stored or published by the site. Another language comes out as English.
// It needs a host that lets a page read its sound (Libsyn, Art19, Megaphone, Podbean do; Anchor/Spotify does not).
import { $, esc, safeUrl } from "./state.js";
import { langOfItem } from "./reader.js";
import { fmtT, pl } from "./media.js";
import { addSegs, frameAt, id3Size, nextAt, readChunks, segAt, syncFrom } from "./speech.js";

var LIB="https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js",MODEL="onnx-community/whisper-base";
var SR=16000,WIN=28,AHEAD=150,OK_KEY="dg-tx-ok";
var LANGS={en:"English",fr:"French",de:"German",es:"Spanish",it:"Italian",pt:"Portuguese",vi:"Vietnamese",zh:"Chinese",ja:"Japanese",ko:"Korean",pl:"Polish",ru:"Russian",nl:"Dutch",sv:"Swedish",da:"Danish",no:"Norwegian",cs:"Czech",hu:"Hungarian",tr:"Turkish",ar:"Arabic",hi:"Hindi",fa:"Persian"};
// Hosts that never answer with permission to read (checked 25 Dec 2026): said at once, without a failed try
var CLOSED=/^(?:[^/]*\.)?(?:anchor\.fm|cloudfront\.net|api\.substack\.com)$/i;
var T={open:false,id:null,run:0,segs:[],done:[],f:null,cur:-1,lang:"en",ready:false,busy:false,hand:0,w:null,calls:{},n:0,state:""};

var WORKER='import{pipeline,env}from"'+LIB+'";env.allowLocalModels=false;var p,sum={};'
  +'function prog(e){if(e.status==="progress"&&e.total){sum[e.file]=[e.loaded,e.total];var a=0,b=0;for(var k in sum){a+=sum[k][0];b+=sum[k][1]}postMessage({load:a,of:b})}}'
  +'onmessage=async function(m){var d=m.data;try{if(!p)p=pipeline("automatic-speech-recognition","'+MODEL+'",{device:"wasm",dtype:"q8",progress_callback:prog});var f=await p;if(d.warm){postMessage({n:d.n,ok:1});return}'
  +'var r=await f(d.pcm,{language:d.lang,task:d.lang==="en"?"transcribe":"translate",return_timestamps:true});postMessage({n:d.n,chunks:r.chunks})}catch(e){if(d.warm)p=null;postMessage({n:d.n,err:String(e&&e.message||e)})}};';
function ask(msg,move){
  if(!T.w){
    T.w=new Worker(URL.createObjectURL(new Blob([WORKER],{type:"text/javascript"})),{type:"module"});
    T.w.onmessage=function(e){var d=e.data;if(d.of){say("Getting the speech recogniser, this once: "+Math.round(d.load/1e6)+" MB");return}var c=T.calls[d.n];if(!c)return;delete T.calls[d.n];if(d.err)c[1](new Error(d.err));else c[0](d)};
    T.w.onerror=function(){var k=T.calls;T.calls={};T.w=null;T.ready=false;Object.keys(k).forEach(function(n){k[n][1](new Error("worker"))})};
  }
  return new Promise(function(ok,no){msg.n=++T.n;T.calls[msg.n]=[ok,no];T.w.postMessage(msg,move||[])});
}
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
  if(T.busy||!T.open||!T.f||!T.ready)return;
  var a=$("plAudio"),t=a.currentTime||pl.seekTo||0,dur=isFinite(a.duration)?a.duration:0,run=T.run;
  if(!dur)return;
  var p=nextAt(T.done,t,dur,AHEAD);if(p<0){say(T.segs.length?"":T.state);return}
  T.busy=true;
  try{
    if(p-t<3)say("Listening at "+fmtT(p)+"…");
    var s=await sound(T.f,p,WIN,dur);if(run!==T.run)return;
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
  var k=segAt(T.segs,$("plAudio").currentTime||0);if(k===T.cur)return;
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
  var opt=Object.keys(LANGS).map(function(k){return'<option value="'+k+'"'+(k===T.lang?" selected":"")+">"+LANGS[k]+"</option>"}).join("");
  $("txPanel").innerHTML='<div class="tx-h"><b id="txName">'+(T.lang==="en"?"Transcript":"English subtitles")+'</b><label>Spoken in <select id="txLang">'+opt+'</select></label><button type="button" class="pl-x" id="txClose" aria-label="Close the transcript">✕</button></div><div id="txBody"></div><p class="tx-s" id="txState" role="status"></p>';
}
function asked(){try{return localStorage.getItem(OK_KEY)==="1"}catch(e){return false}}
function begin(){
  T.run++;T.id=pl.x&&pl.x.id;T.segs=[];T.done=[];T.f=null;T.cur=-1;T.fail=0;shell();say("");
  if(!pl.x)return;
  if(CLOSED.test(hostOf($("plAudio").getAttribute("src")))){closedNote();return}
  if(!asked()){
    $("txBody").innerHTML='<div class="tx-m"><p>No show here publishes a transcript, so your device writes one while you listen. The first time it downloads a speech recogniser of about 100 MB; Wi-Fi is best. The sound stays on your device.</p><button type="button" class="tx-go" data-txgo="1">Start the transcript</button></div>';return;
  }
  start();
}
function closedNote(){stopped("The host of "+(pl.x&&pl.x.s||"this show")+" does not let a web page read its sound, so the text cannot be written here. Your phone can: turn on Live Captions in its accessibility settings.")}
async function start(){
  var run=++T.run;T.done=[];T.fail=0;
  if(!window.Worker||!window.WebAssembly||!(window.OfflineAudioContext||window.webkitOfflineAudioContext)){stopped("This browser cannot run the speech recogniser.");return}
  $("txBody").innerHTML='<ol class="tx-l" id="txLines"></ol>';lines();say("Opening the episode…");
  try{
    T.f=await openFile(pl.x,run);if(run!==T.run)return;
    if(!T.ready){say("Getting the speech recogniser…");await ask({warm:1});T.ready=true}
    if(run!==T.run)return;
    try{localStorage.setItem(OK_KEY,"1")}catch(e){}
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
  if(pl.x&&T.id===pl.x.id&&T.f){follow();work();return}
  T.lang=pl.x&&LANGS[langOfItem({l:pl.x.l})]?langOfItem({l:pl.x.l}):"en";begin();
}
// Called as the voice moves, and when another episode starts or the player closes
function txTick(){
  if(!T.open)return;
  if(!pl.x){txToggle(false);T.id=null;T.run++;return}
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
    else if(t.hasAttribute("data-tx")){T.hand=0;$("plAudio").currentTime=+t.getAttribute("data-tx")+.05;follow()}
  });
  p.addEventListener("change",function(e){if(e.target.id==="txLang"){T.lang=e.target.value;begin()}});
  ["wheel","touchmove"].forEach(function(k){p.addEventListener(k,hand,{passive:true})});
  $("plClose").addEventListener("click",txTick);
  var a=$("plAudio");["timeupdate","play","seeked","loadedmetadata","emptied"].forEach(function(k){a.addEventListener(k,txTick)});
}

export { txInit, txToggle };
