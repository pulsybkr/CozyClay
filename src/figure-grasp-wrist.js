import { segPoints } from "./motion3/qa/geometry.js";
// Keep the prop transform fixed. Solve each contacting arm against that same
// transform, including on shared frames where no single actor drives the prop.
import { add, apply, axisRot, cross, dot, len, mul, T, norm, scale, sub } from "./motion3/compiler/math.js";
import { rotateSubtree } from "./motion3/compiler/skeleton.js";
import { normalAt, signedDistance } from "./motion3/shapes.js";
import { applyArmIk, palmLocalOffset } from "./figure-arm-ik.js";

const names = ["Thumb", "Index", "Middle", "Ring", "Pinky"];

function samples(sk, pose, side, dense = false) {
	const points = [];
	for (const finger of names) {
		const prefix = side + "Hand" + finger;
		const [a, b, c] = [1, 2, 3].map(n => pose.P[sk.index[prefix + n]]);
		if (!a || !b || !c) continue;
		if (dense) points.push(...segPoints(a, b), ...segPoints(b, c));
		else points.push(a, scale(add(a, b), 0.5), b, scale(add(b, c), 0.5), c);
	}
	return points;
}

// Project the penetrating samples towards the face approached by the wrist.
// A small turn shares the correction with the arm. Bound the total change
// independently on each frame so exports can seek in any order.
function correction(points, wrist, palm, entries, radius) {
	let shift = [0, 0, 0], turn = [0, 0, 0];
	const faces = entries.map(e => normalAt(e, palm));
	for (let pass = 0; pass < 5; pass++) {
		let worst = 0.0004, axis, lever;
		for (const p of points) {
			const r = sub(p, wrist);
			const q = add(add(p, shift), cross(turn, r));
			for (const [i, entry] of entries.entries()) {
				const depth = radius - signedDistance(entry, q);
				if (depth <= worst) continue;
				const n = normalAt(entry, q);
				axis = entry.renderer === "box" || dot(n, faces[i]) < 0 ? faces[i] : n;
				worst = depth;
				lever = cross(r, axis);
			}
		}
		if (!axis) break;
		const step = worst / (1 + dot(lever, lever) * 32);
		shift = add(shift, scale(axis, step));
		turn = add(turn, scale(lever, step * 32));
		if (len(shift) > 0.045) shift = scale(norm(shift), 0.045);
		if (len(turn) > 0.21) turn = scale(norm(turn), 0.21);
	}
	return { shift, turn };
}

export function wristOffsets(sk, pose, entries, radius) {
	return ["Left", "Right"].map((side, i) => {
		const hand = sk.index[side + "Hand"];
		if (hand === undefined || !entries[i].length) return null;
		const palm = add(pose.P[hand], apply(pose.R[hand], palmLocalOffset(sk, side)));
		return correction(samples(sk, pose, side), pose.P[hand], palm, entries[i], radius);
	});
}

// Average in the rest frame, then rotate the result with this frame's wrist.
// The symmetric window eases into and out of a hold even when seeking backwards.
export function fitWrists(sk, pose, frames, f, sample, rest = false) {
	let out = pose;
	for (const [i, side] of ["Left", "Right"].entries()) {
		const hand = sk.index[side + "Hand"];
		if (hand === undefined) continue;
		let move = [0, 0, 0], twist = [0, 0, 0], total = 0, nearest = 5;
		for (let k = -4; k <= 4; k++) {
			const row = frames[Math.max(0, Math.min(frames.length - 1, f + k))];
			const offset = row && sample(row)[i];
			if (!offset) continue;
			const w = (5 - Math.abs(k)) / 25;
			total += w;
			nearest = Math.min(nearest, Math.abs(k));
			move = add(move, scale(offset.shift, w));
			twist = add(twist, scale(offset.turn, w));
		}
		if (!total) continue;
		const gain = (1 - nearest / 5) / total;
		move = scale(move, gain);
		twist = scale(twist, gain);
		const basis = mul(pose.R[hand], T(sk.restWorldRot[hand]));
		const shift = apply(basis, move), turn = apply(basis, twist), wrist = pose.P[hand];
		if (!len(shift) && !len(turn)) continue;
		const rotated = { P: out.P.slice(), R: out.R.slice() };
		if (len(turn)) rotateSubtree(sk, rotated, hand, wrist, axisRot(norm(turn), len(turn) * 180 / Math.PI));
		// The source and destination both carry the new rotation so the two
		// palm offsets cancel. The existing IK clamps unreachable targets.
		if (rest) {
			for (const j of sk.subtree[hand]) rotated.P[j] = add(rotated.P[j], shift);
			out = rotated;
			continue;
		}
		const target = { P: rotated.P.slice(), R: rotated.R };
		target.P[hand] = add(wrist, shift);
		out = applyArmIk(sk, sk, target, rotated, { [side]: 1 });
	}
	return out;
}

// The temporal filter can leave a small gap or intersection on a moving
// surface. During a pass both actors use the very same world-space surface.
// Only move the wrists, keeping the object's driver and authored path intact.
export function settleContacts(sk, anchor, pose, entries, radius) {
	const weights = {}, target = { P: pose.P.slice(), R: pose.R };
	for (const [i, side] of ["Left", "Right"].entries()) {
		const j = sk.index[side + "Hand"];
		if (j === undefined || !entries[i].length) continue;
		const points = samples(sk, pose, side, true);
		let shift = [0, 0, 0];
		for (let pass = 0; pass < 3; pass++) {
			let depth = -Infinity, axis;
			for (const p of points) {
				const q = add(p, shift);
				for (const e of entries[i]) {
					const d = radius - signedDistance(e, q);
					if (d <= depth) continue;
					depth = d;
					axis = normalAt(e, q);
				}
			}
			if (!axis || Math.abs(depth) < 0.00015) break;
			shift = add(shift, scale(axis, depth));
			if (len(shift) > 0.018) { shift = scale(norm(shift), 0.018); break; }
		}
		if (!len(shift)) continue;
		const move = sub(add(pose.P[j], shift), anchor.P[j]);
		target.P[j] = add(anchor.P[j], len(move) > 0.06 ? scale(norm(move), 0.06) : move);
		weights[side] = 1;
	}
	return applyArmIk(sk, sk, target, pose, weights);
}
