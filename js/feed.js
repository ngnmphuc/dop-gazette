import { storyImages } from "./thumbnails.js";
// feed.js: Story cards and rows, the home page, Latest and its filters, Tech, Film News lists.
// ES module, loaded by index.html without a build step.
import { pillarOf, filmNewsTabOf, tvNewsTabOf } from "./filmpillars.js";
import { seriesIndex, tvOf } from "./tvcore.js";
import { pillKey, findFeed, loadFilmDay, filmDayLoading, $, norm, LS, loadErrHTML, ALL, CATS, D, G, LANG, PLAY_SVG, TECH_LABEL, TECH_TAGS, catHref, catLabel, catOfItem, conn, dayKey, dayLabel, dayPromises, dm, dmy, ensureScopeData, esc, feedAll, fhay, filmAll, fresh, ft, getJSON, hm, host, inCat, isPill, pillPart, kindTxt, loaded, nk, pillLabel, plural, safeUrl, slug, timeShort, ts, tt, tx, ui, when, offTopic, fmtTag, utcStamp, isRead } from "./state.js";
import { cineVerdict, gateContext, isDeath, oneAwardEach, oneDeathEach } from "./cinegate.js";
import { catsPresent, filmCatLabel, pillsHTML } from "./router.js";
import { dedupeStories, dedupeSameSource } from "./dedupe.js";
import { awardSlugs, findName, renderWatchPanel, wlNames } from "./watchlist.js";
import { dayOf, fRange, festCard, festList, prizeRows, tierHTML, upList, upWhen, gmt7Date, gmt7Time } from "./festivals.js";
import { epHTML, isShort, isVid, thumbOf } from "./media.js";
import { dopPage } from "./dop.js";


