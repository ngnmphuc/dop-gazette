/* ---------- Releases (#releases) ----------
   Curated release calendar (In theaters, VOD / Streaming, Blu-ray, Watchlist DoPs) merging data/releases.json
   with data/home-video.json and data/film-metadata.json. Only editorially qualified films (matching at least one
   of the 7 category filters: Box Office, Acclaimed, Arthouse, Awards, Festival, Watchlist DoP, Pinned) are listed.
   All 4 tabs share the unified VOD-standard film card; VOD/Blu-ray/Leak cards also carry auto-verified pills and
   8 torrent + 7 subtitle links. An Available / Upcoming switcher puts released drops at the top without scrolling. */
import { releaseDirectors } from "./people.js?v=b1373db";
import { nomineeFilm } from "./trendingfilmcore.js?v=b1373db";
import { renderReleasesTV } from "./tv.js?v=b1373db";
import { mediaSwitch, posterHTML, dopLinks, filmFacts, genreHTML, TBA, trailerUrl } from "./festivals.js?v=b1373db";
import { $, D, G, ui, dm, esc, festFilms, getJSON, loadFilmMeta, filmMetadataFor, filmsNamed, norm, slug, when } from "./state.js?v=b1373db";
import { HV, MIN_YEAR, HV_OPTS, cleanTitle, hvNorm, isAdmin, hasTor, dayDiff, isLeak, loadHV, retryHV, buildHvIndex, matchHvFilm, effectiveCats, hvPills, hvBadges, hvLinksHTML, markAlertsSeen, releaseFilters, alertsHTML } from "./homevideo.js?v=b1373db";
import { scriptChipHTML } from "./screenplays.js?v=b1373db";

