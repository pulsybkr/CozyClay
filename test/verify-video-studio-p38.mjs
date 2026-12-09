#!/usr/bin/env node
// Video Studio placement facts (placement-facts.mjs): each fact fires on its case and stays silent on the near case that is
// right (0.6 m from a piece, a rug, a hollow prop, a seated body, a door, a camera inside the room); a clean set answers [].
import assert from "node:assert/strict";
import { placementFacts, MAX_FACTS } from "../bin/video-studio/placement-facts.mjs";

const cube = (id, x, z, sx, sy, sz, extra = {}) => ({ id, name: id, renderer: "cube", x, y: 0, z, rot: 0, scaleX: sx, scaleY: sy, scaleZ: sz, footprint: { width: 1, depth: 1 }, height: 1, ...extra });
const walls = () => [cube("w-n", 0, -3, 6, 3, 0.2), cube("w-s", 0, 3, 6, 3, 0.2), cube("w-w", -3, 0, 0.2, 3, 6), cube("w-e", 3, 0, 0.2, 3, 6)];
const table = (extra = {}) => cube("table", 1, 1, 1.2, 0.75, 0.8, extra); // x 0.4..1.6, z 0.6..1.4
const who = (id, x, z, extra = {}) => ({ id, subject: id, x, y: 0, z, rot: 0, scale: 1, hidden: false, ...extra });
const set = (objects, characters, shots = []) => ({ id: "s", objects, stage: { characters }, shotDocument: { shots } });
const kinds = (scene, opts) => placementFacts(scene, opts).map((f) => f.kind);
const room = (...c) => set([...walls(), table()], c);

// 1. left at the origin among furniture: told with id and measure; a body placed anywhere else (off-centre) is not
let f = placementFacts(room(who("a", 0, 0)));
assert.equal(f.length, 1, JSON.stringify(f));
assert.equal(f[0].kind, "character_at_origin"); assert.equal(f[0].id, "a"); assert.match(f[0].measure, /x 0, z 0/); assert.ok(f[0].advice);
assert.deepEqual(kinds(room(who("a", 0.2, 0))), [], "20 cm off the origin is a choice");
assert.deepEqual(kinds(set(walls(), [who("a", 0, 0)])), [], "no furniture: nothing to be among");
assert.deepEqual(kinds(room(who("a", -2, -1.5))), [], "a corner, off-centre: never told");
// two bodies both at the origin: told once each, not as a close pair
assert.deepEqual(kinds(room(who("a", 0, 0), who("b", 0, 0))), ["character_at_origin", "character_at_origin"]);
// 2. a body overlapping a piece on the floor: 0.1 m inside its edge is told; 0.6 m from it is not
f = placementFacts(room(who("a", 1.6 + 0.2, 1)));
assert.equal(f.length, 1); assert.equal(f[0].kind, "character_in_furniture"); assert.equal(f[0].with, "table"); assert.match(f[0].measure, /by 10 cm/);
assert.deepEqual(kinds(room(who("a", 2.2, 1))), [], "0.6 m from the piece");
assert.deepEqual(kinds(room(who("a", 1.6 + 0.25, 1))), [], "grazing: under the touch margin");
assert.deepEqual(kinds(set([...walls(), table({ hollow: true })], [who("a", 1, 1)])), [], "a hollow prop");
assert.deepEqual(kinds(set([...walls(), cube("rug", 1, 1, 2, 0.02, 2)], [who("a", 1, 1)])), [], "a flat rug");
assert.deepEqual(kinds(set([...walls(), cube("hung", 1, 1, 1, 0.4, 1, { y: 2 })], [who("a", 1, 1)])), [], "hung above the floor");
assert.deepEqual(kinds(set([...walls(), cube("porte", 1, 1, 1, 2, 0.2)], [who("a", 1, 1)])), [], "a door is walked through");
assert.deepEqual(kinds(set([...walls(), cube("canapé", 1, 1, 2, 0.8, 0.9)], [who("a", 1, 1)])), [], "a sofa is sat on");
const seated = who("a", 1, 1, { motionTake: { spec: { lowvis: { as: "k", spec: { k: [[0, "sit", { on: "table" }]] } } } } });
assert.deepEqual(kinds(room(seated)), [], "seated in its take");
// 3. two bodies under 0.4 m (centres)
f = placementFacts(room(who("a", -2, 1), who("b", -1.7, 1)));
assert.equal(f.length, 1); assert.equal(f[0].kind, "characters_close"); assert.match(f[0].measure, /30 cm apart/);
assert.deepEqual(kinds(room(who("a", -2, 1), who("b", -1.5, 1))), [], "50 cm apart");
// 4. outside the walls
f = placementFacts(room(who("a", 4, 0)));
assert.equal(f.length, 1); assert.equal(f[0].kind, "character_outside_walls"); assert.match(f[0].measure, /outside the walls/);
assert.deepEqual(kinds(room(who("a", 2.5, 0))), [], "inside");
assert.deepEqual(kinds(set([walls()[0], who("a", 9, 9)].slice(0, 1), [who("a", 9, 9)])), [], "an open set (one wall) has no outside");
// a sculpted shell counts the same as cube walls
const parts = [["n", [0, 1.4, -1.5], [4, 2.8, 0.12]], ["s", [0, 1.4, 1.5], [4, 2.8, 0.12]], ["w", [-2, 1.4, 0], [0.12, 2.8, 3]], ["e", [2, 1.4, 0], [0.12, 2.8, 3]]].map(([id, position, size]) => ({ id, shape: "box", position, size }));
const shell = { id: "shell", name: "shell", renderer: "sculpt", x: 0, y: 0, z: 0, rot: 0, scaleX: 1, scaleY: 1, scaleZ: 1, recipe: { parts } };
assert.deepEqual(kinds(set([shell], [who("a", 3, 0)])), ["character_outside_walls"], "outside a sculpted shell");
assert.deepEqual(kinds(set([shell], [who("a", 1, 0)])), [], "inside a sculpted shell");
// 5. a camera behind a wall
const shot = (pos) => ({ id: "S1", subjectIds: ["a"], cameraKeys: [{ frame: 0, framing: { pos } }] });
f = placementFacts(set(walls(), [who("a", 0, 0)], [shot({ x: 0, y: 1.5, z: -5 })]));
assert.equal(f.length, 1); assert.equal(f[0].kind, "camera_through_wall"); assert.equal(f[0].id, "S1"); assert.equal(f[0].with, "w-n");
assert.deepEqual(kinds(set(walls(), [who("a", 0, 0)], [shot({ x: 0, y: 1.5, z: -2 })])), [], "camera inside the room");
assert.deepEqual(kinds(set(walls(), [who("a", 0, 0)], [shot({ x: 0, y: 1.5, z: -3 })])), [], "camera sunk in the wall's thickness");
assert.deepEqual(kinds(set(walls(), [who("a", 0, 0)], [shot({ x: 0, y: 1.5, z: -5 })]), { shotIds: ["S9"] }), [], "limited to other shots");
// a clean set and a limit
assert.deepEqual(placementFacts(room(who("a", -2, -1.5), who("b", 0.5, -1.5)), {}), [], "clean set");
const crowd = Array.from({ length: 12 }, (_, i) => who(`c${i}`, 4 + i, 0));
assert.equal(placementFacts(room(...crowd)).length, MAX_FACTS, "capped");
console.log("PASS verify-video-studio-p38 (placement facts: origin, furniture, close, outside walls, camera behind a wall; clean cases silent)");
