// Techniques (25 Dec 2026): how the pictures of the season's films, and of older films by the cinematographers of the
// Watchlist, were made. data/techniques.json holds the entries, each written here and checked against the sources it
// links; what is trending or nominated comes from the site's own data, so the order follows the season by itself.
// "In the press" finds new stories, videos and podcasts that name a technique, without anyone adding them.
import { $, D, ago, esc, feedAll, filmAll, filmMetadataFor, ft, getJSON, isSynd, loadErrHTML, norm, plural, safeUrl, slug, tt, tx, ui } from "./state.js";
import { rowHTML } from "./feed.js";
import { isDeath } from "./cinegate.js";
import { posterHTML, trendingFilms } from "./festivals.js";
import { contendersOf } from "./home.js";
import { WORDS, loadWords } from "./dop.js";
import { FAMS, famsOf, isNoise } from "./techcore.js";

var TQ={data:null,err:false,busy:false,view:"now",fam:"",q:"",dop:"",n:24};
function load(){
  if(TQ.data||TQ.busy)return;TQ.busy=true;TQ.err=false;
  getJSON("techniques.json").then(function(v){if(!v||!Array.isArray(v.films))throw new Error("bad");TQ.data=v.films;TQ.busy=false},function(){TQ.err=true;TQ.busy=false}).then(function(){if(ui.r&&ui.r.v==="techniques")renderTechniques()},function(){TQ.err=true});
}
// The film year on now: the calendar year, and until the Oscars of spring the year before
function inSeason(f){var d=new Date(),y=d.getFullYear();return f.y===y||(d.getMonth()<4&&f.y===y-1)}
function films(){
  var noms={},hot={};
  if(D.fest){
    [new Date().getFullYear(),new Date().getFullYear()-1].forEach(function(y){contendersOf(y).forEach(function(c){var k=norm(c.t);if(!noms[k])noms[k]=c})});
    trendingFilms().forEach(function(t,i){hot[norm(t.t)]=i+1});
  }
  return TQ.data.map(function(f){
    var m=filmMetadataFor({t:f.t,page:f.page,y:f.y})||filmMetadataFor({t:f.t})||{},k=norm(f.t),c=noms[k];
    return{f:f,img:f.img||safeUrl(m.img)||(c&&c.img)||"",n:c?c.n:0,hot:hot[k]||0,now:inSeason(f)};
  }).sort(function(a,b){return a.now&&b.now?(b.n-a.n)||((a.hot||999)-(b.hot||999))||a.f.t.localeCompare(b.f.t):b.f.y-a.f.y||a.f.t.localeCompare(b.f.t)});
}
function famLabel(k){var f=FAMS.filter(function(x){return x[0]===k})[0];return f?f[1]:""}
function hit(o,k){
  if(TQ.fam&&k.f!==TQ.fam)return false;
  if(TQ.dop&&o.f.dop!==TQ.dop)return false;
  return!TQ.q||norm([o.f.t,o.f.y,o.f.dop,k.n,k.x,famLabel(k.f)].join(" ")).indexOf(norm(TQ.q))>-1;
}
function filmHTML(o){
  var f=o.f,K=f.k.filter(function(k){return hit(o,k)});if(!K.length)return"";
  return'<article class="tq"><div class="tq-h">'+posterHTML({t:f.t,img:o.img})+'<div><h3>'+esc(f.t)+' <i>'+f.y+'</i></h3><p class="tq-d"><a href="#dop-'+esc(slug(f.dop))+'">'+esc(f.dop)+"</a></p>"
    +(o.n||o.hot?'<p class="tq-b">'+(o.n?"<span>"+esc(plural(o.n,"cinematography nomination","cinematography nominations"))+"</span>":"")+(o.hot?'<a href="#films">Trending</a>':"")+"</p>":"")+'</div></div><ul class="tq-l">'
    +K.map(function(k){return'<li><span class="tq-f">'+esc(famLabel(k.f))+"</span><h4>"+esc(k.n)+"</h4><p>"+esc(k.x)+'</p><p class="tq-s">Source: '+k.src.filter(function(s){return safeUrl(s[1])}).map(function(s){return'<a href="'+esc(safeUrl(s[1]))+'" target="_blank" rel="noopener noreferrer">'+esc(s[0])+" ↗</a>"}).join(", ")+"</p></li>"}).join("")+"</ul></article>";
}
// Stories that name a technique and a cinematographer or a film of these pages; product news is left out
function press(){
  var names=TQ.data.map(function(f){return f.t}).concat(D.fest?trendingFilms().slice(0,40).map(function(f){return f.t}):[]).filter(function(t){return t.length>4}).map(norm),seen={};
  return feedAll().concat(filmAll()).filter(function(x){
    var t=tt(x);if(seen[x.id]||isSynd(x)||isDeath(x)||isNoise(t))return false;
    var F=famsOf(t);if(!F.length)return false;
    var h=" "+norm(t+" "+String(tx(x)||"").slice(0,200))+" ";
    if(!(x.n&&x.n.length)&&!names.some(function(n){return h.indexOf(" "+n+" ")>-1}))return false;
    seen[x.id]=1;x._tq=F;return true;
  }).sort(function(a,b){return ft(b)-ft(a)});
}
// The same in the older videos and podcasts found for the Watchlist
function older(now){
  var P=WORDS.data||{},seen={},L=[];now.forEach(function(x){seen[x.u]=seen[norm(tt(x))]=1});
  Object.keys(P).forEach(function(k){(P[k].w||[]).forEach(function(x){
    var F=famsOf(x.t),t=norm(x.t);if(!F.length||isNoise(x.t)||seen[x.u]||seen[t]||!safeUrl(x.u)||/shorts\//.test(x.u))return;seen[x.u]=seen[t]=1;L.push({x:x,F:F,dop:k});
  })});
  return L.sort(function(a,b){return String(b.x.p||b.x.d||"").localeCompare(String(a.x.p||a.x.d||""))});
}
function nameOf(k){var p=WORDS.data&&WORDS.data[k];return p&&p.n||k.replace(/-/g," ").replace(/(^|\s)\S/g,function(c){return c.toUpperCase()})}
function chips(count){
  $("tqFam").innerHTML='<button type="button" class="chip" data-tqf="" aria-pressed="'+!TQ.fam+'">All</button>'+FAMS.filter(function(f){return count[f[0]]||TQ.fam===f[0]}).map(function(f){return'<button type="button" class="chip" data-tqf="'+f[0]+'" aria-pressed="'+(TQ.fam===f[0])+'">'+esc(f[1])+' <span class="n">'+(count[f[0]]||0)+"</span></button>"}).join("");
}
function renderTechniques(){
  var box=$("tqBox");
  if(!TQ.data){load();if(TQ.err)box.innerHTML=loadErrHTML?loadErrHTML("The techniques"):'<p class="empty">Could not load the techniques.</p>';else box.innerHTML='<p class="empty">Loading…</p>';return}
  var A=films(),now=A.filter(function(o){return o.now}),old=A.filter(function(o){return!o.now}),P=press();
  $("tqViews").innerHTML=[["now","This Season",now.length],["old","Earlier Films",old.length],["press","In the Press",P.length]].map(function(v){return'<button type="button" data-tqv="'+v[0]+'" aria-pressed="'+(TQ.view===v[0])+'">'+v[1]+' <span class="n">'+v[2]+"</span></button>"}).join("");
  var cur=TQ.view==="old"?old:now,cnt={},dops={};
  $("tqTools").hidden=TQ.view==="press";
  if(TQ.view==="press"){
    P.forEach(function(x){x._tq.forEach(function(f){cnt[f]=(cnt[f]||0)+1})});
    loadWords(function(){if(ui.r.v==="techniques"&&TQ.view==="press")renderTechniques()});
    var O=older(P);O.forEach(function(o){o.F.forEach(function(f){cnt[f]=cnt[f]||0})});chips(cnt);
    var L=P.filter(function(x){return!TQ.fam||x._tq.indexOf(TQ.fam)>-1}),M=O.filter(function(o){return!TQ.fam||o.F.indexOf(TQ.fam)>-1});
    $("tqSub").textContent=plural(L.length,"story","stories");
    box.innerHTML='<h2 class="dayh">Newest</h2>'+(L.length?'<div class="tq-p">'+L.slice(0,TQ.n).map(function(x){return rowHTML(x)}).join("")+"</div>":'<p class="empty">No recent story names this technique.</p>')+(L.length>TQ.n?'<button type="button" class="more-btn" data-tqmore="1">Show more ('+(L.length-TQ.n)+")</button>":"")
      +(M.length?'<h2 class="dayh">From the archive</h2><ul class="tq-o">'+M.slice(0,40).map(function(o){return'<li><span class="tq-f">'+esc(o.F.map(famLabel).join(" · "))+'</span><a href="'+esc(safeUrl(o.x.u))+'" target="_blank" rel="noopener noreferrer">'+esc(o.x.t)+' ↗</a><span class="tq-m">'+esc([o.x.k,o.x.s].filter(Boolean).join(" · "))+' · <a href="#dop-'+esc(o.dop)+'">'+esc(nameOf(o.dop))+"</a></span></li>"}).join("")+"</ul>":"");
    return;
  }
  cur.forEach(function(o){dops[o.f.dop]=1;o.f.k.forEach(function(k){var s=TQ.fam;TQ.fam="";if(hit(o,k))cnt[k.f]=(cnt[k.f]||0)+1;TQ.fam=s})});
  if(TQ.dop&&!dops[TQ.dop])TQ.dop="";
  chips(cnt);
  $("tqDop").innerHTML='<option value="">All cinematographers</option>'+Object.keys(dops).sort(function(a,b){return a.localeCompare(b)}).map(function(n){return'<option value="'+esc(n)+'"'+(n===TQ.dop?" selected":"")+">"+esc(n)+"</option>"}).join("");
  var H=cur.map(filmHTML).filter(Boolean);
  $("tqSub").textContent=plural(H.length,"film");
  box.innerHTML=H.length?H.join(""):'<p class="empty">No technique matches.</p>';
}
function techClick(e){
  var b=e.target.closest("button");if(!b)return;
  if(b.hasAttribute("data-tqv")){TQ.view=b.getAttribute("data-tqv");TQ.fam="";TQ.n=24}
  else if(b.hasAttribute("data-tqf"))TQ.fam=b.getAttribute("data-tqf");
  else if(b.hasAttribute("data-tqmore"))TQ.n+=24;
  else return;
  var sel=b.hasAttribute("data-tqv")?'[data-tqv="'+TQ.view+'"]':b.hasAttribute("data-tqf")?'[data-tqf="'+TQ.fam+'"]':"",x=$("tqFam").scrollLeft;
  renderTechniques();$("tqFam").scrollLeft=b.hasAttribute("data-tqv")?0:x;
  var t=sel&&$("v-techniques").querySelector(sel);if(t)t.focus({preventScroll:true});
}
function techInit(){
  $("v-techniques").addEventListener("click",techClick);
  $("tqQ").addEventListener("input",function(){TQ.q=this.value.trim();renderTechniques()});
  $("tqDop").addEventListener("change",function(){TQ.dop=this.value;renderTechniques()});
}

export { renderTechniques, techInit };
