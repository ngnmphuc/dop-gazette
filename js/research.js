// research.js: the research sections built on the archive — Techniques (#techniques, #technique-<id>), Equipment
// (#equipment, #equipment-<id>), Films (#films-all, #films-<slug>) — and the parts of a DoP profile that come from
// verified data (filmography and collaborators from the festival data, equipment named in coverage).
// Relationships are only drawn from data: a story belongs to a topic or names a product when its labels or text
// match (data/techniques.json, data/equipment.json); a film's equipment comes only from its sourced film data.
// ES module, loaded by index.html without a build step.
import { $, D, G, LS, esc, ft, getJSON, loadErrHTML, loaded, norm, plural, safeUrl, slug, timeShort, ts, tt, tx, ui, dmy, followBtn } from "./state.js";
import { SX, loadOlderSearch, loadSearchIndex, sxItem, RESEARCH_LABEL } from "./search.js";
import { dopLinks, filmFacts, filmsIndex, fShort, genreHTML, posterHTML, trendingFilms } from "./festivals.js";
import { everyAll, readHref } from "./feed.js";

/* ---------- knowledge base files ---------- */
var KB={tech:null,gear:null,err:false,p:null};
function loadKB(){
  if(KB.p)return KB.p;
  KB.p=Promise.all([getJSON("techniques.json"),getJSON("equipment.json")]).then(function(r){
    KB.tech=r[0]&&Array.isArray(r[0].topics)?r[0]:{topics:[],groups:[]};
    KB.gear=r[1]&&Array.isArray(r[1].items)?r[1]:{items:[],categories:[]};
    KB.tech.topics.forEach(function(t){t._re=termsRe(t.terms)});KB.gear.items.forEach(function(g){g._re=termsRe(g.terms)});
  },function(){KB.err=true;KB.p=null});
  return KB.p;
}
// Whole-word match of any of the terms (terms are regular-expression sources: "Alexa Mini(?! LF)")
function termsRe(terms){
  var L=(terms||[]).filter(Boolean);if(!L.length)return null;
  try{return new RegExp("(?<![\\p{L}\\p{N}])(?:"+L.join("|")+")(?![\\p{L}\\p{N}])","iu")}catch(e){return null}
}

/* ---------- the corpus: the archive's search index plus the stories loaded on this device ---------- */
// Index entries and loaded stories in one shape: {e (index entry or a stand-in), x (full story when loaded), text}
var CORP={sig:"",list:[]};
function corpus(){
  var n=SX?SX.list.length:0,F=everyAll(),sig=n+"|"+F.length;
  if(CORP.sig===sig)return CORP.list;
  var by=new Map();
  (SX?SX.list:[]).forEach(function(e){by.set(e.id,{e:e,x:null})});
  F.forEach(function(x){var c=by.get(x.id);if(c)c.x=x;else by.set(x.id,{e:{id:x.id,t:x.t,te:x.te,x:x.xe||x.x,s:x.s||x.d,n:x.n,k:x.k||"News",m:x.m,tg:x.tg,p:(x.p||"").slice(0,10),d:(x.at||"").slice(0,10)},x:x})});
  CORP.list=Array.from(by.values()).map(function(c){c.text=[c.e.t,c.e.te,c.e.x].filter(Boolean).join(" · ");c.item=c.x||sxItem(c.e);return c}).sort(function(a,b){return ft(b.item)-ft(a.item)});
  CORP.sig=sig;return CORP.list;
}
// Coverage line, honest about months that are missing (same rule as Search)
function coverage(){
  if(!SX)return'<span class="spin" aria-hidden="true"></span>Loading the archive index…';
  if(SX.noIndex)return"The archive index could not be loaded: only the stories loaded on this device are counted.";
  var all=SX.months.length,ok=SX.loaded.length;
  return ok===all&&!SX.failed.length?"Across the whole archive ("+plural(all,"month","months")+", "+SX.list.length.toLocaleString("en-GB")+" stories).":"Across "+ok+" of "+all+" months of the archive so far"+(SX.failed.length?" — "+SX.failed.length+" failed to load: counts are incomplete":"")+".";
}
// The month indexes load in the background: the page is drawn again as they arrive
function withIndex(){G.onIndex=function(){if(["techniques","technique","equipment","gear","film","dop"].indexOf(ui.r.v)>-1&&G.reRender)G.reRender()};loadSearchIndex().then(function(){loadOlderSearch()})}

