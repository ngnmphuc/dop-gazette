// media.js: Videos (one live iframe at a time) and Podcasts with the persistent player.
// ES module, loaded by index.html without a build step.
import { $, inCat, ALL, D, PLAY_SVG, dayPromises, esc, feedAll, fhay, filmAll, findFeed, ft, getJSON, host, loaded, p2, plural, reduce, safeUrl, slug, timeShort, toast, tt, tx, ui, offTopic, norm } from "./state.js";
import { everyAll, genPic, groupSeries, isCraft, isTech, loadDay, olderDayKeys, readHref, seriesOf } from "./feed.js";
import { dedupeStories } from "./dedupe.js";
import { excludedPromo } from "./cinegate.js";
import { WORDS, loadWords } from "./dop.js";
import { wlNames } from "./watchlist.js";
import { capMount, vpMount, vpOff } from "./vplayer.js";
import { VM_CC, YT_CC, appleEmbed, httpsUrl, rdItem, vimeoId, ytId } from "./reader.js";

/* ---------- AI Key Takeaways & on-demand Transcripts (data/media-summaries.json) ---------- */
var MSUM={loaded:false,busy:false,byId:{},byUrl:{},trCache:{}};
function loadMediaSummaries(cb){
  if(MSUM.loaded||MSUM.busy)return;
  MSUM.busy=true;
  getJSON("media-summaries.json").then(function(v){
    var items=v&&typeof v.items==="object"&&v.items?v.items:{};
    MSUM.byId=items;MSUM.byUrl={};
    Object.keys(items).forEach(function(k){var it=items[k];if(it&&it.u)MSUM.byUrl[String(it.u).trim()]=it});
    MSUM.loaded=true;MSUM.busy=false;
    if(cb&&Object.keys(items).length)cb();
  },function(){MSUM.loaded=true;MSUM.busy=false});
}
function mediaSummaryOf(x){
  if(!x||!MSUM.loaded)return null;
  return MSUM.byId[x.id]||(x.u?MSUM.byUrl[String(x.u).trim()]:null)||null;
}
function formatTranscriptHTML(txt){
  if(!txt)return'<p class="mute">Transcript unavailable.</p>';
  var lines=String(txt).split(/\n+/).map(function(l){return l.trim()}).filter(Boolean);
  var out=lines.map(function(line){
    var m=/^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(Speaker\s+\d+):\s*(.*)$/i.exec(line);
    if(m)return'<p class="mtrans-line"><span class="mtrans-tm">'+esc(m[1])+'</span> <strong class="mtrans-spk">'+esc(m[2])+':</strong> '+esc(m[3])+"</p>";
    var s=/^(Speaker\s+\d+):\s*(.*)$/i.exec(line);
    if(s)return'<p class="mtrans-line"><strong class="mtrans-spk">'+esc(s[1])+':</strong> '+esc(s[2])+"</p>";
    return'<p class="mtrans-line">'+esc(line)+"</p>";
  });
  return'<div class="mtrans-txt">'+out.join("")+"</div>";
}
function mediaSummaryHTML(x){
  var s=mediaSummaryOf(x);
  if(!s||!Array.isArray(s.keyPoints)||!s.keyPoints.length)return"";
  var srcLabel=s.summarySource==="show_notes"?"Show Notes":s.summarySource==="description"?"Video Description":"Transcript";
  var srcBadge='<span class="msum-src'+(srcLabel!=="Transcript"?" notes":"")+'">'+esc(srcLabel)+"</span>";
  var pts=s.keyPoints.slice(0,6).map(function(p){return"<li>"+esc(p)+"</li>"}).join("");
  var gear=Array.isArray(s.gearMentioned)&&s.gearMentioned.length?'<div class="msum-gear">'+s.gearMentioned.slice(0,10).map(function(g){return"<span>"+esc(g)+"</span>"}).join("")+"</div>":"";
  var tr=s.hasTranscript&&s.transcriptId?'<details class="mtrans" data-mtrans-id="'+esc(s.transcriptId)+'"><summary class="mtrans-btn">Transcript</summary><div class="mtrans-body"><p class="mute">Loading transcript…</p></div></details>':"";
  return'<details class="msum"><summary class="msum-btn">Key Takeaways '+srcBadge+'</summary><div class="msum-body">'+(s.tldr?'<p class="msum-tldr">'+esc(s.tldr)+"</p>":"")+'<ul class="msum-pts">'+pts+"</ul>"+gear+tr+"</div></details>";
}
if(typeof document!=="undefined"){
  document.addEventListener("toggle",function(e){
    var el=e.target;
    if(!el||!el.open||!el.getAttribute)return;
    var tid=el.getAttribute("data-mtrans-id");
    if(!tid||el._trLoaded)return;
    el._trLoaded=true;
    var body=el.querySelector(".mtrans-body");if(!body)return;
    var show=function(txt){body.innerHTML=formatTranscriptHTML(txt)};
    if(MSUM.trCache[tid]){show(MSUM.trCache[tid]);return}
    getJSON("media-transcripts/"+encodeURIComponent(tid)+".json").then(function(d){
      var txt=d&&typeof d.text==="string"?d.text:"";
      MSUM.trCache[tid]=txt;show(txt);
    },function(){show("")});
  },true);
}

/* ---------- from the archive (25 Dec 2026) ----------
   The older podcasts and videos of data/dop-words.json (interviews with the Watchlist cinematographers of any year).
   Each page has two views: the newest (with a few older finds under it) and the whole archive, by year, by the day it
   was found, by show and cinematographer. An older item never stands above or among the newest rows. */
