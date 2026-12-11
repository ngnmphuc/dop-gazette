// Bounded selective lead fetch: gray-zone/near-duplicate candidates only.
import { cleanContentText, normalizeCanonicalUrl } from "./content-signals.mjs";
const cache = new Map();
const MAX_FETCHES = 25, CONCURRENCY = 4, TIMEOUT_MS = 4000, WINDOW_MS = 72*60*60*1000;
function host(url){try{return new URL(url).hostname.toLowerCase().replace(/^www\./,"")}catch{return ""}}
function skip(url, domains){const h=host(url);return (domains||[]).some(d=>h===d||h.endsWith("."+d))}
function parseLead(html) {
  const meta = [...String(html).matchAll(/<meta\b[^>]*(?:property|name)=["'](?:og:description|description)["'][^>]*content=["']([^"']+)["'][^>]*>/gi)].map(m=>m[1])[0] || "";
  const json = [...String(html).matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);
  let articleBody="", description="";
  for(const raw of json){try{const v=JSON.parse(raw);for(const o of (Array.isArray(v)?v:[v])){articleBody ||= o.articleBody||"";description ||= o.description||""}}catch{}}
  const paras=[...String(html).matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].slice(0,3).map(m=>cleanContentText(m[1])).filter(x=>x.length>25);
  return [meta,description,articleBody,...paras].filter(Boolean).join("\n").slice(0,4000);
}
export async function selectiveLeadFetch(items,{fetchImpl=globalThis.fetch,skipFetchDomains=[],maxFetches=MAX_FETCHES,concurrency=CONCURRENCY,timeoutMs=TIMEOUT_MS}={}) {
  const eligible = new Set();
  const now = Date.now();
  for(let i=0;i<items.length;i++){
    const x=items[i], cs=x.contentSignals||{};
    if((cs.leadText||x.desc||"").length>=180 || !x.url && !x.u) continue;
    const gray=!!x.grayZone || !!x.filterTrace?.grayZone || !!x.filterTrace?.action?.includes("gray");
    const ids=[x.canonicalDoP,x.canonicalDirector,x.canonicalFilm].filter(Boolean);
    const duplicate=ids.length && items.some((y,j)=>j!==i && Math.abs((Date.parse(x.pub||x.p||"")||now)-(Date.parse(y.pub||y.p||"")||now))<=WINDOW_MS && ids.some(id=>[y.canonicalDoP,y.canonicalDirector,y.canonicalFilm].includes(id)));
    if(!(gray||duplicate)) continue;
    if(skip(x.url||x.u,skipFetchDomains)){x.leadFetchStatus="skipped";continue}
    eligible.add(i);
  }
  const queue=[...eligible].slice(0,Math.max(0,Math.min(MAX_FETCHES,maxFetches)));
  let cursor=0;
  const worker=async()=>{while(cursor<queue.length){const i=queue[cursor++],x=items[i],url=x.url||x.u,key=normalizeCanonicalUrl(url)||String(url);
    if(cache.has(key)){x.contentSignals={...(x.contentSignals||{}),leadText:cache.get(key)};x.leadFetchStatus="ok";continue}
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),Math.min(TIMEOUT_MS,timeoutMs));
    try{const r=await fetchImpl(url,{signal:controller.signal,headers:{accept:"text/html"}});if(!r.ok)throw new Error("http_"+r.status);const lead=parseLead(await r.text());if(lead.length){cache.set(key,lead);x.contentSignals={...(x.contentSignals||{}),leadText:lead};x.leadFetchStatus="ok"}else x.leadFetchStatus="fallback"}
    catch(e){x.leadFetchStatus=(e.name==="AbortError"||/timeout/i.test(e.message))?"skipped":"fallback"}
    finally{clearTimeout(timer)}
  }};
  await Promise.all(Array.from({length:Math.min(CONCURRENCY,Math.max(1,concurrency),queue.length||1)},worker));
  for(const i of eligible)if(!items[i].leadFetchStatus)items[i].leadFetchStatus="skipped";
  return {attempted:queue.length,eligible:eligible.size,items};
}
