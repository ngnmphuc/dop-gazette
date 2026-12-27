// A cinematographer's own words taken from an article (scripts/lib/quotes.mjs): theirs, concrete, short, word for word
import assert from "node:assert/strict";
import { isSeriesPage, quotesOf, spoken, topicsOf, paragraphs } from "../scripts/lib/quotes.mjs";
const Q = (h, n = "Marcell Rév") => quotesOf(h, n).map((x) => x.x);
const prose = `<p>“We shot on Ektachrome and pushed it one stop, because the shadows fall off so fast on that stock,” says Rév. “It was fun.”</p><p>“I wanted Zendaya to feel alone, and 35mm lenses and candles were my idea from day one of the whole thing,” says director Sam Levinson.</p>`;
assert.deepEqual(Q(prose), ["We shot on Ektachrome and pushed it one stop, because the shadows fall off so fast on that stock."], "his words, not the director's");
const qa = `<p>Filmmaker: What did you light with?</p><p>Rév: We built a rig of 40 tungsten lamps above the set and put muslin under it. That was the whole idea.</p><p>Filmmaker: And the lens?</p><p>Levinson: I love the 50mm lens and I used it for every close-up in the season.</p>`;
assert.deepEqual(Q(qa), ["We built a rig of 40 tungsten lamps above the set and put muslin under it."]);
assert.deepEqual(Q("<p>“It was an honour to win the award for a film shot on Kodak 35mm film stock with these lenses,” says Rév.</p>"), []); assert.deepEqual(Q("<p>“That lens was a Cooke S4 and we loved it for the way it flares in the backlight,” says Rév.</p>"), [], "it does not stand on its own"); assert.deepEqual(Q(""), []);
assert.ok(quotesOf(Array(9).fill(0).map((_, i) => `<p>“We used ${i + 10} tungsten lamps and a ${i + 20}mm lens on the crane for this scene of the film,” says Rév.</p>`).join(""), "Marcell Rév").length <= 3, "three from one article at most");
assert.ok(Q(prose).every((x) => x.length <= 240)); assert.deepEqual(topicsOf("We used a 50mm lens"), ["Lens"]); assert.equal(paragraphs("<nav><p>“Menu menu menu menu menu menu menu”</p></nav>").length, 0); assert.ok(Array.isArray(spoken(prose, "Marcell Rév")));
// 27 Dec 2026: Cape Fear and Mrs. Maisel (a filmography does not say what is a series) stood among the films
assert.ok(isSeriesPage("Cape Fear https://www.indiewire.com/features/craft/cape-fear-cinematographer-eben-bolter-adapting-scorsese-tv-1235198130/", ""));
assert.ok(isSeriesPage("M. David Mullen Interview", "<p>We talked about the last season one evening, and how each episode of the show was planned.</p><p>The pilot was shot in New York, and two episodes in Paris; the showrunner wrote every episode with long takes.</p>"));
assert.ok(!isSeriesPage("Making Train Dreams", "<p>He shot one episode of a series before this film, and the camera stayed on the actors all day long.</p>"));
console.log("test-quotes: all passed");
