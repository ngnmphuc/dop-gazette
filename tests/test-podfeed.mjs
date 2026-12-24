#!/usr/bin/env node
// Large podcast feeds and the guest rules (scripts/lib/podfeed.mjs): a feed of 20 MB is read as a stream with little
// held in memory, the gather reads only the newest episodes, a general film podcast gives only episodes with a
// cinematographer as a guest, and one episode under two addresses counts once.
import assert from "node:assert/strict";
import { canon, cineEpisode, episode, feedHead, guestDop, readItems } from "../scripts/lib/podfeed.mjs";
import { mergeWords } from "../scripts/lib/dop-words.mjs";
import { parseFeed, looksLikeFeed } from "../scripts/lib/feed.mjs";

const pad = "Notes about the film. ".repeat(320);
const item = (i, t, x = "") => `<item><title>${t}</title><guid>gid-${i}</guid><link>https://show.example/e/${i}</link><pubDate>Wed, 23 Dec 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>${x} ${pad}</p>]]></description><enclosure url="https://cdn.example/${i}.mp3?x=1&amp;y=2" type="audio/mpeg"/></item>`;
const N = 2900;
const makeStream = (count = N) => {
  let i = 0, pulled = 0;
  const s = new ReadableStream({ pull(c) {
    if (i === 0) c.enqueue(new TextEncoder().encode('<?xml version="1.0"?><rss version="2.0"><channel><title>Big Show</title>'));
    if (i >= count) { c.enqueue(new TextEncoder().encode("</channel></rss>")); c.close(); return; }
    // pieces that end in the middle of an item, and of a character
    const b = new TextEncoder().encode(item(i, i === 1500 ? "Interview With “1917” Cinematographer Roger Deakins" : "Episode " + i + " · Café")); i++;
    const h = Math.floor(b.length / 2) + (i % 3); c.enqueue(b.slice(0, h)); c.enqueue(b.slice(h)); pulled += b.length;
  } }, { highWaterMark: 1 });
  return { s, size: () => pulled };
};
{
  const big = makeStream(), titles = []; const t0 = Date.now();
  const r = await readItems(big.s, (b) => { titles.push(episode(b).t); });
  assert.equal(r.items, N); assert.equal(r.cut, "");
  assert.ok(r.bytes > 19e6, "the fixture is as large as the real feed: " + r.bytes);
  assert.ok(r.peak < 1e6, "less than 1 MB of text is held at a time: " + r.peak);
  assert.equal(titles[3], "Episode 3 · Café", "a character split between two pieces is read whole");
  assert.ok(Date.now() - t0 < 20000);
  const few = makeStream(), h = await feedHead(few.s, 40);
  assert.ok(few.size() < 1e6, "the gather stops after the newest episodes: " + few.size());
  assert.ok(looksLikeFeed(h.text)); const f = parseFeed(h.text);
  assert.equal(f.items.length, 40); assert.equal(f.items[0].title, "Episode 0 · Café"); assert.equal(f.items[0].enclosure, "https://cdn.example/0.mp3?x=1&y=2");
  const b = await readItems(makeStream().s, () => {}, { maxBytes: 3e6 }); assert.equal(b.cut, "bytes"); assert.ok(b.items < 500);
  assert.equal((await feedHead(makeStream(0).s, 40)).text, "", "a page that is no feed gives nothing");
}
// Real headlines and notes, read on 24 December 2026
const NBP = { t: "Interview With \"The Further Mis-Adventures Of Cliff Booth\" Cinematographer Erik Messerschmidt", x: "The film premiered at the TCL Chinese Theatre. Cinematographer Erik Messerschmidt was kind enough to speak with us about his work and experiences making the film." };
const DUNE = { t: "Interviews With The \"Dune: Part Three\" Craft Team", x: "The film received positive reviews. Cinematographer Linus Sandgren, costume designer Jacqueline West and editor Joe Walker were kind enough to speak with us about their work." };
const OPP = { t: "The Making of ‘Oppenheimer’ with Hoyte Van Hoytema, Jennifer Lame, and Ludwig Göransson", x: "Sean is joined by cinematographer Hoyte Van Hoytema, editor Jennifer Lame, and composer Ludwig Göransson to discuss the making of the film." };
const SINNERS = { t: "Best Picture Power Rankings and Autumn Durald Arkapaw", x: "Later, they update their rankings. Finally, Sean is joined by Academy Award–nominated cinematographer Autumn Durald Arkapaw to nerd out about aspect ratios." };
const TALK = { t: "The Alan J. Pakula Paranoia Trilogy", x: "The guys break down each film, Pakula’s career, Gordon Willis’ astonishing work as a cinematographer, the current state of journalism and more." };
const HALL = { t: "'1917' and the Roger Deakins Hall of Fame (SPOILERS) | The Big Picture", x: "Sean is joined by Amanda Dobbins to talk about the film. Then, the trio discuss the work of '1917' cinematographer Roger Deakins and select ten films." };
const RANK = { t: "The 25 Best Movies of the Year", x: "Sean and Amanda discuss the best films, from Roger Deakins’s images to the songs." };
assert.ok(guestDop(NBP, "Erik Messerschmidt") && guestDop(DUNE, "Linus Sandgren") && guestDop(OPP, "Hoyte van Hoytema") && guestDop(SINNERS, "Autumn Durald Arkapaw"), "guests are found");
assert.ok(!guestDop(TALK, "Gordon Willis") && !guestDop(RANK, "Roger Deakins") && !guestDop(OPP, "Roger Deakins"), "praise in a film talk is no interview");
assert.ok(!guestDop(HALL, "Roger Deakins"), "the hosts talk about him: he is no guest");
assert.ok(guestDop({ t: "Best of 2025", x: "Then we talk about the film with cinematographer Jane Doe about light." }, "Jane Doe") && guestDop({ t: "Best of 2025", x: "Finally, cinematographer Jane Doe joins to discuss her work." }, "Jane Doe"));
assert.ok(!guestDop({ t: "Interview With Director Jane Doe", x: "" }, "Doe") && !guestDop({ t: "An interview with Ed Lachmann", x: "" }, "Ed Lachman"), "never by a short name or a part of one");
assert.ok(cineEpisode(NBP) && cineEpisode(DUNE) && cineEpisode(OPP) && !cineEpisode(TALK) && !cineEpisode(RANK) && !cineEpisode({ t: "Interview With Director Robert Eggers", x: "He was kind enough to speak with us." }), "a general podcast gives its cinematography episodes only");
assert.equal(canon("http://www.show.example/e/1/?utm_source=a#t"), canon("https://show.example/e/1"));
assert.equal(mergeWords([{ t: "One", u: "https://show.example/e/1", k: "Podcast" }], [{ t: "One, again", u: "http://www.show.example/e/1/?utm_source=rss", k: "Podcast" }, { t: "Two", u: "https://show.example/e/2", k: "Podcast", au: "https://cdn.example/2.mp3" }]).length, 2, "one episode, two addresses: once");
assert.equal(mergeWords([{ t: "Two", u: "https://show.example/e/2", k: "Podcast" }], [{ t: "Two", u: "https://show.example/e/2", k: "Podcast", au: "https://cdn.example/2.mp3" }])[0].au, "https://cdn.example/2.mp3", "a known episode gains its audio");
console.log("Podcast feeds: all passed");
