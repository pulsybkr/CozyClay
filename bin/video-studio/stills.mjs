// Per-shot keyframe still capture (headless CozyClay 3D Toon or offline PIL mock) with content-hash caching.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { withEpisodeLockSync, writeJsonAtomic } from "./episode-io.mjs";
import { guardProjectText } from "./light-guard.mjs";
import { join } from "node:path";
import { readProjectDocument } from "../../src/project.js";
import { aspectDimensions, ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { openHeadlessStudio } from "./headless-studio.mjs";
import { requirePython } from "./preflight.mjs";
import { syncEpisodeScene } from "./sync-scene.mjs";
import { reviewEpisode } from "./visual-review.mjs";
import { shotFraming } from "./clip-frames.mjs";
import { actionMoment } from "./action-view.mjs";
import { remoteRender } from "./render-remote.mjs";
import { renderStillsOnModal } from "./modal-client.mjs";
import { finishLookExpr, resolveLine } from "./finish-look.mjs";

const STILL_SAMPLE = 0.35; // the default: a third of the way in, or the contact of the shot's action when it is measured

const MOCK_STILL_PY = `
import json, sys
from PIL import Image, ImageDraw
cfg = json.loads(sys.stdin.read())
w, h = cfg["width"], cfg["height"]
img = Image.new("RGB", (w, h), (22, 26, 36))
d = ImageDraw.Draw(img)
step = max(32, min(w, h) // 10)
for x in range(0, w, step): d.line([(x, 0), (x, h)], fill=(34, 40, 56), width=1)
for y in range(0, h, step): d.line([(0, y), (w, y)], fill=(34, 40, 56), width=1)
cx, cy = w // 2, h // 2
r = min(w, h) // 5
d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(64, 92, 138), outline=(145, 195, 255), width=3)
d.rectangle([16, 16, w - 16, h - 16], outline=(90, 110, 145), width=2)
d.text((32, 32), f"{cfg['shotId']}  [{cfg['set']}]", fill=(240, 245, 255))
d.text((32, 60), cfg["framingLabel"], fill=(170, 195, 235))
if cfg.get("action"): d.text((32, h - 56), cfg["action"][:64], fill=(220, 228, 242))
img.save(cfg["outPath"], "PNG")
`;

/** The size a still is drawn at for this aspect and scale (0.25-1 of the delivery size). */
export function stillOutput(aspect, scale = 0.5) {
	const full = aspectDimensions(aspect || "9:16");
	const k = Math.max(0.25, Math.min(1, Number(scale) || 0.5));
	return { width: Math.round(full.width * k), height: Math.round(full.height * k) };
}

/**
 * A shot's still: the frame `sample` of the way into the shot and the hash that keeps it cached (live captures reuse it).
 * With the default sample, a shot whose action has a measurable contact (the hand on its object: action-view.mjs) is
 * drawn at that contact, so the check judges the action done rather than the approach.
 */
export function stillTarget({ scene, shotRow, shot = null, output, sample = STILL_SAMPLE, mock = false, occlusion = false, line = "color" }) {
	const startF = shotRow?.startFrame ?? 0;
	const endF = shotRow?.endFrame ?? Math.max(0, (shot?.neededFrames || 24) - 1);
	const key = shot?.blocking?.frame ?? shot?.direction?.edit?.frame;
	const planned = sample === STILL_SAMPLE && shot?.direction && Number.isInteger(key)
		? Math.min(endF, startF + Math.max(0, key)) : null;
	const moment = sample === STILL_SAMPLE && shot && shotRow ? actionMoment(scene, shot, shotRow, planned) : null;
	const frame = moment ?? planned ?? Math.round(startF + (endF - startF) * sample);
	return { frame, hash: shotHash(scene, shotRow, output, frame, mock, occlusion, line) };
}

function shotHash(scene, shotRow, output, frame, mock, occlusion = false, line = "color") {
	return createHash("sha256").update(JSON.stringify({
		objects: scene.objects ?? [],
		stage: scene.stage ?? {},
		cameraKeys: shotRow?.cameraKeys ?? [],
		frame,
		output,
		mock,
		...(occlusion ? { occlusion: true } : {}),
		line, // finish-look.mjs: a new line style draws the still again
	})).digest("hex").slice(0, 16);
}

const resolveOcclusion = (asked, episode, env = process.env) => (
	typeof asked === "boolean" ? asked
		: typeof episode?.occlusion === "boolean" ? episode.occlusion
			: env.COZYCLAY_VIDEO_OCCLUSION === "1"
);

function renderMockStill({ outPath, width, height, shot }) {
	const framingLabel = [shot.size, shot.view, shot.move].filter(Boolean).join(" / ") || "default";
	requirePython(["Pillow"], { step: "mock stills" });
	execFileSync("python3", ["-c", MOCK_STILL_PY], {
		input: JSON.stringify({ outPath, width, height, shotId: shot.id, set: shot.set, framingLabel, action: shot.action || "" }),
		stdio: ["pipe", "pipe", "pipe"],
		timeout: execTimeoutMs(60_000),
	});
}

export async function renderEpisodeStills({
	slug,
	rootDir,
	shots = null, visualReview = false, autoFix = false, beforeCorrection,
	scale = 0.5,
	sample = STILL_SAMPLE,
	force = false,
	mock = false,
	occlusion = null,
	line = null,
	studioUrl = null,
	signal = null,
	onProgress = null,
	env = process.env,
	onModal = renderStillsOnModal,
	openStudio = openHeadlessStudio,
} = {}) {
	const { episode, paths } = readEpisode(slug, { rootDir });
	const useOcclusion = resolveOcclusion(occlusion, episode), useLine = resolveLine(line, episode, env);
	if (visualReview || autoFix === true) return reviewEpisode({ slug, beforeCorrection, autoFix: autoFix === true, rootDir, shots, studioUrl, signal, onProgress, mock, line: useLine, occlusion: useOcclusion, openStudio });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);
	if (!existsSync(paths.projectFile)) syncEpisodeScene({ slug, rootDir });

	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const guarded = guardProjectText(readFileSync(paths.projectFile, "utf8"));
	const projectRaw = guarded.text;
	if (guarded.changed) withEpisodeLockSync(paths, () => writeJsonAtomic(paths.projectFile, JSON.parse(projectRaw), { indent: null }));
	const parsed = readProjectDocument(projectRaw);
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}): ${paths.projectFile}`);

	const output = stillOutput(timeline.aspect, scale);
	const sampleT = Math.max(0, Math.min(1, sample != null && Number.isFinite(Number(sample)) ? Number(sample) : STILL_SAMPLE));

	const manifestPath = join(paths.stillsDir, "manifest.json");
	const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : { shots: {} };
	const wanted = Array.isArray(shots) && shots.length ? new Set(shots.map(String)) : null;

	const scenes = parsed.project.scenesDocument.scenes ?? [];
	const sceneBySet = new Map();
	for (const sc of scenes) {
		sceneBySet.set(sc.id, sc);
		if (sc.id.startsWith("set-")) sceneBySet.set(sc.id.slice(4), sc);
		if (sc.name) sceneBySet.set(sc.name.toLowerCase(), sc);
	}

	const tasks = [];
	for (const shot of timeline.shots ?? []) {
		if (wanted && !wanted.has(shot.id)) continue;
		const scene = sceneBySet.get(shot.set) ?? sceneBySet.get(`set-${shot.set}`) ?? sceneBySet.get(String(shot.set).toLowerCase()) ?? scenes[0];
		if (!scene) throw new Error(`No CozyClay scene found for set "${shot.set}" (shot ${shot.id}).`);
		const shotRow = (scene.shotDocument?.shots ?? []).find((s) => s.id === shot.id) ?? null;
		const { frame, hash } = stillTarget({ scene, shotRow, shot, output, sample: sampleT, mock, occlusion: useOcclusion, line: useLine });
		const outPath = join(paths.stillsDir, `${shot.id}.png`);
		const cached = !force && existsSync(outPath) && manifest.shots?.[shot.id]?.hash === hash;
		tasks.push({ shot, scene, shotRow, frame, hash, outPath, cached });
	}

	const toRender = tasks.filter((t) => !t.cached);
	if (toRender.length && mock) {
		for (const task of toRender) {
			renderMockStill({ outPath: task.outPath, width: output.width, height: output.height, shot: task.shot });
			manifest.shots[task.shot.id] = { hash: task.hash, frame: task.frame, width: output.width, height: output.height, provider: "mock" };
		}
	} else if (toRender.length && !studioUrl && remoteRender(env)) {
		const modalTasks = toRender.map((t) => ({ ...t, output }));
		const remote = await onModal({ slug: paths.slug, projectFile: paths.projectFile, tasks: modalTasks, occlusion: useOcclusion, line: useLine, env, signal });
		const provider = `modal-${env.COZYCLAY_MODAL_GPU || "T4"}`;
		for (const task of toRender) {
			manifest.shots[task.shot.id] = { hash: task.hash, frame: task.frame, width: output.width, height: output.height, provider, ...(useOcclusion ? { occlusion: true } : {}), ...(useLine === "classic" ? { line: "classic" } : {}) };
		}
		try { onProgress?.({ progress: toRender.length, total: toRender.length, message: `Stills Modal (${toRender.length}/${toRender.length}, ${remote.warm ? "chaud" : "froid"})` }); } catch { /* ignore */ }
	} else if (toRender.length) {
		const studio = await openStudio({ studioUrl, signal, slug: paths.slug });
		try {
			await studio.openProject(projectRaw);
			await studio.evaluate(finishLookExpr({ occlusion: useOcclusion, line: useLine }));
			let activeSceneId = null, done = 0;
			for (const task of toRender) {
				if (signal?.aborted) break;
				if (activeSceneId !== task.scene.id) {
					await studio.switchScene(task.scene.id);
					activeSceneId = task.scene.id;
				}
				await studio.scrub(task.frame);
				const png = await studio.captureFraming(await shotFraming(studio, task.shotRow, task.frame), output);
				writeFileSync(task.outPath, png);
				manifest.shots[task.shot.id] = { hash: task.hash, frame: task.frame, width: output.width, height: output.height, provider: "cozyclay-headless", ...(useOcclusion ? { occlusion: true } : {}), ...(useLine === "classic" ? { line: "classic" } : {}) };
				done += 1;
				try { onProgress?.({ progress: done, total: toRender.length, message: `Still ${task.shot.id} (${done}/${toRender.length})` }); } catch { /* ignore */ }
			}
		} finally {
			await studio.close();
		}
	}

	writeJsonAtomic(manifestPath, manifest);
	return {
		ok: true,
		slug: paths.slug,
		stillsDir: paths.stillsDir,
		width: output.width,
		height: output.height,
		rendered: toRender.length,
		cached: tasks.length - toRender.length,
		...(guarded.warnings.length ? { warnings: guarded.warnings } : {}),
		stills: tasks.map((t) => ({ shot: t.shot.id, set: t.shot.set, frame: t.frame, path: t.outPath, cached: t.cached })),
	};
}
