// "Break" or "tear" an object of a set (video_dress_set breaks): lays its "after" state, a group of 2 to 4 pieces of the same look
// fallen where the object stood, for shots[].changes to swap in at the moment of the shock. A primitive breaks into a stub of
// itself and flat shards; an imported model (no mesh cut) into shards boxes in its dominant colour; a flat thing (paper, a paper
// shirt) torn into two halves pulled apart. Drawn from a seed: the same seed gives the same pieces.
import { createSceneObject } from "../../src/scene-objects.js";
import { objectSize } from "../../src/object-size.js";
import { findChangeObject } from "./shot-changes.mjs";
import { floorTop } from "./set-trim.mjs";
import { dominantGlbColour } from "./glb-colour.mjs";
import { DEG, freeId, freeName, num, removeTree, seeded } from "./set-state-copy.mjs";

export const BREAKS_HELP = "breaks: [{ id (object of the set), into: 2..4 pieces (default 3), seed, name (default: the object's name + ' casse'), tear: true for a flat thing (two halves pulled apart), floor: true to land the pieces on the floor instead of where it stood }] lays the object's 'after' state, a group of pieces of its look fallen around it (an imported model breaks into boxes of its dominant colour, not a mesh cut), and answers afters [{ from, id, name, state }]: write shots[].changes [{ object: from, becomes: name, at }] on the shot of the action.";

const STUB_KINDS = new Set(["cube", "cylinder", "cone"]);
const range = (rand, low, high) => low + (high - low) * rand();
const sign = (rand) => (rand() < 0.5 ? -1 : 1);

function lookOf(obj, assets) {
	let color = obj.color;
	if (obj.renderer === "mesh") color = dominantGlbColour(assets.find((a) => a.id === obj.assetId)?.bytes) ?? color;
	return { color, ...(obj.material ? { material: obj.material } : {}), ...(obj.finish ? { finish: obj.finish } : {}), ...(obj.glow ? { glow: obj.glow } : {}) };
}

// one piece: a cube or cylinder of world size [sx, sy, sz], base centre at (x, y, z), a child of the group
function piece(scene, group, kind, look, p, name) {
	const o = createSceneObject(kind, scene.objects, { x: p.x, z: p.z, rot: p.rot });
	Object.assign(o, look, { id: `${group.id}_${scene.objects.length}`, name, y: Math.round(p.y * 1000) / 1000, rotX: p.rotX ?? 0, rotZ: p.rotZ ?? 0, scaleX: p.s[0], scaleY: p.s[1], scaleZ: p.s[2], parent: group.id });
	scene.objects.push(o);
	return o.id;
}

function shatter(scene, group, obj, size, ground, look, into, rand) {
	const len = Math.max(size.width, size.depth, size.height * 0.5), ids = [];
	const stub = STUB_KINDS.has(obj.renderer);
	for (let i = 0; i < into; i += 1) {
		if (i === 0 && stub) { // what stays of the body: its low part, a little askew
			const h = Math.max(0.02, size.height * range(rand, 0.2, 0.34));
			ids.push(piece(scene, group, obj.renderer, look, { x: obj.x + range(rand, -0.1, 0.1) * size.width, z: obj.z + range(rand, -0.1, 0.1) * size.depth, y: ground, rot: obj.rot + range(rand, -25, 25), rotX: range(rand, -5, 5), rotZ: range(rand, -5, 5), s: [size.width, h, size.depth] }, `${group.name} / socle`));
			continue;
		}
		const a = len * range(rand, 0.35, 0.6), c = len * range(rand, 0.25, 0.45), b = Math.max(0.012, Math.min(size.height, len) * range(rand, 0.08, 0.16));
		const angle = ((i + range(rand, -0.25, 0.25)) / into) * Math.PI * 2 + 0.6, r = len * range(rand, 0.7, 1.2);
		const tx = range(rand, 8, 24) * sign(rand), tz = range(rand, 8, 24) * sign(rand);
		ids.push(piece(scene, group, "cube", look, {
			x: obj.x + Math.cos(angle) * r, z: obj.z + Math.sin(angle) * r, y: ground + (a / 2) * Math.abs(Math.sin(tz * DEG)) + (c / 2) * Math.abs(Math.sin(tx * DEG)),
			rot: range(rand, 0, 180), rotX: tx, rotZ: tz, s: [a, b, c],
		}, `${group.name} / morceau ${i + 1}`));
	}
	return ids;
}

