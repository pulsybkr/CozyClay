#!/usr/bin/env node
// G6: a prop held from frame 0 with an immediate aim (over: 0) must already hold the requested orientation at frame 0
// (within 2 deg) for both hold without `at` (take.js inHand) and hold with `at` (share.js grips), for either hand, and
// without corrupting the initial grip offset by running a hand-axis aim on pass 0 before gripTurn is known.
import assert from "node:assert/strict";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { INDEX as J, JOINT_COUNT, qRotate } from "../../src/lowvis/rig17.js";

const DEG = 180 / Math.PI;
const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * DEG;
const propAxis = (clip, id, f, axis) => {
	const p = clip.props.find(x => x.id === id);
	return qRotate(Array.from(p.quat.subarray(f * 4, f * 4 + 4)), axis);
};
const wristToProp = (clip, propId, handJoint, f) => {
	const c = clip.characters[0], p = clip.props.find(x => x.id === propId);
	const o = (f * JOINT_COUNT + handJoint) * 3;
	return Math.hypot(p.pos[f * 3] - c.pos[o], p.pos[f * 3 + 1] - c.pos[o + 1], p.pos[f * 3 + 2] - c.pos[o + 2]);
};

const baseScene = (heading = 0) => ({
	frames: 24,
	characters: [{ id: "papa", at: [0, 0], heading }],
	props: [
		{ id: "sofa", at: [0, 0.225, -0.2], size: [2, 0.45, 0.8] },
		{ id: "phone", at: [-0.05, 0.81, 0.3], size: [0.08, 0.015, 0.16], moves: true },
	],
});

// 1. Hold with `at` (share.js path) + aim { y, z } at frame 0, over: 0 — both hands.
for (const [hand, targetPos] of [["R", [-0.05, 0.36, 0.3]], ["L", [0.05, 0.36, 0.3]]]) {
	const spec = {
		papa: [
			[0, "sit", { on: "sofa", height: 0.45, over: 0 }],
			[0, "hold", { prop: "phone", hand, at: [0, 0, 0], over: 0 }],
			[0, "pose", { [hand]: targetPos, aim: { y: [0, 0, -1], z: [0, 1, 0] }, over: 0 }],
		],
	};
	const { clip } = buildClip(spec, baseScene(0));
	const errY0 = angleBetween(propAxis(clip, "phone", 0, [0, 1, 0]), [0, 0, -1]);
	const errZ0 = angleBetween(propAxis(clip, "phone", 0, [0, 0, 1]), [0, 1, 0]);
	const errY1 = angleBetween(propAxis(clip, "phone", 1, [0, 1, 0]), [0, 0, -1]);
	assert.ok(errY0 < 2 && errZ0 < 2, `share ${hand}: frame 0 aim off (errY=${errY0.toFixed(1)} deg, errZ=${errZ0.toFixed(1)} deg; f1 errY=${errY1.toFixed(1)} deg)`);
	console.log(`ok share ${hand} f0: errY=${errY0.toFixed(2)} deg, errZ=${errZ0.toFixed(2)} deg`);
}

// 2. Hold with `at` + array aim [0, 0, -1] at frame 0, over: 0, with non-zero character heading (90 deg -> body -Z is world -X).
{
	const spec = {
		papa: [
			[0, "hold", { prop: "phone", hand: "R", at: [0, 0, 0], over: 0 }],
			[0, "pose", { R: [-0.05, 0.36, 0.3], aim: [0, 0, -1], over: 0 }],
		],
	};
	const { clip } = buildClip(spec, baseScene(90));
	const errZ0 = angleBetween(propAxis(clip, "phone", 0, [0, 0, 1]), [-1, 0, 0]);
	assert.ok(errZ0 < 2, `share heading 90 array aim f0: errZ=${errZ0.toFixed(1)} deg`);
	console.log(`ok share heading 90 array aim f0: errZ=${errZ0.toFixed(2)} deg`);
}

// 3. Hold without `at` (take.js inHand) + aim at frame 0, over: 0: orientation < 2 deg AND grip offset stays close to
// the palm rather than being inflated by a bogus pass-0 hand-axis aim before gripTurn is known.
{
	const scene = {
		frames: 24,
		characters: [{ id: "papa", at: [0, 0], heading: 0 }],
		props: [
			{ id: "sofa", at: [0, 0.225, -0.2], size: [2, 0.45, 0.8] },
			{ id: "phone", at: [-0.05, 0.81, 0.3], size: [0.08, 0.16, 0.015], moves: true },
		],
	};
	const baseSpec = {
		papa: [
			[0, "sit", { on: "sofa", height: 0.45, over: 0 }],
			[0, "hold", { prop: "phone", hand: "R", over: 0 }],
			[0, "pose", { R: [-0.05, 0.36, 0.3], over: 0 }],
		],
	};
	const aimedSpec = {
		papa: [
			[0, "sit", { on: "sofa", height: 0.45, over: 0 }],
			[0, "hold", { prop: "phone", hand: "R", over: 0 }],
			[0, "pose", { R: [-0.05, 0.36, 0.3], aim: { y: [0, 1, 0], z: [0, 0, -1] }, over: 0 }],
		],
	};
	const plain = buildClip(baseSpec, scene).clip, aimed = buildClip(aimedSpec, scene).clip;
	const errY0 = angleBetween(propAxis(aimed, "phone", 0, [0, 1, 0]), [0, 1, 0]);
	const errZ0 = angleBetween(propAxis(aimed, "phone", 0, [0, 0, 1]), [0, 0, -1]);
	const dPlain = wristToProp(plain, "phone", J.RightHand, 0);
	const dAimed = wristToProp(aimed, "phone", J.RightHand, 0);
	assert.ok(errY0 < 2 && errZ0 < 2, `inHand f0 aim off (errY=${errY0.toFixed(1)}, errZ=${errZ0.toFixed(1)})`);
	assert.ok(dAimed <= dPlain + 0.015, `inHand grip offset inflated by pass-0 aim: aimed ${(dAimed * 1000).toFixed(1)} mm vs plain ${(dPlain * 1000).toFixed(1)} mm`);
	console.log(`ok inHand f0: errY=${errY0.toFixed(2)} deg, errZ=${errZ0.toFixed(2)} deg, grip ${(dAimed * 1000).toFixed(1)} mm (plain ${(dPlain * 1000).toFixed(1)} mm)`);
}

// 4. World-space aim at frame 0 with over: 0 on share path.
{
	const spec = {
		papa: [
			[0, "hold", { prop: "phone", hand: "R", at: [0, 0, 0], over: 0 }],
			[0, "pose", { R: [-0.05, 0.36, 0.3], aim: { y: [0, 1, 0], z: [1, 0, 0], world: true }, over: 0 }],
		],
	};
	const { clip } = buildClip(spec, baseScene(180));
	const errY0 = angleBetween(propAxis(clip, "phone", 0, [0, 1, 0]), [0, 1, 0]);
	const errZ0 = angleBetween(propAxis(clip, "phone", 0, [0, 0, 1]), [1, 0, 0]);
	assert.ok(errY0 < 2 && errZ0 < 2, `world aim f0 off (errY=${errY0.toFixed(1)}, errZ=${errZ0.toFixed(1)})`);
	console.log(`ok share world aim f0: errY=${errY0.toFixed(2)} deg, errZ=${errZ0.toFixed(2)} deg`);
}

console.log("PASS verify-gesture-aim-f0");
