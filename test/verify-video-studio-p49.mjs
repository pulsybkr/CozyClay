#!/usr/bin/env node
// Video Studio presence extras (presence-extras.mjs + presence-check.mjs): sets.<id>.extras declares intentional
// background extras (array of strings or { name }, or semicolon/newline string; strips descriptions after `,`) who
// are always exempt from presence notes and blocking fixes, preserving wide shots and B-roll variety while non-extra
// unannounced characters are still flagged.
import assert from "node:assert/strict";
import { extraKeysForSet, isExtraCharacter, normalizeExtras } from "../bin/video-studio/presence-extras.mjs";
import { presenceIssues } from "../bin/video-studio/presence-check.mjs";
import { lookAngles } from "../bin/video-studio/framing.mjs";

const MID = { x: 0, y: 1.3, z: 0 };
const at = (pos, aim = MID, fovDeg = 42) => ({ pos, ...lookAngles(pos, aim), fovDeg });
const WIDE_CAM = at({ x: 0, y: 1.4, z: 4.8 });
const ROW_LEN = 24;

// 1. Unit tests for normalizeExtras: arrays, { name }, strings, trailing descriptions, dedup across accents/case.
assert.deepEqual(normalizeExtras(null), []);
assert.deepEqual(normalizeExtras({}), []);
assert.deepEqual(
	normalizeExtras({ extras: ["Élève 1, assis au fond", "eleve_1", { name: "Serveuse, derrière le comptoir" }, "SERVEUSE", "  "] }),
	["Élève 1", "Serveuse"],
	"array extras strip descriptions after comma and deduplicate by normalized castKey",
);
assert.deepEqual(
	normalizeExtras({ extras: "Élève 1, au fond; Client 2, table gauche\nclient-2\nPassant 3" }),
	["Élève 1", "Client 2", "Passant 3"],
	"semicolon/newline string extras parse and deduplicate cleanly",
);

// 2. Unit tests for extraKeysForSet: handles bare id, set- prefix, set-prefixed key in timeline, and set.name.
const tl = {
	sets: {
		cafeteria: { name: "Cafétéria", extras: ["Élève 1, au fond", "Serveuse"] },
		"set-rue": { name: "Rue", extras: "Passant A; Passant B" },
	},
};
assert.deepEqual([...extraKeysForSet(tl, "cafeteria")].sort(), ["eleve-1", "serveuse"]);
assert.deepEqual([...extraKeysForSet(tl, "set-cafeteria")].sort(), ["eleve-1", "serveuse"]);
assert.deepEqual([...extraKeysForSet(tl, "Cafétéria")].sort(), ["eleve-1", "serveuse"]);
assert.deepEqual([...extraKeysForSet(tl, "rue")].sort(), ["passant-a", "passant-b"]);
assert.deepEqual([...extraKeysForSet(tl, "set-rue")].sort(), ["passant-a", "passant-b"]);
assert.equal(extraKeysForSet(tl, "inconnu").size, 0);
assert.equal(extraKeysForSet(null, "cafeteria").size, 0);

// 3. Unit tests for isExtraCharacter: subject, name, lowvis-stripped id, non-generic id, accents, generic id rejection.
const keys = extraKeysForSet(tl, "cafeteria");
assert.equal(isExtraCharacter({ id: "lowvis-Eleve_1", subject: "" }, keys), true, "lowvis-Eleve_1 matches Élève 1");
assert.equal(isExtraCharacter({ id: "char-9", subject: "eleve_1" }, keys), true, "subject eleve_1 matches Élève 1");
assert.equal(isExtraCharacter({ id: "char-9", name: "Élève 1" }, keys), true, "name Élève 1 matches");
assert.equal(isExtraCharacter({ id: "eleve_1", subject: "Passant" }, keys), true, "non-generic id eleve_1 matches");
assert.equal(isExtraCharacter({ id: "char-1", subject: "Serveuse" }, keys), true, "subject Serveuse matches");
assert.equal(isExtraCharacter({ id: "char-1", subject: "Katie" }, keys), false, "non-extra character does not match");
assert.equal(isExtraCharacter({ id: "char-1", subject: "Katie" }, new Set(["char-1"])), false, "generic char-1 id must not match extras");
assert.equal(isExtraCharacter({ id: "character-2", subject: "Katie" }, new Set(["character-2"])), false, "generic character-2 id must not match extras");
assert.equal(isExtraCharacter(null, keys), false);
assert.equal(isExtraCharacter({ id: "lowvis-Eleve_1" }, new Set()), false);

