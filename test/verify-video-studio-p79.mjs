#!/usr/bin/env node
// p79: stiff arms (lot V5, docs/notes/lot-V5-bras-2026-12-11.md).
//  1. An arm with no action hangs by the body (shoulder->wrist close to the trunk's down, the elbow a little bent).
//  2. A hand a release or a place leaves empty goes back to rest, smoothly (arm-rest.js); a later key of that hand and
//     a pose the writer asked are kept as written.
//  3. The arm row (advice, arm-rows.mjs) tells an arm held out, still, empty-handed for 1 s or more, says what to change,
//     and stays quiet for a hanging arm, a moving gesture and a held prop; the compile tool tells it in the studio variant.
//  4. The manual an MCP client reads (motion_manual: prompt.mjs systemPrompt) says where a free hand hangs, that a target
//     stays until a later key, the way back after a let-go and the arm row; its numbers are the engine's (gait.js hang).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildClip } from "../src/lowvis/engine-simple/engine.js";
import { hang } from "../src/lowvis/engine-simple/gait.js";
import { REST_BACK, emptyHands } from "../src/lowvis/engine-simple/arm-rest.js";
import { ARM, armRows } from "../src/lowvis/pi/arm-rows.mjs";
import { systemPrompt } from "../src/lowvis/pi/prompt.mjs";
import { createCompileTool } from "../src/lowvis/pi/compile-tool.mjs";
import { serializeClip } from "../src/lowvis/clip.js";

const H = 0, NECK = 3, LA = 5, LH = 7, RA = 8, RF = 9, RH = 10;
const sub = (a, b) => a.map((v, k) => v - b[k]), len = a => Math.hypot(...a), deg = r => (r * 180) / Math.PI;
const ang = (a, b) => deg(Math.acos(Math.max(-1, Math.min(1, a.reduce((s, v, k) => s + v * b[k], 0) / len(a) / len(b)))));
const at = (c, f, j) => c.pos.slice((f * 17 + j) * 3, (f * 17 + j) * 3 + 3);
/** Shoulder->wrist against the trunk's down (Neck->Hips), degrees: about 8 for a hanging arm. */
const out = (c, f, side = "R") => ang(sub(at(c, f, side === "R" ? RH : LH), at(c, f, side === "R" ? RA : LA)), sub(at(c, f, H), at(c, f, NECK)));
const scene = (frames = 120) => ({ frames, characters: [{ id: "a", at: [0, 0], heading: 0 }], props: [{ id: "cup", size: [0.08, 0.1, 0.08], at: [-0.15, 0.95, 0.35], moves: true }, { id: "table", size: [0.8, 0.9, 0.5], at: [0, 0.45, 0.6] }] });
const build = (acts, frames) => { const { clip, aux } = buildClip({ demo: "p79", a: acts }, scene(frames)); return { c: JSON.parse(serializeClip(clip)).characters[0], clip: JSON.parse(serializeClip(clip)), aux }; };

// 1. no action: both arms hang, elbow a little bent (not locked straight, not raised)
{
	const { c } = build([], 48);
	for (const f of [0, 24, 47]) for (const side of ["L", "R"]) assert.ok(out(c, f, side) < 15, `free ${side} arm hangs at f${f}: ${out(c, f, side).toFixed(1)} deg`);
	const bend = ang(sub(at(c, 24, RF), at(c, 24, RA)), sub(at(c, 24, RH), at(c, 24, RF)));
	assert.ok(bend > 15 && bend < 50, `free elbow a little bent: ${bend.toFixed(1)} deg`);
}

// 2a. release with no later key, the hand where its hold took the prop: it goes back to rest, smoothly, from
// REST_BACK.wait frames after the let-go
const HOLD = [[0, "pose", { R: { on: "cup" }, over: 12 }], [14, "hold", { prop: "cup", hand: "R" }], [50, "release", { prop: "cup" }]];
{
	const { c } = build(HOLD, 120);
	assert.ok(out(c, 45) > 35, `held up before the release: ${out(c, 45).toFixed(1)}`);
	assert.ok(out(c, 50 + REST_BACK.wait) > 35, "still up during the wait (the let-go reads first)");
	const done = 50 + REST_BACK.wait + REST_BACK.over;
	assert.ok(out(c, done) < 12 && out(c, 119) < 12, `back to rest after the release: ${out(c, done).toFixed(1)} / ${out(c, 119).toFixed(1)} deg`);
	let most = 0;
	for (let f = 51; f <= done; f++) most = Math.max(most, len(sub(at(c, f, RH), at(c, f - 1, RH))));
	assert.ok(most < 0.06, `the way back is smooth: wrist at most ${(most * 1000).toFixed(0)} mm a frame`);
}
// 2b. place: both hands are free at its end and go back to rest
{
	const { c } = build([[0, "pose", { R: { on: "cup" }, over: 12 }], [14, "hold", { prop: "cup", hand: "R" }], [30, "place", { prop: "cup", at: [0.1, 0.95, 0.42], over: 16 }]], 100);
	assert.ok(out(c, 99) < 12, `after a place the hand hangs: ${out(c, 99).toFixed(1)}`);
}
// 2c. kept as written: a key of that hand after the release, a pose keyed while it held (verify-held-swing.mjs), a pose
// asked with nothing held (no return)
{
	const whileHeld = build([...HOLD.slice(0, 2), [30, "pose", { R: [-0.15, 0.2, 0.3], over: 12 }], HOLD[2]], 120).c;
	assert.ok(out(whileHeld, 119) > 35, `a pose keyed while it held stays after the release: ${out(whileHeld, 119).toFixed(1)}`);
	const kept = build([...HOLD, [60, "pose", { R: [-0.2, 0.35, 0.35], over: 10 }]], 120).c;
	assert.ok(out(kept, 119) > 45, `a later pose of the hand is kept: ${out(kept, 119).toFixed(1)}`);
	const asked = build([[0, "pose", { R: [-0.2, 0.35, 0.35], over: 10 }]], 120).c;
	assert.ok(out(asked, 119) > 45, `a pose asked stays up: ${out(asked, 119).toFixed(1)}`);
	assert.deepEqual(emptyHands([[0, "hold", { prop: "x", hand: "both" }], [20, "release", { prop: "x", hand: "L" }], [30, "release", { prop: "x" }]]).map(e => `${e.side}${e.f}`), ["L20", "R30"]);
}

