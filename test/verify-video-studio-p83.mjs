#!/usr/bin/env node
// p83 (lot « correctifs » de la vague 1, docs/notes/lot-correctifs-2026-12-11.md):
// 1. a floor named "sol_bureau" or "floor_desk" is a floor slab (its floor word comes first), a "bureau" stays furniture,
//    in the Studio's rule (src/floor-slab.js) and the video studio's (floor-height.mjs), which is the same function;
// 2. the master keeps the timeline's length and every shot on its timeline frame: a synthetic three-shot timeline with
//    two transitions masters to as many frames as the timeline, each shot's colour from its first untouched frame; the
//    segments are MPEG-TS (ffmpeg 7 dropped a frame per cut when they were MP4: dd8f2, 21 frames);
// 3. the sculpt descriptions (MCP sculpt_object, Studio object.sculpt) list every material of src/material-presets.js.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { floorSlabMinY, isDeckFloorSlab, isNonFloorName } from "../src/floor-slab.js";
import { floorInfo, isFloorSlab, recalibrateFloorSlabs } from "../bin/video-studio/floor-height.mjs";
import { concatListText, segmentFile } from "../bin/video-studio/master-fx.mjs";
import { masterEpisode } from "../bin/video-studio/master.mjs";
import { createEpisode, readEpisode } from "../bin/video-studio/episode.mjs";
import { MATERIAL_PRESETS } from "../src/material-presets.js";
import { declarations } from "../src/commands/objects.js";

// 1. Floor names: the first telling word wins.
const slab = (name, extra = {}) => ({ id: name, name, renderer: "cube", x: 0, y: 0, z: 0, rot: 0, scaleX: 5, scaleY: 0.04, scaleZ: 4, ...extra });
for (const name of ["sol_bureau", "floor_desk", "Sol bureau", "grand_sol_bureau", "ground-table", "sol", "dalle"]) {
	assert.equal(isNonFloorName(name), false, `${name} is a floor`);
	assert.equal(isDeckFloorSlab(slab(name)), true, `${name}: the Studio lets it recess`);
	assert.equal(floorSlabMinY(slab(name)), -0.04, `${name}: down to its own thickness`);
	assert.equal(isFloorSlab(slab(name)), true, `${name}: the video studio recalibrates it`);
}
for (const name of ["bureau", "desk", "tapis_sol", "desk_floor", "table basse", "étagère", "plafond_bureau"]) {
	assert.equal(isNonFloorName(name), true, `${name} is not a floor`);
	assert.equal(isDeckFloorSlab(slab(name)), false, `${name}: the Studio lifts it to y = 0`);
	assert.equal(floorSlabMinY(slab(name)), 0);
	assert.equal(isFloorSlab(slab(name)), false, `${name}: never recalibrated as a floor`);
}
// dd8f2's office floor: 4 cm thick, its top at 4 cm, a 1 cm rug on it. Its top is lowered to 4 mm, as the motion engine
// places the feet; floorInfo no longer says 0 for a floor the Studio drew 4 cm up.
const office = { objects: [slab("sol_bureau", { y: 0 }), { id: "bureau", name: "bureau", renderer: "cube", x: 1, y: 0, z: 0, rot: 0, scaleX: 1.6, scaleY: 0.04, scaleZ: 1.6 }] };
assert.deepEqual(floorInfo(office).slabs.map((s) => [s.id, s.topY]), [["sol_bureau", 0.04]], "the office floor is seen as a floor, at 4 cm");
assert.deepEqual(recalibrateFloorSlabs(office).map((r) => [r.id, r.newTopY, r.newY]), [["sol_bureau", 0.004, -0.036]]);
assert.deepEqual([office.objects[1].y, floorInfo(office).topY], [0, 0.004], "the desk is not moved; the floor's top is 4 mm");

