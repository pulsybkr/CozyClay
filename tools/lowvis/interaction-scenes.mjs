import assert from "node:assert/strict";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { validateClip } from "../../src/lowvis/clip.js";
import { carryState } from "../../src/character-playback.js";
import { contactWeights } from "../../src/figure-arm-ik.js";
import { handCurlsAt } from "../../src/figure-hands.js";
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { canonicalPalmFrames } from "../../src/figure-hand-frames.js";

export const fixtures = Object.entries({
	mug: [0.12, 0.1, 0.08], bottle: [0.07, 0.24, 0.07], phone: [0.075, 0.15, 0.012],
	box: [0.3, 0.2, 0.25], handoff: [0.16, 0.1, 0.08], airborne: [0.16, 0.1, 0.08],
});

export function scene(id, size) {
	const airborne = id === "airborne";
	if (airborne) id = "handoff";
	const both = id === "box", pass = id === "handoff", mug = id === "mug";
	const at = [both || pass ? 0 : -0.18, 0.75 + size[1] / 2, 0.38];
	const item = { id, size, at, moves: true };
	if (mug) item.parts = [
		{ name: "body", at: [0.02, 0, 0], size: [0.08, 0.1, 0.08] },
		{ name: "handle", at: [-0.052, 0, 0], size: [0.016, 0.07, 0.016] },
		...[1, -1].map(s => ({ name: s > 0 ? "top" : "bottom", at: [-0.036, s * 0.03, 0], size: [0.032, 0.01, 0.016] })),
	];
	const characters = [{ id: "a", at: [pass ? -0.3 : 0, 0], heading: 0 }];
	const hand = both ? "both" : pass ? "L" : "R";
	const grip = mug ? { part: "handle" } : pass ? [-0.08, 0, 0] : undefined;
	const spec = { demo: id, a: [[0, "idle"], [5, "hold", { prop: id, hand, at: grip, over: 16 }]] };
	if (pass) {
		characters.push({ id: "b", at: [0.3, 0], heading: 0 });
		if (airborne) {
			spec.a.push([22, "pose", { L: [0.22, 0.18, 0.32], over: 17 }], [58, "release", { prop: id }],
				[61, "pose", { L: "rest", over: 18 }]);
			spec.b = [[0, "idle"], [31, "hold", { prop: id, hand: "R", at: [0.08, 0, 0], over: 15 }],
				[61, "pose", { R: [-0.08, 0.2, 0.32], over: 13 }], [76, "place", { prop: id, at: [0.2, at[1], at[2]], over: 18 }]];
		} else {
			spec.a.push([50, "release", { prop: id }]);
			spec.b = [[0, "idle"], [26, "hold", { prop: id, hand: "R", at: [0.08, 0, 0], over: 14 }],
				[55, "pose", { R: [-0.2, 0.22, 0.3], over: 12 }], [70, "place", { prop: id, at, over: 18 }]];
		}
	} else {
		const lift = both ? { L: [0.17, 0.2, 0.35], R: [-0.17, 0.2, 0.35] }
			: { R: mug ? [-0.09, 0.55, 0.16] : [-0.2, 0.25, 0.32] };
		spec.a.push([26, "pose", { ...lift, over: 22 }], [58, "place", { prop: id, at, over: 24 }]);
	}
	const table = { id: "table", size: [1.2, 0.75, 0.6], at: [0, 0.375, 0.55] };
	const { clip } = buildClip(structuredClone(spec), { frames: 100, characters, props: [table, item] });
	assert(validateClip(clip).ok);
	return { clip, spec, item, prop: clip.props.find(p => p.id === id) };
}

export function palms(t, model, f) {
	const qs = t.bones.map((_, b) => {
		const k = 4 * (f * t.bones.length + b);
		return Array.from(t.rot.slice(k, k + 4));
	});
	const from = skeletonFor(t.rig), sk = skeletonFor(model);
	const { carry, src, out, anchors } = carryState(from, sk, qs, Array.from(t.hips.slice(f * 3, f * 3 + 3)), {
		grasps: t.grasps, graspFrame: f, ikWeights: contactWeights(t.contacts, f), handCurls: handCurlsAt(t.handPoses, f),
	});
	return { anchors, hands: canonicalPalmFrames(from, sk, carry.rest, src, out), sk, out, src, from };
}
