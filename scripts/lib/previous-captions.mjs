import {getApifyActor,getApifyToken,extractApifyVideoId,extractApifyTranscriptText} from "./apify.mjs";

// Read only successful runs of the configured caption actor, matching by exact video ID.
export async function previousCaptions(ids,{token=getApifyToken(),fetchImpl=fetch}={}){
  const found=new Map();
  if(!token||!ids.size)return found;
  async function get(route){
    const r=await fetchImpl("https://api.apify.com/v2/"+route,{
      headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(20000),redirect:"error"});
    if(!r.ok)throw new Error("HTTP "+r.status);
    return r.json();
  }
  try{
    const runs=await get("acts/"+encodeURIComponent(getApifyActor())+"/runs?desc=true&status=SUCCEEDED&limit=30");
    for(const run of runs.data.items){
      if(found.size===ids.size)break;
      if(!/^[a-zA-Z0-9_-]+$/.test(run.defaultDatasetId||""))continue;
      const rows=await get("datasets/"+run.defaultDatasetId+"/items?clean=true&limit=100");
      for(const row of rows){
        const id=extractApifyVideoId(row.videoId||row.video_id||row.url||row.videoUrl||row.sourceUrl||row.inputUrl||row.id);
        if(!ids.has(id)||found.has(id))continue;
        const text=extractApifyTranscriptText(row);
        if(text?.trim().length>=120)found.set(id,text);
      }
    }
  }catch(e){console.warn("Previous caption lookup incomplete",e.name)}
  console.log("Previously saved captions recovered:",found.size);
  return found;
}
