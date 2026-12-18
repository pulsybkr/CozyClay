#!/usr/bin/env node
// Video Studio soundtrack: one continuous ambience bed per run of a set (crossfade only at a set change), crossfaded
// loop seams, a look-ahead limiter instead of hard clipping, ducking under the voice, and the finish step's sound brief
// (music asked, sound count from the video's length, the gain ranges). Synthetic sines in a temp dir, real ffmpeg + numpy.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { buildEpisodeSfx } from "../bin/video-studio/sfx.mjs";
import { mixEpisodeStems } from "../bin/video-studio/sfx-mix.mjs";
import { finishMessage } from "../bin/video-studio/director-messages.mjs";

const SR = 44_100;
const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p15-"));
const lib = join(tmpRoot, "lib");
mkdirSync(lib, { recursive: true });

function writeWav(path, samples) {
	const data = Buffer.alloc(samples.length * 2);
	samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
	const head = Buffer.alloc(44);
	head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8);
	head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(SR, 24);
	head.writeUInt32LE(SR * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
	head.write("data", 36); head.writeUInt32LE(data.length, 40);
	writeFileSync(path, Buffer.concat([head, data]));
	return path;
}

function readWav(path) {
	const buf = readFileSync(path);
	let at = 12;
	while (buf.toString("ascii", at, at + 4) !== "data") at += 8 + buf.readUInt32LE(at + 4);
	const n = buf.readUInt32LE(at + 4) / 2, out = new Float32Array(n);
	for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(at + 8 + i * 2) / 32767;
	return out;
}

const sine = (freq, sec, amp = 0.5, from = 0, to = sec) => Array.from({ length: Math.round(sec * SR) }, (_, i) => (i >= from * SR && i < to * SR ? amp * Math.sin(2 * Math.PI * freq * i / SR) : 0));

// Amplitude of one frequency in [t0, t0 + win) (windows hold whole cycles of every test tone).
function amp(x, freq, t0, win = 0.05) {
	const i0 = Math.round(t0 * SR), n = Math.round(win * SR);
	let re = 0, im = 0;
	for (let i = i0; i < i0 + n; i++) { re += x[i] * Math.cos(2 * Math.PI * freq * i / SR); im += x[i] * Math.sin(2 * Math.PI * freq * i / SR); }
	return 2 * Math.hypot(re, im) / n;
}

const maxStep = (x, t0, t1) => { let m = 0; for (let i = Math.round(t0 * SR); i < Math.round(t1 * SR); i++) m = Math.max(m, Math.abs(x[i + 1] - x[i])); return m; };
const dB = (a, b) => 20 * Math.log10(a / b);

