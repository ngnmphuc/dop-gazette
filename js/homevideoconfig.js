/* ---------- Home Video settings (12 Dec 2026) ----------
   The tab's name and address, and the outside links each film gets: where to watch or buy it legally, and searches
   for English / Vietnamese subtitles. Edit this file to add or remove a link; no other file needs to change.
   A template takes {q} (title + year, URL-encoded), {t} (title), {y} (year) and {imdb} (tt…, an IMDb id when the film
   has one; templates that need it are skipped for films without one, "fallback" then takes over). */
var HOME_VIDEO_CONFIG={label:"Home Video",hash:"home-video",dataUrl:"home-video.json"};
var WATCH_LINKS=[
  {id:"wts",label:"When To Stream",url:"https://whentostream.com/?s={t}"},
  {id:"bluray",label:"Blu-ray.com",url:"https://www.blu-ray.com/search/?quicksearch=1&quicksearch_country=all&quicksearch_keyword={t}&section=bluraymovies"},
  {id:"imdb",label:"IMDb",url:"https://www.imdb.com/title/{imdb}/",fallback:"https://www.imdb.com/find/?q={q}&s=tt"},
  {id:"lb",label:"Letterboxd",url:"https://letterboxd.com/imdb/{imdb}/",fallback:"https://letterboxd.com/search/films/{t}/"}
];
var SUBTITLE_LINKS=[
  {id:"subdl",label:"SubDL",url:"https://subdl.com/search/{t}"},
  {id:"os-en",label:"OpenSubtitles · English",url:"https://www.opensubtitles.org/en/search/sublanguageid-eng/imdbid-{imdbNum}",fallback:"https://www.opensubtitles.org/en/search2/sublanguageid-eng/moviename-{q}"},
  {id:"os-vi",label:"OpenSubtitles · Vietnamese",url:"https://www.opensubtitles.org/en/search/sublanguageid-vie/imdbid-{imdbNum}",fallback:"https://www.opensubtitles.org/en/search2/sublanguageid-vie/moviename-{q}"},
  {id:"subsource",label:"Subsource",url:"https://subsource.net/search/{t}"}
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
export { HOME_VIDEO_CONFIG, WATCH_LINKS, SUBTITLE_LINKS, fillLink };
