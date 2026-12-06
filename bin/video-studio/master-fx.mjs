// What the master does to each segment (cuts, reverse, looks, grades, fx, the edges of the transitions) and to the whole
// picture (the film finish). The effect filters themselves are in fx-filters.mjs, the colour looks in fx-grades.mjs.
// Every segment keeps its exact frame count, so the voice stays on its words whatever the effects do.
import { effectFilters } from "./fx-filters.mjs";
import { FINISH_DEFAULT, FX_TYPES } from "./fx-spec.mjs";
import { GRADE_LOOKS } from "./fx-grades.mjs";
import { overlayChains } from "./overlay-composite.mjs";

// a soft edge: 0.45 rad at the default 0.5, 0.7 at 1 (ffmpeg's own PI/5 is 0.63); a larger angle is a darker edge
const vignetteOf = (finish) => `vignette=angle=${q(0.2 + 0.5 * finish.vignette)}`;

const LOOK_FILTERS = Object.freeze({
	flash_warm: "eq=saturation=1.18:contrast=1.06,colorbalance=rs=0.06:gs=0.02:bs=-0.05",
	noir: "hue=s=0,eq=contrast=1.22:brightness=-0.03",
	cool_tint: "colorbalance=rs=-0.05:gs=0.01:bs=0.08",
	vignette: "vignette=PI/4",
});

const q = (n) => Number(Number(n).toFixed(4));
const edgeStrength = { glitch: FX_TYPES.glitch[1], vhs: FX_TYPES.vhs[1] };

/** The fx, transition edges and grades that touch `seg`, as items on the segment's own clock (seconds). */
function segmentItems(seg, timeline, fps) {
	const D = seg.durationFrames / fps;
	const items = [], grades = [];
	for (const f of timeline.fx ?? []) {
		if (f.frame < seg.startFrame || f.frame >= seg.endFrame) continue;
		const a = (f.frame - seg.startFrame) / fps;
		items.push({ type: f.type, a, b: Math.min(D, a + Math.max(1, f.durationFrames || 2) / fps), strength: f.strength ?? FX_TYPES[f.type]?.[1], rate: f.rate, color: f.color });
	}
	for (const t of timeline.transitions ?? []) {
		for (const side of ["out", "in"]) {
			const frames = side === "out" ? t.framesOut : t.framesIn;
			if ((side === "out" ? t.from : t.to) !== seg.id || !frames) continue;
			const [a, b] = side === "out" ? [D - frames / fps, D] : [0, frames / fps];
			const type = t.kind;
			items.push({ type, side, a, b, dir: t.dir, color: t.color, strength: type === "flash" ? 1 : edgeStrength[type] ?? 1 });
		}
	}
	for (const g of timeline.grades ?? []) {
		const lo = Math.max(g.startFrame, seg.startFrame), hi = Math.min(g.endFrame, seg.endFrame);
		if (hi <= lo) continue;
		grades.push({ look: GRADE_LOOKS[g.look]?.(g.strength ?? 1), a: (lo - seg.startFrame) / fps, b: (hi - seg.startFrame) / fps });
	}
	return { items, grades, D };
}

export function buildSegmentFilters(seg, timeline, { width, height, fps }) {
	const vf = [
		`trim=start=${Number(seg.fromSec || 0).toFixed(4)}:duration=${Number(seg.durationSec).toFixed(4)}`,
		"setpts=PTS-STARTPTS",
		`fps=${fps}`,
		`scale=${width}:${height}:force_original_aspect_ratio=decrease`,
		`pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`,
		"setsar=1",
	];
	if (seg.reverse) vf.push("reverse", "setpts=PTS-STARTPTS");
	const { items, grades, D } = segmentItems(seg, timeline, fps);
	const fxf = effectFilters(items.concat(grades.filter((g) => g.look?.jitter > 0).map((g) => ({ type: "jitter", a: g.a, b: g.b, strength: g.look.jitter }))), { width, height, fps, durationSec: D, frames: seg.durationFrames });
	vf.push(...fxf.time);
	if (seg.look && LOOK_FILTERS[seg.look]) vf.push(LOOK_FILTERS[seg.look]);
	for (const g of grades) {
		if (g.look) vf.push(...g.look.filters(g.a < 0.001 && g.b > D - 0.001 ? "" : `:enable='between(t,${q(g.a)},${q(g.b)})'`));
	}
	vf.push(...fxf.cam, ...fxf.color, ...fxf.post);
	return vf.join(",");
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const assFilter = (file) => `ass='${String(file).replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'")}'`;

/**
 * The ffmpeg arguments of the pass that joins the segments: the film finish (a soft vignette and a fine grain that changes on
 * twos, drawn at 1080 and scaled so it looks the same at any resolution) under the burned captions; null parts when neither is wanted.
 * Returns { input, output } to put after the concat input.
 */
export const finishOf = (timeline) => (timeline.finish === undefined ? FINISH_DEFAULT : timeline.finish);

export function joinPass(timeline, { width, height, fps, durationSec, subtitlesFile = null, overlays = null }) {
	const finish = finishOf(timeline);
	if (!finish && !subtitlesFile && !overlays) return { input: [], output: ["-c:v", "copy"] };
	const encode = ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"];
	const tail = subtitlesFile ? assFilter(subtitlesFile) : "null";
	if (!(finish?.grain > 0) && !overlays) return { input: [], output: ["-vf", [finish?.vignette > 0 ? vignetteOf(finish) : null, tail].filter(Boolean).join(","), ...encode] };
	// the 3D picture takes the finish (vignette, grain), the on-screen layer lies over it untouched, the captions last
	const input = [], graph = [`[0:v]${[finish?.vignette > 0 ? vignetteOf(finish) : null, "format=yuv420p"].filter(Boolean).join(",")}[f0]`];
	let last = "f0";
	if (finish?.grain > 0) {
		const k = 1080 / Math.min(width, height);
		input.push("-f", "lavfi", "-i", `color=c=gray:s=${even(width * k)}x${even(height * k)}:r=${fps / 2}:d=${q(durationSec + 2)},noise=alls=45:allf=t+u:all_seed=11,scale=${width}:${height}:flags=bilinear,format=yuv420p,fps=${fps}`);
		graph.push(`[f0][1:v]blend=all_mode=softlight:all_opacity=${q(0.18 * finish.grain)}:shortest=1[f1]`);
		last = "f1";
	}
	if (overlays) {
		const layer = overlayChains(overlays, { width, height, fps, first: 1 + (finish?.grain > 0 ? 1 : 0), from: last });
		input.push(...layer.inputs);
		graph.push(...layer.chains);
		last = layer.last;
	}
	graph.push(`[${last}]${tail}[v]`);
	return { input, output: ["-filter_complex", graph.join(";"), "-map", "[v]", ...encode] };
}
