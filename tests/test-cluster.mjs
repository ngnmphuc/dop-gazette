// Regression tests for story clustering (scripts/lib/cluster.mjs), republisher copies and low-quality stories
// node tests/test-cluster.mjs
import fs from "node:fs";
import path from "node:path";
import { clusterStories, compactSignals, shingleHashes } from "../scripts/lib/cluster.mjs";
import { titleKey } from "../scripts/lib/util.mjs";
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
let fail = 0;
const check = (ok, what) => { console.log((ok ? "  ok   " : "  FAIL ") + what); if (!ok) fail++; };
const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "config/gather.json"), "utf8"));
const SY = new RegExp(cfg.syndication.sourcePattern);
const synd = (x) => cfg.syndication.domains.some((b) => x.d === b || x.d.endsWith("." + b)) || SY.test(x.s);
const now = Date.parse("2026-12-05T00:00:00Z");
const st = (id, t, s, d, extra = {}) => ({ id, t, s, d, v: "rss", p: "2026-12-04T06:00:00Z", at: "2026-12-04T07:00:00Z", ...extra });
// A year describes the project, not the publication date or its identity.
{
  const crew = { canonicalDoP: "same-dp", canonicalDirector: "same-director" };
  const pair = (a, b, extra = {}) => {
    const rows = [a, b].map(({ t, ...rest }, i) => st("project" + i, t, "Outlet " + i, i + ".example",
      { ...crew, ...extra, u: "https://" + i + ".example/story", ...rest }));
    clusterStories(rows, now);
    return rows;
  };
  const separate = (a, b, label, extra) => {
    const rows = pair(a, b, extra);
    check(rows.every(x => !x.cl && !x.cr && !x.relatedCoverage && !x.filterTrace?.clusterReason), label);
  };
  separate({ t: "River Glass (2025) in cold light", canonicalFilm: "river glass" },
    { t: "The Last Orchard (2026) in close-up", canonicalFilm: "the last orchard" },
    "different films and years with the same DoP and director are independent");
  separate({ t: 'Ari Wegner begins shooting "River Glass" with Jane Campion in 2031' },
    { t: 'Ari Wegner begins shooting "The Orchard" with Jane Campion in 2031' },
    "shared shooting event and names cannot bypass conflicting quoted films");
  separate({ t: "The next film starts shooting in 2030" }, { t: "Production will begin in 2031" },
    "untitled productions with conflicting years stay apart");
  separate({ t: "A Paris diary from 2031" }, { t: "Looking back on 2031" }, "a shared year alone is insufficient");
  separate({ t: "The next film begins shooting" }, { t: "Production starts on a biopic" },
    "untitled projects need corroboration beyond two generic production cues");
  separate({ t: "Shooting ‘River Glass’ in 2030" }, { t: "Production of ‘River Glass’ in 2031" },
    "the same quoted film does not erase contradictory dates");
  separate({ t: "Shooting ‘River Glass’ outdoors", k: "BTS" }, { t: "Shooting ‘River Glass’ with primes", k: "Analysis" },
    "independent case studies survive a shared quoted title");
  separate({ t: "Case study: shooting ‘River Glass’ in 2031" }, { t: "Interview: shooting ‘River Glass’ in 2031" },
    "a case study and interview remain separate without category metadata");
  separate({ t: "Interview with ‘La Gradiva’ Director, Marine Atlan", m: "a" },
    { t: 'Interview: Marine Atlan on Capturing the Pulse in "La Gradiva"', m: "t" },
    "different podcast and text interviews about the same film survive");
  separate({ t: "Go Into The Story Interview (Part 2): Jordan Santacana" },
    { t: "Go Into The Story Interview (Part 3): Jordan Santacana" }, "different interview installments survive");
  separate({ t: "‘Coward’ Director Lukas Dhont on keeping queer stories alive", k: "Interview" },
    { t: "‘Coward’ Review: Belgian soldiers find love" }, "a reused introduction does not merge an interview and review",
    { contentSignals: { leadText: "A shared introduction about one word titles and the director's work." } });
  separate({ t: "London interview on shooting night scenes" }, { t: "London interview on shooting daylight" },
    "a city, year and crew are not evidence of the same interview", { contentSignals: { leadText: "In 2031" } });
  separate({ t: "Shooting River Glass in 2031" }, { t: "Shooting The Orchard in 2031" },
    "missing film metadata does not imply two unnamed production announcements");
  separate({ t: "Interview: lighting ‘River Glass’", contentSignals: { outboundUrls: ["https://1.example/story"] } },
    { t: "Case study: lens choices for ‘River Glass’" }, "a link to another feature does not make it a copy");
  separate({ t: "River Glass shoot in 2032", canonicalFilm: "River Glass" }, { t: "The next film shoots in 2032" },
    "a partially identified project is not an untitled pair");
  separate({ t: "The next film enters production in 2032" }, { t: "Production design on a biopic in 2032" },
    "the word production alone is not a shooting schedule");
  const repaired = pair({ t: "River Glass (2025)", canonicalFilm: "river glass" },
    { t: "The Orchard (2026)", canonicalFilm: "the orchard" }, {
      cl: "cproject0", clv: 2, relatedCoverage: [{ url: "https://stale.example/" }],
      filterTrace: { lane: "main_craft", action: "merged", clusterKey: "cproject0", clusterReason: "project_collab_cluster" }
    });
  check(repaired.every(x => !x.cl && !x.relatedCoverage && !x.filterTrace.clusterKey && !x.filterTrace.clusterReason &&
    x.filterTrace.action === "accept" && x.filterTrace.lane === "main_craft"), "reclustering removes stale traces and keeps editorial metadata");
  for (const year of [2025, 2028, 2042]) {
    const rows = pair({ t: "Camera team to shoot ‘River Glass’ in " + year },
      { t: "Production begins on River Glass in " + year, canonicalFilm: "River-Glass" });
    check(rows.every(x => x.cl && x.filterTrace.clusterReason === "project_collab_cluster"),
      "same named production still matches in " + year);
    const unnamed = pair({ t: "Biopic to shoot in " + year }, { t: "Production begins on the next film in " + year });
    check(unnamed.every(x => x.cl && x.filterTrace.clusterReason === "project_collab_cluster"),
      "corroborated production schedule still matches in " + year);
  }
}
// A channel repeats its boilerplate across distinct clips, including Shorts.
{
  const clip = (id, title, url) => st(id, title, "Frame & Reference Podcast", "youtube.com", {
    m: "v", v: "yt", u: url, contentSignals: { shingleHashes: [100, 101, 102, 103, 104] }
  });
  const clips = [
    clip("lut", "Linus Sandgren on Creative LUTs", "https://www.youtube.com/shorts/5U8Yk4UgFUM"),
    clip("light", "Using PixelBrutes on Dune 3", "https://www.youtube.com/shorts/oTTeVV1DP50"),
    clip("blender", "Linus Sandgren on using Blender on Dune 3", "https://www.youtube.com/shorts/Nlv_hVAJM_E")
  ];
  clusterStories(clips, now);
  check(clips.every(x => !x.cl), "distinct clips survive a shared channel description");
  const copy = clip("copy", "Creative LUTs with Linus Sandgren", "https://youtu.be/5U8Yk4UgFUM");
  clusterStories([...clips, copy], now);
  check(copy.cl && copy.cl === clips[0].cl && !clips[1].cl && !clips[2].cl, "the same upload via a short URL still clusters without hiding other clips");
}
// The real pair from 4 Dec 2026: the MSN copy and The Hollywood Reporter's own story
const msn = st("f000000000a", "Jörgen Persson Dead: 'Pelle the Conqueror' Cinematographer Was 90", "Hollywood Reporter on MSN", "msn.com", { v: "bing" });
const thr = st("f000000000b", "Jörgen Persson, Cinematographer on ‘Pelle the Conqueror,’ ‘A Swedish Love Story’ and ‘Elvira Madigan,’ Dies at 90", "The Hollywood Reporter", "hollywoodreporter.com");
check(synd(msn) && !synd(thr), "the MSN copy is a republisher copy, The Hollywood Reporter is not");
for (const [s, d] of [["Variety on MSN", "msn.com"], ["Yahoo Tech", "tech.yahoo.com"], ["Deadline via Yahoo", "yahoo.com"], ["Flipboard", "flipboard.com"]]) check(synd({ s, d }), "republisher: " + s);
check(!synd({ s: "The ASC", d: "theasc.com" }) && !synd({ s: "MSNBC", d: "msnbc.com" }), "original outlets are not republishers (The ASC, MSNBC)");
// Different wording, same event: grouped (dead = dies), with the MSN copy marked so it never takes part
const L = [{ ...msn, synd: 1 }, thr, st("f000000000c", "Swedish cinematographer Jörgen Persson dies at 90", "Variety", "variety.com"), st("f000000000d", "New LED panel from Aputure announced", "CineD", "cined.com")];
clusterStories(L, now, 72, (x) => (x.s === "The Hollywood Reporter" ? 1 : 3));
check(L[1].cl && L[1].cl === L[2].cl, "‘Dies at 90’ and ‘dies at 90’ headlines with the same name are one cluster");
check(!L[0].cl, "the republisher copy is left out of clusters");
check(L[1].cr === 1 && !L[2].cr && L[1].cl === "c" + L[1].id, "the best-tier original (The Hollywood Reporter) represents the cluster");
check(!L[3].cl, "an unrelated story is not clustered");
// Two originals of the real pair (without MSN): grouped by the person and the event, not by the shared quote alone
const M = [st("f000000000e", "Jörgen Persson Dead: 'Pelle the Conqueror' Cinematographer Was 90", "Screen Daily", "screendaily.com"), { ...thr }];
clusterStories(M, now);
check(M[0].cl && M[0].cl === M[1].cl, "‘Persson Dead: …’ and ‘Persson, Cinematographer on … Dies at 90’ are one cluster");

 // A short but distinctive title can still be a duplicate across a podcast RSS and its YouTube upload.
