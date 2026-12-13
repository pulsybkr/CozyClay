// Two-bone analytical arm IK for skinned figures whose arms differ in length from the canonical engine skeleton.
// On frames where a hand has a contact (holding a prop/line, or placed on an object), the figure's upper arm and
// forearm adjust so its palm lands on the engine's palm target (or extends straight toward it when out of reach,
// without stretching bones). Outside contact, carryAcross stays bit-for-bit untouched, with a smooth fade over
// CONTACT_FADE frames around each contact span so wrist velocity stays continuous.
// Browser-safe and node-safe: no three.js, no node:* imports.
import { add, sub, scale, dot, cross, len, norm, clamp, I3, mul, apply, T, axisRot, quatFromMat, matFromQuat } from "./motion3/compiler/math.js";
import { handGrips } from "./lowvis/grip.js";

/** Frames of smooth fade-in / fade-out around each contact span. */
export const CONTACT_FADE = 4;

const PALM_SHARE = 0.6; // share of Hand -> HandMiddle1 matching touch.js ALONG (57.2 mm on X Bot vs 57.5 mm)
const RAD_TO_DEG = 180 / Math.PI;
const palmCache = new WeakMap();

/** Smoothstep 0..1 with zero slope at both ends. */
const smoothstep = t => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };

/** Shortest spherical linear interpolation between unit quaternions a and b. */
function slerp(a, b, t) {
	if (t <= 0) return a;
	if (t >= 1) return b;
	let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
	const s = d < 0 ? -1 : 1;
	d *= s;
	let w0, w1;
	if (d > 0.9995) { w0 = 1 - t; w1 = t * s; }
	else {
		const theta = Math.acos(clamp(d, -1, 1)), sinT = Math.sin(theta);
		w0 = Math.sin((1 - t) * theta) / sinT;
		w1 = (Math.sin(t * theta) / sinT) * s;
	}
	const q = [a[0] * w0 + b[0] * w1, a[1] * w0 + b[1] * w1, a[2] * w0 + b[2] * w1, a[3] * w0 + b[3] * w1];
	const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
	return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** Shortest 3x3 rotation taking unit direction `a` onto unit direction `b`. */
function swingRot(a, b) {
	const c = clamp(dot(a, b), -1, 1);
	if (c > 1 - 1e-10) return I3();
	if (c < -1 + 1e-10) {
		const ref = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
		return axisRot(norm(cross(a, ref)), 180);
	}
	const v = cross(a, b), s = len(v);
	return axisRot(scale(v, 1 / s), Math.atan2(s, c) * RAD_TO_DEG);
}

/** Local vector from Hand joint to palm center in `sk`'s Hand rest frame (zero when HandMiddle1 is absent). */
export function palmLocalOffset(sk, side) {
	let cached = palmCache.get(sk);
	if (!cached) palmCache.set(sk, (cached = {}));
	if (cached[side]) return cached[side];
	const h = sk.index[`${side}Hand`], m = sk.index[`${side}HandMiddle1`];
	const off = h !== undefined && m !== undefined
		? scale(apply(T(sk.restWorldRot[h]), sub(sk.restWorldPos[m], sk.restWorldPos[h])), PALM_SHARE)
		: [0, 0, 0];
	cached[side] = off;
	return off;
}

/**
 * Two-bone analytical IK for an arm with fixed `shoulder`, segment lengths `upperLen` and `foreLen`, desired wrist
 * position `target`, and elbow pole point `pole` (optional `fallbackPole` when `pole` is collinear).
 * Returns `{ elbowPos, wristPos, clamped, elbowAngle }` without ever stretching the segments.
 */
export function reachArm({ shoulder, upperLen, foreLen, target, pole, fallbackPole = null }) {
	const to = sub(target, shoulder), rawDist = len(to);
	const minD = Math.abs(upperLen - foreLen) + 1e-4, maxD = upperLen + foreLen - 1e-4;
	const clamped = rawDist > maxD || rawDist < minD;
	const d = clamp(rawDist, minD, maxD);
	const dir = rawDist > 1e-8 ? scale(to, 1 / rawDist) : [0, -1, 0];
	const perpOf = p => {
		if (!p) return null;
		const v = sub(p, shoulder), proj = sub(v, scale(dir, dot(v, dir)));
		return len(proj) > 1e-5 ? norm(proj) : null;
	};
	const bend = perpOf(pole) ?? perpOf(fallbackPole) ?? perpOf(add(shoulder, [0, 0, -1])) ?? perpOf(add(shoulder, [1, 0, 0]));
	const cosA = clamp((upperLen * upperLen + d * d - foreLen * foreLen) / (2 * upperLen * d), -1, 1);
	const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
	const elbowAngle = Math.acos(clamp((upperLen * upperLen + foreLen * foreLen - d * d) / (2 * upperLen * foreLen), -1, 1));
	const elbowPos = add(shoulder, add(scale(dir, upperLen * cosA), scale(bend, upperLen * sinA)));
	const wristPos = add(shoulder, scale(dir, d));
	return { elbowPos, wristPos, clamped, elbowAngle };
}

/**
 * Smooth contact blend weights `{ Left: 0..1, Right: 0..1 }` at `frame` from a per-frame contact bitmask
 * (`Uint8Array`, bit 1 = Left, bit 2 = Right), fading smoothly over `fade` frames on either side of contact.
 */
export function contactWeights(contacts, frame, fade = CONTACT_FADE) {
	if (!contacts?.length) return null;
	const n = contacts.length, f = Math.max(0, Math.min(n - 1, Math.round(frame) || 0));
	const weightFor = bit => {
		if (contacts[f] & bit) return 1;
		if (fade <= 0) return 0;
		let best = fade + 1;
		for (let d = 1; d <= fade; d++) {
			if ((f - d >= 0 && (contacts[f - d] & bit)) || (f + d < n && (contacts[f + d] & bit))) { best = d; break; }
		}
		return best > fade ? 0 : smoothstep((fade + 1 - best) / (fade + 1));
	};
	const Left = weightFor(1), Right = weightFor(2);
	return Left > 0 || Right > 0 ? { Left, Right } : null;
}

/** True when a lowvis hand target points at an object / surface (not a body-frame air offset or "rest"). */
const isObjectTarget = t => Boolean(t && (t.on != null || t.prop != null || t.face != null ||
	(t.with === "palm" && (t.world || (t.joint && t.of)))));

/**
 * Extracts a per-frame hand contact bitmask (`Uint8Array(F)`, bit 1 = Left, bit 2 = Right) for clip character `index`
 * from held props/lines (`character.holds` or `handGrips` fallback) and object-targeted hand keys in `spec`.
 * Returns `null` when no frame has a contact (so non-contact takes carry no extra data).
 */
export function extractHandContacts(clip, index, spec = null) {
	const c = clip?.characters?.[index], F = clip?.frameCount ?? 0;
	if (!c || F <= 0) return null;
	const out = new Uint8Array(F);
	if (c.holds?.length) {
		for (let f = 0; f < Math.min(F, c.holds.length); f++) out[f] |= c.holds[f] & 3;
	} else {
		const grips = handGrips(clip, index);
		for (let f = 0; f < F; f++) {
			if (grips.Left?.[f]) out[f] |= 1;
			if (grips.Right?.[f]) out[f] |= 2;
		}
	}
	const acts = Array.isArray(spec?.[c.id]) ? spec[c.id] : null;
	if (acts) {
		const keys = [[], []];
		for (const entry of acts) {
			if (!Array.isArray(entry)) continue;
			const [f, verb, o = {}] = entry;
			if (!Number.isFinite(f) || typeof verb !== "string") continue;
			const over = Number.isFinite(o.over) ? Math.max(0, Math.round(o.over)) : (verb === "hold" && o.at === undefined ? 0 : 12);
			if (verb === "pose") {
				const L = o.L ?? o.hands, R = o.R ?? (Array.isArray(o.hands) ? [-o.hands[0], o.hands[1], o.hands[2]] : o.hands);
				for (const [i, t] of [L, R].entries()) if (t !== undefined) {
					const world = t?.with === "palm" && t.world;
					const prior = keys[i].at(-1);
					// A repeated world target starts its shake in contact.
					const held = world && prior?.world && prior.f + prior.over <= f && world.every((x, j) => x === prior.world[j]);
					keys[i].push({ f: Math.round(f), over: held ? 0 : over, contact: isObjectTarget(t), world });
				}
			} else if (verb === "hold" || verb === "carry" || verb === "place") {
				const hands = verb === "hold" ? (o.hand === "both" ? [0, 1] : [o.hand === "L" ? 0 : 1]) : [0, 1];
				for (const side of hands) keys[side].push({ f: Math.round(f), over, contact: true });
				if (verb === "place") for (const side of hands) keys[side].push({ f: Math.round(f) + over + 1, over: 0, contact: false });
			} else if (verb === "release") {
				const hands = o.hand === "L" ? [0] : o.hand === "R" ? [1] : [0, 1];
				for (const side of hands) keys[side].push({ f: Math.round(f), over: 0, contact: false });
			}
		}
		for (let side = 0; side < 2; side++) {
			const list = keys[side].sort((a, b) => a.f - b.f), bit = side === 0 ? 1 : 2;
			for (let i = 0; i < list.length; i++) {
				if (!list[i].contact) continue;
				const start = Math.max(0, list[i].f + list[i].over);
				const end = i + 1 < list.length ? Math.min(F - 1, list[i + 1].f - 1) : F - 1;
				for (let f = start; f <= end; f++) out[f] |= bit;
			}
		}
	}
	return out.some(v => v !== 0) ? out : null;
}

/**
 * Applies weighted 2-bone arm IK onto `dst` ({ P, R } of `to`) toward the engine pose `src` ({ P, R } of `from`).
 * Returns `dst` unchanged (same reference) when both weights are 0.
 */
export function applyArmIk(from, to, src, dst, weights) {
	if (!weights || (!(weights.Left > 0) && !(weights.Right > 0))) return dst;
	const P = dst.P.slice(), R = dst.R.slice();
	for (const side of ["Left", "Right"]) {
		const w = clamp(weights[side] ?? 0, 0, 1);
		if (w <= 0) continue;
		const arm = to.index[`${side}Arm`], fore = to.index[`${side}ForeArm`], hand = to.index[`${side}Hand`];
		const hFrom = from.index[`${side}Hand`], fFrom = from.index[`${side}ForeArm`];
		if (arm === undefined || fore === undefined || hand === undefined || hFrom === undefined) continue;
		const upperLen = len(to.restLocalPos[fore]), foreLen = len(to.restLocalPos[hand]);
		if (upperLen < 1e-5 || foreLen < 1e-5) continue;

		const enginePalm = add(src.P[hFrom], apply(src.R[hFrom], palmLocalOffset(from, side)));
		const target = sub(enginePalm, apply(dst.R[hand], palmLocalOffset(to, side)));
		const pole = fFrom !== undefined ? src.P[fFrom] : dst.P[fore];
		const { elbowPos, wristPos } = reachArm({ shoulder: dst.P[arm], upperLen, foreLen, target, pole, fallbackPole: dst.P[fore] });

		const uRest = norm(to.restLocalPos[fore]), fRest = norm(to.restLocalPos[hand]);
		const S1 = swingRot(apply(dst.R[arm], uRest), norm(sub(elbowPos, dst.P[arm])));
		const rArmIk = mul(S1, dst.R[arm]);
		const rForeMid = mul(S1, dst.R[fore]);
		const rForeIk = mul(swingRot(apply(rForeMid, fRest), norm(sub(wristPos, elbowPos))), rForeMid);
		const rHandIk = dst.R[hand];

		const pArm = to.parent[arm], rParent = pArm >= 0 ? R[pArm] : I3();
		const qArm = slerp(quatFromMat(mul(T(rParent), dst.R[arm])), quatFromMat(mul(T(rParent), rArmIk)), w);
		const qFore = slerp(quatFromMat(mul(T(dst.R[arm]), dst.R[fore])), quatFromMat(mul(T(rArmIk), rForeIk)), w);
		const qHand = slerp(quatFromMat(mul(T(dst.R[fore]), dst.R[hand])), quatFromMat(mul(T(rForeIk), rHandIk)), w);

		R[arm] = mul(rParent, matFromQuat(qArm));
		for (const j of to.subtree[arm]) {
			if (j === arm) continue;
			const p = to.parent[j];
			const loc = j === fore ? matFromQuat(qFore) : j === hand ? matFromQuat(qHand) : mul(T(dst.R[p]), dst.R[j]);
			R[j] = mul(R[p], loc);
			P[j] = add(P[p], apply(R[p], to.restLocalPos[j]));
		}
	}
	return { P, R };
}
