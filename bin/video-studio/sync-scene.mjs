// Sync timeline.json sets & shots into CozyClay's native .cclayproject document (9:16 or 16:9).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createProjectDocument, readProjectDocument } from "../../src/project.js";
import { createCharacterEntry, createScene, createSceneStage, NEW_CHARACTER_MODEL, SCENES_VERSION } from "../../src/scenes.js";
import { FRAMING_PIVOT_Y, shotAspectRatio } from "../../src/shot.js";
import { ensureEpisodeDirs, readEpisode } from "./episode.mjs";

const SIZE_DISTANCES = Object.freeze({
	EWS: { dist: 7.5, fov: 50, targetY: 0 },
	WS: { dist: 4.8, fov: 45, targetY: -0.1 },
	MWS: { dist: 3.6, fov: 42, targetY: 0 },
	MS: { dist: 2.7, fov: 40, targetY: 0.05 },
	MCU: { dist: 1.95, fov: 36, targetY: 0.18 },
	CU: { dist: 1.45, fov: 34, targetY: 0.28 },
	ECU: { dist: 0.9, fov: 28, targetY: 0.34 },
});

const VIEW_ANGLES = Object.freeze({
	front: { azDeg: 0, yOffset: 0.15 },
	front34l: { azDeg: -35, yOffset: 0.15 },
	front34r: { azDeg: 35, yOffset: 0.15 },
	sidel: { azDeg: -85, yOffset: 0.15 },
	sider: { azDeg: 85, yOffset: 0.15 },
	side: { azDeg: 75, yOffset: 0.15 },
	back: { azDeg: 180, yOffset: 0.25 },
	back34l: { azDeg: -140, yOffset: 0.2 },
	back34r: { azDeg: 140, yOffset: 0.2 },
	low: { azDeg: 15, yOffset: -0.7 },
	high: { azDeg: -20, yOffset: 1.35 },
	overhead: { azDeg: 0, yOffset: 2.8, distScale: 0.6 },
});

function lookAngles(pos, target) {
	const dx = target.x - pos.x;
	const dy = target.y - pos.y;
	const dz = target.z - pos.z;
	const horiz = Math.max(1e-5, Math.hypot(dx, dz));
	// Three.js camera looks down -Z, yaw=0 faces -Z, so yaw = atan2(-dx, -dz).
	const yaw = Math.atan2(-dx, -dz);
	const pitch = Math.atan2(dy, horiz);
	return { yaw: Number(yaw.toFixed(4)), pitch: Number(pitch.toFixed(4)) };
}

/** Derive start and end CozyClay camera framings from film vocabulary (size, view, move). */
export function computeShotFraming({ size = "MS", view = "front", move = "static", target = { x: 0, y: FRAMING_PIVOT_Y, z: 0 }, aspect = "9:16" } = {}) {
	const sizeKey = String(size || "MS").toUpperCase();
	const viewKey = String(view || "front").toLowerCase().replace(/[^a-z0-9]/g, "");
	const moveKey = String(move || "static").toLowerCase().replace(/[^a-z0-9]/g, "");
	const sz = SIZE_DISTANCES[sizeKey] ?? SIZE_DISTANCES.MS;
	const vw = VIEW_ANGLES[viewKey] ?? VIEW_ANGLES.front;

	// Portrait 9:16 has a narrower horizontal FOV, so pull back slightly on wide/medium shots.
	const aspectPull = shotAspectRatio(aspect) < 1 ? 1.18 : 1.0;
	const baseDist = sz.dist * (vw.distScale ?? 1) * aspectPull;
	const azRad = (vw.azDeg * Math.PI) / 180;
	const aim = { x: target.x, y: target.y + (sz.targetY ?? 0), z: target.z };
	const baseY = Math.max(0.35, aim.y + vw.yOffset);
	const makeFraming = (dist, azOffsetDeg, yDelta, fovDelta = 0) => {
		const a = azRad + (azOffsetDeg * Math.PI) / 180;
		const pos = {
			x: Number((aim.x + Math.sin(a) * dist).toFixed(3)),
			y: Number(Math.max(0.3, baseY + yDelta).toFixed(3)),
			z: Number((aim.z + Math.cos(a) * dist).toFixed(3)),
		};
		const { yaw, pitch } = lookAngles(pos, aim);
		return { pos, yaw, pitch, fovDeg: Number((sz.fov + fovDelta).toFixed(1)) };
	};

	const start = makeFraming(baseDist, 0, 0, 0);
	let end = start;
	if (moveKey === "push" || moveKey === "dollyin") end = makeFraming(baseDist * 0.82, 0, 0, -2);
	else if (moveKey === "pull" || moveKey === "dollyout") end = makeFraming(baseDist * 1.22, 0, 0.05, 2);
	else if (moveKey === "orbitl" || moveKey === "panl") end = makeFraming(baseDist, -18, 0, 0);
	else if (moveKey === "orbitr" || moveKey === "panr") end = makeFraming(baseDist, 18, 0, 0);
	else if (moveKey === "tiltup" || moveKey === "craneup") end = makeFraming(baseDist, 0, 0.45, 0);
	else if (moveKey === "tiltdown" || moveKey === "cranedown") end = makeFraming(baseDist, 0, -0.35, 0);
	else if (moveKey === "handheld") end = makeFraming(baseDist * 0.96, 4, 0.06, 0);
	return { start, end };
}

