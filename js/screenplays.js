/* ---------- Screenplays (#screenplays) ----------
   Feature film screenplays and TV series teleplays / pilots / series bibles from data/screenplays.json.
   70% Books library structure + 30% Releases card clarity, with lazy loading and lightweight cross-link chip helper. */
import { $, G, esc, safeUrl, norm, slug, getJSON, plural, when, ui, wlFind } from "./state.js";

var SP={data:null,err:false,loading:false,wait:[],byKey:{},byImdb:{},byDop:{}};
var MEDIA=[["all","All"],["film","Films"],["series","TV Series"]];
var TAGS=[["","All"],["roundup","The Playlist 2026"],["won","Screenplay Winners"],["screenplay-award","Screenplay Awards"],["festival","Festivals"],["awards","Awards"],["watchlist-dop","DoP Watchlist"],["box-office","Box Office"]];
var TAG_LABEL={"screenplay-award":"Screenplay Award",festival:"Festival",awards:"Awards","watchlist-dop":"Watchlist DoP","box-office":"Box Office"};
var st={media:"all",tag:"",year:"",sort:"season",q:"",dop:"",lim:48};

function loadScreenplays(done){
  if(done)SP.wait.push(done);
  if(SP.data||SP.loading){if(SP.data)flush();return}
  SP.loading=true;SP.err=false;
  getJSON("screenplays.json").then(function(v){
    if(!v||!Array.isArray(v.items))throw new Error("bad");
    var byKey=Object.create(null),byImdb=Object.create(null),byDop=Object.create(null);
    v.items.forEach(function(x){
      if(!x.primaryUrl&&x.pdfStatus==="live"&&safeUrl(x.originalPdfUrl)){x.primaryUrl=x.originalPdfUrl;x.linkType="pdf";x.writers=x.writersFromSource||[]}
      var k=norm(x.title||"");
      if(k){if(Object.prototype.hasOwnProperty.call(byKey,k)&&byKey[k]?.year!==x.year)byKey[k]=null;else if(!Object.prototype.hasOwnProperty.call(byKey,k))byKey[k]=x;}
      if(x.imdbId&&!byImdb[x.imdbId])byImdb[x.imdbId]=x;
      if(x.dop){var dk=slug(x.dop);(byDop[dk]=byDop[dk]||{name:x.dop,items:[]}).items.push(x)}
    });
    SP.data=v;SP.byKey=byKey;SP.byImdb=byImdb;SP.byDop=byDop;
  }).catch(function(){SP.err=true}).then(function(){SP.loading=false;flush()});
}
function flush(){var w=SP.wait;SP.wait=[];w.forEach(function(f){try{f()}catch(e){}})}

