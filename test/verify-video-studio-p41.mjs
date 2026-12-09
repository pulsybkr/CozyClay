#!/usr/bin/env node
// A prop that rides a joint of the body that is no hand must touch the body there (body-ride.mjs, body-gap.mjs): more
// than RIDE_GAP_MM between its surface and the body's solids around that joint, it floats. video_animate_shot's gate
// refuses it (kind "ride", with the carry, the two-hand hold or a computed at that touches; accept: true installs it),
// and video_check_shots' action check (held-reach.mjs) names it in French on a character's shot. A pile of books 28 cm
// in front of the chest is refused and named; the same pile at the at the refusal gives, a sign on the back, a carry, a
// ride on a prop and a ride on a hand (refused on its own) are not this case. The MCP manual and directing-3d.md say so.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";
import { refusals } from "../bin/video-studio/motion-gate.mjs";
import { RIDE_GAP_MM } from "../bin/video-studio/body-ride.mjs";
import { actionViewIssues } from "../bin/video-studio/action-view.mjs";
import { skeletonFor } from "../src/motion3/rigs/index.js";
import { quatFromMat } from "../src/motion3/compiler/math.js";
import { encodeRawTrack } from "../src/motion-v4/track/codec.js";

assert.equal(RIDE_GAP_MM, 50, "5 cm");
assert.deepEqual(refusals({ spec: { books: [[0, "ride", { joint: "Spine2", of: "theo", at: [0, 0.08, 0.28] }]] } }), [], "no clip: nothing measured");

