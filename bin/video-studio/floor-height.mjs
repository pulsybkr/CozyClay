// Floor height detection and slab recalibration for CozyClay 3D Video Studio.
// The motion engine places feet at y = 0 (src/lowvis/pi/balance.mjs) and ignores wide floor slabs (src/lowvis/studio/scene.js):
// a floor slab whose top sits above 1 cm makes characters' feet sink into it. This module finds floor slabs and floor-level
// surfaces (primitive slabs, rugs, sculpted shell floor parts), measures the visible floor top at any (x, z) or for the whole
// set, and recalibrates raised floor slabs (> 1 cm) down to ~4 mm (above y = 0 to avoid z-fighting with the Studio deck).
import { num } from "./shot-body.mjs";

export const FLOOR_MAX_TOP = 0.01; // 1 cm: above this, a floor slab sinks standing and walking feet
export const FLOOR_TARGET_TOP = 0.004; // 4 mm: avoids z-fighting against the y = 0 deck while staying well under 1 cm
const SLAB_MAX_H = 0.12; // max thickness of a floor slab (covers 1-12 cm slabs; excludes curbs, steps, furniture)
const SLAB_MAX_BASE = 0.05; // matches src/lowvis/studio/scene.js floorSlab
const SLAB_MIN_SPAN = 1.5; // matches src/lowvis/studio/scene.js FLOOR_SPAN
const SLAB_MAX_TOP = 0.15;
const RUG_MAX_H = 0.06;
const RUG_MIN_SPAN = 0.6;
const PRIMITIVE_SLABS = new Set(["cube", "plane", "cylinder"]);
const SOLID_SURFACES = new Set(["cube", "plane", "cylinder", "mesh", "sculpt"]);
const NON_FLOOR_NAME = /\b(?:trottoir|sidewalk|curb|bordure|podium|estrade|stage|platform|plateforme|marche|step|escalier|stair|quai|tapis|rug|carpet|mat|table|bureau|desk|canap[eé]?|sofa|couch|lit|bed|comptoir|counter|banc|bench|chaise|chair|fauteuil|tabouret|meuble|armoire|commode|étagère|etagere|plafond|ceiling|toit|roof)\b/i;
const RUG_NAME = /\b(?:tapis|rug|carpet|mat)\b/i;
const FLOOR_PART_NAME = /\b(?:sol|floor|ground|parquet|dalle)\b/i;
const labelOf = (v) => String(v || "").replace(/[_-]+/g, " ");
const DEG = Math.PI / 180;
const round4 = (v) => Math.round(v * 10000) / 10000;

function dimsOf(o) {
	const plane = o?.renderer === "plane";
	const width = num(o?.footprint?.width, plane ? 2 : 1) * num(o?.scaleX, 1);
	const height = num(o?.height, plane ? 0 : 1) * num(o?.scaleY, 1);
	const depth = num(o?.footprint?.depth, plane ? 2 : 1) * num(o?.scaleZ, 1);
	const y = num(o?.y);
	return { width, height, depth, y, top: round4(y + height) };
}

/** True when `o` is a flat, wide floor slab suitable for recalibration (never furniture, curbs, platforms, ceilings or rugs). */
export function isFloorSlab(o) {
	if (!o || o.hidden || !PRIMITIVE_SLABS.has(o.renderer)) return false;
	if (num(o.rotX) || num(o.rotZ)) return false;
	if (NON_FLOOR_NAME.test(labelOf(o.name || o.id))) return false;
	const { width, height, depth, y, top } = dimsOf(o);
	return Math.min(width, depth) >= SLAB_MIN_SPAN
		&& height >= 0 && height <= SLAB_MAX_H
		&& y <= SLAB_MAX_BASE
		&& top >= -0.05 && top <= SLAB_MAX_TOP;
}

/** Floor-level horizontal box parts of a sculpted room shell (e.g. "sol" part in an envelope sculpt). */
function sculptFloorParts(scene) {
	const out = [];
	for (const o of (scene?.objects ?? []).filter((row) => row && !row.hidden && row.renderer === "sculpt")) {
		if (num(o.rotX) || num(o.rotZ)) continue;
		const kx = num(o.scaleX, 1), ky = num(o.scaleY, 1), kz = num(o.scaleZ, 1), yaw = num(o.rot), t = yaw * DEG;
		for (const part of Array.isArray(o.recipe?.parts) ? o.recipe.parts : []) {
			if (part?.shape !== "box" || !Array.isArray(part.size) || !Array.isArray(part.position)) continue;
			if (num(part.rotation?.[0]) || num(part.rotation?.[2])) continue;
			const [sx, sy, sz] = part.size.map((v) => num(v)), [px, py, pz] = part.position.map((v) => num(v));
			const width = sx * kx, height = sy * ky, depth = sz * kz;
			const y = num(o.y) + (py - sy / 2) * ky, top = round4(y + height);
			const namedFloor = FLOOR_PART_NAME.test(labelOf(part.id));
			if (Math.min(width, depth) < SLAB_MIN_SPAN || height > 0.15 || top < -0.05 || top > SLAB_MAX_TOP) continue;
			if (!namedFloor && y > SLAB_MAX_BASE) continue;
			const x = num(o.x) + (px * Math.cos(t) + pz * Math.sin(t)) * kx;
			const z = num(o.z) + (-px * Math.sin(t) + pz * Math.cos(t)) * kz;
			out.push({ id: `${o.id}/${part.id ?? "sol"}`, name: `${o.name || o.id}/${part.id ?? "sol"}`, x, z, y: round4(y), height: round4(height), top, width, depth, rot: yaw + num(part.rotation?.[1]), kind: "sculpt-floor" });
		}
	}
	return out;
}

