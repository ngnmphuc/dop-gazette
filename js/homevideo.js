/* ---------- Torrent (#torrent) ----------
   Time-grouped list of 2026+ VOD and Blu-ray releases from data/home-video.json (all 2026+ titles from Releases,
   plus early clean HD+ Leaks). Films appear as soon as their VOD / Blu-ray date arrives alongside 8 torrent and
   7 subtitle search links; clean HD+ torrent quality, Leak, and EN/VI subtitle badges appear only once auto-verified. */
import { $, G, ui, dm, esc, getJSON, loadFilmMeta, filmMetadataFor, safeUrl, when } from "./state.js";
import { dopLinks, filmFacts, genreHTML, posterHTML, TBA } from "./festivals.js";
import { HOME_VIDEO_CONFIG, TORRENT_LINKS, SUBTITLE_LINKS, fillLink } from "./homevideoconfig.js";

var HV={data:null,err:false,loading:false,wait:[]};
var MIN_YEAR=2026;
var CAT_LABEL={blockbuster:"Box Office",acclaimed:"Acclaimed",arthouse:"Arthouse",awards:"Awards",festival:"Festival",watchlist_dop:"Watchlist DoP",pinned:"Pinned"};
var CAT_ORDER=["blockbuster","acclaimed","arthouse","awards","festival","watchlist_dop","pinned"];
var TENTPOLE_STUDIO=/\b(warner|wb\b|universal|disney|buena vista|20th century|marvel|pixar|lucasfilm|sony|columbia|paramount|lionsgate|lions gate|amazon mgm|mgm)\b/i;
var ARTHOUSE_COMPANY=/\b(a24|neon|mubi|ifc films|janus films|sideshow|bleecker street|magnolia|oscilloscope|strand releasing|kino lorber|cohen media|curzon|altitude|picturehouse|studiocanal|pathe|gaumont|mk2|losange|wild bunch|haut et court|pyramide|arte|film4|bbc film|bfi|hanway|protagonist|match factory|goodfellas|charades|celluloid dreams|coproduction office|el deseo|lucky red|rai cinema|beta cinema|komplizen|zentropa|nordisk|cj enm|showbox|lotte|gaga|bitters end)\b/i;
var ARTHOUSE_SERVICE=/\b(mubi|criterion channel|shudder|sundancenow|sundance now|ifc films unlimited|metrograph|ovid)\b/i;
var AWARDS_BADGE=/\b(oscars?|academy|bafta|golden globes?|gotham|spirit|asc|bsc|cesar|césar|goya|critics choice|sag|dga|pga|wga|bifa|ida|cinema eye|awards?)\b/i;
var MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
function todayStr(){return new Date(Date.now()+7*3600000).toISOString().slice(0,10)}
function isAdmin(){try{return/[?&]admin=1(?:&|$)/.test(location.search)}catch(e){return false}}
function hasTor(f){return Boolean(f&&f.tor&&f.tor.ok)}
function pvodDate(f){
  if(!f)return"";
  var d=[];
  if(f.pvod)d.push(f.pvod);
  if(f.vod&&f.vod.date&&f.vod.type==="PVOD")d.push(f.vod.date);
  return d.sort()[0]||"";
}
function hasHomeRel(f){return Boolean(f&&(pvodDate(f)||(f.vod&&f.vod.date)||(f.disc&&f.disc.date)))}
function dayDiff(a,b){return Math.round((Date.parse(a+"T00:00:00Z")-Date.parse(b+"T00:00:00Z"))/86400000)}
function parseUSD(s){
  if(typeof s==="number")return isFinite(s)&&s>0?s:0;
  var t=String(s||"").replace(/,/g,"");
  var m=t.match(/(\d+(?:\.\d+)?)\s*(?:[–-]\s*\d+(?:\.\d+)?\s*)?(billion|million|bn\b|m\b)?/i);
  if(!m)return 0;
  var n=parseFloat(m[1]),u=(m[2]||"").toLowerCase();
  return u.indexOf("b")===0?n*1e9:u.indexOf("m")===0?n*1e6:n;
}
// Strict Leak check: Pre-PVOD, positively confirmed exclusive SVOD (never assume !th means exclusive), or early theatrical (<= 45d)
function isLeak(f,today){
  if(!hasTor(f))return false;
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
  loadFilmMeta().then(function(){if(HV.data&&HV.data.films&&ui.r.v==="homevideo")renderHomeVideo()});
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
function dropDate(f,today){
  var a=availDate(f,today);
  if(a)return a;
  if(hasTor(f)&&isLeak(f,today))return f.verAt||today;
  if(hasTor(f)&&!hasHomeRel(f)&&f.th)return f.verAt||f.th;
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
// Sync ALL category tags (Box Office, Acclaimed, Arthouse, Awards, Festival, Watchlist DoP, Pinned) with live shared film metadata & Watchlist links
function effectiveCats(f,m,dopHtml){
  var cats=(f.cats||[]).slice(),sig=f.sig||{};
  m=m||filmMetadataFor({t:f.t,y:f.y,im:f.imdb})||{};
  var add=function(c){if(cats.indexOf(c)<0)cats.push(c)};
  var ir=parseFloat(String(sig.imdbRating||m.ir||"")),iv=parseInt(String(m.iv||"").replace(/,/g,""),10);
  var rt=parseInt(String(sig.rt||m.rt||""),10),mc=parseInt(String(sig.mc||m.mc||""),10);
  var hasIr=!isNaN(ir)&&ir>0,hasRt=!isNaN(rt)&&rt>0,hasMc=!isNaN(mc)&&mc>0;
  var floorOk=(hasIr||hasRt||hasMc)?((hasIr&&ir>=6.5)||(hasRt&&rt>=65)||(hasMc&&mc>=61)):true;

  // Box Office
  if(floorOk){
    var gro=Math.max(+sig.gro||0,parseUSD(m.gro)),bud=parseUSD(m.bud);
    if(gro>=20e6||bud>=40e6)add("blockbuster");
  }
  // Acclaimed
  if((hasRt&&rt>=80)||(hasMc&&mc>=72)||(hasIr&&ir>=7.5&&(isNaN(iv)||iv>=1000)))add("acclaimed");
  // Arthouse
  if(floorOk){
    var studio=(f.disc&&f.disc.studio)||m.studio||"",on=(f.vod&&f.vod.on)||m.on||"";
    var comps=Array.isArray(m.companies)?m.companies:[];
    var isTentpole=(studio&&TENTPOLE_STUDIO.test(studio))||comps.some(function(c){return TENTPOLE_STUDIO.test(c)});
    if(!isTentpole&&((on&&ARTHOUSE_SERVICE.test(on))||(studio&&ARTHOUSE_COMPANY.test(studio))||comps.some(function(c){return ARTHOUSE_COMPANY.test(c)})))add("arthouse");
  }
  // Awards & Festival from badges if not already tagged
  (f.badges||[]).forEach(function(b){
    if(AWARDS_BADGE.test(String(b||"")))add("awards");
    else if(b)add("festival");
  });
  // Watchlist DoP
  var tracked=(f.dop||[]).some(function(d){return d&&d.s});
  if(!tracked){
    if(dopHtml===undefined){
      var dop=(f.dop||[]).length?f.dop.map(function(p){return typeof p==="string"?p:p.n}):m.dop||[];
      dopHtml=dop.length?dopLinks(dop):"";
    }
    if(/href="#dop-/.test(dopHtml||""))tracked=true;
  }
  if(tracked)add("watchlist_dop");

  return CAT_ORDER.filter(function(c){return cats.indexOf(c)>=0});
}
// Only mark torrent quality / Leak / EN / VI subtitles when auto-verified; show no torrent pill when not yet found
function pills(f,today){
  var out=[];
  if(hasTor(f)){
    if(isLeak(f,today))out.push('<span class="hv-p on">Leak</span>');
    if(f.tor.best)out.push('<span class="hv-p on">'+esc(f.tor.best)+"</span>");
  }
  if(f.sub){
    if(f.sub.vi)out.push('<span class="hv-p on">VI Sub</span>');
    if(f.sub.en)out.push('<span class="hv-p on">EN Sub</span>');
  }
  return out.join("");
}
// Display ALL matched category tags (Box Office, Acclaimed, Arthouse, Awards, Festival, Watchlist DoP, Pinned) plus clickable festival/award badges
function badgeHtml(f,cats){
  var out=[],fests=f.fest||[];
  (cats||f.cats||[]).filter(function(c){return CAT_LABEL[c]}).forEach(function(c){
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
// The film's facts are drawn exactly as in Trending Films (poster, genre, credits, ratings, money, camera, dates); under
// them, what belongs to this page
function card(f,today){
  var m=filmMetadataFor({t:f.t,y:f.y,im:f.imdb})||{},sig=f.sig||{},dop=(f.dop||[]).length?f.dop.map(function(p){return typeof p==="string"?p:p.n}):m.dop||[],dir=(f.dir||[]).length?f.dir:m.dir||[];
  var dopHtml=dop.length?dopLinks(dop):TBA;
  var cats=effectiveCats(f,m,dopHtml);
  var x=Object.assign({},m,{t:f.t,y:f.y,im:f.imdb||m.im||"",img:f.img||m.img||"",dir:dir,dop:dop,ir:sig.imdbRating||m.ir||0,rt:sig.rt?String(sig.rt).replace(/%?$/,"%"):m.rt||"",gro:m.gro||(+sig.gro>0?"$"+Math.round(sig.gro).toLocaleString("en-US"):"")});
  return'<li class="film hv-card" data-k="'+esc(f.k)+'">'+posterHTML(x)+'<div class="fb hv-bd"><h4 class="hv-t">'+esc(f.t)+(f.y?' <span class="hv-y">'+esc(String(f.y))+"</span>":"")+(f.ot&&f.ot!==f.t?'<span class="orig hv-ot">'+esc(f.ot)+"</span>":"")+"</h4>"
    +genreHTML(x)+'<div class="cr"><span><em>Director</em>'+(dir.length?esc(dir.join(", ")):TBA)+"</span><span><em>Cinematographer</em>"+dopHtml+"</span></div>"+filmFacts(x,"","",false,{bare:true})
    +(function(p){return p?'<div class="hv-ps">'+p+"</div>":""})(pills(f,today))
    +badgeHtml(f,cats)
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
  var pendingN=admin?d.films.filter(function(x){return!(x.y&&+x.y<MIN_YEAR)&&!hasTor(x)}).length:0;
  var L=d.films.filter(function(x){
    if(x.y&&+x.y<MIN_YEAR)return false;
    if(showPending){if(hasTor(x))return false}
    else{
      var dd=dropDate(x,today);
      if(!q){if(!dd||dd<cutoff)return false}
      else if(!dd&&!hasHomeRel(x))return false;
    }
    if(cat&&effectiveCats(x).indexOf(cat)<0)return false;
    if(q&&[x.t,x.ot||"",(x.dir||[]).join(" "),(x.dop||[]).map(function(z){return z.n}).join(" "),(x.badges||[]).join(" "),x.vod&&x.vod.on||"",x.disc&&x.disc.studio||""].join(" ").toLowerCase().indexOf(q)<0)return false;
    return true;
  });
  L.sort(function(a,b){
    var la=isLeak(a,today),lb=isLeak(b,today);
    if(la!==lb)return la?-1:1;
    var da=dropDate(a,today),db=dropDate(b,today);
    if(da||db)return da&&db?(da<db?1:da>db?-1:a.t.localeCompare(b.t)):da?-1:1;
    var na=nextDate(a,today),nb=nextDate(b,today);
    if(na||nb)return na&&nb?(na<nb?-1:na>nb?1:a.t.localeCompare(b.t)):na?-1:1;
    return a.t.localeCompare(b.t);
  });
  var lim=G.hvAll?L.length:30;
  var shown=L.slice(0,lim);
  var groups=[],gMap={};
  shown.forEach(function(x){
    var g=showPending?"Pending":groupTitle(x,dropDate(x,today),today);
    if(!gMap[g]){gMap[g]={t:g,items:[]};groups.push(gMap[g])}
    gMap[g].items.push(x);
  });
  var body=groups.map(function(g){
    return'<h3 class="dayh">'+esc(g.t)+' <span class="n">'+g.items.length+'</span></h3><ul class="films hv-list">'+g.items.map(function(x){return card(x,today)}).join("")+"</ul>";
  }).join("");
  box.innerHTML='<div class="mtools hv-tools"><label class="vh" for="hvQ">Search torrent</label><input id="hvQ" class="search" type="search" placeholder="Title, director, DoP, festival…" value="'+esc(G.hvQ||"")+'" autocomplete="off"><label class="vh" for="hvCat">Category</label><select id="hvCat">'+OPTS.map(function(o){return'<option value="'+esc(o[0])+'"'+(o[0]===cat?" selected":"")+">"+esc(o[1])+"</option>"}).join("")+'</select>'+(admin?'<button type="button" class="linkbtn" id="hvPending">'+(showPending?"Show releases":"Unverified ("+pendingN+")")+"</button>":"")+"</div>"
    +'<p class="rl-src">All 2026+ VOD &amp; Blu-ray releases from Releases · clean HD+ torrent &amp; EN/VI subtitle badges shown once auto-verified'+(d.updatedAt?" · checked every 4 hours, last "+esc(when(d.updatedAt)):"")+"</p>"
    +(body||'<p class="empty">No release here'+(cat||q?" with these filters":"")+".</p>")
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
