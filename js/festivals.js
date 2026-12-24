// festivals.js: Festivals & Awards: line-ups, nominees and winners, upcoming dates, verification labels.
// ES module, loaded by index.html without a build step.
import { $, host, ft, tx, LS, loadErrHTML, D, G, ago, byFt, dm, dmy, esc, feedAll, festFilms, filmAll, inCat, loaded, norm, plural, safeUrl, sameDay, slug, ts, tt, ui, filmMetadataFor, filmsNamed } from "./state.js";
import { latestLi, rowHTML } from "./feed.js";
import { wlNames } from "./watchlist.js";
import { filmIdentityKey, quotedFilmCandidates, findSameFilm, mergeFilmRecords, aggregateAwardTotals, nominationKeys, nomineeFilm, assessBoxOffice, isFilmArticle, pressCandidateEligible, pressTrendEligible } from "./trendingfilmcore.js";


/* ---------- festivals ---------- */
function dayOf(s){var m=/^(\d{4})-(\d{2})-(\d{2})/.exec(s||"");return m?new Date(+m[1],+m[2]-1,+m[3]):null}
function fStatus(e){var s=dayOf(e.start),en=dayOf(e.end)||s,now=new Date();if(!s)return e.status||"past";if(now<s)return"upcoming";var lim=new Date(en.getTime()+864e5);return now<lim?"now":"past"}
// Not camera prizes, even when older data marks them so: artistic-contribution prizes (Berlin, Tokyo, Busan go to
// editors, composers, designers or directors as often as DoPs), the Caméra d'Or (first feature), honorary awards
var NOT_CAM=/artistic contribution|cam[eé]ra d.or|lifetime|honorary|career achievement|president'?s award|board of governors/i;
function notCam(e){
  if(e._nc)return;e._nc=1;
  if(Array.isArray(e.cine))e.cine=e.cine.filter(function(c){return!NOT_CAM.test(c.a||"")});
  (e.cats||[]).forEach(function(c){if(c.cine&&NOT_CAM.test(c.a||""))delete c.cine});
}
function festivalHref(e){return"#festival-"+e.id+(e.year?"-"+e.year:"")}
function festList(){
  var base=D.fest&&Array.isArray(D.fest.festivals)?D.fest.festivals.slice():[];
  var extra=D.fest&&Array.isArray(D.fest.announced)?D.fest.announced.slice():[];
  var seen={};
  var L=base.concat(extra).filter(function(e){var k=e.id+"-"+e.year;if(seen[k])return false;seen[k]=1;return true});
  var rank={now:0,upcoming:1,past:2};
  // An edition whose page gave no dates (BIFA 2026) takes the dates the next edition's estimate was based on
  // ("from" of upcoming), so an ended ceremony stays in the line-ups by date instead of sinking to the end
  var up=D.fest&&Array.isArray(D.fest.upcoming)?D.fest.upcoming:[];
  L.forEach(function(e){if(!e.start){var u=up.filter(function(x){return x.id===e.id&&x.from&&+x.from.year===+e.year&&x.from.start})[0];if(u){e.start=u.from.start;e.end=u.from.end||u.from.start}}e._st=fStatus(e);notCam(e)});
  // On now and upcoming: nearest date first (by start); then the ones that have ended, most recent first
  return L.sort(function(a,b){var r=rank[a._st]-rank[b._st];if(r)return r;if(a._st!=="past")return ts(a.start)-ts(b.start)||ts(a.end||a.start)-ts(b.end||b.start);return ts(b.end||b.start)-ts(a.end||a.start)});
}
function fRange(e){
  var s=dayOf(e.start),en=dayOf(e.end);if(!s)return"";
  if(!en||sameDay(s,en))return dmy(s);
  if(s.getFullYear()!==en.getFullYear())return dmy(s)+" – "+dmy(en);
  if(s.getMonth()===en.getMonth())return s.getDate()+"–"+dmy(en);
  return dm(s)+" – "+dmy(en);
}
function fStatusHTML(e,short){
  var st=e._st||fStatus(e),s=dayOf(e.start),en=dayOf(e.end)||s,txt;
  if(st==="now")txt="On now"+(en?" · until "+dm(en):"");
  else if(st==="upcoming")txt="Starts "+(s?dmy(s):"soon");
  else txt=short?"Ended":en?"Ended "+dmy(en):"Finished";
  return'<span class="st '+st+'"><i></i>'+esc(txt)+"</span>";
}
function fShort(e){return(e.short||e.name)+" "+e.year}
// Tiers: FIAPF's A-list (2026), other influential festivals, awards ceremonies
var TIERS=[["film","Feature film"],["tv","Television"],["indie","Independent"]];
function tierHTML(e){return"";
  // tags removed from cards (Feature film / Television is the only split)
  return e.tier==="A"?'<span class="tier a" title="On FIAPF’s A-list of film festivals (2026)">FIAPF A</span>':e.tier==="major"?'<span class="tier m" title="Influential festival that is not on FIAPF’s A-list">Influential</span>':e.tier==="awards"?'<span class="tier w" title="One of the leading film awards">Tier 1 award</span>':""}