const shortA = st("f000000000f", "JIMMY PRICE - Producer", "Team Deakins", "youtube.com");
const shortB = st("f000000000g", "JIMMY PRICE - Producer", "Team Deakins", "teamdeakins.libsyn.com");
check(!!titleKey("JIMMY PRICE - Producer"), "short but specific headlines receive a deduplication key");
clusterStories([shortA, shortB], now);
check(shortA.cl && shortA.cl === shortB.cl, "same-source podcast/video copies with an identical short title are one cluster");

// A shared film title is not a duplicate story when the editorial subject/event is different.
const dune = [
  st("f000000000h", "‘Dune: Part Three’ Cinematographer Linus Sandgren on Shooting With Different Formats, From Film to Imax", "The Hollywood Reporter", "hollywoodreporter.com"),
  st("f000000000i", "‘Dune: Part Three’ Review: An Enthralling, Emotionally Cool Spectacle", "Variety", "variety.com"),
  st("f000000000j", "‘Dune: Part Three’ Oscar Hopes Decline Beyond the Crafts — What About Denis Villeneuve and Zendaya?", "IndieWire", "indiewire.com"),
];
clusterStories(dune, now);
check(dune.every((x) => !x.cl), "a cinematography interview, a review and an awards analysis about the same film stay separate");

