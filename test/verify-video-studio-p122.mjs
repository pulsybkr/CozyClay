#!/usr/bin/env node
// Video Studio p122 (empty exteriors, kh-match 18/12) — each wide shot of an open-air set is measured from its own camera:
// a horizon open on more than 60 % of the frame's width is a fix naming the shot and the side (horizon-check.mjs); the same
// set with video_dress_set { backdrop } passes; a haze alone no longer closes a day horizon (open-air.mjs); backdrop pieces
// are never props and never a bare-block insert (set-quality.mjs, primitive-focus.mjs); a new backdrop call replaces the belt.
// Mutations (both fail): M1 RISE = -0.05 (a hedge below the eye line closes the horizon); M2 fog closes the day horizon again in open-air.mjs.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readProjectDocument } from "../src/project.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { horizonIssues, MAX_OPEN } from "../bin/video-studio/horizon-check.mjs";
import { addBackdrop, BACKDROP_HELP } from "../bin/video-studio/set-backdrop.mjs";
import { assessSet } from "../bin/video-studio/set-quality.mjs";
import { primitiveFocusIssues } from "../bin/video-studio/primitive-focus.mjs";
import { videoMotionTools } from "../mcp/video-studio-motion.mjs";

let failures = 0;
async function check(name, fn) {
	try { await fn(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.log(`FAIL ${name} - ${error.stack?.split("\n").slice(0, 3).join(" | ") ?? error.message}`); }
}

// A parking like kh-match: a clubhouse and a hedge on the -z side only, a haze, a day sky. yaw 0 looks toward -z.
const cam = (id, x, z, yaw, pitch = 0) => ({ id, cameraKeys: [{ frame: 0, framing: { pos: { x, y: 1.6, z }, yaw, pitch, fovDeg: 50 } }] });
const parking = () => ({
	id: "set-parking", name: "parking",
	stage: { lighting: { preset: "day", sky: "#bcd2e8", fog: 0.25 }, characters: [{ id: "hugo", subject: "Hugo", x: 0, z: 0, tint: "#eee" }, { id: "pere", subject: "Père", x: 1, z: 0, tint: "#c33" }] },
	shotDocument: { shots: [cam("S1", 0, 8, 0), cam("S2", 0, -8, Math.PI), cam("S3", -2, 0, -Math.PI / 2), cam("S4", 0, 8, 0, -1.2)] },
	objects: [
		{ id: "sol", renderer: "cube", x: 0, y: -0.04, z: 0, scaleX: 140, scaleY: 0.04, scaleZ: 140, color: "#6b6f75", material: "concrete" },
		{ id: "clubhouse", renderer: "cube", x: 0, y: 0, z: -15, scaleX: 14, scaleY: 4, scaleZ: 8, color: "#c98f6b", material: "brick" },
		{ id: "haie", renderer: "cube", x: 0, y: 0, z: 12, scaleX: 30, scaleY: 1.2, scaleZ: 1, color: "#4f7f3a", material: "foliage" },
		{ id: "boite", renderer: "cube", x: 1, y: 0, z: 1, scaleX: 0.4, scaleY: 0.3, scaleZ: 0.3, color: "#888888" },
	],
});
const items = (scene) => scene.shotDocument.shots.map((row) => ({ row, shot: { id: row.id, size: row.id === "S3" ? "CU" : "WS" } }));

await check("an open horizon is a fix shot by shot, naming the side; the shot that looks at the clubhouse passes, a closer shot is a note", async () => {
	const res = horizonIssues(parking(), items(parking()));
	assert.ok(res.measures.S1.open <= MAX_OPEN, `S1 faces the clubhouse: ${res.measures.S1.open}`);
	const s2 = res.fix.find((line) => line.startsWith("S2 "));
	assert.ok(s2, `S2 looks at +z where only a hedge below the eye line stands: ${res.fix.join(" | ")}`);
	assert.ok(s2.includes("vers +z") && s2.includes("backdrop") && s2.includes("la brume seule ne ferme pas"), s2);
	assert.ok(res.measures.S2.empty > 0.5, `most of S2 is bare sky and bare ground: ${res.measures.S2.empty}`);
	assert.ok(!res.fix.some((line) => line.startsWith("S3 ")) && res.notes.some((line) => line.startsWith("S3 ") && line.includes("vers +x")), `S3 (CU, toward +x) is a note: ${res.notes.join(" | ")}`);
	assert.equal(res.measures.S4, undefined, "a camera looking down at the ground has no horizon to measure");
	assert.deepEqual(horizonIssues({ ...parking(), stage: { ...parking().stage, lighting: { preset: "night" } } }, items(parking())).fix, [], "a night look is not measured");
});

await check("a haze alone no longer closes a day horizon at the set check", async () => {
	const bare = parking();
	bare.objects = bare.objects.filter((o) => o.id !== "clubhouse");
	bare.objects[0] = { ...bare.objects[0], scaleX: 70, scaleZ: 45 };
	assert.ok(assessSet(bare, [], { open: true }).issues.some((issue) => issue.includes("horizon reste ouvert") && issue.includes("backdrop")), "fog 0.25 by day, nothing tall and far");
});

await check("the same set with a backdrop passes every wide shot; its pieces are not props nor bare-block inserts", async () => {
	const scene = parking(), before = assessSet(scene, [], { open: true });
	const { added, notes } = addBackdrop(scene, { kind: "buildings" });
	assert.ok(added.length >= 16 && added.every((a) => a.id.startsWith("backdrop-buildings-")), `${added.length} pieces`);
	assert.deepEqual(notes, [], "the 140 m ground runs under the belt");
	const res = horizonIssues(scene, items(scene));
	assert.deepEqual(res.fix, [], `every wide shot closed: ${res.fix.join(" | ")}`);
	assert.ok(Object.values(res.measures).every((m) => m.open <= MAX_OPEN));
	assert.equal(assessSet(scene, [], { open: true }).issues.find((i) => i.startsWith("seulement")), before.issues.find((i) => i.startsWith("seulement")), "the object count ignores the belt");
	const piece = added.find((a) => !a.id.includes("-band"));
	const timeline = { shots: [{ id: "I1", set: "parking", kind: "insert", size: "CU", focus: piece.id }], sets: { parking: { name: "parking" } } };
	assert.deepEqual(primitiveFocusIssues(timeline, [scene], { set: "parking" }).fix, [], "a backdrop cube is scenery, not a bare-block insert");
	// replaced, one kind per side, or removed
	const again = addBackdrop(scene, [{ kind: "trees", sides: ["+z"] }, { kind: "stands", sides: ["-x"] }]);
	assert.ok(again.added.every((a) => (a.kind === "trees" && a.side === "+z") || (a.kind === "stands" && a.side === "-x")));
	assert.ok(!scene.objects.some((o) => o.id.startsWith("backdrop-buildings")), "the old belt is gone");
	addBackdrop(scene, false);
	assert.ok(!scene.objects.some((o) => o.id.startsWith("backdrop-")));
	const small = parking();
	small.objects[0] = { ...small.objects[0], scaleX: 30, scaleZ: 30 };
	assert.ok(addBackdrop(small, { kind: "hills" }).notes.some((n) => n.includes("hors du sol")), "a belt past the ground's edge is said");
});

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p122-"));
try {
	await check("video_dress_set takes backdrop, answers it, and the MCP schema and description carry it", async () => {
		createEpisode({ slug: "p122", title: "Parking", aspect: "9:16", script: ["Il attend sur le parking.", "Son père reste dans la voiture."], rootDir: tmpRoot });
		await generateEpisodeVoice({ slug: "p122", mock: true, rootDir: tmpRoot });
		const { episode, paths } = readEpisode("p122", { rootDir: tmpRoot });
		episode.sets = { parking: { name: "Parking", environment: "Un parking de stade en extérieur, le jour" } };
		episode.shots = [{ id: "S1", set: "parking", kind: "broll", size: "WS", view: "front", move: "static", focus: "parking" }];
		episode.edit = [{ at: "start", shot: "S1" }];
		writeEpisode("p122", episode, { rootDir: tmpRoot });
		planEpisode({ slug: "p122", rootDir: tmpRoot });
		syncEpisodeScene({ slug: "p122", rootDir: tmpRoot });
		const res = await dressEpisodeSet({ slug: "p122", set: "parking", rootDir: tmpRoot, refitCameras: false, lighting: "day", backdrop: { kind: "trees", sides: ["+x", "-x"], distance: 25 } });
		assert.ok(res.backdrop.pieces > 0 && res.backdrop.sides.includes("trees +x"), JSON.stringify(res.backdrop));
		const scene = readProjectDocument(readFileSync(paths.projectFile, "utf8")).project.scenesDocument.scenes.find((s) => s.id === "set-parking");
		assert.equal(scene.objects.filter((o) => o.id.startsWith("backdrop-")).length, res.backdrop.pieces, "written to the project");
		const tools = videoMotionTools({ tool: (name, def, fn) => ({ name, def, fn }), text: (t) => t });
		const dress = tools.find((t) => t.name === "video_dress_set");
		assert.ok(dress.def.inputSchema.backdrop && dress.def.description.includes(BACKDROP_HELP));
	});
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}

if (failures) { console.log(`FAIL verify-video-studio-p122 (${failures})`); process.exit(1); }
console.log("PASS verify-video-studio-p122 (per-camera horizon, backdrop belt, haze alone, backdrop not a prop)");
