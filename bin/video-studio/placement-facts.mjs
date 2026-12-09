// Placement facts of a dressed set, measured on the scene as written (video_dress_set answers them as `placement`): a character
// left at the origin among furniture, a body inside a piece of furniture, two bodies on one spot, a body outside the walls, a
// shot camera whose line to its subject's head crosses a wall. Facts, not rules: nothing is blocked, and nothing asks for a
// centred or aligned cast (an off-centre cast, a corner, a long diagonal are fine); an empty list says the set reads clean.
import { segmentIntersectsAabb } from "../../src/studio-geometry-facts.js";
import { furnitureOf, propObject, sidesOf } from "./action-target.mjs";
import { isWallLike } from "./set-quality.mjs";
import { FLOOR_MAX_TOP, floorSlabsOf } from "./floor-height.mjs";
import { num } from "./shot-body.mjs";

export const MAX_FACTS = 8;
const BODY_R = 0.3; // metres of a standing body's footprint, per unit of scale
const ORIGIN_M = 0.05, CLOSE_M = 0.4, TOUCH_M = 0.08, FLOOR_M = 0.25, HEAD_UP = 1.62, SIGHT = 0.97;
const PASSAGE = /\b(?:porte|door|portail|gate|arche?|archway|passage)\b/i; // a body goes through these: no overlap told
const SEATS = /chair|chaise|sofa|canap|fauteuil|banc\b|bench|stool|tabouret|banquette|seat|\blit\b|bed\b|couch/i; // a body sits or lies on these: no overlap told
const DEG = Math.PI / 180;
const cm = (m) => Math.round(m * 100);
const m2 = (v) => Math.round(v * 100) / 100;
const label = (c) => c.subject || c.id;

const boxOf = (x, z, hx, hz, yaw, y0, y1, id) => {
	const a = yaw * DEG, ex = Math.abs(Math.cos(a)) * hx + Math.abs(Math.sin(a)) * hz, ez = Math.abs(Math.sin(a)) * hx + Math.abs(Math.cos(a)) * hz;
	return { id, min: { x: x - ex, y: y0, z: z - ez }, max: { x: x + ex, y: y1, z: z + ez } };
};
const isWallPart = (size) => size[1] >= 1.8 && Math.min(size[0], size[2]) <= 0.35 && Math.max(size[0], size[2]) >= 1.5;

/** The set's walls as boxes: wall-like cubes, and the tall thin box parts of a sculpted shell (placed by the object's turn and scale). */
function wallBoxesOf(scene) {
	const boxes = [];
	for (const o of (scene.objects ?? []).filter((row) => !row.hidden)) {
		if (isWallLike(o)) { boxes.push(boxOf(num(o.x), num(o.z), num(o.scaleX, 1) / 2, num(o.scaleZ, 1) / 2, num(o.rot), num(o.y), num(o.y) + num(o.scaleY, 1), o.name || o.id)); continue; }
		for (const part of Array.isArray(o.recipe?.parts) ? o.recipe.parts : []) {
			if (part.shape !== "box" || !Array.isArray(part.size) || !Array.isArray(part.position) || !isWallPart(part.size.map((v) => num(v)))) continue;
			const [sx, sy, sz] = part.size.map((v) => num(v)), [px, py, pz] = part.position.map((v) => num(v)), t = num(o.rot) * DEG;
			const kx = num(o.scaleX, 1), ky = num(o.scaleY, 1), kz = num(o.scaleZ, 1);
			const x = num(o.x) + (px * Math.cos(t) + pz * Math.sin(t)) * kx, z = num(o.z) + (-px * Math.sin(t) + pz * Math.cos(t)) * kz;
			const y0 = num(o.y) + (py - sy / 2) * ky;
			boxes.push(boxOf(x, z, (sx * kx) / 2, (sz * kz) / 2, num(o.rot) + num(part.rotation?.[1]), y0, y0 + sy * ky, `${o.name || o.id}/${part.id ?? "wall"}`));
		}
	}
	return boxes;
}

