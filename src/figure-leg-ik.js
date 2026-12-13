// Analytical leg grounding and two-bone leg IK for skinned VRM figures whose leg/ankle proportions differ from the
// canonical X Bot engine skeleton. Fixes two proportion divergences without touching standing or airborne poses:
//  1. Seated / bent-knee grounding: VRM shins are proportionally longer and ankles taller, causing seated feet to sink
//     3-6 cm under the floor while the engine sole rests at y ≈ 0. Two-bone leg IK adjusts UpLeg/Leg/Foot so the VRM
//     sole matches the engine sole height without stretching bones or breaking foot orientation.
//  2. Kneeling grounding: VRM thighs are proportionally shorter than the hip ratio, causing kneeling knees and trailing
//     feet to float +5-8 cm above the floor. Smooth whole-body hip lowering plants the kneeling knee at the engine
//     knee's floor clearance, and shin pivoting around the planted knee grounds the trailing foot cleanly.
// Browser-safe and node-safe: no three.js, no node:* imports.
import { add, sub, scale, dot, len, norm, clamp, I3, mul, apply, T, quatFromMat, matFromQuat } from "./motion3/compiler/math.js";
import { SIDES, slerp, swingRot, footSoleY, reachLeg } from "./figure-leg-sole.js";

export { footSolePoints, footSoleY, reachLeg } from "./figure-leg-sole.js";

// Frames of smooth fade-in / fade-out when an explicit per-frame leg contact bitmask is supplied.
export const LEG_CONTACT_FADE = 5;

const RAD_TO_DEG = 180 / Math.PI;
const FOOT_FULL = 0.035, FOOT_OFF = 0.075; // m: engine sole contact band (airborne untouched >= 7.5 cm)
const KNEE_FULL = 0.10, KNEE_OFF = 0.24; // m: engine knee height band for kneeling
const KNEE_BEND_LO = 55, KNEE_BEND_HI = 80; // deg: minimum knee bend for kneeling (excludes lying flat)
const HIPS_KNEEL_LO = 0.68, HIPS_KNEEL_HI = 0.80; // rest hip height fraction for kneeling

const smoothstep = t => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };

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

	// If a shorter leg cannot reach a planted sole, share the missing
	// vertical reach across the pelvis before solving either leg. Never
	// follow a swinging foot or pull a jumping body down to the ground.
	if (kMax === 0 && w.Left > 0 && w.Right > 0) {
		let drop = 0;
		for (const side of SIDES) {
			const up = to.index[side + "UpLeg"], leg = to.index[side + "Leg"], foot = to.index[side + "Foot"];
			const anchor = opts?.grasps?.body?.[opts.graspFrame] ? src.P[from.index[side + "Foot"]] : P[foot];
			const reach = len(to.restLocalPos[leg]) + len(to.restLocalPos[foot]);
			const span = Math.hypot(anchor[0] - P[up][0], anchor[2] - P[up][2]);
			const dy = w.srcSoleY[side] - footSoleY(to, dst, side);
			const excess = P[up][1] - P[foot][1] - dy - Math.sqrt(Math.max(0, reach ** 2 - span ** 2));
			drop = Math.max(drop, excess);
		}
		drop = Math.min(0.06, drop) * Math.min(w.Left, w.Right);
		if (drop > 0.0001) {
			ensureClone();
			for (const point of P) point[1] -= drop;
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
		const pin = opts?.grasps?.body?.[opts.graspFrame] && kw === 0;
		const anchor = pin ? src.P[from.index[side + "Foot"]] : P[foot];
		if (!pin && Math.abs(dy) < 1e-4) continue;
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
			const hip = P[up], target = [anchor[0], P[foot][1] + dy, anchor[2]];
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
