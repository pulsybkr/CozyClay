#!/usr/bin/env node
// A carry written on frame 0 takes the prop at the grip the arms have on frame 0 (their pose of that frame, its `pose`
// targets included), as a carry written on frame 1 takes it from the frame before (before: frame 0 had no frame before, so
// the grip was measured on arms at rest: the prop followed the hands 20 cm higher and further forward for the whole shot).
// Same scene and spec for a carry on frame 0, 1 and 8; standing and kneeling. Every scene here is made up for this test.
import "./block-figure.mjs";
import assert from "node:assert/strict";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { measure } from "../../src/lowvis/pi/measure.mjs";

const v3 = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const POSE = { L: [0.2, 0.18, 0.4], R: [-0.2, 0.18, 0.4], hand: { L: "open", R: "open" }, over: 0 };
const run = (posture, at, y, z) => {
	const def = { frames: 40, characters: [{ id: "a", at: [0, 0], heading: 0 }], props: [{ id: "books", size: [0.35, 0.22, 0.27], at: [0, y, z], moves: true }] };
	const spec = { a: [[at, "carry", { prop: "books", over: 0 }], ...(posture === "kneel" ? [[0, "kneel", { over: 0 }]] : [[0, "idle"]]), [0, "pose", { ...POSE }]] }; // the carry written first, as a shot writes it (its pose on frame 0 then comes after it)
	const { clip, aux } = buildClip(spec, def), p = clip.props.find(q => q.id === "books");
	const row = measure(clip, aux).find(r => r.key === "carryGap");
	return { mm: row?.value ?? 0, shift: Math.max(...Array.from({ length: 40 }, (_, f) => dist(v3(p.pos, f), [0, y, z]))) };
};
const out = {};
for (const [posture, y, z] of [["stand", 1.13, 0.3], ["kneel", 0.68, 0.93]]) for (const at of [0, 1, 8]) {
	const g = run(posture, at, y, z);
	out[`${posture}@${at}`] = [+g.shift.toFixed(3), Math.round(g.mm)];
	assert.ok(g.shift < 0.01, `${posture}, carry on frame ${at}: the prop takes hold where it lay and goes on with still hands (moved ${(g.shift * 1000).toFixed(0)} mm from its place)`);
	assert.ok(g.mm < 80, `${posture}, carry on frame ${at}: the engine's carry measure is under its 80 mm threshold (${g.mm.toFixed(0)} mm)`);
}
console.log("carry-first-frame: ok", JSON.stringify(out));
