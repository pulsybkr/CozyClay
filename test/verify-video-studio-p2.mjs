#!/usr/bin/env node
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readProjectDocument } from "../src/project.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { computeShotFraming, syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { normalizeSizeKey, normalizeViewKey } from "../bin/video-studio/framing.mjs";
import { renderEpisodeStills } from "../bin/video-studio/stills.mjs";
import { buildEpisodeStoryboard } from "../bin/video-studio/board.mjs";
import { runVideoCli } from "../bin/video-studio/cli.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p2-"));

try {
	// 1. Camera framing derivation
	const f916 = computeShotFraming({ size: "WS", view: "front", move: "push", aspect: "9:16" });
	const f169 = computeShotFraming({ size: "WS", view: "front", move: "push", aspect: "16:9" });
	assert.ok(f916.start.pos.z > f169.start.pos.z, "9:16 portrait should pull back slightly vs 16:9");
	assert.ok(f916.end.pos.z < f916.start.pos.z, "push move should move camera closer");
	const fLow = computeShotFraming({ size: "CU", view: "low", move: "orbitL", aspect: "9:16" });
	assert.ok(fLow.start.pos.y < 1.0, "low view should sit below chest height");
	assert.notEqual(fLow.start.pos.x, fLow.end.pos.x, "orbitL should change X");
	assert.equal(normalizeSizeKey("medium-wide shot"), "MWS");
	assert.equal(normalizeSizeKey("close-up"), "CU");
	assert.equal(normalizeViewKey("front three-quarter"), "front34r");
	assert.equal(normalizeViewKey("profile"), "sider");

	// 2. Episode + mock voice + multi-set timeline
	createEpisode({
		rootDir: tmpRoot,
		slug: "p2-pilot",
		title: "Et si la gravité disparaissait ?",
		lang: "fr",
		aspect: "9:16",
		script: [
			"Et si la gravité disparaissait pendant dix secondes ?",
			"Tout s'envole dans le salon, puis dans la rue !",
			"Dix secondes plus tard, tout retombe.",
		],
	});
	await generateEpisodeVoice({ slug: "p2-pilot", rootDir: tmpRoot, mock: true });

	const { episode, paths } = readEpisode("p2-pilot", { rootDir: tmpRoot });
	episode.sets = {
		salon: { name: "Salon", environment: "cozy living room", style: "warm toon" },
		rue: { name: "Rue", environment: "sunny city street", style: "crisp toon" },
	};
	episode.shots = [
		{ id: "S1", set: "salon", size: "WS", view: "front", move: "push", subject: "Hero", action: "Hero stands in living room" },
		{ id: "S2", set: "salon", size: "CU", view: "low", move: "handheld", subject: "Hero", action: "Feet lift off floor" },
		{ id: "S3", set: "rue", size: "MWS", view: "high", move: "orbitR", subject: "Street", action: "Cars float above road" },
	];
	episode.edit = [
		{ at: "start", shot: "S1" },
		{ at: "s'envole", shot: "S2" },
		{ at: "rue", shot: "S3" },
		{ at: "retombe", shot: "S1", reverse: true },
	];
	episode.fx = [{ at: "S2", type: "flash", durationFrames: 2 }];
	writeEpisode("p2-pilot", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p2-pilot", rootDir: tmpRoot });

	// 3. Sync sets & shots into native CozyClay v5 .cclayproject
	const synced = syncEpisodeScene({ slug: "p2-pilot", rootDir: tmpRoot });
	assert.equal(synced.ok, true);
	assert.equal(synced.sets.length, 2);
	assert.equal(synced.totalShots, 3);
	assert.ok(existsSync(paths.projectFile));

	const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
	assert.equal(parsed.ok, true);
	assert.equal(parsed.project.scenesDocument.scenes.length, 2);
	assert.equal(parsed.project.scenesDocument.scenes[0].stage.shotAspect, "9:16");
	assert.equal(parsed.project.scenesDocument.scenes[0].shotDocument.shots.length, 2);
	assert.equal(parsed.project.scenesDocument.scenes[1].shotDocument.shots.length, 1);

	// 4. Non-destructive re-sync preserves custom props and manual camera edits
	const rawProject = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	rawProject.scenes.scenes[0].objects.push({ id: "custom-lamp", kind: "box", x: 1.5, y: 0, z: -1 });
	rawProject.scenes.scenes[0].shotDocument.shots[0].cameraKeys[0].framing.pos.x = 2.25;
	writeFileSync(paths.projectFile, JSON.stringify(rawProject, null, 2));

	syncEpisodeScene({ slug: "p2-pilot", rootDir: tmpRoot });
	const reRead = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	assert.equal(reRead.scenes.scenes[0].objects.length, 1);
	assert.equal(reRead.scenes.scenes[0].objects[0].id, "custom-lamp");
	assert.equal(reRead.scenes.scenes[0].shotDocument.shots[0].cameraKeys[0].framing.pos.x, 2.25);

	// resetCameras resets manual framing
	syncEpisodeScene({ slug: "p2-pilot", rootDir: tmpRoot, resetCameras: true });
	const afterReset = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	assert.notEqual(afterReset.scenes.scenes[0].shotDocument.shots[0].cameraKeys[0].framing.pos.x, 2.25);

	// 5. Stills rendering (offline mock) + hash caching + invalidation
	const stills1 = await renderEpisodeStills({ slug: "p2-pilot", rootDir: tmpRoot, mock: true });
	assert.equal(stills1.ok, true);
	assert.equal(stills1.width, 540);
	assert.equal(stills1.height, 960);
	assert.equal(stills1.rendered, 3);
	assert.equal(stills1.cached, 0);
	const pngMagic = readFileSync(stills1.stills[0].path).subarray(0, 4);
	assert.deepEqual([...pngMagic], [0x89, 0x50, 0x4e, 0x47], "still must be valid PNG");

	const stills2 = await renderEpisodeStills({ slug: "p2-pilot", rootDir: tmpRoot, mock: true });
	assert.equal(stills2.rendered, 0);
	assert.equal(stills2.cached, 3);

	// Modifying only the 'rue' scene invalidates only S3
	const projEdit = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	projEdit.scenes.scenes[1].objects.push({ id: "street-car", kind: "box", x: 0, y: 0.5, z: -2 });
	writeFileSync(paths.projectFile, JSON.stringify(projEdit, null, 2));
	const stills3 = await renderEpisodeStills({ slug: "p2-pilot", rootDir: tmpRoot, mock: true });
	assert.equal(stills3.rendered, 1);
	assert.equal(stills3.cached, 2);

	// 6. Captioned storyboard contact sheet (segments & shots)
	const boardSeg = buildEpisodeStoryboard({ slug: "p2-pilot", rootDir: tmpRoot, mode: "segments" });
	assert.equal(boardSeg.ok, true);
	assert.equal(boardSeg.tiles, 4);
	assert.equal(boardSeg.missingStills.length, 0);
	const jpgMagic = readFileSync(boardSeg.storyboardFile).subarray(0, 3);
	assert.deepEqual([...jpgMagic], [0xff, 0xd8, 0xff], "storyboard must be valid JPEG");

	// a pure-graphics shot (a screen) has no 3D still: it is told as a graphic, never a missing still (lkh5cDooI4U)
	const timelineFile = join(tmpRoot, "episodes", "p2-pilot", "timeline.json"), timelineText = readFileSync(timelineFile, "utf8");
	const withScreen = JSON.parse(timelineText);
	Object.assign(withScreen.segments[0], { shot: "G1", kind: "screen", set: "main", size: null, view: null, move: null });
	writeFileSync(timelineFile, JSON.stringify(withScreen));
	assert.deepEqual(buildEpisodeStoryboard({ slug: "p2-pilot", rootDir: tmpRoot, mode: "segments" }).missingStills, [], "a screen shot is no missing still");
	writeFileSync(timelineFile, timelineText);

	const boardShots = buildEpisodeStoryboard({ slug: "p2-pilot", rootDir: tmpRoot, mode: "shots", cols: 3 });
	assert.equal(boardShots.tiles, 3);
	assert.equal(boardShots.cols, 3);

	// 7. CLI + MCP tools
	const cliSync = await runVideoCli(["sync", "p2-pilot"], { rootDir: tmpRoot });
	assert.equal(cliSync.ok, true);
	const cliStills = await runVideoCli(["stills", "p2-pilot", "--mock"], { rootDir: tmpRoot });
	assert.equal(cliStills.ok, true);
	const cliBoard = await runVideoCli(["board", "p2-pilot"], { rootDir: tmpRoot });
	assert.equal(cliBoard.ok, true);

	const handlers = createToolHandlers();
	const byName = new Map(handlers.map((h) => [h.name, h]));
	const mcpSync = JSON.parse((await byName.get("video_sync_scene").handler({ slug: "p2-pilot", rootDir: tmpRoot })).content[0].text);
	assert.equal(mcpSync.ok, true);
	const mcpStills = JSON.parse((await byName.get("video_stills").handler({ slug: "p2-pilot", mock: true, rootDir: tmpRoot })).content[0].text);
	assert.equal(mcpStills.ok, true);
	const mcpBoard = await byName.get("video_storyboard").handler({ slug: "p2-pilot", attachImage: true, rootDir: tmpRoot });
	assert.equal(JSON.parse(mcpBoard.content[0].text).ok, true);
	assert.equal(mcpBoard.content[1].type, "image");
	assert.equal(mcpBoard.content[1].mimeType, "image/jpeg");

	console.log("PASS verify-video-studio-p2 (sync-scene 9:16/16:9, hash-cached stills, storyboard.jpg, CLI, MCP)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
