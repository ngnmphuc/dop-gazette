import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const root=fs.mkdtempSync(path.join(os.tmpdir(),"dg-film-meta-"));
const put=(name,value)=>fs.writeFileSync(path.join(root,"data",name),JSON.stringify(value));
fs.mkdirSync(path.join(root,"data"),{recursive:true});
put("festivals.json",{updatedAt:"2026-12-19",filmInfo:{
 "Fatherland (2026 film)":{page:"Fatherland (2026 film)",qid:"Q2026",im:"tt37304295",img:"official-poster.jpg",dir:["Paweł Pawlikowski"],dop:["Łukasz Żal"],g:["Drama"],ir:7.4},
 "Fatherland (1994 film)":{page:"Fatherland (1994 film)",qid:"Q1994",im:"tt0109779",y:1994,img:"fatherland-1994.jpg",dir:["Christopher Menaul"]}
},announced:[{year:2027,cats:[{n:[{t:"Fatherland",imdb:"tt37304295",g:["Drama","War"],who:"Nominee",w:true}]}]}],festivals:[{year:2027,films:[{t:"Fatherland",wp:"Fatherland (2026 film)",dop:["Łukasz Żal"]}]},{year:1994,films:[{t:"Fatherland",wp:"Fatherland (1994 film)"}]}]});
put("releases.json",{updatedAt:"2026-12-19",vod:[{t:"Fatherland",y:2026,imdb:"tt37304295",pvod:"2026-12-25"}],disc:[],thr:[]});
put("home-video.json",{updatedAt:"2026-12-19",films:[{t:"Fatherland",y:2026,imdb:"tt37304295",sig:{imdbRating:7.4,rt:93}}],cache:{"fatherland|2026":{identity:{title:"Fatherland",year:2026,imdb:"tt37304295",tmdbId:1437696},tmdbId:1437696}}});
put("camera-lens.json",{items:{"tt37304295":{status:"found",title:"Fatherland",year:2026,url:"https://cinemateca.co/movie/fatherland-2026",checkedAt:"2026-12-19",cameraEntries:["ARRICAM LT, Zeiss Master Prime"],camera:["ARRICAM LT (some scenes)"],lens:["Zeiss Master Prime (some scenes)","Cooke S4/i (T1.3)"],negative:["35 mm","Digital"],aspectRatio:["1.66 : 1 (negative ratio)","1.85 : 1 (intended ratio)"]},"tt0109779":{status:"found",title:"Fatherland",year:1994,url:"https://cinemateca.co/movie/fatherland",camera:["WRONG CAMERA"],lens:["WRONG LENS"],negative:["WRONG NEGATIVE"],aspectRatio:["WRONG RATIO"]}}});
const script=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../scripts/build-film-metadata.mjs");
const run=spawnSync(process.execPath,[script],{cwd:root,encoding:"utf8"});
assert.equal(run.status,0,run.stderr||run.stdout);
const out=JSON.parse(fs.readFileSync(path.join(root,"data/film-metadata.json"),"utf8"));
assert.equal(out.total,2,"the 1994 and 2026 Fatherland films remain separate while sources for 2026 merge once");
const film=out.films.find(x=>x.im==="tt37304295");
const oldFilm=out.films.find(x=>x.im==="tt0109779");
assert.ok(film&&oldFilm,"both Fatherland releases retain distinct IMDb identities");
assert.ok(film.g.includes("War"));assert.ok(!film.w&&!film.who);
assert.equal(oldFilm.y,1994);
assert.deepEqual(oldFilm.camera||[],[],"Cinemateca fields from an ambiguous same-title URL are rejected");
assert.deepEqual(oldFilm.lens||[],[],"mismatched Cinemateca lenses are rejected");
assert.deepEqual(oldFilm.negative||[],[],"mismatched Cinemateca negative formats are rejected");
assert.deepEqual(oldFilm.aspectRatio||[],[],"mismatched Cinemateca aspect ratios are rejected");
assert.equal(oldFilm.img,"fatherland-1994.jpg");
assert.deepEqual(oldFilm.dir,["Christopher Menaul"]);
assert.equal(film.y,2026,"the 2027 festival ceremony year must not overwrite the film's 2026 release year");
assert.equal(film.im,"tt37304295");
assert.equal(film.tmdbId,1437696,"nested verified Home Video cache identity merges into the canonical IMDb film");
assert.equal(film.img,"official-poster.jpg");
assert.deepEqual(film.dop,["Łukasz Żal"]);
assert.equal(film.pvod,"2026-12-25");
assert.equal(film.ir,7.4);
assert.equal(film.rt,93);
assert.deepEqual(film.camera,["ARRICAM LT"],"camera values come from Cinemateca's Cameras field");
assert.deepEqual(film.lens,["Zeiss Master Prime","Cooke S4/i (T1.3)"],"lens values come from Cinemateca camera/lens pairings");
assert.deepEqual(film.negative,["35 mm","Digital"],"negative formats are merged from Cinemateca");
assert.deepEqual(film.aspectRatio,["1.66 : 1 (negative ratio)","1.85 : 1 (intended ratio)"],"all Cinemateca aspect-ratio entries are preserved");
assert.equal(film.kitUrl,"https://cinemateca.co/movie/fatherland-2026","Cinemateca URL identity normalizes the Wikipedia film-year suffix");
assert.equal(film.kitUrl,"https://cinemateca.co/movie/fatherland-2026");
assert.equal(film.kitSource,"Cinemateca technical specifications");
assert.deepEqual(film.kitSources,[]);
put("festivals.json",{filmInfo:{"Fatherland (1994 film)":{page:"Fatherland (1994 film)",im:"tt0109779",y:1994,dir:["Christopher Menaul"]}}});
put("releases.json",{});
put("home-video.json",{});
put("camera-lens.json",{items:{}});
const again=spawnSync(process.execPath,[script],{cwd:root,encoding:"utf8"});
assert.equal(again.status,0,again.stderr||again.stdout);
const separate=JSON.parse(fs.readFileSync(path.join(root,"data/film-metadata.json"),"utf8"));
assert.equal(separate.total,1);
assert.equal(separate.films[0].im,"tt0109779","same-title different-year films remain distinct by IMDb identity");
put("festivals.json",{filmInfo:{"Twin Film":{page:"Twin Film",y:2026,im:"tt2000001",img:"https://example.com/first.jpg"}}});
put("releases.json",{vod:[{t:"Twin Film",y:2026,date:"2026-12-20"},{t:"Twin Film",y:2026,imdb:"tt2000002",date:"2026-12-21"}],disc:[],thr:[]});
put("home-video.json",{});
put("camera-lens.json",{items:{}});
const collisionRun=spawnSync(process.execPath,[script],{cwd:root,encoding:"utf8"});
assert.equal(collisionRun.status,0,collisionRun.stderr||collisionRun.stdout);
const collisions=JSON.parse(fs.readFileSync(path.join(root,"data/film-metadata.json"),"utf8"));
assert.equal(collisions.total,3,"same-title same-year records without a stable shared identity are not merged");
assert.equal(collisions.films.filter(x=>x.t==="Twin Film"&&x.y===2026).length,3);
assert.deepEqual(new Set(collisions.films.map(x=>x.im||"")).size,3,"distinct IMDb IDs and an unidentified source remain separate");

