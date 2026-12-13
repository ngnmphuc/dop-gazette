/* ---------- Torrent (#torrent) ----------
   Curated notable films (festivals, awards, Watchlist DoPs, box-office winners, critically/audience acclaimed,
   and arthouse releases) grouped chronologically across the past 12 months with direct torrent & subtitle links. */
import { $, G, dm, esc, getJSON, safeUrl, when } from "./state.js";
import { HOME_VIDEO_CONFIG, TORRENT_LINKS, SUBTITLE_LINKS, fillLink } from "./homevideoconfig.js";

var HV={data:null,err:false,loading:false,wait:[]};
var CAT_LABEL={blockbuster:"Box Office",acclaimed:"Acclaimed",arthouse:"Arthouse",awards:"Awards",festival:"Festival",watchlist_dop:"Watchlist DoP"};
var MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
var TYPE={SVOD:"Streaming",PVOD:"Digital"};

function todayStr(){return new Date(Date.now()+7*3600000).toISOString().slice(0,10)}
function shiftDate(iso,days){return new Date(Date.parse(iso+"T00:00:00Z")+days*86400000).toISOString().slice(0,10)}
function loadHV(done){
  if(done)HV.wait.push(done);
  if(HV.data||HV.loading){if(HV.data)flush();return}
  HV.loading=true;HV.err=false;
  getJSON(HOME_VIDEO_CONFIG.dataUrl).then(function(v){if(!v||!Array.isArray(v.films))throw new Error("bad");HV.data=v},function(){HV.err=true}).then(function(){HV.loading=false;flush()});
}
function flush(){var w=HV.wait;HV.wait=[];w.forEach(function(f){try{f()}catch(e){}})}
function availDate(f,today){return[f.vod,f.disc].filter(function(r){return r&&r.date&&r.date<=today}).map(function(r){return r.date}).sort()[0]||""}
function nextDate(f,today){return[f.vod,f.disc].filter(function(r){return r&&r.date&&r.date>today}).map(function(r){return r.date}).sort()[0]||""}
function newCount(){return 0}
function hvInitBadge(onChange){if(G.hvNew){G.hvNew=0;if(onChange)onChange()}}
function fmtDate(d){if(!d)return"";var p=d.split("-");return dm(new Date(Date.UTC(+p[0],+p[1]-1,+p[2])))}
function fmtMonth(ym){var p=ym.split("-");return(MONTHS[+p[1]-1]||ym)+" "+p[0]}
function fmtMoney(n){if(!(n>=1e6))return"";return n>=1e9?"$"+(n/1e9).toFixed(2).replace(/\.?0+$/,"")+"B":"$"+Math.round(n/1e6)+"M"}

function pills(f,today){
  var out=[];
  if(f.vod&&f.vod.date){
    var v=f.vod.date<=today;
    var on=f.vod.on||TYPE[f.vod.type]||f.vod.type||"";
    out.push('<span class="hv-p'+(v?" on":"")+'">VOD · '+(v?"Released "+esc(fmtDate(f.vod.date)):esc(fmtDate(f.vod.date)))+(on?" · "+esc(on):"")+"</span>");
  }
  if(f.disc&&f.disc.date){
    var d=f.disc.date<=today;
    out.push('<span class="hv-p'+(d?" on":"")+'">'+esc((f.disc.fmt&&f.disc.fmt.length?f.disc.fmt.join(" / "):"Blu-ray"))+" · "+(d?"Out "+esc(fmtDate(f.disc.date)):esc(fmtDate(f.disc.date)))+"</span>");
  }
  if(!out.length)out.push('<span class="hv-p">Release date TBA</span>');
  return out.join("");
}