function findScreenplay(title,imdbId){
  if(!SP.data)return null;
  if(imdbId&&SP.byImdb[imdbId])return SP.byImdb[imdbId];
  var k=norm(title||"");
  var hit=k?SP.byKey[k]:null;return hit&&imdbId&&hit.imdbId&&hit.imdbId!==imdbId?null:hit||null;
}
function scriptChipHTML(title,imdbId){
  if(!SP.data){if(!SP.err&&!SP.loading)loadScreenplays();return""}
  var x=findScreenplay(title,imdbId);
  if(!x)return"";
  var u=safeUrl(x.primaryUrl);
  if(u)return' <a class="sp-chip" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" title="Read screenplay ('+esc(x.sourceName||"Script")+')">Script ↗</a>';
  return' <a class="sp-chip" href="#screenplays">Script</a>';
}
function dopScreenplaysHTML(k,name,onLoad){
  if(!SP.data){if(!SP.err)loadScreenplays(onLoad);return""}
  var d=SP.byDop[k];
  if(!d||!d.items.length)return"";
  var L=d.items;
  return'<div class="dop-bk"><b>Screenplays shot by '+esc(name||d.name)+"</b> ("+L.length+"): "+L.slice(0,5).map(function(x){var u=safeUrl(x.primaryUrl);return u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer"><i>'+esc(x.title)+"</i></a>":"<i>"+esc(x.title)+"</i>"}).join(", ")+(L.length>5?", …":"")+' · <a href="#screenplays-dop-'+esc(k)+'">See in Screenplays ›</a></div>';
}

function poster(x){
  var u=safeUrl(x.posterPath);
  var jk='<div class="bk-jk" aria-hidden="true"><b>'+esc(x.title)+"</b>"+((x.writers||[]).length?"<span>"+esc(x.writers.slice(0,2).join(", "))+"</span>":"")+(x.year?"<i>"+esc(String(x.year))+"</i>":"")+"</div>";
  var badge=x.mediaType==="series"?'<span class="sp-mb">'+(x.scriptType==="Series Bible"?"Bible":x.scriptType==="Pilot"?"TV · Pilot":"TV")+"</span>":"";
  return'<div class="bk-cv sp-cv">'+badge+(u?'<img src="'+esc(u)+'" alt="" width="200" height="300" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-jk="1"><template class="bk-jt">'+jk+"</template>":jk)+"</div>";
}

function awardChipLabel(x){
  var a=(x.screenplayAwards||[]).find(function(v){return v.won})||(x.screenplayAwards||[])[0];
  if(!a)return"Screenplay Award";
  var sh=String(a.award||"").replace(/Academy Awards/i,"Oscar").replace(/BAFTA Film Awards/i,"BAFTA").replace(/Emmy Awards/i,"Emmy").replace(/WGA Awards/i,"WGA");
  return sh+(a.won?" Screenplay Winner":" Screenplay");
}

function card(x,hl){
  var u=safeUrl(x.primaryUrl);
  var btnLbl=x.linkType==="pdf"?"Read PDF ↗":x.linkType==="source"?"Open source ↗":"Read Script ↗";
  var w=x.dop?wlFind(x.dop):null;
  var dopHtml=x.dop?(w?'<a class="bk-dop" href="#dop-'+esc(slug(w.name))+'">DoP: '+esc(w.name)+"</a>":'<span class="sp-meta-v">DoP: '+esc(x.dop)+"</span>"):"";
  var chips=(x.tags||[]).map(function(t){
    var lbl=t==="screenplay-award"?awardChipLabel(x):(TAG_LABEL[t]||t);
    var cls=t==="screenplay-award"?"bk-b new":t==="watchlist-dop"?"bk-b pre":"lab";
    return'<span class="'+cls+'">'+esc(lbl)+"</span>";
  }).join("");
  if(x.draftInfo)chips+='<span class="bk-b">'+esc(x.draftInfo)+"</span>";
  var alts=(x.alternateLinks||[]).filter(function(a){return safeUrl(a.url)}).slice(0,4).map(function(a){
    return'<a href="'+esc(safeUrl(a.url))+'" target="_blank" rel="noopener noreferrer">'+(esc(a.label||"Mirror"))+(a.accessType==="login-required"?" (login)":"")+"</a>";
  }).join(" · ");
  if(x.roundup&&safeUrl(x.roundup))alts+=(alts?" · ":"")+'<a href="'+esc(safeUrl(x.roundup))+'" target="_blank" rel="noopener noreferrer">The Playlist ↗</a>';
  var metaParts=[];
  if((x.writers||[]).length)metaParts.push("<span><em>Written by</em> "+esc(x.writers.join(", "))+"</span>");
  if(x.director)metaParts.push("<span><em>"+(x.mediaType==="series"?"Creator / Dir":"Director")+"</em> "+esc(x.director)+"</span>");
  return'<article class="bk sp-card">'+poster(x)+'<div class="bk-bd">'
    +"<"+hl+' class="bk-t">'+esc(x.title)+(x.year?' <span class="na">('+esc(String(x.year))+")</span>":"")+"</"+hl+">"
    +(x.episodeLabel?'<p class="bk-st">'+esc(x.episodeLabel)+"</p>":"")
    +(metaParts.length?'<p class="bk-m sp-cr">'+metaParts.join(" · ")+"</p>":"")
    +(dopHtml?'<div class="bk-dops">'+dopHtml+"</div>":"")
    +(chips?'<div class="bk-tags">'+chips+"</div>":"")
    +'<div class="sp-act">'+(u?'<a class="btn sp-btn" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(btnLbl)+"</a>":"")
    +(x.accessType==="login-required"?'<span class="na">Free login on source</span>':"")
    +(alts?'<span class="sp-alt">'+alts+"</span>":"")
    +"</div></div></article>";
}

function hay(x){return x._h||(x._h=norm([x.title,x.episodeLabel,(x.writers||[]).join(" "),x.director,x.dop,x.year,x.sourceName,x.primaryUrl,x.roundup?"The Playlist":"",(x.alternateLinks||[]).map(function(a){return a.label}).join(" "),(x.screenplayAwards||[]).map(function(a){return a.award+" "+a.category}).join(" "),(x.tags||[]).join(" ")].join(" ")))}

function filtered(mediaOverride){
  var L=SP.data.items,q=norm(st.q.trim()),m=mediaOverride||st.media;
  return L.filter(function(x){
    if(m!=="all"&&x.mediaType!==m)return false;
    if(st.tag==="won"){if(!(x.screenplayAwards||[]).some(function(a){return a.won}))return false}
    else if(st.tag==="roundup"){if(!x.roundup)return false}
    else if(st.tag&&(x.tags||[]).indexOf(st.tag)<0)return false;
    if(st.year&&String(x.year||"")!==st.year)return false;
    if(st.dop&&(!x.dop||slug(x.dop)!==st.dop))return false;
    return!q||hay(x).indexOf(q)>-1;
  });
}

function prestigeScore(x){
  var sc=0;
  if((x.screenplayAwards||[]).some(function(a){return a.won}))sc+=40;
  else if((x.tags||[]).indexOf("screenplay-award")>-1)sc+=25;
  if((x.tags||[]).indexOf("watchlist-dop")>-1)sc+=18;
  if((x.tags||[]).indexOf("awards")>-1)sc+=12;
  if((x.tags||[]).indexOf("festival")>-1)sc+=12;
  if((x.tags||[]).indexOf("box-office")>-1)sc+=6;
  return sc;
}

function sorted(L){
  var c=L.slice();
  if(st.sort==="az")return c.sort(function(a,b){return a.title.localeCompare(b.title,"en")});
  if(st.sort==="awards")return c.sort(function(a,b){return prestigeScore(b)-prestigeScore(a)||(b.year||0)-(a.year||0)||a.title.localeCompare(b.title,"en")});
  return c.sort(function(a,b){return(b.year||0)-(a.year||0)||prestigeScore(b)-prestigeScore(a)||a.title.localeCompare(b.title,"en")});
}

function seasonLabel(y){
  var cy=new Date().getFullYear();
  if(!y)return"Archive";
  if(y>=cy)return y+" Season";
  if(y>=cy-2)return String(y);
  return"Archive";
}

function controls(){
  var yrs={};SP.data.items.forEach(function(x){if(x.year)yrs[x.year]=(yrs[x.year]||0)+1});
  var yKeys=Object.keys(yrs).sort(function(a,b){return Number(b)-Number(a)});
  return'<div class="views sp-med" role="group" aria-label="Media type">'+MEDIA.map(function(m){return'<button type="button" data-spmed="'+m[0]+'" aria-pressed="'+(st.media===m[0])+'">'+m[1]+' <span class="n">'+filtered(m[0]).length+"</span></button>"}).join("")+"</div>"
    +'<div class="chips sp-tags" role="group" aria-label="Qualification">'+TAGS.map(function(t){return'<button type="button" class="chip" data-sptag="'+t[0]+'" aria-pressed="'+(st.tag===t[0])+'">'+esc(t[1])+"</button>"}).join("")+"</div>"
    +'<div class="mtools sp-f"><input id="spQ" class="search" type="search" placeholder="Title, writer, director, DoP, source…" aria-label="Search screenplays" autocomplete="off" value="'+esc(st.q)+'">'
    +'<label class="vh" for="spYear">Year</label><select id="spYear"><option value="">All years</option>'+yKeys.map(function(y){return'<option value="'+esc(y)+'"'+(st.year===y?" selected":"")+">"+esc(y)+" ("+yrs[y]+")</option>"}).join("")+"</select>"
    +'<label class="vh" for="spSort">Sort</label><select id="spSort"><option value="season"'+(st.sort==="season"?" selected":"")+'>Newest / Season</option><option value="awards"'+(st.sort==="awards"?" selected":"")+'>Awards &amp; Prestige</option><option value="az"'+(st.sort==="az"?" selected":"")+'>A–Z</option></select></div>'
    +'<div class="chips bk-act" id="spAct" role="group" aria-label="Active filter"></div>'
    +'<p class="rl-src" id="spSrc"></p><div id="spList" aria-live="polite"></div>';
}

function renderList(){
  var L=sorted(filtered()),box=$("spList"),shown=L.slice(0,st.lim),html="";
  if(shown.length){
    if(st.sort==="az"||st.sort==="awards"){
      html='<div class="bk-grid">'+shown.map(function(x){return card(x,"h3")}).join("")+"</div>";
    }else{
      var groups=[],by={};
      shown.forEach(function(x){var g=seasonLabel(x.year);if(!by[g]){by[g]=[];groups.push(g)}by[g].push(x)});
      html=groups.map(function(g){return'<h3 class="dayh">'+esc(g)+' <span class="n">'+by[g].length+'</span></h3><div class="bk-grid">'+by[g].map(function(x){return card(x,"h4")}).join("")+"</div>"}).join("");
    }
    if(L.length>st.lim)html+='<button type="button" class="more" id="spMore">Show more ('+(L.length-st.lim)+")</button>";
  }
  box.innerHTML=html||'<p class="empty">No screenplays matching these filters.</p>';
  box.querySelectorAll("img[data-jk]").forEach(function(im){var swap=function(){var t=im.parentNode.querySelector("template.bk-jt");if(t){im.insertAdjacentHTML("afterend",t.innerHTML);t.remove()}im.remove()};if(im.complete&&!im.naturalWidth&&im.getAttribute("src"))swap();else im.addEventListener("error",swap,{once:true})});
  document.querySelectorAll("#spBox [data-spmed]").forEach(function(b){var k=b.getAttribute("data-spmed");b.setAttribute("aria-pressed",String(st.media===k));b.querySelector(".n").textContent=filtered(k).length});
  document.querySelectorAll("#spBox [data-sptag]").forEach(function(b){b.setAttribute("aria-pressed",String(b.getAttribute("data-sptag")===st.tag))});
  if($("spYear"))$("spYear").value=st.year;
  if($("spSort"))$("spSort").value=st.sort;
  var dopN=st.dop&&SP.byDop[st.dop]?SP.byDop[st.dop].name:st.dop;
  $("spAct").innerHTML=st.dop?'<button type="button" class="chip-x" data-spdop="" aria-label="Remove filter: DoP '+esc(dopN)+'">DoP: '+esc(dopN)+" ✕</button>":"";
  var m=SP.data.meta||{};
  $("spSrc").innerHTML=esc(plural(L.length,"script","scripts"))+(m.generatedAt?" · updated "+esc(when(m.generatedAt)):"");
}

function renderScreenplays(){
  var box=$("spBox");
  if(!SP.data){
    if(!SP.err)loadScreenplays(function(){if(ui.r&&ui.r.v==="screenplays")renderScreenplays()});
    box.innerHTML=SP.err?'<p class="empty lerr" role="alert"><b>The screenplay library could not be loaded.</b> <button type="button" class="linkbtn" id="spRetry">Retry</button></p>':'<div class="bk-grid" aria-busy="true">'+'<div class="bk sk"><div class="bk-cv"></div><div class="bk-bd"><span class="skel"></span><span class="skel"></span></div></div>'.repeat(6)+"</div>";
    $("spSub").textContent="";
    return;
  }
  if(!SP.data.items.length){box.innerHTML='<p class="empty">No screenplays listed yet.</p>';return}
  var p=ui.r&&ui.r.v==="screenplays"?ui.r.p||"":"";
  if(p!==(G.spRoute||"")){G.spRoute=p;st.dop=p&&SP.byDop[p]?p:"";st.lim=48}
  if(!$("spList"))box.innerHTML=controls();
  var nf=SP.data.items.filter(function(x){return x.mediaType==="film"}).length;
  var ns=SP.data.items.length-nf;
  $("spSub").textContent=plural(nf,"film","films")+" · "+plural(ns,"TV script","TV scripts");
  renderList();
}

function screenplaysClick(e){
  var t=e.target.closest&&e.target.closest("[data-spmed],[data-sptag],[data-spdop],#spMore,#spRetry");if(!t)return;
  if(t.id==="spRetry"){SP.err=false;renderScreenplays();return}
  if(t.id==="spMore"){st.lim+=48;renderList();return}
  if(t.hasAttribute("data-spdop")){st.dop=t.getAttribute("data-spdop")||"";st.lim=48;if(location.hash!=="#screenplays")history.replaceState(null,"","#screenplays");renderList();return}
  if(t.hasAttribute("data-spmed")){st.media=t.getAttribute("data-spmed");st.lim=48}
  else {st.tag=t.getAttribute("data-sptag");st.lim=48}
  renderList();
}
var spQT=null;
function screenplaysInput(e){
  if(e.target.id==="spQ"){clearTimeout(spQT);var v=e.target.value;spQT=setTimeout(function(){st.q=v;st.lim=48;renderList()},120)}
  else if(e.target.id==="spYear"){st.year=e.target.value;st.lim=48;renderList()}
  else if(e.target.id==="spSort"){st.sort=e.target.value;st.lim=48;renderList()}
}

export { loadScreenplays, findScreenplay, scriptChipHTML, dopScreenplaysHTML, renderScreenplays, screenplaysClick, screenplaysInput };