/* ---------- story blocks ---------- */
function arrive(id){return(fresh.has(id)?" arrive":"")+(isRead(id)?" seen":"")}
// Local artwork remains available when a publisher blocks remote images.
function genPic(x){
  var s=String(x.s||x.d||host(x.u)||"DoP Gazette").replace(/ ↗$/,""),h=0;
  for(var i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))%360;
  return '<span class="gen" style="--gh:'+h+'" aria-hidden="true"><span class="gen-s">'+esc(s.slice(0,50))+'</span></span>';
}
function pic(x,big){
  var ids=D.dupGroups?.[x.id]||[];
  var related=(Array.isArray(x.relatedSources)?x.relatedSources:[]).concat(Array.isArray(ids)?ids.map(findFeed):[]);
  var images=storyImages(x,x.m==="v"?thumbOf(x):x.i,related), img=images.shift();
  var md=x.m==="v"?'<span class="md">'+PLAY_SVG+" Video</span>":x.m==="a"?'<span class="md">Podcast'+(x.du?" · "+esc(x.du):"")+"</span>":"";
  var art=genPic(x);
  var next=images.length?' data-next="'+esc(JSON.stringify(images))+'"':"";
  var inner=img?'<img src="'+esc(img)+'" alt="" '+(x.m==="a"?'width="300" height="300"':'width="640" height="360"')+' loading="'+(big?"eager":"lazy")+'"'+(big?' fetchpriority="high"':"")+next+' decoding="async" referrerpolicy="no-referrer">':art;
  return '<a class="pic'+(x.m==="a"?" sq":"")+(img?"":" g")+'" href="'+readHref(x)+'" tabindex="-1" aria-hidden="true"'+(img?' data-gen="'+esc(art)+'"':"")+">"+inner+md+"</a>";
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
// The kicker of a cinematography story names the tab it is under (js/cinegate.js), not the gatherer's first guess
var KICK={case_studies:["Case study","case-studies"],interviews:["Interview","interviews"],gear_optics:["Gear & Optics","gear-optics"],workflow_color:["Film & Color","film-color"],societies_festivals:["Societies & Honors","societies"]};
var FKICK={production:["Production","production"],craft:["Craft & BTS","film-crafts"],interviews:["Interview","film-interviews"],festivals:["Festivals","film-festivals"],criticism:["Criticism","criticism"],industry:["Industry News","industry-news"]};
var CTKICK={case_studies:["Case Study","tv-case-studies"],interviews:["Interview","tv-talks"],gear_optics:["Gear & Optics","tv-gear"],workflow_color:["Film & Color","tv-color"],societies_festivals:["Societies & Honors","tv-societies"]};
var TKICK={production:["Production","tv-production"],craft:["Craft & BTS","tv-crafts"],interviews:["Interview","tv-interviews"],festivals:["Awards","tv-awards"],criticism:["Criticism","tv-criticism"]};
function kick(x){if(x.m==="a"||x.k==="Podcast")return null;if(isTv(x)){var tk=tvCine(x)?CTKICK[verdict(x).pillar]||["Cinematography","tv"]:TKICK[tvTopic(x)];return tk?[tk[0],tk[1],1]:null}if(x.fz&&!inCine(x))return FKICK[filmTopic(x)]||null;var v=verdict(x);return v.keep?v.topic==="projects"?FKICK.production:KICK[v.pillar]||null:null}
function kickTxt(x){var k=kick(x);return k?k[0]+(x.m==="v"?" · Video":""):kindTxt(x)}
function kickHref(x){var k=kick(x);return k?"#home-"+k[1]:catHref(catOfItem(x))}
function articleSummaryHTML(x){
  if((x.m&&x.m!=="t")||!D.articleSummaries)return"";
  var summary=D.articleSummaries.get(safeUrl(x.u).trim());
  if(!summary)return"";
  var caption=String(x.x||x.xe||"").trim();
  var source=caption?'<details class="mtrans"><summary class="mtrans-btn">Caption</summary><div class="mtrans-body" dir="auto">'+esc(caption)+'</div></details>':"";
  return '<details class="msum article-summary"><summary class="msum-btn">Summaries <span class="msum-src">Caption</span></summary><div class="msum-body"><div class="msum-tldr" lang="en">'+esc(summary)+'</div>'+source+'</div></details>';
}
function metaHTML(x,opt){
  opt=opt||{};
  var t=ft(x),film=!!x.fz&&!inCine(x);
  var names=(x.n||[]).slice(0,3).map(function(n){return'<a class="nm" href="#dop-'+slug(n)+'">'+esc(n)+"</a>"}).join(", ");
  return'<div class="meta"><a class="k" href="'+(film&&!kick(x)?"#home-news":kickHref(x))+'">'+(kick(x)&&kick(x)[2]?'<span class="fzp">TV Series · </span>':film?'<span class="fzp">Film News · </span>':"")+esc(kickTxt(x))+"</a>"+srcA(x)+(fmtTag(x)&&x.m!=="v"&&x.m!=="a"?'<span class="fmt">'+fmtTag(x)+"</span>":"")+(t?'<time datetime="'+new Date(t).toISOString()+'" title="'+esc((ts(x.p)?"Published ":"Collected ")+utcStamp(t)+(x.pd==="url"?" (date from the article's URL)":ts(x.p)?"":" (publication date unknown)"))+'">'+esc(timeShort(t))+"</time>":"")+(x.du&&x.m==="a"&&!opt.pic?"<span>"+esc(x.du)+"</span>":"")+(x.te?'<span title="'+esc("Original: "+x.t)+'">Translated from '+esc(LANG[x.tr]||LANG[x.l]||x.tr||x.l)+"</span>":x.l&&x.l!=="en"?"<span>"+esc(LANG[x.l]||x.l)+"</span>":"")+(x.old?"<span>Older story</span>":"")+(!ts(x.p)&&x.nd?'<span title="The source gave no publication date; the time shown is when it was collected">Date unknown</span>':"")+(names?"<span>"+names+"</span>":"")+xfmtHTML(x)+"</div>"+articleSummaryHTML(x);
}
function heroHTML(x){var p=pic(x,true);return'<article class="it hero'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><h2>"+titleA(x)+"</h2>"+origHTML(x)+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+"</div></article>"}
function subHTML(x){var p=pic(x);return'<article class="it sub'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><h3>"+titleA(x)+"</h3>"+metaHTML(x,{pic:!!p,noSave:true})+"</div></article>"}
function leadHTML(x){var p=pic(x);return'<article class="it lead'+(p?"":" noimg")+arrive(x.id)+'">'+p+"<h3>"+titleA(x)+"</h3>"+origHTML(x)+(tx(x)?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+"</article>"}
// lv: the heading level of the headline (4 under a date heading, 3 elsewhere)
function rowHTML(x,wide,noSnip,lv){var p=pic(x),h="h"+(lv||3);return'<article class="it row'+(wide?" wide":"")+(p?"":" noimg")+arrive(x.id)+'">'+p+"<div><"+h+">"+titleA(x)+"</"+h+">"+origHTML(x)+(tx(x)&&!noSnip?'<p class="x">'+esc(tx(x))+"</p>":"")+metaHTML(x,{pic:!!p})+serHTML(x)+alsoHTML(x)+"</div></article>"}
// The copies of a story marked as duplicates (offfront.json duplicateGroups or clustered relatedSources):
// shown as a compact expandable "+N related" toggle under the canonical lead
function alsoHTML(x){
  var ids=D.dupGroups&&D.dupGroups[x.id],rel=Array.isArray(x.relatedSources)?x.relatedSources:[];
  if((!ids||!ids.length)&&!rel.length)return"";
  var seen=new Set([x.s||x.d,x.u||""]),R=[];
  rel.forEach(function(y){if(!y)return;var k=y.u||y.id||y.s||y.d;if(!k||seen.has(k))return;seen.add(k);R.push(y)});
  if(ids&&ids.length)ids.forEach(function(id){var y=findFeed(id);if(!y)return;var k=y.u||y.s||y.d;if(!k||seen.has(k))return;seen.add(k);R.push(y)});
  if(!R.length)return"";
  return'<details class="trn rel-more"><summary>+'+R.length+' related</summary><span class="rel-links">'+R.map(function(y){var href=y.id&&findFeed(y.id)?readHref(findFeed(y.id)):safeUrl(y.u)||"#";var ext=href.indexOf("http")===0?' target="_blank" rel="noopener noreferrer"':"";var tag=y.m==="v"?" [Video]":y.m==="a"?" [Audio]":"";return'<a href="'+esc(href)+'"'+ext+'>'+esc((y.s||y.d||"Source")+tag)+"</a>"}).join(" · ")+"</span></details>";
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
function latestFilm(){return groupSeries(filmNews())}
function latestCine(){return groupSeries(cineAll())}
function homeAll(){return memo("home",function(){return oneDeathEach(dedupeStories(uniq(feedAll().concat(filmAll())).filter(function(x){return !(D.off&&D.off.has(x.id))&&!(D.dup&&D.dup.has(x.id))&&x.m!=="a"&&!isShortV(x)}).filter(function(x){return x.fz||!isDeath(x)||verdict(x).keep}).sort(byTime),D.dupMap,D.dupGroups))})}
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
// What a cinematography story is about, or why it is left out (js/cinegate.js: one set of rules for the pages and the gather)
var GATE={sig:null,ctx:{},memo:new Map(),film:{}};
function gateCtx(){
  var w=D.wl&&D.wl.names||null,f=D.fest||null;
  if(GATE.w!==w||GATE.f!==f||!GATE.sig){GATE.w=w;GATE.f=f;GATE.sig=1;GATE.ctx=gateContext(f,D.wl);GATE.memo=new Map()}
  return GATE.ctx;
}
function verdict(x){
  var c=gateCtx(),v=GATE.memo.get(x.id);
  if(!v){v=cineVerdict(x,c);GATE.memo.set(x.id,v)}
  return v;
}
function onCine(x){return !(D.off && D.off.has(x.id))&&!(D.dup&&D.dup.has(x.id))&&(!!x.fz||verdict(x).keep)}
// Everything about cinematography: its own stream, and a film-press story that names a cinematographer or cinematography
// A story stands in one part only (24 Dec 2026): a film paper's piece on how a film was shot is Cinematography; a
// cinematographer taking on a new film is Film News, Production
function inCine(x){var v=verdict(x);return v.keep&&v.topic!=="projects"&&(x.fz?!!v.people&&!isDeath(x):!offTopic(x))}
// Television (27 Dec 2026): a story about a series, a TV movie or television's own awards stands in the third part only
var TVX={src:null,ix:null,list:[],memo:new Map()};
function tvSeries(){if(TVX.src!==D.tv||!TVX.ix){TVX={src:D.tv,list:D.tv&&D.tv.series||[],memo:new Map()};TVX.ix=seriesIndex(TVX.list)}return TVX.list}
// Filed under television by a trade paper's own TV section, or read as television by the smart filter (27 Dec 2026)
function tvDesk(x){return x.ai&&x.ai.tv!==undefined?!!x.ai.tv:x.sec==="tv"}
function storyTv(x){tvSeries();var v=TVX.memo.get(x.id);if(v===undefined)TVX.memo.set(x.id,v=tvOf({title:tt(x),original:x.t,audio:x.m==="a"},TVX.ix)||(tvDesk(x)?{k:"",t:"",fmt:"series"}:null));return v}
function tvTopic(x){return inCine(x)||(x.m==="a"&&!x.fz)||(x.ai&&x.ai.tv&&x.ai.c)?"cinematography":filmTopic(x)}
// Industry News is one subject for cinema and television, under Film News
// (what the TV desks report stays on the television side, the business of television included)
function isTv(x){return!!storyTv(x)&&(tvDesk(x)||inCine(x)||filmTopic(x)!=="industry")}
function tvAll(){return memo("tv",function(){
  var pods=feedAll().filter(function(x){return x.m==="a"&&onCine(x)});
  return uniq(oneDeathEach(homeAll().filter(function(x){return x.fz?!(D.offFilm&&D.offFilm.has(x.id)):inCine(x)||newFilm(x)}),1).concat(pods).filter(isTv)).sort(byTime);
})}
// The two sides of television: how it is shot (Cinematography) and the rest (News)
function tvCine(x){return tvTopic(x)==="cinematography"}
function latestTv(){return groupSeries(subList("tv"))}
function latestTvNews(){return groupSeries(subList("news-tv"))}
function cineAll(){return memo("cine",function(){return oneAwardEach(homeAll().filter(function(x){return inCine(x)&&!isTv(x)}),gateCtx(),function(x){return verdict(x).topic==="awards"})})}
function newFilm(x){var v=verdict(x);return!x.fz&&v.keep&&v.topic==="projects"&&!offTopic(x)}
function filmNews(){return memo("film",function(){return oneDeathEach(homeAll().filter(function(x){return x.fz?!(D.offFilm&&D.offFilm.has(x.id))&&!inCine(x)&&!isTv(x):newFilm(x)&&!isTv(x)}),1)})}
// Lists built once per data state: Home asks for them many times (tabs, blocks, the header's strip)
var MEMO={};
function memo(k,f){
  var sig=[D.tv,D.flatest,D.film,D.off,D.offFilm,D.dup,D.dupMap,D.wl,D.fest,Object.keys(D.fdays||{}).length,D.flatest&&D.flatest.length,D.film&&D.film.length],m=MEMO[k];
  if(m&&m.sig.every(function(v,i){return v===sig[i]}))return m.v;
  var v=f();MEMO[k]={sig:sig,v:v};return v;
}
// The subject of a Film News story: what the index decided from the source or the lead, else the headline and address
function filmTopic(x){
  if(D.pillars&&D.pillars[x.id])return D.pillars[x.id];
  if(GATE.film[x.id]!==undefined)return GATE.film[x.id];
  return GATE.film[x.id]=!x.fz?"production":pillarOf({title:tt(x),original:x.t,url:safeUrl(x.u)}).pillar;
}
function subList(p){
  return memo("sub-"+p,function(){
    if(p==="cinematography")return cineAll();
    if(p==="news")return filmNews();
    if(p==="tv")return tvAll().filter(tvCine);
    if(p==="news-tv")return tvAll().filter(function(x){return!tvCine(x)});
    var k=pillKey(p);
    if(pillPart(p)==="tvc")return tvAll().filter(function(x){return tvCine(x)&&(verdict(x).pillar||"case_studies")===k});
    if(pillPart(p)==="tvn")return tvAll().filter(function(x){return!tvCine(x)&&tvNewsTabOf(x,filmTopic(x))===k});
    if(pillPart(p)==="film")return filmNews().filter(function(x){return filmNewsTabOf(x,filmTopic(x))===k});
    // Podcast episodes about cinematography are interviews too: Home's stream leaves them out, this tab does not
    var pods=k==="interviews"?feedAll().filter(function(x){return x.m==="a"&&onCine(x)&&verdict(x).pillar===k&&!isTv(x)}):[];
    return uniq(cineAll().concat(pods).filter(function(x){return verdict(x).pillar===k})).sort(byTime);
  });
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
  var seen=new Set([c.lead.s||c.lead.d,c.lead.u||""]),R=[];
  (c.rest||[]).concat(Array.isArray(c.lead.relatedSources)?c.lead.relatedSources:[]).forEach(function(x){
    if(!x)return;var k=x.u||x.s||x.d;if(!k||seen.has(k))return;seen.add(k);R.push(x);
  });
  if(!R.length)return"";
  var a=function(x){var href=x.id&&findFeed(x.id)?readHref(findFeed(x.id)):safeUrl(x.u)||"#";var ext=href.indexOf("http")===0?' target="_blank" rel="noopener noreferrer"':"";var tag=x.m==="v"?" [Video]":x.m==="a"?" [Audio]":"";return'<a href="'+esc(href)+'"'+ext+'>'+esc((x.s||x.d||"Source")+tag)+"</a>"};
  return'<details class="trn rel-more"><summary>+'+R.length+' related</summary><span class="rel-links">'+R.map(a).join(" · ")+"</span></details>";
}
// Home, six blocks, no story twice: 1 Lead and 2 Trending (stories the most outlets covered in 48 hours), 3 Craft &
// Technique, 4 Latest wire (All / Cinematography / Film news, newest first by day), 5 DoP spotlight (the
// cinematographer named in the most stories this week, from the archive only), 6 Watch & Listen and Festivals.
var TREND_OFF=/\b(trump|white house|congress|senate|republicans?|democrats?|election|red carpet|what to watch|new to streaming|streaming this (week|month)|best (movies|films|shows|horror movies)( new)? (to stream|on netflix|streaming)|free (horror )?movies streaming|box office|taylor swift|women in entertainment|composers?|soundtrack|film score|original song)\b/i;
function dkey(x){return Math.floor((ft(x)+7*36e5)/864e5)}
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
var SUB_NOTE={cinematography:"every cinematography story, newest first","case-studies":"how films and scenes were lit, framed and shot",interviews:"cinematographers and their crews on their work, in print, video and podcast","gear-optics":"cameras, lenses, lighting and grip made for cinema","film-color":"film stock, the lab, color, and virtual production",societies:"cinematography prizes, the societies and Camerimage",
  production:"greenlights, shoots, casting, film commissions and studio moves","film-crafts":"making of, VFX, editing, sound and every craft behind the picture","film-interviews":"filmmakers and cinematographers on their work","film-festivals":"awards races, nominations, festival line-ups and juries",reviews:"film reviews, essays and critical analysis","box-office":"weekend grosses, ticket sales and box-office analysis",
  "tv-series-news":"scripted series orders, renewals, premieres and TV production news","tv-craft-interviews":"TV cinematography, craft breakdowns and showrunner/DoP interviews","tv-awards-reviews":"Emmy, BAFTA TV, Golden Globes coverage and series reviews"};
function listSource(r){
  var F=feedAll();
  if(r.v==="latest"&&!r.p)return homeAll().filter(onCine);
  if(r.v==="latest"&&r.p)return subList(r.p);
  if(r.v==="watch"){var as=ui.waw?awardSlugs():null;return F.filter(function(x){return onCine(x)&&x.n&&x.n.length&&(!as||x.n.some(function(n){return as.indexOf(slug(n))>-1}))})}
  if(r.v==="dop")return everyAll().filter(function(x){return onCine(x)&&(x.n||[]).some(function(n){return slug(n)===r.p})});
  return F;
}
function chipsHTML(list,cur,attr,counts){return[ALL].concat(list).map(function(s){return'<button type="button" class="chip" '+attr+'="'+esc(s)+'" aria-pressed="'+(s===cur)+'">'+esc(s===ALL?ALL:(LANG[s]||s))+'<span class="n">'+(s===ALL?counts._all:(counts[s]||0))+"</span></button>"}).join("")}
function renderList(r){
  var base=dedupeStories(listSource(r),D.dupMap,D.dupGroups),title="",sub="",info="";
  if(r.v==="dop")base=dedupeSameSource(base); // last safety net: one outlet's copies the index has not marked yet
  $("watchPanel").hidden=r.v!=="watch";$("v-list").classList.toggle("dop",r.v==="dop");
  $("techChips").hidden=true;
  $("filmChips").hidden=true;
  var sub_=r.v==="latest";
  $("latestPills").hidden=!sub_;
  if(sub_)$("latestPills").innerHTML=pillsHTML(r.p||"",pillPart(r.p));
  $("listFest").innerHTML="";
  if(r.v==="latest"&&r.p==="production"){
    // Film projects: a chip per stage; each story carries its stage
    var sc={};base.forEach(function(x){x._stg=projStage(x)||"";if(x._stg)sc[x._stg]=(sc[x._stg]||0)+1});
    if(ui.stg&&!sc[ui.stg])ui.stg="";
    info='<div class="chips" role="group" aria-label="Production stage">'+[["","All",base.length]].concat(STAGES.filter(function(z){return sc[z[0]]}).map(function(z){return[z[0],z[1],sc[z[0]]]})).map(function(z){return'<button type="button" class="chip" data-stg="'+z[0]+'" aria-pressed="'+((ui.stg||"")===z[0])+'">'+esc(z[1])+'<span class="n">'+z[2]+"</span></button>"}).join("")+"</div>";
    if(ui.stg)base=base.filter(function(x){return x._stg===ui.stg});
  }
  if(r.v==="latest"){title=r.p?{cinematography:"Cinematography"}[r.p]||pillLabel(r.p):"All stories";sub=r.p?SUB_NOTE[r.p]||"":"cinematography and Film News, newest first"}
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
    info=dopPage(r.p,name,groupSeries(base));
    // Tabs by medium, the archive count (dop-stats.json) and the labels of the stories (links to the hubs)
    var DT=[["all","All"],["text","Articles"],["video","Videos"],["audio","Podcasts"]],dm_=function(x,t){return t==="all"||(t==="video"?x.m==="v":t==="audio"?(x.m==="a"||x.k==="Podcast"):x.m!=="v"&&x.m!=="a"&&x.k!=="Podcast")};
    if(!DT.some(function(t){return t[0]===ui.dtab}))ui.dtab="all";
    var tgc={};base.forEach(function(x){(x.tg||[]).forEach(function(t){if(TECH_LABEL[t]&&t!=="dop")tgc[t]=(tgc[t]||0)+1})});
    var tgs=Object.keys(tgc).sort(function(a,b){return tgc[b]-tgc[a]});
    info+='<div class="chips dop-tabs" role="group" aria-label="Show">'+DT.map(function(t){var n=base.filter(function(x){return dm_(x,t[0])}).length;return n||t[0]==="all"?'<button type="button" class="chip" data-dtab="'+t[0]+'" aria-pressed="'+(ui.dtab===t[0])+'">'+t[1]+'<span class="n">'+n+"</span></button>":""}).join("")+"</div>";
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
  var shown=groupSeries(list);ui.listN=shown.length;
  // Latest and each section carry a Film news block after the 8th story
  var fp="";
  // A file that failed to load gets an error with Retry, never "no stories"
  var failed=!list.length&&loaded&&(LS.flatest==="err"&&!feedAll().length);
  if(failed){$("listBody").innerHTML=loadErrHTML("core");$("listSub").textContent="";return}
  var deco=r.v==="latest"&&r.p==="production"?function(x,h){return h.replace(/<h([34])>/,"<h$1>"+stageTag(x)+" ")}:null;
  $("listBody").innerHTML=list.length?byDay(shown.slice(0,ui.lim),true,8,fp,deco):'<p class="empty">'+(loaded?(r.v==="dop"?"No stories about this name in the days loaded.":r.v==="film"?(D.film===null?"Loading news…":"No film news yet."):"No stories of this type in the days loaded."):"Loading stories…")+"</p>"+(list.length?"":fp);
  var more=$("listMore"),older=olderKeysFor(r);
  if(shown.length>ui.lim){more.hidden=false;more.disabled=false;more.textContent="Show more"}
  else if(older.length){more.hidden=false;more.disabled=olderLoading(r,older[0]);more.textContent=more.disabled?"Loading…":"Load stories from "+dm(new Date(older[0]+"T12:00:00"))}
  else more.hidden=true;
}
// Film press archive: older days of data/film/days not loaded yet (the days latest.json no longer covers in full)
function filmView(r){return(r.v==="home"&&!!r.p)||(r.v==="latest"&&pillPart(r.p)!=="cine")}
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

export { storyTv, tvSeries, isTv, tvAll, tvCine, latestTv, latestTvNews, inCine, latestFilm, latestCine, filmKeys, xfmtHTML, isLowQ, genPic, projStage, projectsAll, trending, STAGES, byTime, uniq, everyAll, homeAll, isReview, isBox, isCraft, subList, isNotable, newestNotable, arrive, pic, readHref, titleA, srcA, origHTML, metaHTML, heroHTML, subHTML, leadHTML, rowHTML, cardHTML, latestLi, justIn, byDay, FILM_NOTE, filmPanel, topPicks, TREND_OFF, verdict, gateCtx, filmTopic, filmNews, cineAll, dkey, serOnce, gearCap, trendNote, isShortV, stageTag, listSource, chipsHTML, renderList, olderDayKeys, vnDayOf, loadDay, isTech, techMatch, techTagsTxt, olderKeysFor, olderLoading, loadOlderFor, seriesOf, groupSeries };
