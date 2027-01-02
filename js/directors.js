// directors.js: the directors a cinematographer worked with more than once ("Frequent directors" on their page, 25 Dec
// 2026). Pure functions, no page and no network.
function fold(s){return String(s||"").replace(/[đĐ]/g,"d").replace(/[łŁ]/g,"l").normalize("NFD").replace(/[\u0300-\u036f]/g,"").normalize("NFC").toLowerCase()}
function bareName(t){return String(t||"").replace(/\s*\((?:\d{4} )?(?:[a-z]+ )?(?:film|movie|short film|TV series|miniseries)\)$/i,"").trim()}
function titleKey(t){return fold(bareName(t)).replace(/&/g," and ").replace(/[^\p{L}\p{N}]+/gu," ").trim()}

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

export { frequentDirectors, splitNames };
