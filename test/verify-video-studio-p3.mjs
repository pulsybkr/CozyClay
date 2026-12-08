#!/usr/bin/env node
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import xBot from "../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { decodeRawTrack } from "../src/motion-v4/track/codec.js";
import { readProjectDocument } from "../src/project.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { animateEpisodeShot, lowvisSceneForShot, stitchSceneMotions } from "../bin/video-studio/motion-shots.mjs";
import { pickGridFrames, renderMotionGrid } from "../bin/video-studio/motiongrid.mjs";
import { runVideoCli } from "../bin/video-studio/cli.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p3-"));
const REST_SKEL = { model: "x-bot-tpose", names: xBot.bones.map((b) => b.name) };

try {
	// 1. Create a 2-shot episode on the same set
	createEpisode({
		rootDir: tmpRoot,
		slug: "p3-motion",
		title: "Test Animation Par Plan",
		lang: "fr",
		aspect: "9:16",
		script: [
			"Il avance doucement dans la pièce.",
			"Puis il salue la caméra avec enthousiasme !",
		],
	});
	await generateEpisodeVoice({ slug: "p3-motion", rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode("p3-motion", { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	episode.shots = [
		{ id: "S1", set: "salon", size: "WS", view: "front", move: "push", action: "Character walks forward" },
		{ id: "S2", set: "salon", size: "MS", view: "front34R", move: "static", action: "Character waves right hand" },
	];
	episode.edit = [
		{ at: "start", shot: "S1" },
		{ at: "salue", shot: "S2" },
	];
	writeEpisode("p3-motion", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p3-motion", rootDir: tmpRoot });
	syncEpisodeScene({ slug: "p3-motion", rootDir: tmpRoot });

	// 2. Read lowvis scene for S1
	const sceneS1 = await lowvisSceneForShot({ slug: "p3-motion", shotId: "S1", rootDir: tmpRoot });
	assert.equal(sceneS1.ok, true);
	assert.equal(sceneS1.scene.characters.length, 1);
	const charKey = sceneS1.scene.characters[0].id;
	assert.ok(sceneS1.frameCount >= 24);

	// 3. Compile real lowvis motion for S1 (walk forward) and S2 (wave) independently
	const animS1 = await animateEpisodeShot({
		slug: "p3-motion",
		shotId: "S1",
		spec: {
			[charKey]: [
				[0, "walk", { to: [0, 0.9] }],
				[sceneS1.frameCount - 1, "stand", {}],
			],
		},
		rootDir: tmpRoot,
	});
	assert.equal(animS1.ok, true, `S1 compile failed: ${animS1.text}`);
	assert.ok(existsSync(animS1.motionFile));
	assert.equal(animS1.stitched.length, 1);

	const sceneS2 = await lowvisSceneForShot({ slug: "p3-motion", shotId: "S2", rootDir: tmpRoot });
	const animS2 = await animateEpisodeShot({
		slug: "p3-motion",
		shotId: "S2",
		spec: {
			[charKey]: [
				[0, "turn", { to: 35 }],
				[12, "pose", { R: [0.35, 1.55, 0.35], lean: 6 }],
				[sceneS2.frameCount - 1, "stand", {}],
			],
		},
		rootDir: tmpRoot,
	});
	assert.equal(animS2.ok, true, `S2 compile failed: ${animS2.text}`);
	assert.ok(animS2.stitched[0].shots.includes("S1") && animS2.stitched[0].shots.includes("S2"));

	// 4. Verify stitched motionTake in project.cclayproject decodes cleanly & differs between S1 end and S2 start
	const reStitch = stitchSceneMotions({ slug: "p3-motion", sceneId: sceneS1.sceneId, rootDir: tmpRoot });
	assert.equal(reStitch.ok, true);
	const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
	assert.equal(parsed.ok, true);
	const charEntry = parsed.project.scenesDocument.scenes[0].stage.characters[0];
	assert.equal(charEntry.motionTake.schema, "cozyclay.take.v3");
	const decoded = decodeRawTrack(charEntry.motionTake.spec.raw, REST_SKEL);
	assert.equal(decoded.frameCount, parsed.project.scenesDocument.scenes[0].shotDocument.frameCount);
	const s1EndZ = decoded.hips[sceneS1.endFrame * 3 + 2];
	const s1StartZ = decoded.hips[sceneS1.startFrame * 3 + 2];
	const s2StartZ = decoded.hips[sceneS2.startFrame * 3 + 2];
	assert.ok(Math.abs(s1EndZ - s1StartZ) > 0.3, `S1 walk should move character in Z (${s1StartZ} -> ${s1EndZ})`);
	assert.ok(Math.abs(s2StartZ) < 0.25, `S2 independent clip should reset cleanly near origin (${s2StartZ})`);

	// 5. Motion flipbook grids (pickGridFrames + mock render)
	const picked = pickGridFrames(0, 59, 6);
	assert.equal(picked.length, 6);
	assert.equal(picked[0].frame, 0);
	assert.equal(picked[5].frame, 59);

	const grids = await renderMotionGrid({ slug: "p3-motion", count: 6, mock: true, rootDir: tmpRoot });
	assert.equal(grids.ok, true);
	assert.equal(grids.grids.length, 2);
	const jpgMagic = readFileSync(grids.grids[0].gridFile).subarray(0, 3);
	assert.deepEqual([...jpgMagic], [0xff, 0xd8, 0xff], "motion grid must be valid JPEG");

	// 6. CLI + MCP tools
	const cliScene = await runVideoCli(["motion-scene", "p3-motion", "S1"], { rootDir: tmpRoot });
	assert.equal(cliScene.ok, true);
	const cliGrid = await runVideoCli(["motiongrid", "p3-motion", "--shots", "S1", "--count", "6", "--mock"], { rootDir: tmpRoot });
	assert.equal(cliGrid.ok, true);

	const handlers = createToolHandlers();
	const byName = new Map(handlers.map((h) => [h.name, h]));
	const mcpScene = JSON.parse((await byName.get("video_shot_scene").handler({ slug: "p3-motion", shotId: "S1", rootDir: tmpRoot })).content[0].text);
	assert.equal(mcpScene.ok, true);
	const mcpAnim = JSON.parse((await byName.get("video_animate_shot").handler({
		slug: "p3-motion", shotId: "S2",
		spec: { [charKey]: [[0, "turn", { to: -30 }], [12, "pose", { L: [-0.35, 1.55, 0.35] }], [sceneS2.frameCount - 1, "stand", {}]] },
		rootDir: tmpRoot,
	})).content[0].text);
	assert.equal(mcpAnim.ok, true);
	const mcpGrid = await byName.get("video_motion_grid").handler({ slug: "p3-motion", shots: ["S2"], count: 6, mock: true, attachImage: true, rootDir: tmpRoot });
	assert.equal(JSON.parse(mcpGrid.content[0].text).ok, true);
	assert.equal(mcpGrid.content[1].type, "image");
	assert.equal(mcpGrid.content[1].mimeType, "image/jpeg");

	console.log("PASS verify-video-studio-p3 (real lowvis per-shot compile, raw-track stitching, motiongrid, CLI, MCP)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