// 1. The gate, through video_animate_shot on an episode shot
const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p41-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json");
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
const slug = "p41-ride-body";
const ROW = { rotX: 0, rotZ: 0, rot: 0, path: null, parent: null, attach: null, hidden: false, footprint: { width: 1, depth: 1 }, height: 1, supportY: 1, renderer: "cube" };
const BOOKS = { ...ROW, id: "cube-2", name: "Livres", x: -0.6, y: 0, z: 0.6, scaleX: 0.35, scaleY: 0.22, scaleZ: 0.27 };
const SIGN = { ...ROW, id: "cube-3", name: "Pancarte", x: -0.6, y: 0, z: -0.6, scaleX: 0.28, scaleY: 0.22, scaleZ: 0.015 };
const POUCH = { ...ROW, id: "cube-4", name: "Sacoche", x: 0.9, y: 0, z: 0.6, scaleX: 0.2, scaleY: 0.15, scaleZ: 0.08 };
const MUG = { ...ROW, id: "cube-5", name: "Mug", x: 0.9, y: 0, z: -0.6, scaleX: 0.08, scaleY: 0.1, scaleZ: 0.08 };
try {
	createEpisode({ rootDir: tmpRoot, slug, title: "Livres", lang: "fr", aspect: "9:16", script: ["Elle porte ses livres."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { couloir: { name: "Couloir" } };
	episode.shots = [{ id: "S1", set: "couloir", size: "MS", view: "front", move: "static", action: "Character carries her books" }];
	episode.edit = [{ at: "start", shot: "S1" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const project = readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
	project.scenesDocument.scenes[0].objects = [...(project.scenesDocument.scenes[0].objects ?? []), BOOKS, SIGN, POUCH, MUG];
	writeFileSync(paths.projectFile, `${JSON.stringify(createProjectDocument({ ...project, name: "p41", savedAt: Date.now() }), null, 2)}\n`);
	const { scene } = await lowvisSceneForShot({ slug, shotId: "S1", rootDir: tmpRoot });
	const who = scene.characters[0].id, at = { ...scene, characters: scene.characters.map((c) => ({ ...c, at: [0, 0], heading: 0 })) };
	const idle = { [who]: [[0, "idle", { over: 0 }]] };
	const animate = (spec, more = {}) => animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: at, spec: { ...idle, ...spec }, install: false, ...more });
	const rides = (r) => (r.refused ?? r.accepted ?? []).filter((x) => x.kind === "ride");
	const before = readFileSync(paths.projectFile, "utf8");

	// the books 28 cm in front of the chest (the real episode's ride): refused, with what to write
	const far = await animate({ Livres: [[0, "ride", { joint: "Spine2", of: who, at: [0, 0.08, 0.28] }]] }, { install: true });
	assert.equal(far.ok, false, `the books in front of the chest are refused: ${far.text ?? ""}`);
	assert.equal(far.status, "refused");
	const ride = rides(far);
	assert.equal(ride.length, 1, JSON.stringify(far.refused));
	assert.deepEqual({ prop: ride[0].prop, who: ride[0].who, joint: ride[0].joint, frame: ride[0].frame }, { prop: "Livres", who, joint: "Spine2", frame: 0 });
	assert.ok(ride[0].mm > RIDE_GAP_MM && ride[0].mm < 80, `the pile's back is ${ride[0].mm} mm off the chest`);
	assert.match(ride[0].text, new RegExp(`^Livres rides ${who}'s Spine2 \\(the ride at f0\\) ${ride[0].mm} mm off ${who}'s body around that joint \\(further than 50 mm on (\\d+) of the \\1 frames measured from f0\\): .*floats in the air beside the body\\. Hold it in the arms instead of the ride: \\[0, "carry", \\{prop: "Livres"\\}\\] or \\[0, "hold", \\{prop: "Livres", hand: "both"\\}\\] in ${who}'s actions; or keep the ride with an at that touches the body: \\[0, "ride", \\{joint: "Spine2", of: "${who}", at: \\[0, 0\\.0\\d, 0\\.\\d+\\]\\}\\]\\. A ride that touches the body .* stays allowed\\.$`));
	assert.match(far.text, /a prop riding the body without touching it/);
	assert.equal(readFileSync(paths.projectFile, "utf8"), before, "nothing installed");
	assert.ok(ride[0].at[2] < 0.28 && ride[0].at[2] > 0.15, `a closer at: ${ride[0].at}`);

	// the same pile at the at the refusal computed: it touches, it passes
	const touching = await animate({ Livres: [[0, "ride", { joint: "Spine2", of: who, at: ride[0].at }]] });
	assert.deepEqual(rides(touching), [], `at ${ride[0].at} touches the chest: ${touching.text ?? ""}`);
	// the real episode's sign on the back (1.5 cm thick, at [0, 0.04, -0.14]): it touches, it passes
	const back = await animate({ Pancarte: [[0, "ride", { joint: "Spine2", of: who, at: [0, 0.04, -0.14] }]] });
	assert.deepEqual(rides(back), [], `the sign on the back: ${back.text ?? ""}`);
	// a pouch 25 cm in front of the hips (another joint than the chest): refused
	const pouch = await animate({ Sacoche: [[0, "ride", { joint: "Hips", of: who, at: [0, 0, 0.3] }]] });
	assert.equal(rides(pouch).length, 1, `a pouch off the hips: ${pouch.text ?? ""}`);
	assert.match(rides(pouch)[0].text, /^Sacoche rides .*'s Hips/);
	// carried, or held with both hands: no ride
	const carried = await animate({ [who]: [[0, "carry", { prop: "Livres" }]] });
	assert.equal(carried.ok, true, `carried: ${carried.text ?? ""}`);
	const held = await animate({ [who]: [[0, "hold", { prop: "Livres", hand: "both" }], [0, "pose", { L: [0.16, 0.18, 0.32], R: [-0.16, 0.18, 0.32], over: 0 }]] });
	assert.deepEqual(rides(held), [], `held with both hands: ${held.text ?? ""}`);
	assert.equal(held.ok, true, `held with both hands: ${held.text ?? ""}`);
	// a ride on a prop is not measured from a body, however far it is from one
	const onProp = await animate({ Livres: [[0, "ride", { on: "Pancarte", at: [0, 0.4, 0] }]] });
	assert.deepEqual(rides(onProp), [], `a ride on a prop: ${onProp.text ?? ""}`);
	// a ride on a hand is refused once, by its own rule (no body-ride refusal on top)
	const hand = await animate({ Mug: [[0, "ride", { joint: "RightHand", of: who, at: [0, 0.3, 0.3] }]] });
	assert.equal(rides(hand).length, 1, JSON.stringify(hand.refused));
	assert.match(rides(hand)[0].text, /^Mug rides .*'s RightHand \(the ride at f0\): a ride keeps a fixed place in the hand's frame/);
	// accept: true installs it all the same
	const accepted = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: at, spec: { ...idle, Livres: [[0, "ride", { joint: "Spine2", of: who, at: [0, 0.08, 0.28] }]] }, accept: true });
	assert.equal(accepted.ok, true, `accept: true: ${accepted.text ?? ""}`);
	assert.equal(accepted.installed, true);
	assert.ok(rides(accepted).some((r) => r.prop === "Livres"), "accept: true says what was accepted");
	assert.notEqual(readFileSync(paths.projectFile, "utf8"), before, "installed");

	// 2. What the MCP client is told
	assert.match(readFileSync("mcp/lowvis-motion.mjs", "utf8"), /A ride on the body \(Spine2, Hips, Head\.\.\.\) must touch it.*more than 50 mm off the body floats in the air \(refused\); a pile in front of the chest is carried, carry \{ prop \} or hold \{ prop, hand: "both" \}/);
	assert.match(readFileSync("plugins/cozyclay/skills/cozyclay-video/references/directing-3d.md", "utf8"), /A `ride` on the body .* must touch it: more than 50 mm off the body it floats \(refused\)/);
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}

// 3. The action check of video_check_shots, on a take of the X Bot at rest (scale 1) and the object's track
const sk = skeletonFor("x-bot-tpose"), B = sk.names.length, FRAMES = 48, SPINE2 = sk.restWorldPos[sk.index.Spine2];
const FRONT = SPINE2[2] + 0.092; // the front of the cube look's Spine2 solid (z)
function rawTake({ pos, bits = 0 }) {
	const rot = new Float32Array(FRAMES * B * 4), hips = new Float32Array(FRAMES * 3), p = new Float32Array(FRAMES * 3), q = new Float32Array(FRAMES * 4);
	for (let f = 0; f < FRAMES; f++) {
		for (let b = 0; b < B; b++) rot.set(quatFromMat(sk.restLocalRot[b]), (f * B + b) * 4);
		hips.set(sk.restWorldPos[sk.index.Hips], f * 3); p.set(pos, f * 3); q.set([0, 0, 0, 1], f * 4);
	}
	return encodeRawTrack({ rig: sk.model, frameCount: FRAMES, bones: sk.names, rot, hips, objects: { "cube-obj": { pos: p, quat: q, ...(bits ? { hand: new Uint8Array(FRAMES).fill(bits) } : {}) } } });
}
const lina = (take) => ({ id: "char-a", subject: "Lina", model: "x-bot-tpose", x: 0, y: 0, z: 0, rot: 0, scale: 1,
	motionTake: { schema: "cozyclay.take.v3", rig: "x-bot-tpose", spec: { schema: "cozyclay.motion-spec.v1", fps: 24, frames: FRAMES, raw: rawTake(take) }, placement: { position: [0, 0, 0], yaw: 0 } } });
const objectRow = (name, [w, h, d]) => ({ id: "cube-obj", name, renderer: "cube", x: 0, y: 0, z: 0, rot: 0, scaleX: w, scaleY: h, scaleZ: d, footprint: { width: 1, depth: 1 }, height: 1 });
const checkScene = (take, row) => ({ id: "set-couloir", objects: [row], stage: { sensorId: "fullFrame", shotAspect: "9:16", characters: [lina(take)] },
	shotDocument: { shots: [{ id: "S1", startFrame: 0, endFrame: FRAMES - 1, cameraKeys: [{ id: "k1", frame: 0, framing: { pos: { x: 0, y: 1.4, z: 2.5 }, yaw: 0, pitch: 0, fovDeg: 36 } }], camera: { mode: "keys" } }] } });
const planned = (fields = {}) => ({ id: "S1", set: "couloir", size: "MS", view: "front", subject: "Lina", action: "Lina porte ses livres.", ...fields });
const motionOf = (ride, props = []) => ({ frameCount: FRAMES, scene: { studioIds: { obj: "cube-obj" }, props }, spec: { char_a: [[0, "idle", {}]], obj: [[0, "ride", ride]] } });
const PILE = [0.35, 0.22, 0.27], SIGNS = [0.28, 0.22, 0.015];
/** The fixes of a shot whose object (sides, its base at pos) rides as ride says. */
const fixes = ({ pos, sides = PILE, name = "Livres", ride = { joint: "Spine2", of: "char_a" }, bits = 0, shot = planned(), props } = {}) => {
	const sc = checkScene({ pos, bits }, objectRow(name, sides));
	return actionViewIssues(sc, [{ shot, row: sc.shotDocument.shots[0], motion: motionOf(ride, props) }]).fix.filter((l) => /accroché à Lina \(ride sur/.test(l));
};
const pile = (gap) => [0, SPINE2[1] + 0.08 - PILE[1] / 2, FRONT + gap + PILE[2] / 2]; // its back `gap` m in front of the chest
const floating = fixes({ pos: pile(0.09) });
assert.equal(floating.length, 1, floating.join(" | "));
assert.match(floating[0], /^S1 : « Livres » est accroché à Lina \(ride sur Spine2\) mais flotte à 9 cm de son corps \(images 0, \d+.*, 47\) : rien ne le tient ; fais-le porter dans les bras \(motion : carry sur « Livres », ou hold sur « Livres » avec hand both\) au lieu du ride, ou rapproche son at pour qu'il touche le corps \(mesure géométrique\)$/);
assert.deepEqual(fixes({ pos: pile(0.01) }), [], "against the chest");
assert.equal(fixes({ pos: pile(RIDE_GAP_MM / 1000 + 0.01) }).length, 1, "1 cm past the limit");
assert.deepEqual(fixes({ pos: pile(RIDE_GAP_MM / 1000 - 0.01) }), [], "1 cm within the limit");
assert.deepEqual(fixes({ pos: [0, SPINE2[1] + 0.04 - SIGNS[1] / 2, SPINE2[2] - 0.14], sides: SIGNS, name: "Pancarte" }), [], "the sign on the back (at [0, 0.04, -0.14] from Spine2)");
// its drawn parts as the motion file's scene has them: a box 7 cm off whose drawn pile reaches the chest
const parts = [{ id: "obj", size: PILE, parts: [{ name: "mesh_0", at: [0, 0, -0.04], size: [0.35, 0.22, 0.35] }] }];
assert.equal(fixes({ pos: pile(0.07) }).length, 1, "the box 7 cm off");
assert.deepEqual(fixes({ pos: pile(0.07), props: parts }), [], "its drawn parts touch the chest");
assert.deepEqual(fixes({ pos: pile(0.3), ride: { on: "table" } }), [], "a ride on a prop");
assert.deepEqual(fixes({ pos: pile(0.3), bits: 3 }), [], "held in both hands: the hand rule's, not a ride");
assert.deepEqual(fixes({ pos: pile(0.3), shot: planned({ kind: "insert", subject: undefined, focus: "livres" }) }), [], "an insert is never measured");
console.log("PASS verify-video-studio-p41 (a prop riding the body off it: refused by the gate with carry, hold both or a touching at; named by the check; a sign on the back, a carry, a ride on a prop or a hand are not this case)");
