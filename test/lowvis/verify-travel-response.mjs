import assert from "node:assert/strict";
import { DEMOS } from "../../src/lowvis/demos.js";
import { INDEX, JOINT_COUNT } from "../../src/lowvis/rig17.js";
import handoff from "../../src/lowvis/engine-simple/demos/object.js";
import { compile } from "../../src/lowvis/pi/offender.mjs";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { buildBody } from "../../src/lowvis/engine-simple/spec-layers.js";
import { rad } from "../../src/lowvis/engine-simple/math.js";
import { bodyCues } from "../../src/figure-grasp-body.js";
import { scene } from "../../tools/lowvis/interaction-scenes.mjs";
import { clipTrack } from "../../src/lowvis/studio/take.js";

const body = (action, explicit = false, heading = 0) => {
	const keys = [[0, "idle"], [16, ...action], [66, "idle"]];
	if (explicit) keys.splice(1, 0, [0, "pose", { lean: 0 }]);
	return buildBody({ id: "a", heading, at: [0, 0] }, keys, 90, { props: {}, ground: () => 0 });
};
for (const first of ["L", "R"]) {
	const action = ["walk", { to: [0, 1.8], first }];
	const walk = body(action), base = body(action, true);
	assert.equal(base[14].rollChest ?? 0, 0);
	assert(walk[14].feet.every(ft => ft.planted));
	assert(walk[14].rollChest * (first === "L" ? 1 : -1) > rad(0.8), "load the supporting foot before liftoff");
	assert(walk[66].lean > base[66].lean + rad(0.25), "follow through after stopping");
	assert.deepEqual(walk.at(-1), base.at(-1));
	for (const [f, frame] of walk.entries()) {
		assert.deepEqual(frame.p, base[f].p);
		assert.deepEqual(frame.feet, base[f].feet);
		assert.deepEqual(frame.hands, base[f].hands);
		if (f) assert(Math.abs((frame.rollChest ?? 0) - (walk[f - 1].rollChest ?? 0)) < rad(6));
	}
}
for (const sign of [-1, 1]) {
	const turn = body(["turn", { heading: -90 * sign }], false, 170 * sign);
	assert.equal(turn[15].yaw, rad(170 * sign));
	assert(turn[15].twist * sign > rad(0.4), "shoulders lead through the yaw boundary");
	assert.equal(turn.at(-1).twist, 0);
}

const world = { frames: 90, characters: [{ id: "a", at: [0, 0], heading: 0 }], props: [] };
const keys = { a: [[0, "idle"], [16, "turn", { heading: 90 }], [66, "idle"]] };
const studio = compile(keys, world, "turn-test");
const withEnv = (value, fn) => { const was = process.env.LOWVIS_TRAVEL; process.env.LOWVIS_TRAVEL = value; try { return fn(); } finally { if (was === undefined) delete process.env.LOWVIS_TRAVEL; else process.env.LOWVIS_TRAVEL = was; } };
const legacy = withEnv("0", () => buildClip({ ...keys, demo: "turn-test" }, world).clip);
assert.equal(studio.parsed.stats.travelResponse, undefined);
assert.notDeepEqual(studio.clip.characters[0].quat, legacy.characters[0].quat);
assert.deepEqual(buildClip({ ...keys, demo: "turn-test" }, world).clip.characters[0].quat, studio.clip.characters[0].quat);
// still: true on the scene's character, or on an action from the turn on, leaves the clip of before
const stillWorld = { ...world, characters: [{ ...world.characters[0], still: true }] };
assert.deepEqual(buildClip({ ...keys, demo: "turn-test" }, stillWorld).clip.characters[0].quat, withEnv("0", () => buildClip({ ...keys, demo: "turn-test" }, stillWorld).clip.characters[0].quat));
const stillKeys = { a: [[0, "idle", { still: true }], [16, "turn", { heading: 90 }], [66, "idle"]] };
assert.deepEqual(buildClip({ ...stillKeys, demo: "t" }, world).clip.characters[0].quat, withEnv("0", () => buildClip({ ...stillKeys, demo: "t" }, world).clip.characters[0].quat));

// The two actors turn while carrying the box. Neither the handover nor
// foot placement should change as the torso anticipates the turn.
const old = buildClip(structuredClone(handoff)).clip;
const next = compile(handoff, DEMOS.object, "object").clip;
for (const [i, c] of old.characters.entries()) {
	for (const joint of ["Hips", "LeftFoot", "RightFoot", "LeftHand", "RightHand"]) {
		for (let f = 0; f < old.frameCount; f++) {
			const k = 3 * (f * JOINT_COUNT + INDEX[joint]);
			for (let j = k; j < k + 3; j++) assert(Math.abs(c.pos[j] - next.characters[i].pos[j]) < 0.00001);
		}
	}
}
for (const [i, p] of old.props.entries()) assert(p.pos.every((v, j) => Math.abs(v - next.props[i].pos[j]) < 0.00001));

// A sudden vertical lift after contact, then a lateral move and a hard stop.
// The moving prop after release must not keep pulling on the character.
const { clip, item, spec, prop } = scene("box", [0.3, 0.2, 0.25]);
const { grasps } = clipTrack(clip, 0, { spec });
const start = Array.from(prop.pos.slice(0, 3));
const cues = () => bodyCues(clip, 0, spec, { props: [item] }, grasps);
for (let f = 0; f < clip.frameCount; f++) prop.pos.set(start, 3 * f);
const still = cues();
for (let f = 40; f < clip.frameCount; f++) {
	prop.pos[3 * f + 1] += 0.2;
	prop.pos[3 * f] += Math.min(0.2, Math.max(0, f - 50) * 0.04);
}
const lift = cues();
assert(lift[37][1] < still[37][1] - 0.003, "brace before lift");
assert(lift[59][4] < lift[70][4] - 0.15, "torso settles after the prop stops");
for (let f = 85; f < clip.frameCount; f++) prop.pos[3 * f] += 4;
assert.deepEqual(cues(), lift);
console.log("PASS travel response and stationary lift");
