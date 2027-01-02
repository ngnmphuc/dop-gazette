// dop.js: the page of a cinematographer (#dop-<name>), one page for everything known about them (24 Dec 2026):
// the season's nominations and films, awards by film, filmography, their own words, books and news.
// Drawn above the list of stories by renderList (js/feed.js). ES module, loaded by index.html without a build step.
import { $, D, G, esc, filmsNamed, getJSON, ft, norm, plural, safeUrl, slug, ts, tt, ui } from "./state.js?v=b1373db";
import { PROF, awActive, dopStatLine, festNames, hintTxt, issueUrl, loadProfiles, nameKeys, wlNames, withFestAwards } from "./watchlist.js?v=b1373db";
import { celebrityShoot, excludedPromo, podcastNamesake } from "./cinegate.js?v=b1373db";
import { studioRow, cineCats, cineWho, festLinks, festivalHref, festList, fShort, identified, mergeFestFilms, posterHTML, TBA, trailerUrl } from "./festivals.js?v=b1373db";
import { festFilms } from "./state.js?v=b1373db";
import { dopBooksHTML } from "./books.js?v=b1373db";
import { dopScreenplaysHTML } from "./screenplays.js?v=b1373db";
import { cardHTML, verdict, renderList } from "./feed.js?v=b1373db";
import { bareTitle, groupByFilm } from "./wordfilm.js?v=b1373db";
import { frequentDirectors } from "./directors.js?v=b1373db";
import { arItem, arPlay, canPlay } from "./media.js?v=b1373db";
import { appleEmbed } from "./reader.js?v=b1373db";
import { getActiveAwardsSeasonYear } from "./trendingfilmcore.js?v=b1373db";

var DP={k:"",films:false,awards:false,words:false};
var bare=bareTitle;
var again=function(k){return function(){if(ui.r&&ui.r.v==="dop"&&ui.r.p===k)renderList(ui.r)}};
// Posters: those the profile carries (English Wikipedia article of the film), else the film files of the site
var IMG_BASE="https://upload.wikimedia.org/wikipedia/";
function posterOf(p,t,y){
  var i=p&&p.i&&p.i[t+"|"+(y||"")];
  if(i)return IMG_BASE+i;
  var L=filmsNamed(bare(t)).filter(function(f){return safeUrl(f.img)&&(!y||!(f.y||f.releaseYear)||Math.abs((f.y||f.releaseYear)-y)<=1)});
  return L.length===1?L[0].img:"";
}
/* ---------- in their own words: what they said over the years ----------
   data/dop-words.json (scripts/fetch-dop-words.mjs): interviews, podcasts, videos and pieces on how they work, of any
   year. Read here and in the archive of Videos and Podcasts; never on Home or in the news lists. */
var WORDS={data:null,busy:false,wait:[]};
function loadWords(done){
  if(WORDS.data)return;
  if(done)WORDS.wait.push(done);if(WORDS.busy)return;WORDS.busy=true;
  getJSON("dop-words.json").catch(function(){return null}).then(function(v){WORDS.data=v&&v.people||{};Object.values(WORDS.data).forEach(function(p){if(Array.isArray(p.w))p.w=p.w.filter(function(x){return !excludedPromo(x.t)&&!podcastNamesake(x)&&!celebrityShoot(x.t)})});WORDS.busy=false;var w=WORDS.wait;WORDS.wait=[];w.forEach(function(f){try{f()}catch(e){}})});
}
function key(t){return norm(t).replace(/[^\p{L}\p{N}]+/gu," ").trim()}
function archive(k,base){
  var L=WORDS.data&&WORDS.data[k]&&WORDS.data[k].w||[],seen=new Set();
  base.forEach(function(x){seen.add(key(tt(x)));seen.add(x.u)});
  return L.filter(function(x){return safeUrl(x.u)&&!seen.has(key(x.t))&&!seen.has(x.u)});
}
// A video opens in the player of Videos, a podcast plays as in Podcasts (the player bar, or Apple's under the row); an
// article opens at its publisher
function wordsItem(x){
  var m=arItem(x.u),pod=m&&m.k==="Podcast",T=esc(x.t),btn=function(a){return'<button type="button" class="vtitle-btn" '+a+'="'+esc(m.id)+'" aria-pressed="false">'+T+"</button>"};
  var head=m&&m.k==="Video"?'<a href="#videos-'+esc(m.id)+'">'+T+"</a>":pod&&canPlay(m)?btn("data-wpod"):pod&&appleEmbed(m.u)?btn("data-arplay"):'<a href="'+esc(safeUrl(x.u))+'" target="_blank" rel="noopener noreferrer">'+T+"</a>";
  return'<li'+(m?' data-ar="'+esc(m.id)+'"':"")+'><span class="y">'+esc(String(x.p||"").slice(0,4)||"–")+"</span><div>"+head+"<span>"+esc([x.k,x.s].filter(Boolean).join(" · "))+"</span></div></li>"}
