// Shared bits of the on-screen layer (overlay-*.mjs): the palette, the faces, easing, and the placement of an element.
// Everything here is a pure function: an overlay is drawn from the frame number alone, never from a clock or Math.random.

/** One look for every readout: a dark translucent pill, cream text, clay orange for the live value. */
export const PAL = Object.freeze({
	pill: "#15101C", text: "#F5ECDD", live: "#F2994A", glow: "#FFC27A", good: "#6FD99B", bad: "#F0614F",
	cool: "#7FD4FF", gold: "#FFE08A", ink: "#1A1230", ground: "#0F1B2B", grid: "#1B2D45", dim: "#7F8FA8",
});
export const FONT = Object.freeze({
	ui: "'CCMono','CCEmoji','DejaVu Sans Mono',monospace",
	title: "'CCTitle','CCEmoji','Inter','DejaVu Sans',sans-serif",
	hand: "'CCHand','CCEmoji','Caveat',cursive",
	serif: "'CCSerif','CCEmoji','Instrument Serif',Georgia,serif",
	emoji: "'CCEmoji','DejaVu Sans',sans-serif",
});

/** The animation clock: every element times its beats in frames at this rate, whatever the video's fps. */
export const REF_FPS = 24;

// Readable on a phone: a small readout (tag, toast, chip, dial) draws its main text at least this fraction of the frame's
// height (65 px of a 1920 px 9:16 frame); 16:9 already draws it larger. Kept inside the edges by EDGE drawing units, and
// in 9:16 above CAPTION_TOP (the captions sit lower: subtitles.mjs, marginV 340 of 1920, two lines).
export const MIN_TEXT_FRAC = 0.034;
export const EDGE = 36;
export const CAPTION_TOP = 0.72;

/** Bold readouts (tag, toast, chip, dial) sit on an opaque pill with a cream outline; their text is thickened by a stroke of its own colour. */
export const bold = (fill, w = 1.4) => `fill="${fill}" stroke="${fill}" stroke-width="${w}"`;

/** The scale of an element whose main text is `px` drawing units: the format's own, raised to MIN_TEXT_FRAC of the height. */
export const readableScale = (space, px) => Math.max(space.u, (MIN_TEXT_FRAC * space.H) / px);

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, k) => a + (b - a) * k;
export const easeOut = (k) => 1 - (1 - clamp(k)) ** 3;
export const backOut = (k) => { const x = clamp(k) - 1; return 1 + 2.70158 * x ** 3 + 1.70158 * x ** 2; };
export const num = (v, fallback) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);
export const r2 = (v) => Math.round(v * 100) / 100;

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
/** Capitals the French way (accents kept: "ÉNERGIE"). */
export const caps = (s) => String(s ?? "").toLocaleUpperCase("fr");

/** A stable pseudo-random 0..1 from a seed and an index (scatter without Math.random). */
export function rnd(seed, i = 0) {
	let h = 2166136261 ^ (Math.imul(seed | 0, 2654435761) + Math.imul(i | 0, 40503));
	h = Math.imul(h ^ (h >>> 15), 2246822507);
	h = Math.imul(h ^ (h >>> 13), 3266489909);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A number with a space between thousands ("1 250 000") and `decimals` decimals after a comma. */
export function fmtCount(v, decimals = 0) {
	const [int, dec] = Math.abs(v).toFixed(decimals).split(".");
	return `${v < 0 ? "-" : ""}${int.replace(/\B(?=(\d{3})+(?!\d))/g, " ")}${dec ? `,${dec}` : ""}`;
}

/** A clock reading: 83 -> "1:23", 7.4 -> "0:07". */
export function fmtClock(sec) {
	const s = Math.max(0, Math.floor(sec + 1e-9));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const NAMED = Object.freeze({
	"top-left": [0.05, 0.07], top: [0.5, 0.07], "top-right": [0.95, 0.07],
	left: [0.05, 0.5], center: [0.5, 0.5], right: [0.95, 0.5],
	"bottom-left": [0.05, 0.78], bottom: [0.5, 0.78], "bottom-right": [0.95, 0.78],
});
export const POSITION_NAMES = Object.freeze(Object.keys(NAMED));

/** A position (a name, or { x, y } as fractions of the frame) as fractions; `fallback` when absent or unknown. */
export function placeFraction(position, fallback = [0.5, 0.5]) {
	if (typeof position === "string" && NAMED[position]) return NAMED[position];
	if (position && typeof position === "object" && Number.isFinite(Number(position.x)) && Number.isFinite(Number(position.y))) return [clamp(Number(position.x)), clamp(Number(position.y))];
	return fallback;
}

/** The entry/exit envelope of an element `d` frames long (reference clock): pops in with an overshoot, fades out. */
export function envelope(t, d, inF = 6, outF = 6) {
	const outK = clamp((d - t) / outF);
	const phase = t < inF ? "in" : (d - t) < outF ? "out" : "hold";
	return { scale: backOut(t / inF) * (outK < 1 ? easeOut(outK) : 1), alpha: outK < 1 ? easeOut(outK) : clamp(t / 2 + 0.2), phase };
}

/** Greedy word wrap on a character budget. */
export function wrapWords(text, maxChars) {
	const lines = [];
	for (const word of String(text ?? "").split(/\s+/).filter(Boolean)) {
		const last = lines[lines.length - 1];
		if (last !== undefined && `${last} ${word}`.length <= maxChars) lines[lines.length - 1] = `${last} ${word}`;
		else lines.push(word);
	}
	return lines;
}

/** An SVG group placed at (tx, ty) and scaled; `body` is already SVG. */
export const place = (tx, ty, scale, body, alpha = 1) => `<g transform="translate(${r2(tx)} ${r2(ty)}) scale(${r2(Math.max(0, scale))})" opacity="${r2(clamp(alpha))}">${body}</g>`;
