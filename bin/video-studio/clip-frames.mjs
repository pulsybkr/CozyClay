// A shot's frames drawn by a headless Studio (headless-studio.mjs) and encoded as its clip: the same loop renders on this
// machine (render-clips.mjs) and on a cloud GPU (render-job.mjs, run by modal_render.py), so a clip is the same file
// wherever it is made. Only node builtins here: the cloud worker ships this file, headless-studio.mjs and render-job.mjs.
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const lerp = (a, b, t) => a + (b - a) * t;
/** b - a the short way round a circle of `turn` (2π for radians, 360 for degrees): a yaw from 3.0 to -3.0 turns 0.28 rad. */
function arc(a, b, turn = 2 * Math.PI) {
	let d = (b - a) % turn;
	if (d > turn / 2) d -= turn;
	if (d <= -turn / 2) d += turn;
	return d;
}
// A key's ease is the pace of the segment leaving it (the Studio's src/camera-move.js EASES). No ease is an even pace: on a
// short shot a default slow-in, slow-out would start and stop the camera at every cut.
const EASES = { linear: (t) => t, easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2), easeIn: (t) => t * t * t, easeOut: (t) => 1 - (1 - t) ** 3 };
const paced = (key, t) => (Object.hasOwn(EASES, String(key.ease)) ? EASES[key.ease](t) : t);
const span = (keys, i) => Math.max(1, keys[i + 1].frame - keys[i].frame);

/** Two keys: a straight blend, the yaw and the roll the short way round. */
function blend(a, b, k) {
	const ra = a.rollDeg ?? 0;
	return {
		pos: { x: lerp(a.pos.x, b.pos.x, k), y: lerp(a.pos.y, b.pos.y, k), z: lerp(a.pos.z, b.pos.z, k) },
		yaw: a.yaw + arc(a.yaw, b.yaw) * k,
		pitch: lerp(a.pitch, b.pitch, k),
		rollDeg: ra + arc(ra, b.rollDeg ?? 0, 360) * k,
		fovDeg: lerp(a.fovDeg, b.fovDeg, k),
	};
}

/** One row per key: x, y, z, yaw, pitch, roll, lens; yaw and roll unwrapped along the keys so each step is the short one. */
function channels(keys) {
	const rows = [];
	keys.forEach(({ framing: f }, i) => {
		const p = rows[i - 1], q = keys[i - 1]?.framing;
		rows.push([f.pos.x, f.pos.y, f.pos.z, p ? p[3] + arc(q.yaw, f.yaw) : f.yaw, f.pitch, p ? p[5] + arc(q.rollDeg ?? 0, f.rollDeg ?? 0, 360) : f.rollDeg ?? 0, f.fovDeg]);
	});
	return rows;
}

const MONOTONE = 3; // a slope at most 3 times its neighbouring secants never overshoots them (Fritsch-Carlson)

/**
 * The slope (per frame) of every channel at key i: Catmull-Rom on the keys' frames (one-sided at the ends). A channel that
 * turns back at the key stops there; the position's slope is capped so the path never overshoots a key it slows into.
 */
function slopeAt(rows, keys, i) {
	const n = rows.length, secant = (j) => rows[j].map((v, c) => (rows[j + 1][c] - v) / span(keys, j));
	if (i === 0) return secant(0);
	if (i === n - 1) return secant(n - 2);
	const d0 = secant(i - 1), d1 = secant(i), h0 = span(keys, i - 1), h1 = span(keys, i);
	// stops: a channel that turns back, or an angle or the lens that holds on one side (the position rounds a corner instead)
	const m = d0.map((v, c) => (v * d1[c] < 0 || (c > 2 && v * d1[c] === 0) ? 0 : (v * h1 + d1[c] * h0) / (h0 + h1)));
	for (let c = 3; c < m.length; c += 1) m[c] = Math.sign(m[c]) * Math.min(Math.abs(m[c]), MONOTONE * Math.min(Math.abs(d0[c]), Math.abs(d1[c])));
	const size = (v) => Math.hypot(v[0], v[1], v[2]), cap = MONOTONE * Math.min(size(d0), size(d1)), mag = size(m);
	if (mag > cap) for (let c = 0; c < 3; c += 1) m[c] *= cap / mag;
	return m;
}

