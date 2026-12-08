// What the motion writer is shown of a scene: a small flat object a hand picks up (a phone, a letter) is offered as a
// prop, a rug or a floor still is not, and the prop can be reached and held without changing a walk over it; a contact
// sheet of a closed room shows its characters, drawing the walls and the ceiling that hide them as their edges alone.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { studioScene } from "../../src/lowvis/studio/scene.js";
import { figureOf } from "../../src/lowvis/studio/figure.js";
import { createCompileTool } from "../../src/lowvis/pi/compile-tool.mjs";
import { drawSheet } from "../../src/lowvis/pi/render.mjs";
import { INDEX as J, JOINT_COUNT } from "../../src/lowvis/rig17.js";

const TMP = mkdtempSync(join(tmpdir(), "lowvis-small-props-"));
const OPTS = { turn: true, tops: true, body: true, kinds: true }; // the Studio's motion tool's and the file way's (video_shot_scene)
const cube = (id, name, [x, y, z], [w, h, d], extra = {}) => ({ id, name, renderer: "cube", x, y, z, rot: 0, rotX: 0, rotZ: 0, footprint: { width: 1, depth: 1 }, height: 1, scaleX: w, scaleY: h, scaleZ: d, ...extra });
const person = (id, x, z, extra = {}) => ({ id, model: "x-bot-tpose", x, z, rot: 0, scale: 1, ...extra });
let runs = 0;
async function compile(scene, spec, look) {
	const dir = join(TMP, `run-${++runs}`), clipFile = join(dir, "clip.json");
	const tool = createCompileTool({ name: `small-${runs}`, outDir: dir, clipFile, variant: "studio", figure: figureOf() });
	const res = await tool.call({ scene, spec, ...(look ? { look } : {}) });
	assert.equal(res.status, "ok", res.error ?? res.text);
	return { res, clip: JSON.parse(readFileSync(clipFile, "utf8")) };
}
const at = (c, f, j) => [0, 1, 2].map(k => c.pos[(f * JOINT_COUNT + j) * 3 + k]);
const propAt = (p, f) => { const k = Math.min(f, p.pos.length / 3 - 1); return [0, 1, 2].map(i => p.pos[k * 3 + i]); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

try {
	// --- 1. the scene the writer reads: the flat solids of the two episodes measured (ep-767's phone and dance rug, nr8's
	// floor), a letter, and a tray just past the size a hand picks up ---
	const objects = [
		cube("table", "Table basse", [0, 0, 0], [0.9, 0.4, 0.5]),
		cube("cube-12", "Téléphone", [0.1, 0.4, -0.1], [0.085, 0.012, 0.17]),
		cube("letter", "Lettre", [-0.2, 0.4, 0.1], [0.21, 0.002, 0.297]),
		cube("tray", "Plateau", [3, 0, 3], [0.6, 0.02, 0.4]),
		cube("rug", "Tapis de danse studio", [0, 0, 2], [4.2, 0.02, 3.8]),
		cube("thick-rug", "Tapis salon", [0, 0, -1], [3.0, 0.05, 2.2]),
		cube("floor", "Sol", [0, 0, 0], [7.3, 0.01, 13.4]),
		cube("thick-floor", "Sol bois", [0, 0, 0], [8.0, 0.06, 8.0]),
	];
	const { scene, ids } = studioScene({ characters: [person("papa", 0, -1.2)], objects }, OPTS);
	assert.deepEqual(scene.props.map(p => p.id), ["Table_basse", "T_l_phone", "Lettre"], "the phone and the letter are props; the tray, thin/thick rugs (5 cm) and floors (6 cm) are left out");
	assert.deepEqual(scene.props[1], { id: "T_l_phone", size: [0.085, 0.012, 0.17], at: [0.1, 0.406, -0.1], hollow: true }, "the phone is its own box on the table, hollow: no tread for a foot");
	assert.equal(ids.props.T_l_phone.id, "cube-12", "it is tied to its Studio object");
	assert.deepEqual(studioScene({ characters: [person("papa", 0, -1.2)], objects }, { turn: true }).scene.props.map(p => p.id), ["Table_basse"], "without kinds none of them, as before");
	console.log("PASS scene: a phone and a letter are props; a 0.6 m tray, a rug and a floor are left out");

	// --- 2. the phone is a hand's target and a hold's prop: the hand reaches it on a counter and it rides the hand ---
	const counter = cube("counter", "Comptoir", [0, 0, 0], [1.2, 0.9, 0.5]), phone = cube("cube-12", "Phone", [-0.12, 0.9, -0.2], [0.085, 0.012, 0.17]);
	const held = studioScene({ characters: [person("papa", 0, -1.5)], objects: [counter, phone] }, OPTS).scene;
	const { res: holdRes, clip: holdClip } = await compile({ frames: 64, ...held }, { papa: [[0, "idle", { over: 0 }], [4, "walk", { to: [0, -0.6], heading: 0 }], [22, "pose", { R: { on: "Phone" }, over: 10 }], [34, "hold", { prop: "Phone", hand: "R" }], [44, "pose", { R: [-0.05, 0.4, 0.3], over: 10 }]] });
	const papa = holdClip.characters[0], p = holdClip.props.find(prop => prop.id === "Phone");
	assert.ok(p.pos.length > 3, "the held phone moves");
	assert.doesNotMatch(holdRes.text, /short of its place/, "the hand reached the phone before it held it");
	const grip = [33, 40, 63].map(f => dist(propAt(p, f), at(papa, f, J.RightHand)));
	assert.ok(grip[0] < 0.1, `the hand is at the phone when it takes hold: ${grip[0].toFixed(3)} m`);
	assert.ok(Math.abs(grip[1] - grip[2]) < 0.005 && propAt(p, 63)[1] > 1.2, `the phone rides the hand up to the chest: ${grip.map(v => v.toFixed(3))}, y ${propAt(p, 63)[1].toFixed(2)}`);
	assert.ok(papa.holds.slice(35).every(Boolean), "the hand holds it to the end");
	console.log(`PASS hold: the hand reaches the phone (${(grip[0] * 1000).toFixed(0)} mm) and it rides the hand`);

	// --- 3. no floor obstacle: a walk over a letter on the floor is the walk with no letter, within the letter's height ---
	const walk = { papa: [[0, "idle", { over: 0 }], [4, "walk", { to: [0, -0.6], heading: 0 }]] };
	const bare = await compile({ frames: 48, ...studioScene({ characters: [person("papa", 0, -1.5)], objects: [] }, OPTS).scene }, walk);
	const over = studioScene({ characters: [person("papa", 0, -1.5)], objects: [cube("letter", "Lettre", [0, 0, -1.05], [0.3, 0.005, 0.4])] }, OPTS).scene;
	assert.deepEqual(over.props.map(prop => prop.id), ["Lettre"]);
	const onIt = await compile({ frames: 48, ...over }, walk);
	const a = bare.clip.characters[0].pos, b = onIt.clip.characters[0].pos;
	const most = Math.max(...Array.from(a, (v, i) => Math.abs(v - b[i])));
	assert.ok(most <= 0.005 + 1e-4, `the walk over the letter moves a joint ${(most * 1000).toFixed(1)} mm from the bare walk (letter 5 mm)`);
	assert.deepEqual(at(onIt.clip.characters[0], 47, J.Hips).map(v => v.toFixed(3)), at(bare.clip.characters[0], 47, J.Hips).map(v => v.toFixed(3)), "it ends where the bare walk ends");
	assert.doesNotMatch(onIt.res.text, /inside Lettre/, "no body is told inside the letter");
	console.log(`PASS walk: over a letter the walk is the bare walk within ${(most * 1000).toFixed(1)} mm`);

	// --- 4. the sheet of a closed room: two characters far apart set the camera outside the walls ---
	const room = [
		cube("north", "Mur nord", [0, 0, -2.5], [5, 2.6, 0.1]), cube("south", "Mur sud", [0, 0, 2.5], [5, 2.6, 0.1]),
		cube("west", "Mur ouest", [-2.5, 0, 0], [0.1, 2.6, 5]), cube("east", "Mur est", [2.5, 0, 0], [0.1, 2.6, 5]),
		cube("ceiling", "Plafond", [0, 2.6, 0], [5, 0.1, 5]), cube("sofa", "Canapé", [-0.6, 0, -1.6], [1.8, 0.45, 0.8]),
		// before papa on the camera's side, a low table that hides his feet only; before lea a tall panel the spec moves
		cube("table", "Table", [-0.35, 0, -0.6], [1, 0.5, 0.4]), cube("panel", "Panneau", [2, 0, 2.15], [1.2, 1.9, 0.05]),
	];
	const cast = [person("papa", -0.5, -1.0, { tint: "#d01010" }), person("lea", 1.8, 1.8, { tint: "#1010d0" })];
	const closed = studioScene({ characters: cast, objects: room }, OPTS).scene;
	const { res: roomRes, clip: roomClip } = await compile({ frames: 24, ...closed }, { papa: [[0, "idle", { over: 0 }]], lea: [[0, "idle", { over: 0 }]], Panneau: [[0, "move", { to: [2, 0.95, 2.1], over: 23 }]] });
	const red = sheet => { let n = 0; for (let i = 0; i < sheet.rgba.length; i += 4) if (sheet.rgba[i] > 110 && sheet.rgba[i + 1] < 60 && sheet.rgba[i + 2] < 60) n++; return n / (sheet.width * sheet.height); };
	const close = drawSheet(roomClip, { frames: [0, 12], view: "three", focus: ["papa", "lea"] });
	assert.deepEqual(close.cut, ["Mur_sud"], "the wall between the camera and the characters is cut; not the walls behind them, the ceiling over a camera below it, the sofa, the table that hides papa's feet only, nor the moving panel that hides lea");
	const share = red(close), hidden = red(drawSheet(roomClip, { frames: [0, 12], view: "three", focus: ["papa", "lea"], props: "outline" }));
	assert.ok(share > 0.004 && share > 0.6 * hidden, `papa shows in the close sheet: ${(share * 100).toFixed(2)} % of its pixels (${(hidden * 100).toFixed(2)} % with every prop as edges)`);
	const whole = drawSheet(roomClip, { frames: [0], view: "three" });
	assert.ok(whole.cut.includes("Plafond") && whole.cut.includes("Mur_sud") && !whole.cut.includes("Mur_nord"), `the overview cuts the ceiling and the near wall: ${whole.cut}`);
	assert.ok(red(whole) > 0, "papa shows in the overview");
	assert.match(roomRes.text, /drawn as edges alone, as they hide a character from this camera: [^\n]*Mur_sud/, "the caption names what is drawn as edges");
	// the same room open (no walls, no ceiling): nothing is cut
	const open = studioScene({ characters: cast, objects: room.slice(5, 7) }, OPTS).scene, { clip: openClip } = await compile({ frames: 24, ...open }, { papa: [[0, "idle", { over: 0 }]], lea: [[0, "idle", { over: 0 }]] });
	assert.deepEqual(drawSheet(openClip, { frames: [0, 12], view: "three", focus: ["papa", "lea"] }).cut, [], "an open decor has nothing cut");
	console.log(`PASS sheet: in a closed room papa covers ${(share * 100).toFixed(2)} % of the close sheet, cut: ${close.cut}; overview cut: ${whole.cut}`);
} finally {
	rmSync(TMP, { recursive: true, force: true });
}
