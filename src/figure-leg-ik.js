// Analytical leg grounding and two-bone leg IK for skinned VRM figures whose leg/ankle proportions differ from the
// canonical X Bot engine skeleton. Fixes two proportion divergences without touching standing or airborne poses:
//  1. Seated / bent-knee grounding: VRM shins are proportionally longer and ankles taller, causing seated feet to sink
//     3-6 cm under the floor while the engine sole rests at y ≈ 0. Two-bone leg IK adjusts UpLeg/Leg/Foot so the VRM
//     sole matches the engine sole height without stretching bones or breaking foot orientation.
//  2. Kneeling grounding: VRM thighs are proportionally shorter than the hip ratio, causing kneeling knees and trailing
//     feet to float +5-8 cm above the floor. Smooth whole-body hip lowering plants the kneeling knee at the engine
//     knee's floor clearance, and shin pivoting around the planted knee grounds the trailing foot cleanly.
// Browser-safe and node-safe: no three.js, no node:* imports.
import { add, sub, scale, dot, cross, len, norm, clamp, I3, mul, apply, T, axisRot, quatFromMat, matFromQuat } from "./motion3/compiler/math.js";

// Frames of smooth fade-in / fade-out when an explicit per-frame leg contact bitmask is supplied.
export const LEG_CONTACT_FADE = 5;

const RAD_TO_DEG = 180 / Math.PI;
const FOOT_FULL = 0.035, FOOT_OFF = 0.075; // m: engine sole contact band (airborne untouched >= 7.5 cm)
const KNEE_FULL = 0.10, KNEE_OFF = 0.24; // m: engine knee height band for kneeling
const KNEE_BEND_LO = 55, KNEE_BEND_HI = 80; // deg: minimum knee bend for kneeling (excludes lying flat)
const HIPS_KNEEL_LO = 0.68, HIPS_KNEEL_HI = 0.80; // rest hip height fraction for kneeling
const VRM_TIP_FRAC = 0.67; // actual VRoid shoe tip extent past ToeBase relative to adapt.js synthetic Toe_End
const SIDES = ["Left", "Right"], soleCache = new WeakMap();

const smoothstep = t => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };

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

// Cached local sole contact offsets (heel on Foot, ball & tip on ToeBase) so sole Y = 0 at rest pose.
function soleInfo(sk, side) {
	let map = soleCache.get(sk);
	if (!map) soleCache.set(sk, (map = {}));
	if (map[side]) return map[side];
	const I = sk.index, P = sk.restWorldPos, R = sk.restWorldRot;
	const foot = I[`${side}Foot`], toe = I[`${side}ToeBase`] ?? foot, toeEnd = I[`${side}Toe_End`] ?? toe;
	if (foot === undefined) return (map[side] = null);
	const sole = sk.landmarks?.sole ?? {};
	const [back, up] = Array.isArray(sole.heel) ? sole.heel : [0.045, 0.005];
	const heelRest = [P[foot][0], up, P[foot][2] - back];
	const heelLocal = apply(T(R[foot]), sub(heelRest, P[foot]));
	const ballDrop = sole.ball !== undefined ? sole.ball : P[toe][1];
	const ballLocal = apply(T(R[toe]), [0, -ballDrop, 0]);
	const syntheticVrmTip = Boolean(sole.heel) && ballDrop > 0.01 && toeEnd !== toe;
	const tipFrac = syntheticVrmTip ? VRM_TIP_FRAC : 1;
	const tipDrop = sole.tip !== undefined ? sole.tip : Math.max(0, ballDrop - 0.006);
	const tipRest = add(P[toe], scale(sub(P[toeEnd], P[toe]), tipFrac));
	const tipLocal = apply(T(R[toe]), add(sub(tipRest, P[toe]), [0, -tipDrop, 0]));
	return (map[side] = { foot, toe, heelLocal, ballLocal, tipLocal });
}

