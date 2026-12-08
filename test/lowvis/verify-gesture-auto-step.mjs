#!/usr/bin/env node
// G4: automatic step before a gesture whose hand target would hinge the trunk past 30 deg.
// Verifies:
//  1. Target at 1.2 m on clear floor: character automatically steps closer before the gesture, reach-assist trunk hinge
//     stays under 30 deg, and compile-tool reports no `inside:` collision row.
//  2. A spec that explicitly asks to bow (`bow: 35`) is left completely unchanged (no step inserted).
//  3. A seated character (`sit`) is never moved.
//  4. A character whose spec fixes its feet/place (`idle { feet }`) is never moved.
//  5. An obstacle blocking the path prevents stepping through furniture (`pathClear` false, no step inserted).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { pathClear, STEP_INSTEAD_DEG, withAutoSteps } from "../../src/lowvis/engine-simple/auto-step.js";
import { createCompileTool } from "../../src/lowvis/pi/compile-tool.mjs";
import { INDEX as J, JOINT_COUNT } from "../../src/lowvis/rig17.js";

const DEG = 180 / Math.PI;
const maxHingeDeg = aux => Math.max(...aux.assist.a.map(r => r[0] * DEG));
const hipsXZ = (clip, f) => {
	const c = clip.characters[0], o = (f * JOINT_COUNT + J.Hips) * 3;
	return [c.pos[o], c.pos[o + 2]];
};

// 1. Target at 1.2 m on a clear floor: character steps forward, trunk hinge stays under 30 deg, and no `inside:` row.
{
	const scene = {
		frames: 48,
		characters: [{ id: "a", at: [0, 0], heading: 0 }],
		props: [
			{ id: "counter", at: [0, 0.45, 1.38], size: [0.8, 0.9, 0.4] },
			{ id: "cup", at: [0, 0.95, 1.2], size: [0.08, 0.1, 0.08], moves: true },
		],
	};
	const spec = {
		a: [
			[0, "idle"],
			[24, "pose", { R: { on: "cup", at: [0, 0, 0] }, over: 10 }],
		],
	};
	const stepped = withAutoSteps(spec, scene);
	assert.notEqual(stepped, spec, "auto-step inserted a walk for 1.2 m target");
	const { clip, aux } = buildClip(spec, scene);
	const hinge = maxHingeDeg(aux);
	const [hx, hz] = hipsXZ(clip, 34);
	assert.ok(hz > 0.45, `expected character to step forward toward z=1.2, hips at [${hx.toFixed(2)}, ${hz.toFixed(2)}]`);
	assert.ok(hinge < STEP_INSTEAD_DEG, `expected trunk hinge < ${STEP_INSTEAD_DEG} deg after auto-step, got ${hinge.toFixed(1)} deg`);
	// Verify via compile-tool that no `inside:` row is produced
	const outDir = mkdtempSync(join(tmpdir(), "g4-step-"));
	const tool = createCompileTool({ name: "g4-step", outDir, clipFile: join(outDir, "clip.json"), variant: "studio" });
	const res = await tool.call({ scene, spec });
	assert.equal(res.status, "ok");
	const insideRows = res.rows.filter(r => r.key.startsWith("inside:"));
	assert.equal(insideRows.length, 0, `unexpected inside rows after auto-step: ${JSON.stringify(insideRows)}`);
	console.log(`ok G4 1.2 m target: stepped to z=${hz.toFixed(2)} m, max hinge ${hinge.toFixed(1)} deg (< 30 deg), 0 inside rows`);
}

// 2. Spec asking to bow (`bow: 35`) is unchanged (no step inserted).
{
	const scene = {
		frames: 48,
		characters: [{ id: "a", at: [0, 0], heading: 0 }],
		props: [{ id: "cup", at: [0, 0.85, 1.2], size: [0.08, 0.1, 0.08] }],
	};
	const spec = {
		a: [
			[0, "idle"],
			[24, "pose", { R: { on: "cup", at: [0, 0, 0] }, bow: 35, over: 10 }],
		],
	};
	assert.equal(withAutoSteps(spec, scene), spec, "spec with bow is untouched");
	console.log("ok G4 bow spec: unchanged (no auto-step)");
}

// 3. Seated character (`sit`) is never moved.
{
	const scene = {
		frames: 48,
		characters: [{ id: "a", at: [0, 0], heading: 0 }],
		props: [
			{ id: "sofa", at: [0, 0.225, -0.2], size: [1.6, 0.45, 0.8] },
			{ id: "cup", at: [0, 0.85, 1.2], size: [0.08, 0.1, 0.08] },
		],
	};
	const spec = {
		a: [
			[0, "sit", { on: "sofa", height: 0.45, over: 0 }],
			[24, "pose", { R: { on: "cup", at: [0, 0, 0] }, over: 10 }],
		],
	};
	assert.equal(withAutoSteps(spec, scene), spec, "seated character is never moved");
	console.log("ok G4 seated character: unchanged (never moved)");
}

