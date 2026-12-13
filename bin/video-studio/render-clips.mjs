// Per-shot 3D Toon clip renderer (headless CozyClay Studio -> PNG frames -> H.264 MP4) with content-hash caching.
import { renderPoseWarnings } from "./feet-check.mjs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { makeSlugTmpDir, withEpisodeLockSync, writeJsonAtomic } from "./episode-io.mjs";
import { readProjectDocument } from "../../src/project.js";
import { aspectDimensions, ensureEpisodeDirs, finalResolution, readEpisode, RESOLUTIONS } from "./episode.mjs";
import { openHeadlessStudio } from "./headless-studio.mjs";
import { syncEpisodeScene } from "./sync-scene.mjs";
import { renderClipTasks } from "./clip-frames.mjs";
import { holdRestPoses } from "./hold-pose.mjs";
import { guardProjectLights } from "./light-guard.mjs";
import { remoteRenderMode, renderOnModal } from "./render-remote.mjs";
import { renderEpisodeOverlays } from "./overlay-episode.mjs";
import { applyScreenFeeds } from "./screen-feed.mjs";
import { restorePlannedMoves } from "./move-restore.mjs";
import { createAbortError, execTimeoutMs } from "./process-guard.mjs";
import { BT709_ENCODE_ARGS, BT709_VF } from "./bt709.mjs";
import { phaseJournal } from "../agent/video-journal.mjs";
import { finishLookExpr, resolveLine } from "./finish-look.mjs";

// a set's objects and stage serialized once, not once per shot (a long episode has hundreds of shots over a few dozen scenes)
const sceneJson = new WeakMap();
const sceneBase = (scene) => {
	if (!sceneJson.has(scene)) sceneJson.set(scene, createHash("sha256").update(JSON.stringify({ objects: scene.objects ?? [], stage: scene.stage ?? {} })).digest("hex"));
	return sceneJson.get(scene);
};

// What the Studio draws for the same scene and shot. Raise it when a change of the drawing alone (no project field moves)
// would make an old clip wrong, so the cache renders every clip again: 2 = the figures' hair and clothes swing
// (vrm-springs.js), in a light breath of air unless the set says wind 0; 3 = hair held within 40° and 2 m/s on a sudden move;
// 5 = bounded skinned hair chains plus hand IK, held props, hand poses, and forearm twist cleanup;
// 6 = VRM leg grounding and 2-bone leg IK for seated and kneeling postures (src/figure-leg-ik.js);
// 7 = per-shot character visibility tracks from shots[].present (src/motion-v4/track/codec.js, vroid-skin.jsx).
// 8 = adaptive VRM grasp, reach, body and facial animation.
export const CLIP_RENDER_VERSION = 8;

export function clipHash(scene, shotRow, output, fps, mock, version = CLIP_RENDER_VERSION, occlusion = false, line = "color") {
	return createHash("sha256").update(JSON.stringify({
		version,
		scene: sceneBase(scene),
		cameraKeys: shotRow?.cameraKeys ?? [],
		startFrame: shotRow?.startFrame ?? 0,
		endFrame: shotRow?.endFrame ?? 0,
		output,
		fps,
		mock,
		...(occlusion ? { occlusion: true } : {}),
		line, // finish-look.mjs: a new line style renders the clip again
	})).digest("hex").slice(0, 16);
}

const resolveOcclusion = (asked, episode, env = process.env) => (
	typeof asked === "boolean" ? asked
		: typeof episode?.occlusion === "boolean" ? episode.occlusion
			: env.COZYCLAY_VIDEO_OCCLUSION === "1"
);

