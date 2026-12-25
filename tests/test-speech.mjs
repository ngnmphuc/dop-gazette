// The arithmetic of the podcast transcript: js/speech.js
import assert from "node:assert/strict";
import { addSegs, cutAt, toPos, frameAt, id3Size, nextAt, readChunks, segAt, syncFrom } from "../js/speech.js";
// 128 kbps, 44.1 kHz, stereo, no padding: 417 bytes, 26 ms
const H = [0xff, 0xfb, 0x90, 0x00], frames = (n) => { const b = new Uint8Array(417 * n); for (let i = 0; i < n; i++) b.set(H, i * 417); return b; };
const f = frameAt(new Uint8Array(H), 0);
assert.equal(f.len, 417); assert.equal(f.kbps, 128); assert.equal(f.rate, 44100);
assert.equal(frameAt(new Uint8Array([0xff, 0xff, 0xff, 0xff]), 0), null);
assert.equal(frameAt(new Uint8Array([0xff, 0xf3, 0x84, 0xc4]), 0).rate, 24000, "MPEG-2, the 24 kHz speech files");
const junk = new Uint8Array(50 + 417 * 4); junk.set([0xff, 0xfb, 0x90, 0], 7); junk.set(frames(4), 50);
assert.equal(syncFrom(junk, 0), 50, "a lone sync word inside the sound is not a frame");
assert.equal(syncFrom(new Uint8Array(900), 0), -1);
assert.equal(id3Size(new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 2, 1])), 10 + 257); assert.equal(id3Size(frames(1)), 0);
// Where to listen next
assert.equal(nextAt([], 60, 3000, 150), 60);
assert.equal(nextAt([[60, 88], [88, 115]], 70, 3000, 150), 115);
assert.equal(nextAt([[60, 230]], 70, 3000, 150), -1, "far enough ahead");
assert.equal(nextAt([[60, 88]], 600, 3000, 150), 600, "after a jump: at the voice");
assert.equal(nextAt([[2900, 2999.5]], 2950, 3000, 150), -1, "the end");
// A line cut by the end of the stretch is heard again in the next
let r = readChunks([{ timestamp: [0, 6], text: " Hello there." }, { timestamp: [6, 20], text: "We shot on film." }, { timestamp: [20, null], text: "And then" }], 100, 28, false);
assert.deepEqual(r.segs.map((s) => [s.a, s.b, s.t]), [[100, 106, "Hello there."], [106, 120, "We shot on film."]]); assert.equal(r.end, 120);
r = readChunks([{ timestamp: [0, null], text: "One long line" }], 0, 28, false); assert.equal(r.segs.length, 1); assert.equal(r.end, 28, "always moves on");
r = readChunks([{ timestamp: [0, 6], text: "a" }, { timestamp: [6, null], text: "End." }], 0, 10, true); assert.equal(r.segs.length, 2, "the last words of the episode stay");
assert.equal(readChunks([1, 2, 3, 4, 5].map((i) => ({ timestamp: [i, i + 1], text: "Thank you." })), 0, 28, false).segs.length, 2, "repeats over music");
assert.deepEqual(readChunks(null, 5, 28, false), { segs: [], end: 33 });
let all = addSegs([{ a: 100, b: 106, t: "x" }], [{ a: 101, b: 105, t: "again" }, { a: 90, b: 99, t: "before" }]);
assert.deepEqual(all.map((s) => s.t), ["before", "x"]);
assert.equal(segAt(all, 103), 1); assert.equal(segAt(all, 95), 0); assert.equal(segAt(all, 50), -1); assert.equal(segAt(all, 200), -1);
assert.equal(segAt(all, 200, true), 1, "written live: the newest line stays marked");
// Live sound, in tenths of a second
const q = (n, quiet) => Array.from({ length: n }, (_, i) => ({ r: quiet.includes(i) ? 0.001 : 0.1, p: 50 + i / 10 }));
assert.equal(cutAt(q(40, [38])), 0, "too short to write"); assert.equal(cutAt(q(80, [])), 0, "no breath yet");
assert.equal(cutAt(q(80, [60])), 61, "cut where the speaker breathes"); assert.ok(cutAt(q(140, [])) > 85, "never waits more than 13 seconds");
assert.ok(cutAt(q(500, [])) <= 280); const j = q(30, []); j[12].brk = true; assert.equal(cutAt(j), 12, "a jump of the voice ends the stretch");
assert.deepEqual(toPos([{ a: 1, b: 2, t: "x" }], q(40, [])), [{ a: 51, b: 52, t: "x" }]);
console.log("test-speech: all passed");
