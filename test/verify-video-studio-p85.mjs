#!/usr/bin/env node
// Video Studio p85 (real test lkh5cDooI4U, plan S13, 2026-12-12) — a B-roll or insert aimed at a focus sees the solid
// pieces of the set, not only its walls: a car parked between the camera and the focus makes the camera take a clear
// nearby view (size and move kept) and say so; without it the camera is the one it always was (the car removed, the
// same camera comes back); with every view hidden the camera is kept and the answer names the obstacle.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { frameEpisodeShots } from "../bin/video-studio/frame-shots.mjs";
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
const half = 6;
const shell = [
	cube("sol", 0, -0.04, 0, half * 2, 0.04, half * 2),
	cube("mur_fond", 0, 0, -half, half * 2, 2.6, 0.12), cube("mur_face", 0, 0, half, half * 2, 2.6, 0.12),
	cube("mur_gauche", -half, 0, 0, 0.12, 2.6, half * 2), cube("mur_droit", half, 0, 0, 0.12, 2.6, half * 2),
];

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p85-"));
try {
	createEpisode({ slug: "p85", title: "Rue", aspect: "9:16", script: ["Le Joueur 2 attend dans la rue."], rootDir: tmpRoot });
	await generateEpisodeVoice({ slug: "p85", mock: true, rootDir: tmpRoot });
	const { episode } = readEpisode("p85", { rootDir: tmpRoot });
	episode.sets = { rue: { name: "Rue", environment: "Extérieur — rue" } };
	episode.shots = [{ id: "S1", set: "rue", kind: "broll", size: "MS", view: "front", focus: "borne" }];
	episode.edit = [{ at: "start", shot: "S1" }];
	writeEpisode("p85", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p85", rootDir: tmpRoot });
	syncEpisodeScene({ slug: "p85", rootDir: tmpRoot });

	const sceneOf = () => readProjectDocument(readFileSync(join(tmpRoot, "episodes", "p85", "project.cclayproject"), "utf8")).project.scenesDocument.scenes.find((s) => s.id === "set-rue");
	const camera = () => sceneOf().shotDocument.shots.find((s) => s.id === "S1").cameraKeys.map((k) => k.framing);
	const dress = (extra) => dressEpisodeSet({ slug: "p85", set: "rue", rootDir: tmpRoot, ...extra });
	const target = { x: 0.5, z: -1 };

	await dress({ primitives: [...shell, cube("borne", target.x, 0, target.z, 0.5, 1, 0.5)] });
	const free = camera();
	const cam = free[0].pos, dist = Math.hypot(cam.x - target.x, cam.z - target.z);
	const stand = (id, f, w, h) => cube(id, target.x + (cam.x - target.x) * f, 0, target.z + (cam.z - target.z) * f, w, h, w);

	await check("without an obstacle the camera is the one the focus alone gives (a car far behind the focus changes nothing)", async () => {
		await dress({ primitives: [cube("voiture", target.x - (cam.x - target.x), 0, target.z - (cam.z - target.z), 2, 1.4, 4)] });
		assert.deepEqual(camera(), free);
		await dress({ removeIds: ["voiture"] });
		assert.deepEqual(camera(), free);
	});

	let moved;
	await check("a car between the camera and the focus: a clear nearby view is written and told", async () => {
		const result = await dress({ primitives: [stand("voiture", 0.5, 0.8, 1.0)] });
		moved = camera();
		assert.notDeepEqual(moved, free, "the camera moved");
		assert.ok(Math.abs(moved[0].pos.x - cam.x) + Math.abs(moved[0].pos.z - cam.z) + Math.abs(moved[0].pos.y - cam.y) > 0.3);
		assert.ok(result.warnings?.some((w) => /voiture/.test(w) && /instead/.test(w)), JSON.stringify(result.warnings));
	});

	await check("video_frame_shot asked again on the blocked camera tells the view it took", async () => {
		await dress({ removeIds: ["voiture"], refitCameras: false });
		await dress({ primitives: [stand("voiture", 0.5, 0.8, 1.0)], refitCameras: false });
		const shot = frameEpisodeShots({ slug: "p85", rootDir: tmpRoot, shotId: "S1" }).shots[0];
		assert.equal(shot.status, "framed");
		assert.ok(shot.changed?.because.includes("voiture"), JSON.stringify(shot));
		assert.ok(shot.notes.some((n) => /voiture/.test(n)), JSON.stringify(shot.notes));
		assert.deepEqual(camera(), moved);
	});

	await check("the car removed, the camera comes back to the free one", async () => {
		await dress({ removeIds: ["voiture"] });
		assert.deepEqual(camera(), free);
	});

	await check("every view hidden: the camera is kept and the answer names the obstacle", async () => {
		const ring = Array.from({ length: 16 }, (_, i) => {
			const a = (i / 16) * Math.PI * 2, r = dist * 0.6;
			return cube(`voiture_${i}`, target.x + Math.sin(a) * r, 0, target.z + Math.cos(a) * r, 1.4, 4, 1.4);
		});
		const result = await dress({ primitives: ring });
		assert.deepEqual(camera(), free, "the camera is kept");
		assert.ok(result.warnings?.some((w) => /voiture_\d+/.test(w) && /move the object/.test(w)), JSON.stringify(result.warnings));
		const shot = frameEpisodeShots({ slug: "p85", rootDir: tmpRoot, shotId: "S1" }).shots[0];
		assert.equal(shot.status, "framed");
		assert.ok(shot.notes.some((n) => /voiture_\d+/.test(n) && /change the view/.test(n)), JSON.stringify(shot.notes));
	});
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}

if (failures) {
	console.log(`\n${failures} check(s) failed`);
	process.exit(1);
}
console.log("\nverify-video-studio-p85: all checks passed");
