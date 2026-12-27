// Techniques (25 Dec 2026): how the pictures of the season's films, and of older films by the cinematographers of the
// Watchlist, were made. data/techniques.json holds the entries, each written here and checked against the sources it
// links; what is trending or nominated comes from the site's own data, so the order follows the season by itself.
// "In the press" finds new stories, videos and podcasts that name a technique, without anyone adding them.
import { $, D, ago, esc, feedAll, filmAll, filmMetadataFor, ft, getJSON, isSynd, loadErrHTML, norm, plural, safeUrl, slug, tt, tx, ui } from "./state.js";
import { isTv, rowHTML } from "./feed.js";
import { isDeath } from "./cinegate.js";
import { mediaSwitch, posterHTML, trailerUrl, trendingFilms } from "./festivals.js";
import { contendersOf } from "./home.js";
import { contendersTV, recordOf, trendingTV, tvRecord } from "./tv.js";
import { WORDS, loadWords } from "./dop.js";
import { famsOf, isNoise } from "./techcore.js";

var TQ={data:null,auto:[],kw:{},err:false,busy:false,view:"now",q:"",dop:"",n:24};
function load(){
  if(TQ.data||TQ.busy)return;TQ.busy=true;TQ.err=false;
  getJSON("feed/search/keywords.json").then(function(v){TQ.kw=(v&&typeof v.techniques==="object"&&v.techniques)?v.techniques:{}},function(){TQ.kw={}});
  // The cinematographers' own words on films without a card yet, found by the site itself (scripts/techniques-auto.mjs)
  getJSON("techniques-auto.json").then(function(v){TQ.auto=(v&&v.films||[]).filter(function(f){return f.k&&f.k.length>1&&f.dop})},function(){TQ.auto=[]}).then(function(){if(TQ.data&&ui.r&&ui.r.v==="techniques")renderTechniques()});
  getJSON("techniques.json").then(function(v){if(!v||!Array.isArray(v.films))throw new Error("bad");TQ.data=v.films;TQ.busy=false},function(){TQ.err=true;TQ.busy=false}).then(function(){if(ui.r&&ui.r.v==="techniques")renderTechniques()},function(){TQ.err=true});
}
// The film year on now: the calendar year, and until the Oscars of spring the year before
function inSeason(f){var d=new Date(),y=d.getFullYear();return f.y===y||(d.getMonth()<4&&f.y===y-1)}
function films(list){
  var tv=ui.r.p==="tv";
  var noms={},hot={};
  if(D.fest){
    [new Date().getFullYear(),new Date().getFullYear()-1].forEach(function(y){contendersOf(y).forEach(function(c){var k=norm(c.t);if(!noms[k])noms[k]=c})});
    trendingFilms().forEach(function(t,i){hot[norm(t.t)]=i+1});
  }
  // A series is ranked by its own nominations and its own trending list
  var tn={},th={};
  if(D.tv){contendersTV().forEach(function(o){tn[norm(o.s.t)]=o.a.cam});trendingTV().forEach(function(o,i){th[norm(o.s.t)]=i+1})}
  return list.filter(function(f){return!!f.tv===tv}).map(function(f){
    if(f.tv){var q=norm(f.t);return{f:f,img:f.img||(tvRecord(f.t)||{}).img||"",n:tn[q]||0,hot:th[q]||0,now:inSeason(f)}}
    var m=filmMetadataFor({t:f.t,page:f.page,y:f.y})||filmMetadataFor({t:f.t})||{},k=norm(f.t),c=noms[k];
    return{f:f,img:f.img||safeUrl(m.img)||(c&&c.img)||"",n:c?c.n:0,hot:hot[k]||0,now:inSeason(f)};
  }).sort(function(a,b){return a.now&&b.now?(b.n-a.n)||((a.hot||999)-(b.hot||999))||a.f.t.localeCompare(b.f.t):b.f.y-a.f.y||a.f.t.localeCompare(b.f.t)||(b.f.sn||0)-(a.f.sn||0)});
}
function hit(o,k){
  if(TQ.dop&&o.f.dop!==TQ.dop)return false;
  var kw=Array.isArray(k.searchKeywords)?k.searchKeywords:Array.isArray(k.kw)?k.kw:[];
  return!TQ.q||norm([o.f.t,o.f.y,o.f.tv||"",o.f.dop,k.n||"",k.x,k.tp.join(" "),kw.join(" ")].join(" ")).indexOf(norm(TQ.q))>-1;
}
function filmHTML(o){
  var f=o.f,K=f.k.filter(function(k){return hit(o,k)});if(!K.length)return"";
  var tr=trailerOf(f,o.img);
  return'<article class="tq"><div class="tq-h">'+posterHTML({t:f.t,img:o.img},tr)+'<div><h3><a class="film-tr" href="'+esc(tr)+'" target="_blank" rel="noopener noreferrer" title="Watch trailer on YouTube">'+esc(f.t)+'</a> <i>'+(f.y||"")+(f.tv&&f.tv!=="Series"?' <span class="tv-tag">'+esc(f.tv)+"</span>":"")+'</i></h3><p class="tq-d"><a href="#dop-'+esc(slug(f.dop))+'">'+esc(f.dop)+"</a></p>"
    +(o.n||o.hot?'<p class="tq-b">'+(o.n?"<span>"+esc(plural(o.n,"cinematography nomination","cinematography nominations"))+"</span>":"")+(o.hot?'<a href="#films'+(f.tv?"-tv":"")+'">Trending</a>':"")+"</p>":"")+'</div></div><ul class="tq-l">'
    +K.map(function(k){return'<li>'+(k.n?"<h4>"+esc(k.n)+"</h4><p>"+esc(k.x)+"</p>":'<blockquote class="tq-q">“'+esc(k.x)+"”"+(k.sn?' <span class="tq-f">Season '+k.sn+"</span>":"")+"</blockquote>")+'<p class="tq-s"><span class="tq-f">'+esc(k.tp.join(", "))+'</span> Source: '+k.src.filter(function(s){return safeUrl(s[1])}).map(function(s){return'<a href="'+esc(safeUrl(s[1]))+'" target="_blank" rel="noopener noreferrer">'+esc(s[0])+" ↗</a>"}).join(", ")+"</p></li>"}).join("")+"</ul>"+moreHTML(o)+"</article>";
}
function trailerOf(f,img){
  if(!f.tv)return trailerUrl({t:f.t,y:f.y,img:img},f.t,f.y);
  var r=tvRecord(f.t);if(r&&f.sn){var s=(r.tvs.seasons||[]).filter(function(x){return x.n===f.sn})[0];if(s)r=recordOf(r.tvs,s)}
  return trailerUrl(r||{tvs:{},t:f.t,sn:f.sn||0},f.t,f.y);
}
// Videos, interviews and features on this film: those checked with the entry, then what the gather has found since
function moreHTML(o){
  var f=o.f,seen={},t=" "+norm(f.t)+" ",dop=norm(f.dop),L=[];
  function add(k,title,src,u,p){var a=norm(title);u=safeUrl(u);if(!u||seen[u]||seen[a])return;seen[u]=seen[a]=1;L.push('<li><b>'+esc(k)+'</b> <a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(title)+' ↗</a> <span>'+esc([src,p].filter(Boolean).join(", "))+"</span></li>")}
  (f.more||[]).forEach(function(x){add(x.k,x.t,x.s,x.u,String(x.p||"").slice(0,4))});
  (TQ.found||[]).forEach(function(x){
    if(L.length>=8)return;
    var h=" "+norm(tt(x))+" ",byDop=(x.n||[]).some(function(n){return norm(n)===dop})||h.indexOf(dop)>-1;
    if(h.indexOf(t)<0||!(byDop||f.t.length>9&&famsOf(tt(x)).length))return;
    add(x.m==="v"?"Video":x.m==="a"?"Podcast":x.k==="Interview"?"Interview":"Story",tt(x),x.s,x.u,ago(ft(x)));
  });
  return L.length?'<div class="tq-w"><h4>Watch, Listen and Read</h4><ul>'+L.join("")+"</ul></div>":"";
}
// Stories that name a technique and a cinematographer or a film of these pages; product news is left out
function press(){
  var names=TQ.data.map(function(f){return f.t}).concat(D.fest?trendingFilms().slice(0,40).map(function(f){return f.t}):[]).filter(function(t){return t.length>4}).map(norm),seen={};
  return feedAll().concat(filmAll()).filter(function(x){
    var t=tt(x);if(seen[x.id]||isSynd(x)||isDeath(x)||isNoise(t))return false;
    if(!famsOf(t).length||isTv(x)!==(ui.r.p==="tv"))return false;
    var h=" "+norm(t+" "+String(tx(x)||"").slice(0,200))+" ";
    if(!(x.n&&x.n.length)&&!names.some(function(n){return h.indexOf(" "+n+" ")>-1}))return false;
    seen[x.id]=1;return true;
  }).sort(function(a,b){return ft(b)-ft(a)});
}
// The same in the older videos and podcasts found for the Watchlist
function older(now){
  var P=WORDS.data||{},seen={},L=[];now.forEach(function(x){seen[x.u]=seen[norm(tt(x))]=1});
  Object.keys(P).forEach(function(k){(P[k].w||[]).forEach(function(x){
    var t=norm(x.t);if(!famsOf(x.t).length||isNoise(x.t)||seen[x.u]||seen[t]||!safeUrl(x.u)||/shorts\//.test(x.u))return;seen[x.u]=seen[t]=1;L.push({x:x,dop:k});
  })});
  return L.sort(function(a,b){return String(b.x.p||b.x.d||"").localeCompare(String(a.x.p||a.x.d||""))});
}
function nameOf(k){var p=WORDS.data&&WORDS.data[k];return p&&p.n||k.replace(/-/g," ").replace(/(^|\s)\S/g,function(c){return c.toUpperCase()})}
function renderTechniques(){
  var box=$("tqBox");
  if(!TQ.data){$("tqMedia").innerHTML=mediaSwitch("techniques",ui.r.p==="tv");load();if(TQ.err)box.innerHTML=loadErrHTML?loadErrHTML("The techniques"):'<p class="empty">Could not load the techniques.</p>';else box.innerHTML='<p class="empty">Loading…</p>';return}
  $("tqMedia").innerHTML=mediaSwitch("techniques",ui.r.p==="tv");
  var A=films(TQ.data),now=A.filter(function(o){return o.now}),old=A.filter(function(o){return!o.now}),P=press(),X=films(TQ.auto),xn=X.filter(function(o){return o.now}),xo=X.filter(function(o){return!o.now});
  $("tqViews").innerHTML=[["now","This Season",now.length+xn.length],["old","Archive",old.length+xo.length],["press","In the Press",P.length]].map(function(v){return'<button type="button" data-tqv="'+v[0]+'" aria-pressed="'+(TQ.view===v[0])+'">'+v[1]+' <span class="n">'+v[2]+"</span></button>"}).join("");
  var cur=TQ.view==="old"?old:now,own=TQ.view==="old"?xo:xn,dops={};
  $("tqTools").hidden=TQ.view==="press";
  if(TQ.view==="press"){
    loadWords(function(){if(ui.r.v==="techniques"&&TQ.view==="press")renderTechniques()});
    var L=P,M=older(P);
    $("tqSub").textContent=plural(L.length,"story","stories");
    box.innerHTML='<h2 class="dayh">Newest</h2>'+(L.length?'<div class="tq-p">'+L.slice(0,TQ.n).map(function(x){return rowHTML(x)}).join("")+"</div>":'<p class="empty">No recent story names a technique.</p>')+(L.length>TQ.n?'<button type="button" class="more-btn" data-tqmore="1">Show more ('+(L.length-TQ.n)+")</button>":"")
      +(M.length?'<h2 class="dayh">From the archive</h2><ul class="tq-o">'+M.slice(0,40).map(function(o){return'<li><a href="'+esc(safeUrl(o.x.u))+'" target="_blank" rel="noopener noreferrer">'+esc(o.x.t)+' ↗</a><span class="tq-m">'+esc([o.x.k,o.x.s].filter(Boolean).join(" · "))+' · <a href="#dop-'+esc(o.dop)+'">'+esc(nameOf(o.dop))+"</a></span></li>"}).join("")+"</ul>":"");
    return;
  }
  cur.concat(own).forEach(function(o){dops[o.f.dop]=1});
  if(TQ.dop&&!dops[TQ.dop])TQ.dop="";
  TQ.found=feedAll().concat(filmAll()).filter(function(x){return!isSynd(x)&&!isDeath(x)&&!isNoise(tt(x))}).sort(function(a,b){return ft(b)-ft(a)});
  $("tqDop").innerHTML='<option value="">All cinematographers</option>'+Object.keys(dops).sort(function(a,b){return a.localeCompare(b)}).map(function(n){return'<option value="'+esc(n)+'"'+(n===TQ.dop?" selected":"")+">"+esc(n)+"</option>"}).join("");
  var H=cur.map(filmHTML).filter(Boolean),O=own.map(filmHTML).filter(Boolean);
  $("tqSub").textContent=plural(H.length+O.length,"title");
  box.innerHTML=H.length||O.length?H.join("")+(O.length?'<h2 class="dayh">In the cinematographer’s words</h2>'+O.slice(0,TQ.n).join("")+(O.length>TQ.n?'<button type="button" class="more-btn" data-tqmore="1">Show more ('+(O.length-TQ.n)+")</button>":""):""):'<p class="empty">No technique matches.</p>';
}
function techClick(e){
  var b=e.target.closest("button");if(!b)return;
  if(b.hasAttribute("data-tqv")){TQ.view=b.getAttribute("data-tqv");TQ.n=24}
  else if(b.hasAttribute("data-tqmore"))TQ.n+=24;
  else return;
  renderTechniques();
  var t=b.hasAttribute("data-tqv")&&$("tqViews").querySelector('[data-tqv="'+TQ.view+'"]');if(t)t.focus({preventScroll:true});
}
function techInit(){
  $("v-techniques").addEventListener("click",techClick);
  $("tqQ").addEventListener("input",function(){TQ.q=this.value.trim();renderTechniques()});
  $("tqDop").addEventListener("change",function(){TQ.dop=this.value;renderTechniques()});
}

export { renderTechniques, techInit };
