/* ---------- Screenplays (#screenplays) ----------
   Feature film screenplays and TV series teleplays / pilots / series bibles from data/screenplays.json.
   Separate Films & TV Series sub-tabs with dedicated 5-tag bars, stacked editorial credits, and lazy cross-link chip. */
import { $, esc, safeUrl, norm, slug, getJSON, plural, when, ui, wlFind } from "./state.js?v=b1373db";

var SP={data:null,err:false,loading:false,wait:[],byKey:{},byImdb:{},byDop:{},route:null};
var MEDIA=[["film","Films"],["series","TV Series"]];
var FILM_TAGS=[
  ["screenplay-award","Screenplay Awards"],
  ["best-picture","Best Picture"],
  ["cinematography-award","Cinematography"],
  ["watchlist-dop","DoP Watchlist"],
  ["box-office","Box Office"]
];
var SERIES_TAGS=[
  ["screenplay-award","Screenplay Awards"],
  ["best-series","Best Series"],
  ["cinematography-award","Cinematography"],
  ["watchlist-dop","DoP Watchlist"],
  ["acclaimed","Acclaimed"]
];
var TAG_LABEL={
  "screenplay-award":"Screenplay Award",
  "best-picture":"Best Picture",
  "best-series":"Best Series",
  "cinematography-award":"Cinematography",
  "watchlist-dop":"DoP Watchlist",
  "box-office":"Box Office",
  acclaimed:"Acclaimed"
};
var st={media:"film",tag:"",year:"",q:"",dop:"",lim:48};

function tagsForMedia(m){return m==="series"?SERIES_TAGS:FILM_TAGS}

function loadScreenplays(done){
  if(done)SP.wait.push(done);
  if(SP.data||SP.loading){if(SP.data)flush();return}
  SP.loading=true;SP.err=false;
  getJSON("screenplays.json").then(function(v){
    if(!v||!Array.isArray(v.items))throw new Error("bad");
    var byKey=Object.create(null),byImdb=Object.create(null),byDop=Object.create(null);
    v.items.forEach(function(x){
      if(!x.primaryUrl&&x.pdfStatus==="live"&&safeUrl(x.originalPdfUrl)){x.primaryUrl=x.originalPdfUrl;x.linkType="pdf";x.writers=x.writers||x.writersFromSource||[]}
      var k=norm(x.title||"");
      if(k){if(Object.prototype.hasOwnProperty.call(byKey,k)&&byKey[k]?.year!==x.year)byKey[k]=null;else if(!Object.prototype.hasOwnProperty.call(byKey,k))byKey[k]=x;}
      if(x.imdbId&&!byImdb[x.imdbId])byImdb[x.imdbId]=x;
      if(x.dop){var dk=slug(x.dop);(byDop[dk]=byDop[dk]||{name:x.dop,items:[]}).items.push(x)}
    });
    indexSeries(v.items);
    SP.data=v;SP.byKey=byKey;SP.byImdb=byImdb;SP.byDop=byDop;
    // Fill only the cards still mounted when the catalogue arrives, without resetting the view.
    document.querySelectorAll("template[data-sp-pending]").forEach(function(el){
      el.outerHTML=scriptChipHTML(el.dataset.spPending,el.dataset.spImdb);
    });
  }).catch(function(){SP.err=true}).then(function(){SP.loading=false;flush()});
}
function flush(){var w=SP.wait;SP.wait=[];w.forEach(function(f){try{f()}catch(e){}})}

function findScreenplay(title,imdbId){
  if(!SP.data)return null;
  if(imdbId&&SP.byImdb[imdbId])return SP.byImdb[imdbId];
  var k=norm(title||"");
  var hit=k?SP.byKey[k]:null;return hit&&imdbId&&hit.imdbId&&hit.imdbId!==imdbId?null:hit||null;
}
function normalizeScriptSlugUrl(raw){
  var u=safeUrl(raw);
  if(!u)return"";
  try{
    var p=new URL(u);
    if((p.hostname==="scriptslug.com"||p.hostname==="www.scriptslug.com")&&p.pathname.indexOf("/script/")===0){
      if(!p.searchParams.has("page"))p.searchParams.set("page","1");
      return p.toString();
    }
    return u;
  }catch(e){return u}
}

