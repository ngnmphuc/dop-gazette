/* ---------- Home Video (#home-video, 12 Dec 2026) ----------
   Official US streaming / digital and Blu-ray / 4K dates of notable films from data/home-video.json
   (scripts/fetch-home-video.mjs). Public visitors only see films verified to have both a clean torrent release
   (pre-VOD or post-release) and English or Vietnamese subtitles; ?admin=1 adds a toggle for pending candidates. */
import { $, G, dm, esc, getJSON, safeUrl, when } from "./state.js";
import { HOME_VIDEO_CONFIG, WATCH_LINKS, SUBTITLE_LINKS, fillLink } from "./homevideoconfig.js";

var HV={data:null,err:false,loading:false,wait:[]};
var SEEN_KEY="dopGazette.homeVideoSeen";
var CAT_LABEL={blockbuster:"Blockbuster",awards:"Awards",festival:"Festival",watchlist_dop:"Watchlist DoP",pinned:"Pinned"};
function todayStr(){return new Date(Date.now()+7*3600000).toISOString().slice(0,10)}
function getSeen(){try{return localStorage.getItem(SEEN_KEY)||""}catch(e){return""}}
function setSeen(d){try{localStorage.setItem(SEEN_KEY,d)}catch(e){}}
function isAdmin(){try{return/[?&]admin=1(?:&|$)/.test(location.search)}catch(e){return false}}
function isReady(f,d){
  if(!f)return false;
  if(typeof f.verified==="boolean")return f.verified;
  if(d&&d.src&&d.src.verify&&d.src.verify.enabled)return false;
  return true;
}
function loadHV(done){
  if(done)HV.wait.push(done);
  if(HV.data||HV.loading){if(HV.data)flush();return}
  HV.loading=true;HV.err=false;
  getJSON(HOME_VIDEO_CONFIG.dataUrl).then(function(v){if(!v||!Array.isArray(v.films))throw new Error("bad");HV.data=v},function(){HV.err=true}).then(function(){HV.loading=false;flush()});
}
function flush(){var w=HV.wait;HV.wait=[];w.forEach(function(f){try{f()}catch(e){}})}
function availDate(f,today){return[f.vod,f.disc].filter(function(r){return r&&r.date&&r.date<=today}).map(function(r){return r.date}).sort()[0]||""}
function nextDate(f,today){return[f.vod,f.disc].filter(function(r){return r&&r.date&&r.date>today}).map(function(r){return r.date}).sort()[0]||""}
// Verified films that arrived after the last visit (first visit: the last 7 days)
function newCount(seen,today){
  if(!HV.data)return 0;
  var from=seen||new Date(Date.parse(today+"T00:00:00Z")-7*86400000).toISOString().slice(0,10);
  return HV.data.films.filter(function(f){if(!isReady(f,HV.data))return false;var a=availDate(f,today)||f.verAt||"";return a&&a>from}).length;
}
/** The count on the tab: the file loads a few seconds after the page (onChange redraws the menu) */
function hvInitBadge(onChange){
  setTimeout(function(){loadHV(function(){var n=newCount(getSeen(),todayStr());if(n!==G.hvNew){G.hvNew=n;onChange()}})},3000);
}
function fmtDate(d){if(!d)return"";var p=d.split("-");return dm(new Date(Date.UTC(+p[0],+p[1]-1,+p[2])))}
var TYPE={SVOD:"Streaming",PVOD:"Digital (rent/buy)"};
function pills(f,today,d){
  var out=[];
  if(f.tor&&f.tor.ok){
    if(f.tor.preVod)out.push('<span class="hv-p on">Pre-VOD Leak</span>');
    if(f.tor.best)out.push('<span class="hv-p on">'+esc(f.tor.best)+"</span>");
  }
  if(f.sub){
    if(f.sub.vi)out.push('<span class="hv-p on">VI Sub</span>');
    if(f.sub.en)out.push('<span class="hv-p on">EN Sub</span>');
  }
  if(!isReady(f,d)){
    out.push('<span class="hv-p">'+(f.tor&&f.tor.ok?"Torrent OK · Waiting EN/VI sub":"Waiting clean torrent &amp; sub")+"</span>");
  }
  if(f.vod&&f.vod.date){var v=f.vod.date<=today;out.push('<span class="hv-p'+(v?" on":"")+'">VOD · '+(v?"Available "+esc(fmtDate(f.vod.date)):esc(fmtDate(f.vod.date)))+(f.vod.type?" · "+esc(TYPE[f.vod.type]||f.vod.type):"")+(f.vod.on?" · "+esc(f.vod.on):"")+"</span>")}
  if(f.disc&&f.disc.date){var dc=f.disc.date<=today;out.push('<span class="hv-p'+(dc?" on":"")+'">'+esc((f.disc.fmt&&f.disc.fmt.length?f.disc.fmt.join(" / "):"Blu-ray"))+" · "+(dc?"Out "+esc(fmtDate(f.disc.date)):esc(fmtDate(f.disc.date)))+(f.disc.studio?" · "+esc(f.disc.studio):"")+"</span>")}
  if(!out.length)out.push('<span class="hv-p">Home release date TBA</span>');
  return out.join("");
}
function links(L,f){return L.map(function(t){var l=fillLink(t,f);return l?'<a href="'+esc(l.href)+'" target="_blank" rel="noopener noreferrer">'+esc(l.label)+" ↗</a>":""}).join("")}
function card(f,today,seen,d){
  var a=availDate(f,today)||f.verAt||"",isNew=isReady(f,d)&&a&&a>seen&&seen;
  var img=safeUrl(f.img||"");
  var src=[];
  if(f.vod&&safeUrl(f.vod.u))src.push('<a href="'+esc(safeUrl(f.vod.u))+'" target="_blank" rel="noopener noreferrer">When To Stream page ↗</a>');
  if(f.disc&&safeUrl(f.disc.u))src.push('<a href="'+esc(safeUrl(f.disc.u))+'" target="_blank" rel="noopener noreferrer">Blu-ray.com page ↗</a>');
  var prov=f.prov&&(f.prov.flat.length||f.prov.rent.length||f.prov.buy.length)?'<p class="hv-prov">'+(f.prov.flat.length?"<b>Streaming:</b> "+esc(f.prov.flat.join(", "))+" ":"")+(f.prov.rent.length?"<b>Rent:</b> "+esc(f.prov.rent.join(", "))+" ":"")+(f.prov.buy.length?"<b>Buy:</b> "+esc(f.prov.buy.join(", ")):"")+' <span class="mute">(US, TMDB)</span></p>':"";
  return'<li class="hv-card" data-k="'+esc(f.k)+'">'
    +(img?'<img class="hv-cv" src="'+esc(img)+'" alt="" loading="lazy" decoding="async" width="96" height="144" referrerpolicy="no-referrer" data-jk="1">':'<div class="hv-cv hv-jk" aria-hidden="true">'+esc(f.t)+"</div>")
    +'<div class="hv-bd"><h3 class="hv-t">'+esc(f.t)+(f.y?' <span class="hv-y">'+esc(String(f.y))+"</span>":"")+(isNew?' <span class="hv-new">NEW</span>':"")+"</h3>"
    +((f.dir||[]).length?'<p class="hv-cr">Director: '+esc(f.dir.join(", "))+"</p>":"")
    +((f.dop||[]).length?'<p class="hv-cr">DoP: '+f.dop.map(function(dp){return dp.s?'<a href="#dop-'+esc(dp.s)+'">'+esc(dp.n)+"</a>":esc(dp.n)}).join(", ")+"</p>":"")
    +'<div class="hv-ps">'+pills(f,today,d)+"</div>"
    +((f.cats||[]).length||(f.badges||[]).length?'<div class="hv-bs">'+(f.cats||[]).filter(function(c){return c==="blockbuster"||c==="watchlist_dop"||c==="pinned"}).map(function(c){return'<span class="hv-b">'+esc(CAT_LABEL[c])+"</span>"}).join("")+(f.badges||[]).map(function(b){return'<span class="hv-b aw">'+esc(b)+"</span>"}).join("")+"</div>":"")
    +prov
    +'<p class="hv-l"><span class="hv-lh">Watch / buy</span>'+links(WATCH_LINKS,f)+src.join("")+"</p>"
    +'<p class="hv-l"><span class="hv-lh">Subtitles (EN / VI)</span>'+links(SUBTITLE_LINKS,f)+"</p>"
    +"</div></li>";
}
var FIL=[["avail","Available Now"],["all","All"],["vod","VOD Ready"],["disc","Blu-ray Ready"],["up","Upcoming"],["vi","VI Sub"],["en","EN Sub"],["prevod","Pre-VOD"]];
function renderHomeVideo(){
  var box=$("hvBox");if(!box)return;
  if(!HV.data){
    if(!HV.err)loadHV(renderHomeVideo);
    box.innerHTML=HV.err?'<p class="empty lerr" role="alert"><b>Home video releases could not be loaded.</b> <button type="button" class="linkbtn" id="hvRetry">Retry</button></p>':'<p class="empty">Loading home video releases…</p>';
    return;
  }
  var d=HV.data,today=todayStr(),seen=G.hvSeenAt!=null?G.hvSeenAt:(G.hvSeenAt=getSeen()),admin=isAdmin();
  clearTimeout(G.hvSeenT);G.hvSeenT=setTimeout(function(){setSeen(today);if(G.hvNew){G.hvNew=0;if(G.hvOnChange)G.hvOnChange()}},2000);
  var f=G.hvF||"avail",cat=G.hvCat||"",q=(G.hvQ||"").toLowerCase().trim();
  if(f==="pending"&&!admin)f="avail";
  var festNames={};d.films.forEach(function(x){if(isReady(x,d)||admin)(x.fest||[]).forEach(function(e){festNames[e.id]=e.n})});
  var keep=function(x){
    if(f==="pending"){if(isReady(x,d))return false}
    else if(!isReady(x,d))return false;
    var a=availDate(x,today);
    if(f==="avail"&&!a&&!(x.tor&&x.tor.preVod))return false;
    if(f==="vod"&&!(x.vod&&x.vod.date&&x.vod.date<=today)&&!(x.tor&&x.tor.preVod))return false;
    if(f==="disc"&&!(x.disc&&x.disc.date&&x.disc.date<=today))return false;
    if(f==="up"&&!nextDate(x,today))return false;
    if(f==="vi"&&!(x.sub&&x.sub.vi))return false;
    if(f==="en"&&!(x.sub&&x.sub.en))return false;
    if(f==="prevod"&&!(x.tor&&x.tor.preVod))return false;
    if(cat){if(cat.indexOf("f:")===0){if(!(x.fest||[]).some(function(e){return e.id===cat.slice(2)}))return false}else if((x.cats||[]).indexOf(cat)<0)return false}
    if(q&&[x.t,(x.dir||[]).join(" "),(x.dop||[]).map(function(z){return z.n}).join(" "),(x.badges||[]).join(" "),x.vod&&x.vod.on||"",x.disc&&x.disc.studio||""].join(" ").toLowerCase().indexOf(q)<0)return false;
    return true;
  };
  var L=d.films.filter(keep);
  if(f==="up")L.sort(function(a,b){var x=nextDate(a,today),y=nextDate(b,today);return x<y?-1:x>y?1:0});
  else L.sort(function(a,b){var x=availDate(a,today)||a.verAt||"",y=availDate(b,today)||b.verAt||"";if(x||y)return x&&y?(x<y?1:x>y?-1:0):x?-1:1;var p=nextDate(a,today),r=nextDate(b,today);return p<r?-1:p>r?1:0});
  var count=function(k){var s=f;f=k;var n=d.films.filter(keep).length;f=s;return n};
  var chips=admin?FIL.concat([["pending","Pending (Admin)"]]):FIL;
  var lim=G.hvAll?L.length:30;
  var opts=[["","All films"],["blockbuster","Blockbusters"],["awards","Awards"],["festival","Festivals"],["watchlist_dop","Watchlist DoPs"]].concat(Object.keys(festNames).sort(function(a,b){return festNames[a].localeCompare(festNames[b])}).map(function(id){return["f:"+id,festNames[id]]}));
  box.innerHTML='<div class="chips hv-fil" role="group" aria-label="Show">'+chips.map(function(z){return'<button type="button" class="chip" data-hvf="'+z[0]+'" aria-pressed="'+(f===z[0])+'">'+esc(z[1])+'<span class="n">'+count(z[0])+"</span></button>"}).join("")+"</div>"
    +'<div class="hv-tools"><label class="vh" for="hvCat">Category or festival</label><select id="hvCat">'+opts.map(function(o){return'<option value="'+esc(o[0])+'"'+(o[0]===cat?" selected":"")+">"+esc(o[1])+"</option>"}).join("")+'</select><label class="vh" for="hvQ">Search home video</label><input id="hvQ" type="search" placeholder="Title, director, DoP, festival, service…" value="'+esc(G.hvQ||"")+'" autocomplete="off"></div>'
    +'<p class="rl-src">US release dates from <a href="https://whentostream.com/" target="_blank" rel="noopener noreferrer">When To Stream</a> and <a href="https://www.blu-ray.com/" target="_blank" rel="noopener noreferrer">Blu-ray.com</a> · auto-verified clean release &amp; EN/VI subtitles'+(d.updatedAt?" · updated "+esc(when(d.updatedAt)):"")+"</p>"
    +(L.length?'<ul class="hv-list">'+L.slice(0,lim).map(function(x){return card(x,today,seen,d)}).join("")+"</ul>":'<p class="empty">No film here'+(f!=="all"||cat||q?" with these filters":"")+".</p>")
    +(L.length>lim?'<button type="button" class="more" id="hvAll">Show all ('+L.length+")</button>":"");
  var readyTotal=d.films.filter(function(x){return isReady(x,d)}).length;
  $("hvSub").textContent=(d.meta?d.meta.available+" available · "+d.meta.upcoming+" upcoming":"")+" · "+readyTotal+" verified with EN/VI sub";
}
function hvClick(e){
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
// a poster that fails to load becomes the text jacket
document.addEventListener("error",function(e){var im=e.target;if(im&&im.tagName==="IMG"&&im.classList&&im.classList.contains("hv-cv")){var j=document.createElement("div");j.className="hv-cv hv-jk";j.setAttribute("aria-hidden","true");var c=im.closest(".hv-card");j.textContent=c?(c.querySelector(".hv-t")||{}).firstChild&&c.querySelector(".hv-t").firstChild.textContent||"":"";im.replaceWith(j)}},true);
export { HOME_VIDEO_CONFIG, renderHomeVideo, hvClick, hvInput, hvInitBadge, newCount };