function matchTopic(t,c){
  var e=c.e;
  if((t.rt||[]).some(function(k){return(e.rt||[]).indexOf(k)>-1}))return true;
  if((t.tg||[]).some(function(k){return(e.tg||[]).indexOf(k)>-1}))return true;
  return!!(t._re&&t._re.test(c.text));
}
function matchGear(g,text){return!!(g._re&&g._re.test(text||""))}
function li(c){var x=c.item,t=ft(x);return'<li><a href="'+readHref(x)+'">'+esc(tt(x))+'</a><span class="src">'+esc((x.s||x.d||"")+(t?" · "+dmy(new Date(t)):""))+"</span></li>"}
function listBlock(title,L,n,more){return L.length?'<section class="rs-b"><h2 class="box-h"><span>'+esc(title)+' <span class="n">'+L.length+"</span></span>"+(more||"")+'</h2><ol class="latest rs-list">'+L.slice(0,n||8).map(li).join("")+"</ol></section>":""}
function countBy(L,f){var c={};L.forEach(function(x){(f(x)||[]).forEach(function(k){if(k)c[k]=(c[k]||0)+1})});return Object.keys(c).map(function(k){return[k,c[k]]}).sort(function(a,b){return b[1]-a[1]||a[0].localeCompare(b[0])})}
function kbWait(box){if(KB.err){box.innerHTML='<p class="empty">The knowledge base could not be loaded. <button type="button" class="linkbtn" data-retry-kb>Retry</button></p>';return true}if(!KB.tech){box.innerHTML='<p class="empty">Loading…</p>';loadKB().then(function(){G.reRender&&G.reRender()});return true}return false}