// The episode journal's phases of a local render, per clip (journal.mjs): a Studio whose calls are timed as they pass
// (the scene switch, the frame capture: scrub, camera, screenshot); the rest of a clip's time is writing its frames and
// encoding them (clip-frames.mjs renderClipTasks).
const CAPTURE = new Set(["scrub", "captureFraming", "evaluate"]);
function timedStudio(studio, spent) {
	return new Proxy(studio, {
		get(target, key) {
			const value = Reflect.get(target, key);
			if (typeof value !== "function") return value;
			if (key !== "switchScene" && !CAPTURE.has(key)) return value.bind(target);
			return async (...args) => {
				const start = Date.now();
				try { return await value.apply(target, args); } finally { spent[key === "switchScene" ? "switch" : "capture"] += Date.now() - start; }
			};
		},
	});
}

function renderMockClip(outMp4, { width, height, fps, frameCount, shotId }) {
	const durSec = (frameCount / fps).toFixed(4);
	const hue = (shotId.split("").reduce((a, c) => a + c.charCodeAt(0), 0) * 37) % 360;
	execFileSync("ffmpeg", [
		"-y", "-v", "error",
		"-f", "lavfi", "-i", `testsrc2=size=${width}x${height}:rate=${fps}:duration=${durSec}`,
		"-vf", `hue=h=${hue},${BT709_VF}`,
		"-frames:v", String(frameCount),
		"-c:v", "libx264", "-preset", "ultrafast", "-crf", "22",
		"-pix_fmt", "yuv420p", ...BT709_ENCODE_ARGS,
		outMp4,
	], { stdio: "pipe", timeout: execTimeoutMs(120_000) });
}

