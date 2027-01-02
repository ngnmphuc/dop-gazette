#!/usr/bin/env node
// [gather] Build one canonical film metadata index shared by Trending Films, Festivals & Awards,
// Releases and Home Video. This consolidates data already gathered by the existing pipelines;
// it does not perform duplicate API lookups. [gather]
import { buildAnnouncedEditions, syncAnnouncements } from "./lib/festival-nominations.mjs";
import fs from "node:fs";
import { releaseDirectors } from "../js/people.js";
import { stripSceneQualifiers, cinematecaMovieUrl, imdbTechnicalUrl, normalizedFilmIdentity, isSeriesRecord, releaseYearOf } from "./enrich-camera-lens.mjs";
const read=(p,d)=>{try{return JSON.parse(fs.readFileSync(p,"utf8"))}catch{return d}};
const fest=read("data/festivals.json",{filmInfo:{},festivals:[],announced:[]});
if (fest.announced?.length && syncAnnouncements(fest,buildAnnouncedEditions(
 read("config/festival-nominations.json",{}).announcements||[],read("config/festivals.json",{})))) {
 fs.writeFileSync("data/festivals.json",JSON.stringify(fest,null,1)+"\n");
}
const releases=read("data/releases.json",{});
const home=read("data/home-video.json",{films:[],cache:{}});
const cameraLens=read("data/camera-lens.json",{items:{}});
const records=[],byImdb=new Map(),byQid=new Map(),byPage=new Map(),byTmdb=new Map(),byTitleYear=new Map();
let unidentified=0;const pendingIdentity=[];let flushingIdentity=false;
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const put=(map,key,value)=>{if(key&&!map.has(key))map.set(key,value)};
const putUnique=(map,key,value)=>{if(!key)return;if(!map.has(key))map.set(key,value);else if(map.get(key)!==value)map.set(key,false)};
const identityConflict=(a,b)=>["im","qid","tmdbId"].some(k=>a?.[k]&&b?.[k]&&String(a[k])!==String(b[k]));
function add(raw={}){
 const r={...raw},title=String(r.t||r.title||r.film||"").trim(),year=normalizedFilmIdentity({t:title,y:r.y||r.year||r.filmYear}).year||0;
 const imdb=String(r.im||r.imdb||"").trim(),qid=String(r.qid||"").trim(),tmdbId=String(r.tmdbId||r.tmdb_id||"").trim(),page=String(r.page||r.wp||"").replace(/_/g," ").trim();
 const titleYear=norm(title)+"|"+year;
 // Defer rows without IMDb/TMDB/Wikidata IDs until every identified record is indexed. Otherwise a no-ID
 // occurrence processed first could be attached to an identified film before a same-title remake is seen.
 if(!flushingIdentity&&!imdb&&!qid&&!tmdbId&&!(page&&byPage.get(norm(page)))){pendingIdentity.push(r);return null}
 // Merge only on stable identities. Title + year is a discovery hint, not proof that two records are the same film.
 const stable=(imdb&&byImdb.get(imdb))||(qid&&byQid.get(qid))||(tmdbId&&byTmdb.get(tmdbId))||null;
 let x=stable||(page&&byPage.get(norm(page)))||null;
 if(x&&!stable&&identityConflict(x,{im:imdb,qid,tmdbId}))x=null;
 // A verified external ID always wins. When one side is missing an ID, an exact title + actual release-year
 // match may join it to the sole existing record. Two different IMDb/QID/TMDB IDs are never merged.
 if(!x&&title&&year){const candidate=byTitleYear.get(titleYear);if(candidate&&candidate!==false&&!identityConflict(candidate,{im:imdb,qid,tmdbId}))x=candidate}
 // A nominee named by title only, that matches no identified film, says nothing about a film: it stays in the award's own
 // list. (Each such row used to become an empty record: "The Odyssey" had eight, so its title looked ambiguous.)
 if(!x&&flushingIdentity&&!imdb&&!qid&&!tmdbId&&!page&&!year&&!["dir","dop","g","camera","lens","rels"].some(k=>Array.isArray(r[k])&&r[k].length)&&!r.img&&!r.rel){unidentified++;return null}
 if(!x){x={t:title,y:year||null,dir:[],dop:[],g:[],kit:[],kitW:[],rels:[],titles:[],streaming:[]};records.push(x)}
 const arrays=["dir","dop","g","kit","kitW","rels","camera","lens","negative","aspectRatio","titles","streaming"];
 for(const k of arrays){const vals=Array.isArray(r[k])?r[k]:[];if(!Array.isArray(x[k]))x[k]=[];for(const v of vals){const id=typeof v==="object"?JSON.stringify(v):norm(v);if(v&&!x[k].some(z=>(typeof z==="object"?JSON.stringify(z):norm(z))===id))x[k].push(v)}}
 for(const v of [title,r.title,r.originalTitle,r.original_title,r.ot,page,...(Array.isArray(r.titles)?r.titles:[]),...(Array.isArray(r.aliases)?r.aliases:[])]){const a=String(v||"").trim();if(a&&!x.titles.some(z=>norm(z)===norm(a)))x.titles.push(a)}
 for(const[k,v]of Object.entries(r)){if(arrays.includes(k)||v==null||v===""||(Array.isArray(v)&&!v.length))continue;if(x[k]==null||x[k]===""||(Array.isArray(x[k])&&!x[k].length))x[k]=v}
 if(title&&!x.t)x.t=title;if(year&&!x.y)x.y=year;if(imdb)x.im=imdb;if(qid)x.qid=qid;if(page)x.page=page;
 put(byImdb,imdb,x);put(byQid,qid,x);put(byTmdb,tmdbId,x);put(byPage,norm(page),x);if(title&&year)putUnique(byTitleYear,titleYear,x)
 return x;
}
for(const[k,v]of Object.entries(fest.filmInfo||{}))add({...v,t:v.title||k,wp:v.page||k});
// Festival ceremony years are not film release years. Only use an explicit film-level year.
for(const e of fest.festivals||[]){for(const f of e.films||[])add(f);for(const c of e.cats||[])for(const n of c.n||[])add(n)}
for(const a of fest.announced||[])for(const c of a.cats||a.categories||[])for(const n of c.n||c.nominees||[]){
 const {who,w,winner,cinematographer,...film}=n;
 if(!film.t&&!film.film&&!film.title)continue;
 if(!film.imdb&&!film.im&&!film.tmdbId&&!film.qid&&!film.wp&&!film.year&&!film.y&&!a.filmYear)continue;
 add({...film,t:film.t||film.film||film.title,y:film.y||film.year||a.filmYear});
}
for(const x of [...(releases.thr||[]),...(releases.vod||[]),...(releases.disc||[])])add(x);
for(const f of home.films||[])add({...f,dop:(f.dop||[]).map(x=>typeof x==="string"?x:x&&x.n).filter(Boolean),im:f.imdb,ir:f.sig?.imdbRating,iv:f.sig?.imdbVotes,rt:f.sig?.rt,mc:f.sig?.mc,gro:f.sig?.gro,streaming:(f.jw&&(f.jw.links||f.jw.providers))||[],rels:f.rel?[{d:f.rel,c:f.relCountry||""}]:[]});
for(const[k,v]of Object.entries(home.cache||{})){const m=/^(.*)\|(\d{4})$/.exec(k);if(m)add({...v,t:m[1],y:+m[2],im:v.imdb||v.identity?.imdb,qid:v.qid||v.identity?.qid,tmdbId:v.tmdbId||v.identity?.tmdbId,ir:v.imdbRating,iv:v.imdbVotes,gro:v.boxOffice,streaming:(v.jw&&(v.jw.links||v.jw.providers))||[],rels:v.rel?[{d:v.rel,c:v.relCountry||""}]:[]})}
flushingIdentity=true;for(const raw of pendingIdentity)add(raw);
// The official trailer (data/trailers.json, scripts/trailers.mjs): it takes the place of one Wikidata has
const TRAILERS=read("data/trailers.json",{films:{}}).films||{};
for(const x of records){const t=TRAILERS[x.im||norm(x.t)+"|"+(x.y||0)];if(t&&t.k)x.yt=t.k}
// Blu-ray date of a new film (24 Dec 2026): the first disc in the physical-release calendars, for the film of that IMDb
// id, else of that title and year. A new disc of an old film (more than two years after it) is a reissue, not its
// Blu-ray date. The calendars only look a few months back, so a date once found is kept.
{
 const discs=[...(releases.disc||[]),...(releases.drrDisc||[]),...(home.films||[]).filter(f=>f.disc&&f.disc.date).map(f=>({t:f.t,y:f.y,imdb:f.imdb,...f.disc}))];
 // A 4K-only row is often a later edition of a film already out on Blu-ray, so it does not set the date
 const isBlu=x=>(x.fmt||[]).some(v=>/blu/i.test(v));
 for(const d of discs){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date||"")||!isBlu(d))continue;
  const im=String(d.im||d.imdb||""),y=Number(d.y)||0,ty=byTitleYear.get(norm(d.t)+"|"+y);
  const x=im?byImdb.get(im):y&&ty?ty:null;
  if(!x||(x.im&&im&&x.im!==im))continue;
  const fy=Number(x.y)||y;if(!fy||+d.date.slice(0,4)-fy>2)continue;
  if(/^\d{4}-\d{2}-\d{2}$/.test(x.th||"")&&Date.parse(d.date)-Date.parse(x.th)>400*864e5)continue;
  if(!x.bd||d.date<x.bd.d)x.bd={d:d.date,fmt:(d.fmt||[]).slice(0,3),u:d.u||""};
 }
 for(const p of read("data/film-metadata.json",{films:[]}).films||[]){if(!p.bd||!p.bd.d)continue;const x=(p.im&&byImdb.get(p.im))||(p.qid&&byQid.get(p.qid));if(x&&!x.bd)x.bd=p.bd}
}
// Cinemateca Technical records are the source for camera, lens, negative and aspect-ratio data.
 // Attach by IMDb identity only; never merge gear by title alone.