function sceneTarget(scene) {
	const firstChar = scene.stage?.characters?.[0];
	if (firstChar) return { x: Number(firstChar.x) || 0, y: FRAMING_PIVOT_Y * (Number(firstChar.scale) || 1), z: Number(firstChar.z) || 0 };
	return { x: 0, y: FRAMING_PIVOT_Y, z: 0 };
}

function syncShotsForScene(scene, setShots, { aspect, resetCameras }) {
	const existingShots = new Map();
	for (const s of scene.shotDocument?.shots ?? []) {
		if (s?.id) existingShots.set(s.id, s);
	}
	const target = sceneTarget(scene);
	let cursor = 0;
	const syncedShots = [];

	for (const shot of setShots) {
		const len = Math.max(12, Math.round(shot.neededFrames || 48));
		const startFrame = cursor;
		const endFrame = cursor + len - 1;
		cursor = endFrame + 1;

		const prev = existingShots.get(shot.id);
		const label = shot.action ? `${shot.id} — ${shot.action}` : shot.id;
		let cameraKeys;
		if (!resetCameras && Array.isArray(prev?.cameraKeys) && prev.cameraKeys.length > 0) {
			const delta = startFrame - (prev.startFrame ?? 0);
			cameraKeys = prev.cameraKeys.map((k, idx) => ({
				...k,
				frame: idx === 0 ? startFrame : idx === prev.cameraKeys.length - 1 ? endFrame : Math.max(startFrame, Math.min(endFrame, Math.round((k.frame ?? 0) + delta))),
			}));
		} else {
			const { start, end } = computeShotFraming({ size: shot.size, view: shot.view, move: shot.move, target, aspect });
			cameraKeys = start === end
				? [{ frame: startFrame, framing: start }]
				: [{ frame: startFrame, framing: start }, { frame: endFrame, framing: end }];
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

	const frameCount = Math.max(24, cursor);
	scene.shotDocument = {
		version: 4,
		frameCount,
		waypoints: Array.isArray(scene.shotDocument?.waypoints) ? scene.shotDocument.waypoints : [],
		shots: syncedShots,
	};
	return syncedShots;
}

export function syncEpisodeScene({ slug, rootDir, resetCameras = false, seedCast = true } = {}) {
	const { episode, paths } = readEpisode(slug, { rootDir });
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

	for (const setId of setOrder) {
		const setMeta = timeline.sets?.[setId] ?? {};
		const sceneId = `set-${setId}`;
		const existing = byId.get(sceneId) ?? byName.get(setId.toLowerCase()) ?? null;
		const scene = existing
			? structuredClone(existing)
			: createScene(setMeta.name || setId, syncedScenes);
		scene.id = existing?.id || sceneId;
		scene.name = setMeta.name || existing?.name || setId;
		scene.stage = createSceneStage({
			...(scene.stage ?? {}),
			shotAspect: timeline.aspect || "9:16",
			...(setMeta.environment && !scene.stage?.environment ? { environment: String(setMeta.environment) } : {}),
			...(setMeta.style && !scene.stage?.style ? { style: String(setMeta.style) } : {}),
		});
		if (!existing && seedCast && !scene.stage.characters.length) {
			scene.stage.characters = [createCharacterEntry({ id: "char-a", model: NEW_CHARACTER_MODEL, x: 0, z: 0, rot: 0 }, 0)];
		}

		const setShots = shotsBySet.get(setId) ?? [];
		const syncedShots = syncShotsForScene(scene, setShots, { aspect: timeline.aspect || "9:16", resetCameras });
		syncedScenes.push(scene);
		usedIds.add(scene.id);
		summarySets.push({
			setId,
			sceneId: scene.id,
			name: scene.name,
			aspect: scene.stage.shotAspect,
			shotCount: syncedShots.length,
			frameCount: scene.shotDocument.frameCount,
			objectCount: scene.objects?.length ?? 0,
			characterCount: scene.stage.characters.length,
			created: !existing,
		});
	}

	// Preserve any extra user-created scenes not in timeline.sets
	for (const extra of existingScenes) {
		if (!usedIds.has(extra.id)) syncedScenes.push(structuredClone(extra));
	}

	const scenesDocument = {
		version: SCENES_VERSION,
		activeSceneId: syncedScenes[0]?.id ?? null,
		scenes: syncedScenes,
	};
	const projectDoc = createProjectDocument({
		scenesDocument,
		workspaceLayout: existingProject?.workspaceLayout ?? null,
		name: episode.title || paths.slug,
		castStyle: existingProject?.castStyle,
		assets: existingProject?.assets ?? [],
		savedAt: Date.now(),
		workflow: existingProject?.workflow,
	});
	writeFileSync(paths.projectFile, `${JSON.stringify(projectDoc, null, 2)}\n`, "utf8");
	return {
		ok: true,
		slug: paths.slug,
		projectFile: paths.projectFile,
		aspect: timeline.aspect,
		sets: summarySets,
		totalShots: timeline.shots.length,
	};
}
