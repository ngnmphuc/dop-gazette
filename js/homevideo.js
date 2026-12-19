/* ---------- Torrent (#torrent) ----------
   Time-grouped 1-year list of notable films from data/home-video.json. Public visitors only see films verified
   to have a clean HD+ torrent release (Leak before PVOD / verified-exclusive SVOD / early theatrical, or post-release);
   EN/VI subtitle badges appear on the card only when confirmed, while the 7 subtitle search links stay available
   for manual lookup. ?admin=1 toggles unverified pending candidates. */
import { $, G, dm, esc, getJSON, loadFilmMeta, safeUrl, when } from "./state.js";
import { filmInfoFor } from "./festivals.js";
import { HOME_VIDEO_CONFIG, TORRENT_LINKS, SUBTITLE_LINKS, fillLink } from "./homevideoconfig.js";

var HV={data:null,err:false,loading:false,wait:[]};
var CAT_LABEL={blockbuster:"Box Office",acclaimed:"Acclaimed",arthouse:"Arthouse",awards:"Awards",festival:"Festival",watchlist_dop:"Watchlist DoP",pinned:"Pinned"};
var MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
function todayStr(){return new Date(Date.now()+7*3600000).toISOString().slice(0,10)}
function isAdmin(){try{return/[?&]admin=1(?:&|$)/.test(location.search)}catch(e){return false}}
function isReady(f,d){
  if(!f)return false;
  if(f.tor&&typeof f.tor.ok==="boolean")return f.tor.ok;
  if(typeof f.verified==="boolean")return f.verified;
  if(d&&d.src&&d.src.verify&&d.src.verify.enabled)return false;
  return true;
}
function pvodDate(f){
  if(!f)return"";
  var d=[];
  if(f.pvod)d.push(f.pvod);
  if(f.vod&&f.vod.date&&f.vod.type==="PVOD")d.push(f.vod.date);
  return d.sort()[0]||"";
}
function dayDiff(a,b){return Math.round((Date.parse(a+"T00:00:00Z")-Date.parse(b+"T00:00:00Z"))/86400000)}
// Strict Leak check: Pre-PVOD, positively confirmed exclusive SVOD (never assume !th means exclusive), or early theatrical (<= 45d)
function isLeak(f,today){
  if(!f||!f.tor||!f.tor.ok)return false;
  var pv=pvodDate(f);
  if(pv&&pv<=today)return false;
  if(f.vod&&f.vod.date&&f.vod.date<=today)return false;
  if(f.disc&&f.disc.date&&f.disc.date<=today)return false;
  if(pv&&today<pv)return true;
  if(f.vod&&f.vod.date&&today<f.vod.date&&f.vod.type==="SVOD"){
    if(f.firstRel&&dayDiff(f.vod.date,f.firstRel)>30)return false;
    if(f.th&&dayDiff(f.vod.date,f.th)>30)return false;
    if(f.svodExcl===true)return true;
    var ref=f.th||f.firstRel||"";
    return!!(ref&&dayDiff(f.vod.date,ref)<=30);
  }
  if(!f.vod&&!f.disc&&f.th){
    if(f.firstRel&&dayDiff(today,f.firstRel)>45)return false;
    return dayDiff(today,f.th)<=45;
  }
  return false;
}
function loadHV(done){
  loadFilmMeta().then(function(){if(HV.data&&HV.data.films)renderHomeVideo()});
  if(done)HV.wait.push(done);
  if(HV.data||HV.loading){if(HV.data)flush();return}
  HV.loading=true;HV.err=false;
  getJSON(HOME_VIDEO_CONFIG.dataUrl).then(function(v){if(!v||!Array.isArray(v.films))throw new Error("bad");HV.data=v},function(){HV.err=true}).then(function(){HV.loading=false;flush()});
}
function flush(){var w=HV.wait;HV.wait=[];w.forEach(function(f){try{f()}catch(e){}})}
function availDate(f,today){
  var pv=pvodDate(f);
  if(pv&&pv<=today)return pv;
  return[f.vod&&f.vod.date,f.disc&&f.disc.date].filter(function(d){return d&&d<=today}).sort()[0]||"";
}
function nextDate(f,today){return[f.pvod,f.vod&&f.vod.date,f.disc&&f.disc.date].filter(function(d){return d&&d>today}).sort()[0]||""}
function dropDate(f,today,d){
  var a=availDate(f,today);
  if(a)return a;
  if(isReady(f,d)&&isLeak(f,today))return f.verAt||today;
  if(isReady(f,d)&&!f.vod&&!f.disc&&!pvodDate(f)&&f.th)return f.verAt||f.th;
  return"";
}
function newCount(){return 0}
function hvInitBadge(){G.hvNew=0}
function fmtDate(d){if(!d)return"";var p=d.split("-");return dm(new Date(Date.UTC(+p[0],+p[1]-1,+p[2])))}
function groupTitle(f,d,today){
  if(isLeak(f,today))return"Leak";
  if(!d)return"Upcoming";
  if(dayDiff(today,d)<=6)return"This week";
  var p=d.split("-");
  return(MONTHS[+p[1]-1]||p[1])+" "+p[0];
}
var TYPE={SVOD:"Streaming",PVOD:"Digital"};
function pills(f,today,d){
  var out=[];
  if(f.vod&&f.vod.date){var v=f.vod.date<=today;out.push('<span class="hv-p'+(v?" on":"")+'">VOD · '+(v?"Out "+esc(fmtDate(f.vod.date)):esc(fmtDate(f.vod.date)))+(f.vod.type?" · "+esc(TYPE[f.vod.type]||f.vod.type):"")+(f.vod.on?" · "+esc(f.vod.on):"")+"</span>")}
  if(f.pvod&&(!f.vod||f.pvod!==f.vod.date)){var pv=f.pvod<=today;out.push('<span class="hv-p'+(pv?" on":"")+'">PVOD · '+(pv?"Out "+esc(fmtDate(f.pvod)):esc(fmtDate(f.pvod)))+"</span>")}
  if(f.disc&&f.disc.date){var dc=f.disc.date<=today;out.push('<span class="hv-p'+(dc?" on":"")+'">'+esc((f.disc.fmt&&f.disc.fmt.length?f.disc.fmt.join(" / "):"Blu-ray"))+" · "+(dc?"Out "+esc(fmtDate(f.disc.date)):esc(fmtDate(f.disc.date)))+(f.disc.studio?" · "+esc(f.disc.studio):"")+"</span>")}
  if(!f.vod&&!f.disc&&f.th){var thOut=f.th<=today;out.push('<span class="hv-p">In theaters · '+(thOut?"Out "+esc(fmtDate(f.th)):esc(fmtDate(f.th)))+"</span>")}
  if(f.tor&&f.tor.ok){
    if(isLeak(f,today))out.push('<span class="hv-p on">Leak</span>');
    if(f.tor.best)out.push('<span class="hv-p on">'+esc(f.tor.best)+"</span>");
  }
  if(f.sub){
    if(f.sub.vi)out.push('<span class="hv-p on">VI Sub</span>');
    if(f.sub.en)out.push('<span class="hv-p on">EN Sub</span>');
  }
  if(!isReady(f,d)){
    out.push('<span class="hv-p">Waiting clean release</span>');
  }
  if(!out.length)out.push('<span class="hv-p">Release date TBA</span>');
  return out.join("");
}
function fmtSig(s){
  if(!s)return"";
  var out=[];
  if(s.imdbRating)out.push("IMDb "+Number(s.imdbRating).toFixed(1));
  if(s.rt)out.push("RT "+s.rt+"%");
  if(s.mc)out.push("MC "+s.mc);
  if(s.gro){var g=Number(s.gro);if(g>=1e9)out.push("Box office $"+(g/1e9).toFixed(1).replace(/\.0$/,"")+"B");else if(g>=1e6)out.push("Box office $"+Math.round(g/1e6)+"M")}
  return out.join(" · ");
}
function badgeHtml(f){
  var out=[],fests=f.fest||[];
  (f.cats||[]).filter(function(c){return CAT_LABEL[c]&&c!=="festival"&&c!=="awards"}).forEach(function(c){
    out.push('<span class="hv-b">'+esc(CAT_LABEL[c])+"</span>");
  });
  (f.badges||[]).forEach(function(b){
    var m=fests.find(function(e){return e&&e.n&&b.toLowerCase().indexOf(e.n.toLowerCase())===0});
    if(m&&m.id)out.push('<a class="hv-b aw" href="#festival-'+esc(m.id)+'">'+esc(b)+"</a>");
    else out.push('<span class="hv-b aw">'+esc(b)+"</span>");
  });
  return out.length?'<div class="hv-bs">'+out.join("")+"</div>":"";
}
function links(L,f){return L.map(function(t){var l=fillLink(t,f);return l?'<a href="'+esc(l.href)+'" target="_blank" rel="noopener noreferrer">'+esc(l.label)+" ↗</a>":""}).join("")}
function card(f,today,d){
  var shared=filmInfoFor({t:f.t,y:f.y,im:f.imdb}),f=Object.assign({},f,{img:f.img||shared.img||"",dir:(f.dir&&f.dir.length?f.dir:shared.dir)||[],dop:(f.dop&&f.dop.length?f.dop:(shared.dop||[]).map(function(n){return{n:n,s:""}})),sig:Object.assign({},f.sig||{},{imdbRating:(f.sig&&f.sig.imdbRating)||shared.ir,rt:(f.sig&&f.sig.rt)||Number(String(shared.rt||"").replace(/[^0-9.]/g,"")),mc:(f.sig&&f.sig.mc)||shared.mc,gro:(f.sig&&f.sig.gro)||Number(String(shared.gro||"").replace(/[^0-9.]/g,""))})});
  var img=safeUrl(f.img||""),sig=fmtSig(f.sig);
  return'<li class="hv-card" data-k="'+esc(f.k)+'">'
    +(img?'<img class="hv-cv" src="'+esc(img)+'" alt="" loading="lazy" decoding="async" width="96" height="144" referrerpolicy="no-referrer" data-jk="1">':'<div class="hv-cv hv-jk" aria-hidden="true">'+esc(f.t)+"</div>")
    +'<div class="hv-bd"><h4 class="hv-t">'+esc(f.t)+(f.y?' <span class="hv-y">'+esc(String(f.y))+"</span>":"")+"</h4>"
    +(f.ot&&f.ot!==f.t?'<p class="hv-ot">'+esc(f.ot)+"</p>":"")
    +((f.dir||[]).length?'<p class="hv-cr">Director: '+esc(f.dir.join(", "))+"</p>":"")
    +((f.dop||[]).length?'<p class="hv-cr">DoP: '+f.dop.map(function(dp){return dp.s?'<a href="#dop-'+esc(dp.s)+'">'+esc(dp.n)+"</a>":esc(dp.n)}).join(", ")+"</p>":"")
    +(sig?'<p class="hv-sig">'+esc(sig)+"</p>":"")
    +'<div class="hv-ps">'+pills(f,today,d)+"</div>"
    +badgeHtml(f)
    +'<p class="hv-l"><span class="hv-lh">Torrent</span>'+links(TORRENT_LINKS,f)+"</p>"
    +'<p class="hv-l"><span class="hv-lh">Subtitles (EN / VI)</span>'+links(SUBTITLE_LINKS,f)+"</p>"
    +"</div></li>";
}
var OPTS=[["","All films"],["blockbuster","Box Office"],["acclaimed","Acclaimed"],["arthouse","Arthouse"],["awards","Awards"],["festival","Festivals"],["watchlist_dop","Watchlist DoPs"]];
function renderHomeVideo(){
  var box=$("hvBox");if(!box)return;
  if(!HV.data){
    if(!HV.err)loadHV(renderHomeVideo);
    box.innerHTML=HV.err?'<p class="empty lerr" role="alert"><b>Torrent list could not be loaded.</b> <button type="button" class="linkbtn" id="hvRetry">Retry</button></p>':'<p class="empty">Loading releases…</p>';
    return;
  }
  var d=HV.data,today=todayStr(),admin=isAdmin(),showPending=admin&&!!G.hvPending;
  var cat=G.hvCat||"",q=(G.hvQ||"").toLowerCase().trim();
  var cutoff=new Date(Date.parse(today+"T00:00:00Z")-365*86400000).toISOString().slice(0,10);
  var pendingN=admin?d.films.filter(function(x){return!isReady(x,d)}).length:0;
  var L=d.films.filter(function(x){
    if(showPending){if(isReady(x,d))return false}
    else if(!isReady(x,d))return false;
    var dd=dropDate(x,today,d);
    if(!showPending&&!q){if(!dd||dd<cutoff)return false}
    if(cat&&(x.cats||[]).indexOf(cat)<0)return false;
    if(q&&[x.t,x.ot||"",(x.dir||[]).join(" "),(x.dop||[]).map(function(z){return z.n}).join(" "),(x.badges||[]).join(" "),x.vod&&x.vod.on||"",x.disc&&x.disc.studio||""].join(" ").toLowerCase().indexOf(q)<0)return false;
    return true;
  });
  L.sort(function(a,b){
    var la=isLeak(a,today),lb=isLeak(b,today);
    if(la!==lb)return la?-1:1;
    var da=dropDate(a,today,d),db=dropDate(b,today,d);
    if(da||db)return da&&db?(da<db?1:da>db?-1:a.t.localeCompare(b.t)):da?-1:1;
    var na=nextDate(a,today),nb=nextDate(b,today);
    if(na||nb)return na&&nb?(na<nb?-1:na>nb?1:a.t.localeCompare(b.t)):na?-1:1;
    return a.t.localeCompare(b.t);
  });
  var lim=G.hvAll?L.length:30;
  var shown=L.slice(0,lim);
  var groups=[],gMap={};
  shown.forEach(function(x){
    var g=showPending?"Pending":groupTitle(x,dropDate(x,today,d),today);
    if(!gMap[g]){gMap[g]={t:g,items:[]};groups.push(gMap[g])}
    gMap[g].items.push(x);
  });
  var body=groups.map(function(g){
    return'<h3 class="dayh">'+esc(g.t)+' <span class="n">'+g.items.length+'</span></h3><ul class="hv-list">'+g.items.map(function(x){return card(x,today,d)}).join("")+"</ul>";
  }).join("");
  box.innerHTML='<div class="hv-tools"><label class="vh" for="hvCat">Category</label><select id="hvCat">'+OPTS.map(function(o){return'<option value="'+esc(o[0])+'"'+(o[0]===cat?" selected":"")+">"+esc(o[1])+"</option>"}).join("")+'</select><label class="vh" for="hvQ">Search torrent</label><input id="hvQ" type="search" placeholder="Title, original title, director, DoP, festival…" value="'+esc(G.hvQ||"")+'" autocomplete="off">'+(admin?'<button type="button" class="linkbtn" id="hvPending">'+(showPending?"Show verified":"Pending ("+pendingN+")")+"</button>":"")+"</div>"
    +'<p class="rl-src">Auto-verified clean HD+ releases (IMDb ID) · EN/VI subtitle badges shown when confirmed'+(d.updatedAt?" · updated "+esc(when(d.updatedAt)):"")+"</p>"
    +(body||'<p class="empty">No verified clean release here'+(cat||q?" with these filters":"")+".</p>")
    +(L.length>lim?'<button type="button" class="more" id="hvAll">Show all ('+L.length+")</button>":"");
  var sub=$("hvSub");if(sub)sub.textContent="";
}
function hvClick(e){
  var t=e.target.closest&&e.target.closest("#hvAll,#hvRetry,#hvPending");if(!t)return;
  if(t.id==="hvRetry"){HV.err=false;renderHomeVideo();return}
  if(t.id==="hvAll"){G.hvAll=true;renderHomeVideo();return}
  if(t.id==="hvPending"){G.hvPending=!G.hvPending;G.hvAll=false;renderHomeVideo()}
}
function hvInput(e){
  var t=e.target;if(!t)return;
  if(t.id==="hvCat"){G.hvCat=t.value;G.hvAll=false;renderHomeVideo();var s=$("hvCat");if(s)s.focus();return}
  if(t.id==="hvQ"){G.hvQ=t.value;G.hvAll=false;var pos=t.selectionStart;renderHomeVideo();var i=$("hvQ");if(i){i.focus();try{i.setSelectionRange(pos,pos)}catch(x){}}}
}
// a poster that fails to load becomes the text jacket
document.addEventListener("error",function(e){var im=e.target;if(im&&im.tagName==="IMG"&&im.classList&&im.classList.contains("hv-cv")){var j=document.createElement("div");j.className="hv-cv hv-jk";j.setAttribute("aria-hidden","true");var c=im.closest(".hv-card");j.textContent=c?(c.querySelector(".hv-t")||{}).firstChild&&c.querySelector(".hv-t").firstChild.textContent||"":"";im.replaceWith(j)}},true);
export { HOME_VIDEO_CONFIG, renderHomeVideo, hvClick, hvInput, hvInitBadge, newCount };
