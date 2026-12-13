// Store the held geometry in the source wrist frame so placement and actor scale
// do not need to be reapplied when the final VRM is chosen.
import { INDEX, JOINT_COUNT, qAxisAngle, qConj, qMul, qRotate } from "./lowvis/rig17.js";
import { add, apply, matFromQuat, mul, scale, sub, T } from "./motion3/compiler/math.js";
import { rigScale } from "./motion3/compiler/skeleton.js";
import { capsuleDepth } from "./motion3/shapes.js";
import { extractPropHoldHands, extractPropHoldTrack, holdEdgeWeight, heldObjectDelta } from "./figure-hand-frames.js";
import { palmLocalOffset } from "./figure-arm-ik.js";
import { fitWrists, wristOffsets } from "./figure-grasp-wrist.js";
import { applyHandPoses, HAND_CURL } from "./figure-hands.js";

const sides = ["Left", "Right"];
const fingers = ["Thumb", "Index", "Middle", "Ring", "Pinky"];
const xyz = ([x, y, z] = [0, 0, 0]) => qMul(qMul(qAxisAngle([1, 0, 0], x * Math.PI / 180),
	qAxisAngle([0, 1, 0], y * Math.PI / 180)), qAxisAngle([0, 0, 1], z * Math.PI / 180));

export function graspTrack(clip, index, scene, automatic, existing) {
	if (!automatic.some(Boolean)) return null;
	const c = clip.characters[index], inv = 1 / (c.scale ?? 1);
	const frames = Array(clip.frameCount).fill(null), shapes = [];
	for (const prop of clip.props ?? []) {
		if (!prop.by?.some(ids => ids?.includes(c.id))) continue;
		const bits = extractPropHoldHands(clip, prop, index);
		if (!bits) continue;
		const { hand, holder } = extractPropHoldTrack(clip, prop, index);
		const parts = scene?.props?.find(p => p.id === prop.id)?.parts;
		const kind = existing?.props?.[prop.id]?.cylinder ? "cylinder" : prop.shape;
		const shape = shapes.push((parts?.length ? parts.slice(0, 16) : [{ size: prop.size, at: [0, 0, 0] }]).map(p => ({
			half: scale(p.size, inv / 2), offset: scale(p.at, inv), q: xyz(p.turn),
			renderer: !parts?.length && ["sphere", "cylinder"].includes(kind) ? kind : "box",
		}))) - 1;
		for (let f = 0; f < frames.length; f++) {
			for (const [side, mask] of [1, 2].entries()) {
				if (!(bits[f] & automatic[f] & mask)) continue;
				const j = f * JOINT_COUNT + INDEX[sides[side] + "Hand"];
				const undo = qConj(c.quat.slice(4 * j, 4 * j + 4));
				const offset = sub(prop.pos.slice(3 * f, 3 * f + 3), c.pos.slice(3 * j, 3 * j + 3));
				(frames[f] ??= []).push({ mask, shape, bits: hand?.[f] ?? 0, weight: holdEdgeWeight(hand, f, 3, holder),
					offset: scale(qRotate(undo, offset), inv), q: qMul(undo, prop.quat.slice(4 * f, 4 * f + 4)) });
			}
		}
	}
	return frames.some(Boolean) ? { shapes, frames } : null;
}

export function validGrasps(g, count) {
	const vec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
	const pose = p => vec(p?.offset) && vec(p.q, 4) && Math.abs(Math.hypot(...p.q) - 1) < 0.001;
	if (g?.body !== undefined && !(Array.isArray(g.body) && g.body.length === count &&
		g.body.every(row => vec(row, 7) && row.every((x, i) => Math.abs(x) <= (i < 3 ? 0.025 : i < 5 ? 3 : 30))))) return false;
	return Array.isArray(g?.shapes) && g.shapes.every(parts => Array.isArray(parts) && parts.length <= 16 &&
		parts.every(p => pose(p) && vec(p.half) && p.half.every(x => x > 0) && ["sphere", "box", "cylinder"].includes(p.renderer))) &&
		Array.isArray(g.frames) && g.frames.length === count && g.frames.every(row => row === null || (Array.isArray(row) &&
			row.every(p => pose(p) && Number.isInteger(p.shape) && g.shapes[p.shape] && [1, 2, 3].includes(p.mask) &&
				[0, 1, 2, 3].includes(p.bits) && Number.isFinite(p.weight) && p.weight >= 0 && p.weight <= 1)));
}

