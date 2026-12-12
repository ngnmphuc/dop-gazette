/* ---------- Torrent settings (#torrent) ---------- */
var HOME_VIDEO_CONFIG={label:"Torrent",hash:"torrent",dataUrl:"home-video.json"};
var TRACKERS=[
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://exodus.desync.com:6969/announce"
];
var TORRENT_LINKS=[
  {id:"knaben",label:"Knaben",url:"https://knaben.org/search/{q}/0/1/seeders"},
  {id:"btdig",label:"BTDig",url:"https://btdig.com/search?q={q}"},
  {id:"rutracker",label:"RuTracker",url:"https://rutracker.org/forum/tracker.php?nm={q}"},
  {id:"yts",label:"YTS",url:"https://yts.mx/browse-movies/{imdb}/all/all/0/latest/0/all",fallback:"https://yts.mx/browse-movies/{q}/all/all/0/latest/0/all"},
  {id:"1337x",label:"1337x",url:"https://1337x.to/search/{q}/1/"}
];
var SUBTITLE_LINKS=[
  {id:"subdl",label:"SubDL",url:"https://subdl.com/search/{t}"},
  {id:"os-en",label:"OpenSubtitles · English",url:"https://www.opensubtitles.org/en/search/sublanguageid-eng/imdbid-{imdbNum}",fallback:"https://www.opensubtitles.org/en/search2/sublanguageid-eng/moviename-{q}"},
  {id:"os-vi",label:"OpenSubtitles · Vietnamese",url:"https://www.opensubtitles.org/en/search/sublanguageid-vie/imdbid-{imdbNum}",fallback:"https://www.opensubtitles.org/en/search2/sublanguageid-vie/moviename-{q}"},
  {id:"subsource",label:"Subsource",url:"https://subsource.net/search/{t}"}
];
function buildMagnet(hash,name){
  if(!hash||!/^[a-f0-9]{40}$/i.test(hash))return"";
  var tr=TRACKERS.map(function(u){return"&tr="+encodeURIComponent(u)}).join("");
  return"magnet:?xt=urn:btih:"+hash.toUpperCase()+"&dn="+encodeURIComponent(name||hash)+tr;
}
/** A filled link {label, href} for one film, or null */
function fillLink(tpl,film){
  var imdb=/^tt\d+$/.test(film.imdb||"")?film.imdb:"";
  var src=/\{imdb(Num)?\}/.test(tpl.url)&&!imdb?tpl.fallback:tpl.url;
  if(!src)return null;
  var q=film.t+(film.y?" "+film.y:"");
  var href=src.replace(/\{q\}/g,encodeURIComponent(q)).replace(/\{t\}/g,encodeURIComponent(film.t)).replace(/\{y\}/g,encodeURIComponent(film.y||"")).replace(/\{imdbNum\}/g,imdb.replace(/^tt0*/,"")).replace(/\{imdb\}/g,imdb);
  return{label:tpl.label,href:href};
}
export { HOME_VIDEO_CONFIG, TORRENT_LINKS, SUBTITLE_LINKS, buildMagnet, fillLink };