/* ---------- films named in stories (same rule as Trending Films: quoted, or the exact title of 2+ words) ---------- */
function filmNameRe(f){
  var names=[f.t,f.o].filter(Boolean).map(function(t){return t.replace(/\s*\(.*\)$/,"").trim()}).filter(function(t){return t.length>=3});
  var esc_=function(t){return t.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")};
  var q=names.map(function(n){return"[‘'\"“]"+esc_(n)+"[’'\"”]"}),ex=names.filter(function(n){return n.split(/\s+/).length>=2}).map(function(n){return"(?<![\\p{L}\\p{N}])"+esc_(n)+"(?![\\p{L}\\p{N}])"});
  try{return new RegExp(q.concat(ex).join("|"),"u")}catch(e){return null}
}

/* ---------- Techniques ---------- */
function renderTechniques(){
  var box=$("techBox");if(kbWait(box))return;withIndex();
  var C=corpus(),T=KB.tech.topics;
  var cnt={};T.forEach(function(t){cnt[t.id]=C.filter(function(c){return matchTopic(t,c)}).length});
  $("techSub").textContent=plural(T.length,"topic","topics");
  box.innerHTML='<p class="rs-cov">'+coverage()+'</p><div class="tq-grid">'+KB.tech.groups.map(function(g){var L=T.filter(function(t){return t.group===g[0]});return L.length?'<section class="tq-g"><h2 class="sub-h">'+esc(g[1])+'</h2><ul>'+L.map(function(t){return'<li><a href="#technique-'+esc(t.id)+'"><b>'+esc(t.name)+'</b> <span class="n">'+(cnt[t.id]||0)+'</span></a><p>'+esc(t.def)+"</p></li>"}).join("")+"</ul></section>":""}).join("")+'</div><p class="fsrc">Definitions are short editorial descriptions written for this site. Stories are linked to a topic by their automatic labels or by the topic’s terms in the headline or summary.</p>';
}
function renderTechnique(id){
  var box=$("tqBox");if(kbWait(box))return;withIndex();
  var t=KB.tech.topics.filter(function(x){return x.id===id})[0];
  if(!t){$("tqTitle").textContent="Topic not found";box.innerHTML='<p class="empty">No topic with this address. <a href="#techniques">All techniques</a></p>';return}
  $("tqTitle").textContent=t.name;document.title=t.name+" · Techniques · The DoP Gazette";
  var C=corpus().filter(function(c){return matchTopic(t,c)});
  var art=C.filter(function(c){return c.item.m!=="v"&&c.item.m!=="a"}),int=C.filter(function(c){return c.item.k==="Interview"}),mc=C.filter(function(c){return c.item.k==="Masterclass"}),vid=C.filter(function(c){return c.item.m==="v"}),pod=C.filter(function(c){return c.item.m==="a"||c.item.k==="Podcast"});
  var dops=countBy(C,function(c){return c.e.n}).slice(0,12);
  var srcs=countBy(C,function(c){return[c.e.s]}).slice(0,10);
  var gear=KB.gear.items.map(function(g){return[g,C.filter(function(c){return matchGear(g,c.text)}).length]}).filter(function(z){return z[1]}).sort(function(a,b){return b[1]-a[1]}).slice(0,10);
  var films=filmExamples(C);
  var rt=(t.rt||[])[0],tg=(t.tg||[])[0];
  $("tqSub").textContent=plural(C.length,"story","stories");
  box.innerHTML='<div class="tq-def"><p>'+esc(t.def)+'</p><p class="hb-src">Editorial definition · '+(rt?'<a href="#topic-rt-'+esc(rt)+'">Search this topic</a>':tg?'<a href="#topic-tg-'+esc(tg)+'">Search this topic</a>':'<a href="#search?q='+encodeURIComponent(t.name)+'">Search this topic</a>')+'</p></div><p class="rs-cov">'+coverage()+"</p>"+
    '<div class="rs-grid"><div>'+listBlock("Research articles",art,10)+listBlock("Interviews",int,6)+listBlock("Masterclasses",mc,6)+listBlock("Videos",vid,6,'<a href="#videos">Videos ›</a>')+listBlock("Podcasts",pod,4)+(C.length?"":'<p class="empty">No story in the archive matches this topic yet.</p>')+"</div>"+
    '<aside class="rs-side">'+(dops.length?'<section class="rs-b"><h2 class="sub-h">Cinematographers named</h2><ul class="rs-tags">'+dops.map(function(d){return'<li><a href="#dop-'+esc(slug(d[0]))+'">'+esc(d[0])+'</a> <span class="n">'+d[1]+"</span></li>"}).join("")+'</ul><p class="hb-src">Named in these stories.</p></section>':"")+
    (films.length?'<section class="rs-b"><h2 class="sub-h">Films in these stories</h2><ul class="rs-tags">'+films.map(function(f){return'<li><a href="#films-'+esc(slug(f.wp||f.t))+'"><i>'+esc(f.t)+'</i></a> <span class="n">'+f.n+"</span></li>"}).join("")+'</ul><p class="hb-src">Festival and awards films named in the headlines.</p></section>':"")+
    (gear.length?'<section class="rs-b"><h2 class="sub-h">Equipment mentioned</h2><ul class="rs-tags">'+gear.map(function(z){return'<li><a href="#equipment-'+esc(z[0].id)+'">'+esc((z[0].maker?z[0].maker+" ":"")+z[0].name)+'</a> <span class="n">'+z[1]+"</span></li>"}).join("")+"</ul></section>":"")+
    (srcs.length?'<section class="rs-b"><h2 class="sub-h">Sources</h2><ul class="rs-tags">'+srcs.map(function(s){return"<li>"+esc(s[0])+' <span class="n">'+s[1]+"</span></li>"}).join("")+"</ul></section>":"")+
    '<section class="rs-b"><h2 class="sub-h">Other topics</h2><ul class="rs-tags">'+KB.tech.topics.filter(function(x){return x.group===t.group&&x.id!==t.id}).map(function(x){return'<li><a href="#technique-'+esc(x.id)+'">'+esc(x.name)+"</a></li>"}).join("")+"</ul></section></aside></div>";
}
function filmExamples(C){
  if(!D.fest)return[];
  var out=[],F=allFilms();
  F.forEach(function(f){if(!f._re)f._re=filmNameRe(f);if(!f._re)return;var n=C.filter(function(c){return f._re.test(c.e.t||"")||f._re.test(c.e.te||"")}).length;if(n)out.push({t:f.t,wp:f.wp,n:n})});
  return out.sort(function(a,b){return b.n-a.n}).slice(0,10);
}

/* ---------- Equipment ---------- */
function renderEquipment(){
  var box=$("eqBox");if(kbWait(box))return;withIndex();
  var C=corpus(),I=KB.gear.items;
  var cnt={};I.forEach(function(g){cnt[g.id]=C.filter(function(c){return matchGear(g,c.text)}).length});
  var fcnt={};I.forEach(function(g){fcnt[g.id]=filmsUsing(g).length});
  $("eqSub").textContent=plural(I.length,"entry","entries");
  box.innerHTML='<p class="rs-cov">'+coverage()+'</p><div class="eq-grid">'+KB.gear.categories.map(function(c){var L=I.filter(function(g){return g.cat===c[0]});return L.length?'<section class="eq-c"><h2 class="sub-h">'+esc(c[1])+'</h2><table class="eq-t"><thead><tr><th scope="col">Equipment</th><th scope="col" class="n">Stories</th><th scope="col" class="n">Films</th></tr></thead><tbody>'+L.map(function(g){return'<tr><th scope="row"><a href="#equipment-'+esc(g.id)+'">'+esc(g.name)+"</a>"+(g.maker?'<span class="sm">'+esc(g.maker)+"</span>":"")+'</th><td class="n">'+(cnt[g.id]||"")+'</td><td class="n">'+(fcnt[g.id]||"")+"</td></tr>"}).join("")+"</tbody></table></section>":""}).join("")+'</div><p class="fsrc">Maker, product and category only: specifications are on the makers’ sites. Stories: the archive’s stories that name the product. Films: films whose sourced film data (Wikipedia, Wikidata, a press headline about the film) names it. Not a shop.</p>';
}
// Films whose film data names the product, with the source of each mention
function filmsUsing(g){
  if(!D.fest||!D.fest.filmInfo||!g._re)return[];
  var out=[];
  Object.keys(D.fest.filmInfo).forEach(function(wp){var fi=D.fest.filmInfo[wp];var src=[];
    if((fi.kit||[]).some(function(k){return g._re.test(k)}))src.push({s:"Wikipedia",u:"https://en.wikipedia.org/wiki/"+encodeURIComponent(wp.replace(/ /g,"_"))});
    if((fi.kitW||[]).some(function(k){return g._re.test(k)}))src.push({s:"Wikidata"});
    (fi.kitP||[]).forEach(function(k){if(g._re.test(k.g))src.push({s:k.s||"press",id:k.id})});
    if(src.length)out.push({wp:wp,src:src,fi:fi});
  });
  return out;
}
function renderGear(id){
  var box=$("gearBox");if(kbWait(box))return;withIndex();
  var g=KB.gear.items.filter(function(x){return x.id===id})[0];
  if(!g){$("gearTitle").textContent="Equipment not found";box.innerHTML='<p class="empty">No entry with this address. <a href="#equipment">All equipment</a></p>';return}
  $("gearTitle").textContent=(g.maker?g.maker+" ":"")+g.name;document.title=$("gearTitle").textContent+" · Equipment · The DoP Gazette";
  var cat=(KB.gear.categories.filter(function(c){return c[0]===g.cat})[0]||[])[1]||"";
  var C=corpus().filter(function(c){return matchGear(g,c.text)}),vid=C.filter(function(c){return c.item.m==="v"}),art=C.filter(function(c){return c.item.m!=="v"&&c.item.m!=="a"});
  var films=filmsUsing(g),dops=countBy(C,function(c){return c.e.n}).slice(0,12);
  var topics=KB.tech.topics.map(function(t){return[t,C.filter(function(c){return matchTopic(t,c)}).length]}).filter(function(z){return z[1]}).sort(function(a,b){return b[1]-a[1]}).slice(0,8);
  $("gearSub").textContent=cat;
  var fl=films.map(function(f){var t=f.wp.replace(/\s*\((?:\d{4} )?film\)$/,"");return'<li><a href="#films-'+esc(slug(f.wp))+'"><i>'+esc(t)+"</i></a>"+((f.fi.dop||[]).length?" · DoP "+dopLinks(f.fi.dop):"")+'<span class="src">Source: '+f.src.map(function(s){return s.id?'<a href="#read-'+esc(s.id)+'">'+esc(s.s)+"</a>":s.u?'<a href="'+esc(s.u)+'" target="_blank" rel="noopener noreferrer">'+esc(s.s)+" ↗</a>":esc(s.s)}).join(", ")+"</span></li>"}).join("");
  box.innerHTML='<dl class="eq-facts"><div><dt>Maker</dt><dd>'+esc(g.maker||"Several makers")+"</dd></div><div><dt>Category</dt><dd>"+esc(cat)+"</dd></div>"+(safeUrl(g.site)?'<div><dt>Specifications</dt><dd><a href="'+esc(g.site)+'" target="_blank" rel="noopener noreferrer">Maker’s site ↗</a></dd></div>':"")+'</dl><p class="rs-cov">'+coverage()+'</p><div class="rs-grid"><div>'+
    (fl?'<section class="rs-b"><h2 class="box-h"><span>Documented on films <span class="n">'+films.length+'</span></span></h2><ol class="latest rs-list">'+fl+'</ol><p class="hb-src">Each film’s source is named: the film’s Wikipedia article, Wikidata, or a press headline about the film.</p></section>':'<p class="empty">No film in the festival data names this equipment yet.</p>')+
    listBlock("Articles that name it",art,10)+listBlock("Videos",vid,6)+"</div>"+
    '<aside class="rs-side">'+(dops.length?'<section class="rs-b"><h2 class="sub-h">Cinematographers named alongside</h2><ul class="rs-tags">'+dops.map(function(d){return'<li><a href="#dop-'+esc(slug(d[0]))+'">'+esc(d[0])+'</a> <span class="n">'+d[1]+"</span></li>"}).join("")+'</ul><p class="hb-src">Named in the same stories. This does not mean they used it.</p></section>':"")+
    (topics.length?'<section class="rs-b"><h2 class="sub-h">Techniques in these stories</h2><ul class="rs-tags">'+topics.map(function(z){return'<li><a href="#technique-'+esc(z[0].id)+'">'+esc(z[0].name)+'</a> <span class="n">'+z[1]+"</span></li>"}).join("")+"</ul></section>":"")+"</aside></div>";
}

/* ---------- Films ---------- */
var AF={sig:"",list:[]};
function allFilms(){
  if(!D.fest)return[];
  var sig=D.fest.updatedAt||"";if(AF.sig===sig)return AF.list;
  AF.list=filmsIndex(true).sort(function(a,b){return a.t.localeCompare(b.t)});AF.sig=sig;return AF.list;
}
function filmBySlug(k){return allFilms().filter(function(f){return slug(f.wp||f.t)===k})[0]||null}
function filmYear(f){var fi=f.wp&&D.fest.filmInfo&&D.fest.filmInfo[f.wp]||{};return fi.rel?fi.rel.slice(0,4):""}
function renderFilmsDir(){
  var all=ui.r.p==="all";
  $("fTabT").setAttribute("aria-current",all?"false":"page");$("fTabA").setAttribute("aria-current",all?"page":"false");
  $("filmsBox").hidden=all;$("filmsAll").hidden=!all;
  $("filmsH1").textContent=all?"All films":"Trending films";
  if(!all)return false;
  var box=$("filmsAllList");
  if(!D.fest){box.innerHTML='<p class="empty">'+(D.fest===false?loadErrHTML("fest","span"):"Loading…")+"</p>";return true}
  var q=norm(ui.fq||"").trim(),F=allFilms().filter(function(f){return!q||norm([f.t,f.o,(f.dir||[]).join(" "),(f.dop||[]).join(" ")].join(" ")).indexOf(q)>-1});
  $("filmsSub").textContent=plural(F.length,"film","films")+" in the festival and awards data";
  var lim=ui.flim||60;
  box.innerHTML=F.length?'<div class="tbl-x"><table class="fl-t"><thead><tr><th scope="col">Film</th><th scope="col">Director</th><th scope="col">Cinematographer</th><th scope="col">Festivals &amp; awards</th></tr></thead><tbody>'+F.slice(0,lim).map(function(f){var y=filmYear(f);return'<tr><th scope="row"><a href="#films-'+esc(slug(f.wp||f.t))+'"><i>'+esc(f.t)+"</i></a>"+(y?' <span class="sm">'+esc(y)+"</span>":"")+"</th><td>"+esc((f.dir||[]).join(", "))+"</td><td>"+((f.dop||[]).length?dopLinks(f.dop):'<span class="na">not listed</span>')+'</td><td class="sm">'+f.ev.slice(0,3).map(function(v){return esc(fShort(v.e))}).join(", ")+(f.ev.length>3?" +"+(f.ev.length-3):"")+"</td></tr>"}).join("")+"</tbody></table></div>"+(F.length>lim?'<button type="button" class="more-btn" id="flMore">Show more ('+(F.length-lim)+")</button>":""):'<p class="empty">No film matches.</p>';
  return true;
}
function renderFilmPage(k){
  var box=$("filmBox");
  if(!D.fest){box.innerHTML='<p class="empty">'+(D.fest===false?loadErrHTML("fest","span"):"Loading…")+"</p>";$("filmTitle").textContent="Film";return}
  withIndex();
  var f=filmBySlug(k);
  if(!f){$("filmTitle").textContent="Film not found";box.innerHTML='<p class="empty">This film is not in the festival and awards data. <a href="#films-all">All films</a></p>';return}
  $("filmTitle").textContent=f.t;document.title=f.t+" · Films · The DoP Gazette";
  var fi=f.wp&&D.fest.filmInfo[f.wp]||{},y=filmYear(f);
  $("filmSub").textContent=[y,(f.g||[]).join(", ")].filter(Boolean).join(" · ");
  if(!f._re)f._re=filmNameRe(f);
  var C=f._re?corpus().filter(function(c){return f._re.test(c.e.t||"")||f._re.test(c.e.te||"")}):[];
  var cat=function(fn){return C.filter(function(c){return fn(c.item)})};
  var int=cat(function(x){return x.k==="Interview"}),bts=cat(function(x){return x.k==="BTS"||/behind[- ]the[- ]scenes|making[- ]of/i.test(tt(x))}),an=cat(function(x){return x.k==="Analysis"||/breakdown|explained|analysis/i.test(tt(x))}),vid=cat(function(x){return x.m==="v"}),other=C.filter(function(c){return int.indexOf(c)<0&&bts.indexOf(c)<0&&an.indexOf(c)<0&&vid.indexOf(c)<0});
  var topics=KB.tech?KB.tech.topics.map(function(t){return[t,C.filter(function(c){return matchTopic(t,c)}).length]}).filter(function(z){return z[1]}).sort(function(a,b){return b[1]-a[1]}).slice(0,8):[];
  if(!KB.tech)loadKB().then(function(){G.reRender&&G.reRender()});
  var gear=KB.gear?KB.gear.items.filter(function(g){return filmsUsing(g).some(function(u){return u.wp===f.wp})}):[];
  var circ=f.ev.slice().sort(function(a,b){return ts(b.e.end||b.e.start)-ts(a.e.end||a.e.start)}).map(function(v){return'<li><a href="#festival-'+esc(v.e.id)+'">'+esc(fShort(v.e))+"</a>"+(v.won.length?' <b class="tw">★ '+esc(v.won.join(", "))+"</b>":v.nom?' <span class="na">'+esc(plural(v.nom,"nomination","nominations"))+"</span>":' <span class="na">selection</span>')+"</li>"}).join("");
  var wp=f.wp?'<a href="https://en.wikipedia.org/wiki/'+esc(encodeURIComponent(f.wp.replace(/ /g,"_")))+'" target="_blank" rel="noopener noreferrer">Wikipedia article ↗</a>':"";
  box.innerHTML='<div class="film-h">'+posterHTML(f)+'<div class="fb">'+(f.o&&f.o!==f.t?'<p class="orig">Original title: '+esc(f.o)+"</p>":"")+genreHTML(f)+'<dl class="eq-facts">'+((f.dir||[]).length?"<div><dt>Director</dt><dd>"+esc(f.dir.join(", "))+"</dd></div>":"")+'<div><dt>Cinematography</dt><dd>'+((f.dop||[]).length?dopLinks(f.dop):'<span class="na">not listed in the sources</span>')+"</dd></div>"+(f.c?"<div><dt>Country</dt><dd>"+esc(f.c)+"</dd></div>":"")+"</dl>"+filmFacts(f.wp,f.t,f.year)+(gear.length?'<div class="fx kit"><em>Equipment pages</em> '+gear.map(function(g){return'<a href="#equipment-'+esc(g.id)+'">'+esc((g.maker?g.maker+" ":"")+g.name)+"</a>"}).join(" · ")+"</div>":"")+'<p class="hb-src">Credits, poster and details: Wikipedia and Wikidata'+(wp?" · "+wp:"")+"</p></div></div>"+
    (circ?'<section class="rs-b"><h2 class="box-h"><span>Festivals &amp; awards</span></h2><ul class="rs-circ">'+circ+"</ul></section>":"")+
    '<p class="rs-cov">Stories whose headline names the film. '+coverage()+'</p><div class="rs-grid"><div>'+listBlock("Interviews",int,8)+listBlock("Behind the scenes",bts,8)+listBlock("Analysis & breakdowns",an,8)+listBlock("Videos",vid,6)+listBlock("Other coverage",other,10)+(C.length?"":'<p class="empty">No story in the archive names this film in its headline yet.</p>')+"</div>"+
    '<aside class="rs-side">'+(topics.length?'<section class="rs-b"><h2 class="sub-h">Techniques in the coverage</h2><ul class="rs-tags">'+topics.map(function(z){return'<li><a href="#technique-'+esc(z[0].id)+'">'+esc(z[0].name)+'</a> <span class="n">'+z[1]+"</span></li>"}).join("")+"</ul></section>":"")+((f.dop||[]).length?'<section class="rs-b"><h2 class="sub-h">Cinematographer</h2><ul class="rs-tags">'+f.dop.map(function(n){return'<li><a href="#dop-'+esc(slug(n))+'">'+esc(n)+"</a> "+followBtn(slug(n),n)+"</li>"}).join("")+"</ul></section>":"")+"</aside></div>";
}

/* ---------- Unified search: entities beside the stories ---------- */
// Synonyms and alternative spellings used for "Related searches" (never to claim a match the text does not have)
var SYN=[["natural light","available light","daylight","golden hour"],["cinematographer","director of photography","dop","dp"],["anamorphic","anamorphic lenses","scope"],["film stock","35mm","16mm","kodak"],["camera movement","steadicam","dolly","handheld"],["color grading","colour grading","colorist","grade"],["lighting","gaffer","lighting design"],["virtual production","led volume","led wall"],["depth of field","shallow focus","deep focus"],["behind the scenes","bts","making of"],["masterclass","lecture","workshop"],["blocking","staging"],["lens","lenses","glass"]];
function relatedSearches(q){
  var n=norm(q).trim();if(!n)return[];
  var out=[];SYN.forEach(function(g){if(g.some(function(w){return n===w||n.indexOf(w)>-1}))g.forEach(function(w){if(w!==n&&out.indexOf(w)<0)out.push(w)})});
  return out.slice(0,6);
}
function lev(a,b){if(Math.abs(a.length-b.length)>2)return 9;var d=[],i,j;for(i=0;i<=a.length;i++)d[i]=[i];for(j=0;j<=b.length;j++)d[0][j]=j;for(i=1;i<=a.length;i++)for(j=1;j<=b.length;j++)d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));return d[a.length][b.length]}
// Spelling tolerance: a name, topic or product within two letters of the query ("Deakens" → "Deakins")
function didYouMean(q){
  var n=norm(q).trim();if(n.length<4)return"";
  var V=[];(SX?SX.list:[]).forEach(function(e){(e.n||[]).forEach(function(x){V.push(x)})});
  if(KB.tech)KB.tech.topics.forEach(function(t){V.push(t.name)});if(KB.gear)KB.gear.items.forEach(function(g){V.push(g.name)});
  var best="",bd=3,seen=new Set();
  V.forEach(function(v){if(seen.has(v))return;seen.add(v);var nv=norm(v);if(nv===n)return;
    var d=lev(n,nv);if(d<bd&&d<=Math.max(1,Math.floor(n.length/5))){bd=d;best=v}
    nv.split(/\s+/).forEach(function(w){if(w.length>=5&&n.length>=5){var dw=lev(n,w);if(dw>0&&dw<bd&&dw<=2){bd=dw;best=v}}});
  });
  return best;
}
function entityGroupsHTML(q){
  var n=norm(q).trim();if(n.length<2)return"";
  if(!KB.tech)loadKB().then(function(){if(ui.r.v==="search"&&G.reRender)G.reRender()});
  var has=function(h){return norm(h).indexOf(n)>-1};
  var groups=[];
  // People: names in the archive's index and the festival credits
  var pc={};(SX?SX.list:[]).forEach(function(e){(e.n||[]).forEach(function(x){if(has(x))pc[x]=(pc[x]||0)+1})});
  if(D.fest)allFilms().forEach(function(f){(f.dop||[]).forEach(function(x){if(has(x)&&!pc[x])pc[x]=0})});
  var P=Object.keys(pc).sort(function(a,b){return pc[b]-pc[a]}).slice(0,6);
  if(P.length)groups.push(["Cinematographers",P.map(function(x){return'<a href="#dop-'+esc(slug(x))+'">'+esc(x)+"</a>"+(pc[x]?' <span class="n">'+pc[x]+"</span>":"")})]);
  if(KB.tech){var T=KB.tech.topics.filter(function(t){var nn=norm(t.name);return nn.indexOf(n)>-1||n.indexOf(nn)>-1||(t.terms||[]).some(function(w){var nw=norm(w);return nw===n||(n.length>4&&nw.indexOf(n)>-1)})}).slice(0,6);if(T.length)groups.push(["Techniques",T.map(function(t){return'<a href="#technique-'+esc(t.id)+'">'+esc(t.name)+"</a>"})])}
  if(KB.gear){var E=KB.gear.items.filter(function(g){return has(g.name+" "+g.maker)||(g._re&&g._re.test(q))}).slice(0,6);if(E.length)groups.push(["Equipment",E.map(function(g){return'<a href="#equipment-'+esc(g.id)+'">'+esc((g.maker?g.maker+" ":"")+g.name)+"</a>"})])}
  if(D.fest){var F=allFilms().filter(function(f){return has(f.t)||(f.o&&has(f.o))||(f.dir||[]).some(has)}).slice(0,6);if(F.length)groups.push(["Films",F.map(function(f){return'<a href="#films-'+esc(slug(f.wp||f.t))+'"><i>'+esc(f.t)+"</i></a>"+((f.dir||[]).length?' <span class="n">dir. '+esc(f.dir[0])+"</span>":"")})])}
  if(D.fest&&Array.isArray(D.fest.festivals)){var seenF=new Set(),FE=D.fest.festivals.filter(function(e){var k=e.id;if(seenF.has(k)||!has(e.name+" "+(e.short||"")))return false;seenF.add(k);return true}).slice(0,4);if(FE.length)groups.push(["Festivals",FE.map(function(e){return'<a href="#festival-'+esc(e.id)+'">'+esc(e.edition||e.name)+"</a>"})])}
  var sc={};(SX?SX.list:[]).forEach(function(e){if(e.s&&has(e.s))sc[e.s]=(sc[e.s]||0)+1});
  var S=Object.keys(sc).sort(function(a,b){return sc[b]-sc[a]}).slice(0,4);
  if(S.length)groups.push(["Sources",S.map(function(x){return'<button type="button" class="linkbtn" data-sxsrc="'+esc(x)+'">'+esc(x)+'</button> <span class="n">'+sc[x]+"</span>"})]);
  return groups.length?'<div class="sx-ent">'+groups.map(function(g){return'<section><h2 class="sub-h">'+esc(g[0])+"</h2><ul>"+g[1].map(function(h){return"<li>"+h+"</li>"}).join("")+"</ul></section>"}).join("")+"</div>":"";
}

