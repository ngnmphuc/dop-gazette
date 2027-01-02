/* ---------- Home Video / Torrent helpers (merged into #releases) ----------
   Loads data/home-video.json independently of data/releases.json, matches records strictly by
   IMDb ID -> norm(title)|year -> unique norm(title)|(year +/- 1), computes the 7 category tags,
   auto-verified quality/Leak/EN-VI subtitle pills, 8 torrent + 7 subtitle links, and recent alerts. */
import { esc, getJSON, filmMetadataFor, when } from "./state.js?v=b1373db";
import { dopLinks } from "./festivals.js?v=b1373db";
import { HOME_VIDEO_CONFIG, TORRENT_LINKS, SUBTITLE_LINKS, TV_TORRENT_LINKS, TV_SUBTITLE_LINKS, fillLink, fillTvLink } from "./homevideoconfig.js?v=b1373db";

var HV={data:null,err:false,loading:false,wait:[]};
var MIN_YEAR=2026;
var CAT_LABEL={blockbuster:"Box Office",acclaimed:"Acclaimed",arthouse:"Arthouse",awards:"Awards & Festivals",festival:"Awards & Festivals",watchlist_dop:"Watchlist DoP",pinned:"Pinned"};
var CAT_ORDER=["blockbuster","acclaimed","arthouse","awards","festival","watchlist_dop","pinned"];
var HV_OPTS=[["","All films"],["blockbuster","Box Office"],["acclaimed","Acclaimed"],["arthouse","Arthouse"],["awards_festival","Awards & Festivals"],["watchlist_dop","Watchlist DoPs"]];
var TENTPOLE_STUDIO=/\b(warner|wb\b|universal|disney|buena vista|20th century|marvel|pixar|lucasfilm|sony|columbia|paramount|lionsgate|lions gate|amazon mgm|mgm)\b/i;
var ARTHOUSE_COMPANY=/\b(a24|neon|mubi|ifc films|janus films|sideshow|bleecker street|magnolia|oscilloscope|strand releasing|kino lorber|cohen media|curzon|altitude|picturehouse|studiocanal|pathe|gaumont|mk2|losange|wild bunch|haut et court|pyramide|arte|film4|bbc film|bfi|hanway|protagonist|match factory|goodfellas|charades|celluloid dreams|coproduction office|el deseo|lucky red|rai cinema|beta cinema|komplizen|zentropa|nordisk|cj enm|showbox|lotte|gaga|bitters end)\b/i;
var ARTHOUSE_SERVICE=/\b(mubi|criterion channel|shudder|sundancenow|sundance now|ifc films unlimited|metrograph|ovid)\b/i;
var AWARDS_BADGE=/\b(oscars?|academy|bafta|golden globes?|gotham|spirit|asc|bsc|cesar|césar|goya|critics choice|sag|dga|pga|wga|bifa|ida|cinema eye|awards?)\b/i;
var ALERT_LABEL={leak:"LEAK",release:"NEW 1080p+",tv_ep:"TV EP",upgrade:"BLURAY"};
var HV_SEEN_KEY="dg.relAlertsSeen";

function cleanTitle(t){
  return String(t||"")
    .replace(/\s*\(\s*(?:19|20)\d{2}\s*\)\s*$/g,"")
    .replace(/\s*\[\s*(?:19|20)\d{2}\s*\]\s*$/g,"")
    .replace(/\s*\(\s*(?:secret screening|work[- ]in[- ]progress|special screening|sneak preview)\s*\)\s*$/gi,"")
    .replace(/\s+/g," ")
    .trim();
}
function hvNorm(s){
  return cleanTitle(s)
    .replace(/[łŁ]/g,"l").replace(/[øØ]/g,"o").replace(/[đĐ]/g,"d").replace(/[ß]/g,"ss").replace(/[æÆ]/g,"ae").replace(/[œŒ]/g,"oe")
    .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
}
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
  // Respect the verified catalog flag until the first official home release.
  if(f.tor.leak===true)return true;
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
function flush(){var w=HV.wait;HV.wait=[];w.forEach(function(f){try{f()}catch(e){}})}
function loadHV(done){
  if(done)HV.wait.push(done);
  if(HV.data||HV.loading){if(HV.data)flush();return}
  HV.loading=true;HV.err=false;
  getJSON(HOME_VIDEO_CONFIG.dataUrl)
    .then(function(v){if(!v||!Array.isArray(v.films))throw new Error("bad");HV.data=v},function(){HV.err=true})
    .then(function(){HV.loading=false;flush()});
}
function retryHV(done){HV.err=false;HV.data=null;loadHV(done)}

