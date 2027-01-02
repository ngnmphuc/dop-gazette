// wordfilm.js: which of a cinematographer's films a headline is about ("‘1917’ DP Roger Deakins on the Film’s Historic
// Shoot" → 1917). Pure, shared by the profile page (js/dop.js) and the archive search (scripts/lib/dop-words.mjs).
var fold=function(t){return String(t||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[‘’`´]/g,"'").replace(/[“”«»„]/g,'"')};
var words=function(t){return fold(t).replace(/&/g," and ").replace(/'(?=[a-z]\b)/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim()};
function bareTitle(t){return String(t||"").replace(/\s*\((?:\d{4} )?(?:film|movie|TV series|miniseries)\)$/i,"")}
// The title in quotation marks, with or without a comma inside them
function quoted(h,t){return fold(h).split(/"|(?:^|[\s(\[,:])'|'(?=$|[\s)\],:.;!?])/).some(function(s){return words(s).toLowerCase()===t})}
// A common travel idiom is weak evidence even in a "behind the scenes" headline (#85).
// The archive owner and a cached search label are not independent evidence of the film.
function titleContext(headline,title,dop){
  if(words(bareTitle(title)).toLowerCase()!=="on the road")return true;
  var h=fold(headline).toLowerCase(),s=" "+words(h)+" ";
  return /(?:^|[^\p{L}\p{N}])(["'])on the road[,.!?]?\1(?:$|[^\p{L}\p{N}])/u.test(h)
    ||[].concat(dop||[]).some(function(name){var n=words(name).toLowerCase();return !!n&&s.indexOf(" "+n+" ")!==-1})
    ||/ (?:cinematography of|director of photography on|film|movie) on the road | on the road (?:cinematographer|cinematography|dp) /.test(s);
}
/** films: [[title, year], …]. The longest title found in the headline, or "" */
function filmOf(headline,films,dop){
  var H=words(headline),h=" "+H.toLowerCase()+" ",best="",len=0;
  (films||[]).forEach(function(f){
    var full=bareTitle(f&&f[0]),ways=[full],sub=/^([^:]{4,}):\s/.exec(full);
    // "Dune 3" and "Killers" are not tried: a subtitle may be dropped only when what is left is two words or more
    if(sub&&/\s/.test(sub[1].trim()))ways.push(sub[1]);
    ways.forEach(function(w){
      var W=words(w),t=W.toLowerCase();if(!t||t.length<=len)return;
      var one=!/\s/.test(t),ok;
      if(!one)ok=h.indexOf(" "+t+" ")>-1&&(t.length>7||quoted(headline,t));
      // One word is often an ordinary word (Doubt, Her, Heat): in quotation marks, or written as a title after on, of, for…
      else ok=quoted(headline,t)||h.indexOf(" "+t+" ")>-1&&((t.length>5||/^\d{4}$/.test(t))&&(" "+H+" ").indexOf(" "+W+" ")>-1&&new RegExp("(?:\\b(?:[Oo]n|[Oo]f|[Ff]or|[Ss]hot|[Ss]hooting|[Ff]ilming|[Tt]alks?|[Bb]ehind|[Mm]aking|[Ii]n|FSF|ASC|BSC|AFC|with) |^)"+W+"(?: |$)").test(H));
      if(ok&&titleContext(headline,w,dop)){best=f[0];len=t.length}
    });
  });
  return best;
}
/** The archive by film, the newest film first; what is not about one film comes last under "" */
function groupByFilm(list,films,dop){
  var by={},year={},order=[];
  (films||[]).forEach(function(f){year[bareTitle(f[0])]=+f[1]||0});
  (list||[]).forEach(function(x){
    var t=bareTitle(filmOf(x.t,films,dop)||(x.f&&titleContext(x.t,x.f,dop)?x.f:""));if(t&&!(t in year))t="";
    if(!by[t]){by[t]=[];order.push(t)}
    by[t].push(x);
  });
  return order.sort(function(a,b){return!a-!b||year[b]-year[a]||a.localeCompare(b)}).map(function(t){return{t:t,y:year[t]||0,w:by[t]}});
}

export { bareTitle, titleContext, filmOf, groupByFilm };
