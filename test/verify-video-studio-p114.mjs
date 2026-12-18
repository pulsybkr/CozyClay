#!/usr/bin/env node
// Lot M1 (traversals): a body seated on a chair, a low sofa, a bench, an imported armchair keeps its shins and feet out
// of the seat; a kneel and a pick-up from a kneel keep knees, shins and thighs out of the floor; what still goes through
// is refused by the gate of video_animate_shot (motion-gate.mjs, body-floor.mjs), healthy poses are not.
// Depths are worked out here from the clip: the corners of the cube look's solids (src/lowvis/looks/solids.js, hands
// out) moved by the clip's joints, against the floor (y 0) and the seat's drawn boxes (the deepest corner, the least
// distance out of a box).
import assert from "node:assert/strict";
import { buildClip } from "../src/lowvis/engine-simple/engine.js";
import { LOOK_SOLIDS } from "../src/lowvis/looks/solids.js";
import { INDEX as J, JOINTS, JOINT_COUNT, qConj, qRotate } from "../src/lowvis/rig17.js";
import { partBoxes } from "../src/lowvis/engine-simple/parts.js";
import { refusals } from "../bin/video-studio/motion-gate.mjs";

const S = 0.943; // the cube look's body (src/lowvis/studio/figure.js lookBody)
const SOLIDS = LOOK_SOLIDS.cube().filter(o => o.joint !== J.LeftHand && o.joint !== J.RightHand);
const build = (scene, spec) => buildClip(structuredClone({ ...spec, demo: "x" }), scene).clip;
const one = (props, frames, at = [0, 0], heading = 180) => ({ frames, characters: [{ id: "a", at, heading, scale: S }], props });

/** mm: the deepest corner of each body part group under the floor, and inside the seat's boxes, from frame `from` on. */
function depths(clip, seat, from = 0) {
	const c = clip.characters[0], s = c.scale, floor = {}, inSeat = {};
	const boxes = seat ? partBoxes(seat) ?? [{ c: [0, 0, 0], q: [0, 0, 0, 1], h: seat.size.map(v => v / 2) }] : [];
	for (let f = from; f < clip.frameCount; f++) for (const o of SOLIDS) {
		const i = f * JOINT_COUNT + o.joint, q = Array.from(c.quat.slice(i * 4, i * 4 + 4)), P = [c.pos[i * 3], c.pos[i * 3 + 1], c.pos[i * 3 + 2]];
		const g = JOINTS[o.joint].replace(/^(Left|Right)/, "");
		for (const v of o.v) {
			const d = qRotate(q, v), w = [P[0] + d[0] * s, P[1] + d[1] * s, P[2] + d[2] * s];
			floor[g] = Math.max(floor[g] ?? 0, -w[1] * 1000);
			for (const b of boxes) {
				const l = qRotate(qConj(b.q), [w[0] - seat.at[0] - b.c[0], w[1] - seat.at[1] - b.c[1], w[2] - seat.at[2] - b.c[2]]);
				inSeat[g] = Math.max(inSeat[g] ?? 0, Math.min(...l.map((x, k) => b.h[k] - Math.abs(x))) * 1000);
			}
		}
	}
	return { floor, inSeat, deepest: o => Math.max(0, ...Object.values(o)) };
}

const chair = { id: "chair", size: [0.46, 0.9, 0.46], at: [0, 0.45, 0.4], parts: [{ name: "seat", at: [0, -0.025, 0], size: [0.46, 0.05, 0.46] }, { name: "back", at: [0, 0.2, 0.205], size: [0.46, 0.5, 0.05] }] };
const sofa = { id: "sofa", size: [1.8, 0.8, 0.9], at: [0, 0.4, 0.55], parts: [{ name: "cushion", at: [0, -0.2, -0.1], size: [1.8, 0.4, 0.7] }, { name: "back", at: [0, 0, 0.35], size: [1.8, 0.8, 0.2] }] };
const bench = { id: "bench", size: [1.2, 0.45, 0.35], at: [0, 0.225, 0.35] };
const armchair = { id: "fauteuil", size: [0.8, 1.0, 0.8], at: [0, 0.5, 0.5] }; // one box, the seat drawn lower (armDrawn: what the Studio draws)
const armDrawn = { ...armchair, parts: [{ name: "seat", at: [0, -0.275, -0.05], size: [0.8, 0.45, 0.7] }, { name: "back", at: [0, 0, 0.325], size: [0.8, 1.0, 0.15] }] };