var ARS=[["new","Newest first"],["found","Just found"],["old","Oldest first"]];
var AR={src:null,wl:null,list:[]};
function arId(u){var h=5381,s=String(u);for(var i=0;i<s.length;i++)h=(h*33^s.charCodeAt(i))>>>0;return"arch-"+h.toString(36)+s.length.toString(36)}
function archiveAll(){
  var P=WORDS.data;if(!P)return[];if(AR.src===P&&AR.wl===D.wl)return AR.list;
  var name={},by={},L=[];wlNames().forEach(function(w){name[slug(w.name)]=w.name});
  Object.keys(P).forEach(function(k){(P[k].w||[]).forEach(function(x){
    var u=safeUrl(x.u),vid=!!u&&(!!ytId(u)||!!vimeoId(u));if(excludedPromo(x.t)||!u||!vid&&x.k!=="Podcast"||!name[k])return;
    var id=arId(u),o=by[id];if(!o){o=by[id]={id:id,t:x.t,u:u,au:x.au||"",s:x.s||"",p:x.p||"",k:vid?"Video":"Podcast",m:vid?"v":"a",a:x.a||"",n:[]};L.push(o)}
    if(o.n.indexOf(name[k])<0)o.n.push(name[k]);
  })});
  AR={src:P,wl:D.wl,list:L.sort(function(a,b){return String(b.p).localeCompare(String(a.p))||a.t.localeCompare(b.t)})};
  return AR.list;
}
// The archive's record of a page, when it is a video or a podcast that plays here
function arItem(u){archiveAll();if(AR.by!==AR.list){AR.by=AR.list;AR.url=new Map(AR.list.map(function(x){return[x.u,x]}))}return AR.url&&AR.url.get(safeUrl(u))||null}
function isArch(x){return/^arch-/.test(x&&x.id||"")}
function mHref(x){return isArch(x)?"#podcasts":readHref(x)}
// The archive items of one page, without what its newest rows already have
function archiveOf(kind,now){
  var seen=new Set();now.forEach(function(x){seen.add(podKey(x));seen.add(x.u)});
  return archiveAll().filter(function(x){return x.k===kind&&!seen.has(podKey(x))&&!seen.has(x.u)});
}
function arYear(x){var y=+String(x.p||"").slice(0,4);return y>1950?y:0}
function arSort(L,s){
  if(s==="old")return L.slice().sort(function(a,b){return(arYear(a)?0:1)-(arYear(b)?0:1)||String(a.p).localeCompare(String(b.p))});
  if(s==="found")return L.slice().sort(function(a,b){return String(b.a).localeCompare(String(a.a))||String(b.p).localeCompare(String(a.p))});
  return L;
}
// Years to jump to: single years back to five years ago, then five at a time
function arSpans(L){
  var now=new Date().getFullYear(),S=[],n={};
  L.forEach(function(x){var y=arYear(x);if(!y)return;var k=y>now-5?y+"-"+y:(Math.floor(y/5)*5)+"-"+Math.min(Math.floor(y/5)*5+4,now-5);n[k]=(n[k]||0)+1});
  Object.keys(n).sort(function(a,b){return b.localeCompare(a)}).forEach(function(k){var p=k.split("-");S.push([k,p[0]===p[1]?p[0]:p[0]+"–"+p[1].slice(2),n[k]])});
  return S;
}
function inSpan(L,k){if(!k)return L;var p=k.split("-");return L.filter(function(x){var y=arYear(x);return y>=+p[0]&&y<=+p[1]})}
// A few older finds under the newest rows: from what was found last, one per cinematographer, another choice every day
function arPick(L,n){
  var lim=new Date(Date.now()-90*864e5).toISOString().slice(0,10),day=new Date().toISOString().slice(0,10),top="",h=function(x){return arId(x.id+day)};
  L.forEach(function(x){if(x.a>top)top=x.a});
  var from=top?new Date(Date.parse(top)-14*864e5).toISOString().slice(0,10):"";
  var P=L.filter(function(x){return x.p&&x.p<lim}).map(function(x){return[top&&x.a>=from?0:1,h(x),x]}).sort(function(a,b){return a[0]-b[0]||(a[1]<b[1]?-1:1)}),seen={},out=[];
  P.forEach(function(z){var k=(z[2].n||[])[0];if(out.length<n&&!seen[k]){seen[k]=1;out.push(z[2])}});
  return out;
}
function viewSwitch(id,arch,nNew,nOld,what){
  $(id).innerHTML='<button type="button" data-mview="new" aria-pressed="'+!arch+'">New'+(nNew?' <span class="n">'+nNew+"</span>":"")+'</button><button type="button" data-mview="arch" aria-pressed="'+!!arch+'">'+what+(nOld?' <span class="n">'+nOld+"</span>":"")+"</button>";
}
function arTools(L,s,span){
  var S=arSpans(L);
  return'<div class="ar-t"><div class="pills" role="group" aria-label="Years"><button type="button" class="pill" data-aryr="" aria-pressed="'+!span+'">All years</button>'+S.map(function(z){return'<button type="button" class="pill" data-aryr="'+z[0]+'" aria-pressed="'+(z[0]===span)+'">'+z[1]+' <span class="n">'+z[2]+"</span></button>"}).join("")+'</div><label class="ar-s">Sort <select data-arsort>'+ARS.map(function(o){return'<option value="'+o[0]+'"'+(o[0]===s?" selected":"")+">"+o[1]+"</option>"}).join("")+"</select></label></div>";
}
function arNew(x){return x.a&&Date.now()-Date.parse(x.a)<7*864e5?' <span class="ar-n">Just found</span>':""}
function byName(L,k){return k?L.filter(function(x){return(x.n||[]).some(function(n){return slug(n)===k})}):L}
function byWords(L,q){return q?L.filter(function(x){return fhay(x).indexOf(q)>-1||norm((x.n||[]).join(" ")).indexOf(q)>-1}):L}
function dopOptions(L,cur){
  var c={},n={};L.forEach(function(x){(x.n||[]).forEach(function(p){var k=slug(p);c[k]=(c[k]||0)+1;n[k]=n[k]||p})});
  if(cur&&!c[cur]){c[cur]=0;n[cur]=(wlNames().filter(function(w){return slug(w.name)===cur})[0]||{}).name||cur}
  return'<option value="">All cinematographers</option>'+Object.keys(c).sort(function(a,b){return n[a].localeCompare(n[b],"en")}).map(function(k){return'<option value="'+esc(k)+'"'+(k===cur?" selected":"")+">"+esc(n[k])+" ("+c[k]+")</option>"}).join("");
}
// A list box is rewritten only when its choices changed, so an open one is not closed under the reader's finger
function fillSelect(id,html){var el=$(id);if(el._h!==html){el._h=html;el.innerHTML=html}}
function nameLinks(x,n){return(x.n||[]).slice(0,n||3).map(function(p){return'<a href="#dop-'+slug(p)+'">'+esc(p)+"</a>"}).join(", ")}
/* ---------- Videos: a 16:9 cinema grid with a theater player ----------
   Every gathered YouTube/Vimeo story (cinematography stream and film press). Grid shows thumbnails only; a click
   opens Theater: one player (the only iframe on the page), the title and links, previous/next, and the rest of the
   list below as the playlist. #videos-<id> opens Theater on that video. Keys in Theater: j/k or ←/→, Esc back to Grid. */
