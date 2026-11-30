// archive.js: Archive by year, month and day; Editor's Picks (archived).
// ES module, loaded by index.html without a build step.
import { $, LS, loadErrHTML, D, byFt, dayPromises, dm, dmy, esc, fMon, fhay, loaded, norm, plural, ts, ui, vnDayLabel } from "./state.js";
import { loadDay, rowHTML } from "./feed.js";


/* ---------- editor's picks (checked) ---------- */
function dopsOf(a){if(Array.isArray(a.dops)&&a.dops.length)return a.dops;return a.dop?[String(a.dop).replace(/,\s*[A-Z]{2,5}\b.*$/,"")]:[]}
function pickRow(a){var t=ts(a.addedAt);return'<article class="it row wide noimg"><div><h3><a href="#story-'+esc(a.id)+'">'+esc(a.title)+"</a></h3>"+(a.dek?'<p class="x">'+esc(a.dek)+"</p>":"")+'<div class="meta"><span class="k">'+esc(a.format||"Story")+'</span><span class="src">'+esc(a.source||"")+"</span><span>"+esc(dopsOf(a).join(", "))+"</span>"+(t?"<time>"+esc(dmy(new Date(t)))+"</time>":"")+'<span class="ok-tag">Checked</span></div></div></article>'}
function renderArchive(){
  $("aMode").innerHTML=[["f","Stories by day"]].concat(D.arts.length||LS.arts==="err"?[["a","Editor's Picks (Archived)"]]:[]).map(function(m){return'<button type="button" class="chip" data-am="'+m[0]+'" aria-pressed="'+(ui.amode===m[0])+'">'+m[1]+"</button>"}).join("");
  var el=$("archiveList");
  if(ui.amode==="a"){
    var A=D.arts.filter(function(a){return!ui.aq||norm(a.title+" "+a.dop+" "+a.source).indexOf(ui.aq)>-1});
    $("archiveInfo").textContent=LS.arts==="err"&&!D.arts.length?"":plural(A.length,"story","stories");
    el.innerHTML=A.map(pickRow).join("")||(LS.arts==="err"?loadErrHTML("arts"):'<p class="empty">No story matches.</p>');
    return;
  }
  var days=D.fidx&&Array.isArray(D.fidx.days)?D.fidx.days:[];
  var total=days.reduce(function(s,d){return s+(+d[1]||0)},0),first=days.length?days[days.length-1][0]:"",last=days.length?days[0][0]:"";
  $("archiveInfo").textContent=days.length?plural(days.length,"day","days")+" · "+plural(total,"story","stories")+" · since "+dmy(new Date(first+"T12:00:00")):"";
  // Calendar days between the first and the last with no archive file (the gatherer did not run, or found nothing)
  var have=new Set(days.map(function(d){return d[0]})),gaps=[];
  if(first)for(var t=Date.parse(first+"T12:00:00Z");t<=Date.parse(last+"T12:00:00Z");t+=864e5){var kk=new Date(t).toISOString().slice(0,10);if(!have.has(kk))gaps.push(kk)}
  var years={},months={};days.forEach(function(d){var y=d[0].slice(0,4),m=d[0].slice(0,7);years[y]=(years[y]||0)+(+d[1]||0);months[m]=(months[m]||0)+(+d[1]||0)});
  if(ui.amon&&!months[ui.amon])ui.amon="";
  $("archiveNav").innerHTML=days.length?'<p class="sm">Earliest record: <b>'+esc(dmy(new Date(first+"T12:00:00")))+"</b>. "+(gaps.length?plural(gaps.length,"day","days")+" with no record: "+esc(gaps.slice(0,8).map(function(g){return dm(new Date(g+"T12:00:00"))}).join(", "))+(gaps.length>8?"…":"")+".":"")+'</p><div class="chips" role="group" aria-label="Month">'+'<button type="button" class="chip" data-amon="" aria-pressed="'+(!ui.amon)+'">All months</button>'+Object.keys(years).sort().reverse().map(function(y){return'<span class="yr-l">'+esc(y)+" · "+years[y]+"</span>"+Object.keys(months).filter(function(m){return m.slice(0,4)===y}).sort().reverse().map(function(m){return'<button type="button" class="chip" data-amon="'+m+'" aria-pressed="'+(ui.amon===m)+'">'+esc(fMon.format(new Date(m+"-15T12:00:00")).replace(/ \d{4}$/,""))+'<span class="n">'+months[m]+"</span></button>"}).join("")}).join("")+"</div>":"";
  if(ui.amon)days=days.filter(function(d){return d[0].slice(0,7)===ui.amon});
  if(!days.length){el.innerHTML=loaded&&LS.fidx==="err"?loadErrHTML("core"):'<p class="empty">'+(loaded?"No stories yet.":"Loading…")+"</p>";return}
  var html="",lastMon="";
  days.forEach(function(d,i){
    var k=d[0],mon=k.slice(0,7),gk="fd:"+k;
    if(mon!==lastMon){html+='<h2 class="monh">'+esc(fMon.format(new Date(k+"T12:00:00")))+"</h2>";lastMon=mon}
    var open=ui.shut.has(gk)?false:(ui.open.has(gk)||i<1||(!!ui.aq&&!!D.fdays[k]));
    var items=D.fdays[k];
    var rows=items?items.filter(function(x){return!ui.aq||fhay(x).indexOf(ui.aq)>-1}).sort(byFt):null;
    html+='<details class="grp" data-k="'+esc(gk)+'" data-day="'+esc(k)+'"'+(open?" open":"")+"><summary><h3>"+esc(vnDayLabel(k))+'</h3><span class="n">'+(rows&&ui.aq?rows.length+"/":"")+plural(d[1],"story","stories")+'<i class="tg" aria-hidden="true"></i></span></summary><div class="rows">'+(rows?(rows.length?rows.map(function(x){return rowHTML(x,true,true)}).join(""):'<p class="empty">No story matches.</p>'):'<p class="empty">Loading…</p>')+"</div></details>";
    if(open&&!items&&!dayPromises[k])loadDay(k).then(function(){if(ui.r.v==="archive")renderArchive()});
  });
  el.innerHTML=html;
}

export { dopsOf, pickRow, renderArchive };
