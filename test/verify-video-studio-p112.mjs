#!/usr/bin/env node
// Lot V1 (18/12): visual warnings in video_plan's pace.warnings (visual-advice.mjs), never a refusal, one line per kind:
// a spoken line with no face (or only neutral), no close shot on a line / in the whole video, everyone standing in a set
// with a seat (none low, or a long run), a mostly static camera, no effect at all, a long shot with a line in a short video.
// Each kind: one case that warns, one that does not. Then planEpisode carries them in pace.warnings.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lowPosture, isMovingCamera, seatSets, visualAdvice, STANDING_RUN } from "../bin/video-studio/visual-advice.mjs";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";

// A timeline: shots [{ id, ...fields }], segments built in order, each `dur` seconds (default 2), with a camera move
// and an effect by default so a case only trips what it means to.
function tl(shots, { dur = [], durationSec, fx = [{ type: "impact" }], words = {}, ...more } = {}) {
	let t = 0;
	const segments = shots.map((s, i) => {
		const d = dur[i] ?? 2, seg = { index: i, id: `seg${String(i + 1).padStart(2, "0")}`, shot: s.id, set: s.set ?? "main", size: s.size ?? "MS", move: s.move ?? "push", kind: s.kind ?? null, startSec: t, durationSec: d, words: words[s.id] ?? [] };
		t += d; return seg;
	});
	return { shots: shots.map(({ move, ...s }) => s), segments, durationSec: durationSec ?? t, fx, transitions: [], grades: [], particles: [], pace: { warnings: [] }, ...more };
}
const kind = (out, k) => out.filter((w) => w.startsWith(`${k}:`));
const wide = (id, more = {}) => ({ id, subject: "Lea", size: "MS", action: "regarde", faces: { Lea: "happy" }, ...more });
const CU = (id, more = {}) => wide(id, { size: "CU", ...more });

// 1. Faces on a spoken line.
{
	const bare = visualAdvice(tl([CU("S1", { says: { Lea: "Non !" }, faces: {} }), CU("S2", { says: { Lea: "Si." }, faces: { Lea: "neutral" } }), CU("S3")]));
	const [f] = kind(bare, "Faces");
	assert.ok(f, bare.join("\n"));
	assert.match(f, /S1 \(Lea\), S2 \(Lea\)/);
	assert.match(f, /neutral > shocked/);
	assert.equal(kind(visualAdvice(tl([CU("S1", { says: { Lea: "Non !" }, faces: { Lea: "neutral > shocked" } })])), "Faces").length, 0);
	// a dialogue episode: the shown speaker's words count as a line (no says written)
	const words = [{ w: "Non", kind: "dialogue", who: "Lea" }];
	assert.equal(kind(visualAdvice(tl([CU("S1", { faces: {} })], { words: { S1: [0] } }), { words }), "Faces").length, 1);
	assert.equal(kind(visualAdvice(tl([CU("S1")], { words: { S1: [0] } }), { words }), "Faces").length, 0);
	// a listener shot (the speaker not shown) is not asked a face for the speaker
	assert.equal(kind(visualAdvice(tl([CU("S1", { subject: "Tom", faces: {} })], { words: { S1: [0] } }), { words }), "Faces").length, 0);
}

// 2. Close shots.
{
	const none = kind(visualAdvice(tl([wide("S1"), wide("S2", { size: "WS" })])), "Close-ups");
	assert.match(none[0] ?? "", /no CU or MCU of a face in the whole video/);
	const lines = kind(visualAdvice(tl([wide("S1", { says: { Lea: "Non" } }), CU("S2", { subject: "Tom", faces: { Tom: "sad" } })])), "Close-ups");
	assert.match(lines[0] ?? "", /no spoken line is framed CU or MCU \(seg01 \(S1\)\)/);
	assert.equal(kind(visualAdvice(tl([wide("S1"), CU("S2", { says: { Lea: "Non" } })])), "Close-ups").length, 0);
	// a B-roll close-up is no face
	assert.equal(kind(visualAdvice(tl([wide("S1"), { id: "B1", kind: "insert", size: "CU", focus: "tasse" }])), "Close-ups").length, 1);
}

