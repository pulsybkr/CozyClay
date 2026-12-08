#!/usr/bin/env node
// The trunk hinge gate (motion-gate.mjs) against what the engine plays, on two cases it refused wrongly:
//  1. a stand (or sit) without over out of a kneel: the engine plays the change over its whole span up to the next body
//     action (engine-simple/spec-layers.js buildBody), not 12 frames; a hinge while it still rises is the asked bend's.
//  2. an assist row's run joins frames up to a tenth of a second apart (held-rows.mjs, instances.mjs runsOf): the frames
//     between are under the line, so an uncovered one of them is no hinge to refuse.
// Each has its neighbour that stays refused (a stand with over 12, a body action that ends the rise, a frame between
// that is over the line).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCompileTool } from "../src/lowvis/pi/compile-tool.mjs";
import { assistRows } from "../src/lowvis/pi/held-rows.mjs";
import { INDEX, JOINT_COUNT } from "../src/lowvis/rig17.js";
import { refusals, TRUNK_HINGE_DEG } from "../bin/video-studio/motion-gate.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p31-"));
const hinges = (list) => list.filter((r) => r.kind === "hinge");

try {
	// 1. real engine: kneel at once, stand at f20, a hand to a low box from f30 (the reach assist hinges the hips)
	const scene = { frames: 72, characters: [{ id: "a", at: [0, 0], heading: 0 }], props: [{ id: "low", at: [0, 0.12, 0.62], size: [0.1, 0.1, 0.1] }] };
	const compiled = (label, spec) => {
		const clipFile = join(tmpRoot, `${label}.json`), r = createCompileTool({ name: label, outDir: join(tmpRoot, label), clipFile, variant: "studio" }).call({ scene, spec });
		assert.equal(r.status, "ok", r.text);
		const clip = JSON.parse(readFileSync(clipFile, "utf8"));
		return { r, clip, gate: hinges(refusals({ rows: r.rows, spec: r.spec, scene: r.scene, clip, action: "" })) };
	};
	const hipsY = (clip, f) => clip.characters[0].pos[(f * JOINT_COUNT + INDEX.Hips) * 3 + 1];
	const reach = [30, "pose", { R: { on: "low" }, over: 4 }];

	const free = compiled("stand-free", { a: [[0, "kneel", { over: 0 }], [20, "stand"], reach] });
	assert.ok(free.r.rows.some((x) => x.key === "assist:a"), "the engine hinges the hips toward the low box");
	const timed = compiled("stand-12", { a: [[0, "kneel", { over: 0 }], [20, "stand", { over: 12 }], reach] });
	// the engine: with over 12 the body is up by f26-32; without over it is still low there (it rises up to the clip's end)
	assert.ok(hipsY(timed.clip, 26) - hipsY(free.clip, 26) > 0.15, `a stand without over still rises at f26 (${hipsY(free.clip, 26).toFixed(3)} against ${hipsY(timed.clip, 26).toFixed(3)} with over 12)`);
	assert.deepEqual(free.gate, [], `a hinge while a stand without over still rises (up to the clip's end) is not refused: ${JSON.stringify(free.gate)}`);
	assert.equal(timed.gate.length, 1, "a hinge after a stand over 12 has ended is refused");
	assert.ok(timed.gate[0].frame >= 32, `refused from the end of the 12-frame rise (f${timed.gate[0].frame})`);
	const ended = compiled("stand-idle", { a: [[0, "kneel", { over: 0 }], [20, "stand"], reach, [50, "idle"]] });
	assert.equal(ended.gate.length, 1, "a body action at f50 ends the rise: a hinge after it is refused");
	assert.ok(ended.gate[0].frame >= 50, `refused only from the next body action (f${ended.gate[0].frame})`);

	// 1b. the span as the engine reads it, on rows alone: the next body action, the clip's end, an over, feet named
	const row = (a, b, value = 70) => ({ key: "assist:a", who: "a", value, frame: b, inst: [{ a, b, frame: b, value }] });
	const at = (spec, r, frames = 100) => hinges(refusals({ rows: [r], spec: { a: spec }, clip: { frameCount: frames, characters: [] } }));
	assert.equal(at([[0, "kneel"], [20, "stand"]], row(60, 64)).length, 0, "stand without over: up to the clip's end");
	assert.equal(at([[0, "kneel"], [20, "stand"], [40, "walk", { to: [1, 0] }]], row(60, 64)).length, 1, "stand without over: up to the next body action (a walk)");
	assert.equal(at([[0, "kneel"], [20, "stand"], [40, "pose", { bow: 0 }]], row(60, 64)).length, 0, "a pose is no body action: the rise goes on");
	assert.equal(at([[0, "kneel"], [20, "stand", { over: 8 }]], row(30, 34)).length, 1, "stand over 8: risen by f28");
	assert.equal(at([[0, "kneel"], [20, "stand", { over: 8, feet: { L: [0.1, 0.1] } }]], row(30, 34)).length, 0, "stand naming feet: the steps take the span");
	assert.equal(at([[0, "kneel"], [20, "sit", { height: 0.45 }]], row(60, 64)).length, 0, "a sit without over out of a kneel: its whole span too");
	assert.equal(at([[0, "kneel"], [20, "turn", { heading: 90 }]], row(40, 44)).length, 1, "a turn out of a kneel keeps 12 frames");

	// 2. the measured row: hinge over the line on f0-11 (a bow asked), under it on f12-13, over again from f14 (a bow asked again)
	const F = 30, values = Array.from({ length: F }, (_, f) => (f === 12 || f === 13 ? 30 : 70));
	const rowsOf = (list) => assistRows({ frameCount: F, fps: 24, characters: [{ id: "a" }] }, { assist: { a: list.map((d) => [d / (180 / Math.PI), 0]) } });
	const [joined] = rowsOf(values);
	assert.ok(joined && joined.inst.length === 1 && joined.inst[0].a === 0 && joined.inst[0].b === F - 1, `the row joins f0-29 into one run (${JSON.stringify(joined?.inst?.map(({ a, b }) => [a, b]))})`);
	assert.deepEqual(joined.inst[0].past.filter((f) => f >= 11 && f <= 14), [11, 14], "past: the run's frames over the line only");
	const bowed = [[0, "pose", { bow: 30 }], [12, "pose", { bow: 0, over: 0 }], [14, "pose", { bow: 30, over: 0 }]];
	assert.deepEqual(at(bowed, joined, F), [], "frames under the line between two asked bows are not refused");
	const [over] = rowsOf(values.map((v, f) => (f === 12 ? 50 : v)));
	const refused = at(bowed, over, F);
	assert.equal(refused.length, 1, "a frame between that is over the line and not asked is refused");
	assert.equal(refused[0].frame, 12, "named at that frame");
	assert.ok(refused[0].deg > TRUNK_HINGE_DEG && /from f12, already past 45° there/.test(refused[0].text), refused[0].text);
	// an instance without past (a record written before it): its whole span, as before
	assert.equal(at(bowed, { ...joined, inst: [{ a: 0, b: F - 1, frame: 0, value: 70 }] }, F).length, 1, "an instance without past is swept over its whole span");
	console.log("p31 hinge gate timing: ok");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
