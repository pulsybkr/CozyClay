#!/usr/bin/env node
// The master darkens no edge any more, and measures the light of the video it made: (1) the film finish is grain only,
// whatever an older plan says of a vignette; (2) flashback keeps a light vignette that grows with its strength, dread has
// none; (3) an older plan's look "vignette" makes no filter and fails nothing; (4) the final video's light, shot by shot,
// by its functions (a dark shot named, a lit one not, a measure that fails says « non mesuré »); (5) with ffmpeg: the real
// darkening of a flat picture, one pass over a real MP4, and the warning in the master's report, in the MCP and agent
// answers of video_master and in the director's finish gate. Temp folder, mock voice, clips drawn by ffmpeg.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileFinish } from "../bin/video-studio/fx-spec.mjs";
import { GRADE_LOOKS } from "../bin/video-studio/fx-grades.mjs";
import { buildSegmentFilters, finishOf, joinPass } from "../bin/video-studio/master-fx.mjs";
import { finalLight, framesLuma, lumaWarning, middleFrames } from "../bin/video-studio/master-luma.mjs";

const SIZE = { width: 1080, height: 1920, fps: 24, durationSec: 4 };
process.env.COZYCLAY_RENDER = "local";
const joined = (finish) => joinPass({ finish }, SIZE).output.join(" ");

// 1. The finish: grain, never a vignette (the default, an older plan's { grain, vignette }, a vignette alone)
assert.deepEqual(compileFinish(undefined), { grain: 0.5, grade: 1 });
assert.deepEqual(compileFinish({ grain: 0.35, vignette: 0.4 }), { grain: 0.35, grade: 1 }, "an older plan: valid, its vignette ignored");
assert.deepEqual(compileFinish({ vignette: 1 }), { grain: 0.5, grade: 1 });
assert.deepEqual(compileFinish({ grain: 0.2, lift: false }), { grain: 0.2, grade: 1, lift: false });
assert.equal(compileFinish(false), null);
for (const [label, finish] of [["default", compileFinish(undefined)], ["older plan", compileFinish({ grain: 0.35, vignette: 0.4 })], ["older timeline.json", { grain: 0.35, vignette: 0.4 }], ["vignette alone", compileFinish({ vignette: 1 })]]) {
	assert.doesNotMatch(joined(finish), /vignette/, `${label}: no vignette`);
	assert.match(joined(finish), /blend=all_mode=softlight/, `${label}: the grain stays`);
}
assert.doesNotMatch(joinPass({}, SIZE).output.join(" "), /vignette/, "no finish in the timeline: the default, no vignette");
assert.deepEqual(finishOf({ finish: { grain: 0.35, vignette: 0.4 } }), { grain: 0.35, grade: 1 }, "a timeline.json planned before reads without its vignette");
assert.deepEqual(joinPass({ finish: null }, SIZE).output, ["-c:v", "copy"], "finish false: nothing drawn");
assert.deepEqual(joinPass({ finish: { grain: 0, vignette: 0.8 } }, SIZE).output, ["-c:v", "copy"], "no grain: nothing left to draw");

// 2. Grades: flashback's vignette grows with its strength and stays light; none at 0; dread has none
const flashAngle = (s) => {
	const hit = GRADE_LOOKS.flashback(s).filters("").map((f) => /^vignette=angle=([\d.]+)$/.exec(f)).find(Boolean);
	return hit ? Number(hit[1]) : null;
};
assert.ok(flashAngle(0.2) > 0 && flashAngle(0.2) < flashAngle(0.55) && flashAngle(0.55) < flashAngle(1), `flashback angles ${flashAngle(0.2)} / ${flashAngle(0.55)} / ${flashAngle(1)}`);
assert.ok(flashAngle(1) <= 0.45, `flashback at full strength: ${flashAngle(1)}`);
assert.equal(flashAngle(0), null, "flashback at 0: no vignette in the filters");
for (const s of [0, 0.2, 0.7, 1]) assert.ok(!GRADE_LOOKS.dread(s).filters("").some((f) => f.includes("vignette")), `dread ${s}: no vignette`);
for (const look of Object.keys(GRADE_LOOKS).filter((l) => l !== "flashback")) assert.ok(!GRADE_LOOKS[look](1).filters("").some((f) => f.includes("vignette")), `${look}: no vignette`);

// 3. An older plan's look "vignette": no filter, no error; a look that still exists is still drawn
const seg = { id: "seg01", shot: "S1", startFrame: 0, endFrame: 48, durationFrames: 48, durationSec: 2, fromSec: 0 };
assert.doesNotMatch(buildSegmentFilters({ ...seg, look: "vignette" }, {}, SIZE), /vignette/);
assert.equal(buildSegmentFilters({ ...seg, look: "vignette" }, {}, SIZE), buildSegmentFilters(seg, {}, SIZE));
assert.match(buildSegmentFilters({ ...seg, look: "noir" }, {}, SIZE), /hue=s=0/);

