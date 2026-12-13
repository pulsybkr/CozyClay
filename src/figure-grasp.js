import { drinkCues } from "./figure-drink.js";
// Store the held geometry in the source wrist frame so placement and actor scale
// do not need to be reapplied when the final VRM is chosen.
import { INDEX, JOINT_COUNT, qAxisAngle, qConj, qMul, qRotate } from "./lowvis/rig17.js";
import { add, apply, matFromQuat, mul, scale, sub, T } from "./motion3/compiler/math.js";
import { rigScale } from "./motion3/compiler/skeleton.js";
import { capsuleDepth } from "./motion3/shapes.js";
import { extractPropHoldHands, extractPropHoldTrack, holdEdgeWeight, heldObjectDelta } from "./figure-hand-frames.js";
import { palmLocalOffset } from "./figure-arm-ik.js";
import { fitWrists, wristOffsets, settleContacts } from "./figure-grasp-wrist.js";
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
		const sip = drinkCues(c, prop, parts, bits.map((b, f) => b & hand?.[f] & automatic[f]));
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
				(frames[f] ??= []).push({ mask, shape, ...(sip[f] ? { sip: sip[f] } : {}), bits: hand?.[f] ?? 0, weight: holdEdgeWeight(hand, f, 3, holder),
					offset: scale(qRotate(undo, offset), inv), q: qMul(undo, prop.quat.slice(4 * f, 4 * f + 4)) });
			}
		}
	}
	return frames.some(Boolean) ? { shapes, frames } : null;
}

export function validGrasps(g, count) {
	const vec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
	const pose = p => vec(p?.offset) && vec(p.q, 4) && Math.abs(Math.hypot(...p.q) - 1) < 0.001;
	if (g?.manual !== undefined && !(Array.isArray(g.manual) && g.manual.length === count && g.manual.every(v => [0, 1, 2, 3].includes(v)))) return false;
	if (g?.bend !== undefined && typeof g.bend !== "boolean" &&
		!(Array.isArray(g.bend) && g.bend.length === count && g.bend.every(v => typeof v === "boolean"))) return false;
	if (g?.body !== undefined && !(Array.isArray(g.body) && g.body.length === count &&
		g.body.every(row => row === null || vec(row, 7) && row.every((x, i) => Math.abs(x) <= (i < 3 ? 0.025 : i < 5 ? 3 : 30))))) return false;
	return Array.isArray(g?.shapes) && g.shapes.every(parts => Array.isArray(parts) && parts.length <= 16 &&
		parts.every(p => pose(p) && vec(p.half) && p.half.every(x => x > 0) && ["sphere", "box", "cylinder"].includes(p.renderer))) &&
		Array.isArray(g.frames) && g.frames.length === count && g.frames.every(row => row === null || (Array.isArray(row) &&
			row.every(p => pose(p) && Number.isInteger(p.shape) && g.shapes[p.shape] && [1, 2, 3].includes(p.mask) &&
				(p.sip === undefined || ([undefined, "drink", "call", "bite"].includes(p.sip?.kind) && vec(p.sip?.rim) && Number.isFinite(p.sip.weight) && p.sip.weight >= 0 && p.sip.weight <= 1)) &&
				[0, 1, 2, 3].includes(p.bits) && Number.isFinite(p.weight) && p.weight >= 0 && p.weight <= 1)));
}

export function graspEntriesAt(g, row, from, src, palms) {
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
const offsets = new WeakMap(), fists = new WeakMap();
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
	const entries = graspEntriesAt(g, row.filter(p => p.mask !== 3), from, src, null);
	const curls = { Left: HAND_CURL.fist, Right: HAND_CURL.fist };
	if (!fists.has(sk)) fists.set(sk, applyHandPoses(sk, { P: sk.restWorldPos, R: sk.restWorldRot }, curls));
	const closed = fists.get(sk);
	const fitted = fitCurls(sk, closed, curls, entries, radius);
	const result = wristOffsets(sk, fitted, entries, radius);
	result.geometry = { entries, closed };
	cache.set(row, result);
	return result;
}

