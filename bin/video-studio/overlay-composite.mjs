// The master's side of the on-screen layer: the dark base of a pure-graphics shot, and the ffmpeg inputs and filter that
// lay the rendered overlay frames over the concatenated edit (before the ASS subtitles). Node builtins only.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { basename, join } from "node:path";
import { isGraphicKind } from "./overlay-cues.mjs";
import { layerOverlays } from "./fx-layers.mjs";
import { PAL } from "./overlay-svg.mjs";
import { execTimeoutMs } from "./process-guard.mjs";

const OVERLAY_FRAMES_VERSION = 2; // 2: readable readouts in 9:16 (lot V4), so cached frames are drawn again
export const overlayManifestPath = (paths) => join(paths.outDir, "overlays", "manifest.json");
export const isGraphicSegment = (seg) => isGraphicKind(seg?.kind);

/** The overlays laid flat over the picture: a screen with `on` is drawn on its object in the 3D clip instead (screen-feed.mjs). */
export const flatOverlays = (overlays) => (overlays ?? []).filter((ov) => !ov.on);
/** What the on-screen layer draws: the flat overlays, then the readouts and phone bodies of the layer grades (fx-layers.mjs). */
export const drawnOverlays = (timeline) => [...flatOverlays(timeline.overlays), ...layerOverlays(timeline.grades)];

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
	const overlays = drawnOverlays(timeline);
	if (!overlays.length) return null;
	const file = overlayManifestPath(paths);
	if (!existsSync(file)) throw new Error(`Overlay frames missing for "${paths.slug}" (${overlays.length} overlays planned). Run video_render_clips first.`);
	const manifest = JSON.parse(readFileSync(file, "utf8"));
	if (manifest.hash !== overlayHash(overlays, manifest)) throw new Error(`Overlay frames are out of date for "${paths.slug}": the overlays changed after they were drawn. Run video_render_clips again.`);
	// the runs are read next to the manifest (an episode copied or moved keeps its absolute dirs of before)
	for (const run of manifest.runs ?? []) {
		const here = join(paths.outDir, "overlays", basename(String(run.dir ?? "")));
		if (existsSync(join(here, "00001.png"))) run.dir = here;
	}
	return manifest;
}

/** The PNG colour type of each frame of a run (IHDR byte 25: 2 RGB, 6 RGBA...), read from the first 26 bytes. */
function pngKinds(run) {
	const kinds = new Set(), head = Buffer.alloc(26);
	for (let k = 1; k <= run.frames; k += 1) {
		const file = join(run.dir, `${String(k).padStart(5, "0")}.png`);
		if (!existsSync(file)) continue;
		const fd = openSync(file, "r");
		try { kinds.add(readSync(fd, head, 0, 26, 0) === 26 ? `${head[24]}:${head[25]}` : "?"); } finally { closeSync(fd); }
	}
	return kinds;
}

/**
 * A run whose PNGs are not all of one kind (a frame with no transparent pixel is written RGB, the others RGBA) is made one
 * steady stream with alpha (FFV1 BGRA in NUT, in `dir`, at the master's size): a PNG sequence that changes kind makes ffmpeg rebuild
 * the master's whole filter graph mid-stream, and each rebuild loses the frames the overlays and the edit held
 * (ep-koiazzgg80m: 4706 frames of 4751 at a variable rate, its graphics shots dark for most of their length). A run of one
 * kind is read as it is. Returns the manifest with runs[].file where one was written.
 */
export function steadyOverlayRuns(manifest, dir, { width, height, fps }) {
	const resized = manifest.width !== width || manifest.height !== height;
	const runs = manifest.runs.map((run, i) => {
		if (pngKinds(run).size <= 1) return run;
		const file = join(dir, `overlay-run${String(i + 1).padStart(2, "0")}.nut`);
		execFileSync("ffmpeg", ["-y", "-v", "error", "-framerate", String(fps), "-start_number", "1", "-i", join(run.dir, "%05d.png"), "-vf", `format=bgra${resized ? `,scale=${width}:${height}:flags=bicubic` : ""}`, "-c:v", "ffv1", "-pix_fmt", "bgra", "-f", "nut", file], { stdio: "pipe", timeout: execTimeoutMs(300_000) });
		return { ...run, file, steady: true };
	});
	return { ...manifest, runs };
}

/**
 * The ffmpeg inputs (numbered from `first`) and filter chains that lay each overlay run over the stream `from`, its k-th
 * frame on the edit's frame start + k; `last` is the label of the result. A run made steady (runs[].file, at the master's
 * size) is read as is, else its PNGs, scaled to the master's size when drawn at another.
 */
export function overlayChains(manifest, { width, height, fps, first = 1, from = "0:v" }) {
	const inputs = [], chains = [];
	let last = from;
	manifest.runs.forEach((run, i) => {
		inputs.push(...(run.file ? ["-i", run.file] : ["-framerate", String(fps), "-start_number", "1", "-i", join(run.dir, "%05d.png")]));
		const scale = !run.file && (manifest.width !== width || manifest.height !== height) ? `scale=${width}:${height}:flags=bicubic,` : "";
		chains.push(`[${first + i}:v]format=rgba,${scale}setpts=(N+${Math.round(run.start)})/(${fps}*TB)[o${i}]`);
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
