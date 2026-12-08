// Shot camera basis and per-shot camera sampling for lowvis contact sheets (render.mjs drawSheet, compile-tool.mjs).
// Converts either { position, target, fov, rollDeg? } or a Studio framing { pos: { x, y, z }, yaw, pitch, fovDeg, rollDeg? }
// (bin/video-studio/clip-frames.mjs sampleFraming) into the basis drawSheet's rasterizer expects:
//   { eye, dir (-forward), right, up, tx, ty, D, cx, cy }
// so toCam(v) = [dot(v, right) - cx, dot(v, up) - cy, D - dot(v, dir)] matches the Studio's perspective camera.

const DEG = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v, fallback = [0, 0, -1]) => {
	const l = Math.hypot(v[0], v[1], v[2]);
	return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : fallback;
};
const vec3 = (p) => (Array.isArray(p) ? [Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0] : [Number(p?.x) || 0, Number(p?.y) || 0, Number(p?.z) || 0]);

/**
 * cameraBasis(camera, aspect) -> { eye, dir, right, up, tx, ty, D, cx, cy } for drawSheet.
 * Accepts { position, target, fov | fovDeg, rollDeg? } or { pos, yaw, pitch, fovDeg | fov, rollDeg? }.
 */
export function cameraBasis(camera, aspect = 1) {
	const eye = vec3(camera?.position ?? camera?.pos);
	let fwd;
	if (camera?.target) {
		fwd = unit(sub(vec3(camera.target), eye));
	} else {
		const yaw = Number(camera?.yaw) || 0, pitch = Number(camera?.pitch) || 0;
		fwd = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
	}
	// render.mjs uses `dir` pointing FROM the scene TOWARD the camera eye (opposite of forward)
	const dir = [-fwd[0], -fwd[1], -fwd[2]];
	const worldUp = Math.abs(fwd[1]) > 0.999 ? [0, 0, fwd[1] > 0 ? 1 : -1] : [0, 1, 0];
	const r0 = unit(cross(worldUp, dir), [1, 0, 0]);
	const u0 = cross(dir, r0);
	const roll = (Number(camera?.rollDeg) || 0) * DEG;
	const cs = Math.cos(roll), sn = Math.sin(roll);
	const right = roll ? [0, 1, 2].map((k) => r0[k] * cs + u0[k] * sn) : r0;
	const up = roll ? [0, 1, 2].map((k) => -r0[k] * sn + u0[k] * cs) : u0;
	const fov = Number(camera?.fovDeg ?? camera?.fov);
	const ty = Math.tan(((Number.isFinite(fov) && fov > 1 && fov < 170 ? fov : 45) * DEG) / 2);
	const tx = ty * (Number.isFinite(aspect) && aspect > 0 ? aspect : 1);
	return { eye, dir, right, up, tx, ty, D: dot(eye, dir), cx: dot(eye, right), cy: dot(eye, up) };
}

/**
 * Cell size [w, h] matching a shot's aspect ratio (e.g. 9:16 -> [216, 384], 16:9 -> [384, 216]) for drawSheet.
 */
export function sheetCellForAspect(aspect = 9 / 16) {
	const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 9 / 16;
	const even = (n) => Math.max(64, Math.round(n / 2) * 2);
	return a < 1 ? [even(384 * a), 384] : [384, even(384 / a)];
}

/**
 * Build a compile-tool camera option from a scene's `shotRow` and `sampleFraming` (clip-frames.mjs).
 * Keyed shots return `{ at: f => framing, cell, aspect }`; rail/follow shots (which depend on the compiled motion)
 * return `{ unframed: mode, aspect }` so compile-tool announces clearly why the shot-camera sheet was not drawn.
 */
export function shotCameraFor(shotRow, sampleFraming, aspect = 9 / 16) {
	if (!shotRow) return null;
	const mode = shotRow.camera?.mode && shotRow.camera.mode !== "keys" ? shotRow.camera.mode : null;
	if (mode) return { unframed: mode, aspect };
	if (!Array.isArray(shotRow.cameraKeys) || !shotRow.cameraKeys.length) return { unframed: "unkeyed", aspect };
	const start = Math.round(Number(shotRow.startFrame) || 0);
	return { at: (f) => sampleFraming(shotRow, start + f), cell: sheetCellForAspect(aspect), aspect };
}
