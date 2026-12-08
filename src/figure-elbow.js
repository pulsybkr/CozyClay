// Elbow & forearm twist cleanup for imported skinned rigs (G5).
//  1. Swing-twist separation at the elbow: removes axial twist from ForeArm (keeping pure hinge flexion) and
//     premultiplies it onto Hand, preserving wrist position (0 mm) and Hand world orientation (0 deg).
//  2. On VRoid-style rigs with sibling adjustment chains (J_Adj_{L|R}_LowerArm1/2 and UpperArm1/2, not ancestors of
//     Hand / ForeArm), distributes forearm pronation/supination and upper-arm axial twist smoothly along the limb
//     instead of concentrating it at a single pinched seam, without altering Hand or ForeArm world transforms.
// Browser-safe and node-safe: no three.js, no node:* imports.
import { qAxisAngle, qConj, qMul } from "./lowvis/rig17.js";
import { norm } from "./motion3/compiler/math.js";

const cache = new WeakMap();
const unitQ = q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };

/**
 * Decomposes unit quaternion `q` into `q = swing * twist` where `twist` is a pure rotation about unit `axis`
 * and `swing` has zero axial twist component about `axis`. Also returns signed `twistRad` in [-pi, pi].
 */
export function swingTwist(q, axis) {
	const a = norm(axis), u = unitQ(q);
	const proj = u[0] * a[0] + u[1] * a[1] + u[2] * a[2];
	const tLen = Math.hypot(a[0] * proj, a[1] * proj, a[2] * proj, u[3]);
	if (tLen < 1e-8) return { swing: u, twist: [0, 0, 0, 1], twistRad: 0 };
	const sign = u[3] < 0 ? -1 : 1;
	const twist = [(a[0] * proj * sign) / tLen, (a[1] * proj * sign) / tLen, (a[2] * proj * sign) / tLen, (u[3] * sign) / tLen];
	const swing = unitQ(qMul(u, qConj(twist)));
	const twistRad = 2 * Math.atan2(proj * sign, u[3] * sign);
	return { swing, twist, twistRad };
}

/** True when bone index `anc` is an ancestor of (or equal to) `desc` in `bones`. */
function isAncestor(bones, anc, desc) {
	for (let cur = desc; cur >= 0; cur = bones[cur]?.parent ?? -1) if (cur === anc) return true;
	return false;
}

/** Resolves and caches elbow/arm bone indices and bone axes for an imported rig's `{ raw, sources, report }`. */
function elbowRigInfo(hit) {
	const cached = cache.get(hit.raw);
	if (cached) return cached;
	const bones = hit.raw.bones, names = hit.sources, rt = hit.report?.retarget ?? {};
	const byName = new Map(names.map((n, i) => [n, i]));
	const sides = [];
	for (const side of ["Left", "Right"]) {
		const upper = byName.get(rt[`${side}Arm`]?.source) ?? -1;
		const fore = byName.get(rt[`${side}ForeArm`]?.source) ?? -1;
		const hand = byName.get(rt[`${side}Hand`]?.source) ?? -1;
		if (fore < 0 || hand < 0) continue;
		const foreAxis = norm(bones[hand].localPos);
		const upperAxis = upper >= 0 ? norm(bones[fore].localPos) : [0, 0, 0];
		if (Math.hypot(...foreAxis) < 1e-6) continue;
		const tag = side === "Left" ? "L" : "R";
		const findChild = (parentIdx, pattern, avoid) => bones.findIndex((b, i) => b.parent === parentIdx && pattern.test(names[i]) && !isAncestor(bones, i, avoid));
		const adjLower1 = findChild(fore, new RegExp(`Adj_${tag}_LowerArm1`, "i"), hand);
		const adjLower2 = adjLower1 >= 0 ? findChild(adjLower1, new RegExp(`Adj_${tag}_LowerArm2`, "i"), hand) : -1;
		const adjUpper1 = upper >= 0 ? findChild(upper, new RegExp(`Adj_${tag}_UpperArm1`, "i"), fore) : -1;
		const adjUpper2 = adjUpper1 >= 0 ? findChild(adjUpper1, new RegExp(`Adj_${tag}_UpperArm2`, "i"), fore) : -1;
		sides.push({ side, upper, fore, hand, foreAxis, upperAxis, adjLower1, adjLower2, adjUpper1, adjUpper2 });
	}
	cache.set(hit.raw, sides);
	return sides;
}

/**
 * Cleans elbow axial twist and distributes forearm / upper-arm twist onto VRoid sibling adjustment bones
 * on `quats` (array of per-raw-bone local quaternions from `retargetPose`). Mutates and returns `quats`.
 */
export function cleanElbowPose(hit, quats) {
	if (!hit?.raw?.bones || !Array.isArray(quats)) return quats;
	const bones = hit.raw.bones;
	for (const s of elbowRigInfo(hit)) {
		const qFore = quats[s.fore] ?? bones[s.fore].localQuat;
		const qHand = quats[s.hand] ?? bones[s.hand].localQuat;
		const { swing, twist, twistRad } = swingTwist(qFore, s.foreAxis);
		if (Math.abs(twistRad) > 1e-4) {
			quats[s.fore] = swing;
			quats[s.hand] = unitQ(qMul(twist, qHand));
		}
		if (s.adjLower1 >= 0) {
			const qHandNow = quats[s.hand] ?? bones[s.hand].localQuat;
			const { twistRad: handTwist } = swingTwist(qHandNow, s.foreAxis);
			const share1 = s.adjLower2 >= 0 ? 0.30 : 0.50;
			quats[s.adjLower1] = unitQ(qMul(bones[s.adjLower1].localQuat, qAxisAngle(s.foreAxis, handTwist * share1)));
			if (s.adjLower2 >= 0) quats[s.adjLower2] = unitQ(qMul(bones[s.adjLower2].localQuat, qAxisAngle(s.foreAxis, handTwist * 0.35)));
		}
		if (s.adjUpper1 >= 0 && s.adjUpper2 >= 0 && s.upper >= 0 && Math.hypot(...s.upperAxis) > 1e-6) {
			const qUpper = quats[s.upper] ?? bones[s.upper].localQuat;
			const { twistRad: upperTwist } = swingTwist(qUpper, s.upperAxis);
			quats[s.adjUpper1] = unitQ(qMul(bones[s.adjUpper1].localQuat, qAxisAngle(s.upperAxis, -upperTwist * 0.45)));
			quats[s.adjUpper2] = unitQ(qMul(bones[s.adjUpper2].localQuat, qAxisAngle(s.upperAxis, upperTwist * 0.45)));
		}
	}
	return quats;
}
