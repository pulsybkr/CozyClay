// Layers over the 3D picture, declared like a grade (episode.grades[].look) because they cover shots the same way
// (shots, from/to, act): "viewfinder" (a camera or a phone that films: REC, running timer, corner marks, battery), "live"
// (a social live: LIVE pill, a viewer count that may climb), "cctv" (a surveillance camera: drained, noisy picture with
// scan lines, a timestamp and a "CAM 02" label) and "phone_frame" (the picture shrunk into a phone, for "we watch it on
// a phone"). The picture part is an ffmpeg filter of the segment (master-fx.mjs); the readouts and the phone body are
// drawn by the on-screen layer (overlay-hud.mjs) over the picture and under the captions. No brand, no dark edge.

export const LAYER_LOOKS = Object.freeze(["viewfinder", "live", "cctv", "phone_frame"]);
export const isLayerLook = (look) => LAYER_LOOKS.includes(look);

const q = (n) => Number(Number(n).toFixed(4));
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const HEX = /^#[0-9a-f]{6}$/i;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const given = (v) => v !== undefined && v !== null && v !== "";

function label(g, key, fallback, look) {
	if (!given(g[key])) return fallback;
	const s = String(g[key]).trim();
	if (!s || Array.from(s).length > 24) throw new Error(`Grade "${look}": ${key} must be a short text (1 to 24 characters), got ${JSON.stringify(g[key])}.`);
	return s;
}

function number(g, key, fallback, lo, hi, look) {
	if (!given(g[key])) return fallback;
	const n = Number(g[key]);
	if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`Grade "${look}": ${key} must be a number from ${lo} to ${hi}, got ${JSON.stringify(g[key])}.`);
	return n;
}

/** The readouts of a layer from its grade entry, with defaults in the episode's language (French unless lang says otherwise). */
function layerProps(g, look, lang) {
	const fr = !lang || String(lang).toLowerCase().startsWith("fr");
	if (look === "viewfinder") {
		const battery = g.battery === false ? false : Math.round(number(g, "battery", 78, 0, 100, look));
		return { rec: label(g, "rec", "REC", look), start: number(g, "start", 0, 0, 359999, look), battery };
	}
	if (look === "live") {
		const viewers = Math.round(number(g, "viewers", 1240, 0, 99_999_999, look));
		return { label: label(g, "label", fr ? "EN DIRECT" : "LIVE", look), viewers, viewersTo: Math.round(number(g, "viewersTo", viewers, 0, 99_999_999, look)), fr };
	}
	if (look === "cctv") {
		const date = given(g.date) ? DATE.exec(String(g.date).trim()) : ["", "2026", "03", "14"];
		if (!date || Number(date[2]) < 1 || Number(date[2]) > 12 || Number(date[3]) < 1 || Number(date[3]) > 31) throw new Error(`Grade "cctv": date must be YYYY-MM-DD (as "2026-03-14"), got ${JSON.stringify(g.date)}.`);
		const time = given(g.time) ? TIME.exec(String(g.time).trim()) : ["", "23", "41", "07"];
		if (!time || Number(time[1]) > 23 || Number(time[2]) > 59 || Number(time[3] ?? 0) > 59) throw new Error(`Grade "cctv": time must be HH:MM or HH:MM:SS (as "23:41:07"), got ${JSON.stringify(g.time)}.`);
		const day = fr ? `${date[3]}/${date[2]}/${date[1]}` : `${date[2]}/${date[3]}/${date[1]}`;
		return { label: label(g, "label", "CAM 02", look), day, start: Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3] ?? 0) };
	}
	const background = given(g.background) ? String(g.background).trim().toLowerCase() : "blur";
	if (background !== "blur" && !HEX.test(background)) throw new Error(`Grade "phone_frame": background must be "blur" (the picture itself, blurred) or #rrggbb, got ${JSON.stringify(g.background)}.`);
	return { background, scale: number(g, "scale", 0.74, 0.5, 0.9, look) };
}

/**
 * The frame ranges [a, b, layer] of a layer grade: a phone frame covers whole shots (the shots its range covers at least
 * half of), the others keep their range. `layer` holds the readouts and the clock of this range within the whole entry.
 */
