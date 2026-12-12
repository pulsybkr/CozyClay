#!/usr/bin/env node
// Video Studio p89 (lot C6, decals) — flat marks laid on still surfaces: a mark record (puddle, stain, trace, scratch, splash)
// whose shape is drawn from its seed alone, that lies on a floor or a wall by its surface normal, that spreads between two frames
// of the scene, and that video_dress_set lays (and the project file keeps).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Euler, Vector3 } from "three";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { MARKS_HELP } from "../bin/video-studio/set-marks.mjs";
import { readProjectDocument } from "../src/project.js";
import { createSceneObject, normalizeSceneObject, objectPatchFields, updateSceneObject } from "../src/scene-objects.js";
import { MARK_SHAPES, markGrowthAt, markPose, normalizeMark } from "../src/mark/mark-record.js";
import { markOutline } from "../src/mark/mark-outline.js";
import { markGeometry, placeMarkGrowth } from "../src/mark/mark-geometry.js";
import { videoMotionTools } from "../mcp/video-studio-motion.mjs";

let failures = 0;
async function check(name, fn) {
	try { await fn(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.log(`FAIL ${name} - ${error.stack?.split("\n").slice(0, 3).join(" | ") ?? error.message}`); }
}

const mark = (over = {}) => normalizeMark({ shape: "puddle", seed: 7, size: 1, ...over });
const area = (polygon) => Math.abs(polygon.reduce((sum, [x, z], i) => { const [x2, z2] = polygon[(i + 1) % polygon.length]; return sum + (x * z2 - x2 * z); }, 0) / 2);
const segmentsCross = ([a, b], [c, d]) => {
	const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
	return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
};
const selfIntersects = (polygon) => {
	const edges = polygon.map((p, i) => [p, polygon[(i + 1) % polygon.length]]);
	return edges.some((e, i) => edges.some((f, j) => j > i + 1 && !(i === 0 && j === edges.length - 1) && segmentsCross(e, f)));
};

await check("a mark is a catalogue kind: created flat, repaired on read, patched by its own field", () => {
	const made = createSceneObject("mark", [], { x: 1, z: 2 });
	assert.equal(made.renderer, "mark");
	assert.equal(made.mark.shape, "stain");
	assert.ok(made.height <= 0.005 && made.supportY === 0, "flat, and never a step under a foot");
	const back = normalizeSceneObject(JSON.parse(JSON.stringify({ ...made, mark: { shape: "scratch", seed: "12", size: 99, grow: { from: -4, over: 10.4 } } })));
	assert.equal(back.mark.shape, "scratch");
	assert.equal(back.mark.size, 8, "size clamped");
	assert.deepEqual(back.mark.grow, { from: 0, over: 10 });
	assert.deepEqual(back.footprint, { width: 8, depth: 8 });
	assert.ok(objectPatchFields(made).includes("mark"));
	const [patched] = updateSceneObject([made], made.id, { mark: { shape: "puddle", size: 2 } });
	assert.equal(patched.mark.shape, "puddle");
	assert.equal(patched.footprint.width, 2);
	assert.equal(normalizeSceneObject({ ...made, mark: { shape: "blood-moon" } }).mark.shape, "stain", "unknown shape falls back");
});

await check("the same seed draws the same outline, another seed another, for every shape", () => {
	for (const shape of MARK_SHAPES) {
		const a = markOutline(mark({ shape, seed: 3 })), b = markOutline(mark({ shape, seed: 3 })), c = markOutline(mark({ shape, seed: 4 }));
		assert.deepEqual(a, b, `${shape} is deterministic`);
		assert.notDeepEqual(a, c, `${shape} changes with its seed`);
		assert.ok(a.length >= 1 && a.every((p) => p.length >= 8), `${shape} has polygons`);
		assert.ok(a.flat().every(([x, z]) => Number.isFinite(x) && Number.isFinite(z)));
		assert.ok(a.every((p) => !selfIntersects(p) && area(p) > 0), `${shape} polygons are simple (they triangulate)`);
	}
});

await check("size and shapes read as what they are: a scratch is thin and long, a trace a wide smear, a splash many small drops", () => {
	const dims = (shape) => { const pts = markOutline(mark({ shape, seed: 5, size: 1 })).flat(); const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]); return { w: Math.max(...xs) - Math.min(...xs), d: Math.max(...zs) - Math.min(...zs) }; };
	const scratch = dims("scratch"), trace = dims("trace"), puddle = dims("puddle");
	assert.ok(scratch.w > 0.9 && scratch.d < 0.25, `scratch ${JSON.stringify(scratch)}`);
	assert.ok(trace.d > scratch.d && trace.w > 0.9);
	assert.ok(puddle.w > 0.7 && puddle.d > 0.5);
	assert.ok(markOutline(mark({ shape: "splash" })).length >= 9);
	const big = markOutline(mark({ shape: "puddle", size: 2 })).flat(), small = markOutline(mark({ shape: "puddle", size: 1 })).flat();
	assert.ok(Math.max(...big.map((p) => p[0])) > 1.9 * Math.max(...small.map((p) => p[0])));
	const flat = markOutline(mark({ shape: "puddle", seed: 5, aspect: 0.3 })).flat();
	assert.ok(Math.max(...flat.map((p) => Math.abs(p[1]))) < 0.4 * Math.max(...flat.map((p) => Math.abs(p[0]))), "aspect squeezes the mark");
	const turned = markOutline(mark({ shape: "scratch", seed: 5, turn: 90 })).flat();
	assert.ok(Math.max(...turned.map((p) => p[1])) - Math.min(...turned.map((p) => p[1])) > 0.9, "turn spins the mark in its plane");
});

