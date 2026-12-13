#!/usr/bin/env node
// Lot 6 (Couleurs B): master base grade, BT.709 matrix/tags, and Video Studio-only toonVideo occlusion option.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FINISH_DEFAULT, compileFinish } from "../bin/video-studio/fx-spec.mjs";
import { GRADE_LOOKS, baseGradeFilter } from "../bin/video-studio/fx-grades.mjs";
import { buildSegmentFilters, joinPass } from "../bin/video-studio/master-fx.mjs";
import { BT709_ENCODE_ARGS, BT709_VF } from "../bin/video-studio/bt709.mjs";
import { renderClipTasks } from "../bin/video-studio/clip-frames.mjs";
import { CLIP_RENDER_VERSION, clipHash, renderEpisodeClips } from "../bin/video-studio/render-clips.mjs";
import { stillTarget } from "../bin/video-studio/stills.mjs";
import { renderOnModal } from "../bin/video-studio/render-remote.mjs";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { createVideoStudioFinishTools } from "../bin/agent/video-studio-finish-tools.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";

registerHooks({
	load(url, context, nextLoad) {
		if (url.endsWith("/dualview.jsx")) return { format: "module", source: "export const GIZMO_LAYER = 1; export const POSER_LAYER = 2;", shortCircuit: true };
		return nextLoad(url, context);
	},
});
const { FINISH_LOOKS } = await import("../src/stage-finish.js");

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-p52-"));
const SIZE = { width: 1080, height: 1920, fps: 24, durationSec: 2 };

