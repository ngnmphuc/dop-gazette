// sources.js: Sources & Methodology, Gather log, Saved (export/import backup).
// ES module, loaded by index.html without a build step.
import { $, G, metaAll, norm, COLL_SUGGEST, collAll, rhistAll, LS, loadErrHTML, D, LANG, VIA, ensureLogData, ensureScopeData, esc, feedAll, findFeed, host, nk, plural, safeUrl, saveBtn, saved, ts, tt, ui, when } from "./state.js";
import { rowHTML } from "./feed.js";
import { wlNames } from "./watchlist.js";
import { pickRow } from "./archive.js";
import { TIER_LABEL } from "./search.js";
import { posAll } from "./media.js";

// My Research: collections (side), saved stories and references with notes, tags, highlights and collection
// boxes, then Continue listening and the reading / watching history. Everything is in this browser only.
function renderSaved(){
  var el=$("savedList"),ma=metaAll(),C=collAll();
  if(ui.svcoll&&!C.some(function(c){return c.id===ui.svcoll}))ui.svcoll="";
  $("savedInfo").textContent=saved.length?plural(saved.length,"item","items"):"";
  $("svq").hidden=$("svMd").hidden=!saved.length;
  var cur=C.filter(function(c){return c.id===ui.svcoll})[0];
  $("mrSide").innerHTML='<section><h2 class="sub-h">Collections</h2><ul class="mr-coll"><li><button type="button" data-coll="" aria-pressed="'+!ui.svcoll+'">All saved <span class="n">'+saved.length+"</span></button></li>"+C.map(function(c){return'<li><button type="button" data-coll="'+esc(c.id)+'" aria-pressed="'+(ui.svcoll===c.id)+'">'+esc(c.name)+' <span class="n">'+c.items.length+'</span></button><button type="button" class="linkbtn mute" data-colldel="'+esc(c.id)+'" aria-label="Delete the collection '+esc(c.name)+'">✕</button></li>'}).join("")+'</ul><form class="mr-form" data-form="coll"><label>New collection<input type="text" maxlength="60" placeholder="e.g. Lighting Research"></label><button type="submit" class="ghost">Add</button></form>'+
    (COLL_SUGGEST.filter(function(n){return!C.some(function(c){return c.name.toLowerCase()===n.toLowerCase()})}).length?'<p class="mr-sug"><span class="mute">Suggestions:</span> '+COLL_SUGGEST.filter(function(n){return!C.some(function(c){return c.name.toLowerCase()===n.toLowerCase()})}).map(function(n){return'<button type="button" class="linkbtn" data-collnew="'+esc(n)+'">'+esc(n)+"</button>"}).join(" · ")+"</p>":"")+"</section>"+
    '<section><h2 class="sub-h">Add a reference</h2><form class="mr-form" data-form="ref"><label>Title<input type="text" maxlength="200" name="t"></label><label>Link<input type="url" maxlength="500" name="u" placeholder="https://"></label><label>Note<textarea rows="2" maxlength="2000" name="n"></textarea></label><button type="submit" class="ghost">Save reference</button></form></section>';
  if(!saved.length){$("svTags").innerHTML="";el.innerHTML='<p class="empty">Nothing saved yet. Tap “☆ Save” on a story, or add a reference.</p>';renderMrMore();return}
  var tc={};saved.forEach(function(s){((ma[s.kind+":"+s.id]||{}).tags||[]).forEach(function(t){tc[t]=(tc[t]||0)+1})});
  var tags=Object.keys(tc).sort(function(a,b){return tc[b]-tc[a]||a.localeCompare(b)});
  if(ui.svtag&&!tc[ui.svtag])ui.svtag="";
  $("svTags").innerHTML=tags.length?tags.map(function(t){return'<button type="button" class="chip" data-svtag="'+esc(t)+'" aria-pressed="'+(ui.svtag===t)+'">'+esc(t)+'<span class="n">'+tc[t]+"</span></button>"}).join(""):"";
  var q=norm((ui.svq||"").trim());
  var L=saved.filter(function(s){var key=s.kind+":"+s.id,m=ma[key]||{};if(cur&&cur.items.indexOf(key)<0)return false;if(ui.svtag&&(m.tags||[]).indexOf(ui.svtag)<0)return false;return!q||norm([s.t,s.te,s.s,s.u,(s.n||[]).join(" "),m.note,(m.tags||[]).join(" "),(m.hl||[]).join(" ")].join(" ")).indexOf(q)>-1});
  if(!L.length){el.innerHTML='<p class="empty">'+(cur?"This collection is empty: open “Edit note, tags and collections” on a saved item to add it.":"No saved item matches.")+"</p>";renderMrMore();return}
  el.innerHTML=(cur?'<h2 class="box-h"><span>'+esc(cur.name)+"</span></h2>":"")+L.map(function(s){
    var key=s.kind+":"+s.id,m=ma[key]||{},row;
    if(s.kind==="a"){var a=D.arts.filter(function(x){return x.id===s.id})[0];row=a?pickRow(a):'<article class="it row wide noimg"><div><h3><a href="#story-'+esc(s.id)+'">'+esc(s.t)+'</a></h3><div class="meta">'+saveBtn("a",s.id)+"</div></div></article>"}
    else if(s.kind==="r"){var u=safeUrl(s.u);row='<article class="it row wide noimg"><div><span class="vlab">Your reference</span><h3>'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(s.t)+" ↗</a>":esc(s.t))+'</h3><div class="meta">'+(u?'<span class="src">'+esc(host(u))+"</span>":"")+'<button type="button" class="sv" data-unref="'+esc(s.id)+'">Remove</button></div></div></article>'}
    else{var x=findFeed(s.id)||nk({id:s.id,t:s.t,te:s.te,tr:s.tr,u:s.u,s:s.s,k:s.k,m:s.m,p:s.p,at:s.at,n:s.n,gn:s.gn,i:s.i,l:s.l});row=rowHTML(x,true)}
    var has=m.note||(m.tags||[]).length;
    var boxes=C.length?'<fieldset class="mr-cb"><legend>Collections</legend>'+C.map(function(c){return'<label><input type="checkbox" data-collbox="'+esc(c.id)+'" data-key="'+esc(key)+'"'+(c.items.indexOf(key)>-1?" checked":"")+"> "+esc(c.name)+"</label>"}).join("")+"</fieldset>":"";
    var meta='<div class="sv-meta">'+((m.tags||[]).length?'<span class="sv-tags">'+m.tags.map(function(t){return'<button type="button" class="lab" data-svtag="'+esc(t)+'">'+esc(t)+"</button>"}).join("")+"</span>":"")+(m.note?'<p class="sv-note">'+esc(m.note)+"</p>":"")+((m.hl||[]).length?'<ul class="sv-hl" aria-label="Highlights">'+m.hl.map(function(h,i){return"<li><mark>"+esc(h)+'</mark> <button type="button" class="linkbtn mute" data-unhl="'+esc(key)+'" data-i="'+i+'" aria-label="Remove highlight">✕</button></li>'}).join("")+"</ul>":"")+'<details class="sv-ed"><summary>'+(has||C.length?"Edit note, tags and collections":"Add a note or tags")+'</summary><form><label>Note<textarea rows="3" maxlength="2000">'+esc(m.note||"")+'</textarea></label><label>Tags <span class="mute">(comma separated)</span><input type="text" maxlength="300" value="'+esc((m.tags||[]).join(", "))+'"></label>'+boxes+'<button type="button" class="ghost" data-svmeta="'+esc(key)+'">Save note</button></form></details></div>';
    return row.replace(/<\/article>$/,meta+"</article>");
  }).join("");
  renderMrMore();
}
// Continue listening (podcast positions) and the reading / watching history
function renderMrMore(){
  var pos=posAll(),P=Object.keys(pos).map(function(id){return{id:id,p:pos[id],x:findFeed(id)}}).filter(function(o){return o.x&&!o.p.done&&o.p.t>30}).sort(function(a,b){return(b.p.at||0)-(a.p.at||0)}).slice(0,5);
  var H=rhistAll().slice(0,20);
  $("mrMore").innerHTML=(P.length?'<section class="rs-b"><h2 class="box-h"><span>Continue listening</span></h2><ol class="latest rs-list">'+P.map(function(o){return'<li><a href="#read-'+esc(o.id)+'">'+esc(tt(o.x))+'</a><span class="src">'+esc((o.x.s||"")+" · "+Math.round(o.p.t/60)+" min"+(o.p.d?" of "+Math.round(o.p.d/60):""))+"</span></li>"}).join("")+"</ol></section>":"")+
    (H.length?'<section class="rs-b"><h2 class="box-h"><span>History</span><button type="button" class="linkbtn" id="mrHistClear">Clear history</button></h2><ol class="latest rs-list">'+H.map(function(h){return'<li><a href="#read-'+esc(h.id)+'">'+esc(h.t||h.id)+'</a><span class="src">'+esc((h.how==="watched"?"Watched":h.how==="listened"?"Listened":"Read")+" · "+(h.s||"")+" · "+when(ts(h.at)))+"</span></li>"}).join("")+"</ol></section>":"");
}

