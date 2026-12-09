#!/usr/bin/env node
// Video Studio presence check with schema-agnostic expectedPresent (presence-check.mjs):
// when expectedPresent supplies an explicit list/set of expected characters for a scene shot (via plain object, Map,
// or function(shot, visit)), any non-extra visible character framed without being expected is promoted from a note
// to a blocking defect (`fix`), while expected characters produce 0 notes and 0 fixes. Covers the real h99 Jacob S3
// false-negative scenario, fallback to heuristic notes when expectedPresent returns null, extras exemption, B-roll /
// insert / establishing exemption, and framing/occlusion suppression.
import assert from "node:assert/strict";
import { presenceIssues } from "../bin/video-studio/presence-check.mjs";
import { lookAngles } from "../bin/video-studio/framing.mjs";

const MID = { x: 0, y: 1.3, z: 0 }, KATIE = { x: -1.1, y: 1.3, z: 0 };
const at = (pos, aim = MID, fovDeg = 42) => ({ pos, ...lookAngles(pos, aim), fovDeg });
const WIDE_CAM = at({ x: 0, y: 1.4, z: 5.0 });
const TIGHT_A = at({ x: -1.1, y: 1.5, z: 1.4 }, KATIE, 28);
const ROW_LEN = 24;

const h99Cast = [
	{ id: "char-a", subject: "Katie", x: -1.1, y: 0, z: 0, rot: 90, scale: 1 },
	{ id: "char-b", subject: "Jacob", x: 1.1, y: 0, z: 0, rot: -90, scale: 1 },
	{ id: "char-c", subject: "Alice", x: 0, y: 0, z: -0.5, rot: 0, scale: 1 },
];

function episode(shots, { characters = h99Cast, objects = [], extras = undefined } = {}) {
	const timeline = { sets: { couloir: { name: "Couloir", ...(extras ? { extras } : {}) } }, shots: [] };
	const scene = {
		id: "set-couloir", name: "Couloir", objects: objects.map((o) => ({ ...o })),
		stage: { sensorId: "fullFrame", shotAspect: "16:9", characters: characters.map((c) => ({ ...c })) },
		shotDocument: { shots: [] },
	};
	shots.forEach((s, i) => {
		timeline.shots.push({
			id: s.id, set: "couloir", size: s.size ?? "WS", view: "front",
			...(s.kind ? { kind: s.kind, focus: s.focus ?? "le couloir" } : { subject: s.subject ?? "Katie", action: s.action ?? "parle." }),
		});
		const start = i * ROW_LEN, end = start + ROW_LEN - 1;
		scene.shotDocument.shots.push({
			id: s.id, startFrame: start, endFrame: end,
			cameraKeys: [{ id: "k0", frame: start, framing: s.cam ?? WIDE_CAM }],
			camera: { mode: "keys" },
		});
	});
	return { timeline, scenes: [scene] };
}

// 1. Exact h99 Jacob S3 scenario: S1 & S2 mention Jacob in action, S3 does not; Alice enters in S4.
// Heuristic alone MISSES Jacob in S3 because Jacob was already mentioned earlier in the visit!
const h99Shots = [
	{ id: "S1", subject: "Katie", action: "Katie waves her phone while Jacob stands behind.", cam: WIDE_CAM },
	{ id: "S2", subject: "Katie", action: "Katie leans warmly toward Jacob.", cam: WIDE_CAM },
	{ id: "S3", subject: "Katie", action: "Katie walks proudly forward along the corridor alone.", cam: WIDE_CAM },
	{ id: "S4", subject: "Alice", action: "Alice glares sideways near the lockers.", cam: WIDE_CAM },
];
const h99 = episode(h99Shots);

const heuristicOnly = presenceIssues(h99.timeline, h99.scenes);
assert.deepEqual(heuristicOnly.fix, [], "heuristic mode emits no blocking fix");
assert.equal(heuristicOnly.notes.length, 3, "heuristic notes Alice on S1, S2, S3 only");
assert.ok(!heuristicOnly.notes.some((n) => /S3 : Jacob/.test(n)), "visit-level heuristic misses Jacob in S3");

