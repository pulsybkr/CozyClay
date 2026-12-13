#!/usr/bin/env node
// Video Studio p96 — an insert or B-roll whose focus is a bare primitive block is a fix of video_check_shots (MCP) and of the
// live check (primitive-focus.mjs): an insert on a cube is flagged (in French, with the way out); on an imported model, on a
// screen object (overlay on:, or a screen feed), on a cylinder (a cup) it is not; walls and floor are never flagged; a
// B-roll on a place is not; a focus given as a point reaches the object at that point; both checks call the same measure.
// Mutations: M1 the cube is let through; M2 a model is flagged; M3 the overlay on: is ignored; M4 a wall is flagged; M5 a place is flagged.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { primitiveFocusIssues } from "../bin/video-studio/primitive-focus.mjs";

let failures = 0;
async function check(name, fn) {
	try { await fn(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.log(`FAIL ${name} - ${error.stack?.split("\n").slice(0, 3).join(" | ") ?? error.message}`); }
}
const cube = (name, x, extra = {}) => ({ id: name, name, renderer: "cube", x, y: 0.5, z: 0, scaleX: 0.3, scaleY: 0.3, scaleZ: 0.3, material: "plastic", ...extra });
const scene = (objects) => ({ id: "set-room", name: "Room", objects });
const base = [
	{ id: "sol", name: "sol_salon", renderer: "cube", x: 0, y: -0.04, z: 0, scaleX: 6, scaleY: 0.04, scaleZ: 6 },
	{ id: "mur", name: "mur_fond", renderer: "cube", x: 0, y: 1.4, z: -3, scaleX: 6, scaleY: 2.8, scaleZ: 0.12 },
];
const run = (objects, shot, overlays = []) => primitiveFocusIssues({ sets: { room: { name: "Room" } }, shots: [{ set: "room", ...shot }], overlays }, [scene([...base, ...objects])]).fix;

await check("an insert on a cube is a fix, in French, with the way out", () => {
	const fix = run([cube("boite", 1)], { id: "S4", kind: "insert", focus: "boite" });
	assert.equal(fix.length, 1);
	assert.match(fix[0], /^S4 \(insert\) montre « boite », un simple bloc/);
	assert.match(fix[0], /asset_library_search/);
	assert.match(fix[0], /on: "boite"/);
});
await check("an insert on an imported model is not flagged", () => {
	assert.deepEqual(run([{ id: "banc", name: "banc", renderer: "mesh", x: 1, y: 0, z: 0, scaleX: 1, scaleY: 1, scaleZ: 1, assetId: "mesh-1" }], { id: "S5", kind: "insert", focus: "banc" }), []);
});
await check("an insert on a screen object with an overlay on: is not flagged", () => {
	const phone = cube("telephone", 1, { scaleX: 0.075, scaleY: 0.15, scaleZ: 0.014 });
	assert.deepEqual(run([phone], { id: "S6", kind: "insert", focus: "telephone" }, [{ id: "O1", type: "screen", on: "telephone" }]), []);
	assert.equal(run([phone], { id: "S6", kind: "insert", focus: "telephone" }).length, 1, "without the overlay it is flagged");
	assert.deepEqual(run([{ ...phone, screen: [{ from: 0, to: 10 }] }], { id: "S6", kind: "insert", focus: "telephone" }), [], "a screen feed written into the project counts too");
});
await check("walls and the floor are never flagged, as a focus either", () => {
	assert.deepEqual(run([], { id: "S7", kind: "broll", focus: "sol_salon" }), []);
	assert.deepEqual(run([], { id: "S8", kind: "insert", focus: "mur_fond" }), []);
	assert.deepEqual(run([], { id: "S9", kind: "broll", focus: "le salon" }), []);
});
await check("a cup (cylinder) and a B-roll on a place are not flagged", () => {
	assert.deepEqual(run([{ ...cube("tasse", 1), renderer: "cylinder" }], { id: "S10", kind: "insert", focus: "tasse" }), []);
	const room = ["lit", "table", "chaise", "armoire", "bureau"].map((n, i) => cube(`${n}_salon`, i));
	assert.deepEqual(run(room, { id: "S11", kind: "broll", focus: "le salon avec lit, table, chaise, armoire et bureau" }), []);
});
await check("a focus naming a phone and a bed is judged on the phone; a point reaches the object there; a scene shot is skipped", () => {
	const objects = [cube("telephone", 0.5), { id: "lit", name: "lit", renderer: "mesh", x: 0, y: 0, z: 0, scaleX: 1, scaleY: 1, scaleZ: 1, assetId: "m" }];
	assert.match(run(objects, { id: "S12", kind: "insert", focus: "téléphone posé sur le lit" })[0], /« telephone »/);
	assert.equal(run([cube("boite", 1)], { id: "S13", kind: "insert", focusAt: { x: 1, y: 0.3, z: 0 } }).length, 1);
	assert.deepEqual(run([cube("boite", 1)], { id: "S14", kind: "insert", focusAt: { x: 4, y: 0.3, z: 2 } }), []);
	assert.deepEqual(run([cube("boite", 1)], { id: "S15", kind: "scene", subject: "Lea", focus: "boite" }), []);
});
await check("an accented focus names the phone before the table it lies on (S34: phone beside a nightstand cube)", () => {
	const objects = [cube("table_chevet", 0, { scaleX: 0.55, scaleY: 0.55, scaleZ: 0.5 }), cube("telephone", 0.1, { scaleX: 0.075, scaleY: 0.15, scaleZ: 0.014 })];
	for (const focus of ["téléphone posé sur la table de chevet", "TÉLÉPHONE posé sur la table de chevet"]) assert.match(run(objects, { id: "S34", kind: "insert", focus })[0], /« telephone »/);
	assert.match(run(objects, { id: "S34", kind: "insert", focus: "la table de chevet et le téléphone" })[0], /« table_chevet »/);
});
await check("the MCP check and the live check both call the measure", () => {
	for (const file of ["../mcp/video-studio-check.mjs", "../bin/agent/video-check-tool.mjs"]) {
		assert.match(readFileSync(new URL(file, import.meta.url), "utf8"), /primitiveFocusIssues\(/, file);
	}
});

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("video-studio p96 ok");
