import { INDEX, JOINT_COUNT, qConj, qRotate } from "./lowvis/rig17.js";
import { add, align, apply, matFromQuat, mul, norm, quatFromMat, rx, ry, scale, sub, T } from "./motion3/compiler/math.js";
import { bonePoint, rotateSubtree } from "./motion3/compiler/skeleton.js";
import { applyArmIk, palmLocalOffset } from "./figure-arm-ik.js";
import { slerp } from "./figure-leg-sole.js";

// A category alone is insufficient. Require a sustained lift to face height
// within one uninterrupted solo hold, with a lateral approach for calls.
function category(id) {
	const tokens = id.normalize("NFD").toLowerCase().replace(/\p{Mark}/gu, "").split(/[^a-z]+/);
	const matches = names => tokens.some(token => names.includes(token));
	if (matches(["phone", "smartphone", "cellphone", "telephone"])) return "call";
	if (matches(["apple", "pomme", "sandwich", "burger", "cookie", "biscuit"])) return "bite";
	if (matches(["cup", "mug", "tasse", "verre", "gobelet"])) return "drink";
}

// A clip whose phone.ear grip marked its call (lowvis grips.js: the character's calls, { prop, hand, from, to, screen,
// top }) is a call on those frames whatever the prop is named or wherever it is, its earpiece read from the prop's own
// axes (the + end of top, on the screen side); the cue carries those axes, which poseDrink lays along the ear and the
// cheek. A track without the mark keeps the guess below and the old turn.
function markedCues(c, prop, parts, bits, marks) {
	const body = parts?.find(p => p.name === "body"), s = c.scale ?? 1, size = body?.size ?? prop.size, cues = [];
	const along = v => Math.abs(v[0]) * size[0] + Math.abs(v[1]) * size[1] + Math.abs(v[2]) * size[2];
	for (const m of marks) {
		const bit = m.hand === 0 ? 1 : 2, rim = scale(add(body?.at ?? [0, 0, 0], add(scale(m.top, along(m.top) * 0.4), scale(m.screen, along(m.screen) / 2))), 1 / s);
		let end = m.from;
		while (end + 1 < bits.length && bits[end + 1] === bit && (m.to == null || end + 1 < m.to)) end++;
		for (let k = m.from; k <= end; k++) {
			if (bits[k] !== bit) continue;
			const t = Math.min(1, (k - m.from + 1) / 8, (end - k + 1) / 8), weight = t * t * (3 - 2 * t);
			if (weight > (cues[k]?.weight ?? 0)) cues[k] = { rim, weight, kind: "call", axes: { screen: m.screen, top: m.top } };
		}
	}
	return cues;
}

export function drinkCues(c, prop, parts, bits) {
	const marks = c.calls?.filter(m => m.prop === prop.id);
	if (marks?.length) return markedCues(c, prop, parts, bits, marks);
	const kind = category(prop.id);
	if (!kind) return [];
	const body = parts?.find(p => p.name === "body");
	const s = c.scale ?? 1, [, h, d] = body?.size ?? prop.size;
	// Retain the original sip.rim field for saved cups. For a phone this
	// point is its earpiece on +Z, for food the near edge of the bite.
	const point = kind === "call" ? [0, h * 0.32, d / 2] : [0, kind === "bite" ? 0 : h / 2, -d / 2];
	const rim = scale(add(body?.at ?? [0, 0, 0], point), 1 / s);
	const cues = [];
	for (let start = 0; start < bits.length; start++) {
		if (![1, 2].includes(bits[start])) continue;
		let end = start;
		while (bits[end + 1] === bits[start]) end++;
		// Do not release at an export cut if the hold is still active.
		const release = end === bits.length - 1 ? end + 8 : end;
		let run = 0;
		for (let f = start; f <= end; f++) {
			const j = (f * JOINT_COUNT + INDEX.Head) * 3;
			const y = prop.pos[3 * f + 1];
			const hip = (f * JOINT_COUNT + INDEX.Hips) * 4;
			const rel = sub(prop.pos.slice(f * 3, f * 3 + 3), c.pos.slice(j, j + 3));
			const [x, , z] = qRotate(qConj(c.quat.slice(hip, hip + 4)), rel);
			const approach = kind === "call" ? (bits[f] === 1 ? x : -x) > 0.065 * s && Math.abs(z) < 0.21 * s : z > 0;
			run = approach && y - prop.pos[3 * start + 1] > 0.18 * s && Math.abs(y - c.pos[j + 1]) < 0.105 * s &&
				Math.hypot(...rel) < 0.32 * s ? run + 1 : 0;
			if (run < 4) continue;
			for (let k = Math.max(start + 1, f - 18); k <= Math.min(release - 1, end, f + 15); k++) {
				const t = Math.min(1, (k - start) / 8, (release - k) / 8, (k - f + 19) / 16, (f + 16 - k) / 16);
				const weight = t * t * (3 - 2 * t);
				if (weight > (cues[k]?.weight ?? 0)) cues[k] = { rim, weight, kind };
			}
		}
		start = end;
	}
	return cues;
}