// 1. Seated: shins, feet and thighs out of the seat once the sit has ended (before M1: chair 23, sofa 189, bench 142,
//    sofa placed on it 57 mm), and nothing under the floor. Placed on the seat and sat at once, or standing over its front.
const SEATS = [
	["chair, placed on it, sat at once", one([chair], 48, [0, 0.4]), { a: [[0, "sit", { on: "chair", over: 0 }]] }, chair, 0],
	["chair, standing over its front", one([chair], 90, [0, 0.3]), { a: [[10, "sit", { on: "chair" }], [60, "idle"]] }, chair, 60],
	["low sofa, placed on it, sat at once", one([sofa], 48, [0, 0.55]), { a: [[0, "sit", { on: "sofa", over: 0 }]] }, sofa, 0],
	["low sofa, standing over its cushion", one([sofa], 90, [0, 0.3]), { a: [[10, "sit", { on: "sofa" }], [60, "idle"]] }, sofa, 60],
	["bench with no back, placed on it", one([bench], 48, [0, 0.35]), { a: [[0, "sit", { on: "bench", over: 0 }]] }, bench, 0],
	["bench with no back, standing over it", one([bench], 90, [0, 0.3]), { a: [[10, "sit", { on: "bench" }], [60, "idle"]] }, bench, 60],
	["imported armchair, box higher than the seat, placed on it, sit with height", one([armchair], 48, [0, 0.5]), { a: [[0, "sit", { on: "fauteuil", height: 0.45, over: 0 }]] }, armDrawn, 0],
	["imported armchair with drawn parts, placed on it", one([armDrawn], 48, [0, 0.5]), { a: [[0, "sit", { on: "fauteuil", over: 0 }]] }, armDrawn, 0],
	["chair, seated, picks a bag up from the floor", one([chair, { id: "sac", size: [0.3, 0.25, 0.15], at: [0.25, 0.125, -0.35], moves: true }], 120, [0, -0.1]), { a: [[0, "sit", { on: "chair", over: 20 }], [40, "hold", { prop: "sac", hand: "R", over: 20 }], [80, "pose", { R: [-0.2, 0.9, 0.3], over: 20 }]] }, chair, 20],
];
const rows = [];
for (const [name, scene, spec, seat, from] of SEATS) {
	const d = depths(build(scene, spec), seat, from);
	rows.push(`${name}: seat ${Math.round(d.deepest(d.inSeat))} mm, floor ${Math.round(d.deepest(d.floor))} mm`);
	assert.ok(d.deepest(d.inSeat) <= 25, `${name}: inside the seat ${JSON.stringify(d.inSeat)}`);
	assert.ok(d.deepest(d.floor) <= 20, `${name}: under the floor ${JSON.stringify(d.floor)}`);
}

// 1b. Seated from the clip's first frame (over 0, or a short over): the feet are set out of the seat at frame 0 and do
//     not step (before this fix, over 8: two steps over 22 frames, seated at f30, the bench 161 mm in), the sit ends at
//     its over, nothing in the seat from frame 0 on.
const at = (c, f, j) => [0, 1, 2].map(k => c.pos[(f * JOINT_COUNT + j) * 3 + k]);
for (const [p, z] of [[chair, 0.4], [sofa, 0.55], [bench, 0.35]]) for (const over of [0, 8]) {
	const name = `${p.id}, seated from frame 0, over ${over}`, clip = build(one([p], 48, [0, z]), { a: [[0, "sit", { on: p.id, over }]] });
	const c = clip.characters[0], d = depths(clip, p, 0);
	const moved = Math.max(...[J.LeftFoot, J.RightFoot].flatMap(j => Array.from({ length: clip.frameCount }, (_, f) => Math.hypot(...at(c, f, j).map((v, k) => v - at(c, 0, j)[k])) * 1000)));
	const late = Math.abs(at(c, over, J.Hips)[1] - at(c, clip.frameCount - 1, J.Hips)[1]) * 1000;
	rows.push(`${name}: feet move ${moved.toFixed(1)} mm, hips ${late.toFixed(1)} mm from seated at f${over}, seat ${Math.round(d.deepest(d.inSeat))} mm`);
	assert.ok(moved <= 1, `${name}: the feet step (${moved.toFixed(1)} mm)`);
	assert.ok(late <= 5, `${name}: not seated at its over (${late.toFixed(1)} mm)`);
	assert.ok(d.deepest(d.inSeat) <= 25, `${name}: inside the seat ${JSON.stringify(d.inSeat)}`);
}

