import assert from "node:assert/strict";
import { actShot, directActing } from "../../bin/video-studio/acting-direction.mjs";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";

const shot = { id: "A", set: "room", subject: "Eva", says: { Eva: "Bonjour" }, neededFrames: 48,
	direction: { partner: "Noé", beat: "action", focus: "pair", edit: { frame: 12 } } };
const make = (...shots) => directActing({ fps: 24, sets: { room: { cast: ["Eva", "Noé"] } }, shots });
make(shot);
assert.match(shot.direction.acting.cue, /Noé porte le regard sur Eva/);
assert.equal(shot.direction.acting.frame, 15);
const scene = { frames: 48, characters: [{ id: "char_eva", at: [1, 0.6], heading: -90 }, { id: "char_2", at: [0, 0], heading: 0 }], props: [] };
const ids = { cast: { char_2: ["Noé"] } };
const spec = { char_eva: [[0, "pose", { lean: 6 }]], char_2: [[0, "idle"]] };
const copy = structuredClone(spec);
const result = actShot(shot, scene, spec, ids);
assert.deepEqual(spec, copy);
assert.equal(result.spec.char_eva, spec.char_eva);
assert.equal(result.spec.char_2[1][2].look, "char_eva");
assert.equal(actShot(shot, scene, result.spec, ids).spec, result.spec);
const compile = s => buildClip(structuredClone(s), structuredClone(scene)).clip.characters;
const before = compile(spec), after = compile(result.spec);
assert(after.every(c => c.quat.every(Number.isFinite)));
assert.deepEqual(after[0].quat, before[0].quat);
assert.notDeepEqual(after[1].quat, before[1].quat);
const facing = { char_2: [[0, "idle", { heading: 45 }]] };
const listener = actShot(shot, scene, facing, ids).spec.char_2;
assert.deepEqual(listener[0], facing.char_2[0]);
assert.equal(listener[1][2].look, "char_eva");
for (const action of [[0, "idle", { heading: 180 }], [0, "pose", { look: "fwd" }], [0, "idle", { still: true }], [1, "walk", { to: [0, 1] }]]) {
	const custom = { char_2: [action] };
	assert.equal(actShot(shot, scene, custom, ids).spec, custom);
}
assert.equal(actShot(shot, scene, spec, { ...ids, heldFromBefore: [{ who: "char_2" }] }).spec, spec);
assert.equal(actShot(shot, scene, spec, {}).spec, spec);
for (const override of [{ heading: 180 }, { still: true }]) {
	const changed = structuredClone(scene);
	Object.assign(changed.characters[1], override);
	assert.equal(actShot(shot, changed, spec, ids).spec, spec);
}
const hidden = structuredClone(shot);
make({ id: "prev", set: "room", present: ["Eva"] }, hidden);
assert.equal(hidden.direction.acting, undefined);
for (const override of [{ blocking: false }, { kind: "insert" }, { neededFrames: 17 }, { action: "Noé reste immobile" }]) {
	const disabled = { ...structuredClone(shot), ...override };
	make(disabled);
	assert.equal(disabled.direction.acting, undefined);
}
const solo = { ...shot, says: {}, direction: { beat: "reaction", emotionOut: "surprised+shocked", focus: "face" } };
make(solo);
const take = actShot(solo, scene, {}, ids);
assert.equal(take.spec.char_eva[0][2].lean, -5);
assert.equal(take.spec.char_eva[1][2].lean, 0);
compile(take.spec);
console.log("PASS cinematic listening, surprise, timing, actor presence and authored motion");
