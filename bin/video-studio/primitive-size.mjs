// The size of a primitive in video_dress_set (primitives[] and updates[]). Only scaleX / scaleY / scaleZ were read, and
// nothing said so: size, w/h/d, width/height/depth or scale_x were dropped in silence and the piece stayed a 1 m cube
// (kh-bus, 18/12: a bus rebuilt three times, every shot of it unreadable, the motion gate measuring 1 m cubes). Every
// usual spelling is now read as metres (or as a factor for scale*), and a key that is not read is said in the answer.
import { OBJECT_LIBRARY } from "../../src/scene-objects.js";

const BASE = new Map(OBJECT_LIBRARY.map((e) => [e.kind, [e.footprint?.width || 1, e.height || 1, e.footprint?.depth || 1]]));
const PRIMITIVES = new Set(OBJECT_LIBRARY.filter((e) => e.group === "Primitives").map((e) => e.kind));
/** True for a scene object that is a plain primitive (a cube, a plane...), which a size may reshape; never an imported model. */
export const isPrimitive = (object) => PRIMITIVES.has(object?.renderer);
const num = (v) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const first = (spec, keys) => { for (const k of keys) { const v = num(spec[k]); if (v != null) return v; } return null; };
const triple = (v) => (Array.isArray(v) && v.length === 3 && v.every((n) => num(n) != null) ? v.map(Number) : null);

const FACTOR = [["scaleX", "scale_x", "sx"], ["scaleY", "scale_y", "sy"], ["scaleZ", "scale_z", "sz"]];
const METRES = [["w", "width"], ["h", "height"], ["d", "depth"]];
const READ = new Set(["kind", "shape", "type", "id", "name", "x", "y", "z", "rot", "rotX", "rotZ", "color", "material", "finish", "glow", "size", "scale", ...FACTOR.flat(), ...METRES.flat()]);

/**
 * The scale of one primitive from its spec, or null when the spec gives no size: { scaleX, scaleY, scaleZ } (only the
 * axes it gives). size: [w, h, d] and w / h / d (width / height / depth) are metres, divided by the kind's own size
 * (a cube is 1 m, a capsule 0.7 x 1.4 m, a plane 2 x 2 m); scale: n or [x, y, z] and scaleX.. are factors.
 */
export function primitiveScale(spec, kind = "cube") {
	const base = BASE.get(kind) ?? [1, 1, 1], out = {};
	const size = triple(spec.size), scale = triple(spec.scale) ?? (num(spec.scale) != null ? [1, 1, 1].map(() => Number(spec.scale)) : null);
	["scaleX", "scaleY", "scaleZ"].forEach((axis, i) => {
		const factor = first(spec, FACTOR[i]) ?? scale?.[i], metres = first(spec, METRES[i]) ?? size?.[i];
		const value = factor ?? (metres != null ? metres / base[i] : null);
		if (value != null) out[axis] = Math.max(0.01, value);
	});
	return Object.keys(out).length ? out : null;
}

/** The keys of a primitive's spec that nothing reads, as one note (empty when all are read). */
export function unreadKeys(spec, label) {
	const unknown = Object.keys(spec ?? {}).filter((k) => !READ.has(k));
	return unknown.length ? [`${label}: ${unknown.map((k) => `"${k}"`).join(", ")} not read. A primitive takes kind, id, name, x, z, y (the height of its base above the floor), rot, size: [width, height, depth] in metres (or w / h / d, or scaleX / scaleY / scaleZ), color, material, finish, glow.`] : [];
}
