/* ---------- Books (#books, 11 Dec 2026) ----------
   Cinematography and filmmaking books from data/books.json (scripts/fetch-books.mjs, weekly: publisher catalogues,
   the ASC Store, MACK, A24, Damiani, Google Books (including a sweep of the cinematographer roster), Open Library,
   the Essential Canon of config/books-canon.json). Two shelves (Published, Coming Soon), two topics (Cinematography,
   Filmmaking), a cinematographer (DoP) menu, a publisher menu and search. Each card shows the cinematographers the
   book is by or about (matchedDops) as buttons that filter the shelf; #books-dop-<slug> opens it filtered (links from
   the Watchlist, DoP pages and Search). Covers sit in a fixed 2:3 frame; a missing or broken cover becomes a
   typographic jacket. data/books.json loads only when a page needs it. */
import { $, G, esc, safeUrl, norm, slug, getJSON, plural, when, ui } from "./state.js";

var BKS={data:null,err:false,loading:false,wait:[]};
var TOPIC=[["","All topics"],["cinematography","Cinematography"],["filmmaking","Filmmaking"]];
var SHELF=[["published","Published"],["upcoming","Coming Soon"]];
var MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
var st={shelf:"published",topic:"",pub:"",dop:"",q:"",lim:48};
// Loads data/books.json once; every caller waiting meanwhile is called back (a file in an older format counts as not loaded)
function loadBooks(done){
  if(done)BKS.wait.push(done);
  if(BKS.data||BKS.loading){if(BKS.data)flush();return}
  BKS.loading=true;BKS.err=false;
  getJSON("books.json").then(function(v){
    if(!v||!v.meta||!Array.isArray(v.books))throw new Error("bad");
    // A catalogue written before the two-shelf / two-topic format (11 Dec 2026) is read in the new shape until the
    // weekly run replaces it
    v.books.forEach(function(b){if(!Array.isArray(b.matchedDops))b.matchedDops=[];if(b.shelf!=="upcoming")b.shelf="published";if(b.isNew==null)b.isNew=false;b.topics=(b.topics||[]).some(function(t){return/^(cinematography|cinematography-lighting|lenses-tech)$/.test(t)})?["cinematography"]:["filmmaking"]});
    if(v.meta.publishedCount==null)v.meta.publishedCount=v.books.filter(function(b){return b.shelf==="published"}).length;
    var byDop={};v.books.forEach(function(b){b.matchedDops.forEach(function(n){var k=slug(n);(byDop[k]=byDop[k]||{name:n,books:[]}).books.push(b)})});
    BKS.data=v;BKS.byDop=byDop;
  }).catch(function(){BKS.err=true}).then(function(){BKS.loading=false;flush()});
}
function flush(){var w=BKS.wait;BKS.wait=[];w.forEach(function(f){try{f()}catch(e){}})}
// The books of one cinematographer (slug), or null while data/books.json is not loaded
function dopBooks(k){return BKS.data?(BKS.byDop[k]||{name:"",books:[]}):null}
function bookDate(d){
  if(!d)return"";var p=d.split("-");
  return p.length===3?+p[2]+" "+MONTHS[+p[1]-1].slice(0,3)+" "+p[0]:p.length===2?MONTHS[+p[1]-1]+" "+p[0]:p[0];
}
function monthKey(b){var d=b.publishDate;return!d?"9999-99":d.length===4?d+"-13":d.slice(0,7)}
function monthHead(k){if(k==="9999-99")return"Date not announced";var p=k.split("-");return+p[1]===13?p[0]+" · month not announced":MONTHS[+p[1]-1]+" "+p[0]}
// The typographic jacket: shown when there is no cover, or when the cover fails to load (onerror swaps it in)
function jacket(b){return'<div class="bk-jk" aria-hidden="true"><b>'+esc(b.title)+"</b>"+((b.authors||[]).length?"<span>"+esc(b.authors.slice(0,2).join(", "))+"</span>":"")+(b.publisher?"<i>"+esc(b.publisher)+"</i>":"")+"</div>"}
function cover(b){
  var u=safeUrl(b.coverUrl);
  return'<div class="bk-cv">'+(u?'<img src="'+esc(u)+'" alt="" width="200" height="300" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-jk="1">':"")+(u?'<template class="bk-jt">'+jacket(b)+"</template>":jacket(b))+"</div>";
}
function card(b,hl){
  var date=bookDate(b.publishDate),up=b.shelf==="upcoming";
  var badge=up?'<span class="bk-b pre">'+(b.preorder?"Pre-order":"Coming soon")+(date?" · "+esc(date):"")+"</span>":b.isNew?'<span class="bk-b new">New</span>':"";
  var topics=(b.topics||[]).map(function(t){var n=TOPIC.filter(function(x){return x[0]===t})[0];return n&&t?'<span class="lab">'+esc(n[1])+"</span>":""}).join("");
  var dops=(b.matchedDops||[]).map(function(n){var on=st.dop===slug(n);return'<button type="button" class="bk-dop" data-bkdop="'+esc(slug(n))+'" aria-pressed="'+on+'" aria-label="Show the books of '+esc(n)+'">DoP: '+esc(n)+"</button>"}).join("");
  var links=(b.links||[]).map(function(l){var u=safeUrl(l.url);return u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(l.label)+" ↗</a>":""}).join("");
  var press=(b.pressLinks||[]).map(function(l){var u=safeUrl(l.url);return u?'<li><a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(l.title)+"</a>"+(l.source?" · "+esc(l.source):"")+"</li>":""}).join("");
  var d=b.description||"",long=d.length>220;
  return'<article class="bk">'+cover(b)+'<div class="bk-bd"><'+hl+' class="bk-t">'+esc(b.title)+"</"+hl+">"+(b.subtitle?'<p class="bk-st">'+esc(b.subtitle)+"</p>":"")
    +((b.authors||[]).length?'<p class="bk-au">'+esc(b.authors.join(", "))+"</p>":"")
    +'<p class="bk-m">'+esc([b.publisher,up?"":date].filter(Boolean).join(" · "))+(b.isbn13?' <span class="na">ISBN '+esc(b.isbn13)+"</span>":"")+"</p>"
    +(dops?'<div class="bk-dops">'+dops+"</div>":"")
    +'<div class="bk-tags">'+badge+(b.isCanon?'<span class="bk-b canon">Essential Canon</span>':"")+topics+"</div>"
    +(b.isCanon&&b.whyItMatters?'<p class="bk-why">'+esc(b.whyItMatters)+"</p>":"")
    +(d?'<p class="bk-ds">'+esc(d)+"</p>"+(long?'<details class="bk-d"><summary>More<span class="vh"> about '+esc(b.title)+'</span></summary><p>'+esc(d)+"</p></details>":""):"")
    +(press?'<div class="bk-pr"><span>Reviewed in</span><ul>'+press+"</ul></div>":"")
    +(links?'<div class="bk-l">'+links+"</div>":"")+"</div></article>";
}
function hay(b){return b._h||(b._h=norm([b.title,b.subtitle,(b.authors||[]).join(" "),(b.matchedDops||[]).join(" "),b.publisher,b.isbn13].join(" ")))}
function filtered(shelf){
  var L=BKS.data.books,q=norm(st.q.trim());shelf=shelf||st.shelf;
  return L.filter(function(b){
    if(b.shelf!==shelf)return false;
    if(st.topic&&(b.topics||[]).indexOf(st.topic)<0)return false;
    if(st.pub&&b.publisher!==st.pub)return false;
    if(st.dop&&!(b.matchedDops||[]).some(function(n){return slug(n)===st.dop}))return false;
    return!q||hay(b).indexOf(q)>-1;
  });
}
function dopName(k){var d=BKS.byDop[k];return d?d.name:""}
function controls(){
  var pubs={};BKS.data.books.forEach(function(b){if(b.publisher)pubs[b.publisher]=(pubs[b.publisher]||0)+1});
  var dk=Object.keys(BKS.byDop).sort(function(a,b){return BKS.byDop[a].name.localeCompare(BKS.byDop[b].name,"en")});
  return'<div class="seg bk-sh" role="group" aria-label="Shelf">'+SHELF.map(function(s){return'<button type="button" data-bksh="'+s[0]+'" aria-pressed="'+(st.shelf===s[0])+'">'+s[1]+' <span class="n">'+filtered(s[0]).length+"</span></button>"}).join("")+"</div>"
    +'<div class="chips bk-tp" role="group" aria-label="Topic">'+TOPIC.map(function(t){return'<button type="button" class="chip" data-bktp="'+t[0]+'" aria-pressed="'+(st.topic===t[0])+'">'+esc(t[1])+"</button>"}).join("")+"</div>"
    +'<div class="bk-f"><label class="vh" for="bkDop">Cinematographer (DoP)</label><select id="bkDop"><option value="">All cinematographers (DoP)</option>'+dk.map(function(k){return'<option value="'+esc(k)+'"'+(st.dop===k?" selected":"")+">"+esc(BKS.byDop[k].name)+" ("+BKS.byDop[k].books.length+")</option>"}).join("")+"</select>"
    +'<label class="vh" for="bkPub">Publisher</label><select id="bkPub"><option value="">All publishers</option>'+Object.keys(pubs).sort().map(function(p){return'<option value="'+esc(p)+'"'+(st.pub===p?" selected":"")+">"+esc(p)+" ("+pubs[p]+")</option>"}).join("")+'</select><input id="bkQ" class="search" type="search" placeholder="Title, author, DoP, publisher, ISBN…" aria-label="Search books" autocomplete="off" value="'+esc(st.q)+'"></div>'
    +'<div class="chips bk-act" id="bkAct" role="group" aria-label="Active filter"></div>'
    +'<p class="rl-src" id="bkSrc"></p><div id="bkList" aria-live="polite"></div>';
}
function renderList(){
  var L=filtered(),box=$("bkList"),html="";
  if(st.shelf==="upcoming"){
    var by={};L.forEach(function(b){var k=monthKey(b);(by[k]=by[k]||[]).push(b)});
    Object.keys(by).sort().forEach(function(k){html+='<h3 class="dayh">'+esc(monthHead(k))+'</h3><div class="bk-grid">'+by[k].map(function(b){return card(b,"h4")}).join("")+"</div>"});
  }else{
    L=L.slice().sort(function(a,b){return String(b.publishDate||"").localeCompare(String(a.publishDate||""))||a.title.localeCompare(b.title)});
    html=L.length?'<div class="bk-grid">'+L.slice(0,st.lim).map(function(b){return card(b,"h3")}).join("")+"</div>"+(L.length>st.lim?'<button type="button" class="more" id="bkMore">Show more ('+(L.length-st.lim)+")</button>":""):"";
  }
  var other=filtered(st.shelf==="upcoming"?"published":"upcoming").length;
  box.innerHTML=html||'<p class="empty">'+(st.shelf==="upcoming"?"No forthcoming book listed":"No published book listed")+(st.topic||st.pub||st.q||st.dop?" with these filters":"")+"."+(other?' <button type="button" class="linkbtn" data-bksh="'+(st.shelf==="upcoming"?"published":"upcoming")+'">'+(st.shelf==="upcoming"?"Published":"Coming Soon")+" has "+plural(other,"book","books")+"</button>":"")+"</p>";
  // Broken covers become the typographic jacket (no broken-image icons)
  box.querySelectorAll("img[data-jk]").forEach(function(im){var swap=function(){var t=im.parentNode.querySelector("template.bk-jt");if(t){im.insertAdjacentHTML("afterend",t.innerHTML);t.remove()}im.remove()};if(im.complete&&!im.naturalWidth&&im.getAttribute("src"))swap();else im.addEventListener("error",swap,{once:true})});
  document.querySelectorAll("#bkBox .bk-sh [data-bksh]").forEach(function(b){var k=b.getAttribute("data-bksh");b.setAttribute("aria-pressed",String(st.shelf===k));b.querySelector(".n").textContent=filtered(k).length});
  document.querySelectorAll("#bkBox [data-bktp]").forEach(function(b){b.setAttribute("aria-pressed",String(b.getAttribute("data-bktp")===st.topic))});
  if($("bkDop"))$("bkDop").value=st.dop;
  $("bkAct").innerHTML=st.dop?'<button type="button" class="chip-x" data-bkdop="" aria-label="Remove filter: DoP '+esc(dopName(st.dop))+'">DoP: '+esc(dopName(st.dop))+" ✕</button>":"";
  var m=BKS.data.meta;
  $("bkSrc").innerHTML=esc(plural(L.length,"book","books"))+" · from publishers' catalogues, the ASC Store, Damiani, Google Books and Open Library; dates are the publishers' and may move"+(m.generatedAt?" · updated "+esc(when(m.generatedAt)):"");
}
function renderBooks(){
  var box=$("bkBox");
  if(!BKS.data){
    if(!BKS.err)loadBooks(function(){if(ui.r&&ui.r.v==="books")renderBooks()});
    box.innerHTML=BKS.err?'<p class="empty lerr" role="alert"><b>The book list could not be loaded.</b> <button type="button" class="linkbtn" id="bkRetry">Retry</button></p>':'<div class="bk-grid" aria-busy="true">'+'<div class="bk sk"><div class="bk-cv"></div><div class="bk-bd"><span class="skel"></span><span class="skel"></span></div></div>'.repeat(6)+"</div>";
    $("bkSub").textContent="";
    return;
  }
  if(!BKS.data.books.length){box.innerHTML='<p class="empty">No books listed yet. The catalogue is rebuilt every week.</p>';return}
  // #books-dop-<slug>: the shelf of one cinematographer (from the Watchlist, a DoP page or Search)
  var p=ui.r&&ui.r.v==="books"?ui.r.p||"":"";
  if(p!==(G.bkRoute||"")){G.bkRoute=p;st.dop=BKS.byDop[p]?p:"";st.lim=48;if(st.dop&&!filtered("published").length&&filtered("upcoming").length)st.shelf="upcoming"}
  if(!$("bkList"))box.innerHTML=controls();
  var m=BKS.data.meta;
  $("bkSub").textContent=plural(m.publishedCount||0,"book","books")+" published · "+(m.upcomingCount||0)+" coming soon"+(m.dopBooksCount?" · "+m.dopBooksCount+" by or about a cinematographer":"");
  renderList();
}
function setDop(k){
  st.dop=k;st.lim=48;
  // The address follows the filter, so the view can be shared (no new history entry for each change)
  var h=k?"#books-dop-"+k:"#books";G.bkRoute=k;if(location.hash!==h)history.replaceState(null,"",h);
  if(ui.r&&ui.r.v==="books")ui.r.p=k;
  if(k&&!filtered(st.shelf).length){var o=st.shelf==="upcoming"?"published":"upcoming";if(filtered(o).length)st.shelf=o}
  renderList();
}
function booksClick(e){
  var t=e.target.closest&&e.target.closest("[data-bksh],[data-bktp],[data-bkdop],#bkMore,#bkRetry");if(!t)return;
  if(t.id==="bkRetry"){BKS.err=false;renderBooks();return}
  if(t.id==="bkMore"){st.lim+=48;renderList();return}
  if(t.hasAttribute("data-bkdop")){var k=t.getAttribute("data-bkdop");setDop(k&&st.dop===k&&t.classList.contains("bk-dop")?"":k);if(k)window.scrollTo({top:Math.max(0,$("bkBox").getBoundingClientRect().top+scrollY-80)});return}
  if(t.hasAttribute("data-bksh")){st.shelf=t.getAttribute("data-bksh");st.lim=48}
  else st.topic=t.getAttribute("data-bktp");
  renderList();
}
var qT=null;
function booksInput(e){
  if(e.target.id==="bkQ"){clearTimeout(qT);var v=e.target.value;qT=setTimeout(function(){st.q=v;st.lim=48;renderList()},120)}
  else if(e.target.id==="bkPub"){st.pub=e.target.value;st.lim=48;renderList()}
  else if(e.target.id==="bkDop")setDop(e.target.value);
}
// "Books by this DoP" for the Watchlist, a DoP page and Search: a short list linking to the filtered Books shelf.
// Returns "" until data/books.json is loaded (then onLoad runs, so the caller can draw again).
function dopBooksHTML(k,name,onLoad){
  var d=dopBooks(k);
  if(!d){if(!BKS.err)loadBooks(onLoad);return""}
  if(!d.books.length)return"";
  var L=d.books.slice().sort(function(a,b){return(a.shelf==="upcoming"?0:1)-(b.shelf==="upcoming"?0:1)||String(b.publishDate||"").localeCompare(String(a.publishDate||""))});
  return'<div class="dop-bk"><b>Books by or about '+esc(name||d.name)+"</b> ("+L.length+"): "+L.slice(0,4).map(function(b){return"<i>"+esc(b.title)+"</i>"+(b.shelf==="upcoming"?" (coming "+esc(bookDate(b.publishDate)||"soon")+")":b.publishDate?" ("+esc(b.publishDate.slice(0,4))+")":"")}).join(", ")+(L.length>4?", …":"")+' · <a href="#books-dop-'+esc(k)+'">See '+(L.length>1?"them":"it")+" in Books ›</a></div>";
}
// Search: a query that is a cinematographer's name (or contains it) with books → their "Books by" line
function booksForQuery(q,onLoad){
  q=norm(String(q||"").replace(/"/g,"")).trim();if(q.length<4)return"";
  if(!BKS.data){if(!BKS.err)loadBooks(onLoad);return""}
  var hit=Object.keys(BKS.byDop).filter(function(k){var n=norm(BKS.byDop[k].name);return n===q||(q.indexOf(n)>-1)||(q.split(" ").length>=2&&n.indexOf(q)===0)})[0];
  return hit?dopBooksHTML(hit,BKS.byDop[hit].name):"";
}
// Number of books of a cinematographer (Watchlist table), or 0 while not loaded
function dopBookCount(k){var d=dopBooks(k);return d?d.books.length:0}
export { BKS, loadBooks, renderBooks, booksClick, booksInput, bookDate, dopBooks, dopBooksHTML, dopBookCount, booksForQuery };
