// sources.js: Sources & Methodology, Gather log, Saved (export/import backup).
// ES module, loaded by index.html without a build step.
import { $, D, LANG, VIA, ensureLogData, ensureScopeData, esc, findFeed, host, nk, plural, safeUrl, saveBtn, saved, ts, ui, when } from "./state.js";
import { rowHTML } from "./feed.js";
import { wlNames } from "./watchlist.js";
import { pickRow } from "./archive.js";
import { TIER_LABEL } from "./search.js";

function renderSaved(){
  var el=$("savedList");
  $("savedInfo").textContent=saved.length?plural(saved.length,"item","items"):"";
  if(!saved.length){el.innerHTML='<p class="empty">Nothing saved yet. Tap “☆ Save” on a story to read it later.</p>';return}
  el.innerHTML=saved.map(function(s){
    if(s.kind==="a"){var a=D.arts.filter(function(x){return x.id===s.id})[0];return a?pickRow(a):'<article class="it row wide noimg"><div><h3><a href="#story-'+esc(s.id)+'">'+esc(s.t)+'</a></h3><div class="meta">'+saveBtn("a",s.id)+"</div></div></article>"}
    var x=findFeed(s.id)||nk({id:s.id,t:s.t,te:s.te,tr:s.tr,u:s.u,s:s.s,k:s.k,m:s.m,p:s.p,at:s.at,n:s.n,gn:s.gn,i:s.i,l:s.l});
    return rowHTML(x,true);
  }).join("");
}

