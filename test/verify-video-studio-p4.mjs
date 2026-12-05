#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { buildEpisodeSfx, defaultSfxCacheDir, listSfxLibrary } from "../bin/video-studio/sfx.mjs";
import { runEpisodeMixcheck } from "../bin/video-studio/mixcheck.mjs";
import { runVideoCli } from "../bin/video-studio/cli.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p4-"));
const fakeCache = join(tmpRoot, "sfx-cache");
const fakeLib = join(tmpRoot, "ext-lib");
mkdirSync(fakeCache, { recursive: true });
mkdirSync(fakeLib, { recursive: true });

try {
	// Create a real short MP3 fixture in ext-lib so library reuse + ElevenLabs mock work with real ffmpeg decode
	const sampleMp3 = join(fakeLib, "whoosh_fast-11223344.mp3");
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.6", "-c:a", "libmp3lame", sampleMp3]);
	const sampleMp3Bytes = readFileSync(sampleMp3);

	const env = { ...process.env, COZYCLAY_SFX_CACHE: fakeCache, COZYCLAY_SFX_DIR: fakeLib, ELEVENLABS_API_KEY: "test-xi-key" };
	assert.equal(defaultSfxCacheDir(env), fakeCache);
	assert.equal(listSfxLibrary({ query: "whoosh", env }).length, 1);

	// 1. Create episode + voice + timeline
	createEpisode({
		rootDir: tmpRoot,
		slug: "p4-sound",
		title: "Test Design Sonore",
		lang: "fr",
		aspect: "9:16",
		script: [
			"Et si la gravité disparaissait pendant dix secondes ?",
			"Boumm ! Tout décolle dans le salon !",
		],
	});
	await generateEpisodeVoice({ slug: "p4-sound", rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode("p4-sound", { rootDir: tmpRoot });
	// Replace silent mock voice with a realistic speech-level tone (~ -11 dBFS) so mixcheck can test masking margin
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=4.2", "-af", "volume=3.0", "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", paths.voiceWav]);

	episode.sets = { salon: { name: "Salon" } };
	episode.shots = [
		{ id: "S1", set: "salon", size: "WS", view: "front", move: "push" },
		{ id: "S2", set: "salon", size: "CU", view: "low", move: "handheld" },
	];
	episode.edit = [
		{ at: "start", shot: "S1" },
		{ at: "Boumm", shot: "S2" },
	];
	episode.sound = {
		clips: {
			boom_hit: ["deep sub-bass cinematic impact boom", 1.2],
			amb_room: ["quiet cozy room tone ambience", 2.0],
			bed_pulse: ["subtle warm minimalist synth pulse", 2.0],
		},
		events: [
			{ at: "S1+4", clip: "whoosh_fast", gain: 0.15, align: "peak" },
			{ at: "S2", clip: "boom_hit", gain: 0.95, align: "onset" },
		],
		ambiences: { salon: { clip: "amb_room", gain: 0.04 } },
		music: { clip: "bed_pulse", gain: 0.04 },
	};
	writeEpisode("p4-sound", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p4-sound", rootDir: tmpRoot });

	// 2. Dry run reports 3 clips to generate, 1 already in library (whoosh_fast)
	const dry = await buildEpisodeSfx({ slug: "p4-sound", rootDir: tmpRoot, dry: true, env });
	assert.equal(dry.ok, true);
	assert.equal(dry.dry, true);
	assert.equal(dry.cachedCount, 1);
	assert.equal(dry.toGenerate.length, 3);
	assert.equal(dry.totalGenerateSec, 5.2);

	// 3. Mocked ElevenLabs HTTP generation + caching + sfx_cost.json + mixing
	let apiCalls = 0;
	const fakeFetch = async (url, init) => {
		assert.ok(String(url).includes("/v1/sound-generation"));
		assert.equal(init.headers["xi-api-key"], "test-xi-key");
		apiCalls += 1;
		return { ok: true, arrayBuffer: async () => sampleMp3Bytes.buffer.slice(sampleMp3Bytes.byteOffset, sampleMp3Bytes.byteOffset + sampleMp3Bytes.byteLength) };
	};

	const gen1 = await buildEpisodeSfx({ slug: "p4-sound", rootDir: tmpRoot, env, fetchImpl: fakeFetch });
	assert.equal(gen1.ok, true);
	assert.equal(apiCalls, 3);
	assert.equal(gen1.generatedCount, 3);
	assert.equal(gen1.musicWritten, true);
	assert.ok(existsSync(paths.sfxWav));
	assert.equal(readFileSync(paths.sfxWav).subarray(0, 4).toString("ascii"), "RIFF");
	assert.ok(existsSync(join(paths.audioDir, "sfx_cost.json")));

	// Second run hits cache: 0 API calls
	const gen2 = await buildEpisodeSfx({ slug: "p4-sound", rootDir: tmpRoot, env, fetchImpl: fakeFetch });
	assert.equal(gen2.generatedCount, 0);
	assert.equal(gen2.cachedCount, 4);
	assert.equal(apiCalls, 3);

	// 4. Mixcheck flags the loud 0.95 boom_hit over the 0.25 voice!
	const checkLoud = runEpisodeMixcheck({ slug: "p4-sound", marginDb: 3.0, rootDir: tmpRoot });
	assert.equal(checkLoud.ok, false, "loud SFX (0.95) over 0.25 voice must be flagged");
	assert.ok(checkLoud.flagCount >= 1);
	assert.equal(checkLoud.flags[0].stem, "sfx");

	// Lower boom_hit gain to 0.08 -> re-mix -> mixcheck passes!
	episode.sound.events[1].gain = 0.08;
	writeEpisode("p4-sound", episode, { rootDir: tmpRoot });
	await buildEpisodeSfx({ slug: "p4-sound", rootDir: tmpRoot, env, fetchImpl: fakeFetch });
	const checkClean = runEpisodeMixcheck({ slug: "p4-sound", marginDb: 3.0, rootDir: tmpRoot });
	assert.equal(checkClean.ok, true, `clean mix should pass mixcheck, got flags: ${JSON.stringify(checkClean.flags)}`);
	assert.equal(checkClean.flagCount, 0);

	// 5. Offline mock SFX + CLI + MCP tools
	const cliLib = await runVideoCli(["sfx-lib", "whoosh"], { rootDir: tmpRoot });
	assert.equal(cliLib.ok, true);
	const cliSfx = await runVideoCli(["sfx", "p4-sound", "--mock"], { rootDir: tmpRoot });
	assert.equal(cliSfx.ok, true);
	const cliCheck = await runVideoCli(["mixcheck", "p4-sound"], { rootDir: tmpRoot });
	assert.equal(cliCheck.ok, true);

	const handlers = createToolHandlers();
	const byName = new Map(handlers.map((h) => [h.name, h]));
	const mcpLib = JSON.parse((await byName.get("video_sfx_library").handler({ query: "", rootDir: tmpRoot })).content[0].text);
	assert.equal(mcpLib.ok, true);
	const mcpSfx = JSON.parse((await byName.get("video_sfx").handler({ slug: "p4-sound", mock: true, rootDir: tmpRoot })).content[0].text);
	assert.equal(mcpSfx.ok, true);
	const mcpCheck = JSON.parse((await byName.get("video_mixcheck").handler({ slug: "p4-sound", marginDb: 3, rootDir: tmpRoot })).content[0].text);
	assert.equal(mcpCheck.ok, true);

	console.log("PASS verify-video-studio-p4 (SFX library, ElevenLabs gen/cache, ambience/music mix, mixcheck, CLI, MCP)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
