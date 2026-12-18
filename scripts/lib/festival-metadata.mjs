// Optional metadata enrichment for manually verified award/festival nominees.
// TMDB is the primary poster/credit source; OMDb is a fallback and adds IMDb/RT ratings.
// Results are cached by normalized title + actual film year (not ceremony year).
const norm=s=>String(s||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export async function enrichAnnouncedNominees(announcements=[],fetchJSON,{tmdbKey="",tmdbToken="",omdbKey="",cache={},today=new Date().toISOString(),maxLookups=60}={}){
 if(typeof fetchJSON!=="function"||(!tmdbKey&&!tmdbToken&&!omdbKey))return announcements;
 const out=announcements.map(a=>({...a,categories:(a.categories||[]).map(c=>({...c,nominees:(c.nominees||[]).map(n=>({...n}))}))}));
 const unique=new Map();
 for(const a of out)for(const c of a.categories)for(const n of c.nominees){const title=String(n.film||n.title||"").trim();if(!title)continue;const y=Number(n.year||a.filmYear)||0,k=norm(title)+"|"+y;if(!unique.has(k))unique.set(k,{title,year:y,targets:[]});unique.get(k).targets.push(n)}
 let lookups=0;
 for(const[key,item]of unique){
  let meta=cache[key]?.meta||{},age=Date.now()-Date.parse(cache[key]?.at||0),fresh=!!cache[key]?.at&&age<(Object.keys(meta).length?30:0.25)*864e5;
  if(!fresh){
   if(lookups>=maxLookups)continue;
   lookups++;meta={};let imdb="";
   try{if(tmdbKey||tmdbToken){const base="https://api.themoviedb.org/3",auth=tmdbKey?"&api_key="+encodeURIComponent(tmdbKey):"",headers=tmdbToken?{Authorization:"Bearer "+tmdbToken}:{};
    const sr=await fetchJSON(base+"/search/movie?query="+encodeURIComponent(item.title)+(item.year?"&year="+item.year:"")+auth,headers),list=Array.isArray(sr?.results)?sr.results:[];
    const hit=list.find(x=>norm(x.title)===norm(item.title)&&(!item.year||!x.release_date||Math.abs(+x.release_date.slice(0,4)-item.year)<=1));
    if(hit?.id){const d=await fetchJSON(base+"/movie/"+hit.id+"?append_to_response=credits,external_ids"+auth,headers);if(d?.id){meta.tmdbId=d.id;imdb=d.imdb_id||d.external_ids?.imdb_id||"";if(d.poster_path)meta.img="https://image.tmdb.org/t/p/w342"+d.poster_path;const crew=d.credits?.crew||[],dirs=crew.filter(x=>x.job==="Director").map(x=>x.name).filter(Boolean),dops=crew.filter(x=>/director of photography|cinematography/i.test(x.job||"")).map(x=>x.name).filter(Boolean);if(dirs.length)meta.dir=[...new Set(dirs)];if(dops.length)meta.dop=[...new Set(dops)];if(d.genres?.length)meta.g=d.genres.map(x=>x.name).filter(Boolean)}}}}
   catch{}
   try{if(omdbKey){const q=imdb?"i="+encodeURIComponent(imdb):"t="+encodeURIComponent(item.title)+(item.year?"&y="+item.year:"");const om=await fetchJSON("https://www.omdbapi.com/?"+q+"&apikey="+encodeURIComponent(omdbKey));if(om?.Response==="True"){imdb=om.imdbID||imdb;if(!meta.img&&om.Poster&&om.Poster!=="N/A"&&/^https?:\/\//i.test(om.Poster))meta.img=om.Poster;if(om.imdbRating&&om.imdbRating!=="N/A")meta.ir=Number(om.imdbRating);if(om.imdbVotes&&om.imdbVotes!=="N/A")meta.iv=Number(String(om.imdbVotes).replace(/,/g,""));const rt=(om.Ratings||[]).find(x=>x.Source==="Rotten Tomatoes");if(rt?.Value)meta.rt=rt.Value;if(om.Metascore&&om.Metascore!=="N/A")meta.mc=Number(om.Metascore);if(!meta.dir&&om.Director&&om.Director!=="N/A")meta.dir=om.Director.split(",").map(x=>x.trim()).filter(Boolean);if(!meta.g&&om.Genre&&om.Genre!=="N/A")meta.g=om.Genre.split(",").map(x=>x.trim()).filter(Boolean)}}}catch{}
   if(imdb)meta.imdb=imdb;
   cache[key]={at:today,meta};
  }
  for(const n of item.targets)for(const[k,v]of Object.entries(meta)){const empty=n[k]==null||n[k]===""||(Array.isArray(n[k])&&!n[k].length);if(empty&&v!=null&&v!==""&&(!Array.isArray(v)||v.length))n[k]=v}
 }
 return out;
}
