import assert from "node:assert/strict";
import { fixtures, scene, palms } from "../../tools/lowvis/interaction-scenes.mjs";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { applyRigidDelta, heldObjectDelta } from "../../src/figure-hand-frames.js";
import { validGrasps } from "../../src/figure-grasp.js";
import { bonePoint } from "../../src/motion3/compiler/skeleton.js";
import { add, apply, dist, matFromQuat, mul, sub, T } from "../../src/motion3/compiler/math.js";
import { capsuleDepth } from "../../src/motion3/shapes.js";

const model = "y-bot-tpose";
function face(id, size, hand, x) {
	const spec = { demo: "face", a: [[0, "idle"], [5, "hold", { prop: id, hand, over: 16 }],
		[26, "pose", { [hand]: [x, 0.55, 0.13], over: 22 }]] };
	const item = { id, size, at: [hand === "R" ? -0.18 : 0.18, 0.8, 0.38], moves: true };
	const { clip } = buildClip(structuredClone(spec), { frames: 75, characters: [{ id: "a", at: [0, 0], heading: 0 }], props: [item] });
	return { t: clipTrack(clip, 0, { spec }), prop: clip.props[0] };
}

const phone = [0.075, 0.15, 0.012];
for (const [id, hand, kind] of [["téléphone", "R", "call"], ["phone", "L", "call"], ["apple", "R", "bite"]]) {
	const sign = hand === "R" ? -1 : 1, f = 48;
	const { t, prop } = face(id, kind === "call" ? phone : [0.08, 0.08, 0.08], hand, sign * 0.14);
	assert(validGrasps(t.grasps, t.frameCount));
	const grip = t.grasps.frames[f][0];
	assert.equal(grip.sip?.kind, kind);
	assert.equal(grip.sip.weight, 1);
	assert.equal(t.grasps.frames.at(-1)[0].sip.weight, 1, "keeps the pose through the cut");
	const { anchors, sk, out } = palms(t, model, f);
	const delta = heldObjectDelta(anchors, grip.bits, grip.weight);
	const obj = applyRigidDelta(delta, prop.pos.slice(3 * f, 3 * f + 3), prop.quat.slice(4 * f, 4 * f + 4));
	const point = add(obj.pos, apply(matFromQuat(obj.quat), grip.sip.rim));
	const j = sk.index.Head, { headCentre, headRadii, mouth } = sk.landmarks;
	const ear = [sign * (headRadii[0] + 0.003), -0.22 * headRadii[1], 0];
	const target = kind === "call" ? add(bonePoint(out, j, headCentre), apply(mul(out.R[j], T(sk.restWorldRot[j])), ear)) : bonePoint(out, j, mouth);
	assert(dist(point, target) < 0.001, id + " contact " + dist(point, target));
	grip.sip.kind = "unknown";
	assert(!validGrasps(t.grasps, t.frameCount));
}
assert(!face("phone", phone, "R", -0.02).t.grasps.frames.some(row => row?.[0].sip), "reading a phone");
assert(!face("book", phone, "R", -0.14).t.grasps.frames.some(row => row?.[0].sip), "unrelated object");

// Both sides of the carton and both actors during the transfer must touch
// the same surface after smoothing without pulling the prop off its path.
for (const [id, size] of fixtures.slice(3)) {
	const { clip, prop, spec } = scene(id, size);
	const f = id === "box" ? 35 : id === "handoff" ? 45 : 51;
	const R = matFromQuat(prop.quat.slice(4 * f, 4 * f + 4));
	const pos = sub(prop.pos.slice(3 * f, 3 * f + 3), apply(R, [0, size[1] / 2, 0]));
	const entry = { R, pos, renderer: "box", half: size.map(x => x / 2) };
	for (const i of clip.characters.keys()) {
		const t = clipTrack(clip, i, { spec });
		const { sk, out } = palms(t, model, f);
		for (const grip of t.grasps.frames[f]) {
			const side = grip.mask === 1 ? "Left" : "Right";
			let depth = -Infinity;
			for (const finger of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
				for (const n of [2, 3]) {
					const j = sk.index[side + "Hand" + finger + n];
					depth = Math.max(depth, capsuleDepth(entry, out.P[sk.parent[j]], out.P[j], 0.009));
				}
			}
			assert(Math.abs(depth) < 0.001, id + " " + side + " depth " + depth);
		}
	}
}
console.log("PASS calls, bites, box and handoffs");
