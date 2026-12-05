// Per-shot lowvis animation compiler and raw-track stitcher for CozyClay 3D Video Studio.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import xBot from "../../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { createProjectDocument, readProjectDocument } from "../../src/project.js";
import { decodeRawTrack, encodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { createCompileTool } from "../../src/lowvis/pi/compile-tool.mjs";
import { figureOf } from "../../src/lowvis/studio/figure.js";
import { studioScene } from "../../src/lowvis/studio/scene.js";
import { clipTrack, TRACK_RIG } from "../../src/lowvis/studio/take.js";
import { ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { syncEpisodeScene } from "./sync-scene.mjs";

const BONE_NAMES = xBot.bones.map((b) => b.name);
const BONE_COUNT = BONE_NAMES.length;
const REST_SKEL = { model: TRACK_RIG, names: BONE_NAMES };

function motionsDirOf(paths) {
	const dir = join(paths.dir, "motions");
	mkdirSync(dir, { recursive: true });
	return dir;
}

function loadProjectAndShot(slug, shotId, { rootDir } = {}) {
	const { episode, paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);
	if (!existsSync(paths.projectFile)) syncEpisodeScene({ slug, rootDir });
	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}): ${paths.projectFile}`);

	const shotMeta = (timeline.shots ?? []).find((s) => s.id === shotId);
	if (!shotMeta) throw new Error(`Shot "${shotId}" not found in timeline for "${paths.slug}".`);
	const scenes = parsed.project.scenesDocument.scenes ?? [];
	const scene = scenes.find((sc) => sc.id === `set-${shotMeta.set}` || sc.id === shotMeta.set || sc.name?.toLowerCase() === String(shotMeta.set).toLowerCase()) ?? scenes[0];
	if (!scene) throw new Error(`No CozyClay scene found for set "${shotMeta.set}".`);
	const shotRow = (scene.shotDocument?.shots ?? []).find((s) => s.id === shotId);
	if (!shotRow) throw new Error(`Shot "${shotId}" not synced in scene "${scene.id}". Run sync first.`);
	return { episode, paths, timeline, project: parsed.project, scene, shotMeta, shotRow };
}

/** Extract a lowvis scene description + frame budget for one shot from project.cclayproject. */
export function lowvisSceneForShot({ slug, shotId, rootDir } = {}) {
	const { scene, shotMeta, shotRow } = loadProjectAndShot(slug, shotId, { rootDir });
	const studio = studioScene({
		characters: scene.stage?.characters ?? [],
		objects: scene.objects ?? [],
		document: { activeSceneId: scene.id, scenes: [scene] },
	}, { turn: true, body: true, kinds: true });
	const frameCount = Math.max(1, (shotRow.endFrame ?? 0) - (shotRow.startFrame ?? 0) + 1);
	return {
		ok: true,
		shotId,
		set: shotMeta.set,
		sceneId: scene.id,
		startFrame: shotRow.startFrame,
		endFrame: shotRow.endFrame,
		frameCount,
		durationSec: Number((frameCount / 24).toFixed(3)),
		action: shotMeta.action ?? null,
		scene: { frames: frameCount, ...studio.scene },
		ids: studio.ids,
	};
}

function defaultRestTrack(totalFrames, character) {
	const rot = new Float32Array(totalFrames * BONE_COUNT * 4);
	const hips = new Float32Array(totalFrames * 3);
	const cx = Number(character.x) || 0;
	const cy = (Number(character.y) || 0) + 0.94;
	const cz = Number(character.z) || 0;
	for (let f = 0; f < totalFrames; f += 1) {
		hips[f * 3] = cx;
		hips[f * 3 + 1] = cy;
		hips[f * 3 + 2] = cz;
		for (let b = 0; b < BONE_COUNT; b += 1) {
			const q = b === 0 ? xBot.bones[0].worldQuat : xBot.bones[b].localQuat;
			const off = (f * BONE_COUNT + b) * 4;
			rot[off] = q[0]; rot[off + 1] = q[1]; rot[off + 2] = q[2]; rot[off + 3] = q[3];
		}
	}
	return { rot, hips };
}

/** Stitch all compiled per-shot lowvis tracks for a scene into each character's motionTake in project.cclayproject. */
export function stitchSceneMotions({ slug, sceneId, rootDir } = {}) {
	const { episode, paths } = readEpisode(slug, { rootDir });
	const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}).`);
	const project = parsed.project;
	const scene = project.scenesDocument.scenes.find((s) => s.id === sceneId);
	if (!scene) throw new Error(`Scene "${sceneId}" not found in project.`);

	const mDir = motionsDirOf(paths);
	const shots = scene.shotDocument?.shots ?? [];
	const totalFrames = Math.max(24, Number(scene.shotDocument?.frameCount) || 24);

	// Load every saved shot motion belonging to this scene.
	const shotRecords = [];
	for (const shotRow of shots) {
		const file = join(mDir, `${shotRow.id}.json`);
		if (!existsSync(file)) continue;
		shotRecords.push({ shotRow, data: JSON.parse(readFileSync(file, "utf8")) });
	}
	if (!shotRecords.length) return { ok: true, sceneId, stitchedCharacters: [] };

	const stitchedCharacters = [];
	for (const character of scene.stage?.characters ?? []) {
		const hits = shotRecords.filter((r) => Boolean(r.data.tracks?.[character.id]));
		if (!hits.length) continue;

		const { rot, hips } = defaultRestTrack(totalFrames, character);
		const scale = Number(character.scale) || 1;
		for (const { shotRow, data } of hits) {
			const decoded = decodeRawTrack(data.tracks[character.id], REST_SKEL);
			const startF = Math.max(0, Math.round(shotRow.startFrame ?? 0));
			const endF = Math.min(totalFrames - 1, Math.round(shotRow.endFrame ?? (totalFrames - 1)));
			for (let f = startF; f <= endF; f += 1) {
				const srcF = Math.min(decoded.frameCount - 1, f - startF);
				rot.set(decoded.rot.subarray(srcF * BONE_COUNT * 4, (srcF + 1) * BONE_COUNT * 4), f * BONE_COUNT * 4);
				hips.set(decoded.hips.subarray(srcF * 3, (srcF + 1) * 3), f * 3);
			}
		}

		character.model = TRACK_RIG;
		const encoded = encodeRawTrack({
			schema: "cozyclay.take.v3",
			fps: 24,
			frameCount: totalFrames,
			rig: TRACK_RIG,
			bones: BONE_NAMES,
			rot,
			hips,
			objects: {},
			...(Math.abs(scale - 1) > 1e-6 ? { scale } : {}),
		});
		character.motionTake = {
			schema: "cozyclay.take.v3",
			rig: TRACK_RIG,
			spec: {
				schema: "cozyclay.motion-spec.v1",
				fps: 24,
				frames: totalFrames,
				label: `${scene.name} (${hits.map((h) => h.shotRow.id).join("+")})`.slice(0, 80),
				raw: encoded,
			},
			placement: { position: [Number(character.x) || 0, Number(character.y) || 0, Number(character.z) || 0], yaw: Number(character.rot) || 0 },
			scene: { objects: {} },
		};
		stitchedCharacters.push({ characterId: character.id, shots: hits.map((h) => h.shotRow.id), totalFrames });
	}

	const nextDoc = createProjectDocument({
		scenesDocument: project.scenesDocument,
		workspaceLayout: project.workspaceLayout,
		name: episode.title || paths.slug,
		castStyle: project.castStyle,
		assets: project.assets,
		savedAt: Date.now(),
		workflow: project.workflow,
	});
	writeFileSync(paths.projectFile, `${JSON.stringify(nextDoc, null, 2)}\n`, "utf8");
	return { ok: true, sceneId, stitchedCharacters };
}

