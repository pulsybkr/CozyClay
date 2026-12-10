#!/usr/bin/env node
// An object held at the end of a shot stays in the hand in the next shot of the same set (motion-carry.mjs): before a
// shot is compiled, the shot before it in the edit of that set with an installed motion is read; an object its spec
// leaves in a hand, that the new spec does not name, is held again from frame 0 by the same hand ([0, "hold", ...] first
// in the holder's actions, the hand starting where that shot's last pose left it), and the answer says so (carried).
// Without it the object stands at the set's place in the second shot (here: in the way of the walk, refused, or left
// behind). video_shot_scene names it first (heldFromBefore). A spec that names the object (a release) is compiled as
// written; a holder that does not act in the shot or is not in its scene carries nothing. And the gate's refusal for a
// body inside an object it holds tells to pose the hand clear of the body, not to sit on it (inside-held.mjs).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { INDEX as J, JOINT_COUNT } from "../src/lowvis/rig17.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";
import { carryHolds } from "../bin/video-studio/motion-carry.mjs";
import { refusals } from "../bin/video-studio/motion-gate.mjs";
import { heldOn } from "../src/lowvis/pi/inside-held.mjs";

// 1. heldOn and carryHolds on their own
const held = heldOn({ a: [[0, "hold", { prop: "mug" }], [5, "carry", { prop: "box" }], [9, "release", { prop: "box", hand: "L" }]], b: [[2, "hold", { prop: "pen", hand: "L" }], [6, "place", { prop: "pen", over: 4 }]] });
assert.deepEqual(Object.fromEntries(held), { mug: { who: "a", hand: "R", from: 0 }, box: { who: "a", hand: "R", from: 5 } }, "a place lets go after its over; a release of one hand of two keeps the other");
assert.equal(heldOn({ a: [[0, "hold", { prop: "mug" }], [8, "release", { prop: "mug" }]] }, 7).get("mug")?.who, "a", "still held before the release");
assert.deepEqual([9, 10].map((f) => heldOn({ b: [[2, "hold", { prop: "pen", hand: "L" }], [6, "place", { prop: "pen", over: 4 }]] }, f).get("pen")?.hand), ["L", undefined], "a place lets go on its frame plus its over");
const H = [{ prop: "mug", who: "a", hand: "R", from: "S1", at: { R: [-0.2, 0.3, 0.3] } }], here = { characters: [{ id: "a" }] };
assert.deepEqual(carryHolds({ a: [[0, "walk", { to: [0, 1] }]] }, H, here).spec.a.slice(0, 2), [[0, "hold", { prop: "mug", hand: "R", over: 0 }], [0, "pose", { R: [-0.2, 0.3, 0.3], over: 0 }]]);
assert.equal(carryHolds({ a: [[0, "pose", { R: [0, 0.4, 0.4], over: 0 }]] }, H, here).carried[0].pose, false, "a hand the spec poses at once on frame 0 is left to it");
for (const [why, spec, scene] of [["a release", { a: [[4, "release", { prop: "mug" }]] }, here], ["a key of the object", { a: [[0, "idle", {}]], mug: [[0, "hide", {}]] }, here], ["a place by another", { a: [[0, "idle", {}]], b: [[0, "place", { prop: "mug", at: [0, 0, 0] }]] }, here], ["the holder does not act", { b: [[0, "idle", {}]] }, here], ["the holder is not in the scene", { a: [[0, "idle", {}]] }, { characters: [{ id: "b" }] }]]) {
	const r = carryHolds(spec, H, scene);
	assert.equal(r.carried, undefined, why);
	assert.equal(r.spec, spec, `${why}: compiled as written`);
}