// 4. Integration with presenceIssues: extras in wide shots are never flagged, while non-extra characters still are.
function buildEpisode(shots, setsConfig, charactersBySet) {
	const timeline = { sets: setsConfig, shots: [] }, scenes = new Map();
	shots.forEach((s, i) => {
		const set = s.set ?? "cafeteria";
		timeline.shots.push({
			id: s.id, set, size: s.size ?? "WS", view: "front",
			subject: s.subject ?? "Katie", action: s.action ?? "parle.",
		});
		if (!scenes.has(set)) {
			scenes.set(set, {
				id: `set-${set}`, name: setsConfig[set]?.name ?? set, objects: [],
				stage: { sensorId: "fullFrame", shotAspect: "16:9", characters: (charactersBySet[set] ?? []).map((c) => ({ ...c })) },
				shotDocument: { shots: [] },
			});
		}
		const start = i * ROW_LEN, end = start + ROW_LEN - 1;
		scenes.get(set).shotDocument.shots.push({
			id: s.id, startFrame: start, endFrame: end,
			cameraKeys: [{ id: "k0", frame: start, framing: s.cam ?? WIDE_CAM }],
			camera: { mode: "keys" },
		});
	});
	return { timeline, scenes: [...scenes.values()] };
}

const cafeChars = [
	{ id: "char-a", subject: "Katie", x: -1.1, y: 0, z: 0, rot: 90, scale: 1 },
	{ id: "char-b", subject: "Jacob", x: 1.1, y: 0, z: 0, rot: -90, scale: 1 },
	{ id: "lowvis-Eleve_1", subject: "", x: 0, y: 0, z: -0.6, rot: 0, scale: 1 },
];

// Without extras: both Jacob (enters S2) and Eleve_1 (unannounced) draw notes in wide S1.
const withoutExtras = buildEpisode(
	[
		{ id: "S1", set: "cafeteria", subject: "Katie", action: "Katie regarde autour d'elle." },
		{ id: "S2", set: "cafeteria", subject: "Jacob", action: "Jacob s'approche de Katie." },
	],
	{ cafeteria: { name: "Cafétéria" } },
	{ cafeteria: cafeChars },
);
const resBefore = presenceIssues(withoutExtras.timeline, withoutExtras.scenes);
assert.deepEqual(resBefore.fix, [], "without expectedPresent, fix is always empty");
assert.equal(resBefore.notes.length, 3, `expected Jacob S1 + Eleve_1 S1 + Eleve_1 S2: ${resBefore.notes.join(" | ")}`);
assert.ok(resBefore.notes.some((n) => /^S1 : Eleve_1 /.test(n)), "Eleve_1 flagged before declaring extras");
assert.ok(resBefore.notes.some((n) => /^S1 : Jacob /.test(n)), "Jacob flagged before entering in S2");

// With sets.cafeteria.extras: ["Élève 1, assis au fond"]: Eleve_1 produces 0 notes, Jacob still draws 1 note.
const withExtras = buildEpisode(
	[
		{ id: "S1", set: "cafeteria", subject: "Katie", action: "Katie regarde autour d'elle." },
		{ id: "S2", set: "cafeteria", subject: "Jacob", action: "Jacob s'approche de Katie." },
	],
	{ cafeteria: { name: "Cafétéria", extras: ["Élève 1, assis au fond"] } },
	{ cafeteria: cafeChars },
);
const resAfter = presenceIssues(withExtras.timeline, withExtras.scenes);
assert.deepEqual(resAfter.fix, []);
assert.equal(resAfter.notes.length, 1, `only Jacob S1 should remain: ${resAfter.notes.join(" | ")}`);
assert.match(resAfter.notes[0], /^S1 : Jacob est à l'image dans S1 \(5 images sur 5\) mais n'entre qu'en S2/);

// 5. Per-set scoping: Alice declared as extra in cafeteria is exempt there, but still flagged in couloir.
const scoped = buildEpisode(
	[
		{ id: "S1", set: "cafeteria", subject: "Katie", action: "Katie s'assoit." },
		{ id: "S2", set: "couloir", subject: "Katie", action: "Katie marche dans le couloir." },
		{ id: "S3", set: "couloir", subject: "Alice", action: "Alice entre dans le couloir." },
	],
	{
		cafeteria: { name: "Cafétéria", extras: "Alice, à une table du fond" },
		couloir: { name: "Couloir" },
	},
	{
		cafeteria: [
			{ id: "char-a", subject: "Katie", x: -0.9, y: 0, z: 0, rot: 90, scale: 1 },
			{ id: "char-c", subject: "Alice", x: 0.9, y: 0, z: 0, rot: -90, scale: 1 },
		],
		couloir: [
			{ id: "char-a", subject: "Katie", x: -0.9, y: 0, z: 0, rot: 90, scale: 1 },
			{ id: "char-c", subject: "Alice", x: 0.9, y: 0, z: 0, rot: -90, scale: 1 },
		],
	},
);
const scopedRes = presenceIssues(scoped.timeline, scoped.scenes);
assert.deepEqual(scopedRes.fix, []);
assert.equal(scopedRes.notes.length, 1, `Alice exempt in cafeteria S1, flagged in couloir S2: ${scopedRes.notes.join(" | ")}`);
assert.match(scopedRes.notes[0], /^S2 : Alice est à l'image dans S2 \(5 images sur 5\) mais n'entre qu'en S3/);

console.log("PASS verify-video-studio-p49");
