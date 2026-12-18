#!/usr/bin/env node
// Lot M2 (lying body): a body lying on its back rests on the floor, or on the top of a low prop: feet, shins, thighs,
// pelvis, back, head and arms no deeper than 20 mm under it, on every frame of the change and once down, at the
// body's scale and at scale 1, from standing, from a kneel, and back up to stand. Before this lot: feet 92, shins 70,
// arms 59, back 38 mm under the floor (posture.js lie). The gate of video_animate_shot (body-floor.mjs) measures a lie
// like any other pose again and refuses one a hip key pushes into the floor, as it does a kneel.
// Depths: the corners of the cube look's solids (src/lowvis/looks/solids.js, hands out) moved by the clip's joints,
// against the surface under the body (y of the floor, or the top of the bed).
import assert from "node:assert/strict";
import { buildClip } from "../src/lowvis/engine-simple/engine.js";
import { LOOK_SOLIDS } from "../src/lowvis/looks/solids.js";
import { INDEX as J, JOINTS, JOINT_COUNT, qRotate } from "../src/lowvis/rig17.js";
import { refusals } from "../bin/video-studio/motion-gate.mjs";

const S = 0.943; // the cube look's body (src/lowvis/studio/figure.js lookBody)
const SOLIDS = LOOK_SOLIDS.cube().filter(o => o.joint !== J.LeftHand && o.joint !== J.RightHand);
const build = (scene, spec) => buildClip(structuredClone({ ...spec, demo: "x" }), scene).clip;
const one = (props, frames, scale = S) => ({ frames, characters: [{ id: "a", at: [0, 0], heading: 0, ...(scale === 1 ? {} : { scale }) }], props });
const GROUP = { Hips: "pelvis", Spine: "back", Spine2: "back", Head: "head", Neck: "head" };
const group = j => GROUP[JOINTS[j]] ?? (/UpLeg/.test(JOINTS[j]) ? "thighs" : /Leg/.test(JOINTS[j]) ? "shins" : /Foot/.test(JOINTS[j]) ? "feet" : "arms");

/** mm: the deepest corner of each body part group under y `top`, from frame `from` on. */
function depths(clip, top = 0, from = 0) {
	const c = clip.characters[0], s = c.scale ?? 1, out = {};
	for (let f = from; f < clip.frameCount; f++) for (const o of SOLIDS) {
		const i = f * JOINT_COUNT + o.joint, q = Array.from(c.quat.slice(i * 4, i * 4 + 4)), g = group(o.joint);
		for (const v of o.v) { const y = c.pos[i * 3 + 1] + qRotate(q, v)[1] * s; out[g] = Math.max(out[g] ?? 0, (top - y) * 1000); }
	}
	return out;
}
const worst = d => Math.max(0, ...Object.values(d));
const show = d => Object.entries(d).filter(([, v]) => v > 0.5).map(([g, v]) => `${g} ${Math.round(v)}`).join(", ") || "0";

const bed = { id: "bed", size: [0.9, 0.25, 2], at: [0, 0.125, 0.5] };
const LIES = [
	["on the back from standing, slow", one([], 120), { a: [[10, "lie", { at: [0, 0.5], head: 0 }]] }, 0, 0],
	["on the back from standing, over 20", one([], 120), { a: [[10, "lie", { at: [0, 0.5], head: 0, over: 20 }]] }, 0, 0],
	["on the back from standing, over 40", one([], 120), { a: [[10, "lie", { at: [0, 0.5], head: 0, over: 40 }]] }, 0, 0],
	["on the back, scale 1", one([], 120, 1), { a: [[10, "lie", { at: [0, 0.5], head: 0, over: 30 }]] }, 0, 0],
	["on the back, head turned", one([], 120), { a: [[10, "lie", { at: [0.3, 0.5], head: 90, over: 30 }]] }, 0, 0],
	["from a kneel", one([], 120), { a: [[10, "kneel", { over: 20 }], [35, "lie", { at: [0, 0.5], head: 0, over: 30 }]] }, 0, 0],
	["stand, lie, stand", one([], 170), { a: [[10, "lie", { at: [0, 0.5], head: 0, over: 30 }], [80, "stand", { over: 30 }]] }, 0, 0],
	["lie on a bed 0.25 m high, from the floor beside it", one([bed], 120), { a: [[10, "lie", { on: "bed", over: 30 }]] }, 0.25, 50],
	// a bed or a couch higher than a step: the body lies on its top, not through it (it lay at floor height, 504 mm inside)
	["lie on a bed 0.5 m high", one([{ id: "bed", size: [0.9, 0.5, 2], at: [0, 0.25, 0.5] }], 120), { a: [[10, "lie", { on: "bed", over: 30 }]] }, 0.5, 50],
	["lie on a couch 0.4 m high", one([{ id: "couch", size: [0.9, 0.4, 2], at: [0, 0.2, 0.5] }], 120), { a: [[10, "lie", { on: "couch", over: 30 }]] }, 0.4, 50],
];
const rows = [];
for (const [name, scene, spec, top, from] of LIES) {
	const clip = build(scene, spec), d = depths(clip, top, from);
	rows.push(`${name}: ${show(d)}`);
	assert.ok(worst(d) <= 20, `${name}: under the surface (mm) ${JSON.stringify(d)}`);
}

// The gate: a healthy lie is not refused; a lie whose hips a hip key pushes into the floor is, with what to change.
const gate = (scene, spec) => refusals({ spec, scene, clip: build(scene, spec), look: "cube" }).filter(r => r.kind === "floor" || r.kind === "seat");
for (const [name, scene, spec] of LIES.filter(l => l[3] === 0)) assert.deepEqual(gate(scene, spec).map(r => r.text), [], `${name}: no floor refusal`);
const sunk = gate(one([], 120), { a: [[10, "lie", { at: [0, 0.5], head: 0, over: 30 }], [60, "pose", { hip: [0, -0.1, 0], over: 10 }]] });
rows.push(`lie pushed down by a hip key: ${sunk.map(r => `${r.part} ${r.mm}`).join(", ") || "not refused"}`);
assert.ok(sunk.length >= 1 && sunk[0].kind === "floor" && sunk[0].mm > 20, "a lie pushed into the floor by a hip key is refused");

console.log(rows.join("\n"));
console.log("verify-video-studio-p119: ok");
