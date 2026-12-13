// Additional chest motion in the 24 fps body layer, before limb IK. The stepper
// owns the pelvis path, stride cycle and foot controls. Only anticipate travel
// on foot, never a jump, a moving platform or an explicitly keyed posture.
import { clamp, rad, smooth, wrap } from "./math.js";

const travel = new Set(["walk", "run", "turn"]);
const protectedFields = ["on", "feet", "footL", "footR", "tilt", "lean", "twist", "hip", "hipTurn", "bow"];

export function travelResponse(frames, acts) {
	if (!acts.some(([, verb]) => travel.has(verb))) return;
	if (acts.some(([, verb, o]) => (!travel.has(verb) && !["idle", "pose", "hold", "place", "release", "carry"].includes(verb))
		|| protectedFields.some(key => o?.[key] != null))) return;
	const last = frames.length - 1;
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
		const fade = smooth(f / 4) * smooth((last - f) / 4);
		for (const [j, key] of ["lean", "twist", "rollChest"].entries()) {
			let sum = 0;
			for (let k = -2; k <= 2; k++) sum += (3 - Math.abs(k)) * cues[clamp(f + k, 0, last)][j];
			if (sum && fade) b[key] = (b[key] ?? 0) + fade * sum / 9;
		}
	}
}