try {
	// 1. Three consecutive shots in one set, then a fourth in another: one bed through the first two cuts, a crossfade at the third.
	const env = { ...process.env, COZYCLAY_SFX_CACHE: join(tmpRoot, "cache"), COZYCLAY_SFX_DIR: lib };
	writeWav(join(lib, "amb_salon.wav"), sine(300, 20));
	writeWav(join(lib, "amb_cuisine.wav"), sine(500, 20));
	writeWav(join(lib, "tick.wav"), sine(700, 0.3));
	createEpisode({ rootDir: tmpRoot, slug: "p15", title: "Nappe", lang: "fr", aspect: "9:16", script: [
		"Le matin commence tranquillement dans le grand salon.",
		"Marc ouvre la fenêtre et regarde dehors longtemps.",
		"Puis il prend sa tasse sur la table basse.",
		"Ensuite il passe dans la cuisine pour le café.",
	] });
	await generateEpisodeVoice({ slug: "p15", rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode("p15", { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" }, cuisine: { name: "Cuisine" } };
	episode.shots = [
		{ id: "S1", set: "salon", size: "WS", view: "front" }, { id: "S2", set: "salon", size: "CU", view: "low" },
		{ id: "S3", set: "salon", size: "MS", view: "side" }, { id: "S4", set: "cuisine", size: "WS", view: "front" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "Marc", shot: "S2" }, { at: "Puis", shot: "S3" }, { at: "Ensuite", shot: "S4" }];
	episode.sound = { events: [{ at: "s:0.3", clip: "tick" }], ambiences: { salon: { clip: "amb_salon", gain: 0.1 }, cuisine: { clip: "amb_cuisine", gain: 0.1 } } };
	writeEpisode("p15", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p15", rootDir: tmpRoot });
	const built = await buildEpisodeSfx({ slug: "p15", rootDir: tmpRoot, env });
	assert.equal(built.ambienceSegments, 2, "three salon shots in a row make one bed, the kitchen another");
	const segs = JSON.parse(readFileSync(paths.timelineFile, "utf8")).segments;
	assert.equal(segs.length, 4);
	const cut = (k) => segs[k].startFrame / 24;
	const bed = readWav(paths.sfxWav), full = 0.1;
	for (let t = 0.7; t < cut(3) - 0.4; t += 0.05) { // after the fade-in and the test sound at 0.3 s
		const a = amp(bed, 300, t);
		assert.ok(Math.abs(a / full - 1) < 0.03, `salon bed steady through its cuts: ${a.toFixed(4)} at ${t.toFixed(2)} s (cuts ${cut(1).toFixed(2)}, ${cut(2).toFixed(2)})`);
	}
	for (const k of [1, 2]) assert.ok(maxStep(bed, cut(k) - 0.05, cut(k) + 0.05) < 1.5 * 2 * Math.PI * 300 / SR * full, `no jump at internal cut ${k}`);
	const c = cut(3);
	assert.ok(amp(bed, 300, c - 0.35, 0.1) > 0.95 * full && amp(bed, 500, c + 0.25, 0.1) > 0.95 * full, "full level on both sides of the set change");
	// Equal-power 0.4 s crossfade centred on the cut: ~0.87 / ~0.5 of full level 0.1 s before and after (a hard cut: 1 / 0).
	const fade = [amp(bed, 300, c - 0.125), amp(bed, 300, c + 0.075), amp(bed, 500, c - 0.125), amp(bed, 500, c + 0.075)].map((a) => a / full);
	const inRange = (v, lo, hi) => v > lo && v < hi;
	assert.ok(inRange(fade[0], 0.75, 0.97) && inRange(fade[1], 0.3, 0.7) && inRange(fade[2], 0.3, 0.7) && inRange(fade[3], 0.75, 0.97), `crossfade centred on the set change: ${fade.map((v) => v.toFixed(2)).join(" ")}`);
	assert.ok(amp(bed, 300, c + 0.25, 0.1) < 0.05 * full && amp(bed, 500, c - 0.35, 0.1) < 0.05 * full, "the salon bed is gone after the fade, the kitchen bed absent before");
	const tick = amp(bed, 700, 0.35, 0.1);
	assert.ok(tick > 0.1 && tick < 0.25, `a sound with no gain plays at the hand-made level (0.1-0.25), got ${tick.toFixed(3)}`);
	// The episode's own voice reaches the mixer: with speech from 1 to 2 s, the bed ducks there.
	writeWav(paths.voiceWav, sine(220, segs[3].endFrame / 24, 0.3, 1, 2));
	const voiced = await buildEpisodeSfx({ slug: "p15", rootDir: tmpRoot, env });
	assert.ok(voiced.duckedSec > 0.9 && voiced.duckedSec < 1.5, `episode voice ducks the beds: ${voiced.duckedSec} s`);
	assert.ok(dB(amp(readWav(paths.sfxWav), 300, 1.45), full) < -4.5, "the salon bed is lower under the episode's voice");

	// 2. An ambience clip shorter than its span: the loop seams are crossfaded, no step in the waveform.
	const fps = 24, base = { sr: SR, fps, events: [], music: null, voice: null };
	const shortClip = writeWav(join(tmpRoot, "short.wav"), sine(300, 0.737));
	const loopOut = join(tmpRoot, "loop.wav");
	mixEpisodeStems({ ...base, durationSec: 3.5, clipFiles: { amb: { path: shortClip } }, ambiences: [{ set: "a", clip: "amb", gain: 0.5, startFrame: 0, endFrame: 72 }], sfxOut: loopOut, musicOut: join(tmpRoot, "m.wav") });
	const loop = readWav(loopOut), slope = 2 * Math.PI * 300 / SR * 0.5;
	assert.ok(amp(loop, 300, 1.5) > 0.1, "the loop keeps playing past the clip's end");
	const step = maxStep(loop, 0.5, 2.6);
	assert.ok(step < 1.5 * slope, `loop seams have no jump: largest sample step ${step.toFixed(4)} vs a sine's ${slope.toFixed(4)}`);

	// 3. Two loud hits at once: limited below full scale, no clipped plateau.
	const hit = writeWav(join(tmpRoot, "hit.wav"), sine(200, 0.5, 0.9));
	const hitOut = join(tmpRoot, "hits.wav");
	const limRes = mixEpisodeStems({ ...base, durationSec: 1.5, clipFiles: { hit: { path: hit } }, ambiences: [],
		events: [{ clip: "hit", gain: 1, align: "onset", frame: 12 }, { clip: "hit", gain: 1, align: "onset", frame: 12 }], sfxOut: hitOut, musicOut: join(tmpRoot, "m.wav") });
	const hits = readWav(hitOut);
	let peak = 0, run = 1, longest = 1, atFull = 0;
	for (let i = 0; i < hits.length; i++) {
		peak = Math.max(peak, Math.abs(hits[i]));
		if (Math.abs(hits[i]) >= 0.9999) atFull += 1;
		run = i && hits[i] === hits[i - 1] && Math.abs(hits[i]) > 0.5 ? run + 1 : 1;
		longest = Math.max(longest, run);
	}
	assert.ok(peak <= 1 && peak > 0.8, `limited peak ${peak.toFixed(4)} (reported ${limRes.sfxPeak}, gain reduction ${limRes.sfxLimitDb} dB)`);
	assert.equal(atFull, 0, "no sample at full scale");
	assert.ok(longest <= 3, `no clipped plateau (longest flat run ${longest})`);

	// 4. Ducking: ambience and music drop while the voice speaks, then come back.
	const voicePath = writeWav(join(tmpRoot, "voice.wav"), sine(220, 5, 0.3, 1.5, 2.5));
	const bedClip = writeWav(join(tmpRoot, "bed.wav"), sine(300, 6)), musClip = writeWav(join(tmpRoot, "mus.wav"), sine(450, 6));
	const duckSfx = join(tmpRoot, "duck-sfx.wav"), duckMus = join(tmpRoot, "duck-mus.wav");
	const duckRes = mixEpisodeStems({ ...base, durationSec: 5, clipFiles: { bed: { path: bedClip }, mus: { path: musClip } },
		ambiences: [{ set: "a", clip: "bed", gain: 0.1, startFrame: 0, endFrame: 108 }], music: { clip: "mus", gain: 0.06, startFrame: 0, endFrame: 120 },
		voice: { path: voicePath, vol: 1 }, sfxOut: duckSfx, musicOut: duckMus });
	assert.ok(duckRes.duckedSec > 0.9 && duckRes.duckedSec < 1.5, `ducked about as long as the voice speaks: ${duckRes.duckedSec} s`);
	for (const [x, f] of [[readWav(duckSfx), 300], [readWav(duckMus), 450]]) {
		const before = amp(x, f, 0.8, 0.1), during = amp(x, f, 2.0, 0.1), after = amp(x, f, 3.6, 0.1);
		assert.ok(dB(during, before) < -4.5 && dB(during, before) > -8, `${f} Hz drops under the voice: ${dB(during, before).toFixed(2)} dB`);
		assert.ok(Math.abs(dB(after, before)) < 0.5, `${f} Hz comes back after the voice: ${dB(after, before).toFixed(2)} dB`);
	}

	// 4b. A default-gain hit (0.18) under the voice drops by 6 dB, so it clears the voice by video_mixcheck's 3 dB margin.
	const hitClip = writeWav(join(tmpRoot, "duck-hit.wav"), sine(500, 6, 0.9));
	const hitSfx = join(tmpRoot, "duck-hit-sfx.wav");
	mixEpisodeStems({ ...base, durationSec: 5, clipFiles: { hit: { path: hitClip } }, ambiences: [],
		events: [{ clip: "hit", gain: 0.18, align: "onset", frame: 0, untilFrame: 120 }], voice: { path: voicePath, vol: 1 }, sfxOut: hitSfx, musicOut: join(tmpRoot, "m.wav") });
	const hitMix = readWav(hitSfx), hitBefore = amp(hitMix, 500, 0.8, 0.1), hitDuring = amp(hitMix, 500, 2.0, 0.1);
	assert.ok(dB(hitDuring, hitBefore) < -5.5 && dB(hitDuring, hitBefore) > -7, `a hit drops 6 dB under the voice: ${dB(hitDuring, hitBefore).toFixed(2)} dB`);

	// 5. The finish step asks for music, a sound count that follows the length, and the hand-made gain ranges.
	for (const [sec, lo, hi] of [[60, 15, 20], [240, 60, 80]]) {
		const text = finishMessage({ slug: "x", durationSec: sec });
		assert.match(text, /music: \{ clip, gain/);
		assert.match(text, /Musique : une piste .*gain 0,05 à 0,08/);
		assert.ok(text.includes(`${lo} à ${hi} bruits`), `${sec} s asks for ${lo} to ${hi} sounds`);
		assert.match(text, /gain 0,1 à 0,25/);
		assert.match(text, /Ambiance : .*gain 0,03 à 0,1\b/);
		assert.match(text, /video_mixcheck .* doit répondre ok avant le master/);
		assert.ok(!/0,7 à 1|4 à 8 bruits|jamais moins de 0,5/.test(text), "the old loud brief is gone");
		assert.ok(text.indexOf("video_mixcheck") < text.indexOf("video_master"));
	}
	assert.match(finishMessage({ slug: "x" }), /15 à 20 bruits par minute/);

	console.log("PASS verify-video-studio-p15 (continuous set beds, crossfaded loops, limiter, ducking under the voice, finish sound brief)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
