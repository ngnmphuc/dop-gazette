/* ---------- Torrent settings (#torrent) ---------- */
var HOME_VIDEO_CONFIG={label:"Torrent",hash:"torrent",dataUrl:"home-video.json"};
var TORRENT_LINKS=[
  {id:"knaben",label:"Knaben",url:"https://knaben.org/search/{q}/0/1/seeders"},
  {id:"ext",label:"EXT.to",url:"https://ext.to/browse/?imdb_id={imdb}",fallback:"https://ext.to/browse/?q={q}"},
  {id:"therarbg",label:"TheRARBG",url:"https://therarbg.com/get-posts/keywords:{imdb}/",fallback:"https://therarbg.com/get-posts/keywords:{q}/"},
  {id:"uindex",label:"UIndex",url:"https://uindex.org/search.php?search={q}&c=0"},
  {id:"bt4g",label:"BT4G",url:"https://bt4gprx.com/search?q={q}&category=movie"},
  {id:"bitsearch",label:"BitSearch",url:"https://bitsearch.eu/search?q={q}&sort=seeders"},
  {id:"tpb",label:"The Pirate Bay",url:"https://thepiratebay.org/search.php?q={imdb}",fallback:"https://thepiratebay.org/search.php?q={q}&cat=200"},
  {id:"1337x",label:"1337x",url:"https://1337x.to/category-search/{q}/Movies/1/"}
];
var SUBTITLE_LINKS=[
  {id:"subdl",label:"SubDL",url:"https://subdl.com/search/{imdb}",fallback:"https://subdl.com/search/{q}"},
  {id:"subsource",label:"SubSource",url:"https://subsource.net/search?q={imdb}",fallback:"https://subsource.net/search?q={q}"},
  {id:"os-en",label:"OpenSubtitles · EN",url:"https://www.opensubtitles.com/en/en/search-all/q-{imdb}/hearing_impaired-include/machine_translated-/trusted_sources-",fallback:"https://www.opensubtitles.com/en/en/search-all/q-{q}/hearing_impaired-include/machine_translated-/trusted_sources-"},
  {id:"os-vi",label:"OpenSubtitles · VI",url:"https://www.opensubtitles.org/en/search/sublanguageid-vie/imdbid-{imdbNum}",fallback:"https://www.opensubtitles.org/en/search2/sublanguageid-vie/moviename-{q}"},
  {id:"yify-sub",label:"YIFY Subtitles",url:"https://yifysubtitles.ch/movie-imdb/{imdb}",fallback:"https://yifysubtitles.ch/search?q={q}"},
  {id:"podnapisi",label:"Podnapisi",url:"https://www.podnapisi.net/subtitles/search/?keywords={q}"},
  {id:"subcat",label:"SubtitleCat",url:"https://www.subtitlecat.com/index.php?search={q}"}
];
/** A filled link {label, href} for one film, or null */
function fillLink(tpl,film){
  var imdb=/^tt\d+$/.test(film.imdb||"")?film.imdb:"";
  var src=/\{imdb(Num)?\}/.test(tpl.url)&&!imdb?tpl.fallback:tpl.url;
  if(!src)return null;
  var cleanT=String(film.t||"").replace(/\s*\(\s*(?:19|20)\d{2}\s*\)\s*$/g,"").replace(/\s*\[\s*(?:19|20)\d{2}\s*\]\s*$/g,"").replace(/\s*\(\s*(?:secret screening|work[- ]in[- ]progress|special screening|sneak preview)\s*\)\s*$/gi,"").trim();
  var q=cleanT+(film.y?" "+film.y:"");
  var href=src.replace(/\{q\}/g,encodeURIComponent(q)).replace(/\{t\}/g,encodeURIComponent(cleanT)).replace(/\{y\}/g,encodeURIComponent(film.y||"")).replace(/\{imdbNum\}/g,imdb.replace(/^tt0*/,"")).replace(/\{imdb\}/g,imdb);
  return{label:tpl.label,href:href};
}
export { HOME_VIDEO_CONFIG, TORRENT_LINKS, SUBTITLE_LINKS, fillLink };