/** True when `o` is a flat floor-level rug/mat lying on the floor (included in floor-top queries, not recalibrated). */
function isFloorRug(o) {
	if (!o || o.hidden || !SOLID_SURFACES.has(o.renderer) || isFloorSlab(o)) return false;
	if (num(o.rotX) || num(o.rotZ)) return false;
	const { width, height, depth, y, top } = dimsOf(o);
	if (y > SLAB_MAX_BASE || y < -0.02 || height <= 0 || height > RUG_MAX_H || top > 0.08) return false;
	return RUG_NAME.test(labelOf(o.name || o.id)) ? Math.min(width, depth) >= RUG_MIN_SPAN : height <= 0.03 && Math.min(width, depth) >= 1;
}

/** Recalibratable primitive floor slabs in `scene`. */
export function floorSlabsOf(scene) {
	const slabs = [];
	for (const o of scene?.objects ?? []) {
		if (!isFloorSlab(o)) continue;
		const { width, height, depth, y, top } = dimsOf(o);
		slabs.push({ object: o, id: o.id, name: o.name || o.id, x: num(o.x), z: num(o.z), y: round4(y), height: round4(height), top, width, depth, rot: num(o.rot), kind: "slab" });
	}
	return slabs;
}

/** All horizontal floor-level surfaces (slabs, sculpted shell floors, rugs) for point height queries. */
function floorSurfacesOf(scene) {
	const surfaces = [...floorSlabsOf(scene), ...sculptFloorParts(scene)];
	for (const o of scene?.objects ?? []) {
		if (!isFloorRug(o)) continue;
		const { width, height, depth, y, top } = dimsOf(o);
		surfaces.push({ id: o.id, name: o.name || o.id, x: num(o.x), z: num(o.z), y: round4(y), height: round4(height), top, width, depth, rot: num(o.rot), kind: "rug" });
	}
	return surfaces;
}

/** True when horizontal point (x, z) lies inside surface `s`'s rotated footprint. */
function covers(s, x, z) {
	const a = -s.rot * DEG, dx = x - s.x, dz = z - s.z;
	const lx = Math.abs(dx * Math.cos(a) + dz * Math.sin(a));
	const lz = Math.abs(-dx * Math.sin(a) + dz * Math.cos(a));
	return lx <= s.width / 2 + 1e-4 && lz <= s.depth / 2 + 1e-4;
}

/** Visible floor top height (metres) directly under world (x, z). Accounts for the Studio deck at y = 0 when shown. */
export function floorTopAt(scene, x, z, surfaces = null) {
	const list = surfaces ?? floorSurfacesOf(scene);
	let best = scene?.stage?.floor === false ? -Infinity : 0;
	for (const s of list) {
		if (covers(s, x, z)) best = Math.max(best, s.top);
	}
	return best === -Infinity ? 0 : round4(best);
}

/** Precomputed floor surface query helper for repeated per-frame checks on one scene. */
export function floorSampler(scene) {
	const surfaces = floorSurfacesOf(scene);
	return (x, z) => floorTopAt(scene, x, z, surfaces);
}

/** Overall floor summary of a set: { topY, slabs: [{ id, name, topY, height }], aboveLimit }. */
export function floorInfo(scene) {
	const slabs = floorSlabsOf(scene);
	const sculptFloors = sculptFloorParts(scene);
	const deckY = scene?.stage?.floor === false ? -Infinity : 0;
	const allTops = [...slabs, ...sculptFloors].map((s) => s.top);
	const topY = allTops.length ? round4(Math.max(deckY, ...allTops)) : 0;
	const summary = slabs.map((s) => ({ id: s.id, name: s.name, topY: s.top, height: s.height }));
	const aboveLimit = summary.filter((s) => s.topY > FLOOR_MAX_TOP + 1e-6);
	return { topY, slabs: summary, aboveLimit };
}

function footprintsOverlap(a, b) {
	const ax = a.width / 2, az = a.depth / 2, bx = b.width / 2, bz = b.depth / 2;
	return Math.abs(a.x - b.x) < ax + bx && Math.abs(a.z - b.z) < az + bz;
}

/**
 * Lower any recalibratable floor slab whose top exceeds 1 cm so its top lands at FLOOR_TARGET_TOP (~4 mm).
 * Overlapping narrower slabs (e.g. a road over wider terrain) step up by 1 mm (capped at 8 mm) to avoid coplanar
 * z-fighting while keeping every slab <= 1 cm. Mutates scene.objects in place and returns the recalibrated records.
 */
export function recalibrateFloorSlabs(scene) {
	const candidates = floorSlabsOf(scene)
		.filter((s) => s.top > FLOOR_MAX_TOP + 1e-6)
		.sort((a, b) => (b.width * b.depth) - (a.width * a.depth));
	const placed = [];
	const recalibrated = [];
	for (const slab of candidates) {
		const overlaps = placed.filter((p) => footprintsOverlap(slab, p));
		const targetTop = round4(Math.min(0.008, overlaps.length ? Math.max(...overlaps.map((p) => p.newTopY)) + 0.001 : FLOOR_TARGET_TOP));
		const oldY = slab.y;
		const newY = round4(targetTop - slab.height);
		slab.object.y = newY;
		const entry = { id: slab.id, name: slab.name, oldTopY: slab.top, newTopY: targetTop, oldY, newY };
		placed.push({ ...slab, newTopY: targetTop });
		recalibrated.push(entry);
	}
	return recalibrated;
}
