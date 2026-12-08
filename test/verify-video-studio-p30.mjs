#!/usr/bin/env node
// F3: Lowvis contact sheet from the shot's camera (sheet-camera.mjs, render.mjs drawSheet, compile-tool.mjs, motion-shots.mjs).
// Verifies cameraBasis equivalence with Studio framing, pixel-accurate projection in drawSheet (static and moving cameras),
// overview sheet byte-equality when camera is omitted, createCompileTool shot-camera sheet + look.view "shot" + rail/follow
// announcement, and animateEpisodeShot end-to-end on keyed vs rail shots.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { cameraBasis, sheetCellForAspect, shotCameraFor } from "../src/lowvis/pi/sheet-camera.mjs";
import { drawSheet } from "../src/lowvis/pi/render.mjs";
import { createCompileTool } from "../src/lowvis/pi/compile-tool.mjs";
import { sampleFraming } from "../bin/video-studio/clip-frames.mjs";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";
import { lookAngles } from "../bin/video-studio/framing.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p30-"));
const slug = "p30-shot-sheet";

/** Mean X (0..1 across cell width) of non-background, non-floor pixels in cell `idx` of a 1-row sheet. */
function subjectMeanX(sheet, cellW, cellH, idx = 0) {
	const ox = idx * (cellW + 4);
	let sx = 0, n = 0;
	for (let y = 24; y < cellH - 8; y++) {
		for (let x = 4; x < cellW - 4; x++) {
			const o = (y * sheet.width + ox + x) * 4;
			const r = sheet.rgba[o], g = sheet.rgba[o + 1], b = sheet.rgba[o + 2];
			// tinted bright red character (#e04040) stands out cleanly from neutral grey floor/background
			if (r > g + 35 && r > b + 35) { sx += x / cellW; n++; }
		}
	}
	return n > 20 ? sx / n : null;
}

