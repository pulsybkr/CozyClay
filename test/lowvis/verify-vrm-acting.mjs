import * as THREE from "three";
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
console.log("PASS VRM acting, contact preservation, gaze, speaking and pauses");
