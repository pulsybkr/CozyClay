// Which steps of a figure's soft chains (spring-step.js) a drawn frame needs, so that a frame shows the same hair however
// the frames are asked for: a clip renders its shot in order, an export draws its frame and then the playhead's again
// (N, P, N+1, P…), a capture draws a frame twice. A frame's chains depend only on its shot: each shot starts afresh,
// its first frame's pose held for a second first (the static preroll), so the hair hangs at the cut whatever the shot
// before did; each later frame is three steps of 1/72 s from the frame before, the driver bones going there in between.
// A few frames are kept: a frame asked again with the same pose is answered as it was (it never steps twice); one whose
// frame before is kept steps from it; another starts afresh at its own pose (a replay from the shot's start when the
// caller can pose any frame: driversAt), and it and the frames stepped from it are marked inexact, so that such a frame
// is made again when an exact frame before it comes. A driver bone that jumps (a cut inside the shot, a teleport)
// starts afresh too.
// A light breath of air (the set's wind, 0..1) pushes the tails: a pure function of the step's time and the figure's
// seed, so that a frame's chains still depend on its frame alone; the preroll's steps feel the breath of the frames
// before the shot, so a shot opens already in the air.
import { TIMELINE_FPS } from "./timeline-defaults.js";
import { restPose, springStep } from "./spring-step.js";

