// film.js: the page of one film (#film-<slug>) and the links to it from every other page (25 Dec 2026).
// Everything here is already in the site's own files: line-ups and awards (festivals.json), camera and lenses
// (film-metadata.json), release days (releases.json), the Torrent list, filmographies and prizes of the cinematographers
// (dop-profiles.json), their interviews (dop-words.json) and the stories. A part without data is not drawn.
// ES module, loaded by index.html without a build step.
import { $, D, esc, feedAll, filmAll, ft, host, isSynd, loadFilmMeta, ensureFest, dmy, loaded, norm, offTopic, plural, safeUrl, slug, ts, tt, tx, ui } from "./state.js";
import { aboutFilm, bareName, createFilmIndex, titleKey } from "./filmindex.js";
import { cineCats, cineWho, dopLinks, festCats, festList, festivalHref, filmInfoFor, fShort, kitRows, posterHTML } from "./festivals.js";
import { PROF, loadProfiles } from "./watchlist.js";
import { REL, loadReleases } from "./releases.js";
import { HV, loadHV } from "./homevideo.js";
import { WORDS, loadWords, wordsItem } from "./dop.js";
import { filmOf } from "./wordfilm.js";
import { dedupeStories } from "./dedupe.js";
import { latestLi } from "./feed.js";
import { renderView } from "./router.js";

/* ---------- the index: every film the loaded files know ---------- */
var IX={sig:null,ix:null};
var POSTER="https://upload.wikimedia.org/wikipedia/";
function sources(){return[D.fest||null,D.filmMeta||null,REL.data||null,HV.data||null,PROF.data||null]}
function filmIndex(){
  var S=sources();
  if(IX.sig&&IX.sig.every(function(x,i){return x===S[i]}))return IX.ix;
  var ix=createFilmIndex(),F=D.fest,tv=/series|television|\btv\b|episode|miniseries|limited/i;
  if(F&&Array.isArray(F.festivals)){
    // Line-ups first: their films have the addresses of the pages film/*.html
    F.festivals.concat(F.announced||[]).forEach(function(e){if(e.media==="TV")return;(e.films||[]).forEach(function(f){if(f&&f.wp)ix.add(f,"fest")})});
    Object.keys(F.filmInfo||{}).forEach(function(k){var x=F.filmInfo[k]||{};ix.add(Object.assign({},x,{t:x.t||bareName(k),wp:k}),"info")});
    (F.pressFilms||[]).forEach(function(p){if(p&&p.wp)ix.add({t:p.t||p.wp,wp:p.wp,year:p.year},"press")});
  }
  // Only an identified film: the shared file also holds bare titles from television awards
  (D.filmMeta&&D.filmMeta.films||[]).forEach(function(x){if((x.page||x.im||x.imdb||x.qid)&&((x.dir||[]).length||(x.dop||[]).length||x.page))ix.add(x,"meta")});
  if(F&&Array.isArray(F.festivals))F.festivals.concat(F.announced||[]).forEach(function(e){
    if(e.media==="TV")return;
    (e.films||[]).forEach(function(f){if(f&&f.t&&!f.wp&&(f.dir||[]).length&&!ix.find(f,+e.year))ix.add(Object.assign({},f,{y:f.y||0}),"fest")});
    (e.cats||[]).forEach(function(c){if(tv.test(c.a))return;(c.n||[]).forEach(function(n){if(n&&n.t&&(n.im||n.imdb||n.wp))ix.add(n,"fest")})});
  });
  var R=REL.data;if(R)[["thr",R.thr],["vod",R.vod],["disc",R.disc]].forEach(function(z){(z[1]||[]).forEach(function(x){if(x&&x.t&&x.y)ix.add(x,"rel")})});
  (HV.data&&HV.data.films||[]).forEach(function(x){if(x&&x.t&&(x.y||x.imdb))ix.add(x,"hv")});
  // Filmographies: a film with its own article (a picture or a director came with it) or a prize; hundreds of commercials and shorts have neither
  var P=PROF.data&&PROF.data.profiles||{};
  Object.keys(P).forEach(function(k){
    var p=P[k],prize={};(p.w||[]).concat(p.m||[]).forEach(function(r){if(r[1])prize[titleKey(r[1])]=1});
    (p.f||[]).forEach(function(f){
      var id=f[0]+"|"+(f[1]||""),pic=p.i&&p.i[id],r={t:f[0],y:f[1]||0,dop:[p.n],dir:p.d&&p.d[id]||[]};
      if(pic)r.img=POSTER+pic;
      var old=ix.find(r);
      if(!old&&!pic&&!r.dir.length&&!(prize[titleKey(f[0])]&&f[1]))return;
      ix.add(r,"dop");
    });
  });
  IX={sig:S,ix:ix};return ix;
}
/** The film a record or a title means, or null. o.near: the season of an award list that gives no year */
function filmFor(f,o){if(typeof f==="string")f={t:f};return f&&(f.t||f.wp||f.im||f.imdb)?filmIndex().find(f,o&&o.near):null}
/** A film's name as a link to its page; plain text when the film is not in the index, so no link leads nowhere */
function filmLink(f,o){
  o=o||{};var name=o.html||esc(o.text||(typeof f==="string"?f:f&&f.t)||""),x=filmFor(f,o);
  return x&&x.slug?'<a class="fl" href="#film-'+esc(x.slug)+'">'+name+"</a>":name;
}
function filmHref(f,o){var x=filmFor(f,o);return x&&x.slug?"#film-"+x.slug:""}
function filmTitle(s){var x=filmIndex().bySlug(s);return x?x.t:""}

