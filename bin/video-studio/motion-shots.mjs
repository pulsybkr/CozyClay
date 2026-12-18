// Per-shot lowvis animation compiler and raw-track stitcher for CozyClay 3D Video Studio.
// A shot is compiled as the Studio's motion tool compiles (bin/agent/motion-run.mjs): the studio variant, the set's drawn
// shapes (motion-shapes.mjs), the bodies' scale and tint. The set objects its motion moves ride tracks of the takes
// (motion-objects.mjs), and a motion that misses an object or goes through a prop is refused (motion-gate.mjs).
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { withEpisodeLock, withEpisodeLockSync, writeJsonAtomic } from "./episode-io.mjs";
import { compileShotOnModal } from "./modal-client.mjs";
import { remoteRender } from "./render-remote.mjs";
import { join } from "node:path";
import xBot from "../../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { createProjectDocument, readProjectDocument } from "../../src/project.js";
import { shotAspectRatio } from "../../src/shot.js";
import { decodeRawTrack, encodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { createCompileTool } from "../../src/lowvis/pi/compile-tool.mjs";
import { shotCameraFor } from "../../src/lowvis/pi/sheet-camera.mjs";
import { bodyScale, figureOf, lookBody } from "../../src/lowvis/studio/figure.js";
import { studioScene } from "../../src/lowvis/studio/scene.js";
import { TRACK_RIG } from "../../src/lowvis/studio/take.js";
import { ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { syncEpisodeScene } from "./sync-scene.mjs";
import { sampleFraming } from "./clip-frames.mjs";
import { shapesFor, withDrawnParts } from "./motion-shapes.mjs";
import { holdGaps, sceneHandChannels, sceneObjectTracks, shotTakes } from "./motion-objects.mjs";
import { gripReport, refusals, refusalText } from "./motion-gate.mjs";
import { carryHolds, heldFromBefore } from "./motion-carry.mjs";
import { applyKept, carryRides, keptFromBefore } from "./motion-keep.mjs";
import { frameInstalledShot, stageShot, withCast } from "./directed-motion.mjs"; import { keepRefused, refusalKey, repeatedRefusal } from "./motion-refused.mjs";
import { reframeHint } from "./frame-shots.mjs";
import { staleShotIssues } from "./stale-shots.mjs";
import { characterVisTrack, presenceSummary } from "./presence.mjs";
import { applyObjectPresenceTracks, applyScenePresenceVis, restTrack } from "./presence-vis.mjs";

const BONE_NAMES = xBot.bones.map((b) => b.name);
const BONE_COUNT = BONE_NAMES.length;
const REST_SKEL = { model: TRACK_RIG, names: BONE_NAMES };
const MOTION_VARIANT = "studio"; // the Studio's motion tool's (bin/agent/motion-run.mjs): its rows, its drawn shapes, its bodies

function motionsDirOf(paths) { const dir = join(paths.dir, "motions"); mkdirSync(dir, { recursive: true }); return dir; }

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

/** The shot's scene as the Studio tells it to its motion writer: { info, ids } (ids with the drawn shapes). */
async function shotScene({ slug, shotId, rootDir } = {}) {
	const { project, scene, shotMeta, shotRow, timeline, paths } = loadProjectAndShot(slug, shotId, { rootDir });
	const studio = studioScene({
		characters: scene.stage?.characters ?? [],
		objects: await withDrawnParts(scene.objects ?? [], project.assets),
		document: { activeSceneId: scene.id, scenes: [scene] },
	}, { turn: true, tops: true, body: true, kinds: true });
	const frameCount = Math.max(1, (shotRow.endFrame ?? 0) - (shotRow.startFrame ?? 0) + 1);
	// the parts are told on the props; the ids keep the rest
	const ids = shotMeta.direction ? withCast(studio.ids, scene.stage?.characters) : studio.ids;
	const told = { ...ids };
	delete told.shapes;
	delete told.unmeasured;
	const motionsDir = join(paths.dir, "motions"), kept = keptFromBefore({ timeline, shotId, motionsDir, scene: studio.scene }); // what the shot before put down or put on a body (motion-keep.mjs)
	const info = {
		ok: true,
		shotId,
		set: shotMeta.set,
		sceneId: scene.id,
		startFrame: shotRow.startFrame,
		endFrame: shotRow.endFrame,
		frameCount,
		durationSec: Number((frameCount / 24).toFixed(3)),
		action: shotMeta.action ?? null,
		...(shotMeta.direction ? { direction: shotMeta.direction, blocking: shotMeta.blocking, subject: shotMeta.subject } : {}),
		scene: { frames: frameCount, ...kept.scene },
		ids: told, ...presenceSummary(timeline, shotId, scene.stage?.characters ?? []), ...heldFromBefore({ timeline, shotId, motionsDir, characters: studio.scene.characters ?? [] }), // what a hand still holds from the shot before
		...(kept.keptFromBefore ? { keptFromBefore: kept.keptFromBefore, keptText: kept.keptText } : {}),
	};
	return { info, ids, shotMeta, shotRow, aspect: shotAspectRatio(scene.stage?.shotAspect) };
}

const boxedText = ids => `${ids.join(", ")}: your scene gives ${ids.length === 1 ? "it" : "them"} another turn or footprint than the set's, so ${ids.length === 1 ? "it is" : "they are"} measured as a box, not as drawn; keep the turn and size video_shot_scene gives.`;

/** Extract a lowvis scene description + frame budget for one shot from project.cclayproject (props with their drawn parts). */
export async function lowvisSceneForShot({ slug, shotId, rootDir } = {}) {
	return (await shotScene({ slug, shotId, rootDir })).info;
}

/** Stitch all compiled per-shot lowvis tracks for a scene into each character's motionTake in project.cclayproject. */
export function stitchSceneMotions({ slug, sceneId, rootDir } = {}) {
	const { paths } = readEpisode(slug, { rootDir });
	return withEpisodeLockSync(paths, () => {
		const { episode } = readEpisode(slug, { rootDir });
	const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}).`);
	const project = parsed.project;
	const scene = project.scenesDocument.scenes.find((s) => s.id === sceneId);
	if (!scene) throw new Error(`Scene "${sceneId}" not found in project.`);
	const timeline = existsSync(paths.timelineFile) ? JSON.parse(readFileSync(paths.timelineFile, "utf8")) : null;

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
	if (!shotRecords.length) {
		if (!applyScenePresenceVis(timeline, scene)) return { ok: true, sceneId, stitchedCharacters: [] };
		const nextDoc = createProjectDocument({
			scenesDocument: project.scenesDocument, workspaceLayout: project.workspaceLayout, name: episode.title || paths.slug,
			castStyle: project.castStyle, assets: project.assets, savedAt: Date.now(), workflow: project.workflow,
		});
		writeJsonAtomic(paths.projectFile, nextDoc);
		return { ok: true, sceneId, stitchedCharacters: [] };
	}

	const stitchedCharacters = [], objectTracks = applyObjectPresenceTracks(timeline, scene, sceneObjectTracks(scene, shotRecords, totalFrames, REST_SKEL, timeline.cinematic), totalFrames), look = figureOf();
	for (const character of scene.stage?.characters ?? []) {
		const hits = shotRecords.filter((r) => Boolean(r.data.tracks?.[character.id]));
		const vis = characterVisTrack(timeline, scene, character, totalFrames);
		const charObjects = objectTracks.get(character.id) ?? {};
		if (!hits.length && !vis && !Object.keys(charObjects).length) continue;

		// the take is of the body the Studio draws this character as (figure.js bodyScale, what motion.v4.install asks): its
		// hips in units of that body, so the Studio, which plays it at that size about the placement, puts each frame's hips
		// where the shot's clip has them in the world, whatever size each shot was compiled at (each track's own scale)
		const scale = bodyScale({ ...character, model: TRACK_RIG }, look);
		const { rot, hips } = restTrack(totalFrames, character, scale), covered = new Uint8Array(totalFrames);
		for (const { shotRow, data } of hits) {
			const decoded = decodeRawTrack(data.tracks[character.id], REST_SKEL), k = (decoded.scale ?? 1) / scale;
			const startF = Math.max(0, Math.round(shotRow.startFrame ?? 0));
			const endF = Math.min(totalFrames - 1, Math.round(shotRow.endFrame ?? (totalFrames - 1)));
			for (let f = startF; f <= endF; f += 1) {
				const srcF = Math.min(decoded.frameCount - 1, f - startF);
				rot.set(decoded.rot.subarray(srcF * BONE_COUNT * 4, (srcF + 1) * BONE_COUNT * 4), f * BONE_COUNT * 4);
				for (let a = 0; a < 3; a += 1) hips[f * 3 + a] = decoded.hips[srcF * 3 + a] * k;
				covered[f] = 1;
			}
		}
		// a frame no compiled shot covers (a cutaway, an insert, a shot not animated yet): the nearest compiled pose and place
		holdGaps(covered, (to, from) => { rot.copyWithin(to * BONE_COUNT * 4, from * BONE_COUNT * 4, (from + 1) * BONE_COUNT * 4); hips.copyWithin(to * 3, from * 3, from * 3 + 3); });

		character.model = TRACK_RIG;
		const encoded = encodeRawTrack({
			schema: "cozyclay.take.v3",
			fps: 24,
			frameCount: totalFrames,
			rig: TRACK_RIG,
			bones: BONE_NAMES,
			rot,
			hips,
			objects: charObjects,
			...(Math.abs(scale - 1) > 1e-6 ? { scale } : {}),
			...(vis ? { vis } : {}),
			...(hits.length ? sceneHandChannels(hits, character.id, totalFrames, REST_SKEL, scale) : {}),
		});
		character.motionTake = {
			schema: "cozyclay.take.v3", rig: TRACK_RIG, takeId: `${sceneId}:${character.id}`,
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
	writeJsonAtomic(paths.projectFile, nextDoc);
	const stale = staleShotIssues(scene, shotRecords);
	return { ok: true, sceneId, stitchedCharacters, ...(stale.notes.length ? { staleShots: stale.notes } : {}) };
	});
}

/**
 * Compile a short per-shot lowvis spec, save motions/<shotId>.json, and optionally stitch into project.cclayproject.
 * Refused (ok: false, status "refused", nothing saved or stitched; refused: what keeps it out, text: what to change) when
 * a hand aimed at an object ends far from it, a body is deep in a prop or the motion moves a prop the set lacks
 * (motion-gate.mjs), unless accept is true (accepted: those cases, installed all the same). checksText: the engine's
 * lines, as the Studio's motion writer reads them (hand off its target, inside, assist hinge, to the drawn...).
 */
export async function animateEpisodeShot({
	slug, shotId, spec, scene: sceneOverride = null, install = true, accept = false, rootDir,
	remote = null, env = process.env, signal = null, onModal = compileShotOnModal,
} = {}) {
	if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
		throw new Error("animateEpisodeShot requires a lowvis spec object: { <charId>: [[frame, action, args], ...] }.");
	}
	const { info, ids, shotMeta, shotRow, aspect } = await shotScene({ slug, shotId, rootDir });
	const { paths } = readEpisode(slug, { rootDir });
	const mDir = motionsDirOf(paths);
	const runDir = join(mDir, shotId);
	mkdirSync(runDir, { recursive: true });
	const clipFile = join(runDir, "clip.json");

	const baseScene = sceneOverride && typeof sceneOverride === "object" ? sceneOverride : info.scene;
	const base = { frames: info.frameCount, ...applyKept(baseScene, info.keptFromBefore) }; // a scene of the caller's keeps the props it moved itself
	const directed = shotMeta.direction ? stageShot(shotMeta, base, spec, { ...ids, heldFromBefore: info.heldFromBefore, body: lookBody(figureOf()) }) : { scene: base, spec };
	const lowvisScene = directed.scene;
	// what each listed character already has (a scene that leaves its scale out keeps it), as the Studio's motion tool
	const bodies = Object.fromEntries(info.scene.characters.filter((c) => c.scale !== undefined || c.tint !== undefined).map((c) => [c.id, { scale: c.scale, tint: c.tint }]));
	const figure = figureOf(), drawn = shapesFor(lowvisScene, info.scene, ids.shapes), camera = shotCameraFor(shotRow, sampleFraming, aspect);
	const held = carryHolds(directed.spec, info.heldFromBefore, lowvisScene), worn = carryRides(held.spec, info.keptFromBefore), compiled = worn.spec; // motion-carry.mjs, motion-keep.mjs
	const kept = { ...(directed.notes?.length ? { blockingNotes: directed.notes } : {}), ...(held.carried ? { carried: held.carried, carriedText: held.carriedText } : {}), ...(worn.worn ? { worn: worn.worn } : {}) };
	const inputKey = refusalKey({ spec: compiled, scene: lowvisScene, shapes: drawn.shapes, bodies, action: info.action }), again = accept ? null : repeatedRefusal(runDir, inputKey); if (again) return { ok: false, shotId, set: info.set, ...again, ...kept }; // motion-refused.mjs: the same input as a kept refusal
	const useRemote = remote !== null ? Boolean(remote) : remoteRender(env); // Modal CPU by default, like stills / clips / master; COZYCLAY_RENDER=local keeps it here
	let result, modalMeta = null;
	if (useRemote) {
		const res = await onModal({
			slug: paths.slug, outDir: runDir, env, signal,
			job: { name: `${paths.slug}-${shotId}`, scene: lowvisScene, spec: compiled, variant: MOTION_VARIANT, figure, shapes: drawn.shapes, bodies, shotRow, aspect },
		});
		result = res.result;
		modalMeta = { provider: "modal-cpu", warm: Boolean(res.warm), ...(res.compileS != null ? { compileS: res.compileS } : {}), ...(res.totalS != null ? { totalS: res.totalS } : {}) };
	} else {
		const compileTool = createCompileTool({ name: `${paths.slug}-${shotId}`, outDir: runDir, clipFile, variant: MOTION_VARIANT, figure, shapes: drawn.shapes, bodies, camera });
		result = await compileTool.call({ scene: lowvisScene, spec: compiled });
	}
	const keep = (status, text, refused) => ({ refusedFile: keepRefused(runDir, { shotId, status, text, key: inputKey, checksText: result.text ?? "", ...(refused ? { refused } : {}), spec, scene: sceneOverride, compiled: { spec: compiled, scene: lowvisScene } }) }); // motion-refused.mjs: the whole spec, which the journal summarises
	if (result.status !== "ok") { const text = result.text ?? result.error ?? "lowvis compile rejected"; return { ok: false, shotId, set: info.set, status: result.status, text, ...kept, ...(modalMeta ?? {}), ...keep(result.status, text) }; }

	const clip = JSON.parse(readFileSync(clipFile, "utf8"));
	const { tracks, missing } = await shotTakes(clip, ids, lookBody(figure), result.spec, result.scene ?? lowvisScene);
	const refused = refusals({ rows: result.rows, spec: result.spec, scene: result.scene, clip, missing, action: info.action }); Object.assign(kept, gripReport({ rows: result.rows, spec: result.spec, scene: result.scene, clip })); // motion-grip-gate.mjs: notes, in both answers
	const shotSheetFile = result.files?.find((f) => f.endsWith("-shot.png")) ?? null;
	if (refused.length && !accept) {
		return { ok: false, shotId, set: info.set, status: "refused", installed: false, refused, text: refusalText(refused), ...keep("refused", refusalText(refused), refused), ...kept, checksText: result.text ?? "", ...(shotSheetFile ? { shotSheetFile } : {}), ...(drawn.boxed.length ? { boxed: boxedText(drawn.boxed) } : {}) };
	}

	const recordPath = join(mDir, `${shotId}.json`);
	const record = {
		schema: "cozyclay.shot-motion.v1", shotId, set: info.set, sceneId: info.sceneId,
		frameCount: clip.frameCount, targetFrames: info.frameCount, scene: result.scene, spec: result.spec,
		...(shotMeta.direction ? { actorIds: ids.characters, propIds: Object.fromEntries(Object.entries(ids.props ?? {}).map(([k, p]) => [k, p.id])) } : {}),
		tracks, checksText: result.text ?? "", ...(refused.length ? { accepted: refused } : {}), compiledAt: new Date().toISOString(),
	};
	const stitched = await withEpisodeLock(paths, () => {
		writeJsonAtomic(recordPath, record);
		return install ? stitchSceneMotions({ slug, sceneId: info.sceneId, rootDir }) : null;
	});
	const moved = [...new Set(Object.values(tracks).flatMap((t) => Object.keys(t.objects ?? {})))];
	return {
		ok: true, shotId, set: info.set, sceneId: info.sceneId, clipFrames: clip.frameCount, targetFrames: info.frameCount,
		characters: Object.keys(tracks), ...kept, ...(modalMeta ?? {}), ...(moved.length ? { objects: moved } : {}), ...(refused.length ? { accepted: refused } : {}),
		motionFile: recordPath, ...(shotSheetFile ? { shotSheetFile } : {}),
		...(camera?.unframed ? { shotCameraNote: `shot camera sheet not drawn (${camera.unframed} camera depends on the motion being compiled)` } : {}),
		installed: install, ...(install ? frameInstalledShot(shotMeta, slug, rootDir) : {}), stitched: stitched?.stitchedCharacters ?? [], checksText: result.text ?? "",
		...(stitched?.staleShots ? { staleShots: stitched.staleShots } : {}),
		...(drawn.boxed.length ? { boxed: boxedText(drawn.boxed) } : {}), ...(install ? reframeHint({ slug, shotId, rootDir }) : {}),
	};
}
