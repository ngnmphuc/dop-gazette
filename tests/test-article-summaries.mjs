import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { candidate, summarizeArticles } from "../scripts/summarize-articles.mjs";

const article={id:"f1234567890",m:"t",t:"How the cinematographer lit the chase",k:"Analysis",u:"https://example.org/chase"};
assert.ok(candidate(article));
for(const patch of [{m:"a"},{m:"v"},{hid:true},{gn:true},{t:"Box office predictions"},{t:"New camera sale"}])
  assert.ok(!candidate({...article,...patch}));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"dg-summary-"));
try {
  const write=(p,v)=>fs.writeFileSync(path.join(dir,p),JSON.stringify(v));
  fs.mkdirSync(path.join(dir,"feed"));
  write("feed/latest.json",[article,{...article,id:"duplicate"},{...article,id:"short",u:article.u+"2",x:"A detailed caption about lighting. ".repeat(40)}]);
  write("reader-cache.json",{items:{[article.id]:{paragraphs:["The crew bounced tungsten light off muslin. ".repeat(30)]}}});
  const summary="The crew used muslin to soften the tungsten light and keep the chase readable.";
  let calls=0;
  const opts={dir,extract:async()=>({paragraphs:["Only a teaser."]}),generate:async req=>{
    calls++;
    assert.ok(req.prompt.includes("muslin"));
    return {ok:true,data:{relevant:true,summary}};
  }};
  assert.equal(await summarizeArticles(opts),1);
  assert.equal(await summarizeArticles(opts),0);
  assert.equal(calls,1);
  const read=()=>JSON.parse(fs.readFileSync(path.join(dir,"article-summaries.json"))).items;
  assert.equal(read()[article.id].summary,summary);
  write("feed/latest.json",[{...article,id:"another",u:article.u+"3"}]);
  for (const result of [{ok:false,reason:"quota_exhausted"},{ok:true,data:{relevant:true,summary:[]}}, {ok:true,data:{relevant:false,summary}}]) {
    assert.equal(await summarizeArticles({dir,generate:async()=>result,extract:async()=>({paragraphs:["text ".repeat(200)]})}),0);
    assert.deepEqual(Object.keys(read()),[article.id]);
  }
  // Cached text must not jump ahead of higher scoring articles.
  const row=(id,t,extra={})=>({...article,id,t,u:article.u+"/"+id,...extra});
  const fav=row("fav","A conversation on set");
  const nominee=row("nom","How they lit Night Sky");
  const regular=row("reg","Interview with Lin Park");
  const recent=row("new","Lighting breakdown", {p:"2026-02-01"});
  const older=row("old","Lighting breakdown", {p:"2026-01-01"});
  write("watchlist.json",{names:[{name:"Alex Kim",fav:true},{name:"Lin Park"}]});
  write("dop-words.json",{people:{alex:{name:"Alex Kim",w:[{u:fav.u}]}}});
  write("festivals.json",{festivals:[{cats:[{stage:"nominees",cine:true,a:"Cinematography",n:[{t:"Night Sky"}]}]}]});
  write("feed/latest.json",[older,recent,regular,fav,nominee,row("reject",nominee.t,{lane:"rejected",n:["Alex Kim"]})]);
  write("reader-cache.json",{items:{old:{paragraphs:["old ".repeat(200)]},new:{paragraphs:["new ".repeat(200)]}}});
  const order=[];
  await summarizeArticles({dir,limit:5,extract:async u=>({paragraphs:[(u.split("/").pop()+" ").repeat(250)]}),
    generate:async req=>{
      order.push(JSON.parse(req.prompt).article.split(" ")[0]);
      return {ok:true,data:{relevant:true,summary}};
    }});
  assert.deepEqual(order,["nom","fav","reg","new","old"]);
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
