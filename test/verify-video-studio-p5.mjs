#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, finalResolution, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { buildEpisodeSfx } from "../bin/video-studio/sfx.mjs";
import { renderEpisodeClips } from "../bin/video-studio/render-clips.mjs";
import { buildEpisodeSubtitles, groupSubtitleChunks } from "../bin/video-studio/subtitles.mjs";
import { masterEpisode } from "../bin/video-studio/master.mjs";
import { runVideoCli } from "../bin/video-studio/cli.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p5-"));

try {
	// 1. Subtitle chunking
	const chunks = groupSubtitleChunks([
		{ i: 0, w: "Et", s: 0.0, e: 0.2 },
		{ i: 1, w: "si", s: 0.2, e: 0.4 },
		{ i: 2, w: "la", s: 0.4, e: 0.6 },
		{ i: 3, w: "gravité", p: "?", s: 0.6, e: 1.0 },
		{ i: 4, w: "Boumm", p: "!", s: 1.1, e: 1.4 },
	], { maxWords: 3, maxChars: 22 });
	assert.equal(chunks.length, 3);
	assert.equal(chunks[2][0].w, "Boumm");

	// 2. Full episode setup (voice + timeline + scene + mock SFX)
	createEpisode({
		rootDir: tmpRoot,
		slug: "p5-master",
		title: "Et si la gravité disparaissait ?",
		lang: "fr",
		aspect: "9:16",
		script: [
			"Et si la gravité disparaissait ?",
			"Tout décolle ! Puis tout retombe.",
		],
	});
	await generateEpisodeVoice({ slug: "p5-master", rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode("p5-master", { rootDir: tmpRoot });
	// Audible speech-like tone for real two-pass EBU R128 -14 LUFS verification
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=240:duration=4.0", "-af", "volume=2.0", "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", paths.voiceWav]);

	episode.sets = { salon: { name: "Salon" } };
	episode.shots = [
		{ id: "S1", set: "salon", size: "WS", view: "front", move: "push" },
		{ id: "S2", set: "salon", size: "CU", view: "low", move: "handheld" },
	];
	episode.edit = [
		{ at: "start", shot: "S1" },
		{ at: "décolle", shot: "S2", look: "flash_warm" },
		{ at: "retombe", shot: "S1", reverse: true },
	];
	episode.fx = [
		{ at: "S2", type: "flash", durationFrames: 2 },
		{ at: "S2+4", type: "shake", durationFrames: 6, strength: 12 },
	];
	episode.sound = {
		clips: { boom: ["cinematic impact", 0.8] },
		events: [{ at: "S2", clip: "boom", gain: 0.12, align: "onset" }],
	};
	writeEpisode("p5-master", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p5-master", rootDir: tmpRoot });
	syncEpisodeScene({ slug: "p5-master", rootDir: tmpRoot });
	await buildEpisodeSfx({ slug: "p5-master", rootDir: tmpRoot, mock: true });

	// 3. Per-shot clip render (mock) + cache hit
	const r1 = await renderEpisodeClips({ slug: "p5-master", rootDir: tmpRoot, scale: 0.5, mock: true });
	assert.equal(r1.ok, true);
	assert.equal(r1.rendered, 2);
	assert.equal(r1.cached, 0);
	assert.ok(existsSync(r1.clips[0].path));

	const r2 = await renderEpisodeClips({ slug: "p5-master", rootDir: tmpRoot, scale: 0.5, mock: true });
	assert.equal(r2.rendered, 0);
	assert.equal(r2.cached, 2);

	// 4. ASS subtitles
	const subs = buildEpisodeSubtitles({ slug: "p5-master", rootDir: tmpRoot });
	assert.equal(subs.ok, true);
	const assText = readFileSync(subs.subtitlesFile, "utf8");
	assert.ok(assText.includes("PlayResX: 1080"));
	assert.ok(assText.includes("PlayResY: 1920"));
	assert.ok(assText.includes("\\c&H0000D7FF&"));
	assert.ok(assText.includes("gravité"));

	// 5. Master assembly + FX + subtitles + two-pass EBU R128 -14 LUFS
	const master = masterEpisode({ slug: "p5-master", rootDir: tmpRoot });
	assert.equal(master.ok, true);
	assert.equal(master.width, 1080);
	assert.equal(master.height, 1920);
	assert.equal(master.videoCodec, "h264");
	assert.equal(master.audioCodec, "aac");
	assert.equal(master.subtitlesBurned, true);
	assert.equal(master.loudness.normalized, true);
	assert.ok(master.loudness.integratedLufs >= -15.5 && master.loudness.integratedLufs <= -12.5, `Expected ~-14 LUFS, got ${master.loudness.integratedLufs}`);
	assert.ok(master.loudness.truePeakDbtp <= -1.0, `Expected TP <= -1.0 dBTP, got ${master.loudness.truePeakDbtp}`);
	assert.ok(existsSync(paths.finalMp4));
	assert.ok(existsSync(paths.reportFile));

	// 6. CLI + MCP tools
	const cliSub = await runVideoCli(["subtitles", "p5-master"], { rootDir: tmpRoot });
	assert.equal(cliSub.ok, true);
	const cliRen = await runVideoCli(["render", "p5-master", "--scale", "0.5", "--mock", "--skip-checks", "--reason", "test"], { rootDir: tmpRoot });
	assert.equal(cliRen.ok, true);
	const cliMas = await runVideoCli(["master", "p5-master"], { rootDir: tmpRoot });
	assert.equal(cliMas.ok, true);

	// 5b. Final clips in 2k (a new resolution renders again) and a master that keeps it; the user's default; a bad value
	const r2k = await renderEpisodeClips({ slug: "p5-master", rootDir: tmpRoot, resolution: "2k", mock: true });
	assert.equal(r2k.rendered, 2);
	assert.deepEqual([r2k.resolution, r2k.width, r2k.height], ["2k", 1440, 2560]);
	const master2k = masterEpisode({ slug: "p5-master", rootDir: tmpRoot });
	assert.deepEqual([master2k.width, master2k.height], [1440, 2560]);
	assert.equal(finalResolution(null, { COZYCLAY_FINAL_RESOLUTION: "4K" }), "4k");
	assert.equal(finalResolution(null, {}), "1080p");
	assert.throws(() => finalResolution("8k", {}), /Unsupported resolution/);

	const handlers = createToolHandlers();
	const byName = new Map(handlers.map((h) => [h.name, h]));
	const gate = JSON.parse((await byName.get("video_render_clips").handler({ slug: "p5-master", scale: 0.5, mock: true, rootDir: tmpRoot })).content[0].text);
	assert.equal(gate.code, "CHECKS_OPEN");
	// This mock episode has no compiled animation. Exercise the same explicit
	// exception as the CLI above, waiting for the result before deleting it.
	const mcpRen = JSON.parse((await byName.get("video_render_clips").handler({
		slug: "p5-master", scale: 0.5, mock: true, rootDir: tmpRoot, wait: true, skipChecks: true, reason: "mock render test",
	})).content[0].text);
	assert.equal(mcpRen.ok, true);
	assert.equal(mcpRen.clips.length, 2);
	const mcpSub = JSON.parse((await byName.get("video_subtitles").handler({ slug: "p5-master", rootDir: tmpRoot })).content[0].text);
	assert.equal(mcpSub.ok, true);
	const mcpMas = JSON.parse((await byName.get("video_master").handler({ slug: "p5-master", rootDir: tmpRoot, wait: true })).content[0].text);
	assert.equal(mcpMas.ok, true);

	console.log(`PASS verify-video-studio-p5 (clips, ASS subtitles, FX, -14 LUFS master = ${master.loudness.integratedLufs} LUFS / ${master.loudness.truePeakDbtp} dBTP, CLI, MCP)`);
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
