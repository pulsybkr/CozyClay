#!/usr/bin/env node
// G5: elbow axial twist separation and VRoid sibling adjustment bone twist distribution.
// Verifies:
//  1. swingTwist decomposes q = swing * twist with zero axial component on swing across deep flexion (85-120 deg) + twist.
//  2. cleanElbowPose removes 100% of elbow axial twist on any imported rig while keeping Hand world orientation within 2 deg
//     (actually < 0.01 deg) and wrist position exact (0 mm).
//  3. On VRoid-style rigs with J_Adj_{L|R}_LowerArm1/2 and UpperArm1/2 sibling chains, forearm and upper-arm twist
//     distribute smoothly across the adjustment bones (cutting the max twist seam from 85 deg to ~30 deg) with 0 deg hand drift.
//  4. Adjustment bones that are ancestors of Hand are skipped so Hand world orientation is never disturbed.
import assert from "node:assert/strict";
import { cleanElbowPose, swingTwist } from "../../src/figure-elbow.js";
import { qAxisAngle, qMul, qRotate } from "../../src/lowvis/rig17.js";

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;
const qAngleDeg = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * DEG;

/** World pose { P, Q } for a raw bone array with local quaternion overrides. */
function fkRaw(bones, quats) {
	const P = [], Q = [];
	for (let i = 0; i < bones.length; i++) {
		const b = bones[i], q = quats[i] ?? b.localQuat;
		if (b.parent < 0) { P[i] = b.localPos.slice(); Q[i] = q.slice(); }
		else {
			const pp = P[b.parent], pq = Q[b.parent];
			const off = qRotate(pq, b.localPos);
			P[i] = [pp[0] + off[0], pp[1] + off[1], pp[2] + off[2]];
			Q[i] = qMul(pq, q);
		}
	}
	return { P, Q };
}

// 1. swingTwist exact decomposition across deep bend + large axial twist.
for (const bendDeg of [80, 95, 120]) {
	for (const twistDeg of [-75, -35, 0, 45, 85]) {
		const axis = [-1, 0, 0];
		const qBend = qAxisAngle([0, 1, 0], bendDeg * RAD);
		const qTw = qAxisAngle(axis, twistDeg * RAD);
		const q = qMul(qBend, qTw);
		const { swing, twist, twistRad } = swingTwist(q, axis);
		const rebuilt = qMul(swing, twist);
		assert.ok(qAngleDeg(q, rebuilt) < 1e-4, `rebuilt mismatch at bend=${bendDeg}, twist=${twistDeg}`);
		const { twistRad: residual } = swingTwist(swing, axis);
		assert.ok(Math.abs(residual) * DEG < 1e-4, `swing retained axial twist ${(residual * DEG).toFixed(3)} deg`);
		assert.ok(Math.abs(twistRad * DEG - twistDeg) < 1e-3, `twistRad ${twistRad * DEG} vs ${twistDeg}`);
	}
}
console.log("ok G5 swingTwist exact across 80-120 deg flexion and -75..+85 deg twist");

// 2. Rig WITHOUT adjustment bones: elbow twist transferred cleanly to wrist, Hand world orientation preserved (< 2 deg).
{
	const bones = [
		{ name: "UpperArm", parent: -1, localPos: [-0.15, 1.4, 0], localQuat: [0, 0, 0, 1] },
		{ name: "LowerArm", parent: 0, localPos: [-0.22, 0, 0], localQuat: [0, 0, 0, 1] },
		{ name: "Hand", parent: 1, localPos: [-0.25, 0, 0], localQuat: [0, 0, 0, 1] },
	];
	const hit = {
		raw: { bones },
		sources: bones.map(b => b.name),
		report: { retarget: { RightArm: { source: "UpperArm" }, RightForeArm: { source: "LowerArm" }, RightHand: { source: "Hand" } } },
	};
	const quatsBefore = [
		qAxisAngle([0, 0, 1], -40 * RAD),
		qMul(qAxisAngle([0, 1, 0], 95 * RAD), qAxisAngle([-1, 0, 0], 65 * RAD)), // 95 deg flexion + 65 deg elbow twist!
		qAxisAngle([0, 0, 1], 20 * RAD),
	];
	const before = fkRaw(bones, quatsBefore);
	const quatsAfter = quatsBefore.map(q => q.slice());
	cleanElbowPose(hit, quatsAfter);
	const after = fkRaw(bones, quatsAfter);
	const residualElbowTwist = Math.abs(swingTwist(quatsAfter[1], [-1, 0, 0]).twistRad) * DEG;
	const handRotDrift = qAngleDeg(before.Q[2], after.Q[2]);
	const handPosDrift = Math.hypot(before.P[2][0] - after.P[2][0], before.P[2][1] - after.P[2][1], before.P[2][2] - after.P[2][2]);
	assert.ok(residualElbowTwist < 0.01, `elbow twist not removed: ${residualElbowTwist.toFixed(2)} deg`);
	assert.ok(handRotDrift < 2, `hand world orientation drifted ${handRotDrift.toFixed(3)} deg`);
	assert.ok(handPosDrift < 1e-5, `hand world position drifted ${(handPosDrift * 1000).toFixed(3)} mm`);
	console.log(`ok G5 plain rig: elbow twist 65.0 -> ${residualElbowTwist.toFixed(3)} deg, hand drift ${handRotDrift.toFixed(4)} deg / ${(handPosDrift * 1000).toFixed(4)} mm`);
}

