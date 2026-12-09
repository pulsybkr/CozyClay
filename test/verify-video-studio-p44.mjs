#!/usr/bin/env node
// Lot 2 (Décors A) — Fixed room-bounds.mjs threshold (oversized interiors trigger, tight/wide-shot interiors pass,
// cameras outside walls still caught, open-air exteriors exempt) and exposure via MCP video_check_shots & dress-set.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { roomBox, roomIssues } from "../bin/video-studio/room-bounds.mjs";
import { createEpisode, episodePaths, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { stillOutput, stillTarget } from "../bin/video-studio/stills.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";

const wall = (id, x, z, sx, sz, sy = 3) => ({ id, renderer: "cube", x, y: 0, z, scaleX: sx, scaleY: sy, scaleZ: sz, color: "#d8c4a8", material: "concrete" });
const cam = (id, x, z, yaw = 0, pitch = -0.05, fovDeg = 55) => ({
	id,
	cameraKeys: [{ frame: 0, framing: { pos: { x, y: 1.4, z }, yaw, pitch, fovDeg } }],
});

function boxWalls(w, d) {
	const hw = w / 2, hd = d / 2;
	return [
		wall("w1", 0, -hd, w, 0.2),
		wall("w2", 0, hd, w, 0.2),
		wall("w3", -hw, 0, 0.2, d),
		wall("w4", hw, 0, 0.2, d),
		{ id: "prop1", renderer: "mesh", x: 0, y: 0, z: 0 },
	];
}

// 1. Oversized interior (ep77-like 6 × 12.6 m hallway with cast + cams in ~4 × 5 m): triggers!
const oversizedHall = {
	objects: boxWalls(5.8, 12.6),
	stage: { characters: [{ x: -1, z: -1 }, { x: 1, z: 0.5 }] },
};
const hallRows = [cam("S1", -1.5, 2.5, 0, -0.05, 75), cam("S2", 1.8, -2.2, Math.PI, -0.05, 65), cam("S3", 0.5, 1.5, 0.2, -0.05, 50)];
const hallIssues = roomIssues(oversizedHall, hallRows);
assert.equal(hallIssues.length, 1, `oversized 73 m² hallway triggers: ${hallIssues.join(" | ")}`);
assert.match(hallIssues[0], /décor fait 6 × 13 m/, "reports measured dimensions");
assert.match(hallIssues[0], /resserre d'abord les murs/, "advises tightening walls first");

// 2. Oversized interior where cameras only see a small corner (< 45% floor, > 3.5 m behind camera): triggers!
const unseenCorner = {
	objects: boxWalls(9, 9),
	stage: { characters: [{ x: -3.5, z: -3.5 }, { x: -2.0, z: -2.5 }] },
};
const cornerRows = [
	cam("S1", -1.5, -1.5, 0.6, -0.05, 42),
	cam("S2", -1.0, -2.5, 1.1, -0.05, 42),
];
const cornerIssues = roomIssues(unseenCorner, cornerRows);
assert.equal(cornerIssues.length, 1, `unseen corner of 81 m² room triggers: ${cornerIssues.join(" | ")}`);
assert.match(cornerIssues[0], /sol vu/, "reports seen floor share");

// 3. Tightened hallway (4.9 × 8.3 m) and well-used 7 × 7 m classroom with wide shots PASS cleanly!
const tightHall = {
	objects: boxWalls(4.9, 8.3),
	stage: { characters: [{ x: -1.1, z: -1.8 }, { x: 1.1, z: 0.8 }] },
};
const tightRows = [
	cam("S1", -1.6, 3.0, 0, -0.05, 80),
	cam("S2", 1.8, -2.8, Math.PI, -0.05, 78),
	cam("S3", 0.2, 1.5, 0.1, -0.05, 50),
];
assert.deepEqual(roomIssues(tightHall, tightRows), [], "tightened 41 m² hallway with wide shots passes");

const wideClassroom = {
	objects: boxWalls(7, 7),
	stage: { characters: [{ x: -2.2, z: -2.0 }, { x: 2.0, z: -1.5 }, { x: 0, z: 1.5 }] },
};
const wideClassRows = [
	cam("S1", 0, 2.6, 0, -0.05, 78),
	cam("S2", -2.5, 2.2, -0.5, -0.05, 65),
	cam("S3", 2.4, 2.0, 0.5, -0.05, 65),
];
assert.deepEqual(roomIssues(wideClassroom, wideClassRows), [], "7 × 7 m classroom with wide shots passes");

// 4. Camera outside walls is still caught.
const camOut = roomIssues(tightHall, [cam("S1", 0, 6.2, 0), cam("S2", 0, 1.5, 0)]);
assert.equal(camOut.length, 1);
assert.match(camOut[0], /^S1 : la caméra \(x 0.0, z 6.2\) est hors du décor/);

// 5. Open-air exterior is exempt (even with huge ground & spread).
const exterior = {
	objects: [
		{ id: "g", renderer: "plane", x: 0, y: 0, z: 0, scaleX: 100, scaleY: 1, scaleZ: 100 },
		...Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, renderer: "asset", x: -30 + i * 8, y: 0, z: -25 })),
	],
	stage: { lighting: { preset: "day", hdr: "builtin:overcast-field", hdrBackground: true }, characters: [{ x: 0, z: 0 }, { x: 2, z: 1 }] },
};
assert.deepEqual(roomIssues(exterior, [cam("S1", 0, 4, 0), cam("S2", 3, 5, 0)], { open: true }), [], "explicit open-air exterior exempt");
assert.deepEqual(roomIssues(exterior, [cam("S1", 0, 4, 0), cam("S2", 3, 5, 0)]), [], "inferred open-air exterior exempt");