// World/canonical 3D sole contact points `{ heel, ball, tip }` of skeleton `sk` at state `{ P, R }`.
export function footSolePoints(sk, state, side) {
	const info = soleInfo(sk, side);
	if (!info) return { heel: [0, 0, 0], ball: [0, 0, 0], tip: [0, 0, 0] };
	const { foot, toe, heelLocal, ballLocal, tipLocal } = info;
	return {
		heel: add(state.P[foot], apply(state.R[foot], heelLocal)),
		ball: add(state.P[toe], apply(state.R[toe], ballLocal)),
		tip: add(state.P[toe], apply(state.R[toe], tipLocal)),
	};
}

// Lowest Y (canonical metres) of a skeleton's foot sole contact points (heel, ball, tip) at state `{ P, R }`.
export function footSoleY(sk, state, side) {
	const sp = footSolePoints(sk, state, side);
	return Math.min(sp.heel[1], sp.ball[1], sp.tip[1]);
}

// Two-bone analytical IK for a leg with fixed `hip`, segment lengths `thighLen` and `shinLen`, desired ankle
// position `target`, and anatomical forward knee `pole` (optional `fallbackPole` when collinear).
// Returns `{ kneePos, anklePos, clamped, kneeAngle }` without ever stretching the bones.
export function reachLeg({ hip, thighLen, shinLen, target, pole, fallbackPole = null }) {
	const to = sub(target, hip), rawDist = len(to);
	const minD = Math.abs(thighLen - shinLen) + 1e-4, maxD = thighLen + shinLen - 1e-4;
	const clamped = rawDist > maxD || rawDist < minD;
	const d = clamp(rawDist, minD, maxD);
	const dir = rawDist > 1e-8 ? scale(to, 1 / rawDist) : [0, -1, 0];
	const perpOf = p => {
		if (!p) return null;
		const v = sub(p, hip), proj = sub(v, scale(dir, dot(v, dir)));
		return len(proj) > 1e-5 ? norm(proj) : null;
	};
	const bend = perpOf(pole) ?? perpOf(fallbackPole) ?? perpOf(add(hip, [0, 0, 1])) ?? perpOf(add(hip, [1, 0, 0]));
	const cosA = clamp((thighLen * thighLen + d * d - shinLen * shinLen) / (2 * thighLen * d), -1, 1);
	const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
	const kneeAngle = Math.acos(clamp((thighLen * thighLen + shinLen * shinLen - d * d) / (2 * thighLen * shinLen), -1, 1));
	const kneePos = add(hip, add(scale(dir, thighLen * cosA), scale(bend, thighLen * sinA)));
	const anklePos = add(hip, scale(dir, d));
	return { kneePos, anklePos, clamped, kneeAngle };
}

// Smooth temporal blend weight from an optional per-frame leg contact bitmask (bit 1 = Left, bit 2 = Right).
function maskWeight(mask, frame, bit, fade) {
	const n = mask.length, f = clamp(Math.round(frame) || 0, 0, n - 1);
	if (mask[f] & bit) return 1;
	if (fade <= 0) return 0;
	let best = fade + 1;
	for (let d = 1; d <= fade; d++) {
		if ((f - d >= 0 && (mask[f - d] & bit)) || (f + d < n && (mask[f + d] & bit))) { best = d; break; }
	}
	return best > fade ? 0 : smoothstep((fade + 1 - best) / (fade + 1));
}