// Disambiguator-aware Cinemateca merge: a film-year suffix is a real identity year;
// a no-year URL is allowed only when the title is unique in the IMDb index.
put("festivals.json",{filmInfo:{
 "Digger (2026 film)":{page:"Digger (2026 film)",im:"tt31450459"},
 "Wild Horse Nine":{page:"Wild Horse Nine",im:"tt15799564"},
 "The Traitors (American TV series)":{page:"The Traitors (American TV series)",im:"tt15557874"},
 "The Traitors (Australian TV series)":{page:"The Traitors (Australian TV series)",im:"tt22640400"}
}});
put("releases.json",{});
put("home-video.json",{});
put("camera-lens.json",{items:{
 "tt31450459":{status:"found",title:"Digger (2026 film)",year:null,url:"https://cinemateca.co/movie/digger-2026",camera:["Arri Alexa 35"],lens:["Leitz Elsie"]},
 "tt15799564":{status:"found",title:"Wild Horse Nine",year:null,url:"https://cinemateca.co/movie/wild-horse-nine",camera:["Arri Alexa 35"],lens:["Cooke Speed Panchro"]},
 "tt15557874":{status:"found",title:"The Traitors (American TV series)",year:null,url:"https://cinemateca.co/movie/the-traitors",camera:["Arriflex"],lens:[]}
}});
const identityRun=spawnSync(process.execPath,[script],{cwd:root,encoding:"utf8"});
assert.equal(identityRun.status,0,identityRun.stderr||identityRun.stdout);
const identityOut=JSON.parse(fs.readFileSync(path.join(root,"data/film-metadata.json"),"utf8"));
const digger=identityOut.films.find(x=>x.im==="tt31450459");
const wildHorse=identityOut.films.find(x=>x.im==="tt15799564");
const americanTraitors=identityOut.films.find(x=>x.im==="tt15557874");
assert.equal(digger.y,2026,"the film year is recovered from a Wikipedia-style title suffix");
assert.deepEqual(digger.camera,["Arri Alexa 35"],"Digger's cached Cinemateca camera is imported after exact title/year normalization");
assert.deepEqual(digger.lens,["Leitz Elsie"]);
assert.deepEqual(wildHorse.camera,["Arri Alexa 35"],"a unique IMDb title may safely use an exact title-only Cinemateca identity");
assert.deepEqual(wildHorse.lens,["Cooke Speed Panchro"]);
assert.deepEqual(americanTraitors.camera||[],[],"a title-only source is rejected when multiple IMDb identities share the same normalized title");
assert.deepEqual(americanTraitors.lens||[],[]);

