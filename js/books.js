/* ---------- Books (#books, 11 Dec 2026) ----------
   Cinematography, filmmaking and cinema books from data/books.json (scripts/fetch-books.mjs, weekly: publisher
   catalogues, the ASC Store, MACK, A24, Google Books, Open Library, the Essential Canon of config/books-canon.json).
   Shelves (All, Coming Soon, New Releases, Essential Canon), topic pills, publisher menu, search. Covers sit in a
   fixed 2:3 frame; a missing or broken cover becomes a typographic jacket. Books can be saved (Saved, kind "b"). */
import { $, G, esc, safeUrl, norm, getJSON, saveBtn, plural, when } from "./state.js";

var BKS={data:null,err:false,loading:false};
var TOPIC=[["","All topics"],["cinematography-lighting","Cinematography & Lighting"],["lenses-tech","Lenses & Tech"],["directing-craft","Directing & Craft"],["interviews-monographs","Interviews & Monographs"],["film-history-photobooks","Film History & Photobooks"]];
var SHELF=[["all","All"],["upcoming","Coming Soon"],["new_release","New Releases"],["canon","Essential Canon"]];
var MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
var st={shelf:"all",topic:"",pub:"",q:"",lim:48};
function loadBooks(done){
  if(BKS.data||BKS.loading)return;
  BKS.loading=true;BKS.err=false;
  getJSON("books.json").then(function(v){if(!v||!v.meta||!Array.isArray(v.books))throw new Error("bad");BKS.data=v;
    var by={};v.books.forEach(function(b){by[b.id]=b});
    // Saved (state.js toggleSave) asks here for what to keep of a book
    G.bookFind=function(id){var b=by[id];if(!b)return null;var l=(b.links||[])[0];return{kind:"b",id:b.id,t:b.title,u:l&&l.url||"",s:b.publisher||"",p:b.publishDate||"",au:b.authors||[]}};
  }).catch(function(){BKS.err=true}).then(function(){BKS.loading=false;if(done)done()}); // a file in an older format counts as not loaded
}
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
  var badge=up?'<span class="bk-b pre">'+(b.preorder?"Pre-order":"Coming soon")+(date?" · "+esc(date):"")+"</span>":b.shelf==="new_release"?'<span class="bk-b new">New</span>':"";
  var topics=(b.topics||[]).map(function(t){var n=TOPIC.filter(function(x){return x[0]===t})[0];return n?'<span class="lab">'+esc(n[1])+"</span>":""}).join("");
  var links=(b.links||[]).map(function(l){var u=safeUrl(l.url);return u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(l.label)+" ↗</a>":""}).join("");
  var press=(b.pressLinks||[]).map(function(l){var u=safeUrl(l.url);return u?'<li><a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(l.title)+"</a>"+(l.source?" · "+esc(l.source):"")+"</li>":""}).join("");
  var d=b.description||"",long=d.length>220;
  return'<article class="bk">'+cover(b)+'<div class="bk-bd"><'+hl+' class="bk-t">'+esc(b.title)+"</"+hl+">"+(b.subtitle?'<p class="bk-st">'+esc(b.subtitle)+"</p>":"")
    +((b.authors||[]).length?'<p class="bk-au">'+esc(b.authors.join(", "))+"</p>":"")
    +'<p class="bk-m">'+esc([b.publisher,up?"":date].filter(Boolean).join(" · "))+(b.isbn13?' <span class="na">ISBN '+esc(b.isbn13)+"</span>":"")+"</p>"
    +'<div class="bk-tags">'+badge+(b.isCanon?'<span class="bk-b canon">Essential Canon</span>':"")+topics+"</div>"
    +(b.isCanon&&b.whyItMatters?'<p class="bk-why">'+esc(b.whyItMatters)+"</p>":"")
    +(d?'<p class="bk-ds">'+esc(d)+"</p>"+(long?'<details class="bk-d"><summary>More<span class="vh"> about '+esc(b.title)+'</span></summary><p>'+esc(d)+"</p></details>":""):"")
    +(press?'<div class="bk-pr"><span>Reviewed in</span><ul>'+press+"</ul></div>":"")
    +'<div class="bk-l">'+links+saveBtn("b",b.id)+"</div></div></article>";
}
function filtered(){
  var L=BKS.data.books,q=norm(st.q.trim());
  return L.filter(function(b){
    if(st.shelf==="upcoming"&&b.shelf!=="upcoming")return false;
    if(st.shelf==="new_release"&&b.shelf!=="new_release")return false;
    if(st.shelf==="canon"&&!b.isCanon)return false;
    if(st.topic&&(b.topics||[]).indexOf(st.topic)<0)return false;
    if(st.pub&&b.publisher!==st.pub)return false;
    return!q||norm([b.title,b.subtitle,(b.authors||[]).join(" "),b.publisher,b.isbn13].join(" ")).indexOf(q)>-1;
  });
}
function count(shelf){var s=st.shelf;st.shelf=shelf;var n=filtered().length;st.shelf=s;return n}
function controls(){
  var pubs={};BKS.data.books.forEach(function(b){if(b.publisher)pubs[b.publisher]=(pubs[b.publisher]||0)+1});
  return'<div class="seg bk-sh" role="group" aria-label="Shelf">'+SHELF.map(function(s){return'<button type="button" data-bksh="'+s[0]+'" aria-pressed="'+(st.shelf===s[0])+'">'+s[1]+' <span class="n">'+count(s[0])+"</span></button>"}).join("")+"</div>"
    +'<div class="chips bk-tp" role="group" aria-label="Topic">'+TOPIC.map(function(t){return'<button type="button" class="chip" data-bktp="'+t[0]+'" aria-pressed="'+(st.topic===t[0])+'">'+esc(t[1])+"</button>"}).join("")+"</div>"
    +'<div class="bk-f"><label class="vh" for="bkPub">Publisher</label><select id="bkPub"><option value="">All publishers</option>'+Object.keys(pubs).sort().map(function(p){return'<option value="'+esc(p)+'"'+(st.pub===p?" selected":"")+">"+esc(p)+" ("+pubs[p]+")</option>"}).join("")+'</select><input id="bkQ" class="search" type="search" placeholder="Title, author, publisher, ISBN…" aria-label="Search books" autocomplete="off" value="'+esc(st.q)+'"></div>'
    +'<p class="rl-src" id="bkSrc"></p><div id="bkList" aria-live="polite"></div>';
}
function renderList(){
  var L=filtered(),box=$("bkList"),html="";
  if(st.shelf==="upcoming"){
    var by={};L.forEach(function(b){var k=monthKey(b);(by[k]=by[k]||[]).push(b)});
    Object.keys(by).sort().forEach(function(k){html+='<h3 class="dayh">'+esc(monthHead(k))+'</h3><div class="bk-grid">'+by[k].map(function(b){return card(b,"h4")}).join("")+"</div>"});
  }else{
    var rank={upcoming:0,new_release:1,canon:2,catalog:3};
    L=L.slice().sort(function(a,b){var r=rank[a.shelf]-rank[b.shelf];if(r)return r;var x=a.publishDate||"",y=b.publishDate||"";return a.shelf==="upcoming"?(x||"9999").localeCompare(y||"9999"):a.shelf==="canon"?a.title.localeCompare(b.title):y.localeCompare(x)});
    html=L.length?'<div class="bk-grid">'+L.slice(0,st.lim).map(function(b){return card(b,"h3")}).join("")+"</div>"+(L.length>st.lim?'<button type="button" class="more" id="bkMore">Show more ('+(L.length-st.lim)+")</button>":""):"";
  }
  box.innerHTML=html||'<p class="empty">'+(st.shelf==="upcoming"?"No forthcoming book listed"+(st.topic||st.pub||st.q?" with these filters":"")+".":"No book matches.")+"</p>";
  // Broken covers become the typographic jacket (no broken-image icons)
  box.querySelectorAll("img[data-jk]").forEach(function(im){var swap=function(){var t=im.parentNode.querySelector("template.bk-jt");if(t){im.insertAdjacentHTML("afterend",t.innerHTML);t.remove()}im.remove()};if(im.complete&&!im.naturalWidth&&im.getAttribute("src"))swap();else im.addEventListener("error",swap,{once:true})});
  document.querySelectorAll("#bkBox [data-bksh]").forEach(function(b){var k=b.getAttribute("data-bksh");b.setAttribute("aria-pressed",String(st.shelf===k));b.querySelector(".n").textContent=count(k)});
  var m=BKS.data.meta;
  $("bkSrc").innerHTML=esc(plural(L.length,"book","books"))+" · from publishers' catalogues, the ASC Store, Google Books and Open Library; dates are the publishers' and may move"+(m.generatedAt?" · updated "+esc(when(m.generatedAt)):"");
}
function renderBooks(){
  var box=$("bkBox");
  if(!BKS.data){
    if(!BKS.err)loadBooks(renderBooks);
    box.innerHTML=BKS.err?'<p class="empty lerr" role="alert"><b>The book list could not be loaded.</b> <button type="button" class="linkbtn" id="bkRetry">Retry</button></p>':'<div class="bk-grid" aria-busy="true">'+'<div class="bk sk"><div class="bk-cv"></div><div class="bk-bd"><span class="skel"></span><span class="skel"></span></div></div>'.repeat(6)+"</div>";
    $("bkSub").textContent="";
    return;
  }
  if(!BKS.data.books.length){box.innerHTML='<p class="empty">No books listed yet. The catalogue is rebuilt every week.</p>';return}
  if(!$("bkList"))box.innerHTML=controls();
  var m=BKS.data.meta;
  $("bkSub").textContent=plural(m.upcomingCount,"book","books")+" coming soon";
  renderList();
}
function booksClick(e){
  var t=e.target.closest&&e.target.closest("[data-bksh],[data-bktp],#bkMore,#bkRetry");if(!t)return;
  if(t.id==="bkRetry"){BKS.err=false;renderBooks();return}
  if(t.id==="bkMore"){st.lim+=48;renderList();return}
  if(t.hasAttribute("data-bksh")){st.shelf=t.getAttribute("data-bksh");st.lim=48}
  else{st.topic=t.getAttribute("data-bktp");document.querySelectorAll("#bkBox [data-bktp]").forEach(function(b){b.setAttribute("aria-pressed",String(b.getAttribute("data-bktp")===st.topic))})}
  renderList();
}
var qT=null;
function booksInput(e){
  if(e.target.id==="bkQ"){clearTimeout(qT);var v=e.target.value;qT=setTimeout(function(){st.q=v;st.lim=48;renderList()},120)}
  else if(e.target.id==="bkPub"){st.pub=e.target.value;st.lim=48;renderList()}
}
export { BKS, loadBooks, renderBooks, booksClick, booksInput, bookDate };
