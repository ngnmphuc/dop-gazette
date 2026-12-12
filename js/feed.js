// feed.js: Story cards and rows, the home page, Latest and its filters, Tech, Film News lists.
// ES module, loaded by index.html without a build step.
import { findFeed, loadFilmDay, filmDayLoading, $, norm, LS, loadErrHTML, ALL, CATS, D, G, LANG, PLAY_SVG, TECH_LABEL, TECH_TAGS, catHref, catLabel, catOfItem, conn, dayKey, dayLabel, dayPromises, dm, dmy, ensureScopeData, esc, feedAll, fhay, filmAll, fresh, ft, getJSON, hm, host, inCat, isPill, kindTxt, loaded, nk, pillLabel, plural, safeUrl, slug, timeShort, ts, tt, tx, ui, when, offTopic, fmtTag, utcStamp, isRead } from "./state.js?v=9cecf82";
import { catsPresent, filmCatLabel, pillsHTML } from "./router.js?v=9cecf82";
import { dedupeStories, dedupeSameSource } from "./dedupe.js?v=9cecf82";
import { awLine, awardSlugs, dopStatLine, findName, hintTxt, issueUrl, renderWatchPanel, wlNames } from "./watchlist.js?v=9cecf82";
import { dayOf, dopFestHTML, fRange, festCard, festList, prizeRows, tierHTML, upList, upWhen, gmt7Date, gmt7Time } from "./festivals.js?v=9cecf82";
import { epHTML, isShort, isVid, thumbOf } from "./media.js?v=9cecf82";
import { dopBooksHTML } from "./books.js?v=9cecf82";


