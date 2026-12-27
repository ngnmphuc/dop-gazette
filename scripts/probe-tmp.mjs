const T=process.env.GH_TOKEN;
const show=(n,x)=>console.log("=== "+n+"\n"+(typeof x==="string"?x:JSON.stringify(x)).slice(0,6000));
const go=async(n,u,o)=>{try{const r=await fetch(u,{...o,signal:AbortSignal.timeout(60000)});const t=await r.text();show(n+" "+r.status,t);return t}catch(e){show(n,"ERR "+e.message)}};
const cat=await go("models catalog","https://models.github.ai/catalog/models",{headers:{authorization:"Bearer "+T}});
try{show("ids",JSON.parse(cat).map(m=>m.id+":"+m.rate_limit_tier).join(" "))}catch{}
for(const m of ["openai/gpt-4.1","openai/gpt-4.1-mini","openai/gpt-4o"])await go("chat "+m,"https://models.github.ai/inference/chat/completions",{method:"POST",headers:{authorization:"Bearer "+T,"content-type":"application/json"},body:JSON.stringify({model:m,messages:[{role:"user",content:"Reply with the JSON {\"ok\":true}"}]})});
const jw=(q,v)=>fetch("https://apis.justwatch.com/graphql",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({query:q,variables:v})}).then(r=>r.text()).catch(e=>"ERR "+e.message);
show("offer type",await jw('{__type(name:"Offer"){fields{name type{name kind ofType{name}}}}}'));
const F="monetizationType presentationType dateCreated availableTo availableFromTime standardWebURL package{clearName}";
for(const f of F.split(" ").slice(2,5))show("field "+f,(await jw(`query{popularTitles(country:US,first:1,filter:{searchQuery:"Artificial"}){edges{node{id objectType content(country:US,language:en){title} offers(country:US,platform:WEB){monetizationType ${f} package{clearName}}}}}}`)).slice(0,900));
show("film",await jw(`query{popularTitles(country:US,first:3,filter:{searchQuery:"Artificial",objectTypes:[MOVIE]}){edges{node{id content(country:US,language:en){title originalReleaseYear originalReleaseDate externalIds{imdbId} upcomingReleases{releaseDate label package{clearName}} credits{role name}}}}}}`));
show("show",await jw(`query{popularTitles(country:US,first:1,filter:{searchQuery:"Severance",objectTypes:[SHOW]}){edges{node{id ... on Show{totalSeasonCount seasons{content(country:US,language:en){seasonNumber originalReleaseDate posterUrl scoring{imdbScore tomatoMeter}}}} content(country:US,language:en){title runtime scoring{imdbScore tomatoMeter} credits{role name} externalIds{imdbId}} offers(country:US,platform:WEB){monetizationType standardWebURL package{clearName}}}}}}`));
