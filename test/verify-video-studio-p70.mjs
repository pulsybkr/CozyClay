#!/usr/bin/env node
// Lot C point 2 (p70): Studio-path floor slab placement (src/studio-support-gap.js liftOffDeck + DECK_LIFT_M) aligns
// wide thin floor slabs so their TOP sits at deckY + DECK_LIFT_M (+3 mm) instead of lifting their bottom (which raised
// a 6 cm slab to +6.3 cm and sank characters' feet at y = 0). Ordinary solids, curbs, platforms and rugs still lift by
// their bottom. Also checks Lot 4 report post-Lot-7 updated figures.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import xBot from "../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { encodeRawTrack } from "../src/motion-v4/track/codec.js";
import { TRACK_RIG } from "../src/lowvis/studio/take.js";
import { DECK_LIFT_M, isDeckFloorSlab, liftOffDeck } from "../src/studio-support-gap.js";
import { arrangement, placementChecks } from "../src/studio-agent-commands.js";
import { validateStudioCommand } from "../src/studio-agent-protocol.js";
import { createCharacterEntry } from "../src/scenes.js";
import { normalizeSceneObject } from "../src/scene-objects.js";
import { createShotAuthoringDocument } from "../src/shot-authoring.js";
import { floorInfo, FLOOR_MAX_TOP } from "../bin/video-studio/floor-height.mjs";
import { placementFacts } from "../bin/video-studio/placement-facts.mjs";
import { feetIssues } from "../bin/video-studio/feet-check.mjs";

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `expected ${a} ≈ ${b}`);

function studioFixture() {
	const state = {
		host: { workspaceId: "ws", documentEpoch: "doc", sceneId: "set-hopital", sceneEpoch: "ep" },
		frame: 0, frameCount: 48, floorY: 0, activeCharacterId: "emma", selectedShotId: null,
		objects: [], characters: [createCharacterEntry({ id: "emma", subject: "Emma" })],
		shotDocument: createShotAuthoringDocument({ frameCount: 48 }),
		camera: { position: { x: 0, y: 1.6, z: 5 }, lookAt: { x: 0, y: 1, z: 0 }, focalMm: 35 },
		filmback: { sensorId: "fullFrame", aspectRatio: 9 / 16 }, manual: false,
	};
	const ports = {
		bounds: ({ entity }) => ({
			min: { x: entity.x - 0.25, y: entity.y, z: entity.z - 0.15 },
			max: { x: entity.x + 0.25, y: entity.y + 1.7, z: entity.z + 0.15 },
		}),
	};
	const apply = (args) => {
		const plan = arrangement(validateStudioCommand({ name: "arrange_objects", args }), state, ports);
		state.objects = plan.draft;
		return plan;
	};
	return { state, ports, apply };
}

function standingTake(frames = 24) {
	const bones = xBot.bones.map((b) => b.name), n = bones.length;
	const rot = new Float32Array(frames * n * 4), hips = new Float32Array(frames * 3);
	const restY = xBot.bones[0].worldPos[1] * 0.01;
	for (let f = 0; f < frames; f += 1) {
		hips[f * 3 + 1] = restY;
		for (let b = 0; b < n; b += 1) {
			const q = b === 0 ? xBot.bones[0].worldQuat : xBot.bones[b].localQuat;
			rot.set(q, (f * n + b) * 4);
		}
	}
	const raw = encodeRawTrack({ schema: "cozyclay.take.v3", fps: 24, frameCount: frames, rig: TRACK_RIG, bones, rot, hips });
	return { schema: "cozyclay.take.v3", rig: TRACK_RIG, spec: { schema: "cozyclay.motion-spec.v1", fps: 24, frames, raw }, placement: { position: [0, 0, 0], yaw: 0 } };
}

// 1. Unit checks: isDeckFloorSlab & liftOffDeck
{
	const slab = { id: "sol-1", name: "Sol perle", renderer: "cube", x: 0, y: 0, z: 0, rotX: 0, rotZ: 0, scaleX: 6, scaleY: 0.06, scaleZ: 5, footprint: { width: 1, depth: 1 }, height: 1 };
	assert.equal(isDeckFloorSlab(slab), true, "6 cm wide floor slab detected");
	assert.equal(isDeckFloorSlab({ ...slab, name: "Trottoir gris" }), false, "sidewalk excluded");
	assert.equal(isDeckFloorSlab({ ...slab, name: "tapis_salon" }), false, "rug excluded");
	assert.equal(isDeckFloorSlab({ ...slab, name: "Estrade" }), false, "platform excluded");
	assert.equal(isDeckFloorSlab({ ...slab, name: "Table basse" }), false, "furniture excluded");
	assert.equal(isDeckFloorSlab({ ...slab, scaleX: 1, scaleZ: 1 }), false, "narrow tile excluded");
	assert.equal(isDeckFloorSlab({ ...slab, scaleY: 0.2 }), false, "thick 20 cm block excluded");
	assert.equal(isDeckFloorSlab({ ...slab, rotX: 5 }), false, "tilted slab excluded");

	const lifted = new Set();
	const out = liftOffDeck(slab, true, (e) => e.y, 0, (e, p) => ({ ...e, ...p }), lifted);
	near(out.y, DECK_LIFT_M - 0.06);
	near(out.y + out.scaleY, DECK_LIFT_M);
	assert.equal(lifted.has("sol-1"), true);
	const loaded = normalizeSceneObject({ ...slab, y: -0.056 });
	near(loaded.y, -0.056);
	assert.equal(normalizeSceneObject({ id: "c1", renderer: "cube", y: -0.056 }).y, 0, "ordinary cube still clamps y >= 0");
}

