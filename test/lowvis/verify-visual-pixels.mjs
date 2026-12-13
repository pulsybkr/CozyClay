import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { compareFrames, inspectFrame } from "../../bin/video-studio/visual-pixels.mjs";

function frame(top, bottom = top, size = 128) {
	const input = Buffer.alloc(size * size * 4);
	input.fill(Buffer.from(top), 0, input.length / 2);
	input.fill(Buffer.from(bottom), input.length / 2);
	return execFileSync("ffmpeg", [
		"-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", size + "x" + size,
		"-i", "-", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-",
	], { input });
}

const black = [0, 0, 0, 255], white = [255, 255, 255, 255];
const dark = frame(black), bright = frame(white), split = frame(black, white);
assert.throws(() => inspectFrame(Buffer.alloc(0)), /PNG/);
assert.equal(inspectFrame(bright).blank, true);
assert.equal(inspectFrame(frame([200, 30, 70, 255])).blank, true);
assert.equal(inspectFrame(split).blank, false);
assert.equal(inspectFrame(frame(black, [255, 255, 255, 0])).blank, true);
assert.deepEqual(compareFrames(split, frame(black, white, 256)), { change: 0, difference: 0 });
assert.deepEqual(compareFrames(dark, bright), { change: 1, difference: 1 });
assert.deepEqual(compareFrames(split, dark), { change: 0.5, difference: 0.5 });
assert.deepEqual(compareFrames(split, dark), compareFrames(dark, split));
const subtle = frame(black, [3, 0, 0, 255]);
assert.equal(inspectFrame(subtle).blank, true);
assert.equal(compareFrames(dark, subtle).change, 0);
assert(compareFrames(dark, subtle).difference > 0);
console.log("PASS visual frame contrast and motion differences");
