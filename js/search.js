// search.js: Search over the archive: monthly indexes loaded newest first in small batches, filters, sorting, paging, coverage and retry.
// ES module, loaded by index.html without a build step.
import { $, G, CATS, D, KIND_LABEL, LANG, TECH_LABEL, TECH_TAGS, dayKey, dmy, esc, feedAll, festFilms, fhay, filmAll, findFeed, ft, getJSON, norm, plural, ts, ui } from "./state.js";
import { rowHTML } from "./feed.js";
import { wlNames } from "./watchlist.js";
import { didYouMean, entityGroupsHTML, relatedSearches } from "./research.js";
import { pickRow } from "./archive.js";
import { dopLinks, fShort, genreHTML, posterHTML } from "./festivals.js";


/* ---------- search, archive, saved ---------- */
// ---------- Search: a research tool over the whole archive ----------
// The archive's search index (data/feed/search: index.json + one file per month, scripts/build-indexes.mjs) holds
// every story's title (original and English), excerpt, source, DoPs, type, language, publication and archive dates,
// gear tags, technical research tags (inferred) and relevance level. It loads only when Search is used: the month
// list and the 3 newest months first, older months 2 at a time once the reader types or filters. Months that fail
// are listed with a Retry button, and the coverage line never claims the whole archive while any is missing.
var SX=null,sxP=null,sxOld=null,SPAGE=50;
var RESEARCH=[["camera","Camera"],["lens","Lens"],["film-stock","Film Stock"],["digital-format","Digital Format"],["lighting","Lighting"],["exposure","Exposure"],["composition","Composition"],["framing","Framing"],["blocking","Blocking"],["movement","Camera Movement"],["color","Color"],["filtration","Filtration"],["grip","Grip"],["production-design","Production Design"],["post","Post-production"],["workflow","Workflow"]];
var RESEARCH_LABEL={};
var RELEVANCE=[["core","Core Cinematography"],["craft","Craft-related"],["industry","Film Industry"],["gear","Gear & Commercial"]];
var RELEVANCE_LABEL={};
var TIER_LABEL={1:"Tier 1 · Official & professional",2:"Tier 2 · Specialist",3:"Tier 3 · General press & search",4:"Tier 4 · Commercial"};
// Accent- and punctuation-insensitive text: "Lubézki" = "lubezki", "Newport-Berra" = "newport berra", "đ" = "d"
function tok(s){return" "+norm(s).replace(/[^\p{L}\p{N}]+/gu," ").trim()+" "}
function sxHay(e){return tok([e.t,e.te,e.x,e.s,(e.n||[]).join(" "),KIND_LABEL[e.k]||e.k,(e.rt||[]).map(function(k){return RESEARCH_LABEL[k]}).join(" "),(e.tg||[]).map(function(k){return TECH_LABEL[k]||""}).join(" "),LANG[e.l]||""].join(" "))}
function addSx(list,month){list.forEach(function(e){if(e&&typeof e.id==="string"&&!SX.seen.has(e.id)){SX.seen.add(e.id);e._h=sxHay(e);e._t=tok((e.t||"")+" "+(e.te||""));e._n=tok((e.n||[]).join(" "));e._s=tok(e.s);SX.list.push(e)}});SX.loaded.push(month)}
// Runs fn over items with at most n requests at a time (keeps a phone's network and memory calm as the archive grows)
function pool(items,n,fn){var i=0;function lane(){if(i>=items.length)return Promise.resolve();var x=items[i++];return Promise.resolve(fn(x)).then(lane,lane)}var lanes=[];for(var k=0;k<Math.min(n,items.length);k++)lanes.push(lane());return Promise.all(lanes)}
var SX_LANES=2;
function sxMonth(m){return getJSON("feed/search/"+m+".json").then(function(v){if(!Array.isArray(v))throw new Error("bad");addSx(v,m);SX.failed=SX.failed.filter(function(x){return x!==m})},function(){if(SX.failed.indexOf(m)<0)SX.failed.push(m)})}
function loadSearchIndex(){
  if(sxP)return sxP;
  sxP=getJSON("feed/search/index.json").then(function(ix){
    var months=Array.isArray(ix&&ix.months)?ix.months.map(function(m){return m[0]}).filter(function(m){return/^\d{4}-\d{2}$/.test(m)}).sort().reverse():[];
    SX={list:[],seen:new Set(),total:(ix&&ix.total)||0,months:months,first:ix&&ix.first||"",last:ix&&ix.last||"",missing:ix&&ix.missing||[],loaded:[],failed:[],rest:months.slice(3)};
    return pool(months.slice(0,3),SX_LANES,sxMonth).then(function(){if(ui.r.v==="search")renderSearch();else if(G.onIndex)G.onIndex();if(SX.rest.length)setTimeout(loadOlderSearch,4000)});
  }).catch(function(){sxP=null;SX={list:[],seen:new Set(),total:0,months:[],loaded:[],failed:["index"],rest:[],noIndex:true};if(ui.r.v==="search")renderSearch();else if(G.onIndex)G.onIndex()});
  return sxP;
}
function loadOlderSearch(){
  if(sxOld||!SX||!SX.rest||!SX.rest.length)return sxOld;
  sxOld=(function next(){var b=SX.rest.splice(0,2);if(!b.length){sxOld=null;return Promise.resolve()}return pool(b,SX_LANES,sxMonth).then(function(){if(ui.r.v==="search")renderSearch();else if(G.onIndex)G.onIndex();return next()})})();
  return sxOld;
}
function retrySearch(){
  if(!SX||SX.noIndex){sxP=null;SX=null;loadSearchIndex();renderSearch();return}
  // Failed months stay listed as failed until they load: the note never claims more than what was searched
  var f=SX.failed.slice();SX.retrying=true;if(ui.r.v==="search")renderSearch();else if(G.onIndex)G.onIndex();
  pool(f,SX_LANES,sxMonth).then(function(){SX.retrying=false;if(ui.r.v==="search")renderSearch();else if(G.onIndex)G.onIndex()});
}
// A story known only from the index: enough to list it; opening it goes through the id map (#read-<id>)
function sxItem(e){var x=findFeed(e.id);if(x)return x;return{id:e.id,t:e.t,te:e.te,s:e.s,k:e.k,n:e.n,x:e.x,l:e.l,m:e.m||"t",p:e.p?e.p+"T12:00:00Z":"",at:e.d+"T12:00:00Z",old:e.old,fromIndex:1}}
// Query: words (and "quoted phrases") must all appear; score favours title, cinematographer and source matches
// Words and "quoted phrases", in the same accent- and punctuation-free form as the index
function parseQuery(q){var out=[],m,re=/"([^"]+)"|(\S+)/g;while((m=re.exec(q))){var t=tok(m[1]||m[2]).trim();if(!t)continue;if(m[1])out.push(t);else out=out.concat(t.split(" "))}return out.filter(Boolean)}
// Score of a story for the query: every word is required, but when no story has them all, stories missing one
// word (of three or more) are offered as close matches
function scoreOf(e,terms,phrase,need){var s=0,hits=0;for(var i=0;i<terms.length;i++){var t=terms[i];if(e._h.indexOf(t)<0)continue;hits++;s+=(e._t.indexOf(t)>-1?5:0)+(e._n.indexOf(t)>-1?6:0)+(e._s.indexOf(t)>-1?2:0)+1}if(hits<(need||terms.length))return-1;if(phrase&&e._t.indexOf(phrase)>-1)s+=4;if(e.rl==="core")s+=1;return s+hits*3}
function sxDate(e,which){return ts(which==="p"?(e.p||e.d):e.d)}
function searchCoverage(){
  if(!SX)return'<span class="spin" aria-hidden="true"></span>Loading the archive index…';
  if(SX.noIndex)return'<b>The archive index could not be loaded.</b> Results come only from the stories loaded on this device. <button type="button" class="linkbtn" id="sxRetry">Retry</button>';
  var all=SX.months.length,ok=SX.loaded.length,miss=SX.failed;
  var n=SX.list.length.toLocaleString("en-GB"),complete=all>0&&ok===all&&!miss.length;
  // "all" only when every month listed by the index has loaded and none failed
  var txt=complete?"Searched all "+all+" "+(all===1?"month":"months")+" of the archive · "+n+" stories ("+esc(SX.first)+" to "+esc(SX.last)+")":"Searched "+ok+"/"+all+" months · "+n+" of "+SX.total.toLocaleString("en-GB")+" stories"+(SX.rest.length||sxOld?" (older months loading…)":"");
  if(miss.length)txt+=' — <b class="bad">'+miss.length+" "+(miss.length===1?"index":"indexes")+" failed to load ("+esc(miss.join(", "))+"): results are incomplete.</b> "+(SX.retrying?'<span class="mute">Retrying…</span>':'<button type="button" class="linkbtn" id="sxRetry">Retry failed months</button>');
  if((SX.missing||[]).length)txt+=' <span class="mute">The archive has no record for '+plural(SX.missing.length,"day","days")+".</span>";
  return txt;
}
function sxOptions(sel,list,cur,anyLabel){$(sel).innerHTML='<option value="">'+esc(anyLabel)+"</option>"+list.map(function(o){return'<option value="'+esc(o[0])+'"'+(o[0]===cur?" selected":"")+">"+esc(o[1])+(o[2]!=null?" ("+o[2]+")":"")+"</option>"}).join("")}
// ---------- research tools: state in the address, history, quick chips, suggestions, highlighting, hubs ----------
var SF_KEYS=["k","rl","rt","l","src","when","sort"];
function sxState(){var p=new URLSearchParams();if(ui.qRaw)p.set("q",ui.qRaw);SF_KEYS.forEach(function(k){var v=ui.sf[k];if(v&&!(k==="sort"&&v==="rel"))p.set(k,v)});return p.toString()}
function sxSync(){if(ui.r.v!=="search"||ui.r.topic)return;var st=sxState(),h="#search"+(st?"?"+st:"");if(location.hash!==h){try{history.replaceState(null,"",h)}catch(e){}ui.r.p=st;G.sxApplied=st}}
function sxApply(qs){var p=new URLSearchParams(qs||"");ui.qRaw=(p.get("q")||"").slice(0,200);ui.q=norm(ui.qRaw);SF_KEYS.forEach(function(k){ui.sf[k]=(p.get(k)||(k==="sort"?"rel":"")).slice(0,80)});$("sq").value=ui.qRaw}
var HIST_KEY="dopGazette.searchHist.v1";
function histAll(){try{var v=JSON.parse(localStorage.getItem(HIST_KEY)||"[]");return Array.isArray(v)?v.filter(function(x){return typeof x==="string"&&x}).slice(0,8):[]}catch(e){return[]}}
function histAdd(q){q=String(q||"").trim();if(q.length<2)return;var a=histAll().filter(function(x){return x.toLowerCase()!==q.toLowerCase()});a.unshift(q.slice(0,120));try{localStorage.setItem(HIST_KEY,JSON.stringify(a.slice(0,8)))}catch(e){}}
function histClear(){try{localStorage.removeItem(HIST_KEY)}catch(e){}}
var QUICK=[["Interviews",{k:"Interview"}],["Behind the scenes",{k:"BTS"}],["Lighting",{rt:"rt:lighting"}],["Lenses",{rt:"rt:lens"}],["Film stock",{rt:"rt:film-stock"}],["Color",{rt:"rt:color"}],["Camera movement",{rt:"rt:movement"}],["Past 7 days",{when:"7"}]];
function topicLabel(t){var p=String(t||"").split(":");return p[0]==="tg"?(TECH_LABEL[p[1]]||p[1]):(RESEARCH_LABEL[p[1]]||p[1])}
function sfLabel(k,v){if(k==="k"){var c=CATS.filter(function(c){return c[2]===v})[0];return c?c[1]:v}if(k==="rl")return RELEVANCE_LABEL[v]||v;if(k==="rt")return topicLabel(v);if(k==="l")return LANG[v]||v;if(k==="when")return"Past "+v+" days";if(k==="sort")return v==="p"?"Newest published":"Newest collected";return v}
// Suggestions: cinematographers (watchlist and every name in the index), research topics, gear tags, sources
var SUG=null,SUGn=-1;
function sugBuild(){
  var n=SX?SX.list.length:0;if(SUG&&SUGn===n)return SUG;SUGn=n;
  var dc={},sc={};(SX?SX.list:[]).forEach(function(e){(e.n||[]).forEach(function(x){dc[x]=(dc[x]||0)+1});if(e.s)sc[e.s]=(sc[e.s]||0)+1});
  wlNames().forEach(function(w){if(!/^[a-z-]{2,5}:/.test(w.name))dc[w.name]=dc[w.name]||0});
  SUG=Object.keys(dc).map(function(x){return{t:"DoP",l:x,n:dc[x],q:x}})
    .concat(RESEARCH.map(function(r){return{t:"Topic",l:r[1],rt:"rt:"+r[0]}}),TECH_TAGS.filter(function(t){return t[0]!=="dop"}).map(function(t){return{t:"Gear",l:t[1],rt:"tg:"+t[0]}}))
    .concat(Object.keys(sc).map(function(x){return{t:"Source",l:x,n:sc[x],src:x}}));
  SUG.forEach(function(o){o._k=tok(o.l)});
  return SUG;
}
function sugFor(q){var n=tok(q).trim();if(n.length<2)return[];var rank={Topic:0,Gear:1,DoP:2,Source:3};return sugBuild().filter(function(o){return o._k.indexOf(" "+n)>-1}).sort(function(a,b){return rank[a.t]-rank[b.t]||(b.n||0)-(a.n||0)||a.l.localeCompare(b.l)}).slice(0,8)}
function quickHTML(){
  var h=histAll(),f=ui.sf;
  return QUICK.map(function(c){var k=Object.keys(c[1])[0],on=f[k]===c[1][k];return'<button type="button" class="pill" data-qk="'+esc(k)+'" data-qv="'+esc(c[1][k])+'" aria-pressed="'+on+'">'+esc(c[0])+"</button>"}).join("")+(h.length&&!ui.qRaw?'<span class="sx-hist"><span class="mute">Recent:</span> '+h.map(function(q){return'<button type="button" class="linkbtn" data-hq="'+esc(q)+'">'+esc(q)+"</button>"}).join(" · ")+' <button type="button" class="linkbtn mute" id="sxHistClear">Clear history</button></span>':"");
}
// Marks the query words in titles and snippets, accent-insensitively ("lubezki" marks "Lubezki" and "Lubézki")
function hlEl(el,terms){
  if(!terms.length)return;
  var walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),nodes=[],nd;while((nd=walk.nextNode()))nodes.push(nd);
  nodes.forEach(function(node){
    var s=node.data,ns="",map=[];
    for(var i=0;i<s.length;i++){var c=norm(s[i]).replace(/[^\p{L}\p{N}]/gu," ");ns+=(c[0]||" ");map.push(i)}
    var R=[];terms.forEach(function(t){var from=0,k;while(t&&(k=ns.indexOf(t,from))>-1){var pre=k===0||ns[k-1]===" ";if(pre)R.push([k,k+t.length]);from=k+1}});
    if(!R.length)return;
    R.sort(function(a,b){return a[0]-b[0]});var M=[];R.forEach(function(r){var l=M[M.length-1];if(l&&r[0]<=l[1])l[1]=Math.max(l[1],r[1]);else M.push(r.slice())});
    var fr=document.createDocumentFragment(),pos=0;
    M.forEach(function(r){fr.appendChild(document.createTextNode(s.slice(pos,r[0])));var mk=document.createElement("mark");mk.textContent=s.slice(r[0],r[1]);fr.appendChild(mk);pos=r[1]});
    fr.appendChild(document.createTextNode(s.slice(pos)));node.parentNode.replaceChild(fr,node);
  });
}
function renderSearch(){
  // The address decides the state when it carries one (#search?…, #topic-…); typing updates the address
  if(ui.r.topic){if(G.sxTopic!==ui.r.topic){G.sxTopic=ui.r.topic;G.sxApplied=null;sxApply("rt="+encodeURIComponent(ui.r.topic))}}
  else{if(G.sxTopic){G.sxTopic="";if(ui.r.p==null)sxApply("")}if(ui.r.p!=null&&ui.r.p!==G.sxApplied){G.sxApplied=ui.r.p;sxApply(ui.r.p)}}
  var hub=ui.r.topic;
  $("searchH1").textContent=hub?(hub.indexOf("tg:")===0?"Gear: ":"")+topicLabel(hub):"Search";
  $("sxHub").hidden=!hub;
  loadSearchIndex();
  $("searchNote").innerHTML=searchCoverage();
  var f=ui.sf,terms=parseQuery(ui.qRaw||""),phrase=terms.length>1?tok(String(ui.qRaw||"").replace(/"/g,"")).trim():"";
  // Pool: the archive index, plus any story loaded on this device that the index does not have yet
  var pool=SX?SX.list.slice():[],inPool=new Set(pool.map(function(e){return e.id}));
  feedAll().forEach(function(x){if(!inPool.has(x.id)){var e={id:x.id,t:x.t,te:x.te,x:x.xe||x.x,s:x.s||x.d,n:x.n,k:x.k||"News",l:x.l!=="en"?x.l:"",p:(x.p||"").slice(0,10),d:dayKey(ft(x)),tg:x.tg,rl:"",tr:0};e._h=sxHay(e);e._t=tok((e.t||"")+" "+(e.te||""));e._n=tok((e.n||[]).join(" "));e._s=tok(e.s);pool.push(e)}});
  // Filter options from what is actually there
  var cnt=function(key,arr){var c={};pool.forEach(function(e){(arr?(e[key]||[]):[e[key]]).forEach(function(v){if(v)c[v]=(c[v]||0)+1})});return c};
  var kc=cnt("k"),lc=cnt("l"),sc=cnt("s"),rc=cnt("rt",true),gc=cnt("tg",true),vc=cnt("rl");
  sxOptions("sfK",CATS.filter(function(c){return kc[c[2]]}).map(function(c){return[c[2],c[1],kc[c[2]]]}),f.k,"All types");
  sxOptions("sfRl",RELEVANCE.filter(function(r){return vc[r[0]]}).map(function(r){return[r[0],r[1],vc[r[0]]]}),f.rl,"Any relevance");
  sxOptions("sfRt",RESEARCH.filter(function(r){return rc[r[0]]}).map(function(r){return["rt:"+r[0],r[1],rc[r[0]]]}).concat(TECH_TAGS.filter(function(t){return gc[t[0]]&&t[0]!=="dop"}).map(function(t){return["tg:"+t[0],"Gear · "+t[1],gc[t[0]]]})),f.rt,"Any topic");
  sxOptions("sfL",[["en","English"]].concat(Object.keys(lc).sort(function(a,b){return lc[b]-lc[a]}).map(function(l){return[l,LANG[l]||l,lc[l]]})),f.l,"Any language");
  sxOptions("sfSrc",Object.keys(sc).sort(function(a,b){return sc[b]-sc[a]||a.localeCompare(b)}).map(function(s){return[s,s,sc[s]]}),f.src,"Any source");
  $("sfWhen").value=f.when;$("sfSort").value=f.sort;
  var active=terms.length||f.k||f.rl||f.rt||f.l||f.src||f.when;
  var act=SF_KEYS.filter(function(k){return f[k]&&!(k==="sort"&&f[k]==="rel")});
  $("sfN").textContent=act.length?"("+act.length+" active)":"";
  $("sxActive").innerHTML=act.length?act.map(function(k){return'<button type="button" class="chip-x" data-sfx="'+k+'" aria-label="Remove filter: '+esc(sfLabel(k,f[k]))+'">'+esc(sfLabel(k,f[k]))+" ✕</button>"}).join("")+'<button type="button" class="linkbtn" id="sfClear">Clear all</button>':"";
  $("sxQuick").innerHTML=quickHTML();
  if(hub){var hc={};pool.forEach(function(e){(e.rt||[]).forEach(function(k){hc["rt:"+k]=(hc["rt:"+k]||0)+1});(e.tg||[]).forEach(function(k){hc["tg:"+k]=(hc["tg:"+k]||0)+1})});
    $("sxHub").innerHTML='<p class="hub-k">Gear &amp; craft hub · every story in the archive labelled <b>'+esc(topicLabel(hub))+'</b> (labels are automatic: check the source)</p>'+[["Craft topics",RESEARCH.map(function(r){return"rt:"+r[0]})],["Gear",TECH_TAGS.filter(function(t){return t[0]!=="dop"}).map(function(t){return"tg:"+t[0]})]].map(function(g){var ks=g[1].filter(function(k){return hc[k]});return ks.length?'<nav class="hub-tags" aria-label="'+g[0]+'"><span class="hub-g">'+g[0]+"</span>"+ks.map(function(k){var a=k.split(":");return'<a class="lab'+(k===hub?" on":"")+'" href="#topic-'+a[0]+"-"+a[1]+'"'+(k===hub?' aria-current="page"':"")+">"+esc(topicLabel(k))+' <span class="n">'+hc[k]+"</span></a>"}).join("")+"</nav>":""}).join("")}
  sxSync();
  if(!active){$("searchCount").textContent="";$("searchBody").innerHTML='<p class="empty">Type a cinematographer, director, film, technique or source, or pick a filter to browse the archive by type, topic, language or source. Use "quotes" for an exact phrase.</p>';return}
  var since=f.when?Date.now()-{"7":7,"30":30,"365":365}[f.when]*864e5:0;
  var R=[],need=terms.length,close=false;
  function collect(){pool.forEach(function(e){
    if(f.k&&e.k!==f.k)return;if(f.rl&&e.rl!==f.rl)return;if(f.src&&e.s!==f.src)return;
    if(f.l&&(f.l==="en"?!!e.l&&e.l!=="en":e.l!==f.l))return;
    if(f.rt){var p=f.rt.split(":");if(((p[0]==="rt"?e.rt:e.tg)||[]).indexOf(p[1])<0)return}
    if(since&&sxDate(e,"p")<since)return;
    var sc2=terms.length?scoreOf(e,terms,phrase,need):0;if(sc2<0)return;
    R.push({e:e,s:sc2});
  })}
  collect();
  if(!R.length&&terms.length>=3){need=terms.length-1;close=true;collect()}
  var by=f.sort==="p"?function(a,b){return sxDate(b.e,"p")-sxDate(a.e,"p")}:f.sort==="d"?function(a,b){return sxDate(b.e,"d")-sxDate(a.e,"d")}:function(a,b){return b.s-a.s||sxDate(b.e,"p")-sxDate(a.e,"p")};
  R.sort(by);
  var A=terms.length?D.arts.filter(function(a){var h=tok([a.dop,a.title,a.work,a.source,a.dek,(a.points||[]).join(" ")].join(" "));return terms.every(function(t){return h.indexOf(t)>-1})}):[];
  var FF=terms.length?festFilms().filter(function(h){var x=h.f,hh=tok([x.t,x.o,(x.dir||[]).join(" "),(x.dop||[]).join(" "),(x.g||[]).join(" "),h.e.name].join(" "));return terms.every(function(t){return hh.indexOf(t)>-1})}).slice(0,40):[];
  var FN=terms.length?filmAll().filter(function(x){var hh=tok(fhay(x));return terms.every(function(t){return hh.indexOf(t)>-1})}):[];
  var partial=SX&&(SX.failed.length||SX.rest.length||SX.noIndex);
  $("searchCount").textContent=plural(R.length,"story","stories")+(partial?" so far":"")+(FF.length?", "+plural(FF.length,"festival film","festival films"):"")+(FN.length?", "+plural(FN.length,"film news story","film news stories"):"")+(A.length?", "+plural(A.length,"pick","picks"):"");
  var closeNote=close&&R.length?'<p class="sm">No story has every word; these have all but one.</p>':"";
  var shown=closeNote+R.slice(0,ui.slim).map(function(r){return sxRow(sxItem(r.e),r.e)}).join("");
  var more=R.length>ui.slim?'<button type="button" class="more-btn" id="sxMore">Show '+Math.min(SPAGE,R.length-ui.slim)+" more of "+(R.length-ui.slim)+"</button>":"";
  var ff=FF.length?'<h2 class="box-h mt"><span>At the festivals &amp; awards</span></h2><ul class="films">'+FF.map(function(h){var x=h.f;return'<li class="film'+((x.won||[]).length?" won":"")+'">'+posterHTML(x)+'<div class="fb"><h3>'+esc(x.t)+(x.o?'<span class="orig">'+esc(x.o)+"</span>":"")+"</h3>"+genreHTML(x)+'<div class="cr"><span><em>Festival</em><a href="#festival-'+esc(h.e.id)+'">'+esc(fShort(h.e))+"</a></span>"+((x.dir||[]).length?"<span><em>Director</em>"+esc(x.dir.join(", "))+"</span>":"")+"<span><em>Cinematographer</em>"+((x.dop||[]).length?dopLinks(x.dop):'<span class="na">not listed</span>')+"</span></div></div></li>"}).join("")+"</ul>":"";
  // Entities first (cinematographers, techniques, equipment, films, festivals, sources), then the stories;
  // "Did you mean" when the spelling is close to a known name; related searches from synonyms
  var ent=ui.qRaw?entityGroupsHTML(ui.qRaw):"",dym=ui.qRaw&&R.length<3?didYouMean(ui.qRaw):"",rel=ui.qRaw?relatedSearches(ui.qRaw):[];
  var aids=(dym?'<p class="sx-dym">Did you mean <button type="button" class="linkbtn" data-hq="'+esc(dym)+'">'+esc(dym)+"</button>?</p>":"")+(rel.length?'<p class="sx-rel"><span class="mute">Related searches:</span> '+rel.map(function(w){return'<button type="button" class="linkbtn" data-hq="'+esc(w)+'">'+esc(w)+"</button>"}).join(" · ")+"</p>":"");
  $("searchBody").innerHTML=aids+ent+(R.length?'<h2 class="box-h mt"><span>Stories</span></h2><div class="sx-list">'+shown+"</div>"+more:'<p class="empty">No stories match'+(partial?" in the part of the archive loaded so far":"")+". Try fewer words or remove a filter.</p>")+ff+(FN.length?'<h2 class="box-h mt"><span>Film News</span><a href="#film">All ›</a></h2>'+FN.slice(0,30).map(function(x){return rowHTML(x,true,true)}).join(""):"")+(A.length?'<h2 class="box-h mt"><span>Editor\'s Picks (Archived)</span></h2>'+A.map(pickRow).join(""):"");
  $("searchBody").querySelectorAll(".sx-list h3, .sx-list .x").forEach(function(el){hlEl(el,terms)});
}
// A result row: the usual story row, plus the research labels from the index (marked as automatic)
function sxRow(x,e){
  var html=rowHTML(x,true,false),lab=[];
  if(e.rl)lab.push('<span class="lab rl-'+esc(e.rl)+'">'+esc(RELEVANCE_LABEL[e.rl])+"</span>");
  // Automatic labels with little evidence behind them (found only by a search engine, no type word, no DoP named)
  // Why the story is here: what matched (no score). Few signals: marked as unverified labels
  var W={"src-core":"cinematography source","src-craft":"craft source","src-tech":"gear source","src-film":"film press source",type:"type word in the headline",dop:"cinematographer named",term:"cinematography term",topic:"technical topic",manual:"corrected by hand",search:"found by a search engine"};
  if(e.rv)lab.push('<span class="lab dim" title="Only weak signals matched: check the source">Unverified labels</span>');
  if(e.why&&e.why.length)lab.push('<span class="lab dim why" title="Why this story is in the archive">Why: '+esc(e.why.map(function(w){return W[w]||w}).join(", "))+"</span>");
  (e.rt||[]).slice(0,4).forEach(function(k){if(RESEARCH_LABEL[k])lab.push('<a class="lab" href="#topic-rt-'+esc(k)+'">'+esc(RESEARCH_LABEL[k])+"</a>")});
  if(e.p&&e.d&&e.p!==e.d)lab.push('<span class="lab dim" title="Publication date from the source; archive date is when the gatherer found it">Published '+esc(dmy(new Date(e.p+"T12:00:00")))+" · collected "+esc(dmy(new Date(e.d+"T12:00:00")))+"</span>");
  if(!lab.length)return html;
  return html.replace(/<\/article>$/,'<div class="labs" title="Labels inferred automatically from the title, snippet and source">'+lab.join("")+'<span class="lab dim">auto</span></div></article>');
}

export { SF_KEYS, sxState, sxSync, sxApply, histAll, histAdd, histClear, QUICK, topicLabel, sugFor, hlEl, SX, sxP, sxOld, SPAGE, RESEARCH, RESEARCH_LABEL, RELEVANCE, RELEVANCE_LABEL, TIER_LABEL, sxHay, addSx, sxMonth, loadSearchIndex, loadOlderSearch, retrySearch, sxItem, parseQuery, scoreOf, sxDate, searchCoverage, sxOptions, renderSearch, sxRow };
