import * as THREE from "three";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { decodeRawTrack, encodeRawTrack } from "../../src/motion-v4/track/codec.js";
import assert from "node:assert/strict";
import { createVrmActing } from "../../src/vrm-acting.js";
import { applyFace, bindFace, blinkAt, faceWeights, readVrmFace } from "../../src/vrm-face.js";
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { fk } from "../../src/motion3/compiler/skeleton.js";
import { quatFromMat, ry } from "../../src/motion3/compiler/math.js";

const sk = skeletonFor("x-bot-tpose"), seed = "char-a";
const still = sk.restLocalRot.map(quatFromMat);
const idle = createVrmActing(sk, { seed });
const first = idle(21, 21, still), later = idle(45, 45, still);
assert.deepEqual(idle(21, 21, still), first, "scrubbing is deterministic");
assert.notDeepEqual(first.quats[sk.index.Head], later.quats[sk.index.Head]);
assert.notDeepEqual(first.quats[sk.index.Spine2], later.quats[sk.index.Spine2]);
assert.notDeepEqual(first.quats, createVrmActing(sk, { seed: "another" })(21, 21, still).quats);
const pose = qs => fk(sk, qs, [0, 1, 0]);
for (const name of ["LeftFoot", "RightFoot"]) {
	const j = sk.index[name];
	assert.deepEqual(pose(first.quats).P[j], pose(still).P[j]);
}
assert.equal(idle(21, 21, still, { Right: 1 }).quats, still, "contacts keep source quaternions");
const held = createVrmActing(sk, { seed, clip: { grasps: { frames: [null, [{}]] } } });
assert.equal(held(21, 1, still).quats, still, "contacts follow take time");
const keys = face => [{ face, frame: 0, cut: true }];
const sad = createVrmActing(sk, { seed, faces: keys("sad") });
assert.notDeepEqual(sad(21, 21, still).quats[sk.index.Spine2], first.quats[sk.index.Spine2]);

const at = Array.from({ length: 80 }, (_, i) => i).find(f => blinkAt(f, seed));
const end = at + 7;
const mouth = [{ frame: 0, shape: "aa", weight: 0.6 }, { frame: end, shape: "aa", weight: 0 }];
const say = createVrmActing(sk, { seed, mouth });
assert.notDeepEqual(say(5, 5, still).quats[sk.index.Head], idle(5, 5, still).quats[sk.index.Head]);
assert.equal(say(5, 5, still).weights.aa, 0.6);
assert.equal(say(at, at, still).weights.blink, undefined);
assert.equal(say(end + 1, end + 1, still).weights.blink, 1);
const face = readVrmFace({ extensions: { VRMC_vrm: { expressions: { preset: {
	lookLeft: {}, lookRight: {}, happy: { overrideBlink: "block", overrideLookAt: "block" },
} } } } });
const clip = { bones: ["Head"], rot: [0, 0, 0, 1, 0, 0, 0, 1, ...quatFromMat(ry(8))] };
const turn = opts => createVrmActing(sk, { face, clip, ...opts })(0, 0, still).weights;
assert(turn({}).lookLeft > 0, "eyes lead a keyed head turn");
assert(!turn({ shots: [{ startFrame: 0, endFrame: 1 }] }).lookLeft, "no anticipation across cuts");
assert(!turn({ faces: keys("happy") }).lookLeft, "VRM look override");
assert.deepEqual(turn({ faces: keys("lookRight") }), { lookRight: 1 }, "manual gaze wins");
assert.deepEqual(faceWeights(keys("happy"), at + 1, { face, seed }), { happy: 1 });
assert.deepEqual(still, sk.restLocalRot.map(quatFromMat));

// VRoid exports often use two eye bones and no directional morphs.
const rig = new THREE.Group(), eye = new THREE.Bone();
eye.name = "Eye.L";
eye.rotation.z = Math.PI / 3;
rig.add(eye);
const boneFace = readVrmFace({ nodes: [{ name: eye.name }], extensions: { VRMC_vrm: {
	humanoid: { humanBones: { leftEye: { node: 0 } } }, lookAt: { type: "bone" },
} } });
const binding = bindFace(rig, boneFace), bind = eye.quaternion.clone();
const weights = turn({ face: boneFace });
applyFace(binding, weights);
const gaze = eye.quaternion.clone();
assert(new THREE.Vector3(0, 0, 1).applyQuaternion(gaze).x > 0.02);
applyFace(binding, weights);
assert(eye.quaternion.equals(gaze));
applyFace(binding, {});
assert(eye.quaternion.equals(bind));

// A take from a lowvis clip says how much idling is left to the player (take.idle, percent): its alive layer already breathes.
{
	const world = still2 => ({ frames: 120, characters: [{ id: "a", at: [0, 0], heading: 0, ...(still2 ? { still: true } : {}) }], props: [] });
	const spec = { demo: "idle", a: [[0, "idle"], [80, "pose", { R: [-0.3, 0.5, 0.3], over: 4 }]] };
	const take = still2 => clipTrack(buildClip(structuredClone(spec), world(still2)).clip, 0, { spec });
	const alive = take(false), frozen = take(true), plain = (() => { process.env.LOWVIS_ALIVE = "0"; try { return take(false); } finally { delete process.env.LOWVIS_ALIVE; } })();
	assert.equal(plain.idle, undefined, "a clip with no alive layer idles in full");
	assert(alive.idle[60] < 10, "a held pose is idled by the alive layer already: " + alive.idle[60]);
	assert(alive.idle[83] > alive.idle[60] + 20, "where the alive layer fades (a fast key) the player idles again");
	assert(frozen.idle.every(v => v === 0), "a still character has no idling");
	const head = (t, f) => createVrmActing(sk, { seed, clip: t })(f, f, still).quats[sk.index.Head];
	const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
	assert(near(head(frozen, 60), still[sk.index.Head]), "no head drift on a still character");
	assert(!near(head(plain, 60), still[sk.index.Head]) && !near(head({ ...alive, idle: undefined }, 60), still[sk.index.Head]), "old takes keep their drift");
	assert(near(head(alive, 60), still[sk.index.Head]) || Math.abs(head(alive, 60)[3] - 1) < 2e-3, "no second drift on the alive layer");
	const sad = createVrmActing(sk, { seed, clip: frozen, faces: keys("sad") })(60, 60, still).quats[sk.index.Spine2];
	assert(!near(sad, still[sk.index.Spine2]), "expression leans stay");
	const back = decodeRawTrack(encodeRawTrack(alive), skeletonFor("x-bot-tpose"));
	assert.deepEqual(Array.from(back.idle), Array.from(alive.idle), "the marker survives save and load");
}
console.log("PASS VRM acting, contact preservation, gaze, speaking and pauses");
