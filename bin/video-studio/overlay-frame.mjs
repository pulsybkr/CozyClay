// The frame description: what every on-screen element is doing at one frame, and that frame as one SVG. A pure
// function of (overlays, frame, size): the same inputs draw the same pixels on any machine, on any day.
import { chip, dial, gauge, title } from "./overlay-ui.mjs";
import { float, marquee, rings, tag, toast } from "./overlay-marks.mjs";
import { schematic } from "./overlay-schematic.mjs";
import { screen } from "./overlay-screen.mjs";
import { paper } from "./overlay-paper.mjs";
import { hud } from "./overlay-hud.mjs";
import { CAPTION_TOP, EDGE, placeFraction, readableScale, REF_FPS } from "./overlay-svg.mjs";

const ELEMENTS = Object.freeze({ title, chip, dial, gauge, tag, float, marquee, toast, rings, schematic, screen, paper, hud });
/** Full-frame sheets and the layers over the picture (hud: fx-layers.mjs) go under the small elements. */
const layerOf = (ov) => (ov.type === "hud" || ov.type === "schematic" || ((ov.type === "screen" || ov.type === "paper") && ov.props?.full) ? 0 : 1);

/** The drawing space: the format at 1080 on its short side, whatever the video's pixel size. */
export function drawingSpace(width, height) {
	const portrait = height > width;
	return { W: portrait ? 1080 : 1920, H: portrait ? 1920 : 1080, portrait, u: portrait ? 0.8 : 1 };
}

const live = (ov, frame) => frame >= ov.startFrame && frame < ov.endFrame;

/** The state of each element on screen at `frame`: [{ id, type, t, duration, state }] in drawing order. */
export function describeFrame(overlays, frame, { fps = REF_FPS } = {}) {
	const k = REF_FPS / fps;
	return overlays.filter((ov) => live(ov, frame))
		.map((ov, order) => ({ ov, order }))
		.sort((a, b) => layerOf(a.ov) - layerOf(b.ov) || a.order - b.order)
		.map(({ ov }) => {
			const el = ELEMENTS[ov.type], t = (frame - ov.startFrame) * k, d = ov.durationFrames * k;
			return { id: ov.id, type: ov.type, t: Number(t.toFixed(3)), duration: Number(d.toFixed(3)), state: el.state(ov.props, t, d) };
		});
}

/** One frame as an SVG string of the given pixel size ("" when nothing is on screen). */
export function frameSvg(overlays, frame, { width, height, fps = REF_FPS }) {
	const parts = describeFrame(overlays, frame, { fps });
	if (!parts.length) return "";
	const space = drawingSpace(width, height);
	const byId = new Map(overlays.map((ov) => [ov.id, ov]));
	const body = parts.map((part) => {
		const ov = byId.get(part.id), el = ELEMENTS[ov.type];
		const [fx, fy] = placeFraction(ov.position, placeFraction(el.defaults.position));
		// a small readout keeps a readable size (overlay-svg.mjs readableScale); `budget` is the width it may wrap its text to
		const text = el.defaults.text, k = text ? readableScale(space, text) : space.u, budget = (space.W - 2 * EDGE) / k;
		const [hwU, hhU] = el.defaults.half?.(ov.props, budget) ?? [0, 0];
		const u = text && hwU > 0 ? Math.min(k, (space.W - 2 * EDGE) / (2 * hwU)) : k; // a line that cannot wrap still fits across
		// a small element never hangs off the frame: keep its half size (and a margin) inside the edges, and above the captions in 9:16
		const [hw, hh] = [hwU * u + EDGE, hhU * u + EDGE];
		const keep = (v, half, whole) => (whole - half < half ? whole / 2 : Math.min(whole - half, Math.max(half, v)));
		const floor = text && space.portrait ? space.H * CAPTION_TOP : space.H;
		return el.draw(ov.props, part.state, { ...space, u, budget, cx: keep(fx * space.W, hw, space.W), cy: Math.min(floor - hh, keep(fy * space.H, hh, space.H)) });
	}).join("");
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${space.W} ${space.H}" width="${width}" height="${height}">${body}</svg>`;
}
