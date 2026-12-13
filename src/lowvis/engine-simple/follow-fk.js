// The finished poses of one character as editable numbers, for the follow layer (follow.js): world turns and places per
// frame, the turn of any joint against its parent, and the joints below a changed one put back on it by the rig's
// forward kinematics (bones keep their length: only turns change). Written back into the clip's float arrays at the end.
import { JOINT_COUNT, OFFSET, PARENT } from "../rig17.js";
import { qConj, qMul, qRotate } from "./math.js";

/** The poses of `out` (clip.js character) as plain arrays: { q[f][j], p[f][j], touched: Set of "f:j" }. */
export function openPoses(out, F) {
	const take = (a, n, f, j) => Array.from(a.subarray((f * JOINT_COUNT + j) * n, (f * JOINT_COUNT + j + 1) * n));
	const q = [], p = [];
	for (let f = 0; f < F; f++) { q.push(Array.from({ length: JOINT_COUNT }, (_, j) => take(out.quat, 4, f, j))); p.push(Array.from({ length: JOINT_COUNT }, (_, j) => take(out.pos, 3, f, j))); }
	return { q, p, touched: new Set() };
}

/** The turn of joint j against its parent on frame f. */
export const localOf = (W, f, j) => qMul(qConj(W.q[f][PARENT[j]]), W.q[f][j]);

/** Puts the joints `chain` (parents first) of frame f where the turns loc[j] (against their parents) put them, from their parents as they stand. */
export function refit(W, f, chain, loc, s = 1) {
	for (const j of chain) {
		const P = PARENT[j], o = qRotate(W.q[f][P], OFFSET[j].map(v => v * s));
		W.q[f][j] = qMul(W.q[f][P], loc[j]);
		W.p[f][j] = [W.p[f][P][0] + o[0], W.p[f][P][1] + o[1], W.p[f][P][2] + o[2]];
		W.touched.add(f * JOINT_COUNT + j);
	}
}

/** Writes the joints refit changed back into the clip's arrays. */
export function closePoses(W, out) {
	for (const k of W.touched) {
		const f = Math.floor(k / JOINT_COUNT), j = k % JOINT_COUNT;
		out.quat.set(W.q[f][j], (f * JOINT_COUNT + j) * 4); out.pos.set(W.p[f][j], (f * JOINT_COUNT + j) * 3);
	}
}

/** A copy of what refit changes on frame f for the joints `chain`: put back with unwind. */
export const keep = (W, f, chain) => chain.map(j => [j, W.q[f][j], W.p[f][j]]);
export function unwind(W, f, saved) { for (const [j, q, p] of saved) { W.q[f][j] = q; W.p[f][j] = p; } }

/** Whether point v is inside a box prop of the clip on frame f (a hair inside: 1 cm). */
export function inProp(clip, f, v) {
	return clip.props.some(pr => {
		const n = pr.pos.length / 3 > 1 ? f : 0, d = qRotate([-pr.quat[n * 4], -pr.quat[n * 4 + 1], -pr.quat[n * 4 + 2], pr.quat[n * 4 + 3]], [v[0] - pr.pos[n * 3], v[1] - pr.pos[n * 3 + 1], v[2] - pr.pos[n * 3 + 2]]);
		return d.every((x, k) => Math.abs(x) < pr.size[k] / 2 - 0.01);
	});
}
