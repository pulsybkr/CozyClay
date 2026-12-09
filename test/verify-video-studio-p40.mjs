#!/usr/bin/env node
// Video Studio 180-degree check over a shot and its reverse shot (axis-reverse.mjs through axis-check.mjs): A alone then
// B alone in a row of one set, who answer each other (a line each, says) or look at each other, filmed from both sides
// of the line between them, is a note in French (the two shots, both looking to one edge of the picture, stay on one side
// varying size, view or height); the same side with other sizes, views and heights is not; two who neither answer nor
// look at each other, an insert between, a change of set, a wide shot and a camera on the line never are. A two-shot then
// a single of the same dialogue is read the same way.
import assert from "node:assert/strict";
import { axisIssues } from "../bin/video-studio/axis-check.mjs";
import { lookAngles } from "../bin/video-studio/framing.mjs";

const MID = { x: 0, y: 1.3, z: 0 }, KATIE = { x: -1, y: 1.3, z: 0 }, JACOB = { x: 1, y: 1.3, z: 0 };
// facing each other (the rig faces +Z: rot 90 turns it to +X), or both facing the front (+Z), looking at no one
const FACING = [{ id: "char-a", subject: "Katie", x: -1, y: 0, z: 0, rot: 90, scale: 1 }, { id: "char-b", subject: "Jacob", x: 1, y: 0, z: 0, rot: -90, scale: 1 }];
const FRONTWARD = FACING.map((c) => ({ ...c, rot: 0 }));
/** A camera framing at pos aimed at aim. */
const at = (pos, aim = MID, fovDeg = 30) => ({ pos, ...lookAngles(pos, aim), fovDeg });
// singles: each frames its character and not the other (the other stands about 45° off the lens)
const K_FRONT = at({ x: -0.3, y: 1.5, z: 2.2 }, KATIE), K_BACK = at({ x: -0.3, y: 1.5, z: -2.2 }, KATIE);
const J_FRONT = at({ x: 0.3, y: 1.5, z: 2.2 }, JACOB), J_BACK = at({ x: 0.3, y: 1.5, z: -2.2 }, JACOB);
const TWO_FRONT = at({ x: 0, y: 1.4, z: 4 }, MID, 40), TWO_BACK = at({ x: 0, y: 1.4, z: -4 }, MID, 40);
const ROW_LEN = 24;
/** shots: [{ id, set?, kind?, size?, says?, cam }] -> { timeline, scenes } (one scene per set, the same two on stage). */
function episode(shots, characters) {
	const timeline = { sets: {}, shots: [] }, scenes = new Map();
	shots.forEach((s, i) => {
		const set = s.set ?? "couloir";
		timeline.sets[set] = { name: set };
		timeline.shots.push({ id: s.id, set, size: s.size ?? "MCU", view: "front", ...(s.kind ? { kind: s.kind, focus: "la tasse" } : { subject: "Katie", action: "parle." }), ...(s.says ? { says: s.says } : {}) });
		if (!scenes.has(set)) scenes.set(set, { id: `set-${set}`, name: set, objects: [], stage: { sensorId: "fullFrame", shotAspect: "16:9", characters: characters.map((c) => ({ ...c })) }, shotDocument: { shots: [] } });
		const start = i * ROW_LEN, end = start + ROW_LEN - 1;
		scenes.get(set).shotDocument.shots.push({ id: s.id, startFrame: start, endFrame: end, cameraKeys: [{ id: "k0", frame: start, framing: s.cam }], camera: { mode: "keys" } });
	});
	return { timeline, scenes: [...scenes.values()] };
}
const notesOf = (shots, characters = FRONTWARD, opts) => { const { timeline, scenes } = episode(shots, characters); return axisIssues(timeline, scenes, opts).notes; };
const K_SAYS = { Katie: "Tu viens ?" }, J_SAYS = { Jacob: "Non." };

