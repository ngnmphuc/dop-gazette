// festivals.js: Festivals & Awards: line-ups, nominees and winners, upcoming dates, verification labels.
// ES module, loaded by index.html without a build step.
import { renderTrendingTV, tvRecord } from "./tv.js?v=b1373db";
import { splitPeople } from "./people.js?v=b1373db";
import { $, host, ft, tx, LS, loadErrHTML, D, G, ago, byFt, dm, dmy, esc, feedAll, festFilms, filmAll, inCat, loaded, norm, plural, safeUrl, sameDay, slug, ts, tt, ui, filmMetadataFor, filmsNamed, isSynd } from "./state.js?v=b1373db";
import { latestLi, rowHTML, tvSeries } from "./feed.js?v=b1373db";
import { key } from "./tvcore.js?v=b1373db";
import { wlNames } from "./watchlist.js?v=b1373db";
import { filmIdentityKey, quotedFilmCandidates, findSameFilm, mergeFilmRecords, aggregateAwardTotals, nominationKeys, nomineeFilm, assessBoxOffice, isFilmArticle, pressCandidateEligible, pressTrendEligible, trendYears, outInYears } from "./trendingfilmcore.js?v=b1373db";
import { toUSD } from "./money.js?v=b1373db";
import { scriptChipHTML } from "./screenplays.js?v=b1373db";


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
// Films or television is the switch at the top of the page, as on every tab; among the films, all or the independents
var TIERS=[["film","All"],["indie","Independent"]];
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
// The announced start (data/event-times.json) of an event, or null
function startAt(e){var tm=(D.times||{})[e.id+"-"+e.year];return tm&&ts(tm.at)?{at:new Date(ts(tm.at)),local:tm.local||""}:null}
// The day an event starts for the reader: with an announced time, the day in GMT+7 (a US evening is the next morning)
function firstDay(e){var t=startAt(e);return t?dayOf(new Date(t.at.getTime()+7*3600000).toISOString()):dayOf(e.start)}
function upWhen(e){
  if(e.dates==="postponed"||e.dates==="tba")return e.tier==="awards"?"Date to be announced":"Dates to be announced";
  var t=startAt(e),s=firstDay(e),en=t?s:dayOf(e.end)||s;if(!s)return"";
  if(e.status==="now"||dayStart(s)<=dayStart(new Date()))return sameDay(s,en)?"Today":"On now · until "+dm(en);
  var d=Math.round((dayStart(s)-dayStart(new Date()))/864e5);
  return d===1?(e.tier==="awards"?"Tomorrow":"Starts tomorrow"):"In "+d+" days";
}
function gcalUrl(e){
  var s=dayOf(e.start),en=dayOf(e.end)||s;if(!s)return"";
  var f=function(d){return d.getFullYear()+String(d.getMonth()+1).padStart(2,"0")+String(d.getDate()).padStart(2,"0")};
  var after=new Date(en.getTime());after.setDate(after.getDate()+1);
  // With an announced time: that hour, three hours long; otherwise the whole day or days
  var t=startAt(e),z=function(d){return d.toISOString().replace(/[-:]|\.\d+/g,"")};
  return"https://calendar.google.com/calendar/render?"+new URLSearchParams({action:"TEMPLATE",text:e.name+" "+e.year,dates:t?z(t.at)+"/"+z(new Date(t.at.getTime()+3*3600000)):f(s)+"/"+f(after),details:"Dates: "+fRange(e)+(e.site?"\n"+e.site:""),location:e.country||""}).toString();
}
// GMT+7 (Asia/Ho_Chi_Minh, no daylight time) for announced ceremony times
var GMT7_D=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ho_Chi_Minh",day:"numeric",month:"short",year:"numeric"}),GMT7_T=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ho_Chi_Minh",hour:"2-digit",minute:"2-digit",hour12:false});
function gmt7Date(d){return GMT7_D.format(d)}
function gmt7Time(d){return GMT7_T.format(d)}
var WD=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
function noYear(t){return t.replace(/ \d{4}$/,"")}
// The narrow column beside an event's name: its day, its hour in GMT+7 when announced, and how far away it is. The name
// of the event is the headline; the hour is picked out by color, not by size.
function whenHTML(e,left,year){
  // Some awards pages give the whole season, from the call for entries or the nominations: the ceremony is its last day
  if(e.tier==="awards"&&dayOf(e.start)&&dayOf(e.end)&&dayOf(e.end)-dayOf(e.start)>4*864e5)e=Object.assign({},e,{start:e.end});
  var t=startAt(e),s=firstDay(e),open=e.dates==="postponed"||e.dates==="tba"||!s,one=t||s&&(!dayOf(e.end)||sameDay(s,dayOf(e.end)));
  var d=open?"Date TBA":one?dmy(s):fRange(e);
  return'<div class="ewhen"><b class="ed">'+(e.dates==="expected"&&!open?'<span title="Expected: not announced yet">≈ </span>':"")+(one&&!open&&!year?WD[s.getDay()]+" ":"")+esc(year||open?d:noYear(d))+"</b>"
    +(t?'<span class="up-t" title="'+esc("As announced: "+t.local)+'">'+esc(gmt7Time(t.at))+" GMT+7</span>":"")
    +(left&&!open?'<span class="ein">'+esc(left)+"</span>":"")+"</div>";
}
// An event still to come: one row in the one Upcoming list, with its nominees or line-up when they are public
function upRow(e){
  var lu=festList().filter(function(x){return x.id===e.id&&String(x.year)===String(e.year)&&((x.films||[]).length||(x.cats||[]).length)})[0],aw=e.tier==="awards";
  var links=[
    lu?'<a href="'+esc(festivalHref(lu))+'">'+(e.nominationStage==="shortlist"?"Shortlist":aw?"All nominees":"Line-up")+" ›</a>":"",
    e.dates==="confirmed"?'<a class="cal" href="'+esc(gcalUrl(e))+'" target="_blank" rel="noopener noreferrer">Add to calendar</a>':""
  ].filter(Boolean).join("");
  return'<li class="fcard up '+esc(e.status||"")+" "+esc(e.dates)+'">'+whenHTML(e,upWhen(e))+'<div class="fb"><h3>'+(lu?'<a href="'+esc(festivalHref(lu))+'">':"")+esc(e.name)+(lu?"</a>":"")+"</h3>"
    +'<div class="gn">'+esc([e.country,lu&&!aw?countOf(lu):""].filter(Boolean).join(" · "))+"</div>"+(lu&&prizeLines(lu)||prizeTags(e))+(e.note&&!lu?'<p class="up-n">'+esc(e.note)+"</p>":"")+(links?'<div class="ev-l">'+links+"</div>":"")+"</div></li>";
}
// Every event still to come in one list by date (24 Dec 2026: "In the running" and "Upcoming" were two lists of the
// same thing). An event under way is in Live now.
var MON=["January","February","March","April","May","June","July","August","September","October","November","December"];
function renderFestUp(){
  var LIVE=festList().filter(isLiveNow),U=upList().filter(tierOK).filter(function(e){return!LIVE.some(function(x){return x.id===e.id&&String(x.year)===String(e.year)})});
  var M=MON;
  var dated=U.filter(function(e){return e.dates!=="postponed"&&dayOf(e.start)}).sort(function(a,b){var x=startAt(a),y=startAt(b);return(x?x.at.getTime():ts(a.start))-(y?y.at.getTime():ts(b.start))}),tba=U.filter(function(e){return dated.indexOf(e)<0});
  var html="",last="",LIM=12,all=dated.concat(tba),shown=G.upAll?all:all.slice(0,LIM);
  shown.forEach(function(e){var s=firstDay(e),k=dated.indexOf(e)<0?"Dates to be announced":e.status==="now"?"Happening now":M[s.getMonth()]+" "+s.getFullYear();if(k!==last){html+='<li class="dayh">'+esc(k)+"</li>";last=k}html+=upRow(e)});
  G.nUp=all.length;
  $("festUp").innerHTML=D.fest?'<h2 class="vh">Upcoming</h2>'+(html?'<ol class="uplist">'+html+"</ol>"+(all.length>shown.length?'<button type="button" class="more-btn" id="festUpMore">Show all upcoming ('+all.length+")</button>":""):'<p class="empty">Nothing coming up.</p>'):D.fest===false?'<p class="empty">'+loadErrHTML("fest","span")+"</p>":'<p class="empty">Loading…</p>';
}
// Poster (thumbnail of the film article's main image on Wikipedia), optionally wrapped in a trailer link
function posterHTML(f,href){
  var u=safeUrl(f.img);
  var inner=u?'<img class="pst" src="'+esc(u)+'" alt="'+esc("Artwork for "+f.t)+'" loading="lazy" decoding="async" referrerpolicy="no-referrer">':'<span class="pst none" aria-hidden="true">'+esc(String(f.t||"").split(/\s+/).filter(function(w){return/^[\p{L}\p{N}]/u.test(w)}).slice(0,2).map(function(w){return w.charAt(0).toUpperCase()}).join(""))+"</span>";
  return href?'<a class="pst-lk" href="'+esc(href)+'" target="_blank" rel="noopener noreferrer" aria-label="Watch trailer for '+esc(f.t||"film")+'">'+inner+"</a>":inner;
}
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
  if(f&&f.tvs){
    // Require an exact series ID and a source for technical data. Never assign a series kit to a season.
    var id=f.tvs.im, series=id&&filmMetadataFor({im:id});
    if(!id||!series||series.im!==id)return f;
    var imdbSpecs=series.kitUrl==="https://www.imdb.com/title/"+id+"/technical/";
    var result=Object.assign({},f),labels=[];
    ["camera","lens","negative","aspectRatio"].forEach(function(k){
      var field=series.gearFields&&series.gearFields[k];
      if(!imdbSpecs&&!(field&&field.seriesId===id&&field.url))return;
      if(f[k]&&f[k].length||!Array.isArray(series[k])||!series[k].length)return;
      if((k==="camera"||k==="lens")&&f.kit&&f.kit.length)return;
      result[k]=series[k];
      labels.push(k);
    });
    result.seriesFields=labels;
    return result;
  }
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
  ["companies","dir","dop","g","kit","kitW","kitP","camera","lens","negative","aspectRatio","rels","streaming"].forEach(function(k){if((!Array.isArray(out[k])||!out[k].length)&&fallback&&fallback[k])out[k]=fallback[k];if((!Array.isArray(out[k])||!out[k].length)&&shared&&shared[k])out[k]=shared[k]});
  ["img","qid","page","ir","iv","rt","rtid","bud","gro","ar","rel","relCountry","firstRel","th","pvod","svod","on","bd","wts","yt","im"].forEach(function(k){if(!out[k]&&fallback&&fallback[k])out[k]=fallback[k];if(!out[k]&&shared&&shared[k])out[k]=shared[k]});
  // Announcement records historically use "imdb"; the shared filmInfo schema uses "im".
  if(!out.im&&out.imdb)out.im=out.imdb;
  return out;
}
// A budget or box office row in US dollars; a converted amount shows the original on hover
function usdRow(label,v,y){var m=toUSD(v,y);return"<span"+(m&&m.from?' title="'+esc("Converted from "+m.from)+'"':"")+"><em>"+label+"</em> "+(m?esc(m.t):TBA)+"</span>"}
// Camera, lenses and negative of a film: [[label, list, shown when empty]]
function kitRows(fi){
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
  return[["Camera",kc,!kb.length],["Lenses",kl,!kb.length],["Camera &amp; lenses",kb,false],["Negative",kn,false]].filter(function(z){return z[1].length||z[2]});
}
// Trailer URL on YouTube when Wikidata names it, else a YouTube search for the film's official trailer
function trailerUrl(f,t,year){
  var obj=typeof f==="string"?{wp:f,t:t,year:year}:(f||{});
  var fi=filmInfoFor(obj);
  var title=String(t||obj.t||fi.t||"").trim();
  var ry=(/\b(?:19|20)\d{2}\b/.exec([year||"",fi.y||fi.releaseYear||"",fi.page||"",(fi.rels||[]).map(function(r){return r&&r.d||""}).sort().join(" ")].join(" "))||[])[0]||"";
  if(fi.yt)return"https://www.youtube.com/watch?v="+fi.yt;
  if(fi.tvs&&fi.sn)title+=" season "+fi.sn;
  var q=(title+(ry?" "+ry:"")+" official trailer").trim();
  return"https://www.youtube.com/results?search_query="+encodeURIComponent(q);
}
function filmTitleLink(f,t,year){
  var title=String(t||(f&&f.t)||"").trim();
  if(!title)return"";
  var u=trailerUrl(f,title,year);
  return'<a class="film-tr" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" title="Watch trailer on YouTube">'+esc(title)+"</a>";
}
function earliestReleaseOf(fi){
  var cands=[];
  var add=function(d,c){var s=String(d||"").slice(0,10);if(/^\d{4}-\d{2}-\d{2}$/.test(s))cands.push({d:s,c:String(c||"").trim()})};
  (fi.rels||[]).forEach(function(r){if(r&&r.d)add(r.d,r.c)});
  if(fi.rel)add(fi.rel,fi.relCountry||((fi.rels||[]).filter(function(r){return r&&r.d===fi.rel})[0]||{}).c||"");
  if(fi.firstRel)add(fi.firstRel,"");
  if(fi.th&&!(+fi.y>+String(fi.th).slice(0,4)))add(fi.th,""); // a cinema date before the film's own year is a mistake (Michael, 2025 for 2026)
  if(!cands.length)return null;
  cands.sort(function(a,b){return a.d<b.d?-1:a.d>b.d?1:(b.c?1:0)-(a.c?1:0)});
  return cands[0];
}
function streamingListOf(fi){
  var raw=[].concat(Array.isArray(fi.streaming)?fi.streaming:[],fi.jw&&Array.isArray(fi.jw.links)?fi.jw.links:[],fi.jw&&Array.isArray(fi.jw.providers)?fi.jw.providers:[],fi.on?String(fi.on).split(/,\s*/):[]);
  var by={},order=[];
  raw.forEach(function(item){
    var n=typeof item==="object"&&item?String(item.n||item.name||"").trim():String(item||"").trim();
    var u=typeof item==="object"&&item?safeUrl(item.u||item.url||""):"";
    var k=n.toLowerCase();
    if(!n||/dvd|blu-?ray|barnes|gruv/i.test(n))return; // sellers of discs are not a place to stream
    if(!by[k]){by[k]={n:n,u:u};order.push(k)}
    else if(u&&!by[k].u){by[k].u=u}
  });
  return order.map(function(k){return by[k]});
}
// Disc labels, distributors and streaming platforms are not production credits.
function studioRow(f,compact,ready){
  var fi=ready?f:filmInfoFor(f),source=fi.tvs||fi,seen=new Set(),names=[];
  [source.companies,source.production_companies,source.studios].forEach(function(L){
    if(!Array.isArray(L))return;
    L.forEach(function(c){
      var name=String(typeof c==="string"?c:c&&c.name||"").trim().replace(/\s+/g," "),k=name.toLowerCase();
      if(!name||/^(?:tba|unknown|n\/a|-)$/i.test(name)||seen.has(k))return;
      seen.add(k);names.push(name);
    });
  });
  if(compact&&!names.length)return "";
  return '<span class="fx studios"><em>Studios</em> '+(names.length?esc(names.join(" · ")):TBA)+'</span>';
}
function filmFacts(f,t,year,tv,opt){
  // Festival cards still call this with the legacy (wp, title, year, tv) arguments;
  // Trending Films & Releases pass the complete record so identity-based metadata fallback is available.
  if(typeof f==="string")f={wp:f,t:t,year:year};
  t=t||f.t||"";year=year||f.y||f.year||f.releaseYear||"";
  if(tv&&!f.tvs)f=tvRecord(t)||f;
  var fi=filmInfoFor(f),n=[];
  var isTv=Boolean(tv||fi.media==="tv");
  n.push(fi.ir?'<span class="fx-r" title="IMDb user rating'+(fi.iv?", "+(+fi.iv).toLocaleString("en-GB")+" votes":"")+'"><b>IMDb</b> '+esc(String((+fi.ir).toFixed(1)))+"</span>":'<span class="fx-r"><b>IMDb</b> '+TBA+"</span>");
  n.push(fi.rt?'<span class="fx-r" title="Rotten Tomatoes Tomatometer"><b>RT</b> '+esc(String(fi.rt).replace(/%?$/,"%"))+"</span>":'<span class="fx-r"><b>RT</b> '+TBA+"</span>");
  // Budget and box office: a cinema release's figures (not shown for television), always in US dollars
  var fy=+fi.y||+fi.releaseYear||+String(fi.rel||fi.th||((fi.rels||[])[0]||{}).d||year||"").slice(0,4)||0;
  var fmtCompact=function(v){var num=Number(v)||0;if(num<=0)return"";if(num>=1e6)return(num/1e6).toFixed(1).replace(/\.0$/,"")+"M";if(num>=1e3)return(num/1e3).toFixed(1).replace(/\.0$/,"")+"K";return String(Math.round(num))};
  if(!isTv){n.push(usdRow("Budget",fi.bud,fy));n.push(usdRow("Box office",fi.gro,fy))}
  else{
    n.push("<span><em>Budget</em> "+(fi.budTv?esc(fi.budTv):TBA)+"</span>");
    var tvs=fi.tvs||{};
    var plays=Number(fi.totalPlays||tvs.totalPlays||0),watchers=Number(fi.watchers||tvs.watchers||0),antic=Number(fi.anticipatedCount||tvs.anticipatedCount||0);
    var isUpcoming=Boolean(fi.upcoming||(antic>0&&!plays));
    if(isUpcoming){
      var aTxt=antic>0?fmtCompact(antic)+" anticipated":(fi.iv>0?fmtCompact(fi.iv)+" IMDb votes":"");
      n.push('<span title="Trakt watchlist anticipation"><em>Anticipated</em> '+(aTxt?esc(aTxt):TBA)+"</span>");
    }else{
      var pTxt=plays>0?fmtCompact(plays)+" plays":(fi.iv>0?fmtCompact(fi.iv)+" IMDb votes":"");
      var wTip=watchers>0?' title="'+esc(fmtCompact(watchers)+" unique viewers (Trakt)")+'"':"";
      n.push("<span"+wTip+"><em>Total Plays</em> "+(pTxt?esc(pTxt):TBA)+"</span>");
    }
  }
  var aspectRatios=Array.isArray(fi.aspectRatio)?fi.aspectRatio.filter(Boolean):(fi.ar?[fi.ar]:[]);
  n.push("<span><em>Aspect ratio"+(fi.seriesFields&&fi.seriesFields.includes("aspectRatio")?" (series)":"")+"</em> "+(aspectRatios.length?esc(aspectRatios.join(" · ")):TBA)+"</span>");
  var rd=function(d){var dt=Date.parse(d+"T12:00:00");return isNaN(dt)?esc(d):esc(dmy(new Date(dt)))};
  var rl=[];
  // Earliest global release date (across all countries, not US-only)
  if(isTv&&fi.tvs)rl=fi.air.map(function(a){return"<span><em>"+a[0]+"</em> "+(a[2]?esc(a[1]):a[1]?rd(a[1]):TBA)+"</span>"});
  else{
  var earliest=earliestReleaseOf(fi);
  rl.push("<span><em>Release</em> "+(earliest?rd(earliest.d)+(earliest.c?" · "+esc(earliest.c):""):TBA)+"</span>");
  var vodD=[fi.pvod,fi.svod,fi.vod&&fi.vod.date].filter(Boolean).sort()[0]||"";
  rl.push("<span><em>VOD</em> "+(vodD?rd(vodD):TBA)+"</span>");
  if(!isTv){
    var bdD=(fi.bd&&fi.bd.d)||(fi.disc&&fi.disc.date)||"";
    rl.push("<span><em>Blu-ray</em> "+(bdD?rd(bdD):TBA)+"</span>");
  }
  }
  var rels='<div class="fx rel">'+rl.join("")+"</div>";
  var streams=streamingListOf(fi);
  var streamRow=streams.length
    ?'<div class="fx stream"><em>Streaming</em> '+streams.map(function(s){
        return s.u?'<a class="fx-st" href="'+esc(s.u)+'" target="_blank" rel="noopener noreferrer">'+esc(s.n)+" ↗</a>":'<span class="fx-stn">'+esc(s.n)+"</span>";
      }).join("")+"</div>"
    :"";
  var KR=kitRows(fi);
  if(fi.seriesFields&&fi.seriesFields.length){
    KR.forEach(function(row){
      var key={"Camera":"camera","Lenses":"lens","Negative":"negative"}[row[0]];
      if(fi.seriesFields.includes(key))row[0]+=" (series)";
    });
  }
  var krows=KR.map(function(z){return'<div class="fx kit"><em>'+z[0]+"</em> "+(z[1].length?esc(z[1].join(" · ")):TBA)+"</div>"}).join("");
  if(Array.isArray(fi.gearNotes)&&fi.gearNotes.length)krows+='<div class="fx kit"><em>Equipment notes</em> '+esc(fi.gearNotes.join(" · "))+"</div>";
  return studioRow(fi,false,true)+'<div class="fx">'+n.join("")+"</div>"+krows+(opt&&opt.bare?"":rels)+streamRow;
}
// A nominee given by title only, with the identity (and so the poster and facts) of the film it can be shown to be
function identified(x,e,credits){
  var r=e.media==="TV"?null:nomineeFilm(x,e.year,credits,filmsNamed(x&&x.t),norm);
  if(!r)return x;
  return Object.assign({},x,{im:r.im||"",qid:r.qid||"",page:r.page||"",wp:r.page||r.wp||"",img:x.img||r.img||"",dir:x.dir&&x.dir.length?x.dir:r.dir||[]});
}
function genreHTML(f){return(f.g||[]).length?'<div class="gn">'+esc(f.g.join(" · "))+"</div>":""}
// Every person on a link of their own, however the credit was written ("A, B and C")
function dopLinks(list){var ws=new Set(wlNames().map(function(w){return slug(w.name)}));return people(list).map(function(n){var k=slug(n);return'<a class="dp'+(ws.has(k)?" wl":"")+'" href="#dop-'+k+'"'+(ws.has(k)?' title="Tracked DoP"':"")+">"+esc(n)+"</a>"}).join(", ")}
function people(list){var out=[];(list||[]).forEach(function(n){var L=splitPeople(n);(L.length?L:[n]).forEach(function(p){if(p&&out.indexOf(p)<0)out.push(p)})});return out}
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
// An awards ceremony (it honours the films of a year), not a festival (it shows its own)
function isCeremony(e){return e.tier==="awards"||(e.kind==="Cinematography"&&e.id!=="camerimage")}
function cineCats(e){
  var C=festCats(e).filter(function(c){return c.cine});
  if(!C.length&&(e.cine||[]).length){var by={};e.cine.forEach(function(c){(by[c.a]=by[c.a]||{a:c.a,cine:true,stage:c.stage,n:[]}).n.push({t:c.film||"",who:c.who||"",w:c.winner?1:0})});C=Object.keys(by).map(function(k){return by[k]})}
  return C.slice().sort(function(a,b){return frogRank(a.a)-frogRank(b.a)});
}
// What an event has in the running: "6 nominees for Best Picture", "22 films in competition"
function countOf(e){
  var n=(e.films||[]).length,aw=e.tier==="awards";
  return n?plural(n,aw?"nominee":"film",aw?"nominees":"films")+(aw?" for "+((e.sections||[])[0]||e.prize||"best film"):e.prize?" in competition":" in the line-up"):"";
}
// The two prizes an event is read for: its top prize and its cinematography prize, with the winner or the number of nominees
// The two prizes the Gazette follows: Best Picture (or the festival's top prize) first, then Best Cinematography (the
// owner, 25 Dec 2026). Each has its own sign and tint: a film frame in champagne, an aperture in sea green; a film is
// set in the headline face, a cinematographer in the text face.
var PZ_ICON={"bz-pic":'<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7.5 4.5v15M16.5 4.5v15M3 9.5h4.5M3 14.5h4.5M16.5 9.5H21M16.5 14.5H21"/>',"bz-dp":'<circle cx="12" cy="12" r="9.2"/><path d="M14.2 8.2l5.2 9M9.8 8.2h10.4M7.6 12l5.2-9M9.8 15.8l-5.2-9M14.2 15.8H3.8M16.4 12l-5.2 9"/>'};
function pzRow(cls,label,html){return'<div class="bz '+cls+'"><svg class="bz-i" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+PZ_ICON[cls]+'</svg><div class="bz-b"><span class="bz-l">'+esc(label)+"</span> "+html+"</div></div>"}
function pzWon(main,sub){return'<span class="bz-w">'+main+"</span>"+(sub?'<span class="bz-s">'+sub+"</span>":"")}
// Films still in the running are counted here, not named (owner, 25 Dec 2026): the names are on the event's own page
function pzCount(c){var seen={},n=(c.n||[]).filter(function(x){var k=norm(x.t||"")+"|"+norm(x.who||"");if(seen[k])return false;seen[k]=1;return true}).length;return'<span class="bz-n">'+esc(c.stage==="shortlist"?n+" shortlisted":c.stage==="longlist"?n+" longlisted":plural(n,"nomination","nominations"))+"</span>"}
function bestFilmCat(e){return(e.cats||[]).filter(function(c){return/^(?:best (?:motion )?(?:picture|film|feature)(?! editing)|outstanding (?:motion )?picture|film of the year|grand prix)\b/i.test(c.a)&&!/foreign|international|non-english|animated|documentary|debut|first|short|comedy|musical|television/i.test(c.a)})[0]}
function prizeLines(e){
  var pic="",cam="",aw=e.tier==="awards",cc=cineCats(e)[0],cw=cc&&cc.n.filter(function(x){return x.w})[0];
  var tw=topWinner(e),w=tw&&tw.f,bc=bestFilmCat(e),bw=bc&&bc.n.filter(function(x){return x.w})[0];
  if(w||bw)pic=pzRow("bz-pic",aw?(bc&&bc.a||e.prize||"Best Picture"):tw?tw.w:bc.a,pzWon("<i>"+esc((w||bw).t)+"</i>",w?esc((w.dir||[]).join(", ")):""));
  else if(bc&&bc.n.length)pic=pzRow("bz-pic",bc.a,pzCount(bc));
  else if(aw&&(e.films||[]).length&&/picture|film/i.test(e.prize||(e.sections||[])[0]||""))pic=pzRow("bz-pic",e.prize||e.sections[0],pzCount({n:e.films,stage:e.nominationStage}));
  if(cc)cam=pzRow("bz-dp",/cinematograph|camera|photograph|frog/i.test(cc.a)&&cc.a.length<34?cc.a:"Best Cinematography",cw?pzWon(esc(cineWho(cw)),cw.t&&cw.t!==cineWho(cw)?"<i>"+esc(cw.t)+"</i>":""):pzCount(cc));
  // Camerimage, ASC…: the top prize is the cinematography prize, said once
  var own=cam&&(e.focus||e.kind==="Cinematography");if(own)pic="";
  if(pic||cam)return'<div class="bzs">'+pic+cam+"</div>"+(!pic&&!own&&e._st==="past"&&!aw?'<div class="cr"><span class="na">Top prize not announced yet</span></div>':"");
  return e._st==="past"?'<div class="cr"><span class="na">Prizes not announced yet</span></div>':"";
}
// An event without its nominees yet: which of the two prizes it gives, from its earlier editions
function prizeTags(e){
  var P=festList().filter(function(x){return x.id===e.id}),c=P.some(function(x){return cineCats(x).length}),b=P.some(function(x){return bestFilmCat(x)||x.prize&&/film|picture|palme|lion|bear|leopard|grand/i.test(x.prize)});
  return c||b?'<div class="bzs">'+(b?pzRow("bz-pic",e.tier==="awards"?"Best Picture":(P.filter(function(x){return x.prize})[0]||{}).prize||"Best Film",""):"")+(c?pzRow("bz-dp","Best Cinematography",""):"")+"</div>":"";
}
// An event that is under way or over: its name and prizes, with its dates beside them
function festCard(e,left){
  var href=esc(festivalHref(e));
  return'<li class="fcard" data-st="'+esc(e._st||"")+'">'+whenHTML(e,left,true)+'<div class="fb"><h3><a href="'+href+'">'+esc(e.name)+"</a></h3>"
    +'<div class="gn">'+esc([e.country,e.tier==="awards"?"":countOf(e)].filter(Boolean).join(" · "))+"</div>"+prizeLines(e)
    +'<div class="ev-l"><a href="'+href+'">'+(e.tier==="awards"?"All nominees":"Line-up &amp; prizes")+" ›</a></div></div></li>";
}
// Under way, or its results are being announced (data/live.json)
function isLiveNow(e){var ev=liveFor(e);return e._st==="now"||!!(ev&&ev.state==="live")}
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
      var row=function(c){return'<div class="'+(c.winner?"pw":"nom")+'">'+(c.winner?"★ ":"")+'<span class="who">'+esc(c.who||"Not listed")+"</span>"+(c.film?" · <i>"+esc(c.film)+"</i>":"")+"</div>"};
      // The winner by name; the others are counted, and open on demand
      var W=L.filter(function(c){return c.winner}),N=L.filter(function(c){return!c.winner});
      return'<div class="pzc"><span class="pz">'+esc(stageLabel+a)+"</span>"+W.map(row).join("")+(N.length?'<details class="pz-n"><summary>'+esc(stage==="shortlist"?N.length+" shortlisted":stage==="longlist"?N.length+" longlisted":plural(N.length,W.length?"other nomination":"nomination",W.length?"other nominations":"nominations"))+"</summary>"+N.map(row).join("")+"</details>":"")+"</div>";
    }).join("");
    out.push({t:ts(e.end||e.start),h:'<li class="pzg"><a class="pze" href="'+esc(festivalHref(e))+'">'+esc(fShort(e))+"</a>"+body+"</li>"});
  });
  return out.sort(function(a,b){return b.t-a.t}).map(function(x){return x.h}).join("");
}
function renderFestivals(){
  var tvp=ui.r.p==="tv";G.festTier=tvp?"tv":G.festTier==="tv"?"film":G.festTier;
  $("festMedia").innerHTML=mediaSwitch("festivals",tvp);
  renderLiveList();
  var L=festList();
  $("festSub").textContent=D.fest?plural(L.length,"festival","festivals")+(D.fest.updatedAt?" · updated "+ago(ts(D.fest.updatedAt)):""):(loaded?"":"Loading…");
  var allF={},byId={};cineIds={};L.concat(upList()).forEach(function(e){allF[e.id]=e.tier||"";byId[e.id]=byId[e.id]||e;if(isCineFest(e))cineIds[e.id]=1;if(e.media)byId[e.id].media=e.media});
  var ids=Object.keys(allF);
  var nAw=ids.filter(function(id){return allF[id]==="awards"}).length;
  $("festSub").textContent=D.fest?"":(loaded?"":"Loading…");
  $("festTier").innerHTML=TIERS.map(function(c){var n=ids.filter(function(id){var x=byId[id];return c[0]==="indie"?!!x.indie:x.media!=="TV"}).length;return'<button type="button" class="chip" data-ft="'+c[0]+'" aria-pressed="'+(G.festTier===c[0])+'">'+esc(c[1])+'<span class="n">'+n+"</span></button>"}).join("");
  renderFestUp();
  renderAwardsNews();
  L=L.filter(tierOK);
  // Live now: festivals under way and ceremonies whose results are being announced (data/live.json); they leave the
  // line-ups while live and come back there, by date, once ended
  // Line-ups: only editions that have taken place, most recent first (upcoming ones are listed in Upcoming, with a
  // "Line-up" link once announced; ones under way are in Live now)
  var NOW=L.filter(isLiveNow);L=L.filter(function(e){return!isLiveNow(e)&&e._st==="past"});
  $("festNowBox").hidden=!NOW.length;$("festNow").innerHTML=NOW.map(function(e){return festCard(e,e._st==="now"?(sameDay(dayOf(e.start),dayOf(e.end)||dayOf(e.start))?"Today":"On now"):"Live")}).join("");
  var mo="",RES=G.resAll?L:L.slice(0,12);
  $("festGrid").innerHTML=L.length?RES.map(function(e){var d=dayOf(e.end||e.start),k=d?MON[d.getMonth()]+" "+d.getFullYear():"",hd=k&&k!==mo?'<li class="dayh">'+k+"</li>":"";mo=k||mo;return hd+festCard(e)}).join("")+(L.length>RES.length?'<li><button type="button" class="more-btn" id="festResMore">Show all results ('+L.length+")</button></li>":""):'<p class="empty">'+(D.fest===false?loadErrHTML("fest","span"):loaded?"No festival line-ups yet. They appear after the next gather run.":"Loading…")+"</p>";
  $("prizeAll").innerHTML=prizeGroups()||'<li class="mute">No camera prizes in this section.</li>';
  // One view at a time, like Releases (25 Dec 2026): on a phone the results were a long way under Upcoming
  if(ui.awScroll)G.festView="news";
  var V=[["up","Upcoming",G.nUp||0,"fvUp"],["res","Results",L.length,"fvRes"],["pz","Camera Prizes",0,"fvPz"],["news","News",0,"fvNews"]],fv=V.some(function(v){return v[0]===G.festView})?G.festView:"up";
  $("festViews").innerHTML=V.map(function(v){return'<button type="button" data-fv="'+v[0]+'" aria-pressed="'+(v[0]===fv)+'">'+v[1]+(v[2]?' <span class="n">'+v[2]+"</span>":"")+"</button>"}).join("");
  V.forEach(function(v){$(v[3]).hidden=v[0]!==fv});
  $("festTier").hidden=fv==="news"||tvp;
  var fn=festNews(12);
  $("festNews").innerHTML=fn.length?fn.map(latestLi).join(""):'<li class="mute">'+(loaded?"No festival news in the stories loaded.":"Loading…")+"</li>";
}
// Cinematography stories labelled Awards (ASC, BSC, Oscars, BAFTA, Camerimage prizes…): their way in since the
// separate Awards page was folded into Festivals & Awards (#awards opens the page here)

