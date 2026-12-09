#!/usr/bin/env node
// Video Studio phase 4: editing fx, transitions, grades, the film finish, particle cues and livelier camera moves.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { buildEpisodeSubtitles } from "../bin/video-studio/subtitles.mjs";
import { masterEpisode } from "../bin/video-studio/master.mjs";
import { buildSegmentFilters } from "../bin/video-studio/master-fx.mjs";
import { canonicalFxType, canonicalTransition, compileFinish } from "../bin/video-studio/fx-spec.mjs";
import { computeShotFraming } from "../bin/video-studio/framing.mjs";
import { effectsMessage } from "../bin/video-studio/video-cues.mjs";
import { EFFECT_PRESETS, normalizeEffect } from "../src/effects/effect-record.js";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p11-"));
const sh = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
/** Every frame of a video as a small gray picture (the encode is lossy, so pictures are compared by distance, not by hash). */
function grayFrames(file) {
	const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-map", "0:v:0", "-vf", "scale=54:96,format=gray", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 });
	const size = 54 * 96;
	return Array.from({ length: raw.length / size }, (_, i) => raw.subarray(i * size, (i + 1) * size));
}
const distance = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;

/** An episode of four 1 s shots on a 4 s voice (a sine), ready to plan; `extra` goes into episode.json. */
async function makeEpisode(slug, extra) {
	createEpisode({ rootDir: tmpRoot, slug, title: "Fx", lang: "fr", aspect: "9:16", script: ["Et si la gravité disparaissait ?", "Tout décolle ! Puis tout retombe."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode(slug, { rootDir: tmpRoot });
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=240:duration=3.2", "-af", "volume=2.0", "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", paths.voiceWav]);
	writeFileSync(paths.voiceMetaFile, JSON.stringify({ ...JSON.parse(readFileSync(paths.voiceMetaFile, "utf8")), durationSec: 3.2 }));
	episode.sets = { salon: { name: "Salon" } };
	episode.shots = ["WS", "CU", "MS", "ECU"].map((size, i) => ({ id: `S${i + 1}`, set: "salon", size, view: ["front", "low", "high", "front34r"][i], move: "static", subject: "Noé", action: "agit" }));
	episode.edit = [0, 1, 2, 3].map((i) => ({ at: i === 0 ? "start" : `s:${i}`, shot: `S${i + 1}` }));
	Object.assign(episode, extra);
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	return paths;
}
const planOf = (slug) => planEpisode({ slug, rootDir: tmpRoot }).timeline;
const shouldThrow = async (slug, extra, pattern) => {
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	writeEpisode(slug, { ...episode, fx: undefined, transitions: undefined, grades: undefined, ...extra }, { rootDir: tmpRoot });
	assert.throws(() => planOf(slug), pattern);
};

try {
	// 1. Vocabulary, aliases and the film finish
	assert.equal(canonicalFxType("Zoom-Punch"), "zoom_punch");
	assert.equal(canonicalFxType("slow motion"), "slowmo");
	assert.equal(canonicalFxType("RGB split"), "glitch");
	assert.throws(() => canonicalFxType("sparkle"), /Unknown fx type "sparkle"/);
	assert.equal(canonicalTransition("swish"), "whip");
	assert.equal(canonicalTransition("dip"), "dip_black");
	assert.throws(() => canonicalTransition("star wipe"), /Unknown transition/);
	assert.deepEqual(compileFinish(undefined), { grain: 0.5, grade: 1 });
	assert.equal(compileFinish(false), null);
	assert.deepEqual(compileFinish({ grain: 2, vignette: 0.2 }), { grain: 1, grade: 1 }, "an older plan's vignette is ignored");

	// 2. Planning: fx, transitions, grades, finish and particles end up in timeline.json
	const paths = await makeEpisode("p11-plan", {
		fx: [
			{ at: "S1", kind: "handheld" },
			{ at: "S1+6", type: "slowmo", durationFrames: 8, rate: 0.4 },
			{ at: "S2+8", type: "freeze", durationFrames: 6 },
			{ at: "S3+4", type: "impact" },
			{ at: "S3+12", type: "speed_ramp", durationFrames: 9 },
			{ at: "S4", type: "vhs", durationFrames: 8 },
			{ at: "S2+14", type: "punch", strength: 99 },
			{ at: "S4+3", type: "particles", preset: "confetti", shot: "S4", target: "Noé" },
		],
		transitions: [{ at: "S2", kind: "swish", dir: "right" }, { at: "S3", kind: "glitch" }, { at: "S4", kind: "dip white", frames: 6 }, { at: "S2", kind: "cut" }],
		grades: [{ look: "power", shots: ["S3"] }, { look: "flashback", from: "S4" }],
	});
	{
		const { episode } = readEpisode("p11-plan", { rootDir: tmpRoot });
		episode.shots[1].effects = [{ preset: "magic", at: 6, durationFrames: 12, target: "main de Noé" }];
		episode.shots[2].effects = [{ preset: "burst", pos: [0.5, 1.2, 0.3] }];
		writeEpisode("p11-plan", episode, { rootDir: tmpRoot });
	}
	const tl = planOf("p11-plan");
	const plannedEpisode = structuredClone(readEpisode("p11-plan", { rootDir: tmpRoot }).episode);
	assert.deepEqual(tl.segments.map((s) => s.startFrame), [0, 24, 48, 72]);
	assert.deepEqual(tl.fx.map((f) => f.type), ["handheld", "slowmo", "freeze", "impact", "speed_ramp", "vhs", "zoom_punch"]);
	assert.equal(tl.fx[0].durationFrames, 24, "a handheld with no length runs to the end of its shot");
	assert.equal(tl.fx[1].rate, 0.4);
	assert.equal(tl.fx[6].strength, 40, "zoom_punch strength is clamped");
	assert.deepEqual(tl.transitions.map((t) => [t.kind, t.from, t.to, t.framesOut, t.framesIn]), [["whip", "seg01", "seg02", 3, 3], ["glitch", "seg02", "seg03", 3, 3], ["dip_white", "seg03", "seg04", 6, 6]]);
	assert.equal(tl.transitions[0].dir, "right");
	assert.deepEqual(tl.grades.map((g) => [g.look, g.startFrame, g.endFrame]), [["power", 48, 72], ["flashback", 72, tl.totalFrames]]);
	assert.deepEqual(tl.finish, { grain: 0.5, grade: 1 });
	assert.deepEqual(tl.particles.map((p) => [p.shot, p.preset, p.startFrame, p.durationFrames]), [["S2", "magic", 6, 12], ["S3", "burst", 0, 4], ["S4", "confetti", 3, 24]]);
	assert.deepEqual(tl.shots.find((s) => s.id === "S3").effects[0].pos, [0.5, 1.2, 0.3]);
	const shotlist = readFileSync(paths.shotlistFile, "utf8");
	for (const heading of ["## Transitions", "## Grades", "## Particles", "## Post-FX Cues"]) assert.ok(shotlist.includes(heading), heading);

	// 3. Validation
	await shouldThrow("p11-plan", { fx: [{ at: "S2", type: "sparkle" }] }, /Unknown fx type/);
	await shouldThrow("p11-plan", { fx: [{ at: "S2", type: "flash", color: "pink" }] }, /color/);
	await shouldThrow("p11-plan", { fx: [{ at: "S2", type: "slowmo", durationFrames: 12 }, { at: "S2+6", type: "speed_ramp", durationFrames: 12 }] }, /same frames/);
	await shouldThrow("p11-plan", { transitions: [{ at: "S2+9", kind: "whip" }] }, /not on a cut/);
	await shouldThrow("p11-plan", { transitions: [{ at: "S2", kind: "whip", dir: "sideways" }] }, /dir/);
	await shouldThrow("p11-plan", { grades: [{ look: "sepia-ish", from: "S2" }] }, /Unknown grade look/);
	await shouldThrow("p11-plan", { grades: [{ look: "night", from: "S3", to: "S2" }] }, /before it starts/);
	await shouldThrow("p11-plan", { fx: [{ at: "S2", type: "particles", preset: "lava" }] }, /Unknown particle preset/);
	const many = await makeEpisode("p11-many", { transitions: [{ at: "S2", kind: "whip" }, { at: "S3", kind: "whip" }, { at: "S4", kind: "whip" }] });
	assert.ok(planOf("p11-many").pace.warnings.some((w) => /transitions on 3 cuts/.test(w)));
	assert.ok(many.timelineFile);
	const off = await makeEpisode("p11-off", { finish: false });
	assert.equal(planOf("p11-off").finish, null);
	assert.ok(off.timelineFile);

	// 4. The filter graphs
	const seg = tl.segments[1];
	const vf1080 = buildSegmentFilters(seg, tl, { width: 1080, height: 1920, fps: 24 });
	const vf2160 = buildSegmentFilters(seg, tl, { width: 2160, height: 3840, fps: 24 });
	assert.match(vf1080, /^trim=start=0\.0000:duration=1\.0000,setpts=PTS-STARTPTS,fps=24,/);
	assert.match(vf1080, /loop=loop=6:size=1:start=8,setpts=N\/\(24\*TB\)/, "the freeze holds a frame");
	assert.match(vf1080, /tpad=stop_mode=clone:stop_duration=1,trim=end_frame=24,setpts=PTS-STARTPTS/, "the segment keeps its frame count");
	assert.match(vf1080, /pad=3240:1920:1080:0:color=black,crop=1080:1920:x='1080\+/, "the whip slides the picture");
	assert.match(vf1080, /rgbashift=rh=\d+:bh=-\d+:rv=\d+:enable='eq\(n,\d+\)'/, "the glitch is in the next shot's head");
	assert.match(vf1080, /scale=w='trunc\(1080\*\(1\+/);
	assert.match(vf2160, /pad=6480:3840:2160:0/, "the whip is sized to the frame");
	const sine = (vf) => [...vf.matchAll(/(\d+(?:\.\d+)?)\*sin\(n\*2\.3\)/g)].map((m) => Number(m[1]));
	const impact1080 = buildSegmentFilters(tl.segments[2], tl, { width: 1080, height: 1920, fps: 24 });
	const impact2160 = buildSegmentFilters(tl.segments[2], tl, { width: 2160, height: 3840, fps: 24 });
	assert.equal(sine(impact2160)[0], sine(impact1080)[0] * 2, "shake amplitudes scale with the frame size");
	assert.match(impact1080, /eq=brightness='0\.9\*max\(0,1-\(t-0\.1667\)/, "the impact frame flashes");
	assert.match(impact1080, /colorbalance=bs=0\.1:bm=0\.06/, "the power grade tints the shot");
	assert.match(buildSegmentFilters(tl.segments[3], tl, { width: 1080, height: 1920, fps: 24 }), /colorchannelmixer=rr=.*fade=t=in:st=0:d=0\.25:color=white/s);
	assert.match(buildSegmentFilters(tl.segments[0], tl, { width: 1080, height: 1920, fps: 24 }), /setpts='\(if\(lt\(T,/, "slow motion remaps time");
	for (const g of ["power", "turn", "night", "flashback", "dread", "warm", "cold", "noir", "neon"]) {
		const out = buildSegmentFilters({ ...seg, id: "x" }, { ...tl, fx: [], transitions: [], grades: [{ look: g, startFrame: 24, endFrame: 48, strength: 0.7 }] }, { width: 1080, height: 1920, fps: 24 });
		assert.ok(out.length > 200, g);
	}

	// 5. Camera moves: livelier moves, deterministic, handheld noise baked into keys
	const framing = (move, id = "S1", frames = 60) => computeShotFraming({ size: "MS", view: "front", move, frames, seed: id });
	assert.deepEqual(framing("handheld"), framing("handheld"), "same shot, same shake");
	assert.notDeepEqual(framing("handheld", "S1").mid, framing("handheld", "S2").mid);
	assert.ok(framing("handheld").mid.length >= 5, "handheld bakes several keys");
	assert.ok(framing("crash_zoom").end.pos.z < framing("static").start.pos.z * 0.6, "a crash zoom lands close");
	assert.equal(framing("crash_zoom").mid[0].t, 0.16);
	assert.ok(framing("push_fast").mid[0].t > 0.4 && framing("push_fast").end.fovDeg < framing("static").start.fovDeg);
	assert.notDeepEqual(framing("whip_pan").start, framing("whip_pan").end, "a whip pan starts from the side");
	assert.ok(framing("swing_l").end.pos.x !== framing("swing_r").end.pos.x);
	assert.equal(framing("static").mid, undefined);

	// 6. Particle presets and the shoot prompt
	for (const preset of ["magic", "confetti", "burst", "embers"]) {
		const effect = normalizeEffect({ preset });
		assert.equal(effect.preset, preset);
		assert.ok(effect.rate <= 2000 && effect.life <= 12 && effect.size <= 5, preset);
		assert.deepEqual(effect.color, EFFECT_PRESETS[preset].color);
	}
	const message = effectsMessage(tl.shots.filter((s) => s.id === "S2").map((s) => ({ id: s.id, start: 100, end: 123, effects: s.effects })));
	assert.match(message, /S2/);
	assert.match(message, /magic/);
	assert.match(message, /image 106/, "the frame is the scene's: shot start + frame in the shot");
	assert.equal(effectsMessage([{ id: "S9", start: 0, end: 9, effects: [] }]), "");

	// 7. A mock master run at two resolutions: durations, frame counts and the voice stay in step
	const clipRun = async (slug, { width, height, extra, subtitles }) => {
		const p = await makeEpisode(slug, extra);
		const timeline = planOf(slug);
		for (const shot of timeline.shots) {
			execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `testsrc2=size=${width}x${height}:rate=24:duration=1.6`, "-vf", `hue=h=${shot.id.charCodeAt(1) * 70}`, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "24", "-pix_fmt", "yuv420p", join(p.clipsDir, `${shot.id}.mp4`)]);
		}
		if (subtitles) buildEpisodeSubtitles({ slug, rootDir: tmpRoot });
		return { paths: p, timeline, report: masterEpisode({ slug, rootDir: tmpRoot, subtitles }) };
	};
	const keep = { fx: plannedEpisode.fx.filter((f) => f.type !== "particles"), transitions: plannedEpisode.transitions, grades: plannedEpisode.grades };
	for (const [slug, width, height, finish, subtitles] of [["p11-m1080", 1080, 1920, false, false], ["p11-m1440", 1440, 2560, undefined, true]]) {
		const { paths: p, timeline, report } = await clipRun(slug, { width, height, extra: { ...keep, ...(finish === false ? { finish: false } : {}) }, subtitles });
		assert.deepEqual([report.width, report.height], [width, height]);
		assert.equal(report.transitionCount, 3);
		assert.equal(report.gradeCount, 2);
		const count = Number(sh("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", p.finalMp4]).trim());
		assert.equal(count, timeline.totalFrames, `${slug}: every segment keeps its frame count through transitions, speed ramps and freezes`);
		const audioSec = Number(sh("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=duration", "-of", "csv=p=0", p.finalMp4]).trim());
		assert.ok(Math.abs(audioSec - timeline.durationSec) < 0.1, `${slug}: the voice runs ${audioSec} s against ${timeline.durationSec} s of picture`);
		if (finish === false) {
			const frames = grayFrames(p.finalMp4);
			const step = (i) => distance(frames[i], frames[i + 1]);
			const held = [32, 33, 34, 35, 36, 37].map(step).slice(0, 5);
			const moving = [38, 39, 40].map(step);
			assert.ok(Math.max(...held) < 1.5 && Math.min(...moving) > 2 * Math.max(...held), `the freeze holds one picture (held ${held.map((n) => n.toFixed(2))}, moving ${moving.map((n) => n.toFixed(2))})`);
			writeFileSync(join(tmpRoot, "frames.bin"), Buffer.concat(frames));
		}
	}
	// the same plan with no transition and no finish: the cut frames differ from the whip's, the length is the same
	const { paths: plain, timeline: plainTl } = await clipRun("p11-plain", { width: 1080, height: 1920, extra: { fx: [], transitions: [], grades: [], finish: false }, subtitles: false });
	const plainFrames = grayFrames(plain.finalMp4);
	const whipBytes = readFileSync(join(tmpRoot, "frames.bin"));
	const whipFrame = (i) => whipBytes.subarray(i * 54 * 96, (i + 1) * 54 * 96);
	assert.equal(whipBytes.length / (54 * 96), plainFrames.length, "same length with and without the effects");
	assert.ok(distance(plainFrames[22], whipFrame(22)) > 5, "the whip slides the picture before the cut");
	assert.ok(distance(plainFrames[25], whipFrame(25)) > 3, "and the glitch or the whip is felt after it");
	assert.ok(plainTl.totalFrames > 0);

	// 8. A before/after frame of a whip, kept for the eye
	if (process.env.FX_PROOF) {
		const prove = (file, frame, out) => execFileSync("ffmpeg", ["-y", "-v", "error", "-i", file, "-vf", `select=eq(n\\,${frame}),scale=270:480`, "-frames:v", "1", out]);
		const strip = ["plain22", "whip22", "plain25", "whip25"];
		prove(plain.finalMp4, 22, join(tmpRoot, `${strip[0]}.png`));
		prove(join(tmpRoot, "episodes", "p11-m1080", "out", "p11-m1080-final.mp4"), 22, join(tmpRoot, `${strip[1]}.png`));
		prove(plain.finalMp4, 25, join(tmpRoot, `${strip[2]}.png`));
		prove(join(tmpRoot, "episodes", "p11-m1080", "out", "p11-m1080-final.mp4"), 25, join(tmpRoot, `${strip[3]}.png`));
		execFileSync("ffmpeg", ["-y", "-v", "error", ...strip.flatMap((n) => ["-i", join(tmpRoot, `${n}.png`)]), "-filter_complex", "hstack=inputs=4", process.env.FX_PROOF]);
		assert.ok(existsSync(process.env.FX_PROOF));
	}
	console.log("PASS verify-video-studio-p11 (fx vocabulary, transitions, grades, finish, particles, camera moves, mock master at two sizes)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
