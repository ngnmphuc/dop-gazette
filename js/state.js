// state.js: Constants, shared state (D, ui, G), helpers, read stories, toast, data loading (fetch, polling, IndexedDB-free JSON).
// ES module, loaded by index.html without a build step.
import { excludedPromo } from "./cinegate.js?v=b1373db";
import { refresh, renderChrome, renderView } from "./router.js?v=b1373db";
import { wlNames } from "./watchlist.js?v=b1373db";
import { festList } from "./festivals.js?v=b1373db";
import { stripPublisher } from "./dedupe.js?v=b1373db";
var $=function(id){return document.getElementById(id)};
var ALL="All",PAGE=40,POLL_MS=5*60000;
var REPO="https://github.com/ngnmphuc/dop-gazette";
var CATS=[["interviews","Interviews","Interview"],["podcasts","Podcasts","Podcast"],["video","Video","Video"],["bts","Behind the Scenes","BTS"],["masterclasses","Masterclasses","Masterclass"],["analysis","Analysis","Analysis"],["projects","Film Projects","Project"],["awards","Awards","Awards"],["industry","Industry News","News"]];
// Type filters at the top of Latest. Podcasts, video, awards and industry news have no filter: they have their own
// pages (Podcasts, Reels, Festivals & Awards) or are simply Latest.
// Home has two parts (24 Dec 2026): Cinematography and Film News, each with its own tabs. The third field says which
// part it belongs to. Each part has five subjects: js/cinegate.js CINE_PILLARS and js/filmpillars.js PILLARS (24 Dec 2026)
var PILLS=[["cinematography","All stories","cine"],["case-studies","Case Studies","cine","case_studies"],["interviews","Interviews","cine","interviews"],["gear-optics","Gear & Optics","cine","gear_optics"],["film-color","Film & Color","cine","workflow_color"],["societies","Societies & Honors","cine","societies_festivals"],
  ["news","All stories","film"],["production","Production","film","production"],["film-crafts","Craft","film","craft"],["film-interviews","Interviews","film","interviews"],["film-festivals","Awards & Festivals","film","awards_festivals"],["reviews","Reviews","film","reviews"],["box-office","Box Office","film","box_office"],
  // Each part has a television side (27 Dec 2026): Cinematography (tvc) and News (tvn) with 3 dedicated TV News sub-tabs
  ["tv","All stories","tvc"],["tv-case-studies","Case Studies","tvc","case_studies"],["tv-talks","Interviews","tvc","interviews"],["tv-gear","Gear & Optics","tvc","gear_optics"],["tv-color","Film & Color","tvc","workflow_color"],["tv-societies","Societies & Honors","tvc","societies_festivals"],
  ["news-tv","All stories","tvn"],["tv-series-news","Series & News","tvn","series_news"],["tv-craft-interviews","Craft & Interviews","tvn","craft_interviews"],["tv-awards-reviews","Awards & Reviews","tvn","awards_reviews"]];
// Tabs of before that day lead to the subject that holds their stories now
var PILL_WAS={"tv-cinematography":"tv",bts:"case-studies",analysis:"case-studies",crafts:"case-studies",masterclass:"interviews",masterclasses:"interviews",tech:"gear-optics","cine-awards":"societies",projects:"production",trailers:"production",casting:"production","film-awards":"film-festivals",criticism:"reviews","industry-news":"production",boxoffice:"box-office","tv-production":"tv-series-news","tv-crafts":"tv-craft-interviews","tv-interviews":"tv-craft-interviews","tv-awards":"tv-awards-reviews","tv-criticism":"tv-awards-reviews"};
function pillNow(c){return Object.prototype.hasOwnProperty.call(PILL_WAS,c)?PILL_WAS[c]:c}
function pillKey(c){for(var i=0;i<PILLS.length;i++)if(PILLS[i][0]===c)return PILLS[i][3]||"";return""}
function pillPart(c){for(var i=0;i<PILLS.length;i++)if(PILLS[i][0]===c)return PILLS[i][2];return"cine"}
function isPill(c){return PILLS.some(function(p){return p[0]===c})}
function pillLabel(c){for(var i=0;i<PILLS.length;i++)if(PILLS[i][0]===c)return PILLS[i][1];return""}
// Where a story's type tag leads, and the name shown for it (breadcrumbs)
function catHref(c){c=c==="projects"||c==="awards"?c:pillNow(c);return c==="projects"?"#home-production":isPill(c)?"#home-"+c:c==="podcasts"?"#podcasts":c==="video"?"#videos":c==="awards"?"#awards":"#home"}
function catCrumb(c){if(c!=="awards")c=pillNow(c);return isPill(c)?pillLabel(c):c==="podcasts"?"Podcasts":c==="video"?"Videos":c==="awards"?"Awards & Festivals":"News"}
var TECH_TAGS=[["gear","New gear"],["dop","DoPs on technique"],["cam","Cameras"],["lens","Lenses"],["light","Lighting"],["color","Color & post"],["film","Film & formats"],["grip","Movement & grip"],["vp","Virtual production"]];
var TECH_LABEL={gear:"New gear",cam:"Cameras",lens:"Lenses",light:"Lighting",color:"Color & post",film:"Film & formats",grip:"Movement & grip",vp:"Virtual production"};
var KIND_LABEL={Interview:"Interview",Podcast:"Podcast",Video:"Video",BTS:"Behind the scenes",Masterclass:"Masterclass",Analysis:"Analysis",Project:"Film project",Awards:"Awards",News:"News"};
// Stories gathered before the site switched to English carry Vietnamese kinds
var KMAP={"Phỏng vấn":"Interview","Dự án phim":"Project","Giải thưởng":"Awards","Phân tích":"Analysis","Tin":"News"};
var LANG={en:"English",vi:"Vietnamese",fr:"French",es:"Spanish",pt:"Portuguese",it:"Italian",de:"German",ko:"Korean",ja:"Japanese",zh:"Chinese",pl:"Polish",ru:"Russian",tr:"Turkish",th:"Thai",id:"Indonesian",ar:"Arabic",nl:"Dutch",sv:"Swedish",cs:"Czech",hi:"Hindi"};
var VIA={bing:"Bing News",gnews:"Google News",rss:"RSS",pod:"Podcast",yt:"YouTube",itunes:"Apple Podcasts"};
var VIEWS=["home","list","films","festivals","festival","releases","techniques","books","screenplays","read","reels","pods","search","archive","scope"];
var ADMIN_KEY="dopGazette.admin";
// NOT a security mechanism: owner mode only shows or hides tools in this browser. Anyone can turn it on; what it
// links to (GitHub issues) is checked on GitHub's side (watchlist.yml acts only on issues opened by the repo owner).
// Owner mode: ?admin=1 turns it on (remembered in this browser), ?admin=0 or the Exit button turns it off. The
// parameter is removed from the address bar at once so a shared link never carries it. Public readers never see
// the GitHub-issue tools or the links to the technical pages (Sources, Gather log); those pages still open read-only
// when their address is typed.