function renderAwardsNews(){
  var A=feedAll().filter(function(x){return inCat(x,"awards")}),n=G.awAll?A.length:6;
  $("festAwards").innerHTML='<h2 class="dayh">Awards news</h2>'+(A.length?A.slice(0,n).map(function(x){return rowHTML(x,false,true)}).join("")+(A.length>n?'<button type="button" class="more-btn" id="awMore">Show all '+A.length+" awards stories</button>":""):'<p class="empty">'+(loaded?"No awards stories in the days loaded.":"Loading…")+"</p>");
  if(ui.awScroll&&loaded&&D.fest)setTimeout(function(){ui.awScroll=false},0);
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
  var n=Object.keys(ev.winners||{}).length;
  var head=ev.state==="live"?'<span class="live-dot" aria-hidden="true"></span><b>LIVE</b>':"<b>Coming up</b>";
  var what=ev.state==="live"?(ev.note==="nominees not known yet"?"Waiting for nominees":plural(n,"category","categories")+" confirmed"):"Live results from "+esc(dmy(new Date(ev.start+"T12:00:00")))+(ev.startsAt?" · "+esc(hmLocal(ev.startsAt)):"");
  if(ev.note==="source unavailable")what+=" · Official source unavailable, retrying";
  var link=withName&&festList().some(function(e){return e.id===ev.id&&+e.year===+ev.year});
  var name=esc(ev.name)+" "+esc(ev.year);
  var lines=[];
  function line(a,w,status){
    var source=w.src?esc(w.src):"";
    if(w.url&&/^https:\/\//i.test(w.url))source='<a target="_blank" rel="noopener noreferrer" href="'+esc(w.url)+'">'+source+'</a>';
    lines.push('<li><b>'+esc(a)+'</b> · '+esc([w.t,w.who].filter(Boolean).join(" — "))+' <small>'+status+(w.at?" · "+esc(hmLocal(w.at)):"")+(source?" · "+source:"")+'</small></li>');
  }
  (ev.conflicts||[]).forEach(function(a){lines.push("<li>"+esc(a)+" · Conflicting reports</li>")});
  Object.keys(ev.reported||{}).forEach(function(a){line(a,ev.reported[a],"Reported · awaiting confirmation")});
  Object.entries(ev.winners||{}).sort(function(a,b){return Date.parse(b[1].at)-Date.parse(a[1].at)}).forEach(function(pair){line(pair[0],pair[1],"Confirmed")});
  var results=lines.length?'<ol class="live-results">'+lines.slice(0,withName?3:lines.length).join("")+'</ol>':"";
  if(withName&&lines.length>3)results+='<details><summary>All results ('+lines.length+')</summary><ol class="live-results">'+lines.slice(3).join("")+'</ol></details>';
  return '<div class="livebar'+(ev.state==="live"?" on":"")+'" role="status">'+head+(withName?" "+(link?'<a href="#festival-'+esc(ev.id)+'-'+esc(ev.year)+'">'+name+'</a>':name):"")+' <span>'+what+"</span></div>"+results;
}
function renderLiveList(){
  var L=(D.live&&D.live.events||[]).slice().sort(function(a,b){return(a.state==="live"?0:1)-(b.state==="live"?0:1)||a.start.localeCompare(b.start)});
  $("festLive").innerHTML=L.map(function(ev){return liveBanner(ev,true)}).join("");
}
function renderFestival(id){
  var m=/^(.*)-(\d{4})$/.exec(id),wantedId=m?m[1]:id,wantedYear=m?+m[2]:0;
  var e=festList().filter(function(x){return x.id===wantedId&&(!wantedYear||+x.year===wantedYear)})[0],box=$("festBox");
  if(!e){box.innerHTML='<p class="empty">'+(D.fest===null?"Loading…":"This festival is not in the line-ups.")+'</p><p><a href="#festivals">← Awards &amp; Festivals</a></p>';return}
  if(e.announcementOnly){
    var announcementLive=liveFor(e);
    var stage=e.nominationStage==="shortlist"?"Shortlist":e.nominationStage==="longlist"?"Longlist":e.nominationStage==="winners"?"Winners":"Nominees";
    var rows=(e.cats||[]).map(function(c){
      var kind=c.stage==="shortlist"?"Shortlist":c.stage==="longlist"?"Longlist":c.stage==="winners"?"Winners":"Nominees";
      var items=(c.n||[]).map(function(n){
        n=identified(n,e,c.cine?n.who:"");
        var cr=[n.dir&&n.dir.length?'<span><em>Director</em>'+esc(n.dir.join(", "))+'</span>':'',n.who&&n.t?'<span><em>'+(c.cine?'Cinematographer':'Credit')+'</em>'+(c.cine?dopLinks([n.who]):esc(n.who))+'</span>':''];
        var trN=n.t?trailerUrl(n,n.t,e.year):"";
        return '<li class="film">'+posterHTML(n,trN)+'<div class="fb"><h3>'+(n.t?filmTitleLink(n,n.t,e.year):esc(n.who||"Title TBA"))+(c.stage==="winners"?' <span class="mute">'+(n.w?"· Winner":"")+'</span>':"")+'</h3><div class="cr">'+cr.join("")+'</div>'+(n.t?filmFacts(n,n.t,e.year,e.media==="TV"):"")+'</div></li>';
      }).join("");
      return '<h2 class="fsec'+(c.cine?' cine':'')+'">'+esc(kind+" · "+c.a)+' <span>· '+esc(plural((c.n||[]).length,"entry","entries"))+'</span></h2><ul class="films">'+items+'</ul>';
    }).join("");
    box.innerHTML=liveBanner(announcementLive)+'<div class="fhead"><nav class="crumb" aria-label="Breadcrumb"><a href="#home">Home</a> › <a href="#festivals">Awards &amp; Festivals</a></nav><h1>'+esc(e.edition||fShort(e))+'</h1><div class="meta"><span>'+esc(stage+" announced")+'</span><span>'+esc(fRange(e))+'</span>'+(e.country?'<span>'+esc(e.country)+'</span>':"")+'</div></div><div style="max-width:900px"><p class="na">'+esc(stage+" published "+(e.nominationAnnouncedAt||"")+(e.nominationStage==="winners"?".":". This is a pre-event announcement, not a result."))+'</p>'+rows+'</div>';
    return;
  }
  var grid=e.sections&&e.sections.length===1&&e.prize===e.sections[0]&&(e.films||[]).every(function(f){return(f.nom||[]).indexOf(e.prize)>-1});
  var secs=e.sections||[],films=e.films||[];
  var tw0=topWinner(e),topF=tw0&&prizeRank(e,tw0.w)>0?tw0.f:null;
  // Live winners (official site, or a trade paper's winners list) mark nominees as soon as they are announced
  var ev=liveFor(e),LW=ev&&ev.winners||{};
  function liveWin(catName,t,who){var w=LW[catName];return w&&norm(w.t)===norm(t)&&(!w.who||norm(w.who)===norm(who||""))?w:null}
  function liveTag(w){return'<span class="wtag" title="Announced · '+esc(w.by==="official"?"official site":"reported by "+w.src)+(w.at?" · "+esc(hmLocal(w.at)):"")+'">Winner · live</span>'}
  if(!topF){var mw=LW[e.prize]||LW[secs[0]];if(mw)topF=films.filter(function(f){return norm(f.t)===norm(mw.t)})[0]||null}
  function filmLi(f){
    var won=f.won||[],noms=(f.nom||[]).filter(function(n){return won.indexOf(n)<0&&n!==e.prize});
    var src=f;if(e.media==="TV")f=asSeries(f);
    var trF=trailerUrl(f,f.t,e.year);
    var title=filmTitleLink(f,f.t,e.year);
    var cr=["<span><em>Director</em>"+((f.dir||[]).length?esc(f.dir.join(", ")):TBA)+"</span>",'<span><em>Cinematographer</em>'+((f.dop||[]).length?dopLinks(f.dop):TBA)+"</span>",f.c?"<span><em>Country</em>"+esc(f.c)+"</span>":"",f.info?'<span class="na">'+esc(f.info)+"</span>":"",f.note?'<span class="na">'+esc(f.note.charAt(0).toUpperCase()+f.note.slice(1))+"</span>":""].join("");
    var aw=won.map(function(w){return"<b>★ "+esc(w)+"</b>"}).join("")+(noms.length?"<span>Nominated: "+esc(noms.join(", "))+"</span>":"");
    var top=topF===src;
    return'<li class="film'+(top?" won":"")+'">'+posterHTML(f,trF)+'<div class="fb"><h3>'+title+(f.o?'<span class="orig">'+esc(f.o)+"</span>":"")+(top?'<span class="wtag">Winner</span>':"")+"</h3>"+genreHTML(f)+'<div class="cr">'+cr+"</div>"+filmFacts(f,f.t,e.year,e.media==="TV")+(aw?'<div class="aw">'+aw+"</div>":"")+"</div></li>";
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
  function nomLi(c,x){
    var cine=!!c.cine,who=cine?cineWho(x):x.who,lw=!x.w&&liveWin(c.a,x.t,x.who);
    if(lw)x=Object.assign({},x,{w:1,live:lw});
    if(!x.t)return'<li class="film'+(x.w?" won":"")+'"><span class="pst none" aria-hidden="true"></span><div class="fb"><h3>'+esc(x.who||"")+(x.w?'<span class="wtag">Winner</span>':"")+"</h3></div></li>";
    var f=infoOf(identified(x,e,cine?who:""));
    var tv=e.media==="TV"||tvCatName(c.a);
    if(tv)f=asSeries(f);
    var trN2=trailerUrl(f,f.t,e.year);
    // The director always comes before the cinematographer (28 Dec 2026), also where the cinematographer is the nominee
    var named=who&&norm(who)!==norm(x.t);
    var cr=[named&&!cine?"<span><em>Nominee</em>"+esc(who)+"</span>":"","<span><em>Director</em>"+(f.dir.length?esc(f.dir.join(", ")):TBA)+"</span>",named&&cine?"<span><em>Cinematographer</em>"+dopLinks([who])+"</span>":"",!cine||!who||norm(who)===norm(x.t)?'<span><em>Cinematographer</em>'+(f.dop.length?dopLinks(f.dop):TBA)+"</span>":"",f.c?"<span><em>Country</em>"+esc(f.c)+"</span>":""].join("");
    return'<li class="film'+(x.w?" won":"")+'">'+posterHTML(f,trN2)+'<div class="fb"><h3>'+filmTitleLink(f,f.t,e.year)+(f.o?'<span class="orig">'+esc(f.o)+"</span>":"")+(x.live?liveTag(x.live):x.w?'<span class="wtag">Winner</span>':"")+scriptChipHTML(f.t,f.im||f.imdb||"")+"</h3>"+genreHTML(f)+'<div class="cr">'+cr+"</div>"+filmFacts(f,f.t,e.year,tv)+"</div></li>";
  }
  function catHTML(c){
    var isW=function(x){return x.w||!!liveWin(c.a,x.t,x.who)};
    var anyW=c.n.some(isW),winnerOnly=c.stage==="winner-only";
    var count=winnerOnly?"Winner":c.stage==="shortlist"?plural(c.n.length,"shortlisted title","shortlisted titles"):c.stage==="longlist"?plural(c.n.length,"longlisted title","longlisted titles"):plural(c.n.length,"nominee","nominees");
    var note=c.scope==="competition"?'<p class="pend">The jury selects this prize from the films in Competition; Cannes does not publish individual nominees for this award. The eligible films are listed in the Competition section above.</p>':winnerOnly?"":(anyW||e._st==="past"?"":'<p class="pend">Winner not announced yet.</p>');
    return'<h2 class="fsec'+(c.cine?" cine":"") +'">'+esc(c.a)+" <span>· "+esc(count)+'</span></h2><ul class="films">'+c.n.slice().sort(function(a,b){return(isW(b)?1:0)-(isW(a)?1:0)}).map(function(x){return nomLi(c,x)}).join("")+"</ul>"+note;
  }
  var mainKey=norm(main),CC=cineCats(e).filter(function(c){return norm(c.a)!==mainKey}),others=festCats(e).filter(function(c){return!c.cine&&norm(c.a)!==mainKey&&!(e.prize&&norm(c.a)===norm(e.prize))});
  // Best Picture before Best Cinematography, when it is not the section above already
  var BF=bestFilmCat(e);BF=others.filter(function(c){return BF&&norm(c.a)===norm(BF.a)});
  body+=BF.concat(CC,others.filter(function(c){return BF.indexOf(c)<0})).map(catHTML).join("");
  // 3. The shortlists the nominees were chosen from
  var SL=(e.shortlists||[]).slice().sort(function(a,b){return(b.cine?1:0)-(a.cine?1:0)});
  if(SL.length)body+='<h2 class="fsec">Shortlists <span>· before the nominations</span></h2>'+SL.map(function(c){var su=safeUrl(c.source||"");return'<details class="slist"><summary>'+esc(c.a)+' · '+esc(plural(c.n.length,c.stage==="longlist"?"longlisted title":"shortlisted title",c.stage==="longlist"?"longlisted titles":"shortlisted titles"))+(c.announcedAt?" · "+esc(c.announcedAt):"")+'</summary>'+(su?'<p class="pend"><a href="'+esc(su)+'" target="_blank" rel="noopener noreferrer">Official source ↗</a></p>':"")+'<ul class="films">'+c.n.map(function(x){return nomLi(c,x)}).join("")+"</ul></details>"}).join("");
  var stg=e.nominationStage==="shortlist"?"Shortlist":e.nominationStage==="longlist"?"Longlist":e.nominationStage==="winners"||e.nominationStage==="winner"?"Winners":e.nominationStage==="nominated"||e.nominationStage==="nominees"?"Nominees":"";
  var camN=e.cameraNominationCount||(CC[0]&&CC[0].n?CC[0].n.length:0);
  var stgBadge=stg?'<span class="stg">'+esc(stg+(camN&&(e.nominationStage==="shortlist"||e.nominationStage==="longlist")?" · "+plural(camN,"film","films"):""))+"</span>":"";
  var annDate=e.nominationAnnouncedAt?'<span>Announced '+esc(e.nominationAnnouncedAt)+"</span>":"";
  var offSrc=safeUrl(e.nominationSource||e.source||"");
  var offLink=offSrc?'<a href="'+esc(offSrc)+'" target="_blank" rel="noopener noreferrer">Official source ↗</a>':"";
  var nd=films.filter(function(f){return(f.dop||[]).length}).length;
  box.innerHTML=liveBanner(ev)+'<div class="fhead"><nav class="crumb" aria-label="Breadcrumb"><a href="#home">Home</a> › <a href="#festivals">Awards &amp; Festivals</a></nav><h1>'+esc(e.edition)+'</h1><div class="meta">'+fStatusHTML(e)+tierHTML(e)+stgBadge+annDate+"<span>"+esc(fRange(e))+"</span>"+(e.country?"<span>"+esc(e.country)+"</span>":"")+offLink+'</div></div><div style="max-width:900px"><div>'+body+'</div></div>';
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
// A nominated series with what data/tv.json knows of it; what the awards page gives comes first
function asSeries(f){
  var s=tvRecord(f.t);if(!s)return f;
  var o=Object.assign({},s,{t:f.t,o:f.o,c:f.c,nom:f.nom,won:f.won,sec:f.sec,info:f.info,note:f.note});
  ["dir","dop","g"].forEach(function(k){if((f[k]||[]).length)o[k]=f[k]});if(f.img)o.img=f.img;return o;
}
function festLinks(f){return'<span><em>'+(f.ev.length>1?"Awards &amp; festivals":"Festival")+"</em>"+f.ev.map(function(v){return'<a href="'+esc(festivalHref(v.e))+'">'+esc(fShort(v.e))+"</a>"}).join(" · ")+"</span>"}
/* ---------- trending films ----------
   The films of the festival and awards line-ups that the press is talking about now: headlines and snippets of the
   last 14 days that name the film (titles of one short word only when quoted), plus its run on the circuit
   (selections, nominations, wins over the past 13 months). Each film is shown like a line-up entry. */
var TF={sig:"",list:[]};
// norm() of the same few thousand titles is asked for again on every comparison: remembered for the page's life
var NM=new Map();
function normT(v){var k=String(v||""),n=NM.get(k);if(n===undefined){n=norm(k);NM.set(k,n)}return n}
function titleYear(f){return Number((/\((\d{4})\b[^)]*\)/.exec(String(f.page||f.wp||""))||[])[1])||0}
function filmsIndex(){
  var by={},all=[],since=Date.now()-400*864e5;
  var tvCat=/series|television|\btv\b|episode|miniseries|limited|factual|telefilm|programme|drama programme/i;
  // A shortlist (the Oscars' December lists) is not a nomination: the film stays linked to the event, with none counted
  festList().forEach(function(e){
    if(ts(e.end||e.start)<since)return;
    var evIsTv=e.media==="TV";
    function add(f,how,isTv){
      if(!f||!f.t||!isFilmArticle(f))return;
      var fi=filmInfoFor(f);
      var identity={t:f.t,o:f.o,wp:f.wp||"",qid:f.qid||fi.qid||"",page:f.page||fi.page||""};
      var k=filmIdentityKey(identity,normT),x=by[k];
      // The same film can have multiple Wikipedia titles across festival sources. Wikidata QID is the
      // stable identity; exact title fallback is only for records without resolved entity metadata.
      if(!x)x=findSameFilm(all,identity,normT);
      if(!x)x=by[k]={t:f.t,wp:f.wp||"",qid:identity.qid,page:identity.page,im:f.im||"",o:f.o||"",dir:[],dop:[],g:[],img:"",c:f.c||"",ev:[],year:+e.year,media:isTv?"tv":""},all.push(x);
      else {if(!x.wp&&f.wp)x.wp=f.wp;if(!x.im&&f.im)x.im=f.im;if(!x.qid&&identity.qid)x.qid=identity.qid;if(!x.page&&identity.page)x.page=identity.page;if(isTv&&!x.media)x.media="tv";}
      ["dir","dop","g"].forEach(function(n){if(!x[n].length&&(f[n]||[]).length)x[n]=f[n]});
      if(!x.img&&f.img)x.img=f.img;
      var ev=x.ev.filter(function(v){return v.e===e})[0];
      if(!ev){ev={e:e,won:[],nom:0,nomKeys:[],winKeys:[]};x.ev.push(ev)}
      if(how.won)how.won.forEach(function(w){if(ev.won.indexOf(w)<0)ev.won.push(w);var wk=norm(w);if(wk&&ev.winKeys.indexOf(wk)<0)ev.winKeys.push(wk)});
      (how.nomKeys||[]).forEach(function(nk){if(nk&&ev.nomKeys.indexOf(nk)<0)ev.nomKeys.push(nk)});
      ev.nom=nominationKeys(ev.nomKeys).length;
    }
    (e.films||[]).forEach(function(f){add(f,{won:f.won||[],nom:(f.nom||[]).length,nomKeys:/^(?:short|long)list$/.test(e.nominationStage||"")?[]:(f.nom||[]).map(function(n){return normT(n)})},evIsTv||f.media==="tv")});
    (e.cats||[]).forEach(function(c){var catIsTv=evIsTv||tvCat.test(c.a);(c.n||[]).forEach(function(n){if(!n.t)return;
      // An announcement gives a title and a name only: the film is found by its cinematographer or season, as on the event's
      // own page, or a film known from one list alone ("Werwulf", the Oscars' shortlist) would stand here without its facts
      var m=n.wp||n.qid||n.im?n:identified(n,evIsTv||catIsTv?{media:"TV"}:e,c.cine?n.who:""),fi=filmInfoFor(m);add({t:n.t,wp:m.wp,qid:m.qid,page:m.page,im:m.im,dir:fi.dir,dop:fi.dop,g:fi.g,img:fi.img},{won:n.w?[c.a]:[],nomKeys:c.stage==="longlist"||c.stage==="shortlist"?[]:[normT(c.a)+"|"+normT(n.who)]},catIsTv)})});
  });
  // The year of a ceremony is not the film's: "Obsession (2025 film)", nominated for 2027, was looked up as a film of 2027
  // and lost its facts (28 Dec 2026)
  return Object.keys(by).map(function(k){var x=by[k];x.year=titleYear(x)||x.year;var fi=filmInfoFor(x);if(!x.dir.length&&fi.dir)x.dir=fi.dir;if(!x.dop.length&&fi.dop)x.dop=fi.dop;if(!x.g.length&&fi.g)x.g=fi.g;if(!x.img&&fi.img)x.img=fi.img;return x});
}
// A series with a film's name ("Harry Potter", 28 Dec 2026) is told apart by its record: the index holds the season on
// air as television, and its IMDb id is the one of data/tv.json
function seriesRecord(m){return!!m&&(m.media==="tv"||m.src==="tv-series"||!!(m.im&&tvSeries().some(function(x){return x.im===m.im})))}
function tvNames(){var o={};tvSeries().forEach(function(x){if(!x.film)o[key(x.t)]=1});return o}
function trendingFilms(){
  var A=feedAll(),B=filmAll();
  // A headline left out of Film News (box office, a casting note) is not shown here, but it still says the film is in the news
  var quiet=new Set(),H=(D.film||[]).filter(function(x){var h=!x.hid&&!isSynd(x)&&!!(D.offFilm&&D.offFilm.has(x.id))&&!(D.dup&&D.dup.has(x.id));if(h)quiet.add(x.id);return h});
  var S=A.concat(B,H),sig=(D.fest&&D.fest.updatedAt)+"|"+(D.filmMeta&&D.filmMeta.updatedAt)+"|"+A.length+"|"+(A[0]&&A[0].id)+"|"+B.length+"|"+(B[0]&&B[0].id);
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
    // Not on the server's list: a film of this year or the last that the shared film index identifies counts as well
    if(!pf){var Y=new Date().getFullYear(),m=filmMetadataFor({t:c.t,y:Y})||filmMetadataFor({t:c.t,y:Y-1});if(m&&!seriesRecord(m)&&(m.qid||m.im)&&norm(m.t||"")===norm(c.t))pf={wp:m.t,year:+m.y||0,page:m.page||""}}
    if(!pf||!pressCandidateEligible({t:c.t,wp:pf.wp,year:pf.year},new Date().getFullYear()))return;
    var candidateInfo=filmInfoFor(pf.page?{wp:pf.page,t:c.t,y:pf.year}:{wp:pf.wp});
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
    f.news=hits.filter(function(x){return!quiet.has(x.id)}).sort(function(a,b){return ft(b)-ft(a)});
    var outlets=Math.max(new Set(hits.map(function(x){return x.s||x.d}).filter(Boolean)).size,f.pressOutlets||0),fresh=hits.filter(function(x){return now-ft(x)<3*864e5}).length;
    var awards=aggregateAwardTotals(f.ev),wins=awards.wins,noms=awards.nominations;
    var fi=filmInfoFor(f),boxOffice=assessBoxOffice(fi.bud,fi.gro);
    f.boxOffice=boxOffice;
    f.outlets=f.pressOutlets=outlets;f.wins=wins;f.noms=noms;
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
  // Every eligible film of the year: the list has no size limit (renderFilms draws it in steps instead)
  var years=trendYears(new Date());
  TF.list=F.filter(function(f){if(!f.hot||f.media==="tv")return false;return outInYears(filmInfoFor(f),titleYear(f)||(f.ev.length?0:f.year),years)}).filter(function(f){return f.hot&&f.media!=="tv"&&!(!f.ev.length&&seriesRecord(filmInfoFor(f)))&&!(!f.page&&!f.qid&&tvNames()[key(f.t)])&&!/\((?:[^)]*\b)?(?:TV |mini|web )?series\)/i.test(String(f.page||f.wp||""))}).sort(function(a,b){return b.score-a.score});
  TF.sig=sig;return TF.list;
}
// Feature films and television are ranked apart (27 Dec 2026): #films and #films-tv
function mediaSwitch(page,tv){return[["","Feature Films"],["-tv","TV Series"]].map(function(m){var on=!!m[0]===!!tv;return'<a href="#'+page+m[0]+'"'+(on?' aria-current="page"':"")+">"+m[1]+"</a>"}).join("")}
function renderFilms(){
  var box=$("filmsBox"),tvp=ui.r.p==="tv";
  $("filmsMedia").innerHTML=mediaSwitch("films",tvp);
  if(tvp){TFrun++;$("filmsSub").textContent="Series on air, in the news and in the awards.";renderTrendingTV(box);return}
  if(!D.fest){box.innerHTML='<p class="empty">'+(D.fest===false?loadErrHTML("fest","span"):"Loading…")+"</p>";return}
  var all=trendingFilms();
  var L=all;
  $("filmsSub").textContent=all.length?"Films drawing attention across the industry through news coverage, festival activity, awards and audience interest.":"";
  // The first screens at once, the rest in short steps after they are on the page: the list is complete, the page is not held up
  var run=++TFrun,STEP=24;
  var item=function(f,i){
    var isTv=f.media==="tv";
    var trT=trailerUrl(f,f.t,f.y||f.releaseYear||f.year);
    var wp=filmTitleLink(f,f.t,f.y||f.releaseYear||f.year);
    var tvTag=isTv?' <span class="tv-tag">TV Series'+(f.season?" · "+esc(String(f.season)):"")+"</span>":"";
    var cr=["<span><em>Director</em>"+((f.dir||[]).length?esc(f.dir.join(", ")):TBA)+"</span>",'<span><em>Cinematographer</em>'+((f.dop||[]).length?dopLinks(f.dop):TBA)+"</span>",f.c?"<span><em>Country</em>"+esc(f.c)+"</span>":""].join("");
    var circ=f.ev.slice().sort(function(a,b){return ts(b.e.end||b.e.start)-ts(a.e.end||a.e.start)}).slice(0,6).map(function(v){return'<a href="'+esc(festivalHref(v.e))+'">'+esc(fShort(v.e))+"</a>"+(v.won.length?' <b class="tw">★ '+esc(v.won.slice(0,2).join(", "))+(v.won.length>2?" +"+(v.won.length-2):"")+"</b>":v.nom?' <span class="na">'+esc(plural(v.nom,"nomination","nominations"))+"</span>":"")}).join(" · ");
    var buzz='<div class="buzz"><b>'+(f.news.length?esc(plural(f.news.length,"story","stories"))+" · "+esc(plural(f.outlets,"outlet","outlets")):(f.pressOutlets>=3?esc(plural(f.outlets,"outlet","outlets"))+" · verified in last 14 days":(isTv?"Curated prestige TV series":"No press in 14 days")))+"</b>"+(f.wins?" · "+esc(plural(f.wins,"win","wins")):"")+"</div>";
    var news=f.news.slice(0,3).map(function(x){return'<li><a href="#read-'+esc(x.id)+'">'+esc(tt(x))+'</a> <span class="na">'+esc(x.s||x.d||"")+"</span></li>"}).join("");
    var bo=!isTv&&f.boxOffice?'<div class="fx box-office"><span title="Reported gross against the production budget; indicative, not profit"><em>Box office performance</em> <b>'+esc(f.boxOffice.label)+'</b> · '+esc(f.boxOffice.ratio.toFixed(1))+'× budget</span></div>':"";
    return'<li class="film"><span class="rk">'+(i+1)+"</span>"+posterHTML(f,trT)+'<div class="fb"><h3>'+wp+tvTag+(f.o&&f.o!==f.t?'<span class="orig">'+esc(f.o)+"</span>":"")+"</h3>"+genreHTML(f)+'<div class="cr">'+cr+"</div>"+filmFacts(f,f.t,f.y||f.releaseYear||f.year,isTv)+bo+buzz+(circ?'<div class="circ"><em>Circuit</em> '+circ+"</div>":"")+(news?'<ul class="tnews">'+news+"</ul>":"")+"</div></li>";
  };
  box.innerHTML=(L.length?'<ol class="films tfilms">'+L.slice(0,STEP).map(item).join("")+'</ol>':'<p class="empty">'+(loaded?"No titles to rank yet.":"Loading…")+"</p>");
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

export { studioRow, people, isCeremony, TBA, usdRow, filmFacts, trailerUrl, startAt, festivalHref, identified, mergeFestFilms, festLinks, filmInfoFor, gmt7Date, gmt7Time, trendingFilms, mediaSwitch, renderFilms, dayOf, fStatus, festList, fRange, fStatusHTML, fShort, TIERS, tierHTML, isCineFest, tierOK, cineIds, mediaTag, upList, dayStart, upWhen, gcalUrl, upRow, renderFestUp, posterHTML, genreHTML, dopLinks, TOP_PRIZE, prizeRank, topWinner, festCats, FROG, frogRank, cineCats, festCard, cineWho, prizeRows, renderFestivals, renderAwardsNews, FEST_EXTRA, festNews, renderFestival };
