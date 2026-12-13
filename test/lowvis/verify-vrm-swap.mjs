import assert from "node:assert/strict";
import xBot from "../../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { scene } from "../../tools/lowvis/interaction-scenes.mjs";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { encodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { feetIssues, renderPoseWarnings } from "../../bin/video-studio/feet-check.mjs";
import { createSkeleton, fk } from "../../src/motion3/compiler/skeleton.js";
import { dist } from "../../src/motion3/compiler/math.js";
import { applyArmIk } from "../../src/figure-arm-ik.js";
import { applyLegIk, footSoleY } from "../../src/figure-leg-ik.js";
import { reachShoulders } from "../../src/figure-reach.js";

const { clip, spec, item } = scene("box", [0.3, 0.2, 0.25]);
const take = clipTrack(clip, 0, { spec, scene: { props: [item] } });
const rig = structuredClone(xBot);
for (const bone of rig.bones) {
	if (/(ForeArm|Hand)$/.test(bone.name)) bone.localPos = bone.localPos.map(x => x * 0.44);
	if (/(Leg|Foot)$/.test(bone.name) && !bone.name.endsWith("UpLeg")) bone.localPos = bone.localPos.map(x => x * 0.96);
}
const from = createSkeleton(xBot), to = createSkeleton(rig);
const rest = sk => fk(sk, xBot.bones.map(b => b.localQuat), sk.restWorldPos[0]);
const src = rest(from), dst = rest(to);
const grounded = applyLegIk(from, to, src, dst);
for (const side of ["Left", "Right"]) {
	assert(footSoleY(to, dst, side) - footSoleY(from, src, side) > 0.03);
	assert(Math.abs(footSoleY(to, grounded, side) - footSoleY(from, src, side)) < 0.001);
}
const weights = { Right: 1 }, { RightShoulder: base, RightArm: arm, RightHand: hand } = to.index;
const goal = [dst.P[arm][0], dst.P[arm][1], dst.P[arm][2] + 0.4];
src.P[hand] = goal;
const assisted = reachShoulders(from, to, src, dst, weights);
const error = pose => dist(applyArmIk(from, to, src, pose, weights).P[hand], goal);
assert(error(assisted) < error(dst) - 0.01);
assert(Math.abs(dist(assisted.P[base], assisted.P[arm]) - dist(dst.P[base], dst.P[arm])) < 1e-6);
assert.equal(reachShoulders(from, to, src, dst, null), dst);

take.vis = new Uint8Array(take.frameCount).fill(1);
take.vis[42] = 0;
const raw = encodeRawTrack(take);
const actor = { id: "A", skin: { adaptedRig: rig }, motionTake: { spec: { raw } } };
const row = { id: "plan", startFrame: 40, endFrame: 44 };
const project = { stage: { characters: [actor] }, shotDocument: { shots: [row] } };
const { findings, notes } = feetIssues(project);
const issue = findings.find(x => x.kind === "unreachable");
assert(issue, JSON.stringify(notes));
assert.deepEqual(issue.frameIndices, [40, 41, 43, 44]);
assert(notes.some(n => n.includes("image " + issue.worstFrame)));
const reported = [];
assert.deepEqual(renderPoseWarnings([{ scene: project, shot: row, shotRow: row, startF: 40, endF: 44 }], n => reported.push(n)), notes);
assert.deepEqual(reported, notes);
actor.skin = { adaptedRig: xBot };
assert(!feetIssues(project).findings.some(x => x.kind === "unreachable"));
console.log("PASS VRM swap, shoulder reach, planted soles and pre-render warnings");