const SUBSTEPS = 3;
const DT = 1 / (TIMELINE_FPS * SUBSTEPS);
const PREROLL = TIMELINE_FPS; // frames the first pose is held before a shot starts
const KEEP = 4; // frames kept per figure
const JUMP_M = 0.5, JUMP_RAD = Math.PI / 3; // a driver bone moving more in one frame has jumped
// The breath: a steady heading (WIND_HEADING off +x in the ground plane), its strength swelling on two slow waves of
// periods that never line up, and a small wave across it; each figure's phases come from its seed, so two figures never
// sway as a mirror and nothing loops in sight. No gust.
const WIND_HEADING = Math.PI / 9, WIND_WAVES = [3.1, 4.3, 2.3]; // seconds
const TAU = 2 * Math.PI;
/** A number in [0, 1) of `text` and `n`: FNV-1a, mixed at the end (murmur3's) so that ids one letter apart land far apart. */
function hash(text, n) {
	let h = 2166136261 ^ n;
	for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
	h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
	h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The push of a breath of strength `wind` (0..1) at `t` seconds, under `phases` (radians, one per wave). */
function breath(wind, phases, t) {
	const wave = k => Math.sin((TAU * t) / WIND_WAVES[k] + phases[k]);
	const along = wind * (0.6 + 0.25 * wave(0) + 0.15 * wave(1)), across = 0.3 * wind * wave(2);
	const c = Math.cos(WIND_HEADING), s = Math.sin(WIND_HEADING);
	return [c * along - s * across, 0, s * along + c * across];
}

/** `a` and `b` (drivers, spring-step.js) blended at t: positions and scales in a line, rotations along the shortest arc. */
function blend(a, b, t, out) {
	for (let o = 0; o < a.length; o += 8) {
		for (const k of [0, 1, 2, 7]) out[o + k] = a[o + k] + (b[o + k] - a[o + k]) * t;
		let d = a[o + 3] * b[o + 3] + a[o + 4] * b[o + 4] + a[o + 5] * b[o + 5] + a[o + 6] * b[o + 6];
		const sign = d < 0 ? -1 : 1;
		d = Math.min(1, Math.abs(d));
		const angle = Math.acos(d), sin = Math.sin(angle), wa = sin > 1e-6 ? Math.sin((1 - t) * angle) / sin : 1 - t, wb = sin > 1e-6 ? Math.sin(t * angle) / sin : t;
		let n = 0;
		for (let k = 3; k < 7; k++) { out[o + k] = wa * a[o + k] + wb * sign * b[o + k]; n += out[o + k] * out[o + k]; }
		n = Math.sqrt(n);
		for (let k = 3; k < 7; k++) out[o + k] /= n;
	}
	return out;
}

/** Whether a chain's driver bone moved over JUMP_M or turned over JUMP_RAD from `a` to `b`. */
function jumped(rig, a, b) {
	return rig.chains.some(({ driver }) => {
		const o = driver * 8, d = Math.abs(a[o + 3] * b[o + 3] + a[o + 4] * b[o + 4] + a[o + 5] * b[o + 5] + a[o + 6] * b[o + 6]);
		return Math.hypot(b[o] - a[o], b[o + 1] - a[o + 1], b[o + 2] - a[o + 2]) > JUMP_M || 2 * Math.acos(Math.min(1, d)) > JUMP_RAD;
	});
}

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const finite = made => made.state.every(Number.isFinite) && made.quats.every(Number.isFinite);

/**
 * A clock for `rig` (vrm-springs.js bindSprings): at(frame, start, drivers) answers each joint's local rotation
 * (Float64Array, 4 per segment) at `frame` of the shot starting at `start` (null: no shot), its driver bones at
 * `drivers`. driversAt(frame): the drivers at any frame, or null when the caller cannot pose it. wind: the set's breath
 * of air, 0 (none, the default) to 1; seed: the figure's (its character id), which sets its breath's phases.
 */
export function createSpringClock(rig, { driversAt = null, wind = 0, seed = "" } = {}) {
	const kept = new Map(); // frame -> { start, drivers, state, quats, exact }
	const phases = WIND_WAVES.map((_, k) => TAU * hash(seed, k + 1));
	// step s of the take (SUBSTEPS per frame; frame f ends at step f * SUBSTEPS)
	const step = (drivers, made, s) => springStep(rig, drivers, made.state, made.quats, DT, undefined, wind > 0 ? breath(wind, phases, s * DT) : null);
	const settle = (drivers, frame) => {
		const made = restPose(rig, drivers), end = frame * SUBSTEPS;
		for (let s = end - PREROLL * SUBSTEPS + 1; s <= end; s++) step(drivers, made, s);
		return { ...made, drivers };
	};
	const advance = (from, drivers, frame) => {
		if (jumped(rig, from.drivers, drivers)) return settle(drivers, frame);
		const made = { state: from.state.slice(), quats: from.quats.slice(), drivers }, mid = new Float64Array(drivers.length);
		for (let n = 1; n <= SUBSTEPS; n++) step(n === SUBSTEPS ? drivers : blend(from.drivers, drivers, n / SUBSTEPS, mid), made, (frame - 1) * SUBSTEPS + n);
		return made;
	};
	const replay = (frame, start, drivers) => {
		let made = null;
		for (let f = start; f <= frame && driversAt; f++) {
			const at = f === frame ? drivers : driversAt(f);
			if (!at) return null;
			made = made ? advance(made, at, f) : settle(at, f);
		}
		return made;
	};

	return function at(frame, start, drivers) {
		const hit = kept.get(frame), before = kept.get(frame - 1);
		const linked = before && before.start === start && frame !== start; // the frame before, in the same shot
		if (hit && hit.start === start && same(hit.drivers, drivers) && (hit.exact || !(linked && before.exact))) {
			kept.delete(frame);
			kept.set(frame, hit);
			return hit.quats;
		}
		let made, exact = true;
		if (frame === start) made = settle(drivers.slice(), frame);
		else if (linked) { made = advance(before, drivers.slice(), frame); exact = before.exact; }
		else made = (start !== null && start < frame ? replay(frame, start, drivers.slice()) : null) ?? ((exact = false), settle(drivers.slice(), frame));
		if (!finite(made)) { made = settle(drivers.slice(), frame); exact = false; }
		kept.delete(frame);
		kept.set(frame, { ...made, start, exact });
		while (kept.size > KEEP) kept.delete(kept.keys().next().value);
		return made.quats;
	};
}