// 2. Kneeling and picking up from a kneel: knees, shins and thighs out of the floor, feet no deeper than 20 mm (before
//    M1, the pick-up during the kneel: shins 69, thighs 37 mm under the floor).
const copie = at => ({ id: "copie", size: [0.21, 0.004, 0.297], at, moves: true });
const LOW = [
	["kneel", one([], 90, [0, 0], 0), { a: [[10, "kneel"], [60, "idle"]] }],
	["kneel, then pick a sheet up while still going down", one([copie([0.1, 0.002, 0.45])], 110, [0, 0], 0), { a: [[5, "kneel"], [40, "hold", { prop: "copie", hand: "R", over: 15 }], [70, "pose", { R: [-0.15, 1.1, 0.3], over: 15 }]] }],
	["kneel, then pick a sheet up once down", one([copie([0.1, 0.002, 0.5])], 110, [0, 0], 0), { a: [[5, "kneel", { over: 25 }], [40, "hold", { prop: "copie", hand: "R", over: 15 }], [70, "pose", { R: [-0.15, 1.1, 0.3], over: 15 }]] }],
	["pick a sheet up from standing", one([copie([0.1, 0.002, 0.4])], 110, [0, 0], 0), { a: [[10, "hold", { prop: "copie", hand: "R", over: 20 }], [60, "pose", { R: [-0.15, 1.1, 0.3], over: 15 }]] }],
];
for (const [name, scene, spec] of LOW) {
	const { floor } = depths(build(scene, spec), null), legs = Math.max(floor.Leg ?? 0, floor.UpLeg ?? 0, floor.Hips ?? 0);
	rows.push(`${name}: knees/shins/thighs ${Math.round(legs)} mm, feet ${Math.round(floor.Foot ?? 0)} mm under the floor`);
	assert.ok(legs <= 5, `${name}: knees, shins or thighs under the floor ${JSON.stringify(floor)}`);
	assert.ok((floor.Foot ?? 0) <= 20, `${name}: feet under the floor ${JSON.stringify(floor)}`);
}

// 3. The gate: healthy poses pass; a knee pushed under the floor by the writer's hip key and shins in a bench its sit's
//    feet put them in are refused, with what to change.
const gate = (scene, spec) => refusals({ spec, scene, clip: build(scene, spec), look: "cube" }).filter(r => r.kind === "floor" || r.kind === "seat");
const healthy = [
	...SEATS.filter(([n]) => !/sofa, standing|bench with no back, standing/.test(n)), ...LOW, // standing in the sofa or the bench before the sit: its feet come out of it (refused, as the inside rows refuse it before the sit)
	["walk", one([], 90, [0, 0], 0), { a: [[5, "walk", { to: [0, 3] }]] }],
	["run", one([], 90, [0, 0], 0), { a: [[5, "run", { to: [0, 5] }]] }],
	["crouch by a hip key", one([], 60, [0, 0], 0), { a: [[5, "pose", { hip: [0, -0.4, 0], over: 15 }]] }],
	["kneel, then lie", one([], 90, [0, 0], 0), { a: [[10, "kneel", { over: 20 }], [35, "lie", { at: [0, 0.5], head: 0 }]] }],
];
for (const [name, scene, spec] of healthy) assert.deepEqual(gate(scene, spec).map(r => r.text), [], `${name}: no floor or seat refusal`);
const knee = gate(one([], 90, [0, 0], 0), { a: [[10, "kneel", { over: 30 }], [50, "pose", { hip: [0, -0.15, 0], over: 15 }]] });
assert.equal(knee.length, 1);
assert.equal(knee[0].kind, "floor");
assert.match(knee[0].part, /Leg/);
assert.ok(knee[0].mm > 20);
assert.match(knee[0].text, /under the floor.*hip key.*kneel/);
const shins = gate(one([bench], 90, [0, 0.1]), { a: [[10, "sit", { on: "bench", feet: { L: [0, -0.25], R: [0, -0.25] } }], [70, "idle"]] });
assert.equal(shins.length, 1);
assert.equal(shins[0].kind, "seat");
assert.equal(shins[0].prop, "bench");
assert.ok(shins[0].mm > 50);
assert.match(shins[0].text, /inside bench while sitting on it.*front edge/);
assert.equal(gate(one([bench], 90, [0, 0.1]), { a: [[10, "sit", { on: "bench", feet: { L: [0, -0.25], R: [0, -0.25] } }], [70, "idle"]] }).length, 1, "deterministic");

console.log(rows.join("\n"));
console.log("verify-video-studio-p114: ok");
