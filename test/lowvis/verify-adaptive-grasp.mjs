import { palms } from "../../tools/lowvis/interaction-scenes.mjs";
import assert from "node:assert/strict";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { clipTrack, TRACK_RIG } from "../../src/lowvis/studio/take.js";
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { encodeRawTrack, decodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { placedTake } from "../../src/motion-v4/track/literal.js";
import { handCurlsAt } from "../../src/figure-hands.js";
import { carryState } from "../../src/character-playback.js";
import { capsuleDepth } from "../../src/motion3/shapes.js";
import { mul, T, dist, matFromQuat, sub, apply } from "../../src/motion3/compiler/math.js";
import { createTakeEdit, setSegmentSpeed, renderTakeEdit } from "../../src/motion3/take-edit.js";

const sk = skeletonFor(TRACK_RIG);
const scene = { frames: 64, characters: [{ id: "a", at: [0, 0], heading: 0 }],
	props: [{ id: "bottle", size: [0.07, 0.24, 0.07], at: [-0.18, 0.87, 0.38], moves: true, shape: "cylinder" }] };
const spec = { demo: "grasp", a: [[0, "idle"], [5, "hold", { prop: "bottle", hand: "R", over: 16 }],
	[26, "pose", { R: [-0.2, 0.25, 0.32], over: 22 }], [55, "release", { prop: "bottle" }]] };
const { clip } = buildClip(structuredClone(spec), scene);
const raw = clipTrack(clip, 0, { spec, scene });
const encoded = JSON.parse(JSON.stringify(encodeRawTrack(raw)));
const t = placedTake(decodeRawTrack(encoded, sk));
assert.deepEqual(t.grasps, encoded.grasps);
assert.equal(t.grasps.frames[0], null);
assert.equal(t.grasps.frames[55], null);
const f = 47;
const qs = sk.names.map((_, b) => {
	const k = (sk.names.length * f + b) * 4;
	return Array.from(t.rot.slice(k, k + 4));
});
function pose(grasps) {
	return carryState(sk, sk, qs, Array.from(t.hips.slice(3 * f, 3 * f + 3)), {
		grasps, graspFrame: f, handCurls: handCurlsAt(t.handPoses, f),
	}).out;
}
const prop = clip.props[0], R = matFromQuat(prop.quat.slice(4 * f, 4 * f + 4));
const pos = sub(prop.pos.slice(3 * f, 3 * f + 3), apply(R, [0, 0.12, 0]));
function worst({ P }, baseOnly = false) {
	let d = -Infinity;
	for (const finger of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
		for (const n of baseOnly ? [2] : [2, 3]) {
			const j = sk.index["RightHand" + finger + n];
			d = Math.max(d, capsuleDepth({ pos, R, half: [0.035, 0.12, 0.035], renderer: "cylinder" }, P[sk.parent[j]], P[baseOnly ? sk.parent[j] : j], 0.009));
		}
	}
	return d;
}
const old = pose(null), fitted = pose(t.grasps);
assert(worst(old) > 0.015 && worst(fitted) < Math.max(0, worst(old, true)) + 0.005 && worst(fitted) > -0.005, [worst(old), worst(fitted), worst(old, true)].join(" -> "));
assert.deepEqual(fitted, pose(t.grasps));
const move = dist(fitted.P[sk.index.RightHand], old.P[sk.index.RightHand]);
assert(move > 0.001 && move <= 0.04501, "bounded wrist correction");
assert(worst(fitted) < worst(old, true), "clears the original fixed knuckle limit");
for (const name of ["RightForeArm", "RightHand"]) {
	const j = sk.index[name], parent = sk.parent[j];
	assert(Math.abs(dist(fitted.P[j], fitted.P[parent]) - dist(old.P[j], old.P[parent])) < 1e-6);
}
for (const name of ["RightArm", "LeftHandIndex3", "Hips"]) assert.deepEqual(fitted.P[sk.index[name]], old.P[sk.index[name]]);
const explicit = structuredClone(spec);
explicit.a.push([40, "pose", { hand: { R: "fist" } }]);
assert.equal(clipTrack(clip, 0, { spec: explicit }).grasps.frames[f], null);
assert.equal(clipTrack(clip, 0, { spec: explicit }).grasps.manual[40], 2);
const fast = renderTakeEdit({ ...t, edit: setSegmentSpeed(createTakeEdit(t.frameCount), "motion-0", 2) });
assert.equal(fast.grasps.frames.length, 32);
assert.deepEqual(fast.grasps.frames[20], t.grasps.frames[41]);
encoded.grasps.frames[f][0].shape = 100;
assert.throws(() => decodeRawTrack(encoded, sk), /RAW_TRACK_INVALID/);
console.log("PASS adaptive grasp", worst(old), worst(fitted));

// Seek backwards through release to check that no playback history is needed.
let previous;
for (let frame = 62; frame >= 50; frame--) {
	const { out } = palms(raw, TRACK_RIG, frame);
	const local = (state, j) => mul(T(state.R[sk.parent[j]]), state.R[j]);
	if (previous) for (const finger of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
		const j = sk.index["RightHand" + finger + 2];
		const r = mul(T(local(previous, j)), local(out, j));
		assert((r[0][0] + r[1][1] + r[2][2] - 1) / 2 > Math.cos(15 * Math.PI / 180), finger + " at " + frame);
	}
	previous = out;
}
