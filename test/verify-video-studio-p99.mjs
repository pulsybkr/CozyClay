// p99: the narration of an episode with no :8005 videoId comes straight from ElevenLabs with the server's key
// (elevenlabs-voice.mjs), its words timed from the answer's character alignment (v4 directions are not words); with no
// videoId and no key the error says what to give and not to work around it (ep pi-savant, 15 Dec: an agent called the
// API itself after the old error).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { alignmentWords } from "../bin/video-studio/elevenlabs-voice.mjs";

// alignmentWords: runs between spaces, directions skipped
const said = "[warm] Il <fast>joue</fast> seul.";
const al = { characters: [...said], character_start_times_seconds: [...said].map((_, i) => i / 10), character_end_times_seconds: [...said].map((_, i) => (i + 1) / 10) };
assert.deepEqual(alignmentWords(al).map(w => w.w), ["Il", "joue", "seul."], "directions are not spoken words");
assert.equal(alignmentWords(al)[0].s, 0.7, "a word starts at its first character");
assert.throws(() => alignmentWords({}), /no character alignment/);

const root = mkdtempSync(join(tmpdir(), "cozyclay-video-p99-")), cwd = process.cwd();
process.chdir(root); // loadVideoEnv reads .env from the working directory: none here
try {
	createEpisode({ rootDir: root, slug: "p99-voice", title: "Voix directe", lang: "fr", aspect: "9:16", script: ["[warm] Il joue seul."] });

	// no videoId, no key: told, and told not to work around it
	await assert.rejects(generateEpisodeVoice({ slug: "p99-voice", rootDir: root, env: {} }), /no :8005 videoId and ELEVENLABS_API_KEY is not set[\s\S]*Do not call a TTS API yourself/);

	// no videoId, a key: one request to ElevenLabs with timestamps
	const mp3 = join(root, "tone.mp3");
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=300:duration=1.2", "-c:a", "libmp3lame", mp3]);
	const text = "[warm] Il joue seul.";
	const asked = [];
	const fetchImpl = async (url, init) => {
		asked.push({ url, key: init.headers["xi-api-key"], body: JSON.parse(init.body) });
		return { ok: true, json: async () => ({ audio_base64: readFileSync(mp3).toString("base64"), alignment: { characters: [...text], character_start_times_seconds: [...text].map((_, i) => i * 0.05), character_end_times_seconds: [...text].map((_, i) => (i + 1) * 0.05) } }) };
	};
	const out = await generateEpisodeVoice({ slug: "p99-voice", rootDir: root, voice: "lea", tempo: 1, env: { ELEVENLABS_API_KEY: "test-xi-key" }, fetchImpl });
	assert.equal(asked.length, 1, "one request");
	assert.match(asked[0].url, /api\.elevenlabs\.io\/v1\/text-to-speech\/KSyQzmsYhFbuOhqj1Xxv\/with-timestamps/, "Léa, with timestamps");
	assert.equal(asked[0].key, "test-xi-key", "the server's key");
	assert.equal(out.provider, "elevenlabs-direct");
	assert.deepEqual(out.words.map(w => w.w), ["Il", "joue", "seul"], "the script's words, timed");
	assert.ok(out.words[0].s > 0.2, "the direction's time is not given to the first word");
	assert.ok(existsSync(join(root, "episodes", "p99-voice", "audio", "voice.wav")), "voice.wav written");
} finally {
	process.chdir(cwd);
	rmSync(root, { recursive: true, force: true });
}
console.log("ok p99: a direct ElevenLabs voice with no videoId, and a plain refusal with neither");
