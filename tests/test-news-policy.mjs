// Runs inside test-film-news.mjs (required deploy suite), with no network or keys.
import assert from "node:assert/strict";
import { filmGate, screen, screenStored } from "../scripts/lib/classify.mjs";
import { judgePress, verdictOf } from "../scripts/lib/press-ai.mjs";
import { extractContentSignals } from "../scripts/lib/content-signals.mjs";
import { compactSignals } from "../scripts/lib/cluster.mjs";
import { newsExclusion } from "../scripts/lib/news-policy.mjs";
import { curateBatch } from "../scripts/curate-news-gemini.mjs";

const spam = [
  ["Flatpack Festival","lwlies.com","flatpack-festival","Site: Little White Lies","not_article"],
  ["Edge of Frame","lwlies.com","edge-of-frame","Site: Little White Lies","not_article"],
  ["Why Indie Filmmakers Keep Going Back to the Casino","moviemaker.com","why-casino","moviemaker","gambling_filler"],
  ["How Movies Explain Casino Games Without Stopping the Story","moviemaker.com","casino-games","moviemaker","gambling_filler"],
  ["Hollywood Megadeals Soared in 2026. What’s Next for Media and Entertainment M&A?","thewrap.com","deals","thewrap-movies","corporate_finance"],
  ["Media M&A’s Next Puzzle: In 2027, All Eyes Will Be On Netflix And Comcast","deadline.com","deals","deadline-film","corporate_finance"],
  ["BondIt Media Capital Closes $50 Million Credit Facility With East West Bank","deadline.com","bank","deadline-film","corporate_finance"],
  ["SmallRig RM 06B Macro Photography LED Light","nofilmschool.com","led","no-film-school","product_listing","Ideal for macro image capture, this kit delivers powerful lighting."],
].map(([t,d,path,f,reason,x=""])=>({ t,d,u:"https://www."+d+"/"+path,f,reason,x }));
for(const item of spam) {
  for(const ai of [undefined,{k:1,p:"craft",c:1}]) {
    const res = filmGate({...item,ai});
    assert.equal(res.ok,false,item.t);
    assert.equal(res.filterTrace.matchedRules[0],item.reason);
  }
  assert.equal(screenStored(item,"core").ok,false,item.t);
  assert.equal(screen({title:item.t,desc:item.x,url:item.u,dom:item.d,trust:"core"}).ok,false,item.t);
}
assert.equal(screen({title:"SmallRig Macro Photography LED Light: Hands-On Field Test",trust:"core"}).ok,false,"a still-photo test alone is not cinema");
const keep = [
  ["variety-film","Hiam Abbass and Sofia Asir Reunite for Gaza-Set Sci-Fi ‘Song of the Birds’"],
  ["variety-awards","Inside SAG’s Oscar-Predicting Power: 122,000 Eligible Voters and an Elections Firm Counting the Ballots"],
  ["deadline-film","Neon Acquires North American Rights to Cannes Winner ‘Fjord’"],
  ["thewrap-movies","Tom Cruise’s ‘Digger’ Hits Digital Next Week, Arrives on Physical Media in April"],
  ["moviemaker","Cinematographer Robert Richardson on Lighting ‘Casino’"],
  ["moviemaker","How We Lit the Casino Sequence in ‘Skyfall’"],
  ["moviemaker","A documentary about online casinos premieres at Cannes"],
  ["thr-tv","‘Harry Potter’ Premiere Sets Global Ratings Record for HBO Max"],
  ["the-playlist","Apple TV’s ‘Dark Matter’ & ‘Sugar’ Canceled As Streamers Quietly Axe A Slew Of Series"],
  ["thewrap-tv","‘Severance’ Renewed for Season 4"],
  ["thewrap-movies","The Best Animated Features of 2026"],
];
for(const [f,t] of keep) assert.ok(filmGate({t,f,sec:1}).ok,t);
for(const title of ["SmallRig Macro Photography LED Light: Hands-On Field Test for cinematographers","ARRI launches a new cinema camera","Gaffer interview: How we lit a casino","Lighting breakdown: shooting a music video in a dance studio"]) {
  assert.ok(screen({title,desc:"Ideal for macro image capture",trust:"core"}).ok,title);
}
assert.ok(filmGate({t:"Flatpack Festival announces competition lineup",u:"https://www.lwlies.com/festivals/flatpack-2027",d:"lwlies.com",f:"Site: Little White Lies"}).ok);
assert.equal(newsExclusion({t:"A short essay",u:"https://www.lwlies.com/a-short-essay",x:"An in-depth essay about film."}),null);
for(const title of ["CAPRICORN (Sun, Moon, Asc)","Behind the scenes in the studio for our new track","Wedding Cinematography #shorts","Kyle Sandilands Radioinfo Interview"]) {
  assert.equal(screen({title,trust:"core",names:["Kyle Sandilands"]}).ok,false,title);
}
const source = "<article><p>Introduction</p>" + "<p>More context about a movie.</p>".repeat(75) +
  '<p>Try <a href="https://casinosanalyzer.ca/online-casinos/new-casinos">new casinos</a></p></article>';
const cs = compactSignals(extractContentSignals(source,"https://example.org/article","",{leadLinksOnly:true}));
assert.equal(cs.gamblingLink,true);
assert.equal(filmGate({t:"Cinematographer on making a feature",contentSignals:cs,f:"variety-film",ai:{k:1,p:"craft"}}).ok,false);
assert.ok(!extractContentSignals('<article><p>A real story</p></article>'+source,"https://example.org/article","",{leadLinksOnly:true}).gamblingLink);
const cache={entries:{}};
const candidates=spam.map(x=>({title:x.t,url:x.u,desc:x.x}));
const noCall=()=>assert.fail("hard rejects must never consume quota");
await judgePress(candidates,{cache,geminiFn:noCall});
const item={title:"Inside an experimental short",url:"https://example.org/story",desc:"Camera tests"};
await judgePress([item],{cache,geminiFn:async()=>({ok:true,data:{items:[{key:"1",decision:"keep",reason:"none",category:"invented"}]}})});
assert.equal(verdictOf(cache,item.url),undefined);
const results=await curateBatch([{key:"ok",title:"Behind the scenes at a recording studio"}],{geminiFn:async()=>({ok:true,data:{items:[
  {key:"fake",lane:"rejected",craft:false},{key:"ok",lane:"rejected",exclusion:"unrelated_bts",craft:false}
]}})});
assert.equal(results.results.size,1);
const rejected={aiExclusion:results.results.get("ok").exclusion,aiLane:"rejected"};
assert.ok(newsExclusion({...rejected,t:"Inside a recording studio"}));
assert.equal(newsExclusion({...rejected,t:"Inside a feature film"}),null);
assert.equal(newsExclusion({...rejected,t:"How we shot a dance rehearsal"}),null);
console.log("News policy: eight incidents, legitimate reporting, link evidence and AI guards passed");
