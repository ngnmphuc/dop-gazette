// home.js: the front page (24 Dec 2026). Two parts with the same layout: Cinematography (#home) and Film News
// (#home-news). Each has a lead with four headlines beside it, a strip of posters, all its topics, videos, podcasts, and
// the latest stories.
// ES module, loaded by index.html without a build step.
import { $, D, PLAY_SVG, conn, dayKey, dm, esc, feedAll, ft, loaded, norm, plural, safeUrl, slug, ts, tt, ui } from "./state.js?v=b1373db";
import { homeTopics, pillsHTML } from "./router.js?v=b1373db";
import { dedupeStories } from "./dedupe.js?v=b1373db";
import { awardSlugs } from "./watchlist.js?v=b1373db";
import { genPic, byDay, byTime, cardHTML, cineAll, dkey, everyAll, filmNews, filmTopic, gateCtx, groupSeries, heroHTML, homeAll, inCine, isLowQ, isShortV, isTv, storyTv, latestCine, latestFilm, latestTv, latestTvNews, tvCine, latestLi, olderKeysFor, olderLoading, readHref, serOnce, subHTML, subList, trending, trendNote, TREND_OFF, uniq, verdict, pic, titleA, metaHTML, stageTag } from "./feed.js?v=b1373db";
import { cineCats, cineWho, filmInfoFor, dayOf, festList, isCeremony, fRange, gmt7Date, gmt7Time, identified, posterHTML, trailerUrl, trendingFilms, upList, upWhen } from "./festivals.js?v=b1373db";
import { epHTML, podKey, isPod, isShort, isVid, thumbOf } from "./media.js?v=b1373db";
import { isDeath } from "./cinegate.js?v=b1373db";
import { splitPeople } from "./people.js?v=b1373db";
import { homeStrips, nextPremieres, trendingTV } from "./tv.js?v=b1373db";
import { selectMostNominated, getDefaultDisplayYear } from "./trendingfilmcore.js?v=b1373db";

function festStrip(){
  if(!D.fest)return"";
  var U=upList().filter(function(e){return e.dates!=="postponed"&&dayOf(e.start)&&(e.status==="now"||dayOf(e.end||e.start)>=new Date(Date.now()-864e5))}).sort(function(a,b){return ts(a.start)-ts(b.start)}).slice(0,4);
  if(!U.length)return"";
  return'<div class="hfest"><h2 class="box-h hsec"><span>Next dates</span><a href="#festivals">All ›</a></h2><ol>'+U.map(function(e){var lu=e.lineup?'#festival-'+esc(e.id):"#festivals";return'<li><a href="'+lu+'"><b>'+esc(e.short||e.name)+'</b> <span class="yr">'+esc(e.year)+'</span></a><span class="hf-d">'+(function(){var tm=(D.times||{})[e.id+"-"+e.year];if(tm&&ts(tm.at)){var at=new Date(ts(tm.at));return esc(gmt7Date(at))+" · "+esc(gmt7Time(at))+" GMT+7 · "+esc(upWhen(e))}return esc((e.dates==="expected"?"≈ ":"")+fRange(e))+" · "+esc(upWhen(e))})()+"</span></li>"}).join("")+"</ol></div>";
}

