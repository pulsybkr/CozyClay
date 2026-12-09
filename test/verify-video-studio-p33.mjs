#!/usr/bin/env node
// An object a character holds at the end of a shot stays in that hand over the next shots of the set whose specs do not
// mention it: the stitched object track (motion-objects.mjs sceneObjectTracks) keeps the object's place relative to the
// holding hand, so it follows the hand while the character walks, instead of hanging in the air where the hand was.
// Shot 1: the character takes the phone in its right hand and keeps it. Shot 2: the spec does not name the phone and the
// character walks. Expected on shot 2: palm-to-phone distance (and the phone's offset in the hand's frame) as at the end
// of shot 1, the hand bits still set. A shot without the holder (an insert) still holds the last place.
import assert from "node:assert/strict";
import xBot from "../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { createSkeleton, fk } from "../src/motion3/compiler/skeleton.js";
import { add, apply, dist, sub, T } from "../src/motion3/compiler/math.js";
import { palmLocalOffset } from "../src/figure-arm-ik.js";
import { buildClip } from "../src/lowvis/engine-simple/engine.js";
import { lookBody } from "../src/lowvis/studio/figure.js";
import { decodeRawTrack } from "../src/motion-v4/track/codec.js";
import { sceneObjectTracks, shotTakes } from "../bin/video-studio/motion-objects.mjs";

const xsk = createSkeleton(xBot), SKEL = { model: xBot.model, names: xsk.names }, B = xsk.names.length;
const RH = xsk.index.RightHand, PALM = palmLocalOffset(xsk, "Right");
const ids = { characters: { a: "char-A" }, props: { phone: { id: "obj-phone", x: -0.15, y: 1.38, z: 0.45, rot: 0 } } };
const props = [{ id: "phone", at: [-0.15, 1.38, 0.45], size: [0.08, 0.16, 0.015], moves: true }];

async function shot(spec, frames) {
	const { clip } = buildClip(spec, { frames, characters: [{ id: "a", at: [0, 0], heading: 0 }], props });
	return (await shotTakes(clip, ids, lookBody(), spec)).tracks;
}

/** The right palm's world place and the hand's world rotation (matrix) at frame f of an encoded take. */
function palmAt(encoded, f) {
	const t = decodeRawTrack(encoded, SKEL), s = t.scale ?? 1, k = Math.min(t.frameCount - 1, f);
	const quats = Array.from({ length: B }, (_, b) => Array.from(t.rot.subarray((k * B + b) * 4, (k * B + b) * 4 + 4)));
	const st = fk(xsk, quats, Array.from(t.hips.subarray(k * 3, k * 3 + 3)));
	const P = add(st.P[RH], apply(st.R[RH], PALM)).map(v => v * s);
	return { P, R: st.R[RH], hand: st.P[RH].map(v => v * s) };
}

const s1 = await shot({ a: [[0, "hold", { prop: "phone", hand: "R", over: 0 }], [0, "pose", { R: [-0.15, 0.35, 0.5], over: 0 }]] }, 24);
const s2 = await shot({ a: [[0, "walk", { to: [0, 1.6] }]] }, 48);
assert.ok(s1["char-A"]?.objects?.["obj-phone"]?.hand, "shot 1 holds the phone (hand bits on its track)");
assert.ok(!s2["char-A"]?.objects?.["obj-phone"], "shot 2 does not move the phone (no track of it)");

const total = 24 + 48 + 12;
const scene = { objects: [{ id: "obj-phone", x: -0.15, y: 1.38, z: 0.45 }], stage: { characters: [{ id: "char-A" }] } };
const records = [
	{ shotRow: { startFrame: 0, endFrame: 23 }, data: { tracks: s1 } },
	{ shotRow: { startFrame: 24, endFrame: 71 }, data: { tracks: s2 } },
	{ shotRow: { startFrame: 72, endFrame: 83 }, data: { tracks: {} } }, // an insert: no take of the holder
];
const phone = sceneObjectTracks(scene, records, total, SKEL).get("char-A")["obj-phone"];
const at = f => Array.from(phone.pos.subarray(f * 3, f * 3 + 3));
const takeAt = f => (f <= 23 ? palmAt(s1["char-A"], f) : palmAt(s2["char-A"], f - 24));
const local = f => { const p = takeAt(f); return apply(T(p.R), sub(at(f), p.hand)); };

const ref = dist(at(23), takeAt(23).P), refLocal = local(23);
let worst = 0, worstLocal = 0, travel = 0;
for (let f = 24; f <= 71; f++) {
	worst = Math.max(worst, Math.abs(dist(at(f), takeAt(f).P) - ref));
	worstLocal = Math.max(worstLocal, dist(local(f), refLocal));
	travel = Math.max(travel, dist(takeAt(f).P, takeAt(23).P));
	assert.equal(phone.hand[f], phone.hand[23], `frame ${f}: hand bits kept`);
}
console.log(`palm-phone at end of shot 1: ${(ref * 100).toFixed(2)} cm; palm travel over shot 2: ${(travel * 100).toFixed(1)} cm`);
console.log(`shot 2: worst palm-phone distance change ${(worst * 100).toFixed(2)} cm, worst offset change in the hand's frame ${(worstLocal * 100).toFixed(2)} cm`);
assert.ok(travel > 0.5, `the walk moves the palm (travel ${(travel * 100).toFixed(1)} cm)`);
assert.ok(worst < 0.03, `the phone follows the palm over shot 2 (palm-phone distance off by ${(worst * 100).toFixed(2)} cm, want < 3 cm)`);
assert.ok(worstLocal < 0.03, `the phone keeps its place in the hand over shot 2 (off by ${(worstLocal * 100).toFixed(2)} cm, want < 3 cm)`);

// the insert (no take of the holder): the phone holds where shot 2 left it
for (let f = 72; f <= 83; f++) assert.ok(dist(at(f), at(71)) < 1e-6, `frame ${f}: insert holds the last place`);
console.log("PASS verify-video-studio-p33");
