import { applyRigidDelta, heldObjectDelta } from "../../src/figure-hand-frames.js";
import assert from "node:assert/strict";
import { scene, palms } from "../../tools/lowvis/interaction-scenes.mjs";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { footSolePoints } from "../../src/figure-leg-ik.js";
import { add, angle, apply, dist, matFromQuat, sub } from "../../src/motion3/compiler/math.js";
import { createTakeEdit, renderTakeEdit, setSegmentSpeed } from "../../src/motion3/take-edit.js";
import { encodeRawTrack, decodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { INDEX, JOINT_COUNT } from "../../src/lowvis/rig17.js";

const { clip, spec, item } = scene("box", [0.3, 0.2, 0.25]);
const track = clipTrack(clip, 0, { spec });
const raw = JSON.parse(JSON.stringify(encodeRawTrack(track)));
const t = decodeRawTrack(raw, skeletonFor(track.rig));
const body = t.grasps.body;
assert.deepEqual(body, track.grasps.body);
const contact = t.grasps.frames.findIndex(Boolean);
assert(body[contact - 10][6] > 1, "gaze leads the reach");
assert(body[contact - 4][1] < -0.003, "lower before contact");
assert(body[48][2] < -0.003 && body[48][3] < 0, "counterweight");
assert(body.at(-1).every(n => n === 0), "returns to rest");
const heavy = clipTrack(clip, 0, { spec, scene: { props: [{ ...item, mass: 10 }] } });
assert(heavy.grasps.body[contact][1] < body[contact][1]);
assert(Math.abs(heavy.grasps.body[52][2]) < 0.001, "no second counterweight on declared mass");
const fast = renderTakeEdit({ ...t, edit: setSegmentSpeed(createTakeEdit(t.frameCount), "motion-0", 2) });
assert.equal(fast.grasps.body.length, 50);
assert.deepEqual(fast.grasps.body[10], body[20]);
const manual = structuredClone(spec);
manual.a.push([3, "pose", { look: "fwd", lean: 2 }]);
assert(clipTrack(clip, 0, { spec: manual }).grasps.body.every(row => row.every(x => x === 0)));
const walking = structuredClone(clip);
walking.characters[0].pos[(15 * JOINT_COUNT + INDEX.LeftFoot) * 3] += 0.05;
assert.equal(clipTrack(walking, 0, { spec }).grasps.body, undefined);
const model = "y-bot-tpose";
const prior = { ...t, grasps: { ...t.grasps, body: undefined } };
const feet = new Map();
let drift = 0, initial = 0;
for (let f = 0; f < t.frameCount; f++) {
	for (const version of [prior, t]) {
		const { sk, out } = palms(version, model, f);
		for (const side of ["Left", "Right"]) {
			for (const [part, point] of Object.entries(footSolePoints(sk, out, side))) {
				const key = (version === t) + side + part;
				if (!f) feet.set(key, point);
				const start = feet.get(key);
				if (version === t) drift = Math.max(drift, dist(start, point));
				else initial = Math.max(initial, dist(start, point));
			}
		}
	}
}
console.log("sole drift (m)", initial, drift);
assert(drift < 0.001 && drift < initial);
assert.deepEqual(palms(t, model, 30).out, palms(structuredClone(t), model, 30).out);
raw.grasps.body[10][1] = 4;
assert.throws(() => decodeRawTrack(raw, skeletonFor(track.rig)), /RAW_TRACK_INVALID/);

function knee({ sk, out }) {
	const p = name => out.P[sk.index["Right" + name]];
	return angle(sub(p("Leg"), p("UpLeg")), sub(p("Foot"), p("Leg")));
}
const straight = { ...t, grasps: { ...t.grasps, bend: false } };
assert(knee(palms(t, model, contact)) > knee(palms(straight, model, contact)) + 20);
assert(!t.grasps.frames.some(row => row?.some(p => p.sip)));

const mug = scene("mug", [0.12, 0.1, 0.08]);
const drink = clipTrack(mug.clip, 0, { spec: mug.spec, scene: { props: [mug.item] } });
const f = 48, grip = drink.grasps.frames[f][0];
assert.equal(grip.sip.weight, 1);
const { anchors, sk, out } = palms(drink, model, f);
const delta = heldObjectDelta(anchors, grip.bits, grip.weight);
const cup = applyRigidDelta(delta, mug.prop.pos.slice(3 * f, 3 * f + 3), mug.prop.quat.slice(4 * f, 4 * f + 4));
const rim = add(cup.pos, apply(matFromQuat(cup.quat), grip.sip.rim));
const lips = add(out.P[sk.index.Head], apply(out.R[sk.index.Head], sk.landmarks.mouth));
assert(dist(lips, rim) < 0.001);
console.log("PASS grasp body");
