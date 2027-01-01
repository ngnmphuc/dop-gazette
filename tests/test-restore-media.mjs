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
