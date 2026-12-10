// Collision proxies for motion QA: body capsules on Mixamo joints, scene objects as oriented
// boxes (base pivot = bottom centre, CozyClay convention), the head as the measured ellipsoid.
import { sub, scale, len, apply, T, clamp } from "../compiler/math.js";
import { bonePoint, rigScale, soleHeel } from "../compiler/skeleton.js";

// [part, from joint, to joint, radius m]. Radii are fitted to the X/Y Bot skin; capsulesFor scales them to a rig.
export const CAPSULES = [
	["torso_lo", "Spine", "Spine2", 0.12], ["torso_hi", "Spine2", "Neck", 0.105], ["hips", "LeftUpLeg", "RightUpLeg", 0.095],
	["neck", "Neck", "Head", 0.055],
	...["Left", "Right"].flatMap(S => {
		const k = S === "Left" ? "l" : "r";
		return [[`thigh_${k}`, `${S}UpLeg`, `${S}Leg`, 0.07], [`shin_${k}`, `${S}Leg`, `${S}Foot`, 0.05],
			[`uarm_${k}`, `${S}Arm`, `${S}ForeArm`, 0.042], [`farm_${k}`, `${S}ForeArm`, `${S}Hand`, 0.033],
			[`hand_${k}`, `${S}Hand`, `${S}HandMiddle3`, 0.022]];
	}),
];

const scaled = new WeakMap();
/**
 * CAPSULES on rig sk: the radii times its girth (rigScale "girth": the stature over the X Bot's, as the collision body's
 * refit has it, body.js registerBody); CAPSULES itself on the X/Y Bot.
 */
export function capsulesFor(sk) {
	const g = rigScale(sk, "girth");
	if (g === 1) return CAPSULES;
	if (!scaled.has(sk)) scaled.set(sk, CAPSULES.map(([part, a, b, r]) => [part, a, b, r * g]));
	return scaled.get(sk);
}

/**
 * SELF's leg limit (m) on rig sk for `subject` ("thighs overlap": UpLeg-Leg, else "shins touch": Leg-Foot): the two legs'
 * segments closer than this touch. The X Bot's 0.135 and 0.1, scaled by the rig's hip width (rigScale "hips"): a rig with
 * hips 0.82 of the X Bot's stood with its thighs 0.1346 m apart and read as overlapping on every frame.
 */
export const legGap = (sk, subject) => (subject === "thighs overlap" ? 0.135 : 0.1) * rigScale(sk, "hips");

export function segPoints(a, b, n = 9) {
	const out = new Array(n), a0 = a[0], a1 = a[1], a2 = a[2], dx = b[0] - a0, dy = b[1] - a1, dz = b[2] - a2, den = n - 1;
	for (let i = 0; i < n; i++) { const t = i / den; out[i] = [a0 + dx * t, a1 + dy * t, a2 + dz * t]; }
	return out;
}

/** A phalanx's skin radius (m); the skin ends this far past the fingertip joint (Hand<Finger>4). Measured on the X/Y Bot
 * skin: 0.8-1.0 cm round the phalanges, 0-0.3 cm past the tip joint. Both scale with the rig's hand (rigScale "hand"). */
const PHALANX = 0.009, TIP_PAST = 0.002;
const FINGER_NAMES = ["Thumb", "Index", "Middle", "Ring", "Pinky"];

/**
 * The fingers of hand `side` at state s as capsules [part, a, b, radius]: each phalanx from its joint to the next
 * (Hand<Finger>1-2-3-4), part "fingers_<k>". The hand capsule ends at HandMiddle3, so a fingertip was never measured
 * (#1113: fingertips 9-18 cm under the floor with QA clean); the last phalanx's capsule stops TIP_PAST past the tip
 * joint, where its skin ends. [] for a rig without finger joints.
 */
export function fingerCapsules(sk, s, side) {
	const out = [], part = `fingers_${side === "Left" ? "l" : "r"}`, k = rigScale(sk, "hand"), r = PHALANX * k, past = TIP_PAST * k;
	for (const f of FINGER_NAMES) {
		const J = [1, 2, 3, 4].map(i => sk.index[`${side}Hand${f}${i}`]);
		if (J.some(j => j === undefined)) return [];
		for (let i = 0; i < 3; i++) {
			const a = s.P[J[i]], tip = s.P[J[i + 1]], ab = sub(tip, a), l = len(ab);
			out.push([part, a, i === 2 && l > 1e-9 ? sub(tip, scale(ab, Math.min(0.9, (r - past) / l))) : tip, r]);
		}
	}
	return out;
}

/** Signed distance from (p0, p1, p2) to a box (negative inside), without array allocations. */
export function sdBoxAt(p0, p1, p2, box) {
	const R = box.R, o = box.pos, h = box.half;
	const v0 = p0 - o[0], v1 = p1 - o[1], v2 = p2 - o[2];
	const q0 = R[0][0] * v0 + R[1][0] * v1 + R[2][0] * v2;
	const q1 = R[0][1] * v0 + R[1][1] * v1 + R[2][1] * v2;
	const q2 = R[0][2] * v0 + R[1][2] * v1 + R[2][2] * v2;
	const d0 = Math.abs(q0) - h[0], d1 = Math.abs(q1 - h[1]) - h[1], d2 = Math.abs(q2) - h[2];
	const x = d0 > 0 ? d0 : 0, y = d1 > 0 ? d1 : 0, z = d2 > 0 ? d2 : 0;
	return (x || y || z ? Math.sqrt(x * x + y * y + z * z) : 0) + Math.min(Math.max(d0, d1, d2), 0);
}

