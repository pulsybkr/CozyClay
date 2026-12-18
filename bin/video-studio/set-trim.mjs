// Trim for a closed set, laid by video_dress_set (dress-set.mjs): baseboards along the foot of every wall, on its inner
// side, rugs on the floor at the floor's own height, and a new look (material, finish, colour) for objects already there. A wall is a primitive taller than a person and thin on one
// side (set-quality.mjs isWallLike); its inner side is the one that faces the middle of what was built (room-bounds.mjs
// roomBox). Baseboards are trim, never counted as props (set-quality.mjs BASEBOARD_PREFIX); laying them again replaces them.
import { MATERIAL_FINISHES, MATERIAL_PRESETS } from "../../src/material-presets.js";
import { createSceneObject } from "../../src/scene-objects.js";
import { floorSlabMinY } from "../../src/floor-slab.js";
import { roomBox } from "./room-bounds.mjs";
import { BASEBOARD_PREFIX, isWallLike } from "./set-quality.mjs";
import { isPrimitive, primitiveScale } from "./primitive-size.mjs";

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const clamp = (value, low, high, fallback) => Math.min(high, Math.max(low, num(value, fallback)));
const DEG = Math.PI / 180;
const HEX = /^#[0-9a-fA-F]{6}$/;
const RUG_THICKNESS = 0.005; // 5 mm: on a 4 mm floor slab its top stays under the 1 cm feet tolerance (floor-height.mjs)
const RUG_NAME = /tapis|\brug|carpet|\bmat\b/i;
// Where the Studio draws an object's base: a record below y = 0 is lifted to 0 unless it is a floor slab, which may
// recess by its own thickness (src/floor-slab.js; a slab named like furniture, "bureau", is lifted too; "sol_bureau" is a floor).
const drawnY = (o) => Math.max(num(o.y), floorSlabMinY(o, 0));
// The top of the floor under (x, z): the highest wide, thin cube lying at floor level there (any name but a rug's), else the deck.
export const floorTop = (objects, x, z) => Math.max(0, ...objects.filter((o) => !o.hidden && o.renderer === "cube" && !RUG_NAME.test(`${o.id} ${o.name ?? ""}`)
	&& Math.abs(num(o.scaleX, 1) * num(o.scaleZ, 1)) >= 4 && Math.abs(num(o.scaleY, 1)) <= 0.12 && Math.abs(drawnY(o) + num(o.scaleY, 1)) <= 0.13
	&& Math.abs(x - num(o.x)) <= Math.abs(num(o.scaleX, 1)) / 2 && Math.abs(z - num(o.z)) <= Math.abs(num(o.scaleZ, 1)) / 2).map((o) => drawnY(o) + num(o.scaleY, 1)));

function cube(scene, { id, name, x, y, z, rot, scale: [sx, sy, sz], color, material, finish }) {
	const obj = createSceneObject("cube", scene.objects, { x, z, rot });
	if (!obj) return null;
	Object.assign(obj, { id, name, y, scaleX: sx, scaleY: sy, scaleZ: sz });
	if (HEX.test(color ?? "")) obj.color = color;
	if (MATERIAL_PRESETS.includes(material)) obj.material = material;
	if (MATERIAL_FINISHES.includes(finish)) obj.finish = finish;
	scene.objects.push(obj);
	return obj;
}

/**
 * Lays one baseboard per visible wall of `scene` (mutates scene.objects). spec: true, or { height (m, default 0.1),
 * depth (default 0.015), color (default #f1ece2), material (default wood), finish (default satin), walls: [ids] to
 * limit it }. Returns [{ id, wall }].
 */