// 2. End-to-end Studio arrange_objects: 6 cm hospital floor slab + stacked prop + ordinary props
{
	const f = studioFixture();
	const plan = f.apply({
		ops: [
			{ op: "create", source: { kind: "cube" }, name: "Sol perle", scale: { x: 6, y: 0.06, z: 5 }, position: { world: { x: 0, y: 0, z: 0 } } },
			{ op: "create", source: { kind: "cube" }, name: "Table", scale: { x: 1.2, y: 0.75, z: 0.8 }, position: { onObject: "Sol perle", offsetXZ: { x: 1.5, z: 1.2 } } },
			{ op: "create", source: { kind: "cube" }, name: "Trottoir gris", scale: { x: 8, y: 0.08, z: 2 }, position: { world: { x: 0, y: 0, z: 5 } } },
			{ op: "create", source: { kind: "cube" }, name: "tapis_salon", scale: { x: 2.5, y: 0.015, z: 2 }, position: { world: { x: 5, y: 0, z: 0 } } },
			{ op: "create", source: { kind: "cube" }, name: "Caisse", scale: { x: 0.8, y: 0.8, z: 0.8 }, position: { world: { x: -4, y: 0, z: 0 } } },
		],
	});
	const by = (name) => f.state.objects.find((o) => o.name === name);
	const sol = by("Sol perle");
	const table = by("Table");
	const curb = by("Trottoir gris");
	const rug = by("tapis_salon");
	const crate = by("Caisse");

	near(sol.y, DECK_LIFT_M - 0.06);
	near(sol.y + sol.scaleY, DECK_LIFT_M);
	assert.ok(sol.y + sol.scaleY <= FLOOR_MAX_TOP, "Studio-placed 6 cm slab top stays <= 1 cm");
	near(table.y, DECK_LIFT_M);
	near(curb.y, DECK_LIFT_M);
	near(rug.y, DECK_LIFT_M);
	near(crate.y, DECK_LIFT_M);
	assert.deepEqual(plan.warnings.filter((w) => w.code === "CLAMPED"), [], "slab top alignment is not a clamp");

	// Idempotent when re-placed at world y = 0
	const again = arrangement(validateStudioCommand({ name: "arrange_objects", args: { ops: [{ op: "update", id: sol.id, position: { world: { x: 0, y: 0, z: 0 } } }] } }), f.state, f.ports);
	assert.strictEqual(again.draft, f.state.objects, "re-placing the floor slab at y=0 is idempotent");

	// Zero support gap on the floor slab itself
	const check = placementChecks([sol.id], f.state, f.ports);
	assert.equal(check.supportGapM[sol.id], 0);
	assert.deepEqual(check.unsupportedIds, []);

	// Zero floor_above_zero in placementFacts and zero feetIssues for a standing character at y=0
	const scene = {
		id: "set-hopital",
		objects: [sol, table],
		stage: { floor: true, characters: [{ id: "char-a", subject: "Emma", x: 0, y: 0, z: 0, rot: 0, scale: 1, hidden: false, model: TRACK_RIG, motionTake: standingTake() }] },
		shotDocument: { shots: [{ id: "S35", startFrame: 0, endFrame: 23 }] },
	};
	assert.equal(floorInfo(scene).topY, DECK_LIFT_M);
	assert.deepEqual(placementFacts(scene).filter((r) => r.kind === "floor_above_zero"), []);
	assert.deepEqual(feetIssues(scene).notes, [], "standing character on Studio-placed 6 cm slab has 0 feetIssues");
}

// 3. Lot 4 report carries updated post-Lot-7 figures and Studio path reference
{
	const report = readFileSync("docs/notes/lot4-pieds-a-2026-12-09.md", "utf8");
	assert.match(report, /-6,3 cm/, "Lot 4 report updated with post-Lot-7 hospital -6.3 cm");
	assert.match(report, /-5,5 cm/, "Lot 4 report updated with post-Lot-7 street -5.5 cm");
	assert.match(report, /0 note \/ 0 alerte/, "Lot 4 report updated with 0 alerts after street recalibration");
	assert.match(report, /Lot C.*DECK_LIFT_M|DECK_LIFT_M.*Lot C/s, "Lot 4 report notes Lot C Studio-path fix");
}

console.log("PASS verify-video-studio-p70 (Lot C point 2: Studio floor slab top at +3 mm, feetIssues clean, Lot 4 report updated)");