// 3. Posture in a set with a seat.
{
	assert.ok(lowPosture({ action: "Léa s'assoit sur le canapé" }) && lowPosture({ action: "penchée sur le bureau" }) && lowPosture({ action: "kneels by the bed" }));
	assert.ok(!lowPosture({ action: "debout près du lit" }) && !lowPosture({ action: "marche vers la porte" }));
	assert.ok(lowPosture({ action: "parle" }, { lea: [[0, "idle"], [4, "sit", { on: "canape" }]] }), "the motion spec's sit counts");
	assert.ok(lowPosture({ action: "rit" }, { lea: [[0, "pose", { bow: 28 }]] }), "a deep bow leans");
	const seats = new Set(["salon"]);
	const standing = [CU("S1", { set: "salon" }), wide("S2", { set: "salon" })];
	const [p] = kind(visualAdvice(tl(standing), { seats }), "Posture");
	assert.match(p ?? "", /set "salon" has a seat and every shot there stands \(seg01 \(S1\), seg02 \(S2\)\)/);
	assert.match(p, /assis sur le canapé/);
	assert.equal(kind(visualAdvice(tl(standing), { seats: new Set() }), "Posture").length, 0, "no seat, no warning");
	assert.equal(kind(visualAdvice(tl([...standing, wide("S3", { set: "salon", action: "assise sur le canapé" })]), { seats }), "Posture").length, 0);
	const run = Array.from({ length: STANDING_RUN + 1 }, (_, i) => wide(`R${i}`, { set: "salon" }));
	const long = [wide("A", { set: "salon", action: "assis" }), ...run];
	assert.match(kind(visualAdvice(tl(long), { seats }), "Posture")[0] ?? "", new RegExp(`${STANDING_RUN + 1} scene shots in a row`));
	assert.equal(kind(visualAdvice(tl(long.slice(0, -1)), { seats }), "Posture").length, 0, `${STANDING_RUN} in a row is fine`);
	// seats from the set's description or its built objects
	const dir = mkdtempSync(join(tmpdir(), "cozyclay-p112-seat-"));
	try {
		const projectFile = join(dir, "p.cclayproject");
		writeFileSync(projectFile, JSON.stringify({ scenes: { scenes: [{ id: "set-rue", objects: [{ id: "o1", name: "banc en bois" }] }, { id: "set-hall", objects: [{ id: "o2", name: "porte" }] }] } }));
		assert.deepEqual([...seatSets({ salon: { environment: "un canapé, une table basse" }, rue: { environment: "pavés" }, hall: { environment: "carrelage" } }, projectFile)].sort(), ["rue", "salon"]);
	} finally { rmSync(dir, { recursive: true, force: true }); }
}

// 4. A mostly static camera.
{
	assert.ok(isMovingCamera("push") && isMovingCamera("handheld") && isMovingCamera("orbit_l") && isMovingCamera("crash_zoom") && isMovingCamera("whip"));
	assert.ok(!isMovingCamera("static") && !isMovingCamera(null));
	const still = [1, 2, 3, 4].map((i) => CU(`S${i}`, { move: "static" }));
	const [c] = kind(visualAdvice(tl(still, { dur: [2, 3, 1, 2.5] })), "Camera");
	assert.match(c ?? "", /4 of 4 scene shots \(100%\) have no camera move/);
	assert.match(c, /move "push" on S1, move "handheld" on S2, move "orbit_r" on S4/, "the three longest, in edit order");
	still[0].move = "push"; still[1].move = "orbit_r";
	assert.equal(kind(visualAdvice(tl(still)), "Camera").length, 0, "50 % static is fine");
}

// 5. No effect at all.
{
	const shots = [CU("S1"), wide("S2"), CU("S3", { direction: { beat: "reveal" } }), wide("S4")];
	const [e] = kind(visualAdvice(tl(shots, { fx: [] })), "Effects");
	assert.match(e ?? "", /the hook \(S1\) or the last reveal \(S3\)/);
	assert.match(kind(visualAdvice(tl([CU("S1"), wide("S2")], { fx: [] })), "Effects")[0] ?? "", /the final beat \(S2\)/);
	for (const has of [{ fx: [{ type: "shake" }] }, { fx: [], grades: [{ look: "cold" }] }, { fx: [], transitions: [{ kind: "whip" }] }, { fx: [], particles: [{ preset: "smoke" }] }]) {
		assert.equal(kind(visualAdvice(tl(shots, has)), "Effects").length, 0, JSON.stringify(has));
	}
	const looked = tl(shots, { fx: [] }); looked.segments[1].look = "vhs";
	assert.equal(kind(visualAdvice(looked), "Effects").length, 0, "a segment look is a grade");
}