export async function renderEpisodeClips({
	slug,
	rootDir,
	shots = null,
	scale = 1.0,
	resolution = null,
	force = false,
	mock = false,
	occlusion = null,
	line = null,
	studioUrl = null,
	renderMode = null,
	signal = null,
	onProgress = null,
	journal = null,
	openStudio = openHeadlessStudio,
	onModal = renderOnModal,
} = {}) {
	// journal: { surface } of the caller for the episode journal's phases (default: the agent's scope, else "mcp");
	// openStudio, onModal: the headless Studio and the cloud render (a test gives its own)
	let mark = Date.now();
	const lap = () => { const at = Date.now(), ms = at - mark; mark = at; return ms; };
	const { episode, paths } = readEpisode(slug, { rootDir });
	const useOcclusion = resolveOcclusion(occlusion, episode), useLine = resolveLine(line, episode);
	const phase = phaseJournal({ rootDir, slug: paths.slug, tool: "video_render_clips", surface: journal?.surface });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);
	if (!existsSync(paths.projectFile)) syncEpisodeScene({ slug, rootDir });

	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	let projectRaw = readFileSync(paths.projectFile, "utf8");
	// a character at rest (the T) holds its last pose through the shots nobody animated (hold-pose.mjs)
	const held = JSON.parse(projectRaw), lightWarnings = guardProjectLights(held);
	// what the screen objects of the set show (overlays with `on`, screen-feed.mjs) rides the project file, as a cloud render reads it
	const fed = applyScreenFeeds(held, timeline);
	if (holdRestPoses(held) || lightWarnings.length || fed) { projectRaw = JSON.stringify(held); withEpisodeLockSync(paths, () => writeJsonAtomic(paths.projectFile, held, { indent: null })); }
	// a move the plan asked for that a reframe left still is given back here, in memory only: the file stays the one an
	// open Studio holds (move-restore.mjs). The keys change, so the clip's hash does too: no still clip is served again.
	const moves = restorePlannedMoves(held, timeline);
	if (moves.restored.length) projectRaw = JSON.stringify(moves.project);
	const parsed = readProjectDocument(projectRaw);
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}).`);

	const fps = Number(timeline.fps || 24);
	const full = aspectDimensions(timeline.aspect || "9:16");
	const clampScale = Math.max(0.25, Math.min(1, Number(scale) || 1.0));
	// H.264 yuv420p requires even width and height.
	const even = (n) => Math.max(2, Math.round(n / 2) * 2);
	// the final clips' resolution (1080p, 2k, 4k) times scale (a draft below 1): only the clips, the stills keep theirs
	const res = finalResolution(resolution), size = RESOLUTIONS[res] * clampScale;
	const output = { width: even(full.width * size), height: even(full.height * size) };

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
		const hash = clipHash(scene, shotRow, output, fps, mock, CLIP_RENDER_VERSION, useOcclusion, useLine);
		const outMp4 = join(paths.clipsDir, `${shot.id}.mp4`);
		const cached = !force && existsSync(outMp4) && manifest.clips?.[shot.id]?.hash === hash;
		tasks.push({ shot, scene, shotRow, startF, endF, frameCount, hash, outMp4, cached });
	}

	const toRender = tasks.filter((t) => !t.cached);
	const totalSteps = Math.max(1, toRender.length + 1);
	let doneSteps = 0;
	const emitProgress = (message) => { try { onProgress?.({ progress: doneSteps, total: totalSteps, message }); } catch { /* ignore */ } };
	emitProgress(`Préparation terminée (${toRender.length} plan(s) à rendre)`);
	phase("préparation (projet, poses, plans à rendre)", lap());
	const saveManifest = () => writeJsonAtomic(manifestPath, manifest);
	const effectiveMode = mock ? "mock" : (renderMode || remoteRenderMode());
	const providers = {};
	let remote = null, fallback = null;
	const poseFindings = [];
	const warnings = [...lightWarnings, ...renderPoseWarnings(toRender, emitProgress, poseFindings)];
	const recordProvider = (provider) => { providers[provider] = (providers[provider] || 0) + 1; };
	if (toRender.length && mock) {
		for (const task of toRender) {
			if (signal?.aborted) throw createAbortError(signal, "Mock clip render aborted");
			renderMockClip(task.outMp4, { width: output.width, height: output.height, fps, frameCount: task.frameCount, shotId: task.shot.id });
			phase("clip factice (ffmpeg)", lap(), task.shot.id);
			manifest.clips[task.shot.id] = { hash: task.hash, frameCount: task.frameCount, width: output.width, height: output.height, fps, provider: "mock" };
			recordProvider("mock");
			doneSteps += 1;
			emitProgress(`Clip factice ${task.shot.id} (${doneSteps}/${toRender.length})`);
			saveManifest();
		}
	} else if (toRender.length) {
		const captureOut = size === 1 ? null : output;
		const clipTasks = toRender.map((task) => ({ ...task, id: task.shot.id, sceneId: task.scene.id }));
		const made = (provider) => (task) => {
			manifest.clips[task.id] = { hash: task.hash, frameCount: task.frameCount, width: output.width, height: output.height, fps, provider, ...(useOcclusion ? { occlusion: true } : {}), ...(useLine === "classic" ? { line: "classic" } : {}) };
			recordProvider(provider);
			doneSteps += 1;
			emitProgress(`Clip ${task.id} rendu via ${provider} (${doneSteps}/${toRender.length})`);
			saveManifest();
		};
		let local = clipTasks;
		if (effectiveMode !== "local") {
			emitProgress(`Envoi de ${clipTasks.length} plan(s) sur Modal GPU`);
			remote = await onModal({ slug: paths.slug, projectFile: paths.projectFile, tasks: clipTasks, fps, captureOut, occlusion: useOcclusion, line: useLine, signal });
			phase("rendu Modal (envoi du projet, rendu sur GPU, retour des clips)", lap());
			for (const share of remote.shares ?? []) if (share?.ok && Array.isArray(share.shots)) {
				if (Number.isFinite(share.renderS)) phase("GPU : rendu de la part", share.renderS * 1000, share.shots.join("+"));
				if (Number.isFinite(share.totalS)) phase("GPU : part entière, démarrage compris", share.totalS * 1000, share.shots.join("+"));
			}
			const done = new Set(remote.done ?? []);
			clipTasks.filter((task) => done.has(task.id)).forEach(made(`modal-${process.env.COZYCLAY_MODAL_GPU || "T4"}`));
			local = clipTasks.filter((task) => !done.has(task.id));
			if (remote.aborted || signal?.aborted) {
				manifest.lastRender = { at: new Date().toISOString(), engine: "modal-aborted", remoteError: remote.error || "aborted" };
				saveManifest();
				throw createAbortError(signal, remote.error || "Modal render aborted");
			}
			if (local.length) {
				const reason = remote.error || `Modal did not return ${local.length} shot(s): ${local.map((t) => t.id).join(", ")}`;
				const code = remote.code || "MODAL_RENDER_FAILED";
				manifest.lastRender = { at: new Date().toISOString(), engine: "modal-failed", remoteError: reason };
				saveManifest();
				throw Object.assign(new Error(`Modal render failed (${local.length}/${clipTasks.length} shot(s) missing; aucun repli local silencieux, COZYCLAY_RENDER=local pour rester en local): ${reason}`), { code, remote });
			}
		}
		if (local.length) {
			if (signal?.aborted) throw createAbortError(signal, "Local clip render aborted");
			emitProgress(`Rendu local headless (${local.length} plan(s))`);
			const studio = await openStudio({ studioUrl, signal, slug: paths.slug });
			const scratch = makeSlugTmpDir(paths.slug, "clips-");
			try {
				await studio.openProject(projectRaw);
				await studio.evaluate(finishLookExpr({ occlusion: useOcclusion, line: useLine }));
				phase("ouverture du Studio headless et du projet", lap());
				const spent = { switch: 0, capture: 0 };
				const onClip = (task) => {
					made("cozyclay-headless")(task);
					const total = lap(), begun = mark - total;
					if (spent.switch) phase("changement de scène", spent.switch, task.id, begun + spent.switch);
					phase("capture des images", spent.capture, task.id, begun + spent.switch + spent.capture);
					phase("écriture des images et encodage", total - spent.switch - spent.capture, task.id);
					Object.assign(spent, { switch: 0, capture: 0 });
				};
				await renderClipTasks(timedStudio(studio, spent), local, { fps, captureOut, scratch, onClip });
			} finally {
				await studio.close();
				rmSync(scratch, { recursive: true, force: true });
			}
		}
	}

	const engine = !toRender.length ? "cached" : mock ? "mock" : fallback ? (Object.keys(providers).some((p) => p.startsWith("modal-")) ? "modal+local-fallback" : "local-fallback") : effectiveMode === "local" ? "local" : "modal";
	manifest.lastRender = { at: new Date().toISOString(), engine, providers, ...(fallback ? { fallback } : {}), ...(remote?.projectHash ? { projectHash: remote.projectHash } : {}), ...(remote?.error ? { remoteError: remote.error } : {}) };
	manifest.moves = { restored: moves.restored, skipped: moves.skipped };
	saveManifest();
	const rendered = new Set(tasks.map((t) => t.shot.id));
	lap();
	const overlays = await renderEpisodeOverlays({ slug, rootDir, ...output, mock });
	if (overlays.overlays) phase("calques à l'écran", lap());
	doneSteps = totalSteps;
	emitProgress(`Rendu terminé (${engine})`);
	return {
		ok: true,
		slug: paths.slug,
		engine,
		providers,
		...(fallback ? { fallback } : {}),
		...(poseFindings.length ? { poseFindings } : {}),
		...(warnings.length ? { warnings } : {}),
		clipsDir: paths.clipsDir,
		overlays: { count: overlays.overlays, frames: overlays.frames, cached: overlays.cached },
		resolution: res,
		width: output.width,
		height: output.height,
		fps,
		...(useOcclusion ? { occlusion: true } : {}),
		rendered: toRender.length,
		...(remote ? { remote: { ok: remote.ok, failed: remote.failed, shares: remote.shares, ...(remote.error ? { error: remote.error } : {}) } } : {}),
		cached: tasks.length - toRender.length,
		restoredMoves: moves.restored.filter((id) => rendered.has(id)),
		skippedMoves: moves.skipped.filter((s) => rendered.has(s.id)),
		clips: tasks.map((t) => ({ shot: t.shot.id, set: t.shot.set, frameCount: t.frameCount, path: t.outMp4, cached: t.cached })),
	};
}
