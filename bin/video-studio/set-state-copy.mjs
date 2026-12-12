// What the "after" states of a set object (set-breaks.mjs, set-afters.mjs) share: a copy of an object with its whole group under a
// new name, a rigid swing of such a copy about a pivot (a door on its hinge, a glass over its edge), and a seeded random.
import { Euler, Quaternion, Vector3 } from "three";
import { descendantsOf } from "../../src/scene-objects.js";
import { freshObjectId, withoutMade } from "../../src/object-made.js";

export const DEG = Math.PI / 180;
const round = (v) => Math.round(v * 1000) / 1000;
export const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/** A seeded random in [0, 1): the same seed gives the same draws (mulberry32); a text seed is hashed. */
export function seeded(seed) {
	let a = typeof seed === "number" && Number.isFinite(seed) ? seed >>> 0 : [...String(seed ?? "c5")].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7);
	return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The id a new record gets from a name ("vase casse" -> "vase_casse"), free in the scene. */
export function freeId(scene, name) {
	return freshObjectId(String(name).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").toLowerCase() || "objet", scene.objects);
}

/** A name no object of the scene has (the wanted one, else with a number), so that changes can name it exactly. */
export function freeName(scene, wanted) {
	const names = new Set(scene.objects.map((o) => o.name));
	let name = wanted;
	for (let n = 2; names.has(name); n += 1) name = `${wanted} ${n}`;
	return name;
}

/** Removes a record and everything grouped under it (laying the same state again replaces it). */
export function removeTree(scene, id) {
	const gone = new Set([id, ...descendantsOf(scene.objects, id).map((o) => o.id)]);
	scene.objects = scene.objects.filter((o) => !gone.has(o.id));
}

/** Copies `source` and its group under `name`: [root, ...members], not yet in the scene (ids free, parents re-pointed). */
export function copyTree(scene, source, name) {
	const members = descendantsOf(scene.objects, source.id), taken = [...scene.objects], map = new Map();
	const rows = [source, ...members].map((row, i) => {
		const copy = structuredClone(withoutMade(row));
		copy.id = i === 0 ? freeId(scene, name) : freshObjectId(`${map.get(source.id)}_${i}`, taken);
		taken.push(copy);
		map.set(row.id, copy.id);
		copy.name = i === 0 ? name : `${name} / ${row.name || row.id}`;
		copy.hidden = false;
		return copy;
	});
	rows.forEach((copy, i) => { copy.parent = i === 0 ? source.parent ?? null : map.get([source, ...members][i].parent) ?? null; });
	return rows;
}

/** Turns the records rigidly by `deg` about the axis through `pivot` (world metres): positions go round it, orientations compose. */
export function swing(rows, pivot, axis, deg) {
	const turn = new Quaternion().setFromAxisAngle(new Vector3(...axis).normalize(), deg * DEG), centre = new Vector3(...pivot);
	for (const row of rows) {
		const p = new Vector3(num(row.x), num(row.y), num(row.z)).sub(centre).applyQuaternion(turn).add(centre);
		const own = new Quaternion().setFromEuler(new Euler(num(row.rotX) * DEG, num(row.rot) * DEG, num(row.rotZ) * DEG, "XYZ"));
		const e = new Euler().setFromQuaternion(turn.clone().multiply(own), "XYZ");
		Object.assign(row, { x: round(p.x), y: round(p.y), z: round(p.z), rotX: round(e.x / DEG), rot: round(e.y / DEG), rotZ: round(e.z / DEG) });
	}
}