// Smooth per-leg floor-contact and kneeling weights computed from engine pose `src` of skeleton `from`.
// Returns `{ Left, Right, kneel: { Left, Right }, srcSoleY: { Left, Right }, srcKneeY: { Left, Right } }`.
export function legContactWeights(from, src, opts = null) {
	const hipsIdx = from.index.Hips;
	const yFrom = hipsIdx !== undefined ? from.restWorldPos[hipsIdx][1] : 1;
	const hipsRatio = hipsIdx !== undefined && yFrom > 1e-4 ? src.P[hipsIdx][1] / yFrom : 1;
	const lowHips = 1 - smoothstep((hipsRatio - HIPS_KNEEL_LO) / (HIPS_KNEEL_HI - HIPS_KNEEL_LO));
	const mask = opts?.legContacts?.length ? opts.legContacts : null;
	const fade = opts?.fade ?? LEG_CONTACT_FADE;
	const out = { Left: 0, Right: 0, kneel: { Left: 0, Right: 0 }, srcSoleY: { Left: 0, Right: 0 }, srcKneeY: { Left: 0, Right: 0 } };

	for (let si = 0; si < 2; si++) {
		const side = SIDES[si];
		const up = from.index[`${side}UpLeg`], leg = from.index[`${side}Leg`], foot = from.index[`${side}Foot`];
		if (up === undefined || leg === undefined || foot === undefined) continue;
		const sy = footSoleY(from, src, side);
		const ky = src.P[leg][1];
		out.srcSoleY[side] = sy;
		out.srcKneeY[side] = ky;
		let fw = 1 - smoothstep((sy - FOOT_FULL) / (FOOT_OFF - FOOT_FULL));
		if (mask && opts?.frame != null) fw *= maskWeight(mask, opts.frame, si === 0 ? 1 : 2, fade);
		out[side] = fw;
		const thighDir = norm(sub(src.P[leg], src.P[up])), shinDir = norm(sub(src.P[foot], src.P[leg]));
		const bendDeg = Math.acos(clamp(dot(thighDir, shinDir), -1, 1)) * RAD_TO_DEG;
		const lowKnee = 1 - smoothstep((ky - KNEE_FULL) / (KNEE_OFF - KNEE_FULL));
		const bent = smoothstep((bendDeg - KNEE_BEND_LO) / (KNEE_BEND_HI - KNEE_BEND_LO));
		out.kneel[side] = lowKnee * bent * lowHips;
	}
	return out;
}

// Forward anatomical knee pole: prefers current knee offset when bent forward, blending toward hip forward when straight.
function kneePoleFor(hip, knee, target, hipForward) {
	const dir = norm(sub(target, hip));
	const v = sub(knee, hip), perp = sub(v, scale(dir, dot(v, dir))), pLen = len(perp);
	const fwd = sub(hipForward, scale(dir, dot(hipForward, dir)));
	const fwdDir = len(fwd) > 1e-4 ? norm(fwd) : [0, 0, 1];
	if (pLen < 0.015 || dot(perp, fwdDir) < 0) return add(hip, scale(fwdDir, 0.3));
	const blend = smoothstep((pLen - 0.015) / 0.045);
	const chosen = norm(add(scale(norm(perp), blend), scale(fwdDir, 1 - blend)));
	return add(hip, scale(chosen, 0.3));
}

