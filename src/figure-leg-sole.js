// VRM foot sole geometry and analytical two-bone leg reach, shared by figure-leg-ik.js (leg grounding) and the
// video-studio feet check. Browser-safe and node-safe: no three.js, no node:* imports.
import { add, sub, scale, dot, cross, len, norm, clamp, I3, apply, T, axisRot } from "./motion3/compiler/math.js";

const RAD_TO_DEG = 180 / Math.PI;
const VRM_TIP_FRAC = 0.67; // actual VRoid shoe tip extent past ToeBase relative to adapt.js synthetic Toe_End
export const SIDES = ["Left", "Right"];
const soleCache = new WeakMap();

export function slerp(a, b, t) {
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

export function swingRot(a, b) {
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
