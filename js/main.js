// main.js: Entry point: event listeners and controls, install prompt, then the first route and data load.
// ES module, loaded by index.html without a build step.
import { COLL_SUGGEST, collAll, collAdd, collToggle, collDelete, collMerge, addRef, rhistClear, META_KEY, metaAll, metaClean, metaPut, BK_EXPORTED_KEY, BK_REMIND_KEY, followed, mergeFollowed, toggleFollow, $, ADMIN_KEY, ALL, BK_VERSION, D, G, PAGE, POLL_MS, applyAdmin, bkCheck, bkMsg, dayKey, dayPromises, esc, fhay, isSaved, lastPoll, loadAll, loaded, norm, offerUpdate, plural, poll, reduce, safeUrl, saved, slug, storeSaved, toast, toggleSave, ts, ui, wlFind } from "./state.js";
import { loadKB } from "./research.js";
import { refresh, renderChrome, renderNav, renderTicker, renderView, route, viewOf } from "./router.js";
import { listSource, loadDay, olderDayKeys, renderList, homeAll, renderHome } from "./feed.js";
import { issueUrl, renderWatchPanel } from "./watchlist.js";
import { renderArchive } from "./archive.js";
import { RELEVANCE, RELEVANCE_LABEL, RESEARCH, RESEARCH_LABEL, SPAGE, histAdd, histClear, loadOlderSearch, loadSearchIndex, renderSearch, retrySearch, sugFor } from "./search.js";
import { renderAwardsNews, renderFestivals } from "./festivals.js";
import { loadText, rdItem, rdMem, rdShowTr, rdSet, rdProgress, rdStep } from "./reader.js";
import { POS_KEY, RATES, epById, fmtT, pl, plClose, plErr, plRestore, plSavePos, plSkip, plSync, plTimes, playEp, posAll, posPut, renderPods, renderReels, rl, rlClose, rlGo, rlPlay, rlSetMode, rlShowMore, rlStage } from "./media.js";
import { renderSaved } from "./sources.js";

document.addEventListener("click",function(e){if(e.target&&e.target.id==="awMore"){G.awAll=true;renderAwardsNews()}});
RESEARCH.forEach(function(r){RESEARCH_LABEL[r[0]]=r[1]});RELEVANCE.forEach(function(r){RELEVANCE_LABEL[r[0]]=r[1]});
ui.sf={k:"",rl:"",rt:"",l:"",src:"",when:"",sort:"rel"};ui.slim=SPAGE;
window.addEventListener("hashchange",function(){route(false)});

