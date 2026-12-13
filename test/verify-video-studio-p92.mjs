#!/usr/bin/env node
// p92 (audit des masters, lots 1 et 4):
// 1. the master has exactly the timeline's frames at a constant 24 fps and each overlay run shows from its start frame.
//    A run of overlay PNGs that changes kind (RGBA frames, then opaque frames written RGB, as the overlay renderer does
//    for a full-screen card) made ffmpeg rebuild the master's filter graph mid-stream, losing frames each time
//    (ep-koiazzgg80m: 4706 of 4751 frames, a variable rate, its graphics shots dark for most of their length, and the
//    final luma "74 images lues sur 75"). A synthetic timeline: a scene shot with an fx, a pure-graphics shot (screen)
//    under such a run, a whip out of it, a second scene shot under a plain RGBA run, a film grain.
// 2. the master says what is unfinished, without refusing: scene shots with no motion installed (motions/<shot>.json)
//    and the open fixes of the last video_check_shots of each set (out/checks/<sceneId>.json).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode } from "../bin/video-studio/episode.mjs";
import { masterEpisode } from "../bin/video-studio/master.mjs";
import { overlayHash, overlayManifestPath, steadyOverlayRuns } from "../bin/video-studio/overlay-composite.mjs";
import { unfinishedWork } from "../bin/video-studio/master-unfinished.mjs";

