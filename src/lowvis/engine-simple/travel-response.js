// Additional chest motion in the 24 fps body layer, before limb IK. The stepper
// owns the pelvis path, stride cycle and foot controls. Only anticipate travel
// on foot, never a jump, a moving platform or an explicitly keyed posture.
// Off: still: true on the scene's character (none of it), on an action (from that frame, fading over 12 frames; still:
// false brings it back), or LOWVIS_TRAVEL=0 in the environment (the clip of before, byte for byte).
import { clamp, rad, smooth, wrap } from "./math.js";

const travel = new Set(["walk", "run", "turn"]);
const protectedFields = ["on", "feet", "footL", "footR", "tilt", "lean", "twist", "hip", "hipTurn", "bow"];

export function travelResponse(frames, acts, still = false) {
	if (still || globalThis.process?.env?.LOWVIS_TRAVEL === "0") return;
	if (!acts.some(([, verb]) => travel.has(verb))) return;
	if (acts.some(([, verb, o]) => (!travel.has(verb) && !["idle", "pose", "hold", "place", "release", "carry"].includes(verb))
		|| protectedFields.some(key => o?.[key] != null))) return;
	const last = frames.length - 1;
	const keys = acts.filter(a => typeof a?.[2]?.still === "boolean").sort((a, b) => a[0] - b[0]), on = new Array(frames.length);
	for (let f = 0, n = 0, from = 1, to = 1, k0 = 0; f <= last; f++) {
		for (; n < keys.length && keys[n][0] <= f; n++) { from = keys[n][0] <= 0 ? +!keys[n][2].still : on[f - 1] ?? 1; to = +!keys[n][2].still; k0 = keys[n][0]; }
		on[f] = from + (to - from) * smooth((f - k0) / 12);
	}
	// A hand that holds or carries a prop keeps the chest from twisting and rolling (a long prop would swing into the legs):
	// from the hold or carry key to its release or place, faded over 12 frames on each side; the lean at a stop stays.
	const grips = acts.filter(([, verb]) => ["hold", "carry", "release", "place"].includes(verb)).sort((a, b) => a[0] - b[0]), free = new Array(frames.length);
	for (let f = 0, n = 0, from = 1, to = 1, k0 = 0; f <= last; f++) {
		for (; n < grips.length && grips[n][0] <= f; n++) { from = grips[n][0] <= 0 ? +!["hold", "carry"].includes(grips[n][1]) : free[f - 1] ?? 1; to = +!["hold", "carry"].includes(grips[n][1]); k0 = grips[n][0]; }
		free[f] = from + (to - from) * smooth((f - k0) / 12);
	}
	const at = f => frames[clamp(f, 0, last)];
	const cues = frames.map((b, f) => {
		const sin = Math.sin(b.yaw), cos = Math.cos(b.yaw);
		// Project displacement onto the current heading. A braking chest
		// follows the previous direction briefly, then settles over the feet.
		const along = (i, j) => (at(j).p[0] - at(i).p[0]) * sin + (at(j).p[2] - at(i).p[2]) * cos;
		const recent = along(f - 6, f), next = along(f, f + 6);
		const settle = recent * clamp(1 - Math.abs(next) / 0.16);
		// Head into the turn ahead of the pelvis. Wrap each short interval
		// separately so a crossing of +/-180 degrees cannot reverse the torso.
		const ahead = wrap(at(f + 4).yaw - b.yaw);
		const past = wrap(b.yaw - at(f - 4).yaw);
		const twist = clamp(0.31 * ahead - 0.09 * past, -rad(6), rad(6));
		const bank = clamp((ahead + past) * (next + recent) * 0.12, -rad(3), rad(3));
		// A planted left foot has positive local X. A negative chest roll
		// transfers weight to it before the opposite foot lifts.
		const support = j => Number(at(j).feet[0].planted) - Number(at(j).feet[1].planted);
		const load = (support(f + 1) + 2 * support(f + 3) + support(f + 5)) / 4;
		return [clamp(settle * 0.15, -rad(2), rad(2)), twist, -bank - rad(1.6) * load];
	});
	for (const [f, b] of frames.entries()) {
		const fade = smooth(f / 4) * smooth((last - f) / 4) * on[f];
		for (const [j, key] of ["lean", "twist", "rollChest"].entries()) {
			let sum = 0;
			for (let k = -2; k <= 2; k++) sum += (3 - Math.abs(k)) * cues[clamp(f + k, 0, last)][j];
			const w = j ? fade * free[f] : fade;
			if (sum && w) b[key] = (b[key] ?? 0) + w * sum / 9;
		}
	}
}
