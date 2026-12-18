#!/usr/bin/env node
// Long-form videos (5-15 minutes): the length choice (episode.format/targetSec), a script in acts on the seven-beat
// formula, timeline.acts, the scaled pace audit, 150 shots over 12 sets planned fast, planning act by act (merge), the
// director's long messages and its resume, and a long narration sent to the voice service chunk by chunk (mocked).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, episodePaths, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { beatBudget, lengthProfile, normalizeLength, targetWords } from "../bin/video-studio/length.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { mergePlanFields } from "../bin/video-studio/plan-merge.mjs";
import { joinChunkWords, splitNarration } from "../bin/video-studio/voice-chunks.mjs";
import { nextDirectorStep, readDirector, startDirector, stopDirector } from "../bin/video-studio/director.mjs";
import { episodeFacts, setOrder } from "../bin/video-studio/director-gate.mjs";
import { actsContext, motionBlocksNote } from "../bin/video-studio/director-long.mjs";
import { setupMessage } from "../bin/video-studio/director-messages.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p8-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json");
process.env.COZYCLAY_VROID = "off";

const SIZES = ["WS", "MS", "CU", "MCU", "OTS"];
const VIEWS = ["front", "front34L", "low", "high", "sider"];
const ACT_STARTS = [0, 8, 20, 45, 70, 95, 120, 138]; // 8 acts over 150 shots
const ACT_SETS = [["s0"], ["s0", "s1"], ["s1", "s2", "s3"], ["s2", "s4", "s5"], ["s4", "s6", "s7"], ["s6", "s8", "s9"], ["s8", "s10", "s1"], ["s11", "s0"]];

