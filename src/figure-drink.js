import { INDEX, JOINT_COUNT } from "./lowvis/rig17.js";
import { add, apply, dist, matFromQuat, mul, quatFromMat, rx, ry, scale, sub, T } from "./motion3/compiler/math.js";
import { bonePoint, rotateSubtree } from "./motion3/compiler/skeleton.js";
import { applyArmIk, palmLocalOffset } from "./figure-arm-ik.js";
import { slerp } from "./figure-leg-sole.js";

// Recognise a sustained lift to face height within a single uninterrupted hold.
export function drinkCues(c, prop, parts, bits) {
	if (!/(^|[^a-z])(cup|mug|tasse|verre|gobelet)([^a-z]|$)/i.test(prop.id)) return [];
	const body = parts?.find(p => p.name === "body");
	const s = c.scale ?? 1, [, h, d] = body?.size ?? prop.size;
	const rim = scale(add(body?.at ?? [0, 0, 0], [0, h / 2, -d / 2]), 1 / s);
	const cues = [];
	for (let start = 0; start < bits.length; start++) {
		if (![1, 2].includes(bits[start])) continue;
		let end = start;
		while (bits[end + 1] === bits[start]) end++;
		let run = 0;
		for (let f = start; f <= end; f++) {
			const j = (f * JOINT_COUNT + INDEX.Head) * 3;
			const y = prop.pos[3 * f + 1];
			run = y - prop.pos[3 * start + 1] > 0.18 * s && Math.abs(y - c.pos[j + 1]) < 0.105 * s &&
				dist(prop.pos.slice(f * 3, f * 3 + 3), c.pos.slice(j, j + 3)) < 0.32 * s ? run + 1 : 0;
			if (run < 4) continue;
			for (let k = Math.max(start + 1, f - 18); k <= Math.min(end - 1, f + 15); k++) {
				const t = Math.min(1, (k - start) / 8, (end - k) / 8, (k - f + 19) / 16, (f + 16 - k) / 16);
				const weight = t * t * (3 - 2 * t);
				if (weight > (cues[k]?.weight ?? 0)) cues[k] = { rim, weight };
			}
		}
		start = end;
	}
	return cues;
}

export function poseDrink(from, sk, src, out, row) {
	const p = row?.find(g => g.sip && g.mask === g.bits && g.bits !== 3);
	if (!p || !sk.landmarks?.mouth) return out;
	const side = p.mask === 1 ? "Left" : "Right";
	const a = from.index[side + "Hand"], b = sk.index[side + "Hand"];
	const base = mul(src.R[a], T(from.restWorldRot[a]));
	const centre = add(src.P[a], apply(base, p.offset)), rot = mul(base, matFromQuat(p.q));
	const hips = sk.index.Hips, facing = mul(out.R[hips], T(sk.restWorldRot[hips]));
	const tilt = mul(ry(Math.atan2(facing[0][2], facing[2][2]) * 180 / Math.PI), rx(-24));
	const lips = bonePoint(out, sk.index.Head, sk.landmarks.mouth);
	const { rim, weight } = p.sip;
	const goal = sub(lips, apply(tilt, rim));
	const turn = mul(matFromQuat(slerp(quatFromMat(rot), quatFromMat(tilt), weight)), T(rot));
	// Move palm and vessel as one rigid unit, then solve the elbow.
	const palm = bonePoint(src, a, palmLocalOffset(from, side));
	const next = add(add(centre, scale(sub(goal, centre), weight)), apply(turn, sub(palm, centre)));
	const rotated = { P: out.P.slice(), R: out.R.slice() };
	rotateSubtree(sk, rotated, b, out.P[b], turn);
	const target = { P: rotated.P.slice(), R: rotated.R };
	target.P[b] = sub(next, apply(rotated.R[b], palmLocalOffset(sk, side)));
	return applyArmIk(sk, sk, target, rotated, { [side]: 1 });
}