export function poseDrink(from, sk, src, out, row, onTarget) {
	const p = row?.find(g => g.sip && g.mask === g.bits && g.bits !== 3);
	if (!p || !sk.landmarks?.mouth) return out;
	const side = p.mask === 1 ? "Left" : "Right";
	const a = from.index[side + "Hand"], b = sk.index[side + "Hand"];
	const base = mul(src.R[a], T(from.restWorldRot[a]));
	const centre = add(src.P[a], apply(base, p.offset)), rot = mul(base, matFromQuat(p.q));
	const hips = sk.index.Hips, facing = mul(out.R[hips], T(sk.restWorldRot[hips]));
	const { rim, weight, kind } = p.sip;
	const head = sk.index.Head;
	let tilt = mul(ry(Math.atan2(facing[0][2], facing[2][2]) * 180 / Math.PI), rx(kind === "bite" ? 0 : -24));
	let contact = bonePoint(out, head, sk.landmarks.mouth);
	if (kind === "call") {
		const { headCentre, headRadii } = sk.landmarks;
		if (!headCentre || !headRadii) return out;
		const direction = side === "Left" ? 1 : -1;
		const basis = mul(out.R[head], T(sk.restWorldRot[head]));
		const ear = [direction * (headRadii[0] + 0.003), -0.22 * headRadii[1], 0];
		contact = add(bonePoint(out, head, headCentre), apply(basis, ear));
		tilt = mul(basis, ry(-direction * 90));
		if (p.sip.axes) { // a marked call: the earpiece at the ear, the phone's height toward beside the mouth, its screen on the cheek
			const lateral = apply(basis, [direction, 0, 0]), beside = add(bonePoint(out, head, sk.landmarks.mouth), scale(lateral, 0.5 * headRadii[0]));
			tilt = align(p.sip.axes.top, p.sip.axes.screen, norm(sub(contact, beside)), scale(lateral, -1));
		}
	}
	const goal = sub(contact, apply(tilt, rim));
	const turn = mul(matFromQuat(slerp(quatFromMat(rot), quatFromMat(tilt), weight)), T(rot));
	// Move palm and object as one rigid unit, then solve the elbow.
	const palm = bonePoint(src, a, palmLocalOffset(from, side));
	const next = add(add(centre, scale(sub(goal, centre), weight)), apply(turn, sub(palm, centre)));
	const rotated = { P: out.P.slice(), R: out.R.slice() };
	rotateSubtree(sk, rotated, b, out.P[b], turn);
	const target = { P: rotated.P.slice(), R: rotated.R };
	target.P[b] = sub(next, apply(rotated.R[b], palmLocalOffset(sk, side)));
	onTarget?.(side, next);
	return applyArmIk(sk, sk, target, rotated, { [side]: 1 });
}
