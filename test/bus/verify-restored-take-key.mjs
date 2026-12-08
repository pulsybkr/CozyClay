// A take restored from a saved scene is cached by the motion domain under its resource id: two scenes whose character
// has the same id must not share one cached take. An episode stitched before takeIds (none saved), or saved once in the
// Studio (every scene then saves the same "restore:<id>:take-v3"), played scene A's bones in scene B after a switch.
// The visible take id (studioTakeId, kept by notes and fixes) stays what it was.
import assert from "node:assert/strict";
import { createMotionDomain } from "./history-owners.mjs";
import xBot from "../../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { encodeRawTrack } from "../../src/motion-v4/track/codec.js";

const NAMES = xBot.bones.map(b => b.name), BC = NAMES.length;
/** A saved raw take of `frames` frames whose hips stand at x on every frame. */
function source(frames, x, takeId = null) {
	const rot = new Float32Array(frames * BC * 4), hips = new Float32Array(frames * 3);
	for (let f = 0; f < frames; f++) {
		for (let b = 0; b < BC; b++) rot.set(b === 0 ? xBot.bones[0].worldQuat : xBot.bones[b].localQuat, (f * BC + b) * 4);
		hips.set([x, 0.94, 0], f * 3);
	}
	const raw = encodeRawTrack({ schema: "cozyclay.take.v3", fps: 24, frameCount: frames, rig: "x-bot-tpose", bones: NAMES, rot, hips, objects: {} });
	return { schema: "cozyclay.take.v3", rig: "x-bot-tpose", ...(takeId ? { takeId } : {}), spec: { schema: "cozyclay.motion-spec.v1", fps: 24, frames, label: `x ${x}`, raw }, placement: { position: [0, 0, 0], yaw: 0 }, scene: { objects: {} } };
}
const shared = () => ({ rigs: {}, storeRef: { current: { objects: [] } }, sceneObjects: [], motionFullRef: { current: new Map() }, ikStatesRef: { current: new Map() }, ikStateRef: { current: null }, bufferRef: { current: {} }, loadedLayerCharRef: { current: null } });
const appContext = () => ({ shared: shared(), live: { state: { timeline: { currentFrame: 0 } } }, storeDomain: () => ({ publishMotion() {}, publishPlacement() {}, read: () => [] }), registerStoreDomain: () => () => {}, registerCommandOwner: () => () => {}, updatePorts() {} });
const cast = take => [{ id: "papa", model: "x-bot-tpose", motionTake: take }];

for (const [label, a, b, visible] of [
	["no take id (stitched before takeIds)", source(48, 0), source(72, 1), "restore:papa:take-v3"],
	["the same saved take id in both scenes", source(48, 0, "restore:papa:take-v3"), source(72, 1, "restore:papa:take-v3"), "restore:papa:take-v3"],
	["a take id per scene", source(48, 0, "S1:papa"), source(72, 1, "S2:papa"), "S2:papa"],
]) {
	const domain = createMotionDomain(appContext(), cast(a));
	assert.equal(domain.motionFor("papa").hips[0], 0, `${label}: scene A plays its own take`);
	domain.load(domain.sceneSlice({ cast: cast(b) }));
	assert.equal(domain.motionFor("papa").hips[0], 1, `${label}: after the switch, scene B plays its own take, not scene A's`);
	assert.equal(domain.document().motion[0].take.studioTakeId, visible, `${label}: the visible take id is unchanged`);
	// back to scene A: its own bones again (the same content is the same take)
	domain.load(domain.sceneSlice({ cast: cast(a) }));
	assert.equal(domain.motionFor("papa").hips[0], 0, `${label}: back in scene A, its own take`);
}
console.log("ok restored takes keyed by their content");
process.exit(0);