{
  const awards = [
    st("f0000000d41", "The Odyssey Leads 2027 Golden Globe Nominations With Nine Nods", "Variety", "variety.com"),
    st("f0000000d42", "Christopher Nolan’s ‘The Odyssey’ Tops Golden Globes Nomination List With 9", "Deadline", "deadline.com"),
  ];
  clusterStories(awards, now);
  check(awards[0].cl && awards[0].cl === awards[1].cl, "reworded headlines for the same Golden Globes nomination announcement cluster");
}
{
  const differentAwards = [
    st("f0000000d51", "The Odyssey Leads 2027 Golden Globe Nominations With Nine Nods", "Variety", "variety.com"),
    st("f0000000d52", "The Odyssey Tops Critics Choice Nominations With Nine", "Deadline", "deadline.com"),
  ];
  clusterStories(differentAwards, now);
  check(differentAwards.every((x) => !x.cl), "nominations for different award bodies remain separate events");
}



check(M[0].clv === 2 && M[1].clv === 2, "duplicate clusters are explicitly versioned");
{
  const nominations = [
    st("f0000000d01", "The Odyssey Leads 2027 Golden Globe Nominations With Nine Nods", "Variety", "variety.com"),
    st("f0000000d02", "Christopher Nolan’s ‘The Odyssey’ Tops Golden Globes Nomination List With 9", "Deadline", "deadline.com"),
  ];
  clusterStories(nominations, now);
  check(nominations[0].cl && nominations[0].cl === nominations[1].cl, "reworded headlines about the same nominations announcement are one duplicate cluster");
}
{
  const separate = [
    st("f0000000d11", "Anne Hathaway on Making ‘The Odyssey’: “I’ve Never Been So Vulnerable Before”", "The Hollywood Reporter", "hollywoodreporter.com"),
    st("f0000000d12", "The Odyssey Leads 2027 Golden Globe Nominations With Nine Nods", "Variety", "variety.com"),
    st("f0000000d13", "‘Dune: Part Three’ Review: A Majestic Spectacle Over Story", "Variety", "variety.com"),
    st("f0000000d14", "‘Dune: Part Three’ Cinematographer Linus Sandgren on Shooting With Different Formats", "The Hollywood Reporter", "hollywoodreporter.com"),
    st("f0000000d15", "‘Dune: Part Three’ Review: Denis Villeneuve Concludes One of Hollywood’s Great Trilogies", "Deadline", "deadline.com"),
  ];
  clusterStories(separate, now);
  check(separate.every((x) => !x.cl), "same film title does not merge an interview, an awards story and different reviews");
}
{
  // One Cineplay story served under five locale URLs: it must appear once, not once per translation.
  const localized = [
    st("fdune00001", "‘Dune: Part Three’ Brings Together a Hollywood Dream Team", "씨네플레이", "cineplay.co.kr", {
      te: "‘Dune: Part Three’ Brings Together a Hollywood Dream Team, From Hans Zimmer to the ‘La La Land’ Cinematographer",
      u: "https://www.cineplay.co.kr/en-us/articles/31329", p: "2026-12-15T04:08:00Z", at: "2026-12-15T04:28:06Z"
    }),
    st("fdune00002", "‘듄: 파트 3’, 한스 짐머부터 ‘라라랜드’ 촬영감독까지 할리우드 드림팀 총집결", "씨네플레이", "cineplay.co.kr", {
      te: "‘Dune: Part 3’ brings together the Hollywood dream team, from Hans Zimmer to the cinematographer of ‘La La Land’",
      u: "https://www.cineplay.co.kr/ko-kr/articles/31329", p: "2026-12-15T04:08:00Z", at: "2026-12-15T05:32:10Z"
    }),
    st("fdune00003", "『デューン 砂の惑星PART3』、ハンス・ジマーから『ラ・ラ・ランド』撮影監督まで", "씨네플레이", "cineplay.co.kr", {
      te: "‘Dune Part 3’ brings together a Hollywood dream team from Hans Zimmer to the cinematographer of ‘La La Land’",
      u: "https://www.cineplay.co.kr/ja-jp/articles/31329", p: "2026-12-15T04:08:00Z", at: "2026-12-15T06:02:12Z"
    }),
    st("fdune00004", "« Dune : troisième partie » : de Hans Zimmer au directeur de la photographie", "씨네플레이", "cineplay.co.kr", {
      te: "“Dune: Part Three”: from Hans Zimmer to the director of photography of “La La Land”",
      u: "https://www.cineplay.co.kr/fr-fr/articles/31329", p: "2026-12-15T04:08:00Z", at: "2026-12-15T07:32:10Z"
    }),
    st("fdune00005", "‘Dune: Part Three’ quy tụ đội ngũ trong mơ của Hollywood", "씨네플레이", "cineplay.co.kr", {
      te: "‘Dune: Part Three’ brings together Hollywood's dream team, from Hans Zimmer to the director of photography of 'La La Land'",
      u: "https://www.cineplay.co.kr/vi-vn/articles/31329", p: "2026-12-15T04:08:00Z", at: "2026-12-15T07:02:12Z"
    })
  ];
  clusterStories(localized, Date.parse("2026-12-15T08:00:00Z"));
  check(localized.every((x) => x.cl === localized[0].cl) && localized.filter((x) => x.cr === 1).length === 1,
    "one multilingual article published at locale-specific URLs has a single cluster representative");
}
{
  const sameTitle = [
    st("f0000000d21", "Ari Wegner to Shoot New Jane Campion Film", "Variety", "variety.com"),
    st("f0000000d22", "Ari Wegner to Shoot New Jane Campion Film", "Screen Daily", "screendaily.com"),
  ];
  clusterStories(sameTitle, now);
  check(sameTitle[0].cl && sameTitle[0].cl === sameTitle[1].cl && sameTitle.filter((x) => x.cr === 1).length === 1,
    "near-identical syndicated headlines from two original outlets have one representative");
}
{
  const stale = [st("f0000000d31", "A different unrelated headline", "One", "one.example", { cl: "old-cluster", cr: 1, clv: 1, relatedCoverage: [{ url: "https://unrelated.example/story", title: "Unrelated", source: "Other" }] })];
  clusterStories(stale, now);
  check(!stale[0].cl && !stale[0].clv && !stale[0].cr, "legacy broad cluster labels are cleared when not verified by the new rules");
  check(!stale[0].relatedCoverage, "stale related-coverage links are cleared before every cluster rebuild");
}

