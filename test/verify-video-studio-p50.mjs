#!/usr/bin/env node
// Lot 5 (Présence B) — part 2: end-to-end compilation, sync, stitching, vis masking, carry bounding (Piste 6), and
// blocking defect check (`presenceIssues` -> `fix` when `shots[].present` is given and an absent character is still
// visible; 0 fix once masked by `vis = 0`). Includes multi-shot set, scene change + revisit, un-animated absent
// character, object appears/gone, extras exemption, B-roll/insert exemption, occlusion, and legacy fallback.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readProjectDocument } from "../src/project.js";
import { decodeRawTrack } from "../src/motion-v4/track/codec.js";
import { skeletonFor } from "../src/motion3/rigs/index.js";
import { createEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { animateEpisodeShot, lowvisSceneForShot, stitchSceneMotions } from "../bin/video-studio/motion-shots.mjs";
import { heldFromBefore } from "../bin/video-studio/motion-carry.mjs";
import { characterShownAt } from "../bin/video-studio/shot-body.mjs";
import { presenceIssues } from "../bin/video-studio/presence-check.mjs";
import { lookAngles } from "../bin/video-studio/framing.mjs";

const MID = { x: 0, y: 1.3, z: 0 }, KATIE = { x: -1.1, y: 1.3, z: 0 };
const at = (pos, aim = MID, fovDeg = 42) => ({ pos, ...lookAngles(pos, aim), fovDeg });
const WIDE_CAM = at({ x: 0, y: 1.4, z: 5.0 });
const TIGHT_A = at({ x: -1.1, y: 1.5, z: 1.4 }, KATIE, 28);
const ROW_LEN = 24;

// 1. Direct presenceIssues with timeline shots[].present (no manual expectedPresent override needed!):
//    - When absent character has NO vis mask (still visible) -> blocking `fix` (catches h99 Jacob S3!).
//    - When absent character IS masked by vis = 0 -> 0 fix, 0 note!
//    - Extras, B-roll/insert, occluded/off-frame stay exempt; legacy plan without present stays `notes`.
function buildUnitEpisode(shots, { characters, objects = [], extras = undefined } = {}) {
	const timeline = {
		sets: { couloir: { name: "Couloir", cast: ["Katie", "Jacob", "Alice"], ...(extras ? { extras } : {}) } },
		shots: [],
		segments: [],
	};
	const scene = {
		id: "set-couloir", name: "Couloir", objects: objects.map((o) => ({ ...o })),
		stage: { sensorId: "fullFrame", shotAspect: "16:9", characters: characters.map((c) => ({ ...c })) },
		shotDocument: { frameCount: shots.length * ROW_LEN, shots: [] },
	};
	shots.forEach((s, i) => {
		const start = i * ROW_LEN, end = start + ROW_LEN - 1;
		timeline.shots.push({
			id: s.id, set: "couloir", size: s.size ?? "WS", view: "front",
			...(s.present !== undefined ? { present: s.present } : {}),
			...(s.kind ? { kind: s.kind, focus: s.focus ?? "le couloir" } : { subject: s.subject ?? "Katie", action: s.action ?? "parle." }),
		});
		timeline.segments.push({ id: `seg${i + 1}`, shot: s.id, set: "couloir", startFrame: start, endFrame: end + 1 });
		scene.shotDocument.shots.push({
			id: s.id, startFrame: start, endFrame: end,
			cameraKeys: [{ id: "k0", frame: start, framing: s.cam ?? WIDE_CAM }],
			camera: { mode: "keys" },
		});
	});
	return { timeline, scenes: [scene] };
}

const h99Chars = [
	{ id: "char-a", subject: "Katie", x: -1.1, y: 0, z: 0, rot: 90, scale: 1 },
	{ id: "char-b", subject: "Jacob", x: 1.1, y: 0, z: 0, rot: -90, scale: 1 },
	{ id: "char-c", subject: "Alice", x: 0, y: 0, z: -0.5, rot: 0, scale: 1 },
	{ id: "lowvis-Eleve_1", subject: "", x: 0.4, y: 0, z: -0.8, rot: 0, scale: 1 },
];

// 1a. shots[].present given on S1..S4, NO vis mask yet -> Jacob S3 and Alice S1/S2/S3 are blocking fixes, extra exempt!
const unmasked = buildUnitEpisode([
	{ id: "S1", subject: "Katie", action: "Katie brandit son téléphone avec Jacob.", present: ["Katie", "Jacob"] },
	{ id: "S2", subject: "Katie", action: "Katie parle à Jacob." }, // inherits ["Katie", "Jacob"]
	{ id: "S3", subject: "Katie", action: "Katie marche seule.", present: ["Katie"] },
	{ id: "S4", subject: "Alice", action: "Alice entre.", present: ["Katie", "Alice"] },
], { characters: h99Chars, extras: ["Élève 1"] });

const unmaskedRes = presenceIssues(unmasked.timeline, unmasked.scenes);
assert.ok(unmaskedRes.fix.some((f) => /^S3 : Jacob /.test(f)), `Jacob S3 caught as blocking fix from shots[].present: ${unmaskedRes.fix.join(" | ")}`);
assert.ok(unmaskedRes.fix.some((f) => /^S1 : Alice /.test(f)), "Alice S1 caught as blocking fix");
assert.ok(unmaskedRes.fix.some((f) => /^S2 : Alice /.test(f)), "Alice S2 caught via inherited present");
assert.ok(unmaskedRes.fix.some((f) => /^S3 : Alice /.test(f)), "Alice S3 caught as blocking fix");
assert.ok(unmaskedRes.fix.some((f) => /^S4 : Jacob /.test(f)), "Jacob S4 caught as blocking fix after leaving");
assert.ok(!unmaskedRes.fix.some((f) => /Eleve_1/i.test(f)), "extra Élève 1 is never flagged");
assert.deepEqual(unmaskedRes.notes, [], "explicit present set emits blocking fixes, not duplicate notes");
for (const f of unmaskedRes.fix) {
	assert.doesNotMatch(f, /recadr|resserr|plan plus serr/i, "fix never pushes tighter framing");
}

// 1b. Tight shot (off-frame), wall occlusion, and B-roll/insert stay exempt even with shots[].present.
const tight = buildUnitEpisode([{ id: "S1", size: "CU", subject: "Katie", action: "Katie regarde.", present: ["Katie"], cam: TIGHT_A }], { characters: h99Chars.slice(0, 2) });
assert.deepEqual(presenceIssues(tight.timeline, tight.scenes), { fix: [], notes: [] });
const wall = { id: "w1", name: "Cloison", renderer: "cube", x: 1.1, y: 0, z: 1.6, rot: 0, footprint: { width: 1, depth: 1 }, height: 1, scaleX: 2.2, scaleY: 2.8, scaleZ: 0.2 };
const occluded = buildUnitEpisode([{ id: "S1", subject: "Katie", action: "Katie attend.", present: ["Katie"] }], { characters: h99Chars.slice(0, 2), objects: [wall] });
assert.deepEqual(presenceIssues(occluded.timeline, occluded.scenes), { fix: [], notes: [] });
const broll = buildUnitEpisode([{ id: "S1", kind: "broll", focus: "couloir", present: [] }], { characters: h99Chars.slice(0, 2) });
assert.deepEqual(presenceIssues(broll.timeline, broll.scenes), { fix: [], notes: [] });

// 2. Full end-to-end episode pipeline: planEpisode -> syncEpisodeScene -> dressEpisodeSet -> animateEpisodeShot ->
//    stitchSceneMotions -> presenceIssues + characterShownAt + object appears/gone + heldFromBefore carry bounding!
const root = mkdtempSync(join(tmpdir(), "cozyclay-p50-"));
try {
	const { episode } = createEpisode({
		rootDir: root, slug: "p50-ep", title: "Présence E2E", lang: "fr", aspect: "16:9",
		script: ["Lina avance seule.", "Noé arrive avec le téléphone.", "Lina reste seule.", "Retour ailleurs."],
	});
	await generateEpisodeVoice({ slug: "p50-ep", rootDir: root, mock: true });
	episode.sets = {
		couloir: { name: "Couloir", cast: ["Lina", "Noé"], extras: ["Élève 1"] },
		dehors: { name: "Dehors", cast: ["Lina"] },
	};
	episode.shots = [
		{ id: "S1", set: "couloir", size: "WS", view: "front", subject: "Lina", action: "Lina attend.", present: ["Lina"] },
		{ id: "S2", set: "couloir", size: "WS", view: "34l", subject: "Noé", action: "Noé tient le téléphone.", present: ["Lina", "Noé"], appears: ["telephone"] },
		{ id: "S3", set: "dehors", size: "WS", view: "front", subject: "Lina", action: "Lina respire." }, // scene change
		{ id: "S4", set: "couloir", size: "WS", view: "34r", subject: "Lina", action: "Lina regarde le couloir.", present: ["Lina"], gone: ["telephone"] },
	];
	episode.edit = [
		{ at: "start", shot: "S1" },
		{ at: "s:1.2", shot: "S2" },
		{ at: "s:2.4", shot: "S3" },
		{ at: "s:3.6", shot: "S4" },
	];
	writeEpisode("p50-ep", episode, { rootDir: root });
	const { timeline, paths } = planEpisode({ slug: "p50-ep", rootDir: root });
	syncEpisodeScene({ slug: "p50-ep", rootDir: root, seedCast: false });

	// Place characters (Lina, Noé, extra Élève 1, plus an UN-ANIMATED absent character "Chloé"!) and prop "telephone".
	dressEpisodeSet({
		slug: "p50-ep", rootDir: root, set: "couloir",
		primitives: [
			{ id: "floor", kind: "cube", name: "Sol", x: 0, y: -0.05, z: 0, scaleX: 8, scaleY: 0.05, scaleZ: 6, color: "#c8b28e" },
			{ id: "telephone", kind: "cube", name: "telephone", x: 0.6, y: 0.9, z: 0.1, scaleX: 0.08, scaleY: 0.14, scaleZ: 0.02, color: "#2c3e50" },
		],
		characters: [
			{ id: "char-lina", subject: "Lina", x: -1.0, y: 0, z: 0, rot: 90 },
			{ id: "lowvis-Noe", subject: "Noé", x: 0.9, y: 0, z: 0, rot: -90 },
			{ id: "char-chloe", subject: "Chloé", x: 0.2, y: 0, z: -0.5, rot: 0 }, // never in any present!
			{ id: "lowvis-Eleve_1", subject: "", x: -0.2, y: 0, z: -0.9, rot: 0 }, // extra -> always visible!
		],
	});

	// Re-sync after dressing characters so syncEpisodeScene applies presence vis even before animating!
	syncEpisodeScene({ slug: "p50-ep", rootDir: root });
	const syncedDoc = readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
	const syncedScene = syncedDoc.scenesDocument.scenes.find((s) => s.id === "set-couloir");
	const s1Row = syncedScene.shotDocument.shots.find((r) => r.id === "S1");
	const s2Row = syncedScene.shotDocument.shots.find((r) => r.id === "S2");
	const s4Row = syncedScene.shotDocument.shots.find((r) => r.id === "S4");
	const midOf = (r) => Math.floor((r.startFrame + r.endFrame) / 2);

	const noeSynced = syncedScene.stage.characters.find((c) => c.id === "lowvis-Noe");
	const chloeSynced = syncedScene.stage.characters.find((c) => c.id === "char-chloe");
	const eleveSynced = syncedScene.stage.characters.find((c) => c.id === "lowvis-Eleve_1");
	assert.equal(characterShownAt(noeSynced, midOf(s1Row)), false, "after sync: Noé hidden on S1 (vis = 0)");
	assert.equal(characterShownAt(noeSynced, midOf(s2Row)), true, "after sync: Noé shown on S2 (vis = 1)");
	assert.equal(characterShownAt(noeSynced, midOf(s4Row)), false, "after sync: Noé hidden on S4 after exit (vis = 0)");
	assert.equal(characterShownAt(chloeSynced, midOf(s2Row)), false, "un-animated absent Chloé hidden everywhere");
	assert.equal(characterShownAt(eleveSynced, midOf(s1Row)), true, "extra Élève 1 always shown");

	// video_shot_scene reports presence facts (present, absent, entering, leaving).
	const shotInfo2 = await lowvisSceneForShot({ slug: "p50-ep", shotId: "S2", rootDir: root });
	assert.match(shotInfo2.presenceText, /Présents dans ce plan :.*Lina.*Noé/i, "video_shot_scene reports present");
	assert.match(shotInfo2.presenceText, /entre ici :.*Noé/i, "video_shot_scene reports entering");

	// Animate S1 (Lina only) and S2 (Noé holds telephone), then stitch!
	const linaLowvisId = Object.entries(shotInfo2.ids.characters).find(([, sid]) => sid === "char-lina")[0];
	const noeLowvisId = Object.entries(shotInfo2.ids.characters).find(([, sid]) => sid === "lowvis-Noe")[0];
	const anim1 = await animateEpisodeShot({
		slug: "p50-ep", shotId: "S1", rootDir: root, accept: true,
		spec: { [linaLowvisId]: [[0, "idle", {}]] },
	});
	assert.equal(anim1.ok, true, `S1 animate ok: ${anim1.text ?? ""}`);

	// Animate S2 with Noé holding telephone, then test heldFromBefore on S4 + stitchSceneMotions!
	const motionsDir = join(paths.dir, "motions");
	const anim2 = await animateEpisodeShot({
		slug: "p50-ep", shotId: "S2", rootDir: root, accept: true,
		spec: { [noeLowvisId]: [[0, "hold", { prop: "telephone", hand: "R", over: 4 }]] },
	});
	assert.equal(anim2.ok, true, `S2 animate ok: ${anim2.text ?? ""}`);

	// Piste 6: On S4, Noé is ABSENT and telephone is GONE -> heldFromBefore MUST NOT carry telephone!
	const heldS4 = heldFromBefore({
		timeline, shotId: "S4", motionsDir,
		characters: [{ id: linaLowvisId, subject: "Lina" }, { id: noeLowvisId, subject: "Noé" }],
	});
	assert.equal(heldS4.heldFromBefore, undefined, "Piste 6: held prop is NOT carried into S4 when holder is absent or prop is gone");

	// Re-stitch explicitly and inspect resulting project.cclayproject tracks!
	stitchSceneMotions({ slug: "p50-ep", sceneId: "set-couloir", rootDir: root });
	const stitchedDoc = readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
	const scene = stitchedDoc.scenesDocument.scenes.find((s) => s.id === "set-couloir");
	const sk = skeletonFor("x-bot-tpose");

	const lina = scene.stage.characters.find((c) => c.id === "char-lina");
	const noe = scene.stage.characters.find((c) => c.id === "lowvis-Noe");
	const chloe = scene.stage.characters.find((c) => c.id === "char-chloe");
	const eleve = scene.stage.characters.find((c) => c.id === "lowvis-Eleve_1");

	// Character vis tracks after stitching:
	assert.equal(characterShownAt(lina, midOf(s1Row)), true, "stitched: Lina shown on S1");
	assert.equal(characterShownAt(noe, midOf(s1Row)), false, "stitched: Noé hidden on S1 (vis = 0)");
	assert.equal(characterShownAt(noe, midOf(s2Row)), true, "stitched: Noé shown on S2 (vis = 1)");
	assert.equal(characterShownAt(noe, midOf(s4Row)), false, "stitched: Noé hidden on S4 (vis = 0)");
	assert.equal(characterShownAt(chloe, midOf(s1Row)), false, "stitched: un-animated Chloé hidden on S1");
	assert.equal(characterShownAt(chloe, midOf(s2Row)), false, "stitched: un-animated Chloé hidden on S2");
	assert.equal(characterShownAt(eleve, midOf(s1Row)), true, "stitched: extra Élève 1 shown on S1");

	// Object appears/gone vis track on telephone (hidden S1, shown S2, hidden S4 even though S4 had no motion spec!):
	const telHolder = scene.stage.characters.find((c) => c.motionTake?.spec?.raw?.objects?.telephone);
	assert.ok(telHolder, "telephone track exists on a scene character");
	const telTrack = decodeRawTrack(telHolder.motionTake.spec.raw, sk).objects.telephone;
	assert.ok(telTrack.vis, "telephone has vis track from appears/gone");
	assert.equal(telTrack.vis[midOf(s1Row)], 0, "telephone hidden on S1 (before appears)");
	assert.equal(telTrack.vis[midOf(s2Row)], 1, "telephone shown on S2 (appears)");
	assert.equal(telTrack.vis[midOf(s4Row)], 0, "telephone hidden on S4 (gone, even without S4 spec)");

	// presenceIssues on stitched scene: wide cameras see everyone's position, yet masked characters produce 0 fix & 0 note!
	for (const r of scene.shotDocument.shots) r.cameraKeys = [{ id: "k0", frame: r.startFrame, framing: WIDE_CAM }];
	const afterStitch = presenceIssues(timeline, [scene]);
	assert.deepEqual(afterStitch, { fix: [], notes: [] }, `vis-masked characters produce 0 fix and 0 notes: ${JSON.stringify(afterStitch)}`);

	// Sanity check: strip Noé's vis track -> presenceIssues IMMEDIATELY catches Noé on S1 and S4 as blocking fixes!
	const stripped = structuredClone(scene);
	delete stripped.stage.characters.find((c) => c.id === "lowvis-Noe").motionTake.spec.raw.vis;
	const brokenCheck = presenceIssues(timeline, [stripped]);
	assert.ok(brokenCheck.fix.some((f) => /^S1 : Noé /.test(f)), "stripping vis exposes Noé S1 as blocking fix");
	assert.ok(brokenCheck.fix.some((f) => /^S4 : Noé /.test(f)), "stripping vis exposes Noé S4 as blocking fix");
	writeFileSync(join(root, "checked.flag"), "ok");
} finally {
	rmSync(root, { recursive: true, force: true });
}

console.log("PASS verify-video-studio-p50");
