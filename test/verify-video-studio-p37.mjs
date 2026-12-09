#!/usr/bin/env node
// Video Studio 180-degree check (axis-check.mjs), by geometry: two shots in a row of one set that frame the same two
// characters from both sides of the line between them are a note in French (the two shots, the two names, who is on
// which side of the picture, stay on one side varying size, view or height); the same side with other sizes, views and
// heights is not; an insert between them, an on-axis camera, a change of set, a wide shot and a single never are.
import assert from "node:assert/strict";
import { axisIssues } from "../bin/video-studio/axis-check.mjs";
import { lookAngles } from "../bin/video-studio/framing.mjs";

const MID = { x: 0, y: 1.3, z: 0 }, KATIE = { x: -1, y: 1.3, z: 0 };
const cast = [{ id: "char-a", subject: "Katie", x: -1, y: 0, z: 0, rot: 90, scale: 1 }, { id: "char-b", subject: "Jacob", x: 1, y: 0, z: 0, rot: -90, scale: 1 }];
/** A camera framing at pos aimed at aim. */
const at = (pos, aim = MID, fovDeg = 40) => ({ pos, ...lookAngles(pos, aim), fovDeg });
const FRONT = at({ x: 0, y: 1.4, z: 4 }), BACK = at({ x: 0, y: 1.4, z: -4 });
const ROW_LEN = 24;
/** shots: [{ id, set?, kind?, size?, cam: framing | [start framing, end framing] }] -> { timeline, scenes } (one scene per set). */
function episode(shots, characters = cast) {
	const timeline = { sets: {}, shots: [] }, scenes = new Map();
	shots.forEach((s, i) => {
		const set = s.set ?? "couloir";
		timeline.sets[set] = { name: set };
		timeline.shots.push({ id: s.id, set, size: s.size ?? "MS", view: "front", ...(s.kind ? { kind: s.kind, focus: "la tasse" } : { subject: "Katie", action: "parle." }) });
		if (!scenes.has(set)) scenes.set(set, { id: `set-${set}`, name: set, objects: [], stage: { sensorId: "fullFrame", shotAspect: "16:9", characters: characters.map((c) => ({ ...c })) }, shotDocument: { shots: [] } });
		const start = i * ROW_LEN, end = start + ROW_LEN - 1, cams = Array.isArray(s.cam) ? s.cam : [s.cam];
		const cameraKeys = cams.map((framing, k) => ({ id: `k${k}`, frame: k ? end : start, framing }));
		scenes.get(set).shotDocument.shots.push({ id: s.id, startFrame: start, endFrame: end, cameraKeys, camera: { mode: "keys" } });
	});
	return { timeline, scenes: [...scenes.values()] };
}
const notesOf = (shots, characters, opts) => { const { timeline, scenes } = episode(shots, characters); return axisIssues(timeline, scenes, opts).notes; };

// 1. crossing the line: one note naming both shots, both characters, who is where, and the way to stay on one side
const crossed = notesOf([{ id: "S1", cam: FRONT }, { id: "S2", cam: BACK }]);
assert.equal(crossed.length, 1, `one note: ${crossed.join(" | ")}`);
const [line] = crossed;
assert.match(line, /^S1 → S2 : /);
assert.match(line, /règle des 180°/);
assert.match(line, /Katie et Jacob|Jacob et Katie/);
assert.match(line, /en S1, Katie à gauche et Jacob à droite/, line);
assert.match(line, /en S2, Jacob à gauche et Katie à droite/, line);
assert.match(line, /taille, la vue ou la hauteur/);
// the per-set call (both surfaces run it per set) gives the same note; another set's call gives none
assert.deepEqual(notesOf([{ id: "S1", cam: FRONT }, { id: "S2", cam: BACK }], cast, { set: "couloir" }), crossed);
assert.deepEqual(notesOf([{ id: "S1", cam: FRONT }, { id: "S2", cam: BACK }], cast, { set: "salon" }), []);

// 2. the same side with other sizes, views and heights: nothing (the variety stays free)
assert.deepEqual(notesOf([
	{ id: "S1", cam: FRONT },
	{ id: "S2", size: "MCU", cam: at({ x: 2.5, y: 1.6, z: 3 }, MID, 30) }, // three-quarter, tighter
	{ id: "S3", size: "MWS", cam: at({ x: -2, y: 3.2, z: 2.5 }) }, // high angle
	{ id: "S4", cam: at({ x: 1.5, y: 0.6, z: 2.2 }, MID, 50) }, // low angle
]), []);

// 3. an insert between the two sides: nothing (a neutral shot lets the camera change sides)
assert.deepEqual(notesOf([{ id: "S1", cam: FRONT }, { id: "S2", kind: "insert", size: "ECU", cam: at({ x: 3, y: 1, z: 3 }, { x: 4, y: 0.8, z: 4 }) }, { id: "S3", cam: BACK }]), []);

// 4. an on-axis camera (Katie in front of Jacob): nothing, and the reference starts again after it
assert.deepEqual(notesOf([{ id: "S1", cam: FRONT }, { id: "S2", cam: at({ x: -5, y: 1.5, z: 0.3 }) }, { id: "S3", cam: BACK }]), []);

// 5. a change of set: the first shot after it is never compared with the shot before
assert.deepEqual(notesOf([{ id: "S1", cam: FRONT }, { id: "S2", set: "salon", cam: FRONT }, { id: "S3", cam: BACK }]), []);
assert.deepEqual(notesOf([{ id: "S1", cam: FRONT }, { id: "S2", set: "salon", cam: BACK }]), []);

// 6. one character: a single from the other side, or a set with one character on stage, says nothing
const single = at({ x: -1, y: 1.6, z: -1.2 }, KATIE, 30);
assert.deepEqual(notesOf([{ id: "S1", cam: FRONT }, { id: "S2", size: "CU", cam: single }]), []);
assert.deepEqual(notesOf([{ id: "S1", cam: FRONT }, { id: "S2", cam: BACK }], [cast[0]]), []);

// 7. a wide shot that sets the axis again says nothing and becomes the reference; a camera that crosses during its shot
// is compared on its start and leaves its end as the reference
assert.deepEqual(notesOf([{ id: "S1", cam: FRONT }, { id: "S2", size: "WS", cam: at({ x: 0, y: 1.6, z: -6 }) }, { id: "S3", cam: BACK }]), []);
assert.deepEqual(notesOf([{ id: "S1", cam: FRONT }, { id: "S2", cam: [FRONT, BACK] }, { id: "S3", cam: BACK }]), []);
assert.equal(notesOf([{ id: "S1", cam: FRONT }, { id: "S2", cam: [FRONT, BACK] }, { id: "S3", cam: FRONT }]).length, 1, "back to the first side after the crossing is a cut across the line");

console.log("verify-video-studio-p37: ok");