// 4. The final video's light, by its functions
const timeline = {
	fps: 24,
	segments: [{ id: "seg01", shot: "S1", startFrame: 0, endFrame: 48 }, { id: "seg02", shot: "S2", startFrame: 48, endFrame: 120 }, { id: "seg03", shot: "G1", kind: "schematic", startFrame: 120, endFrame: 168 }, { id: "seg04", shot: "S3", startFrame: 168, endFrame: 216 }],
	grades: [{ look: "night", startFrame: 168, endFrame: 216, strength: 0.8 }],
};
assert.deepEqual(middleFrames(timeline).map((m) => [m.shot, m.frame]), [["S1", 23], ["S2", 83], ["S3", 191]], "one frame in the middle of each segment, a graphics card skipped");
const light = (values) => finalLight("final.mp4", timeline, { measure: (file, frames) => frames.map((f) => values[f]) });
const dark = light({ 23: 40, 83: 150, 191: 120 });
assert.deepEqual(dark.finalLuma.shots.map((s) => [s.shot, s.luma]), [["S1", 40], ["S2", 150], ["S3", 120]]);
assert.deepEqual(dark.finalLuma.dark.map((s) => [s.shot, s.luma, s.deliberate]), [["S1", 40, false]]);
assert.match(dark.lumaWarning, /dans la vidéo finale, un plan est trop sombre/);
assert.match(dark.lumaWarning, /S1 à 0,96 s \(40\/255\)/);
assert.match(dark.lumaWarning, /effet du master .*baisse sa force ou retire-le.*Sinon, éclaire le décor/);
assert.doesNotMatch(dark.lumaWarning, /S2|S3/);
assert.match(light({ 23: 40, 83: 60, 191: 120 }).lumaWarning, /2 plans sont trop sombres .*S1 à 0,96 s \(40\/255\), S2 à 3,46 s \(60\/255\)\. Si leurs images/);
const lit = light({ 23: 120, 83: 150, 191: 130 });
assert.equal(lit.lumaWarning, undefined, "every shot lit: no warning");
assert.deepEqual(lit.finalLuma.dark, []);
const night = light({ 23: 120, 83: 150, 191: 50 });
assert.deepEqual(night.finalLuma.dark.map((s) => [s.shot, s.deliberate, s.grades]), [["S3", true, [{ look: "night", strength: 0.8 }]]]);
assert.match(night.lumaWarning, /S3 à 7,96 s \(50\/255, étalonnage night 0,8, sombre par choix : peut-être voulu\)/);
const failed = finalLight("final.mp4", timeline, { measure: () => { throw new Error("ffmpeg introuvable"); } });
assert.deepEqual(failed, { finalLuma: { measured: false, note: "non mesuré : ffmpeg introuvable" } }, "a failed measure: « non mesuré », no warning, no throw");
assert.equal(finalLight("final.mp4", timeline, { measure: () => [1] }).finalLuma.measured, false, "a short answer: not measured");
assert.equal(lumaWarning(failed.finalLuma), null);