// When the same event is covered in English and then rewritten in another language,
// keep the English original as the cluster representative unless provenance proves otherwise.
{
  const english = st("fenglish01", "Studio announces new cinematography project with Roger Deakins", "Variety", "variety.com", {
    l: "en", p: "2026-12-16T08:00:00Z", at: "2026-12-16T08:02:00Z"
  });
  const localized = st("flocal001", "Studio anuncia nuevo proyecto de cinematografía con Roger Deakins", "CineNoticias", "cinenoticias.example", {
    l: "es", te: "Studio announces new cinematography project with Roger Deakins",
    p: "2026-12-16T07:55:00Z", at: "2026-12-16T08:05:00Z"
  });
  clusterStories([localized, english], Date.parse("2026-12-16T09:00:00Z"), 72, (x) => x.id === localized.id ? 0 : 3);
  check(english.cr === 1 && localized.cl === english.cl,
    "English original remains representative even when localized rewrite is earlier and has a better source tier");
}
{
  const english = st("foriginal01", "A cinematography story first reported by Variety", "Variety", "variety.com", {
    l: "en", p: "2026-12-16T08:00:00Z", at: "2026-12-16T08:02:00Z"
  });
  const localized = st("fcopy0001", "Una noticia de cinematografía publicada originalmente por Variety", "CineNoticias", "cinenoticias.example", {
    l: "es", p: "2026-12-16T08:05:00Z", at: "2026-12-16T08:06:00Z",
    contentSignals: { citedOutlets: ["Variety"] }
  });
  clusterStories([localized, english], Date.parse("2026-12-16T09:00:00Z"));
  check(english.cr === 1 && localized.cl === english.cl,
    "provenance/citation evidence outranks language preference and identifies the actual original");
}

