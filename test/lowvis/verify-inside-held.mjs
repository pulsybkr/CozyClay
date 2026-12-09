#!/usr/bin/env node
// The inside rows (inside.mjs, inside-held.mjs) of a body that holds a prop against itself: on the frames the engine has
// the prop in its hand, the parts of that body above the hips are not told with it up to HELD_DEEPEST (a bouquet held
// against the chest, as a kneeling character offers it); deeper, it goes through the trunk and is told; after the
// let-go it is told again; the legs of that body and any other body are measured as ever.
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCompileTool } from "../../src/lowvis/pi/compile-tool.mjs";
import { HELD_DEEPEST } from "../../src/lowvis/pi/inside-held.mjs";

let n = 0;
/** The inside rows of a compile of scene and spec (block look): { <pair>: { mm, part, frames, first, last } }. */
function inside(scene, spec) {
	const dir = join(tmpdir(), `lowvis-inside-held-${process.pid}-${n++}`);
	const r = createCompileTool({ name: `held-${n}`, outDir: dir, clipFile: join(dir, "clip.json"), variant: "studio", figure: "block" }).call({ scene, spec });
	assert.equal(r.status, "ok", r.text);
	return Object.fromEntries(r.rows.filter((x) => x.key.startsWith("inside:")).map((x) => {
		const m = /deepest part: (\w+); deeper than [\d.]+ mm on (\d+) frames?, from f(\d+) to f(\d+)/.exec(x.note ?? "");
		assert.ok(m, `inside row read: ${x.note}`);
		return [x.key.slice(7), { mm: x.value, part: m[1], frames: Number(m[2]), first: Number(m[3]), last: Number(m[4]) }];
	}));
}
const bouquet = (size = [0.2, 0.45, 0.2]) => ({ id: "b", size, at: [-0.25, 0.9, 0.3], moves: true });
const scene = (props, characters = [{ id: "a", at: [0, 0], heading: 0 }]) => ({ frames: 48, characters, props });
const chest = (extra = []) => ({ a: [[0, "hold", { prop: "b", hand: "R" }], [0, "pose", { R: [-0.02, 0.3, 0.12], over: 1 }], ...extra] });

assert.equal(HELD_DEEPEST, 0.2, "200 mm");
// 1. held against the chest, standing and kneeling: not told (139 mm and 60 mm in the spine and the arm before)
assert.deepEqual(inside(scene([bouquet()]), chest()), {}, "a bouquet held tight against the chest");
assert.deepEqual(inside(scene([bouquet([0.14, 0.45, 0.14])]), { a: [[0, "kneel", { lead: "R", over: 1 }], [0, "hold", { prop: "b", hand: "R" }], [0, "pose", { R: [-0.05, 0.3, 0.22], over: 1 }]] }), {}, "kneeling, the bouquet against the chest and the arm");
// 2. let go at f24, the bouquet stays in the chest: told on the frames after the hold only
const left = inside(scene([bouquet()]), chest([[24, "release", { prop: "b" }]]))["a>b"];
assert.ok(left && left.mm > 50 && left.last === 47, `let go in the chest: told (${JSON.stringify(left)})`);
assert.ok(left.frames <= 26, `not counted while held: ${left.frames} frames past the limit (47 with the hold counted)`);
// 3. a slab through the trunk, deeper than HELD_DEEPEST: told while held
const slab = inside(scene([bouquet([0.7, 0.5, 0.7])]), chest())["a>b"];
assert.ok(slab && slab.mm > HELD_DEEPEST * 1000 && /^(Spine|Neck|Head|\w+Arm)/.test(slab.part), `a held slab through the trunk: told by the upper body (${JSON.stringify(slab)})`);
// 4. the legs of the body that holds it: told
const thigh = inside(scene([bouquet()]), { a: [[0, "hold", { prop: "b", hand: "R" }], [0, "pose", { R: [-0.1, -0.35, 0.05], over: 1 }]] })["a>b"];
assert.ok(thigh && /UpLeg|Leg$/.test(thigh.part), `held in the thigh: told by the leg (${JSON.stringify(thigh)})`);
// 5. another body through the held bouquet: told
const other = inside(scene([bouquet()], [{ id: "a", at: [0, 0], heading: 0 }, { id: "c", at: [-1.5, 0.3], heading: 90 }]), { ...chest(), c: [[0, "walk", { to: [1.5, 0.3] }]] });
assert.ok(other["c>b"], `another body walks through it: told (${JSON.stringify(other)})`);
assert.equal(other["a>b"], undefined, "the holder still not told");
console.log("verify-inside-held: held against the chest not told (standing, kneeling), told after the let-go, through the trunk, in the thigh and by another body");
