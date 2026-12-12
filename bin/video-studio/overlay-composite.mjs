// The master's side of the on-screen layer: the dark base of a pure-graphics shot, and the ffmpeg inputs and filter that
// lay the rendered overlay frames over the concatenated edit (before the ASS subtitles). Node builtins only.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isGraphicKind } from "./overlay-cues.mjs";
import { PAL } from "./overlay-svg.mjs";

const OVERLAY_FRAMES_VERSION = 2; // 2: readable readouts in 9:16 (lot V4), so cached frames are drawn again
export const overlayManifestPath = (paths) => join(paths.outDir, "overlays", "manifest.json");
export const isGraphicSegment = (seg) => isGraphicKind(seg?.kind);

/** The overlays laid flat over the picture: a screen with `on` is drawn on its object in the 3D clip instead (screen-feed.mjs). */
export const flatOverlays = (overlays) => (overlays ?? []).filter((ov) => !ov.on);

/** What the frames depend on: change any of it and they are drawn again. */
export function overlayHash(overlays, { width, height, fps, mock = false }) {
	return createHash("sha256").update(JSON.stringify({ v: OVERLAY_FRAMES_VERSION, overlays, width, height, fps, mock: !!mock })).digest("hex").slice(0, 16);
}

/** ffmpeg input args for the plain dark base of a graphics shot (its content is the overlays cued to it). */
export function graphicSegmentInput(seg, { width, height, fps }) {
	return ["-f", "lavfi", "-i", `color=c=0x${PAL.ground.slice(1)}:s=${width}x${height}:r=${fps}:d=${Number(seg.durationSec).toFixed(4)}`];
}

/** The rendered frames of this timeline's overlays (null when it has none); throws when they are missing or stale. */
export function loadOverlayFrames(paths, timeline) {
	const overlays = flatOverlays(timeline.overlays);
	if (!overlays.length) return null;
	const file = overlayManifestPath(paths);
	if (!existsSync(file)) throw new Error(`Overlay frames missing for "${paths.slug}" (${overlays.length} overlays planned). Run video_render_clips first.`);
	const manifest = JSON.parse(readFileSync(file, "utf8"));
	if (manifest.hash !== overlayHash(overlays, manifest)) throw new Error(`Overlay frames are out of date for "${paths.slug}": the overlays changed after they were drawn. Run video_render_clips again.`);
	return manifest;
}

/**
 * The ffmpeg inputs (numbered from `first`) and filter chains that lay each overlay run over the stream `from` at its start
 * time; `last` is the label of the result. Frames drawn at another size than the master's are scaled to it.
 */
export function overlayChains(manifest, { width, height, fps, first = 1, from = "0:v" }) {
	const inputs = [], chains = [];
	let last = from;
	manifest.runs.forEach((run, i) => {
		inputs.push("-framerate", String(fps), "-start_number", "1", "-i", join(run.dir, "%05d.png"));
		const scale = manifest.width !== width || manifest.height !== height ? `scale=${width}:${height}:flags=bicubic,` : "";
		chains.push(`[${first + i}:v]format=rgba,${scale}setpts=PTS+${(run.start / fps).toFixed(5)}/TB[o${i}]`);
		chains.push(`[${last}][o${i}]overlay=format=auto:eof_action=pass:repeatlast=0[ov${i}]`);
		last = `ov${i}`;
	});
	return { inputs, chains, last };
}

/** ffmpeg args (inputs, graph, map) that read the concat list, lay the overlays over it and end with `finalFilter`. */
export function overlayEditArgs({ concatList, manifest, width, height, fps, finalFilter = "null" }) {
	const { inputs, chains, last } = overlayChains(manifest, { width, height, fps });
	return ["-f", "concat", "-safe", "0", "-i", concatList, ...inputs, "-filter_complex", [...chains, `[${last}]${finalFilter}[vout]`].join(";"), "-map", "[vout]"];
}