var REL={data:null,err:false,loading:false};
var MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
function todayStr(d){return(d&&d.today)||new Date(Date.now()+7*3600000).toISOString().slice(0,10)}
function loadReleases(done){
  var rerun=function(){if(REL.data&&ui.r.v==="releases")renderReleases()};
  loadFilmMeta().then(rerun);
  if(!HV.data&&!HV.loading&&!HV.err)loadHV(rerun);
  if(REL.data||REL.loading)return;
  REL.loading=true;REL.err=false;
  getJSON("releases.json")
    .then(function(v){if(!v||!Array.isArray(v.vod)||!Array.isArray(v.disc))throw new Error("bad");REL.data=v},function(){REL.err=true})
    .then(function(){REL.loading=false;if(done)done()});
}
function festIndex(){
  var m={};festFilms().forEach(function(o){var k=hvNorm(o.f.t||"");if(k&&!m[k])m[k]=o.e});return m;
}
var FD=null;
function festDops(){
  if(FD||!D.fest)return FD||{};
  FD={};var info=D.fest.filmInfo||{};
  festFilms().forEach(function(o){var k=hvNorm(o.f.t||""),v=o.f.dop||(o.f.wp&&info[o.f.wp]&&info[o.f.wp].dop)||"";if(k&&v&&!FD[k])FD[k]=String(v).split(/\s*(?:,|;|\band\b|&)\s*/).filter(Boolean)});
  return FD;
}
function dopsOf(x){
  var out=[];
  (x.dop||[]).forEach(function(p){var n=typeof p==="string"?p:(p&&p.n)||"";if(n)out.push(n)});
  if(out.length)return out;
  return festDops()[hvNorm(x.t)]||[];
}
function wlIndex(){
  var m={};((D.wl&&D.wl.names)||[]).forEach(function(w){var s=slug(w.name);[w.name].concat(w.hints||[]).forEach(function(h){var k=hvNorm(String(h).replace(/^[a-z]{2}(-[A-Za-z]{2})?:/,""));if(k&&!m[k])m[k]={n:w.name,s:s}})});return m;
}
function wlDops(x,wi){
  var tracked=(x.dop||[]).filter(function(p){return p&&typeof p==="object"&&p.s});
  if(tracked.length)return tracked;
  return dopsOf(x).map(function(n){return wi[hvNorm(n)]}).filter(Boolean);
}
var TYPE={SVOD:"Streaming",PVOD:"Digital (rent/buy)"};
var dayKey=function(d){return new Date(d+"T12:00:00Z")};
function dayHead(d,today){
  var diff=Math.round((dayKey(d)-dayKey(today))/86400000);
  var wd=new Intl.DateTimeFormat("en-GB",{weekday:"long",timeZone:"UTC"}).format(dayKey(d));
  return(diff===0?"Today · ":diff===1?"Tomorrow · ":"")+wd+", "+dm(dayKey(d));
}
function archiveGroup(d,today){
  if(!d)return"Released";
  if(dayDiff(today,d)<=6)return"This week";
  var p=d.split("-");
  return(MONTHS[+p[1]-1]||p[1])+" "+p[0];
}
function metaOf(x){
  var t=cleanTitle(x.t);
  var m=filmMetadataFor(Object.assign({},x,{t:t,im:x.im||x.imdb||""}));
  return m&&(m.im||m.dir&&m.dir.length)?m:nomineeFilm({t:t,y:x.y},x.y||+String(x.date||"").slice(0,4),dopsOf(x).join(", "),filmsNamed(t),norm)||m||{};
}
// Deduplicate people names folding diacritics (ł/l, ø/o, đ/d) and preferring diacritic-rich spelling
function uniqNames(list){
  var by={},order=[];
  (list||[]).forEach(function(p){
    var n=String(typeof p==="string"?p:(p&&p.n)||"").trim();
    var k=hvNorm(n);
    if(!k)return;
    if(!by[k]){by[k]=n;order.push(k)}
    else if(/[^\x00-\x7F]/.test(n)&&!/[^\x00-\x7F]/.test(by[k])){by[k]=n}
  });
  return order.map(function(k){return by[k]});
}
function mergeRecord(x,h,kind){
  var hv=h||{};
  var t=cleanTitle(x.t||hv.t||"");
  // When To Stream and JustWatch: the earlier of the two days
  var jwd=kind==="vod"&&hv.vod&&hv.vod.src==="justwatch"&&hv.vod.date||"";
  var date=kind==="thr"?(x.date||hv.th||""):jwd&&(!x.date||jwd<x.date)?jwd:x.date||(kind==="disc"?(hv.disc&&hv.disc.date):(hv.pvod||(hv.vod&&hv.vod.date)))||"";
  var vod=hv.vod||(kind==="vod"&&date?{date:date,type:x.type||"",on:x.on||""}:null);
  var disc=hv.disc||(kind==="disc"?{date:date,fmt:x.fmt||[],ed:x.ed||[],studio:x.studio||""}:null);
  return{
    _k:kind,
    k:hv.k||(hvNorm(t)+"|"+(x.y||hv.y||0)),
    t:t,
    ot:cleanTitle(hv.ot||x.ot||x.o||""),
    y:+(x.y||hv.y||0),
    date:date,
    type:x.type||(vod&&vod.type)||"",
    on:x.on||(vod&&vod.on)||"",
    fmt:(x.fmt&&x.fmt.length?x.fmt:(disc&&disc.fmt)||[]),
    ed:(x.ed&&x.ed.length?x.ed:(disc&&disc.ed)||[]),
    studio:x.studio||(disc&&disc.studio)||"",
    companies:hv.companies||x.companies||[],
    th:x.th||hv.th||"",
    rel:hv.rel||x.rel||"",
    relCountry:hv.relCountry||x.relCountry||"",
    jw:hv.jw||null,
    media:hv.media||x.media||"",
    season:hv.season||x.season||"",
    imdb:x.imdb||x.im||hv.imdb||"",
    img:x.img||hv.img||"",
    dir:releaseDirectors((hv.dir&&hv.dir.length?hv.dir:x.dir)||[]),
    dop:(hv.dop&&hv.dop.length?hv.dop:x.dop)||[],
    sig:hv.sig||{},
    ir:x.ir||x.imdbRating||(hv.sig&&hv.sig.imdbRating)||0,
    rt:x.rt||(hv.sig&&hv.sig.rt)||"",
    gro:x.gro||(hv.sig&&hv.sig.gro)||"",
    g:x.g||[],
    cats:hv.cats||[],
    badges:hv.badges||[],
    fest:hv.fest||[],
    tor:hv.tor||null,
    sub:hv.sub||null,
    pvod:hv.pvod||(x.type==="PVOD"?date:""),
    vod:vod,
    disc:disc,
    firstRel:hv.firstRel||"",
    svodExcl:Boolean(hv.svodExcl),
    verAt:hv.verAt||"",
    releaseKind:x.releaseKind||""
  };
}
function hvAsRecord(h,kind){
  var date=kind==="thr"?h.th||"":kind==="disc"?(h.disc&&h.disc.date)||"":(h.pvod||(h.vod&&h.vod.date)||"");
  return mergeRecord({t:h.t,y:h.y,date:date,imdb:h.imdb,img:h.img,th:h.th,media:h.media,season:h.season,type:h.vod&&h.vod.type,on:h.vod&&h.vod.on,fmt:h.disc&&h.disc.fmt,ed:h.disc&&h.disc.ed,studio:h.disc&&h.disc.studio},h,kind);
}
function catsFor(x,fi,wi){
  var m=metaOf(x);
  var dop=uniqNames(dopsOf(x).concat(m.dop||[]));
  var dopHtml=dop.length?dopLinks(dop):"";
  var cats=effectiveCats(x,m,dopHtml);
  if(fi&&fi[hvNorm(x.t)]&&cats.indexOf("festival")<0)cats.push("festival");
  if(wi&&wlDops(x,wi).length&&cats.indexOf("watchlist_dop")<0)cats.push("watchlist_dop");
  return cats;
}
function isQualified(x,fi,wi){return catsFor(x,fi,wi).length>0}
function formatTag(x,kind){
  if(kind==="thr")return'<span class="rl-k th">In theaters</span>';
  if(kind==="vod")return'<span class="rl-k'+(x.type==="PVOD"?" pv":"")+'">'+esc(x.type==="SVOD"?"Streaming"+(x.on?" · "+x.on:""):TYPE[x.type]||(x.on?"Streaming · "+x.on:"Streaming"))+"</span>";
  var fmts=x.fmt&&x.fmt.length?x.fmt:["Blu-ray"];
  return fmts.map(function(f){return'<span class="rl-k'+(f==="4K"?" k4":"")+'">'+esc(f)+"</span>"}).join("");
}
// Unified Trending-Films-standard card across all 4 Releases tabs with JustWatch Streaming, clickable trailer title/poster,
// auto-verified pills (Leak/quality/VI-EN Sub), all 7 category tags, and a clean bordered Torrent + Subtitles footer
function relCard(x,fi,kind,today){
  var e=fi[hvNorm(x.t)],m=metaOf(x);
  var dop=uniqNames(dopsOf(x).concat(m.dop||[]));
  var dir=releaseDirectors((x.dir&&x.dir.length?x.dir:[]).concat(m.dir||[]));
  var dopHtml=dop.length?dopLinks(dop):TBA;
  var ot=cleanTitle(x.ot||m.ot||m.o||"");
  if(ot&&hvNorm(ot)===hvNorm(x.t))ot="";
  var isTv=x.media==="tv"||m.media==="tv";
  var tag=(isTv?'<span class="tv-tag">TV Series'+(x.season?" · "+esc(x.season):"")+"</span>":"")+((kind==="thr"||kind==="vod")&&!x.date&&isLeak(x,today)?"":formatTag(x,kind));
  var extra=(kind==="disc"&&x.studio?'<span class="na">'+esc(x.studio)+"</span>":"")
    +(kind==="disc"&&x.ed&&x.ed.length?'<span class="na">'+esc(x.ed.join(" · "))+"</span>":"")
    +(e?'<a class="rl-f" href="#festival-'+esc(e.id)+'">'+esc(e.short||e.name)+"</a>":"");

  var sig=x.sig||{},cats=effectiveCats(x,m,dopHtml);
  if(e&&cats.indexOf("festival")<0)cats.push("festival");
  var jwLinks=(x.jw&&Array.isArray(x.jw.links)&&x.jw.links.length?x.jw.links:(x.jw&&Array.isArray(x.jw.providers)?x.jw.providers:[])).concat(Array.isArray(m.streaming)?m.streaming:[]);
  var factsObj=Object.assign({},m,{
    t:x.t,y:x.y,media:isTv?"tv":"",im:x.imdb||m.im||"",img:x.img||m.img||"",dir:dir,dop:dop,
    companies:x.companies&&x.companies.length?x.companies:m.companies,
    g:(x.g&&x.g.length?x.g:m.g)||[],
    ir:sig.imdbRating||x.ir||m.ir||0,
    rt:sig.rt?String(sig.rt).replace(/%?$/,"%"):(x.rt?String(x.rt).replace(/%?$/,"%"):m.rt||""),
    gro:m.gro||(+sig.gro>0?"$"+Math.round(sig.gro).toLocaleString("en-US"):x.gro||""),
    rel:x.rel||m.rel||"",
    relCountry:x.relCountry||m.relCountry||"",
    firstRel:x.firstRel||m.firstRel||"",
    th:x.th||m.th||"",
    pvod:x.pvod||m.pvod||"",
    svod:(x.vod&&x.vod.date)||m.svod||"",
    bd:(x.disc&&x.disc.date)?{d:x.disc.date}:(m.bd||null),
    on:x.on||m.on||"",
    streaming:jwLinks
  });
  var trUrl=trailerUrl(factsObj,x.t,x.y);
  var pillStr=hvPills(x,today);
  var gHtml=genreHTML(factsObj)||'<div class="gn">Genre '+TBA+"</div>";
  var badgesHtml=hvBadges(x,cats);
  return'<li class="film rl-row hv-card" data-k="'+esc(x.k)+'">'+posterHTML(factsObj,trUrl)+'<div class="fb hv-bd">'
    +'<div class="rl-card-top"><h4 class="rl-t hv-t"><a class="film-tr" href="'+esc(trUrl)+'" target="_blank" rel="noopener noreferrer" title="Watch trailer on YouTube">'+esc(x.t)+'</a>'+(x.y?' <span class="rl-y hv-y">'+esc(String(x.y))+"</span>":"")+(ot?'<span class="orig hv-ot">'+esc(ot)+"</span>":"")+"</h4>"
    +'<div class="rl-m">'+tag+extra+scriptChipHTML(x.t,x.imdb||m.im||"")+"</div></div>"
    +gHtml
    +'<div class="cr"><span><em>Director</em>'+(dir.length?esc(dir.join(", ")):TBA)+"</span><span><em>Cinematographer</em>"+dopHtml+"</span></div>"
    +filmFacts(factsObj,x.t,x.y,isTv)
    +(pillStr||badgesHtml?'<div class="rl-tags">'+(pillStr?'<div class="hv-ps">'+pillStr+"</div>":"")+badgesHtml+"</div>":"")
    +'<div class="rl-links">'+hvLinksHTML(x)+"</div>"
    +"</div></li>";
}
function tabBar(tab,n){
  var T=[["thr","In theaters"],["vod","VOD / Streaming"],["disc","Blu-ray"],["dop","Watchlist DoPs"]];
  return'<div class="views rl-tabs" role="group" aria-label="Release type">'+T.map(function(t){return'<button type="button" data-reltab="'+t[0]+'" aria-pressed="'+(tab===t[0])+'">'+t[1]+(n[t[0]]!=null?' <span class="n">'+n[t[0]]+"</span>":"")+"</button>"}).join("")+"</div>";
}
function whenBar(whenMode,availN,upN,isHomeTab){
  var opts=isHomeTab
    ?[["avail","Available",availN],["up","Upcoming",upN]]
    :[["up","Upcoming",upN],["avail","Released",availN]];
  return'<div class="views rl-when-seg" role="group" aria-label="Release timing">'+opts.map(function(o){
    return'<button type="button" data-relwhen="'+o[0]+'" aria-pressed="'+(whenMode===o[0])+'">'+o[1]+' <span class="n">'+o[2]+"</span></button>";
  }).join("")+"</div>";
}
function matchesSearch(x,q,fi){
  if(!q)return true;
  var e=fi[hvNorm(x.t)],m=metaOf(x);
  var hay=[
    x.t,x.ot||"",m.ot||"",m.o||"",
    (x.dir||[]).join(" "),(m.dir||[]).join(" "),
    dopsOf(x).join(" "),(m.dop||[]).join(" "),
    (x.badges||[]).join(" "),
    (x.fest||[]).map(function(f){return f&&f.n||""}).join(" "),
    e?(e.name+" "+(e.short||"")):"",
    x.on||(x.vod&&x.vod.on)||"",
    x.studio||(x.disc&&x.disc.studio)||""
  ].join(" ").toLowerCase();
  return hay.indexOf(q)>=0;
}
function dedupeRecords(list){
  var out=[],byImdb={},byKey={};
  (list||[]).forEach(function(x){
    var im=String(x.imdb||"").toLowerCase();
    var nk=hvNorm(x.t)+"|"+(x.y||0);
    var prev=(/^tt\d+$/.test(im)&&byImdb[im])||byKey[nk]||null;
    if(prev){
      if(x.date&&(!prev.date||x.date<prev.date))prev.date=x.date;
      if(x.fmt&&x.fmt.length)prev.fmt=Array.from(new Set((prev.fmt||[]).concat(x.fmt)));
      if(x.ed&&x.ed.length)prev.ed=Array.from(new Set((prev.ed||[]).concat(x.ed)));
      if(!prev.tor&&x.tor)prev.tor=x.tor;
      if(!prev.sub&&x.sub)prev.sub=x.sub;
      if(!prev.imdb&&x.imdb)prev.imdb=x.imdb;
      if(!prev.img&&x.img)prev.img=x.img;
      return;
    }
    x=Object.assign({},x); // Watchlist merges must not change dates on other tabs.
    out.push(x);
    if(/^tt\d+$/.test(im))byImdb[im]=x;
    if(nk)byKey[nk]=x;
  });
  return out;
}
function buildThrList(d,hvFilms,hvIdx,today,fi,wi){
  var out=(d.thr||[])
    .filter(function(x){return!x.y||x.y>=MIN_YEAR})
    .map(function(x){return mergeRecord(x,matchHvFilm(hvIdx,x),"thr")})
    .filter(function(x){return isQualified(x,fi,wi)});
  // The calendar starts this month. Restore earlier openings from the retained catalog
  // and pin verified leaks even when no theatrical date has been announced.
  (hvFilms||[]).forEach(function(h){
    if(!h||h.media==="tv"||(h.y&&+h.y<MIN_YEAR))return;
    if(!isLeak(h,today)&&!(h.th&&h.th<=today&&dayDiff(today,h.th)<=365))return;
    var rec=hvAsRecord(h,"thr");
    if(isQualified(rec,fi,wi))out.push(rec);
  });
  return dedupeRecords(out);
}
function buildVodList(d,hvFilms,hvIdx,today,fi,wi){
  var out=[];
  (d.vod||[]).forEach(function(x){
    if(x.media==="tv"||x.y&&x.y<MIN_YEAR)return; // television has its own page (#releases-tv)
    var h=matchHvFilm(hvIdx,x);
    var rec=mergeRecord(x,h,"vod");
    if(!isQualified(rec,fi,wi))return;
    out.push(rec);
  });
  (hvFilms||[]).forEach(function(h){
    if(!h||h.media==="tv"||(h.y&&+h.y<MIN_YEAR))return;
    if(h.pvod||(h.vod&&h.vod.date)||isLeak(h,today)){
      var rec=hvAsRecord(h,"vod");
      if(!isQualified(rec,fi,wi))return;
      out.push(rec);
    }
  });
  return dedupeRecords(out);
}
function buildDiscList(d,hvFilms,hvIdx,fi,wi,today){
  var out=[];
  (d.disc||[]).filter(function(x){return x.y>=MIN_YEAR&&x.media!=="tv"}).forEach(function(x){
    var h=matchHvFilm(hvIdx,x);
    var rec=mergeRecord(x,h,"disc");
    if(!isQualified(rec,fi,wi))return;
    out.push(rec);
  });
  (hvFilms||[]).forEach(function(h){
    if(!h||h.media==="tv"||!(h.y>=MIN_YEAR))return;
    var hasBlurayTor=Boolean(h.tor&&h.tor.ok&&h.tor.tier==="bluray");
    if((h.disc&&h.disc.date)||hasBlurayTor){
      var rec=hvAsRecord(h,"disc");
      if(!rec.date&&hasBlurayTor)rec.date=h.verAt||(h.vod&&h.vod.date)||today||"";
      if(!isQualified(rec,fi,wi))return;
      out.push(rec);
    }
  });
  return dedupeRecords(out);
}
function buildDopList(thrL,vodL,discL,wi,today){
  // Prefer VOD > Blu-ray > In theaters when deduplicating a film across release windows on Watchlist DoPs
  var all=vodL.concat(discL,thrL).filter(function(x){
    if(x._k==="disc"&&!(x.y>=MIN_YEAR))return false;
    return wlDops(x,wi).length>0||effectiveCats(x).indexOf("watchlist_dop")>=0;
  });
  return dedupeRecords(all).sort(function(a,b){
    var la=isLeak(a,today),lb=isLeak(b,today);
    if(la!==lb)return la?-1:1;
    var da=a.date||"9999-99-99",db=b.date||"9999-99-99";
    return da<db?-1:da>db?1:a.t.localeCompare(b.t);
  });
}
function upcomingHTML(up,today,row,lim){
  var by={};up.forEach(function(x){(by[x.date]=by[x.date]||[]).push(x)});
  var shown=0,html="";
  Object.keys(by).sort().forEach(function(k){
    if(shown>=lim)return;
    var rows=by[k].slice(0,Math.max(0,lim-shown));shown+=rows.length;
    html+='<h3 class="dayh">'+esc(dayHead(k,today))+'</h3><ul class="films rl-list hv-list">'+rows.map(row).join("")+"</ul>";
  });
  return{html:html,shown:shown};
}
function archiveGroupsHTML(past,today,row,lim){
  var sorted=past.slice().sort(function(a,b){return a.date<b.date?1:a.date>b.date?-1:a.t.localeCompare(b.t)});
  var shown=sorted.slice(0,lim);
  var groups=[],gMap={};
  shown.forEach(function(x){
    var g=archiveGroup(x.date,today);
    if(!gMap[g]){gMap[g]={t:g,items:[]};groups.push(gMap[g])}
    gMap[g].items.push(x);
  });
  return groups.map(function(g){
    return'<h3 class="dayh">'+esc(g.t)+' <span class="n">'+g.items.length+'</span></h3><ul class="films rl-list hv-list">'+g.items.map(row).join("")+"</ul>";
  }).join("")+(sorted.length>lim?'<button type="button" class="more" id="hvAll">Show all ('+sorted.length+")</button>":"");
}
function renderReleases(){
  var box=$("relBox");
  if(!box)return;
  if(!HV.data&&!HV.err&&!HV.loading)loadHV(function(){if(ui.r.v==="releases")renderReleases()});
  $("relAlertsBox").innerHTML=HV.data&&Array.isArray(HV.data.alerts)?alertsHTML(HV.data.alerts,!!G.rlAlertsOpen):"";
  $("relMedia").innerHTML=mediaSwitch("releases",ui.r.p==="tv");
  if(ui.r.p==="tv"){renderReleasesTV(box);return}
  if(!REL.data){
    if(!REL.err)loadReleases(renderReleases);
    box.innerHTML=REL.err?'<p class="empty lerr" role="alert"><b>The release calendar could not be loaded.</b> <button type="button" class="linkbtn" id="relRetry">Retry</button></p>':'<p class="empty">Loading the release calendar…</p>';
    return;
  }
  var d=REL.data,tab=/^(vod|disc|dop)$/.test(G.relTab||"")?G.relTab:"thr",f=G.relF||"all",fi=D.fest?festIndex():{},wi=wlIndex();
  var today=todayStr(d),admin=isAdmin();
  var cutoff=new Date(Date.parse(today+"T00:00:00Z")-365*86400000).toISOString().slice(0,10);
  var hvFilms=(HV.data&&Array.isArray(HV.data.films))?HV.data.films:[];
  var hvIdx=buildHvIndex(hvFilms);

  var thrL=buildThrList(d,hvFilms,hvIdx,today,fi,wi);
  var vodL=buildVodList(d,hvFilms,hvIdx,today,fi,wi);
  var discL=buildDiscList(d,hvFilms,hvIdx,fi,wi,today);
  var dopAll=buildDopList(thrL,vodL,discL,wi,today);
  var all=tab==="thr"?thrL:tab==="vod"?vodL:tab==="disc"?discL:dopAll;
  var isHomeTab=tab==="vod"||tab==="disc";
  var defaultWhen=isHomeTab?"avail":"up";
  var whenMode=/^(avail|up)$/.test(G.relWhen||"")?G.relWhen:defaultWhen;
  var showPending=admin&&!!G.hvPending;
  var cat=G.hvCat||"";
  var q=(G.hvQ||"").toLowerCase().trim();
  var cleanOnly=!!G.hvClean;

  var FIL=tab==="dop"?[["all","All"],["thr","In theaters"],["vod","Streaming & digital"],["disc","Physical releases"]]:[];
  if(!FIL.some(function(z){return z[0]===f}))f="all";

  var keepChip=function(x,chip){
    if(tab==="dop"&&(chip==="thr"||chip==="vod"||chip==="disc"))return x._k===chip;
    return true;
  };
  var matchesCat=function(cats,selected){
    if(!selected)return true;
    if(selected==="awards_festival")return cats.indexOf("awards")>=0||cats.indexOf("festival")>=0;
    return cats.indexOf(selected)>=0;
  };
  var keepAll=function(x){
    if(!keepChip(x,f))return false;
    if(showPending&&hasTor(x))return false;
    if(cleanOnly&&!hasTor(x))return false;
    if(cat&&!matchesCat(catsFor(x,fi,wi),cat))return false;
    if(q&&!matchesSearch(x,q,fi))return false;
    return true;
  };

  var L=all.filter(keepAll);
  var counts=function(k){return all.filter(function(x){return keepChip(x,k)}).length};
  var row=function(x){
    var k=tab==="dop"?x._k:(tab==="vod"&&x.releaseKind==="disc"?"disc":tab);
    return relCard(x,fi,k,today);
  };

  var leaks=!showPending?L.filter(function(x){return isLeak(x,today)}).sort(function(a,b){return(b.verAt||"").localeCompare(a.verAt||"")||a.t.localeCompare(b.t)}):[];
  var leakKeys={};leaks.forEach(function(x){leakKeys[x.k]=1});
  var rest=L.filter(function(x){return!leakKeys[x.k]});
  var up=rest.filter(function(x){return x.date&&x.date>today});
  var avail=rest.filter(function(x){return x.date&&x.date<=today&&x.date>=cutoff&&(!x.y||x.y>=MIN_YEAR)});
  var availTotal=leaks.length+avail.length;

  var showAvail=Boolean(q)||whenMode==="avail";
  var showUp=Boolean(q)||whenMode==="up";

  var leakHtml=leaks.length
    ?'<section class="rl-leak" aria-labelledby="relLeakH"><h3 class="dayh rl-leakh" id="relLeakH">Leak <span class="n">'+leaks.length+'</span></h3><ul class="films rl-list hv-list">'+leaks.map(row).join("")+"</ul></section>"
    :"";

  var lim=G.relLim||60;
  var upRes=showUp?upcomingHTML(up,today,row,lim):{html:"",shown:0};
  var availHtml="";
  if(showAvail&&avail.length){
    var pastLim=(G.hvAll||q)?avail.length:30;
    availHtml='<section class="rl-past" aria-labelledby="relPastH"><h3 class="vh" id="relPastH">Released in the last 12 months</h3>'+archiveGroupsHTML(avail,today,row,pastLim)+"</section>";
  }
  var mainBody=isHomeTab
    ?(leakHtml+availHtml+upRes.html+(showUp&&up.length>upRes.shown?'<button type="button" class="more" id="relMore">Show more ('+(up.length-upRes.shown)+")</button>":""))
    :(leakHtml+upRes.html+(showUp&&up.length>upRes.shown?'<button type="button" class="more" id="relMore">Show more ('+(up.length-upRes.shown)+")</button>":"")+availHtml);

  var pendingN=admin?all.filter(function(x){return(!x.y||x.y>=MIN_YEAR)&&!hasTor(x)}).length:0;
  var hvTools='<div class="mtools hv-tools">'
    +releaseFilters("hv",G.hvQ,HV_OPTS,cat,cleanOnly)
    +(admin?'<button type="button" class="linkbtn" id="hvPending">'+(showPending?"Show releases":"Unverified ("+pendingN+")")+"</button>":"")
    +"</div>";

  var stale=tab==="vod"?!!(d.src&&d.src.wts&&d.src.wts.ok===false&&d.src.dvdsreleasedates&&d.src.dvdsreleasedates.ok===false&&d.src.bluray&&d.src.bluray.ok===false):tab==="disc"?!!(d.src&&d.src.bluray&&d.src.bluray.ok===false&&d.src.dvdsreleasedates&&d.src.dvdsreleasedates.ok===false):tab==="thr"?!!(d.src&&d.src.wts&&d.src.wts.ok===false):false;
  var hvErrBanner=HV.err?'<p class="rl-hv-err" role="status">Torrent &amp; subtitle verification data could not be loaded. <button type="button" class="linkbtn" id="hvRetry">Retry</button></p>':"";
  var srcLine=(d.updatedAt?"Calendar updated "+esc(when(d.updatedAt)):"")
    +(HV.data&&HV.data.updatedAt?" · Torrent checks "+esc(when(HV.data.updatedAt)):"")
    +(stale?" · <b>last update failed, earlier list shown</b>":"");

  var emptyMsg=!mainBody
    ?'<p class="empty">'+(tab==="dop"?"No release of a film shot by a Watchlist cinematographer here.":"No curated release here"+(f!=="all"||cat||q||cleanOnly?" with these filters":"")+".")+"</p>"
    :"";

  var countFor=function(list,home){
    if(home)return list.filter(function(x){return isLeak(x,today)||(x.date&&x.date<=today&&x.date>=cutoff&&(!x.y||x.y>=MIN_YEAR))}).length;
    return list.filter(function(x){return isLeak(x,today)||(x.date&&x.date>today)}).length;
  };
  var filRow=FIL.length
    ?'<div class="chips rl-fil" role="group" aria-label="Filter">'+FIL.map(function(z){var n=counts(z[0]);return n||z[0]==="all"||z[0]===f?'<button type="button" class="chip" data-relf="'+z[0]+'" aria-pressed="'+(f===z[0])+'">'+esc(z[1])+'<span class="n">'+n+"</span></button>":""}).join("")+"</div>"
    :"";
  box.innerHTML='<div class="rl-switches">'+tabBar(tab,{
      thr:countFor(thrL,false),
      vod:countFor(vodL,true),
      disc:countFor(discL,true),
      dop:countFor(dopAll,false)
    })
    +whenBar(whenMode,availTotal,up.length,isHomeTab)+"</div>"
    +hvErrBanner
    +hvTools
    +filRow
    +'<p class="rl-src">'+srcLine+"</p>"
    +mainBody
    +emptyMsg;

  $("relSub").textContent=availTotal+" available · "+up.length+" upcoming";
}
function relClick(e){
  var sum=e.target.closest&&e.target.closest("#rlAlerts > summary");
  if(sum){var det=sum.parentElement;G.rlAlertsOpen=!(det&&det.open);return}
  var t=e.target.closest&&e.target.closest("[data-reltab],[data-relwhen],[data-relf],#relMore,#relRetry,#hvRetry,#hvAll,#hvClean,#hvPending,#rlAlertsSeen");
  if(!t)return;
  if(t.id==="relRetry"){REL.err=false;renderReleases();return}
  if(t.id==="hvRetry"){retryHV(function(){if(REL.data&&ui.r.v==="releases")renderReleases()});return}
  if(t.id==="relMore"){G.relLim=(G.relLim||60)+60;renderReleases();return}
  if(t.id==="hvAll"){G.hvAll=true;renderReleases();return}
  if(t.id==="hvClean"){G.hvClean=!G.hvClean;G.hvAll=false;renderReleases();return}
  if(t.id==="hvPending"){G.hvPending=!G.hvPending;G.hvAll=false;renderReleases();return}
  if(t.id==="rlAlertsSeen"){markAlertsSeen(Date.now());G.rlAlertsOpen=true;renderReleases();return}
  if(t.hasAttribute("data-reltab")){
    G.relTab=t.getAttribute("data-reltab");
    G.relWhen=(G.relTab==="vod"||G.relTab==="disc")?"avail":"up";
    G.relF="all";G.relLim=60;G.hvAll=false;
  }else if(t.hasAttribute("data-relwhen")){
    G.relWhen=t.getAttribute("data-relwhen");
    G.relLim=60;G.hvAll=false;
  }else{
    G.relF=t.getAttribute("data-relf");
  }
  renderReleases();
}
function relInput(e){
  var t=e.target;if(!t)return;
  if(t.id==="hvCat"){G.hvCat=t.value;G.hvAll=false;renderReleases();var s=$("hvCat");if(s)s.focus();return}
  if(t.id==="hvQ"){G.hvQ=t.value;G.hvAll=false;var pos=t.selectionStart;renderReleases();var i=$("hvQ");if(i){i.focus();try{i.setSelectionRange(pos,pos)}catch(x){}}}
}
export { REL, loadReleases, renderReleases, relClick, relInput };