var HOME_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11.5 12 4.5l8.5 7"/><path d="M6 10v9.5h12V10"/></svg>';
var SEARCH_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';
var PLAY_SVG='<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1v8l7-4z"/></svg>';
var D={build:null,filmIdx:null,filmDays:{},fidx:null,filmMeta:null,flatest:[],fdays:{},off:null,offFilm:null,dup:null,dupMap:null,dupGroups:null,topics:null,wl:null,fest:null,tv:null,fstate:null,fdom:null,fruns:null,film:null};
var ui={r:{v:"home"},stg:"",wire:"cine",dtab:"all",q:"",lq:"",lang:ALL,aq:"",wq:"",lim:PAGE,tg:"all",pf:ALL,pq:"",plim:PAGE,open:new Set(),shut:new Set()};
var conn="connecting",loaded=false,seenF=null,fresh=new Set(),dayPromises={};
var toastTimer=0,lastPoll=0,polling=false;
var reduce=!!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches);
// State that more than one module reassigns lives on G (a module cannot reassign another module's variables)
var G={awAll:false,upAll:false,
  navSig:"",
  tkIdx:0,
  rdFor:"",
  rdShowOrig:false,
  prevHash:"home",
  festTier:"film",
  tkHold:false,
  installEvt:null,
  admin:(function(){
  var m=/[?&]admin=([01])\b/.exec(location.search),on=false;
  try{if(m){if(m[1]==="1")localStorage.setItem(ADMIN_KEY,"1");else localStorage.removeItem(ADMIN_KEY)}on=localStorage.getItem(ADMIN_KEY)==="1"}catch(e){on=!!m&&m[1]==="1"}
  if(m&&history.replaceState){var q=location.search.replace(/([?&])admin=[01]\b&?/,"$1").replace(/[?&]$/,"");try{history.replaceState(null,"",location.pathname+q+location.hash)}catch(e){}}
  return on;
})()};

