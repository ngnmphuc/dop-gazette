/* ---------- Torrent (#torrent) ----------
   Tracks VOD and Blu-ray releases (>= 1080p) on torrent trackers + EN/VI subtitles for notable festival,
   award, Watchlist DoP, and blockbuster films. */
import { $, G, dm, esc, getJSON, safeUrl, when } from "./state.js";
import { HOME_VIDEO_CONFIG, TORRENT_LINKS, SUBTITLE_LINKS, buildMagnet, fillLink } from "./homevideoconfig.js";

var HV={data:null,err:false,loading:false,wait:[]};
var SEEN_KEY="dopGazette.torrentSeen";
var CAT_LABEL={blockbuster:"Blockbuster",awards:"Awards",festival:"Festival",watchlist_dop:"Watchlist DoP",pinned:"Pinned"};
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
function torHits(f){return((f.tor&&f.tor.vod)||[]).concat((f.tor&&f.tor.disc)||[])}
function torDropDate(f){
  return torHits(f).map(function(x){return String(x.at||"").slice(0,10)}).filter(Boolean).sort().pop()||"";
}
function availDate(f,today){
  var d=[f.vod,f.disc].filter(function(r){return r&&r.date&&r.date<=today}).map(function(r){return r.date}).sort()[0]||"";
  var td=torDropDate(f);
  return d&&td?(d>td?d:td):(d||td);
}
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
function fmtSize(b){
  if(!b||b<=0)return"";
  var gb=b/1073741824;
  return gb>=1?gb.toFixed(1)+" GB":Math.round(b/1048576)+" MB";
}
var TYPE={SVOD:"Streaming",PVOD:"Digital"};
function pills(f,today){
  var out=[];
  var tv=(f.tor&&f.tor.vod)||[],td=(f.tor&&f.tor.disc)||[];
  if(tv.length)out.push('<span class="hv-p on">VOD Torrent · '+esc(tv[0].q+" "+tv[0].fmt)+"</span>");
  else if(f.vod&&f.vod.date){var v=f.vod.date<=today;out.push('<span class="hv-p'+(v?" on":"")+'">VOD · '+(v?"Released "+esc(fmtDate(f.vod.date)):esc(fmtDate(f.vod.date)))+(f.vod.type?" · "+esc(TYPE[f.vod.type]||f.vod.type):"")+"</span>")}
  if(td.length)out.push('<span class="hv-p on">Blu-ray Torrent · '+esc(td[0].q+" "+td[0].fmt)+"</span>");
  else if(f.disc&&f.disc.date){var d=f.disc.date<=today;out.push('<span class="hv-p'+(d?" on":"")+'">'+esc((f.disc.fmt&&f.disc.fmt.length?f.disc.fmt.join(" / "):"Blu-ray"))+" · "+(d?"Out "+esc(fmtDate(f.disc.date)):esc(fmtDate(f.disc.date)))+"</span>")}
  if(!out.length)out.push('<span class="hv-p">Release date TBA</span>');
  return out.join("");
}
function links(L,f){return L.map(function(t){var l=fillLink(t,f);return l?'<a href="'+esc(l.href)+'" target="_blank" rel="noopener noreferrer">'+esc(l.label)+" ↗</a>":""}).join("")}
function torRows(f){
  var rows=[];
  [["VOD",f.tor&&f.tor.vod],["Blu-ray",f.tor&&f.tor.disc]].forEach(function(pair){
    (pair[1]||[]).forEach(function(r){
      var mag=buildMagnet(r.h,r.t||f.t);
      var u=safeUrl(r.u||"");
      var meta=[pair[0],r.q+" "+r.fmt,fmtSize(r.sz),r.se?r.se+" seeds":"",r.src].filter(Boolean).join(" · ");
      rows.push('<div class="hv-tr" style="margin:6px 0;padding:6px 8px;border:1px solid var(--bd,#2c2e33);border-radius:6px;font-size:13px;line-height:1.45">'
        +'<div style="font-weight:600;overflow-wrap:anywhere;word-break:break-word">'+esc(r.t)+'</div>'
        +'<div class="mute" style="margin:2px 0 4px">'+esc(meta)+'</div>'
        +'<div class="hv-l" style="margin:0">'
        +(mag?'<a href="'+esc(mag)+'">Magnet ↗</a><button type="button" class="linkbtn" data-mag="'+esc(mag)+'">Copy magnet</button>':"")
        +(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(r.src||"Source")+" ↗</a>":"")
        +"</div></div>");
    });
  });
  return rows.length?'<div class="hv-tor" style="margin:8px 0">'+rows.join("")+"</div>":"";
}
function card(f,today,seen){
  var a=availDate(f,today),isNew=a&&a>seen&&seen;
  var img=safeUrl(f.img||"");
  return'<li class="hv-card" data-k="'+esc(f.k)+'">'
    +(img?'<img class="hv-cv" src="'+esc(img)+'" alt="" loading="lazy" decoding="async" width="96" height="144" referrerpolicy="no-referrer" data-jk="1">':'<div class="hv-cv hv-jk" aria-hidden="true">'+esc(f.t)+"</div>")
    +'<div class="hv-bd"><h3 class="hv-t">'+esc(f.t)+(f.y?' <span class="hv-y">'+esc(String(f.y))+"</span>":"")+(isNew?' <span class="hv-new">NEW</span>':"")+"</h3>"
    +((f.dir||[]).length?'<p class="hv-cr">Director: '+esc(f.dir.join(", "))+"</p>":"")
    +((f.dop||[]).length?'<p class="hv-cr">DoP: '+f.dop.map(function(d){return d.s?'<a href="#dop-'+esc(d.s)+'">'+esc(d.n)+"</a>":esc(d.n)}).join(", ")+"</p>":"")
    +'<div class="hv-ps">'+pills(f,today)+"</div>"
    +((f.cats||[]).length||(f.badges||[]).length?'<div class="hv-bs">'+(f.cats||[]).filter(function(c){return c==="blockbuster"||c==="watchlist_dop"||c==="pinned"}).map(function(c){return'<span class="hv-b">'+esc(CAT_LABEL[c])+"</span>"}).join("")+(f.badges||[]).map(function(b){return'<span class="hv-b aw">'+esc(b)+"</span>"}).join("")+"</div>":"")
    +torRows(f)
    +'<p class="hv-l"><span class="hv-lh">Torrent</span>'+links(TORRENT_LINKS,f)+"</p>"
    +'<p class="hv-l"><span class="hv-lh">Subtitles (EN / VI)</span>'+links(SUBTITLE_LINKS,f)+"</p>"
    +"</div></li>";
}
var FIL=[["avail","Available Now"],["tor","Torrent Ready"],["all","All"],["vod","VOD Ready"],["disc","Blu-ray Ready"],["up","Upcoming"]];
function renderHomeVideo(){
  var box=$("hvBox");if(!box)return;
  if(!HV.data){
    if(!HV.err)loadHV(renderHomeVideo);
    box.innerHTML=HV.err?'<p class="empty lerr" role="alert"><b>Torrent list could not be loaded.</b> <button type="button" class="linkbtn" id="hvRetry">Retry</button></p>':'<p class="empty">Loading torrent tracker…</p>';
    return;
  }
  var d=HV.data,today=todayStr(),seen=G.hvSeenAt!=null?G.hvSeenAt:(G.hvSeenAt=getSeen());
  clearTimeout(G.hvSeenT);G.hvSeenT=setTimeout(function(){setSeen(today);if(G.hvNew){G.hvNew=0;if(G.hvOnChange)G.hvOnChange()}},2000);
  var f=G.hvF||"avail",cat=G.hvCat||"",q=(G.hvQ||"").toLowerCase().trim();
  var festNames={};d.films.forEach(function(x){(x.fest||[]).forEach(function(e){festNames[e.id]=e.n})});
  var keep=function(x){
    var a=availDate(x,today);
    if(f==="avail"&&!a)return false;
    if(f==="tor"&&!torHits(x).length)return false;
    if(f==="vod"&&!((x.vod&&x.vod.date&&x.vod.date<=today)||(x.tor&&x.tor.vod&&x.tor.vod.length)))return false;
    if(f==="disc"&&!((x.disc&&x.disc.date&&x.disc.date<=today)||(x.tor&&x.tor.disc&&x.tor.disc.length)))return false;
    if(f==="up"&&!nextDate(x,today))return false;
    if(cat){if(cat.indexOf("f:")===0){if(!(x.fest||[]).some(function(e){return e.id===cat.slice(2)}))return false}else if((x.cats||[]).indexOf(cat)<0)return false}
    if(q&&[x.t,(x.dir||[]).join(" "),(x.dop||[]).map(function(z){return z.n}).join(" "),(x.badges||[]).join(" "),torHits(x).map(function(z){return z.t}).join(" ")].join(" ").toLowerCase().indexOf(q)<0)return false;
    return true;
  };
  var L=d.films.filter(keep);
  if(f==="up")L.sort(function(a,b){var x=nextDate(a,today),y=nextDate(b,today);return x<y?-1:x>y?1:0});
  else L.sort(function(a,b){
    var x=availDate(a,today),y=availDate(b,today);
    if(x||y){if(x!==y)return x&&y?(x<y?1:-1):(x?-1:1);return torHits(b).length-torHits(a).length}
    var p=nextDate(a,today),r=nextDate(b,today);return p<r?-1:p>r?1:0;
  });
  var count=function(k){var s=f;f=k;var n=d.films.filter(keep).length;f=s;return n};
  var lim=G.hvAll?L.length:30;
  var opts=[["","All films"],["blockbuster","Blockbusters"],["awards","Awards"],["festival","Festivals"],["watchlist_dop","Watchlist DoPs"]].concat(Object.keys(festNames).sort(function(a,b){return festNames[a].localeCompare(festNames[b])}).map(function(id){return["f:"+id,festNames[id]]}));
  box.innerHTML='<div class="chips hv-fil" role="group" aria-label="Show">'+FIL.map(function(z){return'<button type="button" class="chip" data-hvf="'+z[0]+'" aria-pressed="'+(f===z[0])+'">'+esc(z[1])+'<span class="n">'+count(z[0])+"</span></button>"}).join("")+"</div>"
    +'<div class="hv-tools"><label class="vh" for="hvCat">Category or festival</label><select id="hvCat">'+opts.map(function(o){return'<option value="'+esc(o[0])+'"'+(o[0]===cat?" selected":"")+">"+esc(o[1])+"</option>"}).join("")+'</select><label class="vh" for="hvQ">Search torrent</label><input id="hvQ" type="search" placeholder="Title, director, DoP, festival, release…" value="'+esc(G.hvQ||"")+'" autocomplete="off"></div>'
    +'<p class="rl-src">VOD &amp; Blu-ray tracker (≥ 1080p) from Releases &amp; festivals'+(d.updatedAt?" · updated "+esc(when(d.updatedAt)):"")+"</p>"
    +(L.length?'<ul class="hv-list">'+L.slice(0,lim).map(function(x){return card(x,today,seen)}).join("")+"</ul>":'<p class="empty">No film here'+(f!=="all"||cat||q?" with these filters":"")+".</p>")
    +(L.length>lim?'<button type="button" class="more" id="hvAll">Show all ('+L.length+")</button>":"");
  $("hvSub").textContent=(d.meta?(d.meta.torReady||0)+" torrent ready · "+d.meta.available+" released · "+d.meta.upcoming+" upcoming":"");
}
function hvClick(e){
  var mag=e.target.closest&&e.target.closest("[data-mag]");
  if(mag){
    var m=mag.getAttribute("data-mag");
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(m).catch(function(){});
    var old=mag.textContent;mag.textContent="Copied!";setTimeout(function(){mag.textContent=old},1500);
    return;
  }
  var t=e.target.closest&&e.target.closest("[data-hvf],#hvAll,#hvRetry");if(!t)return;
  if(t.id==="hvRetry"){HV.err=false;renderHomeVideo();return}
  if(t.id==="hvAll"){G.hvAll=true;renderHomeVideo();return}
  G.hvF=t.getAttribute("data-hvf");G.hvAll=false;renderHomeVideo();
}
function hvInput(e){
  var t=e.target;if(!t)return;
  if(t.id==="hvCat"){G.hvCat=t.value;G.hvAll=false;renderHomeVideo();var s=$("hvCat");if(s)s.focus();return}
  if(t.id==="hvQ"){G.hvQ=t.value;G.hvAll=false;var pos=t.selectionStart;renderHomeVideo();var i=$("hvQ");if(i){i.focus();try{i.setSelectionRange(pos,pos)}catch(x){}}}
}
document.addEventListener("error",function(e){var im=e.target;if(im&&im.tagName==="IMG"&&im.classList&&im.classList.contains("hv-cv")){var j=document.createElement("div");j.className="hv-cv hv-jk";j.setAttribute("aria-hidden","true");var c=im.closest(".hv-card");j.textContent=c?(c.querySelector(".hv-t")||{}).firstChild&&c.querySelector(".hv-t").firstChild.textContent||"":"";im.replaceWith(j)}},true);
export { HOME_VIDEO_CONFIG, renderHomeVideo, hvClick, hvInput, hvInitBadge, newCount };