const fps = 24, OW = 480, OH = 270;
const rootDir = mkdtempSync(join(tmpdir(), "cozyclay-p92-"));
const probe = (file, entries) => execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", ...entries, "-of", "csv=p=0", file], { encoding: "utf8" }).trim();
const pngKind = (file) => readFileSync(file)[25]; // IHDR colour type: 2 RGB, 6 RGBA
try {
	const slug = "p92-master";
	createEpisode({ rootDir, slug, title: "Calques", lang: "fr", aspect: "16:9", script: ["Un.", "Deux.", "Trois."] });
	const { paths } = readEpisode(slug, { rootDir });
	const plan = [["S1", null, 20, "a"], ["S2", "screen", 30, "a"], ["S3", null, 24, "b"]];
	let start = 0;
	const segments = plan.map(([shot, kind, n, set], i) => {
		const seg = { index: i, id: `seg0${i + 1}`, shot, set, kind, startFrame: start, endFrame: start + n, durationFrames: n, startSec: start / fps, fromSec: 0, durationSec: Number((n / fps).toFixed(4)), reverse: false, look: null };
		start += n;
		return seg;
	});
	const total = start;
	const shots = plan.map(([id, kind, n, set]) => ({ id, set, ...(kind ? { kind } : { subject: "Lea", action: "walks" }), neededFrames: n, segmentIds: [`seg0${id.slice(1)}`] }));
	const overlays = [
		{ id: "ov01", type: "screen", cue: "S2", startFrame: 20, endFrame: 50, durationFrames: 30, position: null, props: { full: true } },
		{ id: "ov02", type: "toast", cue: "S3", startFrame: 54, endFrame: 66, durationFrames: 12, position: "top-left", props: { text: "Plus tard" } },
	];
	writeFileSync(paths.timelineFile, JSON.stringify({
		title: "Calques", aspect: "16:9", fps, totalFrames: total, durationSec: Number((total / fps).toFixed(3)), shots, segments, overlays,
		fx: [{ id: "fx01", type: "impact", frame: 4, durationFrames: 6, strength: 1 }],
		transitions: [{ id: "tr01", kind: "whip", from: "seg02", to: "seg03", frame: 50, framesOut: 3, framesIn: 3, dir: "left" }],
		grades: [], finish: { grain: 0.45, grade: 1 },
	}));
	for (const [shot, hex] of [["S1", "3060c0"], ["S3", "40a040"]]) {
		execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=0x${hex}:s=320x180:r=${fps}:d=2`, "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", join(paths.clipsDir, `${shot}.mp4`)]);
	}
	// a voice exactly as long as the timeline (the AAC muxed with it used to cut the last frame: 4750 of 4751)
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `sine=frequency=330:sample_rate=44100:duration=${(total / fps).toFixed(3)}`, "-ac", "2", paths.voiceWav]);
	// run01 (the screen card): 3 frames RGBA, then 27 opaque frames written RGB; run02 (the toast): RGBA throughout
	const run1 = join(paths.outDir, "overlays", "run01"), run2 = join(paths.outDir, "overlays", "run02");
	mkdirSync(run1, { recursive: true });
	mkdirSync(run2, { recursive: true });
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=white:s=${OW}x${OH}:r=${fps},format=rgba`, "-frames:v", "3", "-pix_fmt", "rgba", join(run1, "%05d.png")]);
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=white:s=${OW}x${OH}:r=${fps}`, "-frames:v", "27", "-pix_fmt", "rgb24", "-start_number", "4", join(run1, "%05d.png")]);
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=yellow@0.9:s=${OW}x${OH}:r=${fps},format=rgba`, "-frames:v", "12", "-pix_fmt", "rgba", join(run2, "%05d.png")]);
	assert.deepEqual([pngKind(join(run1, "00001.png")), pngKind(join(run1, "00004.png"))], [6, 2], "the screen run changes PNG kind, as the renderer writes it");
	const manifest = { schema: "cozyclay.overlay-frames.v1", hash: overlayHash(overlays, { width: OW, height: OH, fps }), width: OW, height: OH, fps, mock: false,
		runs: [{ start: 20, end: 50, dir: join("/elsewhere", "run01"), frames: 30 }, { start: 54, end: 66, dir: run2, frames: 12 }] }; // run01: an episode moved since
	writeFileSync(overlayManifestPath(paths), JSON.stringify(manifest));

	// only the run that changes kind is made steady, at the master's size
	const scratch = mkdtempSync(join(tmpdir(), "cozyclay-p92s-"));
	try {
		const steady = steadyOverlayRuns({ ...manifest, runs: [{ ...manifest.runs[0], dir: run1 }, manifest.runs[1]] }, scratch, { width: 1920, height: 1080, fps });
		assert.ok(steady.runs[0].file?.endsWith(".nut") && !steady.runs[1].file, "run01 steady, run02 read as PNGs");
		assert.equal(probe(steady.runs[0].file, ["-count_frames", "-show_entries", "stream=width,height,pix_fmt,nb_read_frames"]), "1920,1080,bgra,30");
	} finally { rmSync(scratch, { recursive: true, force: true }); }

	// lot 4's inputs: S3 has its motion, S1 none; the last check of set a left four fixes open
	mkdirSync(join(paths.dir, "motions"), { recursive: true });
	writeFileSync(join(paths.dir, "motions", "S3.json"), JSON.stringify({ schema: "cozyclay.shot-motion.v1", shotId: "S3" }));
	mkdirSync(join(paths.outDir, "checks"), { recursive: true });
	writeFileSync(join(paths.outDir, "checks", "set-a.json"), JSON.stringify({ at: "2026-12-12T13:48:22.394Z", sceneId: "set-a", shots: ["S1"], fix: ["S1 : un", "S1 : deux", "S1 : trois", "S1 : quatre"] }));
	writeFileSync(join(paths.outDir, "checks", "set-a.decor.json"), JSON.stringify({ fix: ["le décor, pas un plan"] }));
	writeFileSync(join(paths.outDir, "checks", "set-b.json"), JSON.stringify({ sceneId: "set-b", fix: [] }));

	const report = masterEpisode({ slug, rootDir, subtitles: false });
	assert.equal(report.ok, true, "the master is not refused for unfinished work");
	const frames = Number(probe(paths.finalMp4, ["-count_packets", "-show_entries", "stream=nb_read_packets"]));
	assert.equal(frames, total, `the master has the timeline's ${total} frames`);
	assert.equal(probe(paths.finalMp4, ["-show_entries", "stream=avg_frame_rate"]), "24/1", "a constant 24 fps");
	const pts = probe(paths.finalMp4, ["-show_entries", "packet=pts_time"]).split("\n").map((l) => Number(l.replace(/,$/, ""))).sort((a, b) => a - b);
	pts.forEach((t, i) => assert.ok(Math.abs(t - pts[0] - i / fps) < 0.002, `frame ${i} on its 1/24 s (${t})`));
	assert.equal(report.frames, total, "the report counts the frames");
	assert.equal(report.frameWarning, undefined);

	// every frame's mean luma: the screen shot (dark base) is white from its first frame, the scene shots are not
	const raw = execFileSync("ffmpeg", ["-v", "error", "-i", paths.finalMp4, "-vf", "scale=1:1:flags=area,format=gray", "-f", "rawvideo", "-"], { maxBuffer: 1 << 20 });
	assert.equal(raw.length, total);
	for (let f = 20; f < 47; f += 1) assert.ok(raw[f] > 200, `frame ${f} of the screen shot shows its card (${raw[f]}), from the run's first frame`);
	for (const f of [0, 10, 19]) assert.ok(raw[f] < 150, `frame ${f} is S1's, before the card (${raw[f]})`);
	for (const f of [56, 60]) assert.ok(raw[f] > raw[70] + 30, `frame ${f}: the toast over S3 (${raw[f]} against ${raw[70]})`);
	assert.equal(report.finalLuma.measured, true, `the final luma reads every frame it asks (${report.finalLuma.note ?? ""})`);
	assert.deepEqual(report.finalLuma.shots.map((s) => s.shot), ["S1", "S3"]);

	// 2. unfinished, in the result and out/report.json
	const expected = { unanimated: { count: 1, of: 2, shots: ["S1"] }, openFixes: { count: 4, sets: [{ set: "set-a", at: "2026-12-12T13:48:22.394Z", count: 4, first: ["S1 : un", "S1 : deux", "S1 : trois"] }] } };
	assert.deepEqual(report.unfinished, expected);
	assert.match(report.unfinishedWarning, /^Attention : la vidéo est masterisée mais pas finie : 1 plan de scène sur 2 sans animation installée \(S1\).*4 corrections encore ouvertes .*set-a : 4/);
	const written = JSON.parse(readFileSync(paths.reportFile, "utf8"));
	assert.deepEqual(written.unfinished, expected);
	assert.equal(written.unfinishedWarning, report.unfinishedWarning);
	// all done: nothing said
	writeFileSync(join(paths.dir, "motions", "S1.json"), "{}");
	writeFileSync(join(paths.outDir, "checks", "set-a.json"), JSON.stringify({ sceneId: "set-a", fix: [] }));
	assert.deepEqual(unfinishedWork(paths, JSON.parse(readFileSync(paths.timelineFile, "utf8"))), {});
} finally {
	rmSync(rootDir, { recursive: true, force: true });
}
console.log("verify-video-studio-p92: ok (exact frames at constant 24 fps, overlay runs on their start frame, the final luma read, unfinished work told)");
