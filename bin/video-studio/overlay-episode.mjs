// Draws an episode's on-screen layer: reads timeline.overlays, renders the frames (cached by content hash) into
// out/overlays/ and writes the manifest the master reads. Run by video_render_clips.
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { aspectDimensions, ensureEpisodeDirs, finalResolution, readEpisode, RESOLUTIONS } from "./episode.mjs";
import { writeJsonAtomic } from "./episode-io.mjs";
import { flatOverlays, overlayHash, overlayManifestPath } from "./overlay-composite.mjs";
import { activeRuns } from "./overlay-cues.mjs";
import { renderOverlayRuns } from "./overlay-render.mjs";

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** The size to draw at: the one asked, else the rendered clips' (their manifest), else the format at the final resolution. */
function overlaySize(paths, timeline, { width, height, resolution }) {
	if (width && height) return { width: even(width), height: even(height) };
	const clips = join(paths.clipsDir, "manifest.json");
	if (existsSync(clips)) {
		const first = Object.values(JSON.parse(readFileSync(clips, "utf8")).clips ?? {}).find((c) => c?.width && c?.height);
		if (first) return { width: even(first.width), height: even(first.height) };
	}
	const full = aspectDimensions(timeline.aspect || "9:16"), k = RESOLUTIONS[finalResolution(resolution)];
	return { width: even(full.width * k), height: even(full.height * k) };
}

/** Offline stand-in for the Chrome frames (mock renders): a translucent red veil over each run, drawn by ffmpeg. */
function mockOverlayRuns({ overlays, width, height, fps, outDir }) {
	return activeRuns(overlays).map((run, i) => {
		const dir = join(outDir, `run${String(i + 1).padStart(2, "0")}`), frames = run.end - run.start;
		rmSync(dir, { recursive: true, force: true });
		mkdirSync(dir, { recursive: true });
		execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=red@0.5:s=${width}x${height}:r=${fps}:d=${(frames / fps).toFixed(4)},format=rgba`, "-frames:v", String(frames), join(dir, "%05d.png")], { stdio: "pipe", timeout: execTimeoutMs(120_000) });
		return { start: run.start, end: run.end, dir, frames };
	});
}

export async function renderEpisodeOverlays({ slug, rootDir, width = null, height = null, resolution = null, force = false, mock = false } = {}) {
	const { paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);
	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const overlays = flatOverlays(timeline.overlays);
	const manifestFile = overlayManifestPath(paths);
	if (!overlays.length) {
		rmSync(dirname(manifestFile), { recursive: true, force: true });
		return { ok: true, slug: paths.slug, overlays: 0, frames: 0, cached: false };
	}
	const fps = Number(timeline.fps || 24);
	const size = overlaySize(paths, timeline, { width, height, resolution });
	const hash = overlayHash(overlays, { ...size, fps, mock });
	if (!force && existsSync(manifestFile)) {
		const old = JSON.parse(readFileSync(manifestFile, "utf8"));
		if (old.hash === hash && old.runs.every((run) => existsSync(join(run.dir, "00001.png")))) return { ok: true, slug: paths.slug, overlays: overlays.length, frames: old.runs.reduce((n, r) => n + r.frames, 0), cached: true, ...size };
	}
	const outDir = dirname(manifestFile);
	mkdirSync(outDir, { recursive: true });
	const { runs } = mock ? { runs: mockOverlayRuns({ overlays, ...size, fps, outDir }) } : await renderOverlayRuns({ overlays, ...size, fps, outDir, slug: paths.slug });
	writeJsonAtomic(manifestFile, { schema: "cozyclay.overlay-frames.v1", hash, ...size, fps, mock, runs });
	return { ok: true, slug: paths.slug, overlays: overlays.length, frames: runs.reduce((n, r) => n + r.frames, 0), runs: runs.length, cached: false, ...size, dir: outDir };
}