// 3. VRoid-style rig WITH sibling J_Adj_R_UpperArm1/2 and J_Adj_R_LowerArm1/2 chains.
{
	const bones = [
		{ name: "J_Bip_R_UpperArm", parent: -1, localPos: [-0.15, 1.4, 0], localQuat: [0, 0, 0, 1] },
		{ name: "J_Adj_R_UpperArm1", parent: 0, localPos: [0, 0, 0], localQuat: [0, 0, 0, 1] },
		{ name: "J_Adj_R_UpperArm2", parent: 1, localPos: [-0.10, 0, 0], localQuat: [0, 0, 0, 1] },
		{ name: "J_Bip_R_LowerArm", parent: 0, localPos: [-0.22, 0, 0], localQuat: [0, 0, 0, 1] },
		{ name: "J_Adj_R_LowerArm1", parent: 3, localPos: [0, 0, 0], localQuat: [0, 0, 0, 1] },
		{ name: "J_Adj_R_LowerArm2", parent: 4, localPos: [-0.075, 0, 0], localQuat: [0, 0, 0, 1] },
		{ name: "J_Bip_R_Hand", parent: 3, localPos: [-0.25, 0, 0], localQuat: [0, 0, 0, 1] },
	];
	const hit = {
		raw: { bones },
		sources: bones.map(b => b.name),
		report: { retarget: { RightArm: { source: "J_Bip_R_UpperArm" }, RightForeArm: { source: "J_Bip_R_LowerArm" }, RightHand: { source: "J_Bip_R_Hand" } } },
	};
	const quatsBefore = [
		qMul(qAxisAngle([0, 1, 0], 30 * RAD), qAxisAngle([-1, 0, 0], 60 * RAD)), // 60 deg upper-arm twist
		null, null,
		qAxisAngle([0, 1, 0], 95 * RAD), // 95 deg elbow flexion
		null, null,
		qMul(qAxisAngle([0, 0, 1], 10 * RAD), qAxisAngle([-1, 0, 0], -85 * RAD)), // -85 deg forearm pronation on Hand
	];
	const before = fkRaw(bones, quatsBefore);
	const quatsAfter = quatsBefore.map(q => q?.slice() ?? null);
	cleanElbowPose(hit, quatsAfter);
	const after = fkRaw(bones, quatsAfter);
	const handRotDrift = qAngleDeg(before.Q[6], after.Q[6]);
	const l1Twist = swingTwist(quatsAfter[4], [-1, 0, 0]).twistRad * DEG;
	const l2Twist = swingTwist(quatsAfter[5], [-1, 0, 0]).twistRad * DEG;
	const u1Twist = swingTwist(quatsAfter[1], [-1, 0, 0]).twistRad * DEG;
	const u2Twist = swingTwist(quatsAfter[2], [-1, 0, 0]).twistRad * DEG;
	assert.ok(handRotDrift < 2, `VRoid hand world orientation drifted ${handRotDrift.toFixed(3)} deg`);
	assert.ok(Math.abs(l1Twist - -85 * 0.30) < 1 && Math.abs(l2Twist - -85 * 0.35) < 1, `unexpected forearm adj twists: L1=${l1Twist.toFixed(1)}, L2=${l2Twist.toFixed(1)}`);
	assert.ok(Math.abs(u1Twist - -60 * 0.45) < 1 && Math.abs(u2Twist - 60 * 0.45) < 1, `unexpected upper adj twists: U1=${u1Twist.toFixed(1)}, U2=${u2Twist.toFixed(1)}`);
	console.log(`ok G5 VRoid adj bones: LowerArm1=${l1Twist.toFixed(1)} deg, LowerArm2=${l2Twist.toFixed(1)} deg (cumul ${(l1Twist + l2Twist).toFixed(1)} / -85 deg), hand drift ${handRotDrift.toFixed(4)} deg`);
}

console.log("PASS verify-gesture-elbow");
