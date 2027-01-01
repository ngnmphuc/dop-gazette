// Use only public player caption tracks; never treat a player error page as dialogue.
export async function vimeoCaptions(id,fetchImpl=fetch){
  if(!/^\d{6,12}$/.test(id))return "";
  const origin="https://player.vimeo.com";
  const get=url=>fetchImpl(url,{signal:AbortSignal.timeout(12000),redirect:"error"});
  try{
    const r=await get(origin+"/video/"+id+"/config");
    if(!r.ok)return "";
    const cfg=await r.json();
    if(String(cfg.video?.id)!==id)return "";
    const tracks=cfg.request?.text_tracks||[];
    const track=tracks.find(t=>/^en\b/i.test(t.lang))||tracks[0];
    if(!track?.url)return "";
    const url=new URL(track.url,origin);
    if(url.protocol!=="https:"||!/(^|\.)(vimeo\.com|vimeocdn\.com)$/.test(url.hostname))return "";
    const res=await get(url);
    if(!res.ok)return "";
    const raw=(await res.text()).trim();
    if(!raw.startsWith("WEBVTT"))return "";
    return raw.split(/\r?\n\s*\r?\n/).flatMap(block=>{
      const lines=block.split(/\r?\n/);
      const i=lines.findIndex(l=>/\d+:\d+\.\d+ --> /.test(l));
      return i<0?[]:lines.slice(i+1);
    }).join(" ").replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").replace(/\s+/g," ").trim();
  }catch{return ""}
}