/** Compile a short per-shot lowvis spec, save motions/<shotId>.json, and optionally stitch into project.cclayproject. */
export async function animateEpisodeShot({
	slug,
	shotId,
	spec,
	scene: sceneOverride = null,
	install = true,
	rootDir,
} = {}) {
	if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
		throw new Error("animateEpisodeShot requires a lowvis spec object: { <charId>: [[frame, action, args], ...] }.");
	}
	const info = lowvisSceneForShot({ slug, shotId, rootDir });
	const { paths } = readEpisode(slug, { rootDir });
	const mDir = motionsDirOf(paths);
	const runDir = join(mDir, shotId);
	mkdirSync(runDir, { recursive: true });
	const clipFile = join(runDir, "clip.json");

	const baseScene = sceneOverride && typeof sceneOverride === "object" ? sceneOverride : info.scene;
	const lowvisScene = { frames: info.frameCount, ...baseScene };
	const compileTool = createCompileTool({ name: `${paths.slug}-${shotId}`, outDir: runDir, clipFile, figure: figureOf() });
	const result = await compileTool.call({ scene: lowvisScene, spec });
	if (result.status !== "ok") {
		return {
			ok: false,
			shotId,
			set: info.set,
			status: result.status,
			text: result.text ?? result.error ?? "lowvis compile rejected",
		};
	}

	const clip = JSON.parse(readFileSync(clipFile, "utf8"));
	const tracks = {};
	const characterMap = info.ids?.characters ?? {};
	for (let i = 0; i < (clip.characters ?? []).length; i += 1) {
		const c = clip.characters[i];
		const studioCharId = characterMap[c.id] ?? c.id;
		tracks[studioCharId] = encodeRawTrack(clipTrack(clip, i));
	}

	const recordPath = join(mDir, `${shotId}.json`);
	const record = {
		schema: "cozyclay.shot-motion.v1",
		shotId,
		set: info.set,
		sceneId: info.sceneId,
		frameCount: clip.frameCount,
		targetFrames: info.frameCount,
		scene: result.scene,
		spec: result.spec,
		tracks,
		checksText: result.text ?? "",
		compiledAt: new Date().toISOString(),
	};
	writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");

	const stitched = install ? stitchSceneMotions({ slug, sceneId: info.sceneId, rootDir }) : null;
	return {
		ok: true,
		shotId,
		set: info.set,
		sceneId: info.sceneId,
		clipFrames: clip.frameCount,
		targetFrames: info.frameCount,
		characters: Object.keys(tracks),
		motionFile: recordPath,
		installed: install,
		stitched: stitched?.stitchedCharacters ?? [],
		checksText: result.text ?? "",
	};
}
