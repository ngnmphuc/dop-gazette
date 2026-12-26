import "./tv-config-only.mjs";
import assert from "node:assert/strict";
import { extractContentSignals, normalizeContentUrl } from "../scripts/lib/content-signals.mjs";
import { extractCanonicalEntities, canonicalEntityId } from "../scripts/lib/filter-v4.mjs";
import { filmGate } from "../scripts/lib/classify.mjs";
import { selectiveLeadFetch } from "../scripts/lib/lead-fetch.mjs";
import { clusterStories } from "../scripts/lib/cluster.mjs";

const html = `<p>In an interview with Variety, cinematographer Mark Lee Ping-bing discussed the visual approach with Ang Lee.</p>
<p>“We shaped the light around the emotional point of view, and used long lenses to isolate the character from the city.”</p>
<p>The production will begin next year.</p>
<a href="https://variety.com/2026/film/news/story/?utm_source=rss#top">Original report</a>
<a href="https://facebook.com/share/story">Share</a>
<a href="https://example.com/photo.jpg">Image</a>`;
const signals = extractContentSignals(html,"https://worldofreel.com/mark-lee-ping-bing-film/");
assert.equal(signals.outboundUrls.length,1);
assert.equal(signals.outboundUrls[0],"https://variety.com/2026/film/news/story");
assert.match(signals.leadText,/cinematographer Mark Lee Ping-bing/);
assert.equal(signals.quotes.length,1);
assert.ok(signals.citedOutlets.includes("Variety"));
assert.equal(normalizeContentUrl("https://www.example.com/story/amp/?utm_campaign=x#part"),"https://example.com/story");

const pingAliases=["Mark Lee Ping-bing","Lee Ping-bing","Ping Bin Lee","Ping-bin Lee","李屏賓","李屏宾"];
for(const alias of pingAliases) assert.equal(canonicalEntityId(alias),"ping-bin-lee",alias+" canonical ID");
assert.deepEqual(extractCanonicalEntities({title:"Mark Lee releases a new K-pop single",leadText:"Music video and album news."}),[]);
assert.ok(extractCanonicalEntities({title:"Ang Lee returns to cinema with cinematographer Mark Lee",leadText:"Hou Hsiao-hsien and film festival context."}).includes("ping-bin-lee"));
assert.ok(extractCanonicalEntities({title:"An international production",leadText:"",url:"https://worldofreel.com/mark-lee-ping-bing-on-ang-lee-next-film/"}).includes("ping-bin-lee"));

const poetic = filmGate({t:"A quiet language of light",d:"worldofreel.com",contentSignals:{leadText:"Cinematographer Mark Lee Ping-bing describes how he shaped the lighting, lensing and camera movement for the film."}});
assert.equal(poetic.ok,true,"lead paragraphs rescue an ambiguous craft headline");
const passingMention = filmGate({t:"Review: A new drama with an intimate story",d:"review.example",contentSignals:{leadText:"The performances are excellent and the story moves quickly.",bodyText:"A beautiful cinematography moment appears once near the end."}});
assert.equal(passingMention.ok,false,"one late body mention cannot rescue a general review");
const bodyRescue = filmGate({t:"A poetic account of a new film",d:"review.example",contentSignals:{leadText:"The film follows a family across the city.",bodyText:"The cinematographer used anamorphic lenses. The gaffer shaped practical lighting. Camera movement follows the blocking and composition."}});
assert.equal(bodyRescue.ok,true,"three distinct body craft signals can rescue a gray-zone item");

