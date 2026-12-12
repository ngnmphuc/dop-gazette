/* ---------- Torrent (#torrent) ----------
   Curated notable films (festivals, awards, Watchlist DoPs, box-office winners, and critically/audience acclaimed
   releases) with official VOD / Blu-ray dates and direct search links for torrents and EN/VI subtitles. */
import { $, G, dm, esc, getJSON, safeUrl, when } from "./state.js?v=9cecf82";
import { HOME_VIDEO_CONFIG, TORRENT_LINKS, SUBTITLE_LINKS, fillLink } from "./homevideoconfig.js?v=9cecf82";

var HV={data:null,err:false,loading:false,wait:[]};
var SEEN_KEY="dopGazette.torrentSeen";
var CAT_LABEL={blockbuster:"Box Office",acclaimed:"Acclaimed",awards:"Awards",festival:"Festival",watchlist_dop:"Watchlist DoP"};
function todayStr(){return new Date(Date.now()+7*3600000).toISOString().slice(0,10)}
function getSeen(){try{return localStorage.getItem(SEEN_KEY)||""}catch(e){return""}}
function setSeen(d){try{localStorage.setItem(SEEN_KEY,d)}catch(e){}}
function loadHV(done){
  if(done)HV.wait.push(done);
  if(HV.data||HV.loading){if(HV.data)flush();return}
  HV.loading=true;HV.err=false;
  getJSON(HOME_VIDEO_CONFIG.dataUrl).then(function(v){if(!v||!Array.isArray(v.films))throw new Error("bad");HV.data=v},function(){HV.err=true}).then(function(){HV.loading=false;flush()});
}
function flush(){var w=HV.wait;HV.wait=[];w.forEach(function(f){try{f()}catch(e){}})}
function availDate(f,today){return[f.vod,f.disc].filter(function(r){return r&&r.date&&r.date<=today}).map(function(r){return r.date}).sort()[0]||""}
function nextDate(f,today){return[f.vod,f.disc].filter(function(r){return r&&r.date&&r.date>today}).map(function(r){return r.date}).sort()[0]||""}
function newCount(seen,today){
  if(!HV.data)return 0;
  var from=seen||new Date(Date.parse(today+"T00:00:00Z")-7*86400000).toISOString().slice(0,10);
  return HV.data.films.filter(function(f){var a=availDate(f,today);return a&&a>from}).length;
}
function hvInitBadge(onChange){
  setTimeout(function(){loadHV(function(){var n=newCount(getSeen(),todayStr());if(n!==G.hvNew){G.hvNew=n;onChange()}})},3000);
}
function fmtDate(d){if(!d)return"";var p=d.split("-");return dm(new Date(Date.UTC(+p[0],+p[1]-1,+p[2])))}
var TYPE={SVOD:"Streaming",PVOD:"Digital"};
function pills(f,today){
  var out=[];
  if(f.vod&&f.vod.date){var v=f.vod.date<=today;out.push('<span class="hv-p'+(v?" on":"")+'">VOD · '+(v?"Released "+esc(fmtDate(f.vod.date)):esc(fmtDate(f.vod.date)))+(f.vod.type?" · "+esc(TYPE[f.vod.type]||f.vod.type):"")+"</span>")}
  if(f.disc&&f.disc.date){var d=f.disc.date<=today;out.push('<span class="hv-p'+(d?" on":"")+'">'+esc((f.disc.fmt&&f.disc.fmt.length?f.disc.fmt.join(" / "):"Blu-ray"))+" · "+(d?"Out "+esc(fmtDate(f.disc.date)):esc(fmtDate(f.disc.date)))+"</span>")}
  if(!out.length)out.push('<span class="hv-p">Release date TBA</span>');
  return out.join("");
}
function links(L,f){return L.map(function(t){var l=fillLink(t,f);return l?'<a href="'+esc(l.href)+'" target="_blank" rel="noopener noreferrer">'+esc(l.label)+" ↗</a>":""}).join("")}
function card(f,today,seen){
  var a=availDate(f,today),isNew=a&&a>seen&&seen;
  var img=safeUrl(f.img||"");
  var catTags=(f.cats||[]).filter(function(c){return c==="blockbuster"||c==="acclaimed"||c==="watchlist_dop"}).map(function(c){return'<span class="hv-b">'+esc(CAT_LABEL[c])+"</span>"}).join("");
  var awTags=(f.badges||[]).map(function(b){return'<span class="hv-b aw">'+esc(b)+"</span>"}).join("");
  return'<li class="hv-card" data-k="'+esc(f.k)+'">'
    +(img?'<img class="hv-cv" src="'+esc(img)+'" alt="" loading="lazy" decoding="async" width="96" height="144" referrerpolicy="no-referrer" data-jk="1">':'<div class="hv-cv hv-jk" aria-hidden="true">'+esc(f.t)+"</div>")
    +'<div class="hv-bd"><h3 class="hv-t">'+esc(f.t)+(f.y?' <span class="hv-y">'+esc(String(f.y))+"</span>":"")+(isNew?' <span class="hv-new">NEW</span>':"")+"</h3>"
    +((f.dir||[]).length?'<p class="hv-cr">Director: '+esc(f.dir.join(", "))+"</p>":"")
    +((f.dop||[]).length?'<p class="hv-cr">DoP: '+f.dop.map(function(d){return d.s?'<a href="#dop-'+esc(d.s)+'">'+esc(d.n)+"</a>":esc(d.n)}).join(", ")+"</p>":"")
    +'<div class="hv-ps">'+pills(f,today)+"</div>"
    +(catTags||awTags?'<div class="hv-bs">'+catTags+awTags+"</div>":"")
    +'<p class="hv-l"><span class="hv-lh">Torrent</span>'+links(TORRENT_LINKS,f)+"</p>"
    +'<p class="hv-l"><span class="hv-lh">Subtitles (EN / VI)</span>'+links(SUBTITLE_LINKS,f)+"</p>"
    +"</div></li>";
}
function renderHomeVideo(){
  var box=$("hvBox");if(!box)return;
  if(!HV.data){
    if(!HV.err)loadHV(renderHomeVideo);
    box.innerHTML=HV.err?'<p class="empty lerr" role="alert"><b>Film list could not be loaded.</b> <button type="button" class="linkbtn" id="hvRetry">Retry</button></p>':'<p class="empty">Loading films…</p>';
    return;
  }
  var d=HV.data,today=todayStr(),seen=G.hvSeenAt!=null?G.hvSeenAt:(G.hvSeenAt=getSeen());
  clearTimeout(G.hvSeenT);G.hvSeenT=setTimeout(function(){setSeen(today);if(G.hvNew){G.hvNew=0;if(G.hvOnChange)G.hvOnChange()}},2000);
  var cat=G.hvCat||"",q=(G.hvQ||"").toLowerCase().trim();
  var festNames={};d.films.forEach(function(x){(x.fest||[]).forEach(function(e){festNames[e.id]=e.n})});
  var keep=function(x){
    if(!q&&!availDate(x,today))return false;
    if(cat){if(cat.indexOf("f:")===0){if(!(x.fest||[]).some(function(e){return e.id===cat.slice(2)}))return false}else if((x.cats||[]).indexOf(cat)<0)return false}
    if(q&&[x.t,(x.dir||[]).join(" "),(x.dop||[]).map(function(z){return z.n}).join(" "),(x.badges||[]).join(" ")].join(" ").toLowerCase().indexOf(q)<0)return false;
    return true;
  };
  var L=d.films.filter(keep);
  L.sort(function(a,b){
    var x=availDate(a,today),y=availDate(b,today);
    if(x||y)return x&&y?(x<y?1:x>y?-1:0):(x?-1:1);
    var p=nextDate(a,today),r=nextDate(b,today);
    if(p||r)return p&&r?(p<r?-1:p>r?1:0):(p?-1:1);
    return a.t.localeCompare(b.t);
  });
  var lim=G.hvAll?L.length:30;
  var opts=[["","All films"],["blockbuster","Box Office"],["acclaimed","Acclaimed"],["awards","Awards"],["festival","Festivals"],["watchlist_dop","Watchlist DoPs"]].concat(Object.keys(festNames).sort(function(a,b){return festNames[a].localeCompare(festNames[b])}).map(function(id){return["f:"+id,festNames[id]]}));
  box.innerHTML='<div class="hv-tools"><label class="vh" for="hvCat">Category or festival</label><select id="hvCat">'+opts.map(function(o){return'<option value="'+esc(o[0])+'"'+(o[0]===cat?" selected":"")+">"+esc(o[1])+"</option>"}).join("")+'</select><label class="vh" for="hvQ">Search films</label><input id="hvQ" type="search" placeholder="Title, director, DoP, festival (incl. upcoming)…" value="'+esc(G.hvQ||"")+'" autocomplete="off"></div>'
    +'<p class="rl-src">Released on VOD &amp; Blu-ray (type to also search upcoming)'+(d.updatedAt?" · updated "+esc(when(d.updatedAt)):"")+"</p>"
    +(L.length?'<ul class="hv-list">'+L.slice(0,lim).map(function(x){return card(x,today,seen)}).join("")+"</ul>":'<p class="empty">No film here'+(cat||q?" with these filters":"")+".</p>")
    +(L.length>lim?'<button type="button" class="more" id="hvAll">Show all ('+L.length+")</button>":"");
  $("hvSub").textContent=(d.meta?d.meta.available+" released · "+d.meta.upcoming+" upcoming":"");
}
function hvClick(e){
  var t=e.target.closest&&e.target.closest("#hvAll,#hvRetry");if(!t)return;
  if(t.id==="hvRetry"){HV.err=false;renderHomeVideo();return}
  if(t.id==="hvAll"){G.hvAll=true;renderHomeVideo();return}
}
function hvInput(e){
  var t=e.target;if(!t)return;
  if(t.id==="hvCat"){G.hvCat=t.value;G.hvAll=false;renderHomeVideo();var s=$("hvCat");if(s)s.focus();return}
  if(t.id==="hvQ"){G.hvQ=t.value;G.hvAll=false;var pos=t.selectionStart;renderHomeVideo();var i=$("hvQ");if(i){i.focus();try{i.setSelectionRange(pos,pos)}catch(x){}}}
}
document.addEventListener("error",function(e){var im=e.target;if(im&&im.tagName==="IMG"&&im.classList&&im.classList.contains("hv-cv")){var j=document.createElement("div");j.className="hv-cv hv-jk";j.setAttribute("aria-hidden","true");var c=im.closest(".hv-card");j.textContent=c?(c.querySelector(".hv-t")||{}).firstChild&&c.querySelector(".hv-t").firstChild.textContent||"":"";im.replaceWith(j)}},true);
export { HOME_VIDEO_CONFIG, renderHomeVideo, hvClick, hvInput, hvInitBadge, newCount };
