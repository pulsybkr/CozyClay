#!/usr/bin/env node
// Video Studio Lot 4 (Pieds A) — foot-to-floor check (feet-check.mjs) and stale compiled shot detection (stale-shots.mjs).
import assert from "node:assert/strict";
import xBot from "../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { encodeRawTrack } from "../src/motion-v4/track/codec.js";
import { TRACK_RIG } from "../src/lowvis/studio/take.js";
import { FLOAT_M, UNDER_FLOOR_M, feetIssues } from "../bin/video-studio/feet-check.mjs";
import { STALE_HEIGHT_M, staleShotIssues } from "../bin/video-studio/stale-shots.mjs";

const BONE_NAMES = xBot.bones.map((b) => b.name);
const BONE_COUNT = BONE_NAMES.length;
const REST_HIPS_Y = xBot.bones[0].worldPos[1] * 0.01; // ~1.043 m

/** Build a standing raw track at world (x, z) with vertical sole offset `liftY` and optional horizontal run speed (m/s). */
function makeStandingTake({ frames = 24, x = 0, z = 0, liftY = 0, runSpeed = 0 } = {}) {
	const rot = new Float32Array(frames * BONE_COUNT * 4);
	const hips = new Float32Array(frames * 3);
	for (let f = 0; f < frames; f += 1) {
		hips[f * 3] = x + (runSpeed * f) / 24;
		hips[f * 3 + 1] = REST_HIPS_Y + liftY;
		hips[f * 3 + 2] = z;
		for (let b = 0; b < BONE_COUNT; b += 1) {
			const q = b === 0 ? xBot.bones[0].worldQuat : xBot.bones[b].localQuat;
			const off = (f * BONE_COUNT + b) * 4;
			rot[off] = q[0]; rot[off + 1] = q[1]; rot[off + 2] = q[2]; rot[off + 3] = q[3];
		}
	}
	const raw = encodeRawTrack({ schema: "cozyclay.take.v3", fps: 24, frameCount: frames, rig: TRACK_RIG, bones: BONE_NAMES, rot, hips });
	return { schema: "cozyclay.take.v3", rig: TRACK_RIG, spec: { schema: "cozyclay.motion-spec.v1", fps: 24, frames, raw }, placement: { position: [x, 0, z], yaw: 0 } };
}

const cube = (id, name, x, y, z, sx, sy, sz) => ({
	id, name, renderer: "cube", x, y, z, rot: 0, rotX: 0, rotZ: 0,
	scaleX: sx, scaleY: sy, scaleZ: sz, footprint: { width: 1, depth: 1 }, height: 1,
});
const shotRow = (id, startFrame = 0, endFrame = 23) => ({ id, startFrame, endFrame });
const charWith = (id, subject, takeOpts) => ({
	id, subject, x: takeOpts.x ?? 0, y: 0, z: takeOpts.z ?? 0, rot: 0, scale: 1, hidden: false,
	model: TRACK_RIG, motionTake: makeStandingTake(takeOpts),
});

assert.equal(UNDER_FLOOR_M, 0.02);
assert.equal(FLOAT_M, 0.03);
assert.equal(STALE_HEIGHT_M, 0.02);

// 1. feetIssues: floor slab at +6 cm -> signals feet under floor ~ -6 cm
const highFloorScene = {
	id: "set-hopital",
	objects: [cube("sol-perle", "Sol perle", 0, 0, 0, 6, 0.06, 5)],
	stage: { floor: true, characters: [charWith("char-a", "Emma", { x: 0, z: 0, liftY: 0 })] },
	shotDocument: { shots: [shotRow("S35")] },
};
const resHigh = feetIssues(highFloorScene);
assert.equal(resHigh.notes.length, 1, `expected 1 note, got: ${JSON.stringify(resHigh.notes)}`);
assert.equal(resHigh.findings[0].kind, "under_floor");
assert.equal(resHigh.findings[0].shotId, "S35");
assert.equal(resHigh.findings[0].character, "Emma");
assert.ok(resHigh.findings[0].worstCm <= -5.5 && resHigh.findings[0].worstCm >= -6.5, `expected ~-6 cm, got ${resHigh.findings[0].worstCm}`);
assert.match(resHigh.notes[0], /S35.*Emma.*sous le sol/i);

// 2. feetIssues: floor at 0 (or +0.4 cm) -> 0 notes
const flatFloorScene = {
	id: "set-hopital",
	objects: [cube("sol-perle", "Sol perle", 0, -0.056, 0, 6, 0.06, 5)],
	stage: { floor: true, characters: [charWith("char-a", "Emma", { x: 0, z: 0, liftY: 0 })] },
	shotDocument: { shots: [shotRow("S35")] },
};
const resFlat = feetIssues(flatFloorScene);
assert.deepEqual(resFlat.notes, [], "floor at +0.4 cm produces 0 notes");
assert.deepEqual(resFlat.findings, []);