/** The floor the walls close in ({ minX, maxX, minZ, maxZ }, the walls' inner faces), or null for an open set (a wall short of one side). */
function roomOf(walls) {
	if (walls.length < 3) return null;
	const lo = { x: Math.min(...walls.map((w) => w.min.x)), z: Math.min(...walls.map((w) => w.min.z)) }, hi = { x: Math.max(...walls.map((w) => w.max.x)), z: Math.max(...walls.map((w) => w.max.z)) };
	const spanX = hi.x - lo.x, spanZ = hi.z - lo.z;
	if (spanX < 2 || spanZ < 2) return null;
	const side = (near, long, span, inner) => {
		const found = walls.filter((w) => near(w) && long(w) >= span * 0.5).sort((a, b) => long(b) - long(a))[0];
		return found ? inner(found) : null;
	};
	const dx = (w) => w.max.x - w.min.x, dz = (w) => w.max.z - w.min.z;
	const room = {
		minX: side((w) => w.min.x <= lo.x + 0.3, dz, spanZ, (w) => w.max.x), maxX: side((w) => w.max.x >= hi.x - 0.3, dz, spanZ, (w) => w.min.x),
		minZ: side((w) => w.min.z <= lo.z + 0.3, dx, spanX, (w) => w.max.z), maxZ: side((w) => w.max.z >= hi.z - 0.3, dx, spanX, (w) => w.min.z),
	};
	return Object.values(room).every((v) => v !== null) ? room : null;
}

/** Penetration (metres) of a body's circle into a floor box turned by yaw: positive when they overlap, `inside` when its centre is in the box. */
function reach(c, o, [w, , d]) {
	const a = -num(o.rot) * DEG, dx = num(c.x) - num(o.x), dz = num(c.z) - num(o.z);
	const lx = Math.abs(dx * Math.cos(a) + dz * Math.sin(a)) - w / 2, lz = Math.abs(-dx * Math.sin(a) + dz * Math.cos(a)) - d / 2;
	const inside = lx <= 0 && lz <= 0, gap = inside ? Math.max(lx, lz) : Math.hypot(Math.max(lx, 0), Math.max(lz, 0));
	return { depth: BODY_R * num(c.scale, 1) - gap, inside };
}

/** Does the character sit or lie in its take (a seat or a bed is a place it is meant to overlap)? Returns the ids it sits on. */
function seatOf(c, rows) {
	const lowvis = c.motionTake?.spec?.lowvis, acts = lowvis?.spec?.[lowvis?.as];
	if (!Array.isArray(acts)) return null;
	const seats = acts.filter((a) => ["sit", "lie"].includes(a?.[1]));
	return seats.length ? new Set(seats.map((a) => propObject(rows, lowvis, String(a[2]?.on ?? ""))?.id).filter(Boolean)) : null;
}

function furnitureFacts(scene, cast) {
	const rows = (scene.objects ?? []).filter((o) => !o.hollow && !PASSAGE.test(o.name || o.id) && !SEATS.test(o.name || o.id) && num(o.y) <= FLOOR_M && !isWallLike(o));
	const furniture = furnitureOf({ ...scene, objects: rows });
	return cast.flatMap((c) => {
		if (seatOf(c, scene.objects ?? [])) return []; // a seated or lying body overlaps its seat and the table it sits at
		if (num(c.y) > FLOOR_M) return [];
		return furniture.map((o) => ({ o, ...reach(c, o, sidesOf(o)) })).filter((r) => r.depth >= TOUCH_M)
			.sort((p, q) => q.depth - p.depth).slice(0, 1).map(({ o, depth, inside }) => ({
				kind: "character_in_furniture", id: c.id, with: o.id, severity: 2 + depth,
				measure: `${label(c)} (${c.id}) at x ${m2(num(c.x))}, z ${m2(num(c.z))} overlaps "${o.name || o.id}" (${o.id}) by ${cm(depth)} cm${inside ? ", its centre inside the piece" : ""}`,
				advice: "Move it clear of that piece (standing next to it is fine), or have it sit, lie or lean on it in its motion.",
			}));
	});
}

function wallFacts(cast, room) {
	if (!room) return [];
	return cast.flatMap((c) => {
		const x = num(c.x), z = num(c.z), over = Math.max(room.minX - x, x - room.maxX, room.minZ - z, z - room.maxZ);
		return over > 0.05 ? [{
			kind: "character_outside_walls", id: c.id, severity: 3 + over,
			measure: `${label(c)} (${c.id}) at x ${m2(x)}, z ${m2(z)} is ${cm(over)} cm outside the walls (inside x ${m2(room.minX)}..${m2(room.maxX)}, z ${m2(room.minZ)}..${m2(room.maxZ)})`,
			advice: "Place it inside the room, or remove or open the wall if it is meant to be outside.",
		}] : [];
	});
}

