#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	aspectDimensions,
	createEpisode,
	DEFAULT_FPS,
	DEFAULT_LEAD_FRAMES,
	DEFAULT_TAIL_SEC,
	defaultEpisodesRoot,
	listEpisodes,
	normalizeAspect,
	readEpisode,
	stripAudioTags,
	tokenizeScriptWords,
	validateSlug,
	writeEpisode,
} from "../bin/video-studio/episode.mjs";
import {
	formatIndexedWords,
	generateEpisodeVoice,
	importProposalFromNouveau,
	loadVideoEnv,
	realignWordsToScript,
	resolveVoiceId,
} from "../bin/video-studio/nouveau-voice.mjs";
import { auditPace, planEpisode, resolveCue } from "../bin/video-studio/plan.mjs";
import { runVideoCli } from "../bin/video-studio/cli.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p1-"));

try {
	// 1. Episode contract & French script tokenization
	assert.equal(validateSlug("Gravite-Zero_01"), "gravite-zero_01");
	assert.throws(() => validateSlug("../bad"), /Invalid episode slug/);
	assert.equal(normalizeAspect("9:16"), "9:16");
	assert.deepEqual(aspectDimensions("9:16"), { width: 1080, height: 1920 });
	assert.deepEqual(aspectDimensions("16:9"), { width: 1920, height: 1080 });
	assert.throws(() => normalizeAspect("4:3"), /Unsupported aspect/);
	assert.equal(DEFAULT_FPS, 24);
	assert.equal(DEFAULT_LEAD_FRAMES, 2);
	assert.equal(DEFAULT_TAIL_SEC, 0.8);
	assert.ok(defaultEpisodesRoot(tmpRoot).endsWith("/episodes"));

	assert.equal(stripAudioTags("[whispers] Et si la gravité [excited] disparaissait ?"), "Et si la gravité disparaissait ?");
	assert.equal(stripAudioTags("Il part <stress>vraiment</stress> : <emphasis>27 villes</emphasis>.<break time=\"1s\"/> Fin"), "Il part vraiment : 27 villes. Fin", "voice markup is no spoken word");
	const toks = tokenizeScriptWords("[whispers] Et si la gravité disparaissait pendant dix secondes ?");
	assert.deepEqual(toks.map((t) => t.w), ["Et", "si", "la", "gravité", "disparaissait", "pendant", "dix", "secondes"]);
	assert.equal(toks[7].p, "?");

	const created = createEpisode({
		rootDir: tmpRoot,
		slug: "zero-g-test",
		title: "Et si la gravité disparaissait ?",
		lang: "fr",
		aspect: "9:16",
		script: [
			"[excited] Et si la gravité disparaissait pendant dix secondes ?",
			"Tout décolle du sol ! Les chaises, l'eau, et même toi.",
			"Puis la gravité revient d'un seul coup.",
		],
	});
	assert.equal(created.episode.schema, "cozyclay.episode.v1");
	assert.equal(created.episode.script.length, 3);
	assert.equal(listEpisodes({ rootDir: tmpRoot }).length, 1);

	// 2. Voice aliases, env, alignment, mock voice + caching
	assert.equal(resolveVoiceId("hugo"), "3Tp5mYhT9wrfnry9pzvV");
	assert.equal(resolveVoiceId("Léa"), "KSyQzmsYhFbuOhqj1Xxv");
	assert.equal(resolveVoiceId("customVoice123"), "customVoice123");
	const envCfg = loadVideoEnv({ COZYCLAY_VOICE_URL: "http://127.0.0.1:8005/", ELEVENLABS_API_KEY: "test-key" }, tmpRoot);
	assert.equal(envCfg.nouveauUrl, "http://127.0.0.1:8005");
	assert.equal(envCfg.elevenlabsApiKey, "test-key");

	const aligned = realignWordsToScript(
		[{ w: "Et" }, { w: "la" }, { w: "gravité", p: "!" }],
		[{ word: "et", start: 0.0, end: 0.2 }, { word: "gravite", start: 0.5, end: 0.9 }],
		1.0,
		24,
	);
	assert.equal(aligned.length, 3);
	assert.equal(aligned[2].w, "gravité");
	assert.equal(aligned[2].p, "!");
	assert.ok(aligned[1].s >= 0.2 && aligned[1].e <= 0.501);

	const voice1 = await generateEpisodeVoice({ slug: "zero-g-test", rootDir: tmpRoot, mock: true });
	assert.equal(voice1.ok, true);
	assert.equal(voice1.cached, false);
	assert.equal(voice1.provider, "mock");
	assert.ok(existsSync(created.paths.voiceWav));
	assert.ok(existsSync(created.paths.wordsFile));
	assert.ok(formatIndexedWords(voice1.words).includes("gravité"));

	const voice2 = await generateEpisodeVoice({ slug: "zero-g-test", rootDir: tmpRoot, mock: true });
	assert.equal(voice2.cached, true);

	// 3. Mocked :8005 proposal import + :8005 TTS/ASR with real ffmpeg atempo
	const sampleMp3 = join(tmpRoot, "sample.mp3");
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "2.0", "-c:a", "libmp3lame", sampleMp3]);
	const sampleMp3Bytes = readFileSync(sampleMp3);

	const fakeFetch = async (url) => {
		const u = String(url);
		if (u.endsWith("/api/videos/vid-42")) return { ok: true, json: async () => ({ id: "vid-42", title: "Gravité Zéro" }) };
		if (u.endsWith("/api/videos/vid-42/translations")) {
			return { ok: true, json: async () => ({ proposals: [{ selected: true, lang: "fr", text: "Et si la gravité coupait ?\nTout s'envole." }] }) };
		}
		if (u.endsWith("/tts/check")) return { ok: true, json: async () => ({ exists: false }) };
		if (u.endsWith("/tts/elevenlabs")) return { ok: true, json: async () => ({ audioPath: "/media/vid-42.mp3" }) };
		if (u.endsWith("/media/vid-42.mp3")) return { ok: true, arrayBuffer: async () => sampleMp3Bytes.buffer.slice(sampleMp3Bytes.byteOffset, sampleMp3Bytes.byteOffset + sampleMp3Bytes.byteLength) };
		if (u.includes("/tts/transcribe")) {
			return { ok: true, json: async () => ({ words: [{ word: "Et", start: 0.0, end: 0.2 }, { word: "gravite", start: 0.6, end: 1.0 }, { word: "senvole", start: 1.5, end: 1.9 }] }) };
		}
		return { ok: false, status: 404, text: async () => "not found" };
	};

	const imported = await importProposalFromNouveau({ videoId: "vid-42", fetchImpl: fakeFetch });
	assert.equal(imported.title, "Gravité Zéro");
	assert.equal(imported.script.length, 2);
	createEpisode({ rootDir: tmpRoot, slug: "nouveau-42", title: imported.title, videoId: "vid-42", script: imported.script });
	const voiceNouveau = await generateEpisodeVoice({ slug: "nouveau-42", rootDir: tmpRoot, tempo: 1.25, fetchImpl: fakeFetch });
	assert.equal(voiceNouveau.provider, "nouveau-8005");
	assert.ok(voiceNouveau.durationSec > 1.3 && voiceNouveau.durationSec < 1.9);

	// 4. Word-cued timeline planner, FX, pace & monotony audit
	const { episode } = readEpisode("zero-g-test", { rootDir: tmpRoot });
	episode.sets = { living_room: { style: "cozy-apartment" } };
	episode.shots = [
		{ id: "S1", set: "living_room", size: "WS", view: "front", move: "push", subject: "Hero", action: "stands in living room" },
		{ id: "S2", set: "living_room", size: "CU", view: "low", move: "handheld", subject: "Chair", action: "floats up" },
		{ id: "S3", set: "living_room", size: "CU", view: "low", move: "static", subject: "Hero", action: "drops back down" },
	];
	episode.edit = [
		{ at: "start", shot: "S1" },
		{ at: "gravité", shot: "S2" },
		{ at: "décolle", shot: "S3" },
		{ at: "gravité#2+2", shot: "S1", reverse: true, look: "flash_warm" },
	];
	episode.fx = [
		{ at: "S2", type: "flash", durationFrames: 2 },
		{ at: "S3+4", type: "shake", durationFrames: 6, strength: 12 },
	];
	writeEpisode("zero-g-test", episode, { rootDir: tmpRoot });

	const planned = planEpisode({ slug: "zero-g-test", rootDir: tmpRoot });
	assert.equal(planned.timeline.segments.length, 4);
	assert.equal(planned.timeline.shots.length, 3);
	assert.equal(planned.timeline.segments[3].reverse, true);
	assert.equal(planned.timeline.fx.length, 2);
	assert.equal(planned.timeline.fx[1].frame, planned.timeline.segments[2].startFrame + 4);
	assert.ok(planned.timeline.pace.monotony.length === 1, "S2 -> S3 share set+CU+low and must trigger monotony warning");
	assert.ok(existsSync(planned.paths.timelineFile));
	assert.ok(readFileSync(planned.paths.shotlistFile, "utf8").includes("| seg01 | S1 |"));

	assert.equal(resolveCue("f:30", [], { fps: 24 }), 30);
	assert.equal(resolveCue("s:1.5", [], { fps: 24 }), 36);
	assert.equal(resolveCue("+12", [], { prevFrame: 20 }), 32);
	assert.equal(resolveCue("w:0", voice1.words, { lead: 0 }), voice1.words[0].fs);
	assert.equal(auditPace(planned.timeline.segments, { fps: 24 }).segmentCount, 4);

	// 5. CLI wrapper smoke
	const cliCreate = await runVideoCli(["create", "cli-ep", "--title", "CLI Test", "--script", "Un deux trois quatre cinq six."], { rootDir: tmpRoot });
	assert.equal(cliCreate.ok, true);
	const cliVoice = await runVideoCli(["voice", "cli-ep", "--mock"], { rootDir: tmpRoot });
	assert.equal(cliVoice.ok, true);
	const cliStatus = await runVideoCli(["status", "cli-ep"], { rootDir: tmpRoot });
	assert.equal(cliStatus.files.voice, true);
	const cliList = await runVideoCli(["list"], { rootDir: tmpRoot });
	assert.equal(cliList.episodes.length, 3);

	// 6. MCP tool handlers
	const handlers = createToolHandlers();
	const byName = new Map(handlers.map((h) => [h.name, h]));
	assert.ok(byName.has("video_create_episode"));
	assert.ok(byName.has("video_voice"));
	assert.ok(byName.has("video_plan"));

	const mcpCreate = await byName.get("video_create_episode").handler({
		slug: "mcp-ep",
		title: "MCP Test",
		script: ["Bonjour le monde !", "Voici une coupe rapide."],
		rootDir: tmpRoot,
	});
	assert.equal(JSON.parse(mcpCreate.content[0].text).ok, true);

	const mcpVoice = await byName.get("video_voice").handler({ slug: "mcp-ep", mock: true, rootDir: tmpRoot });
	const mcpVoiceJson = JSON.parse(mcpVoice.content[0].text);
	assert.equal(mcpVoiceJson.ok, true);
	assert.ok(mcpVoiceJson.indexedWords.includes("coupe"));

	const mcpPlan = await byName.get("video_plan").handler({
		slug: "mcp-ep",
		shots: [{ id: "S1", size: "WS", view: "front" }, { id: "S2", size: "CU", view: "side" }],
		edit: [{ at: "start", shot: "S1" }, { at: "coupe", shot: "S2" }],
		rootDir: tmpRoot,
	});
	const mcpPlanJson = JSON.parse(mcpPlan.content[0].text);
	assert.equal(mcpPlanJson.ok, true);
	assert.equal(mcpPlanJson.segmentCount, 2);
	assert.equal(mcpPlanJson.pace.monotony.length, 0);

	// 7. Creating an episode that exists is refused (EPISODE_EXISTS) and leaves episode.json byte for byte; overwrite: true starts it again.
	const zeroFile = created.paths.episodeFile;
	const zeroBytes = readFileSync(zeroFile);
	assert.ok(readEpisode("zero-g-test", { rootDir: tmpRoot }).episode.shots.length > 0, "the episode holds a plan");
	assert.throws(
		() => createEpisode({ rootDir: tmpRoot, slug: "zero-g-test", title: "Autre", script: ["Un."] }),
		(error) => error.code === "EPISODE_EXISTS" && error.message.includes("video_plan") && error.message.includes("overwrite: true"),
	);
	assert.deepEqual(readFileSync(zeroFile), zeroBytes, "a refused creation writes nothing");
	const mcpAgain = await byName.get("video_create_episode").handler({ slug: "zero-g-test", title: "Autre", script: ["Un."], rootDir: tmpRoot });
	assert.equal(mcpAgain.isError, true);
	assert.ok(mcpAgain.content[0].text.includes("EPISODE_EXISTS"));
	assert.deepEqual(readFileSync(zeroFile), zeroBytes, "the MCP tool refuses too");
	const mcpRedo = await byName.get("video_create_episode").handler({ slug: "zero-g-test", title: "Autre", script: ["Un."], overwrite: true, rootDir: tmpRoot });
	assert.equal(JSON.parse(mcpRedo.content[0].text).ok, true);
	const redone = readEpisode("zero-g-test", { rootDir: tmpRoot }).episode;
	assert.deepEqual([redone.title, redone.script, redone.shots, redone.edit, redone.fx, redone.sets], ["Autre", ["Un."], [], [], [], {}], "overwrite: true empties the episode");

	console.log("PASS verify-video-studio-p1 (episode, :8005 voice/mock, word-cued timeline, CLI, MCP)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
