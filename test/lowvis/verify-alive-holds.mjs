#!/usr/bin/env node
// The alive layer (src/lowvis/engine-simple/alive.js): a body that holds a pose breathes, shifts its weight and lets its
// free hands and its head drift, so its arms and torso are not still frame after frame (an arm counts as still on a
// frame where its upper arm and forearm each turn under 0.05 deg from the frame before, as the episodes were measured:
// 51 to 68 % of their frames before). The layer keeps what the spec fixes: a hand on a prop or a surface ends where it
// did (within 1 mm), a held prop where it was, planted feet where they stand, a look on what it looks at; it is the same
// clip on every build, off with still (the clip of before, byte for byte), and two bodies do not breathe together.
// Every scene here is made up for this test.
// The follow layer (lot V2, engine-simple/follow.js: the shoulder leads, the hand arrives last, a quick free gesture overshoots and settles)
// moves the arms, chest and head of a free gesture a little; this test pins what the alive layer adds to a hold (a clip with it off is the clip of before), so it builds with the layer off
// (LOWVIS_FOLLOW=0: the clip of before, byte for byte). verify-follow-through.mjs pins what the layer does.
process.env.LOWVIS_FOLLOW = "0";
import "./block-figure.mjs";
import assert from "node:assert/strict";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { INDEX as J } from "../../src/lowvis/rig17.js";
import { qConj, qMul, qRotate } from "../../src/lowvis/engine-simple/math.js";

const F = 120, STILL = 0.05;
const scene = (extra = {}) => ({
	frames: F,
	characters: [{ id: "ana", at: [0, 0], heading: 0 }, { id: "ben", at: [1.6, 0], heading: 0 }, { id: "cy", at: [-1.6, 0], heading: 0 }, ...(extra.characters ?? [])],
	props: [{ id: "table", size: [0.9, 0.75, 0.6], at: [0, 0.375, 0.6] }, { id: "cup", size: [0.08, 0.1, 0.08], at: [-0.2, 0.8, 0.45], moves: true }, { id: "chair", size: [0.45, 0.45, 0.45], at: [-1.6, 0.225, -0.35] }],
});
const build = (spec, def = scene(), off = false) => {
	const was = process.env.LOWVIS_ALIVE;
	if (off) process.env.LOWVIS_ALIVE = "0"; else delete process.env.LOWVIS_ALIVE;
	try { return buildClip(spec, def); } finally { if (was === undefined) delete process.env.LOWVIS_ALIVE; else process.env.LOWVIS_ALIVE = was; }
};
const who = (clip, id) => clip.characters.find(c => c.id === id);
const at = (c, f, j) => Array.from(c.pos.slice((f * 17 + j) * 3, (f * 17 + j) * 3 + 3));
const rot = (c, f, j) => Array.from(c.quat.slice((f * 17 + j) * 4, (f * 17 + j) * 4 + 4));
const ang = (a, b) => { const q = qMul(qConj(a), b); return 2 * Math.atan2(Math.hypot(q[0], q[1], q[2]), Math.abs(q[3])) * 180 / Math.PI; }; // deg between two turns (atan2: exact near 0, where acos of a Float32 dot is not)
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const moves = (c, f, j) => ang(rot(c, f, j), rot(c, f - 1, j)) >= STILL;
/** The share of frames (from..to) whose arm (both arms counted apart) and whose torso (Spine2 and Head) are still. */
const stillShare = (c, from = 1, to = F - 1) => {
	let arm = 0, torso = 0, n = 0;
	for (let f = from; f <= to; f++, n++) {
		arm += [[J.LeftArm, J.LeftForeArm], [J.RightArm, J.RightForeArm]].filter(js => !js.some(j => moves(c, f, j))).length / 2;
		torso += ![J.Spine2, J.Head].some(j => moves(c, f, j)) ? 1 : 0;
	}
	return { arm: arm / n, torso: torso / n };
};
const pct = v => `${(v * 100).toFixed(0)} %`;

