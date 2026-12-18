#!/usr/bin/env node
// Lot V3b (18/12): three advice checks, never a refusal. Two-shot and Reaction in video_plan's pace.warnings
// (group-advice.mjs, via visual-advice.mjs); Gestures with no sound in video_sfx's and video_mixcheck's answers
// (sound-advice.mjs); the replacement table in the manual. Each: one case that warns, one that does not.
import assert from "node:assert/strict";
import { visualAdvice } from "../bin/video-studio/visual-advice.mjs";
import { gestureSoundAdvice } from "../bin/video-studio/sound-advice.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";
import { FX_TYPES } from "../bin/video-studio/fx-spec.mjs";

function tl(shots, { dur = [], fx = [{ type: "impact" }], words = {}, ...more } = {}) {
	let t = 0;
	const segments = shots.map((s, i) => {
		const d = dur[i] ?? 2, f = Math.round(d * 24);
		const seg = { index: i, id: `seg${String(i + 1).padStart(2, "0")}`, shot: s.id, set: s.set ?? "garage", size: s.size ?? "MS", view: s.view ?? "front", move: s.move ?? "push", kind: null, startSec: t, durationSec: d, startFrame: Math.round(t * 24), endFrame: Math.round(t * 24) + f, words: words[s.id] ?? [] };
		t += d; return seg;
	});
	return { fps: 24, shots: shots.map(({ move, ...s }) => s), segments, durationSec: t, fx, transitions: [], grades: [], particles: [], pace: { warnings: [] }, ...more };
}
const kind = (out, k) => out.filter((w) => w.startsWith(`${k}:`));
const shot = (id, subject, more = {}) => ({ id, subject, size: "MS", action: "regarde", faces: { [subject]: "happy" }, ...more });
const cu = (id, subject, more = {}) => shot(id, subject, { size: "CU", ...more });

// 1. Two-shot.
{
	const apart = [shot("S1", "Papa"), cu("S2", "Lea"), shot("S3", "Papa", { size: "CU" }), cu("S4", "Lea")];
	const [w] = kind(visualAdvice(tl(apart)), "Two-shot");
	assert.match(w ?? "", /"garage": Papa \+ Lea/);
	assert.match(w, /over-the-shoulder/);
	const together = [...apart, shot("S5", "Lea", { present: ["Papa", "Lea"], size: "WS" })];
	assert.equal(kind(visualAdvice(tl(together)), "Two-shot").length, 0, "a wide with both present");
	const ots = [...apart, cu("S5", "Lea", { present: ["Papa", "Lea"], view: "over_shoulder" })];
	assert.equal(kind(visualAdvice(tl(ots)), "Two-shot").length, 0, "an over-the-shoulder close shot");
	const tight = [...apart, cu("S5", "Lea", { present: ["Papa", "Lea"] })];
	assert.equal(kind(visualAdvice(tl(tight)), "Two-shot").length, 1, "a plain CU shows one face");
	assert.equal(kind(visualAdvice(tl([shot("S1", "Papa", { set: "garage" }), cu("S2", "Lea", { set: "salon" })])), "Two-shot").length, 0, "two sets, one character each");
	// a speaker heard in the words counts as present in the set
	const words = [{ w: "Papa", kind: "dialogue", who: "Papa" }];
	assert.equal(kind(visualAdvice(tl([shot("S1", "Lea", { size: "WS" }), cu("S2", "Lea")], { words: { S2: [0] } }), { words }), "Two-shot").length, 1);
}

