// Runs inside test-film-news.mjs (required deploy suite), with no network or keys.
import assert from "node:assert/strict";
import { filmGate, screen, screenStored, junkUrl } from "../scripts/lib/classify.mjs";
import { judgePress, verdictOf } from "../scripts/lib/press-ai.mjs";
import { extractContentSignals } from "../scripts/lib/content-signals.mjs";
import { compactSignals } from "../scripts/lib/cluster.mjs";
import { newsExclusion } from "../scripts/lib/news-policy.mjs";
import { curateBatch } from "../scripts/curate-news-gemini.mjs";

const criterion = "Site: The Criterion Collection – Current";
const nonPosts = [
  ["Odette Casamayor-Cisneros","current/author/1040-odette-casamayor-cisneros"],
  ["Treasure Island (1969)","films/34930-treasure-island"],
  ["4K Discs","shop/browse?format=4k_ultra_hd&popular=coming-soon"],
  ["Wes Anderson Archive Ringer T-shirt","shop/product/298-wes-anderson-archive-ringer-t-shirt"],
  ["Christina Ricci’s Closet Picks","shop/collection/1047-christina-ricci-s-closet-picks"],
];
for (const [,path] of nonPosts) assert.ok(junkUrl("https://criterion.com/"+path),path);
const essay = {t:"Clint Eastwood Rewrote the American Myth",f:criterion,d:"criterion.com",u:"https://www.criterion.com/current/posts/9382-clint-eastwood-rewrote-the-american-myth"};
assert.equal(junkUrl(essay.u),false);
assert.ok(filmGate(essay).ok);
assert.equal(newsExclusion({...essay,u:"https://example.org/films/34930-treasure-island"}),null);
const workshop = {t:"JIIFF convoca a workshop de dirección de fotografía en soporte fílmico con Robbie Ryan", te:"JIIFF convenes a film photography direction workshop with Robbie Ryan", n:["Robbie Ryan"], d:"latamcinema.com"};
assert.equal(screenStored(workshop).ok,true);
assert.equal(screenStored({...workshop,t:"Taller de fotografía",te:"Film photography workshop with Robbie Ryan"}).ok,false);
const bareHit = {t:"cinematography and editing",d:"youtube.com",u:"https://news.google.com/rss/articles/test"};
assert.equal(screenStored(bareHit).ok,false);
assert.equal(newsExclusion({...bareHit,x:"How we shot the night exteriors on 35mm"}),null);
assert.equal(newsExclusion({t:"Host previews jokes and Oscar nominations for cinematography"}),null);
assert.equal(newsExclusion({t:"撮影監督の同姓同名を見分ける",u:"https://example.org/interview/film"}),null);
for (const [t,x] of [
  ["How we pack our camera department kit: best travel case for videographers",""],
  ["Happy New Year: a director on framing forgiveness","A podcast about compassion in documentaries"],
  ["That's a wrap on 2026","How we lit the final night exterior"],
  ["Rodeo FX Red Band Reel: a breakdown of 20 years of horror VFX",""],
  ["The Wire cast reacts to the lighting breakdown from their photoshoot",""]
]) assert.equal(newsExclusion({t,x}),null,t);
assert.equal(newsExclusion({t:"The Bigamist",u:"https://sabzian.be/text/the-bigamist"}),null);
assert.equal(newsExclusion({t:"The Bigamist",u:"https://sabzian.be/film/the-bigamist",x:"A close reading of Ida Lupino’s staging."}),null);
assert.equal(newsExclusion({t:"Two Welsh winners at ‘Oscars’ ceremony",x:"The film won Best Cinematography."}),null);
assert.equal(newsExclusion({t:"Join us for a colorist workshop",u:"https://coloristsociety.com/Colorist-Mixer/"}),null);
assert.equal(newsExclusion({t:"How hotel bookings affect location shooting during ski season"}),null);
assert.equal(newsExclusion({t:"Oscar winner on lighting a feature film: the year's top stories"}),null);
assert.equal(newsExclusion({t:"Most-watched primetime telecasts: how the World Cup camera team shot the final"}),null);
assert.equal(newsExclusion({t:"Oscar winner joins new World Cup documentary"}),null);
const baftaWire = {t:"‘Hamnet’ eyes BAFTAs glory over ‘One Battle’, ‘Sinners’",u:"https://manilastandard.net/showbiz/hamnet-eyes-baftas-glory-over-one-battle-sinners"};
assert.equal(newsExclusion({...baftaWire,p:"2026-02-22T11:56:00Z"}),null);
assert.equal(filmGate({...baftaWire,p:"2027-01-01T05:43:06Z",ai:{k:1,p:"festivals"}}).why,"stale_awards_report");
const sectionHit = {t:"SQIFF",d:"lwlies.com",u:"https://news.google.com/rss/articles/test",f:"Site: Little White Lies"};
assert.equal(filmGate(sectionHit).why,"not_article");
assert.equal(newsExclusion({...sectionHit,t:"SQIFF: How we photographed the documentary"}),null);
const mixedAwards = {t:"5 burning questions for the 2027 Critics Choice Awards: Will ‘You Can See Everything’ beach ‘The Odyssey’? Is a ‘Furious’ upset brewing among TV dramas?",d:"goldderby.com",u:"https://www.goldderby.com/tv/2027/critics-choice-analysis/",f:"Awards: Critics Choice"};
assert.equal(filmGate(mixedAwards).pillar,"festivals");
assert.equal(filmGate({...mixedAwards,t:"How to watch the Critics Choice Awards nominations for ‘The Odyssey’"}).ok,false);
for(const [t,u] of [
  ["La Bola Negra leads Goya Awards nominations","https://deadline.com/film/goya"],
  ["Shooting a documentary about Goya","https://www.europeantour.com/dpworld-tour/article/goya"],
  ["World Festival of Animated Film Varna announces jury for 2027","https://www.awn.com/event/varna"],
  ["Macro LED light: breakdown of a night exterior","https://nofilmschool.com/mini-macro-photography-led-light"],
  ["Revamp your portfolio workshop: lighting breakdown","https://example.org/portfolio"]
]) assert.equal(newsExclusion({t,u}),null,t);
assert.equal(filmGate({t:"See The Real-Life Images That Inspired Lukas Dhont’s ‘Coward’",d:"deadline.com"}).pillar,"craft");
assert.equal(filmGate({t:"The Second Feature Problem (and How Vivian Kerr Solved It)",d:"nofilmschool.com",x:"Independent filmmaker Vivian Kerr finished her debut feature and moved on to her next film."}).pillar,"production");
assert.equal(filmGate({t:"The second feature problem",d:"example.org",x:"A software developer explains version control."}).ok,false);
assert.equal(newsExclusion({t:"How we edited the Criterion Channel Teaser",x:"An interview with the film editor."}),null);
const spam = [
  ["Great Directors, First Features | Criterion Channel Teaser","youtube.com","watch?v=example","CRITERION","commercial_promo","Start watching the new collection on the Criterion Channel now."],
  ["Goya makes Madeira return","europeantour.com","dpworld-tour/article/goya-makes-madeira-return","Awards: Goya","unrelated_namesake"],
  ["World Festival of Animated Film Varna 2027","awn.com","event/world-festival-animated-film-varna-2027","awn","not_article"],
  ["Revamp your Portfolio Workshop","productiondesignerscollective.org","revamp-your-portfolio-workshop/","design","portfolio_or_social","Our member directory attracts interest worldwide."],
  ["Could This Tiny Macro LED Light Help You Better Illuminate Your Up-Close-and-Personal Shots?","nofilmschool.com","smallrig-rm-06b-mini-macro-photography-led-light","no-film-school","product_listing"],
  ["Woody Allen Rejects Idea He Married His Daughter, Explains His ‘Nastiness’ in Wild Interview","variety.com","film/news/celebrity","variety","celebrity_gossip"],
  ["From meeting two Oscar winners to fish shopping with Nobu to watching Shah Rukh Khan's King at 4.30am: My wildly entertaining 2026 in the UAE","gulfnews.com","year-in-review","Awards","insufficient_film_context"],
  ["Matthew McConaughey, actor, Oscar winner, and Christian: the Cheek’s top stories","theothercheek.com.au","matthew-mcconaughey-actor-oscar-winner-and-christian-the-cheeks-top-stories/","Awards: Actor Awards","insufficient_film_context"],
  ["The 100 Most-Watched Primetime Telecasts of 2026: Football, World Cup, Oscars — Plus So Many ‘Tracker’ and ‘Marshals’ Episodes","variety.com","2026/tv/news/most-watched-primetime-telecasts-1234567/","Awards","list_filler"],
  ["Join us in 2027 for another round of Colorist Mixers!","coloristsociety.com","Colorist-Mixer/","craft","not_article"],
  ["Park City’s bookings dip without Sundance as winter sports take the lead role","townlift.com","lodging","festival","insufficient_film_context"],
  ["The Bigamist","sabzian.be","film/the-bigamist","Site: Sabzian","not_article"],
  ["Portugal wins 16 “Oscars” of world tourism","theportugalnews.com","tourism","Awards: Oscars","insufficient_film_context"],
  ["Two Welsh winners at 'Oscars' ceremony | Western Mail - newspaper","magzter.com","welsh","Awards: Oscars","insufficient_film_context"],
  ["A Case for This Pelican Protector Carry-On Being the Best Travel Case for Videographers","nofilmschool.com","pelican-case","gear","product_listing","Cameras, lenses, and lights are intricate machines."],
  ["The Wire Cast Reacts After White Woman Calls Cops on Their Photoshoot","variety.com","tv/news/incident","variety","celebrity_gossip"],
  ["Ring in the New Year with The Power of Forgiveness","rogerebert.com","chazs-blog/podcast","film","insufficient_film_context","Her podcast appearance about the power of forgiveness and compassion."],
  ["That's a wrap on 2026 🎬 🍾 👋","youtube.com","shorts/example","TIFF","portfolio_or_social","For more about the Toronto International Film Festival and our programming, visit our site."],
  ["Rodeo FX's Red Band Reel Packs In 20 Years of Horror VFX","awn.com","news/red-band-reel","film","portfolio_or_social"],
  ["撮影監督・若林優の人物像に迫る代表作や最新出演情報、同姓同名を見分けるポイント","example.org","soccer/wakabayashiyuu","search","unrelated_namesake"],
  ["Nikki Glaser hints at Taylor Swift and Tom Cruise jokes during 2027 Golden Globes","ew.com","golden-globes-jokes","Awards: Golden Globes","celebrity_gossip"],
  ...nonPosts.map(([t,path])=>[t,"criterion.com",path,criterion,"not_article"]),
  ["Golden Globes - News on Date, Nominations and Hosts - The Mirror - Page 14","mirror.co.uk","all-about/the-golden-globes/?pageNumber=14","Awards: Golden Globes","not_article"],
  ["La dérive","sabzian.be","event/la-d%C3%A9rive","Site: Sabzian","not_article"],
  ["Ken Jacobs Travelogue","sabzian.be","index.php/event/ken-jacobs-travelogue?x=2","Site: Sabzian","not_article"],
  ["Paula Delsol","sabzian.be","director/paula-delsol","Site: Sabzian","not_article"],
  ["Paula Delsol","sabzian.be","index.php/director/paula-delsol/?page=2","Site: Sabzian","not_article"],
  ["Index of /wp-includes/pomo/","sensesofcinema.com","wp-includes/pomo/","Site: Senses of Cinema","not_article"],
  ["United Way of Sheboygan County Now Accepting 2027 Spirit Award Nominations","seehafernews.com","spirit-award-nominations","Awards: Spirit Awards","unrelated_namesake"],
  ["Spirit Awards celebrate local United Way volunteers","example.org","awards","Awards: Spirit Awards","unrelated_namesake"],
  ["Flatpack Festival","lwlies.com","flatpack-festival","Site: Little White Lies","not_article"],
  ["Long Read","lwlies.com","long-read/p8","Site: Little White Lies","not_article"],
  ["Edge of Frame","lwlies.com","edge-of-frame","Site: Little White Lies","not_article"],
  ["Why Indie Filmmakers Keep Going Back to the Casino","moviemaker.com","why-casino","moviemaker","gambling_filler"],
  ["How Movies Explain Casino Games Without Stopping the Story","moviemaker.com","casino-games","moviemaker","gambling_filler"],
  ["Hollywood Megadeals Soared in 2026. What’s Next for Media and Entertainment M&A?","thewrap.com","deals","thewrap-movies","corporate_finance"],
  ["Media M&A’s Next Puzzle: In 2027, All Eyes Will Be On Netflix And Comcast","deadline.com","deals","deadline-film","corporate_finance"],
  ["BondIt Media Capital Closes $50 Million Credit Facility With East West Bank","deadline.com","bank","deadline-film","corporate_finance"],
  ["SmallRig RM 06B Macro Photography LED Light","nofilmschool.com","led","no-film-school","product_listing","Ideal for macro image capture, this kit delivers powerful lighting."],
  ["SHAPE Dry Camera Bag (36L)","nofilmschool.com","shape-dry-camera-bag-36l","no-film-school","product_listing",'Keep your video camera measuring up to 20" in length protected when you\'re on the go in this 36L Dry Camera Bag from SHAPE. It offers organized storage for accessories.'],
].map(([t,d,path,f,reason,x=""])=>({ t,d,u:"https://www."+d+"/"+path,f,reason,x }));
const bag = spam.find(item => item.t === "SHAPE Dry Camera Bag (36L)");
assert.equal(newsExclusion({ t:bag.t, contentSignals:{ leadText:bag.x } })?.code, "product_listing");
assert.equal(newsExclusion({ t:bag.t }), null);
assert.equal(newsExclusion({ t:"Inside a cinematographer’s camera bag on set", x:bag.x }), null);
assert.equal(newsExclusion({ t:"Camera bag field test in the rain", x:bag.x }), null);
for (const u of ["https://www.mirror.co.uk/all-about/the-golden-globes/?pageNumber=14","https://mirror.co.uk/all-about/the-golden-globes","https://sabzian.be/director/paula-delsol","https://www.sensesofcinema.com/wp-includes/pomo/"]) assert.ok(junkUrl(u),u);
assert.equal(newsExclusion({title:"Index of /uploads/",url:"https://example.org/uploads/"})?.code,"not_article");
for (const u of ["https://www.mirror.co.uk/film/golden-globes-nominations-12345678?pageNumber=2","https://example.org/all-about/cinematography/","https://sabzian.be/text/paula-delsol","https://sabzian.be/index.php/screening-room/interview-with-peter-watkins","https://example.org/director/paula-delsol","https://www.sensesofcinema.com/2026/feature-articles/paula-delsol/"]) {
  assert.equal(junkUrl(u),false,u);
  assert.equal(newsExclusion({t:"Paula Delsol",u}),null,u);
}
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
  ["Awards: Spirit Awards","Bushwick Actor Juan Collado Stars in Spirit Award Nominee"],
  ["Awards: Spirit Awards","Film Independent Spirit Awards announce nominations"],
  ["Awards: Spirit Awards","Documentary about United Way volunteers wins a Spirit Award"],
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
assert.ok(junkUrl("https://lwlies.com/reviews/p12/?ref=feed"));
assert.ok(filmGate({t:"The AI List",u:"https://www.lwlies.com/long-read/the-ai-list",d:"lwlies.com",f:"Site: Little White Lies"}).ok);
for (const u of ["https://www.lwlies.com/reviews/p8-film-review","https://example.org/long-read/p8"]) {
  assert.equal(newsExclusion({t:"Long Read",u}),null,u);
}
assert.equal(newsExclusion({t:"A short essay",u:"https://www.lwlies.com/a-short-essay",x:"An in-depth essay about film."}),null);
for(const title of ["CAPRICORN (Sun, Moon, Asc)","Behind the scenes in the studio for our new track","Wedding Cinematography #shorts","Kyle Sandilands Radioinfo Interview"]) {
  assert.equal(screen({title,trust:"core",names:["Kyle Sandilands"]}).ok,false,title);
}
// A Google News making-of search for The Pitt returned a private wedding video.
for (const title of [
  "HIndu Wedding Full Video | #WeddingCinematography #BangladeshiWedding #SpecialMoments",
  "Wedding Full Video | Cinematography",
  "A & B | #WeddingCinematography",
  "Wedding day | #wedding_videography",
]) {
  const video = {t:title, f:"Making: The Pitt", v:"gnews", m:"v", d:"youtube.com"};
  assert.equal(screen({title, feed:video.f, trust:"film"}).code, "portfolio_or_social", title);
  assert.equal(screenStored({...video, aiLane:"rejected", aiExclusion:"social_clip"}).ok, false, title);
  assert.equal(filmGate({...video, ai:{k:1,p:"craft"}}).ok, false, title);
}
for (const title of ["How we lit a wedding scene | #WeddingCinematography", "Wedding full video lighting breakdown", "Cinematographer on shooting Monsoon Wedding"]) {
  assert.ok(screen({title, trust:"core"}).ok, title);
}
// A watchlist name in a show title or host credit is not evidence of a DoP interview.
for (const [show, name, title, description] of [
  ["1517715529", "Chris Teague", "Jack Nerad & Chris Teague test the 2027 Subaru WRX Base", "America on the Road"],
  ["791671205", "Chris Teague", "LA Catholic Morning with Chris Teague", "Another guest on the film Jimmy. Chris Teague on Prayer Breakfast"],
  ["1439071126", "Ben Davis", "Blind Ranking Christmas Movies", "Ben Davis & Kelly K Show"],
  ["1171005292", "Michael Chapman", "Spinal Surgery Before IVF", "The IVF Journey with Dr Michael Chapman"],
  ["1412469278", "J Stevens", "Light of Advent", "Meditation with Sean J Stevens"],
  ["1788550490", "Michael Marshall", "Grievance studies", "Michael Marshall and Cecil Cicirello"]
]) {
  const url = `https://podcasts.apple.com/us/podcast/episode/id${show}?i=123`;
  const episode = { t:title, x:description, u:url, n:[name], v:"itunes", m:"a", k:"Podcast" };
  assert.equal(screenStored(episode).code, "unrelated_namesake", title);
  assert.equal(filmGate(episode).ok, false, title);
  assert.equal(screen({title, desc:description, url, names:[name]}).ok, false, title);
  assert.equal(newsExclusion({...episode, t:"Cinematographer " + name + " on lighting a night exterior"}), null);
  assert.equal(newsExclusion({...episode, u:"https://example.org/id" + show}), null);
}
assert.ok(screenStored({t:"Wild Horse Nine with Ben Davis, BSC", x:"Frame & Reference Podcast", n:["Ben Davis"], v:"itunes", u:"https://podcasts.apple.com/us/podcast/interview/id12345?i=1439071126"}).ok);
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
console.log("News policy: exclusions, legitimate reporting, link evidence and AI guards passed");