/* ---------- DoP profile: filmography and collaborators from the festival data; equipment named in coverage ---------- */
function dopResearchHTML(k,name){
  if(!D.fest)return"";
  var films=allFilms().filter(function(f){return(f.dop||[]).some(function(n){return slug(n)===k})});
  var collab=countBy(films,function(f){return f.dir}).slice(0,10);
  var C=KB.gear&&SX?corpus().filter(function(c){return(c.e.n||[]).some(function(n){return slug(n)===k})}):[];
  var gear=KB.gear?KB.gear.items.map(function(g){return[g,C.filter(function(c){return matchGear(g,c.text)})]}).filter(function(z){return z[1].length}).slice(0,10):[];
  var docs=KB.gear?KB.gear.items.map(function(g){return[g,filmsUsing(g).filter(function(u){return films.some(function(f){return f.wp===u.wp})})]}).filter(function(z){return z[1].length}):[];
  if(!KB.gear)loadKB().then(function(){G.reRender&&G.reRender()});
  var tl=films.slice().sort(function(a,b){return(filmYear(b)||b.year)-(filmYear(a)||a.year)});
  return(tl.length?'<section class="rs-b"><h2 class="box-h"><span>Filmography in the festival data <span class="n">'+tl.length+'</span></span></h2><ol class="latest rs-list">'+tl.map(function(f){var y=filmYear(f)||f.year;return'<li><time>'+esc(y||"")+'</time><div><a href="#films-'+esc(slug(f.wp||f.t))+'"><i>'+esc(f.t)+"</i></a>"+((f.dir||[]).length?" · dir. "+esc(f.dir.join(", ")):"")+'<span class="src">'+f.ev.slice(0,3).map(function(v){return esc(fShort(v.e))+(v.won.length?" ★":"")}).join(", ")+"</span></div></li>"}).join("")+'</ol><p class="hb-src">Credits from Wikipedia (the films’ infoboxes) for the festival and awards line-ups the site follows: not a complete filmography.</p></section>':"")+
    (collab.length?'<section class="rs-b"><h2 class="sub-h">Directors in these films</h2><ul class="rs-tags">'+collab.map(function(d){return"<li>"+esc(d[0])+' <span class="n">'+d[1]+"</span></li>"}).join("")+"</ul></section>":"")+
    (docs.length?'<section class="rs-b"><h2 class="sub-h">Equipment documented on these films</h2><ul class="rs-tags">'+docs.map(function(z){return'<li><a href="#equipment-'+esc(z[0].id)+'">'+esc((z[0].maker?z[0].maker+" ":"")+z[0].name)+"</a> · "+z[1].map(function(u){return"<i>"+esc(u.wp.replace(/\s*\((?:\d{4} )?film\)$/,""))+"</i> ("+esc(u.src.map(function(s){return s.s}).join(", "))+")"}).join("; ")+"</li>"}).join("")+"</ul></section>":"")+
    (gear.length?'<section class="rs-b"><h2 class="sub-h">Equipment named in stories about '+esc(name)+'</h2><ul class="rs-tags">'+gear.map(function(z){return'<li><a href="#equipment-'+esc(z[0].id)+'">'+esc((z[0].maker?z[0].maker+" ":"")+z[0].name)+'</a> <span class="n">'+z[1].length+"</span></li>"}).join("")+'</ul><p class="hb-src">Named in the same story; not proof of use.</p></section>':"");
}

export { relatedSearches, didYouMean, entityGroupsHTML, withIndex, KB, loadKB, termsRe, corpus, coverage, matchTopic, matchGear, filmNameRe, renderTechniques, renderTechnique, filmExamples, renderEquipment, filmsUsing, renderGear, allFilms, filmBySlug, filmYear, renderFilmsDir, renderFilmPage, dopResearchHTML };