const stateSource=fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../js/state.js"),"utf8");
assert.match(stateSource,/Object\.prototype\.hasOwnProperty\.call\(ix\.titleYear,ty\)/,"client metadata lookup tracks duplicate title-year keys");
assert.match(stateSource,/ix\.titleYear\[ty\]=false/,"client metadata lookup refuses ambiguous title-year matches");
assert.doesNotMatch(stateSource,/return match\|\|\(t&&ix\.title\[t\]/,"client metadata lookup never falls back to title alone");

put("festivals.json",{filmInfo:{"Festival Film":{page:"Festival Film (2026 film)",im:"tt7654321",y:2026,img:"festival-poster.jpg",dir:["A Director"]}},festivals:[
 {films:[{t:"Festival Film",wp:"Festival Film (2026 film)",im:"tt7654321",y:2026}]},
 {films:[{t:"Festival Film",y:2026}]}
]});
put("releases.json",{});
put("home-video.json",{});
put("camera-lens.json",{items:{}});
const sharedRun=spawnSync(process.execPath,[script],{cwd:root,encoding:"utf8"});
assert.equal(sharedRun.status,0,sharedRun.stderr||sharedRun.stdout);
const shared=JSON.parse(fs.readFileSync(path.join(root,"data/film-metadata.json"),"utf8"));
assert.equal(shared.total,1,"one LHP's metadata is reused by another LHP entry missing external IDs");
assert.equal(shared.films[0].im,"tt7654321");
assert.equal(shared.films[0].img,"festival-poster.jpg");
assert.equal(shared.films[0].fid,"imdb:tt7654321","canonical ID prefers the verified IMDb identity");
assert.ok(shared.films[0].titles.some(x=>x.indexOf("Festival Film")===0),"source title/page aliases are retained");


// Genres no source gives stay with the film when the index is rebuilt; a source's own genres win; nothing else is carried
{
 const F=(o)=>({v:2,films:[{t:"Festival Film",y:2026,im:"tt7654321",synopsis:"x",craftTags:["lens"],...o}]}),again=()=>{const r=spawnSync(process.execPath,[script],{cwd:root,encoding:"utf8"});assert.equal(r.status,0,r.stderr);return JSON.parse(fs.readFileSync(path.join(root,"data/film-metadata.json"),"utf8")).films[0]};
 put("film-metadata.json",F({g:["Drama"]}));let x=again();assert.deepEqual(x.g,["Drama"]);assert.ok(!("synopsis" in x)&&!("craftTags" in x));assert.deepEqual(again().g,["Drama"]);
 put("film-metadata.json",F({im:"tt0000001",g:["Horror"]}));assert.deepEqual(again().g,[],"another film of that title and year gives nothing");
 put("festivals.json",{filmInfo:{"Festival Film":{page:"Festival Film (2026 film)",im:"tt7654321",y:2026,g:["Comedy"]}}});put("film-metadata.json",F({g:["Drama"]}));assert.deepEqual(again().g,["Comedy"]);
}

put("festivals.json",{filmInfo:{
 "東京映画":{page:"Tokyo Movie",y:2026},
 "한국 영화":{page:"Korean Film",y:2026}
}});
put("releases.json",{});
put("home-video.json",{});
put("camera-lens.json",{items:{}});
const nonLatinRun=spawnSync(process.execPath,[script],{cwd:root,encoding:"utf8"});
assert.equal(nonLatinRun.status,0,nonLatinRun.stderr||nonLatinRun.stdout);
const nonLatinFilms=JSON.parse(fs.readFileSync(path.join(root,"data/film-metadata.json"),"utf8"));
assert.equal(nonLatinFilms.total,2,"non-Latin titles remain distinct when normalized title strings contain no ASCII characters");

// Resolve aliases only after all sources have contributed to the same film.
put("festivals.json",{filmInfo:{
 Digger:{im:"tt31450459",y:2026,dir:["Alejandro G. Iñárritu"]},
 Fatherland:{im:"tt37304295",y:2026,dir:["Paweł Pawlikowski"]},
 Ensemble:{im:"tt0000002",y:2026,dir:["Alex J. Smith","Other Director"]}
}});
put("releases.json",{vod:[
 {t:"Digger",imdb:"tt31450459",y:2026,dir:["Alejandro González Iñárritu"]},
 {t:"Fatherland",imdb:"tt37304295",y:2026,dir:["Pawel Pawlikowski"]},
 {t:"Ensemble",imdb:"tt0000002",y:2026,dir:["Alex Jane Smith"]}
]});
put("home-video.json",{films:[{t:"Ensemble",imdb:"tt0000002",y:2026,dir:["Alex John Smith"]}]});
const creditRun=spawnSync(process.execPath,[script],{cwd:root,encoding:"utf8"});
assert.equal(creditRun.status,0,creditRun.stderr);
const credits=JSON.parse(fs.readFileSync(path.join(root,"data/film-metadata.json"),"utf8")).films;
assert.deepEqual(credits.find(f=>f.im==="tt31450459").dir,["Alejandro González Iñárritu"]);
assert.deepEqual(credits.find(f=>f.im==="tt37304295").dir,["Paweł Pawlikowski"]);
assert.deepEqual(credits.find(f=>f.im==="tt0000002").dir,["Alex J. Smith","Other Director","Alex Jane Smith","Alex John Smith"]);

fs.mkdirSync(path.join(root,"config"),{recursive:true});
fs.writeFileSync(path.join(root,"config/camera-lens-curated.json"),JSON.stringify({series:[
 {im:"tt8888001",t:"Example",camera:["Alexa 35"],lens:["Optimo"],source:"https://example.org/series"},
 {im:"tt8888002",t:"Film",camera:["Wrong"],source:"https://example.org/film"}
]}));
put("home-video.json",{films:[{t:"Example",media:"tv",imdb:"tt8888001",camera:["Season camera"]},{t:"Film",imdb:"tt8888002"}]});
const seriesRun=spawnSync(process.execPath,[script],{cwd:root,encoding:"utf8"});
assert.equal(seriesRun.status,0,seriesRun.stderr);
const byId=id=>JSON.parse(fs.readFileSync(path.join(root,"data/film-metadata.json"),"utf8")).films.find(x=>x.im===id);
assert.deepEqual(byId("tt8888001").camera,["Season camera"]);
assert.deepEqual(byId("tt8888001").lens,["Optimo"]);
assert.equal(byId("tt8888001").gearFields.lens.seriesId,"tt8888001");
assert.deepEqual(byId("tt8888002").camera,[]);
fs.rmSync(root,{recursive:true,force:true});
console.log("Shared film metadata index: identity resolution, source merging, camera/lens enrichment and separation passed");