try {
	// 1. cameraBasis: { position, target, fov } and { pos, yaw, pitch, fovDeg } give the same basis
	const pos = [2, 1.6, 3.5], target = [0, 1.2, 0];
	const angles = lookAngles({ x: pos[0], y: pos[1], z: pos[2] }, { x: target[0], y: target[1], z: target[2] });
	const fromLook = cameraBasis({ position: pos, target, fov: 40 }, 9 / 16);
	const fromFraming = cameraBasis({ pos: { x: pos[0], y: pos[1], z: pos[2] }, ...angles, fovDeg: 40 }, 9 / 16);
	for (const k of ["dir", "right", "up", "eye"]) {
		for (let i = 0; i < 3; i++) assert.ok(Math.abs(fromLook[k][i] - fromFraming[k][i]) < 1e-4, `${k}[${i}]: ${fromLook[k][i]} vs ${fromFraming[k][i]}`);
	}
	assert.ok(Math.abs(fromLook.tx - fromFraming.tx) < 1e-6 && Math.abs(fromLook.ty - fromFraming.ty) < 1e-6);
	assert.deepEqual(sheetCellForAspect(9 / 16), [216, 384]);
	assert.deepEqual(sheetCellForAspect(16 / 9), [384, 216]);

	// 2. drawSheet: static and per-frame camera match world geometry, while default sheet is unchanged
	const tool = createCompileTool({ name: "p30-base", outDir: join(tmpRoot, "c0"), clipFile: join(tmpRoot, "c0.json"), variant: "studio" });
	const scene = { frames: 24, characters: [{ id: "hero", at: [0, 0], heading: 0, tint: "#e04040" }], props: [] };
	const spec = { hero: [[0, "idle", {}]] };
	const compiled = tool.call({ scene, spec });
	assert.equal(compiled.status, "ok", compiled.text);
	const clip = JSON.parse(readFileSync(join(tmpRoot, "c0.json"), "utf8"));
	const plainA = drawSheet(clip, { frames: [0, 12], view: "three" });
	const plainB = drawSheet(clip, { frames: [0, 12], view: "three", camera: null });
	assert.equal(Buffer.compare(Buffer.from(plainA.rgba), Buffer.from(plainB.rgba)), 0, "default sheet is byte-identical");

	// Camera looking toward x = +0.8 places the hero at x = 0 on the LEFT half of the picture; looking toward x = -0.8 puts hero on the RIGHT half
	const leftShot = drawSheet(clip, { frames: [0], cell: [216, 384], camera: { position: [0.8, 1.2, 3.5], target: [0.8, 1.0, 0], fov: 45 } });
	const rightShot = drawSheet(clip, { frames: [0], cell: [216, 384], camera: { position: [-0.8, 1.2, 3.5], target: [-0.8, 1.0, 0], fov: 45 } });
	assert.equal(leftShot.view, "camera");
	const xLeft = subjectMeanX(leftShot, 216, 384, 0), xRight = subjectMeanX(rightShot, 216, 384, 0);
	assert.ok(xLeft !== null && xLeft < 0.42, `camera aimed right puts subject on left half (${xLeft})`);
	assert.ok(xRight !== null && xRight > 0.58, `camera aimed left puts subject on right half (${xRight})`);

	// Per-frame moving camera function updates cell-by-cell
	const panSheet = drawSheet(clip, {
		frames: [0, 23],
		cell: [216, 384],
		camera: (f) => ({ position: [f === 0 ? 0.8 : -0.8, 1.2, 3.5], target: [f === 0 ? 0.8 : -0.8, 1.0, 0], fov: 45 }),
	});
	const pan0 = subjectMeanX(panSheet, 216, 384, 0), pan1 = subjectMeanX(panSheet, 216, 384, 1);
	assert.ok(pan0 !== null && pan1 !== null && pan0 < 0.42 && pan1 > 0.58, `moving camera moves subject across frame (${pan0} -> ${pan1})`);

	// 3. createCompileTool: emits shot camera sheet + supports look.view "shot", and announces rail/follow cameras
	const camTool = createCompileTool({
		name: "p30-cam",
		outDir: join(tmpRoot, "c1"),
		clipFile: join(tmpRoot, "c1.json"),
		variant: "studio",
		camera: { at: () => ({ position: [0, 1.4, 3.2], target: [0, 1.0, 0], fov: 42 }), cell: [216, 384] },
	});
	const withCam = camTool.call({ scene, spec });
	assert.equal(withCam.status, "ok");
	assert.ok(withCam.files.some((f) => f.endsWith("sheet-1.png")), "overview sheet still produced");
	assert.ok(withCam.files.some((f) => f.endsWith("sheet-1-shot.png")), "shot-camera sheet produced");
	assert.match(withCam.text, /from the shot's camera/, "caption names the shot's camera sheet");
	const lookShot = camTool.call({ look: { frames: [0, 12], view: "shot" } });
	assert.equal(lookShot.status, "ok", lookShot.text);
	assert.match(lookShot.text, /from the shot's camera/, "look.view 'shot' draws from the shot's camera");

	const railTool = createCompileTool({
		name: "p30-rail",
		outDir: join(tmpRoot, "c2"),
		clipFile: join(tmpRoot, "c2.json"),
		variant: "studio",
		camera: { unframed: "rail" },
	});
	const railRes = railTool.call({ scene, spec });
	assert.equal(railRes.status, "ok");
	assert.ok(!railRes.files.some((f) => f.endsWith("-shot.png")), "rail camera does not draw a fake shot-camera sheet");
	assert.match(railRes.text, /shot camera sheet not drawn \(rail camera/, "rail camera announced clearly");

	// 4. shotCameraFor & animateEpisodeShot: keyed shot draws sheet-1-shot.png; rail shot announces unframed
	createEpisode({ rootDir: tmpRoot, slug, title: "Planche caméra", lang: "fr", aspect: "9:16", script: ["Il lève la main.", "Il marche sur un rail."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	episode.shots = [
		{ id: "S1", set: "salon", subject: "char-a", size: "MS", view: "front", move: "push", action: "Il lève la main." },
		{ id: "S2", set: "salon", subject: "char-a", size: "MS", view: "front", move: "static", action: "Il attend." },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "marche", shot: "S2" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const paths = readEpisode(slug, { rootDir: tmpRoot }).paths;
	const doc = readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
	const s2Row = doc.scenesDocument.scenes[0].shotDocument.shots.find((r) => r.id === "S2");
	s2Row.camera = { ...(s2Row.camera ?? {}), mode: "rail" };
	writeFileSync(paths.projectFile, `${JSON.stringify(createProjectDocument({ ...doc, savedAt: Date.now() }), null, 2)}\n`);

	assert.equal(shotCameraFor(s2Row, sampleFraming, 9 / 16).unframed, "rail");
	const s1Info = await lowvisSceneForShot({ slug, shotId: "S1", rootDir: tmpRoot });
	const who = s1Info.scene.characters[0].id;
	const anim1 = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, spec: { [who]: [[0, "idle", {}]] } });
	assert.equal(anim1.ok, true, anim1.text);
	assert.ok(anim1.shotSheetFile && existsSync(anim1.shotSheetFile), `keyed shot writes shotSheetFile (${anim1.shotSheetFile})`);
	assert.match(anim1.checksText, /from the shot's camera/, "animateEpisodeShot checksText names shot-camera sheet");

	const anim2 = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, spec: { [who]: [[0, "idle", {}]] } });
	assert.equal(anim2.ok, true, anim2.text);
	assert.equal(anim2.shotSheetFile, undefined, "rail shot has no shotSheetFile");
	assert.match(anim2.shotCameraNote ?? "", /rail camera/, "rail shot announces unframed camera");

	console.log("PASS verify-video-studio-p30 (cameraBasis parity, drawSheet static & moving shot camera, byte-equal default sheet, compile-tool shot sheet & look.view shot, rail announcement, animateEpisodeShot end-to-end)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
