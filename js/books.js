/* ---------- Books (#books, 11 Dec 2026) ----------
   Cinematography and filmmaking books from data/books.json (scripts/fetch-books.mjs, weekly: publisher catalogues,
   the ASC Store, MACK, Damiani, Wikipedia / Wikidata bibliographies, Google Books, Open Library and the Internet
   Archive (sweeps of the cinematographer roster),
   the Essential Canon of config/books-canon.json). Two shelves (Published, Coming Soon), two topics (Cinematography,
   Filmmaking), a cinematographer (DoP) menu, a publisher menu and search. Each card shows the cinematographers the
   book is by or about (matchedDops) as buttons that filter the shelf; #books-dop-<slug> opens it filtered (links from
   the Watchlist, DoP pages and Search). Covers sit in a fixed 2:3 frame; a missing or broken cover becomes a
   typographic jacket. data/books.json loads only when a page needs it. */
import { $, G, esc, safeUrl, norm, slug, getJSON, plural, when, ui, wlFind } from "./state.js";

var BKS={data:null,err:false,loading:false,wait:[]};
var TOPIC=[["","All topics"],["cinematography","Cinematography"],["filmmaking","Filmmaking"]];
var SHELF=[["published","Published"],["upcoming","Coming Soon"]];
var MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
var st={shelf:"published",topic:"",pub:"",dop:"",q:"",lim:48,ord:"new"};
// The catalogue's five shelves (scripts/lib/book-utils.mjs) fall in two sections: Coming Soon = upcoming (a future
// date) + announced (no date yet); Published = new_release, canon and backlist. An older file's "published" stays Published.
function sec(b){return b.shelf==="upcoming"||b.shelf==="announced"?"upcoming":"published"}
function yr(b){return b.publishYear||(b.publishDate?+b.publishDate.slice(0,4):null)}
// "YYYY-MM-DD" with 00 for an unknown month or day; "9999-99-99" when the book has no date
function sd(b){if(b.sortDate)return b.sortDate;var d=b.publishDate;if(!d)return"9999-99-99";var p=d.split("-");return p[0]+"-"+(p[1]||"00")+"-"+(p[2]||"00")}
var UNDATED="9999-99-99";
// Loads data/books.json once; every caller waiting meanwhile is called back (a file in an older format counts as not loaded)
function loadBooks(done){
  if(done)BKS.wait.push(done);
  if(BKS.data||BKS.loading){if(BKS.data)flush();return}
  BKS.loading=true;BKS.err=false;
  getJSON("books.json").then(function(v){
    if(!v||!v.meta||!Array.isArray(v.books))throw new Error("bad");
    // A catalogue written before the two-shelf / two-topic format (11 Dec 2026) is read in the new shape until the
    // weekly run replaces it
    v.books.forEach(function(b){if(!Array.isArray(b.matchedDops))b.matchedDops=[];if(!/^(upcoming|announced|new_release|canon|backlist)$/.test(b.shelf))b.shelf="published";if(b.isNew==null)b.isNew=false;b.topics=(b.topics||[]).some(function(t){return/^(cinematography|cinematography-lighting|lenses-tech)$/.test(t)})?["cinematography"]:["filmmaking"]});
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
// The typographic jacket: shown when there is no cover, or when the cover fails to load (onerror swaps it in)
function jacket(b){return'<div class="bk-jk" aria-hidden="true"><b>'+esc(b.title)+"</b>"+((b.authors||[]).length?"<span>"+esc(b.authors.slice(0,2).join(", "))+"</span>":"")+(b.publisher?"<i>"+esc(b.publisher)+"</i>":"")+"</div>"}
function cover(b){
  var u=safeUrl(b.coverUrl);
  return'<div class="bk-cv">'+(u?'<img src="'+esc(u)+'" alt="" width="200" height="300" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-jk="1">':"")+(u?'<template class="bk-jt">'+jacket(b)+"</template>":jacket(b))+"</div>";
}
function card(b,hl){
  var date=bookDate(b.publishDate),dop0=(b.matchedDops||[])[0]||"";
  var badge=b.shelf==="announced"?'<span class="bk-b pre">Announced · date TBA</span>':b.shelf==="upcoming"?'<span class="bk-b pre">'+(b.preorder?"Pre-order":"Coming soon")+"</span>":b.isNew?'<span class="bk-b new">New</span>':b.shelf==="backlist"?'<span class="bk-b">Backlist</span>':"";
  var role={editor:"Edited by "+(dop0||"a cinematographer"),"co-author":"Co-authored",photographer:"Photographs by "+(dop0||"a cinematographer")}[b.contributorRole]||"";
  badge+=(role?'<span class="bk-b">'+esc(role)+"</span>":"")+(b.catalog?'<span class="bk-b">Exhibition catalogue</span>':"");
  var topics=(b.topics||[]).map(function(t){var n=TOPIC.filter(function(x){return x[0]===t})[0];return n&&t?'<span class="lab">'+esc(n[1])+"</span>":""}).join("");
  // A cinematographer on the Watchlist opens their profile (#dop-<slug>); any other name filters this shelf (no dead links)
  var dops=(b.matchedDops||[]).map(function(n){var w=wlFind(n);if(w)return'<a class="bk-dop" href="#dop-'+esc(slug(w.name))+'" aria-label="Open the Watchlist profile of '+esc(w.name)+'">DoP: '+esc(n)+"</a>";var on=st.dop===slug(n);return'<button type="button" class="bk-dop" data-bkdop="'+esc(slug(n))+'" aria-pressed="'+on+'" aria-label="Show the books of '+esc(n)+'">DoP: '+esc(n)+"</button>"}).join("");
  var links=(b.links||[]).map(function(l){var u=safeUrl(l.url);return u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(l.label)+" ↗</a>":""}).join("");
  // A backlist book with no shop or publisher page: library and second-hand searches (search links, not listings)
  if(!links&&b.shelf==="backlist"){var by=(b.authors||[])[0]||"",wq=b.isbn13||(b.title+(by?" "+by:""));
    links='<a href="https://search.worldcat.org/search?q='+encodeURIComponent(wq)+'" target="_blank" rel="noopener noreferrer">Find in a library (WorldCat) ↗</a><a href="https://www.abebooks.com/servlet/SearchResults?'+(b.isbn13?"isbn="+encodeURIComponent(b.isbn13):"tn="+encodeURIComponent(b.title)+(by?"&an="+encodeURIComponent(by):""))+'" target="_blank" rel="noopener noreferrer">Used copies (AbeBooks) ↗</a>'}
  var press=(b.pressLinks||[]).map(function(l){var u=safeUrl(l.url);return u?'<li><a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(l.title)+"</a>"+(l.source?" · "+esc(l.source):"")+"</li>":""}).join("");
  var d=b.description||"",long=d.length>220;
  return'<article class="bk">'+cover(b)+'<div class="bk-bd"><'+hl+' class="bk-t">'+esc(b.title)+"</"+hl+">"+(b.subtitle?'<p class="bk-st">'+esc(b.subtitle)+"</p>":"")
    +((b.authors||[]).length?'<p class="bk-au">'+esc(b.authors.join(", "))+"</p>":"")
    +'<p class="bk-m">'+esc(b.publisher||"")+(date?(b.publisher?" · ":"")+'<time datetime="'+esc(b.publishDate)+'">'+esc(date)+"</time>":"")+(b.isbn13?' <span class="na">ISBN '+esc(b.isbn13)+"</span>":"")+"</p>"
    +(dops?'<div class="bk-dops">'+dops+"</div>":"")
    +'<div class="bk-tags">'+badge+(b.isCanon?'<span class="bk-b canon">Essential Canon</span>':"")+topics+"</div>"
    +(b.isCanon&&b.whyItMatters?'<p class="bk-why">'+esc(b.whyItMatters)+"</p>":"")
    +(d?'<p class="bk-ds">'+esc(d)+"</p>"+(long?'<details class="bk-d"><summary>More<span class="vh"> about '+esc(b.title)+'</span></summary><p>'+esc(d)+"</p></details>":""):"")
    +(press?'<div class="bk-pr"><span>Reviewed in</span><ul>'+press+"</ul></div>":"")
    +(links?'<div class="bk-l">'+links+"</div>":"")+"</div></article>";
}
function hay(b){return b._h||(b._h=norm([b.title,b.subtitle,(b.authors||[]).join(" "),(b.matchedDops||[]).join(" "),b.publisher,b.isbn13,(b.isbns||[]).join(" ")].join(" ")))}
function filtered(shelf){
  var L=BKS.data.books,q=norm(st.q.trim());shelf=shelf||st.shelf;
  return L.filter(function(b){
    if(sec(b)!==shelf)return false;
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
// Published: one <h3> per year (newest first, or oldest first in a cinematographer's bibliography), books by exact
// date inside it. Coming Soon: future years nearest first, then the books announced without a date.
function yearGroups(L,hl,newest){
  var by={},keys=[];L.forEach(function(b){var y=yr(b)||0;if(!by[y]){by[y]=[];keys.push(y)}by[y].push(b)});
  keys.sort(function(a,b){return!a?1:!b?-1:newest?b-a:a-b});
  return keys.map(function(y){return"<"+hl+' class="dayh">'+(y?esc(String(y)):"Year not known")+' <span class="n">'+by[y].length+"</span></"+hl+'><div class="bk-grid">'+by[y].map(function(b){return card(b,hl==="h3"?"h4":"h5")}).join("")+"</div>"}).join("");
}
function byDate(newest){return function(a,b){var x=sd(a),y=sd(b);if(x===UNDATED||y===UNDATED)return x===y?a.title.localeCompare(b.title):x===UNDATED?1:-1;return(newest?y.localeCompare(x):x.localeCompare(y))||a.title.localeCompare(b.title)}}
function upcomingHTML(L,hl){
  var dated=L.filter(function(b){return b.shelf!=="announced"&&sd(b)!==UNDATED}).sort(byDate(false)),tba=L.filter(function(b){return b.shelf==="announced"||sd(b)===UNDATED});
  return yearGroups(dated,hl,false)+(tba.length?"<"+hl+' class="dayh">Announced · date TBA <span class="n">'+tba.length+"</span></"+hl+'><div class="bk-grid">'+tba.map(function(b){return card(b,hl==="h3"?"h4":"h5")}).join("")+"</div>":"");
}
function publishedHTML(L,hl,newest,lim){
  L=L.slice().sort(byDate(newest));
  return yearGroups(lim?L.slice(0,lim):L,hl,newest)+(lim&&L.length>lim?'<button type="button" class="more" id="bkMore">Show more ('+(L.length-lim)+")</button>":"");
}
function renderList(){
  var L=filtered(),box=$("bkList"),html="",dop=!!st.dop;
  $("bkBox").querySelector(".bk-sh").hidden=dop;
  if(dop){
    // A cinematographer's bibliography: both sections, the published books in either order
    var U=filtered("upcoming"),P=filtered("published"),n=U.length+P.length;
    html='<div class="bk-bib"><p><b>'+esc(dopName(st.dop))+"</b> · bibliography: "+esc(plural(n,"book","books"))+(U.length?" ("+P.length+" published, "+U.length+" coming)":"")+'</p><div class="seg" role="group" aria-label="Order of published books"><button type="button" data-bkord="new" aria-pressed="'+(st.ord==="new")+'">Newest first</button><button type="button" data-bkord="old" aria-pressed="'+(st.ord==="old")+'">Oldest first</button></div></div>'
      +(U.length?'<h3 class="bk-sec">Coming Soon</h3>'+upcomingHTML(U,"h4"):"")+(P.length?'<h3 class="bk-sec">Published</h3>'+publishedHTML(P,"h4",st.ord!=="old",0):"");
    if(!n)html="";L=U.concat(P);
  }else html=L.length?(st.shelf==="upcoming"?upcomingHTML(L,"h3"):publishedHTML(L,"h3",true,st.lim)):"";
  var other=dop?0:filtered(st.shelf==="upcoming"?"published":"upcoming").length;
  box.innerHTML=html||'<p class="empty">'+(dop?"No book listed for this cinematographer":st.shelf==="upcoming"?"No forthcoming book listed":"No published book listed")+(st.topic||st.pub||st.q?" with these filters":"")+"."+(other?' <button type="button" class="linkbtn" data-bksh="'+(st.shelf==="upcoming"?"published":"upcoming")+'">'+(st.shelf==="upcoming"?"Published":"Coming Soon")+" has "+plural(other,"book","books")+"</button>":"")+"</p>";
  // Broken covers become the typographic jacket (no broken-image icons)
  box.querySelectorAll("img[data-jk]").forEach(function(im){var swap=function(){var t=im.parentNode.querySelector("template.bk-jt");if(t){im.insertAdjacentHTML("afterend",t.innerHTML);t.remove()}im.remove()};if(im.complete&&!im.naturalWidth&&im.getAttribute("src"))swap();else im.addEventListener("error",swap,{once:true})});
  document.querySelectorAll("#bkBox .bk-sh [data-bksh]").forEach(function(b){var k=b.getAttribute("data-bksh");b.setAttribute("aria-pressed",String(st.shelf===k));b.querySelector(".n").textContent=filtered(k).length});
  document.querySelectorAll("#bkBox [data-bktp]").forEach(function(b){b.setAttribute("aria-pressed",String(b.getAttribute("data-bktp")===st.topic))});
  if($("bkDop"))$("bkDop").value=st.dop;
  $("bkAct").innerHTML=st.dop?'<button type="button" class="chip-x" data-bkdop="" aria-label="Remove filter: DoP '+esc(dopName(st.dop))+'">DoP: '+esc(dopName(st.dop))+" ✕</button>":"";
  var m=BKS.data.meta;
  $("bkSrc").innerHTML=esc(plural(L.length,"book","books"))+" · from publishers' catalogues, the ASC Store, Damiani, Wikipedia and Wikidata bibliographies, Google Books, Open Library and the Internet Archive; dates are the publishers' and may move"+(m.generatedAt?" · updated "+esc(when(m.generatedAt)):"");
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
  if(p!==(G.bkRoute||"")){G.bkRoute=p;st.dop=BKS.byDop[p]?p:"";st.lim=48;}
  if(!$("bkList"))box.innerHTML=controls();
  var m=BKS.data.meta;
  var np=0,nu=0;BKS.data.books.forEach(function(b){if(sec(b)==="upcoming")nu++;else np++});
  $("bkSub").textContent=plural(np,"book","books")+" published · "+nu+" coming soon"+(m.dopBooksCount?" · "+m.dopBooksCount+" by or about a cinematographer":"");
  renderList();
}
function setDop(k){
  st.dop=k;st.lim=48;
  // The address follows the filter, so the view can be shared (no new history entry for each change)
  var h=k?"#books-dop-"+k:"#books";G.bkRoute=k;if(location.hash!==h)history.replaceState(null,"",h);
  if(ui.r&&ui.r.v==="books")ui.r.p=k;
  renderList();
}
function booksClick(e){
  var t=e.target.closest&&e.target.closest("[data-bksh],[data-bktp],[data-bkdop],[data-bkord],#bkMore,#bkRetry");if(!t)return;
  if(t.id==="bkRetry"){BKS.err=false;renderBooks();return}
  if(t.id==="bkMore"){st.lim+=48;renderList();return}
  if(t.hasAttribute("data-bkdop")){var k=t.getAttribute("data-bkdop");setDop(k&&st.dop===k&&t.classList.contains("bk-dop")?"":k);if(k)window.scrollTo({top:Math.max(0,$("bkBox").getBoundingClientRect().top+scrollY-80)});return}
  if(t.hasAttribute("data-bkord")){st.ord=t.getAttribute("data-bkord");renderList();return}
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
// A cinematographer's page (#dop-<slug>): one "Books" list (by, with or about them; no role sub-sections), newest
// first after the coming ones, six shown and the rest behind "Show all (N)". books.json loads once and stays in memory.
function dopBooksHTML(k,name,onLoad){
  var d=dopBooks(k);
  if(!d){if(!BKS.err)loadBooks(onLoad);return""}
  if(!d.books.length)return"";
  var me=norm(name||d.name);
  var L=d.books.slice().sort(function(a,b){var x=sec(a)==="upcoming"?0:1,y=sec(b)==="upcoming"?0:1;return x-y||(x?byDate(true)(a,b):byDate(false)(a,b))});
  var li=L.map(function(b,i){
    var u=safeUrl(b.coverUrl),link=(b.links||[]).map(function(l){return safeUrl(l.url)}).filter(Boolean)[0]||"";
    var au=(b.authors||[]).filter(function(a){return norm(a)!==me}).length?(b.authors||[]).join(", "):"";
    var when_=b.shelf==="announced"?"Announced":sec(b)==="upcoming"?"Coming Soon"+(b.publishDate?" · "+bookDate(b.publishDate):""):bookDate(b.publishDate);
    var t=link?'<a href="'+esc(link)+'" target="_blank" rel="noopener noreferrer">'+esc(b.title)+' <span aria-hidden="true">↗</span></a>':'<a href="#books-dop-'+esc(k)+'">'+esc(b.title)+"</a>";
    return'<li'+(i>=6?" hidden":"")+'><div class="dbk-cv">'+(u?'<img src="'+esc(u)+'" alt="" width="48" height="72" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-jk="1"><template class="bk-jt"><span class="dbk-jk" aria-hidden="true">'+esc(b.title.slice(0,40))+"</span></template>":'<span class="dbk-jk" aria-hidden="true">'+esc(b.title.slice(0,40))+"</span>")+'</div><div class="dbk-bd"><p class="dbk-t">'+t+"</p>"+(au?'<p class="dbk-a">'+esc(au)+"</p>":"")+'<p class="dbk-m">'+esc([b.publisher,when_].filter(Boolean).join(" · "))+"</p></div></li>";
  }).join("");
  return'<section class="dop-books" aria-labelledby="dbkH-'+esc(k)+'"><h3 id="dbkH-'+esc(k)+'">Books <span class="n">'+L.length+'</span></h3><ul class="dbk">'+li+"</ul>"+(L.length>6?'<button type="button" class="more" data-dbkall="1">Show all ('+L.length+")</button>":"")+"</section>";
}
// Search: one line with a cinematographer's books, linking to the filtered shelf
function dopBooksLine(k,name){
  var d=dopBooks(k);if(!d||!d.books.length)return"";
  var L=d.books.slice().sort(function(a,b){var x=sec(a)==="upcoming"?0:1,y=sec(b)==="upcoming"?0:1;return x-y||(x?byDate(true)(a,b):byDate(false)(a,b))});
  return'<div class="dop-bk"><b>Books by or about '+esc(name||d.name)+"</b> ("+L.length+"): "+L.slice(0,4).map(function(b){return"<i>"+esc(b.title)+"</i>"+(sec(b)==="upcoming"?" (coming "+esc(bookDate(b.publishDate)||"soon")+")":b.publishDate?" ("+esc(b.publishDate.slice(0,4))+")":"")}).join(", ")+(L.length>4?", …":"")+' · <a href="#books-dop-'+esc(k)+'">See '+(L.length>1?"them":"it")+" in Books ›</a></div>";
}
// a broken cover in a page's Books list becomes the small typographic jacket
document.addEventListener("error",function(e){var im=e.target;if(!im||!im.matches||!im.matches(".dop-books img[data-jk]"))return;var t=im.parentNode.querySelector("template.bk-jt");if(t){im.insertAdjacentHTML("afterend",t.innerHTML);t.remove()}im.remove()},true);
// "Show all (N)" of a page's Books list: the hidden rest appears, focus on the first of them
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-dbkall]");if(!b)return;var s=b.closest(".dop-books");if(!s)return;var h=s.querySelectorAll("li[hidden]");h.forEach(function(x){x.hidden=false});b.remove();if(h[0]){h[0].setAttribute("tabindex","-1");h[0].focus()}});
// Search: a query that is a cinematographer's name (or contains it) with books → their "Books by" line
function booksForQuery(q,onLoad){
  q=norm(String(q||"").replace(/"/g,"")).trim();if(q.length<4)return"";
  if(!BKS.data){if(!BKS.err)loadBooks(onLoad);return""}
  var hit=Object.keys(BKS.byDop).filter(function(k){var n=norm(BKS.byDop[k].name);return n===q||(q.indexOf(n)>-1)||(q.split(" ").length>=2&&n.indexOf(q)===0)})[0];
  return hit?dopBooksLine(hit,BKS.byDop[hit].name):"";
}
// Number of books of a cinematographer (Watchlist table), or 0 while not loaded
function dopBookCount(k){var d=dopBooks(k);return d?d.books.length:0}
export { BKS, loadBooks, renderBooks, booksClick, booksInput, bookDate, dopBooks, dopBooksHTML, dopBookCount, booksForQuery };
