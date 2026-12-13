import assert from "node:assert/strict";
import { scene, palms } from "../../tools/lowvis/interaction-scenes.mjs";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { footSolePoints } from "../../src/figure-leg-ik.js";
import { dist } from "../../src/motion3/compiler/math.js";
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
console.log("PASS grasp body");