function entriesAt(g, row, from, src, palms) {
	const result = [[], []];
	for (const p of row) {
		const j = from.index[sides[p.mask & 1 ? 0 : 1] + "Hand"];
		const delta = heldObjectDelta(palms, p.bits, p.weight);
		const turn = mul(src.R[j], T(from.restWorldRot[j]));
		let centre = add(src.P[j], apply(turn, p.offset)), rot = mul(turn, matFromQuat(p.q));
		if (delta) {
			centre = add(delta.pos, qRotate(delta.quat, centre));
			rot = mul(matFromQuat(delta.quat), rot);
		}
		for (const part of g.shapes[p.shape]) {
			const R = mul(rot, matFromQuat(part.q)), { half, renderer } = part;
			const pos = sub(add(centre, apply(rot, part.offset)), apply(R, [0, half[1], 0]));
			for (let i = 0; i < 2; i++) if (p.mask & (1 << i)) result[i].push({ half, renderer, R, pos });
		}
	}
	return result;
}

// A wrist-relative shape can be fitted once in the target rest frame.
// Align source and target palm centres, as the arm solver does on contact.
const offsets = new WeakMap();
function sampleOffsets(sk, from, g, row, radius) {
	let cache = offsets.get(sk);
	if (!cache) offsets.set(sk, cache = new WeakMap());
	if (cache.has(row)) return cache.get(row);
	const src = { P: from.restWorldPos.slice(), R: from.restWorldRot };
	for (const side of sides) {
		const a = from.index[side + "Hand"], b = sk.index[side + "Hand"];
		if (a === undefined || b === undefined) continue;
		const palm = add(sk.restWorldPos[b], apply(sk.restWorldRot[b], palmLocalOffset(sk, side)));
		src.P[a] = sub(palm, apply(src.R[a], palmLocalOffset(from, side)));
	}
	// Older two-hand tracks only stored the left wrist frame. Keep their finger fit.
	const entries = entriesAt(g, row.filter(p => p.mask !== 3), from, src, null);
	const curls = { Left: HAND_CURL.fist, Right: HAND_CURL.fist };
	const closed = applyHandPoses(sk, { P: sk.restWorldPos, R: sk.restWorldRot }, curls);
	const fitted = fitCurls(sk, closed, curls, entries, radius);
	const result = wristOffsets(sk, fitted, entries, radius);
	cache.set(row, result);
	return result;
}

export function fitGrasp(sk, state, opts, from, src, palms) {
	const { grasps, graspFrame: f, handCurls } = opts;
	const radius = 0.009 * rigScale(sk, "hand");
	const adjusted = fitWrists(sk, state, grasps.frames, f, row => sampleOffsets(sk, from, grasps, row, radius));
	if (!grasps.frames[f]) return adjusted;
	const entries = entriesAt(grasps, grasps.frames[f], from, src, palms);
	return fitCurls(sk, adjusted, handCurls, entries, radius);
}

// Each chain is independent. Sample all five at once, keeping the tightest
// non-intersecting curl or the shallowest penetration if the knuckle is inside.
function fitCurls(sk, state, handCurls, entries, radius) {
	const best = {}, scores = {};
	for (const [i, side] of sides.entries()) if (entries[i].length) {
		best[side] = handCurls[side].slice();
		scores[side] = fingers.map(() => Infinity);
	}
	for (let step = 8; step >= 0; step--) {
		const curls = {};
		for (const side of Object.keys(best)) curls[side] = handCurls[side].map(v => v * step / 8);
		const { P } = step === 8 ? state : applyHandPoses(sk, state, curls);
		for (const [i, side] of sides.entries()) {
			if (!best[side]) continue;
			for (const [k, name] of fingers.entries()) {
				if (scores[side][k] === 0) continue;
				const base = side + "Hand" + name;
				const a = P[sk.index[base + 1]], b = P[sk.index[base + 2]], c = P[sk.index[base + 3]];
				if (!a || !b || !c) continue;
				let depth = -Infinity;
				for (const e of entries[i]) depth = Math.max(depth, capsuleDepth(e, a, b, radius), capsuleDepth(e, b, c, radius));
				const score = Math.max(0, depth);
				if (score < scores[side][k]) {
					scores[side][k] = score;
					best[side][k] = curls[side][k];
				}
			}
		}
	}
	return applyHandPoses(sk, state, best);
}