// With explicit expectedPresent on S3 = ["Katie"]: Jacob S3 and Alice S3 become blocking fixes!
// S1 and S2 have no entry in expectedPresent -> fall back to heuristic notes (Alice S1, Alice S2).
const objResult = presenceIssues(h99.timeline, h99.scenes, { expectedPresent: { S3: ["Katie"] } });
assert.equal(objResult.fix.length, 2, `S3 should flag Jacob and Alice as blocking fixes: ${objResult.fix.join(" | ")}`);
assert.ok(objResult.fix.some((f) => /^S3 : Jacob est à l'image dans S3 \(5 images sur 5\)/.test(f)), "Jacob S3 caught as blocking fix");
assert.ok(objResult.fix.some((f) => /^S3 : Alice est à l'image dans S3 \(5 images sur 5\)/.test(f)), "Alice S3 caught as blocking fix");
for (const f of objResult.fix) {
	assert.match(f, /hors du décor|masque-le/, "fix proposes moving or hiding the character");
	assert.doesNotMatch(f, /recadr|resserr|plan plus serr/i, "fix must never push to tighten framing");
	assert.doesNotMatch(f, /jamais bloquante/, "blocking fix must not claim to be non-blocking");
}
assert.equal(objResult.notes.length, 2, `S1 and S2 fall back to heuristic notes (Alice S1, S2): ${objResult.notes.join(" | ")}`);
assert.ok(!objResult.notes.some((n) => /^S3 : /.test(n)), "no duplicate note on S3 when expectedPresent handled it");

// 2. Map and function forms of expectedPresent behave identically and pass (shot, visit) to functions.
const mapResult = presenceIssues(h99.timeline, h99.scenes, {
	expectedPresent: new Map([["S3", new Set(["Katie"])]]),
});
assert.deepEqual(mapResult, objResult, "Map expectedPresent matches plain object form");

const seenVisits = [];
const fnResult = presenceIssues(h99.timeline, h99.scenes, {
	expectedPresent: (shot, visit) => {
		seenVisits.push(`${visit.set}:${shot.id}`);
		return shot.id === "S3" ? ["Katie"] : null;
	},
});
assert.deepEqual(fnResult, objResult, "function expectedPresent matches plain object form");
assert.deepEqual(seenVisits, ["couloir:S1", "couloir:S2", "couloir:S3", "couloir:S4"]);

// 3. Explicit empty list [] means NO non-extra character is expected (distinct from null fallback).
const emptyExpected = presenceIssues(h99.timeline, h99.scenes, { expectedPresent: { S3: [] } });
assert.equal(emptyExpected.fix.length, 3, "empty expectedPresent [] flags all 3 framed characters on S3");

// 4. Expected character NOT mentioned in action text produces 0 notes and 0 fixes (overrides heuristic).
const overrideEp = episode([
	{ id: "S1", subject: "Katie", action: "Katie attend.", cam: WIDE_CAM },
	{ id: "S2", subject: "Jacob", action: "Jacob parle.", cam: WIDE_CAM },
], { characters: h99Cast.slice(0, 2) });
const overrideRes = presenceIssues(overrideEp.timeline, overrideEp.scenes, {
	expectedPresent: { S1: ["Katie", "Jacob"] },
});
assert.deepEqual(overrideRes.fix, [], "expected Jacob in S1 produces 0 fix");
assert.deepEqual(overrideRes.notes, [], "expected Jacob in S1 produces 0 notes (overrides heuristic)");

// 5. Normalized matching under expectedPresent: lowvis-Julie matches "Julie" and accents match.
const normEp = episode([
	{ id: "S1", subject: "Emma", action: "Emma regarde.", cam: WIDE_CAM },
], {
	characters: [
		{ id: "char-a", subject: "Emma", x: -1.1, y: 0, z: 0, rot: 90, scale: 1 },
		{ id: "lowvis-Julie", subject: "", x: 0, y: 0, z: 0, rot: 0, scale: 1 },
		{ id: "char-p", subject: "Père", x: 1.1, y: 0, z: 0, rot: -90, scale: 1 },
	],
});
assert.deepEqual(
	presenceIssues(normEp.timeline, normEp.scenes, { expectedPresent: { S1: ["Emma", "Julie", "Pere"] } }),
	{ fix: [], notes: [] },
	"lowvis- prefix and accents match under expectedPresent",
);

// 6. Background extras declared in sets.<id>.extras remain exempt EVEN under expectedPresent.
const extrasEp = episode([
	{ id: "S1", subject: "Katie", action: "Katie regarde.", cam: WIDE_CAM },
], {
	characters: [
		{ id: "char-a", subject: "Katie", x: -1.1, y: 0, z: 0, rot: 90, scale: 1 },
		{ id: "lowvis-Eleve_1", subject: "", x: 0, y: 0, z: -0.5, rot: 0, scale: 1 },
		{ id: "char-b", subject: "Jacob", x: 1.1, y: 0, z: 0, rot: -90, scale: 1 },
	],
	extras: ["Élève 1, au fond"],
});
const extrasRes = presenceIssues(extrasEp.timeline, extrasEp.scenes, { expectedPresent: { S1: ["Katie"] } });
assert.equal(extrasRes.fix.length, 1, `only Jacob flagged, extra Eleve_1 stays exempt: ${extrasRes.fix.join(" | ")}`);
assert.match(extrasRes.fix[0], /^S1 : Jacob /);
assert.deepEqual(extrasRes.notes, []);

// 7. B-roll, insert and establishing shots remain exempt EVEN under expectedPresent.
for (const kind of ["broll", "insert", "establishing"]) {
	const exemptEp = episode([
		{ id: "S1", kind, size: "WS", cam: WIDE_CAM },
	]);
	const exemptRes = presenceIssues(exemptEp.timeline, exemptEp.scenes, { expectedPresent: { S1: [] } });
	assert.deepEqual(exemptRes, { fix: [], notes: [] }, `${kind} shot stays exempt even with expectedPresent []`);
}

// 8. Unexpected character outside frame (tight shot) or occluded by wall -> 0 fix; small prop does not occlude.
const tightEp = episode([
	{ id: "S1", size: "CU", subject: "Katie", action: "Katie regarde.", cam: TIGHT_A },
], { characters: h99Cast.slice(0, 2) });
assert.deepEqual(
	presenceIssues(tightEp.timeline, tightEp.scenes, { expectedPresent: { S1: ["Katie"] } }),
	{ fix: [], notes: [] },
	"unexpected character out of frame produces 0 fix",
);

const wall = { id: "wall-1", name: "Cloison", renderer: "cube", x: 1.1, y: 0, z: 1.6, rot: 0, footprint: { width: 1, depth: 1 }, height: 1, scaleX: 2.2, scaleY: 2.8, scaleZ: 0.2 };
const occludedEp = episode([
	{ id: "S1", subject: "Katie", action: "Katie attend.", cam: WIDE_CAM },
], { characters: h99Cast.slice(0, 2), objects: [wall] });
assert.deepEqual(
	presenceIssues(occludedEp.timeline, occludedEp.scenes, { expectedPresent: { S1: ["Katie"] } }),
	{ fix: [], notes: [] },
	"unexpected character occluded by wall produces 0 fix",
);

const bouquet = { id: "bouquet-1", name: "bouquet_theo", renderer: "mesh", x: 0.9, y: 1.1, z: 1.6, rot: 0, footprint: { width: 0.4, depth: 0.4 }, height: 0.4, scaleX: 1, scaleY: 1, scaleZ: 1 };
const bouquetEp = episode([
	{ id: "S1", subject: "Katie", action: "Katie attend.", cam: WIDE_CAM },
], { characters: h99Cast.slice(0, 2), objects: [bouquet] });
const bouquetRes = presenceIssues(bouquetEp.timeline, bouquetEp.scenes, { expectedPresent: { S1: ["Katie"] } });
assert.equal(bouquetRes.fix.length, 1, "small prop does not suppress blocking fix");

console.log("PASS verify-video-studio-p50");