// 1. they answer each other (a line each), the cameras on both sides of the line: one note, named, both looking to one edge
const answered = notesOf([{ id: "S1", says: K_SAYS, cam: K_FRONT }, { id: "S2", says: J_SAYS, cam: J_BACK }]);
assert.equal(answered.length, 1, `one note: ${answered.join(" | ")}`);
const [line] = answered;
assert.match(line, /^S1 → S2 : champ-contrechamp/, line);
assert.match(line, /règle des 180°/);
assert.match(line, /entre Katie et Jacob|entre Jacob et Katie/);
assert.match(line, /en S1, Katie regarde vers la droite de l'image \(vers Jacob\) ; en S2, Jacob regarde aussi vers la droite/, line);
assert.match(line, /ils ont l'air de ne pas se parler/);
assert.match(line, /taille, la vue ou la hauteur \(video_frame_shot/);
assert.match(line, /insert, un plan large ou un plan sur la ligne/);
// the variety stays free: the note never asks for one view or the same shot again
assert.doesNotMatch(line, /même (plan|cadrage|taille|vue)|identique/);
// the other way round (Jacob first, from behind) and with the per-set filter: the same reading
assert.equal(notesOf([{ id: "S1", says: J_SAYS, cam: J_BACK }, { id: "S2", says: K_SAYS, cam: K_FRONT }]).length, 1);
assert.deepEqual(notesOf([{ id: "S1", says: K_SAYS, cam: K_FRONT }, { id: "S2", says: J_SAYS, cam: J_BACK }], FRONTWARD, { set: "couloir" }), answered);
assert.deepEqual(notesOf([{ id: "S1", says: K_SAYS, cam: K_FRONT }, { id: "S2", says: J_SAYS, cam: J_BACK }], FRONTWARD, { set: "salon" }), []);

// 2. the same side, other sizes, views and heights: nothing
assert.deepEqual(notesOf([
	{ id: "S1", says: K_SAYS, cam: K_FRONT },
	{ id: "S2", size: "CU", says: J_SAYS, cam: at({ x: 1.6, y: 2.4, z: 1.6 }, JACOB, 25) }, // high three-quarter, tighter
	{ id: "S3", size: "MS", says: K_SAYS, cam: at({ x: -1.8, y: 0.7, z: 2 }, KATIE, 40) }, // low angle, wider
	{ id: "S4", says: J_SAYS, cam: J_FRONT },
]), []);

// 3. no exchange: two who look at no one, one line or none, from both sides: nothing
assert.deepEqual(notesOf([{ id: "S1", cam: K_FRONT }, { id: "S2", cam: J_BACK }]), []);
assert.deepEqual(notesOf([{ id: "S1", says: K_SAYS, cam: K_FRONT }, { id: "S2", cam: J_BACK }]), []);

// 4. an insert between the two: nothing (a neutral shot lets the camera change sides)
assert.deepEqual(notesOf([{ id: "S1", says: K_SAYS, cam: K_FRONT }, { id: "S2", kind: "insert", size: "ECU", cam: at({ x: 3, y: 1, z: 3 }, { x: 4, y: 0.8, z: 4 }) }, { id: "S3", says: J_SAYS, cam: J_BACK }]), []);

// 5. a change of set between the two: nothing
assert.deepEqual(notesOf([{ id: "S1", says: K_SAYS, cam: K_FRONT }, { id: "S2", set: "salon", says: J_SAYS, cam: J_BACK }]), []);

// 6. they look at each other without a line: from both sides a note, from one side nothing
const looked = notesOf([{ id: "S1", cam: K_FRONT }, { id: "S2", cam: J_BACK }], FACING);
assert.equal(looked.length, 1, `one note: ${looked.join(" | ")}`);
assert.match(looked[0], /^S1 → S2 : champ-contrechamp/);
assert.deepEqual(notesOf([{ id: "S1", cam: K_FRONT }, { id: "S2", cam: J_FRONT }], FACING), []);
// both look at a third one in front of them: Katie and Jacob, turned 37° from each other, do not look at each other
const third = [{ ...FACING[0], x: -2, rot: 126.87 }, { ...FACING[1], x: 2, rot: -126.87 }, { id: "char-c", subject: "Alice", x: 0, y: 0, z: -1.5, rot: 0, scale: 1 }];
assert.deepEqual(notesOf([{ id: "S1", cam: at({ x: -1.6, y: 1.5, z: 2.2 }, { x: -2, y: 1.3, z: 0 }, 20) }, { id: "S2", cam: at({ x: 1.6, y: 1.5, z: -2.2 }, { x: 2, y: 1.3, z: 0 }, 20) }], third), []);

// 7. a wide shot never draws the note; a camera on the line (over Katie's shoulder, along the line) neither
assert.deepEqual(notesOf([{ id: "S1", says: K_SAYS, cam: K_FRONT }, { id: "S2", size: "WS", says: J_SAYS, cam: J_BACK }]), []);
assert.deepEqual(notesOf([{ id: "S1", says: K_SAYS, cam: K_FRONT }, { id: "S2", says: J_SAYS, cam: at({ x: -4, y: 1.5, z: -0.3 }, JACOB, 20) }]), []);

// 8. a two-shot then a single of the same dialogue (a line in each), or the reverse, across the line: a note; on one side,
// or without a line in both, nothing (a single after a two-shot is otherwise left to the two-shot rule)
const twoThenOne = notesOf([{ id: "S1", says: K_SAYS, cam: TWO_FRONT }, { id: "S2", says: J_SAYS, cam: J_BACK }]);
assert.equal(twoThenOne.length, 1, `one note: ${twoThenOne.join(" | ")}`);
assert.match(twoThenOne[0], /^S1 → S2 : la caméra passe de l'autre côté de la ligne entre/);
assert.match(twoThenOne[0], /en S1, Jacob regarde vers la gauche de l'image \(vers Katie\) ; en S2, vers la droite : Katie semble avoir changé de place/, twoThenOne[0]);
assert.equal(notesOf([{ id: "S1", says: K_SAYS, cam: K_BACK }, { id: "S2", says: J_SAYS, cam: TWO_FRONT }]).length, 1);
assert.deepEqual(notesOf([{ id: "S1", says: K_SAYS, cam: TWO_FRONT }, { id: "S2", says: J_SAYS, cam: J_FRONT }]), []);
assert.deepEqual(notesOf([{ id: "S1", cam: TWO_FRONT }, { id: "S2", says: J_SAYS, cam: J_BACK }], FACING), []);
// a two-shot pair crossing keeps its own sentence (no second note for the same cut)
assert.equal(notesOf([{ id: "S1", says: K_SAYS, cam: TWO_FRONT }, { id: "S2", says: J_SAYS, cam: TWO_BACK }]).length, 1);

console.log("verify-video-studio-p40: ok");
