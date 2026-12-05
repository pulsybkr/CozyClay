// Per-shot 3D Toon clip renderer (headless CozyClay Studio -> PNG frames -> H.264 MP4) with content-hash caching.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readProjectDocument } from "../../src/project.js";
import { aspectDimensions, ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { openHeadlessStudio } from "./headless-studio.mjs";
import { syncEpisodeScene } from "./sync-scene.mjs";

function lerp(a, b, t) { return a + (b - a) * t; }

function sampleFraming(shotRow, frame) {
	const keys = Array.isArray(shotRow?.cameraKeys) ? shotRow.cameraKeys : [];
	if (!keys.length) return { pos: { x: 0, y: 1.5, z: 3.2 }, yaw: 0, pitch: -0.06, fovDeg: 42 };
	if (keys.length === 1 || frame <= keys[0].frame) return keys[0].framing;
	const last = keys[keys.length - 1];
	if (frame >= last.frame) return last.framing;
	for (let i = 1; i < keys.length; i += 1) {
		const a = keys[i - 1], b = keys[i];
		if (frame <= b.frame) {
			const t = (frame - a.frame) / Math.max(1, b.frame - a.frame);
			return {
				pos: { x: lerp(a.framing.pos.x, b.framing.pos.x, t), y: lerp(a.framing.pos.y, b.framing.pos.y, t), z: lerp(a.framing.pos.z, b.framing.pos.z, t) },
				yaw: lerp(a.framing.yaw, b.framing.yaw, t),
				pitch: lerp(a.framing.pitch, b.framing.pitch, t),
				rollDeg: lerp(a.framing.rollDeg ?? 0, b.framing.rollDeg ?? 0, t),
				fovDeg: lerp(a.framing.fovDeg, b.framing.fovDeg, t),
			};
		}
	}
	return last.framing;
}

function clipHash(scene, shotRow, output, fps, mock) {
	return createHash("sha256").update(JSON.stringify({
		objects: scene.objects ?? [],
		stage: scene.stage ?? {},
		cameraKeys: shotRow?.cameraKeys ?? [],
		startFrame: shotRow?.startFrame ?? 0,
		endFrame: shotRow?.endFrame ?? 0,
		output,
		fps,
		mock,
	})).digest("hex").slice(0, 16);
}

function encodePngSequence(framesDir, outMp4, fps) {
	execFileSync("ffmpeg", [
		"-y", "-v", "error",
		"-framerate", String(fps),
		"-i", join(framesDir, "f_%05d.png"),
		"-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
		"-pix_fmt", "yuv420p", "-movflags", "+faststart",
		outMp4,
	], { stdio: "pipe" });
}

function renderMockClip(outMp4, { width, height, fps, frameCount, shotId }) {
	const durSec = (frameCount / fps).toFixed(4);
	const hue = (shotId.split("").reduce((a, c) => a + c.charCodeAt(0), 0) * 37) % 360;
	execFileSync("ffmpeg", [
		"-y", "-v", "error",
		"-f", "lavfi", "-i", `testsrc2=size=${width}x${height}:rate=${fps}:duration=${durSec}`,
		"-vf", `hue=h=${hue}`,
		"-frames:v", String(frameCount),
		"-c:v", "libx264", "-preset", "ultrafast", "-crf", "22",
		"-pix_fmt", "yuv420p",
		outMp4,
	], { stdio: "pipe" });
}

export async function renderEpisodeClips({
	slug,
	rootDir,
	shots = null,
	scale = 1.0,
	force = false,
	mock = false,
	studioUrl = null,
} = {}) {
	const { paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);
	if (!existsSync(paths.projectFile)) syncEpisodeScene({ slug, rootDir });

	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const projectRaw = readFileSync(paths.projectFile, "utf8");
	const parsed = readProjectDocument(projectRaw);
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}).`);

	const fps = Number(timeline.fps || 24);
	const full = aspectDimensions(timeline.aspect || "9:16");
	const clampScale = Math.max(0.25, Math.min(1, Number(scale) || 1.0));
	// H.264 yuv420p requires even width and height.
	const even = (n) => Math.max(2, Math.round(n / 2) * 2);
	const output = { width: even(full.width * clampScale), height: even(full.height * clampScale) };

	const manifestPath = join(paths.clipsDir, "manifest.json");
	const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : { clips: {} };
	const wanted = Array.isArray(shots) && shots.length ? new Set(shots.map(String)) : null;

	const scenes = parsed.project.scenesDocument.scenes ?? [];
	const tasks = [];
	for (const shot of timeline.shots ?? []) {
		if (wanted && !wanted.has(shot.id)) continue;
		const scene = scenes.find((sc) => sc.id === `set-${shot.set}` || sc.id === shot.set || sc.name?.toLowerCase() === String(shot.set).toLowerCase()) ?? scenes[0];
		if (!scene) throw new Error(`No CozyClay scene found for set "${shot.set}" (shot ${shot.id}).`);
		const shotRow = (scene.shotDocument?.shots ?? []).find((s) => s.id === shot.id) ?? { startFrame: 0, endFrame: Math.max(0, (shot.neededFrames || 24) - 1), cameraKeys: [] };
		const startF = Math.max(0, Math.round(shotRow.startFrame ?? 0));
		const endF = Math.max(startF, Math.round(shotRow.endFrame ?? (startF + (shot.neededFrames || 24) - 1)));
		const frameCount = endF - startF + 1;
		const hash = clipHash(scene, shotRow, output, fps, mock);
		const outMp4 = join(paths.clipsDir, `${shot.id}.mp4`);
		const cached = !force && existsSync(outMp4) && manifest.clips?.[shot.id]?.hash === hash;
		tasks.push({ shot, scene, shotRow, startF, endF, frameCount, hash, outMp4, cached });
	}

	const toRender = tasks.filter((t) => !t.cached);
	if (toRender.length && mock) {
		for (const task of toRender) {
			renderMockClip(task.outMp4, { width: output.width, height: output.height, fps, frameCount: task.frameCount, shotId: task.shot.id });
			manifest.clips[task.shot.id] = { hash: task.hash, frameCount: task.frameCount, width: output.width, height: output.height, fps, provider: "mock" };
		}
	} else if (toRender.length) {
		const studio = await openHeadlessStudio({ studioUrl });
		const scratch = join(tmpdir(), `cozyclay-clips-${paths.slug}-${Date.now()}`);
		mkdirSync(scratch, { recursive: true });
		try {
			await studio.openProject(projectRaw);
			let activeSceneId = null;
			for (const task of toRender) {
				if (activeSceneId !== task.scene.id) {
					await studio.switchScene(task.scene.id);
					activeSceneId = task.scene.id;
				}
				const shotDir = join(scratch, task.shot.id);
				mkdirSync(shotDir, { recursive: true });
				const captureOut = clampScale === 1 ? null : output;
				for (let idx = 0; idx < task.frameCount; idx += 1) {
					const f = task.startF + idx;
					await studio.scrub(f, 20);
					const png = await studio.captureFraming(sampleFraming(task.shotRow, f), captureOut);
					writeFileSync(join(shotDir, `f_${String(idx).padStart(5, "0")}.png`), png);
				}
				encodePngSequence(shotDir, task.outMp4, fps);
				manifest.clips[task.shot.id] = { hash: task.hash, frameCount: task.frameCount, width: output.width, height: output.height, fps, provider: "cozyclay-headless" };
			}
		} finally {
			await studio.close();
			rmSync(scratch, { recursive: true, force: true });
		}
	}

	writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
	return {
		ok: true,
		slug: paths.slug,
		clipsDir: paths.clipsDir,
		width: output.width,
		height: output.height,
		fps,
		rendered: toRender.length,
		cached: tasks.length - toRender.length,
		clips: tasks.map((t) => ({ shot: t.shot.id, set: t.shot.set, frameCount: t.frameCount, path: t.outMp4, cached: t.cached })),
	};
}