/* ---------- the lead ---------- */
// What a story is about, so that five leads are five subjects: the film, else the cinematographer, else the story itself
function subjects(x){
  var c=gateCtx(),t=norm(tt(x)),K=[],m=c.film&&c.film.exec(t);
  if(m)K.push(m[0].replace(/[^\p{L}\p{N} ]/gu,"").trim());
  (x.n||[]).forEach(function(n){K.push(norm(n))});
  if(/\bdune\b/.test(t))K.push("dune: part three");
  var v=storyTv(x);if(v&&v.k)K.push("tv:"+v.k);
  return K;
}
var TOPIC_W={interviews:6,bts:6,masterclass:4,analysis:4,crafts:3,awards:2,news:1,tech:-2};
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
    var v=verdict(x),also=(D.dupGroups&&D.dupGroups[x.id]?D.dupGroups[x.id].length:0)+(Array.isArray(x.relatedSources)?x.relatedSources.length:0),age=(now-ft(x))/864e5;
    var ed=typeof x.editorialScore==="number"?(x.editorialScore-50)/10:0;
    return(TOPIC_W[v.topic]||0)+(v.hot?4:0)+((x.n||[]).some(function(n){return aw.has(slug(n))})?3:0)+(safeUrl(x.i)?4:-2)+Math.min(also,4)+ed+(x.te?-2:0)+(x.m==="v"?-1:0)-age*1.6;
  },5).map(function(x){return{lead:x,rest:[]}});
}
function filmLead(){
  var ok=function(x){return!isDeath(x)&&!TREND_OFF.test(tt(x))&&!isLowQ(x)},have=new Set(filmNews().map(function(x){return x.id}));
  var T=trending(filmNews().filter(ok)).filter(function(c){return ok(c.lead)&&c.lead.fz&&have.has(c.lead.id)}),out=[],used=new Set();
  function add(c){if(out.length>=5||used.has(c.lead.id))return;var K=subjects(c.lead);if(K.some(function(k){return used.has(k)}))return;K.concat(c.lead.id,c.rest.map(function(x){return x.id})).forEach(function(k){used.add(k)});out.push(c)}
  T.forEach(add);
  var now=Date.now();
  filmNews().filter(function(x){return ok(x)&&safeUrl(x.i)&&now-ft(x)<3*864e5}).sort(function(a,b){return((b.sc||0)+(b.editorialScore||50)/10)-((a.sc||0)+(a.editorialScore||50)/10)||ft(b)-ft(a)}).forEach(function(x){add({lead:x,rest:[]})});
  return out;
}
// Television: how it was made first, then the news of the series people talk about, one story per series
function tvLead(news){
  var now=Date.now(),rank={},L=subList(news?"news-tv":"tv").filter(function(x){return!isPod(x)&&!isDeath(x)&&!isLowQ(x)&&!x.old});
  trendingTV().slice(0,30).forEach(function(o,i){o.news.forEach(function(x){rank[x.id]=30-i})});
  var pool=L.filter(function(x){return now-ft(x)<(news?6:14)*864e5});if(pool.length<8)pool=L.slice(0,40);
  return pickLead(pool,function(x){
    var also=(D.dupGroups&&D.dupGroups[x.id]?D.dupGroups[x.id].length:0)+(Array.isArray(x.relatedSources)?x.relatedSources.length:0);
    var ed=typeof x.editorialScore==="number"?(x.editorialScore-50)/10:0;
    return(news?0:7)+(rank[x.id]||0)/5+(safeUrl(x.i)?4:-2)+Math.min(also,4)+ed+(x.te?-2:0)+(x.m==="v"?-1:0)-(now-ft(x))/864e5*1.4;
  },5).map(function(x){return{lead:x,rest:[]}});
}
/* ---------- the strip of posters ---------- */
// TV still uses the ceremony season. For films use the individual release year below.
function filmYear(e){
  var d=dayOf(e.start)||dayOf(e.end),y=d?d.getUTCFullYear():+e.year,m=d?d.getUTCMonth():0;
  return isCeremony(e)&&m<6?y-1:y;
}
function contendersOf(year){
  var by=new Map();
  var MAJOR_FEST=/cannes|venice|berlin|sundance|tiff|toronto|telluride|locarno|san sebasti|new york|camerimage/i;
  festList().forEach(function(e){
    if(e.media==="TV")return;
    var efYear=filmYear(e);
    cineCats(e).forEach(function(c){
      if(!/^(nominees|nominated)$/.test(c.stage)||/series|television|\btv\b|music video|documentar|broadcast|short/i.test(c.a))return;
      c.n.forEach(function(x){
        if(!x.t)return;
        var f=filmInfoFor(identified(x,e,cineWho(x)));
        var y=Number(f.y||f.year||f.releaseYear||x.y||(/\(((?:19|20)\d{2})(?: [^)]*)? film\)/i.exec(f.page||f.wp||"")||[])[1]||efYear);
        if(y!==year)return;
        var k=norm(x.t),o=by.get(k);
        if(!o){
          o={t:x.t,img:"",who:"",at:{},companies:f.companies||[],y:year,ir:0,iv:0,rt:"",mc:0,gro:"",bud:"",majorFestival:false};
          by.set(k,o);
        }
        o.at[e.id+"-"+e.year]=1;
        if(!o.img)o.img=f.img||"";
        if(!o.who&&x.who)o.who=cineWho(x);
        if(Number(f.ir||x.ir||0)>o.ir)o.ir=Number(f.ir||x.ir||0);
        if(Number(f.iv||x.iv||0)>o.iv)o.iv=Number(f.iv||x.iv||0);
        if(!o.rt&&(f.rt||x.rt))o.rt=f.rt||x.rt||"";
        if(Number(f.mc||x.mc||0)>o.mc)o.mc=Number(f.mc||x.mc||0);
        if(!o.gro&&f.gro)o.gro=f.gro;
        if(!o.bud&&f.bud)o.bud=f.bud;
        if(MAJOR_FEST.test((e.name||"")+" "+(e.id||"")))o.majorFestival=true;
      });
    });
  });
  var all=Array.from(by.values()).map(function(o){o.n=Object.keys(o.at).length;return o});
  return selectMostNominated(all,{minNoms:2,minListSize:5});
}
function contenders(now){var d=now||new Date(),cy=d.getFullYear(),cand=[cy,cy-1,cy-2],byY={};cand.forEach(function(y){byY[y]=contendersOf(y)});var populated=cand.filter(function(y){return byY[y].length>=3});if(!populated.length)populated=cand.filter(function(y){return byY[y].length>0});var y=getDefaultDisplayYear(populated,d),L=byY[y]||contendersOf(y);L.year=y;return L}
function whoLinks(s){return splitPeople(s).slice(0,3).map(function(n){return'<a href="#dop-'+esc(slug(n))+'">'+esc(n)+"</a>"}).join(", ")}
// The same strip for series: those most nominated for cinematography, or the trending ones on the News side
function stripTV(news){
  var S=homeStrips(),h=news?S.trend:S.cam;
  $("hStrip").hidden=!h;$("hStripList").innerHTML=h;
  $("hStripH").innerHTML=news?'<span>Trending series</span><a href="#films-tv">All series ›</a>':'<span>Most nominated for cinematography <i class="hyr">'+S.year+'</i></span><a href="#festivals-tv">All prizes ›</a>';
}
function strip(film){
  var box=$("hStrip"),L=[],head="";
  if(D.fest){
    if(film){
      head='<span>Trending films</span><a href="#films">All films ›</a>';
      L=trendingFilms().filter(function(f){return safeUrl(f.img)}).slice(0,7).map(function(f,i){var u=trailerUrl(f,f.t,f.y||f.releaseYear);return'<li>'+posterHTML(f,u)+'<span class="ps-n">'+(i+1)+'</span><b><a class="film-tr" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" title="Watch trailer on YouTube">'+esc(f.t)+"</a></b>"+((f.dir||[]).length?"<span>"+esc(f.dir[0])+"</span>":"")+"</li>"});
    }else{
      var C=contenders();head='<span>Most nominated for cinematography <i class="hyr">'+C.year+'</i></span><a href="#festivals">All prizes ›</a>';
      L=C.map(function(f){var u=trailerUrl(f,f.t,C.year);return"<li>"+posterHTML(f,u)+'<b><a class="film-tr" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" title="Watch trailer on YouTube">'+esc(f.t)+"</a></b>"+(f.who?"<span>"+whoLinks(f.who)+"</span>":"")+"<i>"+esc(plural(f.n,"nomination","nominations"))+"</i></li>"});
    }
  }
  box.hidden=film?L.length<3:!L.length;
  $("hStripH").innerHTML=head;
  $("hStripList").innerHTML=box.hidden?"":L.join("");
}
/* ---------- a block per topic ---------- */
// The first story large, the others beside it: pictures first, one video of a series at most
function block(tab,title,used,n){
  var one=serOnce(),now=Date.now();
  var L=subList(tab).filter(function(x){return!used.has(x.id)&&!isPod(x)&&!isDeath(x)&&!isLowQ(x)&&now-ft(x)<21*864e5&&one(x)});
  // One story per outlet while there are enough outlets, so a paper with many reviews a day does not fill the block
  var seen={},own=[],more=[];L.slice(0,40).forEach(function(x){var k=x.s||x.d||x.id;if(seen[k])more.push(x);else{seen[k]=1;own.push(x)}});
  L=own.length>=n?own:own.concat(more);
  L=L.slice(0,14).sort(function(a,b){return(safeUrl(b.i)?1:0)-(safeUrl(a.i)?1:0)||(verdictHot(b)-verdictHot(a))||ft(b)-ft(a)}).slice(0,n);
  if(!L.length)L=subList(tab).filter(function(x){return!used.has(x.id)&&!isLowQ(x)&&!isDeath(x)}).slice(0,n);
  L.sort(function(a,b){return(safeUrl(b.i)?1:0)-(safeUrl(a.i)?1:0)||ft(b)-ft(a)}).forEach(function(x){used.add(x.id)});
  return'<section class="tblk"><h2 class="box-h hsec"><span>'+esc(title)+'</span><a href="#home-'+tab+'" aria-label="More '+esc(title)+'">More ›</a></h2><div class="tgrid">'+L.map(function(x){var h=cardHTML(x);return x._stg?h.replace("<h3>","<h3>"+stageTag(x)+" "):h}).join("")+"</div></section>";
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
function watchPick(used,film,tv){
  var v=[],a=[],one=serOnce();
  dedupeStories(everyAll(),D.dupMap,D.dupGroups).forEach(function(x){
    if(used.has(x.id)||isDeath(x)||!!tv!==isTv(x)||(tv?tvCine(x)!==(tv==="cine"):film?!x.fz||inCine(x):x.m==="a"&&!x.fz?!verdict(x).keep:!inCine(x)))return;
    if(isPod(x)){if(a.length<3&&!a.some(function(y){return y.s===x.s&&podKey(y)===podKey(x)}))a.push(x)}
    else if(v.length<3&&isVid(x)&&!isShort(x)&&one(x))v.push(x);
  });
  return{v:v,a:a};
}
function renderLead(P,hero,subs){
  hero.innerHTML=P.length?heroHTML(P[0].lead).replace(/<\/div><\/article>$/,trendNote(P[0])+"</div></article>"):'<p class="empty">No stories in this part yet.</p>';
  subs.innerHTML=P.slice(1).map(function(c){return subHTML(c.lead).replace(/<\/div><\/article>$/,trendNote(c)+"</div></article>")}).join("");
  hero.parentElement.classList.toggle("solo",P.length===1);
}
function renderMedia(W){
  $("hWatchBody").innerHTML=W.v.map(function(x){var th=thumbOf(x);return'<article class="hw"><a class="vthumb" data-gen="'+esc(genPic(x))+'" href="#videos-'+esc(x.id)+'" aria-label="Watch: '+esc(tt(x))+'">'+(th?'<img src="'+esc(th)+'" alt="" loading="lazy" decoding="async" width="480" height="270" referrerpolicy="no-referrer">':genPic(x))+'<span class="vplay">'+PLAY_SVG+'</span></a><h3><a href="#videos-'+esc(x.id)+'">'+esc(tt(x))+'</a></h3><div class="vsrc">'+esc(x.s||x.d||"")+"</div></article>"}).join("");
  $("hWatch").hidden=!W.v.length;
  $("hPodsBody").innerHTML=W.a.map(epHTML).join("");
  $("hPods").hidden=!W.a.length;
}
// The page opens with twelve of the latest stories, not a full list; "Show more" adds the usual step
var HOLD=28;
var SKEL='<div class="hskel" role="status" aria-label="Loading stories"><span class="sk-pic"></span><span class="sk-t"><span class="sk-l k"></span><span class="sk-l h"></span><span class="sk-l h"></span><span class="sk-l h s"></span><span class="sk-l"></span><span class="sk-l"></span><span class="sk-l"></span><span class="sk-l s"></span></span></div>';
function renderHome(){
  var home=ui.r.v==="home",tvn=home&&ui.r.p==="news-tv",tv=tvn||home&&ui.r.p==="tv",film=home&&ui.r.p==="news",F=homeAll(),more=$("homeMore");
  $("v-home").setAttribute("data-part",tvn?"tvn":tv?"tvc":film?"film":"cine");
  $("homePills").innerHTML=pillsHTML("",tvn?"tvn":tv?"tvc":film?"film":"cine");
  $("homeH1").textContent=tvn?"TV News: The DoP Gazette":tv?"TV Cinematography: The DoP Gazette":film?"Film News: The DoP Gazette":"The DoP Gazette: cinematography and film news";
  if(!F.length){
    // While the first file loads: grey placeholders in the shape of the page (skeleton), not an empty page
    $("hero").innerHTML=loaded?'<p class="empty">'+(conn==="off"?"Could not load stories. Check your connection and reopen the page.":"No stories yet. The first gather run will bring them here.")+"</p>":SKEL;
    // The static snapshot of the newest stories (written at build time) stays until the data is here
    if(loaded){$("subs").innerHTML="";$("homeList").innerHTML=""}
    $("trendHead").hidden=!!loaded;$("latestH").hidden=!!$("homeList").querySelector(".snap")?false:true;more.hidden=true;$("hTopics").innerHTML="";
    ["hSpot","hWatch","hPods","hDates","hStrip"].forEach(function(id){$(id).hidden=true});
    // ...and the four stories under the lead keep their place with grey cards, so the page does not jump when it fills
    if(!loaded)$("subs").innerHTML=new Array(5).join('<div class="it sub sk-sub" aria-hidden="true"><span class="sk-pic"></span><span class="sk-l"></span><span class="sk-l"></span><span class="sk-l s"></span></div>');
    return;
  }
  var used=new Set(),P=tv?tvLead(tvn):film?filmLead():cineLead();
  var topics=homeTopics($("v-home").dataset.part);
  // Keep a story for each sparse section, even when it would also make the lead.
  topics.forEach(function(t){
    var ids=new Set(subList(t[0]).filter(function(x){return!isLowQ(x)&&!isDeath(x)}).map(function(x){return x.id}));
    if(!ids.size||ids.size>P.length||P.length<2)return;
    var matches=P.filter(function(c){return ids.has(c.lead.id)});
    if(matches.length===ids.size)P.splice(P.indexOf(matches.pop()),1);
  });
  P.forEach(function(c){used.add(c.lead.id);c.rest.forEach(function(x){used.add(x.id)})});
  $("trendHead").hidden=false;
  renderLead(P,$("hero"),$("subs"));
  if(tv)stripTV(tvn);else strip(film);
  $("hTopics").innerHTML=topics.map(function(t){return block(t[0],t[1],used,3)}).join("");
  // DoP spotlight: the cinematographer in the most stories this week
  var S=film||tv?null:spotPick(used);
  if(S){S.rest.forEach(function(x){used.add(x.id)});var k=slug(S.name);
    $("hSpotBody").innerHTML='<div class="sp-h"><h3><a href="#dop-'+esc(k)+'">'+esc(S.name)+"</a></h3></div>"+'<p class="sp-n">Named in '+esc(plural(S.all.length,"story","stories"))+' in the last 7 days</p>'+(S.rest.length?'<ol class="latest">'+S.rest.map(latestLi).join("")+"</ol>":"")+'<a class="sp-more" href="#dop-'+esc(k)+'">All coverage ›</a>';
  }
  $("hSpot").hidden=!S;
  var W=watchPick(used,film,tv?tvn?"news":"cine":"");W.v.concat(W.a).forEach(function(x){used.add(x.id)});
  renderMedia(W);
  var fs=tv?nextPremieres():festStrip();
  $("hDates").innerHTML=fs;$("hDates").hidden=!fs;
  // Every story of this part, newest first; a story shown above is listed here too
  var L=tvn?latestTvNews():tv?latestTv():film?latestFilm():latestCine();
  $("latestH").hidden=false;
  ui.homeN=L.length+HOLD;
  $("homeList").innerHTML=L.length?byDay(L.slice(0,ui.lim-HOLD),true):'<p class="empty">No stories here yet.</p>';
  var older=olderKeysFor(ui.r);
  if(L.length>ui.lim-HOLD){more.hidden=false;more.disabled=false;more.textContent="Show more"}
  else if(older.length){more.hidden=false;more.disabled=olderLoading(ui.r,older[0]);more.textContent=more.disabled?"Loading…":"Load stories from "+dm(new Date(older[0]+"T12:00:00"))}
  else more.hidden=true;
}

export { filmYear, contendersOf, renderHome, contenders };
