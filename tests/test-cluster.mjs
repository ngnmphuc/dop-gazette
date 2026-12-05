// Regression tests for story clustering (scripts/lib/cluster.mjs), republisher copies and low-quality stories
// node tests/test-cluster.mjs
import fs from "node:fs";
import path from "node:path";
import { clusterStories } from "../scripts/lib/cluster.mjs";
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
let fail = 0;
const check = (ok, what) => { console.log((ok ? "  ok   " : "  FAIL ") + what); if (!ok) fail++; };
const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "config/gather.json"), "utf8"));
const SY = new RegExp(cfg.syndication.sourcePattern);
const synd = (x) => cfg.syndication.domains.some((b) => x.d === b || x.d.endsWith("." + b)) || SY.test(x.s);
const now = Date.parse("2026-12-05T00:00:00Z");
const st = (id, t, s, d, extra = {}) => ({ id, t, s, d, v: "rss", p: "2026-12-04T06:00:00Z", at: "2026-12-04T07:00:00Z", ...extra });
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
console.log(fail ? `Cluster test: ${fail} failures` : "Cluster test: all passed");
process.exit(fail ? 1 : 0);
