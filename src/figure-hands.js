// Finger poses for skinned VRM / imported figures (G3).
// Vocabulary: "relaxed" (default free hand), "open" (fingers extended), "fist" (default holding hand), "point" (index extended).
// The lowvis engine keeps its one-piece hand; hand poses travel as a compact per-frame byte mask (low 2 bits Left,
// next 2 bits Right) on the take and are applied to the figure's canonical finger bones before retargeting, with a
// deterministic 5-frame S-curve blend across pose changes. Figures without finger bones (cube/block) are untouched.
// Browser-safe and node-safe: no three.js, no node:* imports.
import { add, apply, axisRot, mul, T } from "./motion3/compiler/math.js";
import { handGrips } from "./lowvis/grip.js";

/** Ordered hand pose vocabulary (index === 2-bit code stored in RawTrack.handPoses). */
export const HAND_POSES = Object.freeze(["relaxed", "open", "fist", "point"]);
const POSE_CODE = Object.freeze(Object.fromEntries(HAND_POSES.map((name, idx) => [name, idx])));

/** Finger curl 0..1 per pose: [Thumb, Index, Middle, Ring, Pinky]. */
export const HAND_CURL = Object.freeze({
	open: Object.freeze([0, 0, 0, 0, 0]),
	relaxed: Object.freeze([0.2, 0.3, 0.35, 0.4, 0.45]),
	fist: Object.freeze([0.7, 1, 1, 1, 1]),
	point: Object.freeze([0.6, 0, 1, 1, 1]),
});

// 5-frame causal S-curve blend weights (exact dyadic fractions, sum === 1): zero lag at frame 0, 5-frame transition.
const BLEND_W = [0.125, 0.25, 0.25, 0.25, 0.125];
const FINGERS = ["Index", "Middle", "Ring", "Pinky"];
const FINGER_DEG = [75, 90, 65]; // phalanx 1, 2, 3 max flexion (deg) toward palm
const THUMB_OPP = [35, 20, 15]; // phalanx 1, 2, 3 opposition toward palm (-Z)
const THUMB_FLEX = [18, 35, 45]; // phalanx 1, 2, 3 flexion toward palm (-Y)
const axisCache = new WeakMap();

/** Parse a hand pose name into its 2-bit code (0..3), or -1 if unknown. */
export function parseHandPose(value) {
	if (typeof value !== "string") return -1;
	const code = POSE_CODE[value.trim().toLowerCase()];
	return code === undefined ? -1 : code;
}

/**
 * Extracts a packed per-frame hand pose array (`Uint8Array(F)`: low 2 bits = Left, bits 2..3 = Right) for clip
 * character `index` from `holds` (default `fist` when holding, `relaxed` otherwise) plus explicit `hand` keys
 * inside `spec?.[charId]` (`[f, "pose", { hand: { L?, R? } | "open"|"fist"|"point"|"relaxed" }]`).
 * Returns `null` when every frame is default relaxed on both hands (0 bytes stored).
 */
export function extractHandPoses(clip, index, spec = null, automatic = null, manual = null) {
	const c = clip?.characters?.[index], F = clip?.frameCount ?? 0;
	if (!c || F <= 0) return null;
	const out = new Uint8Array(F);
	const holds = new Uint8Array(F);
	if (c.holds?.length) {
		for (let f = 0; f < Math.min(F, c.holds.length); f++) holds[f] = c.holds[f] & 3;
	} else {
		const grips = handGrips(clip, index);
		for (let f = 0; f < F; f++) holds[f] = (grips.Left?.[f] ? 1 : 0) | (grips.Right?.[f] ? 2 : 0);
	}
	const explicit = [new Map(), new Map()];
	const released = [new Set(), new Set()];
	const grabbed = [new Set(), new Set()];
	const acts = Array.isArray(spec?.[c.id]) ? spec[c.id] : null;
	if (acts) {
		for (const entry of acts) {
			if (!Array.isArray(entry)) continue;
			const [f, verb, o = {}] = entry;
			if (!Number.isFinite(f) || typeof verb !== "string") continue;
			const frame = Math.max(0, Math.min(F - 1, Math.round(f)));
			if (verb === "pose" && o.hand !== undefined) {
				const h = o.hand;
				const lVal = typeof h === "string" ? h : h?.L;
				const rVal = typeof h === "string" ? h : h?.R;
				const lCode = parseHandPose(lVal), rCode = parseHandPose(rVal);
				if (lCode >= 0) explicit[0].set(frame, lCode);
				if (rCode >= 0) explicit[1].set(frame, rCode);
			} else if (verb === "release") {
				const sides = o.hand === "L" ? [0] : o.hand === "R" ? [1] : [0, 1];
				for (const s of sides) released[s].add(frame);
			} else if (verb === "hold" || verb === "carry") {
				const sides = verb === "hold" && o.hand === "L" ? [0] : verb === "hold" && o.hand === "R" ? [1] : [0, 1];
				for (const s of sides) grabbed[s].add(frame);
			}
		}
	}
	for (let side = 0; side < 2; side++) {
		const bit = 1 << side, shift = side * 2;
		let override = -1, explicitAt = -1, lastGrab = -1;
		for (let f = 0; f < F; f++) {
			const holding = Boolean(holds[f] & bit);
			const wasHolding = f > 0 && Boolean(holds[f - 1] & bit);
			if (grabbed[side].has(f)) { lastGrab = f; override = -1; }
			if (released[side].has(f)) override = -1;
			if (holding !== wasHolding && !(holding && explicitAt >= lastGrab)) override = -1;
			if (explicit[side].has(f)) { override = explicit[side].get(f); explicitAt = f; }
			if (manual && override >= 0) manual[f] |= bit;
			if (automatic && holding && override < 0) automatic[f] |= bit;
			const code = override >= 0 ? override : (holding ? POSE_CODE.fist : POSE_CODE.relaxed);
			out[f] |= code << shift;
		}
	}
	return out.some(v => v !== 0) ? out : null;
}