function closeFacts(cast) {
	const origin = (c) => Math.abs(num(c.x)) <= ORIGIN_M && Math.abs(num(c.z)) <= ORIGIN_M;
	const out = [];
	for (let i = 0; i < cast.length; i += 1) {
		for (let j = i + 1; j < cast.length; j += 1) {
			const a = cast[i], b = cast[j], gap = Math.hypot(num(a.x) - num(b.x), num(a.z) - num(b.z));
			if (gap >= CLOSE_M || (origin(a) && origin(b))) continue; // two bodies both left at the origin are told once, by origin
			out.push({
				kind: "characters_close", id: a.id, with: b.id, severity: 1 + (CLOSE_M - gap),
				measure: `${label(a)} (${a.id}) and ${label(b)} (${b.id}) stand ${cm(gap)} cm apart (centres)`,
				advice: "Move one of them aside unless they are meant to touch (embrace, carry, pile).",
			});
		}
	}
	return out;
}

function originFacts(scene, cast) {
	if (!furnitureOf(scene).length) return [];
	return cast.filter((c) => Math.abs(num(c.x)) <= ORIGIN_M && Math.abs(num(c.z)) <= ORIGIN_M).map((c) => ({
		kind: "character_at_origin", id: c.id, severity: 1,
		measure: `${label(c)} (${c.id}) stands at x ${m2(num(c.x))}, z ${m2(num(c.z))}, the stage default, in a set with furniture`,
		advice: "Give it the place its action happens in the set; the place is yours to choose (wherever the scene needs, centred or not).",
	}));
}

const within = (p, w) => ["x", "y", "z"].every((k) => p[k] >= w.min[k] && p[k] <= w.max[k]);

function cameraFacts(scene, cast, walls, shotIds) {
	if (!walls.length) return [];
	const byId = new Map(cast.map((c) => [c.id, c]));
	return (scene.shotDocument?.shots ?? []).filter((s) => !shotIds || shotIds.includes(s.id)).flatMap((shot) => {
		const subject = byId.get(shot.subjectIds?.[0]);
		if (!subject) return [];
		const head = { x: num(subject.x), y: num(subject.y) + HEAD_UP * num(subject.scale, 1), z: num(subject.z) };
		for (const key of shot.cameraKeys ?? []) {
			const p = key.framing?.pos;
			if (!p) continue;
			const from = { x: num(p.x), y: num(p.y), z: num(p.z) }, to = { x: from.x + (head.x - from.x) * SIGHT, y: from.y + (head.y - from.y) * SIGHT, z: from.z + (head.z - from.z) * SIGHT };
			const wall = walls.find((w) => !within(from, w) && segmentIntersectsAabb(from, to, w)); // a camera sunk in a wall's thickness is against it, not behind it
			if (wall) {
				return [{
					kind: "camera_through_wall", id: shot.id, with: wall.id, severity: 2.5,
					measure: `shot ${shot.id}: the line from its camera (x ${m2(from.x)}, y ${m2(from.y)}, z ${m2(from.z)}) to ${label(subject)}'s head crosses the wall "${wall.id}"`,
					advice: "Move the camera to the subject's side of that wall (frame_shot with another view or offset), or open that wall.",
				}];
			}
		}
		return [];
	});
}

function floorFacts(scene) {
	return floorSlabsOf(scene).filter((s) => s.top > FLOOR_MAX_TOP + 1e-6).map((s) => ({
		kind: "floor_above_zero", id: s.id, severity: 2.8 + s.top,
		measure: `floor slab "${s.name}" (${s.id}) top is at y = +${cm(s.top)} cm (the motion engine places feet at y = 0)`,
		advice: "Lower the floor slab so its top sits at y = 0..0.5 cm (e.g. y = 0.004 - scaleY), so characters' feet rest on the floor instead of sinking into it.",
	}));
}

/**
 * placementFacts(scene, { shotIds }) -> [{ kind, id, with?, measure, advice }]: at most MAX_FACTS, the worst first; [] when the
 * set reads clean. scene: one scene of a project document. shotIds: limit the camera facts to these shots.
 */
export function placementFacts(scene, { shotIds = null } = {}) {
	const floor = floorFacts(scene);
	const cast = (scene?.stage?.characters ?? []).filter((c) => !c.hidden);
	if (!cast.length && !(scene?.shotDocument?.shots ?? []).length) {
		return floor.sort((a, b) => b.severity - a.severity).slice(0, MAX_FACTS).map(({ severity: _severity, ...fact }) => fact);
	}
	const walls = wallBoxesOf(scene);
	const facts = [...floor, ...furnitureFacts(scene, cast), ...wallFacts(cast, roomOf(walls)), ...closeFacts(cast), ...originFacts(scene, cast), ...cameraFacts(scene, cast, walls, shotIds)];
	return facts.sort((a, b) => b.severity - a.severity).slice(0, MAX_FACTS).map(({ severity: _severity, ...fact }) => fact);
}
