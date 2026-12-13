// Run with a Video Studio cast.json and two member names. No assets are written.
import { fixtures, scene, palms } from "./interaction-scenes.mjs";
import { footSolePoints } from "../../src/figure-leg-ik.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { INDEX, JOINT_COUNT } from "../../src/lowvis/rig17.js";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { registerCastRigs } from "../../src/character-rig.js";
import { extractPropHoldTrack, heldObjectDelta, holdEdgeWeight, applyRigidDelta } from "../../src/figure-hand-frames.js";
import { rigScale } from "../../src/motion3/compiler/skeleton.js";
import { capsuleDepth } from "../../src/motion3/shapes.js";
import { add, apply, matFromQuat, dist, sub } from "../../src/motion3/compiler/math.js";

const [file, ...names] = process.argv.slice(2);
assert(file && names.length === 2, "Expected cast.json and two member names");
const { members } = JSON.parse(readFileSync(file, "utf8"));
const skins = registerCastRigs(names.map(name => members[name].skin));
assert.notEqual(skins[0].model, skins[1].model);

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
	const peaks = {}, ankles = new Map(), shifts = new Map();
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
		const driver = poses[holder ? holder[f] - 1 : 0];
		const delta = heldObjectDelta(driver?.anchors ?? driver?.hands, hand[f], weight);
		const pos = Array.from(prop.pos.slice(f * 3, f * 3 + 3));
		const quat = Array.from(prop.quat.slice(f * 4, f * 4 + 4));
		const object = applyRigidDelta(delta, pos, quat), corrected = object.pos;
		const sip = tracks[0].grasps?.frames[f]?.[0].sip;
		if (sip?.weight === 1) {
			const { sk, out } = poses[0], j = sk.index.Head;
			peak("rim", dist(add(corrected, apply(matFromQuat(object.quat), sip.rim)), add(out.P[j], apply(out.R[j], sk.landmarks.mouth))), f);
		}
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
				for (const [part, point] of Object.entries(footSolePoints(sk, out, side))) {
					const key = i + side + part;
					if (!f) ankles.set(key, point);
					const start = ankles.get(key);
					peak(part, Math.hypot(point[0] - start[0], point[2] - start[2]), f);
					peak("vertical", Math.abs(point[1] - start[1]), f);
				}
				peak("vrmFoot", dist(ankles.get(i + side), ankle), f);
				const anchor = poses[i].anchors?.[side] ?? hands[i][side];
				const shift = sub(hands[i][side].figPos, anchor.figPos);
				if (f) peak("step", dist(shift, shifts.get(i + side)), f);
				shifts.set(i + side, shift);
				if (!(active[i] & bit)) continue;
				const { skelPos, figPos } = hands[i][side];
				peak("baseDepth", depth(item, { pos, quat }, from, src, side), f);
				const d = depth(item, object, sk, out, side);
				peak("depth", d, f);
				peak("gap", Math.max(0, -d), f);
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

for (const [id, size] of fixtures) {
	const sample = scene(id, size);
	for (const order of [0, 1]) console.log(id, names[order], JSON.stringify(measure(sample, [skins[order], skins[1 - order]])));
}