/* ---------- controls ---------- */
function onChip(id,attr,fn){$(id).addEventListener("click",function(e){var b=e.target.closest("button["+attr+"]");if(b){fn(b.getAttribute(attr));renderView()}})}
onChip("langChips","data-lang",function(v){ui.lang=v;ui.lim=PAGE});
onChip("techChips","data-tg",function(v){ui.tg=v;ui.lim=PAGE});
onChip("podChips","data-pf",function(v){ui.pf=v;ui.plim=PAGE});
onChip("festTier","data-ft",function(v){G.festTier=v});
$("pq").addEventListener("input",function(e){ui.pq=norm(e.target.value.trim());ui.plim=PAGE;renderPods()});
$("podMore").addEventListener("click",function(){
  var b=$("podMore"),older=olderDayKeys();
  if(b.textContent==="Show more"){ui.plim+=PAGE;renderPods();return}
  if(older.length){b.disabled=true;b.textContent="Loading…";loadDay(older[0]).then(function(){if(ui.r.v==="pods")renderPods()})}
});
// Videos controls (grid and theater)
$("rlChips").addEventListener("click",function(e){var b=e.target.closest("button[data-rf]");if(!b)return;rl.filter=b.getAttribute("data-rf");rl.sig="";rl.cur=rl.mode==="theater"?0:-1;renderReels("")});
$("rlGrid").addEventListener("click",function(){rlSetMode("grid")});
$("rlTheater").addEventListener("click",function(){rlSetMode("theater")});
$("rlMore").addEventListener("click",rlShowMore);
$("rlFeed").addEventListener("click",function(e){var b=e.target.closest("button[data-rgo]");if(!b)return;rlPlay(+b.getAttribute("data-rgo"))});
$("rlStage").addEventListener("click",function(e){
  if(e.target.closest("button[data-rplay]")){rlStage(true);return}
  var b=e.target.closest("button[data-rstep]");if(b)rlGo(+b.getAttribute("data-rstep"));
});
document.addEventListener("keydown",function(e){
  if(ui.r.v!=="reels"||rl.mode!=="theater"||e.altKey||e.ctrlKey||e.metaKey)return;
  var tg=e.target&&e.target.tagName;if(tg==="INPUT"||tg==="TEXTAREA"||tg==="SELECT")return;
  var k=e.key;
  if(k==="j"||k==="ArrowRight"){e.preventDefault();rlGo(1)}
  else if(k==="k"||k==="ArrowLeft"){e.preventDefault();rlGo(-1)}
  else if(k==="Escape"){e.preventDefault();rlClose()}
});
// Player controls
(function(){
  var a=$("plAudio");
  $("plPlay").addEventListener("click",function(){if(!pl.x)return;if(a.paused){if(pl.seekTo&&!a.currentTime&&a.readyState<1)a.preload="metadata";a.play().catch(plErr)}else a.pause()});
  $("plBack").addEventListener("click",function(){plSkip(-15)});
  $("plFwd").addEventListener("click",function(){plSkip(30)});
  $("plClose").addEventListener("click",plClose);
  $("plRate").addEventListener("click",function(){pl.rate=RATES[(RATES.indexOf(pl.rate)+1)%RATES.length];a.playbackRate=pl.rate;$("plRate").textContent=pl.rate+"×";$("plRate").setAttribute("aria-label","Playback speed: "+pl.rate+"×")});
  var r=$("plRange");
  r.addEventListener("input",function(){pl.drag=true;var d=a.duration||0;if(d)$("plCur").textContent=fmtT(r.value/1000*d)});
  r.addEventListener("change",function(){pl.drag=false;var d=a.duration||0;if(d){a.currentTime=r.value/1000*d;plTimes()}});
  a.addEventListener("loadedmetadata",function(){if(pl.seekTo){try{a.currentTime=pl.seekTo}catch(e){}pl.seekTo=0}plTimes()});
  a.addEventListener("timeupdate",function(){plTimes();if(pl.x&&Date.now()-pl.saved>5000){pl.saved=Date.now();plSavePos()}});
  a.addEventListener("play",plSync);
  a.addEventListener("pause",function(){plSavePos();plSync();if(ui.r.v==="pods")renderPods()});
  a.addEventListener("ended",function(){if(pl.x)posPut(pl.x.id,a.duration||0,a.duration||0,true);plSync();if(ui.r.v==="pods")renderPods()});
  a.addEventListener("error",function(){if(pl.x&&a.getAttribute("src"))plErr(new Error("media"));plSync()});
  document.addEventListener("visibilitychange",function(){if(document.hidden)plSavePos()});
  window.addEventListener("pagehide",plSavePos);
})();
onChip("aMode","data-am",function(v){ui.amode=v});
onChip("archiveNav","data-amon",function(v){ui.amon=v});
// Filters, sort, paging and retry on the Search page
["sfK","sfRl","sfRt","sfL","sfSrc","sfWhen","sfSort"].forEach(function(id){$(id).addEventListener("change",function(e){var k={sfK:"k",sfRl:"rl",sfRt:"rt",sfL:"l",sfSrc:"src",sfWhen:"when",sfSort:"sort"}[id];ui.sf[k]=e.target.value;ui.slim=SPAGE;loadSearchIndex().then(function(){loadOlderSearch()});goSearch()})});
// Active filter chips (✕ removes one), Clear all, quick chips and recent searches
$("v-search").addEventListener("click",function(e){
  var t=e.target.closest("button");if(!t)return;
  if(t.id==="sfClear"){ui.sf={k:"",rl:"",rt:"",l:"",src:"",when:"",sort:ui.sf.sort};ui.slim=SPAGE;goSearch();return}
  if(t.id==="sxHistClear"){histClear();renderSearch();return}
  var k=t.getAttribute("data-sfx");if(k){ui.sf[k]=k==="sort"?"rel":"";ui.slim=SPAGE;goSearch();return}
  k=t.getAttribute("data-qk");if(k){var v=t.getAttribute("data-qv");ui.sf[k]=ui.sf[k]===v?"":v;ui.slim=SPAGE;goSearch();return}
  var hq=t.getAttribute("data-hq");if(hq!=null){$("sq").value=hq;onSearch({target:$("sq")});return}
  var ss=t.getAttribute("data-sxsrc");if(ss){ui.sf.src=ss;ui.slim=SPAGE;goSearch();return}
});
// From a hub (#topic-…) a filter change turns it into an ordinary search with the same filters
function goSearch(){if(ui.r.topic){ui.r={v:"search",p:null};try{history.replaceState(null,"","#search")}catch(e){}G.sxTopic=""}renderSearch()}
// Suggestions under the search box: ↑/↓ to move, Enter to pick, Esc to close
var sug={L:[],i:-1};
function sugShow(){
  var box=$("sqSug"),q=$("sq").value;sug.L=sugFor(q);sug.i=-1;
  if(!sug.L.length||document.activeElement!==$("sq")){box.hidden=true;$("sq").setAttribute("aria-expanded","false");box.innerHTML="";return}
  box.innerHTML=sug.L.map(function(o,i){return'<li role="option" id="sqo'+i+'" data-i="'+i+'" aria-selected="false"><span>'+esc(o.l)+'</span><em>'+esc(o.t)+(o.n?" · "+o.n:"")+"</em></li>"}).join("");
  box.hidden=false;$("sq").setAttribute("aria-expanded","true");
}
function sugHide(){$("sqSug").hidden=true;$("sq").setAttribute("aria-expanded","false");$("sq").removeAttribute("aria-activedescendant");sug.i=-1}
function sugMove(d){if(!sug.L.length)return;sug.i=(sug.i+d+sug.L.length)%sug.L.length;$("sqSug").querySelectorAll("li").forEach(function(li,i){li.setAttribute("aria-selected",String(i===sug.i))});$("sq").setAttribute("aria-activedescendant","sqo"+sug.i)}
function sugPick(i){
  var o=sug.L[i];if(!o)return;sugHide();
  if(o.rt){ui.sf.rt=o.rt;$("sq").value="";}else if(o.src){ui.sf.src=o.src;$("sq").value="";}else $("sq").value=o.q;
  onSearch({target:$("sq")});histAdd(o.l);
}
$("sq").addEventListener("keydown",function(e){
  if(e.key==="ArrowDown"){if($("sqSug").hidden)sugShow();e.preventDefault();sugMove(1)}
  else if(e.key==="ArrowUp"){e.preventDefault();sugMove(-1)}
  else if(e.key==="Enter"){if(sug.i>-1&&!$("sqSug").hidden){e.preventDefault();sugPick(sug.i)}else{sugHide();histAdd($("sq").value)}}
  else if(e.key==="Escape"){if(!$("sqSug").hidden){e.preventDefault();sugHide()}}
});
$("sq").addEventListener("blur",function(){setTimeout(sugHide,150);if(ui.r.v==="search")histAdd($("sq").value)});
$("sqSug").addEventListener("mousedown",function(e){var li=e.target.closest("li[data-i]");if(li){e.preventDefault();sugPick(+li.getAttribute("data-i"))}});
// "/" anywhere (outside a text field) jumps to Search
document.addEventListener("keydown",function(e){if(e.key!=="/"||e.ctrlKey||e.metaKey||e.altKey)return;var tg=e.target&&e.target.tagName;if(tg==="INPUT"||tg==="TEXTAREA"||tg==="SELECT"||(e.target&&e.target.isContentEditable))return;e.preventDefault();if(ui.r.v!=="search")location.hash="search";setTimeout(function(){$("sq").focus()},50)});
document.addEventListener("click",function(e){if(e.target.id==="sxMore"){ui.slim+=SPAGE;renderSearch()}else if(e.target.id==="sxRetry")retrySearch()});
function onSearch(e){
  var raw=e.target.value;ui.q=norm(raw.trim());ui.qRaw=raw.trim();ui.slim=SPAGE;
  loadSearchIndex().then(function(){if(ui.q)loadOlderSearch()});
  if(ui.r.v!=="search"){if(ui.q)location.hash="search"}else goSearch();
  sugShow();
}
$("sq").addEventListener("input",onSearch);
// Links carrying data-sq open Search with that query (e.g. "Search all" on a DoP page)
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[data-sq]");if(!a)return;var q=a.getAttribute("data-sq");setTimeout(function(){$("sq").value=q;onSearch({target:$("sq")})},0)});
$("lq").addEventListener("input",function(e){ui.lq=norm(e.target.value.trim());ui.lim=PAGE;renderList(ui.r)});
$("aq").addEventListener("input",function(e){ui.aq=norm(e.target.value.trim());renderArchive()});
$("wq").addEventListener("input",function(e){ui.wq=norm(e.target.value.trim());renderWatchPanel()});
document.addEventListener("submit",function(e){
  if(!e.target||e.target.id!=="addForm")return;
  e.preventDefault();
  var name=$("addName").value.replace(/\s+/g," ").trim(),hints=$("addHints").value.replace(/\s+/g," ").trim(),msg=$("addMsg");
  msg.hidden=false;
  if(name.length<3||name.length>60||/https?:|www\.|@/.test(name)){msg.className="msg bad";msg.textContent="Enter a name of 3 to 60 characters.";return}
  var w=wlFind(name);
  if(w){msg.className="msg";msg.innerHTML=esc(w.name)+' is already tracked. <a href="#dop-'+slug(w.name)+'">See their stories ›</a>';return}
  var url=issueUrl("add",name,hints),win=window.open(url,"_blank");
  if(win){try{win.opener=null}catch(err){}}
  msg.className="msg ok";
  msg.innerHTML=(win?"A GitHub issue for "+esc(name)+" opened in a new tab. Click <b>Create</b> there; the name shows up in this list within a few minutes.":'Your browser blocked the new tab: <a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">open the GitHub issue</a>, then click Create.');
  $("addName").value="";$("addHints").value="";
});
// Saved: search, tag filter, notes and tags, Markdown export
$("svq").addEventListener("input",function(e){ui.svq=e.target.value;renderSaved()});
$("v-saved").addEventListener("click",function(e){
  var b=e.target.closest("button");if(!b)return;
  var t=b.getAttribute("data-svtag");if(t!=null){ui.svtag=ui.svtag===t?"":t;renderSaved();return}
  var k=b.getAttribute("data-svmeta");if(k){var f=b.closest("form");metaPut(k,{note:f.querySelector("textarea").value,tags:f.querySelector("input[type=text]").value.split(","),hl:(metaAll()[k]||{}).hl});renderSaved();return}
  if(b.id==="svMd")exportMarkdown();
  if(b.hasAttribute("data-coll")){ui.svcoll=b.getAttribute("data-coll");renderSaved();return}
  var cd=b.getAttribute("data-colldel");if(cd){var c=collAll().filter(function(x){return x.id===cd})[0];if(c&&b.getAttribute("data-sure")==="1"){collDelete(cd);if(ui.svcoll===cd)ui.svcoll="";renderSaved()}else{b.setAttribute("data-sure","1");b.textContent="Delete?";setTimeout(function(){if(b.isConnected){b.removeAttribute("data-sure");b.textContent="✕"}},3000)}return}
  var cn=b.getAttribute("data-collnew");if(cn){var nc=collAdd(cn);if(nc)ui.svcoll=nc.id;renderSaved();return}
  var ur=b.getAttribute("data-unref");if(ur){var i=saved.findIndex(function(x){return x.kind==="r"&&x.id===ur});if(i>-1){saved.splice(i,1);storeSaved();G.navSig="";renderNav();renderSaved()}return}
  var uh=b.getAttribute("data-unhl");if(uh){var m=metaAll()[uh]||{},hl=(m.hl||[]).slice();hl.splice(+b.getAttribute("data-i"),1);metaPut(uh,{note:m.note,tags:m.tags,hl:hl});renderSaved();return}
  if(b.id==="mrHistClear"){rhistClear();renderSaved();return}
});
// Collection boxes on a saved item; new collection and reference forms
$("v-saved").addEventListener("change",function(e){var c=e.target.closest("input[data-collbox]");if(!c)return;collToggle(c.getAttribute("data-collbox"),c.getAttribute("data-key"),c.checked)});
$("v-saved").addEventListener("submit",function(e){
  e.preventDefault();var f=e.target,k=f.getAttribute("data-form");
  if(k==="coll"){var c=collAdd(f.querySelector("input").value);if(c)ui.svcoll=c.id;renderSaved()}
  else if(k==="ref"){var r=addRef(f.elements.t.value,f.elements.u.value,f.elements.n.value);if(r){G.navSig="";renderNav();renderSaved()}else toast("Add a title or a link (https://…)")}
});
function exportMarkdown(){
  var ma=metaAll(),L=["# The DoP Gazette: saved stories","","Exported "+new Date().toISOString().slice(0,10)+" · "+plural(saved.length,"item","items"),""];
  saved.forEach(function(s){var m=ma[s.kind+":"+s.id]||{},u=safeUrl(s.u),t=(s.te||s.t||"").replace(/[\[\]]/g,"");L.push("- "+(u?"["+t+"]("+u+")":t)+(s.s?" · "+s.s:"")+(s.p?" · "+String(s.p).slice(0,10):""));if(m.tags&&m.tags.length)L.push("  - Tags: "+m.tags.join(", "));if(m.note)L.push("  - Note: "+m.note.replace(/\s*\n\s*/g," "));(m.hl||[]).forEach(function(h){L.push("  - Highlight: “"+h.replace(/\s+/g," ")+"”")});var cs=collAll().filter(function(c){return c.items.indexOf(s.kind+":"+s.id)>-1}).map(function(c){return c.name});if(cs.length)L.push("  - Collections: "+cs.join(", "))});
  var blob=new Blob([L.join("\n")+"\n"],{type:"text/markdown"}),a=document.createElement("a");
  a.href=URL.createObjectURL(blob);a.download="dop-gazette-saved-"+dayKey(Date.now())+".md";document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1000);
}
// Reader: text size, page colour, progress bar, J / K / S / Esc
$("v-read").addEventListener("click",function(e){var b=e.target.closest("button[data-rfs],button[data-rth]");if(!b)return;if(b.hasAttribute("data-rfs"))rdSet("fs",+b.getAttribute("data-rfs"));else rdSet("th",b.getAttribute("data-rth"))});
window.addEventListener("scroll",function(){if(ui.r.v==="read")rdProgress()},{passive:true});
window.addEventListener("hashchange",function(){setTimeout(rdProgress,0)});
document.addEventListener("keydown",function(e){
  if(ui.r.v!=="read"||e.altKey||e.ctrlKey||e.metaKey)return;
  var tg=e.target&&e.target.tagName;if(tg==="INPUT"||tg==="TEXTAREA"||tg==="SELECT"||(e.target&&e.target.isContentEditable))return;
  if(e.key==="j"){e.preventDefault();rdStep(1)}
  else if(e.key==="k"){e.preventDefault();rdStep(-1)}
  else if(e.key==="s"){var sb=document.querySelector("#readBox .actions [data-save]");if(sb){e.preventDefault();sb.click()}}
  else if(e.key==="Escape"){e.preventDefault();if(history.length>1)history.back();else location.hash=G.prevHash||"home"}
});
// DoP page: All / Articles / Videos / Podcasts
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("button[data-dtab]");if(!b)return;ui.dtab=b.getAttribute("data-dtab");ui.lim=PAGE;renderView()});
// (i) beside "Trending now": a tap opens or closes the explanation (hover and focus show it too)
$("leadRule").addEventListener("click",function(){var b=$("leadRule");b.setAttribute("aria-expanded",String(b.getAttribute("aria-expanded")!=="true"))});
// The research pages draw themselves again when the archive index or the knowledge base arrives
G.reRender=renderView;
// Reader highlights: select text in the article, then "Highlight" keeps the passage (up to 600 characters) with the
// saved story in My Research; the story is saved if it was not. Only the passages you choose are kept, in this browser.
function hlSel(){var s=window.getSelection&&window.getSelection();if(!s||s.isCollapsed||ui.r.v!=="read")return null;var a=s.anchorNode&&s.anchorNode.parentElement;if(!a||!a.closest("#rdBody"))return null;var t=String(s).replace(/\s+/g," ").trim();return t.length>=8?{t:t.slice(0,600),r:s.getRangeAt(0).getBoundingClientRect()}:null}
document.addEventListener("selectionchange",function(){var h=hlSel(),b=$("hlBtn");if(!h){if(!b.matches(":hover"))b.hidden=true;return}b.hidden=false;b.style.top=Math.max(8,h.r.top+window.scrollY-40)+"px";b.style.left=Math.max(8,Math.min(window.innerWidth-110,h.r.left+window.scrollX))+"px"});
$("hlBtn").addEventListener("mousedown",function(e){e.preventDefault()});
$("hlBtn").addEventListener("click",function(){var h=hlSel(),id=ui.r.p;$("hlBtn").hidden=true;if(!h||!id)return;if(!isSaved("f",id))toggleSave("f",id);var k="f:"+id,m=metaAll()[k]||{};metaPut(k,{note:m.note,tags:m.tags,hl:(m.hl||[]).concat([h.t])});G.navSig="";renderNav();var sb=document.querySelector("#readBox [data-save]");if(sb){sb.setAttribute("aria-pressed","true");sb.textContent="★ Saved"}toast("Highlight kept in My Research");window.getSelection().removeAllRanges()});
// Colour theme: System (follows the device) → Light → Dark, kept in this browser
var THEME_KEY="dopGazette.theme";
function themeShow(){var t=document.documentElement.getAttribute("data-theme")||"";$("themeLbl").textContent=t==="light"?"Light":t==="dark"?"Dark":"Auto";$("themeBtn").setAttribute("aria-label","Colour theme: "+(t||"system")+". Change")}
$("themeBtn").addEventListener("click",function(){var t=document.documentElement.getAttribute("data-theme")||"",n=t===""?"light":t==="light"?"dark":"";if(n)document.documentElement.setAttribute("data-theme",n);else document.documentElement.removeAttribute("data-theme");try{if(n)localStorage.setItem(THEME_KEY,n);else localStorage.removeItem(THEME_KEY)}catch(e){}themeShow()});
themeShow();
// Films directory: filter and Show more; knowledge base Retry
$("fq").addEventListener("input",function(e){ui.fq=e.target.value;ui.flim=60;renderView()});
document.addEventListener("click",function(e){var t=e.target;if(t.id==="flMore"){ui.flim=(ui.flim||60)+120;renderView()}else if(t.closest&&t.closest("[data-retry-kb]")){loadKB().then(renderView)}});
// Home: latest wire filter (All / Cinematography / Film news)
$("wireTabs").addEventListener("click",function(e){var b=e.target.closest("button[data-wire]");if(!b)return;ui.wire=b.getAttribute("data-wire");ui.hlim=0;renderHome()});
// Home: more stories, then older days from the archive
$("homeMore").addEventListener("click",function(){
  var n=homeAll().length,h=ui.hlim||12;
  if(n>h+4){ui.hlim=h+PAGE;renderHome();return}
  var older=olderDayKeys();if(!older.length)return;
  loadDay(older[0]).then(function(){ui.hlim=(ui.hlim||12)+PAGE;if(ui.r.v==="home")renderHome()});
  renderHome();
});
$("listMore").addEventListener("click",function(){
  var base=listSource(ui.r).filter(function(x){return(ui.lang===ALL||(x.l||"en")===ui.lang)&&(!ui.lq||fhay(x).indexOf(ui.lq)>-1)});
  if(base.length>ui.lim){ui.lim+=PAGE;renderList(ui.r);return}
  var older=olderDayKeys();if(!older.length)return;
  var k=older[0];
  loadDay(k).then(function(){ui.lim+=PAGE;if(viewOf(ui.r.v)==="list")renderList(ui.r)});
  renderList(ui.r);
});
document.addEventListener("click",function(e){
  var pb=e.target.closest("[data-play]");
  if(pb){var ex=epById(pb.getAttribute("data-play"));if(ex)playEp(ex);return}
  var rb=e.target.closest("button[data-rd]");
  if(rb){
    var x=rdItem;if(!x||x.id!==G.rdFor)return;
    if(rb.getAttribute("data-rd")==="retry"){delete rdMem[x.id];loadText(x,false)}
    else{G.rdShowOrig=!G.rdShowOrig;var r=rdMem[x.id];if(r&&r.hen)rdShowTr(x,r)}
    return;
  }
  var b=e.target.closest("button[data-save]");if(!b)return;
  var v=b.getAttribute("data-save"),i=v.indexOf(":"),kind=v.slice(0,i),id=v.slice(i+1);
  var on=toggleSave(kind,id);
  document.querySelectorAll('button[data-save="'+CSS.escape(v)+'"]').forEach(function(x){x.setAttribute("aria-pressed",String(on));x.textContent=x.classList.contains("rl-sv")?(on?"★":"☆"):(on?"★ Saved":"☆ Save")});
  if(ui.r.v==="saved")renderSaved();
  renderNav();// the count on Saved
});
document.addEventListener("toggle",function(e){
  var d=e.target;if(!d||d.tagName!=="DETAILS")return;
  var k=d.getAttribute("data-k");if(!k)return;
  if(d.open){ui.open.add(k);ui.shut.delete(k)}else{ui.open.delete(k);ui.shut.add(k)}
  var day=d.getAttribute("data-day");
  if(d.open&&day&&!D.fdays[day]&&!dayPromises[day])loadDay(day).then(function(){if(ui.r.v==="archive")renderArchive()});
},true);
// Broken images (blocked by the source, removed…): drop the frame, the story shows as text.
document.addEventListener("error",function(e){
  var img=e.target;if(!img||img.tagName!=="IMG")return;
  if(img.closest(".rd-text,.pod")){var fig=img.closest("figure");if(fig&&!fig.textContent.trim())fig.remove();else img.remove();return}
  if(img.classList.contains("ep-art")){var sp=document.createElement("span");sp.className="ep-art";img.replaceWith(sp);return}
  if(img.classList.contains("pst")){var ps=document.createElement("span");ps.className="pst none";ps.setAttribute("aria-hidden","true");img.replaceWith(ps);return}
  if(img.id==="plArt"){img.remove();return}
  if(img.closest(".reel")){img.style.visibility="hidden";return}
  var box=img.closest(".pic");if(!box)return;
  // A picture that fails to load is replaced by the drawn one
  var art=box.closest(".it"),g=box.getAttribute("data-gen");
  if(g){img.outerHTML=g;box.classList.add("g")}else{box.remove();if(art)art.classList.add("noimg")}
},true);
var tkEl=$("tk");
["mouseenter","focusin"].forEach(function(ev){tkEl.addEventListener(ev,function(){G.tkHold=true})});
["mouseleave","focusout"].forEach(function(ev){tkEl.addEventListener(ev,function(){G.tkHold=false})});
if(!reduce)setInterval(function(){if(G.tkHold||document.hidden)return;G.tkIdx++;renderTicker()},5000);
setInterval(renderChrome,30000);

