import {vimeoCaptions} from "./lib/vimeo-captions.mjs";
import {extractVimeoId} from "./lib/media-resolve.mjs";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { extractYouTubeId, safeFileId, summarizeText, MIN_TRANSCRIPT_CHARS, buildWatchlistMatcher, linkArchivePeople, mediaPriority, mediaExclusion } from "./summarize-media-gemini.mjs";
import { fetchYouTubeTranscriptsViaApify } from "./lib/apify.mjs";
import { transcribeUrlWithDeepgram } from "./lib/deepgram.mjs";
import { callGeminiJSON } from "./lib/gemini.mjs";
import {previousCaptions} from "./lib/previous-captions.mjs";
import { dopWordsArchivePath, loadAiCache, cacheSet, cacheHas, saveAiCache } from "./lib/ai-cache.mjs";

export async function restore({ dir="data", videoLimit=8, podcastLimit=4,
  captions=fetchYouTubeTranscriptsViaApify, audio=transcribeUrlWithDeepgram,
  gemini=callGeminiJSON, dry=false, history=previousCaptions }={}) {
  const file=name=>path.join(dir,name);
  const read=(name,fallback)=>fs.existsSync(file(name))?JSON.parse(fs.readFileSync(file(name),"utf8")):fallback;
  const write=(name,obj)=>{if(!dry)fs.writeFileSync(file(name),JSON.stringify(obj,null,2)+"\n")};
  const store=read("media-summaries.json",{v:1,items:{}});
  const cache=loadAiCache(file("ai-cache-media.json"));
  const latest=[...read("feed/latest.json",[]),...read("film/latest.json",[])];
  const people=read(path.relative(dir,dopWordsArchivePath(dir)),{}).people||{};
  const matcher=linkArchivePeople(buildWatchlistMatcher(read("watchlist.json",null),read("festivals.json",{})),people);
  const words=Object.values(people).flatMap(p=>p.w||[]);
  const archive=fs.existsSync(file("feed/days"))?fs.readdirSync(file("feed/days")).filter(n=>n.endsWith(".json")).flatMap(n=>read("feed/days/"+n,[])):[];
  const sources=new Map();
  for(const x of [...latest,...words,...archive])if(x?.u&&(!sources.has(x.u)||x.au))sources.set(x.u,x);
  const valid=t=>typeof t==="string"&&t.trim().length>=MIN_TRANSCRIPT_CHARS;
  const queue=[],seen=new Set(),ids=new Set();
  function add(x,id,old) {
    const yt=extractYouTubeId(x.vidUrl||x.u);
    const vm=extractVimeoId(x.vidUrl||x.u)?.id;
    const key=yt||(vm?"vimeo:"+vm:x.u);
    if(seen.has(key)||ids.has(id))return;
    seen.add(key);ids.add(id);
    const tid=safeFileId(id), name="media-transcripts/"+tid+".json";
    let tr;
    try { tr=read(name,null) } catch(e) { if(!(e instanceof SyntaxError))throw e }
    if(tr&&(tr.id!==id||tr.u!==x.u))throw Error("Transcript identity mismatch: "+tid);
    const text=valid(tr?.text)?tr.text:"";
    const done=old?.keyPoints?.length&&!["description","show_notes"].includes(old.summarySource);
    if(done&&text&&old.hasTranscript&&old.transcriptId===tid)return;
    queue.push({x,id,old,yt,vm,tid,name,text,done});
  }
  const excluded=mediaExclusion(latest);
  for(const [id,old] of Object.entries(store.items)){
    const x=sources.get(old.u)||{u:old.u};
    if(old.hasTranscript||(!excluded(x)&&(extractYouTubeId(x.u)||extractVimeoId(x.u))))add(x,id,old);
  }
  const eligible=[...latest,...words].filter(x=>x?.u&&!excluded(x)&&
    (!x.m||x.m==="v")&&x.k!=="Podcast"&&!x.au&&(extractYouTubeId(x.vidUrl||x.u)||extractVimeoId(x.vidUrl||x.u)));
  for(const x of eligible)add(x,x.id||safeFileId(x.u));
  for(const q of queue)q.score=mediaPriority(q.x,matcher);
  queue.sort((a,b)=>b.score-a.score||(Date.parse(b.x.p)||0)-(Date.parse(a.x.p)||0));
  const missing=queue.filter(q=>!q.text);
  const videos=missing.filter(q=>q.yt&&!cacheHas(cache,"apify:"+q.yt,q.yt,{ttlDays:3650}));
  const podcasts=missing.filter(q=>!q.yt&&!q.vm&&q.old?.hasTranscript&&q.x.au);
  const report={pendingVideos:missing.filter(q=>q.yt||q.vm).length,pendingPodcasts:missing.filter(q=>!q.yt&&!q.vm).length,restored:0,created:0,summarized:0};
  const at=new Date().toISOString();
  if(!dry)fs.mkdirSync(file("media-transcripts"),{recursive:true});
  function attach(q,text,source){
    if(!valid(text))return;
    write(q.name,{id:q.id,u:q.x.u,t:q.x.t||"",s:q.x.s||"",source,text,at});
    q.text=text;
    if(q.old?.hasTranscript)report.restored++;else report.created++;
  }
  // Never send an existing transcript to the transcription providers again.
  const lost=missing.filter(q=>q.yt&&q.old&&!cacheHas(cache,"history:"+q.yt,q.yt,{ttlDays:7}));
  if(lost.length&&videoLimit>0){
    const saved=await history(new Set(lost.map(q=>q.yt)));
    for(const q of lost){
      cacheSet(cache,"history:"+q.yt,{found:saved.has(q.yt)},q.yt);
      if(saved.has(q.yt)){
        attach(q,saved.get(q.yt),"apify-youtube-transcripts");
        delete cache.entries["apify:"+q.yt];
      }else if(q.old.hasTranscript&&!videos.includes(q)&&!cache.entries["recovery:"+q.yt]){
        // A previous successful extraction contradicts the negative cache. Retry only once.
        videos.push(q);
      }
    }
  }
  const vimeo=missing.filter(q=>q.vm&&!cacheHas(cache,"vimeo:"+q.vm,q.vm,{ttlDays:7}));
  let vimeoCount=0;
  const slots=new Set([...videos,...vimeo].filter(q=>!q.text)
    .sort((a,b)=>Number(!!b.old?.hasTranscript)-Number(!!a.old?.hasTranscript)||b.score-a.score||
      (Date.parse(b.x.p)||0)-(Date.parse(a.x.p)||0)).slice(0,videoLimit));
  for(const q of vimeo.filter(q=>slots.has(q))){
    const text=await vimeoCaptions(q.vm);
    if(valid(text)){attach(q,text,"vimeo-captions");vimeoCount++}
    else cacheSet(cache,"vimeo:"+q.vm,{ok:false,reason:"track_unavailable"},q.vm);
  }
  const batch=videos.filter(q=>!q.text).sort((a,b)=>Number(!!b.old?.hasTranscript)-Number(!!a.old?.hasTranscript)).slice(0,videoLimit-vimeoCount);
  if(batch.length){
    const r=await captions(batch.map(q=>"https://www.youtube.com/watch?v="+q.yt));
    if(!r.ok)report.captionsError=r.reason;
    else for(const q of batch){
      if(r.transcripts.has(q.yt))attach(q,r.transcripts.get(q.yt),"apify-youtube-transcripts");
      else if(r.noCaptions.has(q.yt)){
        cacheSet(cache,"apify:"+q.yt,{ok:false,reason:"no_captions"},q.yt);
        if(q.old)cacheSet(cache,"recovery:"+q.yt,{ok:false},q.yt);
      }
    }
  }
  for(const q of podcasts.slice(0,podcastLimit)){
    const r=await audio(q.x.au);
    if(r.ok)attach(q,r.text,"deepgram-nova-3");
    else {report.audioError=r.reason;if(r.stopRun)break}
  }
  let attempts=0;
  for(const q of queue){
    if(!q.text)continue;
    if(q.done){Object.assign(q.old,{hasTranscript:true,transcriptId:q.tid});continue}
    if(attempts>=videoLimit)continue;
    attempts++;
    const r=await summarizeText(q.yt||q.vm?"Video":"Podcast episode",q.x,q.text,gemini);
    if(!r.ok||r.summary.keyPoints.length<3){
      report.summaryError=r.reason||"insufficient_points";
      if(["quota_exhausted","rate_limited","missing_key"].includes(r.reason))attempts=videoLimit;
      continue;
    }
    store.items[q.id]={...q.old,...r.summary,hasTranscript:true,transcriptId:q.tid,u:q.x.u,at};
    report.summarized++;
  }
  report.unrecovered=queue.filter(q=>q.old?.hasTranscript&&!q.text).map(q=>q.id);
  if(!dry){
    if(report.restored||report.created||report.summarized||queue.some(q=>q.done&&q.text)){
      store.updatedAt=at;write("media-summaries.json",store);
    }
    saveAiCache(file("ai-cache-media.json"),cache,{maxEntries:6000,ttlDays:180});
  }
  console.log("[restore-media]",JSON.stringify(report));
  return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  await restore({videoLimit:Math.min(25,Number(process.env.MEDIA_VIDEO_LIMIT||8)),podcastLimit:Math.min(14,Number(process.env.MEDIA_TRANSCRIBE_LIMIT||4)),dry:process.env.MEDIA_DRY_RUN==="true"});
}
