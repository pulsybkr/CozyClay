// The master's exposure floor: a shot whose picture came out dark (a dusk set, a concert, dark clothes close to the lens)
// is lifted before its grade, whatever the set's light was. A gamma lift raises the mid-tones toward the target and leaves
// black black and white white, so the mood (the contrast, the colours) stays and only the murk goes. It is part of the
// film finish: finish false (the pictures as drawn) or finish.lift false keeps them as they are.
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { finishOf } from "./master-fx.mjs";

/** The mean luma (0-255) a shot's picture is lifted toward, and the most a lift may bend the curve. */
const LIFT_TARGET = 105;
const MAX_GAMMA = 1.7;

/** The mean luma (0-255) of a clip, over a few frames spread through it. */
export function clipLuma(path) {
	const gray = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-vf", "fps=2,scale=32:32:flags=area,format=gray", "-frames:v", "12", "-f", "rawvideo", "-"], { maxBuffer: 1 << 22, timeout: execTimeoutMs(60_000) });
	let sum = 0;
	for (const v of gray) sum += v;
	return gray.length ? sum / gray.length : LIFT_TARGET;
}

/** The ffmpeg filter that lifts a picture of mean luma `luma` toward the target, or null when it is bright enough. */
export function liftFilter(luma, target = LIFT_TARGET) {
	const m = Math.max(4, luma) / 255, t = target / 255;
	if (luma >= target - 4) return null;
	// out = in^(1/gamma): the mean lands near the target when gamma = ln(m) / ln(t)
	const gamma = Math.min(MAX_GAMMA, Math.log(m) / Math.log(t));
	if (gamma < 1.04) return null;
	// a lifted picture loses a little colour: give some back
	return `eq=gamma=${gamma.toFixed(3)}:saturation=${(1 + (gamma - 1) * 0.15).toFixed(3)}`;
}

/** shot id -> lift filter (or null), measured once per clip. */
export function shotLifts(timeline, clipPathOf, { measure = clipLuma } = {}) {
	const finish = finishOf(timeline);
	const lifts = new Map();
	if (!finish || finish.lift === false) return { get: () => null };
	return {
		get(shot) {
			if (!lifts.has(shot)) {
				let filter;
				try { filter = liftFilter(measure(clipPathOf(shot))); } catch { filter = null; }
				lifts.set(shot, filter);
			}
			return lifts.get(shot);
		},
	};
}
