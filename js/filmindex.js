// filmindex.js: one identity and one address per film (25 Dec 2026). Pure (no page, no network), shared by the site
// (js/film.js) and the static pages (scripts/build-static.mjs), so #film-<slug> and film/<slug>.html always agree.
// A film is the same film by its IMDb id first, then its Wikidata item, then its Wikipedia page, then its title and
// year. Two films of one title and different years are never joined, and an uncertain title gives no link at all.
function fold(s){return String(s||"").replace(/[đĐ]/g,"d").replace(/[łŁ]/g,"l").normalize("NFD").replace(/[\u0300-\u036f]/g,"").normalize("NFC").toLowerCase()}
function slugify(s){return fold(s).replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"")}
function bareName(t){return String(t||"").replace(/\s*\((?:\d{4} )?(?:[a-z]+ )?(?:film|movie|short film|TV series|miniseries)\)$/i,"").trim()}
function titleKey(t){return fold(bareName(t)).replace(/&/g," and ").replace(/[^\p{L}\p{N}]+/gu," ").trim()}
function pageOf(r){return String(r&&(r.wp||r.page)||"").replace(/_/g," ").trim()}
function yearIn(r){
  var y=+(r&&(r.y||r.year||r.releaseYear))||0;if(y)return y;
  var m=/\((\d{4}) [^)]*film\)$/.exec(pageOf(r))||/\((\d{4}) [^)]*film\)$/.exec(String(r&&r.t||""));if(m)return+m[1];
  return+String(r&&(r.th||r.rel)||"").slice(0,4)||0;
}
// The address: the Wikipedia page's name when there is one (as the pages film/*.html have always had), else title-year
function filmSlug(r){var p=pageOf(r);if(p)return slugify(p);var t=slugify(bareName(r&&r.t)),y=yearIn(r);return t?t+(y?"-"+y:""):""}
function notFilm(r){return/\b(?:TV|television) (?:series|season|program|special)\b|\bseason \d+\b|\(.*(?:series|season|soundtrack|album|novel|video game)\)/i.test(pageOf(r))}
function idOf(r){return String(r&&(r.im||r.imdb)||"")}
function people(r){return[].concat(r&&r.dir||[],r&&r.dop||[]).map(function(n){return fold(typeof n==="string"?n:n&&n.n)}).filter(Boolean)}
// Two records that both name people and share none are two films
function strangers(a,b){var A=people(a),B=people(b);return!!(A.length&&B.length)&&!A.some(function(n){return B.indexOf(n)>-1})}