// 6. A long shot with a line in a short video.
{
	const shots = [CU("S1"), wide("S2"), CU("S3")];
	const [s] = kind(visualAdvice(tl(shots, { dur: [2, 3.8, 2] })), "Short video");
	assert.match(s ?? "", /seg02 \(S2\) 3\.8s/);
	assert.match(s, /wide then tight/);
	assert.equal(kind(visualAdvice(tl(shots, { dur: [2, 3.8, 2], durationSec: 150 })), "Short video").length, 0, "2 minutes or more");
	assert.equal(kind(visualAdvice(tl(shots, { dur: [2, 3.2, 2] })), "Short video").length, 0);
	const told = tl(shots, { dur: [2, 4.5, 2] }); told.pace.warnings.push("Long shot seg02 (S2) is 4.50s (> 4.0s).");
	assert.equal(kind(visualAdvice(told), "Short video").length, 0, "auditPace already says it");
	assert.equal(kind(visualAdvice(tl([CU("S1"), wide("S2", { action: "" }), CU("S3")], { dur: [2, 3.8, 2] })), "Short video").length, 0, "nothing said or done");
}

// Worst case: one line per kind, never more than six.
{
	const shots = [1, 2, 3, 4, 5, 6, 7].map((i) => wide(`S${i}`, { set: "salon", move: "static", says: { Lea: "Oh" }, faces: {} }));
	const out = visualAdvice(tl(shots, { fx: [], dur: [2, 3.8, 2, 2, 2, 2, 2] }), { seats: new Set(["salon"]) });
	assert.deepEqual(out.map((w) => w.split(":")[0]), ["Faces", "Close-ups", "Posture", "Camera", "Effects", "Short video"]);
	assert.ok(out.length <= 6);
}

// planEpisode carries them in pace.warnings.
const root = mkdtempSync(join(tmpdir(), "cozyclay-p112-"));
try {
	createEpisode({ slug: "p112", title: "V1", script: ["Elle ouvre la lettre."], rootDir: root });
	const { episode } = readEpisode("p112", { rootDir: root });
	episode.sets = { salon: { name: "Salon", environment: "intérieur, salon avec un canapé" } };
	episode.shots = [1, 2, 3].map((i) => ({ id: `S${i}`, set: "salon", subject: "Lea", size: "MS", view: i === 2 ? "front34l" : "front", move: "static", action: "lit la lettre debout", faces: { Lea: "happy" } }));
	episode.edit = [{ at: "start", shot: "S1" }, { at: "s:2", shot: "S2" }, { at: "s:4", shot: "S3" }];
	writeEpisode("p112", episode, { rootDir: root });
	mkdirSync(join(root, "episodes", "p112", "motions"), { recursive: true });
	const warnings = planEpisode({ slug: "p112", rootDir: root }).timeline.pace.warnings;
	for (const k of ["Close-ups", "Posture", "Camera", "Effects"]) assert.equal(kind(warnings, k).length, 1, `${k}: ${warnings.join(" | ")}`);
	// once S2 is animated sitting, the posture warning goes
	writeFileSync(join(root, "episodes", "p112", "motions", "S2.json"), JSON.stringify({ spec: { lea: [[0, "sit", { on: "canape" }]] } }));
	const again = planEpisode({ slug: "p112", rootDir: root }).timeline.pace.warnings; assert.equal(kind(again, "Posture").length, 0, again.join(" | "));
} finally { rmSync(root, { recursive: true, force: true }); }

// The shortest shot: a flash cut of 0.5 s passes the director's setup gate, a shorter one is refused (it was 1,2 s).
{
	const { gate } = await import("../bin/video-studio/director-gate.mjs");
	const seg = (shot, startFrame, endFrame) => ({ shot, startFrame, endFrame, subtitleText: "Une phrase." });
	const short = (frames) => gate({ kind: "setup" }, { timeline: { fps: 24, sets: {}, segments: [seg("S1", 0, 48), seg("S2", 48, 48 + frames)] }, hasProject: true, paths: { wordsFile: "/nonexistent/words.json" } }, null).filter((issue) => issue.includes("ne dure que"));
	assert.equal(short(12).length, 0, "a 0.5 s shot passes");
	assert.equal(short(24).length, 0, "a 1 s shot passes");
	assert.equal(short(8).length, 1, "a 0.33 s shot is refused");
	assert.match(short(8)[0], /au moins 0,5 s/);
}

console.log("video-studio p112: visual advice OK");
