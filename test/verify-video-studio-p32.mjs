#!/usr/bin/env node
// A scene's stitched take over the frames no compiled shot covers (a cutaway or an insert nobody animates, a shot not
// animated yet): each character keeps the pose and place of the nearest compiled frame (the end of the shot before, or
// the start of the first one), never the x-bot's rest pose at its scene placement (a T-pose, often in the middle of a
// wide cutaway). An object a shot moved keeps its last place after that shot, and stands where the set puts it before.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import xBot from "../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { decodeRawTrack } from "../src/motion-v4/track/codec.js";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p32-"));
const SKEL = { model: "x-bot-tpose", names: xBot.bones.map((b) => b.name) }, BC = SKEL.names.length;
const slug = "p32-gaps";
const ROW = { rotX: 0, rotZ: 0, path: null, parent: null, attach: null, hidden: false, footprint: { width: 1, depth: 1 }, height: 1, supportY: 1 };
const TABLE = { ...ROW, id: "cube-1", name: "Table", renderer: "cube", x: 1.2, y: 0, z: 0.6, rot: 0, scaleX: 0.8, scaleY: 0.72, scaleZ: 0.5 };
const MUG = { ...ROW, id: "cube-2", name: "Mug", renderer: "cube", x: 1.2, y: 0.72, z: 0.45, rot: 0, scaleX: 0.08, scaleY: 0.1, scaleZ: 0.08 };
const projectOf = (paths) => readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
const near = (a, b, tol = 1e-4) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol);

try {
	createEpisode({ rootDir: tmpRoot, slug, title: "Trous", lang: "fr", aspect: "9:16", script: ["La cuisine au matin.", "Il prend sa tasse et la lève.", "La tasse fume."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { cuisine: { name: "Cuisine" } };
	episode.shots = [
		{ id: "S1", set: "cuisine", kind: "broll", size: "WS", view: "front", move: "static", focus: "Table", action: "La cuisine au matin" },
		{ id: "S2", set: "cuisine", size: "MS", view: "front", move: "static", action: "Character picks up the mug and lifts it" },
		{ id: "S3", set: "cuisine", kind: "insert", size: "CU", view: "front", move: "static", focus: "Mug", action: "La tasse fume" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "prend", shot: "S2" }, { at: "fume", shot: "S3" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const project = projectOf(paths), set = project.scenesDocument.scenes[0];
	set.objects = [...(set.objects ?? []), TABLE, MUG];
	Object.assign(set.stage.characters[0], { x: -0.5, z: 0.2, rot: 0 });
	writeFileSync(paths.projectFile, `${JSON.stringify(createProjectDocument({ ...project, name: "p32", savedAt: Date.now() }), null, 2)}\n`);

	// S2 alone is animated: a walk to the table, a hold of the mug, the mug lifted
	const s2 = await lowvisSceneForShot({ slug, shotId: "S2", rootDir: tmpRoot }), who = s2.scene.characters[0].id;
	const walked = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene: s2.scene, spec: { [who]: [[0, "walk", { to: [1.2, 0.05], facing: 0 }], [s2.frameCount - 14, "hold", { prop: "Mug", hand: "R" }], [s2.frameCount - 8, "pose", { R: [-0.15, 1.25, 0.3], over: 6 }]] } });
	assert.equal(walked.ok, true, walked.text);

	const scene = projectOf(paths).scenesDocument.scenes[0], shots = scene.shotDocument.shots, row = (id) => shots.find((s) => s.id === id);
	const take = decodeRawTrack(scene.stage.characters[0].motionTake.spec.raw, SKEL), sc = take.scale ?? 1;
	const hips = (f) => [0, 1, 2].map((a) => take.hips[f * 3 + a] * sc), rot = (f) => Array.from(take.rot.subarray(f * BC * 4, (f + 1) * BC * 4));
	const [a2, b2] = [Math.round(row("S2").startFrame), Math.round(row("S2").endFrame)];
	const lastCompiled = Math.min(b2, a2 + walked.clipFrames - 1);
	assert.ok(Math.round(row("S1").endFrame) < a2 && Math.round(row("S3").startFrame) > b2, "S1 before S2, S3 after it");

	// the cutaway before: the first compiled frame's pose and place (not the rest pose at the placement)
	const arm = SKEL.names.indexOf("LeftArm"), restArm = xBot.bones[arm].localQuat;
	for (const f of [0, Math.round(row("S1").endFrame)]) {
		assert.ok(near(hips(f), hips(a2), 1e-3), `f${f} (S1) stands where S2 starts (${hips(f).map((v) => v.toFixed(2))} against ${hips(a2).map((v) => v.toFixed(2))})`);
		assert.ok(near(rot(f), rot(a2)), `f${f} (S1) has S2's first pose`);
		assert.ok(!near(rot(f).slice(arm * 4, arm * 4 + 4), restArm, 1e-3), `f${f} (S1): not the x-bot rest arm`);
	}
	// the insert after: the last compiled frame's pose and place, at the table
	for (const f of [Math.round(row("S3").startFrame), Math.round(row("S3").endFrame)]) {
		assert.ok(near(hips(f), hips(lastCompiled), 1e-3), `f${f} (S3) stands where S2 ends (${hips(f).map((v) => v.toFixed(2))} against ${hips(lastCompiled).map((v) => v.toFixed(2))})`);
		assert.ok(near(rot(f), rot(lastCompiled)), `f${f} (S3) keeps S2's last pose`);
	}
	assert.ok(Math.hypot(hips(b2 + 1)[0] - 1.2, hips(b2 + 1)[2] - 0.05) < 0.25, "after S2 the body is still at the table, not back at its placement");

	// the mug: on the table over S1 (the set's place), lifted at the end of S2, kept there over S3
	const mug = take.objects["cube-2"], mugAt = (f) => [0, 1, 2].map((a) => mug.pos[f * 3 + a]);
	assert.ok(near(mugAt(0), [1.2, 0.72, 0.45], 1e-3), `over S1 the mug stands on the table (${mugAt(0)})`);
	assert.ok(mugAt(lastCompiled)[1] > 0.9, `the mug is lifted at the end of S2 (${mugAt(lastCompiled)[1].toFixed(2)})`);
	assert.ok(near(mugAt(Math.round(row("S3").startFrame)), mugAt(lastCompiled), 1e-4), `over S3 the mug stays where S2 left it (${mugAt(Math.round(row("S3").startFrame)).map((v) => v.toFixed(2))})`);
	console.log("p32 stitched gaps: ok");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
