import assert from "node:assert/strict";
import { directEdit } from "../../bin/video-studio/edit-direction.mjs";

const shot = (id, beat, extra) => ({
	id, subject: "Eva", set: "home", neededFrames: 96, direction: { beat, sequence: "q", focus: "face" }, ...extra,
});
const seg = (id, start, durationFrames, more) => ({
	shot: id, startFrame: start, durationFrames, endFrame: start + durationFrames, size: "CU", view: "front", move: "static", ...more,
});

const a = shot("A", "reveal", { action: "Dévoiler la photo devant Eva", props: ["photo"] });
const b = shot("B", "action", { blocking: { frame: 11 } });
const c = shot("C", "reaction");
const timeline = {
	fps: 24, shots: [a, b, c],
	segments: [seg("A", 12, 24, { fromSec: 1, reverse: true, words: [1, 2, 3] }), seg("B", 36, 12), seg("C", 48, 7)],
};
const before = structuredClone(timeline.segments);
const words = [{ i: 1, w: "photo", fs: 18 }, { i: 2, w: "devant", fs: 23 }, { i: 3, w: "Eva", fs: 28 }];
const notes = directEdit(timeline, {}, words);
assert.deepEqual(timeline.segments, before);
assert.equal(a.direction.edit.frame, 24 + 23 - 6);
assert.match(a.direction.edit.cue, /photo/);
assert.equal(b.direction.edit.frame, 11);
assert.equal(c.direction.edit.frame, 2);
assert.deepEqual(notes.map(n => n.code), ["repeated-framing", "short-reaction"]);
assert.deepEqual(directEdit(timeline, {}, words), notes);

const detail = shot("D", "reveal", { blocking: { frame: 30 } });
const reused = { fps: 24, shots: [detail], segments: [seg("D", 0, 12)] };
assert.equal(directEdit(reused)[0].code, "missed-beat");
reused.segments.push(seg("D", 12, 8, { fromSec: 1 }));
assert.equal(directEdit(reused)[0].code, "early-cut");
reused.segments[1].reverse = true;
assert.deepEqual(directEdit(reused), []);
assert.equal(detail.direction.edit.frame, 30);

const shots = ["A", "B", "C", "D"].map(id => shot(id, "action"));
const segments = shots.map((s, i) => seg(s.id, i * 24, 24));
segments.splice(2, 0, seg("title", 48, 24));
assert.deepEqual(directEdit({ shots, segments }), []);
const pass = shot("P", "action", { blocking: { kind: "handoff" } });
const pair = { shots: [pass], segments: [seg("P", 0, 96)] };
assert.deepEqual(directEdit(pair), []);
assert.equal(pass.direction.edit.frame, 57);
pass.blocking.frame = 2;
assert.equal(directEdit(pair)[0].code, "contact-margin");
const long = shot("L", "action", { neededFrames: 168 });
assert.equal(directEdit({ shots: [long], segments: [seg("L", 0, 168)] })[0].code, "long-action");
console.log("PASS edit direction, word anchors, reused shots, reversed cuts and rhythm advice");
