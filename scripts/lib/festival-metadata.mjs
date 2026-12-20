// Optional metadata enrichment for manually verified award/festival nominees.
// TMDB is the primary poster/credit source; OMDb is a fallback and adds IMDb/RT ratings.
// Results are cached by normalized title + actual film year (not ceremony year).
const norm=s=>String(s||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export async function enrichAnnouncedNominees(announcements=[],fetchJSON,{tmdbKey="",tmdbToken="",omdbKey="",cache={},today=new Date().toISOString(),maxLookups=60}={}){
 if(typeof fetchJSON!=="function"||(!tmdbKey&&!tmdbToken&&!omdbKey))return announcements;
 const out=announcements.map(a=>({...a,categories:(a.categories||[]).map(c=>({...c,nominees:(c.nominees||[]).map(n=>({...n}))}))}));
 const unique=new Map();
 for(const a of out)for(const c of a.categories)for(const n of c.nominees){
  const title=String(n.film||n.title||"").trim();if(!title)continue;
  const year=Number(n.year||a.filmYear)||0,imdb=String(n.imdb||n.imdbId||"").trim();
  // A ceremony year is not a film year. Without an IMDb ID, require the actual release year.
  if(!imdb&&!year)continue;
  const key=imdb?"imdb|"+imdb:norm(title)+"|"+year;
  if(!unique.has(key))unique.set(key,{title,year,imdb,targets:[]});
  unique.get(key).targets.push(n);
 }
 let lookups=0;
 for(const[key,item]of unique){
  const old=cache[key]||(!item.imdb&&item.year?cache[norm(item.title)+"|"+item.year]:null)||{};
  const sameIdentity=old.identity&&norm(old.identity.title)===norm(item.title)&&Number(old.identity.year||0)===item.year&&(!item.imdb||old.identity.imdb===item.imdb);
  let meta=sameIdentity?(old.meta||{}):{},age=Date.now()-Date.parse(old.at||0),fresh=sameIdentity&&!!old.at&&age<(Object.keys(meta).length?30:0.25)*864e5;
  if(!fresh){
   if(lookups>=maxLookups)continue;
   lookups++;meta={};let imdb=item.imdb||"";
   const base="https://api.themoviedb.org/3",auth=tmdbKey?"&api_key="+encodeURIComponent(tmdbKey):"",headers=tmdbToken?{Authorization:"Bearer "+tmdbToken}:{};
   let hit=null;
   try{
    if((tmdbKey||tmdbToken)&&imdb){
     const found=await fetchJSON(base+"/find/"+encodeURIComponent(imdb)+"?external_source=imdb_id"+auth,headers);
     hit=(found?.movie_results||[]).find(x=>x.id&&(!item.year||(x.release_date&&Math.abs(Number(x.release_date.slice(0,4))-item.year)<=1)))||null;
    }
    if((tmdbKey||tmdbToken)&&!hit&&item.year){
     const sr=await fetchJSON(base+"/search/movie?query="+encodeURIComponent(item.title)+"&year="+item.year+auth,headers),list=Array.isArray(sr?.results)?sr.results:[];
     const exact=list.filter(x=>(norm(x.title)===norm(item.title)||norm(x.original_title)===norm(item.title))&&x.release_date&&Math.abs(Number(x.release_date.slice(0,4))-item.year)<=1);
     if(exact.length===1)hit=exact[0];
    }
    if(hit?.id){
     const d=await fetchJSON(base+"/movie/"+hit.id+"?append_to_response=credits,external_ids"+auth,headers);
     const detailYear=Number(String(d?.release_date||"").slice(0,4));
     const detailImdb=String(d?.imdb_id||d?.external_ids?.imdb_id||"");
     const identityOK=d?.id===hit.id&&(item.imdb?detailImdb===item.imdb:!!item.year&&!!detailYear&&Math.abs(detailYear-item.year)<=1)&&(norm(d.title)===norm(item.title)||norm(d.original_title)===norm(item.title));
     if(identityOK){
      meta.tmdbId=d.id;imdb=detailImdb||imdb;
      if(d.poster_path)meta.img="https://image.tmdb.org/t/p/w342"+d.poster_path;
      const crew=d.credits?.crew||[],dirs=crew.filter(x=>x.job==="Director").map(x=>x.name).filter(Boolean),dops=crew.filter(x=>/director of photography|cinematography/i.test(x.job||"")).map(x=>x.name).filter(Boolean);
      if(dirs.length)meta.dir=[...new Set(dirs)];if(dops.length)meta.dop=[...new Set(dops)];if(d.genres?.length)meta.g=d.genres.map(x=>x.name).filter(Boolean);
     }
    }
   }catch{}
   try{
    if(omdbKey&&(imdb||item.year)){
     const q=imdb?"i="+encodeURIComponent(imdb):"t="+encodeURIComponent(item.title)+"&y="+item.year;
     const om=await fetchJSON("https://www.omdbapi.com/?"+q+"&apikey="+encodeURIComponent(omdbKey));
     const omYear=Number(String(om?.Year||"").slice(0,4));
     const omIdentity=om?.Response==="True"&&norm(om.Title)===norm(item.title)&&(imdb?om.imdbID===imdb:!!item.year&&!!omYear&&Math.abs(omYear-item.year)<=1);
     if(omIdentity){
      imdb=om.imdbID||imdb;
      if(!meta.img&&om.Poster&&om.Poster!=="N/A"&&/^https?:\/\//i.test(om.Poster))meta.img=om.Poster;
      if(om.imdbRating&&om.imdbRating!=="N/A")meta.ir=Number(om.imdbRating);
      if(om.imdbVotes&&om.imdbVotes!=="N/A")meta.iv=Number(String(om.imdbVotes).replace(/,/g,""));
      const rt=(om.Ratings||[]).find(x=>x.Source==="Rotten Tomatoes");if(rt?.Value)meta.rt=rt.Value;
      if(om.Metascore&&om.Metascore!=="N/A")meta.mc=Number(om.Metascore);
      if(!meta.dir&&om.Director&&om.Director!=="N/A")meta.dir=om.Director.split(",").map(x=>x.trim()).filter(Boolean);
      if(!meta.g&&om.Genre&&om.Genre!=="N/A")meta.g=om.Genre.split(",").map(x=>x.trim()).filter(Boolean);
     }
    }
   }catch{}
   if(imdb)meta.imdb=imdb;
   cache[key]={at:today,identity:{title:item.title,year:item.year,imdb:imdb||item.imdb||""},meta};
  }
  for(const n of item.targets)for(const[k,v]of Object.entries(meta)){const empty=n[k]==null||n[k]===""||(Array.isArray(n[k])&&!n[k].length);if(empty&&v!=null&&v!==""&&(!Array.isArray(v)||v.length))n[k]=v}
 }
 return out;
}


// Shared enrichment for every film already discovered by the festival scraper, not only
// manually announced nominees. Keys remain the source article titles; cache keys are stable
// across editions. A short negative-cache TTL lets newly indexed films be discovered later.
export async function enrichFilmRecords(records = [], fetchJSON, {
  tmdbKey = "", tmdbToken = "", omdbKey = "", cache = {}, today = new Date().toISOString(),
  maxLookups = 60,
} = {}) {
  if (typeof fetchJSON !== "function" || (!tmdbKey && !tmdbToken && !omdbKey)) return records;
  const out = records.map((r) => ({ ...r, meta: { ...(r.meta || {}) } }));
  let lookups = 0;
  for (const item of out) {
    const title = String(item.title || "").trim();
    if (!title) continue;
    const year = Number(item.year) || 0;
    const legacyKey = norm(item.key || title);
    const k = legacyKey + "|" + year;
    const imdbInput = String(meta.imdb || meta.im || "");
    // Never reuse a legacy title-only cache entry: it may belong to a different film with the same name.
    const cacheKey = imdbInput ? "imdb|" + imdbInput : (year ? legacyKey + "|" + year : "");
    const old = cacheKey ? cache[cacheKey] || (year && !imdbInput ? cache[legacyKey + "|" + year] : null) || {} : {};
    const sameIdentity = !!old.identity && norm(old.identity.title) === norm(title) &&
      Number(old.identity.year || 0) === year && (!imdbInput || old.identity.imdb === imdbInput);
    const meta = { ...(sameIdentity ? old.meta || {} : {}), ...(item.meta || {}) };
    const complete = !!(meta.img && (meta.dir?.length || meta.dir) && (meta.g?.length || meta.g) && (meta.imdb || meta.im));
    const age = Date.now() - Date.parse(old.at || 0);
    if (sameIdentity && old.at && age < (complete ? 30 : 0.25) * 864e5) {
      item.meta = { ...meta };
      continue;
    }
    // No release year and no external ID: do not guess from a title-only TMDb/OMDb search.
    if (!imdbInput && !year) { item.meta = { ...meta }; continue; }
    if (lookups >= maxLookups) { item.meta = { ...meta }; continue; }
    lookups++;
    let imdb = imdbInput;
    let tmdbId = meta.tmdbId || 0;
    const base = "https://api.themoviedb.org/3";
    const auth = tmdbKey ? "&api_key=" + encodeURIComponent(tmdbKey) : "";
    const headers = tmdbToken ? { Authorization: "Bearer " + tmdbToken } : {};
    try {
      if ((tmdbKey || tmdbToken) && imdb) {
        const found = await fetchJSON(base + "/find/" + encodeURIComponent(imdb) + "?external_source=imdb_id" + auth, headers);
        const hit = (found?.movie_results || []).find((x) => x.id && (!year || (x.release_date && Math.abs(Number(x.release_date.slice(0, 4)) - year) <= 1)));
        if (hit?.id) tmdbId = hit.id;
      }
      if ((tmdbKey || tmdbToken) && !tmdbId && year) {
        const sr = await fetchJSON(base + "/search/movie?query=" + encodeURIComponent(title) + "&year=" + year + auth, headers);
        const list = Array.isArray(sr?.results) ? sr.results : [];
        const exact = list.filter((x) => (norm(x.title) === norm(title) || norm(x.original_title) === norm(title)) &&
          x.release_date && Math.abs(Number(x.release_date.slice(0, 4)) - year) <= 1);
        if (exact.length === 1) tmdbId = exact[0].id;
      }
      if ((tmdbKey || tmdbToken) && tmdbId) {
        const d = await fetchJSON(base + "/movie/" + tmdbId + "?append_to_response=credits,external_ids" + auth, headers);
        const detailYear = Number(String(d?.release_date || "").slice(0, 4));
        const detailImdb = String(d?.imdb_id || d?.external_ids?.imdb_id || "");
        const identityOK = d?.id === tmdbId && (imdb ? detailImdb === imdb : !!year && !!detailYear && Math.abs(detailYear - year) <= 1) &&
          (norm(d.title) === norm(title) || norm(d.original_title) === norm(title));
        if (identityOK) {
          meta.tmdbId = d.id;
          imdb = detailImdb || imdb;
          if (!meta.img && d.poster_path) meta.img = "https://image.tmdb.org/t/p/w500" + d.poster_path;
          const crew = d.credits?.crew || [];
          const dirs = [...new Set(crew.filter((x) => x.job === "Director").map((x) => x.name).filter(Boolean))];
          const dops = [...new Set(crew.filter((x) => /director of photography|cinematography/i.test(x.job || "")).map((x) => x.name).filter(Boolean))];
          if (!meta.dir?.length && dirs.length) meta.dir = dirs;
          if (!meta.dop?.length && dops.length) meta.dop = dops;
          if (!meta.g?.length && d.genres?.length) meta.g = d.genres.map((x) => x.name).filter(Boolean);
        }
      }
    } catch {}
    try {
      if (omdbKey && (imdb || year)) {
        const q = imdb ? "i=" + encodeURIComponent(imdb) : "t=" + encodeURIComponent(title) + "&y=" + year;
        const om = await fetchJSON("https://www.omdbapi.com/?" + q + "&apikey=" + encodeURIComponent(omdbKey));
        const omYear = Number(String(om?.Year || "").slice(0, 4));
        const identityOK = om?.Response === "True" && norm(om.Title) === norm(title) &&
          (imdb ? om.imdbID === imdb : !!year && !!omYear && Math.abs(omYear - year) <= 1);
        if (identityOK) {
          imdb = om.imdbID || imdb;
          if (!meta.img && om.Poster && om.Poster !== "N/A" && /^https?:\/\//i.test(om.Poster)) meta.img = om.Poster;
          if (!meta.ir && om.imdbRating && om.imdbRating !== "N/A") meta.ir = Number(om.imdbRating);
          if (!meta.iv && om.imdbVotes && om.imdbVotes !== "N/A") meta.iv = Number(String(om.imdbVotes).replace(/,/g, ""));
          if (!meta.rt) meta.rt = (om.Ratings || []).find((x) => x.Source === "Rotten Tomatoes")?.Value || "";
          if (!meta.mc && om.Metascore && om.Metascore !== "N/A") meta.mc = Number(om.Metascore);
          if (!meta.dir?.length && om.Director && om.Director !== "N/A") meta.dir = om.Director.split(",").map((x) => x.trim()).filter(Boolean);
          if (!meta.g?.length && om.Genre && om.Genre !== "N/A") meta.g = om.Genre.split(",").map((x) => x.trim()).filter(Boolean);
        }
      }
    } catch {}
    if (imdb) meta.imdb = imdb;
    if (cacheKey) cache[cacheKey] = { at: today, identity: { title, year, imdb: imdb || imdbInput }, meta };
    item.meta = { ...meta };
      continue;
    }
    if (lookups >= maxLookups) { item.meta = { ...meta }; continue; }
    lookups++;
    let imdb = meta.imdb || meta.im || "";
    let tmdbId = meta.tmdbId || 0;
    const base = "https://api.themoviedb.org/3";
    const auth = tmdbKey ? "&api_key=" + encodeURIComponent(tmdbKey) : "";
    const headers = tmdbToken ? { Authorization: "Bearer " + tmdbToken } : {};
    try {
      if ((tmdbKey || tmdbToken) && imdb) {
        const found = await fetchJSON(base + "/find/" + encodeURIComponent(imdb) + "?external_source=imdb_id" + auth, headers);
        const hit = found?.movie_results?.find((x) => !year || !x.release_date || Math.abs(Number(x.release_date.slice(0, 4)) - year) <= 1);
        if (hit?.id) tmdbId = hit.id;
      }
      if ((tmdbKey || tmdbToken) && !tmdbId) {
        const sr = await fetchJSON(base + "/search/movie?query=" + encodeURIComponent(title) + (year ? "&year=" + year : "") + auth, headers);
        const list = Array.isArray(sr?.results) ? sr.results : [];
        const exact = list.filter((x) => norm(x.title) === norm(title) || norm(x.original_title) === norm(title));
        const hit = year
          ? exact.filter((x) => !x.release_date || Math.abs(Number(x.release_date.slice(0, 4)) - year) <= 1)
              .sort((a, b) => Math.abs(Number((a.release_date || "").slice(0, 4)) - year) - Math.abs(Number((b.release_date || "").slice(0, 4)) - year))[0]
          : exact.length === 1 ? exact[0] : null;
        if (hit?.id) tmdbId = hit.id;
      }
      if ((tmdbKey || tmdbToken) && tmdbId) {
        const d = await fetchJSON(base + "/movie/" + tmdbId + "?append_to_response=credits,external_ids" + auth, headers);
        if (d?.id) {
          meta.tmdbId = d.id;
          imdb = d.imdb_id || d.external_ids?.imdb_id || imdb;
          if (!meta.img && d.poster_path) meta.img = "https://image.tmdb.org/t/p/w500" + d.poster_path;
          const crew = d.credits?.crew || [];
          const dirs = [...new Set(crew.filter((x) => x.job === "Director").map((x) => x.name).filter(Boolean))];
          const dops = [...new Set(crew.filter((x) => /director of photography|cinematography/i.test(x.job || "")).map((x) => x.name).filter(Boolean))];
          if (!meta.dir?.length && dirs.length) meta.dir = dirs;
          if (!meta.dop?.length && dops.length) meta.dop = dops;
          if (!meta.g?.length && d.genres?.length) meta.g = d.genres.map((x) => x.name).filter(Boolean);
        }
      }
    } catch {}
    try {
      if (omdbKey) {
        const q = imdb ? "i=" + encodeURIComponent(imdb) : "t=" + encodeURIComponent(title) + (year ? "&y=" + year : "");
        const om = await fetchJSON("https://www.omdbapi.com/?" + q + "&apikey=" + encodeURIComponent(omdbKey));
        if (om?.Response === "True" && (!year || !om.Year || Math.abs(Number(String(om.Year).slice(0, 4)) - year) <= 1)) {
          imdb = om.imdbID || imdb;
          if (!meta.img && om.Poster && om.Poster !== "N/A" && /^https?:\/\//i.test(om.Poster)) meta.img = om.Poster;
          if (!meta.ir && om.imdbRating && om.imdbRating !== "N/A") meta.ir = Number(om.imdbRating);
          if (!meta.iv && om.imdbVotes && om.imdbVotes !== "N/A") meta.iv = Number(String(om.imdbVotes).replace(/,/g, ""));
          if (!meta.rt) meta.rt = (om.Ratings || []).find((x) => x.Source === "Rotten Tomatoes")?.Value || "";
          if (!meta.mc && om.Metascore && om.Metascore !== "N/A") meta.mc = Number(om.Metascore);
          if (!meta.dir?.length && om.Director && om.Director !== "N/A") meta.dir = om.Director.split(",").map((x) => x.trim()).filter(Boolean);
          if (!meta.g?.length && om.Genre && om.Genre !== "N/A") meta.g = om.Genre.split(",").map((x) => x.trim()).filter(Boolean);
        }
      }
    } catch {}
    if (imdb) meta.imdb = imdb;
    cache[k] = { at: today, meta };
    item.meta = { ...meta };
  }
  return out;
}