const cameraLensItems=cameraLens.items||{};
 // Build a title identity index for the safe no-year case: a title-only Cinemateca URL
 // may be imported only when that normalized title resolves to exactly one IMDb record.
const filmsByTitle=new Map();
for(const film of records){
 const id=String(film.im||"");if(!/^tt\d+$/.test(id))continue;
 const identity=normalizedFilmIdentity({t:film.t,y:film.y}),key=norm(identity.title);
 if(!key)continue;
 if(!filmsByTitle.has(key))filmsByTitle.set(key,[]);
 const list=filmsByTitle.get(key);
 if(!list.some(v=>v.im===id))list.push({im:id,year:identity.year});
}
for(const [imdb,entry] of Object.entries(cameraLensItems)){
 const x=byImdb.get(imdb);if(!x||entry?.status!=="found")continue;
 const isImdbDirect=entry.source==="IMDb"&&entry.url===imdbTechnicalUrl(imdb);
 if(!isImdbDirect){
  // Legacy Cinemateca film pages never describe a series; a same-title film's equipment is refused.
  if(isSeriesRecord(x)||isSeriesRecord(entry))continue;
  // Normalize both source titles, including Wikipedia-style film / TV-series suffixes.
  // A year can be explicit or embedded in the title; otherwise require a unique IMDb title.
  const filmIdentity=normalizedFilmIdentity({t:x.t,y:x.y});
  const entryIdentity=normalizedFilmIdentity({t:entry.title,y:entry.year});
  const expectedTitle=norm(filmIdentity.title),entryTitle=norm(entryIdentity.title);
  const expectedYear=filmIdentity.year,entryYear=entryIdentity.year;
  // The film's year may only be known from its first dated release: a record read under that year is accepted, and one
  // read before any year was known keeps serving until the next request confirms or refuses it.
  const datedYear=expectedYear||releaseYearOf(x);
  if(!expectedTitle||entryTitle!==expectedTitle||(entryYear!==expectedYear&&entryYear!==datedYear))continue;
  const siblings=filmsByTitle.get(expectedTitle)||[];
  const sameIdentity=expectedYear?siblings.filter(v=>v.year===expectedYear):siblings;
  if(sameIdentity.length!==1||sameIdentity[0].im!==imdb)continue;
  if(entry.url!==cinematecaMovieUrl({t:x.t,y:expectedYear||null})&&entry.url!==cinematecaMovieUrl({t:x.t,y:datedYear||null}))continue;
 }
 for(const k of ["camera","lens","negative","aspectRatio"]){const vals=Array.isArray(entry[k])?entry[k]:[];if(!Array.isArray(x[k]))x[k]=[];for(const v of vals)if(v&&!x[k].some(z=>norm(z)===norm(v)))x[k].push(v)}
 if(Array.isArray(entry.notes)&&entry.notes.length)x.gearNotes=entry.notes;
 if(Array.isArray(entry.recordingFormat)&&entry.recordingFormat.length)x.recordingFormat=entry.recordingFormat;
 if(entry.fields)x.gearFields=entry.fields; // source, address and date of each field
 x.kitSource=entry.source||(entry.sources||[]).map(v=>v.name).filter(Boolean).join("; ")||"Cinemateca technical specifications";
 x.kitSources=Array.isArray(entry.sources)?entry.sources:[];
 x.kitUrls=Array.isArray(entry.urls)?entry.urls:(entry.sources||[]).map(v=>v.url).filter(Boolean);
 if(!x.kitUrls.length&&entry.url)x.kitUrls=[entry.url];
 x.kitUrl=x.kitUrls[0]||entry.url||null;x.kitCheckedAt=entry.checkedAt;
}
// Cameras and lenses read by hand from the trade press (config/camera-lens-curated.json, each with its page): only the
// fields still empty, for the one film of that title shot by that cinematographer.
const noInit=v=>norm(String(v||"").replace(/(?<= )\p{L}\. /gu,""));
const curatedGear=read("config/camera-lens-curated.json",{});
for(const c of curatedGear.series||[]){
 const x=byImdb.get(c.im);
 if(!x||(x.media!=="tv"&&!isSeriesRecord(x))||!/^https:\/\//.test(c.source||"")||
   ![x.t,...x.titles].some(t=>norm(String(t).replace(/\s*\([^)]*series\)$/i,""))===norm(c.t)))continue;
 for(const k of ["camera","lens"])if(!x[k]?.length&&c[k]?.length){
  x[k]=c[k].slice();
  x.gearFields={...x.gearFields,[k]:{name:new URL(c.source).hostname,url:c.source,at:c.checkedAt,seriesId:c.im}};
 }
}
for(const c of curatedGear.films||[]){
 if(!c||!c.t||!c.dop||!/^https:\/\//.test(c.source||""))continue;
 const hits=records.filter(x=>[x.t,...(x.titles||[])].some(t=>norm(normalizedFilmIdentity({t}).title)===norm(c.t))&&(x.dop||[]).some(n=>noInit(n)===noInit(c.dop))&&!isSeriesRecord(x));
 if(hits.length!==1)continue;
 const x=hits[0];
 for(const k of ["camera","lens","negative"])if((c[k]||[]).length&&!(x[k]||[]).length){x[k]=c[k].slice();x.gearFields={...(x.gearFields||{}),[k]:{name:new URL(c.source).hostname.replace(/^www\./,""),url:c.source,at:c.checkedAt||"2026-12-24"}}}
}
// An identity once found is kept: a film named by one awards list only lost its Wikidata item and page when that list
// was no longer followed (28 Dec 2026). By IMDb id, and only when no other film has that item or page.
{const known=[...Object.entries(read("config/film-identities.json",{films:{}}).films||{}).map(([im,v])=>({...v,im})),...(read("data/film-metadata.json",{films:[]}).films||[])];
 for(const p of known){const x=p.im&&byImdb.get(p.im);if(!x||x.qid||x.page||!p.qid||byQid.get(p.qid)||p.page&&byPage.get(norm(p.page)))continue;x.qid=p.qid;put(byQid,p.qid,x);if(p.page){x.page=p.page;put(byPage,norm(p.page),x)}}}
// Genres that no source gives (28 Dec 2026): the ones the previous index had for the same film are kept. The daily
// backfill (scripts/backfill-missing-gemini.mjs) writes them there, and this rebuild used to drop them.
for(const p of read("data/film-metadata.json",{films:[]}).films||[]){
 if(!Array.isArray(p.g)||!p.g.length)continue;
 const x=(p.im&&byImdb.get(p.im))||(p.qid&&byQid.get(p.qid))||(p.tmdbId&&byTmdb.get(String(p.tmdbId)))||(p.y&&byTitleYear.get(norm(p.t)+"|"+p.y))||null;
 if(x&&!(x.g||[]).length&&!identityConflict(x,p))x.g=p.g.slice();
}
// Normalize credits after merging all sources so ambiguous initials stay distinct.
for(const film of records){
 if(film.dir.length>1&&film.dir.every(name=>typeof name==="string"))film.dir=releaseDirectors(film.dir);
 // Remove IMDb scope notes from the canonical film facts, including already-cached records.
 for(const k of ["camera","lens"]){
  const seen=new Set();
  film[k]=(Array.isArray(film[k])?film[k]:[]).map(stripSceneQualifiers).filter(v=>{
   const key=norm(v);if(!key||seen.has(key))return false;seen.add(key);return true;
  });
 }
}
for(const film of records){film.titles=Array.isArray(film.titles)?film.titles:[];const ry=releaseYearOf(film);if(!film.y&&ry)film.releaseYear=ry;film.fid=film.im?"imdb:"+film.im:film.tmdbId?"tmdb:"+film.tmdbId:film.qid?"wikidata:"+film.qid:film.page?"page:"+norm(film.page):"title-year:"+norm(film.t)+"|"+(film.y||"")}
const out={v:2,updatedAt:new Date().toISOString(),sources:{festivals:fest.updatedAt||null,releases:releases.updatedAt||null,homeVideo:home.updatedAt||null},total:records.length,films:records};
// Keep the index timestamp stable when its actual content and source versions are unchanged.
// Otherwise every gather would create a needless data commit and force an unnecessary site publish.
const previous=read("data/film-metadata.json",null);
if(previous){
 const comparable=x=>JSON.stringify({...x,updatedAt:null});
 if(comparable(previous)===comparable(out))out.updatedAt=previous.updatedAt||out.updatedAt;
}
fs.mkdirSync("data",{recursive:true});fs.writeFileSync("data/film-metadata.json",JSON.stringify(out));
console.log("Shared film metadata: "+records.length+" unique records ("+unidentified+" title-only award rows left in their award lists)");