// 4. Character whose spec fixes its place (`idle` with explicit `feet`) is never moved.
{
	const scene = {
		frames: 48,
		characters: [{ id: "a", at: [0, 0], heading: 0 }],
		props: [{ id: "cup", at: [0, 0.85, 1.2], size: [0.08, 0.1, 0.08] }],
	};
	const spec = {
		a: [
			[0, "idle", { feet: { L: [0.12, 0.1], R: [-0.12, -0.1] } }],
			[24, "pose", { R: { on: "cup", at: [0, 0, 0] }, over: 10 }],
		],
	};
	assert.equal(withAutoSteps(spec, scene), spec, "character with fixed feet is never moved");
	console.log("ok G4 fixed-feet character: unchanged");
}

// 5. Furniture obstacle blocking the path: pathClear is false and no step is inserted through the obstacle.
{
	const scene = {
		frames: 48,
		characters: [{ id: "a", at: [0, 0], heading: 0 }],
		props: [
			{ id: "barrier", at: [0, 0.5, 0.5], size: [2.0, 1.0, 0.3] },
			{ id: "cup", at: [0, 0.85, 1.2], size: [0.08, 0.1, 0.08] },
		],
	};
	assert.equal(pathClear([0, 0], [0, 0.85], scene.props, 1), false, "pathClear detects solid furniture barrier");
	const spec = {
		a: [
			[0, "idle"],
			[24, "pose", { R: { on: "cup", at: [0, 0, 0] }, over: 10 }],
		],
	};
	assert.equal(withAutoSteps(spec, scene), spec, "blocked path inserts no step through furniture");
	console.log("ok G4 blocked path: no step inserted through furniture");
}

// 6. Tight idle window (22 frames at scale 0.943) still steps within speed cap, while a too-short window (6 frames) refuses.
{
	const scene = {
		frames: 44,
		characters: [{ id: "a", at: [0, 0], heading: 0, scale: 0.943 }],
		props: [
			{ id: "counter", at: [0, 0.45, 1.38], size: [1.0, 0.9, 0.4] },
			{ id: "cup", at: [0, 0.955, 1.2], size: [0.09, 0.11, 0.09], moves: true },
		],
	};
	const okSpec = { a: [[0, "idle"], [22, "pose", { R: { on: "cup", at: [0, 0, 0] }, over: 10 }]] };
	const stepped = withAutoSteps(okSpec, scene);
	assert.notEqual(stepped, okSpec, "tight 22-frame idle window at scale 0.943 still steps");
	const { clip, aux } = buildClip(okSpec, scene);
	assert.ok(maxHingeDeg(aux) < STEP_INSTEAD_DEG, "hinge stays under 30 deg on tight window");
	assert.ok(hipsXZ(clip, 32)[1] > 0.45, "character stepped closer on tight window");
	const tooShort = { a: [[0, "idle"], [6, "pose", { R: { on: "cup", at: [0, 0, 0] }, over: 10 }]] };
	assert.equal(withAutoSteps(tooShort, scene), tooShort, "6-frame window does not teleport");
	console.log("ok G4 tight window: stepped cleanly on 22 frames, skipped 6-frame window");
}

const minPairHipDist = (clip, i = 0, j = 1, maxF = clip.frameCount) => {
	let best = Infinity;
	for (let f = 0; f < Math.min(clip.frameCount, maxF); f++) {
		const o = (f * JOINT_COUNT + J.Hips) * 3;
		const a = clip.characters[i].pos, b = clip.characters[j].pos;
		best = Math.min(best, Math.hypot(a[o] - b[o], a[o + 2] - b[o + 2]));
	}
	return best;
};

// 7. Other stationary character B blocking straight path at [0, 0.5]: A must NOT walk through B!
{
	const scene = {
		frames: 48,
		characters: [
			{ id: "a", at: [0, 0], heading: 0 },
			{ id: "b", at: [0, 0.5], heading: 180 },
		],
		props: [
			{ id: "counter", at: [0, 0.45, 1.38], size: [0.8, 0.9, 0.4] },
			{ id: "cup", at: [0, 0.95, 1.2], size: [0.08, 0.1, 0.08], moves: true },
		],
	};
	const spec = {
		a: [[0, "idle"], [24, "pose", { R: { on: "cup", at: [0, 0, 0] }, over: 10 }]],
		b: [[0, "idle"]],
	};
	assert.equal(withAutoSteps(spec, scene), spec, "auto-step must not insert a walk through standing character B at [0, 0.5]");
	const { clip } = buildClip(spec, scene);
	const walkWindowDist = minPairHipDist(clip, 0, 1, 24);
	assert.ok(walkWindowDist >= 0.45, `A walked into standing B at [0, 0.5]: min hip dist ${(walkWindowDist * 100).toFixed(2)} cm (< 45 cm)`);
	console.log(`ok G4 other character B at [0, 0.5] blocks step: no walk inserted, f0..23 hip dist ${(walkWindowDist * 100).toFixed(1)} cm (vs 1.83 cm before)`);
}

