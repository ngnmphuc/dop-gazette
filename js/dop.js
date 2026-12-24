// dop.js: the page of a cinematographer (#dop-<name>), one page for everything known about them (24 Dec 2026):
// the season's nominations and films, awards by film, filmography with posters, their own words, books and news.
// Drawn above the list of stories by renderList (js/feed.js). ES module, loaded by index.html without a build step.
import { $, D, G, esc, dmy, filmsNamed, ft, norm, plural, safeUrl, slug, ts, tt, ui } from "./state.js";
import { PROF, awActive, dopStatLine, festNames, hintTxt, issueUrl, loadProfiles, nameKeys, wlNames, withFestAwards } from "./watchlist.js";
import { cineCats, cineWho, festLinks, festivalHref, festList, fShort, identified, mergeFestFilms, posterHTML, TBA } from "./festivals.js";
import { festFilms } from "./state.js";
import { dopBooksHTML } from "./books.js";
import { cardHTML, verdict, renderList } from "./feed.js";

var DP={k:"",films:false,awards:false};
var again=function(k){return function(){if(ui.r&&ui.r.v==="dop"&&ui.r.p===k)renderList(ui.r)}};
function bare(t){return String(t||"").replace(/\s*\((?:\d{4} )?(?:film|movie|TV series|miniseries)\)$/i,"")}
// Posters: those the profile carries (English Wikipedia article of the film), else the film files of the site
var IMG_BASE="https://upload.wikimedia.org/wikipedia/";
function posterOf(p,t,y){
  var i=p&&p.i&&p.i[t+"|"+(y||"")];
  if(i)return IMG_BASE+i;
  var L=filmsNamed(bare(t)).filter(function(f){return safeUrl(f.img)&&(!y||!(f.y||f.releaseYear)||Math.abs((f.y||f.releaseYear)-y)<=1)});
  return L.length===1?L[0].img:"";
}
function tile(p,t,y,extra){
  var u=safeUrl(posterOf(p,t,y));
  return'<li class="ftile">'+(u?'<img src="'+esc(u)+'" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">':'<span class="ft-no" aria-hidden="true">'+esc(bare(t))+"</span>")+'<b'+(u?"":' class="vh"')+">"+esc(bare(t))+'</b><span class="ft-y">'+esc(y||"Year unknown")+"</span>"+(extra||"")+"</li>";
}
/* ---------- awards ---------- */
var MAJOR=[["Academy Award",/^(?:academy awards?|oscars?)\b/i],["BAFTA",/^(?:bafta|british academy)/i],["ASC Award",/^(?:asc awards?|american society of cinematographers)/i],["Golden Frog",/camerimage/i],["BSC Award",/^(?:bsc|british society of cinematographers)/i],["César",/^c[eé]sar/i],["Goya",/^goya/i],["Cannes prize",/cannes/i],["Venice prize",/venice/i],["Berlin prize",/berlin/i],["Emmy",/emmy/i],["Critics' Choice",/^critics[’'] choice/i],["Independent Spirit",/spirit award/i],["European Film Award",/^european film award/i]];
function majors(L){return MAJOR.map(function(m){return[m[0],L.filter(function(r){return m[1].test(r[0])}).length]}).filter(function(m){return m[1]})}
function byFilm(p){
  var by={},out=[];
  [["w",p.w],["m",p.m]].forEach(function(s){(s[1]||[]).forEach(function(r){
    var k=r[1]?norm(bare(r[1])):"",g=by[k];
    if(!g){g=by[k]={t:r[1]||"",y:0,w:[],m:[]};out.push(g)}
    g[s[0]].push(r);g.y=Math.max(g.y,+r[2]||0);
  })});
  return out.sort(function(a,b){return(a.t?0:1)-(b.t?0:1)||b.w.length-a.w.length||b.y-a.y});
}
function yearOf(p,t,near){var k=norm(bare(t)),Y=(p.f||[]).filter(function(f){return norm(bare(f[0]))===k}).map(function(f){return f[1]}).filter(Boolean);return Y.sort(function(a,b){return Math.abs(a-near)-Math.abs(b-near)})[0]||null}
function awardsHTML(p){
  var G_=byFilm(p),h=p.h||[];
  if(!G_.length&&!h.length)return"";
  var lim=DP.awards?G_.length:6;
  var li=function(r,w){return'<li class="'+(w?"won":"")+'"><span class="y">'+esc(r[2]||"")+"</span><span>"+(w?'<span class="vh">Won: </span>':"")+esc(r[0])+"</span></li>"};
  return'<ul class="aw-l">'+G_.slice(0,lim).map(function(g){
    var fy=g.t?yearOf(p,g.t,g.y):null,u=g.t?safeUrl(posterOf(p,g.t,fy)):"",top=majors(g.w)[0];
    return'<li class="aw-f"><div class="aw-p">'+(u?'<img src="'+esc(u)+'" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">':'<span class="ft-no" aria-hidden="true">'+esc(g.t?bare(g.t):"★")+"</span>")+"</div><div><h3>"+esc(g.t?bare(g.t):"Not tied to one film")+(fy?' <span class="yr">'+esc(fy)+"</span>":"")+"</h3>"
      +'<p class="aw-c">'+(g.w.length?'<b class="aw-won">★ '+esc(plural(g.w.length,"win","wins"))+"</b>":"")+(g.m.length?"<span>"+esc(plural(g.m.length,"nomination","nominations"))+"</span>":"")+(top?'<span class="aw-top">'+esc(top[0])+"</span>":"")+"</p>"
      +"<details><summary>All awards</summary><ul>"+g.w.map(function(r){return li(r,1)}).join("")+g.m.map(function(r){return li(r,0)}).join("")+"</ul></details></div></li>"}).join("")+"</ul>"
    +(G_.length>lim?'<button type="button" class="more" data-dpmore="awards">Show all '+G_.length+" films</button>":"")
    +(h.length?'<div class="aw-h"><h3>Honorary</h3><ul>'+h.map(function(r){return'<li><span class="y">'+esc(r[2]||"")+"</span><span>"+esc(r[0])+"</span></li>"}).join("")+"</ul></div>":"");
}
// A prize for the camera is the cinematographer's; any other prize of the film (its actors, its director) is the film's
var CAMERA=/cinemato|photograph|camera(?! d.or)|image|frog|visual (?:style|achievement)|artistic contribution/i;
/* ---------- this season: nominations and line-ups of the films on the circuit now ---------- */
function season(k,name){
  if(!D.fest)return[];
  var keys=nameKeys(name),year=new Date().getFullYear(),by={},out=[];
  function film(f){var id=norm(bare(f.t)),o=by[id];if(!o){o=by[id]={t:f.t,img:f.img||"",dir:f.dir||[],n:[],ev:[]};out.push(o)}if(!o.img&&f.img)o.img=f.img;if(!o.dir.length&&f.dir)o.dir=f.dir;return o}
  mergeFestFilms(festFilms().filter(function(h){return(h.f.dop||[]).some(function(n){return slug(n)===k})})).forEach(function(f){var o=film(f);o.ev=f;f.ev.forEach(function(v){v.won.forEach(function(w){o.n.push({s:CAMERA.test(w)?"won":"film",a:w,e:v.e})})})});
  festList().forEach(function(e){
    if(+e.year<year)return;
    cineCats(e).forEach(function(c){c.n.forEach(function(x){
      if(!x.t||!festNames(x.who).some(function(n){return keys.indexOf(norm(n).trim())>-1}))return;
      film(identified(x,e,cineWho(x))).n.push({s:x.w?"won":c.stage==="shortlist"?"short":"nom",a:c.a,e:e});
    })});
  });
  var R={won:0,nom:1,short:2,film:3};
  out.forEach(function(o){var s={};o.n=o.n.filter(function(x){var i=x.e.id+"|"+norm(x.a);if(s[i])return false;s[i]=1;return true}).sort(function(a,b){return R[a.s]-R[b.s]||ts(b.e.start)-ts(a.e.start)})});
  return out.sort(function(a,b){return own(b).length-own(a).length||b.n.length-a.n.length});
}
var SAY={won:"★ Won",nom:"Nominated",short:"Shortlisted",film:"The film won"};
function own(f){return f.n.filter(function(x){return x.s!=="film"})}
function seasonHTML(L){
  return'<ul class="films sea">'+L.map(function(f){
    return'<li class="film">'+posterHTML(f)+'<div class="fb"><h3>'+esc(bare(f.t))+"</h3>"+'<div class="cr"><span><em>Director</em>'+(f.dir.length?esc(f.dir.join(", ")):TBA)+"</span></div>"
      +(f.n.length?'<ul class="sea-n">'+f.n.map(function(x){return'<li class="s-'+x.s+'"><b>'+SAY[x.s]+'</b> <a href="'+esc(festivalHref(x.e))+'">'+esc(fShort(x.e))+"</a> <span>"+esc(x.a)+"</span></li>"}).join("")+"</ul>":"")
      +(f.ev&&f.ev.ev?'<div class="fx lk">'+festLinks(f.ev)+"</div>":"")+"</div></li>"}).join("")+"</ul>";
}
/* ---------- the page ---------- */
function sec(id,title,html,n){return html?'<section class="dsec" id="d-'+id+'" aria-labelledby="dh-'+id+'"><h2 class="box-h hsec" id="dh-'+id+'"><span>'+title+(n?' <i class="n">'+n+"</i>":"")+"</span></h2>"+html+"</section>":""}
// base: the stories that name them, newest first
function dopPage(k,name,base){
  if(DP.k!==k)DP={k:k,films:false,awards:false};
  var w=wlNames().filter(function(x){return slug(x.name)===k})[0],wait="";
  if(name&&!PROF.data&&!PROF.err){loadProfiles(again(k));wait='<p class="dp-pend" aria-busy="true">Loading filmography and awards…</p>'}
  var p=PROF.data&&PROF.data.profiles[k]||{n:name,f:[],w:[],m:[]};
  if(D.fest&&name)p=withFestAwards(p,name);
  var S=name?season(k,name):[],now=S.reduce(function(s,f){return s+own(f).length},0);
  var books=dopBooksHTML(k,name,again(k)),bn=(/class="n">(\d+)</.exec(books)||[])[1]||"";
  var OWN={interviews:1,bts:1,masterclass:1,analysis:1};
  var words=base.filter(function(x){return x.k==="Interview"||x.m==="a"||OWN[verdict(x).topic]}).sort(function(a,b){return(safeUrl(b.i)?1:0)-(safeUrl(a.i)?1:0)||ft(b)-ft(a)}).slice(0,8);
  if(words.length<2)words=[];
  // hero: the films with a poster, the season's first
  var fan=[],seen={};
  S.map(function(f){return[f.t,f.img]}).concat(byFilm(p).filter(function(g){return g.t&&g.w.length}).map(function(g){return[g.t,posterOf(p,g.t,yearOf(p,g.t,g.y))]}),p.f.map(function(f){return[f[0],posterOf(p,f[0],f[1])]})).forEach(function(f){var i=norm(bare(f[0]));if(fan.length<4&&safeUrl(f[1])&&!seen[i]){seen[i]=1;fan.push(f[1])}});
  var last=S.filter(function(f){return own(f).length})[0],first=last&&own(last)[0],M=majors(p.w);
  var stats=[[p.f.length,"film","films","d-films"],[p.w.length,"win","wins","d-awards"],[p.m.length,"nomination","nominations","d-awards"],[+bn||0,"book","books","d-books"],[base.length,"story","stories","d-news"]].filter(function(s){return s[0]});
  var ig=w&&/^Instagram @([A-Za-z0-9._]+)$/.exec(w.note||"");
  var tabs=[["d-now","This season",S.length],["d-awards","Awards",p.w.length+p.m.length+(p.h||[]).length],["d-films","Filmography",p.f.length],["d-words","In their words",words.length],["d-books","Books",+bn||0],["d-news","News",base.length]].filter(function(t){return t[2]});
  var lim=DP.films?p.f.length:18;
  return'<div class="dhero'+(fan.length?"":" nofan")+'"><div class="dh-t"><p class="dh-k">'+(w?"Cinematographer":"Film-maker")+(ig?' · <a href="https://www.instagram.com/'+esc(ig[1])+'/" target="_blank" rel="noopener noreferrer">Instagram</a>':"")+'</p><p class="dh-n" aria-hidden="true">'+esc(name||"Cinematographer")+"</p>"
    +(first?'<p class="dh-now"><b>'+SAY[first.s]+"</b> "+esc(fShort(first.e))+" · <i>"+esc(bare(last.t))+"</i>"+(now>1?" and "+esc(plural(now-1,"more this season","more this season")):"")+"</p>":p.f[0]?'<p class="dh-now"><b>Latest film</b> <i>'+esc(bare(p.f[0][0]))+"</i>"+(p.f[0][1]?" ("+esc(p.f[0][1])+")":"")+"</p>":"")
    +(stats.length?'<ul class="dh-s">'+stats.map(function(s){return'<li><button type="button" data-dpgo="'+s[3]+'"><b>'+s[0]+"</b><span>"+esc(s[0]===1?s[1]:s[2])+"</span></button></li>"}).join("")+"</ul>":"")
    +(M.length?'<ul class="dh-m" aria-label="Major prizes won">'+M.slice(0,6).map(function(m){return"<li>★ "+esc(m[0])+(m[1]>1?" ×"+m[1]:"")+"</li>"}).join("")+"</ul>":"")
    +"</div>"+(fan.length?'<div class="dh-f n'+fan.length+'" aria-hidden="true">'+fan.map(function(u){return'<img src="'+esc(safeUrl(u))+'" alt="" decoding="async" referrerpolicy="no-referrer">'}).join("")+"</div>":"")+"</div>"
    +(tabs.length>1?'<nav class="dnav" aria-label="On this page">'+tabs.map(function(t){return'<button type="button" data-dpgo="'+t[0]+'">'+esc(t[1])+"</button>"}).join("")+"</nav>":"")
    +wait+(PROF.err&&!PROF.data?'<p class="dp-pend">Filmography and awards could not be loaded. <button type="button" class="linkbtn" data-dpretry="1">Retry</button></p>':"")
    +sec("now","This season",S.length?seasonHTML(S):"")
    +sec("awards","Awards",awardsHTML(p))
    +sec("films","Filmography",p.f.length?'<ul class="fgrid">'+p.f.slice(0,lim).map(function(f){return tile(p,f[0],f[1])}).join("")+"</ul>"+(p.f.length>lim?'<button type="button" class="more" data-dpmore="films">Show all '+p.f.length+" films</button>":""):"",p.f.length)
    +sec("words","In their own words",words.length?'<div class="tgrid">'+words.slice(0,4).map(cardHTML).join("")+"</div>":"")
    +(books?'<div id="d-books">'+books+"</div>":"")
    +'<h2 class="box-h hsec" id="d-news"><span>News'+(base.length?' <i class="n">'+base.length+"</i>":"")+"</span></h2>"
    +(G.admin&&name?'<p class="sm">'+(w?'<a href="'+esc(issueUrl("remove",w.name))+'" target="_blank" rel="noopener noreferrer">Remove from watchlist</a>'+(w.hints&&w.hints.length?" · other spellings: "+esc(hintTxt(w)):""):'<a href="'+esc(issueUrl("add",name))+'" target="_blank" rel="noopener noreferrer">+ Add to watchlist</a>')+"</p>":"")
    +(base.length?"":'<div class="dop-st">'+dopStatLine(k)+"</div>");
}
function dopClick(e){
  var t=e.target;if(!t||!t.closest)return;
  var b=t.closest("[data-dpgo],[data-dpmore],[data-dpretry]");
  if(b){
    var go=b.getAttribute("data-dpgo"),more=b.getAttribute("data-dpmore");
    if(go){var el=$(go);if(el){el.scrollIntoView({behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"auto":"smooth",block:"start"});el.setAttribute("tabindex","-1");el.focus({preventScroll:true})}return}
    if(more){var n=document.querySelectorAll(more==="films"?".fgrid>li":".aw-l>li").length;DP[more]=true;renderList(ui.r);var f=document.querySelectorAll(more==="films"?".fgrid>li":".aw-l>li")[n];if(f){f.setAttribute("tabindex","-1");f.focus({preventScroll:true})}return}
    PROF.err=false;loadProfiles(again(DP.k));renderList(ui.r);return;
  }
  // A Watchlist row opens the page of its cinematographer (its links keep their own target)
  var r=!t.closest("a,button,input,select,summary")&&t.closest("#watchBody tr[data-dop]");
  if(r)location.hash="#dop-"+r.getAttribute("data-dop");
}
export { dopPage, dopClick, season };