/** Signed distance from p to a box (negative inside). */
export const sdBox = (p, box) => sdBoxAt(p[0], p[1], p[2], box);

export function segDist(p1, q1, p2, q2) {
	let best2 = Infinity;
	const d20 = q2[0] - p2[0], d21 = q2[1] - p2[1], d22 = q2[2] - p2[2], dd = d20 * d20 + d21 * d21 + d22 * d22;
	const a0 = p1[0], a1 = p1[1], a2 = p1[2], d10 = q1[0] - a0, d11 = q1[1] - a1, d12 = q1[2] - a2;
	for (let i = 0; i < 9; i++) {
		const t = i / 8, x = a0 + d10 * t, y = a1 + d11 * t, z = a2 + d12 * t;
		const u = dd < 1e-12 ? 0 : clamp(((x - p2[0]) * d20 + (y - p2[1]) * d21 + (z - p2[2]) * d22) / dd, 0, 1);
		const ex = x - (p2[0] + d20 * u), ey = y - (p2[1] + d21 * u), ez = z - (p2[2] + d22 * u);
		const d2 = ex * ex + ey * ey + ez * ez;
		if (d2 < best2) best2 = d2;
	}
	return Math.sqrt(best2);
}

/** Depth (m) of point p inside the head ellipsoid, negative when outside. */
export function headDepth(sk, s, p) {
	const b = sk.index.Head, R = s.R[b], P = s.P[b], lc = sk.landmarks.headCentre, r = sk.landmarks.headRadii;
	const c0 = P[0] + R[0][0] * lc[0] + R[0][1] * lc[1] + R[0][2] * lc[2];
	const c1 = P[1] + R[1][0] * lc[0] + R[1][1] * lc[1] + R[1][2] * lc[2];
	const c2 = P[2] + R[2][0] * lc[0] + R[2][1] * lc[1] + R[2][2] * lc[2];
	const v0 = p[0] - c0, v1 = p[1] - c1, v2 = p[2] - c2;
	const q0 = (R[0][0] * v0 + R[1][0] * v1 + R[2][0] * v2) / r[0];
	const q1 = (R[0][1] * v0 + R[1][1] * v1 + R[2][1] * v2) / r[1];
	const q2 = (R[0][2] * v0 + R[1][2] * v1 + R[2][2] * v2) / r[2];
	return (1 - Math.sqrt(q0 * q0 + q1 * q1 + q2 * q2)) * Math.min(r[0], r[1], r[2]);
}

/** The rig's standing ankle height (m): where foot_* stands a flat foot on the floor (X Bot 0.087, Y Bot 0.105). */
export const ankleY = sk => Math.round(sk.restWorldPos[sk.index.LeftFoot][1] * 1000) / 1000;

/** A point `drop` m straight below bone b's joint at bind, carried by b (the joint itself when 0). */
const below = (sk, s, b, drop) => (drop ? bonePoint(s, b, apply(T(sk.restWorldRot[b]), [0, -drop, 0])) : s.P[b]);

/**
 * Sole points carried by a foot, on the skin's sole (the surface verify_result's floor measure
 * reads): heel 4.5 cm behind and 0.5 cm above the bottom of the ankle at bind; ball under the
 * ToeBase joint at the toe pad; tip at the front edge. The rig's sole landmark says how far the
 * skin lies below the joints (X Bot: on the ball joint; Y Bot: 3.3 cm under it); its heel [back, up] moves the heel
 * point (an adapted rig's, scaled by its foot: rigs/adapt-measure.js).
 */
export function solePoints(sk, s, side) {
	const I = sk.index, P = sk.restWorldPos, drop = sk.landmarks.sole ?? {};
	const foot = I[`${side}Foot`], toe = I[`${side}ToeBase`], toeEnd = I[`${side}Toe_End`] ?? toe;
	const [back, up] = soleHeel(sk), heelRest = [P[foot][0], up, P[foot][2] - back];
	const heelLocal = apply(T(sk.restWorldRot[foot]), sub(heelRest, P[foot]));
	return { heel: bonePoint(s, foot, heelLocal), ball: below(sk, s, toe, drop.ball), tip: below(sk, s, toeEnd, drop.tip) };
}

/** Outward unit normal of a box at p (the nearest face from inside, the closest direction from outside). */
export function boxNormal(p, box) {
	const q = apply(T(box.R), sub(p, box.pos));
	q[1] -= box.half[1];
	const d = q.map((v, i) => Math.abs(v) - box.half[i]);
	let n;
	if (Math.max(...d) < 0) { const i = d.indexOf(Math.max(...d)); n = [0, 0, 0]; n[i] = Math.sign(q[i]) || 1; }
	else n = q.map((v, i) => (d[i] > 0 ? Math.sign(v) * d[i] : 0));
	const l = len(n);
	return apply(box.R, l > 1e-12 ? scale(n, 1 / l) : [0, 1, 0]);
}
