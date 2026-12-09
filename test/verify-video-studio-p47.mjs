#!/usr/bin/env node
// Video Studio Lot 4 (Pieds A) — floor height detection, slab recalibration in dressEpisodeSet, placementFacts, and manual guidance.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { FLOOR_MAX_TOP, FLOOR_TARGET_TOP, floorInfo, floorTopAt, isFloorSlab, recalibrateFloorSlabs } from "../bin/video-studio/floor-height.mjs";
import { placementFacts } from "../bin/video-studio/placement-facts.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";
import { readProjectDocument } from "../src/project.js";

const cube = (id, name, x, y, z, sx, sy, sz) => ({
	id, name, renderer: "cube", x, y, z, rot: 0, rotX: 0, rotZ: 0,
	scaleX: sx, scaleY: sy, scaleZ: sz, footprint: { width: 1, depth: 1 }, height: 1,
});

// 1. Pure floor-height & placementFacts checks
const raisedSlab = cube("sol-1", "Sol perle", 0, 0.003, 0, 6, 0.06, 5); // top = 0.063
const table = cube("table-1", "Table", 1.2, 0, 1, 1.2, 0.75, 0.8);
const counter = cube("comptoir-1", "Comptoir accueil", -1.8, 0, -1.8, 2.2, 0.95, 0.7);
const sidewalk = cube("trot-1", "Trottoir gris", 0, 0.02, 4, 20, 0.14, 2);
const rug = cube("tapis-1", "tapis_salon_plat", 0, 0.002, 0, 2.8, 0.012, 2.1);

assert.equal(isFloorSlab(raisedSlab), true, "6 cm wide floor slab detected");
assert.equal(isFloorSlab(table), false, "table is never a floor slab");
assert.equal(isFloorSlab(counter), false, "counter is never a floor slab");
assert.equal(isFloorSlab(sidewalk), false, "sidewalk is never a floor slab");
assert.equal(isFloorSlab(rug), false, "flat rug is not recalibrated as a floor slab");

const rawScene = { id: "set-hopital", objects: [raisedSlab, table, counter, sidewalk], stage: { floor: true, characters: [{ id: "a", subject: "Emma", x: -0.5, y: 0, z: -0.5, rot: 0, scale: 1 }] } };
assert.equal(floorInfo(rawScene).topY, 0.063);
assert.equal(floorTopAt(rawScene, 0, 0), 0.063);
const factsBefore = placementFacts(rawScene);
assert.ok(factsBefore.some((f) => f.kind === "floor_above_zero" && f.id === "sol-1"), "placementFacts flags floor slab > 1 cm");

const recal = recalibrateFloorSlabs(rawScene);
assert.equal(recal.length, 1);
assert.equal(recal[0].id, "sol-1");
assert.equal(recal[0].newTopY, FLOOR_TARGET_TOP);
assert.ok(raisedSlab.y + raisedSlab.scaleY <= FLOOR_MAX_TOP, "recalibrated floor top <= 1 cm");
assert.equal(table.y, 0, "table untouched");
assert.equal(counter.y, 0, "counter untouched");
assert.equal(sidewalk.y, 0.02, "sidewalk untouched");
assert.deepEqual(placementFacts(rawScene), [], "recalibrated floor reads clean in placementFacts");

// A 0.5 cm slab is left untouched
const okSlab = cube("sol-ok", "sol_salon", 0, -0.055, 0, 8.6, 0.06, 7.8); // top = 0.005
const okScene = { id: "set-salon", objects: [okSlab, rug], stage: { floor: true, characters: [] } };
assert.deepEqual(recalibrateFloorSlabs(okScene), [], "0.5 cm slab untouched");
assert.equal(okSlab.y, -0.055);
assert.equal(floorTopAt(okScene, 0, 0), 0.014, "floorTopAt includes rug under foot");
assert.equal(floorTopAt(okScene, 3, 0), 0.005, "floorTopAt reads slab outside rug");

