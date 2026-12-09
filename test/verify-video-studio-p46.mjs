#!/usr/bin/env node
// Object visibility (`vis`) carry-over across stitched shots (motion-objects.mjs sceneObjectTracks):
// an object hidden at the end of a shot stays hidden (`vis === 0`) in subsequent shots of the same set that do not name
// it, including uncompiled inserts, until a later shot names or shows it again (`vis === 1`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import xBot from "../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { createSkeleton } from "../src/motion3/compiler/skeleton.js";
import { buildClip } from "../src/lowvis/engine-simple/engine.js";
import { lookBody } from "../src/lowvis/studio/figure.js";
import { sceneObjectTracks, shotTakes } from "../bin/video-studio/motion-objects.mjs";

const xsk = createSkeleton(xBot), SKEL = { model: xBot.model, names: xsk.names };
const ids = { characters: { a: "char-A" }, props: { fx_dust: { id: "obj-dust", x: 0, y: 0.2, z: 0.5, rot: 0 } } };
const props = [{ id: "fx_dust", at: [0, 0.2, 0.5], size: [0.2, 0.2, 0.2], moves: true }];

async function shot(spec, frames) {
	const { clip } = buildClip(spec, { frames, characters: [{ id: "a", at: [0, 0], heading: 0 }], props });
	return (await shotTakes(clip, ids, lookBody(), spec)).tracks;
}

// Shot 0 (0..11): before first mention -> stays visible (default 1, back = false).
// Shot 1 (12..35): hides at 0, shows at 4, hides at 20 -> ends hidden (vis === 0).
// Shot 2 (36..59): does NOT mention fx_dust -> must carry vis === 0.
// Insert (60..71): uncompiled (no tracks) -> must carry vis === 0.
// Shot 3 (72..95): shows fx_dust at 0 -> vis === 1.
// Shot 4 (96..119): does NOT mention fx_dust -> must carry vis === 1.
const s0 = await shot({ a: [[0, "idle"]] }, 12);
const s1 = await shot({ a: [[0, "idle"]], fx_dust: [[0, "hide"], [4, "show"], [20, "hide"]] }, 24);
const s2 = await shot({ a: [[0, "walk", { to: [0, 1.0] }]] }, 24);
const s3 = await shot({ a: [[0, "idle"]], fx_dust: [[0, "show"]] }, 24);
const s4 = await shot({ a: [[0, "idle"]] }, 24);

assert.ok(s1["char-A"]?.objects?.["obj-dust"]?.vis, "shot 1 writes vis channel for fx_dust");
assert.ok(!s2["char-A"]?.objects?.["obj-dust"], "shot 2 does not mention fx_dust");
assert.ok(s3["char-A"]?.objects?.["obj-dust"]?.vis, "shot 3 writes vis channel to show fx_dust");
assert.ok(!s4["char-A"]?.objects?.["obj-dust"], "shot 4 does not mention fx_dust");

const total = 120;
const scene = { objects: [{ id: "obj-dust", x: 0, y: 0.2, z: 0.5 }], stage: { characters: [{ id: "char-A" }] } };
const records = [
	{ shotRow: { startFrame: 0, endFrame: 11 }, data: { tracks: s0 } },
	{ shotRow: { startFrame: 12, endFrame: 35 }, data: { tracks: s1 } },
	{ shotRow: { startFrame: 36, endFrame: 59 }, data: { tracks: s2 } },
	{ shotRow: { startFrame: 60, endFrame: 71 }, data: { tracks: {} } },
	{ shotRow: { startFrame: 72, endFrame: 95 }, data: { tracks: s3 } },
	{ shotRow: { startFrame: 96, endFrame: 119 }, data: { tracks: s4 } },
];

const dust = sceneObjectTracks(scene, records, total, SKEL).get("char-A")["obj-dust"];
assert.ok(dust?.vis instanceof Uint8Array, "stitched object track carries vis");

for (let f = 0; f <= 11; f++) assert.equal(dust.vis[f], 1, `shot 0 frame ${f}: before first mention stays visible`);
for (let f = 12; f <= 15; f++) assert.equal(dust.vis[f], 0, `shot 1 frame ${f}: hidden at start`);
for (let f = 16; f <= 31; f++) assert.equal(dust.vis[f], 1, `shot 1 frame ${f}: shown during window`);
for (let f = 32; f <= 35; f++) assert.equal(dust.vis[f], 0, `shot 1 frame ${f}: hidden at end`);
for (let f = 36; f <= 59; f++) assert.equal(dust.vis[f], 0, `shot 2 frame ${f}: hide carries over to unmentioned shot`);
for (let f = 60; f <= 71; f++) assert.equal(dust.vis[f], 0, `insert frame ${f}: hide carries over to uncompiled insert`);
for (let f = 72; f <= 95; f++) assert.equal(dust.vis[f], 1, `shot 3 frame ${f}: explicit show turns vis back to 1`);
for (let f = 96; f <= 119; f++) assert.equal(dust.vis[f], 1, `shot 4 frame ${f}: show carries over to following shot`);

// Also verify MCP motion manual documents visibility carry-over.
const lowvisSrc = readFileSync(new URL("../mcp/lowvis-motion.mjs", import.meta.url), "utf8");
assert.match(lowvisSrc, /hide\s*\/\s*show.*carries over/i, "mcp/lowvis-motion.mjs documents hide/show carry-over");

console.log("PASS verify-video-studio-p46");