const fetchItems=Array.from({length:30},(_,i)=>({url:"https://example.org/story-"+i,pub:"2026-12-10T10:00:00Z",grayZone:true,contentSignals:{leadText:"short lead"},canonicalDoP:"ping-bin-lee"}));
let active=0,maxActive=0,calls=0;
const budget=await selectiveLeadFetch(fetchItems,{maxFetches:25,concurrency:9,fetchImpl:async()=>{calls++;active++;maxActive=Math.max(maxActive,active);await new Promise(r=>setTimeout(r,2));active--;return {ok:true,text:async()=>"<meta property='og:description' content='A longer article lead about the cinematographer and production.'><p>Lead paragraph about cinematography, camera movement and lens choices.</p>"}}});
assert.equal(budget.attempted,25);
assert.equal(calls,25);
assert.ok(maxActive<=4,"fetch concurrency is capped at four");
assert.equal(fetchItems.filter(x=>x.leadFetchStatus==="ok").length,25);
const blocked=[{url:"https://example.org/403",grayZone:true,contentSignals:{leadText:"short"}}];
await selectiveLeadFetch(blocked,{fetchImpl:async()=>({ok:false,status:403})});
assert.equal(blocked[0].leadFetchStatus,"fallback");
const timed=[{url:"https://example.org/timeout",grayZone:true,contentSignals:{leadText:"short"}}];
await selectiveLeadFetch(timed,{fetchImpl:async()=>{const e=new Error("timeout");e.name="AbortError";throw e}});
assert.equal(timed[0].leadFetchStatus,"skipped");
const rateLimited=[{url:"https://example.org/429",grayZone:true,contentSignals:{leadText:"short"}}];
await selectiveLeadFetch(rateLimited,{fetchImpl:async()=>({ok:false,status:429})});
assert.equal(rateLimited[0].leadFetchStatus,"fallback","429 falls back silently to RSS metadata");
let skippedFetchCalls=0;
const paywall=[{url:"https://www.nytimes.com/article",grayZone:true,contentSignals:{leadText:"short"}}];
await selectiveLeadFetch(paywall,{skipFetchDomains:["nytimes.com"],fetchImpl:async()=>{skippedFetchCalls++;throw new Error("must not fetch")}});
assert.equal(skippedFetchCalls,0,"paywall/WAF domains are not fetched");
assert.equal(paywall[0].leadFetchStatus,"skipped");
const notGray=[{url:"https://example.org/not-gray",contentSignals:{leadText:"short"}}];
await selectiveLeadFetch(notGray,{fetchImpl:async()=>{skippedFetchCalls++;return {ok:true,text:async()=>"body"}}});
assert.equal(skippedFetchCalls,0,"non-gray items without a nearby canonical entity are not fetched");

const cjk = extractContentSignals("<p>「我們用光線建立角色的情緒視角，並讓攝影機保持貼近演員。」這段話來自中央社專訪。</p>","https://cna.com.tw/story");
assert.equal(cjk.quotes.length,1,"CJK quote extraction uses the 14-character threshold");
assert.ok(cjk.citedOutlets.includes("中央社"),"Chinese outlet citation is recognized");

const now=Date.parse("2026-12-14T12:00:00Z");
const date="2026-12-13T12:00:00Z";
function story(id,source,url,title,contentSignals,extra={}){return {id,s:source,u:url,t:title,p:date,at:date,m:"t",contentSignals,...extra}}
function clustered(items){clusterStories(items,now,72);return items.every(x=>x.cl&&x.cl===items[0].cl)}
const original=story("a","Variety","https://variety.com/2026/film/news/original","Mark Lee Ping-bing on Ang Lee",{}, {canonicalDoP:"ping-bin-lee"});
const derivative=story("b","World of Reel","https://worldofreel.com/derivative","A report about the same project",{outboundUrls:["https://variety.com/2026/film/news/original"]},{canonicalDoP:"ping-bin-lee"});
assert.ok(clustered([original,derivative]),"outbound citation clusters derivative under primary URL");
assert.equal(original.cr,1,"the linked original is elected canonical lead");

const lead="Mark Lee Ping-bing discusses the next film with Ang Lee. The cinematographer explains the production design and visual approach using carefully planned lighting and camera movement.";
const wireA=story("c","Variety","https://variety.com/2026/film/news/wire","Mark Lee Ping-bing and Ang Lee plan a new biopic",{leadText:lead},{canonicalDoP:"ping-bin-lee",canonicalDirector:"ang-lee"});
const wireB=story("d","Yahoo","https://yahoo.com/entertainment/wire","Mark Lee Ping-bing discusses Ang Lee biopic",{leadText:lead},{canonicalDoP:"ping-bin-lee",canonicalDirector:"ang-lee"});
assert.ok(clustered([wireA,wireB]),"wire shingling merges same-entity syndicated copy");
assert.equal(wireA.cr,1,"primary publisher outranks Yahoo reprint");
const wireNoEntityA=story("c2","Variety","https://variety.com/2026/film/news/wire-copy","A syndicated report",{leadText:lead});
const wireNoEntityB=story("d2","Yahoo","https://yahoo.com/wire-copy","A copied report",{leadText:lead});
assert.ok(clustered([wireNoEntityA,wireNoEntityB]),"high-confidence lead shingle match does not require a known entity");

