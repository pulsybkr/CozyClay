#!/usr/bin/env node
// The follow layer (src/lowvis/engine-simple/follow.js): a free gesture is played with the shoulder ahead, the elbow behind
// it and the hand's turn last, and a quick free gesture goes a little past its end and settles. It keeps what the spec
// fixes: a hand that holds, touches or goes to a thing, the feet, the hips and every end of a gesture stay where they were;
// it is the same clip on every build, off with still (the clip of before) and with LOWVIS_FOLLOW=0 (the clip of before,
// byte for byte). Every scene here is made up for this test.
import "./block-figure.mjs";
import assert from "node:assert/strict";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { validateClip } from "../../src/lowvis/clip.js";
import { INDEX as J, PARENT } from "../../src/lowvis/rig17.js";
import { qConj, qMul } from "../../src/lowvis/engine-simple/math.js";

const F = 90;
const scene = () => ({
	frames: F,
	characters: [{ id: "ana", at: [0, 0], heading: 0 }, { id: "ben", at: [1.6, 0], heading: 0 }],
	props: [{ id: "table", size: [0.9, 0.75, 0.6], at: [0, 0.375, 0.6] }, { id: "cup", size: [0.08, 0.1, 0.08], at: [-0.2, 0.8, 0.45], moves: true }],
});
const build = (spec, def = scene(), env = {}) => {
	const was = { ...process.env };
	for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
	try { return buildClip(spec, def); } finally { for (const k of Object.keys(env)) if (was[k] === undefined) delete process.env[k]; else process.env[k] = was[k]; }
};
const who = (clip, id) => clip.characters.find(c => c.id === id);
const at = (c, f, j) => Array.from(c.pos.slice((f * 17 + j) * 3, (f * 17 + j) * 3 + 3));
const rot = (c, f, j) => Array.from(c.quat.slice((f * 17 + j) * 4, (f * 17 + j) * 4 + 4));
const local = (c, f, j) => qMul(qConj(rot(c, f, PARENT[j])), rot(c, f, j));
const ang = (a, b) => { const q = qMul(qConj(a), b); return 2 * Math.atan2(Math.hypot(q[0], q[1], q[2]), Math.abs(q[3])) * 180 / Math.PI; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const same = (a, b) => assert.deepEqual(Array.from(a), Array.from(b));
/** The frame (index f: from f - 1 to f) of the fastest turn of a joint, over frames from..to; ties go to the first. */
const peak = (turn, from, to) => { let best = from, top = -1; for (let f = from; f <= to; f++) { const v = turn(f); if (v > top + 1e-9) { top = v; best = f; } } return best; };
const sh = (c, f) => ang(local(c, f - 1, J.RightArm), local(c, f, J.RightArm));
const el = (c, f) => ang(local(c, f - 1, J.RightForeArm), local(c, f, J.RightForeArm));
const hand = (c, f) => ang(rot(c, f - 1, J.RightHand), rot(c, f, J.RightHand));

// 1. Succession: on a slow free gesture the shoulder's fastest turn comes before the elbow's and the elbow's before the hand's; the
// hand ends on its target on the same frame (and the gesture's first frame is as before); the layer off has no such order.
const GESTURE = { ana: [[0, "idle"], [10, "pose", { R: [-0.25, 0.25, 0.35], over: 18 }], [50, "pose", { R: "rest", over: 18 }]] };
const on = build(GESTURE), off = build(GESTURE, scene(), { LOWVIS_FOLLOW: "0" });
for (const [f0, f1] of [[10, 28], [50, 68]]) {
	const a = who(on.clip, "ana"), z = who(off.clip, "ana"), p = { s: peak(f => sh(a, f), f0 + 1, f1), e: peak(f => el(a, f), f0 + 1, f1), h: peak(f => hand(a, f), f0 + 1, f1) }, q = { s: peak(f => sh(z, f), f0 + 1, f1), e: peak(f => el(z, f), f0 + 1, f1), h: peak(f => hand(z, f), f0 + 1, f1) };
	console.log(`gesture ${f0}-${f1}: fastest turn at shoulder ${p.s} elbow ${p.e} hand ${p.h} (layer off: ${q.s} ${q.e} ${q.h})`);
	assert.ok(p.s < p.e && p.e < p.h, `gesture ${f0}: the shoulder turns fastest first, then the elbow, then the hand (${p.s} ${p.e} ${p.h})`);
	assert.ok(!(q.s < q.e && q.e < q.h), "and not with the layer off");
	assert.ok(p.h - p.s >= 2 && p.h - p.s <= 6, `the spread is a few frames (${p.h - p.s})`);
	for (const f of [f0, f1]) for (const j of [J.RightArm, J.RightForeArm, J.RightHand]) assert.ok(dist(at(a, f, j), at(z, f, j)) < 1e-4, `gesture ${f0}: joint ${j} is where it was on frame ${f}`);
	const mid = Math.max(...Array.from({ length: f1 - f0 - 1 }, (_, n) => dist(at(a, f0 + 1 + n, J.RightHand), at(z, f0 + 1 + n, J.RightHand))));
	assert.ok(mid > 0.005 && mid < 0.12, `gesture ${f0}: the wrist is ahead or behind where it was by ${(mid * 100).toFixed(1)} cm, no more than a frame's way`);
}
// the clip stays a rigid figure, the feet and hips as before, the legs and the other body untouched
assert.ok(validateClip(on.clip).ok, `the clip is valid: ${validateClip(on.clip).errors.join(", ")}`);
for (const j of [J.Hips, J.LeftFoot, J.RightFoot, J.LeftLeg, J.RightLeg, J.LeftUpLeg, J.RightUpLeg, J.Spine, J.Spine2]) for (let f = 0; f < F; f++) assert.ok(dist(at(who(on.clip, "ana"), f, j), at(who(off.clip, "ana"), f, j)) < 1e-4, `ana f${f} joint ${j}: the body and feet as before`);
for (let f = 0; f < F; f++) for (let j = 0; j < 17; j++) same(rot(who(on.clip, "ben"), f, j), rot(who(off.clip, "ben"), f, j)); // a body with no gesture: the clip of before

// 2. A short gesture (under 6 frames): no succession (its middle frames as before).
const FLICK = { ana: [[0, "idle"], [10, "pose", { R: [-0.35, 0.55, 0.45], over: 5, fast: true }]] };
const flick = build(FLICK), flickOff = build(FLICK, scene(), { LOWVIS_FOLLOW: "0" });
for (let f = 10; f <= 15; f++) assert.ok(dist(at(who(flick.clip, "ana"), f, J.RightHand), at(who(flickOff.clip, "ana"), f, J.RightHand)) < 1e-4, `a 5-frame flick has no succession (f${f})`);

// 3. Overshoot: a quick free gesture goes past its end by a few degrees (never more than the cap), comes back to where it
// was within 10 frames, and the hand arrives on the same frame; a slow one hardly goes past.
const QUICK = { ana: [[0, "idle"], [10, "pose", { R: [-0.35, 0.55, 0.45], over: 6, fast: true }], [60, "pose", { R: "rest", over: 6, fast: true }]] };
const quick = build(QUICK), quickOff = build(QUICK, scene(), { LOWVIS_FOLLOW: "0" }), qa = who(quick.clip, "ana"), qz = who(quickOff.clip, "ana");
const past = (j, f) => ang(local(qa, f, j), local(qz, f, j));
for (const [f1, n] of [[16, 1], [66, 2]]) {
	const top = Math.max(...Array.from({ length: 10 }, (_, k) => past(J.RightArm, f1 + 1 + k)));
	console.log(`quick gesture ending ${f1}: the shoulder goes ${top.toFixed(2)} deg past, ends ${past(J.RightArm, f1 + 10).toFixed(3)} deg off`);
	assert.ok(top >= 0.3 && top <= 5.001, `quick gesture ${n}: the shoulder goes past its end by 0.3 to 5 deg (${top.toFixed(2)})`);
	assert.ok(past(J.RightForeArm, f1 + 4) <= 5.001 && past(J.RightHand, f1 + 4) <= 4.001, "the elbow and the hand stay under their caps");
	assert.ok(past(J.RightArm, f1 + 10) < 0.5, "and it is settled 10 frames after");
	for (let f = f1 + 1; f <= f1 + 9; f++) assert.ok(dist(at(qa, f, J.RightHand), at(qz, f, J.RightHand)) < 0.1, `the wrist stays within 10 cm of its mark (f${f})`);
	assert.ok(dist(at(qa, f1, J.RightHand), at(qz, f1, J.RightHand)) < 1e-4, "the hand is on its mark on the frame it arrives");
}
const SLOW = { ana: [[0, "idle"], [10, "pose", { R: [-0.25, 0.25, 0.35], over: 30 }]] };
const slowMost = Math.max(...Array.from({ length: 12 }, (_, k) => ang(local(who(build(SLOW).clip, "ana"), 41 + k, J.RightArm), local(who(build(SLOW, scene(), { LOWVIS_FOLLOW: "0" }).clip, "ana"), 41 + k, J.RightArm))));
console.log("slow gesture goes", slowMost.toFixed(2), "deg past");
assert.ok(slowMost < 1, "a slow gesture hardly goes past");
// torso and head: a quick lean and a quick look go a little past (within 2 and 3 deg), settle, and end as before
const TURNS = { ben: [[0, "idle"], [10, "pose", { lean: 20, over: 5 }], [40, "pose", { look: "ana", over: 5 }]] };
const turns = build(TURNS), turnsOff = build(TURNS, scene(), { LOWVIS_FOLLOW: "0" }), bt = who(turns.clip, "ben"), bz = who(turnsOff.clip, "ben");
const chest = Math.max(...Array.from({ length: 9 }, (_, k) => ang(local(bt, 16 + k, J.Spine2), local(bz, 16 + k, J.Spine2)))), headTop = Math.max(...Array.from({ length: 9 }, (_, k) => ang(local(bt, 46 + k, J.Head), local(bz, 46 + k, J.Head))));
console.log(`chest goes ${chest.toFixed(2)} deg past, head ${headTop.toFixed(2)} deg past`);
assert.ok(chest > 0.2 && chest <= 4.1 && headTop > 0.2 && headTop <= 6.1, "the chest and the head go a little past");
for (let j = 0; j < 17; j++) { assert.ok(ang(local(bt, 60, j), local(bz, 60, j)) < 0.1, `ben joint ${j}: settled`); }

// 4. Contacts: a hand that goes to a cup, holds it and carries it, and a hand flat on the table, are as before on every frame.
const HOLD = { ana: [[0, "pose", { R: { prop: "cup" }, L: { on: "table", at: [0.25, 0.375, -0.1] }, over: 14 }], [14, "hold", { prop: "cup", hand: "R" }], [40, "pose", { R: [-0.2, 0.35, 0.3], over: 6, fast: true }], [60, "release", { prop: "cup" }]] };
const held = build(HOLD), heldOff = build(HOLD, scene(), { LOWVIS_FOLLOW: "0" });
for (let f = 0; f < 60; f++) for (const j of [J.RightArm, J.RightForeArm, J.RightHand, J.LeftArm, J.LeftForeArm, J.LeftHand]) assert.ok(dist(at(who(held.clip, "ana"), f, j), at(who(heldOff.clip, "ana"), f, j)) < 1e-4, `f${f}: a hand on a thing is where it was (joint ${j})`);
for (let f = 0; f < F; f++) for (const i of [0, 1]) assert.ok(Math.abs((held.aux.reach.ana[f]?.[i]?.d ?? 0) - (heldOff.aux.reach.ana[f]?.[i]?.d ?? 0)) < 1e-6, `f${f}: the reach row is as before`);
for (let f = 0; f < F; f++) same(held.clip.props.find(p => p.id === "cup").pos.slice(f * 3, f * 3 + 3), heldOff.clip.props.find(p => p.id === "cup").pos.slice(f * 3, f * 3 + 3));
// a gesture that ends on a hold: the hand's blend to the cup (not free) is as before
const REACH = { ana: [[0, "pose", { R: [-0.1, 0.3, 0.2], over: 8 }], [20, "pose", { R: { prop: "cup" }, over: 12 }], [32, "hold", { prop: "cup", hand: "R" }]] };
const reach = build(REACH), reachOff = build(REACH, scene(), { LOWVIS_FOLLOW: "0" });
for (let f = 19; f < F; f++) assert.ok(dist(at(who(reach.clip, "ana"), f, J.RightHand), at(who(reachOff.clip, "ana"), f, J.RightHand)) < 1e-4, `f${f}: a hand going to a thing is as before`);

// 5. A body that walks: its arms as before while it moves.
const WALK = { ana: [[0, "walk", { to: [0, -1.5] }], [10, "pose", { R: [-0.35, 0.55, 0.45], over: 10 }]] };
const walk = build(WALK), walkOff = build(WALK, scene(), { LOWVIS_FOLLOW: "0" }), still = walkOff.aux.contacts.ana.findLastIndex(ft => !(ft[0] && ft[1]));
for (let f = 0; f <= still; f++) for (let j = 0; j < 17; j++) assert.ok(ang(rot(who(walk.clip, "ana"), f, j), rot(who(walkOff.clip, "ana"), f, j)) < 1e-3, `walk f${f} joint ${j}: the gait as before`);

// 6. Off: still on the scene's character or on an action gives the clip of before; LOWVIS_FOLLOW=0 too; and a second build is the same clip.
const def = scene(); def.characters[0].still = true;
const frozen = build(GESTURE, def), frozenOff = build(GESTURE, def, { LOWVIS_FOLLOW: "0" });
for (const c of frozen.clip.characters) { same(c.quat, who(frozenOff.clip, c.id).quat); same(c.pos, who(frozenOff.clip, c.id).pos); }
const stillAct = { ana: [[0, "idle", { still: true }], [10, "pose", { R: [-0.35, 0.55, 0.45], over: 18 }]] }, stillOn = build(stillAct), stillOff = build(stillAct, scene(), { LOWVIS_FOLLOW: "0" });
same(who(stillOn.clip, "ana").quat, who(stillOff.clip, "ana").quat);
const lateStill = { ana: [[0, "idle"], [30, "pose", { still: true }], [40, "pose", { R: [-0.35, 0.55, 0.45], over: 18 }]] };
same(who(build(lateStill).clip, "ana").quat.slice(40 * 68), who(build(lateStill, scene(), { LOWVIS_FOLLOW: "0" }).clip, "ana").quat.slice(40 * 68));
assert.notDeepEqual(Array.from(who(on.clip, "ana").quat), Array.from(who(off.clip, "ana").quat), "the layer changes the clip");
const again = build(GESTURE).clip;
for (const c of on.clip.characters) { same(who(again, c.id).quat, c.quat); same(who(again, c.id).pos, c.pos); }
console.log("verify-follow-through: ok");
