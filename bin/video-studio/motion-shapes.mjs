// The drawn shape of a set's objects for the file motion path (motion-shots.mjs), measured in node as the Studio page
// measures it for its motion writer: the Studio's own drawing of the object (an imported model fitted as
// src/imported-mesh.jsx fits it, a sculpt built by src/sculpt-geometry.js) under a group scaled as the stage scales it
// (src/props.jsx), then tops.js objectParts over that group. studioScene (src/lowvis/studio/scene.js, tops) turns these
// parts into a prop's parts and ids.shapes, which the motion tool sets on the scene (src/lowvis/pi/shapes.mjs).
// Primitives are drawn as their box: they get no parts (their prop is their box). A model the loader cannot read (a
// compressed one: no Draco decoder here) is left unmeasured and stays its box.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { objectParts } from "../../src/lowvis/studio/tops.js";
import { cloneMeshGraph } from "../../src/mesh-graph-clone.js";
import { arrayBufferOf } from "../../src/scene-fbx.js";

const graphs = new Map(); // asset id -> Promise of its parsed scene graph (null: unreadable), once per process
const measured = new Map(); // "<asset id or recipe> <height> <scale>" -> parts

function graphOf(asset) {
	if (!graphs.has(asset.id)) {
		const bytes = arrayBufferOf(asset.bytes);
		graphs.set(asset.id, bytes ? new GLTFLoader().parseAsync(bytes, "").then(gltf => gltf.scene, () => null) : Promise.resolve(null));
	}
	return graphs.get(asset.id);
}

/** An imported model as the stage draws it: its graph scaled so its box is the record's height, its underside on y = 0. */
function fitted(source, height) {
	const root = cloneMeshGraph(source);
	root.updateMatrixWorld(true);
	const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
	if (Number.isFinite(height) && height > 0 && size.y > 1e-8) {
		root.scale.multiplyScalar(height / size.y);
		root.updateMatrixWorld(true);
		box.setFromObject(root);
	}
	if (Number.isFinite(box.min.y)) root.position.y -= box.min.y;
	root.traverse(node => { if (node.isLight || node.isCamera) node.visible = false; });
	return root;
}

/** The parts of one object (its own frame, base pivot, its scale in the sizes), or null when it is drawn as its box or
 *  cannot be measured here. */
async function partsOf(row, assets) {
	const scale = [row.scaleX ?? 1, row.scaleY ?? 1, row.scaleZ ?? 1];
	let key, content;
	if (row.renderer === "mesh") {
		const asset = assets.get(row.assetId);
		if (!asset) return null;
		key = `${row.assetId} ${row.height} ${scale}`;
		if (measured.has(key)) return measured.get(key);
		const source = await graphOf(asset);
		content = source ? fitted(source, Number(row.height)) : null;
	} else if (row.renderer === "sculpt" && row.recipe) {
		key = `${JSON.stringify(row.recipe)} ${scale}`;
		if (measured.has(key)) return measured.get(key);
		// loaded on a sculpt only: its cutters load a second three.js (three-bvh-csg)
		const { buildSculptGroup } = await import("../../src/sculpt-geometry.js");
		try { content = buildSculptGroup(row.recipe, { materialFor: () => new THREE.MeshBasicMaterial() }); } catch { content = null; }
	} else return null;
	let parts = null;
	if (content) {
		const group = new THREE.Group();
		group.scale.set(...scale);
		group.add(content);
		parts = objectParts(group);
	}
	measured.set(key, parts?.length ? parts : null);
	return measured.get(key);
}

/**
 * withDrawnParts(objects, assets) -> the object rows, each imported model and sculpt with `parts` (the describe answer's
 * field the Studio fills when asked { parts: true }, src/lowvis/studio/tops.js withTops). assets: the project's asset
 * records ({ id, bytes }).
 */
export async function withDrawnParts(objects = [], assets = []) {
	const byId = new Map((assets ?? []).map(asset => [asset.id, asset]));
	return Promise.all(objects.map(async row => {
		if (!row || row.hidden) return row;
		const parts = await partsOf(row, byId);
		return parts ? { ...row, parts } : row;
	}));
}

const sameTurn = (a, b) => Math.abs((((Number(a) || 0) - (Number(b) || 0)) % 360 + 540) % 360 - 180) < 1;
const sameSize = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) < 0.01);

/**
 * shapesFor(scene, told, shapes) -> { shapes, boxed: [<prop id>] }: the drawn shapes (studioScene ids.shapes) that hold
 * for the props of the scene a shot is compiled with. A shape is in its prop's own frame: a prop the scene gives another
 * turn or another footprint than the set's (told: the scene video_shot_scene gives) would get its parts turned or
 * stretched off the object, so it keeps its box (boxed).
 */
export function shapesFor(scene, told, shapes) {
	const set = new Map((told?.props ?? []).map(p => [p.id, p])), out = { ...(shapes ?? {}) }, boxed = [];
	for (const p of scene?.props ?? []) {
		const q = set.get(p.id);
		if (!q || !out[p.id] || (sameTurn(p.turn, q.turn) && sameSize([p.size?.[0], p.size?.[2]], [q.size?.[0], q.size?.[2]]))) continue;
		delete out[p.id];
		boxed.push(p.id);
	}
	return { shapes: out, boxed };
}
