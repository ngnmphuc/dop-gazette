#!/usr/bin/env node
// [gather] Build one canonical film metadata index shared by Trending Films, Festivals & Awards,
// Releases and Home Video. This consolidates data already gathered by the existing pipelines;
// it does not perform duplicate API lookups. [gather]
import fs from "node:fs";
import { stripSceneQualifiers } from "./enrich-camera-lens.mjs";
const read=(p,d)=>{try{return JSON.parse(fs.readFileSync(p,"utf8"))}catch{return d}};
const fest=read("data/festivals.json",{filmInfo:{},festivals:[],announced:[]});
const releases=read("data/releases.json",{});
const home=read("data/home-video.json",{films:[],cache:{}});
const cameraLens=read("data/camera-lens.json",{items:{}});
const curatedCameraLens=read("data/camera-lens-curated.json",{items:{}});
const records=[],byImdb=new Map(),byQid=new Map(),byPage=new Map(),byTitleYear=new Map();
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const put=(map,key,value)=>{if(key&&!map.has(key))map.set(key,value)};
function add(raw={}){
 const r={...raw},title=String(r.t||r.title||r.film||"").trim(),year=Number(r.y||r.year||r.filmYear||0)||0;
 const imdb=String(r.im||r.imdb||"").trim(),qid=String(r.qid||"").trim(),page=String(r.page||r.wp||"").replace(/_/g," ").trim();
 const titleYear=norm(title)+"|"+year;
 let x=(imdb&&byImdb.get(imdb))||(qid&&byQid.get(qid))||(page&&byPage.get(norm(page)))||null;
 if(!x&&title&&year){const candidate=byTitleYear.get(titleYear);if(candidate&&(!imdb||!candidate.im||candidate.im===imdb)&&(!qid||!candidate.qid||candidate.qid===qid))x=candidate}
 if(!x){x={t:title,y:year||null,dir:[],dop:[],g:[],kit:[],kitW:[],rels:[]};records.push(x)}
 const arrays=["dir","dop","g","kit","kitW","rels","camera","lens"];
 for(const k of arrays){const vals=Array.isArray(r[k])?r[k]:[];if(!Array.isArray(x[k]))x[k]=[];for(const v of vals){const id=typeof v==="object"?JSON.stringify(v):norm(v);if(v&&!x[k].some(z=>(typeof z==="object"?JSON.stringify(z):norm(z))===id))x[k].push(v)}}
 for(const[k,v]of Object.entries(r)){if(arrays.includes(k)||v==null||v===""||(Array.isArray(v)&&!v.length))continue;if(x[k]==null||x[k]===""||(Array.isArray(x[k])&&!x[k].length))x[k]=v}
 if(title&&!x.t)x.t=title;if(year&&!x.y)x.y=year;if(imdb)x.im=imdb;if(qid)x.qid=qid;if(page)x.page=page;
 put(byImdb,imdb,x);put(byQid,qid,x);put(byPage,norm(page),x);if(title&&year){if(!byTitleYear.has(titleYear))byTitleYear.set(titleYear,x);else if(byTitleYear.get(titleYear)!==x)byTitleYear.set(titleYear,false)}
 return x;
}
for(const[k,v]of Object.entries(fest.filmInfo||{}))add({...v,t:v.title||k,wp:v.page||k});
for(const e of fest.festivals||[]){for(const f of e.films||[])add({...f,y:f.year||e.year});for(const c of e.cats||[])for(const n of c.n||[])add({...n,y:n.year||e.year})}
for(const a of fest.announced||[])for(const c of a.categories||[])for(const n of c.nominees||[])add({...n,t:n.film||n.title,y:n.year||a.filmYear});
for(const x of [...(releases.thr||[]),...(releases.vod||[]),...(releases.disc||[])])add(x);
for(const f of home.films||[])add({...f,dop:(f.dop||[]).map(x=>typeof x==="string"?x:x&&x.n).filter(Boolean),im:f.imdb,ir:f.sig?.imdbRating,iv:f.sig?.imdbVotes,rt:f.sig?.rt,mc:f.sig?.mc,gro:f.sig?.gro});
for(const[k,v]of Object.entries(home.cache||{})){const m=/^(.*)\|(\d{4})$/.exec(k);if(m)add({...v,t:m[1],y:+m[2],im:v.imdb,ir:v.imdbRating,iv:v.imdbVotes,gro:v.boxOffice})}
// Attach source-tracked technical specifications by IMDb identity only; never match by title alone.
const cameraLensItems={...(cameraLens.items||{})};
for(const [imdb,curated] of Object.entries(curatedCameraLens.items||{})){
 const previous=cameraLensItems[imdb]||{};
 const merge=(a,b)=>[...new Map([...(a||[]),...(b||[])].filter(Boolean).map(v=>[norm(v),v])).values()];
 cameraLensItems[imdb]={...previous,...curated,
  camera:merge(previous.camera,curated.camera),lens:merge(previous.lens,curated.lens),
  sources:[...new Map([...(previous.sources||[]),...(curated.sources||[])].filter(x=>x?.url).map(x=>[x.url,x])).values()],
  source:curated.source||previous.source};
}
for(const [imdb,entry] of Object.entries(cameraLensItems)){
 const x=byImdb.get(imdb);if(!x||entry?.status!=="found")continue;
 for(const k of ["camera","lens"]){const vals=Array.isArray(entry[k])?entry[k]:[];if(!Array.isArray(x[k]))x[k]=[];for(const v of vals)if(v&&!x[k].some(z=>norm(z)===norm(v)))x[k].push(v)}
 x.kitSource=entry.source||(entry.sources||[]).map(v=>v.name).filter(Boolean).join("; ")||"IMDb Technical Specifications (community-contributed)";
 x.kitSources=Array.isArray(entry.sources)?entry.sources:[];
 x.kitUrls=Array.isArray(entry.urls)?entry.urls:(entry.sources||[]).map(v=>v.url).filter(Boolean);
 if(!x.kitUrls.length&&entry.url)x.kitUrls=[entry.url];
 x.kitUrl=x.kitUrls[0]||entry.url||null;x.kitCheckedAt=entry.checkedAt;
}
// Remove IMDb scope notes from the canonical film facts, including already-cached records.
for(const film of records){
 for(const k of ["camera","lens"]){
  const seen=new Set();
  film[k]=(Array.isArray(film[k])?film[k]:[]).map(stripSceneQualifiers).filter(v=>{
   const key=norm(v);if(!key||seen.has(key))return false;seen.add(key);return true;
  });
 }
}
const out={v:1,updatedAt:new Date().toISOString(),sources:{festivals:fest.updatedAt||null,releases:releases.updatedAt||null,homeVideo:home.updatedAt||null},total:records.length,films:records};
fs.mkdirSync("data",{recursive:true});fs.writeFileSync("data/film-metadata.json",JSON.stringify(out));
console.log("Shared film metadata: "+records.length+" unique records");
