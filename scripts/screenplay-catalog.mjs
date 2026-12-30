// Compile a reader catalogue without downloading or republishing scripts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.resolve(process.argv[2] || "data");
const read = (name, fallback = {}) => {
  const file = path.join(dir, name + ".json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback;
};
const config = name => JSON.parse(fs.readFileSync(path.join(root,"config",name+".json"),"utf8"));
const registry = config("screenplay-catalog"), prior = read("screenplays");
const key = s => String(s || "").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase()
  .replace(/\s*\((?:\d{4} )?(?:american )?film\)$/i,"").replace(/['’]/g,"").replace(/&/g,"and").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const array = v => Array.isArray(v) ? v : v ? [v] : [];
const urlOK = s => { try { return /^https?:$/.test(new URL(s).protocol); } catch { return false; } };
const roster = new Map((read("watchlist").names || []).map(w=>[w.id,w.name]));
const names = new Map([...roster.values()].map(n=>[key(n),n]));
const index = new Map(), byId = new Map();
function record(f, year, tag, award) {
  const title = f.t || f.title || f.film, k = key(title);
  if (!k) return;
  const imdb = f.im || f.imdb || f.imdbId;
  const y = +(f.y || f.year || (f.wp || "").match(/\((\d{4}) /)?.[1] || year || 0);
  const list = index.get(k) || [];
  let m = (imdb && byId.get(imdb)) || list.find(x=>x.year===y && !(imdb && x.imdbId && x.imdbId!==imdb));
  if (!m) m = {title,year:y,tags:new Set(),awards:[]};
  if (!list.includes(m)) list.push(m);
  index.set(k,list);
  if (imdb) { m.imdbId = imdb; byId.set(imdb,m); }
  m.director ||= array(f.dir).join(", ");
  m.posterPath ||= f.img;
  const dop = array(f.dop || f.cinematographer);
  const tracked = dop.map(n=>names.get(key(n))).find(Boolean);
  if (tracked && (!m.dop || key(m.dop)===key(tracked))) { m.tags.add("watchlist-dop"); m.dop = tracked; }
  m.dop ||= dop[0];
  if (tag) m.tags.add(tag);
  if (award) m.awards.push(award);
  const gross = String(f.gro || "").replace(/,/g,"").match(/^(?:US)?\$\s*([\d.]+)\s*(million|billion|m\b|b\b)?/i);
  if (gross && +gross[1] * (/^b/i.test(gross[2]) ? 1e9 : gross[2] ? 1e6 : 1) >= 5e7 ||
      Number(f.revenue)>=5e7 || array(f.cats).some(c=>/^box-?office$/i.test(c))) m.tags.add("box-office");
}
for (const f of Object.values(read("film-metadata").films || {})) record(f);
const rel = read("releases");
for (const f of [...rel.thr||[],...rel.vod||[],...rel.disc||[]]) record(f);
for (const [id,p] of Object.entries(read("dop-profiles").profiles || {})) {
  if (roster.has(id)) for (const [t,y] of p.f || []) if (t && y) record({t,y,dop:roster.get(id)});
}
const fest = read("festivals");
for (const e of [...fest.festivals||[],...fest.announced||[],...fest.upcoming||[],...config("festival-nominations").announcements]) {
  if (e.media === "TV") continue;
  const tag = e.tier && e.tier!=="awards" ? "festival":"awards";
  const year = e.filmYear || e.year - (tag==="awards" && (!e.start || +e.start.slice(5,7)<5) ? 1:0);
  for (const f of e.films || []) record(f,year,tag);
  for (const c of e.cats || e.categories || []) {
    const category = c.a || c.name || "";
    const writing = /screen\s?play|best script|best writing|best scenari[oó]/i.test(category) && !/short film|series|television/i.test(category);
    for (const n of c.n || c.nominees || []) {
      const award = writing && !/shortlist|longlist/i.test(c.stage || e.stage || e.nominationStage || "") ?
        {award:e.short || e.name || e.edition || e.id,category,year:e.year,won:[true,1].includes(n.w ?? n.winner)} : null;
      record(n,year,tag,award);
    }
  }
}
function match(title,year,imdb,season=false) {
  if (imdb && byId.has(imdb)) return byId.get(imdb);
  const all = (index.get(key(title))||[]).filter(x=>!imdb || !x.imdbId || x.imdbId===imdb);
  const exact = all.filter(x=>x.year===year);
  const near = exact.length ? exact : all.filter(x=>!year || season && Math.abs(x.year-year)<=1);
  return near.length===1 ? near[0] : null;
}
const entries = new Map();
for (const [title,year] of Object.entries(registry.worldwide)) record({title,year},year,"box-office");
for (const [kind,films] of Object.entries(registry.oscars)) {
  for (const [title,year] of Object.entries(films)) {
    const ceremony = year + (["Crash","The Hurt Locker","Casablanca"].includes(title)?2:1);
    record({title,year},year,"awards",{award:"Academy Awards",category:"Best "+kind+" Screenplay",year:ceremony,won:true});
  }
}
function add(x) {
  if (!urlOK(x.primaryUrl) || x.status==="expired" || !key(x.title)) return;
  const tv = x.mediaType==="series";
  const m = !tv && match(x.title,x.year,x.imdbId,!!x.roundup);
  const year = m?.year || x.year || null;
  const tags = new Set((x.tags || []).filter(t=>!["box-office","watchlist-dop","screenplay-award"].includes(t)));
  for (const t of m?.tags || []) tags.add(t);
  const dop = x.dop || m?.dop;
  if (names.has(key(dop))) tags.add("watchlist-dop");
  
  const k = [tv?"tv":"film",key(x.title),year,tv?key(x.episodeLabel):""].join("|");
  const prev = entries.get(k);
  const awards = new Map();
  for (const a of [...prev?.screenplayAwards||[],...x.screenplayAwards||[],...m?.awards||[]]) {
    const id = [a.award,a.category,a.year].join("|");
    if (!awards.has(id) || a.won) awards.set(id,a);
  }
  const screenplayAwards = [...awards.values()].sort((a,b)=>Number(b.won)-Number(a.won));
  if (screenplayAwards.length) tags.add("screenplay-award");
  const alternateLinks = [];
  const best = prev && (prev.linkType==="pdf" || x.linkType!=="pdf" && (!x.roundup || x.accessType==="login-required" && prev.accessType==="public")) ? prev:x;
  for (const a of [prev,x,...prev?.alternateLinks||[],...x.alternateLinks||[]]) {
    if (!a) continue;
    const url = a.primaryUrl || a.url;
    if (urlOK(url) && url!==best.primaryUrl && !alternateLinks.some(b=>b.url===url))
      alternateLinks.push({url,label:a.sourceName || a.label,accessType:a.accessType});
  }
  entries.set(k,{...prev,...x,...best,year,mediaType:tv?"series":"film",primaryUrl:best.primaryUrl,
    tags:[...new Set([...prev?.tags||[],...tags])],screenplayAwards,alternateLinks,
    roundup:x.roundup || prev?.roundup,sourceName:best.sourceName,
    writers:x.writers?.length?x.writers:prev?.writers||[],director:x.director||prev?.director||m?.director||null,
    imdbId:x.imdbId||prev?.imdbId||m?.imdbId||null,posterPath:x.posterPath||prev?.posterPath||m?.posterPath||null,
    dop:dop||prev?.dop||null});
}
const verified = new Map();
function pdf(x) {
  if (x.pdfStatus!=="live" || !urlOK(x.originalPdfUrl)) return;
  verified.set(x.originalPdfUrl,x);
}
for (const x of prior.items || []) {
  if (x.originalPdfUrl && !x.primaryUrl) { pdf(x); continue; }
  if (x.linkType==="pdf" && x.pdfStatus==="live") verified.set(x.primaryUrl,x);
  add({...x,title:String(x.title||"").replace(/^[‘“]|[’'”]:\s*$/g,"")});
}
for (const x of read("screenplays-pdf").items || []) pdf(x);
const curated = new Set();
for (const x of [...registry.links,...registry.archives]) {
  curated.add(x.url);
  const roundup = !x.source;
  const sourceName = x.source || (x.url.includes("scriptslug.com")?"Script Slug":new URL(x.url).hostname.replace(/^www\./,""));
  const direct = x.pdf || verified.has(x.url);
  
  add({title:x.title,year:x.year || registry.season,primaryUrl:x.url,sourceName,
    sourceUrl:roundup?registry.roundup:x.url,roundup:roundup?registry.roundup:undefined,
    linkType:direct?"pdf":/\.pdf$/i.test(x.url)?"source":"page",accessType:x.login?"login-required":"public",
    pdfStatus:direct?"live":undefined,draftInfo:roundup?"FYC":null});
}
for (const [url,x] of verified) {
  if (curated.has(url) || !x.originalPdfUrl) continue;
  const m = match(x.title,x.year);
  if (x.mediaType!=="series" && !m?.tags.size && !x.draftInfo?.includes("FYC")) continue;
  add({...x,primaryUrl:url,linkType:"pdf",writers:x.writersFromSource||[]});
}
// Archive pages use their own reader URLs. Do not turn HTML URLs into PDF guesses.
const counts = {};
if (process.argv.includes("--discover")) {
  const pages = [
    ["IMSDb","https://imsdb.com/all-scripts.html"],
    ["Script Slug","https://www.scriptslug.com/scripts/format/film"],
    ["The Script Lab","https://thescriptlab.com/screenplay-library/"],
    ["The Playlist",registry.roundup],
  ];
  for (const [sourceName,base] of pages) {
    counts[sourceName]=0;
    try {
      const res = await fetch(base,{signal:AbortSignal.timeout(15000)});
      if (!res.ok) continue;
      const html = await res.text();
      for (const a of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        let u;
        try { u = new URL(a[1].replace(/&amp;/g,"&"),base); } catch { continue; }
        if (u.protocol!=="https:" || curated.has(u.href)) continue;
        let title = a[2].replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").replace(/&#(?:39|8217);/g,"'").replace(/\s+/g," ").trim();
        let year;
        if (sourceName==="The Playlist") {
          if (!/^[“"].+[”"]$/.test(title) || !registry.links.some(l=>new URL(l.url).hostname===u.hostname)) continue;
          title=title.slice(1,-1); year=registry.season;
        } else {
          if (u.hostname!==new URL(base).hostname) continue;
          if (sourceName==="IMSDb") {
            if (!/^\/Movie%20Scripts\/.+%20Script\.html$/i.test(u.pathname)) continue;
            title=title.replace(/^(.*), (The|An|A)$/i,"$2 $1");
          } else if (sourceName==="Script Slug") {
            const slug=u.pathname.match(/^\/script\/(.+)-(\d{4})\/?$/);
            if (!slug) continue;
            title=slug[1].replace(/-/g," "); year=+slug[2];
          } else if (!/^\/(?:property|screenplay)\/[^/]+\/?$/.test(u.pathname)) continue;
        }
        const m=match(title,year,null,sourceName==="The Playlist");
        if (!m?.tags.size) continue;
        add({title:m.title.replace(/\s*\((?:\d{4} )?film\)$/i,""),year:m.year,primaryUrl:u.href,sourceName,
          sourceUrl:base,linkType:"page",accessType:sourceName==="The Script Lab"?"login-required":"public"});
        counts[sourceName]++;
      }
    } catch (err) { console.warn(sourceName,err.message); }
  }
}
const items = [...entries.values()];
const films = items.filter(x=>x.mediaType==="film").length;
const meta = {...prior.meta,generatedAt:process.argv.includes("--discover") ? new Date().toISOString() : prior.generatedAt || prior.meta?.generatedAt || new Date().toISOString(),
  total:items.length,films,series:items.length-films,discovered:process.argv.includes("--discover")?counts:prior.meta?.discovered};
console.log("Screenplays",items.length,"films",films,"series",meta.series,"new source matches",counts);
if (!process.argv.includes("--dry-run")) fs.writeFileSync(path.join(dir,"screenplays.json"),JSON.stringify({v:2,meta,items})+"\n");
