// What listens and writes, on the reader's own device (25 Dec 2026): the speech recogniser (Whisper, open source, in a
// worker) and the sound of this tab. The transcript of a podcast (js/transcript.js) and the live captions of the video
// and Apple players (js/vplayer.js) use both. Nothing is sent anywhere, stored or published.
// The sound of the tab comes from the browser's own "share this tab", which only Chrome, Edge and their kin have, on a
// computer, and only after the reader agrees; it ends with the page or with the browser's "Stop sharing".
import { cutAt, readChunks, toPos } from "./speech.js";

var LIB="https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js",MODEL="onnx-community/whisper-base";
var SR=16000,OK_KEY="dg-tx-ok";
var LANGS={en:"English",fr:"French",de:"German",es:"Spanish",it:"Italian",pt:"Portuguese",vi:"Vietnamese",zh:"Chinese",ja:"Japanese",ko:"Korean",pl:"Polish",ru:"Russian",nl:"Dutch",sv:"Swedish",da:"Danish",no:"Norwegian",cs:"Czech",hu:"Hungarian",tr:"Turkish",ar:"Arabic",hi:"Hindi",fa:"Persian"};
var R={w:null,calls:{},n:0,ready:false,note:null};
var WORKER='import{pipeline,env}from"'+LIB+'";env.allowLocalModels=false;var p,sum={};'
  +'function prog(e){if(e.status==="progress"&&e.total){sum[e.file]=[e.loaded,e.total];var a=0,b=0;for(var k in sum){a+=sum[k][0];b+=sum[k][1]}postMessage({load:a,of:b})}}'
  +'onmessage=async function(m){var d=m.data;try{if(!p)p=pipeline("automatic-speech-recognition","'+MODEL+'",{device:"wasm",dtype:"q8",progress_callback:prog});var f=await p;if(d.warm){postMessage({n:d.n,ok:1});return}'
  +'var r=await f(d.pcm,{language:d.lang,task:d.lang==="en"?"transcribe":"translate",return_timestamps:true});postMessage({n:d.n,chunks:r.chunks})}catch(e){if(d.warm)p=null;postMessage({n:d.n,err:String(e&&e.message||e)})}};';
function ask(msg,move){
  if(!R.w){
    R.w=new Worker(URL.createObjectURL(new Blob([WORKER],{type:"text/javascript"})),{type:"module"});
    R.w.onmessage=function(e){var d=e.data;if(d.of){if(R.note)R.note("Getting the speech recogniser, this once: "+Math.round(d.load/1e6)+" MB");return}var c=R.calls[d.n];if(!c)return;delete R.calls[d.n];if(d.err)c[1](new Error(d.err));else c[0](d)};
    R.w.onerror=function(){var k=R.calls;R.calls={};R.w=null;R.ready=false;Object.keys(k).forEach(function(n){k[n][1](new Error("worker"))})};
  }
  return new Promise(function(ok,no){msg.n=++R.n;R.calls[msg.n]=[ok,no];R.w.postMessage(msg,move||[])});
}
// Loads the recogniser; `note` shows how far the first download has come
async function warm(note){R.note=note;if(R.ready)return;note("Getting the speech recogniser…");await ask({warm:1});R.ready=true;try{localStorage.setItem(OK_KEY,"1")}catch(e){}}
function asked(){try{return localStorage.getItem(OK_KEY)==="1"}catch(e){return false}}
function langOptions(on){return Object.keys(LANGS).map(function(k){return'<option value="'+k+'"'+(k===on?" selected":"")+">"+LANGS[k]+"</option>"}).join("")}

