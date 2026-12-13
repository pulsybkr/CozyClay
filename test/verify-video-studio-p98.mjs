// p98: the small fixes after ep-7717 (13 Dec): autoFix answers at once with its reasons when no selected shot can be
// reframed (fixBlock), a refused shot motion is kept whole next to its run (keepRefused), an unknown verb says what it
// most likely meant.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixBlock } from "../bin/video-studio/visual-fix.mjs";
import { keepRefused } from "../bin/video-studio/motion-refused.mjs";
import { buildClip } from "../src/lowvis/engine-simple/engine.js";

// fixBlock: why a shot is left to the hand
const shot = (camera, focus = "face") => ({ id: "S1", direction: { focus, camera } });
const row = { id: "S1", camera: { mode: "keys" } };
assert.equal(fixBlock({ cinematic: true }, shot({ axis: 1 }), row), null, "an open face camera in keys may be reframed");
assert.match(fixBlock({ cinematic: true }, shot({ locked: true, reason: "Cadrage manuel" }), row), /verrouillée \(Cadrage manuel\)/, "a manual framing is said");
assert.match(fixBlock({ cinematic: false }, shot({ axis: 1 }), row), /cinematic/, "a plan without direction is said");
assert.match(fixBlock({ cinematic: true }, shot({ axis: 1 }, "space"), row), /face, hands et pair/, "a wide focus is said");
assert.match(fixBlock({ cinematic: true }, shot({ axis: 1 }), { camera: { mode: "follow" } }), /mode follow/, "a non-key camera is said");
assert.match(fixBlock({ cinematic: true }, shot({ axis: 1 }), undefined), /absente/, "a missing take is said");

// keepRefused: the whole spec, the last five
const dir = mkdtempSync(join(tmpdir(), "p98-"));
const spec = { Leo: [[0, "walk", { to: [1, 2], steps: 3, heading: 120 }], [22, "pose", { L: { on: "Max", part: "Spine2" }, look: "Max" }]] };
let last;
for (let i = 0; i < 7; i++) { last = keepRefused(dir, { shotId: "S8", status: "refused", text: "t", spec, scene: null, compiled: { spec, scene: { frames: 10 } } }); await new Promise(r => setTimeout(r, 3)); }
const files = readdirSync(dir).filter(f => f.startsWith("refused-"));
assert.equal(files.length, 5, "only the last five are kept");
assert.deepEqual(JSON.parse(readFileSync(last, "utf8")).spec, spec, "the spec is kept whole, nested objects included");
writeFileSync(join(dir, "plain"), "x"); // a file where the run directory should be: nothing can be written under it
assert.equal(keepRefused(join(dir, "plain", "run"), { spec }), null, "a refusal never fails on its record");

// unknown verb: what it most likely meant
const scene = { frames: 20, characters: [{ id: "a", at: [0, 0], heading: 0 }, { id: "b", at: [1, 0], heading: 0 }], props: [] };
assert.throws(() => buildClip({ demo: "x", a: [[0, "head", { to: "b" }]] }, scene), /unknown verb "head" \(a at frame 0\): a head or a gaze is a pose key.*look/, "head points to pose look");
assert.throws(() => buildClip({ demo: "x", a: [[0, "dance", {}]] }, scene), /the verbs are idle, walk/, "any other verb lists the verbs");
console.log("p98 ok");