/* ---------- helpers ---------- */
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function safeUrl(u){return typeof u==="string"&&/^https?:\/\//i.test(u)?u:""}
function norm(s){return String(s||"").replace(/[đĐ]/g,"d").replace(/[łŁ]/g,"l").normalize("NFD").replace(/[̀-ͯ]/g,"").normalize("NFC").toLowerCase()}
function slug(s){return norm(s).replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"")}
function ts(v){var t=Date.parse(v);return isNaN(t)?0:t}
function p2(n){return String(n).padStart(2,"0")}
function hm(d){return p2(d.getHours())+":"+p2(d.getMinutes())}
var fWd=new Intl.DateTimeFormat("en-GB",{weekday:"long"});
var fDay=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short"});
var fDayY=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric"});
var fLong=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"long",year:"numeric"});
var fMon=new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric"});
function dm(d){return fDay.format(d)}
function dmy(d){return fDayY.format(d)}
function sameDay(a,b){return a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate()}
function when(t){var d=new Date(t);return sameDay(d,new Date())?hm(d):dm(d)+" "+hm(d)}
function ago(t){var m=Math.round((Date.now()-t)/60000);if(m<1)return"just now";if(m<60)return m+" min ago";var h=Math.round(m/60);if(h<24)return h+" h ago";var d=Math.round(h/24);return d+(d===1?" day ago":" days ago")}
// "6 Dec 2026, 00:50 (your time) · 5 Dec 17:50 UTC" for the title of a <time>
var fFull=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"});
var fUtc=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"UTC"});
function utcStamp(t){var d=new Date(t);return fFull.format(d)+" (your time) · "+fUtc.format(d)+" UTC"}
function timeShort(t){return Date.now()-t<864e5?ago(t):dm(new Date(t))}
function dayKey(t){var d=new Date(t);return d.getFullYear()+"-"+p2(d.getMonth()+1)+"-"+p2(d.getDate())}
function dayLabel(t){var d=new Date(t),y=new Date();y.setDate(y.getDate()-1);var s=fWd.format(d)+", "+fLong.format(d);return sameDay(d,new Date())?"Today · "+s:sameDay(d,y)?"Yesterday · "+s:s}
function vnDayLabel(k){var p=k.split("-");return dayLabel(new Date(+p[0],+p[1]-1,+p[2],12).getTime())}
function host(u){try{return new URL(u).hostname.replace(/^www\./,"")}catch(e){return""}}
// Effective time: the publication date, capped at the collection time (a date in the future is a time-zone slip);
// with no publication date, the collection time
function ft(x){var p=ts(x.p),a=ts(x.at);return p&&a?Math.min(p,a):p||a}
function byFt(a,b){return ft(b)-ft(a)||(b.sc||0)-(a.sc||0)}
// Casting and development news ("X to Star as…", "Y to Direct…") is never behind-the-scenes, even when the film
// is about the making of another one (same rule as CASTING in scripts/lib/classify.mjs)
var CASTING=/\b(to (star|direct|helm|lead|play)|set to (star|direct)|cast (as|in)|joins? (the )?cast|starring|tapped to|boards?)\b/i;
function nk(x){if(x&&(excludedPromo(x.t)||excludedPromo(x.te)))x.hid=true;if(x&&KMAP[x.k])x.k=KMAP[x.k];if(x&&x.k==="BTS"&&CASTING.test(x.te||x.t||""))x.k="News";return x}
// Off-topic for the cinematography front (ticker, Trending, Latest, Videos, Podcasts): politics, casting, streaming
// lists, film music and celebrity features, unless the story names a cinematographer, carries a gear tag or uses a
// camera word. Same patterns as the penalties in config/filter-rules.json (which keep them out of data/feed).
var OFF_TOPIC=/\b(trump|white house|congress|senate|republicans?|democrats?|election|national forest|taylor swift|women in entertainment|thr news podcast|red carpet|composers?|soundtrack|film score|original score|the score of|score of|original song|what to watch|new to streaming|streaming this (week|month)|best (movies|films|shows|horror movies)( new)? (to stream|on netflix|streaming)|free (horror )?movies streaming)\b|\b(to star|cast as|cast in|joins? (the )?cast)\b/i;
var CINE_WORD=/cinematograph|\bd.?o.?p\b|director of photography|camera|lens(es|ing)?\b|lighting|gaffer|shot on|imax|35 ?mm|65 ?mm|70 ?mm|anamorphic|colou?r grad/i;
function offTopic(x){if(D.off&&D.off.has(x.id))return true;var t=(x.te||x.t||"")+" "+(x.xe||x.x||"").slice(0,160);return OFF_TOPIC.test(x.te||x.t||"")&&!(x.n&&x.n.length)&&!(x.tg&&x.tg.length)&&!CINE_WORD.test(t)}
// Display titles (6 Dec 2026): format tags in brackets ("[Video]", "[Vid]", "[Audio Interview]") leave the headline
// for a badge (fmtTag), and a headline set in capitals ("EPISODE 153: THE KNIFE with …", "PAUL CAMERON ASC") is
// written in title case, keeping acronyms and brand names (ASC, ARRI, RED, URSA, LUMIX, IMAX, 35MM, FX3…). A single
// word in capitals stays (a stylized title or brand).
var FMT_TAG=/\s*\[(?:vid|video|video interview|watch|podcast|audio|audio interview|listen)\]\s*/ig;
var KEEP_CAPS=/^(?:ASC|BSC|CSC|AFC|SASC|IMAGO|NSC|ACS|AMC|AIC|NZCS|HKSC|ICG|RED|ARRI|IMAX|LF|HDR|SDR|LUTS?|DOP|DP|VFX|AI|URSA|ALEXA|LUMIX|KOMODO|RAPTOR|BURANO|VENICE|PYXIS|GFX|SHX\d*|ETERNA|FUJIFILM|DJI|MUBI|BBC|HBO|USA|UK|US|EU|NYFF|TIFF|SXSW|BAFTA|BIFA|AFI|BFI|ISO|DV|\d+K|\d+MM|DCI|ACES|RAW|BRAW|CEO|LED|DMX|RGBW?|HMI|CRI|TLCI|FX\d|ZR|II|III|IV|VI|NYC|LA|NBC|CBS|ABC|AMC|CNN|IATSE|DGA|WGA|SAG|AFTRA|PGA|NFTS|AFTRS|USC|UCLA|NYU|TV|OTT|PSA|MV)$/;
var titleMemo=new Map();
function capWord(w){return w.split("-").map(function(p){return p.length<2||KEEP_CAPS.test(p.replace(/[’']S$/,""))?p:p.charAt(0)+p.slice(1).toLowerCase()}).join("-")}
function cleanTitle(s){
  s=String(s||"");
  if(titleMemo.has(s))return titleMemo.get(s);
  var o=s.replace(FMT_TAG," ").replace(/\s{2,}/g," ").trim()||s;
  var caps=(o.match(/\b[A-Z][A-Z’'&-]{2,}\b/g)||[]).filter(function(w){return!KEEP_CAPS.test(w.replace(/[’']S$/,""))&&w.split("-").some(function(p){return p.length>2&&!KEEP_CAPS.test(p)})});
  if(caps.length>=2)o=o.replace(/\b[A-Z][A-Z’'&-]{2,}\b/g,function(w){return KEEP_CAPS.test(w.replace(/[’']S$/,""))?w:capWord(w)});
  if(titleMemo.size>4000)titleMemo.clear();
  titleMemo.set(s,o);
  return o;
}
function fmtTag(x){var m=/\[(vid|video|video interview|watch|podcast|audio|audio interview|listen)\]/i.exec(x.te||x.t||"");return m?(/vid|watch/i.test(m[1])?"Video":"Audio"):""}
// the publisher's own name around a headline goes ("The American Society of Cinematographers | …", "… - Variety")
function tt(x){return cleanTitle(stripPublisher(x.te||x.t,x.s))}
// A snippet as shown. Video and podcast descriptions often turn into lists of links ("Everything F&R Online ::
// https://… Support F&R Directly :: https://…"): the snippet stops before its first link, at the end of a sentence
// (or is left out when nothing readable comes before it). The show's name repeated at its start goes too
// ("Frame By Frame. What happens when…" under Frame By Frame).
function tx(x){
  var s=String(x.xe||x.x||"").replace(/\s+/g," ").trim();if(!s)return"";
  var m=/https?:\/\//i.exec(s);
  if(m){var pre=s.slice(0,m.index),cut=Math.max(pre.lastIndexOf(". "),pre.lastIndexOf("! "),pre.lastIndexOf("? ")),bare=pre.replace(/[\s:(\-–—|▶►•]+$/,"");
    s=cut>=40?pre.slice(0,cut+1):bare.length>=80&&!/\bhere$/i.test(bare)?bare+"…":""}
  var n=String(x.s||"").trim();
  if(n.length>2&&s.slice(0,n.length+1).toLowerCase()===n.toLowerCase()+".")s=s.slice(n.length+1).trim();
  return s;
}
function fhay(x){return norm([x.t,x.te,x.x,x.xe,x.s,x.d,(x.n||[]).join(" "),KIND_LABEL[x.k]||x.k].join(" "))}
function catLabel(c){for(var i=0;i<CATS.length;i++)if(CATS[i][0]===c)return CATS[i][1];return""}
function catKind(c){for(var i=0;i<CATS.length;i++)if(CATS[i][0]===c)return CATS[i][2];return""}
function inCat(x,c){if(c==="podcasts")return x.k==="Podcast"||x.m==="a";if(c==="video")return x.k==="Video"||x.m==="v";return(x.k||"News")===catKind(c)}
function kindTxt(x){var k=KIND_LABEL[x.k||"News"]||x.k;if(x.m==="v"&&x.k!=="Video")k+=" · Video";else if(x.m==="a"&&x.k!=="Podcast")k+=" · Podcast";return k}
function catOfItem(x){for(var i=0;i<CATS.length;i++)if(CATS[i][2]===(x.k||"News"))return CATS[i][0];return"industry"}
function plural(n,one,many){return n+" "+(n===1?one:(many||one+"s"))}


/* ---------- read stories (this device) ---------- */
// Read stories (6 Dec 2026): the ids of the stories opened in this browser, newest last, at most 1,000; read
// stories are dimmed in the lists and "Unread only" hides them (Saved and the backup file were removed on 11 Dec 2026)
var READ_KEY="dopGazette.read.v1",readIds=null;
function readList(){if(!readIds){try{var v=JSON.parse(localStorage.getItem(READ_KEY)||"[]");readIds=Array.isArray(v)?v.filter(function(x){return typeof x==="string"}):[]}catch(e){readIds=[]}readIds.set=new Set(readIds)}return readIds}
function isRead(id){return readList().set.has(id)}
function markRead(id){if(!id||typeof id!=="string"||id.length>40)return;var r=readList();if(r.set.has(id))return;r.push(id);r.set.add(id);while(r.length>1000)r.set.delete(r.shift());try{localStorage.setItem(READ_KEY,JSON.stringify(r.slice()))}catch(e){}}

/* ---------- story data ---------- */
// Republisher copies (MSN, Yahoo, AOL, Flipboard, NewsBreak) gathered before they were blocked: never shown.
// Same list as config/gather.json "syndication" (tests/test-overrides.mjs checks they match).
var SYND={"domains":["msn.com","yahoo.com","aol.com","flipboard.com","newsbreak.com","wisevoter.com","prnewswire.com","globenewswire.com","businesswire.com","accesswire.com","einpresswire.com","marketwatch.com","benzinga.com","digg.com","imdb.com"],"sourcePattern":"( on MSN| via Yahoo| via AOL| via Flipboard)$|^(MSN|Yahoo|Yahoo [A-Z][a-z]+|AOL|Flipboard|NewsBreak|Wisevoter|PR Newswire|GlobeNewswire|Business Wire|ACCESSWIRE|EIN Presswire|MarketWatch|Benzinga)$"};
var SYND_RE=new RegExp(SYND.sourcePattern);
function isSynd(x){var d=String(x.d||"").toLowerCase().replace(/^www\./,"");return SYND.domains.some(function(b){return d===b||d.slice(-b.length-1)==="."+b})||SYND_RE.test(String(x.s||"").trim())}
function feedAll(){
  var map=new Map();
  D.flatest.forEach(function(x){map.set(x.id,x)});
  Object.keys(D.fdays).forEach(function(k){(D.fdays[k]||[]).forEach(function(x){if(!map.has(x.id))map.set(x.id,x)})});
  // hid: hidden by a manual correction (config/overrides.json)
  return Array.from(map.values()).filter(function(x){return!x.hid&&!isSynd(x)}).sort(byFt);
}
function findFeed(id){var all=feedAll();for(var i=0;i<all.length;i++)if(all[i].id===id)return all[i];var f=D.film||[];for(var j=0;j<f.length;j++)if(f[j].id===id)return f[j];return null}
// General film news (data/film/latest.json): film-outlet stories that pass the Film News gate. They stay on the Film News
// page/blocks and may appear on a DoP page when relevant; Videos/Podcasts include only Film News media that also pass the cinematography gate.
// The film press as listed: republished copies and what the Film News gate excludes (offfront.json film: game-industry
// coverage, sport, music, politics, gossip, unscripted TV, celebrity galleries, click lists and promotions) stay out everywhere
function filmAll(){return(D.film||[]).filter(function(x){return!x.hid&&!isSynd(x)&&!(D.offFilm&&D.offFilm.has(x.id))&&!(D.dup&&D.dup.has(x.id))})}
function applyFilm(v){var old=(D.film||[]).filter(function(x){return x._day}),L=(Array.isArray(v)?v:[]).map(function(x){x=nk(x);x.fz=1;return x});D.filmOldest=L.reduce(function(m,x){return!m||(x.at&&x.at<m)?x.at:m},"");var have=new Set(L.map(function(x){return x.id}));D.film=L.concat(old.filter(function(x){return!have.has(x.id)})).sort(byFt)}
function wlFind(name){var k=norm(name).trim(),s=slug(name);return wlNames().filter(function(w){return slug(w.name)===s||norm(w.name)===k||(w.hints||[]).some(function(h){return norm(String(h).replace(/^[a-z]{2}(-[A-Za-z]{2})?:/,""))===k})})[0]||null}
function festFilms(){var out=[];festList().forEach(function(e){(e.films||[]).forEach(function(f){out.push({e:e,f:f})})});return out}

/* ---------- toast ---------- */
function toast(text,onClick,sticky){
  var b=$("toast");b.textContent=text;b.hidden=false;
  b.onclick=function(){b.hidden=true;if(onClick)onClick()};
  clearTimeout(toastTimer);if(!sticky)toastTimer=setTimeout(function(){b.hidden=true},onClick?15000:9000);
}
function markFresh(ids){ids.forEach(function(id){fresh.add(id)});setTimeout(function(){ids.forEach(function(id){fresh.delete(id)})},5000)}
// Load state of each data file, so a failed download is never shown as an empty list or a zero:
// LS[key] = "ok" | "err" (could not be fetched or was damaged); STALE[path] = served from the offline copy
var LS={},STALE={};
// Fetches data/<p>. A failed request (network or 5xx) is tried once more after 1.5 s; if it fails again, the last
// good copy in the service worker's data cache is used (STALE[p] = true, shown as "Offline copy") — the worker does
// the same when it controls the page, this covers the first visit and a worker that has not taken over yet.
var DATA_CACHE="dg-data-v4";
// Refresh (header button): every file asked for in the next seconds gets a unique query, so neither the CDN, the
// browser nor the service worker can answer with an older copy
var forceT=0;
function fetchData(p){return fetch("data/"+p+"?t="+(forceT&&Date.now()-forceT<20000?"f"+forceT:Math.floor(Date.now()/60000)),{cache:"no-store"}).then(function(r){if(!r.ok){var e=new Error("HTTP "+r.status);e.status=r.status;throw e}STALE[p]=r.headers.get("x-dg-cache")==="1";return r.json()})}
function cachedData(p){
  if(!window.caches)return Promise.reject(new Error("no cache"));
  var url=new URL("data/"+p,location.href).href;
  return caches.open(DATA_CACHE).then(function(c){return c.match(url)}).then(function(m){if(!m)throw new Error("not cached");STALE[p]=true;return m.json()});
}
function getJSON(p){
  return fetchData(p).catch(function(e){
    if(e.status&&e.status<500)throw e; // 404 and the like: the file is not there, no retry
    return new Promise(function(ok){setTimeout(ok,1500)}).then(function(){return fetchData(p)}).catch(function(e2){return cachedData(p).catch(function(){throw e2})});
  });
}
// A clear message in place of the missing content, with a Retry that reloads only that file
var LOAD_NAME={core:"The news",wl:"The watchlist",film:"Film News",fest:"Festival line-ups",tv:"The television series",scope:"Source status",log:"The gather log",dst:"Archive-wide counts"};
function loadErrHTML(key,tag){return"<"+(tag||"p")+' class="empty lerr" role="alert"><b>'+esc(LOAD_NAME[key]||"This data")+" could not be loaded.</b> "+'<button type="button" class="linkbtn" data-retry="'+esc(key)+'">Retry</button></'+(tag||"p")+">"}
function retryLoad(key){
  if(key==="core"){loadAll();return}
  if(key==="wl"){LS.wl="";getJSON("watchlist.json").then(function(v){if(!v||!Array.isArray(v.names))throw new Error("bad");D.wl=v;LS.wl="ok"},function(){LS.wl="err"}).then(refresh);refresh();return}
  if(key==="film"){loadFilm().then(refresh);return}
  if(key==="tv"){D.tv=null;loadTV().then(refresh);return}
  if(key==="fest"){D.fest=null;refresh();festReq=loadFest().then(refresh);return}
  if(key==="scope"){scopeReq=false;D.fstate=null;ensureScopeData();refresh();return}
  if(key==="log"){logReq=false;D.fruns=null;ensureLogData();refresh();return}
}
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-retry]");if(!b)return;var k=b.getAttribute("data-retry");if(k==="dst")return;retryLoad(k)});
function settle(ps){return Promise.all(ps.map(function(p){return p.then(function(v){return{ok:true,v:v}},function(e){return{ok:false,e:e}})}))}
function applyFeed(list,announce){
  list=Array.isArray(list)?list.map(nk):[];
  if(announce&&seenF){
    var nw=list.filter(function(x){return!seenF.has(x.id)});
    if(nw.length)markFresh(nw.map(function(x){return x.id}));
  }
  seenF=new Set(list.map(function(x){return x.id}));
  D.flatest=list;
}
var scopeReq=false,logReq=false;
function ensureScopeData(){
  if(scopeReq)return;scopeReq=true;
  settle([getJSON("feed/state.json"),getJSON("feed/domains.json")]).then(function(r){
    D.fstate=r[0].ok&&r[0].v&&typeof r[0].v==="object"?r[0].v:false;LS.scope=D.fstate?"ok":"err";D.fdom=r[1].ok?r[1].v:{items:{}};
    if(ui.r.v==="scope"||ui.r.v==="dop"||ui.r.v==="watch")renderView();
  });
}
function ensureLogData(){
  if(logReq)return;logReq=true;
  // The build record of the live site (scripts/publish.sh): optional, Pipeline health shows it when present
  fetch("build.json?t="+Math.floor(Date.now()/60000),{cache:"no-store"}).then(function(r){return r.ok?r.json():null}).then(function(v){D.build=v&&v.at?v:null}).catch(function(){D.build=null}).then(function(){if(ui.r.v==="scope")renderView()});
  getJSON("feed/runs.json").then(function(v){if(!Array.isArray(v))throw new Error("bad");D.fruns=v;LS.log="ok"}).catch(function(){D.fruns=null;LS.log="err"}).then(function(){if(ui.r.v==="scope")renderView()});
}
// Read the small live snapshot independently of the feed and Pages deploys.
var liveTimer=null,liveRequest=null;
function watchingAwards(){return ui.r&&(ui.r.v==="festivals"||ui.r.v==="festival")}
function acceptLive(v){
  if(!v||!Array.isArray(v.events)||!Number.isFinite(Date.parse(v.updatedAt)))return;
  if(D.live&&Date.parse(D.live.updatedAt)>=Date.parse(v.updatedAt))return;
  var changed=!D.live||JSON.stringify(D.live.events)!==JSON.stringify(v.events);
  D.live=v;
  if(changed&&watchingAwards())refresh();
}
function scheduleLive(){
  clearTimeout(liveTimer);
  if(document.hidden||!watchingAwards())return;
  liveTimer=setTimeout(loadLive,D.live&&D.live.live?15000:60000);
}
function loadLive(){
  if(liveRequest)return liveRequest;
  var tasks=[getJSON("live.json").then(acceptLive)];
  if(watchingAwards()&&location.hostname==="ngnmphuc.github.io"&&!document.hidden){
    var bucket=Math.floor(Date.now()/15000);
    tasks.push(fetch("https://raw.githubusercontent.com/ngnmphuc/dop-gazette/live-awards/live.json?t="+bucket,
      {cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(9000)})
      .then(function(r){return r.ok?r.json():null}).then(acceptLive));
  }
  liveRequest=Promise.allSettled(tasks).then(function(){liveRequest=null;scheduleLive()});
  return liveRequest;
}
function resumeLive(){
  if(!document.hidden&&watchingAwards())loadLive();else clearTimeout(liveTimer);
}
document.addEventListener("visibilitychange",resumeLive);
window.addEventListener("online",resumeLive);
window.addEventListener("hashchange",function(){setTimeout(resumeLive,0)});
var FILM_META_INDEX={source:null,imdb:Object.create(null),qid:Object.create(null),page:Object.create(null),titleYear:Object.create(null),title:Object.create(null)};
function filmMetadataFor(f){
  var data=D.filmMeta&&D.filmMeta.films||[],ix=FILM_META_INDEX;
  if(ix.source!==data){ix={source:data,imdb:Object.create(null),qid:Object.create(null),page:Object.create(null),titleYear:Object.create(null),title:Object.create(null),named:Object.create(null)};
    data.forEach(function(x){var im=String(x.im||x.imdb||""),q=String(x.qid||""),p=norm(String(x.page||x.wp||"").replace(/_/g," "));
      if(im&&!ix.imdb[im])ix.imdb[im]=x;if(q&&!ix.qid[q])ix.qid[q]=x;if(p&&!ix.page[p])ix.page[p]=x;
      var names=[x.t,x.title].concat(Array.isArray(x.titles)?x.titles:[]),y=Number(x.y||x.year||0),seenNames={};
      names.filter(Boolean).forEach(function(value){var t=norm(value);if(!t||seenNames[t])return;seenNames[t]=1;
        if(im||q)(ix.named[t]=ix.named[t]||[]).push(x);
        if(!ix.title[t])ix.title[t]=x;else if(ix.title[t]!==x)ix.title[t]=false;
        if(y){var ty=t+"|"+y;if(!Object.prototype.hasOwnProperty.call(ix.titleYear,ty))ix.titleYear[ty]=x;else if(ix.titleYear[ty]!==x)ix.titleYear[ty]=false;}
      });
    });FILM_META_INDEX=ix;
  }
  var im=String(f&&(f.im||f.imdb)||""),q=String(f&&f.qid||""),p=norm(String(f&&(f.page||f.wp)||"").replace(/_/g," ")),t=norm(f&&(f.t||f.title)||""),y=Number(f&&(f.year||f.y)||0);
  // Film titles are not identities. Validate the release year even when an ID or page is supplied;
  // an erroneous page/ID must not override a conflicting film year.
  var match=(im&&ix.imdb[im])||(q&&ix.qid[q])||(p&&ix.page[p])||null;
  if(match&&y){
    var matchYear=Number(match.y||match.year||0);
    var pageYear=Number((/\b(?:19|20)\d{2}\b/.exec(String(match.page||match.wp||""))||[])[0])||0;
    var knownYear=matchYear||pageYear;
    if(knownYear&&Math.abs(knownYear-y)>1)match=null;
  }
  if(match)return match;
  // false = two films share this title and year: the caller must not look the title up elsewhere either (null = unknown)
  var named=t&&y?ix.titleYear[t+"|"+y]:null;
  return named===false?false:named||null;
}
// Identified films with this title (for award lists that give no ID: js/trendingfilmcore.js nomineeFilm decides)
function filmsNamed(t){filmMetadataFor({});return FILM_META_INDEX.named&&FILM_META_INDEX.named[norm(t)]||[]}
function loadFilmMeta(){if(D.filmMeta)return Promise.resolve(D.filmMeta);return getJSON("film-metadata.json").then(function(v){if(!v||!Array.isArray(v.films))throw new Error("bad");D.filmMeta=v;if(loaded&&(ui.r.v!=="home"||D.fest))refresh();return v}).catch(function(){return null})}
// The series followed (data/tv.json, scripts/tv-series.mjs): which stories are television, and the TV Series pages
function loadTV(){LS.tv="";return getJSON("tv.json").then(function(v){if(!v||!Array.isArray(v.series))throw new Error("bad");D.tv=v;LS.tv="ok"}).catch(function(){if(!D.tv)D.tv=false;LS.tv="err"})}
function loadFest(){loadFilmMeta();getJSON("event-times.json").then(function(v){D.times=v&&v.items||{};if(D.fest&&ui.r&&ui.r.v!=="home")refresh()}).catch(function(){D.times={}});return getJSON("festivals.json").then(function(v){if(!v||!Array.isArray(v.festivals))throw new Error("bad");D.fest=v;LS.fest="ok"}).catch(function(){if(!D.fest)D.fest=false;LS.fest="err"})}
// festivals.json (about 1.3 MB) loads only when a page needs it (Festivals, Trending Films, a festival, Search,
// a DoP page); otherwise a few seconds after the first stories are on screen (Home's festivals strip)
var festReq=null;
function ensureFest(){if(!festReq)festReq=loadFest().then(function(){if(loaded)refresh()});return festReq}
function loadFilm(){LS.film="";
  // The film press archive's day list (data/film/index.json): optional, it only offers older days
  getJSON("film/index.json").then(function(v){D.filmIdx=v&&Array.isArray(v.days)?v:null}).catch(function(){D.filmIdx=null});
  return getJSON("film/latest.json").then(function(v){if(!Array.isArray(v))throw new Error("bad");applyFilm(v);LS.film="ok"}).catch(function(){LS.film="err"})}
// One older day of the film press (data/film/days/<day>.json), merged into D.film
var filmDayP={};
function loadFilmDay(k){
  D.filmDays=D.filmDays||{};
  if(D.filmDays[k])return Promise.resolve();
  if(!filmDayP[k])filmDayP[k]=getJSON("film/days/"+k+".json").then(function(v){
    var have=new Set((D.film||[]).map(function(x){return x.id}));
    var add=(Array.isArray(v)?v:[]).filter(function(x){return x&&x.id&&!have.has(x.id)}).map(function(x){x=nk(x);x.fz=1;x._day=1;return x});
    D.film=(D.film||[]).concat(add).sort(byFt);D.filmDays[k]=true;
  },function(){D.filmDays[k]=true}).then(function(){delete filmDayP[k]});
  return filmDayP[k];
}
function filmDayLoading(k){return!!filmDayP[k]}
// Error boundary: the news files could not be fetched, or came back broken. Shows a clear message with Retry
// instead of empty lists and zero counts.
// With the error banner up and nothing loaded, the empty home blocks (Just in, Most mentioned, festivals,
// watchlist…) are hidden so only the message and Retry show; they come back with the data.
function homeBlocks(on){
  Array.prototype.forEach.call($("v-home").children,function(el){
    if(el.id==="homeH1")return;
    if(!on){if(!el.hidden){el.hidden=true;el.dataset.errHidden="1"}}
    else if(el.dataset.errHidden){el.hidden=false;delete el.dataset.errHidden}
  });
}
function showLoadError(msg,partial){$("errRetry").textContent="Retry";$("errHead").textContent=partial?"Some data could not be loaded.":"The news could not be loaded.";$("errMsg").textContent=msg;$("errWrap").hidden=false;if(!D.flatest.length)homeBlocks(false)}
function hideLoadError(){$("errWrap").hidden=true;homeBlocks(true)}
function loadArticleSummaries(){
  return getJSON("article-summaries.json").then(function(data){
    var index=new Map();
    Object.values(data.items||{}).forEach(function(item){
      if(item&&safeUrl(item.u)&&typeof item.summary==="string"&&item.summary.trim())index.set(item.u.trim(),item.summary.trim());
    });
    D.articleSummaries=index;
  });
}
function loadAll(){
  var timer=setTimeout(function(){if(!loaded){conn="off";refresh();showLoadError("The server is taking too long to answer. Check your connection and try again.")}},10000);
  if(/^#?(festivals|awards-festivals|films|trending-films|festival-|awards|search|topic-|dop-)/.test(location.hash||""))ensureFest();
  else setTimeout(ensureFest,2500);
  loadLive();
  // Home depends on these three auxiliary files as well as the core feed. Resolve them together before the
  // first populated render; otherwise Film News/off-front corrections arrive later and replace the whole lead grid.
  var aux=settle([getJSON("feed/topics.json"),getJSON("feed/offfront.json"),loadFilm(),ensureFest(),loadTV(),loadArticleSummaries()]);
  var core=settle([getJSON("feed/index.json"),getJSON("feed/latest.json"),getJSON("watchlist.json")]);
  return Promise.all([core,aux]).then(function(pair){
    var r=pair[0],a=pair[1];
    // Apply the auxiliary data before the first Home render, avoiding a second pass that changes the lead and grid.
    if(a[0].ok&&a[0].v&&a[0].v.tg)D.topics=a[0].v;
    if(a[1].ok&&a[1].v&&a[1].v.ids&&typeof a[1].v.ids==="object"){
      D.off=new Set(Object.keys(a[1].v.ids));D.offFilm=new Set(Object.keys(a[1].v.film||{}));D.pillars=a[1].v.pillars||{};
      D.dupMap=a[1].v.duplicates||{};D.dup=new Set(Object.keys(D.dupMap));D.dupGroups=a[1].v.duplicateGroups||{};
    }
    clearTimeout(timer);
    // Each file on its own: what came back damaged counts as failed, and what failed stays marked "err" (with a
    // Retry where it is shown) instead of turning into an empty list
    var idxOk=r[0].ok&&r[0].v&&Array.isArray(r[0].v.days),latOk=r[1].ok&&Array.isArray(r[1].v),wlOk=r[2].ok&&r[2].v&&Array.isArray(r[2].v.names);
    if(idxOk)D.fidx=r[0].v;
    if(latOk)applyFeed(r[1].v,false);
    if(wlOk)D.wl=r[2].v;
    LS.fidx=idxOk?"ok":"err";LS.flatest=latOk?"ok":"err";LS.wl=wlOk?"ok":"err";
    D.stale=!!(STALE["feed/index.json"]||STALE["feed/latest.json"]);
    if(idxOk)D.idxDown=false;
    loaded=true;lastPoll=Date.now();
    conn=idxOk||latOk?"live":"off";
    if(!idxOk&&!latOk)showLoadError(navigator.onLine?"The news files could not be fetched. GitHub Pages may be busy: try again in a moment.":"You are offline. Connect and try again.");
    else if(!latOk)showLoadError("The latest stories could not be loaded"+(r[1].ok?" (the file came back damaged)":"")+". Older days still open from the archive.",true);
    // archive index missing but the latest stories loaded: a light note in the header, not a page-wide error
    else if(!idxOk){hideLoadError();D.idxDown=true}
    else hideLoadError();
    refresh();
  });
}
// New data on the server: a banner offers it ("New stories available — Refresh"); the page changes only when the
// reader taps it, so nothing moves under them while they read. The service worker also tells open tabs when it
// fetched a newer index.
var pendingIdx=null;
function offerUpdate(fi){
  if(D.fidx&&fi&&fi.updatedAt===D.fidx.updatedAt)return;
  pendingIdx=fi||pendingIdx||{};
  toast("New stories available — Refresh",applyUpdate,true);
}
function applyUpdate(){
  var fi=pendingIdx;pendingIdx=null;
  return(fi&&fi.updatedAt?Promise.resolve(fi):getJSON("feed/index.json")).then(function(fi){
    D.fidx=fi;
    var today=fi.days&&fi.days[0]?fi.days[0][0]:"";
    if(today&&D.fdays[today])delete D.fdays[today];
    if(D.fstate!==null)scopeReq=false;
    if(D.fruns!==null)logReq=false;
    return settle([getJSON("feed/latest.json"),getJSON("watchlist.json"),getJSON("festivals.json"),getJSON("film/latest.json"),loadArticleSummaries()]).then(function(r){
      if(r[1].ok)D.wl=r[1].v;
      if(r[3].ok)applyFilm(r[3].v);
      if(r[2].ok&&r[2].v&&Array.isArray(r[2].v.festivals))D.fest=r[2].v;
      if(r[0].ok)applyFeed(r[0].v,true);
      refresh();
      if(ui.r.v==="scope"||ui.r.v==="watch"||ui.r.v==="dop")ensureScopeData();
      if(ui.r.v==="scope"&&ui.r.p==="health"){logReq=false;ensureLogData()}
    });
  }).catch(function(){toast("Could not load the new stories. Try again in a moment.")});
}
// The header's Refresh: fetches the feed index past every cache now (also while a poll is running or the tab is
// hidden), and applies newer data at once instead of offering it
function forceRefresh(){
  forceT=Date.now();polling=false;lastPoll=Date.now();
  return fetchData("feed/index.json").then(function(fi){
    conn="live";D.stale=!!STALE["feed/index.json"];hideLoadError();
    if(!D.fidx||fi.updatedAt!==D.fidx.updatedAt||fi.lastCheckedAt!==D.fidx.lastCheckedAt){pendingIdx=fi;return applyUpdate()}
    renderChrome();
  },function(){conn="off";renderChrome()});
}
function poll(){
  if(polling||document.hidden||!loaded)return;
  polling=true;lastPoll=Date.now();
  getJSON("feed/index.json").then(function(fi){
    conn="live";D.stale=!!STALE["feed/index.json"];hideLoadError();
    if(!D.fidx||fi.updatedAt!==D.fidx.updatedAt){if(D.flatest.length)offerUpdate(fi);else{pendingIdx=fi;return applyUpdate()}}
    renderChrome();
  },function(){conn="off";renderChrome()}).then(function(){polling=false},function(){polling=false});
  if(!D.flatest.length)loadAll();
}

// Owner-only elements ship with hidden in the HTML (no flash for public readers) and are shown here only in owner mode
// Owner-only parts live in <template class="admin-tpl"> and enter the page only in admin mode (not a security measure)
function applyAdmin(){document.documentElement.classList.toggle("admin",G.admin);document.querySelectorAll("template.admin-tpl").forEach(function(t){var n=t.nextElementSibling,on=n&&n.classList.contains("admin-el");if(G.admin&&!on)t.after(t.content.cloneNode(true));else if(!G.admin&&on)n.remove()})}

// The deploy this code belongs to (the ?v= its modules are loaded with)
var CODE_V=(/[?&]v=([\w-]+)/.exec(import.meta.url)||[])[1]||"";

export { CODE_V, pillNow, pillKey, forceRefresh, READ_KEY, readList, isRead, markRead, cleanTitle, fmtTag, utcStamp, loadFilmDay, filmDayLoading, CASTING, OFF_TOPIC, offTopic, SYND, isSynd, ensureFest, loadLive, LS, STALE, LOAD_NAME, loadErrHTML, retryLoad, loadFilm, $, ALL, PAGE, POLL_MS, REPO, CATS, PILLS, pillPart, isPill, pillLabel, catHref, catCrumb, TECH_TAGS, TECH_LABEL, KIND_LABEL, KMAP, LANG, VIA, VIEWS, ADMIN_KEY, HOME_SVG, SEARCH_SVG, PLAY_SVG, D, ui, conn, loaded, seenF, fresh, dayPromises, toastTimer, lastPoll, polling, reduce, G, esc, safeUrl, norm, slug, ts, p2, hm, fWd, fDay, fDayY, fLong, fMon, dm, dmy, sameDay, when, ago, timeShort, dayKey, dayLabel, vnDayLabel, host, ft, byFt, nk, tt, tx, fhay, catLabel, catKind, inCat, kindTxt, catOfItem, plural, feedAll, findFeed, filmAll, applyFilm, wlFind, festFilms, toast, markFresh, getJSON, settle, applyFeed, scopeReq, logReq, ensureScopeData, ensureLogData, loadFest, loadFilmMeta, filmMetadataFor, filmsNamed, homeBlocks, showLoadError, hideLoadError, loadAll, pendingIdx, offerUpdate, applyUpdate, poll, applyAdmin };
