// home.js: the front page (24 Dec 2026). Two parts with the same layout: Cinematography (#home) and Film News
// (#home-news). Each has a lead with four stories, a strip of posters, a block per topic, and every story newest first.
// ES module, loaded by index.html without a build step.
import { $, D, PLAY_SVG, conn, dayKey, dm, esc, feedAll, ft, loaded, norm, plural, safeUrl, slug, ts, tt, ui } from "./state.js";
import { pillsHTML } from "./router.js";
import { dedupeStories } from "./dedupe.js";
import { awardSlugs, dopStatLine, wlNames } from "./watchlist.js";
import { byDay, byTime, cardHTML, cineAll, dkey, everyAll, filmNews, filmTopic, gateCtx, groupSeries, heroHTML, homeAll, isLowQ, isShortV, latestCine, latestFilm, latestLi, olderKeysFor, olderLoading, readHref, serOnce, subHTML, subList, trending, trendNote, TREND_OFF, uniq, verdict, pic, titleA, metaHTML, stageTag } from "./feed.js";
import { cineCats, cineWho, dayOf, festList, fRange, gmt7Date, gmt7Time, identified, posterHTML, trendingFilms, upList, upWhen } from "./festivals.js";
import { epHTML, isShort, isVid, thumbOf } from "./media.js";
import { isDeath } from "./cinegate.js";

function festStrip(){
  if(!D.fest)return"";
  var U=upList().filter(function(e){return e.dates!=="postponed"&&dayOf(e.start)&&(e.status==="now"||dayOf(e.end||e.start)>=new Date(Date.now()-864e5))}).sort(function(a,b){return ts(a.start)-ts(b.start)}).slice(0,4);
  if(!U.length)return"";
  return'<div class="hfest"><h3 class="box-h"><span>Festivals &amp; awards</span><a href="#festivals">All ›</a></h3><ol>'+U.map(function(e){var lu=e.lineup?'#festival-'+esc(e.id):"#festivals";return'<li><a href="'+lu+'"><b>'+esc(e.short||e.name)+'</b> <span class="yr">'+esc(e.year)+'</span></a><span class="hf-d">'+(function(){var tm=(D.times||{})[e.id+"-"+e.year];if(tm&&ts(tm.at)){var at=new Date(ts(tm.at));return esc(gmt7Date(at))+" · "+esc(gmt7Time(at))+" GMT+7 · "+esc(upWhen(e))}return esc((e.dates==="expected"?"≈ ":"")+fRange(e))+" · "+esc(upWhen(e))})()+"</span></li>"}).join("")+"</ol></div>";
}