await check("the geometry is flat, faces the surface normal (+y locally) and has triangles", () => {
	const geometry = markGeometry(mark({ shape: "splash", seed: 2 }));
	const pos = geometry.attributes.position, normal = geometry.attributes.normal;
	assert.ok(pos.count >= 30);
	for (let i = 0; i < pos.count; i += 1) { assert.ok(Math.abs(pos.getY(i)) < 1e-9, "all on the plane y = 0"); assert.ok(normal.getY(i) > 0.99, "face up"); }
	assert.ok(markGeometry(mark({ shape: "scratch" })).attributes.position.count > 0);
});

await check("markPose lays the mark's up axis on the surface normal (floor, walls, slope)", () => {
	const turn = (n) => { const p = markPose(n); const e = new Euler((p.rotX * Math.PI) / 180, 0, (p.rotZ * Math.PI) / 180, "XYZ"); return new Vector3(0, 1, 0).applyEuler(e); };
	for (const n of [[0, 1, 0], [0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0.3, 0.8, 0.5], [0, -1, 0], [-0.7, 0.2, -0.4]]) {
		const want = new Vector3(...n).normalize(), got = turn(n);
		assert.ok(got.distanceTo(want) < 1e-3, `${n} -> ${got.toArray().map((v) => v.toFixed(3))}`);
	}
	assert.deepEqual(markPose([0, 1, 0]), { rotX: 0, rotZ: 0 });
});