// 6. Sculpted room shell (parts-based) is measured accurately by roomBox.
const sculptRoom = {
	objects: [
		{
			id: "shell", renderer: "sculpt", x: 0, y: 0, z: 0, scaleX: 1, scaleY: 1, scaleZ: 1,
			recipe: {
				parts: [
					{ shape: "box", size: [4, 2.8, 0.2], position: [0, 1.4, -1.8] },
					{ shape: "box", size: [4, 2.8, 0.2], position: [0, 1.4, 1.8] },
					{ shape: "box", size: [0.2, 2.8, 3.6], position: [-2, 1.4, 0] },
					{ shape: "box", size: [0.2, 2.8, 3.6], position: [2, 1.4, 0] },
				],
			},
		},
		{ id: "bed", renderer: "asset", x: -1, y: 0, z: 0 },
	],
};
const sbox = roomBox(sculptRoom);
assert.ok(sbox && Math.abs((sbox.x[1] - sbox.x[0]) - 4.2) < 0.05 && Math.abs((sbox.z[1] - sbox.z[0]) - 3.8) < 0.05, `sculpt roomBox: ${JSON.stringify(sbox)}`);

// 7. MCP exposure: video_dress_set & video_check_shots surface roomIssues on oversized interior & camera-outside-walls (Phase 2 wiring).
const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-p44-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json");
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
process.env.COZYCLAY_JUDGE = "off";
try {
	const slug = "p44-bounds";
	createEpisode({ rootDir: tmpRoot, slug, title: "Couloir", lang: "fr", aspect: "9:16", script: ["Lina marche dans le couloir.", "Théo l'attend près des casiers.", "Ils sortent dans la cour."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = {
		couloir: { name: "Couloir", environment: "Un couloir intérieur du lycée", cast: ["Lina", "Théo"] },
		cour: { name: "Cour", environment: "Une cour extérieure", cast: ["Lina"] },
	};
	episode.shots = [
		{ id: "S1", set: "couloir", size: "WS", view: "front", subject: "Lina", action: "marche" },
		{ id: "S2", set: "couloir", size: "MS", view: "front34L", subject: "Théo", action: "attend" },
		{ id: "S3", set: "cour", size: "WS", view: "front", subject: "Lina", action: "regarde le ciel" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "Théo", shot: "S2" }, { at: "Ils", shot: "S3" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	const { timeline } = planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });

	const dressed = await dressEpisodeSet({
		slug, set: "couloir", rootDir: tmpRoot, refitCameras: false,
		lighting: { preset: "interior", exposure: 1.25, ambient: 0.5 },
		characters: [{ id: "char-1", subject: "Lina", x: -0.8, z: 0, tint: "#286471" }, { id: "char-2", subject: "Théo", x: 0.8, z: -0.5, tint: "#a75542" }],
		primitives: [
			{ kind: "cube", name: "w1", x: 0, y: 0, z: -7, scaleX: 10, scaleY: 3, scaleZ: 0.2, color: "#d8c4a8", material: "concrete" },
			{ kind: "cube", name: "w2", x: 0, y: 0, z: 7, scaleX: 10, scaleY: 3, scaleZ: 0.2, color: "#d8c4a8", material: "concrete" },
			{ kind: "cube", name: "w3", x: -5, y: 0, z: 0, scaleX: 0.2, scaleY: 3, scaleZ: 14, color: "#d8c4a8", material: "concrete" },
			{ kind: "cube", name: "w4", x: 5, y: 0, z: 0, scaleX: 0.2, scaleY: 3, scaleZ: 14, color: "#d8c4a8", material: "concrete" },
			...Array.from({ length: 14 }, (_, i) => ({ kind: "cube", name: `casier-${i}`, x: -4 + (i % 7), y: 0, z: -2 + Math.floor(i / 7) * 2, scaleX: 0.6, scaleY: 1.8, scaleZ: 0.5, color: "#7a92a8", material: "metal" })),
		],
		lights: [{ kind: "spot-light", name: "key", x: 0, y: 2.6, z: 0, intensity: 4, range: 0, shadow: true }],
	});
	assert.ok(dressed.quality.issues.some((i) => i.includes("décor peu dense") && i.includes("resserre d'abord, meuble ensuite")), `dressEpisodeSet reports density issue: ${dressed.quality.issues.join(" | ")}`);
	assert.ok(dressed.quality.issues.some((i) => i.includes("le décor fait")), `dressEpisodeSet reports oversized room issue: ${dressed.quality.issues.join(" | ")}`);

	// Push S2 camera outside wall and run MCP video_check_shots
	const paths = episodePaths(slug, { rootDir: tmpRoot });
	const proj = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	const sc = proj.scenes.scenes.find((s) => s.id === "set-couloir");
	sc.shotDocument.shots.find((r) => r.id === "S2").cameraKeys = [{ frame: 0, framing: { pos: { x: 0, y: 1.4, z: 9.5 }, yaw: 0, pitch: 0, fovDeg: 50 } }];
	writeFileSync(paths.projectFile, JSON.stringify(proj));

	const output = stillOutput(timeline.aspect, 0.5);
	const png = execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", `color=c=0x909090:s=${output.width}x${output.height}`, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"]);
	mkdirSync(paths.stillsDir, { recursive: true });
	const manifest = { shots: {} };
	for (const id of ["S1", "S2"]) {
		const row = sc.shotDocument.shots.find((r) => r.id === id), shot = timeline.shots.find((s) => s.id === id);
		const { frame, hash } = stillTarget({ scene: sc, shotRow: row, shot, output });
		writeFileSync(join(paths.stillsDir, `${id}.png`), png);
		manifest.shots[id] = { hash, frame, width: output.width, height: output.height, provider: "cozyclay-headless" };
	}
	writeFileSync(join(paths.stillsDir, "manifest.json"), JSON.stringify(manifest));

	const checkTool = createToolHandlers({}).find((t) => t.name === "video_check_shots");
	const res = await checkTool.handler({ slug, set: "couloir", rootDir: tmpRoot });
	assert.notEqual(res.isError, true, res.content?.[0]?.text);
	const checked = JSON.parse(res.content[0].text);
	assert.ok(checked.issues.some((i) => i.includes("S2 : la caméra") && i.includes("hors du décor")), `MCP video_check_shots catches camera outside walls: ${checked.issues.join(" | ")}`);
	assert.ok(checked.issues.some((i) => i.includes("le décor fait")), `MCP video_check_shots catches oversized interior: ${checked.issues.join(" | ")}`);
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}

console.log("PASS verify-video-studio-p44 (room-bounds fixed threshold, exterior exempt, MCP exposure)");
