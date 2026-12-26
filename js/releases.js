/* ---------- Releases (#releases) ----------
   Unified release calendar (In theaters, VOD / Streaming, Blu-ray, Watchlist DoPs) merging data/releases.json
   with data/home-video.json (auto-verified clean HD+ torrent quality, Leak, EN/VI subtitle badges, 7 category tags,
   8 torrent + 7 subtitle links, and recent drop alerts). */
import { nomineeFilm } from "./trendingfilmcore.js";
import { posterHTML, dopLinks, filmFacts, genreHTML, TBA, usdRow } from "./festivals.js";
import { $, D, G, ui, dm, esc, festFilms, getJSON, loadFilmMeta, filmMetadataFor, filmsNamed, norm, slug, when } from "./state.js";
import { HV, MIN_YEAR, HV_OPTS, hvNorm, isAdmin, hasTor, dayDiff, isLeak, loadHV, retryHV, buildHvIndex, matchHvFilm, effectiveCats, hvPills, hvBadges, hvLinksHTML, markAlertsSeen, alertsHTML } from "./homevideo.js";

var REL={data:null,err:false,loading:false};
var MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
var PAST_H={thr:"Released in theaters",dop:"Released"};
function todayStr(d){return(d&&d.today)||new Date(Date.now()+7*3600000).toISOString().slice(0,10)}
function loadReleases(done){
  var rerun=function(){if(REL.data&&ui.r.v==="releases")renderReleases()};
  loadFilmMeta().then(rerun);
  loadHV(rerun);
  if(REL.data||REL.loading)return;
  REL.loading=true;REL.err=false;
  getJSON("releases.json")
    .then(function(v){if(!v||!Array.isArray(v.vod)||!Array.isArray(v.disc))throw new Error("bad");REL.data=v},function(){REL.err=true})
    .then(function(){REL.loading=false;if(done)done()});
}
// Titles of the festival line-ups and awards (normalised) → the festival to link
function festIndex(){
  var m={};festFilms().forEach(function(o){var k=norm(o.f.t||"");if(k&&!m[k])m[k]=o.e});return m;
}
var FD=null;
function festDops(){
  if(FD||!D.fest)return FD||{};
  FD={};var info=D.fest.filmInfo||{};
  festFilms().forEach(function(o){var k=norm(o.f.t||""),v=o.f.dop||(o.f.wp&&info[o.f.wp]&&info[o.f.wp].dop)||"";if(k&&v&&!FD[k])FD[k]=String(v).split(/\s*(?:,|;|\band\b|&)\s*/).filter(Boolean)});
  return FD;
}
function dopsOf(x){
  var out=[];
  (x.dop||[]).forEach(function(p){var n=typeof p==="string"?p:(p&&p.n)||"";if(n)out.push(n)});
  if(out.length)return out;
  return festDops()[norm(x.t)]||[];
}
// Watchlist names and their other spellings → the cinematographer's page
function wlIndex(){
  var m={};((D.wl&&D.wl.names)||[]).forEach(function(w){var s=slug(w.name);[w.name].concat(w.hints||[]).forEach(function(h){var k=norm(String(h).replace(/^[a-z]{2}(-[A-Za-z]{2})?:/,""));if(k&&!m[k])m[k]={n:w.name,s:s}})});return m;
}
function wlDops(x,wi){
  var tracked=(x.dop||[]).filter(function(p){return p&&typeof p==="object"&&p.s});
  if(tracked.length)return tracked;
  return dopsOf(x).map(function(n){return wi[norm(n)]}).filter(Boolean);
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
  var m=filmMetadataFor(Object.assign({},x,{im:x.im||x.imdb||""}));
  return m&&(m.im||m.dir&&m.dir.length)?m:nomineeFilm({t:x.t,y:x.y},x.y||+String(x.date||"").slice(0,4),dopsOf(x).join(", "),filmsNamed(x.t),norm)||m||{};
}
function uniqNames(list){
  var out=[],seen={};
  (list||[]).forEach(function(p){
    var n=typeof p==="string"?p:(p&&p.n)||"";
    var k=slug(n);
    if(k&&!seen[k]){seen[k]=1;out.push(n)}
  });
  return out;
}
function mergeRecord(x,h,kind){
  var hv=h||{};
  var date=x.date||(kind==="disc"?(hv.disc&&hv.disc.date):(hv.pvod||(hv.vod&&hv.vod.date)))||"";
  var vod=hv.vod||(kind==="vod"?{date:date,type:x.type||"",on:x.on||""}:null);
  var disc=hv.disc||(kind==="disc"?{date:date,fmt:x.fmt||[],ed:x.ed||[],studio:x.studio||""}:null);
  return{
    _k:kind,
    k:hv.k||(hvNorm(x.t)+"|"+(x.y||hv.y||0)),
    t:x.t||hv.t||"",
    ot:hv.ot||x.ot||"",
    y:+(x.y||hv.y||0),
    date:date,
    type:x.type||(vod&&vod.type)||"",
    on:x.on||(vod&&vod.on)||"",
    fmt:(x.fmt&&x.fmt.length?x.fmt:(disc&&disc.fmt)||[]),
    ed:(x.ed&&x.ed.length?x.ed:(disc&&disc.ed)||[]),
    studio:x.studio||(disc&&disc.studio)||"",
    th:x.th||hv.th||"",
    imdb:x.imdb||x.im||hv.imdb||"",
    img:x.img||hv.img||"",
    dir:(hv.dir&&hv.dir.length?hv.dir:x.dir)||[],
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
  var date=kind==="disc"?(h.disc&&h.disc.date)||"":(h.pvod||(h.vod&&h.vod.date)||"");
  return mergeRecord({t:h.t,y:h.y,date:date,imdb:h.imdb,img:h.img,th:h.th,type:h.vod&&h.vod.type,on:h.vod&&h.vod.on,fmt:h.disc&&h.disc.fmt,ed:h.disc&&h.disc.ed,studio:h.disc&&h.disc.studio},h,kind);
}
function formatTag(x,kind){
  if(kind==="thr")return'<span class="rl-k th">In theaters</span>';
  if(kind==="vod")return'<span class="rl-k'+(x.type==="PVOD"?" pv":"")+'">'+esc(x.type==="SVOD"?"Streaming"+(x.on?" · "+x.on:""):TYPE[x.type]||(x.on?"Streaming · "+x.on:"Streaming"))+"</span>";
  var fmts=x.fmt&&x.fmt.length?x.fmt:["Blu-ray"];
  return fmts.map(function(f){return'<span class="rl-k'+(f==="4K"?" k4":"")+'">'+esc(f)+"</span>"}).join("");
}
function relCard(x,fi,kind,today,allowTorrent){
  var e=fi[norm(x.t)],m=metaOf(x);
  function pick(k){var a=x[k],b=m[k];return Array.isArray(a)&&a.length?a:Array.isArray(b)&&b.length?b:a&&!Array.isArray(a)?a:b&&!Array.isArray(b)?b:null}
  var dop=uniqNames(dopsOf(x).concat(m.dop||[]));
  var dir=uniqNames((x.dir&&x.dir.length?x.dir:m.dir)||[]);
  var dopHtml=dop.length?dopLinks(dop):TBA;
  var tag=formatTag(x,kind);
  var extra=(kind==="vod"&&x.th?'<span class="na">In theaters '+esc(dm(dayKey(x.th)))+"</span>":"")
    +(kind==="disc"&&x.studio?'<span class="na">'+esc(x.studio)+"</span>":"")
    +(kind==="disc"&&x.ed&&x.ed.length?'<span class="na">'+esc(x.ed.join(" · "))+"</span>":"")
    +(e?'<a class="rl-f" href="#festival-'+esc(e.id)+'">'+esc(e.short||e.name)+"</a>":"");

  // Clean theatrical card (In theaters & theater-only Watchlist DoP rows): NO torrent/sub links or pills
  if(!allowTorrent){
    var ir=+(x.ir||m.ir||0),rt=pick("rt"),gro=pick("gro"),g=pick("g");
    return'<li class="film rl-row">'+posterHTML({t:x.t,img:m.img||x.img})+'<div class="fb"><h4 class="rl-t">'+esc(x.t)+(x.y?' <span class="rl-y">'+esc(String(x.y))+"</span>":"")+'</h4><div class="rl-m">'+tag+extra+"</div>"
      +'<div class="gn">'+(g&&g.length?esc(g.slice(0,3).join(" · ")):"Genre "+TBA)+"</div>"
      +'<div class="cr"><span><em>Director</em>'+(dir.length?esc(dir.join(", ")):TBA)+"</span><span><em>Cinematographer</em>"+dopHtml+"</span></div>"
      +'<div class="fx"><span class="fx-r"><b>IMDb</b> '+(ir?esc(ir.toFixed(1)):TBA)+'</span><span class="fx-r"><b>RT</b> '+(rt?esc(String(rt)):TBA)+"</span>"+usdRow("Box office",gro,x.y||m.y)+"</div></div></li>";
  }

  // Rich VOD / Blu-ray / Leak card: full metadata, auto-verified pills, all 7 category tags + award badges, 8 torrent + 7 sub links
  var sig=x.sig||{},cats=effectiveCats(x,m,dopHtml);
  var factsObj=Object.assign({},m,{
    t:x.t,y:x.y,im:x.imdb||m.im||"",img:x.img||m.img||"",dir:dir,dop:dop,
    ir:sig.imdbRating||x.ir||m.ir||0,
    rt:sig.rt?String(sig.rt).replace(/%?$/,"%"):(x.rt?String(x.rt).replace(/%?$/,"%"):m.rt||""),
    gro:m.gro||(+sig.gro>0?"$"+Math.round(sig.gro).toLocaleString("en-US"):x.gro||"")
  });
  var pillStr=hvPills(x,today);
  var gHtml=genreHTML(factsObj)||'<div class="gn">Genre '+TBA+"</div>";
  return'<li class="film rl-row hv-card" data-k="'+esc(x.k)+'">'+posterHTML(factsObj)+'<div class="fb hv-bd">'
    +'<h4 class="rl-t hv-t">'+esc(x.t)+(x.y?' <span class="rl-y hv-y">'+esc(String(x.y))+"</span>":"")+(x.ot&&x.ot!==x.t?'<span class="orig hv-ot">'+esc(x.ot)+"</span>":"")+"</h4>"
    +'<div class="rl-m">'+tag+extra+"</div>"
    +gHtml
    +'<div class="cr"><span><em>Director</em>'+(dir.length?esc(dir.join(", ")):TBA)+"</span><span><em>Cinematographer</em>"+dopHtml+"</span></div>"
    +filmFacts(factsObj,"","",false,{bare:true})
    +(pillStr?'<div class="hv-ps">'+pillStr+"</div>":"")
    +hvBadges(x,cats)
    +hvLinksHTML(x)
    +"</div></li>";
}
function tabBar(tab,n){
  var T=[["thr","In theaters"],["vod","VOD / Streaming"],["disc","Blu-ray"],["dop","Watchlist DoPs"]];
  return'<div class="views rl-tabs" role="group" aria-label="Release type">'+T.map(function(t){return'<button type="button" data-reltab="'+t[0]+'" aria-pressed="'+(tab===t[0])+'">'+t[1]+(n[t[0]]!=null?' <span class="n">'+n[t[0]]+"</span>":"")+"</button>"}).join("")+"</div>";
}
function matchesSearch(x,q,fi){
  if(!q)return true;
  var e=fi[norm(x.t)];
  var hay=[
    x.t,x.ot||"",
    (x.dir||[]).join(" "),
    dopsOf(x).join(" "),
    (x.badges||[]).join(" "),
    (x.fest||[]).map(function(f){return f&&f.n||""}).join(" "),
    e?(e.name+" "+(e.short||"")):"",
    x.on||(x.vod&&x.vod.on)||"",
    x.studio||(x.disc&&x.disc.studio)||""
  ].join(" ").toLowerCase();
  return hay.indexOf(q)>=0;
}
function buildVodList(d,hvFilms,hvIdx,today){
  var out=[],used={};
  (d.vod||[]).forEach(function(x){
    var h=matchHvFilm(hvIdx,x);
    if(h&&h.k)used[h.k]=1;
    var rec=mergeRecord(x,h,"vod");
    if(rec.date<today&&rec.y&&rec.y<MIN_YEAR)return;
    out.push(rec);
  });
  (hvFilms||[]).forEach(function(h){
    if(!h||used[h.k])return;
    if(h.y&&+h.y<MIN_YEAR)return;
    if(isLeak(h,today)||h.pvod||(h.vod&&h.vod.date)){
      used[h.k]=1;
      out.push(hvAsRecord(h,"vod"));
    }
  });
  return out;
}
function buildDiscList(d,hvFilms,hvIdx){
  var out=[],used={};
  (d.disc||[]).filter(function(x){return x.y>=MIN_YEAR}).forEach(function(x){
    var h=matchHvFilm(hvIdx,x);
    if(h&&h.k)used[h.k]=1;
    out.push(mergeRecord(x,h,"disc"));
  });
  (hvFilms||[]).forEach(function(h){
    if(!h||used[h.k])return;
    if(!(h.y>=MIN_YEAR))return;
    if(h.disc&&h.disc.date){
      used[h.k]=1;
      out.push(hvAsRecord(h,"disc"));
    }
  });
  return out;
}
function buildDopList(thrL,vodL,discL,wi,today){
  var all=thrL.concat(vodL,discL);
  var out=[],seen={};
  all.forEach(function(x){
    if(x._k==="disc"&&!(x.y>=MIN_YEAR))return;
    var tracked=wlDops(x,wi).length>0||effectiveCats(x).indexOf("watchlist_dop")>=0;
    if(!tracked)return;
    var k=x._k+"|"+hvNorm(x.t)+"|"+(x.y||0);
    if(seen[k])return;
    seen[k]=1;
    out.push(x);
  });
  return out.sort(function(a,b){
    var la=isLeak(a,today),lb=isLeak(b,today);
    if(la!==lb)return la?-1:1;
    var da=a.date||"9999-99-99",db=b.date||"9999-99-99";
    return da<db?-1:da>db?1:a.t.localeCompare(b.t);
  });
}
function pastByDayHTML(past,today,row){
  var by={},keys=[];
  past.forEach(function(x){var k=x.date;if(!by[k]){by[k]=[];keys.push(k)}by[k].push(x)});
  keys.sort(function(a,b){return a<b?1:a>b?-1:0});
  return keys.map(function(k){return'<h4 class="dayh">'+esc(dayHead(k,today))+'</h4><ul class="films rl-list">'+by[k].map(row).join("")+"</ul>"}).join("");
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
  if(!REL.data){
    if(!REL.err)loadReleases(renderReleases);
    box.innerHTML=REL.err?'<p class="empty lerr" role="alert"><b>The release calendar could not be loaded.</b> <button type="button" class="linkbtn" id="relRetry">Retry</button></p>':'<p class="empty">Loading the release calendar…</p>';
    return;
  }
  if(!HV.data&&!HV.err&&!HV.loading)loadHV(function(){if(REL.data&&ui.r.v==="releases")renderReleases()});
  var d=REL.data,tab=/^(vod|disc|dop)$/.test(G.relTab||"")?G.relTab:"thr",f=G.relF||"all",fi=D.fest?festIndex():{},wi=wlIndex();
  var today=todayStr(d),admin=isAdmin();
  var cutoff=new Date(Date.parse(today+"T00:00:00Z")-365*86400000).toISOString().slice(0,10);
  var hvFilms=(HV.data&&Array.isArray(HV.data.films))?HV.data.films:[];
  var hvIdx=buildHvIndex(hvFilms);

  var thrL=(d.thr||[]).map(function(x){return mergeRecord(x,matchHvFilm(hvIdx,x),"thr")});
  var vodL=buildVodList(d,hvFilms,hvIdx,today);
  var discL=buildDiscList(d,hvFilms,hvIdx);
  var dopAll=buildDopList(thrL,vodL,discL,wi,today);
  var all=tab==="thr"?thrL:tab==="vod"?vodL:tab==="disc"?discL:dopAll;
  var isHomeTab=tab==="vod"||tab==="disc";
  var showPending=isHomeTab&&admin&&!!G.hvPending;
  var cat=isHomeTab?(G.hvCat||""):"";
  var q=isHomeTab?(G.hvQ||"").toLowerCase().trim():"";
  var cleanOnly=isHomeTab&&!!G.hvClean;

  var FIL=tab==="thr"?[["all","All"],["fest","Festival films"]]
    :tab==="dop"?[["all","All"],["thr","In theaters"],["vod","Streaming & digital"],["disc","Physical releases"]]
    :tab==="vod"?[["all","All"],["svod","Streaming services"],["pvod","Digital (rent/buy)"],["fest","Festival films"]]
    :[["all","Latest films"],["fest","Festival films"]];
  if(!FIL.some(function(z){return z[0]===f}))f="all";

  var keepChip=function(x,chip){
    if(chip==="fest")return!!fi[norm(x.t)]||effectiveCats(x).indexOf("festival")>=0;
    if(tab==="dop"&&(chip==="thr"||chip==="vod"||chip==="disc"))return x._k===chip;
    if(chip==="svod")return x.type==="SVOD";
    if(chip==="pvod")return x.type==="PVOD";
    return true;
  };
  var keepAll=function(x){
    if(!keepChip(x,f))return false;
    if(isHomeTab){
      if(showPending&&hasTor(x))return false;
      if(cleanOnly&&!hasTor(x))return false;
      if(cat&&effectiveCats(x).indexOf(cat)<0)return false;
      if(q&&!matchesSearch(x,q,fi))return false;
    }
    return true;
  };

  var L=all.filter(keepAll);
  var counts=function(k){return all.filter(function(x){return keepChip(x,k)}).length};
  var row=function(x){
    var k=tab==="dop"?x._k:(tab==="vod"&&x.releaseKind==="disc"?"disc":tab);
    var allowTor=k==="vod"||k==="disc"||isLeak(x,today);
    return relCard(x,fi,k,today,allowTor);
  };

  var leaks=tab==="vod"&&!showPending?L.filter(function(x){return isLeak(x,today)}).sort(function(a,b){return(b.verAt||"").localeCompare(a.verAt||"")||a.t.localeCompare(b.t)}):[];
  var leakKeys={};leaks.forEach(function(x){leakKeys[x.k]=1});
  var rest=L.filter(function(x){return!leakKeys[x.k]});
  var up=rest.filter(function(x){return x.date&&x.date>=today});
  var mStart=today.slice(0,8)+"01";
  var past=isHomeTab
    ?rest.filter(function(x){return x.date&&x.date<today&&x.date>=cutoff&&(!x.y||x.y>=MIN_YEAR)})
    :rest.filter(function(x){return x.date&&x.date<today&&x.date>=mStart});

  var by={};up.forEach(function(x){(by[x.date]=by[x.date]||[]).push(x)});
  var lim=G.relLim||60,shown=0,upHtml="";
  Object.keys(by).sort().forEach(function(k){
    if(shown>=lim)return;
    var rows=by[k].slice(0,Math.max(0,lim-shown));shown+=rows.length;
    upHtml+='<h3 class="dayh">'+esc(dayHead(k,today))+'</h3><ul class="films rl-list'+(isHomeTab?" hv-list":"")+'">'+rows.map(row).join("")+"</ul>";
  });

  var leakHtml=leaks.length?'<section class="rl-leak" aria-labelledby="relLeakH"><h3 class="dayh rl-leakh" id="relLeakH">Leak <span class="n">'+leaks.length+'</span></h3><ul class="films rl-list hv-list">'+leaks.map(row).join("")+"</ul></section>":"";

  var pastHtml="";
  if(past.length){
    if(isHomeTab){
      var pastLim=(G.hvAll||q)?past.length:30;
      pastHtml='<section class="rl-past" aria-labelledby="relPastH"><h3 class="vh" id="relPastH">Released in the last 12 months</h3>'+archiveGroupsHTML(past,today,row,pastLim)+"</section>";
    }else{
      pastHtml='<section class="rl-past" aria-labelledby="relPastH"><h3 class="dayh" id="relPastH">'+esc(PAST_H[tab]+" since 1 "+MONTHS[+today.slice(5,7)-1])+' <span class="n">'+past.length+'</span></h3>'+pastByDayHTML(past,today,row)+"</section>";
    }
  }

  var pendingN=isHomeTab&&admin?all.filter(function(x){return(!x.y||x.y>=MIN_YEAR)&&!hasTor(x)}).length:0;
  var hvTools=isHomeTab
    ?'<div class="mtools hv-tools">'
      +'<label class="vh" for="hvQ">Search releases</label><input id="hvQ" class="search" type="search" placeholder="Title, original title, director, DoP, festival, platform…" value="'+esc(G.hvQ||"")+'" autocomplete="off">'
      +'<label class="vh" for="hvCat">Category</label><select id="hvCat">'+HV_OPTS.map(function(o){return'<option value="'+esc(o[0])+'"'+(o[0]===cat?" selected":"")+">"+esc(o[1])+"</option>"}).join("")+"</select>"
      +'<button type="button" class="chip hv-clean" id="hvClean" aria-pressed="'+(cleanOnly?"true":"false")+'">Verified clean</button>'
      +(admin?'<button type="button" class="linkbtn" id="hvPending">'+(showPending?"Show releases":"Unverified ("+pendingN+")")+"</button>":"")
      +"</div>"
    :"";

  var stale=tab==="vod"?!!(d.src&&d.src.wts&&d.src.wts.ok===false&&d.src.dvdsreleasedates&&d.src.dvdsreleasedates.ok===false&&d.src.bluray&&d.src.bluray.ok===false):tab==="disc"?!!(d.src&&d.src.bluray&&d.src.bluray.ok===false&&d.src.dvdsreleasedates&&d.src.dvdsreleasedates.ok===false):tab==="thr"?!!(d.src&&d.src.wts&&d.src.wts.ok===false):false;
  var hvErrBanner=HV.err?'<p class="rl-hv-err" role="status">Torrent &amp; subtitle verification data could not be loaded. <button type="button" class="linkbtn" id="hvRetry">Retry</button></p>':"";
  var alertBox=HV.data&&Array.isArray(HV.data.alerts)?alertsHTML(HV.data.alerts,!!G.rlAlertsOpen):"";
  var srcLine=(d.updatedAt?"Calendar updated "+esc(when(d.updatedAt)):"")
    +(HV.data&&HV.data.updatedAt?" · Torrent checks "+esc(when(HV.data.updatedAt)):"")
    +(stale?" · <b>last update failed, earlier list shown</b>":"");

  var emptyMsg=!leakHtml&&!upHtml&&!pastHtml
    ?'<p class="empty">'+(tab==="dop"?"No upcoming release of a film shot by a Watchlist cinematographer.":"No release here"+(f!=="all"||cat||q||cleanOnly?" with these filters":"")+".")+"</p>"
    :"";

  box.innerHTML=tabBar(tab,{
      thr:thrL.filter(function(x){return x.date>=today}).length,
      vod:vodL.filter(function(x){return x.date>=today}).length,
      disc:discL.filter(function(x){return x.date>=today}).length,
      dop:dopAll.filter(function(x){return x.date>=today}).length
    })
    +alertBox
    +hvErrBanner
    +hvTools
    +'<div class="chips rl-fil" role="group" aria-label="Filter">'+FIL.map(function(z){var n=counts(z[0]);return n||z[0]==="all"||z[0]===f?'<button type="button" class="chip" data-relf="'+z[0]+'" aria-pressed="'+(f===z[0])+'">'+esc(z[1])+'<span class="n">'+n+"</span></button>":""}).join("")+"</div>"
    +'<p class="rl-src">'+srcLine+"</p>"
    +leakHtml
    +upHtml
    +(up.length>shown?'<button type="button" class="more" id="relMore">Show more ('+(up.length-shown)+")</button>":"")
    +pastHtml
    +emptyMsg;

  $("relSub").textContent=isHomeTab?(up.length+" upcoming · "+(leaks.length+past.length)+" released"):(up.length+" upcoming");
}
function relClick(e){
  var sum=e.target.closest&&e.target.closest("#rlAlerts > summary");
  if(sum){var det=sum.parentElement;G.rlAlertsOpen=!(det&&det.open);return}
  var t=e.target.closest&&e.target.closest("[data-reltab],[data-relf],#relMore,#relRetry,#hvRetry,#hvAll,#hvClean,#hvPending,#rlAlertsSeen");
  if(!t)return;
  if(t.id==="relRetry"){REL.err=false;renderReleases();return}
  if(t.id==="hvRetry"){retryHV(function(){if(REL.data&&ui.r.v==="releases")renderReleases()});return}
  if(t.id==="relMore"){G.relLim=(G.relLim||60)+60;renderReleases();return}
  if(t.id==="hvAll"){G.hvAll=true;renderReleases();return}
  if(t.id==="hvClean"){G.hvClean=!G.hvClean;G.hvAll=false;renderReleases();return}
  if(t.id==="hvPending"){G.hvPending=!G.hvPending;G.hvAll=false;renderReleases();return}
  if(t.id==="rlAlertsSeen"){markAlertsSeen(Date.now());G.rlAlertsOpen=true;renderReleases();return}
  if(t.hasAttribute("data-reltab")){G.relTab=t.getAttribute("data-reltab");G.relF="all";G.relLim=60;G.hvAll=false}
  else G.relF=t.getAttribute("data-relf");
  renderReleases();
}
function relInput(e){
  var t=e.target;if(!t)return;
  if(t.id==="hvCat"){G.hvCat=t.value;G.hvAll=false;renderReleases();var s=$("hvCat");if(s)s.focus();return}
  if(t.id==="hvQ"){G.hvQ=t.value;G.hvAll=false;var pos=t.selectionStart;renderReleases();var i=$("hvQ");if(i){i.focus();try{i.setSelectionRange(pos,pos)}catch(x){}}}
}
export { REL, loadReleases, renderReleases, relClick, relInput };
