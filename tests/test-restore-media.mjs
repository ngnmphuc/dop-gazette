import {previousCaptions} from "../scripts/lib/previous-captions.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {restore} from "../scripts/restore-media.mjs";
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gazette-restore-"));
const dir=path.join(temp,"data");
const write=(name,x)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(x));
try{
  fs.mkdirSync(path.join(dir,"feed"),{recursive:true});
  const vid={id:"v",u:"https://www.youtube.com/watch?v=abcdefghijk",m:"v"};
  const pod={id:"p",u:"https://example.org/p",au:"https://example.org/p.mp3",m:"a"};
  const fresh={id:"n",u:"https://www.youtube.com/watch?v=abcdefghijl",m:"v"};
  write("feed/latest.json",[vid,pod,fresh]);
  const old=x=>({u:x.u,hasTranscript:true,transcriptId:x.id,keyPoints:["preserve me"],summarySource:"transcript"});
  write("media-summaries.json",{items:{v:old(vid),p:old(pod)}});
  const text="An example transcript for the regression test. ".repeat(10);
  const r=await restore({dir,history:async()=>new Map(),captions:async urls=>{
    assert.equal(urls.length,2);
    return {ok:true,transcripts:new Map([["abcdefghijk",text],["abcdefghijl",text]])};
  },audio:async u=>{assert.equal(u,pod.au);return {ok:true,text}},gemini:async()=>({ok:false,reason:"quota_exhausted"})});
  assert.equal(r.restored,2);assert.equal(r.created,1);assert.equal(r.summarized,0);
  const fail=()=>assert.fail("duplicate provider call");
  const retry=await restore({dir,captions:fail,audio:fail,gemini:async()=>({ok:true,data:{tldr:"Test summary",keyPoints:["First technical point","Second technical point","Third technical point"]}})});
  assert.equal(retry.summarized,1);
  await restore({dir,captions:fail,audio:fail,gemini:fail});
  const git=(...args)=>execFileSync("git",args,{cwd:temp,encoding:"utf8"});
  git("init","-q","-b","main");git("config","user.email","test@example.org");git("config","user.name","Test");
  git("commit","--allow-empty","-qm","base");git("init","-q","--bare","remote");git("push","-q","remote","HEAD:data");
  fs.mkdirSync(path.join(temp,"scripts"));fs.copyFileSync("scripts/save-data-files.sh",path.join(temp,"scripts/save-data-files.sh"));
  execFileSync("bash",["scripts/save-data-files.sh","media-test","data/media-summaries.json","data/media-transcripts"],{cwd:temp,env:{...process.env,SAVE_REMOTE:"remote",RUNNER_TEMP:temp}});
  const read=f=>JSON.parse(git("--git-dir=remote","show","data:data/"+f+".json"));
  const items=read("media-summaries").items;
  assert.equal(items.v.keyPoints[0],"preserve me");
  for(const id of ["v","p","n"])assert.equal(read("media-transcripts/"+items[id].transcriptId).text,text);
  console.log("Transcript recovery, retry, idempotency and data branch round trip passed");
}finally{fs.rmSync(temp,{force:true,recursive:true})}

const saved=await previousCaptions(new Set(["abcdefghijk"]),{token:"test",fetchImpl:async url=>({
  ok:true,json:async()=>url.includes("/runs?")?{data:{items:[{defaultDatasetId:"test"}]}}:
  [{videoId:"abcdefghijl",text:"Wrong episode ".repeat(20)},{videoId:"abcdefghijk",text:"Correct episode ".repeat(20)}]
})});
assert.deepEqual([...saved.keys()],["abcdefghijk"]);
assert.match(saved.get("abcdefghijk"),/^Correct episode/);
import {vimeoCaptions} from "../scripts/lib/vimeo-captions.mjs";
const player=async url=>({ok:true,json:async()=>({video:{id:1234567},request:{text_tracks:[{lang:"en",url:"/texttrack/123"}]}}),text:async()=>"WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.100\nA hard light."});
assert.equal(await vimeoCaptions("1234567",player),"A hard light.");
assert.equal(await vimeoCaptions("1234568",player),"");