/* ---------- install as an app ---------- */
window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();G.installEvt=e;$("install").hidden=false});
window.addEventListener("appinstalled",function(){G.installEvt=null;$("install").hidden=true;toast("DoP Gazette is installed on this device.")});
$("install").addEventListener("click",function(){
  if(!G.installEvt)return;
  G.installEvt.prompt();
  Promise.resolve(G.installEvt.userChoice).then(function(){G.installEvt=null;$("install").hidden=true},function(){});
});
// Registered on the live site (https); on localhost only with ?sw=1, so local edits are never hidden by a cached copy
if("serviceWorker" in navigator&&((location.protocol==="https:"&&location.hostname!=="localhost")||(location.hostname==="localhost"&&/[?&]sw=1\b/.test(location.search)))){
  // A new version of the site takes over in the background: offer a reload instead of waiting for the next visit
  var hadSW=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange",function(){if(hadSW)toast("The site was updated. Tap to reload.",function(){location.reload()})});
  window.addEventListener("load",function(){navigator.serviceWorker.register("sw.js").catch(function(){})});
}
$("errRetry").addEventListener("click",function(){var b=$("errRetry");b.disabled=true;b.textContent="Retrying…";loadAll().then(function(){b.disabled=false;b.textContent="Retry"})});
if("serviceWorker" in navigator)navigator.serviceWorker.addEventListener("message",function(e){var m=e.data||{};if(m.type==="data-updated"&&loaded&&D.fidx&&m.at&&m.at!==D.fidx.updatedAt)offerUpdate(null)});
setInterval(poll,POLL_MS);
document.addEventListener("visibilitychange",function(){if(!document.hidden&&Date.now()-lastPoll>120000)poll()});
window.addEventListener("online",function(){if(Date.now()-lastPoll>30000)poll()});
applyAdmin();
// --player-offset follows the podcast player's real height, so fixed items (the admin bar) sit above it
(function(){
  var pl=$("player"),root=document.documentElement;
  function upd(){root.style.setProperty("--player-offset",pl.hidden?"0px":Math.ceil(pl.getBoundingClientRect().height)+"px")}
  if(window.ResizeObserver)new ResizeObserver(upd).observe(pl);
  new MutationObserver(upd).observe(pl,{attributes:true,attributeFilter:["hidden"]});
  window.addEventListener("resize",upd);upd();
})();
document.addEventListener("click",function(e){if(!e.target.closest||!e.target.closest("#adminExit"))return;try{localStorage.removeItem(ADMIN_KEY)}catch(e){}G.admin=false;applyAdmin();G.navSig="";refresh();toast("Admin mode is off.")});
// Film projects: stage chips
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("button[data-stg]");if(b){ui.stg=b.getAttribute("data-stg");ui.lim=PAGE;renderList(ui.r)}});
// Upcoming festivals: the first 8, then all
document.addEventListener("click",function(e){if(e.target.closest&&e.target.closest("#festUpMore")){G.upAll=true;renderFestivals()}});
// Follow / Following (Watchlist table and cinematographer pages): kept on this device, in the backup
document.addEventListener("click",function(e){
  var b=e.target.closest&&e.target.closest("button.follow[data-follow]");
  if(b){
    var id=b.getAttribute("data-follow"),on=toggleFollow(id,b.getAttribute("data-name"));
    document.querySelectorAll('button.follow[data-follow="'+id+'"]').forEach(function(x){x.setAttribute("aria-pressed",on);x.textContent=on?"Following":"Follow"});
    toast(on?"Following "+(b.getAttribute("data-name")||id)+" on this device.":"Unfollowed.");
    if(ui.r.v==="watch")renderList(ui.r);
    remindBackup();return;
  }
  if(e.target.closest&&e.target.closest("#wFol")){ui.wfol=!ui.wfol;ui.lim=PAGE;renderList(ui.r)}
});
// A reminder to export a backup once 10 or more saved stories and followed names live only in this browser
function remindBackup(){
  var n=saved.length+followed.length,done=false;
  try{done=!!localStorage.getItem(BK_EXPORTED_KEY)||!!localStorage.getItem(BK_REMIND_KEY)}catch(e){done=true}
  var bar=$("bkRemind");
  if(n<10||done){if(bar)bar.remove();return}
  if(!bar){
    bar=document.createElement("div");bar.className="wrap";bar.id="bkRemind";
    bar.innerHTML='<div class="remind" role="status"><span id="bkRemindTxt"></span><span class="remind-act"><button type="button" class="btn" id="bkRemindGo">Export backup</button><button type="button" class="linkbtn" id="bkRemindX">Dismiss</button></span></div>';
    $("errWrap").after(bar);
    $("bkRemindGo").addEventListener("click",function(){$("bkExport").click()});
    $("bkRemindX").addEventListener("click",function(){try{localStorage.setItem(BK_REMIND_KEY,new Date().toISOString())}catch(err){}bar.remove()});
  }
  $("bkRemindTxt").textContent=n+" saved stories and followed cinematographers are kept only in this browser. Export a backup to keep them.";
}
document.addEventListener("click",function(e){if(e.target.closest&&e.target.closest(".save,[data-save]"))setTimeout(remindBackup,0)});
$("bkExport").addEventListener("click",function(){
  var data={app:"The DoP Gazette",version:BK_VERSION,exportedAt:new Date().toISOString(),saved:saved,savedMeta:metaAll(),collections:collAll(),followedDops:followed.slice(),podcastProgress:posAll()};
  var blob=new Blob([JSON.stringify(data,null,1)],{type:"application/json"}),a=document.createElement("a");
  a.href=URL.createObjectURL(blob);a.download="dop-gazette-backup-"+dayKey(Date.now())+".json";document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1000);
  try{localStorage.setItem(BK_EXPORTED_KEY,data.exportedAt)}catch(e){}
  remindBackup();
  bkMsg("Backup saved: "+plural(saved.length,"story","stories")+", "+plural(followed.length,"followed cinematographer","followed cinematographers")+", "+plural(Object.keys(data.podcastProgress).length,"podcast position","podcast positions")+".");
});
$("bkFile").addEventListener("change",function(e){
  var f=e.target.files&&e.target.files[0];e.target.value="";if(!f)return;
  if(f.size>5e6){bkMsg("This file is too large to be a backup.",true);return}
  f.text().then(function(txt){
    var d;try{d=JSON.parse(txt)}catch(err){bkMsg("The file is not valid JSON, nothing was imported.",true);return}
    var why=bkCheck(d);if(why){bkMsg(why+" Nothing was imported.",true);return}
    var added=0,skipped=0;
    d.saved.forEach(function(x){
      if(!x||(x.kind!=="f"&&x.kind!=="a"&&x.kind!=="r")||typeof x.id!=="string"||!x.id||x.id.length>40){skipped++;return}
      if(isSaved(x.kind,x.id))return;
      var clean={};Object.keys(x).forEach(function(k){var v=x[k];if(v==null||typeof v==="string"||typeof v==="number"||(Array.isArray(v)&&v.every(function(y){return typeof y==="string"})))clean[k]=v});
      if(clean.u&&!safeUrl(clean.u))delete clean.u;if(clean.i&&!safeUrl(clean.i))delete clean.i;if(clean.au&&!safeUrl(clean.au))delete clean.au;
      saved.push(clean);added++;
    });
    saved.sort(function(a,b){return ts(b.savedAt)-ts(a.savedAt)});storeSaved();
    var pos=posAll(),pAdded=0;
    Object.keys(d.podcastProgress||{}).forEach(function(id){var v=d.podcastProgress[id];if(!v||typeof v.t!=="number"||id.length>40)return;if(!pos[id]||(v.at||0)>(pos[id].at||0)){pos[id]={t:Math.max(0,Math.round(v.t)),d:Math.max(0,Math.round(+v.d||0)),done:v.done?1:0,at:+v.at||Date.now()};pAdded++}});
    try{localStorage.setItem(POS_KEY,JSON.stringify(pos))}catch(err){}
    var fAdded=mergeFollowed(d.followedDops),mAdded=0,ma=metaAll();
    // Notes and tags: added where this device has none for that item (nothing here is overwritten)
    Object.keys(d.savedMeta||{}).forEach(function(k){if(!/^[far]:[\w-]{1,40}$/.test(k)||ma[k])return;var c=metaClean(d.savedMeta[k]);if(c){ma[k]=c;mAdded++}});
    if(mAdded)try{localStorage.setItem(META_KEY,JSON.stringify(ma))}catch(err){}
    var cAdded=collMerge(d.collections);
    bkMsg("Imported "+plural(added,"story","stories")+", "+plural(fAdded,"followed cinematographer","followed cinematographers")+" and "+plural(pAdded,"podcast position","podcast positions")+(mAdded?", "+plural(mAdded,"note","notes"):"")+(cAdded?", "+plural(cAdded,"collection","collections"):"")+(skipped?" ("+skipped+" invalid entries skipped)":"")+".");
    renderSaved();G.navSig="";renderNav();if(ui.r.v==="watch"||ui.r.v==="dop")renderList(ui.r);
  },function(){bkMsg("The file could not be read.",true)});
});
plRestore();
route(true);
document.documentElement.classList.remove("js-boot");
loadAll();
remindBackup();

export { onChip, onSearch, tkEl };
