#!/usr/bin/env node
// video_dress_set reads the size of a primitive however it is spelled, and says a key it does not read. Only scaleX /
// scaleY / scaleZ were read and nothing said so: size, w/h/d or scale_x left a 1 m cube in silence (kh-bus, 18/12).
import assert from "node:assert/strict";
import { primitiveScale, unreadKeys, isPrimitive } from "../bin/video-studio/primitive-size.mjs";
import { restyleObjects } from "../bin/video-studio/set-trim.mjs";

const xyz = (s) => [s.scaleX, s.scaleY, s.scaleZ];
assert.deepEqual(xyz(primitiveScale({ size: [2.4, 0.4, 0.5] })), [2.4, 0.4, 0.5], "size in metres on a cube");
assert.deepEqual(xyz(primitiveScale({ w: 2.4, h: 0.4, d: 0.5 })), [2.4, 0.4, 0.5], "w / h / d");
assert.deepEqual(xyz(primitiveScale({ width: 2.4, height: 0.4, depth: 0.5 })), [2.4, 0.4, 0.5], "width / height / depth");
assert.deepEqual(xyz(primitiveScale({ scale_x: 2, scale_y: 3, scale_z: 4 })), [2, 3, 4], "scale_x..");
assert.deepEqual(xyz(primitiveScale({ scaleX: 2, scaleY: 3, scaleZ: 4 })), [2, 3, 4], "scaleX.. as before");
assert.deepEqual(xyz(primitiveScale({ scale: [2, 3, 4] })), [2, 3, 4], "scale: [x, y, z]");
assert.deepEqual(xyz(primitiveScale({ scale: 2 })), [2, 2, 2], "scale: n");
assert.deepEqual(xyz(primitiveScale({ size: [4, 0, 6] }, "plane")).map((v, i) => (i === 1 ? 0 : v)), [2, 0, 3], "a plane is 2 x 2 m: 4 x 6 m is a factor of 2 and 3");
assert.deepEqual(primitiveScale({ h: 2.5 }), { scaleY: 2.5 }, "one axis only");
assert.equal(primitiveScale({ x: 1, z: 2, color: "#ffffff" }), null, "no size given: nothing changes");
assert.equal(primitiveScale({ scaleX: 0 }).scaleX, 0.01, "never a zero scale");

assert.deepEqual(unreadKeys({ kind: "cube", size: [1, 1, 1], x: 0, color: "#ffffff" }, "p"), [], "every usual key is read");
const said = unreadKeys({ kind: "cube", taille: 2, forme: "box" }, 'primitives[] "siege"');
assert.deepEqual(unreadKeys({ shape: "sphere", type: "cube" }, "p"), [], "shape and type are read as kind");
assert.equal(said.length, 1);
assert.match(said[0], /"taille", "forme" not read/);
assert.match(said[0], /size: \[width, height, depth\]/);

// updates[]: a primitive already in the set is resized where it stands; an imported model is not
const scene = { objects: [{ id: "siege", name: "Siège 1", renderer: "cube", scaleX: 1, scaleY: 1, scaleZ: 1 }, { id: "bus", name: "Bus", renderer: "mesh", scaleX: 1, scaleY: 1, scaleZ: 1 }] };
assert.ok(isPrimitive(scene.objects[0]) && !isPrimitive(scene.objects[1]));
const changed = restyleObjects(scene, [{ id: "siege", size: [0.45, 0.44, 0.45] }, { id: "bus", size: [3, 3, 3] }]);
assert.deepEqual(xyz(scene.objects[0]), [0.45, 0.44, 0.45], "the seat is 44 cm high");
assert.deepEqual(changed[0].resized, [0.45, 0.44, 0.45]);
assert.deepEqual(xyz(scene.objects[1]), [1, 1, 1], "an imported model keeps its scale");

console.log("verify-video-studio-p120: ok");
