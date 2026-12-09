#!/usr/bin/env node
// Video Studio action check (action-view.mjs, held-reach.mjs), by geometry: on a character's scene shot, an object a
// hand holds (its track's hand bits) or that the shot's motion makes ride a joint of a hand, further than HOLD_MM from
// the palm on the measured frames, is a fix in French with the shot, the object, the distance and the frames; within it
// is not; a ride on the chest is not measured; an insert never is. The object is turned as its track turns it.
import assert from "node:assert/strict";
import { skeletonFor } from "../src/motion3/rigs/index.js";
import { quatFromMat } from "../src/motion3/compiler/math.js";
import { encodeRawTrack } from "../src/motion-v4/track/codec.js";
import { actionViewIssues } from "../bin/video-studio/action-view.mjs";
import { HOLD_MM } from "../bin/video-studio/held-reach.mjs";

const sk = skeletonFor("x-bot-tpose"), B = sk.names.length, HIPS = sk.index.Hips, FRAMES = 48, END = FRAMES - 1;
const HAND = { x: -0.81, y: 1.441, z: -0.05 }; // the far end of the X Bot's right palm (its knuckles) at rest (T-pose), standing at the origin
const W = 0.1; // the bouquet's width and depth (m); its height 0.3

/** A raw take of the X Bot at rest, with the bouquet's track: its base at pos, turned by quat, held with bits (0: none). */
function rawTake({ pos, quat = [0, 0, 0, 1], bits = 0 }) {
	const rot = new Float32Array(FRAMES * B * 4), hips = new Float32Array(FRAMES * 3), p = new Float32Array(FRAMES * 3), q = new Float32Array(FRAMES * 4);
	for (let f = 0; f < FRAMES; f++) {
		for (let b = 0; b < B; b++) rot.set(quatFromMat(sk.restLocalRot[b]), (f * B + b) * 4);
		hips.set(sk.restWorldPos[HIPS], f * 3); p.set(pos, f * 3); q.set(quat, f * 4);
	}
	const track = { pos: p, quat: q, ...(bits ? { hand: new Uint8Array(FRAMES).fill(bits) } : {}) };
	return encodeRawTrack({ rig: sk.model, frameCount: FRAMES, bones: sk.names, rot, hips, objects: { "cube-bouquet": track } });
}
const leo = (take) => ({ id: "char-a", subject: "Léo", model: "x-bot-tpose", x: 0, y: 0, z: 0, rot: 0, scale: 1,
	motionTake: { schema: "cozyclay.take.v3", rig: "x-bot-tpose", spec: { schema: "cozyclay.motion-spec.v1", fps: 24, frames: FRAMES, raw: rawTake(take) }, placement: { position: [0, 0, 0], yaw: 0 } } });
const bouquet = { id: "cube-bouquet", name: "Bouquet", renderer: "cube", x: 0, y: 0, z: 0, rot: 0, scaleX: W, scaleY: 0.3, scaleZ: W, footprint: { width: 1, depth: 1 }, height: 1 };
const scene = (character) => ({ id: "set-salon", objects: [bouquet], stage: { sensorId: "fullFrame", shotAspect: "9:16", characters: [character] },
	shotDocument: { shots: [{ id: "S1", startFrame: 0, endFrame: END, cameraKeys: [{ id: "k1", frame: 0, framing: { pos: { x: 0, y: 1.6, z: 2.5 }, yaw: 0, pitch: 0, fovDeg: 36 } }], camera: { mode: "keys" } }] } });
const shot = (fields = {}) => ({ id: "S1", set: "salon", size: "MS", view: "front", subject: "Léo", action: "Léo offre un bouquet.", ...fields });
/** The bouquet beside the right palm, its near side `gap` metres out along -x (centred on the palm's height). */
const beside = (gap) => [HAND.x - gap - W / 2, HAND.y - 0.15, HAND.z];
/** The bouquet against the chest at rest: its near side 1 cm in front of Spine2's drawn front (z 0.08), 70 cm from the palm. */
const CHEST = [0, 1.19, 0.08 + 0.01 + W / 2];
const motion = (joint) => ({ frameCount: FRAMES, scene: { studioIds: { bouquet_leo: "cube-bouquet" } }, spec: { char_a: [[0, "idle", {}]], bouquet_leo: [[0, "ride", { joint, of: "char_a", at: [0, 0.14, 0.18] }]] } });
const fixOf = (take, { planned = shot(), m = null } = {}) => { const sc = scene(leo(take)); return actionViewIssues(sc, [{ shot: planned, row: sc.shotDocument.shots[0], motion: m }]).fix.filter((l) => /flotte/.test(l)); };