// 1. Standing, seated and with a gesture held: arms and torso move on most frames; with it off they are still.
const IDLE = { ana: [[0, "idle"]], ben: [[0, "pose", { R: [-0.25, 0.25, 0.35], over: 12 }]], cy: [[0, "sit", { on: "chair", over: 0 }]] };
const on = build(IDLE).clip, old = build(IDLE, scene(), true).clip;
for (const id of ["ana", "ben", "cy"]) {
	const now = stillShare(who(on, id), 14), was = stillShare(who(old, id), 14);
	console.log(`${id}: still arm ${pct(was.arm)} -> ${pct(now.arm)}, torso ${pct(was.torso)} -> ${pct(now.torso)}`);
	assert.ok(was.arm > 0.9, `${id}: with the layer off the held pose is still (arm ${pct(was.arm)})`);
	assert.ok(now.arm < 0.12, `${id}: the arms are still on under 12 % of the frames (${pct(now.arm)})`);
	assert.ok(now.torso < 0.12, `${id}: the torso is still on under 12 % of the frames (${pct(now.torso)})`);
}
// small: the chest turns at most 3 deg from where it was, a free hand moves at most 3 cm, a frame's turn stays slow
for (const id of ["ana", "cy"]) {
	const c = who(on, id), o = who(old, id);
	for (let f = 0; f < F; f++) {
		assert.ok(ang(rot(c, f, J.Spine2), rot(o, f, J.Spine2)) < 3, `${id} f${f}: the chest stays within 3 deg of the pose`);
		assert.ok(dist(at(c, f, J.LeftHand), at(o, f, J.LeftHand)) < 0.03, `${id} f${f}: a free hand stays within 3 cm`);
		if (f) assert.ok(ang(rot(c, f, J.Head), rot(c, f - 1, J.Head)) < 0.5, `${id} f${f}: the head turns under 0.5 deg a frame`);
	}
}

// 2. The same scene and spec: the same clip, number for number.
const again = build(IDLE).clip;
for (const c of on.characters) {
	assert.deepEqual(Array.from(who(again, c.id).quat), Array.from(c.quat), `${c.id}: the same turns on a second build`);
	assert.deepEqual(Array.from(who(again, c.id).pos), Array.from(c.pos), `${c.id}: the same places on a second build`);
}

// 3. Feet: planted feet stay where they stand (standing ana sways over them).
for (const j of [J.LeftFoot, J.RightFoot]) for (let f = 1; f < F; f++) assert.ok(dist(at(who(on, "ana"), f, j), at(who(on, "ana"), 0, j)) < 1e-4, `ana f${f}: a planted foot does not slide`);
// seated: the hips stay on the seat
for (let f = 0; f < F; f++) assert.ok(Math.abs(at(who(on, "cy"), f, J.Hips)[1] - at(who(old, "cy"), f, J.Hips)[1]) < 0.002, `cy f${f}: the seated hips stay on the seat`);

// 4. Contacts: a hand holding the cup and a hand flat on the table end where they did, the held cup where it was.
const HOLD = { ana: [[0, "pose", { R: { prop: "cup" }, L: { on: "table", at: [0.25, 0.375, -0.1] }, over: 14 }], [14, "hold", { prop: "cup", hand: "R" }], [40, "pose", { R: [-0.2, 0.35, 0.3], over: 16 }]] };
const held = build(HOLD), heldOld = build(HOLD, scene(), true), cupOf = (clip, f) => Array.from(clip.props.find(p => p.id === "cup").pos.slice(f * 3, f * 3 + 3));
const reachOf = (r, f, i) => r.aux.reach.ana[f]?.[i]?.d ?? 0;
// the contact error (the reach row: metres from the hand's point to its target) is unchanged; the wrist and the held
// cup move at most a few mm with the hand's turn, which follows the forearm as the chest breathes; the grip (wrist to
// cup) is the same
const grip = (r, f) => dist(at(who(r.clip, "ana"), f, J.RightHand), cupOf(r.clip, f)), most = { cup: 0, table: 0, grip: 0 };
for (let f = 0; f < F; f++) {
	for (const i of [0, 1]) assert.ok(Math.abs(reachOf(held, f, i) - reachOf(heldOld, f, i)) < 0.001, `f${f}: hand ${i} is as far from its target as before`);
	most.cup = Math.max(most.cup, dist(cupOf(held.clip, f), cupOf(heldOld.clip, f)));
	if (f >= 14) most.table = Math.max(most.table, dist(at(who(held.clip, "ana"), f, J.LeftHand), at(who(heldOld.clip, "ana"), f, J.LeftHand)));
	if (f >= 14) most.grip = Math.max(most.grip, Math.abs(grip(held, f) - grip(heldOld, f)));
}
console.log(`contacts: held cup within ${(most.cup * 1000).toFixed(1)} mm, wrist on the table ${(most.table * 1000).toFixed(1)} mm, grip ${(most.grip * 1000).toFixed(2)} mm of before`);
assert.ok(most.cup < 0.006 && most.table < 0.003 && most.grip < 0.001, "the held cup and the hand on the table stay where they were");
assert.ok(stillShare(who(held.clip, "ana"), 60).torso < 0.12, "a body that holds still breathes all the same");

