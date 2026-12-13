import assert from "node:assert/strict";
import { visualSamples } from "../../bin/video-studio/visual-samples.mjs";

const row = { startFrame: 225, endFrame: 299 };
const direction = { edit: { frame: 36 }, focus: "hands" };
const handshake = { direction, blocking: { kind: "handshake", frame: 32 } };
assert.deepEqual(visualSamples(handshake, row), [
	{ frame: 225, label: "Début" },
	{ frame: 250, label: "Approche" },
	{ frame: 257, label: "Contact prévu" },
	{ frame: 265, label: "Après le geste" },
	{ frame: 299, label: "Retrait" },
]);
const handoff = visualSamples({ blocking: { kind: "handoff" } }, row);
assert.equal(handoff.find(s => s.label === "Après la remise").frame, 225 + Math.round(74 * 0.6) + 6);
const reaction = { direction: { edit: { frame: 16 }, acting: { frame: 19, over: 7 } } };
assert.deepEqual(visualSamples(reaction, row).map(s => s.frame), [225, 241, 251, 299]);
assert.equal(visualSamples(reaction, { ...row, endFrame: 248 }).at(-1).label, "Fin de réaction");
assert.deepEqual(visualSamples({ neededFrames: 5 }, { startFrame: 80 }).map(s => s.frame), [80, 82, 84]);
assert.deepEqual(visualSamples({}, { startFrame: 4, endFrame: 3 }), []);

for (const shot of [{}, handshake, reaction, { direction }, { direction: { ...direction, acting: { frame: 36, over: 6 } } }]) {
	for (let length = 1; length <= 80; length++) {
		const frames = visualSamples(shot, { startFrame: 18, endFrame: 17 + length }).map(s => s.frame);
		assert(frames.length >= Math.min(3, length) && frames.length <= 5);
		assert.equal(frames[0], 18);
		assert.equal(frames.at(-1), 17 + length);
		assert(frames.every((f, i) => Number.isInteger(f) && (!i || frames[i - 1] < f)));
	}
}
console.log("PASS visual samples, local cues, handoffs, reactions and shortened shots");
