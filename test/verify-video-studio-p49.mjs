#!/usr/bin/env node
// Lot 5 (Présence B) — part 1: sets.<id>.extras (Piste 5), shots[].present resolution (inheritance, scene changes /
// visits, B-roll/insert inheritance, backwards compatibility without present, normalized accents & lowvis- names,
// entering/leaving facts for video_shot_scene), character vis track codec/literal roundtrip, and playback visibility
// (playTakeFrame + characterTakeShown on built-in & VRM rigs).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as THREE from "three";
import { encodeRawTrack, decodeRawTrack } from "../src/motion-v4/track/codec.js";
import { placedTake } from "../src/motion-v4/track/literal.js";
import { skeletonFor } from "../src/motion3/rigs/index.js";
import { characterTakeShown, playTakeFrame } from "../src/character-playback.js";
import { createEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { extraKeysForSet, isExtraCharacter, normalizeExtras } from "../bin/video-studio/presence-extras.mjs";
import { characterVisTrack, expectedPresentFor, presenceSummary, resolveSetPresence } from "../bin/video-studio/presence.mjs";
import { presenceIssues } from "../bin/video-studio/presence-check.mjs";
import { lookAngles } from "../bin/video-studio/framing.mjs";

const MID = { x: 0, y: 1.3, z: 0 };
const at = (pos, aim = MID, fovDeg = 42) => ({ pos, ...lookAngles(pos, aim), fovDeg });
const WIDE_CAM = at({ x: 0, y: 1.4, z: 4.8 });
const ROW_LEN = 24;

// 1. Extras normalization & matching (Piste 5): arrays, { name }, strings, accents, lowvis-, generic id rejection.
assert.deepEqual(normalizeExtras(null), []);
assert.deepEqual(
	normalizeExtras({ extras: ["Élève 1, assis au fond", "eleve_1", { name: "Serveuse, comptoir" }, "SERVEUSE"] }),
	["Élève 1", "Serveuse"],
);
assert.deepEqual(normalizeExtras({ extras: "Élève 1, au fond; Client 2\nclient-2" }), ["Élève 1", "Client 2"]);
const keys = extraKeysForSet({ sets: { cafeteria: { name: "Cafétéria", extras: ["Élève 1, au fond", "Serveuse"] } } }, "set-cafeteria");
assert.equal(isExtraCharacter({ id: "lowvis-Eleve_1", subject: "" }, keys), true, "lowvis-Eleve_1 matches Élève 1");
assert.equal(isExtraCharacter({ id: "char-1", subject: "Katie" }, keys), false);
assert.equal(isExtraCharacter({ id: "char-1", subject: "Katie" }, new Set(["char-1"])), false);

// 2. Codec & literal vis track roundtrip (Option 3b): omitted when all 1s, encoded when any 0, validated strictly.
const sk = skeletonFor("x-bot-tpose");
const F = 10, B = sk.names.length;
const rot = new Float32Array(F * B * 4), hips = new Float32Array(F * 3);
for (let f = 0; f < F; f++) {
	hips[f * 3 + 1] = 1;
	for (let b = 0; b < B; b++) rot[(f * B + b) * 4 + 3] = 1;
}
const allShown = encodeRawTrack({ rig: sk.model, frameCount: F, bones: sk.names, rot, hips, objects: {}, vis: new Uint8Array(F).fill(1) });
assert.equal(allShown.vis, undefined, "all-1 character vis is omitted for backwards compatibility");
const visArr = new Uint8Array([0, 0, 0, 1, 1, 1, 1, 0, 0, 0]);
const encVis = encodeRawTrack({ rig: sk.model, frameCount: F, bones: sk.names, rot, hips, objects: {}, vis: visArr });
assert.equal(typeof encVis.vis, "string", "character vis with 0s is encoded as base64");
const decVis = decodeRawTrack(encVis, sk);
assert.deepEqual([...decVis.vis], [...visArr], "decodeRawTrack restores exact character vis bytes");
const takeVis = placedTake(decVis, { position: [0, 0, 0], yaw: 0 });
assert.deepEqual([...takeVis.vis], [...visArr], "placedTake preserves character vis");
assert.throws(() => decodeRawTrack({ ...encVis, vis: Buffer.from([0, 1, 2, 1, 1, 1, 1, 0, 0, 0]).toString("base64") }, sk), /RAW_TRACK_INVALID/, "vis byte > 1 rejected");
assert.throws(() => decodeRawTrack({ ...encVis, vis: Buffer.from([0, 1]).toString("base64") }, sk), /RAW_TRACK_INVALID/, "short vis rejected");

// 3. Playback visibility: characterTakeShown + playTakeFrame toggles rig.visible (and restores on vis = 1).
assert.equal(characterTakeShown({ frameCount: F }, 2), true, "take without vis is always shown");
assert.equal(characterTakeShown(takeVis, 1), false, "frame 1 has vis 0");
assert.equal(characterTakeShown(takeVis, 4), true, "frame 4 has vis 1");
assert.equal(characterTakeShown(takeVis, 8), false, "frame 8 has vis 0");
const dummyRig = new THREE.Group();
dummyRig.visible = true;
playTakeFrame(dummyRig, takeVis, 1);
assert.equal(dummyRig.visible, false, "playTakeFrame hides rig on vis 0 frame");
playTakeFrame(dummyRig, takeVis, 4);
assert.equal(dummyRig.visible, true, "playTakeFrame shows rig again on vis 1 frame");
playTakeFrame(dummyRig, takeVis, 8);
assert.equal(dummyRig.visible, false, "playTakeFrame hides rig after exit");

// 4. video_plan (planEpisode) preserves shots[].present / appears / gone + backwards compatibility without present.
const root = mkdtempSync(join(tmpdir(), "cozyclay-p49-"));
try {
	createEpisode({
		rootDir: root, slug: "p49-ep", title: "Test Présence", lang: "fr", aspect: "9:16",
		script: ["Katie avance dans le couloir.", "Alice arrive enfin.", "On passe au salon.", "Retour au couloir sans Alice."],
	});
	await generateEpisodeVoice({ slug: "p49-ep", rootDir: root, mock: true });
	// 4a. Episode with shots[].present, inheritance across B-roll/insert, scene change, revisit, extras, appears/gone.
	const { episode } = createEpisode({
		rootDir: root, slug: "p49-ep", title: "Test Présence", lang: "fr", aspect: "9:16", overwrite: true,
		script: ["Katie avance seule.", "Un plan de coupe.", "Alice et Père arrivent.", "Salon rapide.", "Retour au couloir sans Alice."],
	});
	episode.sets = {
		couloir: { name: "Couloir", cast: ["Katie", "Alice", "Père"], extras: ["Élève 1, au fond"] },
		salon: { name: "Salon", cast: ["Katie"] },
	};
	episode.shots = [
		{ id: "S1", set: "couloir", size: "WS", view: "front", subject: "Katie", action: "Katie marche.", present: ["Katie"] },
		{ id: "S2", set: "couloir", kind: "insert", size: "ECU", focus: "téléphone" }, // inherits S1 present: ["Katie"]
		{ id: "S3", set: "couloir", size: "MS", view: "34l", subject: "Alice", action: "Alice arrive.", present: ["Katie", "Alice", "Père"], appears: ["flaque_jus"] },
		{ id: "S4", set: "salon", size: "WS", view: "front", subject: "Katie", action: "Katie respire." }, // no present in salon -> backwards compat (all cast)
		{ id: "S5", set: "couloir", size: "WS", view: "34r", subject: "Katie", action: "Katie reste.", present: ["Katie"], gone: ["flaque_jus"] },
	];
	episode.edit = [
		{ at: "start", shot: "S1" },
		{ at: "s:1.2", shot: "S2" },
		{ at: "s:2.4", shot: "S3" },
		{ at: "s:3.6", shot: "S4" },
		{ at: "s:4.8", shot: "S5" },
	];
	const { writeEpisode } = await import("../bin/video-studio/episode.mjs");
	writeEpisode("p49-ep", episode, { rootDir: root });
	const { timeline } = planEpisode({ slug: "p49-ep", rootDir: root });

	assert.deepEqual(timeline.shots.find((s) => s.id === "S1").present, ["Katie"], "planEpisode keeps shots[].present");
	assert.equal(timeline.shots.find((s) => s.id === "S2").present, undefined, "planEpisode keeps omitted present undefined for inheritance");
	assert.deepEqual(timeline.shots.find((s) => s.id === "S3").appears, ["flaque_jus"], "planEpisode keeps shots[].appears");
	assert.deepEqual(timeline.shots.find((s) => s.id === "S5").gone, ["flaque_jus"], "planEpisode keeps shots[].gone");

	const couloir = resolveSetPresence(timeline, "couloir");
	assert.equal(couloir.hasExplicit, true, "couloir has explicit presence");
	assert.deepEqual([...couloir.byShot.get("S1").presentKeys].sort(), ["eleve-1", "katie"], "S1 includes Katie + extra Élève 1");
	assert.deepEqual([...couloir.byShot.get("S2").presentKeys].sort(), ["eleve-1", "katie"], "S2 insert inherits S1 presence");
	assert.deepEqual([...couloir.byShot.get("S3").presentKeys].sort(), ["alice", "eleve-1", "katie", "pere"], "S3 adds Alice and Père");
	assert.deepEqual(couloir.byShot.get("S3").entering.sort(), ["Alice", "Père"], "S3 detects entering characters");
	assert.deepEqual(couloir.byShot.get("S5").leaving.sort(), ["Alice", "Père"], "S5 after scene change detects Alice & Père leaving");
	assert.equal(couloir.byShot.get("S1").objectVis.get("flaque-jus"), 0, "appears object is hidden before S3");
	assert.equal(couloir.byShot.get("S3").objectVis.get("flaque-jus"), 1, "appears object is shown at S3");
	assert.equal(couloir.byShot.get("S5").objectVis.get("flaque-jus"), 0, "gone object is hidden at S5");

	// Backwards compatibility: salon has NO present declared -> expectedPresentFor returns null.
	const salon = resolveSetPresence(timeline, "salon");
	assert.equal(salon.hasExplicit, false, "set without present stays non-explicit");
	assert.equal(expectedPresentFor(timeline, "salon"), null, "legacy set without present returns null expectedPresentFor");
	assert.ok(expectedPresentFor(timeline, "couloir") instanceof Map, "explicit set returns Map expectedPresentFor");

	// video_shot_scene presence summary text
	const chars = [
		{ id: "char-k", subject: "Katie" },
		{ id: "char-a", subject: "Alice" },
		{ id: "lowvis-P_re", subject: "Père" },
		{ id: "lowvis-Eleve_1", subject: "" },
	];
	const sum3 = presenceSummary(timeline, "S3", chars);
	assert.match(sum3.presenceText, /Présents dans ce plan :.*Katie.*Alice/, "presenceText lists present cast");
	assert.match(sum3.presenceText, /entre ici :.*Alice/i, "presenceText lists entering cast");
	const sum5 = presenceSummary(timeline, "S5", chars);
	assert.match(sum5.presenceText, /absents :.*Alice/i, "presenceText lists absent cast");
	assert.match(sum5.presenceText, /sort ici :.*Alice/i, "presenceText lists leaving cast");

	// characterVisTrack: extras NEVER hidden, absent characters get 0 on S1/S2/S5 and 1 on S3, accents & lowvis- matched.
	const mockScene = {
		id: "set-couloir", name: "Couloir",
		stage: { characters: chars },
		shotDocument: {
			frameCount: 96,
			shots: [
				{ id: "S1", startFrame: 0, endFrame: 23 },
				{ id: "S2", startFrame: 24, endFrame: 47 },
				{ id: "S3", startFrame: 48, endFrame: 71 },
				{ id: "S5", startFrame: 72, endFrame: 95 },
			],
		},
	};
	assert.equal(characterVisTrack(timeline, mockScene, chars[0], 96), null, "always-present Katie needs no vis track");
	assert.equal(characterVisTrack(timeline, mockScene, chars[3], 96), null, "extra Élève 1 is never hidden");
	const aliceVis = characterVisTrack(timeline, mockScene, chars[1], 96);
	assert.ok(aliceVis instanceof Uint8Array && aliceVis.length === 96);
	assert.equal(aliceVis[10], 0, "Alice hidden on S1");
	assert.equal(aliceVis[30], 0, "Alice hidden on S2 insert (inherited)");
	assert.equal(aliceVis[60], 1, "Alice shown on S3");
	assert.equal(aliceVis[80], 0, "Alice hidden on S5 revisit");
	const pereVis = characterVisTrack(timeline, mockScene, chars[2], 96);
	assert.equal(pereVis[10], 0, "Père hidden on S1 (accent + lowvis- matched)");
	assert.equal(pereVis[60], 1, "Père shown on S3");

	// 5. Extras exemption in presenceIssues (Piste 5 preserved in heuristic mode too).
	const legacyTl = {
		sets: { cafeteria: { name: "Cafétéria", extras: ["Élève 1, au fond"] } },
		shots: [
			{ id: "S1", set: "cafeteria", size: "WS", view: "front", subject: "Katie", action: "Katie regarde." },
			{ id: "S2", set: "cafeteria", size: "WS", view: "front", subject: "Jacob", action: "Jacob arrive." },
		],
	};
	const legacyScene = {
		id: "set-cafeteria", name: "Cafétéria", objects: [],
		stage: {
			sensorId: "fullFrame", shotAspect: "16:9",
			characters: [
				{ id: "char-a", subject: "Katie", x: -1.1, y: 0, z: 0, rot: 90, scale: 1 },
				{ id: "char-b", subject: "Jacob", x: 1.1, y: 0, z: 0, rot: -90, scale: 1 },
				{ id: "lowvis-Eleve_1", subject: "", x: 0, y: 0, z: -0.6, rot: 0, scale: 1 },
			],
		},
		shotDocument: {
			shots: [
				{ id: "S1", startFrame: 0, endFrame: ROW_LEN - 1, cameraKeys: [{ id: "k0", frame: 0, framing: WIDE_CAM }], camera: { mode: "keys" } },
				{ id: "S2", startFrame: ROW_LEN, endFrame: ROW_LEN * 2 - 1, cameraKeys: [{ id: "k0", frame: ROW_LEN, framing: WIDE_CAM }], camera: { mode: "keys" } },
			],
		},
	};
	const legacyRes = presenceIssues(legacyTl, [legacyScene]);
	assert.deepEqual(legacyRes.fix, [], "legacy plan without present emits 0 blocking fixes");
	assert.equal(legacyRes.notes.length, 1, `only Jacob S1 note (extra Eleve_1 exempt): ${legacyRes.notes.join(" | ")}`);
} finally {
	rmSync(root, { recursive: true, force: true });
}

console.log("PASS verify-video-studio-p49");