// The archive is read film by film, the newest film first; talks about the craft in general come last
function wordsHTML(recent,old,films,name){
  var G_=groupByFilm(old,films,name),lim=DP.words?G_.length:4,CUT=6;
  var li=wordsItem;
  var ul=function(L){return'<ul class="dwords">'+L.map(li).join("")+"</ul>"};
  // The general talks are never hidden behind the films
  var show=G_.filter(function(g,i){return i<lim||!g.t});
  return(recent.length?'<div class="tgrid">'+recent.map(cardHTML).join("")+"</div>":"")
    +show.map(function(g){return'<section class="dw-f"><h3>'+(g.t?"<i>"+esc(g.t)+"</i>"+(g.y?' <span class="yr">'+g.y+"</span>":""):G_.length>1?"On the craft and other films":"From the archive")+' <span class="dw-n">'+g.w.length+"</span></h3>"
      +ul(g.w.slice(0,CUT))+(g.w.length>CUT?'<details class="dw-m"><summary>'+(g.w.length-CUT)+" more</summary>"+ul(g.w.slice(CUT))+"</details>":"")+"</section>"}).join("")
    +(G_.length>show.length?'<button type="button" class="more" data-dpmore="words">Show all '+G_.filter(function(g){return g.t}).length+" films</button>":"");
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
    var fy=g.t?yearOf(p,g.t,g.y):null,top=majors(g.w)[0];
    return'<li class="aw-f"><h3>'+(g.t?esc(bare(g.t)):"Not tied to one film")+(fy?' <span class="yr">'+esc(fy)+"</span>":"")+"</h3>"
      +'<p class="aw-c">'+(g.w.length?'<b class="aw-won">★ '+esc(plural(g.w.length,"win","wins"))+"</b>":"")+(g.m.length?"<span>"+esc(plural(g.m.length,"nomination","nominations"))+"</span>":"")+(top?'<span class="aw-top">'+esc(top[0])+"</span>":"")+"</p>"
      +"<details><summary>All awards</summary><ul>"+g.w.map(function(r){return li(r,1)}).join("")+g.m.map(function(r){return li(r,0)}).join("")+"</ul></details></li>"}).join("")+"</ul>"
    +(G_.length>lim?'<button type="button" class="more" data-dpmore="awards">Show all '+G_.length+" films</button>":"")
    +(h.length?'<div class="aw-h"><h3>Honorary</h3><ul>'+h.map(function(r){return'<li><span class="y">'+esc(r[2]||"")+"</span><span>"+esc(r[0])+"</span></li>"}).join("")+"</ul></div>":"");
}
// A prize for the camera is the cinematographer's; any other prize of the film (its actors, its director) is the film's
var CAMERA=/cinemato|photograph|camera(?! d.or)|image|frog|visual (?:style|achievement)|artistic contribution/i;
/* ---------- this season: nominations and line-ups of the films on the circuit now ---------- */
function season(k,name){
  if(!D.fest)return[];
  var keys=nameKeys(name),seasonInfo=getActiveAwardsSeasonYear(new Date()),minYear=Math.min.apply(null,seasonInfo.activeFilmYears),by={},out=[];
  function film(f){var id=norm(bare(f.t)),o=by[id];if(!o){o=by[id]={t:f.t,img:f.img||"",dir:f.dir||[],n:[],ev:[]};out.push(o)}if(!o.img&&f.img)o.img=f.img;if(!o.dir.length&&f.dir)o.dir=f.dir;return o}
  mergeFestFilms(festFilms().filter(function(h){return(h.f.dop||[]).some(function(n){return slug(n)===k})})).forEach(function(f){var o=film(f);o.ev=f;f.ev.forEach(function(v){v.won.forEach(function(w){o.n.push({s:CAMERA.test(w)?"won":"film",a:w,e:v.e})})})});
  festList().forEach(function(e){
    if(+e.year<minYear)return;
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
    var tr=trailerUrl(f,bare(f.t),f.y||f.releaseYear);
    return'<li class="film">'+posterHTML(f,tr)+'<div class="fb"><h3><a class="film-tr" href="'+esc(tr)+'" target="_blank" rel="noopener noreferrer" title="Watch trailer on YouTube">'+esc(bare(f.t))+"</a></h3>"+'<div class="cr"><span><em>Director</em>'+(f.dir.length?esc(f.dir.join(", ")):TBA)+"</span></div>"
      +studioRow(f.ev&&f.ev.t?f.ev:f)
      +(f.n.length?'<ul class="sea-n">'+f.n.map(function(x){return'<li class="s-'+x.s+'"><b>'+SAY[x.s]+'</b> <a href="'+esc(festivalHref(x.e))+'">'+esc(fShort(x.e))+"</a> <span>"+esc(x.a)+"</span></li>"}).join("")+"</ul>":"")
      +(f.ev&&f.ev.ev?'<div class="fx lk">'+festLinks(f.ev)+"</div>":"")+"</div></li>"}).join("")+"</ul>";
}
/* ---------- the directors they came back to ----------
   Counted here from the filmography: the director of each film as the profile gives it. */