import { buildWatchlistMatcher, linkArchivePeople, mediaPriority, mediaExclusion, prioritizeWatchlistCandidates } from "../scripts/summarize-media-gemini.mjs";
const matcher=linkArchivePeople(buildWatchlistMatcher({names:[{name:"Ari Wegner"}]},{
  festivals:[{cats:[
    {a:"Best Cinematography",stage:"nominees",n:[{t:"The Power of the Dog"}]},
    {a:"Best Picture",stage:"nominees",n:[{t:"Other Movie"}]},
    {a:"Best Cinematography",stage:"shortlist",n:[{t:"Shortlisted Movie"}]}
  ]}]
}),{"ari-wegner":{w:[{u:"https://pod.example/episode"}]}});
const examples=[
  {t:"Other Movie",p:"2027-01-01"},
  {t:"Lighting breakdown"},
  {t:"The Power of the Dog"},
  {t:"Interview",u:"https://pod.example/episode"},
  {t:"Ari Wegner explains lighting The Power of the Dog",p:"2021-09-01"}
];
assert.deepEqual(prioritizeWatchlistCandidates(examples,matcher),[...examples].reverse());
assert.equal(mediaPriority({t:"Shortlisted Movie"},matcher),0);
assert.equal(mediaPriority({t:"Other Movie"},matcher),0);
const reject=mediaExclusion([{u:"https://www.youtube.com/watch?v=JeldQrJB4l4",lane:"rejected"}]);
assert.ok(reject({u:"https://youtu.be/JeldQrJB4l4",lane:"main_craft"}));
assert.ok(reject({t:'Dune: Part Three | "Zendaya & Rob" BTS | Now Playing'}));
console.log("Media ranking and rejected archive duplicates passed");

import {openTranscriptStore,transcriptIssue} from "../scripts/lib/transcript-store.mjs";
import {runMediaSummarization} from "../scripts/summarize-media-gemini.mjs";

