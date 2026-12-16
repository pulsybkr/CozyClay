// Where an imported model really stands. The Studio draws a model at its file's own origin on x and z (imported-mesh.jsx
// only stands it on the floor), and a library model's origin is often off its body: a calendar's at its edge, 31 cm from
// its middle. Its stored footprint may also be a guess (a cube the height's size when the library gave no size). focus.mjs
// aims an insert at the object's box, so it read the box from the model's own bounds, measured here once per asset.
import { meshBoundsFromAsset } from "../../src/scene-mesh.js";

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const DEG = Math.PI / 180;
const boxes = new WeakMap();

function bytesOf(asset) {
	const b = asset?.bytes;
	if (b instanceof ArrayBuffer) return b;
	if (ArrayBuffer.isView(b)) return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
	if (typeof b === "string") { const buf = Buffer.from(b.replace(/^data:[^,]*,/, ""), "base64"); return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength); }
	return null;
}

/** The model's box in its own unscaled frame, fitted to the object's stored height as the Studio fits it: { cx, cz, width,
 *  depth } in metres (cx, cz: the body's middle from the origin); null for a non-model or unreadable asset. */
function measure(asset, height) {
	let bounds = null;
	try { const bytes = bytesOf(asset); bounds = bytes ? meshBoundsFromAsset({ type: asset.type, bytes }) : null; } catch { return null; }
	const sy = num(bounds?.max?.y) - num(bounds?.min?.y);
	if (!(sy > 0) || !(height > 0)) return null;
	const k = height / sy, side = (a) => (num(bounds.max[a]) - num(bounds.min[a])) * k, mid = (a) => ((num(bounds.max[a]) + num(bounds.min[a])) / 2) * k;
	return { cx: mid("x"), cz: mid("z"), width: side("x"), depth: side("z") };
}

/** Measures every imported model of `scenes` against `assets` (the project's records), once per asset and height. */
export function measureSceneMeshes(scenes, assets) {
	const byId = new Map((assets ?? []).map((a) => [a?.id, a])), cache = new Map();
	for (const scene of scenes ?? []) for (const o of scene?.objects ?? []) {
		if (o?.renderer !== "mesh" || !o.assetId || !byId.has(o.assetId)) continue;
		const key = `${o.assetId}@${num(o.height)}`;
		if (!cache.has(key)) cache.set(key, measure(byId.get(o.assetId), num(o.height)));
		const box = cache.get(key);
		if (box) boxes.set(o, box); else boxes.delete(o);
	}
}

/** The measured box of one object, or null (not a model, or not measured). */
export const meshBox = (o) => (o && typeof o === "object" ? boxes.get(o) ?? null : null);

/** Where the object's body stands on the floor: its x, z moved by the measured offset, scaled and turned by its yaw. */
export function bodyCentre(o) {
	const box = meshBox(o);
	if (!box) return { x: num(o.x), z: num(o.z) };
	const lx = box.cx * num(o.scaleX, 1), lz = box.cz * num(o.scaleZ, 1), a = num(o.rot) * DEG;
	return { x: num(o.x) + lx * Math.cos(a) + lz * Math.sin(a), z: num(o.z) - lx * Math.sin(a) + lz * Math.cos(a) };
}
