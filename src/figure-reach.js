// Compensate for shorter arms by swinging the clavicle within a small cone.
// Preserve the hand frame and the pole used by the downstream elbow solver.
import { angle, apply, axisRot, cross, dist, len, norm, sub, T } from "./motion3/compiler/math.js";
import { bonePoint, rotateSubtree } from "./motion3/compiler/skeleton.js";
import { palmLocalOffset } from "./figure-arm-ik.js";

export function reachShoulders(from, sk, src, dst, weights) {
	if (from === sk || !weights) return dst;
	let out = dst;
	for (const side of ["Left", "Right"]) {
		const w = weights[side];
		if (!(w > 0)) continue;
		const [base, arm, fore, hand] = ["Shoulder", "Arm", "ForeArm", "Hand"].map(n => sk.index[side + n]);
		const source = from.index[side + "Hand"];
		if ([base, arm, fore, hand, source].includes(undefined) || sk.parent[arm] !== base) continue;
		const palm = bonePoint(src, source, palmLocalOffset(from, side));
		const goal = sub(palm, apply(dst.R[hand], palmLocalOffset(sk, side)));
		const origin = dst.P[base], link = sub(dst.P[arm], origin), ray = sub(goal, origin);
		const reach = len(sk.restLocalPos[fore]) + len(sk.restLocalPos[hand]);
		const axis = cross(link, ray);
		if (len(axis) < 1e-8 || dist(goal, dst.P[arm]) <= reach) continue;
		const swing = degrees => axisRot(norm(axis), degrees);
		let lo = 0, hi = Math.min(16, angle(link, ray));
		for (let k = 0; k < 10; k++) {
			const mid = (lo + hi) / 2;
			if (dist(ray, apply(swing(mid), link)) > reach) lo = mid;
			else hi = mid;
		}
		if (out === dst) out = { P: dst.P.slice(), R: dst.R.slice() };
		const rotation = swing(hi * w);
		rotateSubtree(sk, out, base, origin, rotation);
		rotateSubtree(sk, out, arm, out.P[arm], T(rotation));
	}
	return out;
}
