#!/usr/bin/env node
// Video Studio presence check (presence-check.mjs), by geometry: within each visit of a set, a character framed in a
// scene shot before the first shot that names it, never named in the visit, or still framed after leaving draws a
// French note proposing to move/park it out of frame (never a blocking fix, never pushing for tighter framing).
// Normalized name matching handles lowvis- prefixes and accents; broll/insert/establishing shots are exempt; walls
// occluding the character suppress the note while small props (bouquets) do not.
import assert from "node:assert/strict";
import { presenceIssues } from "../bin/video-studio/presence-check.mjs";
import { lookAngles } from "../bin/video-studio/framing.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";

const MID = { x: 0, y: 1.3, z: 0 }, KATIE = { x: -1, y: 1.3, z: 0 };
const cast = [
	{ id: "char-a", subject: "Katie", x: -1, y: 0, z: 0, rot: 90, scale: 1 },
	{ id: "char-b", subject: "Jacob", x: 1, y: 0, z: 0, rot: -90, scale: 1 },
];
const at = (pos, aim = MID, fovDeg = 40) => ({ pos, ...lookAngles(pos, aim), fovDeg });
const WIDE_CAM = at({ x: 0, y: 1.4, z: 4.5 });
const TIGHT_A = at({ x: -1, y: 1.5, z: 1.4 }, KATIE, 30);
const ROW_LEN = 24;

function episode(shots, { characters = cast, objects = [] } = {}) {
	const timeline = { sets: {}, shots: [] }, scenes = new Map();
	shots.forEach((s, i) => {
		const set = s.set ?? "couloir";
		timeline.sets[set] = { name: set };
		timeline.shots.push({
			id: s.id, set, size: s.size ?? "MS", view: "front",
			...(s.kind ? { kind: s.kind, focus: s.focus ?? "le lieu" } : { subject: s.subject ?? "Katie", action: s.action ?? "parle." }),
			...(s.faces ? { faces: s.faces } : {}),
			...(s.says ? { says: s.says } : {}),
		});
		if (!scenes.has(set)) {
			scenes.set(set, {
				id: `set-${set}`, name: set, objects: objects.map((o) => ({ ...o })),
				stage: { sensorId: "fullFrame", shotAspect: "16:9", characters: characters.map((c) => ({ ...c })) },
				shotDocument: { shots: [] },
			});
		}
		const start = i * ROW_LEN, end = start + ROW_LEN - 1;
		scenes.get(set).shotDocument.shots.push({
			id: s.id, startFrame: start, endFrame: end,
			cameraKeys: [{ id: "k0", frame: start, framing: s.cam ?? WIDE_CAM }],
			camera: { mode: "keys" },
			...(s.subjectIds ? { subjectIds: s.subjectIds } : {}),
		});
	});
	return { timeline, scenes: [...scenes.values()] };
}

const notesOf = (shots, cfg, opts) => {
	const { timeline, scenes } = episode(shots, cfg);
	return presenceIssues(timeline, scenes, opts).notes;
};

