// The master's side of the on-screen layer: the dark base of a pure-graphics shot, and the ffmpeg inputs and filter that
// lay the rendered overlay frames over the concatenated edit (before the ASS subtitles). Node builtins only.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isGraphicKind } from "./overlay-cues.mjs";
import { PAL } from "./overlay-svg.mjs";

const OVERLAY_FRAMES_VERSION = 1;
export const overlayManifestPath = (paths) => join(paths.outDir, "overlays", "manifest.json");
export const isGraphicSegment = (seg) => isGraphicKind(seg?.kind);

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
	const overlays = timeline.overlays ?? [];
	if (!overlays.length) return null;
	const file = overlayManifestPath(paths);
	if (!existsSync(file)) throw new Error(`Overlay frames missing for "${paths.slug}" (${overlays.length} overlays planned). Run video_render_clips (or video_overlays) first.`);
	const manifest = JSON.parse(readFileSync(file, "utf8"));
	if (manifest.hash !== overlayHash(overlays, manifest)) throw new Error(`Overlay frames are out of date for "${paths.slug}": the overlays changed after they were drawn. Run video_render_clips (or video_overlays) again.`);
	return manifest;
}

/**
 * ffmpeg args (inputs, filter graph, output map) that read the concat list, lay each overlay run over it at its start
 * time and finish with `finalFilter` (the ASS burn, or "null"). The caller adds the encoder args and the output file.
 * Frames drawn at another size than the master's are scaled to it.
 */
export function overlayEditArgs({ concatList, manifest, width, height, fps, finalFilter = "null" }) {
	const inputs = ["-f", "concat", "-safe", "0", "-i", concatList];
	const chains = [];
	let last = "0:v";
	manifest.runs.forEach((run, i) => {
		inputs.push("-framerate", String(fps), "-start_number", "1", "-i", join(run.dir, "%05d.png"));
		const scale = manifest.width !== width || manifest.height !== height ? `scale=${width}:${height}:flags=bicubic,` : "";
		chains.push(`[${i + 1}:v]format=rgba,${scale}setpts=PTS+${(run.start / fps).toFixed(5)}/TB[o${i}]`);
		chains.push(`[${last}][o${i}]overlay=format=auto:eof_action=pass:repeatlast=0[v${i}]`);
		last = `v${i}`;
	});
	chains.push(`[${last}]${finalFilter}[vout]`);
	return [...inputs, "-filter_complex", chains.join(";"), "-map", "[vout]"];
}