// Index home-video.json records for deterministic matching: IMDb ID -> norm(title)|year -> unique norm(title)|(year +/- 1)
function buildHvIndex(films){
  var byImdb={},byExact={},byTitle={};
  (films||[]).forEach(function(f){
    if(!f)return;
    var im=String(f.imdb||"").toLowerCase();
    if(/^tt\d+$/.test(im)&&!byImdb[im])byImdb[im]=f;
    var nt=hvNorm(f.t),y=+f.y||0;
    if(nt&&y){
      var ek=nt+"|"+y;
      if(!byExact[ek])byExact[ek]=f;
      if(!byTitle[nt])byTitle[nt]=[];
      byTitle[nt].push(f);
    }
  });
  return{byImdb:byImdb,byExact:byExact,byTitle:byTitle};
}
function matchHvFilm(idx,x){
  if(!idx||!x)return null;
  var im=String(x.imdb||x.im||"").toLowerCase();
  if(/^tt\d+$/.test(im)&&idx.byImdb[im])return idx.byImdb[im];
  var nt=hvNorm(x.t),y=+x.y||0;
  if(!nt||!y)return null;
  var conflict=function(h){var him=String((h&&h.imdb)||"").toLowerCase();return Boolean(im&&him&&im!==him)};
  var exact=idx.byExact[nt+"|"+y];
  if(exact&&!conflict(exact))return exact;
  var near=(idx.byTitle[nt]||[]).filter(function(h){var hy=+h.y||0;return hy&&Math.abs(hy-y)===1&&!conflict(h)});
  return near.length===1?near[0]:null;
}