// ---- The sound of this tab ----
var H={stream:null,ctx:null,q:[],sink:null,busy:false,last:null};
var TAP='registerProcessor("tap",class extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(1600);this.i=0}process(i){var c=i[0]&&i[0][0];if(c)for(var k=0;k<c.length;k++){this.b[this.i++]=c[k];if(this.i===1600){this.port.postMessage(this.b);this.b=new Float32Array(1600);this.i=0}}return true}});';
function canHear(){
  var u=navigator.userAgentData;
  return!!(navigator.mediaDevices&&navigator.mediaDevices.getDisplayMedia&&"CaptureController"in window&&window.AudioWorkletNode&&window.Worker&&window.WebAssembly&&!(u&&u.mobile)&&!/Android|iPhone|iPad/i.test(navigator.userAgent));
}
function hearing(){return!!H.stream}
// To be called straight from a click: the browser asks the reader. Throws "no" (declined) or "noaudio" (shared without its sound).
async function tabOn(){
  if(H.stream)return;
  var s;try{s=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:1},audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,suppressLocalAudioPlayback:false},preferCurrentTab:true,selfBrowserSurface:"include",surfaceSwitching:"exclude",systemAudio:"exclude"})}catch(e){throw new Error(e&&e.name==="NotAllowedError"?"no":"broken")}
  var a=s.getAudioTracks()[0];
  if(!a){s.getTracks().forEach(function(t){t.stop()});throw new Error("noaudio")}
  H.stream=s;s.getTracks().forEach(function(t){t.addEventListener("ended",tabOff)});
  try{
    var c=H.ctx=new AudioContext({sampleRate:SR});
    await c.audioWorklet.addModule(URL.createObjectURL(new Blob([TAP],{type:"text/javascript"})));
    var n=new AudioWorkletNode(c,"tap",{channelCount:1,channelCountMode:"explicit"}),g=c.createGain();g.gain.value=0;
    n.port.onmessage=function(e){heard(e.data)};
    c.createMediaStreamSource(new MediaStream([a])).connect(n);n.connect(g);g.connect(c.destination);
    if(c.state!=="running")c.resume();
  }catch(e){tabOff();throw new Error("broken")}
}
function tabOff(){
  var s=H.stream,k=H.sink;if(!s)return;
  H.stream=null;s.getTracks().forEach(function(t){t.stop()});if(H.ctx)H.ctx.close().catch(function(){});H.ctx=null;H.sink=null;H.q=[];
  if(k&&k.off)k.off();
}
// sink: {lang, pos() → seconds or null, playing(), lines(segs), note(text), off()}. One at a time: the last one asked for.
function hearFor(sink){H.sink=sink;H.q=[];H.last=null}
function hearStop(sink){if(H.sink===sink){H.sink=null;H.q=[]}}
function heard(b){
  var k=H.sink;if(!k||(k.playing&&!k.playing()))return;
  var sum=0,i;for(i=0;i<b.length;i++)sum+=b[i]*b[i];
  var r=Math.sqrt(sum/b.length),p=k.pos?k.pos():null;
  var brk=p!=null&&H.last!=null&&Math.abs(p-H.last)>1.5;if(p!=null)H.last=p;
  if(!H.q.length&&r<.002)return; // silence before a word
  H.q.push({b:b,r:r,p:p,brk:brk});
  // Too slow for the voice: what is spoken now matters more than what was said a minute ago
  if(H.q.length>600){H.q.splice(0,400);k.note("This device writes more slowly than the voice speaks: some words are left out.")}
  write();
}
async function write(){
  var k=H.sink;if(H.busy||!k||!R.ready)return;
  var n=cutAt(H.q);if(!n)return;
  var q=H.q.splice(0,n),pcm=new Float32Array(n*1600),top=0;q.forEach(function(x,i){pcm.set(x.b,i*1600);top=Math.max(top,x.r)});
  if(top<.004||n<5){write();return}
  H.busy=true;
  try{
    var d=await ask({pcm:pcm,lang:k.lang},[pcm.buffer]),L=readChunks(d.chunks,0,n/10,true).segs;
    if(H.sink===k&&L.length){k.note("");k.lines(k.pos?toPos(L,q):L)}
  }catch(e){if(H.sink===k)k.note("The speech recogniser stopped.")}
  finally{H.busy=false}
  write();
}
var TAB_ASK="Your browser asks to share this tab: choose Share, with the tab's audio on. ";
function tabWhy(e){var m=String(e&&e.message);return m==="broken"?"The browser could not start reading the sound of this tab. Reload the page and try again.":m==="noaudio"?"The tab was shared without its sound. Try again and leave “Also share tab audio” on.":"The tab was not shared, so nothing can be heard."}

export { LANGS, SR, TAB_ASK, ask, asked, canHear, hearFor, hearStop, hearing, langOptions, tabOn, tabWhy, warm };