// Low quality on Home (js/feed.js isLowQ): the same rule is checked in the smoke test; here the headline penalty
const fr = JSON.parse(fs.readFileSync(path.join(REPO, "config/filter-rules.json"), "utf8"));
const prompt = fr.penalties.map((p) => new RegExp(p.pattern, "i")).filter((re) => re.test("What's your north star film?"));
check(prompt.length === 1 && !prompt[0].test("How Greig Fraser shot ‘Dune: Part Three’ on IMAX film"), "social prompt headline is penalised, a craft headline is not");
// The site keeps the same republisher list as config/gather.json
const js = fs.readFileSync(path.join(REPO, "js/state.js"), "utf8");
const m = /var SYND=(\{.*?\});/.exec(js);
const site = m ? JSON.parse(m[1].replace(/(\w+):/g, '"$1":')) : null;
check(!!site && site.domains.join() === cfg.syndication.domains.join() && site.sourcePattern === cfg.syndication.sourcePattern, "js/state.js SYND matches config/gather.json syndication");
// Chinese headlines (no spaces between words): one outlet's copy of another's story is one cluster; two stories about
// the same cinematographer at different events are not (30 Nov – 2 Dec 2026)
{
  const C = [
    st("f0000000c01", "觀佛法表演感觸深 李屏賓：拍電影能幫助人就成功了", "信吉衛視+", "sjtv.com.tw", { n: ["Ping Bin Lee"] }),
    st("f0000000c02", "觀佛法表演感觸深李屏賓：拍電影能幫助人就成功了| 娛樂", "中央社 CNA", "cna.com.tw", { n: ["Ping Bin Lee"] }),
    st("f0000000c03", "倫敦臺灣電影季「臺灣出品」開幕 李屏賓訪英分享", "Yahoo新聞", "tw.news.yahoo.com", { n: ["Ping Bin Lee"] }),
    st("f0000000c04", "李屏賓出席杜林電影節(圖)", "LINE TODAY", "today.line.me", { n: ["Ping Bin Lee"] }),
  ];
  clusterStories(C, now);
  check(C[0].cl && C[0].cl === C[1].cl, "two outlets' copies of one Chinese story are one cluster");
  check(!C[2].cl && !C[3].cl, "Chinese stories about the same cinematographer at other events are not clustered");
}

