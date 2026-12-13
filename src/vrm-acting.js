// A small, stateless performance on top of the Studio body. The clock comes
// from the frame being drawn, while contacts and authored turns use take time. A take from the lowvis engine says per frame
// (take.idle, percent) how much idling is left to this layer: its alive layer already breathes and drifts the head there, and
// a still character does neither; the nods, the expression leans and the gaze stay. A take without it idles in full.
import { apply, clamp, matFromQuat, mul, quatFromMat, rx, ry, rz, T } from "./motion3/compiler/math.js";
import { shotAtFrame } from "./cuts.js";
import { faceWeights } from "./vrm-face.js";

const smooth = x => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const wave = (t, period, phase) => Math.sin(2 * Math.PI * t / period + phase);
const pulse = (x, width) => smooth(1 - Math.abs(x) / width);

// Merge short phoneme and word gaps. A long silence is a place to blink.
function phrases(keys, fps) {
	const lines = [];
	for (const { frame, weight } of keys ?? []) {
		const last = lines.at(-1);
		if (weight > 0) {
			if (!last || frame - last.end > fps * 0.4) lines.push({ start: frame, end: Infinity });
			else last.end = Infinity;
		} else if (last?.end === Infinity) last.end = frame;
	}
	return lines;
}

// Eye expressions lead a keyed local head turn by about 100 ms. X Bot's
// positive X points to the character's left. Do not look across cuts.
function lead(clip, head, f, fps) {
	if (head < 0 || !clip?.rot || f < 0) return [0, 0];
	const at = k => {
		const i = 4 * (k * clip.bones.length + head);
		return clip.rot.slice(i, i + 4);
	};
	const a = at(f), b = at(f + Math.max(1, Math.round(fps * 0.1)));
	if (a.length !== 4 || b.length !== 4) return [0, 0];
	const [x, y, z] = apply(mul(T(matFromQuat(a)), matFromQuat(b)), [0, 0, 1]);
	return z < 0.9 ? [0, 0] : [x, y];
}

function move(sk, pose, joint, rot) {
	const rest = sk.restWorldRot[joint];
	pose[joint] = quatFromMat(mul(matFromQuat(pose[joint]), mul(T(rest), mul(rot, rest))));
}

/** Returns a pure frame sampler for a VRM skin and its X Bot take. */
export function createVrmActing(sk, { clip, seed = "", faces, mouth, face, shots, fps = 24 }) {
	const lines = phrases(mouth, fps);
	const pauses = lines.filter(l => l.end - l.start >= fps * 0.45 && Number.isFinite(l.end)).map(l => l.end);
	const head = clip?.bones?.indexOf("Head") ?? -1;
	let hash = 2166136261;
	for (const ch of seed) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
	const phase = (hash >>> 0) / 4294967296 * 2 * Math.PI;
	return (frame, mf, quats, contact = null) => {
		const f = Math.round(mf), time = frame / fps;
		const cut = shotAtFrame(shots ?? [], frame)?.endFrame ?? Infinity;
		const [x, y] = frame + Math.round(fps * 0.1) > cut ? [0, 0] : lead(clip, head, f, fps);
		const gaze = [clamp(x * 1.4, -0.32, 0.32), clamp(y * 1.4, -0.28, 0.28)];
		const weights = faceWeights(faces, frame, { seed, face, mouth, fps, pauses, gaze });
		const free = 1 - Math.max(contact?.Left ?? 0, contact?.Right ?? 0), idle = (clip?.idle?.[f] ?? 100) / 100;
		if (!free || clip?.grasps?.frames?.[f]) return { quats, weights };

		const mood = (...keys) => Math.max(...keys.map(k => weights[k] ?? 0));
		const low = mood("sad", "crying", "shy", "gloom"), bright = mood("happy", "excited", "laughing");
		const forward = mood("angry", "determined"), back = mood("surprised", "shocked");
		const breath = wave(time, 3.8 + 0.09 * phase, phase);
		const lean = 1.5 * low - bright + forward - 1.4 * back - 0.55 * breath * idle;
		const line = lines.find(l => frame >= l.start - fps * 0.25 && frame < l.end + fps * 0.35);
		let nod = 0;
		if (line) {
			const t = (frame - line.start) / fps, end = (frame - line.end) / fps;
			nod = -0.9 * pulse(t + 0.04, 0.19) + 1.7 * pulse(t - 0.19, 0.19) + 0.95 * pulse(end, 0.3);
		}
		const pitch = 2.2 * low - 1.3 * back + nod + idle * (0.32 * wave(time, 2.6, phase) + 0.27 * breath);
		const yaw = idle * (0.64 * wave(time, 4.7, phase) + 0.21 * wave(time, 1.9, phase));
		const roll = 1.8 * mood("skeptical", "thinking") - 0.9 * bright;
		const pose = quats.slice();
		move(sk, pose, sk.index.Spine2, rx(lean * free));
		move(sk, pose, sk.index.Head, mul(ry(yaw * free), mul(rx(pitch * free), rz(roll * free))));
		return { quats: pose, weights };
	};
}