// Sync ALL 7 category tags (Box Office, Acclaimed, Arthouse, Awards, Festival, Watchlist DoP, Pinned) with shared metadata & Watchlist
function effectiveCats(f,m,dopHtml){
  var cats=((f&&f.cats)||[]).slice(),sig=(f&&f.sig)||{};
  m=m||filmMetadataFor({t:f.t,y:f.y,im:f.imdb||f.im})||{};
  var add=function(c){if(cats.indexOf(c)<0)cats.push(c)};
  var ir=parseFloat(String(sig.imdbRating||f.ir||m.ir||"")),iv=parseInt(String(m.iv||"").replace(/,/g,""),10);
  var rt=parseInt(String(sig.rt||f.rt||m.rt||""),10),mc=parseInt(String(sig.mc||f.mc||m.mc||""),10);
  var hasIr=!isNaN(ir)&&ir>0,hasRt=!isNaN(rt)&&rt>0,hasMc=!isNaN(mc)&&mc>0;
  var floorOk=(hasIr||hasRt||hasMc)?((hasIr&&ir>=6.5)||(hasRt&&rt>=65)||(hasMc&&mc>=61)):true;

  if(floorOk){
    var gro=Math.max(+sig.gro||0,parseUSD(f.gro),parseUSD(m.gro)),bud=parseUSD(m.bud);
    if(gro>=20e6||bud>=40e6)add("blockbuster");
  }
  if((hasRt&&rt>=80)||(hasMc&&mc>=72)||(hasIr&&ir>=7.5&&(isNaN(iv)||iv>=1000)))add("acclaimed");
  if(floorOk){
    var studio=(f.disc&&f.disc.studio)||f.studio||m.studio||"",on=(f.vod&&f.vod.on)||f.on||m.on||"";
    var comps=Array.isArray(m.companies)?m.companies:[];
    var isTentpole=(studio&&TENTPOLE_STUDIO.test(studio))||comps.some(function(c){return TENTPOLE_STUDIO.test(c)});
    if(!isTentpole&&((on&&ARTHOUSE_SERVICE.test(on))||(studio&&ARTHOUSE_COMPANY.test(studio))||comps.some(function(c){return ARTHOUSE_COMPANY.test(c)})))add("arthouse");
  }
  (f.badges||[]).forEach(function(b){
    if(AWARDS_BADGE.test(String(b||"")))add("awards");
    else if(b)add("festival");
  });
  var tracked=(f.dop||[]).some(function(d){return d&&d.s});
  if(!tracked){
    if(dopHtml===undefined){
      var dop=(f.dop||[]).length?f.dop.map(function(p){return typeof p==="string"?p:p.n}):m.dop||[];
      dopHtml=dop.length?dopLinks(dop):"";
    }
    if(/class="dp wl"/.test(dopHtml||""))tracked=true;
  }
  if(tracked)add("watchlist_dop");

  return CAT_ORDER.filter(function(c){return cats.indexOf(c)>=0});
}
// Only mark torrent quality / Leak / EN / VI subtitles when auto-verified; never show "Waiting clean release"
function hvPills(f,today){
  if(!f)return"";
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
function hvBadges(f,cats){
  var out=[],fests=(f&&f.fest)||[];
  (cats||(f&&f.cats)||[]).filter(function(c){return CAT_LABEL[c]}).forEach(function(c){
    var badge='<span class="hv-b">'+esc(CAT_LABEL[c])+"</span>";
    if(!out.includes(badge))out.push(badge);
  });
  ((f&&f.badges)||[]).forEach(function(b){
    var m=fests.find(function(e){return e&&e.n&&b.toLowerCase().indexOf(e.n.toLowerCase())===0});
    if(m&&m.id)out.push('<a class="hv-b aw" href="#festival-'+esc(m.id)+'">'+esc(b)+"</a>");
    else out.push('<span class="hv-b aw">'+esc(b)+"</span>");
  });
  return out.length?'<div class="hv-bs">'+out.join("")+"</div>":"";
}
function linkList(L,f){
  return L.map(function(t){
    var l=fillLink(t,f);
    return l?'<a href="'+esc(l.href)+'" target="_blank" rel="noopener noreferrer">'+esc(l.label)+" ↗</a>":"";
  }).join("");
}
function hvLinksHTML(f){
  return'<p class="hv-l"><span class="hv-lh">Torrent</span>'+linkList(TORRENT_LINKS,f)+"</p>"
    +'<p class="hv-l"><span class="hv-lh">Subtitles (EN / VI)</span>'+linkList(SUBTITLE_LINKS,f)+"</p>";
}
function tvLinkList(L,tv){
  return L.map(function(t){
    var l=fillTvLink(t,tv);
    return l?'<a href="'+esc(l.href)+'" target="_blank" rel="noopener noreferrer">'+esc(l.label)+" ↗</a>":"";
  }).join("");
}
function hvTvLinksHTML(tv){
  return'<p class="hv-l"><span class="hv-lh">Torrent</span>'+tvLinkList(TV_TORRENT_LINKS,tv)+"</p>"
    +'<p class="hv-l"><span class="hv-lh">Subtitles (EN / VI)</span>'+tvLinkList(TV_SUBTITLE_LINKS,tv)+"</p>";
}

function getAlertsSeen(){try{return Number(localStorage.getItem(HV_SEEN_KEY))||0}catch(e){return 0}}
function markAlertsSeen(ms){try{localStorage.setItem(HV_SEEN_KEY,String(ms||Date.now()))}catch(e){}}
function releaseFilters(prefix,query,options,selected,cleanOnly){
  var label=prefix==="tv"?"Search series":"Search films";
  var choices=options.map(function(o){
    return '<option value="'+esc(o[0])+'"'+(o[0]===selected?" selected":"")+'>'+esc(o[0]?o[1]:"All categories")+'</option>';
  }).join("");
  return '<label class="vh" for="'+prefix+'Q">'+label+'</label>'
    +'<input class="search" id="'+prefix+'Q" type="search" placeholder="Title, director, DoP, platform…" value="'+esc(query||"")+'" autocomplete="off">'
    +'<label class="vh" for="'+prefix+'Cat">Category</label><select id="'+prefix+'Cat">'+choices+'</select>'
    +'<button type="button" class="chip hv-clean" id="'+prefix+'Clean" aria-pressed="'+(cleanOnly?"true":"false")+'">Verified clean</button>';
}

function alertsHTML(alerts,open){
  var seenDrops=new Set(),films=HV.data&&HV.data.films||[];
  var list=(alerts||[]).filter(function(a){
    if(!a||!a.t||!Object.hasOwn(ALERT_LABEL,a.type))return false;
    if(a.type==="tv_ep"){
      if(!a.ep||!a.imdb)return false;
    }else if(a.media==="tv"||!films.some(function(f){
      return f.media!=="tv"&&hasTor(f)&&(a.imdb?a.imdb===f.imdb:hvNorm(a.t)===hvNorm(f.t)&&+a.y===+f.y);
    }))return false;
    var key=[a.imdb||hvNorm(a.t)+"|"+a.y,a.ep||"",a.type==="upgrade"].join("|");
    if(seenDrops.has(key))return false;
    seenDrops.add(key);
    return true;
  }).slice(0,20);
  if(!list.length)return"";
  var seen=getAlertsSeen();
  var isNew=function(a){var ms=Date.parse(a.at||"")||0;return ms>seen};
  var newN=list.filter(isNew).length;
  var rows=list.slice(0,15).map(function(a){
    var tag=ALERT_LABEL[a.type]||String(a.type||"UPDATE").toUpperCase();
    var title=a.ep?(esc(a.t)+" "+esc(a.ep)):(esc(a.t)+(a.y?" ("+esc(String(a.y))+")":""));
    var meta=[a.best||"",a.on||"",a.at?when(a.at):""].filter(Boolean).join(" · ");
    return'<li class="rl-ali'+(isNew(a)?" is-new":"")+'"><span class="rl-altg'+(a.type==="leak"?" leak":"")+'">'+esc(tag)+'</span><span class="rl-alt">'+title+'</span>'+(meta?'<span class="rl-alm">'+esc(meta)+"</span>":"")+"</li>";
  }).join("");
  return'<details class="rl-al" id="rlAlerts"'+(open?" open":"")+'><summary><span class="rl-al-h">Recent drops &amp; alerts</span><span class="rl-al-r">'+(newN>0?'<span class="hv-new">'+newN+" new</span> ":"")+'<span class="n">'+list.length+'</span></span></summary><div class="rl-al-bd"><ul class="rl-all">'+rows+'</ul><p class="rl-al-f"><a href="rss-releases.xml" type="application/rss+xml">RSS feed (rss-releases.xml)</a>'+(newN>0?' · <button type="button" class="linkbtn" id="rlAlertsSeen">Mark seen</button>':"")+"</p></div></details>";
}

export { HV, MIN_YEAR, CAT_LABEL, CAT_ORDER, HV_OPTS, HOME_VIDEO_CONFIG, cleanTitle, hvNorm, isAdmin, hasTor, pvodDate, hasHomeRel, dayDiff, isLeak, loadHV, retryHV, buildHvIndex, matchHvFilm, effectiveCats, hvPills, hvBadges, hvLinksHTML, hvTvLinksHTML, markAlertsSeen, releaseFilters, alertsHTML };