function solidPng(rgb, w = 64, h = 64) {
	const raw = Buffer.alloc(w * h * 3);
	for (let i = 0; i < raw.length; i += 3) { raw[i] = rgb[0]; raw[i + 1] = rgb[1]; raw[i + 2] = rgb[2]; }
	return execFileSync("ffmpeg", ["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${w}x${h}`, "-i", "-", "-f", "image2pipe", "-vcodec", "png", "-"], { input: raw });
}

function probeVideo(file) {
	const parsed = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-select_streams", "v:0", "-show_streams", file], { encoding: "utf8" }));
	return parsed.streams[0];
}

function decodeBt709Pixel(file) {
	const buf = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", "scale=in_color_matrix=bt709:in_range=tv,format=rgb24", "-frames:v", "1", "-f", "rawvideo", "-"]);
	return [buf[0], buf[1], buf[2]];
}

try {
	// 1. Master base grade: default ON, opt-out cleanly, never double-graded, zero vignette
	assert.equal(FINISH_DEFAULT.grade, 1);
	assert.equal(FINISH_DEFAULT.grain, 0.5);
	assert.deepEqual(compileFinish(undefined), { grain: 0.5, grade: 1 });
	assert.equal(compileFinish(false), null);
	assert.deepEqual(compileFinish({ grade: 0 }), { grain: 0.5, grade: 0 });
	assert.deepEqual(compileFinish({ grade: false }), { grain: 0.5, grade: 0 });
	assert.deepEqual(compileFinish({ grade: 0.5, grain: 0 }), { grain: 0, grade: 0.5 });

	assert.equal(baseGradeFilter(1), "eq=saturation=1.22:contrast=1.06");
	assert.equal(baseGradeFilter(0.5), "eq=saturation=1.11:contrast=1.03");
	assert.equal(baseGradeFilter(0), null);
	assert.match(GRADE_LOOKS.dread(1).filters("").join(","), /eq=saturation=0\.58:/, "dread desaturation softened to 0.58");
	assert.match(GRADE_LOOKS.power(1).filters("").join(","), /eq=saturation=0\.68:/, "power desaturation softened to 0.68");

	const seg = { id: "seg01", shot: "S1", startFrame: 0, endFrame: 48, durationFrames: 48, durationSec: 2, fromSec: 0 };
	const vfDefault = buildSegmentFilters(seg, {}, SIZE);
	assert.ok(vfDefault.includes("eq=saturation=1.22:contrast=1.06"), `ungraded segment gets base grade: ${vfDefault}`);
	assert.ok(vfDefault.endsWith(BT709_VF), "segment filter chain ends with BT.709 matrix/tags");
	assert.doesNotMatch(vfDefault, /vignette/, "no vignette on default grade");

	const vfGraded = buildSegmentFilters(seg, { grades: [{ look: "warm", startFrame: 0, endFrame: 48, strength: 0.5 }] }, SIZE);
	assert.ok(!vfGraded.includes("eq=saturation=1.22:contrast=1.06"), "explicitly graded segment skips base grade");
	const vfLook = buildSegmentFilters({ ...seg, look: "noir" }, {}, SIZE);
	assert.ok(!vfLook.includes("eq=saturation=1.22:contrast=1.06"), "explicit look segment skips base grade");
	const vfGraphic = buildSegmentFilters({ ...seg, kind: "schematic" }, {}, SIZE);
	assert.ok(!vfGraphic.includes("eq=saturation=1.22:contrast=1.06"), "graphic segment skips base grade");
	const vfOff = buildSegmentFilters(seg, { finish: false }, SIZE);
	assert.ok(!vfOff.includes("eq=saturation=1.22:contrast=1.06"), "finish: false turns off base grade");
	const vfGradeZero = buildSegmentFilters(seg, { finish: { grain: 0.5, grade: 0 } }, SIZE);
	assert.ok(!vfGradeZero.includes("eq=saturation=1.22:contrast=1.06"), "finish: { grade: 0 } turns off base grade");

	const joined = joinPass({}, SIZE).output.join(" ");
	assert.ok(joined.includes(BT709_VF) && joined.includes("-colorspace bt709") && joined.includes("-color_trc bt709"), "joinPass tags BT.709");

	// 2. BT.709 encoding proof with real ffmpeg + ffprobe on audit § 3.6 swatches
	const swatches = [
		["rouge", [0xd9, 0x36, 0x44]],
		["vert_menthe", [0x7f, 0xd9, 0xa8]],
		["vert_feuille", [0x4f, 0x9d, 0x34]],
		["rose", [0xf7, 0x6c, 0x9a]],
	];
	for (const [name, src] of swatches) {
		const png = solidPng(src);
		const oldMp4 = join(tmpRoot, `${name}_old.mp4`);
		const newMp4 = join(tmpRoot, `${name}_new.mp4`);
		execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "png_pipe", "-framerate", "24", "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", oldMp4], { input: png });
		execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "png_pipe", "-framerate", "24", "-i", "-", "-vf", BT709_VF, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", ...BT709_ENCODE_ARGS, newMp4], { input: png });
		const sNew = probeVideo(newMp4);
		assert.deepEqual([sNew.color_space, sNew.color_primaries, sNew.color_transfer, sNew.color_range], ["bt709", "bt709", "bt709", "tv"], `${name}: full BT.709 tags`);
		const errOld = Math.max(...decodeBt709Pixel(oldMp4).map((v, i) => Math.abs(v - src[i])));
		const errNew = Math.max(...decodeBt709Pixel(newMp4).map((v, i) => Math.abs(v - src[i])));
		assert.ok(errOld > 10, `${name}: untagged BT.601 error expected > 10, got ${errOld}`);
		assert.ok(errNew <= 3, `${name}: BT.709 error expected <= 3, got ${errNew}`);
	}

	// Real clip-frames.mjs encodePngSequence produces BT.709-tagged clip
	const redPng = solidPng([0xd9, 0x36, 0x44]);
	const clipOut = join(tmpRoot, "clip-bt709.mp4");
	const fakeStudio = {
		switchScene: async () => {},
		scrub: async () => {},
		captureFraming: async () => redPng,
	};
	await renderClipTasks(fakeStudio, [{ id: "S1", sceneId: "set-a", shotRow: { cameraKeys: [{ frame: 0, framing: { pos: { x: 0, y: 1.5, z: 3 }, yaw: 0, pitch: 0, fovDeg: 42 } }] }, startF: 0, frameCount: 3, outMp4: clipOut }], { fps: 24, scratch: join(tmpRoot, "frames") });
	const clipStream = probeVideo(clipOut);
	assert.deepEqual([clipStream.color_space, clipStream.color_primaries, clipStream.color_transfer, clipStream.color_range], ["bt709", "bt709", "bt709", "tv"], "clip-frames.mjs outputs BT.709 tags");
	assert.ok(Math.max(...decodeBt709Pixel(clipOut).map((v, i) => Math.abs(v - [0xd9, 0x36, 0x44][i]))) <= 3, "clip-frames.mjs RGB roundtrip <= 3/255");

	// 3. Video Studio-only occlusion: editor toon unchanged, toonVideo adds occlusion, cache hashes diverge, Modal & Studio hooks wired
	assert.equal(FINISH_LOOKS.toon.occlusion, false, "editor default toon look stays occlusion: false");
	assert.equal(FINISH_LOOKS.toonVideo.occlusion, true, "toonVideo enables contact occlusion");
	assert.deepEqual(
		{ ...FINISH_LOOKS.toonVideo, occlusion: false },
		{ ...FINISH_LOOKS.toon },
		"toonVideo matches toon on every other setting",
	);

	const scene = { id: "set-salon", objects: [], stage: {} };
	const row = { id: "S1", startFrame: 0, endFrame: 23, cameraKeys: [] };
	const out = { width: 540, height: 960 };
	const hBase = clipHash(scene, row, out, 24, false);
	assert.equal(hBase, clipHash(scene, row, out, 24, false, CLIP_RENDER_VERSION, false), "default clipHash matches occlusion: false");
	assert.notEqual(hBase, clipHash(scene, row, out, 24, false, CLIP_RENDER_VERSION, true), "clipHash differs when occlusion is true");

	const sBase = stillTarget({ scene, shotRow: row, output: out });
	assert.equal(sBase.hash, stillTarget({ scene, shotRow: row, output: out, occlusion: false }).hash);
	assert.notEqual(sBase.hash, stillTarget({ scene, shotRow: row, output: out, occlusion: true }).hash, "stillTarget hash differs when occlusion is true");

	// renderOnModal forwards occlusion: true into share spec only when enabled
	const capturedSpecs = [];
	const fakeModalRun = async (args) => {
		const spec = JSON.parse(readFileSync(args[args.indexOf("--spec") + 1], "utf8"));
		capturedSpecs.push(spec);
		return { code: 0, out: `RESULT ${JSON.stringify({ ok: true, done: ["S1"], failed: [] })}\n`, err: "" };
	};
	await renderOnModal({ projectFile: "p.cclayproject", tasks: [{ id: "S1", sceneId: "set-a", shotRow: row, startF: 0, frameCount: 5, outMp4: "s1.mp4" }], fps: 24, version: "v-test", run: fakeModalRun });
	await renderOnModal({ projectFile: "p.cclayproject", tasks: [{ id: "S1", sceneId: "set-a", shotRow: row, startF: 0, frameCount: 5, outMp4: "s1.mp4" }], fps: 24, occlusion: true, version: "v-test", run: fakeModalRun });
	assert.equal(capturedSpecs[0].shares[0].occlusion, undefined);
	assert.equal(capturedSpecs[1].shares[0].occlusion, true);

	// renderEpisodeClips: mock clip gets BT.709 tags; headless Studio calls __cozyFinish("toonVideo") only when occlusion enabled
	createEpisode({ rootDir: tmpRoot, slug: "p52-occ", title: "Occ", lang: "fr", aspect: "9:16", script: ["Bonjour le monde."] });
	await generateEpisodeVoice({ slug: "p52-occ", rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode("p52-occ", { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	episode.shots = [{ id: "S1", set: "salon", size: "WS", subject: "Léo" }];
	episode.edit = [{ at: "start", shot: "S1" }];
	writeEpisode("p52-occ", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p52-occ", rootDir: tmpRoot });
	syncEpisodeScene({ slug: "p52-occ", rootDir: tmpRoot });

	const mockRes = await renderEpisodeClips({ slug: "p52-occ", rootDir: tmpRoot, mock: true, scale: 0.25 });
	const mockStream = probeVideo(mockRes.clips[0].path);
	assert.deepEqual([mockStream.color_space, mockStream.color_primaries, mockStream.color_transfer, mockStream.color_range], ["bt709", "bt709", "bt709", "tv"], "mock clip outputs BT.709 tags");

	// the Studio agent's video_render_clips carries occlusion to the render, which answers it back only when asked
	const agentRender = createVideoStudioFinishTools({ fn: (name, _description, _schema, _required, handler) => ({ name, handler }), rootDir: tmpRoot, syncFromStudio: async () => {} })
		.find((tool) => tool.name === "video_render_clips");
	assert.equal((await agentRender.handler({ slug: "p52-occ", mock: true, scale: 0.25, force: true, skipChecks: true, reason: "test", occlusion: true })).occlusion, true, "agent occlusion: true reaches the render");
	assert.equal((await agentRender.handler({ slug: "p52-occ", mock: true, scale: 0.25, force: true, skipChecks: true, reason: "test" })).occlusion, undefined, "agent without occlusion renders without it");

	const prevRender = process.env.COZYCLAY_RENDER;
	process.env.COZYCLAY_RENDER = "local";
	try {
		const evalCalls = [];
		const openStudio = async () => ({
			openProject: async () => {},
			switchScene: async () => {},
			scrub: async () => {},
			captureFraming: async () => redPng,
			evaluate: async (expr) => { evalCalls.push(expr); return {}; },
			close: async () => {},
		});
		await renderEpisodeClips({ slug: "p52-occ", rootDir: tmpRoot, force: true, scale: 0.25, openStudio });
		assert.equal(evalCalls.some((e) => e.includes("toonVideo")), false, "default render does not switch to toonVideo");
		await renderEpisodeClips({ slug: "p52-occ", rootDir: tmpRoot, force: true, scale: 0.25, occlusion: true, openStudio });
		assert.equal(evalCalls.some((e) => e.includes("toonVideo")), true, "occlusion: true switches headless Studio to toonVideo");
	} finally {
		if (prevRender === undefined) delete process.env.COZYCLAY_RENDER;
		else process.env.COZYCLAY_RENDER = prevRender;
	}

	console.log("PASS verify-video-studio-p52 (master base grade, BT.709 encoding/tags, Video Studio-only toonVideo occlusion)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
