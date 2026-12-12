/* ---------- Torrent settings (#torrent) ---------- */
var HOME_VIDEO_CONFIG={label:"Torrent",hash:"torrent",dataUrl:"home-video.json"};
var TORRENT_LINKS=[
  {id:"knaben",label:"Knaben",url:"https://knaben.org/search/{q}/0/1/seeders"},
  {id:"btdig",label:"BTDig",url:"https://btdig.com/search?q={q}"},
  {id:"rutracker",label:"RuTracker",url:"https://rutracker.org/forum/tracker.php?nm={q}"},
  {id:"tgx",label:"TorrentGalaxy",url:"https://torrentgalaxy.to/torrents.php?search={imdb}",fallback:"https://torrentgalaxy.to/torrents.php?search={q}"},
  {id:"yts",label:"YTS",url:"https://yts.mx/browse-movies/{imdb}/all/all/0/latest/0/all",fallback:"https://yts.mx/browse-movies/{q}/all/all/0/latest/0/all"},
  {id:"1337x",label:"1337x",url:"https://1337x.to/search/{q}/1/"},
  {id:"ext",label:"EXT.to",url:"https://ext.to/browse/?q={q}"},
  {id:"bitsearch",label:"BitSearch",url:"https://bitsearch.to/search?q={q}"}
];
var SUBTITLE_LINKS=[
  {id:"subdl",label:"SubDL",url:"https://subdl.com/search/{t}"},
  {id:"subsource",label:"Subsource",url:"https://subsource.net/search/{t}"},
  {id:"subf2m",label:"Subf2m",url:"https://subf2m.co/subtitles/searchbytitle?query={t}"},
  {id:"os-en",label:"OpenSubtitles · EN",url:"https://www.opensubtitles.org/en/search/sublanguageid-eng/imdbid-{imdbNum}",fallback:"https://www.opensubtitles.org/en/search2/sublanguageid-eng/moviename-{q}"},
  {id:"os-vi",label:"OpenSubtitles · VI",url:"https://www.opensubtitles.org/en/search/sublanguageid-vie/imdbid-{imdbNum}",fallback:"https://www.opensubtitles.org/en/search2/sublanguageid-vie/moviename-{q}"},
  {id:"os-com",label:"OpenSubtitles.com",url:"https://www.opensubtitles.com/en/en/search-all/q-{imdb}/hearing_impaired-include/machine_translated-/trusted_sources-",fallback:"https://www.opensubtitles.com/en/en/search-all/q-{q}/hearing_impaired-include/machine_translated-/trusted_sources-"},
  {id:"yify-sub",label:"YIFY Subtitles",url:"https://yifysubtitles.ch/movie-imdb/{imdb}",fallback:"https://yifysubtitles.ch/search?q={q}"},
  {id:"podnapisi",label:"Podnapisi",url:"https://www.podnapisi.net/subtitles/search/?keywords={q}"}
];
/** A filled link {label, href} for one film, or null */
function fillLink(tpl,film){
  var imdb=/^tt\d+$/.test(film.imdb||"")?film.imdb:"";
  var src=/\{imdb(Num)?\}/.test(tpl.url)&&!imdb?tpl.fallback:tpl.url;
  if(!src)return null;
  var q=film.t+(film.y?" "+film.y:"");
  var href=src.replace(/\{q\}/g,encodeURIComponent(q)).replace(/\{t\}/g,encodeURIComponent(film.t)).replace(/\{y\}/g,encodeURIComponent(film.y||"")).replace(/\{imdbNum\}/g,imdb.replace(/^tt0*/,"")).replace(/\{imdb\}/g,imdb);
  return{label:tpl.label,href:href};
}
export { HOME_VIDEO_CONFIG, TORRENT_LINKS, SUBTITLE_LINKS, fillLink };