/**
 * Deterministic 5-frame blended finger curls `{ Left: [5], Right: [5] }` at `frame` from a `handPoses` byte array.
 * When `handPoses` is null/absent, uses `fallbackHolds` (`{ Left: 0|1, Right: 0|1 }`, e.g. from X Bot finger curl)
 * to pick `fist` when holding and `relaxed` when free so even legacy takes lose the stiff-plank hand.
 */
export function handCurlsAt(handPoses, frame, fallbackHolds = null) {
	if (!handPoses?.length) {
		return {
			Left: HAND_CURL[fallbackHolds?.Left ? "fist" : "relaxed"],
			Right: HAND_CURL[fallbackHolds?.Right ? "fist" : "relaxed"],
		};
	}
	const n = handPoses.length, f = Math.max(0, Math.min(n - 1, Math.round(frame) || 0));
	const sample = shift => {
		const acc = [0, 0, 0, 0, 0];
		for (let k = 0; k < BLEND_W.length; k++) {
			const idx = Math.max(0, f - k);
			const curl = HAND_CURL[HAND_POSES[(handPoses[idx] >> shift) & 3] ?? "relaxed"];
			const w = BLEND_W[k];
			for (let j = 0; j < 5; j++) acc[j] += curl[j] * w;
		}
		return acc;
	};
	return { Left: sample(0), Right: sample(2) };
}

/** Cached local rest axes `{ z, y }` of each finger bone on canonical skeleton `sk`. */
function fingerMeta(sk) {
	let cached = axisCache.get(sk);
	if (cached) return cached;
	cached = {};
	for (const side of ["Left", "Right"]) {
		const list = [];
		const addChain = (name, fingerIdx, isThumb) => {
			for (let p = 1; p <= 3; p++) {
				const b = sk.index[`${side}Hand${name}${p}`];
				if (b === undefined || b >= sk.names.length) continue;
				const rt = T(sk.restWorldRot[b]);
				list.push({ b, fingerIdx, p: p - 1, isThumb, zAxis: apply(rt, [0, 0, 1]), yAxis: apply(rt, [0, 1, 0]) });
			}
		};
		addChain("Thumb", 0, true);
		FINGERS.forEach((name, idx) => addChain(name, idx + 1, false));
		cached[side] = list;
	}
	axisCache.set(sk, cached);
	return cached;
}

/**
 * Applies finger curls `{ Left: [5], Right: [5] }` onto canonical pose `state` (`{ P, R }` of `sk`).
 * Returns `state` unchanged when `sk` has no finger bones (e.g. cube/block rigs) or `curls` is null.
 */
export function applyHandPoses(sk, state, curls) {
	if (!sk || !state || !curls) return state;
	const meta = fingerMeta(sk);
	if (!meta.Left.length && !meta.Right.length) return state;
	const P = state.P.slice(), R = state.R.slice();
	for (const side of ["Left", "Right"]) {
		const vec = curls[side], chain = meta[side];
		if (!vec || !chain.length) continue;
		const sign = side === "Left" ? -1 : 1;
		for (const item of chain) {
			const c = vec[item.fingerIdx] ?? 0, par = sk.parent[item.b];
			const rBase = mul(R[par], sk.restLocalRot[item.b]);
			let rBone = rBase;
			if (Math.abs(c) > 1e-5) {
				if (item.isThumb) {
					const rOpp = axisRot(item.yAxis, -sign * THUMB_OPP[item.p] * c);
					const rFlex = axisRot(item.zAxis, sign * THUMB_FLEX[item.p] * c);
					rBone = mul(rBase, mul(rOpp, rFlex));
				} else {
					rBone = mul(rBase, axisRot(item.zAxis, sign * FINGER_DEG[item.p] * c));
				}
			}
			R[item.b] = rBone;
			P[item.b] = add(P[par], apply(R[par], sk.restLocalPos[item.b]));
		}
	}
	return { P, R };
}
