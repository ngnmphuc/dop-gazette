// sources.js: Sources & Methodology, Gather log, Saved (export/import backup).
// ES module, loaded by index.html without a build step.
import { $, G, metaAll, norm, LS, loadErrHTML, D, LANG, VIA, ensureLogData, ensureScopeData, esc, feedAll, findFeed, host, nk, plural, safeUrl, saveBtn, saved, ts, ui, when } from "./state.js";
import { rowHTML } from "./feed.js";
import { wlNames } from "./watchlist.js";
import { TIER_LABEL } from "./search.js";
import { BKS, loadBooks, bookDate } from "./books.js";

function renderSaved(){
  var el=$("savedList"),ma=metaAll();
  $("savedInfo").textContent=saved.length?plural(saved.length,"item","items"):"";
  $("svq").hidden=$("svMd").hidden=!saved.length;
  if(!saved.length){$("svTags").innerHTML="";$("svCols").innerHTML="";el.innerHTML='<p class="empty">Nothing saved yet. Tap “☆ Save” on a story to read it later.</p>';return}
  var tc={};saved.forEach(function(s){((ma[s.kind+":"+s.id]||{}).tags||[]).forEach(function(t){tc[t]=(tc[t]||0)+1})});
  var tags=Object.keys(tc).sort(function(a,b){return tc[b]-tc[a]||a.localeCompare(b)});
  if(ui.svtag&&!tc[ui.svtag])ui.svtag="";
  $("svTags").innerHTML=tags.length?tags.map(function(t){return'<button type="button" class="chip" data-svtag="'+esc(t)+'" aria-pressed="'+(ui.svtag===t)+'">'+esc(t)+'<span class="n">'+tc[t]+"</span></button>"}).join(""):"";
  // Collections (one project per saved story, in the note's metadata): a filter row above the tags
  var cc={};saved.forEach(function(s){var c=(ma[s.kind+":"+s.id]||{}).col;if(c)cc[c]=(cc[c]||0)+1});
  var cols=Object.keys(cc).sort(function(a,b){return a.localeCompare(b)});
  if(ui.svcol&&!cc[ui.svcol])ui.svcol="";
  $("svCols").innerHTML=cols.length?'<span class="sv-k">Collections</span>'+cols.map(function(c){return'<button type="button" class="chip" data-svcol="'+esc(c)+'" aria-pressed="'+(ui.svcol===c)+'">'+esc(c)+'<span class="n">'+cc[c]+"</span></button>"}).join(""):"";
  var q=norm((ui.svq||"").trim());
  var L=saved.filter(function(s){var m=ma[s.kind+":"+s.id]||{};if(ui.svtag&&(m.tags||[]).indexOf(ui.svtag)<0)return false;if(ui.svcol&&m.col!==ui.svcol)return false;return!q||norm([s.t,s.te,s.s,(s.n||[]).join(" "),m.note,(m.tags||[]).join(" ")].join(" ")).indexOf(q)>-1});
  if(!L.length){el.innerHTML='<p class="empty">No saved item matches.</p>';return}
  el.innerHTML=L.map(function(s){
    var key=s.kind+":"+s.id,m=ma[key]||{},row;
    // Saved Editor's Picks (section removed): title only, with the button to remove it
    if(s.kind==="b"){var u=safeUrl(s.u);row='<article class="it row wide noimg"><div><h3>'+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(s.t)+"</a>":esc(s.t))+'</h3><div class="meta"><span class="lab">Book</span>'+esc([(s.au||[]).join(", "),s.s,s.p?bookDate(s.p):""].filter(Boolean).join(" · "))+" "+saveBtn("b",s.id)+'</div></div></article>'}
    else if(s.kind==="a"){row='<article class="it row wide noimg"><div><h3>'+esc(s.t||"Removed story")+'</h3><div class="meta">'+saveBtn("a",s.id)+"</div></div></article>"}
    else{var x=findFeed(s.id)||nk({id:s.id,t:s.t,te:s.te,tr:s.tr,u:s.u,s:s.s,k:s.k,m:s.m,p:s.p,at:s.at,n:s.n,gn:s.gn,i:s.i,l:s.l});row=rowHTML(x,true)}
    var has=m.note||(m.tags||[]).length;
    var meta='<div class="sv-meta">'+((m.tags||[]).length?'<span class="sv-tags">'+m.tags.map(function(t){return'<button type="button" class="lab" data-svtag="'+esc(t)+'">'+esc(t)+"</button>"}).join("")+"</span>":"")+(m.note?'<p class="sv-note">'+esc(m.note)+"</p>":"")+'<details class="sv-ed"><summary>'+(has||m.col?"Edit note, tags and collection":"Add a note, tags or a collection")+'</summary><form><label>Note<textarea rows="3" maxlength="2000">'+esc(m.note||"")+'</textarea></label><label>Tags <span class="mute">(comma separated)</span><input type="text" maxlength="300" value="'+esc((m.tags||[]).join(", "))+'"></label><label>Collection <span class="mute">(a project name)</span><input type="text" class="sv-col" maxlength="60" list="svColList" value="'+esc(m.col||"")+'"></label><button type="button" class="ghost" data-svmeta="'+esc(key)+'">Save note</button></form></details></div>';
    if(m.col)meta=meta.replace('<div class="sv-meta">','<div class="sv-meta"><button type="button" class="lab col" data-svcol="'+esc(m.col)+'">'+esc(m.col)+"</button>");
    return row.replace(/<\/article>$/,meta+"</article>");
  }).join("")+'<datalist id="svColList">'+cols.map(function(c){return'<option value="'+esc(c)+'">'}).join("")+"</datalist>";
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
// Region from the site's country domain (example.co.uk → UK); generic domains (.com, .org…) show no region
var TLD_REGION={uk:"UK",fr:"France",de:"Germany",it:"Italy",es:"Spain",pt:"Portugal",br:"Brazil",mx:"Mexico",ar:"Argentina",kr:"South Korea",jp:"Japan",cn:"China",tw:"Taiwan",hk:"Hong Kong",vn:"Vietnam",th:"Thailand",in:"India",au:"Australia",nz:"New Zealand",ca:"Canada",ie:"Ireland",nl:"Netherlands",be:"Belgium",dk:"Denmark",se:"Sweden",no:"Norway",fi:"Finland",pl:"Poland",cz:"Czechia",ru:"Russia",tr:"Turkey",at:"Austria",ch:"Switzerland",id:"Indonesia",ph:"Philippines",ir:"Iran",za:"South Africa",gr:"Greece",ro:"Romania",hu:"Hungary"};
function regionOf(u){var h=host(u||"");if(/(^|\.)youtube\.com$/.test(h))return"";var t=h.split(".").pop();return TLD_REGION[t]||""}
// Pipeline health (#sources-health): is the site being updated, and which sources are failing. Readers see the
// status and the sources that fail; in owner mode the page also links the full gather log.
var ERR_LABEL={network:"Network error",timeout:"Timed out",http_429:"Rate limited (429)",http_403:"Refused (403)",http_404:"Not found (404)",http_5xx:"Server error (5xx)",http:"HTTP error",invalid_feed:"Not a valid feed",parse_error:"Could not be read"};
function errType(h){if(h.errorType)return h.errorType;var e=String(h.lastErr||"");return/\b429\b/.test(e)?"http_429":/\b403\b/.test(e)?"http_403":/\b404\b/.test(e)?"http_404":/\b5\d\d\b/.test(e)?"http_5xx":/timeout|abort/i.test(e)?"timeout":/HTTP/.test(e)?"http":e?"network":""}
// Checks: automatic signs of trouble, each against a threshold so one bad request or one slow run raises nothing.
// Reads only what the page already has: runs.json (recent runs, their stages and rejected counts), state.json
// (sources, rested thumbnail sites), the archive index (stories per day) and the newest stories.
var DAY=864e5;
function healthChecks(runs,st){
  var out=[],now=Date.now();
  function add(lvl,label,text){out.push({lvl:lvl,label:label,text:text})}
  var day=runs.filter(function(r){return now-ts(r.at)<DAY});
  // 1. Runs: the last one, gaps between runs, the stages of the last run
  var last=runs[0],age=last?(now-ts(last.at))/36e5:1e9;
  if(age>4)add("bad","Updates","No gather run for "+Math.round(age)+" hours.");
  else{
    var gap=0;for(var i=1;i<day.length;i++)gap=Math.max(gap,ts(day[i-1].at)-ts(day[i].at));
    if(day.length>1&&gap>90*6e4)add("warn","Run schedule","Longest gap between runs in 24 h: "+Math.round(gap/6e4)+" minutes (scheduled every 30).");
    else add("ok","Run schedule",plural(day.length,"run","runs")+" in 24 h"+(day.length>1?", longest gap "+Math.round(gap/6e4)+" minutes":"")+".");
  }
  var stg=(last&&last.stages)||[],badStg=stg.filter(function(x){return x.st==="failed"||x.st==="partial"});
  if(stg.length)add(badStg.length?"warn":"ok","Last run stages",badStg.length?badStg.map(function(x){return x.n+": "+x.st+(x.note?" ("+x.note+")":"")}).join("; "):stg.map(function(x){return x.n+" "+x.s+" s"}).join(" · "));
  // 2. Failed requests: runs where half the requests failed
  var heavy=day.filter(function(r){return r.req&&r.fail>=r.req/2}).length;
  if(day.length>=4&&heavy>day.length/4)add("warn","Failed requests",heavy+" of "+day.length+" runs in 24 h had half their requests fail.");
  // 3. New stories: the last 24 h against the usual day (median of the complete archive days, the first one aside)
  var covered=runs.length&&now-ts(runs[runs.length-1].at)>=DAY;
  var days=((D.fidx&&D.fidx.days)||[]).slice().sort(function(a,b){return a[0]<b[0]?-1:1});
  var today=new Date().toISOString().slice(0,10),full=days.filter(function(d,k){return k>0&&d[0]<today}).map(function(d){return d[1]}).slice(-7).sort(function(a,b){return a-b});
  var usual=full.length>=3?full[Math.floor(full.length/2)]:0,n24=day.reduce(function(n,r){return n+(r.added||0)},0);
  if(covered&&usual>=10&&n24<usual*0.3)add("warn","New stories",n24+" cinematography stories in 24 h; a usual day brings about "+usual+".");
  else if(covered)add("ok","New stories",n24+" cinematography stories and "+day.reduce(function(n,r){return n+(r.film||0)},0)+" film press stories in 24 h"+(usual?" (usual day: about "+usual+" cinematography stories)":"")+".");
  // 4. Duplicates: share of gathered items already in the archive, last 6 runs against the 24 h before them
  var rj=runs.filter(function(r){return r.rej&&r.raw}),dup=function(L){var s=0,t=0;L.forEach(function(r){s+=r.rej.seen||0;t+=r.raw});return t?s/t:null};
  var dNow=dup(rj.slice(0,6)),dBefore=dup(rj.slice(6,54));
  if(dNow!=null){
    if(dBefore!=null&&dNow-dBefore>0.15)add("warn","Duplicates","Already-gathered items rose to "+Math.round(dNow*100)+"% of what sources return (from "+Math.round(dBefore*100)+"%).");
    else{var rr=rj.slice(0,6).reduce(function(a,r){Object.keys(r.rej).forEach(function(k){a[k]=(a[k]||0)+r.rej[k]});return a},{});add("ok","Duplicates and rejected items",Math.round(dNow*100)+"% of items returned were already in the archive (last 6 runs); left out: "+Object.keys(rr).filter(function(k){return rr[k]&&k!=="seen"}).map(function(k){return({notCine:"not cinematography",old:"too old",junk:"no title/link or social",deal:"shop deals",blocked:"blocked sites"}[k]||k)+" "+rr[k]}).join(", ")+".")}
  }
  // 5. Archive days: a calendar day with no file in the last 30 days (no run saved anything that day)
  if(days.length){
    var have=new Set(days.map(function(d){return d[0]})),miss=[],first=Math.max(Date.parse(days[0][0]+"T00:00:00Z"),now-30*DAY);
    for(var t=first;t<now-DAY;t+=DAY){var k=new Date(t).toISOString().slice(0,10);if(!have.has(k))miss.push(k)}
    add(miss.length?"bad":"ok","Archive days",miss.length?"No stories saved on "+miss.join(", ")+".":"Every day since "+days[0][0]+" has its file ("+days.length+" days).");
  }
  // 6. Stale sources: cinematography outlets that have not been read for two days
  var cfg=(st&&st.config)||{},feeds=(st&&st.feeds)||{},core=(cfg.feeds||[]).filter(function(f){return f.core||f.type==="craft"});
  var stale=core.filter(function(f){var h=feeds[f.id];var okAt=h&&ts(h.lastSuccessAt||h.lastOk);return h&&h.lastTry&&(!okAt||now-okAt>2*DAY)});
  if(stale.length)add("warn","Cinematography sources",stale.length+" not read for over two days: "+stale.slice(0,5).map(function(f){return f.name}).join(", ")+(stale.length>5?"…":"")+".");
  else if(core.length)add("ok","Cinematography sources","All "+core.length+" read within two days.");
  // 7. Thumbnails: newest week without a picture; sites whose pictures are paused
  var wk=(D.flatest||[]).filter(function(x){return now-ts(x.at)<7*DAY&&x.m!=="a"}),noPic=wk.filter(function(x){return!x.i}).length;
  var rested=Object.keys((st&&st.imgHosts)||{}).filter(function(h){var e=st.imgHosts[h];return e.until&&ts(e.until)>now});
  if(wk.length>=20)add(noPic>wk.length*0.4?"warn":"ok","Thumbnails",noPic+" of "+wk.length+" stories this week have no picture"+(rested.length?"; picture requests paused for "+plural(rested.length,"site","sites")+" that refuse them ("+rested.slice(0,4).join(", ")+(rested.length>4?"…":"")+")":"")+".");
  // 8. Run errors reported by the gatherer (site size, overrides…): only the ones that are not per-request noise
  var sys=(last&&last.errs||[]).filter(function(e){return/^(Site size|overrides|translate)/.test(e)});
  if(sys.length)add("warn","Gatherer",sys.join("; "));
  return out;
}
function buildLine(){
  var b=D.build;if(!b)return"";
  return'<p class="sm hl-build">Live site: build <b>'+esc(b.commit||"?")+"</b> (code "+esc(String(b.code||"").slice(0,8))+") · data "+esc(String(b.data||"").slice(0,8))+" · published "+esc(when(ts(b.at)))+(b.gather?" · data gathered "+esc(when(ts(b.gather))):"")+"</p>";
}
function renderHealth(){
  ensureScopeData();ensureLogData();
  var box=$("healthIn"),st=D.fstate,runs=Array.isArray(D.fruns)?D.fruns.slice().sort(function(a,b){return ts(b.at)-ts(a.at)}):null;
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
    (function(){var C=healthChecks(runs,st),w=C.filter(function(c){return c.lvl!=="ok"}).length;return'<details class="grp" data-k="checks"'+(w?" open":"")+'><summary><h3>Checks</h3><span class="n">'+(w?w+" to look at":"all clear")+'<i class="tg" aria-hidden="true"></i></span></summary><ul class="hl-runs hl-checks">'+C.map(function(c){return'<li><span>'+badge(c.lvl==="ok"?"OK":c.lvl==="bad"?"Problem":"Check",c.lvl==="ok"?"good":c.lvl==="bad"?"bad":"rest")+" "+esc(c.label)+"</span><span>"+esc(c.text)+"</span></li>"}).join("")+"</ul>"+buildLine()+"</details>"})()+
    '<details class="grp"><summary><h3>Failing sources</h3><span class="n">'+fail.length+'<i class="tg" aria-hidden="true"></i></span></summary>'+(fail.length?'<p class="sm">'+Object.keys(types).map(function(t){return esc((ERR_LABEL[t]||t)+": "+types[t])}).join(" · ")+'</p><div class="tbl"><table><thead><tr><th>Source</th><th>Error</th><th class="n">Failures in a row</th><th>Last success</th><th>Next try</th></tr></thead><tbody>'+fail.slice(0,60).map(function(f){var h=f.h,u=h.cooldownUntil&&ts(h.cooldownUntil)>Date.now()?"after "+when(ts(h.cooldownUntil)).replace(/ ago$/,""):"next run";return"<tr><td>"+esc(f.name)+'</td><td class="sm">'+esc(ERR_LABEL[errType(h)]||"Error")+(h.lastErr?'<div class="mute">'+esc(String(h.lastErr).slice(0,90))+"</div>":"")+'</td><td class="n">'+esc(h.consecutiveFailures||h.fails||0)+"</td>"+checked(h.lastSuccessAt||h.lastOk)+'<td class="sm">'+esc(u)+"</td></tr>"}).join("")+"</tbody></table></div>":'<p class="sm">None: every source read on its last attempt.</p>')+"</details>"+
    '<details class="grp"><summary><h3>Recent runs</h3><span class="n">'+Math.min(12,runs.length)+'<i class="tg" aria-hidden="true"></i></span></summary><ol class="hl-runs">'+runs.slice(0,12).map(function(r){return"<li"+(r.req&&r.fail>=r.req/2?' class="bad"':"")+"><span>"+esc(when(ts(r.at)))+"</span><span>"+esc((r.added||0)+" new · "+(r.req||0)+" requests · "+(r.fail||0)+" failed")+"</span></li>"}).join("")+"</ol></details>"+
    // Owner mode: the full gather log (one row per run) under the summary
    (G.admin?'<details class="grp" data-k="log"><summary><h3>Gather log</h3><span class="n">'+Math.min(96,runs.length)+'<i class="tg" aria-hidden="true"></i></span></summary><div id="gLog" class="runs"></div></details>':"");
  if(G.admin)renderLog();
  booksHealth();
}
// Book catalogue sources (weekly Update Books workflow, data/books.json meta.sources): one compact group
function booksHealth(){
  var box=$("healthIn");if(!box||box.querySelector("#bkHealth"))return;
  if(!BKS.data){if(!BKS.err&&!BKS.loading)loadBooks(function(){if(ui.r.v==="scope")booksHealth()});return}
  var m=BKS.data.meta||{},S=Array.isArray(m.sources)?m.sources:[],bad=S.filter(function(s){return s.status!=="ok"}).length;
  var cls={ok:"good",degraded:"rest",error:"bad"};
  box.insertAdjacentHTML("beforeend",'<details class="grp" id="bkHealth"><summary><h3>Book catalog sources</h3><span class="n">'+(S.length?(bad?bad+" to look at":"all working"):"not run yet")+'<i class="tg" aria-hidden="true"></i></span></summary>'+(S.length?'<p class="sm">Updated weekly'+(m.generatedAt?", last on "+esc(when(m.generatedAt)):"")+" · "+esc(plural(m.totalBooks||0,"book","books"))+'</p><div class="tbl"><table class="stk"><thead><tr><th>Source</th><th>Status</th><th>Books</th><th>Note</th></tr></thead><tbody>'+S.map(function(s){return"<tr><td>"+esc(s.name)+"</td><td>"+badge(s.status==="ok"?"OK":s.status==="degraded"?"Degraded":"Error",cls[s.status]||"")+'</td><td class="num">'+esc(String(s.count))+"</td><td>"+esc(s.note||"")+"</td></tr>"}).join("")+"</tbody></table></div>":"")+"</details>");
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
  var okN=rows.filter(function(r){return r.h&&r.h.ok}).length;
  $("gsCount").textContent=rows.length?okN+"/"+rows.length:"…";if(rows.length)$("gsCount").removeAttribute("aria-busy");
  $("gsCount").closest("details").hidden=!rows.length&&D.fstate!==false;// hidden in the static page until it has rows
  var q=cfg.queries||{};
  function engTxt(e){return e?(e.fails?"failing ("+e.lastErr+")":"working"):"not run yet"}
  $("engSum").textContent=D.fstate?"Search: Bing News "+engTxt(eng.bing)+", Google News "+engTxt(eng.gnews)+". The gatherer rotates "+(q.general||0)+" English queries, "+(q.native||0)+" native-language queries and "+(q.names||0)+" watchlist names. Only cinematography stories are kept: cinematography-only outlets keep everything, other cinematography outlets keep stories about the image (camera, light, lenses, color), gear outlets keep cine gear and technique, and everything else needs a cinematography term, a watchlist DoP or cine gear. Headlines and snippets in other languages are translated to English automatically (original title shown underneath).":"Loading source status…";
  // Languages actually seen in the stories loaded from each source (configured language first)
  var seenLang={};feedAll().forEach(function(x){var k=String(x.s||"").toLowerCase();if(!k||!x.l)return;(seenLang[k]||(seenLang[k]={}))[x.l]=1});
  function regionLang(r){var c=r.c||{},reg=c.region||regionOf(r.url),langs=[];if(c.lang)langs.push(c.lang);Object.keys(seenLang[String(r.name||"").toLowerCase()]||{}).forEach(function(l){if(langs.indexOf(l)<0)langs.push(l)});return[reg,langs.map(function(l){return LANG[l]||l}).join(", ")].filter(Boolean).join(" · ")||"—"}
  function limits(r){var t=(r.lim||"")+(r.c&&r.c.note&&!/^Instagram/.test(r.c.note)?r.c.note+". ":""),e=r.h&&r.h.lastErr?String(r.h.lastErr):"";if(e&&r.h&&!r.h.ok)t+="Last attempt failed: "+e.slice(0,80)+(/\b(403|451|520|521|429)\b/.test(e)?" (the site refuses GitHub’s servers)":"")+". ";return t.trim()||"—"}
  // Filter (6 Dec 2026): name, type or region text and status (Healthy: working; Warning: not run yet or failing
  // fewer than 4 times; Failing: resting after 4 failures)
  var all=rows.length,sq=norm(ui.sq||""),sst=ui.sst||"all";
  function stOf(h){return h&&h.ok?"healthy":h&&h.lastTry&&(h.fails||0)>=4?"failing":"warning"}
  rows=rows.filter(function(r){return(sst==="all"||stOf(r.h)===sst)&&(!sq||norm(r.name+" "+r.kind+" "+regionLang(r)).indexOf(sq)>-1)});
  $("srcN").textContent=all?(rows.length===all?all+" sources":rows.length+" of "+all):"";
  [].forEach.call(document.querySelectorAll("#srcSt [data-sst]"),function(b){b.setAttribute("aria-pressed",String(b.getAttribute("data-sst")===sst))});
  $("gsBody").innerHTML=rows.length?rows.map(function(r){var u=safeUrl(r.url);return"<tr><td>"+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(r.name)+"</a>":esc(r.name))+"</td><td>"+esc(r.kind)+'</td><td class="sm">'+esc(TIER_LABEL[r.tier]||"")+'</td><td class="sm">'+esc(regionLang(r))+"</td><td>"+healthBadge(r.h)+"</td>"+checked(r.h&&r.h.lastOk)+'<td class="n">'+(r.h&&r.h.n?r.h.n:"")+'</td><td class="sm lim">'+esc(limits(r))+"</td></tr>"}).join(""):'<tr><td colspan="6">'+(D.fstate===false?"Could not load source status.":"Loading…")+"</td></tr>";
  var tried=st.auto&&st.auto.tried?st.auto.tried:{};
  // New RSS feeds wait for the owner's approval (config/gather.json approvedFeeds) before they are read
  function readingHost(d){return(cfg.auto||[]).some(function(f){return host(f.home||f.url)===d})}
  var dom=D.fdom&&D.fdom.items?Object.keys(D.fdom.items).map(function(k){var v=D.fdom.items[k];return{d:k,s:v.s,n:v.n||0,first:v.first,l:v.l||[],t:v.t,u:v.u}}).sort(function(a,b){return b.n-a.n||ts(b.first)-ts(a.first)}):[];
  if($("domBody")){$("domCount").textContent=dom.length;$("domCount").removeAttribute("aria-busy");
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

export { renderHealth, errType, renderSaved, checked, badge, healthBadge, renderScope, renderLog };