/** Three keys or more: a smooth path through every key (a cubic Hermite per segment), each segment paced by its key's ease. */
function spline(keys, i, frame) {
	const rows = channels(keys), h = span(keys, i), m0 = slopeAt(rows, keys, i), m1 = slopeAt(rows, keys, i + 1);
	const u = paced(keys[i], (frame - keys[i].frame) / h), u2 = u * u, u3 = u2 * u;
	const v = rows[i].map((p0, c) => (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m0[c] + (-2 * u3 + 3 * u2) * rows[i + 1][c] + (u3 - u2) * h * m1[c]);
	const a = keys[i].framing;
	// the angles go back to the key's own turn: at the key's frame the camera is the key's framing exactly
	return { pos: { x: v[0], y: v[1], z: v[2] }, yaw: a.yaw + (v[3] - rows[i][3]), pitch: v[4], rollDeg: (a.rollDeg ?? 0) + (v[5] - rows[i][5]), fovDeg: v[6] };
}

/**
 * The shot camera at `frame` from its keys, held before the first and after the last. Two keys: a straight blend. Three or
 * more: a smooth path through each key. Between two keys the pace is the leaving key's ease (an even pace without one).
 */
export function sampleFraming(shotRow, frame) {
	const keys = Array.isArray(shotRow?.cameraKeys) ? shotRow.cameraKeys : [];
	if (!keys.length) return { pos: { x: 0, y: 1.5, z: 3.2 }, yaw: 0, pitch: -0.06, fovDeg: 42 };
	if (keys.length === 1 || frame <= keys[0].frame) return keys[0].framing;
	const last = keys[keys.length - 1];
	if (frame >= last.frame) return last.framing;
	if (keys.length === 2) return blend(keys[0].framing, last.framing, paced(keys[0], (frame - keys[0].frame) / span(keys, 0)));
	let i = 0;
	while (i < keys.length - 2 && keys[i + 1].frame <= frame) i += 1;
	return spline(keys, i, frame);
}

// A rail or follow camera (shot.setCameraRail) has no keys: the Studio places it from the rail, the subject and the frame.
// Its shot camera, read after the scrub, is the one the Studio itself shows (the keys path stays the keys' own framing).
const STUDIO_CAMERA = `(() => { const c = window.__cozyclay.shotCam; c.updateMatrixWorld(true); const d = c.getWorldDirection(c.position.clone());
	return { pos: { x: c.position.x, y: c.position.y, z: c.position.z }, yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(Math.max(-1, Math.min(1, d.y))), rollDeg: 0, fovDeg: c.fov }; })()`;
const placedByStudio = (shotRow) => (shotRow?.camera?.mode && shotRow.camera.mode !== "keys") || !shotRow?.cameraKeys?.length;

/** The shot's camera at `frame` in a Studio already scrubbed there: its keys, or the Studio's own rail or follow camera. */
export async function shotFraming(studio, shotRow, frame) {
	return placedByStudio(shotRow) ? studio.evaluate(STUDIO_CAMERA) : sampleFraming(shotRow, frame);
}

// Inlined BT.709 matrix and stream tags (mirrors bt709.mjs) so this file stays node-builtins-only for Modal workers.
const BT709_VF = "scale=out_color_matrix=bt709:out_range=tv,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv";
const BT709_ENCODE_ARGS = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];

function encodePngSequence(framesDir, outMp4, fps) {
	execFileSync("ffmpeg", [
		"-y", "-v", "error",
		"-framerate", String(fps),
		"-i", join(framesDir, "f_%05d.png"),
		"-vf", BT709_VF,
		"-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
		"-pix_fmt", "yuv420p", ...BT709_ENCODE_ARGS, "-movflags", "+faststart",
		outMp4,
	], { stdio: "pipe", timeout: execTimeoutMs(300_000) });
}

/**
 * Renders clip tasks [{ id, sceneId, shotRow, startF, frameCount, outMp4 }] in a Studio that has the project open, scene
 * by scene in the given order. captureOut: { width, height } of a scaled render, or null for the project's own size.
 * onClip(task) after each clip is written.
 */
export async function renderClipTasks(studio, tasks, { fps, captureOut = null, scratch, onClip = () => {} }) {
	let activeSceneId = null;
	for (const task of tasks) {
		if (activeSceneId !== task.sceneId) {
			await studio.switchScene(task.sceneId);
			activeSceneId = task.sceneId;
		}
		const shotDir = join(scratch, task.id);
		mkdirSync(shotDir, { recursive: true });
		for (let idx = 0; idx < task.frameCount; idx += 1) {
			const f = task.startF + idx;
			await studio.scrub(f, 20);
			const png = await studio.captureFraming(await shotFraming(studio, task.shotRow, f), captureOut);
			writeFileSync(join(shotDir, `f_${String(idx).padStart(5, "0")}.png`), png);
		}
		encodePngSequence(shotDir, task.outMp4, fps);
		onClip(task);
	}
}