// Cross-language award coverage (11 Dec 2026): preserve Korean source titles and translations; identity must match before broad similarity.
// The two reports concern the same Chae Jong-hyeop selection at the 2026 Grimae Awards.
{
  const a = st("f4fac3ce833", "[HD포토] 채종협, ‘촬영감독들이 선정한 최우수 남자연기자상’ (2026 그리메상)", "Topstar News", "topstarnews.net", {
    te: "[HD Photo] Chae Jong-hyeop, ‘Best Male Actor Award Selected by Cinematographers’ (2026 Grimae Awards)",
    p: "2026-12-11T08:18:46Z", at: "2026-12-11T08:18:46Z"
  });
  const b = st("f4b82fcff43", "[포토]채종협, 촬영감독이 뽑은 연기자", "Maeil Business", "mk.co.kr", {
    te: "[Photo] Chae Jong-hyeop, actor selected by cinematographer",
    p: "2026-12-11T08:17:35Z", at: "2026-12-11T08:17:35Z"
  });
  clusterStories([a, b], Date.parse("2026-12-11T08:20:00Z"));
  check(a.cl && a.cl === b.cl, "Korean source headlines + different English translations for the same cinematographer-selected award are clustered");
}
{
  const differentAwards = [
    st("f4fac3ce834", "Chae Jong-hyeop selected by cinematographers for 2026 Grimae Awards", "Topstar News", "topstarnews.net"),
    st("f4fac3ce835", "Chae Jong-hyeop selected by cinematographers for 2026 Golden Globe Awards", "Variety", "variety.com"),
  ];
  clusterStories(differentAwards, now);
  check(differentAwards.every((x) => !x.cl), "the same person selected for different award bodies is not deduplicated");
}
{
  const differentPeople = [
    st("f4fac3ce836", "Chae Jong-hyeop selected by cinematographers for 2026 Grimae Awards", "Topstar News", "topstarnews.net"),
    st("f4fac3ce837", "Park Seo-joon selected by cinematographers for 2026 Grimae Awards", "Maeil Business", "mk.co.kr"),
  ];
  clusterStories(differentPeople, now);
  check(differentPeople.every((x) => !x.cl), "different actors at the same award event are not deduplicated");
}