/* ---------- sources, log ---------- */
function checked(v){var t=ts(v);return t?'<td class="tm">'+esc(when(t))+"</td>":'<td class="na">Not yet</td>'}
function badge(t,cls){return'<span class="badge '+(cls||"")+'"><i></i>'+esc(t)+"</span>"}
// Source status, in plain words: Healthy (read on the last attempt, a story in the last 14 days), Active (read, but
// quieter), Inactive (no story for 30 days, or never read yet), Temporarily failing (errors, retried later), Blocked
// (the site refuses GitHub's servers: 401/403/451/520), Pending approval (found automatically, not approved yet),
// Deprecated ("deprecated": true in config/gather.json)
var ST_LABEL={healthy:["Healthy","good"],active:["Active","good"],inactive:["Inactive",""],failing:["Temporarily failing","rest"],blocked:["Blocked","bad"],pending:["Pending approval","rest"],deprecated:["Deprecated",""]};
function sourceStatus(h,c){
  if(c&&c.deprecated)return"deprecated";
  if(c&&c.pending)return"pending";
  if(!h||!h.lastTry)return"inactive";
  var e=String(h.lastErr||""),et=h.errorType||"";
  if(!h.ok)return(et==="http_403"||/\b(401|403|451|520|521)\b/.test(e))&&(h.consecutiveFailures||h.fails||0)>=2?"blocked":"failing";
  var nw=ts(h.newest||h.lastOk),age=nw?(Date.now()-nw)/864e5:1e9;
  return age<=14?"healthy":age<=30?"active":"inactive";
}
function healthBadge(h,c){
  var k=sourceStatus(h,c),L=ST_LABEL[k];
  return badge(L[0],L[1])+((k==="failing"||k==="blocked")&&h&&h.lastErr?'<div class="sm">'+esc(h.lastErr)+"</div>":"");
}
// Region from the site's country domain (example.co.uk → UK); generic domains (.com, .org…) show no region
var TLD_REGION={uk:"UK",fr:"France",de:"Germany",it:"Italy",es:"Spain",pt:"Portugal",br:"Brazil",mx:"Mexico",ar:"Argentina",kr:"South Korea",jp:"Japan",cn:"China",tw:"Taiwan",hk:"Hong Kong",vn:"Vietnam",th:"Thailand",in:"India",au:"Australia",nz:"New Zealand",ca:"Canada",ie:"Ireland",nl:"Netherlands",be:"Belgium",dk:"Denmark",se:"Sweden",no:"Norway",fi:"Finland",pl:"Poland",cz:"Czechia",ru:"Russia",tr:"Turkey",at:"Austria",ch:"Switzerland",id:"Indonesia",ph:"Philippines",ir:"Iran",za:"South Africa",gr:"Greece",ro:"Romania",hu:"Hungary"};
function regionOf(u){var h=host(u||"");if(/(^|\.)youtube\.com$/.test(h))return"";var t=h.split(".").pop();return TLD_REGION[t]||""}
// Pipeline health (#sources-health): is the site being updated, and which sources are failing. Readers see the
// status and the sources that fail; in owner mode the page also links the full gather log.
var ERR_LABEL={network:"Network error",timeout:"Timed out",http_429:"Rate limited (429)",http_403:"Refused (403)",http_404:"Not found (404)",http_5xx:"Server error (5xx)",http:"HTTP error",invalid_feed:"Not a valid feed",parse_error:"Could not be read"};
function errType(h){if(h.errorType)return h.errorType;var e=String(h.lastErr||"");return/\b429\b/.test(e)?"http_429":/\b403\b/.test(e)?"http_403":/\b404\b/.test(e)?"http_404":/\b5\d\d\b/.test(e)?"http_5xx":/timeout|abort/i.test(e)?"timeout":/HTTP/.test(e)?"http":e?"network":""}
function renderHealth(){
  ensureScopeData();ensureLogData();
  var box=$("healthBox"),st=D.fstate,runs=Array.isArray(D.fruns)?D.fruns.slice().sort(function(a,b){return ts(b.at)-ts(a.at)}):null;
  if(st===false&&LS.log==="err"){box.innerHTML=loadErrHTML("scope");return}
  if(!st||!runs){box.innerHTML='<p class="empty">Loading pipeline status…</p>';return}
  var last=runs[0],age=last?(Date.now()-ts(last.at))/36e5:1e9,day=runs.filter(function(r){return Date.now()-ts(r.at)<864e5});
  var bad=day.filter(function(r){return r.req&&r.fail>=r.req/2}).length;
  var feeds=st.feeds||{},F=Object.keys(feeds).map(function(k){var h=feeds[k];return{id:k,name:h.name||k,h:h}});
  var ok=F.filter(function(f){return f.h.ok}).length,rest=F.filter(function(f){return!f.h.ok&&(f.h.consecutiveFailures||f.h.fails||0)>=4}).length,err=F.filter(function(f){return f.h.lastTry&&!f.h.ok}).length-rest;
  var lvl=age>4?["Delayed","bad","No update for "+Math.round(age)+" hours."]:bad>day.length/4||err+rest>F.length/3?["Degraded","rest",bad+" of the last "+day.length+" runs had many failed requests."]:["Healthy","good","Updated "+when(ts(last.at))+"."];
  var fail=F.filter(function(f){return f.h.lastTry&&!f.h.ok}).sort(function(a,b){return(b.h.consecutiveFailures||b.h.fails||0)-(a.h.consecutiveFailures||a.h.fails||0)});
  var types={};fail.forEach(function(f){var t=errType(f.h);types[t]=(types[t]||0)+1});
  box.innerHTML='<div class="hl-sum">'+badge(lvl[0],lvl[1])+' <span>'+esc(lvl[2])+'</span></div><ul class="hl-kpi"><li><b>'+esc(last?when(ts(last.at)):"—")+"</b><span>last run</span></li><li><b>"+day.length+"</b><span>runs in 24 h</span></li><li><b>"+day.reduce(function(n,r){return n+(r.added||0)},0)+"</b><span>new stories in 24 h</span></li><li><b>"+ok+"/"+F.length+"</b><span>sources working</span></li></ul>"+
    '<details class="grp"><summary><h3>Failing sources</h3><span class="n">'+fail.length+'<i class="tg" aria-hidden="true"></i></span></summary>'+(fail.length?'<p class="sm">'+Object.keys(types).map(function(t){return esc((ERR_LABEL[t]||t)+": "+types[t])}).join(" · ")+'</p><div class="tbl"><table><thead><tr><th>Source</th><th>Error</th><th class="n">Failures in a row</th><th>Last success</th><th>Next try</th></tr></thead><tbody>'+fail.slice(0,60).map(function(f){var h=f.h,u=h.cooldownUntil&&ts(h.cooldownUntil)>Date.now()?"after "+when(ts(h.cooldownUntil)).replace(/ ago$/,""):"next run";return"<tr><td>"+esc(f.name)+'</td><td class="sm">'+esc(ERR_LABEL[errType(h)]||"Error")+(h.lastErr?'<div class="mute">'+esc(String(h.lastErr).slice(0,90))+"</div>":"")+'</td><td class="n">'+esc(h.consecutiveFailures||h.fails||0)+"</td>"+checked(h.lastSuccessAt||h.lastOk)+'<td class="sm">'+esc(u)+"</td></tr>"}).join("")+"</tbody></table></div>":'<p class="sm">None: every source read on its last attempt.</p>')+"</details>"+
    '<details class="grp"><summary><h3>Recent runs</h3><span class="n">'+Math.min(12,runs.length)+'<i class="tg" aria-hidden="true"></i></span></summary><ol class="hl-runs">'+runs.slice(0,12).map(function(r){return"<li"+(r.req&&r.fail>=r.req/2?' class="bad"':"")+"><span>"+esc(when(ts(r.at)))+"</span><span>"+esc((r.added||0)+" new · "+(r.req||0)+" requests · "+(r.fail||0)+" failed")+"</span></li>"}).join("")+"</ol></details>"+
    // Owner mode: the full gather log (one row per run) under the summary
    (G.admin?'<details class="grp" data-k="log"><summary><h3>Gather log</h3><span class="n">'+Math.min(96,runs.length)+'<i class="tg" aria-hidden="true"></i></span></summary><div id="gLog" class="runs"></div></details>':"");
  if(G.admin)renderLog();
}
function renderScope(){
  ensureScopeData();
  var hv=ui.r.p==="health";
  $("healthBox").hidden=!hv;$("scopeMain").hidden=hv;$("scopeH1").textContent=hv?"Pipeline health":"Sources";
  $("scTabS").setAttribute("aria-current",hv?"false":"page");$("scTabH").setAttribute("aria-current",hv?"page":"false");
  if(hv){renderHealth();return}
  var st=D.fstate||{},feeds=st.feeds||{},cfg=st.config||{},rows=[],eng=st.eng||{};
  var FROM={"Danh sách gốc":"source list","Tự bắt gặp":"seen in search results","Source list":"source list","Seen in search results":"seen in search results"};
  // How strictly each source is filtered (cinematography only): every story, stories about the image, gear, or cinematography stories only
  function scope(core,mode){return core?"cinematography · every story":mode==="craft"?"cinematography · stories about the image":mode==="tech"?"gear & technique":mode==="local"?"Vietnamese press · cinematography stories only":"film press · cinematography stories only"}
  // Tiers as on the page: 1 cinematography-only and cinematography-craft sources, 2 specialist podcasts and talk
  // channels, 3 film press, automatic feeds and site searches of general outlets, 4 gear and makers
  (cfg.podcasts||[]).forEach(function(p){var h=feeds[p.id];rows.push({tier:p.core?1:2,name:(h&&h.name)||p.name,kind:"Podcast · "+(p.core?scope(true):p.discovered?"found automatically":scope(false,"craft")),h:h,url:h&&h.page,c:p,lim:p.discovered?"Found automatically on Apple Podcasts; episodes need a cinematography term. ":""})});
  (cfg.feeds||[]).forEach(function(f){rows.push({tier:f.core||f.type==="craft"?1:f.type==="tech"?4:3,name:f.name,kind:"RSS · "+scope(f.core,f.type),h:feeds[f.id],url:f.url,c:f,lim:(f.alt?"Read from an alternate feed address. ":"")+(f.core?"":f.type==="tech"?"Only cine gear and technique are kept. ":"Only stories with cinematography terms are kept. ")})});
  (cfg.sites||[]).forEach(function(s){var g=eng.gnews;rows.push({tier:s.core||(s.type||"craft")==="craft"?1:s.type==="tech"?4:3,name:s.name,kind:"Google News site search · "+scope(s.core,s.type),h:g?{lastTry:g.lastTry,ok:!g.fails,fails:g.fails,lastErr:g.lastErr,lastOk:g.lastOk}:null,url:"https://"+s.site,c:s,lim:"Read through the Google News fallback: the site has no feed that GitHub’s servers can read (blocked or refused, e.g. HTTP 403/520). Only headlines Google News indexes from the past "+(s.days||30)+" days; publication dates are Google’s. "})});
  (cfg.auto||[]).filter(function(f){return!f.blocked}).forEach(function(f){rows.push({tier:3,name:f.name,kind:"RSS found automatically"+(f.from?" · "+(FROM[f.from]||f.from):""),h:feeds[f.id],url:f.home||f.url,c:f,lim:"Approved feed found on the outlet’s home page; only stories with cinematography terms are kept. "})});
  (cfg.youtube||[]).forEach(function(c){var h=feeds[c.id];rows.push({tier:c.core?1:c.filter==="tech"?4:2,name:(h&&h.name)||c.name||"@"+c.handle,kind:"YouTube · "+scope(c.core,c.filter==="all"?"craft":c.filter==="tech"?"tech":"film"),h:h,c:c,lim:c.core?"":"Judged on the video title only (descriptions list crew credits under every clip). ",url:c.handle?"https://www.youtube.com/@"+c.handle:"https://www.youtube.com/channel/"+c.channelId})});
  // Feeds found automatically that wait for the owner's approval (config/gather.json approvedFeeds): listed, not read
  ((st.auto&&st.auto.pending)||cfg.pending||[]).forEach(function(f){if(!f||!f.name)return;rows.push({tier:3,name:f.name,kind:"RSS found automatically · waiting for approval",h:null,url:f.home||f.url,c:Object.assign({pending:true},f),lim:"Not read until the owner approves it. "})});
  var okN=rows.filter(function(r){return r.h&&r.h.ok}).length;
  $("gsCount").textContent=rows.length?okN+"/"+rows.length:"…";
  $("gsCount").closest("details").hidden=!rows.length&&D.fstate!==false;// hidden in the static page until it has rows
  var q=cfg.queries||{};
  function engTxt(e){return e?(e.fails?"failing ("+e.lastErr+")":"working"):"not run yet"}
  $("engSum").textContent=D.fstate?"Search: Bing News "+engTxt(eng.bing)+", Google News "+engTxt(eng.gnews)+". The gatherer rotates "+(q.general||0)+" English queries, "+(q.native||0)+" native-language queries and "+(q.names||0)+" watchlist names. Only cinematography stories are kept: cinematography-only outlets keep everything, other cinematography outlets keep stories about the image (camera, light, lenses, color), gear outlets keep cine gear and technique, and everything else needs a cinematography term, a watchlist DoP or cine gear. Headlines and snippets in other languages are translated to English automatically (original title shown underneath).":"Loading source status…";
  // Languages actually seen in the stories loaded from each source (configured language first)
  var seenLang={};feedAll().forEach(function(x){var k=String(x.s||"").toLowerCase();if(!k||!x.l)return;(seenLang[k]||(seenLang[k]={}))[x.l]=1});
  function regionLang(r){var c=r.c||{},reg=c.region||regionOf(r.url),langs=[];if(c.lang)langs.push(c.lang);Object.keys(seenLang[String(r.name||"").toLowerCase()]||{}).forEach(function(l){if(langs.indexOf(l)<0)langs.push(l)});return[reg,langs.map(function(l){return LANG[l]||l}).join(", ")].filter(Boolean).join(" · ")||"—"}
  function limits(r){var t=(r.lim||"")+(r.c&&r.c.note&&!/^Instagram/.test(r.c.note)?r.c.note+". ":""),e=r.h&&r.h.lastErr?String(r.h.lastErr):"";if(e&&r.h&&!r.h.ok)t+="Last attempt failed: "+e.slice(0,80)+(/\b(403|451|520|521|429)\b/.test(e)?" (the site refuses GitHub’s servers)":"")+". ";return t.trim()||"—"}
  $("gsBody").innerHTML=rows.length?rows.map(function(r){var u=safeUrl(r.url);return"<tr><td>"+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(r.name)+"</a>":esc(r.name))+"</td><td>"+esc(r.kind)+'</td><td class="sm">'+esc(TIER_LABEL[r.tier]||"")+'</td><td class="sm">'+esc(regionLang(r))+"</td><td>"+healthBadge(r.h,r.c)+"</td>"+checked(r.h&&r.h.lastOk)+'<td class="n">'+(r.h&&r.h.n?r.h.n:"")+'</td><td class="sm lim">'+esc(limits(r))+"</td></tr>"}).join(""):'<tr><td colspan="6">'+(D.fstate===false?"Could not load source status.":"Loading…")+"</td></tr>";
  var tried=st.auto&&st.auto.tried?st.auto.tried:{};
  // New RSS feeds wait for the owner's approval (config/gather.json approvedFeeds) before they are read
  function readingHost(d){return(cfg.auto||[]).some(function(f){return host(f.home||f.url)===d})}
  var dom=D.fdom&&D.fdom.items?Object.keys(D.fdom.items).map(function(k){var v=D.fdom.items[k];return{d:k,s:v.s,n:v.n||0,first:v.first,l:v.l||[],t:v.t,u:v.u}}).sort(function(a,b){return b.n-a.n||ts(b.first)-ts(a.first)}):[];
  if($("domBody")){$("domCount").textContent=dom.length;
  $("domBody").innerHTML=dom.length?dom.slice(0,80).map(function(x){var u=safeUrl(x.u),tr=tried[x.d];return"<tr><td><b>"+esc(x.d)+"</b>"+(x.s&&x.s!==x.d?'<div class="sm">'+esc(x.s)+"</div>":"")+"</td><td>"+esc(x.l.map(function(l){return LANG[l]||l}).join(", "))+"</td>"+checked(x.first)+'<td class="n">'+x.n+"</td><td>"+(tr?(tr.pending&&!readingHost(x.d)?badge("Pending approval","rest"):tr.ok?badge("Reading","good"):badge("None","")):'<span class="sm">'+(x.n>=2?"Queued":"—")+"</span>")+"</td><td>"+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(x.t||"View")+"</a>":esc(x.t||""))+"</td></tr>"}).join(""):'<tr><td colspan="6">None yet.</td></tr>';}
  var ws=wlNames(),nc=st.nameChecked||{};
  var recent=ws.filter(function(w){return nc[w.id]&&Date.now()-ts(nc[w.id])<864e5}).length;
  $("scopeSum").textContent=D.fstate?plural(rows.length,"source","sources"):"";
  if(D.fstate===false){$("gsCount").textContent="—";$("gsBody").innerHTML='<tr><td colspan="8">'+loadErrHTML("scope","span")+"</td></tr>"}
}
function renderLog(){
  ensureLogData();
  var g=$("gLog");
  if(D.fruns===null){g.innerHTML=LS.log==="err"?loadErrHTML("log"):'<p class="empty">Loading…</p>';return}
  if(!D.fruns.length){g.innerHTML='<p class="empty">No gather runs yet.</p>';return}
  g.innerHTML=D.fruns.slice(0,96).map(function(r){
    var t=ts(r.at),k="g:"+r.at,via=r.via||{};
    var vs=Object.keys(via).filter(function(v){return via[v]}).map(function(v){return(VIA[v]||v)+" "+via[v]}).join(", ");
    return'<details class="run'+(r.fail&&r.fail>=r.req/2?" err":"")+'" data-k="'+esc(k)+'"'+(ui.open.has(k)?" open":"")+'><summary><span class="tm">'+(t?esc(when(t)):"—")+'</span><span class="r">'+esc((r.added||0)+" new"+(vs?": "+vs:""))+'</span><span class="c">'+esc((r.req||0)+" requests · "+(r.fail||0)+" failed")+'</span></summary><div class="body"><div><b>Raw items:</b> '+esc(r.raw||0)+" · <b>Time:</b> "+esc(Math.round((r.ms||0)/100)/10)+" s"+(r.img!=null?" · <b>New images:</b> "+esc(r.img):"")+(r.feedsFound?" · <b>New RSS feeds found:</b> "+esc(r.feedsFound):"")+(r.pods?" · <b>New podcasts found:</b> "+esc(r.pods):"")+"</div>"+(r.errs&&r.errs.length?"<div><b>Errors:</b> "+esc(r.errs.join("; "))+"</div>":"")+"</div></details>";
  }).join("");
}

export { renderMrMore, sourceStatus, renderHealth, errType, renderSaved, checked, badge, healthBadge, renderScope, renderLog };
