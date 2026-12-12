#!/usr/bin/env node
// sit {on} with no part on a prop with parts: the seat is the seat-high drawn top under the hips, not the highest one
// (a chair's backrest top). Made-up chair: a seat 0.45 m up and a back that reaches 0.95 m, both under the hips.
import "./block-figure.mjs";
import assert from "node:assert/strict";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { SEAT_UP } from "../../src/lowvis/engine-simple/posture.js";
import { INDEX as J } from "../../src/lowvis/rig17.js";

const hips = (clip, f) => { const c = clip.characters.find(x => x.id === "a"); return c.pos[(f * 17 + J.Hips) * 3 + 1]; };
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 0.003, `${what}: ${a} vs ${b}`);
const build = (props, o = {}, scale) => buildClip({ a: [[0, "sit", { on: "chair", over: 0, ...o }]], demo: "seat-part" }, structuredClone({ frames: 30, characters: [{ id: "a", at: [0.2, 0], heading: 90, ...(scale ? { scale } : {}) }], props }));
// the chair stands on the floor: box 0.5 x 0.95 x 0.5 centred at y 0.475; the parts' tops in the prop's own frame
const chair = parts => [{ id: "chair", size: [0.5, 0.95, 0.5], at: [0, 0.475, 0], parts }];
const SEAT = { name: "mesh_0", at: [0, -0.05, 0], size: [0.5, 0.05, 0.5] }; // top 0.45 world
const BACK = { name: "mesh_1", at: [-0.1, 0, 0], size: [0.3, 0.95, 0.5] }; // a thick back, top 0.95 world, reaching over the point the hips end on (x 0)
const both = chair([BACK, SEAT]);

{
	const r = build(both);
	near(hips(r.clip, 20), 0.45 + SEAT_UP, "no part: on the seat, not the backrest");
	assert.ok(!r.aux.seats.some(s => s.picked), "a seat found: nothing to tell");
	near(hips(build(both, { part: "mesh_1" }).clip, 20), 0.95 + SEAT_UP, "part named: that part's top, as written");
	near(hips(build(both, { part: "mesh_0" }).clip, 20), 0.45 + SEAT_UP, "the seat named");
	console.log("ok sit {on} takes the seat top; sit {on, part} unchanged");
}
{
	// no top is seat-high (a high stool at 1.2 m, a low pad at 0.1 m): the highest top under the hips as before, and told
	const HIGH = { id: "chair", size: [0.5, 1.3, 0.5], at: [0, 0.65, 0], parts: [{ name: "top", at: [0, 0.55, 0], size: [0.5, 0.1, 0.5] }, { name: "leg", at: [0, 0, 0], size: [0.1, 1.2, 0.1] }] }, high = build([HIGH]);
	near(hips(high.clip, 20), hips(build([HIGH], { part: "top" }).clip, 20), "nothing seat-high: the highest top, as sit {on, part: top} gives");
	const told = high.aux.seats.filter(s => s.picked);
	assert.equal(told.length, 1, "told once");
	assert.equal(told[0].picked, "top");
	const low = build(chair([{ name: "pad", at: [0, -0.4, 0], size: [0.5, 0.1, 0.5] }]));
	near(hips(low.clip, 20), 0.125 + SEAT_UP, "a low pad is taken as before");
	assert.ok(hips(low.clip, 20) < 0.5, "and the body sits low");
	assert.equal(low.aux.seats.find(s => s.picked)?.picked, "pad", "and told");
	console.log("ok no seat-high top: old behaviour and a note naming the part");
}
{
	// the bound is the body's: a seat 0.8 m up is a seat for a body of scale 1.5 (knee about 0.8) not for scale 1
	const tall = chair([{ name: "seat", at: [0, 0.325, 0], size: [0.5, 0.05, 0.5] }, { name: "back", at: [-0.1, 0.7, 0], size: [0.3, 0.4, 0.5] }]);
	assert.ok(build(tall, {}, 1).aux.seats.some(s => s.picked === "back"), "scale 1: neither is seat-high, the highest is taken and told");
	assert.ok(!build(tall, {}, 1.5).aux.seats.some(s => s.picked), "scale 1.5: the 0.8 m seat is seat-high");
	console.log("ok the seat height bound grows with the body");
}
