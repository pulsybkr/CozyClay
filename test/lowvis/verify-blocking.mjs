import assert from "node:assert/strict";
import { blockShot } from "../../bin/video-studio/blocking.mjs";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { palms } from "../../tools/lowvis/interaction-scenes.mjs";
import { dist } from "../../src/motion3/compiler/math.js";

const shot = { subject: "Lucas", present: ["Lucas", "Imposteur"], action: "Lucas extends a fist for their secret handshake", direction: { partner: "Imposteur" } };
const characters = [{ id: "char_lucas", at: [-0.55, 0.65], heading: 141 }, { id: "char_2", at: [0.25, -0.35], heading: -39 }];
const scene = { frames: 75, characters, props: [] };
const ids = { cast: { char_2: ["Imposteur"] } };
const spec = {
	char_lucas: [[0, "pose", { R: [-0.18, 0.22, 0.44], hand: { R: "fist" }, lean: 6, over: 10 }], [36, "pose", { R: [-0.18, 0.28, 0.44], over: 6 }]],
	char_2: [[24, "pose", { R: [-0.18, 0.22, 0.42], hand: { R: "open" }, lean: 8, over: 10 }], [40, "pose", { R: [-0.18, 0.28, 0.42], over: 6 }]],
};
const copy = structuredClone({ scene, spec });
const plan = blockShot(shot, scene, spec, ids);
assert.deepEqual({ scene, spec }, copy);
assert.deepEqual(blockShot(shot, scene, spec, ids), plan);
const compile = q => buildClip(structuredClone(q.spec), structuredClone(q.scene)).clip;
function measure(q) {
	const clip = compile(q);
	const tracks = clip.characters.map((_, i) => clipTrack(clip, i, { spec: q.spec }));
	const gap = f => dist(...tracks.map(t => palms(t, "y-bot-tpose", f).hands.Right.figPos));
	return { gap, tracks };
}
const before = measure(copy), after = measure(plan);
assert(before.gap(39) > 0.35);
for (let f = 32; f < 54; f++) {
	assert(after.gap(f) < 0.05 && after.gap(f) > 0.025, "palm faces meet on frame " + f);
	for (const t of after.tracks) assert.equal(t.contacts[f], 2);
}
assert(after.gap(72) > 0.4);
assert.deepEqual(after.tracks.map(t => t.handPoses[28]), [8, 4], "preserve secret gesture");
assert.deepEqual(after.tracks.map(t => t.handPoses[42]), [0, 0]);
for (const opts of [{ action: "They refuse a handshake" }, { action: "Ils ne se serrent pas la main" },
	{ blocking: false }, { present: ["Lucas"] }, { direction: {} }, { subject: "Personne" }]) {
	assert.equal(blockShot({ ...shot, ...opts }, scene, spec, ids).spec, spec);
}
const wall = { id: "wall", size: [3, 2, 0.08], at: [0, 1, 0.15] };
assert.equal(blockShot(shot, { ...scene, props: [wall] }, spec, ids).spec, spec);
const keyed = { char_lucas: [[0, "pose", { R: { world: [0, 1, 0] } }]] };
assert.equal(blockShot(shot, scene, keyed, ids).spec, keyed);
assert.equal(blockShot(shot, scene, spec, { ...ids, heldFromBefore: [{ who: "char_2", prop: "bag" }] }).spec, spec);

const mark = (blocking, props = []) => blockShot({ ...shot, blocking }, { ...scene, props }, {}, ids);
const hug = mark({ kind: "hug" });
assert(compile(hug).characters.length === 2);
assert(hug.spec.char_2.some(([, , o]) => o?.R?.of === "char_lucas" && o?.L?.of === "char_lucas"));
for (const kind of ["exit", "enter", "approach"]) {
	const travel = mark({ kind, ...(kind === "approach" ? {} : { to: [-1.4, 0.6] }) });
	assert(travel.spec.char_lucas.some(([, verb]) => verb === "walk"));
	assert.equal(compile(travel).frameCount, 75);
}
const handoff = mark({ kind: "handoff", prop: "bag", frame: 44 }, [{ id: "bag", size: [0.2, 0.12, 0.17], at: [-0.25, 1.08, 0.35] }]);
const { by } = compile(handoff).props[0];
assert.deepEqual(by[36], ["char_lucas"]);
assert.equal(by[44].length, 2);
assert.deepEqual(by[57], ["char_2"]);
const carried = blockShot({ ...shot, blocking: { kind: "handoff", prop: "bag", frame: 44 } },
	{ ...scene, props: [{ id: "bag", at: [1.2, 0.1, 0.1], size: [0.2, 0.12, 0.17] }] }, {},
	{ ...ids, heldFromBefore: [{ who: "char_lucas", prop: "bag", hand: "R", at: { R: [-0.16, 0.22, 0.32] } }] });
const owned = compile(carried).props[0].by;
assert.deepEqual(owned[0], ["char_lucas"]);
assert.deepEqual(owned[57], ["char_2"]);
console.log("PASS cinematic blocking, reciprocal gaze, palm contact, hug, handoff, travel and constraints");
