// feed.js: Story cards and rows, the home page, Latest and its filters, Tech, Film News lists.
// ES module, loaded by index.html without a build step.
import { $, norm, followBtn, followed, followedIds, LS, loadErrHTML, ALL, CATS, D, G, LANG, PLAY_SVG, TECH_LABEL, TECH_TAGS, catHref, catLabel, catOfItem, conn, dayKey, dayLabel, dayPromises, dm, dmy, ensureScopeData, esc, feedAll, fhay, filmAll, fresh, ft, getJSON, hm, host, inCat, isPill, kindTxt, loaded, nk, pillLabel, plural, safeUrl, saveBtn, slug, timeShort, ts, tt, tx, ui, when } from "./state.js";
import { catsPresent, filmCatLabel, pillsHTML } from "./router.js";
import { dopStatLine, findName, hintTxt, issueUrl, renderWatchPanel, wlNames } from "./watchlist.js";
import { dayOf, dopFestHTML, fRange, festCard, festList, prizeRows, tierHTML, upList, upWhen } from "./festivals.js";
import { epHTML, isShort, isVid, thumbOf } from "./media.js";
import { pickRow } from "./archive.js";
import { dopResearchHTML, withIndex } from "./research.js";


/* ---------- story blocks ---------- */
function arrive(id){return fresh.has(id)?" arrive":""}
// A story without a picture gets a drawn one: the first letter of its headline on a colour taken from the outlet
// (the same outlet, the same colour), with the outlet's name
function genPic(x){
  var t=String(tt(x)||"").replace(/^[^\p{L}\p{N}]+/u,""),l=(t.match(/^[\p{L}\p{N}]/u)||["·"])[0].toUpperCase();
  var s=String(x.s||x.d||""),h=0;for(var i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))%360;
  return'<span class="gen" style="--gh:'+h+'"><span class="gen-l">'+esc(l)+'</span><span class="gen-s">'+esc(s.replace(/ ↗$/,"").slice(0,40))+"</span></span>";
}
function pic(x,big){
  var img=safeUrl(x.i);
  var md=x.m==="v"?'<span class="md">'+PLAY_SVG+" Video</span>":x.m==="a"?'<span class="md">Podcast'+(x.du?" · "+esc(x.du):"")+"</span>":"";
  if(!img)return x.m==="a"?"":'<a class="pic g" href="'+readHref(x)+'" tabindex="-1" aria-hidden="true">'+genPic(x)+md+"</a>";
  // Width and height reserve the box before the picture arrives (no layout shift); the lead picture loads first
  var inner='<img src="'+esc(img)+'" alt="" '+(x.m==="a"?'width="300" height="300"':'width="640" height="360"')+' loading="'+(big?"eager":"lazy")+'"'+(big?' fetchpriority="high"':"")+' decoding="async" referrerpolicy="no-referrer">'+md;
  // The drawn picture travels with the real one, for when that one fails to load
  return'<a class="pic'+(x.m==="a"?" sq":"")+'" href="'+readHref(x)+'" tabindex="-1" aria-hidden="true"'+(x.m==="a"?"":' data-gen="'+esc(genPic(x))+'"')+">"+inner+"</a>";
}
// Stories open in the site's reader (#read-id); the source name in the meta line links to the original page
function readHref(x){return"#read-"+encodeURIComponent(x.id)}
function titleA(x){var t=tt(x),ti=x.te?' title="'+esc(x.t)+'"':"";return'<a href="'+readHref(x)+'"'+ti+">"+esc(t)+"</a>"}
function srcA(x){var u=safeUrl(x.u),s=x.s||x.d||host(u);return u?'<a class="src" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" title="'+esc("Open the original"+(x.gn?" (through Google News)":"")+" at "+(host(u)||s))+'">'+esc(s)+' <span aria-hidden="true">↗</span></a>':'<span class="src">'+esc(s)+"</span>"}
// Original title under a translated headline
function origHTML(x){return x.te?'<p class="ot" lang="'+esc(x.tr||x.l||"")+'">'+esc(x.t)+"</p>":""}
function metaHTML(x,opt){
  opt=opt||{};
  var t=ft(x);
  var names=(x.n||[]).slice(0,3).map(function(n){return'<a class="nm" href="#dop-'+slug(n)+'">'+esc(n)+"</a>"}).join(", ");
  return'<div class="meta"><a class="k" href="'+(x.fz?"#home-news":catHref(catOfItem(x)))+'">'+(x.fz?'<span class="fzp">Film press · </span>':"")+esc(kindTxt(x))+"</a>"+srcA(x)+(t?'<time datetime="'+new Date(t).toISOString()+'" title="'+esc((ts(x.p)?"Published ":"Collected ")+dmy(new Date(t))+" "+hm(new Date(t))+(x.pd==="url"?" (date from the article's URL)":ts(x.p)?"":" (publication date unknown)"))+'">'+esc(timeShort(t))+"</time>":"")+(x.du&&x.m==="a"&&!opt.pic?"<span>"+esc(x.du)+"</span>":"")+(x.te?'<span title="'+esc("Original: "+x.t)+'">Translated from '+esc(LANG[x.tr]||LANG[x.l]||x.tr||x.l)+"</span>":x.l&&x.l!=="en"?"<span>"+esc(LANG[x.l]||x.l)+"</span>":"")+(x.old?"<span>Older story</span>":"")+(!ts(x.p)&&x.nd?'<span title="The source gave no publication date; the time shown is when it was collected">Date unknown</span>':"")+(names?"<span>"+names+"</span>":"")+(x.tg&&x.tg.length&&(ui.r.v==="tech"||ui.r.v==="search"||opt.tags)?'<span class="tgs">'+x.tg.filter(function(t){return TECH_LABEL[t]&&t!=="dop"}).map(function(t){return'<a href="#topic-tg-'+esc(t)+'">'+esc(TECH_LABEL[t])+"</a>"}).join(" · ")+"</span>":"")+(opt.noSave?"":saveBtn("f",x.id))+"</div>";
}
function heroHTML(x){var p=pic(x,true);return'<article class="it hero'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><h2>"+titleA(x)+"</h2>"+origHTML(x)+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+"</div></article>"}
function subHTML(x){var p=pic(x);return'<article class="it sub'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><h3>"+titleA(x)+"</h3>"+metaHTML(x,{pic:!!p,noSave:true})+"</div></article>"}
function leadHTML(x){var p=pic(x);return'<article class="it lead'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<h3>"+titleA(x)+"</h3>"+origHTML(x)+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+"</article>"}
function rowHTML(x,wide,noSnip){var p=pic(x);return'<article class="it row'+(wide?" wide":"")+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><h3>"+titleA(x)+"</h3>"+origHTML(x)+(tx(x)&&!noSnip?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+"</div></article>"}
function cardHTML(x){var p=pic(x);return'<article class="it card'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<h3>"+titleA(x)+"</h3>"+metaHTML(x,{pic:!!p,noSave:true})+"</article>"}
function latestLi(x){var t=ft(x);return"<li><time>"+esc(t?timeShort(t):"")+'</time><div><a href="'+readHref(x)+'">'+esc(tt(x))+'</a><span class="src">'+esc((x.s||x.d||"")+" · "+kindTxt(x))+"</span></div></li>"}
function justIn(skip){return'<div><h2 class="box-h"><span>Just in</span><a href="#home">All ›</a></h2><ol class="latest">'+everyAll().filter(function(x){return x.id!==skip}).slice(0,10).map(latestLi).join("")+"</ol></div>"}
function byDay(list,wide,at,extra,deco){
  var html="",last="";
  list.forEach(function(x,i){if(extra&&i===at){html+=extra;last=""}var t=ft(x),k=t?dayKey(t):"0";if(k!==last){html+='<h2 class="dayh">'+esc(t?dayLabel(t):"Date unknown")+"</h2>";last=k}var r=rowHTML(x,wide);html+=deco?deco(x,r):r});
  if(extra&&list.length<=at)html+=extra;
  return html;
}
// Film news block for a section: the newest general film stories of the same type (cat), or of every type
var FILM_NOTE="Directors, new films and the wider industry, from the film press. Not filtered for cinematography.";
function filmPanel(cat,n,ep){
  var L=filmAll().filter(function(x){return!cat||inCat(x,cat)}).slice(0,n||6);
  if(!L.length)return"";
  var href="#home-news";
  return'<section class="fnews" aria-label="News"><div class="blk-h"><h2><a href="'+href+'">News'+(cat?" · "+esc(filmCatLabel(cat)):"")+'</a></h2><a class="all" href="'+href+'">More ›</a></div><p class="blk-note">'+FILM_NOTE+"</p>"+L.map(function(x){return ep?epHTML(x):rowHTML(x,false,true)}).join("")+"</section>";
}

/* ---------- home: every stream (cinematography and the film press) ---------- */
function byTime(a,b){return ft(b)-ft(a)}
function uniq(L){var seen=new Set();return L.filter(function(x){if(!x||seen.has(x.id))return false;seen.add(x.id);return true})}
// Both streams together (Videos, Podcasts); Home: the same without podcast episodes
function everyAll(){return uniq(feedAll().concat(filmAll())).sort(byTime)}
// Home: news without podcast episodes and YouTube Shorts (they live on Podcasts and Videos)
function homeAll(){return everyAll().filter(function(x){return x.m!=="a"&&!isShortV(x)})}
function isShortV(x){return!!x.sh||/youtube\.com\/shorts\//.test(x.u||"")}
// Videos count as an interview or a behind-the-scenes piece only when the title says so: channels label their
// tutorials, gear tips and promotions with the same types
var VID_INT=/\binterview|in conversation|conversation with|\bq ?& ?a\b|\btalks?\b|discuss|sits? down|\bon (?:shooting|lensing|lighting|filming|the cinematography)|[—–-] ?(?:cinematographer|dop|dp|director of photography)\b/i;
var VID_BTS=/behind the scenes|\bbts\b|making of|on set|on location|breakdown|how (?:we|they|i) (?:shot|filmed|lit)|how .{0,40} was (?:shot|filmed|lit)/i;
var PROMO=/challenge|prizes?|giveaway|\bsale\b|discount|webinar|\blive\b|presentation|sponsored|unboxing|what to buy|gear guide|tutorial|road to pro|course/i;
function vidOK(x,re){if(x.m!=="v")return true;var t=tt(x)+" "+x.t;return re.test(t)&&!PROMO.test(t)}
// Sections drawn from the outlet and the headline (they work on stories gathered before the sections existed):
// reviews and criticism, box office, and the other crafts (editing, sound, VFX, production design)
var REVIEW_DOM=/(^|\.)(rogerebert\.com|lwlies\.com|filmcomment\.com|reverseshot\.org|sensesofcinema\.com|bfi\.org\.uk|cahiersducinema\.com|criterion\.com|rottentomatoes\.com)$/;
var BOX_DOM=/(^|\.)(boxofficepro\.com|the-numbers\.com|boxofficemojo\.com|boxofficevietnam\.com|comscore\.com)$/;
var CRAFT_DOM=/(^|\.)(postperspective\.com|provideocoalition\.com|frame\.io|asoundeffect\.com|beforesandafters\.com|fxguide\.com|productiondesignerscollective\.org|cinemaeditormagazine\.com|adg\.org|setdecor\.com|artdepartmental\.com|interiorsjournal\.com)$/;
function domOf(x){return host(safeUrl(x.u))||String(x.d||"")}
function isReview(x){return/\breview(s|ed)?\b|\bcritique\b/i.test(tt(x)+" "+x.t)||REVIEW_DOM.test(domOf(x))}
function isBox(x){return/\bbox[- ]office\b|opening weekend|weekend (?:gross|box|ticket)|\bgrosse[sd]\b|ticket sales|\badmissions\b/i.test(tt(x)+" "+x.t)||BOX_DOM.test(domOf(x))}
var CRAFT_WORDS=/\b(editor|editing|edited|cut|colou?rist|grad(?:e|ing)|sound|mix(?:er|ing)?|foley|score|composer|music|vfx|visual effects|effects|animation|production design\w*|set decorat\w*|art direct\w*|costume|make-?up|hair)\b/i;
// Crafts: editing, sound, VFX, design. Gear news from the post outlets stays in Tech
var GEARISH=/\b(cameras?|lens(?:es)?|firmware|monitors?|gimbals?|sensors?|plug-?ins?|apps?|software|updat\w*|announc\w*|launch\w*|releas\w*|reviews?|gear|kit|gift|deals?|stock library|nab|ibc|price)\b/i;
function isCraft(x){if(isTech(x)||GEARISH.test(tt(x)))return false;return(CRAFT_DOM.test(domOf(x))&&CRAFT_WORDS.test(tt(x)+" "+x.t+" "+(tx(x)||"").slice(0,200)))||(!!x.fz&&/\b(film editor|editing|edited by|colou?rist|colou?r grad\w*|sound design\w*|sound mix\w*|re-recording|foley|composer|film score|vfx|visual effects|production design\w*|set decorat\w*|costume design\w*|hair and make-?up|make-?up artist)\b/i.test(tt(x)+" "+x.t))}
// Stories of one Home sub tab: Cinematography = the cinematography stream; the craft types and Tech as before;
// Crafts, Reviews and Box Office across both streams
function subList(p){
  if(p==="cinematography")return homeAll().filter(function(x){return!x.fz});
  if(p==="tech")return feedAll().filter(isTech);
  if(p==="projects")return projectsAll();
  if(p==="crafts")return homeAll().filter(isCraft);
  if(p==="reviews")return homeAll().filter(isReview);
  if(p==="boxoffice")return homeAll().filter(isBox);
  // Interviews with people about their work: gear interviews (firmware, kits) stay in Tech, award announcements out
  if(p==="interviews")return feedAll().filter(function(x){return inCat(x,p)&&!isShortV(x)&&vidOK(x,VID_INT)&&!/\b(firmware|gear kit|essential gear|honorees?|nominations?|line-?up)\b/i.test(tt(x))&&!(x.tg||[]).includes("gear")});
  if(p==="bts")return feedAll().filter(function(x){return inCat(x,p)&&!isShortV(x)&&vidOK(x,VID_BTS)});
  return feedAll().filter(function(x){return inCat(x,p)&&!isShortV(x)});
}
function isNotable(x){
  if(x.old||x.m==="a"||!safeUrl(x.i))return false;
  if(/\b(sale|deals?|discount|black friday|cyber (?:monday|week)|\d+% off|giveaway)\b/i.test((x.te||"")+" "+x.t))return false;
  return!!(x.n&&x.n.length)||["Interview","BTS","Masterclass","Analysis","Project"].indexOf(x.k)>-1||(x.sc||0)>=3;
}
function newestNotable(F){
  var now=Date.now(),best=null;
  F.forEach(function(x){var t=ft(x);if(now-t<3*864e5&&isNotable(x)&&(!best||t>ft(best)))best=x});
  return best;
}
// Low quality for the top of Home: short social prompts to the reader ("What's your north star film?", same
// pattern as config/filter-rules.json) that do not name the cinematographer in the headline, and machine-translated
// results of native-language searches (local press, obituaries). They stay in the lists, Search and the archive,
// but never lead Home, Trending, Craft & technique or the "All" latest news.
var PROMPT=/^(?=[^"“‘]*$)(?=(?:\S+\s+){0,9}\S+\?$)(?=.*\byou(?:r|'re)?\b).*/i;
function isLowQ(x){
  var t=tt(x);
  if(PROMPT.test(t)&&!(x.n||[]).some(function(n){return t.indexOf(n)>-1}))return true;
  return!!x.te&&(x.v==="bing"||x.v==="gnews")&&/^Search \(/.test(x.f||"");
}
function topPicks(F){
  var now=Date.now();
  var favs=new Set(wlNames().filter(function(w){return w.fav}).map(function(w){return w.name}));
  function score(x){return(x.sc||0)+(x.n&&x.n.length?3:0)+((x.n||[]).some(function(n){return favs.has(n)})?3:0)+(["Interview","BTS","Masterclass","Podcast","Video","Analysis"].indexOf(x.k)>-1?2:0)+(safeUrl(x.i)?3:0)+(now-ft(x)<864e5?2:0)-(x.m==="a"?1:0)-(x.old?6:0)}
  var pool=F.filter(function(x){return!x.old&&now-ft(x)<4*864e5});
  if(pool.length<4)pool=F.slice(0,40);
  return pool.slice().sort(function(a,b){return score(b)-score(a)||ft(b)-ft(a)});
}
// Home: every news story of both streams (the cinematography stream and the film press). On top, what is
// trending: stories several outlets are covering in the last 48 hours (grouped by shared title words), the biggest
// first; below, the latest news, newest first by day. Podcast episodes live on Podcasts.
var STOP=new Set("the and for with from that this into over about after before their they them have has had will what when where which while your more most than then just into onto upon also film films movie movies series season episode new news first last year years says said review watch video interview trailer official exclusive update report reports here there best only how why who its it's his her him she he are was were been being out off all any can not but you our one two three".split(" "));
function words(x){
  var t=norm(tt(x)),q=[];
  (tt(x).match(/[‘'"“]([^’'"”]{3,60})[’'"”]/g)||[]).forEach(function(m){q.push("q:"+norm(m.slice(1,-1)).replace(/[\s,.;:!?…-]+$/,""))});
  return q.concat(t.split(/[^\p{L}\p{N}]+/u).filter(function(w){return w.length>3&&!STOP.has(w)&&!/^\d+$/.test(w)}));
}
function trending(F){
  var now=Date.now(),pool=F.filter(function(x){return!x.old&&now-ft(x)<48*36e5});
  if(pool.length<4)return[];
  var W=pool.map(function(x){return Array.from(new Set(words(x)))}),df={};
  W.forEach(function(ws){ws.forEach(function(w){df[w]=(df[w]||0)+1})});
  var cap=Math.max(3,Math.round(pool.length*.06));
  // A link: the same quoted title (from a headline that quotes at most two titles: lists bridge unrelated stories)
  // or three uncommon words in common. Clusters grow around the story with the most links, never by chaining.
  var nb=pool.map(function(){return[]});
  for(var i=0;i<pool.length;i++)for(var j=i+1;j<pool.length;j++){
    if((pool[i].s||pool[i].d)===(pool[j].s||pool[j].d))continue;
    var shared=W[i].filter(function(w){return df[w]<=cap&&W[j].indexOf(w)>-1});
    var qi=W[i].filter(function(w){return w.indexOf("q:")===0}).length,qj=W[j].filter(function(w){return w.indexOf("q:")===0}).length;
    // The gatherer's clusters (cl: synonyms, names, word overlap over 72 hours) link stories too
    var sameCl=!!pool[i].cl&&pool[i].cl===pool[j].cl;
    if(sameCl||(qi<=2&&qj<=2&&shared.some(function(w){return w.indexOf("q:")===0}))||shared.filter(function(w){return w.indexOf("q:")!==0}).length>=3){nb[i].push(j);nb[j].push(i)}
  }
  var taken=new Set(),G={};
  pool.map(function(_,i){return i}).sort(function(a,b){return nb[b].length-nb[a].length}).forEach(function(i){
    if(taken.has(i))return;
    var mem=[i].concat(nb[i].filter(function(j){return!taken.has(j)}));
    mem.forEach(function(j){taken.add(j)});
    G[i]=mem.map(function(j){return pool[j]});
  });
  return Object.keys(G).map(function(k){
    // Lead: the cluster's representative (cr: the best source tier, set by the gatherer), then a story with a
    // picture, an article before a video, then the most relevant, then the newest
    var L=G[k].sort(function(a,b){return(b.cr?1:0)-(a.cr?1:0)||(safeUrl(b.i)?1:0)-(safeUrl(a.i)?1:0)||(a.m==="v"?1:0)-(b.m==="v"?1:0)||(b.sc||0)-(a.sc||0)||ft(b)-ft(a)});
    var srcs=new Set(L.map(function(x){return x.s||x.d}));
    var age=(now-Math.max.apply(null,L.map(ft)))/36e5;
    var score=srcs.size*4+(L[0].sc||0)+(L.some(function(x){return x.n&&x.n.length})?2:0)+(age<6?3:age<24?1:0)+(safeUrl(L[0].i)?1:0)+(L[0].fz?0:1);
    return{lead:L[0],rest:L.slice(1),n:srcs.size,score:score};
  }).filter(function(c){return c.n>=2}).sort(function(a,b){return b.score-a.score});
}
// "Also covered by (N)": the other outlets of a cluster; the first three named, all of them behind a toggle
function trendNote(c){
  var seen=new Set([c.lead.s||c.lead.d]),R=c.rest.filter(function(x){var k=x.s||x.d;if(seen.has(k))return false;seen.add(k);return true});
  if(!R.length)return"";
  var a=function(x){return'<a href="'+readHref(x)+'">'+esc(x.s||x.d||"")+"</a>"};
  return'<p class="trn"><b>Also covered by ('+R.length+')</b> '+R.slice(0,3).map(a).join(" · ")+(R.length>3?' <details class="trn-more"><summary>+'+(R.length-3)+' more</summary>'+R.slice(3).map(a).join(" · ")+"</details>":"")+"</p>";
}
// Discover (Home), nine sections, no story twice:
//   A Today's highlights (automatic: stories most outlets covered in 48 h; labelled as such)
//   B Latest stories (All / Cinematography / Film news, newest first by day; 12 first, Show more)
//   C Deep dive (interviews, masterclasses, analysis of the cinematography stream, 14 days; text-led list)
//   D Behind the frame (BTS, lighting breakdowns, camera tests, making-of; picture-led row)
//   E Trending cinematographers (named in the most stories in 7 days: counts and dates from the stories)
//   F Films & projects (projects in the news with their stage; festival films with a sourced DoP credit)
//   G Watch & listen (videos, podcasts)   H Festivals & awards (upcoming; recent cinematography winners)
//   I Editor's picks (checked by hand; data/articles.json)
var WIRE=[["all","All"],["cine","Cinematography"],["film","Film news"]];
var HOME_FIRST=12;
var FRAME_RE=/behind[- ]the[- ]scenes|\bbts\b|making[- ]of|lighting (?:breakdown|setup|diagram)|camera test|lens test|on set|\bset visit|shot breakdown|how (?:we|they|it was) (?:shot|lit|filmed)/i;
function craftPick(F,used){
  var now=Date.now();
  return F.filter(function(x){return!used.has(x.id)&&!x.fz&&x.m!=="a"&&!x.old&&now-ft(x)<14*864e5&&["Interview","Masterclass","Analysis"].indexOf(x.k)>-1&&!/\b(sale|deals?|discount|\d+% off|giveaway)\b/i.test(tt(x))})
    .sort(function(a,b){return(b.sc||0)-(a.sc||0)||ft(b)-ft(a)}).slice(0,5);
}
function framePick(F,used){
  var now=Date.now();
  return F.filter(function(x){return!used.has(x.id)&&x.m!=="a"&&!x.old&&now-ft(x)<14*864e5&&(x.k==="BTS"||FRAME_RE.test(tt(x)))&&!isShort(x)})
    .sort(function(a,b){return(safeUrl(b.i)||thumbOf(b)?1:0)-(safeUrl(a.i)||thumbOf(a)?1:0)||ft(b)-ft(a)}).slice(0,4);
}
// Cinematographers named in the most stories of the last 7 days (at least 2): the counts and dates are the stories'
function spotList(F){
  var now=Date.now(),c={};
  F.forEach(function(x){if(now-ft(x)<7*864e5)(x.n||[]).forEach(function(n){(c[n]||(c[n]=[])).push(x)})});
  return Object.keys(c).filter(function(n){return c[n].length>=2}).sort(function(a,b){return c[b].length-c[a].length||ft(c[b][0])-ft(c[a][0])}).slice(0,5).map(function(n){var L=c[n].slice().sort(byTime);return{name:n,all:L,last:ft(L[0]),srcs:new Set(L.map(function(x){return x.s||x.d})).size}});
}
function watchPick(used){
  var A=everyAll(),v=[],a=[];
  A.forEach(function(x){if(used.has(x.id))return;if(v.length<4&&isVid(x)&&!isShort(x))v.push(x);else if(a.length<3&&(x.m==="a"||x.k==="Podcast"))a.push(x)});
  return{v:v,a:a};
}
function festUpHTML(){
  if(!D.fest)return"";
  var U=upList().filter(function(e){return e.dates!=="postponed"&&dayOf(e.start)&&(e.status==="now"||dayOf(e.end||e.start)>=new Date(Date.now()-864e5))}).sort(function(a,b){return ts(a.start)-ts(b.start)}).slice(0,5);
  if(!U.length)return"";
  return'<div class="hfest"><h3 class="sub-h">Coming up</h3><ol>'+U.map(function(e){var lu=e.lineup?'#festival-'+esc(e.id):"#festivals";return'<li><a href="'+lu+'"><b>'+esc(e.short||e.name)+'</b> <span class="yr">'+esc(e.year)+'</span></a><span class="hf-d">'+esc((e.dates==="expected"?"≈ ":"")+fRange(e))+" · "+esc(upWhen(e))+"</span></li>"}).join("")+"</ol></div>";
}
// Recent cinematography prizes (festival and awards data from Wikipedia): winner, film, prize, event
function festWinHTML(){
  if(!D.fest||!Array.isArray(D.fest.festivals))return"";
  var W=[];
  D.fest.festivals.slice().sort(function(a,b){return ts(b.end||b.start)-ts(a.end||a.start)}).forEach(function(e){if(ts(e.end||e.start)>Date.now())return;(e.cine||[]).forEach(function(c){if(c.winner&&c.who&&W.length<5)W.push({e:e,c:c})})});
  if(!W.length)return"";
  return'<div class="hwin"><h3 class="sub-h">Recent cinematography winners</h3><ol>'+W.map(function(w){return'<li><b>'+dopLinkTxt(w.c.who)+"</b> · <i>"+esc(w.c.film||"")+'</i><span class="hf-d">'+esc(w.c.a||"Cinematography")+' · <a href="#festival-'+esc(w.e.id)+'">'+esc(w.e.short||w.e.name)+" "+esc(w.e.year||"")+"</a></span></li>"}).join("")+'</ol><p class="hb-src">Source: Wikipedia</p></div>';
}
function dopLinkTxt(who){return String(who||"").split(/\s*(?:,| and | & )\s*/).filter(Boolean).map(function(n){return'<a href="#dop-'+slug(n)+'">'+esc(n)+"</a>"}).join(", ")}
// Festival films with a DoP credit (Wikipedia infobox), from the most recent editions
function creditsHTML(){
  if(!D.fest||!Array.isArray(D.fest.festivals))return"";
  var seen=new Set(),L=[];
  D.fest.festivals.slice().filter(function(e){return ts(e.start)<=Date.now()+30*864e5}).sort(function(a,b){return ts(b.start)-ts(a.start)}).forEach(function(e){(e.films||[]).forEach(function(f){if(L.length<5&&f.wp&&(f.dop||[]).length&&!seen.has(f.wp)){seen.add(f.wp);L.push({e:e,f:f})}})});
  if(!L.length)return"";
  return'<div class="hcred"><h3 class="sub-h">Festival films · verified credits</h3><ol>'+L.map(function(h){return'<li><a href="#films-'+esc(slug(h.f.wp))+'"><i>'+esc(h.f.t)+"</i></a>"+((h.f.dir||[]).length?" · dir. "+esc(h.f.dir.join(", ")):"")+'<span class="hf-d">DoP '+dopLinkTxt(h.f.dop.join(", "))+" · "+esc(h.e.short||h.e.name)+"</span></li>"}).join("")+'</ol><p class="hb-src">Credits: Wikipedia</p></div>';
}
function renderHome(){
  var F=homeAll();
  $("homePills").innerHTML=F.length?pillsHTML(""):"";
  var more=$("homeMore");
  var BLOCKS=["hCraft","hFrame","hSpot","hProj","hWatch","hFest","hPicks","wireTabs"];
  if(!F.length){
    // While the first file loads: grey placeholders in the shape of the page (skeleton), not an empty page
    $("hero").innerHTML=loaded?'<p class="empty">'+(conn==="off"?"Could not load stories. Check your connection and reopen the page.":"No stories yet. The first gather run will bring them here.")+"</p>":'<div class="hskel" role="status" aria-label="Loading stories"><span class="sk-pic"></span><span class="sk-l"></span><span class="sk-l"></span><span class="sk-l s"></span></div>';
    $("subs").innerHTML="";if(loaded)$("homeList").innerHTML="";$("trendH").hidden=true;$("latestH").hidden=true;more.hidden=true;
    BLOCKS.forEach(function(id){$(id).hidden=true});$("leadRule").hidden=true;return;
  }
  var Q=F.filter(function(x){return!isLowQ(x)}),T=trending(Q),used=new Set();
  // A: fewer than 5 stories covered by several outlets: the best-ranked single stories of the last days fill the rest
  var picks=T.slice(0,5);
  if(picks.length<5)topPicks(Q.filter(function(x){return x.m!=="a"})).forEach(function(x){if(picks.length<5&&!picks.some(function(c){return c.lead.id===x.id||c.rest.some(function(y){return y.id===x.id})}))picks.push({lead:x,rest:[],n:1})});
  picks.forEach(function(c){used.add(c.lead.id);c.rest.forEach(function(x){used.add(x.id)})});
  var lead=picks[0];
  $("trendH").hidden=false;
  $("hero").innerHTML=heroHTML(lead.lead).replace(/<\/div><\/article>$/,trendNote(lead)+"</div></article>");
  $("subs").innerHTML=picks.slice(1).map(function(c){return subHTML(c.lead).replace(/<\/div><\/article>$/,trendNote(c)+"</div></article>")}).join("");
  $("leadRule").hidden=false;
  // C: deep dive (text-led, numbered)
  var C=craftPick(Q,used);C.forEach(function(x){used.add(x.id)});
  $("hCraft").hidden=!C.length;
  $("hCraftList").innerHTML=C.map(function(x){var t=ft(x);return'<li><span class="dk">'+esc(kindTxt(x))+'</span><h3><a href="'+readHref(x)+'">'+esc(tt(x))+"</a></h3>"+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{noSave:true})+"</li>"}).join("");
  // D: behind the frame (picture-led)
  var Fr=framePick(Q,used);Fr.forEach(function(x){used.add(x.id)});
  $("hFrame").hidden=!Fr.length;
  $("hFrameList").innerHTML=Fr.map(cardHTML).join("");
  // E: trending cinematographers, with the numbers behind the trend
  var S=spotList(everyAll());
  $("hSpot").hidden=!S.length;
  $("hSpotNote").textContent=S.length?"Named in the most stories of the last 7 days (two or more), with the number of stories and outlets and the date of the latest.":"";
  $("hSpotBody").innerHTML=S.length?'<table class="spot-t"><thead><tr><th scope="col">Cinematographer</th><th scope="col" class="n">Stories</th><th scope="col" class="n">Outlets</th><th scope="col">Latest</th><th scope="col"><span class="vh">Follow</span></th></tr></thead><tbody>'+S.map(function(d){var k=slug(d.name),x=d.all[0];return'<tr><th scope="row"><a href="#dop-'+esc(k)+'">'+esc(d.name)+'</a><div class="sm"><a href="'+readHref(x)+'">'+esc(tt(x))+'</a></div></th><td class="n">'+d.all.length+'</td><td class="n">'+d.srcs+"</td><td>"+esc(dmy(new Date(d.last)))+"</td><td>"+followBtn(k,d.name)+"</td></tr>"}).join("")+"</tbody></table>":"";
  // F: films & projects
  var P=projectsAll().filter(function(x){return!used.has(x.id)}).slice(0,5);P.forEach(function(x){used.add(x.id)});
  var cr=creditsHTML();
  $("hProjBody").innerHTML=(P.length?'<div class="hproj"><h3 class="sub-h">Projects in the news</h3><ol>'+P.map(function(x){return'<li>'+stageTag(x)+' <a href="'+readHref(x)+'">'+esc(tt(x))+'</a><span class="hf-d">'+esc((x.s||x.d||"")+" · "+timeShort(ft(x)))+"</span></li>"}).join("")+'</ol><a class="hb-more" href="#home-projects">All film projects ›</a></div>':"")+cr;
  $("hProj").hidden=!(P.length||cr);
  // G: watch & listen
  var W=watchPick(used);W.v.concat(W.a).forEach(function(x){used.add(x.id)});
  $("hWatchBody").innerHTML=(W.v.length?'<div class="hw-v">'+W.v.map(function(x){var th=thumbOf(x);return'<article class="hw"><a class="vthumb" href="#videos-'+esc(x.id)+'" aria-label="Watch: '+esc(tt(x))+'">'+(th?'<img src="'+esc(th)+'" alt="" loading="lazy" decoding="async" width="480" height="270" referrerpolicy="no-referrer">':"")+'<span class="vplay">'+PLAY_SVG+'</span></a><div class="vsrc">'+esc(x.s||x.d||"")+'</div><h3><a href="#videos-'+esc(x.id)+'">'+esc(tt(x))+"</a></h3></article>"}).join("")+"</div>":"")+(W.a.length?'<div class="hw-side"><div class="hw-a"><h3 class="sub-h">Listen</h3>'+W.a.map(epHTML).join("")+'<a class="hb-more" href="#podcasts">All podcasts ›</a></div></div>':"");
  $("hWatch").hidden=!(W.v.length||W.a.length);
  // H: festivals & awards
  var fu=festUpHTML(),fw=festWinHTML();
  $("hFestBody").innerHTML=fu+fw;
  $("hFest").hidden=!(fu||fw);
  // I: editor's picks (checked by hand)
  var A=(D.arts||[]).slice(0,3);
  $("hPicksBody").innerHTML=A.map(function(a){return pickRow(a).replace('<span class="k">','<span class="vlab">Editor’s pick</span><span class="k">')}).join("");
  $("hPicks").hidden=!A.length;
  // B: latest stories, everything not shown above, newest first
  var L=F.filter(function(x){return!used.has(x.id)&&(ui.wire==="cine"?!x.fz:ui.wire==="film"?!!x.fz:!isLowQ(x))});
  $("wireTabs").hidden=false;
  $("wireTabs").innerHTML=WIRE.map(function(w){return'<button type="button" data-wire="'+w[0]+'" aria-pressed="'+((ui.wire||"all")===w[0])+'">'+w[1]+"</button>"}).join("");
  $("latestH").hidden=false;
  var lim=ui.hlim||HOME_FIRST;
  $("homeList").innerHTML=L.length?byDay(L.slice(0,lim),true):'<p class="empty">No stories here yet.</p>';
  var older=olderDayKeys();
  if(L.length>lim){more.hidden=false;more.disabled=false;more.textContent="Show more"}
  else if(older.length){more.hidden=false;more.disabled=!!dayPromises[older[0]];more.textContent=more.disabled?"Loading…":"Load stories from "+dm(new Date(older[0]+"T12:00:00"))}
  else more.hidden=true;
}

/* ---------- film projects: what notable directors and cinematographers are preparing, shooting or finishing ----------
   Stage from the headline (announced → pre-production → shooting → post-production); kept when the story names a
   tracked cinematographer, comes from the cinematography stream, or names a director or cinematographer of the
   festival and awards line-ups. Reviews, trailers, box office and release news are left out. */
var STAGES=[["announced","Announced"],["pre","Pre-production"],["shooting","Shooting"],["post","Post-production"]];
var NOT_PROJ=/\breview\b|trailer|teaser|box office|recap|explained|obituary|\bdies\b|dead at|premiere|red carpet|release date|streaming|where to watch|tv ratings|\bwins?\b|nominat|\bsale\b|\bdeals?\b|camera|lens|firmware|gimbal|best (?:films|movies) of|top 10|ranked/i;
function projStage(x){
  var t=tt(x)+" "+(x.te?x.t:"");
  if(NOT_PROJ.test(t)||isTech(x))return"";
  if(/\b(wraps?|wrapped)\b(?! (?:up|party))|\bin post\b|post-?production|enters post/i.test(t))return"post";
  if(/(?:begins?|began|starts?|started|kicks? off|commences?|underway|now) (?:filming|shooting|production|lensing)|(?:filming|shooting|production|lensing) (?:begins|began|starts|started|is underway|underway|kicks off)|cameras (?:roll|are rolling|rolling)|principal photography|currently (?:filming|shooting)|first[- ]look (?:at|image|photo)|set (?:photos|images)/i.test(t))return"shooting";
  if(/pre-?production|prepping|casting (?:begins|call|underway)|in (?:final )?talks|joins? (?:the )?cast|(?:to |will |set to )?(?:co-)?stars? in\b|to (?:co-)?star\b|tapped to (?:shoot|lens|star)|set to (?:star|shoot|lens)|lands? (?:lead|the lead|role)|boards? |adds? .{0,40}to (?:the )?cast|rounds? out (?:the )?cast|(?:sets?|cast) (?:series )?(?:regulars|leads?|ensemble)/i.test(t))return"pre";
  if(/to (?:direct|helm|write and direct)\b|will (?:direct|helm)\b|set to (?:direct|helm)|(?:sets?|unveils?|reveals?|announces?|lines? up|plots?|readies) (?:his |her |their )?(?:next|new) (?:film|feature|movie|project)|next (?:film|feature|movie|project)|in (?:the )?works|in development|develop(?:s|ing)\b|greenlit|green-?lights?|re-?teams?|reunites? with|teams? (?:up )?(?:on|for|with)|attached to|adaptation of|to adapt|adapting|(?:acquires?|options?|nabs?|lands?|wins?) .{0,30}(?:rights|book|novel|script|spec)|sets? .{0,50}(?:film|movie|feature|adaptation|drama|thriller|comedy|horror|documentary|biopic)\b/i.test(t))return"announced";
  return"";
}
// Directors and cinematographers whose next projects are followed besides those of the festival line-ups
var NOTABLE_EXTRA=["Steven Spielberg","Martin Scorsese","Christopher Nolan","Denis Villeneuve","Paul Thomas Anderson","Quentin Tarantino","Greta Gerwig","Alfonso Cuarón","Guillermo del Toro","Alejandro González Iñárritu","Bong Joon Ho","Park Chan-wook","Wes Anderson","David Fincher","Ridley Scott","Kathryn Bigelow","Sofia Coppola","Jordan Peele","Ryan Coogler","Barry Jenkins","Yorgos Lanthimos","Luca Guadagnino","Pedro Almodóvar","Jane Campion","Chloé Zhao","Damien Chazelle","Darren Aronofsky","Ari Aster","Robert Eggers","Sean Baker","Celine Song","Emerald Fennell","Ruben Östlund","Hirokazu Kore-eda","Ryusuke Hamaguchi","Wong Kar-wai","Jia Zhangke","Lynne Ramsay","Joanna Hogg","Steve McQueen","Edgar Wright","Taika Waititi","James Cameron","Michael Mann","Spike Lee","Ang Lee","Terrence Malick","Bradley Cooper","Brady Corbet","Mati Diop","Justine Triet","Jonathan Glazer","Alex Garland","Rian Johnson","Joachim Trier","Kelly Reichardt","Todd Haynes","Paolo Sorrentino","Matteo Garrone","Nanni Moretti","Mike Leigh","Ken Loach","Andrea Arnold","Charlotte Wells","Coralie Fargeat","Jacques Audiard","Francis Ford Coppola","George Miller","Baz Luhrmann","Sam Mendes","Danny Boyle","Guy Ritchie","Matt Reeves","Chad Stahelski","Gareth Edwards","Christopher McQuarrie","Joseph Kosinski","Josh Safdie","Benny Safdie","Noah Baumbach","Richard Linklater","Spike Jonze","Nia DaCosta","Gina Prince-Bythewood","Ava DuVernay","Jeff Nichols","Trey Edward Shults","David Lowery","Jim Jarmusch","Lucrecia Martel","Kleber Mendonça Filho","Walter Salles","Fernando Meirelles","Thomas Vinterberg","Lars von Trier","Mia Hansen-Løve","Céline Sciamma","Julia Ducournau","François Ozon","Olivier Assayas","Asghar Farhadi","Jafar Panahi","Nuri Bilge Ceylan","Apichatpong Weerasethakul","Tran Anh Hung","Lee Chang-dong","Hong Sang-soo","Roger Deakins","Emmanuel Lubezki","Hoyte van Hoytema","Greig Fraser","Linus Sandgren","Robbie Ryan","Ari Wegner","Rachel Morrison","Claudio Miranda","Bradford Young","Janusz Kamiński","Robert Richardson","Darius Khondji","Rodrigo Prieto","Lol Crawley","Michael Bauman","Jarin Blaschke","Autumn Durald Arkapaw","Chayse Irvin","Mandy Walker","Dan Laustsen","Sean Bobbitt","Łukasz Żal","Mihai Mălaimare Jr.","Ben Davis","Dariusz Wolski","Erik Messerschmidt","Jeff Cronenweth","Shabier Kirchner","Sayombhu Mukdeeprom","Kim Ji-yong","Hong Kyung-pyo"];
var NOTABLE={src:null,re:null};
function notableRe(){
  if(NOTABLE.src===D.fest&&NOTABLE.re!==undefined&&NOTABLE.src)return NOTABLE.re;
  var names=new Set();
  function add(n){n=norm(String(n||"")).trim();if(n.split(" ").length>=2&&n.length>5)names.add(n)}
  (D.fest&&D.fest.festivals||[]).forEach(function(e){(e.films||[]).forEach(function(f){(f.dir||[]).forEach(add);(f.dop||[]).forEach(add)})});
  Object.values(D.fest&&D.fest.filmInfo||{}).forEach(function(v){(v.dir||[]).forEach(add);(v.dop||[]).forEach(add)});
  wlNames().forEach(function(w){add(w.name)});NOTABLE_EXTRA.forEach(add);
  var L=Array.from(names).map(function(n){return n.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")});
  NOTABLE={src:D.fest,re:L.length?new RegExp("(^|[^\\p{L}])("+L.join("|")+")([^\\p{L}]|$)","u"):null};
  return NOTABLE.re;
}
function isNotableProject(x){
  if(!x.fz||(x.n&&x.n.length))return true;
  var re=notableRe();return!!re&&re.test(norm(tt(x)+" "+x.t+" "+(tx(x)||"").slice(0,240)));
}
function projectsAll(){return homeAll().filter(function(x){var s=projStage(x);if(!s)return false;x._stg=s;return isNotableProject(x)})}
function stageTag(x){var s=STAGES.filter(function(z){return z[0]===x._stg})[0];return s?'<span class="stg s-'+s[0]+'">'+esc(s[1])+"</span>":""}

/* ---------- lists ---------- */
var SUB_NOTE={projects:"announced, in pre-production, shooting or in post · notable directors and cinematographers",cinematography:"cinematography stories only",crafts:"editing, sound, VFX and production design",reviews:"reviews and criticism",boxoffice:"box office and the market"};
function listSource(r){
  var F=feedAll();
  if(r.v==="latest"&&!r.p)return homeAll();
  if(r.v==="latest"&&r.p)return subList(r.p);
  if(r.v==="tech")return F.filter(isTech);
  if(r.v==="watch"){var fo=ui.wfol&&followed.length?followedIds():null;return F.filter(function(x){return x.n&&x.n.length&&(!fo||x.n.some(function(n){return fo.indexOf(slug(n))>-1}))})}
  if(r.v==="dop")return everyAll().filter(function(x){return(x.n||[]).some(function(n){return slug(n)===r.p})});
  return F;
}
function chipsHTML(list,cur,attr,counts){return[ALL].concat(list).map(function(s){return'<button type="button" class="chip" '+attr+'="'+esc(s)+'" aria-pressed="'+(s===cur)+'">'+esc(s===ALL?ALL:(LANG[s]||s))+'<span class="n">'+(s===ALL?counts._all:(counts[s]||0))+"</span></button>"}).join("")}
function renderList(r){
  var base=listSource(r),title="",sub="",info="";
  $("watchPanel").hidden=r.v!=="watch";
  $("techChips").hidden=r.v!=="tech";
  $("filmChips").hidden=true;
  var sub_=r.v==="latest"||r.v==="tech";
  $("latestPills").hidden=!sub_;
  if(sub_)$("latestPills").innerHTML=pillsHTML(r.v==="latest"?r.p||"":r.v);
  $("listFest").innerHTML="";
  if(r.v==="latest"&&r.p==="projects"){
    // Film projects: a chip per stage; each story carries its stage
    var sc={};base.forEach(function(x){sc[x._stg]=(sc[x._stg]||0)+1});
    if(ui.stg&&!sc[ui.stg])ui.stg="";
    info='<div class="chips" aria-label="Production stage">'+[["","All",base.length]].concat(STAGES.filter(function(z){return sc[z[0]]}).map(function(z){return[z[0],z[1],sc[z[0]]]})).map(function(z){return'<button type="button" class="chip" data-stg="'+z[0]+'" aria-pressed="'+((ui.stg||"")===z[0])+'">'+esc(z[1])+'<span class="n">'+z[2]+"</span></button>"}).join("")+"</div>";
    if(ui.stg)base=base.filter(function(x){return x._stg===ui.stg});
  }
  if(r.v==="latest"){title=r.p?{masterclasses:"Masterclasses",bts:"Behind the Scenes"}[r.p]||pillLabel(r.p):"All stories";sub=r.p?SUB_NOTE[r.p]||"":"cinematography and the film press, newest first"}
  else if(r.v==="tech"){
    title="Tech";sub="cameras, lenses, lighting, color, film stock, movement and new gear";
    var tc={};base.forEach(function(x){TECH_TAGS.forEach(function(t){if(techMatch(x,t[0]))tc[t[0]]=(tc[t[0]]||0)+1})});
    if(ui.tg!=="all"&&!tc[ui.tg])ui.tg="all";
    $("techChips").innerHTML=[["all","All"]].concat(TECH_TAGS).filter(function(t){return t[0]==="all"||tc[t[0]]}).map(function(t){return'<button type="button" class="chip" data-tg="'+t[0]+'" aria-pressed="'+(ui.tg===t[0])+'">'+esc(t[1])+'<span class="n">'+(t[0]==="all"?base.length:tc[t[0]])+"</span></button>"}).join("");
    var gear=ui.tg==="all"&&!ui.lq?base.filter(function(x){return techMatch(x,"gear")&&safeUrl(x.i)}).slice(0,4):[];
    if(gear.length)info='<h2 class="gearh">New gear</h2><div class="cards">'+gear.map(cardHTML).join("")+"</div>";
    base=base.filter(function(x){return techMatch(x,ui.tg)});
  }
  else if(r.v==="watch"){
    if(!followed.length)ui.wfol=false;
    title="People";sub=ui.wfol?"stories that mention a cinematographer you follow":"stories that mention a tracked cinematographer";ensureScopeData();renderWatchPanel();
    // "My followed DoPs" appears once the reader follows someone
    if(followed.length)info='<div class="folbar"><button type="button" class="chip" id="wFol" aria-pressed="'+!!ui.wfol+'">My followed DoPs<span class="n">'+followed.length+"</span></button></div>";
  }
  else{
    var name=findName(r.p);
    title=name||"Cinematographer";
    var w=wlNames().filter(function(x){return slug(x.name)===r.p})[0];
    if(w){var nc=D.fstate&&D.fstate.nameChecked?D.fstate.nameChecked[w.id]:"";var ig=/^Instagram @([A-Za-z0-9._]+)$/.exec(w.note||"");info='<div class="infobox"><div><b>Tracked cinematographer</b>'+(w.fav?' · <span class="fav">★ Favourite</span>':"")+(ig?' · <a href="https://www.instagram.com/'+esc(ig[1])+'/" target="_blank" rel="noopener noreferrer">Instagram @'+esc(ig[1])+" ↗</a>":"")+(w.hints&&w.hints.length?' · <span class="mute">Other spellings: '+esc(hintTxt(w))+"</span>":"")+(w.note&&!ig?' · <span class="mute">'+esc(w.note)+"</span>":"")+"</div>"+(nc?"<div>Last searched in the news: "+esc(when(ts(nc)))+"</div>":"<div>Not searched yet: the next gather run will look for this name first.</div>")+dopStatLine(r.p)+(G.admin?'<div style="margin-top:6px"><a class="wbtn quiet" href="'+esc(issueUrl("remove",w.name))+'" target="_blank" rel="noopener noreferrer">Remove from watchlist</a></div>':"")+"</div>"}
    else if(name){info=G.admin?'<div class="infobox"><div><b>Not tracked yet.</b> Add the name to have the gatherer search the news for it every few hours.</div><div style="margin-top:6px"><a class="wbtn" href="'+esc(issueUrl("add",name))+'" target="_blank" rel="noopener noreferrer">+ Add to watchlist</a> <span class="sm">Opens a pre-filled GitHub issue; click Create.</span></div></div>':'<div class="infobox"><div>Stories that mention this cinematographer. The name is not on the tracked list, so only stories found for other reasons appear here.</div></div>'}
    if(name)info='<div class="folrow">'+followBtn(r.p,name)+"</div>"+info;
    // Filmography, collaborators and equipment from verified data (research.js); the archive index loads behind
    $("listFest").innerHTML=dopResearchHTML(r.p,name||findName(r.p)||"");withIndex();
    // Tabs by medium, the archive count (dop-stats.json) and the labels of the stories (links to the hubs)
    var DT=[["all","All"],["text","Articles"],["video","Videos"],["audio","Podcasts"]],dm_=function(x,t){return t==="all"||(t==="video"?x.m==="v":t==="audio"?(x.m==="a"||x.k==="Podcast"):x.m!=="v"&&x.m!=="a"&&x.k!=="Podcast")};
    if(!DT.some(function(t){return t[0]===ui.dtab}))ui.dtab="all";
    var tgc={};base.forEach(function(x){(x.tg||[]).forEach(function(t){if(TECH_LABEL[t]&&t!=="dop")tgc[t]=(tgc[t]||0)+1})});
    var tgs=Object.keys(tgc).sort(function(a,b){return tgc[b]-tgc[a]});
    info+=(tgs.length?'<div class="hub-tags dop-tags"><span class="hub-g">Topics in these stories</span>'+tgs.map(function(t){return'<a class="lab" href="#topic-tg-'+esc(t)+'">'+esc(TECH_LABEL[t])+' <span class="n">'+tgc[t]+"</span></a>"}).join("")+"</div>":"")+'<div class="chips dop-tabs" role="group" aria-label="Show">'+DT.map(function(t){var n=base.filter(function(x){return dm_(x,t[0])}).length;return n||t[0]==="all"?'<button type="button" class="chip" data-dtab="'+t[0]+'" aria-pressed="'+(ui.dtab===t[0])+'">'+t[1]+'<span class="n">'+n+"</span></button>":""}).join("")+"</div>";
    base=base.filter(function(x){return dm_(x,ui.dtab)});
  }
  var lc={_all:0};base.forEach(function(x){var l=x.l||"en";lc[l]=(lc[l]||0)+1;lc._all++});
  var langs=Object.keys(lc).filter(function(k){return k!=="_all"}).sort(function(a,b){return lc[b]-lc[a]});
  if(ui.lang!==ALL&&!lc[ui.lang])ui.lang=ALL;
  $("langChips").innerHTML=langs.length>1?chipsHTML(langs,ui.lang,"data-lang",lc):"";
  var list=base.filter(function(x){return(ui.lang===ALL||(x.l||"en")===ui.lang)&&(!ui.lq||fhay(x).indexOf(ui.lq)>-1)});
  $("listTitle").textContent=title;
  $("listSub").textContent=loaded?plural(list.length,"story","stories")+(sub?" · "+sub:""):"";
  $("listInfo").innerHTML=info;$("listInfo").hidden=!info;
  // Latest and each section carry a Film news block after the 8th story
  var fp="";
  // A file that failed to load gets an error with Retry, never "no stories"
  var failed=!list.length&&loaded&&(LS.flatest==="err"&&!feedAll().length);
  if(failed){$("listBody").innerHTML=loadErrHTML("core");$("listSub").textContent="";return}
  var deco=r.v==="latest"&&r.p==="projects"?function(x,h){return h.replace("<h3>","<h3>"+stageTag(x)+" ")}:null;
  $("listBody").innerHTML=list.length?byDay(list.slice(0,ui.lim),true,8,fp,deco):'<p class="empty">'+(loaded?(r.v==="dop"?"No stories about this name in the days loaded.":r.v==="tech"?"No technical stories in the days loaded yet: gear outlets are read every few runs.":r.v==="film"?(D.film===null?"Loading news…":"No film news yet."):"No stories of this type in the days loaded."):"Loading stories…")+"</p>"+(list.length?"":fp);
  var more=$("listMore"),older=olderDayKeys();
  if(list.length>ui.lim){more.hidden=false;more.disabled=false;more.textContent="Show more"}
  else if(older.length){more.hidden=false;more.disabled=!!dayPromises[older[0]];more.textContent=more.disabled?"Loading…":"Load stories from "+dm(new Date(older[0]+"T12:00:00"))}
  else more.hidden=true;
}
function olderDayKeys(){
  if(!D.fidx||!Array.isArray(D.fidx.days))return[];
  var oldest=D.flatest.length?D.flatest[D.flatest.length-1].at:"";
  var lim=oldest?vnDayOf(oldest):"";
  return D.fidx.days.map(function(d){return d[0]}).filter(function(k){return!D.fdays[k]&&(!lim||k<=lim)});
}
function vnDayOf(iso){var t=ts(iso);return t?new Date(t+7*3600000).toISOString().slice(0,10):""}
function loadDay(k){
  if(D.fdays[k])return Promise.resolve(D.fdays[k]);
  if(!dayPromises[k])dayPromises[k]=getJSON("feed/days/"+k+".json").then(function(v){D.fdays[k]=Array.isArray(v)?v.map(nk):[];return D.fdays[k]},function(){D.fdays[k]=[];return[]}).then(function(v){delete dayPromises[k];return v});
  return dayPromises[k];
}
/* ---------- tech: gear and technique ----------
   Tags come from the gatherer (tg): gear = new equipment (launch, release, review, test), cam, lens, light,
   color, film (stock and formats), grip (movement), vp (virtual production). "DoPs on technique" = tagged
   stories that are interviews, BTS, masterclasses, podcasts or analysis, or that name a watchlist DoP. */
function isTech(x){return!!(x.tg&&x.tg.length)}
function techMatch(x,t){if(!isTech(x))return false;if(t==="all")return true;if(t==="dop")return!!(x.n&&x.n.length)||["Interview","BTS","Masterclass","Podcast","Analysis"].indexOf(x.k)>-1;return x.tg.indexOf(t)>-1}
function techTagsTxt(x){return(x.tg||[]).map(function(t){return TECH_LABEL[t]}).filter(Boolean).join(" · ")}

export { isLowQ, genPic, projStage, projectsAll, trending, STAGES, byTime, uniq, everyAll, homeAll, isReview, isBox, isCraft, subList, isNotable, newestNotable, arrive, pic, readHref, titleA, srcA, origHTML, metaHTML, heroHTML, subHTML, leadHTML, rowHTML, cardHTML, latestLi, justIn, byDay, FILM_NOTE, filmPanel, topPicks, renderHome, listSource, chipsHTML, renderList, olderDayKeys, vnDayOf, loadDay, isTech, techMatch, techTagsTxt };