// 5. With ffmpeg: real measures and the master's report
if (spawnSync("ffmpeg", ["-version"]).status !== 0) {
	console.log("verify-video-studio-p23: ffmpeg missing, real measures skipped");
} else {
	const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-p23-"));
	process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json");
	process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
	process.env.COZYCLAY_JUDGE = "off";
	process.env.COZYCLAY_VROID = "off";
	try {
		// a flat gray 1080x1920 picture of luma 160 through a chain: its mean luma
		const flat = (chain) => {
			const gray = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=c=0xA0A0A0:s=1080x1920:d=0.1,format=gray,format=yuv420p${chain ? `,${chain}` : ""}`, "-frames:v", "1", "-pix_fmt", "gray", "-f", "rawvideo", "-"], { maxBuffer: 1 << 22 });
			return gray.reduce((sum, v) => sum + v, 0) / gray.length;
		};
		const base = flat("");
		const edge = flat(`vignette=angle=${flashAngle(1)}`) / base - 1;
		assert.ok(edge < -0.1 && edge >= -0.15, `flashback's vignette at full strength: ${(edge * 100).toFixed(1)} %`);
		const memory = flat(GRADE_LOOKS.flashback(0.55).filters("").join(",")) / base - 1;
		assert.ok(memory > -0.15, `flashback 0.55, the whole grade: ${(memory * 100).toFixed(1)} %`);

		// one pass over a real MP4: a dark second then a light one
		const clip = join(tmpRoot, "two.mp4");
		execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=0x101010:s=64x64:r=24:d=1", "-f", "lavfi", "-i", "color=c=0xB0B0B0:s=64x64:r=24:d=1", "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", "-pix_fmt", "yuv420p", clip]);
		const [a, b] = framesLuma(clip, [12, 36]);
		assert.ok(a < 30 && b > 150, `frames 12 / 36: ${a} / ${b}`);
		assert.match(finalLight(join(tmpRoot, "none.mp4"), timeline).finalLuma.note, /^non mesuré : /, "no file: not measured, no throw");

		// the master: a dark clip and a lit one, an older plan's vignette look and finish; the warning on every surface
		const { createEpisode, episodePaths, readEpisode, writeEpisode } = await import("../bin/video-studio/episode.mjs");
		const { generateEpisodeVoice } = await import("../bin/video-studio/nouveau-voice.mjs");
		const { planEpisode } = await import("../bin/video-studio/plan.mjs");
		const { masterEpisode } = await import("../bin/video-studio/master.mjs");
		const { episodeFacts, gate } = await import("../bin/video-studio/director-gate.mjs");
		const { videoRenderTools } = await import("../mcp/video-studio-render.mjs");
		const { createVideoStudioFinishTools } = await import("../bin/agent/video-studio-finish-tools.mjs");
		const slug = "p23";
		createEpisode({ rootDir: tmpRoot, slug, title: "Nuit", lang: "fr", aspect: "9:16", script: ["Léo pose sa tasse sur la table.", "La vapeur monte doucement dans le salon."] });
		await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
		const { episode } = readEpisode(slug, { rootDir: tmpRoot });
		episode.sets = { salon: { name: "Salon", environment: "un salon chaleureux, un canapé vert, une table basse en bois et une lampe" } };
		episode.shots = [{ id: "S1", set: "salon", size: "MS", subject: "Léo", action: "pose la tasse" }, { id: "S2", set: "salon", size: "CU", subject: "Léo", action: "regarde la vapeur" }];
		episode.edit = [{ at: "start", shot: "S1", look: "vignette" }, { at: "La", shot: "S2" }];
		episode.finish = { grain: 0, vignette: 0.5, lift: false }; // exact light below: no grain, no lift; the vignette is ignored
		writeEpisode(slug, episode, { rootDir: tmpRoot });
		planEpisode({ slug, rootDir: tmpRoot });
		const paths = episodePaths(slug, { rootDir: tmpRoot });
		mkdirSync(paths.clipsDir, { recursive: true });
		for (const [shot, color] of [["S1", "0x141414"], ["S2", "0xB4B4B4"]]) execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=108x192:r=24:d=12`, "-pix_fmt", "yuv420p", join(paths.clipsDir, `${shot}.mp4`)]);
		const mastered = masterEpisode({ slug, rootDir: tmpRoot, subtitles: false });
		assert.equal(mastered.ok, true);
		assert.deepEqual(mastered.finish, { grain: 0, grade: 1, lift: false });
		assert.deepEqual(mastered.finalLuma.dark.map((s) => s.shot), ["S1"], `dark: ${JSON.stringify(mastered.finalLuma)}`);
		assert.ok(mastered.finalLuma.shots.find((s) => s.shot === "S2").luma > 150);
		assert.match(mastered.lumaWarning, /^Attention : dans la vidéo finale, un plan est trop sombre .*S1 à /);
		const report = JSON.parse(readFileSync(paths.reportFile, "utf8"));
		assert.equal(report.lumaWarning, mastered.lumaWarning, "out/report.json holds the warning");
		assert.deepEqual(report.finalLuma.dark.map((s) => s.shot), ["S1"]);
		const mcp = videoRenderTools({ tool: (name, def, handler) => ({ name, handler }), text: (t) => ({ content: [{ type: "text", text: t }] }) }).find((t) => t.name === "video_master");
		assert.equal(JSON.parse((await mcp.handler({ slug, rootDir: tmpRoot, subtitles: false, wait: true })).content[0].text).lumaWarning, mastered.lumaWarning, "MCP video_master answers with the warning");
		const agent = createVideoStudioFinishTools({ fn: (name, description, props, required, handler) => ({ name, handler }), rootDir: tmpRoot }).find((t) => t.name === "video_master");
		assert.equal((await agent.handler({ slug, subtitles: false })).lumaWarning, mastered.lumaWarning, "the agent's video_master answers with the warning");
		assert.ok(gate({ kind: "finish" }, episodeFacts(slug, tmpRoot), null).includes(mastered.lumaWarning), "the director's finish gate names the dark shot");
		// a shot dark under night: named in the report, left to the agent's choice by the gate
		writeFileSync(paths.reportFile, JSON.stringify({ ...report, finalLuma: { ...report.finalLuma, dark: report.finalLuma.dark.map((s) => ({ ...s, deliberate: true })) } }));
		assert.ok(!gate({ kind: "finish" }, episodeFacts(slug, tmpRoot), null).includes(mastered.lumaWarning), "dark on purpose: not a defect of the finish");
	} finally {
		rmSync(tmpRoot, { recursive: true, force: true });
	}
}
console.log("verify-video-studio-p23: ok");