await check("growth is a function of the frame number: nothing before from, eased up to full at from + over, and always full with no grow", () => {
	const m = mark({ grow: { from: 100, over: 40 } });
	assert.equal(markGrowthAt(m, 0), 0);
	assert.equal(markGrowthAt(m, 99), 0);
	assert.equal(markGrowthAt(m, 100), 0);
	assert.equal(markGrowthAt(m, 120), 0.5);
	assert.ok(markGrowthAt(m, 110) > 0 && markGrowthAt(m, 110) < 0.25 && markGrowthAt(m, 130) > 0.75 && markGrowthAt(m, 130) < 1);
	assert.equal(markGrowthAt(m, 140), 1);
	assert.equal(markGrowthAt(m, 9999), 1);
	assert.equal(markGrowthAt(mark({ grow: { from: 10, over: 0 } }), 10), 1, "over 0 pops in");
	assert.equal(markGrowthAt(mark(), 0), 1);
	assert.equal(markGrowthAt(m, 120), markGrowthAt(m, 120), "same frame, same answer, whatever came before");
	// the renderer writes it onto the inner group, at any frame in any order (a seek, not a clock)
	const inner = { userData: { markGrow: true }, visible: true, scale: { v: 1, setScalar(v) { this.v = v; } } };
	const group = { children: [inner] };
	const object = { mark: m };
	for (const [frame, visible, scale] of [[130, true, markGrowthAt(m, 130)], [50, false, 1e-4], [140, true, 1], [120, true, 0.5]]) {
		placeMarkGrowth(group, object, frame);
		assert.equal(inner.visible, visible, `visible at ${frame}`);
		assert.ok(Math.abs(inner.scale.v - scale) < 1e-9, `scale at ${frame}`);
	}
});

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p89-"));
try {
	createEpisode({ slug: "p89", title: "Décalques", aspect: "9:16", script: ["Le café se répand.", "La portière est rayée."], rootDir: tmpRoot });
	await generateEpisodeVoice({ slug: "p89", mock: true, rootDir: tmpRoot });
	const { episode } = readEpisode("p89", { rootDir: tmpRoot });
	episode.sets = { garage: { name: "Garage", environment: "Intérieur — garage" } };
	episode.shots = [{ id: "S1", set: "garage", kind: "broll", size: "MS", view: "front", focus: "voiture" }];
	episode.edit = [{ at: "start", shot: "S1" }];
	writeEpisode("p89", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p89", rootDir: tmpRoot });
	syncEpisodeScene({ slug: "p89", rootDir: tmpRoot });
	const cube = (id, x, y, z, sx, sy, sz) => ({ id, name: id, kind: "cube", x, y, z, scaleX: sx, scaleY: sy, scaleZ: sz, color: "#8a7fb0" });
	const sceneOf = () => readProjectDocument(readFileSync(join(tmpRoot, "episodes", "p89", "project.cclayproject"), "utf8")).project.scenesDocument.scenes.find((s) => s.id === "set-garage");

	await check("video_dress_set lays marks (floor by default, a door by its normal), keeps them in the project file, says what it added", async () => {
		const res = await dressEpisodeSet({
			slug: "p89", set: "garage", rootDir: tmpRoot, refitCameras: false,
			primitives: [cube("sol", 0, -0.04, 0, 8, 0.04, 8), cube("voiture", 0, 0, -1, 1.8, 1.4, 4)],
			marks: [
				{ id: "flaque", shape: "puddle", x: 1, z: 1, size: 0.8, color: "#3d5a80", seed: 11, grow: { from: 48, over: 72 } },
				{ id: "rayure", shape: "scratch", x: 0.9, y: 0.8, z: -1, normal: [1, 0, 0], size: 0.6, turn: 15, seed: 3 },
				{ id: "bizarre", shape: "hologram", x: 2, z: 2 },
			],
		});
		assert.deepEqual(res.addedMarks.map((m) => m.id), ["flaque", "rayure", "bizarre"]);
		assert.deepEqual(res.addedMarks[0].grow, { from: 48, over: 72 });
		assert.ok(res.warnings.some((w) => /unknown shape "hologram"/.test(w)));
		const objects = sceneOf().objects;
		const puddle = objects.find((o) => o.id === "flaque"), scratch = objects.find((o) => o.id === "rayure");
		assert.equal(puddle.renderer, "mark");
		assert.equal(puddle.color, "#3d5a80");
		assert.ok(Math.abs(puddle.y) < 0.2, `floor height ${puddle.y}`);
		assert.deepEqual(puddle.mark.grow, { from: 48, over: 72 });
		assert.equal(scratch.y, 0.8);
		assert.ok(Math.abs(scratch.rotZ + 90) < 1e-3 && scratch.rotX === 0, `a door facing +x: rotZ ${scratch.rotZ}`);
		assert.equal(objects.find((o) => o.id === "bizarre").mark.shape, "stain");
		assert.equal(objects.filter((o) => o.renderer === "mark").length, 3);
		// laid again with the same id: replaced, never doubled
		await dressEpisodeSet({ slug: "p89", set: "garage", rootDir: tmpRoot, refitCameras: false, marks: [{ id: "flaque", shape: "puddle", x: 1, z: 1, size: 1.4 }] });
		const again = sceneOf().objects.filter((o) => o.id === "flaque");
		assert.equal(again.length, 1);
		assert.equal(again[0].mark.size, 1.4);
		assert.equal(again[0].mark.grow, null);
	});

	await check("the MCP tool takes marks and says so in its description", () => {
		let registered = null;
		videoMotionTools({ tool: (name, spec, handler) => { if (name === "video_dress_set") registered = { spec, handler }; return { name }; }, text: (t) => t });
		assert.ok(registered.spec.inputSchema.marks, "marks input");
		assert.ok(registered.spec.description.includes(MARKS_HELP));
		assert.match(MARKS_HELP, /puddle.*scratch.*splash/);
		assert.match(MARKS_HELP, /grow: \{ from, over \}/);
	});
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}

if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); }
console.log("\nall p89 checks passed");