function resolveReadUrl(x){
  if(!x)return"";
  var st0=String(x.originalStatus||x.pdfStatus||x.status||"").toLowerCase();
  var dead=st0==="expired"||st0==="blocked"||st0==="non-pdf";
  var orig=normalizeScriptSlugUrl(x.originalPdfUrl||x.primaryUrl||"");
  var r2=safeUrl(x.r2Url||"");
  if(orig&&!dead)return orig;
  if(r2)return r2;
  var mirrors=(x.alternatePdfUrls||[]).concat(x.alternateLinks||[]);
  for(var i=0;i<mirrors.length;i++){
    var m=mirrors[i];if(!m)continue;
    var ms=String(m.status||m.pdfStatus||"").toLowerCase();
    if(ms==="expired"||ms==="blocked"||ms==="non-pdf")continue;
    var mu=normalizeScriptSlugUrl(m.url||m.originalPdfUrl||"");
    if(mu)return mu;
  }
  return orig||"";
}

function scriptChipHTML(title,imdbId){
  if(!SP.data){
    if(!SP.err&&!SP.loading)loadScreenplays();
    return '<template data-sp-pending="'+esc(title)+'" data-sp-imdb="'+esc(imdbId)+'"></template>';
  }
  var x=findScreenplay(title,imdbId);
  if(!x)return"";
  var u=resolveReadUrl(x);
  if(u)return' <a class="sp-chip" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" title="Read screenplay ('+esc(x.sourceName||"Script")+')">Script ↗</a>';
  return' <a class="sp-chip" href="#screenplays">Script</a>';
}
function dopScreenplaysHTML(k,name,onLoad){
  if(!SP.data){if(!SP.err)loadScreenplays(onLoad);return""}
  var d=SP.byDop[k];
  if(!d||!d.items.length)return"";
  var L=d.items;
  return'<div class="dop-bk"><b>Screenplays shot by '+esc(name||d.name)+"</b> ("+L.length+"): "+L.slice(0,5).map(function(x){var u=resolveReadUrl(x);return u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer"><i>'+esc(x.title)+"</i></a>":"<i>"+esc(x.title)+"</i>"}).join(", ")+(L.length>5?", …":"")+' · <a href="#screenplays-dop-'+esc(k)+'">See in Screenplays ›</a></div>';
}

function poster(x){
  var u=safeUrl(x.posterPath);
  var jk='<div class="bk-jk" aria-hidden="true"><b>'+esc(x.title)+"</b>"+((x.writers||[]).length?"<span>"+esc(x.writers.slice(0,2).join(", "))+"</span>":"")+(x.year?"<i>"+esc(String(x.year))+"</i>":"")+"</div>";
  var badge=x.mediaType==="series"?'<span class="sp-mb">'+(x.scriptType==="Series Bible"?"Bible":x.scriptType==="Pilot"?"TV · Pilot":"TV")+"</span>":"";
  return'<div class="bk-cv sp-cv">'+badge+(u?'<img src="'+esc(u)+'" alt="" width="200" height="300" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-jk="1"><template class="bk-jt">'+jk+"</template>":jk)+"</div>";
}

var AWARD_PRESTIGE_RANK={
  film:[
    [1,"oscars",/academy\s+awards|oscar/i],
    [2,"bafta",/\bbafta\b/i],
    [3,"cannes",/\bcannes\b|palme\s+d['’]or/i],
    [4,"venice",/\bvenice\b|golden\s+lion|golden\s+osella/i],
    [5,"berlinale",/\bberlin(?:ale)?\b|golden\s+bear|silver\s+bear/i],
    [6,"wga",/\bwga\b|writers\s+guild/i],
    [7,"asc",/\basc\b|american\s+society\s+of\s+cinematographers/i],
    [8,"camerimage",/camerimage|golden\s+frog|silver\s+frog|bronze\s+frog/i],
    [9,"bsc",/\bbsc\b|british\s+society\s+of\s+cinematographers/i],
    [10,"golden-globes",/golden\s+globe/i],
    [11,"critics-choice",/critics['’]?\s+choice/i],
    [12,"indie-euro",/independent\s+spirit|spirit\s+awards|\bgotham\b|\befa\b|european\s+film|\bbifa\b|c[eé]sar|asian\s+film\s+awards/i],
    [13,"major-festival",/sundance|san\s+sebasti[aá]n|karlovy\s+vary|locarno|\btiff\b|toronto|telluride|\bnyff\b|new\s+york\s+film|rotterdam|\biffr\b|annecy|\bbfi\b|london\s+film|busan|tokyo|tallinn/i]
  ],
  series:[
    [1,"emmys",/\bemmy|emmys\b/i],
    [2,"bafta-tv",/\bbafta\b/i],
    [3,"wga-tv",/\bwga\b|writers\s+guild/i],
    [4,"craft-tv",/\basc\b|\bbsc\b|camerimage/i],
    [5,"major-tv",/golden\s+globe|peabody|critics['’]?\s+choice/i],
    [6,"tv-festival",/canneseries|series\s+mania|berlinale\s+series|\bgotham\b|independent\s+spirit|spirit\s+awards/i]
  ]
};

function awardPrestigeInfo(name,mediaType){
  var s=String(name||"").trim();
  var list=mediaType==="series"?AWARD_PRESTIGE_RANK.series:AWARD_PRESTIGE_RANK.film;
  var fallback=mediaType==="series"?7:13;
  for(var i=0;i<list.length;i++){
    if(list[i][2].test(s))return{rank:list[i][0],bodyKey:list[i][1]};
  }
  return{rank:fallback,bodyKey:norm(shortAward(s))||"other"};
}
function isWinner(a){return!!(a&&(a.status==="winner"||a.won))}
function shortAward(name){
  return String(name||"")
    .replace(/Academy Awards/i,"Oscar")
    .replace(/BAFTA Film Awards|BAFTA TV Craft|BAFTA TV/i,"BAFTA")
    .replace(/Creative Arts Emmys|Emmy Awards/i,"Emmy")
    .replace(/WGA Awards/i,"WGA")
    .replace(/ASC Awards/i,"ASC")
    .replace(/BSC Awards/i,"BSC")
    .replace(/Golden Globes/i,"Golden Globe")
    .replace(/Critics Choice/i,"Critics Choice");
}

function buildAwardBadges(x){
  var m=x.mediaType==="series"?"series":"film";
  var byBody=Object.create(null);
  function consider(rawAward,noun,won,kindPri,clsBase,isFestOnly){
    var info=awardPrestigeInfo(rawAward,m);
    var sh=shortAward(rawAward);
    var bodyKey=info.rank<=11||(m==="series"&&info.rank<=3)?info.bodyKey:norm(sh||rawAward);
    var lbl=isFestOnly?sh:(sh?sh+" ":"")+noun+(won?" Winner":" Nominee");
    var cand={rank:info.rank,won:won?1:0,kindPri:kindPri,lbl:lbl,cls:won?"bk-b canon":clsBase,bodyKey:bodyKey};
    var prev=byBody[bodyKey];
    if(!prev||cand.won>prev.won||(cand.won===prev.won&&cand.kindPri<prev.kindPri)){
      byBody[bodyKey]=cand;
    }
  }
  (x.screenplayAwards||[]).forEach(function(a){consider(a.award,"Screenplay",isWinner(a),1,"bk-b new",false)});
  if(m==="film")(x.bestPictureAwards||[]).forEach(function(a){consider(a.award,"Best Picture",isWinner(a),2,"bk-b",false)});
  else (x.bestSeriesAwards||[]).forEach(function(a){consider(a.award,"Best Series",isWinner(a),2,"bk-b",false)});
  (x.cinematographyAwards||[]).forEach(function(a){consider(a.award,"Cinematography",isWinner(a),3,"bk-b",false)});
  (x.festivals||[]).forEach(function(f){consider(f,"",false,4,"lab",true)});

  var list=Object.keys(byBody).map(function(k){return byBody[k]});
  if(!list.length){
    var t=x.tags||[];
    if(t.indexOf("screenplay-award")>-1)list.push({rank:14,won:0,kindPri:1,lbl:"Screenplay Award",cls:"bk-b new"});
    if(t.indexOf("best-picture")>-1)list.push({rank:14,won:0,kindPri:2,lbl:"Best Picture",cls:"bk-b"});
    if(t.indexOf("best-series")>-1)list.push({rank:14,won:0,kindPri:2,lbl:"Best Series",cls:"bk-b"});
    if(t.indexOf("cinematography-award")>-1)list.push({rank:14,won:0,kindPri:3,lbl:"Cinematography",cls:"bk-b"});
  }
  list.sort(function(a,b){return a.rank-b.rank||b.won-a.won||a.kindPri-b.kindPri||a.lbl.localeCompare(b.lbl,"en")});
  return list.slice(0,5);
}

function creditsHTML(x){
  var rows=[];
  if((x.writers||[]).length){
    rows.push('<div class="sp-cr-row"><dt>Written by</dt><dd>'+esc(x.writers.join(", "))+"</dd></div>");
  }
  if(x.mediaType==="series"&&(x.creators||[]).length){
    rows.push('<div class="sp-cr-row"><dt>Created by</dt><dd>'+esc(x.creators.join(", "))+"</dd></div>");
  }
  if(x.director){
    rows.push('<div class="sp-cr-row"><dt>Directed by</dt><dd>'+esc(x.director)+"</dd></div>");
  }
  if(x.dop){
    var w=wlFind(x.dop);
    var val=w?'<a class="sp-dop-link" href="#dop-'+esc(slug(w.name))+'">'+esc(w.name)+"</a>":esc(x.dop);
    rows.push('<div class="sp-cr-row"><dt>Shot by</dt><dd>'+val+"</dd></div>");
  }
  return rows.length?'<dl class="sp-cr">'+rows.join("")+"</dl>":"";
}

// Resolve missing IDs against the whole catalogue so filters cannot change identity.
var seriesKeys=new WeakMap();
function indexSeries(items){
  var ids=new Map();
  function titleKey(x){return norm(x.title)+"|"+(x.year||"")}
  items.forEach(function(x){
    if(x.mediaType!=="series"||!x.imdbId)return;
    var key=titleKey(x);
    if(!ids.has(key))ids.set(key,x.imdbId);
    else if(ids.get(key)!==x.imdbId)ids.set(key,null);
  });
  items.forEach(function(x){
    if(x.mediaType!=="series")return;
    var key=titleKey(x);
    seriesKeys.set(x,x.imdbId||ids.get(key)||key);
  });
}

// Group after filtering and sorting, before pagination. The first match sets the year and rank.
function groupScripts(items){
  var groups=new Map();
  items.forEach(function(x){
    var key=seriesKeys.get(x)||x;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(x);
  });
  return Array.from(groups.values());
}

function episodeOrder(x){
  var label=x.episodeLabel||"";
  return /^s\d+e\d+/i.test(label)?label:x.scriptType==="Pilot"?"S0E0":"Z"+label;
}

function card(scripts,hl){
  var x=scripts[0],body;
  if(scripts.length===1){
    body=(x.episodeLabel?'<p class="bk-st">'+esc(x.episodeLabel)+"</p>":"")+scriptBody(x);
  }else{
    x={...x,scriptType:"Series",writers:[],posterPath:scripts.find(function(s){return s.posterPath})?.posterPath};
    body='<p class="bk-st">'+scripts.length+' scripts</p>'+scripts.slice().sort(function(a,b){
      return episodeOrder(a).localeCompare(episodeOrder(b),"en",{numeric:true});
    }).map(function(s){
      var label=s.episodeLabel||s.scriptType||"Script";
      if(s.sourceName)label+=" · "+s.sourceName;
      return '<details class="bk-d"><summary class="bk-st">'+esc(label)+'</summary>'+scriptBody(s)+'</details>';
    }).join("");
  }
  return'<article class="bk sp-card">'+poster(x)+'<div class="bk-bd">'
    +"<"+hl+' class="bk-t">'+esc(x.title)+(x.year?' <span class="na">('+esc(String(x.year))+")</span>":"")+"</"+hl+">"
    +body+"</div></article>";
}

function scriptBody(x){
  var u=resolveReadUrl(x);
  var tags=x.tags||[];
  var chips=[];
  // 1. Filter / Qualification tags FIRST (never interleaved with awards)
  if(tags.indexOf("watchlist-dop")>-1)chips.push('<span class="bk-b pre" data-sp-badge="filter">DoP Watchlist</span>');
  if(x.mediaType==="film"&&tags.indexOf("box-office")>-1)chips.push('<span class="lab" data-sp-badge="filter">Box Office</span>');
  if(x.mediaType==="series"&&tags.indexOf("acclaimed")>-1)chips.push('<span class="lab" data-sp-badge="filter">Acclaimed</span>');
  // 2. Award & Festival tags SECOND (strictly sorted by AWARD_PRESTIGE_RANK: Oscar/Emmy first, winner before nominee)
  buildAwardBadges(x).forEach(function(b){
    chips.push('<span class="'+b.cls+'" data-sp-badge="award">'+esc(b.lbl)+"</span>");
  });
  // 3. Subtle trailing draft/origin label LAST (e.g. FYC)
  if(x.draftInfo)chips.push('<span class="sp-draft" data-sp-badge="draft">'+esc(x.draftInfo)+"</span>");

  var alts=(x.alternateLinks||[]).filter(function(a){return safeUrl(a.url)}).slice(0,4).map(function(a){
    return'<a href="'+esc(normalizeScriptSlugUrl(a.url))+'" target="_blank" rel="noopener noreferrer">'+(esc(a.label||"Mirror"))+(a.accessType==="login-required"?" (login)":"")+"</a>";
  }).join(" · ");
  if(x.roundup&&safeUrl(x.roundup))alts+=(alts?" · ":"")+'<a href="'+esc(safeUrl(x.roundup))+'" target="_blank" rel="noopener noreferrer">The Playlist ↗</a>';
  return creditsHTML(x)
    +(chips.length?'<div class="bk-tags">'+chips.join("")+"</div>":"")
    +'<div class="sp-act">'+(u?'<a class="btn sp-btn" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">Read</a>':"")
    +(x.accessType==="login-required"?'<span class="na">Free login on source</span>':"")
    +(alts?'<span class="sp-alt">'+alts+"</span>":"")
    +"</div>";
}

function hay(x){
  return x._h||(x._h=norm([
    x.title,x.episodeLabel,(x.writers||[]).join(" "),(x.creators||[]).join(" "),x.director,x.dop,x.year,x.sourceName,x.primaryUrl,
    (x.festivals||[]).join(" "),
    (x.alternateLinks||[]).map(function(a){return a.label}).join(" "),
    (x.screenplayAwards||[]).map(function(a){return a.award+" "+a.category}).join(" "),
    (x.bestPictureAwards||[]).map(function(a){return a.award+" "+a.category}).join(" "),
    (x.bestSeriesAwards||[]).map(function(a){return a.award+" "+a.category}).join(" "),
    (x.cinematographyAwards||[]).map(function(a){return a.award+" "+a.category}).join(" "),
    (x.tags||[]).join(" ")
  ].join(" ")));
}

function filtered(mediaOverride,ignoreTag){
  var L=SP.data.items,q=norm(st.q.trim()),m=mediaOverride||st.media;
  var activeTag=ignoreTag?"":st.tag;
  return L.filter(function(x){
    if(x.mediaType!==m)return false;
    if(activeTag&&(x.tags||[]).indexOf(activeTag)<0)return false;
    if(st.year&&String(x.year||"")!==st.year)return false;
    if(st.dop&&(!x.dop||slug(x.dop)!==st.dop))return false;
    return!q||hay(x).indexOf(q)>-1;
  });
}

function bestPrestigeScore(x){
  var m=x.mediaType==="series"?"series":"film";
  var all=(x.screenplayAwards||[]).concat(m==="film"?(x.bestPictureAwards||[]):(x.bestSeriesAwards||[]),x.cinematographyAwards||[]);
  var best=0;
  all.forEach(function(a){
    var r=awardPrestigeInfo(a.award,m).rank;
    var tierBase=(20-r)*100+(isWinner(a)?50:0);
    if(tierBase>best)best=tierBase;
  });
  var tags=x.tags||[];
  if(!best&&tags.indexOf("screenplay-award")>-1)best=400;
  if(tags.indexOf("watchlist-dop")>-1)best+=30;
  if(tags.indexOf("box-office")>-1||tags.indexOf("acclaimed")>-1)best+=15;
  if((x.festivals||[]).length)best+=5;
  return best;
}

function winnerBoostForTag(x,tag){
  if(tag==="screenplay-award")return(x.screenplayAwards||[]).some(isWinner)?1:0;
  if(tag==="best-picture")return(x.bestPictureAwards||[]).some(isWinner)?1:0;
  if(tag==="best-series")return(x.bestSeriesAwards||[]).some(isWinner)?1:0;
  if(tag==="cinematography-award")return(x.cinematographyAwards||[]).some(isWinner)?1:0;
  return 0;
}

function sorted(L){
  return L.slice().sort(function(a,b){
    return(b.year||0)-(a.year||0)
      ||winnerBoostForTag(b,st.tag)-winnerBoostForTag(a,st.tag)
      ||bestPrestigeScore(b)-bestPrestigeScore(a)
      ||a.title.localeCompare(b.title,"en");
  });
}

function yearGroupLabel(y){
  var cy=new Date().getFullYear();
  if(!y)return"Archive";
  if(y>=cy-2)return String(y);
  return"Archive";
}

function tagBarHTML(){
  return tagsForMedia(st.media).map(function(t){
    return'<button type="button" class="chip" data-sptag="'+t[0]+'" aria-pressed="'+(st.tag===t[0])+'">'+esc(t[1])+"</button>";
  }).join("");
}

function yearOptionsHTML(){
  var yrs={};
  SP.data.items.forEach(function(x){
    if(x.mediaType===st.media&&x.year)(yrs[x.year]||(yrs[x.year]=new Set())).add(seriesKeys.get(x)||x);
  });
  var yKeys=Object.keys(yrs).sort(function(a,b){return Number(b)-Number(a)});
  if(st.year&&!yrs[st.year])st.year="";
  return'<option value="">Any year</option>'+yKeys.map(function(y){
    return'<option value="'+esc(y)+'"'+(st.year===y?" selected":"")+">"+esc(y)+" ("+yrs[y].size+")</option>";
  }).join("");
}

function controls(){
  return'<div class="views sp-med" role="group" aria-label="Media type">'+MEDIA.map(function(m){return'<button type="button" data-spmed="'+m[0]+'" aria-pressed="'+(st.media===m[0])+'">'+m[1]+' <span class="n">'+groupScripts(filtered(m[0],true)).length+"</span></button>"}).join("")+"</div>"
    +'<div class="chips sp-tags" id="spTags" role="group" aria-label="Category filters">'+tagBarHTML()+"</div>"
    +'<div class="mtools sp-f"><input id="spQ" class="search" type="search" placeholder="Title, writer, director, DoP, source…" aria-label="Search screenplays" autocomplete="off" value="'+esc(st.q)+'">'
    +'<label class="vh" for="spYear">Year</label><select id="spYear">'+yearOptionsHTML()+"</select></div>"
    +'<div class="chips bk-act" id="spAct" role="group" aria-label="Active filter"></div>'
    +'<p class="rl-src" id="spSrc"></p><div id="spList" aria-live="polite"></div>';
}

function renderList(){
  var matches=filtered(),L=groupScripts(sorted(matches)),box=$("spList"),shown=L.slice(0,st.lim),html="";
  if(shown.length){
    var groups=[],by={};
    shown.forEach(function(x){var g=yearGroupLabel(x[0].year);if(!by[g]){by[g]=[];groups.push(g)}by[g].push(x)});
    html=groups.map(function(g){return'<h3 class="dayh">'+esc(g)+' <span class="n">'+by[g].length+'</span></h3><div class="bk-grid">'+by[g].map(function(x){return card(x,"h4")}).join("")+"</div>"}).join("");
    if(L.length>st.lim)html+='<button type="button" class="more" id="spMore">Show more ('+(L.length-st.lim)+")</button>";
  }
  box.innerHTML=html||'<p class="empty">No screenplays matching these filters.</p>';
  box.querySelectorAll("img[data-jk]").forEach(function(im){var swap=function(){var t=im.parentNode.querySelector("template.bk-jt");if(t){im.insertAdjacentHTML("afterend",t.innerHTML);t.remove()}im.remove()};if(im.complete&&!im.naturalWidth&&im.getAttribute("src"))swap();else im.addEventListener("error",swap,{once:true})});
  document.querySelectorAll("#spBox [data-spmed]").forEach(function(b){var k=b.getAttribute("data-spmed");b.setAttribute("aria-pressed",String(st.media===k));b.querySelector(".n").textContent=groupScripts(filtered(k,true)).length});
  if($("spTags"))$("spTags").innerHTML=tagBarHTML();
  if($("spYear")){$("spYear").innerHTML=yearOptionsHTML();$("spYear").value=st.year}
  var dopN=st.dop&&SP.byDop[st.dop]?SP.byDop[st.dop].name:st.dop;
  $("spAct").innerHTML=st.dop?'<button type="button" class="chip-x" data-spdop="" aria-label="Remove filter: DoP '+esc(dopN)+'">DoP: '+esc(dopN)+" ✕</button>":"";
  var m=SP.data.meta||{};
  $("spSrc").innerHTML=(st.media==="series"?L.length+" series · ":"")+esc(plural(matches.length,"script","scripts"))+(m.generatedAt?" · updated "+esc(when(m.generatedAt)):"");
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
  // Apply a profile link once per navigation, leaving subsequent filter edits intact.
  if(ui.r&&ui.r!==SP.route){
    SP.route=ui.r;
    var p=ui.r.p,person=p&&SP.byDop[p];
    if(person||st.dop)st.lim=48;
    st.dop=person?p:"";
    if(person){
      clearTimeout(spQT);
      st.q=st.year=st.tag="";
      if($("spQ"))$("spQ").value="";
      if(!person.items.some(function(x){return x.mediaType===st.media}))st.media=person.items[0].mediaType;
    }
  }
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
  if(t.hasAttribute("data-spdop")){
    st.dop="";st.lim=48;
    if(ui.r&&ui.r.v==="screenplays")ui.r.p=null;
    if(location.hash!=="#screenplays")history.replaceState(null,"","#screenplays");
    renderList();return
  }
  if(t.hasAttribute("data-spmed")){
    var nextM=t.getAttribute("data-spmed");
    if(nextM!==st.media){
      st.media=nextM;
      var valid=tagsForMedia(nextM).some(function(x){return x[0]===st.tag});
      if(!valid)st.tag="";
      st.year="";
      st.lim=48;
    }
  }else{
    var clicked=t.getAttribute("data-sptag");
    st.tag=(st.tag===clicked?"":clicked);
    st.lim=48;
  }
  renderList();
}
var spQT=null;
function screenplaysInput(e){
  if(e.target.id==="spQ"){clearTimeout(spQT);var v=e.target.value;spQT=setTimeout(function(){st.q=v;st.lim=48;renderList()},120)}
  else if(e.target.id==="spYear"){st.year=e.target.value;st.lim=48;renderList()}
}

export { loadScreenplays, findScreenplay, scriptChipHTML, dopScreenplaysHTML, renderScreenplays, screenplaysClick, screenplaysInput };
