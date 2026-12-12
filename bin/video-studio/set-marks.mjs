// Marks laid by video_dress_set (dress-set.mjs): a flat puddle, stain, trace, scratch or splash on a still surface (floor, wall,
// car door, table, paper), its colour, its shape (drawn from a seed, the same seed gives the same outline) and, if wanted,
// its growth between two frames of the scene. The look and the maths are in src/mark/.
import { createSceneObject } from "../../src/scene-objects.js";
import { MARK_COLORS, MARK_SHAPES, markFields, markPose } from "../../src/mark/mark-record.js";
import { floorTop } from "./set-trim.mjs";

const HEX = /^#[0-9a-fA-F]{6}$/;
const finite = (value) => value != null && Number.isFinite(Number(value));

export const MARKS_HELP = "marks: [{ shape: puddle|stain|trace|scratch|splash, x, y, z (the point ON the surface; y defaults to the floor), normal: [nx, ny, nz] (the surface's outward normal: [0,1,0] floor, default; [0,0,1] a wall facing +z), size (m, longest side), color, seed, turn (degrees in the surface's plane), grow: { from, over } (frames of the scene: it spreads from nothing to its size, so a puddle can widen) }] lays flat marks on a still surface; it does not follow a moving body.";

/**
 * Lays each mark spec on the set (mutates scene.objects). Returns { added: [{ id, name, shape, grow? }], warnings }. A mark
 * with the same id is replaced; an unknown shape is laid as a stain and said so.
 */
export function addMarks(scene, marks) {
	if (!Array.isArray(marks) || !marks.length) return { added: [], warnings: [] };
	const added = [], warnings = [];
	for (const spec of marks) {
		if (!spec || typeof spec !== "object") continue;
		const shape = MARK_SHAPES.includes(spec.shape) ? spec.shape : "stain";
		if (spec.shape && shape !== spec.shape) warnings.push(`mark "${spec.id ?? spec.shape}": unknown shape "${spec.shape}", drawn as a stain (shapes: ${MARK_SHAPES.join(", ")}).`);
		if (spec.id) scene.objects = scene.objects.filter((o) => o.id !== String(spec.id));
		const obj = createSceneObject("mark", scene.objects, { x: Number(spec.x) || 0, z: Number(spec.z) || 0 });
		if (!obj) continue;
		if (spec.id) obj.id = String(spec.id);
		obj.name = spec.name ? String(spec.name) : `${shape} ${scene.objects.filter((o) => o.renderer === "mark").length + 1}`;
		obj.y = finite(spec.y) ? Number(spec.y) : floorTop(scene.objects, obj.x, obj.z);
		obj.color = HEX.test(spec.color ?? "") ? spec.color : MARK_COLORS[shape];
		const normal = Array.isArray(spec.normal) && spec.normal.length === 3 ? spec.normal : [0, 1, 0];
		Object.assign(obj, markPose(normal), markFields({ renderer: "mark", mark: { shape, seed: spec.seed, size: spec.size, aspect: spec.aspect, turn: spec.turn, grow: spec.grow } }));
		scene.objects.push(obj);
		added.push({ id: obj.id, name: obj.name, shape, ...(obj.mark.grow ? { grow: obj.mark.grow } : {}) });
	}
	return { added, warnings };
}
