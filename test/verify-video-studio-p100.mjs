// p100: an audio imported into :8005 is used as it is, and the narration's speed is a choice (spec 2026-12-16, voix importée
// et vitesse). An imported audio is never paid for again, whatever the text's length or the voice named; a :8005 that does
// not answer is an error, not a paid take; no speed by default; another speed reuses the take; v4 gets no speed setting.
// Mutations checked: M1 the check after the chunking (long text pays twice); M2 only `source === "upload"` read (case 2 pays);
// M3 the default tempo back to 1.3; M4 the tempo in the take's signature (case 4 pays twice); M5 speed sent for v4.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice, voiceAnswer } from "../bin/video-studio/nouveau-voice.mjs";
import { parseTempo, resolveTempo, tempoForWpm } from "../bin/video-studio/voice-tempo.mjs";

const root = mkdtempSync(join(tmpdir(), "cozyclay-video-p100-")), cwd = process.cwd();
process.chdir(root); // no .env here
let failures = 0;
const check = async (name, fn) => { try { await fn(); console.log(`  ok ${name}`); } catch (e) { failures += 1; console.log(`  FAIL ${name}\n    ${e.stack?.split("\n").slice(0, 3).join("\n    ")}`); } };

try {
	const RAW_SEC = 3;
	const mp3 = join(root, "take.mp3");
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `sine=frequency=220:duration=${RAW_SEC}`, "-c:a", "libmp3lame", mp3]);
	const bytes = readFileSync(mp3), ab = () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
	const env = { COZYCLAY_VOICE_URL: "http://voice.test", ELEVENLABS_API_KEY: "test-key" };

	/** A fake :8005 (and ElevenLabs) that counts paid takes; `check` is what tts/check answers (a function may throw). */
	const service = (check) => {
		const s = { generations: 0, bodies: [] };
		s.fetchImpl = async (url, init = {}) => {
			const u = String(url), json = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) });
			if (u.endsWith("/tts/check")) return json(typeof check === "function" ? check() : check);
			if (u.endsWith("/tts/elevenlabs") || u.includes("api.elevenlabs.io")) {
				s.generations += 1; s.bodies.push(JSON.parse(init.body));
				if (u.includes("api.elevenlabs.io")) return json({ audio_base64: bytes.toString("base64"), alignment: { characters: ["a"], character_start_times_seconds: [0], character_end_times_seconds: [0.2] } });
				return json({ audioPath: "/media/new.mp3" });
			}
			if (u.endsWith(".mp3")) return { ok: true, status: 200, arrayBuffer: async () => ab() };
			if (u.includes("/tts/transcribe")) return json({ words: [{ word: "Un", start: 0.1, end: 0.4 }] });
			throw new Error(`unexpected ${u}`);
		};
		return s;
	};
	const uploaded = { audioPath: "/media/import.mp3", voice: "upload", model: "upload", transcript: null };
	let n = 0;
	const episode = (script, extra = {}) => { const slug = `ep-${n += 1}`; createEpisode({ rootDir: root, slug, title: "T", script, ...extra }); return slug; };

	await check("témoin: imported audio, voice upload, tempo 1: reused, no take", async () => {
		const s = service({ ...uploaded, source: "upload" }), slug = episode(["Un deux trois."], { videoId: "v1" });
		const out = await generateEpisodeVoice({ slug, rootDir: root, voice: "upload", tempo: 1, env, fetchImpl: s.fetchImpl });
		assert.equal(s.generations, 0); assert.equal(out.source, "upload"); assert.equal(out.reused, true); assert.equal(out.voiceId, "upload");
	});

	await check("case 1: a text over 2 500 characters with an imported audio: 0 takes, every word timed", async () => {
		const s = service(uploaded), lines = Array.from({ length: 40 }, (_, i) => `Ligne ${i} avec des mots pour peser lourd dans le texte envoyé à la voix.`);
		const slug = episode(lines, { videoId: "v2" });
		const out = await generateEpisodeVoice({ slug, rootDir: root, env, fetchImpl: s.fetchImpl });
		assert.equal(s.generations, 0, `${s.generations} takes paid`);
		assert.equal(out.wordCount, lines.join(" ").split(/\s+/).length);
		assert.ok(out.words.at(-1).s > out.durationSec / 2, "the words run over the whole audio, not one chunk of it");
	});

	await check("case 2: imported audio marked by voice/model only, voice forgotten: 0 takes", async () => {
		const s = service(uploaded), slug = episode(["Un deux trois."], { videoId: "v3" });
		const out = await generateEpisodeVoice({ slug, rootDir: root, env, fetchImpl: s.fetchImpl });
		assert.equal(s.generations, 0); assert.equal(out.source, "upload");
	});

	await check("case 3: tempo forgotten: the audio keeps its length", async () => {
		const s = service(uploaded), slug = episode(["Un deux trois."], { videoId: "v4" });
		assert.equal(readEpisode(slug, { rootDir: root }).episode.voice.tempo, 1, "a new episode stores no speed");
		const out = await generateEpisodeVoice({ slug, rootDir: root, env, fetchImpl: s.fetchImpl });
		assert.equal(out.tempo, 1); assert.ok(Math.abs(out.durationSec - RAW_SEC) < 0.15, `${out.durationSec} s`);
	});

	await check("case 4: direct ElevenLabs, then 1.2, then 1: one take, back to the original length", async () => {
		const s = service(null), slug = episode(["Un deux trois."]);
		const a = await generateEpisodeVoice({ slug, rootDir: root, voice: "lea", env, fetchImpl: s.fetchImpl });
		const b = await generateEpisodeVoice({ slug, rootDir: root, voice: "lea", tempo: "rapide", env, fetchImpl: s.fetchImpl });
		const c = await generateEpisodeVoice({ slug, rootDir: root, voice: "lea", tempo: 1, env, fetchImpl: s.fetchImpl });
		assert.equal(s.generations, 1, `${s.generations} takes paid`);
		assert.ok(Math.abs(b.durationSec - RAW_SEC / 1.2) < 0.15, `1.2: ${b.durationSec} s`);
		assert.ok(Math.abs(c.durationSec - a.durationSec) < 0.05, `no stacked speed: ${c.durationSec} vs ${a.durationSec}`);
		assert.equal(b.source, "cache"); assert.equal(readEpisode(slug, { rootDir: root }).episode.voice.tempo, 1, "the last speed asked is stored");
		assert.ok(!("speed" in s.bodies[0].voice_settings), "v4: no speed setting sent");
	});

	await check("v4 through :8005: no speed in the request; a v2 model keeps it", async () => {
		const s = service({ audioPath: null }), slug = episode(["Un deux trois."], { videoId: "v5" });
		await generateEpisodeVoice({ slug, rootDir: root, env, fetchImpl: s.fetchImpl });
		assert.equal(s.generations, 1); assert.ok(!("speed" in s.bodies[0]));
		const { episode: ep } = readEpisode(slug, { rootDir: root });
		writeEpisode(slug, { ...ep, voice: { ...ep.voice, modelId: "eleven_multilingual_v2" } }, { rootDir: root });
		await generateEpisodeVoice({ slug, rootDir: root, env, fetchImpl: s.fetchImpl });
		assert.equal(s.bodies[1].speed, 1);
	});

	await check("voice upload with no imported audio, and a :8005 that does not answer: an error, 0 takes", async () => {
		const none = service({ audioPath: null }), slug = episode(["Un."], { videoId: "v6" });
		await assert.rejects(generateEpisodeVoice({ slug, rootDir: root, voice: "upload", env, fetchImpl: none.fetchImpl }), /no imported audio/);
		const down = service(() => { throw new Error("connection refused"); });
		await assert.rejects(generateEpisodeVoice({ slug, rootDir: root, voice: "upload", env, fetchImpl: down.fetchImpl }), /did not say which audio/);
		await assert.rejects(generateEpisodeVoice({ slug, rootDir: root, env, fetchImpl: down.fetchImpl }), /nothing was generated/);
		assert.equal(none.generations + down.generations, 0);
	});

	await check("another voice named over an imported audio: kept, with a warning; force: true pays", async () => {
		const s = service(uploaded), slug = episode(["Un."], { videoId: "v7" });
		const out = await generateEpisodeVoice({ slug, rootDir: root, voice: "lea", env, fetchImpl: s.fetchImpl });
		assert.equal(s.generations, 0); assert.match(out.warnings.join(" "), /imported audio .* kept/);
		await generateEpisodeVoice({ slug, rootDir: root, voice: "lea", force: true, env, fetchImpl: s.fetchImpl });
		assert.equal(s.generations, 1);
	});

	await check("a new import on the same video is used, not the cached take", async () => {
		let key = 1;
		const s = service(() => ({ ...uploaded, size: key })), slug = episode(["Un."], { videoId: "v8" });
		await generateEpisodeVoice({ slug, rootDir: root, env, fetchImpl: s.fetchImpl });
		const again = await generateEpisodeVoice({ slug, rootDir: root, tempo: 1.1, env, fetchImpl: s.fetchImpl });
		assert.equal(again.source, "cache");
		key = 2;
		const fresh = await generateEpisodeVoice({ slug, rootDir: root, tempo: 1.1, env, fetchImpl: s.fetchImpl });
		assert.equal(fresh.source, "upload"); assert.equal(s.generations, 0);
	});

	await check("speed names, targetWpm, both together", async () => {
		assert.deepEqual(["normal", "dynamique", "rapide", "tres-rapide", "Très rapide"].map(parseTempo), [1, 1.1, 1.2, 1.3, 1.3]);
		assert.throws(() => parseTempo("turbo"), /Unknown tempo/); assert.throws(() => parseTempo(3), /out of range/);
		assert.throws(() => resolveTempo({ tempo: 1.2, targetWpm: 200 }), /not both/);
		assert.equal(tempoForWpm(240, 100, 30), 1.2); assert.equal(tempoForWpm(500, 100, 30), 1.4, "kept under 1.4");
		const s = service(null), slug = episode(["Un deux trois quatre."]);
		const out = await generateEpisodeVoice({ slug, rootDir: root, targetWpm: 120, env, fetchImpl: s.fetchImpl });
		assert.ok(out.tempo >= 0.9 && out.tempo <= 1.4 && out.targetWpm === 120); assert.match(out.warnings.join(" "), /targetWpm 120: tempo/);
	});

	await check("an old episode.json with tempo 1.3 keeps its pace", async () => {
		const s = service(uploaded), slug = episode(["Un."], { videoId: "v9" });
		const { episode: ep } = readEpisode(slug, { rootDir: root });
		writeEpisode(slug, { ...ep, voice: { ...ep.voice, tempo: 1.3 } }, { rootDir: root });
		const out = await generateEpisodeVoice({ slug, rootDir: root, env, fetchImpl: s.fetchImpl });
		assert.equal(out.tempo, 1.3); assert.ok(Math.abs(out.durationSec - RAW_SEC / 1.3) < 0.15);
	});

	await check("the MCP and the Studio agent answer the same fields", async () => {
		const { videoStudioTools } = await import("../mcp/video-studio.mjs");
		const { createVideoStudioAgentTools } = await import("../bin/agent/video-studio-tools.mjs");
		const slug = episode(["Un deux."]);
		const mcp = videoStudioTools({ tool: (name, meta, handler) => ({ name, handler }), text: (t) => t }).find((t) => t.name === "video_voice");
		const fromMcp = JSON.parse(await mcp.handler({ slug, mock: true, rootDir: root }));
		const agent = createVideoStudioAgentTools({ rootDir: root }).find((t) => t.name === "video_voice");
		const fromAgent = await agent.handler({ slug, mock: true });
		const fields = ["provider", "reused", "source", "voiceId", "tempo", "wordsPerMinute", "durationSec", "warnings"];
		for (const f of fields) { assert.ok(f in fromMcp, `MCP ${f}`); assert.ok(f in fromAgent, `agent ${f}`); }
		assert.deepEqual(Object.keys(fromMcp).sort(), Object.keys(fromAgent).sort());
		assert.deepEqual(Object.keys(voiceAnswer(slug, { words: [] })).sort(), Object.keys(fromAgent).sort());
	});
} finally {
	process.chdir(cwd);
	rmSync(root, { recursive: true, force: true });
}
if (failures) { console.log(`p100: ${failures} failed`); process.exit(1); }
console.log("ok p100: an imported audio is used as it is, and the speed is a choice that costs no new take");
