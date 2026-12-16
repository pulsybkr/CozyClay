// p101: dialogue episodes (spec 2026-12-16, mode dialogue, lot B). episode.dialogue from a dialogue.v1 script, the
// :8005 dialogue take used as it is and never replaced by one narrator, words tagged with who speaks, mouths filled by
// themselves (a says by hand wins), subtitles that never mix two characters and colour each one, and the plan's hints.
// Mutations checked: M1 the dialogue branch removed (one narrator pays a take); M2 subtitles not cut on a speaker change;
// M3 autoSayRuns ignoring manual names (two mouths on one line).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice, formatIndexedWords } from "../bin/video-studio/nouveau-voice.mjs";
import { autoSayRuns, dialogueAdvice, dialogueOf, NARRATION_COLOUR, subtitleColourOf, tagDialogueWords } from "../bin/video-studio/dialogue.mjs";
import { dialogueChunks } from "../bin/video-studio/dialogue-voice.mjs";
import { groupSubtitleChunks } from "../bin/video-studio/subtitles.mjs";

const root = mkdtempSync(join(tmpdir(), "cozyclay-video-p101-")), cwd = process.cwd();
process.chdir(root);
let failures = 0;
const check = async (name, fn) => { try { await fn(); console.log(`  ok ${name}`); } catch (e) { failures += 1; console.log(`  FAIL ${name}\n    ${e.stack?.split("\n").slice(0, 3).join("\n    ")}`); } };

const SCRIPT = {
	schema: "dialogue.v1", videoType: "recit-vecu", title: "Les boucles",
	cast: [{ id: "mere", name: "Maya", voiceId: "v-maya" }, { id: "fille", name: "Lou", voiceId: "v-lou" }],
	lines: [
		{ id: "l1", speaker: "mere", kind: "narration", beat: "hook", text: "Ce jour-là, tout a changé." },
		{ id: "l2", speaker: "fille", kind: "dialogue", beat: "none", text: "Maman, regarde ça." },
		{ id: "l3", speaker: "mere", kind: "dialogue", beat: "reveal", text: "Ce sont mes boucles !" },
	],
};
const WORDS = [["Ce", 0.1, 0.3, "l1"], ["jour-là,", 0.3, 0.7, "l1"], ["tout", 0.8, 1, "l1"], ["a", 1, 1.1, "l1"], ["changé.", 1.1, 1.5, "l1"],
	["Maman,", 1.8, 2.1, "l2"], ["regarde", 2.1, 2.5, "l2"], ["ça.", 2.5, 2.8, "l2"],
	["Ce", 3.1, 3.2, "l3"], ["sont", 3.2, 3.4, "l3"], ["mes", 3.4, 3.6, "l3"], ["boucles", 3.6, 4.1, "l3"]];

