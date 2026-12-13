// Run with a Video Studio cast.json and two member names. No assets are written.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { validateClip } from "../../src/lowvis/clip.js";
import { INDEX, JOINT_COUNT } from "../../src/lowvis/rig17.js";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { registerCastRigs } from "../../src/character-rig.js";
import { carryState } from "../../src/character-playback.js";
import { contactWeights } from "../../src/figure-arm-ik.js";
import { handCurlsAt } from "../../src/figure-hands.js";
import { extractPropHoldTrack, heldObjectDelta, holdEdgeWeight, applyRigidDelta } from "../../src/figure-hand-frames.js";
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { rigScale } from "../../src/motion3/compiler/skeleton.js";
import { capsuleDepth } from "../../src/motion3/shapes.js";
import { canonicalPalmFrames } from "../../src/figure-hand-frames.js";
import { add, apply, matFromQuat, dist, sub } from "../../src/motion3/compiler/math.js";

const [file, ...names] = process.argv.slice(2);
assert(file && names.length === 2, "Expected cast.json and two member names");
const { members } = JSON.parse(readFileSync(file, "utf8"));
const skins = registerCastRigs(names.map(name => members[name].skin));
assert.notEqual(skins[0].model, skins[1].model);

function scene(id, size) {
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
		spec.a.push([50, "release", { prop: id }]);
		spec.b = [[0, "idle"], [26, "hold", { prop: id, hand: "R", at: [0.08, 0, 0], over: 14 }],
			[55, "pose", { R: [-0.2, 0.22, 0.3], over: 12 }], [70, "place", { prop: id, at, over: 18 }]];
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

function palms(t, model, f) {
	const qs = t.bones.map((_, b) => {
		const k = 4 * (f * t.bones.length + b);
		return Array.from(t.rot.slice(k, k + 4));
	});
	const from = skeletonFor(t.rig), sk = skeletonFor(model);
	const { carry, src, out } = carryState(from, sk, qs, Array.from(t.hips.slice(f * 3, f * 3 + 3)), {
		grasps: t.grasps, graspFrame: f, ikWeights: contactWeights(t.contacts, f), handCurls: handCurlsAt(t.handPoses, f),
	});
	return { hands: canonicalPalmFrames(from, sk, carry.rest, src, out), sk, out, src, from };
}

// These fixtures have unrotated local parts. Motion3 expects a bottom pivot.
function depth(item, pose, sk, state, side, baseOnly = false) {
	const R = matFromQuat(pose.quat);
	let worst = -Infinity;
	for (const part of item.parts ?? [{ at: [0, 0, 0], size: item.size }]) {
		const half = part.size.map(n => n / 2);
		const pos = add(pose.pos, apply(R, sub(part.at, [0, half[1], 0])));
		const entry = { pos, R, half, renderer: item.id === "bottle" ? "cylinder" : "box" };
		for (const finger of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
			for (const n of [2, 3]) {
				if (baseOnly && n !== 2) continue;
				const j = sk.index[side + "Hand" + finger + n];
				if (j === undefined) continue;
				worst = Math.max(worst, capsuleDepth(entry, state.P[sk.parent[j]], state.P[baseOnly ? sk.parent[j] : j], 0.009 * rigScale(sk, "hand")));
			}
		}
	}
	return worst;
}

function measure({ clip, spec, prop, item }, cast) {
	const tracks = clip.characters.map((_, i) => clipTrack(clip, i, { spec, scene: { props: [item] }, existing: { props: { bottle: { cylinder: true } } } }));
	const { hand, holder } = extractPropHoldTrack(clip, prop, 0);
	const peaks = {}, ankles = new Map();
	function peak(key, value, f) {
		assert(Number.isFinite(value), key);
		if (!peaks[key] || peaks[key].mm < value * 1000) peaks[key] = { mm: value * 1000, f };
	}
	let shared = 0, prev, velocity;
	for (let f = 0; f < clip.frameCount; f++) {
		const poses = tracks.map((t, i) => palms(t, cast[i].model, f));
		const hands = poses.map(p => p.hands);
		const active = clip.characters.map(c => c.holds?.[f] ?? 0);
		const joint = active.filter(Boolean).length === 2;
		if (joint) shared++;
		const weight = holdEdgeWeight(hand, f, 3, holder);
		const delta = heldObjectDelta(hands[holder ? holder[f] - 1 : 0], hand[f], weight);
		const pos = Array.from(prop.pos.slice(f * 3, f * 3 + 3));
		const quat = Array.from(prop.quat.slice(f * 4, f * 4 + 4));
		const object = applyRigidDelta(delta, pos, quat), corrected = object.pos;
		const now = [pos, corrected];
		if (prev) {
			const v = now.map((p, i) => sub(p, prev[i]));
			if (velocity) v.forEach((p, i) => peak(i ? "vrmAccel" : "baseAccel", dist(p, velocity[i]), f));
			velocity = v;
		}
		prev = now;
		for (const [i, c] of clip.characters.entries()) {
			for (const [bit, side] of [[1, "Left"], [2, "Right"]]) {
				const foot = k => Array.from(c.pos.slice(k, k + 3));
				const j = INDEX[side + "Foot"] * 3;
				peak("baseFoot", dist(foot(j), foot(j + f * JOINT_COUNT * 3)), f);
				const { sk, out, src, from } = poses[i];
				const ankle = out.P[sk.index[side + "Foot"]];
				if (!f) ankles.set(i + side, ankle);
				peak("vrmFoot", dist(ankles.get(i + side), ankle), f);
				if (!(active[i] & bit)) continue;
				const { skelPos, figPos } = hands[i][side];
				peak("baseDepth", depth(item, { pos, quat }, from, src, side), f);
				const d = depth(item, object, sk, out, side);
				peak("depth", d, f);
				peak("knuckle", depth(item, object, sk, out, side, true), f);
				if (f >= 35 && f <= 48) peak("midDepth", d, f);
				peak("raw", dist(skelPos, figPos), f);
				const residual = dist(applyRigidDelta(delta, skelPos, quat).pos, figPos);
				peak("residual", residual, f);
				if (joint) peak("shared", residual, f);
			}
		}
	}
	assert(peaks.raw && peaks.midDepth && !hand.at(-1));
	if (prop.id === "handoff") assert(shared && holder.includes(2));
	if (prop.id === "box") assert(hand.includes(3));
	return { sharedFrames: shared, ...Object.fromEntries(Object.entries(peaks).map(([k, v]) => [k, v.mm.toFixed(1) + "@" + v.f])) };
}

for (const [id, size] of Object.entries({ mug: [0.12, 0.1, 0.08], bottle: [0.07, 0.24, 0.07],
	phone: [0.075, 0.15, 0.012], box: [0.3, 0.2, 0.25], handoff: [0.16, 0.1, 0.08] })) {
	const sample = scene(id, size);
	for (const order of [0, 1]) console.log(id, names[order], JSON.stringify(measure(sample, [skins[order], skins[1 - order]])));
}