// 2. dressEpisodeSet announces floor height, recalibrates 6 cm slab, leaves 0.5 cm slab + table/counter untouched
const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p47-"));
try {
	createEpisode({ slug: "p47-floor", title: "Floor Test", aspect: "9:16", script: ["Un pas sur le sol.", "Puis un autre."], rootDir: tmpRoot });
	await generateEpisodeVoice({ slug: "p47-floor", mock: true, rootDir: tmpRoot });
	const { episode } = readEpisode("p47-floor", { rootDir: tmpRoot });
	episode.sets = { hopital: { name: "Hôpital" }, salon: { name: "Salon" } };
	episode.shots = [
		{ id: "S1", set: "hopital", size: "WS", view: "front", subject: "Emma", action: "Emma attend" },
		{ id: "S2", set: "salon", size: "WS", view: "front", subject: "Emma", action: "Emma regarde" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "autre", shot: "S2" }];
	writeEpisode("p47-floor", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p47-floor", rootDir: tmpRoot });
	const synced = syncEpisodeScene({ slug: "p47-floor", rootDir: tmpRoot });

	// Set A: 6 cm raised floor slab + table + counter
	const dressedHigh = await dressEpisodeSet({
		slug: "p47-floor", set: "hopital",
		characters: [{ id: "char-a", subject: "Emma", x: -0.5, z: -0.5, tint: "#4a90d9" }],
		primitives: [
			{ kind: "cube", id: "sol-perle", name: "Sol perle", x: 0, y: 0.003, z: 0, scaleX: 6, scaleY: 0.06, scaleZ: 5, material: "clay", finish: "matte", color: "#e8e3dc" },
			{ kind: "cube", id: "table-1", name: "Table", x: 1.5, y: 0, z: 1.2, scaleX: 1.2, scaleY: 0.75, scaleZ: 0.8, material: "wood", color: "#9c7248" },
			{ kind: "cube", id: "comptoir-1", name: "Comptoir", x: -1.8, y: 0, z: -1.5, scaleX: 2.2, scaleY: 0.95, scaleZ: 0.7, material: "wood", color: "#8c6239" },
		],
		rootDir: tmpRoot,
	});
	assert.equal(dressedHigh.ok, true);
	assert.equal(typeof dressedHigh.floorTopY, "number", "dressEpisodeSet announces floorTopY");
	assert.ok(dressedHigh.floorTopY <= FLOOR_MAX_TOP, `expected floorTopY <= 0.01, got ${dressedHigh.floorTopY}`);
	assert.ok(Array.isArray(dressedHigh.recalibratedFloors) && dressedHigh.recalibratedFloors.length === 1, "dressEpisodeSet reports recalibratedFloors");
	assert.equal(dressedHigh.recalibratedFloors[0].id, "sol-perle");

	const docA = readProjectDocument(readFileSync(synced.projectFile, "utf8")).project;
	const hopital = docA.scenesDocument.scenes.find((s) => s.id === "set-hopital");
	const savedSlab = hopital.objects.find((o) => o.id === "sol-perle");
	const savedTable = hopital.objects.find((o) => o.id === "table-1");
	const savedCounter = hopital.objects.find((o) => o.id === "comptoir-1");
	assert.ok(savedSlab.y + savedSlab.scaleY <= FLOOR_MAX_TOP, "saved 6 cm slab top <= 1 cm");
	assert.equal(savedTable.y, 0, "saved table y untouched");
	assert.equal(savedCounter.y, 0, "saved counter y untouched");

	// Set B: 0.5 cm floor slab -> untouched
	const dressedOk = await dressEpisodeSet({
		slug: "p47-floor", set: "salon",
		characters: [{ id: "char-a", subject: "Emma", x: -0.5, z: -0.5, tint: "#4a90d9" }],
		primitives: [
			{ kind: "cube", id: "sol-salon", name: "sol_salon", x: 0, y: -0.055, z: 0, scaleX: 8, scaleY: 0.06, scaleZ: 7, material: "clay", finish: "matte", color: "#d4c3aa" },
		],
		rootDir: tmpRoot,
	});
	assert.equal(dressedOk.ok, true);
	assert.equal(dressedOk.floorTopY, 0.005, "dressEpisodeSet announces 0.005 m floor height");
	assert.equal(dressedOk.recalibratedFloors, undefined, "0.5 cm slab is not recalibrated");
	const docB = readProjectDocument(readFileSync(synced.projectFile, "utf8")).project;
	const salon = docB.scenesDocument.scenes.find((s) => s.id === "set-salon");
	assert.equal(salon.objects.find((o) => o.id === "sol-salon").y, -0.055, "0.5 cm slab y untouched");

	// 3. Manual includes floor/feet guidance on both agent and mcp surfaces
	for (const surface of ["agent", "mcp"]) {
		const text = videoManual({ surface });
		assert.match(text, /floor|sol/i, `${surface} manual mentions floor`);
		assert.match(text, /y\s*=\s*0/i, `${surface} manual explains y = 0 foot level`);
		assert.match(text, /1\s*cm|0\.01/i, `${surface} manual states the 1 cm floor top limit`);
	}

	console.log("PASS verify-video-studio-p47 (floor-height, placementFacts, dressEpisodeSet recalibration, manual guidance)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