// 5. A look lands on what it looks at (the head's aim as before, within 0.3 deg), and a head with none drifts.
const SEEN = [0.9, 1.45, 2.2], LOOK = { ana: [[0, "pose", { look: SEEN, over: 10 }]], ben: [[0, "idle"]] }; // a point ahead, within the neck's range (a target past it leaves the chest's turn in the gaze)
const looked = build(LOOK), lookedOld = build(LOOK, scene(), true);
const aimErr = (clip, f) => {
	const c = who(clip, "ana"), fwd = qRotate(rot(c, f, J.Head), [0, 0, 1]), to = SEEN.map((v, k) => v - at(c, f, J.Neck)[k]), l = Math.hypot(...to);
	return Math.acos(Math.min(1, (fwd[0] * to[0] + fwd[1] * to[1] + fwd[2] * to[2]) / l)) * 180 / Math.PI;
};
const lookMost = Math.max(...Array.from({ length: F - 12 }, (_, n) => Math.abs(aimErr(looked.clip, n + 12) - aimErr(lookedOld.clip, n + 12))));
console.log(`look: aim within ${lookMost.toFixed(2)} deg of before`);
for (let f = 12; f < F; f++) assert.ok(Math.abs(aimErr(looked.clip, f) - aimErr(lookedOld.clip, f)) < 0.3, `f${f}: the look lands on its point as before (${aimErr(looked.clip, f).toFixed(2)} against ${aimErr(lookedOld.clip, f).toFixed(2)} deg)`);
const headTurn = clip => { const c = who(clip, "ben"), rel = f => qMul(qConj(rot(c, f, J.Spine2)), rot(c, f, J.Head)); return Math.max(...Array.from({ length: F }, (_, f) => ang(rel(f), rel(0)))); };
assert.ok(headTurn(looked.clip) > headTurn(lookedOld.clip) + 1, `ben's head (no look) drifts against his chest (${headTurn(looked.clip).toFixed(2)} deg from frame 0, ${headTurn(lookedOld.clip).toFixed(2)} before)`);

// 6. Opt-out: still: true on an action (from frame 0) or on the scene's character gives the clip of before.
const stillSpec = { ana: [[0, "idle", { still: true }]], ben: [[0, "pose", { R: [-0.25, 0.25, 0.35], over: 12, still: true }]], cy: [[0, "sit", { on: "chair", over: 0, still: true }]] };
const kept = build(stillSpec).clip;
for (const c of old.characters) assert.deepEqual(Array.from(who(kept, c.id).quat), Array.from(c.quat), `${c.id}: still: true gives the still hold of before`);
const sceneStill = scene(); sceneStill.characters.forEach(c => { c.still = true; });
for (const c of old.characters) assert.deepEqual(Array.from(who(build(IDLE, sceneStill).clip, c.id).quat), Array.from(c.quat), `${c.id}: still on the scene's character gives the still hold of before`);
// still from frame 60: alive before, then (once its fade of 12 frames has ended) the frames of before
const late = build({ ana: [[0, "idle"], [60, "pose", { still: true }]] }).clip, lateOld = build({ ana: [[0, "idle"]] }, scene(), true).clip;
for (let f = 72; f < F; f++) for (let j = 0; j < 17; j++) assert.ok(ang(rot(who(late, "ana"), f, j), rot(who(lateOld, "ana"), f, j)) < 1e-3, `still from frame 60: frame ${f} as before`);
assert.ok(stillShare(who(late, "ana"), 14, 59).torso < 0.12, "and alive before it");

// 7. Two bodies do not breathe together: their chests' turn from frame 0 differ.
const chestCurve = (clip, id) => Array.from({ length: F }, (_, f) => ang(rot(who(clip, id), f, J.Spine2), rot(who(clip, id), 0, J.Spine2)));
const [a, b] = [chestCurve(on, "ana"), chestCurve(on, "ben")];
assert.ok(Math.max(...a.map((v, f) => Math.abs(v - b[f]))) > 0.3, "ana's and ben's chests move apart");

// 8. A walk: no layer while the body moves (its frames as before), the layer back once it stands.
const WALK = { ana: [[0, "walk", { to: [0, -1.2] }]] }, walked = build(WALK), walkedOld = build(WALK, scene(), true);
const ends = walkedOld.aux.contacts.ana.findLastIndex(ft => !(ft[0] && ft[1])) ?? 0;
for (let f = 0; f <= ends; f++) assert.ok(ang(rot(who(walked.clip, "ana"), f, J.Spine2), rot(who(walkedOld.clip, "ana"), f, J.Spine2)) < 1e-3, `walk f${f}: the gait as before`);
console.log(`verify-alive-holds: ok (walk ends ${ends}; the gait as before)`);