function sigLine(f){
  var s=f.sig||{},parts=[];
  var ir=parseFloat(s.imdbRating||s.rating||0);
  if(ir>0)parts.push("IMDb "+ir.toFixed(1));
  else if(Number(s.tmdbScore)>=5&&Number(s.tmdbVotes)>=20)parts.push("TMDB "+Number(s.tmdbScore).toFixed(1));
  var rt=typeof s.rt==="number"?s.rt:parseInt(String(s.rt||"").replace(/[^\d]/g,""),10);
  if(rt>0)parts.push("RT "+rt+"%");
  var mc=parseInt(s.mc||s.metacritic||0,10);
  if(mc>0)parts.push("MC "+mc);
  var gro=Math.max(Number(s.gro)||0,Number(s.boxOffice)||0);
  if(gro>=1e6)parts.push("Box Office "+fmtMoney(gro));
  var st=(f.disc&&f.disc.studio)||s.dist||s.studio||(Array.isArray(s.companies)&&s.companies[0])||"";
  if(st&&(!f.vod||!f.vod.on||st.toLowerCase()!==f.vod.on.toLowerCase()))parts.push(st);
  return parts.length?'<p class="hv-cr hv-sig">'+esc(parts.join(" · "))+"</p>":"";
}

function links(L,f){return L.map(function(t){var l=fillLink(t,f);return l?'<a href="'+esc(l.href)+'" target="_blank" rel="noopener noreferrer">'+esc(l.label)+" ↗</a>":""}).join("")}

function badgeHtml(f){
  var catTags=(f.cats||[]).filter(function(c){return c==="blockbuster"||c==="acclaimed"||c==="arthouse"||c==="watchlist_dop"}).map(function(c){return'<span class="hv-b">'+esc(CAT_LABEL[c])+"</span>"}).join("");
  var fests=f.fest||[];
  var awTags=(f.badges||[]).map(function(b){
    var hit=fests.find(function(e){return e&&e.id&&e.n&&b.indexOf(e.n)===0});
    return hit?'<a class="hv-b aw" href="#festival-'+esc(hit.id)+'">'+esc(b)+"</a>":'<span class="hv-b aw">'+esc(b)+"</span>";
  }).join("");
  return catTags||awTags?'<div class="hv-bs">'+catTags+awTags+"</div>":"";
}

function card(f,today){
  var img=safeUrl(f.img||"");
  var ot=f.ot&&f.ot.toLowerCase()!==f.t.toLowerCase()?'<p class="hv-cr hv-ot">'+esc(f.ot)+"</p>":"";
  return'<li class="hv-card" data-k="'+esc(f.k)+'">'
    +(img?'<img class="hv-cv" src="'+esc(img)+'" alt="" loading="lazy" decoding="async" width="96" height="144" referrerpolicy="no-referrer" data-jk="1">':'<div class="hv-cv hv-jk" aria-hidden="true">'+esc(f.t)+"</div>")
    +'<div class="hv-bd"><h3 class="hv-t">'+esc(f.t)+(f.y?' <span class="hv-y">'+esc(String(f.y))+"</span>":"")+"</h3>"
    +ot+sigLine(f)
    +((f.dir||[]).length?'<p class="hv-cr">Director: '+esc(f.dir.join(", "))+"</p>":"")
    +((f.dop||[]).length?'<p class="hv-cr">DoP: '+f.dop.map(function(d){return d.s?'<a href="#dop-'+esc(d.s)+'">'+esc(d.n)+"</a>":esc(d.n)}).join(", ")+"</p>":"")
    +'<div class="hv-ps">'+pills(f,today)+"</div>"
    +badgeHtml(f)
    +'<p class="hv-l"><span class="hv-lh">Torrent</span>'+links(TORRENT_LINKS,f)+"</p>"
    +'<p class="hv-l"><span class="hv-lh">Subtitles (EN / VI)</span>'+links(SUBTITLE_LINKS,f)+"</p>"
    +"</div></li>";
}