// 2. The master: three shots of plain colour, a flash (in only) and a whip (out and in).
const fps = 24, frames = [24, 30, 18];
const COLORS = { S1: [255, 0, 0], S2: [0, 200, 0], S3: [0, 0, 255] };
const rootDir = mkdtempSync(join(tmpdir(), "cozyclay-p83-"));
try {
	assert.match(segmentFile("/tmp/x", { id: "seg01" }), /seg01\.ts$/, "segments are MPEG-TS, never MP4 (edit lists)");
	assert.equal(concatListText(["/a/it's.ts", "/b.ts"]), "file '/a/it'\\''s.ts'\nfile '/b.ts'\n");
	const slug = "p83-master";
	createEpisode({ rootDir, slug, title: "Raccords", lang: "fr", aspect: "16:9", script: ["Un.", "Deux.", "Trois."] });
	const { paths } = readEpisode(slug, { rootDir });
	let start = 0;
	const segments = frames.map((n, i) => {
		const seg = { id: `seg0${i + 1}`, shot: `S${i + 1}`, startFrame: start, endFrame: start + n, durationFrames: n, startSec: start / fps, fromSec: 0, durationSec: Number((n / fps).toFixed(3)), kind: null };
		start += n;
		return seg;
	});
	const total = start;
	const transitions = [
		{ id: "tr01", kind: "flash", from: "seg01", to: "seg02", frame: 24, framesOut: 0, framesIn: 4, dir: "left" },
		{ id: "tr02", kind: "whip", from: "seg02", to: "seg03", frame: 54, framesOut: 3, framesIn: 3, dir: "left" },
	];
	writeFileSync(paths.timelineFile, JSON.stringify({ title: "Raccords", aspect: "16:9", fps, durationSec: Number((total / fps).toFixed(3)), segments, transitions, fx: [], grades: [], overlays: [], finish: false }));
	for (const seg of segments) {
		const [r, g, b] = COLORS[seg.shot], hex = [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
		// a clip a little longer than its segment, with B-frames (the MP4s the Studio renders)
		execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=0x${hex}:s=320x180:r=${fps}:d=${(seg.durationFrames + 2) / fps}`, "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", join(paths.clipsDir, `${seg.shot}.mp4`)]);
	}
	const report = masterEpisode({ slug, rootDir, subtitles: false });
	assert.equal(report.ok, true);
	const count = Number(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_packets", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", paths.finalMp4]).toString().trim());
	assert.equal(count, total, `the master has the timeline's ${total} frames (not one less per cut)`);
	assert.ok(Math.abs(report.durationSec - total / fps) < 0.5 / fps, `the master lasts the timeline's ${total / fps} s (${report.durationSec})`);
	// every frame's mean colour, in order
	const raw = execFileSync("ffmpeg", ["-v", "error", "-i", paths.finalMp4, "-vf", "scale=1:1:flags=area,format=rgb24", "-f", "rawvideo", "-"], { maxBuffer: 1 << 20 });
	const pixel = (f) => [raw[f * 3], raw[f * 3 + 1], raw[f * 3 + 2]];
	const owner = (f) => {
		const [r, g, b] = pixel(f), max = Math.max(r, g, b);
		if (max < 40 || Math.min(r, g, b) > 120) return null; // black or white: a transition edge
		return max === r ? "S1" : max === g ? "S2" : "S3";
	};
	for (const seg of segments) {
		const t = transitions.find((x) => x.to === seg.id), out = transitions.find((x) => x.from === seg.id);
		const first = seg.startFrame + (t?.framesIn ?? 0), last = seg.endFrame - 1 - (out?.framesOut ?? 0);
		for (let f = first; f <= last; f += 1) assert.equal(owner(f), seg.shot, `frame ${f} (${pixel(f)}) is ${seg.shot}'s, which runs ${seg.startFrame}-${seg.endFrame - 1}`);
	}
	// the flash has no out side: the last frame before the cut is still S1, the first after it is the flash of S2
	assert.equal(owner(23), "S1", "S2 does not start early");
	assert.notEqual(owner(24), "S1", "S2 starts on frame 24");
} finally {
	rmSync(rootDir, { recursive: true, force: true });
}

// 3. Every material of the presets, the 10 of a room included, in both sculpt descriptions.
const { createToolHandlers } = await import("../mcp/tool-handlers.mjs");
const mcpSculpt = createToolHandlers({}).find((entry) => entry.name === "sculpt_object").description;
const studioSculpt = declarations.find((entry) => entry.id === "object.sculpt").description;
assert.equal(MATERIAL_PRESETS.length, 24);
for (const [surface, text] of [["sculpt_object", mcpSculpt], ["object.sculpt", studioSculpt]]) {
	const listed = text.match(/material ([a-z|-]+) \(real texture/)?.[1]?.split("|");
	assert.deepEqual(listed, [...MATERIAL_PRESETS], `${surface} lists every material preset`);
	for (const room of ["parquet", "chevron", "tile", "checker", "carpet", "wallpaper", "wallpaper-motif", "plaster", "polished-concrete", "paneling"]) assert.ok(listed.includes(room), `${surface}: ${room}`);
}
assert.ok(readFileSync(new URL("../mcp/tool-handlers.mjs", import.meta.url), "utf8").includes("MATERIAL_PRESETS.join"), "read from the presets, not copied");

console.log("verify-video-studio-p83: ok (floor names, master frame-exact cuts, sculpt materials)");