// 2. The gate's text for a body inside an object it holds (the S01 case of a real episode: a bouquet taken at frame 0 by a
//    hand at rest, the pose that raises it blending over 16 frames: the bouquet through the thigh on f0-f4)
const row = { key: "inside:theo>bouquet", who: "theo", prop: "bouquet", value: 64.2, frame: 2, note: "deepest part: RightUpLeg; deeper than 23.6 mm on 5 frames, from f0 to f4", inst: [{ a: 0, b: 4, frame: 2, value: 64.2 }] };
const kneel = { theo: [[0, "kneel", { over: 16 }], [0, "hold", { prop: "bouquet", hand: "R", over: 0 }], [0, "pose", { R: [-0.18, 0.32, 0.44], over: 16 }]] };
const [inside] = refusals({ rows: [row], spec: kneel });
assert.equal(inside.kind, "inside");
assert.equal(inside.held, "R");
assert.doesNotMatch(inside.text, /sit/, "no seat for an object in the hand");
assert.match(inside.text, /^theo's body is 64 mm inside bouquet, which theo holds in its R hand on those frames \(deepest part: RightUpLeg; .*from f0 to f4\): the held object goes through the body\. Pose the holding hand clear of the body at once from the hold's frame, \[0, "pose", \{R: \[-0\.18,0\.32,0\.44\], over: 0\}\] \(where the pose at f0 sends it over 16 frames, from a hand at rest along the thigh\), before any pose that moves it, or hold it further from the body on f0 to f4\.$/);
const notHeld = refusals({ rows: [row], spec: { theo: [[0, "kneel", {}]] } })[0].text;
assert.doesNotMatch(notHeld, /To sit on it/, "not held small object (bouquet): never advises sitting on it");
assert.match(notHeld, /Move bouquet aside.*hold/, "not held small object: advises moving or holding it");
assert.match(refusals({ rows: [{ ...row, key: "inside:theo>chair", prop: "chair" }], spec: { theo: [[0, "kneel", {}]] } })[0].text, /To sit on it: \[<frame>, "sit", \{on: "chair"\}\]/, "not held seat: the seat advice stays");
assert.match(refusals({ rows: [row], spec: { theo: [[0, "hold", { prop: "bouquet", hand: "both" }]] } })[0].text, /\[0, "pose", \{L: \[x, y, z\], R: \[x, y, z\], over: 0\}\] \(a point of the body frame/, "two hands, no pose after the hold");

// 3. Through video_animate_shot on two shots of one set
const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p39-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json");
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
const slug = "p39-carry";
const ROW = { rotX: 0, rotZ: 0, path: null, parent: null, attach: null, hidden: false, footprint: { width: 1, depth: 1 }, height: 1, supportY: 1 };
// the mug stands on a stool 0.45 m in front of the character, in the way of the walk of shot 2
const MUG = { ...ROW, id: "cube-2", name: "Mug", renderer: "cube", x: 0.3, y: 0.9, z: 0.45, rot: 0, scaleX: 0.08, scaleY: 0.1, scaleZ: 0.08 };
/** The world distance (m) from the right wrist to the mug's centre on each frame of the shot's last compiled clip. */
const wristToMug = (paths, shotId) => {
	const clip = JSON.parse(readFileSync(join(paths.dir, "motions", shotId, "clip.json"), "utf8")), c = clip.characters[0], m = clip.props.find((p) => p.id === "Mug");
	return Array.from({ length: clip.frameCount }, (_, f) => {
		const i = (f * JOINT_COUNT + J.RightHand) * 3, k = m.pos.length === 3 ? 0 : f * 3;
		return Math.hypot(c.pos[i] - m.pos[k], c.pos[i + 1] - m.pos[k + 1], c.pos[i + 2] - m.pos[k + 2]);
	});
};
try {
	createEpisode({ rootDir: tmpRoot, slug, title: "Tasse", lang: "fr", aspect: "9:16", script: ["Il prend sa tasse.", "Il marche avec."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	episode.shots = [{ id: "S1", set: "salon", size: "MS", view: "front", move: "static", action: "Character takes the mug" }, { id: "S2", set: "salon", size: "MS", view: "front", move: "static", action: "Character walks" }];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "marche", shot: "S2" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const project = readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
	project.scenesDocument.scenes[0].objects = [...(project.scenesDocument.scenes[0].objects ?? []), MUG];
	writeFileSync(paths.projectFile, `${JSON.stringify(createProjectDocument({ ...project, name: "p39", savedAt: Date.now() }), null, 2)}\n`);
	const first = await lowvisSceneForShot({ slug, shotId: "S1", rootDir: tmpRoot });
	assert.equal(first.heldFromBefore, undefined, "the first shot has nothing in hand from before");
	const who = first.scene.characters[0].id, scene = { ...first.scene, characters: first.scene.characters.map((c) => ({ ...c, at: [0.3, 0], heading: 0 })) };

	const s1 = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene, spec: { [who]: [[0, "hold", { prop: "Mug", hand: "R", over: 0 }], [0, "pose", { R: [-0.2, 0.35, 0.3], over: 0 }]] } });
	assert.equal(s1.ok, true, s1.text);
	assert.equal(s1.carried, undefined);
	const end1 = wristToMug(paths, "S1").at(-1);
	assert.ok(end1 < 0.12, `S1 ends with the mug at the wrist (${end1.toFixed(3)} m)`);

	const told = await lowvisSceneForShot({ slug, shotId: "S2", rootDir: tmpRoot });
	assert.deepEqual(told.heldFromBefore, [{ prop: "Mug", who, hand: "R", from: "S1", at: { R: [-0.2, 0.35, 0.3] } }]);
	assert.match(told.heldText, new RegExp(`^In hand from the shot before: Mug in ${who}'s R hand at the end of S1\\. A spec that does not name it keeps it there from frame 0 without repeating the hold .*"release", \\{prop\\}\\] lets go\\.$`));

	// shot 2 walks and does not name the mug: kept in the hand from frame 0 over the walk
	const walk = { [who]: [[0, "walk", { to: [0.3, 1.2] }]] };
	const s2 = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene, spec: walk });
	assert.equal(s2.ok, true, s2.text);
	assert.deepEqual(s2.carried, [{ prop: "Mug", who, hand: "R", from: "S1", pose: true }]);
	assert.match(s2.carriedText, new RegExp(`^Kept in hand from the shot before: Mug in ${who}'s R hand \\(from S1, the hand starting where it was\\): \\[0, "hold", \\{prop, hand, over: 0\\}\\] was added first in the holder's actions\\. Release it to let go\\.$`));
	assert.deepEqual(s2.objects, ["cube-2"], "shot 2's take moves the mug");
	const d2 = wristToMug(paths, "S2");
	assert.ok(d2.every((d) => Math.abs(d - end1) < 0.02), `the mug stays at the wrist over shot 2 as at the end of shot 1 (${end1.toFixed(3)} m): ${Math.min(...d2).toFixed(3)}..${Math.max(...d2).toFixed(3)} m`);
	const record = JSON.parse(readFileSync(join(paths.dir, "motions", "S2.json"), "utf8"));
	assert.deepEqual(record.spec[who].slice(0, 2), [[0, "hold", { prop: "Mug", hand: "R", over: 0 }], [0, "pose", { R: [-0.2, 0.35, 0.3], over: 0 }]], "the record keeps the spec as compiled");

	// a release written in shot 2: compiled as written, nothing carried; the mug stays at the set's place
	const released = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene, spec: { [who]: [[0, "idle", {}], [10, "release", { prop: "Mug" }]] }, install: false });
	assert.equal(released.carried, undefined, released.text);
	assert.ok(wristToMug(paths, "S2").every((d) => d > 0.3), "not taken: the mug stands at the set's place");
	// the holder is not in shot 2's scene: nothing carried
	const gone = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene: { ...scene, characters: [] }, spec: {}, install: false });
	assert.equal(gone.carried, undefined, gone.text);
	console.log("PASS verify-video-studio-p39 (an object held at the end of a shot stays in the hand in the next shot of the set; release and an absent holder carry nothing; a held object through the body: pose the hand clear, no seat)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
