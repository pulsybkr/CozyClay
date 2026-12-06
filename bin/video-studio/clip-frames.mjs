// A shot's frames drawn by a headless Studio (headless-studio.mjs) and encoded as its clip: the same loop renders on this
// machine (render-clips.mjs) and on a cloud GPU (render-job.mjs, run by modal_render.py), so a clip is the same file
// wherever it is made. Only node builtins here: the cloud worker ships this file, headless-studio.mjs and render-job.mjs.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const lerp = (a, b, t) => a + (b - a) * t;

/** The shot camera at `frame` from its keys (linear between two keys, held before the first and after the last). */
export function sampleFraming(shotRow, frame) {
	const keys = Array.isArray(shotRow?.cameraKeys) ? shotRow.cameraKeys : [];
	if (!keys.length) return { pos: { x: 0, y: 1.5, z: 3.2 }, yaw: 0, pitch: -0.06, fovDeg: 42 };
	if (keys.length === 1 || frame <= keys[0].frame) return keys[0].framing;
	const last = keys[keys.length - 1];
	if (frame >= last.frame) return last.framing;
	for (let i = 1; i < keys.length; i += 1) {
		const a = keys[i - 1], b = keys[i];
		if (frame <= b.frame) {
			const t = (frame - a.frame) / Math.max(1, b.frame - a.frame);
			return {
				pos: { x: lerp(a.framing.pos.x, b.framing.pos.x, t), y: lerp(a.framing.pos.y, b.framing.pos.y, t), z: lerp(a.framing.pos.z, b.framing.pos.z, t) },
				yaw: lerp(a.framing.yaw, b.framing.yaw, t),
				pitch: lerp(a.framing.pitch, b.framing.pitch, t),
				rollDeg: lerp(a.framing.rollDeg ?? 0, b.framing.rollDeg ?? 0, t),
				fovDeg: lerp(a.framing.fovDeg, b.framing.fovDeg, t),
			};
		}
	}
	return last.framing;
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

function encodePngSequence(framesDir, outMp4, fps) {
	execFileSync("ffmpeg", [
		"-y", "-v", "error",
		"-framerate", String(fps),
		"-i", join(framesDir, "f_%05d.png"),
		"-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
		"-pix_fmt", "yuv420p", "-movflags", "+faststart",
		outMp4,
	], { stdio: "pipe" });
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
