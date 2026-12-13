// Studio captures are sampled on a common area grid, so thumbnails and
// full-size renders have the same weight. Reuse each immutable PNG buffer
// for the frame itself and its two neighbouring comparisons.
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";

const SIDE = 128, COUNT = SIDE ** 2;
const cache = new WeakMap();

function pixels(png) {
	if (!(png instanceof Uint8Array) || !png.length) throw Error("Image PNG manquante.");
	if (cache.has(png)) return cache.get(png);
	const rgba = execFileSync("ffmpeg", [
		"-v", "error", "-f", "png_pipe", "-i", "-", "-frames:v", "1",
		"-vf", `scale=${SIDE}:${SIDE}:flags=area,format=rgba`, "-f", "rawvideo", "-",
	], { input: png, timeout: execTimeoutMs(30_000), maxBuffer: 1 << 20 });
	if (rgba.length !== 4 * COUNT) throw Error("Décodage PNG incomplet.");
	// Transparent RGB values are invisible. Composite onto black.
	for (let i = 0; i < rgba.length; i += 4) {
		const alpha = rgba[i + 3] / 255;
		if (alpha < 1) for (let c = i; c < i + 3; c++) rgba[c] = Math.round(rgba[c] * alpha);
	}
	cache.set(png, rgba);
	return rgba;
}

// A saturated wall can be as uniform as a black frame. Measure the spread
// of each channel independently to keep equal-brightness colours distinct.
export function inspectFrame(png) {
	const rgb = pixels(png);
	const spread = [];
	for (let c = 0; c < 3; c++) {
		let sum = 0, squares = 0;
		for (let i = c; i < rgb.length; i += 4) {
			sum += rgb[i];
			squares += rgb[i] ** 2;
		}
		spread.push(Math.sqrt(Math.max(0, squares / COUNT - (sum / COUNT) ** 2)));
	}
	const contrast = Math.max(...spread);
	return { blank: contrast < 3, contrast };
}

// change counts samples that differ by at least 16 levels on any channel.
// difference is the mean absolute RGB error relative to black vs white.
export function compareFrames(a, b) {
	const first = pixels(a), second = pixels(b);
	let changed = 0, sum = 0;
	for (let i = 0; i < first.length; i += 4) {
		const r = Math.abs(first[i] - second[i]);
		const g = Math.abs(first[i + 1] - second[i + 1]);
		const blue = Math.abs(first[i + 2] - second[i + 2]);
		sum += r + g + blue;
		if (Math.max(r, g, blue) >= 16) changed++;
	}
	return { change: changed / COUNT, difference: sum / (COUNT * 3 * 255) };
}