function createFilmIndex(){
  var ix={films:[],im:Object.create(null),qid:Object.create(null),page:Object.create(null),pic:Object.create(null),title:Object.create(null),slug:Object.create(null)};
  function pages(r){return[r.wp,r.page].map(function(p){return fold(String(p||"").replace(/_/g," "))}).filter(Boolean)}
  // The picture of a film's own article: one picture file, one film (two cinematographers who shot it together)
  function picOf(r){var m=/\/wikipedia\/(?:thumb\/)?[a-z]+\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^\/?#]+)/.exec(String(r&&r.img||""));return m?m[1]:""}
  function clash(f,r){
    var im=idOf(r),y=yearIn(r);
    return!!(im&&f.im&&im!==f.im||r.qid&&f.qid&&r.qid!==f.qid&&!(im&&im===f.im)||y&&f.y&&Math.abs(y-f.y)>1);
  }
  function named(t){return ix.title[titleKey(t)]||[]}
  // Title and year: the exact year first; a year off by one only when it leaves one film and the people agree
  function byTitle(r,near){
    var y=yearIn(r),L=[],seen=[];
    [r.t,r.o].concat(r.titles||[]).filter(Boolean).forEach(function(t){named(t).forEach(function(f){if(seen.indexOf(f)<0){seen.push(f);if(!clash(f,r)&&!strangers(f,r))L.push(f)}})});
    if(!L.length)return null;
    if(y){
      var same=L.filter(function(f){return f.y===y});if(same.length)return same.length===1?same[0]:null;
      // no year on the other side: only when nothing else bears the title
      return L.length===1&&(L[0].y||people(r).length&&people(L[0]).length||near)?L[0]:null;
    }
    if(near){var N=L.filter(function(f){return f.y&&(f.y===near||f.y===near-1)});if(N.length===1)return N[0];if(N.length)return null;return L.length===1&&!L[0].y?L[0]:null}
    // A title alone names a film only when no other film has it
    return seen.length===1&&L.length===1?L[0]:null;
  }
  function find(r,near){
    if(!r)return null;
    var im=idOf(r),f=im&&ix.im[im]||r.qid&&ix.qid[r.qid]||null;
    if(f&&!(yearIn(r)&&f.y&&Math.abs(yearIn(r)-f.y)>1))return f;
    var P=pages(r);for(var i=0;i<P.length;i++){f=ix.page[P[i]];if(f&&!clash(f,r))return f}
    f=picOf(r)&&ix.pic[picOf(r)];if(f&&!clash(f,r))return f;
    return byTitle(r,near);
  }
  function claim(s,f){if(s&&!ix.slug[s])ix.slug[s]=f}
  // Adds a record, or completes the film it belongs to. Returns the film, or null for what is not a film.
  function add(r,src){
    if(!r||!(r.t||r.wp||r.page)||notFilm(r))return null;
    var t=r.t||bareName(pageOf(r)),x=Object.assign({},r,{t:t}),f=find(x);
    if(!f){
      f={t:bareName(t),y:yearIn(x),im:"",qid:"",page:"",dir:[],dop:[],img:"",src:{},slug:""};
      var s=filmSlug(x)||slugify(t);
      if(ix.slug[s]&&s){s=s+"-"+(idOf(x)||(x.qid||"").toLowerCase()||slugify(people(x)[0])||"2");while(ix.slug[s])s+="-2"}
      f.slug=s;ix.films.push(f);claim(s,f);
    }
    var im=idOf(x);
    if(!f.im&&im){f.im=im}if(f.im&&!ix.im[f.im])ix.im[f.im]=f;
    if(!f.qid&&x.qid)f.qid=x.qid;if(f.qid&&!ix.qid[f.qid])ix.qid[f.qid]=f;
    if(!f.page&&pageOf(x))f.page=pageOf(x);
    pages(x).forEach(function(p){if(!ix.page[p])ix.page[p]=f});
    if(!f.y)f.y=yearIn(x);
    ["dir","dop"].forEach(function(k){var L=(x[k]||[]).map(function(n){return typeof n==="string"?n:n&&n.n}).filter(Boolean);if(!f[k].length&&L.length)f[k]=L;else if(src==="dop"&&k==="dop")L.forEach(function(n){if(!f.src.meta&&!f.src.fest&&!f.src.info&&!f[k].some(function(m){return fold(m)===fold(n)}))f[k]=f[k].concat(n)})});
    if(!f.img&&x.img)f.img=x.img;if(picOf(x)&&!ix.pic[picOf(x)])ix.pic[picOf(x)]=f;if(!f.o&&x.o)f.o=x.o;
    f.src[src||"x"]=1;
    [t,x.o].concat(x.titles||[]).filter(Boolean).forEach(function(n){var k=titleKey(n);if(!k)return;var L=ix.title[k]||(ix.title[k]=[]);if(L.indexOf(f)<0)L.push(f)});
    // Every name the film goes by opens its page
    [x.wp,x.page].filter(Boolean).forEach(function(p){claim(slugify(p),f)});
    if(f.y)claim(slugify(f.t)+"-"+f.y,f);
    return f;
  }
  // A short address without a year (#film-skyfall) opens the only film of that title
  function bySlug(s){if(ix.slug[s])return ix.slug[s];var L=ix.title[String(s||"").replace(/-/g," ")]||[];return L.length===1?L[0]:null}
  return{films:ix.films,add:add,find:find,bySlug:bySlug};
}

/* Frequent directors of a cinematographer. films: [[title, year]…]; dirOf(title, year) → the directors' names (a list,
   or one text with several names). Two films or more together, most films first, then the most recent. */
function splitNames(v){return[].concat(v||[]).reduce(function(o,n){return o.concat(String(n||"").replace(/,\s*(Jr|Sr)\b/g," $1").split(/\s*(?:,|;|&|\band\b)\s*/))},[]).map(function(n){return n.replace(/\s+/g," ").trim()}).filter(Boolean)}
function frequentDirectors(films,dirOf,min){
  var by=Object.create(null),out=[],self=Object.create(null);
  (films||[]).forEach(function(f){
    if(!f||!f[0])return;var k=titleKey(f[0])+"|"+(f[1]||"");if(self[k])return;self[k]=1;
    var seen={};
    splitNames(dirOf(f[0],f[1])).forEach(function(n){
      var d=fold(n);if(seen[d])return;seen[d]=1;
      var g=by[d];if(!g){g=by[d]={n:n,films:[],last:0};out.push(g)}
      g.films.push({t:bareName(f[0]),y:+f[1]||0});g.last=Math.max(g.last,+f[1]||0);
    });
  });
  return out.filter(function(g){return g.films.length>=(min||2)}).map(function(g){g.films.sort(function(a,b){return b.y-a.y||a.t.localeCompare(b.t)});g.count=g.films.length;return g})
    .sort(function(a,b){return b.count-a.count||b.last-a.last||a.n.localeCompare(b.n)});
}

/* Is a story about this film? film {t, y, dir, dop}; text: headline; more: its opening lines.
   A long title written out is enough; a short or one-word title (Rose, Her, Heat) must stand in quotation marks and come
   with the director or the cinematographer. */
function aboutFilm(film,text,more){
  var T=bareName(film&&film.t),k=titleKey(T);if(!k)return false;
  var raw=" "+String(text||"").replace(/[‘’`´]/g,"'").replace(/[“”«»„]/g,'"').replace(/\s+/g," ")+" ",h=" "+titleKey(raw)+" ";
  if(h.indexOf(" "+k+" ")<0)return false;
  var n=k.split(" ").length,q=raw.split(/"|(?:^|[\s(\[,:])'|'(?=$|[\s)\],:.;!?])/).some(function(s){return titleKey(s)===k});
  var who=people(film),all=fold(raw+" "+(more||"")),person=who.some(function(p){return p.indexOf(" ")>0&&all.indexOf(p)>-1});
  if(person)return n>1||q||new RegExp("(?:^|[^\\p{L}\\p{N}])"+T.replace(/[‘’]/g,"'").replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"(?:$|[^\\p{L}\\p{N}])","u").test(raw);
  // No name given: three words or more as written, or two in quotation marks
  var caps=raw.indexOf(T.replace(/[‘’]/g,"'"))>-1;
  return n>=3&&caps&&k.length>=10||n===2&&q&&k.length>=8;
}

export { fold, slugify, bareName, titleKey, filmSlug, createFilmIndex, frequentDirectors, splitNames, aboutFilm };
