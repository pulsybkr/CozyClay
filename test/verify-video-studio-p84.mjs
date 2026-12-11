#!/usr/bin/env node
// Video Studio p84 (real test lkh5cDooI4U, 2026-12-11) — video_dress_set on a synced episode: a named cast member takes
// over the stand-in "char-a" video_sync_scene seeds rather than standing beside it; removeIds removes a character by its
// id; dressing a set with no cast (B-roll and inserts only) seeds that set's cameras again on its own pieces, and never
// the cameras of another set.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { readProjectDocument } from "../src/project.js";

let failures = 0;
async function check(name, fn) {
	try {
		await fn();
		console.log(`PASS ${name}`);
	} catch (error) {
		failures += 1;
		console.log(`FAIL ${name} - ${error.stack?.split("\n").slice(0, 3).join(" | ") ?? error.message}`);
	}
}

const cube = (id, x, y, z, sx, sy, sz) => ({ id, name: id, kind: "cube", x, y, z, scaleX: sx, scaleY: sy, scaleZ: sz, color: "#8a7fb0" });
const shell = (half) => [
	cube("sol", 0, -0.04, 0, half * 2, 0.04, half * 2),
	cube("mur_fond", 0, 0, -half, half * 2, 2.6, 0.12), cube("mur_face", 0, 0, half, half * 2, 2.6, 0.12),
	cube("mur_gauche", -half, 0, 0, 0.12, 2.6, half * 2), cube("mur_droit", half, 0, 0, 0.12, 2.6, half * 2),
];

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p84-"));
try {
	createEpisode({ slug: "p84", title: "Distribution", aspect: "9:16", script: ["Elle attend dans la cuisine.", "La chaise est vide."], rootDir: tmpRoot });
	await generateEpisodeVoice({ slug: "p84", mock: true, rootDir: tmpRoot });
	const { episode } = readEpisode("p84", { rootDir: tmpRoot });
	episode.sets = { cuisine: { name: "Cuisine", environment: "Intérieur — cuisine" }, chambre: { name: "Chambre", environment: "Intérieur — chambre" } };
	episode.shots = [
		{ id: "S1", set: "cuisine", size: "MS", view: "front", subject: "Mère", action: "la Mère se tient debout, bras croisés" },
		{ id: "S2", set: "chambre", kind: "broll", size: "MS", view: "front", focus: "chaise_gaming" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "La", shot: "S2" }];
	writeEpisode("p84", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p84", rootDir: tmpRoot });
	syncEpisodeScene({ slug: "p84", rootDir: tmpRoot });

	const project = () => readProjectDocument(readFileSync(join(tmpRoot, "episodes", "p84", "project.cclayproject"), "utf8")).project;
	const sceneOf = (id) => project().scenesDocument.scenes.find((s) => s.id === `set-${id}`);
	const cameraOf = (set, shot) => sceneOf(set).shotDocument.shots.find((s) => s.id === shot).cameraKeys[0];

	await check("video_sync_scene seeds a stand-in char-a in the set with a cast shot, none in the B-roll set", () => {
		assert.deepEqual(sceneOf("cuisine").stage.characters.map((c) => c.id), ["char-a"]);
		assert.deepEqual(sceneOf("chambre").stage.characters, []);
	});

	await dressEpisodeSet({
		slug: "p84", set: "cuisine", rootDir: tmpRoot, primitives: shell(2),
		characters: [{ id: "lowvis-mere", subject: "Mère", x: 0.4, z: -0.8, rot: 0 }],
	});
	await check("a named cast member takes over the stand-in char-a: one body, at its own place", () => {
		const chars = sceneOf("cuisine").stage.characters;
		assert.equal(chars.length, 1, JSON.stringify(chars.map((c) => c.id)));
		assert.equal(chars[0].id, "lowvis-mere");
		assert.equal(chars[0].subject, "Mère");
		assert.equal(chars[0].x, 0.4);
		assert.equal(chars[0].z, -0.8);
	});

	await check("removeIds removes a character by its id", async () => {
		await dressEpisodeSet({ slug: "p84", set: "cuisine", rootDir: tmpRoot, refitCameras: false, characters: [{ id: "char-b", x: 1, z: 0 }] });
		assert.deepEqual(sceneOf("cuisine").stage.characters.map((c) => c.id).sort(), ["char-b", "lowvis-mere"]);
		await dressEpisodeSet({ slug: "p84", set: "cuisine", rootDir: tmpRoot, refitCameras: false, removeIds: ["char-b"] });
		assert.deepEqual(sceneOf("cuisine").stage.characters.map((c) => c.id), ["lowvis-mere"]);
	});

	await check("dressing a set with no cast seeds its cameras again inside the room, on its focus", async () => {
		const kitchenBefore = cameraOf("cuisine", "S1");
		const result = await dressEpisodeSet({
			slug: "p84", set: "chambre", rootDir: tmpRoot,
			primitives: [...shell(1.8), cube("chaise_gaming", -0.3, 0, -0.8, 0.6, 1.2, 0.6)],
		});
		const cam = { position: cameraOf("chambre", "S2").framing.pos };
		assert.ok(Math.abs(cam.position.x) < 1.8 && Math.abs(cam.position.z) < 1.8, `camera inside the room: ${JSON.stringify(cam.position)}`);
		assert.ok(!result.quality.issues.some((issue) => /hors du décor/.test(issue)), JSON.stringify(result.quality.issues));
		assert.deepEqual(cameraOf("cuisine", "S1"), kitchenBefore, "the kitchen's camera is left as it was");
	});

	await check("updates moves a piece already in the set (x, z, rot) and keeps its look", async () => {
		const result = await dressEpisodeSet({ slug: "p84", set: "chambre", rootDir: tmpRoot, updates: [{ id: "chaise_gaming", x: 0.2, z: -0.6, rot: 30, color: "#223344" }] });
		const chair = sceneOf("chambre").objects.find((o) => o.id === "chaise_gaming");
		assert.deepEqual([chair.x, chair.z, chair.rot, chair.color], [0.2, -0.6, 30, "#223344"]);
		assert.deepEqual(result.restyled.find((r) => r.id === "chaise_gaming").moved, ["x", "z", "rot"]);
		// an imported model: its id is the Studio's, its name the one the shot's scene gives
		const file = join(tmpRoot, "episodes", "p84", "project.cclayproject"), doc = JSON.parse(readFileSync(file, "utf8"));
		doc.scenes.scenes.find((s) => s.id === "set-chambre").objects.find((o) => o.name === "sol").id = "obj-imported-1";
		writeFileSync(file, JSON.stringify(doc));
		await dressEpisodeSet({ slug: "p84", set: "chambre", rootDir: tmpRoot, refitCameras: false, updates: [{ id: "sol", z: 0.1 }] });
		assert.equal(sceneOf("chambre").objects.find((o) => o.name === "sol").z, 0.1, "an id that is the piece's name moves it");
	});
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}

if (failures) {
	console.log(`\n${failures} check(s) failed`);
	process.exit(1);
}
console.log("\nverify-video-studio-p84: all checks passed");
