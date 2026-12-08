#!/usr/bin/env node
// G4 auto-step and the posture a body is in: an idle holds the posture before it (a sit, a kneel, a lie), so a body that
// sat or knelt then idles is still down and is never walked (the walk would stand it up at once, or move it from where
// the kneel put it). A body that stood up again (stand, or a walk) steps as before.
import assert from "node:assert/strict";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { withAutoSteps } from "../../src/lowvis/engine-simple/auto-step.js";
import { INDEX as J, JOINT_COUNT } from "../../src/lowvis/rig17.js";

const scene = {
	frames: 60,
	characters: [{ id: "a", at: [0, 0.05], heading: 0 }],
	props: [
		{ id: "chair", at: [0, 0.22, -0.45], size: [0.45, 0.45, 0.45] },
		{ id: "mug", at: [0, 0.8, 1.1], size: [0.08, 0.1, 0.08] },
		{ id: "table", at: [0, 0.37, 1.2], size: [0.8, 0.74, 0.5] },
	],
};
const reach = [40, "pose", { R: { on: "mug" } }];
const walks = spec => (withAutoSteps(spec, scene).a ?? []).filter(a => a[1] === "walk");
const hips = (clip, f) => { const c = clip.characters[0], o = (f * JOINT_COUNT + J.Hips) * 3; return [c.pos[o], c.pos[o + 1], c.pos[o + 2]]; };

// the neighbour that steps: standing, an idle span long enough before the gesture
assert.equal(walks({ a: [[0, "idle"], reach] }).length, 1, "a standing body steps toward the mug");
assert.equal(walks({ a: [[0, "kneel", { over: 0 }], [5, "stand", { over: 10 }], [16, "idle"], reach] }).length, 1, "a body that knelt and stood up again steps");

for (const [label, down] of [["sit", [0, "sit", { on: "chair", over: 0 }]], ["kneel", [0, "kneel", { over: 0 }]], ["lie", [0, "lie", { at: [0, 0.3], over: 0 }]]]) {
	const spec = { a: [down, [10, "idle"], reach] };
	assert.deepEqual(walks(spec), [], `${label} then idle: still ${label === "sit" ? "seated" : "down"}, never walked`);
	assert.equal(withAutoSteps(spec, scene), spec, `${label} then idle: the spec is left as written`);
}

// on the engine: the seated body stays on the chair up to the gesture (no rise between f10 and f40)
const { clip } = buildClip(withAutoSteps({ a: [[0, "sit", { on: "chair", over: 0 }], [10, "idle"], reach] }, scene), scene);
for (const f of [15, 20, 30, 39]) {
	const [x, y, z] = hips(clip, f), [x0, y0, z0] = hips(clip, 10);
	assert.ok(Math.abs(y - y0) < 0.03 && Math.hypot(x - x0, z - z0) < 0.03, `seated hips stay put at f${f} (${[x, y, z].map(v => v.toFixed(2))} against ${[x0, y0, z0].map(v => v.toFixed(2))})`);
}
console.log("PASS verify-gesture-auto-step-posture");
