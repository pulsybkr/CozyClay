// Replay the same canonical solve as the VRM player, including the final skin's
// proportions and the moving palm target of a hand-to-face gesture.
import { carryState } from "../../src/character-playback.js";
import { createSkeleton, fk, rigScale } from "../../src/motion3/compiler/skeleton.js";
import { dist, mul, T } from "../../src/motion3/compiler/math.js";
import { canonicalPalmFrames } from "../../src/figure-hand-frames.js";
import { contactWeights } from "../../src/figure-arm-ik.js";
import { handCurlsAt } from "../../src/figure-hands.js";

import { graspEntriesAt } from "../../src/figure-grasp.js";
import { capsuleDepth } from "../../src/motion3/shapes.js";

function contactDepth(sk, pose, side, entries) {
	const radius = 0.009 * rigScale(sk, "hand");
	let depth = -Infinity;
	for (const j of fingerIndices(sk)) {
		if (!sk.names[j].startsWith(side) || sk.names[j].endsWith("1")) continue;
		for (const e of entries) depth = Math.max(depth, capsuleDepth(e, pose.P[sk.parent[j]], pose.P[j], radius));
	}
	return depth;
}

const skins = new WeakMap();
const fingers = new WeakMap();
function fingerIndices(sk) {
	if (!fingers.has(sk)) fingers.set(sk, sk.names.flatMap((name, j) => /Hand(Thumb|Index|Middle|Ring|Pinky)[123]$/.test(name) ? [j] : []));
	return fingers.get(sk);
}

export function shotPoseCheck(from, rig, take, size) {
	if (rig && !skins.has(rig)) skins.set(rig, createSkeleton(rig));
	const sk = skins.get(rig) ?? from, issues = new Map();
	let previous, last;
	function record(kind, side, value, frame) {
		const key = kind + side;
		if (!issues.has(key)) issues.set(key, { kind, side, worst: 0, frames: [] });
		const issue = issues.get(key);
		issue.frames.push(frame);
		if (value > issue.worst) Object.assign(issue, { worst: value, worstFrame: frame });
	}
	function poseAt(frame, quats, hips) {
		if (!rig) return fk(from, quats, hips);
		const f = Math.min(take.frameCount - 1, frame), targets = {};
		const opts = {
			grasps: take.grasps, graspFrame: f, ikWeights: contactWeights(take.contacts, f),
			handCurls: handCurlsAt(take.handPoses, f),
			onFaceTarget: (side, point) => { targets[side] = point; },
		};
		const { src, out, carry, anchors } = carryState(from, sk, quats, hips, opts);
		if (take.contacts?.[f]) {
			const palms = anchors ?? canonicalPalmFrames(from, sk, carry.rest, src, out);
			for (const [side, palm] of Object.entries(palms)) {
				if (opts.ikWeights[side] !== 1) continue;
				const gap = size * dist(targets[side] ?? palm.skelPos, palm.figPos);
				if (gap > 0.02) record("unreachable", side, gap, frame);
			}
		}
		const row = take.grasps?.frames[f];
		if (row && anchors) {
			const entries = graspEntriesAt(take.grasps, row, from, src, anchors);
			for (const [i, side] of ["Left", "Right"].entries()) {
				if (!entries[i].length) continue;
				const depth = size * contactDepth(sk, out, side, entries[i]);
				if (!Number.isFinite(depth)) continue;
				if (depth > 0.008) record("penetration", side, depth, frame);
				if (depth < -0.015) record("gap", side, -depth, frame);
			}
		}
		if (previous && last + 1 === frame && take.handPoses) {
			const local = (state, j) => mul(T(state.R[sk.parent[j]]), state.R[j]);
			let peak = 0, bone;
			for (const j of fingerIndices(sk)) {
				const r = mul(T(local(previous, j)), local(out, j));
				const degrees = Math.acos(Math.min(1, Math.max(-1, (r[0][0] + r[1][1] + r[2][2] - 1) / 2))) * 180 / Math.PI;
				if (degrees > peak) { peak = degrees; bone = sk.names[j]; }
			}
			if (peak > 35) record("finger_jump", bone, peak, frame);
		}
		previous = out;
		last = frame;
		return out;
	}
	return { sk, poseAt, issues };
}

export function poseNote(shotId, who, issue) {
	const { kind, side, worst, worstFrame } = issue;
	const hand = side === "Right" ? "droite" : "gauche", cm = (100 * worst).toFixed(1);
	const detail = {
		unreachable: `main ${hand} hors de portée de ${cm} cm`,
		finger_jump: `saut de ${Math.round(worst)}° sur ${side}`,
		penetration: `doigts de la main ${hand} enfoncés de ${cm} cm dans l’objet`,
		gap: `écart de ${cm} cm entre les doigts de la main ${hand} et l’objet`,
	};
	return `${shotId} · ${who} · image ${worstFrame} · ${detail[kind]}`;
}
