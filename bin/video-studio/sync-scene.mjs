// Sync timeline.json sets & shots into CozyClay's native .cclayproject document (9:16 or 16:9).
import { existsSync, readFileSync } from "node:fs";
import { withEpisodeLockSync, writeJsonAtomic } from "./episode-io.mjs";
import { createProjectDocument, readProjectDocument } from "../../src/project.js";
import { createCharacterEntry, createScene, createSceneStage, NEW_CHARACTER_MODEL, SCENES_VERSION } from "../../src/scenes.js";
import { FRAMING_PIVOT_Y } from "../../src/shot.js";
import { ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { frameShotCamera } from "./shot-camera.mjs";
import { computeShotFraming } from "./framing.mjs";
import { focusCameraKeys, wallBoxes } from "./focus.mjs";
import { measureSceneMeshes } from "./mesh-geometry.mjs";
import { isCharacterShot } from "./shot-kind.mjs";
import { applyScenePresenceVis } from "./presence-vis.mjs";
import { guardSceneLights } from "./light-guard.mjs";

export { computeShotFraming };

/**
 * The episode a project belongs to, kept in the project's workspace envelope: the one top-level field the Studio carries
 * through open and export unchanged (project.js reads it as is, the Studio spreads it over its default layout and writes it
 * back). The live bridge refuses to save a Studio export that names another episode (video-studio-live-bridge.mjs).
 */
export const EPISODE_MARK = "videoEpisode";

/** The facing several people share: the mean of their yaws as directions (two facing each other give their side). */
function meanFacing(characters) {
	const sx = characters.reduce((s, c) => s + Math.sin(((Number(c.rot) || 0) * Math.PI) / 180), 0);
	const cz = characters.reduce((s, c) => s + Math.cos(((Number(c.rot) || 0) * Math.PI) / 180), 0);
	if (Math.hypot(sx, cz) < 1e-3) return ((Number(characters[0]?.rot) || 0) + 90) % 360;
	return (Math.atan2(sx, cz) * 180) / Math.PI;
}

function sceneTarget(scene, subjectHint = null) {
	const visible = (scene.stage?.characters ?? []).filter((c) => !c.hidden);
	if (!visible.length) return { target: { x: 0, y: FRAMING_PIVOT_Y, z: 0 }, groupSpan: 0, facingDeg: 0 };
	const hint = String(subjectHint || "").trim().toLowerCase();
	const named = hint ? visible.find((c) => c.id.toLowerCase() === hint || String(c.subject || "").toLowerCase().includes(hint)) : null;
	if (named) {
		return { target: { x: Number(named.x) || 0, y: FRAMING_PIVOT_Y * (Number(named.scale) || 1), z: Number(named.z) || 0 }, groupSpan: 0, facingDeg: Number(named.rot) || 0 };
	}
	const xs = visible.map((c) => Number(c.x) || 0);
	const zs = visible.map((c) => Number(c.z) || 0);
	const ys = visible.map((c) => FRAMING_PIVOT_Y * (Number(c.scale) || 1));
	const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
	const span = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
	return { target: { x: avg(xs), y: avg(ys), z: avg(zs) }, groupSpan: span, facingDeg: meanFacing(visible) };
}

function syncShotsForScene(scene, setShots, { aspect, resetCameras, notes = [] }) {
	const existingShots = new Map();
	for (const s of scene.shotDocument?.shots ?? []) {
		if (s?.id) existingShots.set(s.id, s);
	}
	let cursor = 0;
	const syncedShots = [];

	for (const shot of setShots) {
		const len = Math.max(12, Math.round(shot.neededFrames || 48));
		const startFrame = cursor;
		const endFrame = cursor + len - 1;
		cursor = endFrame + 1;

		const prev = existingShots.get(shot.id);
		const what = shot.action || (isCharacterShot(shot) ? null : shot.focus);
		const label = what ? `${shot.id} — ${what}` : shot.id;
		let cameraKeys;
		if (!resetCameras && Array.isArray(prev?.cameraKeys) && prev.cameraKeys.length > 0) {
			const delta = startFrame - (prev.startFrame ?? 0);
			cameraKeys = prev.cameraKeys.map((k, idx) => ({
				...k,
				frame: idx === 0 ? startFrame : idx === prev.cameraKeys.length - 1 ? endFrame : Math.max(startFrame, Math.min(endFrame, Math.round((k.frame ?? 0) + delta))),
			}));
		} else {
			const report = {};
			cameraKeys = focusCameraKeys(scene, shot, { startFrame, endFrame, aspect, report });
			notes.push(...(report.notes ?? []).map((n) => `${shot.id}: ${n}`));
		}
		if (!cameraKeys && isCharacterShot(shot) && shot.direction?.camera && !shot.direction.camera.locked) {
			const auto = frameShotCamera(scene, { shot, row: { id: shot.id, startFrame, endFrame }, quick: true });
			cameraKeys = auto.keys;
			if (auto.blocked) notes.push(`${shot.id} · check the view past ${auto.blocked.name || auto.blocked.id} after staging`);
		}
		if (!cameraKeys) {
			const { target, groupSpan, facingDeg } = sceneTarget(scene, shot.subject);
			const { start, end, mid = [] } = computeShotFraming({ size: shot.size, view: shot.view, move: shot.move, target, aspect, groupSpan, facingDeg, obstacles: wallBoxes(scene), frames: len, seed: shot.id });
			cameraKeys = [{ frame: startFrame, framing: start }];
			for (const m of mid) {
				const frame = startFrame + Math.round(m.t * (len - 1));
				if (frame > cameraKeys.at(-1).frame && frame < endFrame) cameraKeys.push({ frame, framing: m.framing });
			}
			if (cameraKeys.length > 1 || start !== end) cameraKeys.push({ frame: endFrame, framing: end });
		}

		syncedShots.push({
			...(prev ?? {}),
			id: shot.id,
			name: label,
			startFrame,
			endFrame,
			camera: prev?.camera ?? { mode: "keys" },
			cameraKeys,
		});
	}

	scene.shotDocument = {
		version: 4,
		frameCount: Math.max(24, cursor),
		waypoints: Array.isArray(scene.shotDocument?.waypoints) ? scene.shotDocument.waypoints : [],
		shots: syncedShots,
	};
	return syncedShots;
}

export function syncEpisodeScene({ slug, rootDir, resetCameras = false, seedCast = true } = {}) {
	const { paths } = readEpisode(slug, { rootDir });
	return withEpisodeLockSync(paths, () => {
		const { episode } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) {
		throw new Error(`Timeline missing for "${paths.slug}". Run plan first (${paths.timelineFile}).`);
	}
	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));

	let existingProject = null;
	if (existsSync(paths.projectFile)) {
		const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
		if (parsed.ok) existingProject = parsed.project;
	}

	const existingScenes = Array.isArray(existingProject?.scenesDocument?.scenes) ? existingProject.scenesDocument.scenes : [];
	const byId = new Map(existingScenes.map((s) => [s.id, s]));
	const byName = new Map(existingScenes.map((s) => [String(s.name || "").toLowerCase(), s]));

	const setOrder = [];
	const shotsBySet = new Map();
	for (const setId of Object.keys(timeline.sets ?? {})) {
		if (!shotsBySet.has(setId)) { shotsBySet.set(setId, []); setOrder.push(setId); }
	}
	for (const shot of timeline.shots ?? []) {
		const setId = String(shot.set || episode.defaultSet || "main");
		if (!shotsBySet.has(setId)) { shotsBySet.set(setId, []); setOrder.push(setId); }
		shotsBySet.get(setId).push(shot);
	}
	if (!setOrder.length) {
		const fallback = String(episode.defaultSet || "main");
		setOrder.push(fallback);
		shotsBySet.set(fallback, []);
	}

	const syncedScenes = [];
	const usedIds = new Set();
	const summarySets = [];
	const lightWarnings = [], focusNotes = [];

	for (const setId of setOrder) {
		const setMeta = timeline.sets?.[setId] ?? {};
		const sceneId = `set-${setId}`;
		const existing = byId.get(sceneId) ?? byName.get(setId.toLowerCase()) ?? null;
		const scene = existing ? structuredClone(existing) : createScene(setMeta.name || setId, syncedScenes);
		measureSceneMeshes([scene], existingProject?.assets);
		scene.id = existing?.id || sceneId;
		scene.name = setMeta.name || existing?.name || setId;
		scene.stage = createSceneStage({
			...(scene.stage ?? {}),
			shotAspect: timeline.aspect || "9:16",
			...(setMeta.environment && !scene.stage?.environment ? { environment: String(setMeta.environment) } : {}),
			...(setMeta.style && !scene.stage?.style ? { style: String(setMeta.style) } : {}),
		});
		if (!existing && seedCast && !scene.stage.characters.length && (!(shotsBySet.get(setId) ?? []).length || (shotsBySet.get(setId) ?? []).some(isCharacterShot))) {
			scene.stage.characters = [createCharacterEntry({ id: "char-a", model: NEW_CHARACTER_MODEL, x: 0, z: 0, rot: 0 }, 0)];
		}

		const setShots = shotsBySet.get(setId) ?? [];
		// resetCameras: true seeds every set's cameras again; a list of set or scene ids seeds only those (video_dress_set
		// refits the set it dressed without undoing the framing of the others)
		const reset = resetCameras === true || (Array.isArray(resetCameras) && (resetCameras.includes(scene.id) || resetCameras.includes(setId)));
		const syncedShots = syncShotsForScene(scene, setShots, { aspect: timeline.aspect || "9:16", resetCameras: reset, notes: focusNotes });
		applyScenePresenceVis(timeline, scene);
		lightWarnings.push(...guardSceneLights(scene));
		syncedScenes.push(scene);
		usedIds.add(scene.id);
		summarySets.push({
			setId, sceneId: scene.id, name: scene.name, aspect: scene.stage.shotAspect,
			shotCount: syncedShots.length, frameCount: scene.shotDocument.frameCount,
			objectCount: scene.objects?.length ?? 0, characterCount: scene.stage.characters.length, created: !existing,
		});
	}

	for (const extra of existingScenes) {
		if (!usedIds.has(extra.id)) syncedScenes.push(structuredClone(extra));
	}

	const projectDoc = createProjectDocument({
		scenesDocument: { version: SCENES_VERSION, activeSceneId: syncedScenes[0]?.id ?? null, scenes: syncedScenes },
		workspaceLayout: { ...(existingProject?.workspaceLayout ?? {}), [EPISODE_MARK]: paths.slug },
		name: episode.title || paths.slug,
		castStyle: existingProject?.castStyle,
		assets: existingProject?.assets ?? [],
		savedAt: Date.now(),
		workflow: existingProject?.workflow,
	});
	writeJsonAtomic(paths.projectFile, projectDoc);
	return { ok: true, slug: paths.slug, projectFile: paths.projectFile, aspect: timeline.aspect, sets: summarySets, totalShots: timeline.shots.length, ...(lightWarnings.length ? { warnings: lightWarnings } : {}), ...(focusNotes.length ? { focusNotes } : {}) };
	});
}