{
  const notices = ["이모개 촬영감독 첫 연출작 '남벌' 첫 촬영 돌입", "'파묘' 촬영감독 이모개 첫 연출작 '남벌' 크랭크인", "이모개 촬영감독 연출 데뷔작 '남벌' 크랭크인", "이모개 촬영감독 첫 연출작 '다른 영화' 크랭크인"]
    .map((title,i) => st("kr"+i,title,"Press"+i,"press"+i+".com",{m:"t"}));
  clusterStories(notices,now);
  check(notices[0].cl && notices.slice(1,3).every(x=>x.cl===notices[0].cl) && !notices[3].cl, "match Korean first-day notices by DP and original film title");
}
for (const leadText of ["Comprehensive up-to-date news coverage, aggregated from sources all over the world by Google News.", "[ Read the whole post on screenanarchy.com... ]", "We photographed the entire second unit on a large format camera using vintage lenses and a custom rig."]) {
  const cached = {leadText, shingleHashes:shingleHashes(leadText)};
  const real = leadText.startsWith("We photographed");
  check(!!compactSignals(cached).shingleHashes.length === real, "only editorial leads keep hashes: " + leadText.slice(0,24));
  const pair = [st("one","Panasonic introduces a cinema camera","A","a.com",{contentSignals:cached}),
    st("two","Shooting Lord of the Flies on location","B","b.com",{contentSignals:cached})];
  clusterStories(pair, now);
  check(!!pair[0].cl === real, "cached lead clustering: " + leadText.slice(0,24));
}
{
  const base = "https://theasc.com/video/clubhouse-conversations-";
  const page = st("notes","Katelin Arizmendi: Your Mother Your Mother Your Mother [Vid]","The ASC","theasc.com",{m:"t",u:base+"your-mother/"});
  const video = st("play","'Your Mother Your Mother Your Mother' — Cinematographer Katelin Arizmendi, ASC","American Cinematographer (Vimeo)","vimeo.com",{m:"v",u:"https://vimeo.com/1258986720",x:"Find our complete episode notes here: "+base+"your-mother More episodes here."});
  clusterStories([page,video],now,72,x=>x===page?1:3);
  check(video.cr && video.cl===page.cl && !page.cr,"ASC notes link keeps the playable episode as representative");
  clusterStories([{...page,u:base+"another-episode/"},video],now);
  check(!video.cl,"a different ASC URL alone is not the same episode");
}
{
  const unrelated = [
    st("welsh","Two Welsh winners at 'Oscars' ceremony","Western Mail","a.com"),
    st("eastwood","Clint Eastwood's 4 Oscars And 5 Actors He Directed To Wins","Cinema","b.com"),
    st("nikkan","Children Untold Wins Best Film at the 39th Nikkan Sports Film Awards, Shinya Tsukamoto Named Best Director","Japan","c.com")
  ];
  clusterStories(unrelated,now);
  check(unrelated.every(x=>!x.cl),"Wins is not a shared person and quoted Oscars is not a shared film");
}
console.log(fail ? `Cluster test: ${fail} failures` : "Cluster test: all passed");
process.exit(fail ? 1 : 0);
