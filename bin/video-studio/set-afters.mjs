// Ready-made "after" states of an object of a set (video_dress_set afters): tipped (the copy lying on its side over its base
// edge, on what carries it), open (a door on its hinge, a lid, a drawer), full (the copy with a disc of liquid) and empty (the
// copy without one). Each is a copy of the object and its group under a new name; shots[].changes swaps it in at the shock.
import { createSceneObject } from "../../src/scene-objects.js";
import { objectSize } from "../../src/object-size.js";
import { findChangeObject } from "./shot-changes.mjs";
import { DEG, copyTree, freeName, num, removeTree, swing } from "./set-state-copy.mjs";

const AFTERS_STATES = ["tipped", "open", "empty", "full"];
export const AFTERS_HELP = "afters: [{ id (object of the set), state: tipped|open|full|empty, name, dir (tipped: degrees, 0 = toward +x, 90 = toward +z), hinge: left|right and swing: front|back (open a door: left/right seen from its front), part: door|lid|drawer, liquid (colour) }] makes the object's 'after' state beside it (tipped: lying on its side on what carries it; open: the door swung 90 degrees on its hinge, the lid up, the drawer pulled; full: with a disc of liquid; empty: without one) and answers afters [{ from, id, name, state }]: write shots[].changes [{ object: from, becomes: name, at }] on the shot of the action.";

const SUFFIX = { tipped: "renverse", open: "ouvert", empty: "vide", full: "plein" };
const PART = [[/lid|couvercle|capot|hood|trunk|coffre|laptop|ordi|boite|box/i, "lid"], [/drawer|tiroir/i, "drawer"]];
const LIQUID_NAME = /liquid|liquide|\beau\b|water|\blait\b|\bjus\b|\bvin\b/i;
const r3 = (list) => list.map((v) => Math.round(v * 1000) / 1000);
const fold = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "");

// the object's local axes in the world (its yaw), and its half extent along a horizontal direction d
const axes = (rot) => ({ ux: [Math.cos(rot * DEG), -Math.sin(rot * DEG)], uz: [Math.sin(rot * DEG), Math.cos(rot * DEG)] });
const half = (size, rot, d) => { const { ux, uz } = axes(rot); return (Math.abs(d[0] * ux[0] + d[1] * ux[1]) * size.width + Math.abs(d[0] * uz[0] + d[1] * uz[1]) * size.depth) / 2; };

function tipped(rows, obj, size, spec) {
	const dir = num(spec.dir) * DEG, d = [Math.cos(dir), Math.sin(dir)], edge = [obj.x + d[0] * half(size, obj.rot, d), num(obj.y), obj.z + d[1] * half(size, obj.rot, d)];
	swing(rows, edge, [d[1], 0, -d[0]], 90);
	return { hint: { tip: { pivot: r3(edge), axis: r3([d[1], 0, -d[0]]), deg: 90 } } };
}

function open(rows, obj, size, spec) {
	const part = ["door", "lid", "drawer"].includes(spec.part) ? spec.part : (PART.find(([re]) => re.test(fold(obj.name || obj.id)))?.[1] ?? "door");
	const { ux, uz } = axes(obj.rot), y = num(obj.y);
	if (part === "drawer") {
		const by = size.depth * 0.6;
		for (const r of rows) { r.x = Math.round((r.x + uz[0] * by) * 1000) / 1000; r.z = Math.round((r.z + uz[1] * by) * 1000) / 1000; }
		return { part, hint: { move: { to: r3([rows[0].x, y, rows[0].z]) } } };
	}
	if (part === "lid") { // up about its back edge, along its width
		const back = [obj.x - uz[0] * (size.depth / 2), y, obj.z - uz[1] * (size.depth / 2)];
		swing(rows, back, [ux[0], 0, ux[1]], -100);
		return { part, hint: { tip: { pivot: r3(back), axis: r3([ux[0], 0, ux[1]]), deg: -100 } } };
	}
	const side = spec.hinge === "right" ? 1 : -1, hinge = [obj.x + ux[0] * side * (size.width / 2), y, obj.z + ux[1] * side * (size.width / 2)];
	const deg = (spec.hinge === "right" ? 90 : -90) * (spec.swing === "back" ? -1 : 1);
	swing(rows, hinge, [0, 1, 0], deg);
	return { part, hint: { tip: { pivot: r3(hinge), axis: [0, 1, 0], deg } } };
}

function liquid(scene, root, size, colour) {
	const disc = createSceneObject("cylinder", scene.objects, { x: root.x, z: root.z });
	Object.assign(disc, { id: `${root.id}_liquide`, name: `${root.name} / liquide`, y: num(root.y) + size.height * 0.78, scaleX: size.width * 0.82, scaleY: 0.012, scaleZ: size.depth * 0.82, color: /^#[0-9a-fA-F]{6}$/.test(colour ?? "") ? colour : "#4f9dd9", parent: root.id });
	return disc;
}

/** Makes each after state (mutates scene.objects). Returns { added: [{ from, id, name, state, ...hint }], warnings }. */
export function addAfters(scene, afters) {
	const added = [], warnings = [];
	for (const spec of Array.isArray(afters) ? afters : []) {
		if (!spec || typeof spec !== "object") continue;
		const found = findChangeObject(scene, String(spec.id ?? spec.object ?? ""));
		if (found.error) { warnings.push(`afters "${spec.id ?? ""}": ${found.error}.`); continue; }
		if (!AFTERS_STATES.includes(spec.state)) { warnings.push(`afters "${spec.id}": unknown state "${spec.state}" (states: ${AFTERS_STATES.join(", ")}).`); continue; }
		const obj = found.object, size = objectSize(obj);
		if (obj.attach || obj.path) { warnings.push(`afters "${obj.name || obj.id}": it rides a body or follows a path, its numbers are not where it stands: lay it on the set first.`); continue; }
		const wanted = spec.name ? String(spec.name) : `${obj.name || obj.id} ${SUFFIX[spec.state]}`;
		const prior = scene.objects.find((o) => o.name === wanted && o.id !== obj.id);
		if (prior) removeTree(scene, prior.id);
		let rows = copyTree(scene, obj, freeName(scene, wanted)), extra = {};
		if (spec.state === "tipped") extra = tipped(rows, obj, size, spec);
		else if (spec.state === "open") extra = open(rows, obj, size, spec);
		else if (spec.state === "empty") rows = rows.filter((r) => r === rows[0] || !LIQUID_NAME.test(fold(r.name)));
		scene.objects.push(...rows);
		if (spec.state === "full") scene.objects.push(liquid(scene, rows[0], size, spec.liquid));
		const { hint, part } = extra;
		const note = obj.renderer === "mesh" && spec.state === "open" ? "imported model: the whole model swings; a door that is a leaf in a frame must be a separate piece to open alone" : undefined;
		added.push({ from: obj.id, id: rows[0].id, name: rows[0].name, state: spec.state, ...(part ? { part } : {}), ...(hint ? { hint } : {}), ...(note ? { note } : {}) });
	}
	return { added, warnings };
}