// Applies smooth kneeling hip grounding and analytical 2-bone leg IK onto `dst` ({ P, R } of `to`) using engine pose
// `src` ({ P, R } of `from`). Returns `dst` unchanged (same reference) when no leg or knee needs grounding.
export function applyLegIk(from, to, src, dst, opts = null) {
	if (opts?.legIk === false || from === to) return dst;
	const w = legContactWeights(from, src, opts);
	const kL = w.kneel.Left, kR = w.kneel.Right, kMax = Math.max(kL, kR);
	if (w.Left <= 1e-4 && w.Right <= 1e-4 && kMax <= 1e-4) return dst;

	let P = dst.P, R = dst.R, cloned = false;
	const ensureClone = () => {
		if (cloned) return;
		P = dst.P.map(p => [p[0], p[1], p[2]]);
		R = dst.R.slice();
		cloned = true;
	};

	// 1. Kneeling whole-body vertical grounding: drop hips smoothly so kneeling knee matches engine knee floor clearance.
	if (kMax > 1e-4) {
		let num = 0, den = 0;
		for (const side of SIDES) {
			const ks = w.kneel[side], legTo = to.index[`${side}Leg`];
			if (ks <= 1e-4 || legTo === undefined) continue;
			num += ks * (w.srcKneeY[side] - dst.P[legTo][1]);
			den += ks;
		}
		const hipShiftY = den > 1e-6 ? kMax * (num / den) : 0;
		if (Math.abs(hipShiftY) > 1e-4) {
			ensureClone();
			for (let j = 0; j < P.length; j++) P[j][1] += hipShiftY;
		}
	}

	const hipsTo = to.index.Hips;
	const hipForward = hipsTo !== undefined ? apply(R[hipsTo], [0, 0, 1]) : [0, 0, 1];

	// 2. Per-leg foot grounding: 2-bone hip-knee-ankle IK (seated/bent standing) blended with shin-pivot (kneeling).
	for (const side of SIDES) {
		const fw = clamp(w[side], 0, 1), kw = clamp(w.kneel[side], 0, 1);
		if (fw <= 1e-4) continue;
		const up = to.index[`${side}UpLeg`], leg = to.index[`${side}Leg`], foot = to.index[`${side}Foot`];
		if (up === undefined || leg === undefined || foot === undefined) continue;
		const thighLen = len(to.restLocalPos[leg]), shinLen = len(to.restLocalPos[foot]);
		if (thighLen < 1e-5 || shinLen < 1e-5) continue;

		const curState = { P, R };
		const dy = w.srcSoleY[side] - footSoleY(to, curState, side);
		if (Math.abs(dy) < 1e-4) continue;
		ensureClone();

		const rUpCur = R[up], rLegCur = R[leg], rFootCur = R[foot];
		const pUp = to.parent[up], rParent = pUp >= 0 ? R[pUp] : I3();
		const qUpCur = quatFromMat(mul(T(rParent), rUpCur));
		const qLegCur = quatFromMat(mul(T(rUpCur), rLegCur));
		const qFootCur = quatFromMat(mul(T(rLegCur), rFootCur));
		const tRest = norm(to.restLocalPos[leg]), sRest = norm(to.restLocalPos[foot]);

		let qUpT = qUpCur, qLegT = qLegCur, qFootT = qFootCur;
		// Seated / standing 2-bone leg IK
		if (kw < 1 - 1e-4) {
			const hip = P[up], target = [P[foot][0], P[foot][1] + dy, P[foot][2]];
			const pole = kneePoleFor(hip, P[leg], target, hipForward);
			const { kneePos, anklePos } = reachLeg({ hip, thighLen, shinLen, target, pole, fallbackPole: add(hip, hipForward) });
			const S1 = swingRot(apply(rUpCur, tRest), norm(sub(kneePos, hip)));
			const rUpIk = mul(S1, rUpCur), rLegMid = mul(S1, rLegCur);
			const rLegIk = mul(swingRot(apply(rLegMid, sRest), norm(sub(anklePos, kneePos))), rLegMid);
			qUpT = quatFromMat(mul(T(rParent), rUpIk));
			qLegT = quatFromMat(mul(T(rUpIk), rLegIk));
			qFootT = quatFromMat(mul(T(rLegIk), rFootCur));
		}
		// Kneeling shin-pivot around the planted knee
		if (kw > 1e-4) {
			const v = sub(P[foot], P[leg]);
			const hLen = Math.hypot(v[0], v[2]);
			const hDir = hLen > 1e-4 ? [v[0] / hLen, 0, v[2] / hLen] : [-hipForward[0], 0, -hipForward[2]];
			const vy = clamp(P[foot][1] + dy - P[leg][1], -shinLen * 0.95, shinLen * 0.95);
			const vh = Math.sqrt(Math.max(0, shinLen * shinLen - vy * vy));
			const shinDir = norm([hDir[0] * vh, vy, hDir[2] * vh]);
			const rLegKn = mul(swingRot(apply(rLegCur, sRest), shinDir), rLegCur);
			const qLegKn = quatFromMat(mul(T(rUpCur), rLegKn));
			const qFootKn = quatFromMat(mul(T(rLegKn), rFootCur));
			qUpT = slerp(qUpT, qUpCur, kw);
			qLegT = slerp(qLegT, qLegKn, kw);
			qFootT = slerp(qFootT, qFootKn, kw);
		}

		const qUp = slerp(qUpCur, qUpT, fw);
		const qLeg = slerp(qLegCur, qLegT, fw);
		const qFoot = slerp(qFootCur, qFootT, fw);
		const origR = dst.R; // local rotations of child toe bones relative to Foot stay untouched
		R[up] = mul(rParent, matFromQuat(qUp));
		for (const j of to.subtree[up]) {
			if (j === up) continue;
			const p = to.parent[j];
			const loc = j === leg ? matFromQuat(qLeg) : j === foot ? matFromQuat(qFoot) : mul(T(origR[p]), origR[j]);
			R[j] = mul(R[p], loc);
			P[j] = add(P[p], apply(R[p], to.restLocalPos[j]));
		}
	}

	return cloned ? { P, R } : dst;
}