export function addBaseboards(scene, spec) {
	if (!spec) return [];
	const opts = typeof spec === "object" ? spec : {};
	const height = clamp(opts.height, 0.04, 0.3, 0.1), depth = clamp(opts.depth, 0.008, 0.05, 0.015);
	const only = Array.isArray(opts.walls) && opts.walls.length ? new Set(opts.walls.map(String)) : null;
	scene.objects = scene.objects.filter((o) => !String(o.id ?? "").startsWith(BASEBOARD_PREFIX));
	const walls = scene.objects.filter((o) => !o.hidden && isWallLike(o) && (!only || only.has(o.id) || only.has(o.name)));
	const box = roomBox(scene);
	const mid = box ? { x: (box.x[0] + box.x[1]) / 2, z: (box.z[0] + box.z[1]) / 2 }
		: { x: walls.reduce((s, w) => s + num(w.x), 0) / (walls.length || 1), z: walls.reduce((s, w) => s + num(w.z), 0) / (walls.length || 1) };
	const added = [];
	for (const wall of walls) {
		const sx = Math.abs(num(wall.scaleX, 1)), sz = Math.abs(num(wall.scaleZ, 1)), yaw = num(wall.rot) * DEG;
		const thinX = sx <= sz, thick = thinX ? sx : sz;
		// The wall's thin axis in the world (room-bounds.mjs turns a local point by the same yaw).
		const nx = thinX ? Math.cos(yaw) : Math.sin(yaw), nz = thinX ? -Math.sin(yaw) : Math.cos(yaw);
		const side = (mid.x - num(wall.x)) * nx + (mid.z - num(wall.z)) * nz >= 0 ? 1 : -1, off = side * (thick / 2 + depth / 2);
		const obj = cube(scene, {
			id: `${BASEBOARD_PREFIX}${wall.id}`, name: `plinthe ${wall.name || wall.id}`,
			x: num(wall.x) + nx * off, y: num(wall.y), z: num(wall.z) + nz * off, rot: num(wall.rot),
			scale: thinX ? [depth, height, sz] : [sx, height, depth],
			color: HEX.test(opts.color ?? "") ? opts.color : "#f1ece2", material: opts.material ?? "wood", finish: opts.finish ?? "satin",
		});
		if (obj) added.push({ id: obj.id, wall: wall.id });
	}
	return added;
}

/**
 * Lays each rug { x, z, width (m, default 2), depth (default 1.4), rot, color, material (default carpet), finish, id,
 * name } flat on the floor, its bottom at the floor's top (mutates scene.objects). Returns [{ id, name }].
 */
export function addRugs(scene, rugs) {
	if (!Array.isArray(rugs) || !rugs.length) return [];
	const added = [];
	for (const [index, rug] of rugs.entries()) {
		if (!rug || typeof rug !== "object") continue;
		if (rug.id) scene.objects = scene.objects.filter((o) => o.id !== String(rug.id));
		const obj = cube(scene, {
			id: rug.id ? String(rug.id) : `tapis-${scene.objects.length + 1}`, name: rug.name ? String(rug.name) : `tapis ${index + 1}`,
			x: num(rug.x), y: floorTop(scene.objects, num(rug.x), num(rug.z)), z: num(rug.z), rot: num(rug.rot),
			scale: [clamp(rug.width, 0.4, 8, 2), RUG_THICKNESS, clamp(rug.depth, 0.4, 8, 1.4)],
			color: rug.color, material: MATERIAL_PRESETS.includes(rug.material) ? rug.material : "carpet", finish: rug.finish,
		});
		if (obj) added.push({ id: obj.id, name: obj.name });
	}
	return added;
}

/** Changes the look or the place of objects already in the set: each { id (or name), material, finish, color, x, y, z,
 * rot, and for a primitive size: [w, h, d] in metres or scaleX..} (unknown names and malformed colours are ignored; material or finish null goes back to plain). Returns
 * [{ id, material, moved }]. */
export function restyleObjects(scene, updates) {
	if (!Array.isArray(updates) || !updates.length) return [];
	const changed = [];
	for (const spec of updates) {
		// the id the shot's scene gives a piece is its name (video_shot_scene): an id matches either
		const key = String(spec?.id ?? spec?.name ?? "");
		const obj = spec && scene.objects.find((o) => o.id === key || o.name === key || (spec.name && o.name === String(spec.name)));
		if (!obj) continue;
		if (MATERIAL_PRESETS.includes(spec.material)) obj.material = spec.material;
		else if (spec.material === null) delete obj.material;
		if (MATERIAL_FINISHES.includes(spec.finish)) obj.finish = spec.finish;
		else if (spec.finish === null) delete obj.finish;
		if (HEX.test(spec.color ?? "")) obj.color = spec.color;
		// a piece moved where it stands (the motion checks' "move the table aside", with no editor connected)
		const moved = ["x", "y", "z", "rot"].filter((k) => Number.isFinite(spec[k]));
		for (const k of moved) obj[k] = spec[k];
		const scale = isPrimitive(obj) ? primitiveScale(spec, obj.renderer) : null; // a primitive resized where it stands (primitive-size.mjs)
		if (scale) Object.assign(obj, scale);
		changed.push({ id: obj.id, ...(obj.material ? { material: obj.material } : {}), ...(moved.length ? { moved } : {}), ...(scale ? { resized: [obj.scaleX, obj.scaleY, obj.scaleZ] } : {}) });
	}
	return changed;
}