// 3. feetIssues: floating standing character at +15 cm -> signals floating
const floatScene = {
	id: "set-salon",
	objects: [cube("sol-salon", "sol_salon", 0, -0.055, 0, 8, 0.06, 7)],
	stage: { floor: true, characters: [charWith("char-a", "Katie", { x: 0, z: 0, liftY: 0.15 })] },
	shotDocument: { shots: [shotRow("S9")] },
};
const resFloat = feetIssues(floatScene);
assert.equal(resFloat.notes.length, 1, `expected 1 floating note, got: ${JSON.stringify(resFloat.notes)}`);
assert.equal(resFloat.findings[0].kind, "floating");
assert.equal(resFloat.findings[0].shotId, "S9");
assert.ok(resFloat.findings[0].worstCm >= 13.5 && resFloat.findings[0].worstCm <= 15.5, `expected ~+14.5 cm, got ${resFloat.findings[0].worstCm}`);
assert.match(resFloat.notes[0], /S9.*Katie.*flotte/i);

// 4. feetIssues: fast running airborne phase (> 1.8 m/s) is NOT flagged as floating
const runScene = {
	id: "set-couloir",
	objects: [],
	stage: { floor: true, characters: [charWith("char-a", "Lina", { x: 0, z: 0, liftY: 0.08, runSpeed: 3.5 })] },
	shotDocument: { shots: [shotRow("S18")] },
};
const resRun = feetIssues(runScene);
assert.deepEqual(resRun.notes, [], "running airborne frames are excluded from floating notes");

// 5. staleShotIssues: 18 cm rug replaced by 1.2 cm rug -> signals S9 as stale
const compiledS9 = {
	shotId: "S9",
	scene: {
		characters: [{ id: "char_a", at: [-0.2, -0.95] }, { id: "char_b", at: [1.55, -0.35] }],
		props: [
			{ id: "tapis_salon", at: [-0.2, 0.09, -0.45], size: [3, 0.18, 2.25] },
			{ id: "sofa", at: [-0.2, 0.48, -1.55], size: [2, 0.96, 1] },
			{ id: "badge_loin", at: [3.2, 0.75, 2.8], size: [0.15, 0.05, 0.15] },
		],
	},
	spec: { char_b: [[0, "idle", {}]] },
};
const modifiedSalon = {
	id: "set-salon",
	objects: [
		cube("sol_salon", "sol_salon", 0, -0.055, 0, 8.6, 0.06, 7.8),
		cube("tapis_salon_plat", "tapis_salon_plat", -0.2, 0.002, -0.45, 2.8, 0.012, 2.1),
		cube("sofa", "sofa", -0.2, 0, -1.55, 2, 0.96, 1),
	],
	stage: { floor: true, characters: [] },
};
const resStale = staleShotIssues(modifiedSalon, [{ shotId: "S9", motion: compiledS9 }]);
assert.equal(resStale.notes.length, 1, `expected S9 stale note, got: ${JSON.stringify(resStale.notes)}`);
assert.equal(resStale.stale[0].shotId, "S9");
assert.equal(resStale.stale[0].propId, "tapis_salon");
assert.equal(resStale.stale[0].reason, "removed");
assert.ok(resStale.stale[0].deltaM > 0.15, "deltaM captures ~16.6 cm drop");
assert.match(resStale.notes[0], /S9.*tapis_salon.*video_animate_shot/i);

// 6. staleShotIssues: unchanged set (even if unrelated faraway prop changed) -> 0 issues
const unchangedSalon = {
	id: "set-salon",
	objects: [
		cube("sol_salon", "sol_salon", 0, -0.055, 0, 8.6, 0.06, 7.8),
		cube("tapis_salon", "tapis_salon", -0.2, 0, -0.45, 3, 0.18, 2.25),
		cube("sofa", "sofa", -0.2, 0, -1.55, 2, 0.96, 1),
		cube("badge_loin", "badge_loin", 3.2, 0.9, 2.8, 0.15, 0.12, 0.15),
	],
	stage: { floor: true, characters: [] },
};
const resClean = staleShotIssues(unchangedSalon, [{ shotId: "S9", motion: compiledS9 }]);
assert.deepEqual(resClean.notes, [], "unchanged supporting props produce 0 stale notes");
assert.deepEqual(resClean.stale, []);

console.log("PASS verify-video-studio-p48 (feetIssues under_floor/clean/floating/run + staleShotIssues removed/unchanged)");
