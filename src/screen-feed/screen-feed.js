/**
 * The picture a screen record shows, frame by frame: one canvas texture, repainted only when the frame's SVG is another one.
 * The SVG of a frame is the flat overlay's own (screenSurfaceSvg, a pure function of its props and the clock), so the same frame
 * draws the same pixels every time. Every distinct SVG of the feed is loaded as an image when the record mounts (`pending()`
 * counts the loads in flight: the headless Studio waits for none before it draws a frame); a frame whose image has not
 * arrived shows nothing rather than another frame.
 */
import * as THREE from "three";
import { screenSurfaceSvg } from "../../bin/video-studio/overlay-screen.mjs";
import { withFonts } from "./screen-fonts.js";

const LONG_SIDE = 1024;
let inFlight = 0;
globalThis.__cozyScreensPending = () => inFlight;

/** The feed's frame -> index of its SVG (and the list of distinct SVGs), for a texture of width x height. */
export function planFeed(entries, width, height) {
	const svgs = [], index = new Map(), frames = new Map();
	for (const entry of entries) {
		for (let frame = entry.from; frame <= entry.to; frame += 1) {
			const svg = screenSurfaceSvg(entry.props, { width, height, t: Math.max(0, entry.t0 + (frame - entry.from) * entry.dt) });
			if (!index.has(svg)) { index.set(svg, svgs.length); svgs.push(svg); }
			frames.set(frame, index.get(svg));
		}
	}
	return { svgs, frames };
}

// A data: URL, not a blob: URL: Chrome keeps the canvas clean for the one and taints it (no texture upload) for the other.
const loadImage = async (svg) => {
	const image = new Image();
	image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await withFonts(svg))}`;
	await image.decode();
	return image;
};

/** { show(frame) -> bool, load(), dispose(), texture }: `aspect` is the face's width over its height. */
export function createScreenFeed(entries, aspect) {
	const wide = aspect >= 1, width = Math.round(wide ? LONG_SIDE : LONG_SIDE * aspect), height = Math.round(wide ? LONG_SIDE / aspect : LONG_SIDE);
	const plan = planFeed(entries, width, height), images = new Array(plan.svgs.length).fill(null);
	const canvas = Object.assign(document.createElement("canvas"), { width, height }), ctx = canvas.getContext("2d");
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.anisotropy = 4;
	let shown = -1, dead = false;
	return {
		texture,
		/** Load every picture of the feed (once); the count in flight is held for the headless Studio. */
		load() {
			inFlight += 1;
			const queue = plan.svgs.map((svg, i) => i);
			const worker = async () => { for (let i = queue.shift(); i !== undefined && !dead; i = queue.shift()) images[i] = await loadImage(plan.svgs[i]).catch(() => null); };
			Promise.all(Array.from({ length: 6 }, worker)).finally(() => { inFlight -= 1; shown = -1; });
		},
		/** Paint the frame's picture; false when this frame has none (or it is not loaded yet). */
		show(frame) {
			const at = plan.frames.get(Math.round(frame)), image = at === undefined ? null : images[at];
			if (!image) return false;
			if (at !== shown) { ctx.clearRect(0, 0, width, height); ctx.drawImage(image, 0, 0, width, height); texture.needsUpdate = true; shown = at; }
			return true;
		},
		dispose() { dead = true; texture.dispose(); },
	};
}
