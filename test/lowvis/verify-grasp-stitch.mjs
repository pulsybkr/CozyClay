import assert from "node:assert/strict";
import { scene, palms } from "../../tools/lowvis/interaction-scenes.mjs";
import { sceneHandChannels, shotTakes } from "../../bin/video-studio/motion-objects.mjs";
import { lookBody } from "../../src/lowvis/studio/figure.js";
import { decodeRawTrack, encodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { TRACK_RIG } from "../../src/lowvis/studio/take.js";
import { createTakeEdit, renderTakeEdit, setSegmentSpeed } from "../../src/motion3/take-edit.js";

const sk = skeletonFor(TRACK_RIG);
async function shot(id, size, startFrame) {
	const { clip, spec, item } = scene(id, size);
	const ids = { characters: { a: "actor" }, props: { [id]: { id: "obj-" + id, x: 0, y: 0, z: 0, rot: 0 } } };
	const data = await shotTakes(clip, ids, lookBody(), spec, { props: [item] });
	return { data, shotRow: { startFrame, endFrame: startFrame + 99 } };
}
const mug = await shot("mug", [0.12, 0.1, 0.08], 0);
const box = await shot("box", [0.3, 0.2, 0.25], 105);
const a = decodeRawTrack(mug.data.tracks.actor, sk), b = decodeRawTrack(box.data.tracks.actor, sk);
const channels = sceneHandChannels([mug, box], "actor", 205, sk);
const { grasps } = channels;
assert.equal(grasps.shapes[0].length, 4);
assert.equal(grasps.frames[48][0].sip.weight, 1);
assert.deepEqual(grasps.frames[153].map(p => p.shape), [1, 1]);
assert.deepEqual(grasps.body[103], grasps.body[99]);
assert.equal(grasps.bend[153], true);
const combined = { ...a, ...channels, frameCount: 205, objects: {} };
for (const key of ["rot", "hips"]) {
	const stride = a[key].length / 100;
	combined[key] = new Float32Array(205 * stride);
	combined[key].set(a[key]);
	for (let k = 100; k < 105; k++) combined[key].set(a[key].slice(-stride), k * stride);
	combined[key].set(b[key], 105 * stride);
}
const saved = decodeRawTrack(JSON.parse(JSON.stringify(encodeRawTrack(combined))), sk);
for (const [t, f] of [[a, 48], [b, 153]]) {
	assert.deepEqual(palms(saved, "y-bot-tpose", f).out, palms(t, "y-bot-tpose", 48).out);
}
const quick = renderTakeEdit({ ...saved, edit: setSegmentSpeed(createTakeEdit(saved.frameCount), "motion-0", 2) });
assert.equal(quick.grasps.bend.length, quick.frameCount);
const smaller = sceneHandChannels([mug], "actor", 100, sk, 2).grasps;
assert.equal(smaller.shapes[0][0].half[0], grasps.shapes[0][0].half[0] / 2);
const blank = structuredClone(box);
delete blank.data.tracks.actor.grasps;
assert.equal(sceneHandChannels([mug, blank], "actor", 205, sk).grasps.body[153], null);
console.log("PASS multi-shot VRM grasp geometry, shapes, gaps, rescaling and retiming");
