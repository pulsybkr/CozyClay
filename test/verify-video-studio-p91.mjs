#!/usr/bin/env node
// Video Studio p91 (lot C5, "after" versions of objects) — video_dress_set breaks (an object into 2 to 4 pieces of its look, a flat
// one torn in two) and afters (tipped, open, full, empty), then shots[].changes swaps the after in: video_plan accepts becomes = the
// name produced and the vis track hides the after before `at`.
// Mutations: M1 shatter ignores the seed (Math.random); M2 pieces take a cube's default colour instead of the object's; M3 the
// group is not the parent of its pieces; M4 tipped lifts the copy by 0 (it sinks into the support); M5 open swings the wrong way
// (hinge on the free side); M6 an unknown id throws instead of warning; M7 afters absent from the dress answer.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readProjectDocument } from "../src/project.js";
import { descendantsOf } from "../src/scene-objects.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { objectPresenceVis } from "../bin/video-studio/presence.mjs";
import { BREAKS_HELP } from "../bin/video-studio/set-breaks.mjs";
import { AFTERS_HELP } from "../bin/video-studio/set-afters.mjs";
import { dominantGlbColour } from "../bin/video-studio/glb-colour.mjs";
import { videoMotionTools } from "../mcp/video-studio-motion.mjs";

let failures = 0;
async function check(name, fn) {
	try { await fn(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.log(`FAIL ${name} - ${error.stack?.split("\n").slice(0, 3).join(" | ") ?? error.message}`); }
}

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p91-"));
try {
	createEpisode({ slug: "p91", title: "Apres", aspect: "9:16", script: ["Le vase est sur la table.", "Il tombe et se brise.", "La porte s'ouvre."], rootDir: tmpRoot });
	await generateEpisodeVoice({ slug: "p91", mock: true, rootDir: tmpRoot });
	const { episode, paths } = readEpisode("p91", { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon", environment: "Intérieur — salon" } };
	episode.shots = [
		{ id: "S1", set: "salon", kind: "insert", size: "CU", view: "front", move: "static", focus: "vase" },
		{ id: "S2", set: "salon", kind: "insert", size: "CU", view: "front", move: "static", focus: "vase", changes: [{ object: "vase", becomes: "vase casse", at: "S2+10" }] },
		{ id: "S3", set: "salon", kind: "broll", size: "MS", view: "front", move: "static", focus: "porte" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "+48", shot: "S2" }, { at: "+48", shot: "S3" }];
	writeEpisode("p91", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p91", rootDir: tmpRoot });
	syncEpisodeScene({ slug: "p91", rootDir: tmpRoot });
	const sceneOf = () => readProjectDocument(readFileSync(paths.projectFile, "utf8")).project.scenesDocument.scenes.find((s) => s.id === "set-salon");
	const dress = (extra) => dressEpisodeSet({ slug: "p91", set: "salon", rootDir: tmpRoot, refitCameras: false, ...extra });
	const prim = (id, kind, x, y, z, sx, sy, sz, color, extra = {}) => ({ id, name: id, kind, x, y, z, scaleX: sx, scaleY: sy, scaleZ: sz, color, ...extra });
	await dress({ primitives: [
		prim("sol", "cube", 0, -0.04, 0, 8, 0.04, 8, "#c9a57a"),
		prim("table", "cube", 1, 0, 0, 0.8, 0.72, 0.6, "#8a5a3c", { material: "wood" }),
		prim("vase", "cylinder", 1, 0.72, 0, 0.16, 0.3, 0.16, "#d9534f", { material: "ceramic" }),
		prim("porte", "cube", -1.5, 0, -2, 0.9, 2, 0.05, "#7a4b2a", { material: "wood" }),
		prim("verre", "cylinder", 0.9, 0.72, 0.1, 0.07, 0.12, 0.07, "#cfe8f5"),
		prim("feuille", "cube", 0.2, 0.01, 1, 0.3, 0.003, 0.21, "#f5f5f0"),
	] });

	await check("breaks: a vase becomes a named group of 2 to 4 pieces of its look, fallen around it, in the project file", async () => {
		const res = await dress({ breaks: [{ id: "vase", into: 4, seed: 5 }] });
		assert.equal(res.afters.length, 1);
		const [after] = res.afters;
		assert.deepEqual([after.from, after.name, after.state, after.pieces], ["vase", "vase casse", "broken", 4]);
		assert.match(res.next, /shots\[\]\.changes.*"vase" -> "vase casse"/);
		const objects = sceneOf().objects, group = objects.find((o) => o.id === after.id), parts = descendantsOf(objects, group.id);
		assert.equal(group.renderer, "empty");
		assert.equal(parts.length, 4, "M3: every piece is a child of the group");
		for (const part of parts) {
			assert.equal(part.color, "#d9534f", `M2: ${part.name} keeps the vase's colour`);
			assert.equal(part.material, "ceramic");
			assert.ok(Math.hypot(part.x - 1, part.z) < 0.5, `${part.name} lies near where the vase stood`);
			assert.ok(part.y >= 0.72 - 1e-6 && part.y < 0.9, `${part.name} rests on the table (y ${part.y})`);
		}
		assert.ok(parts.some((p) => p.renderer === "cylinder" && p.scaleY < 0.15), "a low stub of the vase stays");
		assert.equal(objects.find((o) => o.id === "vase").hidden, false, "the original is left to changes (no hidden flag: the vis track drives it)");
		const floor = await dress({ breaks: [{ id: "vase", into: 2, name: "vase au sol", floor: true }] });
		assert.ok(descendantsOf(sceneOf().objects, floor.afters[0].id).every((p) => p.y < 0.2), "floor: true lands them on the floor");
		assert.equal(floor.afters[0].pieces, 2);
	});

	await check("breaks are deterministic from the seed (and from the id without one), replaced when laid again, never doubled", async () => {
		const shape = (res) => descendantsOf(sceneOf().objects, res.afters[0].id).map(({ x, y, z, rot, rotX, rotZ, scaleX, scaleY, scaleZ }) => [x, y, z, rot, rotX, rotZ, scaleX, scaleY, scaleZ]);
		const a = shape(await dress({ breaks: [{ id: "vase", seed: 9 }] })), b = shape(await dress({ breaks: [{ id: "vase", seed: 9 }] })), c = shape(await dress({ breaks: [{ id: "vase", seed: 10 }] }));
		assert.deepEqual(a, b, "M1: the same seed, the same pieces");
		assert.notDeepEqual(a, c, "another seed, other pieces");
		assert.equal(sceneOf().objects.filter((o) => o.name === "vase casse" && o.renderer === "empty").length, 1);
		const lone = await dress({ breaks: [{ id: "vase", into: 9 }, { id: "vase", into: 1, name: "vase 2" }] });
		assert.deepEqual(lone.afters.map((x) => x.pieces), [4, 2], "into is held to 2..4");
	});

	await check("an unknown object, or a state that does not exist, is a warning, not an error", async () => {
		const res = await dress({ breaks: [{ id: "zorglub" }], afters: [{ id: "vase", state: "melted" }, { id: "nope", state: "tipped" }] });
		assert.equal(res.afters, undefined, "M7: nothing is said to be added");
		assert.ok(res.warnings.some((w) => /breaks "zorglub": no object of the set is named "zorglub"/.test(w)), "M6");
		assert.ok(res.warnings.some((w) => /unknown state "melted"/.test(w)));
		assert.ok(res.warnings.some((w) => /afters "nope"/.test(w)));
	});

	await check("tear: a flat sheet becomes two halves pulled apart, of its colour", async () => {
		const res = await dress({ breaks: [{ id: "feuille", tear: true, seed: 2, name: "feuille dechiree" }] });
		assert.equal(res.afters[0].state, "torn");
		const halves = descendantsOf(sceneOf().objects, res.afters[0].id);
		assert.equal(halves.length, 2);
		const sheet = sceneOf().objects.find((o) => o.id === "feuille");
		assert.ok(halves.every((h) => h.color === "#f5f5f0" && h.scaleY === sheet.scaleY), "same colour, same thickness");
		assert.ok(halves[0].scaleX + halves[1].scaleX < sheet.scaleX + 1e-6 || halves[0].scaleZ + halves[1].scaleZ < sheet.scaleZ + 1e-6, "together no bigger than the sheet");
		assert.ok(Math.hypot(halves[0].x - halves[1].x, halves[0].z - halves[1].z) > 0.12, "pulled apart");
	});

	await check("afters tipped: the glass lies on its side over its base edge, on the table, group included", async () => {
		const res = await dress({ afters: [{ id: "verre", state: "tipped", dir: 0 }] });
		const [after] = res.afters, copy = sceneOf().objects.find((o) => o.id === after.id), glass = sceneOf().objects.find((o) => o.id === "verre");
		assert.deepEqual([after.from, after.name, after.state], ["verre", "verre renverse", "tipped"]);
		assert.equal(Math.abs(copy.rotZ), 90, "on its side");
		assert.ok(Math.abs(copy.y - (0.72 + 0.035)) < 1e-3, `M4: lifted by its radius so it rests on the table (y ${copy.y})`);
		assert.ok(Math.abs(copy.x - (0.9 + 0.035)) < 1e-3, `its base turned about the edge toward +x (x ${copy.x})`);
		assert.deepEqual(after.hint.tip.pivot.map((v) => Math.round(v * 1000) / 1000), [0.935, 0.72, 0.1]);
		assert.equal(glass.rotZ, 0, "the glass itself is untouched");
		const turned = (await dress({ afters: [{ id: "verre", state: "tipped", dir: 90, name: "verre vers z" }] })).afters[0];
		assert.ok(Math.abs(sceneOf().objects.find((o) => o.id === turned.id).rotX) > 80, "dir 90: it falls toward +z, about the other axis");
	});

	await check("afters open: a door swings 90 degrees on its hinge (left or right, front or back); the pivot is given for a tip", async () => {
		const left = (await dress({ afters: [{ id: "porte", state: "open", hinge: "left" }] })).afters[0];
		const door = sceneOf().objects.find((o) => o.id === left.id);
		assert.equal(left.part, "door");
		assert.ok(Math.abs(Math.abs(door.rot) - 90) < 1e-6, `rot ${door.rot}`);
		assert.deepEqual(left.hint.tip.pivot, [-1.95, 0, -2], "hinge on the left edge, seen from the front");
		assert.ok(Math.abs(door.x - -1.95) < 1e-6 && Math.abs(door.z - (-2 + 0.45)) < 1e-6, `the free edge came toward the front: (${door.x}, ${door.z})`);
		const back = (await dress({ afters: [{ id: "porte", state: "open", hinge: "right", swing: "back", name: "porte vers l'arriere" }] })).afters[0];
		const other = sceneOf().objects.find((o) => o.id === back.id);
		assert.ok(Math.abs(other.x - -1.05) < 1e-6 && Math.abs(other.z - (-2 - 0.45)) < 1e-6, `M5: hinge right, opens away from the viewer: (${other.x}, ${other.z})`);
		const drawer = (await dress({ primitives: [prim("tiroir", "cube", 0, 0.5, -1, 0.4, 0.1, 0.5, "#aaa")], afters: [{ id: "tiroir", state: "open" }] })).afters[0];
		assert.equal(drawer.part, "drawer");
		assert.ok(Math.abs(sceneOf().objects.find((o) => o.id === drawer.id).z - (-1 + 0.3)) < 1e-6);
	});

	await check("afters full and empty: a disc of liquid is a child of the copy; empty drops the liquid of a group", async () => {
		const full = (await dress({ afters: [{ id: "verre", state: "full", liquid: "#aa3322" }] })).afters[0];
		const objects = sceneOf().objects, disc = descendantsOf(objects, full.id);
		assert.equal(disc.length, 1);
		assert.equal(disc[0].color, "#aa3322");
		assert.ok(disc[0].y > 0.72 && disc[0].y < 0.72 + 0.12, "inside the glass");
		const empty = (await dress({ afters: [{ id: full.id, state: "empty" }] })).afters[0];
		assert.equal(descendantsOf(sceneOf().objects, empty.id).length, 0, "the copy of the full glass without its liquid");
	});

	await check("the plan takes becomes = the name produced; the vis track shows the after only from `at`, the group hides its pieces", async () => {
		const made = (await dress({ breaks: [{ id: "vase" }] })).afters[0];
		const { episode: ep } = readEpisode("p91", { rootDir: tmpRoot });
		assert.equal(ep.shots[1].changes[0].becomes, made.name);
		planEpisode({ slug: "p91", rootDir: tmpRoot });
		const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8")), scene = sceneOf();
		const change = timeline.shots.find((s) => s.id === "S2").changes[0];
		assert.deepEqual([change.object, change.becomes, change.offset], ["vase", made.id, 10]);
		const vis = objectPresenceVis(timeline, scene, 3 * 48 + 24), start = scene.shotDocument.shots.find((s) => s.id === "S2").startFrame;
		assert.equal(vis.get(made.id)[start + 9], 0, "hidden before at");
		assert.equal(vis.get(made.id)[start + 10], 1, "shown from at");
		assert.equal(vis.get("vase")[start + 10], 0, "the vase is gone from at");
	});

	await check("an imported model's colour is read from its GLB, a textured one has none", () => {
		const glb = (json) => { const body = new TextEncoder().encode(JSON.stringify(json)); const pad = (4 - (body.length % 4)) % 4, buf = new ArrayBuffer(20 + body.length + pad), v = new DataView(buf); v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, 20 + body.length + pad, true); v.setUint32(12, body.length + pad, true); v.setUint32(16, 0x4e4f534a, true); new Uint8Array(buf, 20).fill(0x20).set(body); return buf; };
		const base = { meshes: [{ primitives: [{ material: 0, attributes: { POSITION: 0 } }, { material: 1, attributes: { POSITION: 1 } }] }], accessors: [{ count: 100 }, { count: 30 }] };
		assert.equal(dominantGlbColour(glb({ ...base, materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } }, { pbrMetallicRoughness: { baseColorFactor: [0, 0, 1, 1] } }] })), "#ff0000");
		assert.equal(dominantGlbColour(glb({ ...base, materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }, { pbrMetallicRoughness: { baseColorFactor: [0, 0, 1, 1] } }] })), "#0000ff");
		assert.equal(dominantGlbColour(new ArrayBuffer(8)), null);
	});

	await check("the MCP tool takes breaks and afters and says so", () => {
		let registered = null;
		videoMotionTools({ tool: (name, spec) => { if (name === "video_dress_set") registered = spec; return { name }; }, text: (t) => t });
		assert.ok(registered.inputSchema.breaks && registered.inputSchema.afters);
		assert.ok(registered.description.includes(BREAKS_HELP) && registered.description.includes(AFTERS_HELP));
		assert.match(BREAKS_HELP, /shots\[\]\.changes \[\{ object: from, becomes: name, at \}\]/);
		assert.match(AFTERS_HELP, /tipped\|open\|full\|empty/);
	});
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}

if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); }
console.log("\nall p91 checks passed");