/* ---------- story blocks ---------- */
function arrive(id){return(fresh.has(id)?" arrive":"")+(isRead(id)?" seen":"")}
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
// Cross-format pairing: an article, a podcast episode and a video about the same film (a quoted title, or the
// "Film: …" prefix of a podcast title) within 48 hours, with the same cinematographer when both name one
var XF={sig:"",map:{}};
function fmtOf(x){return x.m==="a"||x.k==="Podcast"||/\bpodcast\b/i.test(x.s||"")?"a":x.m==="v"?"v":"t"}
function filmKeys(x){
  var t=tt(x)||"",K=[];
  (t.match(/[‘'"“]([^’'"”]{3,60})[’'"”]/g)||[]).forEach(function(m){K.push(norm(m.slice(1,-1)).replace(/[\s,.;:!?…-]+$/,""))});
  var pre=/^([^:|–—]{3,40}):\s/.exec(t);if(pre&&pre[1].split(/\s+/).length<=6)K.push(norm(pre[1]));
  return K.filter(function(k){return k.length>=3});
}
function xfMap(){
  var A=everyAll(),sig=A.length+":"+(A[0]?A[0].id:"");
  if(XF.sig!==sig){XF.sig=sig;XF.map={};A.forEach(function(y){filmKeys(y).forEach(function(k){(XF.map[k]||(XF.map[k]=[])).push(y)})})}
  return XF.map;
}
function xfmtHTML(x){
  var M=xfMap(),f=fmtOf(x),t=ft(x),seen={},out=[];
  filmKeys(x).forEach(function(k){(M[k]||[]).forEach(function(y){
    var g=fmtOf(y);if(y.id===x.id||g===f||seen[g]||Math.abs(ft(y)-t)>48*36e5)return;
    if((x.n||[]).length&&(y.n||[]).length&&!x.n.some(function(n){return y.n.indexOf(n)>-1}))return;
    seen[g]=1;out.push('<a class="xfmt" href="'+readHref(y)+'">Also as '+(g==="a"?"podcast":g==="v"?"video":"article")+"</a>");
  })});
  return out.join("");
}
function metaHTML(x,opt){
  opt=opt||{};
  var t=ft(x);
  var names=(x.n||[]).slice(0,3).map(function(n){return'<a class="nm" href="#dop-'+slug(n)+'">'+esc(n)+"</a>"}).join(", ");
  return'<div class="meta"><a class="k" href="'+(x.fz?"#home-news":catHref(catOfItem(x)))+'">'+(x.fz?'<span class="fzp">Film News · </span>':"")+esc(kindTxt(x))+"</a>"+srcA(x)+(fmtTag(x)&&x.m!=="v"&&x.m!=="a"?'<span class="fmt">'+fmtTag(x)+"</span>":"")+(t?'<time datetime="'+new Date(t).toISOString()+'" title="'+esc((ts(x.p)?"Published ":"Collected ")+utcStamp(t)+(x.pd==="url"?" (date from the article's URL)":ts(x.p)?"":" (publication date unknown)"))+'">'+esc(timeShort(t))+"</time>":"")+(x.du&&x.m==="a"&&!opt.pic?"<span>"+esc(x.du)+"</span>":"")+(x.te?'<span title="'+esc("Original: "+x.t)+'">Translated from '+esc(LANG[x.tr]||LANG[x.l]||x.tr||x.l)+"</span>":x.l&&x.l!=="en"?"<span>"+esc(LANG[x.l]||x.l)+"</span>":"")+(x.old?"<span>Older story</span>":"")+(!ts(x.p)&&x.nd?'<span title="The source gave no publication date; the time shown is when it was collected">Date unknown</span>':"")+(names?"<span>"+names+"</span>":"")+xfmtHTML(x)+"</div>";
}
function heroHTML(x){var p=pic(x,true);return'<article class="it hero'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><h2>"+titleA(x)+"</h2>"+origHTML(x)+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+"</div></article>"}
function subHTML(x){var p=pic(x);return'<article class="it sub'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><h3>"+titleA(x)+"</h3>"+metaHTML(x,{pic:!!p,noSave:true})+"</div></article>"}
function leadHTML(x){var p=pic(x);return'<article class="it lead'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<h3>"+titleA(x)+"</h3>"+origHTML(x)+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+"</article>"}
// lv: the heading level of the headline (4 under a date heading, 3 elsewhere)
function rowHTML(x,wide,noSnip,lv){var p=pic(x),h="h"+(lv||3);return'<article class="it row'+(wide?" wide":"")+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><"+h+">"+titleA(x)+"</"+h+">"+origHTML(x)+(tx(x)&&!noSnip?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+serHTML(x)+alsoHTML(x)+"</div></article>"}
// The copies of a story marked as duplicates (offfront.json duplicateGroups: the same outlet twice, or another outlet's
// re-blog): named under the story instead of a second card
function alsoHTML(x){
  var ids=D.dupGroups&&D.dupGroups[x.id];if(!ids||!ids.length)return"";
  var seen=new Set([x.s||x.d]),R=[];
  ids.forEach(function(id){var y=findFeed(id);if(!y)return;var k=y.s||y.d;if(!k||seen.has(k))return;seen.add(k);R.push(y)});
  if(!R.length)return"";
  return'<p class="trn"><b>Also covered by ('+R.length+')</b> '+R.slice(0,3).map(function(y){return'<a href="'+readHref(y)+'">'+esc(y.s||y.d||"")+"</a>"}).join(" · ")+(R.length>3?" · +"+(R.length-3)+" more":"")+"</p>";
}
/* ---------- video series ----------
   A channel posting a numbered series ("… | Road to Pro 1.6", "ToruńCAMERIMAGE 2026 | Day 7") fills a list with one
   series: from 3 videos of the same channel and series name, a list shows the newest one with the others folded
   under it ("Series · Road to Pro · 9 more videos"), nothing removed. A burst of unrelated videos from one channel
   (IndieWire's interviews of a day) is not a series and stays as it is. */
var SER_RE=/\s[|｜]\s*([^|｜]+?)\s*(?:(?:ep\.?|episode|part|pt\.?|vol\.?|#)\s*)?(\d+(?:\.\d+)?)\s*$/i;
var SER_GENERIC=/^(day|part|episode|ep|chapter|vol|volume|week|session|lesson|module)$/i;
function seriesOf(x){
  if(!x||x.m!=="v")return null;
  var t=String(x.t||""),src=x.s||x.d||"",m=SER_RE.exec(t);
  if(m&&!/^(?:19|20)\d\d$/.test(m[2])){// "| Camerimage 2026" is a year, not an episode
    var name=m[1].trim(),label=SER_GENERIC.test(name)?t.slice(0,m.index).trim():name;
    if(label)return{key:"s-"+norm(src)+"|"+norm(SER_GENERIC.test(name)?name:label),label:label};
  }
  // A show posted again and again under the same title ("🔴 Live: Pro Colorist AMA" every other week): its title
  // is the series (grouped only when the channel has 3 of them, like the numbered ones)
  var same=t.replace(/^[^\p{L}\p{N}]+/u,"").trim();
  return same?{key:"t-"+norm(src)+"|"+norm(same),label:same}:null;// norm keeps Chinese, Korean… (slug would drop them)
}
// list (newest first) → the same list with each series folded into its newest video (x._ser = {key, label, items})
function groupSeries(list){
  var cnt={},meta={};list.forEach(function(x){var s=seriesOf(x);if(s){cnt[s.key]=(cnt[s.key]||0)+1;if(!meta[s.key])meta[s.key]=s}});
  var keys=Object.keys(cnt).filter(function(k){return cnt[k]>=3});
  if(!keys.length)return list;
  var rep={},out=[];
  list.forEach(function(x){var s=seriesOf(x),k=s&&cnt[s.key]>=3?s.key:"";
    if(!k){out.push(x);return}
    if(!rep[k]){var c=Object.assign({},x);c._ser={key:k,label:meta[k].label,items:[]};rep[k]=c;out.push(c)}else rep[k]._ser.items.push(x)});
  return out;
}
// A filter that lets one video of each series through (blocks of a few picks: This week, Craft, Watch & listen)
// Product and firmware news (gear label, or a launch/update/price headline): at most one in each top block, so craft
// and interviews lead Trending now, This week and Craft & technique
var GEAR_NEWS=/\b(firmware|announc\w*|launch\w*|released?|pre-?orders?|price[sd]?|v\d+(?:\.\d+)+|update[sd]?|now shipping|available now)\b/i;
function isGearNews(x){return!!((x.tg&&x.tg.indexOf("gear")>-1)||(isTech(x)&&GEAR_NEWS.test(tt(x))))}
function gearCap(max){var n=0;return function(x){if(!isGearNews(x))return true;if(n>=max)return false;n++;return true}}
// Latest news quick filters (cinematography): [label, test]
function isCraftKind(x){return["Interview","BTS","Masterclass","Analysis"].indexOf(x.k)>-1}
var FEST_WORDS=/\b(festivals?|camerimage|cannes|venice|berlinale|sundance|tiff|telluride|awards?|nominat\w*|nominees|oscars?|baftas?|golden (?:globes?|frog|lion|bear)|winners?)\b/i;
var WF_DEF={all:["All",function(){return true}],craft:["Craft & Interviews",function(x){return isCraftKind(x)}],gear:["Gear & Tech",function(x){return!isCraftKind(x)&&(isTech(x)||isGearNews(x))}],fest:["Festivals",function(x){return x.k==="Awards"||FEST_WORDS.test(tt(x))}],media:["Video & Audio",function(x){return x.m==="v"||x.m==="a"}]};
function serOnce(){var seen=new Set();return function(x){var s=seriesOf(x);if(!s)return true;if(seen.has(s.key))return false;seen.add(s.key);return true}}
function serHTML(x){
  var S=x._ser;if(!S||!S.items.length)return"";
  return'<details class="ser"><summary><span class="ser-k">Series</span> <b>'+esc(S.label)+"</b> · "+esc(plural(S.items.length,"more video","more videos"))+'</summary><ol>'+S.items.map(function(y){var t=ft(y);return'<li><a href="'+readHref(y)+'">'+esc(tt(y))+'</a> <span class="na">'+esc(t?dm(new Date(t)):"")+"</span></li>"}).join("")+"</ol></details>";
}
function cardHTML(x){var p=pic(x);return'<article class="it card'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<h3>"+titleA(x)+"</h3>"+metaHTML(x,{pic:!!p,noSave:true})+"</article>"}
function latestLi(x){var t=ft(x);return"<li><time"+(t?' datetime="'+new Date(t).toISOString()+'" title="'+esc(utcStamp(t))+'"':"")+">"+esc(t?timeShort(t):"")+'</time><div><a href="'+readHref(x)+'">'+esc(tt(x))+'</a><span class="src">'+esc((x.s||x.d||"")+" · "+kindTxt(x))+"</span></div></li>"}
// Beside a story: the newest stories of its own stream. A cinematography story gets the cinematography front (no
// film press, no off-topic story, no podcast episode); a film press story gets the Film press tab
function justIn(skip){
  var x=everyAll().filter(function(y){return y.id===skip})[0],film=!!(x&&x.fz);
  var L=dedupeStories(everyAll().filter(function(y){return y.id!==skip&&y.m!=="a"&&(film?!!y.fz&&!(D.offFilm&&D.offFilm.has(y.id)):!y.fz&&!offTopic(y))}),D.dupMap,D.dupGroups).slice(0,10);
  return'<div><h2 class="box-h"><span>Just in</span><a href="'+(film?"#home-news":"#home")+'">All ›</a></h2><ol class="latest">'+L.map(latestLi).join("")+"</ol></div>";
}
function byDay(list,wide,at,extra,deco){
  var html="",last="";
  list.forEach(function(x,i){if(extra&&i===at){html+=extra;last=""}var t=ft(x),k=t?dayKey(t):"0";if(k!==last){html+='<h3 class="dayh">'+esc(t?dayLabel(t):"Date unknown")+"</h3>";last=k}var r=rowHTML(x,wide,false,4);html+=deco?deco(x,r):r});
  if(extra&&list.length<=at)html+=extra;
  return html;
}
// Film news block for a section: the newest general film stories of the same type (cat), or of every type
var FILM_NOTE="Directors, new films and the wider industry, from Film News. Not filtered for cinematography.";
function filmPanel(cat,n,ep){
  var L=dedupeStories(filmAll().filter(function(x){return!cat||inCat(x,cat)}),D.dupMap,D.dupGroups).slice(0,n||6);
  if(!L.length)return"";
  var href="#home-news";
  return'<section class="fnews" aria-label="News"><div class="blk-h"><h2><a href="'+href+'">News'+(cat?" · "+esc(filmCatLabel(cat)):"")+'</a></h2><a class="all" href="'+href+'">More ›</a></div><p class="blk-note">'+FILM_NOTE+"</p>"+L.map(function(x){return ep?epHTML(x):rowHTML(x,false,true)}).join("")+"</section>";
}

/* ---------- home: every stream (cinematography and the film press) ---------- */
function byTime(a,b){return ft(b)-ft(a)}
function uniq(L){var seen=new Set();return L.filter(function(x){if(!x||seen.has(x.id))return false;seen.add(x.id);return true})}
// Both streams together (Videos, Podcasts); Home: the same without podcast episodes
function everyAll(){return uniq(feedAll().concat(filmAll()).filter(function(x){return !(D.off&&D.off.has(x.id))&&!(D.dup&&D.dup.has(x.id))})).sort(byTime)}
// Home keeps the full Film News stream; the cinematography exclusion map is applied to its own blocks and sections.
// Latest news (cinematography) and the header's Newest strip share one list (12 Dec 2026): the strip used feedAll()
// (off-front ids, duplicates and Shorts included) while Latest news used homeAll() without them, so a story in Newest
// could be missing from Latest news. Both are this list now: the same stories, the same order, series grouped.
function latestFilm(){return groupSeries(dedupeStories(homeAll().filter(function(x){return!!x.fz&&!(D.offFilm&&D.offFilm.has(x.id))}),D.dupMap,D.dupGroups))}
function latestCine(){return groupSeries(dedupeStories(homeAll().filter(function(x){return!x.fz&&!offTopic(x)}),D.dupMap,D.dupGroups))}
function homeAll(){return dedupeStories(uniq(feedAll().concat(filmAll())).filter(function(x){return !(D.off&&D.off.has(x.id))&&!(D.dup&&D.dup.has(x.id))&&x.m!=="a"&&!isShortV(x)}).sort(byTime),D.dupMap,D.dupGroups)}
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
function onCine(x){return !(D.off && D.off.has(x.id))&&!(D.dup&&D.dup.has(x.id))}
function subList(p){
  // Apply the archive's current relevance decisions consistently to every cinematography section.
  var on=onCine;
  if(p==="cinematography")return homeAll().filter(function(x){return!x.fz&&on(x)});
  // Film News: the film press stream (data/film), minus republished copies
  if(p==="news")return homeAll().filter(function(x){return x.fz&&!(D.offFilm&&D.offFilm.has(x.id))});
  if(p==="tech")return feedAll().filter(function(x){return on(x)&&isTech(x)});
  if(p==="projects")return projectsAll().filter(on);
  if(p==="crafts")return homeAll().filter(function(x){return on(x)&&isCraft(x)});
  if(p==="reviews")return homeAll().filter(function(x){return on(x)&&isReview(x)});
  if(p==="boxoffice")return homeAll().filter(function(x){return on(x)&&isBox(x)});
  // Interviews with people about their work: gear interviews (firmware, kits) stay in Tech, award announcements out
  if(p==="interviews")return feedAll().filter(function(x){return on(x)&&inCat(x,p)&&!isShortV(x)&&vidOK(x,VID_INT)&&!/\b(firmware|gear kit|essential gear|honorees?|nominations?|line-?up)\b/i.test(tt(x))&&!(x.tg||[]).includes("gear")});
  if(p==="bts")return feedAll().filter(function(x){return on(x)&&inCat(x,p)&&!isShortV(x)&&vidOK(x,VID_BTS)});
  return feedAll().filter(function(x){return on(x)&&inCat(x,p)&&!isShortV(x)});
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
  F=dedupeStories(F,D.dupMap,D.dupGroups);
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
// Trending groups are built only from the gatherer's verified duplicate clusters (clv=2).
// Other single-source hot stories are supplied by topPicks() as a fallback, from the same selected stream.
function trending(F){
  var now=Date.now(),raw=new Map();
  // The visible feed removes duplicate copies. Rehydrate cluster members here so Trending can rank the shared story
  // and retain the links to other publishers without listing every copy twice.
  feedAll().forEach(function(x){raw.set(x.id,x)});
  (D.film||[]).forEach(function(x){if(x&&x.id&&!raw.has(x.id))raw.set(x.id,x)});
  var groups=[],seen=new Set();
  function recent(x){return x&&!x.old&&now-ft(x)>=0&&now-ft(x)<48*36e5}
  Object.keys(D.dupGroups||{}).forEach(function(repId){
    var ids=[repId].concat(D.dupGroups[repId]||[]),L=ids.map(function(id){return raw.get(id)}).filter(recent);
    if(L.length<2)return;
    // Select the representative in the active stream while keeping all duplicate sources in Related coverage.
    var leadPool=L;
    if(!leadPool.length)return;
    var sources=new Set(L.map(function(x){return x.s||x.d}));
    if(sources.size<2)return;
    var lead=leadPool.slice().sort(function(a,b){
      return(b.cr?1:0)-(a.cr?1:0)||(b.sc||0)-(a.sc||0)||(safeUrl(b.i)?1:0)-(safeUrl(a.i)?1:0)||(a.m==="v"?1:0)-(b.m==="v"?1:0)||ft(b)-ft(a)
    })[0];
    var age=(now-Math.max.apply(null,L.map(ft)))/36e5;
    var cine=L.some(function(x){return!x.fz}),film=L.some(function(x){return!!x.fz});
    var score=sources.size*4+(lead.sc||0)+(L.some(function(x){return x.n&&x.n.length})?2:0)+
      (age<6?3:age<24?1:0)+(safeUrl(lead.i)?1:0)+(cine&&film?3:0);
    groups.push({lead:lead,rest:L.filter(function(x){return x.id!==lead.id}),n:sources.size,score:score,streams:{cine:cine,film:film}});
    ids.forEach(function(id){seen.add(id)});
  });
  // Backwards-compatible clusters while the new duplicate map is still loading.
  F.forEach(function(x){
    if(!x.cl||x.clv!==2||seen.has(x.id)||!recent(x))return;
    var L=F.filter(function(y){return y.cl===x.cl&&y.clv===2&&recent(y)});
    if(L.length<2)return;
    var sources=new Set(L.map(function(y){return y.s||y.d}));
    if(sources.size<2)return;
    var rep=L.find(function(y){return y.cr})||L[0];
    groups.push({lead:rep,rest:L.filter(function(y){return y.id!==rep.id}),n:sources.size,score:sources.size*4+(rep.sc||0),streams:{cine:L.some(function(y){return!y.fz}),film:L.some(function(y){return!!y.fz})}});
    L.forEach(function(y){seen.add(y.id)});
  });
  return groups.sort(function(a,b){return b.score-a.score||ft(b.lead)-ft(a.lead)});
}
// The label of an awards alert above its headline ("Golden Globes · Nominations")
function awKick(html,c){return c.alert?html.replace(/<(h[23])>/,'<p class="awk">'+esc(c.alert.label)+"</p><$1>"):html}
// "Also covered by (N)": the other outlets of a cluster; the first three named, all of them behind a toggle
function trendNote(c){
  var seen=new Set([c.lead.s||c.lead.d]),R=c.rest.filter(function(x){var k=x.s||x.d;if(seen.has(k))return false;seen.add(k);return true});
  if(!R.length)return"";
  var a=function(x){return'<a href="'+readHref(x)+'">'+esc(x.s||x.d||"")+"</a>"};
  return'<p class="trn"><b>Also covered by ('+R.length+')</b> '+R.slice(0,3).map(a).join(" · ")+(R.length>3?' <details class="trn-more"><summary>+'+(R.length-3)+' more</summary>'+R.slice(3).map(a).join(" · ")+"</details>":"")+"</p>";
}
// Home, six blocks, no story twice: 1 Lead and 2 Trending (stories the most outlets covered in 48 hours), 3 Craft &
// Technique, 4 Latest wire (All / Cinematography / Film news, newest first by day), 5 DoP spotlight (the
// cinematographer named in the most stories this week, from the archive only), 6 Watch & Listen and Festivals.
var TREND_OFF=/\b(trump|white house|congress|senate|republicans?|democrats?|election|red carpet|what to watch|new to streaming|streaming this (week|month)|best (movies|films|shows|horror movies)( new)? (to stream|on netflix|streaming)|free (horror )?movies streaming|box office|taylor swift|women in entertainment|composers?|soundtrack|film score|original song)\b/i;
var WIRE=[["cine","Cinematography"],["film","Film News"]];
function dkey(x){return Math.floor((ft(x)+7*36e5)/864e5)}
function craftPick(F,used){
  var now=Date.now();
  return dedupeStories(F.filter(function(x){return!used.has(x.id)&&!x.fz&&x.m!=="a"&&!x.old&&now-ft(x)<7*864e5&&((x.tg&&x.tg.length)||["Interview","BTS","Masterclass","Analysis"].indexOf(x.k)>-1)&&!/\b(sale|deals?|discount|\d+% off|giveaway)\b/i.test(tt(x))}),D.dupMap,D.dupGroups)
    // Newest day first, then a story with a picture, then the most relevant: the block follows the week
    .sort(function(a,b){return dkey(b)-dkey(a)||(safeUrl(b.i)?1:0)-(safeUrl(a.i)?1:0)||(b.sc||0)-(a.sc||0)||ft(b)-ft(a)}).filter(serOnce()).filter(gearCap(1)).slice(0,4);
}
function spotPick(F,used){
  F=dedupeStories(F,D.dupMap,D.dupGroups);
  var now=Date.now(),c={};
  F.forEach(function(x){if(now-ft(x)<7*864e5&&onCine(x))(x.n||[]).forEach(function(n){(c[n]||(c[n]=[])).push(x)})});
  var best=Object.keys(c).sort(function(a,b){return c[b].length-c[a].length||ft(c[b][0])-ft(c[a][0])})[0];
  if(!best||c[best].length<2)return null;
  return{name:best,all:c[best],rest:c[best].filter(function(x){return!used.has(x.id)}).slice(0,3)};
}
function watchPick(used){
  var A=dedupeStories(everyAll(),D.dupMap,D.dupGroups),v=[],a=[],one=serOnce();
  A.forEach(function(x){if(used.has(x.id)||offTopic(x))return;if(v.length<4&&isVid(x)&&!isShort(x)){if(one(x))v.push(x)}else if(a.length<3&&(x.m==="a"||x.k==="Podcast"))a.push(x)});
  return{v:v,a:a};
}
function festStrip(){
  if(!D.fest)return"";
  var U=upList().filter(function(e){return e.dates!=="postponed"&&dayOf(e.start)&&(e.status==="now"||dayOf(e.end||e.start)>=new Date(Date.now()-864e5))}).sort(function(a,b){return ts(a.start)-ts(b.start)}).slice(0,4);
  if(!U.length)return"";
  return'<div class="hfest"><h3 class="box-h"><span>Festivals &amp; awards</span><a href="#festivals">All ›</a></h3><ol>'+U.map(function(e){var lu=e.lineup?'#festival-'+esc(e.id):"#festivals";return'<li><a href="'+lu+'"><b>'+esc(e.short||e.name)+'</b> <span class="yr">'+esc(e.year)+'</span></a><span class="hf-d">'+(function(){var tm=(D.times||{})[e.id+"-"+e.year];if(tm&&ts(tm.at)){var at=new Date(ts(tm.at));return esc(gmt7Date(at))+" · "+esc(gmt7Time(at))+" GMT+7 · "+esc(upWhen(e))}return esc((e.dates==="expected"?"≈ ":"")+fRange(e))+" · "+esc(upWhen(e))})()+"</span></li>"}).join("")+"</ol></div>";
}
function renderHome(){
  var F=homeAll();
  $("homePills").innerHTML=F.length?pillsHTML(""):"";
  var more=$("homeMore");
  var hide=function(){["hWeek","hCraft","hSpot","hWatch","wireTabs","wireFilt"].forEach(function(id){$(id).hidden=true})};
  if(!F.length){
    // While the first file loads: grey placeholders in the shape of the page (skeleton), not an empty page
    $("hero").innerHTML=loaded?'<p class="empty">'+(conn==="off"?"Could not load stories. Check your connection and reopen the page.":"No stories yet. The first gather run will bring them here.")+"</p>":'<div class="hskel" role="status" aria-label="Loading stories"><span class="sk-pic"></span><span class="sk-t"><span class="sk-l k"></span><span class="sk-l h"></span><span class="sk-l h"></span><span class="sk-l h s"></span><span class="sk-l"></span><span class="sk-l"></span><span class="sk-l"></span><span class="sk-l s"></span></span></div>';
    // The static snapshot of the newest stories (written at build time) stays until the data is here
    if(loaded)$("subs").innerHTML="";if(loaded)$("homeList").innerHTML="";$("trendHead").hidden=!!loaded;$("latestH").hidden=!!$("homeList").querySelector(".snap")?false:true;more.hidden=true;hide();
    // ...and the four stories under the lead keep their place with grey cards, so the snapshot below starts under
    // the fold and does not jump when the page fills (layout shift)
    if(!loaded)$("subs").innerHTML=new Array(5).join('<div class="it sub sk-sub" aria-hidden="true"><span class="sk-pic"></span><span class="sk-l"></span><span class="sk-l"></span><span class="sk-l s"></span></div>');
    return;
  }
  // The front's research stream and Film News stream stay distinct, but Trending can rank either or both.
  var Fc=F.filter(function(x){return!x.fz&&!offTopic(x)});
  var Q=Fc.filter(function(x){return!isLowQ(x)});
  // Film News items are judged by the Film News gate, not the cinematography exclusion map.
  var Tf=F.filter(function(x){return x.fz&&!(D.offFilm&&D.offFilm.has(x.id))&&!TREND_OFF.test(tt(x))&&!isLowQ(x)});
  // Use original cross-stream members for the hot-news pool: Home hides duplicate copies,
  // but a Cinematography copy remains discoverable when Film News owns its canonical representative.
  var rawTrend=uniq(feedAll().concat(D.film||[]));
  var trendCine=rawTrend.filter(function(x){return!x.fz&&!(D.off&&D.off.has(x.id))&&!offTopic(x)&&!isLowQ(x)});
  var trendFilm=rawTrend.filter(function(x){return!!x.fz&&!(D.offFilm&&D.offFilm.has(x.id))&&!TREND_OFF.test(tt(x))&&!isLowQ(x)});
  // One merged list (11 Dec 2026): cinematography and Film News together, no category filter
  var trendPool=trendCine.concat(trendFilm);
  var T=trending(trendPool),used=new Set();
  // Awards alerts first (data/award-alerts.json: nominations, line-ups, winners announced in the last three days),
  // at most three, each with the other outlets reporting it; then what is trending
  var byId=new Map(F.map(function(x){return[x.id,x]})),picks=[],inPick=new Set();
  // Award alerts no longer jump the queue (6 Dec 2026): Trending ranks by heat only; alerts keep the notifications
  [].forEach(function(a){
    if(picks.length>=3)return;
    var xs=(a.stories||[]).map(function(s){return byId.get(s.id)}).filter(function(x){return x&&!inPick.has(x.id)});
    if(!xs.length)return;
    xs.forEach(function(x){inPick.add(x.id)});
    picks.push({lead:xs[0],rest:xs.slice(1),n:new Set(xs.map(function(x){return x.s||x.d})).size,alert:a});
  });
  var tGear=gearCap(1);
  T.forEach(function(c){if(picks.length<5&&!inPick.has(c.lead.id)&&tGear(c.lead)){var r=c.rest.filter(function(x){return!inPick.has(x.id)});picks.push({lead:c.lead,rest:r,n:c.n});inPick.add(c.lead.id);r.forEach(function(x){inPick.add(x.id)})}});
  // 1–2: fewer than 5 stories covered by several outlets: the best-ranked single stories of the last days fill the rest
  if(picks.length<5)topPicks(trendPool.filter(function(x){return x.m!=="a"})).forEach(function(x){if(picks.length<5&&!picks.some(function(c){return c.lead.id===x.id||c.rest.some(function(y){return y.id===x.id})}))picks.push({lead:x,rest:[],n:1})});
  picks.forEach(function(c){used.add(c.lead.id);c.rest.forEach(function(x){used.add(x.id)})});
  $("trendHead").hidden=!F.length;
  if(picks.length){
    var lead=picks[0];
    $("hero").innerHTML=awKick(heroHTML(lead.lead),lead).replace(/<\/div><\/article>$/,trendNote(lead)+"</div></article>");
    $("subs").innerHTML=picks.slice(1).map(function(c){return awKick(subHTML(c.lead),c).replace(/<\/div><\/article>$/,trendNote(c)+"</div></article>")}).join("");
  }else{$("hero").innerHTML=trendPool.length?'<p class="empty">No hot stories in this stream yet.</p>':'<p class="empty">No stories in this stream yet.</p>';$("subs").innerHTML="";}
  // This week in cinematography: five craft stories of the last 7 days (interviews, BTS, masterclasses, analysis, or
  // naming a cinematographer), newest first (ranked by relevance the same five stayed all week), none already on the page
  var now7=Date.now()-7*864e5;
  var Wk=dedupeStories(Q.filter(function(x){return!used.has(x.id)&&x.m!=="a"&&!x.old&&ft(x)>now7&&(["Interview","BTS","Masterclass","Analysis"].indexOf(x.k)>-1||(x.n&&x.n.length))}),D.dupMap,D.dupGroups).sort(function(a,b){return ft(b)-ft(a)}).filter(serOnce()).filter(gearCap(1)).slice(0,5);
  Wk.forEach(function(x){used.add(x.id)});
  $("hWeek").hidden=Wk.length<3;
  $("hWeekList").innerHTML=Wk.map(function(x){return'<li data-ft="'+ft(x)+'"><a href="'+readHref(x)+'">'+esc(tt(x))+'</a><span class="wk-m">'+esc(x.s||x.d||"")+(x.n&&x.n.length?" · "+esc(x.n[0]):"")+"</span></li>"}).join("");
  // 3: craft and technique
  var C=craftPick(Q,used);C.forEach(function(x){used.add(x.id)});
  $("hCraft").hidden=!C.length;
  $("hCraftList").innerHTML=C.map(cardHTML).join("");
  // 5: DoP spotlight (counts and latest story from the archive statistics; nothing written about the person)
  var S=spotPick(everyAll(),used);
  if(S){S.rest.forEach(function(x){used.add(x.id)});var k=slug(S.name);
    $("hSpotBody").innerHTML='<div class="sp-h"><h3><a href="#dop-'+esc(k)+'">'+esc(S.name)+"</a></h3></div>"+'<p class="sp-n">Named in '+esc(plural(S.all.length,"story","stories"))+' in the last 7 days</p><div class="sp-st">'+dopStatLine(k)+"</div>"+(S.rest.length?'<ol class="latest">'+S.rest.map(latestLi).join("")+"</ol>":"")+'<a class="sp-more" href="#dop-'+esc(k)+'">All coverage ›</a>';
  }
  $("hSpot").hidden=!S;
  // 6: watch & listen, festivals
  var W=watchPick(used);W.v.concat(W.a).forEach(function(x){used.add(x.id)});
  var fs=festStrip();
  $("hWatchBody").innerHTML=(W.v.length?'<div class="hw-v">'+W.v.map(function(x){var th=thumbOf(x);return'<article class="hw"><a class="vthumb" href="#videos-'+esc(x.id)+'" aria-label="Watch: '+esc(tt(x))+'">'+(th?'<img src="'+esc(th)+'" alt="" loading="lazy" decoding="async" width="480" height="270" referrerpolicy="no-referrer">':"")+'<span class="vplay">'+PLAY_SVG+'</span></a><div class="vsrc">'+esc(x.s||x.d||"")+'</div><h3><a href="#videos-'+esc(x.id)+'">'+esc(tt(x))+"</a></h3></article>"}).join("")+"</div>":"")+'<div class="hw-side">'+(W.a.length?'<div class="hw-a"><h3 class="box-h"><span>Listen</span><a href="#podcasts">Podcasts ›</a></h3>'+W.a.map(epHTML).join("")+"</div>":"")+fs+"</div>";
  $("hWatch").hidden=!(W.v.length||W.a.length||fs);
  // 4: the latest wire, every story, newest first
  if(ui.wire!=="film")ui.wire="cine";
  // Film press: the film stream in film mode (politics, gossip, reality TV, promotions left out: D.offFilm)
  // Latest news is the complete list (11 Dec 2026): a story shown in Trending, This week, Craft, the spotlight or
  // Watch & listen is listed here too
  var L=ui.wire==="film"?latestFilm():latestCine();
  $("wireTabs").hidden=false;
  $("wireTabs").innerHTML=WIRE.map(function(w){return'<button type="button" data-wire="'+w[0]+'" aria-pressed="'+(ui.wire===w[0])+'">'+w[1]+"</button>"}).join("");
  $("latestH").hidden=false;
  // Cinematography: quick filters and order (6 Dec 2026). Craft first keeps the days and puts interviews, BTS,
  // masterclasses and analysis first within each day
  var wf=$("wireFilt"),cine=ui.wire==="cine";
  if(cine){
    if(!WF_DEF[ui.wf])ui.wf="all";if(ui.ws!=="craft")ui.ws="new";
    L=L.filter(WF_DEF[ui.wf][1]);
    if(ui.ws==="craft")L=L.slice().sort(function(a,b){return dkey(b)-dkey(a)||(isCraftKind(b)?1:0)-(isCraftKind(a)?1:0)||ft(b)-ft(a)});
  }
  if(ui.unread)L=L.filter(function(x){return!isRead(x.id)});
  // The filter row was removed from Home (6 Dec 2026): too much above the news
  wf.hidden=true;ui.wf="all";ui.ws="new";ui.unread=false;
  if(0)wf.innerHTML=(cine?'<div class="chips" role="group" aria-label="Latest news: filter">'+Object.keys(WF_DEF).map(function(k){return'<button type="button" class="chip" data-wf="'+k+'" aria-pressed="'+(ui.wf===k)+'">'+WF_DEF[k][0]+"</button>"}).join("")+"</div>":"<span></span>")+'<div class="wf-r">'+(cine?'<div class="seg" role="group" aria-label="Latest news: order"><button type="button" data-ws="new" aria-pressed="'+(ui.ws==="new")+'">Newest</button><button type="button" data-ws="craft" aria-pressed="'+(ui.ws==="craft")+'">Craft first</button></div>':"")+'<button type="button" class="chip" data-unread="1" aria-pressed="'+!!ui.unread+'">Unread only</button></div>';
  ui.homeN=L.length;
  $("homeList").innerHTML=L.length?byDay(L.slice(0,ui.lim),true):'<p class="empty">'+(ui.unread?"You have opened every story here.":ui.wire==="cine"&&ui.wf!=="all"?"No stories of this kind in the latest news.":"No stories here yet.")+"</p>";
  var older=olderKeysFor(ui.r);
  if(L.length>ui.lim){more.hidden=false;more.disabled=false;more.textContent="Show more"}
  else if(older.length){more.hidden=false;more.disabled=olderLoading(ui.r,older[0]);more.textContent=more.disabled?"Loading…":"Load stories from "+dm(new Date(older[0]+"T12:00:00"))}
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
  // "Wraps Stalin Epic 'Kamo'" is the end of a shoot; "Wraps His Trilogy And Shines A Light…" is not
  if(/\b(wraps?|wrapped)\b(?! (?:up|party|his|her|their|its|a\b|an\b|the (?:year|season|series|trilogy|festival)|trilogy|season|year|career))|\bin post\b|post-?production|enters post/i.test(t))return"post";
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
var SUB_NOTE={projects:"announced, in pre-production, shooting or in post · notable directors and cinematographers",cinematography:"cinematography stories only",news:"Film News, newest first",crafts:"editing, sound, VFX and production design",reviews:"reviews and criticism",boxoffice:"box office and the market"};
function listSource(r){
  var F=feedAll();
  if(r.v==="latest"&&!r.p)return homeAll().filter(onCine);
  if(r.v==="latest"&&r.p)return subList(r.p);
  if(r.v==="tech")return F.filter(function(x){return onCine(x)&&isTech(x)});
  if(r.v==="watch"){var as=ui.waw?awardSlugs():null;return F.filter(function(x){return onCine(x)&&x.n&&x.n.length&&(!as||x.n.some(function(n){return as.indexOf(slug(n))>-1}))})}
  if(r.v==="dop")return everyAll().filter(function(x){return onCine(x)&&(x.n||[]).some(function(n){return slug(n)===r.p})});
  return F;
}
function chipsHTML(list,cur,attr,counts){return[ALL].concat(list).map(function(s){return'<button type="button" class="chip" '+attr+'="'+esc(s)+'" aria-pressed="'+(s===cur)+'">'+esc(s===ALL?ALL:(LANG[s]||s))+'<span class="n">'+(s===ALL?counts._all:(counts[s]||0))+"</span></button>"}).join("")}
function renderList(r){
  var base=dedupeStories(listSource(r),D.dupMap,D.dupGroups),title="",sub="",info="";
  if(r.v==="dop")base=dedupeSameSource(base); // last safety net: one outlet's copies the index has not marked yet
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
  if(r.v==="latest"){title=r.p?{masterclasses:"Masterclasses",bts:"Behind the Scenes"}[r.p]||pillLabel(r.p):"All stories";sub=r.p?SUB_NOTE[r.p]||"":"cinematography and Film News, newest first"}
  else if(r.v==="tech"){
    title="Tech";sub="cameras, lenses, lighting, color, film stock, movement and new gear";
    var tc={};base.forEach(function(x){TECH_TAGS.forEach(function(t){if(techMatch(x,t[0]))tc[t[0]]=(tc[t[0]]||0)+1})});
    if(ui.tg!=="all"&&!tc[ui.tg])ui.tg="all";
    // Automatic gear labels are not shown (they were too often wrong): the Tech list is one list
    ui.tg="all";$("techChips").innerHTML="";
    var gear=ui.tg==="all"&&!ui.lq?base.filter(function(x){return techMatch(x,"gear")&&safeUrl(x.i)}).slice(0,4):[];
    if(gear.length)info='<h2 class="gearh">New gear</h2><div class="cards">'+gear.map(cardHTML).join("")+"</div>";
    base=base.filter(function(x){return techMatch(x,ui.tg)});
  }
  else if(r.v==="watch"){
    title="Watchlist";sub="stories that mention a tracked cinematographer";ensureScopeData();renderWatchPanel();
    // "Award season": stories naming a nominee or winner of a camera prize whose festival or awards is under way
    var nAw=awardSlugs().length;if(!nAw)ui.waw=false;
    if(ui.waw)sub="stories that mention a nominee or winner of a camera prize in this award season";
    if(nAw)info='<div class="folbar">'+(nAw?'<button type="button" class="chip" id="wAw" aria-pressed="'+!!ui.waw+'">Award season<span class="n">'+nAw+"</span></button>":"")+"</div>";
  }
  else{
    var name=findName(r.p);
    title=name||"Cinematographer";
    var w=wlNames().filter(function(x){return slug(x.name)===r.p})[0];
    if(w){var nc=D.fstate&&D.fstate.nameChecked?D.fstate.nameChecked[w.id]:"";var ig=/^Instagram @([A-Za-z0-9._]+)$/.exec(w.note||"");info='<div class="infobox"><div><b>Tracked cinematographer</b>'+(w.fav?' · <span class="fav">★ Favourite</span>':"")+(ig?' · <a href="https://www.instagram.com/'+esc(ig[1])+'/" target="_blank" rel="noopener noreferrer">Instagram @'+esc(ig[1])+" ↗</a>":"")+(w.hints&&w.hints.length?' · <span class="mute">Other spellings: '+esc(hintTxt(w))+"</span>":"")+(w.note&&!ig?' · <span class="mute">'+esc(w.note)+"</span>":"")+"</div>"+(nc?"<div>Last searched in the news: "+esc(when(ts(nc)))+"</div>":"<div>Not searched yet: the next gather run will look for this name first.</div>")+dopStatLine(r.p)+'<div style="margin-top:6px"><button type="button" class="wbtn" data-prof="'+esc(r.p)+'" aria-haspopup="dialog">Filmography &amp; awards</button></div>'+(G.admin?'<div style="margin-top:6px"><a class="wbtn quiet" href="'+esc(issueUrl("remove",w.name))+'" target="_blank" rel="noopener noreferrer">Remove from watchlist</a></div>':"")+"</div>"}
    else if(name){info=G.admin?'<div class="infobox"><div><b>Not tracked yet.</b> Add the name to have the gatherer search the news for it every few hours.</div><div style="margin-top:6px"><a class="wbtn" href="'+esc(issueUrl("add",name))+'" target="_blank" rel="noopener noreferrer">+ Add to watchlist</a> <span class="sm">Opens a pre-filled GitHub issue; click Create.</span></div></div>':'<div class="infobox"><div>Stories that mention this cinematographer. The name is not on the tracked list, so only stories found for other reasons appear here.</div></div>'}
    if(name&&w)info+=awLine(w);
    // Books by or about this cinematographer (data/books.json, loaded now if it was not: the page draws again then)
    info+=dopBooksHTML(r.p,name,function(){if(ui.r&&ui.r.v==="dop"&&ui.r.p===r.p)renderList(ui.r)});
    $("listFest").innerHTML=dopFestHTML(r.p);
    // Tabs by medium, the archive count (dop-stats.json) and the labels of the stories (links to the hubs)
    var DT=[["all","All"],["text","Articles"],["video","Videos"],["audio","Podcasts"]],dm_=function(x,t){return t==="all"||(t==="video"?x.m==="v":t==="audio"?(x.m==="a"||x.k==="Podcast"):x.m!=="v"&&x.m!=="a"&&x.k!=="Podcast")};
    if(!DT.some(function(t){return t[0]===ui.dtab}))ui.dtab="all";
    var tgc={};base.forEach(function(x){(x.tg||[]).forEach(function(t){if(TECH_LABEL[t]&&t!=="dop")tgc[t]=(tgc[t]||0)+1})});
    var tgs=Object.keys(tgc).sort(function(a,b){return tgc[b]-tgc[a]});
    // the archive line once: a tracked name has it in its box already
    info+=(name&&!w?'<div class="dop-st">'+dopStatLine(r.p)+"</div>":"")+'<div class="chips dop-tabs" role="group" aria-label="Show">'+DT.map(function(t){var n=base.filter(function(x){return dm_(x,t[0])}).length;return n||t[0]==="all"?'<button type="button" class="chip" data-dtab="'+t[0]+'" aria-pressed="'+(ui.dtab===t[0])+'">'+t[1]+'<span class="n">'+n+"</span></button>":""}).join("")+"</div>";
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
  var shown=groupSeries(list);ui.listN=shown.length;
  $("listBody").innerHTML=list.length?byDay(shown.slice(0,ui.lim),true,8,fp,deco):'<p class="empty">'+(loaded?(r.v==="dop"?"No stories about this name in the days loaded.":r.v==="tech"?"No technical stories in the days loaded yet: gear outlets are read every few runs.":r.v==="film"?(D.film===null?"Loading news…":"No film news yet."):"No stories of this type in the days loaded."):"Loading stories…")+"</p>"+(list.length?"":fp);
  var more=$("listMore"),older=olderKeysFor(r);
  if(shown.length>ui.lim){more.hidden=false;more.disabled=false;more.textContent="Show more"}
  else if(older.length){more.hidden=false;more.disabled=olderLoading(r,older[0]);more.textContent=more.disabled?"Loading…":"Load stories from "+dm(new Date(older[0]+"T12:00:00"))}
  else more.hidden=true;
}
// Film press archive: older days of data/film/days not loaded yet (the days latest.json no longer covers in full)
function filmView(r){return(r.v==="home"&&ui.wire==="film")||(r.v==="latest"&&r.p==="news")}
function olderFilmKeys(){
  if(!D.filmIdx||!Array.isArray(D.filmIdx.days))return[];
  var lim=D.filmOldest?vnDayOf(D.filmOldest):"";
  return D.filmIdx.days.map(function(d){return d[0]}).filter(function(k){return!D.filmDays[k]&&(!lim||k<=lim)}).sort().reverse();
}
function olderKeysFor(r){return filmView(r)?olderFilmKeys():olderDayKeys()}
function loadOlderFor(r,k){return filmView(r)?loadFilmDay(k):loadDay(k)}
function olderLoading(r,k){return filmView(r)?filmDayLoading(k):!!dayPromises[k]}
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

export { latestFilm, latestCine, filmKeys, xfmtHTML, isLowQ, genPic, projStage, projectsAll, trending, STAGES, byTime, uniq, everyAll, homeAll, isReview, isBox, isCraft, subList, isNotable, newestNotable, arrive, pic, readHref, titleA, srcA, origHTML, metaHTML, heroHTML, subHTML, leadHTML, rowHTML, cardHTML, latestLi, justIn, byDay, FILM_NOTE, filmPanel, topPicks, renderHome, listSource, chipsHTML, renderList, olderDayKeys, vnDayOf, loadDay, isTech, techMatch, techTagsTxt, olderKeysFor, loadOlderFor, seriesOf, groupSeries };