const quoteA=story("e","IndieWire","https://indiewire.com/a","Mark Lee Ping-bing on the film",{leadText:"“We shaped the light around the emotional point of view and kept the camera close to the actors.”"},{canonicalDoP:"ping-bin-lee"});
const quoteB=story("f","Toy-People","https://toy-people.com/b","A conversation with Mark Lee",{leadText:"“We shaped the light around the emotional point of view and kept the camera close to the actors.”"},{canonicalDoP:"ping-bin-lee"});
assert.ok(clustered([quoteA,quoteB]),"shared normalized quote clusters coverage");

const talkA=story("g","CNA","https://cna.com.tw/a","Mark Lee Ping-bing at London film talk",{leadText:"At a London film festival talk, the cinematographer discussed his visual approach."},{canonicalDoP:"ping-bin-lee"});
const talkB=story("h","UDN","https://udn.com/b","London conversation with Mark Lee Ping-bing",{leadText:"At the London film festival talk, the cinematographer discussed his visual approach."},{canonicalDoP:"ping-bin-lee"});
assert.ok(clustered([talkA,talkB]),"CNA/UDN London talk coverage clusters");
assert.equal(talkA.cr,1,"CNA original outranks UDN derivative");

const cjkLead="李屏賓在倫敦電影節座談分享攝影方法與光線設計，並談到攝影機運動、鏡頭選擇與電影敘事。";
const cjkA=story("g2","CNA","https://cna.com.tw/zh-a","李屏賓談電影攝影",{leadText:cjkLead},{canonicalDoP:"ping-bin-lee"});
const cjkB=story("h2","UDN","https://udn.com/zh-b","李屏賓分享攝影方法",{leadText:cjkLead},{canonicalDoP:"ping-bin-lee"});
assert.ok(clustered([cjkA,cjkB]),"four-character CJK lead shingles merge derivative coverage");

const collabA=story("i","Variety","https://variety.com/a","Mark Lee Ping-bing to shoot Ang Lee biopic",{leadText:"Production will begin in 2027."},{canonicalDoP:"ping-bin-lee",canonicalDirector:"ang-lee"});
const collabB=story("j","World of Reel","https://worldofreel.com/b","The next Ang Lee film is a biopic",{leadText:"The next film will begin shooting in 2027."},{canonicalDoP:"ping-bin-lee",canonicalDirector:"ang-lee"});
assert.ok(clustered([collabA,collabB]),"content-free project collaboration fallback clusters same DoP/director");

const londonTalk=story("k","CNA","https://cna.com.tw/london","Mark Lee Ping-bing at London talk",{leadText:"London festival talk and public conversation."},{canonicalDoP:"ping-bin-lee"});
const laterInterview=story("l","Variety","https://variety.com/interview","Mark Lee Ping-bing interview on Ang Lee",{leadText:"A separate one-to-one interview about the next film."},{canonicalDoP:"ping-bin-lee"});
assert.equal(clustered([londonTalk,laterInterview]),false,"London talk and separate Variety interview do not merge without shared event evidence");

const ascAward=story("m","ASC","https://theasc.com/awards","ASC Awards 2026 Best Cinematography",{leadText:lead},{canonicalDoP:"ping-bin-lee"});
const bscAward=story("n","BSC","https://bscine.com/awards","BSC Awards 2026 Best Cinematography",{leadText:lead},{canonicalDoP:"ping-bin-lee"});
assert.equal(clustered([ascAward,bscAward]),false,"content shingling never bypasses V4's different-award-body guard");

console.log("V4.5 content-aware tests: all passed");