var RL_FILTERS=[["all","All"],["talks","Interviews & Talks"],["light","Lighting & Gaffing"],["camera","Camera & Lenses"],["color","Color & Post"],["fest","Festivals & Roundtables"],["shorts","Shorts"]];
var PAUSE_SVG='<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1h2.2v8H2zM5.8 1H8v8H5.8z"/></svg>';
var RL_PAGE=24;
var rl={open:false,sig:"",filter:"all",ser:"",q:"",dop:"",arN:12,arch:false,arS:"new",arY:"",mode:"grid",list:[],shown:0,cur:-1,loading:false};
function vidUrlOf(x){return(x&&(x.vidUrl||x.u))||""}
function isVid(x){var vu=vidUrlOf(x);return x.m==="v"&&(!!ytId(vu)||!!vimeoId(vu))}
function isShort(x){var vu=vidUrlOf(x);return!!x.sh||/youtube\.com\/shorts\//.test(vu)}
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
function thumbOf(x){var y=ytId(vidUrlOf(x));return safeUrl(x.i)||(y?"https://i.ytimg.com/vi/"+y+"/hqdefault.jpg":"")}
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
  return groupSeries(byWords(byName(all,rl.dop),rl.q).filter(function(x){return rlMatch(x,rl.filter)}));
}
function rlCount(L){return L.reduce(function(a,x){return a+1+(x._ser?x._ser.items.length:0)},0)}
function renderReels(p){
  rl.open=true;
  var all=rlAll();loadWords(function(){if(ui.r.v==="reels")renderReels("")});loadMediaSummaries(function(){if(ui.r.v==="reels"){rl.sig="";renderReels("")}});
  if(p){rl.q="";rl.dop="";$("vq").value="";rl.want=""}else if(rl.want)p=rl.want;
  // A video from a cinematographer's page may be of the archive, or a recent one this list leaves out: it stands first
  if(p&&!all.some(function(x){return x.id===p})){
    var out=epById(p);
    if(out&&(isArch(out)?out.k==="Video":isVid(out))){if(!rl.extra||rl.extra.id!==p){rl.extra=out;rl.filter="all";rl.ser="";rl.sig=""}rl.want=""}
    else rl.want=/^arch-/.test(p)&&!WORDS.data?p:"";
  }else if(p)rl.extra=null;
  if(p&&all.some(function(x){return x.id===p})&&!rl.list.some(function(x){return x.id===p})){var px=all.find(function(x){return x.id===p});rl.filter=isShort(px)?"shorts":"all";rl.ser="";
    // a video folded into its series tile: open the series
    var ps=seriesOf(px);if(ps&&!rlBuild(all).some(function(x){return x.id===p}))rl.ser=ps.key}
  var serLabel="";if(rl.ser){var sx=groupSeries(all).find(function(x){return x._ser&&x._ser.key===rl.ser});serLabel=sx?sx._ser.label:""}
  var arch=archiveOf("Video",all),pool=byWords(byName(all,rl.dop),rl.q);
  fillSelect("vDop",dopOptions(all.concat(arch),rl.dop));
  $("rlChips").innerHTML=(rl.ser?'<button type="button" class="pill ser-on" data-vser="" aria-pressed="true" aria-label="Series: '+esc(serLabel)+'. Show all videos">Series · '+esc(serLabel)+' <span aria-hidden="true">✕</span></button>':"")+RL_FILTERS.map(function(f){var n=pool.filter(function(x){return rlMatch(x,f[0])}).length;return n||f[0]===rl.filter?'<button type="button" class="pill" data-rf="'+f[0]+'" aria-pressed="'+(!rl.ser&&rl.filter===f[0])+'">'+esc(f[1])+' <span class="n">'+n+"</span></button>":""}).join("");
  var sig=rl.filter+"|"+rl.ser+"|"+rl.q+"|"+rl.dop+"|"+loaded;
  if(rl.sig!==sig){rl.sig=sig;rl.list=rlBuild(all);if(rl.extra){if(rl.filter==="all"&&!rl.ser&&!rl.q&&!rl.dop)rl.list=[rl.extra].concat(rl.list.filter(function(x){return x.id!==rl.extra.id}));else rl.extra=null}rl.shown=0;$("rlFeed").innerHTML=""}
  $("rlSub").textContent=rl.list.length?plural(rlCount(rl.list),"video"):"";
  if(p){var k=rl.list.findIndex(function(x){return x.id===p});if(k>=0){rl.mode="theater";rl.cur=k}}
  if(rl.mode==="theater"&&rl.cur<0&&rl.list.length)rl.cur=0;
  rlModeBtns();
  if(p)rl.arch=false;
  var old=rl.ser?[]:byWords(byName(arch,rl.dop),rl.q);
  viewSwitch("rlViews",rl.arch,pool.filter(function(x){return rlMatch(x,"all")}).length,old.length,"From the archive");
  $("v-reels").classList.toggle("in-arch",rl.arch);
  ["rlChips","rlFeed"].forEach(function(id){$(id).hidden=rl.arch});
  rlArchive(old);
  if(rl.arch){rlStop();$("rlStage").hidden=true;$("rlMore").hidden=true;$("rlSub").textContent=plural(old.length,"older video","older videos");return}
  if(!rl.list.length){rlStop();$("rlStage").hidden=true;$("rlFeed").innerHTML='<p class="empty">'+(loaded?rl.q||rl.dop?"No recent videos match.":"No videos here yet.":"Loading videos…")+"</p>";$("rlMore").hidden=true;return}
  if(!rl.shown)rlMore(Math.max(RL_PAGE,rl.cur+1));
  // A click on a video elsewhere on the site starts it, as a click in the grid does; an address opened cold does not
  var go=!!p&&ui.playVid===p&&!!rl.list[rl.cur]&&rl.list[rl.cur].id===p;if(go)ui.playVid="";
  if(rl.mode==="theater")rlStage(go);else{rlStop();$("rlStage").hidden=true}
  rlMark();
}
function arVid(x){
  var th=thumbOf(x),y=arYear(x);
  return'<article class="vcard" data-ar="'+esc(x.id)+'"><button type="button" class="vthumb" data-arwatch="'+esc(x.id)+'" aria-label="'+esc("Play: "+x.t)+'">'+(th?'<img src="'+esc(th)+'" alt="" loading="lazy" decoding="async" width="480" height="270" referrerpolicy="no-referrer">':"")+'<span class="vplay">'+PLAY_SVG+'</span></button><div class="vbody"><div class="vsrc">'+esc([x.s||host(x.u),y||""].filter(Boolean).join(" · "))+arNew(x)+'</div><h3><button type="button" class="vtitle-btn" data-arwatch="'+esc(x.id)+'">'+esc(x.t)+'</button></h3><div class="vnames">'+nameLinks(x)+"</div>"+mediaSummaryHTML(x)+"</div></article>";
}
// Under the newest: a few older finds, or every match while the reader searches. In the archive view: all of it.
function rlArchive(L){
  var el=$("rlArch"),q=!!(rl.q||rl.dop),k=[rl.arch,rl.arS,rl.arY,rl.arN,rl.q,rl.dop,L.length].join("|");
  if(el.querySelector("iframe")&&el._k===k)return;el._k=k;
  if(!L.length){el.hidden=!rl.arch;el.innerHTML=rl.arch?'<p class="empty">'+(WORDS.data?q?"No older videos match.":"No older videos yet.":"Loading the archive…")+"</p>":"";return}
  el.hidden=false;
  if(!rl.arch&&!q){
    el.innerHTML='<h2 class="box-h hsec"><span>From the archive</span></h2><p class="march-n">Older videos with the cinematographers of the Watchlist, a new choice every day.</p><div class="vgrid">'+arPick(L,8).map(arVid).join("")+'</div><button type="button" class="more-btn" data-mview="arch">All '+plural(L.length,"older video","older videos")+"</button>";return;
  }
  var S=arSort(inSpan(L,rl.arch?rl.arY:""),rl.arch?rl.arS:"new");
  el.innerHTML=(rl.arch?'<h2 class="vh">From the archive</h2>'+arTools(L,rl.arS,rl.arY):'<h2 class="box-h hsec"><span>From the archive <i class="n">'+L.length+"</i></span></h2>")+'<div class="vgrid">'+S.slice(0,rl.arN).map(arVid).join("")+"</div>"
    +(S.length>rl.arN?'<button type="button" class="more-btn" data-armore="v">Show more ('+(S.length-rl.arN)+")</button>":"");
}
// An archive video plays in its own tile, one at a time
function arWatch(id){
  var b=document.querySelector('[data-arwatch="'+id+'"]'),x=archiveAll().filter(function(y){return y.id===id})[0];if(!b||!x)return;
  var thBtn=b.classList.contains("vthumb")?b:(b.closest(".vcard")&&b.closest(".vcard").querySelector(".vthumb[data-arwatch]"));
  if(!thBtn)return;
  plPause();
  document.querySelectorAll("#rlArch .vthumb.on").forEach(function(e){e.outerHTML=e._was});vpOff();
  var d=document.createElement("div");d.className="vthumb on";d._was=thBtn.outerHTML;d.innerHTML=reelFrame(x);thBtn.replaceWith(d);vpMount(d.firstChild,x,d);d.firstChild.focus();
}
function reelHTML(x,i){
  var th=thumbOf(x),S=x._ser&&x._ser.items.length?x._ser:null;
  var names=(x.n||[]).slice(0,2).map(function(n){return'<a href="#dop-'+slug(n)+'">'+esc(n)+"</a>"}).join(", ");
  return'<article class="vcard" data-i="'+i+'" data-id="'+esc(x.id)+'"><button type="button" class="vthumb" data-rgo="'+i+'" data-gen="'+esc(genPic(x))+'" aria-label="Play: '+esc(tt(x))+'">'+(th?'<img src="'+esc(th)+'" alt="" loading="lazy" decoding="async" width="480" height="270" referrerpolicy="no-referrer">':"")+(isShort(x)&&!S?'<span class="vtag">Short</span>':"")+(S?'<span class="vtag vser-n">'+esc(plural(S.items.length+1,"video"))+"</span>":"")+'<span class="vplay">'+PLAY_SVG+'</span></button><div class="vbody"><div class="vsrc">'+esc(rlSrc(x))+'</div><h3><button type="button" class="vtitle-btn" data-rgo="'+i+'">'+esc(tt(x))+"</button></h3>"+(names?'<div class="vnames">'+names+"</div>":"")+(S?'<button type="button" class="vser" data-vser="'+esc(S.key)+'">Series · '+esc(S.label)+" · all "+esc(String(S.items.length+1))+" ›</button>":"")+mediaSummaryHTML(x)+"</div></article>";
}
function rlMore(n){
  var feed=$("rlFeed"),html="",end=Math.min(n,rl.list.length);
  for(var i=rl.shown;i<end;i++)html+=reelHTML(rl.list[i],i);
  if(html)feed.insertAdjacentHTML("beforeend",html);
  rl.shown=Math.max(rl.shown,end);
  var b=$("rlMore");b.hidden=rl.shown>=rl.list.length&&!olderDayKeys().length;b.disabled=false;b.textContent="Show more";
}
function reelFrame(x){
  var vu=vidUrlOf(x),y=ytId(vu),v=y?null:vimeoId(vu),src;
  if(y)src="https://www.youtube-nocookie.com/embed/"+y+"?autoplay=1&playsinline=1&rel=0&modestbranding=1&enablejsapi=1&origin="+encodeURIComponent(location.origin)+YT_CC;
  else src="https://player.vimeo.com/video/"+v.id+"?autoplay=1&playsinline=1&dnt=1&title=0&byline=0&portrait=0"+VM_CC+(v.h?"&h="+v.h:"");
  return'<iframe class="rl-frame" src="'+esc(src)+'" title="'+esc(tt(x))+'" allow="autoplay; encrypted-media; picture-in-picture; fullscreen; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
}
// Theater: the chosen video above the list. play=true starts it (a click); otherwise it shows the still with a play button.
function rlStage(play){
  var x=rl.list[rl.cur],st=$("rlStage");if(!x){st.hidden=true;return}
  var th=thumbOf(x),vu=safeUrl(vidUrlOf(x)),artUrl=safeUrl(x.srcArticle||(x.vidUrl&&x.u&&x.u!==x.vidUrl?x.u:"")),names=(x.n||[]).map(function(n){return'<a href="#dop-'+slug(n)+'">'+esc(n)+"</a>"}).join(", ");
  if(st.getAttribute("data-id")!==x.id||play){
    rlStop();
    st.setAttribute("data-id",x.id);
    st.innerHTML='<div class="vscreen" data-gen="'+esc(genPic(x))+'">'+(play?reelFrame(x):(th?'<img src="'+esc(th)+'" alt="" width="1280" height="720" referrerpolicy="no-referrer">':"")+'<button type="button" class="vplay big" data-rplay="1" aria-label="Play: '+esc(tt(x))+'">'+PLAY_SVG+"</button>")+'</div><div class="vinfo"><div class="vsrc">'+esc(rlSrc(x))+'</div><h2>'+esc(tt(x))+"</h2>"+(names?'<div class="vnames">'+names+"</div>":"")+(x._ser&&x._ser.items.length?'<button type="button" class="vser" data-vser="'+esc(x._ser.key)+'">Series · '+esc(x._ser.label)+" · all "+esc(String(x._ser.items.length+1))+" ›</button>":"")+'<div class="vacts"><button type="button" data-rstep="-1"'+(rl.cur<=0?" disabled":"")+'>← Previous</button><button type="button" data-rstep="1"'+(rl.cur>=rl.list.length-1&&!olderDayKeys().length?" disabled":"")+'>Next →</button>'+(vu?'<a href="'+esc(vu)+'" target="_blank" rel="noopener noreferrer">Open on '+esc(host(vu))+" ↗</a>":"")+(artUrl?'<a class="vsrc-art" href="'+esc(artUrl)+'" target="_blank" rel="noopener noreferrer">Read source article ↗</a>':"")+"</div>"+mediaSummaryHTML(x)+"</div>";
    if(play)vpMount(st.querySelector("iframe"),x,st.querySelector(".vscreen"));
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
function rlStop(){vpOff($("rlStage"));document.querySelectorAll("#rlStage .rl-frame").forEach(function(f){try{f.src="about:blank"}catch(e){}f.remove()})}
function rlClose(){rlSetMode("grid")}
function rlLeave(){
  if(!rl.open)return;
  rl.open=false;rlStop();vpOff();if($("rlArch").querySelector("iframe")){$("rlArch").innerHTML="";$("rlArch")._k=""}var st=$("rlStage");st.hidden=true;st.removeAttribute("data-id");st.innerHTML="";
}
function rlGo(d){
  var i=rl.cur+d;
  if(i<0)return;
  if(i>=rl.list.length){rlExtend().then(function(){if(rl.list[i])rlPlay(i)});return}
  rlPlay(i);
}

/* ---------- podcasts and the Dual-Engine Unified Player (HTML5 Audio + YouTube IFrame API) ----------
   One persistent sticky player across tabs: plays both direct .mp3/.m4a audio and YouTube-hosted video podcasts
   through unified controls (Play/Pause, -15s/+15s, scrub bar, 1x/1.25x/1.5x/2x speed, Key Takeaways & Transcript). */
var POS_KEY="dopGazette.pos.v1",PL_KEY="dopGazette.player.v1",RATES=[1,1.25,1.5,2];
var pl={x:null,engine:"audio",yt:null,ytId:"",ytPlaying:false,ytTimer:0,ytOpen:false,takeOpen:false,seekTo:0,saved:0,rate:1,drag:false};
var ytApiCallbacks=[],ytApiLoading=false;
function ensureYtApi(cb){
  if(typeof window==="undefined")return;
  if(window.YT&&window.YT.Player){cb();return}
  ytApiCallbacks.push(cb);
  if(ytApiLoading)return;
  ytApiLoading=true;
  var prev=window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady=function(){
    if(typeof prev==="function")try{prev()}catch(e){}
    var q=ytApiCallbacks.slice();ytApiCallbacks=[];
    q.forEach(function(fn){try{fn()}catch(e){}});
  };
  var s=document.createElement("script");s.src="https://www.youtube.com/iframe_api";s.async=true;document.head.appendChild(s);
}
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
function podYtId(x){return x?ytId(x.vidUrl||x.u||""):""}
function canPlay(x){return!!(x&&(httpsUrl(x.au)||podYtId(x)))}
function epKey(x){return norm(String(x.te||x.t||"").split(/\s[|–—]\s/)[0]).replace(/\s+/g," ").trim()}
var POD_SHOW=/\bpodcast\b|\bteam deakins\b|\bgo creative show\b|\bthe kodakery\b/i;
function isPod(x){return x.m==="a"||(x.k==="Podcast"&&!(x.fz&&x.m==="t"))||(!isShort(x)&&POD_SHOW.test(String(x.s||""))&&!/\b(?:trailer|teaser|promo)\b/i.test(tt(x)))}
function podKey(x){return norm(tt(x)).replace(/[^\p{L}\p{N}]+/gu," ").trim().slice(0,60)}
function epById(id){return(/^arch-/.test(id)?archiveAll().filter(function(x){return x.id===id})[0]:findFeed(id))||(pl.x&&pl.x.id===id?pl.x:null)||(rdItem&&rdItem.id===id?rdItem:null)}
function plSnap(x){return{id:x.id,t:x.t,te:x.te,tr:x.tr,s:x.s,i:x.i,au:x.au,vidUrl:x.vidUrl||"",du:x.du,u:x.u,k:x.k,m:x.m,l:x.l,at:x.at,p:x.p,n:x.n}}
function plStore(){try{if(pl.x)localStorage.setItem(PL_KEY,JSON.stringify(plSnap(pl.x)));else localStorage.removeItem(PL_KEY)}catch(e){}}
function plCurTime(){
  if(pl.engine==="yt"){try{return pl.yt&&pl.yt.getCurrentTime?Number(pl.yt.getCurrentTime())||0:0}catch(e){return 0}}
  var a=$("plAudio");return a?(a.currentTime||0):0;
}
function plDuration(){
  if(pl.engine==="yt"){try{return pl.yt&&pl.yt.getDuration?Number(pl.yt.getDuration())||0:0}catch(e){return 0}}
  var a=$("plAudio");return a?(a.duration||0):0;
}
function plIsPlaying(){
  if(!pl.x)return false;
  if(pl.engine==="yt")return!!pl.ytPlaying;
  var a=$("plAudio");return!!(a&&!a.paused);
}
function plPause(){
  var a=$("plAudio");if(a&&!a.paused)a.pause();
  if(pl.yt&&pl.ytPlaying){try{pl.yt.pauseVideo()}catch(e){}pl.ytPlaying=false;plSync()}
}
function plDestroyYt(){
  if(pl.ytTimer){clearInterval(pl.ytTimer);pl.ytTimer=0}
  if(pl.yt){try{pl.yt.destroy()}catch(e){}pl.yt=null}
  pl.ytId="";pl.ytPlaying=false;
  var w=$("plYtWrap");if(w){w.hidden=true;w.innerHTML='<div id="plYtFrame"></div>'}
}
function plStartYtPoll(){
  if(pl.ytTimer)clearInterval(pl.ytTimer);
  pl.ytTimer=setInterval(function(){
    if(pl.engine!=="yt"||!pl.yt){clearInterval(pl.ytTimer);pl.ytTimer=0;return}
    plTimes();
    if(pl.x&&Date.now()-pl.saved>5000){pl.saved=Date.now();plSavePos()}
  },500);
}
function plMountYt(yid,seekSec,auto){
  plDestroyYt();
  pl.ytId=yid;
  var w=$("plYtWrap");if(w)w.hidden=!pl.ytOpen;
  ensureYtApi(function(){
    if(pl.engine!=="yt"||pl.ytId!==yid)return;
    var mount=$("plYtFrame");if(!mount)return;
    pl.yt=new window.YT.Player(mount,{
      height:"180",width:"320",videoId:yid,
      playerVars:{autoplay:auto?1:0,playsinline:1,controls:0,rel:0,modestbranding:1,origin:location.origin},
      events:{
        onReady:function(ev){
          try{
            ev.target.setPlaybackRate(pl.rate);
            if(seekSec>0)ev.target.seekTo(seekSec,true);
            if(auto)ev.target.playVideo();
          }catch(e){}
          plTimes();plSync();
        },
        onStateChange:function(ev){
          var st=ev.data;
          pl.ytPlaying=st===1;
          if(st===1)plStartYtPoll();
          else if(st===2){plSavePos();if(ui.r.v==="pods")renderPods()}
          else if(st===0){if(pl.x)posPut(pl.x.id,plDuration(),plDuration(),true);if(ui.r.v==="pods")renderPods()}
          plTimes();plSync();
        },
        onError:function(){plErr(new Error("yt"))}
      }
    });
  });
}
function plShow(x){
  var art=$("plArt"),ai=safeUrl(x.i)||(podYtId(x)?"https://i.ytimg.com/vi/"+podYtId(x)+"/hqdefault.jpg":"");
  if(ai){if(!art){art=document.createElement("img");art.className="pl-art";art.id="plArt";art.alt="";art.referrerPolicy="no-referrer";$("player").prepend(art)}art.src=ai}else if(art)art.remove();
  $("plTitle").textContent=tt(x);$("plTitle").href=mHref(x);$("plShow").textContent=x.s||"Podcast";
  var su=safeUrl(x.u);$("plSrc").hidden=true;if(su&&su!==x.au)$("plSrc").href=su;else $("plSrc").removeAttribute("href");
  var vb=$("plVid");if(vb){vb.hidden=pl.engine!=="yt";vb.setAttribute("aria-pressed",String(pl.ytOpen))}
  var tb=$("plTake"),tp=$("plTakePanel"),ms=mediaSummaryOf(x);
  if(tb){tb.hidden=!ms;tb.setAttribute("aria-pressed",String(pl.takeOpen&&!!ms))}
  if(tp){
    if(ms&&pl.takeOpen){tp.innerHTML=mediaSummaryHTML(x).replace("<details class=\"msum\">","<details class=\"msum\" open>");tp.hidden=false}
    else{tp.hidden=true;tp.innerHTML="";pl.takeOpen=false}
  }
  $("player").hidden=false;document.body.classList.add("has-player");
}
function playEp(x,auto){
  var a=$("plAudio");if(!canPlay(x))return;
  var hasAu=!!httpsUrl(x.au),yid=hasAu?"":podYtId(x);
  var nextEng=hasAu?"audio":"yt";
  if(pl.x&&pl.x.id===x.id){
    if(nextEng==="audio"&&a.getAttribute("src")){if(a.paused)a.play().catch(plErr);else a.pause();return}
    if(nextEng==="yt"&&pl.yt){plToggle();return}
  }
  plSavePos();
  pl.x=x;pl.engine=nextEng;pl.takeOpen=false;
  var p=posGet(x.id);pl.seekTo=p&&!p.done&&p.t>15?p.t:0;
  if(nextEng==="audio"){
    plDestroyYt();
    a.removeAttribute("crossorigin");a.src=httpsUrl(x.au);a.playbackRate=pl.rate;
    plShow(x);plStore();plMedia();plTimes();
    if(auto!==false)a.play().catch(plErr);
  }else{
    a.pause();a.removeAttribute("src");try{a.load()}catch(e){}
    pl.ytOpen=false;
    plShow(x);plStore();plMedia();plTimes();
    plMountYt(yid,pl.seekTo,auto!==false);
  }
  plSync();
}
function plToggle(){
  if(!pl.x)return;
  if(pl.engine==="yt"){
    if(!pl.yt){plMountYt(podYtId(pl.x),pl.seekTo,true);return}
    try{if(pl.ytPlaying)pl.yt.pauseVideo();else pl.yt.playVideo()}catch(e){}
    return;
  }
  var a=$("plAudio");
  if(a.paused){if(pl.seekTo&&!a.currentTime&&a.readyState<1)a.preload="metadata";a.play().catch(plErr)}
  else a.pause();
}
function plCycleRate(){
  pl.rate=RATES[(RATES.indexOf(pl.rate)+1)%RATES.length];
  if(pl.engine==="yt"){try{if(pl.yt&&pl.yt.setPlaybackRate)pl.yt.setPlaybackRate(pl.rate)}catch(e){}}
  else $("plAudio").playbackRate=pl.rate;
  $("plRate").textContent=pl.rate+"×";$("plRate").setAttribute("aria-label","Change playback speed: "+pl.rate+"×");
}
function plSeekFrac(frac){
  var d=plDuration();if(!d)return;
  var to=Math.max(0,Math.min(d-1,frac*d));
  if(pl.engine==="yt"){try{if(pl.yt&&pl.yt.seekTo)pl.yt.seekTo(to,true)}catch(e){}}
  else $("plAudio").currentTime=to;
  plTimes();
}
function plToggleVideo(){
  if(pl.engine!=="yt")return;
  pl.ytOpen=!pl.ytOpen;
  var w=$("plYtWrap"),b=$("plVid");
  if(w)w.hidden=!pl.ytOpen;
  if(b)b.setAttribute("aria-pressed",String(pl.ytOpen));
}
function plToggleTakeaways(){
  if(!pl.x)return;
  var ms=mediaSummaryOf(pl.x),tp=$("plTakePanel"),tb=$("plTake");
  if(!ms||!tp||!tb)return;
  pl.takeOpen=!pl.takeOpen;
  tb.setAttribute("aria-pressed",String(pl.takeOpen));
  if(pl.takeOpen){tp.innerHTML=mediaSummaryHTML(pl.x).replace('<details class="msum">','<details class="msum" open>');tp.hidden=false}
  else{tp.hidden=true;tp.innerHTML=""}
}
function plErr(e){if(e&&(e.name==="NotAllowedError"||e.name==="AbortError"))return;var s=$("plSrc");if(s&&s.getAttribute("href"))s.hidden=false;toast("This episode could not be played here. "+(s&&s.getAttribute("href")?"Use “Listen on the source” in the player.":"Open the story to listen on the source."))}
function plSavePos(){var t=plCurTime(),d=plDuration();if(pl.x&&t>0)posPut(pl.x.id,t,d||0,d&&t>d-30)}
function plTimes(){var d=plDuration(),t=plCurTime();$("plCur").textContent=fmtT(t);$("plDur").textContent=d?fmtT(d):(pl.x&&pl.x.du)||"0:00";$("plRange").setAttribute("aria-valuetext",fmtT(t)+(d?" of "+fmtT(d):""));if(!pl.drag)$("plRange").value=d?Math.round(t/d*1000):0}
function plSync(){
  var id=pl.x&&pl.x.id,on=plIsPlaying();
  var b=$("plPlay");b.innerHTML=on?PAUSE_SVG:PLAY_SVG;b.setAttribute("aria-label",on?"Pause":"Play");b.classList.toggle("paused",!on);
  document.querySelectorAll("[data-play]").forEach(function(el){
    var me=on&&el.getAttribute("data-play")===id;
    el.setAttribute("aria-pressed",String(me));
    if(el.classList.contains("ep-title-btn")||el.classList.contains("ep-art-btn"))return;
    if(el.classList.contains("pod-play"))el.innerHTML=(me?PAUSE_SVG+" Pause":PLAY_SVG+" Play episode");
    else{el.innerHTML=me?PAUSE_SVG:PLAY_SVG;el.setAttribute("aria-label",me?"Pause":"Play")}
  });
  if("mediaSession" in navigator)try{navigator.mediaSession.playbackState=on?"playing":"paused"}catch(e){}
}
function plSkip(s){
  if(!pl.x)return;
  var d=plDuration()||1e9,to=Math.max(0,Math.min(d-1,plCurTime()+s));
  if(pl.engine==="yt"){try{if(pl.yt&&pl.yt.seekTo)pl.yt.seekTo(to,true)}catch(e){}}
  else{var a=$("plAudio");if(!a.getAttribute("src"))return;a.currentTime=to}
  plTimes();
}
function plMedia(){
  if(!("mediaSession" in navigator)||!pl.x||typeof MediaMetadata==="undefined")return;
  try{
    var img=safeUrl(pl.x.i);
    navigator.mediaSession.metadata=new MediaMetadata({title:tt(pl.x),artist:pl.x.s||"Podcast",album:"The DoP Gazette",artwork:img?[{src:img,sizes:"512x512"}]:[]});
    [["play",function(){if(!plIsPlaying())plToggle()}],["pause",function(){if(plIsPlaying())plToggle()}],["seekbackward",function(){plSkip(-15)}],["seekforward",function(){plSkip(15)}],["seekto",function(d){if(d&&d.seekTime!=null){var dur=plDuration();if(dur)plSeekFrac(d.seekTime/dur)}}]].forEach(function(h){try{navigator.mediaSession.setActionHandler(h[0],h[1])}catch(e){}});
  }catch(e){}
}
function plClose(){var a=$("plAudio");plSavePos();a.pause();a.removeAttribute("src");try{a.load()}catch(e){}plDestroyYt();pl.x=null;pl.takeOpen=false;var tp=$("plTakePanel");if(tp){tp.hidden=true;tp.innerHTML=""}plStore();$("player").hidden=true;document.body.classList.remove("has-player");plSync()}
function plRestore(){
  var x=null;try{x=JSON.parse(localStorage.getItem(PL_KEY)||"null")}catch(e){}
  if(!x||!canPlay(x))return;
  pl.x=x;pl.engine=httpsUrl(x.au)?"audio":"yt";
  var p=posGet(x.id);pl.seekTo=p&&!p.done?p.t:0;
  if(pl.engine==="audio"){var a=$("plAudio");a.preload="none";a.removeAttribute("crossorigin");a.src=httpsUrl(x.au)}
  plShow(x);plMedia();$("plCur").textContent=fmtT(pl.seekTo);$("plDur").textContent=p&&p.d?fmtT(p.d):x.du||"";if(p&&p.d)$("plRange").value=Math.round(pl.seekTo/p.d*1000);
  plSync();
}
function epHTML(x){
  var p=posGet(x.id),done=!!(p&&p.done),pct=p&&p.d&&!done?Math.min(100,Math.round(p.t/p.d*100)):0,t=ft(x),yid=podYtId(x),img=safeUrl(x.i)||(yid?"https://i.ytimg.com/vi/"+yid+"/hqdefault.jpg":""),play=canPlay(x),on=play&&pl.x&&pl.x.id===x.id&&plIsPlaying();
  var act=play?'<button type="button" class="ep-play" data-play="'+esc(x.id)+'" aria-pressed="'+(on?"true":"false")+'" aria-label="'+(on?"Pause":"Play")+'">'+(on?PAUSE_SVG:PLAY_SVG)+"</button>":"";
  var art=play&&img?'<button type="button" class="ep-art ep-art-btn" data-play="'+esc(x.id)+'" aria-pressed="'+(on?"true":"false")+'" aria-label="Play: '+esc(tt(x))+'"><img src="'+esc(img)+'" alt="" loading="lazy" referrerpolicy="no-referrer"></button>':(img?'<img class="ep-art" src="'+esc(img)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'<span class="ep-art" aria-hidden="true"></span>');
  var heading=play?'<button type="button" class="vtitle-btn ep-title-btn" data-play="'+esc(x.id)+'" aria-pressed="'+(on?"true":"false")+'">'+esc(tt(x))+"</button>":'<a href="'+(isArch(x)?esc(x.u)+'" target="_blank" rel="noopener noreferrer':readHref(x))+'">'+esc(tt(x))+"</a>";
  return'<article class="ep'+(done?" done":"")+'">'+art+'<div class="ep-main"><div class="ep-show">'+esc(x.s||"Podcast")+(t?" · "+esc(timeShort(t)):"")+(x.du?" · "+esc(x.du):"")+(yid&&!httpsUrl(x.au)?" · YouTube audio":"")+(done?" · Played":pct?" · "+pct+"% heard":"")+'</div><h3>'+heading+"</h3>"+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+(pct?'<div class="ep-bar" aria-hidden="true"><i style="width:'+pct+'%"></i></div>':"")+mediaSummaryHTML(x)+"</div>"+act+"</article>";
}
// One episode of the archive: plays directly in the unified player (audio or YouTube) or Apple embed
function arHTML(x){
  var on=canPlay(x)&&pl.x&&pl.x.id===x.id&&plIsPlaying(),em=!canPlay(x)&&appleEmbed(x.u);
  var act=canPlay(x)?'<button type="button" class="ep-play" data-play="'+esc(x.id)+'" aria-pressed="'+(on?"true":"false")+'" aria-label="'+(on?"Pause":"Play")+'">'+(on?PAUSE_SVG:PLAY_SVG)+"</button>":em?'<button type="button" class="ep-play" data-arplay="'+esc(x.id)+'" aria-pressed="false" aria-label="'+esc("Play: "+x.t)+'">'+PLAY_SVG+"</button>":'<a class="ep-ext" href="'+esc(x.u)+'" target="_blank" rel="noopener noreferrer">Listen ↗<small>'+esc(host(x.u))+"</small></a>";
  var heading=canPlay(x)?'<button type="button" class="vtitle-btn ep-title-btn" data-play="'+esc(x.id)+'" aria-pressed="'+(on?"true":"false")+'">'+esc(x.t)+"</button>":em?'<button type="button" class="vtitle-btn ep-title-btn" data-arplay="'+esc(x.id)+'" aria-pressed="false">'+esc(x.t)+"</button>":'<a href="'+esc(x.u)+'" target="_blank" rel="noopener noreferrer">'+esc(x.t)+"</a>";
  var d=Date.parse(x.p);
  return'<article class="ep ar" data-ar="'+esc(x.id)+'"><div class="ep-main"><div class="ep-show">'+esc([x.s||"Podcast",isNaN(d)?String(x.p||""):new Intl.DateTimeFormat("en-GB",{month:"short",year:"numeric"}).format(new Date(d))].filter(Boolean).join(" · "))+arNew(x)+'</div><h3>'+heading+'</h3><div class="vnames">'+nameLinks(x)+"</div>"+mediaSummaryHTML(x)+"</div>"+act+"</article>";
}
// Apple's player for one archive episode, under its row; one at a time
function arPlay(id,hostRow){
  var row=hostRow||document.querySelector('[data-ar="'+id+'"]'),x=epById(id),open=row&&row.querySelector(".ar-em");
  document.querySelectorAll("[data-ar] .ar-em").forEach(function(e){e.closest("[data-ar]").querySelectorAll("[data-arplay]").forEach(function(b){b.setAttribute("aria-pressed","false")});if(e._off)e._off();e.remove()});
  if(!row||!x||open)return;
  if(hostRow)row.setAttribute("data-ar",id);
  plPause();
  row.insertAdjacentHTML("beforeend",'<div class="ar-em"><iframe src="'+esc(appleEmbed(x.u))+'" title="'+esc(x.t)+'" height="175" loading="lazy" allow="autoplay *; encrypted-media *" sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-top-navigation-by-user-activation"></iframe></div>');
  row.querySelectorAll("[data-arplay]").forEach(function(b){b.setAttribute("aria-pressed","true")});
  capMount(row.querySelector(".ar-em"),x);
}
// The newest episodes under the days they came out: today, this week, then month by month
function epGroups(L){
  var now=Date.now(),last="";
  return L.map(function(x){
    var t=ft(x),d=new Date(t),g=!t?"Undated":now-t<864e5?"Today":now-t<7*864e5?"This week":new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric"}).format(d);
    var h=g!==last?'<h3 class="dayh">'+esc(g)+"</h3>":"";last=g;return h+epHTML(x).replace("<h3>","<h4>").replace("</h3>","</h4>");
  }).join("");
}
function renderPods(){
  loadWords(function(){if(ui.r.v==="pods")renderPods()});loadMediaSummaries(function(){if(ui.r.v==="pods")renderPods()});
  // Only playable episodes (direct audio URL or YouTube audio) appear in Podcasts — zero "Listen in the story" cards
  var all=dedupeStories(everyAll().filter(function(x){return isPod(x)&&canPlay(x)&&!offTopic(x)}),D.dupMap,D.dupGroups),cnt={};
  // One row per episode: direct audio before YouTube audio
  var ep={},rk=function(x){return httpsUrl(x.au)?0:1};
  all.forEach(function(x){var k=(x.s||"")+"|"+podKey(x);if(!ep[k]||rk(x)<rk(ep[k]))ep[k]=x});
  all=all.filter(function(x){return ep[(x.s||"")+"|"+podKey(x)]===x});
  var arch=archiveOf("Podcast",all),both=all.concat(arch),dop=ui.pd||"";
  both.forEach(function(x){var k=x.s||"Podcast";cnt[k]=(cnt[k]||0)+1});
  if(ui.pf!==ALL&&!cnt[ui.pf]&&WORDS.data)ui.pf=ALL;
  var now={};all.forEach(function(x){now[x.s||"Podcast"]=1});
  var opt=function(k){return'<option value="'+esc(k)+'"'+(k===ui.pf?" selected":"")+">"+esc(k)+" ("+cnt[k]+")</option>"},names=function(f){return Object.keys(cnt).filter(f).sort(function(a,b){return a.localeCompare(b,"en")})};
  var A=names(function(k){return now[k]}),B=names(function(k){return!now[k]&&(cnt[k]>1||k===ui.pf)});
  fillSelect("podShow",'<option value="'+esc(ALL)+'">All shows</option><optgroup label="New episodes">'+A.map(opt).join("")+"</optgroup>"+(B.length?'<optgroup label="In the archive">'+B.map(opt).join("")+"</optgroup>":""));$("podShow").value=ui.pf;
  fillSelect("podDop",dopOptions(both,dop));$("podDop").value=dop;
  var pass=function(L){return byWords(byName(L,dop),ui.pq).filter(function(x){return ui.pf===ALL||(x.s||"Podcast")===ui.pf})};
  var list=pass(all),old=pass(arch),pos=posAll(),plain=ui.pf===ALL&&!ui.pq&&!dop;
  var resume=plain?all.concat(arch).filter(function(x){var q=pos[x.id];return q&&!q.done&&q.t>30&&canPlay(x)}).sort(function(a,b){return pos[b.id].at-pos[a.id].at}).slice(0,3):[];
  $("podResume").innerHTML=resume.length?'<h2 class="box-h mt"><span>Continue listening</span></h2>'+resume.map(epHTML).join(""):"";
  var inA=ui.pv==="arch";
  viewSwitch("podViews",inA,list.length,old.length,"From the archive");
  $("podSub").textContent=inA?plural(old.length,"older episode","older episodes"):loaded?plural(list.length,"new episode","new episodes"):"";
  ["podList","podResume"].forEach(function(id){$(id).hidden=inA});
  $("podList").innerHTML=list.length?epGroups(list.slice(0,ui.plim)):'<p class="empty">'+(loaded?plain?"No playable episodes in the days loaded.":"No new episodes match.":"Loading episodes…")+"</p>";
  var more=$("podMore"),older=olderDayKeys();
  if(list.length>ui.plim){more.hidden=false;more.disabled=false;more.textContent="Show more"}
  else if(older.length){more.hidden=false;more.disabled=!!dayPromises[older[0]];more.textContent=more.disabled?"Loading…":"Load older episodes"}
  else more.hidden=true;
  if(inA)more.hidden=true;
  var el=$("podArch"),n=ui.arN||15,k=[ui.pf,ui.pq,dop,n,inA,ui.arS||"",ui.arY||"",old.length].join("|"),h4=function(x){return arHTML(x).replace("<h3>","<h4>").replace("</h3>","</h4>")};
  if(el.querySelector(".ar-em")&&el._k===k)return;
  el._k=k;
  if(!old.length){el.hidden=!inA;el.innerHTML=inA?'<p class="empty">'+(WORDS.data?"No older episodes match.":"Loading the archive…")+"</p>":"";return}
  el.hidden=false;
  if(!inA&&plain){
    el.innerHTML='<h2 class="box-h hsec"><span>From the archive</span></h2><p class="march-n">Older interviews with the cinematographers of the Watchlist, a new choice every day.</p>'+arPick(old,8).map(h4).join("")+'<button type="button" class="more-btn" data-mview="arch">All '+plural(old.length,"older episode","older episodes")+"</button>";return;
  }
  var S=inA?arSort(inSpan(old,ui.arY),ui.arS):old,yr="",byF=inA&&ui.arS==="found";
  el.innerHTML=(inA?'<h2 class="vh">From the archive</h2>'+arTools(old,ui.arS||"new",ui.arY||""):'<h2 class="box-h hsec"><span>From the archive <i class="n">'+old.length+"</i></span></h2>")
    +S.slice(0,n).map(function(x){var y=byF?"":String(arYear(x)||"Undated"),h=y!==yr?'<h3 class="dayh">'+esc(y)+"</h3>":"";yr=y;return h+h4(x)}).join("")
    +(S.length>n?'<button type="button" class="more-btn" data-armore="p">Show more ('+(S.length-n)+")</button>":"");
}

export { arItem, archiveAll, arPlay, arWatch, RL_FILTERS, PAUSE_SVG, rl, rlAll, vidUrlOf, isVid, isShort, rlMatch, thumbOf, renderReels, reelHTML, rlMore, reelFrame, rlStage, rlPlay, rlSetMode, rlShowMore, rlExtend, rlStop, rlClose, rlLeave, rlGo, POS_KEY, PL_KEY, RATES, pl, posAll, posGet, posPut, fmtT, podYtId, canPlay, isPod, podKey, epById, plSnap, plStore, plShow, playEp, plToggle, plPause, plCycleRate, plSeekFrac, plToggleVideo, plToggleTakeaways, plCurTime, plDuration, plIsPlaying, plErr, plSavePos, plTimes, plSync, plSkip, plMedia, plClose, plRestore, epHTML, renderPods };