// two halves of a flat thing, pulled apart along its longer side and turned a few degrees in its plane
function tear(scene, group, obj, size, ground, look, rand) {
	const dims = [size.width, size.height, size.depth], thin = dims.indexOf(Math.min(...dims)), ids = [];
	const plane = [0, 1, 2].filter((i) => i !== thin), longer = dims[plane[0]] >= dims[plane[1]] ? plane[0] : plane[1];
	const gap = dims[longer] * range(rand, 0.06, 0.12), cut = range(rand, 0.42, 0.58), yaw = obj.rot * DEG;
	[[0, cut, -1], [cut, 1, 1]].forEach(([from, to, side], i) => {
		const part = dims[longer] * (to - from), tilt = range(rand, 4, 10) * (i ? 1 : -1);
		const local = [0, 0, 0]; // the offset of the piece's own origin in the object's frame: x across, y up (its base), z deep
		local[longer] = longer === 1 ? dims[1] * from + (side * gap) / 2 : dims[longer] * ((from + to) / 2 - 0.5) + (side * gap) / 2;
		const s = [...dims]; s[longer] = part;
		ids.push(piece(scene, group, "cube", look, {
			x: obj.x + local[0] * Math.cos(yaw) + local[2] * Math.sin(yaw), z: obj.z - local[0] * Math.sin(yaw) + local[2] * Math.cos(yaw), y: ground + local[1],
			rot: obj.rot + (thin === 1 ? tilt : 0), rotX: thin === 0 ? tilt : 0, rotZ: thin === 2 ? tilt : 0, s,
		}, `${group.name} / ${i ? "moitie droite" : "moitie gauche"}`));
	});
	return ids;
}

/** Lays each break spec on the set (mutates scene.objects). Returns { added: [{ from, id, name, state, pieces, note? }], warnings }. */
export function addBreaks(scene, breaks, assets = []) {
	const added = [], warnings = [];
	for (const spec of Array.isArray(breaks) ? breaks : []) {
		if (!spec || typeof spec !== "object") continue;
		const found = findChangeObject(scene, String(spec.id ?? spec.object ?? ""));
		if (found.error) { warnings.push(`breaks "${spec.id ?? ""}": ${found.error}.`); continue; }
		const obj = found.object, size = objectSize(obj), rand = seeded(spec.seed ?? obj.id);
		const name = spec.name ? String(spec.name) : `${obj.name || obj.id} casse`;
		const prior = scene.objects.find((o) => o.name === name && o.renderer === "empty");
		if (prior) removeTree(scene, prior.id);
		const group = createSceneObject("empty", scene.objects, { x: obj.x, z: obj.z, rot: obj.rot });
		Object.assign(group, { id: freeId(scene, name), name: freeName(scene, name), y: num(obj.y), parent: obj.parent ?? null });
		const ground = spec.floor === true ? floorTop(scene.objects.filter((o) => o.id !== obj.id), obj.x, obj.z) : num(obj.y);
		scene.objects.push(group);
		const flat = spec.tear === true, into = Math.min(4, Math.max(2, Math.round(num(spec.into, 3))));
		const ids = flat ? tear(scene, group, obj, size, ground, lookOf(obj, assets), rand) : shatter(scene, group, obj, size, ground, lookOf(obj, assets), into, rand);
		const note = obj.renderer === "mesh" ? "imported model: the pieces are boxes in its dominant colour, the mesh is not cut" : undefined;
		added.push({ from: obj.id, id: group.id, name: group.name, state: flat ? "torn" : "broken", pieces: ids.length, ...(note ? { note } : {}) });
	}
	return { added, warnings };
}