// ---- 11 Dec 2026 (merge into main): stories built from raw HTML the way gather does (signals compacted for storage,
// entities extracted, nothing precomputed), the spec's exact Mark Lee Ping-bing clusters and lead election
{
  const { compactSignals } = await import("../scripts/lib/cluster.mjs");
  const at = (h) => new Date(Date.parse("2026-12-09T00:00:00Z") + h * 36e5).toISOString();
  const raw = (id, s, u, t, html, p, m = "t") => ({ id, s, u, t, p, at: p, m, contentSignals: compactSignals(extractContentSignals(html, u)) });
  const V = "https://variety.com/2026/film/news/ang-lee-mark-lee-ping-bing-biopic-1236000000/";
  const A = [
    raw("va", "Variety", V, "Ang Lee Taps Longtime Cinematographer Mark Lee Ping-bing for Biopic Shooting in Summer 2027", "<p>Ang Lee has tapped his longtime collaborator, cinematographer Mark Lee Ping-bing, for his next film, a biopic that is set to shoot in summer 2027, Variety has learned.</p>", at(39)),
    raw("wr", "World of Reel", "https://www.worldofreel.com/blog/2026/12/ang-lee-mark-lee-ping-bing-biopic-summer-2027", "Ang Lee's next film will shoot in summer 2027", `<p>Ang Lee's next project is coming together, <a href="${V}">per Variety</a>.</p>`, at(43)),
    raw("tp", "Toy-People", "https://www.toy-people.com/?p=99999", "李安新片確定2027年夏天開拍 攝影指導李屏賓再度合作", "<p>導演李安的新片將於2027年夏天開拍，攝影指導李屏賓將再度與李安合作，這部傳記電影備受期待。</p>", at(50)),
    raw("pr", "Polskie Radio", "https://www.polskieradio.pl/8/aktualnosci/ang-lee-nowy-film-lato-2027", "Ang Lee nakręci nowy film latem 2027", "<p>Ang Lee przygotowuje film biograficzny. Zdjęcia, za które odpowiada operator Mark Lee Ping-bing, ruszą latem 2027 roku.</p>", at(57)),
  ];
  for (const x of A) assert.ok(!("bodyText" in x.contentSignals) && x.contentSignals.leadText.length <= 280 && Array.isArray(x.contentSignals.shingleHashes), "stored signals keep no article body, a 280-character lead and hashed shingles");
  clusterStories(A, Date.parse(at(60)), 72);
  assert.ok(A.every((x) => x.cl && x.cl === A[0].cl), "Cluster A: Variety, World of Reel (DoP only in the URL slug, outbound link), Toy-People, Polskie Radio (no link) merge");
  assert.equal(A.find((x) => x.cr).id, "va", "Cluster A: Variety (the original report) leads, not the latest rewrite");
  const B = [
    raw("ce", "CNA English", "https://www.youtube.com/watch?v=cnaLeeLondon", "Taiwanese cinematographer Mark Lee Ping-bing talks craft in London", "<p>Cinematographer Mark Lee Ping-bing spoke at a London film talk about light and memory.</p>", at(2), "v"),
    raw("cz", "中央社 CNA", "https://www.cna.com.tw/news/video/202612090001.aspx", "李屏賓倫敦對談 談光影與記憶", "<p>攝影師李屏賓在倫敦的電影對談中分享光影與記憶的創作經驗。</p>", at(4), "v"),
    raw("ud", "UDN", "https://udn.com/news/story/7934/1234567", "李屏賓倫敦對談 談光影與記憶", "<p>攝影師李屏賓在倫敦的電影對談中分享光影與記憶的創作經驗，中央社報導。</p>", at(7)),
  ];
  clusterStories(B, Date.parse(at(12)), 72);
  assert.ok(B.every((x) => x.cl && x.cl === B[0].cl), "Cluster B: CNA English video, CNA Chinese video and the UDN reprint of the London talk merge");
  assert.notEqual(B.find((x) => x.cr).id, "ud", "Cluster B: the UDN reprint does not lead");
  const N = [B[0], A[0]].map((x) => ({ ...x, cl: undefined, cr: undefined }));
  clusterStories(N, Date.parse(at(60)), 72);
  assert.ok(!N[0].cl || N[0].cl !== N[1].cl, "the London talk (9 Dec) and the Variety Ang Lee story (10 Dec) stay separate events");
}
console.log("V4.5 merge additions: all passed");