try {
	const mp3 = join(root, "take.mp3");
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=4.5", "-c:a", "libmp3lame", mp3]);
	const bytes = readFileSync(mp3);
	const env = { COZYCLAY_VOICE_URL: "http://voice.test", ELEVENLABS_API_KEY: "test-key" };
	const service = (check) => {
		const s = { generations: 0 };
		s.fetchImpl = async (url) => {
			const u = String(url), json = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) });
			if (u.endsWith("/tts/check")) return json(check);
			if (u.endsWith("/tts/elevenlabs") || u.includes("api.elevenlabs.io")) { s.generations += 1; return json({ audioPath: "/media/new.mp3" }); }
			if (u.endsWith(".mp3")) return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
			throw new Error(`unexpected ${u}`);
		};
		return s;
	};
	const take = { audioPath: "/downloads/tts/d.mp3", voice: "dialogue", id: 7, words: WORDS.map(([w, s, e, line]) => ({ w, s, e, line })), script: SCRIPT };

	await check("episode.dialogue from the script, the script is its lines", async () => {
		createEpisode({ rootDir: root, slug: "d1", title: "T", script: ["autre texte"], dialogue: SCRIPT, videoId: "v1" });
		const { episode } = readEpisode("d1", { rootDir: root });
		assert.equal(episode.dialogue.cast.length, 2); assert.equal(episode.dialogue.lines[2].kind, "dialogue");
		assert.equal(episode.script.length, 3); assert.equal(dialogueOf({ schema: "x" }), null);
	});

	await check("the :8005 dialogue take is used as it is, every word says who speaks (M1)", async () => {
		const s = service(take);
		const out = await generateEpisodeVoice({ slug: "d1", rootDir: root, env, fetchImpl: s.fetchImpl });
		assert.equal(s.generations, 0, "no narrator take paid"); assert.equal(out.source, "dialogue");
		assert.equal(out.words[5].who, "Lou"); assert.equal(out.words[0].kind, "narration"); assert.equal(out.words.at(-1).line, "l3");
		assert.match(formatIndexedWords(out.words), /\nLou: \[5@/);
	});

	await check("no dialogue take on :8005: an error, never one voice", async () => {
		createEpisode({ rootDir: root, slug: "d2", title: "T", dialogue: SCRIPT, videoId: "v2" });
		const s = service({ audioPath: "/media/old.mp3", voice: "hugo" });
		await assert.rejects(generateEpisodeVoice({ slug: "d2", rootDir: root, env, fetchImpl: s.fetchImpl }), /no dialogue take/);
		assert.equal(s.generations, 0);
	});

	const dialogue = dialogueOf(SCRIPT);
	const words = tagDialogueWords(WORDS.map(([w, s, e], i) => ({ i, w, s, e })), dialogue);

	await check("subtitles never mix two characters and colour each one (M2)", async () => {
		const chunks = groupSubtitleChunks(words, { maxWords: 6, maxChars: 60 });
		for (const c of chunks) assert.equal(new Set(c.map((w) => `${w.speaker}/${w.kind}`)).size, 1, c.map((w) => w.w).join(" "));
		assert.equal(subtitleColourOf(words[0], dialogue), NARRATION_COLOUR, "narration white");
		assert.notEqual(subtitleColourOf(words[5], dialogue), subtitleColourOf(words[8], dialogue));
		assert.equal(subtitleColourOf(words[5], dialogue, { colors: false }), NARRATION_COLOUR);
		assert.equal(subtitleColourOf(words[5], null), NARRATION_COLOUR);
	});

	await check("mouths: a shown character says its own lines; a says by hand wins (M3)", async () => {
		const own = words.map((w) => w.i);
		const runs = autoSayRuns(own, words, ["Maya", "Lou"], [], new Set());
		assert.deepEqual(runs.map((r) => [r.name, r.words.length]), [["Lou", 3], ["Maya", 4]], "narration never moves a mouth");
		assert.deepEqual(autoSayRuns(own, words, ["Maya", "Lou"], ["Lou"], new Set()).map((r) => r.name), ["Maya"]);
		assert.deepEqual(autoSayRuns(own, words, ["Maya"], [], new Set()).map((r) => r.name), ["Maya"], "a character not shown keeps its mouth shut");
	});

	await check("plan hints: a line shown on nobody, a reveal without a new image", async () => {
		const timeline = { fps: 24, shots: [{ id: "s1", kind: "wide", subject: "Chat" }], segments: [{ shot: "s1", startFrame: 0, words: words.map((w) => w.i) }] };
		const advice = dialogueAdvice(timeline, words, dialogue);
		assert.ok(advice.some((a) => a.includes("l2")) && advice.some((a) => a.includes("reveal")), advice.join(" | "));
		assert.deepEqual(dialogueAdvice(timeline, words, null), []);
	});

	await check("dialogue chunks cut between lines", async () => {
		const lines = Array.from({ length: 30 }, (_, i) => ({ id: `l${i}`, text: "x".repeat(150) }));
		const chunks = dialogueChunks(lines);
		assert.ok(chunks.length > 1 && chunks.every((c) => c.reduce((n, l) => n + l.text.length, 0) <= 2000));
		assert.equal(chunks.flat().length, 30);
	});
} finally {
	process.chdir(cwd);
	rmSync(root, { recursive: true, force: true });
}
if (failures) { console.log(`p101: ${failures} failed`); process.exit(1); }
console.log("p101: ok");
