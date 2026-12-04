// feed.js: Story cards and rows, the home page, Latest and its filters, Tech, Film News lists.
// ES module, loaded by index.html without a build step.
import { $, followBtn, followed, followedIds, LS, loadErrHTML, ALL, CATS, D, G, LANG, PLAY_SVG, TECH_LABEL, TECH_TAGS, catHref, catLabel, catOfItem, conn, dayKey, dayLabel, dayPromises, dm, dmy, ensureScopeData, esc, feedAll, fhay, filmAll, fresh, ft, getJSON, hm, host, inCat, isPill, kindTxt, loaded, nk, pillLabel, plural, safeUrl, saveBtn, slug, timeShort, ts, tt, tx, ui, when } from "./state.js";
import { catsPresent, filmCatLabel, pillsHTML } from "./router.js";
import { dopStatLine, findName, hintTxt, issueUrl, renderWatchPanel, wlNames } from "./watchlist.js";
import { dayOf, dopFestHTML, fRange, festCard, festList, prizeRows, tierHTML, upList, upWhen } from "./festivals.js";
import { epHTML } from "./media.js";


/* ---------- story blocks ---------- */
function arrive(id){return fresh.has(id)?" arrive":""}
function pic(x,big){
  var img=safeUrl(x.i);if(!img)return"";
  var md=x.m==="v"?'<span class="md">'+PLAY_SVG+" Video</span>":x.m==="a"?'<span class="md">Podcast'+(x.du?" · "+esc(x.du):"")+"</span>":"";
  var inner='<img src="'+esc(img)+'" alt="" loading="'+(big?"eager":"lazy")+'" decoding="async" referrerpolicy="no-referrer">'+md;
  return'<a class="pic'+(x.m==="a"?" sq":"")+'" href="'+readHref(x)+'" tabindex="-1" aria-hidden="true">'+inner+"</a>";
}
// Stories open in the site's reader (#read-id); the source name in the meta line links to the original page
function readHref(x){return"#read-"+encodeURIComponent(x.id)}
function titleA(x){var t=tt(x),ti=x.te?' title="'+esc(x.t)+'"':"";return'<a href="'+readHref(x)+'"'+ti+">"+esc(t)+"</a>"}
function srcA(x){var u=safeUrl(x.u),s=x.s||x.d||host(u);return u?'<a class="src" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" title="'+esc("Open the original"+(x.gn?" (through Google News)":"")+" at "+(host(u)||s))+'">'+esc(s)+' <span aria-hidden="true">↗</span></a>':'<span class="src">'+esc(s)+"</span>"}
// Original title under a translated headline
function origHTML(x){return x.te?'<p class="ot" lang="'+esc(x.tr||x.l||"")+'">'+esc(x.t)+"</p>":""}
function metaHTML(x,opt){
  opt=opt||{};
  var t=ft(x);
  var names=(x.n||[]).slice(0,3).map(function(n){return'<a class="nm" href="#dop-'+slug(n)+'">'+esc(n)+"</a>"}).join(", ");
  return'<div class="meta"><a class="k" href="'+(x.fz?"#film-"+catOfItem(x):catHref(catOfItem(x)))+'">'+(x.fz?'<span class="fzp">Film News · </span>':"")+esc(kindTxt(x))+"</a>"+srcA(x)+(t?'<time title="'+esc((ts(x.p)?"Published ":"Collected ")+dmy(new Date(t))+" "+hm(new Date(t))+(x.pd==="url"?" (date from the article's URL)":ts(x.p)?"":" (publication date unknown)"))+'">'+esc(timeShort(t))+"</time>":"")+(x.du&&x.m==="a"&&!opt.pic?"<span>"+esc(x.du)+"</span>":"")+(x.te?'<span title="'+esc("Original: "+x.t)+'">Translated from '+esc(LANG[x.tr]||LANG[x.l]||x.tr||x.l)+"</span>":x.l&&x.l!=="en"?"<span>"+esc(LANG[x.l]||x.l)+"</span>":"")+(x.old?"<span>Older story</span>":"")+(!ts(x.p)&&x.nd?'<span title="The source gave no publication date; the time shown is when it was collected">Date unknown</span>':"")+(names?"<span>"+names+"</span>":"")+(ui.r.v==="tech"&&isTech(x)?'<span class="tgs">'+esc(techTagsTxt(x))+"</span>":"")+(opt.noSave?"":saveBtn("f",x.id))+"</div>";
}
function heroHTML(x){var p=pic(x,true);return'<article class="it hero'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><h2>"+titleA(x)+"</h2>"+origHTML(x)+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+"</div></article>"}
function subHTML(x){var p=pic(x);return'<article class="it sub'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><h3>"+titleA(x)+"</h3>"+metaHTML(x,{pic:!!p,noSave:true})+"</div></article>"}
function leadHTML(x){var p=pic(x);return'<article class="it lead'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<h3>"+titleA(x)+"</h3>"+origHTML(x)+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+"</article>"}
function rowHTML(x,wide,noSnip){var p=pic(x);return'<article class="it row'+(wide?" wide":"")+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><h3>"+titleA(x)+"</h3>"+origHTML(x)+(tx(x)&&!noSnip?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+"</div></article>"}
function cardHTML(x){var p=pic(x);return'<article class="it card'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<h3>"+titleA(x)+"</h3>"+metaHTML(x,{pic:!!p,noSave:true})+"</article>"}
function latestLi(x){var t=ft(x);return"<li><time>"+esc(t?timeShort(t):"")+'</time><div><a href="'+readHref(x)+'">'+esc(tt(x))+'</a><span class="src">'+esc((x.s||x.d||"")+" · "+kindTxt(x))+"</span></div></li>"}
function justIn(skip){return'<div><h2 class="box-h"><span>Just in</span><a href="#latest">All ›</a></h2><ol class="latest">'+feedAll().filter(function(x){return x.id!==skip}).slice(0,10).map(latestLi).join("")+"</ol></div>"}
function byDay(list,wide,at,extra){
  var html="",last="";
  list.forEach(function(x,i){if(extra&&i===at){html+=extra;last=""}var t=ft(x),k=t?dayKey(t):"0";if(k!==last){html+='<h2 class="dayh">'+esc(t?dayLabel(t):"Date unknown")+"</h2>";last=k}html+=rowHTML(x,wide)});
  if(extra&&list.length<=at)html+=extra;
  return html;
}
// Film news block for a section: the newest general film stories of the same type (cat), or of every type
var FILM_NOTE="Directors, new films and the wider industry, from the film press. Not filtered for cinematography.";
function filmPanel(cat,n,ep){
  var L=filmAll().filter(function(x){return!cat||inCat(x,cat)}).slice(0,n||6);
  if(!L.length)return"";
  var href="#film"+(cat?"-"+cat:"");
  return'<section class="fnews" aria-label="Film News"><div class="blk-h"><h2><a href="'+href+'">Film News'+(cat?" · "+esc(filmCatLabel(cat)):"")+'</a></h2><a class="all" href="'+href+'">More ›</a></div><p class="blk-note">'+FILM_NOTE+"</p>"+L.map(function(x){return ep?epHTML(x):rowHTML(x,false,true)}).join("")+"</section>";
}

/* ---------- home ---------- */
function isNotable(x){
  if(x.old||x.m==="a"||!safeUrl(x.i))return false;
  if(/\b(sale|deals?|discount|black friday|cyber (?:monday|week)|\d+% off|giveaway)\b/i.test((x.te||"")+" "+x.t))return false;
  return!!(x.n&&x.n.length)||["Interview","BTS","Masterclass","Analysis","Project"].indexOf(x.k)>-1||(x.sc||0)>=3;
}
function newestNotable(F){
  var now=Date.now(),best=null;
  F.forEach(function(x){var t=ft(x);if(now-t<3*864e5&&isNotable(x)&&(!best||t>ft(best)))best=x});
  return best;
}
function topPicks(F){
  var now=Date.now();
  var favs=new Set(wlNames().filter(function(w){return w.fav}).map(function(w){return w.name}));
  function score(x){return(x.sc||0)+(x.n&&x.n.length?3:0)+((x.n||[]).some(function(n){return favs.has(n)})?3:0)+(["Interview","BTS","Masterclass","Podcast","Video","Analysis"].indexOf(x.k)>-1?2:0)+(safeUrl(x.i)?3:0)+(now-ft(x)<864e5?2:0)-(x.m==="a"?1:0)-(x.old?6:0)}
  var pool=F.filter(function(x){return!x.old&&now-ft(x)<4*864e5});
  if(pool.length<4)pool=F.slice(0,40);
  return pool.slice().sort(function(a,b){return score(b)-score(a)||ft(b)-ft(a)});
}
function renderHome(){
  var F=feedAll();
  $("homePills").innerHTML=F.length?pillsHTML(""):"";
  if(!F.length){
    $("hero").innerHTML='<p class="empty">'+(loaded?(conn==="off"?"Could not load stories. Check your connection and reopen the page.":"No stories yet. The first gather run will bring them here."):"Loading stories…")+"</p>";
    ["subs","sideLatest","wlHome","sections"].forEach(function(id){$(id).innerHTML=""});
  }else{
    var ranked=topPicks(F),used=new Set(),srcs=new Set();
    // Lead story: the newest notable one (a picture, and a cinematographer named, a craft type or a cinematography
    // source), so each new notable story replaces the lead at once; the ranking only fills the rest
    var hero=newestNotable(F)||ranked.filter(function(x){return safeUrl(x.i)&&x.m!=="a"})[0]||ranked[0];
    used.add(hero.id);srcs.add(hero.s);
    var subs=[];
    ranked.forEach(function(x){if(subs.length<3&&!used.has(x.id)&&safeUrl(x.i)&&!srcs.has(x.s)){subs.push(x);used.add(x.id);srcs.add(x.s)}});
    ranked.forEach(function(x){if(subs.length<3&&!used.has(x.id)){subs.push(x);used.add(x.id)}});
    $("hero").innerHTML=heroHTML(hero);
    $("subs").innerHTML=subs.map(subHTML).join("");
    var side=F.filter(function(x){return!used.has(x.id)}).slice(0,12);
    $("sideLatest").innerHTML=side.map(latestLi).join("");
    var wl=F.filter(function(x){return x.n&&x.n.length&&!used.has(x.id)});
    var wlImg=wl.filter(function(x){return safeUrl(x.i)}).slice(0,8);
    var wlShow=(wlImg.length>=4?wlImg:wl).slice(0,8);
    wlShow.forEach(function(x){used.add(x.id)});
    $("wlHome").innerHTML=wlShow.length?wlShow.map(cardHTML).join(""):'<p class="empty">No stories mention a watchlist name yet.</p>';
    // A block per story type (industry news has none: it is simply Latest); each leads to its page or filter
    $("sections").innerHTML=catsPresent().map(function(c){
      var L=F.filter(function(x){return inCat(x,c[0])&&!used.has(x.id)});
      if(!L.length)return"";
      var lead=L.filter(function(x){return safeUrl(x.i)})[0]||L[0];
      var rest=L.filter(function(x){return x!==lead}).slice(0,4);
      used.add(lead.id);rest.forEach(function(x){used.add(x.id)});
      var total=F.filter(function(x){return inCat(x,c[0])}).length;
      var h=catHref(c[0]),nm=isPill(c[0])?pillLabel(c[0])==="Masterclass"?"Masterclasses":c[1]:c[1];
      return'<section class="blk"><div class="blk-h"><h2><a href="'+h+'">'+esc(nm)+'</a></h2><a class="all" href="'+h+'">'+(c[0]==="video"?"Open Reels ›":c[0]==="awards"?"Festivals & Awards ›":"See all ("+total+") ›")+'</a></div><div class="blk-body"><div>'+leadHTML(lead)+"</div><div>"+rest.map(function(x){return rowHTML(x,false,true)}).join("")+"</div></div></section>";
    }).join("");
  }
  var cnt={},since=Date.now()-7*864e5;
  F.forEach(function(x){if(ft(x)>=since)(x.n||[]).forEach(function(n){cnt[n]=(cnt[n]||0)+1})});
  var rk=Object.keys(cnt).sort(function(a,b){return cnt[b]-cnt[a]||a.localeCompare(b,"en")}).slice(0,8);
  $("rankList").innerHTML=rk.length?rk.map(function(n){return'<li><a href="#dop-'+slug(n)+'">'+esc(n)+"</a><span>"+plural(cnt[n],"story","stories")+"</span></li>"}).join(""):'<li class="mute">No data yet.</li>';
  var FL=festList();
  $("festHomeBlk").hidden=!FL.length;
  if(FL.length){
    var show=FL.filter(function(e){return e._st!=="past"}).concat(FL.filter(function(e){return e._st==="past"})).slice(0,4);
    var foc=FL.filter(function(e){return e.focus})[0];
    if(foc&&show.indexOf(foc)<0&&Date.now()-ts(foc.end||foc.start)<400*864e5)show[show.length-1]=foc;
    $("festHome").innerHTML=show.map(festCard).join("");
    $("prizeHome").innerHTML=prizeRows(7,true)||'<li class="mute">No camera prizes yet.</li>';
    var UP=upList().filter(function(e){return e.dates!=="postponed"&&dayOf(e.start)}).sort(function(a,b){return ts(a.start)-ts(b.start)}).slice(0,5);
    $("upHome").innerHTML=UP.length?UP.map(function(e){return'<li><a href="#festivals"><b>'+esc((e.short||e.name)+" "+e.year)+"</b>"+tierHTML(e)+"<span>"+esc((e.dates==="expected"?"Expected ":"")+fRange(e)+" · "+upWhen(e))+"</span></a></li>"}).join(""):'<li class="mute">No dates yet.</li>';
  }
  var FN=filmAll();
  if(FN.length){
    var fl=FN.filter(function(x){return safeUrl(x.i)})[0]||FN[0],fr=FN.filter(function(x){return x!==fl}).slice(0,5);
    $("filmHome").innerHTML='<section class="blk fblk"><div class="blk-h"><h2><a href="#film">Film News</a></h2><a class="all" href="#film">See all ('+FN.length+') ›</a></div><p class="blk-note">'+FILM_NOTE+'</p><div class="blk-body"><div>'+leadHTML(fl)+"</div><div>"+fr.map(function(x){return rowHTML(x,false,true)}).join("")+"</div></div></section>";
  }else $("filmHome").innerHTML="";
}

/* ---------- lists ---------- */
function listSource(r){
  var F=feedAll();
  if(r.v==="latest"&&r.p)return F.filter(function(x){return inCat(x,r.p)});
  if(r.v==="tech")return F.filter(isTech);
  if(r.v==="watch"){var fo=ui.wfol&&followed.length?followedIds():null;return F.filter(function(x){return x.n&&x.n.length&&(!fo||x.n.some(function(n){return fo.indexOf(slug(n))>-1}))})}
  if(r.v==="dop")return F.filter(function(x){return(x.n||[]).some(function(n){return slug(n)===r.p})});
  if(r.v==="film")return filmAll().filter(function(x){return!r.p||inCat(x,r.p)});
  return F;
}
function chipsHTML(list,cur,attr,counts){return[ALL].concat(list).map(function(s){return'<button type="button" class="chip" '+attr+'="'+esc(s)+'" aria-pressed="'+(s===cur)+'">'+esc(s===ALL?ALL:(LANG[s]||s))+'<span class="n">'+(s===ALL?counts._all:(counts[s]||0))+"</span></button>"}).join("")}
function renderList(r){
  var base=listSource(r),title="",sub="",info="";
  $("watchPanel").hidden=r.v!=="watch";
  $("techChips").hidden=r.v!=="tech";
  $("filmChips").hidden=r.v!=="film";
  $("latestPills").hidden=r.v!=="latest";
  if(r.v==="latest")$("latestPills").innerHTML=pillsHTML(r.p||"");
  $("v-list").classList.toggle("is-film",r.v==="film");
  $("listFest").innerHTML="";
  if(r.v==="latest"){title=r.p?pillLabel(r.p)==="Masterclass"?"Masterclasses":catLabel(r.p):"Latest";sub=r.p?"in Latest · tap the filter again for every story":"every cinematography story, newest first"}
  else if(r.v==="film"){
    title="Film News"+(r.p?" · "+filmCatLabel(r.p):"");sub="the wider film world: directors, new films, festivals · not filtered for cinematography";
    var FA=filmAll(),fc={};FA.forEach(function(x){CATS.forEach(function(c){if(inCat(x,c[0]))fc[c[0]]=(fc[c[0]]||0)+1})});
    $("filmChips").innerHTML=[["","All",FA.length]].concat(CATS.filter(function(c){return fc[c[0]]}).map(function(c){return[c[0],filmCatLabel(c[0]),fc[c[0]]]})).map(function(c){return'<a class="chip" href="#film'+(c[0]?"-"+c[0]:"")+'"'+((r.p||"")===c[0]?' aria-current="page"':"")+">"+esc(c[1])+'<span class="n">'+c[2]+"</span></a>"}).join("");
  }
  else if(r.v==="tech"){
    title="Tech";sub="cameras, lenses, lighting, color, film stock, movement and new gear";
    var tc={};base.forEach(function(x){TECH_TAGS.forEach(function(t){if(techMatch(x,t[0]))tc[t[0]]=(tc[t[0]]||0)+1})});
    if(ui.tg!=="all"&&!tc[ui.tg])ui.tg="all";
    $("techChips").innerHTML=[["all","All"]].concat(TECH_TAGS).filter(function(t){return t[0]==="all"||tc[t[0]]}).map(function(t){return'<button type="button" class="chip" data-tg="'+t[0]+'" aria-pressed="'+(ui.tg===t[0])+'">'+esc(t[1])+'<span class="n">'+(t[0]==="all"?base.length:tc[t[0]])+"</span></button>"}).join("");
    var gear=ui.tg==="all"&&!ui.lq?base.filter(function(x){return techMatch(x,"gear")&&safeUrl(x.i)}).slice(0,4):[];
    if(gear.length)info='<h2 class="gearh">New gear</h2><div class="cards">'+gear.map(cardHTML).join("")+"</div>";
    base=base.filter(function(x){return techMatch(x,ui.tg)});
  }
  else if(r.v==="watch"){
    if(!followed.length)ui.wfol=false;
    title="Watchlist";sub=ui.wfol?"stories that mention a cinematographer you follow":"stories that mention a tracked cinematographer";ensureScopeData();renderWatchPanel();
    // "My followed DoPs" appears once the reader follows someone
    if(followed.length)info='<div class="folbar"><button type="button" class="chip" id="wFol" aria-pressed="'+!!ui.wfol+'">My followed DoPs<span class="n">'+followed.length+"</span></button></div>";
  }
  else{
    var name=findName(r.p);
    title=name||"Cinematographer";
    var w=wlNames().filter(function(x){return slug(x.name)===r.p})[0];
    if(w){var nc=D.fstate&&D.fstate.nameChecked?D.fstate.nameChecked[w.id]:"";var ig=/^Instagram @([A-Za-z0-9._]+)$/.exec(w.note||"");info='<div class="infobox"><div><b>Tracked cinematographer</b>'+(w.fav?' · <span class="fav">★ Favourite</span>':"")+(ig?' · <a href="https://www.instagram.com/'+esc(ig[1])+'/" target="_blank" rel="noopener noreferrer">Instagram @'+esc(ig[1])+" ↗</a>":"")+(w.hints&&w.hints.length?' · <span class="mute">Other spellings: '+esc(hintTxt(w))+"</span>":"")+(w.note&&!ig?' · <span class="mute">'+esc(w.note)+"</span>":"")+"</div>"+(nc?"<div>Last searched in the news: "+esc(when(ts(nc)))+"</div>":"<div>Not searched yet: the next gather run will look for this name first.</div>")+dopStatLine(r.p)+(G.admin?'<div style="margin-top:6px"><a class="wbtn quiet" href="'+esc(issueUrl("remove",w.name))+'" target="_blank" rel="noopener noreferrer">Remove from watchlist</a></div>':"")+"</div>"}
    else if(name){info=G.admin?'<div class="infobox"><div><b>Not tracked yet.</b> Add the name to have the gatherer search the news for it every few hours.</div><div style="margin-top:6px"><a class="wbtn" href="'+esc(issueUrl("add",name))+'" target="_blank" rel="noopener noreferrer">+ Add to watchlist</a> <span class="sm">Opens a pre-filled GitHub issue; click Create.</span></div></div>':'<div class="infobox"><div>Stories that mention this cinematographer. The name is not on the tracked list, so only stories found for other reasons appear here.</div></div>'}
    if(name)info='<div class="folrow">'+followBtn(r.p,name)+"</div>"+info;
    $("listFest").innerHTML=dopFestHTML(r.p);
  }
  var lc={_all:0};base.forEach(function(x){var l=x.l||"en";lc[l]=(lc[l]||0)+1;lc._all++});
  var langs=Object.keys(lc).filter(function(k){return k!=="_all"}).sort(function(a,b){return lc[b]-lc[a]});
  if(ui.lang!==ALL&&!lc[ui.lang])ui.lang=ALL;
  $("langChips").innerHTML=langs.length>1?chipsHTML(langs,ui.lang,"data-lang",lc):"";
  var list=base.filter(function(x){return(ui.lang===ALL||(x.l||"en")===ui.lang)&&(!ui.lq||fhay(x).indexOf(ui.lq)>-1)});
  $("listTitle").textContent=title;
  $("listSub").textContent=loaded?plural(list.length,"story","stories")+(sub?" · "+sub:""):"";
  $("listInfo").innerHTML=info;$("listInfo").hidden=!info;
  // Latest and each section carry a Film news block after the 8th story
  var fp=r.v==="latest"?filmPanel(r.p||"",6):"";
  // A file that failed to load gets an error with Retry, never "no stories"
  var failed=!list.length&&loaded&&(r.v==="film"?LS.film==="err":LS.flatest==="err"&&!feedAll().length);
  if(failed){$("listBody").innerHTML=loadErrHTML(r.v==="film"?"film":"core");$("listSub").textContent="";return}
  $("listBody").innerHTML=list.length?byDay(list.slice(0,ui.lim),true,8,fp):'<p class="empty">'+(loaded?(r.v==="dop"?"No stories about this name in the days loaded.":r.v==="tech"?"No technical stories in the days loaded yet: gear outlets are read every few runs.":r.v==="film"?(D.film===null?"Loading film news…":"No film news yet."):"No stories of this type in the days loaded."):"Loading stories…")+"</p>"+(list.length?"":fp);
  var more=$("listMore"),older=r.v==="film"?[]:olderDayKeys();
  if(list.length>ui.lim){more.hidden=false;more.disabled=false;more.textContent="Show more"}
  else if(older.length){more.hidden=false;more.disabled=!!dayPromises[older[0]];more.textContent=more.disabled?"Loading…":"Load stories from "+dm(new Date(older[0]+"T12:00:00"))}
  else more.hidden=true;
}
function olderDayKeys(){
  if(!D.fidx||!Array.isArray(D.fidx.days))return[];
  var oldest=D.flatest.length?D.flatest[D.flatest.length-1].at:"";
  var lim=oldest?vnDayOf(oldest):"";
  return D.fidx.days.map(function(d){return d[0]}).filter(function(k){return!D.fdays[k]&&(!lim||k<=lim)});
}
function vnDayOf(iso){var t=ts(iso);return t?new Date(t+7*3600000).toISOString().slice(0,10):""}
function loadDay(k){
  if(D.fdays[k])return Promise.resolve(D.fdays[k]);
  if(!dayPromises[k])dayPromises[k]=getJSON("feed/days/"+k+".json").then(function(v){D.fdays[k]=Array.isArray(v)?v.map(nk):[];return D.fdays[k]},function(){D.fdays[k]=[];return[]}).then(function(v){delete dayPromises[k];return v});
  return dayPromises[k];
}
/* ---------- tech: gear and technique ----------
   Tags come from the gatherer (tg): gear = new equipment (launch, release, review, test), cam, lens, light,
   color, film (stock and formats), grip (movement), vp (virtual production). "DoPs on technique" = tagged
   stories that are interviews, BTS, masterclasses, podcasts or analysis, or that name a watchlist DoP. */
function isTech(x){return!!(x.tg&&x.tg.length)}
function techMatch(x,t){if(!isTech(x))return false;if(t==="all")return true;if(t==="dop")return!!(x.n&&x.n.length)||["Interview","BTS","Masterclass","Podcast","Analysis"].indexOf(x.k)>-1;return x.tg.indexOf(t)>-1}
function techTagsTxt(x){return(x.tg||[]).map(function(t){return TECH_LABEL[t]}).filter(Boolean).join(" · ")}

export { isNotable, newestNotable, arrive, pic, readHref, titleA, srcA, origHTML, metaHTML, heroHTML, subHTML, leadHTML, rowHTML, cardHTML, latestLi, justIn, byDay, FILM_NOTE, filmPanel, topPicks, renderHome, listSource, chipsHTML, renderList, olderDayKeys, vnDayOf, loadDay, isTech, techMatch, techTagsTxt };