/* ---------- sources, log ---------- */
function checked(v){var t=ts(v);return t?'<td class="tm">'+esc(when(t))+"</td>":'<td class="na">Not yet</td>'}
function badge(t,cls){return'<span class="badge '+(cls||"")+'"><i></i>'+esc(t)+"</span>"}
function healthBadge(h){
  if(!h||!h.lastTry)return badge("Not run yet");
  if(h.ok)return badge("Working","good");
  if((h.fails||0)>=4)return badge("Resting","rest")+'<div class="sm">'+esc(h.lastErr||"")+"</div>";
  return badge("Error","bad")+'<div class="sm">'+esc(h.lastErr||"")+"</div>";
}
function renderScope(){
  ensureScopeData();
  var st=D.fstate||{},feeds=st.feeds||{},cfg=st.config||{},rows=[],eng=st.eng||{};
  var FROM={"Danh sách gốc":"source list","Tự bắt gặp":"seen in search results","Source list":"source list","Seen in search results":"seen in search results"};
  // How strictly each source is filtered (cinematography only): every story, stories about the image, gear, or cinematography stories only
  function scope(core,mode){return core?"cinematography · every story":mode==="craft"?"cinematography · stories about the image":mode==="tech"?"gear & technique":mode==="local"?"Vietnamese press · cinematography stories only":"film press · cinematography stories only"}
  // Tiers as on the page: 1 cinematography-only and cinematography-craft sources, 2 specialist podcasts and talk
  // channels, 3 film press, automatic feeds and site searches of general outlets, 4 gear and makers
  (cfg.podcasts||[]).forEach(function(p){var h=feeds[p.id];rows.push({tier:p.core?1:2,name:(h&&h.name)||p.name,kind:"Podcast · "+(p.core?scope(true):p.discovered?"found automatically":scope(false,"craft")),h:h,url:h&&h.page})});
  (cfg.feeds||[]).forEach(function(f){rows.push({tier:f.core||f.type==="craft"?1:f.type==="tech"?4:3,name:f.name,kind:"RSS · "+scope(f.core,f.type),h:feeds[f.id],url:f.url})});
  (cfg.sites||[]).forEach(function(s){var g=eng.gnews;rows.push({tier:s.core||(s.type||"craft")==="craft"?1:s.type==="tech"?4:3,name:s.name,kind:"Google News site search · "+scope(s.core,s.type)+" (no RSS that GitHub’s servers can read)",h:g?{lastTry:g.lastTry,ok:!g.fails,fails:g.fails,lastErr:g.lastErr,lastOk:g.lastOk}:null,url:"https://"+s.site})});
  (cfg.auto||[]).filter(function(f){return!f.blocked}).forEach(function(f){rows.push({tier:3,name:f.name,kind:"RSS found automatically"+(f.from?" · "+(FROM[f.from]||f.from):""),h:feeds[f.id],url:f.home||f.url})});
  (cfg.youtube||[]).forEach(function(c){var h=feeds[c.id];rows.push({tier:c.core?1:c.filter==="tech"?4:2,name:(h&&h.name)||c.name||"@"+c.handle,kind:"YouTube · "+scope(c.core,c.filter==="all"?"craft":c.filter==="tech"?"tech":"film"),h:h,url:c.handle?"https://www.youtube.com/@"+c.handle:"https://www.youtube.com/channel/"+c.channelId})});
  var okN=rows.filter(function(r){return r.h&&r.h.ok}).length;
  $("gsCount").textContent=rows.length?okN+"/"+rows.length:"…";
  var q=cfg.queries||{};
  function engTxt(e){return e?(e.fails?"failing ("+e.lastErr+")":"working"):"not run yet"}
  $("engSum").textContent=D.fstate?"Search: Bing News "+engTxt(eng.bing)+", Google News "+engTxt(eng.gnews)+". The gatherer rotates "+(q.general||0)+" English queries, "+(q.native||0)+" native-language queries and "+(q.names||0)+" watchlist names. Only cinematography stories are kept: cinematography-only outlets keep everything, other cinematography outlets keep stories about the image (camera, light, lenses, color), gear outlets keep cine gear and technique, and everything else needs a cinematography term, a watchlist DoP or cine gear. Headlines and snippets in other languages are translated to English automatically (original title shown underneath).":"Loading source status…";
  $("gsBody").innerHTML=rows.length?rows.map(function(r){var u=safeUrl(r.url);return"<tr><td>"+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(r.name)+"</a>":esc(r.name))+"</td><td>"+esc(r.kind)+'</td><td class="sm">'+esc(TIER_LABEL[r.tier]||"")+"</td><td>"+healthBadge(r.h)+"</td>"+checked(r.h&&r.h.lastOk)+'<td class="n">'+(r.h&&r.h.n?r.h.n:"")+"</td></tr>"}).join(""):'<tr><td colspan="6">'+(D.fstate===false?"Could not load source status.":"Loading…")+"</td></tr>";
  var tried=st.auto&&st.auto.tried?st.auto.tried:{};
  // New RSS feeds wait for the owner's approval (config/gather.json approvedFeeds) before they are read
  function readingHost(d){return(cfg.auto||[]).some(function(f){return host(f.home||f.url)===d})}
  var dom=D.fdom&&D.fdom.items?Object.keys(D.fdom.items).map(function(k){var v=D.fdom.items[k];return{d:k,s:v.s,n:v.n||0,first:v.first,l:v.l||[],t:v.t,u:v.u}}).sort(function(a,b){return b.n-a.n||ts(b.first)-ts(a.first)}):[];
  $("domCount").textContent=dom.length;
  $("domBody").innerHTML=dom.length?dom.slice(0,80).map(function(x){var u=safeUrl(x.u),tr=tried[x.d];return"<tr><td><b>"+esc(x.d)+"</b>"+(x.s&&x.s!==x.d?'<div class="sm">'+esc(x.s)+"</div>":"")+"</td><td>"+esc(x.l.map(function(l){return LANG[l]||l}).join(", "))+"</td>"+checked(x.first)+'<td class="n">'+x.n+"</td><td>"+(tr?(tr.pending&&!readingHost(x.d)?badge("Pending approval","rest"):tr.ok?badge("Reading","good"):badge("None","")):'<span class="sm">'+(x.n>=2?"Queued":"—")+"</span>")+"</td><td>"+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(x.t||"View")+"</a>":esc(x.t||""))+"</td></tr>"}).join(""):'<tr><td colspan="6">None yet.</td></tr>';
  var ws=wlNames(),nc=st.nameChecked||{};
  var recent=ws.filter(function(w){return nc[w.id]&&Date.now()-ts(nc[w.id])<864e5}).length;
  $("scopeSum").textContent=rows.length+" sources read directly · watchlist of "+ws.length+" names, "+recent+" searched in the past 24 hours";
}
function renderLog(){
  ensureLogData();
  var g=$("gLog");
  if(D.fruns===null){g.innerHTML='<p class="empty">Loading…</p>';return}
  if(!D.fruns.length){g.innerHTML='<p class="empty">No gather runs yet.</p>';return}
  g.innerHTML=D.fruns.slice(0,96).map(function(r){
    var t=ts(r.at),k="g:"+r.at,via=r.via||{};
    var vs=Object.keys(via).filter(function(v){return via[v]}).map(function(v){return(VIA[v]||v)+" "+via[v]}).join(", ");
    return'<details class="run'+(r.fail&&r.fail>=r.req/2?" err":"")+'" data-k="'+esc(k)+'"'+(ui.open.has(k)?" open":"")+'><summary><span class="tm">'+(t?esc(when(t)):"—")+'</span><span class="r">'+esc((r.added||0)+" new"+(vs?": "+vs:""))+'</span><span class="c">'+esc((r.req||0)+" requests · "+(r.fail||0)+" failed")+'</span></summary><div class="body"><div><b>Raw items:</b> '+esc(r.raw||0)+" · <b>Time:</b> "+esc(Math.round((r.ms||0)/100)/10)+" s"+(r.img!=null?" · <b>New images:</b> "+esc(r.img):"")+(r.feedsFound?" · <b>New RSS feeds found:</b> "+esc(r.feedsFound):"")+(r.pods?" · <b>New podcasts found:</b> "+esc(r.pods):"")+"</div>"+(r.errs&&r.errs.length?"<div><b>Errors:</b> "+esc(r.errs.join("; "))+"</div>":"")+"</div></details>";
  }).join("");
}

export { renderSaved, checked, badge, healthBadge, renderScope, renderLog };