function renderHomeVideo(){
  var box=$("hvBox");if(!box)return;
  if($("hvSub"))$("hvSub").textContent="";
  if(!HV.data){
    if(!HV.err)loadHV(renderHomeVideo);
    box.innerHTML=HV.err?'<p class="empty lerr" role="alert"><b>Film list could not be loaded.</b> <button type="button" class="linkbtn" id="hvRetry">Retry</button></p>':'<p class="empty">Loading films…</p>';
    return;
  }
  var d=HV.data,today=todayStr(),weekStart=shiftDate(today,-6),yearStart=shiftDate(today,-365);
  var cat=G.hvCat||"",q=(G.hvQ||"").toLowerCase().trim();
  var keep=function(x){
    var a=availDate(x,today);
    if(!q&&(!a||a<yearStart))return false;
    if(cat&&(x.cats||[]).indexOf(cat)<0)return false;
    if(q){
      var hay=[x.t,x.ot||"",(x.dir||[]).join(" "),(x.dop||[]).map(function(z){return z.n}).join(" "),(x.badges||[]).join(" "),(x.vod&&x.vod.on)||"",(x.disc&&x.disc.studio)||"",(x.sig&&Array.isArray(x.sig.companies)?x.sig.companies.join(" "):"")].join(" ").toLowerCase();
      if(hay.indexOf(q)<0)return false;
    }
    return true;
  };
  var L=d.films.filter(keep);
  L.sort(function(a,b){
    var x=availDate(a,today),y=availDate(b,today);
    if(x||y)return x&&y?(x<y?1:x>y?-1:0):(x?-1:1);
    var p=nextDate(a,today),r=nextDate(b,today);
    if(p||r)return p&&r?(p<r?-1:p>r?1:0):(p?-1:1);
    return a.t.localeCompare(b.t);
  });

  var groups=[],gMap={};
  var pushGroup=function(id,label,film){if(!gMap[id]){gMap[id]={label:label,items:[]};groups.push(gMap[id])}gMap[id].items.push(film)};
  L.forEach(function(x){
    var a=availDate(x,today);
    if(a){
      if(a>=weekStart)pushGroup("week","This week",x);
      else{var ym=a.slice(0,7);pushGroup("m:"+ym,fmtMonth(ym),x)}
    }else{
      pushGroup("upcoming","Upcoming",x);
    }
  });

  var opts=[["","All films"],["blockbuster","Box Office"],["acclaimed","Acclaimed"],["arthouse","Arthouse"],["awards","Awards"],["festival","Festivals"],["watchlist_dop","Watchlist DoPs"]];
  var body=groups.length?groups.map(function(g){
    return'<h3 class="dayh">'+esc(g.label)+" <span>"+g.items.length+'</span></h3><ul class="hv-list">'+g.items.map(function(x){return card(x,today)}).join("")+"</ul>";
  }).join(""):'<p class="empty">No film here'+(cat||q?" with these filters":"")+".</p>";

  box.innerHTML='<div class="hv-tools"><label class="vh" for="hvCat">Category</label><select id="hvCat">'+opts.map(function(o){return'<option value="'+esc(o[0])+'"'+(o[0]===cat?" selected":"")+">"+esc(o[1])+"</option>"}).join("")+'</select><label class="vh" for="hvQ">Search films</label><input id="hvQ" type="search" placeholder="Title, original title, director, DoP, studio (incl. upcoming)…" value="'+esc(G.hvQ||"")+'" autocomplete="off"></div>'
    +'<p class="rl-src">Past 12 months on VOD &amp; Blu-ray (type to also search upcoming)'+(d.updatedAt?" · updated "+esc(when(d.updatedAt)):"")+"</p>"
    +body;
}
function hvClick(e){
  var t=e.target.closest&&e.target.closest("#hvRetry");if(!t)return;
  if(t.id==="hvRetry"){HV.err=false;renderHomeVideo()}
}
function hvInput(e){
  var t=e.target;if(!t)return;
  if(t.id==="hvCat"){G.hvCat=t.value;renderHomeVideo();var s=$("hvCat");if(s)s.focus();return}
  if(t.id==="hvQ"){G.hvQ=t.value;var pos=t.selectionStart;renderHomeVideo();var i=$("hvQ");if(i){i.focus();try{i.setSelectionRange(pos,pos)}catch(x){}}}
}
document.addEventListener("error",function(e){var im=e.target;if(im&&im.tagName==="IMG"&&im.classList&&im.classList.contains("hv-cv")){var j=document.createElement("div");j.className="hv-cv hv-jk";j.setAttribute("aria-hidden","true");var c=im.closest(".hv-card");j.textContent=c?(c.querySelector(".hv-t")||{}).firstChild&&c.querySelector(".hv-t").firstChild.textContent||"":"";im.replaceWith(j)}},true);
export { HOME_VIDEO_CONFIG, renderHomeVideo, hvClick, hvInput, hvInitBadge, newCount };