const fixture=fs.mkdtempSync(path.join(os.tmpdir(),"media-index-"));
try {
  const file=name=>path.join(fixture,name+".json");
  const put=(name,value)=>fs.writeFileSync(file(name),JSON.stringify(value));
  const index=()=>JSON.parse(fs.readFileSync(file("media-summaries"))).items;
  const fail=()=>assert.fail("unexpected provider call");
  const quota=async()=>({ok:false,reason:"quota_exhausted"});
  const good="The camera follows the actor into the shadow of the archway. ".repeat(8);
  const intro="Short introduction. ".repeat(7)+"Opening.";
  assert.equal(intro.length,148);
  assert.equal(transcriptIssue(intro),"little_speech");
  assert.equal(transcriptIssue("[âm nhạc] ".repeat(70)),"little_speech");
  assert.equal(transcriptIssue(good,{du:"55:14"}),"sparse");
  assert.equal(transcriptIssue("[00:00] "+good.repeat(6)+" [01:01] "+good,{du:"20:00"}),"early_end");
  const v={id:"old",u:"https://youtu.be/abcdefghijk",m:"v"};
  fs.mkdirSync(path.join(fixture,"media-transcripts"));
  fs.mkdirSync(path.join(fixture,"feed"));
  put("media-transcripts/old",{...v,text:intro});
  await restore({dir:fixture,videoLimit:0,gemini:fail,dry:true});
  assert.ok(!fs.existsSync(file("media-summaries")));
  await restore({dir:fixture,videoLimit:0,gemini:fail});
  assert.equal(index().old.transcriptStatus,"needs_review");
  put("media-transcripts/old",{...v,text:intro,verification:{fullAudioChecked:true}});
  await restore({dir:fixture,videoLimit:0,gemini:fail});
  assert.equal(index().old.transcriptStatus,"ready");
  assert.equal(index().old.transcriptId,"old");
  assert.throws(()=>openTranscriptStore(fixture).get({...v,u:"https://example.org/wrong"}),/identity/);
  const vids=["abcdefghijl","abcdefghijm"].map((id,i)=>({id:"v"+i,u:"https://youtu.be/"+id,m:"v"}));
  put("feed/latest",vids);
  const opts={root:fixture,dataDir:fixture,env:{GITHUB_ACTIONS:"true"},descriptionsFn:async()=>new Map(),
    apifyEnabled:true,transcriptFetcher:fail,deepgramUrlFn:fail};
  const batch=async()=>({ok:true,transcripts:new Map([["abcdefghijl",good],["abcdefghijm",good]])});
  const first=await runMediaSummarization({...opts,apifyBatchFn:batch,geminiFn:async()=>{
    for(const {id} of vids)assert.equal(index()[id].transcriptId,id);
    return quota();
  }});
  assert.equal(first.videosDone,0);
  assert.ok(!index().v0.keyPoints);
  const retry=await runMediaSummarization({...opts,apifyBatchFn:fail,geminiFn:async()=>({ok:true,data:{
    tldr:"Test summary",keyPoints:["First lighting detail","Second lighting detail","Third lighting detail"]}})});
  assert.equal(retry.videosDone,2);
  assert.equal(index().v1.transcriptId,"v1");
  const pod={id:"pod",u:"https://example.org/podcast",m:"a",au:"https://example.org/audio.mp3"};
  put("feed/latest",[pod]);
  await runMediaSummarization({...opts,deepgramEnabled:true,deepgramUrlFn:async()=>({ok:true,text:good}),geminiFn:quota});
  assert.equal(index().pod.transcriptId,"pod");
  await runMediaSummarization({...opts,deepgramEnabled:true,geminiFn:quota});
  const rss={id:"rss",u:"https://example.org/rss",m:"a",transcriptUrl:"https://example.org/captions"};
  put("feed/latest",[rss]);
  await runMediaSummarization({...opts,env:{MEDIA_TRANSCRIPTS_ONLY:"true"},podTranscriptFetcher:async()=>good,geminiFn:fail});
  assert.equal(index().rss.transcriptId,"rss");
  assert.ok(!index().rss.keyPoints);
  put("feed/latest",[{...rss,id:"bad",u:"https://example.org/bad"}]);
  await runMediaSummarization({...opts,podTranscriptFetcher:async()=>intro,geminiFn:fail});
  assert.ok(!index().bad&&!fs.existsSync(file("media-transcripts/bad")));
  console.log("Orphans, short speech review, batch quota, RSS, Deepgram and transcript-only mode passed");
} finally {fs.rmSync(fixture,{recursive:true,force:true})}

// Exercise the same render and toggle handlers as the static site, without loading the app shell.
import vm from "node:vm";
const mediaJs=fs.readFileSync("js/media.js","utf8");
const ui={esc:String, document:{addEventListener:(name,handler)=>{if(name==="toggle")ui.toggle=handler}},
  getJSON:async name=>{
    assert.equal(name,"media-transcripts/test.json");
    return {text:"Transcript with no summary"};
  }};
vm.runInNewContext(mediaJs.slice(mediaJs.indexOf("var MSUM="),mediaJs.indexOf("/* ---------- from the archive")),ui);
ui.MSUM.loaded=true;
ui.MSUM.byUrl.example={hasTranscript:true,transcriptId:"test"};
const html=ui.mediaSummaryHTML({u:"example"});
assert.match(html,/data-mtrans-id="test"/);
assert.doesNotMatch(html,/Key Takeaways/);
const body={};
ui.toggle({target:{open:true,getAttribute:()=>"test",querySelector:()=>body}});
await new Promise(resolve=>setImmediate(resolve));
assert.match(body.innerHTML,/Transcript with no summary/);
ui.MSUM.byUrl.example.transcriptStatus="needs_review";
assert.equal(ui.mediaSummaryHTML({u:"example"}),"");
console.log("Transcript-only card, deferred load and review state passed");