// 8. Other character B standing right in front of the target [0, 0.9]: A must not land on top of B!
{
	const scene = {
		frames: 48,
		characters: [
			{ id: "a", at: [0, 0], heading: 0 },
			{ id: "b", at: [0, 0.9], heading: 0 },
		],
		props: [
			{ id: "counter", at: [0, 0.45, 1.38], size: [0.8, 0.9, 0.4] },
			{ id: "cup", at: [0, 0.95, 1.2], size: [0.08, 0.1, 0.08], moves: true },
		],
	};
	const spec = {
		a: [[0, "idle"], [24, "pose", { R: { on: "cup", at: [0, 0, 0] }, over: 10 }]],
		b: [[0, "idle"]],
	};
	const { clip } = buildClip(spec, scene);
	const minDist = minPairHipDist(clip, 0, 1);
	assert.ok(minDist >= 0.45, `A stepped onto B at [0, 0.9]: min hip dist ${(minDist * 100).toFixed(2)} cm (< 45 cm)`);
	console.log(`ok G4 other character B at [0, 0.9] kept clear: min hip dist ${(minDist * 100).toFixed(1)} cm`);
}

// 9. Moving character B crossing the corridor & two characters auto-stepping simultaneously stay clear of each other.
{
	const scene = {
		frames: 48,
		characters: [
			{ id: "a", at: [0, 0], heading: 0 },
			{ id: "b", at: [0.9, 0.5], heading: -90 },
		],
		props: [
			{ id: "counter", at: [0, 0.45, 1.38], size: [0.8, 0.9, 0.4] },
			{ id: "cup", at: [0, 0.95, 1.2], size: [0.08, 0.1, 0.08], moves: true },
		],
	};
	const spec = {
		a: [[0, "idle"], [24, "pose", { R: { on: "cup", at: [0, 0, 0] }, over: 10 }]],
		b: [[0, "walk", { to: [-0.9, 0.5], heading: -90 }]],
	};
	const { clip } = buildClip(spec, scene);
	const minDist = minPairHipDist(clip, 0, 1);
	assert.ok(minDist >= 0.45, `A walked into crossing B: min hip dist ${(minDist * 100).toFixed(2)} cm (< 45 cm)`);
	console.log(`ok G4 crossing character B avoided: min hip dist ${(minDist * 100).toFixed(1)} cm`);
}

// 10. Two characters both auto-stepping toward the same target stay separated (second sees first's inserted step).
{
	const scene = {
		frames: 48,
		characters: [
			{ id: "a", at: [-0.35, 0], heading: 0 },
			{ id: "b", at: [0.35, 0], heading: 0 },
		],
		props: [
			{ id: "counter", at: [0, 0.45, 1.38], size: [1.2, 0.9, 0.4] },
			{ id: "cup", at: [0, 0.95, 1.2], size: [0.08, 0.1, 0.08], moves: true },
		],
	};
	const spec = {
		a: [[0, "idle"], [24, "pose", { R: { on: "cup", at: [0, 0, 0] }, over: 10 }]],
		b: [[0, "idle"], [24, "pose", { L: { on: "cup", at: [0, 0, 0] }, over: 10 }]],
	};
	const { clip } = buildClip(spec, scene);
	const minDist = minPairHipDist(clip, 0, 1);
	assert.ok(minDist >= 0.45, `simultaneous auto-steps collided: min hip dist ${(minDist * 100).toFixed(2)} cm (< 45 cm)`);
	console.log(`ok G4 simultaneous two-character auto-step kept apart: min hip dist ${(minDist * 100).toFixed(1)} cm`);
}

// 11. Distant bystander B at [2.0, 0] does NOT block A from auto-stepping normally.
{
	const scene = {
		frames: 48,
		characters: [
			{ id: "a", at: [0, 0], heading: 0 },
			{ id: "b", at: [2.0, 0], heading: 0 },
		],
		props: [
			{ id: "counter", at: [0, 0.45, 1.38], size: [0.8, 0.9, 0.4] },
			{ id: "cup", at: [0, 0.95, 1.2], size: [0.08, 0.1, 0.08], moves: true },
		],
	};
	const spec = {
		a: [[0, "idle"], [24, "pose", { R: { on: "cup", at: [0, 0, 0] }, over: 10 }]],
		b: [[0, "idle"]],
	};
	const { clip, aux } = buildClip(spec, scene);
	assert.ok(hipsXZ(clip, 34)[1] > 0.45, "distant bystander does not prevent auto-step");
	assert.ok(maxHingeDeg(aux) < STEP_INSTEAD_DEG, "hinge stays under 30 deg with distant bystander");
	console.log("ok G4 distant bystander: auto-step unaffected");
}

console.log("PASS verify-gesture-auto-step");
