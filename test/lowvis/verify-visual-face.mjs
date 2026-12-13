import { fixTake } from "../../bin/video-studio/visual-fix.mjs";
import assert from "node:assert/strict";
import { scene } from "../../tools/lowvis/interaction-scenes.mjs";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { encodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { bodyOf } from "../../bin/video-studio/shot-body.mjs";
import { headAt } from "../../bin/video-studio/face-view.mjs";
import { faceAlert, overlapAlert } from "../../bin/video-studio/visual-face.mjs";

const test = scene("handoff", [0.16, 0.1, 0.08]);
const raw = encodeRawTrack(clipTrack(test.clip, 0, { spec: test.spec }));
const lead = { id: "a", subject: "Ana", motionTake: { spec: { raw } } };
const partner = { id: "b", subject: "Bo", motionTake: { spec: { raw: encodeRawTrack(clipTrack(test.clip, 1, { spec: test.spec })) } } };
const { pos: [x, y, z], face } = headAt(bodyOf(lead), 0);
const [u, v, w] = headAt(bodyOf(partner), 0).pos;
const framing = { pos: { x: 3*u - 2*x, y: 3*v - 2*y, z: 3*w - 2*z }, yaw: 0, pitch: 0, fovDeg: 40 };
const row = { id: "A", startFrame: 0, endFrame: 10, cameraKeys: [{ frame: 0, framing }] };
const set = { stage: { characters: [lead, partner] }, shotDocument: { shots: [row] } };
const shot = { id: "A", subject: "Ana", size: "CU", view: "front", direction: { focus: "face", edit: { frame: 0 } } };
const frames = [{ frame: 0, local: 0 }];
assert.equal(overlapAlert(set, shot, frames).code, "overlap");
partner.hidden = true;
assert.equal(overlapAlert(set, shot, frames), null);
framing.pos = { x: x - face[0] * 3, y, z: z - face[2] * 3 };
assert.equal(faceAlert(set, shot, frames).code, "face-back");
assert.equal(faceAlert(set, { ...shot, view: "back" }, frames), null);
assert.equal(faceAlert(set, { ...shot, direction: { focus: "hands" } }, frames), null);
console.log("PASS visual face overlap, turn and intentional back views");

// Exercise the real camera generator on a synthetic pair without a Studio.
const alert = faceAlert(set, shot, frames);
const results = [{ id: "A", frames, issues: [alert] }];
const correction = await fixTake({
	scene: set, row, shot: { ...shot, direction: { ...shot.direction, camera: { locked: false, subtitle: 0.16 } } },
	timeline: { cinematic: true, segments: [] }, results, index: 0,
	capture: (trial, next) => {
		assert.notDeepEqual(next.cameraKeys, row.cameraKeys);
		assert.equal(trial.shotDocument.shots[0], next);
		return { frames, issues: [alert] };
	},
});
assert.equal(correction, null);
assert(results[0].correction.attempts.length > 0);