/* ---------- the page ---------- */
var NEED={};
function again(s){return function(){if(ui.r&&ui.r.v==="film"&&ui.r.p===s)renderView()}}
function loadParts(s){
  if(NEED.s===s)return;NEED={s:s};var r=again(s);
  ensureFest();loadFilmMeta().then(function(){NEED.meta=1;r()});
  loadProfiles(function(){NEED.prof=1;r()});loadWords(function(){NEED.words=1;r()});
  loadReleases(function(){NEED.rel=1;r()});loadHV(function(){NEED.hv=1;r()});
}
function ready(){return D.fest!==null&&!!(D.filmMeta||NEED.meta)&&!!(PROF.data||PROF.err)&&!!(REL.data||REL.err)&&!!(HV.data||HV.err)}
function block(id,title,html){return html?'<section class="fsect" id="fp-'+id+'" aria-labelledby="fph-'+id+'"><h2 class="box-h hsec" id="fph-'+id+'"><span>'+title+"</span></h2>"+html+"</section>":""}
// 1. Camera, lenses and format, each with the source the file names for it
function techHTML(fi){
  var G=fi.gearFields||{},key={Camera:"camera",Lenses:"lens","Aspect ratio":"aspectRatio",Recording:"recordingFormat"},from={};
  var ar=Array.isArray(fi.aspectRatio)&&fi.aspectRatio.length?fi.aspectRatio:fi.ar?[fi.ar]:[];
  var R=kitRows(fi).concat([["Aspect ratio",ar],["Recording",fi.recordingFormat||[]],["Laboratory",[].concat(fi.lab||[])]]).filter(function(r){return r[1].length});
  if(!R.length)return"";
  // "65 mm film" beside "65 mm" says it twice
  R.forEach(function(r){if(r[0]==="Negative")r[1]=r[1].filter(function(v){var m=/^(.*\d ?mm) film$/i.exec(v);return!m||!r[1].some(function(o){return o!==v&&norm(o).replace(/ /g,"")===norm(m[1]).replace(/ /g,"")})})});
  R.forEach(function(r){var g=G[key[r[0]]];if(g&&g.name)from[g.name]=g.url||""});
  if(!Object.keys(from).length&&fi.kitSource)from[fi.kitSource]=fi.kitUrl||"";
  var S=Object.keys(from).map(function(n){return safeUrl(from[n])?'<a href="'+esc(from[n])+'" target="_blank" rel="noopener noreferrer">'+esc(n)+" ↗</a>":esc(n)});
  return'<dl class="fp-t">'+R.map(function(r){return"<div><dt>"+r[0]+"</dt><dd>"+r[1].map(esc).join("<br>")+"</dd></div>"}).join("")+"</dl>"+(S.length?'<p class="fp-src">Source: '+S.join(", ")+"</p>":"");
}
// 2. Every festival and award: the cinematography prizes apart from those of the film
var CAMP=/cinemato|photograph|camera(?! d.or)|golden frog|silver frog|bronze frog/i;
function same(f,x,e){var g=filmFor(x,{near:+e.year});return g===f}
function honours(f){
  var cam=[],all=[];
  festList().forEach(function(e){
    if(e.media==="TV")return;
    var C={},line=false;
    var put=function(a,s,who,cine){var k=norm(a),o=C[k];if(!o)o=C[k]={a:a,s:s,who:who||"",cine:cine};else{if(s==="won")o.s="won";if(cine)o.cine=true;if(who&&o.who.indexOf(who)<0&&(cine||!o.who))o.who=o.who?o.who+", "+who:who}};
    (e.films||[]).forEach(function(x){if(!same(f,x,e))return;line=true;(x.won||[]).forEach(function(a){put(a,"won","",CAMP.test(a))});(x.nom||[]).forEach(function(a){if((x.won||[]).indexOf(a)<0)put(a,e.nominationStage==="shortlist"?"short":"nom","",CAMP.test(a))})});
    var camKeys=cineCats(e).map(function(c){return norm(c.a)});
    festCats(e).concat(cineCats(e)).forEach(function(c){var cine=!!c.cine||camKeys.indexOf(norm(c.a))>-1;(c.n||[]).forEach(function(n){if(n.t&&same(f,n,e))put(c.a,n.w?"won":c.stage==="shortlist"?"short":c.stage==="longlist"?"long":"nom",cine?cineWho(n):"",cine)})});
    (e.shortlists||[]).forEach(function(c){(c.n||[]).forEach(function(n){if(n.t&&same(f,n,e)&&!C[norm(c.a)])put(c.a,c.stage==="longlist"?"long":"short","",!!c.cine)})});
    var L=Object.keys(C).map(function(k){return C[k]});
    L.filter(function(o){return o.cine}).forEach(function(o){cam.push({h:festivalHref(e),n:fShort(e),y:+e.year,t:ts(e.end||e.start),o:o})});
    var rest=L.filter(function(o){return!o.cine});
    if(rest.length||line&&!L.length)all.push({e:e,L:rest,line:line});
  });
  // Older prizes, from the profiles of its cinematographers (only prizes for the camera are kept there)
  var P=PROF.data&&PROF.data.profiles||{},org=function(a){return norm(String(a).split(" – ")[0]).replace(/\b(the|awards?|festival|international|film)\b/g," ").replace(/\s+/g," ").trim()};
  f.dop.forEach(function(n){var p=P[slug(n)];if(!p)return;
    [["won",p.w],["nom",p.m]].forEach(function(z){(z[1]||[]).forEach(function(r){
      if(!r[1]||titleKey(r[1])!==titleKey(f.t)||r[2]&&f.y&&(r[2]<f.y-1||r[2]>f.y+3))return;
      var A=String(r[0]).split(" – "),o1=org(r[0]);
      if(cam.some(function(c){var o2=norm(c.n).replace(/\b(the|awards?|festival|international|film)\b|\d{4}/g," ").replace(/\s+/g," ").trim();return o2&&(o1.indexOf(o2)>-1||o2.indexOf(o1)>-1)&&(!r[2]||Math.abs(c.y-r[2])<=1)}))return;
      cam.push({h:"",n:A[0]+(r[2]?" "+r[2]:""),y:r[2]||0,t:Date.UTC(r[2]||0,0,1),o:{a:A.slice(1).join(" – ")||"Cinematography",s:z[0],who:f.dop.length>1?p.n:""}});
    })});
  });
  return{cam:cam,all:all};
}
var SAY={won:"★ Won",nom:"Nominated",short:"Shortlisted",long:"Longlisted"},RANK={won:0,nom:1,short:2,long:3};
function awardsHTML(f){
  var H=honours(f);if(!H.cam.length&&!H.all.length)return"";
  var ev=function(h,n){return h?'<a href="'+esc(h)+'">'+esc(n)+"</a>":"<b>"+esc(n)+"</b>"};
  var cam=H.cam.sort(function(a,b){return RANK[a.o.s]-RANK[b.o.s]||b.t-a.t}),li=function(c){return'<li class="s-'+c.o.s+'"><span class="fs">'+SAY[c.o.s]+"</span><span>"+ev(c.h,c.n)+" <i>"+esc(c.o.a)+"</i>"+(c.o.who&&norm(c.o.who)!==norm(f.t)?" · "+dopLinks(c.o.who.split(/\s*(?:,|&|\band\b)\s*/).filter(Boolean)):"")+"</span></li>"};
  return(cam.length?'<div class="fp-cam"><h3>For cinematography</h3><ul class="fp-aw">'+cam.slice(0,10).map(li).join("")+"</ul>"+(cam.length>10?'<details class="dw-m"><summary>'+(cam.length-10)+' more</summary><ul class="fp-aw">'+cam.slice(10).map(li).join("")+"</ul></details>":"")+"</div>":"")
    +(H.all.length?'<h3 class="fp-h">'+(cam.length?"For the film":"Festivals and awards")+'</h3><ul class="fp-ev">'+H.all.sort(function(a,b){return ts(b.e.end||b.e.start)-ts(a.e.end||a.e.start)}).map(function(v){
      var by=function(s){return v.L.filter(function(o){return o.s===s}).map(function(o){return esc(o.a)})},W=by("won"),N=by("nom"),S=by("short").concat(by("long"));
      return'<li><span class="fp-e">'+ev(festivalHref(v.e),fShort(v.e))+"</span><span>"+[W.length?'<b class="w">★ '+W.join(", ")+"</b>":"",N.length?(N.length>4?"<details><summary>"+plural(N.length,"nomination","nominations")+"</summary>"+N.join(", ")+"</details>":"Nominated: "+N.join(", ")):"",S.length?"Shortlisted: "+S.join(", "):"",!v.L.length?"In the line-up":""].filter(Boolean).join("<br>")+"</span></li>"}).join("")+"</ul>":"");
}
// 3. What its cinematographers said about it, and the stories that are about it
function wordsFor(f){
  var out=[],seen={},P=PROF.data&&PROF.data.profiles||{};
  f.dop.forEach(function(n){
    var k=slug(n),w=WORDS.data&&WORDS.data[k];if(!w)return;
    var L=(P[k]&&P[k].f||[]).concat([[f.t,f.y]]);
    (w.w||[]).forEach(function(x){
      var t=filmOf(x.t,L)||x.f||"",u=safeUrl(x.u);if(!u||!t||titleKey(t)!==titleKey(f.t)||seen[u])return;
      // two films of one title in one filmography: the one nearest to the day of the talk
      var two=L.filter(function(z){return titleKey(z[0])===titleKey(t)&&z[1]&&z[1]!==f.y}),y=+String(x.p||"").slice(0,4);
      if(two.length&&y&&two.some(function(z){return Math.abs(z[1]-y)<Math.abs((f.y||0)-y)}))return;
      seen[u]=1;out.push(x);
    });
  });
  return out.sort(function(a,b){return String(b.p).localeCompare(String(a.p))});
}
function storiesFor(f){
  if(f.y&&f.y<new Date().getFullYear()-2&&!f.dop.length&&!f.dir.length)return[];
  var off=D.offFilm;
  return dedupeStories(feedAll().filter(function(x){return!(D.off&&D.off.has(x.id))&&!offTopic(x)}).concat(filmAll().filter(function(x){return!(off&&off.has(x.id))})).filter(function(x){return!isSynd(x)&&aboutFilm(f,tt(x)+" | "+(x.t||""),String(tx(x)||"").slice(0,300))}),D.dupMap,D.dupGroups).sort(function(a,b){return ft(b)-ft(a)});
}
function more(L,n,ul,li){return'<ul class="'+ul+'">'+L.slice(0,n).map(li).join("")+"</ul>"+(L.length>n?'<details class="dw-m"><summary>'+(L.length-n)+' more</summary><ul class="'+ul+'">'+L.slice(n).map(li).join("")+"</ul></details>":"")}
function pressHTML(f){
  var W=wordsFor(f),S=storiesFor(f),cine=S.filter(function(x){return!x.fz}),film=S.filter(function(x){return x.fz});
  var part=function(h,L){return L.length?'<h3 class="fp-h">'+h+' <span class="dw-n">'+L.length+"</span></h3>"+more(L,6,"latest fp-l",latestLi):""};
  return(W.length?'<h3 class="fp-h">In their words <span class="dw-n">'+W.length+"</span></h3>"+more(W,8,"dwords",wordsItem):"")+part("Cinematography",cine)+part("Film News",film);
}
// 4. Release days, and whether the film is on the Torrent page
function relHTML(f,fi){
  var R=REL.data||{},day=function(d){var t=Date.parse(String(d).slice(0,10)+"T12:00:00");return isNaN(t)?"":dmy(new Date(t))},rows=[];
  var hit=function(L){return(L||[]).filter(function(x){return filmFor(x)===f})},hv=(HV.data&&HV.data.films||[]).filter(function(x){return filmFor(x)===f})[0];
  var first=(fi.rels||[]).slice().sort(function(a,b){return a.d<b.d?-1:1})[0],thr=hit(R.thr)[0],vod=hit(R.vod).concat(hit(R.firstHome).filter(function(x){return x.releaseKind==="digital"})),disc=hit(R.disc).sort(function(a,b){return a.date<b.date?-1:1})[0];
  var put=function(n,d,s){var t=d&&day(d);if(t&&!rows.some(function(r){return r[0]===n}))rows.push([n,t,s||"",Date.parse(String(d).slice(0,10))>Date.now()])};
  if(first)put("First shown",first.d,first.c);else if(fi.rel)put("First shown",fi.rel);
  put("In cinemas (US)",thr&&thr.date||fi.th||hv&&hv.th);
  vod.sort(function(a,b){return a.date<b.date?-1:1}).forEach(function(v){put(v.type==="SVOD"?"Streaming":"Digital",v.date,v.on)});
  put("Digital",fi.pvod||hv&&hv.pvod);put("Streaming",fi.svod,fi.on);if(hv&&hv.vod)put(hv.vod.type==="SVOD"?"Streaming":"Digital",hv.vod.date,hv.vod.on);
  put("Blu-ray",disc&&disc.date||fi.bd&&fi.bd.d||hv&&hv.disc&&hv.disc.date,disc?[(disc.fmt||[]).join(", "),disc.studio].filter(Boolean).join(" · "):"");
  if(!rows.length&&!hv)return"";
  return(rows.length?'<dl class="fp-t">'+rows.map(function(r){return"<div><dt>"+esc(r[0])+"</dt><dd>"+esc(r[1])+(r[3]?' <span class="fp-soon">Coming</span>':"")+(r[2]?'<br><span class="na">'+esc(r[2])+"</span>":"")+"</dd></div>"}).join("")+"</dl>":"")
    +(thr||vod.length||disc||hv?'<p class="fp-src">'+[thr||vod.length||disc?'<a href="#releases">Release calendar ›</a>':"",hv&&hv.verified!==false?'<a href="#torrent">On the Torrent page ›</a>':""].filter(Boolean).join(" · ")+"</p>":"");
}
function otherFilms(f){
  var P=PROF.data&&PROF.data.profiles||{};
  return f.dop.slice(0,2).map(function(n){
    var p=P[slug(n)];if(!p)return"";
    var L=(p.f||[]).map(function(x){return[x,filmFor({t:x[0],y:x[1]||0,dop:[p.n]})]}).filter(function(z){return z[1]&&z[1]!==f}).slice(0,8);
    return L.length?'<h3 class="fp-h">More shot by '+dopLinks([n])+'</h3><ul class="fnames">'+L.map(function(z){return'<li><span class="y">'+esc(z[0][1]||"–")+'</span><span><a class="fl" href="#film-'+esc(z[1].slug)+'">'+esc(z[1].t)+"</a></span></li>"}).join("")+"</ul>":"";
  }).join("");
}
function renderFilm(s){
  loadParts(s);
  var box=$("filmBox"),f=filmIndex().bySlug(s);
  var back='<button type="button" class="linkbtn fp-back" data-fpback="1">← Back</button>';
  if(!f){
    if(!ready()||!loaded){box.innerHTML='<p class="empty" aria-busy="true">Loading the film…</p>';return}
    var q=String(s||"").replace(/-(?:19|20)\d{2}$/,"").replace(/-(?:\d{4}-)?film$/,"").replace(/-/g," ").trim();
    box.innerHTML='<div class="fp-none">'+back+'<h1>Film not found</h1><p>No film at this address is in the Gazette’s line-ups, calendars or filmographies.</p><p class="fp-go"><a class="btnl" href="#home">Home</a>'+(q?'<a class="btnl" href="#search?q='+encodeURIComponent(q)+'">Search for “'+esc(q)+"”</a>":"")+"</p></div>";
    return;
  }
  var fi=filmInfoFor({t:f.t,y:f.y,year:f.y,im:f.im,qid:f.qid,page:f.page,wp:f.page});
  var dir=f.dir.length?f.dir:fi.dir||[],dop=f.dop.length?f.dop:fi.dop||[];if(!f.dop.length)f.dop=dop;if(!f.dir.length)f.dir=dir;
  var g=(fi.g||[]).slice(0,3),o=f.o&&norm(f.o)!==norm(f.t)?f.o:"",img=safeUrl(fi.img)||safeUrl(f.img);
  var body=block("tech","Camera, lenses &amp; format",techHTML(fi))+block("aw","Festivals &amp; awards",awardsHTML(f))+block("press","In their words &amp; coverage",pressHTML(f))+block("rel","Releases",relHTML(f,fi))+block("more","From the same cinematographer",otherFilms(f));
  var open=(box.querySelectorAll("details[open]")||[]).length&&box.getAttribute("data-s")===s;
  if(open&&box.innerHTML&&NEED.drawn===body)return; // nothing new: a list the reader has opened stays open
  NEED.drawn=body;box.setAttribute("data-s",s);
  box.innerHTML='<article class="fpage">'+back+'<header class="fp-hd'+(img?"":" nopic")+'">'+(img?posterHTML({t:f.t,img:img}):"")+'<div><p class="dh-k">Film</p><h1>'+esc(f.t)+"</h1>"+(o?'<p class="orig">'+esc(o)+"</p>":"")
    +'<p class="fp-m">'+[f.y||"",g.join(", ")].filter(Boolean).map(function(v){return esc(String(v))}).join(" · ")+"</p>"
    +(dir.length||dop.length?'<dl class="fp-c">'+(dir.length?"<div><dt>Director</dt><dd>"+esc(dir.join(", "))+"</dd></div>":"")+(dop.length?"<div><dt>Director of photography</dt><dd>"+dopLinks(dop)+"</dd></div>":"")+"</dl>":"")
    +"</div></header>"+(body||(ready()?'<p class="empty">Nothing more is known about this film yet.</p>':""))
    +(ready()&&(WORDS.data||NEED.words)?"":'<p class="dp-pend" aria-busy="true">Loading more about this film…</p>')
    +'<p class="fp-src fp-end"><a href="#search?q='+encodeURIComponent('"'+f.t+'"')+'">Search the archive for “'+esc(f.t)+"” ›</a>"+(f.im?' · <a href="https://www.imdb.com/title/'+esc(f.im)+'/" target="_blank" rel="noopener noreferrer">IMDb ↗</a>':"")+"</p></article>";
}
document.addEventListener("click",function(e){
  var b=e.target.closest&&e.target.closest("[data-fpback]");if(!b)return;
  // Back to where the reader came from; a shared link opens on Trending Films
  if(history.length>1&&ui.seen>1)history.back();else location.hash="#films";
});

export { filmIndex, filmFor, filmLink, filmHref, filmTitle, honours, wordsFor, storiesFor, renderFilm };
