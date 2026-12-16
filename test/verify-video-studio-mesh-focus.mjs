// An insert's focus aims at where an imported model's body really is: the Studio draws a model at its file's origin on x
// and z, and a library model's origin may sit at its edge (ep pi-savant-bxt5zvsqfgw, 15 Dec: a calendar's 31 cm off, the
// close-up on it showed a bare wall). mesh-geometry.mjs measures the model's box from the GLB; focus.mjs aims at it.
import assert from "node:assert/strict";
import { bodyCentre, measureSceneMeshes, meshBox } from "../bin/video-studio/mesh-geometry.mjs";
import { resolveFocus } from "../bin/video-studio/focus.mjs";

/** A GLB whose one mesh spans min..max (only the accessor's bounds are read). */
function glb(min, max) {
	const json = Buffer.from(JSON.stringify({ asset: { version: "2.0" }, meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ componentType: 5126, count: 2, type: "VEC3", min, max }] }));
	const pad = Buffer.alloc((4 - (json.length % 4)) % 4, 0x20), body = Buffer.concat([json, pad]);
	const head = Buffer.alloc(20);
	head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + body.length, 8);
	head.writeUInt32LE(body.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
	const out = Buffer.concat([head, body]);
	return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

// a 1.24 x 0.84 x 0.56 model whose origin is at its left edge, stood 0.42 m tall (scale 0.5)
const asset = { id: "mesh-cal", type: "model/gltf-binary", bytes: glb([0, 0, -0.56], [1.24, 0.84, 0]) };
const cal = { id: "mesh-1", name: "calendrier", renderer: "mesh", assetId: "mesh-cal", x: -0.9, y: 1.5, z: -2.35, rot: 0, scaleX: 1, scaleY: 1, scaleZ: 1, height: 0.42, footprint: { width: 0.42, depth: 0.42 } };
const scene = { objects: [cal, { id: "w", name: "Wall", renderer: "cube", x: 0, y: 0, z: -2.6, scaleX: 6, scaleY: 2.6, scaleZ: 0.1 }] };

const before = resolveFocus(scene, { focus: "calendrier", kind: "insert" });
assert.ok(Math.abs(before.target.x + 0.9) < 1e-9 && Math.abs(before.target.z + 2.35) < 1e-9, "unmeasured: the object's origin, as before");

measureSceneMeshes([scene], [asset]);
const box = meshBox(cal);
assert.ok(Math.abs(box.cx - 0.31) < 1e-9 && Math.abs(box.cz + 0.14) < 1e-9, "the body's middle, fitted to the stored height");
assert.ok(Math.abs(box.width - 0.62) < 1e-9 && Math.abs(box.depth - 0.28) < 1e-9, "the real width and depth, not the guessed cube");

const after = resolveFocus(scene, { focus: "calendrier", kind: "insert" });
assert.ok(Math.abs(after.target.x + 0.59) < 1e-9 && Math.abs(after.target.z + 2.49) < 1e-9, `aimed at the body, got ${JSON.stringify(after.target)}`);
assert.ok(Math.abs(after.extent - 0.62) < 1e-9, "sized on the real body");

// a quarter turn carries the offset with it (three.js yaw: local +x goes to world -z)
const turned = { ...cal, rot: 90 };
measureSceneMeshes([{ objects: [turned] }], [asset]);
const c = bodyCentre(turned);
assert.ok(Math.abs(c.x - (-0.9 - 0.14)) < 1e-9 && Math.abs(c.z - (-2.35 - 0.31)) < 1e-9, `turned offset, got ${JSON.stringify(c)}`);

// a primitive or a model with no stored record keeps its own origin
assert.deepEqual(bodyCentre(scene.objects[1]), { x: 0, z: -2.6 });
measureSceneMeshes([{ objects: [{ ...cal, assetId: "missing" }] }], [asset]);
console.log("ok mesh-focus: an insert aims at an imported model's measured body, not its file origin");