function directorsOf(p){return frequentDirectors(p.f,function(t,y){return p.d&&p.d[t+"|"+(y||"")]||[]})}
function directorsHTML(p){
  var L=directorsOf(p);if(!L.length)return"";
  var li=function(g){return'<li><p class="fd-h"><b>'+esc(g.n)+"</b> <span>"+esc(plural(g.count,"film","films"))+'</span></p><p class="fd-f">'+g.films.map(function(f){return"<i>"+esc(bare(f.t))+"</i>"+(f.y?' <span class="yr">'+f.y+"</span>":"")}).join('<span class="sepd"> · </span>')+"</p></li>"};
  return'<ul class="fdirs">'+L.slice(0,8).map(li).join("")+"</ul>"+(L.length>8?'<details class="dw-m"><summary>'+(L.length-8)+' more directors</summary><ul class="fdirs">'+L.slice(8).map(li).join("")+"</ul></details>":"");
}
/* ---------- the page ---------- */
function sec(id,title,html,n){return html?'<section class="dsec" id="d-'+id+'" aria-labelledby="dh-'+id+'"><h2 class="box-h hsec" id="dh-'+id+'"><span>'+title+(n?' <i class="n">'+n+"</i>":"")+"</span></h2>"+html+"</section>":""}
// base: the stories that name them, newest first
function dopPage(k,name,base){
  if(DP.k!==k)DP={k:k,films:false,awards:false,words:false};
  var w=wlNames().filter(function(x){return slug(x.name)===k})[0],wait="";
  if(name&&!PROF.data&&!PROF.err){loadProfiles(again(k));wait='<p class="dp-pend" aria-busy="true">Loading filmography and awards…</p>'}
  var p=PROF.data&&PROF.data.profiles[k]||{n:name,f:[],w:[],m:[]};
  if(D.fest&&name)p=withFestAwards(p,name);
  var S=name?season(k,name):[],now=S.reduce(function(s,f){return s+own(f).length},0);
  var books=dopBooksHTML(k,name,again(k)),bn=(/class="n">(\d+)</.exec(books)||[])[1]||"";
  var OWN={interviews:1,bts:1,masterclass:1,analysis:1};
  var words=base.filter(function(x){return x.k==="Interview"||x.m==="a"||OWN[verdict(x).topic]}).sort(function(a,b){return(safeUrl(b.i)?1:0)-(safeUrl(a.i)?1:0)||ft(b)-ft(a)}).slice(0,3).sort(function(a,b){return ft(b)-ft(a)});
  if(name)loadWords(again(k));
  var old=archive(k,base),said=words.length+old.length;
  // hero: the films with a poster, the season's first
  var fan=[],seen={};
  S.map(function(f){return[f.t,f.img]}).concat(byFilm(p).filter(function(g){return g.t&&g.w.length}).map(function(g){return[g.t,posterOf(p,g.t,yearOf(p,g.t,g.y))]}),p.f.map(function(f){return[f[0],posterOf(p,f[0],f[1])]})).forEach(function(f){var i=norm(bare(f[0]));if(fan.length<4&&safeUrl(f[1])&&!seen[i]){seen[i]=1;fan.push(f[1])}});
  var last=S.filter(function(f){return own(f).length})[0],first=last&&own(last)[0],M=majors(p.w);
  var stats=[[p.f.length,"film","films","d-films"],[p.w.length,"win","wins","d-awards"],[p.m.length,"nomination","nominations","d-awards"],[+bn||0,"book","books","d-books"],[base.length,"story","stories","d-news"]].filter(function(s){return s[0]});
  var ig=w&&/^Instagram @([A-Za-z0-9._]+)$/.exec(w.note||"");
  var tabs=[["d-now","This season",S.length],["d-awards","Awards",p.w.length+p.m.length+(p.h||[]).length],["d-films","Filmography",p.f.length],["d-directors","Directors",directorsOf(p).length],["d-words","In their words",said],["d-books","Books",+bn||0],["d-news","News",base.length]].filter(function(t){return t[2]});
  var lim=DP.films?p.f.length:36;
  return'<div class="dhero'+(fan.length?"":" nofan")+'"><div class="dh-t"><p class="dh-k">'+(w?"Cinematographer":"Film-maker")+(ig?' · <a href="https://www.instagram.com/'+esc(ig[1])+'/" target="_blank" rel="noopener noreferrer">Instagram</a>':"")+'</p><p class="dh-n" aria-hidden="true">'+esc(name||"Cinematographer")+"</p>"
    +(first?'<p class="dh-now"><b>'+SAY[first.s]+"</b> "+esc(fShort(first.e))+" · <i>"+esc(bare(last.t))+"</i>"+(now>1?" and "+esc(plural(now-1,"more this season","more this season")):"")+"</p>":p.f[0]?'<p class="dh-now"><b>Latest film</b> <i>'+esc(bare(p.f[0][0]))+"</i>"+(p.f[0][1]?" ("+esc(p.f[0][1])+")":"")+"</p>":"")
    +(stats.length?'<ul class="dh-s">'+stats.map(function(s){return'<li><button type="button" data-dpgo="'+s[3]+'"><b>'+s[0]+"</b><span>"+esc(s[0]===1?s[1]:s[2])+"</span></button></li>"}).join("")+"</ul>":"")
    +(M.length?'<ul class="dh-m" aria-label="Major prizes won">'+M.slice(0,6).map(function(m){return"<li>★ "+esc(m[0])+(m[1]>1?" ×"+m[1]:"")+"</li>"}).join("")+"</ul>":"")
    +"</div>"+(fan.length?'<div class="dh-f n'+fan.length+'" aria-hidden="true">'+fan.map(function(u){return'<img src="'+esc(safeUrl(u))+'" alt="" decoding="async" referrerpolicy="no-referrer">'}).join("")+"</div>":"")+"</div>"
    +(tabs.length>1?'<nav class="dnav" aria-label="On this page">'+tabs.map(function(t){return'<button type="button" data-dpgo="'+t[0]+'">'+esc(t[1])+"</button>"}).join("")+"</nav>":"")
    +wait+(PROF.err&&!PROF.data?'<p class="dp-pend">Filmography and awards could not be loaded. <button type="button" class="linkbtn" data-dpretry="1">Retry</button></p>':"")
    +sec("now","This season",S.length?seasonHTML(S):"")
    +sec("awards","Awards",awardsHTML(p))
    +sec("films","Filmography",p.f.length?'<ul class="fnames">'+p.f.slice(0,lim).map(function(f){return'<li><span class="y">'+esc(f[1]||"–")+"</span><span>"+esc(bare(f[0]))+studioRow({t:bare(f[0]),y:f[1]},true)+"</span></li>"}).join("")+"</ul>"+(p.f.length>lim?'<button type="button" class="more" data-dpmore="films">Show all '+p.f.length+" films</button>":""):"",p.f.length)
    +sec("directors","Frequent directors",directorsHTML(p))
    +sec("words","In their own words",said?wordsHTML(words,old,p.f.concat(S.map(function(f){return[f.t,new Date().getFullYear()]}).filter(function(f){return!p.f.some(function(g){return norm(bare(g[0]))===norm(bare(f[0]))})})),name):"",said)
    +(books?'<div id="d-books">'+books+"</div>":"")
    +dopScreenplaysHTML(k,name,again(k))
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
    if(more){var q={films:".fnames>li",awards:".aw-l>li",words:".dw-f"}[more],n=document.querySelectorAll(q).length;DP[more]=true;renderList(ui.r);var f=document.querySelectorAll(q)[n];if(f){f.setAttribute("tabindex","-1");f.focus({preventScroll:true})}return}
    PROF.err=false;loadProfiles(again(DP.k));renderList(ui.r);return;
  }
  var ap=t.closest("[data-arplay]");if(ap){arPlay(ap.getAttribute("data-arplay"));return}
  // A Watchlist row opens the page of its cinematographer (its links keep their own target)
  var r=!t.closest("a,button,input,select,summary")&&t.closest("#watchBody tr[data-dop]");
  if(r)location.hash="#dop-"+r.getAttribute("data-dop");
}
export { WORDS, loadWords, wordsItem, dopPage, dopClick, season };