/** 150 shots, one sentence each: the first 45 are 5 words (fast opening), the others 11 words: about 358 s of mock voice. */
function longEpisode(slug) {
	const sentences = Array.from({ length: 150 }, (_, i) => `${Array.from({ length: i < 45 ? 5 : 11 }, (_, k) => `mot${i}x${k}`).join(" ")}.`);
	createEpisode({ rootDir: tmpRoot, slug, title: "Et si tu pouvais tout rembobiner ?", lang: "fr", aspect: "16:9", script: sentences, targetSec: 360 });
	let word = 0;
	const starts = sentences.map((s) => { const at = word; word += s.split(" ").length; return at; });
	const actOf = (i) => ACT_STARTS.findLastIndex((from) => i >= from);
	const shots = sentences.map((_, i) => {
		const a = actOf(i), pool = ACT_SETS[a], local = i - ACT_STARTS[a];
		return { id: `a${a + 1}-${String(local + 1).padStart(2, "0")}`, set: pool[Math.floor(local / 3) % pool.length], size: SIZES[i % 5], view: VIEWS[(i * 2) % 5], subject: "Pip", action: "ouvre la porte du placard avec sa main gauche", faces: { Pip: "happy" } };
	});
	const edit = shots.map((shot, i) => ({ at: i === 0 ? "start" : `w:${starts[i]}`, shot: shot.id }));
	const acts = ACT_STARTS.map((from, a) => ({ id: `act${a + 1}`, title: `Acte ${a + 1}`, beat: ["cold-open", "premise", "fun", "fun", "cost", "notices", "choice", "cliffhanger"][a], fromShot: shots[from].id }));
	const sets = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i}`, { name: `Lieu ${i}`, environment: "une pièce avec huit meubles précis, des murs peints et une lampe de bureau chaude", cast: "Pip" }]));
	return { sentences, shots, edit, acts, sets };
}

try {
	// 1. Length: a short by default, long from a target over 2 minutes, the seven beats weighed in words.
	assert.deepEqual(normalizeLength({}), { format: "short", targetSec: null });
	assert.deepEqual(normalizeLength({ format: "long" }), { format: "long", targetSec: 360 });
	assert.deepEqual(normalizeLength({ targetSec: 480 }), { format: "long", targetSec: 480 });
	assert.equal(normalizeLength({ targetSec: 45 }).format, "short");
	assert.equal(lengthProfile({ targetSec: 900 }).actHint, 14);
	const budget = beatBudget(360);
	assert.equal(budget.length, 7);
	assert.ok(Math.abs(budget.reduce((sum, beat) => sum + beat.sec, 0) - 360) <= 20);
	assert.equal(targetWords(360), 1260, "3.5 words a second with no speed (the measured raw pace, length.mjs)");
	assert.equal(targetWords(360, 1.2), 1510, "a speed multiplies the budget");
	const shortEp = createEpisode({ rootDir: tmpRoot, slug: "court", script: ["Un."] }).episode;
	assert.equal(shortEp.format, "short");
	assert.equal(shortEp.targetSec, null);

	// 2. Prompts: the short request is unchanged, the long one asks for acts on the seven beats with word counts.
	const shortMsg = setupMessage({ slug: "x", idea: "gravité", aspect: "9:16", voice: "hugo" });
	assert.ok(shortMsg.includes("6 à 10 phrases courtes") && !shortMsg.includes("ACTE PAR ACTE") && !shortMsg.includes("targetSec"));
	const longMsg = setupMessage({ slug: "x", idea: "rembobiner", aspect: "16:9", voice: "hugo", ...normalizeLength({ targetSec: 360 }) });
	assert.ok(longMsg.includes("1260 mots") && longMsg.includes("3,5 mots par seconde"), "the script's word count");
	assert.ok(longMsg.includes("Cold open") && longMsg.includes("Cliffhanger") && longMsg.includes("C'est réel"), "the seven beats");
	assert.ok(longMsg.includes("targetSec: 360") && longMsg.includes("merge: true") && longMsg.includes("MÊME décor"), "length, act-by-act plan, sets reused across acts");

	// 3. A 6-minute episode: 150 shots, 12 sets, 8 acts, planned in well under a second or two.
	const long = longEpisode("long6");
	await generateEpisodeVoice({ slug: "long6", rootDir: tmpRoot, mock: true });
	const withPlan = readEpisode("long6", { rootDir: tmpRoot }).episode;
	// a camera move on every other shot and an effect on the hook: well made, so no visual warning either (visual-advice.mjs)
	const moving = long.shots.map((s, i) => (i % 2 ? { ...s, move: "push" } : s));
	Object.assign(withPlan, { sets: long.sets, shots: moving, edit: long.edit, acts: long.acts, fx: [{ at: long.shots[0].id, type: "impact" }] });
	writeEpisode("long6", withPlan, { rootDir: tmpRoot });
	const started = Date.now();
	const { timeline, paths } = planEpisode({ slug: "long6", rootDir: tmpRoot });
	assert.ok(Date.now() - started < 3000, `planning 150 shots took ${Date.now() - started} ms`);
	assert.equal(timeline.format, "long");
	assert.equal(timeline.targetSec, 360);
	assert.equal(timeline.segments.length, 150);
	assert.equal(timeline.acts.length, 8);
	assert.equal(timeline.acts.reduce((sum, act) => sum + act.segmentCount, 0), 150);
	assert.equal(timeline.acts[0].startFrame, 0);
	assert.equal(timeline.acts[7].endFrame, timeline.totalFrames);
	assert.ok(timeline.acts.every((act, i) => i === 0 || act.startFrame === timeline.acts[i - 1].endFrame), "acts tile the film");
	assert.equal(timeline.segments[0].act, "act1");
	assert.equal(timeline.segments[149].act, "act8");
	assert.equal(timeline.acts[2].fromShot, long.shots[20].id);
	assert.ok(timeline.durationSec > 330 && timeline.durationSec < 400, `~6 minutes (${timeline.durationSec} s)`);
	assert.ok(timeline.pace.openingCutsPerMin >= 27, `opening ${timeline.pace.openingCutsPerMin} cuts/min`);
	assert.ok(timeline.pace.medianShotSec > 2 && timeline.pace.medianShotSec <= 3.3);
	assert.deepEqual(timeline.pace.warnings, [], "a well-paced long episode has no warning");
	const revisited = Object.keys(timeline.sets).filter((id) => timeline.acts.filter((act) => act.sets.includes(id)).length > 1);
	assert.ok(revisited.length >= 4, "sets come back in later acts");
	assert.equal(setOrder(timeline).length, 12);
	const shotlist = readFileSync(paths.shotlistFile, "utf8");
	assert.ok(shotlist.includes("## Acts") && shotlist.includes("| act8 |") && shotlist.split("\n").length < 400, "a sane shotlist");

	// 3b. The audit scales: slowing one act and holding a shot for 14 s warns; a short keeps its own 4 s rule.
	const slow = readEpisode("long6", { rootDir: tmpRoot }).episode;
	slow.edit = slow.edit.filter((entry, i) => !(i >= 70 && i < 95) || i % 5 === 0);
	writeEpisode("long6", slow, { rootDir: tmpRoot });
	const slowed = planEpisode({ slug: "long6", rootDir: tmpRoot }).timeline.pace;
	assert.ok(slowed.warnings.some((w) => /^Act act5 .* is slow/.test(w)), slowed.warnings.join(" | "));
	assert.ok(slowed.warnings.some((w) => w.includes("(> 12s)")) || slowed.longShots.every((s) => s.durationSec <= 12), "only holds past 12 s warn in long form");
	const noActs = readEpisode("long6", { rootDir: tmpRoot }).episode;
	noActs.acts = [{ id: "a", title: "A", fromShot: "nope" }];
	writeEpisode("long6", noActs, { rootDir: tmpRoot });
	assert.throws(() => planEpisode({ slug: "long6", rootDir: tmpRoot }), /not a shot of the edit/);
	noActs.acts = [{ id: "a", title: "A", fromShot: long.shots[0].id }, { id: "b", title: "B", fromShot: long.shots[50].id }, { id: "c", title: "C", fromShot: long.shots[10].id }];
	writeEpisode("long6", noActs, { rootDir: tmpRoot });
	assert.throws(() => planEpisode({ slug: "long6", rootDir: tmpRoot }), /follow the edit's order/);

	// 4. Planning act by act with merge: sets by id, shots by id, edit appended once, acts by id.
	const base = { sets: { a: { name: "A" } }, shots: [{ id: "x1", size: "WS" }], edit: [{ at: "start", shot: "x1" }], fx: [], acts: [{ id: "act1", title: "Un", fromShot: "x1" }] };
	const merged = mergePlanFields(base, { sets: { b: { name: "B" } }, shots: [{ id: "x1", size: "CU" }, { id: "x2" }], edit: [{ at: "start", shot: "x1" }, { at: "w:5", shot: "x2" }], acts: [{ id: "act2", title: "Deux", fromShot: "x2" }] }, true);
	assert.deepEqual(Object.keys(merged.sets), ["a", "b"]);
	assert.equal(merged.shots.length, 2);
	assert.equal(merged.shots[0].size, "CU");
	assert.equal(merged.edit.length, 2, "a cue already planned is not doubled");
	assert.equal(merged.acts.length, 2);
	assert.deepEqual(mergePlanFields(base, { sets: { b: {} } }, false).sets, { b: {} });

	// 5. The director: a long input, long messages, the director's length written into the episode, resume.
	const director = startDirector({ rootDir: tmpRoot, idea: "Et si tu pouvais tout rembobiner ?", aspect: "16:9", targetSec: 360 });
	const slug = director.slug;
	assert.equal(director.input.format, "long");
	assert.equal(director.input.targetSec, 360);
	assert.equal(startDirector({ rootDir: tmpRoot, idea: "court" }).input.format, "short");
	const setup = nextDirectorStep({ slug, rootDir: tmpRoot });
	assert.ok(setup.step.message.includes("ACTE PAR ACTE") && setup.step.message.includes("targetSec: 360"));
	// the agent forgot targetSec in video_create_episode: the director sets it, and plans again
	const real = longEpisode(slug);
	const forgot = readEpisode(slug, { rootDir: tmpRoot }).episode;
	Object.assign(forgot, { format: "short", targetSec: null });
	writeEpisode(slug, forgot, { rootDir: tmpRoot });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const ep = readEpisode(slug, { rootDir: tmpRoot }).episode;
	Object.assign(ep, { format: "short", targetSec: null, sets: real.sets, shots: real.shots, edit: real.edit, acts: [] });
	writeEpisode(slug, ep, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	let step = nextDirectorStep({ slug, rootDir: tmpRoot });
	assert.equal(readEpisode(slug, { rootDir: tmpRoot }).episode.format, "long", "the director's choice of length is written to the episode");
	assert.ok(step.step.fix && step.step.message.includes("épisode long sans actes"), "a long episode with no acts is sent back");
	const withActs = readEpisode(slug, { rootDir: tmpRoot }).episode;
	withActs.acts = real.acts;
	writeEpisode(slug, withActs, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	step = nextDirectorStep({ slug, rootDir: tmpRoot });
	assert.equal(step.step.id, "build:s0", "work goes set by set in the order the acts first visit them");
	const state = readDirector({ slug, rootDir: tmpRoot });
	assert.equal(state.steps.filter((s) => s.kind === "build").length, 12);
	const hub = timeline.acts.flatMap((act) => act.sets).find((id, _, all) => all.filter((x) => x === id).length > 2);
	const hubStep = state.steps.find((s) => s.id === `build:${hub}`);
	assert.ok(hubStep, "a set shared by several acts has one build step");
	const hubMessage = (await import("../bin/video-studio/director.mjs")).stepMessage(state, hubStep, episodeFacts(slug, tmpRoot));
	assert.ok(hubMessage.includes("Ce décor sert dans") && hubMessage.includes("revisité"), "the set is told it comes back in later acts");
	const blocks = actsContext(episodeFacts(slug, tmpRoot).timeline, hub, [{ id: "a1-01", start: 0, end: 47 }, { id: "a2-01", start: 48, end: 95 }]).blocks;
	assert.ok(motionBlocksNote(blocks, Array.from({ length: 20 }, (_, i) => ({ id: `z${i}` }))).includes("un appel motion par acte"));
	assert.equal(motionBlocksNote(blocks, [{ id: "a" }]), "");
	// interrupted at this step: stop, then retry resumes the same step
	stopDirector({ slug, rootDir: tmpRoot });
	assert.equal(readDirector({ slug, rootDir: tmpRoot }).status, "stopped");
	const again = nextDirectorStep({ slug, rootDir: tmpRoot, retry: true });
	assert.equal(again.step.id, "build:s0");
	assert.ok(again.step.label.includes("reprise") && again.step.message.includes("Lieu 0"));
	assert.equal(readDirector({ slug, rootDir: tmpRoot }).status, "running");
	assert.equal(readDirector({ slug, rootDir: tmpRoot }).index, 1);

	// 6. Voice: a long narration goes to the service in chunks, joined with their word timings.
	assert.deepEqual(splitNarration(["aaa bbb", "ccc", "d".repeat(25)], 10).map((c) => c.join("|")), ["aaa bbb", "ccc", "d".repeat(10), "d".repeat(10), "d".repeat(5)]);
	const sentences = splitNarration(["Un. Deux. Trois."], 8).flat();
	assert.ok(sentences.every((line) => line.length <= 8) && sentences.join(" ") === "Un. Deux. Trois.", "a long line breaks at sentence ends");
	const parts = joinChunkWords([{ words: [{ i: 0, w: "a", s: 0, e: 1 }], offsetSec: 0 }, { words: [{ i: 0, w: "b", s: 0.5, e: 1 }], offsetSec: 10 }], 24);
	assert.deepEqual(parts.map((w) => [w.i, w.s, w.fs]), [[0, 0, 0], [1, 10.5, 252]]);

	const voiceSlug = "voix-longue";
	const lines = Array.from({ length: 60 }, (_, i) => `Phrase ${i} avec assez de mots pour remplir la ligne et peser sur le texte envoyé.`);
	createEpisode({ rootDir: tmpRoot, slug: voiceSlug, title: "Voix", lang: "fr", script: lines, videoId: "vid1", targetSec: 360 });
	const requests = [];
	let lastText = "";
	const wavBytes = (sec) => { const n = Math.round(sec * 44100), buf = Buffer.alloc(44 + n * 2); buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(44100, 24); buf.writeUInt32LE(88200, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40); return buf; };
	const mp3 = (sec) => { const out = join(tmpRoot, "mock.wav"); writeFileSync(out, wavBytes(sec)); const mp3File = join(tmpRoot, "mock.mp3"); execFileSync("ffmpeg", ["-y", "-v", "error", "-i", out, "-c:a", "libmp3lame", mp3File]); return readFileSync(mp3File); };
	const fetchImpl = async (url, init = {}) => {
		const json = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
		if (String(url).endsWith("/tts/check")) return json({ exists: false });
		if (String(url).endsWith("/tts/elevenlabs")) { lastText = JSON.parse(init.body).text; requests.push(lastText); return json({ audioPath: "/audio/take.mp3" }); }
		if (String(url).endsWith("/audio/take.mp3")) { const words = lastText.split(/\s+/).length; return { ok: true, status: 200, arrayBuffer: async () => { const b = mp3(words * 0.25); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } }; }
		if (String(url).includes("/tts/transcribe")) return json({ words: lastText.split(/\s+/).map((w, i) => ({ word: w, start: i * 0.25, end: i * 0.25 + 0.2 })) });
		throw new Error(`unexpected ${url}`);
	};
	const env = { COZYCLAY_VOICE_CHUNK_CHARS: "600" };
	const voice = await generateEpisodeVoice({ slug: voiceSlug, rootDir: tmpRoot, fetchImpl, env, force: true });
	assert.ok(voice.chunks >= 6 && requests.length === voice.chunks, `${requests.length} requests for ${voice.chunks} chunks`);
	assert.ok(requests.every((text) => text.length <= 600), "no request over the chunk size");
	const total = lines.join(" ").split(/\s+/).length;
	assert.equal(voice.wordCount, total, "every script word has a timing");
	assert.ok(voice.words.every((w, i) => w.i === i && (i === 0 || w.s >= voice.words[i - 1].s)), "word timings run forward across chunk joins");
	const lastWord = voice.words.at(-1);
	assert.ok(Math.abs(lastWord.e - voice.durationSec) < 1.5, `last word ends at ${lastWord.e}, audio at ${voice.durationSec}`);
	assert.ok(existsSync(episodePaths(voiceSlug, { rootDir: tmpRoot }).voiceWav));
	const sentTexts = requests.length;
	rmSync(episodePaths(voiceSlug, { rootDir: tmpRoot }).voiceMetaFile);
	const resumed = await generateEpisodeVoice({ slug: voiceSlug, rootDir: tmpRoot, fetchImpl, env });
	assert.equal(requests.length, sentTexts, "an interrupted run pays only for the chunks not made yet");
	assert.equal(resumed.reused, true);
	assert.equal(resumed.wordCount, total);
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
console.log("verify-video-studio-p8: ok");
