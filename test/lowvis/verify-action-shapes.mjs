#!/usr/bin/env node
// Malformed hand targets and prop fields are refused with a message naming the actor, frame, action, the bad field and the
// form to write (action-shapes.js), not a TypeError from the solve; the valid forms still compile.
import "./block-figure.mjs";
import assert from "node:assert/strict";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";

const scene = () => structuredClone({ frames: 40, characters: [{ id: "Emilie", at: [0, 0], heading: 0 }, { id: "char_2", at: [1, 0], heading: 0 }], props: [
	{ id: "porte_service", size: [0.9, 2, 0.1], at: [0, 1, 1.2] }, { id: "nightstand", size: [0.4, 0.5, 0.4], at: [1.5, 0.25, 0.8] }, { id: "phone", size: [0.07, 0.01, 0.15], at: [1.5, 0.52, 0.8] }] });
const run = spec => buildClip({ demo: "shapes", ...spec }, scene());
const fails = (spec, ...parts) => {
	let err;
	try { run(spec); } catch (e) { err = e; }
	assert.ok(err, "refused");
	assert.ok(!(err instanceof TypeError), `no TypeError: ${err.message}`);
	for (const p of parts) assert.ok(err.message.includes(p), `"${p}" in: ${err.message}`);
};

fails({ Emilie: [[6, "pose", { L: [0.22, 0.24, 0.24], R: { to: "porte_service" }, hand: { R: "open" }, lean: 6, look: [1.2, 1.5, 1.6], over: 6 }]] }, "Emilie pose at frame 6", "R has none of", `"to" is not a key`, `{prop: "porte_service"}`);
fails({ Emilie: [[6, "pose", { R: "porte_service", over: 6 }]] }, "Emilie pose at frame 6", "R names the prop porte_service", `write {prop: "porte_service"}`);
fails({ Emilie: [[0, "pose", { R: { prop: "porte" } }]] }, `no such prop`, "props in the scene: porte_service");
fails({ char_2: [[0, "hold", { hand: "R", over: 0, prop: "phone" }], [10, "place", { on: "nightstand", over: 16, prop: "phone" }]] }, "char_2 place at frame 10", "place wants at: [x, y, z]", `"on" is not a place key`, "nightstand stands at [1.5,0.25,0.8]", "top at y 0.5");
fails({ char_2: [[0, "hold", { hand: "R", object: "telephone" }]] }, "char_2 hold at frame 0", "hold wants prop", `"object" is not a key, write prop: "telephone"`, "props in the scene");
fails({ char_2: [[0, "hold", { hand: "R", prop: "telephone" }]] }, `no prop "telephone" in the scene`);
console.log("ok malformed actions are told with the form to write");

for (const spec of [
	{ Emilie: [[6, "pose", { L: [0.22, 0.24, 0.24], R: { prop: "porte_service" }, over: 6 }]] },
	{ Emilie: [[0, "pose", { R: "rest", L: { on: "porte_service", at: [0, 0, 0.05] }, hands: undefined, over: 6 }]] },
	{ Emilie: [[0, "pose", { hands: [0.2, 1, 0.3], over: 6 }]] },
	{ char_2: [[0, "hold", { hand: "R", over: 0, prop: "phone" }], [10, "place", { at: [1.5, 0.55, 0.8], over: 16, prop: "phone" }]] },
]) assert.ok(run(spec).clip, "valid form compiles");
console.log("ok valid forms still compile");

// A look that names nothing used to turn the head's angles to NaN ("non-finite value", ep pi-savant S2): it now resolves the
// one id it names but for case, accents and spaces, and otherwise is told with the ids it may have meant.
const finite = clip => clip.characters.every(c => c.pos.every(Number.isFinite) && c.quat.every(Number.isFinite));
for (const look of ["Porte service", "porte-service", "nightstand", "char_2", "fwd"]) assert.ok(finite(run({ Emilie: [[0, "pose", { look, over: 6 }]] }).clip), `look ${look} stays finite`);
fails({ Emilie: [[4, "pose", { look: "telephone portable", over: 6 }]] }, "Emilie pose at frame 4", `look "telephone portable" names no character, prop or line`, "characters: Emilie, char_2");
console.log("ok a look's name is resolved or told, never NaN");