// 2. Reaction.
{
	const words = "Soudain la classe entière éclate de rire devant lui".split(" ").map((w) => ({ w }));
	const idx = { S2: words.map((_, i) => i) };
	const lone = [shot("S1", "Malik"), shot("S2", "Malik"), shot("S3", "Malik")];
	const [r] = kind(visualAdvice(tl(lone, { words: idx }), { words }), "Reaction");
	assert.match(r ?? "", /seg02 \(S2\)/);
	assert.match(r, /shows only Malik/);
	assert.match(r, /Keywords only/);
	const cutaway = [shot("S1", "Malik"), shot("S2", "Malik"), { id: "B1", kind: "broll", focus: "classe" }];
	assert.equal(kind(visualAdvice(tl(cutaway, { words: idx }), { words }), "Reaction").length, 0, "a B-roll next to it");
	const other = [shot("S1", "Malik"), shot("S2", "Malik"), shot("S3", "Eleve")];
	assert.equal(kind(visualAdvice(tl(other, { words: idx }), { words }), "Reaction").length, 0, "another subject next to it");
	const group = [shot("S1", "Malik"), shot("S2", "Malik", { present: ["Malik", "Eleve"], size: "WS" }), shot("S3", "Malik")];
	assert.equal(kind(visualAdvice(tl(group, { words: idx }), { words }), "Reaction").length, 0, "the shot shows the crowd");
	const calm = "Il ouvre la porte et marche".split(" ").map((w) => ({ w }));
	assert.equal(kind(visualAdvice(tl(lone, { words: { S2: calm.map((_, i) => i) } }), { words: calm }), "Reaction").length, 0, "no reaction told");
	const en = "The whole class laughs at him".split(" ").map((w) => ({ w }));
	assert.equal(kind(visualAdvice(tl(lone, { words: { S2: en.map((_, i) => i) } }), { words: en }), "Reaction").length, 1, "English");
}

// 3. Gestures with no sound.
{
	const timeline = tl([shot("S1", "Lea", { action: "elle déchire la lettre" }), shot("S2", "Lea", { action: "regarde le mur" }), shot("S3", "Lea", { action: "slams the door" })]);
	const [g] = gestureSoundAdvice({ timeline, sound: {} });
	assert.match(g ?? "", /S1 \(dechir\w*\), S3 \(slam\w*\)/);
	assert.ok(!/S2/.test(g), "a look makes no noise");
	assert.match(g, /sound\.clips/);
	const heard = gestureSoundAdvice({ timeline, sound: { events: [{ at: "s:0.5", clip: "tear", gain: 0.2 }, { at: "s:4.5", clip: "slam", gain: 0.2 }] } });
	assert.deepEqual(heard, [], "an event in each window");
	assert.equal(gestureSoundAdvice({ timeline, sound: { events: [{ at: "s:0.5", clip: "tear" }] } }).length, 1, "S3 still bare");
	assert.equal(gestureSoundAdvice({ timeline, sound: { ambiences: { garage: { clip: "amb" } }, music: { clip: "m" } } }).length, 1, "a bed is no event");
	assert.deepEqual(gestureSoundAdvice({ timeline: tl([{ id: "B1", kind: "broll", focus: "porte", action: "slam" }]), sound: {} }), [], "a B-roll plays no gesture");
}

// 4. Worst case of the visual warnings stays at nine lines (eight + the vehicle line of p121), one per kind.
{
	const shots = [1, 2, 3, 4, 5, 6, 7].map((i) => shot(`S${i}`, i % 2 ? "Malik" : "Lea", { set: "salon", move: "static", says: { Malik: "Oh" }, faces: {} }));
	const out = visualAdvice(tl(shots, { fx: [], dur: [2, 3.8, 2, 2, 2, 2, 2] }), { seats: new Set(["salon"]) });
	assert.ok(out.length <= 9, out.join("\n"));
	assert.equal(new Set(out.map((w) => w.split(":")[0])).size, out.length, "one line per kind");
}

// 5. The manual's replacement table names real fx and the calques the other lot adds.
{
	const text = JSON.stringify(videoManual({ surface: "mcp", step: "plan" }));
	assert.match(text, /Replacements/);
	for (const name of ["impact", "shake"]) assert.ok(Object.hasOwn(FX_TYPES, name), `${name} is a real fx`);
	for (const name of ["viewfinder", "live", "cctv", "phone_frame"]) assert.ok(text.includes(name));
}

console.log("video-studio p116: group, reaction and gesture sound advice OK");