// Cinematography: the cinematographers' festival and societies' awards, and every awards ceremony with a
// cinematography category; Television: TV festivals and awards
function isCineFest(e){return e.focus||e.kind==="Cinematography"||(e.cats||[]).some(function(c){return c.cine})||(e.cine||[]).length>0}
function tierOK(e){return G.festTier==="tv"?e.media==="TV":G.festTier==="indie"?!!e.indie:e.media!=="TV"}
var cineIds={};
function mediaTag(e){return"";return(e.media==="TV"?'<span class="tier k">TV</span>':"")+(e.kind?'<span class="tier k">'+esc(e.kind)+"</span>":"")}
function upList(){return D.fest&&Array.isArray(D.fest.upcoming)?D.fest.upcoming.slice():[]}
function dayStart(d){var x=new Date(d);x.setHours(0,0,0,0);return x.getTime()}
function upWhen(e){
  if(e.dates==="postponed"||e.dates==="tba")return e.tier==="awards"?"Date to be announced":"Dates to be announced";
  var s=dayOf(e.start),en=dayOf(e.end)||s;if(!s)return"";
  if(e.status==="now"||dayStart(s)<=dayStart(new Date()))return sameDay(s,en)?"Today":"On now · until "+dm(en);
  var d=Math.round((dayStart(s)-dayStart(new Date()))/864e5);
  return d===1?(e.tier==="awards"?"Tomorrow":"Starts tomorrow"):"In "+d+" days";
}
function gcalUrl(e){
  var s=dayOf(e.start),en=dayOf(e.end)||s;if(!s)return"";
  var f=function(d){return d.getFullYear()+String(d.getMonth()+1).padStart(2,"0")+String(d.getDate()).padStart(2,"0")};
  var after=new Date(en.getTime());after.setDate(after.getDate()+1);
  return"https://calendar.google.com/calendar/render?"+new URLSearchParams({action:"TEMPLATE",text:e.name+" "+e.year,dates:f(s)+"/"+f(after),details:"Dates: "+fRange(e)+(e.site?"\n"+e.site:""),location:e.country||""}).toString();
}
// GMT+7 (Asia/Ho_Chi_Minh, no daylight time) for announced ceremony times
var GMT7_D=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ho_Chi_Minh",day:"numeric",month:"short",year:"numeric"}),GMT7_T=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ho_Chi_Minh",hour:"2-digit",minute:"2-digit",hour12:false});
function gmt7Date(d){return GMT7_D.format(d)}
function gmt7Time(d){return GMT7_T.format(d)}
function upRow(e){
  var lu=festList().filter(function(x){return x.id===e.id&&String(x.year)===String(e.year)})[0];
  var aw=e.tier==="awards",date=e.dates==="postponed"||e.dates==="tba"?"TBA":(e.dates==="expected"?"≈ ":"")+fRange(e),dw=aw?"Date":"Dates";
  // Confirmed dates count as official only when their source is not Wikipedia/Wikidata
  if(e.dates==="confirmed"&&/wikipedia\.org|wikidata\.org/.test(e.src||""))e=Object.assign({},e,{dates:"wiki"});
  // Verification labels: Officially confirmed (the festival's own site), Reported (press or Wikipedia), Estimated (from the last edition)
  var srcHost=host(e.src||""),base=function(h){return String(h||"").split(".").slice(-2).join(".")},official=e.dates==="confirmed"&&srcHost&&e.site&&base(srcHost)===base(host(e.site));
  var lab=function(cls,txt,u,tip){return safeUrl(u)?'<a class="dst '+cls+'" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer"'+(tip?' title="'+esc(tip)+'"':"")+">"+esc(txt)+" ↗</a>":'<span class="dst '+cls+'"'+(tip?' title="'+esc(tip)+'"':"")+">"+esc(txt)+"</span>"};
  var st=e.dates==="wiki"?lab("ex","Reported · Wikipedia",e.src,"Dates from Wikipedia, not yet checked against an official announcement"):e.dates==="confirmed"?(official?lab("ok","Officially confirmed",e.src,"Announced on the "+(aw?"ceremony":"festival")+"'s own site"):lab("rp","Reported · "+(srcHost.replace(/^www\./,"")||"press"),e.src,"Dates reported by the press; not on the official site yet")):e.dates==="expected"?'<span class="dst ex" title="Estimated from the '+esc(e.from.year)+(aw?" ceremony":" edition")+" ("+esc(fRange(e.from))+"); "+(aw?"the date is not announced yet":"the festival has not announced these dates yet")+'">Estimated · based on '+esc(e.from.year)+"</span>":e.dates==="tba"?lab("tb","Not announced",e.noteSrc):lab("pp","Postponed",e.noteSrc);
  var announcedCount=+(e.nominationCount||0),lineupCount=+(e.lineup||0);
  var detailCount=announcedCount||lineupCount;
  var detailLabel=e.nominationStage==="shortlist"?"Shortlist":(aw||announcedCount?"Nominees":"Line-up");
  var links=[
    detailCount&&lu?'<a href="'+esc(festivalHref(lu))+'">'+esc(detailLabel)+': '+esc(plural(detailCount,"film","films"))+" ›</a>":"",
    safeUrl(e.nominationSource)?'<a href="'+esc(e.nominationSource)+'" target="_blank" rel="noopener noreferrer">'+(e.nominationStage==="shortlist"?"Shortlist announcement ↗":"Nomination announcement ↗")+"</a>":"",
    safeUrl(e.creditsSource)?'<a href="'+esc(e.creditsSource)+'" target="_blank" rel="noopener noreferrer">Cinematography credits ↗</a>':"",
    safeUrl(e.site)?'<a href="'+esc(e.site)+'" target="_blank" rel="noopener noreferrer">Official site ↗</a>':"",
    safeUrl(e.page||e.wp)?'<a href="'+esc(e.page||e.wp)+'" target="_blank" rel="noopener noreferrer">Wikipedia ↗</a>':"",
    e.dates==="confirmed"?'<a href="'+esc(gcalUrl(e))+'" target="_blank" rel="noopener noreferrer">Add to Google Calendar ↗</a>':""
  ].filter(Boolean).join("");
  // Announced start time (data/event-times.json), shown in GMT+7 with the time as announced in the tooltip
  var tm=(D.times||{})[e.id+"-"+e.year],tmH="";
  // With an announced time, the date above is the date in GMT+7 too (a US evening ceremony is the next morning here)
  if(tm&&ts(tm.at)){var at=new Date(ts(tm.at));date=gmt7Date(at);tmH='<span class="up-t" title="'+esc("As announced: "+tm.local)+'">'+esc(gmt7Time(at))+" GMT+7</span>"+(safeUrl(tm.src)?' <a class="up-ts" href="'+esc(tm.src)+'" target="_blank" rel="noopener noreferrer">source ↗</a>':"")}
  else if(aw&&e.dates==="confirmed")tmH='<span class="up-t na">Time not announced</span>';
  return'<li class="up '+esc(e.status||"")+" "+esc(e.dates)+'"><div class="up-d"><b>'+esc(date)+"</b><span>"+esc(upWhen(e))+"</span>"+tmH+'</div><div class="up-b"><h3>'+esc(e.name)+' <span class="yr">'+esc(e.year)+'</span></h3><div class="up-m">'+tierHTML(e)+mediaTag(e)+"<span>"+esc(e.country||"")+"</span>"+st+"</div>"+(e.note?'<p class="up-n">'+esc(e.note)+"</p>":"")+(links?'<div class="up-l">'+links+"</div>":"")+"</div></li>";
}
function renderFestUp(){
  var U=upList().filter(tierOK),M=["January","February","March","April","May","June","July","August","September","October","November","December"];
  var dated=U.filter(function(e){return e.dates!=="postponed"&&dayOf(e.start)}).sort(function(a,b){return ts(a.start)-ts(b.start)}),tba=U.filter(function(e){return dated.indexOf(e)<0});
  var html="",last="",LIM=8,all=dated.concat(tba);
  // Show the nearest eight as before, plus every event whose nominee/shortlist list is already public.
  var shown=G.upAll?all:all.filter(function(e,i){return i<LIM||+(e.nominationCount||0)>0});
  var datedShown=shown.filter(function(e){return dated.indexOf(e)>=0}),tbaShown=shown.filter(function(e){return dated.indexOf(e)<0});
  datedShown.forEach(function(e){var s=dayOf(e.start),k=e.status==="now"?"Happening now":M[s.getMonth()]+" "+s.getFullYear();if(k!==last){html+='<li class="up-mo">'+esc(k)+"</li>";last=k}html+=upRow(e)});
  if(tbaShown.length)html+='<li class="up-mo">Dates to be announced</li>'+tbaShown.map(upRow).join("");
  $("festUp").innerHTML=D.fest?'<div class="fup-h"><h2 class="box-h"><span>Upcoming</span></h2></div>'+(html?'<ol class="uplist">'+html+"</ol>"+(all.length>shown.length?'<button type="button" class="more-btn" id="festUpMore">Show all upcoming ('+all.length+")</button>":""):'<p class="empty">Nothing coming up.</p>'):"";
}
// Poster (thumbnail of the film article's main image on Wikipedia) and genres of a festival film
function posterHTML(f){var u=safeUrl(f.img);return u?'<img class="pst" src="'+esc(u)+'" alt="'+esc("Artwork for "+f.t)+'" loading="lazy" decoding="async" referrerpolicy="no-referrer">':'<span class="pst none" aria-hidden="true">'+esc(String(f.t||"").split(/\s+/).filter(function(w){return/^[\p{L}\p{N}]/u.test(w)}).slice(0,2).map(function(w){return w.charAt(0).toUpperCase()}).join(""))+"</span>"}
// Ratings, money, camera and links of a festival film (data/festivals.json filmInfo, keyed by its Wikipedia article):
// IMDb rating (IMDb's dataset), Rotten Tomatoes score (Wikidata), budget and box office (the article's infobox, else
// Wikidata), cameras, lenses and film stocks the article names, trailer (Wikidata's YouTube id, else a search)
// A detail the sources do not give yet: the field stays on the card, marked TBA (not confirmed), never left out
// or guessed. Negative (film stock) is the exception: a digital film has none, so it shows only when named.
var TBA='<span class="tba" title="Not confirmed yet">TBA</span>';
var FILM_INFO_INDEX={source:null,qid:Object.create(null),page:Object.create(null),title:Object.create(null),titleYear:Object.create(null)};
function filmInfoIndex(all){
  if(FILM_INFO_INDEX.source===all)return FILM_INFO_INDEX;
  var ix={source:all,qid:Object.create(null),page:Object.create(null),title:Object.create(null),titleYear:Object.create(null)};
  Object.keys(all).forEach(function(k){
    var x=all[k]||{},q=String(x.qid||""),pageText=String(x.page||k),p=norm(pageText.replace(/_/g," "));
    var y=Number(x.year||0)||Number((/\b(?:19|20)\d{2}\b/.exec(pageText)||[])[0])||0;
    if(q&&!ix.qid[q])ix.qid[q]=x;
    if(p&&!ix.page[p])ix.page[p]=x;
    [k,x.title,x.t].concat(Array.isArray(x.titles)?x.titles:[]).filter(Boolean).forEach(function(t){var z=norm(t);if(!z)return;
      if(!ix.title[z])ix.title[z]=x;else if(ix.title[z]!==x)ix.title[z]=false;
      if(y){var ty=z+"|"+y;if(!Object.prototype.hasOwnProperty.call(ix.titleYear,ty))ix.titleYear[ty]=x;else if(ix.titleYear[ty]!==x)ix.titleYear[ty]=false;}
    });
  });
  FILM_INFO_INDEX=ix;return ix;
}
function filmInfoFor(f){
  var all=D.fest&&D.fest.filmInfo||{},ix=filmInfoIndex(all),wp=f&&f.wp||"",candidate=wp?all[wp]||{}:{};
  var filmYear=Number(f&&(f.year||f.y)||0);
  var sharedMatch=filmMetadataFor(f),shared=sharedMatch||{};
  var yearOfInfo=function(x,key){return Number(x&&x.year||0)||Number((/\b(?:19|20)\d{2}\b/.exec(String(x&&x.page||key||""))||[])[0])||0};
  var pageYear=yearOfInfo(candidate,wp);
  var sourceIm=String(f&&(f.im||f.imdb)||""),sourceQ=String(f&&f.qid||"");
  var exactMismatch=(sourceIm&&candidate.im&&sourceIm!==candidate.im)||(sourceQ&&candidate.qid&&sourceQ!==candidate.qid)||(filmYear&&pageYear&&Math.abs(filmYear-pageYear)>1);
  var exact=exactMismatch?{}:candidate,qid=sourceQ||exact.qid||"",page=norm(String(f&&f.page||exact.page||wp||"").replace(/_/g," ")),title=norm(f&&f.t||"");
  var titleMatch=null;
  if(title&&filmYear&&sharedMatch!==false){var ty=title+"|"+filmYear;titleMatch=ix.titleYear[ty]!==false?ix.titleYear[ty]||null:null;}
  else if(title&&ix.title[title]!==false)titleMatch=ix.title[title]||null;
  var matchedYear=titleMatch?yearOfInfo(titleMatch,title):0;
  if(titleMatch&&((sourceIm&&titleMatch.im&&sourceIm!==titleMatch.im)||(sourceQ&&titleMatch.qid&&sourceQ!==titleMatch.qid)||(filmYear&&matchedYear&&Math.abs(filmYear-matchedYear)>1)))titleMatch=null;
  var fallback=(qid&&ix.qid[qid])||(page&&ix.page[page])||titleMatch||null;
  if(fallback){
    var fallbackYear=yearOfInfo(fallback);
    if((sourceIm&&fallback.im&&sourceIm!==fallback.im)||(sourceQ&&fallback.qid&&sourceQ!==fallback.qid)||(filmYear&&fallbackYear&&Math.abs(filmYear-fallbackYear)>1))fallback=null;
  }
  // A title-only match is allowed only when this index has exactly one record for the title and its known
  // IMDb/Wikidata identity and year do not contradict the nominee. Ambiguous titles are never used as identity.
  var out=Object.assign({},shared,fallback||{},exact,f||{});
  ["dir","dop","g","kit","kitW","kitP","camera","lens","negative","aspectRatio","rels"].forEach(function(k){if((!Array.isArray(out[k])||!out[k].length)&&fallback&&fallback[k])out[k]=fallback[k];if((!Array.isArray(out[k])||!out[k].length)&&shared&&shared[k])out[k]=shared[k]});
  ["img","qid","page","ir","iv","rt","rtid","bud","gro","ar","rel","th","pvod","svod","on","wts","yt","im"].forEach(function(k){if(!out[k]&&fallback&&fallback[k])out[k]=fallback[k];if(!out[k]&&shared&&shared[k])out[k]=shared[k]});
  // Announcement records historically use "imdb"; the shared filmInfo schema uses "im".
  if(!out.im&&out.imdb)out.im=out.imdb;
  return out;
}
function filmFacts(f,t,year,tv){
  // Festival cards still call this with the legacy (wp, title, year, tv) arguments;
  // Trending Films passes the complete record so identity-based metadata fallback is available.
  if(typeof f==="string")f={wp:f,t:t,year:year};
  t=t||f.t||"";year=year||f.y||f.year||f.releaseYear||""; // Trending passes the record alone: the trailer search needs its title
  var fi=filmInfoFor(f),n=[],L=[];
  n.push(fi.ir?'<span class="fx-r" title="IMDb user rating'+(fi.iv?", "+(+fi.iv).toLocaleString("en-GB")+" votes":"")+'"><b>IMDb</b> '+esc(String((+fi.ir).toFixed(1)))+"</span>":'<span class="fx-r"><b>IMDb</b> '+TBA+"</span>");
  n.push(fi.rt?'<span class="fx-r" title="Rotten Tomatoes Tomatometer (Wikidata)"><b>RT</b> '+esc(fi.rt)+"</span>":'<span class="fx-r"><b>RT</b> '+TBA+"</span>");
  // Budget and box office: a cinema release's figures (not shown for television)
  if(!tv){n.push("<span><em>Budget</em> "+(fi.bud?esc(fi.bud):TBA)+"</span>");n.push("<span><em>Box office</em> "+(fi.gro?esc(fi.gro):TBA)+"</span>")}
  // Aspect ratio (Wikidata); releases: first release (Wikidata), US theatrical, PVOD and SVOD (When To Stream)
  var aspectRatios=Array.isArray(fi.aspectRatio)?fi.aspectRatio.filter(Boolean):(fi.ar?[fi.ar]:[]);
  n.push("<span><em>Aspect ratio</em> "+(aspectRatios.length?esc(aspectRatios.join(" · ")):TBA)+"</span>");
  var rd=function(d){var t=Date.parse(d+"T12:00:00");return isNaN(t)?esc(d):esc(dmy(new Date(t)))};
  var rl=[];
  // First release (Wikidata, with where it happened when known: a festival or a country); without it, the earliest
  // festival premiere or first release from the dated list
  var first=fi.rel?{d:fi.rel,c:((fi.rels||[]).filter(function(r){return r.d===fi.rel})[0]||{}).c||""}:(fi.rels||[]).slice().sort(function(a,b){return a.d<b.d?-1:1})[0];
  if(first&&first.d!==fi.th)rl.push("<span><em>First release</em> "+rd(first.d)+(first.c?" · "+esc(first.c):"")+"</span>");
  if(fi.th)rl.push("<span><em>Theatrical (US)</em> "+rd(fi.th)+"</span>");
  if(!rl.length)rl.push("<span><em>First release</em> "+TBA+"</span>");
  // VOD and Streaming always listed: TBA until a date is known (6 Dec 2026)
  rl.push("<span><em>VOD</em> "+(fi.pvod?rd(fi.pvod):TBA)+"</span>");
  rl.push("<span><em>Streaming</em> "+(fi.svod?rd(fi.svod)+(fi.on?" · "+esc(fi.on):""):TBA)+"</span>");
  // Release dates by country (Wikidata), the earliest first
  var rels=rl.length?'<div class="fx rel">'+rl.join("")+(fi.wts?'<a class="fx-src" href="https://whentostream.com/'+esc(fi.wts)+'" target="_blank" rel="noopener noreferrer">When To Stream ›</a>':"")+"</div>":"";
  // What the Wikipedia article names, sorted into camera, lenses and negative (film stock, gauge or format)
  var NEG=/kodak|fuji|ektachrome|double-x|tri-x|\bmm\b|\d ?mm (?:film|stock|negative|format|celluloid)|^(?:super )?\d+ ?mm$|vistavision|ultra panavision 70|techniscope|imax (?:65|70)/i;
  var LENS=/lens|cooke|zeiss|leica|summilux|summicron|thalia|ang[ée]nieux|optimo|hawk|baltar|atlas|kowa|lomo|k-?35|primo|ultra vista|sphero|[cet]-series|anamorphic/i;
  // A mention that names only a maker used for both (Panavision), or reads as camera and lens at once, goes to a
  // shared "Camera & lenses" row instead of being guessed into one of them
  var CAM=/camera|alexa|arri(?:flex|cam)?\b|amira|\bred\b|sony|venice|burano|blackmagic|ursa|canon c\d|eos|imax|panaflex|millennium|dxl|iphone|system 65/i;
  var kc=[],kl=[],kn=[],kb=[];(fi.kit||[]).concat(fi.kitW||[]).forEach(function(k){var isL=LENS.test(k)&&!/^anamorphic$/i.test(k),isC=CAM.test(k);var L=NEG.test(k)?kn:isL&&!isC?kl:isC&&!isL?kc:kb;if(L===kc)k=k.replace(/\s+(?:film\s+)?cameras?$/i,"");var n=k.toLowerCase().replace(/[\s-]/g,"");if(!L.some(function(y){return y.toLowerCase().replace(/[\s-]/g,"")===n}))L.push(k)});
  // Negative is reserved for photographic film stocks/gauges. Digital recording media and codecs
  // (Codex, AXSM, CFexpress, REDCODE RAW, etc.) must never appear in this row.
  var isFilmNegative=function(k){var v=String(k||"").trim();return !/\b(?:codex|axsm|cfexpress|redcode|raw|arriraw|prores|braw|digital|ssd|memory card)\b/i.test(v)&&/\b(?:super\s*)?(?:8|16|35|65|70)\s*mm\b|\b15\s*\/\s*70\s*mm\b|\b(?:vistavision|techniscope|ultra panavision 70|super panavision 70|imax film|kodak (?:vision\d|5219|5207|5203|5213|5222|tri-x|double-x|ektachrome)|fuji(?:film)? (?:eterna|velvia|pro\d+))\b/i.test(v)};
  (fi.negative||[]).forEach(function(k){if(k&&isFilmNegative(k)&&!kn.some(function(v){return norm(v)===norm(k)}))kn.push(k)});
  (fi.camera||[]).forEach(function(k){if(k&&!/<\/?[a-z][^>]*>|font-size:|var\(--/i.test(String(k))&&!kc.some(function(v){return v.toLowerCase()===String(k).toLowerCase()}))kc.push(k)});
  (fi.lens||[]).forEach(function(k){if(k&&!/<\/?[a-z][^>]*>|font-size:|var\(--/i.test(String(k))&&!kl.some(function(v){return v.toLowerCase()===String(k).toLowerCase()}))kl.push(k)});
  // Camera and Lenses always show (TBA until a source names them; a shared "Camera & lenses" mention covers both)
  (fi.camera||[]).forEach(function(k){if(k&&!/<\/?[a-z][^>]*>|font-size:|var\(--/i.test(String(k))&&!kc.some(function(v){return v.toLowerCase()===String(k).toLowerCase()}))kc.push(k)});
  var KR=[["Camera",kc,!kb.length],["Lenses",kl,!kb.length],["Camera &amp; lenses",kb,false],["Negative",kn,false]].filter(function(z){return z[1].length||z[2]});
  // the source goes on the last row that names something (never on a TBA row)
  var lastReal=-1;KR.forEach(function(z,i){if(z[1].length)lastReal=i});
  var ksrc=fi.kitUrl?'<a class="fx-src" href="'+esc(fi.kitUrl)+'" target="_blank" rel="noopener noreferrer">'+esc(fi.kitSource||"Technical specifications")+' ↗</a>':(fi.kitSource?'<span class="fx-src">('+esc(fi.kitSource)+')</span>':"");
  var krows=KR.map(function(z,i){return'<div class="fx kit"><em>'+z[0]+"</em> "+(z[1].length?esc(z[1].join(" · ")):TBA)+(i===lastReal&&ksrc?' '+ksrc:"")+"</div>"}).join("");
  if(Array.isArray(fi.gearNotes)&&fi.gearNotes.length)krows+='<div class="fx kit"><em>Equipment notes</em> '+esc(fi.gearNotes.join(" · "))+"</div>";
  var kit=krows+rels;
  var ry=(/\b(?:19|20)\d{2}\b/.exec([fi.y||fi.releaseYear||"",fi.page||"",(fi.rels||[]).map(function(r){return r&&r.d||""}).sort().join(" ")].join(" "))||[])[0]; // the film's year, not the award's
  var q=encodeURIComponent((t||"")+" "+(ry||year||"")+" official trailer");
  L.push(fi.yt?'<a href="https://www.youtube.com/watch?v='+esc(fi.yt)+'" target="_blank" rel="noopener noreferrer">Trailer ›</a>':'<a href="https://www.youtube.com/results?search_query='+q+'" target="_blank" rel="noopener noreferrer" title="Search YouTube">Find trailer ›</a>');
  if(fi.im){L.push('<a href="https://www.imdb.com/title/'+esc(fi.im)+'/" target="_blank" rel="noopener noreferrer">IMDb ›</a>');L.push('<a href="https://www.imdb.com/title/'+esc(fi.im)+'/technical/" target="_blank" rel="noopener noreferrer">Tech specs ›</a>')}
  if(fi.rtid)L.push('<a href="https://www.rottentomatoes.com/'+esc(fi.rtid)+'" target="_blank" rel="noopener noreferrer">Rotten Tomatoes ›</a>');
  return'<div class="fx">'+n.join("")+"</div>"+kit+'<div class="fx lk">'+L.join("")+"</div>";
}
// A nominee given by title only, with the identity (and so the poster and facts) of the film it can be shown to be
function identified(x,e,credits){
  var r=e.media==="TV"?null:nomineeFilm(x,e.year,credits,filmsNamed(x&&x.t),norm);
  if(!r)return x;
  return Object.assign({},x,{im:r.im||"",qid:r.qid||"",page:r.page||"",wp:r.page||r.wp||"",img:x.img||r.img||"",dir:x.dir&&x.dir.length?x.dir:r.dir||[]});
}
function genreHTML(f){return(f.g||[]).length?'<div class="gn">'+esc(f.g.join(" · "))+"</div>":""}
function dopLinks(list){var ws=new Set(wlNames().map(function(w){return slug(w.name)}));return(list||[]).map(function(n){var k=slug(n);return'<a class="dp'+(ws.has(k)?" wl":"")+'" href="#dop-'+k+'"'+(ws.has(k)?' title="Tracked DoP"':"")+">"+esc(n)+"</a>"}).join(", ")}
// The festival's main prize: the configured name, else the usual top-prize wording, else the first prize listed
var TOP_PRIZE=/^(grand prix|golden|palme|best (narrative )?(feature|film)|tiger award|crystal globe|grand jury prize|u\.s\. dramatic$|platform prize)/i;
function prizeRank(e,w){var a=norm(w),p=norm(e.prize||"");return p&&(a.indexOf(p)>-1||p.indexOf(a)>-1)?2:TOP_PRIZE.test(w)?1:0}
function topWinner(e){
  var best=null,bestR=-1;
  (e.films||[]).forEach(function(f){(f.won||[]).forEach(function(w){var r=prizeRank(e,w);if(r>bestR){best={f:f,w:w};bestR=r}})});
  return best;
}
// Categories of an edition: awards pages give every category with its nominees; festivals give their prizes
function festCats(e){
  if(e._cats)return e._cats;
  var src=Array.isArray(e.cats)?e.cats:(e.winners||[]).map(function(w){return{a:w.a,n:[{t:(w.films||[])[0]||"",who:w.who||"",w:1}]}});
  var by={},L=[];// one block per category, even when a prize went to two films
  src.forEach(function(c){var k=norm(c.a),d=by[k];if(!d){d=by[k]={a:c.a,cine:c.cine,stage:c.stage,scope:c.scope,n:[]};L.push(d)}else{if(!d.stage&&c.stage)d.stage=c.stage;if(!d.scope&&c.scope)d.scope=c.scope;}c.n.forEach(function(x){if(!d.n.some(function(y){return y.t===x.t&&y.who===x.who}))d.n.push(x)})});
  e._cats=L;return L;
}
var FROG={golden:0,silver:1,bronze:2};
function frogRank(a){var m=/(golden|silver|bronze)/i.exec(a);return m?FROG[m[1].toLowerCase()]:3}
function cineCats(e){
  var C=festCats(e).filter(function(c){return c.cine});
  if(!C.length&&(e.cine||[]).length){var by={};e.cine.forEach(function(c){(by[c.a]=by[c.a]||{a:c.a,cine:true,stage:c.stage,n:[]}).n.push({t:c.film||"",who:c.who||"",w:c.winner?1:0})});C=Object.keys(by).map(function(k){return by[k]})}
  return C.slice().sort(function(a,b){return frogRank(a.a)-frogRank(b.a)});
}
function festCard(e){
  var tw=topWinner(e),w=tw&&tw.f,nd=(e.films||[]).filter(function(f){return(f.dop||[]).length}).length,n=(e.films||[]).length,aw=e.tier==="awards";
  var cc=cineCats(e)[0],cw=cc&&(cc.n.filter(function(x){return x.w})[0]);
  var cine=cc?'<div class="top1 cn"><em>'+esc(cc.a)+"</em>"+(cw?"<b><span class=\"vh\">Winner: </span>★ "+esc(cineWho(cw))+"</b>"+(cw.t?" · <i>"+esc(cw.t)+"</i>":""):esc(plural(cc.n.length,"nominee","nominees")+" · winner not announced yet"))+"</div>":"";
  return'<article class="fcard">'+'<div class="fc-st">'+fStatusHTML(e,true)+tierHTML(e)+mediaTag(e)+"</div>"+'<h3><a href="'+esc(festivalHref(e))+'">'+esc(e.name)+"</a></h3>"+'<div class="ed">'+esc(fRange(e)+(e.country?" · "+e.country:""))+"</div>"+'<div class="top1">'+esc(plural(n,aw?"nominee":"film",aw?"nominees":"films")+(aw?" for "+(e.sections[0]||e.prize||"best film"):e.prize?" in competition":" in the line-up")+(nd&&!aw?" · DoP named for "+nd:""))+"</div>"+(w?'<div class="top1"><b><span class="vh">Winner: </span>★ '+esc(aw?w.t:tw.w)+"</b> "+esc(aw?"":w.t)+((w.dir||[]).length?(aw?"":",")+" dir. "+esc(w.dir.join(", ")):"")+"</div>":(e._st==="past"?"":'<div class="top1">'+(aw?"Winners not announced yet.":"Prizes not announced yet.")+"</div>"))+cine+'<a class="more" href="'+esc(festivalHref(e))+'">'+(aw?"Nominees ›":"Line-up ›")+"</a></article>";
}
// The person in a cinematography nomination: "Michael Bauman, ASC" → name first, the film separately
function cineWho(x){return String(x.who||"").replace(/^"[^"]*"\s*/,"").replace(/\s+for\s+".*$/,"").replace(/\s*\([^)]*\)\s*$/,"")||x.t}
function prizeRows(limit,onlyWinners){
  var rows=[];
  festList().forEach(function(e){(e.cine||[]).forEach(function(c){if(onlyWinners&&!c.winner)return;rows.push({e:e,c:c})})});
  rows.sort(function(a,b){return(b.c.winner?1:0)-(a.c.winner?1:0)||ts(b.e.end||b.e.start)-ts(a.e.end||a.e.start)});
  rows.sort(function(a,b){return ts(b.e.end||b.e.start)-ts(a.e.end||a.e.start)});
  return rows.slice(0,limit).map(function(r){
    var c=r.c,who=c.who||"Not listed";
    return'<li class="'+(c.winner?"":"nom")+'"><div><span class="pz">'+(c.winner?"★ ":"Nominee · ")+esc(c.a)+'</span><span class="who">'+esc(who)+"</span>"+(c.film?" · <i>"+esc(c.film)+"</i>":"")+'</div><a class="fe" href="'+esc(festivalHref(r.e))+'">'+esc(fShort(r.e))+"</a></li>";
  }).join("");
}
// A television category at a film awards (ASC series, AACTA television, Canadian Screen Awards…)
function tvCatName(a){return/series|television|\btv\b|episode|miniseries|limited|factual|telefilm|comedy programme|drama programme/i.test(a||"")}
// Camera prizes of every event in the selected tab (Feature film / Television / Independent), grouped by event and
// prize: the winner first, then the other nominees
function prizeGroups(){
  var out=[];
  // A television prize belongs to the Television tab even at a film awards (ASC series, AACTA television, Canadian
  // Screen Awards, Platino miniseries); Feature film keeps the film prizes; Independent keeps the indie events
  var tvCat=function(e,a){return e.media==="TV"||/series|television|\btv\b|episode|miniseries|limited|factual|telefilm|comedy programme|drama programme/i.test(a)};
  festList().forEach(function(e){
    var C=(e.cine||[]).filter(function(c){return G.festTier==="tv"?tvCat(e,c.a):G.festTier==="indie"?!!e.indie:!tvCat(e,c.a)});
    if(!C.length)return;
    var by={},order=[];
    C.forEach(function(c){if(!by[c.a]){by[c.a]=[];order.push(c.a)}by[c.a].push(c)});
    var body=order.map(function(a){
      var L=by[a].slice().sort(function(x,y){return(y.winner?1:0)-(x.winner?1:0)});
      var stage=L[0]&&L[0].stage;
      var stageLabel=stage==="shortlist"?"Shortlist · ":stage==="longlist"?"Longlist · ":"";
      return'<div class="pzc"><span class="pz">'+esc(stageLabel+a)+"</span>"+L.map(function(c){return'<div class="'+(c.winner?"pw":"nom")+'">'+(c.winner?"★ ":"")+'<span class="who">'+esc(c.who||"Not listed")+"</span>"+(c.film?" · <i>"+esc(c.film)+"</i>":"")+"</div>"}).join("")+"</div>";
    }).join("");
    out.push({t:ts(e.end||e.start),h:'<li class="pzg"><a class="pze" href="'+esc(festivalHref(e))+'">'+esc(fShort(e))+"</a>"+body+"</li>"});
  });
  return out.sort(function(a,b){return b.t-a.t}).map(function(x){return x.h}).join("");
}
function renderFestivals(){
  renderLiveList();
  var L=festList();
  $("festSub").textContent=D.fest?plural(L.length,"festival","festivals")+(D.fest.updatedAt?" · updated "+ago(ts(D.fest.updatedAt)):""):(loaded?"":"Loading…");
  var allF={},byId={};cineIds={};L.concat(upList()).forEach(function(e){allF[e.id]=e.tier||"";byId[e.id]=byId[e.id]||e;if(isCineFest(e))cineIds[e.id]=1;if(e.media)byId[e.id].media=e.media});
  var ids=Object.keys(allF);
  var nAw=ids.filter(function(id){return allF[id]==="awards"}).length;
  $("festSub").textContent=D.fest?"":(loaded?"":"Loading…");
  $("festTier").innerHTML=TIERS.map(function(c){var n=ids.filter(function(id){var x=byId[id];return c[0]==="tv"?x.media==="TV":c[0]==="indie"?!!x.indie:x.media!=="TV"}).length;return'<button type="button" class="chip" data-ft="'+c[0]+'" aria-pressed="'+(G.festTier===c[0])+'">'+esc(c[1])+'<span class="n">'+n+"</span></button>"}).join("");
  renderFestUp();
  renderAwardsNews();
  L=L.filter(tierOK);
  // Live now: festivals under way and ceremonies whose results are being announced (data/live.json); they leave the
  // line-ups while live and come back there, by date, once ended
  var isLive=function(e){var ev=liveFor(e);return e._st==="now"||!!(ev&&ev.state==="live")};
  // Line-ups: only editions that have taken place, most recent first (upcoming ones are listed in Upcoming, with a
  // "Line-up" link once announced; ones under way are in Live now)
  var NOW=L.filter(isLive);L=L.filter(function(e){return!isLive(e)&&e._st==="past"});
  $("festNowBox").hidden=!NOW.length;$("festNow").innerHTML=NOW.map(festCard).join("");
  $("festGrid").innerHTML=L.length?L.map(festCard).join(""):'<p class="empty">'+(D.fest===false?loadErrHTML("fest","span"):loaded?"No festival line-ups yet. They appear after the next gather run.":"Loading…")+"</p>";
  $("festNext").innerHTML="";
  $("prizeAll").innerHTML=prizeGroups()||'<li class="mute">No camera prizes in this section.</li>';
  var fn=festNews(12);
  $("festNews").innerHTML=fn.length?fn.map(latestLi).join(""):'<li class="mute">'+(loaded?"No festival news in the stories loaded.":"Loading…")+"</li>";
}
// Cinematography stories labelled Awards (ASC, BSC, Oscars, BAFTA, Camerimage prizes…): their way in since the
// separate Awards page was folded into Festivals & Awards (#awards opens the page here)

function renderAwardsNews(){
  var A=feedAll().filter(function(x){return inCat(x,"awards")}),n=G.awAll?A.length:6;
  $("festAwards").innerHTML='<div class="blk-h" style="margin-bottom:0"><h2 class="box-h" style="margin:0"><span>Awards news</span></h2></div>'+(A.length?A.slice(0,n).map(function(x){return rowHTML(x,false,true)}).join("")+(A.length>n?'<button type="button" class="more-btn" id="awMore">Show all '+A.length+" awards stories</button>":""):'<p class="empty">'+(loaded?"No awards stories in the days loaded.":"Loading…")+"</p>");
  if(ui.awScroll&&loaded&&D.fest){ui.awScroll=false;var el=$("festAwards");setTimeout(function(){if(el.scrollIntoView)el.scrollIntoView({block:"start"})},0)}
}
// Stories (cinematography and film news) that name one of the festivals
var FEST_EXTRA=["Berlin Film Festival","Toronto Film Festival","Venice Film Festival","Tokyo Film Festival","IFFI","IFFR","BIFF","Mostra","Palme d'Or","Golden Lion","Golden Bear","Golden Frog"];
function festNews(n){
  var terms=[];festList().forEach(function(e){terms.push(e.name);if(e.short&&e.short!=="Tokyo")terms.push(e.short)});
  terms=terms.concat(FEST_EXTRA).map(function(s){return norm(s).replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}).filter(Boolean);
  if(!festList().length)return[];
  var re=new RegExp("(^|[^a-z0-9])("+terms.join("|")+")([^a-z0-9]|$)");
  return feedAll().concat(filmAll()).filter(function(x){return re.test(norm(tt(x)+" "+x.t))}).sort(byFt).slice(0,n);
}
// ---------- live results ----------
function liveFor(e){var L=D.live&&D.live.events||[];return L.filter(function(x){return x.id===e.id&&+x.year===+e.year})[0]||null}
function hmLocal(iso){var d=new Date(iso);return isNaN(d)?"":("0"+d.getHours()).slice(-2)+":"+("0"+d.getMinutes()).slice(-2)}
function liveBanner(ev,withName){
  if(!ev)return"";
  var n=Object.keys(ev.winners||{}).length,off=safeUrl(ev.official);
  var head=ev.state==="live"?'<span class="live-dot" aria-hidden="true"></span><b>LIVE</b>':"<b>Coming up</b>";
  var what=ev.state==="live"?(ev.note==="nominees not known yet"?"Results will show once the nominees are listed":plural(n,"category","categories")+" announced so far · updated "+hmLocal(D.live.updatedAt)):"Live results from "+esc(dmy(new Date(ev.start+"T12:00:00")));
  return'<div class="livebar'+(ev.state==="live"?" on":"")+'" role="status">'+head+(withName?' <a href="#festival-'+esc(ev.id)+'-'+esc(ev.year)+'">'+esc(ev.name)+" "+esc(ev.year)+"</a>":"")+' <span>'+what+"</span>"+(off?' <a href="'+esc(off)+'" target="_blank" rel="noopener noreferrer">Official site ↗</a>':"")+"</div>";
}
function renderLiveList(){
  var L=(D.live&&D.live.events||[]).slice().sort(function(a,b){return(a.state==="live"?0:1)-(b.state==="live"?0:1)||a.start.localeCompare(b.start)});
  $("festLive").innerHTML=L.map(function(ev){return liveBanner(ev,true)}).join("");
}
function renderFestival(id){
  var m=/^(.*)-(\d{4})$/.exec(id),wantedId=m?m[1]:id,wantedYear=m?+m[2]:0;
  var e=festList().filter(function(x){return x.id===wantedId&&(!wantedYear||+x.year===wantedYear)})[0],box=$("festBox");
  if(!e){box.innerHTML='<p class="empty">'+(D.fest===null?"Loading…":"This festival is not in the line-ups.")+'</p><p><a href="#festivals">← Festivals &amp; Awards</a></p>';return}
  if(e.announcementOnly){
    var stage=e.nominationStage==="shortlist"?"Shortlist":e.nominationStage==="longlist"?"Longlist":"Nominees";
    var rows=(e.cats||[]).map(function(c){
      var kind=c.stage==="shortlist"?"Shortlist":c.stage==="longlist"?"Longlist":"Nominees";
      var items=(c.n||[]).map(function(n){
        n=identified(n,e,c.cine?n.who:"");
        var cr=[n.dir&&n.dir.length?'<span><em>Director</em>'+esc(n.dir.join(", "))+'</span>':'',n.who&&n.t?'<span><em>'+(c.cine?'Cinematographer':'Credit')+'</em>'+(c.cine?dopLinks([n.who]):esc(n.who))+'</span>':''];
        return '<li class="film">'+posterHTML(n)+'<div class="fb"><h3>'+esc(n.t||n.who||"Title TBA")+'</h3><div class="cr">'+cr.join("")+'</div>'+(n.t?filmFacts(n,n.t,e.year,e.media==="TV"):"")+'</div></li>';
      }).join("");
      return '<h2 class="fsec'+(c.cine?' cine':'')+'">'+esc(kind+" · "+c.a)+' <span>· '+esc(plural((c.n||[]).length,"entry","entries"))+'</span></h2><ul class="films">'+items+'</ul>';
    }).join("");
    var src=[e.nominationSource?'<a href="'+esc(e.nominationSource)+'" target="_blank" rel="noopener noreferrer">Announcement source ↗</a>':"",e.creditsSource?'<a href="'+esc(e.creditsSource)+'" target="_blank" rel="noopener noreferrer">Cinematography credits ↗</a>':"",e.site?'<a href="'+esc(e.site)+'" target="_blank" rel="noopener noreferrer">Official site ↗</a>':""].filter(Boolean).join(" · ");
    box.innerHTML='<div class="fhead"><nav class="crumb" aria-label="Breadcrumb"><a href="#home">Home</a> › <a href="#festivals">Festivals &amp; Awards</a></nav><h1>'+esc(e.edition||fShort(e))+'</h1><div class="meta"><span>'+esc(stage+" announced")+'</span><span>'+esc(fRange(e))+'</span>'+(e.country?'<span>'+esc(e.country)+'</span>':"")+'</div></div><div style="max-width:900px"><p class="na">'+esc(stage+" published "+(e.nominationAnnouncedAt||"")+". This is a pre-event announcement, not a result.")+'</p>'+rows+'<p class="fsrc">'+src+'</p></div>';
    return;
  }
  var grid=e.sections&&e.sections.length===1&&e.prize===e.sections[0]&&(e.films||[]).every(function(f){return(f.nom||[]).indexOf(e.prize)>-1});
  var links=[safeUrl(e.site)?'<a href="'+esc(e.site)+'" target="_blank" rel="noopener noreferrer">Official site ↗</a>':"",safeUrl(e.url)?'<a href="'+esc(e.url)+'" target="_blank" rel="noopener noreferrer">Wikipedia ↗</a>':""].filter(Boolean).join("");
  var secs=e.sections||[],films=e.films||[];
  var tw0=topWinner(e),topF=tw0&&prizeRank(e,tw0.w)>0?tw0.f:null;
  // Live winners (official site, or a trade paper's winners list) mark nominees as soon as they are announced
  var ev=liveFor(e),LW=ev&&ev.winners||{};
  function liveWin(catName,t){var w=LW[catName];return w&&norm(w.t)===norm(t)?w:null}
  function liveTag(w){return'<span class="wtag" title="Announced · '+esc(w.by==="official"?"official site":"reported by "+w.src)+(w.at?" · "+esc(hmLocal(w.at)):"")+'">Winner · live</span>'}
  if(!topF){var mw=LW[e.prize]||LW[secs[0]];if(mw)topF=films.filter(function(f){return norm(f.t)===norm(mw.t)})[0]||null}
  function filmLi(f){
    var won=f.won||[],noms=(f.nom||[]).filter(function(n){return won.indexOf(n)<0&&n!==e.prize});
    var title=safeUrl("https://en.wikipedia.org/wiki/")&&f.wp?'<a href="https://en.wikipedia.org/wiki/'+esc(encodeURIComponent(f.wp.replace(/ /g,"_")))+'" target="_blank" rel="noopener noreferrer">'+esc(f.t)+"</a>":esc(f.t);
    var cr=["<span><em>Director</em>"+((f.dir||[]).length?esc(f.dir.join(", ")):TBA)+"</span>",'<span><em>Cinematographer</em>'+((f.dop||[]).length?dopLinks(f.dop):TBA)+"</span>",f.c?"<span><em>Country</em>"+esc(f.c)+"</span>":"",f.info?'<span class="na">'+esc(f.info)+"</span>":"",f.note?'<span class="na">'+esc(f.note.charAt(0).toUpperCase()+f.note.slice(1))+"</span>":""].join("");
    var aw=won.map(function(w){return"<b>★ "+esc(w)+"</b>"}).join("")+(noms.length?"<span>Nominated: "+esc(noms.join(", "))+"</span>":"");
    var top=topF===f;
    return'<li class="film'+(top?" won":"")+'">'+posterHTML(f)+'<div class="fb"><h3>'+title+(f.o?'<span class="orig">'+esc(f.o)+"</span>":"")+(top?'<span class="wtag">Winner</span>':"")+"</h3>"+genreHTML(f)+'<div class="cr">'+cr+"</div>"+filmFacts(f,f.t,e.year,e.media==="TV")+(aw?'<div class="aw">'+aw+"</div>":"")+"</div></li>";
  }
  // 1. Best film: every nominee / competition film, the winner in red
  var aw=e.tier==="awards",main=secs[0]||e.prize||"Competition",winTxt=aw?" nominated":e.prize?" competing for the "+e.prize:" in the line-up";
  var mainCine=festCats(e).some(function(c){return c.cine&&norm(c.a)===norm(main)});
  // television awards (the Emmys): the top prize goes to a series, not a film
  var tvE=e.media==="TV";
  var body='<h2 class="fsec">'+(mainCine?"":tvE?"Top prize · ":"Best Film · ")+esc(aw||!e.prize?(secs.length>1?"Competition":main):e.prize)+" <span>· "+esc(tvE?plural(films.length,"title","titles"):plural(films.length,"film","films"))+"</span></h2>";
  if(secs.length>1){secs.forEach(function(s){var L=films.filter(function(f){return f.sec===s});if(L.length)body+='<h3 class="fsec" style="margin-top:10px;font-size:12px">'+esc(s)+"</h3><ul class=\"films\">"+L.map(filmLi).join("")+"</ul>"})}
  else if(!films.length&&(e.cats||[]).some(function(c){return(c.n||[]).length}))body=""; // nominees not announced yet: no empty "Best Film" block
  else body+='<ul class="films">'+films.slice().sort(function(a,b){return(b===topF?1:0)-(a===topF?1:0)}).map(filmLi).join("")+"</ul>";
  // 2. Every other category, cinematography first, each laid out like best film: poster, title, genre, director,
  // cinematographer, the nominee named by the category, the winner in red
  function infoOf(x){
    var k=norm(x.t),fm=x.t?films.filter(function(f){return norm(f.t)===k||(f.o&&norm(f.o)===k)})[0]:null,fi=filmInfoFor(x);
    function pick(a,b){return a&&a.length?a:(b||[])}
    return Object.assign({},fi,{t:x.t,wp:x.wp||(fm&&fm.wp)||"",o:fm&&fm.o,dop:pick(fm&&fm.dop,fi.dop),dir:pick(fm&&fm.dir,fi.dir),g:pick(fm&&fm.g,fi.g),img:(fm&&fm.img)||fi.img||"",c:fm&&fm.c});
  }
  function wpLink(f){return f.wp?'<a href="https://en.wikipedia.org/wiki/'+esc(encodeURIComponent(f.wp.replace(/ /g,"_")))+'" target="_blank" rel="noopener noreferrer">'+esc(f.t)+"</a>":esc(f.t)}
  function nomLi(c,x){
    var cine=!!c.cine,who=cine?cineWho(x):x.who,lw=!x.w&&liveWin(c.a,x.t);
    if(lw)x=Object.assign({},x,{w:1,live:lw});
    if(!x.t)return'<li class="film'+(x.w?" won":"")+'"><span class="pst none" aria-hidden="true"></span><div class="fb"><h3>'+esc(x.who||"")+(x.w?'<span class="wtag">Winner</span>':"")+"</h3></div></li>";
    var f=infoOf(identified(x,e,cine?who:""));
    var tv=e.media==="TV"||tvCatName(c.a);
    var cr=[who&&norm(who)!==norm(x.t)?"<span><em>"+(cine?"Cinematographer":"Nominee")+"</em>"+(cine?dopLinks(String(who).split(/\s*(?:,|&| and )\s*/).filter(Boolean)):esc(who))+"</span>":"","<span><em>Director</em>"+(f.dir.length?esc(f.dir.join(", ")):TBA)+"</span>",!cine||!who||norm(who)===norm(x.t)?'<span><em>Cinematographer</em>'+(f.dop.length?dopLinks(f.dop):TBA)+"</span>":"",f.c?"<span><em>Country</em>"+esc(f.c)+"</span>":""].join("");
    return'<li class="film'+(x.w?" won":"")+'">'+posterHTML(f)+'<div class="fb"><h3>'+wpLink(f)+(f.o?'<span class="orig">'+esc(f.o)+"</span>":"")+(x.live?liveTag(x.live):x.w?'<span class="wtag">Winner</span>':"")+"</h3>"+genreHTML(f)+'<div class="cr">'+cr+"</div>"+filmFacts(f,f.t,e.year,tv)+"</div></li>";
  }
  function catHTML(c){
    var isW=function(x){return x.w||!!liveWin(c.a,x.t)};
    var anyW=c.n.some(isW),winnerOnly=c.stage==="winner-only";
    var count=winnerOnly?"Winner":c.stage==="shortlist"?plural(c.n.length,"shortlisted title","shortlisted titles"):c.stage==="longlist"?plural(c.n.length,"longlisted title","longlisted titles"):plural(c.n.length,"nominee","nominees");
    var note=c.scope==="competition"?'<p class="pend">The jury selects this prize from the films in Competition; Cannes does not publish individual nominees for this award. The eligible films are listed in the Competition section above.</p>':winnerOnly?'<p class="pend">Only the winner is available in the collected source; a category nominee list was not captured.</p>':(anyW||e._st==="past"?"":'<p class="pend">Winner not announced yet.</p>');
    return'<h2 class="fsec'+(c.cine?" cine":"") +'">'+esc(c.a)+" <span>· "+esc(count)+'</span></h2><ul class="films">'+c.n.slice().sort(function(a,b){return(isW(b)?1:0)-(isW(a)?1:0)}).map(function(x){return nomLi(c,x)}).join("")+"</ul>"+note;
  }
  var mainKey=norm(main),CC=cineCats(e).filter(function(c){return norm(c.a)!==mainKey}),others=festCats(e).filter(function(c){return!c.cine&&norm(c.a)!==mainKey&&!(e.prize&&norm(c.a)===norm(e.prize))});
  body+=CC.concat(others).map(catHTML).join("");
  // 3. The shortlists the nominees were chosen from
  var SL=(e.shortlists||[]).slice().sort(function(a,b){return(b.cine?1:0)-(a.cine?1:0)});
  if(SL.length)body+='<h2 class="fsec">Shortlists <span>· before the nominations</span></h2>'+SL.map(function(c){return'<details class="slist"><summary>'+esc(c.a)+' · '+esc(plural(c.n.length,c.stage==="longlist"?"longlisted title":"shortlisted title",c.stage==="longlist"?"longlisted titles":"shortlisted titles"))+'</summary><ul class="films">'+c.n.map(function(x){return nomLi(c,x)}).join("")+"</ul></details>"}).join("");
  var nd=films.filter(function(f){return(f.dop||[]).length}).length;
  box.innerHTML=liveBanner(ev)+'<div class="fhead"><nav class="crumb" aria-label="Breadcrumb"><a href="#home">Home</a> › <a href="#festivals">Festivals &amp; Awards</a></nav><h1>'+esc(e.edition)+'</h1><div class="meta">'+fStatusHTML(e)+tierHTML(e)+"<span>"+esc(fRange(e))+"</span>"+(e.country?"<span>"+esc(e.country)+"</span>":"")+links+'<span class="mute">Source: Wikipedia</span>'+'</div></div><div style="max-width:900px"><div>'+body+'</div><p class="fsrc">IMDb ratings: information courtesy of IMDb (imdb.com), used with permission. Rotten Tomatoes scores, budgets, box office and trailers: Wikidata and Wikipedia. Aspect ratio and first release: Wikidata. US theatrical, VOD and streaming dates: When To Stream (whentostream.com). Cameras and lenses: as named in the film’s Wikipedia article.</p></div>';
}
// One entry per film, with every festival and award it is at (ev: event, its wins)
function mergeFestFilms(hits){
  var films=[];
  hits.forEach(function(h){
    var f=h.f,x=findSameFilm(films,{t:f.t,o:f.o,wp:f.wp||"",qid:f.qid||"",page:f.page||""},normT);
    if(!x){x=Object.assign({},f,{ev:[]});films.push(x)}
    ["o","img","wp"].forEach(function(k){if(!x[k]&&f[k])x[k]=f[k]});
    ["dir","dop","g"].forEach(function(k){if(!(x[k]||[]).length&&(f[k]||[]).length)x[k]=f[k]});
    var ev=x.ev.filter(function(v){return v.e===h.e})[0];
    if(!ev)x.ev.push(ev={e:h.e,won:[]});
    (f.won||[]).forEach(function(w){if(ev.won.indexOf(w)<0)ev.won.push(w)});
  });
  return films;
}
function festLinks(f){return'<span><em>'+(f.ev.length>1?"Festivals &amp; awards":"Festival")+"</em>"+f.ev.map(function(v){return'<a href="'+esc(festivalHref(v.e))+'">'+esc(fShort(v.e))+"</a>"}).join(" · ")+"</span>"}
function dopFestHTML(p){
  var hits=festFilms().filter(function(h){return(h.f.dop||[]).some(function(n){return slug(n)===p})});
  if(!hits.length)return"";
  var films=mergeFestFilms(hits);
  return'<section class="blk" style="margin-top:18px"><div class="blk-h"><h2><a href="#festivals">At the festivals</a></h2></div><ul class="films">'+films.map(function(f){
    var wins=[];f.ev.forEach(function(v){v.won.forEach(function(w){wins.push("<b>★ "+esc(w)+(f.ev.length>1?" · "+esc(fShort(v.e)):"")+"</b>")})});
    return'<li class="film'+(wins.length?" won":"")+'">'+posterHTML(f)+'<div class="fb"><h3>'+esc(f.t)+(f.o?'<span class="orig">'+esc(f.o)+"</span>":"")+"</h3>"+genreHTML(f)+'<div class="cr">'+festLinks(f)+"<span><em>Director</em>"+((f.dir||[]).length?esc(f.dir.join(", ")):TBA)+"</span></div>"+(wins.length?'<div class="aw">'+wins.join("")+"</div>":"")+"</div></li>"}).join("")+"</ul></section>";
}

/* ---------- trending films ----------
   The films of the festival and awards line-ups that the press is talking about now: headlines and snippets of the
   last 14 days that name the film (titles of one short word only when quoted), plus its run on the circuit
   (selections, nominations, wins over the past 13 months). Each film is shown like a line-up entry. */
var TF={sig:"",list:[]};
// norm() of the same few thousand titles is asked for again on every comparison: remembered for the page's life
var NM=new Map();
function normT(v){var k=String(v||""),n=NM.get(k);if(n===undefined){n=norm(k);NM.set(k,n)}return n}
function filmsIndex(){
  var by={},all=[],since=Date.now()-400*864e5;
  var tvCat=/series|television|\btv\b|episode|miniseries|limited|factual|telefilm|programme|drama programme/i;
  // A shortlist (the Oscars' December lists) is not a nomination: the film stays linked to the event, with none counted
  festList().forEach(function(e){
    // Films only: television awards and television categories are left out
    if(ts(e.end||e.start)<since||e.media==="TV")return;
    function add(f,how){
      if(!f||!f.t||!isFilmArticle(f))return;
      var fi=filmInfoFor(f);
      var identity={t:f.t,o:f.o,wp:f.wp||"",qid:f.qid||fi.qid||"",page:f.page||fi.page||""};
      var k=filmIdentityKey(identity,normT),x=by[k];
      // The same film can have multiple Wikipedia titles across festival sources. Wikidata QID is the
      // stable identity; exact title fallback is only for records without resolved entity metadata.
      if(!x)x=findSameFilm(all,identity,normT);
      if(!x)x=by[k]={t:f.t,wp:f.wp||"",qid:identity.qid,page:identity.page,o:f.o||"",dir:[],dop:[],g:[],img:"",c:f.c||"",ev:[],year:+e.year},all.push(x);
      else {if(!x.wp&&f.wp)x.wp=f.wp;if(!x.qid&&identity.qid)x.qid=identity.qid;if(!x.page&&identity.page)x.page=identity.page;}
      ["dir","dop","g"].forEach(function(n){if(!x[n].length&&(f[n]||[]).length)x[n]=f[n]});
      if(!x.img&&f.img)x.img=f.img;
      var ev=x.ev.filter(function(v){return v.e===e})[0];
      if(!ev){ev={e:e,won:[],nom:0,nomKeys:[],winKeys:[]};x.ev.push(ev)}
      if(how.won)how.won.forEach(function(w){if(ev.won.indexOf(w)<0)ev.won.push(w);var wk=norm(w);if(wk&&ev.winKeys.indexOf(wk)<0)ev.winKeys.push(wk)});
      (how.nomKeys||[]).forEach(function(nk){if(nk&&ev.nomKeys.indexOf(nk)<0)ev.nomKeys.push(nk)});
      ev.nom=nominationKeys(ev.nomKeys).length;
    }
    (e.films||[]).forEach(function(f){add(f,{won:f.won||[],nom:(f.nom||[]).length,nomKeys:/^(?:short|long)list$/.test(e.nominationStage||"")?[]:(f.nom||[]).map(function(n){return normT(n)})})});
    (e.cats||[]).forEach(function(c){if(tvCat.test(c.a))return;(c.n||[]).forEach(function(n){if(!n.t)return;var fi=filmInfoFor(n);add({t:n.t,wp:n.wp,dir:fi.dir,dop:fi.dop,g:fi.g,img:fi.img},{won:n.w?[c.a]:[],nomKeys:c.stage==="longlist"||c.stage==="shortlist"?[]:[normT(c.a)+"|"+normT(n.who)]})})});
  });
  return Object.keys(by).map(function(k){var x=by[k],fi=filmInfoFor(x);if(!x.dir.length&&fi.dir)x.dir=fi.dir;if(!x.dop.length&&fi.dop)x.dop=fi.dop;if(!x.g.length&&fi.g)x.g=fi.g;if(!x.img&&fi.img)x.img=fi.img;return x});
}
function trendingFilms(){
  var A=feedAll(),B=filmAll(),S=A.concat(B),sig=(D.fest&&D.fest.updatedAt)+"|"+A.length+"|"+(A[0]&&A[0].id)+"|"+B.length+"|"+(B[0]&&B[0].id);
  if(TF.sig===sig)return TF.list;
  var Q=/[‘’“”"]/g,now=Date.now(),recent=S.filter(function(x){return now-ft(x)<14*864e5}).map(function(x){var raw=tt(x)+" | "+x.t+" | "+String(tx(x)||"").slice(0,240);return{x:x,raw:" "+raw.replace(Q,"'")+" ",h:" "+norm(raw).replace(Q,"'")+" "}});
  var F=filmsIndex();
  // The gatherer has already verified these press-only films against Wikipedia/Wikidata
  // and counted independent outlets across the last 14 days. Keep them even when the
  // latest feed no longer carries every original headline.
  (D.fest.pressFilms||[]).forEach(function(p){
    if(!p||!p.wp||Number(p.outlets)<3||!pressCandidateEligible({t:p.t||p.wp,wp:p.wp,year:p.year},new Date().getFullYear()))return;
    var fi=filmInfoFor({wp:p.wp}),candidate={t:p.t||p.wp,wp:p.wp,qid:fi.qid||"",page:fi.page||"",o:"",dir:(fi.dir||[]).slice(),dop:(fi.dop||[]).slice(),g:(fi.g||[]).slice(),img:fi.img||"",c:"",ev:[],year:p.year||0,pressOutlets:Number(p.outlets)||0};
    var known=findSameFilm(F,candidate,normT);
    if(known){known.pressOutlets=Math.max(known.pressOutlets||0,candidate.pressOutlets);if(!known.img&&candidate.img)known.img=candidate.img;if(!known.dir.length&&candidate.dir.length)known.dir=candidate.dir;if(!known.dop.length&&candidate.dop.length)known.dop=candidate.dop;if(!known.g.length&&candidate.g.length)known.g=candidate.g;}
    else F.push(candidate);
  });
  // Press-led discovery: a film can trend before it appears on a festival/awards line-up.
  // Only add a quoted multi-word title when at least three independent outlets name it in recent headlines.
  var pressCandidates=quotedFilmCandidates(recent.map(function(r){return{title:tt(r.x),id:r.x.id,outlet:r.x.s||r.x.d,story:r.x}}),norm,3);
  pressCandidates.forEach(function(c){
    var pf=(D.fest.pressFilms||[]).filter(function(p){return norm(p.wp||"")===norm(c.t)})[0];
    if(!pf||!pressCandidateEligible({t:c.t,wp:pf.wp,year:pf.year},new Date().getFullYear()))return;
    var candidateInfo=filmInfoFor({wp:pf.wp});
    var pressImage=(c.news||[]).map(function(x){return x&&x.i||""}).filter(function(u){return safeUrl(u)})[0]||"";
    var candidate={t:c.t,wp:pf.wp,qid:candidateInfo.qid||"",page:candidateInfo.page||"",o:"",dir:(candidateInfo.dir||[]).slice(),dop:(candidateInfo.dop||[]).slice(),g:(candidateInfo.g||[]).slice(),img:candidateInfo.img||pressImage,c:"",ev:[],year:pf.year||0};
    // Match by Wikidata entity, canonical Wikipedia page, or title only when one side has no resolved identity.
    var known=findSameFilm(F,candidate,normT);
    if(known){
      if(!known.wp&&candidate.wp)known.wp=candidate.wp;
      if(!known.qid&&candidate.qid)known.qid=candidate.qid;
      if(!known.page&&candidate.page)known.page=candidate.page;
      if(!known.year&&candidate.year)known.year=candidate.year;
      if(!known.img&&candidate.img)known.img=candidate.img;
      if(!known.dir.length&&candidate.dir.length)known.dir=candidate.dir;
      if(!known.dop.length&&candidate.dop.length)known.dop=candidate.dop;
      if(!known.g.length&&candidate.g.length)known.g=candidate.g;
    }else F.push(candidate);
  });
  F.forEach(function(f){
    // A story names the film when its title is quoted, or (titles of two words or more) written as the title,
    // capitals included: "Together" or "The Studio" in running text do not count
    var names=[f.t,f.o].filter(Boolean).map(function(t){return t.replace(Q,"'").replace(/\s*\(.*\)$/,"").trim()}).filter(function(t){return t.length>=3});
    var keys=names.map(function(n){return{raw:n,q:"'"+normT(n)+"'",multi:n.split(" ").length>=2}});
    function bound(h,n){var i=-1;while((i=h.indexOf(n,i+1))>-1){if(!/[\p{L}\p{N}]/u.test(h.charAt(i-1))&&!/[\p{L}\p{N}]/u.test(h.charAt(i+n.length)))return true}return false}
    var hits=[];
    recent.forEach(function(r){
      var ok=keys.some(function(k){return r.h.indexOf(k.q)>-1||(k.multi&&bound(r.raw,k.raw))});
      if(ok)hits.push(r.x);
    });
    f.news=hits.sort(function(a,b){return ft(b)-ft(a)});
    var outlets=Math.max(new Set(hits.map(function(x){return x.s||x.d}).filter(Boolean)).size,f.pressOutlets||0),fresh=hits.filter(function(x){return now-ft(x)<3*864e5}).length;
    var awards=aggregateAwardTotals(f.ev),wins=awards.wins,noms=awards.nominations;
    var fi=filmInfoFor(f),boxOffice=assessBoxOffice(fi.bud,fi.gro);
    f.boxOffice=boxOffice;
    f.outlets=outlets;f.wins=wins;f.noms=noms;
    // Now first: the press of the last 14 days weighs most; the circuit counts in full for events on now, coming up
    // or ended in the last 90 days, at a fifth before that
    var circ=f.ev.reduce(function(n,v){var age=now-ts(v.e.end||v.e.start),w=v.e._st!=="past"||age<90*864e5?1:.2;return n+w*(2+v.won.length*3+Math.min(v.nom,5))},0);
    var boxPoints=boxOffice?({hit:6,big_hit:9,major_hit:12,breakout_hit:15}[boxOffice.status]||0):0;
    f.score=outlets*6+hits.length*1.5+fresh*3+circ+boxPoints+(fi.iv?Math.min(3,Math.log10(fi.iv)/2):0);
    var eventCount=f.ev.filter(function(v){return(v.nomKeys||[]).length||(v.winKeys||[]).length}).length;
    f.hot=(pressTrendEligible(Math.max(hits.length,f.pressOutlets||0),outlets)||(hits.length>0&&(f.ev.length>0||!!(boxOffice&&boxOffice.ratio>=3))))||noms>=3||wins>=2||(eventCount>=2&&noms+wins>=2);
  });
  // Final safety net: source line-ups, press discovery and alternate Wikipedia title casing can
  // all contribute records for one entity. Merge once more immediately before ranking/rendering.
  F=mergeFilmRecords(F,normT);
  // Recount after the final identity merge so awards from separate source records/events are additive.
  F.forEach(function(f){
    var awards=aggregateAwardTotals(f.ev||[]);
    f.noms=awards.nominations;f.wins=awards.wins;
    var pressGate=(f.news||[]).length>0||(f.pressOutlets||0)>=3,circuitGate=(f.ev||[]).length>0;
    var eventCount=(f.ev||[]).filter(function(v){return(v.nomKeys||[]).length||(v.winKeys||[]).length}).length;
    var fi=filmInfoFor(f);f.boxOffice=assessBoxOffice(fi.bud,fi.gro);
    var hits=f.news||[],outlets=Math.max(new Set(hits.map(function(x){return x.s||x.d}).filter(Boolean)).size,f.pressOutlets||0);
    var fresh=hits.filter(function(x){return now-ft(x)<3*864e5}).length;
    var circ=(f.ev||[]).reduce(function(n,v){var age=now-ts(v.e.end||v.e.start),w=v.e._st!=="past"||age<90*864e5?1:.2;return n+w*(2+(v.won||[]).length*3+Math.min(v.nom||0,5))},0);
    f.outlets=outlets;
    var boxPoints=f.boxOffice?({hit:6,big_hit:9,major_hit:12,breakout_hit:15}[f.boxOffice.status]||0):0;
    f.score=outlets*6+hits.length*1.5+fresh*3+circ+boxPoints+(fi.iv?Math.min(3,Math.log10(fi.iv)/2):0);
    // Box-office performance adds ranking weight and can support a current press trend; it never proves profit.
    f.hot=(pressGate&&(circuitGate||!!(f.boxOffice&&f.boxOffice.ratio>=3)||pressTrendEligible(Math.max(hits.length,f.pressOutlets||0),outlets)))||f.noms>=3||f.wins>=2||(eventCount>=2&&f.noms+f.wins>=2);
  });
  // Every eligible film: the list has no size limit (renderFilms draws it in steps instead)
  TF.list=F.filter(function(f){return f.hot}).sort(function(a,b){return b.score-a.score});
  TF.sig=sig;return TF.list;
}
function renderFilms(){
  var box=$("filmsBox");
  if(!D.fest){box.innerHTML='<p class="empty">'+(D.fest===false?loadErrHTML("fest","span"):"Loading…")+"</p>";return}
  var L=trendingFilms();
  $("filmsSub").textContent=L.length?"Films drawing attention across the industry through news coverage, festival activity, awards and audience interest.":"";
  // The first screens at once, the rest in short steps after they are on the page: the list is complete, the page is not held up
  var run=++TFrun,STEP=24;
  var item=function(f,i){
    var wp=f.wp?'<a href="https://en.wikipedia.org/wiki/'+esc(encodeURIComponent(f.wp.replace(/ /g,"_")))+'" target="_blank" rel="noopener noreferrer">'+esc(f.t)+"</a>":esc(f.t);
    var cr=["<span><em>Director</em>"+((f.dir||[]).length?esc(f.dir.join(", ")):TBA)+"</span>",'<span><em>Cinematographer</em>'+((f.dop||[]).length?dopLinks(f.dop):TBA)+"</span>",f.c?"<span><em>Country</em>"+esc(f.c)+"</span>":""].join("");
    var circ=f.ev.slice().sort(function(a,b){return ts(b.e.end||b.e.start)-ts(a.e.end||a.e.start)}).slice(0,6).map(function(v){return'<a href="'+esc(festivalHref(v.e))+'">'+esc(fShort(v.e))+"</a>"+(v.won.length?' <b class="tw">★ '+esc(v.won.slice(0,2).join(", "))+(v.won.length>2?" +"+(v.won.length-2):"")+"</b>":v.nom?' <span class="na">'+esc(plural(v.nom,"nomination","nominations"))+"</span>":"")}).join(" · ");
    var buzz='<div class="buzz"><b>'+(f.news.length?esc(plural(f.news.length,"story","stories"))+" · "+esc(plural(f.outlets,"outlet","outlets")):(f.pressOutlets>=3?esc(plural(f.outlets,"outlet","outlets"))+" · verified in last 14 days":"No press in 14 days"))+"</b>"+(f.wins?" · "+esc(plural(f.wins,"win","wins")):"")+"</div>";
    var news=f.news.slice(0,3).map(function(x){return'<li><a href="#read-'+esc(x.id)+'">'+esc(tt(x))+'</a> <span class="na">'+esc(x.s||x.d||"")+"</span></li>"}).join("");
    var bo=f.boxOffice?'<div class="fx box-office"><span><em>Box office performance</em> <b>'+esc(f.boxOffice.label)+'</b> · '+esc(f.boxOffice.ratio.toFixed(1))+'× budget <small>(reported gross / production budget; indicative, not profit)</small></span></div>':"";
    return'<li class="film"><span class="rk">'+(i+1)+"</span>"+posterHTML(f)+'<div class="fb"><h3>'+wp+(f.o&&f.o!==f.t?'<span class="orig">'+esc(f.o)+"</span>":"")+"</h3>"+genreHTML(f)+'<div class="cr">'+cr+"</div>"+filmFacts(f)+bo+buzz+(circ?'<div class="circ"><em>Circuit</em> '+circ+"</div>":"")+(news?'<ul class="tnews">'+news+"</ul>":"")+"</div></li>";
  };
  box.innerHTML=L.length?'<ol class="films tfilms">'+L.slice(0,STEP).map(item).join("")+'</ol><p class="fsrc">Ranked using recent press coverage, festival and awards activity, and IMDb vote counts. IMDb ratings: information courtesy of IMDb (imdb.com), used with permission. Film details: Wikipedia, Wikidata and When To Stream.</p>':'<p class="empty">'+(loaded?"No films to rank yet.":"Loading…")+"</p>";
  (function more(at){
    if(at>=L.length)return;
    setTimeout(function(){
      var ol=box.querySelector(".tfilms");
      if(run!==TFrun||!ol)return;
      ol.insertAdjacentHTML("beforeend",L.slice(at,at+STEP).map(function(f,i){return item(f,at+i)}).join(""));
      more(at+STEP);
    },0);
  })(STEP);
}
var TFrun=0;

export { mergeFestFilms, festLinks, filmInfoFor, gmt7Date, gmt7Time, trendingFilms, renderFilms, dayOf, fStatus, festList, fRange, fStatusHTML, fShort, TIERS, tierHTML, isCineFest, tierOK, cineIds, mediaTag, upList, dayStart, upWhen, gcalUrl, upRow, renderFestUp, posterHTML, genreHTML, dopLinks, TOP_PRIZE, prizeRank, topWinner, festCats, FROG, frogRank, cineCats, festCard, cineWho, prizeRows, renderFestivals, renderAwardsNews, FEST_EXTRA, festNews, renderFestival, dopFestHTML };