// 1. 2-character scene where B (Jacob) is named in shot 2 only:
// wide shot 1 framing both -> 1 note; tight shot 1 on A -> 0 notes.
const wideNotes = notesOf([
	{ id: "S1", size: "WS", subject: "Katie", action: "Katie regarde autour d'elle.", cam: WIDE_CAM },
	{ id: "S2", size: "MS", subject: "Jacob", action: "Jacob entre dans le couloir.", cam: WIDE_CAM },
]);
assert.equal(wideNotes.length, 1, `expected 1 note on wide S1: ${wideNotes.join(" | ")}`);
assert.match(wideNotes[0], /^S1 : Jacob est à l'image dans S1 \(5 images sur 5\) mais n'entre qu'en S2/);
assert.match(wideNotes[0], /hors du décor|sors-le du champ/);
assert.doesNotMatch(wideNotes[0], /recadr|resserr|plan plus serr/i, "must never push toward tighter framing");
assert.deepEqual(notesOf([
	{ id: "S1", size: "WS", subject: "Katie", action: "Katie regarde autour d'elle.", cam: WIDE_CAM },
	{ id: "S2", size: "MS", subject: "Jacob", action: "Jacob entre.", cam: WIDE_CAM },
], {}, { set: "couloir" }), wideNotes);
assert.deepEqual(notesOf([
	{ id: "S1", size: "WS", subject: "Katie", action: "Katie regarde autour d'elle.", cam: WIDE_CAM },
	{ id: "S2", size: "MS", subject: "Jacob", action: "Jacob entre.", cam: WIDE_CAM },
], {}, { set: "salon" }), []);

const tightNotes = notesOf([
	{ id: "S1", size: "CU", subject: "Katie", action: "Katie regarde autour d'elle.", cam: TIGHT_A },
	{ id: "S2", size: "MS", subject: "Jacob", action: "Jacob entre dans le couloir.", cam: WIDE_CAM },
]);
assert.deepEqual(tightNotes, [], "tight shot on A excluding B gives 0 notes");

// 2. Name matching: lowvis-Julie matches "Julie" (even with empty subject), and accents normalize cleanly.
const julieCast = [
	{ id: "char-a", subject: "Emma", x: -1, y: 0, z: 0, rot: 90, scale: 1 },
	{ id: "lowvis-Julie", subject: "", x: 1, y: 0, z: 0, rot: -90, scale: 1 },
];
assert.deepEqual(notesOf([
	{ id: "S1", subject: "Julie", action: "tourne la tête vers Emma", cam: WIDE_CAM },
	{ id: "S2", subject: "Emma", action: "tend la main vers la fenêtre de Julie", cam: WIDE_CAM },
], { characters: julieCast }), [], "lowvis-Julie matches Julie -> 0 notes");

const accentedCast = [
	{ id: "char-a", subject: "Lucas", x: -1, y: 0, z: 0, rot: 90, scale: 1 },
	{ id: "lowvis-P_re", subject: "Père", x: 1, y: 0, z: 0, rot: -90, scale: 1 },
];
assert.deepEqual(notesOf([
	{ id: "S1", subject: "Lucas", action: "Lucas regarde Pere", cam: WIDE_CAM },
], { characters: accentedCast }), [], "accented Père matches Pere -> 0 notes");

// 3. Establishing broll / insert / establishing shots are exempt -> 0 notes.
for (const kind of ["broll", "insert", "establishing"]) {
	assert.deepEqual(notesOf([
		{ id: "S1", kind, size: "WS", cam: WIDE_CAM },
		{ id: "S2", subject: "Jacob", action: "Jacob parle à Katie.", cam: WIDE_CAM },
	]), [], `${kind} shot is exempt -> 0 notes`);
}

// 4. Wall occluding B -> 0 notes; small handheld prop (bouquet) in front of B -> still 1 note.
const wall = { id: "wall-1", name: "Entrée gauche", renderer: "cube", x: 1, y: 0, z: 1.5, rot: 0, footprint: { width: 1, depth: 1 }, height: 1, scaleX: 2.2, scaleY: 2.8, scaleZ: 0.2 };
assert.deepEqual(notesOf([
	{ id: "S1", size: "WS", subject: "Katie", action: "Katie attend.", cam: WIDE_CAM },
	{ id: "S2", size: "MS", subject: "Jacob", action: "Jacob arrive.", cam: WIDE_CAM },
], { objects: [wall] }), [], "wall occluding Jacob gives 0 notes");

const bouquet = { id: "bouquet-1", name: "bouquet_theo", renderer: "mesh", x: 0.7, y: 1.1, z: 1.5, rot: 0, footprint: { width: 0.42, depth: 0.42 }, height: 0.42, scaleX: 1, scaleY: 1, scaleZ: 1 };
const withBouquet = notesOf([
	{ id: "S1", size: "WS", subject: "Katie", action: "Katie attend.", cam: WIDE_CAM },
	{ id: "S2", size: "MS", subject: "Jacob", action: "Jacob arrive.", cam: WIDE_CAM },
], { objects: [bouquet] });
assert.equal(withBouquet.length, 1, "small prop (bouquet) does not count as an occluding wall");

// 5. Character still framed after leaving (French and English exit verbs) -> 1 note; out of frame -> 0 notes.
const afterFr = notesOf([
	{ id: "S1", subject: "Katie", faces: { Katie: "neutral", Jacob: "neutral" }, action: "Katie parle à Jacob.", cam: WIDE_CAM },
	{ id: "S2", subject: "Jacob", action: "Jacob quitte la pièce.", cam: WIDE_CAM },
	{ id: "S3", subject: "Katie", action: "Katie reste seule.", cam: WIDE_CAM },
]);
assert.equal(afterFr.length, 1, `expected 1 note after French exit: ${afterFr.join(" | ")}`);
assert.match(afterFr[0], /^S3 : Jacob est à l'image dans S3 \(5 images sur 5\) alors qu'il sort en S2/);

const afterEn = notesOf([
	{ id: "S1", subject: "Katie", action: "Katie talks to Jacob.", cam: WIDE_CAM },
	{ id: "S2", subject: "Jacob", action: "Jacob walks out of the corridor.", cam: WIDE_CAM },
	{ id: "S3", subject: "Katie", action: "Katie sighs alone.", cam: WIDE_CAM },
]);
assert.equal(afterEn.length, 1, `expected 1 note after English exit: ${afterEn.join(" | ")}`);
assert.match(afterEn[0], /^S3 : Jacob .* sort en S2/);

assert.deepEqual(notesOf([
	{ id: "S1", subject: "Katie", action: "Katie talks to Jacob.", cam: WIDE_CAM },
	{ id: "S2", subject: "Jacob", action: "Jacob leaves the room.", cam: WIDE_CAM },
	{ id: "S3", subject: "Katie", action: "Katie sighs alone.", cam: TIGHT_A },
]), [], "character out of frame after leaving gives 0 notes");

// 6. Tiny distant character (< 15% of frame height) -> 0 notes.
const farCast = [
	{ id: "char-a", subject: "Katie", x: -1, y: 0, z: 0, rot: 90, scale: 1 },
	{ id: "char-b", subject: "Jacob", x: 1, y: 0, z: -25, rot: -90, scale: 1 },
];
assert.deepEqual(notesOf([
	{ id: "S1", size: "WS", subject: "Katie", action: "Katie regarde.", cam: WIDE_CAM },
	{ id: "S2", size: "MS", subject: "Jacob", action: "Jacob arrive.", cam: WIDE_CAM },
], { characters: farCast }), [], "distant tiny character (<15% height) gives 0 notes");

// 7. Both Studio agent and MCP manuals include presence and visibility carry-over guidance.
for (const surface of ["agent", "mcp"]) {
	const text = videoManual({ surface });
	assert.match(text, /Presence:/, `${surface} manual has Presence section`);
	assert.match(text, /never tighten/i, `${surface} manual forbids tightening to hide a character`);
	assert.match(text, /stays hidden/i, `${surface} manual documents hide carry-over`);
}

console.log("PASS verify-video-studio-p45");