// The minimum of bounded ramps anticipates an opening before collision.
// Sample in wrist space, including the smoothed wrist adjustment. No previous
// rendered frame is needed when scrubbing or exporting in reverse order.
const curlCache = new WeakMap();
function smoothCurls(sk, g, f, sample, radius, defaults) {
	let byTrack = curlCache.get(sk);
	if (!byTrack) curlCache.set(sk, byTrack = new WeakMap());
	const { frames } = g;
	let cache = byTrack.get(frames);
	if (!cache) byTrack.set(frames, cache = new Map());
	const target = n => {
		if (!cache.has(n)) {
			const { entries, closed } = sample(frames[n]).geometry;
			const pose = fitWrists(sk, closed, frames, n, sample, true);
			const limit = { Left: HAND_CURL.fist, Right: HAND_CURL.fist };
			cache.set(n, fitCurls(sk, pose, limit, entries, radius, true));
		}
		return cache.get(n);
	};
	const out = {};
	for (const [i, side] of sides.entries()) {
		if (g.manual?.[f] & (1 << i)) continue;
		let nearest = 8, reference;
		const max = HAND_CURL.fist.slice();
		for (let n = Math.max(0, f - 7); n <= Math.min(f + 7, frames.length - 1); n++) {
			if (!frames[n]?.some(p => p.mask === 1 << i)) continue;
			const v = target(n)[side], d = Math.abs(n - f);
			if (d < nearest) { nearest = d; reference = v; }
			for (let j = 0; j < 5; j++) max[j] = Math.min(max[j], v[j] + d * 0.14);
		}
		if (!reference) continue;
		const w = Math.min(1, nearest / 6);
		// During the release the baked pose still contains the old fist.
		const free = nearest && nearest <= 4 && frames[f - nearest]?.some(p => p.mask === 1 << i)
			? HAND_CURL.relaxed : defaults[side];
		out[side] = max.map((cap, j) => Math.min(cap, reference[j] + (free[j] - reference[j]) * w));
	}
	return out;
}

export function fitGrasp(sk, state, opts, from, src, palms) {
	const { grasps, graspFrame: f, handCurls } = opts;
	const radius = 0.009 * rigScale(sk, "hand");
	const sample = row => sampleOffsets(sk, from, grasps, row, radius);
	const adjusted = fitWrists(sk, state, grasps.frames, f, sample);
	if (grasps.frames[f]?.some(p => p.mask === 3)) {
		return fitCurls(sk, adjusted, handCurls, graspEntriesAt(grasps, grasps.frames[f], from, src, palms), radius);
	}
	const curls = smoothCurls(sk, grasps, f, sample, radius, handCurls);
	const pose = applyHandPoses(sk, adjusted, curls);
	const row = grasps.frames[f];
	return row ? settleContacts(sk, state, pose, graspEntriesAt(grasps, row, from, src, palms), radius) : pose;
}

// Each chain is independent. Sample all five at once, keeping the tightest
// non-intersecting curl or the shallowest penetration if the knuckle is inside.
function fitCurls(sk, state, handCurls, entries, radius, valuesOnly = false) {
	const best = {}, scores = {};
	for (const [i, side] of sides.entries()) if (entries[i].length) {
		best[side] = handCurls[side].slice();
		scores[side] = fingers.map(() => Infinity);
	}
	for (let sample = 0; sample <= 8; sample++) {
		const step = valuesOnly ? sample : 8 - sample;
		const curls = {};
		for (const side of Object.keys(best)) curls[side] = handCurls[side].map(v => v * step / 8);
		const { P } = step === 8 ? state : applyHandPoses(sk, state, curls);
		for (const [i, side] of sides.entries()) {
			if (!best[side]) continue;
			for (const [k, name] of fingers.entries()) {
				if (!valuesOnly && scores[side][k] === 0) continue;
				const base = side + "Hand" + name;
				const a = P[sk.index[base + 1]], b = P[sk.index[base + 2]], c = P[sk.index[base + 3]];
				if (!a || !b || !c) continue;
				let depth = -Infinity;
				for (const e of entries[i]) depth = Math.max(depth, capsuleDepth(e, a, b, radius), capsuleDepth(e, b, c, radius));
				const score = Math.max(0, depth);
				if (score < scores[side][k] || (valuesOnly && score === 0 && best[side][k] >= curls[side][k] - 0.126)) {
					scores[side][k] = score;
					best[side][k] = curls[side][k];
				}
			}
		}
	}
	return valuesOnly ? best : applyHandPoses(sk, state, best);
}