export function layerRows(g, look, ranges, { segments, fps, lang }) {
	let spans = ranges;
	if (look === "phone_frame") {
		spans = segments.filter((s) => ranges.some(([a, b]) => Math.min(b, s.endFrame) - Math.max(a, s.startFrame) >= (s.endFrame - s.startFrame) / 2)).map((s) => [s.startFrame, s.endFrame]);
		if (!spans.length) throw new Error(`Grade "phone_frame" covers whole shots: its range covers no shot for at least half of it. Give shots: ["S4"] or from/to on cuts.`);
	}
	const props = layerProps(g, look, lang);
	const from = Math.min(...spans.map((r) => r[0])), span = Math.max(1, Math.max(...spans.map((r) => r[1])) - from);
	return spans.map(([a, b]) => [a, b, { ...props, clock: q((a - from) / fps), p0: q((a - from) / span), p1: q((b - from) / span) }]);
}

/** One layer at a time: two layer grades over the same frames is an error (the readouts would sit on each other). */
export function checkLayerOverlaps(rows) {
	const layers = rows.filter((r) => r.layer).sort((x, y) => x.startFrame - y.startFrame);
	for (let i = 1; i < layers.length; i += 1) {
		const [a, b] = [layers[i - 1], layers[i]];
		if (b.startFrame < a.endFrame) throw new Error(`Grades "${a.look}" and "${b.look}" are both layers over frames ${b.startFrame}-${Math.min(a.endFrame, b.endFrame)}: one layer at a time (viewfinder, live, cctv, phone_frame).`);
	}
}

/** Where the phone's screen sits in a frame of W x H (pixels or drawing units): the picture keeps its aspect, centred. */
export function phoneScreen(W, H, scale = 0.74, snap = (n) => n) {
	const w = snap(W * scale), h = snap(H * scale);
	return { x: snap((W - w) / 2), y: snap((H - h) / 2), w, h };
}

/** The layer rows of the grades that touch `seg`, on the segment's own clock (seconds). */
const touching = (seg, timeline, fps) => (timeline.grades ?? []).filter((g) => g.layer && Math.min(g.endFrame, seg.endFrame) > Math.max(g.startFrame, seg.startFrame))
	.map((g) => ({ ...g, a: (Math.max(g.startFrame, seg.startFrame) - seg.startFrame) / fps, b: (Math.min(g.endFrame, seg.endFrame) - seg.startFrame) / fps }));

/**
 * The ffmpeg filters the layers put on one segment: { color } (the CCTV picture, timed like a grade) and { frame } (the
 * phone frame: the picture shrunk onto a blurred copy of itself or a flat colour; a small graph, last before the BT.709 tags).
 */
export function layerSegmentFilters(seg, timeline, { width: W, height: H, fps }) {
	const D = seg.durationFrames / fps, k = Math.min(W, H) / 1080, color = [];
	let frame = null;
	for (const g of touching(seg, timeline, fps)) {
		const en = g.a < 0.001 && g.b > D - 0.001 ? "" : `:enable='between(t,${q(g.a)},${q(g.b)})'`;
		const s = Math.min(1, Math.max(0, Number(g.strength ?? 1)));
		if (g.look === "cctv" && s > 0) {
			color.push(`eq=saturation=${q(1 - 0.9 * s)}:contrast=${q(1 + 0.1 * s)}:brightness=${q(0.015 * s)}${en}`, `colorbalance=gs=${q(0.03 * s)}:gm=${q(0.05 * s)}:bm=${q(0.03 * s)}${en}`,
				`noise=alls=${Math.max(1, Math.round(16 * s))}:allf=t+u:all_seed=29${en}`, `drawgrid=x=iw*3:y=0:w=iw*8:h=${Math.max(3, Math.round(4 * k))}:t=${Math.max(1, Math.round(k))}:c=black@${q(0.18 * s)}${en}`);
		} else if (g.look === "phone_frame") {
			const r = phoneScreen(W, H, g.layer.scale, even);
			frame = g.layer.background === "blur"
				? `split=2[lyA][lyB];[lyB]scale=${even(W / 8)}:${even(H / 8)},gblur=sigma=3,scale=${W}:${H}:flags=bilinear[lyBg];[lyA]scale=${r.w}:${r.h}:flags=bicubic[lyFg];[lyBg][lyFg]overlay=${r.x}:${r.y}`
				: `scale=${r.w}:${r.h}:flags=bicubic,pad=${W}:${H}:${r.x}:${r.y}:color=0x${g.layer.background.slice(1)}`;
		}
	}
	return { color, frame };
}

/** The drawn part of each layer row, as an on-screen element of type "hud" (overlay-hud.mjs) over the row's frames. */
export function layerOverlays(grades) {
	return (grades ?? []).filter((g) => g.layer).map((g) => ({
		id: `ly${g.id}`, type: "hud", cue: `f:${g.startFrame}`, startFrame: g.startFrame, endFrame: g.endFrame, durationFrames: g.endFrame - g.startFrame,
		position: null, props: { kind: g.look, ...g.layer },
	}));
}