// 3. the arm row
{
	const still = build([[0, "pose", { L: [0.3, 0.25, 0.25], R: [-0.3, 0.27, 0.27], over: 8 }]], 72);
	const rows = armRows(still.clip, { a: [[0, "pose", { L: [0.3, 0.25, 0.25], R: [-0.3, 0.27, 0.27], over: 8 }]] });
	assert.equal(rows.length, 1, "one row for the character");
	const [r] = rows;
	assert.equal(r.key, "arm:a");
	assert.ok(r.value >= ARM.seconds, `told over ${ARM.seconds} s: ${r.value}`);
	assert.equal(r.inst.length, 2, "both arms");
	assert.match(r.note, /^advice: /);
	assert.match(r.note, /pose \{ [LR]: "rest", over: 12 \}/, "says what to change");
	assert.match(r.note, /\[0\.22, -0\.13, 0\.02\]/, "says where a free hand hangs");
	// quiet: hanging arms, a gesture that keeps moving, an arm that holds a prop, a still pose under ARM.seconds (2 s)
	assert.equal(armRows(build([], 60).clip, { a: [] }).length, 0, "no row for hanging arms");
	const mild = [[0, "pose", { L: [0.2, 0.12, 0.16], R: [-0.2, 0.14, 0.18], over: 8 }]];
	assert.equal(armRows(build(mild, 72).clip, { a: mild }).length, 0, `no row for arms under ${ARM.out} deg out (30 deg fired on 20 shots of 21)`);
	const wave = [[0, "pose", { R: [-0.25, 0.45, 0.25], over: 8 }], ...Array.from({ length: 8 }, (_, k) => [8 + k * 8, "pose", { R: [-0.25 - (k % 2) * 0.15, 0.45, 0.25], over: 8 }])];
	assert.equal(armRows(build(wave, 72).clip, { a: wave }).length, 0, "no row for a moving gesture");
	const held = [[0, "pose", { R: { on: "cup" }, over: 12 }], [14, "hold", { prop: "cup", hand: "R" }], [20, "pose", { R: [-0.15, 0.2, 0.3], over: 8 }]];
	assert.equal(armRows(build(held, 80).clip, { a: held }).length, 0, "no row for a hand that holds a prop");
	const brief = [[0, "pose", { R: [-0.2, 0.3, 0.3], over: 8 }], [26, "pose", { R: "rest", over: 12 }]];
	assert.equal(armRows(build(brief, 60).clip, { a: brief }).length, 0, "no row for a gesture ended within 1 s");
	// the compile tool (the Studio and episode-shot variant) tells it, an advice, and still compiles
	const dir = mkdtempSync(join(tmpdir(), "cozyclay-p79-"));
	try {
		const tool = createCompileTool({ name: "p79", outDir: dir, clipFile: join(dir, "clip.json"), variant: "studio" });
		const res = tool.call({ scene: { frames: 72, characters: [{ id: "a", at: [0, 0], heading: 0 }], props: [] }, spec: { a: [[0, "pose", { L: [0.3, 0.25, 0.25], R: [-0.3, 0.27, 0.27], over: 8 }]] } });
		assert.equal(res.status, "ok");
		assert.match(res.text, /- arm held out, still, nothing in the hand: [\d.]+ s @f\d+ a \(advice: /);
	} finally { rmSync(dir, { recursive: true, force: true }); }
}

// 4. the manual (motion_manual is systemPrompt("studio") with the episode rules)
{
	const text = systemPrompt("studio");
	const [x, y, z] = hang(1);
	assert.ok(text.includes(`"rest": the hand hangs by the body`), "manual: what rest is");
	assert.ok(text.includes(`[${x}, ${y}, ${z}]`), `manual: the engine's hanging wrist [${x}, ${y}, ${z}]`);
	assert.ok(text.includes("A target stays until a later key"), "manual: a target stays");
	assert.ok(text.includes(`goes back to "rest" from ${REST_BACK.wait} frames after the let-go, over ${REST_BACK.over}`), "manual: the way back after a let-go");
	assert.ok(text.includes(`- arm held out (advice only): an arm whose wrist stays still more than ${ARM.out} deg`), "manual: the arm row");
}
console.log("p79 ok: free arms hang; a let-go hand goes back to rest; asked poses kept; arm row advice told; manual says it");
