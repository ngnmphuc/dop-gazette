import { test } from "node:test";
import assert from "node:assert/strict";
import { metaImage, bodyImage, parseFeed } from "./lib/feed.mjs";
import { storyImage, storyImages } from "../js/thumbnails.js";

const base = "https://example.org/news/story";
const x = {m:"t", u:base, t:"How the cinematographer lit the final sequence"};
test("Use a full RSS image before its tiny thumbnail", () => {
  const feed = parseFeed('<rss><channel><item><title>Case study</title><link>'+base+'</link><media:thumbnail url="https://example.org/small.jpg"/><media:content medium="image" url="/still.webp"/></item></channel></rss>');
  assert.equal(feed.items[0].img, "https://example.org/still.webp");
});
test("Skip generic OG art, invalid JSON and publisher images", () => {
  const page = '<meta property="og:image" content="/lwl-social-v2.png"><script type="application/ld+json">{</script><script type="application/ld+json">{"@graph":[{"@type":"Organization","image":"/logo2.jpg"},{"@type":"NewsArticle","image":[{"url":"/still.jpg"}]}]}</script>';
  assert.equal(metaImage(page, base), "https://example.org/still.jpg");
});
test("Support lazy article images", () => {
  assert.equal(bodyImage('<article><img src="data:," data-src="/frame.jpg"></article>',base),"https://example.org/frame.jpg");
});
test("Reject invalid protocols and generic art", () => {
  for (const src of ["javascript:void(0)", "data:,", "/logo-latam-fb.png", "/wp_logo_200x200.png"]) assert.equal(storyImage(src,base),"");
});
test("Do not borrow an unrelated film or another medium from the same cluster", () => {
  assert.deepEqual(storyImages(x,"/first.jpg",[{...x,t:x.t+" II",i:"/second.jpg"},{...x,m:"v",i:"/video.jpg"},{...x,i:"/first.jpg"},{...x,i:"/alt.jpg"}]),["https://example.org/first.jpg","https://example.org/alt.jpg"]);
});