/* ---------- the lead ---------- */
// What a story is about, so that five leads are five subjects: the film, else the cinematographer, else the story itself
function subjects(x){
  var c=gateCtx(),t=norm(tt(x)),K=[],m=c.film&&c.film.exec(t);
  if(m)K.push(m[0].replace(/[^\p{L}\p{N} ]/gu,"").trim());
  (x.n||[]).forEach(function(n){K.push(norm(n))});
  if(/\bdune\b/.test(t))K.push("dune: part three");
  return K;
}
var TOPIC_W={interviews:6,bts:6,masterclass:4,analysis:4,crafts:3,projects:4,awards:2,news:1,tech:-2};
function pickLead(list,score,max){
  var used=new Set(),out=[],late=[];
  list.map(function(x){return{x:x,s:score(x)}}).sort(function(a,b){return b.s-a.s||ft(b.x)-ft(a.x)}).forEach(function(o){
    if(out.length>=max)return;
    var K=subjects(o.x);
    if(K.some(function(k){return used.has(k)})){late.push(o.x);return}
    K.forEach(function(k){used.add(k)});out.push(o.x);
  });
  return out.concat(late).slice(0,max);
}
function cineLead(){
  var now=Date.now(),aw=new Set(awardSlugs()),L=cineAll().filter(function(x){return!isLowQ(x)&&!isDeath(x)&&!x.old});
  var pool=L.filter(function(x){return now-ft(x)<4*864e5});
  if(pool.length<8)pool=L.slice(0,40);
  return pickLead(pool,function(x){
    var v=verdict(x),also=D.dupGroups&&D.dupGroups[x.id]?D.dupGroups[x.id].length:0,age=(now-ft(x))/864e5;
    return(TOPIC_W[v.topic]||0)+(v.hot?4:0)+((x.n||[]).some(function(n){return aw.has(slug(n))})?3:0)+(safeUrl(x.i)?4:-2)+Math.min(also,4)+(x.te?-2:0)+(x.m==="v"?-1:0)-age*1.6;
  },5).map(function(x){return{lead:x,rest:[]}});
}
function filmLead(){
  var ok=function(x){return!isDeath(x)&&!TREND_OFF.test(tt(x))&&!isLowQ(x)},have=new Set(filmNews().map(function(x){return x.id}));
  var T=trending(filmNews().filter(ok)).filter(function(c){return ok(c.lead)&&c.lead.fz&&have.has(c.lead.id)}),out=[],used=new Set();
  function add(c){if(out.length>=5||used.has(c.lead.id))return;var K=subjects(c.lead);if(K.some(function(k){return used.has(k)}))return;K.concat(c.lead.id,c.rest.map(function(x){return x.id})).forEach(function(k){used.add(k)});out.push(c)}
  T.forEach(add);
  var now=Date.now();
  filmNews().filter(function(x){return ok(x)&&safeUrl(x.i)&&now-ft(x)<3*864e5}).sort(function(a,b){return(b.sc||0)-(a.sc||0)||ft(b)-ft(a)}).forEach(function(x){add({lead:x,rest:[]})});
  return out;
}
/* ---------- the strip of posters ---------- */
// Cinematography: the films in the running for a cinematography prize now, the most nominated first
function contenders(){
  var now=Date.now(),by={};
  festList().forEach(function(e){
    var end=ts(e.end||e.start);
    if(e.media==="TV"||(end&&end<now-21*864e5))return;
    cineCats(e).forEach(function(c){
      if(/series|television|\btv\b|music video|documentar|broadcast|short/i.test(c.a))return;
      var seen={};
      c.n.forEach(function(x){
        if(!x.t||seen[norm(x.t)])return;seen[norm(x.t)]=1;
        var f=identified(x,e,cineWho(x)),k=norm(x.t),o=by[k]||(by[k]={t:x.t,img:"",who:"",n:0,sl:0});
        if(c.stage==="shortlist")o.sl++;else o.n++;
        if(!o.img)o.img=f.img||"";if(!o.who&&x.who)o.who=cineWho(x);
      });
    });
  });
  return Object.keys(by).map(function(k){return by[k]}).filter(function(f){return safeUrl(f.img)}).sort(function(a,b){return(b.n*2+b.sl)-(a.n*2+a.sl)||a.t.localeCompare(b.t)}).slice(0,16);
}
function whoLinks(s){return s.split(/\s*(?:,|&|\band\b)\s*/).filter(Boolean).slice(0,2).map(function(n){return'<a href="#dop-'+esc(slug(n))+'">'+esc(n)+"</a>"}).join(", ")}
function strip(film){
  var box=$("hStrip"),L=[],head="";
  if(D.fest){
    if(film){
      head='<span>Trending films</span><a href="#films">All films ›</a>';
      L=trendingFilms().filter(function(f){return safeUrl(f.img)}).slice(0,16).map(function(f,i){return'<li><a href="#films" tabindex="-1" aria-hidden="true">'+posterHTML(f)+'</a><span class="ps-n">'+(i+1)+'</span><b><a href="#films">'+esc(f.t)+"</a></b>"+((f.dir||[]).length?"<span>"+esc(f.dir[0])+"</span>":"")+"</li>"});
    }else{
      head='<span>In the running for best cinematography</span><a href="#festivals">All prizes ›</a>';
      L=contenders().map(function(f){return"<li>"+posterHTML(f)+"<b>"+esc(f.t)+"</b>"+(f.who?"<span>"+whoLinks(f.who)+"</span>":"")+"<i>"+esc(f.n?plural(f.n,"nomination","nominations"):"Shortlisted")+"</i></li>"});
    }
  }
  box.hidden=L.length<4;
  $("hStripH").innerHTML=head;
  $("hStripList").innerHTML=box.hidden?"":L.join("");
}
/* ---------- a block per topic ---------- */
// The first story large, the others beside it: pictures first, one video of a series at most
function block(tab,title,used,n){
  var one=serOnce(),now=Date.now();
  var L=subList(tab).filter(function(x){return!used.has(x.id)&&!isDeath(x)&&!isLowQ(x)&&now-ft(x)<21*864e5&&one(x)});
  L=L.slice(0,14).sort(function(a,b){return(safeUrl(b.i)?1:0)-(safeUrl(a.i)?1:0)||(verdictHot(b)-verdictHot(a))||ft(b)-ft(a)}).slice(0,n);
  if(L.length<2)return"";
  L.sort(function(a,b){return(safeUrl(b.i)?1:0)-(safeUrl(a.i)?1:0)||ft(b)-ft(a)}).forEach(function(x){used.add(x.id)});
  return'<section class="tblk"><h2 class="box-h hsec"><span>'+esc(title)+'</span><a href="#home-'+tab+'">More ›</a></h2><div class="tgrid">'+L.map(function(x){var h=cardHTML(x);return x._stg?h.replace("<h3>","<h3>"+stageTag(x)+" "):h}).join("")+"</div></section>";
}
function verdictHot(x){return!x.fz&&verdict(x).hot?1:0}
/* ---------- the rail ---------- */
function spotPick(used){
  var now=Date.now(),c={},aw=new Set(awardSlugs());
  dedupeStories(cineAll().concat(feedAll().filter(function(x){return x.m==="a"&&verdict(x).keep})),D.dupMap,D.dupGroups).forEach(function(x){if(now-ft(x)<7*864e5&&!isDeath(x))(x.n||[]).forEach(function(n){(c[n]||(c[n]=[])).push(x)})});
  var best=Object.keys(c).sort(function(a,b){return c[b].length+(aw.has(slug(b))?2:0)-c[a].length-(aw.has(slug(a))?2:0)||ft(c[b][0])-ft(c[a][0])})[0];
  if(!best||c[best].length<2)return null;
  return{name:best,all:c[best],rest:c[best].filter(function(x){return!used.has(x.id)}).sort(byTime).slice(0,3)};
}
function watchPick(used,film){
  var v=[],a=[],one=serOnce();
  dedupeStories(everyAll(),D.dupMap,D.dupGroups).forEach(function(x){
    if(used.has(x.id)||isDeath(x)||(film?!x.fz:x.fz||!verdict(x).keep))return;
    if(v.length<4&&isVid(x)&&!isShort(x)){if(one(x))v.push(x)}
    else if(a.length<3&&(x.m==="a"||x.k==="Podcast"))a.push(x);
  });
  return{v:v,a:a};
}
var SKEL='<div class="hskel" role="status" aria-label="Loading stories"><span class="sk-pic"></span><span class="sk-t"><span class="sk-l k"></span><span class="sk-l h"></span><span class="sk-l h"></span><span class="sk-l h s"></span><span class="sk-l"></span><span class="sk-l"></span><span class="sk-l"></span><span class="sk-l s"></span></span></div>';
function renderHome(){
  var film=ui.r.v==="home"&&ui.r.p==="news",F=homeAll(),more=$("homeMore");
  $("v-home").setAttribute("data-part",film?"film":"cine");
  $("homePills").innerHTML=pillsHTML("",film?"film":"cine");
  $("homeH1").textContent=film?"Film News: The DoP Gazette":"The DoP Gazette: cinematography and film news";
  if(!F.length){
    // While the first file loads: grey placeholders in the shape of the page (skeleton), not an empty page
    $("hero").innerHTML=loaded?'<p class="empty">'+(conn==="off"?"Could not load stories. Check your connection and reopen the page.":"No stories yet. The first gather run will bring them here.")+"</p>":SKEL;
    // The static snapshot of the newest stories (written at build time) stays until the data is here
    if(loaded){$("subs").innerHTML="";$("homeList").innerHTML=""}
    $("trendHead").hidden=!!loaded;$("latestH").hidden=!!$("homeList").querySelector(".snap")?false:true;more.hidden=true;$("hTopics").innerHTML="";
    ["hSpot","hWatch","hStrip"].forEach(function(id){$(id).hidden=true});
    // ...and the four stories under the lead keep their place with grey cards, so the page does not jump when it fills
    if(!loaded)$("subs").innerHTML=new Array(5).join('<div class="it sub sk-sub" aria-hidden="true"><span class="sk-pic"></span><span class="sk-l"></span><span class="sk-l"></span><span class="sk-l s"></span></div>');
    return;
  }
  var used=new Set(),P=film?filmLead():cineLead();
  P.forEach(function(c){used.add(c.lead.id);c.rest.forEach(function(x){used.add(x.id)})});
  $("trendHead").hidden=false;
  $("hero").innerHTML=P.length?heroHTML(P[0].lead).replace(/<\/div><\/article>$/,trendNote(P[0])+"</div></article>"):'<p class="empty">No stories in this part yet.</p>';
  $("subs").innerHTML=P.slice(1).map(function(c){return subHTML(c.lead).replace(/<\/div><\/article>$/,trendNote(c)+"</div></article>")}).join("");
  strip(film);
  $("hTopics").innerHTML=film
    ?block("film-awards","Awards & festivals",used,4)+block("trailers","Trailers & releases",used,4)+block("reviews","Reviews",used,4)+block("casting","Casting & projects",used,4)
    :block("interviews","Interviews",used,4)+block("bts","Behind the scenes",used,4)+block("masterclasses","Masterclass",used,4)+block("analysis","Analysis",used,4)+block("crafts","Crafts",used,4)+block("projects","Film projects",used,4);
  // DoP spotlight: the cinematographer in the most stories this week
  var S=film?null:spotPick(used);
  if(S){S.rest.forEach(function(x){used.add(x.id)});var k=slug(S.name);
    $("hSpotBody").innerHTML='<div class="sp-h"><h3><a href="#dop-'+esc(k)+'">'+esc(S.name)+"</a></h3></div>"+'<p class="sp-n">Named in '+esc(plural(S.all.length,"story","stories"))+' in the last 7 days</p><div class="sp-st" data-prof="'+esc(k)+'">'+dopStatLine(k)+"</div>"+(S.rest.length?'<ol class="latest">'+S.rest.map(latestLi).join("")+"</ol>":"")+'<a class="sp-more" href="#dop-'+esc(k)+'">All coverage ›</a>';
  }
  $("hSpot").hidden=!S;
  var W=watchPick(used,film);W.v.concat(W.a).forEach(function(x){used.add(x.id)});
  var fs=festStrip();
  $("hWatchBody").innerHTML=(W.v.length?'<div class="hw-v">'+W.v.map(function(x){var th=thumbOf(x);return'<article class="hw"><a class="vthumb" href="#videos-'+esc(x.id)+'" aria-label="Watch: '+esc(tt(x))+'">'+(th?'<img src="'+esc(th)+'" alt="" loading="lazy" decoding="async" width="480" height="270" referrerpolicy="no-referrer">':"")+'<span class="vplay">'+PLAY_SVG+'</span></a><div class="vsrc">'+esc(x.s||x.d||"")+'</div><h3><a href="#videos-'+esc(x.id)+'">'+esc(tt(x))+"</a></h3></article>"}).join("")+"</div>":"")+'<div class="hw-side">'+(W.a.length?'<div class="hw-a"><h3 class="box-h"><span>Listen</span><a href="#podcasts">Podcasts ›</a></h3>'+W.a.map(epHTML).join("")+"</div>":"")+fs+"</div>";
  $("hWatch").hidden=!(W.v.length||W.a.length||fs);
  // Every story of this part, newest first; a story shown above is listed here too
  var L=film?latestFilm():latestCine();
  $("latestH").hidden=false;
  ui.homeN=L.length;
  $("homeList").innerHTML=L.length?byDay(L.slice(0,ui.lim),true):'<p class="empty">No stories here yet.</p>';
  var older=olderKeysFor(ui.r);
  if(L.length>ui.lim){more.hidden=false;more.disabled=false;more.textContent="Show more"}
  else if(older.length){more.hidden=false;more.disabled=olderLoading(ui.r,older[0]);more.textContent=more.disabled?"Loading…":"Load stories from "+dm(new Date(older[0]+"T12:00:00"))}
  else more.hidden=true;
}

export { renderHome, contenders };