assert.equal(HOLD_MM, 100, "10 cm");
// 1. held in the right hand (bits 2): 4 cm past HOLD_MM is a fix, 4 cm within is not; in the palm is not
const far = fixOf({ pos: beside(HOLD_MM / 1000 + 0.04), bits: 2 });
assert.equal(far.length, 1, far.join(" | "));
assert.match(far[0], /^S1 : « Bouquet » flotte à 14 cm de la main droite de Léo alors qu'il le tient \(images 0, \d+.*, 47\) : l'objet n'est pas dans la main ; reprends la prise .* \(mesure géométrique\)$/);
assert.deepEqual(fixOf({ pos: beside(HOLD_MM / 1000 - 0.04), bits: 2 }), [], "within HOLD_MM");
assert.deepEqual(fixOf({ pos: [HAND.x, HAND.y - 0.15, HAND.z], bits: 2 }), [], "in the palm");
assert.match(fixOf({ pos: beside(0.3), bits: 1 })[0] ?? "", /de la main gauche de Léo/, "held in the left hand: measured from the left palm (1.5 m away)");
// 2. turned by its track: a 0.6 m stick whose base is 32 cm off the palm, laid toward it (-90 deg about Z) passes; upright it floats
const stick = (quat) => { const sc = scene(leo({ pos: [HAND.x - 0.32, HAND.y, HAND.z], quat, bits: 2 })); sc.objects = [{ ...bouquet, scaleX: 0.04, scaleY: 0.6, scaleZ: 0.04 }]; return actionViewIssues(sc, [{ shot: shot(), row: sc.shotDocument.shots[0] }]).fix; };
assert.equal(stick([0, 0, 0, 1]).length, 1, "upright, the stick is 32 cm off the palm");
assert.deepEqual(stick([0, 0, -Math.SQRT1_2, Math.SQRT1_2]), [], "laid toward the palm by its track's turn");
// 3. riding the right hand by the shot's motion (no hand bits): the same rule, with a ride's own advice
const rode = fixOf({ pos: beside(0.3) }, { m: motion("RightHand") });
assert.equal(rode.length, 1, rode.join(" | "));
assert.match(rode[0], /^S1 : « Bouquet » flotte à 3\d cm de la main droite de Léo \(accroché à la main par un ride, images .*\) : un ride garde une place fixe dans le repère de la main.*fais-le tenir par la main \(motion : hold sur « Bouquet », hand R, L ou both ; release pour le lâcher\) au lieu du ride/);
assert.deepEqual(fixOf({ pos: beside(0.02) }, { m: motion("RightHand") }), [], "a ride that keeps it in the palm");
assert.deepEqual(fixOf({ pos: CHEST }, { m: motion("Spine2") }), [], "a ride on the chest is not measured from the palm (one off the body is: p41)");
assert.deepEqual(fixOf({ pos: beside(0.3) }), [], "no hold, no ride: nothing to measure");
// 4. an insert or a cutaway is never measured
assert.deepEqual(fixOf({ pos: beside(0.3), bits: 2 }, { planned: shot({ kind: "insert", subject: undefined, focus: "bouquet" }) }), [], "an insert");
assert.deepEqual(fixOf({ pos: beside(0.3), bits: 2 }, { planned: shot({ kind: "broll", subject: undefined, focus: "salon" }) }), [], "a cutaway");
// 5. a scene shot without an action is still measured (the object floats whatever the action says)
assert.equal(fixOf({ pos: beside(0.3), bits: 2 }, { planned: shot({ action: "" }) }).length, 1, "no action: still measured");
console.log("PASS verify-video-studio-p36 (held or riding a hand: more than 10 cm from the palm is a fix, turned by its track, inserts and cutaways left out)");
