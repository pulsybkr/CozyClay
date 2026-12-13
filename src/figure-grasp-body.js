// Additive acting for a stationary pickup. Express cues in the source hip
// frame so placing the take at another yaw rotates the response with it.
import { INDEX as J, JOINT_COUNT, qConj, qRotate } from "./lowvis/rig17.js";
import { add, apply, axisRot, clamp, dist, mul, norm, rx, ry, rz, scale, sub, T } from "./motion3/compiler/math.js";
import { rotateSubtree } from "./motion3/compiler/skeleton.js";

const smooth = x => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const degrees = r => r * 180 / Math.PI;
const v3 = (p, j) => Array.from(p.slice(j * 3, j * 3 + 3));

export function bodyCues(clip, index, spec, scene, grasps) {
	const c = clip.characters[index], F = clip.frameCount, s = c.scale ?? 1;
	const keys = spec?.[c.id] ?? [];
	if (keys.some(([, verb]) => !["idle", "hold", "carry", "place", "release", "pose"].includes(verb))) return null;
	const authored = fields => keys.some(([, , args]) => fields.some(field => args?.[field] != null));
	const gaze = keys.length && !authored(["look", "nod", "shake", "aim"]);
	const torso = keys.length && !authored(["hip", "bow", "lean", "twist", "hipTurn", "tilt"]);
	const at = (j, f) => v3(c.pos, f * JOINT_COUNT + j);
	for (const j of [J.LeftFoot, J.RightFoot]) {
		const start = at(j, 0);
		for (let f = 0; f < F; f++) if (dist(start, at(j, f)) > 0.0005 * s) return null;
	}
	// [pelvis x,y,z in metres, torso pitch/roll and gaze yaw/pitch in degrees].
	const body = Array.from({ length: F }, () => Array(7).fill(0));
	for (const p of clip.props ?? []) {
		if (!p.by) continue;
		const mass = scene?.props?.find(item => item.id === p.id)?.mass ?? 0;
		const held = f => grasps.frames[f] && p.by[f]?.includes(c.id);
		for (let start = 0; start < F; start++) {
			if (!held(start)) continue;
			let end = start;
			while (end + 1 < F && held(end + 1)) end++;
			const first = v3(p.pos, start);
			for (let f = Math.max(0, start - 16); f <= Math.min(F - 1, end + 12); f++) {
				const k = clamp(f, start, end), pos = v3(p.pos, k), row = body[f];
				const h = (f * JOINT_COUNT + J.Hips) * 4;
				const local = v => scale(qRotate(qConj(c.quat.slice(h, h + 4)), v), 1 / s);
				const [x, , z] = local(sub(pos, at(J.Hips, f)));
				const fade = smooth((end + 12 - f) / 12);
				const prepare = smooth((f - start + 10) / 10) * (1 - smooth((f - start - 2) / 12)) * fade;
				const lift = smooth((pos[1] - first[1]) / (0.18 * s)) * fade;
				if (torso) {
					// Lowvis load.js already counterbalances declared masses.
					const counter = mass > 0 ? 0 : lift * (grasps.frames[k].some(g => g.bits === 3) ? 0.038 : 0.013);
					// Only sample this hold. Anticipate a lift by bending the knees
					// and follow the load through braking with a delayed chest tilt.
					// After release the last velocity decays even if the prop rolls.
					const sample = d => v3(p.pos, clamp(f + d, start, end));
					const [vx, vy, vz] = local(sub(pos, sample(-4)));
					const [dx, dy, dz] = local(sub(sample(-3), sample(-7)));
					const rise = Math.max(0, (sample(6)[1] - pos[1]) / s);
					const lag = fade * smooth((f - start) / 4);
					const brace = smooth(rise / 0.18) * smooth((f - start + 5) / 5);
					const inertia = lag * (grasps.frames[k].some(g => g.bits === 3) ? 1 : 0.65);
					row[1] -= 0.007 * brace + clamp(dy * 0.018, -0.003, 0.004) * inertia;
					row[3] += clamp((dz - vz) * 7, -1.2, 1.2) * inertia;
					row[4] -= clamp((dx - vx) * 7, -1.2, 1.2) * inertia;
					row[0] += x * (0.035 * prepare - counter) - vx * lag * 0.04;
					row[1] -= (0.009 + Math.min(0.012, mass * 0.001)) * prepare + vy * lag * 0.025;
					row[2] -= z * (0.022 * prepare + counter) + vz * lag * 0.04;
					row[3] += z * (4 * prepare - 65 * counter) - vz * lag * 4;
					row[4] -= x * (3 * prepare - 65 * counter) - vx * lag * 4;
				}
				if (gaze) {
					const [dx, dy, dz] = local(sub(v3(p.pos, clamp(f + 4, start, end)), at(J.Head, f)));
					const sip = grasps.frames[f]?.find(g => g.sip)?.sip.weight ?? 0;
					const focus = smooth((f - start + 16) / 12) * fade * (1 - sip);
					row[5] += clamp(degrees(Math.atan2(dx, Math.max(0.08, dz))), -30, 30) * focus;
					row[6] -= clamp(degrees(Math.atan2(dy, Math.hypot(dx, dz))), -27, 18) * focus;
				}
			}
			start = end;
		}
	}
	// Only redistribute automatic forward bends. The source ankle test above
	// excludes steps and the authored pose check leaves keyed bows alone.
	if (torso) grasps.bend = true;
	const limits = [0.025, 0.025, 0.025, 3, 3, 30, 27];
	return body.map((_, f) => limits.map((bound, j) => {
		let sum = 0;
		for (let d = -2; d <= 2; d++) sum += (3 - Math.abs(d)) * body[clamp(f + d, 0, F - 1)][j];
		return clamp(sum / 9, -bound, bound);
	}));
}

export function poseBody(sk, state, cue, weights, bend = false) {
	const { Hips, Spine, Head } = sk.index;
	const basis = mul(state.R[Hips], T(sk.restWorldRot[Hips]));
	const right = norm([basis[0][0], 0, basis[2][0]]);
	const chest = sk.index.Spine2 ?? Spine;
	const up = apply(mul(state.R[chest], T(sk.restWorldRot[chest])), [0, 1, 0]);
	const pitch = degrees(Math.atan2(up[2] * right[0] - up[0] * right[2], up[1]));
	const flex = bend ? smooth((pitch - 16) / 57) : 0;
	const shift = add(apply(basis, cue.slice(0, 3)), [0.024 * right[2] * flex, -0.112 * flex, -0.024 * right[0] * flex]);
	const out = { P: state.P.map(p => add(p, shift)), R: state.R.slice() };
	const turn = (j, rot) => {
		if (j !== undefined) rotateSubtree(sk, out, j, out.P[j], mul(basis, mul(rot, T(basis))));
	};
	if (flex) rotateSubtree(sk, out, Spine, out.P[Spine], axisRot(right, -26 * flex));
	turn(Spine, mul(rz(cue[4]), rx(cue[3])));
	// Keep the head and contacting hands independent of the chest tilt.
	// Arm IK then solves to the same palm point and orientation as before.
	turn(Head, mul(rx(-cue[3]), rz(-cue[4])));
	for (const side of ["Left", "Right"]) {
		const w = weights?.[side] ?? 0;
		const hand = sk.index[side + "Hand"];
		if (w > 0 && hand !== undefined) {
			turn(hand, mul(rx(-w * cue[3]), rz(-w * cue[4])));
			if (flex) rotateSubtree(sk, out, hand, out.P[hand], axisRot(right, 26 * flex * w));
		}
	}
	turn(Head, mul(ry(cue[5]), rx(cue[6])));
	return out;
}
